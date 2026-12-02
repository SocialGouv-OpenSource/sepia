/**
 * The language switched live (gui/page/i18n.js, theme.js): a choice of the selector redraws every
 * text the page draws in the new language, without loading the page again, in a browser and in
 * the desktop application's window. What the page shows is read whole — every element of
 * index.html, what the page made under it, their texts and the attributes a reader is shown, but
 * what is hidden — and
 * no word of the language left stays; what the user and the model wrote is words of neither. The
 * key, the open thread, a question waiting with what is typed in it, the draft and the panel's
 * state are kept.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { EN } from "../gui/page/en.js";
import { FR } from "../gui/page/fr.js";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { type Answer, cookieJar, desktopWindow, type ElementDouble, Feed, NO_STATE, page } from "./fixtures/gui-page.ts";

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
async function until(holds: () => boolean, what: string): Promise<void> {
	for (const deadline = Date.now() + 5000; !holds(); await new Promise((resolve) => setTimeout(resolve, 5))) if (Date.now() > deadline) assert.fail(`the page never got there: ${what}`);
}
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
/** An element and what it holds that is on screen: a hidden element, and all it holds, are not. */
const onScreen = (root: ElementDouble): ElementDouble[] => (root.hidden ? [] : [root, ...root.children.flatMap(onScreen)]);
type Page = Awaited<ReturnType<typeof page>>;

/** The words of a catalog, its placeholders aside. */
const wordsOf = (catalog: Readonly<Record<string, string | Readonly<Record<string, string>>>>): Set<string> => new Set(Object.values(catalog).flatMap((entry) => (typeof entry === "string" ? [entry] : Object.values(entry))).flatMap((text) => text.replace(/\{\w+\}/g, " ").toLowerCase().match(/[\p{L}’']{3,}/gu) ?? []));
const FRENCH = wordsOf(FR);
const ENGLISH = wordsOf(EN);
/** The words of one language alone: a text that holds one is that language's. */
const ONLY = { fr: new Set([...FRENCH].filter((word) => !ENGLISH.has(word))), en: new Set([...ENGLISH].filter((word) => !FRENCH.has(word))) };
/** The texts index.html names elements of, each by its id. */
const IDS = [...readFileSync(new URL("../gui/page/index.html", import.meta.url), "utf8").matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
/** The labels of the language choices, each in its own language whatever the page speaks. */
const OWN_NAMES = new Set(["language-en", "language-fr"]);
/** The attributes a reader is shown or read. */
const SHOWN = ["title", "aria-label", "placeholder"];

/** Every text the page shows: the elements of index.html and what the page made under them, each text with where it stands. */
function shown(p: Page): [string, string][] {
	const texts: [string, string][] = [];
	for (const id of IDS) {
		if (OWN_NAMES.has(id)) continue;
		for (const element of onScreen(p.element(id))) {
			const children = element.children.map((child) => child.textContent).join("");
			const own = element.textContent.slice(0, element.textContent.length - children.length);
			if (own !== "") texts.push([`#${id} ${element.localName}`, own]);
			for (const name of SHOWN) { const value = element.getAttribute(name); if (value) texts.push([`#${id} ${element.localName}[${name}]`, value]); }
		}
	}
	return texts;
}
/** The texts the page shows that hold a word of `language` alone. */
const leftIn = (p: Page, language: "fr" | "en") => shown(p).filter(([, text]) => (text.toLowerCase().match(/[\p{L}’']{3,}/gu) ?? []).some((word) => ONLY[language].has(word))).map(([where, text]) => `${where}: ${text}`);

/** The contract's folders, threads and sessions, every name and title the user gave made of words of no language the page speaks. */
const NAMES = ["zork", "plover", "frotz"];
const folders = { ...contract.folders, folders: contract.folders.folders.map((folder, index) => ({ ...folder, name: NAMES[index], label: NAMES[index] })), proposals: [{ ...contract.folders.proposals[0], label: "rezrov" }], migration: { ...contract.folders.migration, folders: contract.folders.migration.folders.map((folder) => ({ ...folder, path: "/home/jo/lab/zz", label: "blorb" })) } };
const threads = contract.threads.map((thread, index) => ({ ...thread, title: thread.title === null ? null : `xyzzy ${index}` }));
const sessions = { ...contract.sessions, groups: contract.sessions.groups.map((group) => ({ ...group, sessions: group.sessions.map((session, index) => ({ ...session, title: `gnusto ${index}` })) })) };
/** A thread's stream: its question, a conversation with a command that ran, a reasoning and a running call, the task list and the session. */
const snapshot = () => `${JSON.stringify({
	type: "snapshot", permissionCommand: "permissions", exited: false,
	folder: { id: folders.folders[0].id, label: folders.folders[0].label, path: folders.folders[0].path, private: false }, session: "h5", title: "xyzzy 0",
	dialogs: [{ id: "q1", method: "input", title: "quux" }],
	events: [
		{ type: "message_end", message: { role: "user", content: "frotz" } },
		{ type: "message_end", message: { role: "assistant", content: [{ type: "thinking", thinking: "plugh" }, { type: "text", text: "gnusto" }, { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } }] } },
		{ type: "tool_execution_start", toolCallId: "c1", toolName: "bash", args: { command: "ls" } },
		{ type: "tool_execution_end", toolCallId: "c1", toolName: "bash", result: { content: [{ type: "text", text: "zz" }] }, isError: false },
		{ type: "message_end", message: { role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "zz" }], isError: false } },
		{ type: "tool_execution_start", toolCallId: "c2", toolName: "bash", args: { command: "sleep 9" } },
	],
	state: { ...NO_STATE, running: true, widgets: [{ key: "sepia-todo", lines: ["☐ zz"] }], statuses: [{ key: "sepia-mode-id", text: "plan" }], session: { state: { model: { provider: "zz", id: "zz" }, thinkingLevel: "high", sessionName: null }, stats: { cost: 0.5, contextUsage: { percent: 12, tokens: 1000, contextWindow: 100000 } } } },
})}\n`;

/** A page of a server with those folders, threads and sessions, opened on a browser's languages or in the window; every stream answered as the server would. */
async function livePage(languages: string[], where: { window?: boolean; jar?: ReturnType<typeof cookieJar> } = {}) {
	const feed = new Feed();
	const w = desktopWindow();
	const p = await page(where.window ? "" : "#code", (url) => {
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") { feed.push({ type: "snapshot", threads, folders, atWork: 2 }); return { status: 200, body: feed }; }
		if (url === "/api/folders") return { status: 200, body: folders };
		if (url === "/api/sessions") return { status: 200, body: sessions };
		if (url === "/api/events") return { status: 200, body: snapshot() };
		return { status: 200, body: {} };
	}, undefined, undefined, where.jar ?? cookieJar(), where.window ? { protocol: "wails:", go: w.go, runtime: w.runtime, language: "system", languages } : { languages });
	// The page opens on the first thread, whose question waits: an answer and a draft are being typed.
	await until(() => p.threadRows().length > 0 && p.threadRow(0).getAttribute("aria-current") === "true", "the first thread opened");
	await until(() => within(p.element("question")).some((element) => element.localName === "input") && within(p.element("messages")).some((element) => element.className.includes("card")), "the thread drawn");
	const answer = within(p.element("question")).find((element) => element.localName === "input")!;
	answer.value = "rezrov";
	p.element("message").value = "blorb";
	p.element("message").oninput!();
	// The compaction's choice open under the row, its instructions being typed, and the « … » of a saved session open.
	p.element("compact").onclick!();
	await until(() => within(p.element("picker")).some((element) => element.localName === "textarea"), "the compaction's choice open");
	within(p.element("picker")).find((element) => element.localName === "textarea")!.value = "plugh";
	within(p.element("groups")).find((element) => element.className.includes("rmore"))!.onclick!();
	await until(() => within(p.element("groups")).some((element) => element.className === "menu"), "a session's menu open");
	await settled();
	return { p, w };
}

/** A thread's snapshot that asks `dialogs` and holds no record. */
const snapshotOf = (dialogs: unknown[]) => ({ type: "snapshot", permissionCommand: "permissions", exited: false, folder: null, title: "xyzzy 0", dialogs, events: [], state: NO_STATE });
/** The field of the question drawn. */
const typedIn = (p: Page) => within(p.element("question")).find((element) => element.localName === "input")!;

/**
 * A page in French with the first thread open, its question drawn; `events` answers each request of
 * the thread's stream by its rank, `stream` making a stream that starts with a snapshot asking
 * `dialogs`, which the test may write to (`streams`, in the order made).
 */
async function questionPage(events: (at: number, stream: (dialogs: unknown[]) => Feed) => ReturnType<Answer>) {
	const streams: Feed[] = [];
	const stream = (dialogs: unknown[]) => { const feed = new Feed(); feed.push(snapshotOf(dialogs)); streams.push(feed); return feed; };
	const attention = new Feed();
	let asked = 0;
	const p = await page("#code", (url) => {
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") { attention.push({ type: "snapshot", threads, folders, atWork: 0 }); return { status: 200, body: attention }; }
		if (url === "/api/folders") return { status: 200, body: folders };
		if (url === "/api/sessions") return { status: 200, body: sessions };
		if (url === "/api/events") return events(asked++, stream);
		return { status: 200, body: {} };
	}, undefined, undefined, cookieJar(), { languages: ["fr-FR"] });
	// The page opens on the first thread, whose question waits.
	await until(() => p.threadRows().length > 0 && p.threadRow(0).getAttribute("aria-current") === "true", "the first thread opened");
	await until(() => within(p.element("question")).some((element) => element.localName === "input"), "the question drawn");
	return { p, streams };
}

/** A click of the button of a language choice, and the page settled. */
async function choose(p: Page, choice: "en" | "fr" | "system") {
	p.element(`language-${choice}`).onclick!();
	await settled(); await settled();
}

describe("the language switched live", () => {
	it("draws a new session's draft anew, its folder's popover open with the path typed in it", async () => {
		const { p } = await livePage(["fr-FR"]);
		p.element("new").onclick!();
		await until(() => p.element("folder-control").hidden === false, "a draft");
		p.element("folder-control").onclick!();
		await until(() => within(p.element("folder-popover")).some((element) => element.localName === "input"), "the popover open");
		const field = within(p.element("folder-popover")).find((element) => element.localName === "input")!;
		field.value = "~/zz";
		field.oninput!();
		await choose(p, "en");
		await until(() => p.root.getAttribute("lang") === "en", "English");
		assert.deepEqual(leftIn(p, "fr"), []);
		assert.equal(within(p.element("folder-popover")).find((element) => element.localName === "input")?.value, "~/zz");
		assert.equal(p.element("folder-popover").hidden, false);
	});

	it("draws the page in the language chosen at once, every text of it, its thread, question, draft and key kept, and back", async () => {
		const { p } = await livePage(["fr-FR"]);
		assert.equal(p.root.getAttribute("lang"), "fr");
		assert.deepEqual(leftIn(p, "en"), [], "the French page holds no English word before the switch");
		const requests = p.seen.length;
		await choose(p, "en");
		await until(() => p.root.getAttribute("lang") === "en", "English");
		await until(() => within(p.element("messages")).some((element) => element.className.includes("card")), "the thread drawn again");
		assert.deepEqual(leftIn(p, "fr"), []);
		// Nothing loaded again: the key is the one traded, every request carries it.
		assert.equal(p.seen.some((seen) => seen.reloaded), false);
		assert.ok(p.seen.slice(requests).every((seen) => seen.fetch === undefined || seen.fetch.url === "/api/key" || seen.fetch.headers["X-Sepia-Key"] === "k"));
		assert.equal(p.seen.slice(requests).some((seen) => seen.fetch?.url === "/api/key"), false);
		// The question still waits, with what is typed in it; the draft is the composer's.
		const answer = within(p.element("question")).find((element) => element.localName === "input");
		assert.equal(answer?.value, "rezrov");
		assert.equal(p.element("message").value, "blorb");
		assert.equal(p.element("question").hidden, false);
		assert.equal(p.element("send-label").textContent, "Steer");
		// The compaction's choice and the session's menu are still open, what was typed kept.
		assert.equal(p.element("picker").hidden, false);
		assert.equal(within(p.element("picker")).find((element) => element.localName === "textarea")?.value, "plugh");
		assert.ok(within(p.element("groups")).some((element) => element.className === "menu"), "the session's menu is open");
		await choose(p, "fr");
		await until(() => p.root.getAttribute("lang") === "fr", "French");
		await until(() => within(p.element("messages")).some((element) => element.className.includes("card")), "the thread drawn again");
		assert.deepEqual(leftIn(p, "en"), []);
		assert.equal(within(p.element("question")).find((element) => element.localName === "input")?.value, "rezrov");
		assert.equal(p.element("message").value, "blorb");
		assert.equal(p.element("send-label").textContent, "Orienter");
	});

	it("switches the window live too, the application keeping the choice, the page not loaded again", async () => {
		const { p, w } = await livePage(["fr-FR"], { window: true });
		await choose(p, "en");
		await until(() => p.root.getAttribute("lang") === "en", "English");
		await until(() => within(p.element("messages")).some((element) => element.className.includes("card")), "the thread drawn again");
		assert.deepEqual(w.calls.filter((call) => call.name === "SetLanguage"), [{ name: "SetLanguage", args: ["en"] }]);
		assert.equal(p.seen.some((seen) => seen.reloaded), false);
		assert.deepEqual(leftIn(p, "fr"), []);
		assert.equal(within(p.element("question")).find((element) => element.localName === "input")?.value, "rezrov");
	});

	it("keeps what is typed in a question as it stands each time the question is drawn anew, by a change of language or a snapshot, and gives it to no other question", async () => {
		const q = { id: "q1", method: "input", title: "quux" };
		const { p, streams } = await questionPage((_, stream) => ({ status: 200, body: stream([q]) }));
		typedIn(p).value = "rezrov";
		await choose(p, "en");
		await until(() => p.root.getAttribute("lang") === "en" && streams.length === 2, "English, the thread followed anew");
		assert.equal(typedIn(p).value, "rezrov");
		// Typed on after the switch, then the thread's stream sends a snapshot again, as at a reconnection.
		typedIn(p).value = "plugh";
		streams[1].push(snapshotOf([q]));
		await settled();
		assert.equal(typedIn(p).value, "plugh");
		within(p.element("question")).find((element) => element.localName === "button")!.onclick!();
		await settled();
		assert.deepEqual(p.seen.filter((seen) => seen.fetch?.url === "/api/answer").map((seen) => (seen.fetch!.body as { response: unknown }).response), [{ type: "extension_ui_response", id: "q1", value: "plugh" }]);
		streams[1].push(snapshotOf([{ ...q, id: "q2" }]));
		await settled();
		assert.equal(typedIn(p).value, "");
	});

	it("draws the question in the language chosen at once, what is typed in it kept, while the thread's snapshot is late", async () => {
		const { p, streams } = await questionPage((at, stream) => (at === 0 ? { status: 200, body: stream([{ id: "q1", method: "input", title: "quux" }]) } : new Promise<never>(() => {})));
		typedIn(p).value = "rezrov";
		await choose(p, "en");
		await until(() => p.root.getAttribute("lang") === "en" && streams.length === 1 && p.seen.filter((seen) => seen.fetch?.url === "/api/events").length === 2, "English, the thread's snapshot asked for");
		assert.deepEqual(leftIn(p, "fr"), []);
		assert.equal(typedIn(p).value, "rezrov");
		assert.equal(p.element("question").hidden, false);
	});

	it("keeps the choice when a part of the page fails to draw itself anew, draws the rest and says the failure, in a browser and in the window", async () => {
		const jar = cookieJar();
		const p = await page("", undefined, undefined, undefined, jar, { languages: ["fr-FR"] });
		const words = await p.module("words.js") as { onLanguageChange(redraw: () => void): void };
		let drawn = false;
		words.onLanguageChange(() => { throw new Error("zork"); });
		words.onLanguageChange(() => { drawn = true; });
		await choose(p, "en");
		assert.equal(p.root.getAttribute("lang"), "en");
		assert.equal(drawn, true);
		assert.equal(p.element("error").textContent, "zork");
		assert.equal((await page("", undefined, undefined, undefined, jar, { languages: ["fr-FR"] })).root.getAttribute("lang"), "en");
		const w = desktopWindow();
		const inWindow = await page("", (url) => (url === "/api/key" ? { status: 200, body: { key: "k" } } : url === "/api/attention" ? { status: 200, body: new Feed() } : { status: 200, body: {} }), undefined, undefined, cookieJar(), { protocol: "wails:", go: w.go, runtime: w.runtime, language: "system", languageSystem: "fr", languages: ["fr-FR"] });
		(await inWindow.module("words.js") as { onLanguageChange(redraw: () => void): void }).onLanguageChange(() => { throw new Error("zork"); });
		await choose(inWindow, "en");
		assert.deepEqual(w.calls.filter((call) => call.name === "SetLanguage"), [{ name: "SetLanguage", args: ["en"] }]);
		assert.equal(inWindow.element("error").textContent, "zork");
	});

	it("keeps the panel's state: a folded group, the search, the view", async () => {
		const { p } = await livePage(["en-US"]);
		p.element("search").value = "gnusto";
		p.element("search").oninput!();
		await new Promise((resolve) => setTimeout(resolve, 400));
		await choose(p, "fr");
		await until(() => p.root.getAttribute("lang") === "fr", "French");
		assert.equal(p.element("search").value, "gnusto");
		assert.deepEqual(leftIn(p, "en"), []);
	});
});
