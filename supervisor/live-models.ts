import type {CacheAuthority} from '../extensions/lsp/semantic-cache.ts';
/** Session-local host control. Workers can request capabilities, never approve
 * them or nominate private authority. The GUI supplies the consent callback. */
import type { Selection } from "../extensions/shared/session-profile.ts";
import type { GrantLease, GrantTarget } from "../extensions/shared/agent-grants.ts";
import type { ModelAdapter, ModelOperation } from "./model-channel.ts";
import { ProductModels } from "./product-models.ts";
export const CONTROL_MODEL="sepia/control";
export type Consent=(target:Pick<GrantTarget,"provider"|"model"|"profile">,signal:AbortSignal)=>Promise<"session"|"project"|undefined>;
type Policy=Awaited<ReturnType<ProductModels["prepare"]>>;
type Delegate=Awaited<ReturnType<ProductModels["delegate"]>>;
const refused=():never=>{throw new Error("SEPIA_LIVE_MODEL_REFUSED");};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const publicLease=(lease:GrantLease):GrantLease=>({...lease,project:"/workspace",baseline:"0".repeat(64),target:{...lease.target,authority:"0".repeat(64)},grant:null});
export class LiveModels {
 #product:ProductModels; #policy:Policy; #candidate?:Policy; #revoked=false; #changing=false;
 #delegates=new Map<string,Delegate>(); #parents=new Map<string,string|null>(); #issued=0; #pending=0; #active=0;
 #abort=new AbortController(); #consent?:Consent; #consents=new Map<string,Promise<"session"|"project"|undefined>>();
 #languageWork=new Set<{parent:unknown;cancel:AbortController}>();
 #language?: (request:unknown,signal:AbortSignal,authority?:CacheAuthority)=>Promise<unknown>;
 constructor(product:ProductModels,policy:Policy,language?: (request:unknown,signal:AbortSignal,authority?:CacheAuthority)=>Promise<unknown>){this.#product=product;this.#policy=policy;this.#language=language;}
 get closed(){return this.#revoked;}
 get configuration(){return this.#policy.configuration;}
 consent(fn:Consent){if(this.#revoked)return refused();this.#consent=fn;}
 revoke(){if(this.#revoked)return;this.#revoked=true;this.#abort.abort();this.#policy.revoke();this.#candidate?.revoke();for(const d of this.#delegates.values())d.policy.revoke();this.#delegates.clear();}
 #valid(id:unknown):boolean{if(this.#revoked)return false;if(id===null)return this.#policy.valid();const d=typeof id==="string"?this.#delegates.get(id):undefined;return !!d&&d.valid()&&(this.#parents.get(id as string)===null||this.#valid(this.#parents.get(id as string)));}
 #bootstrap(id:unknown){
  if(!this.#valid(id))return refused();
  if(id===null){const p=this.#candidate??this.#policy;return {selection:p.selection,models:JSON.parse(p.configuration.broker).models,profiles:this.#product.publicProfiles(),identity:p.identity};}
  const d=this.#delegates.get(id as string)!;return {models:d.models,profiles:this.#product.publicProfiles(),identity:d.lease.session,lease:publicLease(d.lease)};
 }
 #release(id:string):void {
  // Reclaim the whole owned subtree, including already-invalid descendants.
  for(const [child,parent] of this.#parents)if(parent===id)this.#release(child);
  for(const work of this.#languageWork)if(work.parent===id)work.cancel.abort();
  this.#delegates.get(id)?.policy.revoke();this.#delegates.delete(id);this.#parents.delete(id);
 }
 async #control(input:unknown,signal:AbortSignal):Promise<unknown>{
  if(!object(input)||Object.keys(input).some(k=>!['action','parent','request','id'].includes(k))||!this.#valid(input.parent))return refused();
  if(input.action==='language'){
   if(!this.#language||this.#changing||this.#active>=4||signal.aborted)return refused();
   this.#active++;const cancel=new AbortController(),owner=this.#policy,work={parent:input.parent,cancel};this.#languageWork.add(work);
   const valid=()=>!this.#changing&&owner===this.#policy&&this.#valid(input.parent);
   const authority={key:JSON.stringify(input.parent===null?['root',owner.identity,owner.selection]:['delegate',owner.identity,input.parent]),valid};
   const timer=setInterval(()=>{if(!valid())cancel.abort();},100);timer.unref();
   try{const answer=await this.#language(input.request,AbortSignal.any([signal,cancel.signal]),authority);if(signal.aborted||cancel.signal.aborted||!valid())return refused();
    // Shared worker sockets are one OS authority. Do not expose cache-history
    // status through a logical parent selector that raw callers can supply.
    if(object(answer)){const visible={...answer};delete visible.cache;return visible;}return answer;}
   finally{clearInterval(timer);this.#languageWork.delete(work);this.#active--;}
  }
  if(input.action==='bootstrap')return this.#bootstrap(input.parent);
  if(input.action==='valid')return {valid:this.#valid(input.id)};
  if(input.action==='release'){
   if(typeof input.id!=='string')return refused();this.#release(input.id);return {};
  }
  if(input.action!=='prepare'||this.#changing||!object(input.request)||Object.keys(input.request).some(k=>!['model','profile','thinking'].includes(k))||Object.values(input.request).some(v=>typeof v!=='string'||v.length>512)||this.#pending>=8||this.#delegates.size+this.#pending>=4||this.#issued>=1024)return refused();
  this.#pending++;const generation=this.#policy;
  let delegate:Delegate|undefined;
  try{
   delegate=await this.#product.delegate(generation.record,input.parent===null?undefined:this.#delegates.get(input.parent as string)!.lease,input.request,async target=>{
    if(signal.aborted||!this.#consent)return undefined;
    const key=JSON.stringify(target);let pending=this.#consents.get(key);
    if(!pending){pending=this.#consent({provider:target.provider,model:target.model,profile:target.profile},signal).finally(()=>this.#consents.delete(key));this.#consents.set(key,pending);}
    return pending;
   });
   if(signal.aborted||this.#revoked||generation!==this.#policy||!this.#valid(input.parent)||!delegate.valid())return refused();
   this.#issued++;this.#delegates.set(delegate.lease.id,delegate);this.#parents.set(delegate.lease.id,input.parent as string|null);
   return {model:delegate.lease.target.model,thinking:delegate.thinking,profile:delegate.lease.target.profile,lease:publicLease(delegate.lease),catalog:delegate.models};
  }catch(error){delegate?.policy.revoke();throw error;}finally{this.#pending--;}
 }
 resolve=(name:string):ModelAdapter|undefined=>{
  if(this.#revoked)return undefined;
  if(name===CONTROL_MODEL)return (request,incoming)=>{
   const signal=AbortSignal.any([incoming,this.#abort.signal]);
   const result=request.messages.length===1?this.#control(request.messages[0],signal):Promise.reject(new Error("SEPIA_LIVE_MODEL_REFUSED"));
   const settled=result.then(()=>{});void settled.catch(()=>{});
   return {settled,events:(async function*(){yield await result;})()};
  };
  let adapter:ModelAdapter|undefined;let requested=name,handle:string|undefined;
  if(name.startsWith('lease:')){
   const at=name.indexOf(':',6),id=name.slice(6,at);requested=name.slice(at+1);
   handle=id;const d=this.#delegates.get(id);if(at<0||!d||!this.#valid(id)||requested!==d.lease.target.model&&requested!==d.classifier)return undefined;
   adapter=d.policy.models.get(requested);
  }else if(!this.#changing&&(name===this.#policy.primary||name===this.#policy.classifier))adapter=this.#policy.models.get(name);
  if(!adapter)return undefined;
  const selected=adapter;
  return (request,signal):ModelOperation=>{
   if(this.#revoked||this.#changing||handle&&!this.#valid(handle)||this.#active>=4)return refused();this.#active++;
   const cancel=new AbortController();const timer=handle?setInterval(()=>{if(!this.#valid(handle))cancel.abort();},100):undefined;timer?.unref();
   try{const operation=selected({...request,model:requested},AbortSignal.any([signal,cancel.signal]));const settled=operation.settled.finally(()=>{clearInterval(timer);this.#active--;});void settled.catch(()=>{});return {...operation,settled};}
   catch(error){clearInterval(timer);this.#active--;throw error;}
  };
 };
 /** Host-authenticated request only. No worker control action reaches this method.
  * Freeze admission, prepare, apply to idle worker, persist, then replace policy.
  * Any ambiguous failure closes the authority; reopening uses the durable record. */
 async change(selection:Selection,apply:(selection:Selection)=>Promise<void>):Promise<void>{
  if(this.#revoked||this.#changing||this.#active||this.#pending)return refused();
  this.#changing=true;const previous=this.#policy;
  try{
   const candidate=await this.#product.candidate(previous.record,selection);this.#candidate=candidate;
   if(this.#revoked)return refused();
   let timer:ReturnType<typeof setTimeout>;
   try{await Promise.race([apply(structuredClone(candidate.selection)),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("SEPIA_LIVE_MODEL_REFUSED")),15000);})]);}finally{clearTimeout(timer!);}
   if(this.#revoked)return refused();
   await this.#product.commit(previous.record,candidate.record);
   if(this.#revoked)return refused();
   // Implicit delegation belongs to the previous root choice. An explicit grant
   // survives only while its independently checked parent chain remains valid.
   for(const [id,d] of this.#delegates)if(d.lease.grant===null)this.#release(id);
   this.#policy=candidate;this.#candidate=undefined;previous.revoke();
  }catch(error){this.revoke();throw error;}finally{this.#changing=false;}
 }
}
