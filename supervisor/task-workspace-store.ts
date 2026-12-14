/** Host-only attempt bindings. SQLite transactions keep the CAS and commit under
 * kernel locks; non-replay tombstones outlive explicit native archive deletion. */
import { createHash } from "node:crypto";
import { mkdirSync, lstatSync, chmodSync, closeSync, fstatSync, openSync, fsyncSync, constants } from "node:fs";
import { join, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { holdFolder } from "../extensions/shared/regular-file.ts";
export interface TaskBinding { run: string; task: string; claim: string; actor: string }
export type TaskPhase = "reserved" | "running" | "reaped" | "settled" | "uncertain" | "releasing" | "archived" | "deleting" | "deleted";
export interface TaskAttempt extends TaskBinding {
 owner: string; native: string; sequence: number; revision: number; phase: TaskPhase;
 publication: "unconfirmed" | "confirmed";
 outcome?: "completed" | "failed" | "stopped";
 emptyRelease?:true;releaseRevision?: string; archive?: string; deleteRevision?: string;
}
const MAX_BYTES = 1 << 20, MAX_RECORDS = 1024;
const SCHEMA = "CREATE TABLE attempts(native TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, payload TEXT NOT NULL)";
const active = new Set<string>();
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const refused = (): never => { throw new Error("SEPIA_TASK_BINDING_REFUSED"); };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export function validTaskBinding(v: unknown): v is TaskBinding {
 return object(v) && Object.keys(v).sort().join(",") === "actor,claim,run,task" && uuid(v.run) && uuid(v.claim) && uuid(v.actor)
  && typeof v.task === "string" && /^t[1-9][0-9]{0,2}$/.test(v.task) && Number(v.task.slice(1)) <= 128;
}
/** Namespace by a host-held root session, never an identity from a worker. */
export function taskNativeKey(owner: string, binding: TaskBinding) {
 if (!uuid(owner) || !validTaskBinding(binding)) return refused();
 return { Run: createHash("sha256").update(JSON.stringify([owner, binding.run])).digest("hex"), Task: binding.task, Claim: binding.claim };
}
export function taskNativeID(owner: string, binding: TaskBinding): string {
 return "task-" + createHash("sha256").update(JSON.stringify({ Kind: "task-v1", Key: taskNativeKey(owner, binding) })).digest("hex").slice(0, 59);
}
function validRecord(v: unknown): v is TaskAttempt {
 if (!object(v)) return false;
 const { owner, native, sequence, revision, phase, publication, outcome, emptyRelease, releaseRevision, archive, deleteRevision, ...binding } = v;
 if (!uuid(owner) || !validTaskBinding(binding) || native !== taskNativeID(owner, binding)
  || !Number.isSafeInteger(sequence) || Number(sequence) < 1 || Number(sequence) > MAX_RECORDS
  || publication !== "unconfirmed" && publication !== "confirmed"
  || (phase === "settled" ? publication !== "confirmed" : ["reserved", "running", "reaped", "uncertain"].includes(String(phase)) && publication !== "unconfirmed")
  || !Number.isSafeInteger(revision) || Number(revision) < 1 || Number(revision) > 100_000
  || typeof phase !== "string" || !["reserved", "running", "reaped", "settled", "uncertain", "releasing", "archived", "deleting", "deleted"].includes(phase)
  || outcome !== undefined && (typeof outcome !== "string" || !["completed", "failed", "stopped"].includes(outcome))) return false;
 if (["reserved", "running"].includes(phase) && outcome !== undefined || ["reaped", "settled"].includes(phase) && outcome === undefined || phase === "uncertain" && outcome === "completed") return false;
 if (["reserved", "running", "reaped", "settled", "uncertain"].includes(phase)) return releaseRevision === undefined && archive === undefined && deleteRevision === undefined && emptyRelease === undefined;
 if (!digest(releaseRevision) || emptyRelease !== undefined && emptyRelease !== true) return false;
 if (phase === "releasing") return archive === undefined && deleteRevision === undefined;
 if (phase === "deleted" && archive === "") return deleteRevision === undefined;
 if (archive !== native + "." + releaseRevision) return false;
 return phase === "archived" ? deleteRevision === undefined : digest(deleteRevision);
}
export class TaskWorkspaceStore {
 readonly #folder: string;
 constructor(agent: string) { this.#folder = join(agent, "sepia", "task-workspaces-v1"); }
 #transaction<T>(run: (records: TaskAttempt[]) => { result: T; write?: boolean }, observe=false): T {
  mkdirSync(this.#folder, { recursive: true, mode: 0o700 });
  const held = holdFolder(this.#folder), identity = fstatSync(held), key = `${identity.dev}:${identity.ino}`;
  let database: DatabaseSync | undefined, admitted = false;
  try {
   if (identity.uid !== process.getuid?.() || (identity.mode & 0o777) !== 0o700 || active.has(key)) return refused();
   active.add(key); admitted = true;
   const file = `/proc/self/fd/${held}/attempts.sqlite`;
   const before = lstatSync(file, { throwIfNoEntry: false });
   if (before && (!before.isFile() || before.nlink !== 1 || before.size > 2 << 20 || (before.mode & 0o077) !== 0)) return refused();
   database = new DatabaseSync(file, { timeout: 100 });
   if (!before) chmodSync(file, 0o600);
   const after = lstatSync(file);
   if (before && (before.dev !== after.dev || before.ino !== after.ino)) return refused();
   database.exec("PRAGMA page_size=4096");
   if (database.prepare("PRAGMA page_size").get()?.page_size !== 4096) return refused();
   if(observe&&before)database.exec("PRAGMA trusted_schema=OFF; BEGIN");
   else database.exec("PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA max_page_count=512; BEGIN IMMEDIATE");
   const objects = database.prepare("SELECT name,type,sql FROM sqlite_schema WHERE sql IS NOT NULL").all();
   if (!objects.length) database.exec(SCHEMA);
   else if (objects.length !== 1 || objects[0]!.name !== "attempts" || objects[0]!.type !== "table" || objects[0]!.sql !== SCHEMA) return refused();
   const count = database.prepare("SELECT count(*) AS n,coalesce(sum(length(CAST(payload AS BLOB))),0) AS bytes FROM attempts").get()!;
   if (typeof count.n !== "number" || count.n > MAX_RECORDS || typeof count.bytes !== "number" || count.bytes > MAX_BYTES) return refused();
   const records = database.prepare("SELECT native,owner,payload FROM attempts ORDER BY native").all().map(row => {
    if (typeof row.payload !== "string" || Buffer.byteLength(row.payload) > 4096) return refused();
    let value: unknown; try { value = JSON.parse(row.payload); } catch { return refused(); }
    if (!validRecord(value) || row.native !== value.native || row.owner !== value.owner) return refused();
    return value;
   });
   if(new Set(records.map(record=>record.sequence)).size!==records.length)return refused();
   records.sort((a,b)=>a.sequence-b.sequence);
   const { result, write } = run(records);
   if (write) {
    const encoded = records.map(record => { if (!validRecord(record)) return refused(); return JSON.stringify(record); });
    if (records.length > MAX_RECORDS || encoded.reduce((sum, text) => sum + Buffer.byteLength(text), 0) > MAX_BYTES || encoded.some(text => Buffer.byteLength(text) > 4096)) return refused();
    database.exec("DELETE FROM attempts");
    const insert = database.prepare("INSERT INTO attempts(native,owner,payload) VALUES(?,?,?)");
    records.forEach((record, i) => insert.run(record.native, record.owner, encoded[i]!));
   }
   database.exec("COMMIT");
   // SQLite syncs its database/journal. Also retain a newly created registry
   // directory and its parent entry across a host crash before acknowledgement.
   for (const folder of [this.#folder, dirname(this.#folder), dirname(dirname(this.#folder))]) {
    const directory = openSync(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try { fsyncSync(directory); } finally { closeSync(directory); }
   }
   return result;
  } finally {
   try { if (database) { try { if (database.isTransaction) database.exec("ROLLBACK"); } finally { database.close(); } } }
   finally { if (admitted) active.delete(key); closeSync(held); }
  }
 }
 list(owner: string): TaskAttempt[] {
  if (!uuid(owner)) return refused();
  return this.#transaction(records => ({ result: records.filter(record => record.owner === owner) }),true);
 }
 get(owner: string, binding: TaskBinding): TaskAttempt | undefined {
  const id = taskNativeID(owner, binding);
  return this.#transaction(records => {
   const record = records.find(record => record.owner === owner && record.native === id);
   if (record && record.actor !== binding.actor) return refused();
   return { result: record };
  },true);
 }
 async reserve(owner: string, input: TaskBinding, authorize: () => boolean): Promise<TaskAttempt> {
  const binding = structuredClone(input), native = taskNativeID(owner, binding);
  return this.#transaction(records => {
   if (!authorize() || records.length >= MAX_RECORDS || records.some(record => record.native === native)) return refused();
   const sequence=Math.max(0,...records.map(record=>record.sequence))+1;
   const record: TaskAttempt = { owner, ...binding, native, sequence, revision: 1, phase: "reserved", publication: "unconfirmed" };
   records.push(record); return { result: structuredClone(record), write: true };
  });
 }
 #replace(expected: TaskAttempt, update: (record: TaskAttempt) => TaskAttempt, authorize: () => boolean): TaskAttempt {
  const captured = structuredClone(expected); if (!validRecord(captured)) return refused();
  return this.#transaction(records => {
   if (!authorize()) return refused();
   const index = records.findIndex(record => record.native === captured.native && record.owner === captured.owner);
   if (index < 0 || JSON.stringify(records[index]) !== JSON.stringify(captured)) return refused();
   const updated = { ...update(structuredClone(captured)), revision: captured.revision + 1 };
   if (!validRecord(updated)) return refused();
   records[index] = updated; return { result: structuredClone(updated), write: true };
  });
 }
 /** Invalidate outstanding storage inspections, then hold a kernel-backed
  * write transaction while the native controller owns the decision. A dead
  * operator drops the lock. Recovery of actual effects uses the slot journal. */
 async withReview<T>(expected:TaskAttempt, run:()=>Promise<T>):Promise<T> {
  const claimed=this.#replace(expected,record=>{
   if(record.outcome!=="completed"||record.publication!=="confirmed"||!["settled","archived"].includes(record.phase))return refused();
   return record;
  },()=>true);
  const held=holdFolder(this.#folder);
  let database:DatabaseSync|undefined;
  try {
   const file=`/proc/self/fd/${held}/attempts.sqlite`;
   const before=lstatSync(file);
   if(!before.isFile()||before.nlink!==1||before.size>2<<20||(before.mode&0o077)!==0||before.uid!==process.getuid?.())return refused();
   database=new DatabaseSync(file,{timeout:100});
   const after=lstatSync(file);
   if(before.dev!==after.dev||before.ino!==after.ino)return refused();
   database.exec("PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE");
   const row=database.prepare("SELECT payload FROM attempts WHERE native=? AND owner=?").get(claimed.native,claimed.owner);
   if(row?.payload!==JSON.stringify(claimed))return refused();
   return await run();
  } finally {try {database?.close();} finally {closeSync(held);}}
 }
 /** Only native execution receipts select outcome. Storage operations preserve it. */
 async transition(expected: TaskAttempt, phase: "running" | "reaped" | "uncertain", outcome: TaskAttempt["outcome"], authorize: () => boolean): Promise<TaskAttempt> {
  return this.#replace(expected, record => {
   if (!(record.phase === "reserved" && ["running", "uncertain"].includes(phase) || record.phase === "running" && ["reaped", "uncertain"].includes(phase))) return refused();
   return { ...record, phase, ...(outcome === undefined ? {} : { outcome }) };
  }, authorize);
 }
 /** A reaped result is not workflow success until its branch publication is durable. */
 async published(expected: TaskAttempt, authorize: () => boolean): Promise<TaskAttempt> {
  return this.#replace(expected, record => {
   if (record.phase !== "reaped") return refused();
   return { ...record, phase: "settled", publication: "confirmed" };
  }, authorize);
 }
 /** Persist the exact native revision BEFORE asking the vault to archive. */
 async beginRelease(expected: TaskAttempt, revision: string, authorize: () => boolean, empty = false): Promise<TaskAttempt> {
  if (!digest(revision)) return refused();
  return this.#replace(expected, record => {
   if (record.phase !== "settled" && record.phase !== "reaped" && record.phase !== "uncertain" && record.phase !== "releasing") return refused();
   delete record.emptyRelease;
   return { ...record, phase: "releasing", releaseRevision: revision, ...(empty ? { emptyRelease:true as const } : {}) };
  }, authorize);
 }
 async released(expected: TaskAttempt, archive: string, authorize: () => boolean): Promise<TaskAttempt> {
  return this.#replace(expected, record => {
   if (record.phase !== "releasing" || archive !== "" && archive !== record.native + "." + record.releaseRevision) return refused();
   return { ...record, archive, phase: archive === "" ? "deleted" : "archived" };
  }, authorize);
 }
 async beginDelete(expected: TaskAttempt, revision: string, authorize: () => boolean): Promise<TaskAttempt> {
  if (!digest(revision)) return refused();
  return this.#replace(expected, record => {
   if (record.phase !== "archived" && record.phase !== "deleting") return refused();
   return { ...record, phase: "deleting", deleteRevision: revision };
  }, authorize);
 }
 async deleted(expected: TaskAttempt, authorize: () => boolean): Promise<TaskAttempt> {
  return this.#replace(expected, record => {
   if (record.phase !== "deleting") return refused();
   return { ...record, phase: "deleted" };
  }, authorize);
 }
}
