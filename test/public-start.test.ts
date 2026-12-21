import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { it } from "node:test";
import { deployment, invocation, publicStart, refusalText } from "../supervisor/public-start.ts";
const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions",baseUrl:"http://127.0.0.1:42/v1",reasoning:false,input:["text"],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
const config=()=>({version:1,cgroup:"/sys/fs/cgroup/sepia-owned",projects:[{path:"/project",selection:["seed.txt"]}],provider:{model,credential:"fixture"}});
it("strict public invocation accepts only bounded print sessions and GUI words",()=>{
 assert.deepEqual(invocation(["self","gui"]),{mode:"gui",port:0});assert.deepEqual(invocation(["self","gui","--port","1234"]),{mode:"gui",port:1234});
 assert.deepEqual(invocation(["--mode","json","-p","--","--system-prompt x"]),{mode:"cli",prompt:"--system-prompt x"});
 const session="11111111-2222-4333-8444-555555555555.jsonl";assert.equal((invocation(["--mode","json","-p","--session",session,"--","resume"]) as any).session,session);
 for(const a of [null,[],["self","launch"],["self","gui","--port","65536"],["self","gui","--port","-1"],["self","gui","--port","01"],["--mode","rpc","-p","--","x"],["--mode","json","-p","x"],["--mode","json","-p","--","x","--no-session"],["--mode","json","-p","--","x".repeat((1<<20)+1)],["--mode","json","-p","--","a\0b"],["--mode","json","-p","--session","/tmp/session","--","x"]])assert.throws(()=>invocation(a),/SEPIA_BOOTSTRAP_REFUSED/);
});

it("strict print accepts a bounded profile name only for a new session",()=>{
 const prefix=["--mode","json","-p","--profile"];
 for(const profile of ["Révision technique","🌍".repeat(80)]){
  const prompt="--session read.jsonl";
  assert.deepEqual(invocation([...prefix,profile,"--",prompt]),{mode:"cli",profile,prompt});
 }
 for(const name of [""," test","test ","a\nb","x".repeat(81),null,1])
  assert.throws(()=>invocation([...prefix,name,"--","x"]),/SEPIA_BOOTSTRAP_REFUSED/);
 for(const tail of [["a","--session","read.jsonl","--","x"],["a","--profile","b","--","x"],["a","x"],["a","--","x".repeat((1<<20)+1)]])
  assert.throws(()=>invocation([...prefix,...tail]),/SEPIA_BOOTSTRAP_REFUSED/);
});

it("strict print refuses unknown profiles before provisioning without echoing their name",async()=>{
 const Data=mkdtempSync(join(tmpdir(),"sepia-print-profile-")),output=new PassThrough();
 const Args=["--mode","json","-p","--profile","UNKNOWN_PROFILE","--","x"];
 const failure=await publicStart({Data,Project:"/project",Language:"en",Args,Configuration:config()},output).catch(error=>error);
 assert.match(refusalText(failure),/^SEPIA_CONTROLLER_PROFILE: .+\n$/);
 const record=output.read().toString();
 assert.doesNotMatch(record+refusalText(failure),/UNKNOWN_PROFILE/);
 const result=JSON.parse(record);
 assert.deepEqual([result.type,result.status,result.code,result.exit,result.session],["sepia_result","refused","SEPIA_CONTROLLER_PROFILE",78,null]);
 assert.equal(existsSync(join(Data,"sandbox-v1")),false);
});

it("strict CLI validates all projects but provisions only the requested project",()=>{
 const c=config(),other={path:"/other",selection:["index.ts"]};c.projects.push(other);
 for(const mode of ["cli","tasks"] as const){
  assert.deepEqual(deployment(c,other.path,mode).c.projects,[other]);
  assert.throws(()=>deployment(c,"/missing",mode),/CONFIG_PROJECT_NOT_LISTED/);
  assert.throws(()=>deployment({...c,projects:[other,{path:"/project",selection:["../bad"]}]},other.path,mode),/CONFIG_SELECTION/);
 }
 assert.deepEqual(deployment(c,other.path,"gui").c.projects,c.projects);
});

it("strict print resumes GUI transcript names through the session mapping",()=>{
 // The name the GUI gives a transcript it creates: the time, then a name nothing else has (gui/sessions.ts).
 const gui="2026-12-13T21-00-00-000Z_11111111-2222-4333-8444-555555555555.jsonl";
 for(const session of [gui,"current.jsonl"])assert.deepEqual(invocation(["--mode","json","-p","--session",session,"--","resume"]),{mode:"cli",session,prompt:"resume"});
 // A word that is no transcript's name names no session: wherever it stands, and with the prompt missing too.
 for(const session of ["../outside.jsonl","/outside.jsonl","a/b.jsonl","a..b.jsonl","a\n.jsonl","é.jsonl","outside.txt","a".repeat(161)+".jsonl","","/session/"+gui,"/tmp/session"])
  for(const tail of [["--","resume"],["resume"]])assert.throws(()=>invocation(["--mode","json","-p","--session",session,...tail]),/SEPIA_BOOTSTRAP_REFUSED/);
 // The prompt is still read after the fixed path words: a word of the name is never taken for one.
 assert.deepEqual(invocation(["--mode","json","-p","--session",gui,"--","--session ../outside.jsonl"]),{mode:"cli",session:gui,prompt:"--session ../outside.jsonl"});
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

it("strict task commands bind a session and require explicit revision consent",()=>{
 const session="00000000-0000-0000-0000-000000000001.jsonl",native="task-"+"a".repeat(59),revision="b".repeat(64),prefix=["self","tasks","--session",session];
 assert.deepEqual(invocation([...prefix,"list"]),{mode:"tasks",session,action:"list"});
 assert.deepEqual(invocation([...prefix,"launch","t1"]),{mode:"tasks",session,action:"launch",id:"t1"});
 for(const action of ["inspect"])assert.deepEqual(invocation([...prefix,action,native]),{mode:"tasks",session,action,id:native});
 for(const action of ["release","delete-archive"]){assert.deepEqual(invocation([...prefix,action,native,revision,"--confirm"]),{mode:"tasks",session,action,id:native,revision});assert.throws(()=>invocation([...prefix,action,native,revision]));}
 for(const args of [[...prefix,"stop",native],[...prefix,"launch","../project"],[...prefix,"inspect","other"],[...prefix,"release",native,revision,"--yes"],[...prefix,"list","extra"],["self","tasks","--session","../outside.jsonl","list"]])assert.throws(()=>invocation(args));
});

it("generic strict maintenance cannot bypass a task workspace registry",()=>{
 const native="task-"+"a".repeat(59),revision="b".repeat(64),archive=native+"."+revision;
 for(const id of [native,archive]){
  assert.equal((invocation(["self","sessions","inspect",id]) as any).id,id);
  for(const action of ["release","restore","delete-archive"]){
   const args=["self","sessions",action,id,revision,...(action==="delete-archive"?["--confirm-delete"]:[])];
   assert.throws(()=>invocation(args),/SEPIA_BOOTSTRAP_REFUSED/);
  }
 }
});

it("strict task commands accept GUI transcript names through the session mapping",()=>{
 for(const session of ["2026-12-13T21-00-00-000Z_11111111-2222-4333-8444-555555555555.jsonl","current.jsonl"]){
  assert.deepEqual(invocation(["self","tasks","--session",session,"list"]),{mode:"tasks",session,action:"list"});
 }
 for(const session of ["../outside.jsonl","/outside.jsonl","a/b.jsonl","a..b.jsonl","a\n.jsonl","a".repeat(161)+".jsonl"]){
  assert.throws(()=>invocation(["self","tasks","--session",session,"list"]),/SEPIA_BOOTSTRAP_REFUSED/);
 }
});

it("the host says why it refuses a session that is not there, and nothing else of it",()=>{
 assert.match(refusalText(new Error("SEPIA_CONTROLLER_ABSENT")),/^SEPIA_CONTROLLER_ABSENT: .+\n$/);
 // Any other text with it is not the code: the bare refusal, which names nothing.
 assert.equal(refusalText(new Error("SEPIA_CONTROLLER_ABSENT /private/path")),"SEPIA_BOOTSTRAP_REFUSED\n");
});
