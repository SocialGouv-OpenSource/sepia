/** Real CLI startup using the same prepared catalog as the GUI. Interactive
 * terminal policy remains a separate gate; this entry is bounded print/JSON.
 * The worker's JSON events reach stdout unchanged; one trailing `sepia_result`
 * record follows them (supervisor/headless-result.ts), and its exit is returned.
 * Every path out of this function, a throw included, leaves exactly that one record. */
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import type { Writable } from "node:stream";
import type { Selection } from "../extensions/shared/session-profile.ts";
import { modelsUntilExit } from "./owned-model-channel.ts";
import { spawnNativeSession, nativeFailure } from "./native-session.ts";
import type { SessionController } from "./session-controller.ts";
import { HeadlessObserver, HeadlessTrailer } from "./headless-result.ts";
export async function startControllerCLI(options:{controller:SessionController;project:string;prompt:string;session?:string;selection?:Selection;language?:"en"|"fr";stdout:Writable;stderr:Writable;signal?:AbortSignal;trailer?:HeadlessTrailer}):Promise<{code:number;session:string}>{
 const trailer=options.trailer??new HeadlessTrailer(options.stdout);
 const observer=new HeadlessObserver();let session:string|undefined;
 try{
 if(typeof options.prompt!=="string"||Buffer.byteLength(options.prompt)>1<<20||options.signal?.aborted)throw new Error("SEPIA_CONTROLLER_REFUSED");
 const paths=options.controller.paths(options.project);
 if(options.session!==undefined){
  if(options.selection!==undefined)throw new Error("SEPIA_CONTROLLER_REFUSED");
  // A session named is resumed, never made. pi opens a path that is not there as a new session,
  // so a name mistyped or of another project would start one and spend a call. The session the
  // caller names is a file of the project's session directory, which the mapping says before any
  // look, and it must stand there as a regular file before anything is bound or started. The
  // controller looks again under the admission it holds on the project
  // (carrier/product/control_linux_amd64.go), where a release of the slot racing this look ends.
  paths.arguments(["--session-dir",paths.sessions,"--session",options.session]);
  session=options.session;
  const standing=lstatSync(session,{throwIfNoEntry:false});
  if(standing===undefined||!standing.isFile())throw new Error("SEPIA_CONTROLLER_ABSENT");
 }
 session??=join(paths.sessions,randomUUID()+".jsonl");
 // A session the operator named is told so to the native side, which requires it under its admission.
 const invocation=await options.controller.open(options.project,["--mode","json","-p"],["--session-dir",paths.sessions,"--session",session],options.language,options.selection,options.session!==undefined);
 // The prompt is appended only after the fixed owner-generated path arguments.
 const packet=JSON.parse(invocation.control!.toString("utf8"));packet.Args.push("--",options.prompt);
 let child;try{child=spawnNativeSession(invocation.program,Buffer.from(JSON.stringify(packet)));}catch(error){invocation.models?.revoke();throw error;}
 const revoke=modelsUntilExit(invocation.models,child);
 const stop=()=>{revoke();child.kill("SIGTERM");};options.signal?.addEventListener("abort",stop,{once:true});if(options.signal?.aborted)stop();
 // Every chunk is forwarded as it came and observed beside it; the pipe keeps its backpressure.
 child.stdout.on("data",(chunk:Buffer)=>observer.write(chunk));
 child.stdin.end();child.stdout.pipe(options.stdout,{end:false});child.stderr.pipe(options.stderr,{end:false});
 try{
  const [code]=await once(child,"close");observer.end();
  // An interrupted run is interrupted however its worker then ended, a clean exit included.
  if(options.signal?.aborted)return {code:trailer.failed(undefined,options.signal,observer.observation(),session),session};
  if(code!==0)throw nativeFailure(child,code);
  return {code:trailer.end(observer.observation(),{kind:"exited"},session),session};
 }
 finally{options.signal?.removeEventListener("abort",stop);revoke();}
 }catch(error){observer.end();trailer.failed(error,options.signal,observer.observation(),session);throw error;}
}
