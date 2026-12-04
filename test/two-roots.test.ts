import "./fixtures/in-french.ts";
/**
 * This package loaded from two roots in one session, with a pi that records and keeps every
 * extension it is given, as pi does: such a session runs nothing and names both roots.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import { PACKAGE_ROOT } from "./pi-under-test.ts";
import { storeLayout } from "./store-layout.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;
interface Instance {
	file: string;
	handlers: Map<string, Handler>;
}

let loads = 0;

/**
 * One session of a recording pi with the permission extension of each root given, loaded in
 * that order. A command two extensions register is listed with a number, as pi lists it.
 */
async function session(roots: readonly string[], mode: string, project: string): Promise<{ call(toolName: string, input: Record<string, unknown>): Promise<{ block?: boolean; reason?: string } | undefined>; shown: string[]; decided: string[] }> {
	const registered: { name: string; file: string }[] = [];
	const instances: Instance[] = [];
	const shown: string[] = [];
	const decided: string[] = [];
	const listed = () =>
		registered.map((command, index) => {
			const twins = registered.filter((other) => other.name === command.name);
			return { name: twins.length > 1 ? `${command.name}:${registered.slice(0, index + 1).filter((other) => other.name === command.name).length}` : command.name, source: "extension", sourceInfo: { path: command.file } };
		});
	for (const root of roots) {
		const file = path.join(root, "extensions", "permissions", "index.ts");
		const { default: permissions } = (await import(`${pathToFileURL(file).href}?two=${loads++}`)) as { default: (pi: unknown) => void };
		const handlers = new Map<string, Handler>();
		const entries: unknown[] = [];
		permissions(
			new Proxy(
				{},
				{
					get: (_target, name) => {
						if (name === "on") return (event: string, handler: Handler) => handlers.set(event, handler);
						if (name === "registerCommand") return (command: string) => registered.push({ name: command, file });
						if (name === "getCommands") return listed;
						if (name === "appendEntry") return (customType: string, data: unknown) => entries.push({ type: "custom", customType, data });
						if (name === "getAllTools" || name === "getActiveTools") return () => [];
						if (name === "getFlag") return (flag: string) => (flag === "permission-mode" ? mode : undefined);
						return () => undefined;
					},
				},
			),
		);
		instances.push({ file, handlers });
	}
	const theme = new Proxy({}, { get: () => (...parts: string[]) => parts[parts.length - 1] });
	const none = async () => undefined;
	const ui = { theme, notify: (text: string) => shown.push(text), setStatus: () => undefined, setWidget: () => undefined, select: async () => "Autoriser une fois", confirm: none, input: none, editor: none };
	const sessionManager = { getSessionId: () => "a-session", getSessionFile: () => undefined, getBranch: () => [] };
	const ctx = () => ({ hasUI: true, ui, cwd: project, mode: "rpc", isProjectTrusted: () => false, sessionManager });
	for (const instance of instances) await (instance.handlers.get("session_start") as Handler)({ reason: "startup" }, ctx());
	return {
		shown,
		decided,
		// pi asks each extension in the order it loaded them, and the first that blocks ends the call.
		call: async (toolName, input) => {
			const toolCallId = `call-${Math.random()}`;
			let result: { block?: boolean; reason?: string } | undefined;
			for (const instance of instances) {
				const answer = (await (instance.handlers.get("tool_call") as Handler)({ toolName, toolCallId, input }, ctx())) as { block?: boolean; reason?: string } | undefined;
				decided.push(`${instance.file}: ${answer?.block ? "blocked" : "let through"}`);
				if (answer) result = answer;
				if (answer?.block) break;
			}
			for (const instance of instances) await instance.handlers.get("tool_execution_end")?.({ toolName, toolCallId }, ctx());
			return result;
		},
	};
}

describe("this package loaded from two roots in one session", () => {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-two-roots-")));
	const project = path.join(root, "project");
	mkdirSync(project, { recursive: true });
	process.env.PI_CODING_AGENT_DIR = path.join(root, "agent");
	mkdirSync(path.join(root, "agent", "sepia"), { recursive: true });
	// A second copy of the package somewhere else, as a store beside a checkout is.
	const other = storeLayout(path.join(root, "home")).pkg;

	it("runs nothing, in bypass too, and names both roots", async () => {
		for (const roots of [
			[PACKAGE_ROOT, other],
			[other, PACKAGE_ROOT],
		]) {
			const both = await session(roots, "bypass", project);
			assert.equal(both.shown.length, 2, JSON.stringify(both.shown));
			for (const notice of both.shown) {
				assert.match(notice, /Aucune action ne s'exécute/);
				for (const place of roots) assert.ok(notice.includes(place), `${notice} names ${place}`);
			}
			for (const [tool, input] of [
				["bash", { command: "ls" }],
				["read", { path: "a.txt" }],
				["write", { path: "a.txt", content: "x" }],
			] as [string, Record<string, unknown>][]) {
				const answer = await both.call(tool, input);
				assert.equal(answer?.block, true, tool);
				assert.match(answer?.reason ?? "", /sepia is loaded from 2 places in this session/);
				for (const place of roots) assert.ok(answer?.reason?.includes(place), `${answer?.reason} names ${place}`);
			}
			// The first copy asked ends the call: neither lets it through.
			assert.ok(
				both.decided.every((line) => line.endsWith("blocked")),
				JSON.stringify(both.decided),
			);
		}
	});

	it("runs as before from one root", async () => {
		for (const single of [PACKAGE_ROOT, other]) {
			const one = await session([single], "bypass", project);
			assert.deepEqual(one.shown, []);
			assert.equal(await one.call("bash", { command: "ls" }), undefined);
		}
	});

	it("runs nothing when the same root is loaded twice", async () => {
		const twice = await session([PACKAGE_ROOT, PACKAGE_ROOT], "bypass", project);
		assert.equal((await twice.call("bash", { command: "ls" }))?.block, true);
		assert.match(twice.shown.join("\n"), /sepia is loaded 2 times in this session/);
	});
});
