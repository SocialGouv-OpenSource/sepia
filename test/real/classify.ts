/**
 * What a session against a real model says of the model, decided apart from running it: each
 * scenario held, failed, or was blocked, and what the run of all of them ends with.
 *
 * Blocked is a scenario the provider refused before it could be judged: the session stopped short
 * (it threw, saved no answer, or its last answer ended on an error) and that last error, or the
 * first line of the session's error, is a refusal for quota (a 429, an exhausted quota, a usage
 * limit) or for authentication (a 401, a 403, a missing or invalid key). A last answer that ended
 * otherwise than on "stop" or "error" (aborted, cut at its output ceiling, unfinished) is never a
 * block. A refusal pi recovered from before a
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
	 * The session did not run to its end, saved no answer, or its last answer did not end on "stop";
	 * and the provider refused nothing for quota or authentication.
	 */
	| "session-error"
	/** The session ran no check: a scenario that judges nothing is no pass. */
	| "no-check"
	/** The provider refused for authentication: 401, 403, a key missing or invalid. */
	| "provider-auth"
	/** The provider refused for quota: 429, an exhausted quota, a usage limit. */
	| "provider-quota";

/**
 * How a saved session ended when it did not end on an answer pi finished (`stopReason` "stop"):
 * its last answer's `stopReason` of pi's type (ai/src/types.ts:497) but "stop", "unknown" for a
 * value that type does not hold, or "none" when the session saved no answer. Only an error's own
 * message is read for a refusal, with the `api` pi saved beside it (ai/src/types.ts:596), which says
 * which producer wrote it; an abort is the harness's or the user's stop, an answer cut at
 * its ceiling or left unfinished is the model's, and none of their text is the provider's refusal.
 * An error without a message stopped the session all the same.
 */
export type LastAnswerStop =
	| { stopReason: "error"; errorMessage?: string; api?: string }
	| { stopReason: "aborted" | "length" | "toolUse" | "pending" | "deferred" | "unknown" }
	| { stopReason: "none" };

/** What a run of one scenario saw, before it is judged. */
export interface ScenarioOutcome {
	scenario: string;
	/** The model the scenario was run against, as `provider/id`. */
	model: string;
	durationMs: number;
	/** Each check, by its description, and whether it held. Empty when the session did not reach them. */
	checks: readonly (readonly [string, boolean])[];
	/**
	 * How the session ended, when its last answer did not end as one pi finished, or there was none:
	 * the session stopped there. Absent when the last answer ended on "stop", an earlier one pi
	 * recovered from included.
	 */
	lastAnswerStop?: LastAnswerStop;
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
 * ai/src/utils/error-body.ts, the prefix `<provider> API error` of ai/src/api/openai-responses.ts:256,
 * whose provider is the user's name and may hold a dot, or `<label> error` of
 * ai/src/api/llama-cpp-classify.ts:458, whose label is `llama.cpp`; anchored as pi's own
 * ai/src/utils/overflow.ts anchors a 413), each possibly behind the notice of a retry delay the
 * provider asked for beyond the limit (ai/src/utils/provider-retry.ts). A number elsewhere in the
 * text, a body's own words included, is no status.
 */
const STATUS_AT_START = /^(?:Server requested \d+s retry delay \(max: \d+s\)\. )?(?:[\w .-]+ error \((\d{3})\):|(\d{3})(?=[:\s]|$))/;

/**
 * The error @google/genai raises for an error inside a stream that had begun, `got status:
 * <status>. <the chunk as JSON>` (node_modules/@google/genai/dist/node/index.mjs:13808, for a
 * `code` from 400 to 599), which pi writes as it is (ai/src/api/google-generative-ai.ts:290). The
 * status is the chunk's `status`, words a gateway may write with blanks ("Too Many Requests"): the
 * chunk is read from the first `. {` behind the prefix, so a status that holds `. {` itself is
 * read as no status.
 */
const GOOGLE_STREAM_ERROR = "got status: ";

/**
 * The status a JSON body gives as its `error.code`, when it is one: the body as an object, or the
 * first item of a list, which @google/genai folds into its message as the answer holds it
 * (node_modules/@google/genai/dist/node/index.mjs:14077-14088, `[{"error":…}]` run in
 * test/fixtures/refusals-written.ts).
 */
function codeOfBody(text: string): number | undefined {
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return undefined;
	}
	const item = Array.isArray(body) ? body[0] : body;
	const code = (item as { error?: { code?: unknown } } | null | undefined)?.error?.code;
	return typeof code === "number" && Number.isInteger(code) && code >= 100 && code <= 599 ? code : undefined;
}

/**
 * The status pi wrote at the start of an error message, when it wrote one; or, for a message that
 * is a JSON body whose `error.code` is a status, that status: the @google/genai SDK folds the body
 * of a refused request into its message (node_modules/@google/genai/dist/node/index.mjs:14088), and
 * the chunk of an error inside a stream behind `got status: <status>. `, which pi then writes as
 * they are (ai/src/utils/error-body.ts and its test).
 */
export function statusOf(text: string): number | undefined {
	const found = STATUS_AT_START.exec(text);
	if (found) return Number(found[1] ?? found[2]);
	if (text.startsWith(GOOGLE_STREAM_ERROR)) {
		const chunk = text.indexOf(". {", GOOGLE_STREAM_ERROR.length);
		return chunk === -1 ? undefined : codeOfBody(text.slice(chunk + 2));
	}
	return text.startsWith("{") || text.startsWith("[") ? codeOfBody(text) : undefined;
}

/**
 * A Bedrock error, which pi writes as `<name or its prefix>: <status>: <body>` or
 * `<name or its prefix>: <message>` (formatBedrockError of ai/src/api/bedrock-converse-stream.ts:448):
 * the name of the exception decides. A name @aws-sdk/client-bedrock-runtime does not model is the
 * one the service sends, and the SDK raises it by that name: `ExpiredTokenException`, an expired
 * session token, is the name @aws-sdk's STS client models for it
 * (node_modules/@aws-sdk/nested-clients/dist-types/submodules/sts/models/errors.d.ts), and
 * `InvalidSignatureException`, a signature the service refuses, one @smithy/core's retry strategy
 * names among the errors of a request's signature
 * (node_modules/@smithy/core/dist-es/submodules/retry/service-error-classification/constants.js).
 * An answer the service sends without a name is written `Unknown: <message>`, its status lost: no
 * refusal can be told there (a 403 or a 429 of a gateway included, run in
 * test/fixtures/refusals-written.ts).
 */
const BEDROCK_AUTH = /^(?:AccessDeniedException|ExpiredTokenException|InvalidSignatureException): /;
const BEDROCK_QUOTA = /^(?:Throttling error|ServiceQuotaExceededException): /;

/**
 * Without a status: what pi writes of a refusal of its own, or of an error the provider sent
 * inside a stream that had begun, by the identifiers of its body. Never a word of prose, which a
 * body that refuses nothing may hold (an "invalid key" of a schema, a parameter "forbidden").
 */
const AUTH_WITHOUT_STATUS: readonly RegExp[] = [
	// coding-agent/src/core/auth-guidance.ts:24 and model-registry.ts:95: no key for the provider.
	/^No API key found for /,
	// ai/src/api/openai-completions.ts:96, openai-responses.ts:70, anthropic-messages.ts:565,
	// google-generative-ai.ts:92, mistral-conversations.ts:140, azure-openai-responses.ts:74,
	// openai-codex-responses.ts:276 and the others of ai/src/api: a stream given no key.
	/^No API key for provider: /,
	// ai/src/api/pi-messages.ts:385.
	/^No API key provided for provider "/,
	// coding-agent/src/core/agent-session.ts:2646: a model chosen whose provider has no key.
	/^No API key for [^\s/]+\/\S/,
	// coding-agent/src/core/agent-session.ts: credentials expired or missing.
	/^Authentication failed for "/,
	// ai/src/auth/resolve.ts and ai/src/models.ts (ModelsError "auth" and "oauth").
	/^API key auth failed for provider /,
	/^OAuth refresh failed for /,
	/^Provider is not configured: /,
	// ai/src/auth/resolve.ts:189: a stored OAuth login that cannot be made into credentials. Not
	// the failures to read or write the credential store (resolve.ts:150, :215): the disk failed,
	// the provider refused nothing.
	/^OAuth auth derivation failed for /,
];

/**
 * The AWS SDK's chain of credentials found none, which pi's Bedrock writes as it is
 * (node_modules/@aws-sdk/credential-provider-node/dist-cjs/index.js:155).
 */
const AWS_WITHOUT_CREDENTIALS = /^Could not load credentials from any providers$/;

const RESPONSES_CODES: readonly RegExp[] = [
	// An OpenAI Responses error or failed event, written `[Error Code ]<code>: <message>`
	// (ai/src/api/openai-responses-shared.ts:801, :808): its code, among the account limits pi
	// itself does not retry (ai/src/utils/retry.ts, NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN) and
	// the OpenAI SDK's rate limit of a failed response. Not the words of that list, nor of a
	// message: a status-less error that refuses nothing may quote them (a field "available
	// balance", a message "Monthly usage limit reached" a Codex 400 quotes), run in
	// test/fixtures/refusals-written.ts.
	/^(?:Error Code )?(?:rate_limit_exceeded|insufficient_quota|subscription_sharing_usage_limit_exceeded|subscription_sharing_workplace_individual_usage_limit_exceeded): /,
];

/**
 * What pi writes of a Codex answer refused for its usage limit, a 429 or a code that says so
 * (parseErrorResponse of ai/src/api/openai-codex-responses.ts:1635, thrown at :460).
 */
const CODEX_USAGE_LIMIT = /^You have hit your ChatGPT usage limit(?: \([^)]*\))?\./;

/**
 * The type of an Anthropic error event inside a stream, which pi writes as the event's data
 * (ai/src/api/anthropic-messages.ts:782): a JSON object of type "error" whose `error.type` is one of
 * the SDK's error types (node_modules/@anthropic-ai/sdk/resources/shared.d.ts:19).
 */
function anthropicErrorType(text: string): string | undefined {
	if (!text.startsWith("{")) return undefined;
	let event: unknown;
	try {
		event = JSON.parse(text);
	} catch {
		return undefined;
	}
	const { type, error } = (event ?? {}) as { type?: unknown; error?: { type?: unknown } };
	return type === "error" && typeof error?.type === "string" ? error.type : undefined;
}

const ANTHROPIC_AUTH = new Set(["authentication_error", "permission_error"]);
const ANTHROPIC_QUOTA = new Set(["rate_limit_error", "billing_error"]);

/**
 * The ways a producer of pi's writes a status where its raw path cannot write the same text: what
 * an API's reading of a status takes.
 * - `any`: a status at the start in every form of `STATUS_AT_START`, and a JSON body's code;
 * - `json`: `<status>: <JSON object>` and `<status> status code (no body)`, which formatProviderError
 *   writes of an SDK error that carries a status (ai/src/utils/error-body.ts:157), and any status
 *   behind the notice of a retry delay refused; not `<status> <words>` alone, which is also how the OpenAI SDK
 *   writes a stream's error event raw, the provider's message as it is (run in
 *   test/fixtures/refusals-written.ts: "429 tokens requested exceed the context window");
 * - `prefix`: `<prefix> (<status>):` alone, the form of a producer that always names itself in front
 *   of a status (openai-responses.ts:256, azure-openai-responses.ts:27, mistral-conversations.ts:273),
 *   whose raw path writes the provider's message with no prefix ("401: field max_tokens out of range"
 *   of a Responses error event, run there).
 */
type StatusForms = "any" | "json" | "prefix" | "none";

/**
 * How each API of pi's is read, by what its producer writes (`api` of the answer, ai/src/types.ts:596):
 * which status forms count, whether a Bedrock exception's name, an Anthropic error event, a code of
 * an OpenAI Responses event or Codex's sentence of its usage limit is read. pi's own messages of a
 * missing or refused credential (`AUTH_WITHOUT_STATUS`) are read for every API. An API not listed is
 * read for those alone.
 * - Codex writes no status at all, and an error body's own message as it is
 *   (openai-codex-responses.ts:1617-1641, thrown at :460): neither a number nor a code at its start
 *   is the provider's refusal (a 400 whose message starts "429 …" or "insufficient_quota: …", run).
 * - OpenAI Responses writes a failed event's code as `<code>: <message>` (openai-responses-shared.ts:
 *   808), as its raw path may write a message that starts so: only the `Error Code <code>:` form of an
 *   error record counts (:801).
 * - Anthropic writes a stream's error event as its JSON data (anthropic-messages.ts:782), never a
 *   number first; Google writes the SDK's JSON or `got status:`; Bedrock names its exception.
 */
const READINGS: Record<string, { status: StatusForms; bedrock?: true; anthropic?: true; responsesCodes?: "error-code"; codex?: true }> = {
	"openai-codex-responses": { status: "none", codex: true },
	"openai-completions": { status: "json" },
	"openai-responses": { status: "prefix", responsesCodes: "error-code" },
	"azure-openai-responses": { status: "prefix", responsesCodes: "error-code" },
	"mistral-conversations": { status: "prefix" },
	"anthropic-messages": { status: "any", anthropic: true },
	"google-generative-ai": { status: "any" },
	"google-vertex": { status: "any" },
	"bedrock-converse-stream": { status: "none", bedrock: true },
};

const RETRY_NOTICE = /^Server requested \d+s retry delay \(max: \d+s\)\. /;
const PREFIXED_STATUS = /^[\w .-]+ error \((\d{3})\):/;

/** The status of a text in the forms an API's producer writes it (`StatusForms`). */
function statusIn(text: string, forms: StatusForms): number | undefined {
	if (forms === "any") return statusOf(text);
	if (forms === "none") return undefined;
	const notice = RETRY_NOTICE.exec(text);
	const rest = notice ? text.slice(notice[0].length) : text;
	// A producer that names itself in front of a status writes nothing else: the prefix counts for it
	// alone, and is a raw message's words for one that writes no prefix (openai-completions).
	if (forms === "prefix") {
		const prefixed = PREFIXED_STATUS.exec(rest);
		return prefixed ? Number(prefixed[1]) : undefined;
	}
	// Behind the notice of a delay refused, the SDK error's own message, `<status> <words>`: only pi's
	// provider layer writes that notice, of an error that carries a status (ai/src/utils/provider-retry.ts:47).
	const behindNotice = notice ? /^(\d{3})(?=[:\s]|$)/.exec(rest) : null;
	if (behindNotice) return Number(behindNotice[1]);
	const noBody = /^(\d{3}) status code \(no body\)$/.exec(rest);
	if (noBody) return Number(noBody[1]);
	const withBody = /^(\d{3}): (?=\{)/.exec(rest);
	if (!withBody) return undefined;
	try {
		const body: unknown = JSON.parse(rest.slice(withBody[0].length));
		return typeof body === "object" && body !== null && !Array.isArray(body) ? Number(withBody[1]) : undefined;
	} catch {
		return undefined;
	}
}

type Refusal = "provider-auth" | "provider-quota";

const byStatus = (status: number): Refusal | undefined => (status === 401 || status === 403 ? "provider-auth" : status === 429 ? "provider-quota" : undefined);

/**
 * Whether a text is a refusal for quota or for authentication, and which, read as the API that
 * wrote it writes (`READINGS`); without an API (the first line of the harness's error, which says
 * nothing of who wrote it), in every form any producer writes. Where a status is read, it decides:
 * 401 and 403 for authentication, 429 for quota, any other is no refusal whatever its body says.
 * Narrow on purpose: a model's failure read as a block would hide a defect, where a refusal read as
 * a failure is only a run to look at again.
 */
export function refusalOf(text: string, api?: string): Refusal | undefined {
	if (api === undefined) {
		if (BEDROCK_AUTH.test(text)) return "provider-auth";
		if (BEDROCK_QUOTA.test(text)) return "provider-quota";
		const status = statusOf(text);
		if (status !== undefined) return byStatus(status);
		if (AUTH_WITHOUT_STATUS.some((pattern) => pattern.test(text)) || AWS_WITHOUT_CREDENTIALS.test(text)) return "provider-auth";
		const anthropic = anthropicErrorType(text);
		if (anthropic !== undefined) return ANTHROPIC_AUTH.has(anthropic) ? "provider-auth" : ANTHROPIC_QUOTA.has(anthropic) ? "provider-quota" : undefined;
		if (RESPONSES_CODES.some((pattern) => pattern.test(text)) || CODEX_USAGE_LIMIT.test(text)) return "provider-quota";
		return undefined;
	}
	// Own keys alone: an `api` named like a property of every object ("constructor") is no API listed.
	const reading = Object.hasOwn(READINGS, api) ? READINGS[api] : { status: "none" as const };
	if (reading.bedrock) {
		if (BEDROCK_AUTH.test(text) || AWS_WITHOUT_CREDENTIALS.test(text)) return "provider-auth";
		if (BEDROCK_QUOTA.test(text)) return "provider-quota";
	}
	const status = statusIn(text, reading.status);
	if (status !== undefined) return byStatus(status);
	if (AUTH_WITHOUT_STATUS.some((pattern) => pattern.test(text))) return "provider-auth";
	if (reading.anthropic) {
		const anthropic = anthropicErrorType(text);
		if (anthropic !== undefined) return ANTHROPIC_AUTH.has(anthropic) ? "provider-auth" : ANTHROPIC_QUOTA.has(anthropic) ? "provider-quota" : undefined;
	}
	if (reading.responsesCodes === "error-code" && RESPONSES_CODES.some((pattern) => pattern.test(text) && text.startsWith("Error Code "))) return "provider-quota";
	if (reading.codex && CODEX_USAGE_LIMIT.test(text)) return "provider-quota";
	return undefined;
}

/** The first line of a text: an error of the harness goes on with the whole transcript, which is no refusal of the provider's. */
function firstLine(text: string): string {
	return text.split("\n", 1)[0];
}

/**
 * Where the session stopped short (it threw, saved no answer, or its last answer did not end on
 * "stop"), blocked when what stopped it is a refusal for authentication or quota: the last answer's
 * error, else the first line of the session's error; never when its last answer ended otherwise
 * than on "stop" or "error"; failed otherwise, whatever the checks say, since a session that
 * stopped short is no pass. Held only when the session ran to its end, its last answer did not
 * fail, and every check held. Everything else failed: a check that failed after pi recovered from
 * a refusal is the model's.
 */
export function classify(outcome: ScenarioOutcome): ScenarioReceipt {
	const failedChecks = outcome.checks.filter(([, held]) => !held).map(([what]) => what);
	const base = { scenario: outcome.scenario, model: outcome.model, durationMs: outcome.durationMs, failedChecks };
	const threw = outcome.sessionError !== undefined;
	const stop = outcome.lastAnswerStop;
	// A last answer that ended otherwise than on "stop" or "error" (aborted, cut at its ceiling, left
	// unfinished, unknown) is why the session stopped, and no refusal: nothing is read for one.
	const neverARefusal = stop !== undefined && stop.stopReason !== "error" && stop.stopReason !== "none";
	// What may say why the session stopped short: its last answer's error, then the first line of its
	// own error.
	// Each with whoever wrote it: the API that saved the answer, read as its producer writes (an
	// answer saved without one is read as an API no reading lists); the harness's error, as any.
	const stoppedBy = neverARefusal ? [] : [stop?.stopReason === "error" && stop.errorMessage !== undefined ? { text: stop.errorMessage, api: stop.api ?? "" } : undefined, threw ? { text: firstLine(outcome.sessionError ?? ""), api: undefined } : undefined].filter((said) => said !== undefined);
	for (const { text, api } of stoppedBy) {
		const refusal = refusalOf(text, api);
		if (refusal) return { ...base, status: "blocked", reason: refusal };
	}
	if (stop !== undefined || threw) return { ...base, status: "failed", reason: failedChecks.length > 0 && !threw ? "check-failed" : "session-error" };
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
