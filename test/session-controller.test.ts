import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { SessionController, type NativeRequest } from "../supervisor/session-controller.ts";
import { spawnNativeSession } from "../supervisor/native-session.ts";
import { startControllerCLI } from "../supervisor/cli-start.ts";
import { Writable } from "node:stream";
import { holdSession } from "../gui/sessions.ts";
import { SessionPaths } from "../gui/session-paths.ts";
function helper(tail:string){const root=mkdtempSync(join(tmpdir(),"controller-unit-"));const file=join(root,"controller");writeFileSync(file,`#!${process.execPath}
const fs=require('node:fs');const r=JSON.parse(fs.readFileSync(3,'utf8'));${tail}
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
 const program=helper(`if(r.Operation==='provision')process.stdout.write(${binding});else process.stdout.write(JSON.stringify(r.Args));`);
 const controller=await SessionController.prepare(program,[{request,broker:()=>({directory:"/broker",models:{attach(){},revoke(){revoked++;}}})}]);
 const stream=new Writable({write(chunk,_encoding,done){output.push(chunk.toString());done();}});
 const result=await startControllerCLI({controller,project:request.Project,prompt:"--session=/foreign",stdout:stream,stderr:stream});
 assert.equal(result.code,0);const args=JSON.parse(output.join(""));assert.equal(args.at(-2),"--");assert.equal(args.at(-1),"--session=/foreign");assert.equal(args[3],"--session-dir");assert.equal(args[4],"/session");assert.ok(revoked>0);
 const aborted=new AbortController();aborted.abort();await assert.rejects(startControllerCLI({controller,project:request.Project,prompt:"cancelled",stdout:stream,stderr:stream,signal:aborted.signal}));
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
 const races=await SessionController.prepare(helper(`if(r.Operation==='provision')process.stdout.write(${binding});else setTimeout(()=>process.exit(0),1000);`),[{request:input(),broker:()=>{aborted.abort();return {directory:"/broker",models:model()};}}]);
 await assert.rejects(startControllerCLI({controller:races,project:input().Project,prompt:"cancelled",stdout:stream,stderr:stream,signal:aborted.signal}));
});

it("controller preserves UTF-8 catalog bindings across transport chunks",async()=>{
 const request=input();request.Project="/prepared/café";
 const program=helper(`const body=Buffer.from(${binding});const split=body.indexOf(Buffer.from('é'))+1;process.stdout.write(body.subarray(0,split));setTimeout(()=>process.stdout.write(body.subarray(split)),30);`);
 const controller=await SessionController.prepare(program,[{request,broker:()=>({directory:"/broker",models:model()})}]);assert.equal(controller.paths(request.Project).project,request.Project);
});
