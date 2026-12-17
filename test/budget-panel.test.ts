import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { EN } from "../gui/page/en.js";
import { FR } from "../gui/page/fr.js";
import { folders } from "./fixtures/gui-l9a-api.ts";
import { page, type ElementDouble } from "./fixtures/gui-page.ts";

const reading = {
	version: 1, revision: "a".repeat(96), calls: 5, pending: 1, uncertain: 1, missingTokens: 2, missingCost: 3,
	providerUsd: 0.000005, estimatedUsd: 0.036, totalTokens: 47,
	limits: { maxTokens: 100, maxMicroUsd: null }, remaining: { tokens: 9, microUsd: null },
	held: { tokens: 44, microUsd: 42800 }, committed: { tokens: 47, microUsd: 5 },
	forecast: { tokens: 56, microUsd: 335, calls: 0 },
	alerts: [{ dimension: "tokens", reason: "near" }, { dimension: "tokens", reason: "insufficient" }],
};
const ok = (body: unknown = reading) => ({ status: 200, body });
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
type Request = { thread: string; action?: string };
type Reply = ReturnType<typeof ok>;
async function setup(respond: (request: Request) => Reply | Promise<Reply> = () => ok()) {
	const requests: Request[] = [];
	const p = await page("", async (route, body) => {
		assert.equal(route, "/api/budget");
		requests.push(body as Request);
		return respond(body as Request);
	});
	const panel = await p.module("panel.js") as { currentIs(id?: string): void; attentionIs(record: unknown): void };
	const offer = (strict: boolean) => panel.attentionIs({ type: "snapshot", atWork: 0, threads: [], folders: strict ? { ...folders, checkpoints: [] } : folders });
	const root = p.element("budget-panel");
	const find = (name: string) => within(root).find(e => e.className.split(" ").includes("budget-" + name));
	const field = (name: string) => { const element = find(name); assert.ok(element, name); return element; };
	const click = (name: string) => field(name).onclick!();
	const select = (thread?: string) => panel.currentIs(thread);
	const start = async () => { offer(true); select("A"); await tick(); };
	return { requests, root, offer, select, field, find, click, start, p };
}

it("budget follows only a strict selected session and discards late reads and detached decisions", async () => {
	let finish!: (response: Reply) => void;
	const wait = new Promise<Reply>(resolve => { finish = resolve; });
	const { requests, root, offer, select, field, click } = await setup(r => r.thread === "A" ? wait : ok());
	offer(false); select("A");
	assert.ok(root.hidden);
	assert.deepEqual(requests, []);
	select("draft"); offer(true);
	assert.deepEqual(requests, []);
	select("A"); select("B");
	await tick();
	finish(ok({ ...reading, calls: 978 }));
	await tick();
	assert.deepEqual(requests, [{ thread: "A" }, { thread: "B" }]);
	assert.ok(!root.hidden);
	assert.doesNotMatch(root.textContent, /978/);
	field("tokens").value = "88";
	click("review");
	const old = field("confirm");
	offer(false);
	old.onclick!();
	await tick();
	assert.equal(requests.length, 2);
	assert.ok(root.hidden);
	assert.equal(root.textContent, "");
});

it("budget serializes reads and keeps the editor focused through live bilingual warnings", async t => {
	let finish!: (response: Reply) => void;
	const wait = new Promise<Reply>(resolve => { finish = resolve; });
	let round = 0;
	const { requests, field, select, start, p } = await setup(() => ++round === 1 ? ok() : wait);
	t.mock.timers.enable({ apis: ["setTimeout"] });
	await start();
	assert.equal(field("alert").getAttribute("role"), "status");
	assert.ok(field("alert").textContent.includes(String(FR["budget.alert.near"])));
	assert.ok(field("alert").textContent.includes(String(FR["budget.alert.insufficient"])));
	for (const text of ["0,000005 USD", "0,036 USD", "0,0428 USD", "0,000335 USD", "56 jetons", "44", "47", "9", "· 0"]) {
		assert.ok(field("view").textContent.includes(text), text);
	}
	const tokens = field("tokens");
	tokens.value = "99"; tokens.focus(); tokens.setSelectionRange(0, 1);
	t.mock.timers.tick(2000); await tick();
	t.mock.timers.tick(6000); await tick();
	assert.equal(requests.length, 2);
	finish(ok({ ...reading, forecast: null, calls: 8, providerUsd: null, alerts: [{ dimension: "microUsd", reason: "unpriced" }] }));
	await tick();
	const words = await p.module("words.js") as { useLanguage(lang: string): void };
	words.useLanguage("en");
	assert.ok(field("alert").textContent.includes(String(EN["budget.alert.unpriced"])));
	assert.ok(field("view").textContent.includes(String(EN["budget.unknown"])));
	assert.doesNotMatch(field("view").textContent, /0\.000335/);
	assert.equal(field("tokens"), tokens);
	assert.deepEqual([tokens.value, tokens.selectionStart, tokens.selectionEnd], ["99", 0, 1]);
	assert.equal(p.focusedElements.at(-1), tokens);
	select();
	t.mock.timers.tick(6000); await tick();
	assert.equal(requests.length, 2);
});

it("budget freezes both exact limits for one explicit confirmation and never raises or removes a limit", async () => {
	const current = { ...reading, limits: { maxTokens: 100, maxMicroUsd: 290001 } };
	const { requests, field, find, select, click, start } = await setup(r => ok(r.action ? { ...current, limits: { maxTokens: 0, maxMicroUsd: 290000 } } : current));
	await start();
	const edit = (tokens: string, cost: string) => { field("tokens").value = tokens; field("cost").value = cost; click("review"); };
	for (const [tokens, usd] of [["", ""], ["100", ""], ["101", "0.29"], ["-1", ""], ["2e1", ""], ["", "0.290001"], ["0", "0.3"], ["", "0.0000001"], ["", "1e-1"]]) {
		edit(tokens, usd);
		assert.equal(field("status").textContent, FR["budget.invalid"]);
		assert.equal(find("confirm"), undefined);
	}
	edit("87", "0.21");
	const cancelled = field("confirm");
	click("cancel");
	edit("0", "0,29");
	cancelled.onclick!();
	assert.equal(requests.length, 1);
	assert.ok(field("decision").textContent.includes("0,29 USD"));
	assert.ok(field("decision").textContent.includes(String(FR["budget.irreversible"])));
	field("tokens").value = "12"; field("cost").value = "0.001";
	click("confirm"); click("confirm");
	await tick();
	assert.deepEqual(requests, [{ thread: "A" }, { thread: "A", action: "set", confirm: true, revision: reading.revision, maxTokens: "0", maxMicroUsd: "290000" }]);
	assert.equal(field("status").textContent, FR["budget.saved"]);
	assert.equal(field("tokens").value, "");
	assert.equal(field("cost").value, "");
	select();
});

it("budget rereads after an unconfirmed update without retrying it", async t => {
	const { requests, field, click, select, start } = await setup(r =>
		r.action ? { status: 503, body: { error: "budget.unconfirmed", params: {} } } : ok());
	t.mock.timers.enable({ apis: ["setTimeout"] });
	await start();
	field("tokens").value = "0"; click("review"); click("confirm"); await tick();
	assert.equal(field("status").textContent, FR["said.budget.unconfirmed"]);
	assert.ok(field("review").disabled);
	t.mock.timers.tick(2000); await tick();
	assert.equal(field("review").disabled, false);
	assert.deepEqual(requests.map(r => r.action), [undefined, "set", undefined]);
	select();
});

it("budget invalidates a queued decision on a revision change and never repeats a refused write", async t => {
	let finish!: (response: Reply) => void;
	const wait = new Promise<Reply>(resolve => { finish = resolve; });
	const after = { ...reading, revision: "b".repeat(96), limits: { maxTokens: 99, maxMicroUsd: null } };
	let round = 0;
	const { requests, field, find, click, select, start } = await setup(r => {
		if (r.action) return { status: 409, body: { error: "budget.refused", params: {} } };
		return ++round === 1 ? ok() : round === 2 ? wait : ok(after);
	});
	t.mock.timers.enable({ apis: ["setTimeout"] });
	await start();
	field("cost").value = "0.000001"; click("review");
	t.mock.timers.tick(2000); await tick();
	click("confirm");
	assert.equal(requests.length, 2);
	finish(ok(after)); await tick();
	assert.equal(field("status").textContent, FR["said.budget.stale"]);
	assert.equal(find("confirm"), undefined);
	assert.equal(field("cost").value, "0.000001");
	click("review"); click("confirm"); await tick();
	assert.equal(field("status").textContent, FR["said.budget.refused"]);
	assert.ok(field("review").disabled);
	t.mock.timers.tick(2000); await tick();
	assert.deepEqual(requests.slice(2), [
		{ thread: "A", action: "set", confirm: true, revision: after.revision, maxMicroUsd: "1" },
		{ thread: "A" },
	]);
	assert.equal(field("cost").value, "0.000001");
	select();
});
