import { createServer as createHTTPServer } from "node:http";
import { providerAdapter } from "../../supervisor/provider-process.ts";
import { workerConfiguration } from "../../supervisor/worker-config.ts";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { it, type TestContext } from "node:test";
import { SessionPaths } from "../../gui/session-paths.ts";
import { SessionFolder, Handles } from "../../gui/sessions.ts";
import { ThreadChild } from "../../gui/child.ts";
import { modelLease, type ModelAdapter } from "../../supervisor/model-channel.ts";
import { modelsUntilExit } from "../../supervisor/owned-model-channel.ts";
import { REPO_ROOT } from "../pi-under-test.ts";

const archive = process.env.SEPIA_TEST_SESSION_CAPSULE;
let helper: string | undefined;
function nativeHelper(): string {
 if (helper) return helper;
 const root = mkdtempSync(path.join(os.tmpdir(), "sepia-capsule-helper-"));
 for (const [source, name] of [["../test/fixtures/capsule-session/main.go", "session"], ["./cmd/session-init", "init"]]) {
  const built = spawnSync("go", ["build", "-C", path.join(REPO_ROOT, "carrier"), "-o", path.join(root, name!), source!], { encoding: "utf8", timeout: 60_000 });
  assert.equal(built.status, 0, built.stderr);
 }
 return helper = path.join(root, "session");
}
function deferred() { let resolve!: () => void; const promise = new Promise<void>(yes => { resolve = yes; }); return { promise, resolve }; }
async function bounded<T>(promise: Promise<T>): Promise<T> {
 let timer: ReturnType<typeof setTimeout> | undefined;
 try { return await Promise.race([promise, new Promise<T>((_, no) => { timer = setTimeout(() => no(new Error("capsule fixture deadline")), 45_000); })]); }
 finally { clearTimeout(timer); }
}
function newBox(generated?: { settings: string; broker: string }) {
 const root = mkdtempSync(path.join(os.tmpdir(), "sepia-runtime-session-"));
 const vault = path.join(root, "vault"), project = path.join(root, "project"), settings = path.join(root, "settings.json");
 for (const dir of [vault, project]) mkdirSync(dir, { mode: 0o700 });
 const config = generated ? JSON.parse(generated.settings) : { packages: ["/opt/sepia/pkg"], extensions: ["/opt/sepia/pkg/fixtures/broker-provider.ts"], enableInstallTelemetry: false };
 config.extensions.push("/opt/sepia/pkg/fixtures/runtime-launch.ts"); writeFileSync(settings, JSON.stringify(config));
 const workerConfig = generated ? path.join(root, "broker.json") : undefined;
 if (workerConfig) writeFileSync(workerConfig, generated!.broker, { mode: 0o600 });
 return { root, vault, project, settings, workerConfig };
}
async function fixture(t: TestContext, slow = false, box = newBox(), supplied?: ModelAdapter) {
 // Keep Unix socket names short even when mutation tests nest scratch wrappers.
 const broker = mkdtempSync(path.join(os.tmpdir(), "broker-"));
 assert.ok(Buffer.byteLength(path.join(broker, "session.sock")) <= 100, "capsule fixture socket path too long");
 const requested = deferred(), settled = deferred(), aborted = deferred(); let calls = 0;
 const adapter: ModelAdapter = (_request, signal) => {
  calls++; requested.resolve(); signal.addEventListener("abort", aborted.resolve, { once: true });
  async function* events() { try { if (slow) await aborted.promise; else yield { text: "capsule response" }; } finally { settled.resolve(); } }
  return { events: events(), settled: settled.promise };
 };
 const selected: ModelAdapter = supplied ? (request, signal) => { calls++; requested.resolve(); return supplied(request, signal); } : adapter;
 const lease = modelLease({ models: new Map([["fixture/main", selected]]), maxConnections: 10, maxActive: 2, requestBytes: 1 << 20, responseBytes: 65536, frameBytes: 4096, maxTokens: 128, requestMs: 30_000, leaseMs: 120_000 });
 const server = createServer(socket => lease.attach(socket)); server.listen(path.join(broker, "model.sock")); await once(server, "listening");
 t.after(async () => { lease.revoke(); await new Promise<void>(yes => server.close(() => yes())); });
 const id = "capsule_session_01";
 const paths = new SessionPaths(path.join(box.vault, "slots", id, "data"), box.project);
 const launch = (args: string[]) => ({ program: nativeHelper(), args: [box.vault, id, archive!, box.settings, box.project, broker, ...args], models: lease, sessions: paths });
 return { box, id, launch, paths, lease, requested: requested.promise, settled: settled.promise, aborted: aborted.promise, calls: () => calls };
}
const args = ["--session", "/session/current.jsonl", "--session-dir", "/session", "--model", "fixture/main"];
function observedLauncher(log: string, words: string[]) {
 const matches = [...log.matchAll(/SEPIA_CAPSULE_LAUNCH (.+)/g)];
 assert.ok(matches.length > 0, "missing in-capsule launch census: " + log);
 const seen = JSON.parse(matches[0]![1]!);
 assert.equal(seen.write, "EROFS", "worker can bypass persistent quota");
 assert.equal(seen.executable, "/opt/sepia/node");
 assert.deepEqual(seen.argv, ["/opt/sepia/node", "/opt/sepia/pkg/bin/pi", ...words]);
}
const env = () => ({ SEPIA_TEST_CGROUP: process.env.SEPIA_TEST_CGROUP });

it("complete immutable runtime runs real CLI sessions and resumes their private transcript through the broker", async t => {
 if (!archive || !process.env.SEPIA_TEST_CGROUP) { t.skip("requires a built session capsule and an owned cgroup delegation"); return; }
 const first = await fixture(t); let before = "";
 for (const [index, f] of [first, await fixture(t, false, first.box)].entries()) {
  const host = ["--session-dir", f.paths.sessions, "--session", path.join(f.paths.sessions, "current.jsonl")];
  const words = ["--mode", "json", "-p", ...f.paths.arguments(host), "--model", "fixture/main", `capsule prompt ${index}`];
  const launch = f.launch(words);
  const child = spawn(launch.program, launch.args, { env: env(), stdio: ["ignore", "pipe", "pipe"] });
  const revoke = modelsUntilExit(f.lease, child); t.after(() => { revoke(); child.kill("SIGTERM"); });
  let out = "", errors = ""; child.stdout.on("data", bytes => { out += bytes; }); child.stderr.on("data", bytes => { errors += bytes; });
  const [code] = await bounded(once(child, "close")); assert.equal(code, 0, errors); assert.match(out, /capsule response/); assert.equal(f.calls(), 1);
  observedLauncher(errors, words);
  assert.match(errors, new RegExp(`"generation":${index+1}`));
  assert.equal(existsSync(path.join(f.box.project, "workspace-generation.txt")), false, "original workspace was mounted writable");
  assert.equal(readFileSync(path.join(f.box.vault, "slots", f.id, "control/workspace/current/workspace-generation.txt"), "utf8"), String(index+1));
  const transcript = readFileSync(path.join(f.box.vault, "slots", f.id, "data/current.jsonl"), "utf8");
  assert.ok(transcript.startsWith(before), "resume changed its durable prefix"); assert.match(transcript, new RegExp(`capsule prompt ${index}`)); before = transcript;
  assert.equal(existsSync(path.join(f.box.vault, "slots", f.id, "control/active")), false);
 }
});

it("complete immutable runtime carries real GUI RPC and revokes its broker before native cleanup", async t => {
 if (!archive || !process.env.SEPIA_TEST_CGROUP) { t.skip("requires a built session capsule and an owned cgroup delegation"); return; }
 const f = await fixture(t, true); let log = "";
 const child = new ThreadChild({ launch: words => f.launch([...words, ...args]), cwd: f.box.project, env: env(), emit: () => {}, log: line => { log += line; }, requestMs: 30_000 });
 t.after(async () => { await child.stop(); });
 await child.trust("/opt/sepia/pkg").catch(error => { throw new Error(`${error} ${log}`); });
 await child.command({ type: "prompt", message: "capsule GUI" }); await bounded(f.requested);
 await bounded(child.stop()); await bounded(f.aborted); await bounded(f.settled);
 observedLauncher(log, ["--mode", "rpc", "--no-mcp", ...args]);
 assert.equal(f.calls(), 1); assert.equal(existsSync(path.join(f.box.vault, "slots", f.id, "control/active")), false, log);
});


it("mapped capsule GUI sessions retain host identity across a real fork and resume", async t => {
 if (!archive || !process.env.SEPIA_TEST_CGROUP) { t.skip("requires a built session capsule and an owned cgroup delegation"); return; }
 const f = await fixture(t); let log = ""; let ended = deferred();
 const current = path.join(f.paths.sessions, "current.jsonl");
 const folder = new SessionFolder(f.paths.sessions, "fixture", cwd => cwd === f.box.project, new Handles(Buffer.alloc(32, 2)), f.paths);
 const child = new ThreadChild({ launch: words => f.launch([...words.slice(0, 3), ...f.paths.arguments(words.slice(3)), "--model", "fixture/main"]), session: folder.argsFor(current), file: current, cwd: f.box.project, env: env(), emit: record => { if (record.type === "agent_end") ended.resolve(); }, log: line => { log += line; }, requestMs: 30_000 });
 t.after(async () => { await child.stop(); });
 await child.trust("/opt/sepia/pkg");
 await child.command({ type: "prompt", message: "mapped GUI prompt" }); await bounded(ended.promise);
 const held = await child.sessionOf(); assert.equal(held.file, current, log);
 assert.equal(folder.ofTheFolder(current, f.box.project, held.id), true);
 const records = readFileSync(current, "utf8").trim().split("\n").map(line => JSON.parse(line));
 const entry = records.find(record => record.type === "message" && record.message.role === "user"); assert.ok(entry);
 await child.command({ type: "fork", entryId: entry.id });
 ended = deferred();
 await child.command({ type: "prompt", message: "persist mapped fork" }); await bounded(ended.promise);
 const fork = await child.sessionOf(); assert.ok(fork.file); assert.notEqual(fork.file, current);
 assert.equal(folder.holds(fork.file), true); assert.equal(folder.ofTheFolder(fork.file, f.box.project, fork.id), true);
 const opened = folder.located(Buffer.from(path.basename(fork.file))).opened;
 assert.equal(opened.cwd, f.box.project); assert.equal(folder.stillOpened(opened, f.box.project), true);
 await child.stop();
 const resumed = await fixture(t, false, f.box);
 const resume = new ThreadChild({ launch: words => resumed.launch([...words.slice(0, 3), ...resumed.paths.arguments(words.slice(3)), "--model", "fixture/main"]), session: folder.argsFor(fork.file), file: fork.file, cwd: f.box.project, env: env(), emit: () => {}, requestMs: 30_000 });
 t.after(async () => { await resume.stop(); }); await resume.trust("/opt/sepia/pkg");
 assert.deepEqual(await resume.sessionOf(), fork); await resume.stop();
});


it("generated worker configuration connects real CLI and GUI to the host provider SDK", async t => {
 if (!archive || !process.env.SEPIA_TEST_CGROUP) { t.skip("requires a built session capsule and an owned cgroup delegation"); return; }
 const key = "SYNTHETIC_CAPSULE_KEY"; let calls = 0;
 const http = createHTTPServer((request, response) => {
  assert.equal(request.headers.authorization, "Bearer " + key); calls++;
  let body = ""; request.on("data", bytes => { body += bytes; }); request.on("end", () => {
   const input = JSON.parse(body); assert.equal(input.model, "main"); assert.ok(Array.isArray(input.messages));
   response.writeHead(200, { "content-type": "text/event-stream" });
   for (const [delta, finish_reason] of [[{ role: "assistant", content: "real SDK broker response" }, null], [{}, "stop"]]) response.write(`data: ${JSON.stringify({ id: "local", object: "chat.completion.chunk", created: 1, model: "main", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
   response.end("data: [DONE]\n\n");
  });
 });
 http.listen(0, "127.0.0.1"); await once(http, "listening");
 t.after(async () => { http.closeAllConnections(); await new Promise<void>(yes => http.close(() => yes())); });
 const model = { provider: "fixture", id: "main", name: "Fixture", api: "openai-completions", baseUrl: `http://127.0.0.1:${(http.address() as { port: number }).port}/v1`, reasoning: false, input: ["text"] as ("text")[], contextWindow: 8192, maxTokens: 128, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
 const box = newBox(workerConfiguration([model], "fixture/main")); const adapter = providerAdapter({ model, apiKey: key });
 const first = await fixture(t, false, box, adapter); const environment = { ...env(), SEPIA_TEST_WORKER_CONFIG: box.workerConfig };
 const words = ["--mode", "json", "-p", ...args, "provider through isolated CLI"];
 const invocation = first.launch(words); const native = spawn(invocation.program, invocation.args, { env: environment, stdio: ["ignore", "pipe", "pipe"] });
 t.after(() => { first.lease.revoke(); native.kill("SIGTERM"); }); modelsUntilExit(first.lease, native);
 let output = "", errors = ""; native.stdout.on("data", bytes => { output += bytes; }); native.stderr.on("data", bytes => { errors += bytes; });
 const [code] = await bounded(once(native, "close")); assert.equal(code, 0, errors); assert.match(output, /real SDK broker response/); observedLauncher(errors, words);
 assert.doesNotMatch(output + errors, /SYNTHETIC_CAPSULE_KEY/);
 const second = await fixture(t, false, box, adapter); const ended = deferred(); let seen = "";
 const child = new ThreadChild({ launch: words => second.launch([...words, ...args]), cwd: box.project, env: environment, emit: event => { seen += JSON.stringify(event); if (event.type === "agent_end") ended.resolve(); }, requestMs: 30_000 });
 t.after(async () => { await child.stop(); }); await child.trust("/opt/sepia/pkg");
 await child.command({ type: "prompt", message: "provider through isolated GUI" }); await bounded(ended.promise); await child.stop();
 assert.match(seen, /real SDK broker response/); assert.doesNotMatch(seen, /SYNTHETIC_CAPSULE_KEY/); assert.equal(calls, 2);
});

for (const probe of ["probe-workspace-quotas", "probe-unsafe-workspace"]) it(`product controller ${probe} retains bounded persistent state`, async t => {
 if (!archive || !process.env.SEPIA_TEST_CGROUP) { t.skip("requires a built capsule and owned cgroup"); return; }
 const f = await fixture(t);
 const words = ["--mode", "json", "-p", ...args, probe]; const launch = f.launch(words);
 const child = spawn(launch.program, launch.args, { env: env(), stdio: ["ignore", "pipe", "pipe"] });
 const revoke = modelsUntilExit(f.lease, child); t.after(() => { revoke(); child.kill("SIGTERM"); });
 let errors = ""; child.stdout.resume(); child.stderr.on("data", bytes => { errors += bytes; });
 const [code] = await bounded(once(child, "close"));
 const slot = path.join(f.box.vault, "slots", f.id);
 if (probe === "probe-workspace-quotas") {
  assert.equal(code, 0, errors); assert.match(errors, /"bytes":"ENOSPC"/); assert.match(errors, /"entries":"ENOSPC"/);
  assert.equal(readFileSync(path.join(slot, "control/workspace/current/workspace-generation.txt"), "utf8"), "1");
  assert.equal(existsSync(path.join(slot, "control/active")), false);
 } else {
  assert.notEqual(code, 0, errors);
  assert.match(errors, /sandbox workspace entry is not safely copyable/, "controller hid the publication failure");
  assert.equal(existsSync(path.join(slot, "control/active")), true, "uncertain workspace released its reservation");
  assert.equal(existsSync(path.join(slot, "control/workspace/current/workspace-generation.txt")), false, "partial workspace was published");
  const retry = spawn(launch.program, launch.args, { env: env(), stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => retry.kill("SIGTERM")); retry.stdout.resume(); retry.stderr.resume();
  const [again] = await bounded(once(retry, "close")); assert.notEqual(again, 0, "dirty session was silently recovered");
 }
 assert.equal(existsSync(path.join(f.box.project, "workspace-generation.txt")), false);
});
