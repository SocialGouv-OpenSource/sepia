/** Host ledger for strict broker admissions. No worker message, provider
 * authority, lease handle or transcript is a storage or attribution input. */
import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isModelReference } from "../extensions/shared/profiles.ts";
import type { ModelAdapter, ModelOperation } from "./model-channel.ts";
import { providerUsage, type Usage } from "./provider-usage.ts";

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
};

const table = "CREATE TABLE calls(id INTEGER PRIMARY KEY, attempt TEXT NOT NULL, session TEXT NOT NULL, agent TEXT, task TEXT, model TEXT NOT NULL, role TEXT NOT NULL, maxTokens INTEGER NOT NULL, startedAt INTEGER NOT NULL, endedAt INTEGER, state TEXT NOT NULL, usage TEXT NOT NULL) STRICT";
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
function ledger<T>(agentDirectory: string, access: "read" | "admit" | "finish", run: (db: DatabaseSync) => T): T | undefined {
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
			if (!before && access === "finish") return refused();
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
			const schema = db.prepare("SELECT sql FROM sqlite_schema ORDER BY name LIMIT 3").all();
			// A failed first writer can leave an empty file. Only a virgin
			// database, checked under the write lock, can initialize the schema.
			if (schema.length === 0 && access === "admit" && checkFile(file)?.size === 0 && db.prepare("PRAGMA schema_version").get()?.schema_version === 0) db.exec(table + ";" + index);
			else if (schema.length !== 2 || schema[0]!.sql !== index || schema[1]!.sql !== table) return refused();
			const result = run(db);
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

function decode(raw: unknown): Usage | null {
	if (typeof raw !== "string" || raw.length > 512) return refused();
	const value = JSON.parse(raw);
	if (value === null) return null;
	const usage = providerUsage({ ...value, cost: { total: value.cost?.usd, totalFromProvider: value.cost?.source === "provider" } });
	if (!usage || JSON.stringify(usage) !== raw) return refused();
	return usage;
}

const columns = "SELECT id,session,agent,task,model,role,maxTokens,startedAt,endedAt,state,usage FROM calls WHERE session=?";
function receipt(row: Record<string, unknown>): ProviderCall {
	const call = { ...row, usage: decode(row.usage) } as ProviderCall;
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
	return ledger(agentDirectory, "read", (db) => db.prepare(columns + " AND id>? ORDER BY id LIMIT 256")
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
	ledger(agentDirectory, "read", (db) => {
		for (const row of db.prepare(columns + " ORDER BY id").iterate(session)) {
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

function admit(dir: string, a: Attribution, maxTokens: number) {
	validate(a, maxTokens);
	const attempt = randomUUID();
	// Leave room for the final counters even near the page limit.
	const id = ledger(dir, "admit", (db) => db.prepare(
		"INSERT INTO calls(attempt,session,agent,task,model,role,maxTokens,startedAt,state,usage) VALUES (?,?,?,?,?,?,?,?,'pending',?)"
	).run(attempt, a.session, a.agent, a.task, a.model, a.role, maxTokens, Date.now(), "null".padEnd(512)).lastInsertRowid);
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
			}
		});
		// Retry only the idempotent publication. Never dispatch the model twice.
		try { publish(); } catch { publish(); }
	};
}

export function accountedAdapter(dir: string, attribution: Attribution, adapter: ModelAdapter): ModelAdapter {
	const scope = { ...attribution };
	return (request, signal, current) => {
		if (signal.aborted || request.model !== scope.model || (current && !current())) return refused();
		const finish = admit(dir, scope, request.maxTokens);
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
