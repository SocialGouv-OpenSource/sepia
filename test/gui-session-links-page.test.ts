import assert from "node:assert/strict";
import { it } from "node:test";
import { cookieJar, page, Feed, NO_STATE, type ElementDouble } from "./fixtures/gui-page.ts";
import { textIn } from "../gui/page/words.js";

const current = { id: "a", address: "session-1", title: "Author", model: "north/one", folder: "/draft" };
const peer = { id: "b", address: "session-2", title: "Review <tag>", model: "south/two", folder: "/review" };
const view = (linked: boolean) => ({ revision: linked ? 8 : 7, limit: 12, current, peers: [{ ...peer, linked, remaining: linked ? 12 : 0 }] });
const all = (node: ElementDouble): ElementDouble[] => [node, ...node.children.flatMap(all)];
async function until(test: () => boolean) {
	for (let i = 0; i < 200; i++) {
		if (test()) return;
		await new Promise(resolve => setTimeout(resolve, 5));
	}
	assert.fail("session menu did not settle");
}

async function setup() {
	const requests: Record<string, unknown>[] = [];
	let linked = false;
	const p = await page("", (url, body: any) => {
		if (url === "/api/events") {
			const feed = new Feed();
			feed.push({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false });
			return { status: 200, body: feed };
		}
		if (url === "/api/session-links") {
			requests.push(body);
			if (body.confirm) linked = body.linked;
			return { status: 200, body: view(linked) };
		}
		return { status: 200, body: {} };
	}, undefined, undefined, cookieJar(), { languages: ["en"] });
	const threads = await p.module("threads.js") as { select(id: string, name: string): Promise<void> };
	await threads.select("a", "Author");
	const picker = p.element("picker");
	const button = (label: string) => all(picker).find(node => node.localName === "button" && node.textContent.startsWith(label));
	const menu = p.element("session-links");
	assert.ok(p.element("session-menu").contains(menu));
	await until(() => !menu.disabled);
	menu.onclick!();
	await until(() => !!button("Link with"));
	return { requests, picker, button, threads, p };
}

it("shows both providers and folders before approval, only sends one confirmation and can disconnect", async () => {
	const { requests, picker, button } = await setup();
	button("Link with")!.onclick!();
	await until(() => !!button("Allow two-way"));
	for (const item of [current.folder, current.model, peer.folder, peer.title, peer.model, "paid", "12 messages"]) assert.ok(picker.textContent.includes(item), item);
	assert.deepEqual(requests, [{ thread: "a" }]);
	const approval = button("Allow two-way")!;
	approval.onclick!(); approval.onclick!();
	await until(() => !!button("Disconnect session-2"));
	assert.deepEqual(requests.slice(1), [{ thread: "a", peer: "b", revision: 7, linked: true, confirm: true }]);
	assert.ok(picker.textContent.includes("session_message"));
	button("Disconnect session-2")!.onclick!();
	await until(() => button("Disconnect")?.textContent === "Disconnect");
	button("Disconnect")!.onclick!();
	await until(() => !!button("Link with"));
	assert.deepEqual(requests.slice(2), [{ thread: "a", peer: "b", revision: 8, linked: false, confirm: true }]);
});

it("retires the confirmation when switching tabs and renders a remote message literally", async () => {
	const { requests, button, threads, p } = await setup();
	button("Link with")!.onclick!();
	await until(() => !!button("Allow two-way"));
	const approval = button("Allow two-way")!;
	await threads.select("b", "Reviewer");
	await threads.select("a", "Author");
	approval.onclick!();
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(requests, [{ thread: "a" }]);
	const transcript = await p.module("transcript.js") as { drawMessage(message: unknown): void };
	const from = "session-2", message = "Line 1\n[review](https://example.invalid/) <b>text</b>";
	transcript.drawMessage({ role: "custom", customType: "sepia-session-message", details: { from, message },
		content: textIn("en", "links.envelope", { from, body: JSON.stringify(message) }) });
	const box = p.element("messages");
	assert.match(box.textContent, /From agent session-2/);
	assert.ok(box.textContent.includes(message));
	assert.ok(!all(box).some(node => node.localName === "a"));
});
