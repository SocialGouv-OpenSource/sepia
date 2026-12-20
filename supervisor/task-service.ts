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
import { TaskWorker, pairedReadiness, type TaskResult } from "./task-worker.ts";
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
const pageCursor=/^p1\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,7})\.[a-f0-9]{96}$/;
type BlockMode="blocks"|"merged-blocks";
type BlockView=BlockMode|"undo-blocks"|"undo-merged-blocks";
type BlockSelection={id:string;file:string;blocks:number[]};
type ConfirmBlocks=BlockSelection & {action:"apply"|"undo";view:BlockMode;revision:string;confirm:true};
const blockConfirmation=/^blocks-v1-[a-f0-9]{96}$/;
export type TaskReviewAction =
 | (BlockSelection & {action:"review";view:BlockView;cursor?:string})
 | ConfirmBlocks
 | { action:"review"; id:string }
 | { action:"review"; id:string; view:"file"|"merge"|"project"; file:string; cursor?:string }
 | { action:"apply"|"undo"; id:string; revision:string; files:string[]; confirm:true };
export function reviewAction(input:unknown):TaskReviewAction {
 if(!object(input)||typeof input.id!=="string"||!/^task-[a-f0-9]{59}$/.test(input.id))return refused();
 const {action,id,revision,files,confirm,view,file,cursor}=input;
 const keys=Object.keys(input).sort().join(",");
 if(action==="review"&&keys==="action,id")return {action,id};
 if("blocks" in input){
  if(typeof file!=="string"||!/^[a-f0-9]{64}$/.test(file)||!Array.isArray(input.blocks)
     ||!input.blocks.length||input.blocks.length>128)return refused();
  const blocks:number[]=[];
  for(const n of input.blocks){
   if(!Number.isSafeInteger(n)||Object.is(n,-0)||n<=(blocks.at(-1)??-1)||n>=65536)return refused();
   blocks.push(n);
  }
  if(action==="review"&&(view==="blocks"||view==="merged-blocks"||view==="undo-blocks"||view==="undo-merged-blocks")){
   if(keys==="action,blocks,file,id,view")return {action,id,view,file,blocks};
   if(keys==="action,blocks,cursor,file,id,view"&&typeof cursor==="string"&&pageCursor.test(cursor))
    return {action,id,view,file,blocks,cursor};
   return refused();
  }
  if((action!=="apply"&&action!=="undo")||(view!=="blocks"&&view!=="merged-blocks")||keys!=="action,blocks,confirm,file,id,revision,view"
     ||confirm!==true||typeof revision!=="string"||!blockConfirmation.test(revision))return refused();
  return {action,id,view,file,blocks,revision,confirm};
 }
 if(action==="review"&&(view==="file"||view==="merge"||view==="project")&&typeof file==="string"&&/^[a-f0-9]{64}$/.test(file)){
  if(keys==="action,file,id,view")return {action,id,view,file};
  if(keys==="action,cursor,file,id,view"&&typeof cursor==="string"&&pageCursor.test(cursor))
   return {action,id,view,file,cursor};
  return refused();
 }
 if((action!=="apply"&&action!=="undo")||keys!=="action,confirm,files,id,revision"||confirm!==true
    ||typeof revision!=="string"||!/^[a-f0-9]{64}(?:[a-f0-9]{32})?$/.test(revision)||!Array.isArray(files)
    ||files.length<1||files.length>24||new Set(files).size!==files.length
    ||files.some(f=>typeof f!=="string"||!/^[a-f0-9]{64}$/.test(f)))return refused();
 return {action,id,revision,files:[...files],confirm};
}
/** Compare only previews already filtered by the native permission checks.
 * A sibling slot is never accepted from a page, a command line or a worker. */
export function pairedPreview(primary:{revision:string;changes:unknown[]},peer:{task:string;slot:string;revision:string;changes:unknown[]}) {
 const visible=(row:unknown):row is Record<string,unknown>&{path:string}=>object(row)&&row.state!=="blocked"&&typeof row.path==="string"&&row.path.length>0;
 const paths=peer.changes.filter(visible).map(r=>r.path);
 const changes=primary.changes.map(row=>{
  if(!visible(row)||!paths.some(path=>row.path===path||row.path.startsWith(path+"/")||path.startsWith(row.path+"/")))return row;
  return {...row,competingTask:peer.task};
 });
 // The same confirmation becomes stale even when only the other review changed.
 const revision=createHash("sha384").update(JSON.stringify(["task-pair-sha384-v1",primary.revision,peer.slot,peer.revision])).digest("hex");
 return {changes,revision};
}

type ReviewSource=Pick<NativeRequest,"Project"|"Policy"|"Vault"|"Selection">;
export async function reviewTaskFiles(program:string,source:ReviewSource,store:TaskWorkspaceStore,owner:string,input:TaskReviewAction,signal?:AbortSignal) {
 const op=reviewAction(input);
 const record=store.list(owner).find(r=>r.native===op.id);
 if(!record||record.publication!=="confirmed"||record.outcome!=="completed"
    ||(record.phase!=="settled"&&record.phase!=="archived")||signal?.aborted)return refused();
 const {Vault,Policy,Project,Selection}=source;
 const prepare=async(attempt:TaskAttempt)=>{
  const ID=attempt.archive||attempt.native;
  const base={Version:1,Operation:"task-review",Vault,Policy,Project,Selection,ID};
  const paths=await sendReview(program,{...base,Action:"paths"},ID,signal);
  const diagnostic=paths.status==="recovery";
  if(paths.completed.length||(diagnostic?attempt.native!==op.id||op.action!=="review"||"view" in op:paths.status!=="paths"))return refused();
  return {packet:{...base,Access:reviewAccess(Vault,Project,ID,paths.changes)},changes:paths.changes,revision:paths.revision,diagnostic};
 };
 const preview=async(packet:Awaited<ReturnType<typeof prepare>>["packet"])=>{
  const report=await sendReview(program,{...packet,Action:"review"},packet.ID,signal);
  if(report.status!=="review"||report.completed.length)return refused();
  return report;
 };
 const dispatch=async()=>{
  // On writes this read is inside withReview's immediate transaction. An
  // archive, deletion or late publication cannot overtake the comparison.
  const siblings=store.list(owner).filter(r=>r.run===record.run&&r.native!==record.native);
  if(siblings.length>1)return refused();
  const sibling=siblings[0];
  // A terminal unconfirmed attempt has no actionable proposal. Never
  // manufacture a result for it, or block the independently confirmed peer.
  if(sibling&&["reserved","running"].includes(sibling.phase))return refused();
  const maintenance=sibling?.phase==="deleting"||sibling?.phase==="releasing";
  if(maintenance&&(op.action!=="review"||"view" in op))return refused();
  const {packet,changes,diagnostic}=await prepare(record);
  if(maintenance||diagnostic){
   // A concurrent archive action or an interrupted final journal write
   // must not hide an uncertain transition. Neither permits a full review.
   const report=await sendReview(program,{...packet,Action:"review"},packet.ID,signal);
   if(report.status!==(diagnostic?"recovery":"review")||report.completed.length)return refused();
   const recovery=report.changes.flatMap(row=>{
    if(!object(row)||row.state!=="uncertain"||typeof row.id!=="string"||!packet.Access.Allowed.includes(row.id))return [];
    if(!changes.some(c=>object(c)&&c.id===row.id&&c.path===row.path&&c.kind===row.kind))return [];
    const {state,id,path,kind,recovery,lastAction,blockMode,appliedBlocks,pendingBlocks}=row;
    return [{state,id,path,kind,recovery,lastAction,blockMode,appliedBlocks,pendingBlocks}];
   });
   if(!recovery.length||!store.list(owner).some(row=>same(row,record)))return refused();
   return {version:1,task:packet.ID,status:"review",revision:"",changes:recovery,completed:[],project:Project};
  }
  const published=sibling?.publication==="confirmed"&&sibling.outcome==="completed"&&["settled","archived"].includes(sibling.phase);
  if("view" in op){
   if(!packet.Access.Allowed.includes(op.file))return refused();
   const candidate=changes.find(row=>object(row)&&row.id===op.file);
   if(!object(candidate)||typeof candidate.path!=="string"||!candidate.path||typeof candidate.kind!=="string"
      ||!["modify","add","delete"].includes(candidate.kind))return refused();
   const partner=async()=>{
    if(!sibling||!published)return refused();
    // Only the confirmed partner of this launch may contribute text. Match
    // the exact visible path, never a prefix or an operator-supplied peer.
    const {packet:other,changes:peerRows}=await prepare(sibling);
    const matches=peerRows.filter(row=>object(row)&&row.path===candidate.path);
    const counterpart=matches[0];
    if(matches.length!==1||!object(counterpart)||typeof counterpart.id!=="string"
       ||!other.Access.Allowed.includes(counterpart.id))return refused();
    return {Peer:{ID:other.ID,Access:other.Access,File:counterpart.id},peer:{task:sibling.task,id:sibling.native,file:counterpart.id}};
   };
   const merged=op.view==="merge"||op.view==="merged-blocks"||op.view==="undo-merged-blocks";
   const pair=merged?await partner():undefined;
   const page={path:candidate.path,kind:candidate.kind};
   const read=async(request:object,expected:RequestedPage)=>{
    const report=await sendReview(program,{...packet,Action:"review",...request},packet.ID,signal,expected);
    const fresh=store.list(owner).filter(r=>r.run===record.run);
    if(pair){
     if(fresh.length!==2||!fresh.some(r=>same(r,record))||!fresh.some(r=>same(r,sibling)))return refused();
    }else if("blocks" in op){
     if(!fresh.some(row=>same(row,record))||!same(fresh.filter(row=>row.native!==record.native),siblings))return refused();
    }
    return {...report,project:Project,...pair?{peer:pair.peer}:{}};
   };
   if("blocks" in op){
    // No second owner for a file with a pending or active installation.
    // In single-task mode bind a published sibling without forwarding its text.
    const rival=!pair&&published&&sibling?await prepare(sibling):undefined;
    if(rival?.changes.some(row=>object(row)&&row.path===page.path&&row.held===true))return refused();
    const Context=createHash("sha384").update(JSON.stringify(["task-block-context-v1",owner,record,sibling,rival?.revision,rival?.packet.Access])).digest("hex");
    const Undo=op.action==="undo"||op.view==="undo-blocks"||op.view==="undo-merged-blocks";
    const Blocks={File:op.file,Indices:op.blocks,Undo,Context,...pair?{Peer:pair.Peer}:{}};
    if(op.action==="review"){
     if(Undo&&page.kind!=="modify")page.kind=page.kind==="delete"?"add":"delete";
     return read({Blocks:{...Blocks,Cursor:op.cursor??""}},{...op,...page});
    }
    const report=await sendReview(program,{...packet,Action:op.action,Revision:op.revision,Blocks,Confirm:op.confirm},packet.ID,signal,op);
    return {...report,project:Project,...pair?{peer:pair.peer}:{}};
   }
   const Preview={File:op.file,Cursor:op.cursor??"",...op.view==="project"?{CompareProject:true}:{},...pair?{Peer:pair.Peer}:{}};
   return read({Preview},{...op,...page});
  }
  let revision=op.action==="review"?"":op.revision;
  if(sibling&&published){
   const {packet:other,changes:peerRows}=await prepare(sibling);
   if(op.action==="apply"&&changes.some(row=>object(row)&&typeof row.id==="string"&&op.files.includes(row.id)
     &&peerRows.some(peer=>object(peer)&&peer.path===row.path&&peer.held===true)))return refused();
   const rival=await preview(other);
   const current=await preview(packet);
   const combined=pairedPreview(current,{task:sibling.task,slot:other.ID,revision:rival.revision,changes:rival.changes});
   if(op.action==="review")return {...current,...combined,project:Project};
   if(op.revision!==combined.revision)return refused();
   revision=current.revision;
  }
  if(op.action==="review")return {...await preview(packet),project:Project};
  // Only a native v1 revision can reach the controller, including after a sibling was deleted.
  if(revision.length!==64)return refused();
  const report=await sendReview(program,{...packet,Action:op.action,Revision:revision,Files:op.files,Confirm:op.confirm},packet.ID,signal);
  if(report.revision!==revision||!["complete","partial"].includes(String(report.status))
    ||!same(report.completed,op.files.slice(0,report.completed.length))
    ||report.status==="complete"&&report.completed.length!==op.files.length)return refused();
  return {...report,revision:op.revision,project:Project};
 };
 return op.action==="review"?dispatch():store.withReview(record,dispatch);
}
type RequestedPage=Extract<TaskReviewAction,{action:"review";view:string}>&{path:string;kind:string};
const bounded=(n:unknown,limit=65536):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0&&n<=limit;

const onlyFields=(value:Record<string,unknown>,fields:string[])=>Object.keys(value).every(key=>fields.includes(key));
const projectStates=new Set(["unchanged","already-present","compatible","conflict","unavailable"]);
function validConflicts(merge:Record<string,unknown>){
 if(!bounded(merge.conflictCount,131072)||!merge.conflictCount||!Array.isArray(merge.conflicts))return false;
 if(merge.reason!=="overlap"){
  return merge.conflictCount===1&&!merge.conflicts.length&&typeof merge.reason==="string"
   &&["different-base","add-add","delete-modify","coarse","ambiguous","capacity"].includes(merge.reason);
 }
 return merge.conflicts.length===Math.min(128,merge.conflictCount)&&merge.conflicts.every(c=>
  object(c)&&onlyFields(c,["primary","peer","baseStart","baseLines"])&&bounded(c.primary,65535)&&bounded(c.peer,65535)&&bounded(c.baseStart)&&bounded(c.baseLines)&&c.baseStart+c.baseLines<=65536);
}

// A partial page must join the preceding one on both the block index and
// the UTF-8 byte offset. Never forward a differently scoped or stalled page.
function validPage(page:RequestedPage,p:unknown) {
 if(!object(p)||p.file!==page.file||p.mode!==page.view||p.path!==page.path||p.kind!==page.kind
   ||!bounded(p.total)||typeof p.coarse!=="boolean"||!Array.isArray(p.blocks)||p.blocks.length>128)return false;
 if(!onlyFields(p,["mode","file","path","kind","header","total","coarse","blocks","next","merge","projectState"]))return false;
 const selected="blocks" in page?page.blocks:undefined;
 if(selected&&p.total!==selected.length)return false;
 const merged=page.view==="merge"||page.view==="merged-blocks"||page.view==="undo-merged-blocks";
 if(page.view==="merge"){
  const merge=p.merge;
  if(!object(merge)||!onlyFields(merge,["status","reason","conflictCount","conflicts"]))return false;
  if(merge.status==="conflict")return !page.cursor&&p.next===undefined&&p.total===0&&p.header===""&&!p.blocks.length
    &&p.projectState==="not-checked"&&validConflicts(merge);
  if(merge.status!=="clean"||merge.reason!==undefined||merge.conflictCount!==0||!Array.isArray(merge.conflicts)||merge.conflicts.length)return false;
 }else if(p.merge!==undefined)return false;
 if((page.view==="file"||selected)?p.projectState!==undefined:typeof p.projectState!=="string"||!projectStates.has(p.projectState))return false;
 const before=page.kind==="add"?"/dev/null":"a/"+page.path,after=page.kind==="delete"?"/dev/null":"b/"+page.path;
 if(p.header!=="--- "+before+"\n+++ "+after+"\n"||(!p.blocks.length&&(p.total!==0||page.cursor)))return false;
 const start=page.cursor?.split(".");
 let index=Number(start?.[1]??0),offset=Number(start?.[2]??0),size=0;
 for(const block of p.blocks){
  if(!object(block)||block.index!==(selected?selected[index]:index)||block.offset!==offset||index>=p.total||!bounded(block.bytes,16<<20)
   ||!bounded(block.baseStart)||!bounded(block.baseLines)||block.baseStart+block.baseLines>65536
   ||!bounded(block.resultStart)||!bounded(block.resultLines)||block.resultStart+block.resultLines>65536
   ||block.baseLines+block.resultLines===0||typeof block.text!=="string"||!block.text
   ||Buffer.from(block.text).toString("utf8")!==block.text)return false;
  if(!onlyFields(block,["index","baseStart","baseLines","resultStart","resultLines","bytes","offset","text","source"]))return false;
  if(merged?!["primary","peer","both"].some(s=>s===block.source):block.source!==undefined)return false;
  const length=Buffer.byteLength(block.text);
  size+=length;
  offset+=length;
  if(size>65536||offset>block.bytes)return false;
  if(offset===block.bytes){index++;offset=0;}
  else if(block!==p.blocks.at(-1))return false;
 }
 if(index===p.total)return p.next===undefined;
 return typeof p.next==="string"&&pageCursor.test(p.next)&&p.next.startsWith("p1."+index+"."+offset+".");
}
async function sendReview(program:string,packet:object,id:string,signal?:AbortSignal,page?:RequestedPage|ConfirmBlocks) {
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
   ||!Array.isArray(report.changes)||report.changes.length>128||!Array.isArray(report.completed))return refused();
  if(page&&"revision" in page){
   const fields=["version","task","status","revision","completed","changes","uncertain"];
   if(!onlyFields(report,fields)||report.revision!==page.revision||report.changes.length)return refused();
   if(report.status==="complete"){
    if(!same(report.completed,[page.file])||report.uncertain!==undefined)return refused();
   }else if(report.status!=="partial"||report.completed.length||report.uncertain!==undefined&&report.uncertain!==page.file)return refused();
  }else if(page){
   if(!onlyFields(report,["version","task","status","revision","completed","changes","preview"]))return refused();
   const p=report.preview;
   if("blocks" in page){
    if(report.status!=="plan"||report.completed.length||report.changes.length||!object(p)||!validPage(page,p))return refused();
    if(!(p.next?/^block-page-v1-[a-f0-9]{96}$/:blockConfirmation).test(report.revision))return refused();
   }else if(report.status!=="preview"||report.completed.length||report.changes.length||!/^preview-v1-[a-f0-9]{96}$/.test(report.revision)
     ||!validPage(page,p))return refused();
  }else if("preview" in report||(report.status==="recovery"?report.revision!=="":!/^[a-f0-9]{64}$/.test(report.revision)))return refused();
  return {...report,status:report.status,revision:report.revision,completed:report.completed,changes:report.changes};
 }finally{clearTimeout(timer);signal?.removeEventListener("abort",stop);}
}

export interface TaskProposal {plan:TaskLaunchPlan;definition:TaskDefinition}
/** The lead may wait on both channels. Each port still owns its own sequence
 * and answer tickets. Only a visible operator dialog is serialized. */
export class PairedTaskPorts {
 readonly #routing=new Set<number>();
 readonly #tickets=new Map<number,string>();
 readonly #ended=new Set<number>();
 #visible?:number;
 readonly #dialogs:(open?:boolean)=>void;
 constructor(dialogs:(open?:boolean)=>void){this.#dialogs=dialogs;}
 ended(index:number){
  this.#ended.add(index);
  if(this.#visible===index)this.#dialogs();
 }
 async request(value:Record<string,unknown>,send:(index:number,body:Record<string,unknown>)=>Promise<unknown>){
  const {index,...body}=value;
  if((index!==0&&index!==1)||this.#routing.has(index))return refused();
  this.#routing.add(index);
  try{
   if(body.op==="dialog"||body.op==="dismiss"){
    if(Object.keys(body).sort().join(",")!=="op,ticket"||typeof body.ticket!=="string"||body.ticket!==this.#tickets.get(index))return refused();
    if(body.op==="dismiss"){
     if(this.#visible!==index)return refused();
     this.#visible=undefined;return {active:false};
    }
    if(this.#visible!==undefined)return refused();
    if(this.#ended.has(index))return {active:false};
    this.#visible=index;this.#dialogs(true);return {active:true};
   }
   if(this.#visible===index||body.op!=="next"&&body.op!=="answer")return refused();
   if(body.op==="answer"){
    if(typeof body.ticket!=="string"||body.ticket!==this.#tickets.get(index))return refused();
    this.#tickets.delete(index);
   }else if(this.#tickets.has(index))return refused();
   const message=await send(index,body);
   if(object(message)&&message.kind==="question"){
    if(typeof message.ticket!=="string")return refused();
    this.#tickets.set(index,message.ticket);
   }
   return message;
  }finally{this.#routing.delete(index);}
 }
}
export interface TaskOperator {
 readonly order:string;
 request(value:unknown):Promise<unknown>;
 finish(reply:unknown):Promise<{record:TaskAttempt;records?:TaskAttempt[]}>;
 close():void;
}
interface Attempt {
 binding:TaskBinding;record:TaskAttempt;worker:TaskWorker;port:TaskPort;publication:string;
 result?:TaskResult;lostTransition?:boolean;done:Promise<void>;close:()=>Promise<void>;stopping?:Promise<{stopped:true}>;
}
export class TaskService {
 readonly #orders=new TaskOrders();readonly #store:TaskWorkspaceStore;readonly #owner:string;readonly #models:LiveModels;
 readonly #program:string;readonly #request:NativeRequest;readonly #language:"en"|"fr";readonly #file:string;
 readonly #known=new Set<string>();
 #wakePreview?:()=>void;
 #native?:NativeTasks;#closed=false;#busy=false;#operator=false;readonly #attempts=new Map<string,Attempt>();
 constructor(agent:string,owner:string,models:LiveModels,program:string,request:NativeRequest,language:"en"|"fr",file:string){
  this.#store=new TaskWorkspaceStore(agent);this.#owner=owner;this.#models=models;this.#program=program;this.#request=structuredClone(request);this.#language=language;this.#file=file;
 }
 list(){return this.#store.list(this.#owner);}
 /** Only ThreadChild can own this handle, during its proven operator command. */
 operator(input:TaskLaunchPlan,definitionInput:TaskDefinition,current:()=>boolean,ended:(open?:boolean)=>void=()=>{},companion?:TaskProposal):TaskOperator{
  const primary=structuredClone({plan:input,definition:definitionInput}),partner=structuredClone(companion);
  const items=partner?[primary,partner]:[primary];
  if(this.#closed||this.#busy||this.#operator||this.#attempts.size)return refused();
  for(const {plan,definition} of items){
   if(plan.owner!==this.#owner||plan.agent!=="general"||!validTaskDefinition(definition)
    ||createHash("sha256").update(JSON.stringify(definition)).digest("hex")!==plan.definition)return refused();
  }
  if(partner){
   const a=primary.plan,b=partner.plan;
   if(a.run!==b.run||a.branch!==b.branch||a.generation!==b.generation||a.task===b.task||a.actor===b.actor||a.claim===b.claim
    ||primary.definition.limitMS!==partner.definition.limitMS)return refused();
  }
  let closed=false,finished=false,accepted=false;
  const attempts:Attempt[]=[],dispatched=new Set<number>();
  let starting:Promise<void>|undefined,cancelling:Promise<{stopped:true}>|undefined;
  const signal=new AbortController(),valid=()=>!closed&&!this.#closed&&!this.#models.closed&&current();
  const orders=items.map(item=>this.#orders.issue(item.plan,valid)),order=orders[0]!;
  const pair=partner?new PairedTaskPorts(ended):undefined;
  this.#operator=true;
  const start=async()=>{
   // Prepare the two isolated model leases in order while the session is idle.
   // No provider prompt starts until both native admissions have answered.
   const prompts:Array<(gate?:ReturnType<typeof pairedReadiness>)=>void>=[];
   for(const [index,{plan,definition}] of items.entries()){
    if(signal.signal.aborted)return refused();
    await this.#start(orders[index]!,plan,definition,valid,signal.signal,pair?()=>pair.ended(index):ended,
     owned=>{attempts[index]=owned;},()=>dispatched.add(index),prompts);
   }
   if(signal.signal.aborted||prompts.length!==items.length||!valid())return refused();
   const gate=pair?pairedReadiness():undefined;
   for(const launch of prompts)launch(gate);
  };
  const route=async(index:number,body:Record<string,unknown>)=>{
   const attempt=attempts[index]!;
   try{return await attempt.port.request(body);}catch(error){
    if(cancelling)return {kind:"cancelled"};
    if(!pair){if(attempt.stopping)return {kind:"cancelled"};throw error;}
    if(!attempt.port.closed)throw error;
    // A port timeout is local. Drain its native result before proceeding.
    // The operator still requires independent idle proof for a stop.
    await attempt.done;
    if(!attempt.result)return refused();
    // An individually stopped sibling cannot discard the other's publication.
    return body.op==="next"?{kind:"result",result:{publication:attempt.publication,...attempt.result}}:{kind:"cancelled"};
   }
  };
  // Verify a receipt as soon as the lead publishes it. A later interruption
  // or a missing sibling receipt cannot roll this task back to unconfirmed.
  const receipts=new Map<number,unknown>();
  const publish=async(index:number,receipt:unknown)=>{
   const attempt=attempts[index],item=items[index];
   if(!attempt||!item||!attempt.result||!object(receipt)||receipts.has(index)||receipt.publication!==attempt.publication)return refused();
   await attempt.done;
   if(!valid()||receipts.has(index)||Object.keys(receipt).sort().join(",")!=="entry,publication"
    ||typeof receipt.entry!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(receipt.entry))return refused();
   if(!taskPublication(this.#file,item.plan,attempt.result,attempt.publication,receipt.entry)){
    if(!pair)return refused();
    // The operator may report both states. The transcript alone authorizes
    // confirmation, so this receipt can only describe a partial result.
    receipts.set(index,structuredClone(receipt));return false;
   }
   if(!attempt.lostTransition&&attempt.record.phase==="reaped"){
    try{attempt.record=await this.#store.published(attempt.record,valid);}
    catch(error){
     if(!pair||!valid())throw error;
     // Keep the unconfirmed snapshot. A lost commit acknowledgement is
     // insufficient to report a successful publication to the operator.
     receipts.set(index,structuredClone(receipt));return false;
    }
   }
   receipts.set(index,structuredClone(receipt));
   return attempt.record.publication==="confirmed";
  };
  return Object.freeze({order,
   request:async(value:unknown)=>{
    if(!valid()||!object(value))return refused();
    if(value.op==="start"){
     if(starting||Object.keys(value).sort().join(",")!==(partner?"definition,op,order,partner,plan":"definition,op,order,plan")
       ||value.order!==order||!same(value.plan,primary.plan)||!same(value.definition,primary.definition)||!same(value.partner,partner))return refused();
     starting=start();
     try{await starting;accepted=true;return cancelling?{accepted:false,cancelled:true}:{accepted:true};}
     catch(error){if(cancelling)return {accepted:false,cancelled:true};throw error;}
    }
    if(value.op==="cancel"){
     if(Object.keys(value).join(",")!=="op"||!starting)return refused();
     const admission=starting;return cancelling??=(async()=>{signal.abort();await admission.catch(()=>{});
      const results=await Promise.allSettled([...dispatched].map(i=>{
       const attempt=attempts[i];if(!attempt)return refused();
       return this.#stopAttempt(attempt);
      }));
      if(results.some(r=>r.status==="rejected"))return refused();
      return {stopped:true as const};
     })();
    }
    if(!accepted)return refused();
    if(value.op==="published"){
     if(!pair||Object.keys(value).sort().join(",")!=="index,op,receipt"||typeof value.index!=="number"||!Number.isSafeInteger(value.index))return refused();
     try{return {confirmed:await publish(value.index,value.receipt)};}
     catch{return {confirmed:false};}
    }
    return pair?pair.request(value,route):route(0,value);
   },
   finish:async(reply:unknown)=>{
    if(finished||!valid()||!accepted||!object(reply))return refused();finished=true;
    if(!pair)await publish(0,{entry:reply.entry,publication:reply.publication});
    else if(!Array.isArray(reply.receipts)||reply.receipts.length!==2||receipts.size!==2
     ||!same(reply.receipts,[receipts.get(0),receipts.get(1)]))return refused();
    for(const a of attempts)if(a.lostTransition)await this.#markUnconfirmed(a);
    const records=attempts.map(a=>structuredClone(a.record));
    return {record:records[0]!,...(pair?{records}:{})};
   },
   close:()=>{if(closed)return;closed=true;signal.abort();this.#operator=false;
    for(const attempt of attempts){
     attempt.port.close();
     void attempt.done.finally(()=>{
      this.#attempts.delete(attempt.record.native);
      if(!this.#attempts.size)this.#wakePreview?.();
     }).catch(()=>{});
    }
   },
  });
 }
 #retireAuthority(){this.#closed=true;this.#wakePreview?.();this.#orders.close();}
 async #nativeOwner():Promise<NativeTasks>{
  if(this.#closed)return refused();
  if(!this.#native)this.#native=new NativeTasks(this.#program,this.#request,()=>{this.#retireAuthority();for(const a of this.#attempts.values())a.worker.lost();});
  await this.#native.ready;if(this.#closed)return refused();return this.#native;
 }
 async #start(order:string,plan:TaskLaunchPlan,definition:TaskDefinition,current:()=>boolean,signal:AbortSignal,ended:()=>void,observe:(attempt:Attempt)=>void,dispatch:()=>void,prompts:Array<(gate?:ReturnType<typeof pairedReadiness>)=>void>):Promise<Attempt>{
  if(this.#closed||this.#busy||this.#attempts.size>=2)return refused();
  const permit=this.#orders.consume(order,plan);this.#busy=true;
  let record:TaskAttempt|undefined,dispose:(()=>Promise<void>)|undefined,sent=false,attempt:Attempt|undefined;
  const authorized=()=>permit.current()&&current()&&!signal.aborted;
  try{
   const binding=bindingOf(plan);record=await this.#store.reserve(this.#owner,binding,authorized);
   const endpoint=await this.#models.prepareTask({},signal,record.native);
   if(!authorized()||!endpoint.valid()){endpoint.revoke();return refused();}
   let directory:string|undefined,server:ReturnType<typeof createServer>|undefined,lease:ReturnType<typeof modelLease>|undefined,disposed=false;
   dispose=async()=>{if(disposed)return;disposed=true;endpoint.revoke();lease?.revoke();if(server?.listening)await new Promise<void>(yes=>server!.close(()=>yes()));if(directory){try{rmdirSync(directory);}catch{}}};
   directory=mkdtempSync("/tmp/sepia-task-model-");
   lease=modelLease({models:new Map([[CONTROL_MODEL,endpoint.resolve(CONTROL_MODEL)!]]),resolveModel:endpoint.resolve,maxConnections:10000,maxActive:4,requestBytes:4<<20,responseBytes:64<<20,frameBytes:4<<20,maxTokens:1_000_000,requestMs:120_000,leaseMs:definition.limitMS});
   server=createServer(socket=>lease!.attach(socket));server.listen(join(directory,"model.sock"));await once(server,"listening");
   const native=await this.#nativeOwner();record=await this.#store.transition(record,"running",undefined,authorized);
   const command=async(action:"input"|"eof"|"stop",data?:Buffer)=>{const response=await native.command(this.#owner,binding,action,{data});if(!response.ok)return refused();};
   const transport=new TaskTransport({input:data=>command("input",data),eof:()=>command("eof"),stop:()=>command("stop")});
   const port=new TaskPort(authorized,()=>worker.stop(),ended),worker=new TaskWorker(transport,port,()=>authorized()&&endpoint.valid());
   attempt={binding,record,worker,port,publication:randomUUID(),done:Promise.resolve(),close:dispose};this.#attempts.set(record.native,attempt);
   const owned=attempt;observe(owned);
   owned.done=worker.result.then(async result=>{
    owned.result=result;
    try{owned.record=await this.#store.transition(owned.record,transport.nativeOK&&transport.nativeCode===undefined?"reaped":"uncertain",transport.nativeOK&&transport.nativeCode===undefined?result.checkpoint.outcome:undefined,()=>true);}
    catch{
     // A terminal worker can still prove it stopped even when its outcome
     // could not be committed. Never offer that outcome for publication.
     owned.lostTransition=true;
     owned.result={nativeOK:false,checkpoint:{turn:1,outcome:"failed",text:"",truncated:false}};
     await this.#markUnconfirmed(owned);
    }finally{await owned.close();}
    port.settle({publication:owned.publication,...owned.result});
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
   prompts.push(gate=>{
    if(!authorized()||!endpoint.valid()||transport.receivedNative||owned.stopping){gate?.failed();worker.stop();return;}
    void worker.prompt(endpoint.lease.target.model,definition.prompt,gate).catch(()=>{});
   });return owned;
  }catch(error){
   permit.revoke();attempt?.port.close();if(attempt&&!sent)attempt.worker.lost();
   if(attempt){await attempt.done.catch(()=>{});this.#attempts.delete(attempt.record.native);}
   else{await dispose?.();if(record)await this.#store.transition(record,"uncertain",undefined,()=>true).catch(()=>{});}
   throw error;
  }finally{this.#busy=false;}
 }
 /** An interrupted registry write may have committed before losing its
  * acknowledgement. Accept only the same unconfirmed attempt. Retry only
  * the bookkeeping, never the task or a successful publication. */
 async #markUnconfirmed(attempt:Attempt){
  if(attempt.record.phase!=="running")return;
  try{
   const current=this.#store.get(this.#owner,attempt.binding);
   if(!current||current.sequence!==attempt.record.sequence||current.publication!=="unconfirmed")return;
   if(same(current,attempt.record))attempt.record=await this.#store.transition(current,"uncertain",undefined,()=>true);
   else if(current.revision===attempt.record.revision+1&&["reaped","uncertain"].includes(current.phase))attempt.record=current;
  }catch{/* Still busy. Keep the reservation for the next inspection. */}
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
   if(attempt.lostTransition)await this.#markUnconfirmed(attempt);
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
  if(this.#closed||this.#busy)return refused();
  op=reviewAction(op);
  this.#busy=true;
  try{
   // Publication is durable before the lead returns its final acknowledgement.
   // Hold at most one read-only preview across that gap. Never queue a write,
   // wait for a running sibling or dispatch before the operator actually drains.
   if(this.#operator||this.#attempts.size){
    if(op.action!=="review"||!this.#attempts.has(op.id)
     ||[...this.#attempts.values()].some(a=>a.record.phase!=="settled"||a.record.publication!=="confirmed"))return refused();
    await new Promise<void>(resolve=>{
     const timer=setTimeout(resolve,5_000);
     this.#wakePreview=()=>{clearTimeout(timer);resolve();};
    });
    if(this.#closed||this.#operator||this.#attempts.size)return refused();
   }
   return await reviewTaskFiles(this.#program,this.#request,this.#store,this.#owner,op);
  }finally{this.#wakePreview=undefined;this.#busy=false;}
 }
 /** Explicit host actions use a durable binding, never an arbitrary path. */
 async manage(binding:TaskBinding,action:"inspect"|"stop"|"release"|"delete-archive",revision?:string):Promise<unknown>{
  if(this.#closed)return refused();
  let record=this.#store.get(this.#owner,binding);if(!record)return refused();
  const attempt=this.#attempts.get(record.native);
  // A sibling may still be preparing. The admitted worker already belongs
  // to this operator and can be inspected or stopped independently.
  if(this.#wakePreview||this.#busy&&(!this.#operator||!attempt||action!=="inspect"&&action!=="stop"))return refused();
  if(action==="stop"){
   if(!this.#native||!attempt)return refused();
   await this.#stopAttempt(attempt);return {record:structuredClone(attempt.record),stopped:true};
  }
  if(action==="inspect"){
   record=await this.#reconcile(record);if(record.phase==="deleted")return {record};
   if(attempt&&!attempt.result)return {record,busy:true};
   const report=await this.#manageNative(record,"inspect");
   // Observation can mark a lost execution acknowledgement uncertain; an idle
   // native slot never manufactures a positive task result.
   if(!attempt&&["reserved","running"].includes(record.phase))record=await this.#store.transition(record,"uncertain",undefined,()=>!this.#closed);
   return {record,native:report};
  }
  if(this.#operator&&attempt)return refused();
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
   if(attempt)attempt.record=record;
   return {record};
  }finally{this.#busy=false;}
 }
 async close(){this.#retireAuthority();const attempts=[...this.#attempts.values()];
  for(const a of attempts)a.port.close();
  try{await this.#native?.close();}finally{
   const drained=await Promise.allSettled(attempts.map(async a=>{try{await a.done;}finally{await a.close();}}));
   if(drained.some(r=>r.status==="rejected"))return refused();
  }}
}
