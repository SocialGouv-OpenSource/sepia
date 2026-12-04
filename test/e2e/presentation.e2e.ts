import assert from "node:assert/strict";
import { it } from "node:test";
import { createSandbox, Session } from "./harness.ts";
import { QUESTION_KEY, questionIn, matchesQuestion } from "../../extensions/shared/question-presentation.ts";
import { presentationOf, render } from "../../extensions/shared/presentation.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { GUI_PAGE } from "../../extensions/shared/dialogs.ts";

it("keeps every page of a large relayed write localizable with unchanged final refusal", async () => {
 const body = "literal child text ".repeat(12_000);
 const sandbox = createSandbox({ script: {
  lead: [{tool:"agent",args:{agent:"general",task:"write",name:"worker"}},{text:"lead done"}],
  worker: [{tool:"write",args:{path:"large.txt",content:body}},{text:"model remains literal"}],
 }});
 sandbox.env.SEPIA_GUI_HOST="1"; sandbox.env.SEPIA_LANGUAGE="en";
 const session = new Session(sandbox, request => request.options?.find(value => value.startsWith("Continue")) ?? request.options?.find(value => value === "Deny"));
 try {
  const transcript = await session.prompt("go");
  assert.ok(transcript.dialogs.length > 1, "the large write must be paged");
  const views = transcript.widgets.filter(widget => widget.key === QUESTION_KEY).map(widget => questionIn(widget.lines)).filter(value => value !== undefined);
  const pieces: string[] = [];
  for (const [index, dialog] of transcript.dialogs.entries()) {
   const view = views.find(view => matchesQuestion({method:"select", ...dialog}, view));
   assert.ok(view, `missing presentation for page ${index + 1}`);
   assert.match(render("en", view.title), /^\[worker\] Approval required/);
   assert.match(render("fr", view.title), /^\[worker\] Autorisation requise/);
   assert.ok(typeof view.title === "object" && "key" in view.title && view.title.key === "dialog.pageTitle");
   const part = view.title.params.part;
   const literal = typeof part === "object" && "list" in part ? part.list[0] : part;
   pieces.push(render("en", literal));
   assert.equal(render("en", literal), render("fr", literal));
   if (typeof part === "object" && "list" in part) {
    assert.match(render("en", part.list[1]), /Proposed rule/);
    assert.match(render("fr", part.list[1]), /Règle proposée/);
   }
   assert.ok(dialog.title.length <= GUI_PAGE);
   if (index < transcript.dialogs.length - 1) assert.ok(!dialog.options?.includes("Allow once"));
  }
  assert.equal(transcript.dialogs.at(-1)!.answer, "Deny");
  assert.equal(pieces.join(""), body);
  assert.equal(existsSync(join(sandbox.project, "large.txt")), false);
  assert.equal(transcript.toolResults[0].text, "model remains literal");
 } finally { await session.close(); }
});

it("keeps the owned heading of a large command localizable across every page", async () => {
 const command = `touch large-command.txt #*${"literal-command-body ".repeat(13_000)}`;
 const sandbox = createSandbox({script:{lead:[{tool:"bash",args:{command}},{text:"done"}]}});
 sandbox.env.SEPIA_GUI_HOST="1"; sandbox.env.SEPIA_LANGUAGE="en";
 const session = new Session(sandbox, request => request.options?.find(value => value.startsWith("Continue")) ?? request.options?.find(value => value === "Deny"));
 try {
  const transcript = await session.prompt("go");
  assert.ok(transcript.dialogs.length > 1);
  const views = transcript.widgets.filter(widget => widget.key === QUESTION_KEY).map(widget => questionIn(widget.lines)).filter(value => value !== undefined);
  for (const dialog of transcript.dialogs) {
   const view = views.find(view => matchesQuestion({method:"select", ...dialog}, view));
   assert.ok(view);
   assert.match(render("fr", view.title), /^Autorisation requise/);
   assert.ok(dialog.title.length <= GUI_PAGE);
  }
  assert.equal(transcript.dialogs.at(-1)!.answer, "Deny");
  assert.equal(existsSync(join(sandbox.project, "large-command.txt")), false);
 } finally { await session.close(); }
});

it("relays a synthetic subagent's structured question with its own name and unchanged wire choices", async () => {
 const sandbox=createSandbox({script:{lead:[{tool:"agent",args:{agent:"general",task:"write",name:"worker"}},{text:"lead done"}],worker:[{tool:"bash",args:{command:"touch child.txt"}},{text:"model remains literal"}]}});
 sandbox.env.SEPIA_GUI_HOST="1";sandbox.env.SEPIA_LANGUAGE="en";
 const session=new Session(sandbox,request=>request.options?.find(value=>value==="Deny"));
 try{
  const transcript=await session.prompt("go");assert.equal(transcript.dialogs.length,1);
  const raw={method:"select",...transcript.dialogs[0]};
  const views=transcript.widgets.filter(widget=>widget.key===QUESTION_KEY).map(widget=>questionIn(widget.lines)).filter(value=>value!==undefined);
  const view=views.find(view=>matchesQuestion(raw,view));assert.ok(view,"missing matching relay presentation");
  assert.match(render("en",view.title),/^\[worker\] Approval required/);assert.match(render("fr",view.title),/^\[worker\] Autorisation requise/);
  assert.equal(transcript.dialogs[0].answer,"Deny");assert.equal(transcript.toolResults[0].text,"model remains literal");
 }finally{await session.close();}
});
it("real synthetic background and team producers preserve English model messages beside localizable frames",async()=>{
 const literal="MODEL BODY {reason} It failed: stays literal";
 const sandbox=createSandbox({script:{lead:[{tool:"agent",args:{agent:"general",task:"report",name:"worker",background:true}},{text:"lead done"}],worker:[{tool:"send_message",args:{to:"lead",message:literal}},{text:literal}]}});
 sandbox.env.SEPIA_GUI_HOST="1";sandbox.env.SEPIA_LANGUAGE="fr";
 const session=new Session(sandbox,()=>"Autoriser une fois");
 try{
  await session.prompt("go");await session.until(()=>session.customRecords.some(message=>message.customType==="sepia-agent-result")&&session.customRecords.some(message=>message.customType==="sepia-team-message"),"two structured frames");
  for(const kind of ["sepia-agent-result","sepia-team-message"]){
   const message=session.customRecords.find(message=>message.customType===kind)!;
   const view=presentationOf((message.details as Record<string,unknown>).presentation);assert.ok(view);
   assert.equal(render("en",view),message.content);assert.ok(render("fr",view).includes(literal));
   assert.match(render("fr",view),kind==="sepia-agent-result"?/a terminé un tour/:/Message de l’agent/);
   assert.match(String(message.content),kind==="sepia-agent-result"?/^Background agent "worker"/:/^Message from agent "worker"/);
  }
 }finally{await session.close();}
});
