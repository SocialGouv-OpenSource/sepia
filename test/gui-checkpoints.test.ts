import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { EN } from "../gui/page/en.js";
import { FR } from "../gui/page/fr.js";
import { check, FOLDERS, folders } from "./fixtures/gui-l9a-api.ts";
import { page, type ElementDouble } from "./fixtures/gui-page.ts";

const group = folders.folders[0];
const folder = group.id;
const project = group.path;
const pair = "f".repeat(96), revision = "a".repeat(96);
const changes = [
	{ id: "1".repeat(96), path: "other", kind: "delete", currentMode: 0o600, previousMode: 0, diff: "--- a/other\n+++ /dev/null\n-gone\n" },
	{ id: "2".repeat(96), path: "lib/a", kind: "add", currentMode: 0, previousMode: 0o640, createParents: ["lib"], diff: "--- /dev/null\n+++ b/lib/a\n+<b>literal</b>\n" },
	{ id: "3".repeat(96), path: "mode", kind: "modify", currentMode: 0o700, previousMode: 0o600, diff: "" },
];
const review = { status: "review", enabled: true, project, pair, revision, blocked: 2, changes };
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
const tick = () => new Promise<void>((done) => setImmediate(done));
const choose = (input: ElementDouble, checked = true) => { input.checked = checked; input.onchange!(); };

type Command = { action: string; files?: string[] };
async function setup(reply: (request: Command) => unknown) {
	const requests: Command[] = [];
	const p = await page("", async (route, body) => {
		assert.equal(route, "/api/checkpoints");
		requests.push(body as Command);
		return { status: 200, body: await reply(body as Command) };
	});
	const panel = await p.module("panel.js") as { attentionIs(record: unknown): void };
	const offer = (checkpoints: string[]) => {
		const view = { ...folders, checkpoints };
		assert.deepEqual(check(FOLDERS, view), []);
		panel.attentionIs({ type: "snapshot", threads: [], folders: view, atWork: 0 });
	};
	offer([folder]);
	const module = await p.module("checkpoints.js") as { showCheckpoints(id: string, project: string, available: () => boolean): Promise<void> };
	const picker = p.element("picker");
	const button = (text: unknown) => within(picker).find((e) => e.localName === "button" && e.textContent === text);
	const click = async (text: unknown) => { const node = button(text); assert.ok(node, String(text)); node.onclick!(); await tick(); };
	const inputs = () => within(picker).filter((e) => e.localName === "input");
	const open = () => module.showCheckpoints(folder, project, () => true);
	return { p, requests, offer, picker, button, click, inputs, open };
}

it("checkpoint menu belongs only to advertised strict folders and drops obsolete grants", async () => {
	const { p, requests, offer, picker, inputs, click, button } = await setup(() => review);
	const more = async (label: string) => {
		const groups = p.element("groups");
		const title = String(FR["panel.folderActions"]).replace("{label}", label);
		within(groups).find((e) => e.getAttribute("title") === title)!.onclick!();
		await tick();
		return within(groups).find((e) => e.getAttribute("role") === "menuitem" && e.textContent === FR["checkpoint.title"]);
	};
	assert.ok(await more("iterion") === undefined);
	const entry = await more(group.label);
	assert.ok(entry);
	entry.onclick!();
	await tick();
	assert.deepEqual(requests, [{ action: "review", folder }]);
	assert.equal(picker.hidden, false);
	assert.ok(picker.isConnected);
	assert.equal(p.element("sheet").getAttribute("aria-pressed"), "false");
	choose(inputs()[0]);
	await click(FR["checkpoint.restore"]);
	assert.ok(button(FR["checkpoint.confirmRestore"]));
	offer([]);
	await click(FR["checkpoint.confirmRestore"]);
	assert.equal(requests.length, 1);
	assert.ok(picker.hidden);
	assert.ok(await more(group.label) === undefined);
});

it("checkpoint review shows literal diffs and freezes only the checked files for one confirmation", async () => {
	const { p, requests, picker, inputs, open, button, click } = await setup((q) =>
		q.action === "review" ? review : { status: "restored", restored: q.files });
	await open();
	assert.ok(picker.textContent.includes(project));
	assert.ok(picker.textContent.includes("2 fichiers exclus"));
	const diffs = within(picker).filter((e) => e.localName === "pre" && e.className === "diff");
	assert.deepEqual(diffs.map((e) => e.textContent), changes.slice(0, 2).map((row) => row.diff));
	assert.ok(picker.textContent.includes("0600 → —"));
	assert.ok(picker.textContent.includes("— → 0640"));
	assert.ok(picker.textContent.includes("0700 → 0600"));
	assert.equal(within(picker).some((e) => e.localName === "b"), false);
	assert.deepEqual(inputs().map((e) => e.getAttribute("aria-label")), changes.map((row) => row.path));
	assert.ok(inputs().every((e) => !e.checked));
	assert.ok(button(FR["checkpoint.restore"])!.disabled);
	const previous = inputs();
	choose(previous[2]);
	choose(previous[1]);
	assert.equal(button(FR["checkpoint.restore"])!.disabled, false);
	await click(FR["checkpoint.restore"]);
	assert.equal(requests.length, 1);
	assert.equal(inputs().length, 0);
	assert.ok(!picker.textContent.includes("other"));
	for (const text of [project, "lib/a", "mode", "Créer le dossier · lib (0700)", "— → 0640", "0700 → 0600"]) {
		assert.ok(picker.textContent.includes(text), text);
	}
	const stale = button(FR["checkpoint.confirmRestore"])!;
	choose(previous[0]);
	const i18n = await p.module("i18n.js") as { speak(choice: string): void };
	i18n.speak("en");
	stale.onclick!();
	await tick();
	assert.equal(requests.length, 1);
	const yes = button(EN["checkpoint.confirmRestore"])!;
	yes.onclick!();
	yes.onclick!();
	await tick();
	assert.deepEqual(requests, [
		{ folder, action: "review" },
		{ folder, action: "restore", revision, files: [changes[1].id, changes[2].id], confirm: true },
	]);
	assert.ok(picker.textContent.includes(String(EN["checkpoint.restored"])));
});

it("checkpoint mode changes use separate confirmations and discard only the reviewed pair", async () => {
	for (const enabled of [false, true]) {
		const { requests, open, click, button, picker } = await setup((request) => request.action === "review" ?
			{ ...review, enabled, pair: enabled ? pair : "", changes: [], blocked: 0, revision: enabled ? revision : "" }
			: { status: enabled ? "disabled" : "enabled" });
		await open();
		assert.ok(button(FR["checkpoint.restore"]) === undefined);
		const ask = FR[enabled ? "checkpoint.disable" : "checkpoint.enable"];
		await click(ask);
		assert.equal(requests.length, 1);
		assert.ok(picker.textContent.includes(project));
		assert.ok(picker.textContent.includes(String(FR[enabled ? "checkpoint.discard" : "checkpoint.capture"])));
		await click(FR["checkpoint.back"]);
		await click(ask);
		assert.deepEqual(requests, [{ folder, action: "review" }, { folder, action: "review" }]);
		await click(FR[enabled ? "checkpoint.confirmDisable" : "checkpoint.confirmEnable"]);
		assert.deepEqual(requests[2], enabled ? { folder, action: "disable", revision: pair, confirm: true } : { folder, action: "enable", confirm: true });
		assert.ok(picker.textContent.includes(String(FR[enabled ? "checkpoint.disabled" : "checkpoint.enabled"])));
	}
});

it("checkpoint review above the file limit still permits a confirmed exit", async () => {
	const { picker, requests, open, inputs, button, click } = await setup((request) =>
		request.action === "review" ? { ...review, limited: true, changes: [], blocked: 0, revision: "" } : { status: "disabled" });
	await open();
	assert.ok(picker.textContent.includes(String(FR["checkpoint.limited"])));
	assert.ok(!picker.textContent.includes(String(FR["checkpoint.noChanges"])));
	assert.equal(inputs().length, 0);
	assert.ok(button(FR["checkpoint.restore"]) === undefined);
	await click(FR["checkpoint.disable"]);
	assert.equal(requests.length, 1);
	await click(FR["checkpoint.confirmDisable"]);
	assert.deepEqual(requests[1], { folder, action: "disable", revision: pair, confirm: true });
});

it("checkpoint selection bounds are enforced before confirmation", async () => {
	const files = Array.from({ length: 25 }, (_, i) => ({ ...changes[0], id: i.toString(16).padStart(96, "0"), path: "file" + i }));
	const { open, inputs, button, click, requests } = await setup(() => ({ ...review, changes: files }));
	await open();
	await click(FR["checkpoint.restore"]);
	assert.ok(button(FR["checkpoint.confirmRestore"]) === undefined);
	for (const file of inputs()) choose(file);
	assert.ok(button(FR["checkpoint.restore"])!.disabled);
	await click(FR["checkpoint.restore"]);
	assert.ok(button(FR["checkpoint.confirmRestore"]) === undefined);
	choose(inputs()[24], false);
	assert.equal(button(FR["checkpoint.restore"])!.disabled, false);
	await click(FR["checkpoint.restore"]);
	assert.ok(button(FR["checkpoint.confirmRestore"]));
	assert.equal(requests.length, 1);
});

it("checkpoint failures require a new preview and never repeat a submitted write", async () => {
	let response = "busy";
	const { requests, open, click, inputs, picker, button } = await setup((q) => {
		if (q.action === "review") return review;
		if (response === "missing") return { status: "restored", restored: [] };
		if (response === "lost") throw new Error("transport detail");
		return { status: response };
	});
	for (response of ["busy", "capacity", "refused", "recovery", "conflict", "lost", "missing"]) {
		const before = requests.length;
		if (before === 0) await open();
		else await click(FR["checkpoint.refresh"]);
		assert.ok(inputs().every((e) => !e.checked));
		choose(inputs()[1]);
		await click(FR["checkpoint.restore"]);
		await click(FR["checkpoint.confirmRestore"]);
		const key = response === "lost" || response === "missing" ? "unknown" : response;
		assert.ok(picker.textContent.includes(String(FR["checkpoint." + key])), key);
		assert.ok(!picker.textContent.includes("transport detail"));
		assert.ok(button(FR["checkpoint.confirmRestore"]) === undefined);
		assert.equal(requests.length, before + 2);
	}
});

it("checkpoint review drops late replies and refuses a different project", async () => {
	let resolve!: (value: unknown) => void;
	const { open, picker, button, click } = await setup(() => new Promise((done) => { resolve = done; }));
	const first = open();
	await click(FR["settings.close"]);
	resolve(review);
	await first;
	assert.ok(picker.hidden);
	const second = open();
	resolve({ ...review, project: "/other" });
	await second;
	assert.ok(button(FR["checkpoint.restore"]) === undefined);
	assert.ok(!picker.textContent.includes("lib/a"));
	assert.ok(picker.textContent.includes(String(FR["checkpoint.refused"])));
});
