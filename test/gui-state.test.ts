/**
 * The state the GUI's server holds of a thread: what each record says of it, and the bounds of
 * each part, held at several sizes.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CUT, MAX_CALLS, MAX_KEYS, MAX_NAME, MAX_STATUS, MAX_WIDGET, MAX_WIDGET_LINES, ThreadState } from "../gui/thread-state.ts";

const status = (key: unknown, text?: unknown) => ({ type: "extension_ui_request", id: "x", method: "setStatus", statusKey: key, statusText: text });
const widget = (key: unknown, lines?: unknown) => ({ type: "extension_ui_request", id: "x", method: "setWidget", widgetKey: key, widgetLines: lines });
const call = (type: string, id: unknown, name: unknown = "bash") => ({ type, toolCallId: id, toolName: name, args: {} });
type Snapshot = { statuses: { key: string; text: string }[]; widgets: { key: string; lines: string[] }[]; running: boolean; calls: { id: string; name: string; state: string }[]; exit: unknown };
const taken = (...records: Record<string, unknown>[]): Snapshot => {
	const state = new ThreadState();
	for (const record of records) state.take(record);
	return state.snapshot() as Snapshot;
};

describe("the state the GUI holds of a thread", () => {
	it("holds the latest status and widget of each key, in the order each was last set, and lets a cleared one go", () => {
		const state = taken(status("mode", "défaut"), widget("todo", ["☐ a"]), status("classifier", "classification…"), status("mode", "demander"), status("classifier"), widget("plan", ["x"]), widget("plan"), status("other", "o"));
		assert.deepEqual([state.statuses, state.widgets], [[{ key: "mode", text: "demander" }, { key: "other", text: "o" }], [{ key: "todo", lines: ["☐ a"] }]]);
		// Other requests, and records that say nothing of the thread, change nothing.
		assert.deepEqual(taken({ type: "extension_ui_request", method: "notify", message: "m" }, { type: "message_end", message: {} }, { type: "turn_end" }), { statuses: [], widgets: [], running: false, calls: [], exit: null });
	});
	it("keeps the last MAX_KEYS keys of each kind, at several counts", () => {
		for (const count of [1, MAX_KEYS, MAX_KEYS + 1, 10 * MAX_KEYS]) {
			const keys = Array.from({ length: count }, (_, index) => `k${index}`);
			const state = taken(...keys.flatMap((key) => [status(key, key), widget(key, [key])]));
			const kept = keys.slice(-MAX_KEYS);
			assert.deepEqual([state.statuses.map(({ key }) => key), state.widgets.map(({ key }) => key)], [kept, kept], String(count));
		}
		// A key set again is the last set: the one set longest ago goes first.
		const keys = Array.from({ length: MAX_KEYS }, (_, index) => `k${index}`);
		const state = taken(...keys.map((key) => status(key, key)), status("k0", "again"), status("new", "n"));
		assert.deepEqual(state.statuses.map(({ key }) => key), [...keys.slice(2), "k0", "new"]);
	});
	it("cuts a status, and a widget by its lines and its characters, and marks the cut, at several sizes", () => {
		for (const length of [MAX_STATUS - 1, MAX_STATUS, MAX_STATUS + 1, 100 * MAX_STATUS]) {
			const [held] = taken(status("s", "a".repeat(length))).statuses;
			assert.equal(held.text, length <= MAX_STATUS ? "a".repeat(length) : `${"a".repeat(MAX_STATUS)}${CUT}`, String(length));
		}
		// A pair of surrogates is never split.
		assert.equal(taken(status("s", `${"a".repeat(MAX_STATUS - 1)}😀`)).statuses[0].text, `${"a".repeat(MAX_STATUS - 1)}${CUT}`);
		for (const count of [MAX_WIDGET_LINES, MAX_WIDGET_LINES + 1, 10 * MAX_WIDGET_LINES]) {
			const lines = taken(widget("w", Array.from({ length: count }, () => "l"))).widgets[0].lines;
			assert.deepEqual(lines, count <= MAX_WIDGET_LINES ? Array(count).fill("l") : [...Array(MAX_WIDGET_LINES).fill("l"), CUT], String(count));
		}
		for (const length of [MAX_WIDGET / 2, MAX_WIDGET, MAX_WIDGET + 1, 100 * MAX_WIDGET]) {
			const lines = taken(widget("w", ["a".repeat(MAX_WIDGET / 2), "b".repeat(length)])).widgets[0].lines;
			assert.ok(lines.join("").length <= MAX_WIDGET + CUT.length, String(length));
			assert.deepEqual(lines, length <= MAX_WIDGET / 2 ? ["a".repeat(MAX_WIDGET / 2), "b".repeat(length)] : ["a".repeat(MAX_WIDGET / 2), `${"b".repeat(MAX_WIDGET / 2)}${CUT}`], String(length));
		}
		// What a page could be sent of every part at its bound stays under a megabyte of characters.
		const most = taken(...Array.from({ length: 2 * MAX_KEYS }, (_, index) => [status(`${index}`.padEnd(MAX_NAME, "k"), "s".repeat(10 * MAX_STATUS)), widget(`${index}`.padEnd(MAX_NAME, "k"), Array.from({ length: 2 * MAX_WIDGET_LINES }, () => "w".repeat(MAX_WIDGET)))]).flat(), ...Array.from({ length: 2 * MAX_CALLS }, (_, index) => call("tool_execution_start", `${index}`.padEnd(MAX_NAME, "c"), "n".repeat(MAX_NAME))));
		assert.ok(JSON.stringify(most).length < 1_000_000, String(JSON.stringify(most).length));
	});
	it("holds no key, id or name longer than MAX_NAME, nor a key that is no string", () => {
		const long = "k".repeat(MAX_NAME + 1);
		const state = taken(status(long, "s"), widget(long, ["w"]), status(7, "s"), widget(null, ["w"]), call("tool_execution_start", long), call("tool_execution_start", "c", long), status("k".repeat(MAX_NAME), "kept"));
		assert.deepEqual([state.statuses, state.widgets, state.calls], [[{ key: "k".repeat(MAX_NAME), text: "kept" }], [], [{ id: "c", name: "", state: "started" }]]);
	});
	it("follows a run and its tool calls: started, running, ended, all of them over when the run settles or the child ends", () => {
		let state = new ThreadState();
		const snapshot = () => state.snapshot() as Snapshot;
		state.take({ type: "agent_start" });
		state.take(call("tool_execution_start", "a")); state.take(call("tool_execution_start", "b", "read")); state.take(call("tool_execution_update", "a"));
		assert.deepEqual([snapshot().running, snapshot().calls], [true, [{ id: "a", name: "bash", state: "running" }, { id: "b", name: "read", state: "started" }]]);
		state.take(call("tool_execution_end", "b"));
		assert.deepEqual(snapshot().calls, [{ id: "a", name: "bash", state: "running" }]);
		state.take({ type: "agent_settled", aborted: false });
		assert.deepEqual([snapshot().running, snapshot().calls], [false, []]);
		state = new ThreadState();
		state.take({ type: "agent_start" }); state.take(call("tool_execution_start", "a"));
		state.take({ type: "child_exit", code: null, signal: "SIGKILL" });
		assert.deepEqual([snapshot().running, snapshot().calls, snapshot().exit], [false, [], { code: null, signal: "SIGKILL" }]);
	});
	it("holds the last MAX_CALLS tool calls, at several counts", () => {
		for (const count of [MAX_CALLS, MAX_CALLS + 1, 10 * MAX_CALLS]) {
			const ids = Array.from({ length: count }, (_, index) => `c${index}`);
			assert.deepEqual(taken(...ids.map((id) => call("tool_execution_start", id))).calls.map(({ id }) => id), ids.slice(-MAX_CALLS), String(count));
		}
	});
});
