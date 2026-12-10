import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_BUDGET, UltracodeRun, observedRun, restoredRun, type RunSnapshot } from "../extensions/shared/ultracode-run.ts";
import { changeTask, restoredTaskBoard, validTaskAction, validTaskReply, type TaskAction, type TaskBoard } from "../extensions/shared/ultracode-tasks.ts";
import { reserveTeamAgent, installTeamClient, requestTeamTasks, TEAM_RPC } from "../extensions/shared/ultracode-team.ts";
import { setUltracodeRun } from "../extensions/shared/ultracode-run.ts";
async function fixture() {
 const saved: RunSnapshot[] = []; let fail = false, calls = 0;
 const run = new UltracodeRun(s => { if (fail) throw new Error("disk full"); saved.push(s); }, () => {}, () => 0, () => true);
 await run.begin(DEFAULT_BUDGET); run.anchorRequest("request");
 const call = (action: TaskAction) => { const id = `call-${++calls}`; if (!run.admitTool(id, undefined, "team_tasks")) return; const result = run.tasks("lead", action, id); run.result(id, !result); return result; };
 return { run, saved, call, fail: () => { fail = true; } };
}
test("Scheduler dependency gate and exclusive fenced ownership", async () => {
 const f = await fixture();
 f.call({ action: "create", title: "first" }); f.call({ action: "create", title: "second", dependsOn: ["t1"] });
 assert.equal(f.call({ action: "claim", id: "t2" }), undefined);
 const owner = f.call({ action: "claim", id: "t1" })!.tasks[0];
 assert.equal(f.call({ action: "claim", id: "t1" }), undefined);
 assert.equal(f.call({ action: "complete", id: "t1", claim: "00000000-0000-0000-0000-000000000000", result: "wrong" }), undefined);
 assert.ok(f.call({ action: "complete", id: "t1", claim: owner.claim!, result: "verified" }));
 assert.ok(f.call({ action: "claim", id: "t2" }));
 assert.equal(f.saved.at(-1)!.taskBoard!.tasks[1].status, "claimed"); await f.run.stop();
});
test("Scheduler restores claims inert and requires explicit terminal reconciliation", async () => {
 const f = await fixture(); f.call({ action: "create", title: "first" }); const lease = f.call({ action: "claim", id: "t1" })!.tasks[0].claim!;
 const saved = restoredRun(f.run.snapshot())!; assert.equal(saved.taskBoard!.tasks[0].status, "interrupted");
 assert.equal(await f.run.reconcileTask(f.run.snapshot()!, "t1", "retry"), false);
 await f.run.stop(); assert.equal(await f.run.reconcileTask(f.run.snapshot()!, "t1", "retry"), true);
 assert.equal(await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET), true);
 const current = f.call({ action: "claim", id: "t1" })!.tasks[0]; assert.notEqual(current.claim, lease);
 assert.equal(f.call({ action: "complete", id: "t1", claim: lease, result: "stale" }), undefined);
 assert.ok(f.call({ action: "complete", id: "t1", claim: current.claim!, result: "new verification" })); await f.run.stop();
});
test("Scheduler refuses unadmitted and reused tool operations including ordinary sessions", async () => {
 const f = await fixture(); const action = { action: "create", title: "one" } as const;
 assert.equal(f.run.tasks("lead", action, "missing"), undefined);
 f.run.admitTool("bash", undefined, "bash"); assert.equal(f.run.tasks("lead", action, "bash"), undefined);
 f.run.admitTool("once", undefined, "team_tasks"); assert.ok(f.run.tasks("lead", action, "once")); assert.equal(f.run.tasks("lead", action, "once"), undefined);
 await f.run.release(); assert.equal(f.call(action), undefined); assert.equal(f.run.snapshot()!.taskBoard!.tasks.length, 1);
});
test("Scheduler incomplete tasks prevent completed workflow through both settlement paths", async () => {
 for (const exit of [false, true]) {
  const f = await fixture(); f.call({ action: "create", title: "remaining" });
  if (exit) { const activity = f.run.reserveAgent()!.attach(async () => {}); f.run.settled(false); activity(false); f.run.settleAfterExit(); } else f.run.settled(false);
  assert.equal(f.run.snapshot()!.status, "interrupted"); assert.equal(f.run.snapshot()!.reason, "tasks"); await f.run.stop();
 }
});
test("Scheduler publication failure cannot acknowledge assignment or terminal reconciliation", async () => {
 for (const terminal of [false, true]) {
  const f = await fixture(); f.call({ action: "create", title: "one" });
  if (terminal) { f.call({ action: "claim", id: "t1" }); await f.run.stop(); f.fail(); assert.equal(await f.run.reconcileTask(f.run.snapshot()!, "t1", "accept"), false); assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].status, "interrupted"); }
  else { f.run.admitTool("claim", undefined, "team_tasks"); f.fail(); assert.equal(f.run.tasks("lead", { action: "claim", id: "t1" }, "claim"), undefined); }
  assert.equal(f.run.snapshot()!.reason, "recording"); assert.equal(f.run.active, false); await f.run.stop();
 }
});
test("Scheduler bounded schema rejects cycles dangling dependencies forged owners and oversized records", () => {
 const board: TaskBoard = { revision: 0, tasks: [] }; const actors = new Set(["lead"]);
 assert.equal(changeTask(board, "lead", { action: "create", title: "one", dependsOn: ["t1"] }), undefined);
 for (let i = 0; i < 128; i++) assert.ok(changeTask(board, "lead", { action: "create", title: `task ${i}`, dependsOn: i ? [`t${i}`] : [] }));
 assert.equal(changeTask(board, "lead", { action: "create", title: "overflow" }), undefined);
 assert.ok(restoredTaskBoard(board, actors));
 for (const damage of [(b: TaskBoard) => b.tasks[0].dependsOn.push("t2"), (b: TaskBoard) => b.tasks[1].id = "t1", (b: TaskBoard) => b.tasks[0].title = "x".repeat(161), (b: TaskBoard) => b.revision = -1]) { const copy = structuredClone(board); damage(copy); assert.equal(restoredTaskBoard(copy, actors), undefined); }
 for (const value of [null, {}, { action: "create", title: "" }, { action: "create", title: "one", dependsOn: ["t1", "t1"] }, { action: "list", offset: -1 }, { action: "retry", id: "t1" }]) assert.equal(validTaskAction(value), false);
 const page = changeTask(board, "lead", { action: "list" })!; assert.equal(page.tasks.length, 4); assert.equal(page.next, 4); assert.equal(changeTask(board, "lead", { action: "list", offset: 4 }), undefined); assert.equal(changeTask(board, "lead", { action: "list", offset: 4, revision: 0, runId: "00000000-0000-0000-0000-000000000000" }), undefined); assert.equal(changeTask(board, "lead", { action: "list", offset: 4, revision: page.revision, runId: "00000000-0000-0000-0000-000000000000" })!.tasks.length, 4); assert.ok(validTaskReply(page)); assert.equal(validTaskReply({ ...page, tasks: board.tasks }), false);
});
test("Scheduler atomic deltas retain completed history and latch missing changed records", async () => {
 const f = await fixture(); f.call({ action: "create", title: "one" }); const claim = f.call({ action: "claim", id: "t1" })!.tasks[0].claim!; f.call({ action: "complete", id: "t1", claim, result: "verified" }); f.run.settled(false);
 let previous = new Map<string, string>();
 const entries = f.saved.map(snapshot => { const { taskBoard, ...summary } = snapshot; const taskDelta = taskBoard!.tasks.filter(t => previous.get(t.id) !== JSON.stringify(t)); for (const t of taskDelta) previous.set(t.id, JSON.stringify(t)); return { type: "custom", customType: "sepia-ultracode-run-v1", data: { ...summary, taskRevision: taskBoard!.revision, taskCount: taskBoard!.tasks.length, taskDelta } }; });
 assert.equal(observedRun(entries)!.taskBoard!.tasks[0].status, "completed");
 const damaged = structuredClone(entries); const create = damaged.find(e => e.data.taskDelta.length)!; create.data.taskDelta = [];
 assert.equal(observedRun(damaged)!.reason, "recording"); await f.run.stop();
});
test("Scheduler sibling claims serialize and foreign owner cannot complete a public reference", async () => {
 const f = await fixture(); const session = {}; setUltracodeRun(session, f.run); f.call({ action: "create", title: "shared" });
 const a = (await reserveTeamAgent(session, "a", "first"))!, b = (await reserveTeamAgent(session, "b", "second"))!; await a.attach(async () => {}); await b.attach(async () => {});
 let seq = 0;
 const rpc = async (agent: typeof a, request: any) => JSON.parse((await agent.relay({ type: "extension_ui_request", id: `rpc${++seq}`, method: "input", title: TEAM_RPC, placeholder: JSON.stringify(request) }) as any).value);
 const call = async (agent: typeof a, action: any) => { const id = `tool${++seq}`; await rpc(agent, { op: "tool", id, name: "team_tasks" }); const reply = await rpc(agent, { op: "tasks", id, action }); await rpc(agent, { op: "result", id, error: !reply.ok }); return reply; };
 const replies = await Promise.all([call(a, { action: "claim", id: "t1" }), call(b, { action: "claim", id: "t1" })]); assert.equal(replies.filter(r => r.ok).length, 1);
 const win = replies[0].ok ? a : b, lose = win === a ? b : a, claim = replies.find(r => r.ok).tasks.tasks[0].claim;
 assert.equal((await call(lose, { action: "complete", id: "t1", claim, result: "forged" })).ok, false);
 await win.finish("completed"); assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].status, "interrupted");
 assert.equal((await call(win, { action: "complete", id: "t1", claim, result: "late" })).ok, false); await f.run.stop();
});

test("Scheduler serialized pagination bounds escaped text and preserves revision", () => {
 const board: TaskBoard = { revision: 0, tasks: [] };
 for (let i = 0; i < 4; i++) { const task = changeTask(board, "lead", { action: "create", title: "\ud800".repeat(160), detail: "\ud800".repeat(512) })!.tasks[0]; const claim = changeTask(board, "lead", { action: "claim", id: task.id })!.tasks[0].claim!; changeTask(board, "lead", { action: "complete", id: task.id, claim, result: "\ud800".repeat(512) }); }
 let offset = 0, seen = 0;
 do { const page = changeTask(board, "lead", { action: "list", offset, revision: board.revision, runId: "00000000-0000-0000-0000-000000000000" })!; assert.ok(Buffer.byteLength(JSON.stringify({ ok: true, tasks: page })) < 16_384); seen += page.tasks.length; offset = page.next ?? 0; } while (offset);
 assert.equal(seen, 4);
});
test("Scheduler rechecks authorization after waiting for owned shutdown", async () => {
 const f = await fixture(); f.call({ action: "create", title: "task" }); f.call({ action: "claim", id: "t1" });
 let release!: () => void; const held = new Promise<void>(resolve => release = resolve);
 f.run.reserveAgent()!.attach(() => held); const stopped = f.run.stop(); let authorized = true;
 const result = f.run.reconcileTask(f.run.snapshot()!, "t1", "retry", () => authorized);
 authorized = false; release(); await stopped;
 assert.equal(await result, false); assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].status, "interrupted");
});
test("Scheduler restore refuses dropped board empty revision and immutable task rewrites", async () => {
 const f = await fixture(); f.call({ action: "create", title: "fixed" }); const lease = f.call({ action: "claim", id: "t1" })!.tasks[0].claim!; f.call({ action: "complete", id: "t1", claim: lease, result: "verified" });
 const full = f.run.snapshot()!, record = (data: unknown) => ({ type: "custom", customType: "sepia-ultracode-run-v1", data });
 const { taskBoard, ...summary } = full;
 for (const bad of [summary, { ...summary, taskRevision: taskBoard!.revision + 1, taskCount: 1, taskDelta: [] }, ...["title", "dependsOn", "status"].map(key => ({ ...summary, taskRevision: taskBoard!.revision + 1, taskCount: 1, taskDelta: [{ ...taskBoard!.tasks[0], [key]: key === "title" ? "rewritten" : key === "dependsOn" ? ["t1"] : "pending" }] }))]) assert.equal(observedRun([record(full), record(bad)])!.reason, "recording");
 await f.run.stop();
});

test("Scheduler pagination rejects a cursor from the preceding attempt", async () => {
 const f = await fixture(); for (let i=0;i<5;i++) f.call({ action:"create", title:`task ${i}` });
 const page = f.call({ action:"list" })!; await f.run.stop(); assert.equal(await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET), true);
 assert.equal(f.call({ action:"list", offset:page.next, revision:page.revision, runId:page.runId }), undefined);
 const fresh=f.call({action:"list"})!; assert.ok(f.call({action:"list",offset:fresh.next,revision:fresh.revision,runId:fresh.runId})); await f.run.stop();
});
test("Scheduler continuation cannot discard or reopen its predecessor board", async () => {
 const f=await fixture(); f.call({action:"create",title:"preserved"}); f.call({action:"claim",id:"t1"}); await f.run.stop(); const prior=f.run.snapshot()!;
 assert.equal(await f.run.resume(prior,DEFAULT_BUDGET),true); const next=f.run.snapshot()!;
 const entry=(data:unknown)=>({type:"custom",customType:"sepia-ultracode-run-v1",data});
 assert.notEqual(observedRun([entry(prior),entry(next)])!.reason,"recording");
 const {taskBoard,...without}=next; assert.equal(observedRun([entry(prior),entry(without)])!.reason,"recording");
 const reopened=structuredClone(next); reopened.taskBoard!.tasks[0]={id:"t1",title:"preserved",detail:"",dependsOn:[],status:"pending"};
 assert.equal(observedRun([entry(prior),entry(reopened)])!.reason,"recording"); await f.run.stop();
});

test("Scheduler lost acknowledgement preserves the claim and never reassigns uncertain work", async () => {
 const f=await fixture(); const root={}; setUltracodeRun(root,f.run); f.call({action:"create",title:"uncertain"});
 const admission=(await reserveTeamAgent(root,"worker","claim once"))!; await admission.attach(async()=>{});
 const handlers=new Map<string,any>(), session={}; let aborts=0;
 installTeamClient({registerCommand:()=>{},on:(name:string,handler:any)=>handlers.set(name,handler)} as any);
 const ctx:any={sessionManager:session,abort:()=>{aborts++;},ui:{input:async(title:string,placeholder:string)=>{
  const request=JSON.parse(placeholder);const reply=await admission.relay({type:"extension_ui_request",id:"wire",method:"input",title,placeholder} as any) as any;
  return request.op==="tasks" ? undefined : reply.value;
 }}};
 handlers.get("session_start")({},ctx); await handlers.get("tool_call")({toolCallId:"claim",toolName:"team_tasks"},ctx);
 assert.equal(await requestTeamTasks(session,"claim",{action:"claim",id:"t1"}),undefined);
 assert.equal(aborts,1); assert.equal(f.saved.at(-1)!.taskBoard!.tasks[0].status,"claimed");
 await admission.finish("failed"); assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].status,"interrupted");
 assert.equal(f.call({action:"claim",id:"t1"}),undefined); await f.run.stop();
});
