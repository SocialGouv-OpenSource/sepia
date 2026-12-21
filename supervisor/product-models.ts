/** Trusted selection and permission binding for the public strict launcher. */
import { basename } from "node:path";
import { randomUUID } from "node:crypto";
import type { Api, Model } from "@earendil-works/pi-ai";
import { Profiles } from "../gui/profiles.ts";
import { GrantError, authorityFingerprint, listGrants, privateGrant, setGrantActive, type GrantLease, type GrantTarget, approveGrant, findGrant, leaseAllowed } from "../extensions/shared/agent-grants.ts";
import { namedClassifier, selectionOf, type Selection } from "../extensions/shared/session-profile.ts";
import { readProfiles, sameProfile } from "../extensions/shared/profiles.ts";
import { SessionCatalog } from "./session-catalog.ts";
import { SessionModelStore, type SessionModelRecord } from "./session-model-store.ts";
import { sessionModels, resolvedModelAuth, type SessionModelChoice } from "./session-models.ts";
import { budgetReport, type BudgetChange } from "./provider-monitor.ts";
import { reserveProvider } from "./provider-budget.ts";
import { accountedAdapter } from "./provider-accounting.ts";
import { providerAdapter, type ProviderAuthority } from "./provider-process.ts";
import type { ModelAdapter } from "./model-channel.ts";
const refused = (): never => { throw new Error("SEPIA_SESSION_MODEL_REFUSED"); };
export class ProductModels {
 readonly #agent: string;
 readonly #fallback: Model<Api>;
 readonly #credential: string;
 readonly #native: { program: string; cgroup: string };
 readonly #store: SessionModelStore;
 readonly #adapter?: (authority: ProviderAuthority) => ModelAdapter;
 constructor(options: { agent: string; fallback: Model<Api>; credential: string; native: {program:string;cgroup:string}; adapter?: (authority:ProviderAuthority)=>ModelAdapter }) {
  this.#agent=options.agent; this.#fallback=structuredClone(options.fallback); this.#credential=options.credential;
  this.#native={...options.native}; this.#store=new SessionModelStore(options.agent); this.#adapter=options.adapter;
 }
 private accounted(session:string,primary:string,classifier:string|null|undefined,delegate?:{agent:string;task:string|null}) {
  const identities=new Map<string,string>();
  return (authority:ProviderAuthority):ModelAdapter=>{
   const model=authority.model.provider+"/"+authority.model.id;
   const role=model===classifier&&model!==primary?"classifier":delegate||model!==primary?"delegate":"primary";
   // Root policies can also carry a pre-approved grant for a distinct model.
   if(!delegate&&role==="delegate"&&!identities.has(model))identities.set(model,randomUUID());
   const agent=delegate?.agent??identities.get(model)??null;
   const account=(adapter:ModelAdapter)=>accountedAdapter(this.#agent,{session,model,role,agent,task:delegate?.task??null},adapter,authority.model);
   return this.#adapter?account(this.#adapter(authority)):providerAdapter(authority,undefined,this.#native,account);
  };
 }
 private catalog() { return new SessionCatalog(this.#agent,this.#fallback,this.#credential); }
 async prepare(project:string,file:string,initial?:Selection) {
  const captured=initial===undefined?undefined:selectionOf(structuredClone(initial));
  if(initial!==undefined&&!captured)return refused();
  const catalog=this.catalog();
  const record=await this.#store.bind(project,basename(file),()=>{
   const selection=captured??new Profiles(this.#agent).selection(null);
   const provider=selection.profile?.provider??this.#fallback.provider;
   const model=selection.overrides.model??provider+"/"+(selection.profile?.model??catalog.first(provider));
   // Refuse an unavailable account/model before creating a durable identity.
   catalog.resolve(model);
   return {model,selection};
  });
  return this.policy(record,catalog);
 }
 private policy(record:SessionModelRecord,catalog:SessionCatalog) {
  const project=record.project;
  const primary:SessionModelChoice={...catalog.resolve(record.model),profile:record.selection.profile,thinking:record.selection.overrides.thinking??record.selection.profile?.thinking??undefined};
  const classifierRef=namedClassifier(record.selection);
  const classifier=classifierRef&&classifierRef!==record.model?{...catalog.resolve(classifierRef),profile:null}:undefined;
  const names=new Set([record.model,...(classifier?[classifierRef!]:[])]), delegates:SessionModelChoice[]=[];
  for(const item of listGrants(this.#agent,project,record.id).grants) {
   const grant=privateGrant(this.#agent,project,record.id,item.id);
   if(!grant?.active||names.has(grant.model))continue;
   // A provider-wide grant still contributes only its recorded model to the root catalog.
   // An unavailable optional target cannot deny admission to a valid primary.
   if(grant.profile&&!sameProfile(readProfiles(this.#agent).profiles.find(p=>p.id===grant.profile!.id),grant.profile))continue;
   let resolved:ReturnType<SessionCatalog["resolve"]>;
   try{resolved=catalog.resolve(grant.model);}catch{continue;}
   const lease:GrantLease={id:randomUUID(),version:1,project,session:record.id,baseline:grant.authority,target:{profile:grant.profile,provider:grant.provider,model:grant.model,authority:grant.authority},grant:{id:grant.id,generation:grant.generation}};
   delegates.push({...resolved,profile:grant.profile,thinking:grant.profile?.thinking??undefined,grant:lease}); names.add(grant.model);
  }
  const policy=sessionModels({agent:this.#agent,project,session:record.id,primary,classifier,classifierRef,delegates,native:this.#native,adapter:this.accounted(record.id,record.model,classifierRef)});
  // Public immutable metadata only. Account fingerprints, grants and leases stay on the host.
  const profiles=record.selection.profile?[record.selection.profile]:[];
  const configuration={...policy.configuration,profiles:JSON.stringify({version:1,default:record.selection.profile?.id??null,profiles})};
  const forecast=reserveProvider(primary.model);
  const budget=(change?:BudgetChange)=>budgetReport(this.#agent,record.id,forecast,change);
  return {...policy,budget,configuration,selection:structuredClone(record.selection),identity:record.id,record,primary:record.model,classifier:classifierRef};
 }
 async candidate(record:SessionModelRecord,selection:Selection) {
  const captured=selectionOf(structuredClone(selection));if(!captured)return refused();
  // Editing or deleting a saved profile cannot invalidate a session's own copy.
  // A different profile must still match a current saved snapshot.
  if(captured.profile&&!sameProfile(record.selection.profile??undefined,captured.profile)&&
    !sameProfile(readProfiles(this.#agent).profiles.find(p=>p.id===captured.profile!.id),captured.profile))return refused();
  const catalog=this.catalog(),provider=captured.profile?.provider??record.model.slice(0,record.model.indexOf("/"));
  const model=captured.overrides.model??(captured.profile?.model?provider+"/"+captured.profile.model:record.model.startsWith(provider+"/")?record.model:provider+"/"+catalog.first(provider));
  if(!captured.profile?.model)captured.overrides.model=model;
  const next={...record,selection:captured,model};
  return this.policy(next,catalog);
 }
 commit(expected:SessionModelRecord,next:SessionModelRecord){return this.#store.replace(expected,next.model,next.selection);}
 publicProfiles(){return readProfiles(this.#agent).profiles;}
 async target(reference:string,profile:GrantTarget["profile"]):Promise<GrantTarget> {
  const resolved=this.catalog().resolve(reference);
  if(profile&&(profile.provider!==resolved.model.provider||profile.model!==null&&profile.model!==resolved.model.id||!sameProfile(this.publicProfiles().find(p=>p.id===profile.id),profile)))return refused();
  try {
   const auth=resolvedModelAuth(resolved.model,await resolved.auth.resolve(AbortSignal.timeout(10000)),resolved.configuredHeaders);
   if(!resolved.live())return refused();
   return {model:reference,provider:resolved.model.provider,profile:structuredClone(profile),authority:authorityFingerprint(resolved.model.provider,resolved.model.baseUrl,{ok:true,...auth},resolved.model.headers)};
  }finally{await resolved.auth.settled();}
 }
 async delegate(record:SessionModelRecord,parent:GrantLease|undefined,request:{model?:string;profile?:string;thinking?:string},approve:(target:GrantTarget)=>Promise<"session"|"project"|undefined>,task?:string) {
  const profiles=this.publicProfiles();
  const profile=request.profile===undefined?null:profiles.find(p=>p.name===request.profile);
  if(profile===undefined)return refused();
  const catalog=this.catalog();
  const reference=request.model??(profile?profile.provider+"/"+(profile.model??catalog.first(profile.provider)):parent?.target.model??record.model);
  const selected=catalog.resolve(reference),target=await this.target(reference,profile);
  const baseline=parent?.baseline??(await this.target(record.model,null)).authority;
  if(parent&&!leaseAllowed(this.#agent,parent,await this.target(parent.target.model,parent.target.profile),profiles))return refused();
  let grant=findGrant(this.#agent,record.project,record.id,target);
  if((target.profile!==null||target.authority!==baseline)&&!grant){
   const scope=await approve(target);if(!scope)return refused();
   const actual=await this.target(reference,profile);
   if(JSON.stringify(actual)!==JSON.stringify(target)||parent&&!leaseAllowed(this.#agent,parent,await this.target(parent.target.model,parent.target.profile),this.publicProfiles()))return refused();
   grant=await approveGrant(this.#agent,record.project,record.id,target,scope);
  }
  const lease:GrantLease={id:randomUUID(),version:1,project:record.project,session:record.id,baseline,target,grant:grant?{id:grant.id,generation:grant.generation}:null};
  if(!leaseAllowed(this.#agent,lease,target,this.publicProfiles()))return refused();
  const root={...catalog.resolve(record.model),profile:record.selection.profile};
  // The target may equal the primary: use a distinct policy with a placeholder
  // primary and read only its delegated adapter, preserving the grant checks.
  const sentinel={...root,model:{...root.model,id:"__strict_control_root__"}};
  const thinking=profile?.thinking??request.thinking;
  if(thinking!==undefined&&!['off','minimal','low','medium','high','xhigh'].includes(thinking))return refused();
  const classifierRef=namedClassifier({profile,overrides:{}});
  const classifier=classifierRef&&classifierRef!==reference?{...catalog.resolve(classifierRef),profile:null}:undefined;
  const policy=sessionModels({agent:this.#agent,project:record.project,session:record.id,primary:sentinel,classifier,classifierRef:classifierRef??undefined,delegates:[{...selected,profile,grant:lease,thinking:thinking as any}],native:this.#native,adapter:this.accounted(record.id,reference,classifierRef,{agent:randomUUID(),task:task??null})});
  return {lease,policy,classifier:classifierRef,models:JSON.parse(policy.configuration.broker).models.filter((m:any)=>m.id!=="__strict_control_root__"),model:JSON.parse(policy.configuration.broker).models.find((m:any)=>m.provider+"/"+m.id===reference),thinking,
   valid:()=>leaseAllowed(this.#agent,lease,lease.target,this.publicProfiles())&&selected.auth.live()&&selected.live()};
 }
 async grants(project:string,file:string,change?:{id:string;active:boolean;revision:number}) {
  const record=this.#store.get(project,basename(file)); if(!record)throw new GrantError("unavailable");
  if(change) {
   if(typeof change.id!=="string"||typeof change.active!=="boolean"||!Number.isSafeInteger(change.revision)||change.revision<0)throw new GrantError("invalid");
   if(change.active) {
    const grant=privateGrant(this.#agent,project,record.id,change.id); if(!grant)throw new GrantError("unavailable");
    if(grant.profile&&!sameProfile(readProfiles(this.#agent).profiles.find(p=>p.id===grant.profile!.id),grant.profile))throw new GrantError("unavailable");
    const selected=this.catalog().resolve(grant.model);
    try {
     const auth=resolvedModelAuth(selected.model,await selected.auth.resolve(AbortSignal.timeout(10000)),selected.configuredHeaders);
     if(!selected.live()||grant.authority!==authorityFingerprint(selected.model.provider,selected.model.baseUrl,{ok:true,...auth},selected.model.headers))throw new GrantError("unavailable");
    } finally { await selected.auth.settled(); }
   }
   await setGrantActive(this.#agent,project,record.id,change.id,change.active,change.revision);
  }
  return listGrants(this.#agent,project,record.id);
 }
}
