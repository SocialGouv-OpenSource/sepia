import { spawnNativeSession } from "../../supervisor/native-session.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync, readdirSync, readFileSync, existsSync, unlinkSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
let binary=process.env.SEPIA_TEST_PUBLIC_CARRIER;
if(process.env.SEPIA_TEST_REBUILD_PUBLIC==="1"){
 const target=join(mkdtempSync(join(tmpdir(),"sepia-public-carrier-")),"sepia");
 const bootstrap=spawnSync("go",["build","-C",fileURLToPath(new URL("../../carrier",import.meta.url)),"-o","payload/public-bootstrap","./cmd/public-bootstrap"],{encoding:"utf8",timeout:60000});assert.equal(bootstrap.status,0,bootstrap.stderr);
 const built=spawnSync("go",["build","-C",fileURLToPath(new URL("../../carrier",import.meta.url)),"-tags","sepia_strict","-o",target,"."],{encoding:"utf8",timeout:60000});assert.equal(built.status,0,built.stderr);binary=target;
}
async function until<T>(p:Promise<T>,child?:ChildProcess):Promise<T>{let timer:ReturnType<typeof setTimeout>;try{return await Promise.race([p,new Promise<T>((_,no)=>{timer=setTimeout(()=>{child?.kill("SIGKILL");no(new Error("public bootstrap deadline"));},45000);})]);}finally{clearTimeout(timer!);}}
it("authenticated public launcher runs strict CLI, resumes it, and serves its GUI catalog",{timeout:300000},async t=>{
 if(!binary||!process.env.SEPIA_TEST_CGROUP||!process.env.SEPIA_TEST_PUBLIC_CONTROLLER){t.skip("requires strict release binary, native controller and owned cgroup");return;}
 const root=mkdtempSync(join(tmpdir(),"sepia-public-")),data=join(root,"data","sepia"),project=join(root,"project");
 for(const dir of [data,join(data,"agent"),project])mkdirSync(dir,{recursive:true,mode:0o700});
 writeFileSync(join(project,"seed.txt"),"selected initial workspace");writeFileSync(join(project,"unselected.txt"),"must not be projected");
 const key="SYNTHETIC_PUBLIC_PROVIDER_KEY";let calls=0;
 const http=createServer((req,res)=>{assert.equal(req.headers.authorization,"Bearer "+key);assert.equal(req.headers["x-sepia-profile"],calls>=2?"SYNTHETIC_PROFILE":undefined);let body="";req.on("data",b=>body+=b);req.on("end",async()=>{const input=JSON.parse(body);assert.equal(input.model,calls===2?"alternate":"main");const message=[...input.messages].reverse().find((m:any)=>m.role==="user");const prompt=typeof message?.content==="string"?message.content:message?.content?.filter((x:any)=>x.type==="text").map((x:any)=>x.text).join("");assert.equal(prompt,["public CLI","public resume","public GUI","public recovered"][calls]);calls++;await new Promise(yes=>setTimeout(yes,300));res.writeHead(200,{"content-type":"text/event-stream"});for(const [delta,finish_reason] of [[{role:"assistant",content:"public strict response"},null],[{},"stop"]])res.write(`data: ${JSON.stringify({id:"local",object:"chat.completion.chunk",created:1,model:"main",choices:[{index:0,delta,finish_reason}]})}\n\n`);res.end("data: [DONE]\n\n");});});
 http.listen(0,"127.0.0.1");await once(http,"listening");t.after(async()=>{http.closeAllConnections();await new Promise<void>(yes=>http.close(()=>yes()));});
 const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions",baseUrl:`http://127.0.0.1:${(http.address() as any).port}/v1`,reasoning:false,input:["text"],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 const config={version:1,cgroup:process.env.SEPIA_TEST_PUBLIC_AUTO==="1"?"auto":process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:["seed.txt"]}],provider:{model,credential:"fixture"}};
 writeFileSync(join(data,"sandbox.json"),JSON.stringify(config),{mode:0o600});writeFileSync(join(data,"agent/auth.json"),JSON.stringify({fixture:{type:"api_key",key}}),{mode:0o600});
 const start=(args:string[])=>{const child=spawn(binary,args,{cwd:project,env:{HOME:root,XDG_DATA_HOME:join(root,"data"),SEPIA_SANDBOX:"required",SEPIA_LANGUAGE:"en",NODE_OPTIONS:"--require /no/ambient/code.cjs",PATH:"/no/ambient/programs"},stdio:["ignore","pipe","pipe"]});let out="",err="";child.stdout!.on("data",b=>out+=b);child.stderr!.on("data",b=>err+=b);const done=once(child,"close");t.after(()=>child.kill("SIGKILL"));return {child,done,out:()=>out,err:()=>err};};
 const first=start(["--mode","json","-p","--","public CLI"]);const [exit]=await until(first.done,first.child);assert.equal(exit,0,first.err());assert.ok(first.out().includes("public strict response"),JSON.stringify({calls,stderr:first.err(),events:first.out().split("\n").filter(Boolean).map(line=>{try{const e=JSON.parse(line);return {type:e.type,error:e.error,role:e.message?.role,stop:e.message?.stopReason,reason:e.message?.errorMessage};}catch{return {type:"non-json"};}}).slice(-12)}));assert.doesNotMatch(first.out()+first.err(),new RegExp(key));assert.equal(calls,1);
 const slot=join(data,"sandbox-v1","slots",createHash("sha256").update(project).digest("hex"));const files=readdirSync(join(slot,"data"));assert.equal(files.length,1);const session=files[0]!;const before=readFileSync(join(slot,"data",session),"utf8");assert.match(before,/public CLI/);
 assert.equal(readFileSync(join(slot,"control/workspace/current/seed.txt"),"utf8"),"selected initial workspace");assert.equal(existsSync(join(slot,"control/workspace/current/unselected.txt")),false);assert.equal(existsSync(join(slot,"control/active")),false);
 const next=start(["--mode","json","-p","--session",session,"--","public resume"]);assert.equal((await until(next.done,next.child))[0],0,next.err());assert.ok(readFileSync(join(slot,"data",session),"utf8").startsWith(before));assert.equal(calls,2);
 const setupAuth=readFileSync(join(data,"agent/auth.json"));unlinkSync(join(data,"agent/auth.json"));
 const gui=start(["self","gui"]);const url=await until((async()=>{for(let i=0;i<800;i++){const found=gui.out().match(/http:\/\/127\.0\.0\.1:\d+\/#[-_A-Za-z0-9]+/);if(found)return new URL(found[0]);if(gui.child.exitCode!==null)throw new Error(gui.err());await new Promise(yes=>setTimeout(yes,25));}throw new Error("GUI did not announce");})(),gui.child);
 const post=async(route:string,body:any,guiKey?:string)=>{const response=await fetch(url.origin+"/api/"+route,{method:"POST",headers:{Origin:url.origin,"Content-Type":"application/json",...(guiKey?{"X-Sepia-Key":guiKey}:{})},body:JSON.stringify(body)});return {status:response.status,body:await response.json() as any};};
 const login=await post("key",{code:url.hash.slice(1)});assert.equal(login.status,200);writeFileSync(join(data,"agent/auth.json"),setupAuth,{mode:0o600});const guiKey=login.body.key;const catalog=await post("sessions",{},guiKey);assert.equal(catalog.status,200);assert.equal(catalog.body.groups.flatMap((g:any)=>g.sessions).length,1);
 writeFileSync(join(data,"agent/models.json"),JSON.stringify({providers:{fixture:{api:model.api,baseUrl:model.baseUrl,headers:{"X-Sepia-Profile":"SYNTHETIC_PROVIDER"},models:[{...model,id:"main",headers:{"x-sepia-profile":"SYNTHETIC_PROFILE"}},{...model,id:"alternate",headers:{"x-sepia-profile":"SYNTHETIC_PROFILE"}}]}}}));
 const profile=await post("profiles/save",{fields:{name:"Strict profile",provider:"fixture",model:"alternate",thinking:"off",classifier:"fixture/main"}},guiKey);assert.equal(profile.status,200,JSON.stringify(profile.body));
 const made=await post("new",{path:project,profileId:profile.body.id},guiKey);assert.equal(made.status,201,JSON.stringify(made.body));const ready=await post("command",{thread:made.body.id,command:{type:"get_state"}},guiKey);assert.equal(ready.body.data?.model?.provider,"fixture",JSON.stringify(ready.body));assert.equal(ready.body.data?.model?.id,"alternate");assert.doesNotMatch(JSON.stringify(ready.body),/SYNTHETIC_PROFILE|SYNTHETIC_PROVIDER/);const grants=await post("grants/list",{thread:made.body.id},guiKey);assert.equal(grants.status,200,JSON.stringify(grants.body));assert.deepEqual(grants.body.grants,[]);const busy=await post("new",{path:project},guiKey);assert.equal(busy.status,409,JSON.stringify(busy.body));assert.equal(busy.body.error,"sandbox.busy");
 const busyCLI=start(["--mode","json","-p","--","busy probe"]);assert.equal((await until(busyCLI.done,busyCLI.child))[0],80,busyCLI.err());assert.match(busyCLI.err(),/SEPIA_CONTROLLER_BUSY/);assert.doesNotMatch(busyCLI.err(),/SEPIA_SANDBOX_UNAVAILABLE|SEPIA_BOOTSTRAP_/);
 const inventory=start(["self","sessions","list"]);assert.equal((await until(inventory.done,inventory.child))[0],0,inventory.err());assert.equal(JSON.parse(inventory.out()).reservations[0].state,"busy");
 const sent=await post("command",{thread:made.body.id,command:{type:"prompt",message:"public GUI"}},guiKey);assert.equal(sent.status,200,JSON.stringify(sent.body));
 for(let i=0;i<400;i++){const state=await post("command",{thread:made.body.id,command:{type:"get_state"}},guiKey);if(state.body.data?.isStreaming===false&&calls===3)break;await new Promise(yes=>setTimeout(yes,25));}assert.equal(calls,3,"busy admission revoked first worker broker");
 assert.equal((await post("end",{thread:made.body.id},guiKey)).status,200);gui.child.kill("SIGTERM");await until(gui.done,gui.child);assert.equal(existsSync(join(slot,"control/active")),false);
 const pending=join(slot,"data/.pending-transcript");writeFileSync(pending,"synthetic interrupted staging",{mode:0o600});const saved=readFileSync(join(slot,"data",session));
 const recovery=start(["--mode","json","-p","--","recovery probe"]);assert.equal((await until(recovery.done,recovery.child))[0],81,recovery.err());assert.match(recovery.err(),/SEPIA_CONTROLLER_RECOVERY/);assert.doesNotMatch(recovery.err(),/SEPIA_SANDBOX_UNAVAILABLE|SEPIA_BOOTSTRAP_/);assert.equal(readFileSync(pending,"utf8"),"synthetic interrupted staging");assert.deepEqual(readFileSync(join(slot,"data",session)),saved);
 const id=createHash("sha256").update(project).digest("hex");
 const maintenance=async(args:string[])=>{const run=start(["self","sessions",...args]);assert.equal((await until(run.done,run.child))[0],0,run.err());return JSON.parse(run.out());};
 // Maintenance remains usable when provider credentials are absent.
 const authPath=join(data,"agent/auth.json"),authBytes=readFileSync(authPath);unlinkSync(authPath);
 const inspected=await maintenance(["inspect",id]);assert.equal(inspected.reservations[0].state,"recovery");
 const stale=start(["self","sessions","release",id,"0".repeat(64)]);assert.equal((await until(stale.done,stale.child))[0],82,stale.err());assert.match(stale.err(),/SEPIA_CONTROLLER_CHANGED/);assert.doesNotMatch(stale.err(),/SEPIA_SANDBOX_UNAVAILABLE|SEPIA_BOOTSTRAP_/);assert.equal(existsSync(slot),true);
 const released=await maintenance(["release",id,inspected.reservations[0].revision]);assert.equal(existsSync(slot),false);const archived=join(data,"sandbox-v1/archives",released.archive);
 assert.equal(readFileSync(join(archived,"data/.pending-transcript"),"utf8"),"synthetic interrupted staging");
 const archive=await maintenance(["inspect",released.archive]);await maintenance(["restore",released.archive,archive.reservations[0].revision]);
 assert.equal(existsSync(pending),false);assert.deepEqual(readFileSync(join(slot,"data",session)),saved);assert.equal(readFileSync(join(archived,"data/.pending-transcript"),"utf8"),"synthetic interrupted staging");
 await maintenance(["delete-archive",released.archive,archive.reservations[0].revision,"--confirm-delete"]);assert.equal(existsSync(archived),false);writeFileSync(authPath,authBytes,{mode:0o600});
 const restored=start(["--mode","json","-p","--session",session,"--","public recovered"]);assert.equal((await until(restored.done,restored.child))[0],0,restored.err());assert.equal(calls,4);
 const vault=join(data,"sandbox-v1"),policy=JSON.parse(readFileSync(join(vault,"policy.json"),"utf8"));assert.equal(policy.Slots,8);
 for(let i=1;i<policy.Slots;i++){
  const child=spawnNativeSession(process.env.SEPIA_TEST_PUBLIC_CONTROLLER!,Buffer.from(JSON.stringify({Version:1,Operation:"provision",Vault:vault,Project:project,ID:"capacity_fixture_"+String(i).padStart(4,"0"),Selection:["seed.txt"],Policy:policy})));child.stdin.end();child.stdout.resume();child.stderr.resume();assert.equal((await until(once(child,"close"),child))[0],0);
 }
 const another=join(root,"another");mkdirSync(another,{mode:0o700});writeFileSync(join(another,"seed.txt"),"new project");config.projects.push({path:another,selection:["seed.txt"]});writeFileSync(join(data,"sandbox.json"),JSON.stringify(config),{mode:0o600});
 const capacity=start(["--mode","json","-p","--","capacity probe"]);assert.equal((await until(capacity.done,capacity.child))[0],79,capacity.err());assert.match(capacity.err(),/SEPIA_CONTROLLER_CAPACITY/);assert.doesNotMatch(capacity.err(),/SEPIA_SANDBOX_UNAVAILABLE|SEPIA_BOOTSTRAP_/);assert.equal(readdirSync(join(vault,"slots")).length,8);assert.equal(calls,4);
 const refused=start(["--mode","json","-p","--no-session","escape"]);assert.notEqual((await until(refused.done,refused.child))[0],0);assert.equal(calls,4);
});
it('strict CLI resumes its semantic catalogue without rewriting the private generation',{timeout:180000},async t=>{
 if(!binary||!process.env.SEPIA_TEST_CGROUP){t.skip('requires strict release binary and owned cgroup');return;}
 const root=mkdtempSync(join(tmpdir(),'sepia-public-catalog-')),data=join(root,'data/sepia'),project=join(root,'project');for(const d of [project,join(data,'agent')])mkdirSync(d,{recursive:true,mode:0o700});
 writeFileSync(join(project,'value.ts'),'export function catalogAnswer() { return 42; }\n');let rounds=0;const failures:string[]=[];
 const http=createServer((req,res)=>{let raw='';req.on('data',data=>raw+=data);req.on('end',()=>{try{
  assert.equal(req.headers.authorization,'Bearer SYNTHETIC_CATALOG_KEY');const body=JSON.parse(raw),prompt=[...body.messages].reverse().find((m:any)=>m.role==='user'),at=body.messages.indexOf(prompt),last=[...body.messages.slice(at+1)].reverse().find((m:any)=>m.role==='tool');let tool:any,text='';
  if(!last)tool={name:'lsp',arguments:{action:'index'}};
  else{const rawText=typeof last.content==='string'?last.content:last.content.map((c:any)=>c.text??'').join('');const value=JSON.parse(rawText);
   if(value.complete===false){assert.equal(typeof value.cursor,'string');tool={name:'lsp',arguments:{action:'index',cursor:value.cursor}};}
   else if(value.complete===true){assert.equal(value.files,1);tool={name:'lsp',arguments:{action:'indexed_symbols',query:'catalogAnswer'}};}
   else{assert.equal(value.total,1);assert.equal(value.symbols[0].name,'catalogAnswer');text='catalogue ready';rounds++;}
  }
  const delta=tool?{role:'assistant',tool_calls:[{index:0,id:'call_catalog',type:'function',function:{name:tool.name,arguments:JSON.stringify(tool.arguments)}}]}:{role:'assistant',content:text};
  res.writeHead(200,{'content-type':'text/event-stream'});for(const [d,finish] of [[delta,null],[{},tool?'tool_calls':'stop']])res.write('data: '+JSON.stringify({id:'local',object:'chat.completion.chunk',created:1,model:'main',choices:[{index:0,delta:d,finish_reason:finish}]})+'\n\n');res.end('data: [DONE]\n\n');
 }catch(error){failures.push(String(error));res.writeHead(500);res.end('synthetic catalogue test failed');}});});http.listen(0,'127.0.0.1');await once(http,'listening');t.after(async()=>{http.closeAllConnections();await new Promise<void>(yes=>http.close(()=>yes()));});
 const model={provider:'fixture',id:'main',name:'Fixture',api:'openai-completions',baseUrl:`http://127.0.0.1:${(http.address() as any).port}/v1`,reasoning:false,input:['text'],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 writeFileSync(join(data,'sandbox.json'),JSON.stringify({version:1,cgroup:process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:['value.ts']}],provider:{model,credential:'fixture'}}),{mode:0o600});writeFileSync(join(data,'agent/auth.json'),JSON.stringify({fixture:{type:'api_key',key:'SYNTHETIC_CATALOG_KEY'}}),{mode:0o600});
 const start=async(session?:string)=>{const child=spawn(binary!,['--mode','json','-p',...(session?['--session',session]:[]),'--',session?'resume catalogue':'build catalogue'],{cwd:project,env:{HOME:root,XDG_DATA_HOME:join(root,'data'),SEPIA_SANDBOX:'required',SEPIA_LANGUAGE:'en',PATH:'/no/ambient/programs'},stdio:['ignore','pipe','pipe']});let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);t.after(()=>child.kill('SIGKILL'));assert.equal((await until(once(child,'close'),child))[0],0,err);assert.deepEqual(failures,[]);assert.match(out,/catalogue ready/);};
 await start();assert.equal(rounds,1);const folder=join(data,'agent/sepia/semantic-catalog-v1'),stamp=()=>readdirSync(folder).sort().map(n=>{const s=statSync(join(folder,n));return [n,s.ino,s.size,s.mtimeMs];}),before=stamp();assert.equal(before.length,1);
 const slot=join(data,'sandbox-v1/slots',createHash('sha256').update(project).digest('hex'));const [session]=readdirSync(join(slot,'data'));assert.ok(session);await start(session);assert.equal(rounds,2);assert.deepEqual(stamp(),before,'CLI resume rewrote catalogue instead of restoring it');
});
