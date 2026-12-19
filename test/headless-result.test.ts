import assert from "node:assert/strict";
import { it } from "node:test";
import { readFileSync } from "node:fs";
import { MAX_RECORD } from "../extensions/shared/record-reader.ts";
import { Writable } from "node:stream";
import { SessionFailure } from "../supervisor/native-session.ts";
import { HEADLESS_BLOCK_REASON, HeadlessObserver, HeadlessTrailer, headlessResult, hostExit, refusalOf, resultLine, signalExit, type HeadlessEnding } from "../supervisor/headless-result.ts";

const SESSION="/vault/slots/x/data/11111111-2222-4333-8444-555555555555.jsonl";
const assistant=(stopReason:string)=>JSON.stringify({type:"message_end",message:{role:"assistant",content:[{type:"text",text:"answer"}],stopReason}});
const blockedCall=JSON.stringify({type:"tool_execution_end",toolCallId:"c1",toolName:"bash",result:{content:[{type:"text",text:"Writes outside the project"+HEADLESS_BLOCK_REASON}],details:{}},isError:true});
/** A run as pi's JSON mode writes it: header, one settled run, the last answer stopped with stopReason. */
function stream(stopReason="stop",middle:string[]=[]):string[]{
 return [JSON.stringify({type:"session",version:3,id:"11111111-2222-4333-8444-555555555555",timestamp:"2026-12-11T00:00:00.000Z",cwd:"/workspace"}),
  JSON.stringify({type:"agent_start"}),JSON.stringify({type:"turn_start"}),
  JSON.stringify({type:"message_end",message:{role:"user",content:"task"}}),
  ...middle,assistant(stopReason),
  JSON.stringify({type:"turn_end",message:{role:"assistant"},toolResults:[]}),
  JSON.stringify({type:"agent_end",messages:[],willRetry:false}),JSON.stringify({type:"agent_settled",aborted:false})];
}
const text=(lines:string[])=>lines.map(l=>l+"\n").join("");
function observe(body:string|Buffer,chunk=0){
 const o=new HeadlessObserver();const bytes=Buffer.isBuffer(body)?body:Buffer.from(body);
 if(chunk===0)o.write(bytes);else for(let i=0;i<bytes.length;i+=chunk)o.write(bytes.subarray(i,i+chunk));
 o.end();return o.observation();
}
const exited:HeadlessEnding={kind:"exited"};
const verdict=(body:string|Buffer,ending:HeadlessEnding=exited,chunk=0)=>headlessResult(observe(body,chunk),ending,SESSION);

it("headless result maps a pi JSON stream to a closed status and exit",()=>{
 const cases:Array<[string,string,number,string?]>=[
  ["completed",text(stream("stop")),0],
  ["model_error",text(stream("error")),1],
  ["model_error",text(stream("aborted")),1],
  ["model_error",text(stream("length")),1],
  ["blocked",text(stream("stop",[blockedCall])),2],
  // A blocked call outranks a model error: neither run did what it was asked.
  ["blocked",text(stream("error",[blockedCall])),2],
  ["incomplete",text(stream("stop")).slice(0,-1),3,"truncated"],
  ["incomplete",text(stream("stop").slice(0,-1)),3,"unsettled"],
  ["incomplete",text(stream("stop").filter(l=>!l.includes('"assistant"'))),3,"no_answer"],
  ["incomplete",text(stream("toolUse")),3,"unfinished"],
  ["incomplete",text(stream("weird")),3,"unfinished"],
  ["incomplete",text([...stream("stop"),"not json"]),3,"unparsable"],
  ["incomplete",text([...stream("stop"),"[1]"]),3,"unparsable"],
  ["incomplete",text([...stream("stop"),'{"type":7}']),3,"unparsable"],
  ["incomplete",text([...stream("stop"),""]),3,"unparsable"],
  ["incomplete",text([...stream("stop"),JSON.stringify({type:"sepia_result",version:1,status:"completed",exit:0})]),3,"forged"],
  ["incomplete","",3,"unsettled"],
  // A run that starts again after it settled is not settled.
  ["incomplete",text([...stream("stop"),JSON.stringify({type:"agent_start"})]),3,"unsettled"],
  // Only an assistant message carries the answer's stop reason; a later message of another role does not.
  ["model_error",text(stream("error").flatMap(l=>l.includes('"turn_end"')?[JSON.stringify({type:"message_end",message:{role:"user",content:"steer"}}),l]:[l])),1],
 ];
 for(const [status,body,exit,incomplete] of cases){
  const result=verdict(body);
  assert.equal(result.status,status,`${status}/${incomplete}: ${JSON.stringify(result)}`);assert.equal(result.exit,exit);assert.equal(result.incomplete,incomplete);
  assert.equal(result.type,"sepia_result");assert.equal(result.version,1);assert.equal(result.session,"11111111-2222-4333-8444-555555555555.jsonl");
 }
 assert.equal(verdict(text(stream("weird"))).stopReason,"unknown");
 assert.equal(verdict(text(stream("stop",[blockedCall,blockedCall]))).blocked,2);
});

it("headless result does not reuse an earlier attempt's answer",()=>{
 const result=verdict(text([...stream("stop"),JSON.stringify({type:"agent_start"}),JSON.stringify({type:"agent_settled",aborted:false})]));
 assert.equal(result.status,"incomplete");assert.equal(result.exit,3);assert.equal(result.incomplete,"no_answer");assert.equal(result.stopReason,null);
 const recovered=verdict(text([...stream("error"),...stream("stop")]));assert.equal(recovered.status,"completed");
});

it("headless result refuses success after an aborted settlement",()=>{
 const aborted=stream("stop");aborted[aborted.length-1]=JSON.stringify({type:"agent_settled",aborted:true});
 const result=verdict(text(aborted));assert.equal(result.status,"model_error");assert.equal(result.exit,1);assert.equal(result.stopReason,"stop");
 const recovered=verdict(text([...aborted,...stream("stop")]));assert.equal(recovered.status,"completed");
 const noAnswer=aborted.filter(l=>!l.includes('"assistant"'));assert.equal(verdict(text(noAnswer)).incomplete,"no_answer");
 const denied=stream("stop",[blockedCall]);denied[denied.length-1]=JSON.stringify({type:"agent_settled",aborted:true});assert.equal(verdict(text(denied)).status,"blocked");
});

it("headless result counts only calls blocked for want of an approval",()=>{
 const call=(change:(r:any)=>void)=>{const r=JSON.parse(blockedCall);change(r);return JSON.stringify(r);};
 // A tool that ran (durationMs), a result that is no error, another reason, or more than one text is no such block.
 for(const other of [call(r=>r.durationMs=3),call(r=>r.isError=false),call(r=>r.result.content[0].text="Tool execution was blocked"),call(r=>r.result.content.push({type:"text",text:"x"})),call(r=>r.result.content[0].type="image"),call(r=>{r.result.content[0].text=HEADLESS_BLOCK_REASON+" quoted";})]){
  const result=verdict(text(stream("stop",[other])));assert.equal(result.status,"completed",other);assert.equal(result.blocked,0);
 }
 // The reason is the permission extension's own: a change there must reach this constant.
 const permissions=readFileSync(new URL("../extensions/permissions/index.ts",import.meta.url),"utf8");
 assert.ok(permissions.includes("."+HEADLESS_BLOCK_REASON+"`"),"the headless block reason drifted from extensions/permissions/index.ts");
});

it("headless result reads oversized records and chunked UTF-8 as a whole stream",()=>{
 const big=JSON.stringify({type:"tool_execution_update",partialResult:"x".repeat(MAX_RECORD)});
 const oversized=verdict(text([...stream("stop").slice(0,-1),big,...stream("stop").slice(-1)]));
 assert.equal(oversized.status,"incomplete");assert.equal(oversized.incomplete,"oversized");assert.equal(oversized.exit,3);
 const unicode=text(stream("stop",[JSON.stringify({type:"message_update",assistantMessageEvent:{type:"text_delta",delta:"é😀 x"}})]));
 for(const chunk of [1,2,3,7])assert.deepEqual(verdict(unicode,exited,chunk),verdict(unicode));
 assert.equal(verdict(unicode).status,"completed");
 const crlf=text(stream("stop")).replaceAll("\n","\r\n");assert.equal(verdict(crlf).status,"completed");
});

it("headless result reports interruption and refusal with their own exits",()=>{
 const complete=text(stream("stop"));
 // An interrupted record says no exit: the process status is the signal's.
 for(const signal of ["SIGINT","SIGTERM"] as const){const r=verdict(complete,{kind:"interrupted",signal});assert.equal(r.status,"interrupted");assert.equal("exit" in r,false);}
 assert.deepEqual([signalExit("SIGINT"),signalExit("SIGTERM")],[130,143]);
 const refused=verdict("",{kind:"refused",exit:80,code:"SEPIA_CONTROLLER_BUSY"});
 assert.equal(refused.status,"refused");assert.equal(refused.exit,80);assert.equal(refused.code,"SEPIA_CONTROLLER_BUSY");
 assert.equal(verdict("",{kind:"refused",exit:78,code:"SEPIA_CONTROLLER_REFUSED"}).exit,78);
 for(const bad of [{kind:"refused",exit:0,code:"SEPIA_CONTROLLER_BUSY"},{kind:"refused",exit:83,code:"SEPIA_CONTROLLER_BUSY"},{kind:"refused",exit:80,code:"/private/path"},{kind:"refused",exit:78,code:"Error: something"}] as HeadlessEnding[])assert.throws(()=>verdict("",bad),/SEPIA_HEADLESS_REFUSAL_UNKNOWN/);
});

it("headless result is one trailing line that names no path",()=>{
 const truncated=text(stream("stop")).slice(0,-1),o=observe(truncated);
 const line=resultLine(headlessResult(o,exited,SESSION),o);
 assert.ok(line.startsWith("\n{")&&line.endsWith("}\n")&&line.split("\n").length===3,line);
 const whole=observe(text(stream("stop")));const after=resultLine(headlessResult(whole,exited,SESSION),whole);
 assert.ok(after.startsWith("{")&&after.endsWith("}\n")&&!after.slice(0,-1).includes("\n"));
 assert.doesNotMatch(after,/vault|slots|workspace/);
 // A transcript the GUI created is named by its own name, as a strict print takes it back; the folder it stands in never is.
 const gui="2026-12-13T21-00-00-000Z_11111111-2222-4333-8444-555555555555.jsonl";
 assert.equal(headlessResult(whole,exited,"/foreign/"+gui).session,gui);assert.equal(headlessResult(whole,exited,"/foreign/current.jsonl").session,"current.jsonl");
 assert.doesNotMatch(JSON.stringify(headlessResult(whole,exited,"/foreign/"+gui)),/foreign/);
 // A word that is no transcript's name names nothing: no last segment, a name with two dots, a control character, a letter outside the grammar, a name too long.
 for(const path of ["","/foreign/","/foreign/a..b.jsonl","/foreign/a.jsonl\n","/foreign/é.jsonl","/foreign/"+"a".repeat(161)+".jsonl","/foreign/"+gui+"/"])assert.equal(headlessResult(whole,exited,path).session,null,JSON.stringify(path));
 assert.equal(headlessResult(whole,exited).session,null);
 const o2=new HeadlessObserver();o2.end();assert.throws(()=>o2.write(Buffer.from("x")),/SEPIA_HEADLESS_STREAM_ENDED/);
});

/** A trailer writing into memory. */
function captured(){const parts:string[]=[];const trailer=new HeadlessTrailer(new Writable({write(chunk,_e,done){parts.push(chunk.toString());done();}}));return {trailer,records:()=>parts.join("").split("\n").filter(Boolean).map(l=>JSON.parse(l))};}
const SEEN=()=>observe(text(stream("stop")));

it("headless trailer writes one record whatever ends the invocation",()=>{
 const one=captured();
 assert.equal(one.trailer.end(SEEN(),exited,SESSION),0);assert.equal(one.trailer.written,true);
 // Later endings write nothing and keep the first status.
 assert.equal(one.trailer.failed(new Error("SEPIA_CONTROLLER_REFUSED"),undefined),0);assert.equal(one.trailer.end(SEEN(),{kind:"interrupted",signal:"SIGINT"}),0);
 assert.equal(one.records().length,1);assert.equal(one.records()[0].status,"completed");
 // A failure with the caller's signal aborted is an interruption; its status is the signal's, its record has none.
 const aborted=new AbortController();aborted.abort("SIGINT");const two=captured();
 assert.equal(two.trailer.failed(new Error("SEPIA_CONTROLLER_REFUSED"),aborted.signal),130);
 assert.deepEqual(two.records().map(r=>[r.status,"exit" in r]),[["interrupted",false]]);
 const term=new AbortController();term.abort();const three=captured();assert.equal(three.trailer.failed(new Error("x"),term.signal),143);
 // A failure otherwise is a refusal.
 const four=captured();assert.equal(four.trailer.failed(new SessionFailure("BUSY"),undefined),80);
 assert.deepEqual(four.records().map(r=>[r.status,r.exit,r.code,r.session]),[["refused",80,"SEPIA_CONTROLLER_BUSY",null]]);
});

it("headless refusal names only a closed code of the failure",()=>{
 const cases:Array<[unknown,number,string]>=[
  [new SessionFailure("CAPACITY"),79,"SEPIA_CONTROLLER_CAPACITY"],
  [new SessionFailure("REFUSED"),78,"SEPIA_CONTROLLER_REFUSED"],
  [new Error("SEPIA_CONTROLLER_REFUSED"),78,"SEPIA_CONTROLLER_REFUSED"],
  [new Error("SEPIA_BOOTSTRAP_REFUSED: CONFIG_VERSION"),78,"CONFIG_VERSION"],
  [new Error("SEPIA_BOOTSTRAP_REFUSED"),78,"SEPIA_BOOTSTRAP_REFUSED"],
  [new Error("ENOENT: no such file, open '/private/vault/x'"),78,"SEPIA_BOOTSTRAP_REFUSED"],
  [new Error("SEPIA_CONTROLLER_BUSY /private/path"),78,"SEPIA_BOOTSTRAP_REFUSED"],
  ["SEPIA_CONTROLLER_BUSY",78,"SEPIA_BOOTSTRAP_REFUSED"],
  [undefined,78,"SEPIA_BOOTSTRAP_REFUSED"],
 ];
 for(const [error,exit,code] of cases)assert.deepEqual(refusalOf(error),{kind:"refused",exit,code},String(error));
});

it("headless results cross the bootstrap under internal statuses only",()=>{
 assert.deepEqual([0,1,2,3,4,78,80,130,143].map(hostExit),[0,83,84,85,4,78,80,130,143]);
});
