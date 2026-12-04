import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { type BindingAnswers, type BindingCall, cookieJar, desktopWindow, type ElementDouble, Feed, type Jar, NO_STATE, type Notifications, page } from "./fixtures/gui-page.ts";

/** Until the page has taken every step it takes by itself. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
async function until(holds: () => boolean): Promise<void> {
	for (const deadline = Date.now() + 5000; !holds(); await new Promise((resolve) => setTimeout(resolve, 5))) if (Date.now() > deadline) assert.fail("the page never got there");
}
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
const classed = (root: ElementDouble, name: string) => within(root).filter((element) => element.className.split(" ").includes(name));
const tagged = (root: ElementDouble, tag: string) => within(root).filter((element) => element.localName === tag);
const text = (root: ElementDouble | undefined) => root?.textContent ?? "";
type Page = Awaited<ReturnType<typeof page>>;
type Answer = { status: number; body: unknown };

/** What the page says in the window, as desktop.js, api.js and app.js write it. */
const UNBOUND = "La fenêtre n’a pas ses liaisons : réinstallez sepia.";
const NO_KEY = "La fenêtre n’a pas reçu sa clé : fermez sepia et rouvrez-le.";
const CONNECTING = "Connexion à l’interface locale…";
const READY = "Serveur local prêt · ouvrez une session, ou commencez-en une.";
/** What the line of the connection says once the page opened on a new session's draft (openAtStart of threads.js). */
const OPENED_ON_A_DRAFT = "Nouvelle session : rien n’est créé avant le premier envoi.";
const NOTICES = { input: "Une question attend votre réponse.", done: "L’exécution est terminée.", exited: "Le processus du fil s’est arrêté." };
const EMPTY_THREAD = `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false })}\n`;
const HTML = readFileSync(new URL("../gui/page/index.html", import.meta.url), "utf8");
const BINDINGS = ["Code", "PickFolder", "Notify", "OpenExternal", "SetTheme", "OpenInBrowser", "Brought", "SetLanguage"];

/** A thread as the attention stream says it, asking nothing unless `fields` say otherwise. */
/** A thread's name as the server sends it: `Fil N` its said text, any other a text no server sends. */
const named = (name: string): unknown => (/^Fil [1-9][0-9]*$/.test(name) ? { code: "thread.name", params: { number: Number(name.slice(4)) } } : name);
const entry = (id: string, name: string, fields: Record<string, unknown> = {}) => ({ id, name: named(name), folder: "f_AAAAAAAAAAAAAAAAAAAAAA", session: null, title: name, lastActivity: null, input: false, working: false, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null, ...fields });
/** A thread whose question waits: the page opens on it rather than on a draft, which leaves the keys that open one to be seen opening it. */
const WAITING = [entry("w", "Fil 1", { input: true })];

type Options = { answers?: BindingAnswers; without?: string[]; threads?: unknown[]; answer?: (url: string, body: Record<string, unknown>) => Answer | undefined; protocol?: string; plant?: boolean; theme?: string; focused?: boolean; notifications?: Notifications; jar?: Jar; hash?: string };

/**
 * A page drawn in the desktop application's window (`wails:` and every binding), unless the options
 * say otherwise, of a server that keeps the contract's folders and the threads given; `answer`
 * answers a route first. The test writes to the attention stream (`feed`).
 */
async function inTheWindow({ answers, without = [], threads = [], answer = () => undefined, protocol = "wails:", plant = true, theme, focused, notifications = { permission: "granted" }, jar = cookieJar(), hash = "" }: Options = {}) {
	const app = desktopWindow(answers, without);
	const feed = new Feed();
	const p = await page(hash, (url, body) => {
		const given = answer(url, body as Record<string, unknown>);
		if (given !== undefined) return given;
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") { feed.push({ type: "snapshot", threads, folders: contract.folders }); return { status: 200, body: feed }; }
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/events") return { status: 200, body: EMPTY_THREAD };
		return { status: 200, body: {} };
	}, undefined, notifications, jar, plant ? { protocol, go: app.go, runtime: app.runtime, theme, focused } : { protocol, theme, focused });
	await settled();
	return { p, app, feed };
}
const routes = (p: Page) => p.seen.flatMap((step) => (step.fetch ? [step.fetch.url] : []));
const bodies = (p: Page, route: string) => p.seen.flatMap((step) => (step.fetch?.url === route ? [JSON.parse(JSON.stringify(step.fetch.body))] : []));
/** The calls the page made of the application's bindings alone, by name and arguments (not the runtime's EventsOn). */
const bound = (calls: BindingCall[]) => calls.filter((call) => BINDINGS.includes(call.name)).map((call) => [call.name, ...call.args]);
const themeShown = (p: Page) => [p.root.getAttribute("data-theme"), ["theme-system", "theme-light", "theme-dark"].filter((id) => p.element(id).getAttribute("aria-pressed") === "true")];
/** A key the window hears, as a browser hands it: `stopped` tells whether the page stopped it. */
function key(p: Page, fields: Record<string, unknown>) {
	const event = { key: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, target: undefined as unknown, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...fields };
	p.window("keydown", event);
	return event;
}
/** Selects the `index`th live thread of the panel, until its controls take input. */
async function choose(p: Page, index: number) {
	p.threadRow(index).onclick!();
	await until(() => p.element("message").disabled === false && p.threadRow(index)?.attributes.get("aria-current") === "true");
}
type Desktop = { DESKTOP: boolean; IN_THE_WINDOW: boolean; BOUNDS: Record<string, number>; code(): Promise<string>; pickFolder(): Promise<string>; notifyApp(tag: unknown, title: unknown, body: unknown): Promise<void>; openExternal(url: unknown): Promise<void>; setTheme(theme: unknown): Promise<void>; quit(): void };
const desktopOf = async (p: Page) => (await p.module("desktop.js")) as Desktop;

describe("the page's desktop mode", () => {
	it("is the mode of a page of the window that has every binding, and of no page of a browser, even with the bindings planted", async () => {
		const { p, app } = await inTheWindow();
		assert.equal((await desktopOf(p)).DESKTOP, true);
		assert.deepEqual([...p.listened()].filter(([name]) => name === "click" || name === "auxclick"), [["click", 2], ["auxclick", 1]]);
		for (const protocol of ["http:", "https:", "file:", "wails", "WAILS:"]) {
			const { p: browser, app: planted } = await inTheWindow({ protocol, hash: "#browser-code" });
			const desktop = await desktopOf(browser);
			assert.deepEqual([desktop.DESKTOP, desktop.IN_THE_WINDOW], [false, false], protocol);
			assert.deepEqual(planted.calls, [], `${protocol}: no binding and no runtime function is called`);
			assert.deepEqual(bodies(browser, "/api/key"), [{ code: "browser-code" }], protocol);
			// The session menu has one click listener in every page; external-link interception belongs to the window alone.
			assert.deepEqual([...browser.listened()].filter(([name]) => name === "click" || name === "auxclick"), [["click", 1]], protocol);
			assert.equal(browser.element("new-key").textContent, "", `${protocol}: the key index.html says is left as it is`);
			assert.equal(text(browser.element("notify")), "Notifications activées", protocol);
		}
		assert.deepEqual(bound(app.calls), [["Code"]]);
	});
	it("says that a page of the window without its bindings has none, asks nothing and stays inert", async () => {
		for (const without of [...BINDINGS.map((name) => [name]), ["EventsOn"], ["Quit"], [...BINDINGS, "EventsOn", "Quit"]]) {
			const { p, app } = await inTheWindow({ without });
			assert.equal((await desktopOf(p)).DESKTOP, false, without.join());
			assert.equal(p.element("connection").textContent, UNBOUND, without.join());
			assert.deepEqual([routes(p), app.calls], [[], []], without.join());
			assert.equal(p.element("new").disabled, true, without.join());
			assert.equal(p.element("new-key").textContent, "", without.join());
		}
		// No window object at all: the same.
		const { p } = await inTheWindow({ plant: false });
		assert.equal(p.element("connection").textContent, UNBOUND);
		assert.deepEqual(routes(p), []);
		// A theme chosen there is drawn and said not kept.
		p.element("theme-dark").onclick!();
		await settled();
		assert.equal(p.element("error").textContent, `Le thème s’applique à cette fenêtre, mais l’application ne le garde pas pour la prochaine : ${UNBOUND}`);
	});
});

describe("the key of the window", () => {
	it("trades the code the window gives for the key, with no fragment nor history, and a reload asks the window again", async () => {
		let give!: (code: string) => void;
		const { p, app } = await inTheWindow({ answers: { Code: () => new Promise<string>((resolve) => { give = resolve; }) } });
		assert.equal(p.element("connection").textContent, CONNECTING);
		assert.deepEqual(routes(p), []);
		give("Ab0_-z");
		await until(() => p.element("connection").textContent === OPENED_ON_A_DRAFT);
		assert.deepEqual(JSON.parse(JSON.stringify(p.seen.slice(0, 2))), [
			{ fetch: { url: "/api/key", headers: { "Content-Type": "application/json" }, body: { code: "Ab0_-z" } } },
			{ fetch: { url: "/api/attention", headers: { "Content-Type": "application/json", "X-Sepia-Key": "k" }, body: {} } },
		]);
		assert.equal(p.seen.some((step) => step.replaceState), false);
		assert.equal(p.listened().has("hashchange"), false);
		assert.deepEqual(bound(app.calls), [["Code"]]);
		assert.equal(p.element("new").disabled, false);
		// A reload is another page: it asks the window for a code again, and trades it.
		const { p: reloaded, app: again } = await inTheWindow({ answers: { Code: () => "second-code" } });
		assert.deepEqual([bound(again.calls), bodies(reloaded, "/api/key")], [[["Code"]], [{ code: "second-code" }]]);
	});
	it("says the window gave no key when its interface is not ready, refuses a code of another shape, and says a code that did not serve", async () => {
		const { p } = await inTheWindow({ answers: { Code: () => "" } });
		assert.deepEqual([p.element("connection").textContent, p.element("error").textContent, routes(p), p.element("new").disabled], [NO_KEY, "", [], true]);
		for (const forged of ["a b", "a/b", "a\u0000", "x".repeat(513), 42, null, undefined, { code: "a" }, "é"]) {
			const { p: refused } = await inTheWindow({ answers: { Code: () => forged } });
			assert.deepEqual([refused.element("connection").textContent, routes(refused)], [NO_KEY, []], String(forged));
			assert.equal(refused.element("error").textContent, "La fenêtre a donné un code d’une forme inattendue.", String(forged));
		}
		const { p: failed } = await inTheWindow({ answers: { Code: () => { throw new Error("binding failed"); } } });
		assert.deepEqual([failed.element("connection").textContent, failed.element("error").textContent, routes(failed)], [NO_KEY, "binding failed", []]);
		// The proxy's refusal is its code, drawn in the page's words.
		const { p: spent } = await inTheWindow({ answer: (url) => (url === "/api/key" ? { status: 403, body: { error: "proxy.codeSpent", params: {} } } : undefined) });
		assert.deepEqual([spent.element("connection").textContent, spent.element("error").textContent], [NO_KEY, "Ce code a déjà servi : rechargez la fenêtre."]);
	});
});

describe("the theme of the window", () => {
	it("opens in the theme the application served on the root, Système for anything else, and reads or writes no cookie", async () => {
		for (const [served, theme] of [["dark", "dark"], ["light", "light"], ["system", "system"], [undefined, "system"], ["Sombre", "system"], ["", "system"], ["__proto__", "system"], ["dark ", "system"]] as const) {
			// A browser that throws at each use of the cookies: the window's page opens without a word.
			const { p } = await inTheWindow({ theme: served, jar: "refused" });
			assert.deepEqual(themeShown(p), [theme, [`theme-${theme}`]], String(served));
			assert.equal(p.element("error").textContent, "", String(served));
		}
		const jar = cookieJar([["sepia-theme", "dark"]]);
		const { p } = await inTheWindow({ theme: "light", jar });
		assert.deepEqual(themeShown(p), ["light", ["theme-light"]]);
		p.shown(false); p.shown(true);
		assert.deepEqual(themeShown(p), ["light", ["theme-light"]]);
		p.element("theme-dark").onclick!();
		await settled();
		assert.deepEqual(jar, { cookies: [["sepia-theme", "dark"]], written: [] });
	});
	it("draws the theme a click chooses, then hands it to the application, and says when the application did not keep it", async () => {
		const { p, app } = await inTheWindow({ theme: "system" });
		for (const theme of ["dark", "light", "system"]) {
			p.element(`theme-${theme}`).onclick!();
			await settled();
			assert.deepEqual(themeShown(p), [theme, [`theme-${theme}`]]);
		}
		assert.deepEqual(bound(app.calls).slice(1), [["SetTheme", "dark"], ["SetTheme", "light"], ["SetTheme", "system"]]);
		assert.equal(p.element("error").textContent, "");
		const { p: refused } = await inTheWindow({ answers: { SetTheme: () => { throw new Error("state file not written"); } } });
		refused.element("theme-dark").onclick!();
		await settled();
		assert.deepEqual(themeShown(refused), ["dark", ["theme-dark"]]);
		assert.equal(refused.element("error").textContent, "Le thème s’applique à cette fenêtre, mais l’application ne le garde pas pour la prochaine : state file not written");
	});
	it("hands the application a theme or a language once the one chosen before was handed, failed or not, so the last chosen is the one kept", async () => {
		for (const [binding, prefix, choices] of [["SetTheme", "theme-", ["dark", "light", "system"]], ["SetLanguage", "language-", ["en", "fr", "system"]]] as const) {
			// The application runs the calls in whatever order: here each waits until the test ends it, the first failing.
			const pending: { choice: string; end: () => void }[] = [];
			let kept = "";
			const answer = (choice: unknown) => new Promise<void>((resolve, reject) => {
				pending.push({ choice: String(choice), end: () => { if (pending.length === 1) { reject(new Error("zz")); return; } kept = String(choice); resolve(); } });
			});
			const { p } = await inTheWindow({ answers: { [binding]: answer } });
			for (const choice of choices) p.element(`${prefix}${choice}`).onclick!();
			await settled();
			assert.deepEqual(pending.map(({ choice }) => choice), [choices[0]], `${binding}: one call at a time`);
			for (let at = 0; at < choices.length; at++) {
				pending[at].end();
				await settled();
				assert.deepEqual(pending.map(({ choice }) => choice), choices.slice(0, Math.min(at + 2, choices.length)), `${binding}: the next once the one before ended`);
			}
			assert.equal(kept, choices.at(-1), binding);
		}
	});
});

describe("the notifications of the window", () => {
	it("hands the application each notification with the thread's tag, the three parts of its title and a fixed text, and never touches the browser's", async () => {
		const { p, app, feed } = await inTheWindow({ threads: [entry("t", "Fil 1"), entry("u", "Fil 2"), entry("x", "Fil 3"), entry("z", "<b>Fil</b>")] });
		await choose(p, 0);
		const step = async (...records: unknown[]) => { feed.push(...records); await settled(); };
		await step({ type: "thread", thread: entry("u", "Fil 2", { input: true, working: true }) });
		await step({ type: "thread", thread: entry("u", "Fil 2", { working: true }) }, { type: "thread", thread: entry("u", "Fil 2") });
		await step({ type: "thread", thread: entry("x", "Fil 3", { working: true }) }, { type: "thread", thread: entry("x", "Fil 3", { exited: true, code: 1 }) });
		// A name the server would not make is not said; an id it would not make gives no tag of a thread.
		await step({ type: "thread", thread: entry("z", "<b>Fil</b>", { input: true }) });
		await step({ type: "thread", thread: entry("t/../x", "Fil 9", { working: true }) }, { type: "thread", thread: entry("t/../x", "Fil 9", { input: true }) });
		assert.deepEqual(bound(app.calls).filter(([name]) => name === "Notify"), [
			["Notify", "sepia-u", "sepia · Fil 2 · sepia", NOTICES.input],
			["Notify", "sepia-u", "sepia · Fil 2 · sepia", NOTICES.done],
			["Notify", "sepia-x", "sepia · Fil 3 · sepia", NOTICES.exited],
			["Notify", "sepia-z", "sepia · un fil · sepia", NOTICES.input],
			["Notify", "sepia", "sepia · Fil 9 · sepia", NOTICES.input],
		]);
		assert.deepEqual([p.touched, p.seen.filter((step) => step.notified || step.asked)], [[], []]);
		assert.equal(p.element("error").textContent, "");
	});
	it("says on its button that the application notifies, and asks the browser nothing on a click", async () => {
		const { p } = await inTheWindow({ notifications: { permission: "default" } });
		assert.deepEqual([text(p.element("notify")), p.element("notify").disabled], ["Notifications par l’application", true]);
		p.element("notify").onclick!();
		await settled();
		assert.deepEqual([p.touched, p.seen.filter((step) => step.asked)], [[], []]);
	});
	it("notifies of the thread on screen while the window has not the focus, and of none it shows in a focused window; a browser's page does not ask for the focus", async () => {
		const { p, app, feed } = await inTheWindow({ threads: [entry("t", "Fil 1")], focused: false });
		await choose(p, 0);
		feed.push({ type: "thread", thread: entry("t", "Fil 1", { input: true }) });
		await settled();
		p.focus(true);
		feed.push({ type: "thread", thread: entry("t", "Fil 1") }, { type: "thread", thread: entry("t", "Fil 1", { input: true }) });
		await settled();
		assert.deepEqual(bound(app.calls).filter(([name]) => name === "Notify").map(([, tag]) => tag), ["sepia-t"]);
		// In a browser a visible tab is the page on screen, whatever the window's focus.
		const { p: browser, feed: browserFeed } = await inTheWindow({ protocol: "http:", hash: "#c", threads: [entry("t", "Fil 1")], focused: false });
		await choose(browser, 0);
		browserFeed.push({ type: "thread", thread: entry("t", "Fil 1", { input: true }) });
		await settled();
		assert.deepEqual(browser.seen.filter((step) => step.notified), []);
	});
	it("brings forward the thread of a notification the user clicked, and nothing for an id the server did not list or would not make", async () => {
		const { p, app } = await inTheWindow({ threads: [entry("t", "Fil 1"), entry("u", "Fil 2")] });
		await until(() => p.threadRows().length === 2);
		assert.deepEqual(app.calls.filter((call) => call.name === "EventsOn"), [{ name: "EventsOn", args: ["sepia:fil"] }]);
		for (const forged of ["gone", "../t", "", 7, null, { id: "u" }, "u u"]) app.emit("sepia:fil", forged);
		await settled();
		assert.deepEqual(bodies(p, "/api/events"), []);
		app.emit("sepia:fil", "u");
		await until(() => bodies(p, "/api/events").length === 1);
		assert.deepEqual(bodies(p, "/api/events"), [{ thread: "u", language: "fr" }]);
		await until(() => p.threadRow(1).attributes.get("aria-current") === "true");
	});
});

describe("what the page hands the application", () => {
	it("refuses a text out of its bound or shape before any binding is called", async () => {
		const { p, app } = await inTheWindow();
		const desktop = await desktopOf(p);
		const before = app.calls.length;
		const over = (bound: number) => "x".repeat(bound + 1);
		for (const [tag, title, body] of [[over(80), "t", "b"], ["sepia", over(120), "b"], ["sepia", "t", over(300)], ["sepia\u0007", "t", "b"], ["sepia", "t‮", "b"], ["sepia", "t", "b\n"], [1, "t", "b"], ["sepia", null, "b"]]) {
			await assert.rejects(desktop.notifyApp(tag, title, body), /^Error: La page ne notifie pas d’un texte de cette forme\.$/, JSON.stringify([tag, title, body]));
		}
		await desktop.notifyApp("x".repeat(80), "x".repeat(120), "x".repeat(300));
		for (const url of ["javascript:alert(1)", "file:///etc/passwd", "wails://wails/", "https://user:pw@example.com/", "https://user@example.com/", "https://:pw@example.com/", "https:///x", "https://EXAMPLE.com/", "https://example.com", `https://example.com/${"x".repeat(2029)}`, "https://example.com/\u0000", " https://example.com/", "http:example.com", 42, null]) {
			await assert.rejects(desktop.openExternal(url), /^Error: La page n’ouvre pas cette adresse\.$/, String(url));
		}
		await desktop.openExternal(`https://example.com/${"x".repeat(2028)}`);
		for (const theme of ["Sombre", "", "dark ", null, "__proto__"]) await assert.rejects(desktop.setTheme(theme), /^Error: La page n’a pas ce thème\.$/, String(theme));
		assert.deepEqual(bound(app.calls.slice(before)), [["Notify", "x".repeat(80), "x".repeat(120), "x".repeat(300)], ["OpenExternal", `https://example.com/${"x".repeat(2028)}`]]);
	});
	it("refuses a folder the system's dialog gives that is no absolute path written as itself", async () => {
		for (const given of ["relative/x", "~/x", "/a\u0007b", `/${"x".repeat(4096)}`, 1, null, undefined]) {
			const { p } = await inTheWindow({ answers: { PickFolder: () => given } });
			await assert.rejects((await desktopOf(p)).pickFolder(), /^Error: La fenêtre du système a donné un chemin que la page ne peut pas écrire tel quel\.$/, String(given));
		}
		const { p } = await inTheWindow({ answers: { PickFolder: () => `/${"x".repeat(4095)}` } });
		assert.equal(await (await desktopOf(p)).pickFolder(), `/${"x".repeat(4095)}`);
	});
});

describe("the links of the window", () => {
	it("opens a link clicked anywhere in it, by the main or the middle button, through the application once, and lets the page go nowhere", async () => {
		const { p, app } = await inTheWindow();
		const made = p.dom.link("https://example.com/a?b=c#d")!;
		const inner = p.dom.make("span", {}, "dans le lien");
		made.anchor.append(inner);
		const before = app.calls.length;
		assert.equal(p.click(made.anchor), true);
		assert.equal(p.click(inner), true);
		assert.equal(p.click(inner, "auxclick", 1), true);
		// Another button goes nowhere, and opens nothing.
		assert.equal(p.click(made.anchor, "auxclick", 2), true);
		// What stands beside a link is no link.
		assert.equal(p.click(made.whole.children[1]), false);
		assert.equal(p.click(p.element("new")), false);
		await settled();
		assert.deepEqual(bound(app.calls.slice(before)), [["OpenExternal", "https://example.com/a?b=c#d"], ["OpenExternal", "https://example.com/a?b=c#d"], ["OpenExternal", "https://example.com/a?b=c#d"]]);
		assert.equal(p.element("error").textContent, "");
		// An address the page does not open is said, and the page still goes nowhere.
		const long = p.dom.link(`https://example.com/${"x".repeat(2100)}`)!;
		assert.equal(p.click(long.anchor), true);
		await settled();
		assert.equal(p.element("error").textContent, "La page n’ouvre pas cette adresse.");
		assert.equal(bound(app.calls.slice(before)).length, 3);
	});
	it("leaves a link of a browser's page to the browser", async () => {
		const { p, app } = await inTheWindow({ protocol: "http:", hash: "#c" });
		const made = p.dom.link("https://example.com/")!;
		assert.deepEqual([p.click(made.anchor), p.click(made.anchor, "auxclick", 1)], [false, false]);
		assert.deepEqual(app.calls, []);
	});
});

describe("the menu of a link in the window", () => {
	it("is hidden by the property of the style Wails reads, on every link", () => {
		const style = readFileSync(new URL("../gui/page/style.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
		assert.match(style, /(^|\})\s*a\[href\]\s*\{\s*--default-contextmenu:\s*hide;\s*\}/);
	});
});

describe("the folder chosen in the system's dialog", () => {
	it("checks the folder the dialog gives as a typed path, chooses it for the draft, does nothing when the dialog is cancelled, and asks first for the home folder", async () => {
		const given: string[] = ["", "/home/jo/lab/ai/docs", "/home/jo"];
		const checks: Record<string, Answer> = { "/home/jo/lab/ai/docs": { status: 200, body: contract.answers.checked }, "/home/jo": { status: 200, body: contract.answers.checkedHome } };
		const { p, app } = await inTheWindow({ answers: { PickFolder: () => given.shift() }, answer: (url, body) => (url === "/api/folders/check" ? checks[String(body.path)] : undefined) });
		p.element("new").onclick!();
		await settled();
		p.element("folder-control").onclick!();
		await settled();
		const pick = () => tagged(p.element("folder-popover"), "button").find((button) => text(classed(button, "fp-name")[0]) === "Choisir un dossier…")!;
		assert.equal(text(classed(pick(), "fp-note")[0]), "la fenêtre du système");
		const chosen = p.element("folder-chosen").textContent;
		// Cancelled: nothing is checked, nothing changes.
		pick().onclick!();
		await settled();
		assert.deepEqual([bodies(p, "/api/folders/check"), p.element("folder-chosen").textContent, p.element("folder-popover").hidden], [[], chosen, false]);
		pick().onclick!();
		await until(() => p.element("folder-chosen").textContent === "docs");
		assert.deepEqual(bodies(p, "/api/folders/check"), [{ path: "/home/jo/lab/ai/docs" }]);
		assert.equal(p.element("where").textContent, "Travaillera dans ~/lab/ai/docs");
		// The home folder: its question first, then the draft's folder once confirmed.
		p.element("folder-control").onclick!();
		await settled();
		pick().onclick!();
		await until(() => classed(p.element("folder-popover"), "fp-confirm").length === 1);
		assert.equal(tagged(p.element("folder-popover"), "input")[0].value, "/home/jo");
		tagged(classed(p.element("folder-popover"), "fp-confirm")[0], "button").find((button) => text(button) === "Oui, commencer ici")!.onclick!();
		await settled();
		assert.equal(p.element("folder-chosen").textContent, "jo");
		assert.deepEqual(bound(app.calls).filter(([name]) => name === "PickFolder").length, 3);
		// A browser's popover gives its field the focus and calls no dialog.
		const { p: browser, app: planted } = await inTheWindow({ protocol: "http:", hash: "#c" });
		browser.element("new").onclick!();
		await settled();
		browser.element("folder-control").onclick!();
		await settled();
		const browserPick = tagged(browser.element("folder-popover"), "button").find((button) => text(classed(button, "fp-name")[0]) === "Choisir un dossier…")!;
		assert.equal(text(classed(browserPick, "fp-note")[0]), "tapez son chemin ci-dessus");
		browserPick.onclick!();
		await settled();
		assert.deepEqual(planted.calls, []);
		assert.ok(browser.focusedElements.at(-1) === tagged(browser.element("folder-popover"), "input")[0]);
	});
});

describe("the keys of the window", () => {
	it("makes Ctrl+N a new session and Ctrl+Q a quit in the window alone, keeps Alt+N, and says Ctrl+N where the page says its key", async () => {
		const { p, app } = await inTheWindow({ threads: WAITING });
		await until(() => p.element("heading").textContent !== "" && p.element("folder-control").hidden);
		assert.deepEqual([p.element("new-key").textContent, p.element("rail-new").getAttribute("title")], ["Ctrl+N", "Nouvelle session (Ctrl+N)"]);
		assert.match(((await p.module("panel.js")) as { FIRST_RUN_KEYS: string }).FIRST_RUN_KEYS, /^Ctrl\+N : nouvelle session · /);
		assert.equal(key(p, { key: "n", ctrlKey: true }).stopped, true);
		await settled();
		assert.equal(p.element("folder-control").hidden, false, "Ctrl+N opens a draft");
		for (const other of [{ key: "n", ctrlKey: true, shiftKey: true }, { key: "n", ctrlKey: true, altKey: true }, { key: "q", ctrlKey: true, metaKey: true }, { key: "q", altKey: true }, { key: "q" }]) {
			assert.equal(key(p, other).stopped, false, JSON.stringify(other));
		}
		assert.equal(app.calls.some((call) => call.name === "Quit"), false);
		assert.equal(key(p, { key: "q", ctrlKey: true }).stopped, true);
		assert.equal(key(p, { key: "Unidentified", code: "KeyQ", ctrlKey: true }).stopped, true);
		await settled();
		assert.deepEqual(app.calls.filter((call) => call.name === "Quit").length, 2);
		const { p: alt } = await inTheWindow({ threads: WAITING });
		assert.equal(key(alt, { key: "n", altKey: true }).stopped, true);
		await settled();
		assert.equal(alt.element("folder-control").hidden, false, "Alt+N opens a draft");
		// A browser keeps Ctrl+N and Ctrl+Q for its own window, and the page says Alt+N.
		const { p: browser, app: planted } = await inTheWindow({ protocol: "http:", hash: "#c", threads: WAITING });
		assert.deepEqual([key(browser, { key: "n", ctrlKey: true }).stopped, key(browser, { key: "q", ctrlKey: true }).stopped], [false, false]);
		await settled();
		assert.deepEqual([browser.element("folder-control").hidden, planted.calls], [true, []]);
		// index.html's own words are left as they are.
		assert.match(HTML, /<span id="new-key" class="nkey">Alt\+N<\/span>/);
		assert.deepEqual([browser.element("new-key").textContent, browser.element("rail-new").getAttribute("title")], ["", "Nouvelle session (Alt+N)"]);
		assert.match(((await browser.module("panel.js")) as { FIRST_RUN_KEYS: string }).FIRST_RUN_KEYS, /^Alt\+N : nouvelle session · /);
	});
	it("takes from the window, once, the images a drop or a paste brought that WebKitGTK does not hand the page, and says a drop that brought none", async () => {
		const png = Buffer.from("\x89PNG\r\n\x1a\nthe rest", "latin1").toString("base64");
		const given: Record<string, unknown[]> = { drop: [{ images: [{ mimeType: "image/png", data: png }], ignored: 1 }, { images: [], ignored: 0 }, { images: [{ mimeType: "text/html", data: png }], ignored: 0 }, { images: Array.from({ length: 5 }, () => ({ mimeType: "image/png", data: png })), ignored: 0 }, { images: [], ignored: -1 }], paste: [{ images: [], ignored: 0 }, { images: [{ mimeType: "image/jpeg", data: png }], ignored: 0 }] };
		const { p, app } = await inTheWindow({ threads: [entry("t", "Fil 1")], answers: { Brought: (kind) => given[String(kind)].shift() } });
		await choose(p, 0);
		const composer = p.element("composer");
		/** A drop of a file of the file manager, as WebKitGTK hands it: an address the page cannot read. */
		const dropped = (uris = "") => {
			const event = { dataTransfer: { types: ["text/uri-list", "text/html"], files: [], dropEffect: "", getData: (type: string) => (type === "text/uri-list" ? uris : "") }, prevented: false, stopped: false, preventDefault() { event.prevented = true; }, stopPropagation() { event.stopped = true; } };
			composer.ondrop!(event);
			return event;
		};
		const images = () => tagged(p.element("images"), "canvas").length;
		const { DROPPED_ADDRESS } = (await p.module("composer.js")) as { DROPPED_ADDRESS: Record<string, string> };
		assert.equal(dropped().prevented, true);
		await until(() => images() === 1 && !p.element("images").textContent.includes("Préparation"));
		assert.equal(p.element("error").textContent, "1 fichier ignoré : seules les images s’ajoutent à un message.");
		// A link is refused as before, and the window is not asked.
		dropped("https://example.com/vue.png\r\n");
		assert.equal(p.element("error").textContent, DROPPED_ADDRESS.link);
		// A drop the window saw nothing of is said, and an answer of another shape is refused.
		dropped();
		await until(() => p.element("error").textContent === DROPPED_ADDRESS.unread);
		dropped("file:///home/u/page.html");
		await until(() => p.element("error").textContent === "La fenêtre a donné une image d’une forme inattendue.");
		const shape = "La fenêtre a donné ce qu’un geste a apporté sous une forme inattendue.";
		for (const _ of ["five images", "a count below zero"]) {
			p.element("error").textContent = "";
			dropped();
			await until(() => p.element("error").textContent === shape);
		}
		assert.equal(images(), 1);
		// A paste that holds no file asks the window for the clipboard's image, and is left to WebKit:
		// its text is pasted. One that brought nothing says nothing.
		const pasted = () => { let prevented = false; composer.onpaste!({ clipboardData: { files: [] }, preventDefault() { prevented = true; } }); return prevented; };
		assert.equal(pasted(), false);
		await until(() => bound(app.calls).filter(([name, kind]) => name === "Brought" && kind === "paste").length === 1);
		assert.equal(pasted(), false);
		await until(() => images() === 2 && !p.element("images").textContent.includes("Préparation"));
		assert.deepEqual(bound(app.calls).filter(([name]) => name === "Brought"), [["Brought", "drop"], ["Brought", "drop"], ["Brought", "drop"], ["Brought", "drop"], ["Brought", "drop"], ["Brought", "paste"], ["Brought", "paste"]]);
	});
	it("asks nothing of a window it is not in: a browser's page refuses a file given by its address, and pastes what the browser gives", async () => {
		const { p, app } = await inTheWindow({ protocol: "http:", plant: false, hash: "#code", threads: [entry("t", "Fil 1")] });
		await choose(p, 0);
		const { DROPPED_ADDRESS } = (await p.module("composer.js")) as { DROPPED_ADDRESS: Record<string, string> };
		const event = { dataTransfer: { types: ["text/uri-list"], files: [], dropEffect: "", getData: () => "file:///home/u/vue.png" }, prevented: false, preventDefault() { event.prevented = true; }, stopPropagation() {} };
		p.element("composer").ondrop!(event);
		assert.equal(p.element("error").textContent, DROPPED_ADDRESS.file);
		let prevented = false;
		p.element("composer").onpaste!({ clipboardData: { files: [] }, preventDefault() { prevented = true; } });
		await settled();
		assert.equal(prevented, false);
		assert.equal(p.element("error").textContent, DROPPED_ADDRESS.file, "a paste of no file says nothing");
		assert.deepEqual(bound(app.calls), []);
	});
	it("takes the letter of Ctrl by the place of its key only where the key gives no character of ASCII: Ctrl+A of a French keyboard quits nothing", async () => {
		const { p, app } = await inTheWindow({ threads: WAITING });
		const quits = () => app.calls.filter((call) => call.name === "Quit").length;
		// A French keyboard puts « a » at the place of Q and « q » at the place of A; Dvorak puts « ' »
		// at the place of Q, « b » at the place of N, « t » at the place of K and « r » at the place of O.
		// Greek and Hebrew put a sign of ASCII at the place of Q (« ; », « / ») and q nowhere: Ctrl+Q is
		// not taken there, a limit written in the guide (taking the place for a sign would take Dvorak's « ' »).
		for (const other of [{ key: "a", code: "KeyQ" }, { key: "'", code: "KeyQ" }, { key: ";", code: "KeyQ" }, { key: "/", code: "KeyQ" }, { key: "b", code: "KeyN" }, { key: "t", code: "KeyK" }, { key: "Dead", code: "KeyQ" }, { key: "", code: "KeyQ" }, { key: undefined, code: "KeyQ" }]) {
			assert.equal(key(p, { ...other, ctrlKey: true }).stopped, false, JSON.stringify(other));
		}
		await settled();
		assert.deepEqual([quits(), p.element("folder-control").hidden], [0, true]);
		assert.ok(p.focusedElements.at(-1) !== p.element("search"), "no Ctrl+K");
		assert.equal(key(p, { key: "q", code: "KeyA", ctrlKey: true }).stopped, true);
		// A Cyrillic layout gives no character of ASCII at the place of Q, nor does a key that names none.
		assert.equal(key(p, { key: "й", code: "KeyQ", ctrlKey: true }).stopped, true);
		assert.equal(key(p, { key: "Unidentified", code: "KeyQ", ctrlKey: true }).stopped, true);
		await settled();
		assert.equal(quits(), 3);
		// Colemak puts « k » at the place of N: Ctrl with it is the search, not a new session.
		assert.equal(key(p, { key: "k", code: "KeyN", ctrlKey: true }).stopped, true);
		await settled();
		assert.ok(p.focusedElements.at(-1) === p.element("search"), "Colemak's Ctrl+K is the search");
		assert.equal(p.element("folder-control").hidden, true, "Colemak's Ctrl+K opens no draft");
		assert.equal(key(p, { key: "т", code: "KeyN", ctrlKey: true }).stopped, true);
		await settled();
		assert.equal(p.element("folder-control").hidden, false, "Ctrl and the Cyrillic key at the place of N open a draft");
		// With a draft, Ctrl+O opens its folder's popover, and Ctrl with Dvorak's « r » at the place of O does not.
		assert.equal(key(p, { key: "r", code: "KeyO", ctrlKey: true }).stopped, false);
		await settled();
		assert.equal(p.element("folder-popover").hidden, true);
		assert.equal(key(p, { key: "щ", code: "KeyO", ctrlKey: true }).stopped, true);
		await settled();
		assert.equal(p.element("folder-popover").hidden, false);
		const { p: search } = await inTheWindow();
		assert.equal(key(search, { key: "л", code: "KeyK", ctrlKey: true }).stopped, true);
		await settled();
		assert.ok(search.focusedElements.at(-1) === search.element("search"), "Ctrl and the Cyrillic key at the place of K are the search");
	});
});
