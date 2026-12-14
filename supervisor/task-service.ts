/** Session-owned operator dispatcher. No worker/model broker exposes task I/O. */
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmdirSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { join } from "node:path";
import { reviewAccess } from "./task-review-policy.ts";
import { TaskOrders, type TaskLaunchPlan } from "./task-orders.ts";
import { TaskWorkspaceStore, type TaskBinding, type TaskAttempt } from "./task-workspace-store.ts";
import { NativeTasks, type NativeTaskEvent } from "./native-tasks.ts";
import { TaskPort } from "./task-port.ts";
import { TaskWorker, type TaskResult } from "./task-worker.ts";
import { TaskTransport } from "../extensions/shared/task-transport.ts";
import { taskPublication } from "./task-publication.ts";
import { modelLease } from "./model-channel.ts";
import { spawnNativeSession, nativeFailure } from "./native-session.ts";
import { CONTROL_MODEL, type LiveModels } from "./live-models.ts";
import type { NativeRequest } from "./session-controller.ts";
import { validTaskDefinition, type TaskDefinition } from "../extensions/shared/task-workspace-protocol.ts";
const refused=():never=>{throw new Error("SEPIA_TASK_REFUSED");};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const bindingOf=(v:TaskBinding):TaskBinding=>({run:v.run,task:v.task,claim:v.claim,actor:v.actor});
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Interpret only a complete native list. Other revisions remain conflicts, not
 * proof that a reservation disappeared or that any workflow completed. */
export function taskStorageOutcome(record:TaskAttempt,report:Record<string,unknown>):"present"|"archived"|"empty"|"deleted"{
 if(!["releasing","deleting"].includes(record.phase)||report.version!==1||!Array.isArray(report.reservations)||report.reservations.length>2048)return refused();
 const ids=new Set<string>();for(const r of report.reservations){if(!object(r)||typeof r.id!=="string"||ids.has(r.id))return refused();ids.add(r.id);}
 const native=report.reservations.find(r=>r.id===record.native),archive=report.reservations.find(r=>r.id===(record.archive??record.native+"."+record.releaseRevision));
 if(native&&archive||report.reservations.some(r=>r.id.startsWith(record.native+".")&&r!==archive))return refused();
 if(record.phase==="releasing"){
  if(archive){if(archive.state!=="archive")return refused();return "archived";}
  if(!native&&record.emptyRelease)return "empty";
 }else if(!archive&&!native)return "deleted";
 return "present";
}
/** A review is an operator action. No worker route takes a project path, a patch,
 * an identity or file contents. The native controller re-derives every change. */
export type TaskReviewAction =
 | { action:"review"; id:string }
 | { action:"apply"|"undo"; id:string; revision:string; files:string[]; confirm:true };
export function reviewAction(input:unknown):TaskReviewAction {
 if(!object(input)||typeof input.id!=="string"||!/^task-[a-f0-9]{59}$/.test(input.id))return refused();
 const {action,id,revision,files,confirm}=input;
 const keys=Object.keys(input).sort().join(",");
 if(action==="review"&&keys==="action,id")return {action,id};
 if((action!=="apply"&&action!=="undo")||keys!=="action,confirm,files,id,revision"||confirm!==true
    ||typeof revision!=="string"||!/^[a-f0-9]{64}$/.test(revision)||!Array.isArray(files)
    ||files.length<1||files.length>24||new Set(files).size!==files.length
    ||files.some(f=>typeof f!=="string"||!/^[a-f0-9]{64}$/.test(f)))return refused();
 return {action,id,revision,files:[...files],confirm};
}
type ReviewSource=Pick<NativeRequest,"Project"|"Policy"|"Vault"|"Selection">;
export async function reviewTaskFiles(program:string,source:ReviewSource,store:TaskWorkspaceStore,owner:string,input:TaskReviewAction,signal?:AbortSignal) {
 const op=reviewAction(input);
 const record=store.list(owner).find(r=>r.native===op.id);
 if(!record||record.publication!=="confirmed"||record.outcome!=="completed"
    ||(record.phase!=="settled"&&record.phase!=="archived")||signal?.aborted)return refused();
 const {Vault,Policy,Project,Selection}=source;
 const id=record.archive||record.native;
 const dispatch=async()=>{
  const base={Version:1,Operation:"task-review",Vault,Policy,Project,Selection,ID:id};
  const paths=await sendReview(program,{...base,Action:"paths"},id,signal);
  if(paths.status!=="paths"||paths.completed.length)return refused();
  const Access=reviewAccess(Vault,Project,id,paths.changes);
  const packet={...base,Action:op.action,Access,...(op.action==="review"?{}:{Revision:op.revision,Files:op.files,Confirm:op.confirm})};
  const report=await sendReview(program,packet,id,signal);
  if(op.action==="review"){
   if(report.status!=="review"||report.completed.length)return refused();
  }else if(report.revision!==op.revision||!["complete","partial"].includes(String(report.status))
    ||!same(report.completed,op.files.slice(0,report.completed.length))
    ||report.status==="complete"&&report.completed.length!==op.files.length)return refused();
  return {...report,project:Project};
 };
 return op.action==="review"?dispatch():store.withReview(record,dispatch);
}
async function sendReview(program:string,packet:object,id:string,signal?:AbortSignal) {
 if(signal?.aborted)return refused();
 const child=spawnNativeSession(program,Buffer.from(JSON.stringify(packet)));
 const stop=()=>{child.kill("SIGTERM");};
 const timer=setTimeout(stop,120_000);
 signal?.addEventListener("abort",stop,{once:true});
 try {
  child.stdin.end();child.stderr.resume();
  const chunks:Buffer[]=[];let size=0;
  child.stdout.on("data",(b:Buffer)=>{size+=b.length;if(size>2<<20)stop();else chunks.push(b);});
  const [code]=await once(child,"close");
  if(code!==0)throw nativeFailure(child,code);
  if(size>2<<20)return refused();
  const report:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
  if(!object(report)||report.version!==1||report.task!==id||typeof report.revision!=="string"
   ||!/^[a-f0-9]{64}$/.test(report.revision)||!Array.isArray(report.changes)||report.changes.length>128||!Array.isArray(report.completed))return refused();
  return {...report,status:report.status,revision:report.revision,completed:report.completed,changes:report.changes};
 }finally{clearTimeout(timer);signal?.removeEventListener("abort",stop);}
}

export interface TaskOperator {
 readonly order:string;
 request(value:unknown):Promise<unknown>;
 finish(reply:unknown):Promise<{record:TaskAttempt}>;
 close():void;
}
interface Attempt {
 binding:TaskBinding;record:TaskAttempt;worker:TaskWorker;port:TaskPort;publication:string;
 result?:TaskResult;done:Promise<void>;close:()=>Promise<void>;stopping?:Promise<{stopped:true}>;
}
export class TaskService {
 readonly #orders=new TaskOrders();readonly #store:TaskWorkspaceStore;readonly #owner:string;readonly #models:LiveModels;
 readonly #program:string;readonly #request:NativeRequest;readonly #language:"en"|"fr";readonly #file:string;
 readonly #known=new Set<string>();
 #native?:NativeTasks;#closed=false;#busy=false;#operator=false;#attempt?:Attempt;
 constructor(agent:string,owner:string,models:LiveModels,program:string,request:NativeRequest,language:"en"|"fr",file:string){
  this.#store=new TaskWorkspaceStore(agent);this.#owner=owner;this.#models=models;this.#program=program;this.#request=structuredClone(request);this.#language=language;this.#file=file;
 }
 list(){return this.#store.list(this.#owner);}
 /** Only ThreadChild can own this handle, during its proven operator command. */
 operator(input:TaskLaunchPlan,definitionInput:TaskDefinition,current:()=>boolean,ended:()=>void=()=>{}):TaskOperator{
  const plan=structuredClone(input),definition=structuredClone(definitionInput);
  if(this.#closed||this.#busy||this.#operator||this.#attempt||plan.owner!==this.#owner||plan.agent!=="general"||!validTaskDefinition(definition)
   ||createHash("sha256").update(JSON.stringify(definition)).digest("hex")!==plan.definition)return refused();
  let closed=false,started=false,finished=false,accepted=false,dispatched=false;let attempt:Attempt|undefined,starting:Promise<Attempt>|undefined,cancelling:Promise<{stopped:true}>|undefined;
  const signal=new AbortController(),valid=()=>!closed&&!this.#closed&&!this.#models.closed&&current();
  const order=this.#orders.issue(plan,valid);this.#operator=true;
  return Object.freeze({order,
   request:async(value:unknown)=>{
    if(!valid()||!object(value))return refused();
    if(value.op==="start"){
     if(started||Object.keys(value).sort().join(",")!=="definition,op,order,plan"||value.order!==order||!same(value.plan,plan)||!same(value.definition,definition))return refused();
     started=true;starting=this.#start(order,plan,definition,valid,signal.signal,ended,owned=>{attempt=owned;},()=>{dispatched=true;});
     try{attempt=await starting;accepted=true;return cancelling?{accepted:false,cancelled:true}:{accepted:true};}
     catch(error){if(cancelling)return {accepted:false,cancelled:true};throw error;}
    }
    if(value.op==="cancel"){
     if(Object.keys(value).join(",")!=="op"||!starting)return refused();
     const admission=starting;return cancelling??=(async()=>{signal.abort();await admission.catch(()=>{});
      if(!dispatched)return {stopped:true as const};
      if(!attempt)return refused();return this.#stopAttempt(attempt);
     })();
    }
    if(!attempt||!accepted)return refused();
    try{return await attempt.port.request(value);}catch(error){if(cancelling||attempt.stopping)return {kind:"cancelled"};throw error;}
   },
   finish:async(reply:unknown)=>{
    if(finished||!valid()||!attempt||!object(reply)||reply.publication!==attempt.publication)return refused();finished=true;
    await attempt.done;
    if(!valid()||!attempt.result||!taskPublication(this.#file,plan,attempt.result,attempt.publication,reply.entry))return refused();
    if(attempt.record.phase==="reaped")attempt.record=await this.#store.published(attempt.record,valid);
    return {record:structuredClone(attempt.record)};
   },
   close:()=>{if(closed)return;closed=true;signal.abort();this.#operator=false;attempt?.port.close();
    if(attempt)void attempt.done.finally(()=>{if(this.#attempt===attempt)this.#attempt=undefined;}).catch(()=>{});
   },
  });
 }
 async #nativeOwner():Promise<NativeTasks>{
  if(this.#closed)return refused();
  if(!this.#native)this.#native=new NativeTasks(this.#program,this.#request,()=>{this.#closed=true;this.#orders.close();this.#attempt?.worker.lost();});
  await this.#native.ready;if(this.#closed)return refused();return this.#native;
 }
 async #start(order:string,plan:TaskLaunchPlan,definition:TaskDefinition,current:()=>boolean,signal:AbortSignal,ended:()=>void,observe:(attempt:Attempt)=>void,dispatch:()=>void):Promise<Attempt>{
  if(this.#closed||this.#busy||this.#attempt)return refused();
  const permit=this.#orders.consume(order,plan);this.#busy=true;
  let record:TaskAttempt|undefined,dispose:(()=>Promise<void>)|undefined,sent=false,attempt:Attempt|undefined;
  const authorized=()=>permit.current()&&current()&&!signal.aborted;
  try{
   const binding=bindingOf(plan);record=await this.#store.reserve(this.#owner,binding,authorized);
   const endpoint=await this.#models.prepareTask({},signal);
   if(!authorized()||!endpoint.valid()){endpoint.revoke();return refused();}
   let directory:string|undefined,server:ReturnType<typeof createServer>|undefined,lease:ReturnType<typeof modelLease>|undefined,disposed=false;
   dispose=async()=>{if(disposed)return;disposed=true;endpoint.revoke();lease?.revoke();if(server?.listening)await new Promise<void>(yes=>server!.close(()=>yes()));if(directory){try{rmdirSync(directory);}catch{}}};
   directory=mkdtempSync("/tmp/sepia-task-model-");
   lease=modelLease({models:new Map([[CONTROL_MODEL,endpoint.resolve(CONTROL_MODEL)!]]),resolveModel:endpoint.resolve,maxConnections:10000,maxActive:4,requestBytes:4<<20,responseBytes:64<<20,frameBytes:4<<20,maxTokens:1_000_000,requestMs:120_000,leaseMs:definition.limitMS});
   server=createServer(socket=>lease!.attach(socket));server.listen(join(directory,"model.sock"));await once(server,"listening");
   const native=await this.#nativeOwner();record=await this.#store.transition(record,"running",undefined,authorized);
   const command=async(action:"input"|"eof"|"stop",data?:Buffer)=>{const response=await native.command(this.#owner,binding,action,{data});if(!response.ok)return refused();};
   const transport=new TaskTransport({input:data=>command("input",data),eof:()=>command("eof"),stop:()=>command("stop")});
   const port=new TaskPort(authorized,()=>worker.stop(),ended),worker=new TaskWorker(transport,port,authorized);
   attempt={binding,record,worker,port,publication:randomUUID(),done:Promise.resolve(),close:dispose};this.#attempt=attempt;
   const owned=attempt;observe(owned);
   owned.done=worker.result.then(async result=>{
    owned.result=result;
    try{owned.record=await this.#store.transition(owned.record,transport.nativeOK&&transport.nativeCode===undefined?"reaped":"uncertain",transport.nativeOK&&transport.nativeCode===undefined?result.checkpoint.outcome:undefined,()=>true);}
    finally{await owned.close();}
    port.settle({publication:owned.publication,...result});
   });void owned.done.catch(()=>{port.close();});
   const cancel=()=>{port.close();};signal.addEventListener("abort",cancel,{once:true});
   void owned.done.finally(()=>signal.removeEventListener("abort",cancel)).catch(()=>{});
   worker.start();let answer!:Promise<NativeTaskEvent>;
   permit.commit(()=>{
    if(!authorized()||!endpoint.valid())return refused();
    this.#known.add(record!.native);dispatch();
    answer=native.start(this.#owner,binding,{Broker:directory!,Settings:endpoint.configuration.settings,Models:endpoint.configuration.broker,Profiles:endpoint.configuration.profiles,
     Context:JSON.stringify({version:1,name:"task-"+binding.task,lease:endpoint.lease}),Language:this.#language,LimitMS:definition.limitMS},event=>transport.receive(event));sent=true;
   });
   const accepted=await answer;if(!accepted.ok){worker.lost();return refused();}
   if(!authorized()||!endpoint.valid()||transport.receivedNative){worker.stop();return owned;}
   void worker.prompt(endpoint.lease.target.model,definition.prompt).catch(()=>{});return owned;
  }catch(error){
   permit.revoke();attempt?.port.close();if(attempt&&!sent)attempt.worker.lost();
   if(attempt){await attempt.done.catch(()=>{});if(this.#attempt===attempt)this.#attempt=undefined;}
   else{await dispose?.();if(record)await this.#store.transition(record,"uncertain",undefined,()=>true).catch(()=>{});}
   throw error;
  }finally{this.#busy=false;}
 }
 /** Stop acknowledgement proves native quiescence, independently of model success.
  * Inspect runs through the same retained owner: a lost receipt or cleanup
  * capability remains uncertain even when the worker process has ended. */
 #stopAttempt(attempt:Attempt):Promise<{stopped:true}>{
  return attempt.stopping??=(async()=>{
   attempt.port.close();await attempt.done;
   if(!this.#native||!this.#known.has(attempt.record.native))return refused();
   const report=await this.#manageNative(attempt.record,"inspect");
   if(report.version!==1||!Array.isArray(report.reservations)||report.reservations.length!==1
    ||report.reservations[0]?.id!==attempt.record.native||report.reservations[0]?.state!=="idle")return refused();
   return {stopped:true as const};
  })();
 }
 async #manageNative(record:TaskAttempt,action:"inspect"|"release"|"delete-archive"|"list",revision?:string):Promise<Record<string,unknown>>{
  if(action!=="list"&&this.#native&&this.#known.has(record.native)){
   const result=await this.#native.command(this.#owner,bindingOf(record),action,{revision});
   if(!result.ok||!object(result.report))return refused();return result.report;
  }
  const child=spawnNativeSession(this.#program,Buffer.from(JSON.stringify({Version:1,Operation:"manage",Vault:this.#request.Vault,Policy:this.#request.Policy,ID:action==="list"?"":record.archive||record.native,Action:action,Revision:revision??""})));
  child.stdin.end();child.stderr.resume();let bytes=0;const chunks:Buffer[]=[];
  child.stdout.on("data",(b:Buffer)=>{bytes+=b.length;if(bytes>1<<20){child.kill("SIGTERM");return;}chunks.push(b);});
  const timer=setTimeout(()=>child.kill("SIGTERM"),120_000);
  try{const [code]=await once(child,"close");if(code!==0)throw nativeFailure(child,code);if(bytes>1<<20)return refused();const report=JSON.parse(Buffer.concat(chunks).toString("utf8"));return object(report)?report:refused();}
  finally{clearTimeout(timer);}
 }
 /** A lost archive/delete receipt is reconciled from a fresh native vault list,
  * never from a missing file guessed in the host filesystem. This starts no worker. */
 async #reconcile(record:TaskAttempt):Promise<TaskAttempt>{
  if(!["releasing","deleting"].includes(record.phase))return record;
  const report=await this.#manageNative(record,"list");
  const outcome=taskStorageOutcome(record,report);
  if(outcome==="archived")return this.#store.released(record,record.native+"."+record.releaseRevision,()=>!this.#closed);
  if(outcome==="empty")return this.#store.released(record,"",()=>!this.#closed);
  if(outcome==="deleted")return this.#store.deleted(record,()=>!this.#closed);
  return record;
 }
 async review(op:TaskReviewAction) {
  if(this.#closed||this.#busy||this.#operator||this.#attempt)return refused();
  this.#busy=true;
  try{return await reviewTaskFiles(this.#program,this.#request,this.#store,this.#owner,op);}
  finally{this.#busy=false;}
 }
 /** Explicit host actions use a durable binding, never an arbitrary path. */
 async manage(binding:TaskBinding,action:"inspect"|"stop"|"release"|"delete-archive",revision?:string):Promise<unknown>{
  if(this.#closed||this.#busy)return refused();let record=this.#store.get(this.#owner,binding);if(!record)return refused();
  if(action==="stop"){
   if(!this.#native||this.#attempt?.record.native!==record.native)return refused();
   const attempt=this.#attempt;await this.#stopAttempt(attempt);return {record:structuredClone(attempt.record),stopped:true};
  }
  if(action==="inspect"){
   record=await this.#reconcile(record);if(record.phase==="deleted")return {record};
   if(this.#attempt?.record.native===record.native&&!this.#attempt.result)return {record,busy:true};
   const report=await this.#manageNative(record,"inspect");
   // Observation can mark a lost execution acknowledgement uncertain; an idle
   // native slot never manufactures a positive task result.
   if(!this.#attempt&&["reserved","running"].includes(record.phase))record=await this.#store.transition(record,"uncertain",undefined,()=>!this.#closed);
   return {record,native:report};
  }
  if(this.#operator&&this.#attempt?.record.native===record.native)return refused();
  this.#busy=true;
  try{
   record=await this.#reconcile(record);
   if(action==="release"){
    const expected=record,seen=await this.#manageNative(record,"inspect");
    const item=Array.isArray(seen.reservations)&&seen.reservations.length===1?seen.reservations[0]:undefined;
    if(!item||item.state==="recovery"&&record.outcome==="completed"||item.id!==record.native||item.revision!==revision)return refused();
    record=await this.#store.beginRelease(record,revision??"",()=>!this.#closed,item.entries===1&&item.bytes===0);
    const result=await this.#manageNative(expected,"release",revision);
    record=await this.#store.released(record,typeof result.archive==="string"?result.archive:"",()=>!this.#closed);
   }else{
    const expected=record,seen=await this.#manageNative(record,"inspect");
    const item=Array.isArray(seen.reservations)&&seen.reservations.length===1?seen.reservations[0]:undefined;
    if(!item||item.state!=="archive"||item.id!==record.archive||item.revision!==revision)return refused();
    record=await this.#store.beginDelete(record,revision??"",()=>!this.#closed);
    await this.#manageNative(expected,"delete-archive",revision);record=await this.#store.deleted(record,()=>!this.#closed);
   }
   if(this.#attempt?.record.native===record.native)this.#attempt.record=record;
   return {record};
  }finally{this.#busy=false;}
 }
 async close(){this.#closed=true;this.#orders.close();this.#attempt?.port.close();try{await this.#native?.close();}finally{await this.#attempt?.done;await this.#attempt?.close();}}
}
