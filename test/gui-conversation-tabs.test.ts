import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { type Answer, cookieJar, desktopWindow, type ElementDouble, Feed, NO_STATE, page } from "./fixtures/gui-page.ts";

const first = contract.threads[0];
const second = contract.threads[4];
const threads = [first, second];
const snapshot = { type: "snapshot", threads, folders: contract.folders };
const empty = { type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false };

async function until(ready: () => boolean) {
	for (const deadline = Date.now() + 2000; !ready(); await new Promise(resolve => setTimeout(resolve, 5))) {
		if (Date.now() > deadline) assert.fail("the page did not settle");
	}
}

async function view(desktop = false, reply?: (url: string, data: unknown) => ReturnType<Answer> | undefined) {
	const app = desktopWindow();
	const feed = new Feed();
	const p = await page(desktop ? "" : "#code", (url, data) => {
		const answer = reply?.(url, data);
		if (answer) return answer;
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") { feed.push(snapshot); return { status: 200, body: feed }; }
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/events") return { status: 200, body: JSON.stringify(empty) + "\n" };
		if (url === "/api/new") return { status: 200, body: contract.answers.made };
		return { status: 200, body: {} };
	}, undefined, undefined, cookieJar(), { languages: ["en"], ...(desktop ? { protocol: "wails:", go: app.go, runtime: app.runtime } : {}) });
	const strip = p.element("conversation-tabs");
	const tabs = () => strip.children[0]?.children ?? [];
	const current = () => tabs().find(node => node.getAttribute("aria-selected") === "true");
	const calls = (route: string) => p.seen.flatMap(row => row.fetch?.url === route ? [row.fetch.body] : []);
	const message = p.element("message");
	const write = (value: string) => { message.value = value; message.oninput!(); };
	await until(() => current()?.textContent === first.title && !message.disabled);
	return { p, tabs, current, calls, feed, message, write, list: strip.children[0], close: strip.children[1], add: strip.children[2] };
}

function key(tab: ElementDouble, key: string) {
	let prevented = false;
	tab.onkeydown!({ key, preventDefault() { prevented = true; }, stopPropagation() {} });
	return prevented;
}

async function creatingInBackground() {
	const { promise, resolve } = Promise.withResolvers<Awaited<ReturnType<Answer>>>();
	const ui = await view(false, url => url === "/api/new" ? promise : undefined);
	const { p, tabs, current, write, calls, message } = ui;
	const panel = await p.module("panel.js") as { newSession(folder: string): void };
	const folders = await p.module("folders.js") as { draftChoice(): { choice: unknown } };
	panel.newSession("private");
	write("private send");
	p.element("composer").onsubmit!({ preventDefault() {} });
	await until(() => calls("/api/new").length === 1);
	tabs()[0].onclick!();
	await until(() => current()?.textContent === first.title && !message.disabled);
	return { ...ui, folders, resolve };
}

describe("conversation tabs", () => {
	it("clears the previous transcript immediately while the new stream waits and discards a pending language scroll restore", async () => {
		const oldLanguageRefresh = new Feed();
		const next = new Feed();
		const { p, tabs, current, calls, message } = await view(false, (url, data) => {
			if (url !== "/api/events") return;
			const { thread, language } = data as { thread: string; language: string };
			if (thread === second.id) return { status: 200, body: next };
			if (language === "fr") return { status: 200, body: oldLanguageRefresh };
		});
		p.event({ type: "message_end", message: { role: "assistant", content: "previous answer" } });
		p.event({ type: "assistant_preview", blocks: ["previous preview"] });
		p.event({ type: "extension_ui_request", method: "setStatus", statusKey: "test", statusText: "previous status" });
		const sections = ["messages", "active", "status"].map(id => p.element(id));
		assert.ok(sections.every(section => section.textContent.includes("previous")));
		const scroll = Object.assign(p.element("scroll"), { scrollTop: 437, scrollHeight: 900, clientHeight: 300 });
		p.element("language-fr").onclick!();
		await until(() => calls("/api/events").length === 2);
		tabs()[1].onclick!();
		await until(() => calls("/api/events").length === 3);
		assert.equal(current()?.textContent, second.title);
		assert.ok(message.disabled);
		assert.deepEqual(sections.map(section => section.textContent), ["", "", ""]);
		scroll.scrollHeight = 1200;
		oldLanguageRefresh.push({ ...empty, events: [{ type: "message_end", message: { role: "assistant", content: "late" } }] });
		next.push({ ...empty, events: [{ type: "message_end", message: { role: "assistant", content: "new answer" } }] });
		await until(() => !message.disabled);
		assert.match(sections[0].textContent, /new answer/);
		assert.doesNotMatch(sections[0].textContent, /previous|late/);
		assert.equal(scroll.scrollTop, 1200);
	});

	it("retires a draft created in the background without selecting its thread or reusing its folder on +", async () => {
		const { tabs, current, add, write, calls, message, folders, resolve } = await creatingInBackground();
		write("still here");
		resolve({ status: 200, body: contract.answers.made });
		await until(() => calls("/api/command").length === 1);
		assert.equal(current()?.textContent, first.title);
		assert.equal(message.value, "still here");
		assert.ok(!tabs().some(node => node.textContent === "draft"));
		add.onclick!();
		await until(() => current()?.textContent === "draft");
		assert.deepEqual(folders.draftChoice().choice, { folder: first.folder });
		assert.equal(message.value, "");
	});

	it("starts a separate draft in the current folder while creation waits, preserving it when the older send succeeds", async () => {
		const { current, add, write, calls, message, folders, resolve } = await creatingInBackground();
		add.onclick!();
		await until(() => current()?.textContent === "draft");
		assert.deepEqual(folders.draftChoice().choice, { folder: first.folder });
		write("new draft");
		resolve({ status: 200, body: contract.answers.made });
		await until(() => calls("/api/command").length === 1);
		assert.equal(current()?.textContent, "draft");
		assert.equal(message.value, "new draft");
		assert.deepEqual(folders.draftChoice().choice, { folder: first.folder });
	});

	it("restores the parked draft with its original folder after a failed creation", async () => {
		const { tabs, current, calls, message, folders, resolve } = await creatingInBackground();
		assert.equal(tabs().length, 2);
		resolve({ status: 409, body: { error: "profiles.unavailable", params: {} } });
		await until(() => tabs().length === 3);
		assert.equal(current()?.textContent, first.title);
		tabs()[2].onclick!();
		await until(() => current()?.textContent === "draft");
		assert.deepEqual(folders.draftChoice().choice, { private: true });
		assert.equal(message.value, "private send");
		assert.deepEqual(calls("/api/command"), []);
	});

	for (const desktop of [false, true]) it(`keeps both composers and both sessions when switching, hiding and reopening tabs in the ${desktop ? "desktop window" : "browser"}`, async () => {
		const { p, current, tabs, close, feed, calls, write, message } = await view(desktop);
		assert.deepEqual(tabs().map(node => node.textContent), [first.title, second.title]);
		assert.match(tabs()[0].className, /input/);
		assert.match(tabs()[1].className, /working/);
		write("first composer");
		tabs()[1].onclick!();
		await until(() => current()?.textContent === second.title && !message.disabled);
		assert.equal(message.value, "");
		write("second composer");
		close.onclick!();
		await until(() => tabs().length === 1 && !message.disabled);
		assert.equal(current()?.textContent, first.title);
		assert.equal(message.value, "first composer");
		feed.push(snapshot, { type: "thread", thread: { ...second, title: "renamed" } });
		await until(() => p.threadRow(1).textContent.includes("renamed"));
		assert.equal(tabs().length, 1);
		p.threadRow(1).onclick!();
		await until(() => current()?.textContent === "renamed");
		assert.equal(message.value, "second composer");
		assert.deepEqual(calls("/api/end"), []);
		assert.deepEqual(calls("/api/new"), []);
	});

	it("starts a draft on closing the last conversation and removes a thread immediately when explicitly ended", async () => {
		const { p, tabs, current, close, feed, calls } = await view();
		feed.push({ ...snapshot, threads: [first] });
		await until(() => tabs().length === 1);
		close.onclick!();
		await until(() => current()?.textContent === "draft");
		assert.ok(close.hidden);
		assert.deepEqual(calls("/api/end"), []);
		assert.deepEqual(calls("/api/new"), []);
		p.threadRow(0).onclick!();
		await until(() => current()?.textContent === first.title && !p.element("end").disabled);
		p.element("end").onclick!();
		await until(() => tabs().length === 1);
		assert.deepEqual(calls("/api/end"), [{ thread: first.id }]);
		assert.equal(tabs()[0].textContent, "draft");
		assert.equal(current(), undefined);
	});

	it("keeps the folder, model and text on returning to a hidden draft, then replaces it on first send before attention catches up", async () => {
		const { p, tabs, current, add, close, calls, write, message, feed } = await view();
		const panel = await p.module("panel.js") as { newSession(folder: string): void };
		const profiles = await p.module("draft-profile.js") as { chooseDraftOverride(field: string, value: string): boolean };
		panel.newSession("private");
		write("new draft");
		assert.ok(profiles.chooseDraftOverride("model", "west/chat"));
		tabs()[0].onclick!();
		await until(() => current()?.textContent === first.title);
		tabs()[2].onclick!();
		await until(() => current()?.textContent === "draft");
		assert.equal(message.value, "new draft");
		close.onclick!();
		await until(() => tabs().length === 2);
		add.onclick!();
		await until(() => current()?.textContent === "draft");
		assert.equal(message.value, "new draft");
		assert.equal(calls("/api/new").length, 0);
		p.element("composer").onsubmit!({ preventDefault() {} });
		await until(() => calls("/api/command").length > 0);
		assert.deepEqual(calls("/api/new"), [{ private: true, override: { model: "west/chat" }, language: "en" }]);
		assert.equal(tabs().length, 3);
		assert.equal(current(), tabs()[2]);
		assert.notEqual(current()?.textContent, "draft");
		feed.push({ type: "thread", thread: { ...second, ...contract.answers.made, title: "third" } });
		await until(() => current()?.textContent === "third");
		assert.equal(tabs().length, 3);
	});

	it("shows a live messaging link on the corresponding tabs and removes it on revocation", async () => {
		const { feed, tabs, current } = await view(true);
		for (const thread of threads) feed.push({ type: "thread", thread: { ...thread, linked: true } });
		await until(() => tabs().every(node => node.textContent.startsWith("↔ ")));
		assert.ok(current()?.getAttribute("aria-label")?.includes("Session messaging active"));
		feed.push(snapshot);
		await until(() => !tabs().some(node => node.textContent.startsWith("↔ ")));
		assert.equal(current()?.textContent, first.title);
	});

	it("moves keyboard focus without reading the session, follows activity, and keeps text if another page ends the selected thread", async () => {
		const { p, tabs, list, add, close, current, calls, feed, write, message } = await view();
		assert.equal(list.getAttribute("role"), "tablist");
		assert.equal(list.getAttribute("aria-label"), "Conversations");
		assert.equal(p.element("conversation-panel").getAttribute("role"), "tabpanel");
		assert.deepEqual(tabs().map(tab => tab.getAttribute("tabindex")), ["0", "-1"]);
		assert.ok(tabs().every(tab => tab.getAttribute("role") === "tab"));
		assert.ok(tabs().every(tab => tab.getAttribute("aria-controls") === "conversation-panel"));
		assert.ok(close.getAttribute("aria-label")?.includes(first.title));
		assert.ok(key(tabs()[0], "ArrowLeft"));
		assert.equal(p.focusedElements.at(-1), tabs()[1]);
		assert.ok(key(tabs()[1], "ArrowRight"));
		assert.equal(p.focusedElements.at(-1), tabs()[0]);
		assert.ok(key(tabs()[0], "End"));
		assert.equal(p.focusedElements.at(-1), tabs()[1]);
		assert.equal(calls("/api/events").length, 1);
		const focused = tabs()[1];
		feed.push({ type: "thread", thread: { ...second, working: false, done: true } });
		await until(() => tabs()[1].className.includes("done"));
		assert.equal(tabs()[1], focused);
		assert.equal(current()?.textContent, first.title);
		assert.ok(key(tabs()[1], "Delete"));
		await until(() => tabs().length === 1);
		write("hold on");
		feed.push({ type: "gone", id: first.id });
		await until(() => tabs().length === 0);
		assert.equal(message.value, "hold on");
		assert.ok(close.hidden);
		add.onclick!();
		await until(() => current()?.textContent === "draft");
		assert.ok(close.hidden);
		assert.deepEqual(calls("/api/end"), []);
	});
});
