import { UltracodeRun, DEFAULT_BUDGET, setUltracodeRun } from "../extensions/shared/ultracode-run.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import agentTools from "../extensions/subagents/index.ts";
import { AgentGrants } from "../extensions/subagents/grants.ts";
import { enterSession } from "../extensions/shared/state.ts";
import { createTeamDir, takeMessages, writeMember, sendMessage, RecipientsChanged, type TeamMember } from "../extensions/subagents/team.ts";

const member = (name: string, grantLease = randomUUID()): TeamMember => ({ name, grantLease, agent: "review", task: "synthetic", status: "idle", startedAt: 1, updatedAt: 1 });
async function fixture(t: TestContext, run: (f: {team: string; initial: TeamMember; second: TeamMember; session: object; send: (to?: string, signal?: AbortSignal) => Promise<any>; checked: Promise<void>; resume: () => void; calls: string[]}) => Promise<void>, sender = "lead") {
 const previous = process.env.PI_CODING_AGENT_DIR;
 const agentDir = mkdtempSync(join(tmpdir(), "sepia-mailbox-"));
 process.env.PI_CODING_AGENT_DIR = agentDir;
 const team = createTeamDir();
 const callbacks = new Map<string, Function>();
 const tools = new Map<string, {execute: Function}>();
 const oldName = process.env.SEPIA_AGENT_NAME;
 process.env.SEPIA_AGENT_NAME = sender;
 agentTools({on: (name: string, handler: Function) => callbacks.set(name, handler), registerTool: (tool: {name: string; execute: Function}) => tools.set(tool.name, tool), registerCommand: () => undefined, appendEntry: () => undefined} as never);
 if (oldName === undefined) delete process.env.SEPIA_AGENT_NAME; else process.env.SEPIA_AGENT_NAME = oldName;
 const sessionManager = { getSessionFile: () => undefined, getBranch: () => [] };
 const ctx = { cwd: process.cwd(), sessionManager, ui: { setStatus: () => undefined }, isProjectTrusted: () => false };
 const event = { reason: "startup" };
 enterSession(event, sessionManager).teamDir = team;
 const initial = member("initial"), second = member("second");
 writeMember(team, initial); writeMember(team, second);
 let checked!: () => void, resume!: () => void;
 const preflight = new Promise<void>(resolve => { checked = resolve; });
 const hold = new Promise<void>(resolve => { resume = resolve; });
 const calls: string[] = [];
 const mock = t.mock.method(AgentGrants.prototype, "destination", async (id: string) => { calls.push(id); if (id === initial.grantLease) { checked(); await hold; } return true; });
 await callbacks.get("session_start")!(event, ctx);
 try { await run({team, initial, second, session: sessionManager, checked: preflight, resume, calls, send: (to = "*", signal) => tools.get("send_message")!.execute("c", {to, message: "synthetic broadcast"}, signal, undefined, ctx)}); }
 finally { resume(); await callbacks.get("session_shutdown")!({reason: "quit"}, ctx); mock.mock.restore(); if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous; }
}
it("holds a broadcast to its exact authorized membership snapshot", async t => fixture(t, async f => {
 const sending = f.send(); await f.checked;
 const late = member("late"); writeMember(f.team, late); f.resume();
 const outcome = await sending;
 assert.deepEqual(outcome.details.recipients.sort(), ["initial", "second"]);
 assert.equal(takeMessages(f.team, "late").length, 0);
 assert.deepEqual(f.calls.sort(), [f.initial.grantLease, f.second.grantLease].sort());
 assert.equal(takeMessages(f.team, "initial").length, 1); assert.equal(takeMessages(f.team, "second").length, 1);
}));
for (const change of ["retarget", "remove", "stop"] as const) it(`refuses the entire broadcast when a checked recipient changes: ${change}`, async t => fixture(t, async f => {
 const sending = f.send(); const rejected = assert.rejects(sending, /recipients changed|destinataires ont changé/i); await f.checked;
 if (change === "remove") rmSync(join(f.team, "members", "second.json"));
 else writeMember(f.team, change === "retarget" ? member("second") : {...f.second, status: "stopped"});
 f.resume(); await rejected;
 assert.equal(takeMessages(f.team, "initial").length, 0); assert.equal(takeMessages(f.team, "second").length, 0);
}));
it("refuses a direct recipient retargeted while its permission is checked", async t => fixture(t, async f => {
 const sending = f.send("initial"); const rejected = assert.rejects(sending); await f.checked;
 writeMember(f.team, member("initial")); f.resume(); await rejected;
 assert.equal(takeMessages(f.team, "initial").length, 0);
}));
it("allows a stable direct recipient and a harmless reachable status change", async t => fixture(t, async f => {
 const sending = f.send("initial"); await f.checked;
 writeMember(f.team, {...f.initial, status: "running"}); f.resume();
 assert.deepEqual((await sending).details.recipients, ["initial"]);
 assert.equal(takeMessages(f.team, "initial").length, 1); assert.equal(takeMessages(f.team, "second").length, 0);
}));

it("permits the reserved lead without a grant lease", async t => fixture(t, async f => {
 writeMember(f.team, {...member("lead"), agent: "lead", grantLease: undefined});
 const sending = f.send(); await f.checked; f.resume();
 assert.deepEqual((await sending).details.recipients.sort(), ["initial", "lead", "second"]);
 assert.equal(f.calls.length, 2); assert.equal(takeMessages(f.team, "lead").length, 1);
}, "sender"));
for (const change of ["lease", "definition"] as const) it(`refuses a reserved lead identity changed during preflight: ${change}`, async t => fixture(t, async f => {
 const lead = {...member("lead"), agent: "lead", grantLease: undefined}; writeMember(f.team, lead);
 const sending = f.send(); const rejected = assert.rejects(sending); await f.checked;
 writeMember(f.team, change === "lease" ? {...lead, grantLease: randomUUID()} : {...lead, agent: "review"});
 f.resume(); await rejected;
 for (const name of ["initial", "lead", "second"]) assert.equal(takeMessages(f.team, name).length, 0);
}, "sender"));
it("refuses an impersonated lead before checking a normal recipient", async t => fixture(t, async f => {
 writeMember(f.team, {...member("lead"), agent: "lead"});
 await assert.rejects(f.send("lead"), /not authorized|pas autorisé/); assert.equal(f.calls.length, 0);
 assert.equal(takeMessages(f.team, "lead").length, 0);
}, "sender"));

it("rechecks the reserved lead identity at the final publication boundary", () => {
 const team = createTeamDir(); const lead = {...member("lead"), agent: "lead", grantLease: undefined};
 writeMember(team, lead); const expected = [{name: "lead", grantLease: undefined}];
 writeMember(team, {...lead, agent: "review"});
 assert.throws(() => sendMessage(team, "sender", "lead", "private", expected), RecipientsChanged);
 assert.equal(takeMessages(team, "lead").length, 0);
 writeMember(team, lead);
 assert.equal(sendMessage(team, "sender", "lead", "valid", expected).length, 1);
});

async function inFrench(run: () => Promise<void>): Promise<void> {
 const previous = process.env.SEPIA_LANGUAGE; process.env.SEPIA_LANGUAGE = "fr";
 try { await run(); } finally { if (previous === undefined) delete process.env.SEPIA_LANGUAGE; else process.env.SEPIA_LANGUAGE = previous; }
}
it("reports an ended direct recipient before reading its expired lease", async t => inFrench(() => fixture(t, async f => {
 writeMember(f.team, {...f.initial, status: "stopped", grantLease: undefined});
 await assert.rejects(f.send("initial"), /^Error: Agent "initial" has ended \(stopped\) and cannot receive messages$/);
 assert.equal(f.calls.length, 0); assert.equal(takeMessages(f.team, "initial").length, 0);
})));
it("keeps denied mailbox authorization in English in a French process", async t => inFrench(() => fixture(t, async f => {
 writeMember(f.team, {...member("lead"), agent: "lead"});
 await assert.rejects(f.send("lead"), /^Error: Agent provider access is not authorized or its profile\/account changed\. Request a new approval\.$/);
 assert.equal(f.calls.length, 0); assert.equal(takeMessages(f.team, "lead").length, 0);
}, "sender")));
it("keeps changed recipient failures in English in a French process", async t => inFrench(() => fixture(t, async f => {
 const sending = f.send("initial");
 const rejected = assert.rejects(sending, /^Error: The recipients changed during the permission check\. No message was sent\. Check the team and retry if needed\.$/);
 await f.checked; writeMember(f.team, member("initial")); f.resume(); await rejected;
 assert.equal(takeMessages(f.team, "initial").length, 0);
})));

it("Durable managed send cannot fall back after stop during grant preflight",async t=>fixture(t,async f=>{
 const run=new UltracodeRun(()=>{},()=>{});setUltracodeRun(f.session,run);await run.begin(DEFAULT_BUDGET);run.admitTool("c",undefined,"send_message");
 const sending=f.send("initial"), rejected=assert.rejects(sending);await f.checked;await run.release();f.resume();await rejected;
 assert.equal(takeMessages(f.team,"initial").length,0);assert.equal(run.snapshot()!.messageLedger!.messages.length,0);
}));
it("Durable send honors cancellation while the destination grant check is pending",async t=>fixture(t,async f=>{
 const controller=new AbortController(),sending=f.send("initial",controller.signal),rejected=assert.rejects(sending);await f.checked;controller.abort();f.resume();await rejected;assert.equal(takeMessages(f.team,"initial").length,0);
}));
