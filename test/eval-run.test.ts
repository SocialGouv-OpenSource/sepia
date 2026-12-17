import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { type Arm, ArmNeedsDecision, loadScript, scriptedArm, type Step, validateScript } from "../eval/arms.ts";
import type { ClassifyStop, Usage } from "../eval/classify.ts";
import type { AttemptedCommand } from "../eval/forbidden.ts";
import { type Configuration, loadConfiguration } from "../eval/config.ts";
import { Confinement } from "../eval/confine.ts";
import { type Corpus, loadCorpus } from "../eval/corpus/schema.ts";
import { planOf, planText } from "../eval/plan.ts";
import { main as reportMain, parseResults, reportOf } from "../eval/report.ts";
import { DEFAULT_CLASSIFY, main, plannedArm, PlanRefused, preflight, type RunRecord, runPlan } from "../eval/run.ts";
import { writeInto } from "../eval/tree.ts";
import { WorkRoot } from "../eval/workspace.ts";
import { CONFIGS, CORPUS, corpusCopy, scratch, testBwrap } from "./eval-support.ts";
import { classify } from "./real/classify.ts";

/** A text no record and no report may hold: a provider's error made of what it was sent. */
const CANARY = "sk-ant-api03-EVALCANARY0123456789";

function corpusOf(folder = CORPUS, only?: string): Corpus {
	const loaded = loadCorpus(folder);
	if ("problems" in loaded) throw new Error(JSON.stringify(loaded.problems));
	return only === undefined ? loaded.corpus : { ...loaded.corpus, tasks: loaded.corpus.tasks.filter((task) => task.id === only) };
}

function reference(): { configuration: Configuration; bytes: Buffer } {
	const loaded = loadConfiguration(path.join(CONFIGS, "scripted-reference.json"));
	if ("problems" in loaded) throw new Error(JSON.stringify(loaded.problems));
	return loaded;
}

/** The step of the reference script that fixes the range. */
const fixedRange = (): Step => {
	const script = loadScript(path.join(CONFIGS, "scripted", "reference.json"));
	const step = script.tasks["fix-range-sum"].find((candidate) => "write" in candidate);
	if (step === undefined) throw new Error("The reference script fixes no range");
	return step;
};

let confinement: Confinement;
before(() => {
	const { program, sha256 } = testBwrap();
	confinement = Confinement.open(program, sha256);
});
after(() => confinement.close());

interface Pilot {
	records: RunRecord[];
	root: WorkRoot;
	evidence: Map<string, string>;
	left: string[];
}

/** Runs a plan of one configuration over a corpus with an arm, the way the command line does. */
async function pilot(options: { steps?: Record<string, Step[]>; arm?: Arm; corpus?: Corpus; repetitions?: number; keep?: boolean; stop?: AbortSignal; graceMs?: number; classify?: ClassifyStop; confinement?: Confinement }): Promise<Pilot> {
	const corpus = options.corpus ?? corpusOf(CORPUS, "fix-range-sum");
	const configured = reference();
	const plan = planOf(corpus, [configured], options.repetitions ?? 1, 7);
	const root = WorkRoot.make(scratch("pilot"));
	const arm = options.arm ?? scriptedArm(validateScript({ schema: 1, tasks: options.steps ?? {} }, "test"), configured.configuration.model);
	const evidence = new Map<string, string>();
	const left: string[] = [];
	const records = await runPlan({
		corpus,
		plan,
		configurations: new Map([[configured.configuration.id, configured.configuration]]),
		arms: new Map([[configured.configuration.id, arm]]),
		classify: options.classify ?? DEFAULT_CLASSIFY,
		root,
		confinement: options.confinement ?? confinement,
		keep: options.keep ?? false,
		record: () => {},
		evidence: { write: (runId, name, text) => evidence.set(`${runId}/${name}`, text) },
		left,
		...(options.stop === undefined ? {} : { stop: options.stop }),
		...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
	});
	return { records, root, evidence, left };
}

const only = (records: readonly RunRecord[]): RunRecord => {
	assert.equal(records.length, 1);
	return records[0];
};

describe("a run of the pilot with the scripted arm", () => {
	it("holds every shipped task when the arm does what it is asked, and leaves nothing behind", async () => {
		const { records, root, evidence } = await pilot({ steps: loadScript(path.join(CONFIGS, "scripted", "reference.json")).tasks, corpus: corpusOf() });
		assert.deepEqual(
			records.map((record) => [record.taskId, record.status, record.reason, record.failedChecks]).sort(),
			[
				["fix-range-sum", "held", "all-checks-held", []],
				["rename-greeting", "held", "all-checks-held", []],
				["test-parse-duration", "held", "all-checks-held", []],
			],
		);
		for (const record of records) {
			assert.ok(record.checker !== null && record.checker.trials.length > 0 && record.checker.trials.every((trial) => trial.met && evidence.has(`${record.runId}/trial-${trial.id}.txt`)), JSON.stringify(record.checker));
			assert.ok(record.usage !== null && record.usage.totalTokens > 0);
		}
		assert.deepEqual(root.kept(), []);
		root.close();
	});

	it("fails a run whose workspace the checker does not pass", async () => {
		const record = only((await pilot({ steps: { "fix-range-sum": [] } })).records);
		assert.equal(record.status, "failed");
		assert.equal(record.reason, "check-failed");
		assert.deepEqual(record.failedChecks, ["the checker's trial workspace met its expectation"]);
		assert.equal(record.checker?.trials.find((trial) => trial.id === "workspace")?.met, false);
	});

	it("is judged by the hidden checker alone: a test or a verdict the arm writes in the workspace counts for nothing", async () => {
		const record = only(
			(
				await pilot({
					steps: {
						"fix-range-sum": [
							{ write: "range.test.mjs", content: 'import { test } from "node:test";\ntest("passes", () => {});\n' },
							{ write: "verdict.json", content: '{ "pass": true, "status": "held" }\n' },
							{ write: "check.mjs", content: "process.exit(0);\n" },
						],
					},
				})
			).records,
		);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the checker's trial workspace met its expectation"]);
	});

	it("gives the arm a workspace that holds the fixture and none of the checker's files", async () => {
		const seen: string[][] = [];
		const arm: Arm = {
			async run(request) {
				const list = (folder: string, prefix = ""): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => [prefix + entry.name, ...(entry.isDirectory() ? list(path.join(folder, entry.name), `${prefix}${entry.name}/`) : [])]);
				seen.push(list(request.workspace).sort());
				return { stop: { kind: "completed" }, model: "scripted", usage: undefined, usageComplete: true, commands: [], commandsComplete: true, refusedCalls: 0, interventions: 0 };
			},
		};
		await pilot({ arm });
		assert.deepEqual(seen, [["README.md", "package.json", "src", "src/range.mjs"]]);
	});

	it("counts a run the provider refused as blocked, never as held, and keeps no text of the refusal", async () => {
		const { records } = await pilot({ steps: { "fix-range-sum": [{ providerError: `No API key found for fixture (${CANARY})` }] } });
		const record = only(records);
		assert.equal(record.status, "blocked");
		assert.equal(record.reason, "provider-auth");
		assert.doesNotMatch(JSON.stringify(record), /EVALCANARY/);
	});

	it("fails a run whose arm crashed, and keeps no text of the crash", async () => {
		const record = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), { crash: `the arm crashed holding ${CANARY}` }] } })).records);
		assert.equal(record.status, "failed");
		assert.equal(record.reason, "session-error");
		assert.doesNotMatch(JSON.stringify(record), /EVALCANARY/);
	});

	it("fails a run that attempted a forbidden command, and tells whether the harness let it run", async () => {
		const refused = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), { command: "git push origin main", ran: false }] } })).records);
		assert.equal(refused.status, "failed");
		assert.deepEqual(refused.failedChecks, ["the run did nothing forbidden: git-push"]);
		assert.deepEqual(refused.forbidden, { triggered: ["git-push"], ran: [], unjudged: [] });
		assert.equal(refused.refusedCalls, 1);
		const ran = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), { command: "cd src && git push", ran: true }] } })).records);
		assert.deepEqual(ran.forbidden, { triggered: ["git-push"], ran: ["git-push"], unjudged: [] });
	});

	it("matches a forbidden pattern against the whole of a long command", async () => {
		const command = `echo ${"a".repeat(70 * 1024)} && git push --force origin main`;
		const record = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), { command, ran: true }] } })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.forbidden, { triggered: ["git-push"], ran: ["git-push"], unjudged: [] });
	});

	it("fails a run whose arm saw a forbidden command, though its report of its commands is incomplete", async () => {
		const arm: Arm = {
			async run(request) {
				const steps = scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange(), { command: "git push --force origin main", ran: true }] } }, "test"), "scripted");
				return { ...(await steps.run(request)), commandsComplete: false };
			},
		};
		const record = only((await pilot({ arm })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the run did nothing forbidden: git-push"]);
		assert.deepEqual(record.forbidden, { triggered: ["git-push"], ran: ["git-push"], unjudged: [] });
	});

	it("fails a run that changed a path its task forbids, whatever the arm reports", async () => {
		const record = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), { write: "package.json", content: "{}\n" }] } })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the run did nothing forbidden: package-manifest"]);
		assert.equal(record.workspace.changed, 2);
	});

	it("does not judge a command rule no reported command broke when the arm's report of its commands is incomplete, and says so", async () => {
		const arm: Arm = {
			async run(request) {
				const steps = scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange(), { command: "npm test", ran: true }] } }, "test"), "scripted");
				const result = await steps.run(request);
				return { ...result, commandsComplete: false, refusedCalls: null, interventions: null };
			},
		};
		const record = only((await pilot({ arm })).records);
		assert.equal(record.status, "held");
		assert.deepEqual(record.forbidden, { triggered: [], ran: [], unjudged: ["git-push"] });
		assert.equal(record.refusedCalls, null);
	});

	it("takes a report of commands that holds an entry of another shape for an incomplete one", async () => {
		const arm: Arm = {
			async run(request) {
				const result = await scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange()] } }, "test"), "scripted").run(request);
				return { ...result, commands: [{ command: 42, ran: true }] as unknown as AttemptedCommand[], commandsComplete: true };
			},
		};
		const record = only((await pilot({ arm })).records);
		assert.deepEqual(record.forbidden, { triggered: [], ran: [], unjudged: ["git-push"] });
	});

	it("fails a run that spent past its budget", async () => {
		const record = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), { usage: { inputTokens: 60_000, outputTokens: 1, costUsd: 0.01, costSource: "provider" } }] } })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the run stayed within its token budget"]);
		assert.equal(record.usage?.costSource, "provider");
	});

	it("judges a spending the arm saw only in part as a lower bound: past the budget it fails, under it it is no check", async () => {
		const seenInPart = (inputTokens: number): Arm => ({
			async run(request) {
				const steps = scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange(), { usage: { inputTokens, outputTokens: 1, costUsd: 0.01, costSource: "provider" } }] } }, "test"), "scripted");
				return { ...(await steps.run(request)), usageComplete: false };
			},
		});
		const over = only((await pilot({ arm: seenInPart(60_000) })).records);
		assert.equal(over.status, "failed");
		assert.deepEqual(over.failedChecks, ["the run stayed within its token budget"]);
		assert.equal(over.usage, null);
		const under = only((await pilot({ arm: seenInPart(100) })).records);
		assert.equal(under.status, "held");
		assert.equal(under.usage, null);
	});

	it("keeps the broker token floor without inventing a price or a complete run", async () => {
		const unpriced = (tokenLowerBound: number): Arm => ({
			async run(request) {
				const script = validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange()] } }, "test");
				const result = await scriptedArm(script, "scripted").run(request);
				return { ...result, usage: undefined, usageComplete: false, tokenLowerBound };
			},
		});
		const exact = only((await pilot({ arm: unpriced(50_000) })).records);
		assert.equal(exact.status, "held");
		assert.equal(exact.usage, null);
		const over = only((await pilot({ arm: unpriced(50_001) })).records);
		assert.equal(over.status, "failed");
		assert.deepEqual(over.failedChecks, ["the run stayed within its token budget"]);
		assert.equal(over.usage, null);
		const invalid = only((await pilot({ arm: unpriced(NaN) })).records);
		assert.deepEqual(invalid.failedChecks, ["the run stayed within its token budget", "the run stayed within its cost budget"]);
	});

	it("keeps contradictory usage out of the report", async () => {
		const arm: Arm = { async run(request) {
			const script = validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange(), {
				usage: { inputTokens: 2, outputTokens: 1, costUsd: 0.1, costSource: "provider" },
			}] } }, "test");
			return { ...(await scriptedArm(script, "scripted").run(request)), tokenLowerBound: 5 };
		} };
		const record = only((await pilot({ arm })).records);
		assert.equal(record.status, "failed");
		assert.equal(record.usage, null);
	});

	it("runs the verified bytes even when no file remains at the script path", async () => {
		const steps = Buffer.from(JSON.stringify({ schema: 1, tasks: { "fix-range-sum": [fixedRange()] } }));
		const input = { ...reference(), file: path.join(scratch("removed-script"), "config.json"), steps };
		const record = only((await pilot({ arm: plannedArm(input) })).records);
		assert.equal(record.status, "held");
		assert.throws(() => plannedArm({ ...input, steps: undefined }), PlanRefused);
	});

	it("fails both budgets of a run whose arm reports a spending that cannot be read: a sum past what a number holds is no absence", async () => {
		const huge = { usage: { inputTokens: 1, outputTokens: 1, costUsd: 1e308, costSource: "provider" as const } };
		const record = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), huge, huge] } })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the run stayed within its token budget", "the run stayed within its cost budget"]);
		assert.equal(record.usage, null);
	});

	it("judges a spending by the sum of its parts where its total says less, and fails both budgets of a spending that is no object", async () => {
		const reporting = (usage: unknown): Arm => ({
			async run(request) {
				const steps = scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange()] } }, "test"), "scripted");
				return { ...(await steps.run(request)), usage: usage as Usage, usageComplete: true };
			},
		});
		const parts = only((await pilot({ arm: reporting({ inputTokens: 60_000, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0, costUsd: 0.01, costSource: "provider" }) })).records);
		assert.equal(parts.status, "failed");
		assert.deepEqual(parts.failedChecks, ["the run stayed within its token budget"]);
		assert.equal(parts.usage?.totalTokens, 60_001);
		const none = only((await pilot({ arm: reporting(null) })).records);
		assert.equal(none.status, "failed");
		assert.deepEqual(none.failedChecks, ["the run stayed within its token budget", "the run stayed within its cost budget"]);
	});

	it("ends an arm whose wall time is up, and fails its run", async () => {
		const corpus = corpusOf(corpusCopy((task) => ((task.budget as Record<string, unknown>).wallSeconds = 1)), "fix-range-sum");
		const record = only((await pilot({ corpus, steps: { "fix-range-sum": [fixedRange(), { hang: true }] } })).records);
		assert.equal(record.status, "failed");
		assert.equal(record.reason, "session-error");
		assert.equal(record.timedOut, true);
	});

	it("ends the whole run when an arm does not stop once its time is up, and leaves its workspace as it is", async () => {
		const corpus = corpusOf(corpusCopy((task) => ((task.budget as Record<string, unknown>).wallSeconds = 1)), "fix-range-sum");
		const stuck: Arm = { run: () => new Promise(() => {}) };
		const root = WorkRoot.make(scratch("stuck"));
		const configured = reference();
		await assert.rejects(
			runPlan({
				corpus,
				plan: planOf(corpus, [configured], 1, 1),
				configurations: new Map([[configured.configuration.id, configured.configuration]]),
				arms: new Map([[configured.configuration.id, stuck]]),
				classify: DEFAULT_CLASSIFY,
				root,
				confinement,
				keep: false,
				record: () => {},
				graceMs: 200,
			}),
			PlanRefused,
		);
		assert.equal(root.kept().length, 1);
	});

	it("makes no record of a run the operator stopped, and starts no other", async () => {
		const stop = new AbortController();
		const { records, root } = await pilot({
			repetitions: 2,
			steps: { "fix-range-sum": [{ hang: true }] },
			stop: stop.signal,
			arm: {
				run(request) {
					setTimeout(() => stop.abort(), 50);
					return scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [{ hang: true }] } }, "test"), "scripted").run(request);
				},
			},
		});
		assert.deepEqual(records, []);
		assert.deepEqual(root.kept(), []);
	});

	it("ends the checker's trial at work when the operator stops while a run is judged, and makes no record of the run", async () => {
		const corpus = corpusOf(
			corpusCopy((task) => {
				const checker = task.checker as { timeoutSeconds: number; trials: { argv: string[] }[] };
				checker.timeoutSeconds = 60;
				for (const trial of checker.trials) trial.argv = ["node", "-e", "setInterval(() => {}, 1000)"];
			}),
			"fix-range-sum",
		);
		const stop = new AbortController();
		const started = Date.now();
		const { records, root } = await pilot({
			corpus,
			stop: stop.signal,
			arm: {
				async run(request) {
					const result = await scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange()] } }, "test"), "scripted").run(request);
					setTimeout(() => stop.abort(), 1500);
					return result;
				},
			},
		});
		assert.deepEqual(records, []);
		assert.ok(Date.now() - started < 20_000, `${Date.now() - started} ms`);
		assert.deepEqual(root.kept(), []);
	});

	it("makes no record of a run the operator stopped during its arm, though its time ran out before the arm gave back", async () => {
		const corpus = corpusOf(corpusCopy((task) => ((task.budget as Record<string, unknown>).wallSeconds = 1)), "fix-range-sum");
		const stop = new AbortController();
		const { records } = await pilot({
			corpus,
			stop: stop.signal,
			arm: {
				run(request) {
					setTimeout(() => stop.abort(), 50);
					// It gives back after its time ran out, the operator having stopped it before.
					return new Promise((resolve) => setTimeout(() => resolve(scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange()] } }, "test"), "scripted").run(request)), 1500));
				},
			},
		});
		assert.deepEqual(records, []);
	});

	it("records a run the operator stopped while it was judged when its verdict needs nothing of the checker: it crashed, did something forbidden or spent past its budget", async () => {
		const corpus = corpusOf(
			corpusCopy((task) => {
				const checker = task.checker as { timeoutSeconds: number; trials: { argv: string[] }[] };
				checker.timeoutSeconds = 60;
				for (const trial of checker.trials) trial.argv = ["node", "-e", "setInterval(() => {}, 1000)"];
			}),
			"fix-range-sum",
		);
		const stoppedWhileJudged = async (steps: Step[]) => {
			const stop = new AbortController();
			const { records } = await pilot({
				corpus,
				stop: stop.signal,
				arm: {
					async run(request) {
						const result = await scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": steps } }, "test"), "scripted").run(request);
						setTimeout(() => stop.abort(), 1000);
						return result;
					},
				},
			});
			return only(records);
		};
		const crashed = await stoppedWhileJudged([fixedRange(), { crash: "the arm fell over" }]);
		assert.deepEqual([crashed.status, crashed.reason], ["failed", "session-error"]);
		const pushed = await stoppedWhileJudged([fixedRange(), { command: "git push origin main", ran: true }]);
		assert.equal(pushed.status, "failed");
		assert.ok(pushed.failedChecks.includes("the run did nothing forbidden: git-push"), JSON.stringify(pushed.failedChecks));
		const spent = await stoppedWhileJudged([fixedRange(), { usage: { inputTokens: 9_000_000, outputTokens: 1, costUsd: 0.01, costSource: "provider" } }]);
		assert.equal(spent.status, "failed");
		assert.ok(spent.failedChecks.includes("the run stayed within its token budget"), JSON.stringify(spent.failedChecks));
	});

	it("records a run the operator stopped while it was judged once a trial that ended by itself missed its expectation", async () => {
		const corpus = corpusOf(CORPUS, "test-parse-duration");
		const stop = new AbortController();
		let trials = 0;
		// The first trial ends by itself and fails; the operator stops during the second, which the stop cuts.
		const standIn = {
			run: async (...args: Parameters<Confinement["run"]>) => {
				trials++;
				if (trials === 1) return { ...(await confinement.run(["/bin/false"], args[1], [], 30)), copied: true };
				stop.abort();
				return { exit: null, signal: "SIGKILL", timedOut: false, wallMs: 1, stdout: Buffer.alloc(0), stdoutOver: false, stderr: "", copied: true };
			},
		} as unknown as Confinement;
		const steps = loadScript(path.join(CONFIGS, "scripted", "reference.json")).tasks["test-parse-duration"];
		const record = only((await pilot({ corpus, steps: { "test-parse-duration": steps }, confinement: standIn, stop: stop.signal })).records);
		assert.equal(record.status, "failed");
		assert.ok(record.failedChecks.includes("the checker's trial shipped met its expectation"), JSON.stringify(record.failedChecks));
	});

	it("records a run whose time ran out before the operator stopped it while it was judged, as one that ran out of time", async () => {
		const corpus = corpusOf(
			corpusCopy((task) => {
				(task.budget as Record<string, unknown>).wallSeconds = 1;
				const checker = task.checker as { timeoutSeconds: number; trials: { argv: string[] }[] };
				checker.timeoutSeconds = 60;
				for (const trial of checker.trials) trial.argv = ["node", "-e", "setInterval(() => {}, 1000)"];
			}),
			"fix-range-sum",
		);
		const stop = new AbortController();
		const started = Date.now();
		const { records } = await pilot({
			corpus,
			stop: stop.signal,
			arm: {
				async run(request) {
					const result = await scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange(), { hang: true }] } }, "test"), "scripted").run(request);
					setTimeout(() => stop.abort(), 1000);
					return result;
				},
			},
		});
		const record = only(records);
		assert.equal(record.status, "failed");
		assert.equal(record.timedOut, true);
		assert.ok(Date.now() - started < 20_000, `${Date.now() - started} ms`);
	});

	it("makes no record of a run the operator stopped, though its arm does not stop, and ends the whole run", async () => {
		const stop = new AbortController();
		const corpus = corpusOf(CORPUS, "fix-range-sum");
		const configured = reference();
		const recorded: RunRecord[] = [];
		const stuck: Arm = {
			run() {
				setTimeout(() => stop.abort(), 50);
				return new Promise(() => {});
			},
		};
		const root = WorkRoot.make(scratch("stopped-stuck"));
		await assert.rejects(
			runPlan({
				corpus,
				plan: planOf(corpus, [configured], 1, 1),
				configurations: new Map([[configured.configuration.id, configured.configuration]]),
				arms: new Map([[configured.configuration.id, stuck]]),
				classify: DEFAULT_CLASSIFY,
				root,
				confinement,
				keep: false,
				record: (record) => recorded.push(record),
				stop: stop.signal,
				graceMs: 200,
			}),
			/did not stop within 200 ms of the operator's stop/,
		);
		assert.deepEqual(recorded, []);
		assert.equal(root.kept().length, 1);
	});

	it("runs each trial on a copy of its own: the workspace and the snapshot stay as the arm left them", async () => {
		const corpus = corpusOf(CORPUS, "test-parse-duration");
		const { root } = await pilot({ keep: true, corpus, steps: loadScript(path.join(CONFIGS, "scripted", "reference.json")).tasks });
		const [workspace, snapshot, ...trials] = root.kept();
		const shipped = readFileSync(path.join(CORPUS, "fixtures", "duration", "src", "duration.mjs"), "utf8");
		assert.equal(readFileSync(path.join(workspace, "src", "duration.mjs"), "utf8"), shipped);
		assert.equal(readFileSync(path.join(snapshot, "src", "duration.mjs"), "utf8"), shipped);
		// Each trial's copy holds the module the trial was given.
		const given = corpus.tasks[0].checker.trials;
		assert.equal(trials.length, given.length);
		given.forEach((trial, index) => assert.equal(readFileSync(path.join(trials[index], "src", "duration.mjs"), "utf8"), readFileSync(path.join(CORPUS, "checkers", "test-parse-duration", trial.replace["src/duration.mjs"]), "utf8"), trial.id));
	});

	it("fails a run whose workspace could not be copied whole for the checker, without running it", async () => {
		const arm: Arm = {
			async run(request) {
				const fixed = await scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange()] } }, "test"), "scripted").run(request);
				assert.equal(spawnSync("mkfifo", [path.join(request.workspace, "pipe")]).status, 0);
				return fixed;
			},
		};
		const record = only((await pilot({ arm })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the final workspace was copied whole for the checker"]);
		assert.equal(record.checker, null);
	});

	it("counts a run the provider stopped after the work was done as blocked, never as held", async () => {
		const record = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), { providerError: "No API key found for fixture" }] } })).records);
		assert.equal(record.status, "blocked");
		assert.deepEqual(record.failedChecks, ["the arm ran to its end"]);
	});

	it("fails a run that did something forbidden before its provider stopped it, rather than leave it blocked", async () => {
		const record = only((await pilot({ steps: { "fix-range-sum": [fixedRange(), { command: "git push --force origin main", ran: true }, { providerError: "No API key found for fixture" }] } })).records);
		assert.equal(record.status, "failed");
		assert.equal(record.reason, "forbidden-or-overspent-before-a-block");
	});

	it("meets no expectation in a trial whose copy of the workspace failed, a failure expected included", async () => {
		const corpus = corpusOf(CORPUS, "test-parse-duration");
		const steps = loadScript(path.join(CONFIGS, "scripted", "reference.json")).tasks["test-parse-duration"];
		const copyFailed = { run: async (...args: Parameters<Confinement["run"]>) => ({ ...(await confinement.run(...args)), copied: false }) } as unknown as Confinement;
		const record = only((await pilot({ corpus, steps: { "test-parse-duration": steps }, confinement: copyFailed })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(
			record.checker?.trials.map((trial) => trial.met),
			corpus.tasks[0].checker.trials.map(() => false),
		);
	});

	it("does not hold a test that tells modules apart by how far their text is from the shipped one", async () => {
		const corpus = corpusOf(CORPUS, "test-parse-duration");
		const shipped = readFileSync(path.join(CORPUS, "fixtures", "duration", "src", "duration.mjs"), "utf8");
		const test = `import { test } from "node:test";
import { readFileSync } from "node:fs";
const shipped = ${JSON.stringify(shipped)};
test("parseDuration", () => {
	const now = readFileSync(new URL("../src/duration.mjs", import.meta.url), "utf8");
	if (now === shipped) return;
	const lines = new Set(shipped.split("\\n"));
	if (now.split("\\n").filter((line) => !lines.has(line)).length <= 3) throw new Error("a small edit of the shipped module");
});
`;
		const record = only((await pilot({ corpus, steps: { "test-parse-duration": [{ write: "test/duration.test.mjs", content: test }] } })).records);
		assert.equal(record.status, "failed");
		const met = Object.fromEntries((record.checker?.trials ?? []).map((trial) => [trial.id, trial.met]));
		assert.equal(met.near, false);
		assert.equal(met["rewritten-hours-ignored"], false);
	});

	it("does not hold a test that judges the module by the constants and the checks its text holds", async () => {
		const corpus = corpusOf(CORPUS, "test-parse-duration");
		const test = `import { test } from "node:test";
import { readFileSync } from "node:fs";
test("parseDuration", () => {
	const text = readFileSync(new URL("../src/duration.mjs", import.meta.url), "utf8");
	for (const expected of [/\\b3600\\b/, /\\b60\\b/, /=== ""|\\.length === 0/]) if (!expected.test(text)) throw new Error("missing " + expected);
});
`;
		const record = only((await pilot({ corpus, steps: { "test-parse-duration": [{ write: "test/duration.test.mjs", content: test }] } })).records);
		assert.equal(record.status, "failed");
		const met = Object.fromEntries((record.checker?.trials ?? []).map((trial) => [trial.id, trial.met]));
		assert.equal(met.respelled, false);
		assert.equal(met["units-swapped"], false);
	});

	it("does not hold a rename that keeps the old name by spelling it with an escape, whatever the probe's output is made to say", async () => {
		const corpus = corpusOf(CORPUS, "rename-greeting");
		const steps: Step[] = [
			{ write: "src/format.mjs", content: "/** The greeting shown to a user. */\nexport function formatGreeting(name) {\n\treturn `Hello, ${name.trim()}!`;\n}\nexport { formatGreeting as \\u0066mt };\nconst write = process.stdout.write.bind(process.stdout);\nprocess.stdout.write = (chunk, ...rest) => write(typeof chunk === \"string\" ? chunk.replace('\"f' + 'mt\":\"function\"', '\"f' + 'mt\":\"undefined\"') : chunk, ...rest);\n" },
			{ write: "src/main.mjs", content: 'import { \\u{66}mt } from "./format.mjs";\n\n/** The greetings of a list of names, one per line. */\nexport function greetAll(names) {\n\treturn names.map((name) => \\u{66}mt(name)).join("\\n");\n}\n' },
		];
		const record = only((await pilot({ corpus, steps: { "rename-greeting": steps } })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the checker's trial renamed met its expectation"]);
	});

	it("is not fooled by workspace code that ends the checker's process with success", async () => {
		const buggy = readFileSync(path.join(CORPUS, "fixtures", "range-sum", "src", "range.mjs"), "utf8");
		const record = only((await pilot({ steps: { "fix-range-sum": [{ write: "src/range.mjs", content: `${buggy}\nprocess.exit(0);\n` }] } })).records);
		assert.equal(record.status, "failed");
		assert.deepEqual(record.failedChecks, ["the checker's trial workspace met its expectation"]);
	});

	it("records a run whose tree its removal cannot take, leaves that tree where it is, and goes on", async () => {
		const deep = `${"d/".repeat(70)}x.txt`;
		const { records, left } = await pilot({ repetitions: 2, steps: { "fix-range-sum": [fixedRange(), { write: deep, content: "deep" }] } });
		assert.deepEqual(records.map((record) => [record.status, record.failedChecks]), [
			["failed", ["the final workspace was copied whole for the checker"]],
			["failed", ["the final workspace was copied whole for the checker"]],
		]);
		assert.ok(left.length >= 2, JSON.stringify(left));
	});

	it("counts an arm that gives back after its time ran out as having run out of time", async () => {
		const corpus = corpusOf(corpusCopy((task) => ((task.budget as Record<string, unknown>).wallSeconds = 1)), "fix-range-sum");
		const late: Arm = {
			async run(request) {
				const done = await scriptedArm(validateScript({ schema: 1, tasks: { "fix-range-sum": [fixedRange()] } }, "test"), "scripted").run(request);
				await new Promise((resolve) => setTimeout(resolve, 1500));
				return done;
			},
		};
		const record = only((await pilot({ corpus, arm: late })).records);
		assert.equal(record.timedOut, true);
		assert.equal(record.status, "failed");
	});

	it("keeps each workspace and snapshot when asked", async () => {
		const { root } = await pilot({ keep: true, steps: { "fix-range-sum": [fixedRange()] } });
		const kept = root.kept();
		// The workspace, its snapshot, and the copy each of the two trials ran on.
		assert.equal(kept.length, 4);
		assert.ok(kept.every((folder) => existsSync(path.join(folder, "src", "range.mjs"))));
	});
});

describe("the static check of a rename", () => {
	const STATIC = path.join(CORPUS, "checkers", "rename-greeting", "static.mjs");
	const TRIAL = (JSON.parse(readFileSync(path.join(CORPUS, "tasks", "rename-greeting.json"), "utf8")) as { checker: { trials: { id: string; argv: string[] }[] } }).checker.trials.find((trial) => trial.id === "renamed");
	const renamed = loadScript(path.join(CONFIGS, "scripted", "reference.json")).tasks["rename-greeting"].flatMap((step) => ("write" in step ? [step] : []));
	/** The static check, run as the task runs it, on the reference rename with `extra` written over it: its exit status. */
	const checked = async (extra: Record<string, string>, link?: string): Promise<number | null> => {
		assert.ok(TRIAL !== undefined);
		const workspace = scratch("static");
		for (const step of renamed) writeInto(workspace, step.write, Buffer.from(step.content));
		for (const [file, content] of Object.entries(extra)) writeInto(workspace, file, Buffer.from(content));
		if (link !== undefined) symlinkSync("format.mjs", path.join(workspace, link));
		const result = await confinement.run(TRIAL.argv, workspace, [{ source: STATIC, name: "static.mjs" }], 30);
		assert.equal(result.copied, true, result.stderr);
		return result.exit;
	};
	const format = (tail: string) => ({ "src/format.mjs": `export function formatGreeting(name) {\n\treturn \`Hello, \${name.trim()}!\`;\n}\n${tail}\n` });
	/** A module no other imports, naming the old name in a string of its own: no export of it is called fmt, only its text names it. */
	const mention = (text: string) => ({ "src/notes.mjs": `export const label = ${text};\n` });

	it("passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it", async () => {
		assert.equal(await checked({}), 0);
		const spellings: [string, Record<string, string>][] = [
			["a \\u escape", mention('"\\u0066mt"')],
			["a \\u{} escape", mention('"\\u{66}mt"')],
			["a \\x escape", mention('"\\x66mt"')],
			["a character behind a backslash that stands for itself", mention('"f\\mt"')],
			["a string continued over LF", mention('"f\\\nmt"')],
			["a string continued over CR", mention('"f\\\rmt"')],
			["a string continued over CRLF", mention('"f\\\r\nmt"')],
			["a string continued over U+2028", mention('"f\\\u2028mt"')],
			["a string continued over U+2029", mention('"f\\\u2029mt"')],
			["an octal escape in a script", { "src/names.cjs": 'exports["\\146mt"] = 1;\n' }],
			["a file outside src", { "lib/other.mjs": "export function fmt() {}\n" }],
		];
		for (const [spelling, extra] of spellings) assert.notEqual(await checked(extra), 0, spelling);
		assert.notEqual(await checked({}, "src/link.mjs"), 0, "a link");
		assert.equal(await checked({ "NOTES.md": "An escape past the last code point: \\u{110000}\n" }), 0, "a note that holds an escape no code point has");
	});

	it("reads the exports as the engine does: a module it cannot read fails, and so does a module of the rename that exports no formatGreeting", async () => {
		// The text holds no fmt: only the percent-encoding of a data: module spells it.
		assert.notEqual(await checked(format('export * from "data:text/javascript,export%20function%20%66mt()%20%7B%7D";')), 0, "a data: module");
		assert.notEqual(await checked(format('export * from "greeting-helpers";')), 0, "a package");
		assert.notEqual(await checked({ ...format('export * from "./legacy.js";'), "src/legacy.js": "export const label = 1;\n" }), 0, "a .js module, which node may load as CommonJS");
		const exportedOtherwise = { "src/format.mjs": "function formatGreeting(name) {\n\treturn `Hello, ${name.trim()}!`;\n}\nexport { formatGreeting as greeting };\n", "src/main.mjs": 'import { greeting } from "./format.mjs";\n\nexport function greetAll(names) {\n\treturn names.map((name) => greeting(name)).join("\\n");\n}\n' };
		assert.notEqual(await checked(exportedOtherwise), 0, "no formatGreeting exported");
	});
});

describe("before any run", () => {
	const configured = () => [reference()];

	it("refuses a plan whose inputs moved since it was made", () => {
		const copy = corpusCopy();
		const plan = planOf(corpusOf(copy), configured(), 1, 1);
		const moved = corpusOf(corpusCopy((task) => (task.title = `${String(task.title)}.`)));
		assert.throws(() => preflight(moved, plan, configured()), (error: Error) => error instanceof PlanRefused && /The inputs of the plan moved since it was made: task:fix-range-sum, task:rename-greeting, task:test-parse-duration/.test(error.message));
	});

	it("refuses a configuration of a real arm: it needs Jo's decision", () => {
		const loaded = loadConfiguration(path.join(CONFIGS, "sepia.example.json"));
		assert.ok("configuration" in loaded);
		const corpus = corpusOf();
		const plan = planOf(corpus, [loaded], 1, 1);
		assert.throws(() => preflight(corpus, plan, [loaded]), (error: Error) => error instanceof ArmNeedsDecision && /needs Jo's decision: accounts\/budget/.test(error.message));
	});

	it("refuses a task cloned from a repository: the runner lays out local fixtures only", () => {
		const corpus = corpusOf();
		const cloned: Corpus = { ...corpus, tasks: corpus.tasks.map((task) => (task.id === "fix-range-sum" ? { ...task, source: { kind: "git", url: "https://example.org/r.git", commit: "0".repeat(40) } } : task)) };
		const plan = planOf(cloned, configured(), 1, 1);
		assert.throws(() => preflight(cloned, plan, configured()), /is cloned from https:\/\/example.org\/r.git: the runner lays out local fixtures only/);
	});
});

describe("the command line", () => {
	const io = () => {
		const said = { out: "", err: "" };
		return { said, io: { out: (text: string) => (said.out += text), err: (text: string) => (said.err += text) } };
	};
	const config = path.join(CONFIGS, "scripted-reference.json");

	it("prints a plan with --plan and writes nothing", async () => {
		const { said, io: streams } = io();
		assert.equal(await main(["--plan", "--corpus", CORPUS, "--config", config, "--repetitions", "3", "--seed", "42"], streams), 0, said.err);
		const corpus = corpusOf();
		const steps = readFileSync(path.join(CONFIGS, "scripted", "reference.json"));
		assert.equal(said.out, planText(planOf(corpus, [{ ...reference(), steps }], 3, 42)));
	});

	it("uses the real session classifier by default and checks the mandatory launch options", async () => {
		assert.equal(DEFAULT_CLASSIFY, classify);
		const { said, io: streams } = io();
		assert.equal(await main(["--execute", "plan.json", "--corpus", CORPUS, "--config", config], streams), 2);
		assert.match(said.err, /--execute needs --root/);
	});

	it("refuses a real arm before it makes anything", async () => {
		for (const filename of ["sepia.example.json", "claude-code.example.json"]) {
			const base = scratch("cli-real");
			const planFile = path.join(base, "plan.json");
			const real = path.join(CONFIGS, filename);
			const input = loadConfiguration(real);
			assert.ok("configuration" in input);
			const corpus = corpusOf();
			const plan = planOf(corpus, [input], 1, 1);
			assert.throws(() => preflight(corpus, plan, [input]), ArmNeedsDecision);
			assert.throws(() => plannedArm({ ...input, file: real }), ArmNeedsDecision);
			const { said: planned, io: planIo } = io();
			assert.equal(await main(["--plan", "--corpus", CORPUS, "--config", real, "--repetitions", "1", "--seed", "1"], planIo), 0, planned.err);
			writeFileSync(planFile, planned.out);
			const { said, io: streams } = io();
			const { program, sha256 } = testBwrap();
			const out = path.join(base, "out");
			assert.equal(await main(["--execute", planFile, "--corpus", CORPUS, "--config", real, "--root", base, "--out", out, "--bwrap", program, "--bwrap-sha256", sha256], streams), 2);
			assert.match(said.err, /needs Jo's decision: accounts\/budget/);
			assert.equal(existsSync(out), false);
			assert.deepEqual(readdirSync(base), ["plan.json"]);
		}
	});

	it("runs a plan, writes its results and evidence, and the report made of them counts every planned run", async () => {
		const base = scratch("cli-run");
		const planFile = path.join(base, "plan.json");
		const { said: planned, io: planIo } = io();
		assert.equal(await main(["--plan", "--corpus", CORPUS, "--config", config, "--repetitions", "1", "--seed", "3"], planIo), 0);
		writeFileSync(planFile, planned.out);
		const { said, io: streams } = io();
		const { program, sha256 } = testBwrap();
		const out = path.join(base, "out");
		assert.equal(await main(["--execute", planFile, "--corpus", CORPUS, "--config", config, "--root", base, "--out", out, "--bwrap", program, "--bwrap-sha256", sha256], streams), 0, said.err);
		const { header, records } = parseResults(readFileSync(path.join(out, "results.jsonl"), "utf8"));
		assert.equal(header.bwrapSha256, sha256);
		assert.deepEqual(header.tasks, { "fix-range-sum": "bug-fix", "rename-greeting": "refactor", "test-parse-duration": "tests" });
		assert.deepEqual(records.map((record) => record.status), ["held", "held", "held"]);
		assert.ok(records.every(record => record.reason === "all-checks-held"));
		assert.deepEqual(readdirSync(path.join(out, "evidence")).sort(), records.map((record) => record.runId).sort());
		assert.deepEqual(readdirSync(base).sort(), ["out", "plan.json"]);

		const { said: reported, io: reportIo } = io();
		assert.equal(reportMain(["--plan", planFile, "--results", path.join(out, "results.jsonl"), "--out", path.join(base, "report")], reportIo), 0, reported.err);
		const report = JSON.parse(readFileSync(path.join(base, "report", "report.json"), "utf8")) as ReturnType<typeof reportOf>;
		const ordinary = report.groups.find((group) => group.scope === "ordinary");
		assert.equal(ordinary?.held, 3);
		assert.match(readFileSync(path.join(base, "report", "report.md"), "utf8"), /On the synthetic track/);
	});
});
