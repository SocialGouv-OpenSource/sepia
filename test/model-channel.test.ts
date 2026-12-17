import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { modelLease, type ModelAdapter, type ModelOperation, type ModelRequest, type ModelLease, type ModelScope } from "../supervisor/model-channel.ts";

const request = (extra: object = {}): string => `${JSON.stringify({ version: 1, model: "fixture/main", messages: [{ role: "user", content: "hello" }], maxTokens: 32, ...extra })}\n`;
const defaults = (adapter: TestAdapter): ModelScope => ({ models: new Map([["fixture/main", tracked(adapter)]]), maxConnections: 20, maxActive: 2, requestBytes: 4096, responseBytes: 4096, frameBytes: 1024, maxTokens: 128, requestMs: 2000, leaseMs: 30_000 });
const immediate: TestAdapter = async function* () { yield { text: "answer" }; };

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((yes) => { resolve = yes; });
	return { promise, resolve };
}

// Generator fixtures own their work. Independent producers return an explicit
// operation; the hybrid pre-fix iterable fixture exercises both API versions.
type TestAdapter = (request: ModelRequest, signal: AbortSignal) => AsyncIterable<unknown> | ModelOperation;
function tracked(adapter: TestAdapter): ModelAdapter {
	return (input, signal) => {
		const operation = adapter(input, signal);
		if ("events" in operation && "settled" in operation) return operation;
		const finish = deferred<void>();
		async function* events() { try { yield* operation as AsyncIterable<unknown>; } finally { finish.resolve(); } }
		return { events: events(), settled: finish.promise };
	};
}

async function within<T>(promise: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	try { return await Promise.race([promise, new Promise<T>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("expected channel completion")), 1500); })]); }
	finally { clearTimeout(timer!); }
}

async function fixture(t: TestContext, adapter = immediate, change: Partial<ModelScope> = {}, attach = (lease: ModelLease, socket: Socket) => lease.attach(socket), allowHalfOpen = false) {
	const scope = { ...defaults(adapter), ...change };
	return { ...await channels(t, modelLease(scope), attach, allowHalfOpen), scope };
}

async function channels(t: TestContext, lease: ModelLease, attach = (lease: ModelLease, socket: Socket) => lease.attach(socket), allowHalfOpen = false) {
	const folder = mkdtempSync(join(tmpdir(), "sepia-model-channel-"));
	mkdirSync(join(folder, "private"), { mode: 0o700 });
	const sockets = new Set<Socket>();
	const server = createServer({ allowHalfOpen }, (socket) => { sockets.add(socket); socket.once("close", () => sockets.delete(socket)); attach(lease, socket); });
	const path = join(folder, "private", "model.sock");
	server.listen(path);
	await once(server, "listening");
	t.after(async () => {
		lease.revoke();
		for (const socket of sockets) socket.destroy();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});
	async function connect(allowHalfOpen = false) {
		const socket = createConnection({ path, allowHalfOpen });
		const parts: Buffer[] = [];
		const output = new Promise<string>((resolve) => {
			socket.on("data", (part: Buffer) => parts.push(part));
			socket.on("error", () => {});
			socket.once("close", () => resolve(Buffer.concat(parts).toString()));
		});
		t.after(() => socket.destroy());
		// A refused channel may close/reset before the client's connect event is delivered.
		await new Promise<void>((resolve) => {
			socket.once("connect", resolve);
			socket.once("error", () => resolve());
			socket.once("close", () => resolve());
		});
		return { socket, output };
	}
	async function exchange(value: string | Buffer) {
		const { socket, output } = await connect();
		socket.write(value);
		return output;
	}
	return { lease, connect, exchange, server };
}

it("model channel checks both monotonic deadlines while abort timers are blocked", { timeout: 5000 }, async (t) => {
	for (const requestFirst of [true, false]) {
		let fresh = false, expired = false;
		const adapter: ModelAdapter = (_request, signal, current) => {
			fresh = current?.() === true;
			// Block just this synthetic model handoff, before any timer can fire.
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 160);
			expired = !signal.aborted && current?.() === false;
			throw new Error("expired fixture");
		};
		const scope = { ...defaults(immediate), models: new Map([["fixture/main", adapter]]),
			requestMs: requestFirst ? 100 : 2000, leaseMs: requestFirst ? 2000 : 100 };
		const f = await channels(t, modelLease(scope));
		const wire = await f.exchange(request());
		assert.ok(fresh && expired);
		if (requestFirst) assert.deepEqual(JSON.parse(wire), { type: "error", code: "deadline" });
		else assert.equal(wire, "");
	}
});

it("model channel accepts one scoped operation and streams its bounded result", { timeout: 5000 }, async (t) => {
	let calls = 0;
	const f = await fixture(t, async function* (input, signal) {
		calls++;
		assert.deepEqual(input, { model: "fixture/main", messages: [{ role: "user", content: "hello" }], maxTokens: 32 });
		assert.equal(signal.aborted, false);
		yield { text: "one" }; yield { text: "two" };
	});
	const output = await f.exchange(request());
	assert.deepEqual(output.trim().split("\n").map((line) => JSON.parse(line)), [{ type: "event", event: { text: "one" } }, { type: "event", event: { text: "two" } }, { type: "end" }]);
	assert.equal(calls, 1);
});

it("model channel refuses transport overrides, unknown models and malformed envelopes before calling a provider", { timeout: 5000 }, async (t) => {
	let calls = 0;
	const f = await fixture(t, async function* () { calls++; yield "unexpected"; });
	const invalidUTF8 = Buffer.concat([Buffer.from('{"version":1,"model":"fixture/main","messages":[{"role":"user","content":"'), Buffer.from([255]), Buffer.from('"}],"maxTokens":32}\n')]);
	for (const input of [request({ url: "https://elsewhere.invalid" }), request({ headers: { authorization: "worker-value" } }), request({ model: "other/main" }), request({ maxTokens: 129 }), request({ version: 2 }), request({ messages: [] }), "[]\n", request() + request(), invalidUTF8]) {
		assert.match(await f.exchange(input), /"type":"error"/);
	}
	assert.equal(calls, 0);
});

it("model channel bounds fragmented input and rejects a second request on the same connection", { timeout: 5000 }, async (t) => {
	let calls = 0;
	const f = await fixture(t, async function* () { calls++; yield "answer"; }, { requestBytes: 256 });
	const good = await f.connect();
	const text = request();
	for (const character of text) good.socket.write(character);
	assert.match(await good.output, /"type":"end"/);
	assert.equal(calls, 1);
	const bad = await f.connect();
	bad.socket.write(" ".repeat(200));
	await new Promise<void>((resolve) => setImmediate(resolve));
	bad.socket.write(" ".repeat(57));
	assert.match(await bad.output, /"code":"request"/);
	assert.equal(calls, 1);
	assert.match(await f.exchange(request() + request()), /"code":"request"/);
	assert.equal(calls, 1);
});

it("model channel snapshots authority and enforces a finite connection budget", { timeout: 5000 }, async (t) => {
	let calls = 0;
	const f = await fixture(t, async function* () { calls++; yield "answer"; }, { maxConnections: 3 });
	(f.scope.models as Map<string, ModelAdapter>).set("other/main", tracked(immediate));
	f.scope.maxConnections = 100;
	f.scope.maxTokens = 1000;
	assert.match(await f.exchange(request({ model: "other/main" })), /"code":"model"/);
	assert.match(await f.exchange(request({ maxTokens: 129 })), /"code":"request"/);
	assert.match(await f.exchange(request()), /"type":"end"/);
	assert.equal(await f.exchange(request()), "");
	assert.equal(calls, 1);
});

it("model channel cancellation keeps an uncooperative provider in its capacity slot", { timeout: 5000 }, async (t) => {
	const began = deferred<AbortSignal>();
	const finish = deferred<void>();
	let calls = 0;
	const f = await fixture(t, async function* (_input, signal) { calls++; began.resolve(signal); await finish.promise; yield "late"; }, { maxActive: 1 });
	t.after(() => finish.resolve());
	const first = await f.connect(); first.socket.write(request());
	const signal = await began.promise;
	const cancelled = once(signal, "abort");
	first.socket.destroy();
	await cancelled;
	assert.equal(await f.exchange(request()), "");
	assert.equal(calls, 1);
	finish.resolve();
});

it("model channel revocation aborts active work and refuses later attachments", { timeout: 5000 }, async (t) => {
	const began = deferred<AbortSignal>();
	const f = await fixture(t, async function* (_input, signal) { began.resolve(signal); await once(signal, "abort"); yield "late"; });
	const first = await f.connect(); first.socket.write(request());
	const signal = await began.promise;
	f.lease.revoke();
	assert.equal(signal.aborted, true);
	assert.doesNotMatch(await first.output, /late|"type":"end"/);
	assert.equal(await f.exchange(request()), "");
});

it("model channel cancels an active request when a second frame arrives", { timeout: 5000 }, async (t) => {
	const began = deferred<AbortSignal>();
	let calls = 0;
	const f = await fixture(t, async function* (_input, signal) { calls++; began.resolve(signal); await once(signal, "abort"); yield "late"; });
	const first = await f.connect(); first.socket.write(request());
	const signal = await began.promise;
	first.socket.write("x");
	assert.match(await within(first.output), /"code":"request"/);
	assert.equal(signal.aborted, true);
	assert.equal(calls, 1);
});

it("model channel binds a connected socket to one capability only", { timeout: 5000 }, async (t) => {
	let calls = 0;
	const adapter: TestAdapter = async function* () { calls++; yield "answer"; };
	const same = await fixture(t, adapter, {}, (lease, socket) => { lease.attach(socket); lease.attach(socket); });
	assert.match(await same.exchange(request()), /"type":"end"/);
	assert.equal(calls, 1, "one frame dispatched twice through duplicate attachment");
	const other = modelLease({ ...defaults(adapter), models: new Map([["other/main", tracked(adapter)]]) });
	t.after(() => other.revoke());
	const different = await fixture(t, adapter, {}, (lease, socket) => { lease.attach(socket); other.attach(socket); });
	assert.match(await different.exchange(request({ model: "other/main" })), /"code":"model"/);
	assert.equal(calls, 1, "a second capability was attached to the same worker channel");
});

it("model channel revokes a refused connection until its socket actually closes", { timeout: 5000 }, async (t) => {
	const f = await fixture(t);
	const accepted = once(f.server, "connection");
	const client = await f.connect(true);
	const owned = (await accepted)[0] as Socket;
	const revoked = new Promise<boolean[]>((resolve) => owned.once("finish", () => {
		// finish means the error and FIN were written; it does not mean the socket closed.
		const before = owned.destroyed;
		f.lease.revoke();
		resolve([before, owned.destroyed]);
	}));
	client.socket.write("[]\n");
	assert.deepEqual(await within(revoked), [false, true], "revocation must close a refused socket that is still open");
});

it("model channel retains provider work after a stream with no return method stops", { timeout: 5000 }, async (t) => {
	let calls = 0;
	let pending = false;
	let release!: () => void;
	const adapter: TestAdapter = () => {
		calls++;
		const finish = deferred<void>();
		t.after(() => finish.resolve());
		release = () => finish.resolve();
		// Producer lifetime is independent of draining/returning the event iterator.
		pending = true;
		const settled = (async () => { try { await finish.promise; } finally { pending = false; } })();
		let yielded = false;
		const events = { [Symbol.asyncIterator]: () => ({ next: async (): Promise<IteratorResult<unknown>> => yielded ? { done: true, value: undefined } : (yielded = true, { done: false, value: "x".repeat(500) }) }) };
		// Also iterable for the pre-fix API: that implementation ignores settled.
		return { ...events, events, settled };
	};
	const f = await fixture(t, adapter, { maxActive: 1, frameBytes: 100 });
	const accepted = once(f.server, "connection");
	const first = await f.connect();
	const owned = (await accepted)[0] as Socket;
	const closed = once(owned, "close");
	first.socket.write(request());
	assert.match(await within(first.output), /"code":"response"/);
	await within(closed);
	assert.equal(pending, true);
	assert.equal(await f.exchange(request()), "", "a second request started before the first producer settled");
	assert.equal(calls, 1);
	release();
});

it("model channel treats client write EOF as cancellation with either server half-close setting", { timeout: 5000 }, async (t) => {
	for (const allowHalfOpen of [false, true]) {
		const began = deferred<void>();
		const aborted = deferred<void>();
		const f = await fixture(t, async function* (_input, signal) { began.resolve(); await once(signal, "abort"); aborted.resolve(); yield "late"; }, {}, undefined, allowHalfOpen);
		const first = await f.connect(); first.socket.write(request());
		await within(began.promise);
		first.socket.end();
		await within(aborted.promise);
		assert.doesNotMatch(await within(first.output), /late|"type":"end"/);
	}
});

it("model channel uses the same scalar snapshot for validation and authorization", { timeout: 5000 }, async (t) => {
	let reads = 0;
	let calls = 0;
	const scope = { ...defaults(async function* () { calls++; yield "unexpected"; }), get maxTokens() { return ++reads === 1 ? 128 : 1_000_001; } };
	const f = await channels(t, modelLease(scope));
	assert.match(await f.exchange(request({ maxTokens: 1_000_001 })), /"code":"request"/);
	assert.equal(calls, 0);
	assert.equal(reads, 1);
});

it("model channel rejects budgets that cannot encode its terminal record", () => {
	for (const size of [1, 14]) {
		let lease: ModelLease | undefined;
		try { assert.throws(() => { lease = modelLease({ ...defaults(immediate), frameBytes: size, responseBytes: size }); }, /SCOPE_INVALID/); }
		finally { lease?.revoke(); }
	}
});

it("model channel deadlines cover both partial requests and stalled providers", { timeout: 5000 }, async (t) => {
	let aborted = false;
	const f = await fixture(t, async function* (_input, signal) { await once(signal, "abort"); aborted = true; yield "late"; }, { requestMs: 80 });
	assert.match(await within(f.exchange("{")), /"code":"deadline"/);
	assert.match(await within(f.exchange(request())), /"code":"deadline"/);
	assert.equal(aborted, true);
});

it("model channel lease expiry refuses new work", { timeout: 5000 }, async (t) => {
	const f = await fixture(t, immediate, { leaseMs: 80 });
	const idle = await f.connect();
	assert.equal(await within(idle.output), "");
	assert.equal(await f.exchange(request()), "");
});

it("model channel limits each response frame and the complete stream", { timeout: 5000 }, async (t) => {
	const frame = await fixture(t, async function* () { yield "x".repeat(500); }, { frameBytes: 100 });
	assert.equal(await frame.exchange(request()), '{"type":"error","code":"response"}\n');
	const stream = await fixture(t, async function* () { for (let i = 0; i < 10; i++) yield "x".repeat(20); }, { frameBytes: 80, responseBytes: 100 });
	const output = await stream.exchange(request());
	assert.match(output, /"code":"response"/);
	assert.doesNotMatch(output, /"type":"end"/);
	assert.ok(Buffer.byteLength(output) <= 150);
});

it("model channel never exposes provider exception text", { timeout: 5000 }, async (t) => {
	const f = await fixture(t, async function* () { throw new Error("SYNTHETIC-CREDENTIAL-CANARY"); });
	assert.equal(await f.exchange(request()), '{"type":"error","code":"provider"}\n');
});

it("model channel refuses a TCP connection even when a supervisor attaches it", { timeout: 5000 }, async (t) => {
	let calls = 0;
	const lease = modelLease(defaults(async function* () { calls++; yield "unexpected"; }));
	const server = createServer((socket) => lease.attach(socket));
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(async () => { lease.revoke(); await new Promise<void>((resolve) => server.close(() => resolve())); });
	const address = server.address();
	assert.ok(address && typeof address === "object");
	const socket = createConnection(address.port, "127.0.0.1");
	t.after(() => socket.destroy());
	socket.on("error", () => {});
	const closed = new Promise<void>((resolve) => socket.once("close", resolve));
	socket.on("connect", () => socket.write(request()));
	await within(closed);
	assert.equal(calls, 0);
});

it("model channel refuses invalid supervisor scopes", () => {
	for (const change of [{ maxConnections: 0 }, { maxActive: 33 }, { requestBytes: 5 << 20 }, { responseBytes: 65 << 20 }, { frameBytes: 0 }, { maxTokens: Infinity }, { requestMs: 300_001 }, { leaseMs: 3_600_001 }, { models: new Map() }, { models: new Map([["bad name", tracked(immediate)]]) }]) {
		assert.throws(() => modelLease({ ...defaults(immediate), ...change }), /SCOPE_INVALID/);
	}
});


it("model channel waits for producer settlement before reporting success", { timeout: 5000 }, async (t) => {
	const finish = deferred<void>();
	t.after(() => finish.resolve());
	const f = await fixture(t, () => ({ events: (async function* () { yield "answer"; })(), settled: finish.promise }), { requestMs: 80 });
	const output = await within(f.exchange(request()));
	assert.match(output, /"code":"deadline"/);
	assert.doesNotMatch(output, /"type":"end"/);
});

it("model channel observes producer rejection while its iterator is stalled", { timeout: 5000 }, async (t) => {
	const finish = deferred<void>();
	t.after(() => finish.resolve());
	const f = await fixture(t, () => ({ events: (async function* () { await finish.promise; yield "late"; })(), settled: Promise.reject(new Error("SYNTHETIC-CREDENTIAL-CANARY")) }));
	assert.equal(await within(f.exchange(request())), '{"type":"error","code":"provider"}\n');
});

it("model channel bounds the actual model map iteration rather than trusting its size", () => {
	const models = new Map(Array.from({ length: 65 }, (_, i) => ["fixture/" + i, tracked(immediate)] as const));
	Object.defineProperty(models, "size", { value: 1 });
	let lease: ModelLease | undefined;
	try { assert.throws(() => { lease = modelLease({ ...defaults(immediate), models }); }, /SCOPE_INVALID/); }
	finally { lease?.revoke(); }
});

it("model channel conservatively retains a settled producer whose iterator is still blocked", { timeout: 5000 }, async (t) => {
	const began = deferred<void>(); const finish = deferred<void>(); const exited = deferred<void>();
	t.after(() => finish.resolve());
	let calls = 0;
	const f = await fixture(t, () => {
		calls++;
		const first = calls === 1;
		return { settled: Promise.resolve(), events: (async function* () {
			try { if (first) { began.resolve(); await finish.promise; } yield "answer"; }
			finally { if (first) exited.resolve(); }
		})() };
	}, { maxActive: 1 });
	const accepted = once(f.server, "connection");
	const first = await f.connect(); const owned = (await accepted)[0] as Socket;
	const closed = once(owned, "close");
	first.socket.write(request()); await within(began.promise);
	first.socket.destroy(); await within(closed);
	assert.equal(await f.exchange(request()), "");
	assert.equal(calls, 1, "blocked iterator continuations must not accumulate outside the active budget");
	finish.resolve(); await within(exited.promise);
	assert.match(await f.exchange(request()), /"type":"end"/);
	assert.equal(calls, 2);
});

it("model channel frame budget counts the complete encoded wire envelope",{timeout:5000},async t=>{
 const cap=128,overhead=Buffer.byteLength(JSON.stringify({type:"event",event:""})+"\n");
 const value="x".repeat(cap-overhead);
 const good=await fixture(t,async function*(){yield value;},{frameBytes:cap});const out=await good.exchange(request());
 assert.equal(Buffer.byteLength(out.split("\n")[0]+"\n"),cap);assert.match(out,/"type":"end"/);
 const large=await fixture(t,async function*(){yield value+"x";},{frameBytes:cap});assert.match(await large.exchange(request()),/"code":"response"/);
});

it("model channel preserves tool context but refuses provider options in that context",async t=>{
 const seen:unknown[]=[];const f=await fixture(t,async function*(input){seen.push(input.context);yield 'ok';});
 const context={systemPrompt:'system text',tools:[{name:'agent',description:'delegate',parameters:{type:'object',properties:{}}}]};
 assert.match(await f.exchange(request({context})),/"type":"end"/);assert.deepEqual(seen,[context]);
 for(const c of [{url:'https://elsewhere.invalid'},{headers:{authorization:'SYNTHETIC'}},{tools:[{...context.tools[0],handler:'code'}]},{tools:[{name:'agent',description:'x',parameters:[]}]},{systemPrompt:5}])assert.match(await f.exchange(request({context:c})),/"type":"error"/);
 assert.equal(seen.length,1);
});
it("model channel uses the current host dispatcher instead of stale catalog authority",async t=>{
 let enabled=true,calls=0;
 const adapter:ModelAdapter=()=>{calls++;return {events:(async function*(){yield 'ok';})(),settled:Promise.resolve()};};
 const f=await fixture(t,immediate,{resolveModel:name=>enabled&&name==='fixture/main'?adapter:undefined});
 assert.match(await f.exchange(request()),/"type":"end"/);enabled=false;
 assert.match(await f.exchange(request()),/"code":"model"/);assert.equal(calls,1);
});
