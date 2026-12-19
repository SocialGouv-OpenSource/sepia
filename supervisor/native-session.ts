/** Trusted host transport. Control bytes and owner lifetime use separate private
 * descriptors; no request, prompt, key or environment is serialized into argv. */
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { Writable, Readable } from "node:stream";
import { isAbsolute } from "node:path";

export function spawnNativeSession(program: string, control: Buffer): ChildProcessWithoutNullStreams {
 if (!isAbsolute(program) || !Buffer.isBuffer(control) || control.length > 2 << 20) throw new Error("SEPIA_CONTROLLER_REFUSED");
 const child = spawn(program, [], { cwd: "/", env: {}, shell: false, stdio: ["pipe", "pipe", "pipe", "pipe", "pipe", "pipe"] });
 const report=child.stdio.at(5) as Readable;
 const state={body:Buffer.alloc(0),invalid:false,ended:false};diagnostics.set(child,state);
 report.on("data",(chunk:Buffer)=>{if(state.invalid)return;if(state.body.length+chunk.length>64){state.invalid=true;state.body=Buffer.alloc(0);}else state.body=Buffer.concat([state.body,chunk]);});
 report.on("end",()=>{state.ended=true;});report.on("error",()=>{state.invalid=true;});
 // The first three slots are fixed pipes; Node's fixed-slot overload loses that type.
 const owned = child as ChildProcessWithoutNullStreams;
 owned.stdin.on("error",()=>{});
 const packet = child.stdio[3] as Writable;
 const life = child.stdio[4] as Writable;
 packet.on("error", () => { child.kill("SIGTERM"); }); life.on("error", () => {});
 child.once("close", () => { packet.destroy(); life.destroy(); report.destroy(); });
 packet.end(control);
 return owned;
}

const diagnostics=new WeakMap<ChildProcess,{body:Buffer;invalid:boolean;ended:boolean}>();
const failures={CHANGED:{exit:82,status:409,code:"sandbox.changed"},CAPACITY:{exit:79,status:507,code:"sandbox.capacity"},BUSY:{exit:80,status:409,code:"sandbox.busy"},RECOVERY:{exit:81,status:409,code:"sandbox.recovery"}} as const;
export class SessionFailure extends Error {
 readonly kind:keyof typeof failures|"REFUSED";
 // A kind is an admission status of the closed set. `message` alone names a refusal of the
 // controller's that has no status of its own: a transcript the slot does not hold.
 constructor(kind:keyof typeof failures|"REFUSED",message?:string){super(message??("SEPIA_CONTROLLER_"+kind));this.kind=kind;}
}
export function sessionDiagnostic(error:unknown){return error instanceof SessionFailure && error.kind!=="REFUSED"?failures[error.kind]:undefined;}
/** Only the controller's private descriptor can classify admission. Worker stderr
 * and exit codes alone never supply a trusted failure kind. */
export function nativeFailure(child:ChildProcess,exit:unknown):SessionFailure{
 const report=diagnostics.get(child);
 if(exit===78&&report?.ended&&!report.invalid){
  for(const kind of ["CAPACITY","BUSY","RECOVERY","CHANGED"] as const)if(report.body.equals(Buffer.from("SEPIA_CONTROLLER_"+kind+"\n")))return new SessionFailure(kind);
  if(Buffer.from("SEPIA_CONTROLLER_ABSENT\n").equals(report.body))return new SessionFailure("REFUSED","SEPIA_CONTROLLER_ABSENT");
 }
 return new SessionFailure("REFUSED");
}
