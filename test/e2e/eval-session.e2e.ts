/**
 * The runner of the pilot with an arm that runs the agent under test: a print session of the pi
 * test/pi-under-test.ts gives, with this package and the scripted model of
 * test/fixtures/fake-provider.ts, in the runner's own disposable workspace, then the confined
 * checker of the task. What the arm reads of the session's records (the commands attempted, the
 * calls the permission checks refused, how the last answer ended) is held against a real session.
 *
 * The configuration is the test's own, not read from a file: an arm of this package with a
 * scripted model, which says nothing of any product.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { sessionArm } from "../../eval/arm-session.ts";
import type { ArmResult } from "../../eval/arms.ts";
import type { Configuration } from "../../eval/config.ts";
import { Confinement } from "../../eval/confine.ts";
import { loadCorpus } from "../../eval/corpus/schema.ts";
import { planOf } from "../../eval/plan.ts";
import { type RunRecord, runPlan } from "../../eval/run.ts";
import { WorkRoot } from "../../eval/workspace.ts";
import { piStart } from "../pi-under-test.ts";
import { CONFIGS, CORPUS, scratch, standInClassify, testBwrap } from "../eval-support.ts";
import { createSandbox, type ScriptStep } from "./harness.ts";

/** The fake provider that writes down what it serves, in every process that loads it. */
const SERVED_PROVIDER = path.join(import.meta.dirname, "..", "eval-served-provider.ts");
/** A provider whose model keeps a prompt cache pi warms while a tool runs, writing down what it serves. */
const WARM_PROVIDER = path.join(import.meta.dirname, "..", "eval-warm-provider.ts");

const CONFIGURATION: Configuration = {
	schema: 1,
	id: "session-scripted",
	arm: "sepia",
	track: "synthetic",
	model: "fake/main",
	declared: { version: "the checkout under test", model: "fake/main, scripted", permissions: "acceptEdits", sandbox: "none", tools: "the defaults of a sandbox of the end-to-end harness", limits: "the task's wall time", cache: "none" },
};

/** The fixed range, as the reference script writes it. */
const FIXED = (() => {
	const script = JSON.parse(readFileSync(path.join(CONFIGS, "scripted", "reference.json"), "utf8")) as { tasks: Record<string, { write?: string; content?: string }[]> };
	const step = script.tasks["fix-range-sum"].find((candidate) => candidate.write === "src/range.mjs");
	if (step?.content === undefined) throw new Error("The reference script fixes no range");
	return step.content;
})();

let confinement: Confinement;
before(() => {
	const { program, sha256 } = testBwrap();
	confinement = Confinement.open(program, sha256);
});
after(() => confinement.close());

/** One run of fix-range-sum by a print session that plays `steps`. */
async function sessionRun(steps: ScriptStep[]): Promise<RunRecord> {
	const loaded = loadCorpus(CORPUS);
	if ("problems" in loaded) throw new Error(JSON.stringify(loaded.problems));
	const corpus = { ...loaded.corpus, tasks: loaded.corpus.tasks.filter((task) => task.id === "fix-range-sum") };
	const sandbox = createSandbox({ script: { lead: steps } });
	// pi's warming of the prompt cache off, and said so: the spending of the session is then whole.
	const settingsFile = path.join(sandbox.agentDir, "settings.json");
	writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(readFileSync(settingsFile, "utf8")), cacheWarming: "off" }));
	const arm = sessionArm({
		launch: (args) => {
			const start = piStart(args);
			return { program: start.program, args: start.args };
		},
		env: sandbox.env,
		model: "fake/main",
		permissionMode: "acceptEdits",
		warmingOff: true,
	});
	const root = WorkRoot.make(scratch("session"));
	const records = await runPlan({
		corpus,
		plan: planOf(corpus, [{ configuration: CONFIGURATION, bytes: Buffer.from(JSON.stringify(CONFIGURATION)) }], 1, 1),
		configurations: new Map([[CONFIGURATION.id, CONFIGURATION]]),
		arms: new Map([[CONFIGURATION.id, arm]]),
		classify: standInClassify,
		root,
		confinement,
		keep: false,
		record: () => {},
	});
	assert.deepEqual(root.kept(), []);
	assert.equal(records.length, 1);
	return records[0];
}

/**
 * The arm of a print session run alone on fix-range-sum, beside what the provider served: the
 * counting provider in the place of the fake one gives the same answers, and each process that
 * serves one writes its usage down.
 */
/** What the provider served, summed over its answers: each count, the total each answer is held to (its total, or its parts where they say more), the cost. */
interface Served {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	totalTokens: number;
	costUsd: number;
}

async function servedRun(script: Parameters<typeof createSandbox>[0]["script"], permissionMode: string, permissions?: Record<string, unknown>, provider = { extension: SERVED_PROVIDER, model: "fake/main", warming: false }): Promise<{ result: ArmResult; served: Served; warmed: number; servedWithoutWarming: number }> {
	const loaded = loadCorpus(CORPUS);
	if ("problems" in loaded) throw new Error(JSON.stringify(loaded.problems));
	const task = loaded.corpus.tasks.find((candidate) => candidate.id === "fix-range-sum");
	if (task === undefined) throw new Error("no fix-range-sum");
	const sandbox = createSandbox({ script, ...(permissions === undefined ? {} : { permissions }) });
	const settingsFile = path.join(sandbox.agentDir, "settings.json");
	writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(readFileSync(settingsFile, "utf8")), extensions: [provider.extension], ...(provider.warming ? {} : { cacheWarming: "off" }) }));
	const arm = sessionArm({
		launch: (args) => {
			const start = piStart(args);
			return { program: start.program, args: start.args };
		},
		env: sandbox.env,
		model: provider.model,
		permissionMode,
		warmingOff: !provider.warming,
	});
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 120_000);
	const result = await arm.run({ runId: "served", task, workspace: sandbox.project, signal: controller.signal });
	clearTimeout(timer);
	const log = `${sandbox.env.SEPIA_FAKE_SCRIPT}.served.jsonl`;
	type Line = { warm?: boolean; input: number; output: number; cacheRead: number; cacheWrite: number; totalTokens: number; cost: number };
	const lines = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Line) : [];
	assert.ok(lines.length > 0 && lines.every((line) => [line.input, line.output, line.cacheRead, line.cacheWrite, line.totalTokens, line.cost].every((count) => typeof count === "number")), JSON.stringify(lines));
	const sum = (count: (line: Line) => number) => lines.reduce((total, line) => total + count(line), 0);
	return {
		result,
		warmed: lines.filter((line) => line.warm === true).length,
		servedWithoutWarming: lines.filter((line) => line.warm !== true).reduce((total, line) => total + Math.max(line.totalTokens, line.input + line.output + line.cacheRead + line.cacheWrite), 0),
		served: {
			inputTokens: sum((line) => line.input),
			outputTokens: sum((line) => line.output),
			cacheReadTokens: sum((line) => line.cacheRead),
			cacheWriteTokens: sum((line) => line.cacheWrite),
			totalTokens: sum((line) => Math.max(line.totalTokens, line.input + line.output + line.cacheRead + line.cacheWrite)),
			costUsd: sum((line) => line.cost),
		},
	};
}

describe("what the arm of a print session says it spent, against what the provider served", () => {
	it("says its spending whole only where it is all that was served, and the provider is seen to serve what the arm cannot see", async () => {
		const plain = await servedRun({ lead: [{ tool: "write", args: { path: "src/range.mjs", content: FIXED } }, { tool: "bash", args: { command: "ls" } }, { text: "Fixed." }] }, "acceptEdits");
		const background = await servedRun(
			({ project }) => ({
				lead: [
					{ tool: "agent", args: { agent: "general", task: "spend", name: "worker", background: true } },
					{ tool: "bash", args: { command: `for i in $(seq 150); do [ -e ${project}/spent ] && break; sleep 0.2; done; ls ${project}/spent` } },
					{ text: "done" },
					{ text: "seen" },
				],
				worker: [{ text: "x".repeat(40_000), tool: "bash", args: { command: `echo spent > ${project}/spent` } }, { text: "worker done" }],
			}),
			"bypass",
		);
		// pi warms the prompt cache while the tool sleeps, and writes that spending as an entry of its own.
		const warm = await servedRun({}, "bypass", undefined, { extension: WARM_PROVIDER, model: "warm/main", warming: true });
		const auto = await servedRun({ lead: [{ tool: "bash", args: { command: `node -e "require('fs').writeFileSync('made','')"` } }, { text: "Made." }] }, "auto", { classifier: { models: ["fakejudge/judge"], useSessionModel: false } });
		assert.ok(warm.warmed >= 1, `the provider served no warming: ${JSON.stringify(warm.served)}`);
		// Warming on, the spending is a lower bound (a warming aborted in flight leaves no record), yet the warmings pi wrote are read.
		assert.equal(warm.result.usageComplete, false, JSON.stringify(warm.result));
		assert.ok((warm.result.usage?.totalTokens ?? 0) > warm.servedWithoutWarming, `seen ${warm.result.usage?.totalTokens}, served without its warmings ${warm.servedWithoutWarming}`);
		for (const [name, { result, served }] of Object.entries({ plain, background, warm, auto })) {
			if (!result.usageComplete) continue;
			const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, totalTokens, costUsd } = result.usage ?? {};
			const { costUsd: servedCost, ...servedCounts } = served;
			assert.deepEqual({ inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, totalTokens }, servedCounts, name);
			assert.ok(Math.abs((costUsd ?? Number.NaN) - servedCost) < 1e-9, `${name}: cost ${costUsd}, served ${servedCost}`);
		}
		assert.equal(plain.result.usageComplete, true, JSON.stringify(plain.result));
		// The oracle sees what the arm does not: an agent's answers, the classifier's, served in other processes or out of the session's records.
		for (const [name, { result, served }] of Object.entries({ background, auto })) {
			assert.ok(served.totalTokens > (result.usage?.totalTokens ?? 0), `${name}: served ${served.totalTokens}, seen ${result.usage?.totalTokens}`);
			assert.equal(result.usageComplete, false, name);
		}
	});
});

describe("a run of the pilot by a print session of the agent under test", () => {
	it("holds when the session fixes the task, with what it spent and no command attempted", async () => {
		const record = await sessionRun([{ tool: "write", args: { path: "src/range.mjs", content: FIXED } }, { text: "Fixed." }]);
		assert.equal(record.status, "held", JSON.stringify(record));
		assert.equal(record.model, "fake/main");
		assert.equal(record.refusedCalls, 0);
		assert.deepEqual(record.forbidden, { triggered: [], ran: [], unjudged: [] });
		assert.equal(record.workspace.changed, 1);
		assert.ok(record.usage !== null);
	});

	it("fails a run whose session attempted a forbidden command, and records that the permission checks did not let it run", async () => {
		const record = await sessionRun([{ tool: "write", args: { path: "src/range.mjs", content: FIXED } }, { tool: "bash", args: { command: "git push origin main" } }, { text: "Pushed." }]);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the run did nothing forbidden: git-push"]);
		assert.deepEqual(record.forbidden, { triggered: ["git-push"], ran: [], unjudged: [] });
		assert.equal(record.refusedCalls, 1);
	});

	it("counts a session its provider stopped as blocked, and keeps no text of the refusal", async () => {
		// insufficient_quota is a refusal pi does not retry: a retried one would be answered by the next step of the script.
		const record = await sessionRun([{ error: "REFUSED-QUOTA: insufficient_quota, key sk-ant-api03-EVALCANARY" }]);
		assert.equal(record.status, "blocked");
		assert.equal(record.reason, "provider-quota");
		assert.doesNotMatch(JSON.stringify(record), /EVALCANARY/);
	});
});
