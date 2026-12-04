import assert from "node:assert/strict";
import { it } from "node:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ask, notify, GUI_PAGE } from "../extensions/shared/dialogs.ts";
import { text, render, textBlock, type Value } from "../extensions/shared/presentation.ts";
import { QUESTION_KEY, questionIn, matchesQuestion, type QuestionPresentation } from "../extensions/shared/question-presentation.ts";
import { markOf } from "../extensions/shared/change.ts";
import { DialogQueue } from "../gui/dialogs.ts";
import { SNAPSHOT_LIMIT } from "../gui/server.ts";
import { page, type ElementDouble } from "./fixtures/gui-page.ts";
import { mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { historyOf } from "../gui/sessions.ts";
import { AgentGrants } from "../extensions/subagents/grants.ts";
const within = (e: ElementDouble): ElementDouble[] => [e, ...e.children.flatMap(within)];
async function locale<T>(run: () => Promise<T>): Promise<T> {
 const kept = { language: process.env.SEPIA_LANGUAGE, gui: process.env.SEPIA_GUI_HOST };
 process.env.SEPIA_LANGUAGE = "en"; process.env.SEPIA_GUI_HOST = "1";
 try { return await run(); } finally {
  for (const [key,value] of [["SEPIA_LANGUAGE",kept.language],["SEPIA_GUI_HOST",kept.gui]]) if (value === undefined) delete process.env[key!]; else process.env[key!] = value;
 }
}
function harness(select?: (request: Record<string, unknown>, queued: Record<string, unknown>) => string) {
 let answer: ((value: unknown) => void) | undefined, index = 0;
 const queue = new DialogQueue(value => answer?.(value), () => {}, () => assert.fail("question refused"));
 const events: Record<string, unknown>[] = [];
 const widget = (key: string, lines: string[] | undefined) => queue.add({ type: "extension_ui_request", method: "setWidget", widgetKey: key, widgetLines: lines });
 const request = (method: string, values: object) => {
  const record = { type: "extension_ui_request", method, id: `question-${++index}`, ...values };
  queue.add(record);
  return new Promise<unknown>(resolve => { answer = resolve; if (select) { const choice = select(record, queue.replay()[0]); queue.answer({ type: "extension_ui_response", id: record.id, value: choice }); } });
 };
 const ctx = { mode: "rpc", sessionManager: {}, ui: {
  setWidget: widget,
  select: async (title: string, options: string[]) => { const result = await request("select", { title, options }) as {value?:string}; return result.value; },
  input: async (title: string, placeholder?: string) => { const result = await request("input", { title, ...(placeholder === undefined ? {} : {placeholder}) }) as {value?:string}; return result.value; },
  editor: async (title: string, prefill?: string) => { const result = await request("editor", {title,prefill}) as {value?:string}; return result.value; },
  confirm: async (title: string, message: string) => { const result = await request("confirm", {title,message}) as {confirmed?:boolean}; return result.confirmed ?? false; },
  notify: (message: string, notifyType: string) => { const record = {type:"extension_ui_request",method:"notify",message,notifyType}; queue.add(record); events.push(record); }
 }} as unknown as ExtensionContext;
 return {ctx,queue,events};
}
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
it("pending input, editor and confirmation translate on replay without replacing typed text or changing response fields", async () => locale(async () => {
 for (const method of ["input", "editor", "confirm"] as const) {
  const h = harness();
  const pending = ask<string | boolean | undefined>(h.ctx, ui => method === "input" ? ui.input(text("dialog.displayName"), text("dialog.providerExample")) : method === "editor" ? ui.editor(text("dialog.modelsEditor"), "MODEL_TEXT {reason} literal") : ui.confirm(text("dialog.bypassTitle"), text("dialog.bypassWarning")));
  await tick();
  const held = h.queue.replay()[0]; assert.ok(held.sepiaPresentation);
  const p = await page(); const words = await p.module("words.js") as {useLanguage(v:string):void};
  const dialogs = await p.module("dialogs.js") as {dialogs(q:unknown[],a:(value:unknown)=>void):void};
  words.useLanguage("en"); dialogs.dialogs(h.queue.replay(), value => h.queue.answer(value));
  const fields = within(p.element("question")).filter(e => ["input","textarea"].includes(e.localName));
  if (method !== "confirm") fields[0].value = "USER_INPUT {rule} unchanged";
  words.useLanguage("fr");
  assert.match(p.element("question").textContent, method === "input" ? /Nom/ : method === "editor" ? /modèles/i : /bypass/i);
  assert.doesNotMatch(p.element("question").textContent, /sepia-change/);
  if (method === "input") assert.equal(within(p.element("question")).find(e => e.localName === "input")!.getAttribute("placeholder"), render("fr",text("dialog.providerExample")));
  if (method === "confirm") assert.ok(p.element("question").textContent.includes(render("fr",text("dialog.bypassWarning"))));
  if (method !== "confirm") assert.equal(within(p.element("question")).find(e => ["input","textarea"].includes(e.localName))!.value, "USER_INPUT {rule} unchanged");
  p.snapshot(h.queue.replay()); await tick();
  h.queue.answer({type:"extension_ui_response",id:held.id,...(method === "confirm" ? {confirmed:true}:{value:"USER_INPUT {rule} unchanged"})});
  assert.equal(await pending, method === "confirm" ? true : "USER_INPUT {rule} unchanged");
 }
}));
it("owned notifications replay in either language while model-like parameter text stays literal", async () => locale(async () => {
 const h = harness(); notify(h.ctx,text("dialog.modelActive",{model:"literal {count} English model"}));
 assert.ok(h.events[0].sepiaPresentation);
 const p = await page(); const words = await p.module("words.js") as {useLanguage(v:string):void};
 for (const lang of ["en","fr"]) { words.useLanguage(lang); p.snapshot([],h.events); assert.ok(p.element("messages").textContent.includes(render(lang as "en"|"fr",text("dialog.modelActive",{model:"literal {count} English model"})))); assert.doesNotMatch(p.element("messages").textContent,/sepia-change/); }
}));
it("large multilingual bodies keep every character across bounded EN/FR pages, with approval only on the last page", async () => locale(async () => {
 const body = "MODEL literal漢字🙂\n".repeat(40_000); const parts: string[] = []; let pages = 0;
 const h = harness((raw,queued) => {
  pages++; const view = questionIn([JSON.stringify(queued.sepiaPresentation)])!; assert.ok(view);
  assert.equal(matchesQuestion(raw,view),true); assert.ok(Buffer.byteLength(JSON.stringify({dialogs:[queued],events:[]}))<SNAPSHOT_LIMIT);
  for (const lang of ["en","fr"] as const) { assert.ok(render(lang,view.title).length<=GUI_PAGE); assert.match(render(lang,view.title),lang==="fr" ? /plan/i : /plan/i); }
  assert.ok(typeof view.title === "object" && "key" in view.title && view.title.key === "dialog.pageTitle");
  parts.push(render("en",view.title.params.part));
  const options = raw.options as string[];
  if (pages === 1) assert.deepEqual(options.slice(1),["Deny"]);
  if (options[0].startsWith("Continue")) assert.ok(!options.includes("Allow once"));
  return options[0];
 });
 assert.equal(await ask(h.ctx,ui=>ui.choose(textBlock(text("dialog.planReady"),body),[text("dialog.allowOnce"),text("dialog.deny")],{stops:[1]})),0);
 assert.ok(pages>3); assert.equal(parts.join(""),body); assert.equal(h.queue.waiting,0);
}));
it("metadata over its bound falls back to the full paginated original question and cannot lend its identity to another method or body", async () => locale(async () => {
 const literal = "literal body ".repeat(25_000); const pieces:string[]=[];
 const h=harness((raw,queued)=>{ if (!(raw.options as string[])[0].startsWith("Continue")) { assert.equal(queued.sepiaPresentation,undefined); assert.equal(markOf(raw.title),undefined); } pieces.push(String(raw.title)); return (raw.options as string[])[0]; });
 assert.equal(await ask(h.ctx,ui=>ui.choose(textBlock(text("dialog.planReady"),literal),[text("dialog.allowOnce")],{frame:{head:"x".repeat(260_000),foot:""}})),0);
 assert.ok(pieces.join("").includes("literal body literal body"));
 // The schema rejects a different message even with the same UUID and title.
 const id="11111111-2222-4333-8444-555555555555";
 const view:QuestionPresentation={id,language:"en",method:"confirm",title:text("dialog.bypassTitle"),head:"",foot:"",message:text("dialog.bypassWarning"),options:[]};
 const raw={method:"confirm",title:`${render("en",view.title)}\n\n[sepia-change ${id}]`,message:render("en",view.message!)};
 assert.equal(matchesQuestion(raw,view),true); assert.equal(matchesQuestion({...raw,message:"another body"},view),false); assert.equal(matchesQuestion({...raw,method:"input"},view),false);
}));
it("saved agent frames retain metadata and localize on replay, while historical messages and model bodies remain exact",async()=>{
 const literal="MODEL: It failed: {reason} <result> literal English 漢字";
 const words=text("dialog.agentResult",{name:"synthetic",agent:"worker",body:literal}); const original=render("en",words);
 const root=mkdtempSync(path.join(os.tmpdir(),"sepia-presented-history-")),file=path.join(root,"session.jsonl");
 writeFileSync(file,[{type:"session",id:"session",version:3,timestamp:"2026-12-01T10:00:00Z",cwd:root},{type:"custom_message",id:"new",parentId:null,customType:"sepia-agent-result",display:true,content:original,details:{name:"synthetic",status:"completed",presentation:words}},{type:"custom_message",id:"old",parentId:"new",customType:"sepia-team-message",display:true,content:"Historical English, kept literal"}].map(x=>JSON.stringify(x)).join("\n")+"\n");
 const history=historyOf(file);assert.equal((history.records[0].message as {content:string}).content,original);
 const p=await page();const locale=await p.module("words.js") as {useLanguage(v:string):void};
 for(const language of ["en","fr"] as const){locale.useLanguage(language);p.snapshot([],history.records);const shown=p.element("messages").textContent;assert.ok(shown.includes(literal));assert.ok(shown.includes(language==="fr"?"a terminé un tour":"finished a turn"));assert.ok(shown.includes("Historical English, kept literal"));}
 assert.equal((history.records[0].message as {content:string}).content,original);
});

it("an owned choice leaves room for its marker even beside a literal title at the page bound",async()=>locale(async()=>{
 let count=0;const h=harness((raw)=>{count++;assert.ok(String(raw.title).length<=GUI_PAGE);return (raw.options as string[])[0];});
 assert.equal(await ask(h.ctx,ui=>ui.choose("literal "+"a".repeat(GUI_PAGE-8),[text("dialog.allowOnce")])),0);assert.ok(count>1);
}));

it("real grant revocation keeps English model text and owned French live and historical presentation", async () => locale(async () => {
 const keptAgent = process.env.PI_CODING_AGENT_DIR;
 const root = mkdtempSync(path.join(os.tmpdir(), "sepia-revoked-presentation-"));
 process.env.PI_CODING_AGENT_DIR = root; process.env.SEPIA_LANGUAGE = "fr";
 try {
  const h = harness();
  Object.assign(h.ctx, { cwd: root, sessionManager: { getBranch: () => [] } });
  const sent: { message: Record<string, unknown>; options: unknown }[] = [];
  const grants = new AgentGrants({ appendEntry: () => undefined, sendMessage: (message: Record<string, unknown>, options: unknown) => sent.push({ message, options }) } as never, h.ctx, {} as never);
  grants.markRevoked(); grants.markRevoked();
  assert.equal(sent.length, 1); assert.equal(h.events.length, 1);
  const original = "Your provider permission was revoked or changed. Finish the current turn; new turns, messages and descendants are blocked.";
  const french = "Ton autorisation fournisseur a été révoquée ou modifiée. Termine le tour en cours ; les nouveaux tours, messages et descendants sont bloqués.";
  const message = sent[0].message;
  assert.equal(message.customType, "sepia-agent-grant-revoked"); assert.equal(message.display, true);
  assert.equal(message.content, original, "the process speaks French, but the model still receives English");
  assert.deepEqual(sent[0].options, { deliverAs: "steer", triggerTurn: false });
  const presentation = (message.details as { presentation: Value }).presentation;
  assert.ok(presentation); assert.equal(render("en", presentation), original); assert.equal(render("fr", presentation), french);
  const notification = h.events[0], view = questionIn([JSON.stringify(notification.sepiaPresentation)]);
  assert.ok(view); assert.equal(matchesQuestion(notification, view), true);
  assert.equal(notification.notifyType, "warning"); assert.equal(markOf(notification.message)?.title, french);
  const p = await page(), words = await p.module("words.js") as { useLanguage(v: string): void };
  const live = [{ type: "message_end", message: { role: "custom", ...message } }];
  for (const language of ["en", "fr"] as const) {
   words.useLanguage(language); p.snapshot([], live);
   assert.ok(p.element("messages").textContent.includes(language === "en" ? original : french));
   assert.doesNotMatch(p.element("messages").textContent, /sepia-change/);
  }
  const historical = "Historical revocation English, kept literal";
  const mismatched = "MODEL literal {reason}, not the owned revocation";
  const file = path.join(root, "session.jsonl");
  writeFileSync(file, [
   { type: "session", id: "session", version: 3, timestamp: "2026-12-01T10:00:00Z", cwd: root },
   { type: "custom_message", id: "new", parentId: null, ...message },
   { type: "custom_message", id: "old", parentId: "new", customType: "sepia-agent-grant-revoked", display: true, content: historical },
   { type: "custom_message", id: "mismatch", parentId: "old", ...message, content: mismatched },
  ].map(record => JSON.stringify(record)).join("\n") + "\n");
  const history = historyOf(file);
  assert.deepEqual((history.records[0].message as { details: unknown }).details, message.details);
  for (const language of ["en", "fr"] as const) {
   words.useLanguage(language); p.snapshot([], history.records);
   const shown = p.element("messages").textContent;
   assert.ok(shown.includes(language === "en" ? original : french));
   assert.ok(shown.includes(historical)); assert.ok(shown.includes(mismatched));
   assert.doesNotMatch(shown, /sepia-change/);
  }
  assert.equal((history.records[0].message as { content: string }).content, original);
  assert.equal(message.content, original);
 } finally { if (keptAgent === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = keptAgent; }
}));
