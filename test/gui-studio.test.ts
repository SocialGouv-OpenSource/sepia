import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { blankDesign, checkedDesign, checkedCatalog, checkedPlugin, installPlugin, compose, kinds, type Design } from "../extensions/shared/studio-design.ts";
import * as quickjs from "quickjs-wasi";
import { componentAsset } from "../gui/studio-assets.ts";
import { evaluate } from "../gui/components/engine.js";
import { creationSuggestion, listTransform, readingTime } from "../extensions/shared/studio-examples.ts";
import { StudioSession, studioRequest } from "../gui/studio.ts";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { cookieJar, desktopWindow, type ElementDouble, Feed, NO_STATE, page } from "./fixtures/gui-page.ts";

const tree = (e: ElementDouble): ElementDouble[] => [e, ...e.children.flatMap(tree)];
const byTag = (root: ElementDouble, tag: string) => tree(root).filter(e => e.localName === tag);
const find = (root: ElementDouble, label: string) => {
	const node = byTag(root, "button").find(b => b.textContent === label || b.getAttribute("aria-label") === label);
	assert.ok(node, label);
	return node;
};
const wait = () => new Promise<void>(resolve => setImmediate(resolve));
async function until(test: () => boolean) {
	const limit = Date.now() + 5000;
	while (!test()) {
		if (Date.now() > limit) assert.fail("Studio did not reach the expected state");
		await new Promise(resolve => setTimeout(resolve, 5));
	}
}
async function click(root: ElementDouble, label: string) { find(root, label).onclick!(); await wait(); }
function enter(input: ElementDouble, text: string) { input.value = text; input.oninput?.(); input.onchange?.(); }
// Match worker.js: compile the fixed engine on first delivery, then create
// a fresh VM per evaluation. The Node test project excludes the DOM types.
declare const WebAssembly: { compile(bytes: ArrayBuffer): Promise<quickjs.QuickJSOptions["wasm"]> };
function componentBrowser() {
	const calls: { script: string; input: unknown; error?: string }[] = [];
	let stopped = 0, release: (() => void) | undefined, hold = false;
	class Worker {
		onmessage?: (message: { data: unknown }) => void;
		wasm?: quickjs.QuickJSOptions["wasm"];
		constructor(path: string, options: unknown) {
			assert.equal(path, "/studio-js/worker.js");
			assert.deepEqual(options, { type: "module", credentials: "omit" });
		}
		terminate() { stopped++; }
		async postMessage({ script, engine, input }: { script: string; engine?: ArrayBuffer; input: unknown }) {
			const call: typeof calls[number] = { script, input };
			calls.push(call);
			if (engine) this.wasm = await WebAssembly.compile(engine);
			if (hold) await new Promise<void>(resolve => { release = resolve; });
			const data = await evaluate(quickjs, this.wasm!, script, input);
			if (data.error) call.error = data.error;
			this.onmessage?.({ data });
		}
	}
	return {
		Worker, calls, stopped: () => stopped, engine: componentAsset("/studio-js/quickjs.wasm")!.bytes,
		hold() { hold = true; release = undefined; }, release() { hold = false; release?.(); }, held: () => !!release,
	};
}

async function open(design = blankDesign(), desktop = false, components?: ReturnType<typeof componentBrowser>) {
	const home = mkdtempSync(join(tmpdir(), "sepia-widget-"));
	const initial = await studioRequest(home, { action: "save", revision: 0, design });
	const app = desktopWindow(), owner = new StudioSession();
	const events = new Feed();
	events.push({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false });
	const feed = new Feed();
	feed.push({ type: "snapshot", threads: [], folders: contract.folders });
	const p = await page(desktop ? "" : "#code", async (url, body) => {
		if (url === "/api/key") return { status: 200, body: { key: "fake" } };
		if (url === "/api/attention") return { status: 200, body: feed };
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/new") return { status: 200, body: contract.answers.made };
		if (url === "/api/events") return { status: 200, body: events };
		if (url === "/api/command") return { status: 200, body: contract.answers.commanded };
		if (url === "/api/studio") {
			const data = body as Record<string, unknown>;
			if (data.action === "plugin_decision") {
				const result = await owner.decide(home, data.sequence, data.revision, data.decision);
				return { status: 200, body: result ?? {} };
			}
			if (data.action === "test_result") {
				owner.answerTest(data.sequence, data.report);
				return { status: 200, body: {} };
			}
			if (data.action === "stage") {
				if (data.thread !== contract.answers.made.id) return { status: 409, body: { error: "studio.conflict" } };
				try {
					const proposal = owner.stage(home, data.revision, data.sequence, data.design);
					events.push({ type: "studio", proposal });
					return { status: 200, body: { sequence: proposal.sequence } };
				} catch { return { status: 409, body: { error: "studio.conflict" } }; }
			}
			if (data.action === "discard") return { status: 200, body: {} };
			return { status: 200, body: await studioRequest(home, data.action === "apply"
				? { action: "save", design: data.design, revision: data.revision } : data) };
		}
		return { status: 200, body: {} };
	}, undefined, { permission: "default" }, cookieJar(), desktop ?
		{ components, protocol: "wails:", go: app.go, runtime: app.runtime, languages: ["fr-FR"] } : { components, languages: ["fr-FR"] });
	await until(() => !p.element("new").disabled && p.seen.some(e => e.fetch?.url === "/api/studio"));
	await wait();
	const commands = () => p.seen.filter(entry => ["/api/command", "/api/new", "/api/answer"].includes(entry.fetch?.url ?? ""));
	const propose = (next: Design, sequence = 1) => p.event({ type: "studio", proposal: { design: next, revision: initial.revision, sequence } });
	return { p, home, owner, propose, commands, read: () => studioRequest(home, { action: "read" }), feed };
}

for (const desktop of [false, true]) {
	it("offers the same composition and manual recovery flow " + (desktop ? "in the desktop window" : "in the browser"), async () => {
		const { p, commands, read } = await open(blankDesign(), desktop);
		const message = p.element("message"), bar = p.element("studio-bar");
		enter(message, "Keep this draft");
		p.element("studio-compose").onclick!();
		await wait();
		await click(bar, "Au-dessus du message");
		assert.match(message.value, /^Keep this draft\n\n.*compose_ui.*composer/);
		p.element("studio-home").onclick!();
		await wait();
		assert.equal(p.element("panel-studio").hidden, false);
		const panel = p.element("panel-studio");
		const starter = byTag(panel, "button").find(b => b.textContent.includes("Assistant de rédaction"));
		assert.ok(starter); starter.onclick!(); await wait();
		await click(panel, "Aperçu");
		assert.equal(p.element("settings-modal").hidden, true);
		assert.equal((await read()).revision, 0);
		const slot = p.element("studio-composer");
		enter(byTag(slot, "input")[0], "Mars");
		await click(slot, "Planifier");
		assert.match(message.value, /Propose un plan pour Mars$/);
		await click(bar, "Appliquer");
		assert.equal((await read()).design.widgets[0].id, "brief");
		assert.deepEqual((await read()).values, {}, "trial input was not saved");
		await click(bar, "Annuler");
		assert.equal(slot.children.length, 0);
		assert.equal((await read()).redo, 1);
		await click(bar, "Rétablir");
		assert.equal(slot.children.length, 1);
		await click(bar, "Annuler");
		assert.equal(slot.children.length, 0);
		p.element("studio-home").onclick!(); await wait();
		await click(panel, "Rétablir");
		assert.equal(slot.children.length, 1);
		assert.deepEqual(commands(), []);
	});
}

it("Studio only accepts bounded suggestion copy or a known example at its actual version", () => {
	const sample = { example: "sepia-focus", version: "1.1.0" };
	assert.deepEqual(creationSuggestion(sample), sample);
	assert.deepEqual(creationSuggestion({ slot: "floating", idea: " " + "x".repeat(319) }), { slot: "floating", idea: "x".repeat(319) });
	for (const input of [
		null, [], { ...sample, version: "9.0.0" }, { ...sample, example: "unknown" },
		{ ...sample, action: "install" }, { idea: "Text", slot: "unknown" }, { slot: "page", idea: "" },
		{ slot: "view", idea: "x".repeat(321) }, { slot: "view", idea: "x\r\ny" },
		{ slot: "view", idea: "ambiguous\u202e" }, { slot: "page", idea: "x", script: "never" },
	]) assert.equal(creationSuggestion(input), undefined);
});

it("Studio offers a suggestion after a completed answer, preserves an independent brief and never auto-sends", async () => {
	const { p, read, commands } = await open(blankDesign());
	const transcript = await p.module("transcript.js") as { runStarts(): void; runEnds(): void; drawMessage(m: unknown): void };
	const messages = p.element("messages"), bar = p.element("studio-bar"), message = p.element("message");
	const offers = () => tree(messages).filter(e => e.getAttribute("class") === "sg-offer");
	const idea = { slot: "workshop", idea: "Créer <b>un panneau</b>" };
	const sample = { example: "sepia-focus", version: "1.1.0" };
	const tool = (id: string, value: unknown, extra = {}) => transcript.drawMessage({
		role: "toolResult", toolCallId: id, toolName: "compose_ui", details: { suggestion: value }, content: [{ type: "text", text: "OK" }], ...extra,
	});
	const reply = (stopReason = "stop") => {
		transcript.drawMessage({ role: "assistant", content: [{ type: "text", text: "Here is an idea." }], stopReason });
		transcript.runEnds();
	};
	const guide = async () => {
		p.element("studio-compose").onclick!(); await wait();
		await click(bar, "Création guidée");
		return fieldFor(bar, "Votre idée ou vos précisions");
	};
	enter(message, "Keep");
	enter(await guide(), "Separate personal project");
	await click(bar, "Fermer");
	transcript.runStarts();
	tool("a", sample);
	tool("b", idea);
	assert.equal(offers().length, 0);
	reply();
	assert.equal(offers().length, 1);
	const card = offers()[0];
	assert.match(card.textContent, /Créer <b>un panneau<\/b>/);
	assert.equal(byTag(card, "b").length, 0);
	assert.equal(fieldFor(card, "Où l’afficher").value, "workshop");
	enter(fieldFor(card, "Où l’afficher"), "page");
	await click(card, "Personnaliser cette idée");
	assert.equal(fieldFor(bar, "Où l’afficher").value, "page");
	assert.equal(fieldFor(bar, "Votre idée ou vos précisions").value, idea.idea);
	assert.equal(message.value, "Keep");
	enter(fieldFor(bar, "Votre idée ou vos précisions"), "New plan");
	await click(bar, "Ajouter au brouillon");
	assert.match(message.value, /^Keep\n\n.*compose_ui[\s\S]*\(page\)[\s\S]*New plan$/);
	assert.doesNotMatch(message.value, /<b>|Separate personal project/);
	assert.equal((await guide()).value, "Separate personal project");
	await click(bar, "Fermer");
	await click(card, "Ignorer cette suggestion");
	transcript.runStarts();
	tool("b", idea);
	reply();
	assert.equal(offers().length, 0, "dismissal survives replay");
	transcript.runStarts();
	tool("c", idea, { isError: true });
	tool("d", idea, { toolName: "other" });
	tool("e", { ...idea, code: "foreign" });
	reply();
	assert.equal(offers().length, 0);
	transcript.runStarts();
	tool("f", idea);
	reply("aborted");
	assert.equal(offers().length, 0);
	transcript.runStarts();
	tool("not-final", sample);
	reply("toolUse");
	assert.equal(offers().length, 0);
	transcript.runStarts();
	tool("g", sample);
	reply();
	assert.equal(offers().length, 1);
	assert.match(offers()[0].textContent, /Concentration.*sepia-focus/);
	await click(offers()[0], "Ouvrir dans le Studio");
	assert.match(bar.textContent, /Installer en pause/);
	assert.deepEqual((await read()).design, blankDesign());
	assert.deepEqual(commands(), []);
});

for (const desktop of [false, true]) {
	it("Studio prepares a guided editable request and leaves the decision to send to the user " + (desktop ? "on desktop" : "in the browser"), async () => {
		const design = installPlugin(blankDesign(), {
			format: "sepia.plugin/1", id: "speech", version: "1.0.0", name: "Never quote this name", description: "Local plugin",
			widgets: [{ id: "place", title: "Not part of the prompt", slot: "floating", body: { kind: "outlet", port: "notes", label: "Private", entries: [] } }],
		});
		const { p, read, commands } = await open(design, desktop);
		const bar = p.element("studio-bar"), message = p.element("message");
		const guide = async () => {
			p.element("studio-compose").onclick!(); await wait();
			await click(bar, "Création guidée");
			return fieldFor(bar, "Point de départ");
		};
		const content = () => byTag(bar, "p")[0].textContent;
		const idea = () => fieldFor(bar, "Votre idée ou vos précisions");
		enter(message, "Confidential draft");
		message.setSelectionRange(3, 10);
		const recipe = await guide();
		enter(recipe, "timer");
		const target = fieldFor(bar, "Où l’afficher"), format = fieldFor(bar, "Résultat attendu");
		assert.equal(target.value, "floating");
		assert.match(content(), /25 minutes/);
		assert.match(content(), /scope = thread/);
		assert.doesNotMatch(content(), /Confidential|plugin_help|Never quote/);
		enter(recipe, "deck");
		assert.equal(target.disabled, true);
		assert.match(content(), /composer.rows/);
		assert.doesNotMatch(content(), /scope = /);
		enter(recipe, "transform");
		assert.match(content(), /component_help/);
		enter(recipe, "metrics");
		enter(format, "compare");
		assert.match(content(), /changes.variants/);
		enter(recipe, "writing");
		assert.equal(target.disabled, false);
		assert.equal(target.value, "page");
		enter(target, "speech.notes");
		enter(fieldFor(bar, "Saisies des widgets"), "shared");
		enter(format, "package");
		assert.match(content(), /propose_plugin/);
		assert.doesNotMatch(content(), /manage_plugin/);
		enter(format, "install");
		enter(idea(), "Conserve le texte\navec un\tonglet");
		const planned = content();
		assert.match(planned, /mount = \{"plugin":"speech","port":"notes"\}/);
		assert.match(planned, /scope = shared/);
		assert.match(planned, /manage_plugin.*verify/);
		assert.doesNotMatch(planned, /Confidential|Private|Never quote|Not part of/);
		assert.equal(message.value, "Confidential draft");
		const submit = find(bar, "Ajouter au brouillon");
		submit.onclick!(); await wait();
		assert.equal(message.value, "Confidential draft\n\n" + planned);
		assert.match(message.value, /avec un\tonglet$/);
		await guide();
		assert.equal(idea().value, "");
		enter(idea(), "Discard this plan");
		bar.onkeydown!({ key: "Escape", isComposing: true });
		assert.equal(idea().value, "Discard this plan");
		bar.onkeydown!(keyOf("Escape"));
		submit.onclick!(); await wait();
		assert.equal(message.value, "Confidential draft\n\n" + planned);
		assert.deepEqual(commands(), []);
		assert.equal((await read()).revision, 1);
	});
}

it("Studio keeps an unfinished guided request with its draft and blocks detached submit buttons", async () => {
	const { p, commands, read } = await open();
	const bar = p.element("studio-bar"), message = p.element("message");
	const { composeFor } = await p.module("composer.js") as { composeFor(id: string): void };
	const launch = async () => {
		p.element("studio-compose").onclick!(); await wait();
		await click(bar, "Création guidée");
		return fieldFor(bar, "Votre idée ou vos précisions");
	};
	enter(await launch(), "Private alpha");
	const stale = find(bar, "Ajouter au brouillon");
	composeFor("other");
	assert.equal(bar.hidden, true);
	enter(message, "Keep");
	stale.onclick!(); await wait();
	assert.equal(message.value, "Keep");
	const second = await launch();
	assert.equal(second.value, "");
	enter(second, "Private beta");
	composeFor("draft");
	assert.equal((await launch()).value, "Private alpha");
	await click(bar, "Effacer la demande");
	assert.equal(fieldFor(bar, "Votre idée ou vos précisions").value, "");
	composeFor("other");
	assert.equal((await launch()).value, "Private beta");
	await click(bar, "Ajouter au brouillon");
	assert.match(message.value, /Private beta$/);
	assert.doesNotMatch(message.value, /Private alpha/);
	assert.equal((await launch()).value, "");
	assert.deepEqual(commands(), []);
	assert.doesNotMatch(JSON.stringify(await read()), /Private/);
	assert.ok(!p.seen.some(event => /Private/.test(JSON.stringify(event.fetch?.body ?? {}))));
});

it("keeps the unsent draft and its image when asking for a page, tab or workshop tool from its region", async () => {
	const design = compose(blankDesign(), { widgets: [{ id: "planner", slot: "page", title: "Plan", body: { kind: "text", text: "Agenda" } }] });
	const { p, commands, read } = await open(design);
	const message = p.element("message");
	p.element("composer").onpaste!({ clipboardData: { files: [{ name: "test.png", type: "image/png", size: 10, width: 2, height: 2 }] }, preventDefault() {} });
	await until(() => byTag(p.element("images"), "canvas").length === 1);
	const image = byTag(p.element("images"), "canvas")[0];
	for (const [source, slot] of [["studio-new-page", "page"], ["studio-new-view", "view"], ["studio-add", "workshop"], ["studio-tabs", "view"]]) {
		enter(message, "Keep this");
		await click(p.element("studio-page"), "Plan");
		assert.equal(p.element("studio-view").children.length, 1);
		if (source === "studio-tabs") await click(p.element(source), "Créer une vue avec l’IA");
		else { p.element(source).onclick!(); await wait(); }
		assert.match(message.value, /^Keep this\n\n.*compose_ui/);
		assert.ok(message.value.includes("(" + slot + ")"));
		assert.equal(p.element("studio-view").children.length, 0);
		assert.equal(byTag(p.element("images"), "canvas")[0], image);
	}
	p.element("studio-compose").onclick!();
	await wait();
	await click(p.element("studio-bar"), "Fin de conversation");
	assert.ok(message.value.includes("(footer)"));
	assert.deepEqual(commands(), []);
	assert.equal((await read()).revision, 1);
});

for (const desktop of [false, true]) {
	it("prepares scoped component requests without sending or copying a selection " + (desktop ? "on desktop" : "in the browser"), async () => {
		const design = compose(blankDesign(), { widgets: [{ id: "board", slot: "page", title: "Test", body: { kind: "text", text: "Private" } }] });
		const { p, read, commands } = await open(design, desktop);
		const message = p.element("message"), bar = p.element("studio-bar"), trigger = p.element("studio-compose");
		const go = async () => { trigger.onclick!(); await wait(); };
		enter(message, "Keep this");
		await go();
		assert.equal(trigger.getAttribute("aria-expanded"), "true");
		const escaped: string[] = [];
		bar.onkeydown!({ key: "Escape", preventDefault() { escaped.push("prevent"); }, stopPropagation() { escaped.push("stop"); } });
		assert.deepEqual(escaped, ["prevent", "stop"]);
		assert.equal(trigger.getAttribute("aria-expanded"), "false");
		assert.equal(message.value, "Keep this");
		await go();
		await click(bar, "Widget JavaScript");
		assert.equal(find(bar, "Widget JavaScript").getAttribute("aria-pressed"), "true");
		await click(bar, "Au-dessus du message");
		assert.match(message.value, /^Keep this\n\n.*compose_ui.*component_help.*\(composer\)/);
		assert.equal(trigger.getAttribute("aria-expanded"), "false");
		enter(message, "Selected private");
		message.selectionStart = 0;
		message.selectionEnd = 8;
		await go();
		assert.equal(find(bar, "Widget JavaScript").getAttribute("aria-pressed"), "false");
		await click(bar, "Outil de sélection");
		assert.match(message.value, /^Selected private\n\n.*compose_ui.*component_help.*\(actions\).*selection.*transform/);
		assert.equal(message.value.split("Selected").length, 2);
		for (const [region, menu, slot] of [["studio-page", "Toutes les pages", "page"], ["studio-tabs", "Vues et pages", "view"]]) {
			enter(message, "");
			await click(p.element(region), menu);
			await click(p.element(region), "Widget JavaScript");
			assert.match(message.value, /component_help/);
			assert.ok(message.value.includes("(" + slot + ")"));
		}
		enter(message, "");
		p.element("studio-home").onclick!();
		await wait();
		const panel = p.element("panel-studio");
		enter(byTag(panel, "select").find(s => s.getAttribute("aria-label") === "Emplacement")!, "workshop");
		await click(panel, "Widget JavaScript");
		assert.match(message.value, /component_help.*\(workshop\)/);
		assert.doesNotMatch(message.value, /Private/);
		assert.deepEqual(commands(), []);
		assert.deepEqual((await read()).design, design);
	});
}

for (const desktop of [false, true]) {
	it("picks blocks by location or keyboard without invoking them or quoting their contents " + (desktop ? "on desktop" : "in the browser"), async () => {
		const design = compose(blankDesign(), { widgets: [{ id: "brief", slot: "composer", title: "Hidden title",
			body: { kind: "stack", children: [
				{ kind: "note", label: "Private", key: "secret" },
				{ kind: "row", children: [{ kind: "button", action: "insert", text: "Not for the model", label: "Run" }] },
			] },
		}] });
		const { p, commands, read } = await open(design, desktop);
		const slot = p.element("studio-composer"), message = p.element("message"), bar = p.element("studio-bar");
		const pick = async () => {
			enter(message, "Keep");
			p.element("studio-compose").onclick!();
			await wait();
			await click(bar, "Cibler un élément");
		};
		const button = find(slot, "Run");
		enter(byTag(slot, "textarea")[0], "Private contents");
		await wait();
		assert.equal(p.click(button), false);
		await pick();
		assert.equal(p.click(button), true);
		await wait();
		assert.match(message.value, /^Keep\n\n.*compose_ui.*brief.*\[1,0\]/);
		assert.doesNotMatch(message.value, /Hidden|Private|Run|Not for the model/);
		assert.equal(p.click(button), false);
		await pick();
		const choice = byTag(bar, "select")[0];
		const note = byTag(choice, "option").find(o => o.textContent.includes("Hidden title · 1 ·"));
		assert.ok(note);
		choice.value = note.getAttribute("value")!;
		await click(bar, "Décrire à l’IA");
		assert.match(message.value, /brief.*\[0\]/);
		assert.doesNotMatch(message.value, /Hidden|Private/);
		await pick();
		await click(bar, "Décrire à l’IA");
		assert.match(message.value, /compose_ui.*Zone de rédaction.*\(composer\)/);
		for (const [id, region] of [["fils", "sessions"], ["atelier", "workshop"], ["topbar", "header"], ["scroll", "conversation"], ["composer", "composer"]]) {
			await pick();
			assert.equal(p.click(p.element("abort")), false);
			assert.equal(p.click(p.element(id)), true, id);
			await wait();
			assert.ok(message.value.includes("(" + region + ")"));
			assert.doesNotMatch(message.value, /Private|Hidden|Not for the model/);
			assert.equal(p.click(p.element(id)), false);
		}
		assert.deepEqual(commands(), []);
		assert.deepEqual((await read()).design, design);
		assert.deepEqual((await read()).values, { "brief.secret": "Private contents" });
	});
}

it("refuses a block whose proposal changed its path, then targets it in preview", async () => {
	const design = jsWidget(clicker);
	const { p, commands, propose } = await open(design);
	const message = p.element("message"), bar = p.element("studio-bar"), slot = p.element("studio-composer");
	const pick = async () => {
		p.element("studio-compose").onclick!();
		await wait();
		await click(bar, "Cibler un élément");
		assert.equal(p.click(byTag(slot, "summary")[0]), true);
		await wait();
	};
	propose(compose(design, { edit: [{ id: "logic", path: [], moveChild: { from: 2, to: 0 } }] }));
	await pick();
	assert.equal(message.value, "");
	assert.match(p.element("error").textContent, /proposition/);
	await click(bar, "Fermer");
	await click(bar, "Aperçu");
	await pick();
	assert.match(message.value, /compose_ui.*logic.*\[0\]/);
	assert.doesNotMatch(message.value, /Clicker|state|script|local\.topic/);
	assert.deepEqual(commands(), []);
});

it("retires the undo receipt when another window has applied a design", async () => {
	const { p, read, feed, home, propose } = await open();
	const bar = p.element("studio-bar");
	const design = compose(blankDesign(), { layout: { placeholder: "Mine" } });
	propose(design);
	await click(bar, "Aperçu");
	await click(bar, "Appliquer");
	const undo = find(bar, "Annuler");
	const other = compose(design, { layout: { placeholder: "Elsewhere" } });
	const next = await studioRequest(home, { action: "save", revision: 1, design: other });
	feed.push({ type: "studio_revision", revision: next.revision });
	await until(() => p.element("message").getAttribute("placeholder") === "Elsewhere");
	assert.equal(bar.hidden, true);
	undo.onclick!();
	await wait();
	assert.equal((await read()).revision, 2);
	assert.deepEqual((await read()).design, other);
});


const pluginManifest = (version = "1.0.0") => ({
	format: "sepia.plugin/1", id: "speech", version, name: "Speech", description: "A local speaking tool",
	widgets: [{ id: "speech-panel", title: "Read", slot: "floating", body: { kind: "stack", children: [
		{ kind: "field", label: "Topic", key: "subject" },
		{ kind: "button", label: "Prepare", action: "insert", text: "Write {{local.subject}}" },
		{ kind: "text", text: "Words {{words}}" },
	] } }],
});
const fieldFor = (root: ElementDouble, label: string) => {
	const node = tree(root).find(item => item.getAttribute("aria-label") === label);
	assert.ok(node, label);
	return node;
};
const keyOf = (key: string) => ({ key, preventDefault() {}, stopPropagation() {} });

for (const desktop of [false, true]) {
	it("Studio plugins can be tried, installed paused, activated, moved and removed " + (desktop ? "on desktop" : "in the browser"), async () => {
		const { p, commands, read, propose } = await open(blankDesign(), desktop);
		const message = p.element("message"), bar = p.element("studio-bar"), panel = p.element("panel-studio"), floating = p.element("studio-floating");
		enter(message, "Keep");
		p.element("studio-compose").onclick!();
		await wait();
		await click(bar, "Créer une extension avec l’IA");
		assert.match(message.value, /^Keep\n\n.*plugin_help.*propose_plugin/);
		enter(message, "Keep");
		propose(installPlugin(blankDesign(), pluginManifest()));
		assert.equal(floating.children.length, 0);
		await click(bar, "Aperçu");
		assert.equal(floating.children.length, 0);
		assert.match(bar.textContent, /Mots du brouillon/);
		await click(bar, "Autoriser dans l’aperçu");
		assert.equal(floating.children.length, 1);
		enter(fieldFor(floating, "Topic"), "Preview only");
		await click(bar, "Arrêter l’essai");
		assert.equal(floating.children.length, 0);
		await click(bar, "Installer en pause");
		assert.equal(floating.children.length, 0);
		assert.deepEqual((await read()).values, {});
		await click(bar, "Gérer les extensions");
		await click(panel, "Autoriser et activer");
		await until(() => floating.children.length === 1);
		assert.deepEqual((await read()).grants, ["speech"]);
		const modal = await p.module("settings-modal.js") as { closeSettings(): void };
		modal.closeSettings();
		assert.equal(fieldFor(floating, "Topic").value, "");
		enter(fieldFor(floating, "Topic"), "Real note");
		const move = find(floating, "Déplacer Read"), resize = find(floating, "Redimensionner Read");
		move.onkeydown!(keyOf("ArrowLeft"));
		resize.onkeydown!(keyOf("ArrowDown"));
		await click(floating, "Garder");
		await until(() => byTag(floating, "button").every(item => item !== move));
		const saved = await read();
		assert.deepEqual(saved.design.widgets[0].frame, { x: 98, y: 0, width: 320, height: 270 });
		assert.deepEqual(saved.grants, ["speech"]);
		assert.equal(saved.values["speech-panel.subject"], "Real note");
		await click(floating, "Prepare");
		assert.equal(message.value, "Keep\n\nWrite Real note");
		enter(fieldFor(floating, "Ancrer Read"), "workshop");
		await until(() => floating.children.length === 0);
		assert.equal((await read()).design.widgets[0].slot, "workshop");
		assert.match(p.element("studio-workshop").textContent, /Words/);
		await click(p.element("studio-workshop"), "Détacher Read");
		await until(() => !!floating.children.length);
		assert.equal(fieldFor(floating, "Topic").value, "Real note");
		assert.deepEqual((await read()).design.widgets[0].frame, saved.design.widgets[0].frame);
		enter(fieldFor(floating, "Ancrer Read"), "workshop");
		await until(() => floating.children.length === 0);
		p.element("studio-home").onclick!(); await wait();
		await click(panel, "Extensions");
		await click(panel, "Copier l’extension");
		const shared = p.seen.find(entry => entry.copied)?.copied;
		assert.ok(shared);
		assert.doesNotMatch(shared, /Real note|Preview only|grants/);
		assert.equal(checkedPlugin(JSON.parse(shared)).version, "1.0.0");
		await click(panel, "Mettre en pause");
		assert.deepEqual((await read()).grants, []);
		assert.equal(p.element("studio-workshop").children.length, 0);
		await click(panel, "Préparer la suppression");
		assert.ok((await read()).design.plugins?.length);
		await click(bar, "Appliquer");
		assert.deepEqual((await read()).design, blankDesign());
		assert.deepEqual(commands(), []);
	});
}

it("Studio edits a paused plugin’s private preferences, then resets them without changing its manifest", async () => {
	const pack = { ...pluginManifest(), widgets: [{ id: "speech-panel", title: "Read", slot: "composer", body: { kind: "stack", children: [
		{ kind: "choice", key: "tone", label: "Tone", items: ["Brief", "Detailed"], preference: "panel" },
		{ kind: "check", key: "visible", label: "Show", initial: true, preference: "both" },
		{ kind: "slider", key: "count", label: "Count", min: 1, max: 5, initial: 3, preference: "panel" },
		{ kind: "badge", text: "{{local.tone}} · {{local.count}}" },
	] } }] };
	const design = installPlugin(blankDesign(), pack);
	const { p, read, commands } = await open(design);
	const panel = p.element("panel-studio"), slot = p.element("studio-composer");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Extensions");
	assert.match(panel.textContent, /Préférence locale · speech-panel.tone/);
	assert.equal(find(panel, "Enregistrer mes préférences").disabled, true);
	enter(fieldFor(panel, "Tone"), "Detailed");
	enter(fieldFor(panel, "Count"), "4");
	enter(fieldFor(panel, "Show"), "off");
	assert.deepEqual((await read()).values, {});
	await click(panel, "Enregistrer mes préférences");
	assert.match(panel.textContent, /Préférences enregistrées/);
	assert.equal((await read()).grants, undefined);
	assert.equal(slot.children.length, 0);
	assert.equal(fieldFor(panel, "Tone").value, "Detailed");
	await click(panel, "Autoriser et activer");
	assert.match(slot.textContent, /Detailed · 4/);
	assert.equal(byTag(slot, "input").length + byTag(slot, "select").length, 0);
	assert.equal(find(slot, "Show").getAttribute("aria-pressed"), "false");
	await click(panel, "Reprendre les valeurs par défaut");
	assert.equal(fieldFor(panel, "Tone").value, "Brief");
	assert.equal(fieldFor(panel, "Count").value, "3");
	assert.equal(fieldFor(panel, "Show").value, "on");
	assert.match(slot.textContent, /Detailed · 4/);
	await click(panel, "Enregistrer mes préférences");
	assert.match(slot.textContent, /Brief · 3/);
	assert.equal(find(slot, "Show").getAttribute("aria-pressed"), "true");
	assert.deepEqual((await read()).values, {});
	assert.deepEqual((await read()).design, design);
	assert.deepEqual(commands(), []);
});

it("Studio configures a personal widget using its own preference controls", async () => {
	const design = compose(blankDesign(), { widgets: [{ id: "personal", title: "Reader", slot: "composer", body: {
		kind: "stack", children: [{ kind: "check", label: "Enabled", key: "show" }, { kind: "text", text: "Ready", when: { key: "show", equals: true } }],
	} }] });
	const { p, read } = await open(design);
	const slot = p.element("studio-composer"), panel = p.element("panel-studio");
	await click(slot, "Modifier le widget « Reader »");
	enter(fieldFor(panel, "Où régler ce contrôle"), "both");
	await click(panel, "Aperçu");
	await click(p.element("studio-bar"), "Appliquer");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Widgets");
	enter(fieldFor(panel, "Enabled"), "on");
	await click(panel, "Enregistrer mes préférences");
	assert.deepEqual((await read()).values, { "personal.show": true });
	assert.equal(find(slot, "Enabled").getAttribute("aria-pressed"), "true");
	await click(slot, "Enabled");
	assert.deepEqual((await read()).values, { "personal.show": false });
});

it("Studio plugins test isolated code with synthetic facts, import a versioned update and prepare repairs visibly", async () => {
	const components = componentBrowser();
	const { p, read, commands } = await open(installPlugin(blankDesign(), pluginManifest()), false, components);
	const bar = p.element("studio-bar"), panel = p.element("panel-studio"), message = p.element("message");
	enter(message, "Confidential words");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Extensions");
	await click(panel, "Exemples");
	assert.match(panel.textContent, /Concentration/);
	const { featuredPlugins } = await p.module("studio-plugins.js") as { featuredPlugins(): unknown[] };
	const samples = featuredPlugins().map(checkedPlugin);
	assert.equal(samples.length, 5);
	await click(panel, "Importer ou mettre à jour");
	const field = () => fieldFor(panel, "Manifeste de l’extension");
	assert.equal(field().localName, "textarea");
	enter(field(), JSON.stringify(samples[2], null, 2));
	await click(panel, "Tester en isolation");
	await until(() => panel.textContent.includes("Vérification réussie"));
	assert.equal(components.calls.length, 1);
	assert.doesNotMatch(JSON.stringify(components.calls[0].input), /Confidential/);
	assert.equal((await read()).revision, 1);
	const bad = samples[2];
	bad.widgets[0].body.script = "throw Error('do not publish')";
	enter(field(), JSON.stringify(bad));
	await click(panel, "Tester en isolation");
	await until(() => panel.textContent.includes("Joindre la source et le diagnostic"));
	assert.equal(message.value, "Confidential words");
	assert.doesNotMatch(panel.textContent, /do not publish/);
	await click(panel, "Joindre la source et le diagnostic");
	assert.match(message.value, /^Confidential words\n\n.*propose_plugin/);
	assert.ok(message.value.includes("do not publish"));
	enter(message, "Confidential words");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Extensions");
	await click(panel, "Importer ou mettre à jour");
	enter(field(), JSON.stringify(pluginManifest()));
	await click(panel, "Examiner l’installation");
	assert.match(panel.textContent, /plugin.version/);
	const picker = byTag(panel, "input").find(e => e.getAttribute("type") === "file")!;
	const text = async () => JSON.stringify(pluginManifest("1.1.0"));
	Object.assign(picker, { files: [{ size: 540, text }] });
	await picker.onchange!();
	assert.match(field().value, /1\.1\.0/);
	await click(panel, "Examiner l’installation");
	assert.equal((await read()).design.plugins![0].version, "1.0.0");
	await click(bar, "Mettre à jour en pause");
	assert.equal((await read()).design.plugins![0].version, "1.1.0");
	assert.equal(message.value, "Confidential words");
	assert.deepEqual(commands(), []);
});

it("Studio composer replaces the editor with a form and restores the unsent draft and its attachments", async () => {
	const { p, commands, read } = await open();
	const bar = p.element("studio-bar"), panel = p.element("panel-studio"), message = p.element("message");
	const deck = p.element("studio-deck"), toggle = p.element("studio-switch");
	enter(message, "Untouched");
	p.element("composer").onpaste!({ clipboardData: { files: [{ name: "test.png", type: "image/png", size: 10, width: 2, height: 2 }] }, preventDefault() {} });
	await until(() => byTag(p.element("images"), "canvas").length === 1);
	const image = byTag(p.element("images"), "canvas")[0];
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Composeur");
	await click(panel, "Formulaire guidé");
	await click(panel, "Aperçu");
	assert.equal(deck.children.length, 2);
	assert.ok(tree(deck).includes(p.element("abort")));
	assert.ok(!tree(deck).includes(p.element("send")));
	enter(fieldFor(deck, "Sujet de la demande"), "Sirius");
	await click(deck, "Relire le brouillon");
	assert.equal(deck.children.length, 0);
	assert.match(message.value, /^Untouched\n\n.*Sirius/);
	assert.equal(byTag(p.element("images"), "canvas")[0], image);
	await click(toggle, "Retrouver ma composition");
	assert.equal(fieldFor(deck, "Sujet de la demande").value, "Sirius");
	await click(bar, "Appliquer");
	assert.equal((await read()).design.composer?.rows[0][0], "@brief");
	await click(toggle, "Revenir au message");
	await click(bar, "Annuler");
	assert.equal((await read()).design.composer, undefined);
	assert.match(message.value, /Sirius/);
	assert.deepEqual(commands(), []);
});

it("Studio composer moves native controls and requires a separate click for each ungranted action", async () => {
	const design = compose(blankDesign(), {
		composer: { rows: [["model", "level", "profile", "classifier"], ["attachments", "editor"], ["@tools", "send"]] },
		widgets: [{ slot: "actions", id: "tools", title: "Tools", body: { kind: "button", action: "native", target: "details", label: "Expand" } }],
	});
	const { p, commands } = await open(design);
	const deck = p.element("studio-deck"), toggle = p.element("studio-switch"), access = p.element("studio-access");
	assert.equal(deck.children.length, 3);
	for (const key of ["model", "level", "profile", "classifier"]) assert.ok(deck.children[0].children.includes(p.element(key)));
	assert.ok(deck.children[1].children.includes(p.element("images")));
	assert.ok(tree(toggle).includes(p.element("abort")));
	assert.ok(tree(deck).includes(p.element("composer")));
	assert.ok(tree(deck).includes(p.element("send")));
	p.element("studio-compose").onclick!(); await wait();
	await click(p.element("studio-bar"), "Cibler un élément");
	assert.equal(p.click(find(toggle, "Composeur d’origine")), false);
	assert.equal(p.click(p.element("abort")), false);
	assert.ok(p.click(p.element("model")));
	await wait();
	assert.match(p.element("message").value, /Zone de rédaction/);
	let requested = 0;
	p.element("details").onclick = () => { requested++; };
	await click(deck, "Basculer les détails · Expand");
	assert.equal(requested, 0);
	const old = find(access, "Autoriser une fois");
	await click(access, "Refuser");
	old.onclick!(); await wait();
	assert.equal(requested, 0);
	await click(deck, "Basculer les détails · Expand");
	await click(access, "Autoriser une fois");
	assert.equal(requested, 1);
	await click(deck, "Basculer les détails · Expand");
	assert.equal(requested, 1);
	assert.deepEqual(commands(), []);
});

it("Studio keeps two plugins active, orders their matching composers and returns to a personal layout", async () => {
	const speaker = { ...pluginManifest(), composer: { rows: [["editor", "model"]] } };
	const review = { ...pluginManifest(), id: "reader", name: "Reader", composer: { rows: [["@action"], ["editor", "level"]] },
		widgets: [{ id: "action", title: "Next item", slot: "actions", body: { kind: "field", key: "next", label: "Item" } }] };
	const layout = compose(blankDesign(), { composer: { rows: [["editor", "create", "send"]] } });
	const { p, read, commands } = await open(installPlugin(installPlugin(layout, speaker), review));
	const { studioFacts } = await p.module("studio-data.js") as { studioFacts(input: unknown): void };
	const panel = p.element("panel-studio"), deck = p.element("studio-deck"), toggle = p.element("studio-switch");
	const card = (id: string) => tree(panel).find(n => n.getAttribute("class") === "se-card sp-card" && n.textContent.includes(id))!;
	const show = async () => {
		p.element("studio-home").onclick!();
		await wait();
		await click(panel, "Extensions");
	};
	await show();
	enter(fieldFor(panel, "Utiliser le composeur de Speech"), "empty");
	await click(card("speech-panel"), "Autoriser et activer");
	await until(() => toggle.textContent.includes("Speech · Brouillon vide"));
	enter(fieldFor(panel, "Utiliser le composeur de Reader"), "questions");
	await click(card("Next item"), "Autoriser et activer");
	await until(() => panel.textContent.includes("Donner la priorité à Speech"));
	assert.deepEqual((await read()).grants, ["speech", "reader"]);
	// The DOM double retains old child arrays after adoption. Follow the
	// current parent chain, as the live receipt does in an actual window.
	const { widgetRuntime } = await p.module("studio-widgets.js") as { widgetRuntime(id: string): { mounted: boolean } };
	assert.equal(widgetRuntime("action").mounted, false);
	assert.doesNotMatch(deck.textContent, /Next item/);
	studioFacts({ questions: 1 });
	await until(() => toggle.textContent.includes("Reader · Question en attente"));
	const item = fieldFor(deck, "Item");
	assert.equal(widgetRuntime("action").mounted, true);
	assert.equal(p.element("studio-actions").contains(item), false);
	assert.ok(deck.contains(item));
	enter(item, "Keep during switching");
	studioFacts({ questions: 0 });
	await until(() => toggle.textContent.includes("Speech · Brouillon vide"));
	assert.equal(item.isConnected, false);
	assert.equal(widgetRuntime("action").mounted, false);
	studioFacts({ questions: 1 });
	await until(() => toggle.textContent.includes("Reader · Question en attente"));
	assert.equal(fieldFor(deck, "Item"), item);
	assert.equal(item.value, "Keep during switching");
	await click(panel, "Donner la priorité à Speech");
	await until(() => toggle.textContent.includes("Speech · Brouillon vide"));
	assert.deepEqual((await read()).grants, ["reader", "speech"]);
	enter(fieldFor(panel, "Utiliser le composeur de Speech"), "widgets");
	await click(card("speech-panel"), "Appliquer ce choix");
	await until(() => toggle.textContent.includes("Reader · Question en attente"));
	assert.ok(fieldFor(p.element("studio-floating"), "Topic"));
	assert.deepEqual((await read()).composerModes, { reader: "questions", speech: "widgets" });
	studioFacts({ questions: 0 });
	await until(() => tree(deck).includes(p.element("studio-compose")));
	assert.doesNotMatch(toggle.textContent, /Speech|Reader/);
	assert.deepEqual(commands(), []);
});

it("Studio discloses a conversation's composer condition and keeps a focused native draft and its selection across fallback", async () => {
	const pack = { ...pluginManifest(), composer: { rows: [["editor", "model"]] } };
	const { p, read, owner, home, commands } = await open(installPlugin(blankDesign(), pack));
	const { studioFacts } = await p.module("studio-data.js") as { studioFacts(input: unknown): void };
	const { focused } = await p.module("dom.js") as { focused(): ElementDouble };
	const card = p.element("studio-test"), field = p.element("message"), deck = p.element("studio-deck");
	p.element("studio-entry").replaceChildren(field, p.element("images"));
	const ask = () => owner.exchange(home, { action: "manage_plugin", changes: {
		operation: "enable", id: pack.id, version: pack.version, mode: "running",
	} }, () => p.event({ type: "studio_test", trial: owner.trial }));
	const no = ask();
	assert.match(card.textContent, /Composeur à l’activation · Réponse en cours/);
	await click(card, "Refuser la demande");
	assert.deepEqual(await no, { status: "declined" });
	assert.equal((await read()).grants, undefined);
	const yes = ask();
	await click(card, "Autoriser, activer et répondre");
	assert.deepEqual(await yes, { status: "enabled", id: "speech", version: "1.0.0", active: true, mode: "running" });
	assert.equal(deck.children.length, 0);
	enter(field, "Long draft");
	field.focus();
	field.setSelectionRange(2, 6);
	studioFacts({ since: 500 });
	await until(() => tree(deck).includes(p.element("model")));
	assert.equal(focused(), field);
	studioFacts({ since: null });
	await until(() => !deck.children.length);
	assert.deepEqual([field.value, field.selectionStart, field.selectionEnd], ["Long draft", 2, 6]);
	assert.equal(focused(), field);
	assert.deepEqual(commands(), []);
});

it("Studio adapts composer controls in order without losing focus, selection, images or the user's fallback", async () => {
	const design = compose(blankDesign(), { composer: { rows: [["editor"], ["create", "send"]], variants: [
		{ when: "attachments", rows: [["attachments"], ["editor"], ["level", "send"]] },
		{ when: "questions", rows: [["editor", "abort"]] },
		{ when: "running", rows: [["editor"], ["queue", "model", "abort"]] },
		{ when: "empty", rows: [["model", "editor"]] },
	] } });
	const { p, commands, propose } = await open();
	// The HTML double initially attaches ids directly to the root. Recreate
	// the native field and image host before the first layout captures it.
	p.element("studio-entry").replaceChildren(p.element("message"), p.element("images"));
	propose(design);
	await click(p.element("studio-bar"), "Aperçu");
	const { focused } = await p.module("dom.js") as { focused(): ElementDouble };
	const { studioFacts } = await p.module("studio-data.js") as { studioFacts(input: unknown): void };
	const deck = p.element("studio-deck"), toggle = p.element("studio-switch"), field = p.element("message");
	assert.match(toggle.textContent, /Brouillon vide/);
	field.focus();
	enter(field, "Long draft");
	field.setSelectionRange(2, 6);
	await wait();
	assert.ok(tree(deck).includes(p.element("send")));
	assert.equal(focused(), field);
	p.window("compositionstart", { target: field });
	studioFacts({ since: 500, questions: 0 });
	await wait();
	assert.ok(!tree(deck).includes(p.element("model")));
	p.window("compositionend", { target: field });
	await wait();
	assert.match(toggle.textContent, /Réponse en cours/);
	assert.ok(tree(deck).includes(p.element("model")));
	studioFacts({ questions: 1 });
	await wait();
	assert.equal(deck.children.length, 1);
	assert.match(toggle.textContent, /Question en attente/);
	assert.ok(tree(deck).includes(p.element("abort")));
	assert.deepEqual([field.selectionStart, field.selectionEnd], [2, 6]);
	p.element("composer").onpaste!({ clipboardData: { files: [{ name: "test.png", type: "image/png", size: 10, width: 2, height: 2 }] }, preventDefault() {} });
	await until(() => byTag(p.element("images"), "canvas").length === 1 && deck.children.length === 3);
	const canvas = byTag(deck, "canvas")[0];
	assert.match(toggle.textContent, /Pièce jointe présente/);
	assert.ok(tree(toggle).includes(p.element("abort")));
	assert.equal(focused(), field);
	assert.equal(field.value, "Long draft");
	await click(toggle, "Composeur d’origine");
	assert.equal(deck.children.length, 0);
	assert.ok(tree(p.element("studio-entry")).includes(canvas));
	assert.equal(p.element("images").parentElement, p.element("studio-entry"));
	byTag(p.element("images"), "button")[0].onclick!();
	studioFacts({ questions: 0 });
	await wait();
	assert.equal(deck.children.length, 0);
	await click(toggle, "Retrouver ma composition");
	assert.match(toggle.textContent, /Réponse en cours/);
	assert.ok(tree(deck).includes(p.element("queue-send")));
	assert.equal(field.value, "Long draft");
	assert.deepEqual(commands(), []);
});

it("Studio keeps the editor visible when a matching form would hide an active draft", async () => {
	const design = compose(blankDesign(), { widgets: [
		{ id: "reply", title: "Reply", slot: "actions", body: { kind: "field", label: "Quick", key: "subject" } },
	], composer: { rows: [["editor"], ["send"]], variants: [{ when: "running", rows: [["@reply"], ["abort"]] }] } });
	const { p, commands } = await open(design);
	const { studioFacts } = await p.module("studio-data.js") as { studioFacts(input: unknown): void };
	const field = p.element("message"), toggle = p.element("studio-switch");
	assert.equal(byTag(p.element("studio-deck"), "input").length, 0);
	field.focus();
	enter(field, "Pending");
	studioFacts({ since: 10 });
	await wait();
	assert.equal(p.element("studio-deck").children.length, 0);
	assert.equal(p.element("studio-standard").getAttribute("class"), "sd-home");
	await click(toggle, "Retrouver ma composition");
	const quick = fieldFor(p.element("studio-deck"), "Quick");
	assert.equal(quick.isConnected, true);
	enter(quick, "Partial text");
	studioFacts({ since: undefined });
	await wait();
	assert.equal(quick.isConnected, false);
	studioFacts({ since: 20 });
	await wait();
	assert.equal(fieldFor(p.element("studio-deck"), "Quick").value, "Partial text");
	assert.equal(field.value, "Pending");
	assert.deepEqual(commands(), []);
	const { releasePart } = await p.module("studio-deck.js") as { releasePart(input: Design, widget: string): void };
	releasePart(design, "reply");
	assert.deepEqual(checkedDesign(design).composer?.variants?.[0].rows, [["editor"], ["create", "send", "abort"]]);
});

it("Studio edits context priority, defaults and removal from the composer settings", async () => {
	const { p, commands, read } = await open();
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Composeur");
	await click(panel, "Mode écriture");
	const add = async (when: string) => {
		enter(fieldFor(panel, "Nouvelle condition"), when);
		await click(panel, "Ajouter une disposition");
		assert.equal(fieldFor(panel, "Disposition à éditer").value, when);
	};
	await add("running");
	await add("empty");
	await click(panel, "Priorité plus haute");
	await click(panel, "Copier la disposition par défaut");
	await add("attachments");
	await click(panel, "Retirer cette disposition");
	await click(panel, "Aperçu");
	assert.match(p.element("studio-switch").textContent, /Brouillon vide/);
	await click(bar, "Appliquer");
	const recipe = (await read()).design.composer!;
	assert.deepEqual(recipe.variants?.map(v => v.when), ["empty", "running"]);
	assert.deepEqual(recipe.variants?.[0].rows, recipe.rows);
	assert.deepEqual(recipe.variants?.[1].rows[1], ["create", "context", "queue", "abort"]);
	await click(p.element("studio-switch"), "Modifier le composeur");
	assert.equal(fieldFor(panel, "Disposition à éditer").value, "empty");
	assert.deepEqual(commands(), []);
});

it("Studio composer reorders controls and changes rows from the keyboard while keeping focus on the moved item", async () => {
	const { p, commands, read } = await open();
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	const part = (row: number, position: number) => fieldFor(panel, "Déplacer Modèle · ligne " + row + ", position " + position);
	const { focused } = await p.module("dom.js") as { focused(): ElementDouble };
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Composeur");
	await click(panel, "Mode écriture");
	const start = part(1, 1);
	start.focus();
	start.onkeydown!(keyOf("ArrowRight"));
	assert.equal(focused(), part(1, 2));
	start.onkeydown!(keyOf("ArrowDown")); // a retired diagram cannot edit the active draft
	assert.equal(focused(), part(1, 2));
	part(1, 2).onkeydown!(keyOf("ArrowDown"));
	assert.equal(focused(), part(2, 2));
	part(2, 2).onkeydown!(keyOf("ArrowLeft"));
	assert.equal(focused(), part(2, 1));
	await click(panel, "Aperçu");
	const row = p.element("studio-deck").children[1];
	assert.equal(row.children[0], p.element("model"));
	assert.equal(row.children[1], p.element("composer"));
	assert.equal((await read()).design.composer, undefined);
	await click(bar, "Écarter");
	assert.deepEqual(commands(), []);
});

it("Studio composer restores the drag markers on cancellation and accepts only the captured pointer", async () => {
	const { p, commands } = await open();
	const panel = p.element("panel-studio");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Composeur");
	await click(panel, "Mode écriture");
	const pointer = { pointerId: 7, button: 0, clientX: 125, clientY: 10, preventDefault() {} };
	const source = fieldFor(panel, "Déplacer Modèle · ligne 1, position 1") as ElementDouble &
		Record<"onpointerdown" | "onpointermove" | "onpointerup" | "onpointercancel" | "onlostpointercapture", (e: typeof pointer) => void>;
	const sibling = source.parentElement!.children[1];
	const captures: number[] = [];
	Object.assign(source, { setPointerCapture: (id: number) => captures.push(id) });
	Object.assign(sibling, { getBoundingClientRect: () => ({ top: 0, bottom: 30, left: 100, right: 150 }) });
	for (const cancel of ["escape", "cancel", "lost", "release"]) {
		source.onpointerdown(pointer);
		source.onpointermove(pointer);
		assert.equal(source.getAttribute("class"), "sd-part sd-moving");
		assert.equal(sibling.getAttribute("class"), "sd-part sd-drop");
		source.onpointerup({ ...pointer, pointerId: 8 });
		assert.equal(sibling.getAttribute("class"), "sd-part sd-drop");
		if (cancel === "escape") source.onkeydown!(keyOf("Escape"));
		if (cancel === "cancel") source.onpointercancel(pointer);
		if (cancel === "lost") source.onlostpointercapture(pointer);
		source.onpointerup(pointer);
		assert.equal(source.getAttribute("class"), "sd-part");
		assert.equal(sibling.getAttribute("class"), "sd-part");
		if (cancel !== "release") assert.equal(fieldFor(panel, "Déplacer Modèle · ligne 1, position 1"), source);
	}
	assert.deepEqual(captures, [7, 7, 7, 7]);
	assert.equal(fieldFor(panel, "Déplacer Modèle · ligne 1, position 2").textContent, "Modèle");
	assert.deepEqual(commands(), []);
});

it("Studio arranges independent widgets by pointer and keyboard, cancels cleanly and only changes the store on Apply", async () => {
	const base = compose(blankDesign(), { widgets: [
		{ id: "p", slot: "sidebar", order: 10, title: "Plan", body: { kind: "field", key: "subject", label: "Subject" } },
		{ id: "q", slot: "sidebar", order: 10, title: "Notes", body: { kind: "text", text: "Notes" } },
		{ id: "r", slot: "header", order: -10, title: "Review", body: { kind: "text", text: "Review" } },
		{ id: "reserved", slot: "actions", title: "Deck", body: { kind: "text", text: "Tools" } },
	], composer: { rows: [["@reserved"], ["editor", "send"]] } });
	const design = installPlugin(base, pluginManifest());
	const { p, commands, read } = await open(design);
	const bar = p.element("studio-bar");
	const show = async () => {
		p.element("studio-compose").onclick!(); await wait();
		await click(bar, "Organiser les widgets");
	};
	const method = () => fieldFor(bar, "Geste sur un widget");
	const chip = (label: string) => fieldFor(bar, label);
	const slots = () => tree(bar).filter(node => node.getAttribute("class") === "sa-lane");
	const order = (i: number) => byTag(slots()[i], "button").slice(1).map(node => node.textContent);
	await show();
	assert.equal(slots().length, 11);
	assert.deepEqual(order(0), ["Plan", "Notes"]);
	assert.doesNotMatch(bar.textContent, /Deck|reserved/);
	chip("Plan · p").onkeydown!(keyOf("ArrowDown"));
	assert.deepEqual(order(0), ["Notes", "Plan"]);
	await click(bar, "Annuler");
	assert.deepEqual(order(0), ["Plan", "Notes"]);
	await click(bar, "Rétablir");
	assert.deepEqual(order(0), ["Notes", "Plan"]);
	const pointer = { pointerId: 31, button: 0, clientX: 35, clientY: 10 };
	const source = chip("Notes · q") as ElementDouble &
		Record<"onpointerdown" | "onpointermove" | "onpointerup" | "onpointercancel" | "onlostpointercapture", (e: typeof pointer) => void>;
	const anchor = chip("Review · r");
	for (const node of byTag(bar, "button")) {
		Object.assign(node, { getBoundingClientRect: () => ({ top: 0, bottom: 20, left: node === anchor ? 90 : 0, right: node === anchor ? 140 : 60 }) });
	}
	Object.assign(source, { setPointerCapture() {} });
	const end = { ...pointer, clientX: 110 };
	for (const event of ["escape", "cancel", "lost", "commit"]) {
		source.onpointerdown(pointer);
		source.onpointermove(end);
		source.onpointerup({ ...end, pointerId: 7 });
		assert.equal(anchor.getAttribute("class"), "sa-chip sa-drop");
		if (event === "escape") source.onkeydown!(keyOf("Escape"));
		if (event === "cancel") source.onpointercancel(end);
		if (event === "lost") source.onlostpointercapture(end);
		source.onpointerup(end);
		assert.equal(anchor.getAttribute("class"), "sa-chip");
		if (event !== "commit") assert.deepEqual(order(0), ["Notes", "Plan"]);
	}
	assert.deepEqual(order(0), ["Plan"]);
	assert.deepEqual(order(1), ["Notes", "Review"]);
	await click(bar, "Placer à la fin · Atelier");
	assert.deepEqual(order(1), ["Review"]);
	assert.deepEqual(order(7), ["Notes"]);
	enter(method(), "tabs");
	await click(bar, "Plan · p");
	assert.deepEqual(order(0), ["Plan · Notes"]);
	assert.deepEqual(order(7), []);
	assert.deepEqual((await read()).design, design);
	await click(bar, "Aperçu");
	const sidebar = p.element("studio-sidebar");
	assert.ok(fieldFor(sidebar, "Subject"));
	assert.deepEqual((await read()).design, design);
	await click(bar, "Appliquer");
	await until(() => bar.textContent.includes("Annuler"));
	const saved = (await read()).design;
	assert.deepEqual(saved.widgets.find(w => w.id === "pair")?.body.items, ["Plan", "Notes"]);
	assert.deepEqual(saved.composer, design.composer);
	assert.deepEqual(saved.plugins, design.plugins);
	assert.equal(saved.widgets.find(w => w.id === "q")?.slot, "workshop");
	await click(bar, "Annuler");
	assert.deepEqual((await read()).design, design);
	assert.deepEqual(commands(), []);
});

it("Studio moves tabs between groups, preserves a split and its labels, and only ungroups on request", async () => {
	const outlet = (widget: string) => ({ kind: "outlet", label: widget, entries: [{ widget }] });
	const design = compose(blankDesign(), { widgets: [
		{ id: "tabs", title: "Carnet", slot: "sidebar", body: { kind: "tabs", items: ["A", "B"], children: [outlet("plan"), outlet("notes")] } },
		{ id: "panes", title: "Édition", slot: "workshop", body: { kind: "split", label: "Taille", key: "width", initial: 42, children: [outlet("date"), outlet("review")] } },
		...["plan", "notes", "date", "review"].map(id => ({
			id, title: id.toUpperCase(), slot: "header", body: { kind: "field", key: "text", label: id },
		})),
	] });
	const { p, read, commands } = await open(design);
	const bar = p.element("studio-bar");
	const notebook = "Placer dans le groupe · Carnet · tabs", panes = "Placer dans le groupe · Édition · panes";
	const children = (label: string) => byTag(fieldFor(bar, label).parentElement!, "button")
		.filter(node => node.getAttribute("class") === "sa-chip").map(node => node.textContent);
	p.element("studio-compose").onclick!(); await wait();
	await click(bar, "Organiser les widgets");
	assert.deepEqual(children(notebook), ["PLAN", "NOTES"]);
	fieldFor(bar, "NOTES · notes").onkeydown!(keyOf("ArrowUp"));
	assert.deepEqual(children(notebook), ["NOTES", "PLAN"]);
	await click(bar, "NOTES · notes");
	await click(bar, panes);
	assert.match(bar.textContent, /accueille déjà 2/);
	assert.deepEqual(children(panes), ["DATE", "REVIEW"]);
	await click(bar, "DATE · date");
	await click(bar, notebook);
	assert.deepEqual(children(notebook), ["NOTES", "PLAN", "DATE"]);
	assert.deepEqual(children(panes), ["REVIEW"]);
	await click(bar, "PLAN · plan");
	await click(bar, panes);
	assert.deepEqual(children(panes), ["PLAN", "REVIEW"]);
	await click(bar, "Dissocier le groupe · Carnet · tabs");
	assert.doesNotMatch(bar.textContent, /Carnet/);
	const header = fieldFor(bar, "Placer à la fin · En-tête").parentElement!;
	assert.deepEqual(byTag(header, "button").slice(1).map(node => node.textContent), ["NOTES", "DATE"]);
	await click(bar, "Annuler");
	assert.deepEqual(children(notebook), ["NOTES", "DATE"]);
	await click(bar, "Aperçu");
	assert.deepEqual((await read()).design, design);
	await click(bar, "Appliquer");
	await until(() => bar.textContent.includes("Annuler"));
	const saved = (await read()).design.widgets;
	assert.deepEqual(saved[0].body.items, ["B", "DATE"]);
	assert.deepEqual(saved[1].body.children?.map(child => child.entries?.[0].widget), ["plan", "review"]);
	assert.equal(saved[1].body.key, "width");
	assert.equal(saved[1].body.initial, 42);
	assert.deepEqual(saved.slice(2), design.widgets.slice(2));
	assert.deepEqual(commands(), []);
});

it("Studio nests a new group at a child, refuses a placement cycle and leaves conditional slots alone", async () => {
	const outlet = (widget: string) => ({ kind: "outlet", label: widget, entries: [{ widget }] });
	const design = compose(blankDesign(), { widgets: [
		{ id: "parent", title: "Group", slot: "sidebar", body: { kind: "row", children: [outlet("one"), outlet("two")] } },
		{ id: "guard", title: "Priority", slot: "header", body: { kind: "stack", children: [{ ...outlet("fallback"), first: true }] } },
		...["one", "two", "three", "fallback"].map(id => ({
			id, title: id.toUpperCase(), slot: "header", body: { kind: "text", text: id },
		})),
	] });
	const { p, read } = await open(design);
	const bar = p.element("studio-bar");
	p.element("studio-compose").onclick!(); await wait();
	await click(bar, "Organiser les widgets");
	assert.doesNotMatch(bar.textContent, /FALLBACK/);
	await click(bar, "THREE · three");
	enter(fieldFor(bar, "Geste sur un widget"), "tabs");
	await click(bar, "ONE · one");
	const nested = "Placer dans le groupe · ONE · THREE · pair";
	assert.ok(fieldFor(bar, nested));
	await click(bar, "Group · parent");
	await click(bar, nested);
	assert.match(bar.textContent, /deux widgets distincts/);
	assert.ok(fieldFor(bar, nested));
	await click(bar, "Aperçu");
	await click(bar, "Appliquer");
	await until(() => bar.textContent.includes("Annuler"));
	const saved = (await read()).design.widgets;
	assert.deepEqual(saved[0].body.children?.map(child => child.entries?.[0].widget), ["pair", "two"]);
	assert.deepEqual(saved.find(w => w.id === "pair")?.body.items, ["ONE", "THREE"]);
	assert.deepEqual(saved[1], design.widgets[1]);
});

it("Studio keeps a referenced view intact on an impossible move and can discard a private layout", async () => {
	const design = compose(blankDesign(), { widgets: [
		{ id: "view", title: "Focus", slot: "view", body: { kind: "text", text: "Read" } },
		{ id: "call", title: "Launcher", slot: "actions", body: { kind: "button", label: "Go", action: "view", target: "view" } },
	] });
	const { p, read } = await open(design);
	const bar = p.element("studio-bar");
	p.element("studio-compose").onclick!(); await wait();
	await click(bar, "Organiser les widgets");
	await click(bar, "Focus · view");
	await click(bar, "Placer à la fin · En-tête");
	assert.equal(find(bar, "Aperçu").disabled, true);
	assert.equal(find(bar, "Annuler").disabled, true);
	enter(fieldFor(bar, "Geste sur un widget"), "split");
	await click(bar, "Launcher · call");
	assert.match(bar.textContent, /deux widgets distincts/);
	enter(fieldFor(bar, "Geste sur un widget"), "move");
	await click(bar, "Launcher · call");
	await click(bar, "Placer à la fin · En-tête");
	assert.equal(find(bar, "Aperçu").disabled, false);
	await click(bar, "Fermer");
	assert.deepEqual((await read()).design, design);
	assert.equal(p.element("studio-header").children.length, 0);
});

it("Studio actions leave a global page intact on refusal and reveal the picker after consent", async () => {
	const design = compose(blankDesign(), { widgets: [{
		id: "launcher", title: "Dashboard", slot: "page",
		body: { kind: "button", action: "native", target: "profile", label: "Profiles" },
	}] });
	const { p, commands } = await open(design);
	const view = p.element("studio-view"), access = p.element("studio-access");
	let picks = 0;
	p.element("profile").onclick = () => { picks++; };
	await click(p.element("studio-page"), "Dashboard");
	await click(view, "Choisir un profil · Profiles");
	assert.equal(access.hidden, false);
	assert.equal(access.getAttribute("aria-label"), "Choisir un profil");
	await click(access, "Refuser");
	assert.equal(picks, 0);
	assert.ok(view.children.length);
	await click(view, "Choisir un profil · Profiles");
	await click(access, "Autoriser une fois");
	assert.equal(picks, 1);
	assert.equal(view.children.length, 0);
	assert.equal(access.hidden, true);
	assert.deepEqual(commands(), []);
});

it("Studio searches a local catalog, reviews an update and restores one release from history", async () => {
	const { p, read, commands } = await open(installPlugin(blankDesign(), pluginManifest()));
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	const manager = async () => { p.element("studio-home").onclick!(); await wait(); await click(panel, "Extensions"); };
	await manager();
	await click(panel, "Autoriser et activer");
	const modal = await p.module("settings-modal.js") as { closeSettings(): void };
	modal.closeSettings();
	enter(fieldFor(p.element("studio-floating"), "Topic"), "Private value");
	await manager();
	await click(panel, "Catalogue local");
	const text = () => fieldFor(panel, "Catalogue JSON");
	const packages = [pluginManifest("2.0.0"), pluginManifest("1.10.0")];
	const portable = JSON.stringify({ format: "sepia.catalog/1", packages });
	enter(text(), portable);
	await click(panel, "Examiner le catalogue");
	assert.equal((await read()).catalog, undefined);
	const stale = find(panel, "Conserver les versions · 2");
	enter(text(), "{}");
	stale.onclick!();
	await wait();
	assert.equal((await read()).catalog, undefined);
	const file = byTag(panel, "input").find(field => field.getAttribute("type") === "file")!;
	Object.assign(file, { files: [{ size: portable.length, text: async () => portable }] });
	await file.onchange!();
	assert.match(text().value, /sepia.catalog/);
	await click(panel, "Examiner le catalogue");
	await click(panel, "Conserver les versions · 2");
	await until(() => panel.textContent.includes("Copier le catalogue"));
	await click(panel, "Copier le catalogue");
	const exported = p.seen.find(entry => entry.copied)?.copied!;
	assert.doesNotMatch(exported, /Private value|grants|switches|active/);
	assert.deepEqual(checkedCatalog(JSON.parse(exported)).packages.map(p => p.version), ["2.0.0", "1.10.0"]);
	await click(panel, "Mes extensions");
	await click(panel, "Mise à jour disponible");
	const search = fieldFor(panel, "Rechercher un nom, un identifiant ou une version");
	enter(search, "absent");
	const cards = () => byTag(panel, "section").filter(s => s.parentElement?.getAttribute("class") === "sp-catalog" && !s.hidden);
	assert.equal(cards().length, 1);
	assert.match(cards()[0].textContent, /Aucune extension ne correspond/);
	enter(search, "1.10.0");
	assert.equal(cards().length, 1);
	const stored = cards()[0];
	assert.match(stored.textContent, /1\.10\.0/);
	assert.doesNotMatch(stored.textContent, /2\.0\.0/);
	await click(stored, "Examiner la version");
	await click(stored, "Examiner l’installation");
	assert.equal((await read()).design.plugins![0].version, "1.0.0");
	await click(bar, "Mettre à jour en pause");
	assert.equal((await read()).design.plugins![0].version, "1.10.0");
	await manager();
	await click(panel, "Catalogue local");
	const history = cards().find(s => s.textContent.includes("Historique · Version antérieure"))!;
	await click(history, "Examiner la version");
	assert.match(history.textContent, /Retour de 1.10.0 à 1.0.0/);
	await click(history, "Examiner le retour à cette version");
	await click(bar, "Rétablir en pause");
	const restored = await read();
	assert.equal(restored.design.plugins![0].version, "1.0.0");
	assert.deepEqual(restored.values, { "speech-panel.subject": "Private value" });
	assert.deepEqual(restored.grants, []);
	await manager();
	await click(panel, "Conserver cette version");
	assert.equal((await read()).catalog?.packages.length, 3);
	await click(panel, "Retirer du catalogue");
	assert.equal((await read()).catalog?.packages.length, 2);
	await click(panel, "Importer ou mettre à jour");
	enter(fieldFor(panel, "Manifeste de l’extension"), JSON.stringify(pluginManifest("3.0.0")));
	await click(panel, "Conserver cette version");
	assert.equal((await read()).catalog?.packages.at(-1)?.version, "3.0.0");
	assert.equal((await read()).design.plugins![0].version, "1.0.0");
	assert.deepEqual(commands(), []);
});

it("Studio reviews proposed settings in the conversation without sending the current preferences", async () => {
	const pack = { ...pluginManifest(), widgets: [{ id: "speech-panel", title: "Read", slot: "floating", body: { kind: "stack", children: [
		{ kind: "choice", label: "Tone", key: "tone", items: ["Private choice", "Serious"], preference: "panel" },
		{ kind: "check", label: "Show", key: "on", initial: true, preference: "both" },
		{ kind: "text", text: "Tone {{local.tone}}" },
	] } }] };
	const { p, owner, home, read, commands } = await open(installPlugin(blankDesign(), pack));
	const message = p.element("message"), panel = p.element("panel-studio"), card = p.element("studio-test");
	enter(message, "Keep");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Extensions");
	enter(fieldFor(panel, "Tone"), "Serious");
	await click(panel, "Régler avec l’IA");
	assert.match(panel.textContent, /Enregistre tes modifications/);
	assert.equal(message.value, "Keep");
	enter(fieldFor(panel, "Tone"), "Private choice");
	await click(panel, "Enregistrer mes préférences");
	await until(() => panel.textContent.includes("Préférences enregistrées"));
	await click(panel, "Régler avec l’IA");
	assert.match(message.value, /^Keep\n\n.*plugin_help.*inspect.*speech.*1\.0\.0.*manage_plugin.*configure/);
	assert.doesNotMatch(message.value, /Private choice|Serious/);
	const ask = (value: number | null) => owner.exchange(home, { action: "manage_plugin", changes: {
		id: pack.id, version: pack.version, operation: "configure", settings: [
			{ key: "speech-panel.tone", value }, { key: "speech-panel.on", value: false },
		],
	} }, () => p.event({ type: "studio_test", trial: owner.trial }));
	const dismiss = ask(null);
	assert.match(byTag(card, "ul")[0].textContent, /Par défaut · Private choice/);
	await click(card, "Refuser la demande");
	assert.deepEqual(await dismiss, { status: "declined" });
	const accept = ask(2);
	const summary = byTag(card, "ul")[0].textContent;
	assert.match(summary, /Read · Tone.*Serious/);
	assert.match(summary, /Read · Show.*Non/);
	assert.doesNotMatch(summary, /Private choice/);
	assert.deepEqual((await read()).values, { "speech-panel.tone": "Private choice" });
	await click(card, "Appliquer ces préférences et répondre");
	assert.deepEqual(await accept, { status: "configured", id: "speech", version: "1.0.0", count: 2 });
	await until(() => card.hidden);
	assert.deepEqual((await read()).values, { "speech-panel.tone": "Serious", "speech-panel.on": false });
	assert.equal(p.element("studio-floating").children.length, 0);
	assert.deepEqual(commands(), []);
});

it("Studio switches one extension widget from the GUI and from a separate reviewed request", async () => {
	const pack = pluginManifest();
	const { p, owner, home, read, commands } = await open(installPlugin(blankDesign(), pack));
	const panel = p.element("panel-studio"), floating = p.element("studio-floating");
	p.element("studio-home").onclick!();
	await wait();
	await click(panel, "Extensions");
	await click(panel, "Autoriser et activer");
	await until(() => !!floating.children.length);
	await click(panel, "Suspendre « Read · speech-panel »");
	await until(() => !floating.children.length);
	assert.deepEqual((await read()).grants, ["speech"]);
	assert.deepEqual((await read()).switches, { "speech-panel": false });
	await click(panel, "Bilan local");
	assert.match(panel.textContent, /Widgets montés 0\/1/);
	assert.match(panel.textContent, /Suspendu/);
	await click(panel, "Activer « Read · speech-panel »");
	await until(() => !!floating.children.length);
	assert.equal((await read()).switches, undefined);
	p.element("settings-close").onclick!();
	await wait();
	const bar = p.element("studio-test");
	const ask = (operation: string, widget = "speech-panel") => owner.exchange(home, { action: "manage_plugin", changes: {
		id: pack.id, version: pack.version, operation, widget,
	} }, () => p.event({ type: "studio_test", trial: owner.trial }));
	assert.throws(() => ask("pause_widget", "absent"));
	assert.throws(() => ask("pause"));
	const pause = ask("pause_widget");
	assert.match(bar.textContent, /Read · speech-panel/);
	assert.ok(floating.children.length);
	await click(bar, "Suspendre ce widget et répondre");
	assert.deepEqual(await pause, { status: "paused", widget: "speech-panel", id: pack.id, version: pack.version, active: true });
	await until(() => !floating.children.length);
	const resume = ask("enable_widget");
	await click(bar, "Activer ce widget et répondre");
	assert.deepEqual(await resume, { status: "enabled", widget: "speech-panel", id: pack.id, version: pack.version, active: true });
	await until(() => !!floating.children.length);
	assert.deepEqual(commands(), []);
});

it("Studio Creator can request a reviewed install and verify the actual window only after a separate click", async () => {
	const components = componentBrowser();
	const { p, owner, home, commands, read } = await open(blankDesign(), false, components);
	const bar = p.element("studio-test"), message = p.element("message");
	const bundle = { ...pluginManifest(), widgets: [{ id: "stage", slot: "floating", title: "Stage", body: {
		kind: "component", key: "demo", label: "Display", script: "return h('text',null,'ok')",
	} }] };
	const ask = (operation: string) => owner.exchange(home, { action: "manage_plugin", changes: {
		id: bundle.id, version: bundle.version, operation,
	} }, () => p.event({ type: "studio_test", trial: owner.trial }));
	enter(message, "Confidential text");
	owner.request(home, { action: "propose_plugin", changes: bundle });
	p.event({ type: "studio", proposal: owner.proposal });
	const installing = ask("install");
	assert.equal((await read()).revision, 0);
	await click(bar, "Voir cette proposition");
	await click(bar, "Installer, autoriser et répondre");
	assert.deepEqual(await installing, { status: "installed", id: bundle.id, version: bundle.version, active: true });
	const floating = p.element("studio-floating");
	await until(() => !!floating.children.length && bar.hidden);
	assert.equal(components.calls.length, 0);
	await click(floating, "Activer");
	await until(() => tree(floating).some(node => node.getAttribute("class") === "sc-output" && node.textContent === "ok"));
	const panel = p.element("panel-studio");
	p.element("studio-home").onclick!();
	await wait();
	await click(panel, "Extensions");
	await click(panel, "Bilan local");
	assert.match(panel.textContent, /Composants prêts 1\/1 · Échecs 0/);
	assert.doesNotMatch(panel.textContent, /Confidential text/);
	assert.equal(owner.trial, undefined);
	p.element("settings-close").onclick!(); await wait();
	const checking = ask("verify");
	assert.ok(find(bar, "Partager ce bilan").disabled);
	await click(bar, "Relever l’état");
	assert.match(bar.textContent, /Widgets montés 1\/1 · Rendus réussis 1\/1 · Échecs 0/);
	assert.ok(owner.trial);
	const rendered = tree(floating).find(n => n.getAttribute("class")?.includes("studio-widget"))!;
	Object.assign(rendered, { getClientRects: () => [] });
	await click(bar, "Partager ce bilan");
	assert.ok(owner.trial);
	assert.match(bar.textContent, /L’affichage a changé/);
	assert.ok(find(bar, "Partager ce bilan").disabled);
	await click(bar, "Relever l’état");
	assert.match(bar.textContent, /Affichés 0\/1/);
	await click(bar, "Partager ce bilan");
	assert.deepEqual(await checking, { status: "verified", id: bundle.id, version: bundle.version,
		active: true, mounted: 1, visible: 0, ready: 1, failed: 0 });
	const pausing = ask("pause");
	await click(bar, "Suspendre et répondre");
	await pausing;
	await until(() => !floating.children.length);
	const givingUp = ask("remove");
	await click(bar, "Refuser la demande");
	assert.deepEqual(await givingUp, { status: "declined" });
	assert.equal((await read()).design.plugins?.length, 1);
	assert.equal(message.value, "Confidential text");
	assert.deepEqual(commands(), []);
});

it("Studio follows a synthetic scenario with memory and rejects actions absent from the last view", async () => {
	const components = componentBrowser();
	const { p, owner, home, commands, read } = await open(blankDesign(), false, components);
	const bar = p.element("studio-test");
	const script =
		"if(event===null) state.ignored=true; else if(state.ignored) throw Error('render memory');" +
		"if(selection!==null) return selection.toUpperCase();" +
		"if(event==='copies'||event==='double') state[event]=value;" +
		"const n=state.copies??2; return h('stack',null," +
		"h('slider',{key:'copies',label:'Copies',min:1,max:10,initial:n})," +
		"h('check',{key:'double',label:'Double',initial:!!state.double})," +
		"h('button',{transform:'upper'},'Upper')," +
		"h('stat',{label:'Total'},state.double?n*2:n))";
	const run = async (scenario: unknown[]) => {
		const pending = owner.exchange(home, { action: "test_plugin", changes: {
			...pluginManifest(), widgets: [{ id: "events", slot: "floating", title: "Events", body: {
				kind: "component", key: "test", label: "Test", inputs: ["selection"], script, scenario,
			} }],
		} }, () => p.event({ type: "studio_test", trial: owner.trial }));
		assert.match(bar.textContent, /Scénario de test/);
		await click(bar, "Tester et répondre à l’IA");
		return pending;
	};
	const start = { event: "copies", value: 4, expect: "4" };
	enter(p.element("message"), "Never use my text.");
	assert.deepEqual(await run([start, { event: "double", value: true, expect: "8" }, { event: "upper", expect: "ABC" },
		{ event: "copies", value: 5, expect: "10" }]), { status: "passed" });
	assert.equal(components.calls.length, 5);
	assert.doesNotMatch(JSON.stringify(components.calls.map(call => call.input)), /Never use/);
	assert.deepEqual(await run([start, { event: "double", value: true, expect: "unexpected" }]),
		{ status: "failed", component: 1, gesture: 2, problem: "expectation" });
	for (const invalid of [{ event: "unknown" }, { event: "copies", value: 11 }, { event: "double", value: false }, { event: "upper", value: "private" }])
		assert.deepEqual(await run([invalid]), { status: "failed", component: 1, gesture: 1, problem: "event" });
	assert.equal(p.element("message").value, "Never use my text.");
	assert.deepEqual((await read()).design, blankDesign());
	assert.deepEqual(commands(), []);
});

it("Studio lets a user author, run and fix a sequence in the widget editor", async () => {
	const components = componentBrowser();
	const script = "if(event==='next') state.n=(state.n??0)+1; return h('row',null,h('button',{event:'next'},'Next'),h('text',null,String(state.n??0)))";
	const { p, read } = await open(compose(blankDesign(), { widgets: [{ id: "counter", title: "Count", slot: "composer", body: {
		kind: "component", key: "number", label: "Clicks", script,
	} }] }), false, components);
	const panel = p.element("panel-studio");
	await click(p.element("studio-composer"), "Modifier le widget « Count »");
	await click(panel, "Ajouter une étape");
	enter(fieldFor(panel, "Texte exact attendu 1 (facultatif)"), "1");
	await click(panel, "Ajouter une étape");
	enter(fieldFor(panel, "Texte exact attendu 2 (facultatif)"), "0");
	assert.equal(components.calls.length, 0);
	await click(panel, "Tester ce composant en isolation");
	await until(() => panel.textContent.includes("Étape 2"));
	assert.deepEqual((await read()).values, {});
	enter(fieldFor(panel, "Texte exact attendu 2 (facultatif)"), "2");
	assert.doesNotMatch(panel.textContent, /Étape 2/);
	await click(panel, "Tester ce composant en isolation");
	await until(() => panel.textContent.includes("Test réussi"));
	assert.equal(components.calls.length, 6);
	await click(panel, "Aperçu");
	await click(p.element("studio-bar"), "Appliquer");
	assert.deepEqual((await read()).design.widgets[0].body.scenario, [{ event: "next", expect: "1" }, { event: "next", expect: "2" }]);
	assert.deepEqual((await read()).values, {});
});

it("Studio Creator asks before running a program and reports only a validated test receipt", async () => {
	const components = componentBrowser();
	const { p, owner, home, commands, read } = await open(blankDesign(), false, components);
	const bar = p.element("studio-test"), message = p.element("message");
	const test = (script: string) => owner.exchange(home, { action: "test_plugin", changes: {
		...pluginManifest(), widgets: [{ id: "events", slot: "floating", title: "Events", body: {
			kind: "component", key: "test", label: "Test", inputs: ["words"], script,
		} }],
	} }, () => p.event({ type: "studio_test", trial: owner.trial }));
	enter(message, "Confidential text");
	const script = "if(event==='watch') throw Error('private-detail');\nreturn h('button',{event:'watch'},'Watch')";
	const first = test(script);
	assert.equal(components.calls.length, 0);
	assert.ok(!bar.hidden);
	const cancelled = find(bar, "Tester et répondre à l’IA");
	await click(bar, "Refuser le test");
	assert.deepEqual(await first, { status: "declined" });
	assert.ok(bar.hidden);
	const broken = test(script);
	cancelled.onclick!(); await wait();
	assert.equal(components.calls.length, 0);
	await click(bar, "Tester et répondre à l’IA");
	const report = await broken as Record<string, unknown>;
	assert.deepEqual({ ...report, line: undefined }, { status: "failed", component: 1, problem: "failed", gesture: 1, line: undefined });
	assert.doesNotMatch(JSON.stringify(report), /Confidential|private-detail|Watch/);
	assert.ok(bar.hidden);
	const fixed = test("return h('text',null,data.words)");
	await click(bar, "Tester et répondre à l’IA");
	assert.deepEqual(await fixed, { status: "passed" });
	assert.equal(components.calls.length, 3);
	assert.equal(message.value, "Confidential text");
	assert.equal(owner.proposal, undefined);
	assert.deepEqual((await read()).design, blankDesign());
	assert.deepEqual(commands(), []);
});

it("Studio plugins test events and transforms before granting any live input or sending code", async () => {
	const components = componentBrowser();
	const { p, propose, commands, read } = await open(blankDesign(), false, components);
	const bar = p.element("studio-bar"), message = p.element("message");
	const proposal = (script: string) => installPlugin(blankDesign(), {
		...pluginManifest(), widgets: [{ id: "events", slot: "floating", title: "Events", body: { kind: "stack", children: [
			{ kind: "checklist", label: "Items", key: "items" },
			{ kind: "slider", label: "Goal", key: "goal", min: 1, max: 10 },
			{ kind: "component", key: "test", label: "Test", inputs: ["words", "local.items", "local.goal", "selection"], script },
		] } }],
	});
	enter(message, "Confidential text");
	const script = "if(!Array.isArray(local.items)||typeof local.goal!=='number') throw Error('bad types');\n" +
		"if(selection!==null) return selection.toUpperCase();\n" +
		"if(event==='watch') throw Error('private-detail');\n" +
		"return h('row',null,h('button',{transform:'upper'},'Upper'),h('button',{event:'watch'},'Watch'))";
	propose(proposal(script));
	await click(bar, "Aperçu");
	assert.equal(components.calls.length, 0);
	await click(bar, "Tester en isolation");
	await until(() => bar.textContent.includes("Joindre la source et le diagnostic"));
	assert.equal(components.calls.length, 3);
	assert.equal((components.calls[1].input as { selection: string }).selection, "abc");
	assert.doesNotMatch(JSON.stringify(components.calls.map(c => c.input)), /Confidential/);
	assert.doesNotMatch(tree(bar).find(e => e.className === "sp-error")!.textContent, /private-detail/);
	assert.equal(message.value, "Confidential text");
	assert.equal(p.element("studio-floating").children.length, 0);
	await click(bar, "Joindre la source et le diagnostic");
	assert.match(message.value, /^Confidential text\n\n.*propose_plugin.*erreur/);
	assert.ok(message.value.includes("private-detail"));
	propose(proposal(script.replace("throw Error('private-detail')", "state.visits=1")), 2);
	await click(bar, "Aperçu");
	await click(bar, "Tester en isolation");
	await until(() => bar.textContent.includes("Vérification réussie"));
	assert.equal(components.calls.length, 6);
	assert.deepEqual((await read()).design, blankDesign());
	assert.deepEqual(commands(), []);
});

it("Studio plugins discard a late trial result if a different proposal arrives", async () => {
	const components = componentBrowser();
	const { p, propose, commands } = await open(blankDesign(), false, components);
	const bar = p.element("studio-bar");
	const { featuredPlugins } = await p.module("studio-plugins.js") as { featuredPlugins(): unknown[] };
	propose(installPlugin(blankDesign(), featuredPlugins()[2]));
	await click(bar, "Aperçu");
	components.hold();
	await click(bar, "Tester en isolation");
	await until(() => components.held());
	propose(installPlugin(blankDesign(), pluginManifest()), 2);
	await click(bar, "Aperçu");
	components.release();
	await wait();
	assert.match(bar.textContent, /Speech/);
	assert.doesNotMatch(bar.textContent, /Vérification réussie|Joindre la source/);
	assert.deepEqual(commands(), []);
});

it("Studio plugins expose separate layout owners and flag new capabilities before an update", async () => {
	const initial = compose(blankDesign(), { composer: { rows: [["editor"], ["send"]] } });
	const first = installPlugin(initial, { ...pluginManifest(), composer: { rows: [["editor"], ["model", "send"]] } });
	const second = installPlugin(first, { ...pluginManifest(), id: "another", name: "Other", widgets: [
		{ id: "scope", slot: "workshop", title: "Test", body: { kind: "text", text: "Other" } },
	] });
	const { p, read, commands } = await open(second);
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Extensions");
	const search = fieldFor(panel, "Rechercher une extension ou un widget");
	enter(search, "other");
	const results = byTag(panel, "section").filter(section => section !== panel && !section.hidden);
	assert.equal(results.length, 1);
	assert.ok(results.some(section => section.textContent.includes("Other")));
	assert.ok(results.every(section => !section.textContent.includes("Speech")));
	enter(search, "");
	await click(panel, "Autoriser et activer");
	await until(() => panel.textContent.includes("Mettre en pause"));
	await click(panel, "Modifier le composeur");
	const owner = () => fieldFor(panel, "Disposition à modifier");
	assert.equal(owner().value, "speech");
	enter(owner(), "");
	assert.match(panel.textContent, /Speech contrôle/);
	enter(owner(), "speech");
	await click(panel, "Mode écriture");
	await click(panel, "Aperçu");
	assert.match(bar.textContent, /Nouvel accès/);
	await click(bar, "Autoriser dans l’aperçu");
	assert.equal(p.element("studio-deck").children.length, 3);
	await click(p.element("studio-switch"), "Modifier le composeur");
	assert.equal(owner().value, "speech");
	const modal = await p.module("settings-modal.js") as { closeSettings(): void };
	modal.closeSettings();
	await click(bar, "Mettre à jour en pause");
	const after = await read();
	assert.deepEqual(after.design.composer, initial.composer);
	assert.equal(after.design.plugins![0].composer?.rows.length, 3);
	assert.deepEqual(after.grants, []);
	await click(bar, "Gérer les extensions");
	await click(panel, "Préparer une nouvelle version");
	const raw = fieldFor(panel, "Manifeste de l’extension");
	const next = checkedPlugin(JSON.parse(raw.value));
	assert.equal(next.version, "1.0.1");
	next.widgets[0].body = { kind: "button", action: "native", target: "model", label: "Pick" };
	enter(raw, JSON.stringify(next));
	await click(panel, "Examiner l’installation");
	assert.match(bar.textContent, /1\.0\.0 → 1\.0\.1/);
	assert.match(bar.textContent, /Nouvel accès · Choisir le modèle/);
	await click(bar, "Écarter");
	assert.equal((await read()).design.plugins![0].version, "1.0.0");
	assert.deepEqual(commands(), []);
});

it("Studio plugins limit navigation choices to their own views and duplicate linked views into a personal copy", async () => {
	const base = compose(blankDesign(), { widgets: [{ title: "Personal", slot: "page", id: "personal", body: { kind: "text", text: "Hello" } }] });
	const design = installPlugin(base, { ...pluginManifest(), widgets: [
		{ title: "Navigator", slot: "composer", id: "nav", body: { kind: "button", label: "Open", action: "view", target: "notes" } },
		{ title: "Linked", slot: "view", id: "notes", body: { kind: "note", key: "text", label: "Notes" } },
	] });
	const { p, read, commands } = await open(design);
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	const card = () => fieldFor(panel, "Widget « Navigator »");
	const destinations = () => byTag(fieldFor(panel, "Destination"), "option").map(o => o.getAttribute("value"));
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Widgets");
	await click(card(), "Modifier");
	assert.deepEqual(destinations(), ["notes"]);
	await click(panel, "Widgets");
	await click(card(), "Dupliquer");
	assert.deepEqual(destinations(), ["personal", "notes-2"]);
	assert.equal(fieldFor(panel, "Destination").value, "notes-2");
	await click(panel, "Aperçu");
	await click(p.element("studio-composer"), "Open");
	assert.ok(fieldFor(p.element("studio-view"), "Notes"));
	await click(bar, "Écarter");
	assert.deepEqual((await read()).design, design);
	assert.deepEqual(commands(), []);
});

it("Studio plugins can package an existing widget and share a portable file without local notes", async () => {
	const design = compose(blankDesign(), { widgets: [{ id: "memo", title: "Memo", slot: "composer", body: { kind: "note", key: "notes", label: "Notes" } }] });
	const { p, commands, read } = await open(design);
	const bar = p.element("studio-bar"), panel = p.element("panel-studio");
	enter(byTag(p.element("studio-composer"), "textarea")[0], "Private");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Extensions");
	await click(panel, "Créer avec mes widgets");
	enter(fieldFor(panel, "Identifiant en minuscules"), "diary");
	enter(fieldFor(panel, "Nom de l’extension"), "Journal");
	enter(fieldFor(panel, "Description"), "Notes for today");
	enter(fieldFor(panel, "Memo"), "on");
	await click(panel, "Préparer le manifeste");
	const json = fieldFor(panel, "Manifeste de l’extension").value;
	assert.doesNotMatch(json, /Private/);
	assert.equal(checkedPlugin(JSON.parse(json)).id, "diary");
	await click(panel, "Examiner l’installation");
	await click(bar, "Installer en pause");
	assert.equal((await read()).design.plugins?.[0].id, "diary");
	assert.deepEqual(commands(), []);
});

const jsWidget = (script: string) => compose(blankDesign(), { widgets: [{
	id: "logic", slot: "composer", title: "Test", body: { kind: "stack", children: [
		{ kind: "field", label: "Topic", key: "topic" }, { kind: "field", label: "Private", key: "private" },
		{ kind: "component", key: "card", label: "Clicker", inputs: ["words", "local.topic"], script },
	] },
}] });
const clicker = [
	"if(event === 'up') state.score = (state.score ?? 0) + 2;",
	"return h('stack',null,",
	" h('stat',{label:'Total'},state.score ?? 0),",
	" h('text',null,'Count=',data.words ?? 0,' Topic=',local.topic,' {{local.private}}'),",
	" h('button',{event:'up'},'Up'),",
	" h('button',{insert:'Add '+local.topic},'Append'));",
].join("\n");

it("Studio switches live branches using Boolean context conditions without rebuilding controls", async () => {
	const when = { key: "{{empty}}", equals: false };
	const design = compose(blankDesign(), { widgets: [
		{ id: "host", title: "Context", slot: "composer", body: { kind: "outlet", label: "Alternatives", first: true, entries: [
			{ widget: "state", when: { key: "{{running}}", equals: true } }, { widget: "notes", when }, { widget: "intro" },
		] } },
		{ id: "state", title: "Running", slot: "composer", body: { kind: "text", text: "In progress" } },
		{ id: "intro", title: "Start", slot: "composer", body: { kind: "text", text: "Suggestions" } },
		{ id: "notes", title: "Personal", slot: "composer", body: { kind: "field", label: "Memo", key: "memo" } },
	] });
	const { p, commands } = await open(design);
	const { studioFacts, studioDraft } = await p.module("studio-data.js") as {
		studioFacts(data: object): void; studioDraft(text: string, attachments: number): void;
	};
	const area = fieldFor(p.element("studio-composer"), "Alternatives");
	const displayed = () => area.children.map(child => !child.hidden);
	studioDraft("", 0); await wait();
	assert.deepEqual(displayed(), [false, false, true]);
	enter(p.element("message"), "Body"); await wait();
	assert.deepEqual(displayed(), [false, true, false]);
	const input = fieldFor(area, "Memo");
	enter(input, "Saved");
	studioFacts({ since: 500 }); await wait();
	assert.deepEqual(displayed(), [true, false, false]);
	studioFacts({ since: undefined }); studioDraft("", 1); await wait();
	assert.deepEqual(displayed(), [false, true, false]);
	assert.equal(fieldFor(area, "Memo"), input);
	assert.equal(input.value, "Saved");
	assert.deepEqual(commands(), []);
});

it("Studio sets, edits and removes a responsive display condition using only the GUI", async () => {
	const design = compose(blankDesign(), { widgets: [{ id: "helper", title: "Helper", slot: "sidebar", body: { kind: "text", text: "Here" } }] });
	const { p, read } = await open(design);
	const panel = p.element("panel-studio"), bar = p.element("studio-bar"), side = p.element("studio-sidebar");
	await click(side, "Modifier le widget « Helper »");
	await click(panel, "Afficher sous condition");
	const change = (key: string) => enter(fieldFor(panel, "Contexte d’affichage"), key);
	change("wide");
	assert.equal(fieldFor(panel, "Contexte d’affichage").value, "wide");
	change("empty");
	change("");
	assert.equal(fieldFor(panel, "Valeur de référence").value, "1");
	change("narrow");
	await click(panel, "Aperçu");
	await click(bar, "Appliquer");
	assert.deepEqual((await read()).design.widgets[0].body.when, { key: "{{narrow}}", equals: true });
	assert.equal(byTag(side, "section").some(s => s.hidden && s.textContent === "Here"), true);
	await click(side, "Modifier le widget « Helper »");
	await click(panel, "Retirer la condition");
	await click(panel, "Aperçu");
	await click(bar, "Appliquer");
	assert.equal((await read()).design.widgets[0].body.when, undefined);
});

it("Studio conditionally embeds live widgets once, keeps their inputs and filters hidden shortcuts", async () => {
	const design = compose(blankDesign(), { widgets: [
		{ id: "detail", title: "Details", slot: "floating", body: { kind: "stack", children: [
			{ kind: "note", key: "memo", label: "Memo" },
			{ kind: "button", action: "insert", shortcut: "term", text: "Details {{local.memo}}", label: "Detail" },
		] } },
		{ id: "tips", title: "Tips", slot: "sidebar", body: { kind: "button", action: "insert", shortcut: "term", text: "Intro", label: "Tip" } },
		{ id: "host", title: "Host", slot: "composer", body: { kind: "stack", children: [
			{ kind: "check", label: "More", key: "more" },
			{ kind: "outlet", label: "Area", first: true, entries: [{ widget: "detail", when: { key: "more", equals: true } }, { widget: "tips" }] },
		] } },
	] });
	const { p, commands } = await open(design);
	const slot = p.element("studio-composer"), sidebar = p.element("studio-sidebar"), floating = p.element("studio-floating");
	assert.equal(sidebar.children.length + floating.children.length, 0);
	const area = fieldFor(slot, "Area"), [detail, tips] = area.children;
	assert.equal(detail.hidden, true);
	assert.equal(tips.hidden, false);
	const message = p.element("message"), list = p.element("studio-shortcuts");
	enter(message, "//term");
	assert.equal(byTag(list, "button").length, 1);
	assert.match(list.textContent, /Tip/);
	await click(slot, "More");
	assert.equal(detail.hidden, false);
	assert.equal(tips.hidden, true);
	// A choice opened before the switch cannot invoke the hidden fallback.
	snippetKeys(message)("Tab");
	assert.equal(message.value, "//term");
	const memo = fieldFor(detail, "Memo");
	enter(memo, "Keep");
	await click(slot, "More");
	await click(slot, "More");
	assert.equal(fieldFor(detail, "Memo"), memo);
	enter(message, "See //term");
	assert.equal(byTag(list, "button").length, 1);
	assert.equal(snippetKeys(message)("Tab"), true);
	assert.equal(message.value, "See Details Keep");
	assert.deepEqual(commands(), []);
	const disabled = await open(compose(design, { widgets: [{ id: "host", enabled: false }] }));
	for (const id of ["composer", "sidebar", "floating"]) assert.equal(disabled.p.element("studio-" + id).children.length, 0);
	enter(disabled.p.element("message"), "//term");
	assert.equal(byTag(disabled.p.element("studio-shortcuts"), "button").length, 0);
});

it("Studio counts focus and break intervals across suspension without automatically starting one", async ctx => {
	const design = compose(blankDesign(), { widgets: [{ id: "pomo", title: "Focus", slot: "floating",
		body: { kind: "timer", label: "Pomodoro", key: "timer", minutes: 25, rest: 5, rounds: 2 } }] });
	const { p, read, commands } = await open(design);
	const { updateWidgets } = await p.module("studio-widgets.js") as { updateWidgets(): void };
	const area = p.element("studio-floating");
	let now = Date.now();
	ctx.mock.method(Date, "now", () => now);
	const tick = (seconds: number) => { now += seconds * 1000; updateWidgets(); };
	assert.match(area.textContent, /Concentration · 1\/2.*25:00/);
	await click(area, "Démarrer");
	tick(60);
	assert.match(area.textContent, /24:00/);
	await click(area, "Pause");
	tick(3600);
	assert.match(area.textContent, /24:00/);
	await click(area, "Reprendre");
	tick(-300);
	assert.match(area.textContent, /24:00/);
	tick(3600);
	assert.match(area.textContent, /Concentration · 1\/2.*00:00/);
	await click(area, "Démarrer la pause");
	assert.match(area.textContent, /Pause · 1\/1.*05:00/);
	tick(300);
	await click(area, "Démarrer la séance");
	assert.match(area.textContent, /Concentration · 2\/2.*25:00/);
	tick(1501);
	assert.match(area.textContent, /Série terminée.*00:00/);
	await click(area, "Nouvelle série");
	tick(31);
	assert.match(area.textContent, /24:29/);
	await click(area, "Passer à la pause");
	tick(60);
	assert.match(area.textContent, /05:00/);
	await click(area, "Passer la pause");
	assert.match(area.textContent, /Concentration · 2\/2.*25:00/);
	await click(area, "Réinitialiser");
	assert.match(area.textContent, /Concentration · 1\/2.*25:00/);
	assert.deepEqual((await read()).values["pomo.timer"], { phase: 0, seconds: 1500, until: 0 });
	assert.deepEqual(commands(), []);
});

it("Studio edits a simple timer into a custom series and back with native settings", async () => {
	const design = compose(blankDesign(), { widgets: [{ id: "pomo", title: "Focus", slot: "composer",
		body: { kind: "timer", label: "Pomodoro", key: "timer", minutes: 25 } }] });
	const { p, read } = await open(design);
	const slot = p.element("studio-composer"), panel = p.element("panel-studio"), bar = p.element("studio-bar");
	await click(slot, "Démarrer");
	await click(slot, "Pause");
	await click(slot, "Modifier le widget « Focus »");
	enter(fieldFor(panel, "Alterner travail et pauses"), "on");
	enter(fieldFor(panel, "Nombre de séances (2 à 12)"), "3");
	enter(fieldFor(panel, "Pause en minutes (1 à 240)"), "8");
	await click(panel, "Aperçu");
	await click(slot, "Passer à la pause");
	assert.match(slot.textContent, /Pause · 1\/2.*08:00/);
	await click(bar, "Appliquer");
	const body = (await read()).design.widgets[0].body;
	assert.equal(body.rest, 8);
	assert.equal(body.rounds, 3);
	assert.equal((await read()).values["pomo.timer"], undefined);
	await click(slot, "Modifier le widget « Focus »");
	enter(fieldFor(panel, "Alterner travail et pauses"), "off");
	await click(panel, "Aperçu");
	await click(bar, "Appliquer");
	assert.equal((await read()).design.widgets[0].body.rest, undefined);
	assert.equal((await read()).design.widgets[0].body.rounds, undefined);
	assert.doesNotMatch(slot.textContent, /Passer à la pause/);
});

it("Studio commits a pane resize on release, supports the keyboard and leaves both inputs in place", async () => {
	const design = compose(blankDesign(), { widgets: [{ id: "pair", title: "Work", slot: "composer", body: {
		kind: "split", label: "Panels", key: "ratio", initial: 55, children: [
			{ kind: "field", label: "Left", key: "text" }, { kind: "text", text: "Width {{local.ratio}}" },
		],
	} }] });
	const { p, read, commands } = await open(design);
	const slot = p.element("studio-composer");
	const pointer = { pointerId: 7, button: 0, clientX: 550, preventDefault() {} };
	const separator = byTag(slot, "div").find(n => n.getAttribute("role") === "separator")! as ElementDouble &
		Record<"onpointerdown" | "onpointermove" | "onpointerup" | "onpointercancel" | "onlostpointercapture", (e: typeof pointer) => void>;
	const field = fieldFor(slot, "Left");
	enter(field, "Keep");
	const width = () => separator.getAttribute("aria-valuenow");
	assert.equal(width(), "55");
	const captured: number[] = [];
	Object.assign(separator, { setPointerCapture: (id: number) => captured.push(id) });
	Object.assign(separator.parentElement!, { getBoundingClientRect: () => ({ width: 1000 }) });
	for (const end of ["escape", "cancel", "lost", "release"]) {
		separator.onpointerdown(pointer);
		separator.onpointermove({ ...pointer, clientX: 720 });
		assert.equal(width(), "72");
		assert.match(slot.textContent, /Width 55/);
		separator.onpointerup({ ...pointer, pointerId: 9 });
		if (end === "escape") separator.onkeydown!(keyOf("Escape"));
		if (end === "cancel") separator.onpointercancel(pointer);
		if (end === "lost") separator.onlostpointercapture(pointer);
		separator.onpointerup(pointer);
		await wait();
		const expected = end === "release" ? 72 : undefined;
		assert.equal(width(), String(expected ?? 55));
		assert.equal((await read()).values["pair.ratio"], expected);
	}
	assert.deepEqual(captured, [7, 7, 7, 7]);
	for (const [key, expected] of [["ArrowRight", 73], ["End", 80], ["ArrowRight", 80], ["ArrowLeft", 79], ["Home", 20], ["Enter", 55]] as const) {
		separator.onkeydown!(keyOf(key));
		await wait();
		assert.equal((await read()).values["pair.ratio"], expected);
		assert.match(slot.textContent, new RegExp("Width " + expected));
	}
	assert.equal(fieldFor(slot, "Left"), field);
	assert.equal(field.value, "Keep");
	assert.deepEqual(commands(), []);
});

it("Studio groups existing personal widgets into a split or tabs and restores their original slots", async () => {
	for (const kind of ["split", "tabs"]) {
		const design = compose(blankDesign(), { widgets: [
			{ id: "first", title: "Notes", slot: "composer", body: { kind: "field", label: "Memo", key: "memo" } },
			{ id: "second", title: "Tasks", slot: "sidebar", body: { kind: "counter", key: "done", label: "Done" } },
			{ id: "board", title: "Board", slot: "view", body: { kind: "text", text: "Board" } },
		] });
		const { p, read } = await open(design);
		const slot = p.element("studio-composer"), panel = p.element("panel-studio"), bar = p.element("studio-bar");
		const openList = async () => { p.element("studio-home").onclick!(); await wait(); await click(panel, "Widgets"); };
		enter(fieldFor(slot, "Memo"), "Keep both widgets");
		await openList();
		assert.doesNotMatch(fieldFor(panel, "Premier widget").textContent, /Board/);
		enter(fieldFor(panel, "Deuxième widget"), "first");
		await click(panel, "Créer le groupe");
		assert.match(panel.textContent, /deux widgets différents/);
		enter(fieldFor(panel, "Deuxième widget"), "second");
		enter(fieldFor(panel, "Destination du groupe"), "composer");
		enter(fieldFor(panel, "Disposition du groupe"), kind);
		await click(panel, "Créer le groupe");
		if (kind === "split") enter(fieldFor(panel, "Largeur du premier volet en % (20 à 80)"), "60");
		await click(panel, "Aperçu");
		await click(bar, "Appliquer");
		assert.equal((await read()).design.widgets.find(w => w.id === "pair")!.body.kind, kind);
		assert.equal(fieldFor(slot, "Memo").value, "Keep both widgets");
		assert.equal(byTag(slot, "input").length, 1);
		if (kind === "split") assert.equal(byTag(slot, "div").find(e => e.getAttribute("role") === "separator")!.getAttribute("aria-valuenow"), "60");
		else { await click(slot, "Tasks"); await click(slot, "Notes"); }
		await openList();
		const group = byTag(panel, "section").find(n => n.getAttribute("aria-label")?.includes("Notes · Tasks"))!;
		await click(group, "Retirer");
		await click(panel, "Aperçu");
		await click(bar, "Appliquer");
		assert.equal(fieldFor(slot, "Memo").value, "Keep both widgets");
		assert.match(p.element("studio-sidebar").textContent, /Done/);
		assert.equal((await read()).design.widgets.length, 3);
	}
});

it("Studio adapts a public example from the gallery using only its public identifiers", async () => {
	const { p, owner, home, read, commands } = await open();
	const message = p.element("message"), panel = p.element("panel-studio");
	enter(message, "Keep this.");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Extensions");
	await click(panel, "Exemples");
	const { featuredPlugins } = await p.module("studio-plugins.js") as { featuredPlugins(): unknown[] };
	const samples = featuredPlugins().map(checkedPlugin);
	for (const item of samples) {
		const found = owner.exchange(home, { action: "plugin_examples", changes: { language: "fr", id: item.id } }) as { example: unknown };
		assert.deepEqual(found.example, item);
	}
	const card = tree(panel).find(n => n.getAttribute("class") === "se-card sp-card" && n.textContent.includes("sepia-cockpit"))!;
	await click(card, "Adapter avec l’IA");
	assert.match(message.value, /^Keep this\.\n\n.*plugin_examples.*sepia-cockpit.*language = fr.*propose_plugin/);
	assert.doesNotMatch(message.value, /return h\(|script:|data.words|sepia.plugin\/1/);
	assert.equal((await read()).revision, 0);
	assert.deepEqual(commands(), []);
});

it("Studio writing desk sends no notes to its live brief, snippets, saved values or other threads", async () => {
	const { p: examples } = await open();
	const { featuredPlugins } = await examples.module("studio-plugins.js") as { featuredPlugins(): unknown[] };
	const desk = featuredPlugins().map(checkedPlugin).find(bundle => bundle.id === "sepia-desk")!;
	const { p, commands, read } = await open(installPlugin(blankDesign(), desk));
	const bar = p.element("studio-deck"), panel = p.element("panel-studio"), view = p.element("studio-view"), message = p.element("message");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Extensions");
	await click(panel, "Autoriser et activer");
	await until(() => bar.textContent.includes("Cadrer le texte"));
	p.element("settings-close").onclick!(); await wait();
	const { composeFor } = await p.module("composer.js") as { composeFor(id: string): void };
	composeFor("writing-one");
	await click(bar, "Cadrer le texte");
	enter(fieldFor(view, "Sujet"), "Le retour des martinets");
	enter(fieldFor(view, "Pour qui écris-tu ?"), "Nos voisins");
	enter(fieldFor(view, "Format"), "Lettre");
	enter(fieldFor(view, "Notes personnelles"), "Rendez-vous privé");
	assert.match(view.textContent, /Sujet · Le retour des martinets\nPublic · Nos voisins\nFormat · Lettre/);
	await click(view, "Relecture");
	assert.match(view.textContent, /Vérifier les faits/);
	await click(bar, "Préparer le plan");
	assert.match(message.value, /^Prépare un plan[\s\S]*Le retour des martinets[\s\S]*Nos voisins[\s\S]*Lettre$/);
	assert.doesNotMatch(message.value, /Rendez-vous privé/);
	enter(message, "//texte");
	assert.equal(snippetKeys(message)("Tab"), true);
	assert.match(message.value, /^Rédige une première version[\s\S]*Le retour des martinets/);
	assert.doesNotMatch(message.value, /Rendez-vous privé/);
	composeFor("writing-two");
	await click(bar, "Cadrer le texte");
	assert.equal(fieldFor(view, "Notes personnelles").value, "");
	assert.equal(fieldFor(view, "Sujet").value, "");
	assert.doesNotMatch(view.textContent, /martinets|Nos voisins|Rendez-vous privé/);
	composeFor("writing-one");
	await click(bar, "Cadrer le texte");
	assert.equal(fieldFor(view, "Notes personnelles").value, "Rendez-vous privé");
	assert.doesNotMatch(JSON.stringify(await read()), /martinets|Nos voisins|Rendez-vous privé/);
	assert.deepEqual(commands(), []);
});

it("Studio moves an extension into a named slot and back without sharing inputs or pausing its guest", async () => {
	const { p: examples } = await open();
	const { featuredPlugins } = await examples.module("studio-plugins.js") as { featuredPlugins(): unknown[] };
	const [host, , , guest] = featuredPlugins();
	const { p, read, commands } = await open(installPlugin(installPlugin(blankDesign(), guest), host));
	const panel = p.element("panel-studio"), floating = p.element("studio-floating"), fallback = p.element("studio-workshop");
	const label = "Quel est votre objectif pour cette séance ?";
	const card = (id: string) => tree(panel).find(n => n.getAttribute("class") === "se-card sp-card" && n.textContent.includes(id))!;
	p.element("studio-home").onclick!();
	await wait();
	await click(panel, "Extensions");
	assert.match(card("sepia-intent").textContent, /intent-field rejoint sepia-focus.notes/);
	assert.match(card("Emplacement ouvert").textContent, /Emplacement ouvert · notes/);
	await click(card("sepia-intent"), "Autoriser et activer");
	await until(() => !!fallback.children.length);
	enter(fieldFor(fallback, label), "Stay local");
	await wait();
	await click(card("Emplacement ouvert"), "Autoriser et activer");
	await until(() => !!floating.children.length);
	assert.equal(fallback.children.length, 0);
	assert.equal(fieldFor(floating, label).value, "Stay local");
	await click(card("sepia-intent"), "Bilan local");
	assert.match(panel.textContent, /Cap de la séance intégré à Concentration/);
	assert.doesNotMatch(panel.textContent, /Stay local/);
	assert.equal(tree(floating).filter(n => n.getAttribute("aria-label") === label).length, 1);
	await click(card("Emplacement ouvert"), "Mettre en pause");
	await until(() => !floating.children.length);
	assert.equal(fieldFor(fallback, label).value, "Stay local");
	assert.deepEqual((await read()).grants, ["sepia-intent"]);
	assert.doesNotMatch(JSON.stringify((await read()).design), /Stay local/);
	assert.deepEqual(commands(), []);
});

it("Studio lets a personal widget choose an installed or a future host from the GUI", async () => {
	const pack = { ...pluginManifest(), widgets: [{ id: "stage", slot: "header", title: "Stage",
		body: { kind: "outlet", port: "notes", label: "Notes", entries: [] } }] };
	const { p, read } = await open(compose(installPlugin(blankDesign(), pack), { widgets: [
		{ id: "memo", title: "Memo", slot: "sidebar", body: { kind: "field", label: "Draft", key: "text" } },
	] }));
	const panel = p.element("panel-studio"), bar = p.element("studio-bar"), side = p.element("studio-sidebar");
	await click(side, "Modifier le widget « Memo »");
	const host = () => fieldFor(panel, "Emplacement d’accueil");
	assert.match(host().textContent, /Stage · speech.notes/);
	enter(host(), "*");
	enter(fieldFor(panel, "Identifiant de l’extension d’accueil"), "later");
	enter(fieldFor(panel, "Nom de l’emplacement"), "other");
	assert.doesNotMatch(fieldFor(panel, "Emplacement de repli").textContent, /Page|Vue/);
	enter(host(), "speech.notes");
	await click(panel, "Aperçu");
	await click(bar, "Appliquer");
	assert.deepEqual((await read()).design.widgets[1].mount, { plugin: "speech", port: "notes" });
	assert.ok(fieldFor(side, "Draft"));
	await click(side, "Modifier le widget « Memo »");
	enter(host(), "");
	await click(panel, "Aperçu");
	await click(bar, "Appliquer");
	assert.equal((await read()).design.widgets[1].mount, undefined);
});

it("Studio adds, edits and releases a widget slot in the graphical editor", async () => {
	const design = compose(blankDesign(), { widgets: [
		{ id: "shell", title: "Home", slot: "composer", body: { kind: "text", text: "Start" } },
		{ id: "memo", title: "Notes", slot: "sidebar", body: { kind: "field", label: "Draft", key: "text" } },
		{ id: "page", title: "Page", slot: "page", body: { kind: "text", text: "Global" } },
	] });
	const { p, read } = await open(design);
	const slot = p.element("studio-composer"), panel = p.element("panel-studio"), bar = p.element("studio-bar");
	enter(fieldFor(p.element("studio-sidebar"), "Draft"), "Keep me");
	await click(slot, "Modifier le widget « Home »");
	enter(fieldFor(panel, "Type de bloc"), "outlet");
	await click(panel, "Ajouter un bloc");
	assert.match(fieldFor(panel, "Widget à intégrer").textContent, /Notes/);
	assert.doesNotMatch(fieldFor(panel, "Widget à intégrer").textContent, /Page|Home/);
	await click(panel, "Intégrer le widget");
	enter(fieldFor(panel, "Afficher seulement le premier résultat"), "on");
	enter(fieldFor(panel, "Nom public de l’emplacement (facultatif)"), "more");
	await click(panel, "Modifier le widget intégré");
	assert.match(panel.textContent, /Notes intégré à Home/);
	await click(panel, "Aperçu");
	assert.equal(p.element("studio-sidebar").children.length, 0);
	await click(bar, "Appliquer");
	assert.equal(fieldFor(slot, "Draft").value, "Keep me");
	assert.equal((await read()).design.widgets[0].body.children![1].first, true);
	assert.equal((await read()).design.widgets[0].body.children![1].port, "more");
	await click(slot, "Modifier le widget « Notes »");
	await click(panel, "Rétablir l’emplacement initial");
	await click(panel, "Aperçu");
	await click(bar, "Appliquer");
	assert.equal(fieldFor(p.element("studio-sidebar"), "Draft").value, "Keep me");
	assert.doesNotMatch(slot.textContent, /Notes/);
});

it("Studio connects two widgets in the graphical editor and inserts the live field without sending", async () => {
	const design = compose(blankDesign(), { widgets: [
		{ id: "draft", title: "Shortcut", slot: "composer", body: { kind: "button", action: "insert", label: "Use", text: "Write ???" } },
		{ id: "form", title: "Notes", slot: "floating", body: { kind: "field", label: "Subject", key: "topic" } },
	] });
	const { p, commands, read } = await open(design);
	const slot = p.element("studio-composer"), panel = p.element("panel-studio"), note = p.element("studio-floating");
	enter(fieldFor(note, "Subject"), "Before preview");
	await click(slot, "Modifier le widget « Shortcut »");
	assert.match(fieldFor(panel, "Champ source").textContent, /Notes.*Subject.*form\.topic/);
	await click(panel, "Partager et relier le champ");
	assert.equal(fieldFor(panel, "Nom local de form.topic").value, "topic");
	assert.doesNotMatch(panel.textContent, /Before preview/);
	const text = byTag(panel, "textarea").find(field => field.value === "Write ???")!;
	text.setSelectionRange(6, 9);
	const choices = fieldFor(panel, "Donnée à insérer dans « Texte »");
	assert.match(choices.textContent, /Notes.*Subject.*\{\{local.topic\}\}/);
	enter(choices, "{{local.topic}}");
	await click(choices.parentElement!, "Insérer");
	await click(panel, "Aperçu");
	assert.equal(fieldFor(note, "Subject").value, "");
	enter(fieldFor(note, "Subject"), "Preview");
	await click(slot, "Use");
	assert.equal(p.element("message").value, "Write Preview");
	await click(p.element("studio-bar"), "Appliquer");
	const saved = await read();
	assert.deepEqual(saved.design.widgets[0].links, [{ from: "form", field: "topic", key: "topic" }]);
	assert.deepEqual(saved.design.widgets[1].publish, ["topic"]);
	assert.deepEqual(saved.values, { "form.topic": "Before preview" });
	enter(p.element("message"), "");
	enter(fieldFor(note, "Subject"), "Mars {{words}}");
	await click(slot, "Use");
	assert.equal(p.element("message").value, "Write Mars {{words}}");
	assert.deepEqual(commands(), []);
});

it("Studio grants a linked button in the editor, updates the owner in preview and suspends the button with its source", async () => {
	const design = compose(blankDesign(), { widgets: [
		{ id: "tools", title: "Shortcut", slot: "composer", body: { kind: "button", action: "focus", label: "Advance" } },
		{ id: "board", title: "Board", slot: "sidebar", body: { kind: "check", label: "Done", key: "ready" } },
	] });
	const { p, commands, read } = await open(design);
	const slot = p.element("studio-composer"), panel = p.element("panel-studio"), board = p.element("studio-sidebar");
	await click(slot, "Modifier le widget « Shortcut »");
	await click(panel, "Partager et relier le champ");
	enter(fieldFor(panel, "Action"), "toggle");
	const options = () => fieldFor(panel, "Donnée à insérer dans « Identifiant du champ »");
	const permit = () => fieldFor(panel, "Autoriser les boutons de ce widget à modifier board.ready");
	assert.doesNotMatch(options().textContent, /Board/);
	enter(permit(), "on");
	assert.match(options().textContent, /Board.*Done.*ready/);
	enter(permit(), "off");
	assert.doesNotMatch(options().textContent, /Board/);
	enter(permit(), "on");
	enter(options(), "ready");
	await click(options().parentElement!, "Insérer");
	await click(panel, "Aperçu");
	await click(slot, "Advance → Done");
	assert.equal(find(board, "Done").getAttribute("aria-pressed"), "true");
	assert.deepEqual((await read()).values, {});
	await click(p.element("studio-bar"), "Appliquer");
	const saved = await read();
	assert.deepEqual(saved.design.widgets[0].links, [{ from: "board", field: "ready", key: "ready", adjust: true }]);
	assert.deepEqual(saved.design.widgets[1].adjustable, ["ready"]);
	assert.equal(find(board, "Done").getAttribute("aria-pressed"), "false");
	await click(slot, "Advance → Done");
	assert.deepEqual((await read()).values, { "board.ready": true });
	assert.deepEqual(commands(), []);
	const second = await open(compose(saved.design, { widgets: [{ id: "board", enabled: false }] }));
	const paused = find(second.p.element("studio-composer"), "Advance · source en pause");
	assert.equal(paused.disabled, true);
	paused.onclick!();
	assert.deepEqual((await second.read()).values, {});
});

it("Studio clamps linked slider changes at the source and updates all readers inside one draft", async () => {
	const link = { from: "meter", field: "value", key: "level" };
	const design = compose(blankDesign(), { widgets: [
		{ id: "buttons", title: "Actions", scope: "thread", slot: "composer", links: [{ ...link, adjust: true }],
			body: { kind: "row", children: [
				{ kind: "button", label: "Up", action: "step", target: "level", value: 4 },
				{ kind: "button", label: "Down", action: "step", target: "level", value: -3 },
			] } },
		{ id: "summary", title: "Summary", scope: "thread", slot: "sidebar", links: [link],
			body: { kind: "text", text: "Result {{local.level}}" } },
		{ id: "meter", title: "Meter", scope: "thread", slot: "floating", publish: ["value"], adjustable: ["value"],
			body: { kind: "slider", label: "Score", key: "value", min: 2, max: 8 } },
	] });
	const { p, commands, read } = await open(design);
	const slot = p.element("studio-composer"), summary = p.element("studio-sidebar"), meter = p.element("studio-floating");
	const score = () => fieldFor(meter, "Score");
	await click(slot, "Down → Score");
	assert.equal(score().value, "2");
	enter(score(), "7");
	await click(slot, "Up → Score");
	assert.equal(score().value, "8");
	await click(slot, "Down → Score");
	assert.equal(score().value, "5");
	assert.match(summary.textContent, /Result 5/);
	const { composeFor } = await p.module("composer.js") as { composeFor(id: string): void };
	composeFor("next");
	assert.equal(score().value, "2");
	assert.match(summary.textContent, /Result 2/);
	composeFor("draft");
	assert.equal(score().value, "5");
	assert.deepEqual((await read()).values, {});
	assert.deepEqual(commands(), []);
});

it("Studio delivers linked measurements before activation and never carries them across threads", async () => {
	const browser = componentBrowser();
	const base = compose(blankDesign(), { widgets: [
		{ id: "readout", title: "Reader", scope: "thread", slot: "composer", links: [
			{ from: "board", field: "task", key: "subject" }, { from: "board", field: "list", key: "items" },
		], computed: [{ key: "done", op: "checked", args: ["{{local.items}}"] }, { key: "total", op: "total", args: ["{{local.items}}"] }],
		body: { kind: "stack", children: [
			{ kind: "text", text: "{{local.done}} of {{local.total}} · {{local.subject}}" },
			{ kind: "component", key: "logic", label: "Summary", inputs: ["local.subject"], script: "return h('text',null,'Got '+local.subject)" },
		] } },
		{ id: "board", title: "Board", scope: "thread", slot: "sidebar", publish: ["task", "list"], body: { kind: "stack", children: [
			{ kind: "field", key: "task", label: "Task", initial: "Start" }, { kind: "checklist", key: "list", label: "Todo", items: ["One", "Two"] },
			{ kind: "field", key: "private", label: "Private" },
		] } },
	] });
	const { p, read } = await open(base, true, browser);
	const { composeFor } = await p.module("composer.js") as { composeFor(id: string): void };
	const slot = p.element("studio-composer"), board = p.element("studio-sidebar");
	assert.match(slot.textContent, /0 of 2 · Start/);
	enter(fieldFor(board, "Private"), "never-shared");
	const old = fieldFor(board, "Task");
	enter(old, "alpha-local");
	assert.match(slot.textContent, /0 of 2 · alpha-local/);
	await click(slot, "Activer");
	await until(() => slot.textContent.includes("Got alpha-local"));
	enter(old, "beta-local");
	await until(() => slot.textContent.includes("Got beta-local"));
	assert.doesNotMatch(JSON.stringify(browser.calls), /never-shared|One|Two/);
	composeFor("next");
	enter(old, "stale-input");
	assert.match(slot.textContent, /0 of 2 · Start/);
	assert.doesNotMatch(slot.textContent, /beta-local|stale-input/);
	assert.ok(find(slot, "Activer"));
	composeFor("draft");
	await until(() => slot.textContent.includes("Got beta-local"));
	assert.deepEqual((await read()).values, {});
	assert.ok(!p.seen.some(event => /never-shared|alpha-local|beta-local|stale-input/.test(JSON.stringify(event.fetch?.body ?? {}))));
	const disabled = compose(base, { widgets: [{ id: "board", enabled: false }] });
	const second = await open(disabled);
	assert.match(second.p.element("studio-composer").textContent, /— of — · —/);
});

it("keeps inputs and component approval per conversation and out of requests, including on draft promotion", async () => {
	const browser = componentBrowser();
	const scoped = compose(jsWidget(clicker), { widgets: [{ id: "logic", scope: "thread" }] });
	const { p, commands, read } = await open(scoped, true, browser);
	const { composeFor } = await p.module("composer.js") as { composeFor(id: string): void };
	const slot = p.element("studio-composer");
	const topic = () => byTag(slot, "input")[0];
	assert.match(slot.textContent, /Ce fil · temporaire/);
	enter(topic(), "private-alpha");
	await click(slot, "Activer");
	await until(() => slot.textContent.includes("Total0"));
	await click(slot, "Up");
	await until(() => slot.textContent.includes("Total2"));
	const former = topic();
	composeFor("sibling");
	assert.equal(topic().value, "");
	assert.ok(find(slot, "Activer"));
	assert.doesNotMatch(slot.textContent, /private-alpha|Total2/);
	enter(topic(), "private-beta");
	enter(former, "stale");
	composeFor("draft");
	assert.equal(topic().value, "private-alpha");
	await until(() => slot.textContent.includes("Total2"));
	assert.ok(find(slot, "Suspendre"));
	composeFor("sibling");
	assert.equal(topic().value, "private-beta");
	assert.ok(find(slot, "Activer"));
	composeFor("draft");
	assert.deepEqual(commands(), []);
	enter(p.element("message"), "hello");
	p.element("composer").onsubmit!({ preventDefault() {} });
	await until(() => commands().some(e => e.fetch?.url === "/api/command"));
	await wait();
	composeFor(contract.answers.made.id);
	assert.equal(topic().value, "private-alpha");
	composeFor("draft");
	assert.equal(topic().value, "");
	assert.ok(find(slot, "Activer"));
	assert.deepEqual((await read()).values, {});
	assert.ok(!p.seen.some(event => /private-alpha|private-beta|stale/.test(JSON.stringify(event.fetch?.body ?? {}))));
});

it("uses the current draft on the first component render and ignores queued clicks from a detached widget", async () => {
	const browser = componentBrowser();
	const scoped = compose(jsWidget(clicker), { widgets: [{ id: "logic", scope: "thread" },
		{ id: "history", title: "Stats", slot: "actions", body: { kind: "button", label: "Report", action: "insert", text: "Last {{title}} {{cost}}" } }] });
	const { p, commands } = await open(scoped, false, browser);
	const { composeFor } = await p.module("composer.js") as { composeFor(id: string): void };
	const { studioFacts, studioThread } = await p.module("studio-data.js") as { studioFacts(f: object): void; studioThread(id: string): void };
	const switchTo = (id: string) => { studioThread(id); composeFor(id); };
	const slot = p.element("studio-composer"), field = p.element("message");
	enter(field, "two words");
	await click(slot, "Activer");
	await until(() => slot.textContent.includes("Count=2"));
	switchTo("other");
	enter(field, "one two three four");
	studioFacts({ title: "Old session", cost: "Old total" });
	await wait();
	const old = find(p.element("studio-actions"), "Report");
	old.onclick!();
	switchTo("draft");
	await until(() => slot.textContent.includes("Count=2"));
	assert.equal(field.value, "two words");
	assert.equal((browser.calls[1].input as { data: { words: number } }).data.words, 2);
	await click(p.element("studio-actions"), "Report");
	assert.doesNotMatch(field.value, /Old session|Old total/);
	assert.match(field.value, /Last — —/);
	assert.deepEqual(commands(), []);
});

it("retains temporary notes on appearance changes, resets altered permissions and separates trials", async () => {
	const browser = componentBrowser();
	const scoped = compose(jsWidget(clicker), { widgets: [{ id: "logic", scope: "thread" }] });
	const { p, propose, commands, read } = await open(scoped, false, browser);
	const slot = p.element("studio-composer"), bar = p.element("studio-bar");
	const inputs = () => byTag(slot, "input");
	enter(inputs()[0], "topic-old");
	enter(inputs()[1], "held");
	await click(slot, "Activer");
	await until(() => slot.textContent.includes("Total0"));
	const layout = compose(scoped, { layout: { radius: 8 } });
	propose(layout);
	await click(bar, "Aperçu");
	assert.equal(inputs()[0].value, "");
	enter(inputs()[1], "trial");
	await click(bar, "Appliquer");
	await until(() => slot.textContent.includes("Total0"));
	assert.equal(inputs()[0].value, "topic-old");
	assert.equal(inputs()[1].value, "held");
	const renamed = compose(layout, { edit: [{ id: "logic", path: [0], set: { label: "Other" } }] });
	p.event({ type: "studio", proposal: { design: renamed, revision: (await read()).revision, sequence: 2 } });
	await click(bar, "Aperçu");
	await click(bar, "Appliquer");
	await until(() => !!inputs()[1]?.value);
	assert.equal(inputs()[0].value, "");
	assert.equal(inputs()[1].value, "held");
	assert.ok(find(slot, "Activer"));
	assert.deepEqual((await read()).values, {});
	assert.deepEqual(commands(), []);
});

it("offers the conversation notebook in the gallery and allows choosing storage in the editor", async () => {
	const { p, commands, read } = await open();
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	p.element("studio-home").onclick!();
	await wait();
	const item = byTag(panel, "button").find(b => b.className === "se-starter" && b.textContent.includes("Carnet du fil"));
	assert.ok(item);
	item.onclick!();
	await wait();
	const mode = byTag(panel, "select").find(s => s.getAttribute("aria-label") === "Conservation des saisies");
	assert.ok(mode);
	assert.equal(mode.value, "thread");
	enter(mode, "shared");
	await click(panel, "Aperçu");
	await click(bar, "Appliquer");
	const final = await read();
	assert.equal(final.design.widgets[0].scope, undefined);
	assert.equal(final.design.widgets[0].slot, "workshop");
	assert.deepEqual(commands(), []);
});

for (const desktop of [false, true]) {
	it("executes a component only on opt-in with private event state and no implicit send " + (desktop ? "on desktop" : "in the browser"), async () => {
		const browser = componentBrowser();
		const { p, commands, propose, read } = await open(blankDesign(), desktop, browser);
		const bar = p.element("studio-bar"), slot = p.element("studio-composer"), message = p.element("message");
		const expectText = (part: string) => until(() => {
			assert.equal(browser.calls.at(-1)?.error, undefined, "render " + browser.calls.length + " while waiting for " + part);
			assert.ok(!byTag(slot, "button").some(b => b.textContent === "Réessayer"),
				"component entered its error state at render " + browser.calls.length + " while waiting for " + part);
			return slot.textContent.includes(part);
		});
		enter(message, "never reveal this");
		propose(jsWidget(clicker));
		await click(bar, "Aperçu");
		assert.match(slot.textContent, /Code JS/);
		assert.match(slot.textContent, /Topic \(local\.topic\)/);
		assert.equal(browser.calls.length, 0);
		enter(byTag(slot, "input")[0], "Mars");
		enter(byTag(slot, "input")[1], "not shared");
		await click(slot, "Essayer le code");
		await expectText("Total0");
		assert.match(slot.textContent, /Count=3 Topic=Mars \{\{local.private\}\}/);
		assert.deepEqual(browser.calls[0].input, {
			data: { words: 3 }, local: { topic: "Mars" }, event: null, locale: "fr", theme: "system", state: {},
		});
		await click(slot, "Up");
		await expectText("Total2");
		assert.deepEqual((await read()).values, {});
		await click(bar, "Appliquer");
		assert.equal(slot.textContent.includes("Total2"), false);
		assert.equal(browser.stopped(), 1);
		await click(slot, "Activer");
		await expectText("Total0");
		enter(byTag(slot, "input")[0], "Jupiter");
		await expectText("Topic=Jupiter");
		await click(slot, "Up");
		await expectText("Total2");
		await click(slot, "Brouillon · Append");
		assert.equal(message.value, "never reveal this\n\nAdd Jupiter");
		await expectText("Count=5");
		assert.deepEqual((await read()).values["logic.card"], { active: true, state: { score: 2 } });
		await click(slot, "Suspendre");
		await until(() => !slot.textContent.includes("Total2"));
		assert.deepEqual((await read()).values["logic.card"], { active: false, state: { score: 2 } });
		await click(slot, "Activer");
		await expectText("Total2");
		await click(slot, "Effacer la mémoire du composant");
		await expectText("Total0");
		assert.deepEqual((await read()).values["logic.card"], { active: true, state: {} });
		assert.doesNotMatch(JSON.stringify(browser.calls), /never reveal|not shared/);
		assert.deepEqual(commands(), []);
	});
}

const dynamicControls = [
	"if (event) state[event] = value;",
	"const n = state.n ?? 1, k = state.k ?? 3;",
	"return h('stack',null,",
	" h('text',null,'Result=',n*k,'/',state.unit ?? 'mm','/',String(state.extra === true),'/',data.words),",
	" h('check',{label:'Options',key:'extra',initial:!!state.extra}),",
	" h('counter',{key:'n',label:'Scale',initial:n}),",
	" state.extra && h('slider',{key:'k',label:'Length',min:1,max:10,initial:k}),",
	" state.extra && h('choice',{key:'unit',label:'Unit',items:['mm','cm'],initial:state.unit ?? 'mm'}));",
].join("\n");

it("adjusts the gallery reading time and recovers the chosen speed after a mode switch", async () => {
	const browser = componentBrowser();
	const { p, read } = await open(jsWidget(readingTime), false, browser);
	const area = p.element("studio-composer");
	const range = () => byTag(area, "input").find(field => field.getAttribute("type") === "range");
	enter(p.element("message"), "word ".repeat(160));
	await click(area, "Activer");
	await until(() => area.textContent.includes("1 min 0 s"));
	assert.equal(range()?.value, "160");
	enter(range()!, "80");
	await until(() => area.textContent.includes("2 min 0 s"));
	await click(area, "Lecture silencieuse");
	await until(() => area.textContent.includes("0 min 39 s"));
	assert.equal(range(), undefined);
	await click(area, "Lecture silencieuse");
	await until(() => range()?.value === "80");
	assert.deepEqual((await read()).values["logic.card"], { active: true, state: { silent: false, rate: 80 } });
});

it("dispatches discrete control values privately, keeps focus and skips intermediate slider positions", async () => {
	const browser = componentBrowser();
	const { p, read, commands } = await open(jsWidget(dynamicControls), false, browser);
	const slot = p.element("studio-composer");
	const result = (value: string) => until(() => slot.textContent.includes("Result=" + value));
	await click(slot, "Activer");
	await result("3/mm/false/0");
	assert.equal(byTag(slot, "select").length, 0);
	find(slot, "Options").focus();
	await click(slot, "Options");
	await result("3/mm/true/0");
	const { focused } = await p.module("dom.js") as { focused(): ElementDouble };
	assert.equal(focused(), find(slot, "Options"));
	const input = () => byTag(slot, "input").find(field => field.getAttribute("aria-label") === "Length")!;
	const slider = input();
	slider.focus();
	for (const n of ["4", "5", "6"]) { slider.value = n; slider.oninput!(); }
	await wait();
	assert.equal(browser.calls.length, 2);
	slider.onchange!();
	await result("6/mm/true/0");
	assert.equal(focused(), input());
	const select = byTag(slot, "select")[0];
	select.focus();
	enter(select, "cm");
	await result("6/cm/true/0");
	assert.equal(focused(), byTag(slot, "select")[0]);
	assert.deepEqual(browser.calls.slice(1).map(call => {
		const { event, value } = call.input as { event: string; value: unknown };
		return [event, value];
	}), [["extra", true], ["k", 6], ["unit", "cm"]]);
	const draft = p.element("message");
	draft.focus();
	enter(draft, "Keep private");
	await result("6/cm/true/2");
	assert.equal(focused(), draft);
	await click(slot, "+");
	await result("12/cm/true/2");
	assert.deepEqual((await read()).values, { "logic.card": { active: true, state: { extra: true, k: 6, unit: "cm", n: 2 } } });
	assert.doesNotMatch(JSON.stringify(browser.calls), /Keep private/);
	assert.deepEqual(commands(), []);
});

it("keeps the active tab and open fold of a component while it re-renders", async () => {
	const browser = componentBrowser();
	const script = [
		"if(event === 'up') state.n = (state.n ?? 0) + 1;",
		"return h('tabs',{items:['One','Two']},'Intro',",
		" h('fold',{label:'Options'},h('button',{event:'up'},'Up'),",
		" h('text',null,'Amount=',state.n ?? 0)));",
	].join("\n");
	const { p } = await open(jsWidget(script), false, browser);
	const area = p.element("studio-composer");
	await click(area, "Activer");
	await until(() => area.textContent.includes("Amount=0"));
	await click(area, "Two");
	const details = () => byTag(area, "details").find(el => byTag(el, "summary")[0].textContent === "Options")!;
	details().setAttribute("open", "");
	find(area, "Up").focus();
	await click(area, "Up");
	await until(() => area.textContent.includes("Amount=1"));
	assert.equal(find(area, "Two").getAttribute("aria-pressed"), "true");
	assert.equal(details().hasAttribute("open"), true);
	const { focused } = await p.module("dom.js") as { focused(): ElementDouble };
	assert.equal(focused(), find(area, "Up"));
	await click(area, "Suspendre");
	await click(area, "Activer");
	await until(() => area.textContent.includes("Amount=1"));
	assert.equal(find(area, "One").getAttribute("aria-pressed"), "true");
	assert.equal(details().hasAttribute("open"), false);
});

it("coalesces rapid absolute input, rejects stale controls and drops gestures if their control disappears", async () => {
	const browser = componentBrowser();
	const { p, read } = await open(jsWidget(dynamicControls), true, browser);
	const slot = p.element("studio-composer");
	const result = (value: string) => until(() => slot.textContent.includes("Result=" + value));
	await click(slot, "Activer");
	await result("3/mm/false");
	browser.hold();
	const up = find(slot, "+");
	up.onclick!();
	await until(browser.held);
	up.onclick!();
	up.onclick!();
	browser.release();
	await result("12/mm/false");
	assert.equal(browser.calls.length, 3);
	up.onclick!();
	await wait();
	assert.equal(browser.calls.length, 3);
	await click(slot, "Options");
	await result("12/mm/true");
	const choice = byTag(slot, "select")[0];
	browser.hold();
	await click(slot, "Options");
	await until(browser.held);
	enter(choice, "cm");
	browser.release();
	await result("12/mm/false");
	assert.equal(byTag(slot, "select").length, 0);
	assert.equal(browser.calls.length, 5);
	assert.deepEqual((await read()).values, { "logic.card": { active: true, state: { extra: false, n: 4 } } });
});

it("drops a pending worker reply when a preview is compared and never writes it to the active design", async () => {
	const browser = componentBrowser();
	browser.hold();
	const { p, propose, commands, read } = await open(blankDesign(), false, browser);
	const bar = p.element("studio-bar"), slot = p.element("studio-composer");
	propose(jsWidget(clicker));
	await click(bar, "Aperçu");
	await click(slot, "Essayer le code");
	await until(browser.held);
	await click(bar, "Voir l’original");
	browser.release();
	await wait();
	assert.equal(slot.textContent, "");
	assert.equal(browser.stopped(), 1);
	assert.deepEqual((await read()).values, {});
	assert.deepEqual(commands(), []);
});

it("shows a code line without private error text and shares only source by explicit draft action", async () => {
	const browser = componentBrowser();
	const script = "const prefix = 3;\nthrow Error(local.topic);";
	const { p, commands, read } = await open(jsWidget(script), false, browser);
	const slot = p.element("studio-composer"), panel = p.element("panel-studio");
	enter(byTag(slot, "input")[0], "do not leak");
	enter(p.element("message"), "Keep this");
	await click(slot, "Activer");
	await until(() => slot.textContent.includes("Ligne 2."));
	assert.doesNotMatch(slot.textContent, /do not leak/);
	await click(slot, "Joindre le code pour correction");
	const request = p.element("message").value;
	assert.match(request, /compose_ui.*logic.*Ligne 2\./);
	assert.ok(request.includes(JSON.stringify(script)));
	assert.doesNotMatch(request, /do not leak/);
	enter(p.element("message"), "Keep this");
	await click(slot, "Modifier");
	const textarea = byTag(panel, "textarea").find(node => node.getAttribute("aria-label") === "Code JavaScript")!;
	assert.equal(textarea.value, script);
	enter(textarea, clicker);
	await click(panel, "Joindre le code au brouillon");
	const draft = p.element("message").value;
	assert.match(draft, /^Keep this\n\n.*compose_ui.*logic.*\[2\]/);
	assert.ok(draft.includes(JSON.stringify(clicker)));
	assert.doesNotMatch(draft, /do not leak|throw Error/);
	assert.equal((await read()).design.widgets[0].body.children![2].script, script);
	assert.deepEqual(commands(), []);
});

it("prepares a repair with code and a structural diagnostic without private inputs, memory or output", async () => {
	const browser = componentBrowser();
	const script = "if(event === 'break') return h('stack',null,h('badge',null,''));\n" +
		"if(event) state.memo = local.topic;\nreturn h('row',null,h('button',{event:'save'},'Save'),h('button',{event:'break'},'Break'));";
	const { p, commands, read } = await open(jsWidget(script), false, browser);
	const area = p.element("studio-composer");
	enter(p.element("message"), "Keep my request");
	enter(byTag(area, "input")[0], "Private input");
	await click(area, "Activer");
	await until(() => byTag(area, "button").some(b => b.textContent === "Save"));
	const save = find(area, "Save");
	await click(area, "Save");
	await until(() => !save.isConnected);
	await click(area, "Break");
	await until(() => area.textContent.includes("result.view.children[0].text"));
	assert.deepEqual((await read()).values["logic.card"], { active: true, state: { memo: "Private input" } });
	assert.equal(p.element("message").value, "Keep my request");
	const repair = find(area, "Joindre le code pour correction");
	await click(area, "Joindre le code pour correction");
	const draft = p.element("message").value;
	assert.match(draft, /^Keep my request\n\n.*compose_ui.*logic.*\[2\].*result\.view\.children\[0\]\.text/);
	assert.ok(draft.includes(JSON.stringify(script)));
	assert.doesNotMatch(draft, /Private input/);
	await click(area, "Réessayer");
	repair.onclick!();
	await wait();
	assert.equal(p.element("message").value, draft);
	assert.deepEqual(commands(), []);
});

it("offers editable examples and a data picker without running the editor's inert samples", async () => {
	const browser = componentBrowser(), { p, commands } = await open(blankDesign(), false, browser);
	p.element("studio-home").onclick!();
	await wait();
	const panel = p.element("panel-studio");
	const card = byTag(panel, "button").find(b => b.textContent.includes("Roue des sujets"))!;
	card.onclick!(); await wait();
	const source = byTag(panel, "textarea").find(e => e.getAttribute("aria-label") === "Code JavaScript")!;
	assert.ok(source.value.includes("local.topics"));
	const pick = byTag(panel, "select").find(e => e.getAttribute("aria-label") === "Ajouter une donnée")!;
	assert.ok(!byTag(pick, "option").some(e => e.getAttribute("value") === "local.wheel"));
	assert.equal(browser.calls.length, 0);
	await click(panel, "Aperçu");
	const slot = p.element("studio-workshop");
	await click(slot, "Essayer le code");
	await until(() => byTag(slot, "button").some(b => b.textContent === "Suivant"));
	await click(slot, "Suivant");
	await until(() => byTag(slot, "h4").some(node => node.textContent === "Musique"));
	await click(slot, "Brouillon · Expliquer");
	assert.equal(p.element("message").value, "Explique-moi Musique en partant d’un exemple.");
	assert.deepEqual(commands(), []);
});


const transformer = (script = listTransform, inputs = ["selection"]) => compose(blankDesign(), {
	widgets: [{ id: "lists", title: "Lists", slot: "actions", body: { kind: "component", key: "format", label: "Format", inputs, script } }],
});

it("reviews replacements for just the selected text and undoes them without changing images, private memory or the rest of the draft", async () => {
	const browser = componentBrowser();
	const { p, commands, read } = await open(transformer(), false, browser);
	const actions = p.element("studio-actions"), message = p.element("message"), review = p.element("studio-selection");
	const before = "Prefix\none\ntwo\nSuffix";
	enter(message, before);
	p.element("composer").onpaste!({ clipboardData: { files: [{ name: "test.png", type: "image/png", size: 10, width: 2, height: 2 }] }, preventDefault() {} });
	await until(() => byTag(p.element("images"), "canvas").length === 1);
	const image = byTag(p.element("images"), "canvas")[0];
	await click(actions, "Activer");
	await until(() => byTag(actions, "button").some(b => b.textContent === "Sélection · Cases à cocher"));
	const transform = () => click(actions, "Sélection · Cases à cocher");
	message.setSelectionRange(4, 4);
	await transform();
	assert.match(actions.textContent, /Sélectionne 1/);
	assert.equal(browser.calls.length, 1);
	message.setSelectionRange(7, 14);
	await transform();
	await until(() => review.textContent.includes("Remplacer la sélection"));
	const after = "- [ ] one\n- [ ] two";
	assert.deepEqual(byTag(review, "pre").map(e => e.textContent), ["one\ntwo", after]);
	assert.equal(message.value, before);
	assert.equal(JSON.stringify(browser.calls).includes("Prefix"), false);
	assert.doesNotMatch(JSON.stringify(browser.calls), /Suffix/);
	assert.deepEqual(browser.calls[1].input, { data: {}, local: {}, locale: "fr", theme: "system", state: {}, event: "todo", selection: "one\ntwo" });
	await click(review, "Garder l’original");
	assert.equal(review.textContent, "");
	assert.equal(message.value, before);
	await transform();
	await until(() => !!review.children.length);
	await click(review, "Remplacer la sélection");
	assert.equal(message.value, "Prefix\n" + after + "\nSuffix");
	assert.deepEqual([message.selectionStart, message.selectionEnd], [7, 7 + after.length]);
	await click(review, "Annuler le remplacement");
	assert.equal(message.value, before);
	assert.deepEqual([message.selectionStart, message.selectionEnd], [7, 14]);
	assert.equal(byTag(p.element("images"), "canvas")[0], image);
	assert.deepEqual((await read()).values, { "lists.format": { active: true, state: {} } });
	assert.deepEqual(commands(), []);
});

it("drops a stale transform and all its memory writes on a newer edit, suspension or a changed selection", async () => {
	const browser = componentBrowser();
	const script = "if(selection!==null) {state.copy=selection;return selection.toUpperCase()} return h('button',{transform:'upper'},'Titre')";
	const { p, read } = await open(transformer(script), false, browser);
	const actions = p.element("studio-actions"), message = p.element("message"), review = p.element("studio-selection");
	await click(actions, "Activer");
	await until(() => byTag(actions, "button").some(b => b.textContent === "Sélection · Titre"));
	enter(message, "a b c");
	message.setSelectionRange(0, 3);
	browser.hold();
	await click(actions, "Sélection · Titre");
	await until(browser.held);
	enter(message, "new draft");
	browser.release();
	await until(() => actions.textContent.includes("a changé"));
	assert.equal(message.value, "new draft");
	assert.equal(review.textContent, "");
	message.setSelectionRange(0, 3);
	await click(actions, "Sélection · Titre");
	await until(() => !!review.children.length);
	const old = find(review, "Remplacer la sélection");
	message.setSelectionRange(4, 9);
	old.onclick!(); await wait();
	assert.equal(message.value, "new draft");
	assert.equal(review.textContent, "");
	await click(actions, "Sélection · Titre");
	await until(() => !!review.children.length);
	await click(actions, "Suspendre");
	assert.equal(review.textContent, "");
	assert.deepEqual((await read()).values, { "lists.format": { active: false, state: {} } });
	assert.equal(message.value, "new draft");
});

it("rejects undeclared selection requests, invalid replacement text and command drafts", async () => {
	const script = "if(selection!==null) return '/help'; return h('button',{transform:'cmd'},'Essai')";
	for (const allowed of [false, true]) {
		const browser = componentBrowser();
		const { p, commands } = await open(transformer(script, allowed ? ["selection"] : []), false, browser);
		const actions = p.element("studio-actions"), message = p.element("message");
		enter(message, "text");
		message.setSelectionRange(0, 4);
		await click(actions, "Activer");
		if (!allowed) {
			await until(() => actions.textContent.includes("blocs d’affichage valides"));
			assert.equal(browser.calls.length, 1);
			assert.doesNotMatch(JSON.stringify(browser.calls[0].input), /text/);
		} else {
			await until(() => actions.textContent.includes("Sélection · Essai"));
			await click(actions, "Sélection · Essai");
			await until(() => actions.textContent.includes("texte interdit"));
			assert.equal(p.element("studio-selection").textContent, "");
		}
		assert.equal(message.value, "text");
		assert.deepEqual(commands(), []);
	}
});

it("validates every graphical block template and all starter trees", async () => {
	const { p } = await open();
	const catalog = await p.module("studio-catalog.js") as { starters(): unknown[]; newBlock(kind: string, key: string): unknown };
	const starters = catalog.starters();
	assert.ok(starters.length >= 9);
	checkedDesign({ layout: {}, widgets: starters });
	for (const kind of kinds) {
		const body = catalog.newBlock(kind, "test");
		const design = compose(blankDesign(), { widgets: [{ id: "sample", title: "Test", slot: "workshop", body }] });
		p.event({ type: "studio", proposal: { sequence: kinds.indexOf(kind) + 1, revision: 0, design } });
		await click(p.element("studio-bar"), "Aperçu");
		assert.equal(p.element("studio-workshop").children.length, 1, kind);
	}
	p.event({ type: "studio" });
});

it("offers placement before approval, compares, refines, and renders inert text and live state", async () => {
	const { p, commands, propose, read } = await open();
	const bar = p.element("studio-bar"), offer = p.element("studio-offer");
	const design = compose(blankDesign(), { layout: { sessions: "right", placeholder: "Ask" }, widgets: [{
		id: "live", slot: "workshop", title: "Status", body: { kind: "stack", children: [
			{ kind: "text", text: "<img onerror=never> {{characters}}" },
			{ kind: "button", action: "insert", label: "Draft", text: "Hello" },
		] },
	}] });
	propose(design);
	assert.equal(p.element("studio-workshop").children.length, 0);
	assert.equal(offer.hidden, false);
	enter(byTag(offer, "select")[0], "header");
	await click(offer, "Aperçu");
	const header = p.element("studio-header");
	assert.ok(header.textContent.includes("<img onerror=never>"));
	assert.equal(byTag(header, "img").length, 0);
	assert.equal(p.element("message").getAttribute("placeholder"), "Ask");
	await click(header, "Draft");
	assert.equal(p.element("message").value, "Hello");
	assert.ok(header.textContent.includes("<img onerror=never> 5"));
	assert.equal((await read()).revision, 0);
	await click(bar, "Voir l’original");
	assert.equal(header.children.length, 0);
	await click(bar, "Ajuster avec l’IA");
	assert.match(p.element("message").value, /^Hello\n\n.*compose_ui/);
	propose(compose(design, { widgets: [{ id: "live", slot: "actions" }] }), 2);
	await click(bar, "Aperçu");
	await click(bar, "Appliquer");
	assert.equal((await read()).design.widgets[0].slot, "actions");
	assert.equal(p.element("studio-actions").children.length, 1);
	assert.deepEqual(commands(), []);
});

it("persists local checklist, counter and note changes while preserving a typed draft", async () => {
	const design = compose(blankDesign(), { widgets: [{ id: "log", title: "Tracker", slot: "sidebar",
		body: { kind: "stack", children: [
			{ kind: "counter", key: "count", label: "Count" },
			{ kind: "checklist", key: "todo", label: "List", items: ["Task"] },
			{ kind: "note", key: "note", label: "Personal notes" },
			{ kind: "button", label: "Prepare", action: "insert", text: "Step {{local.count}} {{local.todo}}" },
		] } }] });
	const { p, commands, read } = await open(design);
	const slot = p.element("studio-sidebar");
	enter(p.element("message"), "existing");
	await click(slot, "+");
	await click(slot, "Task");
	enter(byTag(slot, "textarea")[0], "local only");
	await click(slot, "Prepare");
	assert.equal(p.element("message").value, "existing\n\nStep 1 1/1");
	assert.deepEqual((await read()).values, { "log.count": 1, "log.todo": [{ text: "Task", done: true }], "log.note": "local only" });
	assert.deepEqual(commands(), []);
});

it("chooses readable colour pairs for dark, light and intermediate custom papers", async () => {
	const { p } = await open();
	const { studioColors } = await p.module("studio-colors.js") as { studioColors(x: object): Record<string, string[]> };
	function luminance(hex: string) {
		const [r, g, b] = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
		return r * 0.2126 + g * 0.7152 + b * 0.0722 + 0.05;
	}
	const contrast = (a: string, b: string) => Math.max(luminance(a), luminance(b)) / Math.min(luminance(a), luminance(b));
	for (const paper of [undefined, "#000000", "#FFFFFF", "#666666", "#888888", "#117788", "#ffed12", "#aa88aa"]) {
		for (const accent of ["#ffffff", "#000000", "#777777", "#1a4550", "#ff0000", "#ffe4da"]) {
			const palette = studioColors({ paper, accent });
			for (const i of [0, 1]) {
				for (const fg of ["fg", "fg-dim", "accent", "danger", "edge"]) for (const bg of ["bg", "bg-card", "bg-side", "bg-raise", "accent-quiet"]) {
					assert.ok(contrast(palette[fg][i], palette[bg][i]) >= (fg === "edge" ? 3 : 4.5), [fg, bg, paper, accent].join(" "));
				}
				assert.ok(contrast(palette.accent[i], palette["on-accent"][i]) >= 4.5);
			}
		}
	}
	assert.deepEqual(studioColors({ accent: "url(file)" }), {});
});


it("manages page and view shortcuts per window without changing the saved design or a preview", async () => {
	const design = compose(blankDesign(), { widgets: [
		{ id: "one", title: "Agenda", icon: "clock", slot: "page", body: { kind: "text", text: "First" } },
		{ id: "two", title: "Archive", slot: "page", pinned: false, body: { kind: "text", text: "Second" } },
		{ id: "three", title: "Stats", slot: "view", pinned: false, body: { kind: "text", text: "Third" } },
		{ id: "four", title: "Private", slot: "view", enabled: false, body: { kind: "text", text: "Fourth" } },
	] });
	for (const bad of [{ icon: "url" }, { icon: 2 }, { pinned: "yes" }]) assert.throws(() => compose(design, { widgets: [{ id: "one", ...bad }] }));
	const cleared = compose(design, { widgets: [{ id: "one", icon: null }, { id: "two", pinned: null }] });
	assert.equal(cleared.widgets[0].icon, undefined);
	assert.equal(cleared.widgets[1].pinned, undefined);
	const { p, read, commands, propose, owner, home } = await open(design);
	const outline = owner.request(home, { action: "inspect" });
	assert.equal(outline.widgets[0].icon, "clock");
	assert.equal(outline.widgets[1].pinned, false);
	const pages = p.element("studio-page"), tabs = p.element("studio-tabs"), content = p.element("studio-view");
	assert.equal(byTag(find(pages, "Agenda"), "svg").length, 1);
	assert.doesNotMatch(tabs.textContent, /Archive|Stats|Private/);
	await click(pages, "Toutes les pages");
	assert.doesNotMatch(pages.textContent, /Stats/);
	await click(pages, "Archive");
	assert.match(content.textContent, /Second/);
	assert.doesNotMatch(pages.textContent, /Archive/);
	assert.equal(find(tabs, "Archive").getAttribute("aria-pressed"), "true");
	await click(tabs, "Conversation");
	assert.doesNotMatch(tabs.textContent, /Archive/);
	await click(pages, "Toutes les pages");
	await click(pages, "Épingler « Archive »");
	assert.match(tabs.textContent, /Agenda.*Archive/);
	await click(tabs, "Vues et pages");
	assert.doesNotMatch(tabs.textContent, /Private/);
	await click(tabs, "Épingler « Stats »");
	await click(tabs, "Stats");
	assert.match(content.textContent, /Third/);
	await click(tabs, "Vues et pages");
	const escape: string[] = [];
	tabs.onkeydown!({ key: "Escape", preventDefault() { escape.push("prevent"); }, stopPropagation() { escape.push("stop"); } });
	assert.deepEqual(escape, ["prevent", "stop"]);
	assert.equal(find(tabs, "Vues et pages").getAttribute("aria-expanded"), "false");
	await click(pages, "Toutes les pages");
	await click(pages, "Détacher « Agenda »");
	assert.doesNotMatch(tabs.textContent, /Agenda/);
	assert.deepEqual((await read()).design, design);
	propose(compose(design, { layout: { density: "airy" } }));
	await click(p.element("studio-bar"), "Aperçu");
	assert.match(pages.textContent, /Agenda/);
	assert.doesNotMatch(pages.textContent, /Archive/);
	await click(p.element("studio-bar"), "Voir l’original");
	assert.doesNotMatch(pages.textContent, /Agenda/);
	assert.match(pages.textContent, /Archive/);
	await click(tabs, "Vues et pages");
	await click(tabs, "Parcourir la galerie");
	assert.equal(p.element("panel-studio").hidden, false);
	assert.deepEqual(commands(), []);
});

it("finds hidden widgets, moves a sibling through tied orders and applies persistent navigation defaults", async () => {
	const design = compose(blankDesign(), { widgets: [
		{ id: "late", title: "Lecture", slot: "page", order: 20, body: { kind: "text", text: "Third" } },
		{ id: "separate", title: "Elsewhere", slot: "composer", order: 12, body: { kind: "text", text: "Keep" } },
		{ id: "early", title: "Écriture", slot: "page", body: { kind: "text", text: "First" } },
		{ id: "tie", title: "Projet", slot: "page", body: { kind: "text", text: "Second" } },
		{ id: "off", title: "Notes", slot: "actions", enabled: false, body: { kind: "text", text: "Hidden" } },
	] });
	const { p, read } = await open(design);
	const panel = p.element("panel-studio");
	p.element("studio-home").onclick!();
	await wait(); await click(panel, "Widgets");
	const cards = () => byTag(panel, "section").filter(e => !e.hidden && e.getAttribute("aria-label")?.startsWith("Widget"));
	const titleList = () => cards().map(card => byTag(card, "strong")[0].textContent);
	const choose = (root: ElementDouble, label: string, value: string) => enter(byTag(root, "select").find(e => e.getAttribute("aria-label") === label)!, value);
	const search = byTag(panel, "input").find(e => e.getAttribute("aria-label") === "Rechercher un widget")!;
	enter(search, "ecriture");
	assert.deepEqual(titleList(), ["Écriture"]);
	enter(search, "late");
	assert.deepEqual(titleList(), ["Lecture"]);
	enter(search, "no such widget");
	assert.deepEqual(titleList(), []);
	await click(panel, "Effacer les filtres");
	choose(panel, "Filtrer", "off");
	assert.deepEqual(titleList(), ["Notes"]);
	choose(panel, "Filtrer", "");
	choose(panel, "Emplacement", "page");
	assert.deepEqual(titleList(), ["Écriture", "Projet", "Lecture"]);
	await click(cards()[1], "Monter");
	assert.deepEqual(titleList(), ["Projet", "Écriture", "Lecture"]);
	await click(cards()[2], "Monter");
	assert.deepEqual(titleList(), ["Projet", "Lecture", "Écriture"]);
	choose(cards()[2], "Épinglé par défaut", "off");
	await click(cards()[0], "Modifier");
	choose(panel, "Icône", "gauge");
	await click(panel, "Aperçu");
	assert.match(p.element("studio-page").textContent, /Projet.*Lecture/);
	assert.doesNotMatch(p.element("studio-page").textContent, /Écriture/);
	assert.deepEqual((await read()).design, design);
	await click(p.element("studio-bar"), "Appliquer");
	const final = (await read()).design;
	assert.deepEqual(final.widgets.find(w => w.id === "separate"), design.widgets[1]);
	assert.equal(final.widgets.find(w => w.id === "early")?.pinned, false);
	assert.equal(final.widgets.find(w => w.id === "tie")?.icon, "gauge");
});

it("opens a global page, calculates dependent fields and returns to a populated composer", async () => {
	const { p, commands } = await open(compose(blankDesign(), { widgets: [{
		id: "plan", title: "Planner", slot: "page",
		computed: [
			{ key: "amount", op: "multiply", args: ["{{local.hours}}", 120] },
			{ key: "rate", op: "percent", args: ["{{local.amount}}", 1920] },
		],
		body: { kind: "stack", children: [
			{ kind: "counter", key: "hours", label: "Hours" },
			{ kind: "button", label: "+1 day", action: "step", target: "hours", value: 8 },
			{ kind: "stat", label: "Rate", text: "{{local.rate}}%" },
			{ kind: "badge", text: "Half", when: { key: "rate", equals: 50 } },
			{ kind: "button", label: "Write", action: "insert", text: "Estimate {{local.amount}}" },
		] },
	}] }));
	const view = p.element("studio-view");
	assert.equal(view.children.length, 0);
	await click(p.element("studio-page"), "Planner");
	assert.ok(byTag(view, "section")[0].hidden);
	await click(view, "+1 day");
	assert.match(view.textContent, /50%/);
	assert.ok(!byTag(view, "section")[0].hidden);
	await click(view, "Write");
	assert.equal(view.children.length, 0);
	assert.equal(p.element("message").value, "Estimate 960");
	assert.deepEqual(commands(), []);
});

function localSnippets() {
	const snippet = (shortcut: string, label: string, text: string) => ({ kind: "button", action: "insert", shortcut, label, text });
	return compose(blankDesign(), { widgets: [
		{ id: "brief", title: "Shortcuts", slot: "actions", body: { kind: "stack", children: [
			{ kind: "field", key: "topic", label: "Topic" },
			{ kind: "check", label: "Allow", key: "allow" },
			snippet("brief", "Brief", "Plan {{local.topic}}"),
			{ ...snippet("bold", "Strong", "**"), position: "wrap", suffix: "**" },
			{ kind: "row", when: { key: "allow", equals: true }, children: [snippet("extra", "Extra", "{{local.topic}}")] },
		] } },
		{ id: "other", title: "Alternative", slot: "view", body: snippet("brief", "Second", "Other") },
		{ id: "off", title: "Disabled", slot: "header", enabled: false, body: snippet("extra", "Off", "Disabled") },
	] });
}

function snippetKeys(field: ElementDouble) {
	return (key: string, extra = {}) => {
		let used = false;
		field.onkeydown!({ key, preventDefault() { used = true; }, ...extra });
		return used;
	};
}

it("completes local snippets from the keyboard, preserves the rest, suffix and images and absorbs held Enter", async () => {
	const { p, commands } = await open(localSnippets(), true);
	const message = p.element("message"), list = p.element("studio-shortcuts");
	const key = snippetKeys(message);
	p.element("composer").onpaste!({ clipboardData: { files: [{ name: "test.png", type: "image/png", size: 10, width: 2, height: 2 }] }, preventDefault() {} });
	await until(() => byTag(p.element("images"), "canvas").length === 1);
	const canvas = byTag(p.element("images"), "canvas")[0];
	const field = byTag(p.element("studio-actions"), "input")[0];
	enter(field, "architecture");
	enter(message, "Intro //b fin");
	assert.equal(byTag(list, "button").length, 0);
	message.setSelectionRange(9, 9);
	message.oninput!();
	assert.equal(byTag(list, "button").length, 3);
	assert.equal(key("ArrowDown"), true);
	assert.equal(key("Tab"), true);
	assert.equal(message.value, "Intro **** fin");
	assert.equal(message.selectionStart, 8);
	assert.equal(message.selectionEnd, 8);
	assert.equal(list.hasAttribute("hidden"), true);
	enter(message, "Sujet\n//BR");
	assert.equal(byTag(list, "button").length, 2);
	assert.equal(key("Enter", { isComposing: true }), false);
	assert.equal(key("Enter"), true);
	assert.equal(message.value, "Sujet\nPlan architecture");
	assert.equal(key("Enter", { repeat: true }), true);
	assert.equal(byTag(p.element("images"), "canvas")[0], canvas);
	await wait();
	assert.deepEqual(commands(), []);
});

it("disambiguates snippet clicks, leaves native commands, URLs and mentions alone and rejects stale choices", async () => {
	const { p, commands } = await open(localSnippets());
	const field = p.element("message"), list = p.element("studio-shortcuts"), key = snippetKeys(field);
	for (const text of ["/", "/memory", "/ultracode", "/permissions", "https://b", "abc//b", "///b", "//none", "@//b", "//extra"]) {
		enter(field, text);
		assert.equal(byTag(list, "button").length, 0, text);
	}
	enter(field, "//");
	assert.equal(key("Escape"), true);
	assert.equal(field.value, "//");
	assert.equal(list.hasAttribute("hidden"), true);
	enter(field, "//br");
	assert.equal(key("Tab", { shiftKey: true }), false);
	assert.equal(list.hasAttribute("hidden"), true);
	enter(field, "//br");
	const old = byTag(list, "button")[1];
	field.setSelectionRange(0, 0);
	old.onclick!();
	await wait();
	assert.equal(field.value, "//br");
	enter(field, "//br");
	old.onclick!();
	await wait();
	assert.equal(field.value, "//br");
	await click(list, "//brief · Second · Alternative");
	assert.equal(field.value, "Other");
	const actions = p.element("studio-actions");
	await click(actions, "Allow");
	enter(byTag(actions, "input")[0], "/memory");
	enter(field, "//extra");
	assert.equal(byTag(list, "button").length, 1);
	assert.equal(key("Enter"), true);
	assert.equal(field.value, "//extra");
	enter(field, "//extra");
	await click(actions, "Allow");
	assert.equal(key("Tab"), true);
	assert.equal(field.value, "//extra");
	assert.deepEqual(commands(), []);
});

it("inserts around a selection or at the caret and keeps images and the rest of the draft", async () => {
	const insert = (label: string, text: string, position: string, suffix?: string) =>
		({ kind: "button", action: "insert", text, position, label, ...(suffix ? { suffix } : {}) });
	const design = compose(blankDesign(), { widgets: [{ id: "format", title: "Shortcuts", slot: "actions",
		body: { kind: "row", children: [
			insert("Bold", "**", "wrap", "**"), insert("Dot", "• ", "caret"), insert("Prefix", "Before", "prepend"),
			{ kind: "field", label: "Text", key: "t" }, insert("Custom", "{{local.t}}", "append"),
		] } }] });
	const { p, commands } = await open(design);
	const message = p.element("message"), buttons = p.element("studio-actions");
	enter(message, "a b c");
	p.element("composer").onpaste!({ clipboardData: { files: [{ name: "test.png", type: "image/png", size: 10, width: 2, height: 2 }] }, preventDefault() {} });
	await until(() => byTag(p.element("images"), "canvas").length === 1);
	const canvas = byTag(p.element("images"), "canvas")[0];
	assert.ok(canvas);
	message.setSelectionRange(2, 3);
	await click(buttons, "Bold");
	assert.equal(message.value, "a **b** c");
	assert.deepEqual([message.selectionStart, message.selectionEnd], [4, 5]);
	message.setSelectionRange(0, 0);
	await click(buttons, "Dot");
	await click(buttons, "Prefix");
	assert.equal(message.value, "Before\n\n• a **b** c");
	enter(byTag(buttons, "input")[0], "  /memory");
	await click(buttons, "Custom");
	assert.equal(message.value, "Before\n\n• a **b** c");
	assert.equal(byTag(p.element("images"), "canvas")[0], canvas);
	assert.deepEqual(commands(), []);
});

for (const stale of [false, true]) {
	it("stages a manual preview separately from a new thread’s prompt" + (stale ? " and holds the prompt on conflict" : ""), async () => {
		const { p, owner, read, home, commands } = await open();
		p.element("studio-home").onclick!();
		await wait();
		const panel = p.element("panel-studio");
		const starter = byTag(panel, "button").find(b => b.textContent.includes("Assistant de rédaction"));
		assert.ok(starter); starter.onclick!(); await wait();
		await click(panel, "Aperçu");
		enter(byTag(p.element("studio-composer"), "input")[0], "private trial");
		await click(p.element("studio-bar"), "Ajuster avec l’IA");
		const message = p.element("message"), context = p.element("studio-context");
		assert.match(context.textContent, /Composition jointe/);
		assert.deepEqual(commands(), []);
		assert.equal(owner.proposal, undefined);
		assert.equal((await read()).revision, 0);
		const prompt = message.value;
		if (stale) await studioRequest(home, { action: "save", revision: 0, design: { layout: { density: "airy" }, widgets: [] } });
		p.element("composer").onsubmit!({ preventDefault() {} });
		await until(() => p.seen.some(s => s.fetch?.url === "/api/studio" && (s.fetch.body as { action: string }).action === "stage"));
		await wait();
		const sent = () => commands().filter(s => s.fetch?.url === "/api/command");
		if (stale) {
			assert.equal(sent().length, 0);
			assert.equal(message.value, prompt);
			assert.equal(owner.proposal, undefined);
			await click(context, "Détacher");
			assert.equal(context.children.length, 0);
			p.element("composer").onsubmit!({ preventDefault() {} });
		} else {
			const inspected = owner.request(home, { action: "inspect" });
			assert.equal(inspected.widgets[0].id, "brief");
			assert.doesNotMatch(JSON.stringify(inspected), /private trial|Planifier/);
			assert.equal((await read()).revision, 0);
		}
		await until(() => sent().length === 1 && message.value === "");
		const wire = sent()[0].fetch!.body as { command: unknown };
		assert.deepEqual(wire.command, { type: "prompt", message: prompt });
		assert.doesNotMatch(JSON.stringify(wire), /private trial|Planifier/);
		assert.equal(context.children.length, 0);
	});
}

const versions = {
	widgets: [{ id: "pad", title: "Test", slot: "workshop", body: { kind: "field", key: "subject", label: "Private caption" } }],
	variants: [
		{ name: "Compacte", changes: { layout: { density: "compact" } } },
		{ name: "Lecture", changes: { layout: { font: "serif" } } },
	],
};
const variant = (root: ElementDouble) => byTag(root, "select").find(s => s.getAttribute("aria-label") === "Variante")!;

it("tries independent placements and inputs while comparing, then saves only the chosen variant", async () => {
	const { p, read, owner, home, commands } = await open();
	const offer = p.element("studio-offer"), bar = p.element("studio-bar");
	const workshop = p.element("studio-workshop"), composer = p.element("studio-composer");
	owner.request(home, { action: "propose", changes: versions });
	p.event({ type: "studio", proposal: owner.proposal });
	const first = variant(offer);
	assert.match(first.textContent, /1 · Compacte.*2 · Lecture/);
	const placement = () => byTag(offer, "select").find(s => s !== variant(offer))!;
	const previous = placement();
	enter(previous, "composer");
	enter(first, "1");
	assert.equal(variant(bar).value, "1");
	assert.equal(placement().value, "workshop");
	enter(variant(bar), "0");
	assert.equal(placement().value, "composer");
	enter(previous, "footer");
	await click(offer, "Aperçu");
	enter(byTag(composer, "input")[0], "Private one");
	enter(variant(bar), "1");
	assert.equal(byTag(composer, "input").length, 0);
	assert.equal(byTag(workshop, "input")[0].value, "");
	enter(byTag(workshop, "input")[0], "Private two");
	await click(bar, "Voir l’original");
	enter(variant(bar), "0");
	assert.equal(byTag(composer, "input").length, 0);
	assert.equal(byTag(workshop, "input").length, 0);
	await click(bar, "Aperçu");
	assert.equal(byTag(composer, "input")[0].value, "Private one");
	enter(variant(bar), "1");
	assert.equal(byTag(workshop, "input")[0].value, "Private two");
	assert.equal((await read()).revision, 0);
	await click(bar, "Appliquer");
	const final = await read();
	assert.deepEqual(final.design.layout, { font: "serif" });
	assert.equal(final.design.widgets[0].slot, "workshop");
	assert.deepEqual(final.values, {});
	assert.equal(variant(bar), undefined);
	assert.equal(byTag(workshop, "input")[0].value, "");
	enter(first, "0");
	assert.deepEqual((await read()).design, final.design);
	assert.deepEqual(commands(), []);
});

for (const [chosen, expected] of [["0", { density: "compact" }], ["1", { font: "serif" }]] as const)
it("prepares a request for variants and attaches the chosen design alone on refinement " + chosen, async () => {
	const { p, owner, home, read, commands } = await open(blankDesign(), true);
	const bar = p.element("studio-bar"), message = p.element("message");
	p.element("studio-compose").onclick!();
	await wait();
	await click(bar, "Comparer des variantes");
	assert.match(message.value, /compose_ui.*changes\.variants/);
	assert.deepEqual(commands(), []);
	enter(message, "");
	owner.request(home, { action: "propose", changes: versions });
	p.event({ type: "studio", proposal: owner.proposal });
	if (chosen !== "0") enter(variant(bar), chosen);
	await click(bar, "Aperçu");
	enter(byTag(p.element("studio-workshop"), "input")[0], "Private value");
	await click(bar, "Ajuster avec l’IA");
	assert.match(p.element("studio-context").textContent, /Composition jointe/);
	assert.doesNotMatch(message.value, /Private|serif|Lecture/);
	assert.deepEqual(commands(), []);
	p.element("composer").onsubmit!({ preventDefault() {} });
	await until(() => commands().some(s => s.fetch?.url === "/api/command"));
	const staged = owner.proposal!;
	assert.equal(staged.sequence, 2);
	assert.deepEqual(staged.design.layout, expected);
	assert.equal(staged.alternatives, undefined);
	assert.doesNotMatch(JSON.stringify(staged), /Private value/);
	assert.equal((await read()).revision, 0);
});

it("keeps trial values across comparison, exports only design data and redraws an inert sample", async () => {
	const { p, read } = await open();
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	p.element("studio-home").onclick!();
	await wait();
	const item = byTag(panel, "button").find(b => b.textContent.includes("Assistant de rédaction"));
	assert.ok(item); item.onclick!(); await wait();
	const sample = tree(panel).find(n => n.className === "se-sample");
	assert.ok(sample && sample.hasAttribute("inert"));
	const name = byTag(panel, "input").find(n => n.value === "Assistant de rédaction");
	assert.ok(name);
	enter(name, "A new name");
	assert.match(sample.textContent, /A new name/);
	await click(panel, "Aperçu");
	const slot = p.element("studio-composer");
	enter(byTag(slot, "input")[0], "trial text");
	await click(bar, "Voir l’original");
	assert.equal(slot.children.length, 0);
	await click(bar, "Aperçu");
	assert.equal(byTag(slot, "input")[0].value, "trial text");
	await click(bar, "Appliquer");
	enter(byTag(slot, "input")[0], "not exported");
	await wait();
	assert.equal((await read()).values["brief.topic"], "not exported");
	p.element("studio-home").onclick!(); await wait();
	await click(panel, "Source");
	await click(panel, "Copier la composition");
	const copied = p.seen.find(s => s.copied)?.copied;
	assert.ok(copied);
	assert.doesNotMatch(copied, /not exported|trial text/);
	assert.deepEqual(JSON.parse(copied), (await read()).design);
});

it("flushes typing when hidden and keeps the local note visible after a competing edit", async () => {
	const design = compose(blankDesign(), { widgets: [{ id: "scratch", slot: "sidebar", title: "Scratch",
		body: { kind: "note", label: "Note", key: "memo" } }] });
	const { p, read, home } = await open(design);
	const field = byTag(p.element("studio-sidebar"), "textarea")[0];
	for (const text of ["L", "Lo", "Local"]) { field.value = text; field.oninput!(); }
	p.shown(false);
	await wait();
	assert.equal((await read()).values["scratch.memo"], "Local");
	const writes = () => p.seen.filter(s => s.fetch?.url === "/api/studio" && (s.fetch.body as { action?: string }).action === "value");
	assert.equal(writes().length, 1);
	p.shown(true);
	await studioRequest(home, { action: "value", revision: 1, key: "scratch.memo", before: "Local", value: "Elsewhere" });
	enter(field, "Mine");
	await until(() => p.element("studio-bar").textContent.includes("Saisie non enregistrée"));
	assert.equal(field.value, "Mine");
	assert.equal((await read()).values["scratch.memo"], "Elsewhere");
	await click(p.element("studio-bar"), "Recharger");
	assert.equal(byTag(p.element("studio-sidebar"), "textarea")[0].value, "Elsewhere");
});

for (const desktop of [false, true]) {
	it("collects one composer tool, reuses it with a new id and copies its clean source" + (desktop ? " on desktop" : " in the browser"), async () => {
		const design = compose(blankDesign(), { layout: { fontSize: 17 }, widgets: [
			{ id: "brief", title: "My brief", slot: "composer", body: { kind: "field", label: "Topic", key: "subject" } },
			{ id: "side", title: "Elsewhere", slot: "sidebar", body: { kind: "text", text: "Other content" } },
		] });
		const { p, commands, read } = await open(design, desktop);
		const slot = p.element("studio-composer"), panel = p.element("panel-studio");
		enter(byTag(slot, "input")[0], "only here");
		await wait();
		byTag(slot, "button")[0].onclick!();
		await wait();
		await click(panel, "Garder dans la galerie");
		await until(() => panel.textContent.includes("Widget disponible"));
		assert.equal((await read()).revision, 1);
		await click(panel, "Copier le widget");
		const exported = p.seen.find(s => s.copied)?.copied;
		assert.ok(exported);
		assert.deepEqual(JSON.parse(exported), { layout: {}, widgets: [design.widgets[0]] });
		await click(panel, "Galerie");
		assert.match(panel.textContent, /Mes widgets/);
		await click(panel, "Ajouter une copie");
		await click(panel, "Aperçu");
		assert.equal(byTag(slot, "input").length, 2);
		await click(p.element("studio-bar"), "Appliquer");
		const saved = await read();
		assert.deepEqual(saved.design.widgets.map(w => w.id), ["brief", "side", "brief-2"]);
		assert.equal(saved.design.layout.fontSize, 17);
		assert.equal(byTag(slot, "input")[0].value, "only here");
		assert.equal(byTag(slot, "input")[1].value, "");
		p.element("studio-home").onclick!();
		await wait();
		await click(panel, "Oublier");
		await until(() => !panel.textContent.includes("Mes widgets"));
		assert.deepEqual((await read()).gallery.items, []);
		await click(panel, "Source");
		enter(byTag(panel, "textarea")[0], exported);
		await click(panel, "Ajouter seulement les widgets");
		await click(panel, "Aperçu");
		assert.equal(byTag(slot, "input").length, 3);
		await click(p.element("studio-bar"), "Écarter");
		assert.equal(byTag(slot, "input").length, 2);
		assert.deepEqual(commands(), []);
	});
}

it("updates a live goal as the operator types, moves a slider or uses a step button without exposing a draft", async () => {
	const design = compose(blankDesign(), { widgets: [{
		id: "goal", title: "Progress", slot: "composer", computed: [
			{ key: "ratio", op: "percent", args: ["{{words}}", "{{local.goal}}"] },
		], body: { kind: "stack", children: [
			{ kind: "slider", label: "Target", key: "goal", min: 1, max: 10, initial: 4 },
			{ kind: "badge", text: "Reached", when: { key: "ratio", atLeast: 100 } },
			{ kind: "text", text: "Keep going", when: { key: "{{local.ratio}}", below: 100 } },
			{ kind: "badge", text: "Long", when: { key: "{{words}}", atLeast: 4 } },
			{ kind: "button", label: "More", action: "step", target: "goal", value: 10 },
		] },
	}] });
	const { p, commands, read } = await open(design);
	const slot = p.element("studio-composer");
	const slider = byTag(slot, "input")[0];
	const hidden = () => byTag(slot, "section").map(el => el.hidden);
	assert.equal(slider.getAttribute("type"), "range");
	assert.equal(slider.value, "4");
	enter(p.element("message"), "Test draft only");
	await wait();
	assert.deepEqual(hidden(), [true, false, true]);
	enter(slider, "3");
	await wait();
	assert.deepEqual(hidden(), [false, true, true]);
	assert.equal((await read()).values["goal.goal"], 3);
	enter(p.element("message"), "A second test draft");
	await wait();
	assert.deepEqual(hidden(), [false, true, false]);
	await click(slot, "More");
	assert.equal(slider.value, "10");
	assert.deepEqual(hidden(), [true, false, false]);
	assert.equal((await read()).values["goal.goal"], 10);
	assert.equal(p.element("message").value, "A second test draft");
	assert.deepEqual(commands(), []);
	assert.ok(!p.seen.some(event => JSON.stringify(event.fetch?.body ?? {}).includes("test draft")));
});

it("uses the color wells or exact values on one widget and inherits the page's other colours", async () => {
	const design = compose(blankDesign(), { layout: { paper: "#eef9ff", darkPaper: "#141630" },
		widgets: [{ id: "brief", slot: "composer", title: "Test", body: { kind: "text", text: "Hello" } }] });
	const { p, read } = await open(design);
	const { studioColors } = await p.module("studio-colors.js") as { studioColors(x: object, y?: object): Record<string, string[]> };
	const { slotColors } = await p.module("studio-colors.js") as { slotColors(layout: object, slot: string): { accent: string } };
	const regional = { regions: { composer: { accent: "#123456" }, conversation: { accent: "#fedcab" } } };
	for (const id of ["actions", "composer"]) assert.equal(slotColors(regional, id).accent, "#123456");
	for (const id of ["view", "page", "chat", "welcome", "footer"]) assert.equal(slotColors(regional, id).accent, "#fedcab");
	const plain = studioColors(design.layout), local = studioColors(design.layout, { accent: "#501956", darkAccent: "#ffaaff" });
	assert.deepEqual(local.bg, ["#eef9ff", "#141630"]);
	assert.notDeepEqual(plain.accent, local.accent);
	assert.deepEqual(studioColors(design.layout, { darkPaper: "raw" }), {});
	const panel = p.element("panel-studio");
	byTag(p.element("studio-composer"), "button")[0].onclick!();
	await wait();
	const field = (label: string) => {
		const item = byTag(panel, "input").find(n => n.getAttribute("aria-label") === label);
		assert.ok(item);
		return item;
	};
	const picker = field("Choisir · Couleur d’accent");
	assert.equal(picker.getAttribute("type"), "color");
	enter(picker, "#501956");
	assert.equal(field("Couleur d’accent").value, "#501956");
	enter(field("Accent en mode sombre"), "#ffaaff");
	assert.equal(field("Choisir · Accent en mode sombre").value, "#ffaaff");
	await click(panel, "Aperçu");
	assert.deepEqual((await read()).design, design);
	await click(p.element("studio-bar"), "Appliquer");
	const saved = await read();
	assert.deepEqual(saved.design.layout, design.layout);
	assert.deepEqual(saved.design.widgets[0].colors, { accent: "#501956", darkAccent: "#ffaaff" });
	byTag(p.element("studio-composer"), "button")[0].onclick!();
	await wait();
	enter(field("Couleur d’accent"), "");
	enter(field("Accent en mode sombre"), "");
	await click(panel, "Aperçu");
	await click(p.element("studio-bar"), "Appliquer");
	assert.deepEqual((await read()).design, design);
});

it("Studio previews native dimensions without saving them, resizes mirrored columns and resets only the requested sizes", async () => {
	const design = compose(blankDesign(), { layout: { sessions: "right", codeFont: "serif", radius: 11 },
		widgets: [{ id: "scratch", title: "Scratch", slot: "composer", body: { kind: "field", label: "Keep", key: "text" } }] });
	const { p, commands, read } = await open(design);
	const marker = p.element("studio-layout"), bar = p.element("studio-bar"), message = p.element("message");
	const dimensions = async () => {
		p.element("studio-compose").onclick!(); await wait();
		await click(bar, "Ajuster les dimensions");
	};
	const pane = () => fieldFor(bar, "Largeur des sessions");
	const memo = fieldFor(p.element("studio-composer"), "Keep");
	enter(memo, "Note");
	enter(message, "Keep my draft");
	await dimensions();
	assert.equal(find(bar, "Prévisualiser ces dimensions").disabled, true);
	assert.equal(marker.children.length, 2);
	const [sessions, workshop] = marker.children;
	assert.equal(sessions.getAttribute("aria-valuenow"), "304");
	sessions.onkeydown!(keyOf("ArrowLeft"));
	assert.equal(pane().value, "305");
	workshop.onkeydown!({ ...keyOf("ArrowRight"), shiftKey: true });
	assert.equal(fieldFor(bar, "Largeur de l’atelier").value, "350");
	enter(fieldFor(bar, "Taille du code"), "18");
	assert.match(marker.className, /ui-codeSize/);
	assert.equal(fieldFor(p.element("studio-composer"), "Keep"), memo);
	await click(bar, "Annuler les réglages");
	assert.equal(marker.children.length, 0);
	assert.doesNotMatch(marker.className, /ui-codeSize/);
	assert.deepEqual((await read()).design, design);
	await dimensions();
	sessions.onkeydown!(keyOf("ArrowLeft"));
	assert.equal(pane().value, "304");
	enter(pane(), "360");
	assert.equal(marker.children[0].getAttribute("aria-valuenow"), "360");
	enter(fieldFor(bar, "Taille du code"), "18");
	await click(bar, "Prévisualiser ces dimensions");
	assert.equal(marker.children.length, 0);
	assert.match(marker.className, /ui-codeSize/);
	assert.equal((await read()).revision, 1);
	await click(bar, "Appliquer");
	assert.deepEqual((await read()).design.layout, { ...design.layout, sessionWidth: 360, codeSize: 18 });
	assert.equal(fieldFor(p.element("studio-composer"), "Keep").value, "Note");
	await dimensions();
	await click(bar, "Dimensions par défaut");
	assert.equal(pane().value, "304");
	await click(bar, "Prévisualiser ces dimensions");
	await click(bar, "Appliquer");
	assert.deepEqual((await read()).design.layout, { sessions: "right", codeFont: "serif" });
	assert.equal(message.value, "Keep my draft");
	assert.deepEqual(commands(), []);
});

it("Studio adjusts a chat preview in place, keeping its trial inputs and existing proposal", async () => {
	const { p, read, propose } = await open();
	const design = compose(blankDesign(), { layout: { fontSize: 15 }, widgets: [
		{ id: "note", title: "Draft", slot: "sidebar", body: { kind: "field", key: "text", label: "Temporary" } },
	] });
	const bar = p.element("studio-bar");
	propose(design);
	await click(bar, "Aperçu");
	enter(fieldFor(p.element("studio-sidebar"), "Temporary"), "Not persistent");
	p.element("studio-compose").onclick!(); await wait();
	await click(bar, "Ajuster les dimensions");
	enter(fieldFor(bar, "Taille du texte"), "20");
	await click(bar, "Prévisualiser ces dimensions");
	assert.equal(fieldFor(p.element("studio-sidebar"), "Temporary").value, "Not persistent");
	await click(bar, "Appliquer");
	assert.deepEqual((await read()).design.layout, { fontSize: 20 });
	assert.deepEqual((await read()).values, {});
});

it("previews and resets native area palettes independently and shows each change in review", async () => {
	const design = compose(blankDesign(), { layout: { paper: "#fffdec", darkPaper: "#272512" } });
	const { p, read } = await open(design);
	const targets = ["fils", "scroll", "studio-view", "composer", "studio-actions", "studio-composer", "atelier",
		"topbar", "chips", "studio-header", "studio-tabs", "question", "studio-bar"];
	const palette = (id: string) => {
		const tokens = new Map<string, string>();
		Object.assign(p.element(id), { style: {
			setProperty: (k: string, v: string) => tokens.set(k, v), removeProperty: (k: string) => tokens.delete(k),
		} });
		return tokens;
	};
	const regions = Object.fromEntries(targets.map(id => [id, palette(id)]));
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	const show = async () => {
		p.element("studio-home").onclick!();
		await wait();
		await click(panel, "Disposition");
	};
	const field = (name: string) => tree(panel).find(n => n.getAttribute("aria-label") === name)!;
	const area = (value: string) => enter(field("Couleurs par zone"), value);
	await show();
	area("composer");
	assert.equal(field("Choisir · Couleur de fond").value, "#fffdec");
	enter(field("Couleur de fond"), "#114333");
	area("workshop");
	assert.equal(field("Choisir · Couleur de fond").value, "#fffdec");
	enter(field("Choisir · Couleur d’accent"), "#401175");
	area("header");
	enter(field("Couleur de fond"), "#ffcced");
	area("conversation");
	enter(field("Fond en mode sombre"), "#001130");
	area("sessions");
	enter(field("Couleur de fond"), "#dceffa");
	area("composer");
	assert.equal(field("Couleur de fond").value, "#114333");
	assert.ok(Object.values(regions).every(colors => !colors.size));
	await click(panel, "Aperçu");
	assert.equal(regions.composer.get("--bg"), "light-dark(#114333, #114333)");
	assert.equal(regions.scroll.get("--bg"), "light-dark(#fffdec, #001130)");
	assert.deepEqual(regions.scroll, regions["studio-view"]);
	assert.deepEqual(regions.composer, regions["studio-actions"]);
	assert.deepEqual(regions.composer, regions["studio-composer"]);
	assert.deepEqual(regions.topbar, regions["studio-tabs"]);
	assert.deepEqual(regions.topbar, regions["studio-header"]);
	assert.deepEqual(regions.topbar, regions.chips);
	assert.notDeepEqual(regions.atelier, regions.composer);
	assert.notDeepEqual(regions.fils, regions.topbar);
	assert.equal(regions.question.size, 0);
	assert.equal(regions["studio-bar"].size, 0);
	await click(bar, "Voir l’original");
	assert.ok(Object.values(regions).every(colors => !colors.size));
	assert.deepEqual((await read()).design, design);
	await click(bar, "Aperçu");
	await click(bar, "Détails");
	assert.match(panel.textContent, /Zone de rédaction · Couleur de fond.*#114333/);
	assert.doesNotMatch(panel.textContent, /\[object Object\]/);
	await click(panel, "Aperçu");
	await click(bar, "Appliquer");
	const before = (await read()).design.layout;
	assert.deepEqual(before.regions, {
		composer: { paper: "#114333" }, workshop: { accent: "#401175" }, header: { paper: "#ffcced" },
		conversation: { darkPaper: "#001130" }, sessions: { paper: "#dceffa" },
	});
	await show();
	area("composer");
	await click(panel, "Hériter de la palette générale");
	assert.equal(field("Choisir · Couleur de fond").value, "#fffdec");
	await click(panel, "Aperçu");
	assert.equal(regions.composer.size, 0);
	assert.ok(regions.atelier.size);
	await click(bar, "Appliquer");
	await click(bar, "Annuler");
	assert.deepEqual((await read()).design.layout, before);
});

it("edits a nested appearance, previews inherited colours and restores the group defaults", async () => {
	const design = compose(blankDesign(), { layout: { paper: "#fffdec" }, widgets: [{
		id: "brief", title: "Test", slot: "composer", colors: { accent: "#456789" },
		body: { kind: "stack", children: [{ kind: "heading", text: "Mots · {{words}}" }] },
	}] });
	const { p, read } = await open(design);
	const panel = p.element("panel-studio"), area = p.element("studio-composer");
	const select = (where: ElementDouble, label: string) => {
		const control = tree(where).find(el => el.getAttribute("aria-label") === label);
		assert.ok(control, label);
		return control;
	};
	const edit = async () => {
		byTag(area, "button")[0].onclick!();
		await wait();
		await click(panel, "Apparence du bloc");
		await click(panel, "Apparence du bloc");
		return tree(panel).filter(e => e.className === "se-appearance");
	};
	const [outer, inner] = await edit();
	assert.ok(!outer.textContent.includes("Icône du bloc"));
	assert.ok(!inner.textContent.includes("Style du bouton"));
	assert.equal(select(inner, "Choisir · Couleur d’accent").value, "#456789");
	assert.equal(select(inner, "Choisir · Couleur de fond").value, "#fffdec");
	enter(select(outer, "Couleur de fond"), "#114333");
	assert.equal(select(inner, "Choisir · Couleur de fond").value, "#114333");
	assert.equal(select(inner, "Choisir · Fond en mode sombre").value, "#114333");
	enter(select(outer, "Fond en mode sombre"), "#112233");
	assert.equal(select(inner, "Choisir · Fond en mode sombre").value, "#112233");
	enter(select(outer, "Fond et cadre"), "card");
	enter(select(inner, "Taille du texte"), "display");
	enter(select(inner, "Police du bloc"), "serif");
	enter(select(inner, "Alignement"), "center");
	enter(select(inner, "Icône du bloc"), "write");
	const shown = (root: ElementDouble) => tree(root).some(n => n.className.includes("sw-size-display") &&
		n.className.includes("sw-align-center") && n.className.includes("sw-font-serif"));
	assert.ok(shown(panel));
	assert.ok(!shown(area));
	await click(panel, "Aperçu");
	assert.ok(shown(area));
	await click(p.element("studio-bar"), "Appliquer");
	const body = (await read()).design.widgets[0].body;
	assert.deepEqual(body.look, { surface: "card" });
	assert.deepEqual(body.colors, { paper: "#114333", darkPaper: "#112233" });
	assert.deepEqual(body.children![0].look, { size: "display", font: "serif", align: "center", icon: "write" });
	for (const words of ["un", "un deux"]) {
		enter(p.element("message"), words);
		await wait();
		const heading = byTag(area, "h4")[0];
		assert.match(heading.textContent, new RegExp("Mots · " + words.split(" ").length));
		assert.equal(byTag(heading, "svg").length, 1);
	}
	const sections = await edit();
	await click(sections[1], "Rétablir l’apparence héritée");
	await click(panel, "Rétablir l’apparence héritée");
	await click(panel, "Aperçu");
	await click(p.element("studio-bar"), "Appliquer");
	assert.deepEqual((await read()).design, design);
});

it("addresses a nested block by position for an AI edit without attaching its text or sending the draft", async () => {
	const design = compose(blankDesign(), { widgets: [{
		id: "brief", title: "Scratchpad", slot: "composer", body: { kind: "stack", children: [
			{ kind: "field", label: "Topic", key: "subject" },
			{ kind: "row", children: [
				{ kind: "button", action: "insert", label: "First", text: "First selection" },
				{ kind: "button", action: "insert", label: "Second", text: "Second selection" },
			] },
		] },
	}] });
	const { p, commands, read } = await open(design);
	const slot = p.element("studio-composer");
	const panel = p.element("panel-studio");
	enter(p.element("message"), "Keep this");
	enter(byTag(slot, "input")[0], "Private subject");
	byTag(slot, "button")[0].onclick!();
	await wait();
	const targets = byTag(panel, "button").filter(b => b.textContent === "Cibler avec l’IA");
	assert.equal(targets.length, 4);
	targets[3].onclick!();
	await wait();
	const prompt = p.element("message").value;
	assert.match(prompt, /^Keep this\n\n.*compose_ui.*brief.*\[1,1\]/);
	assert.doesNotMatch(prompt, /Scratchpad|Private|selection|Second|First/);
	assert.equal(p.element("settings-modal").hidden, true);
	assert.equal((await read()).values["brief.subject"], "Private subject");
	assert.deepEqual(commands(), []);
});

it("groups an existing input in the editor and adds a sibling without replacing its saved value", async () => {
	const original = { kind: "field", label: "My wording", key: "topic" };
	const { p, commands, read } = await open(compose(blankDesign(), { widgets: [
		{ id: "plan", title: "Work", slot: "composer", body: original },
	] }));
	const slot = p.element("studio-composer"), panel = p.element("panel-studio");
	enter(byTag(slot, "input")[0], "Private");
	byTag(slot, "button")[0].onclick!();
	await wait();
	const choose = (name: string, value: string) => enter(byTag(panel, "select").find(s => s.getAttribute("aria-label") === name)!, value);
	choose("Grouper dans", "grid");
	await click(panel, "Dégrouper");
	choose("Grouper dans", "row");
	choose("Type de bloc", "button");
	await click(panel, "Ajouter un bloc");
	await click(panel, "Monter");
	await click(panel, "Aperçu");
	assert.equal(byTag(slot, "input")[0].value, "");
	await click(p.element("studio-bar"), "Appliquer");
	const body = (await read()).design.widgets[0].body;
	assert.equal(body.kind, "row");
	assert.deepEqual(body.children![1], original);
	assert.equal(body.children![0].kind, "button");
	assert.equal(byTag(slot, "input")[0].value, "Private");
	assert.deepEqual(commands(), []);
});

it("opens a configured settings tab on click without applying a setting or sending a command", async () => {
	const entry = (target: string) => ({ kind: "button", label: "My settings", action: "settings", target });
	const widget = (target: string) => ({ widgets: [{ id: "prefs", title: "Preferences", slot: "actions", body: entry(target) }] });
	for (const target of ["permissions", "save", "other", "notifications", "send"]) assert.throws(() => compose(blankDesign(), widget(target)));
	for (const target of ["harness", "language", "studio", "shortcuts", "appearance"]) {
		const { p, commands, read } = await open(compose(blankDesign(), widget(target)), true);
		assert.equal(p.element("settings-modal").hidden, true);
		await click(p.element("studio-actions"), "My settings");
		assert.equal(p.element("settings-modal").hidden, false);
		assert.equal(p.element("panel-" + target).hidden, false);
		assert.ok(!p.seen.some(event => event.fetch?.url.endsWith("/save")));
		assert.equal((await read()).revision, 1);
		assert.deepEqual(commands(), []);
	}
});

for (const desktop of [false, true]) {
	it("reads only a chosen design into Source and ignores stale file reads " + (desktop ? "on desktop" : "in the browser"), async () => {
		const { p, read, commands } = await open(compose(blankDesign(), { layout: { density: "compact" } }));
		const panel = p.element("panel-studio");
		p.element("studio-home").onclick!();
		await wait();
		await click(panel, "Source");
		const field = () => byTag(panel, "textarea")[0];
		const file = () => byTag(panel, "input").find(e => e.getAttribute("type") === "file")!;
		assert.ok(file());
		assert.ok(file().getAttribute("accept")?.includes(".json"));
		const original = field().value;
		const choose = (text: () => Promise<string>, size = 200) => {
			const picker = file();
			Object.assign(picker, { files: [{ size, text }] });
			picker.onchange!();
			return wait();
		};
		let opened = 0;
		await choose(async () => { opened++; return original; }, 256 * 1024 + 1);
		assert.equal(opened, 0);
		assert.ok(panel.textContent.includes("256 Kio"));
		await choose(async () => "not a design");
		assert.ok(panel.textContent.includes("JSON valide"));
		await choose(async () => JSON.stringify({ ...blankDesign(), extra: "unrelated file" }));
		assert.ok(!panel.textContent.includes("unrelated file"));
		assert.equal(field().value, original);
		const design = compose(blankDesign(), { layout: { density: "airy" }, widgets: [
			{ id: "file", title: "From a file", slot: "composer", body: { kind: "button", label: "Ask", action: "insert", text: "My question" } },
		] });
		const json = JSON.stringify(design);
		let finish!: (value: string) => void;
		await choose(() => new Promise(resolve => { finish = resolve; }));
		enter(field(), "new text");
		finish(json);
		await wait();
		assert.equal(field().value, "new text");
		await choose(() => new Promise(resolve => { finish = resolve; }));
		await choose(async () => json);
		finish(original);
		await wait();
		assert.deepEqual(JSON.parse(field().value), design);
		assert.ok(panel.textContent.includes("Composition chargée"));
		assert.equal((await read()).revision, 1);
		assert.equal(p.element("studio-composer").children.length, 0);
		await click(panel, "Ajouter seulement les widgets");
		await click(panel, "Aperçu");
		assert.equal((await read()).revision, 1);
		await click(p.element("studio-composer"), "Ask");
		assert.equal(p.element("message").value, "My question");
		await click(p.element("studio-bar"), "Appliquer");
		const applied = await read();
		assert.equal(applied.design.layout.density, "compact");
		assert.deepEqual(applied.design.widgets, design.widgets);
		assert.deepEqual(commands(), []);
	});
}

it("inserts live and local references at the selection and limits formula and action targets", async () => {
	const design = compose(blankDesign(), { widgets: [{
		id: "helper", slot: "composer", title: "Shortcuts",
		computed: [{ key: "n", op: "sum", args: [1, 2] }, { key: "later", op: "length", args: ["{{local.topic}}"] }],
		body: { kind: "stack", children: [
			{ kind: "field", key: "topic", label: "Subject" },
			{ kind: "check", key: "show", label: "Show" },
			{ kind: "button", action: "toggle", target: "show", label: "Flip" },
			{ kind: "button", action: "insert", text: "On ???.", label: "Write" },
		] },
	}] });
	const { p, commands, read } = await open(design);
	const slot = p.element("studio-composer"), panel = p.element("panel-studio");
	enter(byTag(slot, "input")[0], "Private");
	byTag(slot, "button")[0].onclick!();
	await wait();
	const picker = (name: string) => {
		const select = byTag(panel, "select").find(s => s.getAttribute("aria-label") === "Donnée à insérer dans « " + name + " »")!;
		assert.ok(select.children.length > 1, "options are ready before the native picker opens");
		select.focus();
		return select;
	};
	const apply = async (select: ElementDouble, token: string) => {
		enter(select, token);
		await click(select.parentElement!, "Insérer");
	};
	const target = picker("Identifiant du champ");
	assert.ok(target.textContent.includes("Show"));
	assert.doesNotMatch(target.textContent, /Private|Subject|Brouillon|local\./);
	const shortcut = byTag(panel, "input").find(f => f.getAttribute("aria-label") === "Raccourci après // (facultatif)")!;
	enter(shortcut, "planet");
	const text = byTag(panel, "textarea").find(f => f.value === "On ???.")!;
	text.setSelectionRange(3, 6);
	const choices = picker("Texte");
	assert.match(choices.textContent, /Subject.*\{\{local\.topic\}\}/);
	assert.ok(choices.textContent.includes("Mots du brouillon"));
	assert.ok(!choices.textContent.includes("Private"));
	await apply(choices, "{{local.topic}}");
	assert.equal(text.value, "On {{local.topic}}.");
	assert.equal(text.selectionStart, text.value.length - 1);
	const args = byTag(panel, "input").find(f => f.value === "1, 2")!;
	args.setSelectionRange(3, 3);
	const numeric = picker("Valeurs ou références");
	assert.doesNotMatch(numeric.textContent, /\{\{local\.(n|later)\}\}/);
	await apply(numeric, "{{words}}");
	assert.equal(args.value, "1, {{words}}");
	await click(panel, "Aperçu");
	enter(byTag(slot, "input")[0], "Mars");
	await click(slot, "Write");
	assert.equal(p.element("message").value, "On Mars.");
	const field = p.element("message");
	enter(field, "Try //planet");
	assert.equal(snippetKeys(field)("Tab"), true);
	assert.equal(field.value, "Try On Mars.");
	assert.deepEqual(commands(), []);
	assert.equal((await read()).values["helper.topic"], "Private");
});

it("rehearses a speech from a word count, keeps unrelated palettes and never sends the draft", async () => {
	const browser = componentBrowser();
	const original = compose(blankDesign(), { layout: { regions: { header: { accent: "#345555" } } } });
	const { p, commands, read } = await open(original, false, browser);
	const panel = p.element("panel-studio"), view = p.element("studio-view"), bar = p.element("studio-bar");
	const message = p.element("message"), draft = "privé ".repeat(210);
	enter(message, draft);
	p.element("studio-home").onclick!();
	await wait();
	const item = byTag(panel, "button").find(b => b.className === "se-design" && b.textContent.startsWith("Prise de parole"));
	assert.ok(item);
	item.onclick!();
	await wait();
	assert.equal(browser.calls.length, 0);
	await click(view, "Essayer le code");
	const shown = (text: string) => until(() => view.textContent.includes(text));
	await shown("1 min 30 s");
	assert.match(view.textContent, /210 \/ 420 mots/);
	assert.equal(byTag(view, "canvas").length, 1);
	const input = (label: string) => byTag(view, "input").find(n => n.getAttribute("aria-label") === label)!;
	enter(input("Durée cible (min)"), "1");
	await shown("Mots en trop70");
	enter(input("Mots par minute"), "100");
	await shown("Mots en trop110");
	assert.match(view.textContent, /2 min 6 s/);
	await click(view, "Réinitialiser");
	await shown("Mots disponibles210");
	assert.equal(input("Durée cible (min)").value, "3");
	assert.deepEqual((await read()).design, original);
	assert.ok(browser.calls.every(call => !JSON.stringify(call.input).includes("privé")));
	await click(view, "Brouillon · Adapter à l’oral");
	assert.ok(message.value.startsWith("Adapte ce texte à l’oral en 420 mots maximum."));
	assert.ok(message.value.endsWith(draft));
	await click(bar, "Appliquer");
	const final = await read();
	assert.deepEqual(final.values, {});
	assert.deepEqual(final.design.widgets.map(w => w.id), ["rehearsal", "topic-wheel", "pad", "lists"]);
	assert.deepEqual(final.design.layout.regions, {
		header: { accent: "#345555" }, sessions: { paper: "#173337", accent: "#b5e5c4" },
		composer: { paper: "#f0f8f2", accent: "#20554a", darkPaper: "#1d3534", darkAccent: "#aff0cb" },
	});
	assert.deepEqual(commands(), []);
});

it("previews complete workspaces without overwriting existing widgets, then accepts or refines them", async () => {
	const original = compose(blankDesign(), { layout: { radius: 16 }, widgets: [{
		id: "goal", slot: "sidebar", title: "Existing", body: { kind: "note", key: "pad", label: "Local" },
	}] });
	const { p, commands, read } = await open(original);
	const panel = p.element("panel-studio"), bar = p.element("studio-bar");
	const choose = async (label: string) => {
		p.element("studio-home").onclick!();
		await wait();
		const item = byTag(panel, "button").find(b => b.className === "se-design" && b.textContent.startsWith(label));
		assert.ok(item, label);
		item.onclick!();
		await wait();
		assert.ok(p.element("settings-modal").hidden);
		assert.equal((await read()).revision, 1);
	};
	enter(byTag(p.element("studio-sidebar"), "textarea")[0], "Private");
	await choose("Lecture");
	assert.equal(byTag(p.element("studio-composer"), "canvas").length, 1);
	await click(bar, "Écarter");
	await choose("Suivi de projet");
	assert.equal(p.element("studio-view").children.length, 1);
	await click(bar, "Écarter");
	await choose("Rédaction");
	assert.equal(p.element("studio-actions").children.length, 1);
	await click(bar, "Ajuster avec l’IA");
	assert.ok(p.element("studio-context").textContent.includes("Composition jointe"));
	assert.doesNotMatch(p.element("message").value, /Private|Existing|goal/);
	await click(bar, "Appliquer");
	const state = await read();
	assert.equal(state.design.layout.radius, 16);
	assert.equal(state.design.layout.font, "serif");
	assert.deepEqual(state.design.widgets.map(w => w.id), ["goal", "goal-2", "format", "pad"]);
	assert.deepEqual(state.design.widgets[0], original.widgets[0]);
	assert.equal(state.values["goal.pad"], "Private");
	assert.deepEqual(commands(), []);
});
