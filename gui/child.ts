import type { TaskService, TaskOperator } from "../supervisor/task-service.ts";
import { SESSION_CHANNEL, SESSION_COMMAND, type SessionMail } from "../extensions/shared/session-messages.ts";
import { STUDIO_CHANNEL, MAX_DESIGN } from "../extensions/shared/studio-design.ts";
import { TASK_COMMAND, TASK_STATUS, TASK_OPERATOR, taskSelection, validTaskDefinition } from "../extensions/shared/task-workspace-protocol.ts";
import type { TaskLaunchPlan } from "../supervisor/task-orders.ts";
import { spawnNativeSession, nativeFailure, sessionDiagnostic } from "../supervisor/native-session.ts";
import type { SessionPaths } from "./session-paths.ts";
import type { ModelLease } from "../supervisor/model-channel.ts";
import { modelsUntilExit } from "../supervisor/owned-model-channel.ts";
import { randomUUID } from "node:crypto";
import { text as presentation, joined, render } from "../extensions/shared/presentation.ts";
import type { Consent } from "../supervisor/live-models.ts";
import { processLanguage, tr } from "../extensions/shared/words.ts";
import { GRANTS_COMMAND } from "../extensions/shared/agent-grants.ts";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { whenOutputEnds } from "../extensions/shared/child-output.ts";
import { leadingFields, MAX_RECORD, RecordReader } from "../extensions/shared/record-reader.ts";
import { printable } from "../extensions/shared/visible.ts";
import { PROFILE_COMMAND, type Selection } from "../extensions/shared/session-profile.ts";
import { REFRESH_COMMAND } from "../extensions/shared/env.ts";
import { loadedPermissions } from "../extensions/subagents/runner.ts";
import { DialogQueue, MAX_PENDING_BYTES, QUESTIONS, type RecordData } from "./dialogs.ts";
import { withoutImageData } from "./images.ts";
import { withoutColours } from "./page/text.js";
import { answerOf, forwardedCommand, GuiError, memoryCommandName, object } from "./protocol.ts";

/** The host supplies this once, never through an HTTP request. No executable lookup uses PATH. */
export type Launch = (args: readonly string[]) => { program: string; args: string[]; models?: ModelLease; sessions?: SessionPaths; control?: Buffer };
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
export const COMPACT_DURING_A_RUN = "compact.duringRun";
export const COMPACT_DURING_A_QUESTION = "compact.duringQuestion";
/** Why a fork is refused: pi replaces the session, which ends its run, its question and its agents. */
export const FORK_DURING_A_RUN = "fork.duringRun";
export const FORK_DURING_A_QUESTION = "fork.duringQuestion";
export const FORK_DURING_A_COMPACTION = "fork.duringCompaction";
/** Why a fork is refused while agents of the thread may be at work in the background, which pi would stop: their names spelled out. */
/** The milliseconds pi has to read its models again and say so. */
export const REFRESH_MS = 10_000;
/** Why a thread did not say it read its models again: what the server says of it beside a change of a provider. */
export type Unrefreshed = "models.refreshNoCommand" | "models.refreshFailed" | "models.refreshLate" | "models.refreshEnded";

/**
 * The name pi gives this package's refresh command among the commands a child lists: the command
 * of `extensions/providers.ts` of the package at `packageRoot`, by its real path; pi numbers one
 * that two extensions register (`sepia-models:2`). Undefined where no such command is listed.
 */
export function refreshCommandOf(commands: readonly { name: string; path: string }[], packageRoot: string, commandName = REFRESH_COMMAND): string | undefined {
	const real = (file: string): string => { try { return realpathSync(file); } catch { return file; } };
	const own = real(join(packageRoot, "extensions", commandName === GRANTS_COMMAND ? "subagents/index.ts" : "providers.ts"));
	const name = new RegExp(`^${commandName}(?::\\d+)?$`);
	return commands.find((command) => name.test(command.name) && real(command.path) === own)?.name;
}

const memoryRecall = (text: unknown) => typeof text === "string" && /^@memory(?:\s|$)/.test(text);

/** An unknown slash would reach the model. Require one owned command and an unambiguous invocation. */
function memoryCommandOf(result: unknown, packageRoot: string): string | undefined {
	if (!object(result) || !Array.isArray(result.commands)) return;
	const commands = result.commands.filter(object);
	const path = join(packageRoot, "extensions/ultracode.ts");
	const names = commands.flatMap((entry) => entry.source === "extension" && memoryCommandName(entry.name)
		&& object(entry.sourceInfo) && entry.sourceInfo.path === path ? [entry.name] : []);
	if (names.length !== 1) return;
	return commands.filter((entry) => entry.name === names[0]).length === 1 ? names[0] : undefined;
}

/**
 * How far a page's command went: written to pi or not, and answered by pi or not. A command is
 * `refused` until it is written to pi's input, `answered` once pi's response to it was read (a
 * refusal of pi's included), and `unknown` when it was written and no response of pi's was read (pi
 * late, ended, its response past what a thread reads): pi may have taken it.
 */
export type Delivery = { written: boolean; answered: boolean };
/** What the page is told of how far a command went. */
export type Stage = "refused" | "answered" | "unknown";
export const stageOf = (delivery: Delivery): Stage => (!delivery.written ? "refused" : delivery.answered ? "answered" : "unknown");

export function forkWithAgents(names: readonly string[]): GuiError {
	return new GuiError(409, "fork.withAgents", { names: names.map((name) => printable(name)) });
}

export class ThreadChild {
	private child: ChildProcessWithoutNullStreams;
	private revokeModels: () => void;
 private stopKillMs = 1500;
	private sessionPaths?: SessionPaths;
	private pending = new Map<string, { type: string; resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; delivery?: Delivery }>();
	private sequence = 0;
	private ready = false;
	private stopping?: Promise<void>;
 private native=false;
 private hostAnswers=new Map<string,(response:RecordData)=>void>();
 private strictChanging=false;
 private language: "en"|"fr"="en";
 private admissionError?: GuiError;
	private closed: Promise<void>;
	private exchange?: (request: unknown) => Promise<unknown>;
	private inboxCommand?: string;
	private inboxFailed = false;
	private receiving = false;
	private exchanging = false;
	private studio?: (request: unknown) => unknown;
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
	private memoryRoot?: string;
	private checkingRuntime = false;
	private awaitingRuntime?: string;
	/** This package's command that has pi read its models again, once the proof found it (refreshCommandOf). */
	refreshCommand: string | undefined;
	profileCommand: string | undefined;
 private readonly taskDialogs=new Set<string>();private taskDialogsEnded=false;
 private taskOperator:TaskOperator|undefined;private taskRouting:symbol|undefined;private taskSecond:symbol|undefined;private taskCancelling:symbol|undefined;
 private taskCommand:string|undefined;private taskReply:RecordData|undefined;private taskRequest:string|undefined;
	private profiling: Promise<void> = Promise.resolve();
	grantCommand: string | undefined;
	private granting: Promise<void> = Promise.resolve();
	private grantFailure: "grants.conflict" | "grants.invalid" | "grants.unavailable" | undefined;
	private profileFailed = false;
	/** The refresh under way, and whether pi said its command failed meanwhile (an `extension_error` of that command). */
	private refreshing: Promise<Unrefreshed | undefined> | undefined;
	private refreshFailed = false;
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
	constructor(options: { exchange?: (request: unknown) => Promise<unknown>; studio?: (request: unknown) => unknown; launch: Launch; cwd: string; env: NodeJS.ProcessEnv; emit: (record: RecordData) => void; log?: (line: string) => void; requestMs?: number; commandMs?: number; limits?: Readonly<Record<string, number>>; running?: () => boolean; compacting?: () => boolean; agents?: () => readonly string[]; session?: readonly string[]; file?: string }) {
		this.exchange = options.exchange;
		this.studio = options.studio;
		this.emit = options.emit;this.language=processLanguage(options.env);
		this.log = options.log;
		this.requestMs = options.requestMs ?? 60_000;
		this.commandMs = options.commandMs ?? this.requestMs;
		this.limits = options.limits ?? LONGER_LIMITS;
		this.running = options.running ?? (() => false);
		this.compacting = options.compacting ?? (() => false);
		this.agents = options.agents ?? (() => []);
		this.file = options.file;
		const invocation = options.launch([...THREAD_ARGS, ...(options.session ?? [])]);
 if (invocation.control) {this.stopKillMs = 30000;this.native=true;}
		try {
			if (!isAbsolute(invocation.program)) throw new GuiError(500, "launch.notAbsolute");
			this.child = invocation.control ? spawnNativeSession(invocation.program, invocation.control) : spawn(invocation.program, invocation.args, { cwd: options.cwd, env: { ...options.env, PI_OFFLINE: "1" }, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
		} catch (error) { invocation.models?.revoke(); throw error; }
		this.revokeModels = modelsUntilExit(invocation.models, this.child);
		this.sessionPaths = invocation.sessions;
		this.dialogs = new DialogQueue((response) => {const owned=this.hostAnswers.get(String(response.id));if(owned){this.hostAnswers.delete(String(response.id));owned(response);}else this.write(response);}, () => this.emit({ type: "dialogs", dialogs: this.dialogs.replay() }), (request) => {
			const length = JSON.stringify(request).length;
			this.log?.(tr("console.questionLarge", { length, max: MAX_PENDING_BYTES }));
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
  this.taskOperator?.close();
		if (this.exited) return;
		const diagnostic=this.native?sessionDiagnostic(nativeFailure(this.child,code)):undefined;
  if(diagnostic)this.admissionError=new GuiError(diagnostic.status,diagnostic.code);
  this.exitCode = code;
		this.exitSignal = signal;
		this.exited = true;
		this.ready = false;
		for (const waiter of this.pending.values()) { clearTimeout(waiter.timer); waiter.reject(this.admissionError??new GuiError(502, "pi.stopped")); }
		this.pending.clear();
		this.dialogs.cancelAll();
		this.emit({ type: "child_exit", code: this.exitCode, signal: this.exitSignal });
	}

	/** Writes a record to pi's input; whether it was written. */
	private write(record: RecordData): boolean {
		if (this.exited || this.child.stdin.destroyed) return false;
		this.child.stdin.write(`${JSON.stringify(record)}\n`);
		return true;
	}

	private record(record: RecordData): void {
		if (this.exited) return;
		if (record.type === "response") {
			const id = String(record.id);
			// A timeout ends the caller's wait, not pi's fork or memory dialog.
			if (this.awaitingRuntime === id) this.awaitingRuntime = undefined;
			const waiter = this.pending.get(id);
			if (!waiter) return;
			this.pending.delete(id); clearTimeout(waiter.timer);
			if (waiter.delivery !== undefined) waiter.delivery.answered = true;
			if (record.success === true) waiter.resolve(record.data);
			else waiter.reject(typeof record.error === "string" ? new GuiError(400, "pi.refused", { detail: record.error }) : new GuiError(400, "pi.refusedPlain"));
		} else if (record.type === "extension_error" && this.refreshCommand !== undefined && record.extensionPath === `command:${this.refreshCommand}`) {
			// pi writes a command's failure before its answer to the prompt that ran it: never to a page, its text unread.
			this.refreshFailed = true;
		} else if (record.type === "extension_error" && this.profileCommand !== undefined && record.extensionPath === `command:${this.profileCommand}`) {
			this.profileFailed = true;
		} else if (record.type === "extension_error" && this.inboxCommand && record.extensionPath === `command:${this.inboxCommand}`) {
			this.inboxFailed = true;
		} else if (record.type === "extension_error" && this.grantCommand !== undefined && record.extensionPath === `command:${this.grantCommand}`) {
			this.grantFailure = typeof record.error === "string" && /\bgrants\.conflict\b/.test(record.error) ? "grants.conflict" : typeof record.error === "string" && /\bgrants\.invalid\b/.test(record.error) ? "grants.invalid" : "grants.unavailable";
		} else if (typeof record.id === "string" && record.id.startsWith("sepia-host:")) {
   return;
		} else if (record.type === "extension_ui_request" && record.method === "input" && record.title === SESSION_CHANNEL) {
			void this.outgoing(record);
		} else if (record.type === "extension_ui_request" && record.method === "input" && record.title === STUDIO_CHANNEL && typeof record.placeholder === "string") {
			// This channel can propose data only. It never consumes or answers a human dialog.
			if (typeof record.id !== "string") return;
			const answer = { type: "extension_ui_response", id: record.id };
			if (!this.ready || this.closing || !this.studio || this.taskOperator || Buffer.byteLength(record.placeholder) > MAX_DESIGN + 8192) {
				this.write({ ...answer, cancelled: true });
				return;
			}
			const reply = (result: unknown) => this.write({ ...answer, value: JSON.stringify(result) });
			const refused = (error: unknown) => reply({ error: error instanceof Error && error.message.startsWith("Invalid compose_ui field: ") ?
				error.message : "GUI design unavailable or invalid. Inspect the schema and try a smaller change." });
			try {
				const result = this.studio(JSON.parse(record.placeholder));
				// A Creator test may wait for a GUI decision. Keep reading the
				// stream, including interrupts, while the request is pending.
				if (result instanceof Promise) void result.then(reply, refused);
				else reply(result);
			} catch (error) { refused(error); }
  } else if (record.type === "extension_ui_request" && record.method === "setStatus" && record.statusKey === TASK_STATUS) {
   try{if(typeof record.statusText==="string"&&Buffer.byteLength(record.statusText)<=16384){const value=JSON.parse(record.statusText);if(value.request===this.taskRequest)this.taskReply=value;}}catch{}
  } else if (record.type === "extension_ui_request" && record.method === "input" && record.title === TASK_OPERATOR) {
   const operator=this.taskOperator,request=this.taskRequest;
   const reject=()=>{operator?.close();this.write({type:"extension_ui_response",id:record.id,cancelled:true});};
   if(!operator||!request||this.closing||!this.strictChanging||typeof record.id!=="string"||typeof record.placeholder!=="string"||Buffer.byteLength(record.placeholder)>64<<10){reject();return;}
   let value:RecordData;try{value=JSON.parse(record.placeholder);if(!object(value)||value.request!==request)throw new Error();}catch{reject();return;}
   const {request:_,...body}=value,cancelling=body.op==="cancel"&&Object.keys(body).join(",")==="op";
   const second=body.index===1;
   if(second){if(this.taskSecond){reject();return;}}
   else if(cancelling?this.taskCancelling:this.taskRouting){reject();return;}
   const ticket=Symbol();if(cancelling)this.taskCancelling=ticket;else if(second)this.taskSecond=ticket;else this.taskRouting=ticket;
   void operator.request(body).then(answer=>{
    if(this.taskOperator!==operator||this.taskRequest!==request||this.closing)return reject();
    this.write({type:"extension_ui_response",id:record.id,value:JSON.stringify(answer)});
   },reject).finally(()=>{if(cancelling){if(this.taskCancelling===ticket)this.taskCancelling=undefined;}else if(this.taskSecond===ticket)this.taskSecond=undefined;else if(this.taskRouting===ticket)this.taskRouting=undefined;});
  } else if (record.type === "extension_ui_request" && this.taskOperator && QUESTIONS.has(String(record.method))) {
   if(typeof record.id!=="string")return;
   if(this.taskDialogsEnded){this.write({type:"extension_ui_response",id:record.id,cancelled:true});return;}
   this.taskDialogs.add(record.id);this.dialogs.add(record);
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
		this.log?.(tr("console.recordLarge", { length, kind: printable(kind.slice(0, 80)), max: MAX_RECORD, refusal: refused ? tr("console.questionRefused") : "" }));
		if (type === "response" && typeof id === "string") {
			const waiter = this.pending.get(id);
			if (waiter) { this.pending.delete(id); clearTimeout(waiter.timer); waiter.reject(new GuiError(502, "pi.answerTooLarge")); }
		} else if (refused) this.write({ type: "extension_ui_response", id, cancelled: true });
		this.emit({ type: "record_skipped", recordType: kind, length, ...(refused ? { refused: true } : {}) });
	}

	/** A command sent to pi, answered within `limit` milliseconds of the last time it could be; `delivery` says how far it went. */
	private request(command: RecordData, limit = this.requestMs, kind = String(command.type), delivery?: Delivery): Promise<unknown> {
		if (this.exited || this.stopping) return Promise.reject(this.admissionError??new GuiError(410, "thread.ended"));
		if (this.pending.size >= 32) return Promise.reject(new GuiError(429, "thread.tooManyCommands"));
		const id = `gui-${++this.sequence}`;
		return new Promise((resolve, reject) => {
			const expire = () => {
				const waiter = this.pending.get(id);
				if (!waiter) return;
				// Choosing a mode can keep prompt() pending while the person reads its dialog.
				// A refresh waits on no question: pi runs its command whatever the user reads.
				if (this.ready && kind !== "refresh" && kind !== "inbox" && this.dialogs.replay().length) { waiter.timer = setTimeout(expire, limit); return; }
				this.pending.delete(id);
				// Before its proof a silent child proved nothing, and goes. After it, pi may be at
				// work before it answers (it compacts the conversation before a prompt runs): the
				// request fails, the thread lives, and a late answer is passed over.
				if (this.ready) { reject(new GuiError(504, "pi.late")); return; }
				reject(new GuiError(504, "pi.silent"));
				void this.stop();
			};
			this.pending.set(id, { type: kind, resolve, reject, timer: setTimeout(expire, limit), delivery });
			// An input pi no longer reads takes nothing: the command is refused, never left to wait for an answer that cannot come.
			if (!this.write({ ...command, id })) { clearTimeout(this.pending.get(id)?.timer); this.pending.delete(id); reject(new GuiError(410, "thread.ended")); return; }
			if (delivery !== undefined) delivery.written = true;
			const memory = command.type === "prompt" && typeof command.message === "string"
				&& (command.message.startsWith("/memory") || memoryRecall(command.message));
			if (command.type === "fork" || memory) this.awaitingRuntime = id;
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
  if(this.admissionError)return this.admissionError;
		return new GuiError(502, error instanceof GuiError && error.status === 504 ? "pi.unprovenSilent" : this.exited ? "pi.unprovenStopped" : "pi.unprovenNoCommands");
	}

	async trust(packageRoot: string): Promise<void> {
		try {
			const result = await this.request({ type: "get_commands" }).catch((error: unknown) => { throw this.unproven(error); });
			const commands = object(result) && Array.isArray(result.commands) ? result.commands.flatMap((command) => object(command) && typeof command.name === "string" && object(command.sourceInfo) && typeof command.sourceInfo.path === "string" ? [{ name: command.name, path: command.sourceInfo.path }] : []) : [];
			// The same proof selects the command: pi numbers one that two extensions register.
			const permissions = commands.find((command) => loadedPermissions([command], packageRoot));
			if (!permissions) throw new GuiError(502, "pi.noPermissions");
			this.permissionCommand = permissions.name;
			// The worker's package root stays fixed. Its invocation names can change on each fork.
			this.memoryRoot = packageRoot;
			this.refreshCommand = refreshCommandOf(commands, packageRoot);
			this.profileCommand = refreshCommandOf(commands, packageRoot, PROFILE_COMMAND);
			this.grantCommand = refreshCommandOf(commands, packageRoot, GRANTS_COMMAND);
			this.inboxCommand = this.ownedInbox(result);
   this.taskCommand=commands.find(c=>new RegExp(`^${TASK_COMMAND}(?::\\d+)?$`).test(c.name)&&c.path===join(packageRoot,"extensions/ultracode.ts"))?.name;
			if (this.exited || this.stopping) throw this.admissionError??new GuiError(502, "pi.stoppedWhileChecking");
			this.ready = true;
		} catch (error) { await this.stop(); throw error; }
	}

	/**
	 * A command of a page, rebuilt, sent once the thread is proven, and answered with what a page
	 * is given of pi's answer (answerOf). A compaction is refused during a run and while a
	 * question waits: pi interrupts the run before it compacts. A fork is refused during a run,
	 * a compaction, while a question waits and while agents may be at work in the background, as
	 * the thread's state follows them, then once more when pi says it streams or compacts (a
	 * prompt's preflight compacts before its run starts). `delivery` follows the command itself, never
	 * the state a fork asks first: written once it is on pi's input, answered once pi's response is read.
	 */
	async command(value: unknown, delivery?: Delivery): Promise<unknown> {
		const recall = object(value) && value.type === "prompt" && memoryRecall(value.message);
		if (!object(value) || !(value.type === "fork" || recall || (value.type === "prompt" && value.message === "/memory"))) {
			return this.forward(forwardedCommand(value, this.permissionCommand), delivery);
		}
		// pi runs RPC commands concurrently. Do not let a fork replace the runtime between
		// proving a name and dispatching it, or let a proof race the fork's preflight.
		const requested = { ...value };
		const memory = requested.type === "prompt";
		if (this.checkingRuntime || this.awaitingRuntime !== undefined || this.receiving) {
			throw new GuiError(409, memory ? "memory.unavailable" : "fork.already");
		}
		this.checkingRuntime = true;
		try {
			let name: string | undefined;
			if (memory) {
				this.requireMemoryIdle();
				// A fork can have answered before the server has validated and locked
				// the new file. A strict terminal must also hold the requested file.
				if ((this.file || this.forksSent) && (await this.sessionOf()).file !== this.file) throw new GuiError(409, "memory.unavailable");
				const listed = await this.request({ type: "get_commands" });
				this.requireMemoryIdle();
				name = this.memoryRoot && memoryCommandOf(listed, this.memoryRoot);
			}
			const command = forwardedCommand(requested, this.permissionCommand, name);
			if (recall && (!name || command.images || command.streamingBehavior)) throw new GuiError(409, "memory.unavailable");
			const answer = await this.forward(command, delivery);
			// A handled recall was cancelled before Pi started a turn. Preserve
			// the composer's draft, including edits made while the dialog was open.
			if (recall && object(answer) && answer.disposition === "handled") throw new GuiError(409, "memory.notSent");
			return answer;
		} finally { this.checkingRuntime = false; }
	}

	private requireMemoryIdle(): void {
		if (!this.ready || this.strictChanging
			|| (this.closing || this.running() || this.compacting() || this.dialogs.waiting || this.agents().length || this.promptUnanswered)) {
			throw new GuiError(409, "memory.unavailable");
		}
	}

	private async forward(command: RecordData, delivery?: Delivery): Promise<unknown> {
  if(this.strictChanging&&command.type!=="abort")throw new GuiError(409,"profiles.unavailable");
		if (!this.ready) throw new GuiError(409, "thread.unchecked");
		// A private inbox command can start a turn before pi acknowledges it.
		if (this.receiving && (command.type === "prompt" || command.type === "compact")) throw new GuiError(409, "links.unavailable");
		if (command.type === "compact" && this.running()) throw new GuiError(409, COMPACT_DURING_A_RUN);
		if (command.type === "compact" && this.dialogs.replay().length > 0) throw new GuiError(409, COMPACT_DURING_A_QUESTION);
		if (command.type === "fork" && this.running()) throw new GuiError(409, FORK_DURING_A_RUN);
		if (command.type === "fork" && this.dialogs.replay().length > 0) throw new GuiError(409, FORK_DURING_A_QUESTION);
		if (command.type === "fork" && this.agents().length > 0) throw forkWithAgents(this.agents());
		if (command.type === "fork" && this.compacting()) throw new GuiError(409, FORK_DURING_A_COMPACTION);
		if (command.type === "fork") {
			await this.profiling;
			const state = await this.request({ type: "get_state" });
   if(this.strictChanging)throw new GuiError(409,"task.unavailable");
			if (object(state) && state.isCompacting === true) throw new GuiError(409, FORK_DURING_A_COMPACTION);
			if (object(state) && state.isStreaming === true) throw new GuiError(409, FORK_DURING_A_RUN);
		}
		if (command.type === "abort") this.dialogs.cancelAll();
		const type = String(command.type);
		return answerOf(type, await this.request(command, Object.hasOwn(this.limits, type) ? this.limits[type] : this.commandMs, type, delivery));
	}

	/**
	 * Has pi read models.json and auth.json again, after the server changed a provider: this
	 * package's refresh command, sent as a prompt of the server's own (never a page's, whose slash
	 * commands are refused), one at a time. pi runs an extension command as soon as the prompt
	 * comes, during a run too, and answers it `handled` once the command returned; it writes the
	 * command's failure as an `extension_error` record before that answer. Undefined once pi said it
	 * read them; otherwise why not: no such command proven (it is never sent then, since pi would
	 * hand an unknown slash to the model as a message), a failure or another answer, no answer within
	 * REFRESH_MS, a thread that ended.
	 */
	refreshModels(limit = REFRESH_MS): Promise<Unrefreshed | undefined> {
		const after = this.refreshing ?? Promise.resolve(undefined);
		const run = after.then(async (): Promise<Unrefreshed | undefined> => {
			if (this.closing) return "models.refreshEnded";
			if (!this.ready || this.refreshCommand === undefined) return "models.refreshNoCommand";
			this.refreshFailed = false;
			let answer: unknown;
			try {
				answer = await this.request({ type: "prompt", message: `/${this.refreshCommand}` }, limit, "refresh");
			} catch (error) {
				return error instanceof GuiError && error.status === 504 ? "models.refreshLate" : this.closing ? "models.refreshEnded" : "models.refreshFailed";
			}
			return !this.refreshFailed && object(answer) && answer.disposition === "handled" ? undefined : "models.refreshFailed";
		});
		this.refreshing = run;
		void run.finally(() => { if (this.refreshing === run) this.refreshing = undefined; });
		return run;
	}

 readonly consent:Consent=async(target,signal)=>{
  if(this.closing||!this.ready||signal.aborted||this.hostAnswers.size>=8)return undefined;
  const id="sepia-host:"+randomUUID();
  const words=["dialog.grantsSession","dialog.grantsProject","dialog.grantsDeny"] as const;
  const options=words.map(key=>render(this.language,presentation(key)));
  const title=render(this.language,joined([presentation("dialog.grantsAskTitle"),presentation(target.profile?.model===null?"dialog.grantsAskProviderBody":"dialog.grantsAskBody",{name:target.profile?.name??target.provider,provider:target.provider,model:target.model})],"\n\n"));
  return new Promise(resolve=>{
   const cancel=()=>{try{this.dialogs.cancel(id);}catch{}};
   this.hostAnswers.set(id,response=>{signal.removeEventListener("abort",cancel);resolve(response.value===options[0]?"session":response.value===options[1]?"project":undefined);});
   signal.addEventListener("abort",cancel,{once:true});
   this.dialogs.add({type:"extension_ui_request",id,method:"select",title,options,timeout:90000});
   if(signal.aborted)cancel();
  });
 };
 async strictProfile(run:(apply:(selection:Selection)=>Promise<void>)=>Promise<void>):Promise<void>{
  if(this.strictChanging||this.closing||!this.ready||this.promptUnanswered||this.running()||this.compacting()||this.dialogs.waiting)throw new GuiError(409,"profiles.unavailable");
  this.strictChanging=true;
  try{
   const state=await this.request({type:"get_state"});
   if(!object(state)||state.isStreaming===true||state.isCompacting===true)throw new GuiError(409,"profiles.unavailable");
   await run(async selection=>{
    await this.applyProfile(()=>selection);
    const effective=await this.request({type:"get_state"});
    const expected=selection.overrides.model??(selection.profile?.model?selection.profile.provider+"/"+selection.profile.model:undefined);
    if(!object(effective)||effective.isStreaming===true||effective.isCompacting===true||expected&&(!object(effective.model)||effective.model.provider+"/"+effective.model.id!==expected))throw new GuiError(409,"profiles.unavailable");
   });
  }catch(error){throw error;}finally{this.strictChanging=false;}
 }
	/** A missing slash command would turn an incoming agent message into user input.
	 * Require a unique command from the shipped extension, including after a fork. */
	private ownedInbox(result: unknown): string | undefined {
		if (this.native || !this.memoryRoot || !object(result) || !Array.isArray(result.commands)) return;
		const commands = result.commands.filter(object);
		const owned = commands.flatMap(entry => entry.source === "extension" && typeof entry.name === "string"
			&& object(entry.sourceInfo) && typeof entry.sourceInfo.path === "string"
			? [{ name: entry.name, path: entry.sourceInfo.path }] : []);
		const name = refreshCommandOf(owned, this.memoryRoot, SESSION_COMMAND);
		return name && commands.filter(entry => entry.name === name).length === 1 ? name : undefined;
	}

	get messaging(): boolean { return this.ready && !this.closing && !this.refreshing && !!this.inboxCommand && !!this.exchange; }

	/** Include the command lookup and delivery window, before a run starts. */
	get mailPending(): boolean { return !this.exited && (this.receiving || this.exchanging); }

	private async outgoing(record: RecordData): Promise<void> {
		if (typeof record.id !== "string") return;
		const answer = { type: "extension_ui_response", id: record.id };
		if (!this.messaging || !this.exchange || this.exchanging || typeof record.placeholder !== "string" ||
			Buffer.byteLength(record.placeholder) > 16_384) {
			this.write({ ...answer, cancelled: true });
			return;
		}
		this.exchanging = true;
		try {
			const reply = await this.exchange(JSON.parse(record.placeholder));
			this.write({ ...answer, value: JSON.stringify(reply) });
		} catch { this.write({ ...answer, cancelled: true }); }
		finally { this.exchanging = false; }
	}

	/** A running turn can queue a follow-up. A prompt in preflight or a pending
	 * compaction cannot safely race a command that might start a new turn. */
	private canReceive(): boolean {
		return this.messaging && !this.checkingRuntime && !this.awaitingRuntime && !this.dialogs.waiting
			&& !this.promptUnanswered && !this.compacting() && ![...this.pending.values()].some(waiter => waiter.type === "compact");
	}

	/** Recheck the link after the asynchronous command lookup, right before dispatch. */
	async receive(mail: SessionMail, allowed: () => boolean): Promise<void> {
		if (this.receiving || !this.canReceive()) throw new GuiError(409, "links.unavailable");
		this.receiving = true;
		try {
			const command = this.ownedInbox(await this.request({ type: "get_commands" }, 1500, "inbox"));
			if (!command || command !== this.inboxCommand || !this.canReceive() || !allowed())
				throw new GuiError(409, "links.unavailable");
			this.inboxFailed = false;
			const answer = await this.request({ type: "prompt", message: `/${command} ${JSON.stringify(mail)}` }, 2000, "inbox");
			if (this.inboxFailed || !object(answer) || answer.disposition !== "handled") throw new GuiError(409, "links.unavailable");
		} finally { this.receiving = false; }
	}

	/** Serialize profile choices and resolve quick overrides only after the previous choice answered. */
	applyProfile(selection: () => Selection): Promise<void> {
		const run = this.profiling.then(async () => {
			if (this.closing || !this.ready || this.profileCommand === undefined) throw new GuiError(409, "profiles.unavailable");
			this.profileFailed = false;
			const answer = await this.request({ type: "prompt", message: `/${this.profileCommand} ${JSON.stringify(selection())}` }, REFRESH_MS, "profile");
			if (this.profileFailed || !object(answer) || answer.disposition !== "handled") throw new GuiError(409, "profiles.unavailable");
		});
		this.profiling = run.catch(() => undefined);
		return run;
	}

 /** Operator-only; hold the branch against all other GUI commands until settled. */
 private cancelTaskDialogs(){this.taskDialogsEnded=true;for(const id of this.taskDialogs)this.dialogs.cancel(id);this.taskDialogs.clear();}
 private observedTaskReply(){return this.taskReply;}
 async taskWorkspace(task:string,tasks:Pick<TaskService,"operator">):Promise<{finished:Promise<RecordData>}>{
  if(!this.native||!this.taskCommand||this.agents().length>0||this.strictChanging||this.closing||!this.ready||this.running()||this.dialogs.waiting||this.compacting()||this.promptUnanswered)throw new GuiError(409,"task.unavailable");
  this.strictChanging=true;this.taskDialogsEnded=false;const file=this.file;
  const current=()=>!this.closing&&this.strictChanging&&this.file===file;
  const invoke=async(value:RecordData,limit:number)=>{
   const request=randomUUID();this.taskRequest=request;this.taskReply=undefined;
   const answer=await this.request({type:"prompt",message:`/${this.taskCommand} ${JSON.stringify({...value,request})}`},limit,"task");
   const reply=this.observedTaskReply();
   if(!object(answer)||answer.disposition!=="handled"||!reply||reply.ok!==true)throw new GuiError(409,"task.unavailable");return reply;
  };
  const close=()=>{this.taskOperator?.close();this.cancelTaskDialogs();this.taskOperator=undefined;this.strictChanging=false;this.taskRequest=undefined;this.taskReply=undefined;};
  try{
   const prepared=await invoke({op:"prepare",task},15_000);
   const ids=taskSelection(task);
   if(!ids||!object(prepared.plan)||prepared.plan.task!==ids[0]||prepared.plan.agent!=="general"||!validTaskDefinition(prepared.definition))throw new GuiError(409,"task.unavailable");
   const partner=prepared.partner;
   if(ids.length===2){
    if(!object(partner)||Object.keys(partner).sort().join(",")!=="definition,plan"||!object(partner.plan)
      ||partner.plan.task!==ids[1]||partner.plan.agent!=="general"||!validTaskDefinition(partner.definition))throw new GuiError(409,"task.unavailable");
   }else if(partner!==undefined)throw new GuiError(409,"task.unavailable");
   const operator=this.taskOperator=tasks.operator(prepared.plan as unknown as TaskLaunchPlan,prepared.definition,current,
    open=>{if(open)this.taskDialogsEnded=false;else this.cancelTaskDialogs();},partner as import("../supervisor/task-service.ts").TaskProposal|undefined);
   const finished=invoke({op:"execute",plan:prepared.plan,order:operator.order},prepared.definition.limitMS+120_000).then(reply=>operator.finish(reply)).finally(close);
   void finished.catch(()=>{});return {finished};
  }catch(error){close();throw error;}
 }

	/** A proven, serialized management command; profile/credential state stays in the child. */
	manageGrants(change?: { id: string; active: boolean; revision: number }): Promise<void> {
		const run = this.granting.then(async () => {
			if (this.closing || !this.ready || this.grantCommand === undefined) throw new GuiError(409, "grants.unavailable");
			this.grantFailure = undefined;
			const answer = await this.request({ type: "prompt", message: `/${this.grantCommand}${change ? ` ${JSON.stringify(change)}` : ""}` }, REFRESH_MS, "grants");
			if (this.grantFailure) throw new GuiError(this.grantFailure === "grants.invalid" ? 400 : 409, this.grantFailure);
			if (!object(answer) || answer.disposition !== "handled") throw new GuiError(409, "grants.unavailable");
		});
		this.granting = run.catch(() => undefined); return run;
	}

	/**
	 * What pi says of the session it holds (`get_state` as pi gives it, never to a page): its id
	 * and its file. The server compares them with what it meant the child to hold.
	 */
	async sessionOf(): Promise<{ id: string; file: string | undefined }> {
		const state = await this.request({ type: "get_state" });
		const file = object(state) && typeof state.sessionFile === "string" ? state.sessionFile : undefined;
		let host = file;
		try { if (file !== undefined && this.sessionPaths) host = this.sessionPaths.toHost(file); }
		catch { throw new GuiError(502, "pi.sessionNotHeld"); }
		return { id: object(state) && typeof state.sessionId === "string" ? state.sessionId : "", file: host };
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
	stop(graceMs = 300): Promise<void> {
  this.taskOperator?.close();
		this.revokeModels();
		if (this.stopping) return this.stopping;
		this.ready = false;
		// The input ends here: a question the child writes from now on could not be answered.
		this.dialogs.close();
		this.child.stdin.end();
		this.stopping = (async () => {
			// A caller waiting for publication may grant more time after EOF.
			// Preserve the normal deadlines and a bounded cleanup after SIGTERM.
			const grace = Number.isSafeInteger(graceMs) ? Math.min(30_000, Math.max(300, graceMs)) : 300;
			const terminate = setTimeout(() => this.child.kill("SIGTERM"), grace);
			const kill = setTimeout(() => this.child.kill("SIGKILL"), this.stopKillMs + (grace - 300));
			try { await this.closed; } finally { clearTimeout(terminate); clearTimeout(kill); }
			// The native controller can catch SIGTERM and exit with status zero.
			if (grace > 300 && this.child.killed) throw new GuiError(502, "pi.stopped");
		})();
		return this.stopping;
	}
}
