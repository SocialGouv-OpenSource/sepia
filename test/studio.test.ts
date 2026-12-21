import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import * as quickjs from "quickjs-wasi";
import { componentAsset, COMPONENT_ROUTES } from "../gui/studio-assets.ts";
import { evaluate } from "../gui/components/engine.js";
import { CSP } from "../gui/security.ts";
import { checkedCatalog, checkedPlugin, composerChain, displayedDesign, installPlugin, pluginAccess, pluginBundle, removePlugin, appendWidgets, blankDesign, checkedComponentResult, checkedReplacement, checkedDesign, compose, widgetBundle, type Block, type Design } from "../extensions/shared/studio-design.ts";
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

describe("Studio extensions and composable message controls", () => {
	const source = () => ({
		format: "sepia.plugin/1", id: "planner", name: "Writing assistant", description: "Plan the next paragraph", version: "1.0.0",
		widgets: design().widgets, composer: { rows: [["@brief"], ["editor"], ["create", "model", "send", "abort"]] },
	});
	const grant = (agent: string, revision: number, allow: boolean) => studioRequest(agent, { action: "grant", id: "planner", revision, allow });
	it("checks every adaptive composer branch, including ownership and hidden submission buttons", () => {
		const rows = [["editor"], ["create", "send"]];
		const choice = { when: "narrow", rows: [["@brief"], ["abort"]] };
		const withModes = (variants: unknown) => compose(design(), { composer: { rows, variants } });
		for (const bad of [null, {}, [choice, choice], [{ ...choice, when: "other" }], [{ ...choice, when: "running", extra: true }],
			[{ ...choice, rows: [["send", "@brief"]] }], [{ ...choice, rows: [["queue"]] }], [{ ...choice, rows: [["@missing"]] }],
			[{ ...choice, rows: [["editor", "editor"]] }], [{ ...choice, variants: [] }]])
			assert.throws(() => withModes(bad));
		const active = withModes([choice, { when: "attachments", rows: [["attachments"], ["editor", "send"]] }]);
		assert.throws(() => compose(active, { widgets: [{ id: "brief", slot: "floating" }] }));
		const plugin = checkedPlugin({ ...source(), composer: active.composer });
		assert.deepEqual(pluginAccess(plugin).parts, ["editor", "create", "send", "abort", "attachments"]);
		assert.deepEqual(pluginAccess(plugin).contexts, ["narrow", "attachments"]);
		const installed = installPlugin(blankDesign(), plugin);
		assert.throws(() => compose(installed, { composer: active.composer }));
		assert.deepEqual(displayedDesign(installed, ["planner"]).composer, active.composer);
	});
	it("rejects duplicated controls, unknown references, hidden sends, and out-of-bounds floating windows", () => {
		const base = design();
		const arrange = (rows: unknown) => compose(base, { composer: { rows } });
		for (const rows of [[], [[]], [["send"]], [["@brief","queue"]], [["@brief","send"]], [["@nowhere"]], [["editor"], ["editor"]], [["#message"]], [["editor","permissions"]]])
			assert.throws(() => arrange(rows));
		assert.deepEqual(compose(arrange([["@brief"]]), { composer: null }), base);
		const frame = { x: 25, y: 80, width: 400, height: 200 };
		const move = (props: object) => compose(base, { widgets: [{ id: "brief", slot: "floating", frame: { ...frame, ...props } }] });
		assert.deepEqual(move({}).widgets[0].frame, frame);
		for (const patch of [{ x: -1 }, { y: 101 }, { width: 2 }, { height: Infinity }, { x: 1.5 }, { html: "x" }]) assert.throws(() => move(patch));
	});
	it("round trips versioned packages with independent identity, strict ownership and immutable inputs", () => {
		const item = source(), installed = installPlugin(blankDesign(), item);
		assert.deepEqual(pluginBundle(installed, item.id), item);
		assert.deepEqual(removePlugin(installed, item.id), blankDesign());
		assert.deepEqual(displayedDesign(installed, []).widgets, []);
		assert.equal(displayedDesign(installed, []).composer, undefined);
		assert.deepEqual(displayedDesign(installed, [item.id]).composer, item.composer);
		assert.throws(() => installPlugin(design(), item));
		for (const patch of [{ version: "1" }, { id: "constructor" }, { values: {} }, { grants: ["planner"] }, { activated: true }, { format: "npm" }, { source: "remote" }])
			assert.throws(() => checkedPlugin({ ...item, ...patch }));
		assert.throws(() => installPlugin(installed, item));
		assert.throws(() => installPlugin(installed, { ...item, version: "0.9.9" }));
		const update = installPlugin(installed, { ...item, version: "1.10.0" });
		assert.throws(() => installPlugin(update, { ...item, version: "1.9.9" }));
		assert.throws(() => compose(installed, { remove: ["brief"] }));
		assert.throws(() => compose(installed, { composer: { rows: [["@brief"]] } }));
		assert.throws(() => checkedDesign({ ...installed, plugins: [...installed.plugins!, { ...installed.plugins![0], id: "second" }] }));
		assert.throws(() => checkedPlugin({ ...item, widgets: make({ kind: "button", action: "view", target: "another", label: "Go" }).widgets }));
	});
	it("lets Creator validate a manifest without changing the workspace, executing code or overwriting another proposal", async () => {
		const agent = place(), session = new StudioSession();
		const check = (changes: unknown) => session.exchange(agent, { action: "check_plugin", changes });
		const item = { ...source(), widgets: make({ kind: "component", key: "code", label: "Example", script: "throw Error('private source')",
			inputs: ["words"], actions: ["model"] }).widgets };
		const report = JSON.stringify(check(item));
		assert.match(report, /"checked":true.*"reads":\["words"\].*"actions":\["model"\].*"codeExecuted":false/);
		assert.doesNotMatch(report, /private source|Example|assistant|grants/);
		assert.equal(session.proposal, undefined);
		assert.throws(() => check({ ...item, version: "latest" }));
		const saved = await save(agent, 0, installPlugin(blankDesign(), item));
		assert.throws(() => check(item));
		session.exchange(agent, { action: "propose", changes: { layout: { density: "compact" } } });
		const pending = session.proposal;
		check({ ...item, version: "1.1.0" });
		assert.equal(session.proposal, pending);
		assert.deepEqual(await read(agent), saved);
	});
	it("bounds each synthetic sequence and binds failures to a declared step", async () => {
		const block = { kind: "component", key: "code", label: "Test", script: "return h('button',{event:'next'},'Next')" };
		const step = { event: "next", expect: "1" };
		for (const scenario of [[], [step, step, step, step, step], [{ event: "!" }], [{ ...step, value: [] }],
			[{ ...step, expect: " " }], [{ ...step, value: 10.1 }], [{ ...step, expect: "a".repeat(161) }], [{ ...step, script: "x" }]])
			assert.throws(() => make({ ...block, scenario }));
		const agent = place(), session = new StudioSession();
		const pack = { ...source(), widgets: make({ ...block, scenario: [step] }).widgets };
		const waiting = session.exchange(agent, { action: "test_plugin", changes: pack });
		const error = { status: "failed", component: 1, gesture: 1, problem: "expectation" };
		for (const patch of [{ gesture: 0 }, { gesture: 2 }, { line: 42 }, { text: "payload" }])
			assert.throws(() => session.answerTest(1, { ...error, ...patch }), invalid);
		session.answerTest(1, error);
		assert.deepEqual(await waiting, error);
	});
	it("requires an exact Creator test receipt, scoped to the current request, with no free text or access to saved values", async () => {
		const agent = place(), session = new StudioSession();
		let shown = 0;
		const bundle = { ...source(), widgets: make({ kind: "component", key: "code", label: "Test", script: "throw Error('private')" }).widgets };
		const begin = () => session.exchange(agent, { action: "test_plugin", changes: bundle }, () => { shown++; });
		assert.deepEqual(await session.exchange(agent, { action: "test_plugin", changes: source() }), { status: "no-code", codeExecuted: false });
		assert.throws(() => session.exchange(agent, { action: "test_plugin", changes: { ...bundle, grants: ["planner"] } }));
		const first = begin();
		assert.equal(shown, 1);
		assert.equal(session.trial?.sequence, 1);
		assert.throws(begin, stale);
		const report = { status: "failed", component: 1, gesture: 2, problem: "failed", line: 1 };
		for (const change of [{ component: 2 }, { gesture: 5 }, { gesture: -1 }, { line: "private" }, { problem: "private" }, { stack: "private" }])
			assert.throws(() => session.answerTest(1, { ...report, ...change }), invalid);
		assert.throws(() => session.answerTest(1, { status: "passed", source: "private" }), invalid);
		assert.throws(() => session.answerTest(2, report), stale);
		session.answerTest(1, report);
		assert.deepEqual(await first, report);
		assert.equal(session.trial, undefined);
		assert.equal(shown, 2);
		const second = begin();
		assert.throws(() => session.answerTest(1, report), stale);
		session.answerTest(2, { status: "declined" });
		assert.deepEqual(await second, { status: "declined" });
		const third = begin();
		session.cancelTrial();
		assert.deepEqual(await third, { status: "cancelled" });
		assert.equal(session.proposal, undefined);
		assert.equal((await read(agent)).revision, 0);
	});
	it("looks up bundled examples in both languages and keeps customized copies private", async () => {
		const agent = place(), session = new StudioSession(), id = "sepia-focus";
		const list = (changes?: unknown) => session.exchange(agent,
			{ action: "plugin_examples", ...(changes !== undefined ? { changes } : {}) }) as {
				language: string; examples: { id: string; name: string; version: string }[]; example: unknown;
			};
		const english = list({ language: "en" }), french = list({ language: "fr" });
		assert.deepEqual(english.examples.map(e => e.id), ["sepia-focus", "sepia-brief", "sepia-cockpit", "sepia-intent", "sepia-desk"]);
		assert.equal(list().examples.length, english.examples.length);
		assert.equal(english.examples[0].name, "Focus time");
		assert.equal(french.examples[0].name, "Concentration");
		assert.doesNotMatch(JSON.stringify(english), /return h\(|"script":/);
		const frenchClock = checkedPlugin(list({ language: "fr", id }).example);
		const selection = { language: "fr", id, version: frenchClock.version };
		const select = (changes: unknown) => session.request(agent, { action: "propose_example", changes });
		for (const bad of [false, null, [], { language: "other" }, { id: "absent" }, { id, version: "1.0.0" },
			{ id, language: "fr", source: "catalog" }]) assert.throws(() => list(bad), invalid);
		for (const bad of [null, {}, { id }, { id, language: "en" }, { id, version: frenchClock.version },
			{ ...selection, version: "0.0.0" }, { ...selection, language: "de" }, { ...selection, manifest: frenchClock }])
			assert.throws(() => select(bad), invalid);
		assert.equal(Boolean(session.proposal), false);
		assert.doesNotMatch(JSON.stringify(select(selection)), /Concentration|Bilan/);
		assert.deepEqual(pluginBundle(session.proposal!.design, id), frenchClock);
		assert.equal((await read(agent)).revision, 0);
		const another = new StudioSession();
		await save(agent, 0, installPlugin(blankDesign(), { ...frenchClock, name: "Private replacement", description: "local text" }));
		const reading = list({ id, language: "fr" });
		assert.deepEqual(reading.example, frenchClock);
		assert.doesNotMatch(JSON.stringify(reading), /Private replacement|local text/);
		assert.throws(() => another.request(agent, { action: "propose_example", changes: selection }), /plugin.version/);
		assert.equal(another.proposal, undefined);
		assert.equal((await read(agent)).revision, 1);
	});
	const catalog = (...packages: unknown[]) => ({ format: "sepia.catalog/1", packages });
	it("rejects malformed, ambiguous or oversized catalogs before retaining any package", () => {
		const item = source();
		for (const bad of [null, {}, catalog(), { ...catalog(item), grants: ["planner"] }, { ...catalog(item), format: "other" },
			catalog(item, item), catalog(item, { ...item, values: {} }), catalog(item, { ...item, name: "Same version" }),
			catalog(...Array.from({ length: 25 }, (_, i) => ({ ...item, version: "1.0." + i })))])
			assert.throws(() => checkedCatalog(bad));
		const large = { ...item, widgets: make({ kind: "stack", children: Array.from({ length: 12 }, () => text("a".repeat(1800))) }).widgets };
		assert.throws(() => checkedCatalog(catalog(...Array.from({ length: 10 }, (_, i) => ({ ...large, version: "1.0." + i })))), /192 KiB/);
		assert.equal(checkedCatalog(catalog(item, { ...item, version: "2.0.0" })).packages.length, 2);
	});
	it("serializes catalog edits independently and retires a withdrawn version before approval", async () => {
		const agent = place(), session = new StudioSession(), pack = source();
		const add = (edition: number, item: unknown) => studioRequest(agent, { action: "catalog_add", edition, revision: 0, catalog: catalog(item) });
		const kept = await add(0, pack);
		assert.equal(kept.revision, 0);
		assert.equal(kept.undo, 0);
		assert.equal(kept.catalog?.edition, 1);
		await assert.rejects(() => add(0, pack), stale);
		await assert.rejects(() => add(1, { ...pack, name: "Replaced" }), invalid);
		await assert.rejects(() => add(1, { ...pack, active: true }), invalid);
		assert.deepEqual((await add(1, pack)).catalog, kept.catalog);
		assert.deepEqual(session.exchange(agent, { action: "plugin_versions" }),
			{ catalog: [{ id: "planner", version: "1.0.0" }], history: [] });
		assert.throws(() => session.exchange(agent, { action: "plugin_versions", changes: {} }), invalid);
		const selection = { source: "catalog", id: "planner", version: "1.0.0" };
		assert.throws(() => session.request(agent, { action: "propose_version", changes: { ...selection, source: "web" } }), invalid);
		const proposal = session.request(agent, { action: "propose_version", changes: selection });
		assert.doesNotMatch(JSON.stringify(proposal), /Writing assistant|paragraph|Topic|Plan /);
		assert.throws(() => session.request(agent, { action: "propose_version", changes: selection }), /pending preview/);
		const result = session.exchange(agent, { action: "manage_plugin", changes: { id: pack.id, version: pack.version, operation: "install" } });
		const forgotten = await studioRequest(agent, { action: "catalog_forget", revision: 0, edition: 1, id: pack.id, version: pack.version });
		assert.deepEqual(forgotten.catalog, { edition: 2, packages: [] });
		await add(2, { ...pack, name: "Changed after the offer" });
		await assert.rejects(() => session.decide(agent, session.trial!.sequence, 0, "activate"), stale);
		assert.deepEqual(await result, { status: "superseded" });
		assert.equal((await read(agent)).revision, 0);
		assert.deepEqual((await read(agent)).design, blankDesign());
	});
	it("keeps local preferences out of manifests and applies a typed form atomically even while paused", async () => {
		const agent = place();
		const pack = { ...source(), widgets: make({ kind: "stack", children: [
			{ kind: "choice", label: "Tone", key: "tone", preference: "panel", items: ["Brief", "Long"] },
			{ kind: "check", label: "Show", key: "show", preference: "both", initial: true },
			{ kind: "slider", label: "Time", key: "duration", preference: "panel", min: 1, max: 30, initial: 5 },
			{ kind: "field", label: "Message", key: "memo" }, text("{{local.tone}} {{local.duration}}"),
		] }).widgets };
		const design = installPlugin(blankDesign(), pack);
		await save(agent, 0, design);
		const session = new StudioSession();
		const settings = (changes: unknown, revision = 1, scope = "plugin", id = pack.id) =>
			studioRequest(agent, { action: "configure", revision, scope, id, changes });
		const tone = { key: "brief.tone", before: null, value: "Long" };
		const show = { key: "brief.show", before: null, value: false };
		const duration = { key: "brief.duration", before: null, value: 17 };
		for (const bad of [[], [tone, tone], [tone, { ...duration, value: 31 }], [tone, { ...show, value: 0 }],
			[{ ...tone, key: "brief.memo" }], [{ ...tone, value: "Other" }], [{ ...tone, extra: true }], [null]])
			await assert.rejects(settings(bad), invalid);
		await assert.rejects(settings([tone], 1, "plugin", "missing"), invalid);
		await assert.rejects(settings([tone], 1, "widget", "brief"), invalid);
		await assert.rejects(settings([tone, { ...show, before: true }]), stale);
		assert.deepEqual((await read(agent)).values, {});
		const configured = await settings([tone, show, duration]);
		assert.deepEqual(configured.values, { "brief.tone": "Long", "brief.show": false, "brief.duration": 17 });
		assert.equal(configured.grants, undefined);
		assert.deepEqual(configured.design, design);
		assert.equal(configured.revision, 2);
		assert.equal(configured.undo, 1);
		await assert.rejects(settings([tone]), stale);
		await assert.rejects(settings([{ ...tone, value: "Brief" }], 2), stale);
		const outline = JSON.stringify(session.request(agent, { action: "inspect" }));
		assert.match(outline, /"preference":"panel"/);
		assert.doesNotMatch(outline, /Brief|Long|17/);
		await grant(agent, 2, true);
		await assert.rejects(change(agent, "brief.tone", "Long", "Brief", 3), invalid);
		await change(agent, "brief.show", false, true, 3);
		await assert.rejects(settings([{ ...show, before: false, value: null }], 3), stale);
		const reset = await settings([{ ...tone, before: "Long", value: null }, { ...show, before: true, value: null }], 3);
		assert.deepEqual(reset.values, { "brief.duration": 17 });
		assert.deepEqual(reset.grants, [pack.id]);
	});
	it("applies an AI preference request only after review and keeps the baseline, choices and edits private", async () => {
		const agent = place(), session = new StudioSession();
		const pack = { ...source(), widgets: make({ kind: "stack", children: [
			{ kind: "choice", label: "Tone", key: "tone", preference: "panel", items: ["Personal", "Office"] },
			{ kind: "check", label: "Flag", key: "show", preference: "both", initial: true },
			{ kind: "slider", label: "Length", key: "duration", preference: "panel", min: 1, max: 30, initial: 5 },
			{ kind: "field", label: "Never edit", key: "memo" },
		] }).widgets };
		const personal = compose(blankDesign(), { widgets: [{ id: "local", title: "Personal", slot: "chat",
			body: { kind: "check", key: "show", label: "Flag", preference: "panel" } }] });
		const design = installPlugin(personal, pack);
		await save(agent, 0, design);
		const ask = (settings: unknown) => session.exchange(agent, { action: "manage_plugin", changes: {
			operation: "configure", id: "planner", version: "1.0.0", settings,
		} });
		const tone = { key: "brief.tone", value: 2 }, show = { key: "brief.show", value: false };
		const duration = { key: "brief.duration", value: 23 };
		for (const bad of [false, null, [], {}, [tone, tone], [tone, { ...duration, value: 31 }],
			[{ ...tone, value: "Office" }], [{ ...tone, value: 0 }], [{ ...tone, value: 3 }], [{ ...tone, value: 1.5 }],
			[{ ...show, before: null }], [{ ...show, value: 0 }], [{ ...show, key: "local.show" }],
			[{ key: "brief.memo", value: null }], [{ key: "brief.memo", value: "write" }], Array(13).fill(show)])
			assert.throws(() => ask(bad), invalid);
		const check = JSON.stringify(session.request(agent, { action: "inspect" }));
		assert.match(check, /"choices":2/);
		assert.match(check, /"min":1,"max":30/);
		assert.doesNotMatch(check, /Personal|Office|Never edit/);
		const declined = ask([show]);
		await session.decide(agent, session.trial!.sequence, 1, "decline");
		assert.deepEqual(await declined, { status: "declined" });
		const queued = ask([tone, show, duration]);
		const offer = session.trial!;
		assert.deepEqual(offer.settings, [{ key: "brief.tone", value: "Office" }, show, duration]);
		assert.deepEqual((await read(agent)).values, {});
		await assert.rejects(session.decide(agent, offer.sequence, 1, "activate"), invalid);
		await assert.rejects(session.decide(agent, offer.sequence, 1, { settings: [show] }), invalid);
		const store = await session.decide(agent, offer.sequence, 1, "approve");
		assert.deepEqual(await queued, { status: "configured", id: "planner", version: "1.0.0", count: 3 });
		assert.deepEqual(store!.values, { "brief.tone": "Office", "brief.show": false, "brief.duration": 23 });
		assert.deepEqual(store!.design, design);
		assert.equal(store!.grants, undefined);
		assert.doesNotMatch(JSON.stringify(session.request(agent, { action: "inspect" })), /Office|23/);
		await assert.rejects(session.decide(agent, offer.sequence, 1, "approve"), stale);
		await grant(agent, 2, true);
		const reset = [{ key: "brief.tone", value: null }, { key: "brief.show", value: null }];
		const pending = ask(reset);
		assert.doesNotMatch(JSON.stringify(session.trial!.settings), /before|23|Office/);
		await change(agent, "brief.show", false, true, 3);
		await assert.rejects(session.decide(agent, session.trial!.sequence, 3, "approve"), stale);
		assert.deepEqual(await pending, { status: "superseded" });
		assert.deepEqual((await read(agent)).values, { "brief.tone": "Office", "brief.show": true, "brief.duration": 23 });
		const again = ask(reset);
		const result = await session.decide(agent, session.trial!.sequence, 3, "approve");
		assert.deepEqual(result!.values, { "brief.duration": 23 });
		assert.deepEqual(result!.grants, ["planner"]);
		assert.deepEqual(await again, { status: "configured", id: "planner", version: "1.0.0", count: 2 });
	});
	it("accepts only shared, finite preference controls and keeps panel-only values read-only", () => {
		const flag = { kind: "check", label: "Visible", key: "show", preference: "panel" };
		assert.throws(() => make({ ...flag, kind: "field" }));
		assert.throws(() => make({ ...flag, preference: true }));
		assert.throws(() => compose(make(flag), { widgets: [{ id: "brief", scope: "thread" }] }));
		for (const action of ["clear", "toggle"])
			assert.throws(() => make({ kind: "stack", children: [flag, { kind: "button", label: "Change", action, target: flag.key }] }));
		assert.throws(() => make({ kind: "stack", children: [{ ...flag, kind: "slider", min: 1, max: 4 },
			{ kind: "button", label: "Change", action: "step", value: 1, target: flag.key }] }));
		assert.doesNotThrow(() => make({ kind: "stack", children: [{ ...flag, preference: "both" },
			{ kind: "button", label: "Change", action: "toggle", target: flag.key }] }));
	});

	it("restores one older version with independent consent and leaves unrelated edits and live notes intact", async () => {
		const agent = place(), pack = source(), session = new StudioSession();
		const one = installPlugin(blankDesign(), pack);
		await save(agent, 0, one);
		await grant(agent, 1, true);
		await change(agent, "brief.memo", null, "Old private value", 2);
		const two = installPlugin(one, { ...pack, version: "1.10.0" });
		await save(agent, 2, two);
		await grant(agent, 3, true);
		const later = compose(two, { layout: { density: "compact" }, widgets: [{ id: "other", slot: "sidebar", title: "Keep it", body: text("Personal") }] });
		await save(agent, 4, later);
		await change(agent, "brief.memo", "Old private value", "Latest private value", 5);
		const { id, version } = pack;
		const versions = session.exchange(agent, { action: "plugin_versions" });
		assert.deepEqual(versions, { history: [{ id, version }], catalog: [] });
		await assert.rejects(() => studioRequest(agent, { action: "load_version", id, version, revision: 4 }), stale);
		const release = await studioRequest(agent, { action: "load_version", id, version, revision: 5 });
		assert.ok("release" in release);
		assert.doesNotMatch(JSON.stringify(release.release), /private value|Personal|grants/);
		assert.throws(() => session.request(agent, { action: "propose_plugin", changes: pack }), /newer version/);
		session.request(agent, { action: "propose_version", changes: { source: "history", id, version } });
		const pending = session.exchange(agent, { action: "manage_plugin", changes: { operation: "install", id, version } });
		const restored = await session.decide(agent, session.trial!.sequence, 5, "approve");
		assert.deepEqual(await pending, { status: "installed", id, version, active: false });
		assert.equal(restored?.design.plugins?.[0].version, "1.0.0");
		assert.equal(restored?.design.widgets.find(w => w.id === "other")!.title, "Keep it");
		assert.deepEqual(restored?.design.layout, later.layout);
		assert.equal(restored?.values["brief.memo"], "Latest private value");
		assert.deepEqual(restored?.grants, []);
		assert.deepEqual(restored?.versions, [{ id, version: "1.10.0" }]);
	});
	it("keeps widget switches local to a reviewed package and suspends child programs with the parent", async () => {
		const agent = place();
		const pack = { ...source(), widgets: [...source().widgets,
			{ id: "host", slot: "header", title: "Area", body: { kind: "outlet", label: "One", entries: [{ widget: "child" }] } },
			{ id: "child", slot: "sidebar", title: "Tool", body: { kind: "component", label: "Program", key: "code", script: "return {}" } },
			{ id: "extra", slot: "footer", title: "Optional", enabled: false, body: text("Details") },
		] };
		const installed = installPlugin(blankDesign(), pack);
		await save(agent, 0, installed);
		const flip = (revision: number, widget: string, enabled: unknown, id = "planner") =>
			studioRequest(agent, { action: "switch_widget", revision, id, widget, enabled });
		await assert.rejects(() => flip(1, "host", 1), invalid);
		await assert.rejects(() => flip(1, "host", true, "unknown"), invalid);
		await assert.rejects(() => flip(1, "absent", true), invalid);
		const pending = await flip(1, "extra", true);
		assert.deepEqual(pending.switches, { extra: true });
		assert.deepEqual(displayedDesign(installed, [], pending.switches).widgets, []);
		await grant(agent, 2, true);
		const value = { active: true, state: { count: 5 } };
		await change(agent, "child.code", null, value, 3);
		await assert.rejects(() => flip(2, "host", false), stale);
		const off = await flip(3, "host", false);
		assert.deepEqual(off.switches, { extra: true, host: false });
		assert.deepEqual(off.values["child.code"], { active: false, state: value.state });
		assert.deepEqual(off.grants, ["planner"]);
		assert.deepEqual(pluginBundle(off.design, "planner"), checkedPlugin(pack));
		await assert.rejects(() => change(agent, "child.code", off.values["child.code"], value, 4), invalid);
		await change(agent, "brief.memo", null, "Still working", 4);
		const moved = compose(installed, { widgets: [{ id: "host", slot: "floating" }] });
		assert.deepEqual((await save(agent, 4, moved)).switches, off.switches);
		const on = await flip(5, "host", true);
		assert.deepEqual(on.switches, { extra: true });
		assert.deepEqual(on.values["child.code"], off.values["child.code"]);
		const update = installPlugin(moved, { ...pack, version: "2.0.0" });
		const next = await save(agent, 6, update);
		assert.equal(next.switches, undefined);
		assert.deepEqual(next.grants, []);
		assert.equal(next.values["brief.memo"], "Still working");
	});
	it("requires an operator decision for each installation, verification and lifecycle change", async () => {
		const agent = place(), session = new StudioSession(), pack = source();
		const command = (operation: string, version = pack.version) => session.exchange(agent, {
			action: "manage_plugin", changes: { operation, version, id: pack.id },
		});
		const answer = (decision: unknown) => session.decide(agent, session.trial!.sequence, session.trial!.revision, decision);
		assert.throws(() => command("install"));
		assert.throws(() => command("enable"));
		session.request(agent, { action: "propose_plugin", changes: pack });
		assert.throws(() => command("install", "2.0.0"));
		assert.throws(() => session.exchange(agent, { action: "manage_plugin", changes: {
			operation: "install", id: pack.id, version: pack.version, approved: true,
		} }), invalid);
		const no = command("install");
		assert.equal((await read(agent)).revision, 0);
		assert.throws(() => command("install"), stale);
		assert.throws(() => session.answerTest(1, { status: "passed" }), stale);
		await assert.rejects(session.decide(agent, 1, 1, "activate"), stale);
		await assert.rejects(answer({ approve: true }), invalid);
		await answer("decline");
		assert.deepEqual(await no, { status: "declined" });
		await assert.rejects(session.decide(agent, 1, 0, "activate"), stale);
		assert.ok(session.proposal);
		const yes = command("install");
		const installed = await answer("activate");
		assert.equal(installed?.revision, 1);
		assert.deepEqual(installed?.grants, ["planner"]);
		assert.equal(session.proposal, undefined);
		assert.deepEqual(await yes, { status: "installed", id: "planner", version: "1.0.0", active: true });
		await change(agent, "brief.memo", null, "private note");
		const verify = command("verify");
		const counts = { mounted: 1, visible: 1, composer: true, ready: 0, failed: 0 };
		for (const bad of [{ text: "private" }, { mounted: 2 }, { mounted: 0 }, { visible: -1 }, { visible: 2 }, { composer: "draft" }, { ready: 1 }, { failed: -1 }, { ready: "0" }])
			await assert.rejects(answer({ ...counts, ...bad }), invalid);
		await answer(counts);
		assert.deepEqual(await verify, { status: "verified", id: "planner", version: "1.0.0", active: true, ...counts });
		assert.equal((await read(agent)).revision, 1);
		for (const [operation, status] of [["pause", "paused"], ["enable", "enabled"], ["remove", "removed"]] as const) {
			const result = command(operation);
			await assert.rejects(answer("activate"), invalid);
			await answer("approve");
			assert.deepEqual(await result, { status, id: "planner", version: "1.0.0", active: operation === "enable" });
		}
		assert.deepEqual((await read(agent)).design.widgets, []);
		const restored = await studioRequest(agent, { action: "undo", revision: 4 });
		assert.equal(restored.values["brief.memo"], "private note");
		assert.deepEqual(restored.grants, []);
	});
	it("never installs unrelated edits, a superseded proposal or a stale revision from a Creator card", async () => {
		const pack = source(), agent = place(), session = new StudioSession();
		const ask = () => session.exchange(agent, { action: "manage_plugin", changes: {
			operation: "install", version: pack.version, id: pack.id,
		} });
		const propose = () => session.request(agent, { action: "propose_plugin", changes: pack });
		session.request(agent, { action: "propose", changes: { layout: { radius: 5 } } });
		propose();
		assert.throws(ask, /isolated plugin/);
		session.discard(session.proposal!.sequence);
		propose();
		const changed = ask();
		propose();
		await assert.rejects(session.decide(agent, 1, 0, "activate"), stale);
		assert.deepEqual(await changed, { status: "superseded" });
		assert.equal((await read(agent)).revision, 0);
		const intervened = ask();
		await save(agent, 0, compose(blankDesign(), { layout: { radius: 7 } }));
		await assert.rejects(session.decide(agent, 2, 0, "activate"), stale);
		assert.deepEqual(await intervened, { status: "superseded" });
		assert.equal((await read(agent)).design.layout.radius, 7);
		assert.equal((await read(agent)).design.plugins, undefined);
	});
	it("expires a Creator test without running any code or retaining the manifest", async context => {
		const agent = place(), session = new StudioSession();
		const item = { ...source(), widgets: make({ kind: "component", key: "code", label: "Test", script: "return 1" }).widgets };
		context.mock.timers.enable({ apis: ["setTimeout"] });
		const result = session.exchange(agent, { action: "test_plugin", changes: item });
		context.mock.timers.tick(89_999);
		assert.ok(session.trial);
		context.mock.timers.tick(1);
		assert.deepEqual(await result, { status: "expired" });
		assert.equal(session.trial, undefined);
		assert.throws(() => session.answerTest(1, { status: "passed" }), stale);
	});
	it("keeps local grants out of proposals and files for sharing, revokes on update, and does not undo revocation", async () => {
		const agent = place(), session = new StudioSession(), item = source();
		const proposal = (changes: unknown) => session.exchange(agent, { action: "propose_plugin", changes });
		const outline = JSON.stringify(proposal(item));
		assert.ok(outline.includes("planner") && outline.includes("1.0.0"));
		assert.doesNotMatch(outline, /assistant|paragraph|Topic|Plan |subject\}\}|grants/);
		assert.throws(() => session.exchange(agent, { action: "grant", id: item.id, allow: true }));
		assert.throws(() => proposal({ ...item, format: "other" }));
		assert.equal((await read(agent)).revision, 0);
		proposal({ ...item, name: "Revised" });
		const saved = await save(agent, 0, session.proposal!.design);
		assert.equal(saved.grants, undefined);
		await assert.rejects(grant(agent, 0, true), stale);
		await assert.rejects(studioRequest(agent, { action: "grant", revision: 1, allow: true, id: "absent" }), invalid);
		assert.deepEqual((await grant(agent, 1, true)).grants, ["planner"]);
		await change(agent, "brief.subject", null, "Private value", 2);
		assert.doesNotMatch(JSON.stringify(pluginBundle((await read(agent)).design, item.id)), /Private value|grants/);
		assert.throws(() => proposal(item));
		proposal({ ...item, version: "1.1.0" });
		const updated = await save(agent, 2, session.proposal!.design);
		assert.deepEqual(updated.grants, []);
		assert.equal(updated.values["brief.subject"], "Private value");
		assert.deepEqual((await studioRequest(agent, { action: "undo", revision: 3 })).grants, []);
		assert.deepEqual((await grant(agent, 4, true)).grants, ["planner"]);
		assert.deepEqual((await grant(agent, 5, false)).grants, []);
		assert.deepEqual((await studioRequest(agent, { action: "redo", revision: 6 })).grants, []);
	});
	it("routes conditional plugin composers separately from activation and keeps the priority local", async () => {
		const agent = place(), session = new StudioSession();
		const other = { ...source(), id: "reader", name: "Reader", widgets: [], composer: { rows: [["editor", "send"]] } };
		const layout = compose(blankDesign(), { composer: { rows: [["editor", "model"]] } });
		const design = installPlugin(installPlugin(layout, source()), other);
		await save(agent, 0, design);
		const apply = (revision: number, id: string, mode: unknown, allow = true) =>
			studioRequest(agent, { action: "grant", id, mode, revision, allow });
		for (const mode of [null, true, [], {}, "widget", "active", ""]) await assert.rejects(apply(1, "planner", mode), invalid);
		await assert.rejects(apply(1, "reader", "widgets"), invalid);
		await assert.rejects(apply(1, "planner", "empty", false), invalid);
		await apply(1, "reader", "default");
		const installed = await apply(2, "planner", "empty");
		assert.deepEqual(installed.grants, ["reader", "planner"]);
		assert.deepEqual(installed.composerModes, { planner: "empty" });
		const shown = (state: typeof installed) => displayedDesign(state.design, state.grants!, state.switches, state.composerModes);
		assert.deepEqual(shown(installed).composer, other.composer);
		assert.deepEqual(shown(installed).widgets, design.widgets);
		assert.deepEqual((await read(agent)).composerModes, installed.composerModes);
		assert.doesNotMatch(JSON.stringify(pluginBundle(installed.design, "planner")), /composerModes|empty/);
		assert.doesNotMatch(JSON.stringify(session.request(agent, { action: "inspect" })), /composerModes|grants/);
		const next = await apply(3, "reader", "running");
		assert.deepEqual(shown(next).composer, layout.composer);
		const order = (state: typeof installed) => composerChain(state.design, state.grants!, state.composerModes).map(p => p.id);
		assert.deepEqual(order(next), ["reader", "planner"]);
		await assert.rejects(apply(3, "planner", "empty"), stale);
		const reordered = await apply(4, "planner", "empty");
		assert.deepEqual(order(reordered), ["planner", "reader"]);
		const only = await apply(5, "planner", "widgets");
		assert.deepEqual(order(only), ["reader"]);
		assert.deepEqual(shown(only).widgets, design.widgets);
		await grant(agent, 6, false);
		assert.deepEqual((await read(agent)).composerModes, { reader: "running" });
		const updated = await save(agent, 7, installPlugin(design, { ...other, version: "2.0.0" }));
		assert.equal(updated.composerModes, undefined);
		assert.deepEqual(updated.grants, []);
		assert.equal((await studioRequest(agent, { action: "undo", revision: 8 })).composerModes, undefined);
	});
	it("ties a requested composer condition to its approval and never silently broadens it", async () => {
		const agent = place(), session = new StudioSession(), pack = source();
		const propose = () => session.request(agent, { action: "propose_plugin", changes: pack });
		const ask = (operation: string, mode?: unknown) => session.exchange(agent, {
			action: "manage_plugin", changes: { operation, id: pack.id, version: pack.version, ...(mode !== undefined ? { mode } : {}) },
		});
		const decide = (answer: string) => session.decide(agent, session.trial!.sequence, session.trial!.revision, answer);
		propose();
		assert.throws(() => ask("install", "any"));
		const installing = ask("install", "questions");
		assert.equal(session.trial?.mode, "questions");
		const state = await decide("activate");
		assert.deepEqual(state?.composerModes, { planner: "questions" });
		assert.deepEqual(await installing, { status: "installed", id: pack.id, version: pack.version, mode: "questions", active: true });
		for (const action of ["remove", "pause", "verify"]) assert.throws(() => ask(action, "running"));
		const denial = ask("enable", "default");
		await decide("decline");
		assert.deepEqual(await denial, { status: "declined" });
		const existing = ask("enable");
		await decide("approve");
		assert.deepEqual(await existing, { status: "enabled", id: pack.id, version: pack.version, active: true });
		assert.deepEqual((await read(agent)).composerModes, { planner: "questions" });
		const changed = ask("enable", "widgets");
		await decide("approve");
		assert.deepEqual(await changed, { status: "enabled", id: pack.id, version: pack.version, active: true, mode: "widgets" });
		assert.deepEqual((await read(agent)).composerModes, { planner: "widgets" });
		const raw = JSON.parse(readFileSync(file(agent), "utf8"));
		for (const composerModes of [{ other: "empty" }, { planner: "unknown" }, [], null]) {
			writeFileSync(file(agent), JSON.stringify({ ...raw, composerModes }));
			await assert.rejects(read(agent));
		}
	});
	it("activates only one default plugin composer, pauses its programs and rejects edits while paused", async () => {
		const agent = place();
		const item = { ...source(), widgets: make({ kind: "component", key: "code", label: "Example", script: "return 1" }).widgets };
		const other = { ...source(), id: "other", widgets: [], composer: { rows: [["editor", "send"]] } };
		await save(agent, 0, installPlugin(installPlugin(blankDesign(), item), other));
		const memory = { active: true, state: { n: 4 } };
		await assert.rejects(change(agent, "brief.code", null, memory), invalid);
		await grant(agent, 1, true);
		await change(agent, "brief.code", null, memory, 2);
		const switched = await studioRequest(agent, { action: "grant", id: "other", revision: 2, allow: true });
		assert.deepEqual(switched.grants, ["other"]);
		assert.deepEqual(switched.values["brief.code"], { ...memory, active: false });
		assert.deepEqual((await grant(agent, 3, true)).grants, ["planner"]);
		assert.deepEqual((await read(agent)).values["brief.code"], { ...memory, active: false });
	});
	it("drops a plugin field on a semantic change and never inherits a differently owned note", async () => {
		const agent = place();
		const installed = installPlugin(blankDesign(), source());
		await save(agent, 0, installed);
		await grant(agent, 1, true);
		await change(agent, "brief.subject", null, "Private value", 2);
		const edited = compose(installed, { edit: [{ id: "brief", path: [0], set: { label: "Another field" } }] });
		const next = await save(agent, 2, edited);
		assert.deepEqual(next.values, {});
		assert.deepEqual(next.grants, []);
		await studioRequest(agent, { action: "undo", revision: 3 });
		assert.deepEqual((await save(agent, 4, design())).values, {});
	});
	it("lists local inputs checked without a template and the targets of buttons inside hidden branches", () => {
		const widget = make({ kind: "stack", children: [
			{ kind: "check", label: "Visible", key: "show" },
			{ kind: "note", label: "Draft", key: "memo" },
			{ kind: "counter", label: "Count", key: "count" },
			{ kind: "check", label: "Ready", key: "ready" },
			{ kind: "row", when: { key: "show", equals: true }, children: [
				{ kind: "button", action: "clear", label: "Reset", target: "memo" },
				{ kind: "button", action: "step", label: "Advance", target: "count", value: 1 },
				{ kind: "button", action: "toggle", label: "Toggle", target: "ready" },
				{ kind: "button", action: "native", label: "Pick", target: "level", when: { key: "{{words}}", atLeast: 2 } },
			] },
		] });
		const access = pluginAccess(checkedPlugin({ ...source(), widgets: widget.widgets }));
		assert.deepEqual(access.local, ["show", "memo", "count", "ready"]);
		assert.deepEqual(access.actions, ["level"]);
		assert.deepEqual(access.reads, ["words"]);
		assert.deepEqual(access.controls, ["clear", "step", "toggle"]);
	});
	it("checks and discloses each Boolean context read by an outlet, block or component", () => {
		const context = compose(design(), { widgets: [{ id: "host", slot: "workshop", title: "Host", body: {
			kind: "stack", children: [
				{ kind: "outlet", label: "Draft", entries: [{ widget: "brief", when: { key: "{{empty}}", differs: true } }] },
				{ kind: "text", text: "Writing", when: { key: "{{running}}", equals: true } },
				{ kind: "component", key: "crop", label: "Compact", inputs: ["narrow"], script: "return h('text',null,String(data.narrow))" },
			],
		} }] });
		const { composer, ...base } = source();
		assert.deepEqual(pluginAccess(checkedPlugin({ ...base, widgets: context.widgets })).reads.sort(), ["empty", "narrow", "running"]);
		for (const key of ["{{narrow}}", "{{empty}}", "{{running}}"]) for (const bad of [{ below: 1 }, { atLeast: 1 }, { differs: "no" }, { equals: 0 }])
			assert.throws(() => make({ ...text("Here"), when: { key, ...bad } }), /Boolean/);
	});
	it("resolves named extension slots without mutating manifests or transferring data or grants", () => {
		const { composer, ...base } = source();
		const room = { ...base, id: "room", widgets: [
			{ id: "host", slot: "floating", title: "Tools", body: { kind: "outlet", label: "More", port: "extra", first: true, entries: [{ widget: "help" }] } },
			{ id: "help", slot: "sidebar", title: "Help", body: text("Help") },
		] };
		const mount = { plugin: "room", port: "extra" };
		const visitor = { ...base, widgets: [{ ...base.widgets[0], mount, publish: ["subject"] }] };
		const guest = installPlugin(blankDesign(), visitor);
		const joined = installPlugin(guest, room);
		const grants = ["planner", "room"];
		const entries = (d: Design, active = grants, switches?: Record<string, boolean>) =>
			displayedDesign(d, active, switches).widgets.find(w => w.id === "host")?.body.entries?.map(e => e.widget);
		assert.deepEqual(pluginAccess(checkedPlugin(room)).incoming, ["extra"]);
		assert.deepEqual(pluginAccess(checkedPlugin(visitor)).outgoing, [{ widget: "brief", ...mount }]);
		assert.deepEqual(entries(joined), ["brief", "help"]);
		assert.deepEqual(entries(joined, ["room"]), ["help"]);
		assert.deepEqual(entries(joined, grants, { brief: false }), ["help"]);
		assert.deepEqual(entries(joined, grants, { host: false }), ["help"]);
		assert.deepEqual(displayedDesign(joined, ["planner"]).widgets, guest.widgets);
		assert.deepEqual(removePlugin(joined, "room"), guest);
		assert.deepEqual(pluginBundle(joined, "room"), checkedPlugin(room));
		assert.deepEqual(pluginBundle(joined, "planner"), checkedPlugin(visitor));
		const detach = compose(joined, { widgets: [{ id: "brief", mount: null }] });
		assert.deepEqual(entries(detach), ["help"]);
		assert.equal(detach.widgets[0].mount, undefined);
		assert.throws(() => compose(joined, { widgets: [{ id: "help", links: [{ key: "note", from: "brief", field: "subject" }] }] }), /different package/);
		assert.throws(() => checkedPlugin({ ...visitor, composer }), /top-level/);
		const personal = { id: "local", title: "Personal", slot: "header", order: -1, mount, body: text("Local") };
		const group = compose(joined, { widgets: [personal] });
		assert.deepEqual(entries(group), ["local", "brief", "help"]);
		assert.deepEqual(entries(group, ["room"]), ["local", "help"]);
		for (const bad of [false, "room", {}, { ...mount, plugin: "a.b" }, { ...mount, port: "?" }, { ...mount, extra: true }])
			assert.throws(() => compose(joined, { widgets: [{ ...personal, mount: bad }] }));
		for (const slot of ["view", "page"]) assert.throws(() => compose(joined, { widgets: [{ ...personal, slot }] }), /top-level/);
		assert.throws(() => compose(joined, { widgets: [{ id: "help", mount }] }), /top-level/);
		assert.throws(() => compose(joined, { widgets: [{ id: "host", mount }] }), /same plugin/);
		assert.throws(() => compose(joined, { widgets: [{ id: "help", body: { ...room.widgets[0].body, entries: [] } }] }), /unique within/);
		const cycle = compose(joined, { widgets: [{ id: "brief", publish: [], body: { kind: "outlet", label: "Back", port: "back", entries: [] } }] });
		assert.throws(() => compose(cycle, { widgets: [{ id: "host", mount: { plugin: "planner", port: "back" } }] }), /cycle/);
		assert.throws(() => compose(joined, { widgets: Array.from({ length: 11 }, (_, i) => ({ ...personal, id: "note" + i })) }), /max 12 entries/);
	});
	const outlet = (id: string) => ({ kind: "outlet", label: "Body", entries: [{ widget: id }] });
	it("rejects cyclic, repeated and foreign outlets and rewrites nested placements on paste", () => {
		const pair = compose(design(), { widgets: [{ id: "host", title: "Host", slot: "floating", body: outlet("brief") }] });
		const embed = (body: object) => compose(pair, { widgets: [{ id: "host", body }] });
		const { format, composer, ...info } = source();
		const pkg = checkedPlugin({ ...source(), composer: { rows: [["editor"]] }, widgets: pair.widgets });
		assert.deepEqual(pluginAccess(pkg).placements, [{ child: "brief", host: "host" }]);
		assert.throws(() => checkedDesign({ ...pair, plugins: [{ ...info, widgets: ["host"] }] }), /same package/);
		assert.throws(() => compose(pair, { composer }), /composer control/);
		assert.throws(() => compose(pair, { widgets: [{ id: "brief", slot: "page" }] }), /navigation page/);
		assert.throws(() => compose(pair, { widgets: [{ id: "brief", body: outlet("host") }] }), /cycle/);
		assert.throws(() => embed({ kind: "row", children: [outlet("brief"), outlet("brief")] }), /already placed/);
		for (const change of [{ entries: null }, { label: "" }, { first: "true" }, { key: "key" },
			{ entries: [{ widget: "brief", value: "private" }] }, { entries: [{ widget: "brief", when: { key: "missing", equals: 1 } }] },
			{ entries: [{ widget: "brief", when: { key: "{{words}}", below: 1, equals: 0 } }] },
			{ entries: Array(13).fill({ widget: "brief" }) }]) assert.throws(() => embed({ ...outlet("brief"), ...change }));
		assert.throws(() => embed(outlet("absent")));
		assert.throws(() => checkedComponentResult(JSON.stringify({ state: {}, view: outlet("brief") })));
		const nested = compose(pair, { widgets: [
			{ id: "middle", title: "Middle", slot: "sidebar", body: outlet("host") },
			{ id: "outer", title: "Outer", slot: "view", body: outlet("middle") },
		] });
		assert.throws(() => compose(nested, { widgets: [
			{ id: "outer", slot: "composer" }, { id: "fifth", title: "Deeper", slot: "chat", body: outlet("outer") },
		] }), /four nested/);
		const pasted = appendWidgets(nested, widgetBundle(nested, "outer"));
		assert.deepEqual(pasted.widgets.slice(4).map(w => w.id), ["outer-2", "middle-2", "host-2", "brief-2"]);
		assert.deepEqual(pasted.widgets.slice(4, 7).map(w => w.body.entries![0].widget), ["middle-2", "host-2", "brief-2"]);
	});
	const link = { from: "brief", field: "subject", key: "topic" };
	const linked = () => compose(design(), { widgets: [
		{ id: "brief", publish: ["subject"] },
		{ id: "action", slot: "actions", title: "Tools", links: [link], body: { kind: "stack", children: [
			{ kind: "button", label: "Draft", action: "insert", text: "On {{local.topic}}" },
			{ kind: "component", key: "logic", script: "return {}", label: "Suggestions", inputs: ["local.topic"] },
		] } },
	] });
	it("only links published direct fields within the same owner and input scope", () => {
		const design = linked();
		const modify = (id: string, patch: unknown) => compose(design, { widgets: [{ id, ...patch as object }] });
		for (const publish of [null, [], ["subject", "subject"], ["memo"], ["missing"], ["subject", 1], "subject"])
			assert.throws(() => modify("brief", { publish }));
		for (const entry of [{ from: "action" }, { from: "unknown" }, { field: "memo" }, { key: "constructor" },
			{ key: "logic" }, { write: true }, { field: 1 }])
			assert.throws(() => modify("action", { links: [{ ...link, ...entry }] }));
		for (const patch of [{ publish: ["topic"] }, { publish: ["logic"] }, { scope: "thread" }, { links: [link, link] },
			{ links: [link, ...Array.from({ length: 12 }, (_, i) => ({ ...link, key: "n" + i }))] },
			{ computed: [{ key: "topic", op: "sum", args: [1] }] },
			{ computed: [{ key: "size", op: "total", args: ["{{local.topic}}"] }] }])
			assert.throws(() => modify("action", patch));
		for (const action of ["clear", "step", "toggle"])
			assert.throws(() => modify("action", { body: { kind: "button", label: "Alter", action, target: "topic", ...(action === "step" ? { value: 1 } : {}) } }));
		const { format, ...info } = source();
		assert.throws(() => checkedDesign({ ...design, plugins: [{ ...info, widgets: ["brief"] }] }), /different package/);
		assert.deepEqual(pluginAccess(checkedPlugin({ ...source(), widgets: design.widgets })).links, [{ ...link, to: "action" }]);
		const both = compose(design, { widgets: [{ id: "action", scope: "thread" }, { id: "brief", scope: "thread" }] });
		assert.equal(both.widgets[0].scope, "thread");
	});
	it("only dispatches explicit button adjustments to a published control with a matching gesture", () => {
		const board = { id: "board", title: "Board", slot: "sidebar", publish: ["flag"], adjustable: ["flag"],
			body: { kind: "check", label: "Ready", key: "flag" } };
		const wire = { from: "board", field: "flag", key: "ready", adjust: true };
		const button = { label: "Advance", kind: "button", action: "toggle", target: "ready" };
		const tools = { id: "tools", title: "Actions", slot: "actions", links: [wire], body: button };
		const design = compose(blankDesign(), { widgets: [tools, board] });
		const change = (patch: object, next: object = {}) => compose(design, {
			widgets: [{ id: "tools", ...patch }, { id: "board", ...next }],
		});
		const { composer, ...manifest } = source();
		const installed = checkedPlugin({ ...manifest, widgets: design.widgets });
		assert.deepEqual(pluginAccess(installed).links, [{ ...wire, to: "tools" }]);
		for (const adjust of [false, null, 1, "true", undefined])
			assert.throws(() => change({ links: [{ ...wire, adjust }] }));
		assert.throws(() => change({ links: [{ from: "board", field: "flag", key: "ready" }] }));
		for (const adjustable of [null, [], ["none"], ["flag", "flag"], 1, [1]]) assert.throws(() => change({}, { adjustable }));
		for (const patch of [{ publish: null }, { scope: "thread" }, { body: { ...board.body, preference: "both" } },
			{ body: { ...board.body, kind: "field" } }, { body: { ...board.body, kind: "counter" } }])
			assert.throws(() => change({}, patch));
		assert.throws(() => change({ body: { ...button, action: "clear" } }));
		const step = { ...button, action: "step", value: -7 };
		assert.throws(() => change({ body: step }));
		const counter = change({ body: step }, { body: { ...board.body, kind: "counter" } });
		const pasted = appendWidgets(counter, widgetBundle(counter, "tools"));
		assert.equal(pasted.widgets[2].links?.[0].from, "board-2");
		assert.equal(pasted.widgets[2].links?.[0].adjust, true);
		assert.deepEqual(pasted.widgets[3].adjustable, ["flag"]);
		const unlinked = change({ links: null, body: { kind: "button", label: "Focus", action: "focus" } },
			{ adjustable: null, publish: null });
		assert.equal(unlinked.widgets[1].adjustable, undefined);
	});
	it("relocates portable linked controls and binds component approval to the actual field", async () => {
		const base = linked();
		const bundle = widgetBundle(base, "action");
		assert.deepEqual(bundle.widgets.map(w => w.id), ["action", "brief"]);
		const pasted = appendWidgets(base, bundle);
		assert.deepEqual(pasted.widgets[2].links, [{ ...link, from: "brief-2" }]);
		assert.deepEqual(base.widgets[1].links, [link]);
		const agent = place(), session = new StudioSession();
		await save(agent, 0, pasted);
		const approved = { active: true, state: {} };
		await change(agent, "action.logic", null, approved);
		await change(agent, "brief.subject", null, "Private topic");
		await assert.rejects(() => change(agent, "action.topic", null, "Overwrite"), invalid);
		const outline = JSON.stringify(session.request(agent, { action: "inspect" }));
		assert.match(outline, /"publish":\["subject"\]/);
		assert.match(outline, /"from":"brief"/);
		assert.doesNotMatch(outline, /Private topic|Suggestions|Plan /);
		const moved = compose(pasted, { widgets: [{ id: "brief", slot: "floating" }] });
		assert.deepEqual((await save(agent, 1, moved)).values["action.logic"], approved);
		const redirected = compose(moved, { widgets: [{ id: "action", links: [{ ...link, from: "brief-2" }] }] });
		assert.deepEqual((await save(agent, 2, redirected)).values, { "brief.subject": "Private topic" });
		await change(agent, "action.logic", null, approved, 3);
		const renamed = compose(redirected, { edit: [{ id: "brief-2", path: [0], set: { label: "Edited" } }] });
		assert.deepEqual((await save(agent, 3, renamed)).values, { "brief.subject": "Private topic" });
	});
	it("derives permissions including hidden controls and admits only the requested native gestures", async () => {
		const widget = make({ kind: "component", key: "code", label: "Usage", script: "return 1", inputs: ["words","selection"], actions: ["model"] });
		const permissions = pluginAccess(checkedPlugin({ ...source(), widgets: widget.widgets }));
		assert.deepEqual(permissions, { reads: ["words"], actions: ["model"], parts: ["editor", "create", "model", "send", "abort"], controls: [], scripts: 1, selection: true, drafting: true, local: [], composer: true });
		const view = (target: string) => JSON.stringify({ view: { kind: "button", action: "native", target, label: "Choice" }, state: {} });
		assert.throws(() => checkedComponentResult(view("model")));
		assert.throws(() => checkedComponentResult(view("send"), false, ["send"]));
		assert.equal(checkedComponentResult(view("model"), false, ["model"]).view.target, "model");
		const agent = place();
		await save(agent, 0, widget);
		await change(agent, "brief.code", null, { active: true, state: {} });
		const changed = compose(widget, { edit: [{ id: "brief", path: [], set: { actions: ["level"] } }] });
		assert.deepEqual((await save(agent, 1, changed)).values, {});
	});
});

describe("opt-in JavaScript components", () => {
	const code = "return h('stat',{ label:'Total' }, data.words ?? 0);";
	const block = { kind: "component", label: "Goals", key: "logic", script: code, inputs: ["words"] };
	const view = { kind: "stack", children: [
		{ kind: "text", text: "{{local.private}}" },
		{ kind: "button", label: "Count", action: "event", target: "up" },
		{ kind: "button", label: "Draft", action: "insert", text: "Ready?" },
	] };
	const output = (body: unknown, state: unknown = {}) => checkedComponentResult(JSON.stringify({ state, view: body }));

	it("requires an explicit list of known inputs and keeps the component out of all bindings", () => {
		const withControl = (items: unknown[]) => make({ kind: "row", children: [block, ...items] });
		const field = { kind: "field", key: "topic", label: "Topic" };
		assert.doesNotThrow(() => make({ kind: "stack", children: [{ ...block, inputs: ["local.topic", "time"] }, field] }));
		for (const change of [
			{ inputs: ["draft"] }, { inputs: ["words", "words"] }, { inputs: ["local.secret"] }, { inputs: ["local.logic"] },
			{ inputs: Array(13).fill("a") }, { inputs: "words" }, { active: true }, { state: {} },
			{ script: "" }, { script: "  " }, { script: "foo\u200b" }, { script: "x".repeat(12001) },
		]) assert.throws(() => make({ ...block, ...change }));
		assert.throws(() => make({ kind: "grid", columns: 2, children: Array.from({ length: 7 }, (_, i) => ({ ...block, key: "k" + i })) }));
		for (const other of [text("{{local.logic}}"), { ...field, key: "logic" }, { kind: "button", label: "Clear", action: "clear", target: "logic" }])
			assert.throws(() => withControl([other]));
		assert.throws(() => compose(make(block), { widgets: [{ id: "brief", computed: [{ key: "logic", args: [1], op: "sum" }] }] }));
		assert.throws(() => make(view)); // the event dispatch is scoped to the guest
	});

	it("never persists per-conversation inputs and keeps shared notes in their own history", async () => {
		const agent = place();
		const previous = design();
		await save(agent, 0, previous);
		await change(agent, "brief.memo", null, "Old note");
		const scoped = compose(previous, { widgets: [{ id: "brief", scope: "thread" }] });
		assert.deepEqual(compose(scoped, { widgets: [{ id: "brief", scope: null }] }), previous);
		assert.throws(() => compose(previous, { widgets: [{ id: "brief", scope: "workspace" }] }));
		const state = await save(agent, 1, scoped);
		assert.deepEqual(state.values, {});
		await assert.rejects(() => change(agent, "brief.memo", null, "Do not store", 2), invalid);
		const session = new StudioSession();
		const outline = session.request(agent, { action: "inspect" });
		assert.equal(outline.widgets[0].scope, "thread");
		assert.ok(!JSON.stringify(outline).includes("Old note"));
		await studioRequest(agent, { action: "undo", revision: 2 });
		assert.equal((await read(agent)).values["brief.memo"], "Old note");
	});

	it("reserves local shortcuts for declared insert buttons only", () => {
		const snippet = { kind: "button", label: "Draft", action: "insert", text: "Ready?", shortcut: "go_123-a" };
		assert.doesNotThrow(() => make(snippet));
		assert.throws(() => output(snippet));
		assert.throws(() => make({ kind: "button", label: "View", action: "focus", shortcut: "focus" }));
		for (const shortcut of [5, "", "1", "//one", "Upper", "a b", "a".repeat(25), "tést", "a/b", "one\ntwo"])
			assert.throws(() => make({ ...snippet, shortcut }));
	});

	it("bounds and validates all output, with literal strings and no ambient actions", () => {
		const state = { scores: [1, 2, null], card: { title: "Test", done: true } };
		assert.deepEqual(output(view, state), { view, state });
		assert.doesNotThrow(() => output({ kind: "drawing", label: "Shapes", height: 100, marks: [{ shape: "circle", points: [1, 2, 3], ink: "#234abc" }] }));
		for (const item of [
			block, { kind: "field", key: "foo", label: "First" }, { kind: "list", source: "tasks" },
			{ ...text("View"), when: { key: "{{words}}", atLeast: 1 } }, { ...text("Test"), html: "" },
			{ kind: "button", action: "settings", target: "harness", label: "Settings" },
			{ kind: "button", action: "event", target: "bad name", label: "Run" },
			{ kind: "button", action: "insert", text: "/run", label: "Command" },
			{ kind: "drawing", label: "x", height: 90, marks: [{ shape: "circle", points: [1, 2, "{{words}}"], ink: "#123456" }] },
			{ kind: "stack", children: Array(21).fill(view) },
		]) assert.throws(() => output(item));
		for (const bad of [false, null, [], { constructor: true }, { x: Array(400).fill(1) },
			{ data: [[[[[0]]]]] }, { text: "a".repeat(2001) }, { a: "漢".repeat(1500) }, { n: "\u202e" }])
			assert.throws(() => output(view, bad));
		assert.throws(() => checkedComponentResult(JSON.stringify({ state, view, active: true })));
		const valid = JSON.stringify({ state, view }).padEnd(24576);
		assert.deepEqual(checkedComponentResult(valid), { state, view });
		assert.throws(() => checkedComponentResult(valid + " "));
	});

	it("checks controls local to a single component and excludes free-form and ambient inputs", () => {
		const choice = { kind: "choice", key: "size", label: "Size", items: ["S", "L"], initial: "S" };
		const slider = { kind: "slider", key: "scale", label: "Scale", min: 1, max: 10, initial: 4 };
		const form = { kind: "grid", columns: 2, children: [choice, slider, { kind: "counter", key: "total", label: "Total" },
			{ kind: "check", key: "ok", label: "Use", initial: true }] };
		assert.deepEqual(output(form).view, form);
		for (const bad of [{ ...choice, initial: "M" }, { ...slider, initial: 11 }, { ...slider, key: "constructor" },
			{ ...choice, action: "insert" }, { ...slider, inputs: ["words"] }, { ...form, children: [slider, slider] },
			{ kind: "note", key: "text", label: "Note" }, { kind: "checklist", key: "items", label: "List" },
			{ kind: "timer", key: "time", label: "Clock", minutes: 1 }]) assert.throws(() => output(bad));
	});

	it("bounds a selection replacement independently of display blocks", () => {
		const result = (view: unknown) => checkedReplacement(JSON.stringify({ view }));
		assert.equal(result("• alpha\n• beta"), "• alpha\n• beta");
		for (const bad of [false, null, {}, "", "  ", "x".repeat(8193), "foo\u202e", "\u0000"]) assert.throws(() => result(bad));
		assert.throws(() => checkedReplacement(JSON.stringify({ view: "ok", state: { copy: true } })));
		const valid = JSON.stringify({ view: "ok" }).padEnd(24576);
		assert.equal(checkedReplacement(valid), "ok");
		assert.throws(() => checkedReplacement(valid + " "));
	});

	it("renews consent when a granted local key changes meaning, but not after restyling it", async () => {
		const agent = place();
		const original = make({ kind: "stack", children: [
			{ kind: "field", key: "subject", label: "Topic" }, { ...block, inputs: ["local.subject"] },
		] });
		const tweaked = (fields: object) => compose(original, { edit: [{ id: "brief", path: [0], set: fields }] });
		const approved = { active: true, state: { selection: 2 } };
		await save(agent, 0, original);
		await change(agent, "brief.logic", null, approved);
		await change(agent, "brief.subject", null, "Private");
		const restyled = await save(agent, 1, tweaked({ look: { surface: "quiet" } }));
		assert.deepEqual(restyled.values["brief.logic"], approved);
		const renamed = await save(agent, 2, tweaked({ label: "Contact" }));
		assert.deepEqual(renamed.values, { "brief.subject": "Private" });
		await studioRequest(agent, { action: "undo", revision: 3 });
		assert.deepEqual((await read(agent)).values["brief.logic"], approved);
		const changed = await save(agent, 4, tweaked({ kind: "note" }));
		assert.equal(changed.values["brief.logic"], undefined);
	});

	it("stores activation and memory privately for exactly the chosen code and inputs", async () => {
		const agent = place(), session = new StudioSession(), base = make(block);
		const active = { active: true, state: { total: 145, value: "private" } };
		await save(agent, 0, base);
		assert.deepEqual((await read(agent)).values, {});
		for (const item of [{ ...active, script: code }, { active: 1, state: {} }, { active: true }, { active: false, state: [] }])
			await assert.rejects(() => change(agent, "brief.logic", null, item), invalid);
		await change(agent, "brief.logic", null, active);
		await assert.rejects(() => change(agent, "brief.logic", null, active), stale);
		const outline = JSON.stringify(session.request(agent, { action: "inspect" }));
		assert.match(outline, /"inputs":\["words"\]/);
		assert.doesNotMatch(outline, /private|145|data\.words|"script"|Goals/);
		assert.doesNotMatch(JSON.stringify(widgetBundle(base, "brief")), /private|145|"active"/);
		const moved = compose(base, { widgets: [{ id: "brief", slot: "view" }] });
		assert.deepEqual((await save(agent, 1, moved)).values["brief.logic"], active);
		const changed = compose(base, { edit: [{ id: "brief", path: [], set: { script: "return {}" } }] });
		assert.deepEqual((await save(agent, 2, changed)).values, {});
		assert.deepEqual((await studioRequest(agent, { action: "undo", revision: 3 })).values["brief.logic"], active);
		const more = compose(base, { edit: [{ id: "brief", path: [], set: { inputs: ["words", "title"] } }] });
		assert.deepEqual((await save(agent, 4, more)).values, {});
	});
});

describe("isolated component interpreter", () => {
	const input = { state: {}, data: { words: 6 }, local: { subject: "hello" }, event: "grow", locale: "fr", theme: "dark" };
	const run = (source: string) => evaluate(quickjs, componentAsset("/studio-js/quickjs.wasm")!.bytes, source, input);
	it("serves one import-free worker module and the engine, keeping Wasm off the page", () => {
		const routes = ["/studio-js/worker.js", "/studio-js/quickjs.wasm"];
		assert.deepEqual(COMPONENT_ROUTES, routes);
		const worker = componentAsset(routes[0])!;
		assert.match(worker.type, /javascript/);
		assert.match(worker.policy, /script-src 'wasm-unsafe-eval';/);
		assert.doesNotMatch(worker.policy, /'self'|'unsafe-eval'|'unsafe-inline'/);
		assert.match(worker.policy, /connect-src 'none'/);
		assert.match(worker.policy, /worker-src 'none'/);
		const script = worker.bytes.toString("utf8");
		assert.ok(!/^\s*import\b|sourceMappingURL=/m.test(script), "a desktop worker must load without subrequests");
		assert.ok(script.includes("class QuickJS") && script.includes("async function evaluate(") && script.includes("self.onmessage"));
		const wasm = componentAsset(routes[1])!;
		assert.equal(wasm.type, "application/wasm");
		assert.equal(wasm.policy, CSP);
		assert.ok(wasm.bytes.length);
		for (const route of ["/studio-js/", "/studio-js/engine.js", "/studio-js/index.js", "/studio-js/package.json",
			"/studio-js/worker.js?", "/studio-js/../server.ts", "/studio-js/index.js.map"]) {
			assert.equal(componentAsset(route), undefined);
		}
	});
	it("keeps the portable writing plugin in the guide installable and tests both units in the real engine", async () => {
		const guide = readFileSync(new URL("../docs/studio-plugins.md", import.meta.url), "utf8");
		const raw = /```json\n([\s\S]+?)\n```/.exec(guide)![1];
		const item = checkedPlugin(JSON.parse(raw));
		const saved = installPlugin(blankDesign(), item);
		assert.deepEqual(pluginBundle(saved, item.id), item);
		assert.equal(displayedDesign(saved, []).widgets.length, 0);
		assert.deepEqual(displayedDesign(saved, [item.id]).composer, item.composer);
		const component = item.widgets[1].body.children![1];
		for (const event of [null, "unit"]) {
			const result = await evaluate(quickjs, componentAsset("/studio-js/quickjs.wasm")!.bytes,
				component.script!, { ...input, event, local: { objectif: 24 } });
			const { view } = checkedComponentResult(result.json, false, component.actions);
			assert.equal(view.children![0].text, event ? "25 %" : "6 / 24");
			assert.equal(view.children![1].children![1].target, "model");
		}
	});
	it("keeps the documented import and code examples executable", async () => {
		const guide = readFileSync(new URL("../docs/studio-components.md", import.meta.url), "utf8");
		const match = /```json\n([\s\S]+?)\n```/.exec(guide)!;
		const design = checkedDesign(JSON.parse(match[1]));
		const script = design.widgets[0].body.script!;
		assert.equal(checkedComponentResult((await run(script)).json).view.children![0].text, "6");
		const sample = /```js\n([\s\S]+?)\n```/.exec(guide)!;
		assert.equal(checkedComponentResult((await run(sample[1])).json).view.children![2].text, "Propose 3 pistes pour ");
		const transforms = [...guide.matchAll(/```js\n([\s\S]+?)\n```/g)];
		assert.equal(transforms.length, 3);
		const controls = await evaluate(quickjs, componentAsset("/studio-js/quickjs.wasm")!.bytes, transforms[1][1], { ...input, event: "copies", value: 7 });
		assert.equal(checkedComponentResult(controls.json).view.children![2].text, "7");
		const selection = await evaluate(quickjs, componentAsset("/studio-js/quickjs.wasm")!.bytes, transforms[2][1], { ...input, event: "sort", selection: "z\na" });
		assert.equal(checkedReplacement(selection.json), "a\nz");
	});
	it("runs real JavaScript with local functions and composes only data, without retaining its realm", async () => {
		const result = await run([
			"const Chip = p => h('badge', null, p.title);",
			"if (event === 'grow') state.n = data.words * 2;",
			"globalThis.temporary = 2;",
			"return h('stack', null, h(Chip,{title:local.subject}), h('button',{event:'grow'},state.n),",
			"  h('button', {insert:'hello ' + locale}, theme));",
		].join("\n"));
		assert.deepEqual(checkedComponentResult(result.json), {
			state: { n: 12 }, view: { kind: "stack", children: [
				{ kind: "badge", text: "hello" }, { kind: "button", label: "12", action: "event", target: "grow" },
				{ kind: "button", label: "dark", action: "insert", text: "hello fr" },
			] },
		});
		assert.deepEqual(input.state, {});
		const next = await run("return h('text',null,[typeof temporary,typeof process,typeof document,typeof fetch,typeof require,typeof postMessage,typeof setTimeout].join(','))");
		assert.equal(checkedComponentResult(next.json).view.text, Array(7).fill("undefined").join(","));
	});
	it("returns bounded diagnostics only, interrupts runaway code and starts over after a failure", async () => {
		assert.deepEqual(await run("const x=1;\nreturn 2 + ;"), { error: "syntax", line: 2 });
		assert.deepEqual(await run("const x=1;\nthrow Error(local.subject);"), { error: "failed", line: 2 });
		assert.equal((await run("for (;;) {}")).error, "limit");
		assert.equal((await run("return 'x'.repeat(25000)")).error, "limit");
		assert.ok((await run("return 'abc'.repeat(8000000)")).error);
		assert.equal(checkedComponentResult((await run("return h('text',null,'again')")).json).view.text, "again");
	});
});

describe("composable GUI data", () => {
	it("merges individual appearance keys, inherits by removal and keeps the rendered dialect closed", () => {
		const before = design();
		const render = (base: Design, set: object, path = [1]) => compose(base, { edit: [{ id: "brief", path, set }] });
		const button = (d: Design) => d.widgets[0].body.children![1];
		const base = render(before, { look: { emphasis: "primary", icon: "compose", width: "grow" }, colors: { accent: "#345555" } });
		const next = render(base, { look: { icon: null, width: "full", align: "center" }, colors: { paper: "#fafafa" } });
		assert.deepEqual(button(next), { ...button(before), look: { emphasis: "primary", width: "full", align: "center" },
			colors: { accent: "#345555", paper: "#fafafa" } });
		assert.equal(button(base).look?.icon, "compose");
		assert.deepEqual(render(next, { colors: null, look: { emphasis: null, width: null, align: null } }), before);
		assert.deepEqual(before, design());
		const view = { ...text("Hello"), look: { surface: "quiet", font: "serif", size: "display", corners: "round" },
			colors: { paper: "#184336", accent: "#77ddaa" } };
		const output = (v: object) => checkedComponentResult(JSON.stringify({ state: {}, view: v }));
		assert.deepEqual(output(view).view, view);
		assert.doesNotThrow(() => make({ kind: "row", look: { align: "spread" }, children: [view] }));
		for (const look of [{}, { emphasis: "primary" }, { align: "spread" }, { icon: "html" }, { position: "fixed" },
			{ width: "100vw" }, { size: 32 }, { font: "url(x)" }, { surface: "none" }, { constructor: "text" }]) {
			assert.throws(() => make({ ...view, look }));
			assert.throws(() => output({ ...view, look }));
		}
		assert.throws(() => render(before, { look: { rogue: null } }));
		assert.throws(() => render(before, { colors: { background: null } }));
		assert.throws(() => render(before, { colors: { accent: "red" } }));
		assert.throws(() => render(before, { look: { icon: "read" } }, [0]));
		assert.throws(() => output({ ...view, colors: { accent: "url(x)" } }));
	});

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
		for (const layout of [{ fontSize: 24 }, { codeFont: "url" }, { codeSize: 25 }, { sessionWidth: 12.5 }, { placeholder: "\u001b[0m" }, { panels: ["todo", "todo"] },
			{ paper: "#f00" }, { accent: "url(file)" }, { theme: "bad" }, { messages: "hidden" }, { question: false },
			JSON.parse('{"__proto__":{"bad":true}}')]) assert.throws(() => compose(blankDesign(), { layout }));
		assert.throws(() => checkedDesign({ ...design(), permissions: {} }));
		assert.throws(() => compose(blankDesign(), { apply: true }));
		assert.doesNotThrow(() => make(text("<img onerror=never>")));
	});

	it("builds labelled variants independently on one baseline and publishes them atomically", async () => {
		const agent = place(), session = new StudioSession();
		await save(agent, 0, design());
		await change(agent, "brief.memo", null, "Private input");
		const ask = (changes: unknown) => session.request(agent, { action: "propose", changes });
		const variants = [
			{ name: "Compact", changes: { layout: { density: "compact" }, remove: ["brief"] } },
			{ name: "Reading", changes: { layout: { font: "serif", placeholder: "Private caption" } } },
			{ name: "Flow", changes: { layout: { composer: "top" } } },
		];
		const reply = ask({ layout: { radius: 17 }, variants });
		const all = session.proposal!;
		assert.equal(all.name, "Compact");
		assert.equal(all.design.widgets.length, 0);
		assert.deepEqual(all.design.layout, { radius: 17, density: "compact" });
		assert.deepEqual(all.alternatives![0].design.widgets, design().widgets);
		assert.deepEqual(all.alternatives![1].design.layout, { radius: 17, composer: "top" });
		assert.deepEqual(reply.variants, variants.map(({ name }, i) => ({ number: i + 1, name })));
		assert.deepEqual(session.request(agent, { action: "inspect" }), reply);
		assert.doesNotMatch(JSON.stringify(reply), /Private|Topic|Notes|Plan/);
		for (const bad of [null, [], variants.slice(0, 1), [...variants, ...variants],
			[variants[0], variants[0]], [variants[0], { name: "", changes: {} }],
			[variants[0], { name: "B", changes: { variants } }], [variants[0], { name: "B", changes: { remove: ["missing"] }, active: true }],
			[variants[0], { name: "B", changes: { layout: { paper: "url(file)" } } }]]) assert.throws(() => ask({ variants: bad }));
		for (const fromVariant of [-1, 0, "2", 1.5, 4, null]) assert.throws(() => ask({ fromVariant }));
		assert.equal(session.proposal, all);
		const edited = ask({ fromVariant: 2, layout: { fontSize: 20 } });
		assert.deepEqual(edited.layout, { radius: 17, font: "serif", fontSize: 20 });
		assert.equal(edited.variants, undefined);
		assert.equal(session.proposal!.sequence, all.sequence + 1);
		assert.throws(() => ask({ fromVariant: 2 }));
		assert.throws(() => session.discard(all.sequence), stale);
		assert.deepEqual((await read(agent)).design, design());
		assert.deepEqual((await read(agent)).values, { "brief.memo": "Private input" });
		ask({ variants });
		await save(agent, 1, blankDesign());
		assert.throws(() => ask({ fromVariant: 1 }));
		assert.equal(session.request(agent, { action: "inspect" }).variants, undefined);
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
	it("stores the first pane percentage and rejects malformed split controls", async () => {
		const agent = place(), children = [text("Left"), text("Right")];
		const pair = { kind: "split", label: "Layout", key: "size", children };
		for (const bad of [{ ...pair, children: children.slice(1) }, { ...pair, children: [...children, text("Third")] },
			{ ...pair, key: "" }, { ...pair, label: "" }, ...[0, 19, 53.1, 81, "50"].map(initial => ({ ...pair, initial }))])
			assert.throws(() => make(bad));
		await save(agent, 0, make(pair));
		await change(agent, "brief.size", null, 20);
		await change(agent, "brief.size", 20, 80);
		for (const value of ["50", 19, 55.5, 81]) await assert.rejects(change(agent, "brief.size", 80, value), invalid);
		assert.deepEqual((await read(agent)).values, { "brief.size": 80 });
	});
	it("stores a Pomodoro at the current phase only and rejects impossible intervals", async () => {
		const agent = place();
		const cycle = { kind: "timer", label: "Focus", key: "time", minutes: 25, rest: 5, rounds: 4 };
		const plain = { kind: "timer", label: "Focus", key: "time", minutes: 25 };
		for (const bad of [{ ...plain, rest: 3 }, { ...plain, rounds: 3 }, ...[0, 241, 1.5].map(rest => ({ ...cycle, rest })),
			...[1, 13, 2.5].map(rounds => ({ ...cycle, rounds }))]) assert.throws(() => make(bad));
		await save(agent, 0, make(cycle));
		const saved = { phase: 1, seconds: 300, until: 123000 };
		await change(agent, "brief.time", null, saved);
		for (const bad of [{ seconds: 1, until: 0 }, { ...saved, seconds: 301 }, { ...saved, until: -1 }, { ...saved, note: "stray" },
			...[-1, 1.5, 7, "0"].map(phase => ({ ...saved, phase }))]) {
			await assert.rejects(change(agent, "brief.time", saved, bad), invalid);
		}
		const final = { phase: 6, seconds: 1500, until: 0 };
		await change(agent, "brief.time", saved, final);
		assert.deepEqual((await read(agent)).values["brief.time"], final);
		const moved = compose(make(cycle), { layout: { density: "compact" } });
		assert.deepEqual((await save(agent, 1, moved)).values["brief.time"], final);
		assert.deepEqual((await save(agent, 2, make({ ...cycle, minutes: 30 }))).values, {});
		assert.deepEqual((await save(agent, 3, make(plain))).values, {});
		await assert.rejects(change(agent, "brief.time", null, final, 4), invalid);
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

it("patches just the requested native region and rejects CSS, selectors and unknown keys", () => {
	const base = compose(design(), { layout: { accent: "#345566" } });
	const paint = (before: Design, regions: unknown) => compose(before, { layout: { regions } });
	const initial = paint(base, { composer: { paper: "#fffddd", accent: "#335544" }, header: { darkPaper: "#134357" } });
	const after = paint(initial, { header: null, composer: { accent: null, darkPaper: "#123123" } });
	assert.deepEqual(after.layout.regions, { composer: { paper: "#fffddd", darkPaper: "#123123" } });
	assert.deepEqual(initial.layout.regions, { composer: { paper: "#fffddd", accent: "#335544" }, header: { darkPaper: "#134357" } });
	assert.deepEqual(paint(after, { composer: { darkPaper: null, paper: null } }), base);
	assert.deepEqual(paint(initial, null), base);
	for (const regions of [false, [], "#composer", { composer: [] }, { question: null }, { "#main": { paper: "#ffffff" } },
		{ composer: { paper: "url(file)" } }, { header: { background: null } }, { sessions: { accent: "#fff" } },
		JSON.parse('{"__proto__":{"paper":"#333333"}}')]) assert.throws(() => paint(base, regions));
	assert.throws(() => checkedDesign({ layout: { regions: { composer: {} } }, widgets: [] }));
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
