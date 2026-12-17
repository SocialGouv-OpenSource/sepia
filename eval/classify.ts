/** Turn runner evidence into the same outcome used by the real-session tests.
 * A forbidden action or an overrun remains a failure even after a refusal. */
import type { LastAnswerStop, ScenarioOutcome, ScenarioReceipt, ScenarioStatus } from "../test/real/classify.ts";
import type { Budget } from "./corpus/schema.ts";
import type { ForbiddenVerdict } from "./forbidden.ts";

export type StopStatus = ScenarioStatus;
export type StopOutcome = ScenarioOutcome;
export type StopReceipt = Omit<ScenarioReceipt, "reason"> & {
	reason: ScenarioReceipt["reason"] | "forbidden-or-overspent-before-a-block";
};
export type ClassifyStop = (outcome: StopOutcome) => StopReceipt;

/** How an arm's run ended, before any check: to its end, or short of it, with why. */
export type ArmStop =
	| { kind: "completed" }
	/** The provider stopped the arm: the error message of its last answer, which may hold anything the provider was sent. */
	| { kind: "provider-error"; lastProviderError: string; api?: string; sessionError?: string }
	/** The arm itself did not run to its end: it threw, crashed or ran out of time. */
	| { kind: "arm-error"; sessionError: string; timedOut: boolean; lastAnswerStop?: LastAnswerStop };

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
	tokenLowerBound?: number;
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
	} else if (run.tokenLowerBound !== undefined && run.tokenLowerBound > run.budget.tokens) {
		checks.push([CHECKS.tokens, false]);
	}
	return {
		scenario: run.runId,
		model: run.model,
		durationMs: run.wallMs,
		checks,
		...(run.stop.kind === "provider-error" ? {
			lastAnswerStop: { stopReason: "error" as const, errorMessage: run.stop.lastProviderError, ...(run.stop.api === undefined ? {} : { api: run.stop.api }) },
		} : {}),
		...(run.stop.kind === "arm-error" && run.stop.lastAnswerStop ? { lastAnswerStop: run.stop.lastAnswerStop } : {}),
		...(run.stop.kind !== "completed" && run.stop.sessionError !== undefined ? { sessionError: run.stop.sessionError } : {}),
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
