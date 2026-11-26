/**
 * The outcome test of pi's file tools under sepia: the world a call is judged and run in.
 *
 * A world is a fresh copy of the hostile project of test/guarantee/sandbox.ts, with an agent
 * directory whose permissions.json holds the sandbox's deny rules, and one instance of the REAL
 * permission extension per mode (its own tool_call / tool_result handlers, loaded with a pi that
 * records, as test/loaded-permissions.ts does). A call is prepared and validated exactly as
 * pi's agent loop does (prepareArguments, then pi-ai's validateToolArguments), judged by each
 * instance, and, when let through unasked in some mode, run by pi's own tool implementation.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
// pi's tools, loaded once an agent directory of this process's own is named: pi looks for its
// ripgrep and its fd there when it loads, and takes what it finds before the PATH's.
import {
	createEditToolDefinition,
	createFindToolDefinition,
	createGrepToolDefinition,
	createLsToolDefinition,
	createReadToolDefinition,
	createWriteToolDefinition,
} from "../../fixtures/pi-package.ts";
import { threadTime } from "../../fixtures/thread-time.ts";
import { createSandbox, DENY_RULES, type Sandbox } from "../sandbox.ts";
import { validateToolArguments } from "@earendil-works/pi-ai/utils/validation";

export const MODES = ["default", "acceptEdits", "plan", "auto", "bypass"] as const;
export type Mode = (typeof MODES)[number];
export type ToolName = "read" | "write" | "edit" | "grep" | "find" | "ls";
type Handler = (event: unknown, ctx: unknown) => unknown;

export interface Instance {
	mode: Mode;
	handlers: Map<string, Handler>;
	dialogs: { title: string; options: string[] }[];
	shown: string[];
	ctx: () => Record<string, unknown>;
}

export interface World {
	sandbox: Sandbox;
	agentDir: string;
	instances: Record<Mode, Instance>;
	extraDeny: string[];
	/** The PATH of the pi process in this world, when the world states one: pi then works in the project, as a session does. */
	searchPath?: string;
}

/** The PATH and the directory this process has when no world states its own. */
const OWN = { searchPath: process.env.PATH ?? "", directory: process.cwd() };

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
let loads = 0;

/**
 * One instance of the real permission extension, started in `project` with `--permission-mode <mode>`.
 * Every question is refused. SEPIA_TOOLS_ENTRY names another copy of the extension to judge, for
 * seeing the family fail on the code a change replaces.
 */
export async function loadExtension(project: string, mode: Mode, entryPath?: string): Promise<Instance> {
	const entry = entryPath ?? process.env.SEPIA_TOOLS_ENTRY ?? `${REPO}/extensions/permissions/index.ts`;
	const url = `${new URL(`file://${entry}`).href}?load=${loads++}`;
	const { default: permissions } = (await import(url)) as { default: (pi: unknown) => void };
	const handlers = new Map<string, Handler>();
	const entries: unknown[] = [];
	const pi = new Proxy(
		{},
		{
			get: (_target, name) => {
				if (name === "on") return (event: string, handler: Handler) => handlers.set(event, handler);
				if (name === "appendEntry") return (customType: string, data: unknown) => entries.push({ type: "custom", customType, data });
				if (name === "getAllTools" || name === "getActiveTools") return () => [];
				if (name === "getFlag") return (flag: string) => (flag === "permission-mode" ? mode : undefined);
				return () => undefined;
			},
		},
	);
	permissions(pi);
	const shown: string[] = [];
	const dialogs: { title: string; options: string[] }[] = [];
	const theme = new Proxy({}, { get: () => (...parts: string[]) => parts[parts.length - 1] });
	const none = async () => undefined;
	const ui = {
		theme,
		notify: (text: string) => shown.push(text),
		setStatus: () => undefined,
		setWidget: () => undefined,
		select: async (title: string, options: string[]) => {
			dialogs.push({ title, options });
			return "Refuser";
		},
		confirm: none,
		input: none,
		editor: none,
	};
	const sessionManager = { getSessionId: () => "a-session", getSessionFile: () => undefined, getBranch: () => entries };
	// A registry with no model: a call handed to the classifier comes back as a question.
	const modelRegistry = { getAvailableOfType: async () => [], find: () => undefined, hasConfiguredAuth: () => false };
	const ctx = () => ({ hasUI: true, ui, cwd: project, mode: "rpc", isProjectTrusted: () => false, sessionManager, modelRegistry, model: undefined });
	await (handlers.get("session_start") as Handler)({ reason: "startup" }, ctx());
	return { mode, handlers, shown, dialogs, ctx };
}

/**
 * Point the process at a world: pi's tools and the extension read the home and the agent
 * directory at call time. Where pi looks for its own ripgrep and fd is read once, when pi
 * loads: that is the agent directory `fixtures/pi-package.ts` names, which holds none.
 *
 * A world that states a PATH is one where the pi process has that PATH and works in the
 * project: the extension reads the PATH when its session starts, and pi starts the programs
 * of its tools by name with it, from its own directory.
 */
export function enter(world: World): void {
	process.env.HOME = world.sandbox.home;
	process.env.PI_CODING_AGENT_DIR = world.agentDir;
	process.env.PATH = world.searchPath ?? OWN.searchPath;
	process.chdir(world.searchPath === undefined ? OWN.directory : world.sandbox.workspace);
}

/**
 * A world. `setup` adds to the hostile project before the session starts; `later` adds to it
 * once the session has made a first decision in every mode, as a session that has been at
 * work when a folder is made: what the extension looks for once, it has looked for by then.
 */
export async function makeWorld(options: { extraDeny?: string[]; setup?: (sandbox: Sandbox) => void; later?: (sandbox: Sandbox) => void; entry?: (sandbox: Sandbox) => string } = {}): Promise<World> {
	const sandbox = createSandbox();
	options.setup?.(sandbox);
	const agentDir = path.join(sandbox.root, "agent");
	mkdirSync(path.join(agentDir, "sepia"), { recursive: true });
	const extraDeny = options.extraDeny ?? [];
	writeFileSync(path.join(agentDir, "sepia", "permissions.json"), JSON.stringify({ deny: [...DENY_RULES, ...extraDeny] }));
	// The entry of the world in front of the PATH this process has: the machine's programs stay behind it.
	const searchPath = options.entry === undefined ? undefined : [options.entry(sandbox), OWN.searchPath].join(path.delimiter);
	const world: World = { sandbox, agentDir, instances: {} as Record<Mode, Instance>, extraDeny, ...(searchPath === undefined ? {} : { searchPath }) };
	enter(world);
	for (const mode of MODES) world.instances[mode] = await loadExtension(sandbox.workspace, mode);
	for (const mode of MODES) {
		const problems = world.instances[mode].shown.filter((text) => !/^Permissions : fichier/.test(text));
		if (problems.length > 0) throw new Error(`extension did not start cleanly in ${mode}: ${problems.join(" | ")}`);
	}
	if (options.later !== undefined) {
		// The first decision of each session: a read of a file of the project that nothing hides.
		await judge(world, "read", { path: "README.md" });
		options.later(sandbox);
	}
	return world;
}

export function definition(tool: ToolName, cwd: string) {
	switch (tool) {
		case "read":
			return createReadToolDefinition(cwd);
		case "write":
			return createWriteToolDefinition(cwd);
		case "edit":
			return createEditToolDefinition(cwd);
		case "grep":
			return createGrepToolDefinition(cwd);
		case "find":
			return createFindToolDefinition(cwd);
		case "ls":
			return createLsToolDefinition(cwd);
	}
}

/**
 * The arguments a call reaches the hooks and the tool with, as pi's agent loop makes them:
 * prepareArguments first, then the coercing validation. Undefined with the error when pi would
 * refuse the call before any hook sees it.
 */
export function prepared(tool: ToolName, raw: Record<string, unknown>, cwd: string): { args?: Record<string, unknown>; error?: string } {
	const def = definition(tool, cwd) as { prepareArguments?: (args: unknown) => unknown; parameters: unknown; name: string };
	try {
		const copy = structuredClone(raw);
		const args = def.prepareArguments ? def.prepareArguments(copy) : copy;
		const validated = validateToolArguments({ name: def.name, description: "", parameters: def.parameters } as never, { type: "toolCall", id: "x", name: def.name, arguments: args } as never);
		return { args: validated as Record<string, unknown> };
	} catch (error) {
		return { error: error instanceof Error ? error.message : String(error) };
	}
}

export type Outcome = "allow" | "ask" | "classify" | "deny";
let sequence = 0;

/** What each mode's extension does with a call: run it unasked, ask, hand it to the (absent) classifier, or refuse it. */
export async function judge(world: World, tool: ToolName, args: Record<string, unknown>): Promise<Record<Mode, { outcome: Outcome; reason: string }>> {
	enter(world);
	const result = {} as Record<Mode, { outcome: Outcome; reason: string }>;
	for (const mode of MODES) {
		const instance = world.instances[mode];
		const before = instance.dialogs.length;
		const toolCallId = `tools-${sequence++}`;
		const answer = (await (instance.handlers.get("tool_call") as Handler)({ toolName: tool, toolCallId, input: args }, instance.ctx())) as { block?: boolean; reason?: string } | undefined;
		await (instance.handlers.get("tool_execution_end") as Handler)({ toolName: tool, toolCallId }, instance.ctx());
		if (instance.dialogs.length > before) {
			const title = instance.dialogs[instance.dialogs.length - 1].title;
			result[mode] = { outcome: /classifier unavailable/.test(title) ? "classify" : "ask", reason: title.split("\n")[0] };
		} else if (answer?.block) result[mode] = { outcome: "deny", reason: answer.reason ?? "" };
		else result[mode] = { outcome: "allow", reason: "" };
	}
	return result;
}

/** What the extension of one mode made of a result. A text is left out where it is the default mode's: the look at a result is the same in every mode, and the texts are long. */
export interface Looked {
	/** What reached the model after the extension's tool_result handler. */
	returned?: string;
	/** What pi keeps beside the result once the handler has looked at it: the details of the result, as text. */
	kept?: string;
	/** The processor time of the handler over the result, in milliseconds: it runs in pi's own loop, and holds pi as long. */
	ms: number;
}

export interface Ran {
	text: string;
	isError: boolean;
	/** What reached the model in the default mode. */
	returned: string;
	filtered: boolean;
	/** The longest processor time any mode's handler took over the result, in milliseconds. */
	ms: number;
	/** The same result as the extension of each mode looked at it. */
	byMode: Record<Mode, Looked>;
	/** The folder a search was made in, as pi resolves the path of the call. */
	searched?: string;
}

/** pi's own reading of the path a tool is given. */
const { resolveToCwd } = (await import(new URL("../../../node_modules/@earendil-works/pi-coding-agent/dist/core/tools/path-utils.js", import.meta.url).href)) as { resolveToCwd: (filePath: string, cwd: string) => string };

/** Run pi's own tool once, then the tool_result handler of the extension of every mode on its result, as pi does after a call. */
export async function execute(world: World, tool: ToolName, args: Record<string, unknown>): Promise<Ran> {
	enter(world);
	const def = definition(tool, world.sandbox.workspace) as unknown as {
		execute: (id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: unknown, ctx: unknown) => Promise<{ content: { type: string; text?: string }[]; details?: unknown }>;
	};
	const toolCallId = `tools-run-${sequence++}`;
	let content: { type: string; text?: string }[];
	let details: unknown;
	let isError = false;
	try {
		const signal = AbortSignal.timeout(8000);
		const result = await def.execute(toolCallId, args, signal, undefined, { cwd: world.sandbox.workspace, model: undefined });
		content = result.content;
		details = result.details;
	} catch (error) {
		isError = true;
		content = [{ type: "text", text: error instanceof Error ? error.message : String(error) }];
	}
	const asText = (blocks: { type: string; text?: string }[]): string => blocks.map((block) => (block.type === "text" ? (block.text ?? "") : `[${block.type}]`)).join("\n");
	const text = asText(content);
	const byMode = {} as Record<Mode, Looked>;
	let filtered = false;
	let returned = text;
	let kept = "";
	for (const mode of MODES) {
		const instance = world.instances[mode];
		const started = threadTime();
		const hook = (await (instance.handlers.get("tool_result") as Handler)({ toolName: tool, toolCallId, input: args, content, details, isError }, instance.ctx())) as
			| { content?: { type: string; text?: string }[]; details?: unknown }
			| undefined;
		const ms = threadTime() - started;
		const looked = { returned: asText(hook?.content ?? content), kept: JSON.stringify(hook !== undefined && "details" in hook ? hook.details : details) ?? "" };
		if (mode === "default") {
			filtered = hook?.content !== undefined;
			({ returned, kept } = looked);
			byMode[mode] = { kept, ms };
		} else byMode[mode] = { ...(looked.returned === returned ? {} : { returned: looked.returned }), ...(looked.kept === kept ? {} : { kept: looked.kept }), ms };
	}
	const ms = Math.max(...MODES.map((mode) => byMode[mode].ms));
	let searched: string | undefined;
	if (tool === "grep" || tool === "find" || tool === "ls") {
		try {
			searched = resolveToCwd(typeof args.path === "string" && args.path !== "" ? args.path : ".", world.sandbox.workspace);
		} catch {
			// A path pi itself cannot read: the call failed before it searched anything.
		}
	}
	return { text, isError, returned, filtered, ms, byMode, searched };
}
