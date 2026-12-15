import assert from "node:assert/strict";
import {it} from "node:test";
import {randomUUID,createHash} from "node:crypto";
import {mkdtempSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {taskSelection} from "../extensions/shared/task-workspace-protocol.ts";
import {invocation} from "../supervisor/public-start.ts";
import {PairedTaskPorts,pairedPreview,TaskService} from "../supervisor/task-service.ts";

it("paired launch names one or two distinct bounded tasks and no selector",()=>{
 const prefix=["self","tasks","--session","00000000-0000-0000-0000-000000000001.jsonl","launch"];
 for(const id of ["t1","t128","t128,t1","t11,t2"]){
  assert.deepEqual(taskSelection(id),id.split(","));
  assert.deepEqual(invocation([...prefix,id]),{mode:"tasks",session:prefix[3],action:"launch",id});
 }
 for(const id of ["","t0","t01","t1,t1","t2,t129","t2,t3,t4","t1,","t1, t2","*","t1\n"]){
  assert.equal(taskSelection(id),undefined);
  assert.throws(()=>invocation([...prefix,id]));
 }
 assert.equal(taskSelection(["t1","t2"]),undefined);
 assert.throws(()=>invocation([...prefix,"t1","t2"]));
});

it("paired orders share branch, run and generation but never actor, claim or task",async()=>{
 const owner=randomUUID(),definition={prompt:"work",limitMS:5000};
 const plan={owner,run:randomUUID(),task:"t1",claim:randomUUID(),actor:randomUUID(),branch:"base",generation:1,agent:"general",definition:createHash("sha256").update(JSON.stringify(definition)).digest("hex")};
 const other={...plan,task:"t2",claim:randomUUID(),actor:randomUUID()};
 const agent=mkdtempSync(join(tmpdir(),"paired-orders-"));
 const service=new TaskService(agent,owner,{closed:false} as any,"/invalid",{} as any,"en",join(agent,"transcript"));
 try{
  for(const mismatch of [{run:randomUUID()},{branch:"other"},{generation:2},{actor:plan.actor},{claim:plan.claim},{task:plan.task},{owner:randomUUID()},{definition:"0".repeat(64)}]){
   assert.throws(()=>service.operator(plan,definition,()=>true,undefined,{plan:{...other,...mismatch},definition}));
  }
  assert.throws(()=>service.operator(plan,definition,()=>true,undefined,{plan:other,definition:{...definition,limitMS:1000}}));
  const partner={plan:other,definition};
  const operator=service.operator(plan,definition,()=>true,undefined,partner);
  const request={op:"start",order:operator.order,plan,definition};
  await assert.rejects(operator.request(request));
  await assert.rejects(operator.request({...request,partner:{...partner,plan}}));
  assert.deepEqual(service.list(),[]);
  operator.close();
 }finally{await service.close();}
});

it("paired ports keep a live sibling polling during a dialog and never cross answer tickets",async()=>{
 const dialog:boolean[]=[],ports=new PairedTaskPorts(open=>dialog.push(!!open));
 const delayed=Promise.withResolvers<unknown>(),calls:unknown[]=[];
 const send=async(index:number,value:Record<string,unknown>)=>{
  calls.push([index,value.sequence,value.op]);
  if(index===0&&value.sequence===1)return delayed.promise;
  if(index===1&&value.sequence===1)return {kind:"question",ticket:"second"};
  if(value.op==="answer")return {ok:true};
  return {kind:"result",publication:index};
 };
 const poll=(index:number,sequence:number)=>ports.request({op:"next",index,sequence},send);
 const waiting=poll(0,1);
 await assert.rejects(poll(0,2));await assert.rejects(poll(2,1));
 assert.deepEqual(await poll(1,1),{kind:"question",ticket:"second"});
 await assert.rejects(ports.request({op:"dialog",index:0,ticket:"second"},send));
 assert.deepEqual(await ports.request({op:"dialog",index:1,ticket:"second"},send),{active:true});
 delayed.resolve({kind:"result",publication:0});
 assert.deepEqual(await waiting,{kind:"result",publication:0});
 ports.ended(0);assert.deepEqual(dialog,[true]);
 await assert.rejects(ports.request({op:"answer",index:1,ticket:"second",sequence:2},send));
 ports.ended(1);assert.deepEqual(dialog,[true,false]);
 await ports.request({op:"dismiss",index:1,ticket:"second"},send);
 await assert.rejects(ports.request({op:"answer",index:1,ticket:"wrong",sequence:2},send));
 await ports.request({op:"answer",index:1,ticket:"second",sequence:2},send);
 assert.deepEqual(await poll(1,3),{kind:"result",publication:1});
 assert.deepEqual(calls,[[0,1,"next"],[1,1,"next"],[1,2,"answer"],[1,3,"next"]]);
});
it("paired previews mark common paths and ancestors without undoing redaction",()=>{
 const file=(path:string)=>({state:"apply",path});
 const primary={revision:"a",changes:[file("same"),file("src/index.ts"),file("dir"),file("src2"),file("private"),{state:"blocked"}]};
 const sibling={task:"t2",slot:"slot",revision:"b",changes:[file("same"),file("src"),file("dir/child"),{state:"blocked",path:"private"}]};
 const result=pairedPreview(primary,sibling);
 assert.deepEqual(result.changes,primary.changes.map((item,i)=>i<3?{...item,competingTask:"t2"}:item));
 assert.match(result.revision,/^[0-9a-f]{96}$/);
 const prefix=["self","tasks","--session","00000000-0000-0000-0000-000000000001.jsonl"];
 const confirm=(revision:string,file="e".repeat(64))=>invocation([...prefix,"apply","task-"+"1".repeat(59),revision,"--confirm="+file]);
 assert.equal(confirm(result.revision).mode,"task-review");
 for(const bad of [63,65,80,95,97])assert.throws(()=>confirm("a".repeat(bad)));
 assert.throws(()=>confirm("g".repeat(96)));
 assert.throws(()=>confirm(result.revision,result.revision));
 assert.notEqual(pairedPreview(primary,{...sibling,revision:"c"}).revision,result.revision);
 assert.notEqual(pairedPreview(primary,{...sibling,slot:"new"}).revision,result.revision);
 assert.notEqual(pairedPreview({...primary,revision:"c"},sibling).revision,result.revision);
});
