import assert from "node:assert/strict";
import { it } from "node:test";
import { startBrowser, type Browser } from "./browser.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, unlinkSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { providerBudget, providerCalls } from "../../supervisor/provider-accounting.ts";
import { SessionModelStore } from "../../supervisor/session-model-store.ts";
import { TaskWorkspaceStore } from "../../supervisor/task-workspace-store.ts";
const sleep=(ms:number)=>new Promise(yes=>setTimeout(yes,ms));
async function bounded<T>(promise:Promise<T>,child:ChildProcess,phase:string):Promise<T>{let timer:ReturnType<typeof setTimeout>;try{return await Promise.race([promise,new Promise<never>((_,no)=>{timer=setTimeout(()=>{child?.kill("SIGTERM");no(new Error("task workspace deadline: "+phase));},60000);})]);}finally{clearTimeout(timer!);}}
it("strict task workspaces connect CLI and GUI with exclusive claims, permissions and explicit cleanup",{timeout:240000},async t=>{
 const binary=process.env.SEPIA_TEST_PUBLIC_CARRIER;
 if(!binary||!process.env.SEPIA_TEST_CGROUP){t.skip("requires immutable strict runtime and owned cgroup");return;}
 const root=mkdtempSync(join(tmpdir(),"sepia-task-product-")),data=join(root,"data/sepia"),project=join(root,"project");
 for(const path of [project,join(data,"agent")])mkdirSync(path,{recursive:true,mode:0o700});
 const baseline="selected task seed\nsecond\nthird\nfourth\nlast\n";
 writeFileSync(join(project,"seed.txt"),baseline);writeFileSync(join(project,"unselected.txt"),"outside selected projection");
 const agent=join(data,"agent"),reservation=32_000+256,maxTokens=24*reservation;
 mkdirSync(join(agent,"sepia"),{mode:0o700});
 writeFileSync(join(agent,"sepia/provider-budget.json"),JSON.stringify({version:1,maxTokens}),{mode:0o600});
 // This unpriced fixture sends no usage. Even after the worker finishes,
 // each admission must still consume its full reservation on the root.
 const checkBudget=(sessionID:string,count:number)=>{
  const budget=providerBudget(agent,sessionID);
  assert.equal(budget.calls,count);
  assert.deepEqual(budget.limits,{maxTokens,maxMicroUsd:null});
  assert.equal(budget.committed.tokens,0);
  assert.equal(budget.held.tokens,count*reservation);
  assert.deepEqual(budget.remaining,{tokens:maxTokens-count*reservation,microUsd:null});
  assert.equal(budget.unknownCost,count);
  assert.equal(budget.overruns,0);
 };
 // A small synthetic result whose escaped forward diff spans two pages.
 const competingText="competing task result\n"+"\x7f".repeat(11000);
 const errors:string[]=[],workerTools:string[][]=[];let rootCalls=0,taskOne=0,taskTwo=0,taskThree=0,taskFour=0,taskFive=0;
 // Neither first request can finish before its sibling has reached the provider.
 // Sequential fallback would time out before either pair receives a result.
 const resumeSibling=Promise.withResolvers<void>();t.after(()=>resumeSibling.resolve());
 let siblingStarted=false;
 const providerArrivals=new Set<string>(),pairs=[Promise.withResolvers<void>(),Promise.withResolvers<void>()];
 const meet=async(id:string,peer:string,index:number)=>{
  providerArrivals.add(id);
  if(providerArrivals.has(peer)){
   // Both HTTP requests are waiting for responses, in CLI and again in GUI.
   // Observe their simultaneous holds before releasing either task.
   try{
    checkBudget(ownerID,rootCalls+workerTools.length);
    if(index===1){
     const live=await post("budget",{thread});
     assert.equal(live.status,200);
     assert.equal(live.body.pending,2);
     assert.equal(live.body.held.tokens,(rootCalls+workerTools.length)*reservation);
     assert.equal(live.body.forecast.tokens,reservation);
     assert.equal(live.body.forecast.microUsd,null);
     assert.equal(live.body.forecast.calls,24-rootCalls-workerTools.length);
     assert.ok(!JSON.stringify(live.body).includes(ownerID));
    }
    const pending=providerCalls(agent,ownerID).filter(r=>r.state==="pending");
    assert.equal(pending.length,2);
    assert.ok(pending.every(r=>r.task&&r.role==="delegate"));
    assert.notEqual(pending[0]!.task,pending[1]!.task);
   }finally{pairs[index]!.resolve();}
  }
  let timer:ReturnType<typeof setTimeout>;
  try{await Promise.race([pairs[index]!.promise,new Promise<never>((_,no)=>{timer=setTimeout(()=>no(new Error("Missing concurrent task "+peer)),20_000);})]);}
  finally{clearTimeout(timer!);}
 };
 let toolSequence=0;
 const provider=createServer((req,res)=>{let raw="";req.on("data",b=>{raw+=b;if(raw.length>4<<20)req.destroy();});req.on("end",async()=>{try{
  assert.equal(req.headers.authorization,"Bearer SYNTHETIC_TASK_KEY");const body=JSON.parse(raw);
  const user=[...body.messages].reverse().find((m:any)=>m.role==="user"),text=typeof user?.content==="string"?user.content:JSON.stringify(user?.content);
  let tool:any,answer="";
  if(text.includes("Complete this task in your confined workspace")){
   const names=body.tools.map((x:any)=>x.function.name);workerTools.push(names);assert.deepEqual([...names].sort(),["edit","read","write"]);
   if(text.includes("Read the selected seed")){
    if(++taskOne===1){await meet("t1","t5",0);tool={name:"read",arguments:{path:"/project/seed.txt"}};}
    else{assert.match(JSON.stringify(body.messages),/selected task seed/);answer="task one verified";}
   }else if(text.includes("Report independently")){
    taskFive++;await meet("t5","t1",0);answer="task five verified";
   }else if(text.includes("Write the competing proof")){
    if(++taskFour===1){await meet("t4","t2",1);tool={name:"write",arguments:{path:"/project/proof.txt",content:competingText}};}
    else if(taskFour===2)tool={name:"write",arguments:{path:"/project/seed.txt",content:baseline.replace("last","peer change"+"\x7f".repeat(11000))}};
    else{assert.match(JSON.stringify(body.messages),/Successfully wrote|successfully wrote/);answer="task four verified";}
   }else if(text.includes("Finish after sibling stop")){
    siblingStarted=true;
    await resumeSibling.promise;answer="unaffected sibling verified";
   }else if(text.includes("Cancel the pending write")){
    if(++taskThree===1)tool={name:"write",arguments:{path:"/project/cancelled.txt",content:"must never be written"}};
    else answer="write was not authorised";
   }else{
    assert.match(text,/Write the isolated proof/);
    if(++taskTwo===1){await meet("t2","t4",1);tool={name:"write",arguments:{path:"/project/proof.txt",content:"isolated task result"}};}
    else if(taskTwo===2)tool={name:"write",arguments:{path:"/project/seed.txt",content:baseline.replace("selected task seed","primary change")}};
    else{assert.match(JSON.stringify(body.messages),/Successfully wrote|successfully wrote/);answer="task two verified";}
   }
  }else{
   if(++rootCalls===1)tool={name:"team_tasks",arguments:{action:"create",title:"Read the selected seed",detail:"Read seed.txt and report its value."}};
   else if(rootCalls===2)tool={name:"team_tasks",arguments:{action:"create",title:"Write the isolated proof",detail:"Write proof.txt with the requested proof.",dependsOn:["t1"]}};
   else if(rootCalls===3)tool={name:"team_tasks",arguments:{action:"create",title:"Cancel the pending write",detail:"Write cancelled.txt only if permission is granted.",dependsOn:["t2"]}};
   else if(rootCalls===4)tool={name:"team_tasks",arguments:{action:"create",title:"Write the competing proof",detail:"Write the other version of proof.txt.",dependsOn:["t1"]}};
   else if(rootCalls===5)tool={name:"team_tasks",arguments:{action:"create",title:"Report independently",detail:"Report readiness."}};
   else if(rootCalls===6)tool={name:"team_tasks",arguments:{action:"create",title:"Finish after sibling stop",detail:"Report success independently.",dependsOn:["t2"]}};
   else answer="workflow prepared";
  }
  const delta=tool?{role:"assistant",tool_calls:[{index:0,id:"task_call_"+(++toolSequence),type:"function",function:{name:tool.name,arguments:JSON.stringify(tool.arguments)}}]}:{role:"assistant",content:answer};
  res.writeHead(200,{"content-type":"text/event-stream"});for(const [d,finish] of [[delta,null],[{},tool?"tool_calls":"stop"]])res.write("data: "+JSON.stringify({id:"local",object:"chat.completion.chunk",created:1,model:"main",choices:[{index:0,delta:d,finish_reason:finish}]})+"\n\n");res.end("data: [DONE]\n\n");
 }catch(error){errors.push(String(error));res.writeHead(500);res.end("synthetic task fixture failed");}});});
 provider.listen(0,"127.0.0.1");await once(provider,"listening");t.after(async()=>{provider.closeAllConnections();await new Promise<void>(yes=>provider.close(()=>yes()));});
 const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions",baseUrl:`http://127.0.0.1:${(provider.address() as any).port}/v1`,reasoning:false,input:["text"],contextWindow:32000,maxTokens:256,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 writeFileSync(join(data,"sandbox.json"),JSON.stringify({version:1,cgroup:process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:["seed.txt"]}],provider:{model,credential:"fixture"}}),{mode:0o600});
 writeFileSync(join(data,"agent/auth.json"),JSON.stringify({fixture:{type:"api_key",key:"SYNTHETIC_TASK_KEY"}}),{mode:0o600});
 const start=(args:string[])=>{const child=spawn(binary,args,{cwd:project,env:{HOME:root,XDG_DATA_HOME:join(root,"data"),SEPIA_SANDBOX:"required",SEPIA_LANGUAGE:"en",PATH:"/no/ambient/programs"},stdio:["ignore","pipe","pipe"]});let out="",err="";child.stdout!.on("data",b=>out+=b);child.stderr!.on("data",b=>err+=b);const done=once(child,"close");t.after(()=>child.kill("SIGKILL"));return {child,done,out:()=>out,err:()=>err};};
 const initial=start(["--mode","json","-p","--","ultracode: prepare the six shared tasks"]);const [initialCode]=await bounded(initial.done,initial.child,"prepare");assert.ok([0,3].includes(initialCode as number),initial.err());assert.match(initial.out(),/workflow prepared/);assert.equal(errors.length,0,errors.join("; "));
 const slot=join(data,"sandbox-v1/slots",createHash("sha256").update(project).digest("hex")),sessions=readdirSync(join(slot,"data"));assert.equal(sessions.length,1);const session=sessions[0]!;
 const owner=new SessionModelStore(agent).get(project,session);
 assert.ok(owner);
 const ownerID=owner.id;
 checkBudget(ownerID,rootCalls);
 const cli=async(action:string[],file=session)=>{const run=start(["self","tasks","--session",file,...action]);const [code]=await bounded(run.done,run.child,action[0]!);return {code,out:run.out(),err:run.err()};};
 const dependency=await cli(["launch","t2"]);assert.notEqual(dependency.code,0);assert.equal(taskTwo,0);
 const unready=await cli(["launch","t1,t2"]);assert.notEqual(unready.code,0);assert.equal(providerArrivals.size,0);
 const first=await cli(["launch","t1,t5"]);assert.equal(first.code,0,first.err+first.out+JSON.stringify(errors));const record=JSON.parse(first.out).record;assert.equal(record.phase,"settled");assert.equal(record.outcome,"completed");assert.equal(taskOne,2);
 const pair=JSON.parse(first.out).records;
 assert.equal(taskFive,1);assert.deepEqual(pair.map((r:any)=>r.task),["t1","t5"]);assert.equal(pair[1].run,record.run);
 assert.notEqual(pair[1].actor,record.actor);assert.notEqual(pair[1].native,record.native);
 assert.equal(pair[1].publication,"confirmed");assert.equal(pair[1].outcome,"completed");
 // Attribute by the two host registries, independently of dispatch order. The
 // unequal request counts of t1 and t5 also detect swapped task identities.
 const verifyAttribution=(expected:[string,string,number][])=>{
  const attempts=new TaskWorkspaceStore(agent).list(owner.id);
  const receipts=providerCalls(agent,owner.id);
  assert.equal(receipts.length,rootCalls+expected.reduce((sum,[,,count])=>sum+count,0));
  assert.ok(receipts.every(r=>r.session===owner.id&&r.model==="fixture/main"&&r.state==="completed"));
  checkBudget(owner.id,receipts.length);
  assert.equal(receipts.filter(r=>r.role==="primary"&&r.task===null&&r.agent===null).length,rootCalls);
  const delegates=new Set<string>();
  for(const [task,native,count] of expected){
   assert.ok(attempts.some(r=>r.task===task&&r.native===native&&r.phase==="settled"));
   const rows=receipts.filter(r=>r.task===native);
   assert.equal(rows.length,count,task+" provider count");
   const id=rows[0]!.agent;
   assert.ok(id&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)&&id!==owner.id);
   assert.ok(rows.every(r=>r.role==="delegate"&&r.agent===id));
   delegates.add(id);
  }
  assert.equal(delegates.size,expected.length,"parallel tasks shared a delegate");
 };
 const cliCalls:[string,string,number][]=[["t1",record.native,taskOne],["t5",pair[1].native,taskFive]];
 verifyAttribution(cliCalls);
 const replay=await cli(["launch","t1"]);assert.notEqual(replay.code,0);assert.equal(taskOne,2);
 const saved=readFileSync(join(slot,"data",session),"utf8");assert.match(saved,/taskPublication/);assert.match(saved,/task one verified/);
 const gui=start(["self","gui"]);let address="";for(let i=0;i<1200&&!address&&gui.child.exitCode===null;i++){address=gui.out().match(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/)?.[0]??"";if(!address)await sleep(25);}assert.ok(address,gui.err());
 const url=new URL(address);let key="";
 const post=async(route:string,body:any)=>{
  try{
   const response=await fetch(url.origin+"/api/"+route,{method:"POST",signal:AbortSignal.timeout(15000),headers:{Origin:url.origin,"Content-Type":"application/json",...(key?{"X-Sepia-Key":key}:{})},body:JSON.stringify(body)});return {status:response.status,body:await response.json() as any};
  }catch(error){
   // Distinguish a closed transport from a dead GUI without logging request data.
   const code=(error as {cause?:{code?:unknown}})?.cause?.code;
   const kind=typeof code==="string"&&/^[A-Z_]{1,48}$/.test(code)?code:"unknown";
   throw new Error(`GUI POST ${route} failed (${kind}, exit=${gui.child.exitCode}, signal=${gui.child.signalCode})`);
  }
 };
 key=(await post("key",{code:url.hash.slice(1)})).body.key;
 const catalog=await post("sessions",{}),entries=catalog.body.groups.flatMap((g:any)=>g.sessions);assert.equal(entries.length,1);
 const opened=await post("open",{handle:entries[0].handle});assert.equal(opened.status,201,JSON.stringify(opened.body));const thread=opened.body.id;
 const list=await post("tasks",{thread});assert.equal(list.status,200);assert.equal(list.body.attempts.find((r:any)=>r.native===record.native).phase,"settled");
 const stream=await fetch(url.origin+"/api/events",{method:"POST",headers:{Origin:url.origin,"Content-Type":"application/json","X-Sepia-Key":key},body:JSON.stringify({thread})}).catch(()=>{throw new Error(`GUI events failed (exit=${gui.child.exitCode}, signal=${gui.child.signalCode})`);});assert.equal(stream.status,200);
 const reader=stream.body!.getReader(),decoder=new TextDecoder(),asked=new Set<string>();let questions=0,cancelQuestion="";let openDialogs=new Set<string>();
 // A large write reaches the lead as a sequence of worker dialogs. The
 // lead can disambiguate the relayed continuation with its position.
 // Account only the final, separately offered approvals as permissions.
 let nextPage=1,pageCount=0,turns=0,pagedWrites=0;
 const watch=(async()=>{
  let buffer="";
  for(;;){
   const chunk=await reader.read();if(chunk.done)return;
   buffer+=decoder.decode(chunk.value,{stream:true});
   let at:number;
   while((at=buffer.indexOf("\n"))>=0){
    const line=buffer.slice(0,at);buffer=buffer.slice(at+1);if(!line)continue;
    const event=JSON.parse(line);
    if(event.dialogs)openDialogs=new Set(event.dialogs.map((q:any)=>q.id));
    for(const question of event.dialogs??[]){
     if(asked.has(question.id))continue;
     asked.add(question.id);
     if(question.title.includes("cancelled.txt")){
      assert.ok(question.options.includes("Allow once"));cancelQuestion=question.id;continue;
     }
     assert.match(question.title,/(?:proof|seed)\.txt/);
     const position=/ — page (\d+)\/(\d+)\n/.exec(question.title);
     let value="Allow once";
     if(position){
      assert.match(question.title,/^\[t4\]/);
      const page=Number(position[1]),total=Number(position[2]);
      if(page===1)pageCount=total;
      assert.equal(page,nextPage);assert.equal(total,pageCount);
      assert.ok(total>1&&total<=256&&page<=total);
      if(page<total){
       assert.ok(!question.options.includes("Allow once"));
       const next="Continue (page "+(page+1)+"/"+total+")";
       const choices=question.options.filter((label:string)=>label===next||label===next+" (1)");
       assert.equal(choices.length,1,"missing continuation for page "+page+" of "+total+
        " (options "+question.options.map((s:string)=>/^Continue \(page \d+\/\d+\)(?: \(\d+\))*$/.test(s)?s:"other").join(",")+")");
       value=choices[0];
       nextPage++;turns++;
      }else{nextPage=1;pagedWrites++;}
     }
     assert.ok(question.options.includes(value),"expected permission option "+value);
     if(value==="Allow once")questions++;
     assert.equal((await post("answer",{thread,response:{type:"extension_ui_response",id:question.id,value}})).status,200);
    }
   }
  }
 })();
 void watch.catch(error=>errors.push(String(error)));t.after(async()=>{await reader.cancel();await watch.catch(()=>{});});
 assert.equal((await post("tasks/action",{thread,action:"launch",task:"t2,t4"})).status,202);
 let second:any,fourth:any;for(let i=0;i<1200;i++){const view=await post("tasks",{thread});second=view.body.attempts?.find((r:any)=>r.task==="t2");fourth=view.body.attempts?.find((r:any)=>r.task==="t4");if(second?.phase==="settled"&&fourth?.phase==="settled")break;if(errors.length)break;await sleep(50);}
 assert.equal(errors.length,0,errors.join("; "));assert.equal(second?.phase,"settled",JSON.stringify(second)+gui.err());assert.equal(second.outcome,"completed");assert.equal(second.publication,"confirmed");assert.equal(questions,4);assert.equal(taskTwo,3);
 assert.ok(turns>0);assert.equal(nextPage,1);assert.equal(pagedWrites,2);
 assert.equal(taskFour,3);assert.equal(fourth?.publication,"confirmed");assert.equal(fourth.run,second.run);
 assert.notEqual(fourth.native,second.native);assert.notEqual(fourth.claim,second.claim);
 verifyAttribution([...cliCalls,["t2",second.native,taskTwo],["t4",fourth.native,taskFour]]);
 assert.equal(readFileSync(join(data,"sandbox-v1/slots",fourth.native,"control/workspace/current/proof.txt"),"utf8"),competingText);
 assert.equal(readFileSync(join(data,"sandbox-v1/slots",second.native,"control/workspace/current/proof.txt"),"utf8"),"isolated task result");
 assert.equal(existsSync(join(project,"proof.txt")),false);assert.equal(existsSync(join(slot,"control/workspace/current/proof.txt")),false);assert.equal(existsSync(join(data,"sandbox-v1/slots",second.native,"control/workspace/current/unselected.txt")),false);
 // Only the operator's confirmed file IDs can leave the task. This also
 // exercises offline CLI review while the GUI owns a live session.
 const proof=join(project,"proof.txt"), operator=()=>post("tasks/action",{thread,action:"review",id:second.native});
 const calls=rootCalls;
 const draft=await operator();assert.equal(draft.status,200,JSON.stringify(draft.body));
 assert.equal(draft.body.project,project);assert.equal(draft.body.changes.length,2);
 const change=draft.body.changes[0];
 assert.equal(change.competingTask,"t4");assert.match(draft.body.revision,/^[a-f0-9]{96}$/);
 const rival=await post("tasks/action",{thread,action:"review",id:fourth.native});
 assert.equal(rival.status,200);assert.equal(rival.body.changes[0].competingTask,"t2");
 assert.match(rival.body.changes[0].diff,/\+competing task result/);
 assert.equal(change.path,"proof.txt");assert.equal(change.state,"apply");assert.match(change.diff,/\+isolated task result/);
 const mergedFile=draft.body.changes[1];
 assert.equal(mergedFile.path,"seed.txt");assert.equal(mergedFile.competingTask,"t4");
 const mergePage=(file:string)=>post("tasks/action",{thread,action:"review",id:second.native,view:"merge",file});
 const differentAdds=await mergePage(change.id);
 assert.equal(differentAdds.status,200);assert.equal(differentAdds.body.preview.merge.reason,"add-add");
 assert.deepEqual(differentAdds.body.preview.blocks,[]);assert.equal(differentAdds.body.preview.projectState,"not-checked");
 const combined=await mergePage(mergedFile.id);assert.equal(combined.status,200);
 assert.equal(combined.body.preview.merge.status,"clean");assert.equal(combined.body.preview.projectState,"unchanged");
 assert.equal(combined.body.peer.task,"t4");assert.equal(combined.body.peer.file,rival.body.changes[1].id);
 assert.deepEqual(combined.body.preview.blocks.map((b:any)=>b.source),["primary","peer"]);
 assert.match(combined.body.preview.blocks[0].text,/\+primary change/);
 assert.match(combined.body.preview.blocks[1].text,/\+peer change/);
 const readMerge=()=>cli(["review",second.native,"--merge="+mergedFile.id]);
 const mergedCLI=await readMerge();assert.equal(mergedCLI.code,0,mergedCLI.err);
 assert.deepEqual(JSON.parse(mergedCLI.out).preview,combined.body.preview);
 const mergeCursor=combined.body.preview.next;
 assert.match(mergeCursor,/^p1\.1\./);
 const mergeTail=()=>cli(["review",second.native,"--merge="+mergedFile.id,"--cursor="+mergeCursor]);
 const remainder=await mergeTail();assert.equal(remainder.code,0,remainder.err);
 const end=JSON.parse(remainder.out);
 assert.equal(end.revision,combined.body.revision);assert.equal(end.preview.next,undefined);
 assert.equal(end.preview.blocks[0].source,"peer");
 assert.equal(end.preview.blocks[0].offset,Buffer.byteLength(combined.body.preview.blocks[1].text));
 assert.equal((combined.body.preview.blocks[1].text+end.preview.blocks[0].text).split("\\u{7f}").length-1,11000);
 assert.notEqual((await post("tasks/action",{thread,action:"apply",id:second.native,revision:combined.body.revision,files:[mergedFile.id],confirm:true})).status,200);
 const original=join(project,"seed.txt");
 assert.equal(readFileSync(original,"utf8"),baseline);
 const local=baseline.replace("third","private local edit");
 writeFileSync(original,local);
 assert.notEqual((await mergeTail()).code,0);
 const compatible=await readMerge();assert.equal(compatible.code,0,compatible.err);
 assert.equal(JSON.parse(compatible.out).preview.projectState,"compatible");
 assert.ok(!compatible.out.includes("private local edit"));
 const againstProject=await cli(["review",second.native,"--project="+mergedFile.id]);
 assert.equal(againstProject.code,0,againstProject.err);
 assert.equal(JSON.parse(againstProject.out).preview.projectState,"compatible");
 assert.ok(!againstProject.out.includes("private local edit"));assert.equal(readFileSync(original,"utf8"),local);
 writeFileSync(original,baseline.replace("last","private overlapping edit"));
 const conflict=await mergePage(mergedFile.id);
 assert.equal(conflict.status,200);assert.equal(conflict.body.preview.projectState,"conflict");
 assert.ok(!JSON.stringify(conflict.body).includes("private overlapping edit"));
 // A conflicting, unselected block cannot veto an independent choice.
 const pick={thread,id:second.native,file:mergedFile.id};
 const reviewBlocks=(view:string,blocks:number[],next?:string)=>post("tasks/action",
  {...pick,action:"review",view,blocks,...next?{cursor:next}:{}});
 const pickBoth=()=>reviewBlocks("merged-blocks",[0,1]);
 assert.notEqual((await pickBoth()).status,200);
 const independent=await reviewBlocks("merged-blocks",[0]);
 assert.equal(independent.status,200);
 assert.equal(independent.body.preview.blocks[0].source,"primary");
 assert.ok(!JSON.stringify(independent.body).includes("private overlapping edit"));
 writeFileSync(original,local);
 const blockAction=(action:string,revision:string,blocks:number[],view="merged-blocks")=>
  post("tasks/action",{...pick,action,view,revision,blocks,confirm:true});
 assert.notEqual((await blockAction("apply",independent.body.revision,[0])).status,200);
 assert.equal(readFileSync(original,"utf8"),local);
 const changePlan=await pickBoth();
 assert.equal(changePlan.status,200);
 assert.equal(changePlan.body.status,"plan");
 assert.match(changePlan.body.revision,/^block-page-v1-[a-f0-9]{96}$/);
 assert.equal(changePlan.body.peer.id,fourth.native);
 assert.ok(!JSON.stringify(changePlan.body).includes("private local edit"));
 assert.equal((await blockAction("apply",changePlan.body.revision,[0,1])).status,400);
 const mergeOption="--merged-blocks="+mergedFile.id+":0,1";
 const planTail=await cli(["review",second.native,mergeOption,"--cursor="+changePlan.body.preview.next]);
 assert.equal(planTail.code,0,planTail.err);
 const chosen=JSON.parse(planTail.out);
 assert.equal(chosen.status,"plan");
 assert.equal(chosen.preview.next,undefined);
 assert.ok(!planTail.out.includes("private local edit"));
 assert.match(chosen.revision,/^blocks-v1-[a-f0-9]{96}$/);
 assert.equal(chosen.preview.blocks[0].index,1);
 assert.equal(chosen.preview.blocks[0].source,"peer");
 const plannedDelta=changePlan.body.preview.blocks.map((b:any)=>b.text).join("")+chosen.preview.blocks[0].text;
 assert.equal(plannedDelta.split("\\u{7f}").length-1,11000);
 assert.ok(!plannedDelta.includes("second")&&!plannedDelta.includes("fourth"));
 const publish=()=>cli(["apply",second.native,chosen.revision,"--confirm-merged-blocks="+mergedFile.id+":0,1"]);
 const published=await publish();
 assert.equal(published.code,0,published.err);
 assert.deepEqual(JSON.parse(published.out).completed,[mergedFile.id]);
 const withPeer=local.replace("last","peer change"+"\x7f".repeat(11000));
 assert.equal(readFileSync(original,"utf8"),withPeer.replace("selected task seed","primary change"));
 assert.notEqual((await blockAction("apply",chosen.revision,[0,1])).status,200);
 const installedBlocks=(await operator()).body.changes[1];
 assert.equal(installedBlocks.state,"blocks");
 assert.equal(installedBlocks.blockMode,"merge");
 assert.deepEqual(installedBlocks.appliedBlocks,[0,1]);
 // Moving just the partner into its archive invalidates a prepared
 // inverse. A fresh plan must still recover the exact same contributor.
 const beforeMove=await reviewBlocks("undo-merged-blocks",[0]);
 assert.equal(beforeMove.status,200);
 assert.deepEqual(beforeMove.body.peer,changePlan.body.peer);
 const peerInspection=await post("tasks/action",{thread,action:"inspect",id:fourth.native});
 assert.equal(peerInspection.status,200);
 const peerRevision=peerInspection.body.native.reservations[0].revision;
 const moved=await post("tasks/action",{thread,action:"release",id:fourth.native,revision:peerRevision,confirm:true});
 assert.equal(moved.status,200);
 assert.equal(moved.body.record.archive,fourth.native+"."+peerRevision);
 assert.notEqual((await blockAction("undo",beforeMove.body.revision,[0])).status,200);
 assert.equal(readFileSync(original,"utf8"),withPeer.replace("selected task seed","primary change"));
 const inverse=await cli(["review",second.native,"--undo-merged-blocks="+mergedFile.id+":0"]);
 assert.equal(inverse.code,0,inverse.err);
 const inversePage=JSON.parse(inverse.out);
 assert.deepEqual(inversePage.peer,beforeMove.body.peer);
 assert.notEqual(inversePage.revision,beforeMove.body.revision);
 assert.match(inversePage.preview.blocks[0].text,/-primary change\n\+selected task seed\n/);
 assert.equal((await blockAction("undo",inversePage.revision,[0])).status,200);
 assert.equal(readFileSync(original,"utf8"),withPeer);
 assert.deepEqual((await operator()).body.changes[1].appliedBlocks,[1]);
 const restPlan=await reviewBlocks("undo-merged-blocks",[1]);
 assert.match(restPlan.body.preview.next,/^p1\.0\./);
 assert.equal(restPlan.body.preview.blocks[0].index,1);
 const restEnd=await reviewBlocks("undo-merged-blocks",[1],restPlan.body.preview.next);
 assert.equal(restEnd.status,200);
 assert.deepEqual(restEnd.body.peer,inversePage.peer);
 const undoPeer=await blockAction("undo",restEnd.body.revision,[1]);
 assert.equal(undoPeer.status,200);
 assert.deepEqual(undoPeer.body.peer,inversePage.peer);
 assert.equal(readFileSync(original,"utf8"),local);
 // Transfer to the individual view only after the combined receipt closes.
 const single=await cli(["review",second.native,"--blocks="+mergedFile.id+":0"]);
 assert.equal(single.code,0,single.err);
 assert.equal((await blockAction("apply",JSON.parse(single.out).revision,[0],"blocks")).status,200);
 assert.equal(readFileSync(original,"utf8"),local.replace("selected task seed","primary change"));
 const restorePlan=await reviewBlocks("undo-blocks",[0]);
 const restore=await cli(["undo",second.native,restorePlan.body.revision,"--confirm-blocks="+mergedFile.id+":0"]);
 assert.equal(restore.code,0,restore.err);
 assert.equal(readFileSync(original,"utf8"),local);
 writeFileSync(original,baseline);
 const rivalFile=rival.body.changes[0].id;
 const firstPage=await post("tasks/action",{thread,action:"review",id:fourth.native,view:"file",file:rivalFile});
 assert.equal(firstPage.status,200);const firstPart=firstPage.body.preview;
 assert.match(firstPart.next,/^p1\.0\.65536\.[a-f0-9]{96}$/);
 const continuePage=()=>cli(["review",fourth.native,"--file="+rivalFile,"--cursor="+firstPart.next]);
 const tail=await continuePage();assert.equal(tail.code,0,tail.err);
 const lastPage=JSON.parse(tail.out);assert.equal(lastPage.revision,firstPage.body.revision);
 assert.equal(lastPage.preview.next,undefined);assert.equal(lastPage.preview.blocks[0].offset,65536);
 assert.equal(firstPart.header+firstPart.blocks[0].text+lastPage.preview.blocks[0].text,rival.body.changes[0].diff);
 const readPage=()=>post("tasks/action",{thread,action:"review",id:second.native,view:"file",file:change.id});
 const filePage=await readPage();assert.equal(filePage.status,200);
 const page=filePage.body.preview;
 assert.equal(page.mode,"file");assert.equal(page.total,1);assert.equal(page.file,change.id);
 assert.equal(page.header+page.blocks[0].text,change.diff);assert.equal(page.next,undefined);
 const cliPage=await cli(["review",second.native,"--file="+change.id]);assert.equal(cliPage.code,0,cliPage.err);
 assert.deepEqual(JSON.parse(cliPage.out).preview,page);
 // Restoring the bytes did not restore the seed's change time. Refresh the
 // whole-file revision before checking confirmation and policy revocation.
 const renewed=await operator();assert.equal(renewed.status,200);
 assert.equal(renewed.body.changes[0].id,change.id);
 assert.notEqual(renewed.body.revision,draft.body.revision);
 const action={thread,action:"apply",id:second.native,revision:renewed.body.revision,files:[change.id]};
 assert.notEqual((await post("tasks/action",{...action,revision:filePage.body.revision,confirm:true})).status,200);
 assert.notEqual((await post("tasks/action",action)).status,200);
 assert.equal(existsSync(proof),false);
 const confirm=()=>post("tasks/action",{...action,confirm:true});
 assert.notEqual((await post("tasks/action",{...action,revision:action.revision.slice(0,64),confirm:true})).status,200);
 assert.equal(existsSync(proof),false);
 const rules=join(project,".pi/sepia");mkdirSync(rules,{recursive:true});
 const policy=join(rules,"permissions.json");
 writeFileSync(policy,JSON.stringify({deny:["read(proof.txt)"]}));
 assert.notEqual((await readPage()).status,200);
 assert.notEqual((await mergePage(change.id)).status,200);
 const deniedTail=await continuePage();assert.notEqual(deniedTail.code,0);
 assert.ok(!deniedTail.out.includes("preview")&&!deniedTail.out.includes("competing task result"));
 const blocked=await operator();assert.equal(blocked.status,200);
 assert.equal(blocked.body.changes[0].state,"blocked");assert.deepEqual(blocked.body.changes[0],{state:"blocked"});
 assert.notEqual((await confirm()).status,200);assert.equal(existsSync(proof),false);
 unlinkSync(policy);
 writeFileSync(proof,"local edit");
 assert.equal((await operator()).body.changes[0].state,"conflict");
 assert.notEqual((await confirm()).status,200);assert.equal(readFileSync(proof,"utf8"),"local edit");
 unlinkSync(proof);
 const fresh=await operator();action.revision=fresh.body.revision;
 const applied=await confirm();assert.equal(applied.status,200,JSON.stringify(applied.body));assert.equal(applied.body.status,"complete");
 assert.equal(readFileSync(proof,"utf8"),"isolated task result");
 assert.notEqual((await post("tasks/action",{thread,action:"apply",id:fourth.native,revision:rival.body.revision,files:[rival.body.changes[0].id],confirm:true})).status,200);
 assert.equal(readFileSync(proof,"utf8"),"isolated task result");
 assert.notEqual((await confirm()).status,200);
 assert.equal(existsSync(join(slot,"control/workspace/current/proof.txt")),false);
 const viaCLI=await cli(["review",second.native]);assert.equal(viaCLI.code,0,viaCLI.err);
 const pending=JSON.parse(viaCLI.out);assert.equal(pending.changes[0].state,"undo");
 const args=["undo",second.native,pending.revision];
 assert.notEqual((await cli(args)).code,0);assert.equal(existsSync(proof),true);
 const undo=await cli([...args,"--confirm="+change.id]);assert.equal(undo.code,0,undo.err);assert.equal(JSON.parse(undo.out).status,"complete");
 assert.equal(existsSync(proof),false);
 const result=(await operator()).body;assert.equal(result.changes[0].lastAction,"undo");
 assert.equal(taskTwo,3);assert.equal(rootCalls,calls);
 const seen=(await post("tasks/action",{thread,action:"inspect",id:second.native})).body;
 const revision=seen.native.reservations[0].revision;
 assert.notEqual((await post("tasks/action",{thread,action:"release",id:second.native,revision:"0".repeat(64),confirm:true})).status,200);
 const archived=await post("tasks/action",{thread,action:"release",id:second.native,revision,confirm:true});assert.equal(archived.status,200,JSON.stringify(archived.body));assert.equal(archived.body.record.phase,"archived");assert.equal(archived.body.record.publication,"confirmed");
 const afterArchive=await readMerge();assert.equal(afterArchive.code,0,afterArchive.err);
 assert.equal(JSON.parse(afterArchive.out).preview.merge.status,"clean");
 // Retain both confirmed archives for a combined review in Chromium.
 const archive=(await post("tasks/action",{thread,action:"inspect",id:second.native})).body;
 assert.equal(archive.native.reservations[0].id,archived.body.record.archive);
 assert.match(archive.native.reservations[0].revision,/^[a-f0-9]{64}$/);
 assert.equal((await post("tasks/action",{thread,action:"launch",task:"t3,t6"})).status,202);
 let third:any;for(let i=0;i<1200;i++){const view=await post("tasks",{thread});third=view.body.attempts?.find((r:any)=>r.task==="t3");if(third?.phase==="running"&&cancelQuestion&&siblingStarted||third&&!["reserved","running"].includes(third.phase))break;if(errors.length)break;await sleep(25);}
 assert.equal(errors.length,0,errors.join("; "));assert.equal(third?.phase,"running",JSON.stringify({phase:third?.phase,revision:third?.revision,outcome:third?.outcome,native:third?.native,providerTurns:taskThree,question:!!cancelQuestion,slot:third?.native?existsSync(join(data,"sandbox-v1/slots",third.native)):false}));assert.ok(cancelQuestion);assert.ok(siblingStarted);assert.ok(openDialogs.has(cancelQuestion));
 const liveLeaves=readdirSync(process.env.SEPIA_TEST_CGROUP).filter(name=>name.startsWith("tasks-")).map(name=>join(process.env.SEPIA_TEST_CGROUP!,name,"product-"+third.native)).filter(existsSync);assert.equal(liveLeaves.length,1,"running task must have its exact native resource leaf");
 const stopped=await post("tasks/action",{thread,action:"stop",id:third.native});assert.equal(stopped.status,200,JSON.stringify(stopped.body));assert.equal(stopped.body.stopped,true);assert.equal(existsSync(liveLeaves[0]!),false,"stop acknowledged with its exact worker leaf still present");assert.notEqual(stopped.body.record.outcome,"completed");
 const stoppedView=await post("tasks/action",{thread,action:"inspect",id:third.native});assert.equal(stoppedView.status,200,JSON.stringify(stoppedView.body));assert.equal(stoppedView.body.native.reservations.length,1);assert.equal(stoppedView.body.native.reservations[0].id,third.native);assert.equal(stoppedView.body.native.reservations[0].state,"idle");
 for(let i=0;i<200&&openDialogs.has(cancelQuestion);i++)await sleep(25);assert.equal(openDialogs.has(cancelQuestion),false,"stopped task left its permission dialog open");
 assert.equal(existsSync(join(data,"sandbox-v1/slots",third.native,"control/workspace/current/cancelled.txt")),false);assert.equal(existsSync(join(project,"cancelled.txt")),false);assert.ok(taskThree>=1);
 const late=await post("answer",{thread,response:{type:"extension_ui_response",id:cancelQuestion,value:"Allow once"}});assert.equal(late.status,409);assert.match(JSON.stringify(late.body),/answer.notFirst/);
 resumeSibling.resolve();
 let sixth:any;
 for(let i=0;i<600;i++){
  const view=await post("tasks",{thread});sixth=view.body.attempts?.find((r:any)=>r.task==="t6");
  if(sixth?.phase==="settled")break;
  await sleep(25);
 }
 assert.equal(sixth?.run,third.run);assert.equal(sixth.outcome,"completed");assert.equal(sixth.publication,"confirmed");
 const entriesOfCancelledRun=()=>{const text=readFileSync(join(slot,"data",session),"utf8");return text.slice(0,text.lastIndexOf("\n")).split("\n").filter(Boolean).map(line=>JSON.parse(line)).filter(row=>row.type==="custom"&&row.customType==="sepia-ultracode-run-v1"&&row.data?.id===third.run);};
 let cancelledEntries:any[]=[],lastTask:any;
 for(let i=0;i<600;i++){cancelledEntries=entriesOfCancelledRun();lastTask=cancelledEntries.flatMap(row=>row.data.taskDelta??[]).findLast(task=>task.id==="t3");if(["failed","stopped","interrupted","budget"].includes(cancelledEntries.at(-1)?.data.status)&&lastTask?.status==="interrupted")break;await sleep(25);}
 assert.ok(cancelledEntries.length>0);assert.ok(["failed","stopped","interrupted","budget"].includes(cancelledEntries.at(-1).data.status),"runner did not settle before thread closure");assert.equal(lastTask?.status,"interrupted");
 for(const row of cancelledEntries){assert.notEqual(row.data.status,"completed");if(row.data.taskPublication?.plan.task==="t3")assert.notEqual(row.data.taskPublication.checkpoint.outcome,"completed");for(const task of row.data.taskDelta??[])if(task.id==="t3")assert.notEqual(task.status,"completed");}
 const peerReview=await cli(["review",sixth.native]);assert.equal(peerReview.code,0,peerReview.err);
 assert.deepEqual(JSON.parse(peerReview.out).changes,[]);
 const beforeBudget=await post("budget",{thread});
 assert.equal(beforeBudget.status,200);
 const lower={thread,action:"set",revision:beforeBudget.body.revision,maxTokens:"0"};
 assert.equal((await post("budget",lower)).status,400);
 assert.equal((await post("budget",{...lower,confirm:true,session:ownerID})).status,400);
 const closed=await post("budget",{...lower,confirm:true});
 assert.equal(closed.status,200);
 assert.equal(closed.body.remaining.tokens,0);
 assert.deepEqual(closed.body.alerts,[{dimension:"tokens",reason:"exhausted"}]);
 assert.equal(closed.body.calls,beforeBudget.body.calls);
 assert.equal((await post("budget",{...lower,confirm:true})).body.error,"budget.stale");
 assert.equal(providerBudget(agent,ownerID).limits.maxTokens,0);
 assert.equal((await post("end",{thread})).status,200);await reader.cancel();await watch;
 const made=await post("new",{path:project});assert.equal(made.status,201,JSON.stringify(made.body));
 assert.equal((await post("command",{thread:made.body.id,command:{type:"prompt",message:"GUI transcript lookup"}})).status,200);
 let guiSession:string|undefined;
 for(let i=0;i<600;i++){
  const files=readdirSync(join(slot,"data")).filter(name=>name!==session&&name.endsWith(".jsonl"));
  if(files.length===1&&readFileSync(join(slot,"data",files[0]!),"utf8").includes("GUI transcript lookup")){
   const state=await post("command",{thread:made.body.id,command:{type:"get_state"}});if(state.body.data?.isStreaming===false){guiSession=files[0];break;}
  }
  await sleep(25);
 }
 assert.equal((await post("budget",{thread:made.body.id})).body.limits.maxTokens,maxTokens);
 assert.ok(guiSession);assert.match(guiSession,/^\d{4}-.*_.*\.jsonl$/);
 assert.equal((await post("end",{thread:made.body.id})).status,200);
 const callsBeforeList=rootCalls,listedGUI=await cli(["list"],guiSession);assert.equal(listedGUI.code,0,listedGUI.err);assert.deepEqual(JSON.parse(listedGUI.out).attempts,[]);assert.equal(rootCalls,callsBeforeList);
 gui.child.kill("SIGTERM");await bounded(gui.done,gui.child,"shutdown");
 // Use a fresh launch address in a disposable browser. The previous address
 // belonged to the HTTP client. Nothing reads a key from the browser.
 writeFileSync(original,local);
 const callsBeforePicker=providerBudget(agent,ownerID).calls;
 const publicGUI=start(["self","gui"]);
 let entry="";
 for(let n=0;n<600&&!entry&&publicGUI.child.exitCode===null;n++){
  entry=publicGUI.out().match(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/)?.[0]??"";
  if(!entry)await sleep(25);
 }
 assert.ok(entry,"strict task GUI did not reopen");
 const browser=await startBrowser(join(root,"browser"),"en");
 try {
  await browser.viewport(1440,900);
  await browser.navigate(entry);
  await reviewInBrowser(browser,entries[0].title,original,proof,local,withPeer);
 } finally {
  await browser.close();
  publicGUI.child.kill("SIGTERM");
  await bounded(publicGUI.done,publicGUI.child,"browser shutdown");
 }
 assert.equal(rootCalls,callsBeforeList,"reviewing and confirming blocks called a provider");
 assert.equal(providerBudget(agent,ownerID).calls,callsBeforePicker);
 assert.equal(new TaskWorkspaceStore(agent).list(ownerID).find(r=>r.native===second.native)?.phase,"deleted");
 assert.equal(readdirSync(process.env.SEPIA_TEST_CGROUP).filter(name=>name.startsWith("tasks-")||name.startsWith("task-")).length,0,"task scopes left after owned shutdown");
 assert.ok(workerTools.length>=5);assert.equal(errors.length,0,errors.join("; "));
});

// Reopen the same strict session in the shipped page. Keep provider access
// exhausted and both archives present until both inverses are complete.
async function reviewInBrowser(browser: Browser, title: string, original: string, proof: string, local: string, withPeer: string) {
 await browser.until('!document.querySelector("#new").disabled && !location.hash', 15_000);
 assert.equal(await browser.evaluate('(async () => {' +
  'const { api } = await import("/api.js"); const { openSession } = await import("/sessions.js");' +
  'const list = (await (await api("sessions")).json()).groups.flatMap(g => g.sessions);' +
  'const entries = list.filter(entry => entry.title === ' + JSON.stringify(title) + ');' +
  'return entries.length === 1 && await openSession(entries[0]); })()'), true);
 const element = (selector: string, label?: string) =>
  "[...document.querySelectorAll(" + JSON.stringify(selector) + ")].find(e => !e.disabled && e.getClientRects().length" +
  (label ? " && e.textContent.trim() === " + JSON.stringify(label) : "") + ")";
 const click = async (selector: string, label?: string) => {
  const match = element(selector, label);
  await browser.until("!!" + match, 15_000);
  // A clickable offscreen element is not enough. Reveal it and check that
  // a sticky footer, narrow column or another control does not cover it.
  assert.equal(await browser.evaluate('(() => {const e = ' + match + '; e.scrollIntoView({block:"center"});' +
   'const r = e.getBoundingClientRect(); if(!e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))return false;' +
   'e.click();return true;})()'), true, selector + " " + (label ?? ""));
 };
 const shot = async (name: string) => {
  const folder = process.env.SEPIA_GUI_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await browser.screenshot(join(folder, "task-blocks-" + name + ".png"));
 };
 const action = (label: string) => click("#picker button", label);
 const heading = (label: string) => browser.until('document.querySelector("#picker h3")?.textContent === ' + JSON.stringify(label), 15_000);
 const check = (label: string) => click('#picker .block-card input[aria-label="' + label + '"]');
 const fits = async () => {
  assert.equal(await browser.evaluate('["#picker", ".block-frame", ".dock"].every(s => {const e=document.querySelector(s);return e && e.scrollWidth<=e.clientWidth+1;})'),true);
  assert.equal(await browser.evaluate('document.querySelector("#picker").textContent.includes("private local edit")'),false);
 };
 const merge = () => click('#picker button[aria-label="Compare with t2 · seed.txt"]');
 // Supply a saved page in the disposable GUI, then use its real tab and
 // session menu. The list must be reachable without leaving the page.
 await browser.evaluate(`(async () => {
  const { api } = await import("/api.js");
  const { revision } = await (await api("studio", { action: "read" })).json();
  const page = { id: "board", slot: "page", title: "Dashboard", body: { kind: "text", text: "Task board" } };
  await api("studio", { action: "save", revision, design: { layout: {}, widgets: [page] } });
  await (await import("/studio.js")).beginStudio();
 })()`);
 await click("#studio-tabs button", "Dashboard");
 const fullPage = 'document.querySelector("#studio-view.studio-page")?.textContent.includes("Task board") && !document.querySelector(".dock").getClientRects().length';
 await browser.until(fullPage);
 await click("#session-menu-label");
 await click("#task-workspaces");
 await browser.until("!!" + element("#picker button", "t4 · archived"), 15_000);
 await shot("studio");
 await action("Close");
 await browser.until(fullPage);
 await click("#studio-tabs button", "Conversation");
 await browser.until('!!document.querySelector(".dock").getClientRects().length');
 await click("#session-menu-label");
 await click("#task-workspaces");
 await action("t4 · archived");
 await action("Review changes");
 await click('#picker button[aria-label="Compare with t2 · proof.txt"]');
 await browser.until('document.querySelector(".block-warning")?.textContent.includes("different files")', 15_000);
 assert.equal(await browser.evaluate('document.querySelectorAll("#picker input").length'), 0);
 await action("Back to review");
 await merge();
 await heading("Choose blocks");
 await fits();
 assert.deepEqual(await browser.evaluate('[...document.querySelectorAll(".block-origin")].map(e=>e.textContent)'), ["t2","t4"]);
 await shot("merged");
 await browser.viewport(390, 844);
 await fits();
 await shot("narrow");
 const focus = () => browser.evaluate("document.activeElement?.textContent");
 assert.equal(await focus(), "Back to review");
 for (const label of ["Close", "Next page", "Select page"]) {
  await browser.pressTab();
  assert.equal(await focus(), label);
 }
 await check("Apply block 0");
 await browser.pressTab();
 assert.equal(await focus(), "Clear selection");
 await browser.pressTab();
 assert.equal(await focus(), "Review application plan");
 await action("Next page");
 await check("Apply block 1");
 await action("Review application plan");
 await heading("Application plan");
 await fits();
 assert.equal(await browser.evaluate('document.querySelector("#picker").textContent.includes("Continue to confirmation")'), false);
 assert.equal(readFileSync(original, "utf8"), local);
 await action("Next page");
 await action("Continue to confirmation");
 await heading("Apply these blocks?");
 await fits();
 await shot("confirm");
 assert.equal(readFileSync(original, "utf8"), local);
 await action("Confirm application");
 await heading("Changes recorded");
 const both = withPeer.replace("selected task seed", "primary change");
 assert.equal(readFileSync(original, "utf8"), both);
 await browser.viewport(1440, 900);
 await browser.systemScheme("dark");
 for (const index of [0,1]) {
  await action("Back to review");
  await merge();
  await heading("Choose blocks");
  await check("Undo block " + index);
  await action("Review undo plan");
  await heading("Undo plan");
  if (index === 1) await action("Next page");
  await action("Continue to confirmation");
  await heading("Undo these blocks?");
  await fits();
  if (index === 0) await shot("undo");
  assert.equal(readFileSync(original, "utf8"), index === 0 ? both : withPeer);
  await action("Confirm undo");
  await heading("Changes recorded");
  assert.equal(readFileSync(original, "utf8"), index === 0 ? withPeer : local);
 }
 // Replacing an unoccupied target between plan and confirmation cannot
 // clobber the human's file or quietly retry the operation.
 await action("Back to review");
 await click('#picker button[aria-label="Review blocks · proof.txt"]');
 await check("Apply block 0");
 await action("Review application plan");
 await action("Next page");
 await action("Continue to confirmation");
 assert.equal(existsSync(proof), false);
 writeFileSync(proof, "local addition", { flag: "wx" });
 await action("Confirm application");
 await heading("Result unconfirmed");
 assert.equal(readFileSync(proof, "utf8"), "local addition");
 unlinkSync(proof);
 await action("Close");
 await click("#session-menu-label");
 await click("#task-workspaces");
 await action("t2 · archived");
 await action("Permanently delete the archive");
 await action("Confirm");
 // The loading screen has the same title as the list. Only the refreshed
 // list offers a new launch after deletion has settled.
 await browser.until("!!" + element("#picker button", "Launch isolated attempt"), 15_000);
 await heading("Task workspaces");
 const phase = await browser.evaluate('(async () => { const {api} = await import("/api.js"); const {selectedThread} = await import("/threads.js");' +
  'return (await (await api("tasks", {thread:selectedThread()})).json()).attempts.find(row=>row.task==="t2").phase; })()');
 assert.equal(phase, "deleted");
 assert.equal(readFileSync(original, "utf8"), local);
 await action("Close");
 await click("#session-menu-label");
 await click("#end");
 await browser.until('document.querySelector("#session-actions-anchor").hidden', 15_000);
}
