import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { TeamScope, reserveTeamAgent, installTeamClient, TEAM_RPC, type TeamInput } from "../extensions/shared/ultracode-team.ts";
import { UltracodeRun, DEFAULT_BUDGET, setUltracodeRun, restoredRun, type RunSnapshot } from "../extensions/shared/ultracode-run.ts";
async function fixture(tools = 3, agents = 3) {
 const saved: RunSnapshot[] = []; let aborted = 0;
 const run = new UltracodeRun(s => { saved.push(s); }, () => { aborted++; });
 await run.begin({ ...DEFAULT_BUDGET, tools, agents }); run.anchorRequest("request");
 const session = {}; setUltracodeRun(session, run);
 const reserve = (name = "worker") => reserveTeamAgent(session, name, "Explore the shared task");
 return { run, saved, reserve, aborted: () => aborted };
}
const rpc = (request: unknown): any => ({ method: "input", type: "extension_ui_request", id: "rpc", title: TEAM_RPC, placeholder: JSON.stringify(request) });
async function ask(admission: NonNullable<Awaited<ReturnType<typeof reserveTeamAgent>>>, request: unknown) {
 const response: any = await admission.relay(rpc(request)); return JSON.parse(response.value);
}
test("Team budget serializes sibling and nested tool admissions and persists before reply", async () => {
 const f = await fixture(2); const a = (await f.reserve("a"))!, b = (await f.reserve("b"))!;
 await a.attach(async () => {}); await b.attach(async () => {});
 const replies = await Promise.all([ask(a, { op: "tool", id: "same" }), ask(b, { op: "tool", id: "same" })]);
 assert.deepEqual(replies, [{ ok: true }, { ok: true }]); assert.equal(f.saved.at(-1)?.tools, 2);
 assert.equal(f.saved.at(-1)?.pendingTools, 2); assert.equal((await ask(a, { op: "tool", id: "next" })).ok, false);
 assert.equal(f.run.snapshot()?.status, "budget"); assert.equal(f.aborted(), 1); await f.run.stop();
});
test("Team budget charges grandchild attempts before consent and rejects sibling forwarding", async () => {
 const f = await fixture(5, 2); const a = (await f.reserve())!; await a.attach(async () => {});
 const nested = await ask(a, { op: "reserve", name: "nested", task: "Inspect" }); assert.equal(nested.ok, true);
 assert.equal(f.saved.at(-1)?.agents, 2);
 assert.equal((await ask(a, { op: "forward", id: nested.id, request: { op: "attach" } })).ok, true);
 assert.equal((await ask(a, { op: "forward", id: nested.id, request: { op: "tool", id: "nested-call" } })).ok, true);
 assert.equal(f.run.snapshot()?.tools, 1); assert.equal(f.run.snapshot()?.activeAgents, 2);
 assert.equal((await ask(a, { op: "forward", id: "unowned", request: { op: "tool", id: "x" } })).ok, false);
 assert.equal((await ask(a, { op: "forward", id: nested.id, request: { op: "reserve", name: "third", task: "too much" } })).ok, false);
 assert.equal(f.run.snapshot()?.agents, 2); await f.run.stop();
});
test("Team budget binds old scopes across stop release branch and explicit continuation", async () => {
 const f = await fixture(); const old = (await f.reserve())!; await old.attach(async () => {});
 await f.run.stop(); const source = f.run.snapshot()!;
 assert.equal((await ask(old, { op: "tool", id: "after-stop" })).ok, false);
 assert.equal(await f.run.resume(source, DEFAULT_BUDGET), true);
 assert.equal((await ask(old, { op: "tool", id: "after-resume" })).ok, false);
 await f.run.release(); const plain = (await f.reserve("ordinary"))!; await plain.attach(async () => {});
 assert.equal(plain.managed, false); assert.equal(await plain.allowed(), true);
 await f.run.begin(DEFAULT_BUDGET); assert.equal(await plain.allowed(), false); await f.run.stop();
});
test("Team registry retains parent provenance and separate todo observations without replay", async () => {
 const f = await fixture(); const a = (await f.reserve("worker"))!; const busy = await a.attach(async () => {});
 await ask(a, { op: "tool", id: "todo" }); await ask(a, { op: "result", id: "todo", error: false, steps: [{ content: "Check module", status: "completed" }] });
 busy(false); await a.finish("completed");
 const snapshot = f.run.snapshot()!; assert.equal(snapshot.team?.[0].status, "completed");
 assert.equal(snapshot.team?.[0].tools, 1); assert.equal(snapshot.team?.[0].steps[0].content, "Check module"); assert.deepEqual(snapshot.steps, []);
 const pending = (await f.reserve("pending"))!; await pending.attach(async () => {});
 const restored = restoredRun(f.run.snapshot())!; assert.equal(restored.team?.[1].status, "interrupted"); assert.equal(restored.team?.[0].status, "completed");
 assert.equal(restoredRun({ ...snapshot, team: [{ ...snapshot.team![0], parent: "missing" }] }), undefined);
 assert.equal(restoredRun({ ...snapshot, team: [snapshot.team![0], snapshot.team![0]] }), undefined);
 await f.run.stop();
});
test("Team transport rejects malformed oversized and recursive requests without showing dialogs", async () => {
 const f = await fixture(); const a = (await f.reserve())!; await a.attach(async () => {});
 for (const request of [{ op: "bogus" }, { op: "tool", id: "x".repeat(257) }, { op: "reserve", name: "x", task: "x".repeat(20_000) }]) assert.equal((await ask(a, request)).ok, false);
 assert.equal(JSON.parse((await a.relay({ ...rpc({ op: "probe" }), placeholder: " ".repeat(20_000) + JSON.stringify({ op: "probe" }) }) as any).value).ok, false);
 assert.equal(await a.relay({ ...rpc({ op: "probe" }), title: "A real question" }), undefined);
 assert.equal(f.run.snapshot()?.tools, 0); await f.run.stop();
});
test("Team observation failure refuses grants and attempts cannot reset the workflow budget", async () => {
 let fail = false; const run = new UltracodeRun(() => { if (fail) throw new Error("disk"); }, () => {});
 await run.begin(DEFAULT_BUDGET); const scope = new TeamScope(run); fail = true;
 assert.equal((await scope.request({ op: "reserve", name: "child", task: "task" })).ok, false); await run.stop();
});
for (const op of ["result", "finish", "ended", "turn"] as const) {
 test(`Team acknowledges ${op} only after the last observation on the same branch`, async () => {
  for (const mode of ["saved", "disk", "detached"] as const) {
   let observe = false, writes = 0;
   const run = new UltracodeRun(s => {
    if (!observe || (op === "turn" && s.activeAgents !== 0) ||
        ((op === "finish" || op === "ended") && s.team?.[0].status !== "completed")) return;
    writes++;
    if (mode === "disk") throw new Error("storage unavailable");
    if (mode === "detached") return "detached";
   }, () => {});
   await run.begin(DEFAULT_BUDGET);
   try {
    const root = new TeamScope(run);
    const { id } = await root.request({ op: "reserve", name: "child", task: "check" });
    const child = root.child(id!)!;
    assert.equal((await child.request({ op: "attach" })).ok, true);
    if (op === "result") assert.equal((await child.request({ op: "tool", id: "call" })).ok, true);
    observe = true;
    const event = op === "result" ? { op, id: "call", error: false } as const
     : op === "turn" ? { op, checkpoint: { turn: 1, outcome: "completed", truncated: false, text: "done" }, terminal: true } as const
     : { op, status: "completed", sealed: true, maySettle: false } as const;
    assert.equal((await child.request(event)).ok, mode === "saved", mode);
    assert.equal(writes, 1);
    if (mode === "disk") assert.equal(run.snapshot()?.reason, "recording");
    if (mode === "detached") assert.equal(run.branchDetached, true);
    assert.equal((await child.request(event)).ok, mode === "saved" && (op === "finish" || op === "ended"));
    assert.equal((await child.request({ op: "activity", busy: false })).ok, mode === "saved");
   } finally { await run.stop(); }
  }
 });
}
test("Team first exit reconciles descendants after parent finish and admission closure", async () => {
 const { run, saved } = await fixture();
 try {
  const root = new TeamScope(run);
  const attach = async (parent: TeamScope, name: string) => {
   const { id } = await parent.request({ op: "reserve", name, task: "check" });
   const child = parent.child(id!)!;
   assert.equal((await child.request({ op: "attach" })).ok, true);
   return child;
  };
  const parent = await attach(root, "parent"), nested = await attach(parent, "nested");
  assert.equal((await parent.request({ op: "finish", status: "completed" })).ok, true);
  run.setAdmissionAuthority(() => false);
  const exit = { op: "ended", status: "completed", sealed: true, maySettle: false } as const;
  assert.equal((await parent.request(exit)).ok, true);
  assert.equal(saved.at(-1)?.team?.find(m => m.id === nested.id)?.status, "stopped");
  assert.equal((await parent.request(exit)).ok, false);
 } finally { await run.stop(); }
});
test("Team pending result can settle after admission closes", async () => {
 const { run, saved } = await fixture();
 const root = new TeamScope(run);
 const { id } = await root.request({ op: "reserve", name: "child", task: "check" });
 const child = root.child(id!)!;
 assert.equal((await child.request({ op: "attach" })).ok, true);
 assert.equal((await child.request({ op: "tool", id: "last" })).ok, true);
 run.setAdmissionAuthority(() => false);
 const stopped = run.stop("interrupted");
 try {
  assert.equal((await child.request({ op: "tool", id: "late" })).ok, false);
  assert.equal((await child.request({ op: "result", id: "last", error: false })).ok, true);
  assert.equal(saved.at(-1)?.pendingTools, 0);
 } finally { await stopped; }
});
test("Team duplicate terminal receipts recheck the selected branch before restoration", async () => {
 for (const op of ["finish", "ended"] as const) {
  const { run } = await fixture();
  try {
   const root = new TeamScope(run);
   const { id } = await root.request({ op: "reserve", name: "child", task: "check" });
   const child = root.child(id!)!;
   assert.equal((await child.request({ op: "attach" })).ok, true);
   const event = { op, status: "completed", sealed: true, maySettle: false } as const;
   assert.equal((await child.request(event)).ok, true);
   run.setAdmissionAuthority(() => false);
   assert.equal((await child.request(event)).ok, false);
   run.setAdmissionAuthority(() => { throw new Error("context replaced"); });
   assert.equal((await child.request(event)).ok, false);
  } finally { await run.stop(); }
 }
});
test("Team client gates tools including codemode and refuses unavailable upstream before work", async () => {
 const handlers = new Map<string, any>(); let calls = 0, aborted = 0;
 const pi: any = { registerCommand: () => {}, on: (name: string, handler: any) => handlers.set(name, handler) };
 installTeamClient(pi);
 const ctx: any = { sessionManager: {}, abort: () => { aborted++; }, ui: { input: async () => { calls++; return undefined; } } };
 await handlers.get("session_start")({}, ctx); assert.equal(calls, 0, "RPC reader is not attached at session_start");
 const blocked = await handlers.get("tool_call")({ toolCallId: "codemode/nested" }, ctx);
 assert.equal(blocked.block, true); assert.equal(aborted, 1);
 await handlers.get("before_agent_start")({}, ctx); assert.equal(aborted, 2); assert.equal(calls, 1);
});

test("Team recursive stop is one physical stop and sealed teardown reconciles nested activity", async () => {
 const f = await fixture(); const a = (await f.reserve())!; let stopped = 0;
 await a.attach(async () => { stopped++; });
 const nested = await ask(a, { op: "reserve", name: "nested", task: "wait" });
 await ask(a, { op: "forward", id: nested.id, request: { op: "attach" } });
 await f.run.stop(); assert.equal(stopped, 1);
});
test("Team client treats descendant refusal as a result rather than poisoning its own channel", async () => {
 const handlers = new Map<string, any>(); let calls = 0;
 installTeamClient({ registerCommand: () => {}, on: (name: string, handler: any) => handlers.set(name, handler) } as any);
 const ctx: any = { sessionManager: {}, abort: () => assert.fail("transport stayed live"), ui: { input: async () => JSON.stringify({ ok: ++calls > 1 }) } };
 await handlers.get("session_start")({}, ctx);
 assert.equal((await handlers.get("tool_call")({ toolCallId: "refused" }, ctx)).block, true);
 assert.equal(await handlers.get("tool_call")({ toolCallId: "next" }, ctx), undefined); assert.equal(calls, 2);
});
test("Ordinary delegation has no team-budget registry cap", async () => {
 const run = new UltracodeRun(() => {}, () => {}), session = {}; setUltracodeRun(session, run);
 for (let i = 0; i < 70; i++) { const admission = await reserveTeamAgent(session, "ordinary", "task"); assert.ok(admission); assert.equal(admission.managed, false); await admission.finish("completed"); }
 assert.equal(run.snapshot(), undefined);
});

test("Team shutdown uncertainty remains non-resumable after an earlier terminal stop", async () => {
 const f = await fixture(); const a = (await f.reserve())!; await a.attach(async () => {});
 const nested = await ask(a, { op: "reserve", name: "nested", task: "unfinished" });
 await ask(a, { op: "forward", id: nested.id, request: { op: "attach" } });
 await f.run.stop(); await a.exited("stopped");
 assert.equal(f.run.snapshot()?.reason, "shutdown"); assert.equal(f.run.snapshot()?.status, "interrupted");
 await assert.rejects(f.run.begin(DEFAULT_BUDGET));
 assert.equal(await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET), false);
});
test("Team sealed ancestor exit reconciles nested work without waiting until budget expiry", async () => {
 const f = await fixture(); const a = (await f.reserve())!; await a.attach(async () => {});
 const nested = await ask(a, { op: "reserve", name: "nested", task: "unfinished" });
 await ask(a, { op: "forward", id: nested.id, request: { op: "attach" } });
 await a.finish("completed");
 await a.relay({ type: "extension_ui_request", id: "seal", method: "setStatus", statusKey: "sepia-ultracode-team-closed-v1", statusText: "settled" });
 await a.exited("completed"); assert.equal(f.run.snapshot()?.activeAgents, 0);
 assert.equal(f.run.snapshot()?.team?.[0].status, "completed"); assert.equal(f.run.snapshot()?.team?.[1].status, "stopped");
 f.run.settled(false); await f.run.stop(); assert.equal(f.run.snapshot()?.status, "completed");
});

test("Team old-incarnation observations cannot change a restored branch with the same run ID", async () => {
 const f = await fixture(); const old = (await f.reserve())!; await old.attach(async () => {});
 await ask(old, { op: "tool", id: "pending" });
 await f.run.stop(); const saved = f.run.snapshot()!; await f.run.restore(saved);
 const before = f.run.snapshot(); await old.finish("completed");
 await ask(old, { op: "result", id: "pending", error: true });
 assert.deepEqual(f.run.snapshot(), before); await f.run.stop();
});
test("Team attachment records the actual unique agent name", async () => {
 const f = await fixture(); const a = (await f.reserve("general"))!;
 await a.attach(async () => {}, "general-1"); assert.equal(f.run.snapshot()?.team?.[0].name, "general-1"); await f.run.stop();
});

test("Team closed ancestor refuses new descendant work", async () => {
 const f = await fixture(); const a = (await f.reserve())!; await a.attach(async () => {});
 const nested = await ask(a, { op: "reserve", name: "nested", task: "task" });
 await ask(a, { op: "forward", id: nested.id, request: { op: "attach" } });
 await a.finish("completed");
 assert.equal((await ask(a, { op: "forward", id: nested.id, request: { op: "tool", id: "late" } })).ok, false);
 await f.run.stop();
});
test("Team terminal lifecycle is idempotent and preserves completed task evidence", async () => {
 const f = await fixture(); const a = (await f.reserve())!; await a.attach(async () => {});
 await a.finish("completed"); await a.finish("stopped"); await a.exited("stopped");
 assert.equal(f.run.snapshot()?.team?.[0].status, "completed"); await f.run.stop();
});
/** Pi's dialog as a relay is given it: answered when it is, ended when its signal is aborted, never by time. */
function relayDialog() {
 const options: { signal: AbortSignal; timeout?: number }[] = [];
 const input = (_title: string, _body: string, given: { signal: AbortSignal; timeout?: number }) => {
  options.push(given);
  return new Promise<undefined>((resolve) => { if (given.signal.aborted) resolve(undefined); else given.signal.addEventListener("abort", () => resolve(undefined), { once: true }); });
 };
 return { options, input };
}
/** The input of a process that is still read: no end has come. */
const openInput = () => Object.assign(new EventEmitter(), { readableEnded: false, destroyed: false });
const client = (input: TeamInput) => {
 const handlers = new Map<string, any>();
 installTeamClient({ registerCommand: () => {}, on: (name: string, handler: any) => handlers.set(name, handler) } as any, input);
 return handlers;
};
test("Team client rejects answers racing cancellation even on a stale context", async () => {
 for (const reason of ["abort", "close"] as const) {
  const input = openInput(), controller = new AbortController();
  client(input);
  const handlers = client(input);
  assert.equal(input.listenerCount("end"), 1);
  assert.equal(input.listenerCount("close"), 1);
  let calls = 0;
  const ctx = { sessionManager: {}, signal: controller.signal, abort() { throw new Error("stale"); }, ui: { input() {
   calls++;
   const reply = Promise.resolve(JSON.stringify({ ok: true }));
   if (reason === "abort") controller.abort(); else input.emit("close");
   return reply;
  } } };
  handlers.get("session_start")({}, ctx);
  assert.equal((await handlers.get("tool_call")({ toolCallId: "late" }, ctx))?.block, true);
  await handlers.get("before_agent_start")({}, ctx);
  assert.equal(calls, 1);
 }
});
test("Team client rejects an answer after a concurrent transport failure", async () => {
 const handlers = client(openInput());
 let first = true;
 const ctx = { sessionManager: {}, abort() {}, ui: { async input() {
  if (first) { first = false; return undefined; }
  return JSON.stringify({ ok: true });
 } } };
 handlers.get("session_start")({}, ctx);
 const call = (toolCallId: string) => handlers.get("tool_call")({ toolCallId }, ctx);
 const replies = await Promise.all([call("lost"), call("late")]);
 assert.deepEqual(replies.map(r => r?.block), [true, true]);
});
test("Team client relay carries the signal of its run and no deadline", { timeout: 5000 }, async () => {
 const handlers = client(openInput()), controller = new AbortController(), ui = relayDialog(); let aborted = 0;
 const ctx: any = { sessionManager: {}, signal: controller.signal, abort: () => { aborted++; }, ui: { input: ui.input } };
 await handlers.get("session_start")({}, ctx);
 const pending = handlers.get("tool_call")({ toolCallId: "tool" }, ctx);
 await new Promise<void>((resolve) => setImmediate(resolve));
 assert.equal(ui.options.length, 1);
 // The root answers once it has written its observation: a slow disk must not read as an absent root.
 assert.equal(ui.options[0].timeout, undefined, "the relay has a deadline");
 assert.equal(ui.options[0].signal.aborted, false);
 controller.abort();
 assert.equal((await pending).block, true, "a tool ran without an answer"); assert.equal(aborted, 1);
 assert.equal(ui.options[0].signal.aborted, true);
});
test("Team client relay sent with no run at work ends when this process's input ends", { timeout: 5000 }, async () => {
 const input = openInput(), handlers = client(input), ui = relayDialog();
 // Before a run starts, and once it has settled, Pi gives no signal of a run.
 const ctx: any = { sessionManager: {}, signal: undefined, abort: () => {}, ui: { input: ui.input } };
 await handlers.get("session_start")({}, ctx);
 const pending = handlers.get("before_agent_start")({}, ctx);
 await new Promise<void>((resolve) => setImmediate(resolve));
 assert.equal(ui.options.length, 1); assert.equal(ui.options[0].signal.aborted, false); assert.equal(ui.options[0].timeout, undefined);
 input.emit("end");
 await pending;
 assert.equal(ui.options[0].signal.aborted, true);
 // No answer can come after the input ends: the client is failed for good and relays nothing more.
 assert.equal((await handlers.get("tool_call")({ toolCallId: "late" }, ctx)).block, true); assert.equal(ui.options.length, 1);
});
test("Team client whose input has already ended relays nothing", { timeout: 5000 }, async () => {
 const handlers = client(Object.assign(openInput(), { readableEnded: true })), ui = relayDialog(); let aborted = 0;
 const ctx: any = { sessionManager: {}, abort: () => { aborted++; }, ui: { input: ui.input } };
 await handlers.get("session_start")({}, ctx);
 await handlers.get("before_agent_start")({}, ctx);
 assert.equal(ui.options.length, 1); assert.equal(ui.options[0].signal.aborted, true);
 // Once by the client for the relay that ended with no answer, once by the handler for the refused probe.
 assert.equal(aborted, 2);
});
test("Team client relay ends when this process's input closes", { timeout: 5000 }, async () => {
 const input = openInput(), handlers = client(input), ui = relayDialog();
 const ctx: any = { sessionManager: {}, signal: undefined, abort: () => {}, ui: { input: ui.input } };
 await handlers.get("session_start")({}, ctx);
 const pending = handlers.get("before_agent_start")({}, ctx);
 await new Promise<void>((resolve) => setImmediate(resolve));
 assert.equal(ui.options.length, 1); assert.equal(ui.options[0].signal.aborted, false);
 input.emit("close");
 await pending;
 assert.equal(ui.options[0].signal.aborted, true);
});
test("Team client whose input is already destroyed relays nothing", { timeout: 5000 }, async () => {
 const handlers = client(Object.assign(openInput(), { destroyed: true })), ui = relayDialog(); let aborted = 0;
 const ctx: any = { sessionManager: {}, abort: () => { aborted++; }, ui: { input: ui.input } };
 await handlers.get("session_start")({}, ctx);
 await handlers.get("before_agent_start")({}, ctx);
 assert.equal(ui.options.length, 1); assert.equal(ui.options[0].signal.aborted, true);
 // Once by the client for the relay that ended with no answer, once by the handler for the refused probe.
 assert.equal(aborted, 2);
});

test("Team terminal exit completes only a quiescent waiting coordinator", async () => {
 for (const queued of [true, false]) {
  const run = new UltracodeRun(() => {}, () => {}, () => 0, () => !queued), session = {}; setUltracodeRun(session, run);
  await run.begin(DEFAULT_BUDGET);
  const a = (await reserveTeamAgent(session, "worker", "wait"))!; await a.attach(async () => {});
  run.settled(false); assert.equal(run.snapshot()?.status, "waiting");
  await a.exited("stopped", true); assert.equal(run.snapshot()?.status, queued ? "waiting" : "completed"); await run.stop();
 }
});


test("Team unexpected exit cannot complete ahead of a runtime-deferred follow-up", async () => {
 const run = new UltracodeRun(() => {}, () => {}, () => 0, () => true), session = {}; setUltracodeRun(session, run);
 await run.begin(DEFAULT_BUDGET); const a = (await reserveTeamAgent(session, "worker", "wait"))!;
 await a.attach(async () => {}); run.settled(false);
 // Pi can report idle/no pending messages while holding a deferred agent_settled follow-up.
 await a.exited("failed", false); assert.equal(run.snapshot()?.status, "waiting");
 assert.equal(run.admitTool("followup-tool"), true); run.result("followup-tool", false);
 run.settled(false); await run.stop(); assert.equal(run.snapshot()?.status, "completed");
});


test("Team leader and descendant call identities cannot collide", async () => {
 const f = await fixture(5); const a = (await f.reserve("worker"))!; await a.attach(async () => {});
 const member = f.run.snapshot()!.team![0];
 const leaderId = `${member.id}:shared`;
 assert.equal(f.run.admitTool(leaderId), true);
 assert.equal((await ask(a, { op: "tool", id: "shared" })).ok, true);
 assert.equal(f.run.snapshot()?.pendingTools, 2);
 f.run.result(leaderId, true);
 assert.equal(f.run.snapshot()?.pendingTools, 1);
 assert.equal(f.run.snapshot()?.team?.[0].failedTools, 0);
 await ask(a, { op: "result", id: "shared", error: true });
 assert.equal(f.run.snapshot()?.pendingTools, 0);
 assert.equal(f.run.snapshot()?.failedTools, 2);
 assert.equal(f.run.snapshot()?.team?.[0].failedTools, 1);
 await f.run.stop();
});
