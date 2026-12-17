/** Selected host metadata only. No plugin loading, environment/key expansion,
 * discovery or network operation is part of catalog construction. */
import { createHash } from "node:crypto";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import type { Api, Model } from "@earendil-works/pi-ai";
import { readModels, isPlainEndpoint } from "../extensions/shared/provider-store.ts";
import { BROKER_APIS, workerConfiguration } from "./worker-config.ts";
import { resolvedModelAuth } from "./session-models.ts";
import { StoredModelAuth } from "./stored-model-auth.ts";
import { reserveProvider, type Reservation } from "./provider-budget.ts";
const refused = (): never => { throw new Error("SEPIA_SESSION_CATALOG_REFUSED"); };
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value) ?? "absent").digest("hex");
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
/** Decode only the GUI writer's literal escaping. No command or variable lookup. */
function literal(value: unknown): string {
 if (typeof value !== "string" || value.length > 32768 || value.startsWith("!") || /[\x00-\x1f\x7f]/.test(value)) return refused();
 let result = "";
 for (let i=0;i<value.length;i++) {
  const char=value[i]!;
  if(char!=="$") { result+=char;continue; }
  if(value[i+1]==="$" || i===0&&value[i+1]==="!") result+=value[++i];
  else return refused();
 }
 return result;
}
function headers(value: unknown): Record<string,string> {
 if(value===undefined)return {};
 if(!object(value)||Object.keys(value).length>32)return refused();
 return Object.fromEntries(Object.entries(value).map(([name,value])=>{
  if(name.length>128||!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name))return refused();
  return [name,literal(value)];
 }));
}
function mergeHeaders(providerHeaders:Record<string,string>|undefined,modelHeaders:Record<string,string>|undefined) {
 return resolvedModelAuth({} as Model<Api>,{headers:providerHeaders},modelHeaders).headers as Record<string,string>|undefined;
}
export class SessionCatalog {
 readonly #agent:string;
 readonly #fallback:Model<Api>;
 readonly #credential:string;
 readonly #builtins= builtinModels({authContext:{env:async()=>undefined,fileExists:async()=>false}});
 readonly #definitions:Record<string,Record<string,unknown>>;
 readonly #accounts=new Map<string,StoredModelAuth>();
 constructor(agent:string,fallback:Model<Api>,credential:string) {
  const read=readModels(agent);if("refused" in read)throw new Error("SEPIA_SESSION_CATALOG_REFUSED");
  this.#agent=agent;this.#fallback=structuredClone(fallback);this.#credential=credential;this.#definitions=structuredClone(read.content.providers??{});
 }
 first(provider:string):string {
  const definition=this.#definitions[provider];
  if(!definition&&provider===this.#fallback.provider)return this.#fallback.id;
  const id=definition?(Array.isArray(definition.models)&&object(definition.models[0])?definition.models[0].id:undefined):this.#builtins.getModels(provider).find(m=>BROKER_APIS.includes(m.api))?.id;
  if(typeof id!=="string")return refused();return id;
 }
 /** A quote validates the same model without opening an account or resolving auth. */
 forecast(reference:string):Reservation {
  return reserveProvider(this.#selection(reference).model);
 }
 #selection(reference:string,combine?:typeof mergeHeaders) {
  const slash=reference.indexOf("/");if(slash<1)return refused();
  const provider=reference.slice(0,slash),id=reference.slice(slash+1),definition=this.#definitions[provider];
  let model:Model<Api>,configuredHeaders:Record<string,string>|undefined;
  if(definition){
   // This strict route supports stored credentials and literal headers only.
   if(definition.apiKey!==undefined||definition.oauth!==undefined||definition.authHeader!==undefined||definition.compat!==undefined||definition.modelOverrides!==undefined||typeof definition.api!=="string"||!BROKER_APIS.includes(definition.api)||typeof definition.baseUrl!=="string"||!isPlainEndpoint(definition.baseUrl)||!Array.isArray(definition.models))return refused();
   const found=definition.models.find(m=>object(m)&&m.id===id);if(!object(found))return refused();
   if(found.api!==undefined&&found.api!==definition.api||found.baseUrl!==undefined&&found.baseUrl!==definition.baseUrl||found.compat!==undefined)return refused();
   const providerHeaders=definition.headers===undefined?undefined:headers(definition.headers);
   const modelHeaders=found.headers===undefined?undefined:headers(found.headers);
   configuredHeaders=combine?.(providerHeaders,modelHeaders);
   model={provider,id,name:typeof found.name==="string"?found.name:id,api:definition.api as Api,baseUrl:definition.baseUrl,headers:undefined,reasoning:found.reasoning===true,input:found.input===undefined?["text"]:found.input as Model<Api>["input"],contextWindow:found.contextWindow as number??128000,maxTokens:found.maxTokens as number??16384,cost:found.cost as Model<Api>["cost"]??{input:0,output:0,cacheRead:0,cacheWrite:0}};
  }else if(reference===this.#fallback.provider+"/"+this.#fallback.id)model=structuredClone(this.#fallback);
  else{const found=this.#builtins.getModel(provider,id);if(!found||!BROKER_APIS.includes(found.api))return refused();model=structuredClone(found) as Model<Api>;}
  workerConfiguration([model],reference);
  return {model,provider,id,definition,configuredHeaders};
 }
 resolve(reference:string):{model:Model<Api>;auth:StoredModelAuth;live:()=>boolean;custom:boolean;configuredHeaders?:Record<string,string>} {
  const {model,provider,id,definition,configuredHeaders}=this.#selection(reference,mergeHeaders);
  const credential=provider===this.#fallback.provider?this.#credential:provider;
  const accountKey=provider+"/"+credential;
  let auth=this.#accounts.get(accountKey);if(!auth){auth=new StoredModelAuth(this.#agent,credential,provider);this.#accounts.set(accountKey,auth);}
  if(auth.kind()==="oauth") {
   const builtin=this.#builtins.getModel(provider,id);
   if(definition||!builtin||model.api!==builtin.api||model.baseUrl!==builtin.baseUrl||fingerprint(model.headers)!==fingerprint(builtin.headers))return refused();
  }
  const stamp=fingerprint(definition);
  return {model,auth,configuredHeaders,custom:definition!==undefined,live:()=>{const current=readModels(this.#agent);return !("refused" in current)&&fingerprint(current.content.providers?.[provider])===stamp;}};
 }
}
