/** Real pi registry and extension setters, with an in-memory synthetic credential store. */
import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { it, type TestContext } from "node:test";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import type { AuthCheck, AuthOperationOptions, CredentialStore, ModelType, Provider } from "@earendil-works/pi-ai";
import { PROFILE_ENTRY, profileStateOf } from "../extensions/shared/session-profile.ts";

// Install the exact same pinned in-memory adapter before loading the SDK or the
// extension bridge. Static SDK imports would cache the unadapted AgentSession.
const patcher = await import(new URL("../bin/session-patch.mjs", import.meta.url).href);
patcher.installSessionStorage(realpathSync(fileURLToPath(new URL("../node_modules/@earendil-works/pi-coding-agent", import.meta.url))));
const { createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } = await import("@earendil-works/pi-coding-agent");
const { sessionProfiles } = await import("../extensions/shared/session-profile-extension.ts");
const { withModelDeadline } = await import("../extensions/shared/model-deadline.ts");

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((yes) => { resolve = yes; });
	return { promise, resolve };
}
const healthy = async (): Promise<AuthCheck> => ({ type: "api_key", source: "synthetic fixture" });
function provider(id: string, check: () => Promise<AuthCheck | undefined> = healthy): Provider {
	const fixture = fauxProvider({ provider: id, models: [{ id: "main" }] });
	return { ...fixture.provider, auth: { apiKey: { name: "Fixture", check, resolve: async () => ({ auth: {} }) } } };
}
async function fixture(t: TestContext, failStart = false) {
	const directory = mkdtempSync(join(tmpdir(), "sepia-profile-runtime-"));
	const agentDir = join(directory, "agent"); mkdirSync(agentDir);
	let listBarrier: Promise<void> | undefined;
	const entered = deferred<void>();
	const credentials: CredentialStore = {
		read: async () => undefined,
		list: async () => { if (listBarrier) { entered.resolve(); await listBarrier; } return []; },
		modify: async (_id, fn) => fn(undefined),
		delete: async () => {},
	};
	const runtime = await ModelRuntime.create({ credentials, modelsPath: null, refreshOnCreate: false });
	// Native registration queues a refresh. Track it without replacing the registry
	// or its auth functions, so no unrelated background pass reaches the test phase.
	const originalRefresh = runtime.refresh.bind(runtime);
	const refreshes = new Set<Promise<unknown>>();
	runtime.refresh = (options) => {
		const running = originalRefresh(options);
		refreshes.add(running);
		void running.then(() => refreshes.delete(running), () => refreshes.delete(running));
		return running;
	};
	async function drainRefreshes() { while (refreshes.size) await Promise.all([...refreshes]); }
	runtime.registerNativeProvider(provider("profile-a"));
	await runtime.refresh({ providers: ["profile-a"], allowNetwork: false });
	await drainRefreshes();
	const manager = SessionManager.inMemory(directory);
	const settings = SettingsManager.inMemory({ enableInstallTelemetry: false });
	let extensionAPI!: import("@earendil-works/pi-coding-agent").ExtensionAPI;
	const loader = new DefaultResourceLoader({ cwd: directory, agentDir, settingsManager: settings, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true, extensionFactories: [sessionProfiles, (pi) => { extensionAPI = pi; }] });
	await loader.reload();
	const { session } = await createAgentSession({ cwd: directory, agentDir, modelRuntime: runtime, model: runtime.getModel("profile-a", "main")!, settingsManager: settings, sessionManager: manager, resourceLoader: loader, tools: [] });
	t.after(async () => { await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }); session.dispose(); });
	const branch = manager.getBranch.bind(manager);
 if(failStart)manager.getBranch=()=>{throw new Error("synthetic startup read failure");};
 await session.bindExtensions({});manager.getBranch=branch;
	function state() {
		const entry = manager.getBranch().filter((entry) => entry.type === "custom" && entry.customType === PROFILE_ENTRY).at(-1);
		assert.ok(entry && entry.type === "custom", "profile extension must publish its real state");
		const result = profileStateOf(entry.data); assert.ok(result); return result;
	}
	async function choose(model: string) { await session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model } })}`); }
	return { runtime, session, manager, state, choose, drainRefreshes, extensionAPI, holdLists: (barrier: Promise<void>) => { listBarrier = barrier; return entered.promise; } };
}

it("profile runtime publishes targeted authentication before pi's real extension setter", { timeout: 15_000 }, async (t) => {
	const f = await fixture(t); const release = deferred<void>();
	t.after(() => release.resolve());
	const entered = f.holdLists(release.promise);
	f.runtime.registerNativeProvider(provider("profile-b"));
	await entered;
	assert.equal(f.runtime.hasConfiguredAuth("profile-b"), false, "barrier must hold the real auth snapshot stale");
	assert.equal((await f.runtime.getAvailableOfType("chat", "profile-b")).length, 1, "live authentication must already succeed");
	try {
		assert.equal(await f.extensionAPI.setModel(f.runtime.getModel("profile-b", "main")!), false, "ordinary extension calls retain pi's snapshot precondition");
		await f.choose("profile-b/main");
		assert.equal(f.session.model?.provider, "profile-b");
		assert.equal(f.state().problem, null); assert.equal(f.state().ready, true);
		assert.equal(f.runtime.hasConfiguredAuth("profile-b"), false, "the held cache must not become the authorization");
	} finally { release.resolve(); }
});

for (const mode of ["rejected", "stalled"] as const) it(`profile runtime ignores ${mode} authentication of an unrelated provider`, { timeout: 15_000 }, async (t) => {
	const f = await fixture(t); const release = deferred<void>();
	t.after(() => release.resolve());
	let broken = false; let foreignChecks = 0;
	f.runtime.registerNativeProvider(provider("profile-b"));
	f.runtime.registerNativeProvider(provider("profile-foreign", async () => {
		if (broken) { foreignChecks++; if (mode === "rejected") throw new Error("synthetic foreign auth failure"); await release.promise; }
		return healthy();
	}));
	await f.runtime.refresh({ allowNetwork: false });
	await f.drainRefreshes();
	assert.equal(f.runtime.hasConfiguredAuth("profile-b"), true);
	broken = true;
	try {
		await f.choose("profile-b/main");
		assert.equal(f.session.model?.provider, "profile-b");
		assert.equal(f.state().problem, null);
		assert.equal(foreignChecks, 0, "an explicit target must not authenticate unrelated providers");
	} finally { release.resolve(); }
});

it("profile runtime bounds the setter's second auth check without a late model change", { timeout: 20_000 }, async (t) => {
	const f = await fixture(t); const release = deferred<void>();
	let block = false;
	let setterChecks = 0;
	f.runtime.registerNativeProvider(provider("profile-b", async () => {
		if (block) { setterChecks++; await release.promise; }
		return healthy();
	}));
	await f.runtime.refresh({ allowNetwork: false }); await f.drainRefreshes();
	assert.equal(f.runtime.hasConfiguredAuth("profile-b"), true);
	const available = f.runtime.getAvailableOfType.bind(f.runtime);
	f.runtime.getAvailableOfType = async <T extends ModelType>(type: T, id?: string, options?: AuthOperationOptions) => {
		const result = await available(type, id, options);
		block = true; // First real listing succeeds; only the later setter auth waits.
		return result;
	};
	let timer: ReturnType<typeof setTimeout> | undefined;
	const operation = f.choose("profile-b/main");
	let bounded: boolean;
	try {
		bounded = await Promise.race([operation.then(() => true), new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), 12_500); })]);
	} finally { clearTimeout(timer); release.resolve(); await operation; }
	assert.ok(setterChecks > 0, "the real setter must reach the held check");
	assert.deepEqual({ bounded, model: f.session.model?.provider, problem: f.state().problem }, { bounded: true, model: "profile-a", problem: "applyFailed" });
});


it("profile runtime carries the application deadline through the real setter", { timeout: 5000 }, async (t) => {
	const f = await fixture(t); const release = deferred<void>(); const began = deferred<void>();
	const deadline = new AbortController();
	let block = false;
	f.runtime.registerNativeProvider(provider("profile-b", async () => {
		if (block) { began.resolve(); await release.promise; }
		return healthy();
	}));
	await f.runtime.refresh({ allowNetwork: false }); await f.drainRefreshes();
	const available = f.runtime.getAvailableOfType.bind(f.runtime);
	let supplied = false;
	f.runtime.getAvailableOfType = async <T extends ModelType>(type: T, id?: string, options?: AuthOperationOptions) => {
		supplied = options?.signal === deadline.signal;
		const result = await available(type, id, options); block = true; return result;
	};
	const timeout = AbortSignal.timeout; let replaced = false;
	AbortSignal.timeout = (milliseconds) => {
		if (!replaced && milliseconds === 10_000) { replaced = true; return deadline.signal; }
		return timeout(milliseconds);
	};
	let timer: ReturnType<typeof setTimeout> | undefined;
	const operation = f.choose("profile-b/main");
	let bounded: boolean;
	try {
		await Promise.race([began.promise, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("setter never reached synthetic barrier")), 1000); })]);
		clearTimeout(timer); AbortSignal.timeout = timeout;
		deadline.abort();
		bounded = await Promise.race([operation.then(() => true), new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), 1000); })]);
	} finally { AbortSignal.timeout = timeout; clearTimeout(timer); deadline.abort(); release.resolve(); await operation; }
	assert.equal(supplied, true, "the same application deadline must reach real discovery");
	assert.deepEqual({ bounded, model: f.session.model?.provider, problem: f.state().problem }, { bounded: true, model: "profile-a", problem: "applyFailed" });
});

it("profile runtime rechecks cancellation after auth succeeds and before mutating the model", { timeout: 5000 }, async (t) => {
	const f = await fixture(t);
	f.runtime.registerNativeProvider(provider("profile-b"));
	await f.runtime.refresh({ allowNetwork: false }); await f.drainRefreshes();
	const deadline = new AbortController();
	const check = f.runtime.checkAuth.bind(f.runtime);
	let passed = false;
	f.runtime.checkAuth = async (id, options) => {
		const result = await check(id, options);
		if (id === "profile-b") { passed = result !== undefined; deadline.abort(); }
		return result;
	};
	// Separate module instance, as native ESM and an extension TS loader may use.
	const otherLoader = await import(new URL("../extensions/shared/model-deadline.ts?loader-fixture", import.meta.url).href);
	await assert.rejects(otherLoader.withModelDeadline(deadline.signal, () => f.extensionAPI.setModel(f.runtime.getModel("profile-b", "main")!)));
	assert.equal(passed, true, "authentication actually succeeded before cancellation");
	assert.equal(f.session.model?.provider, "profile-a");
});


it("profile runtime never treats its scoped cache bypass as authentication", { timeout: 5000 }, async (t) => {
	const f = await fixture(t);
	let checks = 0;
	f.runtime.registerNativeProvider(provider("profile-b", async () => { checks++; return undefined; }));
	await f.runtime.refresh({ allowNetwork: false }); await f.drainRefreshes();
	assert.equal(f.runtime.hasConfiguredAuth("profile-b"), false);
	checks = 0;
	await assert.rejects(withModelDeadline(new AbortController().signal, () => f.extensionAPI.setModel(f.runtime.getModel("profile-b", "main")!)), /No API key/);
	assert.ok(checks > 0, "the real auth check must reject the scoped call");
	assert.equal(f.session.model?.provider, "profile-a");
});

it("profile runtime bounds a native model choice without a profile context", { timeout: 20_000 }, async (t) => {
	const f = await fixture(t); const release = deferred<void>();
	let block = false; let checks = 0;
	f.runtime.registerNativeProvider(provider("profile-native", async () => {
		if (block) { checks++; await release.promise; }
		return healthy();
	}));
	await f.runtime.refresh({ allowNetwork: false }); await f.drainRefreshes();
	assert.equal(f.runtime.hasConfiguredAuth("profile-native"), true);
	block = true;
	const operation = f.session.setModel(f.runtime.getModel("profile-native", "main")!).then(() => "applied", () => "refused");
	let timer: ReturnType<typeof setTimeout> | undefined;
	let result: string;
	try {
		result = await Promise.race([operation, new Promise<string>((resolve) => { timer = setTimeout(() => resolve("unbounded"), 12_500); })]);
	} finally { clearTimeout(timer); release.resolve(); await operation; }
	assert.ok(checks > 0, "native model selection must reach the held live auth check");
	assert.deepEqual({ result, model: f.session.model?.provider }, { result: "refused", model: "profile-a" });
});

it("profile runtime refuses input after initial or repeated startup fails",async t=>{
 for(const initial of [true,false]){
  const f=await fixture(t,initial);
  if(!initial){const branch=f.manager.getBranch.bind(f.manager);let failed=false;f.manager.getBranch=()=>{failed=true;throw new Error('synthetic startup read failure');};
   try{await f.session.extensionRunner.emit({type:'session_start',reason:'reload'});}finally{f.manager.getBranch=branch;}
   assert.equal(failed,true);
  }
  assert.deepEqual(await f.session.extensionRunner.emitInput('must not send',undefined,'interactive'),{action:'handled'});
 }
});
