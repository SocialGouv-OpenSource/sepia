import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join,dirname } from "node:path";
import { createHash,randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { fauxAssistantMessage,fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { ProductModels } from "../../supervisor/product-models.ts";
import { LiveModels,CONTROL_MODEL } from "../../supervisor/live-models.ts";
import { modelLease,type ModelAdapter } from "../../supervisor/model-channel.ts";
import { NativeTasks } from "../../supervisor/native-tasks.ts";
import type { NativeRequest } from "../../supervisor/session-controller.ts";
import { TaskTransport } from "../../extensions/shared/task-transport.ts";
import { TaskPort } from "../../supervisor/task-port.ts";
import { TaskWorker } from "../../supervisor/task-worker.ts";
import { TASK_PERMISSIONS,type TaskPolicy } from "../../extensions/shared/task-permissions.ts";
import { TEAM_RPC } from "../../extensions/shared/ultracode-team.ts";
import { taskNativeID } from "../../supervisor/task-workspace-store.ts";
import { assertSessionCapsuleCurrent } from "../../scripts/session-capsule.mjs";

it("native task permissions revalidate a changed parent after consent before publishing any write",{timeout:180000},async t=>{
 const archive=process.env.SEPIA_TEST_SESSION_CAPSULE,program=process.env.SEPIA_TEST_PUBLIC_CONTROLLER,cgroup=process.env.SEPIA_TEST_CGROUP;
 if(!archive||!program||!cgroup){t.skip("requires immutable capsule and owned cgroup");return;}
 assertSessionCapsuleCurrent(archive);
 const info=JSON.parse(readFileSync(archive+".json","utf8")),init=join(dirname(program),"session-init"),initBytes=readFileSync(init);
 for(const changed of [false,true]){
  const root=mkdtempSync(join(tmpdir(),"task-policy-native-")),agent=join(root,"agent"),project=join(root,"project"),vault=join(root,"vault"),broker=mkdtempSync("/tmp/task-model-");
  for(const p of [agent,project,vault])mkdirSync(p,{mode:0o700});
  writeFileSync(join(agent,"auth.json"),JSON.stringify({fixture:{type:"api_key",key:"SYNTHETIC_POLICY_KEY"}}),{mode:0o600});
  const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions" as const,baseUrl:"https://synthetic.invalid/v1",reasoning:false,input:["text" as const],contextWindow:32000,maxTokens:256,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
  let calls=0;const failures:string[]=[];
  const adapter:ModelAdapter=request=>{
   const first=++calls===1;
   if(!first){const text=JSON.stringify(request.messages);try{assert.match(text,changed?/policy changed while approval was pending/:/Successfully wrote|successfully wrote/);}catch(error){failures.push(String(error));}}
   const message={...fauxAssistantMessage(first?[fauxToolCall("write",{path:"/project/proof.txt",content:"approved task output"})]:"policy verified",{stopReason:first?"toolUse":"stop"}),api:model.api,provider:model.provider,model:model.id};
   return {settled:Promise.resolve(),events:(async function*(){yield {type:"done",reason:message.stopReason,message};})()};
  };
  const product=new ProductModels({agent,fallback:model,credential:"fixture",native:{program,cgroup},adapter:()=>adapter});
  const live=new LiveModels(product,await product.prepare(project,join(root,"session.jsonl")));
  const endpoint=await live.prepareTask({},new AbortController().signal);
  const lease=modelLease({models:new Map([[CONTROL_MODEL,endpoint.resolve(CONTROL_MODEL)!]]),resolveModel:endpoint.resolve,maxConnections:100,maxActive:4,requestBytes:4<<20,responseBytes:4<<20,frameBytes:4<<20,maxTokens:10000,requestMs:30000,leaseMs:90000});
  const server=createServer(socket=>lease.attach(socket));server.listen(join(broker,"model.sock"));await once(server,"listening");
  const request:NativeRequest={Version:1,Vault:vault,ID:"task_policy_root_01",Project:project,Cgroup:cgroup,Policy:{Slots:8,Bytes:2**31,Entries:65536,Transcript:{Bytes:128<<20,FileBytes:64<<20,Files:32},Workspace:{Bytes:8<<20,Entries:1024,Depth:32}},Runtime:{Path:archive,SHA256:info.sha256,Size:info.size},RuntimeLimits:{Bytes:info.dataBytes,Entries:info.entries,Depth:64},Init:{Path:init,SHA256:createHash("sha256").update(initBytes).digest("hex"),Size:initBytes.length},Selection:[],Settings:endpoint.configuration.settings,Models:endpoint.configuration.broker,LimitMS:60000};
  const owner=randomUUID(),binding={run:randomUUID(),task:"t1",actor:randomUUID(),claim:randomUUID()};
  let worker:TaskWorker|undefined;const native=new NativeTasks(program,request,()=>worker?.lost());
  const command=async(action:"input"|"eof"|"stop",data?:Buffer)=>{assert.equal((await native.command(owner,binding,action,{data})).ok,true);};
  const transport=new TaskTransport({input:data=>command("input",data),eof:()=>command("eof"),stop:()=>command("stop")});
  const port=new TaskPort(()=>true,()=>worker?.stop());worker=new TaskWorker(transport,port,()=>true);
  let policy:TaskPolicy={mode:"default",ask:[],deny:[]},questions=0,policies=0,sequence=0;
  try{
   await native.ready;worker.start();void worker.result.then(result=>port.settle(result));
   assert.equal((await native.start(owner,binding,{Broker:broker,Settings:endpoint.configuration.settings,Models:endpoint.configuration.broker,Profiles:endpoint.configuration.profiles,Context:JSON.stringify({version:1,name:"task-t1",lease:endpoint.lease}),Language:"en",LimitMS:60000},event=>transport.receive(event))).ok,true);
   void worker.prompt("fixture/main","Write proof.txt after approval and report the policy result.").catch(error=>failures.push(String(error)));
   for(;;){
    const next=await port.request({op:"next",sequence:++sequence}) as any;if(next.kind==="waiting")continue;if(next.kind==="result")break;
    assert.equal(next.kind,"question");const q=next.question;let value:string;
    if(q.method==="input"&&q.title===TEAM_RPC)value=JSON.stringify({ok:true});
    else if(q.method==="input"&&q.title===TASK_PERMISSIONS){policies++;value=JSON.stringify(policy);}
    else{assert.equal(q.method,"select");assert.match(q.title,/proof.txt/);assert.ok(q.options.includes("Allow once"));assert.equal(q.options.some((s:string)=>/session|always|toujours/i.test(s)),false);questions++;if(changed)policy={mode:"default",ask:[],deny:["edit(proof.txt)"]};value="Allow once";}
    await port.request({op:"answer",sequence:++sequence,ticket:next.ticket,response:{type:"extension_ui_response",id:q.id,value}});
   }
   const result=await worker.result;assert.equal(result.nativeOK,true,JSON.stringify(result));assert.equal(questions,1);assert.equal(policies,2);assert.equal(calls,2);assert.deepEqual(failures,[]);
   const file=join(vault,"slots",taskNativeID(owner,binding),"control/workspace/current/proof.txt");
   if(changed)assert.equal(existsSync(file),false,"write escaped changed parent policy");else assert.equal(readFileSync(file,"utf8"),"approved task output");
   assert.equal(existsSync(join(project,"proof.txt")),false);
  }finally{port.close();try{await native.close();}finally{endpoint.revoke();lease.revoke();live.revoke();await new Promise<void>(yes=>server.close(()=>yes()));}}
 }
});
