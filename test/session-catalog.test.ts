import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionCatalog } from "../supervisor/session-catalog.ts";
import { reserveProvider } from "../supervisor/provider-budget.ts";
const fallback={provider:"fixture",id:"primary",name:"Fixture",api:"openai-completions" as const,baseUrl:"https://synthetic.invalid/v1",reasoning:false,input:["text" as const],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
function fixture(){const agent=mkdtempSync(join(tmpdir(),"sepia-catalog-"));writeFileSync(join(agent,"auth.json"),JSON.stringify({fixture:{type:"api_key",key:"SYNTHETIC"},anthropic:{type:"oauth",access:"SYNTHETIC",refresh:"SYNTHETIC",expires:9999999999999}}));return {agent,write:(providers:unknown)=>writeFileSync(join(agent,"models.json"),JSON.stringify({providers})),catalog:()=>new SessionCatalog(agent,fallback,"fixture")};}
const definition={api:"openai-completions",baseUrl:"https://custom.invalid/v1",headers:{"X-Literal":"$$literal","X-Command":"$!literal"},models:[{id:"secondary"}]};
it("host catalog admits stored custom models and literal headers without expansion",async()=>{
 const f=fixture();assert.equal(f.catalog().resolve("fixture/primary").model.baseUrl,fallback.baseUrl);
 f.write({fixture:definition});const c=f.catalog(),resolved=c.resolve("fixture/secondary");
 assert.equal(c.first("fixture"),"secondary");assert.equal(resolved.model.baseUrl,definition.baseUrl);assert.equal(resolved.model.headers,undefined);assert.deepEqual(resolved.configuredHeaders,{"X-Literal":"$literal","X-Command":"!literal"});assert.equal(resolved.live(),true);
 f.write({fixture:{...definition,baseUrl:"https://changed.invalid"}});assert.equal(resolved.live(),false);
});
it("host catalog rejects executable configuration, unsupported protocols and OAuth retargeting",()=>{
 const f=fixture();
 for(const change of [{apiKey:"!echo secret"},{oauth:{}},{authHeader:false},{compat:{}},{modelOverrides:{}},{api:"openai-codex-responses"},{baseUrl:"file:///secret"},{headers:{Authorization:"$TOKEN"}},{headers:{Authorization:"!command"}},{models:[{id:"secondary",maxTokens:0}]}]){f.write({fixture:{...definition,...change}});assert.throws(()=>f.catalog().resolve("fixture/secondary"));}
 f.write({});const oauthFallback={...fallback,provider:"anthropic",id:"claude-sonnet-4-5",api:"anthropic-messages" as const};
 assert.throws(()=>new SessionCatalog(f.agent,oauthFallback,"anthropic").resolve("anthropic/claude-sonnet-4-5"));
 f.write({anthropic:{...definition,models:[{id:"claude-sonnet-4-5"}]}});assert.throws(()=>f.catalog().resolve("anthropic/claude-sonnet-4-5"));
 assert.throws(()=>f.catalog().resolve("fixture/missing"));
});

it("host catalog forecast matches the admitted model when no auth store is available",()=>{
 const f=fixture();
 const agent=mkdtempSync(join(tmpdir(),"sepia-catalog-forecast-"));
 const offline=()=>new SessionCatalog(agent,fallback,"fixture");
 const primary="fixture/primary",secondary="fixture/secondary";
 assert.deepEqual(offline().forecast(primary),reserveProvider(f.catalog().resolve(primary).model));
 const providers={fixture:{...definition,models:[{id:"secondary",contextWindow:4096,maxTokens:128,cost:{input:3,output:7,cacheRead:2,cacheWrite:9}}]}};
 f.write(providers);
 writeFileSync(join(agent,"models.json"),JSON.stringify({providers}));
 const expected=reserveProvider(f.catalog().resolve(secondary).model);
 assert.deepEqual(expected,{tokens:4224,microUsd:37760});
 const catalog=offline();
 assert.deepEqual(catalog.forecast(secondary),expected);
 assert.throws(()=>catalog.resolve(secondary),/SEPIA_SESSION_AUTH_REFUSED/);
 assert.deepEqual(catalog.forecast(secondary),expected);
 assert.throws(()=>catalog.forecast(primary));
});

it("host catalog forecast retains strict model and literal header validation",()=>{
 const f=fixture();
 for(const change of [{models:[{id:"secondary",input:["video"]}]},{headers:{"X-Invalid":"$VARIABLE"}},{models:[{id:"secondary",headers:{"X-Invalid":"!command"}}]}]){
  f.write({fixture:{...definition,...change}});
  const catalog=f.catalog();
  assert.throws(()=>catalog.forecast("fixture/secondary"));
  assert.throws(()=>catalog.resolve("fixture/secondary"));
 }
});
