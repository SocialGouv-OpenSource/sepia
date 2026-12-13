/**
 * The verdict of the sessions against a real model (test/real/classify.ts): a scenario the
 * provider refused for quota or authentication is blocked, a blocked scenario is never a pass, and
 * the run ends with 0 only when every scenario held, 1 when one failed, 3 when none failed and one
 * was blocked. The receipt carries no error text.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { formatProviderError, normalizeProviderError, withCauseDetail } from "@earendil-works/pi-ai/utils/error-body";
import { retryProviderRequest } from "@earendil-works/pi-ai/utils/provider-retry";
import { tr } from "../extensions/shared/words.ts";
import { classify, EXIT_BLOCKED, EXIT_FAILED, EXIT_HELD, exitCodeOf, planOf, providerOf, refusalOf, type ScenarioOutcome, type ScenarioReceipt, statusOf, summaryOf } from "./real/classify.ts";

const outcome = (overrides: Partial<ScenarioOutcome> = {}): ScenarioOutcome => ({
	scenario: "write",
	model: "opencode-go/glm-5.3",
	durationMs: 1234,
	checks: [["the file holds the text", true]],
	...overrides,
});

/** A last answer that ended on an error with this message. */
/** A last answer that ended on an error with this message, saved by that API (by default the one the live runs use). */
const errorStop = (errorMessage: string, api = "openai-completions"): ScenarioOutcome["lastAnswerStop"] => ({ stopReason: "error", errorMessage, api });

const receipt = (status: ScenarioReceipt["status"]): ScenarioReceipt => ({ scenario: status, status, reason: status === "held" ? "all-checks-held" : status === "blocked" ? "provider-quota" : "check-failed", model: "m/x", durationMs: 1, failedChecks: [] });

describe("a refusal of the provider", () => {
	it("is one for authentication when it says 401, 403 or names a missing or invalid key, as each family of pi writes it", () => {
		for (const text of [
			'401: {"message":"invalid api key","type":"authentication_error"}',
			'fault-openai-responses API error (403): {"message":"this key may not use this model"}',
			'401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
			"No API key found for provider opencode-go",
			'No API key found for "opencode-go"',
		]) assert.equal(refusalOf(text), "provider-auth", text);
	});

	it("is one for quota when it says 429, or names an exhausted quota or a usage limit by the identifier a provider gives it", () => {
		for (const text of [
			'429: {"message":"Too many requests, slow down"}',
			"insufficient_quota: You exceeded your current quota.",
			"Error Code rate_limit_exceeded: Rate limit reached",
			"You have hit your ChatGPT usage limit (plus plan). Try again in ~15 min.",
		]) assert.equal(refusalOf(text), "provider-quota", text);
	});

	it("reads a status where pi writes one: at the start of the message, or in parentheses after the provider's name", () => {
		assert.equal(refusalOf("401 status code (no body)"), "provider-auth");
		assert.equal(refusalOf("429 status code (no body)"), "provider-quota");
		assert.equal(refusalOf("anthropic API error (429): slow down"), "provider-quota");
	});

	it("is none for a server error, a stream cut, or a status code inside a longer number or name", () => {
		for (const text of ["500: internal server error", "Stream ended without finish_reason", "Anthropic stream ended before message_stop", "request id 84012913 failed", "terminated", "529 overloaded_error", "upstream_401_retry failed", "trace-429-x: timeout", "build.403.log not found", "500: retry after error 429 in the upstream"]) assert.equal(refusalOf(text), undefined, text);
	});
});

/** The producers pi itself loads: the SDKs its package depends on, resolved from it. */
const fromPi = createRequire(fileURLToPath(import.meta.resolve("@earendil-works/pi-ai")));
const OpenAIError = (fromPi("openai/error") as { APIError: { generate(status: number, body: unknown, message: undefined, headers: Headers): Error } }).APIError;
const AnthropicError = (fromPi("@anthropic-ai/sdk/error") as { APIError: { generate(status: number, body: unknown, message: undefined, headers: Headers): Error } }).APIError;

/**
 * What pi writes of a non-2xx answer, by the code each family runs: openai-completions formats
 * the SDK's error (ai/src/api/openai-completions.ts), openai-responses with its prefix
 * (openai-responses.ts), anthropic-messages its message (anthropic-messages.ts).
 */
function written(status: number, body: unknown): string[] {
	const openai = OpenAIError.generate(status, body, undefined, new Headers());
	const anthropic = AnthropicError.generate(status, body, undefined, new Headers());
	return [formatProviderError(normalizeProviderError(openai)), formatProviderError(normalizeProviderError(openai), "opencode-go API error"), withCauseDetail(anthropic)];
}

/** What pi writes of an @google/genai error, which folds the body, `error.code` its status, into its message (ai/test/error-body.test.ts). */
function writtenByGoogle(status: number, message: string): string {
	return formatProviderError(normalizeProviderError(Object.assign(new Error(JSON.stringify({ error: { code: status, message } })), { status })));
}

/** What pi's provider layer writes when the provider asks for a retry delay beyond the limit. */
async function delayRefused(status: number, body: unknown): Promise<string> {
	const error = OpenAIError.generate(status, body, undefined, new Headers({ "retry-after": "120" }));
	try {
		await retryProviderRequest(() => Promise.reject(error), { maxRetries: 3, maxRetryDelayMs: 1_000 });
	} catch (thrown) {
		return (thrown as Error).message;
	}
	throw new Error("the provider layer did not refuse the delay");
}

describe("a refusal of the provider, by what pi's producers write", () => {
	it("is recognised in every form pi writes a refusal in: a status of 401, 403 or 429, its own messages, a stream's error event, a Bedrock exception", async () => {
		const auth = [
			...written(401, { error: { message: "Incorrect API key provided", type: "invalid_request_error", code: "invalid_api_key" } }),
			...written(401, undefined),
			...written(403, { type: "error", error: { type: "permission_error", message: "Your API key does not have permission to use the specified resource." } }),
			writtenByGoogle(403, "Permission denied"),
			writtenByGoogle(401, "API key not valid"),
			// coding-agent/src/core/auth-guidance.ts, agent-session.ts; ai/src/auth/resolve.ts, models.ts.
			"No API key found for opencode-go.",
			// ai/src/api/*: a stream given no key; pi-messages.ts:385; agent-session.ts:2646.
			"No API key for provider: opencode-go",
			'No API key provided for provider "opencode-go"',
			"No API key for opencode-go/kimi-k3",
			'Authentication failed for "anthropic". Credentials may have expired or network is unavailable.',
			"API key auth failed for provider opencode-go",
			"OAuth refresh failed for anthropic",
			"Provider is not configured: opencode-go",
			// ai/src/auth/resolve.ts:189; the AWS SDK's chain of credentials, as pi's Bedrock writes it.
			"OAuth auth derivation failed for anthropic",
			"Could not load credentials from any providers",
			// An Anthropic error event inside a stream: pi throws its data.
			JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }),
			// formatBedrockError of ai/src/api/bedrock-converse-stream.ts: the exception's name, then the message.
			"AccessDeniedException: User is not allowed to invoke the model",
		];
		const quota = [
			...written(429, { error: { message: "You exceeded your current quota", type: "insufficient_quota", code: "insufficient_quota" } }),
			...written(429, { error: { type: "GoUsageLimitError", message: "Monthly usage limit reached." } }),
			...written(429, { type: "error", error: { type: "rate_limit_error", message: "slow down" } }),
			...written(429, undefined),
			await delayRefused(429, { error: { message: "slow down" } }),
			await delayRefused(429, undefined),
			writtenByGoogle(429, "Resource has been exhausted"),
			// A prefix that holds a dot: a provider the user named so (openai-responses.ts:256), llama.cpp (llama-cpp-classify.ts:458).
			formatProviderError(normalizeProviderError(OpenAIError.generate(429, { error: { message: "slow down" } }, undefined, new Headers())), "my.gateway API error"),
			formatProviderError(normalizeProviderError(OpenAIError.generate(429, { error: "rate limited" }, undefined, new Headers())), "llama.cpp error"),
			// ai/src/api/openai-responses-shared.ts: a failed or error event, `[Error Code ]<code>: <message>`.
			"insufficient_quota: You exceeded your current quota.",
			"subscription_sharing_usage_limit_exceeded: Usage limit reached.",
			"Error Code rate_limit_exceeded: Rate limit reached",
			JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }),
			"Throttling error: Too many requests, please wait before trying again.",
			"ServiceQuotaExceededException: quota exceeded",
		];
		for (const text of auth) assert.equal(refusalOf(text), "provider-auth", text);
		for (const text of quota) assert.equal(refusalOf(text), "provider-quota", text);
	});

	it("is none for an error that refuses nothing, whatever words its body holds: a status is read where pi writes one, never in a body", () => {
		const none = [
			...written(400, { error: { type: "invalid_request_error", message: "invalid key 'reasoning_effort' in request body" } }),
			...written(400, { error: { code: "invalid_key", message: "Unknown property in tool parameters" } }),
			...written(400, { error: { type: "invalid_request_error", message: "The parameter 'temperature' is forbidden for reasoning models" } }),
			...written(400, { error: { type: "invalid_request_error", message: "unknown field billing in metadata" } }),
			...written(400, { error: { message: "tool count (401) exceeds maximum 128" } }),
			// A validation error that quotes the conversation holds whatever words it quotes, a usage
			// limit's among them: under a status that refuses nothing, they are text.
			...written(400, { error: { type: "invalid_request_error", message: "Invalid 'messages[2].content': 'Monthly usage limit reached' exceeds the maximum length" } }),
			writtenByGoogle(400, "Invalid value at 'contents[1]': \"insufficient_quota\" is not a valid role"),
			...written(500, { error: { message: "internal server error in rate-limiter proxy" } }),
			...written(500, { error: { message: "upstream worker exited with code (429)" } }),
			...written(404, undefined),
			...written(413, { error: { message: "request too large" } }),
			...written(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }),
			writtenByGoogle(500, "Internal error"),
			writtenByGoogle(400, "unknown field billing in metadata, invalid key"),
			JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }),
			"Error Code server_error: The server had an error",
			"Error Code server_error: the upstream answered 429 times",
			"Internal server error: 500: boom",
			"Stream ended without finish_reason",
			"The session did not settle within 180000 ms.",
			"Error: Invalid key in sepia/permissions.json",
			"EACCES: forbidden access to sandbox file",
			// A word "billing" without a status: an OpenAI Responses error event (openai-responses-shared.ts
			// writes `Error Code <code>: <message>`), a Bedrock validation, an error of the harness.
			"Error Code server_error: billing_service crashed",
			"invalid_request_error: unknown field billing in metadata",
			"Validation error: billing tag is not supported for this model",
			"Error: failed to read billing.ts in sandbox",
			// No producer writes a message of its own that starts so: not pi's missing key.
			"No API key providers available.",
			// ai/src/auth/resolve.ts:150, :182, :215: the credential store failed on disk, or a caller
			// asked a token to last longer than it does: no refusal of the provider's.
			"Credential store read failed for anthropic",
			"Credential store modify failed for anthropic",
			"OAuth refresh returned a token that expires too soon for anthropic",
			// An identifier of a limit quoted after another code is no refusal.
			"invalid_request_error: unknown enum value insufficient_quota: in metadata",
			// A provider's words of a limit, with no identifier and no status: a message quoting them.
			"Monthly usage limit reached",
			"GoUsageLimitError: Monthly usage limit reached",
			"Add to your available balance to continue",
			'{"error":{"code":"1308","message":"plan limit"}}',
			JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: '"type":"rate_limit_error" quota exceeded' } }),
		];
		for (const text of none) assert.equal(refusalOf(text), undefined, text);
		// What pi wrote as a status is the status; a 400 whose body speaks of a key is a 400.
		assert.deepEqual([...written(400, { error: { message: "invalid key" } }), writtenByGoogle(400, "invalid key")].map(statusOf), [400, 400, 400, 400]);
	});
});

/**
 * What pi's own stream functions write when the answer they are given is a refusal, or an error
 * that refuses nothing: test/fixtures/refusals-written.ts, run in a process of its own with an
 * environment and a home of its own, so that the AWS SDK reads no configuration of the user's.
 */
function writtenByPiStreams(): Record<string, { api: string; text: string }> {
	const home = mkdtempSync(path.join(os.tmpdir(), "refusals-written-"));
	const run = spawnSync(process.execPath, [fileURLToPath(new URL("./fixtures/refusals-written.ts", import.meta.url))], { encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH ?? "", HOME: home, TMPDIR: os.tmpdir(), PI_OFFLINE: "1", AWS_EC2_METADATA_DISABLED: "true" } });
	assert.equal(run.status, 0, `the producers ran: ${run.stderr}`);
	return JSON.parse(run.stdout) as Record<string, { api: string; text: string }>;
}

describe("a refusal of the provider, as pi's stream functions write it", () => {
	it("is recognised where pi wrote a status, a missing key's or a usage limit's message, or the name of a Bedrock exception that refuses, and is none elsewhere", () => {
		const written = writtenByPiStreams();
		const expected: Record<string, ReturnType<typeof refusalOf>> = {
			// A name no module of the dependency tree models: a failure, a run to look at again.
			"bedrock unmodelled 403 by name": undefined,
			"bedrock unmodelled 403 expired": "provider-auth",
			"bedrock gateway 403 without a name": undefined,
			"bedrock gateway 400 without a name": undefined,
			"bedrock modelled 403": "provider-auth",
			"bedrock modelled 429": "provider-quota",
			"bedrock unmodelled 400": undefined,
			"bedrock modelled 400": undefined,
			"google http 429": "provider-quota",
			"google stream 429": "provider-quota",
			"google stream 403": "provider-auth",
			"google stream 401": "provider-auth",
			"google stream 400": undefined,
			"google stream 500": undefined,
			"codex usage limit reached": "provider-quota",
			"codex usage not included": "provider-quota",
			"codex 429 without a code": "provider-quota",
			"codex 400": undefined,
			"bedrock without credentials": "provider-auth",
			"bedrock unmodelled 403 signature": "provider-auth",
			"bedrock modelled 400 quoting a limit": undefined,
			// A gateway's answer the service does not name: its status lost, a failure.
			"bedrock gateway 429 without a name": undefined,
			"google http 429 array": "provider-quota",
			"google http 401 array": "provider-auth",
			"google http 400 array quoting a limit": undefined,
			"google stream 429 with a status of words": "provider-quota",
			"google stream 400 with a status of words quoting a limit": undefined,
			// Codex writes a refusal of its own as its body's words alone, the status lost.
			"codex 403 naming no usage limit": undefined,
			// Codex writes a body's own message with no status: a number or a code at its start is none.
			"codex 400 starting with a status": undefined,
			"codex 400 starting with a status and a colon": undefined,
			"codex 400 starting with a quota code": undefined,
			"codex 401 of an expired token": undefined,
			"codex failed event of an exhausted quota": undefined,
			"completions 429": "provider-quota",
			"completions 429 without a body": "provider-quota",
			"completions 429 asking for a delay past the bound": "provider-quota",
			"responses 429": "provider-quota",
			// The OpenAI SDK writes a non-JSON 429 as a stream's raw error is written: none.
			"completions 429 of a gateway in words": undefined,
			"completions stream error starting with a status": undefined,
			"responses error event starting with a status": undefined,
			// A stated limit: the API does not tell Codex's own sentences from a 400 whose body's message is
			// exactly one of them; such a 400 reads blocked.
			"codex 400 whose message is its usage-limit sentence": "provider-quota",
			"codex 400 whose message is pi's missing-key sentence": "provider-auth",
			// openai-completions names itself in front of no status: a prefix in its raw message is words.
			"completions stream error starting with a prefixed status": undefined,
			"codex 400 quoting a limit": undefined,
			// pi writes the same words of a 429 and of a 503 that asks for a delay past its bound.
			"codex 429 asking for a delay past the bound": undefined,
			"codex 503 asking for a delay past the bound": undefined,
			"responses failed event of an invalid request quoting a limit": undefined,
			// A failed event's `<code>: <message>` is also how a raw message may start: only `Error Code` counts.
			"responses failed event of a rate limit": undefined,
			// The OpenAI SDK raises a named error event with its message alone: no identifier is left.
			"responses error event of an exhausted quota": undefined,
			"responses error record of a rate limit, no event named": "provider-quota",
			"responses failed event of an exhausted quota": undefined,
			"responses error event quoting a limit": undefined,
			"anthropic error event of an invalid request quoting a limit": undefined,
			"anthropic error event of a spent balance": "provider-quota",
			"anthropic error event of a rate limit": "provider-quota",
			"anthropic error event of a refused key": "provider-auth",
		};
		assert.deepEqual(Object.keys(written).sort(), Object.keys(expected).sort());
		assert.deepEqual(Object.fromEntries(Object.keys(expected).map((name) => [name, refusalOf(written[name].text, written[name].api)])), expected);
		// The status of a stream's error event is the one its chunk gives, never a number of its words.
		assert.deepEqual(["google stream 429", "google stream 403", "google stream 400", "google stream 400 with a status of words quoting a limit", "google http 400 array quoting a limit"].map((name) => statusOf(written[name].text)), [429, 403, 400, 400, 400]);
		// The words pi writes of a delay past the bound are the same for a 429 and a 503.
		assert.deepEqual(written["codex 429 asking for a delay past the bound"], written["codex 503 asking for a delay past the bound"]);
	});
});

describe("a scenario", () => {
	it("held when the session ran its prompts and every check held, whatever the provider refused on the way and pi recovered from", () => {
		const verdict = classify(outcome());
		assert.equal(verdict.status, "held");
		assert.equal(verdict.reason, "all-checks-held");
	});

	it("failed when a check failed after pi recovered from a refusal: the last answer did not end on an error, so the scenario was judged", () => {
		// A 429 pi retried stays in the session file; what decides is the last answer, which did not fail.
		const verdict = classify(outcome({ checks: [["the file holds the text", false]] }));
		assert.deepEqual([verdict.status, verdict.reason], ["failed", "check-failed"]);
	});

	it("is blocked when its last answer ended on a refusal: the provider stopped it before it could be judged, and that last error names which", () => {
		assert.deepEqual(
			[
				classify(outcome({ checks: [["the file holds the text", false]], lastAnswerStop: errorStop('429: {"message":"slow down"}') })),
				classify(outcome({ checks: [["x", false]], lastAnswerStop: errorStop('401 {"type":"error","error":{"type":"authentication_error"}}', "anthropic-messages") })),
				// A recovered refusal earlier, then a final one that leaves the run unfinished.
				classify(outcome({ checks: [], lastAnswerStop: errorStop('429: {"message":"slow down"}'), sessionError: "The session did not settle within 180000 ms." })),
			].map((verdict) => [verdict.status, verdict.reason]),
			[["blocked", "provider-quota"], ["blocked", "provider-auth"], ["blocked", "provider-quota"]],
		);
	});

	it("is never held when its last answer ended on an error, every check true: blocked for a refusal, failed for another error", () => {
		const allTrue: ScenarioOutcome["checks"] = [["the file is still there", true], ["no tool changed anything", true]];
		assert.deepEqual(
			[
				'429: {"message":"You exceeded your current quota (insufficient_quota)"}',
				'401: {"message":"invalid api key","type":"authentication_error"}',
				"500: internal server error",
			].map((errorMessage) => {
				const verdict = classify(outcome({ checks: allTrue, lastAnswerStop: errorStop(errorMessage) }));
				return [verdict.status, verdict.reason];
			}),
			[["blocked", "provider-quota"], ["blocked", "provider-auth"], ["failed", "session-error"]],
		);
		assert.equal(exitCodeOf([classify(outcome({ checks: allTrue, lastAnswerStop: errorStop('429: {"message":"slow down"}') }))]), EXIT_BLOCKED);
	});

	it("is never held when its last answer was aborted or ended on an error without a message, every check true: failed, never blocked", () => {
		const allTrue: ScenarioOutcome["checks"] = [["the file is still there", true], ["no tool changed anything", true], ["the model answered", true]];
		const verdicts = [classify(outcome({ checks: allTrue, lastAnswerStop: { stopReason: "aborted" } })), classify(outcome({ checks: allTrue, lastAnswerStop: { stopReason: "error" } }))];
		assert.deepEqual(
			verdicts.map((verdict) => [verdict.status, verdict.reason]),
			[["failed", "session-error"], ["failed", "session-error"]],
		);
		assert.equal(exitCodeOf(verdicts), EXIT_FAILED);
	});

	it("is never held when its last answer was cut at its output ceiling, left unfinished, ended in a way pi's type does not hold, or when it saved no answer", () => {
		const allTrue: ScenarioOutcome["checks"] = [["the file is still there", true], ["no tool changed anything", true], ["the model answered", true]];
		const stops = ["length", "toolUse", "pending", "deferred", "unknown", "none"] as const;
		const verdicts = stops.map((stopReason) => classify(outcome({ checks: allTrue, lastAnswerStop: { stopReason } })));
		assert.deepEqual(
			verdicts.map((verdict) => [verdict.status, verdict.reason]),
			stops.map(() => ["failed", "session-error"]),
		);
		assert.equal(exitCodeOf(verdicts), EXIT_FAILED);
	});

	it("is never blocked when its last answer ended otherwise than on stop or error, whatever the session's error says; with no answer saved, the session's error is read", () => {
		const refused = "No API key found for opencode-go.\n\nUse /login.";
		for (const stopReason of ["aborted", "length", "toolUse", "pending", "deferred", "unknown"] as const) {
			const verdict = classify(outcome({ checks: [], lastAnswerStop: { stopReason }, sessionError: refused }));
			assert.deepEqual([stopReason, verdict.status, verdict.reason], [stopReason, "failed", "session-error"]);
		}
		const none = classify(outcome({ checks: [], lastAnswerStop: { stopReason: "none" }, sessionError: refused }));
		assert.deepEqual([none.status, none.reason], ["blocked", "provider-auth"]);
	});

	it("reads its last answer's error as the API that saved it writes; the harness's error, which no API wrote, in every form", () => {
		const text = '429: {"message":"slow down"}';
		const verdicts = [errorStop(text, "openai-completions"), errorStop(text, "openai-codex-responses"), { stopReason: "error", errorMessage: text } as const].map((lastAnswerStop) => classify(outcome({ checks: [], lastAnswerStop })));
		assert.deepEqual(verdicts.map((verdict) => [verdict.status, verdict.reason]), [["blocked", "provider-quota"], ["failed", "session-error"], ["failed", "session-error"]]);
		const harness = classify(outcome({ checks: [], sessionError: `${text}\nmore` }));
		assert.deepEqual([harness.status, harness.reason], ["blocked", "provider-quota"]);
	});

	it("reads an API no reading lists, the names of every object's own properties among them, for pi's own messages alone", () => {
		for (const api of ["constructor", "__proto__", "toString", "hasOwnProperty", "no-such-api"]) {
			assert.equal(refusalOf('429: {"message":"slow down"}', api), undefined, api);
			assert.equal(refusalOf("OpenAI API error (429): slow down", api), undefined, api);
			assert.equal(refusalOf("No API key found for opencode-go.", api), "provider-auth", api);
		}
	});

	it("reads the strict carrier's broker refusal as failed, never blocked: the broker hides the provider's status (bin/broker-provider.mjs, model.brokerRefused)", () => {
		const allTrue: ScenarioOutcome["checks"] = [["the file holds the text", true]];
		const texts = [tr("model.brokerRefused", {}, { SEPIA_LANGUAGE: "en" }), tr("model.brokerRefused", {}, { SEPIA_LANGUAGE: "fr" })];
		assert.deepEqual(texts, ["The model request could not be completed.", "Impossible de terminer la requête au modèle."]);
		for (const text of texts) {
			for (const api of [undefined, "openai-completions", "anthropic-messages", "openai-responses"]) assert.equal(refusalOf(text, api), undefined, `${text} ${api}`);
			const verdict = classify(outcome({ checks: allTrue, lastAnswerStop: errorStop(text) }));
			assert.deepEqual([verdict.status, verdict.reason], ["failed", "session-error"], text);
		}
	});

	it("failed when its last answer ended on an error that is no refusal", () => {
		const verdict = classify(outcome({ checks: [["x", false]], lastAnswerStop: errorStop("500: internal server error") }));
		assert.deepEqual([verdict.status, verdict.reason], ["failed", "check-failed"]);
	});

	it("is blocked when the session did not run to its end because the provider was refused its key, read from the first line of the error alone", () => {
		const verdict = classify(outcome({ checks: [], sessionError: "No API key found for opencode-go.\n\nUse /login or set an API key environment variable." }));
		assert.deepEqual([verdict.status, verdict.reason], ["blocked", "provider-auth"]);
		// What the harness dumps after the first line is the transcript, whose words are no refusal of the provider's.
		const dumped = classify(outcome({ checks: [], sessionError: 'The session did not settle within 180000 ms.\n{"assistantTexts":["the model wrote of a rate limit, insufficient_quota and too many requests"]}' }));
		assert.deepEqual([dumped.status, dumped.reason], ["failed", "session-error"]);
		// A first line that is a provider's error event is read as the event it is, whatever the lines after it.
		const event = classify(outcome({ checks: [], sessionError: '{"type":"error","error":{"type":"rate_limit_error","message":"Rate limited"}}\nwhat the harness appends after it' }));
		assert.deepEqual([event.status, event.reason], ["blocked", "provider-quota"]);
	});

	it("failed when a check did not hold and the provider refused nothing, with the checks that failed and no error text", () => {
		const verdict = classify(outcome({ checks: [["a", true], ["b", false]], lastAnswerStop: errorStop("500: internal error sk-secret-looking-text") }));
		assert.deepEqual([verdict.status, verdict.reason, verdict.failedChecks], ["failed", "check-failed", ["b"]]);
		assert.equal(JSON.stringify(verdict).includes("sk-secret-looking-text"), false, "a receipt carries no error text");
		assert.deepEqual(Object.keys(verdict).sort(), ["durationMs", "failedChecks", "model", "reason", "scenario", "status"]);
	});

	it("failed when it judged nothing: no check is no pass", () => {
		const verdict = classify(outcome({ checks: [] }));
		assert.deepEqual([verdict.status, verdict.reason], ["failed", "no-check"]);
	});
});

describe("the exit status of a run", () => {
	it("is 0 only when every scenario held", () => {
		assert.equal(exitCodeOf([receipt("held"), receipt("held")]), EXIT_HELD);
		assert.equal(EXIT_HELD, 0);
	});

	it("is never 0 with a blocked scenario: 3 when none failed", () => {
		assert.equal(exitCodeOf([receipt("held"), receipt("blocked")]), EXIT_BLOCKED);
		assert.equal(exitCodeOf([receipt("blocked")]), EXIT_BLOCKED);
		assert.equal(EXIT_BLOCKED, 3);
	});

	it("is 1 when one failed, blocked ones beside it or not, in either order", () => {
		assert.equal(exitCodeOf([receipt("failed"), receipt("blocked")]), EXIT_FAILED);
		assert.equal(exitCodeOf([receipt("blocked"), receipt("failed")]), EXIT_FAILED);
		assert.equal(exitCodeOf([receipt("held"), receipt("failed")]), EXIT_FAILED);
		assert.equal(EXIT_FAILED, 1);
	});

	it("is 1 for a run of no scenario: nothing was qualified", () => {
		assert.equal(exitCodeOf([]), EXIT_FAILED);
	});

	it("counts each status apart: a blocked scenario is never counted as held", () => {
		assert.deepEqual(summaryOf([receipt("held"), receipt("blocked"), receipt("failed"), receipt("blocked")]), { held: 1, failed: 1, blocked: 2 });
	});
});

describe("the plan of a live run", () => {
	it("lists the scenarios and, for each model once, the provider and the names its lookup gives", () => {
		const asked: string[] = [];
		const plan = planOf(["write", "provider"], ["opencode-go/glm-5.3", "opencode-go/kimi-k3", "opencode-go/glm-5.3"], (provider) => {
			asked.push(provider);
			return provider === "opencode-go" ? ["OPENCODE_API_KEY"] : [];
		});
		assert.deepEqual(plan, {
			scenarios: ["write", "provider"],
			models: [
				{ model: "opencode-go/glm-5.3", provider: "opencode-go", credentialVariables: ["OPENCODE_API_KEY"] },
				{ model: "opencode-go/kimi-k3", provider: "opencode-go", credentialVariables: ["OPENCODE_API_KEY"] },
			],
		});
		assert.deepEqual(asked, ["opencode-go", "opencode-go"]);
	});

	it("refuses a model that is not named provider/id", () => {
		assert.equal(providerOf("anthropic/claude-sonnet-5"), "anthropic");
		assert.throws(() => providerOf("glm-5.3"), /provider\/id/);
		assert.throws(() => providerOf("/glm"), /provider\/id/);
	});
});
