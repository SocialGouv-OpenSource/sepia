import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

declare const ownerBrand: unique symbol;
declare const permitBrand: unique symbol;
export type Owner = Readonly<{ sessionId: string; generation: number; [ownerBrand]: true }>;
export type DispatchPermit = Readonly<{ sessionId: string; commandId: string; generation: number; payload: string; hash: string; [permitBrand]: true }>;
export type CommandState = "accepted_durable" | "dispatch_intent" | "completed_durable" | "cancelled_before_dispatch" | "interrupted_unknown";
export type CommandSnapshot = Readonly<{ sessionId: string; commandId: string; generation: number; state: CommandState; payload: string; hash: string; result: string | null }>;
export type JournalLimits = Readonly<{ maxCommands: number; maxBytes: number; maxSessions: number; busyMs: number }>;
export class JournalError extends Error {
 readonly code: string;
 constructor(code: string) { super(`SEPIA_JOURNAL_${code}`); this.code=code; }
}
export interface CommandJournal {
 createSession(id: string): Owner;
 recoverSession(id: string, expectedGeneration: number): Owner;
 accept(owner: Owner, id: string, payload: string): CommandSnapshot;
 dispatch(owner: Owner, id: string): { permit: DispatchPermit | null; command: CommandSnapshot };
 /** Controller-observed terminal outcome only; a prompt RPC acknowledgement is insufficient. */
 complete(permit: DispatchPermit, result: string): CommandSnapshot;
 cancel(owner: Owner, id: string): CommandSnapshot;
 get(sessionId: string, commandId: string): CommandSnapshot | undefined;
 close(): void;
}

const RECORD_BYTES = 256 << 10;
const RECORD_OVERHEAD = 512;
const MAX_DEPTH = 64;
const APPLICATION_ID = 0x5345504a;
const VERSION = 1;
const MAX_GENERATION = 0x7fffffff;
const STATES = new Set<CommandState>(["accepted_durable", "dispatch_intent", "completed_durable", "cancelled_before_dispatch", "interrupted_unknown"]);
const idOK = (value: string): boolean => typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);
const integer = (n: number, max: number): boolean => Number.isSafeInteger(n) && n > 0 && n <= max;
const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex");
const fail = (code: string): never => { throw new JournalError(code); };

// Parse a bounded protocol value, not a file or a live object with getters. Build
// the canonical text directly so __proto__ and integer-looking keys keep meaning.
export function canonicalJSON(text: string, objectOnly = false): string {
 if (typeof text !== "string" || Buffer.byteLength(text) > RECORD_BYTES) return fail("INPUT");
 let value: unknown;
 try {
  value = JSON.parse(text, (_key: string, parsed: unknown, context?: { source?: string }) => {
   if (typeof parsed === "number" && (!Number.isFinite(parsed) || typeof context?.source !== "string" || decimalKey(context.source) !== decimalKey(JSON.stringify(parsed)))) return fail("INPUT");
   return parsed;
  });
 } catch { return fail("INPUT"); }
 rejectDuplicateKeys(text);
 if (objectOnly && (value === null || typeof value !== "object" || Array.isArray(value))) return fail("INPUT");
 let nodes = 0;
 function encode(v: unknown, depth: number): string {
  if (++nodes > 16384 || depth > MAX_DEPTH) return fail("INPUT");
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") { if (!Number.isFinite(v)) return fail("INPUT"); return JSON.stringify(v); }
  if (Array.isArray(v)) return `[${v.map(x => encode(x, depth + 1)).join(",")}]`;
  if (typeof v !== "object") return fail("INPUT");
  const object = v as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${encode(object[key], depth + 1)}`).join(",")}}`;
 }
 const canonical = encode(value, 0);
 if (Buffer.byteLength(canonical) > RECORD_BYTES) return fail("INPUT");
 return canonical;
}

// Compare exact decimal values without expanding exponents or rounding another
// number. Accepted lexemes must equal the canonical ECMAScript decimal rendering;
// 1e3/1000 and 0.1000/0.1 agree, but a rounded integer or underflow does not.
function decimalKey(source: string): string {
 const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(source);
 if (!match) return fail("INPUT");
 const fraction = match[3] ?? "";
 const digits = (match[2] + fraction).replace(/^0+/, "");
 if (digits === "") return "0";
 const exponent = Number(match[4] ?? "0");
 let end = digits.length;
 while (end > 0 && digits[end - 1] === "0") end--;
 const power = exponent - fraction.length + digits.length - end;
 if (!Number.isSafeInteger(power)) return fail("INPUT");
 return `${match[1]}${digits.slice(0, end)}e${power}`;
}

// Native JSON.parse already validated the grammar. This pass only identifies
// object key tokens (including escaped spellings), which a reviver cannot see
// after JSON.parse has overwritten a duplicate. It never interprets values.
function rejectDuplicateKeys(text: string): void {
 const stack: { keys: Set<string> | null; key: boolean }[] = [];
 for (let at = 0; at < text.length; at++) {
  const char = text[at];
  if (char === "{" || char === "[") {
   stack.push({ keys: char === "{" ? new Set() : null, key: char === "{" });
   if (stack.length > MAX_DEPTH + 1) return fail("INPUT");
  } else if (char === "}" || char === "]") stack.pop();
  else if (char === ",") { const current = stack.at(-1); if (current?.keys) current.key = true; }
  else if (char === '"') {
   const start = at++;
   while (at < text.length && text[at] !== '"') { if (text[at] === "\\") at++; at++; }
   const current = stack.at(-1);
   if (current?.keys && current.key) {
    const key = JSON.parse(text.slice(start, at + 1)) as string;
    if (current.keys.has(key)) return fail("INPUT");
    current.keys.add(key);current.key = false;
   }
  }
 }
}

const SCHEMA = {
 journal_meta: `CREATE TABLE journal_meta (
 id INTEGER PRIMARY KEY CHECK(id=1),
 max_commands INTEGER NOT NULL, max_bytes INTEGER NOT NULL, max_sessions INTEGER NOT NULL,
 commands INTEGER NOT NULL CHECK(commands>=0), bytes INTEGER NOT NULL CHECK(bytes>=0), sessions INTEGER NOT NULL CHECK(sessions>=0)
) STRICT`,
 sessions: `CREATE TABLE sessions (
 id TEXT PRIMARY KEY NOT NULL, generation INTEGER NOT NULL CHECK(generation BETWEEN 1 AND 2147483647)
) STRICT, WITHOUT ROWID`,
 commands: `CREATE TABLE commands (
 session_id TEXT NOT NULL REFERENCES sessions(id), command_id TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation BETWEEN 1 AND 2147483647),
 state TEXT NOT NULL CHECK(state IN ('accepted_durable','dispatch_intent','completed_durable','cancelled_before_dispatch','interrupted_unknown')),
 payload TEXT NOT NULL, hash TEXT NOT NULL CHECK(length(hash)=64), result TEXT,
 cost INTEGER NOT NULL CHECK(cost>=512),
 PRIMARY KEY(session_id,command_id),
 CHECK((state='completed_durable' AND result IS NOT NULL) OR (state!='completed_durable' AND result IS NULL))
) STRICT, WITHOUT ROWID`,
} as const;

type Lease = Readonly<{ sessionId: string; generation: number }>;
type Issued = Readonly<{ owner: Owner; command: CommandSnapshot }>;

/**
 * Internal transaction core, NOT the filesystem opener or lifecycle owner.
 * The caller transfers an inactive exclusive connection in a private qualified
 * vault. It must not use that connection again (tests alone inject storage faults).
 * recoverSession requires the external Go owner to have terminated/quarantined
 * the old run. Journal fencing cannot revoke an already issued external action.
 */
export function commandJournal(database: DatabaseSync, given: JournalLimits): CommandJournal {
 const { maxCommands, maxBytes, maxSessions, busyMs } = given;
 if (!integer(maxCommands, 100000) || !integer(maxBytes, 256 << 20) || !integer(maxSessions, 10000) || !integer(busyMs, 1000)) return fail("INPUT");
 let unusable = false;
 let closed = false;
 const owners = new WeakMap<Owner, Lease>();
 const permits = new WeakMap<DispatchPermit, Issued>();
 function available(): void { if (closed || unusable) fail("UNUSABLE"); }
 function poison(): never { unusable = true; return fail("STORAGE"); }
 function pragma(name: string): unknown { return Object.values(database.prepare(`PRAGMA ${name}`).get() ?? {})[0]; }
 function settings(): void {
  if (pragma("main.journal_mode") !== "wal" || pragma("main.synchronous") !== 2 || pragma("foreign_keys") !== 1 || pragma("trusted_schema") !== 0 || pragma("busy_timeout") !== busyMs) poison();
 }
 function transaction<T>(work: () => T): T {
  available();
  try {
   settings();
   if (database.isTransaction) return poison();
   database.exec("BEGIN IMMEDIATE");
  } catch { return poison(); }
  let value: T;
  try { value = work(); }
  catch (error) {
   try { database.exec("ROLLBACK"); } catch { return poison(); }
   if (error instanceof JournalError && !unusable) throw error;
   return poison();
  }
  try { database.exec("COMMIT"); }
  catch {
   // Commit may already have reached storage. No result or permit escapes this
   // object after an uncertain boundary, even if a best-effort rollback works.
   try { if (database.isTransaction) database.exec("ROLLBACK"); } catch { /* poisoned below */ }
   return poison();
  }
  return value;
 }
 function number(row: Record<string, unknown> | undefined, key: string): number {
  const value = row?.[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return poison();
  return value;
 }
 function ownerOf(owner: Owner): Lease {
  const lease = owners.get(owner);
  if (!lease) return fail("HANDLE");
  const row = database.prepare("SELECT generation FROM main.sessions WHERE id=?").get(lease.sessionId);
  if (row?.generation !== lease.generation) return fail("STALE_OWNER");
  return lease;
 }
 function makeOwner(lease: Lease): Owner {
  const owner = Object.freeze({ ...lease }) as Owner;
  owners.set(owner, lease);
  return owner;
 }
 function snapshot(sessionId: string, commandId: string): CommandSnapshot | undefined {
  const row = database.prepare("SELECT * FROM main.commands WHERE session_id=? AND command_id=?").get(sessionId, commandId);
  if (!row) return undefined;
  const { generation, state, payload, hash, result } = row;
  if (typeof generation !== "number" || !integer(generation, MAX_GENERATION) || typeof state !== "string" || !STATES.has(state as CommandState) ||
   typeof payload !== "string" || Buffer.byteLength(payload) > RECORD_BYTES || typeof hash !== "string" || hash !== hashOf(payload) ||
   (result !== null && (typeof result !== "string" || Buffer.byteLength(result) > RECORD_BYTES)) || (state === "completed_durable") !== (result !== null)) return poison();
  return Object.freeze({ sessionId, commandId, generation, state: state as CommandState, payload, hash, result: result as string | null });
 }
 function required(sessionId: string, commandId: string): CommandSnapshot { return snapshot(sessionId, commandId) ?? fail("NOT_FOUND"); }
 function metadata() { return database.prepare("SELECT * FROM main.journal_meta WHERE id=1").get(); }
 function terminalCost(command: CommandSnapshot, result: string | null): number { return RECORD_OVERHEAD + Buffer.byteLength(command.payload) + (result === null ? 0 : Buffer.byteLength(result)); }
 function finish(command: CommandSnapshot, state: CommandState, result: string | null): CommandSnapshot {
  const old = database.prepare("SELECT cost FROM main.commands WHERE session_id=? AND command_id=?").get(command.sessionId, command.commandId);
  const nextCost = terminalCost(command, result);
  const refund = number(old, "cost") - nextCost;
  if (refund < 0) return poison();
  database.prepare("UPDATE main.commands SET state=?,result=?,cost=? WHERE session_id=? AND command_id=?").run(state, result, nextCost, command.sessionId, command.commandId);
  database.prepare("UPDATE main.journal_meta SET bytes=bytes-? WHERE id=1").run(refund);
  const saved = required(command.sessionId, command.commandId);
  if (saved.state !== state || saved.result !== result || saved.payload !== command.payload || saved.hash !== command.hash || saved.generation !== command.generation) return poison();
  return saved;
 }

 // Reject unknown storage before changing its journaling mode or schema.
 try {
  if (database.isTransaction || !database.isOpen || database.prepare("SELECT name FROM temp.sqlite_schema WHERE sql IS NOT NULL LIMIT 1").all().length !== 0 ||
   database.prepare("PRAGMA database_list").all().some(row => row.name !== "main" && row.name !== "temp")) return fail("SCHEMA");
  if (pragma("main.encoding") !== "UTF-8") return fail("MODE");
  const version = pragma("main.user_version");
  const application = pragma("main.application_id");
  const objects = database.prepare("SELECT name,sql FROM main.sqlite_schema WHERE sql IS NOT NULL ORDER BY name LIMIT 4").all();
  const fresh = version === 0 && application === 0 && objects.length === 0;
  const expected = Object.entries(SCHEMA).sort(([a],[b]) => a.localeCompare(b));
  if (!fresh && (version !== VERSION || application !== APPLICATION_ID || objects.length !== expected.length || objects.some((row, i) => row.name !== expected[i][0] || row.sql !== expected[i][1]))) return fail("SCHEMA");
  const runtime = database.prepare("SELECT sqlite_version() AS version").get()?.version;
  const match = typeof runtime === "string" ? /^(\d+)\.(\d+)\.(\d+)$/.exec(runtime) : null;
  if (!match || Number(match[1]) !== 3 || Number(match[2]) < 51 || (Number(match[2]) === 51 && Number(match[3]) < 3) || typeof database.enableDefensive !== "function") return fail("RUNTIME");
  if (database.location("main") === null) return fail("MODE");
  database.enableLoadExtension(false);
  database.enableDefensive(true);
  if (pragma("main.journal_mode=WAL") !== "wal") return fail("MODE");
  database.exec(`PRAGMA main.synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=${busyMs}; PRAGMA wal_autocheckpoint=100; PRAGMA journal_size_limit=4194304;`);
  settings();
  if (pragma("wal_autocheckpoint") !== 100 || pragma("journal_size_limit") !== 4194304) return fail("MODE");
  transaction(() => {
   if (fresh) {
    for (const sql of Object.values(SCHEMA)) database.exec(sql);
    database.prepare("INSERT INTO main.journal_meta VALUES(1,?,?,?,0,0,0)").run(maxCommands, maxBytes, maxSessions);
    database.exec(`PRAGMA main.application_id=${APPLICATION_ID}; PRAGMA main.user_version=${VERSION};`);
   }
   const meta = metadata();
   if (meta?.max_commands !== maxCommands || meta.max_bytes !== maxBytes || meta.max_sessions !== maxSessions) return fail("LIMITS");
   const used = database.prepare("SELECT count(*) AS commands,coalesce(sum(cost),0) AS bytes FROM main.commands").get();
   const sessions = database.prepare("SELECT count(*) AS sessions FROM main.sessions").get();
   if (number(meta,"commands") !== number(used,"commands") || number(meta,"bytes") !== number(used,"bytes") || number(meta,"sessions") !== number(sessions,"sessions") ||
    number(meta,"commands") > maxCommands || number(meta,"bytes") > maxBytes || number(meta,"sessions") > maxSessions) return poison();
   const incorrect = database.prepare(`SELECT count(*) AS n FROM main.commands WHERE cost != ${RECORD_OVERHEAD} + length(CAST(payload AS BLOB)) +
    CASE WHEN state IN ('accepted_durable','dispatch_intent') THEN ${RECORD_BYTES} ELSE coalesce(length(CAST(result AS BLOB)),0) END`).get();
   if (incorrect?.n !== 0 || database.prepare("PRAGMA main.quick_check").get()?.quick_check !== "ok" || database.prepare("PRAGMA main.foreign_key_check").all().length !== 0) return poison();
  });
 } catch (error) {
  if (error instanceof JournalError) throw error;
  return fail("STORAGE");
 }

 return {
  createSession(id) {
   if (!idOK(id)) return fail("INPUT");
   const lease = transaction(() => {
    if (database.prepare("SELECT id FROM main.sessions WHERE id=?").get(id)) return fail("SESSION_EXISTS");
    if (number(metadata(),"sessions") >= maxSessions) return fail("QUOTA");
    database.prepare("INSERT INTO main.sessions(id,generation) VALUES(?,1)").run(id);
    database.exec("UPDATE main.journal_meta SET sessions=sessions+1 WHERE id=1");
    return { sessionId: id, generation: 1 };
   });
   return makeOwner(lease);
  },
  recoverSession(id, expectedGeneration) {
   if (!idOK(id) || !integer(expectedGeneration, MAX_GENERATION - 1)) return fail("INPUT");
   const lease = transaction(() => {
    const old = database.prepare("SELECT generation FROM main.sessions WHERE id=?").get(id);
    if (old?.generation !== expectedGeneration) return fail("STALE_OWNER");
    const generation = expectedGeneration + 1;
    database.prepare("UPDATE main.sessions SET generation=? WHERE id=?").run(generation,id);
    const count = database.prepare("SELECT count(*) AS n FROM main.commands WHERE session_id=? AND state='dispatch_intent'").get(id);
    const refund = number(count,"n") * RECORD_BYTES;
    database.prepare("UPDATE main.commands SET state='interrupted_unknown',cost=cost-? WHERE session_id=? AND state='dispatch_intent'").run(RECORD_BYTES,id);
    database.prepare("UPDATE main.journal_meta SET bytes=bytes-? WHERE id=1").run(refund);
    database.prepare("UPDATE main.commands SET generation=? WHERE session_id=? AND state='accepted_durable'").run(generation,id);
    return { sessionId: id, generation };
   });
   return makeOwner(lease);
  },
  accept(owner, id, text) {
   if (!idOK(id)) return fail("INPUT");
   const payload = canonicalJSON(text,true);
   const hash = hashOf(payload);
   return transaction(() => {
    const lease = ownerOf(owner);
    const existing = snapshot(lease.sessionId,id);
    if (existing) {
     if (existing.hash !== hash || existing.payload !== payload) return fail("PAYLOAD_MISMATCH");
     return existing;
    }
    // Reserve a maximal terminal response before accepting an effectful command.
    // Logical saturation must not prevent completion or recovery after dispatch.
    const cost = RECORD_OVERHEAD + Buffer.byteLength(payload) + RECORD_BYTES;
    const meta = metadata();
    if (number(meta,"commands") >= maxCommands || number(meta,"bytes") + cost > maxBytes) return fail("QUOTA");
    database.prepare("INSERT INTO main.commands VALUES(?,?,?,'accepted_durable',?,?,NULL,?)").run(lease.sessionId,id,lease.generation,payload,hash,cost);
    database.prepare("UPDATE main.journal_meta SET commands=commands+1,bytes=bytes+? WHERE id=1").run(cost);
    return required(lease.sessionId,id);
   });
  },
  dispatch(owner, id) {
   if (!idOK(id)) return fail("INPUT");
   const selected = transaction(() => {
    const lease = ownerOf(owner);
    const command = required(lease.sessionId,id);
    if (command.state !== "accepted_durable") return { fresh: false, command };
    if (command.generation !== lease.generation) return fail("STALE_OWNER");
    database.prepare("UPDATE main.commands SET state='dispatch_intent' WHERE session_id=? AND command_id=?").run(lease.sessionId,id);
    const intent = required(lease.sessionId,id);
    if (intent.state !== "dispatch_intent" || intent.generation !== lease.generation || intent.payload !== command.payload || intent.hash !== command.hash) return poison();
    return { fresh: true, command: intent };
   });
   if (!selected.fresh) return { permit: null, command: selected.command };
   const { sessionId, commandId, generation, payload, hash } = selected.command;
   const permit = Object.freeze({ sessionId, commandId, generation, payload, hash }) as DispatchPermit;
   permits.set(permit,{owner,command:selected.command});
   return { permit, command: selected.command };
  },
  complete(permit, text) {
   const issued = permits.get(permit);
   if (!issued) return fail("HANDLE");
   const result = canonicalJSON(text);
   return transaction(() => {
    const lease = ownerOf(issued.owner);
    const command = required(issued.command.sessionId,issued.command.commandId);
    if (command.generation !== lease.generation) return fail("STALE_OWNER");
    if (command.hash !== issued.command.hash || command.payload !== issued.command.payload) return poison();
    if (command.state === "completed_durable") {
     if (command.result !== result) return fail("RESULT_MISMATCH");
     return command;
    }
    if (command.state !== "dispatch_intent") return fail("STATE");
    return finish(command,"completed_durable",result);
   });
  },
  cancel(owner, id) {
   if (!idOK(id)) return fail("INPUT");
   return transaction(() => {
    const lease = ownerOf(owner);const command = required(lease.sessionId,id);
    if (command.state === "cancelled_before_dispatch") return command;
    if (command.state !== "accepted_durable") return fail("STATE");
    return finish(command,"cancelled_before_dispatch",null);
   });
  },
  get(sessionId, commandId) {
   available();
   if (!idOK(sessionId) || !idOK(commandId)) return fail("INPUT");
   try { return snapshot(sessionId,commandId); } catch { return poison(); }
  },
  close() {
   if (closed) return;
   closed = true;
   try { database.close(); } catch { return poison(); }
  },
 };
}
