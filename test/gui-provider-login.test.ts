import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";
import { createModels, createProvider, type ProviderAuthInteraction, type OAuthCredential } from "@earendil-works/pi-ai";
import { readModels, saveOAuthCredential, saveProvider, removeProvider, type ProviderDefinition } from "../extensions/shared/provider-store.ts";
import { ProviderLogins, loginDevice } from "../gui/provider-login.ts";
import { takePiLock } from "../extensions/shared/pi-lock.ts";

const CANARY = "synthetic-private-access-canary";
const credential: OAuthCredential = { type: "oauth", access: CANARY, refresh: "synthetic-private-refresh", expires: 2000000000000 };
function engine(login: (interaction: ProviderAuthInteraction) => Promise<OAuthCredential>) {
	const models = createModels();
	const unused = () => { throw new Error("Synthetic provider never streams"); };
	models.setProvider(createProvider({ id: "synthetic", name: "Synthetic", models: [], api: { stream: unused, streamSimple: unused }, auth: { oauth: { name: "Synthetic", login, refresh: async (value) => value, toAuth: async () => ({}) } } }));
	return models;
}
const agent = () => mkdtempSync(join(tmpdir(), "sepia-login-"));
const revision = (dir: string) => { const read = readModels(dir); assert.ok(!("refused" in read)); return read.revision; };
async function settled(logins: ProviderLogins, id: unknown) {
	for (let i = 0; i < 200; i++) { const view = logins.state({ id }); if (view.status !== "pending") return view; await new Promise((r) => setTimeout(r, 5)); }
	assert.fail("login did not settle");
}

describe("the provider login bridge", () => {
	it("removes a builtin account without inventing a model definition and keeps model costs only at the same endpoint", async () => {
		const dir = agent();
		await saveProvider(dir, { id: "anthropic", credential: "synthetic-key", expected: revision(dir) });
		assert.deepEqual(await removeProvider(dir, { id: "anthropic", credential: true, expected: revision(dir) }), { ok: true, revision: "missing" });
		assert.deepEqual(JSON.parse(readFileSync(join(dir, "auth.json"), "utf8")), {});
		const cost = { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1.2 };
		const definition: ProviderDefinition = { name: "Custom", baseUrl: "https://example.test/v1", api: "openai-completions", key: "none", models: [{ id: "m", contextWindow: 1000, reasoning: false, images: false }] };
		writeFileSync(join(dir, "models.json"), JSON.stringify({ providers: { custom: { ...definition, apiKey: "none", models: [{ id: "m", cost }] } } }));
		assert.ok((await saveProvider(dir, { id: "custom", definition, expected: revision(dir) })).ok);
		assert.deepEqual(JSON.parse(readFileSync(join(dir, "models.json"), "utf8")).providers.custom.models[0].cost, cost);
		assert.ok((await saveProvider(dir, { id: "custom", definition: { ...definition, baseUrl: "https://new.test/v1" }, expected: revision(dir) })).ok);
		assert.equal(JSON.parse(readFileSync(join(dir, "models.json"), "utf8")).providers.custom.models[0].cost, undefined);
	});
	it("keeps secrets out of public state and persists through the provider writer only after the current prompt is answered", async () => {
		const dir = agent(); let refreshed = 0;
		const logins = new ProviderLogins({ agent: dir, refresh: async () => { refreshed++; return { refreshed: 1, unrefreshed: [] }; }, engine: () => engine(async (interaction) => {
			interaction.notify({ type: "device_code", userCode: "ABCD-EFGH", verificationUri: "https://example.test/activate" });
			interaction.notify({ type: "progress", message: CANARY });
			assert.equal(await interaction.prompt({ type: "secret", message: CANARY }), "response");
			return credential;
		}) });
		try {
			const view = logins.start({ provider: "synthetic", revision: revision(dir) });
			assert.equal(existsSync(join(dir, "auth.json")), false);
			assert.doesNotMatch(JSON.stringify(view), /synthetic-private/);
			assert.equal((view.event as { code: string }).code, "ABCD-EFGH");
			assert.throws(() => logins.answer({ id: view.id, prompt: 99, value: "response" }));
			assert.throws(() => logins.answer({ id: view.id, prompt: 1, value: "a".repeat(8193) }));
			logins.answer({ id: view.id, prompt: 1, value: "response" });
			const done = await settled(logins, view.id);
			assert.equal(done.status, "complete"); assert.equal(refreshed, 1);
			assert.doesNotMatch(JSON.stringify(done), /synthetic-private|response/);
			assert.deepEqual(JSON.parse(readFileSync(join(dir, "auth.json"), "utf8")).synthetic, credential);
		} finally { logins.close(); }
	});
	it("cancels a waiting prompt and a late credential, expires flows, and ignores a callback-won prompt", async () => {
		for (const mode of ["prompt", "late", "expiry"] as const) {
			const dir = agent(); let release!: () => void;
			const logins = new ProviderLogins({ agent: dir, duration: mode === "expiry" ? 20 : 10000, engine: () => engine(async (interaction) => {
				if (mode === "prompt") await interaction.prompt({ type: "manual_code", message: "Code" });
				else await new Promise<void>((r) => { release = r; });
				return credential;
			}) });
			try {
				const view = logins.start({ provider: "synthetic", revision: revision(dir) });
				if (mode === "expiry") { await new Promise((r) => setTimeout(r, 40)); assert.throws(() => logins.state({ id: view.id })); }
				else assert.equal(logins.cancel({ id: view.id }).status, "cancelled");
				release?.(); await new Promise((r) => setTimeout(r, 20));
				assert.equal(existsSync(join(dir, "auth.json")), false);
			} finally { logins.close(); }
		}
		const dir = agent(); const abort = new AbortController();
		const logins = new ProviderLogins({ agent: dir, engine: () => engine(async (interaction) => {
			const question = interaction.prompt({ type: "manual_code", message: "Code", signal: abort.signal }); abort.abort();
			await assert.rejects(question); return credential;
		}) });
		try { const view = logins.start({ provider: "synthetic", revision: revision(dir) }); assert.equal((await settled(logins, view.id)).status, "complete"); }
		finally { logins.close(); }
	});
	it("refuses an overridden builtin or stale revision, including changes while signing in, and never forwards exception text", async () => {
		const dir = agent(); let release!: () => void;
		const logins = new ProviderLogins({ agent: dir, engine: () => engine(async () => { await new Promise<void>((r) => { release = r; }); return credential; }) });
		try {
			assert.throws(() => logins.start({ provider: "synthetic", revision: "wrong" }));
			const before = revision(dir); const view = logins.start({ provider: "synthetic", revision: before });
			assert.throws(() => logins.start({ provider: "synthetic", revision: before }));
			writeFileSync(join(dir, "models.json"), JSON.stringify({ providers: { synthetic: { baseUrl: "https://other.test" } } }));
			release(); const result = await settled(logins, view.id);
			assert.equal(result.status, "failed"); assert.equal(existsSync(join(dir, "auth.json")), false);
			assert.throws(() => logins.start({ provider: "synthetic", revision: revision(dir) }));
			assert.throws(() => logins.start({ provider: "synthetic", revision: before }));
		} finally { logins.close(); }
		const clean = agent(); const broken = new ProviderLogins({ agent: clean, engine: () => engine(async () => { throw new Error(CANARY); }) });
		try { const view = broken.start({ provider: "synthetic", revision: revision(clean) }); assert.doesNotMatch(JSON.stringify(await settled(broken, view.id)), /synthetic-private/); }
		finally { broken.close(); }
	});
	it("bounds flows and input, rejects stale choices and unsafe links, and keeps one installation identity", async () => {
		const dir = agent(); const logins = new ProviderLogins({ agent: dir, engine: () => engine(async (interaction) => {
			await interaction.prompt({ type: "select", message: CANARY, options: [{ id: "first", label: CANARY }] }); return credential;
		}) });
		try {
			const view = logins.start({ provider: "synthetic", revision: revision(dir) });
			assert.doesNotMatch(JSON.stringify(view), /synthetic-private/);
			assert.throws(() => logins.answer({ id: view.id, prompt: 1, value: "second" }));
			assert.throws(() => logins.answer({ id: view.id, prompt: 1, value: "a".repeat(8193) }));
			logins.answer({ id: view.id, prompt: 1, value: "first" }); await settled(logins, view.id);
			assert.throws(() => logins.answer({ id: view.id, prompt: 1, value: "first" }));
			for (let i = 1; i < 4; i++) { const more = logins.start({ provider: "synthetic", revision: revision(dir) }); logins.cancel({ id: more.id }); }
			assert.throws(() => logins.start({ provider: "synthetic", revision: revision(dir) }));
			assert.equal(loginDevice(dir), loginDevice(dir));
		} finally { logins.close(); }
		const broken = new ProviderLogins({ agent: dir, engine: () => engine(async (interaction) => { interaction.notify({ type: "auth_url", url: "javascript:alert(1)" }); return credential; }) });
		try { const view = broken.start({ provider: "synthetic", revision: revision(dir) }); assert.equal((await settled(broken, view.id)).status, "failed"); }
		finally { broken.close(); }
	});
	it("refuses aborted OAuth writes and malformed returned credentials", async () => {
		const dir = agent(); const abort = new AbortController(); abort.abort();
		await assert.rejects(saveOAuthCredential(dir, "synthetic", credential, revision(dir), abort.signal));
		await assert.rejects(saveOAuthCredential(dir, "synthetic", { ...credential, type: "api_key" }, revision(dir), new AbortController().signal));
		assert.equal(existsSync(join(dir, "auth.json")), false);
	});
	it("does not persist when cancellation arrives while waiting for the auth writer lock", async () => {
		const dir = agent(); const abort = new AbortController();
		const held = await takePiLock(join(dir, "auth.json"));
		const write = saveOAuthCredential(dir, "synthetic", credential, revision(dir), abort.signal);
		try {
			await new Promise((resolve) => setTimeout(resolve, 30));
			abort.abort();
		} finally { held.release(); }
		await assert.rejects(write);
		assert.deepEqual(JSON.parse(readFileSync(join(dir, "auth.json"), "utf8")), {});
	});
	it("does not claim a saved account was cancelled and reports a failed refresh without exception text", async () => {
		const dir = agent(); let release!: () => void;
		const logins = new ProviderLogins({ agent: dir, engine: () => engine(async () => credential), refresh: async () => { await new Promise<void>((resolve) => { release = resolve; }); throw new Error(CANARY); } });
		try {
			const flow = logins.start({ provider: "synthetic", revision: revision(dir) });
			for (let i = 0; i < 100 && release === undefined; i++) await new Promise((resolve) => setTimeout(resolve, 5));
			assert.equal(logins.cancel({ id: flow.id }).status, "pending");
			release(); const done = await settled(logins, flow.id);
			assert.equal(done.status, "complete"); assert.deepEqual(done.warning, { code: "login.refreshFailed", params: {} });
			assert.doesNotMatch(JSON.stringify(done), /synthetic-private/);
			assert.equal(JSON.parse(readFileSync(join(dir, "auth.json"), "utf8")).synthetic.access, CANARY);
		} finally { logins.close(); }
	});
});
