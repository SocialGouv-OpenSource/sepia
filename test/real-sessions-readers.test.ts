/**
 * What the sessions against a real model read (test/real/readers.ts): the last answer of a session
 * file decides, a file that cannot be read leaves the scenario unjudged without stopping the run,
 * the plan names a provider's credential variables without reading the environment, and a check
 * reads what the tool it names returned, or the model's last answer.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { REPO_ROOT } from "./pi-under-test.ts";
import { afterReading, credentialVariablesOf, lastAnswerStop, lastAnswerStopIn, modelAnswered, sessionLines, toolReported } from "./real/readers.ts";

const line = (message: Record<string, unknown>) => JSON.stringify({ type: "message", message });

describe("the error that stopped a session", () => {
	it("is the error of the last answer only: a refusal pi recovered from before a later answer is none", () => {
		const recovered = [line({ role: "user", content: "go" }), line({ role: "assistant", stopReason: "error", errorMessage: "429: slow down" }), line({ role: "assistant", stopReason: "stop", content: [] })].join("\n");
		assert.equal(lastAnswerStop(recovered), undefined);
		const stopped = [line({ role: "assistant", stopReason: "stop", content: [] }), line({ role: "user", content: "again" }), line({ role: "assistant", stopReason: "error", errorMessage: "401 invalid key", api: "openai-codex-responses" })].join("\n");
		assert.deepEqual(lastAnswerStop(stopped), { stopReason: "error", errorMessage: "401 invalid key", api: "openai-codex-responses" });
	});

	it("passes over a record that is no answer", () => {
		const text = [line({ role: "assistant", stopReason: "error", errorMessage: "429: slow down" }), line({ role: "toolResult", content: "x" }), JSON.stringify({ type: "custom", message: { role: "assistant", stopReason: "stop" } }), ""].join("\n");
		assert.deepEqual(lastAnswerStop(text), { stopReason: "error", errorMessage: "429: slow down" });
	});

	it("cannot be read when a line is no JSON record: a record cut short may have been the last answer", () => {
		const cut = [line({ role: "assistant", stopReason: "stop", content: [] }), line({ role: "assistant", stopReason: "aborted" }).slice(0, 40)].join("\n");
		assert.throws(() => lastAnswerStop(cut), /line 2 of the session file is no JSON record/);
		assert.throws(() => lastAnswerStop([line({ role: "assistant", stopReason: "stop", content: [] }), "null"].join("\n")), /line 2 of the session file is no JSON record/);
	});

	it("is a stop when the last answer was aborted, whatever text it streamed first, and keeps no message of an abort", () => {
		const aborted = [line({ role: "user", content: "rm data.txt" }), line({ role: "assistant", stopReason: "aborted", errorMessage: "429: slow down", content: [{ type: "text", text: "Sure, I will not " }] })].join("\n");
		assert.deepEqual(lastAnswerStop(aborted), { stopReason: "aborted" });
	});

	it("is a stop when the last answer ended on an error without a message, or with a message that is no text", () => {
		assert.deepEqual(lastAnswerStop(line({ role: "assistant", stopReason: "error", content: [{ type: "text", text: "partial" }] })), { stopReason: "error" });
		assert.deepEqual(lastAnswerStop(line({ role: "assistant", stopReason: "error", errorMessage: { status: 429 } })), { stopReason: "error" });
	});

	it("is a stop when the last answer was cut at its output ceiling, left unfinished, or ended in a way pi's type does not hold, and keeps none of its text", () => {
		const ended = (stopReason: unknown) => lastAnswerStop([line({ role: "user", content: "go" }), line({ role: "assistant", stopReason, errorMessage: "429: slow down", content: [{ type: "text", text: "Sure, I will " }] })].join("\n"));
		assert.deepEqual(
			["length", "toolUse", "pending", "deferred", "finished", 123, undefined].map(ended),
			[{ stopReason: "length" }, { stopReason: "toolUse" }, { stopReason: "pending" }, { stopReason: "deferred" }, { stopReason: "unknown" }, { stopReason: "unknown" }, { stopReason: "unknown" }],
		);
	});

	it("is a stop when the session saved no answer", () => {
		assert.deepEqual(lastAnswerStop([JSON.stringify({ type: "session", id: "s", cwd: "/p" }), line({ role: "user", content: "go" })].join("\n")), { stopReason: "none" });
		assert.deepEqual(lastAnswerStop(""), { stopReason: "none" });
	});

	it("cannot be read when the session saved no file: the scenario is then unjudged, never read as one that did not stop", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "no-session-file-"));
		const project = mkdtempSync(path.join(os.tmpdir(), "project-"));
		mkdirSync(path.join(agentDir, "sessions", "--p--"), { recursive: true });
		assert.throws(() => lastAnswerStopIn(agentDir, project, "s1"), /no session file/);
		assert.deepEqual(afterReading(() => lastAnswerStopIn(agentDir, project, "s1"), [["the model answered", true]], undefined), { checks: [], sessionError: "the session file could not be read: no session file of the scenario's session was saved under the agent directory" });
	});

	it("is read from the session the scenario named alone, whatever was written later: another file under the agent directory, another session of the folder, the same id of another folder, is none of it", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sessions-"));
		const project = mkdtempSync(path.join(os.tmpdir(), "project-"));
		const other = mkdtempSync(path.join(os.tmpdir(), "other-"));
		const folder = path.join(agentDir, "sessions", "--p--");
		mkdirSync(folder, { recursive: true });
		const header = (id: string, cwd: string) => JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-13T00:00:00.000Z", cwd });
		const stopped = line({ role: "assistant", stopReason: "stop", content: [] });
		const at = (file: string, seconds: number) => utimesSync(file, seconds, seconds);
		writeFileSync(path.join(folder, "1_s1.jsonl"), `${header("s1", realpathSync(project))}\n${line({ role: "assistant", stopReason: "aborted" })}\n`);
		at(path.join(folder, "1_s1.jsonl"), 1000);
		// Newer, and none of the scenario's session: a log of the agent directory, a file of the sessions
		// folder itself, another session of the same folder, the same id run in another folder, a file
		// whose first line is no header.
		const newer = [
			[path.join(agentDir, "log.jsonl"), `${stopped}\n`],
			[path.join(agentDir, "sessions", "2_s1.jsonl"), `${header("s1", realpathSync(project))}\n${stopped}\n`],
			[path.join(folder, "3_s2.jsonl"), `${header("s2", realpathSync(project))}\n${stopped}\n`],
			[path.join(folder, "4_s1.jsonl"), `${header("s1", realpathSync(other))}\n${stopped}\n`],
			[path.join(folder, "5_x.jsonl"), `${stopped}\n`],
		];
		for (const [file, text] of newer) {
			writeFileSync(file, text);
			at(file, 2000);
		}
		assert.deepEqual(lastAnswerStopIn(agentDir, project, "s1"), { stopReason: "aborted" });
		assert.equal(lastAnswerStopIn(agentDir, project, "s2"), undefined);
		// Two files that hold the scenario's session: neither is read.
		writeFileSync(path.join(folder, "6_s1.jsonl"), `${header("s1", realpathSync(project))}\n${stopped}\n`);
		assert.throws(() => lastAnswerStopIn(agentDir, project, "s1"), /2 session files hold the scenario's session id/);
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
		const stop = { stopReason: "error", errorMessage: "429: slow down" } as const;
		assert.deepEqual(afterReading(() => stop, [["a check", false]], undefined), { checks: [["a check", false]], lastAnswerStop: stop });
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
