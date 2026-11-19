import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { isAbsolute } from "node:path";
import { printable } from "../extensions/shared/visible.ts";
import { loadedPermissions } from "../extensions/subagents/runner.ts";
import { DialogQueue, type RecordData } from "./dialogs.ts";
import { withoutColours } from "./page/text.js";
import { forwardedCommand, GuiError, object } from "./protocol.ts";

/** The host supplies this once, never through an HTTP request. No executable lookup uses PATH. */
export type Launch = (args: readonly string[]) => { program: string; args: string[] };
/**
 * No `--permission-mode`: a thread starts in the mode a terminal session would, the one the
 * user's configuration gives (`defaultMode`). A flag would replace it, plan by a looser mode too.
 */
export const THREAD_ARGS = ["--mode", "rpc", "--no-session", "--no-mcp"] as const;
const MAX_RECORD = 4 * 1024 * 1024;
const MAX_LOG_LINE = 4096;

export class ThreadChild {
	private child: ChildProcessWithoutNullStreams;
	private pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
	private sequence = 0;
	private ready = false;
	private stopping?: Promise<void>;
	private closed: Promise<void>;
	private emit: (record: RecordData) => void;
	private requestMs: number;
	readonly dialogs: DialogQueue;
	permissionCommand = "permissions";
	exited = false;

	/** `log` is given the child's error output, a line at a time; without it the output is drained. */
	constructor(options: { launch: Launch; cwd: string; env: NodeJS.ProcessEnv; emit: (record: RecordData) => void; log?: (line: string) => void; requestMs?: number }) {
		this.emit = options.emit;
		this.requestMs = options.requestMs ?? 60_000;
		const invocation = options.launch(THREAD_ARGS);
		if (!isAbsolute(invocation.program)) throw new GuiError(500, "Le lanceur doit être un chemin absolu.");
		this.child = spawn(invocation.program, invocation.args, { cwd: options.cwd, env: { ...options.env, PI_OFFLINE: "1" }, shell: false, stdio: ["pipe", "pipe", "pipe"] });
		this.dialogs = new DialogQueue((response) => this.write(response), () => this.emit({ type: "dialogs", dialogs: this.dialogs.replay() }));
		this.child.stdin.on("error", () => {});
		// stderr can hold local configuration: it goes to the server's console, never to the page.
		this.logErrors(options.log);
		const decoder = new StringDecoder("utf8");
		let buffer = "";
		this.child.stdout.on("data", (chunk: Buffer) => {
			buffer += decoder.write(chunk);
			let end: number;
			while ((end = buffer.indexOf("\n")) !== -1) {
				const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
				if (line.length > MAX_RECORD) { void this.stop(); return; }
				try { const record: unknown = JSON.parse(line); if (object(record)) this.record(record); } catch { /* Non-protocol output is ignored. */ }
			}
			if (buffer.length > MAX_RECORD) { buffer = ""; void this.stop(); }
		});
		this.closed = new Promise((resolve) => {
			this.child.on("error", () => this.fail());
			this.child.on("close", () => { this.fail(); resolve(); });
		});
	}

	/** Each line of stderr as text: colours taken off, every other control spelled out, a long line cut. */
	private logErrors(log: ((line: string) => void) | undefined): void {
		if (!log) { this.child.stderr.resume(); return; }
		const line = (text: string) => log(printable(withoutColours(text.length > MAX_LOG_LINE ? `${text.slice(0, MAX_LOG_LINE)}…` : text)));
		const decoder = new StringDecoder("utf8");
		let pending = "";
		this.child.stderr.on("data", (chunk: Buffer) => {
			pending += decoder.write(chunk);
			let end: number;
			while ((end = pending.indexOf("\n")) !== -1) { line(pending.slice(0, end)); pending = pending.slice(end + 1); }
			if (pending.length > MAX_LOG_LINE) { line(pending); pending = ""; }
		});
		this.child.stderr.on("end", () => { pending += decoder.end(); if (pending) line(pending); pending = ""; });
	}

	private fail(): void {
		if (this.exited) return;
		this.exited = true;
		this.ready = false;
		for (const waiter of this.pending.values()) { clearTimeout(waiter.timer); waiter.reject(new GuiError(502, "Le processus pi s’est arrêté.")); }
		this.pending.clear();
		this.dialogs.cancelAll();
		this.emit({ type: "child_exit" });
	}

	private write(record: RecordData): void {
		if (!this.exited && !this.child.stdin.destroyed) this.child.stdin.write(`${JSON.stringify(record)}\n`);
	}

	private record(record: RecordData): void {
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

	private request(command: RecordData): Promise<unknown> {
		if (this.exited || this.stopping) return Promise.reject(new GuiError(410, "Ce fil est terminé."));
		if (this.pending.size >= 32) return Promise.reject(new GuiError(429, "Trop de commandes en attente."));
		const id = `gui-${++this.sequence}`;
		return new Promise((resolve, reject) => {
			const expire = () => {
				const waiter = this.pending.get(id);
				if (!waiter) return;
				// Choosing a mode can keep prompt() pending while the person reads its dialog.
				if (this.ready && this.dialogs.replay().length) { waiter.timer = setTimeout(expire, this.requestMs); return; }
				this.pending.delete(id);
				reject(new GuiError(504, "Pi ne répond plus ; le fil est arrêté."));
				void this.stop();
			};
			this.pending.set(id, { resolve, reject, timer: setTimeout(expire, this.requestMs) }); this.write({ ...command, id });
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

	async command(value: unknown): Promise<unknown> {
		const command = forwardedCommand(value, this.permissionCommand);
		if (!this.ready) throw new GuiError(409, "Les permissions de ce fil ne sont pas vérifiées.");
		if (command.type === "abort") this.dialogs.cancelAll();
		return this.request(command);
	}

	/** End stdin, then terminate, then kill; close observes the reaped child and its pipes. */
	stop(): Promise<void> {
		if (this.stopping) return this.stopping;
		this.ready = false;
		this.dialogs.cancelAll();
		this.child.stdin.end();
		this.stopping = (async () => {
			const terminate = setTimeout(() => this.child.kill("SIGTERM"), 300);
			const kill = setTimeout(() => this.child.kill("SIGKILL"), 1500);
			try { await this.closed; } finally { clearTimeout(terminate); clearTimeout(kill); }
		})();
		return this.stopping;
	}
}
