import { mkdtempSync,mkdirSync,symlinkSync,writeFileSync,unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseRules } from "../extensions/permissions/rules.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { followedTaskPolicy,publishedTaskPolicy,publishTaskPolicy,validTaskPolicy,taskMode,TASK_PERMISSIONS,taskFileCall,restrictTaskPolicy,validTaskTarget } from "../extensions/shared/task-permissions.ts";
it("task permissions cap grants and isolate live parent policies by session",()=>{
 for(const mode of ["default","acceptEdits","auto","bypass"] as const)assert.equal(taskMode(mode),"default");
 assert.equal(taskMode("plan"),"plan");assert.equal(taskMode(undefined),"plan");
 const target={toolName:"read" as const,paths:["/project/a"]};
 const a={sessionManager:{}} as any,b={sessionManager:{}} as any;let deny=["read(secret.txt)"];
 publishTaskPolicy(a,()=>({mode:"default",ask:[],deny}));assert.throws(()=>publishedTaskPolicy(b,target));
 assert.deepEqual(publishedTaskPolicy(a,target).deny,deny);publishedTaskPolicy(a,target).deny.push("read(other)");assert.equal(deny.length,1);
 deny=["bash"];assert.deepEqual(publishedTaskPolicy(a,target).deny,["bash"]);
});
it("task permissions accept only bounded tightening replies and fail closed on parent loss",async()=>{
 const target={toolName:"read" as const,paths:["/project/a"]};
 const policy={mode:"plan",ask:["edit"],deny:["read(secret.txt)"]};let asked="";
 const ui=(value:unknown)=>({input:async(title:string)=>{asked=title;return value;}}) as any;
 assert.deepEqual(await followedTaskPolicy({ui:ui(JSON.stringify(policy))},target),policy);assert.equal(asked,TASK_PERMISSIONS);
 for(const value of [undefined,"", "null",JSON.stringify({...policy,mode:"bypass"}),JSON.stringify({...policy,allow:["bash"]}),JSON.stringify({...policy,deny:[null]}),JSON.stringify({...policy,ask:Array(513).fill("read")}),"x".repeat(49153)])await assert.rejects(followedTaskPolicy({ui:ui(value)},target));
 assert.equal(validTaskPolicy({...policy,deny:["x".repeat(4097)]}),false);
 assert.equal(validTaskPolicy({...policy,deny:Array(20).fill("x".repeat(3000))}),false);
});

it("isolated task file calls cannot select shell, search or files outside their projection",()=>{
 for(const toolName of ["read","edit","write"])assert.equal(taskFileCall({toolName,input:{path:"src/new.ts"}},"/project","/home/sepia"),true);
 for(const toolName of ["bash","grep","agent","web_fetch"])assert.equal(taskFileCall({toolName,input:{path:"src/a"}},"/project","/home/sepia"),false);
 for(const path of ["../agent/settings.json","/agent/sepia/task.json","~/file","/proc/self/environ","x\0y"])assert.equal(taskFileCall({toolName:"read",input:{path}},"/project","/home/sepia"),false);
 assert.equal(taskFileCall({toolName:"read",input:{path:"a"}},"/another","/home/sepia"),false);
});

it("task permission restrictions retain lead-only aliases for both task path spellings",()=>{
 const root=mkdtempSync(join(tmpdir(),"task-policy-"));mkdirSync(join(root,"data"));symlinkSync("data",join(root,"protected"));
 const rules={deny:parseRules(["read(protected/**)"]),ask:parseRules(["edit(protected/**)"])},context={cwd:root,home:root,ruleBase:root};
 const target={toolName:"write" as const,paths:[join(root,"data/a")]};
 const policy=restrictTaskPolicy("bypass",rules,context,target);
 assert.equal(policy.mode,"default");assert.deepEqual(policy.deny,["read(protected/**)","write"]);assert.deepEqual(policy.ask,["edit(protected/**)","write"]);
 assert.deepEqual(restrictTaskPolicy("plan",rules,context,{toolName:"read",paths:[join(root,"other/a"),join(root,"data/a")]}).deny,["read(protected/**)","read"]);
 for(const value of [null,{toolName:"bash",paths:["/project/a"]},{toolName:"read",paths:["/project/../agent/a"]},{toolName:"read",paths:["/project/a"],extra:true},{toolName:"read",paths:[]}])assert.equal(validTaskTarget(value),false);
});

it("task permission checks do not renormalize an already resolved read spelling in the lead",()=>{
 const root=mkdtempSync(join(tmpdir(),"task-policy-spelling-"));writeFileSync(join(root,"a\u2019b"),"lead variant");
 const rules={deny:parseRules(["read(a'b)"]),ask:[]},context={cwd:root,home:root,ruleBase:root};
 const policy=restrictTaskPolicy("default",rules,context,{toolName:"read",paths:[join(root,"a'b")]});
 assert.deepEqual(policy.deny,["read(a'b)","read"]);
});

it("task permission parent aliases are refreshed immediately across consent",()=>{
 const root=mkdtempSync(join(tmpdir(),"task-policy-fresh-"));for(const name of ["data","other"])mkdirSync(join(root,name));symlinkSync("other",join(root,"protected"));
 const rules={deny:parseRules(["read(protected/**)"]),ask:[]},context={cwd:root,home:root,ruleBase:root},target={toolName:"read" as const,paths:[join(root,"data/a")]};
 const old=Date.now;Date.now=()=>100000;
 try{
  assert.deepEqual(restrictTaskPolicy("default",rules,context,target).deny,["read(protected/**)"]);
  unlinkSync(join(root,"protected"));symlinkSync("data",join(root,"protected"));
  assert.deepEqual(restrictTaskPolicy("default",rules,context,target).deny,["read(protected/**)","read"]);
 }finally{Date.now=old;}
});
