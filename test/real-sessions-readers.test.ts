/**
 * What the sessions against a real model read (test/real/readers.ts): the last answer of a session
 * file decides, a file that cannot be read leaves the scenario unjudged without stopping the run,
 * and the plan names a provider's credential variables without reading the environment.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { afterReading, credentialVariablesOf, lastAnswerError } from "./real/readers.ts";

const line = (message: Record<string, unknown>) => JSON.stringify({ type: "message", message });

describe("the error that stopped a session", () => {
	it("is the error of the last answer only: a refusal pi recovered from before a later answer is none", () => {
		const recovered = [line({ role: "user", content: "go" }), line({ role: "assistant", stopReason: "error", errorMessage: "429: slow down" }), line({ role: "assistant", stopReason: "stop", content: [] })].join("\n");
		assert.equal(lastAnswerError(recovered), undefined);
		const stopped = [line({ role: "assistant", stopReason: "stop", content: [] }), line({ role: "user", content: "again" }), line({ role: "assistant", stopReason: "error", errorMessage: "401 invalid key" })].join("\n");
		assert.equal(lastAnswerError(stopped), "401 invalid key");
	});

	it("passes over a line that is no JSON and a record that is no answer", () => {
		const text = [line({ role: "assistant", stopReason: "error", errorMessage: "429: slow down" }), "{ not json", line({ role: "toolResult", content: "x" }), ""].join("\n");
		assert.equal(lastAnswerError(text), "429: slow down");
	});
});

describe("a session file that cannot be read", () => {
	it("leaves the scenario unjudged with an error of its own, and the run goes on", () => {
		const read = () => {
			throw new Error("EACCES: permission denied");
		};
		assert.deepEqual(afterReading(read, [["a check", true]], undefined), { checks: [], sessionError: "the session file could not be read: EACCES: permission denied" });
		// The error the session already had is kept.
		assert.deepEqual(afterReading(read, [], "The session did not settle"), { checks: [], sessionError: "The session did not settle" });
	});

	it("is read for its last error otherwise, the checks kept", () => {
		assert.deepEqual(afterReading(() => "429: slow down", [["a check", false]], undefined), { checks: [["a check", false]], lastProviderError: "429: slow down" });
		assert.deepEqual(afterReading(() => undefined, [["a check", true]], undefined), { checks: [["a check", true]] });
	});
});

describe("the credential variables of the plan", () => {
	it("are named without reading the environment: a variable that is not set is named all the same", () => {
		const saved = process.env.OPENCODE_API_KEY;
		delete process.env.OPENCODE_API_KEY;
		try {
			assert.deepEqual(credentialVariablesOf("opencode-go"), ["OPENCODE_API_KEY"]);
		} finally {
			if (saved !== undefined) process.env.OPENCODE_API_KEY = saved;
		}
	});

	it("are none for a provider pi knows no variable of", () => {
		assert.deepEqual(credentialVariablesOf("no-such-provider"), []);
	});
});
