/**
 * A session whose permission checks could not be set up. pi goes on when a handler of
 * `session_start` throws, so the session would run with the state the extension was created
 * with: no rule, the default mode. Nothing may run in it instead.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import permissions from "../extensions/permissions/index.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

/** The permission extension loaded with a pi that keeps its handlers, in a project of its own. */
function load(): { handlers: Map<string, Handler>; ctx: (broken: boolean) => unknown; shown: string[] } {
	const handlers = new Map<string, Handler>();
	const pi = new Proxy(
		{},
		{
			get: (_target, name) => {
				if (name === "on") return (event: string, handler: Handler) => handlers.set(event, handler);
				if (name === "getAllTools" || name === "getActiveTools") return () => [];
				return () => undefined;
			},
		},
	);
	(permissions as (pi: unknown) => void)(pi);
	const root = mkdtempSync(path.join(os.tmpdir(), "pi-claw-startup-"));
	const project = path.join(root, "project");
	mkdirSync(project);
	const shown: string[] = [];
	const theme = new Proxy({}, { get: () => (...parts: string[]) => parts[parts.length - 1] });
	const ui = { theme, notify: (text: string) => shown.push(text), setStatus: () => undefined, setWidget: () => undefined };
	const ctx = (broken: boolean) => ({
		hasUI: true,
		ui,
		cwd: project,
		mode: "rpc",
		isProjectTrusted: () => false,
		sessionManager: {
			getSessionFile: () => undefined,
			getBranch: () => {
				if (broken) throw new Error("the session cannot be read");
				return [];
			},
		},
	});
	return { handlers, ctx, shown };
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
