import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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
 const { writeFileSync, readFileSync } = await import("node:fs");
 const box = createSandbox({ script: { lead: [
  { tool: "agent", args: { agent: "general", task: "finish shortly", name: "worker", background: true } }, { text: "waiting" },
 ], worker: [{ tool: "bash", args: { command: "sleep 0.3" } }, { text: "late result" }] } });
 const fixture = join(box.agentDir, "slow-close.mjs");
 writeFileSync(fixture, `
 import {ChildProcess} from 'node:child_process';
 const originalSpawn=ChildProcess.prototype.spawn;
 ChildProcess.prototype.spawn=function(options){const result=originalSpawn.call(this,options);if(options.envPairs?.includes('SEPIA_AGENT_NAME=worker')){const end=this.stdin.end.bind(this.stdin);this.stdin.end=(...args)=>{setTimeout(()=>end(...args),2000);return this.stdin;};}return result;};
 export default function(){}
 `);
 const settingsFile = join(box.agentDir, "settings.json"), settings = JSON.parse(readFileSync(settingsFile, "utf8"));
 settings.extensions.push(fixture); writeFileSync(settingsFile, JSON.stringify(settings));
 const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
 try {
  await session.prompt("ultracode: delegate work");
  await session.prompt("/ultracode stop");
  assert.equal(session.transcript.customMessages.some(text => text.includes('Background agent "worker"')), false);
 } finally { await session.close(); }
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
