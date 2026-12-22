// Run against the installed resources directory. No real provider or profile.
// A local endpoint consumes only the two synthetic prompts. No request,
// transcript, credential, port or user path is logged, even on failure.
import { phase } from "./phases.mjs";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { desktopProxy, page } from "./proxy.mjs";
import { startEngine } from "./host.mjs";

const resources = realpathSync.native(resolve(process.argv[2]));
const routes = JSON.parse(readFileSync(join(resources, "app", "routes.json")));
const fixture = realpathSync.native(mkdtempSync(join(tmpdir(), "Sepia été ")));
const home = join(fixture, "Utilisateur Léa");
const local = join(home, "AppData", "Local");
for (const path of [local, join(home, "Library", "Application Support"), join(home, ".local/share")]) mkdirSync(path, { recursive: true, mode: 0o700 });
const project = join(fixture, "Projet avec espaces et accents é");
mkdirSync(project);
writeFileSync(join(project, "démo.txt"), "lecture-locale-7241");
const source = { SystemRoot: process.env.SystemRoot, USERPROFILE: home, LOCALAPPDATA: local, APPDATA: join(home, "AppData"), LANG: "en_US.UTF-8" };
const models = ["corail", "encre"];
const seen = new Set();
let readRequested = false;
let refused;
function rejectRequest(res, stage) {
    refused ??= stage;
    res.writeHead(400).end();
}
const provider = createServer(async (req, res) => {
    if (req.url !== "/v1/chat/completions" || req.method !== "POST") return rejectRequest(res, "fixture-request");
    let body = "";
    for await (const chunk of req) body += chunk;
    let request;
    try { request = JSON.parse(body); } catch { return rejectRequest(res, "fixture-request"); }
    const { model, messages, tools } = request ?? {};
    if (!models.includes(model) || !Array.isArray(messages) ||
        !messages.some(m => m?.role === "user" && JSON.stringify(m.content)?.includes("essai-" + model))) {
        return rejectRequest(res, "fixture-prompt");
    }
    const read = model === "corail" && !messages.some(m => m?.role === "tool");
    if (read) {
        if (!Array.isArray(tools) || !tools.some(tool => tool?.function?.name === "read")) return rejectRequest(res, "read-offered");
        readRequested = true;
    } else if (model === "corail" && (!readRequested ||
        !messages.some(m => m?.role === "tool" && JSON.stringify(m.content)?.includes("lecture-locale-7241")))) {
        return rejectRequest(res, "read-witness");
    }
    const answer = read ? { role: "assistant", tool_calls: [{ index: 0, id: "read_demo", type: "function",
        function: { name: "read", arguments: JSON.stringify({ path: "démo.txt" }) } }] }
        : { role: "assistant", content: "Bonjour " + model };
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const [delta, finish_reason] of [[answer, null], [{}, read ? "tool_calls" : "stop"]]) {
        const data = { id: "local", object: "chat.completion.chunk", created: 1, model,
            choices: [{ index: 0, delta, finish_reason }] };
        res.write("data: " + JSON.stringify(data) + "\n\n");
    }
    res.end("data: [DONE]\n\n", () => { if (!read) seen.add(model); });
});
let host, proxy, key;
async function boot() {
    host = startEngine(resources, source, home);
    const ready = await host.ready;
    proxy = desktopProxy(routes, ready, {}, "en");
    const pageBody = await (await proxy.handle(new Request(page))).text();
    assert.ok(pageBody.includes('data-theme="system"'));
    const code = proxy.code();
    key = (await api("key", { code })).key;
    assert.ok(key && key !== ready.key);
    assert.equal((await post("key", { code })).status, 403);
    assert.equal((await post("threads", {})).status, 404);
    assert.equal((await post("folders", {}, "https://example.invalid")).status, 403);
    assert.equal((await api("about")).pi, "1.5.2");
    return ready;
}
function post(route, data, origin = "wails://wails") {
    const headers = { origin, "content-type": "application/json" };
    if (key) headers["x-sepia-key"] = key;
    return proxy.handle(new Request(page + "api/" + route, { headers, method: "POST", body: JSON.stringify(data) }));
}
async function api(route, data = {}) {
    const response = await post(route, data);
    if (!response.ok) {
        const code = (await response.json().catch(() => ({})))?.error;
        throw new Error(route + " HTTP " + response.status + " " + (/^[a-zA-Z.]+$/.test(code) ? code : "refused"));
    }
    return response.json();
}
async function quit() {
    proxy?.close();
    if (host) {
        const code = await host.stop();
        host = undefined;
        assert.equal(code, 0, "engine shutdown");
    }
}
const state = async thread => (await api("command", { thread, command: { type: "get_state" } })).data;
async function check() {
    phase("engine-start");
    await boot();
    // Test the packaged files through the same origin and allowlist as the
    // renderer. An inventory comparison alone cannot detect missing assets.
    phase("ui-assets");
    for (const path of routes.page) {
        const resource = await proxy.handle(new Request(page + path.slice(1)));
        assert.equal(resource.status, 200);
        const policy = resource.headers.get("content-security-policy");
        assert.ok(policy);
        if (path === "/studio-js/worker.js") {
            assert.ok(policy.includes("connect-src 'none'") && policy.includes("worker-src 'none'"));
        }
        const bytes = new Uint8Array(await resource.arrayBuffer());
        assert.ok(bytes.length > 0);
        if (path === "/studio-js/quickjs.wasm") {
            assert.equal(resource.headers.get("content-type"), "application/wasm");
            assert.ok(WebAssembly.validate(bytes));
        }
    }
    console.log("PASS installed UI assets", routes.page.length);
    phase("add-project");
    await host.save("theme", "dark");
    assert.equal((await api("folders")).folders.length, 0);
    assert.ok((await api("folders/check", { path: project })).path);
    console.log("PASS first start, origin, private token and project path");
    phase("provider");
    await new Promise(resolve => provider.listen(0, "127.0.0.1", resolve));
    await api("providers/save", { id: "local", revision: "missing", definition: {
        name: "Local", key: "none", api: "openai-completions",
        baseUrl: "http://127.0.0.1:" + provider.address().port + "/v1",
        models: models.map(id => ({ id, contextWindow: 64000, reasoning: false, images: false }))
    } });
    const savedModels = async () => (await api("providers")).custom.find(entry => entry.id === "local")?.models.map(model => model.id);
    assert.deepEqual(await savedModels(), models);
    if (process.argv[3] === "--startup") {
        await quit();
        assert.equal((await boot()).settings.theme, "dark");
        assert.deepEqual(await savedModels(), models);
        console.log("PASS provider, two model definitions and theme retained on restart");
        return;
    }
    phase("parallel-agents");
    const threads = await Promise.all(models.map(model => api("new", { path: project, override: { model: "local/" + model } })));
    assert.ok(threads[0].id !== threads[1].id && threads[0].folder === threads[1].folder);
    const thread = threads[0].id, peer = threads[1].id;
    phase("session-link");
    const links = await api("session-links", { thread });
    assert.ok(links.peers.some(item => item.id === peer && !item.linked));
    const unconfirmed = { thread, peer, linked: true, revision: links.revision };
    assert.equal((await post("session-links", unconfirmed)).status, 400);
    const after = await api("session-links", { thread: peer });
    assert.ok(after.peers.some(item => item.id === thread && !item.linked));
    console.log("PASS independent agents and refusal of an unconfirmed link");
    phase("agent-prompt");
    await Promise.all(threads.map(async ({ id }, i) => {
        assert.equal((await state(id)).model?.id, models[i]);
        await api("command", { thread: id, command: { type: "prompt", message: "essai-" + models[i] } });
    }));
    phase("agent-response");
    // A cold pair of Pi processes can need the full GUI request budget
    // plus a project-helper call. Never replay a prompt or hide a refusal.
    const deadline = performance.now() + 90_000;
    while (!refused && seen.size < 2 && performance.now() < deadline) await sleep(100);
    if (refused) {
        phase(refused);
        throw new Error("Local provider rejected the request");
    }
    phase(!readRequested ? "corail-request" : !seen.has("corail") ? "read-result" : "encre-request");
    assert.equal(seen.size, 2, "isolated model calls");
    phase("agents-idle");
    while (await host.busy()) {
        if (performance.now() >= deadline) throw new Error("Agents did not settle");
        await sleep(100);
    }
    if (refused) {
        phase(refused);
        throw new Error("Local provider rejected the request");
    }
    phase("agent-state");
    for (const [i, thread] of threads.entries()) {
        const settled = await state(thread.id);
        assert.equal(settled.model?.id, models[i]);
        assert.equal(settled.isStreaming, false);
        assert.equal(settled.isCompacting, false);
        assert.equal(settled.pendingMessageCount, 0);
        assert.ok(settled.messageCount >= (i === 0 ? 4 : 2));
    }
    phase("list-sessions");
    const folder = threads[0].folder;
    const listed = async () => (await api("sessions", { folder })).groups[0].sessions;
    const first = await listed();
    assert.equal(first.length, 2);
    phase("shutdown");
    assert.ok(!(await post("open", { handle: first[0].handle })).ok);
    await quit();
    console.log("PASS two active sessions, two models, project tool read, local responses and duplicate-open refusal");
    phase("engine-restart");
    assert.equal((await boot()).settings.theme, "dark");
    assert.equal((await api("folders")).folders[0]?.id, folder);
    assert.ok(!(await post("open", { handle: first[0].handle })).ok);
    phase("resume");
    const saved = await listed();
    assert.equal(saved.length, 2);
    const session = saved.find(s => s.title.includes("essai-corail"));
    assert.ok(session);
    const continued = await api("open", { handle: session.handle });
    const resumed = await state(continued.id);
    assert.equal(resumed.model?.id, "corail");
    assert.ok(resumed.messageCount >= 2);
    console.log("PASS restart, stale handles refused, previous conversation and model restored");
}
try {
    await check();
    await quit();
    console.log("PASS clean shutdown");
} catch (error) {
    const detail = error instanceof Error && /^(?:[a-z/]+ HTTP \d{3} [a-zA-Z.]+|Engine unavailable|Installed engine has changed)$/.test(error.message)
        ? error.message : "check failed";
    const line = error.stack?.match(/smoke\.mjs:(\d+)/)?.[1];
    console.error("Desktop smoke", detail, "line", line || "?");
    process.exitCode = 1;
} finally {
    if (host) await host.stop();
    provider.close();
    provider.closeAllConnections();
    rmSync(fixture, { recursive: true, force: true, maxRetries: 10 });
}
