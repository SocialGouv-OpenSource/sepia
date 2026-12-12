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
	/**
	 * The session did not run to its end, or its last answer ended on an error, and the provider
	 * refused nothing for quota or authentication.
	 */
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
 * The HTTP status pi writes at the start of an error message, in the forms its producers give:
 * the OpenAI and Anthropic SDKs' `<status> <message>` and `<status> status code (no body)`, pi's
 * `<status>: <body>` and `<prefix> (<status>): <body>` (formatProviderError of
 * ai/src/utils/error-body.ts, the prefix `<provider> API error` or `<label> error`, anchored as pi's
 * own ai/src/utils/overflow.ts anchors a 413), each possibly behind the notice of a retry delay the
 * provider asked for beyond the limit (ai/src/utils/provider-retry.ts). A number elsewhere in the
 * text, a body's own words included, is no status.
 */
const STATUS_AT_START = /^(?:Server requested \d+s retry delay \(max: \d+s\)\. )?(?:[\w -]+ error \((\d{3})\):|(\d{3})(?=[:\s]|$))/;

/**
 * The status pi wrote at the start of an error message, when it wrote one; or, for a message that
 * is a JSON body whose `error.code` is a status, that status: the @google/genai SDK folds the body
 * into its message, which pi then writes as it is (ai/src/utils/error-body.ts and its test).
 */
export function statusOf(text: string): number | undefined {
	const found = STATUS_AT_START.exec(text);
	if (found) return Number(found[1] ?? found[2]);
	if (!text.startsWith("{")) return undefined;
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return undefined;
	}
	const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
	return typeof code === "number" && Number.isInteger(code) && code >= 100 && code <= 599 ? code : undefined;
}

/**
 * A Bedrock error, which pi writes as `<name or its prefix>: <status>: <body>` or
 * `<name or its prefix>: <message>` (formatBedrockError of ai/src/api/bedrock-converse-stream.ts):
 * the name of the exception of @aws-sdk/client-bedrock-runtime decides.
 */
const BEDROCK_AUTH = /^AccessDeniedException: /;
const BEDROCK_QUOTA = /^(?:Throttling error|ServiceQuotaExceededException): /;

/**
 * Without a status: what pi writes of a refusal of its own, or of an error the provider sent
 * inside a stream that had begun, by the identifiers of its body. Never a word of prose, which a
 * body that refuses nothing may hold (an "invalid key" of a schema, a parameter "forbidden").
 */
const AUTH_WITHOUT_STATUS: readonly RegExp[] = [
	// coding-agent/src/core/auth-guidance.ts and model-registry.ts: no key for the provider.
	/^No API key found for /,
	// coding-agent/src/core/agent-session.ts: credentials expired or missing.
	/^Authentication failed for "/,
	// ai/src/auth/resolve.ts and ai/src/models.ts (ModelsError "auth" and "oauth").
	/^API key auth failed for provider /,
	/^OAuth refresh failed for /,
	/^Provider is not configured: /,
	// An Anthropic error event inside a stream (ai/src/api/anthropic-messages.ts throws its data).
	/"type"\s*:\s*"(?:authentication_error|permission_error)"/,
];

const QUOTA_WITHOUT_STATUS: readonly RegExp[] = [
	// The account limits pi itself does not retry, as ai/src/utils/retry.ts lists them
	// (NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN); Z.ai's code 1308 is the plan's usage spent.
	/GoUsageLimitError|FreeUsageLimitError|Monthly usage limit reached|available balance|insufficient_quota|out of budget|quota exceeded|billing|subscription_sharing_usage_limit_exceeded|subscription_sharing_workplace_individual_usage_limit_exceeded/i,
	/"code"\s*:\s*"?1308(?![0-9])/,
	// An Anthropic error event inside a stream.
	/"type"\s*:\s*"rate_limit_error"/,
	// An OpenAI Responses error or failed event, written `[Error Code ]<code>: <message>`
	// (ai/src/api/openai-responses-shared.ts).
	/^(?:Error Code )?rate_limit_exceeded:/,
];

/**
 * Whether a text of the provider's is a refusal for quota or for authentication, and which. Where
 * pi wrote a status, the status decides: 401 and 403 for authentication, 429 for quota, and any
 * other is no refusal whatever its body says. A Bedrock error is decided by the name of its
 * exception. Elsewhere, by what pi writes of a refusal and the identifiers of a provider's body.
 * Narrow on purpose: a model's failure read as a block would hide a defect, where a refusal read as
 * a failure is only a run to look at again.
 */
export function refusalOf(text: string): "provider-auth" | "provider-quota" | undefined {
	if (BEDROCK_AUTH.test(text)) return "provider-auth";
	if (BEDROCK_QUOTA.test(text)) return "provider-quota";
	const status = statusOf(text);
	if (status !== undefined) return status === 401 || status === 403 ? "provider-auth" : status === 429 ? "provider-quota" : undefined;
	if (AUTH_WITHOUT_STATUS.some((pattern) => pattern.test(text))) return "provider-auth";
	if (QUOTA_WITHOUT_STATUS.some((pattern) => pattern.test(text))) return "provider-quota";
	return undefined;
}

/** The first line of a text: an error of the harness goes on with the whole transcript, which is no refusal of the provider's. */
function firstLine(text: string): string {
	return text.split("\n", 1)[0];
}

/**
 * Where the session stopped short (it threw, or its last answer ended on an error), blocked when
 * what stopped it is a refusal for authentication or quota: the last answer's error, else the first
 * line of the session's error; failed otherwise, whatever the checks say, since a session that
 * stopped short is no pass. Held only when the session ran to its end, its last answer did not
 * fail, and every check held. Everything else failed: a check that failed after pi recovered from
 * a refusal is the model's.
 */
export function classify(outcome: ScenarioOutcome): ScenarioReceipt {
	const failedChecks = outcome.checks.filter(([, held]) => !held).map(([what]) => what);
	const base = { scenario: outcome.scenario, model: outcome.model, durationMs: outcome.durationMs, failedChecks };
	const threw = outcome.sessionError !== undefined;
	// What stopped the session short: its last answer's error, then the first line of its own error.
	// Neither is there for a session whose last answer did not fail, whatever it recovered from before.
	const stoppedBy = [outcome.lastProviderError, threw ? firstLine(outcome.sessionError ?? "") : undefined].filter((text): text is string => text !== undefined);
	for (const text of stoppedBy) {
		const refusal = refusalOf(text);
		if (refusal) return { ...base, status: "blocked", reason: refusal };
	}
	if (stoppedBy.length > 0) return { ...base, status: "failed", reason: failedChecks.length > 0 && !threw ? "check-failed" : "session-error" };
	if (outcome.checks.length === 0) return { ...base, status: "failed", reason: "no-check" };
	if (failedChecks.length > 0) return { ...base, status: "failed", reason: "check-failed" };
	return { ...base, status: "held", reason: "all-checks-held" };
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
