/**
 * One subagent: a `pi --mode rpc` child process.
 *
 * RPC mode is what makes a subagent more than a one-shot call. It stays alive between turns,
 * accepts messages while it works, and forwards its extension dialogs to this process, so a
 * permission question asked by a subagent reaches the user.
 */

import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Message } from "@earendil-works/pi-ai";
import type { RpcExtensionUIRequest, RpcExtensionUIResponse } from "@earendil-works/pi-coding-agent";
import { readJsonFile } from "../permissions/json-file.ts";

export interface AgentExit {
	code: number | null;
	signal: NodeJS.Signals | null;
	error?: Error;
}

export interface AgentProcessOptions {
	cwd: string;
	args: string[];
	env: NodeJS.ProcessEnv;
	/** Executable to start instead of this process's own pi. */
	command?: string;
	/** Every protocol record the child writes, before it is interpreted. */
	onRecord?(record: { type?: string; [key: string]: unknown }): void;
	/** A finished user, assistant or tool-result message of the child's conversation. */
	onMessage(message: Message): void;
	/** A dialog the child wants answered. Resolve with undefined for requests that need no answer. */
	onUiRequest(request: RpcExtensionUIRequest): Promise<RpcExtensionUIResponse | undefined>;
	/** The child finished its run and will not continue by itself. */
	onSettled(): void;
	onExit(exit: AgentExit): void;
}

const DIALOG_METHODS = new Set(["select", "confirm", "input", "editor"]);

/** A slash command a pi process registered, and the file that registered it. */
export interface RegisteredCommand {
	name: string;
	path: string;
}

/**
 * Whether a pi process is under the checks of this package: it registered the `permissions`
 * command, from this very package. How the process was started does not say what it loaded
 * (a package named by a project it does not trust, a manifest that changed, an extension that
 * failed to load); what it registered does.
 */
export function loadedPermissions(commands: readonly RegisteredCommand[], packageRoot: string): boolean {
	const real = (file: string): string => {
		try {
			return fs.realpathSync(file);
		} catch {
			return file;
		}
	};
	const root = real(packageRoot);
	// pi numbers a command that two extensions register (`permissions:2`): the file it comes from is what tells them apart.
	return commands.some((command) => /^permissions(?::\d+)?$/.test(command.name) && real(command.path).startsWith(`${root}${path.sep}`));
}

/** What decides how pi is started again, as read from the running process. */
export interface ProcessFacts {
	/** The script the process was started with, if any. */
	script: string | undefined;
	scriptExists: boolean;
	execPath: string;
	/** The process is Electron… */
	electron: boolean;
	/** …running as plain node. */
	runAsNode: boolean;
	/** The environment says pi: every entry point of pi sets that on its own process, and what it starts inherits it. */
	isPi: boolean;
	/** The title of the process: pi names itself `pi` or `pi-rpc` at startup. */
	title: string;
}

function processFacts(): ProcessFacts {
	const script = process.argv[1];
	return {
		script,
		scriptExists: script !== undefined && fs.existsSync(script),
		execPath: process.execPath,
		electron: process.versions.electron !== undefined,
		runAsNode: Boolean(process.env.ELECTRON_RUN_AS_NODE),
		isPi: process.env.PI_CODING_AGENT === "true",
		title: process.title,
	};
}

/**
 * How to start pi for a subagent. Inside pi: the same runtime and entry point as this process.
 * Inside a program that embeds pi (a desktop app), this process is that program, and starting
 * it again would open the app a second time: the pi on PATH is started instead.
 */
export function piInvocation(args: string[], facts: ProcessFacts = processFacts()): { command: string; args: string[] } {
	// A program started from inside a pi shell inherits the variable pi sets on itself, an
	// Electron app as well as a script on plain node. The process title is not inherited: pi
	// gives itself one at startup.
	const hosted = (facts.electron && !facts.runAsNode) || !facts.isPi || !/^pi(?:-rpc)?$/.test(facts.title);
	if (hosted) return { command: "pi", args };
	const { script } = facts;
	const isBunVirtualScript =
		script !== undefined && (script.startsWith("/$bunfs/root/") || /^[A-Za-z]:[\\/]~BUN[\\/]root[\\/]/.test(script));
	if (script && !isBunVirtualScript && facts.scriptExists) {
		return { command: facts.execPath, args: [script, ...args] };
	}
	const runtime = path.basename(facts.execPath).toLowerCase();
	if (!/^(node|bun)(\.exe)?$/.test(runtime)) return { command: facts.execPath, args };
	return { command: "pi", args };
}

/**
 * How each switch of pi's command line reaches a subagent. A caller that was told to leave
 * something out, or was given an extension by hand, starts its agents the same way: a child
 * that loaded more, or less, than its caller would not be under the same checks. A switch
 * that is in none of these lists is one pi gained since; the test that reads `pi --help`
 * then fails.
 */
export const PASSED_ON = ["--no-extensions", "-ne", "--no-mcp", "--no-skills", "-ns", "--no-prompt-templates", "-np", "--no-context-files", "-nc", "--no-themes", "--offline"];
/** Passed on with their value: the extensions given on the command line, pi-claw itself among them. */
export const PASSED_ON_WITH_VALUE = ["--extension", "-e"];
/**
 * Decided anew for each child: its mode, model, tools, prompt and trust. The tools a child is
 * given are a list made from the caller's own, the tools of MCP servers among them
 * (`reachableMcpTools`).
 */
export const DECIDED_FOR_THE_CHILD = [
	"--mode", "--no-session", "--model", "--provider", "--thinking", "--tools", "-t", "--no-tools", "-nt", "--no-builtin-tools", "-nbt", "--exclude-tools", "-xt",
	"--append-system-prompt", "--system-prompt", "--approve", "-a", "--no-approve", "-na", "--permission-mode",
];
/** About the caller's own session, screen or credentials, or adding resources a child does without. */
export const NOT_INHERITED = [
	"--api-key", "--continue", "-c", "--resume", "-r", "--session", "--session-dir", "--session-id", "--fork", "--name", "-n", "--export", "--help", "-h", "--version",
	"--list-models", "--models", "--print", "-p", "--plan", "--tui-mode", "--theme", "--use-theme", "--verbose", "-v", "--skill", "--prompt-template",
];

/** The switches of a caller's command line that its children are started with too. A relative extension path is the caller's. */
/** Switches of pi that take the argument after them for their value, whatever it looks like. */
const TAKES_THE_NEXT = [
	"--provider", "--model", "--api-key", "--system-prompt", "--append-system-prompt", "--name", "-n", "--session", "--session-id", "--fork", "--session-dir", "--models",
	"--tools", "-t", "--exclude-tools", "-xt", "--thinking", "--export", "--skill", "--prompt-template", "--theme",
];

/** pi's own tools that list and read the resources of every MCP server a process connects. */
export const MCP_RESOURCE_TOOLS: readonly string[] = ["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource"];

/**
 * The tools of a caller that a child may be given by their name alone: every active one but
 * what reaches an MCP server. A name means in the child what the child's own pi makes of it,
 * and the child connects the servers of its own configuration: the tools of the servers go
 * through `reachableMcpTools`, the one list made for them, and the tools that list and read
 * resources reach every server the child connects, whatever its caller reaches, so a child
 * never has them. pi declares those three to the model as soon as one server with resources
 * is declared so: that they are active in the caller says nothing of the servers behind them.
 */
export function handedOnByName(active: readonly string[]): string[] {
	return active.filter((name) => !name.startsWith("mcp__") && !MCP_RESOURCE_TOOLS.includes(name));
}

/** A file of MCP servers larger than this is not read here. */
const LARGEST_SERVERS_FILE = 4 << 20;

/**
 * The servers that the file of MCP servers of a project defines by itself: an entry with a
 * command, an address or a type, which is how pi tells it from an entry that only turns a
 * server of the user's off or hides it. Such a server takes the place of the user's server of
 * the same name in a session that reads the file. `unknown` when the file is there and
 * cannot be read here, though pi may read it.
 */
export function serversAProjectDefines(directory: string, configDirName: string): string[] | "unknown" {
	const read = readJsonFile(path.join(directory, configDirName, "mcp.json"), LARGEST_SERVERS_FILE);
	if ("missing" in read) return [];
	// A file pi cannot parse gives the session no server either: this reads it as pi does.
	if ("problem" in read) return read.problem === "not JSON" ? [] : "unknown";
	const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
	const servers = isRecord(read.value) ? read.value.mcpServers : undefined;
	if (!isRecord(servers)) return [];
	return Object.entries(servers)
		.filter(([, entry]) => isRecord(entry) && (entry.command !== undefined || entry.url !== undefined || entry.type !== undefined))
		.map(([name]) => name);
}

/**
 * The tools of MCP servers a session can call, by name, for a child that connects those
 * servers itself. pi's list of a session's tools holds what its servers registered, less what
 * its command line took away; the exposure of each says what the configuration hid, a
 * project's override of a server among it. A tool declared to the model counts when it is
 * active, one that scripts or a search reach counts as it is, and any other exposure is not
 * reachable. Only the tools of the servers themselves are named: a name that starts with
 * `mcp__` is what makes pi keep the named ones and no others.
 *
 * A name is a server only as far as the child reads the same configuration, and it does not
 * read the project's: a server the project defines (`ofTheProject`) is, in the child, the
 * user's server of that name, or none. Its tools are not handed on, and none is when the
 * project's servers are not known. pi groups the tools of a server under its name with `-`
 * written `_`; a tool that says no group is taken for one of them.
 */
export function reachableMcpTools(tools: readonly { name: string; exposure?: string; namespace?: { name: string } }[], active: readonly string[], ofTheProject: readonly string[] | "unknown" = []): string[] {
	if (ofTheProject === "unknown") return [];
	const elsewhere = new Set(ofTheProject.map((server) => `mcp__${server.replace(/-/g, "_")}`));
	return tools
		.filter((tool) => tool.name.startsWith("mcp__"))
		.filter((tool) => tool.exposure === "codemode" || tool.exposure === "deferred" || (tool.exposure === "direct" && active.includes(tool.name)))
		.filter((tool) => elsewhere.size === 0 || (tool.namespace !== undefined && !elsewhere.has(tool.namespace.name)))
		.map((tool) => tool.name);
}

export function passedOn(argv: readonly string[], cwd: string): string[] {
	const found: string[] = [];
	const extension = (value: string) => found.push("--extension", /^(?:[A-Za-z][A-Za-z0-9+.-]*:|~|\/)/.test(value) ? value : path.resolve(cwd, value));
	// Read as pi reads it: what stands where a value is expected is that value, and what
	// follows `--` is a message, whatever either looks like.
	for (let index = 0; index < argv.length; index++) {
		const arg = argv[index];
		const next = argv[index + 1];
		if (arg === "--") break;
		if (PASSED_ON.includes(arg)) found.push(arg);
		else if (PASSED_ON_WITH_VALUE.includes(arg) && next !== undefined) extension(argv[++index]);
		// The other switches take a value only when it does not start with a dash: such a
		// value is none of the switches looked for here.
		else if (TAKES_THE_NEXT.includes(arg) && next !== undefined) index++;
	}
	return found;
}

/** Whether this process is pi itself, whose command line is then pi's. */
export function runsAsPi(facts: Pick<ProcessFacts, "isPi" | "title"> = { isPi: process.env.PI_CODING_AGENT === "true", title: process.title }): boolean {
	return facts.isPi && /^pi(?:-rpc)?$/.test(facts.title);
}

interface PendingRequest {
	resolve(data: unknown): void;
	reject(error: Error): void;
}

export class AgentProcess {
	private readonly options: AgentProcessOptions;
	private process: ChildProcess | undefined;
	private buffer = "";
	private requestCount = 0;
	private readonly pending = new Map<string, PendingRequest>();
	private exit: AgentExit | undefined;
	private readonly exitWaiters: (() => void)[] = [];
	stderr = "";

	constructor(options: AgentProcessOptions) {
		this.options = options;
	}

	get exited(): boolean {
		return this.exit !== undefined;
	}

	start(): void {
		const invocation = this.options.command
			? { command: this.options.command, args: this.options.args }
			: piInvocation(this.options.args);
		let child: ChildProcess;
		try {
			child = spawn(invocation.command, invocation.args, {
				cwd: this.options.cwd,
				env: this.options.env,
				shell: false,
				stdio: ["pipe", "pipe", "pipe"],
			});
		} catch (error) {
			this.finish({ code: null, signal: null, error: error instanceof Error ? error : new Error(String(error)) });
			return;
		}
		this.process = child;
		child.stdout?.on("data", (chunk: Buffer) => this.read(chunk.toString("utf8")));
		child.stderr?.on("data", (chunk: Buffer) => {
			this.stderr += chunk.toString("utf8");
		});
		// A child that died makes later writes fail; the exit handler reports it.
		child.stdin?.on("error", () => {});
		child.on("error", (error) => {
			// Started by name and not found: say where it was looked for.
			const missing = (error as NodeJS.ErrnoException).code === "ENOENT" && !path.isAbsolute(invocation.command);
			this.finish({ code: null, signal: null, error: missing ? new Error(`"${invocation.command}" was not found on PATH (${this.options.env?.PATH ?? process.env.PATH ?? ""})`) : error });
		});
		child.on("close", (code, signal) => {
			if (this.buffer.trim()) this.handleLine(this.buffer);
			this.buffer = "";
			this.finish({ code, signal });
		});
	}

	/** Split the stream on LF only: other Unicode line separators are legal inside JSON strings. */
	private read(text: string): void {
		this.buffer += text;
		const lines = this.buffer.split("\n");
		this.buffer = lines.pop() ?? "";
		for (const line of lines) this.handleLine(line);
	}

	private handleLine(rawLine: string): void {
		const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
		if (!line.trim()) return;
		let record: { type?: string; id?: string; [key: string]: unknown };
		try {
			record = JSON.parse(line);
		} catch {
			// Stdout is reserved for protocol records; anything else is noise from the child.
			return;
		}
		this.options.onRecord?.(record);
		if (record.type === "response") {
			const waiter = record.id ? this.pending.get(record.id) : undefined;
			if (!waiter || !record.id) return;
			this.pending.delete(record.id);
			if (record.success) waiter.resolve(record.data);
			else waiter.reject(new Error(String(record.error ?? "RPC command failed")));
			return;
		}
		if (record.type === "extension_ui_request") {
			void this.answerUiRequest(record as unknown as RpcExtensionUIRequest);
			return;
		}
		if (record.type === "message_end") {
			const message = record.message as Message | undefined;
			if (message && (message.role === "user" || message.role === "assistant" || message.role === "toolResult")) {
				this.options.onMessage(message);
			}
			return;
		}
		if (record.type === "agent_settled") this.options.onSettled();
	}

	private async answerUiRequest(request: RpcExtensionUIRequest): Promise<void> {
		let response: RpcExtensionUIResponse | undefined;
		try {
			response = await this.options.onUiRequest(request);
		} catch {
			response = undefined;
		}
		// A dialog left unanswered would block the child forever; cancel it instead.
		if (!response && DIALOG_METHODS.has(request.method)) {
			response = { type: "extension_ui_response", id: request.id, cancelled: true };
		}
		if (response) this.write(response);
	}

	private write(record: unknown): void {
		const stdin = this.process?.stdin;
		if (!stdin || stdin.destroyed || this.exited) return;
		stdin.write(`${JSON.stringify(record)}\n`);
	}

	private request(command: Record<string, unknown>): Promise<unknown> {
		if (this.exited || !this.process) return Promise.reject(new Error("The agent process is not running"));
		const id = `claw-${++this.requestCount}`;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.write({ ...command, id });
		});
	}

	/** The slash commands the child registered, with the file each comes from. */
	async commands(): Promise<RegisteredCommand[]> {
		const data = (await this.request({ type: "get_commands" })) as { commands?: { name?: unknown; sourceInfo?: { path?: unknown } }[] } | undefined;
		return (data?.commands ?? []).map((command) => ({ name: String(command.name), path: String(command.sourceInfo?.path ?? "") }));
	}

	/** Start a run. Resolves once the prompt is accepted, with whether a run actually started. */
	async prompt(message: string): Promise<{ started: boolean }> {
		const data = (await this.request({ type: "prompt", message })) as { disposition?: string } | undefined;
		return { started: data?.disposition !== "handled" };
	}

	async abort(): Promise<void> {
		await this.request({ type: "abort" });
	}

	private finish(exit: AgentExit): void {
		if (this.exit) return;
		this.exit = exit;
		const error = new Error("The agent process exited");
		for (const waiter of this.pending.values()) waiter.reject(error);
		this.pending.clear();
		this.options.onExit(exit);
		for (const resolve of this.exitWaiters.splice(0)) resolve();
	}

	private waitForExit(timeoutMs: number): Promise<boolean> {
		if (this.exited) return Promise.resolve(true);
		return new Promise((resolve) => {
			const timer = setTimeout(() => resolve(false), timeoutMs);
			this.exitWaiters.push(() => {
				clearTimeout(timer);
				resolve(true);
			});
		});
	}

	/** Orderly shutdown: close stdin, then SIGTERM, then SIGKILL, waiting `graceMs` at each step. */
	async stop(graceMs = 5000): Promise<void> {
		if (this.exited || !this.process) return;
		this.process.stdin?.end();
		if (await this.waitForExit(graceMs)) return;
		this.process.kill("SIGTERM");
		if (await this.waitForExit(graceMs)) return;
		this.process.kill("SIGKILL");
		await this.waitForExit(graceMs);
	}
}
