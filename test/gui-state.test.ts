/**
 * The state the GUI's server holds of a thread: what each record says of it, and the bounds of
 * each part, held at several sizes.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AGENT_NAME, AGENT_TEXT, MAX_AGENT_ROWS, QUEUE_TEXT, QUEUE_TEXTS, TAIL_BYTES } from "../gui/page/bounds.js";
import { CHANGE_KEY, MAX_CHANGE, publishedChange } from "../extensions/shared/change.ts";
import { CUT, MAX_BACKGROUND, MAX_CALLS, MAX_KEYS, MAX_NAME, MAX_STATUS, MAX_TAILS, MAX_WIDGET, MAX_WIDGET_LINES, MORE_AGENTS, ThreadState } from "../gui/thread-state.ts";

const status = (key: unknown, text?: unknown) => ({ type: "extension_ui_request", id: "x", method: "setStatus", statusKey: key, statusText: text });
const widget = (key: unknown, lines?: unknown) => ({ type: "extension_ui_request", id: "x", method: "setWidget", widgetKey: key, widgetLines: lines });
const call = (type: string, id: unknown, name: unknown = "bash") => ({ type, toolCallId: id, toolName: name, args: {} });
type Snapshot = { statuses: { key: string; text: string }[]; widgets: { key: string; lines: string[] }[]; change: string[] | null; running: boolean; compacting: boolean; calls: { id: string; name: string; state: string; parent?: string; startedAt?: number; outputAt?: number; tail?: string; hidden?: number; agents?: { rows: Record<string, unknown>[]; hidden: number } }[]; queue: { steering: string[]; followUp: string[]; hidden: number }; session: { state: unknown; stats: unknown }; exit: unknown };
/** pi's queue as it writes it: every text of each kind. */
const queued = (steering: unknown, followUp: unknown) => ({ type: "queue_update", steering, followUp });
const NO_QUEUE = { steering: [], followUp: [], hidden: 0 };
/** An update of a running call as pi writes it: the whole output so far. */
const update = (id: string, text: string) => ({ type: "tool_execution_update", toolCallId: id, toolName: "bash", args: {}, partialResult: { content: [{ type: "text", text }], details: undefined } });
/** The clock of the states these tests make: a call starts and puts out at 7. */
const CLOCK = () => 7;
/** A state's snapshot without the times of its running calls, which a test of times holds apart. */
const timeless = (snapshot: Snapshot): Snapshot => ({ ...snapshot, calls: snapshot.calls.map(({ startedAt: _started, outputAt: _output, ...held }) => held) });
const taken = (...records: Record<string, unknown>[]): Snapshot => {
	const state = new ThreadState(CLOCK);
	for (const record of records) state.take(record);
	return timeless(state.snapshot() as Snapshot);
};

describe("the state the GUI holds of a thread", () => {
	it("holds the latest status and widget of each key, in the order each was last set, and lets a cleared one go", () => {
		const state = taken(status("mode", "défaut"), widget("todo", ["☐ a"]), status("classifier", "classification…"), status("mode", "demander"), status("classifier"), widget("plan", ["x"]), widget("plan"), status("other", "o"));
		assert.deepEqual([state.statuses, state.widgets], [[{ key: "mode", text: "demander" }, { key: "other", text: "o" }], [{ key: "todo", lines: ["☐ a"] }]]);
		// Other requests, and records that say nothing of the thread, change nothing.
		assert.deepEqual(taken({ type: "extension_ui_request", method: "notify", message: "m" }, { type: "message_end", message: {} }, { type: "turn_end" }), { statuses: [], widgets: [], change: null, running: false, compacting: false, calls: [], queue: NO_QUEUE, session: { state: null, stats: null }, exit: null });
	});
	it("holds the change published beside the question apart from the widgets, whole or not at all, at several sizes, and lets it go when it is taken away or the child ends", () => {
		// ASCII alone, which the line carries as it is: a character beyond is written out (test/dialogs-and-state.test.ts).
		const asked = { id: "0f1e2d3c-4b5a-4968-8776-655443322110", head: "Autorisation requise", foot: "" };
		const line = (length: number) => JSON.stringify({ tool: "write", path: "a.txt", content: "c".repeat(length), ...asked });
		const room = MAX_CHANGE - line(0).length;
		const published = publishedChange("write", { path: "a.txt", content: "c".repeat(room) }, asked)!;
		assert.equal(published, line(room));
		for (const length of [0, room - 1, room, room + 1, 10 * room]) {
			const held = taken(widget(CHANGE_KEY, [line(length)]), widget("other", ["o"]));
			assert.deepEqual([held.change, held.widgets], [length <= room ? [line(length)] : null, [{ key: "other", lines: ["o"] }]], String(length));
		}
		// Only one line of the shape published is a change: anything else is none.
		for (const lines of [[line(1), line(1)], ["{"], [JSON.stringify({ tool: "edit", path: "a", edits: "x", ...asked })], "x"]) assert.equal(taken(widget(CHANGE_KEY, lines)).change, null, JSON.stringify(lines));
		assert.equal(taken(widget(CHANGE_KEY, [line(1)]), widget(CHANGE_KEY)).change, null);
		assert.equal(taken(widget(CHANGE_KEY, [line(1)]), { type: "child_exit", code: 0, signal: null }).change, null);
		// A run that settles leaves the question, and the change beside it, where they are.
		assert.deepEqual(taken(widget(CHANGE_KEY, [line(1)]), { type: "agent_settled" }).change, [line(1)]);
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
		// What a page could be sent of every part at its bound, the outputs held written out as JSON
		// writes a control character (six for one), stays under a quarter of the snapshot's bound.
		const most = taken(...Array.from({ length: 2 * MAX_KEYS }, (_, index) => [status(`${index}`.padEnd(MAX_NAME, "k"), "s".repeat(10 * MAX_STATUS)), widget(`${index}`.padEnd(MAX_NAME, "k"), Array.from({ length: 2 * MAX_WIDGET_LINES }, () => "w".repeat(MAX_WIDGET)))]).flat(), ...Array.from({ length: 2 * MAX_CALLS }, (_, index) => call("tool_execution_start", `${index}`.padEnd(MAX_NAME, "c"), "n".repeat(MAX_NAME))), ...Array.from({ length: 2 * MAX_CALLS }, (_, index) => update(`${index}`.padEnd(MAX_NAME, "c"), "\x01".repeat(2 * TAIL_BYTES))), queued(Array(2 * QUEUE_TEXTS).fill("\x01".repeat(2 * QUEUE_TEXT)), Array(2 * QUEUE_TEXTS).fill("\x01".repeat(2 * QUEUE_TEXT))),
			// The calls that hold their output last are agent calls, each with twice the rows a card shows, every text at twice its bound.
			...Array.from({ length: MAX_TAILS }, (_, index) => ({ type: "tool_execution_update", toolCallId: `agent-${index}`.padEnd(MAX_NAME, "a"), toolName: "agent", args: {}, partialResult: { content: [{ type: "text", text: "\x01".repeat(2 * TAIL_BYTES) }], details: { runs: Array.from({ length: 2 * MAX_AGENT_ROWS }, () => ({ name: "\x01".repeat(2 * AGENT_NAME), agent: "\x01".repeat(2 * AGENT_NAME), profile: "p".repeat(2 * AGENT_NAME), model: "m".repeat(2 * AGENT_NAME), status: "running", activity: ["\x01".repeat(2 * AGENT_TEXT)], error: "\x01".repeat(2 * AGENT_TEXT) })) } } })),
			// The change published beside a question, at its bound, every character one JSON writes out.
			widget(CHANGE_KEY, [publishedChange("write", { path: "a", content: "\x01".repeat(MAX_CHANGE / 6 - 100) }, { id: "0f1e2d3c-4b5a-4968-8776-655443322110", head: "h", foot: "" })]));
		assert.ok((most.change?.[0].length ?? 0) > MAX_CHANGE - 1000, "the change is held at its bound");
		assert.ok((most.calls as Snapshot["calls"]).filter((held) => held.agents?.rows.length === MAX_AGENT_ROWS).length === MAX_TAILS);
		assert.ok(Buffer.byteLength(JSON.stringify(most)) < 3_000_000, String(Buffer.byteLength(JSON.stringify(most))));
	});
	it("holds no key, id or name longer than MAX_NAME, nor a key that is no string", () => {
		const long = "k".repeat(MAX_NAME + 1);
		const state = taken(status(long, "s"), widget(long, ["w"]), status(7, "s"), widget(null, ["w"]), call("tool_execution_start", long), call("tool_execution_start", "c", long), status("k".repeat(MAX_NAME), "kept"));
		assert.deepEqual([state.statuses, state.widgets, state.calls], [[{ key: "k".repeat(MAX_NAME), text: "kept" }], [], [{ id: "c", name: "", state: "started" }]]);
	});
	it("follows a run and its tool calls: started, running, ended, all of them over when the run settles or the child ends", () => {
		let state = new ThreadState();
		const snapshot = () => timeless(state.snapshot() as Snapshot);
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
	it("holds the end of a running call's output, TAIL_BYTES of it, and how many bytes before it are not held, at several sizes", () => {
		for (const [unit, bytes] of [["a", 1], ["é", 2], ["😀", 4]] as const) {
			for (const count of [Math.floor(TAIL_BYTES / bytes) - 1, Math.floor(TAIL_BYTES / bytes), Math.floor(TAIL_BYTES / bytes) + 1, 50 * Math.floor(TAIL_BYTES / bytes)]) {
				const output = `x${unit.repeat(count)}`;
				const [held] = taken(call("tool_execution_start", "c"), update("c", "earlier"), update("c", output)).calls;
				assert.ok(Buffer.byteLength(held.tail!) <= TAIL_BYTES && Buffer.byteLength(held.tail!) > TAIL_BYTES - bytes, `${unit} × ${count}: ${Buffer.byteLength(held.tail!)}`);
				assert.equal(output.endsWith(held.tail!), true, `${unit} × ${count}`);
				assert.equal(held.hidden, Buffer.byteLength(output) - Buffer.byteLength(held.tail!), `${unit} × ${count}`);
			}
		}
		// A short output is held whole, its blocks one under the other; a block that is no text is said, an image by what it weighed.
		assert.deepEqual(taken({ type: "tool_execution_update", toolCallId: "c", toolName: "read", args: {}, partialResult: { content: [{ type: "text", text: "a" }, { type: "image", omitted: true, bytes: 5000 }, { type: "audio" }, { type: "text", text: "b" }] } }).calls, [{ id: "c", name: "read", state: "running", tail: "a\n[Image de 5 Kio, non affichée]\n[Contenu non textuel]\nb", hidden: 0 }]);
	});
	it("holds the output of the MAX_TAILS calls updated last, and lets it go when its call ends, the run settles or the child ends", () => {
		for (const count of [MAX_TAILS, MAX_TAILS + 1, 4 * MAX_TAILS]) {
			const ids = Array.from({ length: count }, (_, index) => `c${index}`);
			const state = taken(...ids.map((id) => call("tool_execution_start", id)), ...ids.map((id) => update(id, `out ${id}`)), update("c0", "again"));
			const holding = state.calls.filter((held) => held.tail !== undefined).map(({ id, tail }) => [id, tail]);
			assert.deepEqual(holding, [["c0", "again"], ...ids.slice(1).slice(-(MAX_TAILS - 1)).map((id) => [id, `out ${id}`])], String(count));
			assert.equal(state.calls.length, count, "a call that lets its output go is still running");
		}
		const state = new ThreadState();
		for (const record of [call("tool_execution_start", "a"), update("a", "x"), call("tool_execution_start", "b"), update("b", "y")]) state.take(record);
		state.take(call("tool_execution_end", "b"));
		assert.deepEqual(timeless(state.snapshot() as Snapshot).calls, [{ id: "a", name: "bash", state: "running", tail: "x", hidden: 0 }]);
		// A call that ended frees its place: the one before it and three others hold theirs.
		for (const id of ["c", "d", "e"]) { state.take(call("tool_execution_start", id)); state.take(update(id, id)); }
		assert.deepEqual((state.snapshot() as Snapshot).calls.map((held) => held.tail), ["x", "c", "d", "e"]);
		for (const end of [{ type: "agent_settled", aborted: false }, { type: "child_exit", code: 0, signal: null }]) {
			const ending = new ThreadState();
			for (const record of [call("tool_execution_start", "a"), update("a", "x"), end, call("tool_execution_start", "b"), update("b", "y")]) ending.take(record);
			assert.deepEqual(timeless(ending.snapshot() as Snapshot).calls, [{ id: "b", name: "bash", state: "running", tail: "y", hidden: 0 }], end.type);
		}
	});
	it("holds pi's queue as its last queue_update says it, past a settled run, and lets it go with the child", () => {
		const state = new ThreadState();
		const queue = () => (state.snapshot() as Snapshot).queue;
		assert.deepEqual(queue(), NO_QUEUE);
		state.take({ type: "agent_start" });
		state.take(queued(["pilote"], []));
		state.take(queued(["pilote", "encore"], ["ensuite"]));
		assert.deepEqual(queue(), { steering: ["pilote", "encore"], followUp: ["ensuite"], hidden: 0 });
		// pi keeps its queue when a run is interrupted, and delivers it in the next one.
		state.take({ type: "agent_settled", aborted: true });
		assert.deepEqual(queue(), { steering: ["pilote", "encore"], followUp: ["ensuite"], hidden: 0 });
		state.take(queued([], ["ensuite"]));
		assert.deepEqual(queue(), { steering: [], followUp: ["ensuite"], hidden: 0 });
		// What is no list of texts is no queue: each text is held as text.
		state.take(queued("pilote", { 0: "x" }));
		assert.deepEqual(queue(), NO_QUEUE);
		state.take(queued([7, null], ["a"]));
		assert.deepEqual(queue(), { steering: ["7", ""], followUp: ["a"], hidden: 0 });
		state.take({ type: "child_exit", code: 0, signal: null });
		assert.deepEqual(queue(), NO_QUEUE);
	});
	it("holds QUEUE_TEXTS texts of each kind of the queue, each cut at QUEUE_TEXT characters and marked, and counts the others, at several sizes", () => {
		for (const count of [1, QUEUE_TEXTS, QUEUE_TEXTS + 1, 100 * QUEUE_TEXTS]) {
			for (const length of [1, QUEUE_TEXT, QUEUE_TEXT + 1, 100 * QUEUE_TEXT]) {
				const texts = Array.from({ length: count }, (_, index) => `${index}`.padEnd(length, "x"));
				const { queue } = taken(queued(texts, texts.map((text) => text.toUpperCase())));
				const kept = (text: string) => (text.length <= QUEUE_TEXT ? text : `${text.slice(0, QUEUE_TEXT)}…`);
				assert.deepEqual(queue, { steering: texts.slice(0, QUEUE_TEXTS).map(kept), followUp: texts.slice(0, QUEUE_TEXTS).map((text) => kept(text.toUpperCase())), hidden: 2 * Math.max(0, count - QUEUE_TEXTS) }, `${count} × ${length}`);
			}
		}
		// A pair of surrogates is never split.
		assert.deepEqual(taken(queued([`${"a".repeat(QUEUE_TEXT - 1)}😀`], [])).queue.steering, [`${"a".repeat(QUEUE_TEXT - 1)}…`]);
	});
	it("holds the last MAX_CALLS tool calls, at several counts", () => {
		for (const count of [MAX_CALLS, MAX_CALLS + 1, 10 * MAX_CALLS]) {
			const ids = Array.from({ length: count }, (_, index) => `c${index}`);
			assert.deepEqual(taken(...ids.map((id) => call("tool_execution_start", id))).calls.map(({ id }) => id), ids.slice(-MAX_CALLS), String(count));
		}
	});
	it("follows a compaction of pi's from its start to its end, and the end of the child", () => {
		const state = new ThreadState();
		const compacting = () => (state.snapshot() as Snapshot).compacting;
		assert.equal(compacting(), false);
		state.take({ type: "compaction_start", reason: "manual" });
		assert.equal(compacting(), true);
		state.take({ type: "compaction_end", reason: "manual", aborted: false, willRetry: false });
		assert.equal(compacting(), false);
		state.take({ type: "compaction_start", reason: "threshold" });
		state.take({ type: "child_exit", code: 0, signal: null });
		assert.equal(compacting(), false);
	});
	it("says whether a run goes, from its start to its end or the end of the child", () => {
		const state = new ThreadState();
		assert.equal(state.runs(), false);
		state.take({ type: "agent_start" });
		assert.equal(state.runs(), true);
		state.take({ type: "agent_settled", aborted: false });
		assert.equal(state.runs(), false);
		state.take({ type: "agent_start" });
		state.take({ type: "child_exit", code: 1, signal: null });
		assert.equal(state.runs(), false);
	});
	it("holds what pi last said of its session, as a page is given it, each part kept until pi answers it again", () => {
		const state = new ThreadState();
		const session = () => (state.snapshot() as Snapshot).session;
		assert.deepEqual(session(), { state: null, stats: null });
		const model = { provider: "fake", id: "main", name: "Main", reasoning: false, baseUrl: "https://gateway.example", headers: { Authorization: "Bearer SECRET" } };
		state.takeSession({ model, thinkingLevel: "medium", isStreaming: false, sessionFile: "/x" }, { tokens: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, total: 3 }, cost: 0.5, contextUsage: { tokens: 100, contextWindow: 1000, percent: 10 }, sessionFile: "/x" });
		const first = session();
		assert.deepEqual(first, {
			state: { model: { provider: "fake", id: "main", name: "Main", reasoning: false }, thinkingLevel: "medium", isStreaming: false, isCompacting: false, messageCount: null, pendingMessageCount: null, sessionName: null },
			stats: { tokens: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, total: 3 }, cost: 0.5, contextUsage: { tokens: 100, contextWindow: 1000, percent: 10 } },
		});
		assert.doesNotMatch(JSON.stringify(state.snapshot()), /SECRET|gateway|sessionFile/);
		// A part pi did not answer keeps what it held; the other is replaced.
		state.takeSession(undefined, { tokens: {}, cost: 0, contextUsage: { tokens: null, contextWindow: 1000, percent: null } });
		assert.deepEqual(session(), { state: first.state, stats: { tokens: { input: null, output: null, cacheRead: null, cacheWrite: null, total: null }, cost: 0, contextUsage: { tokens: null, contextWindow: 1000, percent: null } } });
		state.takeSession({ model: { ...model, id: "other" }, thinkingLevel: "high" }, undefined);
		assert.deepEqual([(session().state as { model: { id: string } }).model.id, (session().state as { thinkingLevel: string }).thinkingLevel, (session().stats as { cost: number }).cost], ["other", "high", 0]);
	});
	it("holds when each running call started and when its output last changed, by its clock, and the call that made it, for a page that joins later", () => {
		let now = 100;
		const state = new ThreadState(() => now);
		state.take({ type: "tool_execution_start", toolCallId: "s", toolName: "codemode", args: {} });
		now = 150;
		state.take({ type: "tool_execution_start", toolCallId: "n", toolName: "read", args: {}, parentToolCallId: "s" });
		now = 200;
		state.take(update("s", "a"));
		now = 260;
		// An update of a call the script made keeps its parent, whether or not the update names it.
		state.take({ type: "tool_execution_update", toolCallId: "n", toolName: "read", args: {}, partialResult: { content: [] } });
		state.take({ type: "tool_execution_start", toolCallId: "x", toolName: "grep", args: {}, parentToolCallId: "p".repeat(MAX_NAME + 1) });
		assert.deepEqual((state.snapshot() as Snapshot).calls.map(({ id, parent, startedAt, outputAt }) => ({ id, parent, startedAt, outputAt })), [
			{ id: "s", parent: undefined, startedAt: 100, outputAt: 200 },
			{ id: "n", parent: "s", startedAt: 150, outputAt: 260 },
			{ id: "x", parent: undefined, startedAt: 260, outputAt: undefined },
		]);
	});
	it("holds the rows of the agents a running agent call started, MAX_AGENT_ROWS of them each cut, with the end of its output, at several counts", () => {
		const run = (index: number, fields: Record<string, unknown> = {}) => ({ name: `agent-${index}`, agent: "explore", task: "t".repeat(10_000), status: "running", background: false, output: "o".repeat(10_000), activity: ["read a", `bash ${index}`], usage: {}, notes: [], ...fields });
		const agentUpdate = (id: string, runs: unknown[]) => ({ type: "tool_execution_update", toolCallId: id, toolName: "agent", args: {}, partialResult: { content: [{ type: "text", text: "0/1 agents done" }], details: { runs } } });
		for (const count of [1, MAX_AGENT_ROWS, MAX_AGENT_ROWS + 1, 10 * MAX_AGENT_ROWS]) {
			const [held] = taken(call("tool_execution_start", "a", "agent"), agentUpdate("a", Array.from({ length: count }, (_, index) => run(index)))).calls;
			assert.deepEqual([held.agents!.rows.length, held.agents!.hidden], [Math.min(count, MAX_AGENT_ROWS), Math.max(0, count - MAX_AGENT_ROWS)], String(count));
			assert.deepEqual(held.agents!.rows[0], { name: "agent-0", agent: "explore", status: "running", background: false, activity: "bash 0", error: "" }, String(count));
		}
		// Each text is cut and marked; a state that is none of the run's is unknown; what is no text is nothing.
		const [cut] = taken(agentUpdate("a", [run(0, { name: "n".repeat(AGENT_NAME + 5), agent: 7, status: "finished", background: "yes", activity: ["a".repeat(AGENT_TEXT + 5)], error: "e".repeat(AGENT_TEXT + 5) })])).calls;
		assert.deepEqual(cut.agents!.rows, [{ name: `${"n".repeat(AGENT_NAME)}…`, agent: "", status: "unknown", background: false, activity: `${"a".repeat(AGENT_TEXT)}…`, error: `${"e".repeat(AGENT_TEXT)}…` }]);
		// Another tool's details hold no agents for the state, whatever they say.
		assert.equal(taken({ ...agentUpdate("b", [run(0)]), toolName: "bash" }).calls[0].agents, undefined);
		// The rows go with the end of the output: when the call ends, the run settles, or MAX_TAILS later calls are updated after it.
		assert.deepEqual(taken(agentUpdate("a", [run(0)]), call("tool_execution_end", "a", "agent")).calls, []);
		const kept = taken(agentUpdate("a", [run(0)]), ...["b", "c", "d"].map((id) => update(id, id)));
		assert.equal(kept.calls[0].agents?.rows.length, 1);
		const gone = taken(agentUpdate("a", [run(0)]), ...["b", "c", "d", "e"].map((id) => update(id, id)));
		assert.deepEqual([gone.calls[0].id, gone.calls[0].agents, gone.calls[0].tail], ["a", undefined, undefined]);
	});
	it("names the agents an agent call left at work in the background until a stop_agent call that names each ends without an error, the list of the agents says it ended, a fork or the child's end, and never fewer past MAX_BACKGROUND", () => {
		const ended = (id: string, runs: unknown[], toolName = "agent") => ({ type: "tool_execution_end", toolCallId: id, toolName, isError: false, result: { content: [{ type: "text", text: "x" }], details: { runs } } });
		const run = (name: unknown, fields: Record<string, unknown> = {}) => ({ name, agent: "explore", status: "running", background: true, ...fields });
		const stop = (id: string, name: unknown, isError = false) => [{ type: "tool_execution_start", toolCallId: id, toolName: "stop_agent", args: { name } }, { type: "tool_execution_end", toolCallId: id, toolName: "stop_agent", isError, result: { content: [{ type: "text", text: "stopped" }], details: isError ? undefined : { name } } }];
		const working = (...records: Record<string, unknown>[]) => { const state = new ThreadState(); for (const record of records) state.take(record); return state.agentsAtWork(); };
		// An agent left running in the background is at work; one in the foreground, or that ended, or another tool's, is not.
		assert.deepEqual(working(ended("a", [run("scout"), run("fore", { background: false }), run("done", { status: "completed" }), run("dead", { status: "failed" })])), ["scout"]);
		assert.deepEqual(working(ended("a", [run("scout")], "bash")), []);
		// A stop_agent call that names it and ends without an error ends it; one that ends in an error (refused, cut, interrupted, or naming none that runs) stops nothing seen.
		assert.deepEqual(working(ended("a", [run("scout"), run("other")]), ...stop("s", "scout")), ["other"]);
		assert.deepEqual(working(ended("a", [run("scout")]), ...stop("s", "scout", true)), ["scout"]);
		// The list of the agents says which ended, which run and which wait: the session's own lead is none of them.
		const listed = (members: unknown[], isError = false) => ({ type: "tool_execution_end", toolCallId: "l", toolName: "list_agents", isError, result: { content: [], details: { members } } });
		const member = (name: string, status: string, agent = "explore") => ({ name, agent, status, task: "", startedAt: 1, updatedAt: 1 });
		assert.deepEqual(working(ended("a", [run("scout"), run("other"), run("idle")]), listed([member("lead", "running", "lead"), member("scout", "stopped"), member("other", "failed"), member("idle", "idle"), member("late", "running")])), ["idle", "late"]);
		assert.deepEqual(working(ended("a", [run("scout")]), listed([member("scout", "stopped")], true)), ["scout"]);
		// An agent the call's update says it started is seen though the call ends in an error with no details.
		assert.deepEqual(working({ type: "tool_execution_update", toolCallId: "a", toolName: "agent", partialResult: { content: [], details: { runs: [run("early")] } } }, { type: "tool_execution_end", toolCallId: "a", toolName: "agent", isError: true, result: { content: [{ type: "text", text: "boom" }] } }), ["early"]);
		// A report of the agent's is no end of it: a background agent waits for its next message.
		assert.deepEqual(working(ended("a", [run("scout")]), { type: "message_end", message: { role: "custom", customType: "sepia-agent-result", content: "x", details: { name: "scout", status: "failed" } } }), ["scout"]);
		// The child's end and a fork end them all.
		assert.deepEqual(working(ended("a", [run("scout")]), { type: "child_exit", code: 0, signal: null }), []);
		const state = new ThreadState();
		state.take(ended("a", [run("scout")]));
		state.forked();
		assert.deepEqual(state.agentsAtWork(), []);
		// Past MAX_BACKGROUND names, and for a name that is none the state holds, it says that more may be at work, never that there are fewer.
		for (const count of [1, MAX_BACKGROUND, MAX_BACKGROUND + 1, 3 * MAX_BACKGROUND]) {
			const names = working(ended("a", Array.from({ length: count }, (_, index) => run(`agent-${index}`))));
			assert.deepEqual([names.length, names.at(-1)], count > MAX_BACKGROUND ? [MAX_BACKGROUND + 1, MORE_AGENTS] : [count, `agent-${count - 1}`], String(count));
		}
		assert.deepEqual(working(ended("a", [run(7), run("n".repeat(MAX_NAME + 1))])), [MORE_AGENTS]);
	});
});

it("retains Ultracode tracking through widget churn for reconnect", () => {
 const lines = ["Ultracode run · interrupted", "Tools 1/2"];
 const state = taken(widget("sepia-ultracode-run", lines), ...Array.from({ length: MAX_KEYS * 2 }, (_, n) => widget(`other-${n}`, [String(n)])));
 assert.deepEqual(state.widgets.find(w => w.key === "sepia-ultracode-run")?.lines, lines);
 assert.equal(state.widgets.length, MAX_KEYS);
});

it("clears only a confirmed stopped agent from GUI activity without exposing the protocol status", () => {
 const state = new ThreadState(CLOCK), key = "sepia-agent-stopped-v1:worker";
 state.take({ type: "tool_execution_end", toolCallId: "agents", toolName: "agent", result: { details: { runs: ["worker", "other"].map(name => ({ name, background: true, status: "running" })) } } });
 for (const other of ["sepia-agent-stopped-v2:worker", "sepia-agent-stopped-v1:" + "x".repeat(257)]) state.take(status(other, undefined));
 state.take(status(key, "still running"));
 assert.deepEqual(state.agentsAtWork(), ["worker", "other"]);
 state.take(status(key, undefined));
 assert.deepEqual(state.agentsAtWork(), ["other"]);
 assert.equal((state.snapshot() as Snapshot).statuses.some(s => s.key === key), false);
});
