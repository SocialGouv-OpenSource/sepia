import { budgetInvocation, runBudgetCLI, type BudgetCLIAction } from "./budget-cli.ts";
import { budgetReport } from "./provider-monitor.ts";
import { withNoLeaseWait } from "../extensions/shared/regular-file.ts";
import { isProfileName } from "../extensions/shared/profiles.ts";
import { SessionCatalog } from "./session-catalog.ts";
import { checkpointInvocation, runCheckpointCLI, type CheckpointAction } from "./checkpoints.ts";
import { taskSelection } from "../extensions/shared/task-workspace-protocol.ts";
import { SessionPaths } from "../gui/session-paths.ts";
import { TaskService, reviewAction, reviewTaskFiles, type TaskReviewAction } from "./task-service.ts";
import { SessionModelStore } from "./session-model-store.ts";
import { TaskWorkspaceStore } from "./task-workspace-store.ts";
import { requireMemoryTTY, startMemoryCLI, startTaskCLI, type MemoryCLIAction } from "./task-cli.ts";
import {catalogService,nativeCatalog} from './catalog-service.ts';
import {SemanticCatalogStore} from './semantic-catalog.ts';
import {SemanticCache} from '../extensions/lsp/semantic-cache.ts';
import { languageService } from "./language-service.ts";
/** Fixed entry of the authenticated native bootstrap, never the legacy GUI or pi
 * launcher. The private deployment selects projects and one stored API credential;
 * neither an HTTP request nor a worker can choose a runtime, program or policy. */
import { SessionFailure, sessionDiagnostic, spawnNativeSession, nativeFailure } from "./native-session.ts";
import { tr } from "../extensions/shared/words.ts";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, mkdirSync, mkdtempSync, rmdirSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { join, dirname, isAbsolute, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { LiveModels } from "./live-models.ts";
import { ProductModels } from "./product-models.ts";
import { SessionController, type NativeRequest, type SessionAuthority } from "./session-controller.ts";
import { startControllerCLI } from "./cli-start.ts";
import { HeadlessTrailer, hostExit } from "./headless-result.ts";
import type { Writable } from "node:stream";
import { workerConfiguration } from "./worker-config.ts";
import { modelLease } from "./model-channel.ts";
import { startGui } from "../gui/server.ts";

const refused=():never=>{throw new Error("SEPIA_BOOTSTRAP_REFUSED");};
const absolute=(p:unknown):p is string=>typeof p==="string"&&isAbsolute(p)&&normalize(p)===p&&p!=="/"&&!/[\x00-\x1f\x7f]/.test(p)&&p!=="/mnt"&&!p.startsWith("/mnt/");
const exact=(v:any,keys:string[])=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===keys.sort().join(",");
// Reuse the transcript basename grammar used by GUI-created sessions. This is
// spelling validation only; the prepared controller still owns the actual paths.
const sessionNames=new SessionPaths("/session","/project");
export function invocation(args:unknown):MemoryCLIAction|BudgetCLIAction|{mode:"cli";prompt:string;session?:string;profile?:string}|{mode:"gui";port:number}|{mode:"manage";action:string;id:string;revision:string}|{mode:"checkpoints";request:CheckpointAction}|{mode:"task-review";session:string;request:TaskReviewAction}|{mode:"tasks";session:string;action:"list"|"launch"|"inspect"|"release"|"delete-archive";id?:string;revision?:string}{
 if(!Array.isArray(args)||args.some(x=>typeof x!=="string"||x.includes("\0")))return refused();

 if(args[0]==="self"&&args[1]==="memory"){
  const session=args[3];
  if(args.length!==4||args[2]!=="--session"||typeof session!=="string"||!sessionNames.holds("/session/"+session))return refused();
  return {mode:"memory",session};
 }
 if(args[0]==="self"&&args[1]==="budget"){
  try{return budgetInvocation(args);}catch{return refused();}
 }
 if(args[0]==="self"&&args[1]==="checkpoints"){
  try{return {mode:"checkpoints",request:checkpointInvocation(args)};}catch{return refused();}
 }
 if(args[0]==="self"&&args[1]==="tasks"&&args[2]==="--session"&&typeof args[3]==="string"&&sessionNames.holds("/session/"+args[3])){
  const session=args[3],action=args[4];
  if(action==="review"||action==="apply"||action==="undo"){
   // Keep the public bootstrap's eight-word ceiling, including confirmation.
   const id=args[5];
   try{
    const flag=action==="review"?args[6]:args[7];
    if(flag&&flag.length<=1024){
     const choice=/^--(confirm-)?((?:undo-)?(?:merged-)?blocks)=([a-f0-9]{64}):([0-9,]+)$/.exec(flag);
     if(choice){
      const [,confirmation,view,file,list]=choice;
      const words=list!.split(",");
      if(words.some(n=>!/^(?:0|[1-9]\d{0,4})$/.test(n)))return refused();
      const selection={action,id,view,file,blocks:words.map(Number)};
      if(action==="review"){
       if(confirmation||args.length!==7&&(args.length!==8||args[7].slice(0,9)!=="--cursor="))return refused();
       return {mode:"task-review",session,request:reviewAction(args.length===7?selection:{...selection,cursor:args[7].slice(9)})};
      }
      if(!confirmation||args.length!==8)return refused();
      return {mode:"task-review",session,request:reviewAction({...selection,revision:args[6],confirm:true})};
     }
    }
    if(action==="review"){
     if(args.length===6)return {mode:"task-review",session,request:reviewAction({action,id})};
     const file=args[6]?.match(/^--(file|merge|project)=([a-f0-9]{64})$/);
     if(!file||args.length!==7&&(args.length!==8||!args[7].startsWith("--cursor=")))return refused();
     const page={action,id,view:file[1],file:file[2]};
     return {mode:"task-review",session,request:reviewAction(args.length===7?page:{...page,cursor:args[7].slice("--cursor=".length)})};
    }
    if(args.length!==8||!args[7].startsWith("--confirm="))return refused();
    const request=reviewAction({action,id,revision:args[6],files:args[7].slice("--confirm=".length).split(","),confirm:true});
    return {mode:"task-review",session,request};
   }catch{return refused();}
  }
  if(action==="list"&&args.length===5)return {mode:"tasks",session,action};
  if(action==="launch"&&args.length===6&&taskSelection(args[5]))return {mode:"tasks",session,action,id:args[5]};
  if(action==="inspect"&&args.length===6&&/^task-[a-f0-9]{59}$/.test(args[5]))return {mode:"tasks",session,action,id:args[5]};
  if(["release","delete-archive"].includes(action)&&args.length===8&&/^task-[a-f0-9]{59}$/.test(args[5])&&/^[a-f0-9]{64}$/.test(args[6])&&args[7]==="--confirm")return {mode:"tasks",session,action,id:args[5],revision:args[6]};
  return refused();
 }
 if(args[0]==="self"&&args[1]==="sessions"){
  const action=args[2];if(["release","restore","delete-archive"].includes(action)&&args[3]?.startsWith("task-"))return refused();
  if(action==="list"&&args.length===3)return {mode:"manage",action,id:"",revision:""};
  if(action==="inspect"&&args.length===4)return {mode:"manage",action,id:args[3],revision:""};
  if(["release","restore"].includes(action)&&args.length===5||action==="delete-archive"&&args.length===6&&args[5]==="--confirm-delete")return {mode:"manage",action,id:args[3],revision:args[4]};
  return refused();
 }
 if(args.length===2&&args[0]==="self"&&args[1]==="gui")return {mode:"gui",port:0};
 if(args.length===4&&args[0]==="self"&&args[1]==="gui"&&args[2]==="--port"&&/^(0|[1-9][0-9]{0,4})$/.test(args[3])&&Number(args[3])<=65535)return {mode:"gui",port:Number(args[3])};
 if(args.length===5&&args[0]==="--mode"&&args[1]==="json"&&args[2]==="-p"&&args[3]==="--"&&Buffer.byteLength(args[4])<=1<<20)return {mode:"cli",prompt:args[4]};
 if(args.length===7&&args[0]==="--mode"&&args[1]==="json"&&args[2]==="-p"&&args[3]==="--profile"&&isProfileName(args[4])&&args[5]==="--"&&Buffer.byteLength(args[6])<=1<<20)return {mode:"cli",profile:args[4],prompt:args[6]};
 if(args.length===7&&args[0]==="--mode"&&args[1]==="json"&&args[2]==="-p"&&args[3]==="--session"&&sessionNames.holds("/session/"+args[4])&&args[5]==="--"&&Buffer.byteLength(args[6])<=1<<20)return {mode:"cli",session:args[4],prompt:args[6]};
 return refused();
}
/** Why the authenticated host refuses a private deployment file. The set is closed; the code
 * follows SEPIA_BOOTSTRAP_REFUSED on the error output and never carries a path or a value. */
export const DEPLOYMENT_CODES=["CONFIG_SHAPE","CONFIG_VERSION","CONFIG_CGROUP","CONFIG_PROJECTS","CONFIG_PROVIDER","CONFIG_PROJECT","CONFIG_PROJECT_DUPLICATE","CONFIG_SELECTION","CONFIG_PROJECT_NOT_LISTED"] as const;
export type DeploymentCode=typeof DEPLOYMENT_CODES[number];
export class DeploymentRefusal extends Error{
 readonly code:DeploymentCode;
 constructor(code:DeploymentCode){super("SEPIA_BOOTSTRAP_REFUSED: "+code);this.code=code;}
}
const deny=(code:DeploymentCode):never=>{throw new DeploymentRefusal(code);};
export function deployment(value:unknown,project:string,mode?:ReturnType<typeof invocation>["mode"]){
 const c=value as any;
 if(!exact(c,["version","cgroup","projects","provider"]))return deny("CONFIG_SHAPE");
 if(c.version!==1)return deny("CONFIG_VERSION");
 if(!absolute(c.cgroup)||!c.cgroup.startsWith("/sys/fs/cgroup/"))return deny("CONFIG_CGROUP");
 if(!Array.isArray(c.projects)||c.projects.length>8)return deny("CONFIG_PROJECTS");
 if(!exact(c.provider,["model","credential"])||typeof c.provider.credential!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(c.provider.credential))return deny("CONFIG_PROVIDER");
 const seen=new Set<string>();
 for(const p of c.projects){
  if(!exact(p,["path","selection"])||!absolute(p.path))return deny("CONFIG_PROJECT");
  if(seen.has(p.path))return deny("CONFIG_PROJECT_DUPLICATE");
  if(!Array.isArray(p.selection)||p.selection.length>4096||p.selection.some((x:unknown)=>typeof x!=="string"||!x||isAbsolute(x)||normalize(x)!==x||x===".."||x.startsWith("../")||/[\x00-\x1f\x7f]/.test(x)))return deny("CONFIG_SELECTION");
  seen.add(p.path);
 }
 if(!seen.has(project))return deny("CONFIG_PROJECT_NOT_LISTED");
 const config=workerConfiguration([c.provider.model],c.provider.model?.provider+"/"+c.provider.model?.id);
 // Validate the whole deployment first. CLI workers need only their own
 // project. Provisioning others would also try to lock their active slots.
 if(mode==="memory"||mode==="cli"||mode==="tasks")return {c:{...c,projects:c.projects.filter((p:{path:string})=>p.path===project)},config};
 return {c,config};
}
/** Starts what the packet asks; a print session resolves with its headless exit status. Once a
 * print invocation is recognised, every way it ends, a refusal or an interruption before the
 * worker included, leaves exactly one `sepia_result` record on output. */
export async function publicStart(packet:any,output:Writable=process.stdout):Promise<number|undefined>{
 if(!absolute(packet.Data)||!absolute(packet.Project)||(packet.Language!=="en"&&packet.Language!=="fr"))return refused();
 const action=invocation(packet.Args);
 if(action.mode==="memory")requireMemoryTTY(output);
 const trailer=action.mode==="cli"?new HeadlessTrailer(output):undefined;
 const abort=new AbortController();const stop=(signal:NodeJS.Signals)=>abort.abort(signal);process.once("SIGTERM",stop);process.once("SIGINT",stop);
 try{return await started(packet,action,abort.signal,output,trailer);}
 catch(error){trailer?.failed(error,abort.signal);throw error;}
 finally{process.off("SIGTERM",stop);process.off("SIGINT",stop);}
}
async function started(packet:any,action:ReturnType<typeof invocation>,signal:AbortSignal,output:Writable,trailer:HeadlessTrailer|undefined):Promise<number|undefined>{
 const {c,config}=deployment(packet.Configuration,packet.Project,action.mode);
 const policy={Slots:8,Bytes:2**31,Entries:131072,Transcript:{Bytes:128<<20,FileBytes:64<<20,Files:128},Workspace:{Bytes:16<<20,Entries:4096,Depth:32}};
 const vault=join(packet.Data,"sandbox-v1");
 if(action.mode==="budget"){
  // This route also works while a different controller owns the project slot.
  // Never start a worker, resolve credentials for use or contact a provider.
  const agent=join(packet.Data,"agent"),store=new SessionModelStore(agent);
  const owner=withNoLeaseWait(()=>store.get(packet.Project,action.session));
  if(!owner)return refused();
  return runBudgetCLI(action,change=>withNoLeaseWait(()=>{
   const record=store.get(packet.Project,action.session);
   if(!record||record.id!==owner.id)return refused();
   let quote=null;
   try{quote=new SessionCatalog(agent,c.provider.model,c.provider.credential).forecast(record.model);}
   catch{/* Keep the ledger accessible even after model removal. */}
   return budgetReport(agent,owner.id,quote,change);
  }),output,signal);
 }
 if(action.mode==="checkpoints"){
  // Strict sessions share one slot per configured project. Use the same
  // persisted identity as a launch and never start a model or worker here.
  const project=c.projects.find((p:{path:string})=>p.path===packet.Project);
  const ID=createHash("sha256").update(packet.Project).digest("hex");
  try{mkdirSync(vault,{mode:0o700});}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
  return runCheckpointCLI("/mnt/opt/sepia/libexec/session-controller",
    {Vault:vault,Policy:policy,Project:packet.Project,Selection:project.selection,ID},action.request,output,signal);
 }
 if(action.mode==="task-review"){
  // Resolve the original persisted identity without opening Pi, a broker or a provider.
  const agent=join(packet.Data,"agent");
  const record=new SessionModelStore(agent).get(packet.Project,action.session);
  if(!record)return refused();
  const project=c.projects.find((p:{path:string})=>p.path===packet.Project);
  const report=await reviewTaskFiles("/mnt/opt/sepia/libexec/session-controller",
   {Vault:vault,Policy:policy,Project:packet.Project,Selection:project.selection},
   new TaskWorkspaceStore(agent),record.id,action.request,signal);
  output.write(JSON.stringify(report)+"\n");
  return report.status==="partial"?3:0;
 }
 if(action.mode==="manage"){
  const child=spawnNativeSession("/mnt/opt/sepia/libexec/session-controller",Buffer.from(JSON.stringify({Version:1,Operation:"manage",Vault:vault,Policy:policy,Action:action.action,ID:action.id,Revision:action.revision})));
  child.stdin.end();child.stderr.resume();let size=0;const chunks:Buffer[]=[];
  child.stdout.on("data",b=>{size+=b.length;if(size>1<<20){child.kill("SIGTERM");return;}chunks.push(b);});
  const stop=()=>child.kill("SIGTERM");process.once("SIGTERM",stop);process.once("SIGINT",stop);const timer=setTimeout(stop,120000);
  try{const [code]=await once(child,"close");if(code!==0)throw nativeFailure(child,code);if(size>1<<20)return refused();process.stdout.write(Buffer.concat(chunks));}finally{clearTimeout(timer);process.off("SIGTERM",stop);process.off("SIGINT",stop);}
  return;
 }
 const sessions=new ProductModels({agent:join(packet.Data,"agent"),fallback:c.provider.model,credential:c.provider.credential,native:{program:"/mnt/opt/sepia/libexec/session-controller",cgroup:c.cgroup}});
 // Resolve an explicit name once on the host before acquiring any resources.
 // A missing profile must never send a prompt to the default provider.
 const name=action.mode==="cli"?action.profile:undefined;
 const profile=name===undefined?undefined:withNoLeaseWait(()=>sessions.publicProfiles().find(p=>p.name===name));
 if(name!==undefined&&!profile)throw new Error("SEPIA_CONTROLLER_PROFILE");
 try{mkdirSync(vault,{mode:0o700});}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
 const catalogStore=new SemanticCatalogStore(join(packet.Data,'agent','sepia','semantic-catalog-v1'));
 const semanticCache=new SemanticCache(join(packet.Data,'agent','sepia','semantic-index-v1'));
 const resources:Array<{close:()=>Promise<void>}> = [];
 const authorities:SessionAuthority[]=[];
 try{
 for(const project of c.projects){
  const request:NativeRequest={Version:1,Vault:vault,ID:createHash("sha256").update(project.path).digest("hex"),Project:project.path,Cgroup:c.cgroup,Policy:policy,Runtime:{Path:"/proc/1/fd/3",SHA256:Buffer.from(packet.Runtime.Digest).toString("hex"),Size:packet.Runtime.Size},RuntimeLimits:packet.Runtime.Limits,Init:{Path:"/mnt/opt/sepia/libexec/session-init",SHA256:packet.InitSHA256,Size:packet.InitSize},Selection:project.selection,Settings:config.settings,Models:config.broker,LimitMS:3_600_000};
  // One listener per project, with a fresh finite lease for each worker. Native
  // slot ownership still serializes cross-process starts of that project.
  const directory=mkdtempSync("/tmp/sepia-model-");let current:ReturnType<typeof modelLease>|undefined;
  let live:LiveModels|undefined,liveFile:string|undefined,tasks:TaskService|undefined;let retiring=false;let retired:Promise<void>=Promise.resolve();
  let opening=false; let ready:{file:string;policy:Awaited<ReturnType<ProductModels["prepare"]>>}|undefined;
  const server=createServer(socket=>current?current.attach(socket):socket.destroy());server.listen(join(directory,"model.sock"));await once(server,"listening");
  resources.push({close:async()=>{current?.revoke();ready?.policy.revoke();await retired;await new Promise<void>(yes=>server.close(()=>yes()));try{rmdirSync(directory);}catch{}}});
  authorities.push({request,
   prepare:async context=>{
    if(current||opening||ready||retiring)throw new SessionFailure("BUSY");
    opening=true;
    try{ready={file:context.session,policy:await sessions.prepare(project.path,context.session,context.selection)};}
    finally{opening=false;}
   },
   tasks:file=>{if(!tasks||liveFile!==file)return refused();return tasks;},
   grants:(file,change)=>sessions.grants(project.path,file,change),
   live:file=>{if(!live||liveFile!==file)return refused();return live;},
   broker:context=>{
    if(current)throw new SessionFailure("BUSY");
    const prepared=ready; ready=undefined;
    if(!prepared||prepared.file!==context.session){prepared?.policy.revoke();return refused();}
    const policy=prepared.policy,token=randomBytes(32).toString('hex'),namespace=createHash('sha256').update(JSON.stringify([project.path,packet.Runtime.Digest])).digest('hex');
    const language=catalogService({root:join(vault,'slots',request.ID,'control','workspace','current'),namespace,store:catalogStore,native:nativeCatalog(token)},languageService({program:"/mnt/opt/sepia/libexec/session-controller",cgroup:c.cgroup},{cache:semanticCache,namespace}));
    const session=new LiveModels(sessions,policy,language.run);
    const taskService=new TaskService(join(packet.Data,"agent"),session.identity,session,"/mnt/opt/sepia/libexec/session-controller",request,packet.Language,context.session);
    tasks=taskService;
    try{
     const models=modelLease({models:policy.models,resolveModel:session.resolve,maxConnections:10000,maxActive:16,requestBytes:4<<20,responseBytes:64<<20,frameBytes:4<<20,maxTokens:1_000_000,requestMs:120_000,leaseMs:3_600_000});
     const owned={attach:models.attach,revoke:()=>{retiring=true;retired=taskService.close().then(()=>{retiring=false;});void retired.catch(()=>{});tasks=undefined;language.close();session.revoke();models.revoke();if(current===owned){current=undefined;live=undefined;liveFile=undefined;}}};
     live=session;liveFile=context.session;
     current=owned;return {directory,catalog:token,models:owned,configuration:policy.configuration};
    }catch(error){language.close();session.revoke();throw error;}
   }});

 }
  const controller=await SessionController.prepare("/mnt/opt/sepia/libexec/session-controller",authorities);
  if(signal.aborted)return refused();
  if(action.mode==="memory")return await startMemoryCLI({controller,project:packet.Project,action,language:packet.Language,output,signal});
  if(action.mode==="tasks")return await startTaskCLI({controller,project:packet.Project,action,language:packet.Language,output,signal});
  if(action.mode==="cli")return (await startControllerCLI({controller,project:packet.Project,prompt:action.prompt,
   session:action.session?join(controller.paths(packet.Project).sessions,action.session):undefined,
   selection:profile?{profile,overrides:{}}:undefined,
   language:packet.Language,stdout:output,stderr:process.stderr,signal,trailer})).code;
  else{const gui=await startGui({controller,cwd:packet.Project,port:action.port,packageRoot:"/mnt/opt/sepia/pkg",env:{HOME:packet.Data,XDG_DATA_HOME:dirname(packet.Data),PI_CODING_AGENT_DIR:join(packet.Data,"agent"),SEPIA_LANGUAGE:packet.Language}});console.log(tr("console.address",{url:gui.url}));try{if(!signal.aborted)await new Promise<void>(yes=>signal.addEventListener("abort",()=>yes(),{once:true}));}finally{await gui.close();}}
 }finally{for(const r of resources)await r.close();}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const timer=setTimeout(()=>process.exit(78),5000);const chunks:Buffer[]=[];let size=0;
 try{for await(const chunk of createReadStream("",{fd:3,autoClose:true})){size+=(chunk as Buffer).length;if(size>2<<20)returnTooLarge();chunks.push(chunk as Buffer);}clearTimeout(timer);const code=await publicStart(JSON.parse(Buffer.concat(chunks).toString("utf8")));if(code)process.exitCode=hostExit(code);}
 catch(error){clearTimeout(timer);const detail=sessionDiagnostic(error);process.stderr.write(refusalText(error));process.exitCode=detail?.exit??78;}
}
function returnTooLarge():never{return refused();}
/** What the host says on its error output when it ends with a refusal: a controller's localized
 * code, a deployment's closed code, or the bare refusal; never an error's own text otherwise. */
export function refusalText(error:unknown):string{
 if(error instanceof Error && error.message==="SEPIA_CONTROLLER_PROFILE")return "SEPIA_CONTROLLER_PROFILE: "+tr("said.profiles.unavailable")+"\n";
 if(error instanceof Error && error.message==="SEPIA_MEMORY_TTY_REQUIRED")return "SEPIA_MEMORY_TTY_REQUIRED: "+tr("console.memoryTTY")+"\n";
 if(error instanceof Error && error.message==="SEPIA_CONTROLLER_ABSENT")return "SEPIA_CONTROLLER_ABSENT: "+tr("console.session.absent")+"\n";
 if(error instanceof Error && error.message==="SEPIA_BUDGET_STALE")return "SEPIA_BUDGET_STALE: "+tr("said.budget.stale")+" (self budget --session FILE show)\n";
 if(error instanceof Error && error.message==="SEPIA_BUDGET_UNCONFIRMED")return "SEPIA_BUDGET_UNCONFIRMED: "+tr("said.budget.unconfirmed")+" (self budget --session FILE show)\n";
 const detail=sessionDiagnostic(error);
 return detail?`${(error as Error).message}: ${tr("said."+detail.code)}\n`:error instanceof DeploymentRefusal?error.message+"\n":"SEPIA_BOOTSTRAP_REFUSED\n";
}
