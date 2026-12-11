import { strict as assert } from "node:assert";
import { test } from "node:test";
import { UltracodeRun, DEFAULT_BUDGET, parseBudget, restoredRun, type RunSnapshot } from "../extensions/shared/ultracode-run.ts";
function fixture() {
	let time = 0, aborted = 0;
	const snapshots: RunSnapshot[] = [];
	const run = new UltracodeRun(s => { snapshots.push(s); }, () => { aborted++; }, () => time);
	return { run, snapshots, advance: (ms: number) => { time += ms; }, aborted: () => aborted };
}
test("Ultracode budgets admit exact limits including nested tools and retain uncertain effects", async () => {
	const f = fixture(); await f.run.begin({ ...DEFAULT_BUDGET, tools: 2 });
	assert.equal(f.run.admitTool("outer"), true);
	assert.equal(f.run.admitTool("outer/0"), true);
	assert.equal(f.run.admitTool("outer/1"), false);
	assert.equal(f.run.snapshot()?.status, "budget");
	assert.equal(f.run.snapshot()?.pendingTools, 2);
	assert.equal(f.aborted(), 1);
	f.run.result("outer/0", true); f.run.result("unknown", true);
	assert.equal(f.run.snapshot()?.failedTools, 1);
	assert.equal(f.run.snapshot()?.pendingTools, 1);
	assert.equal(f.run.admitTool("later"), false);
	await f.run.stop();
});
test("Ultracode direct admissions reserve before consent and expire across run replacement", async () => {
	const f = fixture(); await f.run.begin({ ...DEFAULT_BUDGET, agents: 1 });
	const first = f.run.reserveAgent(); assert.ok(first); assert.equal(first.allowed(), true);
	assert.equal(f.run.reserveAgent(), undefined); assert.equal(first.allowed(), false);
	assert.equal(f.run.snapshot()?.agents, 1);
	await f.run.begin(DEFAULT_BUDGET); assert.equal(first.allowed(), false); await f.run.stop();
});
test("Ultracode duration includes waiting and stops owned background agents", async () => {
	const f = fixture(); let stopped = 0;
	await f.run.begin({ ...DEFAULT_BUDGET, minutes: 1 });
	const admission = f.run.reserveAgent()!;
	const activity = admission.attach(async () => { stopped++; });
	f.run.settled(false); assert.equal(f.run.snapshot()?.status, "waiting");
	f.advance(60_000); assert.equal(f.run.admitTool("late"), false);
	await f.run.stop(); assert.equal(stopped, 1); assert.equal(f.run.snapshot()?.reason, "time");
	activity(false); assert.equal(f.run.snapshot()?.activeAgents, 1); // Unknown at cancellation remains visible.
});
test("Ultracode settlement closes idle helpers and explicit stop aborts active work", async () => {
	const f = fixture(); let stopped = 0;
	await f.run.begin(DEFAULT_BUDGET);
	const activity = f.run.reserveAgent()!.attach(async () => { stopped++; });
	activity(false); activity(false); activity(true); activity(false);
	assert.equal(f.run.snapshot()?.activeAgents, 0);
	f.run.settled(false); await f.run.stop();
	assert.equal(f.run.snapshot()?.status, "completed"); assert.equal(stopped, 1); assert.equal(f.aborted(), 0);
	await f.run.begin(DEFAULT_BUDGET); await f.run.stop(); assert.equal(f.aborted(), 1);
	await f.run.release(); assert.equal(f.run.admitTool("ordinary"), true);
});
test("Ultracode restores bounded observations as interrupted without replay or inherited gates", async () => {
	const f = fixture(); await f.run.begin(DEFAULT_BUDGET); f.run.admitTool("todo");
	f.run.result("todo", false, [{ content: "\x1b[31m" + "x".repeat(400), status: "completed" }]);
	const saved = f.run.snapshot()!; const restored = restoredRun(saved)!;
	assert.equal(restored.status, "interrupted"); assert.equal(restored.steps[0].content.length, 160);
	const g = fixture(); await g.run.restore(restored); assert.equal(g.aborted(), 0); assert.equal(g.run.admitTool("ordinary"), true);
	assert.equal(g.run.snapshot()?.steps[0].status, "completed");
	assert.equal(restoredRun({ ...saved, tools: 9000 }), undefined);
	assert.equal(restoredRun({ ...saved, steps: Array(25).fill(saved.steps[0]) }), undefined);
	assert.equal(restoredRun({ ...saved, budget: { tools: -1, agents: 0, minutes: 1 } }), undefined);
	await f.run.stop(); await g.run.stop();
});
test("Ultracode accepts only bounded explicit operator budgets", () => {
	assert.deepEqual(parseBudget("tools=1 agents=0 minutes=1"), { tools: 1, agents: 0, minutes: 1 });
	for (const text of ["tools=0 agents=0 minutes=1", "tools=4097 agents=0 minutes=1", "tools=1 agents=65 minutes=1", "tools=1 agents=0 minutes=241", "tools=1 agents=0 minutes=NaN", "tools=1 agents=0 minutes=1 extra"]) assert.equal(parseBudget(text), undefined);
});
test("Ultracode concurrent transitions publish only the final owner", async () => {
	const f = fixture();
	await Promise.all([f.run.begin({ ...DEFAULT_BUDGET, tools: 1 }), f.run.begin({ ...DEFAULT_BUDGET, tools: 2 })]);
	assert.equal(f.snapshots.filter(s => s.status === "running").length, 1);
	assert.equal(f.run.snapshot()?.budget.tools, 2);
	const starting = f.run.begin(DEFAULT_BUDGET); const stopping = f.run.stop();
	await Promise.all([starting, stopping]); assert.notEqual(f.run.snapshot()?.status, "running");
	await f.run.stop();
});
test("Ultracode stops children even when its observer and abort callback fail", async () => {
	let fail = false, stopped = 0;
	const run = new UltracodeRun(() => { if (fail) throw new Error("observer failed"); }, () => { throw new Error("abort failed"); });
	await run.begin(DEFAULT_BUDGET); run.reserveAgent()!.attach(async () => { stopped++; });
	fail = true;
	await run.stop(); assert.equal(stopped, 1); assert.equal(run.admitTool("late"), false);
});
test("Ultracode reports provider failure and refuses restart after unconfirmed shutdown", async () => {
	const f = fixture(); await f.run.begin(DEFAULT_BUDGET); f.run.settled(false, true); await f.run.stop();
	assert.equal(f.run.snapshot()?.status, "failed");
	await f.run.begin(DEFAULT_BUDGET); f.run.reserveAgent()!.attach(async () => { throw new Error("shutdown failed"); });
	await f.run.stop(); assert.equal(f.run.snapshot()?.status, "interrupted");
	await assert.rejects(() => f.run.begin(DEFAULT_BUDGET), /shutdown failed/);
});
test("Ultracode refuses reservation publication failures before approval", async () => {
	const run = new UltracodeRun(s => { if (s.agents > 0) throw new Error("synthetic recording failure"); }, () => {});
	await run.begin(DEFAULT_BUDGET);
	assert.equal(run.reserveAgent(), undefined);
	await run.stop(); assert.equal(run.snapshot()?.status, "interrupted");
});
test("Ultracode terminal observation failure never reopens admission", async () => {
 const f = fixture(); await f.run.begin(DEFAULT_BUDGET); f.run.settled(false); await f.run.stop();
 const broken = new UltracodeRun(() => { throw new Error("synthetic late observer failure"); }, () => {});
 await broken.restore(f.run.snapshot());
 assert.equal(broken.admitTool("late"), false);
 assert.equal(broken.reserveAgent(), undefined);
 await assert.rejects(() => broken.begin(DEFAULT_BUDGET), /tracking or shutdown failed/);
 await broken.release(); assert.equal(broken.admitTool("ordinary"), false);
});


test("Ultracode continuation retains completed work, spent budgets and uncertain observations without replay", async () => {
 const f = fixture(); await f.run.begin({ tools: 4, agents: 2, minutes: 1 }); f.run.anchorRequest("request-unit");
 f.run.admitTool("todo"); f.run.result("todo", false, [{ content: "already written", status: "completed" }, { content: "inspect uncertain write", status: "in_progress" }]);
 f.run.admitTool("uncertain"); let closed = 0; f.run.reserveAgent()!.attach(async () => { closed++; });
 f.advance(12_000); await f.run.stop(); const source = f.run.snapshot()!;
 f.advance(900_000); assert.equal(await f.run.resume(source, source.budget), true);
 const resumed = f.run.snapshot()!;
 assert.notEqual(resumed.id, source.id); assert.equal(resumed.continuation?.workflowId, source.id); assert.equal(resumed.continuation?.sourceId, source.id); assert.equal(resumed.continuation?.attempt, 2);
 assert.equal(resumed.tools, 2); assert.equal(resumed.agents, 1); assert.equal(resumed.elapsedMs, 12_000); assert.deepEqual(resumed.steps, source.steps);
 assert.equal(resumed.pendingTools, 0); assert.equal(resumed.activeAgents, 0); assert.equal(resumed.continuation?.unsettledTools, 1); assert.equal(resumed.continuation?.unfinishedAgents, 1); assert.equal(closed, 1);
 f.run.result("uncertain", true); assert.equal(f.run.snapshot()?.failedTools, 0);
 assert.equal(f.run.admitTool("next"), true); assert.equal(f.run.admitTool("last"), true); assert.equal(f.run.admitTool("overflow"), false);
 assert.equal(await f.run.resume(f.run.snapshot()!, source.budget), false);
 assert.equal(await f.run.resume(f.run.snapshot()!, { ...source.budget, tools: 5 }), true); assert.equal(f.run.snapshot()?.continuation?.attempt, 3); assert.equal(f.run.snapshot()?.continuation?.workflowId, source.id);
 await f.run.stop();
});
test("Ultracode continuation requires the exact inactive checkpoint and available limits", async () => {
 const f = fixture(); await f.run.begin(DEFAULT_BUDGET); f.run.anchorRequest("request-unit"); const active = f.run.snapshot()!;
 assert.equal(await f.run.resume(active, DEFAULT_BUDGET), false);
 f.run.admitTool("used"); f.run.result("used", false); f.advance(60_000); await f.run.stop(); const source = f.run.snapshot()!;
 assert.equal(await f.run.resume(source, DEFAULT_BUDGET, () => false), false);
 for (const budget of [{ ...DEFAULT_BUDGET, tools: 1 }, { ...DEFAULT_BUDGET, minutes: 1 }, { ...DEFAULT_BUDGET, agents: -1 }]) assert.equal(await f.run.resume(source, budget), false);
 assert.equal(await f.run.resume({ ...source, tools: 0 }, DEFAULT_BUDGET), false);
 assert.equal(await f.run.resume({ ...source, id: "00000000-0000-0000-0000-000000000000" }, DEFAULT_BUDGET), false);
 for (const sourceChange of [{ requestId: undefined }, { status: "completed" }, { reason: "recording" }, { reason: "shutdown" }, { continuation: { workflowId: source.id, sourceId: source.id, attempt: 64, unsettledTools: 0, unfinishedAgents: 0 } }] as const) {
  await f.run.restore({ ...source, ...sourceChange }); assert.equal(await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET), false);
 }
 await f.run.restore(source);
 const results = await Promise.all([f.run.resume(source, DEFAULT_BUDGET), f.run.resume(source, DEFAULT_BUDGET)]); assert.equal(results.filter(Boolean).length, 1);
 await f.run.stop();
});
test("Ultracode continuation timer uses remaining time instead of a fresh duration", async t => {
 t.mock.timers.enable({ apis: ["setTimeout"] });
 const f = fixture(); await f.run.begin({ ...DEFAULT_BUDGET, minutes: 1 }); f.run.anchorRequest("request-unit"); f.advance(50_000); await f.run.stop();
 assert.equal(await f.run.resume(f.run.snapshot()!, { ...DEFAULT_BUDGET, minutes: 1 }), true);
 t.mock.timers.tick(10_001); assert.equal(f.run.snapshot()?.status, "budget"); assert.equal(f.run.snapshot()?.reason, "time"); await f.run.stop();
});
test("Ultracode continuation schema preserves lineage and rejects unbounded records", async () => {
 const f = fixture(); await f.run.begin(DEFAULT_BUDGET); f.run.anchorRequest("request-unit"); await f.run.stop(); await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET);
 const value = f.run.snapshot()!, copied = restoredRun(value)!; assert.deepEqual(copied.continuation, value.continuation); assert.notEqual(copied.continuation, value.continuation);
 for (const continuation of [null, {}, { ...value.continuation, attempt: 65 }, { ...value.continuation, attempt: 1 }, { ...value.continuation, workflowId: "bad" }, { ...value.continuation, sourceId: "bad" }, { ...value.continuation, unsettledTools: 1 }, { ...value.continuation, unfinishedAgents: 1 }]) assert.equal(restoredRun({ ...value, continuation }), undefined);
 assert.equal(restoredRun({ ...value, requestId: "bad\nrequest" }), undefined);
 await f.run.stop();
});
test("Ultracode continuation refuses observer failure and a transition to another branch", async () => {
 const f = fixture(); await f.run.begin(DEFAULT_BUDGET); f.run.anchorRequest("request-unit"); await f.run.stop(); const source = f.run.snapshot()!;
 const resumed = f.run.resume(source, DEFAULT_BUDGET); await f.run.restore(); assert.equal(await resumed, false); assert.equal(f.run.snapshot(), undefined);
 let fail = false; const run = new UltracodeRun(() => { if (fail) throw new Error("recording"); }, () => {});
 await run.restore(source); fail = true; assert.equal(await run.resume(source, DEFAULT_BUDGET), false); assert.equal(run.admitTool("late"), false); await run.stop();
});
