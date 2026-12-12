import { mkdtempSync, mkdirSync, renameSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { publishReadPolicy } from "../extensions/shared/read-policy.ts";
import { observedRun } from "../extensions/shared/ultracode-run.ts";
import { randomUUID } from "node:crypto";
import { setMessageResender } from "../extensions/shared/ultracode-messages.ts";
import { recipeFor, setRecoveryLauncher } from "../extensions/shared/ultracode-recovery.ts";
import { reserveTeamAgent, TEAM_RPC } from "../extensions/shared/ultracode-team.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import ultracode from "../extensions/ultracode.ts";
import { UltracodeRun, DEFAULT_BUDGET, ultracodeRun, type RunSnapshot } from "../extensions/shared/ultracode-run.ts";

function fixture(restoredTools: string[] = []) {
 let active = [...restoredTools]; const tools = new Map<string, any>();
 const handlers = new Map<string, ((event: any, ctx: any) => any)[]>();
 let command: any, branch: any[] = [], serial = 0, idle = true, aborts = 0, failAppend = false;
 const sent: any[] = [], notices: string[] = [], questions: string[] = [], widgets: (string[] | undefined)[] = [];
 const manager = { getBranch: () => branch, buildContextEntries: () => branch, getLeafId: () => branch.at(-1)?.id ?? null };
 const ctx: any = { sessionManager: manager, hasUI: true, mode: "rpc", isIdle: () => idle, abort: () => { aborts++; }, ui: {
  theme: { fg: (_: string, text: string) => text }, setWidget: (_key: string, value: string[] | undefined) => widgets.push(value), setStatus: () => {}, notify: (text: string) => notices.push(text),
  select: async (title: string, options: string[]) => { questions.push(title); return options[0]; },
 } };
 ultracode({ registerTool: (tool: any) => tools.set(tool.name, tool), on: (name: string, fn: any) => { handlers.set(name, [...(handlers.get(name) ?? []), fn]); return () => {}; }, registerCommand: (_: string, value: any) => { command = value; }, appendEntry: (customType: string, data: any) => { if (failAppend) throw new Error("journal write failed"); branch.push({ id: `entry-${++serial}`, type: "custom", customType, data: structuredClone(data) }); }, getAllTools: () => [...tools.values()], getActiveTools: () => active, setActiveTools: (names: string[]) => { active = names; }, sendMessage: (message: any) => sent.push(message) } as any);
 const emit = async (name: string, event: any = {}) => { let result: any; for (const fn of handlers.get(name) ?? []) result = await fn(event, ctx) ?? result; return result; };
 return { failAppend: (value: boolean) => { failAppend = value; }, active: () => active, ctx, sent, notices, questions, widgets, emit, command: (text: string) => command.handler(text, ctx), run: () => ultracodeRun(manager)!, branch: (value: any[]) => { branch = value; }, entries: () => branch, idle: (value: boolean) => { idle = value; }, aborts: () => aborts,
  async start(persist = true, normalizedImage = false) { await emit("session_start"); await emit("input", { source: "interactive", text: "ultracode: current goal" }); await emit("before_agent_start", { messageType: "user", prompt: "ultracode: current goal" }); if (persist) { branch.push({ id: `request-${++serial}`, type: "message", message: { role: "user", content: [{ type: "text", text: "ultracode: current goal" + (normalizedImage ? "\n\nImage resized by the runtime." : "") }] } }); await emit("context", { messages: [] }); } },
  consume: (message: any) => emit("before_agent_start", { messageType: "custom", message }),
 };
}
async function saved(): Promise<RunSnapshot> {
 const run = new UltracodeRun(() => {}, () => {}); await run.begin(DEFAULT_BUDGET); await run.stop(); return { ...run.snapshot()!, requestId: "request-b" } as RunSnapshot;
}
const branchOf = (snapshot: RunSnapshot): any[] => [{ id: "request-b", type: "message", message: { role: "user", content: [{ type: "text", text: "branch B goal" }] } }, { id: "saved-b", type: "custom", customType: "sepia-ultracode-run-v1", data: snapshot }];

test("Ultracode refuses continuation while another branch is restoring or the session is closing", async () => {
 for (const phase of ["session_tree", "session_shutdown"]) {
  const f = fixture(); await f.start(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  f.run().reserveAgent()!.attach(() => held); f.run().settled(false); const b = await saved(); if (phase === "session_tree") f.branch(branchOf(b));
  const transition = f.emit(phase); await Promise.resolve();
  try { await f.command("resume"); assert.equal(f.sent.length, 0, phase); assert.equal(f.questions.length, 0, "no continuation offered during " + phase); }
  finally { release(); await transition; }
  if (phase === "session_tree") { assert.equal(f.run().snapshot()?.id, b.id); await f.command("resume"); assert.equal(f.sent.length, 1); await f.consume(f.sent[0]); assert.equal(f.run().snapshot()?.continuation?.workflowId, b.id); }
  await f.run().stop();
 }
});
test("Ultracode recovers a failed pre-start ticket without reusing its confirmation", async () => {
 const f = fixture(); await f.start(); await f.run().stop(); await f.command("resume"); assert.equal(f.sent.length, 1);
 // The runtime rejected preparation before the hook and is idle again.
 await f.command("resume"); assert.equal(f.sent.length, 2); assert.notEqual(f.sent[0].details.ticket, f.sent[1].details.ticket);
 await f.consume(f.sent[1]); assert.equal(f.run().snapshot()?.continuation?.attempt, 2); await f.run().stop();
});
test("Ultracode removes stale continuation instructions from later provider context", async () => {
 const f = fixture(); await f.start(); await f.run().stop(); await f.command("resume"); const stale = f.sent[0]; await f.command("stop"); await f.consume(stale);
 const oldCheckpoint = { role: "custom", customType: "sepia-ultracode-checkpoint", content: "Old continuation instructions", details: { runId: "old" } };
 const ordinary = { role: "user", content: "An unrelated request" };
 const result = await f.emit("context", { messages: [{ role: "custom", ...stale }, oldCheckpoint, ordinary] }); assert.deepEqual(result?.messages, [ordinary]);
 await f.run().stop();
});
test("Ultracode requires a persisted origin request, including zero-tool provider failures", async () => {
 for (const persist of [false, true]) {
  const f = fixture(); await f.start(persist); f.run().settled(false, true); await f.run().stop(); await f.command("resume"); assert.equal(f.sent.length, persist ? 1 : 0);
  if (persist) { const state = f.run().snapshot()!; f.branch(f.entries().filter(entry => entry.type !== "message")); await f.command("resume"); assert.equal(f.sent.length, 1, "missing origin on current branch"); assert.ok((state as any).requestId); }
  await f.run().stop();
 }
});
test("Ultracode restores explicit budget changes ahead of late terminal observations", async () => {
 const f = fixture(), source = await saved();
 f.branch([...branchOf(source), { id: "budget", type: "custom", customType: "sepia-ultracode-budget-v1", data: { tools: 300, agents: 20, minutes: 45 } }, { id: "late", type: "custom", customType: "sepia-ultracode-run-v1", data: { ...source, tools: 2 } }]);
 await f.emit("session_start"); await f.command("resume"); assert.equal(f.sent.length, 1); await f.consume(f.sent[0]);
 assert.deepEqual(f.run().snapshot()?.budget, { tools: 300, agents: 20, minutes: 45 }); assert.equal(f.run().snapshot()?.tools, 2); await f.run().stop();
});

test("Ultracode exposes only the accepted current checkpoint to the model", async () => {
 const f = fixture(); await f.start(); await f.run().stop(); await f.command("resume"); const trigger = f.sent[0]; await f.consume(trigger);
 const ordinary = { role: "user", content: "current request" };
 const result = await f.emit("context", { messages: [{ role: "custom", ...trigger }, ordinary] });
 assert.equal(result.messages.length, 2); assert.deepEqual(result.messages[0], ordinary); const checkpoint = result.messages[1];
 assert.equal(checkpoint.details.runId, f.run().snapshot()?.id); assert.match(checkpoint.content, /Observed checkpoint:/);
 await f.run().stop(); assert.deepEqual((await f.emit("context", { messages: [checkpoint, ordinary] })).messages, [ordinary]);
});

test("Ultracode binds confirmation to the authoritative checkpoint and branch leaf before its tree hook", async () => {
 const f = fixture(); await f.start(); await f.run().stop(); const source = f.run().snapshot()!, entries = f.entries();
 f.branch([...entries.filter(entry => entry.type === "message"), { id: "other-checkpoint", type: "custom", customType: "sepia-ultracode-run-v1", data: { ...source, id: "00000000-0000-0000-0000-000000000001" } }]);
 await f.command("resume"); assert.equal(f.sent.length, 0, "B is already installed while a prior tree hook waits");
 // The old anchor can still be an ancestor while a different checkpoint is current.
 f.branch([...entries, { id: "descendant-checkpoint", type: "custom", customType: "sepia-ultracode-run-v1", data: { ...source, id: "00000000-0000-0000-0000-000000000002" } }]);
 await f.command("resume"); assert.equal(f.sent.length, 0, "anchor membership does not prove checkpoint identity");
 f.branch(entries);
 f.ctx.ui.select = async (_: string, options: string[]) => { if (!options[0].startsWith("Suite") && !options[0].startsWith("Continue (")) f.branch([...entries, { id: "different-leaf", type: "message", message: { role: "assistant", content: [] } }]); return options[0]; };
 await f.command("resume"); assert.equal(f.sent.length, 0, "shared checkpoint but different leaf during confirmation"); await f.run().stop();
});
test("Ultracode anchors the runtime-normalized originating image request", async () => {
 const f = fixture(); await f.start(true, true); f.run().settled(false, true); await f.run().stop();
 await f.command("resume"); assert.equal(f.sent.length, 1); await f.consume(f.sent[0]); assert.equal(f.run().snapshot()?.continuation?.attempt, 2); await f.run().stop();
});
test("Ultracode stores no imperative continuation text for bypass-context summarizers", async () => {
 const f = fixture(); await f.start(); await f.run().stop(); await f.command("resume");
 assert.doesNotMatch(f.sent[0].content, /explicit continuation requested|reprise explicite demandée/i);
 const outcome = await f.consume(f.sent[0]); assert.equal(outcome?.message, undefined, "private continuation instructions must not become a persisted custom message");
 const payload = await f.emit("context", { messages: [] }); assert.match(payload.messages[0].content, /Observed checkpoint:/);
 await f.run().stop(); assert.deepEqual((await f.emit("context", { messages: [] })).messages, []);
});

test("Ultracode accepts only preparation descendants of the approved leaf", async () => {
 for (const kind of ["compaction", "context_edit", "message", "sibling"]) {
  const f = fixture(); await f.start(); await f.run().stop(); await f.command("resume"); const trigger = f.sent[0];
  const entries = f.entries();
  if (kind === "sibling") f.branch([...entries.slice(0, -1), { ...entries.at(-1), id: "sibling" }]);
  else f.branch([...entries, { id: "preparation", type: kind, message: { role: "assistant", content: [] } }]);
  await f.consume(trigger);
  assert.equal(f.run().snapshot()?.continuation?.attempt, ["compaction", "context_edit"].includes(kind) ? 2 : undefined, kind);
  await f.run().stop();
 }
});

test("Ultracode requires the authoritative branch budget before offering or consuming continuation", async () => {
 for (const phase of ["offer", "consume"]) {
  const f = fixture(); await f.start(); await f.run().stop();
  if (phase === "consume") await f.command("resume");
  // Pi has installed B; a preceding tree hook has not yet let Ultracode restore it.
  const entries = f.entries(); f.branch([...entries, { id: "branch-budget", type: "custom", customType: "sepia-ultracode-budget-v1", data: { tools: 2, agents: 0, minutes: 1 } }]);
  if (phase === "offer") { await f.command("resume"); assert.equal(f.questions.length, 0, "stale total must not be offered"); assert.equal(f.sent.length, 0); }
  else { await f.consume(f.sent[0]); assert.equal(f.run().snapshot()?.continuation, undefined, "stale total must not be applied"); }
  await f.emit("session_tree"); await f.command("resume"); await f.consume(f.sent.at(-1));
  assert.deepEqual(f.run().snapshot()?.budget, { tools: 2, agents: 0, minutes: 1 });
  assert.equal(f.run().admitTool("one"), true); assert.equal(f.run().admitTool("two"), true); assert.equal(f.run().admitTool("three"), false);
  await f.run().stop();
 }
});

test("Ultracode writes each team observation and its counters as one atomic entry", async () => {
 const f = fixture(); await f.start();
 const id = "00000000-0000-0000-0000-000000000001";
 f.run().reserveAgent({ id, parent: "lead", name: "worker", task: "inspect" });
 const entry = f.entries().at(-1);
 assert.equal(entry.customType, "sepia-ultracode-run-v1");
 assert.equal(entry.data.agents, 1); assert.equal(entry.data.teamCount, 1); assert.equal(entry.data.teamDelta[0].id, id); assert.equal(entry.data.team, undefined);
 f.run().admitTool("worker/tool", id);
 const admission = f.entries().at(-1).data;
 assert.equal(admission.tools, 1); assert.equal(admission.teamDelta[0].tools, 1);
 f.run().result("worker/tool", false, [{ content: "inspect", status: "completed" }], id);
 const result = f.entries().at(-1).data; assert.equal(result.pendingTools, 0); assert.equal(result.teamDelta[0].steps[0].status, "completed");
 await f.run().stop(); await f.emit("session_tree");
 assert.equal(f.run().snapshot()?.team?.[0].tools, 1); assert.equal(f.run().snapshot()?.team?.[0].steps[0].status, "completed");
 await f.command("resume"); assert.equal(f.sent.length, 1);
});

function taskCall(f: ReturnType<typeof fixture>, action: any) {
 const id = `task-${f.run().snapshot()!.tools}`;
 assert.equal(f.run().admitTool(id, undefined, "team_tasks"), true);
 const result = f.run().tasks("lead", action, id); f.run().result(id, !result); return result;
}
test("Scheduler commands reconcile explicitly without starting work and reject stale confirmation", async () => {
 for (const mode of ["retry", "accept", "stale", "cancel"]) {
  const f = fixture(); await f.start(); taskCall(f, { action: "create", title: "Inspect workspace" }); taskCall(f, { action: "claim", id: "t1" }); await f.run().stop();
  if (mode === "stale") f.ctx.ui.select = async (_title: string, options: string[]) => { f.branch([...f.entries(), { id: "human-edit", type: "message", message: { role: "user" } }]); return options[0]; };
  if (mode === "cancel") f.ctx.ui.select = async () => undefined;
  await f.command(`tasks ${mode === "accept" ? "accept" : "retry"} t1`);
  assert.equal(f.run().snapshot()!.taskBoard!.tasks[0].status, mode === "retry" ? "pending" : mode === "accept" ? "completed" : "interrupted");
  assert.equal(f.sent.length, 0); assert.equal(f.run().active, false);
  if (mode === "retry") { await f.command("resume"); assert.equal(f.sent.length, 1); await f.consume(f.sent[0]); assert.equal(f.run().active, true); }
  await f.run().stop();
 }
});
test("Scheduler delta persists beside run summary and restores tasks in CLI GUI status", async () => {
 const f = fixture(); await f.start(); taskCall(f, { action: "create", title: "Durable shared task" }); taskCall(f, { action: "claim", id: "t1" });
 const entries = structuredClone(f.entries()); const records = entries.filter(e => e.customType === "sepia-ultracode-run-v1");
 assert.ok(records.some(e => e.data.taskDelta?.length === 1)); assert.equal(records.at(-1).data.taskDelta.length, 0);
 const resumed = fixture(); resumed.branch(entries); await resumed.emit("session_start"); await resumed.command("tasks");
 assert.equal(resumed.run().snapshot()!.taskBoard!.tasks[0].status, "interrupted");
 assert.ok(resumed.notices.some(n => n.includes("Durable shared task"))); assert.equal(resumed.sent.length, 0);
 await f.run().stop(); await resumed.run().stop();
});

test("Scheduler removes restored task loadout before ordinary turns", async () => {
 const f=fixture(["team_tasks", "codemode"]); await f.emit("session_start"); assert.deepEqual(f.active(),["codemode"]);
 await f.start(); assert.ok(f.active().includes("team_tasks")); await f.emit("before_agent_start",{messageType:"user",prompt:"ordinary"}); assert.deepEqual(f.active(),["codemode"]); await f.run().stop();
});
test("Scheduler resumed model context keeps only a bounded board summary", async () => {
 const f=fixture(); await f.start(); for(let i=0;i<20;i++) taskCall(f,{action:"create",title:`board-only-marker-${i}`}); await f.run().stop(); await f.command("resume"); await f.consume(f.sent[0]);
 const result=await f.emit("context",{messages:[]}); const checkpoint=result.messages.find((m:any)=>m.customType==="sepia-ultracode-checkpoint").content;
 assert.ok(checkpoint.includes('"total":20')); assert.ok(!checkpoint.includes("board-only-marker")); assert.ok(checkpoint.includes("team_tasks list")); await f.run().stop();
});

async function recoverable() {
 const f = fixture(); f.ctx.cwd = "/project"; await f.start();
 const a = (await reserveTeamAgent(f.ctx.sessionManager, "reader", "inspect", recipeFor("explore", "/project", "Inspect the index")))!;
 await a.attach(async () => { await a.exited("stopped"); }); await a.turn("Verified first result", "completed", false);
 await f.run().stop(); return { ...f, member: f.run().snapshot()!.team![0] };
}
test("Recovery command confirms one new delegate with cumulative budget and no coordinator turn", async () => {
 const f = await recoverable(); let launched = 0;
 setRecoveryLauncher(f.ctx.sessionManager, async (member, ctx, started, binding) => {
  launched++; assert.equal(member.id, f.member.id);
  const a = (await reserveTeamAgent(ctx.sessionManager, "new", "remaining", member.recipe, member.id, binding))!;
  await a.attach(async () => { await a.exited("stopped"); }); started();
  await a.turn("Remaining work checked", "completed", true); await a.exited("completed"); return true;
 });
 await f.command(`recover ${f.member.id}`); await new Promise(setImmediate);
 assert.equal(launched, 1); assert.equal(f.sent.length, 0); assert.equal(f.run().snapshot()!.agents, 2);
 assert.equal(f.run().snapshot()!.status, "completed"); assert.match(f.questions[0], /Verified first result/);
 assert.equal(f.run().snapshot()!.team![1].resumedFrom, f.member.id); await f.run().stop();
});
test("Recovery command cancels or refuses a changed branch before any new delegate", async () => {
 for (const change of ["cancel", "branch", "budget"]) {
  const f = await recoverable(); let launched = 0; setRecoveryLauncher(f.ctx.sessionManager, async () => { launched++; return true; });
  f.ctx.ui.select = async (_title: string, choices: string[]) => {
   if (change === "branch") f.branch([]);
   if (change === "budget") f.run().observeAgent(f.member.id, { task: "changed" } as any);
   return change === "cancel" ? undefined : choices[0];
  };
  await f.command(`recover ${f.member.id}`); await new Promise(setImmediate); assert.equal(launched, 0, change); await f.run().stop();
 }
});
test("Recovery failed launch terminates the new attempt instead of leaving a phantom run", async () => {
 const f = await recoverable(); setRecoveryLauncher(f.ctx.sessionManager, async () => false);
 await f.command(`recover ${f.member.id}`); await new Promise(setImmediate);
 assert.equal(f.run().active, false); assert.equal(f.run().snapshot()!.status, "failed"); await f.run().stop();
});
test("Recovery shared context is removed from ordinary turns and not repeated in continuation context", async () => {
 const f = await recoverable(); await f.command("resume"); await f.consume(f.sent[0]);
 assert.ok(f.active().includes("team_context"));
 const context = await f.emit("context", { messages: [] }); assert.ok(!JSON.stringify(context).includes("Verified first result"));
 await f.emit("before_agent_start", { messageType: "user", prompt: "ordinary" }); assert.ok(!f.active().includes("team_context")); await f.run().stop();
});

test("Recovery command refuses a transition immediately after resume publishes", async () => {
 for (const replace of [false,true]) {
  const f = await recoverable(); let launched = 0;
  setRecoveryLauncher(f.ctx.sessionManager, async () => { launched++; return true; });
  const resume = f.run().resume.bind(f.run());
  f.run().resume = async (...args) => { const result = await resume(...args); await f.run().release(); if(replace)await f.run().begin(DEFAULT_BUDGET);return result; };
  await f.command(`recover ${f.member.id}`); await new Promise(setImmediate); assert.equal(launched, 0); assert.equal(f.run().active, replace);await f.run().stop();
 }
});


test("Recovery binding refuses return to its source branch before the restoration hook", async () => {
 const f=await recoverable(),sourceBranch=[...f.entries()];let refused=false;
 setRecoveryLauncher(f.ctx.sessionManager,async(member,ctx,_started,binding)=>{
  assert.equal(binding.authorized(),true);f.branch(sourceBranch);assert.equal(binding.authorized(),false);
  refused=await reserveTeamAgent(ctx.sessionManager,"fresh","remaining",member.recipe,member.id,binding)===undefined;return false;
 });
 await f.command(`recover ${f.member.id}`);await new Promise(setImmediate);assert.equal(refused,true);await f.run().stop();
});


test("Recovery missing new-attempt anchor refuses without publishing into the source branch", async () => {
 const f=await recoverable(),sourceBranch=structuredClone(f.entries());let launched=false;
 setRecoveryLauncher(f.ctx.sessionManager,async()=>{launched=true;return true;});
 const resume=f.run().resume.bind(f.run());f.run().resume=async(...args)=>{const result=await resume(...args);f.branch(structuredClone(sourceBranch));return result;};
 const aborts=f.aborts();
 await f.command(`recover ${f.member.id}`);await new Promise(setImmediate);assert.equal(launched,false);assert.deepEqual(f.entries(),sourceBranch);
 assert.equal(f.aborts(),aborts,"a missing new-attempt anchor cannot abort the selected session");
 await f.emit("session_tree");assert.equal(f.run().active,false);
});

async function messageFixture(stop: () => Promise<unknown> = async () => {}) {
 const f=fixture();await f.start();const a=(await reserveTeamAgent(f.ctx.sessionManager,"worker","task"))!,lease=randomUUID();await a.attach(stop,"worker",lease);
 f.run().admitTool("send",undefined,"send_message");const message=f.run().sendMessages("lead","send",[{name:"worker",grantLease:lease}],"saved finding")![0];f.run().result("send",false);
 return {...f,message,a};
}
test("Durable operator cancellation is explicit and loses authority on branch change",async()=>{
 const f=await messageFixture();await f.run().stop();await f.command("messages");assert.match(f.notices.at(-1)!,/saved finding|worker/);
 await f.command(`messages show ${f.message.id}`);assert.equal(JSON.parse(f.notices.at(-1)!).body,"saved finding");
 const original=f.entries();f.ctx.ui.select=async(_title:string,options:string[])=>{f.branch([]);return options[0];};await f.command(`messages cancel ${f.message.id}`);
 assert.equal(f.run().snapshot()!.messageLedger!.messages[0].state,"pending");f.branch(original);
 f.ctx.ui.select=async(_title:string,options:string[])=>options[1];await f.command(`messages cancel ${f.message.id}`);assert.equal(f.run().snapshot()!.messageLedger!.messages[0].state,"pending");
 f.ctx.ui.select=async(_title:string,options:string[])=>options[0];await f.command(`messages cancel ${f.message.id}`);assert.equal(f.run().snapshot()!.messageLedger!.messages[0].state,"canceled");assert.equal(f.sent.length,0);
});
test("Durable explicit resend binds current branch after confirmation and preserves tool isolation",async()=>{
 const f=await messageFixture();let calls=0;
 setMessageResender(f.ctx.sessionManager,async(message,to,_ctx,binding)=>{calls++;assert.ok(binding.authorized());assert.equal(message.id,f.message.id);assert.equal(to,"worker");return {runId:binding.runId,deliveries:[{id:randomUUID(),toName:to}]};});
 f.ctx.ui.select=async(_title:string,options:string[])=>options[1];await f.command(`messages resend ${f.message.id} worker`);assert.equal(calls,0);
 f.ctx.ui.select=async(_title:string,options:string[])=>options[0];await f.command(`messages resend ${f.message.id} worker`);assert.equal(calls,1);
 f.ctx.ui.select=async(_title:string,options:string[])=>{f.branch([]);return options[0];};await f.command(`messages resend ${f.message.id} worker`);assert.equal(calls,1);
 assert.ok(f.active().includes("team_messages"));await f.emit("before_agent_start",{messageType:"user",prompt:"ordinary"});assert.ok(!f.active().includes("team_messages"));await f.run().stop();
});

test("Durable latest journal anchor fences same-run forks and delayed send results",async()=>{
 const f=await messageFixture();const prior=f.entries().slice(0,f.entries().findIndex(e=>e.type==="custom"&&e.customType==="sepia-ultracode-run-v1"&&e.data.messageDelta?.length));
 f.run().admitTool("read-saved",undefined,"team_messages");
 const count=prior.length;f.branch(prior);const ref={runId:f.message.runId,id:f.message.id};
 assert.equal(f.run().messages("lead","read-saved",{id:f.message.id}),undefined,"stale read is refused without relying on a journal write");
 assert.equal(f.run().offerMessage(f.message.to,ref),undefined);assert.equal(f.run().acknowledgeMessage(f.message.to,ref),false);
 assert.equal(f.run().admitTool("stale",undefined,"send_message"),false);assert.equal(f.entries().length,count);await f.run().stop();
 const g=await messageFixture();g.run().admitTool("pending",undefined,"send_message");const without=g.entries().slice(0,-1);const before=without.length;g.branch(without);const pending=g.run().snapshot()!.pendingTools;g.run().result("pending",false);assert.equal(g.run().snapshot()!.pendingTools,pending,"late result cannot mutate detached in-memory accounting");assert.equal(g.run().active,true,"late result is ignored before a publication failure");assert.equal(g.entries().length,before);await g.run().stop();
});
test("Durable pending delivery can be canceled while the coordinator waits",async()=>{
 const f=await messageFixture();f.run().observeAgent(f.message.to,{status:"idle"});
 const source=f.run().snapshot()!;await f.command(`messages cancel ${f.message.id}`);assert.equal(f.run().snapshot()!.messageLedger!.messages[0].state,"canceled");
 assert.equal(f.run().snapshot()!.tools,source.tools);assert.equal(f.sent.length,0);await f.run().stop();
});

test("Durable unrelated observations cannot reanchor an earlier same-run branch",async()=>{
 for(const action of ["agent","result","stop"]){const f=await messageFixture();f.run().admitTool("ordinary",undefined,"read");
  const prior=f.entries().slice(0,f.entries().findIndex(e=>e.type==="custom"&&e.customType==="sepia-ultracode-run-v1"&&e.data.messageDelta?.length));const count=prior.length;f.branch(prior);
  if(action==="agent")f.run().observeAgent(f.message.to,{status:"idle"});else if(action==="result")f.run().result("ordinary",false);else await f.run().stop();
  assert.equal(f.entries().length,count,action);assert.equal(f.run().offerMessage(f.message.to,{runId:f.message.runId,id:f.message.id}),undefined);await f.run().stop();
 }
});

test("Navigation detachment drains children without poisoning the selected branch", async () => {
 for (const action of ["agent", "result", "stop"]) {
  const f = await messageFixture();
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  f.run().reserveAgent()!.attach(() => held);
  f.run().admitTool("ordinary", undefined, "read");
  const prior = structuredClone(f.entries().slice(0, f.entries().findIndex(e => e.data?.messageDelta?.length)));
  f.branch(structuredClone(prior));
  let stopped: Promise<void> | undefined;
  if (action === "agent") f.run().observeAgent(f.message.to, { status: "idle" });
  else if (action === "result") f.run().result("ordinary", false);
  else stopped = f.run().stop();
  assert.deepEqual(f.entries(), prior, action);
  assert.equal(f.run().admitTool("during-drain"), false, action);
  const restoration = f.emit("session_tree");
  await Promise.resolve();
  // Refused starts must not steal the restoration's transition ticket.
  const beginning = f.run().begin(DEFAULT_BUDGET).then((value: unknown) => value === false ? "refused" : "began", () => "refused");
  const resuming = f.run().resume(f.run().snapshot()!, DEFAULT_BUDGET);
  const ordinary = f.run().release();
  assert.equal(f.run().admitTool("still-draining"), false);
  release(); const [, , , began, resumed] = await Promise.all([restoration, stopped, ordinary, beginning, resuming]);
  assert.equal(began, "refused"); assert.equal(resumed, false);
  assert.deepEqual(f.entries(), prior, action);
  assert.equal(f.run().active, false);
  assert.equal(f.run().admitTool("new-ordinary"), true, action);
  assert.notEqual(f.run().snapshot()?.reason, "recording", action);
 }
});

test("Navigation rejects late old-scope results after restoring the same run UUID", async () => {
 const f = await messageFixture();
 assert.equal(f.run().admitTool("old-lead", undefined, "read"), true);
 const prior = structuredClone(f.entries());
 const relay = (request: any) => f.a.relay({ type: "extension_ui_request", method: "input", title: TEAM_RPC, id: "rpc", placeholder: JSON.stringify(request) });
 const admitted = await relay({ op: "tool", id: "old-tool", name: "read" });
 assert.ok(admitted && "value" in admitted && typeof admitted.value === "string");
 assert.equal(JSON.parse(admitted.value).ok, true);
 f.branch(structuredClone(prior));
 f.run().observeAgent(f.message.to, { status: "idle" });
 await f.emit("session_tree");
 const state = f.run().snapshot();
 assert.equal(state?.id, f.message.runId);
 await relay({ op: "result", id: "old-tool", error: true, steps: [{ content: "late", status: "completed" }] });
 await relay({ op: "ended", sealed: true, maySettle: true, status: "failed" });
 f.run().result("old-lead", true);
 assert.deepEqual(f.run().snapshot(), state);
 assert.deepEqual(f.entries(), prior);
 assert.equal(f.run().admitTool("ordinary-after-old-result"), true);
});

test("Navigation cannot clear a genuine journal write failure", async () => {
 const f = await messageFixture(), prior = structuredClone(f.entries());
 f.failAppend(true);
 f.run().observeAgent(f.message.to, { status: "idle" });
 assert.equal(f.run().snapshot()?.reason, "recording");
 f.failAppend(false); f.branch(structuredClone(prior));
 await f.emit("session_tree");
 await f.emit("before_agent_start", { messageType: "user", prompt: "ordinary" });
 assert.equal(f.run().admitTool("must-remain-blocked"), false);
 await assert.rejects(f.run().begin(DEFAULT_BUDGET));
 assert.deepEqual(f.entries(), prior);
});

test("Navigation retains a rejected child shutdown and never appends into the target", async () => {
 const f = await messageFixture();
 f.run().reserveAgent()!.attach(async () => { throw new Error("child shutdown not confirmed"); });
 const prior = structuredClone(f.entries().slice(0, f.entries().findIndex(e => e.data?.messageDelta?.length)));
 f.branch(structuredClone(prior));
 f.run().observeAgent(f.message.to, { status: "idle" });
 await f.emit("session_tree");
 await f.run().release();
 assert.equal(f.run().admitTool("must-remain-blocked"), false);
 await assert.rejects(f.run().begin(DEFAULT_BUDGET));
 assert.deepEqual(f.entries(), prior);
});

test("Navigation revalidates the selected leaf after a deferred drain", async () => {
 const f = await messageFixture();
 let release!: () => void;
 const held = new Promise<void>(resolve => { release = resolve; });
 f.run().reserveAgent()!.attach(() => held);
 const generation = f.run().generation;
 const b = await saved(), c = { ...await saved(), requestId: "request-c" };
 f.branch(branchOf(b));
 const first = f.emit("session_tree"); await Promise.resolve();
 const target = branchOf(c).map(e => ({ ...e, id: e.id === "request-b" ? "request-c" : "saved-c" }));
 f.branch(structuredClone(target));
 release(); await first;
 assert.equal(f.run().generation, generation, "obsolete restore cannot advance incarnation");
 assert.equal(f.run().admitTool("between-hooks"), false);
 assert.deepEqual(f.entries(), target);
 await f.emit("session_tree");
 assert.equal(f.run().snapshot()?.id, c.id);
 assert.equal(f.run().admitTool("after-current-hook"), true);
 assert.deepEqual(f.entries(), target);
});

test("Navigation refuses terminal reconciliation and cancellation if their publication detaches", async () => {
 for (const operation of ["task", "message"]) {
  const f = operation === "message" ? await messageFixture() : fixture();
  if (operation === "task") { await f.start(); taskCall(f, { action: "create", title: "Inspect workspace" }); taskCall(f, { action: "claim", id: "t1" }); }
  await f.run().stop();
  const source = f.run().snapshot()!, target = structuredClone(f.entries().slice(0, -1));
  f.branch(structuredClone(target));
  if (operation === "task") {
   assert.equal(await f.run().reconcileTask(source, "t1", "accept", () => true), false);
   assert.deepEqual(f.run().snapshot()!.taskBoard, source.taskBoard);
  } else {
   assert.equal(await f.run().cancelSavedMessage(source, source.messageLedger!.messages[0].id, () => true), false);
   assert.deepEqual(f.run().snapshot()!.messageLedger, source.messageLedger);
  }
  assert.deepEqual(f.entries(), target);
  await f.emit("session_tree");
  assert.equal(f.run().admitTool("ordinary-after-refusal"), true);
 }
});

test("Navigation refuses a new run when closing the previous run detects detachment", async () => {
 const f = await messageFixture(), target = structuredClone(f.entries().slice(0, -1));
 f.branch(structuredClone(target));
 assert.equal(await f.run().begin(DEFAULT_BUDGET), false);
 assert.equal(f.run().active, false);
 assert.deepEqual(f.entries(), target);
 await f.emit("session_tree");
 assert.equal(f.run().admitTool("ordinary-after-restoration"), true);
});

test("Navigation stale lead continuation cannot steal a tree restoration ticket", async () => {
 const f = await messageFixture();
 let release!: () => void;
 const held = new Promise<void>(resolve => { release = resolve; });
 f.run().reserveAgent()!.attach(() => held);
 const stopping = f.run().stop();
 await f.command("resume"); assert.equal(f.sent.length, 1);
 const continuation = f.consume(f.sent[0]); await Promise.resolve();
 const aborts = f.aborts(), generation = f.run().generation, b = await saved(), target = branchOf(b);
 f.branch(structuredClone(target));
 const restoring = f.emit("session_tree"); await Promise.resolve();
 release(); await Promise.all([stopping, continuation, restoring]);
 assert.equal(f.run().generation, generation + 1);
 assert.equal(f.run().snapshot()?.id, b.id);
 assert.equal(f.run().admitTool("ordinary-after-stale-resume"), true);
 assert.equal(f.aborts(), aborts, "stale continuation cannot abort the selected session");
 assert.deepEqual(f.entries(), target);
});

test("Navigation evicted fresh start cannot reintroduce team tools or a playbook", async () => {
 const f = await messageFixture();
 let release!: () => void;
 const held = new Promise<void>(resolve => { release = resolve; });
 f.run().reserveAgent()!.attach(() => held);
 await f.emit("input", { source: "interactive", text: "ultracode: second goal" });
 const starting = f.emit("before_agent_start", { messageType: "user", prompt: "ultracode: second goal" });
 await Promise.resolve();
 const b = await saved(), target = branchOf(b); f.branch(structuredClone(target));
 const restoring = f.emit("session_tree"); await Promise.resolve();
 release(); const [result] = await Promise.all([starting, restoring]);
 assert.equal(result?.message, undefined);
 assert.equal(f.active().some(t => ["team_tasks", "team_context", "team_messages"].includes(t)), false);
 assert.equal(f.run().snapshot()?.id, b.id);
 assert.equal(f.run().admitTool("ordinary-after-evicted-start"), true);
 assert.deepEqual(f.entries(), target);
});

test("Navigation terminal fresh start revalidates selection before its first publication", async () => {
 const f = await messageFixture();
 let release!: () => void;
 const held = new Promise<void>(resolve => { release = resolve; });
 f.run().reserveAgent()!.attach(() => held);
 const stopping = f.run().stop();
 await f.emit("input", { source: "interactive", text: "ultracode: second goal" });
 const starting = f.emit("before_agent_start", { messageType: "user", prompt: "ultracode: second goal" });
 await Promise.resolve();
 const b = await saved(), target = branchOf(b); f.branch(structuredClone(target));
 release(); await Promise.all([stopping, starting]);
 assert.deepEqual(f.entries(), target);
 assert.equal(f.run().active, false);
 await f.emit("session_tree");
 assert.equal(f.run().snapshot()?.id, b.id);
 assert.equal(f.run().admitTool("ordinary-after-fresh-refusal"), true);
});

test("Navigation detached commands do not show old message bodies or edit the selected branch", async () => {
 const f = await messageFixture();
 const target = structuredClone(f.entries().slice(0, f.entries().findIndex(e => e.data?.messageDelta?.length)));
 f.branch(structuredClone(target));
 f.run().observeAgent(f.message.to, { status: "idle" });
 await f.command(`messages show ${f.message.id}`);
 assert.equal(f.notices.some(n => n.includes("saved finding")), false);
 await f.command("budget tools=3 agents=0 minutes=1");
 assert.deepEqual(f.entries(), target);
 await f.emit("session_tree");
 assert.equal(f.run().admitTool("ordinary-after-read-refusal"), true);
});

test("Navigation accepts old-scope settlement during drain and retains an unsealed subtree failure", async () => {
 for (const sealed of [false, true]) {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const f = await messageFixture(() => held);
  const relay = async (request: any) => {
   const response = await f.a.relay({ type: "extension_ui_request", method: "input", title: TEAM_RPC, id: "rpc", placeholder: JSON.stringify(request) });
   assert.ok(response && "value" in response && typeof response.value === "string");
   return JSON.parse(response.value);
  };
  const nested = await relay({ op: "reserve", name: "nested", task: "inspect" });
  assert.equal(nested.ok, true);
  assert.equal((await relay({ op: "forward", id: nested.id, request: { op: "attach", name: "nested" } })).ok, true);
  const target = structuredClone(f.entries().slice(0, f.entries().findIndex(e => e.data?.messageDelta?.length)));
  f.branch(structuredClone(target));
  f.run().observeAgent(f.message.to, { status: "idle" });
  const restoration = f.emit("session_tree"); await Promise.resolve();
  assert.equal((await relay({ op: "ended", status: "stopped", sealed, maySettle: false })).ok, true);
  release(); await restoration;
  assert.equal(f.run().admitTool("ordinary-after-settlement"), sealed);
  assert.equal((await relay({ op: "ended", status: "failed", sealed: false, maySettle: true })).ok, false);
  assert.deepEqual(f.entries(), target);
 }
});

test("Navigation successful lead resume still owns its published branch before injecting tools", async () => {
 const f = await messageFixture(); await f.run().stop(); await f.emit("session_tree");
 const source = structuredClone(f.entries()), aborts = f.aborts();
 await f.command("resume"); assert.equal(f.sent.length, 1);
 const resume = f.run().resume.bind(f.run());
 f.run().resume = async (...args) => { const accepted = await resume(...args); assert.equal(accepted, true); f.branch(structuredClone(source)); return accepted; };
 assert.equal((await f.consume(f.sent[0]))?.message, undefined);
 assert.equal(f.active().some(t => ["team_tasks", "team_context", "team_messages"].includes(t)), false);
 assert.deepEqual((await f.emit("context", { messages: [] })).messages, []);
 assert.equal(f.aborts(), aborts); assert.deepEqual(f.entries(), source);
 await f.emit("session_tree"); assert.equal(f.run().active, false);
});

test("Navigation new generic tools and reservations wait for the selected branch restoration", async () => {
 const f = await messageFixture(); await f.run().stop(); await f.emit("session_tree");
 assert.equal(f.run().admitTool("ordinary-before-move"), true);
 const target = branchOf(await saved()); f.branch(structuredClone(target));
 assert.equal((await f.emit("tool_call", { toolCallId: "stale-read", toolName: "read" }))?.block, true);
 assert.equal(await reserveTeamAgent(f.ctx.sessionManager, "stale-worker", "must not start"), undefined);
 assert.deepEqual(f.entries(), target);
 await f.emit("session_tree");
 assert.equal(f.run().admitTool("ordinary-after-current-hook"), true);
 assert.ok(await reserveTeamAgent(f.ctx.sessionManager, "current-worker", "allowed after restore"));
});

test("Navigation fresh start cannot accept a historical same-run journal suffix", async () => {
 const f = await messageFixture(); await f.run().stop();
 const prefix = structuredClone(f.entries());
 assert.equal(await f.run().cancelSavedMessage(f.run().snapshot()!, f.message.id, () => true), true);
 const later = structuredClone(f.entries()); assert.ok(later.length > prefix.length);
 f.branch(structuredClone(prefix)); await f.emit("session_tree");
 await f.emit("input", { source: "interactive", text: "ultracode: second goal" });
 const beginning = f.emit("before_agent_start", { messageType: "user", prompt: "ultracode: second goal" });
 f.branch(structuredClone(later)); await beginning;
 assert.deepEqual(f.entries(), later); assert.equal(f.run().active, false);
 await f.emit("session_tree"); assert.equal(f.run().admitTool("ordinary-after-historical-suffix"), true);
});

test("Navigation clears the prior widget before drain and after obsolete restoration", async () => {
 for (const trigger of ["restore", "observer"]) {
  const f = await messageFixture(); assert.ok(f.widgets.at(-1));
  let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  f.run().reserveAgent()!.attach(() => held);
  const target = branchOf(await saved()); f.branch(structuredClone(target));
  if (trigger === "observer") { f.run().observeAgent(f.message.to, { status: "idle" }); assert.equal(f.widgets.at(-1), undefined); }
  const restoring = f.emit("session_tree"); await Promise.resolve();
  assert.equal(f.widgets.at(-1), undefined);
  f.branch([]); release(); await restoring;
  assert.equal(f.widgets.at(-1), undefined);
  await f.emit("session_tree"); assert.equal(f.run().admitTool("ordinary-after-widget-cleanup"), true);
 }
});

test("Navigation display failures cannot turn detachment into a journal failure", async () => {
 const f = await messageFixture(), target = branchOf(await saved());
 f.ctx.ui.setWidget = () => { throw new Error("synthetic display failure"); };
 f.branch(structuredClone(target)); f.run().observeAgent(f.message.to, { status: "idle" });
 f.ctx.ui.setWidget = () => {};
 await f.emit("session_tree");
 assert.equal(f.run().admitTool("ordinary-after-display-failure"), true);
 assert.deepEqual(f.entries(), target);
});


test("Navigation concurrent input is refused before persistence even when presentation fails", async () => {
 for (const brokenUI of [false, true]) {
  const f = await messageFixture(); let release!: () => void;
  f.run().reserveAgent()!.attach(() => new Promise<void>(resolve => { release = resolve; }));
  const b = await saved(); f.branch(branchOf(b)); const restoring = f.emit("session_tree");
  await new Promise(resolve => setImmediate(resolve));
  const notify = f.ctx.ui.notify; if (brokenUI) f.ctx.ui.notify = () => { throw Error("display unavailable"); };
  try { assert.equal((await f.emit("input", { source: "rpc", text: "ultracode: do not arm a future turn" })).action, "handled"); }
  finally { f.ctx.ui.notify = notify; release(); await restoring; }
  assert.equal((await f.emit("input", { source: "rpc", text: "ordinary request" })).action, "continue");
  const result = await f.emit("before_agent_start", { messageType: "user", prompt: "ordinary request" });
  assert.equal(result?.message, undefined); assert.equal(f.run().active, false);
  assert.equal(f.run().admitTool("ordinary-after-input-refusal"), true); await f.run().stop();
 }
});

test("Navigation concurrent custom turns wait for the full selected-branch restoration", async () => {
 const f = await messageFixture(); let release!: () => void;
 f.run().reserveAgent()!.attach(() => new Promise<void>(resolve => { release = resolve; }));
 const b = await saved(), target = branchOf(b); f.branch(target);
 const restoring = f.emit("session_tree"); await new Promise(resolve => setImmediate(resolve));
 let appended = false;
 const prompt = f.emit("before_agent_start", { messageType: "custom", message: { customType: "concurrent-fixture", content: "unrelated custom turn" } }).then(() => {
  appended = true; f.branch([...f.entries(), { id: "concurrent-entry", type: "custom_message", customType: "concurrent-fixture", content: "unrelated custom turn" }]);
 });
 try { await new Promise(resolve => setImmediate(resolve)); assert.equal(appended, false, "initial messages must wait until the tree hook is complete"); }
 finally { release(); await Promise.all([restoring, prompt]); }
 assert.equal(f.run().snapshot()?.id, b.id); assert.equal(f.run().branchDetached, false);
 assert.equal(f.run().admitTool("ordinary-after-concurrent-turn"), true);
 assert.equal(f.entries().filter(e => e.customType === "sepia-ultracode-run-v1").length, 1);
 await f.run().stop();
});


test("Workspaces operator consent attaches once and restores only the saved directory observation", async () => {
 const root = mkdtempSync(join(tmpdir(), "workspace-consent-")); mkdirSync(join(root, "selected")); writeFileSync(join(root, "selected/canary"), "human text");
 const f = fixture(); f.ctx.cwd = root; publishReadPolicy(() => () => true);
 try {
  await f.start(); taskCall(f, { action: "create", title: "inspect source" }); await f.run().stop();
  await f.command("workspace attach t1 selected");
  assert.equal(f.questions.length, 1); assert.ok(f.questions[0].includes("selected")); assert.ok(f.questions[0].includes("inspect source"));
  const saved = f.run().snapshot()!; assert.equal(saved.taskBoard!.tasks[0].workspace!.path, "selected");
  assert.equal(observedRun(f.entries())!.taskBoard!.tasks[0].workspace!.path, "selected");
  await f.command("workspace attach t1 selected"); assert.equal(f.questions.length, 1);
  await f.emit("session_tree"); assert.equal(f.sent.length, 0); assert.equal(f.run().active, false);
  assert.deepEqual(f.run().snapshot()!.taskBoard!.tasks[0].workspace, saved.taskBoard!.tasks[0].workspace);
  await f.command("workspace"); assert.ok(f.notices.at(-1)!.includes("selected"));
  await f.command("workspace inspect t1"); assert.ok(f.notices.at(-1)!.includes("selected"));
  assert.equal(readFileSync(join(root, "selected/canary"), "utf8"), "human text");
 } finally { await f.run().stop(); publishReadPolicy(() => () => false); rmSync(root, { recursive: true, force: true }); }
});
test("Workspaces confirmation revalidates branch permission directory identity and cancellation", async () => {
 for (const change of ["cancel", "permission", "directory", "branch", "busy", "recording"] as const) {
  const root = mkdtempSync(join(tmpdir(), "workspace-stale-consent-")); mkdirSync(join(root, "selected"));
  const f = fixture(); f.ctx.cwd = root; let allowed = true; publishReadPolicy(() => () => allowed);
  try {
   await f.start(); taskCall(f, { action: "create", title: "pending" }); await f.run().stop();
   const originalRun = f.run().snapshot()!.id;
   f.ctx.ui.select = async (_title: string, options: string[]) => {
    if (change === "permission") allowed = false;
    if (change === "directory") { renameSync(join(root, "selected"), join(root, "old")); mkdirSync(join(root, "selected")); }
    if (change === "branch") { f.branch(branchOf(await saved())); await f.emit("session_tree"); }
    if (change === "busy") f.idle(false);
    if (change === "recording") f.failAppend(true);
    return options[change === "cancel" ? 1 : 0];
   };
   await f.command("workspace attach t1 selected");
   assert.equal(f.run().snapshot()!.taskBoard?.tasks[0]?.workspace, undefined, change);
   assert.equal(f.entries().filter(e => e.customType === "sepia-ultracode-run-v1" && e.data.id === originalRun).some(e => e.data.taskDelta?.some((t: any) => t.workspace)), false, change);
   assert.equal(f.sent.length, 0, change);
  } finally { f.failAppend(false); await f.run().stop(); publishReadPolicy(() => () => false); rmSync(root, { recursive: true, force: true }); }
 }
});

test("Workspaces invalid operator separator never falls through to a model request", async () => {
 const f = fixture(); const prompts: string[] = []; f.ctx.sendUserMessage = async (text: string) => { prompts.push(text); };
 await f.start(); await f.run().stop(); const before = f.entries().length;
 for (const separator of ["\t", "\n", "\u00a0"]) await f.command(`workspace${separator}attach t1 selected`);
 assert.deepEqual(prompts, []); assert.equal(f.sent.length, 0); assert.equal(f.entries().length, before);
});
