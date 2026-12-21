import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { invocation } from "../supervisor/public-start.ts";
import { reviewAction, reviewTaskFiles, type TaskReviewAction } from "../supervisor/task-service.ts";
import { randomUUID } from "node:crypto";
import { type TaskAttempt, TaskWorkspaceStore } from "../supervisor/task-workspace-store.ts";

const id="task-"+"a".repeat(59),peer="task-"+"b".repeat(59),file="c".repeat(64),other="d".repeat(64);
const revision="blocks-v1-"+"e".repeat(96),partial="block-page-v1-"+"f".repeat(96);
const cursor="p1.1.0."+"a".repeat(96);
const session="00000000-0000-0000-0000-000000000001.jsonl",prefix=["self","tasks","--session",session];
const selection={id,file,blocks:[0,4]};
const plan={...selection,action:"review" as const,view:"blocks" as const};
const write={...selection,action:"apply" as const,view:"blocks" as const,revision,confirm:true as const};
const invalid=/SEPIA_TASK_REFUSED/;

it("block plans and confirmations share a closed canonical CLI and GUI grammar",()=>{
 for(const merged of [false,true]){
  const mode=merged?"merged-blocks":"blocks";
  for(const action of ["apply","undo"]){
   const view=action==="undo"?"undo-"+mode:mode;
   const option="--"+view+"="+file+":0,4";
   const confirm="--confirm-"+mode+"="+file+":0,4";
   for(const next of [undefined,cursor]){
    const args=[...prefix,"review",id,option,...next?["--cursor="+next]:[]];
    const request={...plan,view,...next?{cursor:next}:{}};
    assert.deepEqual(invocation(args),{mode:"task-review",session,request});
    assert.deepEqual(reviewAction(request),request);
   }
   const command=[...prefix,action,id,revision,confirm];
   const request={...write,action,view:mode};
   assert.equal(command.length,8);
   assert.deepEqual(invocation(command),{mode:"task-review",session,request});
   assert.deepEqual(reviewAction(request),request);
   for(const args of [
    ["review",id,confirm],["review",id,option,"--cursor="],["review",id,option,"--file="+file],
    ["review",id,option,"--cursor="+cursor,"extra"],[action,id,revision,option],[action,id,revision,confirm,"x"],
    [action,id,revision,"--confirm="+file],[action,id,revision,"--confirm-undo-blocks="+file+":0,4"],
    [action,id,partial,confirm],[action,id,"preview-v1-"+"a".repeat(96),confirm],[action,id,"a".repeat(96),confirm],
   ])assert.throws(()=>invocation([...prefix,...args]),/SEPIA_BOOTSTRAP_REFUSED/);
  }
 }
 const max=Array.from({length:128},(_,i)=>65535-127+i);
 assert.deepEqual(reviewAction({...plan,blocks:max}),{...plan,blocks:max});
 assert.deepEqual(invocation([...prefix,"review",id,"--blocks="+file+":"+max.join(",")]),{mode:"task-review",session,request:{...plan,blocks:max}});
 for(const raw of ["","-0","-1","1.0","00","1,02","65536","1,","0,,2","2,1","1,1","2:4","1 ,2","1.5","3e2","0x10","x","0,"+max.join(","),"1".repeat(2048)]){
  assert.throws(()=>invocation([...prefix,"review",id,"--blocks="+file+":"+raw]),/SEPIA_BOOTSTRAP_REFUSED/);
 }
 for(const values of [[],[-0],[-1],[0.2],[65536],[0,...max],[4,2],[0,0],[undefined],[false],["1"],new Array(1),[NaN],[Infinity],undefined,null,"0,4"]){
  for(const op of [plan,write])assert.throws(()=>reviewAction({...op,blocks:values}),invalid);
 }
 for(const extra of [{file:"path"},{file:file.toUpperCase()},{id:"x"},{id:undefined},{view:"merge"},{indices:[2]},
   {project:"x"},{peer},{context:revision},{path:"code.txt"},{patch:"+"},{files:[file]},{text:"x"},{undo:false}]){
  for(const op of [plan,write])assert.throws(()=>reviewAction({...op,...extra}),invalid);
 }
 for(const extra of [{cursor:""},{cursor:undefined},{cursor:"p1.0.00."+"a".repeat(96)},{confirm:true},{revision}])
  assert.throws(()=>reviewAction({...plan,...extra}),invalid);
 for(const extra of [{cursor},{confirm:false},{confirm:1},{confirm:undefined},{revision:partial},{revision:file},{view:"undo-blocks"},{action:"review"}])
  assert.throws(()=>reviewAction({...write,...extra}),invalid);
 const copy=reviewAction(plan);
 assert.ok("blocks" in copy&&copy.blocks!==plan.blocks);
});

const fragment={index:0,baseStart:1,baseLines:1,resultStart:1,resultLines:1,offset:0,bytes:2,text:"x\n"};
const later={...fragment,index:4,baseStart:7,resultStart:7};
const ready={file,path:"code.txt",kind:"modify",mode:"blocks",header:"--- a/code.txt\n+++ b/code.txt\n",total:2,coarse:false,blocks:[fragment,later]};
const merged={...ready,mode:"merged-blocks",blocks:[{...fragment,source:"primary"},{...later,source:"peer"}]};

// Substitute only the private native transport. Run the operator registry
// checks and permission pass in the real supervisor.
function fixture(paired=false){
 const dir=mkdtempSync(join(tmpdir(),"sepia-blocks-"));
 const Vault=join(dir,"vault"),Project=join(dir,"project"),program=join(dir,"controller.mjs");
 const policy=join(Project,".pi/sepia");
 for(const folder of [policy,Vault])mkdirSync(folder,{recursive:true});
 const source={Project,Vault,Selection:["code.txt"],Policy:{}} as Parameters<typeof reviewTaskFiles>[1];
 const record={owner:"owner",native:id,task:"t1",run:"run",phase:"settled",outcome:"completed",publication:"confirmed",revision:1} as TaskAttempt;
 const sibling={...record,native:peer,task:"t2"} as TaskAttempt;
 const attempts=paired?[record,sibling]:[record];
 const log=join(dir,"packets");
 const packets=()=>readFileSync(log,"utf8").trim().split("\n").map(line=>JSON.parse(line));
 let held=false,writes=0,lists=0;
 const store={
  list:(owner:string)=>{assert.equal(owner,"owner");lists++;return attempts;},
  async withReview(expected:TaskAttempt,run:()=>Promise<unknown>){
   assert.deepEqual(expected,record);
   assert.equal(held,false);
   writes++;held=true;try{return await run();}finally{held=false;}
  }
 } as unknown as TaskWorkspaceStore;
 const dispatch=(op:TaskReviewAction)=>reviewTaskFiles(program,source,store,"owner",op);
 const controller=(planChange:object={},writeChange:object={},rival:object={},kind="modify",tornPeer=false)=>writeFileSync(program,[
  "#!"+process.execPath,
  "import { appendFileSync, readFileSync } from 'node:fs';",
  "const r=JSON.parse(readFileSync(3,'utf8'));",
  "appendFileSync("+JSON.stringify(log)+",JSON.stringify(r)+'\\n');",
  "const current=r.ID.startsWith("+JSON.stringify(id)+");",
  "const change={path:'code.txt',id:current?"+JSON.stringify(file)+":"+JSON.stringify(other)+",kind:"+JSON.stringify(kind)+",...current?{}:"+JSON.stringify(rival)+"};",
  "const base={version:1,task:r.ID,completed:[],changes:[],revision:"+JSON.stringify(revision)+"};",
  "const torn=!current&&"+tornPeer+";",
  "if(r.Action==='paths')console.log(JSON.stringify({...base,status:torn?'recovery':'paths',changes:[change],revision:torn?'':'0'.repeat(64)}));",
  "else if(r.Action==='review'&&r.Blocks)console.log(JSON.stringify({...base,status:'plan',preview:"+JSON.stringify(ready)+",..."+JSON.stringify(planChange)+"}));",
  "else if(r.Action==='review'&&"+tornPeer+")console.log(JSON.stringify({...base,status:'review',revision:'0'.repeat(64),changes:[change]}));",
  "else if(['apply','undo'].includes(r.Action)&&r.Blocks)console.log(JSON.stringify({...base,status:'complete',completed:["+JSON.stringify(file)+"],..."+JSON.stringify(writeChange)+"}));",
  "else process.exit(1);",
 ].join("\n"),{mode:0o700});
 controller();
 return {dir,program,source,record,sibling,attempts,policy,Vault,packets,controller,dispatch,store,writes:()=>writes,lists:()=>lists};
}

it("block plans verify selection, native scope, page boundaries and permissions",async()=>{
 const x=fixture();
 const read=()=>x.dispatch(plan);
 const first=await read();
 assert.equal(first.status,"plan");
 assert.equal(x.writes(),0);
 const sent=x.packets();
 assert.equal(sent.length,2);
 assert.equal(sent[0].Action,"paths");
 assert.equal(sent[1].Action,"review");
 const context=sent[1].Blocks.Context;
 assert.match(context,/^[a-f0-9]{96}$/);
 assert.deepEqual(sent[1].Blocks,{File:file,Indices:[0,4],Context:context,Undo:false,Cursor:""});
 assert.equal(sent[1].Confirm,undefined);
 assert.deepEqual(sent[1].Access.Allowed,[file]);
 const paged={...ready,blocks:[fragment],next:cursor};
 x.controller({preview:paged,revision:partial});
 assert.equal((await read()).revision,partial);
 x.controller({preview:{...ready,blocks:[later]}});
 assert.equal((await x.dispatch({...plan,cursor})).revision,revision);
 assert.equal(x.packets().at(-1).Blocks.Cursor,cursor);
 for(const wrong of [
  {revision:partial},{status:"preview"},{revision:"preview-v1-"+"b".repeat(96)},{task:peer},{changes:[{}]},{completed:[file]},{uncertain:file},
  {preview:paged},{preview:{...paged,next:"p1.4.0."+"a".repeat(96)},revision:partial},
  ...[{mode:"file"},{file:other},{kind:"delete"},{path:"other"},{total:5},{total:1,blocks:[fragment]},{blocks:[fragment]},
   {blocks:[fragment,{...later,index:1}]},{blocks:[later,fragment]},{blocks:[fragment,{...later,source:"both"}]},
   {blocks:[{...fragment,bytes:3},later]},{blocks:[{...fragment,text:""},later]},{blocks:[fragment,{...later,offset:1}]},
   {projectState:"compatible"},{merge:{}},{privateText:"x"}].map(change=>({preview:{...ready,...change}})),
 ]){
  x.controller(wrong);
  await assert.rejects(read(),invalid);
 }
 x.controller();
 writeFileSync(join(x.policy,"permissions.json"),JSON.stringify({ask:["read(code.txt)"]}));
 await assert.rejects(read(),invalid);
 await assert.rejects(x.dispatch(write),invalid);
 assert.equal(x.packets().at(-1).Action,"paths");
});

it("block writes require an exact native receipt inside the review transaction",async()=>{
 const x=fixture();
 await x.dispatch(plan);
 const context=x.packets().at(-1).Blocks.Context;
 for(const action of ["apply","undo"] as const){
  const count=x.writes();
  const result=await x.dispatch({...write,action});
  assert.equal(result.status,"complete");
  assert.deepEqual(result.completed,[file]);
  assert.equal(x.writes(),count+1);
  const packet=x.packets().at(-1);
  assert.equal(packet.Action,action);
  assert.equal(packet.Confirm,true);
  assert.equal(packet.Revision,revision);
  assert.equal(packet.Files,undefined);
  assert.equal(packet.Preview,undefined);
  assert.deepEqual(packet.Blocks,{Context:context,File:file,Indices:[0,4],Undo:action==="undo"});
 }
 for(const change of [{revision:"blocks-v1-"+"a".repeat(96)},{completed:[]},{completed:[file,other]},{completed:[other]},
     {uncertain:file},{status:"partial"},{status:"partial",completed:[],uncertain:other},{changes:[{}]},{preview:ready},{status:"plan"},{detail:"x"}]){
  x.controller({},change);
  await assert.rejects(x.dispatch(write),invalid);
 }
 for(const body of [{},{uncertain:file}]){
  x.controller({},{status:"partial",completed:[],...body});
  const partial=await x.dispatch(write);
  assert.equal(partial.status,"partial");
  assert.deepEqual(partial.completed,[]);
 }
 for(const kind of ["add","delete"]){
  const deleting=kind==="add";
  const inverse={...ready,mode:"undo-blocks",kind:deleting?"delete":"add",
   header:deleting?"--- a/code.txt\n+++ /dev/null\n":"--- /dev/null\n+++ b/code.txt\n"};
  x.controller({preview:inverse},{},{},kind);
  await x.dispatch({...plan,view:"undo-blocks"});
 }
});

it("block operations bind the confirmed sibling, including after archival",async()=>{
 const x=fixture(true);
 const request={...plan,view:"merged-blocks"} as const;
 x.sibling.phase="archived";
 x.sibling.archive=peer+"."+"8".repeat(64);
 x.controller({preview:merged});
 const reported=await x.dispatch(request);
 assert.ok("peer" in reported);
 assert.deepEqual(reported.peer,{task:"t2",id:peer,file:other});
 const pair=x.packets().at(-1).Blocks;
 assert.equal(pair.Peer.File,other);
 assert.equal(pair.Peer.ID,x.sibling.archive);
 assert.deepEqual(pair.Peer.Access.Allowed,[other]);
 assert.equal(pair.Undo,false);
 for(const action of ["apply","undo"] as const){
  await x.dispatch({...write,view:"merged-blocks",action});
  assert.deepEqual(x.packets().at(-1).Blocks,{File:file,Indices:[0,4],Undo:action==="undo",Context:pair.Context,Peer:pair.Peer});
 }
 x.controller({preview:{...merged,mode:"undo-merged-blocks"}});
 const inverse=await x.dispatch({...request,view:"undo-merged-blocks"});
 assert.ok("peer" in inverse);
 assert.deepEqual(inverse.peer,reported.peer);
 assert.deepEqual(x.packets().at(-1).Blocks,{...pair,Undo:true,Cursor:""});
 x.controller({preview:{...merged,blocks:[fragment,later]}});
 await assert.rejects(x.dispatch(request),invalid);
 x.controller({preview:merged},{},{path:"code.txt.other"});
 await assert.rejects(x.dispatch(request),invalid);
 x.controller({preview:merged});
 const peerPolicy=join(x.Vault,"archives",x.sibling.archive,"control/workspace/current/.pi/sepia");
 mkdirSync(peerPolicy,{recursive:true});
 writeFileSync(join(peerPolicy,"permissions.json"),JSON.stringify({deny:["read(code.txt)"]}));
 await assert.rejects(x.dispatch(request),invalid);
 await assert.rejects(x.dispatch({...write,view:"merged-blocks"}),invalid);
 assert.equal(x.packets().at(-1).Action,"paths");
 x.sibling.phase="deleted";
 await assert.rejects(x.dispatch(request),invalid);
 x.sibling.phase="running";
 await assert.rejects(x.dispatch(write),invalid);
 x.sibling.phase="settled";
 x.sibling.publication="unconfirmed";
 await assert.rejects(x.dispatch(request),invalid);
 x.attempts.pop();
 await assert.rejects(x.dispatch(request),invalid);
});

it("single block plans refuse a sibling owner and bind the registry snapshot",async()=>{
 const x=fixture(true);
 await x.dispatch(plan);
 const packet=x.packets().at(-1);
 assert.equal(packet.Blocks.Peer,undefined);
 x.sibling.revision++;
 await x.dispatch(plan);
 assert.notEqual(x.packets().at(-1).Blocks.Context,packet.Blocks.Context);
 x.controller({}, {}, {held:true});
 await assert.rejects(x.dispatch(plan),invalid);
 await assert.rejects(x.dispatch(write),invalid);
 await assert.rejects(x.dispatch({action:"apply",id,files:[file],confirm:true,revision:file}),invalid);
 assert.equal(x.packets().at(-1).Action,"paths");
 x.controller({}, {}, {held:true,path:"other.txt"});
 await x.dispatch(plan);
 for(const who of ["record","sibling"] as const){
  const y=fixture(true);
  y.store.list=()=>y.attempts.map(row=>row===y[who]&&++reads===3?{...row,revision:9}:row);
  let reads=0;
  await assert.rejects(y.dispatch(plan),invalid);
 }
});

const incident={state:"uncertain",id:file,path:"code.txt",kind:"modify",lastAction:"apply",
 recovery:".sepia-"+"1".repeat(32),appliedBlocks:[0],pendingBlocks:[4],blockMode:"merge"};
const diagnosticRows=[{...incident,diff:"unselected text"},{...incident,path:"changed.txt"},{...incident,kind:"delete"},
 {...incident,id:other,path:".hidden"},{state:"apply",id:other}];
function interruptedController(program:string,native:string,rows:object[],torn=false,first:object={},last:object={}){
 const changes=[{id:file,path:"code.txt",kind:"modify"},{id:other,path:".hidden",kind:"modify"}];
 writeFileSync(program,[
  "#!"+process.execPath,
  "import { readFileSync } from 'node:fs';",
  "const r=JSON.parse(readFileSync(3,'utf8'));",
  "if(r.ID!=="+JSON.stringify(native)+"||r.Blocks||r.Preview||r.Confirm)process.exit(1);",
  "const base={version:1,task:r.ID,completed:[],revision:"+JSON.stringify(torn?"":"1".repeat(64))+"};",
  "if(r.Action==='paths')console.log(JSON.stringify({...base,..."+JSON.stringify({status:torn?"recovery":"paths",changes,...first})+"}));",
  "else if(r.Action==='review')console.log(JSON.stringify({...base,..."+JSON.stringify({status:torn?"recovery":"review",changes:rows,...last})+"}));",
  "else process.exit(1);"
 ].join("\n"),{mode:0o700});
}

it("a second client claiming the archive cannot hide a paired recovery or authorize a write",async()=>{
 const x=fixture();
 const dir=join(x.dir,"agent");
 mkdirSync(dir,{mode:0o700});
 const owner=randomUUID(),run=randomUUID();
 const applying=new TaskWorkspaceStore(dir),deleting=new TaskWorkspaceStore(dir);
 const settled=async(task:string)=>{
  let record=await applying.reserve(owner,{run,task,claim:randomUUID(),actor:randomUUID()},()=>true);
  record=await applying.transition(record,"running",undefined,()=>true);
  record=await applying.transition(record,"reaped","completed",()=>true);
  return applying.published(record,()=>true);
 };
 const a=await settled("t1");
 let b=await settled("t2");
 b=await deleting.beginRelease(b,other,()=>true);
 const inspect=()=>reviewTaskFiles(x.program,x.source,applying,owner,{action:"review",id:a.native});
 interruptedController(x.program,a.native,diagnosticRows);
 assert.deepEqual((await inspect()).changes,[incident]);
 await assert.rejects(reviewTaskFiles(x.program,x.source,applying,owner,{...write,id:a.native}),invalid);
 b=await deleting.released(b,b.native+"."+other,()=>true);
 const captured=b;
 // The refused write invalidated any prior storage inspection of a.
 const latest=applying.list(owner).find(row=>row.native===a.native)!;
 assert.equal(latest.revision,a.revision+1);
 // The peer archive was inspected before the incident. Its owner row is
 // unchanged after the first client's native publication lost its reply.
 await applying.withReview(latest,async()=>{
  await assert.rejects(deleting.beginDelete(captured,file,()=>true),/locked/);
 });
 b=await deleting.beginDelete(captured,file,()=>true);
 assert.equal(b.phase,"deleting");
 const report=await inspect();
 assert.deepEqual(report.changes,[incident]);
 assert.equal(report.revision,"");
 assert.deepEqual(report.completed,[]);
 for(const request of [plan,write]){
  await assert.rejects(reviewTaskFiles(x.program,x.source,applying,owner,{...request,id:a.native}),invalid);
 }
 interruptedController(x.program,a.native,[{...incident,state:"apply"}]);
 await assert.rejects(inspect(),invalid);
 assert.equal(deleting.list(owner).find(row=>row.native===b.native)?.phase,"deleting");
});

it("a torn final receipt permits only a names-checked recovery summary",async()=>{
 const x=fixture();
 const read=()=>x.dispatch({action:"review",id});
 const setup=(first:object={},last:object={})=>interruptedController(x.program,id,diagnosticRows,true,first,last);
 setup();
 const report=await read();
 assert.deepEqual(report.changes,[incident]);
 assert.equal(report.revision,"");
 const disallowed:TaskReviewAction[]=[plan,write,{action:"review",file,view:"file",id},
  {action:"apply",files:[file],confirm:true,revision:file,id}];
 for(const op of disallowed)await assert.rejects(x.dispatch(op),invalid);
 for(const bad of [{revision:file},{completed:[file]},{status:"paths"},{preview:{}},{changes:[]}]){
  setup(bad);
  await assert.rejects(read(),invalid);
  setup({},bad);
  await assert.rejects(read(),invalid);
 }
 setup({changes:[{id:file,path:"changed.txt",kind:"delete"}]});
 await assert.rejects(read(),invalid);
 setup({},{status:"review",revision:file});
 await assert.rejects(read(),invalid);
 setup();
 const prior=x.store.list;
 let reads=0;
 x.store.list=(owner:string)=>++reads===3?[]:prior(owner);
 await assert.rejects(read(),invalid);
 const paired=fixture(true);
 // A peer in this state cannot participate in planning or confirmation.
 paired.controller({preview:merged},{},{},"modify",true);
 await assert.rejects(paired.dispatch({...plan,view:"merged-blocks"}),invalid);
 // With no focused view, only the partner check stops a combined summary.
 await assert.rejects(paired.dispatch({action:"review",id}),invalid);
 const namesOnly=[["paths",id],["paths",peer]];
 assert.deepEqual(paired.packets().map(r=>[r.Action,r.ID]),[...namesOnly,...namesOnly]);
});
