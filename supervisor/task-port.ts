/** One operator command's owned bridge for budget/permission questions. Native
 * stdin and result selection are deliberately absent from this protocol. */
import { randomUUID } from "node:crypto";
import type { RpcExtensionUIRequest, RpcExtensionUIResponse } from "@earendil-works/pi-coding-agent";
const refused=():never=>{throw new Error("SEPIA_TASK_REFUSED");};
export class TaskPort {
 readonly #current:()=>boolean;readonly #stop:()=>void;readonly #ended:()=>void;
 #questions:Array<{ticket:string;question:RpcExtensionUIRequest;resolve:(v:RpcExtensionUIResponse|undefined)=>void;timer:ReturnType<typeof setTimeout>}>=[];
 #wake?:()=>void;#result:unknown;#finished=false;#closed=false;#sequence=0;#asking=false;
 constructor(current:()=>boolean,stop:()=>void,ended:()=>void=()=>{}){this.#current=current;this.#stop=stop;this.#ended=ended;}
 get closed(){return this.#closed;}
 ask(question:RpcExtensionUIRequest):Promise<RpcExtensionUIResponse|undefined>{
  if(!["select","confirm","input","editor"].includes(question.method))return Promise.resolve(undefined);
  if(this.#closed||!this.#current()||this.#questions.length>=8||Buffer.byteLength(JSON.stringify(question))>64<<10){this.close();return Promise.resolve({type:"extension_ui_response",id:question.id,cancelled:true});}
  return new Promise(resolve=>{
   const ticket=randomUUID(),timer=setTimeout(()=>this.close(),300_000);timer.unref();
   this.#questions.push({ticket,question:structuredClone(question),resolve,timer});this.#wake?.();
  });
 }
 settle(result:unknown){if(this.#closed)return;this.#result=structuredClone(result);this.#finished=true;this.#ended();this.#wake?.();}

 async request(value:unknown):Promise<unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value)||this.#closed||!this.#current())return refused();
  const v=value as Record<string,unknown>;
  if(!Number.isSafeInteger(v.sequence)||v.sequence!==this.#sequence+1)return refused();this.#sequence++;
  if(v.op==="next"){
   if(Object.keys(v).sort().join(",")!=="op,sequence"||this.#asking)return refused();this.#asking=true;
   try{
    if(!this.#questions.length&&!this.#finished){await new Promise<void>(yes=>{const timer=setTimeout(()=>{this.#wake=undefined;yes();},20_000);this.#wake=()=>{clearTimeout(timer);this.#wake=undefined;yes();};});}
    if(this.#closed||!this.#current())return refused();const pending=this.#questions[0];
    return this.#finished?{kind:"result",result:this.#result}:pending?{kind:"question",ticket:pending.ticket,question:pending.question}:{kind:"waiting"};
   }finally{this.#asking=false;}
  }
  if(v.op!=="answer"||Object.keys(v).sort().join(",")!=="op,response,sequence,ticket")return refused();
  const pending=this.#questions[0],response=v.response as RpcExtensionUIResponse;
  if(!pending||v.ticket!==pending.ticket||!response||response.type!=="extension_ui_response"||response.id!==pending.question.id||Buffer.byteLength(JSON.stringify(response))>64<<10)return refused();
  const keys=Object.keys(response).sort().join(",");
  if(!(keys==="cancelled,id,type"&&"cancelled" in response&&response.cancelled===true)
   && !(keys==="id,type,value"&&"value" in response&&typeof response.value==="string"&&["input","editor","select"].includes(pending.question.method))
   && !(keys==="confirmed,id,type"&&"confirmed" in response&&typeof response.confirmed==="boolean"&&pending.question.method==="confirm"))return refused();
  if(pending.question.method==="select"&&"value" in response&&!pending.question.options.includes(response.value!))return refused();
  this.#questions.shift();clearTimeout(pending.timer);pending.resolve(response);return {ok:true};
 }
 close(){if(this.#closed)return;this.#closed=true;this.#ended();this.#stop();for(const q of this.#questions.splice(0)){clearTimeout(q.timer);q.resolve({type:"extension_ui_response",id:q.question.id,cancelled:true});}this.#wake?.();}
}
