import "./fixtures/in-french.ts";
/**
 * A session whose permission checks could not be set up. pi goes on when a handler of
 * `session_start` throws, so the session would run with the state the extension was created
 * with: no rule, the default mode. Nothing may run in it instead.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import permissions from "../extensions/permissions/index.ts";
import { ENV_GUI_PROJECT } from "../extensions/shared/env.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

/**
 * The permission extension loaded with a pi that keeps its handlers, in a project of its own;
 * `environment` sets variables of the process, given the project, before it loads.
 */
function load(environment: (project: string) => Record<string, string> = () => ({})): {
	handlers: Map<string, Handler>;
	commands: Map<string, { handler(args: string, ctx: unknown): Promise<void> }>;
	entries: { type: string; customType: string; data: unknown }[];
	ctx: (broken: boolean, branch?: unknown[]) => unknown;
	shown: string[];
} {
	const handlers = new Map<string, Handler>();
	const commands = new Map<string, { handler(args: string, ctx: unknown): Promise<void> }>();
	const entries: { type: string; customType: string; data: unknown }[] = [];
	const pi = new Proxy(
		{},
		{
			get: (_target, name) => {
				if (name === "on") return (event: string, handler: Handler) => handlers.set(event, handler);
				if (name === "registerCommand") return (command: string, definition: { handler(args: string, ctx: unknown): Promise<void> }) => commands.set(command, definition);
				if (name === "appendEntry") return (customType: string, data: unknown) => entries.push({ type: "custom", customType, data });
				if (name === "getAllTools" || name === "getActiveTools") return () => [];
				return () => undefined;
			},
		},
	);
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-startup-")));
	const project = path.join(root, "project");
	mkdirSync(project);
	Object.assign(process.env, environment(project));
	(permissions as (pi: unknown) => void)(pi);
	const shown: string[] = [];
	const theme = new Proxy({}, { get: () => (...parts: string[]) => parts[parts.length - 1] });
	const none = async () => undefined;
	const ui = { theme, notify: (text: string) => shown.push(text), setStatus: () => undefined, setWidget: () => undefined, select: none, confirm: none, input: none, editor: none };
	const ctx = (broken: boolean, branch?: unknown[]) => ({
		hasUI: true,
		ui,
		cwd: project,
		mode: "rpc",
		isProjectTrusted: () => false,
		sessionManager: {
			getSessionFile: () => undefined,
			getBranch: () => {
				if (broken) throw new Error("the session cannot be read");
				return branch ?? entries;
			},
		},
	});
	return { handlers, commands, entries, ctx, shown };
}

const read = { toolName: "read", toolCallId: "1", input: { path: "notes.txt" } };

describe("a session whose permission checks could not be set up", () => {
	it("runs nothing, and says why", async () => {
		const { handlers, ctx, shown } = load();
		await (handlers.get("session_start") as Handler)({ reason: "startup" }, ctx(true));
		assert.ok(shown.some((text) => text.includes("n'a pas pu démarrer") && text.includes("the session cannot be read")), JSON.stringify(shown));
		const result = (await (handlers.get("tool_call") as Handler)(read, ctx(false))) as { block?: boolean; reason?: string } | undefined;
		assert.equal(result?.block, true);
		assert.match(result?.reason ?? "", /did not start \(the session cannot be read\)/);
	});

	it("runs nothing before the session has started", async () => {
		const { handlers, ctx } = load();
		const result = (await (handlers.get("tool_call") as Handler)(read, ctx(false))) as { block?: boolean } | undefined;
		assert.equal(result?.block, true);
	});

	it("checks calls as usual once a start has gone through", async () => {
		const { handlers, ctx } = load();
		await (handlers.get("session_start") as Handler)({ reason: "startup" }, ctx(true));
		await (handlers.get("session_start") as Handler)({ reason: "reload" }, ctx(false));
		assert.equal(await (handlers.get("tool_call") as Handler)(read, ctx(false)), undefined);
	});
});

describe("a thread of the GUI", () => {
	// The project a GUI server named is kept for the process: each test sets it, then lets it go.
	const forget = () => { delete (globalThis as { [key: symbol]: unknown })[Symbol.for("sepia.guiProject")]; };

	it("runs nothing in a session that works in another folder than the project its server started it for, and says why", async () => {
		const elsewhere = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-startup-elsewhere-")));
		try {
			const { handlers, ctx, shown } = load(() => ({ [ENV_GUI_PROJECT]: elsewhere }));
			await (handlers.get("session_start") as Handler)({ reason: "fork" }, ctx(false));
			assert.ok(shown.some((text) => text.includes("n'a pas pu démarrer") && text.includes("not in the project the GUI server started it for")), JSON.stringify(shown));
			const result = (await (handlers.get("tool_call") as Handler)(read, ctx(false))) as { block?: boolean } | undefined;
			assert.equal(result?.block, true);
		} finally { forget(); }
	});

	it("checks calls as usual in the project its server named, and leaves the name to none of the commands and agents it starts", async () => {
		try {
			const { handlers, ctx } = load((project) => ({ [ENV_GUI_PROJECT]: project }));
			assert.equal(process.env[ENV_GUI_PROJECT], undefined);
			await (handlers.get("session_start") as Handler)({ reason: "startup" }, ctx(false));
			assert.equal(await (handlers.get("tool_call") as Handler)(read, ctx(false)), undefined);
		} finally { forget(); }
	});
});

describe("a move to another point of the conversation", () => {
	it("writes the mode in force on the branch it lands on, when that branch says another", async () => {
		const { handlers, commands, entries, ctx } = load();
		await (handlers.get("session_start") as Handler)({ reason: "startup" }, ctx(false));
		await (commands.get("permissions") as { handler(args: string, ctx: unknown): Promise<void> }).handler("plan", ctx(false));
		assert.deepEqual(entries[entries.length - 1].data, { mode: "plan" });
		const written = entries.length;
		// The branch the move lands on ends before the mode was chosen: a later start would read the older one.
		await (handlers.get("session_tree") as Handler)({}, ctx(false, entries.slice(0, written - 1)));
		assert.equal(entries.length, written + 1);
		assert.deepEqual(entries[entries.length - 1].data, { mode: "plan" });
		// Nothing is written when the branch already says so.
		await (handlers.get("session_tree") as Handler)({}, ctx(false));
		assert.equal(entries.length, written + 1);
	});
});
