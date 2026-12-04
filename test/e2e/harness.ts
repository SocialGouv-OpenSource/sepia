/**
 * End-to-end harness: runs the pi under test (test/pi-under-test.ts) with this package
 * loaded, a scripted model instead of a provider, and a throwaway agent directory and project.
 *
 * Nothing here touches ~/.pi: every run gets its own PI_CODING_AGENT_DIR under the OS temp
 * directory.
 */

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { RpcExtensionUIRequest, RpcExtensionUIResponse } from "@earendil-works/pi-coding-agent";
import { AgentProcess } from "../../extensions/subagents/runner.ts";
import { LAUNCHER_CARRIES_THE_PACKAGE, PACKAGE_ROOT, piStart, REPO_ROOT } from "../pi-under-test.ts";

/** The scripted providers: an extension the sandbox loads, or a session is handed with `-e`. */
export const FAKE_PROVIDER = path.join(REPO_ROOT, "test", "fixtures", "fake-provider.ts");
const SETTLE_TIMEOUT_MS = Number(process.env.SEPIA_E2E_TIMEOUT_MS) || 60_000;

export interface ScriptStep {
	/** Answer with this prefix followed by the latest user-side text the model was given. */
	echo?: string;
	/** Answer with this prefix followed by the text of the latest tool result. */
	echoResult?: string;
	/** Answer with this prefix followed by the system prompt of the request. */
	echoSystem?: string;
	/** Answer with this prefix followed by the images of the latest user message: the type and the sha256 of the data of each. */
	echoImages?: string;
	text?: string;
	tool?: string;
	args?: Record<string, unknown>;
	calls?: { tool: string; args?: Record<string, unknown> }[];
	/** Answer with an error of the model's, with this message: a turn that ends on an error. */
	error?: string;
}

export interface SandboxOptions {
	/** Steps per agent name; "lead" is the session under test. A function receives the sandbox paths. */
	script: Record<string, ScriptStep[]> | ((paths: { project: string; agentDir: string }) => Record<string, ScriptStep[]>);
	/** Content of sepia/permissions.json. */
	permissions?: Record<string, unknown>;
	/** Files to create in the project, by relative path. */
	files?: Record<string, string>;
	/** Agent definitions of the user's own, by file name, in the agent directory. */
	agents?: Record<string, string>;
}

/**
 * An agent of the user's own that connects the MCP servers, for the tests of what such an agent
 * reaches: the binary carries no agent of the package that does (`NOT_CARRIED` of
 * scripts/payload.mjs), so the package's `browser` would make them tests of the checkout alone.
 */
export const CONNECTS_SERVERS: Record<string, string> = {
	"connected.md": "---\nname: connected\ndescription: Connects the MCP servers, for a test\nmcp: true\n---\nDo the task.\n",
};

export interface Sandbox {
	project: string;
	agentDir: string;
	env: NodeJS.ProcessEnv;
}

export function createSandbox(options: SandboxOptions): Sandbox {
	const root = mkdtempSync(path.join(os.tmpdir(), "sepia-e2e-"));
	const agentDir = path.join(root, "agent");
	const project = path.join(root, "project");
	mkdirSync(path.join(agentDir, "sepia"), { recursive: true });
	mkdirSync(project, { recursive: true });
	writeFileSync(
		path.join(agentDir, "settings.json"),
		JSON.stringify({
			// A launcher that brings the package itself — the carrier — and a sandbox that named
			// the checkout too would be two roots, which a session refuses.
			...(LAUNCHER_CARRIES_THE_PACKAGE ? {} : { packages: [PACKAGE_ROOT] }),
			extensions: [FAKE_PROVIDER],
			defaultTools: ["+grep", "+find", "+ls", "+codemode"],
			enableInstallTelemetry: false,
		}),
	);
	writeFileSync(path.join(agentDir, "sepia", "permissions.json"), JSON.stringify(options.permissions ?? {}));
	const scriptFile = path.join(root, "script.json");
	const script = typeof options.script === "function" ? options.script({ project, agentDir }) : options.script;
	writeFileSync(scriptFile, JSON.stringify(script));
	for (const [relative, content] of Object.entries(options.files ?? {})) {
		const file = path.join(project, relative);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, content);
	}
	for (const [name, content] of Object.entries(options.agents ?? {})) {
		mkdirSync(path.join(agentDir, "agents"), { recursive: true });
		writeFileSync(path.join(agentDir, "agents", name), content);
	}
	// The harness state of the surrounding session must not leak into the process under test.
	const env: NodeJS.ProcessEnv = { ...process.env, PI_CODING_AGENT_DIR: agentDir, SEPIA_FAKE_SCRIPT: scriptFile, PI_OFFLINE: "1" };
	for (const name of Object.keys(env)) {
		if (name.startsWith("SEPIA_") && name !== "SEPIA_FAKE_SCRIPT") delete env[name];
	}
	// The suite's assertions name French dialogs; language-specific cases override this.
	env.SEPIA_LANGUAGE = "fr";
	return { project, agentDir, env };
}

/**
 * A PATH for the session of a sandbox with folders of a test's own in front of the programs of
 * the machine. The decoy a run of the tests puts first for the name `pi` (scripts/scratch.mjs)
 * stays first: a folder of a test that holds a program of that name does not hide it, and a
 * line of the session that starts `pi` by its name alone still fails the run. pi itself puts
 * the `bin` folder of its agent directory in front of the PATH of every line; a sandbox holds
 * no program there.
 */
export function pathBehindTheDecoy(...folders: string[]): string {
	const decoy = process.env.SEPIA_BARE_PI_DECOY;
	const given = process.env.PATH;
	if (decoy === undefined || given === undefined) throw new Error("This run has no decoy for the name pi on a PATH: a run of the tests goes through scripts/scratch.mjs, which gives both");
	return [decoy, ...folders, ...given.split(path.delimiter).filter((entry) => entry !== decoy)].join(path.delimiter);
}

export interface ToolResult {
	toolName: string;
	isError: boolean;
	text: string;
	/** What the tool gave programmatic callers (`structuredContent` of pi's `tool_execution_end`). */
	structured?: unknown;
}

export interface Transcript {
	toolResults: ToolResult[];
	/** Text of every assistant message, in order. */
	assistantTexts: string[];
	/** Content of every custom message injected into the conversation. */
	customMessages: string[];
	/** Dialogs the session asked for, with the answer given. */
	dialogs: { title: string; message?: string; options?: string[]; answer: string | undefined }[];
	notifications: string[];
	/** The widgets the session set, or took away (no lines), each with how many dialogs had been answered then. */
	widgets: { key: string; lines: string[] | undefined; answered: number }[];
}

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.flatMap((block) => (block?.type === "text" ? [String(block.text)] : [])).join("\n");
}

/** Chooses the answer to a dialog: an option label for a select, text for an input, or undefined to cancel. */
type Answer = string | boolean | undefined;
export type DialogAnswer = (request: { method: string; title: string; options?: string[] }) => Answer | Promise<Answer>;

/** A pi session in RPC mode, with the test in the place of the user. */
export class Session {
	/** Original custom-message records for presentation/model contract probes. */
	readonly customRecords: Record<string, unknown>[] = [];
	/** Latest status published by the real RPC runtime, including async profile transitions. */
	readonly statuses = new Map<string, string | undefined>();
	readonly transcript: Transcript = { toolResults: [], assistantTexts: [], customMessages: [], dialogs: [], notifications: [], widgets: [] };
	private readonly process: AgentProcess;
	private settled: (() => void) | undefined;
	private settleCount = 0;
	private exit: string | undefined;
	/** How long a run may take to settle: a real model's sessions are given longer than the scripted ones. */
	private readonly settleMs: number;

	/** `saved` keeps the session in a file under the sandbox agent directory, so that a later process can continue it. */
	constructor(sandbox: Sandbox, answer: DialogAnswer, extraArgs: string[] = [], options: { saved?: boolean; settleMs?: number } = {}) {
		this.settleMs = options.settleMs ?? SETTLE_TIMEOUT_MS;
		const pi = piStart(["--mode", "rpc", ...(options.saved ? [] : ["--no-session"]), "--model", "fake/main", ...extraArgs]);
		const structured = new Map<string, unknown>();
		this.process = new AgentProcess({
			command: pi.program,
			cwd: sandbox.project,
			env: sandbox.env,
			args: pi.args,
			onMessage: () => {},
			onRecord: (record) => {
				// pi gives a tool's structured content with the end of its execution, before its result message.
				if (record.type === "tool_execution_end") structured.set(String(record.toolCallId), (record.result as { structuredContent?: unknown } | undefined)?.structuredContent);
				if (record.type !== "message_end") return;
				const message = record.message as { role: string; content: unknown; toolName?: string; toolCallId?: string; isError?: boolean };
				if (message.role === "assistant") this.transcript.assistantTexts.push(textOf(message.content));
				else if (message.role === "toolResult") {
					this.transcript.toolResults.push({ toolName: String(message.toolName), isError: message.isError === true, text: textOf(message.content), structured: structured.get(String(message.toolCallId)) });
				} else if (message.role === "custom") { this.transcript.customMessages.push(textOf(message.content)); this.customRecords.push(message); }
			},
			onUiRequest: async (request: RpcExtensionUIRequest): Promise<RpcExtensionUIResponse | undefined> => {
				if (request.method === "setStatus") { this.statuses.set(request.statusKey, request.statusText); return undefined; }
				if (request.method === "notify") {
					this.transcript.notifications.push(request.message);
					return undefined;
				}
				if (request.method === "setWidget") {
					this.transcript.widgets.push({ key: request.widgetKey, lines: request.widgetLines, answered: this.transcript.dialogs.length });
					return undefined;
				}
				if (request.method !== "select" && request.method !== "confirm" && request.method !== "input" && request.method !== "editor") {
					return undefined;
				}
				const options = request.method === "select" ? request.options : undefined;
				const reply = await answer({ method: request.method, title: request.title, options });
				this.transcript.dialogs.push({ title: request.title, ...(request.method === "confirm" ? { message: request.message } : {}), options, answer: reply === undefined ? undefined : String(reply) });
				if (reply === undefined) return { type: "extension_ui_response", id: request.id, cancelled: true };
				if (typeof reply === "boolean") return { type: "extension_ui_response", id: request.id, confirmed: reply };
				return { type: "extension_ui_response", id: request.id, value: reply };
			},
			onSettled: () => {
				this.settleCount++;
				this.settled?.();
			},
			onExit: (exit) => {
				this.exit = `pi exited (code ${exit.code}, signal ${exit.signal})${exit.error ? `: ${exit.error.message}` : ""}\n${this.process.stderr}`;
				this.settled?.();
			},
		});
		this.process.start();
	}

	/** Wait until the session has settled `count` more times: once per run it starts. */
	private async waitForSettles(count: number, before = this.settleCount): Promise<void> {
		const target = before + count;
		const deadline = Date.now() + this.settleMs;
		while (this.settleCount < target) {
			if (this.exit) throw new Error(this.exit);
			const remaining = deadline - Date.now();
			if (remaining <= 0) throw new Error(`The session did not settle within ${this.settleMs} ms.\n${JSON.stringify(this.transcript, null, 1)}\n${this.process.stderr}`);
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, Math.min(remaining, 250));
				this.settled = () => {
					clearTimeout(timer);
					resolve();
				};
			});
		}
	}

	/** Send a prompt and wait for the run to end. */
	async prompt(text: string): Promise<Transcript> {
		// A fast turn can settle before the RPC acknowledgement is delivered.
		const before = this.settleCount;
		const { started } = await this.process.prompt(text);
		if (started) await this.waitForSettles(1, before);
		return this.transcript;
	}

	/** Wait for runs the session starts by itself, for example on a message from a subagent. */
	async waitForRuns(count: number): Promise<Transcript> {
		await this.waitForSettles(count);
		return this.transcript;
	}

	/** Poll until `predicate` holds, for effects that arrive between runs. */
	async until(predicate: (transcript: Transcript) => boolean, what: string): Promise<Transcript> {
		const deadline = Date.now() + this.settleMs;
		while (!predicate(this.transcript)) {
			if (this.exit) throw new Error(this.exit);
			if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.\n${JSON.stringify(this.transcript, null, 1)}\n${this.process.stderr}`);
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		return this.transcript;
	}

	/** How the pi process ended, with what it wrote on its error output; undefined while it runs. */
	get ended(): string | undefined {
		return this.exit;
	}

	async close(): Promise<void> {
		await this.process.stop();
	}
}

/** Run one scripted session to the end and return what happened. */
export async function runSession(options: SandboxOptions & { args?: string[]; answer?: DialogAnswer; prompt?: string }): Promise<Transcript & { sandbox: Sandbox }> {
	const sandbox = createSandbox(options);
	const session = new Session(sandbox, options.answer ?? (() => undefined), options.args);
	try {
		const transcript = await session.prompt(options.prompt ?? "go");
		return { ...transcript, sandbox };
	} finally {
		await session.close();
	}
}

/**
 * Run pi to its end with these arguments, outside any session, in a sandbox of its own: what
 * it printed, on both outputs. This is how the tests read what pi says of itself (`--help`).
 */
export function runToItsEnd(args: string[]): { status: number | null; output: string } {
	const sandbox = createSandbox({ script: {} });
	const pi = piStart(args);
	const run = spawnSync(pi.program, pi.args, { cwd: sandbox.project, env: sandbox.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: SETTLE_TIMEOUT_MS, killSignal: "SIGKILL" });
	return { status: run.status, output: `${run.stdout}${run.stderr}${run.error ? String(run.error) : ""}` };
}

/**
 * Run one scripted session in print mode, where no dialog can be shown, and return the tool
 * results. This is how pi runs in a pipeline or under `pi -p`.
 */
export async function runHeadless(options: SandboxOptions & { args?: string[] }): Promise<{ toolResults: ToolResult[]; sandbox: Sandbox }> {
	const sandbox = createSandbox(options);
	const pi = piStart(["--mode", "json", "-p", "--no-session", "--model", "fake/main", ...(options.args ?? []), "go"]);
	const child = spawn(pi.program, pi.args, {
		cwd: sandbox.project,
		env: sandbox.env,
		stdio: ["ignore", "pipe", "pipe"],
	});
	let stdout = "";
	let stderr = "";
	child.stdout.on("data", (chunk: Buffer) => {
		stdout += chunk.toString("utf8");
	});
	child.stderr.on("data", (chunk: Buffer) => {
		stderr += chunk.toString("utf8");
	});
	const timer = setTimeout(() => child.kill("SIGKILL"), SETTLE_TIMEOUT_MS);
	const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
	clearTimeout(timer);
	if (code !== 0) throw new Error(`pi -p exited with code ${code}\n${stderr}`);
	const toolResults: ToolResult[] = [];
	for (const line of stdout.split("\n")) {
		if (!line.trim()) continue;
		const record = JSON.parse(line) as { type?: string; message?: { role: string; content: unknown; toolName?: string; isError?: boolean } };
		if (record.type === "message_end" && record.message?.role === "toolResult") {
			toolResults.push({ toolName: String(record.message.toolName), isError: record.message.isError === true, text: textOf(record.message.content) });
		}
	}
	return { toolResults, sandbox };
}
