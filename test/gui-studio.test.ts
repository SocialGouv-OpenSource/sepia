import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { blankDesign, checkedDesign, compose, kinds, type Design } from "../extensions/shared/studio-design.ts";
import { studioRequest } from "../gui/studio.ts";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { cookieJar, desktopWindow, type ElementDouble, Feed, page } from "./fixtures/gui-page.ts";

const tree = (e: ElementDouble): ElementDouble[] => [e, ...e.children.flatMap(tree)];
const byTag = (root: ElementDouble, tag: string) => tree(root).filter(e => e.localName === tag);
const find = (root: ElementDouble, label: string) => {
	const node = byTag(root, "button").find(b => b.textContent === label || b.getAttribute("aria-label") === label);
	assert.ok(node, label);
	return node;
};
const wait = () => new Promise(resolve => setTimeout(resolve, 30));
async function click(root: ElementDouble, label: string) { find(root, label).onclick!(); await wait(); }
function enter(input: ElementDouble, text: string) { input.value = text; input.oninput?.(); input.onchange?.(); }
async function open(design = blankDesign(), desktop = false) {
	const home = mkdtempSync(join(tmpdir(), "sepia-widget-"));
	const initial = await studioRequest(home, { action: "save", revision: 0, design });
	const app = desktopWindow();
	const feed = new Feed();
	feed.push({ type: "snapshot", threads: [], folders: contract.folders });
	const p = await page(desktop ? "" : "#code", async (url, body) => {
		if (url === "/api/key") return { status: 200, body: { key: "fake" } };
		if (url === "/api/attention") return { status: 200, body: feed };
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/studio") {
			const data = body as Record<string, unknown>;
			if (data.action === "discard") return { status: 200, body: {} };
			return { status: 200, body: await studioRequest(home, data.action === "apply"
				? { action: "save", design: data.design, revision: data.revision } : data) };
		}
		return { status: 200, body: {} };
	}, undefined, { permission: "default" }, cookieJar(), desktop ?
		{ protocol: "wails:", go: app.go, runtime: app.runtime, languages: ["fr-FR"] } : { languages: ["fr-FR"] });
	await wait();
	const commands = () => p.seen.filter(entry => ["/api/command", "/api/new", "/api/answer"].includes(entry.fetch?.url ?? ""));
	const propose = (next: Design, sequence = 1) => p.event({ type: "studio", proposal: { design: next, revision: initial.revision, sequence } });
	return { p, propose, commands, read: () => studioRequest(home, { action: "read" }), feed };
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
		p.element("studio-home").onclick!(); await wait();
		await click(panel, "Rétablir");
		assert.equal(slot.children.length, 1);
		assert.deepEqual(commands(), []);
	});
}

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
	await wait();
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
