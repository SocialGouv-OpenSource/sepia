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
