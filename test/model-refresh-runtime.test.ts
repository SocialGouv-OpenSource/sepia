/** Pin the actual runtime publication race; credentials and models are synthetic. */
import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
const patcher = await import(new URL("../bin/session-patch.mjs", import.meta.url).href);
patcher.installSessionStorage(realpathSync(fileURLToPath(new URL("../node_modules/@earendil-works/pi-coding-agent", import.meta.url))));
const source = await import("@earendil-works/pi-coding-agent");
const bundled = await import(new URL("../node_modules/@earendil-works/pi-coding-agent/dist/bundle/chunks/chunk-VEJDBY3O.js", import.meta.url).href);
const { withModelDeadline } = await import("../extensions/shared/model-deadline.ts");
function deferred() { let resolve!: () => void; const promise = new Promise<void>(yes => { resolve = yes; }); return { promise, resolve }; }
for (const [label, sdk] of [["source", source], ["bundle", bundled]] as const) {
 for (const restored of [false, true]) it(`${label}: ${restored ? "restored" : "default"} model uses live auth after a superseded startup refresh`, { timeout: 10000 }, async t => {
  const runtime = await source.ModelRuntime.create({ credentials: { read: async () => undefined, list: async () => [], modify: async (_id, fn) => fn(undefined), delete: async () => {} }, modelsPath: null, refreshOnCreate: false });
  const native = fauxProvider({ provider: "broker-fixture", models: [{ id: "main" }] }).provider;
  const internal = runtime as any;
  internal.nativeExtensionProviders.set(native.id, { ...native, auth: { apiKey: { name: "Broker", resolve: async () => ({ auth: { apiKey: "synthetic-marker" } }) } } });
  const original = internal.runAvailabilityRefresh.bind(runtime);
  const originalCheck = internal.models.checkAuth;
  const entered = deferred(), first = deferred(), second = deferred(); let calls = 0;
  internal.runAvailabilityRefresh = async (...args: unknown[]) => { if (++calls === 1) { entered.resolve(); await first.promise; } else await second.promise; return original(...args); };
  const awaited = runtime.refresh({ allowNetwork: false }); await entered.promise;
  const concurrent = runtime.refresh({ allowNetwork: false });
  try {
   await setImmediate(); first.resolve(); await awaited;
   assert.equal(runtime.hasConfiguredAuth(native.id), false, "the competing pass must keep the actual snapshot stale");
   const directory = process.env.PI_CODING_AGENT_DIR!;
   const settings = sdk.SettingsManager.inMemory({ defaultProvider: restored ? "absent" : native.id, defaultModel: "main", enableInstallTelemetry: false });
   const manager = sdk.SessionManager.inMemory(directory);
   if (restored) { manager.appendModelChange(native.id, "main"); manager.appendMessage({ role: "user", content: "synthetic resume", timestamp: 1 }); }
   const loader = new sdk.DefaultResourceLoader({ cwd: directory, agentDir: directory, settingsManager: settings, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
   await loader.reload();
   const create = () => sdk.createAgentSession({ cwd: directory, agentDir: directory, modelRuntime: runtime, settingsManager: settings, sessionManager: manager, resourceLoader: loader, tools: [] });
   const { session } = await create(); t.after(() => session.dispose());
   assert.equal(session.model?.provider, native.id); assert.equal(session.model?.id, "main");
   assert.equal(runtime.hasConfiguredAuth(native.id), false, "selection must not require the unrelated full refresh to finish");
   internal.snapshot.configuredProviders.add(native.id);
   internal.models.checkAuth = async () => undefined;
   const unconfigured = await create(); t.after(() => unconfigured.session.dispose());
   assert.notEqual(unconfigured.session.model?.provider, native.id);
   internal.models.checkAuth = async () => { throw new Error("synthetic auth store failure"); };
   await assert.rejects(create(), /synthetic auth store failure/);
   internal.models.checkAuth = (_id: string, { signal }: { signal: AbortSignal }) => new Promise((_yes, no) => { signal.addEventListener("abort", () => no(signal.reason), { once: true }); });
   await assert.rejects(withModelDeadline(AbortSignal.timeout(25), create), /aborted|timeout/i);
  } finally { internal.models.checkAuth = originalCheck; first.resolve(); second.resolve(); await Promise.allSettled([awaited, concurrent]); }
 });

 for (const restored of [false, true]) it(`${label}: credential-free virtual model remains selectable on ${restored ? "resume" : "new session"}`, async t => {
  const runtime = await source.ModelRuntime.create({ credentials: { read: async () => undefined, list: async () => [], modify: async (_id, fn) => fn(undefined), delete: async () => {} }, modelsPath: null, refreshOnCreate: false });
  const pending: Promise<unknown>[] = [], refresh = runtime.refresh.bind(runtime);
  runtime.refresh = options => { const task = refresh(options); pending.push(task); return task; };
  runtime.registerVirtualModel({ provider: "virtual-fixture", id: "route", name: "Virtual", route: () => { throw new Error("routing is outside selection"); } });
  await Promise.all(pending);
  assert.deepEqual(await runtime.checkAuth("virtual-fixture"), { type: "api_key", source: "virtual" });
  (runtime as any).snapshot.configuredProviders.clear();
  const directory = process.env.PI_CODING_AGENT_DIR!;
  const settings = sdk.SettingsManager.inMemory({ defaultProvider: restored ? "absent" : "virtual-fixture", defaultModel: "route", enableInstallTelemetry: false });
  const manager = sdk.SessionManager.inMemory(directory);
  if (restored) { manager.appendModelChange("virtual-fixture", "route"); manager.appendMessage({ role: "user", content: "synthetic resume", timestamp: 1 }); }
  const loader = new sdk.DefaultResourceLoader({ cwd: directory, agentDir: directory, settingsManager: settings, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
  await loader.reload();
  const { session } = await sdk.createAgentSession({ cwd: directory, agentDir: directory, modelRuntime: runtime, settingsManager: settings, sessionManager: manager, resourceLoader: loader, tools: [] });
  t.after(() => session.dispose()); assert.equal(session.model?.provider, "virtual-fixture"); assert.equal(session.model?.id, "route");
 });
}
