import { spawnNativeSession } from "../../supervisor/native-session.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync, readdirSync, readFileSync, existsSync, unlinkSync, statSync, lstatSync, chmodSync } from "node:fs";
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
 const http=createServer((req,res)=>{assert.equal(req.headers.authorization,"Bearer "+key);assert.equal(req.headers["x-sepia-profile"],calls>=2?"SYNTHETIC_PROFILE":undefined);let body="";req.on("data",b=>body+=b);req.on("end",async()=>{const input=JSON.parse(body);assert.equal(input.model,calls===2||calls===3?"alternate":"main");const message=[...input.messages].reverse().find((m:any)=>m.role==="user");const prompt=typeof message?.content==="string"?message.content:message?.content?.filter((x:any)=>x.type==="text").map((x:any)=>x.text).join("");assert.equal(prompt,["public CLI","public resume","public GUI","GUI resume","public recovered"][calls]);calls++;await new Promise(yes=>setTimeout(yes,300));res.writeHead(200,{"content-type":"text/event-stream"});for(const [delta,finish_reason] of [[{role:"assistant",content:"public strict response"},null],[{},"stop"]])res.write(`data: ${JSON.stringify({id:"local",object:"chat.completion.chunk",created:1,model:"main",choices:[{index:0,delta,finish_reason}]})}\n\n`);res.end("data: [DONE]\n\n");});});
 http.listen(0,"127.0.0.1");await once(http,"listening");t.after(async()=>{http.closeAllConnections();await new Promise<void>(yes=>http.close(()=>yes()));});
 const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions",baseUrl:`http://127.0.0.1:${(http.address() as any).port}/v1`,reasoning:false,input:["text"],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 const config={version:1,cgroup:process.env.SEPIA_TEST_PUBLIC_AUTO==="1"?"auto":process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:["seed.txt"]}],provider:{model,credential:"fixture"}};
 writeFileSync(join(data,"sandbox.json"),JSON.stringify(config),{mode:0o600});writeFileSync(join(data,"agent/auth.json"),JSON.stringify({fixture:{type:"api_key",key}}),{mode:0o600});
 const start=(args:string[],cwd=project)=>{const child=spawn(binary,args,{cwd,env:{HOME:root,XDG_DATA_HOME:join(root,"data"),SEPIA_SANDBOX:"required",SEPIA_LANGUAGE:"en",NODE_OPTIONS:"--require /no/ambient/code.cjs",PATH:"/no/ambient/programs"},stdio:["ignore","pipe","pipe"]});let out="",err="";child.stdout!.on("data",b=>out+=b);child.stderr!.on("data",b=>err+=b);const done=once(child,"close");t.after(()=>child.kill("SIGKILL"));return {child,done,out:()=>out,err:()=>err};};
 const first=start(["--mode","json","-p","--","public CLI"]);const [exit]=await until(first.done,first.child);assert.equal(exit,0,first.err());assert.ok(first.out().includes("public strict response"),JSON.stringify({calls,stderr:first.err(),events:first.out().split("\n").filter(Boolean).map(line=>{try{const e=JSON.parse(line);return {type:e.type,error:e.error,role:e.message?.role,stop:e.message?.stopReason,reason:e.message?.errorMessage};}catch{return {type:"non-json"};}}).slice(-12)}));assert.doesNotMatch(first.out()+first.err(),new RegExp(key));assert.equal(calls,1);
 const slot=join(data,"sandbox-v1","slots",createHash("sha256").update(project).digest("hex"));const files=readdirSync(join(slot,"data"));assert.equal(files.length,1);const session=files[0]!;const before=readFileSync(join(slot,"data",session),"utf8");assert.match(before,/public CLI/);
 {const lines=first.out().split("\n");assert.equal(lines.at(-1),"");const result=JSON.parse(lines.at(-2)!);assert.deepEqual([result.type,result.status,result.exit,result.session],["sepia_result","completed",0,session]);assert.equal(first.out().split('"sepia_result"').length,2);}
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
 // A transcript the GUI created, by the name the GUI gives (the time, then a name nothing else has), is resumed by the strict print under that name: the record names it, the file keeps what it held, and the session keeps the model it was bound to.
 const guiSession=readdirSync(join(slot,"data")).find((name)=>name!==session)!;assert.match(guiSession,/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z_[0-9a-f-]{36}\.jsonl$/);const guiBefore=readFileSync(join(slot,"data",guiSession),"utf8");assert.match(guiBefore,/public GUI/);
 const resumed=start(["--mode","json","-p","--session",guiSession,"--","GUI resume"]);assert.equal((await until(resumed.done,resumed.child))[0],0,resumed.err());assert.equal(calls,4);
 assert.ok(resumed.out().includes("public strict response"),resumed.out().slice(-600));{const lines=resumed.out().split("\n");assert.equal(lines.at(-1),"");const result=JSON.parse(lines.at(-2)!);assert.deepEqual([result.type,result.status,result.exit,result.session],["sepia_result","completed",0,guiSession]);assert.equal(resumed.out().split('"sepia_result"').length,2);}
 assert.ok(readFileSync(join(slot,"data",guiSession),"utf8").startsWith(guiBefore));assert.match(readFileSync(join(slot,"data",guiSession),"utf8"),/GUI resume/);assert.deepEqual(readdirSync(join(slot,"data")).sort(),[session,guiSession].sort());assert.equal(existsSync(join(slot,"control/active")),false);
 // The session keeps its identifier and its file key: the header stands first, as it stood, and no other file was made for it.
 const guiAfter=readFileSync(join(slot,"data",guiSession),"utf8");assert.match(JSON.parse(guiBefore.split("\n")[0]!).id,/^[a-f0-9-]{36}$/);assert.equal(guiAfter.split("\n")[0],guiBefore.split("\n")[0]);
 // The resume appends one ordinary turn and nothing else: a user message, its answer, and no kind of record that neither this transcript nor an ordinary print resume ever held (no link carried over, no recall).
 const kinds=(text:string)=>text.split("\n").filter(Boolean).map(line=>{const e=JSON.parse(line);return e.type+(e.message?.role?":"+e.message.role:"");});
 const known=new Set([...kinds(guiBefore),...kinds(readFileSync(join(slot,"data",session),"utf8").slice(before.length))]);
 const added=kinds(guiAfter.slice(guiBefore.length));
 assert.equal(added.filter(kind=>kind==="message:user").length,1,JSON.stringify(added));assert.equal(added.filter(kind=>kind==="message:assistant").length,1,JSON.stringify(added));
 for(const kind of added)assert.ok(known.has(kind),"the print resume appended a kind of record it was not given: "+kind+" in "+JSON.stringify(added));
 // A word that is no transcript's name is not a print invocation the host recognises: the bare refusal and the carrier's, no record, no model call.
 for(const name of ["../escape.jsonl","a..b.jsonl","escape.jsonl\n","x".repeat(161)+".jsonl"]){
  const bad=start(["--mode","json","-p","--session",name,"--","escape"]);const [code]=await until(bad.done,bad.child);
  assert.equal(code,78,JSON.stringify({name,stderr:bad.err()}));assert.ok(bad.err().includes("SEPIA_BOOTSTRAP_REFUSED\n")&&bad.err().includes("Reason BOOTSTRAP_FAILED: "),JSON.stringify({name,stderr:bad.err()}));assert.doesNotMatch(bad.out(),/"sepia_result"/,name);
 }
 // The registry of the identities the host binds a session to: a refused resume binds none, so its bytes stand as they stood (compared, never printed).
 const bindings=join(data,"agent","sepia","session-model-bindings.json"),boundBefore=readFileSync(bindings);
 // A name that is no transcript of the project is refused, never made into a new session: pi opens a path that is not there as a new session, and a name mistyped or of another project would then start one and spend a call. So by a GUI's name and by a UUID's: one refused record naming the file asked for, the reason on the error output, no file made, no call, no identity bound.
 for(const absent of ["2026-12-19T09-00-00-000Z_00000000-0000-0000-0000-000000000000.jsonl","00000000-0000-4000-8000-000000000000.jsonl"]){
  const asked=start(["--mode","json","-p","--session",absent,"--","mistyped resume"]);const [code]=await until(asked.done,asked.child);
  assert.equal(code,78,asked.err());{const lines=asked.out().split("\n");assert.equal(lines.at(-1),"",asked.out());const result=JSON.parse(lines.at(-2)!);assert.deepEqual([result.type,result.status,result.exit,result.code,result.session],["sepia_result","refused",78,"SEPIA_CONTROLLER_ABSENT",absent]);assert.equal(asked.out().split('"sepia_result"').length,2);}
  assert.match(asked.err(),/^SEPIA_CONTROLLER_ABSENT: .+\n/m);assert.ok(asked.err().includes("Reason BOOTSTRAP_FAILED: ")&&!asked.err().includes(root),asked.err());assert.doesNotMatch(asked.out()+asked.err(),new RegExp(key));
 }
 assert.ok(readFileSync(bindings).equals(boundBefore),"a refused resume bound an identity to a transcript that is not there");
 assert.equal(calls,4);assert.deepEqual(readdirSync(join(slot,"data")).sort(),[session,guiSession].sort());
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
 const restored=start(["--mode","json","-p","--session",session,"--","public recovered"]);assert.equal((await until(restored.done,restored.child))[0],0,restored.err());assert.equal(calls,5);
 const vault=join(data,"sandbox-v1"),policy=JSON.parse(readFileSync(join(vault,"policy.json"),"utf8"));assert.equal(policy.Slots,8);
 for(let i=1;i<policy.Slots;i++){
  const child=spawnNativeSession(process.env.SEPIA_TEST_PUBLIC_CONTROLLER!,Buffer.from(JSON.stringify({Version:1,Operation:"provision",Vault:vault,Project:project,ID:"capacity_fixture_"+String(i).padStart(4,"0"),Selection:["seed.txt"],Policy:policy})));child.stdin.end();child.stdout.resume();child.stderr.resume();assert.equal((await until(once(child,"close"),child))[0],0);
 }
 const another=join(root,"another");mkdirSync(another,{mode:0o700});writeFileSync(join(another,"seed.txt"),"new project");config.projects.push({path:another,selection:["seed.txt"]});writeFileSync(join(data,"sandbox.json"),JSON.stringify(config),{mode:0o600});
 const capacity=start(["--mode","json","-p","--","capacity probe"],another);assert.equal((await until(capacity.done,capacity.child))[0],79,capacity.err());assert.match(capacity.err(),/SEPIA_CONTROLLER_CAPACITY/);assert.doesNotMatch(capacity.err(),/SEPIA_SANDBOX_UNAVAILABLE|SEPIA_BOOTSTRAP_/);assert.equal(readdirSync(join(vault,"slots")).length,8);assert.equal(calls,5);
 const refused=start(["--mode","json","-p","--no-session","escape"]);assert.notEqual((await until(refused.done,refused.child))[0],0);assert.equal(calls,5);
});
it('strict CLI resumes its semantic catalogue without rewriting the private generation',{timeout:180000},async t=>{
 if(!binary||!process.env.SEPIA_TEST_CGROUP){t.skip('requires strict release binary and owned cgroup');return;}
 const root=mkdtempSync(join(tmpdir(),'sepia-public-catalog-')),data=join(root,'data/sepia'),project=join(root,'project');for(const d of [project,join(data,'agent')])mkdirSync(d,{recursive:true,mode:0o700});
 writeFileSync(join(project,'style.css'),'body { color: red; }');writeFileSync(join(project,'data.json'),'{"value":42}');
 writeFileSync(join(project,'value.ts'),"import './style.css'; import data from './data.json'; export function catalogAnswer() { return 42; }\n");let rounds=0;const failures:string[]=[];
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
 writeFileSync(join(data,'sandbox.json'),JSON.stringify({version:1,cgroup:process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:['value.ts','style.css','data.json']}],provider:{model,credential:'fixture'}}),{mode:0o600});writeFileSync(join(data,'agent/auth.json'),JSON.stringify({fixture:{type:'api_key',key:'SYNTHETIC_CATALOG_KEY'}}),{mode:0o600});
 const start=async(session?:string)=>{const child=spawn(binary!,['--mode','json','-p',...(session?['--session',session]:[]),'--',session?'resume catalogue':'build catalogue'],{cwd:project,env:{HOME:root,XDG_DATA_HOME:join(root,'data'),SEPIA_SANDBOX:'required',SEPIA_LANGUAGE:'en',PATH:'/no/ambient/programs'},stdio:['ignore','pipe','pipe']});let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);t.after(()=>child.kill('SIGKILL'));assert.equal((await until(once(child,'close'),child))[0],0,err);assert.deepEqual(failures,[]);assert.match(out,/catalogue ready/);};
 await start();assert.equal(rounds,1);const folder=join(data,'agent/sepia/semantic-catalog-v1'),stamp=()=>readdirSync(folder).sort().map(n=>{const s=statSync(join(folder,n));return [n,s.ino,s.size,s.mtimeMs];}),before=stamp();assert.equal(before.length,1);
 const slot=join(data,'sandbox-v1/slots',createHash('sha256').update(project).digest('hex'));const [session]=readdirSync(join(slot,'data'));assert.ok(session);await start(session);assert.equal(rounds,2);assert.deepEqual(stamp(),before,'CLI resume rewrote catalogue instead of restoring it');
});

/** Every entry under root, by what a write would change; access times left out. */
function tree(root:string):string[]{
 const out:string[]=[];const walk=(dir:string)=>{for(const name of readdirSync(dir).sort()){const path=join(dir,name),s=lstatSync(path,{bigint:true});out.push(`${path} ${s.mode} ${s.size} ${s.ino} ${s.mtimeNs} ${s.ctimeNs} ${s.nlink}`);if(s.isDirectory())walk(path);}};walk(root);return out;
}
it("strict check names each pre-bootstrap refusal, writes nothing and matches the launch",{timeout:120000},async t=>{
 if(!binary){t.skip("requires strict release binary");return;}
 const root=mkdtempSync(join(tmpdir(),"sepia-strict-check-")),data=join(root,"data","sepia"),project=join(root,"project");
 mkdirSync(project,{recursive:true,mode:0o700});
 const env=(more:Record<string,string>={})=>({HOME:root,XDG_DATA_HOME:join(root,"data"),SEPIA_SANDBOX:"required",SEPIA_LANGUAGE:"en",PATH:"/no/ambient/programs",...more});
 const run=(args:string[],more:Record<string,string>={},cwd=project)=>{
  const before=tree(root);const r=spawnSync(binary!,args,{cwd,env:env(more),encoding:"utf8",timeout:60000});
  assert.deepEqual(tree(root),before,`${args.join(" ")} changed the data root or the project`);
  for(const text of [r.stdout,r.stderr])assert.ok(!text.includes(root),`a path was said: ${text}`);
  return r;
 };
 const check=(more:Record<string,string>={},cwd=project)=>{const r=run(["self","strict","check"],more,cwd);const lines=r.stdout.split("\n");assert.equal(lines.length,2,r.stdout);assert.equal(lines[1],"");const report=JSON.parse(lines[0]!);assert.equal(report.version,1);return {status:r.status,report,stderr:r.stderr,byId:Object.fromEntries(report.checks.map((c:any)=>[c.id,c]))};};
 const refusedAt=(r:ReturnType<typeof check>,id:string,code:string)=>{assert.equal(r.status,78,r.stderr);assert.deepEqual(r.byId[id],{id,status:"refused",code});const after=r.report.checks.slice(r.report.checks.findIndex((c:any)=>c.id===id)+1);assert.ok(after.every((c:any)=>c.status==="skip"&&c.code==="NOT_REACHED"),JSON.stringify(after));};
 // No data root yet.
 refusedAt(check(),"data_root","DATA_ROOT_MISSING");
 refusedAt(check({XDG_DATA_HOME:"relative/data"}),"data_root","DATA_ROOT_UNRESOLVED");
 mkdirSync(data,{recursive:true,mode:0o755});chmodSync(data,0o755);
 refusedAt(check(),"data_root","DATA_ROOT_NOT_PRIVATE");
 chmodSync(data,0o700);
 refusedAt(check({},"/proc"),"host_paths","PROJECT_HIDDEN");
 refusedAt(check(),"config","CONFIG_MISSING");
 const file=join(data,"sandbox.json");
 writeFileSync(file,"{}",{mode:0o644});chmodSync(file,0o644);
 refusedAt(check(),"config","CONFIG_NOT_PRIVATE");
 chmodSync(file,0o600);writeFileSync(file,Buffer.alloc((1<<20)+1,32));
 refusedAt(check(),"config","CONFIG_TOO_LARGE");
 writeFileSync(file,"not json");
 refusedAt(check(),"config_shape","CONFIG_SCHEMA");
 writeFileSync(file,JSON.stringify({version:1,cgroup:"auto",provider:{}}));
 refusedAt(check(),"config_shape","CONFIG_SCHEMA");
 // A file whose shape passes: what only a launch decides is skipped, and the check exits 0.
 writeFileSync(file,JSON.stringify({version:1,cgroup:"/sys/fs/cgroup/sepia-owned",projects:[],provider:{}}));
 let ok=check();assert.equal(ok.status,0,ok.stderr);
 assert.deepEqual(ok.report.checks.map((c:any)=>c.id+":"+c.status+":"+c.code),["data_root:ok:OK","project:ok:OK","host_paths:ok:OK","config:ok:OK","runtime_receipt:ok:OK","runtime_archive:skip:RUNTIME_ARCHIVE_AT_LAUNCH","config_shape:ok:OK","cgroup:skip:CGROUP_PATH_AT_LAUNCH","deployment:skip:DEPLOYMENT_AT_LAUNCH"]);
 assert.match(ok.stderr,/sepia strict check config: ok/);
 writeFileSync(file,JSON.stringify({version:1,cgroup:"auto",projects:[],provider:{}}));
 ok=check();assert.equal(ok.status,0,ok.stderr);assert.deepEqual(ok.byId.cgroup,{id:"cgroup",status:"skip",code:"CGROUP_AUTO_NOT_PROBED"});
 assert.match(check({SEPIA_LANGUAGE:"fr"}).stderr,/vérification stricte sepia config : ok/);
 // Only the exact words are a check; anything else after `self strict` is a launch's and refused there.
 writeFileSync(file,"not json");
 for(const words of [["self","strict","check","--now"],["self","strict"]]){const r=run(words);assert.equal(r.status,78,r.stderr);assert.equal(r.stdout,"");}
 // A launch refuses with the code its check names, before any bootstrap, bus or worker.
 let launch=run(["--mode","json","-p","--","x"]);assert.equal(launch.status,78);assert.match(launch.stderr,/^SEPIA_SANDBOX_UNAVAILABLE: .*Reason CONFIG_SCHEMA: /);assert.doesNotMatch(launch.stderr,/SEPIA_BOOTSTRAP_/);
 writeFileSync(file,JSON.stringify({version:1,cgroup:"auto",provider:{}}));
 launch=run(["--mode","json","-p","--","x"]);assert.equal(launch.status,78);assert.match(launch.stderr,/Reason CONFIG_SCHEMA: /);
 unlinkSync(file);
 launch=run(["--mode","json","-p","--","x"]);assert.equal(launch.status,78);assert.match(launch.stderr,/Reason CONFIG_MISSING: /);
 launch=run(["self","gui"],{SEPIA_LANGUAGE:"fr"});assert.equal(launch.status,78);assert.match(launch.stderr,/^SEPIA_SANDBOX_UNAVAILABLE : .*Motif CONFIG_MISSING : /);
 // Past the preflight the authenticated host judges the schema, and names its own code.
 if(process.env.SEPIA_TEST_CGROUP){
  writeFileSync(file,JSON.stringify({version:1,cgroup:"/sys/fs/cgroup/sepia-owned",projects:[{path:"/elsewhere-project",selection:[]}],provider:{model:{provider:"fixture",id:"main"},credential:"fixture"}}),{mode:0o600});
  const host=spawnSync(binary!,["--mode","json","-p","--","x"],{cwd:project,env:env(),encoding:"utf8",timeout:60000});
  assert.equal(host.status,78,host.stderr);assert.match(host.stderr,/SEPIA_BOOTSTRAP_REFUSED: CONFIG_PROJECT_NOT_LISTED\n/);assert.match(host.stderr,/Reason BOOTSTRAP_FAILED: /);assert.ok(!host.stderr.includes(root));
  // The host recognised a print invocation: it ended with its one refused record.
  const record=JSON.parse(host.stdout.trim().split("\n").at(-1)!);assert.deepEqual([record.type,record.status,record.exit,record.code],["sepia_result","refused",78,"CONFIG_PROJECT_NOT_LISTED"]);
 }
});

it("strict CLI ends with one headless result and its exit status",{timeout:300000},async t=>{
 if(!binary||!process.env.SEPIA_TEST_CGROUP){t.skip("requires strict release binary and owned cgroup");return;}
 const root=mkdtempSync(join(tmpdir(),"sepia-public-headless-")),data=join(root,"data","sepia"),project=join(root,"project"),second=join(root,"second");
 for(const dir of [data,join(data,"agent"),project,second])mkdirSync(dir,{recursive:true,mode:0o700});for(const dir of [project,second])writeFileSync(join(dir,"seed.txt"),"seed");
 let held:(()=>void)|undefined;let slowSeen=0;
 const chunk=(delta:object,finish_reason:string|null)=>`data: ${JSON.stringify({id:"local",object:"chat.completion.chunk",created:1,model:"main",choices:[{index:0,delta,finish_reason}]})}\n\n`;
 const http=createServer((req,res)=>{let body="";req.on("data",b=>body+=b);req.on("end",()=>{
  const input=JSON.parse(body),message=[...input.messages].reverse().find((m:any)=>m.role==="user");
  const prompt=typeof message?.content==="string"?message.content:message?.content?.filter((x:any)=>x.type==="text").map((x:any)=>x.text).join("");
  const answered=input.messages.at(-1)?.role==="tool";
  if(prompt==="model error probe"){res.writeHead(400,{"content-type":"application/json"});res.end(JSON.stringify({error:{message:"synthetic refusal",type:"invalid_request_error"}}));return;}
  if(prompt==="slow probe"){slowSeen++;held=()=>res.destroy();return;}
  res.writeHead(200,{"content-type":"text/event-stream"});
  if(prompt==="blocked probe"&&!answered){res.write(chunk({role:"assistant",tool_calls:[{index:0,id:"call_write",type:"function",function:{name:"write",arguments:JSON.stringify({path:"made.txt",content:"x"})}}]},null));res.write(chunk({},"tool_calls"));}
  else{res.write(chunk({role:"assistant",content:"done"},null));res.write(chunk({},"stop"));}
  res.end("data: [DONE]\n\n");
 });});
 http.listen(0,"127.0.0.1");await once(http,"listening");t.after(async()=>{held?.();http.closeAllConnections();await new Promise<void>(yes=>http.close(()=>yes()));});
 const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions",baseUrl:`http://127.0.0.1:${(http.address() as any).port}/v1`,reasoning:false,input:["text"],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 writeFileSync(join(data,"sandbox.json"),JSON.stringify({version:1,cgroup:process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:["seed.txt"]},{path:second,selection:["seed.txt"]}],provider:{model,credential:"fixture"}}),{mode:0o600});
 writeFileSync(join(data,"agent/auth.json"),JSON.stringify({fixture:{type:"api_key",key:"SYNTHETIC_HEADLESS_KEY"}}),{mode:0o600});
 const start=(prompt:string,cwd=project)=>{const child=spawn(binary!,["--mode","json","-p","--",prompt],{cwd,env:{HOME:root,XDG_DATA_HOME:join(root,"data"),SEPIA_SANDBOX:"required",SEPIA_LANGUAGE:"en",PATH:"/no/ambient/programs"},stdio:["ignore","pipe","pipe"]});let out="",err="";child.stdout!.on("data",b=>out+=b);child.stderr!.on("data",b=>err+=b);const done=once(child,"close");t.after(()=>child.kill("SIGKILL"));return {child,done,out:()=>out,err:()=>err};};
 const last=(out:string)=>{const lines=out.split("\n");assert.equal(lines.at(-1),"",out.slice(-400));assert.equal(out.split('"sepia_result"').length,2,"one trailing result");return JSON.parse(lines.at(-2)!);};
 for(const [prompt,exit,status] of [["model error probe",1,"model_error"],["blocked probe",2,"blocked"]] as const){
  const run=start(prompt);const [code]=await until(run.done,run.child);
  const result=last(run.out());assert.equal(result.status,status,JSON.stringify(result));assert.equal(result.exit,exit);
  assert.doesNotMatch(run.err(),/SEPIA_SANDBOX_UNAVAILABLE|SEPIA_BOOTSTRAP_/);
  // Qualify the application result before its status: a bootstrap refusal is no mutation witness.
  assert.equal(code,exit,"strict process exit after validated "+status+" result");
 }
 assert.equal(existsSync(join(project,"made.txt")),false,"a blocked write reached the original project");
 // Each interruption in a slot of its own: an interrupted run's slot is not reused here.
 for(const [signal,exit,cwd] of [["SIGINT",130,project],["SIGTERM",143,second]] as const){
  const before=slowSeen;const run=start("slow probe",cwd);
  await until((async()=>{for(let i=0;i<1600;i++){if(slowSeen>before)return;if(run.child.exitCode!==null)throw new Error(run.err());await new Promise(yes=>setTimeout(yes,25));}throw new Error("the slow request never came");})(),run.child);
  run.child.kill(signal);const [code]=await until(run.done,run.child);assert.equal(code,exit,run.err());
  // The host is told SIGTERM by its init whatever reached the carrier: the carrier's own status is the signal's.
  assert.equal(last(run.out()).status,"interrupted");held?.();held=undefined;
 }
});
