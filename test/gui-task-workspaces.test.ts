import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import { FR } from "../gui/page/fr.js";
import { page, Feed, NO_STATE, type ElementDouble } from "./fixtures/gui-page.ts";
const within=(root:ElementDouble):ElementDouble[]=>[root,...root.children.flatMap(within)];
async function until(holds:()=>boolean){for(let i=0;i<200;i++){if(holds())return;await new Promise(yes=>setTimeout(yes,5));}assert.fail("task picker did not settle");}
it("task workspace picker requires launch and archive confirmation and uses the inspected revision",async()=>{
 const calls:any[]=[],feed=new Feed();let phase="running";
 const record=()=>({task:"t1",native:"task-"+"a".repeat(59),phase,outcome:"completed",...(phase==="archived"?{archive:"task-"+"a".repeat(59)+"."+"b".repeat(64)}:{})});
 const p=await page("",(url,body:any)=>{
  if(url==="/api/events")return {status:200,body:feed};
  if(url==="/api/tasks")return {status:200,body:{attempts:[record()]}};
  if(url==="/api/tasks/action"){calls.push(body);if(body.action==="inspect"){phase="archived";const r=record();return {status:200,body:{record:r,native:{reservations:[{id:r.archive,revision:"c".repeat(64),bytes:42,entries:2}]}}};}return {status:200,body:{}};}
  return {status:200,body:{}};
 });
 const threads=await p.module("threads.js") as {select(id:string,name:string):Promise<void>};await threads.select("thread","thread");feed.push({type:"snapshot",dialogs:[],events:[],state:NO_STATE,permissionCommand:"permissions",exited:false});
 assert.ok(p.element("session-menu").contains(p.element("task-workspaces")));
 p.element("task-workspaces").onclick!();await until(()=>!p.element("picker").hidden);
 const button=(label:unknown)=>within(p.element("picker")).find(e=>e.localName==="button"&&e.textContent===String(label))!;
 const input=within(p.element("picker")).find(e=>e.localName==="input")!;
 for(const wrong of ["t1,t1","t1,t2,t3","t2,t129"]){
  input.value=wrong;button(FR["task.launch"]).onclick!();assert.equal(button(FR["task.confirm"]),undefined);
 }
 input.value="t1, t2";button(FR["task.launch"]).onclick!();await until(()=>!!button(FR["task.confirm"]));assert.equal(calls.length,0);
 button(FR["task.confirm"]).onclick!();await until(()=>calls.some(c=>c.action==="launch"));assert.equal(calls.find(c=>c.action==="launch").task,"t1,t2");
 await until(()=>!!within(p.element("picker")).find(e=>e.localName==="button"&&e.textContent.startsWith("t1 ·")));
 within(p.element("picker")).find(e=>e.localName==="button"&&e.textContent.startsWith("t1 ·"))!.onclick!();await until(()=>!!button(FR["task.delete"]));
 assert.equal(button(FR["task.stop"]),undefined,"stale running list must not replace inspected archive state");
 button(FR["task.delete"]).onclick!();await until(()=>!!button(FR["task.confirm"]));assert.equal(calls.filter(c=>c.action==="delete-archive").length,0);
 assert.ok(p.element("picker").textContent.includes("supprimer une seule des deux archives"));
 button(FR["task.confirm"]).onclick!();await until(()=>calls.some(c=>c.action==="delete-archive"));
 const deletion=calls.find(c=>c.action==="delete-archive");assert.equal(deletion.thread,"thread");assert.equal(deletion.revision,"c".repeat(64));assert.equal(deletion.confirm,true);
});
it("task workspace picker drops a response after the selected thread changes",async()=>{
 const feed=new Feed();let resolve!:(v:any)=>void;
 const p=await page("",(url)=>url==="/api/tasks"?new Promise(yes=>{resolve=yes;}):{status:200,body:url==="/api/events"?new Feed():{}});
 const threads=await p.module("threads.js") as {select(id:string,name:string):Promise<void>};await threads.select("old","old");
 const tasks=await p.module("task-workspaces.js") as {showTaskWorkspaces():Promise<void>};const pending=tasks.showTaskWorkspaces();await until(()=>!!resolve);
 await threads.select("new","new");resolve({status:200,body:{attempts:[{task:"foreign",phase:"running"}]}});await pending;
 assert.equal(p.element("picker").hidden,true);
});

it("task workspace picker renders unknown states conservatively without missing translations",async()=>{
 const record={task:"t1",native:"task-"+"a".repeat(59),phase:"toString",outcome:"constructor"};
 const p=await page("",url=>({status:200,body:url==="/api/events"?new Feed():url==="/api/tasks"?{attempts:[record]}:url==="/api/tasks/action"?{record,native:{reservations:[]}}:{}}));
 const threads=await p.module("threads.js") as {select(id:string,name:string):Promise<void>};await threads.select("thread","thread");
 const tasks=await p.module("task-workspaces.js") as {showTaskWorkspaces():Promise<void>};await tasks.showTaskWorkspaces();
 const label="t1 · "+FR["task.phase.uncertain"],choice=within(p.element("picker")).find(e=>e.localName==="button"&&e.textContent===label);assert.ok(choice);choice.onclick!();
 await until(()=>p.element("picker").textContent.includes(String(FR["task.outcome.unknown"])));
 assert.deepEqual((await p.module("words.js") as {missed():string[]}).missed(),[]);
});

it("task workspace picker keeps the current attempt visible within its bounded history",async()=>{
 const attempts=Array.from({length:42},(_,index)=>({task:"t"+(index+1),native:"task-"+createHash("sha256").update(String(index)).digest("hex").slice(0,59),sequence:index+1,phase:index===41?"deleted":index===0?"running":"archived"})).sort((a,b)=>a.native.localeCompare(b.native));
 const p=await page("",url=>({status:200,body:url==="/api/events"?new Feed():url==="/api/tasks"?{attempts}:{}}));
 const threads=await p.module("threads.js") as {select(id:string,name:string):Promise<void>};await threads.select("thread","thread");
 const tasks=await p.module("task-workspaces.js") as {showTaskWorkspaces():Promise<void>};await tasks.showTaskWorkspaces();
 const choices=within(p.element("picker")).filter(e=>e.localName==="button"&&/^t[0-9]+ ·/.test(e.textContent));
 assert.equal(choices.length,32);assert.equal(choices[0].textContent,"t1 · "+FR["task.phase.running"]);assert.equal(choices.at(-1)!.textContent,"t11 · "+FR["task.phase.archived"]);
 assert.equal(choices.some(e=>e.textContent.startsWith("t42 ·")||e.textContent.startsWith("t2 ·")),false);
});

it("task archive inspection distinguishes execution from session publication",async()=>{
 for(const publication of ["unconfirmed","confirmed"]){
  const record={task:"t1",native:"task-"+"a".repeat(59),sequence:1,phase:"archived",outcome:"completed",publication};
  const p=await page("",url=>({status:200,body:url==="/api/events"?new Feed():url==="/api/tasks"?{attempts:[record]}:url==="/api/tasks/action"?{record,native:{reservations:[]}}:{}}));
  const threads=await p.module("threads.js") as {select(id:string,name:string):Promise<void>};await threads.select("thread","thread");
  const tasks=await p.module("task-workspaces.js") as {showTaskWorkspaces():Promise<void>};await tasks.showTaskWorkspaces();
  within(p.element("picker")).find(e=>e.localName==="button"&&e.textContent.startsWith("t1 ·"))!.onclick!();
  const status=FR[publication==="confirmed"?"task.publication.confirmed":"task.publication.unconfirmed"];
  const label=String(FR["task.publication"]).replace("{status}",String(status));
  await until(()=>p.element("picker").textContent.includes(label));
  assert.ok(p.element("picker").textContent.includes(String(FR["task.result"]).replace("{outcome}",String(FR["task.outcome.completed"]))));
 }
});

it("task review shows literal diffs and confirms only checked files for the captured thread",async()=>{
 for(const [mode,failed] of [["apply",false],["undo",false],["apply",true]] as const){
  const record={task:"t1",native:"task-"+"a".repeat(59),sequence:1,phase:"settled",outcome:"completed",publication:"confirmed"};
  const requests:any[]=[],revision="b".repeat(64);
  const changes=[mode,"conflict","blocked","uncertain",mode,"blocks","blocks","preview"].map((state,i)=>({
   state,...(i===4?{competingTask:"t2"}:{}),id:String(i).repeat(64),path:"file"+i+".txt",kind:"modify",diff:"-before\n+<strong>literal</strong>\n",
   ...i===3?{pendingBlocks:[1,6]}:{},...state==="blocks"?{appliedBlocks:[0,i],blockMode:i===5?"file":"merge"}:{}
  }));
  const p=await page("",(url,body:any)=>{
   if(url==="/api/events")return {status:200,body:new Feed()};
   if(url==="/api/tasks")return {status:200,body:{attempts:[record]}};
   if(url==="/api/tasks/action"){
    requests.push(body);
    if(body.action==="inspect")return {status:200,body:{record}};
    if(body.action==="review")return {status:200,body:{revision,changes,project:"/demo"}};
    return failed?{status:409,body:{}}:{status:200,body:{status:"complete",completed:body.files}};
   }
   return {status:200,body:{}};
  });
  const threads=await p.module("threads.js") as {select(id:string,name:string):Promise<void>};await threads.select("thread","thread");
  const tasks=await p.module("task-workspaces.js") as {showTaskWorkspaces():Promise<void>};await tasks.showTaskWorkspaces();
  const elements=()=>within(p.element("picker"));
  const button=(label:unknown)=>elements().find(e=>e.localName==="button"&&e.textContent===String(label))!;
  elements().find(e=>e.localName==="button"&&e.textContent.startsWith("t1 ·"))!.onclick!();
  await until(()=>!!button(FR["task.review"]));button(FR["task.review"]).onclick!();
  const label=FR[mode==="apply"?"task.apply":"task.undo"];
  await until(()=>!!button(label));
  assert.ok(elements().some(e=>e.textContent==="+<strong>literal</strong>"));
  assert.ok(elements().some(e=>e.textContent===FR["task.conflict"]));
  assert.ok(elements().some(e=>e.textContent===FR["task.blockPreview"]));
  for(const [key,blocks] of [["task.blockReceipt","0, 5"],["task.mergedReceipt","0, 6"],["task.pendingBlocks","1, 6"]] as const){
   assert.ok(elements().some(e=>e.textContent===String(FR[key]).replace("{blocks}",blocks)));
  }
  const inputs=elements().filter(e=>e.localName==="input");assert.equal(inputs.length,2);
  (inputs[1] as any).checked=true;
  button(label).onclick!();
  const confirmation=FR[mode==="apply"?"task.applyConfirm":"task.undoConfirm"];
  await until(()=>!!button(confirmation));
  if(mode==="apply")assert.ok(elements().some(e=>e.textContent.includes("file4.txt")&&e.textContent.includes("t2")&&e.textContent.includes("t1")));
  else assert.ok(elements().some(e=>e.textContent==="file4.txt"));
  assert.equal(requests.length,2);
  button(confirmation).onclick!();await until(()=>requests.length===3);
  assert.deepEqual(JSON.parse(JSON.stringify(requests[2])),{thread:"thread",action:mode,id:record.native,revision,files:["4".repeat(64)],confirm:true});
  await until(()=>!!button(FR["task.refresh"]));
  assert.ok(elements().some(e=>e.textContent===FR[failed?"task.reviewAgain":"task.applied"]));
  assert.equal(requests.length,3);
 }
});
