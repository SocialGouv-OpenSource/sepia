import { tr } from "../extensions/shared/words.ts";
import assert from "node:assert/strict";
import { EventEmitter, getEventListeners } from "node:events";
import { it, type TestContext } from "node:test";
import { brokerStream } from "../bin/broker-provider.mjs";
const model = { provider: "local", id: "main", api: "openai-completions", maxTokens: 128, baseUrl: "http://UNUSED_WORKER_ENDPOINT" };
const message = { role: "assistant", content: [{ type: "text", text: "answer" }], api: model.api, provider: model.provider, model: model.id, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 1 };
function fixture(t: TestContext, options = {}, messages: unknown[] = [{ role: "user", content: "hello" }]) {
 const signal = new AbortController(); let request = "", destroyed = false, connected = false;
 const socket = Object.assign(new EventEmitter(), { write: (data: string) => { request += data; }, destroy: () => { if (!destroyed) { destroyed = true; socket.emit("close"); } } });
 t.after(() => signal.abort());
 const stream = brokerStream(model, { messages }, { ...options, signal: signal.signal }, (target: unknown) => { assert.deepEqual(target, { path: "/run/model.sock" }); connected = true; return socket; });
 socket.emit("connect");
 return { stream, signal, socket, request: () => request, destroyed: () => destroyed, connected: () => connected, send: (data: unknown) => socket.emit("data", Buffer.from(JSON.stringify(data) + "\n")) };
}
it("worker broker waits for settled end and never forwards worker transport credentials", async t => {
 const f = fixture(t, { apiKey: "SYNTHETIC_WORKER_KEY", headers: { authorization: "SYNTHETIC_WORKER_KEY" }, maxTokens: 32 });
 const sent = JSON.parse(f.request()); assert.deepEqual(Object.keys(sent).sort(), ["context", "maxTokens", "messages", "model", "version"]); assert.equal(sent.model, "local/main"); assert.equal(sent.maxTokens, 32);
 assert.doesNotMatch(f.request(), /SYNTHETIC_WORKER_KEY|UNUSED_WORKER_ENDPOINT/);
 let resolved = false; const result = f.stream.result().then((value: unknown) => { resolved = true; return value; });
 f.send({ type: "event", event: { type: "start", partial: message } });
 f.send({ type: "event", event: { type: "done", reason: "stop", message } });
 await Promise.resolve(); await Promise.resolve(); assert.equal(resolved, false);
 f.send({ type: "end" }); assert.equal((await result as any).stopReason, "stop"); assert.equal(f.destroyed(), true);
 assert.equal(getEventListeners(f.signal.signal, "abort").length, 0);
});
it("worker broker refuses malformed framing, early EOF and cancellation with fixed errors", async t => {
 for (const kind of ["error", "unknown", "early-end", "trailing", "utf8", "close", "abort"] as const) {
  const f = fixture(t);
  if (kind === "error") f.send({ type: "error", message: "SYNTHETIC_FAILURE_KEY" });
  if (kind === "unknown") f.send({ type: "event", event: { type: "unknown" } });
  if (kind === "early-end") f.send({ type: "end" });
  if (kind === "trailing") { f.send({ type: "event", event: { type: "done", reason: "stop", message } }); f.socket.emit("data", Buffer.from('{"type":"end"}\nx')); }
  if (kind === "utf8") f.socket.emit("data", Buffer.from([255, 10]));
  if (kind === "close") f.socket.emit("close");
  if (kind === "abort") f.signal.abort();
  assert.equal(f.destroyed(), true, kind); const result = await f.stream.result(); assert.equal(result.errorMessage, tr("model.brokerRefused")); assert.equal(result.stopReason, kind === "abort" ? "aborted" : "error");
 }
});
it("worker broker enforces request, frame, stream and deadline budgets", async t => {
 for (const options of [{ maxTokens: 0 }, { maxTokens: 129 }]) { const f = fixture(t, options); assert.equal(f.connected(), false); assert.equal((await f.stream.result()).stopReason, "error"); }
 const request = fixture(t, {}, [{ role: "user", content: "x".repeat(4 << 20) }]); assert.equal(request.connected(), false); assert.equal((await request.stream.result()).stopReason, "error");
 for (const kind of ["pending", "line", "total"] as const) {
  const f = fixture(t);
  if (kind === "pending") f.socket.emit("data", Buffer.alloc(4 << 20, 32));
  else {
   const event = { type: "event", event: { type: "text_delta", contentIndex: 0, partial: message, delta: "x".repeat(kind === "line" ? 4 << 20 : 2 << 20) } };
   for (let i = 0; i < (kind === "line" ? 1 : 33) && !f.destroyed(); i++) f.send(event);
  }
  assert.equal(f.destroyed(), true, kind); assert.equal((await f.stream.result()).stopReason, "error");
 }
 t.mock.timers.enable({ apis: ["setTimeout"] }); const f = fixture(t); t.mock.timers.tick(120_000); assert.equal(f.destroyed(), true); assert.equal((await f.stream.result()).stopReason, "error");
});
