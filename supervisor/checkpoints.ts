/** Idle private project checkpoints. No worker, browser, or caller chooses
 * the vault, native program, policy, source selection or destination paths. */
import { once } from "node:events";
import type { Writable } from "node:stream";
import { nativeFailure, SessionFailure, spawnNativeSession } from "./native-session.ts";
import type { NativeRequest } from "./session-controller.ts";
import { checkpointAccess } from "./task-review-policy.ts";

export type CheckpointAction =
 | { action:"review" }
 | { action:"enable"; confirm:true }
 | { action:"disable"; confirm:true; revision:string }
 | { action:"restore"; confirm:true; revision:string; files:string[] };
type Source = Pick<NativeRequest,"Project"|"Vault"|"ID"|"Policy"|"Selection">;
type Table = Record<string,unknown>;
const object = (v:unknown):v is Table => !!v && typeof v==="object" && !Array.isArray(v);
const id = (v:unknown):v is string => typeof v==="string" && v.length===96 && /^[a-f0-9]+$/.test(v);
const refuse = ():never => { throw new SessionFailure("REFUSED"); };

export function checkpointAction(input:unknown):CheckpointAction {
 if (!object(input)) return refuse();
 const {action,revision,files,confirm}=input;
 const keys=Object.keys(input).sort().join(",");
 if (action==="review" && keys==="action") return {action};
 if (confirm!==true) return refuse();
 if (action==="enable" && keys==="action,confirm") return {action,confirm};
 if (action==="disable" && keys==="action,confirm,revision" && (revision==="" || id(revision))) return {action,revision,confirm};
 if (action!=="restore" || keys!=="action,confirm,files,revision" || !id(revision)
     || !Array.isArray(files) || files.length<1 || files.length>24
     || files.some(value=>!id(value)) || new Set(files).size!==files.length) return refuse();
 return {action,revision,files:[...files],confirm};
}

export function checkpointInvocation(words:readonly string[]):CheckpointAction {
 const [self,group,action,arg,last]=words;
 if (self!=="self" || group!=="checkpoints") return refuse();
 if (action==="review" && words.length===3) return {action};
 if (action==="enable" && words.length===4 && arg==="--confirm") return {action,confirm:true};
 if (words.length!==5 || !arg) return refuse();
 if (action==="disable" && last==="--confirm") return checkpointAction({action,revision:arg==="empty"?"":arg,confirm:true});
 if (action==="restore" && last?.startsWith("--confirm=") && last.length<=10+24*97)
  return checkpointAction({action,revision:arg,files:last.slice(10).split(","),confirm:true});
 return refuse();
}

async function send(program:string, packet:Table, signal?:AbortSignal):Promise<Table> {
 if (signal?.aborted) return refuse();
 const child=spawnNativeSession(program,Buffer.from(JSON.stringify(packet)));
 child.stdin.end(); child.stderr.resume();
 const chunks:Buffer[]=[];
 let bytes=0;
 const stop=()=>{ child.kill("SIGTERM"); };
 const timer=setTimeout(stop,95_000);
 signal?.addEventListener("abort",stop,{once:true});
 try {
  child.stdout.on("data",(chunk:Buffer)=>{
   bytes+=chunk.length;
   if (bytes>3<<20) {stop();return;}
   chunks.push(chunk);
  });
  const [code]=await once(child,"close");
  if (code!==0) throw nativeFailure(child,code);
  if (bytes>3<<20 || signal?.aborted) return refuse();
  const report:unknown=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  return object(report)?report:refuse();
 } finally {
  clearTimeout(timer);
  signal?.removeEventListener("abort",stop);
 }
}

const errors={BUSY:"busy",CAPACITY:"capacity",CHANGED:"conflict",RECOVERY:"recovery",REFUSED:"refused"} as const;

// Reconstruct both the packet and the public result. Discovery names and
// policy decisions are private even when no file can be shown.
export async function checkpointCommand(program:string,source:Source,input:CheckpointAction,signal?:AbortSignal) {
 const op=checkpointAction(input);
 const {Vault,ID,Project,Policy,Selection}=source;
 const base={Version:1,Operation:"checkpoint",Vault,ID,Project,Policy,Selection};
 let writing=false;
 try {
  if (op.action==="enable" || op.action==="disable") {
   writing=true;
   const reply=await send(program,{...base,Action:op.action,Confirm:op.confirm,Revision:op.action==="disable"?op.revision:""},signal);
   if (reply.status==="refused") return {status:"refused"} as const;
   const status=op.action==="enable"?"enabled":"disabled";
   if (reply.status!==status || reply.enabled!==(op.action==="enable")) return refuse();
   return {status,project:Project} as const;
  }
  const first=await send(program,{...base,Action:"paths"},signal);
  const {enabled,pair}=first;
  if ((first.status!=="paths" && first.status!=="limited") || typeof enabled!=="boolean"
      || (pair!=="" && (!enabled || !id(pair)))) return refuse();
  if (!pair || first.status==="limited") {
   if (op.action!=="review") return {status:"conflict"} as const;
   return {status:"review",project:Project,enabled,pair,revision:"",changes:[],blocked:0,limited:first.status==="limited"} as const;
  }
  if (!id(first.epoch)) return refuse();
  const paths=first.paths??[];
  if (!Array.isArray(paths) || paths.length>128 || new Set(paths).size!==paths.length) return refuse();
  const access=checkpointAccess(Vault,Project,ID,paths);
  const packet={...base,Pair:pair,Epoch:first.epoch,Access:access,Action:op.action};
  if (op.action==="review") {
   const reply=await send(program,packet,signal);
   const {revision,changes,blocked}=reply;
   if (reply.status!=="review" || reply.enabled!==true || reply.pair!==pair || !id(revision)
       || !Array.isArray(changes) || typeof blocked!=="number" || !Number.isInteger(blocked)
       || blocked<0 || changes.length+blocked>128) return refuse();
   const allowed=new Set(access.Allowed);
   const seen=new Set<string>();
   const rows=changes.map(row=>{
    if (!object(row) || !id(row.id) || seen.has(row.id) || typeof row.path!=="string"
        || !paths.includes(row.path) || !allowed.has(row.path) || typeof row.diff!=="string"
        || (row.kind!=="add" && row.kind!=="modify" && row.kind!=="delete")
        || ![row.currentMode,row.previousMode].every(n=>typeof n==="number"&&Number.isInteger(n)&&n>=0&&n<=0o777)) return refuse();
    const parents=row.createParents??[];
    if (!Array.isArray(parents) || !parents.every(p=>typeof p==="string"&&allowed.has(p))) return refuse();
    seen.add(row.id);
    return {id:row.id,path:row.path,diff:row.diff,kind:row.kind,currentMode:row.currentMode,previousMode:row.previousMode,createParents:parents};
   });
   return {status:"review",project:Project,enabled,pair,revision,changes:rows,blocked} as const;
  }
  writing=true;
  const reply=await send(program,{...packet,Revision:op.revision,Files:op.files,Confirm:op.confirm},signal);
  if (reply.status==="refused") return {status:"refused"} as const;
  if (reply.status!=="restored" || !id(reply.pair) || reply.pair===pair
      || JSON.stringify(reply.restored)!==JSON.stringify(op.files)) return refuse();
  return {status:"restored",project:Project,restored:op.files} as const;
 } catch (error) {
  // A lost write acknowledgement may follow an exchange. Never retry.
  const status=error instanceof SessionFailure?errors[error.kind]:"refused";
  return {status:writing && status==="refused"?"recovery":status} as const;
 }
}

export async function runCheckpointCLI(program:string,source:Source,op:CheckpointAction,output:Writable,signal?:AbortSignal):Promise<number>{
 const answer=await checkpointCommand(program,source,op,signal);
 output.write(JSON.stringify(answer)+"\n");
 switch(answer.status){
  case "capacity":return 79;
  case "busy":return 80;
  case "recovery":return 81;
  case "conflict":return 82;
  case "refused":return 78;
  default:return 0;
 }
}
