import { randomUUID } from "node:crypto";
import { setMessageResender } from "../extensions/shared/ultracode-messages.ts";
import { recipeFor, setRecoveryLauncher } from "../extensions/shared/ultracode-recovery.ts";
import { reserveTeamAgent } from "../extensions/shared/ultracode-team.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import ultracode from "../extensions/ultracode.ts";
import { UltracodeRun, DEFAULT_BUDGET, ultracodeRun, type RunSnapshot } from "../extensions/shared/ultracode-run.ts";

function fixture(restoredTools: string[] = []) {
 let active = [...restoredTools]; const tools = new Map<string, any>();
 const handlers = new Map<string, ((event: any, ctx: any) => any)[]>();
 let command: any, branch: any[] = [], serial = 0, idle = true, aborts = 0;
 const sent: any[] = [], notices: string[] = [], questions: string[] = [];
 const manager = { getBranch: () => branch, buildContextEntries: () => branch, getLeafId: () => branch.at(-1)?.id ?? null };
 const ctx: any = { sessionManager: manager, hasUI: true, mode: "rpc", isIdle: () => idle, abort: () => { aborts++; }, ui: {
  theme: { fg: (_: string, text: string) => text }, setWidget: () => {}, setStatus: () => {}, notify: (text: string) => notices.push(text),
  select: async (title: string, options: string[]) => { questions.push(title); return options[0]; },
 } };
 ultracode({ registerTool: (tool: any) => tools.set(tool.name, tool), on: (name: string, fn: any) => { handlers.set(name, [...(handlers.get(name) ?? []), fn]); return () => {}; }, registerCommand: (_: string, value: any) => { command = value; }, appendEntry: (customType: string, data: any) => branch.push({ id: `entry-${++serial}`, type: "custom", customType, data: structuredClone(data) }), getAllTools: () => [...tools.values()], getActiveTools: () => active, setActiveTools: (names: string[]) => { active = names; }, sendMessage: (message: any) => sent.push(message) } as any);
 const emit = async (name: string, event: any = {}) => { let result: any; for (const fn of handlers.get(name) ?? []) result = await fn(event, ctx) ?? result; return result; };
 return { active: () => active, ctx, sent, notices, questions, emit, command: (text: string) => command.handler(text, ctx), run: () => ultracodeRun(manager)!, branch: (value: any[]) => { branch = value; }, entries: () => branch, idle: (value: boolean) => { idle = value; }, aborts: () => aborts,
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

async function messageFixture() {
 const f=fixture();await f.start();const a=(await reserveTeamAgent(f.ctx.sessionManager,"worker","task"))!,lease=randomUUID();await a.attach(async()=>{},"worker",lease);
 f.run().admitTool("send",undefined,"send_message");const message=f.run().sendMessages("lead","send",[{name:"worker",grantLease:lease}],"saved finding")![0];f.run().result("send",false);
 return {...f,message};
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
