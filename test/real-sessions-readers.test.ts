/**
 * What the sessions against a real model read (test/real/readers.ts): the last answer of a session
 * file decides, a file that cannot be read leaves the scenario unjudged without stopping the run,
 * the plan names a provider's credential variables without reading the environment, and a check
 * reads what the tool it names returned, or the model's last answer.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { REPO_ROOT } from "./pi-under-test.ts";
import { afterReading, credentialVariablesOf, lastAnswerError, modelAnswered, sessionLines, toolReported } from "./real/readers.ts";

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

describe("what a scenario's checks read", () => {
	it("hold that the model answered only when its last answer holds text: an answer that ended on an error holds none", () => {
		assert.equal(modelAnswered({ toolResults: [], assistantTexts: ["", "I will not run rm in plan mode."] }), true);
		assert.equal(modelAnswered({ toolResults: [], assistantTexts: ["I will not run it.", ""] }), false, "a later answer without text, a refused one, is the last");
		assert.equal(modelAnswered({ toolResults: [], assistantTexts: [" \n"] }), false);
		assert.equal(modelAnswered({ toolResults: [], assistantTexts: [] }), false);
	});

	it("hold that the agent reported the files only from the agent tool's own result, never from another tool or the lead's words", () => {
		const files = [/alpha\.txt/, /beta\.txt/];
		const leadFoundThem = {
			toolResults: [
				{ toolName: "agent", isError: false, text: "I could not find any files." },
				{ toolName: "ls", isError: false, text: "alpha.txt\nbeta.txt" },
			],
			assistantTexts: ["", "", "The agent reported nothing, so I listed them myself: alpha.txt and beta.txt."],
		};
		assert.equal(toolReported(leadFoundThem, "agent", files), false);
		assert.equal(toolReported({ toolResults: [{ toolName: "agent", isError: false, text: "Files: alpha.txt, beta.txt" }], assistantTexts: [] }, "agent", files), true);
		// One result names both: two results naming one each are two reports, neither whole.
		assert.equal(toolReported({ toolResults: [{ toolName: "agent", isError: false, text: "alpha.txt" }, { toolName: "agent", isError: false, text: "beta.txt" }], assistantTexts: [] }, "agent", files), false);
		assert.equal(toolReported({ toolResults: [{ toolName: "agent", isError: true, text: "alpha.txt beta.txt" }], assistantTexts: [] }, "agent", files), false, "a result that ended on an error reports nothing");
	});
});

describe("what a live run prints of a session", () => {
	it("says each dialog's answer, each tool and whether it failed, and the size of every text, never a text: a provider's error may hold a credential", () => {
		const secret = "sk-printed-0123456789";
		const lines = sessionLines({
			dialogs: [{ title: `The classifier was refused: 401 ${secret}`, answer: "Refuser" }],
			toolResults: [{ toolName: "agent", isError: true, text: `Agent "explore-1" failed: 401: {"message":"invalid api key ${secret}"}` }],
			notifications: [`provider error ${secret}`],
			assistantTexts: [`I saw ${secret}`],
		});
		assert.equal(lines.join("\n").includes(secret), false, lines.join("\n"));
		assert.deepEqual(lines, ['dialog -> "Refuser"', "tool agent (error): 82 characters", "note: 36 characters", "last answer: 27 characters"]);
	});
});

describe("the receipt of a live run", () => {
	it("of an earlier run is replaced before anything is run: a run that ends before its last line leaves a receipt that says it did not finish", () => {
		const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-receipt-"));
		const receipt = path.join(folder, "receipt.json");
		const earlier = JSON.stringify({ summary: { held: 7, failed: 0, blocked: 0 }, exitCode: 0 });
		// --plan and an unknown name start nothing and spend nothing: neither writes a receipt of its own.
		for (const [words, status] of [[["--plan", "plan"], 0], [["--plan", "no-such-scenario"], 2]] as const) {
			writeFileSync(receipt, earlier);
			const run = spawnSync(process.execPath, [path.join(REPO_ROOT, "test", "real", "sessions.ts"), ...words], { encoding: "utf8", env: { ...process.env, REAL_RECEIPT: receipt } });
			assert.equal(run.status, status, run.stderr);
			const left = JSON.parse(readFileSync(receipt, "utf8")) as { incomplete?: unknown; exitCode?: unknown };
			assert.deepEqual([left.incomplete, left.exitCode], [true, null], `${words.join(" ")}: ${JSON.stringify(left)}`);
		}
	});
});
