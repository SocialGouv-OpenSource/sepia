import { checkpointCommand, type CheckpointAction } from "./checkpoints.ts";
import type { TaskService } from "./task-service.ts";
import type { LiveModels, Consent } from "./live-models.ts";
import { GuiError } from "../gui/protocol.ts";
/** Explicit host authority for provisioned projects. Neither environment values
 * nor HTTP fields construct this catalog or choose a native executable. */
import { once } from "node:events";
import { isAbsolute, join, normalize } from "node:path";
import type { Launch } from "../gui/child.ts";
import { SessionPaths } from "../gui/session-paths.ts";
import type { GrantView } from "../extensions/shared/agent-grants.ts";
import type { Selection } from "../extensions/shared/session-profile.ts";
import type { ModelLease } from "./model-channel.ts";
import { spawnNativeSession, nativeFailure, sessionDiagnostic } from "./native-session.ts";

export type NativeRequest = {
 Version: 1; Vault: string; ID: string; Project: string; Cgroup: string;
 Policy: { Slots: number; Bytes: number; Entries: number; Transcript: {Bytes:number;FileBytes:number;Files:number}; Workspace:{Bytes:number;Entries:number;Depth:number} };
 Runtime: {Path:string;SHA256:string;Size:number}; Init:{Path:string;SHA256:string;Size:number}; RuntimeLimits:{Entries:number;Bytes:number;Depth:number};
 Selection: string[]; Settings: string; Models:string; Profiles?:string; LimitMS:number;
};
export type SessionContext = { session:string; selection?:Selection };
export type SessionAuthority = { request: NativeRequest; prepare?: (context:SessionContext)=>Promise<void>; live?: (file:string)=>LiveModels; tasks?: (file:string)=>TaskService; grants?: (file:string,change?:{id:string;active:boolean;revision:number})=>Promise<GrantView>; broker: (context: SessionContext) => { directory:string; catalog?:string; models:ModelLease; configuration?:{settings:string;broker:string;profiles?:string} } };
const refused = ():never => { throw new Error("SEPIA_CONTROLLER_REFUSED"); };
const pathOK = (name:string):boolean => typeof name==="string" && isAbsolute(name) && normalize(name)===name && name!=="/" && !/[\x00-\x1f\x7f]/.test(name);
const prepared = new WeakSet<SessionController>();

export class SessionController {
 readonly #program:string;
 readonly #projects:ReadonlyMap<string,{request:NativeRequest;paths:SessionPaths;broker:SessionAuthority["broker"];prepare?:SessionAuthority["prepare"];grants?:SessionAuthority["grants"];live?:SessionAuthority["live"];tasks?:SessionAuthority["tasks"]}>;
 private constructor(program:string,projects:Map<string,{request:NativeRequest;paths:SessionPaths;broker:SessionAuthority["broker"];prepare?:SessionAuthority["prepare"];grants?:SessionAuthority["grants"];live?:SessionAuthority["live"];tasks?:SessionAuthority["tasks"]}>){this.#program=program;this.#projects=projects;prepared.add(this);Object.freeze(this);}
 static async prepare(program:string,authorities:readonly SessionAuthority[]):Promise<SessionController>{
  if(!pathOK(program)||!Array.isArray(authorities)||authorities.length<1||authorities.length>64)return refused();
  const projects=new Map<string,{request:NativeRequest;paths:SessionPaths;broker:SessionAuthority["broker"];prepare?:SessionAuthority["prepare"];grants?:SessionAuthority["grants"];live?:SessionAuthority["live"];tasks?:SessionAuthority["tasks"]}>();
  const slots=new Set<string>();
  // Copy every authority before the first await. Subsequent caller mutation must
  // not change a prepared project's namespace, policy, selected files or models.
  const inputs=authorities.map(a=>({request:JSON.parse(JSON.stringify(a.request)) as NativeRequest,broker:a.broker,prepare:a.prepare,grants:a.grants,live:a.live,tasks:a.tasks}));
  for(const a of inputs){const r=a.request;
   if(r.Version!==1||!pathOK(r.Project)||!pathOK(r.Vault)||!/^[-_A-Za-z0-9]{16,64}$/.test(r.ID)||typeof a.broker!=="function"||projects.has(r.Project)||slots.has(r.Vault+"/"+r.ID))return refused();
   const paths=new SessionPaths(join(r.Vault,"slots",r.ID,"data"),r.Project);
   slots.add(r.Vault+"/"+r.ID);projects.set(r.Project,{...a,paths});
  }
  for(const {request:r,paths} of projects.values()){
   const child=spawnNativeSession(program,Buffer.from(JSON.stringify({...r,Operation:"provision"})));
   child.stdin.end();const output:Buffer[]=[];let bytes=0;child.stderr.resume();
   child.stdout.on("data",chunk=>{bytes+=chunk.length;if(bytes>16384){child.kill("SIGKILL");return;}output.push(Buffer.from(chunk));});
   const timer=setTimeout(()=>child.kill("SIGKILL"),10_000);
   let code:unknown;try{[code]=await once(child,"close");}finally{clearTimeout(timer);}
   if(bytes>16384)return refused();
   if(code!==0)throw nativeFailure(child,code);
   let binding:any;try{binding=JSON.parse(Buffer.concat(output).toString("utf8"));}catch{return refused();}
   if(!binding||Object.keys(binding).sort().join(",")!=="id,project,sessions,version"||binding.version!==1||binding.id!==r.ID||binding.project!==r.Project||binding.sessions!==paths.sessions)return refused();
  }
  return new SessionController(program,projects);
 }
 projects():readonly string[]{return [...this.#projects.keys()];}
 paths(project:string):SessionPaths{return this.#projects.get(project)?.paths??refused();}
 has(project:string):boolean{return this.#projects.has(project);}
 owns():boolean{return prepared.has(this);}
 async grants(project:string,file:string,change?:{id:string;active:boolean;revision:number}):Promise<GrantView>{
  const owned=this.#projects.get(project);if(!owned?.grants)return refused();
  owned.paths.arguments(["--session-dir",owned.paths.sessions,"--session",file]);
  return owned.grants(file,change===undefined?undefined:{...change});
 }

 readonly #checkpointing=new Set<string>();
 async checkpoints(project:string,op:CheckpointAction,signal?:AbortSignal) {
  const owned=this.#projects.get(project);
  if(!owned)return refused();
  if(this.#checkpointing.has(project))return {status:"busy"} as const;
  this.#checkpointing.add(project);
  try{return await checkpointCommand(this.#program,owned.request,op,signal);}
  finally{this.#checkpointing.delete(project);}
 }

 tasks(project:string,file:string):TaskService {
  const owned=this.#projects.get(project);if(!owned?.tasks)return refused();
  owned.paths.arguments(["--session-dir",owned.paths.sessions,"--session",file]);return owned.tasks(file);
 }

 live(project:string,file:string):LiveModels {
  const owned=this.#projects.get(project);if(!owned?.live)return refused();
  owned.paths.arguments(["--session-dir",owned.paths.sessions,"--session",file]);return owned.live(file);
 }
 // `resume` says the run opens a transcript the caller named: the native side then requires it to
 // stand in the slot under the admission it holds. A launch of the GUI's, or a new session, is not one.
 async open(project:string,words:readonly string[],session:readonly string[],language:"en"|"fr"="en",selection?:Selection,resume:boolean=false):Promise<ReturnType<Launch>> {
  const owned=this.#projects.get(project);if(!owned)return refused();
  const capturedWords=[...words],capturedSession=[...session],capturedSelection=selection===undefined?undefined:structuredClone(selection);
  owned.paths.arguments(capturedSession);
  if(capturedWords.length!==3||capturedWords[0]!=="--mode"||!((capturedWords[1]==="rpc"&&capturedWords[2]==="--no-mcp")||(capturedWords[1]==="json"&&capturedWords[2]==="-p"))||language!=="en"&&language!=="fr")return refused();
  await owned.prepare?.({session:capturedSession[3]!,selection:capturedSelection});
  return this.#launch(project,capturedWords,capturedSession,language,capturedSelection,resume);
 }
 launch(project:string,words:readonly string[],session:readonly string[],language:"en"|"fr"="en",selection?:Selection):ReturnType<Launch>{
  if(this.#projects.get(project)?.prepare)return refused();
  return this.#launch(project,words,session,language,selection,false);
 }
 #launch(project:string,words:readonly string[],session:readonly string[],language:"en"|"fr",selection?:Selection,resume?:boolean):ReturnType<Launch>{
  const owned=this.#projects.get(project);if(!owned||!Array.isArray(words)||words.length>120||words.some(w=>typeof w!=="string"||w.includes("\0")))return refused();
  const mapped=owned.paths.arguments(session);
  if(language!=="en"&&language!=="fr")return refused();
  // No user flag can override the owner-selected transcript paths or disable the
  // writer. Prompt text is a separate final positional word in the CLI adapter.
  if(words.length!==3||words[0]!=="--mode"||!((words[1]==="rpc"&&words[2]==="--no-mcp")||(words[1]==="json"&&words[2]==="-p")))return refused();
  const authority=owned.broker({session:session[3]!,selection:selection===undefined?undefined:structuredClone(selection)});
  try{
   if(!pathOK(authority.directory)||authority.catalog!==undefined&&(typeof authority.catalog!=="string"||!/^[a-f0-9]{64}$/.test(authority.catalog)))return refused();
   const generated=authority.configuration;
   if(generated&&(typeof generated.settings!=="string"||typeof generated.broker!=="string"||generated.profiles!==undefined&&typeof generated.profiles!=="string"))return refused();
   const control=Buffer.from(JSON.stringify({...owned.request,...(generated?{Settings:generated.settings,Models:generated.broker,Profiles:generated.profiles??""}:{}),Operation:"run",Broker:authority.directory,Catalog:authority.catalog??"",Args:[...words,...mapped],Language:language,...(resume?{Resume:true}:{})}));
   if(control.length>2<<20)return refused();
   return {program:this.#program,args:[],control,models:authority.models,sessions:owned.paths};
  }catch(error){authority.models.revoke();throw error;}
 }
 gui(project:string,language:"en"|"fr"="en",selection?:Selection):Launch{return args=>{
  if(args.length!==7||args[0]!=="--mode"||args[1]!=="rpc"||args[2]!=="--no-mcp")return refused();
  try{return this.launch(project,args.slice(0,3),args.slice(3),language,selection);}
  catch(error){const detail=sessionDiagnostic(error);if(detail)throw new GuiError(detail.status,detail.code);throw error;}
 };}
}
