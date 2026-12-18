/**
 * The composer's sending (gui/page/composer.js, lot u2a-send): each draft an object with a revision
 * of its text, each send bound to its draft and that revision, what a send came to said by how far
 * the server says it went, the drafts the user could not otherwise find kept apart on the strip
 * « Envois en suspens », several first sends at once, and the page's own bounds of time. Every probe
 * of the four bounded rounds of review on the composer (`.scratch/rva-u2a/`) is a case here.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EN } from "../gui/page/en.js";
import { FR } from "../gui/page/fr.js";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { desktopWindow, type ElementDouble, Feed, NO_STATE, page } from "./fixtures/gui-page.ts";

const settled = () => new Promise((resolve) => setTimeout(resolve, 25));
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
/** The commands the page sent, but the name of each send. */
const commands = (p: Page) => bodies(p, "/api/command").map(({ send: _send, ...command }: Record<string, unknown>) => command);
/** The messages of the prompts the page sent. */
const messages = (p: Page) => commands(p).map((command) => (command.command as { message: string }).message);
/** A request the test lets go when it says so. */
function held(value: Answer) {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => { release = resolve; });
	return { answer: gate.then(() => value), release };
}
const made = (id: string) => ({ status: 200, body: { ...contract.answers.made, id } });

type Options = { threads?: unknown[]; window?: boolean; answer?: (url: string, body: Record<string, unknown>) => Answer | Promise<Answer> | undefined; bring?: (kind: unknown) => unknown };
/**
 * A page of a server that keeps the contract's folders and the threads given, its attention stream
 * the test's own (`feed`), in a browser or in the window; the page opens on a new session's draft
 * when no thread waits.
 */
async function sending({ threads = [], window = false, answer = () => undefined, bring }: Options = {}) {
	const feed = new Feed();
	let attentions = 0;
	const app = desktopWindow(bring === undefined ? {} : { Brought: bring });
	const p = await page(window ? "" : "#code", (url, body) => {
		const given = answer(url, body as Record<string, unknown>);
		if (given !== undefined) return given;
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		// The test's stream once; a stream the page opens again after it is cut says nothing.
		if (url === "/api/attention") return { status: 200, body: attentions++ === 0 ? feed : new Feed() };
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/events") return { status: 200, body: EMPTY_THREAD };
		if (url === "/api/new") return made("t7");
		return { status: 200, body: { delivery: "answered" } };
	}, undefined, { permission: "default" }, undefined, window ? { protocol: "wails:", go: app.go, runtime: app.runtime, languages: ["fr-FR"] } : { languages: ["fr-FR"] });
	feed.push({ type: "snapshot", threads, folders: contract.folders });
	await until(() => !p.element("folder-control").hidden || threads.length > 0);
	const composer = (await p.module("composer.js")) as { SEND_TIMES?: Record<string, number>; OPEN_SENDS?: number };
	return { p, feed, app, composer };
}
const write = (p: Page, value: string) => { p.element("message").value = value; p.element("message").oninput!(); };
const enter = (p: Page) => {
	const event = { key: "Enter", code: "Enter", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, target: p.element("message"), preventDefault() {}, stopPropagation() {} };
	p.window("keydown", event);
	p.element("message").onkeydown!(event);
};
const paste = (p: Page, files: unknown[]) => p.element("composer").onpaste!({ clipboardData: { files }, preventDefault() {} });
const png = (name = "vue.png", fields: Record<string, unknown> = {}) => ({ name, type: "image/png", size: 1000, width: 30, height: 20, ...fields });
const canvases = (root: ElementDouble) => tagged(root, "canvas").length;
/** The rows of the strip « Envois en suspens ». */
const rows = (p: Page) => (p.element("aside") === undefined ? [] : tagged(p.element("aside"), "li"));
/** A button of a row of the strip, by its words. */
const action = (row: ElementDouble, words: string) => tagged(row, "button").find((button) => text(button) === words);
const newSession = async (p: Page) => { p.element("new").onclick!(); await until(() => !p.element("folder-control").hidden); };

describe("the composer's sending", () => {
	it("keeps both drafts when a newly listed thread is edited before its creation response, including their images and sends in either order", async () => {
		for (const originalFirst of [true, false]) {
			const creating = held(made("t7"));
			const original = held({ status: 200, body: { delivery: "answered" } });
			const later = held({ status: 200, body: { delivery: "answered" } });
			const { p, feed } = await sending({ answer: (url, body) => url === "/api/new" ? creating.answer : url === "/api/command" ? ((body.command as { message: string }).message === "initial prompt" ? original.answer : later.answer) : undefined });
			write(p, "initial prompt"); enter(p);
			await until(() => bodies(p, "/api/new").length === 1);
			write(p, "original draft edited meanwhile");
			paste(p, [png("original.png")]);
			await until(() => canvases(p.element("images")) === 1);
			feed.push({ type: "thread", thread: entry("t7", "Fil 7") });
			await settled();
			const threads = await p.module("threads.js") as { openThread(id: string): boolean };
			assert.equal(threads.openThread("t7"), true);
			await until(() => !p.element("message").disabled);
			write(p, "newer draft"); paste(p, [png("later.png")]);
			await until(() => canvases(p.element("images")) === 1);
			enter(p);
			await until(() => commands(p).length === 1);
			write(p, "newer draft edited meanwhile");
			creating.release();
			await until(() => commands(p).length === 2);
			assert.equal(p.element("message").value, "newer draft edited meanwhile");
			await newSession(p);
			assert.equal(threads.openThread("t7"), true);
			await until(() => !p.element("message").disabled);
			assert.equal(p.element("message").value, "newer draft edited meanwhile");
			assert.equal(canvases(p.element("images")), 1);
			const other = () => rows(p).find((row) => text(row).includes("original draft edited meanwhile"))!;
			assert.ok(other() !== undefined);
			action(other(), "Ouvrir")!.onclick!();
			await until(() => p.element("message").value === "original draft edited meanwhile");
			assert.equal(canvases(p.element("images")), 1);
			(originalFirst ? original : later).release(); await settled();
			(originalFirst ? later : original).release(); await settled();
			assert.equal(p.element("message").value, "original draft edited meanwhile");
			assert.equal(canvases(p.element("images")), 1, "an image added after the initial send stays");
			const newer = rows(p).find((row) => text(row).includes("newer draft edited meanwhile"))!;
			assert.ok(newer !== undefined);
			action(newer, "Ouvrir")!.onclick!();
			await until(() => p.element("message").value === "newer draft edited meanwhile");
			assert.equal(canvases(p.element("images")), 0, "the image of the later accepted send leaves only its own draft");
			assert.deepEqual(messages(p), ["newer draft", "initial prompt"]);
		}
	});

	it("keeps alternate drafts of one thread when it goes, without offering to send them elsewhere", async () => {
		for (const onScreen of [true, false]) {
			const creating = held(made("t7"));
			const command = held({ status: 200, body: { delivery: "answered" } });
			const { p, feed } = await sending({ answer: (url) => url === "/api/new" ? creating.answer : url === "/api/command" ? command.answer : undefined });
			write(p, "initial prompt"); enter(p);
			await until(() => bodies(p, "/api/new").length === 1);
			write(p, "original remainder");
			feed.push({ type: "thread", thread: entry("t7", "Fil 7") }); await settled();
			const threads = await p.module("threads.js") as { openThread(id: string): boolean };
			threads.openThread("t7"); await until(() => !p.element("message").disabled);
			write(p, "later remainder");
			creating.release(); await until(() => commands(p).length === 1); await settled();
			if (!onScreen) await newSession(p);
			feed.push({ type: "gone", id: "t7" }); await settled();
			command.release(); await settled();
			if (onScreen) {
				assert.equal(p.element("message").value, "later remainder");
				await newSession(p);
			}
			assert.equal(rows(p).length, 2);
			assert.match(text(p.element("aside")), /original remainder/);
			assert.match(text(p.element("aside")), /later remainder/);
			for (const row of rows(p)) {
				assert.equal(action(row, "Ouvrir") === undefined, true);
				assert.equal(action(row, "Reprendre") === undefined, true);
			}
		}
	});

	it("keeps an uncertain alternate send's identity when opened again and removes only the alternate draft explicitly discarded", async () => {
		const creating = held(made("t7"));
		let attempts = 0;
		const { p, feed } = await sending({ answer: (url) => url === "/api/new" ? creating.answer : url === "/api/command" ? (++attempts === 1 ? { status: 504, body: { error: "pi.silent", params: {}, delivery: "unknown" } } : { status: 200, body: { delivery: "answered" } }) : undefined });
		write(p, "uncertain initial"); enter(p);
		await until(() => bodies(p, "/api/new").length === 1);
		feed.push({ type: "thread", thread: entry("t7", "Fil 7") }); await settled();
		const threads = await p.module("threads.js") as { openThread(id: string): boolean };
		threads.openThread("t7"); await until(() => !p.element("message").disabled);
		write(p, "keep this other draft");
		creating.release(); await until(() => rows(p).some((row) => text(row).includes("peut-être parti")));
		action(rows(p)[0], "Ouvrir")!.onclick!(); await until(() => p.element("message").value === "uncertain initial");
		enter(p); await until(() => commands(p).length === 2); await settled();
		assert.equal(bodies(p, "/api/command")[0].send, bodies(p, "/api/command")[1].send);
		assert.equal(p.element("message").value, "");
		assert.equal(rows(p).length, 1);
		assert.match(text(rows(p)[0]), /keep this other draft/);
		action(rows(p)[0], "Retirer")!.onclick!();
			await until(() => rows(p).length === 0);
		await newSession(p); threads.openThread("t7"); await until(() => !p.element("message").disabled);
		assert.equal(p.element("message").value, "");
	});

	it("keeps an earlier notification waiting for every image gesture at its order, including a failed native bridge", async () => {
		let one!: () => void, two!: () => void;
		const first = new Promise<void>((resolve) => { one = resolve; });
		const second = new Promise<void>((resolve) => { two = resolve; });
		const { p, app, feed } = await sending({ window: true, bring: async () => { await second; throw new Error("bridge unavailable"); } });
		app.emit("sepia:fil", "n");
		paste(p, [png("bad.png", { decoded: first, unreadable: true })]);
		paste(p, []);
		feed.push({ type: "thread", thread: entry("n", "Fil 3") }); await settled();
		one(); await settled(); await settled();
		assert.deepEqual(bodies(p, "/api/events"), [], "the second earlier gesture is still pending");
		two(); await until(() => bodies(p, "/api/events").length === 1);
		assert.deepEqual(bodies(p, "/api/events"), [{ thread: "n", language: "fr" }]);
	});

	it("applies later explicit choices during older image gestures and their completion never overtakes a later pending choice", async () => {
		for (const window of [false, true]) {
			let release!: () => void;
			const decoded = new Promise<void>((resolve) => { release = resolve; });
			const image = Buffer.from("\x89PNG\r\n\x1a\nthe rest", "latin1").toString("base64");
			const { p, feed } = await sending({ window, threads: [entry("a", "Fil 1"), entry("b", "Fil 2")], bring: async () => { await decoded; return { images: [{ mimeType: "image/png", data: image }], ignored: 0 }; } });
			const threads = await p.module("threads.js") as { openThread(id: string): boolean; selectedThread(): string; notificationClicked(id: string): void };
			threads.openThread("a"); await until(() => !p.element("message").disabled);
			paste(p, window ? [] : [png("slow.png", { decoded })]);
			threads.openThread("b"); await settled();
			assert.equal(threads.selectedThread(), "b");
			threads.notificationClicked("later");
			release(); await settled(); await settled();
			feed.push({ type: "thread", thread: entry("later", "Fil 3") });
			await until(() => threads.selectedThread() === "later");
			threads.openThread("a"); await until(() => !p.element("message").disabled);
			assert.equal(canvases(p.element("images")), 1);
		}
	});

	// b4 H1, F8: a failed /api/new while a newer draft holds text.
	it("keeps a first send that made no thread apart when another draft took its place, never over newer text; « Reprendre » sets that one aside in turn, nothing cleared", async () => {
		const refusal = held({ status: 500, body: { error: "server.error", params: {}, delivery: "refused" } });
		let starts = 0;
		const { p } = await sending({ answer: (url) => (url === "/api/new" ? (++starts === 1 ? refusal.answer : made(`t${6 + starts}`)) : undefined) });
		write(p, "premier brouillon");
		enter(p);
		await until(() => bodies(p, "/api/new").length === 1);
		await newSession(p);
		write(p, "brouillon suivant");
		refusal.release();
		await settled(); await settled();
		// Nothing written over the newer draft, and the first is on the strip, said not sent.
		assert.equal(p.element("message").value, "brouillon suivant");
		assert.equal(rows(p).length, 1);
		assert.match(text(rows(p)[0]), /premier brouillon/);
		assert.match(text(rows(p)[0]), /pas envoyé/);
		// « Reprendre » gives it back, and sets the newer one aside: both kept.
		action(rows(p)[0], "Reprendre")!.onclick!();
		await until(() => p.element("message").value === "premier brouillon");
		assert.equal(rows(p).length, 1);
		assert.match(text(rows(p)[0]), /brouillon suivant/);
		assert.match(text(rows(p)[0]), /mis de côté/);
		enter(p);
		await until(() => commands(p).length === 1);
		assert.deepEqual(messages(p), ["premier brouillon"]);
		await settled();
		action(rows(p)[0], "Reprendre")!.onclick!();
		await until(() => p.element("message").value === "brouillon suivant");
		enter(p);
		await until(() => commands(p).length === 2);
		assert.deepEqual(messages(p), ["premier brouillon", "brouillon suivant"]);
		await until(() => rows(p).length === 0);
	});

	// b4 H2, F3: the text is taken out by its revision, the images by identity.
	it("takes the text sent out of its draft only when it was not edited since, whatever it says, and the images sent by identity", async () => {
		const command = held({ status: 200, body: { delivery: "answered" } });
		const { p } = await sending({ answer: (url) => (url === "/api/command" ? command.answer : undefined) });
		write(p, "répète ce message");
		enter(p);
		await until(() => commands(p).length === 1);
		// Edited, then written back as it was: an edit all the same.
		write(p, "une autre suite");
		write(p, "répète ce message");
		command.release();
		await settled(); await settled();
		assert.equal(p.element("message").value, "répète ce message");
		assert.equal(text(p.element("send-state")), FR["composer.changedMeanwhile"]);
		// An image taken out while a send goes is no edit of its text: the text sent goes once pi took it.
		const second = held({ status: 200, body: { delivery: "answered" } });
		const { p: q } = await sending({ threads: [entry("t", "Fil 1")], answer: (url) => (url === "/api/command" ? second.answer : undefined) });
		q.threadRow(0).onclick!();
		await until(() => !q.element("message").disabled);
		write(q, "analyse ceci");
		paste(q, [png()]);
		await until(() => canvases(q.element("images")) === 1);
		enter(q);
		await until(() => commands(q).length === 1);
		paste(q, [png("autre.png")]);
		await until(() => canvases(q.element("images")) === 2);
		tagged(q.element("images"), "button")[0].onclick!();
		await until(() => canvases(q.element("images")) === 1);
		second.release();
		await until(() => q.element("message").value === "");
		// The image added during the send stays: it was not sent.
		assert.equal(canvases(q.element("images")), 1);
		enter(q);
		await settled();
		assert.equal(commands(q).length, 1);
	});

	// b4 H3, F10: one send at a time a draft, not a page.
	it("sends a newer draft at once while an older draft's thread is being made, the older one on the strip as soon as it left the screen, the answers in either order", async () => {
		for (const order of [["t7", "t8"], ["t8", "t7"]]) {
			const making = new Map<string, ReturnType<typeof held>>([["t7", held(made("t7"))], ["t8", held(made("t8"))]]);
			let starts = 0;
			const { p } = await sending({ answer: (url) => { if (url !== "/api/new") return undefined; const id = `t${7 + starts++}`; return making.get(id)?.answer ?? made(id); } });
			write(p, "ancien message");
			enter(p);
			await until(() => bodies(p, "/api/new").length === 1);
			await newSession(p);
			write(p, "nouveau message");
			enter(p);
			await settled();
			assert.deepEqual([bodies(p, "/api/new").length, text(p.element("error"))], [2, ""], "the newer draft is sent at once");
			assert.equal(rows(p).length, 1, "the older draft, its thread being made, is on the strip");
			assert.equal(action(rows(p)[0], "Retirer") === undefined, true, "a send under way cannot be taken off");
			assert.equal(action(rows(p)[0], "Reprendre") === undefined, true, "nor taken back");
			for (const id of order) making.get(id)!.release();
			await until(() => commands(p).length === 2);
			const sent = commands(p).map((command) => [command.thread, (command.command as { message: string }).message]).sort();
			assert.deepEqual(sent, [["t7", "ancien message"], ["t8", "nouveau message"]], order.join());
			// The later choice is the one on screen: the newer draft's thread.
			await until(() => bodies(p, "/api/events").at(-1)?.thread === "t8");
			await until(() => rows(p).length === 0);
			// A thread made, the new session's draft is a new one: what is written there makes a thread of its own.
			await newSession(p);
			assert.equal(p.element("message").value, "");
			write(p, "troisième");
			enter(p);
			await until(() => bodies(p, "/api/new").length === 3);
		}
	});

	it("leaves the thread the user chose on screen when a draft's thread is made after it, the composer its; and a new draft on screen after a click", async () => {
		const making = held(made("t7"));
		const { p } = await sending({ threads: [entry("a", "Fil 1")], answer: (url) => (url === "/api/new" ? making.answer : undefined) });
		await until(() => !p.element("folder-control").hidden);
		write(p, "pour une nouvelle session");
		enter(p);
		await until(() => bodies(p, "/api/new").length === 1);
		p.threadRow(0).onclick!();
		await until(() => bodies(p, "/api/events").length === 1 && !p.element("message").disabled);
		write(p, "pour Fil 1");
		making.release();
		await until(() => commands(p).length === 1);
		await settled();
		assert.equal(p.element("message").value, "pour Fil 1");
		enter(p);
		await until(() => commands(p).length === 2);
		assert.deepEqual(commands(p).map((command) => command.thread), ["t7", "a"]);
		// A notification clicked meanwhile, its thread not listed: the draft's thread is listed, and the draft on
		// screen is a new one, whose text makes a thread of its own and never goes to the one listed.
		const later = held(made("t7"));
		let starts = 0;
		const { p: q, app } = await sending({ window: true, answer: (url) => (url === "/api/new" ? (starts++ === 0 ? later.answer : made("t8")) : undefined) });
		write(q, "première");
		enter(q);
		await until(() => bodies(q, "/api/new").length === 1);
		app.emit("sepia:fil", "n");
		later.release();
		await until(() => commands(q).length === 1);
		await settled();
		assert.deepEqual([q.element("message").value, q.element("folder-control").hidden], ["", false]);
		write(q, "une autre session");
		enter(q);
		await until(() => bodies(q, "/api/new").length === 2);
		await until(() => commands(q).length === 2);
		assert.deepEqual(commands(q).map((command) => command.thread), ["t7", "t8"]);
	});

	// b4 M, b3 M, F13: a file the composer refuses is no writing.
	it("leaves a notification clicked before its thread is listed waiting through an image refused at once or once read, and drops it for one that joins", async () => {
		for (const [dropped, stays] of [[png("trop.png", { size: 50 * 1024 * 1024 + 1 }), true], [png("illisible.png", { unreadable: true }), true], [{ name: "note.txt", type: "text/plain", size: 2 }, true], [png(), false]] as const) {
			const { p, app, feed } = await sending({ window: true });
			app.emit("sepia:fil", "n");
			p.element("composer").ondrop!({ dataTransfer: { types: ["Files"], files: [dropped] }, preventDefault() {}, stopPropagation() {} });
			await settled();
			feed.push({ type: "thread", thread: entry("n", "Fil 3") });
			await settled(); await settled();
			assert.deepEqual(bodies(p, "/api/events"), stays ? [{ thread: "n", language: "fr" }] : [], dropped.name);
		}
	});

	it("keeps a notification clicked waiting while the images of a gesture are read, then selects its thread if none joined, and drops it if one did", async () => {
		for (const unreadable of [true, false]) {
			let decode!: () => void;
			const decoded = new Promise<void>((resolve) => { decode = resolve; });
			const { p, app, feed } = await sending({ window: true });
			app.emit("sepia:fil", "n");
			p.element("composer").ondrop!({ dataTransfer: { types: ["Files"], files: [png("lent.png", { decoded, ...(unreadable ? { unreadable: true } : {}) })] }, preventDefault() {}, stopPropagation() {} });
			await settled();
			// Listed while the image is read: the click waits.
			feed.push({ type: "thread", thread: entry("n", "Fil 3") });
			await settled();
			assert.deepEqual(bodies(p, "/api/events"), [], "listed while the image is read");
			decode();
			await settled(); await settled();
			assert.deepEqual(bodies(p, "/api/events"), unreadable ? [{ thread: "n", language: "fr" }] : [], unreadable ? "no image joined" : "an image joined");
		}
		// A saved session the server opens while the images of a later gesture are read does not take the screen.
		const opening = held({ status: 200, body: { ...contract.answers.made, id: "opened" } });
		let decode!: () => void;
		const decoded = new Promise<void>((resolve) => { decode = resolve; });
		const { p } = await sending({ answer: (url) => (url === "/api/open" ? opening.answer : undefined) });
		const saved = () => tagged(p.element("groups"), "button").find((button) => button.className.includes("saved"));
		await until(() => saved() !== undefined);
		saved()!.onclick!();
		await until(() => bodies(p, "/api/open").length === 1);
		paste(p, [png("lent.png", { decoded })]);
		opening.release();
		await settled(); await settled();
		assert.deepEqual(bodies(p, "/api/events"), []);
		decode();
		await until(() => canvases(p.element("images")) === 1);
	});

	// b3 H2: an accepted prompt to a thread gone is not left to be sent again.
	it("empties what a thread gone left in the composer of the text pi took, and keeps it, said, when pi did not take it", async () => {
		for (const [answer, kept, says] of [[{ status: 200, body: { delivery: "answered" } }, "", "threads.goneElsewhere"], [{ status: 409, body: { error: "thread.unchecked", params: {}, delivery: "refused" } }, "déjà parti", "threads.goneKept"], [{ status: 504, body: { error: "pi.late", params: {}, delivery: "unknown" } }, "déjà parti", "threads.goneSending"]] as const) {
			const command = held(answer);
			const { p, feed } = await sending({ threads: [entry("w", "Fil 1")], answer: (url) => (url === "/api/command" ? command.answer : undefined) });
			p.threadRow(0).onclick!();
			await until(() => !p.element("message").disabled);
			write(p, "déjà parti");
			enter(p);
			await until(() => commands(p).length === 1);
			feed.push({ type: "gone", id: "w" });
			await settled();
			assert.equal(text(p.element("connection")), FR["threads.goneSending"]);
			command.release();
			await settled(); await settled();
			assert.deepEqual([p.element("message").value, text(p.element("connection"))], [kept, FR[says]], says);
			// Nothing sends it again: a new session's draft is empty, and Enter there sends nothing.
			await newSession(p);
			assert.equal(p.element("message").value, "");
			enter(p);
			await settled();
			assert.equal(commands(p).length, 1);
		}
	});

	it("keeps the composer draft on an answered memory cancellation", async () => {
		const { p } = await sending({ threads: [entry("t", "Fil")], answer: url =>
			url === "/api/command" ? { status: 409, body: { delivery: "answered", error: "memory.notSent", params: {} } } : undefined });
		p.threadRow(0).onclick!();
		await until(() => !p.element("message").disabled);
		write(p, "@memory Décision ?");
		enter(p);
		await until(() => text(p.element("send-state")).startsWith("Pas envoyé"));
		assert.equal(p.element("message").value, "@memory Décision ?");
		assert.equal(commands(p).length, 1);
	});

	// F1: what a send came to is how far the server says it went, never its status.
	it("says a send refused before pi read it, or by pi, not sent; one written with no answer maybe sent, sent again under its own name, and an edited one under a new name", async () => {
		const answers: Answer[] = [
			{ status: 400, body: { error: "pi.refused", params: { detail: "busy" }, delivery: "answered" } },
			{ status: 503, body: { error: "server.stopping", params: {}, delivery: "refused" } },
			{ status: 504, body: { error: "pi.late", params: {}, delivery: "unknown" } },
			{ status: 409, body: { error: "thread.unchecked", params: {} } },
			{ status: 200, body: { delivery: "answered" } },
			{ status: 200, body: { delivery: "answered" } },
		];
		const { p } = await sending({ threads: [entry("t", "Fil 1")], answer: (url) => (url === "/api/command" ? answers.shift() : undefined) });
		p.threadRow(0).onclick!();
		await until(() => !p.element("message").disabled);
		write(p, "bonjour");
		const sendOnce = async (count: number) => { enter(p); await until(() => bodies(p, "/api/command").length === count); await settled(); };
		await sendOnce(1);
		assert.match(text(p.element("send-state")), /^Pas envoyé/);
		await sendOnce(2);
		assert.match(text(p.element("send-state")), /^Pas envoyé/);
		await sendOnce(3);
		assert.match(text(p.element("send-state")), /^Peut-être parti/);
		// A refusal that says nothing of how far it went (another program's): maybe sent.
		await sendOnce(4);
		assert.match(text(p.element("send-state")), /^Peut-être parti/);
		await sendOnce(5);
		const names = bodies(p, "/api/command").map((body) => body.send as string);
		assert.ok(names.every((name) => /^[A-Za-z0-9_-]{16,64}$/.test(name)), names.join());
		// Refused: written again under a new name. With no answer: under the same.
		assert.notEqual(names[1], names[0]);
		assert.notEqual(names[2], names[1]);
		assert.equal(names[3], names[2]);
		assert.equal(names[4], names[2]);
		assert.equal(p.element("message").value, "");
		// Edited after a send with no answer, the text is another send.
		answers.unshift({ status: 504, body: { error: "pi.late", params: {}, delivery: "unknown" } });
		write(p, "encore");
		await sendOnce(6);
		write(p, "encore, corrigé");
		await sendOnce(7);
		const later = bodies(p, "/api/command").map((body) => body.send as string);
		assert.notEqual(later[6], later[5]);
		// With an image added after a send with no answer, the text is another send too.
		answers.unshift({ status: 504, body: { error: "pi.late", params: {}, delivery: "unknown" } });
		write(p, "avec une image");
		await sendOnce(8);
		paste(p, [png()]);
		await until(() => canvases(p.element("images")) === 1);
		await sendOnce(9);
		const last = bodies(p, "/api/command").map((body) => body.send as string);
		assert.notEqual(last[8], last[7]);
	});

	// F2, F7, F14: the page's own bounds.
	it("says a send that waits past its time, stops waiting past its bound, a step at a time, and waits on while its thread's question waits, never on a stream cut or silent", async () => {
		const making = held(made("t7"));
		const { p, composer } = await sending({ answer: (url) => (url === "/api/new" ? making.answer : url === "/api/command" ? new Promise<Answer>(() => {}) : undefined) });
		Object.assign(composer.SEND_TIMES ?? {}, { late: 60, making: 300, command: 300, again: 40 });
		write(p, "lent");
		enter(p);
		await until(() => text(p.element("send-state")).startsWith("La session se crée depuis"));
		// The thread is made inside its bound: the prompt's own bound runs from there.
		making.release();
		await until(() => commands(p).length === 1);
		await until(() => text(p.element("send-state")).startsWith("Peut-être parti"));
		assert.match(text(p.element("send-state")), /pas de réponse à temps/);
		assert.equal(p.element("message").value, "lent");
		// Sent again: the same name, which the server answers without writing it twice.
		const names = () => bodies(p, "/api/command").map((body) => body.send);
		enter(p);
		await until(() => commands(p).length === 2);
		assert.equal(names()[1], names()[0]);
		// Each step has its bound: a prompt answered past the bound of /api/new, inside its own, is taken.
		const slow = held({ status: 200, body: { delivery: "answered" } });
		const { p: w, composer: f } = await sending({ answer: (url) => (url === "/api/command" ? slow.answer : undefined) });
		Object.assign(f.SEND_TIMES ?? {}, { late: 1000, making: 150, command: 2000, again: 40 });
		write(w, "en deux temps");
		enter(w);
		await until(() => commands(w).length === 1);
		await new Promise((resolve) => setTimeout(resolve, 300));
		slow.release();
		await until(() => w.element("message").value === "");
		assert.equal(text(w.element("send-state")), "");
		// /api/new past its bound: no prompt was sent.
		const { p: q, composer: c } = await sending({ answer: (url) => (url === "/api/new" ? new Promise<Answer>(() => {}) : undefined) });
		Object.assign(c.SEND_TIMES ?? {}, { late: 60, making: 150, command: 300, again: 40 });
		write(q, "jamais créé");
		enter(q);
		await until(() => text(q.element("send-state")).startsWith("Pas envoyé"));
		assert.match(text(q.element("send-state")), /session vide/);
		assert.equal(commands(q).length, 0);
		// A question of the thread waits, as an open stream heard lately says: the bound waits too; once the stream is cut, it runs.
		const { p: r, feed, composer: d } = await sending({ threads: [entry("t", "Fil 1", { input: true })], answer: (url) => (url === "/api/command" ? new Promise<Answer>(() => {}) : undefined) });
		Object.assign(d.SEND_TIMES ?? {}, { late: 60, making: 300, command: 120, again: 40 });
		r.threadRow(0).onclick!();
		await until(() => !r.element("message").disabled);
		write(r, "pendant la question");
		enter(r);
		await new Promise((resolve) => setTimeout(resolve, 400));
		assert.match(text(r.element("send-state")), /^L’envoi attend sa réponse depuis/);
		feed.close();
		await until(() => text(r.element("send-state")).startsWith("Peut-être parti"));
		// An open stream silent past what it is believed for says nothing of the question either.
		const { p: v, composer: e } = await sending({ threads: [entry("t", "Fil 1", { input: true })], answer: (url) => (url === "/api/command" ? new Promise<Answer>(() => {}) : undefined) });
		Object.assign(e.SEND_TIMES ?? {}, { late: 60, making: 300, command: 120, again: 40 });
		Object.assign(((await v.module("threads.js")) as { ATTENTION_TIMES?: Record<string, number> }).ATTENTION_TIMES ?? {}, { believed: 200 });
		v.threadRow(0).onclick!();
		await until(() => !v.element("message").disabled);
		write(v, "question ancienne");
		enter(v);
		await until(() => text(v.element("send-state")).startsWith("Peut-être parti"));
	});

	// F4: a gesture binds its draft at the gesture.
	it("adds the image the window brought to the draft on screen at the gesture, whatever the screen shows once it is read", async () => {
		const image = Buffer.from("\x89PNG\r\n\x1a\nthe rest", "latin1").toString("base64");
		let give!: () => void;
		const given = new Promise<void>((resolve) => { give = resolve; });
		const { p } = await sending({ window: true, threads: [entry("a", "Fil 1"), entry("b", "Fil 2")], bring: async () => { await given; return { images: [{ mimeType: "image/png", data: image }], ignored: 0 }; } });
		p.threadRow(0).onclick!();
		await until(() => !p.element("message").disabled && bodies(p, "/api/events").length === 1);
		paste(p, []);
		p.threadRow(1).onclick!();
		await until(() => bodies(p, "/api/events").length === 2 && !p.element("message").disabled);
		give();
		await settled(); await settled();
		assert.equal(canvases(p.element("images")), 0, "the image went to the draft of Fil 2");
		p.threadRow(0).onclick!();
		await until(() => bodies(p, "/api/events").length === 3 && !p.element("message").disabled);
		await until(() => canvases(p.element("images")) === 1);
	});

	// F5, F6: the strip follows every change of the screen.
	it("keeps a send that did not end well on the strip once its draft leaves the screen, and lets it be taken off only once settled", async () => {
		const { p } = await sending({ threads: [entry("a", "Fil 1"), entry("b", "Fil 2")], answer: (url) => (url === "/api/command" ? { status: 409, body: { error: "thread.unchecked", params: {}, delivery: "refused" } } : undefined) });
		p.threadRow(0).onclick!();
		await until(() => !p.element("message").disabled);
		write(p, "refusé ici");
		enter(p);
		await until(() => text(p.element("send-state")).startsWith("Pas envoyé"));
		assert.equal(rows(p).length, 0, "on screen, the composer says it");
		p.threadRow(1).onclick!();
		await until(() => bodies(p, "/api/events").length === 2);
		assert.equal(rows(p).length, 1);
		assert.match(text(rows(p)[0]), /refusé ici/);
		// « Ouvrir » shows it again, and the strip lets it go while it is on screen.
		action(rows(p)[0], "Ouvrir")!.onclick!();
		await until(() => p.element("message").value === "refusé ici");
		assert.equal(rows(p).length, 0);
		p.threadRow(1).onclick!();
		await until(() => rows(p).length === 1);
		action(rows(p)[0], "Retirer")!.onclick!();
		await until(() => rows(p).length === 0);
		// Taken off the strip, it stays in its thread; a send of it that does not end well puts it back.
		p.threadRow(0).onclick!();
		await until(() => p.element("message").value === "refusé ici");
		enter(p);
		await until(() => bodies(p, "/api/command").length === 2);
		await settled();
		p.threadRow(1).onclick!();
		await until(() => rows(p).length === 1);
		// The new session's draft is found by « Nouvelle session »: it is never on the strip.
		await newSession(p);
		write(p, "brouillon de session");
		p.threadRow(1).onclick!();
		await until(() => bodies(p, "/api/events").length >= 5);
		await settled();
		assert.equal(rows(p).length, 1);
		// A thread's send late while another is on screen is on the strip, said going.
		const late = await sending({ threads: [entry("a", "Fil 1"), entry("b", "Fil 2")], answer: (url) => (url === "/api/command" ? new Promise<Answer>(() => {}) : undefined) });
		Object.assign(late.composer.SEND_TIMES ?? {}, { late: 60 });
		late.p.threadRow(0).onclick!();
		await until(() => !late.p.element("message").disabled);
		write(late.p, "lent à partir");
		enter(late.p);
		late.p.threadRow(1).onclick!();
		await until(() => bodies(late.p, "/api/events").length === 2);
		assert.equal(rows(late.p).length, 0, "not late yet");
		await until(() => rows(late.p).length === 1);
		assert.match(text(rows(late.p)[0]), /part depuis/);
	});

	// F9, F11, F12: a thread gone off screen, ended here, or missing from a snapshot.
	it("keeps the draft of a thread gone off screen apart, its text to copy and its images to see, never sent; so for a thread ended here and one a snapshot no longer lists", async () => {
		const { p, feed } = await sending({ threads: [entry("a", "Fil 1"), entry("b", "Fil 2"), entry("c", "Fil 3")] });
		const draftIn = async (row: number, words: string, events: number) => {
			p.threadRow(row).onclick!();
			await until(() => bodies(p, "/api/events").length === events && !p.element("message").disabled);
			write(p, words);
		};
		await draftIn(0, "écrit dans Fil 1", 1);
		paste(p, [png()]);
		await until(() => canvases(p.element("images")) === 1);
		await draftIn(1, "écrit dans Fil 2", 2);
		await draftIn(2, "écrit dans Fil 3", 3);
		// Fil 1 gone by its record, Fil 2 by a snapshot that no longer lists it, while Fil 3 is on screen.
		feed.push({ type: "gone", id: "a" });
		feed.push({ type: "snapshot", threads: [entry("c", "Fil 3")], folders: contract.folders });
		await until(() => rows(p).length === 2);
		const gone = rows(p).find((row) => text(row).includes("écrit dans Fil 1"))!;
		assert.match(text(gone), /Fil 1, terminé/);
		assert.equal(canvases(gone), 1);
		assert.equal(action(gone, "Ouvrir") === undefined, true);
		assert.equal(action(gone, "Reprendre") === undefined, true);
		action(gone, "Copier")!.onclick!();
		await until(() => p.seen.some((step) => step.copied === "écrit dans Fil 1"));
		// Fil 3 ended here: its draft joins them.
		p.element("end").onclick!();
		await until(() => rows(p).length === 3);
		assert.equal(p.element("message").value, "");
		action(rows(p).find((row) => text(row).includes("écrit dans Fil 2"))!, "Retirer")!.onclick!();
		await until(() => rows(p).length === 2);
	});

	it("counts each collided draft once at the send bound after swapping them, without dropping either", async () => {
		const creating = held(made("t7"));
		let starts = 0;
		const { p, feed, composer } = await sending({ answer: (url) => url === "/api/new" ? (++starts === 1 ? creating.answer : new Promise<Answer>(() => {})) : url === "/api/command" ? new Promise<Answer>(() => {}) : undefined });
		write(p, "initial pending"); enter(p);
		await until(() => bodies(p, "/api/new").length === 1);
		feed.push({ type: "thread", thread: entry("t7", "Fil 7") }); await settled();
		const threads = await p.module("threads.js") as { openThread(id: string): boolean };
		threads.openThread("t7"); await until(() => !p.element("message").disabled);
		write(p, "later pending"); enter(p);
		await until(() => commands(p).length === 1);
		creating.release(); await until(() => commands(p).length === 2);
			assert.equal(rows(p).length, 1, "the alternate is shown as soon as the creation response assigns it");
		action(rows(p)[0], "Ouvrir")!.onclick!(); await until(() => p.element("message").value === "initial pending");
		await newSession(p);
		const most = composer.OPEN_SENDS ?? 8;
		for (let at = 0; at < most - 2; at++) {
			write(p, `other pending ${at}`); enter(p);
			await until(() => bodies(p, "/api/new").length === at + 2);
			await newSession(p);
		}
		write(p, "one too many"); enter(p); await settled();
		assert.equal(bodies(p, "/api/new").length, most - 1);
		assert.equal(commands(p).length, 2);
		assert.equal(text(p.element("error")), String(FR["composer.tooManyOpen"]).replace("{max}", String(most)));
		assert.match(text(p.element("aside")), /later pending/);
		assert.equal(p.element("message").value, "one too many");
			threads.openThread("t7"); await until(() => !p.element("message").disabled);
			assert.equal(p.element("message").value, "initial pending");
	});

	it("refuses a send once OPEN_SENDS drafts hold a send under way or are kept apart, saying why, and drops nothing", async () => {
		const { p, composer } = await sending({ answer: (url) => (url === "/api/new" ? new Promise<Answer>(() => {}) : undefined) });
		const most = composer.OPEN_SENDS ?? 8;
		for (let at = 0; at < most; at++) {
			write(p, `message ${at}`);
			enter(p);
			await until(() => bodies(p, "/api/new").length === at + 1);
			await newSession(p);
		}
		write(p, "un de trop");
		enter(p);
		await settled();
		assert.equal(bodies(p, "/api/new").length, most);
		assert.equal(text(p.element("error")), String(FR["composer.tooManyOpen"]).replace("{max}", String(most)));
		assert.equal(p.element("message").value, "un de trop");
		assert.equal(rows(p).length, most);
	});

	it("asks about the home folder only in the draft that was sent there, never in another one opened meanwhile", async () => {
		const asked = held({ status: 428, body: { error: "folder.home", params: { home: "/home/jo" }, delivery: "refused" } });
		const { p } = await sending({ answer: (url) => (url === "/api/new" ? asked.answer : url === "/api/folders/check" ? { status: 200, body: contract.answers.checkedHome } : undefined) });
		const folders = (await p.module("folders.js")) as { draftIs(draft: unknown): void };
		folders.draftIs({ choice: { path: "/home/jo" }, label: "jo", where: "/home/jo", works: "" });
		write(p, "dans le dossier personnel");
		enter(p);
		await until(() => bodies(p, "/api/new").length === 1);
		await newSession(p);
		folders.draftIs({ choice: { path: "/home/jo" }, label: "jo", where: "/home/jo", works: "" });
		asked.release();
		await until(() => rows(p).length === 1 && /pas envoyé/.test(text(rows(p)[0])));
		assert.equal(p.element("folder-popover").hidden, true);
	});

	it("draws what a send came to and the strip in the language chosen, at once", async () => {
		const { p } = await sending({ threads: [entry("a", "Fil 1"), entry("b", "Fil 2")], answer: (url) => (url === "/api/command" ? { status: 504, body: { error: "pi.late", params: {}, delivery: "unknown" } } : undefined) });
		p.threadRow(0).onclick!();
		await until(() => !p.element("message").disabled);
		write(p, "texte");
		enter(p);
		await until(() => text(p.element("send-state")).startsWith("Peut-être parti"));
		p.threadRow(1).onclick!();
		await until(() => rows(p).length === 1);
		// English, chosen in the settings' tab as a user chooses it.
		p.element("language-en").onclick!();
		await until(() => /^1 send on hold/.test(text(tagged(p.element("aside"), "p")[0])));
		assert.match(text(rows(p)[0]), /maybe sent/);
		assert.ok(String(EN["aside.uncertain"]).startsWith("maybe sent"));
	});
});
