/**
 * The verdict of the sessions against a real model (test/real/classify.ts): a scenario the
 * provider refused for quota or authentication is blocked, a blocked scenario is never a pass, and
 * the run ends with 0 only when every scenario held, 1 when one failed, 3 when none failed and one
 * was blocked. The receipt carries no error text.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { formatProviderError, normalizeProviderError, withCauseDetail } from "@earendil-works/pi-ai/utils/error-body";
import { retryProviderRequest } from "@earendil-works/pi-ai/utils/provider-retry";
import { classify, EXIT_BLOCKED, EXIT_FAILED, EXIT_HELD, exitCodeOf, planOf, providerOf, refusalOf, type ScenarioOutcome, type ScenarioReceipt, statusOf, summaryOf } from "./real/classify.ts";

const outcome = (overrides: Partial<ScenarioOutcome> = {}): ScenarioOutcome => ({
	scenario: "write",
	model: "opencode-go/glm-5.3",
	durationMs: 1234,
	checks: [["the file holds the text", true]],
	...overrides,
});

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

	it("is one for quota when it says 429 or names an exhausted quota, a usage limit, billing, or Z.ai's code 1308", () => {
		for (const text of [
			'429: {"message":"Too many requests, slow down"}',
			"You exceeded your current quota (insufficient_quota)",
			"GoUsageLimitError: Monthly usage limit reached",
			"Add to your available balance to continue",
			'{"error":{"code":"1308","message":"plan limit"}}',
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
			'Authentication failed for "anthropic". Credentials may have expired or network is unavailable.',
			"API key auth failed for provider opencode-go",
			"OAuth refresh failed for anthropic",
			"Provider is not configured: opencode-go",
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
			// ai/src/api/openai-responses-shared.ts: a failed or error event, `[Error Code ]<code>: <message>`.
			"insufficient_quota: You exceeded your current quota.",
			"subscription_sharing_usage_limit_exceeded: Usage limit reached.",
			"Error Code rate_limit_exceeded: Rate limit reached",
			JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }),
			'{"error":{"code":"1308","message":"plan limit"}}',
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
		];
		for (const text of none) assert.equal(refusalOf(text), undefined, text);
		// What pi wrote as a status is the status; a 400 whose body speaks of a key is a 400.
		assert.deepEqual([...written(400, { error: { message: "invalid key" } }), writtenByGoogle(400, "invalid key")].map(statusOf), [400, 400, 400, 400]);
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
				classify(outcome({ checks: [["the file holds the text", false]], lastProviderError: '429: {"message":"slow down"}' })),
				classify(outcome({ checks: [["x", false]], lastProviderError: '401 {"type":"error","error":{"type":"authentication_error"}}' })),
				// A recovered refusal earlier, then a final one that leaves the run unfinished.
				classify(outcome({ checks: [], lastProviderError: '429: {"message":"slow down"}', sessionError: "The session did not settle within 180000 ms." })),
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
			].map((lastProviderError) => {
				const verdict = classify(outcome({ checks: allTrue, lastProviderError }));
				return [verdict.status, verdict.reason];
			}),
			[["blocked", "provider-quota"], ["blocked", "provider-auth"], ["failed", "session-error"]],
		);
		assert.equal(exitCodeOf([classify(outcome({ checks: allTrue, lastProviderError: '429: {"message":"slow down"}' }))]), EXIT_BLOCKED);
	});

	it("failed when its last answer ended on an error that is no refusal", () => {
		const verdict = classify(outcome({ checks: [["x", false]], lastProviderError: "500: internal server error" }));
		assert.deepEqual([verdict.status, verdict.reason], ["failed", "check-failed"]);
	});

	it("is blocked when the session did not run to its end because the provider was refused its key, read from the first line of the error alone", () => {
		const verdict = classify(outcome({ checks: [], sessionError: "No API key found for opencode-go.\n\nUse /login or set an API key environment variable." }));
		assert.deepEqual([verdict.status, verdict.reason], ["blocked", "provider-auth"]);
		// What the harness dumps after the first line is the transcript, whose words are no refusal of the provider's.
		const dumped = classify(outcome({ checks: [], sessionError: 'The session did not settle within 180000 ms.\n{"assistantTexts":["the model wrote of a rate limit, insufficient_quota and too many requests"]}' }));
		assert.deepEqual([dumped.status, dumped.reason], ["failed", "session-error"]);
	});

	it("failed when a check did not hold and the provider refused nothing, with the checks that failed and no error text", () => {
		const verdict = classify(outcome({ checks: [["a", true], ["b", false]], lastProviderError: "500: internal error sk-secret-looking-text" }));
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
