/**
 * What the GUI's server asks pi of its session, and when: pi says no change of its model over
 * RPC, so the server asks again for its state and the stats of its session when a page opens a
 * thread, when a run settles, when a compaction ends, and after a model or a thinking level is
 * chosen; it holds the answers in the thread's state, for a snapshot, and sends them to the
 * thread's pages.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { COMPACT_DURING_A_RUN } from "../gui/child.ts";
import { startGui } from "../gui/server.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import { homeBeside } from "./fixtures/gui-home.ts";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");

/**
 * A child that proves this package and plays pi's part for its session: a model it switches to
 * at `set_model`, a level at `set_thinking_level`, stats that count the times they are read, and
 * a model whose address and headers a page must never see. It answers `get_state` `slow`
 * milliseconds after it is asked, with what holds when it is asked, and `get_session_stats` with
 * an error when `failStats`. It writes each command it reads, and how many readings of its state
 * were waiting then, to `seen.jsonl`. A prompt `start` starts a run, `settle` ends it, and
 * `compacted` ends a compaction; a compaction is answered with what it summarised.
 */
function child(options: { slow?: number; failStats?: boolean } = {}) {
	return () => ({ program: process.execPath, args: ["--input-type=module", "-e", `import { appendFileSync } from 'node:fs'; import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
let model = 'main', level = 'medium', reads = 0, waiting = 0;
createInterface({ input: process.stdin }).on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_state') waiting++;
	appendFileSync('seen.jsonl', JSON.stringify({ type: request.type, waiting }) + '\\n');
	const answer = (data) => send({ type: 'response', id: request.id, success: true, data });
	if (request.type === 'get_commands') answer({ commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] });
	else if (request.type === 'get_state') { const data = { model: { provider: 'fake', id: model, name: 'Modèle ' + model, reasoning: true, baseUrl: 'https://gateway.example/v1', headers: { Authorization: 'Bearer SECRET' } }, thinkingLevel: level, sessionFile: '/secret/session.jsonl' }; setTimeout(() => { waiting--; answer(data); }, ${options.slow ?? 0}); }
	else if (request.type === 'get_session_stats') { reads++; if (${options.failStats === true}) send({ type: 'response', id: request.id, success: false, error: 'stats indisponibles' }); else answer({ tokens: { input: reads, output: 0, cacheRead: 0, cacheWrite: 0, total: reads }, cost: reads / 100, contextUsage: { tokens: reads, contextWindow: 1000, percent: reads / 10 } }); }
	else if (request.type === 'set_model') { model = request.modelId; answer({ provider: 'fake', id: model, name: 'Modèle ' + model, headers: { Authorization: 'Bearer SECRET' } }); }
	else if (request.type === 'set_thinking_level') { level = request.level; answer(undefined); }
	else if (request.type === 'prompt') { answer({ disposition: 'started' }); send({ type: request.message === 'compacted' ? 'compaction_end' : request.message === 'start' ? 'agent_start' : 'agent_settled', reason: 'manual', aborted: false, willRetry: false }); }
	else if (request.type === 'compact') answer({ summary: 'résumé', firstKeptEntryId: 'e', tokensBefore: 100, estimatedTokensAfter: 10 });
	else answer({ messages: [] });
});`] });
}

async function gui(launch: () => { program: string; args: string[] }) {
	const where = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-session-"));
	const started = await startGui({ cwd: where, env: { PATH: process.env.PATH, ...homeBeside(where), TMPDIR: where, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch });
	const post = (route: string, data: unknown) => fetch(`${started.origin}/api/${route}`, { method: "POST", headers: { Origin: started.origin, "X-Sepia-Key": started.key, "Content-Type": "application/json" }, body: JSON.stringify(data) });
	const command = async (thread: string, command: unknown) => { const answer = await post("command", { thread, command }); assert.equal(answer.status, 200, await answer.clone().text()); return ((await answer.json()) as { data: unknown }).data; };
	/** The commands the child read, in order, with how many readings of its state were waiting at each. */
	const seen = () => readFileSync(path.join(where, "seen.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { type: string; waiting: number });
	return { ...started, post, command, seen, where };
}

/** The records of a thread's stream as they come; `until` gives the first from `from` on that holds, or fails after five seconds. */
async function stream(g: Awaited<ReturnType<typeof gui>>, thread: string) {
	const reader = (await g.post("events", { thread })).body!.pipeThrough(new TextDecoderStream()).getReader();
	const records: Record<string, unknown>[] = [];
	let buffer = "";
	let ended = false;
	let reading: Promise<void> | undefined;
	const read = () => reader.read().then(({ value, done }) => {
		reading = undefined;
		if (done) { ended = true; return; }
		buffer += value;
		for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) { records.push(JSON.parse(buffer.slice(0, end))); buffer = buffer.slice(end + 1); }
	});
	return {
		records,
		async until(holds: (record: Record<string, unknown>) => boolean, from = 0): Promise<Record<string, unknown>> {
			const deadline = Date.now() + 5000;
			for (;;) {
				const found = records.slice(from).find(holds);
				if (found) return found;
				if (ended || Date.now() >= deadline) assert.fail(`no such record: ${JSON.stringify(records.map((record) => record.type))}`);
				reading ??= read();
				let timer: ReturnType<typeof setTimeout> | undefined;
				await Promise.race([reading, new Promise((resolve) => { timer = setTimeout(resolve, Math.max(0, deadline - Date.now())); })]);
				clearTimeout(timer);
			}
		},
		cancel: () => reader.cancel(),
	};
}

type Session = { state: { model: { id: string } | null; thinkingLevel: string | null } | null; stats: { tokens: { total: number | null }; cost: number | null; contextUsage: { percent: number | null } | null } | null };
const sessionOf = (record: Record<string, unknown>) => record.session as Session;
/** The `session_state` records of a stream from `from` on, as the times pi's stats were read and the model and level they hold. */
const states = (records: Record<string, unknown>[], from = 0) => records.slice(from).filter((record) => record.type === "session_state").map((record) => [sessionOf(record).stats?.tokens.total ?? null, sessionOf(record).state?.model?.id ?? null, sessionOf(record).state?.thinkingLevel ?? null]);

describe("what the GUI's server asks pi of its session", () => {
	it("asks pi for its state and its stats when a page opens a thread, when a run settles, when a compaction ends and after a model or a level is chosen, holds them for a snapshot and sends them to the thread's pages", async () => {
		const g = await gui(child());
		try {
			const { id } = await (await g.post("new", { path: g.where })).json() as { id: string };
			const live = await stream(g, id);
			// A new thread's snapshot holds nothing of its session yet: the page that opens it is sent pi's answer after it.
			const first = await live.until((record) => record.type === "snapshot");
			assert.deepEqual((first.state as { session: unknown }).session, { state: null, stats: null });
			await live.until((record) => record.type === "session_state");
			const step = async (act: () => Promise<unknown>, reads: number, model: string, level: string) => {
				const from = live.records.length;
				await act();
				await live.until((record) => record.type === "session_state", from);
				assert.deepEqual(states(live.records, from), [[reads, model, level]]);
			};
			await step(() => g.command(id, { type: "prompt", message: "settle" }), 2, "main", "medium");
			await step(() => g.command(id, { type: "prompt", message: "compacted" }), 3, "main", "medium");
			await step(() => g.command(id, { type: "set_model", provider: "fake", modelId: "other" }), 4, "other", "medium");
			await step(() => g.command(id, { type: "set_thinking_level", level: "high" }), 5, "other", "high");
			// Another command changes nothing pi says of its session, and is followed by no asking.
			const before = g.seen().filter((line) => line.type === "get_state").length;
			assert.deepEqual(await g.command(id, { type: "get_messages" }), { messages: [] });
			await new Promise((resolve) => setTimeout(resolve, 200));
			assert.equal(g.seen().filter((line) => line.type === "get_state").length, before);
			// A page that joins is sent what the state holds, then what pi answers when it opens the thread.
			const joining = await stream(g, id);
			const snapshot = await joining.until((record) => record.type === "snapshot");
			assert.deepEqual((snapshot.state as { session: Session }).session, sessionOf(live.records.filter((record) => record.type === "session_state").at(-1)!));
			// Nothing of pi's answer comes before the snapshot; it may come in the same read as it.
			assert.deepEqual(states(joining.records.slice(0, joining.records.indexOf(snapshot) + 1)), []);
			await joining.until((record) => record.type === "session_state");
			assert.deepEqual(states(joining.records), [[6, "other", "high"]]);
			await joining.cancel();
			// Each of them asked pi once for its state and once for its stats.
			assert.deepEqual(g.seen().map((line) => line.type).filter((type) => type.startsWith("get_s")), Array(6).fill(["get_state", "get_session_stats"]).flat());
			// A model's address and headers, and pi's session file, reach no page.
			assert.doesNotMatch(JSON.stringify([live.records, snapshot]), /SECRET|gateway|secret\/session/);
			await live.cancel();
		} finally { await g.close(); }
	});

	it("asks once at a time, and once more after for what was asked meanwhile: a model chosen while pi answers is the one held", async () => {
		const g = await gui(child({ slow: 400 }));
		try {
			const { id } = await (await g.post("new", { path: g.where })).json() as { id: string };
			const live = await stream(g, id);
			// The page that opens the thread starts an asking, which pi answers in 400 ms with the model it has when asked.
			await live.until((record) => record.type === "snapshot");
			for (const deadline = Date.now() + 5000; !g.seen().some((line) => line.type === "get_state");) { if (Date.now() > deadline) assert.fail("never asked"); await new Promise((resolve) => setTimeout(resolve, 10)); }
			await g.command(id, { type: "set_model", provider: "fake", modelId: "other" });
			await g.command(id, { type: "set_thinking_level", level: "low" });
			await live.until((record) => record.type === "session_state" && sessionOf(record).state?.thinkingLevel === "low");
			assert.deepEqual(states(live.records), [[1, "main", "medium"], [2, "other", "low"]]);
			// The two changes asked once more between them, after the first asking: never two at once.
			assert.deepEqual(g.seen().filter((line) => line.type === "get_state").map((line) => line.waiting), [1, 1]);
			await live.cancel();
		} finally { await g.close(); }
	});

	it("says on the server's console what pi did not answer of its session, keeps what it did answer, and says nothing of a thread that ends meanwhile", async (t) => {
		const previousLanguage = process.env.SEPIA_LANGUAGE;
		process.env.SEPIA_LANGUAGE = "fr";
		t.after(() => { if (previousLanguage === undefined) delete process.env.SEPIA_LANGUAGE; else process.env.SEPIA_LANGUAGE = previousLanguage; });
		const logged = t.mock.method(console, "error", () => {});
		const g = await gui(child({ failStats: true }));
		try {
			const { id } = await (await g.post("new", { path: g.where })).json() as { id: string };
			const live = await stream(g, id);
			const answered = await live.until((record) => record.type === "session_state");
			assert.deepEqual([sessionOf(answered).state?.model?.id, sessionOf(answered).stats], ["main", null]);
			assert.deepEqual(logged.mock.calls.map((call) => call.arguments), [["[Fil 1] Pi n’a pas redit l’état de sa session : stats indisponibles"]]);
			await live.cancel();
		} finally { await g.close(); }
		const slow = await gui(child({ slow: 2000 }));
		try {
			const { id } = await (await slow.post("new", { path: slow.where })).json() as { id: string };
			const live = await stream(slow, id);
			for (const deadline = Date.now() + 5000; !slow.seen().some((line) => line.type === "get_state");) { if (Date.now() > deadline) assert.fail("never asked"); await new Promise((resolve) => setTimeout(resolve, 10)); }
			assert.equal((await slow.post("end", { thread: id })).status, 200);
			await live.cancel().catch(() => undefined);
		} finally { await slow.close(); }
		assert.equal(logged.mock.calls.length, 1);
	});
	it("refuses a compaction while a run goes, as the thread's state follows the run, and sends one once the run has settled", async () => {
		const g = await gui(child());
		try {
			const { id } = await (await g.post("new", { path: g.where })).json() as { id: string };
			const live = await stream(g, id);
			await g.command(id, { type: "prompt", message: "start" });
			await live.until((record) => record.type === "agent_start");
			const refused = await g.post("command", { thread: id, command: { type: "compact" } });
			assert.deepEqual([refused.status, await refused.json()], [409, { error: COMPACT_DURING_A_RUN, params: {}, delivery: "refused" }]);
			await g.command(id, { type: "prompt", message: "settle" });
			await live.until((record) => record.type === "agent_settled");
			assert.deepEqual(await g.command(id, { type: "compact", customInstructions: "garde tout" }), { tokensBefore: 100, estimatedTokensAfter: 10 });
			assert.deepEqual(g.seen().filter((line) => line.type === "compact").length, 1);
			await live.cancel();
		} finally { await g.close(); }
	});
});
