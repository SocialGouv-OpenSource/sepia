import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { Feed, NO_STATE, page, type ElementDouble } from "./fixtures/gui-page.ts";

const settled = () => new Promise((resolve) => setTimeout(resolve, 25));
async function until(holds: () => boolean, what = "the page never got there"): Promise<void> {
	for (const deadline = Date.now() + 5000; !holds(); await new Promise((resolve) => setTimeout(resolve, 5))) if (Date.now() > deadline) assert.fail(what);
}
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
const tagged = (root: ElementDouble, tag: string) => within(root).filter((element) => element.localName === tag);
const text = (root: ElementDouble | undefined) => root?.textContent ?? "";
type Page = Awaited<ReturnType<typeof page>>;
type Answer = { status: number; body: unknown };
const named = (name: string): unknown => ({ code: "thread.name", params: { number: Number(name.slice(4)) } });
const entry = (id: string, name: string) => ({ id, name: named(name), folder: "f_AAAAAAAAAAAAAAAAAAAAAA", session: null, title: name, lastActivity: null, input: false, working: false, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null });
const EMPTY_THREAD = `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false })}\n`;
const bodies = (p: Page, route: string) => p.seen.flatMap((step) => (step.fetch?.url === route ? [JSON.parse(JSON.stringify(step.fetch.body))] : []));
const commands = (p: Page) => bodies(p, "/api/command");
function held(value: Answer) {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => { release = resolve; });
	return { answer: gate.then(() => value), release };
}
const made = (id: string) => ({ status: 200, body: { ...contract.answers.made, id } });
type Options = { answer?: (url: string, body: Record<string, unknown>) => Answer | Promise<Answer> | undefined };
async function sending({ answer = () => undefined }: Options = {}) {
	const feed = new Feed();
	let attentions = 0;
	const p = await page("#code", (url, body) => {
		const given = answer(url, body as Record<string, unknown>);
		if (given !== undefined) return given;
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") return { status: 200, body: attentions++ === 0 ? feed : new Feed() };
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/events") return { status: 200, body: EMPTY_THREAD };
		if (url === "/api/new") return made("t7");
		return { status: 200, body: { delivery: "answered" } };
	}, undefined, { permission: "default" }, undefined, { languages: ["fr-FR"] });
	feed.push({ type: "snapshot", threads: [], folders: contract.folders });
	await until(() => !p.element("folder-control").hidden);
	return { p, feed };
}
const write = (p: Page, value: string) => { p.element("message").value = value; p.element("message").oninput!(); };
const enter = (p: Page) => {
	const event = { key: "Enter", code: "Enter", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, target: p.element("message"), preventDefault() {}, stopPropagation() {} };
	p.window("keydown", event);
	p.element("message").onkeydown!(event);
};
const rows = (p: Page) => tagged(p.element("aside"), "li");
const action = (row: ElementDouble, words: string) => tagged(row, "button").find((button) => text(button) === words);
const newSession = async (p: Page) => { p.element("new").onclick!(); await until(() => !p.element("folder-control").hidden); };

for (const retirement of ["gone", "snapshot", "end"]) it(`does not send a delayed creation after ${retirement}`, async () => {
	const creating = held(made("t7"));
	const { p, feed } = await sending({ answer: (url, body) => url === "/api/new" ? creating.answer : url === "/api/command" ? { status: 409, body: { error: "thread.unchecked", params: {}, delivery: "refused" } } : undefined });
	write(p, "initial before gone"); enter(p);
	await until(() => bodies(p, "/api/new").length === 1);
	feed.push({ type: "thread", thread: entry("t7", "Fil 7") }); await settled();
	const threads = await p.module("threads.js") as { selectedThread(): string | undefined; openThread(id: string): boolean; endThread(): Promise<void> };
	threads.openThread("t7"); await until(() => threads.selectedThread() === "t7");
	write(p, "newer kept after gone");
	if (retirement === "end") await threads.endThread();
	else feed.push(retirement === "gone" ? { type: "gone", id: "t7" } : { type: "snapshot", threads: [], folders: contract.folders }); await settled();
	creating.release(); await settled();
	await newSession(p);
	assert.equal(commands(p).length, 0, "a thread already reported gone must not receive its delayed initial command");
	assert.equal(rows(p).some((row) => action(row, "Ouvrir") !== undefined), false, "every draft of the early-gone thread must be copy-only, including the late creation response's draft");
});

it("an off-screen uncertain settlement remains visible until explicit Remove", async () => {
	const creating = held(made("t7"));
	const command = held({ status: 504, body: { error: "pi.silent", params: {}, delivery: "unknown" } });
	const { p, feed } = await sending({ answer: (url) => url === "/api/new" ? creating.answer : url === "/api/command" ? command.answer : undefined });
	write(p, "uncertain original"); enter(p);
	await until(() => bodies(p, "/api/new").length === 1);
	feed.push({ type: "thread", thread: entry("t7", "Fil 7") }); await settled();
	const threads = await p.module("threads.js") as { openThread(id: string): boolean; endThread(): Promise<void> };
	threads.openThread("t7"); await until(() => !p.element("message").disabled);
	write(p, "other draft");
	creating.release(); await until(() => commands(p).length === 1);
	const original = rows(p).find((row) => text(row).includes("uncertain original"))!;
	assert.ok(original);
	action(original, "Ouvrir")!.onclick!(); await until(() => p.element("message").value === "uncertain original");
	write(p, "");
	const other = rows(p).find((row) => text(row).includes("other draft"))!;
	assert.ok(other);
	action(other, "Ouvrir")!.onclick!(); await until(() => p.element("message").value === "other draft");
	const before = rows(p).map(text);
	assert.equal(before.length, 1, "the now-empty pending alternate is visible after it is displaced");
	command.release(); await settled();
	assert.equal(rows(p).length, 1, "an uncertain off-screen send must not silently disappear merely because its draft was edited empty");
	assert.ok(rows(p).some((row) => text(row).includes("peut-être parti")), "the unresolved alternate must retain its uncertain state");
	assert.equal(commands(p).length, 1);
	action(rows(p)[0], "Retirer")!.onclick!(); await settled();
	assert.equal(rows(p).length, 0);
	assert.equal(commands(p).length, 1, "Remove never retries the cleared payload");
});

it("keeps creation retirement bounded and refuses an unverifiable creation without losing its draft", async () => {
	const creating = held(made("t7"));
	const { p, feed } = await sending({ answer: (url) => url === "/api/new" ? creating.answer : undefined });
	const composer = await p.module("composer.js") as { CREATION_RETIREMENTS: number };
	write(p, "unverified draft"); enter(p);
	await until(() => bodies(p, "/api/new").length === 1);
	for (let i = 0; i <= composer.CREATION_RETIREMENTS; i++) feed.push({ type: "gone", id: `other-${i}` });
	await settled(); creating.release(); await settled();
	assert.equal(commands(p).length, 0);
	assert.equal(p.element("message").value, "unverified draft");
	assert.match(text(p.element("send-state")), /trop de sessions/);
});

for (const listed of [false, true]) it(`sends a creation never retired with listed=${listed}`, async () => {
	const creating = held(made("t7"));
	const { p, feed } = await sending({ answer: (url) => url === "/api/new" ? creating.answer : undefined });
	write(p, "live creation"); enter(p);
	await until(() => bodies(p, "/api/new").length === 1);
	if (listed) feed.push({ type: "thread", thread: entry("t7", "Fil 7") });
	feed.push({ type: "gone", id: "unrelated" }); await settled();
	creating.release(); await until(() => commands(p).length === 1);
	assert.equal(commands(p)[0].thread, "t7");
});

it("keeps an on-screen creation retired before its response copy-only even after a stale listing", async () => {
	const creating = held(made("t7"));
	const { p, feed } = await sending({ answer: (url) => url === "/api/new" ? creating.answer : undefined });
	write(p, "never deliver retired"); enter(p);
	await until(() => bodies(p, "/api/new").length === 1);
	feed.push({ type: "thread", thread: entry("t7", "Fil 7") });
	feed.push({ type: "gone", id: "t7" });
	feed.push({ type: "thread", thread: entry("t7", "Fil 7") }); await settled();
	creating.release(); await settled();
	assert.equal(commands(p).length, 0);
	await newSession(p);
	assert.equal(rows(p).length, 1);
	assert.equal(action(rows(p)[0], "Ouvrir"), undefined);
	assert.equal(action(rows(p)[0], "Reprendre"), undefined);
	assert.match(text(rows(p)[0]), /never deliver retired/);
});
