/**
 * The attention of the threads, as the GUI's server streams it: one stream for each page, which
 * carries every thread, what each asks of the user from the server's own state of it, and the
 * bounds of that stream.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { request } from "node:http";
import { connect, type Socket } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { MAX_PAGES, startGui } from "../gui/server.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");
/**
 * How many runs the child starts and settles at once when it floods its thread: more changes than
 * the cut and every buffer of the loopback hold. Each record it writes is padded to twice what its
 * change weighs, so that a page that reads, in this very process, keeps up with the server.
 */
const FLOOD = 100_000;
const PAD = "x".repeat(300);

/**
 * A child that proves this package and answers every command; the word of a prompt makes it
 * ask a question (`ask`), start a run (`run`), start and settle one (`settle`), end with 3
 * (`exit`), write a run of 500 updates (`stream`), or start and settle FLOOD runs and then ask
 * a question (`flood`).
 */
const child = () => ({ program: process.execPath, args: ["--input-type=module", "-e", `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') { send({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] } }); return; }
	send({ type: 'response', id: request.id, success: true, data: {} });
	if (request.type !== 'prompt') return;
	const word = request.message;
	if (word === 'ask') send({ type: 'extension_ui_request', id: 'question-' + request.id, method: 'confirm', title: 'Autoriser ?', message: 'm' });
	if (word === 'run') send({ type: 'agent_start' });
	if (word === 'settle') { send({ type: 'agent_start' }); send({ type: 'agent_settled' }); }
	if (word === 'exit') process.exit(3);
	if (word === 'stream') { send({ type: 'agent_start' }); for (let index = 0; index < 500; index++) send({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'x' } }); send({ type: 'agent_settled' }); }
	if (word === 'flood') { process.stdout.write('{"type":"agent_start","pad":"${PAD}"}\\n{"type":"agent_settled","pad":"${PAD}"}\\n'.repeat(${FLOOD})); send({ type: 'extension_ui_request', id: 'MARK', method: 'confirm', title: 'Autoriser ?', message: 'm' }); }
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
	return withApi(await startGui({ cwd: where, env: { PATH: process.env.PATH, HOME: where, TMPDIR: where, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => (++started === 1 ? first() : child()) }));
}
/** The requests of a page, on a server started. */
function withApi(started: Awaited<ReturnType<typeof startGui>>) {
	const post = (route: string, data: unknown = {}, signal?: AbortSignal) => fetch(`${started.origin}/api/${route}`, { method: "POST", headers: { Origin: started.origin, "X-Sepia-Key": started.key, "Content-Type": "application/json" }, body: JSON.stringify(data), signal });
	/** A thread made, by its id. */
	const made = async (): Promise<string> => {
		const answer = await post("new");
		assert.equal(answer.status, 201);
		return ((await answer.json()) as { id: string }).id;
	};
	const prompt = async (thread: string, message: string) => assert.equal((await post("command", { thread, command: { type: "prompt", message } })).status, 200, message);
	return { ...started, post, made, prompt };
}
type Gui = ReturnType<typeof withApi>;

type Entry = { id: string; name: string; input: boolean; working: boolean; done: boolean; exited: boolean; code: number | null; signal: string | null };
/** A thread as the attention stream says it, asking nothing unless `fields` say otherwise. */
const entry = (id: string, name: string, fields: Partial<Entry> = {}): Entry => ({ id, name, input: false, working: false, done: false, exited: false, code: null, signal: null, ...fields });

/** The records of a stream of the server, each parsed whole as it comes, heartbeats left out. */
function records(stream: ReadableStream) {
	const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
	const seen: Record<string, unknown>[] = [];
	let buffer = "";
	return {
		seen,
		/** The first record from the `from`th on that holds, waited for. */
		async until(holds: (record: Record<string, unknown>) => boolean, from = 0): Promise<Record<string, unknown>> {
			for (const deadline = Date.now() + 20_000; ;) {
				const found = seen.slice(from).find(holds);
				if (found) return found;
				if (Date.now() > deadline) assert.fail(`never came: ${JSON.stringify(seen)}`);
				const chunk = await reader.read();
				if (chunk.done) assert.fail(`the stream ended: ${JSON.stringify(seen)}`);
				buffer += chunk.value;
				for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) {
					const record = JSON.parse(buffer.slice(0, end)) as Record<string, unknown>;
					buffer = buffer.slice(end + 1);
					if (record.type !== "heartbeat") seen.push(record);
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
const says = (expected: Entry) => (record: Record<string, unknown>) => record.type === "thread" && JSON.stringify(record.thread) === JSON.stringify(expected);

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
			await page.until(says(entry(second, "Fil 2", { input: true })));
			await g.prompt(third, "settle");
			await page.until(says(entry(third, "Fil 3", { done: true })));
			await g.prompt(first, "run");
			await page.until(says(entry(first, "Fil 1", { working: true })));
			assert.equal((await g.post("end", { thread: second })).status, 200);
			await page.until((record) => record.type === "gone");
			assert.deepEqual(page.seen, [
				{ type: "snapshot", threads: [entry(first, "Fil 1")] },
				{ type: "thread", thread: entry(second, "Fil 2") },
				{ type: "thread", thread: entry(third, "Fil 3") },
				{ type: "thread", thread: entry(second, "Fil 2", { input: true }) },
				{ type: "thread", thread: entry(third, "Fil 3", { working: true }) },
				{ type: "thread", thread: entry(third, "Fil 3", { done: true }) },
				{ type: "thread", thread: entry(first, "Fil 1", { working: true }) },
				// Ended, a thread's question is cancelled and its process ends before it leaves the list.
				{ type: "thread", thread: entry(second, "Fil 2") },
				{ type: "thread", thread: entry(second, "Fil 2", { exited: true, code: 0 }) },
				{ type: "gone", id: second },
			]);
		} finally { await g.close(); }
	});

	it("tells no page of a thread whose child did not prove itself, whatever its child said meanwhile", async () => {
		// The first child sets a status, then lists no command of this package; the next one proves itself.
		const g = await gui(unproven);
		try {
			const page = await attention(g);
			const refused = await g.post("new");
			assert.deepEqual([refused.status, await refused.json()], [502, { error: "Pi n’a pas chargé les permissions de ce paquet." }]);
			const id = await g.made();
			await page.until(says(entry(id, "Fil 2")));
			assert.deepEqual(page.seen, [{ type: "snapshot", threads: [] }, { type: "thread", thread: entry(id, "Fil 2") }]);
		} finally { await g.close(); }
	});

	it("says what each thread asks of the user from the server's own state of it, at several counts of threads", async () => {
		const words = ["", "ask", "run", "settle", "exit"];
		const expected = (id: string, index: number): Entry => {
			const word = words[index % words.length];
			return entry(id, `Fil ${index + 1}`, { input: word === "ask", working: word === "run", done: word === "settle", exited: word === "exit", code: word === "exit" ? 3 : null });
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
			const running = await page.until(says(entry(shown, "Fil 1", { working: true })));
			await page.until(says(entry(shown, "Fil 1")), page.seen.indexOf(running) + 1);
			await g.prompt(hidden, "settle");
			const unseen = await page.until(says(entry(hidden, "Fil 2", { done: true })));
			const opening = await g.post("events", { thread: hidden }, controller.signal);
			assert.equal(opening.status, 200);
			await page.until(says(entry(hidden, "Fil 2")), page.seen.indexOf(unseen) + 1);
			assert.deepEqual(page.seen.slice(1).map((record) => record.thread), [
				entry(shown, "Fil 1"), entry(hidden, "Fil 2"),
				entry(shown, "Fil 1", { working: true }), entry(shown, "Fil 1"),
				entry(hidden, "Fil 2", { working: true }), entry(hidden, "Fil 2", { done: true }),
				entry(hidden, "Fil 2"),
			]);
		} finally { controller.abort(); await g.close(); }
	});

	it("sends a change of what a thread asks of the user, not each record: a run of 500 updates is two changes", async () => {
		const g = await gui();
		try {
			const page = await attention(g);
			const id = await g.made();
			await g.prompt(id, "stream");
			await page.until(says(entry(id, "Fil 1", { done: true })));
			assert.deepEqual(page.seen.slice(1), [
				{ type: "thread", thread: entry(id, "Fil 1") },
				{ type: "thread", thread: entry(id, "Fil 1", { working: true }) },
				{ type: "thread", thread: entry(id, "Fil 1", { done: true }) },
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
				if (answer.status === 200) { pages.push(controller); await answer.body!.getReader().read(); } else assert.deepEqual(await answer.json(), { error: "Trop de pages ouvertes : fermez-en une." });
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
			let read = "";
			let bytes = 0;
			await g.prompt(id, "flood");
			// The last change the flood makes is the question it asks at its end.
			while (!read.includes('"input":true')) { const chunk = await page.read(); if (chunk.done) break; bytes += chunk.value.length; read = (read + chunk.value).slice(-1000); }
			assert.match(read, /"input":true/);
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
