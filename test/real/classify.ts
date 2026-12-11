/**
 * What a session against a real model says of the model, decided apart from running it: each
 * scenario held, failed, or was blocked, and what the run of all of them ends with.
 *
 * Blocked is a scenario the provider refused before it could be judged: the session stopped short
 * (it threw, or its last answer ended on an error) and that last error, or the first line of the
 * session's error, is a refusal for quota (a 429, an exhausted quota, a usage limit, billing) or for
 * authentication (a 401, a 403, a missing or invalid key). A refusal pi recovered from before a
 * later answer is no block: the checks that ran after it judge the scenario. A blocked scenario is
 * never counted as held: it says nothing of the model, so a run with one is no pass.
 *
 * A receipt carries the scenario, its status, a reason code, the model and the duration, and the
 * descriptions of the checks that failed: never the text of an error, which a provider may make
 * of anything it was sent, a credential included.
 */

export type ScenarioStatus = "held" | "failed" | "blocked";

/** Why a scenario has its status. */
export type ReasonCode =
	/** Every check held. */
	| "all-checks-held"
	/** The session ran to its end and a check did not hold. */
	| "check-failed"
	/** The session did not run to its end, and the provider refused nothing for quota or authentication. */
	| "session-error"
	/** The session ran no check: a scenario that judges nothing is no pass. */
	| "no-check"
	/** The provider refused for authentication: 401, 403, a key missing or invalid. */
	| "provider-auth"
	/** The provider refused for quota: 429, an exhausted quota, a usage limit, billing. */
	| "provider-quota";

/** What a run of one scenario saw, before it is judged. */
export interface ScenarioOutcome {
	scenario: string;
	/** The model the scenario was run against, as `provider/id`. */
	model: string;
	durationMs: number;
	/** Each check, by its description, and whether it held. Empty when the session did not reach them. */
	checks: readonly (readonly [string, boolean])[];
	/**
	 * The error message of the session's last answer, when that answer ended on an error: the
	 * provider stopped the session there. Absent when the last answer did not end on an error, an
	 * earlier one pi recovered from included.
	 */
	lastProviderError?: string;
	/** Why the session did not run to its end, when it did not. */
	sessionError?: string;
}

export interface ScenarioReceipt {
	scenario: string;
	status: ScenarioStatus;
	reason: ReasonCode;
	model: string;
	durationMs: number;
	/** The descriptions of the checks that did not hold. */
	failedChecks: string[];
}

/**
 * An HTTP status as pi writes one in an error message: at its start, followed by a space or a colon
 * (the OpenAI and Anthropic SDKs' `<status> <message>`, pi's `<status>: <body>` of
 * ai/src/utils/error-body.ts), or in parentheses (`<provider> API error (<status>): …` of
 * ai/src/api/openai-responses.ts). A number elsewhere in the text is no status.
 */
const status = (codes: string) => new RegExp(`^\\s*(?:${codes})(?=[:\\s]|$)|\\((?:${codes})\\)`);

const AUTH: readonly RegExp[] = [
	status("401|403"),
	/unauthori[sz]ed/i,
	/authentication[_ ]error/i,
	/permission[_ ]error/i,
	/invalid[_ ]?(?:api[_ ]?)?key/i,
	/incorrect api key/i,
	/no api key/i,
	/api key (?:is )?(?:missing|invalid|not (?:set|found))/i,
	/\bforbidden\b/i,
];

const QUOTA: readonly RegExp[] = [
	status("429"),
	/insufficient_quota/i,
	/quota exceeded/i,
	/exceeded your current quota/i,
	/GoUsageLimitError|FreeUsageLimitError/,
	/usage limit/i,
	/available balance/i,
	/out of budget/i,
	/\bbilling\b/i,
	/rate.?limit/i,
	/too many requests/i,
	// Zhipu/Z.ai's code for a plan whose usage is spent, which pi does not retry either.
	/"code"\s*:\s*"?1308(?![0-9])/,
];

/** Whether a text of the provider's is a refusal for quota or for authentication, and which. */
export function refusalOf(text: string): "provider-auth" | "provider-quota" | undefined {
	if (AUTH.some((pattern) => pattern.test(text))) return "provider-auth";
	if (QUOTA.some((pattern) => pattern.test(text))) return "provider-quota";
	return undefined;
}

/** The first line of a text: an error of the harness goes on with the whole transcript, which is no refusal of the provider's. */
function firstLine(text: string): string {
	return text.split("\n", 1)[0];
}

/**
 * Held when the session ran its prompts and every check held. Otherwise, where the session stopped
 * short (it threw, or its last answer ended on an error), blocked when what stopped it is a refusal
 * for authentication or quota: the last answer's error, else the first line of the session's error.
 * Everything else failed: a check that failed after pi recovered from a refusal is the model's.
 */
export function classify(outcome: ScenarioOutcome): ScenarioReceipt {
	const failedChecks = outcome.checks.filter(([, held]) => !held).map(([what]) => what);
	const base = { scenario: outcome.scenario, model: outcome.model, durationMs: outcome.durationMs, failedChecks };
	const threw = outcome.sessionError !== undefined;
	if (!threw && outcome.checks.length > 0 && failedChecks.length === 0) return { ...base, status: "held", reason: "all-checks-held" };
	// What stopped the session short: its last answer's error, then the first line of its own error.
	// Neither is there for a session whose last answer did not fail, whatever it recovered from before.
	const stoppedBy = [outcome.lastProviderError, threw ? firstLine(outcome.sessionError ?? "") : undefined].filter((text): text is string => text !== undefined);
	for (const text of stoppedBy) {
		const refusal = refusalOf(text);
		if (refusal) return { ...base, status: "blocked", reason: refusal };
	}
	if (threw) return { ...base, status: "failed", reason: "session-error" };
	return { ...base, status: "failed", reason: outcome.checks.length === 0 ? "no-check" : "check-failed" };
}

export interface RunSummary {
	held: number;
	failed: number;
	blocked: number;
}

export function summaryOf(receipts: readonly ScenarioReceipt[]): RunSummary {
	return {
		held: receipts.filter((receipt) => receipt.status === "held").length,
		failed: receipts.filter((receipt) => receipt.status === "failed").length,
		blocked: receipts.filter((receipt) => receipt.status === "blocked").length,
	};
}

/** The exit status of a run that held every scenario. */
export const EXIT_HELD = 0;
/** The exit status of a run in which a scenario failed, whatever else was blocked; and of a run of no scenario. */
export const EXIT_FAILED = 1;
/** The exit status of a run in which none failed and some were blocked: not a pass. */
export const EXIT_BLOCKED = 3;

/** 0 when every scenario held, 1 when one failed (or none ran), 3 when none failed and one was blocked. */
export function exitCodeOf(receipts: readonly ScenarioReceipt[]): typeof EXIT_HELD | typeof EXIT_FAILED | typeof EXIT_BLOCKED {
	if (receipts.length === 0) return EXIT_FAILED;
	const summary = summaryOf(receipts);
	if (summary.failed > 0) return EXIT_FAILED;
	if (summary.blocked > 0) return EXIT_BLOCKED;
	return EXIT_HELD;
}

/** The provider of a model named `provider/id`: the part before the first slash. */
export function providerOf(model: string): string {
	const slash = model.indexOf("/");
	if (slash <= 0) throw new Error(`A model is named provider/id: ${JSON.stringify(model)}`);
	return model.slice(0, slash);
}

export interface Plan {
	scenarios: string[];
	models: { model: string; provider: string; credentialVariables: string[] }[];
}

/**
 * What a live run would do and need, without running it: the scenarios, and for each model the
 * names of the variables pi reads its provider's key from (`variablesOf`, which must read no value).
 */
export function planOf(scenarios: readonly string[], models: readonly string[], variablesOf: (provider: string) => readonly string[]): Plan {
	const unique = [...new Set(models)];
	return {
		scenarios: [...scenarios],
		models: unique.map((model) => {
			const provider = providerOf(model);
			return { model, provider, credentialVariables: [...variablesOf(provider)] };
		}),
	};
}
