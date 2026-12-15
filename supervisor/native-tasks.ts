/** Long-lived trusted native owner. fd6/fd7 never reach a worker. */
import { spawn, type ChildProcess } from "node:child_process";
import { isAbsolute } from "node:path";
import type { Readable, Writable } from "node:stream";
import type { NativeRequest } from "./session-controller.ts";
import type { TaskBinding } from "./task-workspace-store.ts";
import { taskNativeKey, taskNativeID } from "./task-workspace-store.ts";
import { SessionFailure } from "./native-session.ts";
export interface NativeTaskStart { Broker:string;Settings:string;Models:string;Profiles:string;Context:string;Language:"en"|"fr";LimitMS:number }
export interface NativeTaskEvent { version:1;sequence?:number;kind:"ready"|"reply"|"stdout"|"stderr"|"settled";key:{Run:string;Task:string;Claim:string};ok:boolean;data?:string;id?:string;code?:string;report?:unknown }
const refused=():never=>{throw new SessionFailure("REFUSED");};
export class NativeTasks {
 readonly #child:ChildProcess; readonly #commands:Writable; readonly #events:Readable; readonly #life:Writable;
 readonly #pending=new Map<number,{key:ReturnType<typeof taskNativeKey>;resolve:(value:NativeTaskEvent)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
 readonly closed:Promise<void>; readonly ready:Promise<void>;
 #sequence=0;#failed=false;#finished=false;#retired=false;#closing=false;#data=Buffer.alloc(0);
 readonly #turns=new Map<number,{id:string;key:ReturnType<typeof taskNativeKey>;event:(value:NativeTaskEvent)=>void}>();
 constructor(program:string,request:NativeRequest,onEnd:()=>void){
  if(!isAbsolute(program))throw new SessionFailure("REFUSED");
  const control=Buffer.from(JSON.stringify({...request,Operation:"tasks",Args:[]}));if(control.length>2<<20)throw new SessionFailure("REFUSED");
  const child=this.#child=spawn(program,[],{cwd:"/",env:{},shell:false,stdio:["ignore","ignore","ignore","pipe","pipe","pipe","pipe","pipe"]});
  const packet=child.stdio[3] as Writable;this.#life=child.stdio[4] as Writable;
  const diagnostic=child.stdio.at(5) as Readable;this.#commands=child.stdio.at(6) as Writable;this.#events=child.stdio.at(7) as Readable;
  const fail=()=>this.#fail();let diagBytes=0;
  diagnostic.on("data",(b:Buffer)=>{diagBytes+=b.length;if(diagBytes>64)fail();});diagnostic.on("error",fail);
  for(const stream of [packet,this.#life,this.#commands,this.#events])stream.on("error",fail);
  child.on("error",fail);
  let ready=false;let resolveReady!:()=>void,rejectReady!:(error:Error)=>void;
  this.ready=new Promise((yes,no)=>{resolveReady=yes;rejectReady=no;});void this.ready.catch(()=>{});
  const timer=setTimeout(()=>{rejectReady(new SessionFailure("REFUSED"));fail();},30_000);
  this.#events.on("data",(chunk:Buffer)=>{try{
   if(this.#failed)return;
   if(this.#data.length+chunk.length>256<<10)return refused();
   this.#data=Buffer.concat([this.#data,chunk]);let at:number;
   while((at=this.#data.indexOf(10))>=0){
    const body=this.#data.subarray(0,at);this.#data=this.#data.subarray(at+1);
    if(body.length>128<<10)return refused();
    const event=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(body)) as NativeTaskEvent;
    if(event.version!==1||typeof event.ok!=="boolean")return refused();
    if(!ready){if(event.kind!=="ready"||!event.ok)return refused();ready=true;clearTimeout(timer);resolveReady();continue;}
    if(event.kind==="reply"){
     const pending=this.#pending.get(event.sequence!);if(!pending||JSON.stringify(event.key)!==JSON.stringify(pending.key)||event.data!==undefined||event.id!==undefined||event.ok&&event.code!==undefined)return refused();
     this.#pending.delete(event.sequence!);clearTimeout(pending.timer);pending.resolve(event);continue;
    }
    const turn=this.#turns.get(event.sequence!);
    if(!turn||JSON.stringify(event.key)!==JSON.stringify(turn.key)||!["stdout","stderr","settled"].includes(event.kind))return refused();
    if(event.kind!=="settled"&&(typeof event.data!=="string"||Buffer.from(event.data,"base64").length>16384||Buffer.from(event.data,"base64").toString("base64")!==event.data))return refused();
    if(event.kind==="settled"){if(event.data!==undefined||event.report!==undefined||event.ok&&event.code!==undefined||event.ok&&event.id!==turn.id||event.id!==undefined&&event.id!==turn.id)return refused();this.#turns.delete(event.sequence!);}
    turn.event(event);
   }
  }catch{fail();}});
  this.closed=new Promise(yes=>child.once("close",(code,signal)=>{
   this.#retired=this.#closing&&!this.#failed&&code===0&&signal===null&&diagBytes===0;
   clearTimeout(timer);this.#finished=true;this.#fail();rejectReady(new SessionFailure("REFUSED"));
   for(const stream of [packet,diagnostic,this.#life,this.#commands,this.#events])stream.destroy();onEnd();yes();
  }));
  packet.end(control);
 }
 #fail(){if(this.#failed)return;this.#failed=true;
  for(const p of this.#pending.values()){clearTimeout(p.timer);p.reject(new SessionFailure("REFUSED"));}this.#pending.clear();
  this.#life.destroy();this.#commands.destroy();this.#events.destroy();
  if(!this.#finished)this.#child.kill("SIGTERM");
 }
 #send(action:string,key:ReturnType<typeof taskNativeKey>,extra:Record<string,unknown>={}):{sequence:number;answer:Promise<NativeTaskEvent>}{
  if(this.#failed||this.#pending.size>=8||this.#sequence>=999_999||this.#commands.writableLength>64<<10)return refused();
  const sequence=++this.#sequence,data=Buffer.from(JSON.stringify({Version:1,Sequence:sequence,Action:action,Key:key,...extra})+"\n");
  if(data.length>2<<20)return refused();
  const answer=new Promise<NativeTaskEvent>((resolve,reject)=>{
   const timer=setTimeout(()=>{this.#fail();reject(new SessionFailure("REFUSED"));},120_000);timer.unref();
   this.#pending.set(sequence,{key,resolve,reject,timer});this.#commands.write(data,error=>{if(error)this.#fail();});
  });void answer.catch(()=>{});return {sequence,answer};
 }
 /** Synchronous admission boundary; the result promise only observes its receipt. */
 start(owner:string,binding:TaskBinding,start:NativeTaskStart,event:(value:NativeTaskEvent)=>void):Promise<NativeTaskEvent>{
  const key=taskNativeKey(owner,binding),id=taskNativeID(owner,binding);
  if(this.#turns.size>=2||[...this.#turns.values()].some(t=>t.id===id||t.key.Run!==key.Run||t.key.Task===key.Task))return refused();
  const sent=this.#send("start",key,{Start:start});this.#turns.set(sent.sequence,{id,key,event});
  return sent.answer.then(answer=>{if(!answer.ok)this.#turns.delete(sent.sequence);return answer;});
 }
 async command(owner:string,binding:TaskBinding,action:"input"|"eof"|"stop"|"inspect"|"release"|"delete-archive"|"retry-cleanup",extra:{data?:Buffer;revision?:string}={}):Promise<NativeTaskEvent>{
  if(action==="stop"&&(this.#pending.size>=8||this.#commands.writableLength>64<<10)){this.#fail();return refused();}
  return this.#send(action,taskNativeKey(owner,binding),{...(extra.data?{Data:extra.data.toString("base64")}:{}),...(extra.revision?{Revision:extra.revision}:{})}).answer;
 }
 async close():Promise<void>{this.#closing=true;this.#life.end();await this.closed;if(!this.#retired)return refused();}
}
