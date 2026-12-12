/**
 * Real pi sessions against a provider that fails on purpose (test/fixtures/fault-provider.ts),
 * once for each API family pi speaks to the providers this package configures: what reaches the
 * user, what runs, what is kept, and what is retried, as pi 1.5.2 does it.
 *
 * - An error answer reaches RPC as an assistant message with stopReason "error" and its message.
 * - pi retries in two layers (docs/model-qualification.md): the provider's HTTP layer, which honours
 *   Retry-After and is off unless `retry.provider.maxRetries` is set, and the session's own, which
 *   matches the error text (429, 5xx, "overloaded", a stream that ended early…) and waits
 *   `baseDelayMs * 2^(n-1)`. Both are bounded here by the agent directory's settings, so that a test
 *   takes milliseconds per retry: RETRY below.
 * - No tool runs from arguments a stream did not finish or that are not whole JSON, and the
 *   session file still loads and the session goes on with the next good answer.
 * - An abort ends a stream that never ends within a bound.
 * - The key, given by a variable of the environment and unique to each session, appears in
 *   nothing pi writes: its output, its error output, and every file under the sandbox.
 *
 * Each session runs in bypass mode, where nothing but the guards under test holds a tool back:
 * a write that did not happen did not happen because of them.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { FAULT_FAMILIES, type FaultFamily, type FaultProvider, type FaultStep, fault, modelsEntry, startFaultProvider } from "../fixtures/fault-provider.ts";
import { LAUNCHER_CARRIES_THE_PACKAGE } from "../pi-under-test.ts";
import { createSandbox, type Sandbox } from "./harness.ts";
import { RpcSession, textOf } from "../fixtures/fault-session.ts";

/** The variable models.json names for the key: its value is never written to a file. */
const KEY_VARIABLE = "FAULT_PROVIDER_API_KEY";
/** pi's own retries, made fast and few: three at most, 20, 40 then 80 ms apart, none above 100 ms. */
const RETRY = { enabled: true, maxRetries: 3, baseDelayMs: 20, maxAgentDelayMs: 100 };
/** How long an abort may take to end a run that waits on a stream. */
const ABORT_BOUND_MS = 5_000;
/** The file a tool call of the script would write: its absence is what a test asserts. */
const MARKER = "marker.txt";

/** What each family says of a stream that ended before its terminal event (see the notes of the fixture). */
const CUT_MESSAGE: Record<FaultFamily, RegExp> = {
	"openai-completions": /Stream ended without finish_reason/,
	"openai-responses": /stream ended before a terminal response event/,
	"anthropic-messages": /stream ended before message_stop/,
};

interface FaultCase {
	box: Sandbox;
	provider: FaultProvider;
	key: string;
	model: string;
	sessions: RpcSession[];
	/** The session started last. */
	session: RpcSession;
	/** Start another process on the same agent directory and project, with these arguments. */
	reopen(args?: string[]): RpcSession;
}

/**
 * A sandbox whose models.json names a fault provider of `family` by the variable of its key, pi's
 * retries bounded by RETRY (and the provider layer's by `providerRetries` and `maxRetryDelayMs`),
 * and a pi in bypass mode on it, saving its session.
 */
async function faultCase(t: TestContext, family: FaultFamily, steps: FaultStep[], options: { providerRetries?: number; maxRetryDelayMs?: number; agentRetry?: Partial<typeof RETRY> } = {}): Promise<FaultCase> {
	const key = `sk-fault-${randomBytes(16).toString("hex")}`;
	// The terms of a real gateway: a session named where pi can name it, room for a model that reasons.
	const requireSessionAffinity = family !== "openai-responses";
	const provider = await startFaultProvider({ family, apiKey: key, steps, requireSessionAffinity, minOutputTokens: 2048 });
	const box = createSandbox({ script: {} });
	const name = `fault-${family}`;
	writeFileSync(path.join(box.agentDir, "models.json"), JSON.stringify({ providers: { [name]: modelsEntry(provider, KEY_VARIABLE, { requireSessionAffinity }) } }));
	const settingsFile = path.join(box.agentDir, "settings.json");
	const settings = JSON.parse(readFileSync(settingsFile, "utf8")) as Record<string, unknown>;
	settings.retry = { ...RETRY, ...options.agentRetry, provider: { maxRetries: options.providerRetries ?? 0, maxRetryDelayMs: options.maxRetryDelayMs ?? 1_000 } };
	// A request that keeps a provider's cache warm between runs would use up a step of the script.
	settings.cacheWarming = "off";
	writeFileSync(settingsFile, JSON.stringify(settings));
	box.env[KEY_VARIABLE] = key;
	// pi and the extensions write their own files under the home and the temporary directory: both
	// lie under the sandbox root, which assertNoLeak reads whole. The agent directory is named by
	// PI_CODING_AGENT_DIR, so neither moves the settings or models.json. A launcher that carries the
	// package keeps the data root of its store where the run has it, or each case would extract a store.
	const root = path.dirname(box.agentDir);
	if (LAUNCHER_CARRIES_THE_PACKAGE && box.env.XDG_DATA_HOME === undefined) box.env.XDG_DATA_HOME = path.join(os.homedir(), ".local", "share");
	box.env.HOME = path.join(root, "home");
	box.env.TMPDIR = path.join(root, "tmp");
	mkdirSync(box.env.HOME);
	mkdirSync(box.env.TMPDIR);
	const model = `${name}/main`;
	const sessions: RpcSession[] = [];
	const open = (args: string[]) => {
		const session = new RpcSession(box, ["--model", model, "--permission-mode", "bypass", ...args]);
		sessions.push(session);
		return session;
	};
	const found: FaultCase = {
		box,
		provider,
		key,
		model,
		sessions,
		session: open([]),
		reopen: (args = ["--continue"]) => {
			found.session = open(args);
			return found.session;
		},
	};
	t.after(async () => {
		await Promise.all(sessions.map((session) => session.close()));
		await provider.close();
	});
	return found;
}

/** Every regular file under a folder, by its path. */
function filesUnder(folder: string): string[] {
	return readdirSync(folder, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.join(entry.parentPath, entry.name));
}

/** The session files pi saved in the agent directory. */
function sessionFiles(box: Sandbox): string[] {
	return filesUnder(box.agentDir).filter((file) => file.endsWith(".jsonl"));
}

/**
 * Close every process, then hold what each wrote and every file of the sandbox to two facts: the
 * key appears nowhere, and the provider was sent it (or the first fact would hold of a key never used).
 */
async function assertNoLeak(found: FaultCase): Promise<void> {
	await Promise.all(found.sessions.map((session) => session.close()));
	assert.ok(found.provider.requests.length > 0 && found.provider.requests.every((request) => request.presentedKey), `every request presented the key: ${JSON.stringify(found.provider.requests)}`);
	for (const [index, session] of found.sessions.entries()) {
		assert.equal(session.stdout.includes(found.key), false, `the output of process ${index} holds the key`);
		assert.equal(session.stderr.includes(found.key), false, `the error output of process ${index} holds the key`);
	}
	const root = path.dirname(found.box.agentDir);
	const holding = filesUnder(root).filter((file) => readFileSync(file).includes(found.key));
	assert.deepEqual(holding, [], "these files hold the key");
}

/** Each line of each saved session is JSON: the file pi keeps through a fault is one it can read back. */
function assertSessionFilesParse(box: Sandbox): void {
	const files = sessionFiles(box);
	assert.ok(files.length >= 1, "a session file was saved");
	for (const file of files) {
		for (const [number, line] of readFileSync(file, "utf8").split("\n").entries()) {
			if (line.trim() === "") continue;
			assert.doesNotThrow(() => JSON.parse(line), `${file}:${number + 1} is no JSON`);
		}
	}
}

/**
 * Close the session, start pi again on the file it saved, and have it answer: the history it loads
 * holds `earlier`, and the next good answer of the provider reaches the user.
 */
async function assertResumes(found: FaultCase, earlier: string): Promise<void> {
	await found.session.close();
	assertSessionFilesParse(found.box);
	const answer = `resumed after the fault (${found.provider.family})`;
	found.provider.queue(fault.text(answer));
	const resumed = found.reopen();
	const history = (await resumed.request({ type: "get_messages" })) as { messages: { role: string; content: unknown }[] };
	assert.ok(history.messages.some((message) => message.role === "user" && textOf(message.content).includes(earlier)), `the resumed session holds ${JSON.stringify(earlier)}: ${JSON.stringify(history.messages.map((message) => message.role))}`);
	await resumed.prompt("go on");
	const last = resumed.assistants().at(-1);
	assert.equal(last?.stopReason, "stop", JSON.stringify(resumed.assistants()));
	assert.equal(last?.text, answer);
}

/** Prompt; where the run ended on its error with no retry of pi's, prompt once more for the answer that follows. */
async function promptUntilAnswered(session: RpcSession, text: string): Promise<void> {
	await session.prompt(text);
	if (session.assistants().at(-1)?.stopReason === "error") await session.prompt(`${text}, again`);
}

for (const family of FAULT_FAMILIES) {
	describe(`a provider of the ${family} family that fails`, () => {
		it("is refused with 401: the error is shown, not retried, the next answer is taken, and the saved session resumes", async (t) => {
			const found = await faultCase(t, family, [fault.unauthorized(), fault.text("answer after the refusal")]);
			const session = found.session;
			await session.prompt("first prompt");
			assert.equal(found.provider.requests.length, 1, "a 401 is not retried");
			const refused = session.assistants().at(-1);
			assert.equal(refused?.stopReason, "error");
			assert.match(refused?.errorMessage ?? "", /\b401\b/);
			assert.deepEqual(session.ofType("auto_retry_start"), []);
			await session.prompt("second prompt");
			assert.equal(session.assistants().at(-1)?.text, "answer after the refusal");
			await assertResumes(found, "second prompt");
			await assertNoLeak(found);
		});

		it("is refused with 403, then with a 429 that names an exhausted quota: neither is retried", async (t) => {
			const found = await faultCase(t, family, [fault.forbidden(), fault.rateLimited({ quota: true }), fault.text("answer after the quota")]);
			const session = found.session;
			await session.prompt("first prompt");
			assert.match(session.assistants().at(-1)?.errorMessage ?? "", /\b403\b/);
			await session.prompt("second prompt");
			const quota = session.assistants().at(-1);
			assert.equal(quota?.stopReason, "error");
			assert.match(quota?.errorMessage ?? "", /insufficient_quota/);
			assert.equal(found.provider.requests.length, 2, "neither refusal is retried");
			assert.deepEqual(session.ofType("auto_retry_start"), []);
			await session.prompt("third prompt");
			assert.equal(session.assistants().at(-1)?.text, "answer after the quota");
			await assertResumes(found, "third prompt");
			await assertNoLeak(found);
		});

		it("answers 429, 500 then 529: each is retried by the session within its bound, and the answer arrives", async (t) => {
			const found = await faultCase(t, family, [fault.rateLimited(), fault.serverError(), fault.overloaded(), fault.text("answer after three retries")]);
			const session = found.session;
			const started = Date.now();
			await session.prompt("first prompt");
			assert.equal(found.provider.requests.length, 4);
			const retries = session.ofType("auto_retry_start");
			assert.deepEqual(retries.map((record) => record.attempt), [1, 2, 3]);
			assert.match(String(retries[0].errorMessage), /\b429\b/);
			assert.match(String(retries[1].errorMessage), /\b500\b/);
			assert.match(String(retries[2].errorMessage), /overloaded/i);
			assert.deepEqual(session.ofType("auto_retry_end").map((record) => record.success), [true]);
			assert.equal(session.assistants().at(-1)?.text, "answer after three retries");
			// The three waits are 20, 40 and 80 ms: far below pi's default of 2, 4 and 8 s.
			assert.ok(Date.now() - started < 30_000, `the retries took ${Date.now() - started} ms`);
			await assertResumes(found, "first prompt");
			await assertNoLeak(found);
		});

		it("keeps failing with 500: pi stops after its retries, shows the error, and the session goes on", async (t) => {
			const found = await faultCase(t, family, [fault.serverError(), fault.serverError(), fault.serverError(), fault.serverError(), fault.text("answer after giving up")]);
			const session = found.session;
			await session.prompt("first prompt");
			assert.equal(found.provider.requests.length, 1 + RETRY.maxRetries, "the first request and maxRetries retries, no more");
			const ended = session.ofType("auto_retry_end");
			assert.equal(ended.length, 1);
			assert.equal(ended[0].success, false);
			const last = session.assistants().at(-1);
			assert.equal(last?.stopReason, "error");
			assert.match(last?.errorMessage ?? "", /\b500\b/);
			await session.prompt("second prompt");
			assert.equal(session.assistants().at(-1)?.text, "answer after giving up");
			await assertResumes(found, "second prompt");
			await assertNoLeak(found);
		});

		it("cuts its stream between two events, a tool call begun: no tool runs, the error is shown and retried, and the saved session resumes", async (t) => {
			const call = { tool: "write", argsText: `{"path":"${MARKER}","content":"written from a cut stream` };
			const found = await faultCase(t, family, [fault.cut({ text: "Writing it. ", call }), fault.text("answer after the cut")]);
			const session = found.session;
			await session.prompt("cut prompt");
			const cut = session.assistants().find((message) => message.stopReason === "error");
			assert.ok(cut, `the cut answer is shown as an error: ${JSON.stringify(session.assistants())}`);
			assert.match(cut.errorMessage ?? "", CUT_MESSAGE[family]);
			assert.deepEqual(cut.toolCalls, ["write"], "the cut answer holds the call it began: what follows proves nothing of a call never streamed");
			assert.equal(session.ofType("auto_retry_start").length, 1, "a stream that ended early is retried once here");
			assert.equal(session.assistants().at(-1)?.text, "answer after the cut");
			assert.deepEqual(session.toolResults(), [], "no tool ran, nor was refused: a call of an answer that failed is never prepared");
			assert.equal(existsSync(path.join(found.box.project, MARKER)), false);
			assert.equal(found.provider.requests.length, 2);
			await assertResumes(found, "cut prompt");
			await assertNoLeak(found);
		});

		it("streams a tool call whose arguments are not whole JSON: it is refused before it runs, the model is asked again, and the saved session resumes", async (t) => {
			const found = await faultCase(t, family, [fault.malformedToolCall("write", `{"path":"${MARKER}","content":"half of it`), fault.text("answer after the refusal of the call")]);
			const session = found.session;
			await session.prompt("malformed prompt");
			const results = session.toolResults();
			assert.equal(results.length, 1, JSON.stringify(results));
			assert.equal(results[0].toolName, "write");
			assert.equal(results[0].isError, true);
			assert.match(results[0].text, /Invalid arguments for tool "write"/);
			assert.equal(existsSync(path.join(found.box.project, MARKER)), false);
			assert.equal(session.assistants().at(-1)?.text, "answer after the refusal of the call");
			assert.equal(found.provider.requests.length, 2);
			assert.deepEqual(session.ofType("auto_retry_start"), [], "a malformed call is no error of the provider's");
			await assertResumes(found, "malformed prompt");
			await assertNoLeak(found);
		});

		it("resets its connection mid-stream, then cuts a stream inside an event: each ends the turn with a visible error, no tool runs, and the session goes on", async (t) => {
			const call = { tool: "write", argsText: `{"path":"${MARKER}","content":"from a stream cut inside an event"}` };
			const found = await faultCase(t, family, [fault.reset(), fault.text("answer after the reset"), fault.cut({ call, midEvent: true }), fault.text("answer after the cut inside an event")]);
			const session = found.session;
			// Whether pi retries these by itself depends on the words of the error: the test takes the next answer either way.
			await promptUntilAnswered(session, "reset prompt");
			assert.equal(session.assistants().at(-1)?.text, "answer after the reset");
			await promptUntilAnswered(session, "inside prompt");
			assert.equal(session.assistants().at(-1)?.text, "answer after the cut inside an event");
			const errors = session.assistants().filter((message) => message.stopReason === "error");
			assert.equal(errors.length, 2, JSON.stringify(session.assistants()));
			for (const error of errors) assert.ok((error.errorMessage ?? "").length > 0, "an error answer says what failed");
			assert.deepEqual(session.toolResults(), []);
			assert.equal(existsSync(path.join(found.box.project, MARKER)), false);
			assert.equal(found.provider.requests.length, 4);
			assertSessionFilesParse(found.box);
			await assertResumes(found, "inside prompt");
			await assertNoLeak(found);
		});

		it("never ends its stream: an abort ends the run within its bound, the connection is dropped, and the saved session resumes", async (t) => {
			const found = await faultCase(t, family, [fault.hang(), fault.text("answer after the abort")]);
			const session = found.session;
			const target = await session.startPrompt("hanging prompt");
			const hanging = await found.provider.waitForHang();
			const asked = Date.now();
			await session.request({ type: "abort" });
			await session.waitForSettles(target, ABORT_BOUND_MS);
			const took = Date.now() - asked;
			assert.ok(took < ABORT_BOUND_MS, `the abort took ${took} ms`);
			assert.equal(session.assistants().at(-1)?.stopReason, "aborted");
			assert.deepEqual(session.ofType("auto_retry_start"), [], "an aborted answer is never retried");
			// The provider sees the connection go: nothing keeps streaming into a run that ended.
			const deadline = Date.now() + 2_000;
			while (!hanging.clientLeft && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(hanging.clientLeft, true);
			await session.prompt("second prompt");
			assert.equal(session.assistants().at(-1)?.text, "answer after the abort");
			await assertResumes(found, "hanging prompt");
			await assertNoLeak(found);
		});

		it("fails while pi waits to retry it: an abort cancels the retry within its bound, says so, and sends nothing more to the provider", async (t) => {
			// A retry delay of 30 s: the abort comes during the wait, never after it.
			const found = await faultCase(t, family, [fault.serverError()], { agentRetry: { baseDelayMs: 30_000, maxAgentDelayMs: 60_000 } });
			const session = found.session;
			const target = await session.startPrompt("backoff prompt");
			await session.until(() => session.ofType("auto_retry_start").length === 1, "the retry to be scheduled");
			const asked = Date.now();
			await session.request({ type: "abort" });
			await session.waitForSettles(target, ABORT_BOUND_MS);
			const took = Date.now() - asked;
			assert.ok(took < ABORT_BOUND_MS, `the abort took ${took} ms`);
			assert.deepEqual(
				session.ofType("auto_retry_end").map((record) => [record.success, record.finalError]),
				[[false, "Retry cancelled"]],
			);
			// Nothing reaches the provider after the cancelled wait.
			await new Promise((resolve) => setTimeout(resolve, 500));
			assert.equal(found.provider.requests.length, 1);
			await assertResumes(found, "backoff prompt");
			await assertNoLeak(found);
		});

		it("asks for a delay with Retry-After: the provider layer, when it is on, waits that long and the session sees no error", async (t) => {
			const found = await faultCase(t, family, [fault.rateLimited({ retryAfterSeconds: 1 }), fault.text("answer after the delay")], { providerRetries: 1, maxRetryDelayMs: 5_000 });
			const session = found.session;
			await session.prompt("first prompt");
			const [first, second] = found.provider.requests;
			assert.equal(found.provider.requests.length, 2);
			assert.ok(second.at - first.at >= 950, `the retry came ${second.at - first.at} ms after the 429, which asked for 1 s`);
			assert.deepEqual(session.ofType("auto_retry_start"), [], "the provider layer absorbed the 429");
			assert.equal(session.assistants().filter((message) => message.stopReason === "error").length, 0);
			assert.equal(session.assistants().at(-1)?.text, "answer after the delay");
			await assertResumes(found, "first prompt");
			await assertNoLeak(found);
		});

		it("asks for a delay above the cap: the provider layer refuses to wait, and the session's own retry answers at once", async (t) => {
			const found = await faultCase(t, family, [fault.rateLimited({ retryAfterSeconds: 120 }), fault.text("answer without the long wait")], { providerRetries: 1, maxRetryDelayMs: 1_000 });
			const session = found.session;
			const started = Date.now();
			await session.prompt("first prompt");
			assert.ok(Date.now() - started < 30_000, `the run took ${Date.now() - started} ms: the 120 s were waited`);
			const retries = session.ofType("auto_retry_start");
			assert.equal(retries.length, 1);
			assert.match(String(retries[0].errorMessage), /Server requested 120s retry delay \(max: 1s\)/);
			assert.equal(found.provider.requests.length, 2);
			assert.equal(session.assistants().at(-1)?.text, "answer without the long wait");
			await assertResumes(found, "first prompt");
			await assertNoLeak(found);
		});
	});
}
