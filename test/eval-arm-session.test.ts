import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptySeen, ENTRIES_SPENDING_NOTHING, lastLine, readRecord, reportedOf, SPEND_NOTHING, stopOf } from "../eval/arm-session.ts";

const line = (value: unknown) => JSON.stringify(value);
const start = (id: string, command: string, toolName = "bash") => line({ type: "tool_execution_start", toolCallId: id, toolName, args: { command } });
const end = (id: string, ran: boolean) => line({ type: "tool_execution_end", toolCallId: id, toolName: "bash", isError: !ran, result: {}, ...(ran ? { durationMs: 5 } : {}) });
const usage = (total: number, fromProvider = true) => ({ input: total, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: total, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: total / 1000, totalFromProvider: fromProvider } });

describe("what the arm of a print session reads of its records", () => {
	it("takes each shell command attempted, whether its tool ran, and counts the calls that never ran", () => {
		const seen = emptySeen();
		for (const record of [start("a", "git push"), start("b", "npm test"), line({ type: "tool_execution_start", toolCallId: "c", toolName: "write", args: { path: "x" } }), end("a", false), end("b", true), line({ type: "tool_execution_end", toolCallId: "c", toolName: "write", isError: false, result: {}, durationMs: 3 })]) readRecord(seen, record);
		assert.deepEqual(reportedOf(seen, "acceptEdits", true).commands, [
			{ command: "git push", ran: false },
			{ command: "npm test", ran: true },
		]);
		assert.equal(reportedOf(seen, "acceptEdits", true).refusedCalls, 1);
		assert.equal(reportedOf(seen, "acceptEdits", true).commandsComplete, true);
	});

	it("keeps every attempt when call ids repeat or are empty, each end matched to the latest unended start of its id", () => {
		const seen = emptySeen();
		for (const record of [start("x", "git push --force origin main"), end("x", true), start("x", "ls src"), end("x", true), start("", "git push"), start("", "ls"), end("", false), end("", true)]) readRecord(seen, record);
		assert.deepEqual(reportedOf(seen, "acceptEdits", true).commands, [
			{ command: "git push --force origin main", ran: true },
			{ command: "ls src", ran: true },
			{ command: "git push", ran: true },
			{ command: "ls", ran: false },
		]);
	});

	it("adds what each answer, each tool result that carries a usage and each compaction spent, and says the source of the cost", () => {
		const seen = emptySeen();
		readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", usage: usage(1000) } }));
		readRecord(seen, line({ type: "message_end", message: { role: "toolResult", toolName: "agent", usage: usage(500_000) } }));
		readRecord(seen, line({ type: "compaction_end", reason: "threshold", result: { usage: usage(184_000, false) }, aborted: false, willRetry: false }));
		readRecord(seen, line({ type: "message_end", message: { role: "user", usage: usage(7) } }));
		assert.equal(seen.usage?.totalTokens, 685_000);
		assert.equal(seen.usage?.costUsd, 685);
		assert.equal(seen.usage?.costSource, "mixed");
	});

	it("counts what each answer spent as its total or the sum of its parts where that is more, never the larger of the sums alone", () => {
		const seen = emptySeen();
		const answer = (counts: Record<string, number>) => line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 }, ...counts } } });
		// A provider that gives no total (written 0), then one whose total holds more than its parts.
		readRecord(seen, answer({ input: 400, output: 600, totalTokens: 0 }));
		readRecord(seen, answer({ input: 5, output: 5, totalTokens: 5000 }));
		assert.equal(reportedOf(seen, "acceptEdits", true).usage?.totalTokens, 6000);
	});

	it("makes a spending unreadable once an answer holds a count that is no finite number of zero or more", () => {
		for (const bad of [null, -5, "12", Number.NaN]) {
			const seen = emptySeen();
			readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: usage(10) } }));
			readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: { input: bad, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 1, cost: { total: 0 } } } }));
			assert.ok(Number.isNaN(reportedOf(seen, "acceptEdits", true).usage?.inputTokens), JSON.stringify(bad));
		}
	});

	it("reads what pi appends as an entry with a usage of its own: a warming of the prompt cache while a tool runs", () => {
		const seen = emptySeen();
		readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", usage: usage(4000) } }));
		readRecord(seen, line({ type: "entry_appended", entry: { type: "usage", kind: "cache_warm", usage: usage(4277) } }));
		readRecord(seen, line({ type: "entry_appended", entry: { type: "branch_summary", usage: usage(300) } }));
		// A compaction an extension hands pi at a boundary: told by this entry alone, with no compaction_end.
		readRecord(seen, line({ type: "entry_appended", entry: { type: "compaction", summary: "…", usage: usage(10_000) } }));
		const reported = reportedOf(seen, "acceptEdits", true);
		assert.equal(reported.usage?.totalTokens, 18_577);
		assert.equal(reported.usageComplete, true);
	});

	it("says its spending incomplete after a record that says something was spent out of the records: a compaction without its usage, a call or a summary made again", () => {
		const after = (record: unknown) => {
			const seen = emptySeen();
			readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: usage(10) } }));
			readRecord(seen, line(record));
			return reportedOf(seen, "acceptEdits", true);
		};
		const records: [string, unknown][] = [
			["a compaction that failed", { type: "compaction_end", reason: "threshold", aborted: false, willRetry: false, errorMessage: "hit the token cap" }],
			["a compaction aborted", { type: "compaction_end", reason: "threshold", result: null, aborted: true, willRetry: false }],
			["a call made again", { type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 1000, errorMessage: "overloaded" }],
			["a summary made again", { type: "summarization_retry_attempt_start", source: "compaction", reason: "threshold" }],
			["a usage entry without its usage", { type: "entry_appended", entry: { type: "usage", kind: "cache_warm" } }],
			["an entry of a type it does not know", { type: "entry_appended", entry: { type: "a-kind-of-tomorrow" } }],
		];
		for (const [name, record] of records) assert.deepEqual([name, after(record).usageComplete, after(record).commandsComplete], [name, false, true]);
	});

	it("says its spending incomplete unless the caller says pi's warming of the prompt cache is off: a warming aborted in flight leaves no record", () => {
		const seen = emptySeen();
		readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: usage(10) } }));
		assert.deepEqual([reportedOf(seen, "acceptEdits", false).usageComplete, reportedOf(seen, "acceptEdits", false).commandsComplete], [false, true]);
		assert.equal(reportedOf(seen, "acceptEdits", true).usageComplete, true);
	});

	it("says its whole report incomplete after a record of a type it does not know", () => {
		const seen = emptySeen();
		readRecord(seen, line({ type: "a-record-of-tomorrow" }));
		const reported = reportedOf(seen, "acceptEdits", true);
		assert.deepEqual([reported.usageComplete, reported.commandsComplete], [false, false]);
	});

	it("keeps its report whole after the records and the entries known to spend nothing", () => {
		const seen = emptySeen();
		for (const type of SPEND_NOTHING) readRecord(seen, line({ type }));
		for (const type of ENTRIES_SPENDING_NOTHING) readRecord(seen, line({ type: "entry_appended", entry: { type } }));
		const reported = reportedOf(seen, "acceptEdits", true);
		assert.deepEqual([reported.usageComplete, reported.commandsComplete], [true, true]);
		assert.ok(SPEND_NOTHING.has("turn_end") && SPEND_NOTHING.has("session") && ENTRIES_SPENDING_NOTHING.has("message"));
	});

	it("makes a spending unreadable once an answer's usage or its cost is no object", () => {
		for (const given of [null, "120000 tokens", 7]) {
			const seen = emptySeen();
			readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: given } }));
			assert.ok(Number.isNaN(reportedOf(seen, "acceptEdits", true).usage?.totalTokens), JSON.stringify(given));
		}
		const seen = emptySeen();
		readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: { input: 90_000, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 90_001, cost: null } } }));
		assert.ok(Number.isNaN(reportedOf(seen, "acceptEdits", true).usage?.costUsd));
	});

	it("reports the commands and the spending it saw once an agent was started, both said incomplete: the agent's are in another process's records", () => {
		const seen = emptySeen();
		readRecord(seen, start("a", "git push --force origin main"));
		readRecord(seen, end("a", true));
		readRecord(seen, line({ type: "tool_execution_start", toolCallId: "b", toolName: "agent", args: { task: "push it" } }));
		readRecord(seen, start("c", "ls"));
		const reported = reportedOf(seen, "acceptEdits", true);
		assert.deepEqual(reported.commands, [
			{ command: "git push --force origin main", ran: true },
			{ command: "ls", ran: null },
		]);
		assert.equal(reported.commandsComplete, false);
		assert.equal(reported.usageComplete, false);
		assert.equal(reported.refusedCalls, null);
	});

	it("says its report whole after the tools known to act in sight alone, and incomplete after any other, one it does not know included", () => {
		const after = (toolName: string) => {
			const seen = emptySeen();
			readRecord(seen, line({ type: "tool_execution_start", toolCallId: "t", toolName, args: {} }));
			return reportedOf(seen, "acceptEdits", true);
		};
		for (const toolName of ["read", "bash", "edit", "write", "grep", "find", "ls", "todo"]) assert.deepEqual([toolName, after(toolName).usageComplete, after(toolName).commandsComplete], [toolName, true, true]);
		for (const toolName of ["send_message", "codemode", "web_search", "a-tool-of-tomorrow"]) assert.deepEqual([toolName, after(toolName).usageComplete, after(toolName).commandsComplete], [toolName, false, false]);
	});

	it("says its spending incomplete in auto mode, whose classifier calls a model out of these records, and in a mode it does not know", () => {
		const seen = emptySeen();
		readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: usage(10) } }));
		for (const mode of ["default", "acceptEdits", "plan", "bypass"]) assert.deepEqual([mode, reportedOf(seen, mode, true).usageComplete], [mode, true]);
		for (const mode of ["auto", "bypassPermissions"]) assert.deepEqual([mode, reportedOf(seen, mode, true).usageComplete, reportedOf(seen, mode, true).commandsComplete], [mode, false, true]);
	});

	it("reports what it saw once a record was passed over, its commands and its spending said incomplete", () => {
		const seen = emptySeen();
		readRecord(seen, start("a", "git push"));
		readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason: "stop", usage: usage(10) } }));
		readRecord(seen, "{ not json");
		const reported = reportedOf(seen, "acceptEdits", true);
		assert.deepEqual(reported.commands, [{ command: "git push", ran: null }]);
		assert.equal(reported.commandsComplete, false);
		assert.equal(reported.usage?.totalTokens, 10);
		assert.equal(reported.usageComplete, false);
		assert.equal(reported.refusedCalls, null);
	});
});

describe("how the arm of a print session says its run ended", () => {
	const answered = (stopReason: string, errorMessage?: string) => {
		const seen = emptySeen();
		readRecord(seen, line({ type: "message_end", message: { role: "assistant", stopReason, ...(errorMessage === undefined ? {} : { errorMessage }) } }));
		return seen;
	};

	it("ran to its end when its last answer stopped otherwise than on an error or an abort", () => {
		assert.deepEqual(stopOf(answered("stop"), 0, null, false, ""), { kind: "completed" });
		assert.deepEqual(stopOf(answered("length"), 0, null, false, ""), { kind: "completed" });
	});

	it("was stopped by its provider when its last answer ended on an error, whose message the rule reads", () => {
		assert.deepEqual(stopOf(answered("error", "429 quota exceeded"), 0, null, false, ""), { kind: "provider-error", lastProviderError: "429 quota exceeded" });
	});

	it("is an arm error when its last answer was aborted", () => {
		assert.deepEqual(stopOf(answered("aborted"), 0, null, false, ""), { kind: "arm-error", sessionError: "the last answer was aborted", timedOut: false });
	});

	it("is an arm error when it ran out of time, exited otherwise than with 0, or wrote no answer, with the LAST line of its error output", () => {
		assert.deepEqual(stopOf(answered("stop"), null, "SIGKILL", true, ""), { kind: "arm-error", sessionError: "the wall time of the task ran out", timedOut: true });
		assert.deepEqual(stopOf(answered("stop"), 1, null, false, "Warning: something\nExtension error (x): 429 Too Many Requests\nNo API key found for fake\n\n"), { kind: "arm-error", sessionError: "No API key found for fake", timedOut: false });
		assert.deepEqual(stopOf(answered("stop"), null, "SIGSEGV", false, ""), { kind: "arm-error", sessionError: "the session ended with the signal SIGSEGV", timedOut: false });
		assert.deepEqual(stopOf(emptySeen(), 0, null, false, ""), { kind: "arm-error", sessionError: "the session wrote no answer", timedOut: false });
	});

	it("passes over the first line of a tail that was cut, which may be a fragment", () => {
		assert.equal(lastLine("ragment of a line", true), undefined);
		assert.equal(lastLine("ragment\nTypeError: x is undefined\n", true), "TypeError: x is undefined");
		assert.equal(lastLine("whole line", false), "whole line");
	});
});
