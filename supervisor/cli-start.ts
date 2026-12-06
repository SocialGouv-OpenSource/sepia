/** Real CLI startup using the same prepared catalog as the GUI. Interactive
 * terminal policy remains a separate gate; this entry is bounded print/JSON. */
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { modelsUntilExit } from "./owned-model-channel.ts";
import { spawnNativeSession, nativeFailure } from "./native-session.ts";
import type { SessionController } from "./session-controller.ts";
export async function startControllerCLI(options:{controller:SessionController;project:string;prompt:string;session?:string;language?:"en"|"fr";stdout:Writable;stderr:Writable;signal?:AbortSignal}):Promise<{code:number;session:string}>{
 if(typeof options.prompt!=="string"||Buffer.byteLength(options.prompt)>1<<20||options.signal?.aborted)throw new Error("SEPIA_CONTROLLER_REFUSED");
 const paths=options.controller.paths(options.project);
 const session=options.session??join(paths.sessions,randomUUID()+".jsonl");
 const invocation=await options.controller.open(options.project,["--mode","json","-p"],["--session-dir",paths.sessions,"--session",session],options.language);
 // The prompt is appended only after the fixed owner-generated path arguments.
 const packet=JSON.parse(invocation.control!.toString("utf8"));packet.Args.push("--",options.prompt);
 let child;try{child=spawnNativeSession(invocation.program,Buffer.from(JSON.stringify(packet)));}catch(error){invocation.models?.revoke();throw error;}
 const revoke=modelsUntilExit(invocation.models,child);
 const stop=()=>{revoke();child.kill("SIGTERM");};options.signal?.addEventListener("abort",stop,{once:true});if(options.signal?.aborted)stop();
 child.stdin.end();child.stdout.pipe(options.stdout,{end:false});child.stderr.pipe(options.stderr,{end:false});
 try{const [code]=await once(child,"close");if(code!==0)throw nativeFailure(child,code);return {code:0,session};}
 finally{options.signal?.removeEventListener("abort",stop);revoke();}
}
