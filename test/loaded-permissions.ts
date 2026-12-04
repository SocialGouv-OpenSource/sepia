/**
 * The permission extension loaded with a pi that records what it is asked, in a project and
 * an agent directory of its own on disk. The decisions are the extension's: `tool_call` is
 * its real handler, the files are real.
 */
import "./fixtures/in-french.ts";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type Handler = (event: unknown, ctx: unknown) => unknown;

export interface Loaded {
	handlers: Map<string, Handler>;
	/** What was notified. */
	shown: string[];
	/** The questions put, in order. */
	dialogs: { title: string; options: string[] }[];
	/** The widgets set and the questions put, in the order they came. */
	seen: ({ widget: string; lines: string[] | undefined } | { select: string })[];
	/** The commands the extension registered, by name. */
	commands: Map<string, (args: string, ctx: unknown) => unknown>;
	/** The tools the extension registered, by name. */
	tools: Map<string, { execute: (...args: unknown[]) => Promise<unknown> }>;
	/** The statuses set, in order: a key and its text, none where it was taken away. */
	statuses: { key: string; text: string | undefined }[];
	/** The module this instance was loaded from: its exports are this instance's own. */
	module: Record<string, unknown>;
	ctx: () => unknown;
}

/** A project and an agent directory under a folder of their own. pi is told of the agent directory by its environment. */
export function place(): { root: string; project: string; agentDir: string } {
	const root = mkdtempSync(path.join(os.tmpdir(), "sepia-loaded-"));
	const project = path.join(root, "project");
	const agentDir = path.join(root, "agent");
	mkdirSync(project, { recursive: true });
	mkdirSync(path.join(agentDir, "sepia"), { recursive: true });
	process.env.PI_CODING_AGENT_DIR = agentDir;
	return { root, project, agentDir };
}

export function files(base: string, contents: Record<string, string>): void {
	for (const [relative, content] of Object.entries(contents)) {
		const file = path.join(base, relative);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, content);
	}
}

let loads = 0;

/**
 * A fresh instance of the extension, started in `project` in the mode given. Every question is
 * refused, unless `answer` chooses. `from` is the root of the package the extension is loaded
 * from, this checkout unless another copy is named: what the extension finds of itself
 * (`import.meta.url`) is that copy. `screen` is the mode pi runs in (RPC unless told). A text
 * asked for is `typed`, none unless told.
 */
export async function load(project: string, mode: string, { from, answer, screen = "rpc", typed }: { from?: string; answer?: (title: string, options: string[]) => string; screen?: string; typed?: string } = {}): Promise<Loaded> {
	const entry = from === undefined ? new URL("../extensions/permissions/index.ts", import.meta.url).href : pathToFileURL(path.join(from, "extensions", "permissions", "index.ts")).href;
	// The extension keeps its state in its closure: each load is a module of its own.
	const module = (await import(`${entry}?load=${loads++}`)) as { default: (pi: unknown) => void } & Record<string, unknown>;
	const permissions = module.default;
	const handlers = new Map<string, Handler>();
	const commands = new Map<string, (args: string, ctx: unknown) => unknown>();
	const tools: Loaded["tools"] = new Map();
	const statuses: Loaded["statuses"] = [];
	const entries: unknown[] = [];
	const pi = new Proxy(
		{},
		{
			get: (_target, name) => {
				if (name === "on") return (event: string, handler: Handler) => handlers.set(event, handler);
				if (name === "registerCommand") return (command: string, options: { handler: (args: string, ctx: unknown) => unknown }) => commands.set(command, options.handler);
				if (name === "registerTool") return (tool: { name: string; execute: (...args: unknown[]) => Promise<unknown> }) => tools.set(tool.name, tool);
				if (name === "appendEntry") return (customType: string, data: unknown) => entries.push({ type: "custom", customType, data });
				if (name === "getAllTools" || name === "getActiveTools") return () => [];
				// What pi lists: each command with the file of the extension that registered it.
				if (name === "getCommands") return () => [...commands.keys()].map((command) => ({ name: command, sourceInfo: { path: fileURLToPath(entry) } }));
				if (name === "getFlag") return (flag: string) => (flag === "permission-mode" ? mode : undefined);
				return () => undefined;
			},
		},
	);
	permissions(pi);
	const shown: string[] = [];
	const dialogs: { title: string; options: string[] }[] = [];
	const seen: Loaded["seen"] = [];
	const theme = new Proxy({}, { get: () => (...parts: string[]) => parts[parts.length - 1] });
	const none = async () => undefined;
	const ui = {
		theme,
		notify: (text: string) => shown.push(text),
		setStatus: (key: string, text: string | undefined) => { statuses.push({ key, text }); },
		setWidget: (widget: string, lines: string[] | undefined) => { seen.push({ widget, lines }); },
		select: async (title: string, options: string[]) => {
			dialogs.push({ title, options });
			seen.push({ select: title });
			return answer?.(title, options) ?? "Refuser";
		},
		confirm: none,
		input: async () => typed,
		editor: none,
	};
	const sessionManager = { getSessionId: () => "a-session", getSessionFile: () => undefined, getBranch: () => entries };
	const ctx = () => ({ hasUI: true, ui, cwd: project, mode: screen, isProjectTrusted: () => false, sessionManager });
	await (handlers.get("session_start") as Handler)({ reason: "startup" }, ctx());
	return { handlers, shown, dialogs, seen, commands, tools, statuses, module, ctx };
}

/** One call through the extension: whether a question was put, and the reason of a refusal. */
export async function call(loaded: Loaded, toolName: string, input: Record<string, unknown>): Promise<{ asked: string | undefined; refused: string | undefined }> {
	const before = loaded.dialogs.length;
	const toolCallId = `call-${Math.random()}`;
	const result = (await (loaded.handlers.get("tool_call") as Handler)({ toolName, toolCallId, input }, loaded.ctx())) as { block?: boolean; reason?: string } | undefined;
	// pi ends every call it prepared: what the extension keeps of this one goes with it.
	await (loaded.handlers.get("tool_execution_end") as Handler | undefined)?.({ toolName, toolCallId }, loaded.ctx());
	return { asked: loaded.dialogs.length > before ? loaded.dialogs[loaded.dialogs.length - 1].title : undefined, refused: result?.block ? (result.reason ?? "") : undefined };
}
