import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { defaults, saveHarness } from "../extensions/shared/harness.ts";
import { ProductModels } from "../supervisor/product-models.ts";
import { approveGrant, authorityFingerprint } from "../extensions/shared/agent-grants.ts";
import type { ModelAdapter } from "../supervisor/model-channel.ts";
const model={provider:"fixture",id:"primary",name:"Fixture",api:"openai-completions" as const,baseUrl:"https://synthetic.invalid/v1",reasoning:false,input:["text" as const],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
const key="SYNTHETIC";
function fixture(){
 const agent=mkdtempSync(join(tmpdir(),"sepia-product-models-")),calls:string[]=[],project=join(agent,"project"),file=join(agent,"one.jsonl");
 mkdirSync(join(agent,"sepia"),{mode:0o700});
 const auth=(key:string)=>writeFileSync(join(agent,"auth.json"),JSON.stringify({fixture:{type:"api_key",key}}));auth(key);
 const profile={id:"pr_"+"A".repeat(22),name:"Synthetic",provider:"fixture",model:"selected",thinking:"low" as const,classifier:"fixture/judge"};
 const profiles=(name:string)=>writeFileSync(join(agent,"sepia/profiles.json"),JSON.stringify({version:1,default:profile.id,profiles:[{...profile,model:name}]}));profiles("selected");
 writeFileSync(join(agent,"models.json"),JSON.stringify({providers:{fixture:{api:model.api,baseUrl:model.baseUrl,models:["primary","selected","judge","delegate"].map(id=>({...model,id,provider:undefined,baseUrl:undefined}))}}}));
 const adapter=():ModelAdapter=>(request)=>{calls.push(request.model);return {settled:Promise.resolve(),events:(async function*(){})()};};
 const factory=()=>new ProductModels({agent,fallback:model,credential:"fixture",native:{program:"/fixed/controller",cgroup:"/sys/fs/cgroup/owned"},adapter});
 return {agent,project,file,calls,profile,profiles,auth,factory};
}
const request=(model:string)=>({model,messages:[],maxTokens:10});
it("product sessions bind the host profile, classifier and project grants across resume",async()=>{
 const f=fixture();const authority=authorityFingerprint("fixture",model.baseUrl,{ok:true,apiKey:key});
 const grant=await approveGrant(f.agent,f.project,randomUUID(),{profile:null,provider:"fixture",model:"fixture/delegate",authority},"project");
 const host=f.factory(),p=await host.prepare(f.project,f.file);
 assert.deepEqual([...p.models.keys()],["fixture/selected","fixture/judge","fixture/delegate"]);
 assert.equal(JSON.parse(p.configuration.settings).defaultModel,"selected");assert.equal(JSON.parse(p.configuration.profiles).profiles[0].model,"selected");
 assert.doesNotMatch(JSON.stringify(p.configuration),new RegExp(key+"|"+authority+"|synthetic.invalid"));
 for(const name of p.models.keys())await p.models.get(name)!(request(name),AbortSignal.timeout(1000)).settled;
 assert.equal(f.calls.length,3);f.profiles("primary");
 const resumed=await f.factory().prepare(f.project,f.file,{profile:null,overrides:{model:"fixture/primary"}});
 assert.equal(resumed.identity,p.identity);assert.equal(JSON.parse(resumed.configuration.settings).defaultModel,"selected");
 let view=await host.grants(f.project,f.file);assert.equal(view.grants[0]!.id,grant.id);
 await host.grants(f.project,f.file,{id:grant.id,active:false,revision:view.revision});
 assert.throws(()=>p.models.get("fixture/delegate")!(request("fixture/delegate"),AbortSignal.timeout(1000)));
 view=await host.grants(f.project,f.file);await host.grants(f.project,f.file,{id:grant.id,active:true,revision:view.revision});
 assert.throws(()=>p.models.get("fixture/delegate")!(request("fixture/delegate"),AbortSignal.timeout(1000)));
 f.auth("SYNTHETIC_REPLACEMENT");view=await host.grants(f.project,f.file);await assert.rejects(host.grants(f.project,f.file,{id:grant.id,active:true,revision:view.revision}));
 p.revoke();resumed.revoke();
});
it("product sessions never accept a worker supplied session identity or foreign scope",async()=>{
 const f=fixture(),host=f.factory();await approveGrant(f.agent,f.project,randomUUID(),{profile:null,provider:"fixture",model:"fixture/delegate",authority:authorityFingerprint("fixture",model.baseUrl,{ok:true,apiKey:key})},"session");
 const p=await host.prepare(f.project,f.file);assert.equal(p.models.has("fixture/delegate"),false);
 await assert.rejects(host.grants(f.project,join(f.agent,"missing.jsonl")));
 await assert.rejects(host.prepare(f.project,join(f.agent,"two.jsonl"),{profile:null,overrides:{model:"fixture/missing"}}));
 p.revoke();
});

it("strict session authority matches the pinned SDK for stored literal keys and custom headers",async()=>{
 const {ModelRuntime}=await import(new URL("./core/model-runtime.js",import.meta.resolve("@earendil-works/pi-coding-agent")).href);
 const {literalKey}=await import("../extensions/shared/provider-store.ts");
 const f=fixture(),rawKey="!SYNTHETIC$LITERAL";f.auth(literalKey(rawKey));
 writeFileSync(join(f.agent,"models.json"),JSON.stringify({providers:{fixture:{api:model.api,baseUrl:model.baseUrl,headers:{"X-Custom":literalKey("!provider")},models:["primary","selected","judge","delegate"].map(id=>({...model,id,provider:undefined,baseUrl:undefined,headers:{"x-custom":literalKey("$model")}}))}}}));
 const runtime=await ModelRuntime.create({authPath:join(f.agent,"auth.json"),modelsPath:join(f.agent,"models.json"),refreshOnCreate:false});
 const selected=runtime.getModel("fixture","delegate"),resolved=await runtime.getAuth(selected,{signal:AbortSignal.timeout(1000)});
 assert.equal(resolved.auth.apiKey,rawKey);assert.deepEqual(resolved.auth.headers,{"x-custom":"$model"});assert.equal(selected.headers,undefined);
 const authority=authorityFingerprint("fixture",selected.baseUrl,{ok:true,...resolved.auth,env:resolved.env},selected.headers);
 const g=await approveGrant(f.agent,f.project,randomUUID(),{profile:null,provider:"fixture",model:"fixture/delegate",authority},"project");
 let calls=0;
 const host=new ProductModels({agent:f.agent,fallback:model,credential:"fixture",native:{program:"/fixed/controller",cgroup:"/sys/fs/cgroup/owned"},adapter:a=>{assert.equal(a.apiKey,rawKey);assert.deepEqual(a.model.headers,{"x-custom":"$model"});return ()=>{calls++;return {settled:Promise.resolve(),events:(async function*(){})()};};}});
 const policy=await host.prepare(f.project,f.file);
 try{await policy.models.get("fixture/delegate")!(request("fixture/delegate"),AbortSignal.timeout(1000)).settled;assert.equal(calls,1);
  const view=await host.grants(f.project,f.file);await host.grants(f.project,f.file,{id:g.id,active:true,revision:view.revision});
 }finally{policy.revoke();}
});

it("stale optional grants do not prevent resuming a valid primary model",async()=>{
 const f=fixture();await approveGrant(f.agent,f.project,randomUUID(),{profile:null,provider:'fixture',model:'fixture/delegate',authority:authorityFingerprint('fixture',model.baseUrl,{ok:true,apiKey:key})},'project');
 writeFileSync(join(f.agent,'models.json'),JSON.stringify({providers:{fixture:{api:model.api,baseUrl:model.baseUrl,models:['primary','selected','judge'].map(id=>({...model,id,provider:undefined,baseUrl:undefined}))}}}));
 const p=await f.factory().prepare(f.project,f.file);try{assert.equal(p.primary,'fixture/selected');assert.equal(p.models.has('fixture/delegate'),false);}finally{p.revoke();}
});

it("copies validated harness limits into strict worker settings only on startup", async () => {
 const f=fixture(),host=f.factory();
 const values={...defaults,depth:0,searchResults:3,profile:f.profile.id};
 assert.equal(await saveHarness(f.agent,defaults,values),"saved");
 const first=await host.prepare(f.project,f.file);
 assert.deepEqual(JSON.parse(first.configuration.settings).sepiaHarness,values);
 assert.equal(await saveHarness(f.agent,values,defaults),"saved");
 assert.deepEqual(JSON.parse(first.configuration.settings).sepiaHarness,values);
 first.revoke();
 const next=await host.prepare(f.project,f.file);
 assert.deepEqual(JSON.parse(next.configuration.settings).sepiaHarness,defaults);
 next.revoke();
});
