/**
 * The attention of the threads, as the GUI's server streams it: one stream for each page, which
 * carries every thread, what each asks of the user from the server's own state of it, and the
 * bounds of that stream.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect, type Socket } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { MAX_FOLDER_NAME, MAX_FOLDERS, MAX_PATH } from "../gui/folders.ts";
import { MAX_PAGES, startGui } from "../gui/server.ts";
import { type Said, said } from "../gui/said.ts";
import { ATTENTION_RECORD, check } from "./fixtures/gui-l9a-api.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import { homeBeside } from "./fixtures/gui-home.ts";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");
/**
 * Total runs exceed the cut and the loopback buffers. The fixture injects bounded batches and
 * waits for the reading page to receive every transition before the next batch; the paused
 * page gets no such drain. Padding alone cannot guarantee that a reader keeps up.
 */
const FLOOD = 100_000;
const FLOOD_BATCH = 1000;
const PAD = "x".repeat(300);

/**
 * A child that proves this package and answers every command; the word of a prompt makes it
 * ask a question (`ask`), start a run (`run`), start and settle one (`settle`), end with 3
 * (`exit`), write a run of 500 updates (`stream`), or start and settle FLOOD_BATCH runs
 * (`flood`), or ask the final question (`flood-end`); start a compaction and no run (`compact`), settle a run that left an
 * agent at work in the background (`agents`), or leave the prompt unanswered (`hold`).
 */
const child = () => ({ program: process.execPath, args: ["--input-type=module", "-e", `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') { send({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] } }); return; }
	if (request.type === 'prompt' && request.message === 'hold') return;
	send({ type: 'response', id: request.id, success: true, data: {} });
	if (request.type !== 'prompt') return;
	const word = request.message;
	if (word === 'compact') send({ type: 'compaction_start', reason: 'manual' });
	if (word === 'agents') { send({ type: 'agent_start' }); send({ type: 'tool_execution_end', toolCallId: 'c1', toolName: 'agent', isError: false, result: { content: [], details: { runs: [{ name: 'scout', agent: 'explore', status: 'running', background: true }] } } }); send({ type: 'agent_settled' }); }
	if (word === 'ask') send({ type: 'extension_ui_request', id: 'question-' + request.id, method: 'confirm', title: 'Autoriser ?', message: 'm' });
	if (word === 'run') send({ type: 'agent_start' });
	if (word === 'settle') { send({ type: 'agent_start' }); send({ type: 'agent_settled' }); }
	if (word === 'exit') process.exit(3);
	if (word === 'stream') { send({ type: 'agent_start' }); for (let index = 0; index < 500; index++) send({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'x' } }); send({ type: 'agent_settled' }); }
	if (word === 'flood') { process.stdout.write('{"type":"agent_start","pad":"${PAD}"}\\n{"type":"agent_settled","pad":"${PAD}"}\\n'.repeat(${FLOOD_BATCH})); }
	if (word === 'flood-end') send({ type: 'extension_ui_request', id: 'MARK', method: 'confirm', title: 'Autoriser ?', message: 'm' });
});`] });

/** A child that sets a status, as pi's extensions do as they start, then lists no command of this package. */
const unproven = () => ({ program: process.execPath, args: ["--input-type=module", "-e", `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
send({ type: 'extension_ui_request', id: 'status', method: 'setStatus', statusKey: 'sepia-mode', statusText: 'demander' });
createInterface({ input: process.stdin }).on('line', (line) => { const request = JSON.parse(line); send({ type: 'response', id: request.id, success: true, data: { commands: [] } }); });`] });

/** A server whose first thread's child is `first`, and every other one `child`. */
async function gui(first: typeof child = child) {
	const where = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-attention-"));
	let started = 0;
	return withApi(where, await startGui({ cwd: where, env: { PATH: process.env.PATH, ...homeBeside(where), TMPDIR: where, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => (++started === 1 ? first() : child()) }));
}
/** The requests of a page, on a server started. */
function withApi(where: string, started: Awaited<ReturnType<typeof startGui>>) {
	const post = (route: string, data: unknown = {}, signal?: AbortSignal) => fetch(`${started.origin}/api/${route}`, { method: "POST", headers: { Origin: started.origin, "X-Sepia-Key": started.key, "Content-Type": "application/json" }, body: JSON.stringify(data), signal });
	/** A thread made, by its id. */
	const made = async (): Promise<string> => {
		const answer = await post("new", { path: where });
		assert.equal(answer.status, 201);
		return ((await answer.json()) as { id: string }).id;
	};
	const prompt = async (thread: string, message: string) => assert.equal((await post("command", { thread, command: { type: "prompt", message } })).status, 200, message);
	return { ...started, post, made, prompt, where };
}
type Gui = ReturnType<typeof withApi>;

type Entry = { id: string; name: Said; input: boolean; working: boolean; done: boolean; exited: boolean; code: number | null; signal: string | null };
/** A thread as the attention stream says it, asking nothing unless `fields` say otherwise. */
const entry = (id: string, number: number, fields: Partial<Entry> = {}): Entry => ({ id, name: said("thread.name", { number }), input: false, working: false, done: false, exited: false, code: null, signal: null, ...fields });

/** What a thread's entry says of what it asks of the user, the fields that do not move with the clock and the session. */
const asks = (thread: unknown): Entry => {
	const { id, name, input, working, done, exited, code, signal } = thread as Entry;
	return { id, name, input, working, done, exited, code, signal };
};
/** A record as these tests read it: a thread's entry by what it asks of the user. */
function shown(record: Record<string, unknown>): Record<string, unknown> {
	if (record.type === "thread") return { type: "thread", thread: asks(record.thread) };
	if (record.type === "snapshot") return { type: "snapshot", threads: (record.threads as unknown[]).map(asks) };
	return record;
}

/**
 * The records of a stream of the server, each parsed whole as it comes, heartbeats left out:
 * `all` as they came, each held to the contract, `seen` the threads' as `shown` reads them.
 */
function records(stream: ReadableStream) {
	const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
	const seen: Record<string, unknown>[] = [];
	const all: Record<string, unknown>[] = [];
	let buffer = "";
	return {
		seen,
		all,
		/** The first record from the `from`th on that holds, waited for: of `seen`, or of `all` when `whole`. */
		async until(holds: (record: Record<string, unknown>) => boolean, from = 0, whole = false): Promise<Record<string, unknown>> {
			const list = whole ? all : seen;
			for (const deadline = Date.now() + 20_000; ;) {
				const found = list.slice(from).find(holds);
				if (found) return found;
				if (Date.now() > deadline) assert.fail(`never came: ${JSON.stringify(list).slice(0, 4000)}`);
				const chunk = await reader.read();
				if (chunk.done) assert.fail(`the stream ended: ${JSON.stringify(list).slice(0, 4000)}`);
				buffer += chunk.value;
				for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) {
					const record = JSON.parse(buffer.slice(0, end)) as Record<string, unknown>;
					buffer = buffer.slice(end + 1);
					assert.deepEqual(check(ATTENTION_RECORD, record), [], JSON.stringify(record).slice(0, 2000));
					if (record.type === "heartbeat") continue;
					all.push(record);
					if (record.type !== "folders" && record.type !== "folder_activity") seen.push(shown(record));
				}
			}
		},
		cancel: () => reader.cancel(),
	};
}
/** The attention stream of a page. */
async function attention(g: Gui) {
	const answer = await g.post("attention");
	assert.equal(answer.status, 200);
	return records(answer.body!);
}
/** Whether a record of the attention stream says this of a thread. */
const says = (expected: Entry) => (record: Record<string, unknown>) => record.type === "thread" && JSON.stringify(asks(record.thread)) === JSON.stringify(expected);

/** The status a request to the attention stream is answered, its headers as given: the Host and the Origin among them. */
function answered(origin: string, headers: Record<string, string>, method = "POST"): Promise<number> {
	return new Promise((resolve, reject) => {
		const asked = request(`${origin}/api/attention`, { method, headers: { "Content-Type": "application/json", ...headers } }, (response) => { resolve(response.statusCode!); response.destroy(); });
		asked.on("error", reject);
		asked.end(method === "POST" ? "{}" : undefined);
	});
}

describe("the attention stream of the GUI's server", () => {
	it("refuses the attention stream without the key, with another key, Origin or Host, and to a GET", async () => {
		const g = await gui();
		try {
			for (const headers of [
				{ Origin: g.origin },
				{ Origin: g.origin, "X-Sepia-Key": `${g.key}x` },
				{ Origin: "http://127.0.0.1:1", "X-Sepia-Key": g.key },
				{ "X-Sepia-Key": g.key },
				{ Origin: g.origin, "X-Sepia-Key": g.key, Host: "rebind.example" },
			] as Record<string, string>[]) assert.equal(await answered(g.origin, headers), 403, JSON.stringify(headers));
			assert.equal(await answered(g.origin, { Origin: g.origin, "X-Sepia-Key": g.key }, "GET"), 405);
			assert.equal(await answered(g.origin, { Origin: g.origin, "X-Sepia-Key": g.key }), 200);
		} finally { await g.close(); }
	});

	it("sends a page every thread on one stream: a snapshot, each thread made, what each asks of the user as it changes, and each thread ended", async () => {
		const g = await gui();
		try {
			const first = await g.made();
			const page = await attention(g);
			const second = await g.made();
			const third = await g.made();
			await g.prompt(second, "ask");
			await page.until(says(entry(second, 2, { input: true })));
			await g.prompt(third, "settle");
			await page.until(says(entry(third, 3, { done: true })));
			await g.prompt(first, "run");
			await page.until(says(entry(first, 1, { working: true })));
			assert.equal((await g.post("end", { thread: second })).status, 200);
			await page.until((record) => record.type === "gone");
			assert.deepEqual(page.seen, [
				{ type: "snapshot", threads: [entry(first, 1)] },
				{ type: "thread", thread: entry(second, 2) },
				{ type: "thread", thread: entry(third, 3) },
				{ type: "thread", thread: entry(second, 2, { input: true }) },
				{ type: "thread", thread: entry(third, 3, { working: true }) },
				{ type: "thread", thread: entry(third, 3, { done: true }) },
				{ type: "thread", thread: entry(first, 1, { working: true }) },
				// Ended, a thread's question is cancelled and its process ends before it leaves the list.
				{ type: "thread", thread: entry(second, 2) },
				{ type: "thread", thread: entry(second, 2, { exited: true, code: 0 }) },
				{ type: "gone", id: second },
			]);
		} finally { await g.close(); }
	});

	it("tells no page of a thread whose child did not prove itself, whatever its child said meanwhile", async () => {
		// The first child sets a status, then lists no command of this package; the next one proves itself.
		const g = await gui(unproven);
		try {
			const page = await attention(g);
			const refused = await g.post("new", { path: g.where });
			assert.deepEqual([refused.status, await refused.json()], [502, { error: "pi.noPermissions", params: {}, delivery: "refused" }]);
			const id = await g.made();
			await page.until(says(entry(id, 2)));
			assert.deepEqual(page.seen, [{ type: "snapshot", threads: [] }, { type: "thread", thread: entry(id, 2) }]);
		} finally { await g.close(); }
	});

	it("says what each thread asks of the user from the server's own state of it, at several counts of threads", async () => {
		const words = ["", "ask", "run", "settle", "exit"];
		const expected = (id: string, index: number): Entry => {
			const word = words[index % words.length];
			return entry(id, index + 1, { input: word === "ask", working: word === "run", done: word === "settle", exited: word === "exit", code: word === "exit" ? 3 : null });
		};
		for (const count of [1, words.length, 16]) {
			const g = await gui();
			try {
				const page = await attention(g);
				const ids: string[] = [];
				for (let index = 0; index < count; index++) ids.push(await g.made());
				for (const [index, id] of ids.entries()) if (words[index % words.length]) await g.prompt(id, words[index % words.length]);
				for (const [index, id] of ids.entries()) await page.until(says(expected(id, index)));
				// A page that joins now is sent the same in its snapshot.
				const joining = await attention(g);
				assert.deepEqual(await joining.until((record) => record.type === "snapshot"), { type: "snapshot", threads: ids.map(expected) }, String(count));
			} finally { await g.close(); }
		}
	});

	it("marks a run that ended while no page showed its thread, and not one that ended while a page showed it, until a page opens the thread", async () => {
		const g = await gui();
		const controller = new AbortController();
		try {
			const page = await attention(g);
			const shown = await g.made();
			const hidden = await g.made();
			const opened = await g.post("events", { thread: shown }, controller.signal);
			assert.equal(opened.status, 200);
			await g.prompt(shown, "settle");
			const running = await page.until(says(entry(shown, 1, { working: true })));
			await page.until(says(entry(shown, 1)), page.seen.indexOf(running) + 1);
			await g.prompt(hidden, "settle");
			const unseen = await page.until(says(entry(hidden, 2, { done: true })));
			const opening = await g.post("events", { thread: hidden }, controller.signal);
			assert.equal(opening.status, 200);
			await page.until(says(entry(hidden, 2)), page.seen.indexOf(unseen) + 1);
			assert.deepEqual(page.seen.slice(1).map((record) => record.thread), [
				entry(shown, 1), entry(hidden, 2),
				entry(shown, 1, { working: true }), entry(shown, 1),
				entry(hidden, 2, { working: true }), entry(hidden, 2, { done: true }),
				entry(hidden, 2),
			]);
		} finally { controller.abort(); await g.close(); }
	});

	it("sends a change of what a thread asks of the user, not each record: a run of 500 updates is two changes", async () => {
		const g = await gui();
		try {
			const page = await attention(g);
			const id = await g.made();
			await g.prompt(id, "stream");
			await page.until(says(entry(id, 1, { done: true })));
			assert.deepEqual(page.seen.slice(1), [
				{ type: "thread", thread: entry(id, 1) },
				{ type: "thread", thread: entry(id, 1, { working: true }) },
				{ type: "thread", thread: entry(id, 1, { done: true }) },
			]);
		} finally { await g.close(); }
	});

	it("streams the attention of the threads to MAX_PAGES pages at most", async () => {
		const g = await gui();
		const pages: AbortController[] = [];
		try {
			const open = async () => {
				const controller = new AbortController();
				const answer = await g.post("attention", {}, controller.signal);
				if (answer.status === 200) { pages.push(controller); await answer.body!.getReader().read(); } else assert.deepEqual(await answer.json(), { error: "pages.tooMany", params: {} });
				return answer.status;
			};
			assert.equal(MAX_PAGES, 8);
			for (let index = 0; index < MAX_PAGES; index++) assert.equal(await open(), 200);
			assert.equal(await open(), 429);
			pages.shift()!.abort();
			// The server lets a page go once its connection has closed.
			let status = 429;
			for (const deadline = Date.now() + 5000; status === 429 && Date.now() < deadline;) { await new Promise((resolve) => setTimeout(resolve, 50)); status = await open(); }
			assert.equal(status, 200);
		} finally { for (const page of pages) page.abort(); await g.close(); }
	});

	it("cuts an attention page that does not read once the server holds 16 MB for it, and the other pages go on", { timeout: 120_000 }, async () => {
		const g = await gui();
		let slow: Socket | undefined;
		try {
			const id = await g.made();
			const received: Buffer[] = [];
			const ended = new Promise<boolean>((resolve) => {
				const { port } = new URL(g.origin);
				slow = connect(Number(port), "127.0.0.1", () => slow!.write(`POST /api/attention HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: ${g.origin}\r\nX-Sepia-Key: ${g.key}\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}`));
				slow.on("data", (chunk: Buffer) => received.push(chunk));
				slow.on("error", () => undefined);
				slow.on("close", () => resolve(true));
			});
			// Once the slow page has its snapshot, it stops reading.
			for (const deadline = Date.now() + 5000; !Buffer.concat(received).includes("snapshot"); await new Promise((resolve) => setTimeout(resolve, 20))) if (Date.now() > deadline) assert.fail("no snapshot");
			slow!.pause();
			const page = (await g.post("attention")).body!.pipeThrough(new TextDecoderStream()).getReader();
			let buffer = "";
			let bytes = 0;
			let changes = 0;
			let input = false;
			const drainUntil = async (reached: () => boolean) => {
				while (!reached()) {
					const chunk = await page.read();
					assert.equal(chunk.done, false, "the reading page stays connected");
					bytes += Buffer.byteLength(chunk.value);
					buffer += chunk.value;
					for (let end; (end = buffer.indexOf("\n")) >= 0;) {
						const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
						if (!line.trim()) continue;
						const record = JSON.parse(line);
						if (record.type === "thread" && record.thread.id === id) { changes++; input = record.thread.input; }
					}
				}
			};
			assert.equal(FLOOD % FLOOD_BATCH, 0);
			for (let runs = FLOOD_BATCH; runs <= FLOOD; runs += FLOOD_BATCH) {
				await Promise.all([drainUntil(() => changes >= runs * 2), g.prompt(id, "flood")]);
				assert.equal(changes, runs * 2, "every start and settle reaches the reading page");
				assert.equal(input, false);
			}
			// Only after every transition has arrived does the child ask its final question.
			await Promise.all([drainUntil(() => input), g.prompt(id, "flood-end")]);
			assert.equal(changes, FLOOD * 2 + 1);
			await page.cancel();
			slow!.resume();
			const closed = await Promise.race([ended, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 10_000))]);
			const got = Buffer.concat(received);
			assert.equal(closed, true, `the slow page got ${got.length} bytes of ${bytes} and was not cut`);
			assert.equal(got.includes('"input":true'), false);
			assert.ok(bytes > 30_000_000 && got.length < bytes / 2, `${got.length} of ${bytes}`);
		} finally { slow?.destroy(); await g.close(); }
	});
});

/** A child that proves this package and, at a prompt of a number, writes that many `message_end`; at `exit` it ends. */
const talker = () => ({ program: process.execPath, args: ["--input-type=module", "-e", `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') { send({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] } }); return; }
	send({ type: 'response', id: request.id, success: true, data: request.type === 'get_state' ? { sessionName: request.id === 'never' ? 'x' : undefined } : {} });
	if (request.type !== 'prompt') return;
	if (request.message === 'exit') process.exit(4);
	if (request.message === 'user') send({ type: 'message_end', message: { role: 'user', content: 'Une question de ' + '${"t".repeat(300)}' } });
	// The messages come 5 ms apart, as a model writes them: the clock moves between them.
	for (let index = 0; index < Number(request.message) || 0; index++) setTimeout(() => send({ type: 'message_end', message: { role: 'assistant', content: 'm' + index } }), 5 * index);
});`] });

describe("the attention stream across folders", () => {
	it("says each thread by its folder's id, its session's handle and a title of the server's, with no path, as the contract has it", async () => {
		const g = await gui(talker);
		try {
			const page = await attention(g);
			const id = await g.made();
			await g.prompt(id, "user");
			const entry = (await page.until((record) => record.type === "thread" && String((record.thread as { title: string }).title).startsWith("Une question"), 0, true)).thread as Record<string, unknown>;
			assert.deepEqual(Object.keys(entry).sort(), ["code", "done", "endedAt", "exitSeen", "exited", "folder", "id", "input", "lastActivity", "name", "session", "signal", "title", "working"]);
			assert.match(String(entry.folder), /^f_[A-Za-z0-9_-]{22}$/);
			assert.match(String(entry.session), /^[A-Za-z0-9_-]{43}$/);
			assert.equal([...String(entry.title)].length, 201);
			assert.doesNotMatch(JSON.stringify(page.all.filter((record) => record.type !== "folders" && record.type !== "snapshot")), new RegExp(`${g.where.replaceAll("/", "\\/")}|\\.jsonl|gui-sessions`));
			// The snapshot a page joins with carries the folders, held to the contract like every record.
			const joining = await attention(g);
			const snapshot = await joining.until((record) => record.type === "snapshot", 0, true);
			assert.equal(((joining.all[0].folders as { folders: { id: string }[] }).folders)[0].id, entry.folder);
			assert.equal((snapshot.threads as unknown[]).length, 1);
		} finally { await g.close(); }
	});

	it("sends the folders on a change of their structure alone: the first thread of a folder, a rename seen by a second page; no run, message or question", async () => {
		const g = await gui(talker);
		try {
			const first = await attention(g);
			const id = await g.made();
			await first.until((record) => record.type === "folders", 0, true);
			const second = await attention(g);
			await second.until((record) => record.type === "snapshot", 0, true);
			const before = first.all.length;
			await g.prompt(id, "5");
			await first.until((record) => record.type === "thread", before, true);
			await new Promise((resolve) => setTimeout(resolve, 300));
			const folder = ((await (await g.post("folders")).json()) as { folders: { id: string }[] }).folders[0].id;
			assert.equal((await g.post("folders/change", { id: folder, name: "Mon projet" })).status, 200);
			const renamed = await second.until((record) => record.type === "folders", 0, true);
			assert.equal(((renamed.folders as { folders: { label: string }[] }).folders)[0].label, "Mon projet");
			await first.until((record) => record.type === "folders", before, true);
			assert.equal(first.all.filter((record) => record.type === "folders").length, 2);
		} finally { await g.close(); }
	});

	it("sends the folders for a proposal made anew alone: a folder proposed again, the starting folder or a refused one sends nothing", async () => {
		const g = await gui(talker);
		try {
			const page = await attention(g);
			await page.until((record) => record.type === "snapshot", 0, true);
			const proposed = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-proposed-"));
			assert.ok(await g.propose(proposed));
			await page.until((record) => record.type === "folders", 0, true);
			for (let index = 0; index < 3; index++) assert.ok(await g.propose(proposed));
			assert.equal(await g.propose(g.where), undefined);
			await assert.rejects(g.propose("/etc"));
			// A proposal made anew after them: every record sent before it has come by then.
			const other = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-proposed-"));
			await g.propose(other);
			await page.until((record) => record.type === "folders" && (record.folders as { proposals: unknown[] }).proposals.length === 2, 0, true);
			assert.equal(page.all.filter((record) => record.type === "folders").length, 2);
		} finally { await g.close(); }
	});

	it("sends a bounded stream over 100 messages: one entry a change, a folder's activity once a second at most, never the folders", async () => {
		const g = await gui(talker);
		try {
			const id = await g.made();
			const answer = await g.post("attention");
			const reader = answer.body!.getReader();
			let bytes = 0;
			let text = "";
			const reading = (async () => { for (;;) { const chunk = await reader.read(); if (chunk.done) return; bytes += chunk.value.length; text += Buffer.from(chunk.value).toString("utf8"); } })().catch(() => undefined);
			await g.prompt(id, "100");
			await new Promise((resolve) => setTimeout(resolve, 2000));
			await reader.cancel();
			await reading;
			const lines = text.trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
			const snapshot = Buffer.byteLength(text.split("\n")[0]) + 1;
			assert.equal(lines.filter((record) => record.type === "folders").length, 0);
			assert.ok(lines.filter((record) => record.type === "folder_activity").length <= 2, JSON.stringify(lines.map((record) => record.type)));
			// Each entry weighs some 400 bytes: a change of the clock at most for each message.
			assert.ok(bytes - snapshot < 100 * 600, `${bytes - snapshot} bytes after the snapshot`);
		} finally { await g.close(); }
	});

	it("says the end of a thread's child unseen until a page opens the thread, and seen when a page showed it", async () => {
		const g = await gui(talker);
		const controller = new AbortController();
		try {
			const page = await attention(g);
			const hidden = await g.made();
			const shown = await g.made();
			assert.equal((await g.post("events", { thread: shown }, controller.signal)).status, 200);
			await g.prompt(hidden, "exit");
			await g.prompt(shown, "exit").catch(() => undefined);
			const ended = (await page.until((record) => record.type === "thread" && (record.thread as Entry).id === hidden && (record.thread as Entry).exited, 0, true)).thread as { exitSeen: boolean };
			assert.equal(ended.exitSeen, false);
			const seen = (await page.until((record) => record.type === "thread" && (record.thread as Entry).id === shown && (record.thread as Entry).exited, 0, true)).thread as { exitSeen: boolean };
			assert.equal(seen.exitSeen, true);
			const from = page.all.length;
			assert.equal((await g.post("events", { thread: hidden }, controller.signal)).status, 200);
			const now = await page.until((record) => record.type === "thread" && (record.thread as Entry).id === hidden && (record.thread as { exitSeen: boolean }).exitSeen, from, true);
			assert.equal((now.thread as { exitSeen: boolean }).exitSeen, true);
		} finally { controller.abort(); await g.close(); }
	});

	it("sends a page its snapshot, and a thread answers, while a look at the folders does not end", async (t) => {
		const g = await gui(talker);
		try {
			const id = await g.made();
			// A look that takes three seconds, longer than a page waits here.
			t.mock.method(g.folders, "look", () => new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000)));
			const began = Date.now();
			const page = await attention(g);
			await page.until((record) => record.type === "snapshot", 0, true);
			assert.equal((await g.post("command", { thread: id, command: { type: "prompt", message: "1" } })).status, 200);
			assert.ok(Date.now() - began < 2000, `${Date.now() - began} ms`);
		} finally { await g.close(); }
	});

	it("sends a snapshot of MAX_FOLDERS folders of MAX_PATH bytes each under the cut of a page", async () => {
		const where = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-attention-"));
		const { HOME, PI_CODING_AGENT_DIR: agent } = homeBeside(where);
		mkdirSync(path.join(agent, "sepia"), { recursive: true });
		const folders = Array.from({ length: MAX_FOLDERS }, (_, index) => {
			const head = `/${String(index).padStart(3, "0")}/`;
			return { id: `f_${String(index).padStart(22, "0")}`, path: head + "p".repeat(MAX_PATH - head.length), name: "n".repeat(MAX_FOLDER_NAME), pinned: false, order: null, folded: false, added: 1, lastActivity: null, lastUsed: null };
		});
		writeFileSync(path.join(agent, "sepia", "gui-folders.json"), JSON.stringify({ version: 1, folders, private: { pinned: false, order: null, folded: false, lastActivity: null, lastUsed: null }, pinnedSessions: [], migrated: true }));
		const g = withApi(where, await startGui({ cwd: where, env: { PATH: process.env.PATH, HOME, PI_CODING_AGENT_DIR: agent, TMPDIR: where, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: child }));
		try {
			const answer = await g.post("attention");
			const reader = answer.body!.getReader();
			let bytes = Buffer.alloc(0);
			while (!bytes.includes(10)) { const chunk = await reader.read(); assert.equal(chunk.done, false); bytes = Buffer.concat([bytes, Buffer.from(chunk.value!)]); }
			await reader.cancel();
			const line = bytes.subarray(0, bytes.indexOf(10));
			const snapshot = JSON.parse(line.toString("utf8")) as Record<string, unknown>;
			assert.deepEqual(check(ATTENTION_RECORD, snapshot), []);
			assert.equal((snapshot.folders as { folders: unknown[] }).folders.length, MAX_FOLDERS);
			assert.ok(line.length < 16_000_000 / 8, `${line.length} bytes`);
		} finally { await g.close(); }
	});
});

/** A child that proves this package once `release` stands, and answers every other command. */
const slowTrust = (release: string) => () => ({ program: process.execPath, args: ["--input-type=module", "-e", `import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type !== 'get_commands') { send({ type: 'response', id: request.id, success: true, data: {} }); return; }
	const answer = () => existsSync(${JSON.stringify(release)}) ? send({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] } }) : setTimeout(answer, 20);
	answer();
});`] });

/** What a page's snapshot says is at work now: the first record of a new attention stream, which is then let go. */
async function atWork(g: Gui): Promise<unknown> {
	const page = await attention(g);
	const snapshot = await page.until((record) => record.type === "snapshot", 0, true);
	await page.cancel();
	return snapshot.atWork;
}

/** Waits until the snapshot says `count` are at work, and fails with what it said last. */
async function atWorkBecomes(g: Gui, count: number): Promise<void> {
	let said: unknown;
	for (const deadline = Date.now() + 20_000; Date.now() < deadline; await new Promise((resolve) => setTimeout(resolve, 50))) {
		said = await atWork(g);
		if (said === count) return;
	}
	assert.fail(`atWork stayed ${JSON.stringify(said)}, where ${count} was awaited`);
}

describe("what the snapshot of the attention stream counts at work (atWork)", () => {
	it("is 0 for idle threads, a run settled and a thread ended, and a non-negative integer", async () => {
		const g = await gui();
		try {
			assert.equal(await atWork(g), 0);
			const idle = await g.made();
			const settled = await g.made();
			const ended = await g.made();
			await g.prompt(settled, "settle");
			await g.prompt(ended, "ask");
			await atWorkBecomes(g, 1);
			await g.prompt(ended, "exit");
			await atWorkBecomes(g, 0);
			const said = await atWork(g);
			assert.ok(Number.isInteger(said) && (said as number) >= 0, String(said));
			void idle;
		} finally { await g.close(); }
	});

	it("counts a thread whose run goes, whose question waits, or whose prompt pi has not answered", async () => {
		const g = await gui();
		try {
			const running = await g.made();
			const asking = await g.made();
			const holding = await g.made();
			await g.prompt(running, "run");
			await atWorkBecomes(g, 1);
			await g.prompt(asking, "ask");
			await atWorkBecomes(g, 2);
			// A prompt pi does not answer: the page's request waits, and the thread is at work meanwhile.
			const held = new AbortController();
			const waiting = g.post("command", { thread: holding, command: { type: "prompt", message: "hold" } }, held.signal).catch(() => undefined);
			await atWorkBecomes(g, 3);
			held.abort();
			await waiting;
		} finally { await g.close(); }
	});

	it("counts a compaction without a run, and a run settled with an agent left at work in the background", async () => {
		const g = await gui();
		try {
			const compacting = await g.made();
			const agents = await g.made();
			await g.prompt(compacting, "compact");
			await atWorkBecomes(g, 1);
			await g.prompt(agents, "agents");
			await atWorkBecomes(g, 2);
		} finally { await g.close(); }
	});

	it("counts a thread being opened until its child proves itself, and the server's close stops it", async () => {
		const where = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-attention-"));
		// Each child proves itself once its own file stands: the first is let go, the second never.
		const release = (n: number) => path.join(where, `release-${n}`);
		let launched = 0;
		const g = withApi(where, await startGui({ cwd: where, env: { PATH: process.env.PATH, ...homeBeside(where), TMPDIR: where, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => slowTrust(release(++launched))() }));
		let closed = false;
		try {
			const opening = g.post("new", { path: where });
			await atWorkBecomes(g, 1);
			writeFileSync(release(1), "");
			assert.equal((await opening).status, 201);
			await atWorkBecomes(g, 0);
			const again = g.post("new", { path: where }).then((answer) => answer.status, () => "cut");
			await atWorkBecomes(g, 1);
			await g.close();
			closed = true;
			assert.notEqual(await again, 201);
		} finally { if (!closed) await g.close(); }
	});
});
