import assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";
import { UltracodeRun, DEFAULT_BUDGET, observedRun, restoredRun, type RunSnapshot } from "../extensions/shared/ultracode-run.ts";
async function fixture(){
 const snapshots:RunSnapshot[]=[];const run=new UltracodeRun(s=>{snapshots.push(s);},()=>{},()=>0);
 await run.begin({...DEFAULT_BUDGET,agents:1});run.anchorRequest("request1");
 assert.ok(run.admitTool("create",undefined,"team_tasks"));assert.ok(run.tasks("lead",{action:"create",title:"implement bounded change"},"create"));run.result("create",false);
 await run.stop();const source=run.snapshot()!;assert.equal(source.taskBoard!.tasks[0].status,"pending");
 await run.resume(source,source.budget);return {run,snapshots,actor:randomUUID(),claim:randomUUID()};
}
it("isolated task admission publishes the team budget, actor, claim and binding atomically",async()=>{
 const f=await fixture(),before=f.snapshots.length;
 const reservation=f.run.reserveIsolatedTask("t1",f.actor,f.claim,()=>true);assert.ok(reservation);assert.equal(f.snapshots.length,before+1);
 const state=f.snapshots.at(-1)!;assert.equal(state.agents,1);assert.equal(state.team!.at(-1)!.id,f.actor);
 assert.deepEqual(state.taskBoard!.tasks[0].isolation,{run:state.id,actor:f.actor,claim:f.claim});
 assert.equal(f.run.reserveIsolatedTask("t1",randomUUID(),randomUUID(),()=>true),undefined);
 assert.equal(f.run.reserveIsolatedTask("t2",randomUUID(),randomUUID(),()=>true),undefined);
 assert.equal(f.run.snapshot()!.agents,1);await f.run.stop();assert.equal(reservation.allowed(),false);
});
it("an isolated claim refuses worker completion and waits for a successful native receipt",async()=>{
 const f=await fixture(),reservation=f.run.reserveIsolatedTask("t1",f.actor,f.claim,()=>true)!;
 const done=reservation.attach(async()=>{});
 assert.ok(f.run.admitTool("forged",f.actor,"team_tasks"));assert.equal(f.run.tasks(f.actor,{action:"complete",id:"t1",claim:f.claim,result:"worker says done"},"forged"),undefined);f.run.result("forged",false,undefined,f.actor);
 assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].status,"claimed");
 assert.equal(f.run.settleIsolatedTask("t1",f.actor,randomUUID(),{turn:1,text:"result",truncated:false,outcome:"completed"},true),false);
 assert.equal(f.run.settleIsolatedTask("t1",f.actor,f.claim,{turn:1,text:"result",truncated:false,outcome:"completed"},false),true);
 assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].status,"interrupted");done();await f.run.stop();
});
it("isolated completion is durable and a restored active claim remains interrupted without replay",async()=>{
 const f=await fixture(),reservation=f.run.reserveIsolatedTask("t1",f.actor,f.claim,()=>true)!;
 const claimed=f.run.snapshot()!;assert.equal(restoredRun(claimed)?.taskBoard?.tasks[0].status,"interrupted");
 const done=reservation.attach(async()=>{});
 assert.ok(f.run.settleIsolatedTask("t1",f.actor,f.claim,{turn:1,text:"result",truncated:false,outcome:"completed"},true));
 assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].result,"result");done();await f.run.stop();
 let priorRun:string|undefined;const teams=new Map<string,string>(),tasks=new Map<string,string>();
 const records=f.snapshots.map(s=>{
  const {team,taskBoard,...summary}=s,checkpoint=priorRun!==s.id;if(checkpoint){priorRun=s.id;teams.clear();tasks.clear();}
  const teamDelta=(team??[]).filter(m=>teams.get(m.id)!==JSON.stringify(m));for(const m of teamDelta)teams.set(m.id,JSON.stringify(m));
  const taskDelta=(taskBoard?.tasks??[]).filter(t=>tasks.get(t.id)!==JSON.stringify(t));for(const t of taskDelta)tasks.set(t.id,JSON.stringify(t));
  return {type:"custom",customType:"sepia-ultracode-run-v1",data:{...summary,...(team?{teamCount:team.length,teamDelta}:{}),...(taskBoard?{taskCount:taskBoard.tasks.length,taskRevision:taskBoard.revision,taskDelta,...(checkpoint?{taskCheckpoint:true}:{})}:{})}};
 });
 assert.equal(observedRun(records)?.taskBoard?.tasks[0].status,"completed");
 assert.equal(f.run.settleIsolatedTask("t1",f.actor,f.claim,{turn:1,text:"replacement",truncated:false,outcome:"completed"},true),false);
});
it("isolated task reservation refuses stale authority and exhausted budgets without creating a claim",async()=>{
 const f=await fixture();assert.equal(f.run.reserveIsolatedTask("t1",f.actor,f.claim,()=>false),undefined);
 assert.equal(f.run.snapshot()!.agents,0);assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].status,"pending");
 f.run.reserveAgent();assert.equal(f.run.reserveIsolatedTask("t1",f.actor,f.claim,()=>true),undefined);await f.run.stop();
});
