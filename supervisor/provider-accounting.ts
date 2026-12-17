/** Host ledger for strict broker admissions. No worker message, provider
 * authority, lease handle or transcript is a storage or attribution input. */
import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isModelReference } from "../extensions/shared/profiles.ts";
import type { ModelAdapter, ModelOperation } from "./model-channel.ts";
import { providerUsage, type Usage } from "./provider-usage.ts";
import { readProviderLimits, reserveProvider, type Limits, type Reservation, type Tariff } from "./provider-budget.ts";
import { budgetView, emptyBalance, reconcile, reserve, validateBalance, type Balance } from "./provider-balance.ts";

type Attribution = {
	session: string;
	agent: string | null;
	task: string | null;
	model: string;
	role: "primary" | "classifier" | "delegate";
};
export type ProviderCall = Attribution & {
	id: number;
	maxTokens: number;
	startedAt: number;
	endedAt: number | null;
	state: "pending" | "completed" | "uncertain";
	usage: Usage | null;
	reservation: Reservation | null;
};

const table = "CREATE TABLE calls(id INTEGER PRIMARY KEY, attempt TEXT NOT NULL, session TEXT NOT NULL, agent TEXT, task TEXT, model TEXT NOT NULL, role TEXT NOT NULL, maxTokens INTEGER NOT NULL, startedAt INTEGER NOT NULL, endedAt INTEGER, state TEXT NOT NULL, usage TEXT NOT NULL) STRICT";
const currentTable = table.replace(") STRICT", ", reservedTokens INTEGER, reservedMicroUsd INTEGER) STRICT");
const budgets = "CREATE TABLE budgets(session TEXT PRIMARY KEY, throughId INTEGER NOT NULL, payload TEXT NOT NULL) STRICT, WITHOUT ROWID";
const index = "CREATE INDEX by_session ON calls(session,id)";
const pages = 16384;
const refused = (): never => { throw new Error("SEPIA_PROVIDER_ACCOUNTING_REFUSED"); };
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
function validate(a: Attribution, maxTokens: number) {
	if (!uuid(a.session) || !isModelReference(a.model) || !positive(maxTokens) || maxTokens > 1_000_000) refused();
	if (a.agent !== null && !uuid(a.agent)) refused();
	if (a.task !== null && (!a.agent || typeof a.task !== "string" || !/^task-[a-f0-9]{59}$/.test(a.task))) refused();
	if (a.role !== "classifier" && a.role !== (a.agent ? "delegate" : "primary")) refused();
}

function checkFile(path: string) {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (stat && (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() ||
		(stat.mode & 0o077) !== 0 || stat.size > pages * 4096)) refused();
	return stat;
}

// Separate SQLite connections so that concurrent CLI/GUI controllers share
// one admission order. No transaction or descriptor spans a provider await.
function ledger<T>(agentDirectory: string, access: "read" | "admit" | "finish" | "migrate", run: (db: DatabaseSync, legacy: boolean) => T): T | undefined {
	const read = access === "read";
	const held: number[] = [];
	let db: DatabaseSync | undefined;
	try {
		try {
			let path = agentDirectory;
			for (const name of ["", "sepia", "provider-usage-v1"]) {
				if (name) path = join("/proc/self/fd", String(held.at(-1)), name);
				if (!lstatSync(path, { throwIfNoEntry: false })) {
					if (read) return undefined;
					if (!name || access !== "admit") return refused();
					try { mkdirSync(path, { mode: 0o700 }); }
					catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
				}
				const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
				held.push(fd);
				const stat = fstatSync(fd);
				if (stat.uid !== process.getuid?.() || (stat.mode & 0o022) !== 0 ||
					(name === "provider-usage-v1" && (stat.mode & 0o777) !== 0o700)) return refused();
			}
			const file = join("/proc/self/fd", String(held.at(-1)), "calls.sqlite");
			let before = checkFile(file);
			const journal = checkFile(file + "-journal");
			if (checkFile(file + "-wal") || checkFile(file + "-shm") || (!before && journal)) return refused();
			if (!before && read) return undefined;
			if (!before && access !== "admit") return refused();
			if (!before) {
				try { closeSync(openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)); }
				catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
				before = checkFile(file);
				if (!before) return refused();
			}
			db = new DatabaseSync(file, { timeout: 250, readOnly: read });
			const after = checkFile(file);
			if (!after || before.dev !== after.dev || before.ino !== after.ino) return refused();
			db.exec("PRAGMA trusted_schema=OFF");
			if (read) db.exec("PRAGMA query_only=ON; BEGIN");
			else db.exec("PRAGMA page_size=4096; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA max_page_count=" + pages + "; BEGIN IMMEDIATE");
			if (db.prepare("PRAGMA page_size").get()?.page_size !== 4096) return refused();
			const schema = db.prepare("SELECT sql FROM sqlite_schema ORDER BY name LIMIT 4").all();
			const fresh = schema.length === 0 && access === "admit" && checkFile(file)?.size === 0 && db.prepare("PRAGMA schema_version").get()?.schema_version === 0;
			let legacy = schema.length === 2 && schema[0]!.sql === index && schema[1]!.sql === table;
			if (fresh) db.exec(currentTable + ";" + index + ";" + budgets);
			else if (legacy && access === "admit") {
				// Old controllers require the exact COST-A schema to finish.
				// BEGIN IMMEDIATE excludes another admission during this check.
				if (db.prepare("SELECT 1 FROM calls WHERE state = 'pending' LIMIT 1").get()) return refused();
				upgrade(db);
				legacy = false;
			} else if (!legacy && (schema.length !== 3 || schema[0]!.sql !== budgets || schema[1]!.sql !== index || schema[2]!.sql !== currentTable)) return refused();
			const result = run(db, legacy);
			db.exec("COMMIT");
			if (access === "admit") for (const fd of held.toReversed()) fsyncSync(fd);
			return result;
		} finally {
			try {
				if (db) {
					try { if (db.isTransaction) db.exec("ROLLBACK"); }
					finally { db.close(); }
				}
			} finally { for (const fd of held) closeSync(fd); }
		}
	} catch { return refused(); }
}

type Cutover = { pending: number; lastId: number };

function cutover(db: DatabaseSync): Cutover {
	const row = db.prepare("SELECT count(*) AS pending, (SELECT max(id) FROM calls) AS lastId FROM calls WHERE state = 'pending'").get()!;
	if ((row.pending !== 0 && !positive(row.pending)) || (row.lastId !== null && !positive(row.lastId))) return refused();
	return { pending: row.pending, lastId: row.lastId ?? 0 };
}

function upgrade(db: DatabaseSync) {
	db.exec("ALTER TABLE calls ADD COLUMN reservedTokens INTEGER; ALTER TABLE calls ADD COLUMN reservedMicroUsd INTEGER;" + budgets);
}

/** Offline host operation for abandoned COST-A admissions. The operator must
 * first stop all old owners. Never callable over a model or worker channel. */
export function legacyProviderCutover(dir: string) {
	return ledger(dir, "read", (db, legacy) => legacy ? cutover(db) : null) ?? null;
}

export function migrateStoppedProviders(dir: string, confirmation: Cutover & { ownersStopped: true }) {
	ledger(dir, "migrate", (db, legacy) => {
		if (!legacy || confirmation.ownersStopped !== true) return refused();
		const actual = cutover(db);
		// Old owners append, then change pending to a terminal state once.
		// Reject both new calls and any settlement since the reviewed snapshot.
		if (!actual.pending || actual.pending !== confirmation.pending || actual.lastId !== confirmation.lastId) return refused();
		upgrade(db);
	});
}

function decode(raw: unknown): Usage | null {
	if (typeof raw !== "string" || raw.length > 512) return refused();
	const value = JSON.parse(raw);
	if (value === null) return null;
	const usage = providerUsage({ ...value, cost: { total: value.cost?.usd, totalFromProvider: value.cost?.source === "provider" } });
	if (!usage || JSON.stringify(usage) !== raw) return refused();
	return usage;
}

const columnsFor = (legacy: boolean) => "SELECT id,session,agent,task,model,role,maxTokens,startedAt,endedAt,state,usage," +
	(legacy ? "NULL AS reservedTokens,NULL AS reservedMicroUsd" : "reservedTokens,reservedMicroUsd") + " FROM calls WHERE session=?";
function receipt(row: Record<string, unknown>): ProviderCall {
	const { reservedTokens, reservedMicroUsd, ...rest } = row;
	const call = { ...rest, usage: decode(row.usage), reservation: reservation(reservedTokens, reservedMicroUsd) } as ProviderCall;
	validate(call, call.maxTokens);
	if (!positive(call.id) || !positive(call.startedAt)) return refused();
	if (call.state === "pending") {
		if (call.endedAt !== null || call.usage !== null) return refused();
	} else if (!positive(call.endedAt) || (call.state !== "completed" && call.state !== "uncertain")) return refused();
	return call;
}

/** One host-only page, in admission order. Re-read pending IDs after
 * settlement. An admission cursor alone does not track status changes. */
export function providerCalls(agentDirectory: string, session: string, after = 0): ProviderCall[] {
	if (!uuid(session) || !Number.isSafeInteger(after) || after < 0) return refused();
	return ledger(agentDirectory, "read", (db, legacy) => db.prepare(columnsFor(legacy) + " AND id>? ORDER BY id LIMIT 256")
		.all(session, after).map(receipt)) ?? [];
}

/** One consistent host snapshot, including calls still missing a receipt.
 * Numeric sums cover known fields only. An absent price has no source. */
export function providerTotals(agentDirectory: string, session: string) {
	if (!uuid(session)) return refused();
	const counts = { calls: 0, pending: 0, uncertain: 0, missingTokens: 0, missingCost: 0 };
	const tokens = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0 };
	const prices = { provider: 0, estimate: 0 };
	const sources = new Set<"provider" | "estimate">();
	ledger(agentDirectory, "read", (db, legacy) => {
		for (const row of db.prepare(columnsFor(legacy) + " ORDER BY id").iterate(session)) {
			const { state, usage } = receipt(row);
			counts.calls++;
			if (state !== "completed") counts[state]++;
			if (!usage?.totalTokens) counts.missingTokens++;
			else {
				tokens.inputTokens += usage.input;
				tokens.outputTokens += usage.output;
				tokens.cacheReadTokens += usage.cacheRead;
				tokens.cacheWriteTokens += usage.cacheWrite;
				tokens.totalTokens += usage.totalTokens;
				if (!Number.isSafeInteger(tokens.totalTokens)) return refused();
			}
			if (!usage?.cost) counts.missingCost++;
			else {
				sources.add(usage.cost.source);
				prices[usage.cost.source] += usage.cost.usd;
			}
		}
	});
	const sum = prices.provider + prices.estimate;
	if (!Number.isFinite(sum)) return refused();
	const costSource: "mixed" | "provider" | "catalog" | null = sources.size === 2 ? "mixed" :
		sources.has("provider") ? "provider" : sources.has("estimate") ? "catalog" : null;
	const usageComplete = counts.calls > 0 && !counts.pending && !counts.uncertain && !counts.missingTokens && !counts.missingCost;
	return {
		...counts, ...tokens, usageComplete, costSource, costUsd: costSource ? sum : null,
		providerUsd: sources.has("provider") ? prices.provider : null,
		estimatedUsd: sources.has("estimate") ? prices.estimate : null,
	};
}

const unbounded: Limits = { maxTokens: null, maxMicroUsd: null };
const limited = (limits: Limits) => limits.maxTokens !== null || limits.maxMicroUsd !== null;

function reservation(tokens: unknown, cost: unknown): Reservation | null {
	if (tokens === null && cost === null) return null;
	if (!positive(tokens) || (cost !== null && !positive(cost))) return refused();
	return { tokens, microUsd: cost };
}

// Import old receipts once on first activation, including pre-upgrade calls.
// Later admissions and settlements maintain the snapshot in the same commit.
function history(db: DatabaseSync, session: string, legacy: boolean) {
	const balance = emptyBalance();
	for (const row of db.prepare(columnsFor(legacy) + " ORDER BY id").iterate(session)) {
		const call = receipt(row);
		reserve(balance, unbounded, call.reservation);
		if (call.state !== "pending") reconcile(balance, call.reservation, call.state === "completed", call.usage);
	}
	return balance;
}

function latest(db: DatabaseSync, session: string) {
	const through = db.prepare("SELECT coalesce(max(id),0) AS n FROM calls WHERE session = ?").get(session)!.n;
	if (through !== 0 && !positive(through)) return refused();
	return through;
}

function cached(db: DatabaseSync, session: string): Balance | undefined {
	const row = db.prepare("SELECT throughId,payload FROM budgets WHERE session=?").get(session);
	if (!row) return undefined;
	if (row.throughId !== latest(db, session) || typeof row.payload !== "string" || row.payload.length !== 512) return refused();
	const b = validateBalance(JSON.parse(row.payload));
	if (!limited(b.limits) || b.calls > row.throughId || (b.calls === 0) !== (row.throughId === 0)) return refused();
	return b;
}

function save(db: DatabaseSync, session: string, balance: Balance) {
	const payload = JSON.stringify(validateBalance(balance));
	if (payload.length > 512) return refused();
	db.prepare("INSERT INTO budgets(session,throughId,payload) VALUES(?,?,?) ON CONFLICT(session) DO UPDATE SET throughId=excluded.throughId,payload=excluded.payload")
		.run(session, latest(db, session), payload.padEnd(512));
}

/** The host reads a consistent view of the entire strict session. */
export function providerBudget(dir: string, session: string) {
	if (!uuid(session)) return refused();
	const value = ledger(dir, "read", (db, legacy) => {
		const b = (!legacy && cached(db, session)) || history(db, session, legacy);
		return budgetView(b, readProviderLimits(dir));
	});
	return value ?? budgetView(emptyBalance(), readProviderLimits(dir));
}

function admit(dir: string, a: Attribution, maxTokens: number, quote: Reservation | null) {
	validate(a, maxTokens);
	const attempt = randomUUID();
	const id = ledger(dir, "admit", (db) => {
		const limits = readProviderLimits(dir);
		const balance = cached(db, a.session) ?? (limited(limits) ? history(db, a.session, false) : undefined);
		if (balance && !reserve(balance, limits, quote)) {
			// A refused first attempt must still pin the operator's ceiling.
			save(db, a.session, balance);
			return null;
		}
		const inserted = db.prepare(
			"INSERT INTO calls(attempt,session,agent,task,model,role,maxTokens,startedAt,state,usage,reservedTokens,reservedMicroUsd) VALUES (?,?,?,?,?,?,?,?,'pending',?,?,?)"
		).run(attempt, a.session, a.agent, a.task, a.model, a.role, maxTokens, Date.now(), "null".padEnd(512),
			quote?.tokens ?? null, quote?.microUsd ?? null).lastInsertRowid;
		if (balance) save(db, a.session, balance);
		return inserted;
	});
	if (id === null) throw new Error("SEPIA_PROVIDER_BUDGET_REFUSED");
	if (!positive(id)) return refused();
	let closed = false;
	return (state: "completed" | "uncertain", usage: Usage | null) => {
		if (closed) return;
		closed = true;
		const time = Date.now(), payload = JSON.stringify(usage);
		const publish = () => ledger(dir, "finish", (db) => {
			const result = db.prepare("UPDATE calls SET state=?,endedAt=?,usage=? WHERE id=? AND attempt=? AND state='pending'")
				.run(state, time, payload, id, attempt);
			if (result.changes !== 1) {
				// A commit can succeed even if closing its connection failed.
				const same = db.prepare("SELECT 1 FROM calls WHERE id=? AND attempt=? AND state=? AND endedAt=? AND usage=?")
					.get(id, attempt, state, time, payload);
				if (!same) return refused();
				return;
			}
			const balance = cached(db, a.session);
			if (balance) {
				reconcile(balance, quote, state === "completed", usage);
				save(db, a.session, balance);
			}
		});
		// Retry only the idempotent publication. Never dispatch the model twice.
		try { publish(); } catch { publish(); }
	};
}

export function accountedAdapter(dir: string, attribution: Attribution, adapter: ModelAdapter, tariff?: Tariff): ModelAdapter {
	const scope = { ...attribution };
	const quote = tariff ? reserveProvider(tariff) : null;
	return (request, signal, current) => {
		if (signal.aborted || request.model !== scope.model || (current && !current())) return refused();
		const finish = admit(dir, scope, request.maxTokens, quote);
		let operation: ModelOperation;
		try {
			// A timer cannot interrupt a blocking SQLite write. Revalidate the
			// host grant and monotonic deadline at the actual dispatch boundary.
			if (signal.aborted || (current && !current())) return refused();
			operation = adapter(request, signal);
		}
		catch { finish("uncertain", null); return refused(); }
		let usage: Usage | null = null;
		// Native close remains the independent lifetime signal to the broker.
		const settled = operation.settled.then(() => {
			if (signal.aborted) finish("uncertain", usage);
		}, () => { finish("uncertain", usage); return refused(); });
		void settled.catch(() => {});
		async function* events() {
			let terminal: object | undefined;
			try {
				for await (const event of operation.events) {
					if (terminal) return refused();
					if (event && typeof event === "object" && "type" in event && event.type === "done") {
						terminal = event;
						usage = providerUsage((event as { message?: { usage?: unknown } }).message?.usage);
					} else yield event;
				}
				await settled;
				if (signal.aborted) return refused();
				if (terminal) {
					finish("completed", usage);
					yield terminal;
				}
			} finally { finish("uncertain", usage); }
		}
		return { events: events(), settled };
	};
}
