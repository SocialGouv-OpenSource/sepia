import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { taskPublication } from "../supervisor/task-publication.ts";
import type { TaskLaunchPlan } from "../supervisor/task-orders.ts";
import type { TaskResult } from "../supervisor/task-worker.ts";
function fixture(){
 const file=join(mkdtempSync(join(tmpdir(),"task-publication-")),"session.jsonl"),publication=randomUUID();
 const plan:TaskLaunchPlan={owner:randomUUID(),run:randomUUID(),task:"t1",actor:randomUUID(),claim:randomUUID(),branch:"before",generation:1,agent:"general",definition:"a".repeat(64)};
 const result:TaskResult={nativeOK:true,checkpoint:{turn:1,text:"verified",truncated:false,outcome:"completed"}};
 const rows:any[]=[{type:"session",id:randomUUID()},{id:"before",parentId:null,type:"custom",customType:"old",data:{}},
  {id:"state",parentId:"before",type:"custom",customType:"sepia-ultracode-run-v1",data:{id:plan.run,teamDelta:[{id:plan.actor,status:"completed",checkpoint:structuredClone(result.checkpoint)}],taskDelta:[{id:"t1",owner:plan.actor,claim:plan.claim,isolation:{run:plan.run,actor:plan.actor,claim:plan.claim},status:"completed",result:"verified"}],taskPublication:{version:1,plan,publication,...result}}}];
 const write=()=>writeFileSync(file,rows.map(r=>JSON.stringify(r)).join("\n")+"\n");write();return {file,plan,result,publication,rows,write};
}
it("task publication requires the exact durable checkpoint on the selected ancestor branch",()=>{
 const f=fixture();assert.equal(taskPublication(f.file,f.plan,f.result,f.publication,"state"),true);
 for(const field of ["branch","owner","run","actor","claim","definition"]){assert.equal(taskPublication(f.file,{...f.plan,[field]:"foreign"},f.result,f.publication,"state"),false);}
 assert.equal(taskPublication(f.file,f.plan,{...f.result,nativeOK:false},f.publication,"state"),false);
 assert.equal(taskPublication(f.file,f.plan,f.result,randomUUID(),"state"),false);
 for(const change of [(r:any[])=>{r[2].parentId="sibling";},(r:any[])=>{r[2].data.taskDelta[0].status="claimed";},(r:any[])=>{r[2].data.teamDelta[0].checkpoint.text="different";},(r:any[])=>{r[2].data.taskDelta[0].isolation.claim=randomUUID();},(r:any[])=>{r.push(r[2]);}]){
  const g=fixture();change(g.rows);g.write();assert.equal(taskPublication(g.file,g.plan,g.result,g.publication,"state"),false);
 }
});
it("task publication refuses missing, partial and linked transcripts without inventing success",()=>{
 const f=fixture();writeFileSync(f.file,JSON.stringify(f.rows.at(-1)));assert.equal(taskPublication(f.file,f.plan,f.result,f.publication,"state"),false);
 f.write();symlinkSync(f.file,f.file+".link");assert.equal(taskPublication(f.file+".link",f.plan,f.result,f.publication,"state"),false);
 assert.equal(taskPublication(f.file+".absent",f.plan,f.result,f.publication,"state"),false);
});
