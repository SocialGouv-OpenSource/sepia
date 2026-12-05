import assert from "node:assert/strict";
import { it } from "node:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
let binary=process.env.SEPIA_TEST_PUBLIC_CARRIER;
if(process.env.SEPIA_TEST_REBUILD_PUBLIC==="1"){
 const target=join(mkdtempSync(join(tmpdir(),"sepia-public-carrier-")),"sepia");
 const built=spawnSync("go",["build","-C",fileURLToPath(new URL("../../carrier",import.meta.url)),"-tags","sepia_strict","-o",target,"."],{encoding:"utf8",timeout:60000});assert.equal(built.status,0,built.stderr);binary=target;
}
async function until<T>(p:Promise<T>,child?:ChildProcess):Promise<T>{let timer:ReturnType<typeof setTimeout>;try{return await Promise.race([p,new Promise<T>((_,no)=>{timer=setTimeout(()=>{child?.kill("SIGKILL");no(new Error("public bootstrap deadline"));},45000);})]);}finally{clearTimeout(timer!);}}
it("authenticated public launcher runs strict CLI, resumes it, and serves its GUI catalog",{timeout:180000},async t=>{
 if(!binary||!process.env.SEPIA_TEST_CGROUP){t.skip("requires strict release binary and owned cgroup");return;}
 const root=mkdtempSync(join(tmpdir(),"sepia-public-")),data=join(root,"data","sepia"),project=join(root,"project");
 for(const dir of [data,join(data,"agent"),project])mkdirSync(dir,{recursive:true,mode:0o700});
 writeFileSync(join(project,"seed.txt"),"selected initial workspace");writeFileSync(join(project,"unselected.txt"),"must not be projected");
 const key="SYNTHETIC_PUBLIC_PROVIDER_KEY";let calls=0;
 const http=createServer((req,res)=>{assert.equal(req.headers.authorization,"Bearer "+key);let body="";req.on("data",b=>body+=b);req.on("end",()=>{const input=JSON.parse(body);assert.equal(input.model,"main");const message=[...input.messages].reverse().find((m:any)=>m.role==="user");const prompt=typeof message?.content==="string"?message.content:message?.content?.filter((x:any)=>x.type==="text").map((x:any)=>x.text).join("");assert.equal(prompt,["public CLI","public resume","public GUI"][calls]);calls++;res.writeHead(200,{"content-type":"text/event-stream"});for(const [delta,finish_reason] of [[{role:"assistant",content:"public strict response"},null],[{},"stop"]])res.write(`data: ${JSON.stringify({id:"local",object:"chat.completion.chunk",created:1,model:"main",choices:[{index:0,delta,finish_reason}]})}\n\n`);res.end("data: [DONE]\n\n");});});
 http.listen(0,"127.0.0.1");await once(http,"listening");t.after(async()=>{http.closeAllConnections();await new Promise<void>(yes=>http.close(()=>yes()));});
 const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions",baseUrl:`http://127.0.0.1:${(http.address() as any).port}/v1`,reasoning:false,input:["text"],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 const config={version:1,cgroup:process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:["seed.txt"]}],provider:{model,credential:"fixture"}};
 writeFileSync(join(data,"sandbox.json"),JSON.stringify(config),{mode:0o600});writeFileSync(join(data,"agent/auth.json"),JSON.stringify({fixture:{type:"api_key",key}}),{mode:0o600});
 const start=(args:string[])=>{const child=spawn(binary,args,{cwd:project,env:{HOME:root,XDG_DATA_HOME:join(root,"data"),SEPIA_SANDBOX:"required",SEPIA_LANGUAGE:"en",NODE_OPTIONS:"--require /no/ambient/code.cjs",PATH:"/no/ambient/programs"},stdio:["ignore","pipe","pipe"]});let out="",err="";child.stdout!.on("data",b=>out+=b);child.stderr!.on("data",b=>err+=b);const done=once(child,"close");t.after(()=>child.kill("SIGKILL"));return {child,done,out:()=>out,err:()=>err};};
 const first=start(["--mode","json","-p","--","public CLI"]);const [exit]=await until(first.done,first.child);assert.equal(exit,0,first.err());assert.ok(first.out().includes("public strict response"),JSON.stringify({calls,stderr:first.err(),events:first.out().split("\n").filter(Boolean).map(line=>{try{const e=JSON.parse(line);return {type:e.type,error:e.error,role:e.message?.role,stop:e.message?.stopReason,reason:e.message?.errorMessage};}catch{return {type:"non-json"};}}).slice(-12)}));assert.doesNotMatch(first.out()+first.err(),new RegExp(key));assert.equal(calls,1);
 const slot=join(data,"sandbox-v1","slots",createHash("sha256").update(project).digest("hex"));const files=readdirSync(join(slot,"data"));assert.equal(files.length,1);const session=files[0]!;const before=readFileSync(join(slot,"data",session),"utf8");assert.match(before,/public CLI/);
 assert.equal(readFileSync(join(slot,"control/workspace/current/seed.txt"),"utf8"),"selected initial workspace");assert.equal(existsSync(join(slot,"control/workspace/current/unselected.txt")),false);assert.equal(existsSync(join(slot,"control/active")),false);
 const next=start(["--mode","json","-p","--session",session,"--","public resume"]);assert.equal((await until(next.done,next.child))[0],0,next.err());assert.ok(readFileSync(join(slot,"data",session),"utf8").startsWith(before));assert.equal(calls,2);
 const gui=start(["self","gui"]);const url=await until((async()=>{for(let i=0;i<800;i++){const found=gui.out().match(/http:\/\/127\.0\.0\.1:\d+\/#[-_A-Za-z0-9]+/);if(found)return new URL(found[0]);if(gui.child.exitCode!==null)throw new Error(gui.err());await new Promise(yes=>setTimeout(yes,25));}throw new Error("GUI did not announce");})(),gui.child);
 const post=async(route:string,body:any,guiKey?:string)=>{const response=await fetch(url.origin+"/api/"+route,{method:"POST",headers:{Origin:url.origin,"Content-Type":"application/json",...(guiKey?{"X-Sepia-Key":guiKey}:{})},body:JSON.stringify(body)});return {status:response.status,body:await response.json() as any};};
 const login=await post("key",{code:url.hash.slice(1)});assert.equal(login.status,200);const guiKey=login.body.key;const catalog=await post("sessions",{},guiKey);assert.equal(catalog.status,200);assert.equal(catalog.body.groups.flatMap((g:any)=>g.sessions).length,1);
 const made=await post("new",{path:project},guiKey);assert.equal(made.status,201,JSON.stringify(made.body));const busy=await post("new",{path:project},guiKey);assert.notEqual(busy.status,201,"second live worker admitted");
 const sent=await post("command",{thread:made.body.id,command:{type:"prompt",message:"public GUI"}},guiKey);assert.equal(sent.status,200,JSON.stringify(sent.body));
 for(let i=0;i<400;i++){const state=await post("command",{thread:made.body.id,command:{type:"get_state"}},guiKey);if(state.body.data?.isStreaming===false&&calls===3)break;await new Promise(yes=>setTimeout(yes,25));}assert.equal(calls,3,"busy admission revoked first worker broker");
 assert.equal((await post("end",{thread:made.body.id},guiKey)).status,200);gui.child.kill("SIGTERM");await until(gui.done,gui.child);assert.equal(existsSync(join(slot,"control/active")),false);
 const refused=start(["--mode","json","-p","--no-session","escape"]);assert.notEqual((await until(refused.done,refused.child))[0],0);assert.equal(calls,3);
});
