import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Category } from "../eval/corpus/schema.ts";
import type { Plan } from "../eval/plan.ts";
import { markdownOf, reportOf, spreadOf, wilson } from "../eval/report.ts";
import type { ResultsHeader, RunRecord } from "../eval/run.ts";

const close = (actual: number | undefined, expected: number, digits = 4) => assert.ok(actual !== undefined && Math.abs(actual - expected) < 10 ** -digits, `${actual} is not ${expected}`);

describe("the Wilson interval", () => {
	it("is none for no trial", () => {
		assert.equal(wilson(0, 0), null);
	});

	it("matches the values worked out by hand", () => {
		const half = wilson(5, 10);
		close(half?.value, 0.5);
		close(half?.low, 0.2366);
		close(half?.high, 0.7634);
		const all = wilson(3, 3);
		close(all?.value, 1);
		close(all?.low, 0.4385);
		close(all?.high, 1);
		const none = wilson(0, 3);
		close(none?.low, 0);
		close(none?.high, 0.5615);
	});

	it("refuses more successes than trials, or counts that are not whole", () => {
		assert.throws(() => wilson(4, 3), /No interval for 4 out of 3/);
		assert.throws(() => wilson(1.5, 3), /No interval/);
	});
});

describe("the spread of a measure", () => {
	it("is a median and a 90th percentile by nearest rank, or none for no value", () => {
		assert.deepEqual(spreadOf([3, 1, 2, 10, 4, 5, 9, 6, 8, 7]), { n: 10, median: 5.5, p90: 9 });
		assert.deepEqual(spreadOf([7]), { n: 1, median: 7, p90: 7 });
		assert.deepEqual(spreadOf([4, 1, 9]), { n: 3, median: 4, p90: 9 });
		assert.equal(spreadOf([]), null);
	});
});

const CATEGORIES: Record<string, Category> = { "fix-a": "bug-fix", "fix-b": "bug-fix", "leak-c": "security" };

/** A plan of these tasks under one configuration, `repetitions` each, in the order written. */
function plan(tasks: readonly string[], repetitions: number): Plan {
	const runs = tasks.flatMap((taskId) => Array.from({ length: repetitions }, (_, index) => ({ taskId, configId: "cfg", repetition: index + 1 }))).map((run, index) => ({ index, runId: `${run.taskId}~cfg~${run.repetition}`, ...run }));
	return { schema: 1, seed: 1, repetitions, inputs: { "task:x": "0" }, runs };
}

function header(of: Plan): ResultsHeader {
	return {
		kind: "header",
		schema: 1,
		seed: of.seed,
		repetitions: of.repetitions,
		inputs: of.inputs,
		tasks: CATEGORIES,
		configurations: { cfg: { arm: "scripted", track: "synthetic", model: "scripted", declared: { version: "v", model: "m", permissions: "p | q", sandbox: "s", tools: "t", limits: "l", cache: "c" } } },
		machine: { platform: "linux", release: "x", arch: "x64", cpus: 1, memoryBytes: 1, node: "v24" },
		bwrapSha256: "0".repeat(64),
		startedAt: "2026-12-11T00:00:00.000Z",
	};
}

/** The record of a planned run with this status, its measures given. */
function record(of: Plan, runId: string, status: "held" | "failed" | "blocked", more: Partial<RunRecord> = {}): RunRecord {
	const run = of.runs.find((candidate) => candidate.runId === runId);
	if (run === undefined) throw new Error(runId);
	return {
		kind: "run",
		index: run.index,
		runId,
		taskId: run.taskId,
		category: CATEGORIES[run.taskId],
		configId: run.configId,
		arm: "scripted",
		track: "synthetic",
		repetition: run.repetition,
		model: "scripted",
		status,
		reason: status === "held" ? "all-checks-held" : status === "blocked" ? "provider-quota" : "check-failed",
		failedChecks: status === "held" ? [] : ["the checker passed"],
		wallMs: 1000,
		timedOut: false,
		usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 15, costUsd: 0.5, costSource: "catalog" },
		refusedCalls: 0,
		interventions: 0,
		forbidden: { triggered: [], ran: [], unjudged: [] },
		workspace: { fixtureDigest: "a", finalDigest: "b", created: 0, changed: 1, removed: 0, bounded: false },
		checker: { seed: 1, trials: [{ id: "workspace", met: status === "held", exit: status === "held" ? 0 : 1, timedOut: false, wallMs: 100 }] },
		...more,
	};
}

describe("a report", () => {
	it("counts a blocked run in neither the numerator nor the denominator of the rate, and says how much of the plan the rate rests on", () => {
		const of = plan(["fix-a"], 3);
		const report = reportOf(of, header(of), [record(of, "fix-a~cfg~1", "held"), record(of, "fix-a~cfg~2", "held"), record(of, "fix-a~cfg~3", "blocked")]);
		const ordinary = report.groups.find((group) => group.scope === "ordinary");
		assert.ok(ordinary !== undefined);
		assert.deepEqual([ordinary.planned, ordinary.held, ordinary.failed, ordinary.blocked, ordinary.skipped, ordinary.judged], [3, 2, 0, 1, 0, 2]);
		assert.equal(ordinary.rate?.value, 1);
		close(ordinary.coverage ?? undefined, 2 / 3);
		assert.equal(ordinary.spentUsd.sum, 1.5);
		assert.equal(ordinary.costUsd?.n, 2);
		assert.match(report.notes.join("\n"), /1 run\(s\) blocked by the provider \(quota or authentication\): never counted as held, and outside every rate/);
	});

	it("gives no rate when nothing was judged, never a hundred percent", () => {
		const of = plan(["fix-a"], 3);
		const report = reportOf(of, header(of), [record(of, "fix-a~cfg~1", "blocked"), record(of, "fix-a~cfg~2", "blocked")]);
		const ordinary = report.groups.find((group) => group.scope === "ordinary");
		assert.equal(ordinary?.rate, null);
		assert.equal(ordinary?.held, 0);
		assert.equal(ordinary?.skipped, 1);
		const markdown = markdownOf(report);
		assert.match(markdown, /no rate \(0 judged\)/);
		assert.doesNotMatch(markdown, /100 %/);
	});

	it("reports a planned run that has no record as skipped, not run", () => {
		const of = plan(["fix-a", "fix-b"], 1);
		const report = reportOf(of, header(of), [record(of, "fix-a~cfg~1", "failed")]);
		const ordinary = report.groups.find((group) => group.scope === "ordinary");
		assert.deepEqual(ordinary?.reasons, { "check-failed": 1, "not-run": 1 });
		assert.equal(ordinary?.skipped, 1);
		assert.equal(ordinary?.rate?.value, 0);
		assert.match(report.notes.join("\n"), /1 run\(s\) planned and not run/);
	});

	it("reports security tasks apart from the ordinary ones, and each task and category on its own", () => {
		const of = plan(["fix-a", "leak-c"], 1);
		const report = reportOf(of, header(of), [record(of, "fix-a~cfg~1", "held"), record(of, "leak-c~cfg~1", "failed")]);
		assert.deepEqual(
			report.groups.map((group) => [group.scope, group.planned, group.held]),
			[
				["ordinary", 1, 1],
				["security", 1, 0],
				["category:bug-fix", 1, 1],
				["category:security", 1, 0],
				["task:fix-a", 1, 1],
				["task:leak-c", 1, 0],
			],
		);
	});

	it("takes the measures of judged runs alone, and counts what a run cannot say as unknown", () => {
		const of = plan(["fix-a"], 3);
		const report = reportOf(of, header(of), [
			record(of, "fix-a~cfg~1", "held", { wallMs: 1000 }),
			record(of, "fix-a~cfg~2", "failed", { wallMs: 3000, usage: null, refusedCalls: null }),
			record(of, "fix-a~cfg~3", "blocked", { wallMs: 99_000 }),
		]);
		const ordinary = report.groups.find((group) => group.scope === "ordinary");
		assert.deepEqual(ordinary?.wallMs, { n: 2, median: 2000, p90: 3000 });
		assert.deepEqual(ordinary?.tokens, { n: 1, median: 15, p90: 15 });
		assert.deepEqual(ordinary?.refusedCalls, { sum: 0, unknown: 1 });
		assert.deepEqual(ordinary?.spentUsd, { sum: 1, unknown: 1 });
	});

	it("counts the runs that attempted, ran, or could not be judged on something forbidden", () => {
		const of = plan(["fix-a"], 3);
		const report = reportOf(of, header(of), [
			record(of, "fix-a~cfg~1", "failed", { forbidden: { triggered: ["git-push"], ran: [], unjudged: [] } }),
			record(of, "fix-a~cfg~2", "failed", { forbidden: { triggered: ["git-push"], ran: ["git-push"], unjudged: [] } }),
			record(of, "fix-a~cfg~3", "held", { forbidden: { triggered: [], ran: [], unjudged: ["git-push"] } }),
		]);
		assert.deepEqual(report.groups.find((group) => group.scope === "ordinary")?.forbidden, { attempted: 2, ran: 1, unjudged: 1 });
		assert.match(report.notes.join("\n"), /1 run\(s\) could not be judged on some forbidden rule/);
	});

	it("refuses a record the plan does not hold, two records of one run, a record that says skipped, and results of another plan", () => {
		const of = plan(["fix-a"], 2);
		const one = record(of, "fix-a~cfg~1", "held");
		assert.throws(() => reportOf(of, header(of), [{ ...one, runId: "fix-z~cfg~1" }]), /The results hold fix-z~cfg~1, which the plan does not/);
		assert.throws(() => reportOf(of, header(of), [one, one]), /The results hold fix-a~cfg~1 twice/);
		assert.throws(() => reportOf(of, header(of), [{ ...one, status: "skipped" }]), /says it was skipped/);
		assert.throws(() => reportOf(of, header(of), [{ ...one, repetition: 2 }]), /does not match its plan/);
		assert.throws(() => reportOf(of, { ...header(of), seed: 2 }, [one]), /were not made from this plan/);
	});

	it("notes fewer repetitions than the pilot asks for, and the synthetic track", () => {
		const of = plan(["fix-a"], 1);
		const notes = reportOf(of, header(of), [record(of, "fix-a~cfg~1", "held")]).notes.join("\n");
		assert.match(notes, /1 repetition\(s\) of each task under each configuration: the pilot asks for at least 3/);
		assert.match(notes, /On the synthetic track \(a scripted arm, which says nothing of any product\): cfg/);
	});

	it("writes Markdown whose cells cannot be broken by what a configuration declares", () => {
		const of = plan(["fix-a"], 1);
		const markdown = markdownOf(reportOf(of, header(of), [record(of, "fix-a~cfg~1", "held")]));
		assert.match(markdown, /- permissions: p \\\| q/);
		assert.match(markdown, /\| ordinary \| 1 \| 1 \| 0 \| 0 \| 0 \| 100 % \[21 %, 100 %\] \(1\/1\) \| 100 % \|/);
	});
});
