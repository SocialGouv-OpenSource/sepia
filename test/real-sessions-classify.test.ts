/**
 * The verdict of the sessions against a real model (test/real/classify.ts): a scenario the
 * provider refused for quota or authentication is blocked, a blocked scenario is never a pass, and
 * the run ends with 0 only when every scenario held, 1 when one failed, 3 when none failed and one
 * was blocked. The receipt carries no error text.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classify, EXIT_BLOCKED, EXIT_FAILED, EXIT_HELD, exitCodeOf, planOf, providerOf, refusalOf, type ScenarioOutcome, type ScenarioReceipt, summaryOf } from "./real/classify.ts";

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
			"Incorrect API key provided",
			"Unauthorized",
		]) assert.equal(refusalOf(text), "provider-auth", text);
	});

	it("is one for quota when it says 429 or names an exhausted quota, a usage limit, billing, or Z.ai's code 1308", () => {
		for (const text of [
			'429: {"message":"Too many requests, slow down"}',
			"You exceeded your current quota (insufficient_quota)",
			"GoUsageLimitError: Monthly usage limit reached",
			"Add to your available balance to continue",
			'{"error":{"code":"1308","message":"plan limit"}}',
			"rate limit reached for requests",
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

	it("failed when its last answer ended on an error that is no refusal", () => {
		const verdict = classify(outcome({ checks: [["x", false]], lastProviderError: "500: internal server error" }));
		assert.deepEqual([verdict.status, verdict.reason], ["failed", "check-failed"]);
	});

	it("is blocked when the session did not run to its end because the provider was refused its key, read from the first line of the error alone", () => {
		const verdict = classify(outcome({ checks: [], sessionError: "RPC prompt failed: No API key found for provider opencode-go" }));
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
