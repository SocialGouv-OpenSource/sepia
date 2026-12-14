import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { NativeTasks } from "../supervisor/native-tasks.ts";
import { taskNativeID } from "../supervisor/task-workspace-store.ts";
import type { NativeRequest } from "../supervisor/session-controller.ts";
function fixture(mode="normal"){
 const root=mkdtempSync(join(tmpdir(),"native-task-pipes-")),program=join(root,"controller");
 const owner=randomUUID(),binding={run:randomUUID(),task:"t1",actor:randomUUID(),claim:randomUUID()},id=taskNativeID(owner,binding);
 writeFileSync(program,`#!${process.execPath}
const fs=require('node:fs'),readline=require('node:readline'),net=require('node:net');fs.readFileSync(3);
setTimeout(()=>process.exit(91),8000).unref();
const mode=${JSON.stringify(mode)},id=${JSON.stringify(id)};
const output=new net.Socket({fd:7,readable:false,writable:true});const send=v=>output.write(JSON.stringify({version:1,...v})+'\\n');
new net.Socket({fd:4,readable:true,writable:false}).on('end',()=>{if(mode==='diagnostic')fs.writeSync(5,'REFUSED\\n');process.exit(mode==='nonzero'?1:0);}).resume();
send({kind:'ready',ok:true});
readline.createInterface({input:new net.Socket({fd:6,readable:true,writable:false})}).on('line',line=>{
 const q=JSON.parse(line),key=mode==='foreign-key'?{...q.Key,Claim:'different'}:q.Key;
 if(q.Action==='start'){
  send({kind:'reply',sequence:q.Sequence,key,ok:true});
  send({kind:'stdout',sequence:q.Sequence,key:q.Key,ok:true,data:Buffer.from('native output\\n').toString('base64')});
  send({kind:'settled',sequence:q.Sequence,key:q.Key,ok:true,id:mode==='foreign-id'?'task-'+('0'.repeat(59)):id});
 }else send({kind:'reply',sequence:q.Sequence,key,ok:true,report:{version:1,reservations:[]}});
});
`,{mode:0o700});chmodSync(program,0o700);
 let ended=0;const native=new NativeTasks(program,{Version:1} as NativeRequest,()=>ended++);
 return {native,owner,binding,id,ended:()=>ended};
}
const start={Broker:"/owned",Settings:"{}",Models:"{}",Profiles:"{}",Context:"{}",Language:"en" as const,LimitMS:1000};
it("native task client separates command replies from output and checks the exact settled identity",{timeout:10000},async()=>{
 const f=fixture(),events:any[]=[];await f.native.ready;const accepted=await f.native.start(f.owner,f.binding,start,e=>events.push(e));assert.equal(accepted.ok,true);
 for(let i=0;i<100&&!events.some(e=>e.kind==="settled");i++)await new Promise(yes=>setTimeout(yes,5));
 assert.deepEqual(events.map(e=>e.kind),["stdout","settled"]);assert.equal(events[1].id,f.id);
 assert.equal((await f.native.command(f.owner,f.binding,"inspect")).ok,true);await f.native.close();assert.equal(f.ended(),1);
});
it("native task client refuses foreign reply and settlement bindings",{timeout:10000},async()=>{
 for(const mode of ["foreign-key","foreign-id"]){const f=fixture(mode);await f.native.ready;await f.native.start(f.owner,f.binding,start,()=>{}).catch(()=>{});await f.native.closed;await assert.rejects(f.native.close());assert.equal(f.ended(),1);}
});
it("native task owner close requires a clean diagnostic-free exit",{timeout:10000},async()=>{
 for(const mode of ["diagnostic","nonzero"]){const f=fixture(mode);await f.native.ready;await assert.rejects(f.native.close());assert.equal(f.ended(),1);}
});

it("native task client rejects foreign keys before resolving command replies",{timeout:10000},async()=>{
 const f=fixture("foreign-key");try{await f.native.ready;await assert.rejects(f.native.command(f.owner,f.binding,"inspect"));}finally{await f.native.close().catch(()=>{});}
});
