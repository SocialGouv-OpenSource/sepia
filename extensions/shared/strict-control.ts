/** Worker-side transport only: no authority, credentials or consent decisions. */
import { createConnection } from "node:net";
import { readRegularBytes } from "./regular-file.ts";
import type { GrantLease } from "./agent-grants.ts";
export const STRICT_LEASE="SEPIA_STRICT_LEASE";
const bridge=Symbol.for("sepia.strictBroker");
type Bridge={refresh:(models:unknown[])=>void};
export function strictBridge(value?:Bridge):Bridge|undefined {const g=globalThis as any;if(value)g[bridge]=value;return g[bridge];}
export function strictTask():boolean{return "bytes" in readRegularBytes("/agent/sepia/task.json",16384,{follow:false});}
export function strictWorker():boolean{return "bytes" in readRegularBytes('/agent/sepia/broker.json',256<<10,{follow:false});}
const bootstrap=Symbol.for("sepia.strictLeaseBootstrap");
export function strictParent():string|null {
 const g=globalThis as {[key:symbol]:{id:string|null}|undefined};
 if(!g[bootstrap]){const id=process.env[STRICT_LEASE]??null;delete process.env[STRICT_LEASE];g[bootstrap]=Object.freeze({id});}
 return g[bootstrap]!.id;
}
export async function strictCall(action:string,data:Record<string,unknown>={},path='/run/model.sock',options:{signal?:AbortSignal;requestBytes?:number}={}):Promise<any>{
 const request=JSON.stringify({version:1,model:'sepia/control',maxTokens:1,messages:[{...data,action,parent:strictParent()}]})+'\n';
 if(options.signal?.aborted||!Number.isSafeInteger(options.requestBytes??16384)||(options.requestBytes??16384)<1||(options.requestBytes??16384)>2<<20||Buffer.byteLength(request)>(options.requestBytes??16384))throw new Error('SEPIA_STRICT_CONTROL_REFUSED');
 return new Promise((resolve,reject)=>{
  const socket=createConnection({path});let pending=Buffer.alloc(0),received=0,result:unknown,seen=false,done=false;
  const end=(error?:Error)=>{if(done)return;done=true;clearTimeout(timer);options.signal?.removeEventListener('abort',abort);socket.destroy();error?reject(error):resolve(result);};
  const abort=()=>end(new Error('SEPIA_STRICT_CONTROL_REFUSED'));options.signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>end(new Error('SEPIA_STRICT_CONTROL_REFUSED')),110000);
  socket.once('connect',()=>socket.write(request));socket.on('error',()=>end(new Error('SEPIA_STRICT_CONTROL_REFUSED')));socket.once('close',()=>{if(!done)end(new Error('SEPIA_STRICT_CONTROL_REFUSED'));});
  socket.on('data',(chunk:Buffer)=>{try{
   received+=chunk.length;if(received>512<<10)throw new Error();pending=Buffer.concat([pending,chunk]);let at;
   while((at=pending.indexOf(10))>=0){const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(pending.subarray(0,at)));pending=pending.subarray(at+1);
    if(value.type==='event'&&!seen){result=value.event;seen=true;}
    else if(value.type==='end'&&seen&&!pending.length){end();return;}else throw new Error();
   }
  }catch{end(new Error('SEPIA_STRICT_CONTROL_REFUSED'));}});
 });
}
export async function strictBootstrap(){const state=await strictCall('bootstrap');strictBridge()?.refresh(state.models);return state;}
export async function strictPrepare(request:Record<string,unknown>){const answer=await strictCall('prepare',{request});strictBridge()?.refresh(answer.catalog);return answer as {model:string;thinking?:string;profile:any;lease:GrantLease};}
