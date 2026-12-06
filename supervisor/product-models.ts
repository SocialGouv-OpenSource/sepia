/** Trusted selection and permission binding for the public strict launcher. */
import { basename } from "node:path";
import { randomUUID } from "node:crypto";
import type { Api, Model } from "@earendil-works/pi-ai";
import { Profiles } from "../gui/profiles.ts";
import { GrantError, authorityFingerprint, listGrants, privateGrant, setGrantActive, type GrantLease } from "../extensions/shared/agent-grants.ts";
import { namedClassifier, selectionOf, type Selection } from "../extensions/shared/session-profile.ts";
import { readProfiles, sameProfile } from "../extensions/shared/profiles.ts";
import { SessionCatalog } from "./session-catalog.ts";
import { SessionModelStore } from "./session-model-store.ts";
import { sessionModels, resolvedModelAuth, type SessionModelChoice } from "./session-models.ts";
import type { ProviderAuthority } from "./provider-process.ts";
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
  const primary:SessionModelChoice={...catalog.resolve(record.model),profile:record.selection.profile,thinking:record.selection.overrides.thinking??record.selection.profile?.thinking??undefined};
  const classifierRef=namedClassifier(record.selection);
  const classifier=classifierRef&&classifierRef!==record.model?{...catalog.resolve(classifierRef),profile:null}:undefined;
  const names=new Set([record.model,...(classifier?[classifierRef!]:[])]), delegates:SessionModelChoice[]=[];
  for(const item of listGrants(this.#agent,project,record.id).grants) {
   const grant=privateGrant(this.#agent,project,record.id,item.id);
   if(!grant?.active||names.has(grant.model))continue;
   // A model-wide profile grant admits its explicitly approved model, never a wildcard catalog.
   if(grant.profile&&!sameProfile(readProfiles(this.#agent).profiles.find(p=>p.id===grant.profile!.id),grant.profile))continue;
   const resolved=catalog.resolve(grant.model);
   const lease:GrantLease={id:randomUUID(),version:1,project,session:record.id,baseline:grant.authority,target:{profile:grant.profile,provider:grant.provider,model:grant.model,authority:grant.authority},grant:{id:grant.id,generation:grant.generation}};
   delegates.push({...resolved,profile:grant.profile,thinking:grant.profile?.thinking??undefined,grant:lease}); names.add(grant.model);
  }
  const policy=sessionModels({agent:this.#agent,project,session:record.id,primary,classifier,classifierRef,delegates,native:this.#native,adapter:this.#adapter});
  // Public immutable metadata only. Account fingerprints, grants and leases stay on the host.
  const profiles=record.selection.profile?[record.selection.profile]:[];
  const configuration={...policy.configuration,profiles:JSON.stringify({version:1,default:record.selection.profile?.id??null,profiles})};
  return {...policy,configuration,selection:structuredClone(record.selection),identity:record.id};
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
