import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { invocation } from "../supervisor/public-start.ts";
import { reviewAction, reviewTaskFiles } from "../supervisor/task-service.ts";
import type { TaskAttempt, TaskWorkspaceStore } from "../supervisor/task-workspace-store.ts";

const id="task-"+"a".repeat(59),file="b".repeat(64),cursor="p1.0.65536."+"c".repeat(96);
const session="00000000-0000-0000-0000-000000000001.jsonl",prefix=["self","tasks","--session",session];
const page={action:"review",id,view:"file",file} as const;

it("task pages take only one file ID and an optional bounded cursor",()=>{
 for(const next of [undefined,cursor]){
  const request=next?{...page,cursor:next}:page;
  const args=[...prefix,"review",id,"--file="+file,...next?["--cursor="+next]:[]];
  assert.deepEqual(invocation(args),{mode:"task-review",session,request});
  assert.deepEqual(reviewAction(request),request);
 }
 for(const change of [{file:0},{file:undefined},{file:"path"},{file:"F".repeat(64)},{file:file+"0"},{view:"write"},{view:undefined},
  {peer:id},{path:"file"},{confirm:true},{files:[file]},{revision:file},{cursor:""},{cursor:"p1.00.0."+"a".repeat(96)},
  {cursor:undefined},{cursor:cursor+"1"},{cursor:"p1.0.100000000."+"a".repeat(96)},{cursor:cursor.replace("p1","p2")}]){
  assert.throws(()=>reviewAction({...page,...change}),/SEPIA_TASK_REFUSED/);
 }
 for(const args of [["--cursor="+cursor],["--file=file"],["--file="+file,"--cursor="],["--file="+file,"--confirm="+file],
  ["--file="+file,"--cursor="+cursor,"extra"],["--file="+file,"--file="+file],["--file="+file,"x-cursor="+cursor],["--edit="+file]]){
  assert.throws(()=>invocation([...prefix,"review",id,...args]),/SEPIA_BOOTSTRAP_REFUSED/);
 }
 for(const action of ["apply","undo"]){
  const revision="preview-v1-"+"d".repeat(96);
  assert.throws(()=>invocation([...prefix,action,id,revision,"--confirm="+file]));
  assert.throws(()=>reviewAction({action,id,revision,files:[file],confirm:true}));
 }
});

const block={index:0,baseStart:0,baseLines:1,resultStart:0,resultLines:1,offset:65536,bytes:65538,text:"x\n"};
const fragment={file,mode:"file",path:"code.txt",kind:"modify",header:"--- a/code.txt\n+++ b/code.txt\n",total:1,coarse:false,blocks:[block]};

// Synthetic private control pipe, exercising the real path/permission pass.
function setup(){
 const data=mkdtempSync(join(tmpdir(),"sepia-page-"));
 const Vault=join(data,"sandbox-v1"),Project=join(data,"checkout"),program=join(data,"controller.mjs");
 const policy=join(Project,".pi/sepia");
 for(const dir of [policy,Vault])mkdirSync(dir,{recursive:true});
 const source={Project,Vault,Selection:["code.txt"],Policy:{}} as Parameters<typeof reviewTaskFiles>[1];
 const record={native:id,task:"t1",run:"run",phase:"settled",outcome:"completed",publication:"confirmed"} as TaskAttempt;
 const records:TaskAttempt[]=[record];
 const store={list:(owner:string)=>{assert.equal(owner,"owner");return records;}} as TaskWorkspaceStore;
 const log=join(data,"packets");
 const packets=()=>readFileSync(log,"utf8").trim().split("\n").map(line=>JSON.parse(line));
 const controller=(change:object={},otherPath="code.txt")=>writeFileSync(program,[
  "#!"+process.execPath,
  "import { appendFileSync, readFileSync } from 'node:fs';",
  "const r=JSON.parse(readFileSync(3,'utf8'));",
  "appendFileSync("+JSON.stringify(log)+",JSON.stringify(r)+'\\n');",
  "const path=r.ID==="+JSON.stringify(id)+"?'code.txt':"+JSON.stringify(otherPath)+";",
  "const id=r.ID==="+JSON.stringify(id)+"?'b'.repeat(64):'e'.repeat(64);",
  "const base={version:1,task:r.ID,completed:[],changes:[]};",
  "if(r.Action==='paths')console.log(JSON.stringify({...base,status:'paths',changes:[{id,path,kind:'modify'}],revision:'a'.repeat(64)}));",
  "else if(r.Action==='review'&&r.Preview)console.log(JSON.stringify({...base,status:'preview',revision:'preview-v1-'+'a'.repeat(96),preview:"+JSON.stringify(fragment)+",..."+JSON.stringify(change)+"}));",
  "else process.exit(1);",
 ].join("\n"),{mode:0o700});
 controller();
 return {data,policy,program,source,record,records,store,packets,controller};
}

it("task pages bind the native response and recheck changed permissions",async()=>{
 const x=setup();
 const request=()=>reviewTaskFiles(x.program,x.source,x.store,"owner",{...page,cursor});
 const result=await request();
 assert.equal(result.status,"preview");
 const sent=x.packets();
 assert.equal(sent.length,2);
 assert.equal(sent[0].Action,"paths");
 assert.equal(sent[1].Action,"review");
 assert.deepEqual(sent[1].Preview,{File:file,Cursor:cursor});
 assert.deepEqual(sent[1].Access.Allowed,[file]);
 assert.equal(sent[1].Confirm,undefined);
 const invalidPages=[
  {file,mode:"file",blocks:[]},{...fragment,file:"e".repeat(64)},{...fragment,mode:"merge"},
  {...fragment,kind:"add"},{...fragment,path:"another.txt"},{...fragment,path:"another.txt",header:"--- a/another.txt\n+++ b/another.txt\n"},
  {...fragment,blocks:Array(129).fill(block)},{...fragment,blocks:[]},{...fragment,header:"other"},
  {...fragment,next:cursor},{...fragment,total:2,next:cursor},
  ...[{index:1},{offset:0},{bytes:65539},{baseLines:65537},{resultStart:65536},{text:"x".repeat(65537),bytes:131073},{text:""}].map(change=>({...fragment,blocks:[{...block,...change}]}))
 ];
 for(const invalid of [{revision:file},{changes:[{}]},{completed:[file]},{status:"review"},...invalidPages.map(preview=>({preview}))]){
  x.controller(invalid);
  await assert.rejects(request(),/SEPIA_TASK_REFUSED/);
 }
 x.controller({preview:{...fragment,blocks:[{...block,bytes:65539}],next:"p1.0.65538."+"d".repeat(96)}});
 await request();
 x.controller();
 writeFileSync(join(x.policy,"permissions.json"),JSON.stringify({ask:["read(code.txt)"]}));
 await assert.rejects(request(),/SEPIA_TASK_REFUSED/);
 assert.equal(x.packets().at(-1).Action,"paths");
});

const merge={...page,view:"merge"} as const;
const compare={...page,view:"project"} as const;
const first={...block,offset:0,bytes:2};
const mergedPage={...fragment,mode:"merge",projectState:"compatible",blocks:[{...first,source:"both"}],
 merge:{status:"clean",conflictCount:0,conflicts:[]}};
const conflictPage={...mergedPage,projectState:"not-checked",total:0,header:"",blocks:[],
 merge:{status:"conflict",reason:"overlap",conflictCount:1,conflicts:[{baseStart:1,baseLines:2,primary:0,peer:0}]}};

it("task merge views cannot select a sibling, path or patch from either interface",()=>{
 for(const request of [merge,compare]){
  const option="--"+request.view+"="+file;
  assert.deepEqual(invocation([...prefix,"review",id,option]),{mode:"task-review",session,request});
  assert.deepEqual(invocation([...prefix,"review",id,option,"--cursor="+cursor]),
   {mode:"task-review",session,request:{...request,cursor}});
  for(const arg of ["--file="+file,"--confirm="+file,"--peer="+id,"--project="+file]){
   assert.throws(()=>invocation([...prefix,"review",id,option,arg]));
  }
  for(const extra of [{peer:id},{Peer:id},{project:"/tmp"},{selection:[]},{path:"code.txt"},{patch:"edit"},{confirm:true},{content:"x"}]){
   assert.throws(()=>reviewAction({...request,...extra}),/SEPIA_TASK_REFUSED/);
  }
 }
 assert.throws(()=>invocation([...prefix,"merge",id,"--file="+file]));
});

function pair(){
 const x=setup();
 const sibling={...x.record,native:"task-"+"d".repeat(59),task:"t2",revision:2} as TaskAttempt;
 x.records.push(sibling);
 x.controller({preview:mergedPage});
 const request=()=>reviewTaskFiles(x.program,x.source,x.store,"owner",merge);
 return {...x,sibling,request};
}

it("task merge derives both authorized file IDs from confirmed siblings of one launch",async()=>{
 const x=pair();
 const archive=x.sibling.native+"."+"e".repeat(64);
 Object.assign(x.sibling,{phase:"archived",archive});
 const r=await x.request();
 assert.deepEqual("peer" in r?r.peer:undefined,{task:"t2",id:x.sibling.native,file:"e".repeat(64)});
 const sent=x.packets();
 assert.deepEqual(sent.map(r=>[r.Action,r.ID]),[["paths",id],["paths",archive],["review",id]]);
 assert.deepEqual(sent[2].Preview,{File:file,Cursor:"",Peer:{ID:archive,File:"e".repeat(64),Access:{Allowed:["e".repeat(64)],Digests:Array(5).fill("absent")}}});
 assert.equal(sent[2].Confirm,undefined);
 x.controller({preview:conflictPage});
 assert.equal((await x.request()).status,"preview");
 // The peer's rules are independent, including its archived result layer.
 const folder=join(x.source.Vault,"archives",archive,"control/workspace/current/.pi/sepia");
 mkdirSync(folder,{recursive:true});
 writeFileSync(join(folder,"permissions.json"),JSON.stringify({deny:["read(code.txt)"]}));
 await assert.rejects(x.request(),/SEPIA_TASK_REFUSED/);
 assert.equal(x.packets().at(-1).Action,"paths");
});

it("task merge refuses unavailable peers, different paths and registry changes",async()=>{
 for(const part of [{publication:"unconfirmed"},{outcome:"stopped"},{phase:"deleted"},{phase:"releasing"},{run:"other"}]){
  const x=pair();
  Object.assign(x.sibling,part);
  await assert.rejects(x.request(),/SEPIA_TASK_REFUSED/);
 }
 const x=pair();
 x.records.pop();
 await assert.rejects(x.request(),/SEPIA_TASK_REFUSED/);
 x.records.push(x.sibling);
 x.controller({preview:mergedPage},"code.txt/nested");
 await assert.rejects(x.request(),/SEPIA_TASK_REFUSED/);
 const y=pair();
 let calls=0;
 y.store.list=()=>++calls<3?y.records:[y.record,{...y.sibling,revision:y.sibling.revision+1}];
 await assert.rejects(y.request(),/SEPIA_TASK_REFUSED/);
 assert.equal(y.packets().at(-1).Action,"review");
});

it("task merge validates provenance, conflict coordinates and project state",async()=>{
 const x=pair();
 x.controller({preview:mergedPage,unexpected:"local"});
 await assert.rejects(x.request(),/SEPIA_TASK_REFUSED/);
 for(const bad of [{...mergedPage,unexpected:"local"},{...mergedPage,merge:{...mergedPage.merge,unexpected:"local"}},
  {...mergedPage,blocks:[{...first,source:"both",unexpected:"local"}]},
  {...conflictPage,merge:{...conflictPage.merge,conflicts:[{...conflictPage.merge.conflicts[0],unexpected:"local"}]}},
  {...mergedPage,projectState:"unchecked"},{...mergedPage,merge:undefined},{...mergedPage,blocks:[first]},
  {...mergedPage,blocks:[{...first,source:"human"}]},{...conflictPage,blocks:mergedPage.blocks},
  {...conflictPage,projectState:"unchanged"},{...conflictPage,merge:{...conflictPage.merge,conflictCount:0}},
  {...conflictPage,merge:{...conflictPage.merge,conflicts:[{baseStart:65536,baseLines:1,primary:0,peer:0}]}}]){
  x.controller({preview:bad});
  await assert.rejects(x.request(),/SEPIA_TASK_REFUSED/);
 }
 const y=setup();
 const request=()=>reviewTaskFiles(y.program,y.source,y.store,"owner",compare);
 y.controller({preview:{...fragment,blocks:[first],mode:"project",projectState:"conflict"}});
 assert.equal((await request()).status,"preview");
 assert.deepEqual(y.packets().at(-1).Preview,{File:file,Cursor:"",CompareProject:true});
 y.controller({preview:{...fragment,blocks:[first],mode:"project"}});
 await assert.rejects(request(),/SEPIA_TASK_REFUSED/);
});
