import assert from "node:assert/strict";
import { it } from "node:test";
import { TaskTransport } from "../extensions/shared/task-transport.ts";
import { TaskPort } from "../supervisor/task-port.ts";
import { TaskWorker, pairedReadiness } from "../supervisor/task-worker.ts";
function fixture(holdModel=false){
 let input="",stops=0;let held:Record<string,unknown>|undefined;const prompts:string[]=[];
 const transport=new TaskTransport({input:async bytes=>{
  input+=bytes.toString();let at:number;while((at=input.indexOf("\n"))>=0){const r=JSON.parse(input.slice(0,at));input=input.slice(at+1);
   if(holdModel&&r.type==="get_state"){held=r;continue;}
   const data=r.type==="get_commands"?{commands:[{name:"permissions",sourceInfo:{path:"/opt/sepia/pkg/extensions/permissions/index.ts"}},{name:"sepia-ultracode-team"}]}:r.type==="get_state"?{model:{provider:"fake",id:"main"}}:{disposition:"started"};
   if(r.type==="prompt")prompts.push(r.message);send({type:"response",id:r.id,success:true,data});
  }
 },eof:async()=>{transport.receive({kind:"settled",ok:true});},stop:async()=>{stops++;if(holdModel)return;transport.receive({kind:"settled",ok:false});}});
 const send=(value:unknown)=>transport.receive({kind:"stdout",ok:true,data:Buffer.from(JSON.stringify(value)+"\n").toString("base64")});
 const port=new TaskPort(()=>true,()=>worker.stop()),worker=new TaskWorker(transport,port,()=>true);worker.start();
 return {worker,transport,port,send,prompts,stops:()=>stops,modelReply:()=>{assert.ok(held);send({type:"response",id:held.id,success:true,data:{model:{provider:"fake",id:"main"}}});},modelWaiting:()=>!!held};
}
it("task worker owns the prompt and requires a complete model result plus native settlement",async()=>{
 const f=fixture();await f.worker.prompt("fake/main","host prompt");assert.deepEqual(f.prompts,["host prompt"]);
 f.send({type:"message_end",message:{role:"assistant",content:[{type:"text",text:"verified result"}],stopReason:"stop"}});
 f.send({type:"agent_settled",aborted:false});const result=await f.worker.result;
 assert.equal(result.nativeOK,true);assert.equal(result.checkpoint.outcome,"completed");assert.equal(result.checkpoint.text,"verified result");f.port.close();
});
it("task worker never treats clean exit, empty output, cancellation or partial output as completion",async()=>{
 for(const scenario of ["no-settlement","empty","cancelled","oversized","length","tool-preamble"]){
  const f=fixture();await f.worker.prompt("fake/main","host prompt");
  if(scenario==="tool-preamble")f.send({type:"message_end",message:{role:"assistant",content:[{type:"text",text:"starting work"}],stopReason:"toolUse"}});
  if(scenario!=="empty")f.send({type:"message_end",message:{role:"assistant",content:[{type:"text",text:scenario==="oversized"?"x".repeat(4097):"partial"}],stopReason:["length","tool-preamble"].includes(scenario)?"length":"stop"}});
  if(scenario==="cancelled")f.worker.stop();else if(scenario==="no-settlement")f.transport.receive({kind:"settled",ok:true});else f.send({type:"agent_settled",aborted:false});
  assert.notEqual((await f.worker.result).checkpoint.outcome,"completed",scenario);f.port.close();
 }
});
it("task worker verifies its model before sending the prompt and retains unknown native shutdown",async()=>{
 const f=fixture();await assert.rejects(f.worker.prompt("fake/other","must not be sent"));assert.deepEqual(f.prompts,[]);assert.notEqual((await f.worker.result).checkpoint.outcome,"completed");f.port.close();
 const g=fixture();await g.worker.prompt("fake/main","host prompt");g.worker.lost();assert.equal((await g.worker.result).nativeOK,false);g.port.close();
});

it("task worker cannot send a prompt after stop while model verification is pending",async()=>{
 const f=fixture(true),prompt=f.worker.prompt("fake/main","late prompt");void prompt.catch(()=>{});
 for(let i=0;i<20&&!f.modelWaiting();i++)await new Promise(yes=>setImmediate(yes));assert.equal(f.modelWaiting(),true);
 f.worker.stop();f.modelReply();await assert.rejects(prompt);assert.deepEqual(f.prompts,[]);
 f.transport.receive({kind:"settled",ok:false,code:"REFUSED"});assert.notEqual((await f.worker.result).checkpoint.outcome,"completed");f.port.close();
});

it("closing the owned task port cancels pending preflight before model acknowledgement",async()=>{
 const f=fixture(true),prompt=f.worker.prompt("fake/main","must never start");void prompt.catch(()=>{});
 for(let i=0;i<100&&!f.modelWaiting();i++)await new Promise(yes=>setTimeout(yes,2));
 assert.ok(f.modelWaiting());f.port.close();f.modelReply();await assert.rejects(prompt);assert.deepEqual(f.prompts,[]);
 f.transport.receive({kind:"settled",ok:true});assert.notEqual((await f.worker.result).checkpoint.outcome,"completed");
});

it("task worker cancellation remains stopped after a clean native receipt",async()=>{
 const f=fixture(true),prompt=f.worker.prompt("fake/main","host prompt");void prompt.catch(()=>{});
 for(let i=0;i<100&&!f.modelWaiting();i++)await new Promise(yes=>setTimeout(yes,2));
 assert.ok(f.modelWaiting());f.modelReply();await prompt;
 f.send({type:"message_end",message:{role:"assistant",content:[{type:"text",text:"complete text"}],stopReason:"stop"}});
 f.worker.stop();f.send({type:"agent_settled",aborted:false});const result=await f.worker.result;
 assert.equal(result.nativeOK,true);assert.equal(result.checkpoint.outcome,"stopped");f.port.close();
});

it("paired prompts wait for both worker models and refuse a failed or stopped peer",{timeout:5000},async()=>{
 for(const mode of ["success","refused","stopped"]){
  const first=fixture(),second=fixture(true),gate=pairedReadiness();
  const a=first.worker.prompt("fake/main","one",gate);
  const b=second.worker.prompt(mode==="refused"?"fake/other":"fake/main","two",gate);
  const result=Promise.allSettled([a,b]);
  for(let i=0;i<100&&!second.modelWaiting();i++)await new Promise(yes=>setTimeout(yes,2));
  assert.equal(second.modelWaiting(),true);
  await new Promise(yes=>setImmediate(yes));assert.deepEqual(first.prompts,[]);
  if(mode==="stopped")first.worker.stop();
  second.modelReply();
  const outcomes=await result;
  assert.ok(outcomes.every(o=>o.status===(mode==="success"?"fulfilled":"rejected")));
  assert.deepEqual(first.prompts,mode==="success"?["one"]:[]);
  assert.deepEqual(second.prompts,mode==="success"?["two"]:[]);
  first.port.close();second.port.close();second.transport.receive({kind:"settled",ok:false});
  await Promise.all([first.worker.result,second.worker.result]);
 }
});
