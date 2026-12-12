import { navigationFixture } from "../fixtures/ultracode-navigation.ts";
import { dropDurableWake } from "../fixtures/durable-messages.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, mkdirSync, symlinkSync, unlinkSync, renameSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { createSandbox, Session } from "./harness.ts";
const widget = (session: Session) => session.transcript.widgets.filter(w => w.key === "sepia-ultracode-run").at(-1)?.lines?.join("\n") ?? "";

it("Ultracode gates real codemode nested writes at the coordinator budget", async () => {
	const box = createSandbox({ script: { lead: [
		{ tool: "codemode", args: { code: 'await tools.write({path:"first.txt",content:"first"}); await tools.write({path:"second.txt",content:"second"});' } },
		{ text: "done" },
	] } });
	const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
	try {
		await session.prompt("/ultracode budget tools=2 agents=0 minutes=1");
		await session.prompt("ultracode: write the two files");
		assert.equal(existsSync(join(box.project, "first.txt")), true);
		assert.equal(existsSync(join(box.project, "second.txt")), false);
		assert.match(widget(session), /2\/2/); assert.match(widget(session), /budget atteint/);
	} finally { await session.close(); }
});

it("Ultracode refuses direct agents before a zero delegation budget can start them", async () => {
	const box = createSandbox({ script: { lead: [
		{ tool: "agent", args: { agent: "general", task: "write", name: "worker" } }, { text: "done" },
	], worker: [{ tool: "write", args: { path: "child.txt", content: "child" } }, { text: "done" }] } });
	const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
	try {
		await session.prompt("/ultracode budget tools=10 agents=0 minutes=1");
		await session.prompt("ultracode: delegate the work");
		assert.equal(existsSync(join(box.project, "child.txt")), false);
		assert.match(widget(session), /0\/0/); assert.match(widget(session), /budget atteint/);
	} finally { await session.close(); }
});

it("Ultracode operator stop closes real background agents and retains an interrupted saved observation", async () => {
	const box = createSandbox({ script: { lead: [
		{ tool: "agent", args: { agent: "general", task: "wait then write", name: "worker", background: true } }, { text: "waiting" },
	], worker: [{ tool: "bash", args: { command: "sleep 3; printf done > child.txt" } }, { text: "done" }] } });
	const session = new Session(box, () => undefined, ["--permission-mode", "bypass"], { saved: true });
	try {
		await session.prompt("ultracode: delegate background work");
		await session.until(() => /attente des agents/.test(widget(session)), "the background work to be tracked");
		await session.prompt("/ultracode stop");
		assert.match(widget(session), /arrêté/);
		assert.equal(session.statuses.has("sepia-agent-stopped-v1:worker"), true);
		assert.equal(session.statuses.get("sepia-agent-stopped-v1:worker"), undefined);
		assert.equal(session.transcript.customMessages.some(text => text.includes('Background agent "worker"')), false);
	} finally { await session.close(); }
	await new Promise(resolve => setTimeout(resolve, 3300));
	assert.equal(existsSync(join(box.project, "child.txt")), false);
	const resumed = new Session(box, () => undefined, ["--continue"], { saved: true });
	try {
		await resumed.until(() => /arrêté/.test(widget(resumed)), "the saved observation after restart");
		assert.equal(resumed.transcript.toolResults.length, 0);
		assert.equal(existsSync(join(box.project, "child.txt")), false);
	} finally { await resumed.close(); }
});

it("Ultracode budgets survive restart without invoking the model and provider errors are visible", async () => {
	const box = createSandbox({ script: { lead: [{ error: "synthetic provider failure" }] } });
	const first = new Session(box, () => undefined, [], { saved: true });
	try { await first.prompt("/ultracode budget tools=3 agents=0 minutes=1"); }
	finally { await first.close(); }
	const second = new Session(box, () => undefined, ["--continue"], { saved: true });
	try {
		await second.prompt("ultracode: inspect the fixture");
		assert.match(widget(second), /0\/3/); assert.match(widget(second), /échec/);
	} finally { await second.close(); }
});

it("Ultracode never spawns after attachment publication fails", async () => {
	const { writeFileSync, readFileSync } = await import("node:fs");
	const box = createSandbox({ script: { lead: [
		{ tool: "agent", args: { agent: "general", task: "fixture", name: "worker" } }, { text: "done" },
	], worker: [{ text: "child" }] } });
	const marker = join(box.project, "spawned.txt"), reached = join(box.project, "fault.txt");
	const fault = join(box.agentDir, "attach-fault.mjs");
	writeFileSync(fault, `
	import fs from 'node:fs'; import {ChildProcess} from 'node:child_process';
	const originalSpawn=ChildProcess.prototype.spawn;
	ChildProcess.prototype.spawn=function(options) { if(options.envPairs?.includes('SEPIA_AGENT_NAME=worker'))fs.writeFileSync(${JSON.stringify(marker)},'spawned'); return originalSpawn.call(this,options); };
	export default function(pi) { pi.on('session_start',(_event,ctx)=>{ const manager=ctx.sessionManager; const append=manager.appendCustomEntry.bind(manager); manager.appendCustomEntry=(kind,data)=>{if(kind==='sepia-ultracode-run-v1'&&data?.activeAgents>0){fs.writeFileSync(${JSON.stringify(reached)},'reached');throw new Error('synthetic observation failure');} return append(kind,data);}; }); }
	`);
	const settingsFile = join(box.agentDir, "settings.json");
	const settings = JSON.parse(readFileSync(settingsFile, "utf8")); settings.extensions.push(fault); writeFileSync(settingsFile, JSON.stringify(settings));
	const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
	try {
		await session.prompt("ultracode: delegate the fixture");
		assert.equal(existsSync(reached), true);
		assert.equal(existsSync(marker), false);
	} finally { await session.close(); }
});

it("Ultracode discards late completion while child shutdown is underway", async () => {
 for (const stop of ["workflow", "delegate"] as const) {
 const box = createSandbox({ script: { lead: [
  { tool: "agent", args: { agent: "general", task: "wait for shutdown", name: "worker", background: true } },
  ...(stop === "delegate" ? [{ tool: "stop_agent", args: { name: "worker" } }, { text: "worker stopped" }] : [{ text: "waiting" }]),
 ], worker: [{ tool: "bash", args: { command: "sleep 30" } }, { text: "late result" }] } });
 const reached = join(box.project, "late-settlement.txt");
 const fixture = join(box.agentDir, "late-settlement.mjs");
 writeFileSync(fixture, `
 import fs from 'node:fs'; import {ChildProcess} from 'node:child_process';
 const originalSpawn=ChildProcess.prototype.spawn;
 ChildProcess.prototype.spawn=function(options){
  const result=originalSpawn.call(this,options);
  if(options.envPairs?.includes('SEPIA_AGENT_NAME=worker')){
   const end=this.stdin.end.bind(this.stdin);
   this.stdin.end=(...args)=>{
    // Deliver the final wire record exactly after stop marked this owned child stopping.
    fs.writeFileSync(${JSON.stringify(reached)},'delivered');
    this.stdout.emit('data',Buffer.from(JSON.stringify({type:'agent_settled',aborted:false})+'\\n'));
    return end(...args);
   };
  }
  return result;
 };
 export default function(){}
 `);
 const settingsFile = join(box.agentDir, "settings.json"), settings = JSON.parse(readFileSync(settingsFile, "utf8"));
 settings.extensions.push(fixture); writeFileSync(settingsFile, JSON.stringify(settings));
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
 try {
  await session.prompt("ultracode: delegate work");
  if (stop === "workflow") {
   await session.until(() => /attente des agents/.test(widget(session)), "the background child to belong to the workflow");
   await session.prompt("/ultracode stop");
  } else {
   // A new user prompt releases the workflow; stop within the original model turn.
   assert.match(session.transcript.toolResults.find(result => result.toolName === "stop_agent")!.text, /Agent "worker" stopped/);
  }
  assert.equal(readFileSync(reached, "utf8"), "delivered");
  assert.equal(session.customRecords.some(message => message.customType === "sepia-agent-result"), false);
  await session.prompt("/ultracode context");
  const id = session.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  await session.prompt(`/ultracode context ${id}`);
  const record = JSON.parse(session.transcript.notifications.at(-1)!);
  assert.equal(record.checkpoint, undefined, `${stop}: shutdown must not create a settled checkpoint`);
 } finally { await session.close(); }
 }
});


it("Ultracode wall timer aborts an in-flight tool without another admission", { timeout: 100_000 }, async () => {
 const box = createSandbox({ script: { lead: [
  { tool: "bash", args: { command: "sleep 90; printf late > deadline.txt" } }, { text: "done" },
 ] } });
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"], { settleMs: 75_000 });
 try {
  await session.prompt("/ultracode budget tools=10 agents=0 minutes=1");
  await session.prompt("ultracode: wait for the fixture");
  assert.match(widget(session), /budget atteint/);
  assert.match(widget(session), /durée atteint/);
  assert.equal(existsSync(join(box.project, "deadline.txt")), false);
 } finally { await session.close(); }
});


it("Ultracode explicit continuation confirms the checkpoint and spends remaining budget without replay", async () => {
 const box = createSandbox({ script: { lead: [
  { tool: "todo", args: { todos: [{ content: "write once", status: "completed" }, { content: "finish remaining work", status: "pending" }] } },
  { tool: "bash", args: { command: "printf once >> once.txt" } }, { error: "interrupted fixture" },
  { tool: "write", args: { path: "after.txt", content: "continued" } }, { echo: "continuation:" },
 ] } });
 let confirm = false;
 const session = new Session(box, request => request.options?.find(option => confirm ? option.startsWith("J’ai vérifié") || option.startsWith("Suite (") : option === "Annuler"), ["--permission-mode", "bypass"], { saved: true });
 try {
  await session.prompt("/ultracode budget tools=3 agents=0 minutes=1");
  await session.prompt("ultracode: do this workflow"); assert.match(widget(session), /échec/); assert.match(widget(session), /2\/3/);
  await session.prompt("/ultracode resume"); assert.equal(existsSync(join(box.project, "after.txt")), false); assert.equal(session.transcript.toolResults.length, 2); assert.equal(session.customRecords.some(record => record.customType === "sepia-ultracode-continuation-v1"), false);
  confirm = true; await session.prompt("/ultracode resume"); await session.until(() => /Ultracode[^\n]*· terminé(?:\n|$)/.test(widget(session)) && /Tentative 2/.test(widget(session)), "the explicit continuation to complete");
  assert.equal(readFileSync(join(box.project, "once.txt"), "utf8"), "once"); assert.equal(readFileSync(join(box.project, "after.txt"), "utf8"), "continued"); assert.match(widget(session), /3\/3/);
  const checkpoint = session.transcript.assistantTexts.find(text => text.startsWith("continuation:"));
  assert.equal(session.customRecords.some(record => record.customType === "sepia-ultracode-checkpoint"), false); assert.ok(checkpoint); assert.match(checkpoint, /write once/); assert.match(checkpoint, /not a replay/); assert.match(checkpoint, /reconcile/);
  await session.prompt("/ultracode resume"); assert.equal(session.transcript.toolResults.length, 3);
 } finally { await session.close(); }
 const restored = new Session(box, () => undefined, ["--continue"], { saved: true });
 try { await restored.until(() => /Tentative 2/.test(widget(restored)), "saved continuation lineage"); assert.equal(restored.transcript.toolResults.length, 0); assert.match(widget(restored), /3\/3/); }
 finally { await restored.close(); }
});
it("Ultracode restart is inert until explicit continuation and rejects a stale confirmation", async () => {
 const box = createSandbox({ script: { lead: [{ tool: "write", args: { path: "before.txt", content: "once" } }, { error: "interrupted" }] } });
 const first = new Session(box, () => undefined, ["--permission-mode", "bypass"], { saved: true });
 try { await first.prompt("ultracode: start work"); } finally { await first.close(); }
 writeFileSync(box.env.SEPIA_FAKE_SCRIPT!, JSON.stringify({ lead: [{ tool: "write", args: { path: "next.txt", content: "remaining" } }, { text: "finished" }] }));
 let stale = true; let second: Session;
 second = new Session(box, async request => {
  if (request.options?.some(option => option.startsWith("J’ai vérifié"))) { if (stale) await second.prompt("/ultracode stop"); return request.options.find(option => option.startsWith("J’ai vérifié")); }
  return request.options?.find(option => option.startsWith("Suite ("));
 }, ["--continue", "--permission-mode", "bypass"], { saved: true });
 try {
  await second.until(() => /échec/.test(widget(second)), "saved failed observation"); assert.equal(existsSync(join(box.project, "next.txt")), false); assert.equal(second.transcript.toolResults.length, 0);
  await second.prompt("/ultracode resume"); assert.equal(existsSync(join(box.project, "next.txt")), false); assert.ok(second.transcript.notifications.some(text => text.includes("Rien n’a été repris")));
  stale = false; await second.prompt("/ultracode resume"); await second.until(() => /Tentative 2/.test(widget(second)) && /Ultracode[^\n]*· terminé(?:\n|$)/.test(widget(second)), "resumed work after restart");
  assert.equal(readFileSync(join(box.project, "before.txt"), "utf8"), "once"); assert.equal(readFileSync(join(box.project, "next.txt"), "utf8"), "remaining"); assert.match(widget(second), /2\/256/);
 } finally { await second.close(); }
});

it("Ultracode team budget covers grandchild codemode writes before execution", async () => {
 const box = createSandbox({ script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "parent", task: "delegate" } }, { text: "done" }],
  parent: [{ tool: "agent", args: { agent: "general", name: "nested", task: "write" } }, { text: "done" }],
  nested: [{ tool: "codemode", args: { code: 'await tools.write({path:"first.txt",content:"first"}); await tools.write({path:"second.txt",content:"second"});' } }, { text: "done" }],
 } });
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
 try {
  await session.prompt("/ultracode budget tools=4 agents=2 minutes=1");
  await session.prompt("ultracode: delegate this nested task");
  assert.equal(existsSync(join(box.project, "first.txt")), true);
  assert.equal(existsSync(join(box.project, "second.txt")), false);
  assert.match(widget(session), /4\/4/); assert.match(widget(session), /2\/2/); assert.match(widget(session), /budget atteint/);
  assert.equal(session.transcript.dialogs.some(d => d.title.includes("sepia-ultracode-team")), false);
 } finally { await session.close(); }
});

it("Ultracode team registry survives restart with nested task observations and inert delegates", async () => {
 const box = createSandbox({ script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "parent", task: "inspect modules" } }, { text: "done" }],
  parent: [{ tool: "agent", args: { agent: "general", name: "nested", task: "verify module" } }, { tool: "write", args: { path: "parent.txt", content: "parent continued" } }, { text: "parent done" }],
  nested: [{ tool: "todo", args: { todos: [{ content: "Inspect nested module", status: "completed" }] } }, { tool: "bash", args: { command: "printf once >> nested.txt" } }, { text: "nested done" }],
 } });
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"], { saved: true });
 try {
  await session.prompt("ultracode: complete the nested workflow");
  assert.equal(readFileSync(join(box.project, "parent.txt"), "utf8"), "parent continued");
  assert.equal(readFileSync(join(box.project, "nested.txt"), "utf8"), "once");
  await session.prompt("/ultracode status");
  const status = session.transcript.notifications.at(-1)!;
  assert.match(status, /nested ← parent/); assert.match(status, /Inspect nested module/); assert.match(status, /5\/256/);
 } finally { await session.close(); }
 const restored = new Session(box, () => undefined, ["--continue"], { saved: true });
 try {
  await restored.prompt("/ultracode status");
  assert.match(restored.transcript.notifications.at(-1)!, /nested ← parent/);
  assert.match(restored.transcript.notifications.at(-1)!, /Inspect nested module/);
  assert.equal(restored.transcript.toolResults.length, 0);
  assert.equal(readFileSync(join(box.project, "nested.txt"), "utf8"), "once");
 } finally { await restored.close(); }
});

it("Ultracode never spawns after a stop races the final team admission", async () => {
 const box = createSandbox({ script: { lead: [{ tool: "agent", args: { agent: "general", task: "fixture", name: "worker" } }, { text: "done" }], worker: [{ text: "child" }] } });
 const marker = join(box.project, "spawned.txt"), reached = join(box.project, "fault.txt");
 const fault = join(box.agentDir, "team-admission-fault.mjs");
 writeFileSync(fault, `
 import fs from 'node:fs'; import {ChildProcess} from 'node:child_process';
 const spawn=ChildProcess.prototype.spawn;
 ChildProcess.prototype.spawn=function(options) {if(options.envPairs?.includes('SEPIA_AGENT_NAME=worker'))fs.writeFileSync(${JSON.stringify(marker)},'spawned');return spawn.call(this,options);};
 export default function(pi) { pi.on('before_agent_start',(_event,ctx)=>{
 const run=globalThis[Symbol.for('sepia.ultracode.runs.v1')]?.get(ctx.sessionManager);if(!run)return;
 const reserve=run.reserveAgent.bind(run);run.reserveAgent=(...args)=>{const ticket=reserve(...args);if(!ticket)return;let checks=0;
 return {...ticket,allowed:()=>{const allowed=ticket.allowed();if(++checks===5){fs.writeFileSync(${JSON.stringify(reached)},'reached');queueMicrotask(()=>run.stop());}return allowed;}};};
 });}
 `);
 const settingsFile = join(box.agentDir, "settings.json"), settings = JSON.parse(readFileSync(settingsFile, "utf8"));
 settings.extensions.push(fault); writeFileSync(settingsFile, JSON.stringify(settings));
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
 try {
  await session.prompt("ultracode: delegate the fixture");
  assert.equal(existsSync(reached), true); assert.equal(existsSync(marker), false);
 } finally { await session.close(); }
});

it("Ultracode foreground parent closes a background descendant and leaves no waiting registry", async () => {
 const box = createSandbox({ script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "parent", task: "delegate background" } }, { text: "lead done" }],
  parent: [{ tool: "agent", args: { agent: "general", name: "nested", task: "wait", background: true } }, { text: "parent done" }],
  nested: [{ tool: "bash", args: { command: "sleep 3; printf late > late.txt" } }, { text: "nested done" }],
 } });
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
 try {
  await session.prompt("ultracode: finish the parent and close its helpers");
  await session.until(() => /Ultracode[^\n]*· terminé(?:\n|$)/.test(widget(session)), "the foreground subtree to be reconciled");
  await session.prompt("/ultracode status");
  assert.match(session.transcript.notifications.at(-1)!, /nested ← parent · arrêté/);
  await new Promise(resolve => setTimeout(resolve, 3300)); assert.equal(existsSync(join(box.project, "late.txt")), false);
 } finally { await session.close(); }
});

it("Scheduler codemode shares dependencies with real delegates and persists completion", async () => {
 const box = createSandbox({ script: {
  lead: [
   { tool: "team_tasks", args: { action: "create", title: "delegate inspection" } },
   { tool: "team_tasks", args: { action: "create", title: "dependent verification", dependsOn: ["t1"] } },
   { tool: "agent", args: { agent: "general", name: "worker", task: "Claim t1 and complete it" } },
   { tool: "codemode", args: { code: 'const b = await tools.team_tasks({action:"claim",id:"t2"}); await tools.team_tasks({action:"complete",id:"t2",claim:b.tasks[0].claim,result:"verified after delegate"});' } }, { text: "done" },
  ],
  worker: [{ tool: "codemode", args: { code: 'const b = await tools.team_tasks({action:"claim",id:"t1"}); await tools.write({path:"claimed.txt",content:"once"}); await tools.team_tasks({action:"complete",id:"t1",claim:b.tasks[0].claim,result:"inspection verified"});' } }, { text: "done" }],
 } });
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"], { saved: true });
 try {
  await session.prompt("ultracode: run the shared task pipeline");
  assert.equal(readFileSync(join(box.project, "claimed.txt"), "utf8"), "once");
  assert.match(widget(session), /Tâches partagées 2\/2/); assert.match(widget(session), /terminé/);
  assert.equal(session.transcript.dialogs.some(d => d.title.includes("sepia-ultracode-team")), false);
 } finally { await session.close(); }
 const restored = new Session(box, () => undefined, ["--continue"], { saved: true });
 try { await restored.prompt("/ultracode tasks"); assert.match(restored.transcript.notifications.at(-1)!, /Tâches partagées 2\/2/); assert.equal(restored.transcript.toolResults.length, 0); }
 finally { await restored.close(); }
});
it("Scheduler real session restart and operator reconciliation do not replay uncertain work", async () => {
 const box = createSandbox({ script: { lead: [ { tool: "team_tasks", args: { action: "create", title: "uncertain inspection" } }, { tool: "team_tasks", args: { action: "claim", id: "t1" } }, { text: "unfinished" } ] } });
 const first = new Session(box, () => undefined, [], { saved: true });
 try { await first.prompt("ultracode: claim work then stop"); assert.match(widget(first), /interrompu/); }
 finally { await first.close(); }
 let confirm = false;
 const resumed = new Session(box, dialog => confirm ? dialog.options?.find(s => s.startsWith("J’ai vérifié") || s.startsWith("Suite (")) : undefined, ["--continue"], { saved: true });
 try {
  await resumed.prompt("/ultracode tasks retry t1"); assert.match(widget(resumed), /interrompue/);
  confirm = true; await resumed.prompt("/ultracode tasks retry t1"); assert.match(widget(resumed), /en attente/);
  assert.equal(resumed.transcript.toolResults.length, 0); assert.match(resumed.transcript.notifications.at(-1)!, /Décision enregistrée/);
 } finally { await resumed.close(); }
});

it("Recovery cold session shares bounded context and starts only the explicitly confirmed fresh delegate", async () => {
 const box = createSandbox({ script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "worker", task: "Write once then verify remaining work", cwd: "alias" } }, { error: "parent interrupted" }],
  worker: [{ tool: "bash", args: { command: "printf once >> once.txt" } }, { error: "worker interrupted" }],
 } });
 const originalDir = join(box.project, "original"), otherDir = join(box.project, "other"), alias = join(box.project, "alias");
 mkdirSync(originalDir); mkdirSync(otherDir); symlinkSync(originalDir, alias);
 const first = new Session(box, () => undefined, ["--permission-mode", "bypass"], { saved: true }); let original = "";
 try {
  await first.prompt("ultracode: delegate and retain partial progress");
  await first.prompt("/ultracode context"); original = first.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  await first.prompt(`/ultracode context ${original}`);
  const saved = JSON.parse(first.transcript.notifications.at(-1)!); assert.equal(saved.recipe.task, "Write once then verify remaining work"); assert.equal(saved.checkpoint.outcome, "failed"); assert.equal(saved.recipe.cwd, originalDir);
 } finally { await first.close(); }
 unlinkSync(alias); symlinkSync(otherDir, alias);
 writeFileSync(box.env.SEPIA_FAKE_SCRIPT!, JSON.stringify({ lead: [{ tool: "write", args: { path: "unwanted-lead.txt", content: "must not run" } }],
  "*": [{ tool: "read", args: { path: "once.txt" } }, { tool: "write", args: { path: "remaining.txt", content: "verified remaining work" } }, { echo: "recovered-context:" }] }));
 let confirm = false;
 const second = new Session(box, dialog => dialog.options?.find(s => s.startsWith("Suite (") || (confirm ? s.startsWith("J’ai vérifié") : s === "Annuler")), ["--continue", "--permission-mode", "bypass"], { saved: true });
 try {
  await second.prompt(`/ultracode context ${original}`); assert.equal(second.transcript.toolResults.length, 0); assert.equal(existsSync(join(originalDir, "remaining.txt")), false);
  await second.prompt(`/ultracode recover ${original}`); assert.equal(existsSync(join(originalDir, "remaining.txt")), false);
  confirm = true; await second.prompt(`/ultracode recover ${original}`);
  await second.until(() => /Tentative 2/.test(widget(second)) && /Ultracode[^\n]*· terminé(?:\n|$)/.test(widget(second)), "the explicitly recovered delegate to settle");
  assert.equal(readFileSync(join(originalDir, "once.txt"), "utf8"), "once"); assert.equal(readFileSync(join(originalDir, "remaining.txt"), "utf8"), "verified remaining work");
  assert.equal(existsSync(join(box.project, "unwanted-lead.txt")), false); assert.match(widget(second), /2\/16/);
  await second.prompt("/ultracode context"); const ids = second.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/g)!;assert.equal(ids.length,2);
  const fresh = ids.find(id => id !== original)!; await second.prompt(`/ultracode context ${fresh}`);
  const saved = JSON.parse(second.transcript.notifications.at(-1)!); assert.equal(saved.resumedFrom, original); assert.equal(saved.recipe.task, "Write once then verify remaining work");
  assert.equal(saved.checkpoint.outcome, "completed"); assert.match(saved.checkpoint.text, /not a replay/); assert.match(saved.checkpoint.text, /Write once then verify/);
 } finally { await second.close(); }
});
it("Recovery codemode reads persisted nested results through the admitted shared context tool", async () => {
 const box = createSandbox({ script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "parent", task: "delegate inspection" } },
   { tool: "codemode", args: { code: 'const page=await tools.team_context({}); const nested=page.members.find(m=>m.name==="nested"); const detail=await tools.team_context({agentId:nested.id}); await tools.write({path:"context.txt",content:detail.members[0].checkpoint.text});' } }, { text: "done" }],
  parent: [{ tool: "agent", args: { agent: "explore", name: "nested", task: "report known facts" } }, { text: "parent done" }],
  nested: [{ text: "verified nested evidence" }],
 } });
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
 try { await session.prompt("ultracode: share nested results"); assert.equal(readFileSync(join(box.project,"context.txt"),"utf8"),"verified nested evidence"); assert.match(widget(session), /6\/256/); }
 finally { await session.close(); }
});

it("Recovery failed foreground delegate cannot settle its root as completed", async () => {
 const box = createSandbox({ script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "worker", task: "inspect remaining work" } }, { error: "lead interrupted" }],
  worker: [{ error: "first interruption" }], "*": [{ tool: "agent", args: {agent:"general", name:"helper", task:"inspect child"} }, { error: "new delegate failed" }], helper: [{text:"nested inspection done"}],
 } });
 const session = new Session(box, dialog => dialog.options?.find(s => s.startsWith("Suite (") || s.startsWith("J’ai vérifié")), ["--permission-mode", "bypass"], { saved: true });
 try {
  await session.prompt("ultracode: fail then recover explicitly"); await session.prompt("/ultracode context");
  const id = session.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  await session.prompt(`/ultracode recover ${id}`);
  await session.until(() => /Tentative 2/.test(widget(session)) && /Ultracode[^\n]*· échec/.test(widget(session)), "failed recovery to retain its failure");
  assert.doesNotMatch(widget(session), /Ultracode[^\n]*· terminé/);
 } finally { await session.close(); }
});


it("Recovery orders a settled checkpoint before the next wire turn and freezes its notification", async () => {
 const box = createSandbox({ script: { lead: [
  { tool: "agent", args: { agent: "general", name: "worker", task: "report then remain active", background: true } },
  { tool: "bash", args: { command: "sleep 1" } }, { text: "lead waiting" }, { text: "follow-up waiting" },
 ], worker: [{ text: "turn one evidence" }] } });
 const fixture = join(box.agentDir, "ordered-turns.mjs");
 writeFileSync(fixture, `
 import {ChildProcess} from 'node:child_process';
 const spawn=ChildProcess.prototype.spawn;
 ChildProcess.prototype.spawn=function(options){
  const result=spawn.call(this,options);
  if(options.envPairs?.includes('SEPIA_AGENT_NAME=worker')){
   const emit=this.stdout.emit.bind(this.stdout);let buffer='',message,done=false;
   this.stdout.emit=(event,...args)=>{
    if(event!=='data'||done)return emit(event,...args);
    buffer+=args[0].toString();let at;
    while((at=buffer.indexOf('\\n'))>=0){
     const line=buffer.slice(0,at);buffer=buffer.slice(at+1);let record;try{record=JSON.parse(line)}catch{}
     if(record?.type==='message_end'&&record.message?.role==='assistant')message=record;
     if(record?.type==='agent_settled'&&message){
      done=true;const next=structuredClone(message);next.message.content=[{type:'text',text:'turn two in progress'}];
      // All three records are read synchronously before publication promises run.
      emit('data',Buffer.from(line+'\\n'+JSON.stringify({type:'agent_start'})+'\\n'+JSON.stringify(next)+'\\n'+buffer));buffer='';return true;
     }
     emit('data',Buffer.from(line+'\\n'));
    }
    return true;
   };
  }
  return result;
 };
 export default function(){}
 `);
 const settingsFile=join(box.agentDir,"settings.json"),settings=JSON.parse(readFileSync(settingsFile,"utf8"));settings.extensions.push(fixture);writeFileSync(settingsFile,JSON.stringify(settings));
 const session=new Session(box,()=>undefined,["--permission-mode","bypass"]);
 try {
  await session.prompt("ultracode: preserve ordered observations");
  await session.until(()=>session.customRecords.some(m=>m.customType==='sepia-agent-result'),"the first turn notification");
  const notice=session.customRecords.find(m=>m.customType==='sepia-agent-result')!;
  assert.match(JSON.stringify(notice.content),/turn one evidence/);assert.doesNotMatch(JSON.stringify(notice.content),/turn two in progress/);
  await session.prompt("/ultracode context");const id=session.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  await session.prompt(`/ultracode context ${id}`);const record=JSON.parse(session.transcript.notifications.at(-1)!);
  assert.equal(record.checkpoint.turn,1);assert.equal(record.checkpoint.text,"turn one evidence");assert.equal(record.status,"running");
  assert.match(widget(session),/attente des agents/);await session.prompt("/ultracode stop");
 } finally { await session.close(); }
});

it("Recovery keeps next-turn mailbox running while its output is pending", async () => {
 const box = createSandbox({ script: { lead: [
  { tool: "agent", args: { agent: "general", name: "worker", task: "report then remain active", background: true } },
  { tool: "bash", args: { command: "sleep 1" } }, { tool: "list_agents", args: {} }, { text: "lead waiting" }, { text: "follow-up waiting" },
 ], worker: [{ text: "turn one evidence" }] } });
 const fixture = join(box.agentDir, "ordered-turns.mjs");
 writeFileSync(fixture, `
 import {ChildProcess} from 'node:child_process';
 const spawn=ChildProcess.prototype.spawn;
 ChildProcess.prototype.spawn=function(options){
  const result=spawn.call(this,options);
  if(options.envPairs?.includes('SEPIA_AGENT_NAME=worker')){
   const emit=this.stdout.emit.bind(this.stdout);let buffer='',message,done=false;
   this.stdout.emit=(event,...args)=>{
    if(event!=='data'||done)return emit(event,...args);
    buffer+=args[0].toString();let at;
    while((at=buffer.indexOf('\\n'))>=0){
     const line=buffer.slice(0,at);buffer=buffer.slice(at+1);let record;try{record=JSON.parse(line)}catch{}
     if(record?.type==='message_end'&&record.message?.role==='assistant')message=record;
     if(record?.type==='agent_settled'&&message){
      done=true;const next=structuredClone(message);next.message.content=[{type:'text',text:'turn two in progress'}];
      // All three records are read synchronously before publication promises run.
      emit('data',Buffer.from(line+'\\n'+JSON.stringify({type:'agent_start'})+'\\n'+buffer));buffer='';return true;
     }
     emit('data',Buffer.from(line+'\\n'));
    }
    return true;
   };
  }
  return result;
 };
 export default function(){}
 `);
 const settingsFile=join(box.agentDir,"settings.json"),settings=JSON.parse(readFileSync(settingsFile,"utf8"));settings.extensions.push(fixture);writeFileSync(settingsFile,JSON.stringify(settings));
 const session=new Session(box,()=>undefined,["--permission-mode","bypass"]);
 try {
  await session.prompt("ultracode: preserve ordered observations");
  await session.until(()=>session.customRecords.some(m=>m.customType==='sepia-agent-result'),"the first turn notification");
  const notice=session.customRecords.find(m=>m.customType==='sepia-agent-result')!;
  assert.match(JSON.stringify(notice.content),/turn one evidence/);assert.doesNotMatch(JSON.stringify(notice.content),/turn two in progress/);
  await session.prompt("/ultracode context");const id=session.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  await session.prompt(`/ultracode context ${id}`);const record=JSON.parse(session.transcript.notifications.at(-1)!);
  assert.equal(record.checkpoint.turn,1);assert.equal(record.checkpoint.text,"turn one evidence");assert.equal(record.status,"running");
  assert.match(widget(session),/attente des agents/);assert.match(session.transcript.toolResults.find(r=>r.toolName==="list_agents")!.text,/worker \[general, running\]/);await session.prompt("/ultracode stop");
 } finally { await session.close(); }
});


it("Durable messaging records a real child-to-lead receipt and reads it through codemode", async () => {
 const box=createSandbox({script:{
  lead:[{tool:"agent",args:{agent:"general",name:"messenger",task:"send your finding"}},
   {tool:"codemode",args:{code:'return await tools.team_messages({});'}},{text:"done"}],
  messenger:[{tool:"send_message",args:{to:"lead",message:"durable finding from the child"}},{text:"sent"}],
 }});
 const session=new Session(box,()=>undefined,["--permission-mode","plan"],{saved:true});
 try {
  await session.prompt("ultracode: share a durable finding");
  assert.ok(session.customRecords.some(m=>m.customType==="sepia-durable-team-message-v1"&&JSON.stringify(m).includes("durable finding from the child")));
  const result=session.transcript.toolResults.find(r=>r.toolName==="codemode")!;assert.equal(result.isError,false);assert.match(result.text,/received/);
  await session.prompt("/ultracode messages");const id=session.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  await session.prompt(`/ultracode messages show ${id}`);const message=JSON.parse(session.transcript.notifications.at(-1)!);assert.equal(message.state,"received");assert.equal(message.to,"lead");assert.equal(message.fromName,"messenger");
 } finally {await session.close();}
 const restored=new Session(box,()=>undefined,["--continue"],{saved:true});
 try {await restored.prompt("/ultracode messages");assert.match(restored.transcript.notifications.at(-1)!,/reçu/);assert.equal(restored.transcript.toolResults.length,0);assert.equal(restored.customRecords.length,0);}
 finally {await restored.close();}
});

it("Durable messaging keeps a lost child receipt unknown across cold restart without replay", async () => {
 const box=createSandbox({script:{
  lead:[{tool:"agent",args:{agent:"general",name:"receiver",task:"wait for the finding",background:true}},
   {tool:"send_message",args:{to:"receiver",message:"durable received despite the lost acknowledgement"}},
   {tool:"bash",args:{command:"sleep 3"}},{error:"stop the coordinator after receipt loss"}],
  receiver:[{tool:"bash",args:{command:"sleep 1"}},{echo:"receiver evidence: "}],
 }});
 const fault=join(box.agentDir,"lost-receipt.mjs"), marker=join(box.project,"lost-receipt.txt");
 writeFileSync(fault,`import fs from 'node:fs';export default function(pi){pi.on('session_start',(_e,ctx)=>{if(process.env.SEPIA_AGENT_NAME!=='receiver')return;const input=ctx.ui.input.bind(ctx.ui);ctx.ui.input=async(title,placeholder,options)=>{let r;try{r=JSON.parse(placeholder);}catch{}if(title==='sepia-ultracode-team-v1'&&r?.op==='ack'){fs.writeFileSync(${JSON.stringify(marker)},'receipt lost');return JSON.stringify({ok:false});}return input(title,placeholder,options);};});}`);
 const settingsFile=join(box.agentDir,"settings.json"), settings=JSON.parse(readFileSync(settingsFile,"utf8"));settings.extensions.push(fault);writeFileSync(settingsFile,JSON.stringify(settings));
 const first=new Session(box,()=>undefined,["--permission-mode","bypass"],{saved:true});let id="";
 try {
  await first.prompt("ultracode: deliver and preserve an uncertain acknowledgement");
  await first.until(()=>existsSync(marker),"the recipient acknowledgement to be lost");
  await first.prompt("/ultracode stop");await first.prompt("/ultracode messages");id=first.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  await first.prompt(`/ultracode messages show ${id}`);assert.equal(JSON.parse(first.transcript.notifications.at(-1)!).state,"unknown");
 }finally{await first.close();}
 writeFileSync(box.env.SEPIA_FAKE_SCRIPT!,JSON.stringify({lead:[{tool:"write",args:{path:"replayed.txt",content:"must not run"}}]}));
 const second=new Session(box,d=>d.options?.find(s=>s.startsWith("J’ai vérifié")||s.startsWith("Suite (")),["--continue"],{saved:true});
 try{
  await second.prompt(`/ultracode messages show ${id}`);const record=JSON.parse(second.transcript.notifications.at(-1)!);assert.equal(record.state,"unknown");assert.equal(record.body,"durable received despite the lost acknowledgement");
  await second.prompt(`/ultracode messages cancel ${id}`);assert.match(second.transcript.notifications.at(-1)!,/Seuls les messages/);
  assert.equal(second.transcript.toolResults.length,0);assert.equal(existsSync(join(box.project,"replayed.txt")),false);
 }finally{await second.close();}
});


it("Durable messaging explicitly resends a pending delivery with a new ID and current permissions",async()=>{
 const box=createSandbox({script:{
  lead:[{tool:"agent",args:{agent:"general",name:"receiver",task:"wait for the finding",background:true}},{tool:"send_message",args:{to:"receiver",message:"explicit replacement message"}},{text:"waiting"}],
  receiver:[{tool:"bash",args:{command:"sleep 1"}},{echo:"receiver: "}],
 }});
 const fault=dropDurableWake(box.agentDir);const session=new Session(box,d=>d.options?.find(s=>s.startsWith("Suite (")||s.startsWith("J’ai vérifié")),["--permission-mode","bypass","-e",fault],{saved:true});
 try{
  await session.prompt("ultracode: retain a pending message for explicit resend");await session.waitForRuns(1);
  await session.prompt("/ultracode messages");const id=session.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  unlinkSync(join(box.agentDir,"durable-wake-blocked"));await session.prompt(`/ultracode messages resend ${id} receiver`);
  await session.until(()=>/Messages : 1\/2/.test(widget(session)),"the replacement receipt");
  await session.prompt(`/ultracode messages show ${id}`);assert.equal(JSON.parse(session.transcript.notifications.at(-1)!).state,"canceled");
  await session.prompt("/ultracode messages");const ids=session.transcript.notifications.at(-1)!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/g)!;assert.equal(ids.length,2);const fresh=ids.find(x=>x!==id)!;
  await session.prompt(`/ultracode messages show ${fresh}`);const current=JSON.parse(session.transcript.notifications.at(-1)!);assert.equal(current.state,"received");assert.equal(current.retryOf,id);assert.equal(current.from,"lead");
 }finally{await session.close();}
});


it("Navigation CLI restores ordinary tools after detachment and retains genuine failures", { timeout: 120_000 }, async () => {
 for (const mode of ["detach", "journal", "shutdown"]) {
  const box = createSandbox({ files: { "navigation.txt": "CURRENT-BRANCH-DATA" }, script: {
   lead: [{ tool: "agent", args: { agent: "general", name: "nav-worker", task: "wait", background: true } }, { text: "waiting" }, { tool: "read", args: { path: "navigation.txt" } }, { text: "done" }],
   "nav-worker": [{ tool: "bash", args: { command: "sleep 30" } }, { text: "old worker completed" }],
  } });
  const probe = navigationFixture(box.agentDir);
  const session = new Session(box, () => undefined, ["--permission-mode", "bypass", "-e", probe.extension], { saved: true });
  try {
   await session.prompt("/nav-fixture mark");
   await session.prompt("ultracode: delegate the waiting task");
   await session.until(() => /attente des agents/.test(widget(session)), "the real child to belong to the workflow");
   await session.prompt(`/nav-fixture ${mode}`);
   const report = JSON.parse(readFileSync(probe.report, "utf8"));
   assert.equal(report.mode, mode); assert.equal(report.observed, true); assert.equal(report.reaped, true);
   assert.equal(report.faulted, mode !== "detach");
   assert.equal(report.selectedTarget, true); assert.equal(report.selectedRunRecords, 0); assert.equal(report.afterActive, false);
   assert.equal(session.customRecords.some(message => message.customType === "sepia-agent-result"), false);
   const at = session.transcript.toolResults.length;
   await session.prompt("Read navigation.txt from the current branch");
   const read = session.transcript.toolResults.slice(at).find(result => result.toolName === "read");
   assert.ok(read, mode); assert.equal(read.isError, mode !== "detach", mode);
   if (mode === "detach") assert.match(read.text, /CURRENT-BRANCH-DATA/);
   else { assert.doesNotMatch(read.text, /CURRENT-BRANCH-DATA/); assert.match(read.text, /Aucun nouvel outil ni agent admis/); }
  } finally { await session.close(); }
 }
});


it("Navigation CLI concurrent input cannot strand the selected branch", { timeout: 90_000 }, async () => {
 const box = createSandbox({ files: { "navigation.txt": "CURRENT-BRANCH-DATA" }, script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "nav-worker", task: "wait", background: true } }, { text: "waiting" }, { tool: "read", args: { path: "navigation.txt" } }, { text: "done" }],
  "nav-worker": [{ tool: "bash", args: { command: "sleep 30" } }, { text: "old worker completed" }],
 } });
 const probe = navigationFixture(box.agentDir), session = new Session(box, () => undefined, ["--permission-mode", "bypass", "-e", probe.extension], { saved: true });
 let navigating: Promise<unknown> | undefined;
 try {
  await session.prompt("/nav-fixture mark"); await session.prompt("ultracode: delegate the waiting task");
  navigating = session.prompt("/nav-fixture drain"); void navigating.catch(() => {});
  await session.until(() => existsSync(probe.waiting), "the owned stop to be draining");
  try { await session.prompt("ordinary request during branch restoration"); }
  finally { writeFileSync(probe.release, "release"); }
  await navigating;
  const report = JSON.parse(readFileSync(probe.report, "utf8"));
  assert.equal(report.reaped, true); assert.equal(report.afterDetached, false, "a concurrent prompt must not strand restoration");
  const at = session.transcript.toolResults.length; await session.prompt("Read navigation.txt after restoration");
  const read = session.transcript.toolResults.slice(at).find(r => r.toolName === "read");
  assert.ok(read); assert.equal(read.isError, false); assert.match(read.text, /CURRENT-BRANCH-DATA/);
  assert.ok(session.transcript.notifications.some(text => /n.a pas été exécutée|was not run/.test(text)));
 } finally { writeFileSync(probe.release, "release"); await navigating?.catch(() => {}); await session.close(); }
});


it("Workspaces CLI records a confirmed directory and inspects it after cold resume without a turn", async () => {
 const box = createSandbox({ files: { "selected/canary.txt": "human edits" }, script: { lead: [
  { tool: "team_tasks", args: { action: "create", title: "Inspect selected source" } }, { text: "unfinished" },
 ] } });
 const first = new Session(box, ({ options }) => options?.find(s => s.startsWith("Suite (") || s.startsWith("Enregistrer le répertoire choisi")), [], { saved: true });
 try {
  await first.prompt("ultracode: prepare the source task"); await first.prompt("/ultracode stop");
  const turns = first.transcript.assistantTexts.length;
  await first.prompt("/ultracode workspace attach t1 selected");
  assert.ok(first.transcript.dialogs.some(d => d.title.includes("Attacher un répertoire à la tâche t1")));
  assert.ok(first.transcript.notifications.some(n => n.includes("Répertoire enregistré pour la tâche")));
  assert.equal(first.transcript.assistantTexts.length, turns);
 } finally { await first.close(); }
 const second = new Session(box, () => undefined, ["--continue"], { saved: true });
 try {
  await second.prompt("/ultracode workspace");
  assert.match(second.transcript.notifications.at(-1)!, /t1 · selected/);
  await second.prompt("/ultracode workspace inspect t1");
  assert.match(second.transcript.notifications.at(-1)!, /Les identités de la racine et du répertoire sont inchangées/);
  renameSync(join(box.project, "selected"), join(box.project, "original")); mkdirSync(join(box.project, "selected"));
  await second.prompt("/ultracode workspace inspect t1");
  assert.match(second.transcript.notifications.at(-1)!, /L’identité de la racine ou du répertoire a changé/);
  assert.equal(second.transcript.toolResults.length, 0); assert.equal(second.transcript.assistantTexts.length, 0);
  assert.equal(readFileSync(join(box.project, "original/canary.txt"), "utf8"), "human edits");
 } finally { await second.close(); }
});

it("Workspaces CLI refuses a directory replaced while the operator confirms", async () => {
 const box = createSandbox({ files: { "selected/canary.txt": "human edits" }, script: { lead: [
  { tool: "team_tasks", args: { action: "create", title: "Review selected source" } }, { text: "unfinished" },
 ] } });
 let replaced = false;
 const session = new Session(box, ({ options }) => {
  const choice = options?.find(s => s.startsWith("Suite (") || s.startsWith("Enregistrer le répertoire choisi"));
  if (choice?.startsWith("Enregistrer")) {
   renameSync(join(box.project, "selected"), join(box.project, "original")); mkdirSync(join(box.project, "selected")); replaced = true;
  }
  return choice;
 }, [], { saved: true });
 try {
  await session.prompt("ultracode: prepare the source task"); await session.prompt("/ultracode stop");
  const turns = session.transcript.assistantTexts.length;
  await session.prompt("/ultracode workspace attach t1 selected"); assert.ok(replaced);
  assert.match(session.transcript.notifications.at(-1)!, /L’attachement est refusé/);
  await session.prompt("/ultracode workspace"); assert.doesNotMatch(session.transcript.notifications.at(-1)!, /t1 · selected/);
  assert.equal(session.transcript.assistantTexts.length, turns);
  assert.equal(readFileSync(join(box.project, "original/canary.txt"), "utf8"), "human edits");
 } finally { await session.close(); }
});
