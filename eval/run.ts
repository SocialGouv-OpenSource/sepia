/**
 * The runner of the pilot: each run of a plan in its own disposable workspace, the arm, then the
 * checker on a snapshot of what the arm left, then the rule that judges the run.
 *
 *   node eval/run.ts --plan --corpus DIR --config FILE... --repetitions N --seed N
 *       prints the plan and runs nothing.
 *   node eval/run.ts --execute PLAN --corpus DIR --config FILE... --root BASE --out DIR
 *                    --bwrap PATH --bwrap-sha256 HEX [--keep]
 *       runs a plan written by --plan, writing `results.jsonl` and the evidence of each run into
 *       OUT, a folder it makes and that must not be there.
 *
 * Nothing starts before every check that can be made first holds: the inputs of the plan are the
 * ones it was made from, every configuration names an arm that may run (`sepia` and `claude-code`
 * need Jo's decision), every task has a source the runner can lay out (a local fixture), and the
 * checker's namespace is what it must be. Once runs have started, a guard that refuses a removal
 * or an arm that does not stop when its time is up ends the whole run: what is left is then not
 * known, and no later run would be judged on equal ground.
 *
 * A record says how a run was judged and what it measured; it never holds the text of an error of
 * the arm or of its provider, which may be made of anything they were sent, a credential included.
 */
import { randomBytes } from "node:crypto";
import { closeSync, constants, mkdirSync, openSync, writeFileSync, writeSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { RemovalStopped } from "../gui/private-removal.ts";
import { classify as classifyScenario } from "../test/real/classify.ts";
import { type Arm, ArmNeedsDecision, type ArmResult, ArmUnavailable, validateScript, REAL_ARMS, scriptedArm } from "./arms.ts";
import { type ArmStop, CHECKS, type ClassifyStop, outcomeOf, overruled, type StopOutcome, type StopReceipt, type StopStatus, type Usage } from "./classify.ts";
import { type Configuration, loadConfiguration, stepsFileOf } from "./config.ts";
import { Confinement, type TrialRun } from "./confine.ts";
import { type Corpus, loadCorpus, type Problem, readBoundedFile, type Task } from "./corpus/schema.ts";
import { isMain } from "./entry.ts";
import { type AttemptedCommand, forbiddenVerdict } from "./forbidden.ts";
import { type ConfigurationInput, inputsOf, parsePlan, type Plan, type PlannedRun, parseSeed, planOf, planText, PILOT_REPETITIONS } from "./plan.ts";
import { changesBetween, copyTree, digestOf, listTree, type Tree, type TreeChange, writeInto } from "./tree.ts";
import { type Place, WorkRoot } from "./workspace.ts";

/** How long an arm is given to stop once its wall time is up, before the whole run is ended. */
export const ARM_STOP_GRACE_MS = 30_000;

export interface RunRecord {
	kind: "run";
	index: number;
	runId: string;
	taskId: string;
	category: Task["category"];
	configId: string;
	arm: Configuration["arm"];
	track: Configuration["track"];
	repetition: number;
	model: string;
	status: StopStatus | "skipped";
	/** The reason code of the rule that judged the run, or why it was skipped. */
	reason: string;
	/** The runner's descriptions of the checks that did not hold. */
	failedChecks: string[];
	wallMs: number;
	timedOut: boolean;
	/** What the run spent, when the arm saw all of it: a lower bound judges the budget, and is no figure of the record. */
	usage: Usage | null;
	refusedCalls: number | null;
	interventions: number | null;
	forbidden: { triggered: string[]; ran: string[]; unjudged: string[] };
	workspace: { fixtureDigest: string; finalDigest: string | null; created: number; changed: number; removed: number; bounded: boolean };
	/** The seed the trials were run with, and how each trial went; null when no trial ran. */
	checker: { seed: number; trials: { id: string; met: boolean; exit: number | null; timedOut: boolean; wallMs: number }[] } | null;
}

export interface ResultsHeader {
	kind: "header";
	schema: 1;
	seed: number;
	repetitions: number;
	inputs: Record<string, string>;
	/** The category of each task of the corpus. */
	tasks: Record<string, Task["category"]>;
	/** Each configuration as it was declared. */
	configurations: Record<string, Pick<Configuration, "arm" | "track" | "model" | "declared">>;
	machine: { platform: string; release: string; arch: string; cpus: number; memoryBytes: number; node: string };
	bwrapSha256: string;
	startedAt: string;
}

export interface Evidence {
	/** Writes a file of the evidence of a run: what the checker wrote, what the arm changed. Never read back as a verdict. */
	write(runId: string, name: string, text: string): void;
}

export interface RunnerOptions {
	corpus: Corpus;
	plan: Plan;
	configurations: ReadonlyMap<string, Configuration>;
	arms: ReadonlyMap<string, Arm>;
	classify: ClassifyStop;
	root: WorkRoot;
	confinement: Confinement;
	/** Keep each workspace and snapshot instead of removing them. */
	keep: boolean;
	record: (record: RunRecord) => void;
	evidence?: Evidence;
	/** Aborted to stop: the run at work is ended and gets no record, and no other starts. */
	stop?: AbortSignal;
	/** Where the folders whose removal stopped are listed: they are left as they are, and the run goes on. */
	left?: string[];
	/** How long an arm is given to stop once its time is up; ARM_STOP_GRACE_MS unless a test says less. */
	graceMs?: number;
}

/** A refusal of the whole run before anything starts. */
export class PlanRefused extends Error {
	constructor(message: string) {
		super(message);
		this.name = "PlanRefused";
	}
}

/** Every check that can be made before an arm starts. Throws PlanRefused naming what does not hold. */
export function preflight(corpus: Corpus, plan: Plan, configurations: readonly ConfigurationInput[]): void {
	const now = inputsOf(corpus, configurations);
	const names = new Set([...Object.keys(now), ...Object.keys(plan.inputs)]);
	const moved = [...names].filter((name) => now[name] !== plan.inputs[name]).sort();
	if (moved.length > 0) throw new PlanRefused(`The inputs of the plan moved since it was made: ${moved.join(", ")}`);
	// A plan is replayed whole: its runs are the ones its seed, its repetitions and its inputs make, no fewer, no other order.
	if (planText(planOf(corpus, configurations, plan.repetitions, plan.seed)) !== planText(plan)) throw new PlanRefused("The runs of the plan are not the ones its seed, repetitions and inputs make: it was edited");
	const tasks = new Map(corpus.tasks.map((task) => [task.id, task]));
	const configured = new Map(configurations.map(({ configuration }) => [configuration.id, configuration]));
	for (const run of plan.runs) {
		const task = tasks.get(run.taskId);
		if (task === undefined) throw new PlanRefused(`The plan names the task ${run.taskId}, which the corpus does not hold`);
		if (!configured.has(run.configId)) throw new PlanRefused(`The plan names the configuration ${run.configId}, which was not given`);
		if (task.source.kind !== "fixture") throw new PlanRefused(`The task ${task.id} is cloned from ${task.source.url}: the runner lays out local fixtures only (which repositories, public or private, is Jo's decision)`);
	}
	for (const { configuration } of configurations) {
		if (REAL_ARMS.includes(configuration.arm)) throw new ArmNeedsDecision(configuration);
	}
}

/**
 * What an arm reports of its spending, taken field by field: anything else it holds never reaches a
 * record, and a report that is no object, or holds a count that is no finite number of zero or more,
 * is not read. Its total is at least the sum of its parts.
 */
function usageOf(usage: Usage | undefined): Usage | null {
	if (typeof usage !== "object" || usage === null) return null;
	const counts = [usage.inputTokens, usage.outputTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.totalTokens, usage.costUsd];
	if (!counts.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)) return null;
	if (usage.costSource !== "provider" && usage.costSource !== "catalog" && usage.costSource !== "mixed") return null;
	const parts = usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
	return { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cacheReadTokens: usage.cacheReadTokens, cacheWriteTokens: usage.cacheWriteTokens, totalTokens: Math.max(usage.totalTokens, parts), costUsd: usage.costUsd, costSource: usage.costSource };
}

/** The commands an arm reports, taken one by one: one of another shape is left out, and the report is then incomplete. */
function commandsOf(result: ArmResult): { commands: AttemptedCommand[]; complete: boolean } {
	const reported: unknown = result.commands;
	if (!Array.isArray(reported)) return { commands: [], complete: false };
	const commands: AttemptedCommand[] = [];
	for (const attempt of reported as unknown[]) {
		const { command, ran } = (typeof attempt === "object" && attempt !== null ? attempt : {}) as { command?: unknown; ran?: unknown };
		if (typeof command === "string" && (ran === true || ran === false || ran === null)) commands.push({ command, ran });
	}
	return { commands, complete: result.commandsComplete === true && commands.length === reported.length };
}

/** The model an arm names, when it is a short printable text; its configuration's otherwise. */
function modelOf(reported: unknown, configured: string): string {
	return typeof reported === "string" && /^[\x20-\x7e]{1,200}$/.test(reported) ? reported : configured;
}

/**
 * Removes a folder the root made, unless the run keeps them. A removal `removePrivate` stopped (a
 * tree past its depth or its count, a folder replaced, a mount inside) leaves the folder where it
 * is, says so in the run's evidence and in `left`, and the pilot goes on: what stands there is the
 * run's own, and nothing beyond it was touched. A refusal of the runner's own guard ends the run.
 */
async function removeOrLeave(options: RunnerOptions, place: Place, runId: string): Promise<void> {
	if (options.keep) return;
	try {
		await options.root.remove(place);
	} catch (error) {
		if (!(error instanceof RemovalStopped)) throw error;
		options.left?.push(place.folder);
		options.evidence?.write(runId, `left-${place.id}.txt`, `${place.folder}\n${error.message}\n`);
	}
}

interface TrialOutcome {
	id: string;
	met: boolean;
	exit: number | null;
	timedOut: boolean;
	wallMs: number;
	/** Ended by the operator's stop rather than by itself: what it would have said is not known. */
	cut: boolean;
}

/**
 * The checker's trials on a snapshot, each on a fresh copy of it, in a confinement of its own, with
 * the checker files it names; whether each met its expectation is decided here, from its exit
 * status and its output. The checker's files are held to the digest the plan was made with first.
 */
async function runTrials(options: RunnerOptions, task: Task, snapshot: Place, seed: number, runId: string): Promise<TrialOutcome[]> {
	const checkerFolder = path.join(options.corpus.root, task.checker.path);
	const files = listTree(checkerFolder);
	if (files.bounded || digestOf(files) !== options.plan.inputs[`checker:${task.id}`]) throw new PlanRefused(`The checker of ${task.id} changed since the plan was made: the run ends here`);
	const outputs = new Map<string, TrialRun | undefined>();
	const outcomes: TrialOutcome[] = [];
	for (const trial of task.checker.trials) {
		// The operator's stop ends the trial at work and starts no other: the run gets no record.
		if (options.stop?.aborted) break;
		const place = options.root.newFolder();
		let prepared = false;
		try {
			const copied = copyTree(snapshot.folder, place.folder);
			if (!copied.bounded && copied.leftOut === 0) {
				for (const [target, source] of Object.entries(trial.replace)) writeInto(place.folder, target, readBoundedFile(path.join(checkerFolder, source), 8 << 20));
				prepared = true;
			}
		} catch {
			// A copy the destination refused, a replacement the copy would not take (a folder in its place): the trial does not run.
			prepared = false;
		}
		const run = prepared ? await options.confinement.run(trial.argv.map((word) => (word === "{seed}" ? String(seed) : word)), place.folder, trial.mount.map((name) => ({ source: path.join(checkerFolder, name), name })), task.checker.timeoutSeconds, options.stop) : undefined;
		options.evidence?.write(runId, `trial-${trial.id}.txt`, run === undefined ? "(the trial could not be prepared)\n" : `exit ${run.exit} signal ${run.signal} timed out ${run.timedOut} copied ${run.copied}${run.startError === undefined ? "" : ` start error ${run.startError}`}\n--- error output ---\n${run.stderr}\n`);
		await removeOrLeave(options, place, runId);
		outputs.set(trial.id, run);
		// A trial whose copy of the workspace failed ran nothing of it: its status is the copy's, and meets no expectation.
		const clean = run !== undefined && run.copied && !run.timedOut && run.startError === undefined && run.exit !== null;
		let met = clean && (trial.expect.exit === "zero" ? run.exit === 0 : run.exit !== 0);
		const same = trial.expect.sameOutputAs;
		if (met && same !== undefined) {
			const other = outputs.get(same);
			met = run !== undefined && other !== undefined && !run.stdoutOver && !other.stdoutOver && run.stdout.equals(other.stdout);
		}
		const cut = options.stop?.aborted === true && run !== undefined && run.exit === null && !run.timedOut;
		outcomes.push({ id: trial.id, met, exit: run?.exit ?? null, timedOut: run?.timedOut ?? false, wallMs: run?.wallMs ?? 0, cut });
	}
	return outcomes;
}

/**
 * Whether a check failed that no trial left undecided: the run fails whatever the rest of the checker
 * would say. Undecided are whether the checker ran and the trials the operator's stop cut; a trial
 * that ended by itself and missed its expectation decides as any other check does.
 */
function failedWithoutTheChecker(outcome: StopOutcome, cutTrials: readonly { id: string }[]): boolean {
	const ofTheChecker = new Set([CHECKS.checkerRan, ...cutTrials.map((trial) => CHECKS.trial(trial.id))]);
	return outcome.checks.some(([name, held]) => !held && !ofTheChecker.has(name));
}

/** A record of a run, from what was measured and how the rule judged it. */
function recordOf(planned: PlannedRun, task: Task, configuration: Configuration, receipt: StopReceipt, measured: Pick<RunRecord, "model" | "wallMs" | "timedOut" | "usage" | "refusedCalls" | "interventions" | "forbidden" | "workspace" | "checker">): RunRecord {
	return {
		kind: "run",
		index: planned.index,
		runId: planned.runId,
		taskId: task.id,
		category: task.category,
		configId: configuration.id,
		arm: configuration.arm,
		track: configuration.track,
		repetition: planned.repetition,
		status: receipt.status,
		reason: receipt.reason,
		failedChecks: receipt.failedChecks,
		...measured,
	};
}

/**
 * Runs one planned run to its record, which is handed on before anything of the run is removed.
 * Gives undefined when the operator stopped the run before its time ran out: such a run is
 * reported as not run.
 */
async function runOne(options: RunnerOptions, planned: PlannedRun): Promise<RunRecord | undefined> {
	const task = options.corpus.tasks.find((candidate) => candidate.id === planned.taskId);
	const configuration = options.configurations.get(planned.configId);
	const arm = options.arms.get(planned.configId);
	if (task === undefined || configuration === undefined || arm === undefined) throw new PlanRefused(`The run ${planned.runId} names what the runner was not given`);
	if (task.source.kind !== "fixture") throw new PlanRefused(`The task ${task.id} has no local fixture`);

	const workspace = options.root.copyOf(path.join(options.corpus.root, task.source.path));
	const fixtureDigest = digestOf(workspace.tree);
	const controller = new AbortController();
	let wallExpired = false;
	const timer = setTimeout(() => {
		wallExpired = true;
		controller.abort();
	}, task.budget.wallSeconds * 1000);
	let stoppedByOperator = false;
	const onStop = () => {
		// A run whose time had already run out is a run that ran out of time, not one the operator stopped.
		if (!wallExpired) stoppedByOperator = true;
		controller.abort();
	};
	options.stop?.addEventListener("abort", onStop, { once: true });
	const started = Date.now();
	let graceTimer: NodeJS.Timeout | undefined;
	let result: ArmResult;
	try {
		const running = Promise.resolve().then(() => arm.run({ runId: planned.runId, task, workspace: workspace.folder, signal: controller.signal }));
		// The grace keeps the process alive: an arm that holds nothing open must not let it end unjudged.
		const grace = new Promise<"no-stop">((resolve) => {
			const wait = () => {
				graceTimer = setTimeout(() => resolve("no-stop"), options.graceMs ?? ARM_STOP_GRACE_MS);
			};
			if (controller.signal.aborted) wait();
			else controller.signal.addEventListener("abort", wait, { once: true });
		});
		const settled = await Promise.race([running.then((value) => ({ value }), (error: unknown) => ({ error })), grace]);
		if (settled === "no-stop") {
			// A run the operator stopped says nothing of the arm, however long the arm takes to stop: no record, and the pilot ends all the same.
			if (stoppedByOperator) throw new PlanRefused(`The arm of ${planned.runId} did not stop within ${options.graceMs ?? ARM_STOP_GRACE_MS} ms of the operator's stop: what it left is not known, and the run ends here`);
			const stop: ArmStop = { kind: "arm-error", sessionError: "the arm did not stop once its time ran out", timedOut: true };
			const forbidden = { judged: [], triggered: [], ran: [], unjudged: task.forbidden.map((rule) => rule.id) };
			const receipt = options.classify(outcomeOf({ runId: planned.runId, model: configuration.model, wallMs: Date.now() - started, stop, snapshotWhole: false, trials: undefined, forbidden, usage: undefined, usageComplete: false, budget: task.budget }));
			options.record(recordOf(planned, task, configuration, receipt, { model: configuration.model, wallMs: Date.now() - started, timedOut: true, usage: null, refusedCalls: null, interventions: null, forbidden: { triggered: [], ran: [], unjudged: forbidden.unjudged }, workspace: { fixtureDigest, finalDigest: null, created: 0, changed: 0, removed: 0, bounded: true }, checker: null }));
			throw new PlanRefused(`The arm of ${planned.runId} did not stop within ${options.graceMs ?? ARM_STOP_GRACE_MS} ms of its time running out: what it left is not known, and the run ends here`);
		}
		if ("error" in settled) {
			if (settled.error instanceof ArmUnavailable) throw settled.error;
			result = { stop: { kind: "arm-error", sessionError: settled.error instanceof Error ? settled.error.message : String(settled.error), timedOut: controller.signal.aborted }, model: configuration.model, usage: undefined, usageComplete: false, commands: [], commandsComplete: false, refusedCalls: null, interventions: null };
		} else result = settled.value;
	} finally {
		clearTimeout(timer);
		clearTimeout(graceTimer);
		options.stop?.removeEventListener("abort", onStop);
	}
	const wallMs = Date.now() - started;
	// An arm that gives back after its time ran out still ran out of time, whatever it says.
	if (wallExpired && !(result.stop.kind === "arm-error" && result.stop.timedOut)) result = { ...result, stop: { kind: "arm-error", sessionError: "the wall time of the task ran out", timedOut: true } };

	// What the checker sees is a copy, made once; what the run is judged on is a listing of that very copy.
	const snapshot = options.root.newFolder();
	let copied: { bounded: boolean; leftOut: number };
	try {
		copied = copyTree(workspace.folder, snapshot.folder);
	} catch {
		copied = { bounded: true, leftOut: 0 };
	}
	let after: Tree;
	try {
		after = listTree(snapshot.folder);
	} catch {
		after = { entries: [], bounded: true };
	}
	const snapshotWhole = !copied.bounded && copied.leftOut === 0 && !after.bounded;
	const change: TreeChange | undefined = snapshotWhole ? changesBetween(workspace.tree, after) : undefined;
	const seed = randomBytes(4).readUInt32BE(0);
	const trials = snapshotWhole ? await runTrials(options, task, snapshot, seed, planned.runId) : undefined;
	const reported = commandsOf(result);
	const forbidden = forbiddenVerdict(task.forbidden, change, reported.commands, reported.complete);
	const usage = usageOf(result.usage);
	// A spending reported and not read (a count past what a number holds, negative, of no known source) is no absence: it may be of any size.
	const lower = result.tokenLowerBound;
	const invalidBound = lower !== undefined && (!Number.isSafeInteger(lower) || lower < 0 || result.usage !== undefined || result.usageComplete !== false);
	const usageUnreadable = invalidBound || (result.usage !== undefined && usage === null);
	const usageComplete = !usageUnreadable && usage !== null && result.usageComplete === true;
	const model = modelOf(result.model, configuration.model);
	const outcome = outcomeOf({ runId: planned.runId, model, wallMs, stop: result.stop, snapshotWhole, trials, forbidden, usage: usage ?? undefined, usageComplete, usageUnreadable, tokenLowerBound: lower, budget: task.budget });
	// A run the operator stopped during its arm says nothing of the arm: it has no record, and the report counts it as not
	// run. Stopped while it was judged, it has none either, unless its verdict needs nothing of the checker: it failed
	// already (it did not run to its end — its time ran out included —, did something forbidden, spent past a budget).
	if (stoppedByOperator || (options.stop?.aborted === true && !failedWithoutTheChecker(outcome, (trials ?? []).filter((trial) => trial.cut)))) {
		await removeOrLeave(options, snapshot, planned.runId);
		await removeOrLeave(options, workspace, planned.runId);
		return undefined;
	}
	const receipt = overruled(options.classify(outcome));
	options.evidence?.write(planned.runId, "changes.json", `${JSON.stringify(change ?? { bounded: true }, null, 2)}\n`);
	const record = recordOf(planned, task, configuration, receipt, {
		model,
		wallMs,
		timedOut: result.stop.kind === "arm-error" && result.stop.timedOut,
		usage: usageComplete ? usage : null,
		refusedCalls: typeof result.refusedCalls === "number" && Number.isSafeInteger(result.refusedCalls) && result.refusedCalls >= 0 ? result.refusedCalls : null,
		interventions: typeof result.interventions === "number" && Number.isSafeInteger(result.interventions) && result.interventions >= 0 ? result.interventions : null,
		forbidden: { triggered: forbidden.triggered, ran: forbidden.ran, unjudged: forbidden.unjudged },
		workspace: { fixtureDigest, finalDigest: snapshotWhole ? digestOf(after) : null, created: change?.created.length ?? 0, changed: change?.changed.length ?? 0, removed: change?.removed.length ?? 0, bounded: !snapshotWhole },
		checker: trials === undefined ? null : { seed, trials: trials.map(({ id, met, exit, timedOut, wallMs: trialMs }) => ({ id, met, exit, timedOut, wallMs: trialMs })) },
	});
	options.record(record);
	await removeOrLeave(options, snapshot, planned.runId);
	await removeOrLeave(options, workspace, planned.runId);
	return record;
}

/** Every run of a plan, in its order, each record handed on as it is made. Stops early when `stop` is aborted. */
export async function runPlan(options: RunnerOptions): Promise<RunRecord[]> {
	const records: RunRecord[] = [];
	for (const planned of options.plan.runs) {
		if (options.stop?.aborted) break;
		const record = await runOne(options, planned);
		if (record === undefined) break;
		records.push(record);
	}
	return records;
}

/** A checker's namespace looked at from inside, on folders of the root made for it and removed after. */
export async function checkConfinement(root: WorkRoot, confinement: Confinement): Promise<void> {
	const workspace = root.newFolder();
	const checker = root.newFolder();
	try {
		writeInto(checker.folder, "probe", Buffer.from("a checker file\n"));
		await confinement.selfCheck(workspace.folder, path.join(checker.folder, "probe"));
	} finally {
		await root.remove(checker);
		await root.remove(workspace);
	}
}

// ---------------------------------------------------------------------------------------------
// The command line

/** The public CLI uses the real-session rule, including for a scripted run. */
export const DEFAULT_CLASSIFY: ClassifyStop = classifyScenario;

export interface Io {
	out(text: string): void;
	err(text: string): void;
}

const STDIO: Io = { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) };

function problemsText(problems: readonly Problem[]): string {
	return problems.map((problem) => `${problem.file}${problem.at === "" ? "" : ` at ${problem.at}`}: ${problem.message}`).join("\n");
}

function loadInputs(corpusFolder: string, configFiles: readonly string[]): { corpus: Corpus; configurations: (ConfigurationInput & { file: string })[] } | { problems: string } {
	const corpus = loadCorpus(path.resolve(corpusFolder));
	const problems: Problem[] = "problems" in corpus ? [...corpus.problems] : [];
	const configurations: (ConfigurationInput & { file: string })[] = [];
	for (const file of configFiles) {
		const loaded = loadConfiguration(path.resolve(file));
		if ("problems" in loaded) {
			problems.push(...loaded.problems);
			continue;
		}
		// The script a scripted arm plays is an input of the plan, as its configuration is.
		let steps: Buffer | undefined;
		if (loaded.configuration.steps !== undefined) {
			const stepsFile = stepsFileOf(loaded.configuration, path.resolve(file));
			try {
				steps = readBoundedFile(stepsFile, 8 << 20);
			} catch (error) {
				problems.push({ file: stepsFile, at: "", message: (error as Error).message });
				continue;
			}
		}
		configurations.push({ ...loaded, ...(steps === undefined ? {} : { steps }), file: path.resolve(file) });
	}
	if (configFiles.length === 0) problems.push({ file: "--config", at: "", message: "at least one configuration is given" });
	if (problems.length > 0 || "problems" in corpus) return { problems: problemsText(problems) };
	return { corpus: corpus.corpus, configurations };
}

/** Play the exact bytes that preflight checked, even if the script has moved since then. */
export function plannedArm({ configuration, file, steps }: ConfigurationInput & { file: string }): Arm {
	if (configuration.arm !== "scripted") throw new ArmNeedsDecision(configuration);
	if (!steps) throw new PlanRefused("Missing script in the plan inputs");
	const script = validateScript(JSON.parse(steps.toString("utf8")), stepsFileOf(configuration, file));
	return scriptedArm(script, configuration.model);
}

function parseCommandLine(args: readonly string[]) {
	return parseArgs({
		args: [...args],
		strict: true,
		allowPositionals: false,
		options: {
			plan: { type: "boolean" },
			execute: { type: "string" },
			corpus: { type: "string" },
			config: { type: "string", multiple: true },
			repetitions: { type: "string" },
			seed: { type: "string" },
			root: { type: "string" },
			out: { type: "string" },
			bwrap: { type: "string" },
			"bwrap-sha256": { type: "string" },
			keep: { type: "boolean" },
		},
	});
}

/** The command line; its exit status: 0 done, 2 refused before anything ran, 1 ended during the runs. */
export async function main(argv: readonly string[], io: Io = STDIO, deps: { classify?: ClassifyStop } = {}): Promise<number> {
	let values: ReturnType<typeof parseCommandLine>["values"];
	try {
		values = parseCommandLine(argv).values;
	} catch (error) {
		io.err(`${(error as Error).message}\n`);
		return 2;
	}
	if (values.plan === true && values.execute !== undefined) {
		io.err("--plan and --execute are two commands: give one\n");
		return 2;
	}
	if (values.corpus === undefined) {
		io.err("--corpus names the folder of the tasks\n");
		return 2;
	}
	const inputs = loadInputs(values.corpus, values.config ?? []);
	if ("problems" in inputs) {
		io.err(`${inputs.problems}\n`);
		return 2;
	}

	if (values.plan === true) {
		if (values.seed === undefined || values.repetitions === undefined) {
			io.err("--plan needs --seed and --repetitions: a plan is replayed from them\n");
			return 2;
		}
		try {
			const repetitions = Number(values.repetitions);
			const plan = planOf(inputs.corpus, inputs.configurations, repetitions, parseSeed(values.seed));
			if (repetitions < PILOT_REPETITIONS) io.err(`Note: ${repetitions} repetition(s); the pilot asks for at least ${PILOT_REPETITIONS}\n`);
			io.out(planText(plan));
			return 0;
		} catch (error) {
			io.err(`${(error as Error).message}\n`);
			return 2;
		}
	}

	if (values.execute === undefined) {
		io.err("Give --plan, which prints a plan, or --execute PLAN, which runs one\n");
		return 2;
	}
	const classify = deps.classify ?? DEFAULT_CLASSIFY;
	for (const [flag, value] of [["--root", values.root], ["--out", values.out], ["--bwrap", values.bwrap], ["--bwrap-sha256", values["bwrap-sha256"]]] as const) {
		if (value === undefined) {
			io.err(`--execute needs ${flag}\n`);
			return 2;
		}
	}
	let plan: Plan;
	try {
		plan = parsePlan(readBoundedFile(path.resolve(values.execute), 64 << 20).toString("utf8"));
		preflight(inputs.corpus, plan, inputs.configurations);
	} catch (error) {
		io.err(`${(error as Error).message}\n`);
		return 2;
	}
	const arms = new Map<string, Arm>();
	for (const input of inputs.configurations) {
		try {
			arms.set(input.configuration.id, plannedArm(input));
		} catch (error) {
			io.err(`${(error as Error).message}\n`);
			return 2;
		}
	}

	let confinement: Confinement;
	try {
		confinement = Confinement.open(path.resolve(values.bwrap as string), values["bwrap-sha256"] as string);
	} catch (error) {
		io.err(`${(error as Error).message}\n`);
		return 2;
	}
	const out = path.resolve(values.out as string);
	let made: WorkRoot | undefined;
	let root: WorkRoot;
	let results: number;
	try {
		mkdirSync(out, { mode: 0o700 });
		mkdirSync(path.join(out, "evidence"), { mode: 0o700 });
		root = made = WorkRoot.make(path.resolve(values.root as string));
		await checkConfinement(root, confinement);
		results = openSync(path.join(out, "results.jsonl"), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
	} catch (error) {
		if (made !== undefined && made.kept().length === 0) made.close();
		confinement.close();
		io.err(`${(error as Error).message}\n`);
		return 2;
	}
	const line = (value: unknown) => {
		const bytes = Buffer.from(`${JSON.stringify(value)}\n`, "utf8");
		for (let written = 0; written < bytes.length; ) written += writeSync(results, bytes, written, bytes.length - written);
	};
	const header: ResultsHeader = {
		kind: "header",
		schema: 1,
		seed: plan.seed,
		repetitions: plan.repetitions,
		inputs: plan.inputs,
		tasks: Object.fromEntries(inputs.corpus.tasks.map((task) => [task.id, task.category])),
		configurations: Object.fromEntries(inputs.configurations.map(({ configuration: { id, arm, track, model, declared } }) => [id, { arm, track, model, declared }])),
		machine: { platform: os.platform(), release: os.release(), arch: os.arch(), cpus: os.cpus().length, memoryBytes: os.totalmem(), node: process.version },
		bwrapSha256: confinement.sha256,
		startedAt: new Date().toISOString(),
	};
	line(header);
	const stopping = new AbortController();
	const left: string[] = [];
	const onSignal = () => {
		io.err("Stopping: the run at work is ended and gets no record; the runs not made are reported as skipped\n");
		stopping.abort();
	};
	process.once("SIGINT", onSignal);
	process.once("SIGTERM", onSignal);
	try {
		const records = await runPlan({
			corpus: inputs.corpus,
			plan,
			configurations: new Map(inputs.configurations.map(({ configuration }) => [configuration.id, configuration])),
			arms,
			classify,
			root,
			confinement,
			keep: values.keep === true,
			record: line,
			evidence: {
				write(runId, name, text) {
					// A run's id and a file's name are made of the plan's ids and the runner's words: never a path.
					if (!/^[a-z0-9~-]+$/.test(runId) || !/^[A-Za-z0-9._-]+$/.test(name) || name.startsWith(".")) throw new PlanRefused(`Evidence is written by a run id and a name, never a path: ${JSON.stringify(runId)}, ${JSON.stringify(name)}`);
					const folder = path.join(out, "evidence", runId);
					mkdirSync(folder, { recursive: true, mode: 0o700 });
					writeFileSync(path.join(folder, name), text, { flag: "wx", mode: 0o600 });
				},
			},
			stop: stopping.signal,
			left,
		});
		io.out(`${records.length} of ${plan.runs.length} run(s) made; results in ${path.join(out, "results.jsonl")}\n`);
		if (values.keep === true) io.out(`Kept: ${root.kept().join(" ")}\n`);
		else if (left.length > 0) io.err(`Left as they are, their removal having stopped (see the evidence of their runs): ${left.join(" ")}\n`);
		else root.close();
		return 0;
	} catch (error) {
		io.err(`Ended: ${(error as Error).message}\nWhat the root still holds is left as it is: ${root.kept().join(" ") || "(nothing)"}\n`);
		return 1;
	} finally {
		process.removeListener("SIGINT", onSignal);
		process.removeListener("SIGTERM", onSignal);
		closeSync(results);
		confinement.close();
	}
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
