import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { isAbsolute } from "node:path";
import { whenOutputEnds } from "../extensions/shared/child-output.ts";
import { leadingFields, MAX_RECORD, RecordReader } from "../extensions/shared/record-reader.ts";
import { printable } from "../extensions/shared/visible.ts";
import { loadedPermissions } from "../extensions/subagents/runner.ts";
import { DialogQueue, MAX_PENDING_BYTES, QUESTIONS, type RecordData } from "./dialogs.ts";
import { withoutImageData } from "./images.ts";
import { withoutColours } from "./page/text.js";
import { answerOf, forwardedCommand, GuiError, object } from "./protocol.ts";

/** The host supplies this once, never through an HTTP request. No executable lookup uses PATH. */
export type Launch = (args: readonly string[]) => { program: string; args: string[] };
/**
 * No `--permission-mode`: a thread starts in the mode a terminal session would, the one the
 * user's configuration gives (`defaultMode`). A flag would replace it, plan by a looser mode too.
 * No `--no-session`: a thread's session is saved, in the folder the server hands each child
 * after these (`argsFor` of sessions.ts).
 */
export const THREAD_ARGS = ["--mode", "rpc", "--no-mcp"] as const;
const MAX_LOG_LINE = 4096;
/**
 * The milliseconds pi has to answer a command of these types, in place of the request limit:
 * a compaction asks the model for a summary before pi answers it; a fork ends the session, then
 * starts the new one, whose start may wait for another process's lease on a file it reads.
 */
export const LONGER_LIMITS: Readonly<Record<string, number>> = Object.freeze({ compact: 10 * 60_000, fork: 3 * 60_000 });
/** Why a compaction is refused: pi interrupts a run before it compacts, and a question waits on that run. */
export const COMPACT_DURING_A_RUN = "Compacter interromprait l’exécution en cours : attendez qu’elle s’achève, ou interrompez-la d’abord.";
export const COMPACT_DURING_A_QUESTION = "Une question attend votre réponse : compacter interromprait ce qui l’a posée. Répondez-y d’abord.";
/** Why a fork is refused: pi replaces the session, which ends its run, its question and its agents. */
export const FORK_DURING_A_RUN = "Repartir d’un message remplace la session : attendez la fin de l’exécution en cours, ou interrompez-la d’abord.";
export const FORK_DURING_A_QUESTION = "Une question attend votre réponse : repartir d’un message l’annulerait. Répondez-y d’abord.";
export const FORK_DURING_A_COMPACTION = "Pi compacte la conversation : repartir d’un message interromprait le résumé. Attendez qu’il s’achève.";
/** Why a fork is refused while agents of the thread may be at work in the background, which pi would stop. */
export function forkWithAgents(names: readonly string[]): string {
	return `Des agents lancés en arrière-plan par ce fil sont peut-être encore actifs (${names.map((name) => printable(name)).join(", ")}) : repartir d’un message les arrêterait. Demandez à l’agent de les arrêter (stop_agent), ou de lister les agents (list_agents) s’ils ont fini, puis recommencez.`;
}

export class ThreadChild {
	private child: ChildProcessWithoutNullStreams;
	private pending = new Map<string, { type: string; resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
	private sequence = 0;
	private ready = false;
	private stopping?: Promise<void>;
	private closed: Promise<void>;
	private emit: (record: RecordData) => void;
	private log?: (line: string) => void;
	private requestMs: number;
	private commandMs: number;
	private limits: Readonly<Record<string, number>>;
	private running: () => boolean;
	private compacting: () => boolean;
	private agents: () => readonly string[];
	readonly dialogs: DialogQueue;
	/** The session file the child holds: the one the server gave it, then the one pi says after a fork. The server opens a file in one live thread at a time. */
	file: string | undefined;
	/** The forks written to pi: after one, whatever pi answered, the server asks which file pi holds. */
	forksSent = 0;
	permissionCommand = "permissions";
	exited = false;
	exitCode: number | null = null;
	exitSignal: NodeJS.Signals | null = null;

	/**
	 * `log` is given the child's error output, a line at a time; without it the output is drained.
	 * `running` says whether a run goes, as the thread's state follows it, `compacting` whether pi
	 * compacts the conversation, and `agents` the agents it may have at work in the background.
	 * `limits` replaces the longer limits of some commands (LONGER_LIMITS); `commandMs` bounds a
	 * page's command that `limits` does not name, `requestMs` by default, which bounds the server's
	 * own requests (the proof of the package, the state of the session). `session` is what the child
	 * is given after THREAD_ARGS: the server's folder of sessions, and the file it resumes, which
	 * `file` holds until pi says its own.
	 */
	constructor(options: { launch: Launch; cwd: string; env: NodeJS.ProcessEnv; emit: (record: RecordData) => void; log?: (line: string) => void; requestMs?: number; commandMs?: number; limits?: Readonly<Record<string, number>>; running?: () => boolean; compacting?: () => boolean; agents?: () => readonly string[]; session?: readonly string[]; file?: string }) {
		this.emit = options.emit;
		this.log = options.log;
		this.requestMs = options.requestMs ?? 60_000;
		this.commandMs = options.commandMs ?? this.requestMs;
		this.limits = options.limits ?? LONGER_LIMITS;
		this.running = options.running ?? (() => false);
		this.compacting = options.compacting ?? (() => false);
		this.agents = options.agents ?? (() => []);
		this.file = options.file;
		const invocation = options.launch([...THREAD_ARGS, ...(options.session ?? [])]);
		if (!isAbsolute(invocation.program)) throw new GuiError(500, "Le lanceur doit être un chemin absolu.");
		this.child = spawn(invocation.program, invocation.args, { cwd: options.cwd, env: { ...options.env, PI_OFFLINE: "1" }, shell: false, stdio: ["pipe", "pipe", "pipe"] });
		this.dialogs = new DialogQueue((response) => this.write(response), () => this.emit({ type: "dialogs", dialogs: this.dialogs.replay() }), (request) => {
			const length = JSON.stringify(request).length;
			this.log?.(`Pi a posé une question de ${length} caractères, plus que les questions en attente d’un fil n’en gardent ensemble (${MAX_PENDING_BYTES} octets) : elle est refusée.`);
			this.emit({ type: "record_skipped", recordType: "extension_ui_request", length, refused: true });
		});
		this.child.stdin.on("error", () => {});
		// stderr can hold local configuration: it goes to the server's console, never to the page.
		const flushErrors = this.logErrors(options.log);
		// A record past MAX_RECORD is passed over with its head kept, and the thread goes on. A
		// record read loses the data of its images before anything holds it: the state, the kept
		// records, a page, the answer to a command.
		const reader = new RecordReader(
			(complete) => {
				try { const record: unknown = JSON.parse(complete); if (object(record)) this.record(withoutImageData(record)); } catch { /* Non-protocol output is ignored. */ }
			},
			({ head, length }) => this.passOver(head, length),
		);
		this.child.stdout.on("data", (chunk: Buffer) => reader.write(chunk));
		this.closed = new Promise((resolve) => {
			this.child.on("error", () => this.fail());
			// The output is whole only at close, which comes after the exit: it ends the thread,
			// or the exit does once a process the child left behind holds the output idle.
			whenOutputEnds(this.child, (code, signal) => { reader.end(); flushErrors(); this.fail(code, signal); resolve(); });
		});
	}

	/**
	 * Each line of stderr as text: colours taken off, every other control spelled out, a long line
	 * cut. Gives what logs the last line, which may have no line end, once the output is over.
	 */
	private logErrors(log: ((line: string) => void) | undefined): () => void {
		if (!log) { this.child.stderr.resume(); return () => {}; }
		const line = (text: string) => log(printable(withoutColours(text.length > MAX_LOG_LINE ? `${text.slice(0, MAX_LOG_LINE)}…` : text)));
		const decoder = new StringDecoder("utf8");
		let pending = "";
		this.child.stderr.on("data", (chunk: Buffer) => {
			pending += decoder.write(chunk);
			let end: number;
			while ((end = pending.indexOf("\n")) !== -1) { line(pending.slice(0, end)); pending = pending.slice(end + 1); }
			if (pending.length > MAX_LOG_LINE) { line(pending); pending = ""; }
		});
		return () => { pending += decoder.end(); if (pending) line(pending); pending = ""; };
	}

	private fail(code: number | null = null, signal: NodeJS.Signals | null = null): void {
		if (this.exited) return;
		this.exitCode = code;
		this.exitSignal = signal;
		this.exited = true;
		this.ready = false;
		for (const waiter of this.pending.values()) { clearTimeout(waiter.timer); waiter.reject(new GuiError(502, "Le processus pi s’est arrêté.")); }
		this.pending.clear();
		this.dialogs.cancelAll();
		this.emit({ type: "child_exit", code: this.exitCode, signal: this.exitSignal });
	}

	private write(record: RecordData): void {
		if (!this.exited && !this.child.stdin.destroyed) this.child.stdin.write(`${JSON.stringify(record)}\n`);
	}

	private record(record: RecordData): void {
		if (this.exited) return;
		if (record.type === "response") {
			const id = String(record.id);
			const waiter = this.pending.get(id);
			if (!waiter) return;
			this.pending.delete(id); clearTimeout(waiter.timer);
			if (record.success === true) waiter.resolve(record.data);
			else waiter.reject(new GuiError(400, typeof record.error === "string" ? record.error : "Commande refusée par pi."));
		} else if (record.type === "extension_ui_request" && this.dialogs.add(record)) {
			// Questions are delivered by the queue, including on reconnection.
		} else this.emit(record);
	}

	/**
	 * A record longer than a thread reads: passed over and said on the server's console, the
	 * thread going on. What waits on it is answered: the command it responds to fails, and a
	 * question nobody can read is refused.
	 */
	private passOver(head: string, length: number): void {
		const { type, id, method } = leadingFields(head);
		const refused = type === "extension_ui_request" && typeof id === "string" && QUESTIONS.has(String(method));
		const kind = typeof type === "string" ? type : "";
		this.log?.(`Pi a écrit un enregistrement de ${length} caractères (${printable(kind.slice(0, 80))}), plus qu’un fil n’en lit (${MAX_RECORD}) : il est ignoré${refused ? ", et sa question refusée" : ""}.`);
		if (type === "response" && typeof id === "string") {
			const waiter = this.pending.get(id);
			if (waiter) { this.pending.delete(id); clearTimeout(waiter.timer); waiter.reject(new GuiError(502, "La réponse de pi dépasse ce qu’un fil lit : elle est ignorée.")); }
		} else if (refused) this.write({ type: "extension_ui_response", id, cancelled: true });
		this.emit({ type: "record_skipped", recordType: kind, length, ...(refused ? { refused: true } : {}) });
	}

	/** A command sent to pi, answered within `limit` milliseconds of the last time it could be. */
	private request(command: RecordData, limit = this.requestMs): Promise<unknown> {
		if (this.exited || this.stopping) return Promise.reject(new GuiError(410, "Ce fil est terminé."));
		if (this.pending.size >= 32) return Promise.reject(new GuiError(429, "Trop de commandes en attente."));
		const id = `gui-${++this.sequence}`;
		return new Promise((resolve, reject) => {
			const expire = () => {
				const waiter = this.pending.get(id);
				if (!waiter) return;
				// Choosing a mode can keep prompt() pending while the person reads its dialog.
				if (this.ready && this.dialogs.replay().length) { waiter.timer = setTimeout(expire, limit); return; }
				this.pending.delete(id);
				// Before its proof a silent child proved nothing, and goes. After it, pi may be at
				// work before it answers (it compacts the conversation before a prompt runs): the
				// request fails, the thread lives, and a late answer is passed over.
				if (this.ready) { reject(new GuiError(504, "Pi n’a pas encore répondu ; le fil continue, et ce qu’il fait s’affiche ici.")); return; }
				reject(new GuiError(504, "Pi ne répond plus ; le fil est arrêté."));
				void this.stop();
			};
			this.pending.set(id, { type: String(command.type), resolve, reject, timer: setTimeout(expire, limit) }); this.write({ ...command, id });
			if (command.type === "fork") this.forksSent++;
		});
	}

	/**
	 * What a failed handshake reports. A child that ends, stalls or refuses before it lists its
	 * commands proved nothing: it is one that did not load this package, whatever stopped it
	 * (a launcher that hands it a flag of the package, which a pi without the package refuses
	 * at its start, ends it so).
	 */
	private unproven(error: unknown): GuiError {
		const why = error instanceof GuiError && error.status === 504 ? "Pi ne répond plus" : this.exited ? "Pi s’est arrêté" : "Pi n’a pas listé ses commandes";
		return new GuiError(502, `${why} : rien ne montre qu’il a chargé les permissions de ce paquet.`);
	}

	async trust(packageRoot: string): Promise<void> {
		try {
			const result = await this.request({ type: "get_commands" }).catch((error: unknown) => { throw this.unproven(error); });
			const commands = object(result) && Array.isArray(result.commands) ? result.commands.flatMap((command) => object(command) && typeof command.name === "string" && object(command.sourceInfo) && typeof command.sourceInfo.path === "string" ? [{ name: command.name, path: command.sourceInfo.path }] : []) : [];
			// The same proof selects the command: pi numbers one that two extensions register.
			const permissions = commands.find((command) => loadedPermissions([command], packageRoot));
			if (!permissions) throw new GuiError(502, "Pi n’a pas chargé les permissions de ce paquet.");
			this.permissionCommand = permissions.name;
			if (this.exited || this.stopping) throw new GuiError(502, "Pi s’est arrêté pendant la vérification.");
			this.ready = true;
		} catch (error) { await this.stop(); throw error; }
	}

	/**
	 * A command of a page, rebuilt, sent once the thread is proven, and answered with what a page
	 * is given of pi's answer (answerOf). A compaction is refused during a run and while a
	 * question waits: pi interrupts the run before it compacts. A fork is refused during a run,
	 * a compaction, while a question waits and while agents may be at work in the background, as
	 * the thread's state follows them, then once more when pi says it streams or compacts (a
	 * prompt's preflight compacts before its run starts).
	 */
	async command(value: unknown): Promise<unknown> {
		const command = forwardedCommand(value, this.permissionCommand);
		if (!this.ready) throw new GuiError(409, "Les permissions de ce fil ne sont pas vérifiées.");
		if (command.type === "compact" && this.running()) throw new GuiError(409, COMPACT_DURING_A_RUN);
		if (command.type === "compact" && this.dialogs.replay().length > 0) throw new GuiError(409, COMPACT_DURING_A_QUESTION);
		if (command.type === "fork" && this.running()) throw new GuiError(409, FORK_DURING_A_RUN);
		if (command.type === "fork" && this.dialogs.replay().length > 0) throw new GuiError(409, FORK_DURING_A_QUESTION);
		if (command.type === "fork" && this.agents().length > 0) throw new GuiError(409, forkWithAgents(this.agents()));
		if (command.type === "fork" && this.compacting()) throw new GuiError(409, FORK_DURING_A_COMPACTION);
		if (command.type === "fork") {
			const state = await this.request({ type: "get_state" });
			if (object(state) && state.isCompacting === true) throw new GuiError(409, FORK_DURING_A_COMPACTION);
			if (object(state) && state.isStreaming === true) throw new GuiError(409, FORK_DURING_A_RUN);
		}
		if (command.type === "abort") this.dialogs.cancelAll();
		const type = String(command.type);
		return answerOf(type, await this.request(command, Object.hasOwn(this.limits, type) ? this.limits[type] : this.commandMs));
	}

	/**
	 * What pi says of the session it holds (`get_state` as pi gives it, never to a page): its id
	 * and its file. The server compares them with what it meant the child to hold.
	 */
	async sessionOf(): Promise<{ id: string; file: string | undefined }> {
		const state = await this.request({ type: "get_state" });
		return { id: object(state) && typeof state.sessionId === "string" ? state.sessionId : "", file: object(state) && typeof state.sessionFile === "string" ? state.sessionFile : undefined };
	}

	/** Records of the thread's history, which the server read from its session file: handed on as pi's own are. */
	replay(records: readonly RecordData[]): void {
		for (const record of records) this.emit(record);
	}

	/**
	 * Whether a prompt a page sent waits for pi's answer: pi answers a prompt once it has taken it,
	 * which may wait on its preflight (a compaction) or on a question it put, before any run starts.
	 */
	get promptUnanswered(): boolean {
		for (const waiter of this.pending.values()) if (waiter.type === "prompt") return true;
		return false;
	}

	/** Whether the thread is ending or has ended: no command of it is answered from now on. */
	get closing(): boolean { return this.exited || this.stopping !== undefined; }

	/** End stdin, then terminate, then kill; the thread ends when the child's output is over (`whenOutputEnds`). */
	stop(): Promise<void> {
		if (this.stopping) return this.stopping;
		this.ready = false;
		// The input ends here: a question the child writes from now on could not be answered.
		this.dialogs.close();
		this.child.stdin.end();
		this.stopping = (async () => {
			const terminate = setTimeout(() => this.child.kill("SIGTERM"), 300);
			const kill = setTimeout(() => this.child.kill("SIGKILL"), 1500);
			try { await this.closed; } finally { clearTimeout(terminate); clearTimeout(kill); }
		})();
		return this.stopping;
	}
}
