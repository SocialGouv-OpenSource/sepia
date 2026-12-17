import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { Worker } from "node:worker_threads";
import { accountedAdapter, providerCalls, providerTotals } from "../supervisor/provider-accounting.ts";
import { providerAdapter } from "../supervisor/provider-process.ts";
import type { ModelAdapter, ModelOperation } from "../supervisor/model-channel.ts";

const marker = "SYNTHETIC_PRIVATE_METADATA";
const request = { model: "fixture/main", messages: [{ usage: { totalTokens: 123 }, content: marker }], maxTokens: 13 };
const usage = { input: 5, output: 2, cacheRead: 1, cacheWrite: 0, totalTokens: 8, cost: { total: 0.01, totalFromProvider: true } };
const done = { type: "done", message: { content: marker, usage: { ...usage, private: marker } } };
const start = { type: "start", message: { usage: { ...usage, output: 27, totalTokens: 33 } } };
const error = /SEPIA_PROVIDER_ACCOUNTING_REFUSED/;
function fixture() {
	const dir = mkdtempSync(join(tmpdir(), "provider-ledger-"));
	const folder = join(dir, "sepia/provider-usage-v1"), file = join(folder, "calls.sqlite");
	const session = randomUUID();
	const scope = { session, agent: null, task: null, model: request.model, role: "primary" as const };
	const rows = (after = 0) => providerCalls(dir, session, after);
	const invoke = (adapter: ModelAdapter, signal = new AbortController().signal) => accountedAdapter(dir, scope, adapter)(request, signal);
	return { dir, folder, file, session, scope, rows, invoke };
}
const sequence = (...items: unknown[]): ModelAdapter => () => ({
	events: (async function* () { yield* items; })(), settled: Promise.resolve(),
});
async function drain(op: ModelOperation) {
	const events: unknown[] = [];
	try { for await (const event of op.events) events.push(event); }
	finally { await op.settled; }
	return events;
}
function sql(file: string, command: string) {
	const db = new DatabaseSync(file);
	try { db.exec(command); } finally { db.close(); }
}

it("accounting admits before dispatch and publishes only a terminal receipt after native close", async () => {
	const f = fixture();
	assert.deepEqual(f.rows(), []);
	assert.equal(existsSync(f.folder), false);
	const native = Promise.withResolvers<void>(), sent = Promise.withResolvers<void>();
	const op = f.invoke(() => {
		const [row] = f.rows();
		assert.ok(row && row.state === "pending" && row.usage === null && row.endedAt === null);
		assert.equal(row.maxTokens, request.maxTokens);
		return { events: (async function* () { yield start; yield done; sent.resolve(); })(), settled: native.promise };
	});
	const it = op.events[Symbol.asyncIterator]();
	assert.deepEqual((await it.next()).value, start);
	const terminal = it.next();
	await sent.promise;
	await new Promise<void>((resume) => setImmediate(resume));
	assert.equal(f.rows()[0]!.state, "pending");
	native.resolve();
	assert.deepEqual((await terminal).value, done);
	assert.equal((await it.next()).done, true);
	await op.settled;
	const rows = f.rows();
	assert.equal(rows.length, 1);
	const [row] = rows;
	assert.ok(row && row.state === "completed" && row.startedAt > 0 && row.endedAt && row.endedAt >= row.startedAt);
	assert.deepEqual(row.usage, { ...usage, cost: { source: "provider", usd: 0.01 } });
	assert.equal(statSync(f.folder).mode & 0o777, 0o700);
	assert.equal(statSync(f.file).mode & 0o777, 0o600);
	assert.ok(!readFileSync(f.file).includes(marker));
});

it("accounting never trusts partial output or mistakes a failed attempt for success", async () => {
	const f = fixture();
	assert.throws(() => f.invoke(() => { throw new Error(marker); }), error);
	await drain(f.invoke(sequence(start)));
	const native = Promise.withResolvers<void>(), sent = Promise.withResolvers<void>();
	const failed = f.invoke(() => ({ events: (async function* () { yield done; sent.resolve(); })(), settled: native.promise }));
	const observed = assert.rejects(drain(failed), error);
	await sent.promise;
	native.reject(new Error(marker));
	await observed;
	await assert.rejects(drain(f.invoke(sequence(done, done))), error);
	const cancel = new AbortController();
	const abandoned = f.invoke(sequence(start, done), cancel.signal);
	for await (const _ of abandoned.events) { cancel.abort(); break; }
	await abandoned.settled;
	await drain(f.invoke(sequence({ type: "done", message: {} })));
	const rows = f.rows();
	assert.deepEqual(rows.map((r) => r.state), [...Array(5).fill("uncertain"), "completed"]);
	assert.deepEqual(rows.map((r) => r.usage?.totalTokens ?? null), [null, null, 8, 8, null, null]);
	assert.ok(!readFileSync(f.file).includes(marker));
});

it("accounting excludes invalid routing, cancelled admissions and provider preflight", () => {
	const f = fixture();
	let dispatched = 0;
	const account = (adapter: ModelAdapter) => accountedAdapter(f.dir, f.scope, adapter);
	const forbidden: ModelAdapter = () => { dispatched++; throw new Error(marker); };
	const signal = new AbortController().signal;
	assert.throws(() => account(forbidden)(request, AbortSignal.abort()), error);
	assert.throws(() => account(forbidden)({ ...request, model: "other/route" }, signal), error);
	for (const maxTokens of [-1, 0, 0.5, 1_000_001]) assert.throws(() => account(forbidden)({ ...request, maxTokens }, signal), error);
	for (const changed of [{ session: marker }, { agent: marker, role: "delegate" as const }, { agent: randomUUID() }, { role: "delegate" as const }, { task: "task-" + "0".repeat(59) }, { agent: randomUUID(), role: "delegate" as const, task: marker }, { model: marker }]) {
		const scope = { ...f.scope, ...changed };
		assert.throws(() => accountedAdapter(f.dir, scope, forbidden)({ ...request, model: scope.model }, signal), error);
	}
	let wrapped = 0;
	const real = providerAdapter({
		model: { provider: "fixture", id: "main", name: "Synthetic", api: "openai-completions", baseUrl: "https://synthetic.invalid", maxTokens: 12, contextWindow: 256, reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
		apiKey: marker,
	}, { requestBytes: 1, responseBytes: 512, frameBytes: 256, requestMs: 100 }, undefined,
	() => { wrapped++; return account(forbidden); });
	assert.throws(() => real(request, signal), /SEPIA_PROVIDER_REFUSED/);
	assert.throws(() => real({ ...request, messages: ["x".repeat(66000)], maxTokens: 1 }, signal), /SEPIA_PROVIDER_REFUSED/);
	assert.equal(wrapped, 0);
	assert.throws(() => real({ ...request, maxTokens: 1 }, signal), error);
	assert.equal(wrapped, 1);
	assert.throws(() => real({ ...request, maxTokens: 1 }, signal, () => false), error);
	assert.equal(dispatched, 1);
	assert.equal(f.rows().length, 1);
});

it("accounting isolates session pages without hiding interrupted admissions", async () => {
	const f = fixture();
	const unfinished = f.invoke(sequence(done));
	await unfinished.settled; // settlement without a consumed terminal is no receipt
	const other = randomUUID();
	await drain(accountedAdapter(f.dir, { ...f.scope, session: other }, sequence(done))(request, AbortSignal.timeout(1000)));
	for (let n = 0; n < 257; n++) await drain(f.invoke(sequence(done)));
	assert.equal(providerCalls(f.dir, other).length, 1);
	assert.equal(providerTotals(f.dir, f.session).calls, 258);
	const page = f.rows(), rest = f.rows(page.at(-1)!.id);
	assert.equal(page.length, 256);
	assert.equal(rest.length, 2);
	const all = [...page, ...rest];
	assert.equal(all[0]!.state, "pending");
	assert.ok(all.every((row, i) => row.session === f.session && (i === 0 || row.id > all[i - 1]!.id)));
	assert.deepEqual(f.rows(rest[1]!.id), []);
	for (const cursor of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => f.rows(cursor), error);
	assert.throws(() => providerCalls(f.dir, marker), error);
});

it("accounting recovers virgin files and serializes simultaneous first writers", async () => {
	const f = fixture();
	mkdirSync(f.folder, { recursive: true, mode: 0o700 });
	writeFileSync(f.file, "", { mode: 0o600 });
	await drain(f.invoke(sequence(done)));
	assert.equal(f.rows()[0]!.state, "completed");
	const g = fixture();
	const source = [
		'const { workerData, parentPort } = require("node:worker_threads");',
		'import(workerData.url).then(async ({accountedAdapter}) => {',
		' parentPort.postMessage("ready");',
		' const gate = new Int32Array(workerData.gate); Atomics.wait(gate, 0, 0, 5000);',
		' const adapter = accountedAdapter(workerData.dir, workerData.scope, () => ({ events: (async function*(){yield {type:"done"}})(), settled: Promise.resolve() }));',
		' const operation = adapter(workerData.request, new AbortController().signal);',
		' for await (const event of operation.events) {} await operation.settled;',
		'});',
	].join("\n");
	const gate = new Int32Array(new SharedArrayBuffer(4));
	const workers = [0, 1].map(() => new Worker(source, { eval: true, workerData: {
		url: new URL("../supervisor/provider-accounting.ts", import.meta.url).href, gate: gate.buffer, dir: g.dir, scope: g.scope, request,
	} }));
	const exits = workers.map((worker) => new Promise<number>((resolve) => worker.once("exit", resolve)));
	try {
		await Promise.all(workers.map((worker) => new Promise<void>((resolve, reject) => {
			worker.once("message", () => resolve()); worker.once("error", reject);
		})));
		Atomics.store(gate, 0, 1); Atomics.notify(gate, 0);
		assert.deepEqual(await Promise.all(exits), [0, 0]);
		assert.deepEqual(g.rows().map((r) => [r.id, r.state]), [[1, "completed"], [2, "completed"]]);
	} finally { await Promise.all(workers.map((worker) => worker.terminate())); }
});


it("accounting totals keep missing usage separate from zero and mix only known prices", async () => {
	const f = fixture();
	const totals = () => providerTotals(f.dir, f.session);
	assert.equal(totals().usageComplete, false);
	assert.equal(totals().costUsd, null);
	assert.throws(() => providerTotals(f.dir, marker), error);
	const record = (usage: unknown) => drain(f.invoke(sequence({ type: "done", message: { usage } })));
	await record({ ...usage, cost: { total: 0, totalFromProvider: true } });
	assert.equal(totals().costSource, "provider");
	assert.equal(totals().costUsd, 0);
	assert.ok(totals().usageComplete);
	await record(usage);
	await record({ ...usage, cost: { total: 0.02 } });
	assert.deepEqual(totals(), {
		calls: 3, pending: 0, uncertain: 0, missingTokens: 0, missingCost: 0, usageComplete: true,
		inputTokens: 15, outputTokens: 6, cacheReadTokens: 3, cacheWriteTokens: 0, totalTokens: 24,
		providerUsd: 0.01, estimatedUsd: 0.02, costUsd: 0.03, costSource: "mixed",
	});
	await record({ ...usage, cost: undefined });
	assert.equal(totals().usageComplete, false);
	await record({ ...usage, totalTokens: 0, input: 0, output: 0, cacheRead: 0 });
	await record(undefined);
	await drain(f.invoke(sequence(start)));
	await f.invoke(sequence(done)).settled;
	assert.deepEqual(totals(), {
		calls: 8, pending: 1, uncertain: 1, missingTokens: 4, missingCost: 4, usageComplete: false,
		inputTokens: 20, outputTokens: 8, cacheReadTokens: 4, cacheWriteTokens: 0, totalTokens: 32,
		providerUsd: 0.02, estimatedUsd: 0.02, costUsd: 0.04, costSource: "mixed",
	});
	const other = fixture();
	await drain(other.invoke(sequence({ type: "done", message: { usage: { ...usage, cost: { total: 1 } } } })));
	assert.equal(providerTotals(other.dir, other.session).costSource, "catalog");
});

it("accounting refuses silent aggregate overflow", async () => {
	for (const counters of [
		{ input: Number.MAX_SAFE_INTEGER, output: 0, cacheRead: 0, totalTokens: Number.MAX_SAFE_INTEGER },
		{ cost: { total: Number.MAX_VALUE } },
	]) {
		const f = fixture();
		for (let i = 0; i < 2; i++) await drain(f.invoke(sequence({ type: "done", message: { usage: { ...usage, ...counters } } })));
		assert.throws(() => providerTotals(f.dir, f.session), error);
	}
});

it("accounting refuses unsafe files and foreign schemas before dispatch", async () => {
	// Reading receipts bypasses the policy file's independent ancestor
	// checks. Exercise the ledger check itself on an otherwise valid store.
	const readable = fixture();
	await drain(readable.invoke(sequence(done)));
	assert.equal(readable.rows().length, 1);
	for (const parent of [readable.dir, join(readable.dir, "sepia")]) {
		chmodSync(parent, 0o770);
		try { assert.throws(() => readable.rows(), error); }
		finally { chmodSync(parent, 0o700); }
		assert.equal(readable.rows().length, 1);
	}

	// Keep a real SQLite header and page count. A sparse zero file alone
	// also fails inside SQLite and would conceal a missing host size check.
	const oversized = fixture();
	await drain(oversized.invoke(sequence(done)));
	truncateSync(oversized.file, (64 << 20) + 1);
	assert.throws(() => oversized.rows(), error);
	const cases: Array<(f: ReturnType<typeof fixture>) => void> = [
		(f) => chmodSync(f.folder, 0o755),
		(f) => chmodSync(join(f.dir, "sepia"), 0o777),
		(f) => symlinkSync(join(f.dir, "absent"), f.file),
		(f) => writeFileSync(f.file, "", { mode: 0o644 }),
		(f) => { writeFileSync(f.file, "", { mode: 0o600 }); linkSync(f.file, f.file + ".alias"); },
		(f) => symlinkSync(f.dir, f.file + "-journal"),
		(f) => writeFileSync(f.file + "-wal", "", { mode: 0o600 }),
		(f) => writeFileSync(f.file + "-shm", "", { mode: 0o600 }),
		(f) => writeFileSync(f.file + "-journal", "", { mode: 0o600 }),
		(f) => { sql(f.file, "CREATE TABLE foreign_table(x)"); chmodSync(f.file, 0o600); },
		(f) => { sql(f.file, "CREATE TABLE x(y); DROP TABLE x"); chmodSync(f.file, 0o600); },
		(f) => { sql(f.file, "PRAGMA page_size=8192; VACUUM"); chmodSync(f.file, 0o600); },
	];
	for (const poison of cases) {
		const f = fixture();
		mkdirSync(f.folder, { recursive: true, mode: 0o700 });
		poison(f);
		let invoked = false;
		assert.throws(() => f.invoke(() => { invoked = true; throw new Error(marker); }), error);
		assert.equal(invoked, false);
	}
});

it("accounting retries only receipt publication and leaves durable uncertainty on persistent failure", async (t) => {
	for (const fault of ["busy", "lost ack", "persistent"]) {
		const f = fixture();
		let dispatches = 0, commits = 0;
		const op = f.invoke((request, signal) => {
			dispatches++;
			return sequence(done)(request, signal);
		});
		const original = DatabaseSync.prototype.exec;
		const exec = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, statement: string) {
			if (statement === "COMMIT") {
				commits++;
				if (fault === "persistent" || (fault === "busy" && commits === 1)) throw new Error(marker);
			}
			original.call(this, statement);
			if (statement === "COMMIT" && fault === "lost ack" && commits === 1) throw new Error(marker);
		});
		try {
			if (fault === "persistent") await assert.rejects(drain(op), error);
			else await drain(op);
		} finally { exec.mock.restore(); }
		assert.equal(commits, 2);
		assert.equal(dispatches, 1);
		const rows = f.rows();
		assert.equal(rows.length, 1);
		assert.equal(rows[0]!.state, fault === "persistent" ? "pending" : "completed");
		assert.equal(rows[0]!.usage?.totalTokens ?? null, fault === "persistent" ? null : 8);
	}
});

it("accounting never overwrites a different attempt or already settled receipt", async () => {
	for (const update of ["attempt='another'", "state='uncertain',endedAt=1"]) {
		const f = fixture(), op = f.invoke(sequence(done));
		sql(f.file, "UPDATE calls SET " + update);
		await assert.rejects(drain(op), error);
		assert.equal(f.rows()[0]!.usage, null);
	}
	const g = fixture();
	const prior = g.invoke(sequence(done)), current = g.invoke(sequence(done));
	await drain(current);
	assert.deepEqual(g.rows().map((row) => row.state), ["pending", "completed"]);
	await drain(prior);
	assert.deepEqual(g.rows().map((row) => row.state), ["completed", "completed"]);
});

it("accounting validates persisted receipts before handing them to the host", async () => {
	for (const update of ["state='other'", "startedAt=-1", "endedAt=NULL", "state='pending'", "model='bad'", "usage='{}'", "usage='1'", "usage=json_set(usage,'$.extra',1)", "usage=json_set(usage,'$.cost.source','other')"]) {
		const f = fixture();
		await drain(f.invoke(sequence(done)));
		sql(f.file, "UPDATE calls SET " + update);
		assert.throws(() => f.rows(), error);
	}
});
