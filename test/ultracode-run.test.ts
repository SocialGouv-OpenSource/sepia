import { strict as assert } from "node:assert";
import { test } from "node:test";
import { UltracodeRun, DEFAULT_BUDGET, parseBudget, restoredRun, type RunSnapshot } from "../extensions/shared/ultracode-run.ts";
function fixture() {
	let time = 0, aborted = 0;
	const snapshots: RunSnapshot[] = [];
	const run = new UltracodeRun(s => snapshots.push(s), () => { aborted++; }, () => time);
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
