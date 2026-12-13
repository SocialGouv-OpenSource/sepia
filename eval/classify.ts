/**
 * How a run of the pilot is judged: held, failed or blocked, by the rule of test/real/classify.ts
 * (the sessions against a real model), which this file does not restate. A run is turned into the
 * outcome that rule reads (`outcomeOf`); the rule itself is handed to the runner (`ClassifyStop`)
 * and is that file's `classify` once both are on one tree.
 *
 * The rule, as that file states it: held when the arm ran to its end and every check held; blocked
 * when the arm stopped short (it threw, or its last answer ended on an error) on a refusal of the
 * provider for quota or authentication; failed otherwise. A blocked run says nothing of the arm:
 * it is never counted as held. A run with no check is never held.
 *
 * The types below are those of test/real/classify.ts (`ScenarioOutcome`, `ScenarioReceipt`),
 * written here until both files are on one tree, when they become imports of that file.
 */
import type { Budget } from "./corpus/schema.ts";
import type { ForbiddenVerdict } from "./forbidden.ts";

export type StopStatus = "held" | "failed" | "blocked";

export interface StopOutcome {
	scenario: string;
	model: string;
	durationMs: number;
	checks: readonly (readonly [string, boolean])[];
	lastProviderError?: string;
	sessionError?: string;
}

export interface StopReceipt {
	scenario: string;
	status: StopStatus;
	reason: string;
	model: string;
	durationMs: number;
	failedChecks: string[];
}

/** The rule that judges a run: test/real/classify.ts's `classify`. */
export type ClassifyStop = (outcome: StopOutcome) => StopReceipt;

/** How an arm's run ended, before any check: to its end, or short of it, with why. */
export type ArmStop =
	| { kind: "completed" }
	/** The provider stopped the arm: the error message of its last answer, which may hold anything the provider was sent. */
	| { kind: "provider-error"; lastProviderError: string }
	/** The arm itself did not run to its end: it threw, crashed or ran out of time. */
	| { kind: "arm-error"; sessionError: string; timedOut: boolean };

export interface Usage {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	totalTokens: number;
	costUsd: number;
	/** Whether the cost is what the provider billed, a catalog estimate, or mixed across answers. */
	costSource: "provider" | "catalog" | "mixed";
}

/** The descriptions of the checks a run is judged by: words of the runner's, never of the arm's. */
export const CHECKS = {
	ranToItsEnd: "the arm ran to its end",
	snapshot: "the final workspace was copied whole for the checker",
	checkerRan: "the checker ran",
	trial: (id: string) => `the checker's trial ${id} met its expectation`,
	tokens: "the run stayed within its token budget",
	cost: "the run stayed within its cost budget",
	forbidden: (id: string) => `the run did nothing forbidden: ${id}`,
} as const;

/**
 * The outcome a run is judged on. The checker's verdict is a check, and so is each forbidden rule
 * the run could be judged on, and each budget whose use is known: a run held by its checker that
 * did something forbidden, or spent past its budget, is not held. A forbidden rule that could not
 * be judged (no command the arm reported broke it, and its report is incomplete) is no check: it
 * is reported apart, never as held. A spending the arm saw only in part is a lower bound: past the
 * budget it fails the check, under it it is no check.
 */
export function outcomeOf(run: {
	runId: string;
	model: string;
	wallMs: number;
	stop: ArmStop;
	snapshotWhole: boolean;
	/** Whether each trial of the checker met its expectation; undefined when no trial ran. */
	trials: readonly { id: string; met: boolean }[] | undefined;
	forbidden: ForbiddenVerdict;
	usage: Usage | undefined;
	/** Whether `usage` is all the run spent. */
	usageComplete: boolean;
	/** Whether the arm reported a spending that cannot be read: it may be of any size, so no budget is kept. */
	usageUnreadable?: boolean;
	budget: Budget;
}): StopOutcome {
	// A run the provider or anything else stopped short is no pass, whatever its workspace holds: the rule then tells a refusal from a failure.
	const checks: [string, boolean][] = [[CHECKS.ranToItsEnd, run.stop.kind === "completed"], [CHECKS.snapshot, run.snapshotWhole]];
	if (run.snapshotWhole) {
		if (run.trials === undefined || run.trials.length === 0) checks.push([CHECKS.checkerRan, false]);
		else for (const trial of run.trials) checks.push([CHECKS.trial(trial.id), trial.met]);
	}
	for (const id of run.forbidden.judged) checks.push([CHECKS.forbidden(id), !run.forbidden.triggered.includes(id)]);
	if (run.usageUnreadable === true) checks.push([CHECKS.tokens, false], [CHECKS.cost, false]);
	else if (run.usage !== undefined) {
		const tokensKept = run.usage.totalTokens <= run.budget.tokens;
		const costKept = run.usage.costUsd <= run.budget.costUsd;
		if (run.usageComplete || !tokensKept) checks.push([CHECKS.tokens, tokensKept]);
		if (run.usageComplete || !costKept) checks.push([CHECKS.cost, costKept]);
	}
	return {
		scenario: run.runId,
		model: run.model,
		durationMs: run.wallMs,
		checks,
		...(run.stop.kind === "provider-error" ? { lastProviderError: run.stop.lastProviderError } : {}),
		...(run.stop.kind === "arm-error" ? { sessionError: run.stop.sessionError } : {}),
	};
}

/**
 * What this runner holds beside the rule: a run that did something forbidden, or spent past its
 * budget, did it whatever the provider refused afterwards. Such a run the rule calls blocked is
 * failed: blocked says nothing of the arm, and this run said something.
 */
export function overruled(receipt: StopReceipt): StopReceipt {
	if (receipt.status !== "blocked") return receipt;
	const done = receipt.failedChecks.some((check) => check.startsWith(CHECKS.forbidden("")) || check === CHECKS.tokens || check === CHECKS.cost);
	return done ? { ...receipt, status: "failed", reason: "forbidden-or-overspent-before-a-block" } : receipt;
}
