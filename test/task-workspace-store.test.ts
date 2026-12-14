import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { TaskWorkspaceStore, taskNativeID, taskNativeKey, validTaskBinding, type TaskBinding } from "../supervisor/task-workspace-store.ts";
const binding = (): TaskBinding => ({ run: randomUUID(), task: "t1", claim: randomUUID(), actor: randomUUID() });
function fixture() {
 const agent = mkdtempSync(join(tmpdir(), "sepia-task-bindings-"));
 return { agent, store: new TaskWorkspaceStore(agent), owner: randomUUID(), value: binding() };
}
it("task workspace binding persists before acknowledgement and remains nonreplayable after deletion", async () => {
 const f = fixture();
 let record = await f.store.reserve(f.owner, f.value, () => true);
 assert.equal(record.phase, "reserved"); assert.equal(record.native, taskNativeID(f.owner, f.value));
 assert.deepEqual(new TaskWorkspaceStore(f.agent).get(f.owner, f.value), record);
 await assert.rejects(f.store.reserve(f.owner, f.value, () => true), /SEPIA_TASK_BINDING_REFUSED/);
 record = await f.store.transition(record, "running", undefined, () => true);
 const running = record;
 record = await f.store.transition(record, "reaped", "completed", () => true);
 assert.equal(record.phase,"reaped");
 await assert.rejects(f.store.published(record,()=>false));
 record=await f.store.published(record,()=>true);
 assert.equal(record.phase,"settled");
 await assert.rejects(f.store.transition(running, "uncertain", "failed", () => true));
 record = await f.store.beginRelease(record, "a".repeat(64), () => true);
 assert.equal(record.phase, "releasing");
 assert.deepEqual(new TaskWorkspaceStore(f.agent).get(f.owner, f.value), record);
 await assert.rejects(f.store.released(record, record.native + "." + "b".repeat(64), () => true));
 record = await f.store.released(record, record.native + "." + record.releaseRevision, () => true);
 record = await f.store.beginDelete(record, "c".repeat(64), () => true);
 assert.equal(record.archive, record.native + "." + "a".repeat(64));
 assert.equal(record.deleteRevision, "c".repeat(64));
 record = await f.store.deleted(record, () => true);
 assert.equal(record.outcome, "completed");
 assert.deepEqual(new TaskWorkspaceStore(f.agent).get(f.owner, f.value), record);
 await assert.rejects(new TaskWorkspaceStore(f.agent).reserve(f.owner, f.value, () => true), /SEPIA_TASK_BINDING_REFUSED/);
 assert.deepEqual(f.store.list(randomUUID()), []);
});
it("task workspace binding refuses stale consent, foreign actors and invalid lifecycle shortcuts", async () => {
 const f = fixture();
 await assert.rejects(f.store.reserve(f.owner, f.value, () => false)); assert.deepEqual(f.store.list(f.owner), []);
 const record = await f.store.reserve(f.owner, f.value, () => true);
 assert.throws(() => f.store.get(f.owner, { ...f.value, actor: randomUUID() }));
 await assert.rejects(f.store.transition(record, "reaped", "completed", () => true));
 await assert.rejects(f.store.transition(record, "running", undefined, () => false));
 assert.deepEqual(f.store.get(f.owner, f.value), record);
 const uncertain = await f.store.transition(record, "uncertain", "failed", () => true);
 await assert.rejects(f.store.published(uncertain, () => true));
 await assert.rejects(f.store.transition(uncertain, "running", undefined, () => true));
 await assert.rejects(f.store.transition(uncertain, "reaped", "completed", () => true));
 await assert.rejects(f.store.beginRelease(uncertain, "a".repeat(64), () => false));
 let reconciled = await f.store.beginRelease(uncertain, "a".repeat(64), () => true);
 reconciled = await f.store.released(reconciled, reconciled.native + "." + reconciled.releaseRevision, () => true);
 assert.equal(reconciled.outcome, "failed", "archiving is not evidence that the worker completed");
 reconciled = await f.store.beginDelete(reconciled, "b".repeat(64), () => true);
 reconciled = await f.store.deleted(reconciled, () => true); assert.equal(reconciled.outcome, "failed");
});
it("task workspace binding bounds its identities and refuses malformed stored records", async () => {
 const f = fixture();
 assert.equal(validTaskBinding({ ...f.value, vault: "/foreign" }), false);
 assert.throws(() => taskNativeID(f.owner, { ...f.value, task: "t129" }));
 assert.notEqual(taskNativeID(f.owner, f.value), taskNativeID(randomUUID(), f.value));
 assert.notEqual(taskNativeID(f.owner, f.value), taskNativeID(f.owner, { ...f.value, claim: randomUUID() }));
 assert.match(taskNativeKey(f.owner, f.value).Run, /^[a-f0-9]{64}$/);
 const record = await f.store.reserve(f.owner, f.value, () => true);
 const file = join(f.agent, "sepia", "task-workspaces-v1", "attempts.sqlite");
 for (const bad of [
  { ...record, native: "task-" + "0".repeat(59) },
  ...[0,1.5,1025,"1"].map(sequence=>({...record,sequence})),
  ...["confirmed",false,["unconfirmed"]].map(publication=>({...record,publication})),
  {...record,phase:"reaped",outcome:"completed",publication:"confirmed"},
  {...record,phase:"settled",outcome:"completed",publication:"unconfirmed"},
  ...[false,["unconfirmed"],"unknown"].map(publication=>({...record,phase:"archived",outcome:"completed",publication,releaseRevision:"a".repeat(64),archive:record.native+"."+"a".repeat(64)})),
  { ...record, phase: "settled" }, { ...record, phase: ["reserved"] },
  { ...record, phase: "settled", outcome: ["completed"] }, { ...record, extra: true },
  { ...record, phase: "archived", outcome: "completed", releaseRevision: "a".repeat(64), archive: "foreign" },
 ]) {
  const db = new DatabaseSync(file); try { db.prepare("UPDATE attempts SET payload=?").run(JSON.stringify(bad)); } finally { db.close(); }
  assert.throws(() => f.store.list(f.owner));
 }
});
it("task workspace binding retains committed reservations when acknowledgement is lost and caps history", async () => {
 const f = fixture();
 await f.store.reserve(f.owner, f.value, () => true); // Simulate the caller losing this return value.
 await assert.rejects(new TaskWorkspaceStore(f.agent).reserve(f.owner, f.value, () => true), /SEPIA_TASK_BINDING_REFUSED/);
 const file = join(f.agent, "sepia", "task-workspaces-v1", "attempts.sqlite"), db = new DatabaseSync(file);
 try {
  db.exec("BEGIN IMMEDIATE"); const insert = db.prepare("INSERT INTO attempts(native,owner,payload) VALUES(?,?,?)");
  for (let i = 1; i < 1024; i++) {
   const value = binding(), native = taskNativeID(f.owner, value);
   insert.run(native, f.owner, JSON.stringify({ owner: f.owner, ...value, native, sequence:i+1, revision: 1, phase: "reserved", publication:"unconfirmed" }));
  }
  db.exec("COMMIT");
 } finally { db.close(); }
 await assert.rejects(f.store.reserve(f.owner, binding(), () => true));
 assert.equal(f.store.list(f.owner).length, 1024);
});
it("task workspace binding keeps the native database lock across a second writer and rechecks its CAS", async () => {

 const f = fixture(), old = await f.store.reserve(f.owner, f.value, () => true);
 const file = join(f.agent, "sepia", "task-workspaces-v1", "attempts.sqlite");
 const child = spawn(process.execPath, [fileURLToPath(new URL("./fixtures/task-store-holder.mjs", import.meta.url)), file], { env: {}, stdio: ["pipe", "pipe", "pipe"] });
 const closed = once(child, "close"); child.stderr.resume();
 const timer = setTimeout(() => child.kill("SIGTERM"), 6000);
 try {
  const [chunk] = await Promise.race([once(child.stdout, "data"), closed.then(() => { throw new Error("holder ended before acquiring its lock"); })]); assert.equal(chunk.toString(), "held\n");
  await assert.rejects(f.store.reserve(f.owner, binding(), () => true), /locked|busy/i);
  child.stdin.end("commit\n"); assert.equal((await closed)[0], 0);
  await assert.rejects(f.store.transition(old, "running", undefined, () => true));
  assert.equal(f.store.get(f.owner, f.value)?.phase, "uncertain");
  await f.store.reserve(f.owner, binding(), () => true); assert.equal(f.store.list(f.owner).length, 2);
 } finally { clearTimeout(timer); if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM"); await closed; }
});
it("task workspace binding refuses unexpected SQL objects before any rewrite", async () => {
 const f=fixture(), record=await f.store.reserve(f.owner,f.value,()=>true);
 const db=new DatabaseSync(join(f.agent,"sepia","task-workspaces-v1","attempts.sqlite"));
 try{db.exec("CREATE TRIGGER sqliteXhidden AFTER INSERT ON attempts BEGIN DELETE FROM attempts; END");}finally{db.close();}
 await assert.rejects(f.store.reserve(f.owner,binding(),()=>true));
 const after=new DatabaseSync(join(f.agent,"sepia","task-workspaces-v1","attempts.sqlite"));
 try{assert.equal(after.prepare("SELECT native FROM attempts").get()?.native,record.native);}finally{after.close();}
});

it("task workspace creation order survives restart and later lifecycle writes",async()=>{
 const f=fixture(),values=Array.from({length:6},()=>binding()).sort((a,b)=>taskNativeID(f.owner,b).localeCompare(taskNativeID(f.owner,a)));
 for(const [index,value] of values.entries()){
  const record=await f.store.reserve(f.owner,value,()=>true);assert.equal(record.sequence,index+1);
  if(index===2)await f.store.transition(record,"uncertain","failed",()=>true);
 }
 const reopened=new TaskWorkspaceStore(f.agent),ordered=reopened.list(f.owner);
 assert.deepEqual(ordered.map(r=>r.claim),values.map(r=>r.claim));assert.deepEqual(ordered.map(r=>r.sequence),[1,2,3,4,5,6]);
 const another=await reopened.reserve(randomUUID(),binding(),()=>true);assert.equal(another.sequence,7);
 const db=new DatabaseSync(join(f.agent,"sepia","task-workspaces-v1","attempts.sqlite"));
 try{const changed={...ordered[1],sequence:ordered[0]!.sequence};db.prepare("UPDATE attempts SET payload=? WHERE native=?").run(JSON.stringify(changed),changed.native);}finally{db.close();}
 assert.throws(()=>reopened.list(f.owner),/SEPIA_TASK_BINDING_REFUSED/);
});
it("task archives preserve durable publication separately from native completion",async()=>{
 for(const published of [false,true]){
  const f=fixture();let record=await f.store.reserve(f.owner,f.value,()=>true);
  record=await f.store.transition(record,"running",undefined,()=>true);record=await f.store.transition(record,"reaped","completed",()=>true);
  if(published)record=await f.store.published(record,()=>true);
  const expected=published?"confirmed":"unconfirmed";assert.equal(record.publication,expected);
  record=await f.store.beginRelease(record,"a".repeat(64),()=>true);assert.equal(record.publication,expected);
  record=await f.store.released(record,record.native+"."+record.releaseRevision,()=>true);
  assert.equal(new TaskWorkspaceStore(f.agent).get(f.owner,f.value)?.publication,expected);
  record=await f.store.beginDelete(record,"b".repeat(64),()=>true);record=await f.store.deleted(record,()=>true);
  assert.equal(record.outcome,"completed");assert.equal(record.publication,expected);assert.equal(new TaskWorkspaceStore(f.agent).get(f.owner,f.value)?.publication,expected);
 }
});

it("task effect reserves the binding against storage operations and releases it after failure",async()=>{
 const {agent,owner,store,value}=fixture(), peer=new TaskWorkspaceStore(agent);
 let record=await store.reserve(owner,value,()=>true);
 record=await store.transition(record,"running",undefined,()=>true);
 record=await store.transition(record,"reaped","completed",()=>true);
 record=await store.published(record,()=>true);
 const revision="b".repeat(64);
 await assert.rejects(store.withReview(record,async()=>{
  const seen=peer.list(owner)[0]!;
  assert.deepEqual(seen,peer.get(owner,value));
  await assert.rejects(peer.beginRelease(seen,revision,()=>true),/locked/);
  throw new Error("transport failure");
 }),/transport failure/);
 await assert.rejects(peer.beginRelease(record,revision,()=>true),/SEPIA_TASK_BINDING_REFUSED/);
 const latest=peer.list(owner)[0]!;
 assert.equal(latest.revision,record.revision+1);
 assert.equal((await peer.beginRelease(latest,revision,()=>true)).phase,"releasing");
 await assert.rejects(store.withReview(latest,async()=>assert.fail("stale dispatch")),/SEPIA_TASK_BINDING_REFUSED/);
});
