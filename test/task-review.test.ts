import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync,mkdirSync,writeFileSync } from "node:fs";
import { reviewAccess } from "../supervisor/task-review-policy.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { invocation } from "../supervisor/public-start.ts";
import { reviewAction, reviewTaskFiles } from "../supervisor/task-service.ts";
import type { TaskAttempt, TaskWorkspaceStore } from "../supervisor/task-workspace-store.ts";

const id="task-"+"a".repeat(59),revision="b".repeat(64),files=["c".repeat(64),"d".repeat(64)];
const session="00000000-0000-0000-0000-000000000001.jsonl",prefix=["self","tasks","--session",session];
it("task review takes a slot and explicit distinct file IDs only after confirmation",()=>{
 assert.deepEqual(invocation([...prefix,"review",id]),{mode:"task-review",session,request:{action:"review",id}});
 for(const action of ["apply","undo"]){
  const valid={action,id,revision,files,confirm:true};
  const command=[...prefix,action,id,revision,"--confirm="+files.join(",")];
  assert.equal(command.length,8,"strict bootstrap ceiling");
  assert.deepEqual(invocation(command),{mode:"task-review",session,request:valid});
  for(const args of [[id,revision,...files],[id,revision,"--confirm"],[id,revision,"--preview="+files[0]],[id,revision,"--confirm="],[id,revision,"--confirm="+files[0]+","],[id,revision,"--confirm="+files[0]+","+files[0]],[id,revision,"--confirm="+files[0],"extra"],[id,revision,"code.txt","--confirm"],[id,revision,...files,...files,"--confirm"],[id,"bad",...files,"--confirm"]]){
   assert.throws(()=>invocation([...prefix,action,...args]));
  }
  for(const bad of [{confirm:1},{confirm:false},{files:[]},{files:[...files,files[0]]},{files:Array.from({length:25},(_,i)=>i.toString(16).padStart(64,"0"))},{files:[false]},{revision:"0"},{id:"../file"},{path:"file"},{confirm:undefined},{action:"review"},{action:"merge"}]){
   assert.throws(()=>reviewAction({...valid,...bad}));
  }
 }
 assert.throws(()=>invocation([...prefix,"review",id,"--confirm"]));
 assert.throws(()=>reviewAction({action:"review",id,files:[]}));
});

it("task review requires successful publication to the original owner before native dispatch",async()=>{
 const source={Project:"/project",Vault:"/vault",Selection:["code"]} as any;
 for(const part of [{outcome:"stopped"},{phase:"reaped"},{phase:"deleted"},{phase:"releasing"},{phase:"uncertain"},{publication:"unconfirmed"},{native:"other"}]){
  const record={native:id,phase:"settled",outcome:"completed",publication:"confirmed",...part} as TaskAttempt;
  const store={list:(owner:string)=>{assert.equal(owner,"owner");return [record];}} as TaskWorkspaceStore;
  await assert.rejects(reviewTaskFiles("relative",source,store,"owner",{action:"review",id}),/SEPIA_TASK_REFUSED/);
 }
});

it("task review guards both project spellings and hides denied changes before preview",()=>{
 const data=mkdtempSync(join(tmpdir(),"sepia-review-"));
 const vault=join(data,"sandbox-v1"),project=join(data,"checkout");
 const folder=join(project,".pi/sepia"),agent=join(data,"agent/sepia");
 for(const dir of [folder,agent,vault])mkdirSync(dir,{recursive:true});
 const changes=["ok.ts","denied.ts","ask.ts","relative.ts","virtual.ts","nested/id_ed25519","edit.ts","nested/demo.key"].map((path,i)=>({path,id:String(i).repeat(64)}));
 const check=()=>reviewAccess(vault,project,id,changes);
 const original=check();
 assert.deepEqual(original.Allowed,[0,1,2,3,4,6].map(i=>changes[i]!.id));
 writeFileSync(join(folder,"permissions.json"),JSON.stringify({deny:["read("+project+"/denied.ts)","edit(relative.ts)","Write(/project/virtual.ts)"],ask:["read(ask.ts)"]}));
 writeFileSync(join(agent,"permissions.json"),JSON.stringify({deny:["Edit(edit.ts)"]}));
 assert.deepEqual(check().Allowed,[changes[0]!.id]);
 assert.notDeepEqual(check().Digests,original.Digests);
 writeFileSync(join(agent,"permissions.json"),JSON.stringify({defaultMode:"plan"}));
 assert.deepEqual(check().Allowed,[]);
 writeFileSync(join(folder,"permissions.json"),"{");
 assert.throws(check,/SEPIA_TASK_POLICY_REFUSED/);
});
