/** Owned RPC pipes. Only the trusted native adapter may feed events; there is no
 * worker socket, poll route, arbitrary binding selector or completion request. */
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import type { ChildProcess } from "node:child_process";
export interface TaskPipe { input(data:Buffer):Promise<void>; eof():Promise<void>; stop():Promise<void> }
export class TaskTransport extends EventEmitter {
 readonly stdout=new PassThrough();readonly stderr=new PassThrough();readonly stdin:Writable;
 readonly #pipe:TaskPipe;#ended=false;#serial:Promise<unknown>=Promise.resolve();#stop?:Promise<void>;
 nativeOK=false;receivedNative=false;nativeCode:string|undefined;
 constructor(pipe:TaskPipe){
  super();this.#pipe=pipe;
  this.stdin=new Writable({highWaterMark:16384,write:(data:Buffer,_encoding,done)=>{
   if(data.length>64<<10){done(new Error("SEPIA_TASK_REFUSED"));this.fail();return;}
   this.#serial=this.#serial.then(async()=>{for(let at=0;at<data.length;at+=16384)await pipe.input(data.subarray(at,at+16384));});
   void this.#serial.then(()=>done(),error=>{done(error);this.fail();});
  },final:done=>{this.#serial=this.#serial.then(()=>pipe.eof());void this.#serial.then(()=>done(),error=>{done(error);this.fail();});}});
  this.stdin.on("error",()=>this.fail());
 }
 child():ChildProcess{return this as unknown as ChildProcess;}
 #finish(ok:boolean){if(this.#ended)return;this.#ended=true;this.nativeOK=ok;this.stdout.end();this.stderr.end();this.emit("close",ok?0:1,null);}
 fail(){if(this.#ended)return;this.kill();this.#finish(false);}
 kill(_signal?:NodeJS.Signals):boolean{this.#stop??=this.#pipe.stop().then(()=>{},()=>{});return true;}
 /** Called with an authenticated fd7 frame, never with parsed worker stdout. */
 receive(event:{kind:string;ok:boolean;data?:string;code?:string}){
  if(this.#ended)return;
  if(event.kind==="settled"){this.receivedNative=true;this.nativeCode=event.code;this.#finish(event.ok&&event.code===undefined);return;}
  if(!["stdout","stderr"].includes(event.kind)||typeof event.data!=="string"){this.fail();return;}
  const data=Buffer.from(event.data,"base64"),stream=event.kind==="stdout"?this.stdout:this.stderr;
  if(data.length>16384||data.toString("base64")!==event.data||stream.readableLength+stream.writableLength+data.length>256<<10){this.fail();return;}stream.write(data);
 }
}
