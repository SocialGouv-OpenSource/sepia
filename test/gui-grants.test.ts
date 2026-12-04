import assert from "node:assert/strict";
import { it } from "node:test";
import { Feed, page, type ElementDouble } from "./fixtures/gui-page.ts";
import * as contract from "./fixtures/gui-l9a-api.ts";

type Panel = { grantElement: ElementDouble; grantControls(): ElementDouble[]; grantsThread(id?: string): void; grantsStatus(raw: string): void; refreshGrants(): Promise<void> };
type Checkbox = ElementDouble & { checked: boolean; onchange(): void };
type Answer = { status: number; body: unknown };
const snapshot = (revision: number, active = true, name = "Reviewer") => ({ revision, grants: [{ id: "grant1", name, provider: "openai", model: "sol", scope: "session", active }] });
const pause = () => new Promise(resolve => setTimeout(resolve, 25));
async function view(answer: (url: string, body: Record<string, unknown>) => Answer | Promise<Answer> | undefined = () => undefined) {
	const p = await page("#code", (url, body) => {
		const given = answer(url, body as Record<string, unknown>); if (given) return given;
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/attention") { const feed = new Feed(); feed.push({ type: "snapshot", threads: [], folders: contract.folders }); return { status: 200, body: feed }; }
		return { status: 200, body: {} };
	}, undefined, undefined, undefined, { languages: ["en"] });
	await pause();
	return { p, panel: await p.module("grants-panel.js") as Panel };
}
const checkbox = (panel: Panel) => panel.grantControls().find(node => node.localName === "input") as Checkbox;

it("changes a grant with its displayed revision and never overwrites a newer streamed decision", async () => {
	let release!: (answer: Answer) => void;
	const saved = new Promise<Answer>(resolve => { release = resolve; });
	const changes: Record<string, unknown>[] = [];
	const { panel } = await view((url, body) => {
		if (url === "/api/grants/list") return { status: 200, body: snapshot(3) };
		if (url === "/api/grants/change") { changes.push(body); return saved; }
	});
	panel.grantsThread("t1"); await panel.refreshGrants();
	assert.equal(checkbox(panel).checked, true);
	const input = checkbox(panel); input.checked = false; input.onchange(); await pause();
	assert.deepEqual(changes, [{ thread: "t1", id: "grant1", active: false, revision: 3 }]);
	assert.ok(panel.grantControls().every(node => node.hasAttribute("disabled")));
	panel.grantsStatus(JSON.stringify(snapshot(8, false)));
	release({ status: 200, body: snapshot(7, true) }); await pause();
	assert.equal(checkbox(panel).checked, false);
	assert.equal(panel.grantControls().some(node => node.hasAttribute("disabled")), false);
});

it("does not show another session's delayed grants and clears the panel when no session is selected", async () => {
	let release!: (answer: Answer) => void;
	const old = new Promise<Answer>(resolve => { release = resolve; });
	const { panel, p } = await view((url, body) => url === "/api/grants/list" ? body.thread === "t1" ? old : { status: 200, body: snapshot(2, false, "Second") } : undefined);
	panel.grantsThread("t1"); const pending = panel.refreshGrants();
	panel.grantsThread("t2"); await panel.refreshGrants();
	release({ status: 200, body: snapshot(99, true, "First") }); await pending;
	// A stale snapshot hidden by the old request’s finalizer must not appear at the next redraw.
	const words = await p.module("words.js") as { useLanguage(language: string): void }; words.useLanguage("fr"); words.useLanguage("en");
	assert.match(panel.grantElement.textContent, /Second/); assert.doesNotMatch(panel.grantElement.textContent, /First/);
	assert.equal(checkbox(panel).checked, false);
	panel.grantsThread(undefined); await panel.refreshGrants();
	assert.equal(panel.grantControls().length, 0);
	assert.match(panel.grantElement.textContent, /Open a session/);
	assert.equal(p.seen.filter(record => record.fetch?.url === "/api/grants/list").length, 2);
});

it("keeps public names unchanged across language changes and reports a failed update without claiming it was saved", async () => {
	const name = "review <script> {name}";
	const { panel, p } = await view(url => url === "/api/grants/list" ? { status: 200, body: { ...snapshot(1, true, name), grants: [{ ...snapshot(1).grants[0], name, scope: "project" }] } } : url === "/api/grants/change" ? { status: 503, body: { error: "server.stopping", params: {} } } : undefined);
	panel.grantsThread("t1"); await panel.refreshGrants();
	assert.match(panel.grantElement.textContent, /This project/);
	const words = await p.module("words.js") as { useLanguage(language: string): void }; words.useLanguage("fr");
	assert.match(panel.grantElement.textContent, /Ce projet/);
	assert.ok(panel.grantElement.textContent.includes(name));
	const input = checkbox(panel); input.checked = false; input.onchange(); await pause();
	assert.equal(checkbox(panel).checked, true);
	assert.match(panel.grantElement.textContent, /arrêt|ferme|arrête/);
});

it("does not let a detached grant checkbox change a newer snapshot or another session", async () => {
	const changes: Record<string, unknown>[] = [];
	const { panel } = await view((url, body) => {
		if (url === "/api/grants/list") return { status: 200, body: snapshot(3) };
		if (url === "/api/grants/change") { changes.push(body); return { status: 200, body: snapshot(4, false) }; }
	});
	panel.grantsThread("t1"); await panel.refreshGrants();
	const beforeStream = checkbox(panel);
	panel.grantsStatus(JSON.stringify(snapshot(8, false)));
	beforeStream.checked = true; beforeStream.onchange(); await pause();
	assert.deepEqual(changes, []);
	const beforeSwitch = checkbox(panel);
	panel.grantsThread("t2"); await panel.refreshGrants();
	beforeSwitch.checked = false; beforeSwitch.onchange(); await pause();
	assert.deepEqual(changes, []);
	const current = checkbox(panel); current.checked = false; current.onchange(); await pause();
	assert.deepEqual(changes, [{ thread: "t2", id: "grant1", active: false, revision: 3 }]);
});

it("mounts the selected session's grants in settings and routes its status away from the raw transcript", async () => {
	const { panel, p } = await view(url => url === "/api/grants/list" ? { status: 200, body: snapshot(3) } : undefined);
	const settings = await p.module("settings.js") as { settingsFor(id?: string): void };
	const modal = await p.module("settings-modal.js") as { openSettings(): void; keyOfTheSettings(event: unknown): (() => void) | undefined };
	settings.settingsFor("t1"); modal.openSettings(); p.element("tab-providers").onclick!(); await pause();
	assert.ok(p.element("provider-grants").contains(panel.grantElement));
	assert.match(p.element("provider-grants").textContent, /Reviewer/);
	assert.deepEqual(p.seen.flatMap(row => row.fetch?.url === "/api/grants/list" ? [row.fetch.body] : []), [{ thread: "t1" }]);
	const input = checkbox(panel); input.focus();
	modal.keyOfTheSettings({ key: "Tab", shiftKey: true, target: input })!();
	assert.ok(p.focusedElements.at(-1) === panel.grantControls()[0], "Shift+Tab reaches the grants refresh control");
	const transcript = await p.module("transcript.js") as { takeStatus(record: unknown): void };
	transcript.takeStatus({ method: "setStatus", statusKey: "sepia-grants", statusText: JSON.stringify(snapshot(9, false, "Revoked")) });
	assert.match(p.element("provider-grants").textContent, /Revoked/); assert.equal(checkbox(panel).checked, false);
	assert.doesNotMatch(p.element("status").textContent, /revision|Revoked/);
	settings.settingsFor(undefined); assert.match(p.element("provider-grants").textContent, /Open a session/);
});

it("says when a provider-only profile permits its provider's models instead of naming a captured model", async () => {
	const { panel, p } = await view(); panel.grantsThread("t1");
	panel.grantsStatus(JSON.stringify({ revision: 1, grants: [{ ...snapshot(1).grants[0], model: "*" }] }));
	assert.match(panel.grantElement.textContent, /Models of this provider/); assert.doesNotMatch(panel.grantElement.textContent, /\*/);
	const words = await p.module("words.js") as { useLanguage(language: string): void }; words.useLanguage("fr");
	assert.match(panel.grantElement.textContent, /Modèles de ce fournisseur/);
	panel.grantsStatus(JSON.stringify({ revision: 2, grants: [{ ...snapshot(2).grants[0], model: "openai/sol" }] }));
	assert.match(panel.grantElement.textContent, /openai\/sol/); assert.doesNotMatch(panel.grantElement.textContent, /Modèles de ce fournisseur/);
});
