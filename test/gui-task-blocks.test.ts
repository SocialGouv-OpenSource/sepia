import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { readFileSync } from "node:fs";
import { setImmediate as turn } from "node:timers/promises";
import { textIn } from "../gui/page/words.js";
import { page, Feed, type ElementDouble } from "./fixtures/gui-page.ts";

const id = "task-" + "a".repeat(59), file = "b".repeat(64), path = "src/<literal>.ts", project = "/original";
const peer = { task: "t2", id: "task-" + "c".repeat(59), file: "d".repeat(64) };
const envelope = { version: 1, task: id, project, completed: [] as string[], changes: [] as unknown[] };
const initial = { thread: "thread", id, file };
const revision = "blocks-v1-" + "e".repeat(96);
const cursor = (index: number, offset = 0) => "p1." + index + "." + offset + "." + "a".repeat(96);
const change = { id: file, path, kind: "modify", state: "apply" };
const ok = { ...envelope, status: "complete", revision, completed: [file] };
const literal = "@@ -1 +1 @@\n-old\n+<script>literal()</script>\n";
const block = (index: number, text = literal, extra: object = {}) => ({
	index, text, baseStart: index * 3, baseLines: 1, resultStart: index * 3, resultLines: 1,
	bytes: Buffer.byteLength(text), offset: 0, ...extra,
});
const clean = { status: "clean", conflicts: [], conflictCount: 0 };
type Row = Record<string, any>;
type Response = { status: number; body: any };
const reply = (body: unknown, status = 200): Response => ({ status, body });
const packet = (mode = "project", blocks = [block(0)], extra: Row = {}, fields: Row = {}): Row => {
	const plan = mode.includes("blocks"), paired = mode.includes("merge");
	const before = extra.kind === "add" ? "/dev/null" : "a/" + path;
	const after = extra.kind === "delete" ? "/dev/null" : "b/" + path;
	return { ...envelope, status: plan ? "plan" : "preview",
		revision: !plan ? "preview-v1-" + "f".repeat(96) : extra.next ? "block-page-v1-" + "d".repeat(96) : revision,
		...(paired ? { peer } : {}), ...fields,
		preview: { mode, file, path, kind: "modify", header: "--- " + before + "\n+++ " + after + "\n",
			total: blocks.length, coarse: false, ...(plan ? {} : { projectState: "unchanged" }),
			...(mode === "merge" ? { merge: clean } : {}), blocks, ...extra } };
};
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
type Options = { row?: Row; summary?: Row; archived?: boolean; replies?: (Response | Promise<Response>)[] };

/** Drive the page's actual controls, including responses deferred across
 * translation, dismissal and navigation to a different thread. */
async function picker({ row = {}, summary = {}, archived = false, replies = [] }: Options = {}) {
	const calls: Row[] = [];
	const writes = () => calls.filter(c => c.action !== "review");
	const record = { task: "t1", native: id, publication: "confirmed", outcome: "completed",
		phase: archived ? "archived" : "settled", archive: archived ? id + "." + "4".repeat(64) : undefined };
	const report = { ...envelope, task: record.archive ?? id, status: "review", revision: "c".repeat(64),
		changes: [{ ...change, ...row }], ...summary };
	const summaries: Row[] = [];
	const late: { list?: Promise<Response>; inspect?: Promise<Response>; review?: Promise<Response> } = {};
	const p = await page("", (url, body: any) => {
		if (url === "/api/events" || url === "/api/attention") return reply(new Feed());
		if (url === "/api/tasks") return late.list ?? reply({ attempts: [record] });
		if (url !== "/api/tasks/action") return reply({});
		if (body.action === "inspect") return late.inspect ?? reply({ record, native: { reservations: [{ id: record.archive ?? id, revision: "5".repeat(64) }] } });
		if (body.action === "review" && !body.view) { summaries.push(body); return late.review ?? reply(report); }
		calls.push(body);
		return replies.shift() ?? reply({}, 409);
	});
	const threads = await p.module("threads.js") as { select(id: string, name: string): Promise<void> };
	const tasks = await p.module("task-workspaces.js") as { showTaskWorkspaces(): Promise<void> };
	const words = await p.module("words.js") as { missed(): string[]; useLanguage(value: string): void; language(): string };
	const root = p.element("picker");
	const nodes = () => within(root);
	const classed = (name: string) => nodes().filter(e => e.className.split(" ").includes(name));
	const label = (key: string, params = {}) => textIn(words.language(), key.includes(".") ? key : "task.blocks." + key, params);
	const find = (key: string, params = {}) => nodes().find(e => e.localName === "button" && e.textContent === label(key, params));
	const click = async (key: string, params = {}) => {
		const el = find(key, params);
		assert.ok(el, "missing " + key);
		assert.ok(!el.hasAttribute("disabled"), "disabled " + key);
		el.onclick!();
		await turn();
	};
	const inputs = () => nodes().filter(e => e.localName === "input");
	const check = (at = 0, value = true) => {
		const node = inputs()[at];
		assert.ok(node && !node.hasAttribute("disabled"), "ineligible block " + at);
		node.checked = value;
		node.onchange!();
	};
	const shows = (key: string, params = {}) => {
		assert.ok(root.textContent.includes(label(key, params)), "missing " + key);
	};
	async function enter() {
		await tasks.showTaskWorkspaces();
		const item = nodes().find(e => e.localName === "button" && e.textContent.startsWith("t1 · "));
		assert.ok(item);
		item.onclick!();
		await turn();
		await click("task.review");
	}
	await threads.select("thread", "thread");
	await enter();
	return { p, root, nodes, classed, words, threads, calls, summaries, writes, find, click, inputs, check, shows, enter, report, record, tasks, late };
}

it("the block picker keeps sparse visible choices across pages and confirms only the reviewed plan", async () => {
	const next = cursor(2), final = cursor(1);
	const first = packet("project", [block(0), block(1)], { total: 3, next, projectState: "conflict", coarse: true });
	const tail = packet("project", [block(2)], { total: 3, projectState: "conflict", coarse: true });
	const plan = packet("blocks", [block(0)], { total: 2, next: final, coarse: true });
	const end = packet("blocks", [block(2, "+last\n", { baseStart: 9, resultStart: 9 })], { total: 2, coarse: true });
	const u = await picker({ row: { state: "conflict", competingTask: "t2" },
		replies: [first, tail, first, plan, end, plan, end, ok].map(r => reply(r)) });
	assert.equal(u.inputs().length, 0);
	await u.click("open");
	u.shows("overlap"); u.shows("coarse");
	assert.equal(u.classed("diff")[0]?.textContent, literal);
	assert.ok(!u.nodes().some(n => n.localName === "script"));
	assert.equal(u.find("planApply")?.hasAttribute("disabled"), true);
	u.find("planApply")!.onclick!(); await turn();
	assert.equal(u.p.element("error").textContent, "");
	assert.equal(u.calls.length, 1);
	u.check(1); u.check(1, false);
	await u.click("next");
	u.check();
	u.shows("selected", { count: 1, limit: 128 });
	await u.click("previous");
	u.check(0);
	u.shows("selected", { count: 2, limit: 128 });
	await u.click("planApply");
	assert.equal(u.inputs().length, 0);
	assert.ok(u.find("continue") === undefined);
	assert.ok(u.find("confirmApply") === undefined);
	u.shows("applyList", { blocks: "0, 2" });
	await u.click("next");
	await u.click("previous");
	assert.ok(u.find("continue") === undefined);
	await u.click("next");
	assert.equal(u.classed("diff")[0]?.textContent, "+last\n");
	await u.click("continue");
	u.shows("applyTitle");
	u.shows("task.chooseVersion", { path, task: "t1", other: "t2" });
	assert.ok(u.root.textContent.includes(project));
	await u.click("returnPlan");
	await u.click("continue");
	assert.equal(u.writes().length, 0);
	const submit = u.find("confirmApply")!;
	submit.onclick!(); submit.onclick!();
	await turn();
	u.shows("task.applied");
	const browse = { ...initial, action: "review", view: "project" };
	const choose = { ...initial, action: "review", view: "blocks", blocks: [0, 2] };
	assert.deepEqual(u.calls, [browse, { ...browse, cursor: next }, browse, choose, { ...choose, cursor: final },
		choose, { ...choose, cursor: final }, { ...initial, action: "apply", view: "blocks", blocks: [0, 2], revision, confirm: true }]);
	await u.click("task.returnReview");
	assert.equal(u.summaries.length, 2);
	assert.equal(u.writes().length, 1);
	assert.deepEqual(u.words.missed(), []);
});

it("archived merged blocks bind the contributor, preserve split text and separate installation from undo", async () => {
	const task = id + "." + "4".repeat(64);
	const prefix = "@@ -3 +3 @@\n-absent\n+répété", tail = "-now\n";
	const offset = Buffer.byteLength(prefix), bytes = offset + Buffer.byteLength(tail);
	const fragment = { source: "peer", bytes };
	const start = packet("merge", [block(0, "-both\n+same\n", { source: "both" }), block(1, prefix, fragment)],
		{ next: cursor(1, offset), total: 3, projectState: "compatible" }, { task });
	const end = packet("merge", [block(1, tail, { ...fragment, offset }), block(2, "+word\n", { source: "primary" })],
		{ total: 3, projectState: "compatible" }, { task });
	const chosen = block(1, "-new\n+old\n", { source: "peer" });
	const row = { state: "blocks", blockMode: "merge", competingTask: "t2", appliedBlocks: [1], lastAction: "apply" };
	const u = await picker({ archived: true, row, replies: [start, end, packet("undo-merged-blocks", [chosen], {}, { task }),
		{ ...ok, task, peer }].map(r => reply(r)) });
	assert.ok(u.find("open") === undefined);
	await u.click("combine", { other: "t2" });
	u.shows("active", { blocks: "1" });
	u.shows("shared"); u.shows("more"); u.shows("forward");
	assert.equal(u.inputs().length, 1);
	u.check();
	await u.click("toApply");
	u.shows("selected", { count: 0, limit: 127 });
	assert.equal(u.inputs().length, 1);
	u.check();
	await u.click("toUndo");
	u.shows("selected", { count: 0, limit: 1 });
	u.check();
	await u.click("next");
	assert.deepEqual(u.classed("block-origin").map(n => n.textContent), ["t2", "t1"]);
	u.shows("continued", { offset, size: bytes });
	assert.equal(u.classed("diff")[0]?.textContent, tail);
	assert.equal(u.classed("diff")[0]?.children[0]?.className, "add", "the minus is inside an addition");
	assert.equal(u.inputs()[0]?.checked, true);
	u.words.useLanguage("en");
	await turn();
	assert.equal(u.inputs()[0]?.checked, true);
	assert.equal(u.calls.length, 2);
	await u.click("planUndo");
	u.shows("undoPlan"); u.shows("pair", { task: "t1", other: "t2" });
	await u.click("continue");
	u.shows("keep"); u.shows("undoList", { blocks: "1" });
	assert.ok(u.find("confirmApply") === undefined);
	await u.click("confirmUndo");
	u.shows("task.applied");
	const browse = { ...initial, action: "review", view: "merge" };
	assert.deepEqual(u.calls, [browse, { ...browse, cursor: cursor(1, offset) },
		{ ...initial, action: "review", view: "undo-merged-blocks", blocks: [1] },
		{ ...initial, action: "undo", view: "merged-blocks", blocks: [1], revision, confirm: true }]);
	assert.deepEqual(u.words.missed(), []);
});

it("a confirmed merge applies the frozen selection only after editing, replanning and confirming", async () => {
	const one = block(0, "+peer\n", { source: "peer" }), two = block(1, "+both\n", { source: "both" });
	const updated = "blocks-v1-" + "0".repeat(96);
	const u = await picker({ row: { competingTask: "t2" }, replies: [
		packet("merge", [one, two]), packet("merged-blocks", [one]), packet("merged-blocks", [two], {}, { revision: updated }),
		{ ...ok, peer, revision: updated },
	].map(r => reply(r)) });
	const whole = u.find("task.apply")!;
	u.inputs()[0]!.checked = true;
	await u.click("combine", { other: "t2" });
	u.check();
	await u.click("planApply");
	await u.click("continue");
	const stale = u.find("confirmApply")!;
	await u.click("edit");
	assert.equal(u.inputs()[0]?.checked, true);
	await u.click("clear");
	assert.ok(u.inputs().every(n => !n.checked));
	u.check(1);
	await u.click("planApply");
	await u.click("continue");
	whole.onclick!(); stale.onclick!(); await turn();
	assert.equal(u.writes().length, 0);
	u.shows("applyList", { blocks: "1" });
	assert.deepEqual(u.calls.slice(1).map(c => [c.view, c.blocks]), [["merged-blocks", [0]], ["merged-blocks", [1]]]);
	await u.click("confirmApply");
	u.shows("task.applied");
	assert.deepEqual(u.writes(), [{ ...initial, action: "apply", view: "merged-blocks", blocks: [1], revision: updated, confirm: true }]);
});

it("the block picker handles inverse creations and deletions without changing an active view", async () => {
	for (const kind of ["add", "delete"]) {
		const add = kind === "add", reverse = add ? "delete" : "add";
		const one = block(0, add ? "+text\n" : "-text\n", { baseLines: add ? 0 : 1, resultLines: add ? 1 : 0 });
		const inverse = block(0, add ? "-text\n" : "+text\n", { baseLines: one.resultLines, resultLines: one.baseLines });
		const row = { state: "blocks", blockMode: "file", competingTask: "t2", appliedBlocks: [0], kind };
		const u = await picker({ row, replies: [reply(packet("project", [one], { kind, projectState: add ? "conflict" : "already-present" })),
			reply(packet("undo-blocks", [inverse], { kind: reverse })), reply(ok)] });
		assert.ok(u.find("combine", { other: "t2" }) === undefined);
		await u.click("open");
		assert.ok(u.find("toApply") === undefined);
		u.check();
		await u.click("planUndo");
		assert.equal(u.classed("diff")[0]?.textContent, inverse.text);
		await u.click("continue");
		u.shows(add ? "task.remove" : "task.add");
		await u.click("confirmUndo");
		assert.deepEqual(u.writes(), [{ ...initial, action: "undo", view: "blocks", blocks: [0], revision, confirm: true }]);
	}
});

it("the block picker never mixes recovery, unsupported or whole-file receipts into a block selection", async () => {
	const u = await picker({ summary: { changes: [
		{ state: "blocked" }, { ...change, state: "blocked" }, { ...change, state: "undo" },
		{ ...change, state: "uncertain", pendingBlocks: [0, 7], recovery: ".recovery" },
		{ ...change, state: "conflict", lastAction: "apply" }, { ...change, pendingBlocks: [1] },
		{ ...change, appliedBlocks: [0] }, { ...change, blockMode: "file" }, { ...change, state: "other" },
		{ ...change, id: "x" }, { ...change, path: "" }, { ...change, kind: "other" },
		{ ...change, state: "blocks", blockMode: "merge", appliedBlocks: [1] },
		{ ...change, state: "blocks", blockMode: "file", appliedBlocks: [1, 0] },
		{ ...change, state: "blocks", blockMode: "file", appliedBlocks: [0, 0] },
		{ ...change, state: "blocks", blockMode: "file", appliedBlocks: [65536] },
		{ ...change, state: "blocks", blockMode: "other", appliedBlocks: [1] },
	] } });
	assert.equal(u.classed("block-options").length, 0);
	u.shows("missingPeer");
	u.shows("task.pendingBlocks", { blocks: "0, 7" });
	assert.ok(u.root.textContent.includes(".recovery/old"));
	assert.equal(u.calls.length, 0);
});

it("the block picker observes the 128 installed block limit, including blocks on other pages", async () => {
	const first = Array.from({ length: 128 }, (_, n) => block(n));
	const start = packet("project", first, { next: cursor(128), total: 130 });
	const tail = packet("project", [block(128), block(129)], { total: 130 });
	const row = { state: "blocks", blockMode: "file", appliedBlocks: first.map(b => b.index).slice(0, 127) };
	const u = await picker({ row, replies: [reply(start), reply(tail), reply(start), reply(packet("blocks", [block(129)])), reply(ok)] });
	await u.click("open");
	for (const key of ["next", "selectPage", "planUndo"]) {
		const button = u.find(key);
		assert.ok(button && u.nodes().indexOf(button) < u.nodes().indexOf(u.inputs()[0]!), key);
	}
	await u.click("toApply");
	assert.equal(u.inputs().length, 1);
	u.check();
	await u.click("next");
	assert.ok(u.inputs().every(n => n.hasAttribute("disabled")));
	assert.equal(u.find("selectPage")?.hasAttribute("disabled"), true);
	u.find("selectPage")!.onclick!(); await turn();
	assert.ok(u.inputs().every(n => !n.checked));
	const extra = u.inputs()[0]!;
	extra.checked = true; extra.onchange!();
	assert.equal(extra.checked, false);
	await u.click("clear");
	assert.equal(u.find("selectPage")?.hasAttribute("disabled"), true);
	u.find("selectPage")!.onclick!(); await turn();
	assert.ok(u.inputs().every(n => !n.checked));
	u.check(1);
	await u.click("previous");
	u.shows("selected", { count: 1, limit: 1 });
	assert.equal(u.inputs()[0]?.hasAttribute("disabled"), true);
	await u.click("planApply");
	await u.click("continue");
	await u.click("confirmApply");
	assert.deepEqual(u.writes()[0]?.blocks, [129]);
	const full = await picker({ row: { ...row, appliedBlocks: first.map(b => b.index) }, replies: [reply(start), reply(tail)] });
	await full.click("open");
	assert.ok(full.find("toApply") === undefined);
	await full.click("next");
	assert.equal(full.inputs().length, 0);
	assert.ok(full.find("planApply") === undefined);
});

it("merge conflicts explain ranges and do not manufacture a merged action from a path overlap", async () => {
	const conflicts = Array.from({ length: 128 }, (_, n) => ({ primary: n, peer: n + 4, baseStart: n * 2, baseLines: n === 0 ? 0 : 2 }));
	const merge = { status: "conflict", reason: "overlap", conflicts, conflictCount: 175 };
	const failure = (m: Row) => reply(packet("merge", [], { header: "", projectState: "not-checked", merge: m }));
	const u = await picker({ row: { competingTask: "t2" }, replies: [failure(merge),
		failure({ status: "conflict", reason: "add-add", conflicts: [], conflictCount: 1 }), reply({}, 409), reply(packet())] });
	await u.click("combine", { other: "t2" });
	u.shows("mergeFailed"); u.shows("collision"); u.shows("conflicts", { shown: 128, total: 175 });
	u.shows("boundary", { at: 0 }); u.shows("range", { first: 3, last: 4 });
	assert.equal(u.nodes().filter(n => n.localName === "li").length, 128);
	assert.equal(u.inputs().length, 0);
	assert.ok(u.find("planApply") === undefined);
	await u.click("task.returnReview");
	await u.click("combine", { other: "t2" });
	u.shows("addAdd");
	await u.click("task.returnReview");
	await u.click("combine", { other: "t2" });
	u.shows("mergeUnavailable");
	await u.click("task.returnReview");
	await u.click("open");
	assert.equal(u.inputs().length, 1);
	assert.equal(u.writes().length, 0);
});

it("empty, unavailable and already present proposals remain readable without offering a write", async () => {
	const installed = await picker({ row: { state: "blocks", blockMode: "file", appliedBlocks: [0] },
		replies: [reply(packet("project", [block(0)], { projectState: "unavailable" }))] });
	await installed.click("open");
	installed.shows("unavailable");
	assert.equal(installed.inputs().length, 0);
	assert.ok(installed.find("planUndo") === undefined);
	for (const [view, key] of [[packet("project", [], { kind: "add" }), "empty"],
		[packet("project", [block(0)], { projectState: "conflict", kind: "delete" }), "noSplit"],
		[packet("project", [block(0)], { projectState: "unavailable" }), "unavailable"],
		[packet("project", [block(0)], { projectState: "already-present" }), "present"]] as const) {
		const u = await picker({ row: { state: "preview", kind: view.preview.kind }, replies: [reply(view)] });
		await u.click("open");
		u.shows(key);
		assert.equal(u.inputs().length, 0);
		assert.ok(u.find("planApply") === undefined);
		assert.equal(u.calls.length, 1);
	}
});

it("only a refreshed review may follow the current native task into its archive", async () => {
	const task = id + "." + "a".repeat(64);
	const u = await picker({ replies: [reply(packet("project", [block(0)], {}, { task })), reply(packet("project", [block(0)], {}, { task }))] });
	await u.click("open");
	u.shows("readFailed");
	u.report.task = task;
	await u.click("task.returnReview");
	await u.click("open");
	assert.equal(u.inputs().length, 1);
	assert.deepEqual(u.calls.map(c => c.id), [id, id]);
	for (const value of [peer.id, peer.id + "." + "0".repeat(64), task + "0", id + "/" + "f".repeat(64)]) {
		u.report.task = value;
		await u.enter();
		assert.ok(u.find("open") === undefined);
	}
	u.report.task = task;
	u.report.revision = "";
	await u.enter();
	assert.ok(u.find("open") === undefined);
});

it("a late list, inspection or summary cannot replace a block review or reopen a dismissed picker", async () => {
	const u = await picker({ replies: [reply(packet())] });
	const late = Promise.withResolvers<Response>();
	u.late.list = late.promise;
	const read = u.tasks.showTaskWorkspaces();
	delete u.late.list;
	await u.enter();
	await u.click("open");
	u.check();
	late.resolve(reply({ attempts: [] }));
	await read;
	assert.equal(u.inputs()[0]?.checked, true);
	for (const route of ["list", "inspect", "review"] as const) {
		const pending = Promise.withResolvers<Response>();
		if (route !== "list") await u.tasks.showTaskWorkspaces();
		const item = () => u.nodes().find(e => e.localName === "button" && e.textContent.startsWith("t1 · "))!;
		if (route === "review") { item().onclick!(); await turn(); }
		u.late[route] = pending.promise;
		if (route === "list") void u.tasks.showTaskWorkspaces();
		else if (route === "inspect") item().onclick!();
		else await u.click("task.review");
		await turn();
		await u.click("settings.close");
		pending.resolve(reply(route === "list" ? { attempts: [] } : route === "inspect" ? { record: u.record } : u.report));
		await turn();
		assert.equal(u.root.hidden, true, route);
		delete u.late[route];
	}
});

it("a late block response never takes over a reopened picker even on the same thread", async () => {
	const old = Promise.withResolvers<Response>();
	const u = await picker({ replies: [old.promise, reply(packet())] });
	await u.click("open");
	u.shows("reading");
	await u.click("settings.close");
	await u.enter();
	await u.click("open");
	u.check();
	old.resolve(reply(packet("project", [block(0, "late text")])));
	await turn();
	u.words.useLanguage("en"); await turn();
	u.shows("title");
	assert.ok(!u.root.textContent.includes("late text"));
	assert.equal(u.inputs()[0]?.checked, true);
	assert.equal(u.calls.length, 2);
});

it("only the current thread and screen may confirm even after translation or dismissal", async () => {
	const u = await picker({ replies: [reply(packet()), reply(packet("blocks"))] });
	const open = u.find("open")!;
	open.onclick!(); open.onclick!(); await turn();
	assert.equal(u.calls.length, 1);
	u.check();
	await u.click("planApply");
	await u.click("continue");
	const fr = u.find("confirmApply")!;
	u.words.useLanguage("en");
	await turn();
	fr.onclick!();
	await turn();
	u.shows("applyTitle");
	const en = u.find("confirmApply")!;
	await u.click("settings.close");
	en.onclick!();
	await turn();
	assert.equal(u.root.hidden, true);
	assert.equal(u.writes().length, 0);
	assert.deepEqual(u.words.missed(), []);

	const other = await picker({ replies: [reply(packet()), reply(packet("blocks"))] });
	await other.click("open");
	other.check();
	await other.click("planApply");
	await other.click("continue");
	const confirm = other.find("confirmApply")!;
	await other.threads.select("other", "other");
	confirm.onclick!();
	await turn();
	assert.equal(other.root.hidden, true);
	assert.equal(other.writes().length, 0);
});

it("a pending write stays single across language changes and has a usable close control", async () => {
	const pending = Promise.withResolvers<Response>();
	const u = await picker({ replies: [reply(packet()), reply(packet("blocks")), pending.promise] });
	await u.click("open"); u.check(); await u.click("planApply"); await u.click("continue");
	const old = u.find("confirmApply")!;
	await u.click("confirmApply");
	u.shows("writing");
	const close = u.find("settings.close");
	assert.ok(close && u.p.focusedElements.at(-1) === close, "focus an enabled Close button while writing");
	assert.equal(u.find("task.returnReview")?.hasAttribute("disabled"), true);
	u.words.useLanguage("en");
	await turn();
	u.shows("pending");
	old.onclick!();
	await u.click("settings.close");
	await u.enter();
	pending.resolve(reply(ok));
	await turn();
	assert.equal(u.find("open")?.localName, "button");
	assert.equal(u.writes().length, 1);
});

it("a refused plan or an interrupted write leaves only a fresh review, never a retry", async () => {
	const refused = await picker({ replies: [reply(packet()), reply({}, 409)] });
	await refused.click("open"); refused.check(); await refused.click("planApply");
	refused.shows("planFailed");
	assert.ok(refused.find("continue") === undefined);
	assert.equal(refused.writes().length, 0);
	const results = [reply({}, 409), reply({ ...ok, status: "partial", completed: [] }), reply({ ...ok, uncertain: file }),
		reply({ ...ok, completed: [peer.file] }), reply({ ...ok, project: "/other" }), reply({ ...ok, revision: "wrong" }),
		reply({ ...ok, peer }), reply({ ...ok, task: peer.id }), reply({ ...ok, status: "partial" })];
	for (const result of results) {
		const u = await picker({ replies: [reply(packet()), reply(packet("blocks")), result] });
		await u.click("open"); u.check(); await u.click("planApply"); await u.click("continue");
		const button = u.find("confirmApply")!;
		await u.click("confirmApply");
		u.shows("unconfirmed"); u.shows("task.reviewAgain");
		assert.ok(u.find("confirmApply") === undefined);
		assert.ok(u.find("edit") === undefined);
		u.words.useLanguage("en");
		button.onclick!(); await turn();
		assert.equal(u.calls.length, 3);
		await u.click("task.returnReview");
		assert.equal(u.summaries.length, 2);
		assert.equal(u.inputs()[0]?.checked, false);
	}
});

type ReadPage = (at: number) => Promise<Row>;
type Reader = {
	blockReader(target: Row, request: (data: Row) => Promise<Row>, plan?: Row): ReadPage;
	blockOptions(record: Row, summary: Row, row: Row): Row[];
	selection(target: Row, preview: Row, undo: boolean, chosen: Map<number, Row>): Row;
};
const simple = { file, id, task: "t1", attempt: id, project, path, kind: "modify", active: [], merged: false };
const pair = { ...simple, merged: true, other: "t2" };
const loadReader = async () => (await page()).module("task-block-pages.js") as Promise<Reader>;

it("only eligible primary slots and matching installed views can start a block review", async () => {
	const { blockOptions } = await loadReader();
	const record = { native: id, task: "t1", outcome: "completed", publication: "confirmed", phase: "settled" };
	const summary = { ...envelope, status: "review", revision: "f".repeat(96) };
	const paired = { ...change, competingTask: "t2" };
	assert.deepEqual(blockOptions(record, summary, paired).map(x => x.merged), [false, true]);
	for (const bad of [{ native: "" }, { task: "t129" }, { phase: "running" }, { publication: "unconfirmed" },
		{ outcome: "stopped" }, { archive: id + "." + "b".repeat(64), phase: "archived" }])
		assert.deepEqual(blockOptions({ ...record, ...bad }, summary, paired), []);
	for (const bad of [{ version: 2 }, { status: "complete" }, { project: "other" }, { task: peer.id },
		{ completed: [file] }, { revision }, { revision: "" }])
		assert.deepEqual(blockOptions(record, { ...summary, ...bad }, paired), []);
	for (const other of ["t1", "t0", "t129", "t01", "constructor"]) {
		const options = blockOptions(record, summary, { ...change, competingTask: other });
		assert.deepEqual(options.map(x => x.merged), [false]);
	}
});

it("the page reader rejects an unrelated or malformed proposal before rendering text", async () => {
	const { blockReader } = await loadReader();
	const part = (overrides: Row) => packet("project", [{ ...block(0), ...overrides }]);
	const view = (overrides: Row) => packet("project", [block(0)], overrides);
	const field = (overrides: Row) => packet("project", [block(0)], {}, overrides);
	for (const [label, report] of Object.entries({
		...Object.fromEntries(Object.entries({ version: 2, task: peer.id, project: "/elsewhere", status: "plan", changes: [change],
			completed: [file], revision, peer, uncertain: file }).map(([k, v]) => [k, field({ [k]: v })])),
		mode: view({ mode: "file" }), file: view({ file: peer.file }), path: view({ path: "other" }),
		kind: view({ kind: "add", header: packet().preview.header }), header: view({ header: "forged" }), total: view({ total: 0 }), coarse: view({ coarse: 1 }),
		merge: view({ merge: clean }), state: view({ projectState: "constructor" }), empty: view({ blocks: [] }),
		confirm: view({ confirm: true }), malformed: part({ text: "\uD800", bytes: 3 }),
		extra: view({ next: cursor(1) }), missing: view({ total: 2 }), stalled: view({ total: 2, next: cursor(0) }),
		short: view({ total: 2, next: "p1.1.0.a" }), long: packet("project", Array.from({ length: 129 }, (_, n) => block(n))),
		index: part({ index: 1 }), offset: part({ offset: 1 }), size: part({ bytes: 1 }),
		overflow: packet("project", [block(0, "abc", { bytes: 2 })], { next: cursor(0, 3) }),
		zero: part({ text: "", bytes: 0 }), source: part({ source: "peer" }), negative: part({ baseStart: -1 }),
		baseLimit: part({ baseStart: 65536 }), resultLimit: part({ resultLines: 65537 }), lines: part({ baseLines: 0, resultLines: 0 }),
		tooLarge: packet("project", [block(0, "é".repeat(32768)), block(1, "x")]),
		afterSplit: packet("project", [block(0, "a", { bytes: 2 }), block(1)]),
	})) await assert.rejects(blockReader(simple, async () => report)(0), /task\.blocks\.invalid/, label);
	assert.equal((await blockReader(simple, async () => packet("project", [block(0, "é".repeat(32768))]))(0)).blocks[0].bytes, 65536);
	await assert.rejects(blockReader({ ...simple, active: [1] }, async () => packet())(0));
});

it("a merged page requires the announced peer, exact provenance and bounded conflict details", async () => {
	const { blockReader } = await loadReader();
	const one = block(0, "+peer", { source: "peer" });
	const failure = (merge: Row, fields: Row = {}) => packet("merge", [], { header: "", projectState: "not-checked", merge, ...fields });
	const conflict = { status: "conflict", reason: "overlap", conflicts: [{ primary: 0, peer: 1, baseStart: 2, baseLines: 5 }], conflictCount: 1 };
	for (const report of [
		...[undefined, { ...peer, task: "t3" }, { ...peer, file: "x" }, { ...peer, id }, { ...peer, id: "slot" }].map(p =>
			packet("merge", [one], {}, { peer: p })),
		packet("merge"), packet("merge", [block(0, "+a", { source: "other" })]),
		...[undefined, { ...clean, status: "other" }, { ...clean, reason: "overlap" }, { ...clean, conflictCount: 1 },
			{ ...clean, conflicts: [{}] }, conflict].map(merge => packet("merge", [one], { merge })),
		failure({ ...conflict, reason: "unknown", conflicts: [] }), failure({ ...conflict, conflictCount: 2 }),
		failure({ ...conflict, reason: "coarse" }), failure({ ...conflict, conflicts: [{ ...conflict.conflicts[0], baseStart: 65536 }] }),
		failure(conflict, { header: "hidden" }), failure(conflict, { projectState: "unchanged" }),
		failure(conflict, { next: cursor(1) }), failure(conflict, { blocks: [one] }),
	]) await assert.rejects(blockReader(pair, async () => report)(0));
});

it("a split proposal cannot change identity, scope, coordinates or cursor when turning back", async () => {
	const { blockReader } = await loadReader();
	const a = block(0, "ré", { source: "both", bytes: 6 });
	const b = block(0, "cup", { source: "both", bytes: 6, offset: 3 });
	const start = packet("merge", [a], { next: cursor(0, 3) });
	const tail = packet("merge", [b]);
	const mutated = (extra: Row) => packet("merge", [{ ...b, ...extra }]);
	const read = (...pages: Row[]) => blockReader(pair, async () => pages.shift()!);
	for (const report of [mutated({ index: 1 }), mutated({ offset: 2 }), mutated({ resultStart: 3 }),
		mutated({ baseStart: 1 }), mutated({ source: "peer" }), mutated({ bytes: 7, text: "cups" }),
		packet("merge", [b], { total: 2, next: cursor(1) }), packet("merge", [b], { coarse: true }),
		packet("merge", [b], { projectState: "conflict" }), { ...tail, peer: { ...peer, file } },
		{ ...tail, revision: "preview-v1-" + "0".repeat(96) }]) {
		const next = read(start, report);
		await next(0);
		await assert.rejects(next(1));
	}
	const previous = read(start, tail, packet("merge", [a], { next: cursor(0, 3).replace(/a$/, "b") }));
	await previous(0); await previous(1);
	await assert.rejects(previous(0));
	await assert.rejects(read(start)(1));
});

it("a block plan rejects mixed, empty, oversized and out of range selections", async () => {
	const { selection } = await loadReader();
	const choose = (ids: number[], undo = false, active: number[] = [1]) => selection({ ...simple, active },
		{ total: 130 }, undo, new Map(ids.map(i => [i, block(i)])));
	for (const ids of [[], [130], [0, 1], [-1], [1.5], Array.from({ length: 128 }, (_, n) => n + 2)])
		assert.throws(() => choose(ids));
	assert.throws(() => choose([1, 2], true));
	assert.throws(() => choose(Array.from({ length: 129 }, (_, n) => n), true, Array.from({ length: 129 }, (_, n) => n)));
	assert.deepEqual(choose([128, 9, 0]).ids, [0, 9, 128]);
	assert.deepEqual(choose([1], true).ids, [1]);
});

it("only a complete verified plan for the selected indices and peer can grant one confirmation", async () => {
	const { blockReader, selection } = await loadReader();
	const one = block(0, "a", { source: "primary" }), two = block(2, "b", { source: "both" });
	const three = block(3, "c", { source: "peer" });
	const first = packet("merged-blocks", [one], { next: cursor(1), total: 3 });
	const mid = packet("merged-blocks", [two], { next: cursor(2), total: 3 });
	const end = packet("merged-blocks", [three], { total: 3 });
	const chosen = new Map<number, Row>([[3, three], [2, two], [0, one]]);
	const plan = selection(pair, { peer, total: 4 }, false, chosen);
	chosen.clear();
	const reader = (...responses: Row[]) => blockReader(pair, async () => responses.shift()!, plan);
	for (const bad of [packet("merged-blocks", [one]), { ...first, revision }, { ...first, status: "preview" },
		{ ...first, peer: { ...peer, file } }, { ...first, peer: { ...peer, id: "task-" + "0".repeat(59) } },
		{ ...first, preview: { ...first.preview, projectState: "compatible" } }]) await assert.rejects(reader(bad)(0));
	for (const bad of [ { ...mid, revision: "block-page-v1-" + "3".repeat(96) },
		...[{ index: 1 }, { source: "primary" }, { baseLines: 3 }, { resultLines: 2 }].map(fields =>
			packet("merged-blocks", [{ ...two, ...fields }], { next: cursor(2), total: 3 })) ]) {
		const next = reader(first, bad);
		assert.equal((await next(0)).confirm, undefined);
		await assert.rejects(next(1));
	}
	const early = reader(first, mid, { ...end, revision: mid.revision });
	await early(0); assert.equal((await early(1)).confirm, undefined);
	await assert.rejects(early(2));
	const changed = reader(first, mid, end, mid, { ...end, revision: "blocks-v1-" + "3".repeat(96) });
	await changed(0); await changed(1); await changed(2); await changed(1);
	await assert.rejects(changed(2));
	// Leave a valid prior page available after confirmation. A request that
	// should never have been sent must not pass just because the stub ran dry.
	const replies: Row[] = [first, mid, end, mid, end, { ...ok, peer }, mid];
	const choices = blockReader(pair, async () => replies.shift()!, plan);
	await choices(0); await choices(1);
	const stale = await choices(2);
	await choices(1);
	const fresh = await choices(2);
	await assert.rejects(stale.confirm());
	assert.equal(await fresh.confirm(), true);
	await assert.rejects(fresh.confirm());
	await assert.rejects(choices(1), /task\.blocks\.invalid/);
	assert.equal(replies.length, 1, "a spent plan issued another request");
});

it("a malformed completion or lost response never reports a successful block change", async () => {
	const { blockReader, selection } = await loadReader();
	const a = block(0, "+peer", { source: "peer" });
	const plan = selection(pair, { peer, total: 1 }, false, new Map([[0, a]]));
	for (const fields of [{ version: 0 }, { peer: { ...peer, id } }, { peer: undefined }, { changes: [change] },
		{ preview: {} }, { completed: [file, file] }, { completed: [] }, { completed: null }, { uncertain: file }]) {
		const read = blockReader(pair, async req => req.action === "review" ? packet("merged-blocks", [a]) : { ...ok, peer, ...fields }, plan);
		assert.equal(await (await read(0)).confirm(), false);
	}
	let attempts = 0;
	const read = blockReader(pair, async req => {
		if (req.action === "review") return packet("merged-blocks", [a]);
		attempts++;
		throw new Error("transport lost");
	}, plan);
	const last = await read(0);
	await assert.rejects(last.confirm(), /transport lost/);
	await assert.rejects(last.confirm(), /task\.blocks\.invalid/);
	assert.equal(attempts, 1);
});

it("when two navigation reads overlap on one screen the latest choice wins", async () => {
	const u = await picker();
	await u.tasks.showTaskWorkspaces();
	const old = Promise.withResolvers<Response>(), inspect = Promise.withResolvers<Response>();
	const item = u.nodes().find(e => e.localName === "button" && e.textContent.startsWith("t1 · "))!;
	u.late.inspect = old.promise;
	item.onclick!(); await turn();
	u.late.inspect = inspect.promise;
	item.onclick!(); await turn();
	old.resolve(reply({ record: { ...u.record, phase: "running" } }));
	await turn();
	assert.ok(u.root.contains(item), "older response erased the selected task");
	inspect.resolve(reply({ record: u.record }));
	await turn();
	assert.ok(u.find("task.review"));
});

it("selecting a page adds only eligible blocks on that page and repeats each contributor at confirmation", async () => {
	const both = block(0, "+both\n", { source: "both" }), active = block(1, "+active\n", { source: "primary" });
	const one = block(2, "+one\n", { source: "primary" }), two = block(3, "+two\n", { source: "peer" });
	const row = { state: "blocks", blockMode: "merge", competingTask: "t2", appliedBlocks: [1] };
	const u = await picker({ row, replies: [
		packet("merge", [both, active, one], { next: cursor(3), total: 4 }),
		packet("merge", [two], { total: 4 }), packet("merged-blocks", [both, one, two]), { ...ok, peer },
	].map(r => reply(r)) });
	await u.click("combine", { other: "t2" });
	await u.click("toApply");
	await u.click("selectPage");
	u.shows("selected", { count: 2, limit: 127 });
	assert.equal(u.find("selectPage")?.hasAttribute("disabled"), true);
	await u.click("next");
	assert.equal(u.inputs()[0]?.checked, false);
	u.check();
	await u.click("planApply");
	await u.click("continue");
	for (const [who, blocks] of [["t1", "2"], ["t2", "3"], [textIn("fr", "task.blocks.shared"), "0"]])
		u.shows("from", { who, blocks });
	await u.click("confirmApply");
	assert.deepEqual(u.writes()[0]?.blocks, [0, 2, 3]);
});

it("whole-file callbacks from a discarded confirmation cannot write or replace a new block review", async () => {
	for (const started of [false, true]) {
		const pending = Promise.withResolvers<Response>();
		const u = await picker({ replies: [...(started ? [pending.promise] : []), reply(packet())] });
		u.inputs()[0]!.checked = true;
		await u.click("task.apply");
		const confirm = u.find("task.applyConfirm")!;
		if (started) await u.click("task.applyConfirm");
		await u.click("task.returnReview");
		await u.click("open");
		u.check();
		if (started) pending.resolve(reply(ok));
		else confirm.onclick!();
		await turn();
		assert.equal(u.writes().length, started ? 1 : 0);
		assert.equal(u.inputs()[0]?.checked, true);
		assert.equal(u.classed("block-card").length, 1);
	}
});

it("a continued literal diff wraps long lines without adding line breaks between its colour spans", async () => {
	const u = await picker({ replies: [reply(packet())] });
	await u.click("open");
	const diff = u.classed("diff")[0]!;
	assert.ok(diff.className.split(" ").includes("literal"));
	assert.equal(diff.textContent, literal);
	assert.deepEqual(diff.children.map(n => [n.className, n.textContent]),
		[["same", "@@ -1 +1 @@\n"], ["del", "-old\n"], ["add", "+<script>literal()</script>\n"]]);
	const css = readFileSync(new URL("../gui/page/style.css", import.meta.url), "utf8");
	const pre = /#picker \.block-card \.diff \{([^}]*)\}/.exec(css)?.[1] ?? "";
	assert.match(pre, /white-space:\s*pre-wrap;/);
	assert.match(pre, /overflow-wrap:\s*anywhere;/);
	assert.match(css, /#picker \.block-card \.diff span \{[^}]*display:\s*inline;/);
});

it("returning to the task list retires a pending block page in either response order", async () => {
	for (const first of ["list", "blocks"]) {
		const page = Promise.withResolvers<Response>(), list = Promise.withResolvers<Response>();
		const u = await picker({ replies: [reply(packet("project", [block(0)], { next: cursor(1), total: 2 })), page.promise] });
		await u.click("open"); u.check();
		const stale = u.find("planApply")!;
		await u.click("next");
		u.shows("reading");
		u.late.list = list.promise;
		const read = u.tasks.showTaskWorkspaces();
		const newer = () => list.resolve(reply({ attempts: [u.record] }));
		const older = () => page.resolve(reply(packet("project", [block(1, "too late")], { total: 2 })));
		if (first === "blocks") { older(); await turn(); u.shows("task.listLoading"); newer(); }
		else { newer(); await read; older(); }
		await read;
		stale.onclick!(); await turn();
		assert.ok(u.find("task.launch"));
		assert.ok(!u.root.textContent.includes("too late"));
		assert.equal(u.calls.length, 2);
		assert.equal(u.writes().length, 0);
	}
});

it("a late task action cannot open a list on a different thread or submit twice", async () => {
	const done = Promise.withResolvers<Response>();
	const u = await picker({ replies: [done.promise] });
	await u.tasks.showTaskWorkspaces();
	u.nodes().find(e => e.localName === "button" && e.textContent.startsWith("t1 · "))!.onclick!();
	await turn();
	await u.click("task.archive");
	const submit = u.find("task.confirm")!;
	submit.onclick!(); submit.onclick!();
	await turn();
	await u.threads.select("other", "other");
	done.resolve(reply({}));
	await turn();
	assert.equal(u.root.hidden, true);
	assert.deepEqual(u.calls, [{ action: "release", id, thread: initial.thread, revision: "5".repeat(64), confirm: true }]);
});

it("a refused task action offers inspection without replaying the old confirmation", async () => {
	for (const command of ["launch", "archive", "delete"]) {
		const u = await picker({ archived: command === "delete", replies: [reply({}, 409)] });
		await u.tasks.showTaskWorkspaces();
		if (command === "launch") u.inputs()[0]!.value = "t2";
		else {
			u.nodes().find(e => e.localName === "button" && e.textContent.startsWith("t1 · "))!.onclick!();
			await turn();
		}
		await u.click("task." + command);
		const submit = u.find("task.confirm")!;
		await u.click("task.confirm");
		u.shows("task.actionUnconfirmed");
		assert.ok(u.p.element("error").textContent);
		assert.ok(u.find("task.confirm") === undefined);
		submit.onclick!(); await turn();
		await u.click("task.refresh");
		assert.ok(u.find("task.launch"));
		assert.equal(u.calls.length, 1);
	}
});

it("failed task list and review reads leave a fresh route back to the list", async () => {
	const u = await picker({ replies: [reply(packet())] });
	await u.click("open");
	u.late.review = Promise.resolve(reply({}, 409));
	await u.click("task.returnReview");
	u.shows("task.reviewFailed");
	u.late.list = Promise.resolve(reply({}, 409));
	await u.click("task.refresh");
	u.shows("task.listFailed");
	const refresh = u.find("task.refresh")!;
	delete u.late.list;
	await u.click("task.refresh");
	assert.ok(u.find("task.launch"));
	await u.click("settings.close");
	refresh.onclick!(); await turn();
	assert.equal(u.root.hidden, true);
	assert.equal(u.writes().length, 0);
});

it("a refused inspection reports the failure inside the picker and refreshes the list without a write", async () => {
	const u = await picker();
	await u.tasks.showTaskWorkspaces();
	u.late.inspect = Promise.resolve(reply({}, 409));
	const attempt = u.nodes().find(e => e.localName === "button" && e.textContent.startsWith("t1 · "))!;
	attempt.onclick!();
	await turn();
	u.shows("task.inspectFailed");
	assert.equal(u.root.hidden, false);
	assert.equal(u.find("task.launch"), undefined);
	delete u.late.inspect;
	attempt.onclick!();
	await turn();
	u.shows("task.inspectFailed");
	await u.click("task.refresh");
	assert.ok(u.find("task.launch"));
	assert.equal(u.writes().length, 0);
});

it("late task failures cannot replace a block review or fill its error line", async () => {
	for (const stage of ["list", "inspect", "review", "archive"] as const) {
		const late = Promise.withResolvers<Response>();
		const u = await picker({ replies: [...(stage === "archive" ? [late.promise] : []), reply(packet())] });
		await u.tasks.showTaskWorkspaces();
		if (stage !== "archive") u.late[stage] = late.promise;
		if (stage === "list") await u.click("task.refresh");
		else {
			u.nodes().find(e => e.localName === "button" && e.textContent.startsWith("t1 · "))!.onclick!();
			await turn();
			if (stage === "review") await u.click("task.review");
			if (stage === "archive") {
				await u.click("task.archive"); await u.click("task.confirm"); u.shows("task.actionPending");
			}
		}
		if (stage !== "archive") delete u.late[stage];
		await u.enter(); await u.click("open"); u.check();
		late.resolve(reply({}, 409)); await turn();
		assert.equal(u.p.element("error").textContent, "", stage);
		assert.equal(u.inputs()[0]?.checked, true, stage);
		assert.equal(u.writes().length, stage === "archive" ? 1 : 0);
	}
});

it("translating task IDs keeps them in the same list and never copies them into Rename", async () => {
	const u = await picker();
	const sessions = await u.p.module("sessions.js") as { renameSession(): void };
	await u.tasks.showTaskWorkspaces();
	u.inputs()[0]!.value = "t1, t2";
	const late = Promise.withResolvers<Response>();
	u.late.list = late.promise;
	u.words.useLanguage("en");
	await turn();
	assert.ok(u.find("task.launch"));
	assert.equal(u.inputs()[0]?.value, "t1, t2");
	u.words.useLanguage("fr");
	sessions.renameSession();
	const name = u.inputs()[0]!;
	name.value = "Journal";
	late.resolve(reply({ attempts: [] }));
	await turn();
	assert.ok(u.root.contains(name));
	assert.equal(name.value, "Journal");
	assert.equal(u.writes().length, 0);
});
