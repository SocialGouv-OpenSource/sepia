import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync,writeFileSync,existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ThreadChild } from "../gui/child.ts";
import { TASK_COMMAND,TASK_STATUS,TASK_OPERATOR } from "../extensions/shared/task-workspace-protocol.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
function fixture(mode:string,agents:string[]=[]){
 const root=mkdtempSync(join(tmpdir(),"task-gui-operator-")),program=join(root,"controller"),stateSeen=join(root,"state"),stateRelease=join(root,"state-release"),forkSent=join(root,"fork");
 const definition={prompt:"owned task",limitMS:1000},plan={task:"t1",agent:"general"};
 writeFileSync(program,`#!${process.execPath}
const fs=require('node:fs'),readline=require('node:readline');fs.readFileSync(3);
setTimeout(()=>process.exit(92),8000).unref();
const mode=${JSON.stringify(mode)},send=v=>process.stdout.write(JSON.stringify(v)+'\\n');let active;
const status=(request,extra)=>send({type:'extension_ui_request',method:'setStatus',statusKey:${JSON.stringify(TASK_STATUS)},statusText:JSON.stringify({request,...extra})});
readline.createInterface({input:process.stdin}).on('line',line=>{const q=JSON.parse(line);
 if(q.type==='get_commands'){send({type:'response',id:q.id,success:true,data:{commands:[{name:'permissions',sourceInfo:{path:${JSON.stringify(join(REPO_ROOT,"extensions/permissions/index.ts"))}}},{name:${JSON.stringify(TASK_COMMAND)},sourceInfo:{path:mode==='foreign-proof'?'/foreign/ultracode.ts':${JSON.stringify(join(REPO_ROOT,"extensions/ultracode.ts"))}}}]}});return;}
 if(q.type==='get_state'){fs.writeFileSync(${JSON.stringify(stateSeen)},'yes');const timer=setInterval(()=>{if(fs.existsSync(${JSON.stringify(stateRelease)})){clearInterval(timer);send({type:'response',id:q.id,success:true,data:{isStreaming:false,isCompacting:false}});}},5);return;}
 if(q.type==='fork'){fs.writeFileSync(${JSON.stringify(forkSent)},'yes');send({type:'response',id:q.id,success:true,data:{}});return;}
 if(q.type==='prompt'){
  const value=JSON.parse(q.message.slice(q.message.indexOf(' ')+1));
  if(value.op==='prepare'){status(mode==='foreign-status'?'wrong':value.request,{ok:true,plan:${JSON.stringify(plan)},definition:${JSON.stringify(definition)}});send({type:'response',id:q.id,success:true,data:{disposition:'handled'}});return;}
  active={id:q.id,request:value.request};send({type:'extension_ui_request',method:'input',id:'bridge',title:${JSON.stringify(TASK_OPERATOR)},placeholder:JSON.stringify({request:mode==='foreign-bridge'?'wrong':value.request,op:'next'})});if(mode==='cancel')setTimeout(()=>send({type:'extension_ui_request',method:'input',id:'cancel',title:${JSON.stringify(TASK_OPERATOR)},placeholder:JSON.stringify({request:value.request,op:'cancel'})}),5);return;
 }
 if(q.type==='extension_ui_response'&&(q.id==='bridge'&&mode!=='cancel'||q.id==='cancel')){status(active.request,{ok:true});send({type:'response',id:active.id,success:true,data:{disposition:'handled'}});}
});
`,{mode:0o700});
 const child=new ThreadChild({launch:()=>({program,args:[],control:Buffer.from('{}')}),cwd:root,env:{},emit:()=>{},agents:()=>agents,file:join(root,"session.jsonl"),requestMs:1000});
 return Object.assign(child,{stateSeen,stateRelease,forkSent});
}
it("GUI task operator requires the proven command and no ordinary agent",{timeout:10000},async()=>{
 for(const [mode,agents] of [["foreign-proof",[]],["normal",["ordinary"]]] as const){
  const child=fixture(mode,[...agents]);let admitted=0;
  try{await child.trust(REPO_ROOT);await assert.rejects(child.taskWorkspace("t1",{operator:()=>{admitted++;throw new Error("must not admit");}}));assert.equal(admitted,0);}finally{await child.stop();}
 }
});
it("GUI task operator correlates status and bridge requests and holds the thread until settlement",{timeout:15000},async()=>{
 for(const mode of ["normal","foreign-status","foreign-bridge"]){
  const child=fixture(mode);let admitted=0,requested=0,closed=0;let release!:(v:unknown)=>void;
  const entered=Promise.withResolvers<void>();
  const service:any={operator:()=>{admitted++;return {order:"owned",request:()=>{requested++;entered.resolve();return new Promise(yes=>release=yes);},finish:async()=>({ok:true}),close:()=>closed++};}};
  try{
   await child.trust(REPO_ROOT);
   if(mode==="foreign-status"){await assert.rejects(child.taskWorkspace("t1",service));assert.equal(admitted,0);continue;}
   const run=await child.taskWorkspace("t1",service);
   if(mode==="normal"){
    await entered.promise;await assert.rejects(child.taskWorkspace("t1",service));await assert.rejects(child.command({type:"prompt",message:"concurrent"}));
    release({done:true});
   }
   await run.finished;assert.equal(requested,mode==="normal"?1:0);assert.ok(closed>=1);
  }finally{release?.({done:true});await child.stop();}
 }
});

it("GUI task cancellation bypasses a pending poll and awaits its independent receipt",{timeout:10000},async()=>{
 const child=fixture("cancel"),cancelled=Promise.withResolvers<void>();let reply!:(v:unknown)=>void,polled!:(v:unknown)=>void,ended=false;
 const calls:string[]=[];const service:any={operator:()=>({order:"owned",request:(v:any)=>{
  calls.push(v.op);if(v.op==="next")return new Promise(yes=>polled=yes);
  assert.equal(v.op,"cancel");polled({kind:"cancelled"});cancelled.resolve();return new Promise(yes=>reply=yes);
 },finish:async()=>({ok:true}),close:()=>{}})};
 try{
  await child.trust(REPO_ROOT);const run=await child.taskWorkspace("t1",service);void run.finished.then(()=>ended=true,()=>ended=true);
  await cancelled.promise;await new Promise(yes=>setTimeout(yes,20));assert.equal(ended,false);assert.deepEqual(calls,["next","cancel"]);
  reply({stopped:true});await run.finished;
 }finally{reply?.({stopped:true});polled?.({kind:"cancelled"});await child.stop();}
});
it("GUI fork preflight rechecks the task lock before dispatch",{timeout:10000},async()=>{
 const child=fixture("fork"),entered=Promise.withResolvers<void>();let reply!:(v:unknown)=>void;let fork:Promise<unknown>|undefined;
 const service:any={operator:()=>({order:"owned",request:()=>{entered.resolve();return new Promise(yes=>reply=yes);},finish:async()=>({ok:true}),close:()=>{}})};
 try{
  await child.trust(REPO_ROOT);fork=child.command({type:"fork",entryId:"selected"});void fork.catch(()=>{});
  for(let i=0;i<200&&!existsSync(child.stateSeen);i++)await new Promise(yes=>setTimeout(yes,5));assert.ok(existsSync(child.stateSeen));
  const run=await child.taskWorkspace("t1",service);await entered.promise;writeFileSync(child.stateRelease,"yes");await assert.rejects(fork);assert.equal(existsSync(child.forkSent),false);
  reply({done:true});await run.finished;
 }finally{writeFileSync(child.stateRelease,"yes");reply?.({done:true});await child.stop();await fork?.catch(()=>{});}
});
