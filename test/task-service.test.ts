import { createHash } from "node:crypto";
import { mkdtempSync,writeFileSync,existsSync,readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { TaskService } from "../supervisor/task-service.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";
import { taskStorageOutcome } from "../supervisor/task-service.ts";
import { TaskWorkspaceStore, taskNativeID, type TaskAttempt } from "../supervisor/task-workspace-store.ts";
const record=():TaskAttempt=>({owner:randomUUID(),run:randomUUID(),task:"t1",actor:randomUUID(),claim:randomUUID(),native:"task-"+"a".repeat(59),sequence:1,publication:"unconfirmed",revision:3,phase:"releasing",releaseRevision:"b".repeat(64),outcome:"completed"});
it("lost task archive receipts reconcile only the exact native revision",()=>{
 const r=record(),archive={id:r.native+"."+r.releaseRevision,state:"archive"};
 assert.equal(taskStorageOutcome(r,{version:1,reservations:[archive]}),"archived");
 assert.equal(taskStorageOutcome(r,{version:1,reservations:[{id:r.native,state:"idle"}]}),"present");
 assert.throws(()=>taskStorageOutcome(r,{version:1,reservations:[{...archive,id:r.native+"."+"c".repeat(64)}]}));
 assert.throws(()=>taskStorageOutcome(r,{version:1,reservations:[archive,{id:r.native,state:"idle"}]}));
 assert.throws(()=>taskStorageOutcome(r,{version:1,reservations:[{...archive,state:"unreadable"}]}));
 assert.equal(r.outcome,"completed");
});
it("lost task deletion receipts retain uncertainty without native evidence of the empty case",()=>{
 const r=record(),empty={version:1,reservations:[]};
 assert.equal(taskStorageOutcome(r,empty),"present");assert.equal(taskStorageOutcome({...r,emptyRelease:true},empty),"empty");
 const deleting={...r,phase:"deleting" as const,archive:r.native+"."+r.releaseRevision,deleteRevision:"c".repeat(64)};
 assert.equal(taskStorageOutcome(deleting,empty),"deleted");
 assert.equal(taskStorageOutcome(deleting,{version:1,reservations:[{id:deleting.archive,state:"archive"}]}),"present");
 assert.throws(()=>taskStorageOutcome(deleting,{version:1,reservations:[{id:r.native+"."+"d".repeat(64),state:"archive"}]}));
 for(const damaged of [{reservations:[]},{version:1,reservations:null},{version:1,reservations:[{}]},{version:1,reservations:[{id:"same"},{id:"same"}]}])assert.throws(()=>taskStorageOutcome(r,damaged));
});

function serviceFixture(models:any,program="/not-a-native-program"){
 const owner=randomUUID(),definition={prompt:"owned task",limitMS:1000};
 const plan={owner,run:randomUUID(),task:"t1",claim:randomUUID(),actor:randomUUID(),branch:"before",generation:1,agent:"general",definition:createHash("sha256").update(JSON.stringify(definition)).digest("hex")};
 const agent=mkdtempSync(join(tmpdir(),"task-service-"));
 const file=join(agent,"session.jsonl");
 return {service:new TaskService(agent,owner,models,program,{} as any,"en",file),plan,definition,file};
}
it("task operator validates the exact host order before persisting admission and retains failed preparation",async()=>{
 let prepared=0,task:string|undefined;const f=serviceFixture({closed:false,prepareTask:async(_request:unknown,_signal:AbortSignal,native:string)=>{task=native;prepared++;throw new Error("preparation refused");}}),s=f.service;
 assert.throws(()=>s.operator({...f.plan,owner:randomUUID()},f.definition,()=>true));
 assert.throws(()=>s.operator(f.plan,{...f.definition,prompt:"replacement"},()=>true));
 assert.throws(()=>s.operator(f.plan,f.definition,()=>false));
 const op=s.operator(f.plan,f.definition,()=>true);assert.throws(()=>s.operator(f.plan,f.definition,()=>true));
 await assert.rejects(op.request({op:"start",order:"foreign",plan:f.plan,definition:f.definition}));assert.deepEqual(s.list(),[]);
 await assert.rejects(op.request({op:"start",order:op.order,plan:f.plan,definition:f.definition}),/preparation refused/);
 assert.equal(prepared,1);assert.equal(s.list()[0]?.phase,"uncertain");assert.equal(task,s.list()[0]?.native);
 await assert.rejects(op.request({op:"start",order:op.order,plan:f.plan,definition:f.definition}));assert.equal(prepared,1);
 op.close();await s.close();
});
it("task operator cancellation after provider preparation cannot construct a native endpoint",async()=>{
 let ready!:(value:any)=>void,preparing!:(value:void)=>void;const entered=new Promise<void>(yes=>preparing=yes);
 const f=serviceFixture({closed:false,prepareTask:()=>{preparing();return new Promise(yes=>ready=yes);}});
 const op=f.service.operator(f.plan,f.definition,()=>true);const pending=op.request({op:"start",order:op.order,plan:f.plan,definition:f.definition});void pending.catch(()=>{});
 await entered;op.close();let revoked=0,resolved=0;
 ready({valid:()=>true,revoke:()=>revoked++,resolve:()=>{resolved++;throw new Error("must not construct broker");}});
 await assert.rejects(pending);assert.equal(resolved,0);assert.equal(revoked,1);assert.equal(f.service.list()[0]?.phase,"uncertain");await f.service.close();
});

it("task stop waits for its native receipt and exact cleanup inspection",{timeout:30000},async()=>{
 for(const [state,holdAck,paired,loseModel] of [["idle",true,false,true],["idle",false,true],["idle",false],["recovery",false],["lost",false],["foreign",false],["missing",false],["bad-version",false],["idle",true]] as const){
  const root=mkdtempSync(join(tmpdir(),"task-stop-receipt-")),program=join(root,"controller"),released=join(root,"release"),requested=join(root,"requested"),inspected=join(root,"inspected"),started=join(root,"started"),trace=join(root,"trace"),ack=join(root,"ack");
  let modelAvailable=true;
  const endpoint={valid:()=>modelAvailable,revoke:()=>{},resolve:()=>()=>({settled:Promise.resolve(),events:(async function*(){})()}),lease:{target:{model:"fake/main"}},configuration:{settings:"{}",broker:"{}",profiles:"{}"}};
  let preparations=0;
  const waiting=Promise.withResolvers<void>(),ready=Promise.withResolvers<void>();
  const f=serviceFixture({closed:false,prepareTask:async()=>{
   if(++preparations===2){waiting.resolve();await ready.promise;}
   return endpoint;
  }},program),id=taskNativeID(f.plan.owner,{run:f.plan.run,task:f.plan.task,claim:f.plan.claim,actor:f.plan.actor});
  writeFileSync(program,`#!${process.execPath}
const fs=require('node:fs'),net=require('node:net'),readline=require('node:readline');fs.readFileSync(3);
setTimeout(()=>process.exit(93),10000).unref();let turn,input='',stopping=false,settled=false,heldReply;
const output=new net.Socket({fd:7,readable:false,writable:true}),send=e=>{fs.appendFileSync(${JSON.stringify(trace)},JSON.stringify({kind:e.kind,sequence:e.sequence,key:e.key,id:e.id,ok:e.ok,code:e.code,report:e.report})+'\\n');return output.write(JSON.stringify({version:1,...e})+'\\n');};
new net.Socket({fd:4,readable:true,writable:false}).on('end',()=>process.exit(0)).resume();
send({kind:'ready',ok:true});
readline.createInterface({input:new net.Socket({fd:6,readable:true,writable:false})}).on('line',line=>{
 const q=JSON.parse(line),reply={kind:'reply',sequence:q.Sequence,key:q.Key,ok:true};fs.appendFileSync(${JSON.stringify(trace)},JSON.stringify({kind:'command',action:q.Action,sequence:q.Sequence})+'\\n');
 if(q.Action==='input'&&settled){reply.ok=false;send(reply);return;}
 if(q.Action==='start'){turn=q;fs.writeFileSync(${JSON.stringify(started)},'yes');}
 if(q.Action==='inspect'){fs.writeFileSync(${JSON.stringify(inspected)},'yes');reply.report={version:${JSON.stringify(state)}==='bad-version'?2:1,reservations:${JSON.stringify(state)}==='missing'?[]:[{id:${JSON.stringify(state)}==='foreign'?'foreign':${JSON.stringify(id)},state:['foreign','bad-version'].includes(${JSON.stringify(state)})?'idle':${JSON.stringify(state)}}]};}
 if(q.Action==='start'&&${JSON.stringify(holdAck)})heldReply=reply;else send(reply);
 if(q.Action==='stop'){stopping=true;fs.writeFileSync(${JSON.stringify(requested)},'yes');}
 if(q.Action==='input'){
  input+=Buffer.from(q.Data,'base64').toString();let at;
  while((at=input.indexOf('\\n'))>=0){const r=JSON.parse(input.slice(0,at));input=input.slice(at+1);
   const data=r.type==='get_commands'?{commands:[{name:'permissions',sourceInfo:{path:'/opt/sepia/pkg/extensions/permissions/index.ts'}},{name:'sepia-ultracode-team'}]}:r.type==='get_state'?{model:{provider:'fake',id:'main'}}:{disposition:'started'};
   send({kind:'stdout',sequence:turn.Sequence,key:turn.Key,ok:true,data:Buffer.from(JSON.stringify({type:'response',id:r.id,success:true,data})+'\\n').toString('base64')});
  }
 }
});
setInterval(()=>{if(heldReply&&fs.existsSync(${JSON.stringify(ack)})){send(heldReply);heldReply=undefined;}if(stopping&&!settled&&fs.existsSync(${JSON.stringify(released)})){settled=true;if(${JSON.stringify(state)}==='lost')process.exit(1);send({kind:'settled',sequence:turn.Sequence,key:turn.Key,id:${JSON.stringify(id)},ok:false,code:'REFUSED'});}},5).unref();
`,{mode:0o700});
  const partner=paired?{definition:f.definition,plan:{...f.plan,claim:randomUUID(),actor:randomUUID(),task:"t2"}}:undefined;
  const op=f.service.operator(f.plan,f.definition,()=>true,undefined,partner);let stopping:Promise<unknown>|undefined;
  try{
   const start=op.request({op:"start",order:op.order,plan:f.plan,definition:f.definition,...(partner?{partner}:{})});void start.catch(()=>{});
   if(paired){
    await waiting.promise;
    const {run,task,claim,actor}=f.plan,binding={run,task,claim,actor};
    assert.equal((await f.service.manage(binding,"inspect") as any).busy,true);
    stopping=f.service.manage(binding,"stop");void stopping.catch(()=>{});
    writeFileSync(released,"yes");
    assert.equal((await stopping as any).stopped,true);
    assert.ok(existsSync(inspected));
    op.close();ready.resolve();await assert.rejects(start);
    assert.equal(readFileSync(trace,"utf8").trim().split("\n").map(line=>JSON.parse(line)).filter(e=>e.action==="input").length,0);
    continue;
   }
   if(!holdAck)await start;else{for(let i=0;i<400&&!existsSync(started);i++)await new Promise(yes=>setTimeout(yes,5));assert.ok(existsSync(started));}
   if(loseModel){
    // Revoke only the model while the native acknowledgement is withheld.
    // The global cancellation check cannot mask an accepted stale admission.
    modelAvailable=false;
    writeFileSync(ack,"yes");
    await assert.rejects(start,/SEPIA_TASK_REFUSED/);
    for(let i=0;i<200&&!existsSync(requested);i++)await new Promise(yes=>setTimeout(yes,5));
    assert.ok(existsSync(requested));
    stopping=op.request({op:"cancel"});
    let ended=false;
    void stopping.then(()=>ended=true,()=>ended=true);
    await new Promise(yes=>setImmediate(yes));
    assert.equal(ended,false);
    assert.equal(existsSync(inspected),false);
    writeFileSync(released,"yes");
    assert.deepEqual(await stopping,{stopped:true});
    assert.ok(existsSync(inspected));
    assert.equal(readFileSync(trace,"utf8").trim().split("\n").map(line=>JSON.parse(line)).filter(e=>e.action==="input").length,0);
    continue;
   }
   const next=holdAck?undefined:op.request({op:"next",sequence:1});stopping=op.request({op:"cancel"});void stopping.catch(()=>{});let ended=false;void stopping.then(()=>ended=true,()=>ended=true);
   for(let i=0;i<200&&!existsSync(requested);i++)await new Promise(yes=>setTimeout(yes,5));assert.ok(existsSync(requested));
   await new Promise(yes=>setTimeout(yes,20));assert.equal(ended,false);assert.equal(existsSync(inspected),false);if(next)assert.deepEqual(await next,{kind:"cancelled"});
   if(holdAck){writeFileSync(ack,"yes");assert.deepEqual(await start,{accepted:false,cancelled:true});await new Promise(yes=>setTimeout(yes,100));assert.equal(ended,false);assert.equal(readFileSync(trace,"utf8").trim().split("\n").map(line=>JSON.parse(line)).filter(e=>e.action==="input").length,0,"late admission sent worker RPC before settlement");}
   writeFileSync(released,"yes");if(state==="idle")assert.deepEqual(await stopping,{stopped:true});else await assert.rejects(stopping);
   if(holdAck){assert.deepEqual(await start,{accepted:false,cancelled:true});assert.equal(readFileSync(trace,"utf8").trim().split("\n").map(line=>JSON.parse(line)).filter(e=>e.action==="input").length,0,"late admission sent worker RPC after cancellation");}else await start;assert.equal(existsSync(inspected),state!=="lost");assert.equal(f.service.list()[0]?.phase,"uncertain");
  }catch(error){throw new Error(JSON.stringify({state,holdAck,loseModel,events:existsSync(trace)?readFileSync(trace,"utf8"):"none"}),{cause:error});}finally{writeFileSync(ack,"yes");writeFileSync(released,"yes");op.close();ready.resolve();await stopping?.catch(()=>{});await f.service.close().catch(()=>{});}
 }
});

it("task cancellation during preparation waits for proof that no native dispatch occurred",{timeout:5000},async()=>{
 let ready!:(value:any)=>void;const entered=Promise.withResolvers<void>();
 const f=serviceFixture({closed:false,prepareTask:()=>{entered.resolve();return new Promise(yes=>ready=yes);}}),op=f.service.operator(f.plan,f.definition,()=>true);
 let revoked=0,resolved=0;
 try{
  const start=op.request({op:"start",order:op.order,plan:f.plan,definition:f.definition});await entered.promise;
  const stopped=op.request({op:"cancel"});let ended=false;void stopped.then(()=>ended=true);await new Promise(yes=>setImmediate(yes));assert.equal(ended,false);
  ready({valid:()=>true,revoke:()=>revoked++,resolve:()=>{resolved++;throw new Error("must not construct broker");}});
  assert.deepEqual(await stopped,{stopped:true});assert.deepEqual(await start,{accepted:false,cancelled:true});assert.equal(revoked,1);assert.equal(resolved,0);
 }finally{op.close();await f.service.close();}
});

it("paired publication retains the confirmed sibling when registry acknowledgements fail",{timeout:30000},async t=>{
 const transition=TaskWorkspaceStore.prototype.transition,published=TaskWorkspaceStore.prototype.published;
 let fault="",misses=0;
 t.mock.method(TaskWorkspaceStore.prototype,"transition",async function(this:TaskWorkspaceStore,...args:Parameters<typeof transition>){
  const [record,phase]=args;
  if(record.task==="t1"&&phase!=="running"&&(fault==="locked"||fault==="before"&&misses++<2))throw new Error("busy");
  const saved=await transition.apply(this,args);
  if(record.task==="t1"&&phase==="reaped"&&fault==="after")throw new Error("lost acknowledgement");
  return saved;
 });
 t.mock.method(TaskWorkspaceStore.prototype,"published",async function(this:TaskWorkspaceStore,...args:Parameters<typeof published>){
  if(args[0].task==="t1"&&fault==="publish")throw new Error("busy");
  return published.apply(this,args);
 });
 for(fault of ["before","after","publish","transcript","locked","handoff","closing"]){
  const handoff=fault==="handoff"||fault==="closing";
  const root=mkdtempSync(join(tmpdir(),"task-pair-registry-")),program=join(root,"controller");
  const endpoint={valid:()=>true,revoke:()=>{},resolve:()=>()=>({settled:Promise.resolve(),events:(async function*(){})()}),lease:{target:{model:"fake/main"}},configuration:{settings:"{}",broker:"{}",profiles:"{}"}};
  const f=serviceFixture({closed:false,prepareTask:async()=>endpoint},program);
  const partner={definition:f.definition,plan:{...f.plan,claim:randomUUID(),actor:randomUUID(),task:"t2"}};
  const plans=[f.plan,partner.plan],ids=Object.fromEntries(plans.map(({owner,run,task,claim,actor})=>[task,taskNativeID(owner,{run,task,claim,actor})]));
  writeFileSync(program,`#!${process.execPath}
const fs=require("node:fs"),net=require("node:net"),readline=require("node:readline");fs.readFileSync(3);
const output=new net.Socket({fd:7,readable:false,writable:true}),send=e=>output.write(JSON.stringify({version:1,ok:true,...e})+"\\n");
const ids=${JSON.stringify(ids)},turns=new Map();
new net.Socket({fd:4,readable:true,writable:false}).on("end",()=>process.exit(0)).resume();
setTimeout(()=>process.exit(93),12000).unref();
send({kind:"ready"});
readline.createInterface({input:new net.Socket({fd:6,readable:true,writable:false})}).on("line",line=>{
 const q=JSON.parse(line),key=q.Key,id=ids[key.Task];
 if(q.Action==="start")turns.set(id,{sequence:q.Sequence,key});
 const turn=turns.get(id),report=q.Action==="inspect"?{version:1,reservations:[{id,state:"idle"}]}:undefined;
 if(report)fs.appendFileSync(${JSON.stringify(join(root,"inspected"))},key.Task+"\\n");
 send({kind:"reply",sequence:q.Sequence,key,report});
 const deliver=value=>send({...turn,kind:"stdout",data:Buffer.from(JSON.stringify(value)+"\\n").toString("base64")});
 if(q.Action==="input"){
  const req=JSON.parse(Buffer.from(q.Data,"base64").toString());
  const data=req.type==="get_commands"?{commands:[{name:"permissions",sourceInfo:{path:"/opt/sepia/pkg/extensions/permissions/index.ts"}},{name:"sepia-ultracode-team"}]}:req.type==="get_state"?{model:{provider:"fake",id:"main"}}:{disposition:"started"};
  deliver({type:"response",id:req.id,success:true,data});
  if(req.type==="prompt")setTimeout(()=>{
   deliver({type:"message_end",message:{role:"assistant",content:[{type:"text",text:key.Task}],stopReason:"stop"}});
   deliver({type:"agent_settled",aborted:false});
  },key.Task==="t1"?10:60);
 }
 if(q.Action==="eof")send({...turn,kind:"settled",id});
});
`,{mode:0o700});
  const op=f.service.operator(f.plan,f.definition,()=>true,undefined,partner);
  try{
   assert.deepEqual(await op.request({op:"start",order:op.order,plan:f.plan,definition:f.definition,partner}),{accepted:true});
   const receipts=[],rows:any[]=[{type:"session"},{id:"before",type:"custom",parentId:null}];
   for(const [index,plan] of plans.entries()){
    const response=await op.request({op:"next",index,sequence:1}) as any;
    assert.equal(response.kind,"result");
    const {publication,nativeOK,checkpoint}=response.result,entry="step"+index;
    assert.equal(nativeOK,handoff||index===1||fault==="publish"||fault==="transcript");
    assert.equal(checkpoint.text,nativeOK?plan.task:"");
    assert.equal(checkpoint.outcome,nativeOK?"completed":"failed");
    const {task,run,actor,claim}=plan;
    rows.push({id:entry,parentId:rows.at(-1).id,type:"custom",customType:"sepia-ultracode-run-v1",data:{
     id:run,taskPublication:{version:1,plan,publication,nativeOK,checkpoint},
     taskDelta:[{id:task,owner:actor,claim,isolation:{run,actor,claim},status:nativeOK?"completed":"interrupted",result:nativeOK?task:undefined}],
     teamDelta:[{id:actor,status:nativeOK?"completed":"interrupted",checkpoint}]}});
    writeFileSync(f.file,rows.map(row=>JSON.stringify(row)).join("\n")+"\n");
    const receipt={entry:index===0&&fault==="transcript"?"absent":entry,publication};receipts.push(receipt);
    assert.deepEqual(await op.request({op:"published",index,receipt}),{confirmed:handoff||index===1});
    if(handoff&&index===0){
     let answer:unknown;
     void f.service.review({action:"review",id:ids.t1!}).catch(e=>{answer=e;});
     await new Promise(yes=>setImmediate(yes));
     assert.match(String(answer),/SEPIA_TASK_REFUSED/);
    }
   }
   if(handoff){
    assert.deepEqual(f.service.list().map(r=>r.phase),["settled","settled"]);
    // Freeze the lead before finish. An admitted preview must not even read
    // the registry until the final acknowledgement and both handles drain.
    const preview={action:"review" as const,id:ids.t1!};
    const dispatched=new Error("preview reached registry");
    const list=t.mock.method(TaskWorkspaceStore.prototype,"list",():TaskAttempt[]=>{throw dispatched;});
    try{
     const probe=async(request:Parameters<TaskService["review"]>[0])=>{
      let outcome:unknown;
      const done=f.service.review(request).then(()=>{outcome="unexpected";},e=>{outcome=e;});
      await new Promise(yes=>setImmediate(yes));
      return {outcome:()=>outcome,done};
     };
     const rejected=async(request:Parameters<TaskService["review"]>[0])=>{
      assert.match(String((await probe(request)).outcome()),/SEPIA_TASK_REFUSED/);
     };
     await rejected({...preview,id:"task-"+"f".repeat(59)});
     for(const action of ["apply","undo"] as const){
      await rejected({action,id:preview.id,revision:"a".repeat(96),files:["b".repeat(64)],confirm:true});
     }
     const request={...preview};
     const pending=await probe(request);
     request.id="foreign";
     assert.equal(pending.outcome(),undefined);
     await rejected(preview);
     const {run,task,claim,actor}=f.plan;
     await assert.rejects(f.service.manage({run,task,claim,actor},"inspect"),/SEPIA_TASK_REFUSED/);
     await op.finish({receipts});
     assert.equal(list.mock.callCount(),0);
     op.close();
     if(fault==="closing")await f.service.close();
     await new Promise(yes=>setImmediate(yes));
     assert.notEqual(pending.outcome(),undefined);
     await pending.done;
     if(fault==="closing"){
      assert.match(String(pending.outcome()),/SEPIA_TASK_REFUSED/);
      assert.equal(list.mock.callCount(),0);
     }else{
      assert.equal(pending.outcome(),dispatched);
      assert.equal(list.mock.callCount(),1);
      await assert.rejects(f.service.review(preview),dispatched);
     }
    }finally{list.mock.restore();}
    continue;
   }
   if(fault!=="publish"&&fault!=="transcript"){
    assert.deepEqual(await op.request({op:"cancel"}),{stopped:true});
    assert.deepEqual(readFileSync(join(root,"inspected"),"utf8").trim().split("\n").sort(),["t1","t2"]);
   }
   const result=await op.finish({receipts}),entries=f.service.list();
   assert.deepEqual(result.records,entries);
   assert.equal(entries[0]?.phase,fault==="locked"?"running":fault==="before"?"uncertain":"reaped");
   assert.equal(entries[0]?.publication,"unconfirmed");
   assert.equal(entries[1]?.phase,"settled");assert.equal(entries[1]?.publication,"confirmed");assert.equal(entries[1]?.outcome,"completed");
   if(fault==="locked"){
    op.close();await new Promise(yes=>setImmediate(yes));fault="released";
    const {run,task,claim,actor}=f.plan;
    const seen=await f.service.manage({run,task,claim,actor},"inspect") as any;
    assert.equal(seen.record.phase,"uncertain");assert.equal(seen.record.publication,"unconfirmed");
    assert.deepEqual(f.service.list()[1],entries[1]);
   }
  }finally{op.close();await f.service.close();}
 }
});
