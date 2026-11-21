/**
 * The bounds of the local GUI's server, each held by what crosses it: the size of a request, its
 * type, the threads, the pages a thread streams to, a page that does not read, the time a
 * request may take to arrive, and the headers of every answer.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { connect, type Socket } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { CSP } from "../gui/security.ts";
import { startGui } from "../gui/server.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");
const PROOF = JSON.stringify({ id: "gui-1", type: "response", command: "get_commands", success: true, data: { commands: [{ name: "permissions", sourceInfo: { path: permissions } }] } });

/** A child of a shell that proves this package `wait` seconds after it is asked, then lives until its input ends. */
const shellChild = (wait: number) => () => ({ program: "/bin/sh", args: ["-c", `IFS= read -r line; sleep ${wait}; printf '%s\\n' '${PROOF}'; exec cat >/dev/null`] });

/** A child that proves this package and runs `onPrompt` (a body of JavaScript, given `send`) for each prompt. */
const nodeChild = (onPrompt: string) => () => ({ program: process.execPath, args: ["--input-type=module", "-e", `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') process.stdout.write(${JSON.stringify(PROOF)}.replace('"gui-1"', JSON.stringify(request.id)) + '\\n');
	else if (request.type === 'prompt') { send({ type: 'response', id: request.id, success: true }); ${onPrompt} }
});`] });

function place(): string { return mkdtempSync(path.join(os.tmpdir(), "pi-claw-gui-limits-")); }
async function gui(launch: () => { program: string; args: string[] }) {
	const where = place();
	const started = await startGui({ cwd: where, env: { PATH: process.env.PATH, HOME: where, TMPDIR: where, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch });
	const post = (route: string, body: string, headers: Record<string, string> = {}, signal?: AbortSignal) => fetch(`${started.origin}/api/${route}`, { method: "POST", headers: { Origin: started.origin, "X-Pi-Claw-Key": started.key, "Content-Type": "application/json", ...headers }, body, signal });
	return { ...started, post, url: started.url, close: () => started.close() };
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
				send({ type: 'fixture_checkpoint' });
			}
		`));
		try {
			const { id } = await (await g.post("new", "{}")).json() as { id: string };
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
			while (!received.includes('"type":"fixture_checkpoint"')) {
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
			assert.equal(over.status, 413); assert.deepEqual(await over.json(), { error: "Requête trop volumineuse." });
		} finally { await g.close(); }
	});

	it("takes JSON under its exact type alone, with 415 for any other", async () => {
		const g = await gui(shellChild(0));
		try {
			for (const type of ["text/plain", "application/json; charset=utf-8", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "Application/JSON"]) {
				const answer = await g.post("threads", "{}", { "Content-Type": type });
				assert.equal(answer.status, 415, type); assert.deepEqual(await answer.json(), { error: "JSON requis." });
			}
			assert.equal((await g.post("threads", "{}")).status, 200);
		} finally { await g.close(); }
	});

	it("keeps 16 threads at most, the ones still proving themselves counted", async () => {
		// Each child proves itself a second after it is asked: the seventeenth request comes while none has.
		const g = await gui(shellChild(1));
		try {
			const answers = await Promise.all(Array.from({ length: 17 }, () => g.post("new", "{}")));
			const statuses = answers.map((answer) => answer.status).sort();
			assert.deepEqual(statuses, [...Array(16).fill(201), 429]);
			const refused = answers.find((answer) => answer.status === 429)!;
			assert.deepEqual(await refused.json(), { error: "Terminez un fil avant d’en créer un autre (limite : 16)." });
			const made = await Promise.all(answers.filter((answer) => answer.status === 201).map((answer) => answer.json() as Promise<{ id: string }>));
			assert.equal((await g.post("end", JSON.stringify({ thread: made[0].id }))).status, 200);
			assert.equal((await g.post("new", "{}")).status, 201);
		} finally { await g.close(); }
	});

	it("streams a thread to 8 pages at most", async () => {
		const g = await gui(shellChild(0));
		const pages: AbortController[] = [];
		try {
			const { id } = await (await g.post("new", "{}")).json() as { id: string };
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
			const { id } = await (await g.post("new", "{}")).json() as { id: string };
			const body = JSON.stringify({ thread: id });
			let slow: Socket | undefined;
			const received: Buffer[] = [];
			const ended = new Promise<boolean>((resolve) => {
				const { port } = new URL(g.origin);
				slow = connect(Number(port), "127.0.0.1", () => {
					slow!.write(`POST /api/events HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: ${g.origin}\r\nX-Pi-Claw-Key: ${g.key}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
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
			assert.deepEqual(await (await g.post("threads", "{}")).json(), { threads: [{ id, name: "Fil 1", exited: false, questions: 0 }] });
		} finally { await g.close(); }
	});

	it("tells the page of a record it passes over that the page would show, keeps it for a new page, and says the others on the console alone", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const over = (head: string, tail: string) => `process.stdout.write(${JSON.stringify(head)} + 'x'.repeat(${4 * 1024 * 1024 + 1 - head.length - tail.length}) + ${JSON.stringify(tail)} + '\\n');`;
		const g = await gui(nodeChild(`${over('{"type":"agent_end","messages":[{"content":"', '"}]}')} ${over('{"type":"message_end","message":{"role":"assistant","content":"', '"}}')} send({ type: 'message_end', message: { role: 'assistant', content: 'MARK-end' } });`));
		try {
			const { id } = await (await g.post("new", "{}")).json() as { id: string };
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
			assert.deepEqual(logged.mock.calls.map((call) => String(call.arguments[0]).replace(/ : .*/, "")), [
				`[Fil 1] Pi a écrit un enregistrement de ${4 * 1024 * 1024 + 1} caractères (agent_end), plus qu’un fil n’en lit (${4 * 1024 * 1024})`,
				`[Fil 1] Pi a écrit un enregistrement de ${4 * 1024 * 1024 + 1} caractères (message_end), plus qu’un fil n’en lit (${4 * 1024 * 1024})`,
			]);
		} finally { await g.close(); }
	});

	it("ends a request whose headers take more than 10 s, or which takes more than 30 s to arrive, with 408", { timeout: 60_000 }, async () => {
		const g = await gui(shellChild(0));
		try {
			const host = new URL(g.origin).host;
			const [headers, whole] = await Promise.all([
				raw(g.origin, (socket) => socket.write(`POST /api/threads HTTP/1.1\r\nHost: ${host}\r\n`), 40_000),
				raw(g.origin, (socket) => {
					socket.write(`POST /api/threads HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${g.origin}\r\nX-Pi-Claw-Key: ${g.key}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{`);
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
			const { id } = await (await g.post("new", "{}")).json() as { id: string };
			const answers = {
				page: await fetch(g.origin), script: await fetch(`${g.origin}/app.js`), missing: await fetch(`${g.origin}/nothing`),
				refused: await fetch(`${g.origin}/api/threads`, { method: "POST", headers: { Origin: g.origin, "Content-Type": "application/json" }, body: "{}" }),
				get: await fetch(`${g.origin}/api/threads`, { headers: { Origin: g.origin, "X-Pi-Claw-Key": g.key } }),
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
		const started = g.post("new", "{}").then(async (answer) => ({ status: answer.status, body: await answer.json() }), (error: Error) => ({ status: 0, body: error.message }));
		await until(() => starts.count === 1, "the thread's child is started");
		await g.close();
		assert.deepEqual(await started, { status: 503, body: { error: "Le serveur s’arrête." } });
	});

	it("answers a command in flight with 503 before it closes the connections", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		// The child proves itself, then says on its error output that a prompt came, and never answers it.
		const { launch } = counted(`printf '%s\\n' '${PROOF}'; IFS= read -r prompt; echo MARK-prompt >&2; exec cat >/dev/null`);
		const g = await gui(launch);
		const { id } = await (await g.post("new", "{}")).json() as { id: string };
		const commanded = g.post("command", JSON.stringify({ thread: id, command: { type: "prompt", message: "go" } })).then(async (answer) => ({ status: answer.status, body: await answer.json() }), (error: Error) => ({ status: 0, body: error.message }));
		await until(() => logged.mock.calls.some((call) => String(call.arguments[0]).includes("MARK-prompt")), "the prompt reached the child");
		await g.close();
		assert.deepEqual(await commanded, { status: 503, body: { error: "Le serveur s’arrête." } });
	});

	it("starts nothing for a request whose body arrives once it stops, and answers it 503", async () => {
		// The first child proves itself, then outlives the end of its input and SIGTERM: the server stops it by SIGKILL, which takes it 1.5 s.
		const { starts, launch } = counted(`trap '' TERM; printf '%s\\n' '${PROOF}'; while :; do sleep 1; done`);
		const g = await gui(launch);
		assert.equal((await g.post("new", "{}")).status, 201);
		const { port, host } = new URL(g.origin);
		let answer = "";
		const socket = connect(Number(port), "127.0.0.1");
		socket.on("data", (chunk) => { answer += chunk.toString(); });
		socket.on("error", () => undefined);
		const ended = new Promise<void>((resolve) => socket.on("close", () => resolve()));
		// The server says it waits for the body once its handler has the request: that handler is then reading the body.
		socket.write(`POST /api/new HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${g.origin}\r\nX-Pi-Claw-Key: ${g.key}\r\nContent-Type: application/json\r\nExpect: 100-continue\r\nContent-Length: 2\r\n\r\n`);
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
