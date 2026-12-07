import assert from "node:assert/strict";
import { before, it } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, writeFileSync, openSync, closeSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnNativeSession, nativeFailure } from "../supervisor/native-session.ts";
import type { Writable } from "node:stream";
import { REPO_ROOT } from "./pi-under-test.ts";
let program:string;
function native(){if(!program){program=join(mkdtempSync(join(tmpdir(),"native-control-")),"controller");const built=spawnSync("go",["build","-C",join(REPO_ROOT,"carrier"),"-o",program,"./cmd/session-controller"],{encoding:"utf8",timeout:60000});assert.equal(built.status,0,built.stderr);}return program;}
// Cold compilation has its own bound; transport deadlines measure only execution.
before(()=>{native();},{timeout:65000});
it("native controller rejects argv and incomplete control transports",{timeout:15000},async t=>{
 const root=mkdtempSync(join(tmpdir(),"native-request-"));const vault=join(root,"vault"),project=join(root,"project");mkdirSync(vault,{mode:0o700});mkdirSync(project,{mode:0o700});
 const packet=JSON.stringify({Version:1,Operation:"provision",Vault:vault,Project:project,ID:"controller_slot_01",Policy:{Slots:1,Bytes:1<<20,Entries:100,Transcript:{Bytes:64,FileBytes:32,Files:2},Workspace:{Bytes:4096,Entries:4,Depth:2}}});
 const file=join(root,"control.json");writeFileSync(file,packet,{mode:0o600});const descriptor=openSync(file,"r");t.after(()=>closeSync(descriptor));
 for(const kind of ["argv","file","missing","packet"]){
  const child=spawn(native(),kind==="argv"?["forbidden"]:[],{env:{},stdio:kind==="missing"?["pipe","pipe","pipe"]:["pipe","pipe","pipe",kind==="file"?descriptor:"pipe","pipe"]});
  t.after(()=>child.kill("SIGKILL"));child.stdin!.on("error",()=>{});child.stdin!.end();child.stdout!.resume();let errors="";child.stderr!.on("data",b=>errors+=b);
  for(const fd of [3,4])child.stdio[fd]?.on("error",()=>{});
  if(kind==="argv")(child.stdio[3] as Writable).end(packet);
  const start=Date.now();const deadline=setTimeout(()=>child.kill("SIGKILL"),8000);let code;try{[code]=await once(child,"close");}finally{clearTimeout(deadline);}assert.equal(code,78,errors);if(kind==="packet")assert.ok(Date.now()-start<8000,"packet read had no deadline");
 }
});

it("real native controller reports finite capacity through its private descriptor",{timeout:15000},async()=>{
 const root=mkdtempSync(join(tmpdir(),"native-capacity-")),vault=join(root,"vault"),project=join(root,"project");mkdirSync(vault,{mode:0o700});mkdirSync(project,{mode:0o700});
 const packet={Version:1,Operation:"provision",Vault:vault,Project:project,ID:"capacity_slot_0001",Selection:[],Policy:{Slots:1,Bytes:1<<20,Entries:100,Transcript:{Bytes:64,FileBytes:32,Files:2},Workspace:{Bytes:4096,Entries:4,Depth:2}}};
 for(const [id,expected] of [["capacity_slot_0001",0],["capacity_slot_0002",78]] as const){
  const child=spawnNativeSession(native(),Buffer.from(JSON.stringify({...packet,ID:id})));child.stdin.end();child.stdout.resume();let stderr="";child.stderr.on("data",b=>stderr+=b);const [code]=await once(child,"close");assert.equal(code,expected,stderr);if(code===78){assert.equal(nativeFailure(child,code).kind,"CAPACITY");assert.equal(stderr,"");}
 }
});
