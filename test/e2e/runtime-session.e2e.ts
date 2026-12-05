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
function newBox() {
 const root = mkdtempSync(path.join(os.tmpdir(), "sepia-runtime-session-"));
 const vault = path.join(root, "vault"), project = path.join(root, "project"), settings = path.join(root, "settings.json");
 for (const dir of [vault, project]) mkdirSync(dir, { mode: 0o700 });
 writeFileSync(settings, JSON.stringify({ packages: ["/opt/sepia/pkg"], extensions: ["/opt/sepia/pkg/fixtures/broker-provider.ts", "/opt/sepia/pkg/fixtures/runtime-launch.ts"], enableInstallTelemetry: false }));
 return { root, vault, project, settings };
}
async function fixture(t: TestContext, slow = false, box = newBox()) {
 // Keep Unix socket names short even when mutation tests nest scratch wrappers.
 const broker = mkdtempSync(path.join(os.tmpdir(), "broker-"));
 assert.ok(Buffer.byteLength(path.join(broker, "session.sock")) <= 100, "capsule fixture socket path too long");
 const requested = deferred(), settled = deferred(), aborted = deferred(); let calls = 0;
 const adapter: ModelAdapter = (_request, signal) => {
  calls++; requested.resolve(); signal.addEventListener("abort", aborted.resolve, { once: true });
  async function* events() { try { if (slow) await aborted.promise; else yield { text: "capsule response" }; } finally { settled.resolve(); } }
  return { events: events(), settled: settled.promise };
 };
 const lease = modelLease({ models: new Map([["fixture/main", adapter]]), maxConnections: 10, maxActive: 2, requestBytes: 1 << 20, responseBytes: 65536, frameBytes: 4096, maxTokens: 128, requestMs: 30_000, leaseMs: 120_000 });
 const server = createServer(socket => lease.attach(socket)); server.listen(path.join(broker, "model.sock")); await once(server, "listening");
 t.after(async () => { lease.revoke(); await new Promise<void>(yes => server.close(() => yes())); });
 const id = "capsule_session_01";
 const paths = new SessionPaths(path.join(box.vault, id, "data"), box.project);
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
  const transcript = readFileSync(path.join(f.box.vault, f.id, "data/current.jsonl"), "utf8");
  assert.ok(transcript.startsWith(before), "resume changed its durable prefix"); assert.match(transcript, new RegExp(`capsule prompt ${index}`)); before = transcript;
  assert.equal(existsSync(path.join(f.box.vault, f.id, "control/active")), false);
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
 assert.equal(f.calls(), 1); assert.equal(existsSync(path.join(f.box.vault, f.id, "control/active")), false, log);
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
