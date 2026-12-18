import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { EN } from "../gui/page/en.js";
import { FR } from "../gui/page/fr.js";
import { Feed, NO_STATE, page } from "./fixtures/gui-page.ts";

const settled = () => new Promise((resolve) => setImmediate(resolve));

it("opens memory on the selected live thread without sending the composer or following a switch", async () => {
	const calls: unknown[] = [];
	const feeds = [new Feed(), new Feed()];
	let next = 0;
	const p = await page("", (url, body) => {
		if (url === "/api/events") return { status: 200, body: feeds[next++] };
		if (url === "/api/command") calls.push(body);
		return { status: 200, body: {} };
	});
	const threads = await p.module("threads.js") as {
		select(id: string, name: string): Promise<boolean>;
		openDraft(draft: { label: string; works: string; choice: { private: boolean } }): boolean;
	};
	const menu = p.element("session-menu");
	const button = p.element("memory");
	assert.ok(menu.contains(button));
	assert.equal(button.textContent, FR["html.memory"]);
	assert.ok(button.disabled);
	const snapshot = { type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false };
	await threads.select("one", "First");
	assert.ok(button.disabled);
	feeds[0]!.push(snapshot);
	await settled();
	assert.equal(button.disabled, false);
	p.element("message").value = "unsent draft";
	p.dom.set(menu, "open", true);
	button.onclick!();
	await settled();
	assert.equal(menu.hasAttribute("open"), false);
	assert.equal(p.element("message").value, "unsent draft");
	assert.deepEqual(calls, [{ thread: "one", command: { type: "prompt", message: "/memory" } }]);

	button.onclick!();
	await threads.select("two", "Second");
	feeds[1]!.push(snapshot);
	await settled();
	assert.equal(calls.length, 1);
	assert.equal(button.disabled, false);
	feeds[1]!.push({ type: "child_exit", code: 0 });
	await settled();
	assert.ok(button.disabled);
	button.onclick!();
	threads.openDraft({ label: "Draft", works: "Folder", choice: { private: true } });
	assert.ok(button.disabled);
	button.onclick!();
	await settled();
	assert.equal(calls.length, 1);
	const i18n = await p.module("i18n.js") as { speak(choice: string): void };
	i18n.speak("en");
	assert.equal(button.textContent, EN["html.memory"]);
});
