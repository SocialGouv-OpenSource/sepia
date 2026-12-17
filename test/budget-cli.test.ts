import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { it } from "node:test";
import { refusalText } from "../supervisor/public-start.ts";
import { budgetInvocation, runBudgetCLI } from "../supervisor/budget-cli.ts";
import type { BudgetChange, BudgetReport } from "../supervisor/provider-monitor.ts";

const revision = "a".repeat(96);
const session = "one.session-1.jsonl";
const prefix = ["self", "budget", "--session", session];
const parse = (...words: string[]) => budgetInvocation([...prefix, ...words]);
const set = (...values: string[]) => parse("set", revision, values.join(","), "--confirm");
const report: BudgetReport = {
	version: 1, revision, calls: 1, pending: 0, uncertain: 0, missingCost: 0, missingTokens: 0,
	providerUsd: 0.000002, estimatedUsd: null, totalTokens: 7,
	limits: { maxTokens: 100, maxMicroUsd: null }, held: { tokens: 0, microUsd: 0 },
	committed: { tokens: 7, microUsd: 2 }, remaining: { tokens: 93, microUsd: null },
	forecast: { tokens: 99, microUsd: 4, calls: 0 }, alerts: [{ dimension: "tokens", reason: "insufficient" }],
};
const line = (value: BudgetReport) => JSON.stringify(value) + "\n";
const immediate = () => new Promise<void>((resolve) => setImmediate(resolve));
const refused = /SEPIA_BUDGET_CLI_REFUSED/;

function capture() {
	const lines: string[] = [];
	const output = new Writable({ write(bytes, _encoding, done) { lines.push(bytes.toString()); done(); } });
	return { output, lines };
}

it("budget CLI admits exact commands for one transcript basename", () => {
	for (const action of ["show", "watch"]) {
		assert.deepEqual(parse(action), { mode: "budget", session, action });
		assert.throws(() => parse(action, "--confirm"));
	}
	for (const words of [
		["other", ...prefix.slice(1), "show"], ["self", "other", "--session", session, "show"],
		["self", "budget", "--file", session, "show"], ["self", "budget", "show"],
		prefix, [...prefix, "clear"], [...prefix, "show\0"], [...prefix, "set", revision, "tokens=1", "--confirm", "other"],
	]) assert.throws(() => budgetInvocation(words));
	for (const file of ["", "one", ".jsonl", ".hidden.jsonl", "a..b.jsonl", "nested/a.jsonl", "../a.jsonl", "/a.jsonl", "x".repeat(155) + ".jsonl"]) {
		assert.throws(() => budgetInvocation(["self", "budget", "--session", file, "show"]));
	}
	assert.throws(() => budgetInvocation(["self", "budget", "--session", [session], "show"] as unknown as string[]));
});

it("budget CLI requires a confirmed revision and unique safe decimal limits", () => {
	const expected = (limits: Partial<BudgetChange>) => ({
		mode: "budget", session, action: "set", change: { action: "set", revision, confirm: true, ...limits },
	});
	assert.deepEqual(set("tokens=0"), expected({ maxTokens: "0" }));
	assert.deepEqual(set("microUsd=1"), expected({ maxMicroUsd: "1" }));
	assert.deepEqual(set("microUsd=2", "tokens=3"), expected({ maxTokens: "3", maxMicroUsd: "2" }));
	const max = String(Number.MAX_SAFE_INTEGER);
	assert.deepEqual(set("tokens=" + max, "microUsd=" + max), expected({ maxTokens: max, maxMicroUsd: max }));
	for (const rev of ["", revision.slice(1), revision.toUpperCase(), "g".repeat(96), revision + "a"]) {
		assert.throws(() => parse("set", rev, "tokens=1", "--confirm"));
	}
	assert.throws(() => parse("set", revision, "tokens=1"));
	assert.throws(() => parse("set", revision, "tokens=1", "--force"));
	assert.throws(() => parse("reset", revision, "tokens=1", "--confirm"));
	for (const value of [
		"", "0", "usd=1", "tokens=", "tokens=1,", ",tokens=1", "tokens=1,,microUsd=2",
		"tokens=0,tokens=1", "microUsd=1,microUsd=1", "tokens=1,other=2", "microUsd=1,tokens=2,microUsd=3",
	]) assert.throws(() => set(value));
	for (const text of ["-1", "+1", "01", " 1", "1 ", "1\n", "0.5", "1e2", "0x10", "9007199254740992"]) {
		assert.throws(() => set("tokens=" + text));
		assert.throws(() => set("microUsd=" + text));
	}
});

it("budget CLI prints a single report and never retries a refused update", async () => {
	const { output, lines } = capture();
	const changes: (BudgetChange | undefined)[] = [];
	const signal = new AbortController().signal;
	const read = (change?: BudgetChange) => { changes.push(change); return report; };
	assert.equal(await runBudgetCLI(parse("show"), read, output, signal), 0);
	assert.equal(await runBudgetCLI(set("tokens=12"), read, output, signal), 0);
	assert.deepEqual(changes, [undefined, { action: "set", revision, maxTokens: "12", confirm: true }]);
	assert.deepEqual(lines, [line(report), line(report)]);
	let attempts = 0;
	await assert.rejects(runBudgetCLI(set("tokens=12"), () => { attempts++; throw new Error("stale"); }, output, signal), /stale/);
	assert.equal(attempts, 1);
	await assert.rejects(runBudgetCLI(set("tokens=12"), read, output, AbortSignal.abort()), refused);
	output.end();
	await assert.rejects(runBudgetCLI(set("tokens=12"), read, output, signal), refused);
	assert.equal(changes.length, 2);
	assert.equal(lines.length, 2);
});

it("budget CLI distinguishes a stale review and a lost acknowledgement", async () => {
	const output = new Writable({ write(_bytes, _encoding, done) { done(new Error("synthetic broken pipe")); } });
	let updates = 0;
	await assert.rejects(runBudgetCLI(set("tokens=0"), () => { updates++; return report; }, output, new AbortController().signal), error => {
		assert.match(refusalText(error), /^SEPIA_BUDGET_UNCONFIRMED: .*self budget --session FILE show/);
		return true;
	});
	assert.equal(updates, 1);
	assert.match(refusalText(new Error("SEPIA_BUDGET_STALE")), /^SEPIA_BUDGET_STALE: .*self budget --session FILE show/);
	assert.equal(refusalText(new Error("SEPIA_BUDGET_STALE private")), "SEPIA_BOOTSTRAP_REFUSED\n");
});

it("budget CLI watch emits changes immediately and then every two seconds", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const { output, lines } = capture();
	const cancel = new AbortController();
	let calls = 0;
	// A new call does not revise the ceiling itself.
	const next = { ...report, calls: 2, pending: 1 };
	const run = runBudgetCLI(parse("watch"), (change) => {
		assert.equal(change, undefined);
		return ++calls <= 2 ? report : next;
	}, output, cancel.signal);
	try {
		assert.deepEqual(lines, [line(report)]);
		await immediate();
		t.mock.timers.tick(1_999);
		await immediate();
		assert.equal(calls, 1);
		t.mock.timers.tick(1);
		await immediate();
		assert.equal(calls, 2);
		assert.deepEqual(lines, [line(report)]);
		t.mock.timers.tick(2_000);
		await immediate();
		assert.equal(calls, 3);
		assert.deepEqual(lines, [line(report), line(next)]);
	} finally {
		cancel.abort();
		assert.equal(await run, 0);
	}
	t.mock.timers.tick(10_000);
	await immediate();
	assert.equal(calls, 3);
	assert.equal(output.listenerCount("error"), 0);
	assert.equal(output.listenerCount("close"), 0);
});

it("budget CLI watch aborts a blocked write without accumulating more reports", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	let release!: () => void;
	const output = new Writable({ highWaterMark: 1, write(_bytes, _encoding, done) { release = done; } });
	const cancel = new AbortController();
	let calls = 0;
	const run = runBudgetCLI(parse("watch"), () => { calls++; return report; }, output, cancel.signal);
	await immediate();
	t.mock.timers.tick(4_000);
	await immediate();
	assert.equal(calls, 1);
	cancel.abort();
	assert.equal(await run, 0);
	release();
	assert.equal(output.listenerCount("error"), 0);
	assert.equal(output.listenerCount("close"), 0);
});

it("budget CLI bounds output waits and rejects broken pipes", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const closed = new Writable({ write(_bytes, _encoding, done) { done(new Error("synthetic failure")); } });
	const cancel = new AbortController();
	await assert.rejects(runBudgetCLI(parse("show"), () => report, closed, cancel.signal), refused);
	let release!: () => void;
	const blocked = new Writable({ write(_bytes, _encoding, done) { release = done; } });
	let state = "pending";
	const pending = runBudgetCLI(parse("show"), () => report, blocked, cancel.signal).then(
		() => { state = "success"; }, () => { state = "failure"; },
	);
	try {
		t.mock.timers.tick(4_999);
		await immediate();
		assert.equal(state, "pending");
		t.mock.timers.tick(1);
		await immediate();
		assert.equal(state, "failure");
	} finally {
		cancel.abort();
		release();
		await pending;
	}
});
