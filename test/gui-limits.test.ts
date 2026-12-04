/**
 * The bounds of the local GUI's server, each held by what crosses it: the size of a request, its
 * type, the threads, the pages a thread streams to, a page that does not read, the time a
 * request may take to arrive, and the headers of every answer.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { connect, type Socket } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { MAX_PENDING_BYTES } from "../gui/dialogs.ts";
import { IMAGES_BASE64, MAX_IMAGES } from "../gui/page/bounds.js";
import { CSP } from "../gui/security.ts";
import { BODY_LIMIT, COMMAND_BODY_LIMIT, SNAPSHOT_LIMIT, startGui } from "../gui/server.ts";
import { MAX_RECORD } from "../extensions/shared/record-reader.ts";
import { MAX_TITLE } from "../gui/sessions.ts";
import { check, EVENTS_SNAPSHOT_GAINS } from "./fixtures/gui-l9a-api.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import { homeBeside } from "./fixtures/gui-home.ts";

// The server console in these probes uses English; the wire assertions remain language-neutral.
process.env.SEPIA_LANGUAGE = "en";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");
const PROOF = JSON.stringify({ id: "gui-1", type: "response", command: "get_commands", success: true, data: { commands: [{ name: "permissions", sourceInfo: { path: permissions } }] } });

/** A child of a shell that proves this package `wait` seconds after it is asked, then lives until its input ends. */
const shellChild = (wait: number) => () => ({ program: "/bin/sh", args: ["-c", `IFS= read -r line; sleep ${wait}; printf '%s\\n' '${PROOF}'; exec cat >/dev/null`] });

/**
 * A child that proves this package and runs `onPrompt` (a body of JavaScript, given `send` and
 * the `request`) for each prompt, and `onOther` for any other command.
 */
const nodeChild = (onPrompt: string, onOther = "") => () => ({ program: process.execPath, args: ["--input-type=module", "-e", `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') process.stdout.write(${JSON.stringify(PROOF)}.replace('"gui-1"', JSON.stringify(request.id)) + '\\n');
	else if (request.type === 'prompt') { send({ type: 'response', id: request.id, success: true }); ${onPrompt} }
	else { ${onOther} }
});`] });
/** The base64 of a PNG of `bytes` bytes. */
const pngOf = (bytes: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(bytes - 8, 7)]).toString("base64");

function place(): string { return mkdtempSync(path.join(os.tmpdir(), "sepia-gui-limits-")); }
/** The records of a stream, each parsed whole as it comes. */
function records(stream: ReadableStream) {
	const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
	const seen: Record<string, unknown>[] = [];
	let buffer = "";
	return {
		seen,
		async until(holds: (record: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
			for (;;) {
				const found = seen.find(holds);
				if (found) return found;
				const chunk = await reader.read();
				if (chunk.done) assert.fail("the stream ended");
				buffer += chunk.value;
				for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) { seen.push(JSON.parse(buffer.slice(0, end))); buffer = buffer.slice(end + 1); }
			}
		},
		cancel: () => reader.cancel(),
	};
}
async function gui(launch: () => { program: string; args: string[] }) {
	const where = place();
	const started = await startGui({ cwd: where, env: { PATH: process.env.PATH, ...homeBeside(where), TMPDIR: where, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch });
	const post = (route: string, body: string, headers: Record<string, string> = {}, signal?: AbortSignal) => fetch(`${started.origin}/api/${route}`, { method: "POST", headers: { Origin: started.origin, "X-Sepia-Key": started.key, "Content-Type": "application/json", ...headers }, body, signal });
	return { ...started, post, url: started.url, close: () => started.close(), where, fresh: JSON.stringify({ path: where }) };
}

/** What a raw connection to the server is answered, and when it ends, at most `ms` after it is opened. */
function raw(origin: string, write: (socket: Socket) => void, ms: number): Promise<{ answer: string; ended: number | undefined }> {
	const { port } = new URL(origin);
	return new Promise((resolve) => {
		const opened = Date.now();
		let answer = "";
		const socket = connect(Number(port), "127.0.0.1", () => write(socket));
		const give = setTimeout(() => { socket.destroy(); resolve({ answer, ended: undefined }); }, ms);
		socket.on("data", (chunk) => { answer += chunk.toString(); });
		socket.on("error", () => undefined);
		socket.on("close", () => { clearTimeout(give); resolve({ answer, ended: Date.now() - opened }); });
	});
}

/** A thread's state without the times of its running calls, which the server's clock gives. */
function timeless(state: Record<string, unknown>): Record<string, unknown> {
	return { ...state, calls: (state.calls as Record<string, unknown>[]).map(({ startedAt: _started, outputAt: _output, ...held }) => held) };
}

describe("the bounds of the GUI's server", () => {
	it("replays a streamed assistant preview and retains only the authoritative final", async () => {
		const g = await gui(nodeChild(`
			if (request.message === 'finish') {
				send({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: 'Final answer' }] } });
			} else if (request.message === 'settle') {
				send({ type: 'agent_settled' });
			} else {
				send({ type: 'message_start', message: { role: 'assistant', content: [] } });
				for (const event of [{ type: 'text_start', contentIndex: 0 }, { type: 'text_delta', contentIndex: 0, delta: 'Bon' }, { type: 'text_delta', contentIndex: 0, delta: 'jour' }])
					send({ type: 'message_update', assistantMessageEvent: event });
				send({ type: 'queue_update', steering: [], followUp: [] });
			}
		`));
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const open = async () => {
				const answer = await g.post("events", JSON.stringify({ thread: id }), {}, AbortSignal.timeout(5000));
				return answer.body!.pipeThrough(new TextDecoderStream()).getReader();
			};
			const firstRecord = async (reader: ReadableStreamDefaultReader<string>) => {
				let text = "";
				while (!text.includes("\n")) {
					const chunk = await reader.read(); assert.equal(chunk.done, false); text += chunk.value;
				}
				return JSON.parse(text.slice(0, text.indexOf("\n")));
			};
			const command = (message: string) => g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message } }));
			const live = await open();
			await command("start");
			let received = "";
			while (!received.includes('"type":"queue_update"')) {
				const chunk = await live.read(); assert.equal(chunk.done, false); received += chunk.value;
			}
			while (!received.includes('"blocks":["Bonjour"]')) {
				const chunk = await live.read(); assert.equal(chunk.done, false); received += chunk.value;
			}
			assert.doesNotMatch(received, /"type":"message_update"/);
			const reconnect = await open();
			const snapshot = await firstRecord(reconnect);
			assert.deepEqual(snapshot.active, { type: "assistant_preview", blocks: ["Bonjour"] });
			assert.deepEqual(snapshot.events, []);
			await command("finish");
			while (!received.includes("Final answer")) {
				const chunk = await live.read(); assert.equal(chunk.done, false); received += chunk.value;
			}
			const after = await open();
			const final = await firstRecord(after);
			assert.equal(final.active, undefined);
			assert.equal(final.events.length, 1);
			assert.equal(final.events[0].message.content[0].text, "Final answer");
			await command("start");
			let next = "";
			while (!next.includes('"blocks":["Bonjour"]')) {
				const chunk = await after.read(); assert.equal(chunk.done, false); next += chunk.value;
			}
			await command("settle");
			while (!next.includes('"type":"agent_settled"')) {
				const chunk = await after.read(); assert.equal(chunk.done, false); next += chunk.value;
			}
			const settled = await open();
			assert.equal((await firstRecord(settled)).active, undefined);
			await Promise.all([live.cancel(), reconnect.cancel(), after.cancel(), settled.cancel()]);
		} finally { await g.close(); }
	});
	it("refuses a body past 256 000 characters with 413, and takes one of that size", async () => {
		const g = await gui(shellChild(0));
		try {
			const body = (length: number) => `{"pad":"${"x".repeat(length - '{"pad":""}'.length)}"}`;
			assert.equal(body(256_000).length, 256_000);
			assert.equal((await g.post("threads", body(256_000))).status, 200);
			const over = await g.post("threads", body(256_001));
			assert.equal(over.status, 413); assert.deepEqual(await over.json(), { error: "request.tooLarge", params: {} });
		} finally { await g.close(); }
	});

	it("takes a command that carries images in a body of COMMAND_BODY_LIMIT characters, and any other body, a command's included, of BODY_LIMIT", async () => {
		// The child says the images of each prompt it is handed: the type and the characters of each.
		const g = await gui(nodeChild("send({ type: 'message_end', message: { role: 'assistant', content: 'MARK ' + request.message + ' ' + (request.images ?? []).map((image) => image.mimeType + ':' + image.data.length).join(',') } });"));
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const reader = (await g.post("events", JSON.stringify({ thread: id }))).body!.pipeThrough(new TextDecoderStream()).getReader();
			let read = "";
			const until = async (mark: string) => { while (!read.includes(mark)) { const chunk = await reader.read(); if (chunk.done) assert.fail(`no ${mark}`); read += chunk.value; } };
			// A body of `length` characters exactly: the command, then a field the server reads past.
			const body = (command: Record<string, unknown>, length: number) => {
				const head = JSON.stringify({ thread: id, command });
				const pad = length - head.length - ',"pad":""'.length;
				assert.ok(pad >= 0, `${head.length} characters before the pad`);
				return `${head.slice(0, -1)},"pad":"${"x".repeat(pad)}"}`;
			};
			const plain = { type: "prompt", message: "plain" };
			assert.equal(body(plain, BODY_LIMIT).length, BODY_LIMIT);
			assert.equal((await g.post("command", body(plain, BODY_LIMIT))).status, 200);
			await until("MARK plain ");
			const over = await g.post("command", body({ ...plain, message: "over" }, BODY_LIMIT + 1));
			assert.deepEqual([over.status, await over.json()], [413, { error: "request.tooLarge", params: {}, delivery: "refused" }]);
			// The most images a message carries, IMAGES_BASE64 characters of them, beside what any request holds.
			const images = Array.from({ length: MAX_IMAGES }, () => ({ type: "image", data: pngOf((IMAGES_BASE64 / MAX_IMAGES / 4) * 3), mimeType: "image/png" }));
			assert.equal((await g.post("command", body({ type: "prompt", message: "images", images }, COMMAND_BODY_LIMIT))).status, 200);
			await until("MARK images ");
			assert.match(read, new RegExp(`MARK images ${Array(MAX_IMAGES).fill(`image/png:${IMAGES_BASE64 / MAX_IMAGES}`).join(",")}`));
			const beyond = await g.post("command", body({ type: "prompt", message: "beyond", images }, COMMAND_BODY_LIMIT + 1));
			assert.deepEqual([beyond.status, await beyond.json()], [413, { error: "request.tooLarge", params: {}, delivery: "refused" }]);
			// The room of images is a command's: no other route takes a body past BODY_LIMIT.
			const elsewhere = await g.post("threads", body({ type: "prompt", message: "x", images }, COMMAND_BODY_LIMIT));
			// A route that is no command nor a new thread says nothing of how far it went.
			assert.deepEqual([elsewhere.status, await elsewhere.json()], [413, { error: "request.tooLarge", params: {} }]);
			await reader.cancel();
			assert.doesNotMatch(read, /MARK (over|beyond)/);
		} finally { await g.close(); }
	});

	it("keeps and sends no image's data: what an image of a record weighed stands in its place, at several sizes, and a record past what a thread reads is passed over", async () => {
		// The records the child writes, made in the child: an argument holds 128 KiB at most. Base64
		// that says ABC over and over, so that a text that holds some of it holds `QUJDQUJD`; images
		// just under what a thread reads beside the fields of their record, and just past it.
		const made = `const image = (length) => ({ type: 'image', data: 'QUJD'.repeat(length / 4), mimeType: 'image/png' });
			const under = ${MAX_RECORD - 1024}, past = ${4.5 * 1024 * 1024};
			const records = [
				{ type: 'message_end', message: { role: 'user', content: [{ type: 'text', text: 'regarde' }, image(4), image(4000), { type: 'image', data: 'QUI=', mimeType: 'image/png' }] } },
				{ type: 'tool_execution_update', toolCallId: 'c', toolName: 'read', args: {}, partialResult: { content: [image(8)] } },
				{ type: 'tool_execution_end', toolCallId: 'c', toolName: 'read', result: { content: [image(12)], details: { nested: [[{ deeper: image(16) }]] } }, isError: false },
				{ type: 'message_end', message: { role: 'toolResult', toolCallId: 'c', toolName: 'read', content: [image(under)] } },
				{ type: 'message_end', message: { role: 'user', content: [image(past)] } },
			];`;
		const records = new Function(`${made} return records;`)() as Record<string, unknown>[];
		const under = MAX_RECORD - 1024;
		const weighed = (length: number) => ({ type: "image", omitted: true, bytes: (length / 4) * 3 });
		const g = await gui(nodeChild(`${made} for (const record of records) send(record); send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-end' } });`,
			`send({ type: 'response', id: request.id, command: request.type, success: true, data: { messages: [{ role: 'user', content: [{ type: 'image', data: 'QUJD'.repeat(2000), mimeType: 'image/png' }] }] } });`));
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const reader = (await g.post("events", JSON.stringify({ thread: id }))).body!.pipeThrough(new TextDecoderStream()).getReader();
			let read = "";
			await g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "go" } }));
			while (!read.includes("MARK-end")) { const chunk = await reader.read(); if (chunk.done) break; read += chunk.value; }
			await reader.cancel();
			const again = (await g.post("events", JSON.stringify({ thread: id }))).body!.pipeThrough(new TextDecoderStream()).getReader();
			let snapshot = "";
			while (!snapshot.includes("\n")) { const chunk = await again.read(); if (chunk.done) break; snapshot += chunk.value; }
			await again.cancel();
			const answer = await (await g.post("command", JSON.stringify({ thread: id, command: { type: "get_messages" } }))).text();
			for (const [what, text] of [["the stream", read], ["the snapshot", snapshot], ["the answer to get_messages", answer]]) assert.doesNotMatch(text, /QUJDQUJD/, what);
			// The server's own records stand beside pi's: what it asked pi of its session among them.
			const live = read.trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>).filter((record) => !["snapshot", "heartbeat", "dialogs", "assistant_preview", "session_state"].includes(String(record.type)));
			assert.deepEqual(live.slice(0, 5), [
				{ type: "message_end", message: { role: "user", content: [{ type: "text", text: "regarde" }, weighed(4), weighed(4000), { type: "image", omitted: true, bytes: 2 }] } },
				{ type: "tool_execution_update", toolCallId: "c", toolName: "read", args: {}, partialResult: { content: [weighed(8)] } },
				{ type: "tool_execution_end", toolCallId: "c", toolName: "read", result: { content: [weighed(12)], details: { nested: [[{ deeper: weighed(16) }]] } }, isError: false },
				{ type: "message_end", message: { role: "toolResult", toolCallId: "c", toolName: "read", content: [weighed(under)] } },
				{ type: "record_skipped", recordType: "message_end", length: JSON.stringify(records[4]).length },
			]);
			assert.deepEqual(JSON.parse(answer), { data: { messages: [{ role: "user", content: [weighed(8000)] }] }, delivery: "answered" });
			assert.deepEqual((JSON.parse(snapshot.split("\n")[0]).events as Record<string, unknown>[]).slice(0, 3), [live[0], live[3], live[4]]);
		} finally { await g.close(); }
	});

	it("takes JSON under its exact type alone, with 415 for any other", async () => {
		const g = await gui(shellChild(0));
		try {
			for (const type of ["text/plain", "application/json; charset=utf-8", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "Application/JSON"]) {
				const answer = await g.post("threads", "{}", { "Content-Type": type });
				assert.equal(answer.status, 415, type); assert.deepEqual(await answer.json(), { error: "request.jsonRequired", params: {} });
			}
			assert.equal((await g.post("threads", "{}")).status, 200);
		} finally { await g.close(); }
	});

	it("keeps 16 threads at most, the ones still proving themselves counted", async () => {
		// Each child proves itself a second after it is asked: the seventeenth request comes while none has.
		const g = await gui(shellChild(1));
		try {
			const answers = await Promise.all(Array.from({ length: 17 }, () => g.post("new", g.fresh)));
			const statuses = answers.map((answer) => answer.status).sort();
			assert.deepEqual(statuses, [...Array(16).fill(201), 429]);
			const refused = answers.find((answer) => answer.status === 429)!;
			assert.deepEqual(await refused.json(), { error: "threads.tooMany", params: { max: 16 }, delivery: "refused" });
			const made = await Promise.all(answers.filter((answer) => answer.status === 201).map((answer) => answer.json() as Promise<{ id: string }>));
			assert.equal((await g.post("end", JSON.stringify({ thread: made[0].id }))).status, 200);
			assert.equal((await g.post("new", g.fresh)).status, 201);
		} finally { await g.close(); }
	});

	it("streams a thread to 8 pages at most", async () => {
		const g = await gui(shellChild(0));
		const pages: AbortController[] = [];
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const open = async () => {
				const controller = new AbortController();
				const answer = await g.post("events", JSON.stringify({ thread: id }), {}, controller.signal);
				if (answer.status === 200) { pages.push(controller); await answer.body!.getReader().read(); } else await answer.text();
				return answer.status;
			};
			for (let index = 0; index < 8; index++) assert.equal(await open(), 200);
			assert.equal(await open(), 429);
			pages.shift()!.abort();
			// The server lets a page go once its connection has closed.
			let status = 429;
			for (const deadline = Date.now() + 5000; status === 429 && Date.now() < deadline;) { await new Promise((resolve) => setTimeout(resolve, 50)); status = await open(); }
			assert.equal(status, 200);
		} finally { for (const page of pages) page.abort(); await g.close(); }
	});

	it("cuts a page that does not read once the server holds 16 MB for it, and the thread goes on", async () => {
		// 48 records of a megabyte, then a mark: more than the cut and every buffer of the loopback.
		const g = await gui(nodeChild("const big = 'x'.repeat(1_000_000); for (let index = 0; index < 48; index++) send({ type: 'message_end', message: { role: 'assistant', content: big } }); send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-end' } });"));
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const body = JSON.stringify({ thread: id });
			let slow: Socket | undefined;
			const received: Buffer[] = [];
			const ended = new Promise<boolean>((resolve) => {
				const { port } = new URL(g.origin);
				slow = connect(Number(port), "127.0.0.1", () => {
					slow!.write(`POST /api/events HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: ${g.origin}\r\nX-Sepia-Key: ${g.key}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
				});
				slow.on("data", (chunk: Buffer) => received.push(chunk));
				slow.on("error", () => undefined);
				slow.on("close", () => resolve(true));
			});
			// Once the slow page has its snapshot, it stops reading.
			for (const deadline = Date.now() + 5000; !Buffer.concat(received).includes("snapshot"); await new Promise((resolve) => setTimeout(resolve, 20))) if (Date.now() > deadline) assert.fail("no snapshot");
			slow!.pause();
			const reader = (await g.post("events", body)).body!.pipeThrough(new TextDecoderStream()).getReader();
			let read = "";
			await g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "go" } }));
			while (!read.includes("MARK-end")) { const chunk = await reader.read(); if (chunk.done) break; read += chunk.value.slice(-64); }
			assert.match(read, /MARK-end/);
			await reader.cancel();
			slow!.resume();
			const closed = await Promise.race([ended, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 10_000))]);
			slow!.destroy();
			const got = Buffer.concat(received);
			assert.equal(closed, true, `the slow page got ${got.length} bytes and was not cut`);
			assert.equal(got.includes("MARK-end"), false);
			assert.ok(got.length < 48_000_000, String(got.length));
			assert.deepEqual(await (await g.post("threads", "{}")).json(), { threads: [{ id, name: { code: "thread.name", params: { number: 1 } }, exited: false, questions: 0 }] });
		} finally { await g.close(); }
	});

	it("tells the page of a record it passes over that the page would show, keeps it for a new page, and says the others on the console alone", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const over = (head: string, tail: string) => `process.stdout.write(${JSON.stringify(head)} + 'x'.repeat(${4 * 1024 * 1024 + 1 - head.length - tail.length}) + ${JSON.stringify(tail)} + '\\n');`;
		const g = await gui(nodeChild(`${over('{"type":"agent_end","messages":[{"content":"', '"}]}')} ${over('{"type":"message_end","message":{"role":"assistant","content":"', '"}}')} send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-end' } });`));
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const reader = (await g.post("events", JSON.stringify({ thread: id }))).body!.pipeThrough(new TextDecoderStream()).getReader();
			let read = "";
			await g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "go" } }));
			while (!read.includes("MARK-end")) { const chunk = await reader.read(); if (chunk.done) break; read += chunk.value; }
			await reader.cancel();
			const records = read.trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
			assert.deepEqual(records.filter((record) => record.type === "record_skipped"), [{ type: "record_skipped", recordType: "message_end", length: 4 * 1024 * 1024 + 1 }]);
			const again = (await g.post("events", JSON.stringify({ thread: id }))).body!.pipeThrough(new TextDecoderStream()).getReader();
			let snapshot = "";
			while (!snapshot.includes("\n")) { const chunk = await again.read(); if (chunk.done) break; snapshot += chunk.value; }
			await again.cancel();
			assert.deepEqual((JSON.parse(snapshot.split("\n")[0]).events as Record<string, unknown>[]).map((record) => record.type), ["record_skipped", "message_end"]);
			assert.deepEqual(logged.mock.calls.map((call) => String(call.arguments[0])), [
				"[Thread 1] Pi wrote a record of 4,194,305 characters (agent_end), more than a thread reads (4,194,304): it was ignored.",
				"[Thread 1] Pi wrote a record of 4,194,305 characters (message_end), more than a thread reads (4,194,304): it was ignored.",
			]);
		} finally { await g.close(); }
	});

	it("sends the page the records of its list and no other", async () => {
		const forwarded = [
			{ type: "agent_start" }, { type: "queue_update", steering: ["a"], followUp: [] },
			{ type: "tool_execution_start", toolCallId: "c", toolName: "bash", args: {} }, { type: "tool_execution_update", toolCallId: "c", toolName: "bash", args: {}, partialResult: {} },
			{ type: "tool_execution_end", toolCallId: "c", toolName: "bash", result: {}, isError: false },
			{ type: "compaction_start", reason: "manual" }, { type: "compaction_end", reason: "manual", aborted: false, willRetry: false },
			{ type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 1, errorMessage: "e" }, { type: "auto_retry_end", success: true, attempt: 1 },
			{ type: "extension_ui_request", id: "n", method: "notify", message: "note" }, { type: "agent_settled", aborted: false },
		];
		// pi's records that repeat every message, the other ones pi writes, and a type nobody writes.
		const passedOver = [
			{ type: "agent_end", messages: [] }, { type: "turn_start" }, { type: "turn_end", message: {}, toolResults: [] }, { type: "entry_appended", entry: {} },
			{ type: "extension_error", extensionPath: "/x", event: "e", error: "boom" }, { type: "session_info_changed" }, { type: "thinking_level_changed", level: "high" },
			{ type: "summarization_retry_scheduled", attempt: 1, maxAttempts: 2, delayMs: 1, errorMessage: "e" }, { type: "constructor" }, { type: "fixture_checkpoint" },
		];
		const g = await gui(nodeChild(`for (const record of ${JSON.stringify([...passedOver, ...forwarded].sort(() => 0))}) send(record); send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-end' } });`));
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const reader = (await g.post("events", JSON.stringify({ thread: id }))).body!.pipeThrough(new TextDecoderStream()).getReader();
			let read = "";
			await g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "go" } }));
			while (!read.includes("MARK-end")) { const chunk = await reader.read(); if (chunk.done) break; read += chunk.value; }
			await reader.cancel();
			const types = read.trim().split("\n").map((line) => (JSON.parse(line) as { type: string }).type).filter((type) => !["snapshot", "heartbeat", "dialogs"].includes(type));
			assert.deepEqual(types, [...forwarded.map((record) => record.type), "message_end"]);
		} finally { await g.close(); }
	});

	it("holds the latest status and widget of each key, the run, its tool calls and the end of their output, past a thousand records, and sends them whole in the snapshot", async () => {
		const g = await gui(nodeChild(`
			if (request.message === 'go') {
				send({ type: 'extension_ui_request', id: 's1', method: 'setStatus', statusKey: 'sepia-mode', statusText: 'défaut' });
				send({ type: 'extension_ui_request', id: 'w1', method: 'setWidget', widgetKey: 'sepia-todo', widgetLines: ['☐ écrire', '☐ lire'] });
				send({ type: 'extension_ui_request', id: 's2', method: 'setStatus', statusKey: 'sepia-classifier', statusText: 'classification…' });
				send({ type: 'extension_ui_request', id: 's3', method: 'setStatus', statusKey: 'sepia-mode', statusText: 'demander' });
				send({ type: 'extension_ui_request', id: 's4', method: 'setStatus', statusKey: 'sepia-classifier' });
				send({ type: 'agent_start' });
				send({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'bash', args: {} });
				send({ type: 'tool_execution_start', toolCallId: 'c2', toolName: 'read', args: {} });
				send({ type: 'tool_execution_update', toolCallId: 'c1', toolName: 'bash', args: {}, partialResult: { content: [{ type: 'text', text: 'un' }] } });
				send({ type: 'tool_execution_update', toolCallId: 'c1', toolName: 'bash', args: {}, partialResult: { content: [{ type: 'text', text: 'début ' + 'x'.repeat(70000) + ' fin' }] } });
				send({ type: 'tool_execution_end', toolCallId: 'c2', toolName: 'read', result: {}, isError: false });
				send({ type: 'queue_update', steering: ['pilote'], followUp: [] });
				send({ type: 'queue_update', steering: ['pilote'], followUp: ['ensuite'] });
				send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-go' } });
			} else if (request.message === 'flood') {
				for (let index = 0; index < 1001; index++) send({ type: 'message_end', message: { role: 'assistant', content: 'm' + index } });
				send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-end' } });
			} else if (request.message === 'settle') send({ type: 'agent_settled', aborted: false });
			else process.exit(3);
		`));
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const snapshot = async () => {
				const reader = (await g.post("events", JSON.stringify({ thread: id }))).body!.pipeThrough(new TextDecoderStream()).getReader();
				let text = "";
				while (!text.includes("\n")) { const chunk = await reader.read(); if (chunk.done) break; text += chunk.value; }
				await reader.cancel();
				return JSON.parse(text.slice(0, text.indexOf("\n"))) as { events: { type: string; method?: string; message?: { content: string } }[]; truncated: boolean; state: Record<string, unknown> };
			};
			const live = (await g.post("events", JSON.stringify({ thread: id }))).body!.pipeThrough(new TextDecoderStream()).getReader();
			let read = "";
			const until = async (mark: string) => { while (!read.includes(mark)) { const chunk = await live.read(); if (chunk.done) break; read += chunk.value; } };
			await g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "go" } }));
			await until("MARK-go");
			// The end of a running call's output, as its card shows it, is held for a page that joins later.
			const tail = `${"x".repeat(64 * 1024 - 4)} fin`;
			const queue = { steering: ["pilote"], followUp: ["ensuite"], hidden: 0 };
			// This child answers no question of the server's about its session: the state holds none.
			const state = { statuses: [{ key: "sepia-mode", text: "demander" }], widgets: [{ key: "sepia-todo", lines: ["☐ écrire", "☐ lire"] }], change: null, running: true, compacting: false, calls: [{ id: "c1", name: "bash", state: "running", tail, hidden: Buffer.byteLength(`début ${"x".repeat(70000)} fin`) - tail.length }], queue, session: { state: null, stats: null }, exit: null };
			const before = await snapshot();
			// A running call says when it started and when its output last changed, by the server's clock.
			const timed = before.state.calls as { startedAt: number; outputAt: number }[];
			assert.ok(timed.every((held) => Number.isSafeInteger(held.startedAt) && held.outputAt >= held.startedAt), JSON.stringify(timed.map(({ startedAt, outputAt }) => [startedAt, outputAt])));
			assert.deepEqual(timeless(before.state), state);
			// A status and a widget are no kept record: the state holds them.
			assert.deepEqual([before.events.map((record) => record.message?.content), before.truncated], [["MARK-go"], false]);
			await g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "flood" } }));
			await until("MARK-end");
			const during = await snapshot();
			assert.deepEqual(timeless(during.state), state);
			assert.deepEqual([during.events.length, during.truncated, during.events.at(-1)!.message!.content], [1000, true, "MARK-end"]);
			await g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "settle" } }));
			await until('"type":"agent_settled"');
			const settled = await snapshot();
			// pi delivers its queue in the next run: a settled run leaves it as it is.
			assert.deepEqual([settled.state.running, settled.state.calls, settled.state.statuses, settled.state.queue], [false, [], during.state.statuses, queue]);
			await g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "exit" } })).catch(() => undefined);
			await until('"type":"child_exit"');
			await live.cancel();
			assert.deepEqual([(await snapshot()).state.exit, (await snapshot()).state.queue], [{ code: 3, signal: null }, { steering: [], followUp: [], hidden: 0 }]);
		} finally { await g.close(); }
	});

	it("keeps a snapshot under its bound whatever its kept records, its state and its questions weigh, at several sizes, and the page that reads it stays connected", { timeout: 120_000 }, async () => {
		// Three bytes a character: the bound is one of bytes, and a measure in characters would be a third of it.
		const wide = (length: number) => `'漢'.repeat(${length})`;
		const g = await gui(nodeChild(`
			if (request.message === 'heavy') {
				for (let index = 0; index < 16; index++) {
					send({ type: 'extension_ui_request', id: 's' + index, method: 'setStatus', statusKey: 'status-' + index, statusText: ${wide(4096)} });
					send({ type: 'extension_ui_request', id: 'w' + index, method: 'setWidget', widgetKey: 'widget-' + index, widgetLines: [${wide(16_384)}] });
				}
				send({ type: 'extension_ui_request', id: 'q1', method: 'select', title: ${wide(1_300_000)}, options: ['Oui'] });
				send({ type: 'extension_ui_request', id: 'q2', method: 'select', title: ${wide(100_000)}, options: ['Oui'] });
				send({ type: 'message_start', message: { role: 'assistant', content: [{ type: 'text', text: ${wide(40_000)} }] } });
				send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-heavy' } });
				send({ type: 'message_start', message: { role: 'assistant', content: [{ type: 'text', text: ${wide(40_000)} }] } });
			} else if (request.message.startsWith('fill ')) {
				for (let index = 0; index < Number(request.message.slice(5)); index++) send({ type: 'message_end', message: { role: 'assistant', content: ${wide(100_000)} } });
				send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-' + request.message } });
				send({ type: 'message_start', message: { role: 'assistant', content: [{ type: 'text', text: ${wide(40_000)} }] } });
			} else send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-after' } });
		`));
		try {
			const sizes: { fill: number; events: number; truncated: boolean }[] = [];
			const ends = (content: string) => (record: Record<string, unknown>) => record.type === "message_end" && (record.message as { content: unknown }).content === content;
			for (const fill of [4, 25, 60]) {
				const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
				const command = (message: string) => g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message } }));
				const live = records((await g.post("events", JSON.stringify({ thread: id }))).body!);
				await command("heavy"); await live.until(ends("MARK-heavy"));
				// The second question would pass what the pending ones hold together: pi is told it is cancelled, the page that it was refused.
				assert.deepEqual(live.seen.filter((record) => record.type === "record_skipped"), [{ type: "record_skipped", recordType: "extension_ui_request", length: JSON.stringify({ type: "extension_ui_request", id: "q2", method: "select", title: "漢".repeat(100_000), options: ["Oui"] }).length, refused: true }]);
				await command(`fill ${fill}`); await live.until(ends(`MARK-fill ${fill}`));
				await live.cancel();
				const page = (await g.post("events", JSON.stringify({ thread: id }))).body!.getReader();
				let bytes = Buffer.alloc(0);
				while (!bytes.includes(10)) { const chunk = await page.read(); assert.equal(chunk.done, false, "the stream ended before its snapshot"); bytes = Buffer.concat([bytes, Buffer.from(chunk.value!)]); }
				const line = bytes.subarray(0, bytes.indexOf(10));
				assert.ok(line.length <= SNAPSHOT_LIMIT, `with ${fill} records, a snapshot of ${line.length} bytes`);
				const snapshot = JSON.parse(line.toString("utf8")) as { events: { message?: { content: unknown } }[]; dialogs: { id: string }[]; state: { statuses: unknown[]; widgets: unknown[] }; active?: unknown; truncated: boolean };
				assert.deepEqual([snapshot.dialogs.map((question) => question.id), snapshot.state.statuses.length, snapshot.state.widgets.length, snapshot.active !== undefined], [["q1"], 16, 16, true]);
				assert.equal(snapshot.events.at(-1)!.message!.content, `MARK-fill ${fill}`);
				sizes.push({ fill, events: snapshot.events.length, truncated: snapshot.truncated });
				// The page that read it is sent what comes after: the server did not cut it.
				let after = bytes.subarray(bytes.indexOf(10) + 1).toString("utf8");
				await command("after");
				while (!after.includes("MARK-after")) { const chunk = await page.read(); assert.equal(chunk.done, false, "the page was cut after its snapshot"); after += Buffer.from(chunk.value!).toString("utf8"); }
				await page.cancel();
				assert.equal((await g.post("end", JSON.stringify({ thread: id }))).status, 200);
			}
			// Every record kept fits beside the state and the questions with 4 of them (with the notice of the refused question and
			// the two marks); with 25, the older ones give way to the snapshot's bound; with 60, to the kept records' own.
			assert.deepEqual(sizes.map(({ fill, truncated }) => [fill, truncated]), [[4, false], [25, true], [60, true]]);
			assert.equal(sizes[0].events, 4 + 3, JSON.stringify(sizes));
			assert.ok(sizes[1].events < 25 + 3, JSON.stringify(sizes));
		} finally { await g.close(); }
	});

	it("keeps a snapshot under its bound with the thread's folder of a path as long as the kernel takes and a title of MAX_TITLE characters", { timeout: 120_000 }, async () => {
		const wide = (length: number) => `'漢'.repeat(${length})`;
		const g = await gui(nodeChild(`
			if (request.message === 'title') send({ type: 'message_end', message: { role: 'user', content: 'T'.repeat(300) } });
			else {
				for (let index = 0; index < 60; index++) send({ type: 'message_end', message: { role: 'assistant', content: ${wide(100_000)} } });
				send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-full' } });
			}
		`));
		try {
			// A folder whose real path takes 4 095 bytes, the most a path the kernel is handed holds.
			let long = g.where;
			while (Buffer.byteLength(long) < 4095 - 256) long = path.join(long, "d".repeat(250));
			long = path.join(long, "e".repeat(4095 - Buffer.byteLength(long) - 1));
			assert.equal(Buffer.byteLength(long), 4095);
			mkdirSync(long, { recursive: true });
			const made = await g.post("new", JSON.stringify({ path: long }));
			assert.equal(made.status, 201, await made.clone().text());
			const { id } = await made.json() as { id: string };
			const command = (message: string) => g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message } }));
			const live = records((await g.post("events", JSON.stringify({ thread: id }))).body!);
			await command("title"); await command("full");
			await live.until((record) => record.type === "message_end" && (record.message as { content: unknown }).content === "MARK-full");
			await live.cancel();
			const page = (await g.post("events", JSON.stringify({ thread: id }))).body!.getReader();
			let bytes = Buffer.alloc(0);
			while (!bytes.includes(10)) { const chunk = await page.read(); assert.equal(chunk.done, false, "the stream ended before its snapshot"); bytes = Buffer.concat([bytes, Buffer.from(chunk.value!)]); }
			await page.cancel();
			const line = bytes.subarray(0, bytes.indexOf(10));
			assert.ok(line.length <= SNAPSHOT_LIMIT, `a snapshot of ${line.length} bytes`);
			const snapshot = JSON.parse(line.toString("utf8")) as { folder: { id: string; label: string; path: string; private: boolean }; session: string | null; title: string; events: { message?: { content: unknown } }[]; truncated: boolean };
			const { folder, session, title } = snapshot;
			assert.deepEqual(check(EVENTS_SNAPSHOT_GAINS, { folder, session, title }), []);
			assert.deepEqual([folder.path, folder.private, [...title].length, title.endsWith("…")], [long, false, MAX_TITLE + 1, true]);
			assert.equal(snapshot.events.at(-1)!.message!.content, "MARK-full");
			assert.equal(snapshot.truncated, true);
		} finally { await g.close(); }
	});

	it("ends a request whose headers take more than 10 s, or which takes more than 30 s to arrive, with 408", { timeout: 60_000 }, async () => {
		const g = await gui(shellChild(0));
		try {
			const host = new URL(g.origin).host;
			const [headers, whole] = await Promise.all([
				raw(g.origin, (socket) => socket.write(`POST /api/threads HTTP/1.1\r\nHost: ${host}\r\n`), 40_000),
				raw(g.origin, (socket) => {
					socket.write(`POST /api/threads HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${g.origin}\r\nX-Sepia-Key: ${g.key}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{`);
					const drip = setInterval(() => { if (socket.writable) socket.write(" "); }, 500);
					socket.on("close", () => clearInterval(drip));
				}, 45_000),
			]);
			assert.match(headers.answer, /^HTTP\/1\.1 408 /); assert.ok(headers.ended !== undefined && headers.ended >= 9_500 && headers.ended <= 12_500, String(headers.ended));
			assert.match(whole.answer, /^HTTP\/1\.1 408 /); assert.ok(whole.ended !== undefined && whole.ended >= 29_500 && whole.ended <= 32_500, String(whole.ended));
		} finally { await g.close(); }
	});

	it("gives every answer its security headers: a page, an error, a refusal, an answer of the API, a stream", async () => {
		const g = await gui(shellChild(0));
		const controller = new AbortController();
		try {
			const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
			const answers = {
				page: await fetch(g.origin), script: await fetch(`${g.origin}/app.js`), missing: await fetch(`${g.origin}/nothing`),
				refused: await fetch(`${g.origin}/api/threads`, { method: "POST", headers: { Origin: g.origin, "Content-Type": "application/json" }, body: "{}" }),
				get: await fetch(`${g.origin}/api/threads`, { headers: { Origin: g.origin, "X-Sepia-Key": g.key } }),
				api: await g.post("threads", "{}"), key: await fetch(`${g.origin}/api/key`, { method: "POST", headers: { Origin: g.origin, "Content-Type": "application/json" }, body: JSON.stringify({ code: new URL(g.url).hash.slice(1) }) }),
				stream: await g.post("events", JSON.stringify({ thread: id }), {}, controller.signal),
			};
			assert.deepEqual(Object.fromEntries(Object.entries(answers).map(([name, answer]) => [name, answer.status])), { page: 200, script: 200, missing: 404, refused: 403, get: 405, api: 200, key: 200, stream: 200 });
			for (const [name, answer] of Object.entries(answers)) {
				assert.deepEqual({
					csp: answer.headers.get("content-security-policy"), sniff: answer.headers.get("x-content-type-options"), referrer: answer.headers.get("referrer-policy"),
					cache: answer.headers.get("cache-control"), resource: answer.headers.get("cross-origin-resource-policy"), frame: answer.headers.get("x-frame-options"), cookie: answer.headers.get("set-cookie"),
				}, { csp: CSP, sniff: "nosniff", referrer: "no-referrer", cache: "no-store", resource: "same-origin", frame: "DENY", cookie: null }, name);
			}
		} finally { controller.abort(); await g.close(); }
	});
});

describe("a GUI server that stops", () => {
	/** A launch that counts its starts: each child reads the request it is asked, then `then` (a line of sh). */
	const counted = (then: string) => {
		const starts = { count: 0 };
		return { starts, launch: () => { starts.count++; return { program: "/bin/sh", args: ["-c", `IFS= read -r line; ${then}`] }; } };
	};
	const until = async (holds: () => boolean, what: string): Promise<void> => {
		for (const deadline = Date.now() + 10_000; !holds(); await new Promise((resolve) => setTimeout(resolve, 10))) if (Date.now() > deadline) assert.fail(`never: ${what}`);
	};

	it("answers a thread's start in flight with 503 before it closes the connections", async () => {
		// The child never proves itself: the start is still in flight when the server stops.
		const { starts, launch } = counted("exec cat >/dev/null");
		const g = await gui(launch);
		const started = g.post("new", g.fresh).then(async (answer) => ({ status: answer.status, body: await answer.json() }), (error: Error) => ({ status: 0, body: error.message }));
		await until(() => starts.count === 1, "the thread's child is started");
		await g.close();
		assert.deepEqual(await started, { status: 503, body: { error: "server.stopping", params: {}, delivery: "refused" } });
	});

	it("answers a command in flight with 503 before it closes the connections", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		// The child proves itself, then says on its error output that a prompt came, and never answers it.
		const { launch } = counted(`printf '%s\\n' '${PROOF}'; IFS= read -r prompt; echo MARK-prompt >&2; exec cat >/dev/null`);
		const g = await gui(launch);
		const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
		const commanded = g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "go" } })).then(async (answer) => ({ status: answer.status, body: await answer.json() }), (error: Error) => ({ status: 0, body: error.message }));
		await until(() => logged.mock.calls.some((call) => String(call.arguments[0]).includes("MARK-prompt")), "the prompt reached the child");
		await g.close();
		// Written to pi and not answered before the server stopped: pi may have taken it.
		assert.deepEqual(await commanded, { status: 503, body: { error: "server.stopping", params: {}, delivery: "unknown" } });
	});

	it("runs no command whose body arrives once it stops, and answers it 503", async (t) => {
		// The early guard answers every route: a command whose body arrives after the stop begins runs nothing,
		// where a start has the session's own guard beside it.
		// The child echoes to its error output what it is given, so that the log proves what reached it.
		const { starts, launch } = counted(`trap '' TERM; printf '%s\n' '${PROOF}'; echo MARK-ready >&2; IFS= read -r line; echo "GOT-$line" >&2; while :; do sleep 1; done`);
		const logged = t.mock.method(console, "error", () => {});
		const g = await gui(launch);
		const { id } = await (await g.post("new", g.fresh)).json() as { id: string };
		await until(() => logged.mock.calls.some((call) => String(call.arguments[0]).includes("MARK-ready")), "the child's error output reaches the log");
		const { port, host } = new URL(g.origin);
		let answer = "";
		const socket = connect(Number(port), "127.0.0.1");
		socket.on("data", (chunk) => { answer += chunk.toString(); });
		socket.on("error", () => undefined);
		const ended = new Promise<void>((resolve) => socket.on("close", () => resolve()));
		const body = JSON.stringify({ thread: id, command: { type: "prompt", message: "MARK-trop tard" } });
		socket.write(`POST /api/command HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${g.origin}\r\nX-Sepia-Key: ${g.key}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nExpect: 100-continue\r\n\r\n`);
		await until(() => answer.includes("100 Continue"), "the server waits for the body");
		// A request whose body arrives once the stop began is refused on every route: a thread list a
		// live server would answer too says the server stops, where a command of a stopped thread is
		// answered 503 by the failure that ends it.
		let listed = "";
		const list = connect(Number(port), "127.0.0.1");
		list.on("data", (chunk) => { listed += chunk.toString(); });
		list.on("error", () => undefined);
		const listEnded = new Promise<void>((resolve) => list.on("close", () => resolve()));
		list.write(`POST /api/threads HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${g.origin}\r\nX-Sepia-Key: ${g.key}\r\nContent-Type: application/json\r\nContent-Length: 2\r\nExpect: 100-continue\r\n\r\n`);
		await until(() => listed.includes("100 Continue"), "the server waits for the list's body");
		const closed = g.close();
		let stopping = false;
		for (const deadline = Date.now() + 10_000; !stopping && Date.now() < deadline;) stopping = (await fetch(g.origin)).status === 503;
		assert.ok(stopping, "the server says it stops");
		socket.write(body);
		list.write("{}");
		await ended;
		await listEnded;
		assert.match(answer, /^HTTP\/1\.1 503 /m);
		assert.match(listed, /^HTTP\/1\.1 503 /m);
		await closed;
		// The command never reached the child: its log holds the proof of the start and the ready mark alone.
		assert.ok(!logged.mock.calls.some((call) => String(call.arguments[0]).includes("MARK-trop tard")), "the late command runs nothing");
		assert.equal(starts.count, 1);
	});
	it("starts nothing for a request whose body arrives once it stops, and answers it 503", async () => {
		// The first child proves itself, then outlives the end of its input and SIGTERM: the server stops it by SIGKILL, which takes it 1.5 s.
		const { starts, launch } = counted(`trap '' TERM; printf '%s\\n' '${PROOF}'; while :; do sleep 1; done`);
		const g = await gui(launch);
		assert.equal((await g.post("new", g.fresh)).status, 201);
		const { port, host } = new URL(g.origin);
		let answer = "";
		const socket = connect(Number(port), "127.0.0.1");
		socket.on("data", (chunk) => { answer += chunk.toString(); });
		socket.on("error", () => undefined);
		const ended = new Promise<void>((resolve) => socket.on("close", () => resolve()));
		// The server says it waits for the body once its handler has the request: that handler is then reading the body.
		socket.write(`POST /api/new HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${g.origin}\r\nX-Sepia-Key: ${g.key}\r\nContent-Type: application/json\r\nExpect: 100-continue\r\nContent-Length: 2\r\n\r\n`);
		await until(() => answer.includes("100 Continue"), "the server waits for the body");
		const closed = g.close();
		let stopping = false;
		for (const deadline = Date.now() + 10_000; !stopping && Date.now() < deadline;) stopping = (await fetch(g.origin)).status === 503;
		assert.ok(stopping, "the server says it stops");
		socket.write("{}");
		await ended;
		assert.match(answer, /^HTTP\/1\.1 503 /m);
		await closed;
		assert.equal(starts.count, 1);
	});
});
