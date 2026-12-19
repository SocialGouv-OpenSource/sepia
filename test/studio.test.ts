import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { appendWidgets, blankDesign, checkedDesign, compose, widgetBundle, type Block, type Design } from "../extensions/shared/studio-design.ts";
import { defaults, readHarness, saveHarness } from "../extensions/shared/harness.ts";
import { StudioSession, studioRequest } from "../gui/studio.ts";
import { GuiError } from "../gui/protocol.ts";

const place = () => mkdtempSync(join(tmpdir(), "sepia-studio-"));
const file = (agent: string) => join(agent, "sepia", "studio.json");
const read = (agent: string) => studioRequest(agent, { action: "read" });
const save = (agent: string, revision: number, design: Design) => studioRequest(agent, { action: "save", revision, design });
const change = (agent: string, key: string, before: unknown, value: unknown, revision = 1) =>
	studioRequest(agent, { action: "value", revision, key, before, value });
const invalid = (error: unknown) => error instanceof GuiError && error.status === 400;
const stale = (error: unknown) => error instanceof GuiError && error.status === 409;
const text = (value: string) => ({ kind: "text", text: value });
const make = (body: unknown) => compose(blankDesign(), { widgets: [{ id: "brief", title: "Test", slot: "composer", body }] });
const design = () => make({ kind: "stack", children: [
	{ kind: "field", label: "Topic", key: "subject" },
	{ kind: "button", label: "Plan", action: "insert", text: "Plan {{local.subject}}" },
	{ kind: "grid", columns: 2, children: [{ kind: "check", label: "On", key: "enabled" }, { kind: "note", label: "Notes", key: "memo" }] },
] });

describe("composable GUI data", () => {
	it("moves, edits, inserts and deletes a subtree without rewriting siblings or the input design", () => {
		const before = design();
		const result = compose(before, {
			layout: { accent: "#EE7331", sessions: "right", panels: ["todo", "context"] },
			widgets: [{ id: "brief", slot: "view" }],
			edit: [
				{ id: "brief", path: [1], set: { label: "Outline" } },
				{ id: "brief", path: [2], insert: { at: 1, block: text("Added") } },
				{ id: "brief", path: [2], deleteChild: 0 },
			],
		});
		assert.deepEqual(before, design());
		const w = result.widgets[0];
		assert.equal(w.slot, "view");
		assert.equal(w.body.children![1].label, "Outline");
		assert.equal(w.body.children![1].text, "Plan {{local.subject}}");
		assert.deepEqual(w.body.children![2].children, [text("Added"), before.widgets[0].body.children![2].children![1]]);
		assert.deepEqual(compose(result, { layout: { accent: null }, remove: ["brief"] }),
			{ layout: { sessions: "right", panels: ["todo", "context"] }, widgets: [] });
		assert.deepEqual(compose(result, { reset: true }), blankDesign());
	});

	it("groups, inserts, reorders and unwraps a private block without copying its contents to the model", async () => {
		const agent = place(), session = new StudioSession();
		const before = make({ kind: "note", key: "pad", label: "Private caption", initial: "Private start" });
		await save(agent, 0, before);
		await change(agent, "brief.pad", null, "Unshared input");
		const modify = (...ops: object[]) => session.request(agent, { action: "propose", changes: {
			edit: ops.map(op => ({ id: "brief", path: [], ...op })),
		} });
		const result = modify({ wrap: { kind: "tabs", items: ["One"] } },
			{ insert: { tab: "Two", block: text("Fresh") } }, { moveChild: { from: 0, to: 1 } });
		assert.doesNotMatch(JSON.stringify(result), /Private|Unshared|Fresh|One|Two/);
		const grouped = session.proposal!.design;
		assert.deepEqual(grouped.widgets[0].body.items, ["Two", "One"]);
		assert.deepEqual(grouped.widgets[0].body.children, [text("Fresh"), before.widgets[0].body]);
		assert.deepEqual((await read(agent)).design, before);
		for (const op of [{ wrap: { kind: "note" } }, { wrap: { kind: "stack", children: [] } }, { wrap: { kind: "grid" } },
			{ unwrap: true }, { unwrap: false }, { moveChild: { from: -1, to: 0 } }, { moveChild: { from: 0, to: 2 } },
			{ moveChild: { from: 0, to: 1, other: 2 } }, { moveChild: { from: 1, to: 0 }, deleteChild: 0 }]) {
			assert.throws(() => modify(op));
			assert.equal(session.proposal!.design, grouped);
		}
		modify({ deleteChild: 0 }, { unwrap: true });
		assert.deepEqual(session.proposal!.design, before);
		assert.throws(() => modify(...Array(6).fill({ wrap: { kind: "row" } })));
		const state = await save(agent, 1, grouped);
		assert.equal(state.values["brief.pad"], "Unshared input");
	});

	it("keeps labels with their tab, validates local references and forbids edits outside the tree", () => {
		const tabs = make({ kind: "tabs", items: ["One"], children: [text("A")] });
		const edit = (operation: object) => compose(tabs, { edit: [{ id: "brief", path: [], ...operation }] });
		const two = edit({ insert: { block: text("B"), tab: "Two" } });
		assert.deepEqual(two.widgets[0].body.items, ["One", "Two"]);
		assert.deepEqual(compose(two, { edit: [{ id: "brief", path: [], deleteChild: 1 }] }), tabs);
		for (const op of [{ insert: { block: text("B") } }, { path: [5], set: text("C") },
			{ deleteChild: 0 }, { set: { script: "never" } }, { set: text("x"), deleteChild: 1 },
			{ path: [-1], set: { text: "bad" } }, { path: ["__proto__"], set: { text: "no" } }]) assert.throws(() => edit(op));
		assert.throws(() => compose(design(), { edit: [{ id: "brief", path: [], deleteChild: 0 }] }));
	});

	it("rejects arbitrary code, unknown capabilities, invalid layouts and unbounded structures", () => {
		for (const body of [
			{ kind: "script", text: "no" }, { kind: "button", action: "send", text: "no", label: "x" },
			{ kind: "button", action: "insert", text: "  /memory", label: "x" },
			{ ...text("test"), html: "<b>" }, { ...text("x"), href: "outside" },
			{ ...text("x"), style: "display:none" }, { ...text("x"), when: { key: "absent", equals: 1 } },
			{ kind: "list", source: "environment" }, { kind: "timer", key: "clock", label: "A", minutes: 0 },
			{ kind: "note", key: "constructor", label: "A" }, { kind: "counter", key: "__proto__", label: "x" },
			{ kind: "stack", children: [{ kind: "note", key: "one", label: "A" }, { kind: "check", key: "one", label: "B" }] },
			{ kind: "button", action: "view", target: "gone", label: "View" }, text("X\u202eY"),
			{ kind: "grid", columns: 12, children: [text("a")] }, { kind: "table", columnsText: ["A"], rows: [["A", "B"]] },
			{ kind: "stack", children: Array.from({ length: 10 }, () => ({ kind: "row", children: Array(20).fill(text("a")) })) },
			{ kind: "stack", children: Array(16).fill(text("é".repeat(1800))) },
		]) assert.throws(() => make(body));
		let tree: unknown = text("OK");
		for (let i = 0; i < 6; i++) tree = { kind: "stack", children: [tree] };
		assert.throws(() => make(tree));
		for (const layout of [{ fontSize: 24 }, { sessionWidth: 12.5 }, { placeholder: "\u001b[0m" }, { panels: ["todo", "todo"] },
			{ paper: "#f00" }, { accent: "url(file)" }, { theme: "bad" }, { messages: "hidden" }, { question: false },
			JSON.parse('{"__proto__":{"bad":true}}')]) assert.throws(() => compose(blankDesign(), { layout }));
		assert.throws(() => checkedDesign({ ...design(), permissions: {} }));
		assert.throws(() => compose(blankDesign(), { apply: true }));
		assert.doesNotThrow(() => make(text("<img onerror=never>")));
	});

	it("keeps worker proposals separate and exposes only the structure, never private content", async () => {
		const agent = place(), one = new StudioSession(), two = new StudioSession();
		const propose = (changes: unknown) => one.request(agent, { action: "propose", changes });
		propose(design());
		propose({ layout: { placeholder: "private placeholder" }, edit: [{ id: "brief", path: [1], set: { text: "private prompt" } }] });
		const proposal = one.proposal!;
		assert.equal(proposal.sequence, 2);
		assert.equal(proposal.design.widgets.length, 1);
		assert.equal(existsSync(file(agent)), false);
		assert.equal(two.request(agent, { action: "inspect" }).widgets.length, 0);
		assert.throws(() => one.request(agent, { action: "save", design: blankDesign() }), invalid);
		assert.throws(() => one.request(agent, { action: "inspect", include: "values" }), invalid);
		assert.throws(() => propose({ layout: { accent: "red" } }));
		assert.throws(() => one.discard(1), stale);
		assert.equal(one.proposal, proposal);
		await save(agent, 0, proposal.design);
		await change(agent, "brief.memo", null, "private note");
		const inspected = JSON.stringify(two.request(agent, { action: "inspect" }));
		assert.doesNotMatch(inspected, /private|Topic|Plan|Notes|Test/);
		assert.match(inspected, /"key":"memo"/);
		one.discard(2);
		assert.equal(one.proposal, undefined);
	});
});

describe("operator-owned GUI designs", () => {
	it("round trips named designs, notes, undo and redo with no personal values in presets", async () => {
		const agent = place();
		assert.deepEqual((await read(agent)).design, blankDesign());
		await save(agent, 0, design());
		assert.equal(statSync(file(agent)).mode & 0o777, 0o600);
		await change(agent, "brief.memo", null, "one\ntwo");
		const booked = await studioRequest(agent, { action: "bookmark", revision: 1, name: "Review" });
		const data = JSON.parse(readFileSync(file(agent), "utf8"));
		assert.deepEqual(data.library, [{ name: "Review", design: design() }]);
		assert.deepEqual(booked.library, ["Review"]);
		const empty = await save(agent, booked.revision, blankDesign());
		assert.deepEqual(empty.values, {});
		const loaded = await studioRequest(agent, { action: "load", name: "Review" });
		assert.deepEqual("preview" in loaded && loaded.preview, design());
		assert.deepEqual((await read(agent)).design, blankDesign());
		const back = await studioRequest(agent, { action: "undo", revision: empty.revision });
		assert.deepEqual(back.design, design());
		assert.equal(back.values["brief.memo"], "one\ntwo");
		const forward = await studioRequest(agent, { action: "redo", revision: back.revision });
		assert.deepEqual(forward.design, blankDesign());
		assert.deepEqual((await studioRequest(agent, { action: "forget", name: "Review", revision: forward.revision })).library, []);
	});
	it("preserves newer notes when undoing and redoing layout changes", async () => {
		const agent = place();
		await save(agent, 0, design());
		await change(agent, "brief.memo", null, "original");
		await save(agent, 1, compose(design(), { layout: { density: "compact" } }));
		await change(agent, "brief.memo", "original", "new", 2);
		const back = await studioRequest(agent, { action: "undo", revision: 2 });
		assert.deepEqual(back.design.layout, {});
		assert.equal(back.values["brief.memo"], "new");
		await change(agent, "brief.memo", "new", "", back.revision);
		const next = await studioRequest(agent, { action: "redo", revision: back.revision });
		assert.deepEqual(next.design.layout, { density: "compact" });
		assert.equal(next.values["brief.memo"], "");
	});
	it("serializes concurrent edits, checks each value separately and refuses stale writes", async () => {
		const agent = place(), left = design(), right = compose(left, { layout: { composer: "top" } });
		const results = await Promise.allSettled([save(agent, 0, left), save(agent, 0, right)]);
		assert.deepEqual(results.map(r => r.status).sort(), ["fulfilled", "rejected"]);
		await Promise.all([change(agent, "brief.memo", null, "saved"), change(agent, "brief.enabled", null, true)]);
		await assert.rejects(change(agent, "brief.memo", null, "stale"), stale);
		await assert.rejects(change(agent, "brief.unknown", null, false), invalid);
		await assert.rejects(change(agent, "brief.enabled", true, "true"), invalid);
		await assert.rejects(change(agent, "brief.memo", "saved", "x".repeat(4001)), invalid);
		await assert.rejects(studioRequest(agent, { action: "read", thread: "x" }), invalid);
		await assert.rejects(save(agent, 0, blankDesign()), stale);
		assert.deepEqual((await read(agent)).values, { "brief.memo": "saved", "brief.enabled": true });
	});
	it("validates all persisted control types and limits the history", async () => {
		const agent = place();
		const body: Block = { kind: "row", children: [
			{ kind: "choice", label: "Choice", key: "choice", items: ["a", "b"] },
			{ kind: "checklist", label: "List", key: "list" },
			{ kind: "timer", label: "Timer", key: "timer", minutes: 5 },
			{ kind: "counter", label: "Count", key: "count" },
		] };
		await save(agent, 0, make(body));
		for (const [k, ok, wrong] of [
			["choice", "a", "c"], ["timer", { seconds: 200, until: 0 }, { seconds: 320, until: 0 }],
			["count", 1, 0.1], ["list", [{ text: "ok", done: true }], [{ text: "bad", done: null }]],
		] as const) {
			await change(agent, "brief." + k, null, ok);
			await assert.rejects(change(agent, "brief." + k, ok, wrong), invalid);
		}
		for (let revision = 1; revision <= 14; revision++) await save(agent, revision, compose(make(body), { layout: { radius: revision } }));
		const state = await read(agent);
		assert.equal(state.undo, 12);
		assert.equal(state.values["brief.count"], 1);
	});
	it("never overwrites a malformed, future or linked store", async () => {
		const agent = place();
		mkdirSync(join(agent, "sepia"));
		const outside = join(agent, "outside");
		for (const data of ["{", '{"version":2}', '{"version":1,"values":{}}']) {
			writeFileSync(file(agent), data);
			await assert.rejects(save(agent, 0, design()), stale);
			assert.equal(readFileSync(file(agent), "utf8"), data);
		}
		writeFileSync(outside, "unrelated");
		const other = place();
		mkdirSync(join(other, "sepia"));
		symlinkSync(outside, file(other));
		await assert.rejects(read(other), stale);
		await assert.rejects(save(other, 0, design()), stale);
		assert.equal(readFileSync(outside, "utf8"), "unrelated");
	});
});

it("allows only ordered local calculations, with bounded arity and typed targets", () => {
	const create = (computed: unknown[], children: unknown[] = []) => compose(blankDesign(), { widgets: [{
		id: "price", slot: "page", title: "Budget", computed,
		body: { kind: "stack", children: [
			{ kind: "counter", key: "hours", label: "Hours" },
			{ kind: "button", action: "step", label: "Add day", target: "hours", value: 8 },
			{ kind: "stat", label: "Estimate", text: "{{local.rate}}" },
			...children,
		] },
	}] });
	const valid = { key: "rate", op: "multiply", args: ["{{local.hours}}", 75] };
	const percent = { key: "ratio", op: "percent", args: ["{{local.rate}}", 800] };
	assert.equal(create([valid, percent]).widgets[0].computed?.length, 2);
	for (const values of [
		[percent, valid], [valid, valid], [{ ...valid, op: "eval" }], [{ ...valid, args: ["{{local.rate}}"] }],
		[{ ...valid, args: ["{{password}}"] }], [{ ...valid, args: [Infinity] }], [{ ...valid, args: Array(13).fill(1) }],
		[{ ...valid, key: "hours" }], [{ ...valid, op: "checked", args: ["{{local.hours}}"] }],
		[valid, { ...percent, args: [10] }],
	]) assert.throws(() => create(values));
	for (const action of ["clear", "toggle", "step"]) assert.throws(() => create([valid], [{ kind: "button", label: "No", action, target: "rate", ...(action === "step" ? { value: 1 } : {}) }]));
});

it("bounds artwork dimensions, marks, colours, field references and drawing count", () => {
	const mark = { shape: "circle", points: ["{{words}}", 30, 20], ink: "#a999ff" };
	const art = { kind: "drawing", height: 100, label: "Horizon", marks: [mark] };
	assert.doesNotThrow(() => make(art));
	for (const change of [
		{ ink: "#bad" }, { ink: "url(example)" }, { points: ["{{local.missing}}", 0, 0] },
		{ shape: "script" }, { weight: 5 }, { points: [900, 0, 30] }, { points: [NaN, 0, 0] },
		{ points: ["{{html}}", 30, 5] }, { href: "x" }, { shape: "line", points: [0, 1, 2] },
		{ shape: "line", points: [0, 1, 2, 3], weight: 300 }, { shape: "arc", points: [0, 1, 2, 3] },
	]) assert.throws(() => make({ ...art, marks: [{ ...mark, ...change }] }));
	for (const bad of [{ height: 241 }, { height: -1 }, { marks: [] }, { marks: Array(37).fill(mark) }])
		assert.throws(() => make({ ...art, ...bad }));
	assert.throws(() => make({ kind: "row", children: Array(7).fill(art) }));
});

it("validates insert modes and only accepts a suffix when wrapping", () => {
	const button = { kind: "button", label: "Draft", action: "insert", text: "**" };
	assert.doesNotThrow(() => make({ ...button, position: "wrap", suffix: "**" }));
	for (const bad of [{ position: "replace" }, { suffix: "**" }, { position: "wrap" }, { position: "wrap", suffix: "{{local.absent}}" }])
		assert.throws(() => make({ ...button, ...bad }));
});

it("incorporates the operator’s placement in the next conversational edit without saving or sharing any text", async () => {
	const agent = place(), session = new StudioSession();
	session.request(agent, { action: "propose", changes: design() });
	const moved = compose(design(), { widgets: [{ id: "brief", slot: "view" }] });
	assert.throws(() => session.request(agent, { action: "stage", design: moved }), invalid);
	assert.throws(() => session.stage(agent, 0, 0, moved), stale);
	assert.throws(() => session.stage(agent, 0, 1, { ...moved, values: { "brief.memo": "note" } }), invalid);
	const next = session.stage(agent, 0, 1, moved);
	assert.equal(next.sequence, 2);
	const seen = session.request(agent, { action: "inspect" });
	assert.doesNotMatch(JSON.stringify(seen), /Notes|Topic|Test/);
	assert.equal(seen.widgets[0].slot, "view");
	session.request(agent, { action: "propose", changes: { edit: [{ id: "brief", path: [0], set: { label: "Subject" } }] } });
	assert.equal(session.proposal?.design.widgets[0].slot, "view");
	assert.equal(session.proposal?.design.widgets[0].body.children?.[0].label, "Subject");
	assert.equal((await read(agent)).revision, 0);
	assert.throws(() => session.stage(agent, 0, next.sequence, moved), stale);
	await save(agent, 0, design());
	assert.throws(() => session.stage(agent, 0, 3, moved), stale);
});

it("prepares bounded execution settings independently of appearance or operator-owned profiles", async () => {
	const agent = place(), session = new StudioSession(), another = new StudioSession();
	const propose = (changes: unknown) => session.exchange(agent, { action: "propose_settings", changes });
	assert.equal(readHarness(agent), defaults);
	propose({ shellTimeout: 30000, concurrency: 2, profile: "choose" });
	propose({ depth: 1, queueEnter: 1 });
	assert.equal(readHarness(agent), defaults);
	assert.equal(session.proposal, undefined);
	const suggestion = session.execution.current(agent, 2);
	assert.deepEqual(suggestion.changes, { shellTimeout: 30000, concurrency: 2, profile: "choose", depth: 1, queueEnter: 1 });
	const inspected = session.exchange(agent, { action: "inspect_settings" });
	assert.ok("pending" in inspected && "active" in inspected && inspected.active);
	assert.equal(inspected.active.profile, "inherited");
	assert.deepEqual(inspected.pending, suggestion.changes);
	assert.equal(another.execution.suggestion, undefined);
	for (const bad of [[], {}, { profile: "pr_unavailable" }, { permissions: true }, { depth: -1 }, { autoApprove: 1 },
		{ depth: 1.1 }, { queueEnter: true }, { shellTimeout: 3600001 }, { concurrency: "2" }, JSON.parse('{"__proto__":9}')])
		assert.throws(() => propose(bad));
	assert.equal(session.execution.suggestion, suggestion);
	assert.throws(() => session.execution.discard(1), stale);
	assert.throws(() => session.exchange(agent, { action: "inspect_settings", changes: {} }), invalid);
	assert.throws(() => session.exchange(agent, { action: "save", changes: {} }), invalid);
	propose({ shellTimeout: null });
	assert.equal(session.execution.current(agent, 3).changes.shellTimeout, defaults.shellTimeout);
	assert.equal(await saveHarness(agent, defaults, { ...defaults, concurrency: 2 }, () => false), "conflict");
	assert.equal(readHarness(agent), defaults);
	assert.equal(await saveHarness(agent, defaults, { ...defaults, concurrency: 2 }), "saved");
	assert.throws(() => session.execution.current(agent, 3), stale);
	assert.equal((session.exchange(agent, { action: "inspect_settings" }) as { pending?: unknown }).pending, undefined);
	session.execution.discard(3);
	assert.equal(session.execution.suggestion, undefined);
	assert.equal((await read(agent)).revision, 0);
});

describe("reusable GUI widgets", () => {
	it("follows linked views once, remaps their links on paste and preserves unrelated widgets", () => {
		const link = (target: string) => ({ kind: "button", action: "view", target, label: "Open" });
		const source = compose(design(), { layout: { density: "airy" }, widgets: [
			{ id: "index", title: "Shortcuts", slot: "actions", body: link("a") },
			{ id: "b", title: "Board", slot: "page", body: link("a") },
			{ id: "a", title: "Overview", slot: "view", body: link("b") },
		] });
		const bundle = widgetBundle(source, "index");
		assert.deepEqual(bundle.layout, {});
		assert.deepEqual(bundle.widgets.map(w => w.id), ["index", "a", "b"]);
		const original = compose(source, { layout: { density: "compact" } });
		const next = appendWidgets(original, bundle);
		assert.deepEqual(next.layout, { density: "compact" });
		assert.deepEqual(next.widgets.slice(0, 4), original.widgets);
		assert.deepEqual(next.widgets.slice(4).map(w => [w.id, w.body.target]), [
			["index-2", "a-2"], ["a-2", "b-2"], ["b-2", "a-2"],
		]);
		assert.equal(bundle.widgets[0].body.target, "a");
		assert.throws(() => appendWidgets(original, blankDesign()));
		assert.throws(() => widgetBundle(source, "gone"));
	});

	it("keeps a private gallery independent of previews, control edits and undo", async () => {
		const agent = place(), session = new StudioSession();
		await save(agent, 0, design());
		await change(agent, "brief.memo", null, "local entry");
		session.request(agent, { action: "propose", changes: { layout: { composer: "top" } } });
		const input = compose(design(), { widgets: [{ id: "brief", title: "Saved template" }] });
		const collect = (design: unknown, edition = 0) => studioRequest(agent, { action: "collect", design, revision: 1, edition });
		const result = await collect(input);
		assert.equal(result.revision, 1);
		assert.deepEqual(result.gallery, { edition: 1, items: [input] });
		assert.doesNotMatch(JSON.stringify(result.gallery), /local entry/);
		assert.deepEqual((await collect(input, 1)).gallery, result.gallery);
		await assert.rejects(collect(input), stale);
		await assert.rejects(collect({ ...input, layout: { font: "serif" } }, 1), invalid);
		await assert.rejects(collect({ ...input, values: { "brief.memo": "other" } }, 1), invalid);
		await assert.rejects(collect(compose(input, { widgets: [{ id: "unrelated", slot: "view", title: "More", body: text("Extra") }] }), 1), invalid);
		const inspect = session.request(agent, { action: "inspect" });
		assert.equal(inspect.layout.composer, "top");
		assert.doesNotMatch(JSON.stringify(inspect), /Saved template|local entry/);
		assert.equal((await read(agent)).undo, 1);
		await change(agent, "brief.memo", "local entry", "new entry");
		await assert.rejects(studioRequest(agent, { action: "uncollect", revision: 1, edition: 0, index: 0 }), stale);
		const next = await studioRequest(agent, { action: "uncollect", revision: 1, edition: 1, index: 0 });
		assert.deepEqual(next.gallery, { edition: 2, items: [] });
		assert.deepEqual(next.design, design());
		assert.deepEqual(next.values, { "brief.memo": "new entry" });
	});
});

it("validates live conditions and bounded slider values including after resizing the range", async () => {
	const slider = { kind: "slider", label: "Goal", key: "goal", min: 1, max: 100, initial: 10 };
	const conditional = (when: object) => make({ ...text("Goal"), when });
	for (const when of [{ key: "{{missing}}", below: 10 }, { key: "{{local.missing}}", equals: 0 },
		{ key: "{{words}}", atLeast: "100" }, { key: "{{words}}", below: 100, atLeast: 1 },
		{ key: "{{words}}", unknown: true }]) assert.throws(() => conditional(when));
	for (const patch of [{ min: 100 }, { max: 9 }, { min: -1e6 }, { initial: 1.1 }, { initial: "50" }]) {
		assert.throws(() => make({ ...slider, ...patch }));
	}
	const agent = place();
	await save(agent, 0, make(slider));
	for (const value of [0, 101, 2.5, "12", true]) await assert.rejects(change(agent, "brief.goal", null, value), invalid);
	await change(agent, "brief.goal", null, 83);
	const resized = await save(agent, 1, make({ ...slider, max: 20 }));
	assert.deepEqual(resized.values, {});
	assert.deepEqual((await studioRequest(agent, { action: "undo", revision: 2 })).values, { "brief.goal": 83 });
});

it("applies independent light and dark colour patches without erasing a widget's structure", () => {
	const initial = design();
	const widget = (colors: unknown) => ({ id: "brief", colors });
	const base = compose(initial, { layout: { darkPaper: "#0f172a", darkAccent: "#52dddd" },
		widgets: [widget({ paper: "#ffeed0", darkAccent: "#eb9971" })] });
	const result = compose(base, { widgets: [widget({ accent: "#933300", darkAccent: null })] });
	assert.deepEqual(result.widgets[0].colors, { paper: "#ffeed0", accent: "#933300" });
	assert.equal(result.layout.darkAccent, "#52dddd");
	assert.deepEqual(result.widgets[0].body, initial.widgets[0].body);
	assert.deepEqual(compose(result, { widgets: [widget(null)], layout: { darkAccent: null, darkPaper: null } }), initial);
	for (const colors of ["red", { accent: "tomato" }, { paper: "url(file)" }, { darkPaper: "#fff" }, { other: "#ffffff" }]) {
		assert.throws(() => compose(initial, { widgets: [widget(colors)] }));
	}
	assert.throws(() => compose(initial, { layout: { darkAccent: "tomato" } }));
});
