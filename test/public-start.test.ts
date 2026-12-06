import assert from "node:assert/strict";
import { it } from "node:test";
import { deployment, invocation } from "../supervisor/public-start.ts";
const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions",baseUrl:"http://127.0.0.1:42/v1",reasoning:false,input:["text"],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
const config=()=>({version:1,cgroup:"/sys/fs/cgroup/sepia-owned",projects:[{path:"/project",selection:["seed.txt"]}],provider:{model,credential:"fixture"}});
it("strict public invocation accepts only bounded print sessions and GUI words",()=>{
 assert.deepEqual(invocation(["self","gui"]),{mode:"gui",port:0});assert.deepEqual(invocation(["self","gui","--port","1234"]),{mode:"gui",port:1234});
 assert.deepEqual(invocation(["--mode","json","-p","--","--system-prompt x"]),{mode:"cli",prompt:"--system-prompt x"});
 const session="11111111-2222-4333-8444-555555555555.jsonl";assert.equal((invocation(["--mode","json","-p","--session",session,"--","resume"]) as any).session,session);
 for(const a of [null,[],["self","launch"],["self","gui","--port","65536"],["self","gui","--port","-1"],["self","gui","--port","01"],["--mode","rpc","-p","--","x"],["--mode","json","-p","x"],["--mode","json","-p","--","x","--no-session"],["--mode","json","-p","--","x".repeat((1<<20)+1)],["--mode","json","-p","--","a\0b"],["--mode","json","-p","--session","/tmp/session","--","x"]])assert.throws(()=>invocation(a),/SEPIA_BOOTSTRAP_REFUSED/);
});
it("strict deployment pins finite project selection and never imports host authority into worker configuration",()=>{
 const good=config();const {config:worker}=deployment(good,"/project");assert.doesNotMatch(JSON.stringify(worker),/127.0.0.1|sepia-owned|credential/);assert.match(worker.broker,/sepia.invalid/);
 const changes:((c:any)=>void)[]=[c=>c.version=2,c=>c.launcher="/evil",c=>c.cgroup="/tmp/cgroup",c=>c.cgroup="/sys/fs/cgroup/../evil",c=>c.projects=[],c=>c.projects=Array.from({length:9},(_,i)=>({path:i?"/project"+i:"/project",selection:[]})),c=>c.projects.push(c.projects[0]),c=>c.projects[0].path="/other",c=>c.projects[0].path="/mnt/hidden",c=>c.projects[0].selection=["../secret"],c=>c.projects[0].selection=["/secret"],c=>c.projects[0].selection=["a/../b"],c=>c.projects[0].selection=["a\nb"],c=>c.projects[0].selection=[""],c=>c.projects[0].selection=Array(4097).fill("file"),c=>c.provider.credential="../../secret",c=>c.provider.command="printf key",c=>c.provider.model={...model,api:"custom"}];
 for(const change of changes){const c=structuredClone(good);change(c);assert.throws(()=>deployment(c,"/project"),/SEPIA_.*REFUSED/);}
});

// @ts-ignore — build helper is an executable JavaScript module.
import { strictLoaderPaths } from "../scripts/strict-package.mjs";
it("strict packaging rejects any unmasked compiled-in loader search path",()=>{
 const paths=["/lib/","/usr/lib/","/lib64/","/lib/x86_64-linux-gnu/","/usr/lib/x86_64-linux-gnu/"];
 const lines=paths.map((path,i)=>`path.system_dirs[0x${i}]="${path}"`).join("\n");
 assert.doesNotThrow(()=>strictLoaderPaths(lines));
 for(const body of ["",'path.system_dirs[0x0]="/usr/lib64/"',lines+'\npath.system_dirs[0x5]="/usr/local/lib/"','path.system_dirs[0x0]="/lib/../tmp/"','path.system_dirs[0x0]=broken'])assert.throws(()=>strictLoaderPaths(body),/strict loader search paths refused/);
});

it("strict maintenance requires exact actions and explicit archive deletion",()=>{
 const id="a".repeat(64),revision="b".repeat(64);
 assert.deepEqual(invocation(["self","sessions","list"]),{mode:"manage",action:"list",id:"",revision:""});
 for(const action of ["release","restore"])assert.deepEqual(invocation(["self","sessions",action,id,revision]),{mode:"manage",action,id,revision});
 assert.equal((invocation(["self","sessions","inspect",id]) as any).action,"inspect");
 assert.equal((invocation(["self","sessions","delete-archive",id,revision,"--confirm-delete"]) as any).action,"delete-archive");
 for(const args of [["list",id],["release",id],["restore",id,revision,"extra"],["delete-archive",id,revision],["delete-archive",id,revision,"yes"],["delete",id,revision]])assert.throws(()=>invocation(["self","sessions",...args]),/REFUSED/);
});
