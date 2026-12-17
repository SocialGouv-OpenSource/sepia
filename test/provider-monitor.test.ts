import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { accountedAdapter, providerBudget, providerCalls } from "../supervisor/provider-accounting.ts";
import { budgetChange, budgetReport, type BudgetChange } from "../supervisor/provider-monitor.ts";
import { reserveProvider, type Reservation } from "../supervisor/provider-budget.ts";

const tariff = { contextWindow: 80, maxTokens: 20, cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1 } };
const quote = reserveProvider(tariff);
const revision = "a".repeat(96);
const set = { revision, confirm: true, action: "set" } as const;

function fixture() {
	const dir = mkdtempSync(join(tmpdir(), "budget-monitor-"));
	mkdirSync(join(dir, "sepia"), { mode: 0o700 });
	const session = randomUUID();
	const model = "private/model-name";
	const view = (change?: BudgetChange, price: Reservation | null = quote) => budgetReport(dir, session, price, change);
	const change = (limits: Partial<BudgetChange>) => view({ ...set, revision: view().revision, ...limits });
	const defaults = (value: object) => writeFileSync(join(dir, "sepia/provider-budget.json"),
		JSON.stringify({ version: 1, ...value }), { mode: 0o600 });
	const start = (totalTokens: number, usd: number, reported = true, failed = false) => {
		const usage = {
			input: totalTokens, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens,
			cost: { total: usd, totalFromProvider: reported },
		};
		const operation = accountedAdapter(dir, { session, model, agent: null, task: null, role: "primary" },
			() => ({ events: (async function* () {
				if (!failed) yield { type: "done", message: { usage } };
			})(), settled: Promise.resolve() }), tariff)(
			{ model, maxTokens: 1, messages: ["private request"] }, new AbortController().signal);
		return async () => { for await (const _ of operation.events) { /* settle */ } };
	};
	return { dir, session, view, change, defaults, start };
}

it("budget changes require explicit confirmation and exact decimal fields", () => {
	for (const bad of [null, [], { ...set }, { ...set, revision: "x", maxTokens: "0" },
		{ ...set, action: "show", maxTokens: "0" }, { ...set, confirm: "true", maxTokens: "0" },
		{ ...set, maxTokens: "0", session: "other" }, Object.create({ ...set, maxTokens: "1" })]) {
		assert.throws(() => budgetChange(bad));
	}
	for (const key of ["maxTokens", "maxMicroUsd"]) {
		for (const value of [0, false, undefined, null, [], {}, "00", "01", " 2", "+2", "2e0", "-1", "3.1", "3\n", "9007199254740992"]) {
			assert.throws(() => budgetChange({ ...set, [key]: value }));
		}
		for (const value of ["0", "1", "9007199254740991"]) {
			const edit = { ...set, [key]: value };
			assert.deepEqual(budgetChange(edit), edit);
		}
	}
});

it("budget monitoring separates holds, reports and estimates on each settlement", async () => {
	const f = fixture();
	const first = f.view();
	assert.equal(first.version, 1);
	assert.equal(first.totalTokens, null);
	assert.equal(first.providerUsd, null);
	assert.equal(first.estimatedUsd, null);
	assert.equal(first.forecast?.calls, null);
	assert.equal(f.view(undefined, null).forecast, null);
	assert.equal(existsSync(join(f.dir, "sepia/provider-usage-v1")), false);
	const one = f.start(12, 0.00001);
	const two = f.start(30, 0.00005, false);
	const inFlight = f.view();
	assert.equal(inFlight.pending, 2);
	assert.equal(inFlight.missingTokens, 2);
	assert.equal(inFlight.missingCost, 2);
	assert.deepEqual(inFlight.held, { tokens: 200, microUsd: 400 });
	inFlight.held.tokens = 9;
	assert.equal(f.view().held.tokens, 200);
	await two();
	assert.equal(f.view().pending, 1);
	await one();
	const result = f.view();
	assert.equal(result.calls, 2);
	assert.equal(result.missingTokens + result.missingCost, 0);
	assert.equal(result.totalTokens, 42);
	assert.equal(result.providerUsd, 0.00001);
	assert.equal(result.estimatedUsd, 0.00005);
	assert.deepEqual(result.committed, { tokens: 42, microUsd: 10 });
	assert.deepEqual(result.held, { tokens: 0, microUsd: 200 });
	assert.equal(result.revision, first.revision);
	for (const privateText of [f.dir, f.session, "private", "model-name"]) assert.ok(!JSON.stringify(result).includes(privateText));
	await f.start(0, 0, true, true)();
	const incomplete = f.view();
	assert.equal(incomplete.uncertain, 1);
	assert.equal(incomplete.pending, 0);
	assert.equal(incomplete.missingCost, 1);
	assert.equal(incomplete.missingTokens, 1);
	assert.deepEqual(incomplete.held, { tokens: 100, microUsd: 400 });
});

it("budget ceilings bind a revision to one session and preserve in-flight debits", async () => {
	const f = fixture();
	const unrelated = randomUUID();
	const older = budgetReport(f.dir, unrelated, quote);
	const finish = f.start(12, 0.000001);
	const decision = { ...set, revision: f.view().revision, maxTokens: "150", maxMicroUsd: "1000" };
	assert.throws(() => f.view({ ...decision, revision: older.revision }), /BUDGET_STALE/);
	assert.throws(() => f.view({ ...decision, confirm: false } as unknown as BudgetChange));
	const active = f.view(decision);
	assert.notEqual(active.revision, decision.revision);
	assert.deepEqual(active.remaining, { tokens: 50, microUsd: 800 });
	assert.deepEqual(active.alerts, [{ dimension: "tokens", reason: "insufficient" }]);
	assert.throws(() => f.start(12, 0));
	assert.throws(() => f.view({ ...decision, maxTokens: "0" }), /BUDGET_STALE/);
	assert.throws(() => f.change({ maxTokens: "150" }));
	assert.throws(() => f.change({ maxTokens: "10", maxMicroUsd: "1001" }));
	assert.deepEqual(f.view(), active);
	await finish();
	assert.deepEqual(f.view().remaining, { tokens: 138, microUsd: 999 });
	assert.deepEqual(f.view().forecast, { ...quote, calls: 1 });
	assert.equal(f.change({ maxMicroUsd: "0" }).forecast?.calls, 0);
	assert.deepEqual(f.view().alerts, [{ dimension: "microUsd", reason: "exhausted" }]);
	assert.equal(f.view().limits.maxTokens, 150);
	assert.throws(() => f.start(5, 0));
	assert.equal(providerCalls(f.dir, f.session).length, 1);
	assert.deepEqual(budgetReport(f.dir, unrelated, quote), older);
});

it("budget alerts use both dimensions and conservative forecast boundaries", async () => {
	const f = fixture();
	f.defaults({ maxTokens: 1000, maxMicroUsd: 600 });
	assert.equal(f.view().forecast?.calls, 3);
	f.defaults({ maxTokens: 1000, maxMicroUsd: 1000 });
	assert.equal(f.view().forecast?.calls, 5);
	const preview = f.view();
	f.defaults({ maxTokens: 1000, maxMicroUsd: 999 });
	assert.throws(() => f.view({ ...set, revision: preview.revision, maxTokens: "0" }), /BUDGET_STALE/);
	assert.deepEqual(f.view(undefined, { tokens: 100, microUsd: null }).alerts, [{ dimension: "microUsd", reason: "unpriced" }]);
	assert.equal(f.view(undefined, { tokens: 100, microUsd: null }).forecast?.calls, 0);
	f.defaults({ maxTokens: 1000, maxMicroUsd: 1000 });
	for (let i = 1; i <= 4; i++) await f.start(100, 0.0002)();
	assert.deepEqual(f.view().alerts, [{ dimension: "microUsd", reason: "near" }]);
	assert.equal(f.view().forecast?.calls, 1);
	assert.deepEqual(f.change({ maxTokens: "500" }).alerts, [
		{ dimension: "tokens", reason: "near" }, { dimension: "microUsd", reason: "near" },
	]);
	await f.start(1, 0.000001)();
	assert.deepEqual(f.view().alerts, [
		{ dimension: "tokens", reason: "insufficient" }, { dimension: "microUsd", reason: "insufficient" },
	]);
	assert.equal(f.view().forecast?.calls, 0);
});

it("budget monitoring retains overrun and overflow warnings after tightening", async () => {
	const f = fixture();
	await f.start(101, 0.000201)();
	const over = f.change({ maxTokens: "2000", maxMicroUsd: "2000" });
	assert.deepEqual(over.alerts, [
		{ dimension: "tokens", reason: "overrun" }, { dimension: "microUsd", reason: "overrun" },
	]);
	assert.equal(over.forecast?.calls, 0);
	const g = fixture();
	await g.start(10, Number.MAX_VALUE)();
	const large = g.change({ maxMicroUsd: "10000" });
	assert.deepEqual(large.alerts, [{ dimension: "microUsd", reason: "overflow" }]);
	assert.equal(large.totalTokens, 10);
	assert.equal(providerBudget(g.dir, g.session).remaining.microUsd, 0);
});
it("budget changes report unconfirmed publication on a lost commit reply and never retry", async (t) => {
	const f = fixture();
	const decision = { ...set, revision: f.view().revision, maxTokens: "0" };
	const exec = DatabaseSync.prototype.exec;
	let commits = 0;
	const spy = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, statement: string) {
		exec.call(this, statement);
		if (statement === "COMMIT") { commits++; throw new Error("synthetic lost reply"); }
	});
	try { assert.throws(() => f.view(decision), /SEPIA_BUDGET_UNCONFIRMED/); }
	finally { spy.mock.restore(); }
	assert.equal(commits, 1);
	const gone = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, statement: string) {
		exec.call(this, statement);
		if (statement === "COMMIT") throw new Error("lost read acknowledgement");
	});
	try { assert.throws(() => f.view(), /SEPIA_PROVIDER_ACCOUNTING_REFUSED/); }
	finally { gone.mock.restore(); }
	assert.equal(f.view().limits.maxTokens, 0);
	assert.throws(() => f.start(1, 0));
	assert.equal(f.view().calls, 0);
});

it("budget polling visits only pending and new receipts despite unrelated ledger writes", async (t) => {
	const f = fixture();
	await f.start(5, 0)();
	const database = new DatabaseSync(join(f.dir, "sepia/provider-usage-v1/calls.sqlite"));
	const another = randomUUID();
	try {
		database.exec("BEGIN");
		const copy = database.prepare("INSERT INTO calls SELECT NULL, ?, ?, agent, task, model, role, maxTokens, startedAt, endedAt, state, usage, reservedTokens, reservedMicroUsd FROM calls WHERE id=1");
		for (let i = 0; i < 2048; i++) copy.run("observed-" + i, f.session);
		database.exec("COMMIT");
		const pending = f.start(3, 0.000002);
		assert.equal(f.view().calls, 2050);
		copy.run("unrelated", another);
		const parse = JSON.parse;
		let decoded = 0;
		const spy = t.mock.method(JSON, "parse", (text: string) => {
			if (text.includes('"totalTokens"')) decoded++;
			return parse(text);
		});
		try {
			assert.equal(f.view().pending, 1);
			await f.start(8, 0)();
			assert.equal(f.view().totalTokens, 2049 * 5 + 8);
			await pending();
			const finished = f.view();
			assert.equal(finished.totalTokens, 2049 * 5 + 11);
			assert.equal(finished.providerUsd, 0.000002);
			assert.equal(finished.pending, 0);
			assert.equal(finished.missingCost, 0);
			assert.equal(finished.missingTokens, 0);
			assert.equal(finished.calls, 2051);
			assert.equal(decoded, 2);
		} finally { spy.mock.restore(); }
		assert.equal(budgetReport(f.dir, another, quote).calls, 1);
	} finally { database.close(); }
});
