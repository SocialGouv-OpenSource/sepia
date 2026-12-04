import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection, createServer } from "node:net";
import * as path from "node:path";
import { it, type TestContext } from "node:test";
import { ThreadChild } from "../../gui/child.ts";
import { modelLease, type ModelAdapter } from "../../supervisor/model-channel.ts";
import { modelsUntilExit } from "../../supervisor/owned-model-channel.ts";
import { REPO_ROOT } from "../pi-under-test.ts";
import { isolatedPackageRoot, isolatedTranscriptLaunch, transcriptFixture } from "./isolated-transcript.ts";

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
async function bounded<T>(promise: Promise<T>): Promise<T> { let timer: ReturnType<typeof setTimeout>; try { return await Promise.race([promise, new Promise<T>((_, no) => { timer = setTimeout(() => no(new Error("lifecycle fixture deadline")), 30_000); })]); } finally { clearTimeout(timer!); } }
async function fixture(t: TestContext, slow = false) {
 const box = transcriptFixture();
 const settings = path.join(box.agent, "settings.json");
 const current = JSON.parse(readFileSync(settings, "utf8"));
 current.extensions[0] = path.join(REPO_ROOT, "test/fixtures/broker-provider.ts");
 writeFileSync(settings, JSON.stringify(current));
 const privateDirectory = path.join(box.root, "broker"); mkdirSync(privateDirectory, { mode: 0o700 });
 const socketPath = path.join(privateDirectory, "model.sock");
 const seen = deferred<void>(); let calls = 0, aborted = false;
 const adapter: ModelAdapter = (_request, signal) => {
  calls++; seen.resolve(); const settled = deferred<void>(); const cancelled = deferred<void>();
  signal.addEventListener("abort", () => { aborted = true; cancelled.resolve(); }, { once: true });
  async function* events() { try { if (slow) await cancelled.promise; else { yield { text: "broker " }; yield { text: "response" }; } } finally { settled.resolve(); } }
  return { events: events(), settled: settled.promise };
 };
 const lease = modelLease({ models: new Map([["fixture/main", adapter]]), maxConnections: 10, maxActive: 2, requestBytes: 1 << 20, responseBytes: 65536, frameBytes: 4096, maxTokens: 128, requestMs: 20_000, leaseMs: 60_000 });
 const server = createServer(socket => lease.attach(socket)); server.listen(socketPath); await once(server, "listening");
 t.after(async () => { lease.revoke(); await new Promise<void>(yes => server.close(() => yes())); });
 const id = "lifecycle_0000001";
 const launch = (args: string[]) => ({ ...isolatedTranscriptLaunch(box, id, args, undefined, [], [{ source: socketPath, target: "/model.sock" }]), models: lease });
 return { box, id, launch, lease, seen: seen.promise, calls: () => calls, aborted: () => aborted, socketPath };
}
const sessionArgs = ["--session", "/session/current.jsonl", "--session-dir", "/session", "--model", "fixture/main"];

it("native lifecycle runs the real CLI through the scoped broker and completes private transcript cleanup", async t => {
 const f = await fixture(t); const launch = f.launch(["--mode", "json", "-p", ...sessionArgs, "broker CLI"]);
 const child = spawn(launch.program, launch.args, { stdio: ["ignore", "pipe", "pipe"] });
 const revoke = modelsUntilExit(f.lease, child); t.after(() => { revoke(); child.kill("SIGTERM"); });
 let out = "", error = ""; child.stdout.on("data", bytes => { out += bytes; }); child.stderr.on("data", bytes => { error += bytes; });
 const [code] = await bounded(once(child, "close")); assert.equal(code, 0, error); assert.match(out, /broker response/); assert.equal(f.calls(), 1);
 assert.equal(existsSync(path.join(f.box.vault, f.id, "control/active")), false);
 assert.match(readFileSync(path.join(f.box.vault, f.id, "data/current.jsonl"), "utf8"), /broker response/);
});

it("native lifecycle connects real GUI RPC to the broker and revokes before stopping an active request", async t => {
 const f = await fixture(t, true); let log = "";
 const child = new ThreadChild({ launch: args => f.launch([...args, ...sessionArgs]), cwd: f.box.project, env: {}, emit: () => {}, log: line => { log += line; }, requestMs: 20_000 });
 t.after(async () => { await child.stop(); });
 await child.trust(isolatedPackageRoot(f.box)).catch(error => { throw new Error(`${error} ${log}`); });
 await child.command({ type: "prompt", message: "broker GUI" }); await bounded(f.seen);
 const stopped = child.stop(); assert.equal(f.aborted(), true, "capability must revoke before asynchronous teardown"); await bounded(stopped);
 assert.equal(f.calls(), 1); assert.equal(existsSync(path.join(f.box.vault, f.id, "control/active")), false, log);
 // The listener still exists: a late connection cannot use the revoked capability.
 const late = createConnection(f.socketPath); late.on("error", () => {}); const closed = new Promise<void>(yes => late.once("close", () => yes()));
 late.once("connect", () => late.write(`${JSON.stringify({ version: 1, model: "fixture/main", messages: [{}], maxTokens: 1 })}\n`));
 await bounded(closed); assert.equal(f.calls(), 1);
});
