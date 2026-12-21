import { ThreadChild } from "../gui/child.ts";
import { GuiError } from "../gui/protocol.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync, chmodSync, existsSync, mkdirSync, symlinkSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { SessionController, type NativeRequest, type SessionAuthority } from "../supervisor/session-controller.ts";
import { spawnNativeSession, nativeFailure, SessionFailure, sessionDiagnostic } from "../supervisor/native-session.ts";
import { startControllerCLI } from "../supervisor/cli-start.ts";
import { publicStart } from "../supervisor/public-start.ts";
import { HeadlessTrailer } from "../supervisor/headless-result.ts";
import { Writable } from "node:stream";
import { holdSession } from "../gui/sessions.ts";
import { SessionPaths } from "../gui/session-paths.ts";
function helper(tail:string){const root=mkdtempSync(join(tmpdir(),"controller-unit-"));const file=join(root,"controller.mjs");writeFileSync(file,`#!${process.execPath}
import * as fs from 'node:fs';import {spawn} from 'node:child_process';const r=JSON.parse(fs.readFileSync(3,'utf8'));${tail}
`);chmodSync(file,0o700);return file;}
const binding=`JSON.stringify({version:1,id:r.ID,project:r.Project,sessions:r.Vault+'/slots/'+r.ID+'/data'})`;
function input():NativeRequest{return {Version:1,Vault:"/prepared/vault",ID:"controller_slot_01",Project:"/prepared/project",Cgroup:"/prepared/cgroup",Policy:{Slots:1,Bytes:100000,Entries:100,Transcript:{Bytes:1000,FileBytes:100,Files:2},Workspace:{Bytes:1000,Entries:20,Depth:3}},Runtime:{Path:"/prepared/runtime",SHA256:"0".repeat(64),Size:1},Init:{Path:"/prepared/init",SHA256:"1".repeat(64),Size:1},RuntimeLimits:{Bytes:1,Entries:1,Depth:1},Selection:[],Settings:"{}",Models:"{}",LimitMS:1000};}
const model=()=>({attach(){},revoke(){}});
it("prepared controller snapshots authority and maps only its own session tuple",async()=>{
 const request=input();let calls=0;let revoked=0;
 const controller=await SessionController.prepare(helper(`process.stdout.write(${binding})`),[{request,broker:()=>{calls++;return {directory:"/prepared/broker",models:{attach(){},revoke(){revoked++;}}};}}]);
 request.Project="/replacement";request.Selection.push("private");
 const paths=controller.paths("/prepared/project");const tuple=["--session-dir",paths.sessions,"--session",join(paths.sessions,"current.jsonl")];
 const call=controller.gui(paths.project)(["--mode","rpc","--no-mcp",...tuple]);assert.deepEqual(call.args,[]);assert.ok(call.control);
 const packet=JSON.parse(call.control.toString());assert.equal(packet.Project,paths.project);assert.deepEqual(packet.Selection,[]);assert.deepEqual(packet.Args,["--mode","rpc","--no-mcp","--session-dir","/session","--session","/session/current.jsonl"]);assert.equal(calls,1);assert.equal(controller.has("/unknown"),false);assert.equal(controller.owns(),true);
 assert.throws(()=>controller.paths("/unknown"));
 assert.throws(()=>controller.gui(paths.project)(["--mode","rpc",...tuple]));
 assert.throws(()=>controller.gui(paths.project)(["--mode","json","-p",...tuple]));
 for(const words of [["--mode","rpc","--session-dir=/elsewhere"],["--mode","json","--continue"],["--mode","json","-p","extra"]])assert.throws(()=>controller.launch(paths.project,words,tuple));
 assert.throws(()=>controller.launch(paths.project,["--mode","json","-p"],["--session-dir",paths.sessions,"--session","/foreign/current.jsonl"]));
 assert.throws(()=>controller.launch(paths.project,["--mode","json","-p"],tuple,"bad" as any));assert.equal(calls,1);assert.equal(revoked,0);
});
it("controller preparation rejects forged bindings, duplicate slots and malformed replies",async()=>{
 for(const tail of ["process.stdout.write('broken')",`process.stdout.write(JSON.stringify({...JSON.parse(${binding}),id:'foreign'}))`,`process.stdout.write(JSON.stringify({...JSON.parse(${binding}),sessions:'/foreign'}))`,`process.stdout.write(JSON.stringify({...JSON.parse(${binding}),project:'/foreign'}))`,`process.stdout.write(JSON.stringify({...JSON.parse(${binding}),version:2}))`,`process.stdout.write(JSON.stringify({...JSON.parse(${binding}),extra:true}))`,`process.stdout.write('x'.repeat(17000))`,`process.stdout.write(${binding});process.exitCode=1;`])await assert.rejects(SessionController.prepare(helper(tail),[{request:input(),broker:()=>({directory:"/broker",models:model()})}]));
 const request=input(),other={...input(),Project:"/another"};const program=helper(`process.stdout.write(${binding})`);
 await assert.rejects(SessionController.prepare(program,[{request,broker:()=>({directory:"/broker",models:model()})},{request:other,broker:()=>({directory:"/broker",models:model()})}]));
 await assert.rejects(SessionController.prepare(program,[]));await assert.rejects(SessionController.prepare("relative",[{request,broker:()=>({directory:"/broker",models:model()})}]));
});
it("native transport clears ambient Node configuration and keeps private data out of argv",async t=>{
 const previous=process.env.NODE_OPTIONS;process.env.NODE_OPTIONS="--require=/missing/ambient-config";t.after(()=>{if(previous===undefined)delete process.env.NODE_OPTIONS;else process.env.NODE_OPTIONS=previous;});
 const program=helper(`process.stdout.write(JSON.stringify({args:process.argv.slice(2),ambient:process.env.NODE_OPTIONS??null,operation:r.Operation}));`);
 const child=spawnNativeSession(program,Buffer.from(JSON.stringify({Operation:"synthetic"})));child.stdin.end();let out="";child.stdout.on("data",b=>out+=b);child.stderr.resume();const [code]=await once(child,"close");assert.equal(code,0);assert.deepEqual(JSON.parse(out),{args:[],ambient:null,operation:"synthetic"});
 assert.throws(()=>spawnNativeSession("relative",Buffer.from("{}")));assert.throws(()=>spawnNativeSession(program,Buffer.alloc((2<<20)+1)));
});
it("CLI places prompt after the owned tuple and preserves failure and cancellation",async()=>{
 const request=input();const output:string[]=[];let revoked=0;
 const program=helper(`if(r.Operation==='provision')process.stdout.write(${binding});else process.stdout.write(JSON.stringify({type:'arguments',args:r.Args}));`);
 const controller=await SessionController.prepare(program,[{request,broker:()=>({directory:"/broker",models:{attach(){},revoke(){revoked++;}}})}]);
 const stream=new Writable({write(chunk,_encoding,done){output.push(chunk.toString());done();}});
 const result=await startControllerCLI({controller,project:request.Project,prompt:"--session=/foreign",stdout:stream,stderr:stream});
 // The helper writes one well-formed record with no line feed after it: a stream cut mid-line.
 const [written,trailer,end]=output.join("").split("\n");assert.equal(end,"");const record=JSON.parse(trailer!);assert.equal(record.type,"sepia_result");assert.equal(record.status,"incomplete");assert.equal(record.incomplete,"truncated");assert.equal(record.records,1);
 assert.equal(result.code,3);const args=JSON.parse(written!).args;assert.equal(args.at(-2),"--");assert.equal(args.at(-1),"--session=/foreign");assert.equal(args[3],"--session-dir");assert.equal(args[4],"/session");assert.ok(revoked>0);
 const aborted=new AbortController();aborted.abort();await assert.rejects(startControllerCLI({controller,project:request.Project,prompt:"cancelled",stdout:stream,stderr:stream,signal:aborted.signal}));
});
it("parallel strict print sessions keep distinct providers and profiles across resume",async t=>{
 const Data=mkdtempSync(join(tmpdir(),"controller-profiles-")),agent=join(Data,"agent");
 mkdirSync(join(agent,"sepia"),{recursive:true});
 const profiles=[
  {id:"pr_"+"A".repeat(22),name:"Draft",provider:"writer",model:"first",thinking:"low",classifier:"writer/check"},
  {id:"pr_"+"B".repeat(22),name:"Final review",provider:"reviewer",model:"second",thinking:"high",classifier:"reviewer/check"},
 ];
 const save=(entries:typeof profiles)=>writeFileSync(join(agent,"sepia/profiles.json"),JSON.stringify({version:1,default:profiles[0]!.id,profiles:entries}));
 save(profiles);
 const api="openai-completions",baseUrl="https://synthetic.invalid/v1";
 writeFileSync(join(agent,"models.json"),JSON.stringify({providers:Object.fromEntries(profiles.map(p=>[p.provider,{api,baseUrl,models:[{id:p.model,reasoning:true},{id:"check"}]}]))}));
 writeFileSync(join(agent,"auth.json"),JSON.stringify(Object.fromEntries(profiles.map(p=>[p.provider,{type:"api_key",key:"SYNTHETIC"}]))));
 const fallback={provider:"writer",id:"first",name:"Draft",api,baseUrl,reasoning:true,input:["text"],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 const projects=[{path:"/one",selection:[]},{path:"/two",selection:[]}];
 const Configuration={version:1,cgroup:"/sys/fs/cgroup/fixture",projects,provider:{model:fallback,credential:"writer"}};
 // Substitute only the native executable. The host resolves profiles, prepares
 // its real broker and sends each worker its own public configuration.
 const program=helper(`const data=r.Vault+'/slots/'+r.ID+'/data';
  if(r.Operation==='provision'){fs.mkdirSync(data,{recursive:true});process.stdout.write(${binding});}
  else {
   const settings=JSON.parse(r.Settings),profile=JSON.parse(r.Profiles).profiles[0];
   if(!r.Resume)fs.writeFileSync(data+'/'+r.Args[6].split('/').at(-1),'{}\\n',{flag:'wx'});
   console.log(JSON.stringify({type:'selection',provider:settings.defaultProvider,model:settings.defaultModel,
    thinking:profile.thinking,classifier:profile.classifier,models:JSON.parse(r.Models).models.map(m=>m.provider+'/'+m.id),
    hasProfileFlag:r.Args.includes('--profile'),resume:!!r.Resume}));
   console.log(JSON.stringify({type:'message_end',message:{role:'assistant',stopReason:'stop'}}));
   console.log(JSON.stringify({type:'agent_settled'}));
  }`);
 const prepare=SessionController.prepare;
 t.mock.method(SessionController,"prepare",(_program:string,authorities:readonly SessionAuthority[])=>{
  assert.equal(authorities.length,1);
  return prepare(program,authorities);
 });
 const run=async(i:number,session?:string)=>{
  const {name,provider,model,thinking,classifier}=profiles[i]!;
  const Args=["--mode","json","-p",...(session?["--session",session]:["--profile",name]),"--","hello"];
  const parts:string[]=[];const output=new Writable({write(chunk,_e,done){parts.push(chunk.toString());done();}});
  const code=await publicStart({Data,Project:projects[i]!.path,Configuration,Args,Language:"en",Runtime:{Digest:[],Size:1}},output);
  assert.equal(code,0);
  const records=parts.join("").trim().split("\n").map(line=>JSON.parse(line));
  assert.deepEqual(records[0],{type:"selection",provider,model,thinking,classifier,models:[provider+"/"+model,classifier],hasProfileFlag:false,resume:!!session});
  assert.equal(records.at(-1).status,"completed");
  return records.at(-1).session as string;
 };
 const [first,second]=await Promise.all([run(0),run(1)]);
 assert.notEqual(first,second);
 save(profiles.slice(0,1));
 assert.equal(await run(1,second),second);
});

it("GUI holds only mapped external sessions and keeps their ownership exclusive",async()=>{
 const agent=mkdtempSync(join(tmpdir(),"controller-hold-"));chmodSync(agent,0o700);const paths=new SessionPaths("/prepared/session","/prepared/project");
 const first=await holdSession(agent,"/prepared/session/current.jsonl",paths);assert.ok(first);
 try{assert.equal(await holdSession(agent,"/prepared/session/current.jsonl",paths),undefined);await assert.rejects(holdSession(agent,"/foreign/current.jsonl",paths));await assert.rejects(holdSession(agent,"/prepared/session/current.jsonl"));}finally{first.release();}
});

it("controller refuses invalid host authorities before provisioning",async()=>{
 const program=helper(`process.stdout.write(${binding})`);
 for(const change of [{Version:2},{Project:"relative"},{Project:"/"},{Project:"/some/../project"},{Vault:"relative"},{ID:"short"},{ID:"x/".repeat(16)}])await assert.rejects(SessionController.prepare(program,[{request:{...input(),...change} as NativeRequest,broker:()=>({directory:"/broker",models:model()})}]),{message:"SEPIA_CONTROLLER_REFUSED"});
 const authority={request:input(),broker:()=>({directory:"/broker",models:model()})};await assert.rejects(SessionController.prepare(program,Array.from({length:65},(_,i)=>({...authority,request:{...input(),Project:"/project/"+i,ID:"controller_slot_"+String(i).padStart(2,"0")}}))));await assert.rejects(SessionController.prepare(program,[authority,authority]));
});
it("controller revokes a broker when its directory cannot be used",async()=>{
 let revoked=0;const controller=await SessionController.prepare(helper(`process.stdout.write(${binding})`),[{request:input(),broker:()=>({directory:"relative",models:{attach(){},revoke(){revoked++;}}})}]);const paths=controller.paths(input().Project);
 assert.throws(()=>controller.launch(paths.project,["--mode","json","-p"],["--session-dir",paths.sessions,"--session",join(paths.sessions,"current.jsonl")]));assert.equal(revoked,1);
});
it("CLI rejects a failed native run and aborts even during broker acquisition",async()=>{
 const stream=new Writable({write(_chunk,_encoding,done){done();}});let revoked=0;const aborted=new AbortController();
 const program=helper(`if(r.Operation==='provision')process.stdout.write(${binding});else process.exit(1);`);
 const controller=await SessionController.prepare(program,[{request:input(),broker:()=>({directory:"/broker",models:{attach(){},revoke(){revoked++;}}})}]);
 await assert.rejects(startControllerCLI({controller,project:input().Project,prompt:"fails",stdout:stream,stderr:stream}));assert.equal(revoked,1);
 await assert.rejects(startControllerCLI({controller,project:input().Project,prompt:"x".repeat((1<<20)+1),stdout:stream,stderr:stream}));assert.equal(revoked,1);
 const marker=join(mkdtempSync(join(tmpdir(),"controller-race-")),"ran");
 const races=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else setTimeout(()=>{fs.writeFileSync(${JSON.stringify(marker)},'ran');process.exit(0);},1000);`),[{request:input(),broker:()=>{aborted.abort();return {directory:"/broker",models:model()};}}]);
 const raced=await startControllerCLI({controller:races,project:input().Project,prompt:"cancelled",stdout:stream,stderr:stream,signal:aborted.signal});assert.equal(raced.code,143);
 // The abort ended the worker: it never reached its own clean exit.
 assert.equal(existsSync(marker),false);
});

it("controller preserves UTF-8 catalog bindings across transport chunks",async()=>{
 const request=input();request.Project="/prepared/café";
 const program=helper(`const body=Buffer.from(${binding});const split=body.indexOf(Buffer.from('é'))+1;process.stdout.write(body.subarray(0,split));setTimeout(()=>process.stdout.write(body.subarray(split)),30);`);
 const controller=await SessionController.prepare(program,[{request,broker:()=>({directory:"/broker",models:model()})}]);assert.equal(controller.paths(request.Project).project,request.Project);
});

it("native admission diagnostics survive preparation and CLI without trusting stderr",async()=>{
 const sink=new Writable({write(_chunk,_encoding,done){done();}});
 for(const code of ["CAPACITY","BUSY","RECOVERY","CHANGED","ABSENT"]){
  const failure=`fs.writeFileSync(5,'SEPIA_CONTROLLER_${code}\\n');process.exitCode=78;`;
  await assert.rejects(SessionController.prepare(helper(failure),[{request:input(),broker:()=>({directory:"/broker",models:model()})}]),{message:`SEPIA_CONTROLLER_${code}`});
  const controller=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else{${failure}}`),[{request:input(),broker:()=>({directory:"/broker",models:model()})}]);
  await assert.rejects(startControllerCLI({controller,project:input().Project,prompt:"probe",stdout:sink,stderr:sink}),{message:`SEPIA_CONTROLLER_${code}`});
 }
 const spoof=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else{process.stderr.write('SEPIA_CONTROLLER_BUSY\\n');process.exitCode=78;}`),[{request:input(),broker:()=>({directory:"/broker",models:model()})}]);
 await assert.rejects(startControllerCLI({controller:spoof,project:input().Project,prompt:"spoof",stdout:sink,stderr:sink}),{message:"SEPIA_CONTROLLER_REFUSED"});
});

it("private native diagnostics are bounded closed frames tied to failure exit",async()=>{
 for(const body of ["SEPIA_CONTROLLER_BUSY\n","SEPIA_CONTROLLER_BUSY","private detail\n","SEPIA_CONTROLLER_BUSY\nSEPIA_CONTROLLER_CAPACITY\n","x".repeat(65)]){
  const child=spawnNativeSession(helper(`fs.writeFileSync(5,${JSON.stringify(body)});process.exitCode=78;`),Buffer.from("{}"));child.stdin.end();child.stdout.resume();child.stderr.resume();const [code]=await once(child,"close");
  assert.equal(nativeFailure(child,code).kind,body==="SEPIA_CONTROLLER_BUSY\n"?"BUSY":"REFUSED");
  assert.equal(nativeFailure(child,0).kind,"REFUSED");assert.equal(nativeFailure(child,1).kind,"REFUSED");
 }
 const program=helper(`fs.writeSync(5,'SEPIA_CONTROLLER_');setTimeout(()=>{fs.writeSync(5,'RECOVERY\\n');process.exitCode=78;},20)`);
 const child=spawnNativeSession(program,Buffer.from("{}"));child.stdin.end();child.stdout.resume();child.stderr.resume();const [code]=await once(child,"close");assert.equal(nativeFailure(child,code).kind,"RECOVERY");
});
it("GUI handshake preserves native admission codes without exposing child text",async()=>{
 for(const [kind,status] of [["CAPACITY",507],["BUSY",409],["RECOVERY",409],["CHANGED",409]] as const){
  const child=new ThreadChild({launch:()=>({program:helper(`process.stderr.write('SYNTHETIC_PRIVATE_DETAIL');fs.writeFileSync(5,'SEPIA_CONTROLLER_${kind}\\n');process.exitCode=78;`),args:[],control:Buffer.from("{}")}),cwd:"/",env:{},emit(){},requestMs:1000});
  try{await assert.rejects(child.trust("/opt/sepia/pkg"),(error:GuiError)=>{assert.equal(error.status,status);assert.deepEqual(error.said,{code:"sandbox."+kind.toLowerCase(),params:{}});assert.doesNotMatch(error.message,/PRIVATE_DETAIL/);return true;});}finally{await child.stop();}
 }
});

it("private native diagnostic buffering stays bounded under a noisy helper",async()=>{
 const original=Buffer.concat;let excessive=0;
 Buffer.concat=((list:any[],length?:number)=>{if(list.some(x=>x.includes(Buffer.from("DIAGNOSTIC_SIZE_PROBE")))&&list.reduce((n,x)=>n+x.length,0)>64)excessive++;return original(list,length);}) as typeof Buffer.concat;
 try{
  const child=spawnNativeSession(helper(`fs.writeSync(5,'DIAGNOSTIC_SIZE_PROBE'+'x'.repeat(4096));process.stdin.once('data',()=>{fs.writeSync(5,'SEPIA_CONTROLLER_BUSY\\n');process.exitCode=78;process.stdin.destroy();})`),Buffer.from("{}"));child.stdio.at(5)!.once("data",()=>child.stdin.end("continue"));child.stdout.resume();child.stderr.resume();const [code]=await once(child,"close");assert.equal(nativeFailure(child,code).kind,"REFUSED");assert.equal(excessive,0,"native diagnostic accumulator grew beyond its bound");
 }finally{Buffer.concat=original;}
});
it("GUI launch maps a busy broker to a public conflict without revoking its active owner",async()=>{
 const controller=await SessionController.prepare(helper(`process.stdout.write(${binding})`),[{request:input(),broker:()=>{throw new SessionFailure("BUSY");}}]);const paths=controller.paths(input().Project);
 assert.throws(()=>controller.gui(input().Project)(["--mode","rpc","--no-mcp","--session-dir",paths.sessions,"--session",join(paths.sessions,"current.jsonl")]),(error:GuiError)=>{assert.equal(error.status,409);assert.equal(error.said.code,"sandbox.busy");return true;});
});

it("private diagnostic classification waits for EOF",async()=>{
 const child=spawnNativeSession(helper(`fs.writeSync(5,'SEPIA_CONTROLLER_BUSY\\n');setTimeout(()=>{process.exitCode=78;},40)`),Buffer.from("{}"));child.stdin.end();child.stdout.resume();child.stderr.resume();const done=once(child,"close");await once(child.stdio.at(5)!,"data");assert.equal(nativeFailure(child,78).kind,"REFUSED");const [code]=await done;assert.equal(nativeFailure(child,code).kind,"BUSY");
});
it("admission presentation has fixed stable public codes",()=>{
 for(const [kind,status,exit] of [["CAPACITY",507,79],["BUSY",409,80],["RECOVERY",409,81],["CHANGED",409,82]] as const)assert.deepEqual(sessionDiagnostic(new SessionFailure(kind)),{status,exit,code:"sandbox."+kind.toLowerCase()});
 assert.equal(sessionDiagnostic(new Error("SEPIA_CONTROLLER_BUSY")),undefined);assert.equal(sessionDiagnostic(Object.assign(new Error("spoof"),{kind:"BUSY"})),undefined);assert.equal(sessionDiagnostic(new SessionFailure("REFUSED")),undefined);
});

it("GUI native admission survives stdout retained past the output grace",async()=>{
 const program=helper(`spawn(process.execPath,['-e','setTimeout(()=>{},1800)'],{stdio:['ignore',1,2]}).unref();fs.writeFileSync(5,'SEPIA_CONTROLLER_BUSY\\n');process.exit(78);`);
 const child=new ThreadChild({launch:()=>({program,args:[],control:Buffer.from("{}")}),cwd:"/",env:{},emit(){},requestMs:4000});
 try{await assert.rejects(child.trust("/opt/sepia/pkg"),(error:GuiError)=>{assert.equal(error.status,409);assert.equal(error.said.code,"sandbox.busy");return true;});}finally{await child.stop();}
});

it("async controller binds the captured session before issuing immutable public configuration",async()=>{
 let release!:()=>void,entered!:()=>void;const waiting=new Promise<void>(yes=>{release=yes;}),began=new Promise<void>(yes=>{entered=yes;});
 let captured:any,broker:any,grantsFile:string|undefined;
 const controller=await SessionController.prepare(helper(`process.stdout.write(${binding})`),[{request:input(),prepare:async context=>{captured=context;entered();await waiting;},broker:context=>{broker=context;return {directory:"/broker",models:model(),configuration:{settings:"selected",broker:"catalog",profiles:"profile"}};},grants:async file=>{grantsFile=file;return {revision:0,grants:[]};}}]);
 const paths=controller.paths(input().Project),tuple=["--session-dir",paths.sessions,"--session",join(paths.sessions,"one.jsonl")],selection={profile:null,overrides:{model:"fixture/primary"}};
 assert.throws(()=>controller.launch(paths.project,["--mode","rpc","--no-mcp"],tuple));
 await assert.rejects(controller.open(paths.project,["--mode","rpc","--bad"],tuple));assert.equal(captured,undefined);
 const opened=controller.open(paths.project,["--mode","rpc","--no-mcp"],tuple,"en",selection);await began;assert.equal(broker,undefined);tuple[3]="/forged";selection.overrides.model="fixture/forged";release();
 const invocation=await opened,packet=JSON.parse(invocation.control!.toString());
 assert.equal((captured as any).session,join(paths.sessions,"one.jsonl"));assert.equal((broker as any).selection.overrides.model,"fixture/primary");assert.equal(packet.Settings,"selected");assert.equal(packet.Models,"catalog");assert.equal(packet.Profiles,"profile");
 await assert.rejects(controller.grants(paths.project,"/forged"));assert.equal(grantsFile,undefined);
 await controller.grants(paths.project,join(paths.sessions,"one.jsonl"));assert.equal(grantsFile,join(paths.sessions,"one.jsonl"));
});

it("CLI forwards the worker's events unchanged and ends with one headless result",async()=>{
 const line=(o:object)=>JSON.stringify(o)+"\n";
 const run=(stop:string,extra="")=>[line({type:"session",version:3,id:"x"}),line({type:"agent_start"}),extra,line({type:"message_end",message:{role:"assistant",content:[],stopReason:stop}}),line({type:"agent_settled",aborted:false})].join("");
 const blocked=line({type:"tool_execution_end",toolCallId:"c",toolName:"bash",result:{content:[{type:"text",text:"Runs a command. This needs the user's approval and no interactive session is attached."}],details:{}},isError:true});
 const streams:Record<string,string>={complete:run("stop"),error:run("error"),blocked:run("stop",blocked),cut:run("stop").slice(0,-1)};
 const program=helper(`const streams=${JSON.stringify(streams)};if(r.Operation==='provision')process.stdout.write(${binding});else process.stdout.write(streams[r.Args.at(-1)]);`);
 const controller=await SessionController.prepare(program,[{request:input(),broker:()=>({directory:"/broker",models:model()})}]);
 for(const [prompt,exit,status] of [["complete",0,"completed"],["error",1,"model_error"],["blocked",2,"blocked"],["cut",3,"incomplete"]] as const){
  const output:Buffer[]=[];const sink=new Writable({write(chunk,_encoding,done){output.push(Buffer.from(chunk));done();}});
  const result=await startControllerCLI({controller,project:input().Project,prompt,stdout:sink,stderr:new Writable({write(_c,_e,done){done();}})});
  const all=Buffer.concat(output).toString("utf8");assert.equal(result.code,exit,all);
  assert.ok(all.startsWith(streams[prompt]!),"the worker's bytes were not forwarded unchanged");
  const lines=all.split("\n");assert.equal(lines.at(-1),"");const record=JSON.parse(lines.at(-2)!);
  assert.equal(record.type,"sepia_result");assert.equal(record.status,status);assert.equal(record.exit,exit);
  assert.equal(all.split("sepia_result").length,2,"more than one headless result");
 }
 // An admission refusal still rejects with its code, after its own trailing record.
 const busy=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else{fs.writeFileSync(5,'SEPIA_CONTROLLER_BUSY\\n');process.exitCode=78;}`),[{request:input(),broker:()=>({directory:"/broker",models:model()})}]);
 const output:string[]=[];const sink=new Writable({write(chunk,_encoding,done){output.push(chunk.toString());done();}});
 await assert.rejects(startControllerCLI({controller:busy,project:input().Project,prompt:"busy",stdout:sink,stderr:sink}),{message:"SEPIA_CONTROLLER_BUSY"});
 const record=JSON.parse(output.join("").trim().split("\n").at(-1)!);assert.equal(record.status,"refused");assert.equal(record.exit,80);assert.equal(record.code,"SEPIA_CONTROLLER_BUSY");
 // An interruption ends with the status of the signal the caller was given.
 const slow=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else setTimeout(()=>{},30000);`),[{request:input(),broker:()=>({directory:"/broker",models:model()})}]);
 for(const [signal,exit] of [["SIGINT",130],["SIGTERM",143]] as const){
  const parts:string[]=[];const into=new Writable({write(chunk,_encoding,done){parts.push(chunk.toString());done();}});const abort=new AbortController();
  const pending=startControllerCLI({controller:slow,project:input().Project,prompt:"slow",stdout:into,stderr:into,signal:abort.signal});
  setTimeout(()=>abort.abort(signal),200);const result=await pending;assert.equal(result.code,exit);
  const last=JSON.parse(parts.join("").trim().split("\n").at(-1)!);assert.equal(last.status,"interrupted");assert.equal("exit" in last,false);
 }
});

it("CLI reports an interruption even when the worker then exits cleanly",async()=>{
 // The worker answers SIGTERM by ending with 0, as a controller that cleans up does.
 const clean=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else{process.on('SIGTERM',()=>process.exit(0));setTimeout(()=>{},30000);}`),[{request:input(),broker:()=>({directory:"/broker",models:model()})}]);
 for(const [signal,exit] of [["SIGINT",130],["SIGTERM",143]] as const){
  const parts:string[]=[];const into=new Writable({write(chunk,_encoding,done){parts.push(chunk.toString());done();}});const abort=new AbortController();
  const pending=startControllerCLI({controller:clean,project:input().Project,prompt:"clean",stdout:into,stderr:into,signal:abort.signal});
  setTimeout(()=>abort.abort(signal),300);const result=await pending;assert.equal(result.code,exit);
  const records=parts.join("").split("\n").filter(Boolean).map(l=>JSON.parse(l));assert.equal(records.length,1);
  assert.equal(records[0].status,"interrupted");assert.equal("exit" in records[0],false);
 }
});

it("CLI leaves one record on every failure path before or around its worker",async()=>{
 const collect=()=>{const parts:string[]=[];return {sink:new Writable({write(chunk,_encoding,done){parts.push(chunk.toString());done();}}),records:()=>parts.join("").split("\n").filter(Boolean).map(l=>JSON.parse(l))};};
 const controller=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else process.exit(0);`),[{request:input(),broker:()=>({directory:"/broker",models:model()})}]);
 // An oversized prompt is refused before anything starts.
 let out=collect();await assert.rejects(startControllerCLI({controller,project:input().Project,prompt:"x".repeat((1<<20)+1),stdout:out.sink,stderr:out.sink}));
 assert.deepEqual(out.records().map(r=>[r.status,r.exit,r.code]),[["refused",78,"SEPIA_CONTROLLER_REFUSED"]]);
 // A caller already interrupted: an interrupted record, and the call still rejects.
 const gone=new AbortController();gone.abort("SIGINT");out=collect();
 await assert.rejects(startControllerCLI({controller,project:input().Project,prompt:"late",stdout:out.sink,stderr:out.sink,signal:gone.signal}));
 assert.deepEqual(out.records().map(r=>r.status),["interrupted"]);
 // A project the controller does not own: refused before a worker.
 out=collect();await assert.rejects(startControllerCLI({controller,project:"/unknown",prompt:"x",stdout:out.sink,stderr:out.sink}));
 assert.deepEqual(out.records().map(r=>[r.status,r.code]),[["refused","SEPIA_CONTROLLER_REFUSED"]]);
 // A broker that cannot be opened: refused before a worker.
 const broken=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});`),[{request:input(),broker:()=>{throw new Error("synthetic broker failure /private/path");}}]);
 out=collect();await assert.rejects(startControllerCLI({controller:broken,project:input().Project,prompt:"x",stdout:out.sink,stderr:out.sink}));
 assert.equal(out.records().length,1);assert.equal(out.records()[0].status,"refused");assert.doesNotMatch(JSON.stringify(out.records()),/private/);
 // A shared trailer the caller already ended is not written again.
 out=collect();const trailer=new HeadlessTrailer(out.sink);trailer.failed(new Error("SEPIA_BOOTSTRAP_REFUSED"),undefined);
 await assert.rejects(startControllerCLI({controller,project:"/unknown",prompt:"x",stdout:out.sink,stderr:out.sink,trailer}));assert.equal(out.records().length,1);
});

it("CLI resumes a session it is given only as a transcript of the project, and never makes one",async()=>{
 // pi opens a path that is not there as a new session: a name mistyped or of another project would start one and spend a call.
 const root=mkdtempSync(join(tmpdir(),"controller-resume-")),request={...input(),Vault:join(root,"vault")},data=join(request.Vault,"slots",request.ID,"data"),seen=join(root,"args");
 mkdirSync(data,{recursive:true});
 const line=(o:object)=>JSON.stringify(o)+"\n";
 const stream=[line({type:"session",version:3,id:"x"}),line({type:"agent_start"}),line({type:"message_end",message:{role:"assistant",content:[],stopReason:"stop"}}),line({type:"agent_settled",aborted:false})].join("");
 const program=helper(`if(r.Operation==='provision')process.stdout.write(${binding});else{fs.writeFileSync(${JSON.stringify(seen)},JSON.stringify({args:r.Args,resume:r.Resume??null}));process.stdout.write(${JSON.stringify(stream)});}`);
 // What the host does before a worker starts, for a session it is given: an identity is bound to it. The host's own look answers for that alone (the controller's own look comes later).
 const bound:string[]=[];
 const controller=await SessionController.prepare(program,[{request,broker:()=>({directory:"/broker",models:model()}),prepare:async(context)=>{bound.push(context.session);}}]);
 const paths=controller.paths(request.Project);assert.equal(paths.sessions,data);
 const collect=()=>{const parts:string[]=[];return {sink:new Writable({write(chunk,_e,done){parts.push(chunk.toString());done();}}),records:()=>parts.join("").split("\n").filter(Boolean).map(l=>JSON.parse(l))};};
 const told=()=>JSON.parse(readFileSync(seen,"utf8")) as {args:string[];resume:boolean|null};
 // The public start names a session by its path in the project's session directory. A path that is no transcript there, by the GUI's shape and by a UUID's: refused before a worker, by one record that names the file asked for.
 for(const name of ["2026-12-19T09-00-00-000Z_00000000-0000-0000-0000-000000000000.jsonl","00000000-0000-4000-8000-000000000000.jsonl"]){
  const out=collect();await assert.rejects(startControllerCLI({controller,project:request.Project,prompt:"resume",session:join(data,name),stdout:out.sink,stderr:out.sink}),{message:"SEPIA_CONTROLLER_ABSENT"});
  assert.deepEqual(out.records().map(r=>[r.type,r.status,r.exit,r.code,r.session]),[["sepia_result","refused",78,"SEPIA_CONTROLLER_ABSENT",name]]);
 }
 assert.equal(existsSync(seen),false,"no worker started for a name that is no transcript");
 // A folder, and a link, in the place of a transcript are no transcript.
 mkdirSync(join(data,"folder.jsonl"));writeFileSync(join(root,"target"),"x");symlinkSync(join(root,"target"),join(data,"link.jsonl"));
 for(const name of ["folder.jsonl","link.jsonl"]){
  const out=collect();await assert.rejects(startControllerCLI({controller,project:request.Project,prompt:"resume",session:join(data,name),stdout:out.sink,stderr:out.sink}),{message:"SEPIA_CONTROLLER_ABSENT"});
 }
 assert.equal(existsSync(seen),false,"no worker started for a folder or a link");
 // A file that is not of the session directory is no transcript to look for: the mapping refuses it first, standing or not, by the bare refusal.
 for(const outside of [join(root,"outside.jsonl"),join(data,"folder.jsonl","x.jsonl"),join(data,"..","other.jsonl")]){
  const other=collect();await assert.rejects(startControllerCLI({controller,project:request.Project,prompt:"resume",session:outside,stdout:other.sink,stderr:other.sink}),{message:"SEPIA_SESSION_MAPPING_REFUSED"});
  assert.deepEqual(other.records().map(r=>[r.status,r.exit,r.code]),[["refused",78,"SEPIA_BOOTSTRAP_REFUSED"]]);
 }
 assert.equal(existsSync(seen),false,"no worker started for a file outside the session directory");
 assert.deepEqual(bound,[],"an identity was bound to a session that is no transcript of the directory");
 // A transcript that stands there is resumed: the worker starts with it.
 writeFileSync(join(data,"current.jsonl"),line({type:"session",version:3,id:"known"}));
 const conflict=collect();
 await assert.rejects(startControllerCLI({controller,project:request.Project,prompt:"resume",session:join(data,"current.jsonl"),selection:{profile:null,overrides:{}},stdout:conflict.sink,stderr:conflict.sink}),{message:"SEPIA_CONTROLLER_REFUSED"});
 assert.deepEqual(bound,[]);
 const out=collect();const result=await startControllerCLI({controller,project:request.Project,prompt:"resume",session:join(data,"current.jsonl"),stdout:out.sink,stderr:out.sink});
 assert.deepEqual([result.code,result.session,told().args.at(-3),out.records().at(-1)?.session],[0,join(data,"current.jsonl"),"/session/current.jsonl","current.jsonl"]);
 assert.deepEqual(bound,[join(data,"current.jsonl")],"a standing transcript is the one session an identity is bound to");
 // The native side is told the session was named, and requires it under its own admission: a creation is not told so.
 assert.equal(told().resume,true);
 const fresh=collect();await startControllerCLI({controller,project:request.Project,prompt:"new",stdout:fresh.sink,stderr:fresh.sink});
 assert.equal(told().resume,null);
 // The native side's own refusal, read off its private descriptor: the same record.
 const late=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else{fs.writeFileSync(5,'SEPIA_CONTROLLER_ABSENT\\n');process.exitCode=78;}`),[{request,broker:()=>({directory:"/broker",models:model()})}]);
 const refusedByNative=collect();await assert.rejects(startControllerCLI({controller:late,project:request.Project,prompt:"resume",session:join(data,"current.jsonl"),stdout:refusedByNative.sink,stderr:refusedByNative.sink}),{message:"SEPIA_CONTROLLER_ABSENT"});
 assert.deepEqual(refusedByNative.records().map(r=>[r.status,r.exit,r.code,r.session]),[["refused",78,"SEPIA_CONTROLLER_ABSENT","current.jsonl"]]);
});
