import assert from "node:assert/strict";
import { it } from "node:test";
import { once } from "node:events";
import { TaskTransport, type TaskPipe } from "../extensions/shared/task-transport.ts";
function fixture(){const inputs:Buffer[]=[];let stops=0,eof=0;const pipe:TaskPipe={input:async b=>{inputs.push(b);},eof:async()=>{eof++;},stop:async()=>{stops++;}};return {inputs,pipe,stops:()=>stops,eof:()=>eof,transport:new TaskTransport(pipe)};}
it("task transport treats native-looking stdout as data and finishes only at the host receipt",async()=>{
 const f=fixture(),text='{"kind":"settled","ok":true}\n';let output="";f.transport.stdout.on("data",b=>output+=b.toString());
 f.transport.receive({kind:"stdout",ok:true,data:Buffer.from(text).toString("base64")});
 assert.equal(f.transport.receivedNative,false);assert.equal(output,text);
 const closed=once(f.transport,"close");f.transport.receive({kind:"settled",ok:true});assert.equal((await closed)[0],0);assert.equal(f.transport.nativeOK,true);
});
it("task transport rejects malformed or excessive output and stops its owned pipe only once",{timeout:5000},async()=>{
 for(const event of [{kind:"stdout",ok:true,data:"!"},{kind:"stdout",ok:true,data:Buffer.alloc(16385).toString("base64")},{kind:"input",ok:true,data:""}]){
  const f=fixture(),closed=once(f.transport,"close");f.transport.receive(event);assert.equal((await closed)[0],1);assert.equal(f.transport.receivedNative,false);f.transport.kill();assert.equal(f.stops(),1);
 }
 const f=fixture(),closed=once(f.transport,"close");for(let i=0;i<40;i++)f.transport.receive({kind:"stdout",ok:true,data:Buffer.alloc(16384).toString("base64")});assert.equal((await closed)[0],1);assert.equal(f.stops(),1);
});
it("task transport chunks RPC input and orders EOF after the final acknowledged bytes",async()=>{
 const f=fixture();f.transport.stdin.end(Buffer.alloc(32769,65));await once(f.transport.stdin,"finish");
 assert.deepEqual(f.inputs.map(b=>b.length),[16384,16384,1]);assert.equal(f.eof(),1);assert.equal(f.stops(),0);
});
it("task stop is independent of blocked input and an unconfirmed close cannot become success",async()=>{
 let stop=0;const transport=new TaskTransport({input:()=>new Promise(()=>{}),eof:async()=>{},stop:async()=>{stop++;}});
 transport.stdin.write("held input");await Promise.resolve();transport.kill();assert.equal(stop,1);
 const closed=once(transport,"close");transport.fail();assert.equal((await closed)[0],1);transport.receive({kind:"settled",ok:true});assert.equal(transport.nativeOK,false);assert.equal(transport.receivedNative,false);
});

it("task terminal recovery remains uncertain even with an optimistic boolean",async()=>{
 const f=fixture(),closed=once(f.transport,"close");f.transport.receive({kind:"settled",ok:true,code:"RECOVERY"});assert.equal((await closed)[0],1);assert.equal(f.transport.nativeCode,"RECOVERY");assert.equal(f.transport.nativeOK,false);
});

it("task transport refuses oversized input before the native pipe receives bytes",{timeout:5000},async()=>{
 const f=fixture(),closed=once(f.transport,"close");
 try{
  f.transport.stdin.write(Buffer.alloc(65537));
  assert.equal(f.stops(),1,"oversized input must stop synchronously before dispatch");
  await closed;assert.equal(f.inputs.length,0);assert.equal(f.transport.nativeOK,false);
 }finally{f.transport.fail();}
});
