import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { Worker } from "node:worker_threads";
import { accountedAdapter, providerBudget, providerCalls, legacyProviderCutover, migrateStoppedProviders } from "../supervisor/provider-accounting.ts";
import type { ModelAdapter, ModelOperation } from "../supervisor/model-channel.ts";
import { emptyBalance, validateBalance } from "../supervisor/provider-balance.ts";

const tariff = { contextWindow: 80, maxTokens: 20, cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1 } };
const unpriced = { ...tariff, cost: { ...tariff.cost, input: 0 } };
const full = { tokens: 100, microUsd: 200 };
const zero = { tokens: 0, microUsd: 0 };
const exhausted = /SEPIA_PROVIDER_BUDGET_REFUSED/;
const invalid = /SEPIA_PROVIDER_ACCOUNTING_REFUSED/;
const request = { model: "fixture/one", messages: ["private"], maxTokens: 1 };
const receipt = (totalTokens = 10, dollars = 0.000015, reported = true) => ({
	input: totalTokens, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens,
	cost: { total: dollars, totalFromProvider: reported },
});
const ok = (usage: unknown): ModelAdapter => () => ({
	events: (async function* () { yield { type: "done", message: { usage } }; })(), settled: Promise.resolve(),
});
async function consume(op: ModelOperation) {
	try { for await (const _ of op.events) { /* exhaust the stream */ } }
	finally { await op.settled; }
}
function fixture(settings?: object) {
	const dir = mkdtempSync(join(tmpdir(), "team-budget-"));
	mkdirSync(join(dir, "sepia"), { mode: 0o700 });
	const file = join(dir, "sepia/provider-budget.json");
	const database = join(dir, "sepia/provider-usage-v1/calls.sqlite");
	const configure = (limits: object) => writeFileSync(file, JSON.stringify({ version: 1, ...limits }), { mode: 0o600 });
	if (settings) configure(settings);
	const session = randomUUID();
	const scope = { session, agent: null, task: null, role: "primary" as const, model: request.model };
	let dispatched = 0;
	function start(adapter = ok(receipt()), rate: typeof tariff | undefined = tariff, otherSession = session) {
		const run = accountedAdapter(dir, { ...scope, session: otherSession }, (r, s) => {
			dispatched++;
			return adapter(r, s);
		}, rate);
		return run(request, new AbortController().signal);
	}
	const sql = (statement: string) => {
		const db = new DatabaseSync(database);
		try { db.exec(statement); } finally { db.close(); }
	};
	return { dir, file, session, scope, sql, start, configure, dispatched: () => dispatched,
		rows: () => providerCalls(dir, session), view: () => providerBudget(dir, session) };
}

it("team budget debits both ceilings before dispatch and only releases confirmed usage", async () => {
	const f = fixture({ maxTokens: 110, maxMicroUsd: 215 });
	assert.deepEqual(f.view().remaining, { tokens: 110, microUsd: 215 });
	const first = f.start((r, s) => {
		assert.deepEqual(f.view().held, full);
		assert.deepEqual(f.view().remaining, { tokens: 10, microUsd: 15 });
		assert.deepEqual(f.rows()[0]!.reservation, full);
		return ok(receipt())(r, s);
	});
	assert.throws(() => f.start(), exhausted);
	assert.equal(f.dispatched(), 1);
	await consume(first);
	assert.deepEqual(f.view().committed, { tokens: 10, microUsd: 15 });
	assert.deepEqual(f.view().remaining, full);
	const second = f.start();
	assert.deepEqual(f.view().remaining, zero);
	await consume(second);
	assert.deepEqual(f.view().held, zero);
	assert.deepEqual(f.view().committed, { tokens: 20, microUsd: 30 });
	assert.throws(() => f.start(), exhausted);
	assert.equal(f.rows().length, 2);
	assert.equal(f.dispatched(), 2);
	await consume(f.start(ok(receipt()), tariff, randomUUID()));
	assert.equal(f.rows().length, 2);
});

it("team budget rejects unpriced monetary calls and honors independent exact caps", async () => {
	for (const [settings, rate] of [
		[{ maxTokens: 99 }, tariff], [{ maxMicroUsd: 199 }, tariff], [{ maxMicroUsd: 0 }, tariff],
		[{ maxTokens: 0 }, unpriced], [{ maxMicroUsd: 500 }, unpriced],
	] as const) {
		const f = fixture(settings);
		assert.throws(() => f.start(ok(receipt()), rate), exhausted);
		assert.deepEqual(f.rows(), []);
		assert.equal(f.dispatched(), 0);
	}
	const f = fixture({ maxTokens: 100 });
	await consume(f.start(ok(undefined), unpriced));
	assert.equal(f.view().unknownCost, 1);
	assert.equal(f.view().unknownTokens, 0);
	assert.equal(f.view().held.tokens, 100);
	assert.equal(f.view().remaining.microUsd, null);
	assert.throws(() => f.start(), exhausted);
	const g = fixture({ maxMicroUsd: 200 });
	await consume(g.start(ok(receipt(10, 0))));
	assert.deepEqual(g.view().remaining, { tokens: null, microUsd: 200 });
	assert.throws(() => accountedAdapter(g.dir, g.scope, ok(receipt()))(request, AbortSignal.timeout(1000)), exhausted);
});

it("team budget keeps estimates, unknowns, interruptions and orphaned reservations", async () => {
	const f = fixture({ maxTokens: 1000, maxMicroUsd: 1000 });
	await consume(f.start(ok(receipt(7, 0.00001, false))));
	assert.deepEqual(f.view().held, { tokens: 0, microUsd: 200 });
	await consume(f.start(ok(undefined)));
	assert.throws(() => f.start(() => { throw new Error("unavailable"); }), invalid);
	await f.start().settled; // Abandoned before the owner can observe the terminal.
	const failed = f.start(() => ({
		events: (async function* () { yield { type: "done", message: { usage: receipt() } }; throw new Error("late"); })(),
		settled: Promise.resolve(),
	}));
	await assert.rejects(consume(failed));
	assert.deepEqual(f.rows().map((row) => row.state), ["completed", "completed", "uncertain", "pending", "uncertain"]);
	assert.deepEqual(f.view().held, { tokens: 400, microUsd: 1000 });
	assert.deepEqual(f.view().committed, { tokens: 7, microUsd: 0 });
	assert.deepEqual(f.view().remaining, { tokens: 593, microUsd: 0 });
	assert.throws(() => f.start(), exhausted);
	assert.equal(f.dispatched(), 5);
});

it("team budget pins tighter operator limits even after a refused first call or file removal", async () => {
	const f = fixture({ maxTokens: 99 });
	assert.throws(() => f.start(), exhausted);
	unlinkSync(f.file);
	assert.throws(() => f.start(), exhausted);
	f.configure({ maxTokens: 500, maxMicroUsd: 10 });
	assert.throws(() => f.start(), exhausted);
	assert.deepEqual(f.view().limits, { maxTokens: 99, maxMicroUsd: 10 });
	f.configure({ maxTokens: 1, maxMicroUsd: 900 });
	assert.throws(() => f.start(), exhausted);
	unlinkSync(f.file);
	assert.deepEqual(f.view().limits, { maxTokens: 1, maxMicroUsd: 10 });
	assert.equal(f.dispatched(), 0);
	await consume(f.start(ok(receipt()), tariff, randomUUID()));
	assert.throws(() => providerBudget(f.dir, "not-a-session"), invalid);
});

it("team budget imports prior admissions including running calls when limits first appear", async () => {
	const f = fixture();
	const active = f.start();
	await consume(f.start(ok(receipt(15, 0.000002))));
	f.configure({ maxTokens: 214 });
	assert.throws(() => f.start(), exhausted);
	assert.deepEqual(f.view().remaining, { tokens: 99, microUsd: null });
	await consume(active);
	assert.equal(f.view().remaining.tokens, 189);
	assert.deepEqual(f.view().committed, { tokens: 25, microUsd: 17 });
	await consume(f.start());
	assert.equal(f.view().calls, 3);
});

it("team budget freezes an exceeded reservation and retains the larger observed exposure", async () => {
	for (const reported of [true, false]) {
		const f = fixture({ maxMicroUsd: 5000 });
		await consume(f.start(ok(receipt(12, 0.0002001, reported))));
		const b = f.view();
		assert.equal(b.overruns, 1);
		assert.equal(b.costOverruns, 1);
		assert.equal(b.tokenOverruns, 0);
		assert.equal((reported ? b.committed : b.held).microUsd, 201);
		assert.equal(b.remaining.microUsd, 0);
		assert.throws(() => f.start(), exhausted);
	}
	const g = fixture({ maxTokens: 5000, maxMicroUsd: 5000 });
	await assert.rejects(consume(g.start(() => ({
		events: (async function* () { yield { type: "done", message: { usage: receipt(120, 0.0003) } }; throw new Error("late"); })(),
		settled: Promise.resolve(),
	}))));
	assert.deepEqual(g.view().held, { tokens: 120, microUsd: 300 });
	assert.equal(g.view().overruns, 1);
	assert.equal(g.view().tokenOverruns, 1);
	assert.equal(g.view().costOverruns, 1);
	assert.deepEqual(g.view().remaining, zero);
	assert.throws(() => g.start(), exhausted);
});

it("team budget reconciles concurrent settlements exactly once even after a lost commit reply", async (t) => {
	const f = fixture({ maxTokens: 200, maxMicroUsd: 400 });
	const first = f.start(), second = f.start(ok(receipt(8, 0.000009)));
	assert.throws(() => f.start(), exhausted);
	await consume(second);
	const original = DatabaseSync.prototype.exec;
	let lost = false;
	const exec = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, statement: string) {
		original.call(this, statement);
		if (!lost && statement === "COMMIT") { lost = true; throw new Error("ack"); }
	});
	try { await consume(first); } finally { exec.mock.restore(); }
	assert.ok(lost);
	assert.deepEqual(f.view().committed, { tokens: 18, microUsd: 24 });
	assert.deepEqual(f.view().held, zero);
	assert.equal(f.dispatched(), 2);
});

it("team budget isolates unsafe spend or aggregate counters without losing receipts", async () => {
	const f = fixture({ maxTokens: 110 });
	await consume(f.start(ok(receipt(10, Number.MAX_VALUE))));
	assert.equal(f.rows()[0]!.state, "completed");
	assert.equal(f.view().costOverflow, true);
	assert.equal(f.view().remaining.tokens, 100);
	await consume(f.start());
	f.configure({ maxMicroUsd: 5000 });
	assert.equal(f.view().remaining.microUsd, 0);
	assert.throws(() => f.start(), exhausted);
	const g = fixture({ maxMicroUsd: 300 });
	await consume(g.start(ok(receipt(Number.MAX_SAFE_INTEGER))));
	await consume(g.start());
	assert.equal(g.view().tokenOverflow, true);
	assert.equal(g.view().remaining.microUsd, 270);
	assert.equal(g.rows()[1]!.state, "completed");
	const h = fixture({ maxTokens: 2000 });
	for (let i = 0; i < 2; i++) await consume(h.start(ok(receipt(10, 5e9))));
	assert.equal(h.view().costOverflow, true);
	assert.equal(h.view().remaining.tokens, 1980);
});

it("team budget refuses broken balances or a mismatched last admission", async () => {
	for (const change of [{ calls: -1 }, { unknownCost: 1 }, { unknownTokens: 1 }, { overruns: 1 }, { costOverflow: 1 },
		{ limits: { maxTokens: -1, maxMicroUsd: null } }, { limits: { maxTokens: null, maxMicroUsd: 1.5 } },
		{ held: { tokens: -1, microUsd: 0 } }]) {
		assert.throws(() => validateBalance({ ...emptyBalance(), ...change } as ReturnType<typeof emptyBalance>));
	}
	for (const update of ["throughId=17", "payload='{}'", "payload=replace(payload,'maxTokens\":200','maxTokens\":-10')"]) {
		const f = fixture({ maxTokens: 200 });
		await consume(f.start());
		f.sql("UPDATE budgets SET " + update);
		assert.throws(() => f.start(), invalid);
		assert.equal(f.dispatched(), 1);
	}
	const f = fixture();
	await consume(f.start());
	for (const update of ["reservedTokens=0", "reservedTokens=NULL", "reservedTokens=1,reservedMicroUsd=-4"]) {
		f.sql("UPDATE calls SET " + update);
		assert.throws(() => f.rows(), invalid);
	}
});

const legacy = "CREATE TABLE calls(id INTEGER PRIMARY KEY, attempt TEXT NOT NULL, session TEXT NOT NULL, agent TEXT, task TEXT, model TEXT NOT NULL, role TEXT NOT NULL, maxTokens INTEGER NOT NULL, startedAt INTEGER NOT NULL, endedAt INTEGER, state TEXT NOT NULL, usage TEXT NOT NULL) STRICT;CREATE INDEX by_session ON calls(session,id);";
function oldSession(pending: boolean) {
	const f = fixture({ maxTokens: 110, maxMicroUsd: 215 });
	mkdirSync(join(f.dir, "sepia/provider-usage-v1"), { mode: 0o700 });
	writeFileSync(join(f.dir, "sepia/provider-usage-v1/calls.sqlite"), "", { mode: 0o600 });
	const value = JSON.stringify({ ...receipt(), cost: { source: "provider", usd: 0.000015 } });
	f.sql(legacy + "INSERT INTO calls VALUES (1,'old','" + f.session +
		"',NULL,NULL,'fixture/one','primary',1,1," + (pending ? "NULL,'pending','null'" : "2,'completed','" + value + "'") + ")");
	return f;
}

it("team budget preserves legacy observations and charges on the first write", async () => {
	const f = oldSession(false);
	const before = f.rows()[0]!;
	assert.equal(before.reservation, null);
	assert.deepEqual(f.view().remaining, full);
	await consume(f.start());
	assert.deepEqual(f.rows()[0], before);
	assert.deepEqual(f.rows()[1]!.reservation, full);
	assert.deepEqual(f.view().committed, { tokens: 20, microUsd: 30 });
	assert.throws(() => f.start(), exhausted);
	const g = oldSession(true);
	assert.deepEqual(g.view().remaining, zero);
	assert.throws(() => g.start(), invalid);
	assert.throws(() => g.start(ok(receipt()), tariff, randomUUID()), invalid);
	assert.equal(g.rows()[0]!.state, "pending");
	assert.equal(g.dispatched(), 0);
	// The old controller can still publish its final observation.
	g.sql("UPDATE calls SET state='uncertain',endedAt=2");
	assert.throws(() => g.start(), exhausted);
	assert.equal(g.view().unknownTokens, 1);
	assert.equal(g.view().unknownCost, 1);
	await consume(g.start(ok(receipt()), tariff, randomUUID()));
});

it("team budget requires explicit offline confirmation to carry orphaned legacy holds forward", async () => {
	const f = oldSession(true);
	const review = legacyProviderCutover(f.dir);
	assert.deepEqual(review, { pending: 1, lastId: 1 });
	const approval = { ...review, ownersStopped: true as const };
	assert.throws(() => migrateStoppedProviders(f.dir, { ...approval, ownersStopped: false as any }), invalid);
	assert.throws(() => migrateStoppedProviders(f.dir, { ...approval, lastId: 2 }), invalid);
	assert.throws(() => migrateStoppedProviders(f.dir, { ...approval, pending: 2 }), invalid);
	assert.deepEqual(legacyProviderCutover(f.dir), review);
	migrateStoppedProviders(f.dir, approval);
	assert.equal(legacyProviderCutover(f.dir), null);
	assert.throws(() => migrateStoppedProviders(f.dir, approval), invalid);
	assert.equal(f.rows()[0]!.state, "pending");
	assert.deepEqual(f.view().remaining, zero);
	assert.throws(() => f.start(), exhausted);
	await consume(f.start(ok(receipt()), tariff, randomUUID()));
	assert.equal(f.rows().length, 1);
});

it("team budget serializes independent controllers competing for one remaining admission", { timeout: 15000 }, async () => {
	const f = fixture({ maxMicroUsd: 200 });
	const source = [
		'const { workerData: w, parentPort: port } = require("node:worker_threads");',
		'import(w.url).then(({accountedAdapter}) => {',
		' const invoke = accountedAdapter(w.dir, w.scope, () => {',
		'  Atomics.add(w.gate, 1, 1); return { events: (async function*(){})(), settled: Promise.resolve() };',
		' }, w.tariff);',
		' port.postMessage("ready"); Atomics.wait(w.gate, 0, 0, 5000);',
		' try { invoke(w.request, new AbortController().signal); port.postMessage("winner"); }',
		' catch (e) { port.postMessage(e.message); }',
		'});',
	].join("\n");
	const gate = new Int32Array(new SharedArrayBuffer(8));
	const workers = [0, 1].map((n) => new Worker(source, { eval: true, workerData: {
		url: new URL("../supervisor/provider-accounting.ts", import.meta.url).href, gate, dir: f.dir, request, tariff,
		scope: { ...f.scope, role: "delegate", agent: randomUUID(), task: "task-" + String(n).repeat(59) },
	} }));
	const next = (worker: Worker) => new Promise<string>((resolve, reject) => {
		worker.once("message", resolve); worker.once("error", reject);
	});
	try {
		assert.deepEqual(await Promise.all(workers.map(next)), ["ready", "ready"]);
		const outcomes = Promise.all(workers.map(next));
		Atomics.store(gate, 0, 1); Atomics.notify(gate, 0);
		assert.deepEqual((await outcomes).sort(), ["SEPIA_PROVIDER_BUDGET_REFUSED", "winner"]);
		assert.equal(Atomics.load(gate, 1), 1);
	} finally { await Promise.all(workers.map((worker) => worker.terminate())); }
	assert.equal(f.rows().length, 1);
	assert.deepEqual(f.view().held, full);
	assert.throws(() => f.start(), exhausted);
});
