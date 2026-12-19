/**
 * The settings of the page (gui/page/settings-modal.js): a modal dialog opened by the gear of the
 * panel's foot, of its rail, or Ctrl+, from anywhere; its vertical tabs, the focus moved into it,
 * kept in it and given back; the page behind it inert, and no key of the page acting there; its
 * tables drawn anew by a change of language where it stands. And how the page opens (openAtStart of
 * threads.js): a new session's draft, unless a choice made during the start, a notification
 * clicked or a question that waits comes first.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaults, groups, limits } from "../extensions/shared/harness.ts";
import { EN } from "../gui/page/en.js";
import { FR } from "../gui/page/fr.js";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { cookieJar, desktopWindow, type ElementDouble, Feed, NO_STATE, page } from "./fixtures/gui-page.ts";

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
async function until(holds: () => boolean, what = "the page never got there"): Promise<void> {
	for (const deadline = Date.now() + 5000; !holds(); await new Promise((resolve) => setTimeout(resolve, 5))) if (Date.now() > deadline) assert.fail(what);
}
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
const tagged = (root: ElementDouble, tag: string) => within(root).filter((element) => element.localName === tag);
const text = (root: ElementDouble | undefined) => root?.textContent ?? "";
type Page = Awaited<ReturnType<typeof page>>;
type Answer = { status: number; body: unknown };

const named = (name: string): unknown => (/^Fil [1-9][0-9]*$/.test(name) ? { code: "thread.name", params: { number: Number(name.slice(4)) } } : name);
const entry = (id: string, name: string, fields: Record<string, unknown> = {}) => ({ id, name: named(name), folder: "f_AAAAAAAAAAAAAAAAAAAAAA", session: null, title: name, lastActivity: null, input: false, working: false, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null, ...fields });
const EMPTY_THREAD = `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false })}\n`;
const bodies = (p: Page, route: string) => p.seen.flatMap((step) => (step.fetch?.url === route ? [JSON.parse(JSON.stringify(step.fetch.body))] : []));

/** A key the window hears, as a browser hands it: `stopped` and `prevented` tell what the page did with it. */
function key(p: Page, fields: Record<string, unknown>) {
	const event = { key: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, target: undefined as unknown, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...fields };
	p.window("keydown", event);
	return event;
}

/**
 * A key pressed as a browser hands it on: the window hears it first, then, unless the page stopped
 * it, the field it was pressed on (the composer's own handler).
 */
function press(p: Page, fields: Record<string, unknown>) {
	const event = key(p, fields);
	if (!event.stopped && event.target === p.element("message")) (p.element("message").onkeydown as unknown as (event: unknown) => void)(event);
	return event;
}
/** A key released, as the window hears it: whether the page stopped it. */
function release(p: Page, fields: Record<string, unknown>) {
	const event = { key: "", code: "", target: undefined as unknown, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...fields };
	p.window("keyup", event);
	return event;
}
/** The commands the page sent, but the name it gave each send (`send`), a new one each time. */
const commands = (p: Page) => bodies(p, "/api/command").map(({ send: _send, ...command }) => command);

type Options = { threads?: unknown[]; window?: boolean; attention?: Feed; folders?: () => Answer | Promise<Answer>; answer?: (url: string, body: Record<string, unknown>) => Answer | Promise<Answer> | undefined; languages?: string[] };

/**
 * A page of a server that keeps the contract's folders and sessions and the threads given, in a
 * browser or in the window; the attention stream says its snapshot at once unless the test gives
 * the stream (`attention`) and writes it itself.
 */
async function settingsPage({ threads = [], window = false, attention, folders = () => ({ status: 200, body: contract.folders }), answer = () => undefined, languages = ["fr-FR"] }: Options = {}) {
	const app = desktopWindow();
	const p = await page(window ? "" : "#code", (url, body) => {
		const given = answer(url, body as Record<string, unknown>);
		if (given !== undefined) return given;
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") {
			if (attention !== undefined) return { status: 200, body: attention };
			const feed = new Feed(); feed.push({ type: "snapshot", threads, folders: contract.folders }); return { status: 200, body: feed };
		}
		if (url === "/api/folders") return folders();
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/events") return { status: 200, body: EMPTY_THREAD };
		if (url === "/api/about") return { status: 200, body: contract.answers.about };
		if (url === "/api/open") return { status: 200, body: { ...contract.answers.made, id: "opened", name: named("Fil 8") } };
		return { status: 200, body: {} };
	}, undefined, { permission: "default" }, cookieJar(), window ? { protocol: "wails:", go: app.go, runtime: app.runtime, languages } : { languages });
	await settled();
	return { p, app };
}

/** Whether the settings are open, on which tab, and what is inert behind them. */
const shown = (p: Page) => ({
	open: !p.element("settings-modal").hidden,
	tab: ["appearance", "language", "notifications", "providers", "harness", "studio", "shortcuts", "about"].filter((name) => p.element(`tab-${name}`).getAttribute("aria-selected") === "true"),
	panels: ["appearance", "language", "notifications", "providers", "harness", "studio", "shortcuts", "about"].filter((name) => !p.element(`panel-${name}`).hidden),
	inert: ["fils", "main", "atelier"].filter((id) => p.element(id).hasAttribute("inert")),
});
const focusedNow = (p: Page) => p.focusedElements.at(-1);
/** The backdrop clicked, at `target`. */
const backdropClick = (p: Page, target: ElementDouble) => (p.element("settings-modal").onclick as unknown as (event: unknown) => void)({ target });

describe("the settings of the page", () => {
	it("are a modal dialog with a title, vertical tabs, opened by the gear, the rail's gear or Ctrl+, from the composer, the focus on the tab shown, and the page behind inert; Échap, the close button and the backdrop close them, the focus given back", async () => {
		const { p } = await settingsPage();
		const box = p.element("settings-box");
		assert.deepEqual([box.getAttribute("role"), box.getAttribute("aria-modal"), box.getAttribute("aria-labelledby"), text(p.element("settings-title"))], ["dialog", "true", "settings-title", "Réglages"]);
		assert.deepEqual([p.element("settings-tabs").getAttribute("role"), p.element("settings-tabs").getAttribute("aria-orientation")], ["tablist", "vertical"]);
		for (const name of ["appearance", "language", "notifications", "providers", "harness", "studio", "shortcuts", "about"]) {
			assert.deepEqual([p.element(`tab-${name}`).getAttribute("role"), p.element(`tab-${name}`).getAttribute("aria-controls"), p.element(`panel-${name}`).getAttribute("role"), p.element(`panel-${name}`).getAttribute("aria-labelledby")], ["tab", `panel-${name}`, "tabpanel", `tab-${name}`], name);
		}
		assert.deepEqual(shown(p), { open: false, tab: ["appearance"], panels: ["appearance"], inert: [] });
		// The page opened on a draft, its field focused: the gear opens the settings, which give it back.
		assert.ok(focusedNow(p) === p.element("message"), "the draft's field has the focus");
		p.element("gear").onclick!();
		await settled();
		assert.deepEqual(shown(p), { open: true, tab: ["appearance"], panels: ["appearance"], inert: ["fils", "main", "atelier"] });
		assert.ok(focusedNow(p) === p.element("tab-appearance"), "the focus is on the tab shown");
		const escape = key(p, { key: "Escape", target: p.element("tab-appearance") });
		assert.deepEqual([escape.prevented, escape.stopped], [true, true]);
		await settled();
		assert.deepEqual(shown(p), { open: false, tab: ["appearance"], panels: ["appearance"], inert: [] });
		assert.ok(focusedNow(p) === p.element("message"), "the focus is back on the field");
		// Ctrl+, from the composer, then the close button.
		const opened = key(p, { key: ",", ctrlKey: true, target: p.element("message") });
		assert.deepEqual([opened.prevented, opened.stopped], [true, true]);
		await settled();
		assert.equal(shown(p).open, true);
		p.element("settings-close").onclick!();
		await settled();
		assert.equal(shown(p).open, false);
		assert.ok(focusedNow(p) === p.element("message"));
		// The rail's gear, then a click on the box, which keeps them open, and one on the backdrop.
		p.element("rail-gear").onclick!();
		await settled();
		backdropClick(p, p.element("settings-box"));
		backdropClick(p, p.element("theme-dark"));
		await settled();
		assert.equal(shown(p).open, true);
		backdropClick(p, p.element("settings-modal"));
		await settled();
		assert.equal(shown(p).open, false);
		// Ctrl+, by the place of the key, on a layout whose key there gives no character of ASCII; never with Alt or Maj.
		for (const other of [{ key: ",", ctrlKey: true, altKey: true }, { key: ",", ctrlKey: true, shiftKey: true }, { key: ",", altKey: true }, { key: "," }]) assert.equal(key(p, { ...other, target: p.element("message") }).stopped, false, JSON.stringify(other));
		key(p, { key: "б", code: "Comma", ctrlKey: true });
		await settled();
		assert.equal(shown(p).open, true);
	});

	it("show one tab at a time, by a click or by ↑ ↓ Début Fin on a tab, which takes the focus; and come back on the tab shown last", async () => {
		const { p } = await settingsPage();
		key(p, { key: ",", ctrlKey: true });
		await settled();
		p.element("tab-shortcuts").onclick!();
		await settled();
		assert.deepEqual(shown(p).tab, ["shortcuts"]);
		assert.deepEqual(shown(p).panels, ["shortcuts"]);
		assert.deepEqual(["appearance", "language", "notifications", "providers", "harness", "studio", "shortcuts", "about"].map((name) => p.element(`tab-${name}`).getAttribute("tabindex")), ["-1", "-1", "-1", "-1", "-1", "-1", "0", "-1"]);
		const down = key(p, { key: "ArrowDown", target: p.element("tab-shortcuts") });
		await settled();
		assert.deepEqual([down.prevented, down.stopped], [true, true]);
		await settled();
		assert.deepEqual([shown(p).tab, focusedNow(p) === p.element("tab-about")], [["about"], true]);
		// Round the list, both ways.
		key(p, { key: "ArrowDown", target: p.element("tab-about") });
		await settled();
		assert.deepEqual(shown(p).tab, ["appearance"]);
		key(p, { key: "ArrowUp", target: p.element("tab-appearance") });
		await settled();
		assert.deepEqual(shown(p).tab, ["about"]);
		key(p, { key: "Home", target: p.element("tab-about") });
		await settled();
		assert.deepEqual([shown(p).tab, focusedNow(p) === p.element("tab-appearance")], [["appearance"], true]);
		key(p, { key: "End", target: p.element("tab-appearance") });
		await settled();
		assert.deepEqual(shown(p).tab, ["about"]);
		// An arrow on a control of a panel is that control's.
		p.element("tab-language").onclick!();
		await settled();
		assert.equal(key(p, { key: "ArrowDown", target: p.element("language-en") }).stopped, false);
		assert.deepEqual(shown(p).tab, ["language"]);
		key(p, { key: "Escape", target: p.element("tab-language") });
		await settled();
		key(p, { key: ",", ctrlKey: true });
		await settled();
		assert.deepEqual([shown(p).tab, focusedNow(p) === p.element("tab-language")], [["language"], true]);
	});

	it("keep the focus round their controls with Tab and Maj+Tab, the tab shown and its panel's controls that take it", async () => {
		const { p } = await settingsPage();
		p.element("gear").onclick!();
		await settled();
		const round: string[] = [];
		for (let step = 0; step < 6; step++) {
			const tab = key(p, { key: "Tab", target: focusedNow(p) });
			assert.deepEqual([tab.prevented, tab.stopped], [true, true]);
			await settled();
			round.push(focusedNow(p)!.getAttribute("id")!);
		}
		assert.deepEqual(round, ["theme-system", "theme-light", "theme-dark", "settings-close", "tab-appearance", "theme-system"]);
		key(p, { key: "Tab", shiftKey: true, target: focusedNow(p) });
		key(p, { key: "Tab", shiftKey: true, target: focusedNow(p) });
		await settled();
		assert.equal(focusedNow(p)!.getAttribute("id"), "settings-close");
		key(p, { key: "Tab", shiftKey: true, target: focusedNow(p) });
		await settled();
		assert.equal(focusedNow(p)!.getAttribute("id"), "theme-dark");
		// A panel whose control is disabled is a stop of its own: the notifications' button, once the browser answered.
		p.element("tab-notifications").onclick!();
		p.element("notify").onclick!();
		await until(() => p.element("notify").disabled);
		p.element("tab-notifications").focus();
		const stops: string[] = [];
		for (let step = 0; step < 3; step++) { key(p, { key: "Tab", target: focusedNow(p) }); await settled(); stops.push(focusedNow(p)!.getAttribute("id")!); }
		assert.deepEqual(stops, ["panel-notifications", "settings-close", "tab-notifications"]);
	});

	it("take every shortcut of the page while open, acting on nothing behind them, and no key pressed on what stands behind them; Échap closes them alone", async () => {
		const { p, app } = await settingsPage({ window: true, threads: [entry("t1", "Fil 1"), entry("t2", "Fil 2", { input: true })] });
		await until(() => bodies(p, "/api/events").length === 1, "the waiting thread opened");
		// A draft open, so that Ctrl+O and Alt+O are the page's.
		key(p, { key: "n", altKey: true });
		await until(() => !p.element("folder-control").hidden);
		p.element("gear").onclick!();
		await settled();
		const requests = p.seen.length;
		const draft = p.element("folder-control").hidden;
		for (const fields of [
			{ key: "n", ctrlKey: true }, { key: "k", ctrlKey: true }, { key: "o", ctrlKey: true }, { key: "n", altKey: true }, { key: "o", altKey: true },
			{ key: "ArrowDown", altKey: true, shiftKey: true }, { key: "ArrowUp", altKey: true, shiftKey: true }, { key: ",", ctrlKey: true },
			{ key: "F2", target: p.threadRow(0) }, { key: "F10", shiftKey: true, target: p.threadRow(0) }, { key: "ContextMenu", target: p.threadRow(0) },
			// What the composer hears, on its field behind them: Up recalls nothing, Entrée sends nothing.
			{ key: "ArrowUp", target: p.element("message") }, { key: "Enter", target: p.element("message") }, { key: "a", target: p.element("message") },
		]) {
			const heard = key(p, { target: p.element("tab-appearance"), ...fields });
			assert.deepEqual([heard.prevented, heard.stopped], [true, true], `${fields.key} ${JSON.stringify({ ...fields, target: undefined })}`);
		}
		await settled();
		assert.deepEqual([shown(p).open, p.seen.length, p.element("folder-control").hidden, p.element("search").getAttribute("disabled")], [true, requests, draft, null]);
		assert.ok(focusedNow(p) === p.element("tab-appearance"), "the focus stayed on the tab");
		assert.equal(tagged(p.element("groups"), "input").length, 0, "no renaming");
		// A key of their own control goes on to it: Espace on a theme.
		assert.equal(key(p, { key: " ", target: p.element("theme-dark") }).stopped, false);
		// Ctrl+Q of the window still quits; Échap closes them and interrupts nothing.
		assert.equal(key(p, { key: "q", ctrlKey: true, target: p.element("tab-appearance") }).stopped, true);
		await settled();
		assert.equal(app.calls.filter((call) => call.name === "Quit").length, 1);
		key(p, { key: "Escape", target: p.element("tab-appearance") });
		await settled();
		assert.deepEqual([shown(p).open, bodies(p, "/api/command")], [false, []]);
		// Closed, the keys are the page's again.
		assert.equal(key(p, { key: "k", ctrlKey: true }).stopped, true);
	});

	it("have no Notifications tab in the window, which the arrows pass over; a browser's tab holds the button that asks the browser, which says its answer", async () => {
		const { p } = await settingsPage({ window: true });
		assert.equal(p.element("tab-notifications").hidden, true);
		p.element("gear").onclick!();
		await settled();
		p.element("tab-language").onclick!();
		await settled();
		key(p, { key: "ArrowDown", target: p.element("tab-language") });
		await settled();
		assert.deepEqual(shown(p).tab, ["providers"]);
		const { p: browser } = await settingsPage();
		assert.equal(browser.element("tab-notifications").hidden, false);
		browser.element("gear").onclick!();
		browser.element("tab-notifications").onclick!();
		await settled();
		assert.deepEqual(shown(browser).panels, ["notifications"]);
		assert.deepEqual([text(browser.element("notify")), browser.element("notify").disabled], ["Activer les notifications", false]);
		browser.element("notify").onclick!();
		await until(() => browser.element("notify").disabled);
		assert.equal(text(browser.element("notify")), "Notifications activées");
	});

	it("say every shortcut keys.js answers where the page is drawn, from its table, each with what it does, in the page's language", async () => {
		const { p } = await settingsPage();
		const keys = await p.module("keys.js") as { SHORTCUTS: readonly { keys: string; does: string; where?: string }[] };
		const rows = () => tagged(p.element("shortcut-list"), "tr").map((row) => [text(tagged(row, "th")[0]), text(tagged(row, "td")[0])]);
		const inTheBrowser = keys.SHORTCUTS.filter((shortcut) => shortcut.where !== "desktop");
		assert.ok(inTheBrowser.length >= 13, `${inTheBrowser.length} shortcuts`);
		assert.deepEqual(rows(), inTheBrowser.map((shortcut) => [FR[shortcut.keys], FR[shortcut.does]]));
		assert.ok(rows().some(([keysSaid]) => keysSaid === "Ctrl+,"));
		const { p: window } = await settingsPage({ window: true });
		const windowRows = tagged(window.element("shortcut-list"), "tr").map((row) => text(tagged(row, "th")[0]));
		assert.deepEqual(windowRows, keys.SHORTCUTS.map((shortcut) => FR[shortcut.keys]));
		assert.ok(windowRows.includes("Ctrl+Q") && windowRows.includes("Ctrl+N"));
		// In English, at once.
		p.element("gear").onclick!();
		p.element("tab-shortcuts").onclick!();
		await settled();
		p.element("language-en").onclick!();
		await settled();
		assert.deepEqual(rows(), inTheBrowser.map((shortcut) => [EN[shortcut.keys], EN[shortcut.does]]));
	});

	it("say the versions of sepia and of pi the server gives, once asked, with the licence and where the notices are", async () => {
		const { p } = await settingsPage();
		const lines = () => tagged(p.element("about"), "p").map(text);
		assert.equal(bodies(p, "/api/about").length, 0, "nothing is asked before the tab is shown");
		p.element("gear").onclick!();
		p.element("tab-about").onclick!();
		await until(() => lines()[0] === "sepia 0.1.0");
		assert.deepEqual(lines(), ["sepia 0.1.0", "pi 1.5.2", "Licence : MIT", FR["about.notices"]]);
		p.element("tab-language").onclick!();
		p.element("tab-about").onclick!();
		await settled();
		assert.equal(bodies(p, "/api/about").length, 1, "asked once");
		// A version the server cannot read is said unknown; a page without its key asks nothing.
		const { p: unread } = await settingsPage({ answer: (url) => (url === "/api/about" ? { status: 200, body: { sepia: null, pi: null, license: null } } : undefined) });
		unread.element("gear").onclick!();
		unread.element("tab-about").onclick!();
		await until(() => tagged(unread.element("about"), "p").map(text)[0] === "sepia inconnue");
		// A page opened without a code has no key: a server would refuse it, and it asks nothing.
		const keyless = await page("", () => ({ status: 403, body: { error: "request.denied", params: {} } }));
		keyless.element("gear").onclick!();
		keyless.element("tab-about").onclick!();
		await settled();
		assert.deepEqual([tagged(keyless.element("about"), "p").map(text)[0], keyless.seen], [FR["about.noKey"], []]);
	});

	it("stay open on their tab, the focus where it was, when the language is changed in them, every text of theirs in the new one", async () => {
		const { p } = await settingsPage();
		p.element("gear").onclick!();
		p.element("tab-language").onclick!();
		await settled();
		p.element("language-en").focus();
		p.element("language-en").onclick!();
		await until(() => p.root.getAttribute("lang") === "en");
		await settled();
		assert.deepEqual([shown(p).open, shown(p).tab], [true, ["language"]]);
		assert.ok(focusedNow(p) === p.element("language-en"), "the focus stayed on English");
		assert.deepEqual([text(p.element("settings-title")), text(p.element("tab-language")), text(p.element("tab-shortcuts")), text(p.element("settings-close")), p.element("settings-tabs").getAttribute("aria-label")], ["Settings", "Language", "Keyboard shortcuts", "Close", "Sections of the settings"]);
		assert.equal(text(p.element("gear-label")), "Settings");
	});

	it("leave nothing to a key held as they close: its repeated presses do nothing until it is released — Échap does not interrupt the run, Entrée on « Fermer » sends nothing — a press anew acts, and a window that loses the focus forgets the keys held", async () => {
		const { p } = await settingsPage({ threads: [entry("t1", "Fil 1")] });
		p.threadRow(0).onclick!();
		await until(() => bodies(p, "/api/events").length === 1);
		await settled();
		p.event({ type: "agent_start" });
		p.element("message").focus();
		// Échap held: it closes them, and its repeats reach the composer, which would interrupt the run.
		press(p, { key: ",", code: "Comma", ctrlKey: true, target: p.element("message") });
		await settled();
		assert.equal(shown(p).open, true);
		assert.equal(press(p, { key: "Escape", code: "Escape", target: p.element("tab-appearance") }).stopped, true);
		await settled();
		assert.deepEqual([shown(p).open, focusedNow(p) === p.element("message")], [false, true]);
		for (let repeat = 0; repeat < 3; repeat++) {
			const held = press(p, { key: "Escape", code: "Escape", repeat: true, target: p.element("message") });
			assert.deepEqual([held.prevented, held.stopped], [true, true]);
		}
		await settled();
		assert.deepEqual(commands(p), []);
		// Pressed anew, though its release was not heard, it is the user's, and interrupts; its release then goes on.
		assert.equal(press(p, { key: "Escape", code: "Escape", target: p.element("message") }).stopped, false);
		await until(() => commands(p).length === 1);
		assert.deepEqual(commands(p), [{ thread: "t1", command: { type: "abort" } }]);
		assert.equal(release(p, { key: "Escape", code: "Escape", target: p.element("message") }).stopped, false);
		p.event({ type: "agent_settled" });
		// Entrée held on the close button: the browser activates the button, which closes them; its repeats would send the text.
		p.element("message").value = "ne pas envoyer";
		press(p, { key: ",", code: "Comma", ctrlKey: true, target: p.element("message") });
		await settled();
		p.element("settings-close").focus();
		const enter = press(p, { key: "Enter", code: "Enter", target: p.element("settings-close") });
		assert.equal(enter.stopped, false, "the button's own Entrée goes on to it");
		p.element("settings-close").onclick!();
		await settled();
		assert.deepEqual([shown(p).open, focusedNow(p) === p.element("message")], [false, true]);
		assert.equal(press(p, { key: "Enter", code: "Enter", repeat: true, target: p.element("message") }).stopped, true);
		await settled();
		assert.deepEqual([commands(p).length, p.element("message").value], [1, "ne pas envoyer"]);
		// Released, its release is taken too, and the key is forgotten: what comes of it next is the page's.
		const enterUp = release(p, { key: "Enter", code: "Enter", target: p.element("message") });
		assert.deepEqual([enterUp.prevented, enterUp.stopped], [true, true]);
		assert.equal(press(p, { key: "Enter", code: "Enter", repeat: true, target: p.element("message") }).stopped, false);
		await until(() => commands(p).length === 2);
		// A key released while they are open goes on to their control (a button activated by Espace on its release).
		press(p, { key: ",", code: "Comma", ctrlKey: true, target: p.element("message") });
		await settled();
		assert.equal(press(p, { key: " ", code: "Space", target: p.element("settings-close") }).stopped, false);
		const space = release(p, { key: " ", code: "Space", target: p.element("settings-close") });
		assert.deepEqual([space.prevented, space.stopped], [false, false]);
		// A click on their backdrop with a key held closes them as well: the key's repeats do nothing.
		p.element("message").value = "encore";
		assert.equal(press(p, { key: "Enter", code: "Enter", target: p.element("tab-appearance") }).stopped, false);
		backdropClick(p, p.element("settings-modal"));
		await settled();
		assert.equal(press(p, { key: "Enter", code: "Enter", repeat: true, target: p.element("message") }).stopped, true);
		await settled();
		assert.deepEqual([commands(p).length, p.element("message").value], [2, "encore"]);
		// The window loses the focus: no key is known to be held any more, and a repeat is the page's again.
		p.window("blur", {});
		assert.equal(press(p, { key: "Enter", code: "Enter", repeat: true, target: p.element("message") }).stopped, false);
		await until(() => commands(p).length === 3);
		// A key never pressed while they were open is the page's, held or not.
		assert.equal(press(p, { key: "a", code: "KeyA", repeat: true, target: p.element("message") }).stopped, false);
	});

	it("give the focus back to the element that held it, or, where the page drew it anew while they were open, to the composer when it takes input, else to the search", async () => {
		const attention = new Feed();
		const { p } = await settingsPage({ attention });
		const thread = entry("t1", "Fil 1");
		attention.push({ type: "snapshot", threads: [thread], folders: contract.folders });
		await until(() => !p.element("folder-control").hidden);
		// Nothing selected: the composer takes no input once the draft is left.
		p.element("message").disabled = true;
		const row = p.threadRow(0);
		row.focus();
		key(p, { key: ",", code: "Comma", ctrlKey: true, target: row });
		await settled();
		assert.equal(shown(p).open, true);
		attention.push({ type: "snapshot", threads: [thread], folders: contract.folders });
		await settled();
		assert.notEqual(p.threadRow(0), row, "the row was drawn anew");
		key(p, { key: "Escape", code: "Escape", target: p.element("tab-appearance") });
		await settled();
		assert.ok(focusedNow(p) === p.element("search"), "the search has the focus");
		// The composer takes input: it gets the focus.
		p.element("message").disabled = false;
		const again = p.threadRow(0);
		again.focus();
		key(p, { key: ",", code: "Comma", ctrlKey: true, target: again });
		await settled();
		attention.push({ type: "snapshot", threads: [thread], folders: contract.folders });
		await settled();
		key(p, { key: "Escape", code: "Escape", target: p.element("tab-appearance") });
		await settled();
		assert.ok(focusedNow(p) === p.element("message"), "the composer has the focus");
		// A row the page did not draw anew gets it back.
		const kept = p.threadRow(0);
		kept.focus();
		key(p, { key: ",", code: "Comma", ctrlKey: true, target: kept });
		await settled();
		key(p, { key: "Escape", code: "Escape", target: p.element("tab-appearance") });
		await settled();
		assert.ok(focusedNow(p) === kept, "the row has the focus back");
	});
});

describe("the page as it opens", () => {
	it("opens a new session's draft in the folder it was started for, else the one used last, else « Sans dossier », the field focused, and says what a first run says beside it", async () => {
		const start = { ...contract.folders, start: { path: "/home/jo/lab/ai/new", label: "new" } };
		const { p } = await settingsPage({ folders: () => ({ status: 200, body: start }), answer: (url) => (url === "/api/attention" ? (() => { const feed = new Feed(); feed.push({ type: "snapshot", threads: [], folders: start }); return { status: 200, body: feed }; })() : undefined) });
		await until(() => !p.element("folder-control").hidden);
		assert.deepEqual([text(p.element("folder-chosen")), focusedNow(p) === p.element("message"), bodies(p, "/api/events")], ["new", true, []]);
		const { p: last } = await settingsPage();
		await until(() => !last.element("folder-control").hidden);
		assert.equal(text(last.element("folder-chosen")), [...contract.folders.folders].sort((a, b) => (b.lastUsed ?? -Infinity) - (a.lastUsed ?? -Infinity))[0].label);
		// A first run: no folder added, no session. The draft is « Sans dossier », and the panel says what a session's folder is beside it.
		const empty = { ...contract.folders, folders: [], proposals: [], migration: null, start: null };
		const nothing = { groups: [], skipped: [], searched: null };
		const { p: first } = await settingsPage({ folders: () => ({ status: 200, body: empty }), answer: (url) => (url === "/api/sessions" ? { status: 200, body: nothing } : url === "/api/attention" ? (() => { const feed = new Feed(); feed.push({ type: "snapshot", threads: [], folders: empty }); return { status: 200, body: feed }; })() : undefined) });
		await until(() => !first.element("folder-control").hidden);
		assert.equal(text(first.element("folder-chosen")), "Sans dossier");
		assert.equal(first.element("firstrun").hidden, false, "the first run is said beside the draft");
		// A draft the user opens afterwards is no longer the opening's: the panel's first run goes, as before.
		first.element("new").onclick!();
		await settled();
		assert.equal(first.element("firstrun").hidden, true);
	});

	it("opens on the first session of « À traiter » whose question waits, rather than on a draft, its question told", async () => {
		const { p } = await settingsPage({ threads: [entry("t1", "Fil 1"), entry("t2", "Fil 2", { input: true, lastActivity: 2 }), entry("t3", "Fil 3", { input: true, lastActivity: 1 })] });
		await until(() => bodies(p, "/api/events").length === 1);
		await settled();
		assert.deepEqual([bodies(p, "/api/events"), p.element("folder-control").hidden], [[{ thread: "t3", language: "fr" }], true]);
	});

	it("leaves a session the user opened during the start, and a notification clicked during it, on screen: the draft is not opened, nor the waiting session", async () => {
		// The attention stream says nothing until the test writes it: a saved session is opened from the panel meanwhile.
		const attention = new Feed();
		const { p } = await settingsPage({ attention });
		await until(() => tagged(p.element("groups"), "button").some((button) => button.className.includes("saved")), "the saved sessions listed");
		tagged(p.element("groups"), "button").find((button) => button.className.includes("saved"))!.onclick!();
		await until(() => bodies(p, "/api/events").length === 1);
		attention.push({ type: "snapshot", threads: [entry("opened", "Fil 8"), entry("w", "Fil 1", { input: true })], folders: contract.folders });
		await settled(); await settled();
		assert.deepEqual([bodies(p, "/api/events"), p.element("folder-control").hidden], [[{ thread: "opened", language: "fr" }], true]);
		// In the window, a notification clicked before the stream listed its thread brings it once listed.
		const late = new Feed();
		const { p: window, app } = await settingsPage({ window: true, attention: late });
		app.emit("sepia:fil", "n");
		late.push({ type: "snapshot", threads: [entry("n", "Fil 3"), entry("w", "Fil 1", { input: true })], folders: contract.folders });
		await until(() => bodies(window, "/api/events").length === 1);
		await settled();
		assert.deepEqual([bodies(window, "/api/events"), window.element("folder-control").hidden], [[{ thread: "n", language: "fr" }], true]);
	});

	it("keeps the settings open, their focus and their tab, whatever the opening shows behind them, and opens the draft without taking the focus from the search typed in", async () => {
		const attention = new Feed();
		const { p } = await settingsPage({ attention });
		key(p, { key: ",", ctrlKey: true });
		await settled();
		p.element("tab-language").onclick!();
		p.element("language-fr").focus();
		attention.push({ type: "snapshot", threads: [entry("w", "Fil 1", { input: true })], folders: contract.folders });
		await until(() => bodies(p, "/api/events").length === 1);
		await settled();
		assert.deepEqual([shown(p).open, shown(p).tab, shown(p).inert.length], [true, ["language"], 3]);
		assert.ok(focusedNow(p) === p.element("language-fr"), "the focus stayed in the settings");
		// The same with a draft behind them: its field takes no focus through the inert page.
		const quiet = new Feed();
		const { p: drafted } = await settingsPage({ attention: quiet });
		drafted.element("gear").onclick!();
		await settled();
		quiet.push({ type: "snapshot", threads: [], folders: contract.folders });
		await until(() => !drafted.element("folder-control").hidden);
		assert.ok(focusedNow(drafted) === drafted.element("tab-appearance"), "the focus stayed on the tab");
		// Ctrl+K during the start: the search keeps the focus, the draft opens behind it.
		const searching = new Feed();
		const { p: search } = await settingsPage({ attention: searching });
		key(search, { key: "k", ctrlKey: true });
		await settled();
		searching.push({ type: "snapshot", threads: [], folders: contract.folders });
		await until(() => !search.element("folder-control").hidden);
		assert.ok(focusedNow(search) === search.element("search"), "the search kept the focus");
	});

	it("keeps the latest notification clicked until its thread is listed, then selects it over what the page opened by itself; a choice of the user's, or the thread gone, drops it", async () => {
		// Clicked before the first look, listed after it: the waiting session the opening shows gives way.
		const late = new Feed();
		const { p, app } = await settingsPage({ window: true, attention: late });
		app.emit("sepia:fil", "n");
		late.push({ type: "snapshot", threads: [entry("w", "Fil 1", { input: true })], folders: contract.folders });
		await until(() => bodies(p, "/api/events").length === 1);
		late.push({ type: "thread", thread: entry("n", "Fil 3") });
		await until(() => bodies(p, "/api/events").length === 2);
		assert.deepEqual(bodies(p, "/api/events"), [{ thread: "w", language: "fr" }, { thread: "n", language: "fr" }]);
		// The opening's draft gives way the same; a second click replaces the first.
		const two = new Feed();
		const { p: drafted, app: window } = await settingsPage({ window: true, attention: two });
		window.emit("sepia:fil", "first");
		window.emit("sepia:fil", "second");
		two.push({ type: "snapshot", threads: [], folders: contract.folders });
		await until(() => !drafted.element("folder-control").hidden);
		two.push({ type: "thread", thread: entry("first", "Fil 4") });
		await settled();
		assert.deepEqual(bodies(drafted, "/api/events"), []);
		two.push({ type: "thread", thread: entry("second", "Fil 5") });
		await until(() => bodies(drafted, "/api/events").length === 1);
		assert.deepEqual([bodies(drafted, "/api/events"), drafted.element("folder-control").hidden], [[{ thread: "second", language: "fr" }], true]);
		// After the opening, a click on a thread not listed yet waits; the user then opens another: the click is dropped.
		window.emit("sepia:fil", "third");
		drafted.threadRow(0).onclick!();
		await until(() => bodies(drafted, "/api/events").length === 2);
		two.push({ type: "thread", thread: entry("third", "Fil 6") });
		await settled();
		assert.deepEqual(bodies(drafted, "/api/events").at(-1), { thread: "first", language: "fr" });
		// A new session opened by the user drops it as well.
		window.emit("sepia:fil", "fifth");
		drafted.element("new").onclick!();
		await until(() => !drafted.element("folder-control").hidden);
		two.push({ type: "thread", thread: entry("fifth", "Fil 9") });
		await settled();
		assert.deepEqual([bodies(drafted, "/api/events").length, drafted.element("folder-control").hidden], [2, false]);
		// A click whose thread the stream says is gone waits no more.
		window.emit("sepia:fil", "fourth");
		two.push({ type: "gone", id: "fourth" });
		two.push({ type: "thread", thread: entry("fourth", "Fil 7") });
		await settled();
		assert.equal(bodies(drafted, "/api/events").length, 2);
	});

	it("selects a thread from a click on the browser's notification of it, the page's window brought forward", async () => {
		const attention = new Feed();
		const p = await page("#code", (url) => {
			if (url === "/api/key") return { status: 200, body: { key: "k" } };
			if (url === "/api/attention") return { status: 200, body: attention };
			if (url === "/api/folders") return { status: 200, body: contract.folders };
			if (url === "/api/sessions") return { status: 200, body: contract.sessions };
			if (url === "/api/events") return { status: 200, body: EMPTY_THREAD };
			return { status: 200, body: {} };
		}, undefined, { permission: "granted" }, cookieJar(), { languages: ["fr-FR"] });
		attention.push({ type: "snapshot", threads: [entry("t1", "Fil 1", { working: true })], folders: contract.folders });
		await until(() => !p.element("folder-control").hidden);
		attention.push({ type: "thread", thread: entry("t1", "Fil 1", { input: true, working: true }) });
		await until(() => p.notifications.length === 1);
		assert.equal(typeof p.notifications[0].onclick, "function", "a click on the notification is heard");
		p.notifications[0].onclick!();
		await until(() => bodies(p, "/api/events").length === 1);
		assert.deepEqual(bodies(p, "/api/events"), [{ thread: "t1", language: "fr" }]);
	});

	it("stops following a thread the attention stream says is gone, says why, and shows what it shows with nothing selected", async () => {
		const attention = new Feed();
		const stream = new Feed();
		const { p } = await settingsPage({ attention, answer: (url, body) => (url === "/api/events" && body.thread === "w" ? { status: 200, body: stream } : undefined) });
		attention.push({ type: "snapshot", threads: [entry("w", "Fil 4", { input: true }), entry("t2", "Fil 2")], folders: contract.folders });
		await until(() => bodies(p, "/api/events").length === 1);
		await settled();
		assert.equal(text(p.element("heading")).includes("Fil 4"), true);
		attention.push({ type: "gone", id: "w" });
		await settled();
		const nothingShown = (on: Page) => [text(on.element("heading")), text(on.element("connection")), on.element("message").disabled, on.element("folder-control").hidden];
		assert.deepEqual(nothingShown(p), ["Conversations", FR["threads.goneElsewhere"], true, true]);
		// Its stream is no longer followed: what it still says draws nothing.
		stream.push({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false });
		await settled();
		assert.deepEqual(nothingShown(p), ["Conversations", FR["threads.goneElsewhere"], true, true]);
		// Any thread on screen, opened by the user; and a gone record lost while the stream was cut: the next snapshot does not list it.
		p.threadRow(0).onclick!();
		await until(() => bodies(p, "/api/events").length === 2);
		await settled();
		attention.push({ type: "snapshot", threads: [], folders: contract.folders });
		await settled();
		assert.deepEqual(nothingShown(p), ["Conversations", FR["threads.goneElsewhere"], true, true]);
		// A thread the page opened that the stream has not listed yet is not taken for gone by a snapshot that does not list it.
		const quiet = new Feed();
		const { p: opened } = await settingsPage({ attention: quiet });
		await until(() => tagged(opened.element("groups"), "button").some((button) => button.className.includes("saved")), "the saved sessions listed");
		tagged(opened.element("groups"), "button").find((button) => button.className.includes("saved"))!.onclick!();
		await until(() => bodies(opened, "/api/events").length === 1);
		quiet.push({ type: "snapshot", threads: [], folders: contract.folders });
		await settled(); await settled();
		// It stays on screen: no draft takes its place, and it takes input.
		assert.deepEqual([bodies(opened, "/api/events").length, opened.element("folder-control").hidden, opened.element("message").disabled], [1, true, false]);
	});

	it("opens once: a snapshot again, after a cut of the attention stream, changes nothing of what is shown", async () => {
		const attention = new Feed();
		const { p } = await settingsPage({ attention });
		attention.push({ type: "snapshot", threads: [], folders: contract.folders });
		await until(() => !p.element("folder-control").hidden);
		p.element("message").value = "brouillon";
		attention.push({ type: "snapshot", threads: [entry("w", "Fil 1", { input: true })], folders: contract.folders });
		await settled(); await settled();
		assert.deepEqual([bodies(p, "/api/events"), p.element("folder-control").hidden, p.element("message").value], [[], false, "brouillon"]);
	});
});

describe("the order of the user's choices", () => {
	/** A request the test lets go when it says so: what the page does meanwhile is what is held. */
	function held(value: Answer) {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		return { answer: gate.then(() => value), release };
	}
	/** Text written in the composer, as the browser hands it: its value, then the input event. */
	const write = (p: Page, value: string) => { p.element("message").value = value; p.element("message").oninput!(); };
	const enter = (p: Page) => press(p, { key: "Enter", code: "Enter", target: p.element("message") });
	const saved = (p: Page) => tagged(p.element("groups"), "button").find((button) => button.className.includes("saved"));
	const OPENED = { status: 200, body: { ...contract.answers.made, id: "opened", name: named("Fil 8") } };

	it("drop a notification clicked before its thread is listed once the user writes in what the page opened meanwhile: the opening's draft, its waiting session, an image brought", async () => {
		// The opening's draft: what the user writes there is sent as a new session, never to the thread clicked.
		const late = new Feed();
		const { p, app } = await settingsPage({ window: true, attention: late, answer: (url) => (url === "/api/new" ? { status: 200, body: contract.answers.made } : undefined) });
		app.emit("sepia:fil", "n");
		late.push({ type: "snapshot", threads: [], folders: contract.folders });
		await until(() => !p.element("folder-control").hidden);
		write(p, "une nouvelle session");
		late.push({ type: "thread", thread: entry("n", "Fil 3") });
		await settled();
		assert.deepEqual([bodies(p, "/api/events"), p.element("folder-control").hidden, p.element("message").value], [[], false, "une nouvelle session"]);
		enter(p);
		await until(() => commands(p).length === 1);
		assert.deepEqual([bodies(p, "/api/new").length, commands(p)], [1, [{ thread: "t7", command: { type: "prompt", message: "une nouvelle session" } }]]);
		// The opening's waiting session: an answer written there keeps it on screen.
		const second = new Feed();
		const { p: waiting, app: window } = await settingsPage({ window: true, attention: second });
		window.emit("sepia:fil", "n");
		second.push({ type: "snapshot", threads: [entry("w", "Fil 1", { input: true })], folders: contract.folders });
		await until(() => bodies(waiting, "/api/events").length === 1 && !waiting.element("message").disabled);
		write(waiting, "ma réponse");
		second.push({ type: "thread", thread: entry("n", "Fil 3") });
		await settled();
		assert.deepEqual([bodies(waiting, "/api/events"), waiting.element("message").value], [[{ thread: "w", language: "fr" }], "ma réponse"]);
		// An image pasted in the draft is a writing too.
		const third = new Feed();
		const { p: pasted, app: other } = await settingsPage({ window: true, attention: third });
		other.emit("sepia:fil", "n");
		third.push({ type: "snapshot", threads: [], folders: contract.folders });
		await until(() => !pasted.element("folder-control").hidden);
		pasted.element("composer").onpaste!({ clipboardData: { files: [{ name: "vue.png", type: "image/png", size: 1000, width: 30, height: 20 }] }, preventDefault() {} });
		third.push({ type: "thread", thread: entry("n", "Fil 3") });
		await settled();
		assert.deepEqual([bodies(pasted, "/api/events"), pasted.element("folder-control").hidden], [[], false]);
	});

	it("never let a saved session the server opens late take the screen from a later choice: a notification clicked, a session selected; nor the opening, while it is being opened", async () => {
		// A notification clicked while /api/open is held: the session opened is listed, not shown, and the thread clicked comes once listed.
		const opening = held(OPENED);
		const late = new Feed();
		const { p, app } = await settingsPage({ window: true, attention: late, answer: (url) => (url === "/api/open" ? opening.answer : undefined) });
		late.push({ type: "snapshot", threads: [], folders: contract.folders });
		await until(() => saved(p) !== undefined && !p.element("folder-control").hidden);
		saved(p)!.onclick!();
		await until(() => bodies(p, "/api/open").length === 1);
		app.emit("sepia:fil", "n");
		opening.release();
		await until(() => bodies(p, "/api/sessions").length >= 2);
		await settled();
		assert.deepEqual([bodies(p, "/api/events"), p.element("folder-control").hidden], [[], false]);
		late.push({ type: "thread", thread: entry("n", "Fil 3") });
		await until(() => bodies(p, "/api/events").length === 1);
		write(p, "pour le fil cliqué");
		enter(p);
		await until(() => commands(p).length === 1);
		assert.deepEqual([bodies(p, "/api/events"), commands(p)], [[{ thread: "n", language: "fr" }], [{ thread: "n", command: { type: "prompt", message: "pour le fil cliqué" } }]]);
		// A session selected in the panel while /api/open is held keeps the screen.
		const again = held(OPENED);
		const { p: row } = await settingsPage({ threads: [entry("t1", "Fil 1")], answer: (url) => (url === "/api/open" ? again.answer : undefined) });
		await until(() => saved(row) !== undefined && !row.element("folder-control").hidden);
		saved(row)!.onclick!();
		await until(() => bodies(row, "/api/open").length === 1);
		row.threadRow(0).onclick!();
		await until(() => bodies(row, "/api/events").length === 1);
		again.release();
		await until(() => bodies(row, "/api/sessions").length >= 2);
		await settled();
		assert.deepEqual(bodies(row, "/api/events"), [{ thread: "t1", language: "fr" }]);
		// F2 on a saved session opens it to rename it: opened late, after another choice, nothing is renamed.
		const renaming = held(OPENED);
		const { p: renamed } = await settingsPage({ threads: [entry("t1", "Fil 1")], answer: (url) => (url === "/api/open" ? renaming.answer : undefined) });
		await until(() => saved(renamed) !== undefined && !renamed.element("folder-control").hidden);
		key(renamed, { key: "F2", code: "F2", target: saved(renamed) });
		await until(() => bodies(renamed, "/api/open").length === 1);
		renamed.threadRow(0).onclick!();
		await until(() => bodies(renamed, "/api/events").length === 1);
		renaming.release();
		await until(() => bodies(renamed, "/api/sessions").length >= 2);
		await settled();
		assert.deepEqual([bodies(renamed, "/api/events"), renamed.element("picker").hidden], [[{ thread: "t1", language: "fr" }], true]);
		// A saved session clicked during the start, its /api/open held: the opening shows neither the waiting session nor a draft.
		const start = held(OPENED);
		const quiet = new Feed();
		const { p: early } = await settingsPage({ attention: quiet, answer: (url) => (url === "/api/open" ? start.answer : undefined) });
		await until(() => saved(early) !== undefined);
		saved(early)!.onclick!();
		await until(() => bodies(early, "/api/open").length === 1);
		quiet.push({ type: "snapshot", threads: [entry("w", "Fil 1", { input: true })], folders: contract.folders });
		await settled(); await settled();
		assert.deepEqual([bodies(early, "/api/events"), early.element("folder-control").hidden], [[], true]);
		start.release();
		await until(() => bodies(early, "/api/events").length === 1);
		assert.deepEqual(bodies(early, "/api/events"), [{ thread: "opened", language: "fr" }]);
		// The same with nothing waiting: no draft is opened over the session being opened.
		const later = held(OPENED);
		const still = new Feed();
		const { p: drafted } = await settingsPage({ attention: still, answer: (url) => (url === "/api/open" ? later.answer : undefined) });
		await until(() => saved(drafted) !== undefined);
		saved(drafted)!.onclick!();
		await until(() => bodies(drafted, "/api/open").length === 1);
		still.push({ type: "snapshot", threads: [], folders: contract.folders });
		await settled(); await settled();
		assert.deepEqual([bodies(drafted, "/api/events"), drafted.element("folder-control").hidden], [[], true]);
		later.release();
		await until(() => bodies(drafted, "/api/events").length === 1);
	});

	it("leave the thread a draft's first send makes off the screen when a later choice was made while it was made, the prompt sent to it all the same; and show it with what the user wrote in the draft meanwhile", async () => {
		const making = held({ status: 200, body: contract.answers.made });
		const late = new Feed();
		const { p, app } = await settingsPage({ window: true, attention: late, answer: (url) => (url === "/api/new" ? making.answer : undefined) });
		late.push({ type: "snapshot", threads: [], folders: contract.folders });
		await until(() => !p.element("folder-control").hidden);
		write(p, "commence la session");
		p.element("composer").onpaste!({ clipboardData: { files: [{ name: "vue.png", type: "image/png", size: 1000, width: 30, height: 20 }] }, preventDefault() {} });
		await until(() => tagged(p.element("images"), "canvas").length === 1);
		enter(p);
		await until(() => bodies(p, "/api/new").length === 1);
		app.emit("sepia:fil", "n");
		making.release();
		await until(() => commands(p).length === 1);
		await settled();
		// Listed by the stream, not shown: the draft stays, the text and the image sent taken out of it.
		const [sent] = commands(p);
		assert.deepEqual([sent.thread, sent.command.message, sent.command.images.length], ["t7", "commence la session", 1]);
		assert.deepEqual([bodies(p, "/api/events"), p.element("folder-control").hidden, p.element("message").value, tagged(p.element("images"), "canvas").length], [[], false, "", 0]);
		late.push({ type: "thread", thread: entry("n", "Fil 3") });
		await until(() => bodies(p, "/api/events").length === 1);
		assert.deepEqual(bodies(p, "/api/events"), [{ thread: "n", language: "fr" }]);
		// Written in the draft while its thread is made: the thread is the draft's, shown with that text, which stays once the prompt is sent.
		const slow = held({ status: 200, body: contract.answers.made });
		const { p: writing } = await settingsPage({ answer: (url) => (url === "/api/new" ? slow.answer : undefined) });
		await until(() => !writing.element("folder-control").hidden);
		write(writing, "premier message");
		enter(writing);
		await until(() => bodies(writing, "/api/new").length === 1);
		write(writing, "premier message, et la suite");
		slow.release();
		await until(() => commands(writing).length === 1);
		await settled();
		assert.deepEqual([bodies(writing, "/api/events"), commands(writing), writing.element("message").value], [[{ thread: "t7", language: "fr" }], [{ thread: "t7", command: { type: "prompt", message: "premier message" } }], "premier message, et la suite"]);
	});

	it("keep the repeats of a key held from an earlier opening of the settings dropped once they are open again, its release too, until a press anew", async () => {
		const { p } = await settingsPage();
		await until(() => !p.element("folder-control").hidden);
		p.element("gear").onclick!();
		await settled();
		assert.equal(press(p, { key: "Escape", code: "Escape", target: p.element("tab-appearance") }).stopped, true);
		await settled();
		assert.equal(shown(p).open, false);
		// Échap still held, the gear clicked: the settings open again, and the key's repeats close nothing.
		p.element("gear").onclick!();
		await settled();
		for (let repeat = 0; repeat < 3; repeat++) {
			const event = press(p, { key: "Escape", code: "Escape", repeat: true, target: p.element("tab-appearance") });
			assert.deepEqual([event.prevented, event.stopped], [true, true]);
		}
		await settled();
		assert.equal(shown(p).open, true);
		const up = release(p, { key: "Escape", code: "Escape", target: p.element("tab-appearance") });
		assert.deepEqual([up.prevented, up.stopped, shown(p).open], [true, true, true]);
		// Pressed anew, it is the user's: it closes them.
		press(p, { key: "Escape", code: "Escape", target: p.element("tab-appearance") });
		await settled();
		assert.equal(shown(p).open, false);
	});

	it("keep what the user wrote in a thread gone elsewhere, its text and its images, in the composer, which takes input, sends nothing and gives it to no other draft; a send not taken yet is said as one that may not have reached the thread", async () => {
		const attention = new Feed();
		const command = held({ status: 200, body: {} });
		const { p } = await settingsPage({ attention, answer: (url, body) => (url === "/api/command" && body.thread === "t2" ? command.answer : undefined) });
		attention.push({ type: "snapshot", threads: [entry("w", "Fil 1", { input: true }), entry("t2", "Fil 2"), entry("t3", "Fil 3"), entry("t4", "Fil 4")], folders: contract.folders });
		await until(() => bodies(p, "/api/events").length === 1 && !p.element("message").disabled);
		write(p, "pas encore envoyé");
		p.element("composer").onpaste!({ clipboardData: { files: [{ name: "vue.png", type: "image/png", size: 1000, width: 30, height: 20 }] }, preventDefault() {} });
		await until(() => tagged(p.element("images"), "canvas").length === 1);
		attention.push({ type: "gone", id: "w" });
		await settled();
		assert.deepEqual([p.element("message").value, p.element("message").disabled, p.element("send").disabled, text(p.element("connection")), tagged(p.element("images"), "canvas").length], ["pas encore envoyé", false, true, FR["threads.goneKept"], 1]);
		// Neither Entrée nor Échap sends anything: no thread holds it.
		enter(p);
		press(p, { key: "Escape", code: "Escape", target: p.element("message") });
		await settled();
		assert.deepEqual([commands(p), text(p.element("error"))], [[], FR["threads.goneKept"]]);
		// A new session's draft is its own: what the thread gone left is let go, never carried there.
		write(p, "pas encore envoyé, ni repris");
		p.element("new").onclick!();
		await until(() => !p.element("folder-control").hidden);
		assert.deepEqual([p.element("message").value, tagged(p.element("images"), "canvas").length], ["", 0]);
		// A send to a thread not taken yet when the thread goes: it may have reached it, and it is not offered to any other draft.
		p.threadRow(0).onclick!();
		await until(() => bodies(p, "/api/events").length === 2 && !p.element("message").disabled);
		write(p, "déjà parti");
		enter(p);
		await until(() => commands(p).length === 1);
		attention.push({ type: "gone", id: "t2" });
		await settled();
		assert.deepEqual([p.element("message").value, text(p.element("connection"))], ["déjà parti", FR["threads.goneSending"]]);
		assert.doesNotMatch(String(FR["threads.goneSending"]), /pas été envoyé/);
		assert.doesNotMatch(String(EN["threads.goneSending"]), /not sent/);
		enter(p);
		await settled();
		assert.equal(text(p.element("error")), FR["threads.goneSending"]);
		command.release();
		await settled();
		p.element("new").onclick!();
		await until(() => !p.element("folder-control").hidden);
		assert.equal(p.element("message").value, "");
		enter(p);
		await settled();
		assert.deepEqual(commands(p), [{ thread: "t2", command: { type: "prompt", message: "déjà parti" } }]);
		// Selecting another thread carries it there no more than a new session: it is kept apart (gui-sending.test.ts).
		p.threadRow(0).onclick!();
		await until(() => bodies(p, "/api/events").length === 3 && !p.element("message").disabled);
		write(p, "écrit dans Fil 3");
		attention.push({ type: "gone", id: "t3" });
		await settled();
		assert.equal(p.element("message").value, "écrit dans Fil 3");
		p.threadRow(0).onclick!();
		await until(() => bodies(p, "/api/events").length === 4 && !p.element("message").disabled);
		assert.equal(p.element("message").value, "");
	});

	it("bind a draft's first send to the draft it started from: a new session's draft opened meanwhile is another, empty, and the late answer takes nothing out of it, whatever it holds; a thread that could not be made puts its draft over neither an empty draft nor one that holds text", async () => {
		const making = held({ status: 200, body: contract.answers.made });
		const { p } = await settingsPage({ answer: (url) => (url === "/api/new" ? making.answer : undefined) });
		await until(() => !p.element("folder-control").hidden);
		write(p, "même texte");
		p.element("composer").onpaste!({ clipboardData: { files: [{ name: "vue.png", type: "image/png", size: 1000, width: 30, height: 20 }] }, preventDefault() {} });
		await until(() => tagged(p.element("images"), "canvas").length === 1);
		enter(p);
		await until(() => bodies(p, "/api/new").length === 1);
		p.element("new").onclick!();
		await until(() => !p.element("folder-control").hidden);
		assert.deepEqual([p.element("message").value, tagged(p.element("images"), "canvas").length], ["", 0]);
		write(p, "même texte");
		p.element("composer").onpaste!({ clipboardData: { files: [{ name: "autre.png", type: "image/png", size: 1000, width: 30, height: 20 }] }, preventDefault() {} });
		await until(() => tagged(p.element("images"), "canvas").length === 1);
		making.release();
		await until(() => commands(p).length === 1);
		await settled();
		const [sent] = commands(p);
		assert.deepEqual([sent.thread, sent.command.message, sent.command.images.length], ["t7", "même texte", 1]);
		assert.deepEqual([bodies(p, "/api/events"), p.element("folder-control").hidden, p.element("message").value, tagged(p.element("images"), "canvas").length], [[], false, "même texte", 1]);
		// /api/new refused while an empty new draft is on screen: the draft sent comes back there.
		const refused = held({ status: 500, body: { code: "server.error" } });
		const { p: failed } = await settingsPage({ answer: (url) => (url === "/api/new" ? refused.answer : undefined) });
		await until(() => !failed.element("folder-control").hidden);
		write(failed, "à reprendre");
		enter(failed);
		await until(() => bodies(failed, "/api/new").length === 1);
		failed.element("new").onclick!();
		await until(() => !failed.element("folder-control").hidden);
		assert.equal(failed.element("message").value, "");
		refused.release();
		await settled(); await settled();
		// The draft sent is kept apart (gui-sending.test.ts): the empty draft on screen is not written over.
		assert.equal(failed.element("message").value, "");
		assert.match(text(failed.element("aside")), /à reprendre/);
		// With text of its own, the new draft keeps it: the draft sent is not put over it.
		const again = held({ status: 500, body: { code: "server.error" } });
		const { p: kept } = await settingsPage({ answer: (url) => (url === "/api/new" ? again.answer : undefined) });
		await until(() => !kept.element("folder-control").hidden);
		write(kept, "envoi refusé");
		enter(kept);
		await until(() => bodies(kept, "/api/new").length === 1);
		kept.element("new").onclick!();
		await until(() => !kept.element("folder-control").hidden);
		write(kept, "le mien");
		again.release();
		await settled(); await settled();
		assert.equal(kept.element("message").value, "le mien");
	});

	it("leave a notification clicked before its thread is listed waiting through a file dropped on the composer that it refuses: no image taken is no choice", async () => {
		for (const dropped of [{ name: "note.txt", type: "text/plain", size: 2 }, { name: "vue.png", type: "image/png", size: 1000, width: 30, height: 20 }]) {
			const late = new Feed();
			const { p, app } = await settingsPage({ window: true, attention: late });
			app.emit("sepia:fil", "n");
			late.push({ type: "snapshot", threads: [], folders: contract.folders });
			await until(() => !p.element("folder-control").hidden);
			p.element("composer").ondrop!({ dataTransfer: { types: ["Files"], files: [dropped] }, preventDefault() {}, stopPropagation() {} });
			await settled();
			late.push({ type: "thread", thread: entry("n", "Fil 3") });
			await settled();
			// Refused, the click stands and its thread is shown; taken, the image is a writing that drops it.
			assert.deepEqual(bodies(p, "/api/events"), dropped.type === "text/plain" ? [{ thread: "n", language: "fr" }] : [], dropped.name);
		}
	});

	it("give the focus back only to an element that can take it: not a composer a thread gone disabled, nor one hidden or in an inert part of the page", async () => {
		const attention = new Feed();
		const { p } = await settingsPage({ attention });
		attention.push({ type: "snapshot", threads: [entry("w", "Fil 1", { input: true })], folders: contract.folders });
		await until(() => bodies(p, "/api/events").length === 1 && !p.element("message").disabled);
		p.element("message").focus();
		p.element("gear").onclick!();
		await settled();
		attention.push({ type: "gone", id: "w" });
		await settled();
		assert.equal(p.element("message").disabled, true);
		p.element("settings-close").onclick!();
		await settled();
		assert.ok(focusedNow(p) === p.element("search"), "the search has the focus");
		// The draft's folder control hidden while they were open: the composer, which takes input, gets it.
		p.element("new").onclick!();
		await until(() => !p.element("folder-control").hidden);
		p.element("folder-control").focus();
		p.element("gear").onclick!();
		await settled();
		p.element("folder-control").hidden = true;
		p.element("settings-close").onclick!();
		await settled();
		assert.ok(focusedNow(p) === p.element("message"), "the composer has the focus");
		// The composer in an inert part of the page: the search gets it.
		p.element("folder-control").hidden = false;
		p.element("message").focus();
		p.element("gear").onclick!();
		await settled();
		p.element("composer").toggleAttribute("inert", true);
		p.element("settings-close").onclick!();
		await settled();
		assert.ok(focusedNow(p) === p.element("search"), "the search has the focus");
	});
});

describe("interactive harness settings", () => {
	it("retains a draft across tabs and languages, validates, resets and saves from the keyboard ring", async () => {
		const { p } = await settingsPage({ answer: url => {
			if (url === "/api/harness") return { status: 200, body: { groups, limits, values: defaults, profiles: [] } };
			if (url === "/api/harness/save") return { status: 200, body: { saved: true } };
		} });
		const panel = p.element("panel-harness");
		const inputs = () => tagged(panel, "input");
		const save = () => tagged(panel, "button").at(-1)!.onclick!();
		p.element("gear").onclick!();
		p.element("tab-harness").onclick!();
		await until(() => inputs().length > 0);
		assert.deepEqual(shown(p).panels, ["harness"]);
		p.element("tab-harness").focus();
		key(p, { key: "Tab", target: p.element("tab-harness") });
		await until(() => focusedNow(p) === inputs()[0]);
		inputs()[0].value = "-1";
		save();
		assert.match(panel.textContent, /Vérifiez/);
		assert.deepEqual(bodies(p, "/api/harness/save"), []);
		tagged(panel, "button")[0].onclick!();
		assert.equal(inputs()[0].value, "0");
		inputs()[1].value = "9000";
		p.element("tab-language").onclick!();
		p.element("language-en").onclick!();
		await until(() => panel.textContent.includes("Tool calls"));
		p.element("tab-harness").onclick!();
		assert.equal(inputs()[1].value, "9000");
		save();
		await until(() => panel.textContent.includes("Saved for future sessions"));
		assert.deepEqual(bodies(p, "/api/harness/save"), [{ expected: defaults, values: { ...defaults, shellTimeout: 9000 } }]);
		inputs()[1].value = "1";
		p.element("settings-close").onclick!();
		assert.equal(bodies(p, "/api/harness/save").length, 1);
	});

	it("keeps conflicting fields visible and reloads the latest values on request", async () => {
		let n = 0;
		const { p } = await settingsPage({ window: true, answer: url => {
			if (url === "/api/harness") return { status: 200, body: { groups, limits, values: { ...defaults, parallelTools: ++n }, profiles: [] } };
			if (url === "/api/harness/save") return { status: 409, body: { error: "harness.conflict" } };
		} });
		const panel = p.element("panel-harness");
		p.element("gear").onclick!();
		p.element("tab-harness").onclick!();
		await until(() => tagged(panel, "input").length > 0);
		const input = tagged(panel, "input")[0];
		input.value = "7";
		tagged(panel, "button").at(-1)!.onclick!();
		await until(() => panel.textContent.includes("modifiés ailleurs"));
		assert.equal(input.value, "7");
		tagged(panel, "button").at(-2)!.onclick!();
		await until(() => tagged(panel, "input")[0]?.value === "3");
	});
});

describe("conversational execution preferences", () => {
	for (const window of [false, true]) {
		it("reviews, edits and explicitly saves a suggestion in " + (window ? "the desktop window" : "the browser"), async () => {
			const suggestion = { sequence: 4, changes: { shellTimeout: 30000, active: 2, questionTool: 0, profile: "choose" } };
			const events = new Feed();
			events.push({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false, execution: suggestion });
			const { p } = await settingsPage({ window, threads: [entry("chat", "Fil 1")], answer: (url, body) => {
				if (url === "/api/events") return { status: 200, body: events };
				if (url === "/api/harness") return { status: 200, body: { groups, limits, values: { ...defaults }, profiles: [],
					...(body.action === "review" ? { suggestion } : {}) } };
				if (url === "/api/harness/save") return { status: 200, body: { saved: true } };
			} });
			const panel = p.element("panel-harness"), banner = p.element("execution-offer");
			p.threadRow(0).onclick!();
			await until(() => !banner.hidden);
			assert.deepEqual(bodies(p, "/api/harness/save"), []);
			assert.equal(shown(p).open, false);
			tagged(banner, "button")[0].onclick!();
			await until(() => tagged(panel, "input").length > 0);
			assert.deepEqual(shown(p).panels, ["harness"]);
			assert.deepEqual(bodies(p, "/api/harness").at(-1), { action: "review", thread: "chat", sequence: 4 });
			assert.match(panel.textContent, /0 → 30000/);
			assert.match(panel.textContent, /À choisir dans la liste/);
			const duration = tagged(panel, "input")[1];
			assert.equal(duration.value, "30000");
			duration.value = "25000";
			duration.oninput!();
			assert.deepEqual(bodies(p, "/api/harness/save"), []);
			tagged(panel, "button").at(-1)!.onclick!();
			await until(() => panel.textContent.includes("Enregistré pour les prochaines sessions"));
			assert.deepEqual(bodies(p, "/api/harness/save"), [{ thread: "chat", sequence: 4, expected: defaults,
				values: { ...defaults, shellTimeout: 25000, active: 2, questionTool: 0 } }]);
			events.push({ type: "studio_execution" });
			await until(() => banner.hidden);
			assert.deepEqual(commands(p), []);
		});
	}
});
