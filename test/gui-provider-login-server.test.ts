import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it } from "node:test";
import { createModels, createProvider } from "@earendil-works/pi-ai";
import { startGui } from "../gui/server.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import { homeBeside } from "./fixtures/gui-home.ts";
import { check, LOGIN_STATE, PROVIDER_CATALOG } from "./fixtures/gui-l9a-api.ts";

it("keeps the login routes behind the page key and exact bodies, publishes only safe state, and persists only in Sepia", async (t) => {
	const place = mkdtempSync(join(tmpdir(), "sepia-login-server-"));
	const home = homeBeside(place);
	const canary = "synthetic-private-login-access";
	const logged = t.mock.method(console, "error", () => {});
	const gui = await startGui({ cwd: place, env: { ...home, PATH: process.env.PATH, TMPDIR: place }, packageRoot: REPO_ROOT, loginEngine: () => {
		const models = createModels(); const unused = () => { throw new Error("No chat in this test"); };
		models.setProvider(createProvider({ id: "synthetic", models: [], api: { stream: unused, streamSimple: unused }, auth: { oauth: {
			name: "Synthetic", login: async (interaction) => {
				interaction.notify({ type: "progress", message: canary });
				await interaction.prompt({ type: "manual_code", message: canary });
				return { type: "oauth", access: canary, refresh: "synthetic-refresh", expires: 2000000000000 };
			}, refresh: async (credential) => credential, toAuth: async () => ({}),
		} } })); return models;
	} });
	const responses: string[] = [];
	const post = async (route: string, body: unknown = {}, key = gui.key) => {
		const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": key, "Content-Type": "application/json" }, body: JSON.stringify(body) });
		const text = await response.text(); responses.push(text); return { status: response.status, body: JSON.parse(text) };
	};
	try {
		for (const route of ["providers/catalog", "providers/login/start", "providers/login/state", "providers/login/answer", "providers/login/cancel"]) assert.equal((await post(route, {}, "wrong")).status, 403);
		assert.equal((await post("providers/catalog", { extra: true })).status, 400);
		assert.deepEqual(check(PROVIDER_CATALOG, (await post("providers/catalog")).body), []);
		const listing = (await post("providers")).body;
		assert.equal((await post("providers/login/start", { provider: "synthetic", revision: listing.revision, key: canary })).status, 400);
		const flow = (await post("providers/login/start", { provider: "synthetic", revision: listing.revision })).body;
		assert.deepEqual(check(LOGIN_STATE, flow), []);
		assert.equal((await post("providers/login/answer", { id: flow.id, prompt: 999, value: "code" })).status, 409);
		await post("providers/login/answer", { id: flow.id, prompt: 1, value: "code" });
		let done = flow;
		for (let i = 0; i < 100 && done.status === "pending"; i++) { await new Promise((resolve) => setTimeout(resolve, 5)); done = (await post("providers/login/state", { id: flow.id })).body; }
		assert.equal(done.status, "complete"); assert.deepEqual(check(LOGIN_STATE, done), []);
		assert.doesNotMatch(responses.join("\n"), /synthetic-private/); assert.doesNotMatch(JSON.stringify(logged.mock.calls), /synthetic-private/);
		// homeBeside gives the synthetic agent root explicitly, never a user's config.
		const auth = JSON.parse(readFileSync(join(home.PI_CODING_AGENT_DIR, "auth.json"), "utf8"));
		assert.equal(auth.synthetic.access, canary);
	} finally { await gui.close(); }
});
