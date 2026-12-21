import { checkpointInvocation, runCheckpointCLI } from "../../supervisor/checkpoints.ts";
import { dataRootOf } from "../../extensions/shared/data-root.ts";
import { spawnNativeSession } from "../../supervisor/native-session.ts";
import { SessionController, type NativeRequest } from "../../supervisor/session-controller.ts";
import { startControllerCLI } from "../../supervisor/cli-start.ts";
import { startGui } from "../../gui/server.ts";
import { Folders } from "../../gui/folders.ts";
import { homeBeside } from "../fixtures/gui-home.ts";
import { createHash } from "node:crypto";
import { Writable } from "node:stream";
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

import { assertSessionCapsuleCurrent } from "../../scripts/session-capsule.mjs";

const archive = process.env.SEPIA_TEST_SESSION_CAPSULE;
// Refuse a stale artifact before allocating listeners, leases or native helpers.
if (archive) assertSessionCapsuleCurrent(archive);
let helper: string | undefined;
function nativeHelper(): string {
 if (helper) return helper;
 const root = mkdtempSync(path.join(os.tmpdir(), "sepia-capsule-helper-"));
 for (const [source, name] of [["../test/fixtures/capsule-session/main.go", "session"], ["./cmd/session-init", "init"], ["./cmd/session-controller", "controller"]]) {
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
// A resumed session keeps its identity. Independent fixtures must not share a worker cgroup.
let boxNumber = 0;
function newBox(generated?: { settings: string; broker: string }) {
 const root = mkdtempSync(path.join(os.tmpdir(), "sepia-runtime-session-"));
 const vault = path.join(root, "vault"), project = path.join(root, "project"), settings = path.join(root, "settings.json");
 for (const dir of [vault, project]) mkdirSync(dir, { mode: 0o700 });
 const config = generated ? JSON.parse(generated.settings) : { packages: ["/opt/sepia/pkg"], extensions: ["/opt/sepia/pkg/fixtures/broker-provider.ts"], enableInstallTelemetry: false };
 config.extensions.push("/opt/sepia/pkg/fixtures/runtime-launch.ts"); writeFileSync(settings, JSON.stringify(config));
 const workerConfig = generated ? path.join(root, "broker.json") : undefined;
 if (workerConfig) writeFileSync(workerConfig, generated!.broker, { mode: 0o600 });
 return { id: "capsule_session_" + ++boxNumber, root, vault, project, settings, workerConfig };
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
 // Synthetic host handshake for the current strict profile bootstrap. No worker
 // request can grant a model, switch a profile or introduce another action.
 let bootstrapCalls = 0;
 const bootstrap: ModelAdapter = request => {
  assert.deepEqual(request.messages, [{ action: "bootstrap", parent: null }]);
  bootstrapCalls++;
  const models = box.workerConfig ? JSON.parse(readFileSync(box.workerConfig, "utf8")).models : [];
  return { settled: Promise.resolve(), events: (async function* () { yield { selection: { profile: null, overrides: {} }, models, profiles: [], identity: "synthetic-session" }; })() };
 };
 const lease = modelLease({ models: new Map([["fixture/main", selected], ["sepia/control", bootstrap]]), maxConnections: 10, maxActive: 2, requestBytes: 1 << 20, responseBytes: 65536, frameBytes: 4096, maxTokens: 128, requestMs: 30_000, leaseMs: 120_000 });
 const server = createServer(socket => lease.attach(socket)); server.listen(path.join(broker, "model.sock")); await once(server, "listening");
 t.after(async () => { lease.revoke(); await new Promise<void>(yes => server.close(() => yes())); });
 const { id } = box;
 const paths = new SessionPaths(path.join(box.vault, "slots", id, "data"), box.project);
 const launch = (args: string[]) => ({ program: nativeHelper(), args: [box.vault, id, archive!, box.settings, box.project, broker, ...args], models: lease, sessions: paths });
 return { box, id, broker, launch, paths, lease, requested: requested.promise, settled: settled.promise, aborted: aborted.promise, calls: () => calls, bootstrapCalls: () => bootstrapCalls };
}
// The argv helper owns a native worker. After EOF it must finish publication and release
// the worker before the next launch. A forced stop must fail the test that caused it.
async function stopHelper(child: ThreadChild, box: ReturnType<typeof newBox>) {
 await child.stop(30_000);
 assert.equal(child.exitCode, 0, "native helper did not exit cleanly");
 assert.equal(existsSync(path.join(box.vault, "slots", box.id, "control/active")), false);
 assert.equal(existsSync(path.join(process.env.SEPIA_TEST_CGROUP!, "product-" + box.id)), false, "worker cgroup was not released");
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
 // Use the strict control channel so stop() supervises native cleanup, just
 // as in the GUI. A plain argv helper gets the ordinary child's kill timer.
 const { request, program } = authorityOf(f);
 const controller = await SessionController.prepare(program, [{ request, broker: () => ({ directory:f.broker, models:f.lease }) }]);
 const paths = controller.paths(f.box.project);
 const session = ["--session-dir", paths.sessions, "--session", path.join(paths.sessions, "current.jsonl")];
 const child = new ThreadChild({ launch: controller.gui(f.box.project), session, cwd: f.box.project, env: env(), emit: () => {}, log: line => { log += line; }, requestMs: 30_000 });
 t.after(async () => { await child.stop(); });
 await child.trust("/opt/sepia/pkg").catch(error => { throw new Error(`${error} ${log}`); });
 await child.command({ type: "prompt", message: "capsule GUI" }); await bounded(f.requested);
 await bounded(child.stop()); await bounded(f.aborted); await bounded(f.settled);
 observedLauncher(log, ["--mode", "rpc", "--no-mcp", ...paths.arguments(session)]);
 assert.equal(f.calls(), 1);
 assert.equal(child.exitSignal, null, "native cleanup interrupted");
 const control = path.join(f.box.vault, "slots", f.id, "control");
 assert.equal(existsSync(path.join(control, "active")), false);
 assert.equal(readFileSync(path.join(control, "workspace/current/workspace-generation.txt"), "utf8"), "1");
 assert.equal(existsSync(path.join(f.box.project, "workspace-generation.txt")), false);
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
 await stopHelper(child, f.box);
 const resumed = await fixture(t, false, f.box);
 const resume = new ThreadChild({ launch: words => resumed.launch([...words.slice(0, 3), ...resumed.paths.arguments(words.slice(3)), "--model", "fixture/main"]), session: folder.argsFor(fork.file), file: fork.file, cwd: f.box.project, env: env(), emit: () => {}, requestMs: 30_000 });
 t.after(async () => { await resume.stop(); }); await resume.trust("/opt/sepia/pkg");
 assert.deepEqual(await resume.sessionOf(), fork); await stopHelper(resume, f.box);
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
 assert.doesNotMatch(output + errors, /SYNTHETIC_CAPSULE_KEY/); assert.ok(first.bootstrapCalls() >= 2, "CLI omitted strict bootstrap");
 const second = await fixture(t, false, box, adapter); const ended = deferred(); let seen = "";
 const child = new ThreadChild({ launch: words => second.launch([...words, ...args]), cwd: box.project, env: environment, emit: event => { seen += JSON.stringify(event); if (event.type === "agent_end") ended.resolve(); }, requestMs: 30_000 });
 t.after(async () => { await child.stop(); }); await child.trust("/opt/sepia/pkg");
 await child.command({ type: "prompt", message: "provider through isolated GUI" }); await bounded(ended.promise); await stopHelper(child, box);
 assert.match(seen, /real SDK broker response/); assert.doesNotMatch(seen, /SYNTHETIC_CAPSULE_KEY/); assert.equal(calls, 2); assert.ok(second.bootstrapCalls() >= 2, "GUI omitted strict bootstrap");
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

it("real GUI startup and CLI share the provisioned catalog and refuse historical fallback", async t => {
 if (!archive || !process.env.SEPIA_TEST_CGROUP) { t.skip("requires a built capsule and owned cgroup"); return; }
 const first=await fixture(t);const scopes=[first,await fixture(t,false,first.box),await fixture(t,false,first.box)];let used=0;
 const {request,program}=authorityOf(first);let taskReads=0;
 const controller=await SessionController.prepare(program,[{request,tasks:()=>{taskReads++;return {list:()=>[]} as any;},live:()=>({consent(){},change(){throw new Error("fixture has no live selection");}} as any),broker:()=>{const f=scopes[used++]!;return {directory:f.broker,models:f.lease};}}]);
 assert.equal(used,0,"provision acquired model authority");
 // Prepared values cannot be changed through the original mutable input.
 request.Project="/wrong";request.ID="wrong";
 let output="",errors="";const stdout=new Writable({write(chunk,_encoding,done){output+=chunk;done();}});const stderr=new Writable({write(chunk,_encoding,done){errors+=chunk;done();}});
 const cli=await startControllerCLI({controller,project:first.box.project,prompt:"catalog CLI",stdout,stderr}).catch(error=>{throw new Error(`${error} ${errors} ${output}`);});assert.match(output,/capsule response/);assert.equal(cli.code,0);assert.ok(first.bootstrapCalls()>0,"controller omitted strict bootstrap");
 const makeGUI=()=>startGui({controller,cwd:first.box.project,env:{...homeBeside(first.box.project),SEPIA_LANGUAGE:"en",LANG:"C.UTF-8"},packageRoot:REPO_ROOT,commandMs:30000});
 let gui=await makeGUI();t.after(async()=>gui.close());
 const api=async(route:string,data:unknown={})=>{const response=await fetch(gui.origin+"/api/"+route,{method:"POST",headers:{Origin:gui.origin,"X-Sepia-Key":gui.key,"Content-Type":"application/json"},body:JSON.stringify(data)});return {status:response.status,body:await response.json() as any};};
 const initial=await api("sessions");assert.equal(initial.body.groups.flatMap((g:any)=>g.sessions).length,1,"CLI catalog missing at GUI startup");
 const retained=initial.body.groups.flatMap((g:any)=>g.sessions)[0].handle;
 assert.equal((await api("sessions/measure",{handle:retained})).status,409);
 assert.equal((await api("sessions/delete",{handle:retained,kept:true})).status,409);
 assert.equal((await api("new",{private:true})).status,409);
 assert.equal(existsSync(path.join(dataRootOf(homeBeside(first.box.project)),"gui-private")),false,"refused private project left a directory");
 const foreign=mkdtempSync(path.join(os.tmpdir(),"unprepared-"));assert.equal((await api("new",{path:foreign})).status,409);assert.equal(used,1);
 const made=await api("new",{path:first.box.project});assert.equal(made.status,201,JSON.stringify(made.body));
 assert.equal((await api("profile",{thread:made.body.id,profileId:null})).status,409);
 const command=await api("command",{thread:made.body.id,command:{type:"prompt",message:"catalog GUI"}});assert.equal(command.status,200,JSON.stringify(command.body));
 let settled=false;for(let i=0;i<200;i++){const state=await api("command",{thread:made.body.id,command:{type:"get_state"}});const files=(await api("sessions",{})).body.groups?.flatMap((g:any)=>g.sessions)??[];if(files.length>=2&&state.body.data?.isStreaming===false){settled=true;break;}await new Promise(yes=>setTimeout(yes,50));}
 assert.equal(settled,true,"GUI session never settled");assert.equal((await api("end",{thread:made.body.id})).status,200);
 const listed=await api("sessions");assert.equal(listed.status,200,JSON.stringify(listed.body));const rows=listed.body.groups.flatMap((g:any)=>g.sessions);assert.equal(rows.length,2,JSON.stringify(listed.body));
 const cliRow=rows.find((row:any)=>row.title.includes("catalog CLI"));assert.ok(cliRow);
 await gui.close();gui=await makeGUI();
 const again=await api("sessions");const reopenedRows=again.body.groups.flatMap((g:any)=>g.sessions);assert.equal(reopenedRows.length,2);
 const chosen=reopenedRows.find((row:any)=>row.title.includes("catalog CLI"));assert.ok(chosen);
 const opened=await api("open",{handle:chosen.handle});assert.equal(opened.status,201,JSON.stringify(opened.body));
 assert.equal((await api("tasks",{thread:opened.body.id})).status,200);assert.equal(taskReads,1);
 const prompt=await api("command",{thread:opened.body.id,command:{type:"prompt",message:"second catalog message"}});assert.equal(prompt.status,200);
 for(let i=0;i<200;i++){const state=await api("command",{thread:opened.body.id,command:{type:"get_state"}});if(state.body.data?.isStreaming===false)break;await new Promise(yes=>setTimeout(yes,50));}
 const messages=await api("command",{thread:opened.body.id,command:{type:"get_fork_messages"}});assert.equal(messages.body.data?.messages?.length,2);
 const fork=await api("command",{thread:opened.body.id,command:{type:"fork",entryId:messages.body.data.messages[1].entryId}});assert.equal(fork.status,200,JSON.stringify(fork.body));assert.equal(fork.body.data.cancelled,false);
 const afterFork=(await api("sessions")).body.groups.flatMap((g:any)=>g.sessions);const heldFork=afterFork.find((row:any)=>row.thread?.id===opened.body.id);assert.ok(heldFork);assert.notEqual(heldFork.handle,chosen.handle);
 const live=(await api("threads")).body.threads.find((row:any)=>row.id===opened.body.id);assert.equal(live?.exited,false);
 const taskRoutes:Array<[string,Record<string,unknown>]>=[["tasks",{}],...["launch","inspect","stop","release","delete-archive"].map(action=>["tasks/action",{action,task:"t1",id:"task-"+"a".repeat(59),revision:"b".repeat(64),confirm:true}] as [string,Record<string,unknown>])];
 for(const [route,extra] of taskRoutes){
  const refused=await api(route,{thread:opened.body.id,...extra});assert.equal(refused.status,409,JSON.stringify(refused.body));assert.equal(refused.body.error,"task.reopen");
 }
 assert.equal(taskReads,1,"forked task routes accessed the original session registry");
 assert.equal((await api("end",{thread:opened.body.id})).status,200);assert.equal(used,3);
 // The real fork also rebinds extension resources, so the launch fixture records five session starts.
 assert.equal(readFileSync(path.join(first.box.vault,"slots",first.id,"control/workspace/current/workspace-generation.txt"),"utf8"),"5");
 assert.equal(existsSync(path.join(first.box.project,"workspace-generation.txt")),false);
});
function authorityOf(first:Awaited<ReturnType<typeof fixture>>) {
 const program=path.join(path.dirname(nativeHelper()),"controller");const init=path.join(path.dirname(program),"init");
 const info=JSON.parse(readFileSync(archive+".json","utf8"));const initBody=readFileSync(init);
 const settings=JSON.parse(readFileSync(first.box.settings,"utf8"));settings.defaultProvider="fixture";settings.defaultModel="main";
 const request:NativeRequest={Version:1,Vault:first.box.vault,ID:first.id,Project:first.box.project,Cgroup:process.env.SEPIA_TEST_CGROUP!,Policy:{Slots:4,Bytes:2**31,Entries:65536,Transcript:{Bytes:128<<20,FileBytes:64<<20,Files:32},Workspace:{Bytes:8<<20,Entries:1024,Depth:32}},Runtime:{Path:archive!,SHA256:info.sha256,Size:info.size},RuntimeLimits:{Bytes:info.dataBytes,Entries:info.entries,Depth:64},Init:{Path:init,SHA256:createHash("sha256").update(initBody).digest("hex"),Size:initBody.length},Selection:[],Settings:JSON.stringify(settings),Models:'{"version":1,"models":[]}',LimitMS:90000};
 return {request,program};
}

it("strict checkpoint CLI and GUI restore the private project only after fresh consent", { timeout: 180_000 }, async t => {
 if (!archive || !process.env.SEPIA_TEST_CGROUP) { t.skip("requires a built capsule and owned cgroup"); return; }
 const first = await fixture(t);
 const { project, vault } = first.box;
 const counter = "workspace-generation.txt", keep = "keep.txt";
 // Give absent user rules a dedicated, stable parent, as in a provisioned deployment.
 mkdirSync(path.join(first.box.root,"agent/sepia"),{recursive:true});
 writeFileSync(path.join(project, counter), "41");
 writeFileSync(path.join(project, keep), "selected");
 const { request, program } = authorityOf(first);
 request.Selection = [counter, keep];
 const current = path.join(vault, "slots", first.id, "control/workspace/current");
 const read = (file:string) => readFileSync(path.join(current, file), "utf8");
 let launches = 0;
 const prepare = (scope:typeof first) => SessionController.prepare(program, [{
  request,
  live: () => ({ consent() {} } as any),
  broker: () => { launches++; return { directory:scope.broker, models:scope.lease }; },
 }]);
 const cli = async (...words:string[]) => {
  let text = "";
  const output = new Writable({ write(chunk, _encoding, done) { text += chunk; done(); } });
  const action = checkpointInvocation(["self", "checkpoints", ...words]);
  const code = await runCheckpointCLI(program, request, action, output);
  const report = JSON.parse(text);
  assert.equal(code, 0, report.status);
  return report;
 };
 const controller = await prepare(first);
 assert.equal((await cli("review")).enabled, false);
 assert.equal((await cli("enable", "--confirm")).status, "enabled");
 assert.equal((await cli("review")).pair, "");
 assert.equal(launches, 0);
 const sink = new Writable({ write(_chunk, _encoding, done) { done(); } });
 const result = await startControllerCLI({ controller, project, prompt:"checkpoint CLI", stdout:sink, stderr:sink });
 assert.equal(result.code, 0);
 assert.equal(read(counter), "42");
 const initial = await cli("review");
 assert.equal(initial.enabled, true);
 assert.equal(initial.changes.length, 1);
 const change = initial.changes[0];
 assert.equal(change.path, counter);
 assert.equal(change.kind, "modify");
 assert.match(change.diff, /\n-42\n/);
 assert.match(change.diff, /\n\+41\n/);

 // Reopening the catalog must preserve the pair and never import human edits.
 writeFileSync(path.join(project, counter), "700");
 writeFileSync(path.join(project, keep), "external");
 const second = await fixture(t, false, first.box);
 const gui = await startGui({ controller:await prepare(second), cwd:project,
  env:{ ...homeBeside(project), SEPIA_LANGUAGE:"en", LANG:"C.UTF-8" }, packageRoot:REPO_ROOT, commandMs:30_000 });
 t.after(async () => gui.close());
 const api = async (route:string, data:unknown, expected=200) => {
  const response = await fetch(gui.origin + "/api/" + route, {
   method:"POST", headers:{ Origin:gui.origin, "X-Sepia-Key":gui.key, "Content-Type":"application/json" },
   body:JSON.stringify(data), signal:AbortSignal.timeout(60_000),
  });
  assert.equal(response.status, expected, route);
  return await response.json() as any;
 };
 const groups = await api("folders", {});
 const folder = groups.folders.find((item:any) => item.path === project)?.id;
 assert.ok(folder && groups.checkpoints.includes(folder));
 const review = () => api("checkpoints", { folder, action:"review" });
 const restore = (revision:string, id:string) => api("checkpoints", { folder, action:"restore", revision, files:[id], confirm:true });
 const reopened = await review();
 assert.equal(reopened.project, project);
 assert.equal(reopened.revision, initial.revision);
 assert.deepEqual(reopened.changes, initial.changes);

 // A newly denied file disappears even if the page still has its old ID.
 const rules = path.join(project, ".pi/sepia");
 mkdirSync(rules, { recursive:true });
 writeFileSync(path.join(rules, "permissions.json"), JSON.stringify({ deny:["read(" + counter + ")"] }));
 const hidden = await review();
 assert.equal(hidden.blocked, 1);
 assert.deepEqual(hidden.changes, []);
 assert.ok(!JSON.stringify(hidden).includes(counter));
 assert.equal((await restore(initial.revision, change.id)).status, "conflict");
 assert.equal(read(counter), "42");
 writeFileSync(path.join(rules, "permissions.json"), "{}");
 const granted = await review();
 assert.notEqual(granted.revision, initial.revision);
 const applied = await restore(granted.revision, granted.changes[0].id);
 assert.equal(applied.status, "restored");
 assert.deepEqual(applied.restored, [granted.changes[0].id]);
 assert.equal(read(counter), "41");
 assert.equal(read(keep), "selected");
 assert.equal(launches, 1, "review or restoration started a worker");

 // A real GUI worker starts from the restored seed. Even an identical diff
 // belongs to a different checkpoint and cannot reuse the previous approval.
 const flush = t.mock.method(Folders.prototype, "flush");
 const made = await api("new", { path:project }, 201);
 try { assert.equal((await review()).status, "busy"); }
 finally { await api("end", { thread:made.id }); }
 assert.equal(flush.mock.callCount(), 1, "settle deferred folder activity before returning from end");
 const saved = JSON.parse(readFileSync(path.join(homeBeside(project).PI_CODING_AGENT_DIR, "sepia/gui-folders.json"), "utf8"));
 assert.equal(typeof saved.folders.find((item:any) => item.path === project)?.lastUsed, "number");
 assert.equal(read(counter), "42");
 const next = await review();
 assert.notEqual(next.revision, granted.revision);
 assert.equal(next.changes[0].diff, change.diff);
 assert.equal((await restore(granted.revision, granted.changes[0].id)).status, "conflict");
 assert.equal(read(counter), "42");
 const final = await cli("restore", next.revision, "--confirm=" + next.changes[0].id);
 assert.equal(final.status, "restored");
 assert.deepEqual(final.restored, [next.changes[0].id]);
 const done = await review();
 assert.deepEqual(done.changes, []);
 assert.equal((await api("checkpoints", { folder, action:"disable", revision:done.pair, confirm:true })).status, "disabled");
 assert.equal((await cli("review")).enabled, false);
 assert.equal(launches, 2);
 assert.equal(read(counter), "41");
 assert.equal(read(keep), "selected");
 assert.equal(readFileSync(path.join(project, counter), "utf8"), "700");
 assert.equal(readFileSync(path.join(project, keep), "utf8"), "external");
});

for (const ending of ["owner loss","deadline"]) it(`native controller ${ending} cancels the real worker before releasing its slot`,async t=>{
 if(!archive||!process.env.SEPIA_TEST_CGROUP){t.skip("requires a built capsule and owned cgroup");return;}
 const f=await fixture(t,true);const {request,program}=authorityOf(f);if(ending==="deadline")request.LimitMS=15000;
 const controller=await SessionController.prepare(program,[{request,broker:()=>({directory:f.broker,models:f.lease})}]);
 const paths=controller.paths(f.box.project);const call=controller.launch(f.box.project,["--mode","json","-p"],["--session-dir",paths.sessions,"--session",path.join(paths.sessions,"lost.jsonl")]);
 const packet=JSON.parse(call.control!.toString());packet.Args.push("--","owner loss");
 const child=spawnNativeSession(program,Buffer.from(JSON.stringify(packet)));const revoke=modelsUntilExit(f.lease,child);t.after(()=>{revoke();child.kill("SIGKILL");});
 child.stdin.end();child.stdout.resume();let errors="";child.stderr.on("data",b=>errors+=b);const closed=once(child,"close");
 await bounded(Promise.race([f.requested,closed.then(([code])=>{throw new Error(`controller closed before provider: ${code}; ${errors}`);})]));const activeAt=Date.now();if(ending==="owner loss")(child.stdio[4] as unknown as Writable).destroy();
 const [code]=await bounded(closed);assert.notEqual(code,0,errors);if(ending==="deadline")assert.ok(Date.now()-activeAt<20000,"native limit was not enforced before broker timeout");await bounded(f.aborted);await bounded(f.settled);
 assert.equal(existsSync(path.join(f.box.vault,"slots",f.id,"control/active")),false,errors);
 assert.equal(readFileSync(path.join(f.box.vault,"slots",f.id,"control/workspace/current/workspace-generation.txt"),"utf8"),"1");
});


it("immutable GIT1 records and restores task directory observations without replay", { timeout: 180_000 }, async t => {
 if (!archive || !process.env.SEPIA_TEST_CGROUP) { t.skip("requires a built session capsule and an owned cgroup delegation"); return; }
 const key = "SYNTHETIC_GIT1_KEY", failures: string[] = []; let calls = 0;
 const http = createHTTPServer((request, response) => {
  let raw = ""; request.on("data", bytes => { raw += bytes; });
  request.on("end", () => {
   try {
    assert.equal(request.headers.authorization, "Bearer " + key);
    const body = JSON.parse(raw); assert.equal(body.model, "main"); assert.ok(Array.isArray(body.messages));
    const step = calls++;
    assert.ok(step < 3, "inspection or restore unexpectedly invoked the provider");
    const call = step === 0 ? { name: "write", arguments: { path: "selected/canary.txt", content: "private task file" } }
     : step === 1 ? { name: "team_tasks", arguments: { action: "create", title: "Inspect the strict task directory" } } : undefined;
    const delta = call ? { role: "assistant", tool_calls: [{ index: 0, id: `git1_${step}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] }
     : { role: "assistant", content: "The task remains pending." };
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const [part, finish] of [[delta, null], [{}, call ? "tool_calls" : "stop"]]) response.write("data: " + JSON.stringify({ id: "local", object: "chat.completion.chunk", created: 1, model: "main", choices: [{ index: 0, delta: part, finish_reason: finish }] }) + "\n\n");
    response.end("data: [DONE]\n\n");
   } catch (error) { failures.push(String(error)); response.writeHead(500); response.end("synthetic GIT1 provider refused"); }
  });
 });
 http.listen(0, "127.0.0.1"); await once(http, "listening");
 t.after(async () => { http.closeAllConnections(); await new Promise<void>(yes => http.close(() => yes())); });
 const model = { provider: "fixture", id: "main", name: "Fixture", api: "openai-completions", baseUrl: `http://127.0.0.1:${(http.address() as { port: number }).port}/v1`, reasoning: false, input: ["text"] as ("text")[], contextWindow: 8192, maxTokens: 128, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
 const box = newBox(workerConfiguration([model], "fixture/main"));
 writeFileSync(path.join(box.project, "host-canary.txt"), "preserve host edits");
 const adapter = providerAdapter({ model, apiKey: key });
 const environment = { ...env(), SEPIA_TEST_WORKER_CONFIG: box.workerConfig };
 async function waitFor<T>(read: () => T | undefined): Promise<T> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) { const result = read(); if (result !== undefined) return result; await new Promise<void>(yes => setTimeout(yes, 20)); }
  throw new Error("strict GIT1 observation deadline");
 }
 type Record = { [name: string]: any };
 function recordedBindings(file: string) {
  return readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line))
   .filter(entry => entry.type === "custom" && entry.customType === "sepia-ultracode-run-v1")
   .flatMap(entry => entry.data?.taskDelta ?? []).filter(task => task.id === "t1" && task.workspace)
   .map(task => task.workspace);
 }
 const first = await fixture(t, false, box, adapter); const records: Record[] = []; let errors = "";
 let acknowledged: { bindings?: unknown[]; error?: unknown } | undefined;
 const child = new ThreadChild({ launch: words => first.launch([...words, ...args, "--permission-mode", "bypass"]), cwd: box.project, env: environment, emit: record => {
  // Capture storage synchronously at the first processing of the success notification.
  // Reading after awaiting the command could conceal a delayed append.
  if (!acknowledged && record.type === "extension_ui_request" && record.method === "notify" && String(record.message).includes("Directory selection recorded for the task")) {
   try { acknowledged = { bindings: recordedBindings(path.join(first.paths.sessions, "current.jsonl")) }; }
   catch (error) { acknowledged = { error }; }
  }
  records.push(record);
 }, log: line => { errors += line; }, requestMs: 30_000 });
 t.after(async () => { await child.stop(); });
 let saved: unknown;
 try {
  await child.trust("/opt/sepia/pkg");
  await child.command({ type: "prompt", message: "ultracode: create a private file and a pending task for its directory" });
  await waitFor(() => records.find(record => record.type === "agent_settled"));
  assert.deepEqual(failures, [], errors); assert.equal(calls, 3);
  await child.command({ type: "prompt", message: "/ultracode stop" });
  const from = records.length;
  const attaching = child.command({ type: "prompt", message: "/ultracode workspace attach t1 selected" });
  let commandError: unknown; void attaching.catch(error => { commandError = error; });
  let confirmed = false;
  for (let page = 0; page < 20; page++) {
   const question = await waitFor(() => { if (commandError) throw commandError; return child.dialogs.replay().find(q => String(q.title).startsWith("Attach directory to task t1")); });
   const value = (question.options as string[]).find(option => option.startsWith("Continue (") || option === "Record directory selection");
   assert.ok(value, JSON.stringify(question));
   child.dialogs.answer({ type: "extension_ui_response", id: question.id, value });
   if (value === "Record directory selection") { confirmed = true; break; }
  }
  assert.ok(confirmed); await attaching;
  await waitFor(() => records.slice(from).find(record => record.type === "extension_ui_request" && record.method === "notify" && String(record.message).includes("Directory selection recorded for the task")));
  assert.ok(acknowledged, "success notification was not captured");
  if (acknowledged.error) throw acknowledged.error;
  const current = acknowledged.bindings!;
  assert.equal(current.length, 1, "attachment must be in storage when the acknowledgement is processed"); saved = current[0];
  assert.equal((saved as { path: string }).path, "selected");
  const at = records.length; await child.command({ type: "prompt", message: "/ultracode workspace inspect t1" });
  const inspection = await waitFor(() => records.slice(at).find(record => record.type === "extension_ui_request" && record.method === "notify"));
  assert.match(String(inspection.message), /The same root and directory identities are present/);
  assert.equal(records.slice(from).some(record => record.type === "agent_start"), false); assert.equal(calls, 3);
 } finally { await stopHelper(child, box); }
 assert.equal(readFileSync(path.join(box.project, "host-canary.txt"), "utf8"), "preserve host edits");
 assert.equal(existsSync(path.join(box.project, "selected")), false, "private workspace copied changes into host project");
 assert.equal(readFileSync(path.join(box.vault, "slots", first.id, "control/workspace/current/selected/canary.txt"), "utf8"), "private task file");
 const second = await fixture(t, false, box, adapter); const replay: Record[] = [];
 const resumed = new ThreadChild({ launch: words => second.launch([...words, ...args, "--permission-mode", "bypass"]), cwd: box.project, env: environment, emit: record => replay.push(record), requestMs: 30_000 });
 t.after(async () => { await resumed.stop(); });
 try {
  await resumed.trust("/opt/sepia/pkg");
  await resumed.command({ type: "prompt", message: "/ultracode workspace" });
  await waitFor(() => replay.find(record => record.type === "extension_ui_request" && record.method === "notify" && String(record.message).includes("t1 · selected")));
  const at = replay.length; await resumed.command({ type: "prompt", message: "/ultracode workspace inspect t1" });
  const inspection = await waitFor(() => replay.slice(at).find(record => record.type === "extension_ui_request" && record.method === "notify"));
  // A new tmpfs can have different metadata; device/inode reuse is not continuous identity.
  assert.match(String(inspection.message), /The same root and directory identities are present|The root or directory identity changed/);
  assert.deepEqual(recordedBindings(path.join(second.paths.sessions, "current.jsonl")), [saved], "restore or inspection silently rebound the historical selection");
  assert.equal(replay.some(record => record.type === "agent_start"), false); assert.equal(calls, 3); assert.deepEqual(failures, []);
 } finally { await stopHelper(resumed, box); }
 assert.equal(existsSync(path.join(box.project, "selected")), false); assert.doesNotMatch(errors, /SYNTHETIC_GIT1_KEY/);
});
