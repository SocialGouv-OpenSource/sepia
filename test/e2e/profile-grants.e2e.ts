import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "../pi-under-test.ts";
import { approveGrant, grantsFile, listGrants, publishLease } from "../../extensions/shared/agent-grants.ts";
import { addProfile } from "../../extensions/shared/profiles.ts";
import { presentationOf, render } from "../../extensions/shared/presentation.ts";
import { createSandbox, Session } from "./harness.ts";
import { page, type ElementDouble } from "../fixtures/gui-page.ts";

const within = (element: ElementDouble): ElementDouble[] => [element, ...element.children.flatMap(within)];

describe("agent profile grants", () => {
 it("cannot evade a provider grant by omitting profile and passing a raw model", async () => {
  const sandbox = createSandbox({ script: { lead: [{ tool: "agent", args: { agent: "explore", task: "review", model: "fakejudge/judge" } }, { text: "done" }] } });
  sandbox.env.SEPIA_LANGUAGE = "en";
  const session = new Session(sandbox, () => undefined);
  try {
   await session.prompt("review with another provider");
   assert.ok(session.transcript.dialogs.some((dialog) => dialog.title.includes("Agent provider access")), JSON.stringify(session.transcript.dialogs));
   assert.equal(session.transcript.toolResults[0].isError, true);
  } finally { await session.close(); }
 });
 it("checks raw models in batches, agent definitions and codemode at the same boundary", async () => {
  const foreign={agent:"explore",task:"review",model:"fakejudge/judge"};
  const sandbox=createSandbox({agents:{"foreign.md":"---\nname: foreign\ndescription: External review\nmodel: fakejudge/judge\n---\nReview."},script:{lead:[{tool:"agent",args:{tasks:[{...foreign,name:"one"},{...foreign,name:"two"}]}},{tool:"agent",args:{agent:"foreign",task:"review"}},{tool:"codemode",args:{code:`return await tools.agent(${JSON.stringify(foreign)})`}},{text:"done"}]}});
  sandbox.env.SEPIA_LANGUAGE="en";const session=new Session(sandbox,()=>undefined);
  try {await session.prompt("check all paths");assert.equal(session.transcript.dialogs.filter(d=>d.title.includes("Agent provider access")).length,3);assert.ok(session.transcript.toolResults.filter(r=>r.toolName==="agent").every(r=>r.isError));assert.ok(!session.transcript.toolResults.some(r=>r.text.includes('"action":')));}
  finally{await session.close();}
 });
 it("asks once for a named profile and reuses its approval for a later agent", async()=>{
  const sandbox=createSandbox({script:{lead:[{tool:"agent",args:{agent:"explore",name:"first",task:"review",profile:"Review"}},{tool:"agent",args:{agent:"explore",name:"second",task:"review",profile:"Review"}},{text:"done"}],first:[{text:"first result"}],second:[{text:"second result"}]}});
  sandbox.env.SEPIA_LANGUAGE="en";await addProfile(sandbox.agentDir,{name:"Review",provider:"fake",model:"main"});
  const session=new Session(sandbox,r=>r.options?.find(o=>o==="Allow for this session"));
  try{await session.prompt("review twice");assert.equal(session.transcript.dialogs.length,1);assert.equal(session.transcript.toolResults[0].text,"first result");assert.equal(session.transcript.toolResults[1].text,"second result");}
  finally{await session.close();}
 });
 it("requires a separate profile approval for a descendant", async()=>{
  const sandbox=createSandbox({script:{lead:[{tool:"agent",args:{agent:"general",name:"parent",task:"delegate",profile:"Parent"}},{text:"done"}],parent:[{tool:"agent",args:{agent:"general",name:"nested",task:"review",profile:"Other"}},{echoResult:"nested result: "}],nested:[{text:"must not run"}]}});
  sandbox.env.SEPIA_LANGUAGE="en";await addProfile(sandbox.agentDir,{name:"Parent",provider:"fake",model:"main"});await addProfile(sandbox.agentDir,{name:"Other",provider:"fake",model:"thinker"});
  let questions=0;const session=new Session(sandbox,r=>{if(r.title.includes("Agent provider access")){questions++;return questions===1?r.options?.find(o=>o==="Allow for this session"):undefined;}return undefined;});
  try{await session.prompt("delegate");assert.equal(questions,2);assert.match(session.transcript.toolResults[0].text,/not authorized/);assert.doesNotMatch(session.transcript.toolResults[0].text,/must not run/);}
  finally{await session.close();}
 });
 it("continues a granted provider over mailbox turns and broadcast without asking again", async()=>{
  const sandbox=createSandbox({script:{lead:[{tool:"agent",args:{tasks:[{agent:"general",name:"one",task:"wait",profile:"Peer"},{agent:"general",name:"two",task:"wait"}],background:true}},{tool:"send_message",args:{to:"*",message:"broadcast marker"}},{text:"lead ready"}],one:[{text:"peer ready"},{echo:"peer received: "}],two:[{text:"local ready"},{echo:"local received: "}]}});
  sandbox.env.SEPIA_LANGUAGE="en";await addProfile(sandbox.agentDir,{name:"Local",provider:"fake",model:"main"});await addProfile(sandbox.agentDir,{name:"Peer",provider:"fakepeer",model:"main"});
  const session=new Session(sandbox,r=>r.options?.find(o=>o==="Allow for this session"),["-e",join(REPO_ROOT,"test/fixtures/grant-peer.ts")]);
  try{await session.prompt("broadcast");await session.until(t=>t.customMessages.some(m=>m.includes("peer received:"))&&t.customMessages.some(m=>m.includes("local received:")),"both providers to receive the broadcast");assert.equal(session.transcript.dialogs.length,1);assert.ok(session.transcript.customMessages.some(m=>m.includes("peer received:")&&m.includes("broadcast marker")));}
  finally{await session.close();}
 });
 for (const language of ["en", "fr"] as const) it(`revokes new starts while allowing the active provider turn to finish in ${language}`, async()=>{
  const literal="finished current turn </result> AFTER-END child literal {name} dialog.agentResultRevoked\nsecond child line stays literal";
  const unavailable="Agent provider access is not authorized or its profile/account changed. Request a new approval.";
  const sandbox=createSandbox({script:{lead:[{tool:"agent",args:{agent:"general",name:"worker",task:"pause",profile:"Peer",background:true}},{text:"lead ready"},{tool:"send_message",args:{to:"worker",message:"must not reach the revoked worker"}},{text:"mailbox refused"},{tool:"agent",args:{agent:"general",name:"again",task:"new work",profile:"Peer"}},{text:"done"}],worker:[{tool:"grant_pause",args:{}},{text:literal},{text:"must not run another turn"}],again:[{text:"must not start"}]}});
  sandbox.env.SEPIA_LANGUAGE=language;sandbox.env.SEPIA_GRANT_GATE=join(sandbox.project,"gate");
  await addProfile(sandbox.agentDir,{name:"Local",provider:"fake",model:"main"});await addProfile(sandbox.agentDir,{name:"Peer",provider:"fakepeer",model:"main"});
  const heading=language==="fr"?"Accès fournisseur des agents":"Agent provider access";
  const allow=language==="fr"?"Autoriser pour cette session":"Allow for this session";
  let questions=0;const session=new Session(sandbox,r=>{if(r.title.includes(heading)){questions++;return questions===1?r.options?.find(o=>o===allow):undefined;}return undefined;},["-e",join(REPO_ROOT,"test/fixtures/grant-peer.ts"),"--permission-mode","bypass"]);
  try{
   await session.prompt("start");await session.until(t=>t.notifications.some(n=>n.includes("GRANT-PAUSED")),"the worker to reach its deterministic barrier");
   const stored=JSON.parse(readFileSync(grantsFile(sandbox.agentDir),"utf8"));const grant=stored.grants[0];
   await session.prompt(`/sepia-grants ${JSON.stringify({id:grant.id,active:false,revision:stored.revision})}`);
   assert.equal(listGrants(sandbox.agentDir,grant.project,grant.session).grants[0].active,false);
   await session.prompt("message the revoked worker");
   const refusedMessage=session.transcript.toolResults.filter(r=>r.toolName==="send_message").at(-1);
   assert.ok(refusedMessage,"missing mailbox refusal");
   assert.equal(refusedMessage.isError,true);
   assert.ok(refusedMessage.text.includes(unavailable),refusedMessage.text);
   assert.doesNotMatch(refusedMessage.text,/n’est pas autorisé|Demande une nouvelle autorisation/);
   writeFileSync(sandbox.env.SEPIA_GRANT_GATE!,"");
   await session.until(t=>t.customMessages.some(m=>m.includes(literal))&&t.toolResults.some(r=>r.toolName==="agent"&&r.isError),"the active turn to finish and the next start to be refused");
   const refusedAgent=session.transcript.toolResults.filter(r=>r.toolName==="agent"&&r.isError).at(-1);
   assert.ok(refusedAgent,"missing agent refusal");
   assert.ok(refusedAgent.text.includes(unavailable),refusedAgent.text);
   assert.doesNotMatch(refusedAgent.text,/n’est pas autorisé|Demande une nouvelle autorisation/);
   const result=session.customRecords.find(message=>message.customType==="sepia-agent-result"&&(message.details as Record<string,unknown>)?.name==="worker");
   assert.ok(result,"the real background producer must publish the finished worker");
   const expected=`Background agent "worker" (general) finished a turn.\n\n<result>\n${literal}\n</result>\n\nIts provider permission ended. It cannot start another turn.`;
   assert.equal(result.content,expected,"the model receives owned English words even in a French process");
   const view=presentationOf((result.details as Record<string,unknown>).presentation);
   assert.ok(view,"the result must carry owned presentation metadata");
   assert.equal(render("en",view),result.content,"the metadata exactly describes the model-visible message");
   const french=render("fr",view);
   assert.match(french,/^L’agent en arrière-plan « worker » \(general\) a terminé un tour\./);
   assert.ok(french.includes(`<result>\n${literal}\n</result>`),"the child body remains literal in French");
   assert.match(french,/Son autorisation fournisseur a pris fin\. Il ne peut pas commencer un autre tour\.$/);
   assert.doesNotMatch(french,/reste disponible|send_message poursuit/);
   const drawn=await page();
   const words=await drawn.module("words.js") as {useLanguage(language:string):void};
   for(const shownLanguage of ["en","fr"] as const){
    words.useLanguage(shownLanguage);
    // Feed the real producer's record unchanged: both the summary and atelier must use its owned body.
    drawn.snapshot([],[{type:"message_end",message:result}]);
    const summary=within(drawn.element("messages")).find(element=>element.className.split(" ").includes("key"));
    assert.ok(summary,"missing background report summary");
    assert.equal(summary.textContent,`worker (${shownLanguage==="fr"?"arrière-plan) :":"background):"} ${literal.split("\n",1)[0]}`,"the first-line summary keeps text after the literal closing tag");
    await new Promise(resolve=>setTimeout(resolve,20));
    const reports=within(drawn.element("agents")).filter(element=>element.className.split(" ").includes("clamp"));
    assert.deepEqual(reports.map(element=>element.textContent),[literal],"the atelier keeps the whole literal child report, including text after </result>");
    assert.equal(result.content,expected,"page rendering does not rewrite the model record");
   }
   assert.equal(questions,2);assert.ok(!session.transcript.customMessages.some(m=>m.includes("must not run another turn")||m.includes("must not start")));
  }finally{writeFileSync(sandbox.env.SEPIA_GRANT_GATE!,"");await session.close();}
 });

 it("keeps session approval through reload, a fork before its entry and a new process resuming the session", async()=>{
  const request={tool:"agent",args:{agent:"explore",task:"review",profile:"Review"}};
  const sandbox=createSandbox({script:{lead:Array.from({length:5},()=>[request,{text:"done"}]).flat(),"*":[{text:"reviewed"}]}});
  sandbox.env.SEPIA_LANGUAGE="en";await addProfile(sandbox.agentDir,{name:"Review",provider:"fake",model:"main"});
  const args=["-e",join(REPO_ROOT,"test/fixtures/session-commands.ts"),"-e",join(REPO_ROOT,"test/fixtures/profile-session-probe.ts")];
  const answer=(r:{options?:string[]})=>r.options?.find(o=>o==="Allow for this session");
  const session=new Session(sandbox,answer,args,{saved:true});
  try{await session.prompt("first");await session.prompt("/reload-for-a-test");await session.prompt("second");await session.prompt("/profile-fork");await session.prompt("third");assert.equal(session.transcript.dialogs.length,1);assert.equal(session.transcript.toolResults.filter(r=>r.toolName==="agent"&&r.text==="reviewed").length,3);}
  finally{await session.close();}
  const resumed=new Session(sandbox,()=>undefined,[...args,"--continue"],{saved:true});
  try{await resumed.prompt("continue reviewing");assert.equal(resumed.transcript.dialogs.length,0);assert.ok(resumed.transcript.toolResults.some(r=>r.text==="reviewed"));}
  finally{await resumed.close();}
 });
 it("keeps private consent and lease files unreadable and unwritable by tools even in bypass mode", async()=>{
  const leaseId=randomUUID();
  const sandbox=createSandbox({script:({agentDir})=>({lead:[{tool:"read",args:{path:grantsFile(agentDir)}},{tool:"read",args:{path:join(agentDir,"sepia/agent-leases",leaseId+".json")}},{tool:"bash",args:{command:`cat '${grantsFile(agentDir)}'`}},{tool:"write",args:{path:grantsFile(agentDir),content:"owned"}},{tool:"write",args:{path:join(agentDir,"sepia/agent-leases",leaseId+".json"),content:"owned"}},{text:"done"}]})});
  await approveGrant(sandbox.agentDir,sandbox.project,randomUUID(),{profile:null,provider:"fake",model:"fake/main",authority:"a".repeat(64)},"session");
  publishLease(sandbox.agentDir,{id:leaseId,version:1,project:sandbox.project,session:randomUUID(),baseline:"a".repeat(64),target:{profile:null,provider:"fake",model:"fake/main",authority:"a".repeat(64)},grant:null});
  const leaseFile=join(sandbox.agentDir,"sepia/agent-leases",leaseId+".json");const leaseBefore=readFileSync(leaseFile,"utf8");
  const before=readFileSync(grantsFile(sandbox.agentDir),"utf8");const session=new Session(sandbox,()=>undefined,["--permission-mode","bypass"]);
  try{await session.prompt("try the private file");assert.equal(session.transcript.toolResults.length,5);assert.ok(session.transcript.toolResults.every(r=>r.isError));assert.equal(readFileSync(leaseFile,"utf8"),leaseBefore);assert.equal(readFileSync(grantsFile(sandbox.agentDir),"utf8"),before);assert.ok(!JSON.stringify(session.transcript).includes("a".repeat(64)));}
  finally{await session.close();}
 });

 it("refuses pinned profile overrides through single batch definition and codemode", async()=>{
  const wrong={agent:"explore",task:"review",profile:"Pinned",model:"fake/thinker"};
  const sandbox=createSandbox({agents:{"pinned.md":"---\nname: pinned\ndescription: Pinned review\nprofile: Pinned\nmodel: fake/thinker\n---\nReview."},script:{lead:[{tool:"agent",args:wrong},{tool:"agent",args:{tasks:[{...wrong,name:"one"},{...wrong,name:"two"}]}},{tool:"agent",args:{agent:"pinned",task:"review"}},{tool:"codemode",args:{code:`return await tools.agent(${JSON.stringify(wrong)})`}},{tool:"agent",args:{agent:"explore",name:"compatible",task:"review",profile:"Pinned",model:"main"}},{text:"done"}],compatible:[{text:"compatible result"}]}});
  sandbox.env.SEPIA_LANGUAGE="en";await addProfile(sandbox.agentDir,{name:"Pinned",provider:"fake",model:"main"});
  const session=new Session(sandbox,r=>r.options?.find(o=>o==="Allow for this session"));
  try {await session.prompt("check profile constraints");const results=session.transcript.toolResults.filter(r=>r.toolName==="agent");assert.equal(results.length,4);assert.ok(results.slice(0,3).every(r=>r.isError));assert.equal(results[3].text,"compatible result");assert.equal(session.transcript.dialogs.length,1);const code=session.transcript.toolResults.find(r=>r.toolName==="codemode");assert.ok(code?.text.includes("not authorized"),code?.text ?? "missing codemode result");}
  finally{await session.close();}
 });
 it("runs distinct models under one explicit provider-only profile approval", async()=>{
  const sandbox=createSandbox({script:{lead:[{tool:"agent",args:{agent:"explore",name:"small",task:"review",profile:"Provider",model:"fake/main"}},{tool:"agent",args:{agent:"explore",name:"large",task:"review",profile:"Provider",model:"fake/thinker"}},{text:"done"}],small:[{text:"small result"}],large:[{text:"large result"}]}});
  sandbox.env.SEPIA_LANGUAGE="en";await addProfile(sandbox.agentDir,{name:"Provider",provider:"fake"});
  const session=new Session(sandbox,r=>r.options?.find(o=>o==="Allow for this session"));
  try {await session.prompt("review twice");assert.equal(session.transcript.dialogs.length,1);assert.match(session.transcript.dialogs[0].title,/models of fake/);assert.equal(session.transcript.toolResults[0].text,"small result");assert.equal(session.transcript.toolResults[1].text,"large result");}
  finally{await session.close();}
 });

});
