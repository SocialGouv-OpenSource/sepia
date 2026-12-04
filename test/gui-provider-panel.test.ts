import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answers, folders, sessions, check, PROVIDER_CATALOG, LOGIN_STATE } from "./fixtures/gui-l9a-api.ts";
import { page, Feed, type ElementDouble } from "./fixtures/gui-page.ts";

const all = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(all)];
const delay = () => new Promise((resolve) => setTimeout(resolve, 25));
async function until(test: () => boolean) { for (let i = 0; i < 200; i++) { if (test()) return; await delay(); } assert.fail("page did not settle"); }
async function setup(answer: (url: string, body: Record<string, unknown>) => unknown = () => undefined) {
	const feed = new Feed();
	const p = await page("#code", (url, body) => {
		const own = answer(url, body as Record<string, unknown>); if (own !== undefined) return own as { status: number; body: unknown };
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") return { status: 200, body: feed };
		if (url === "/api/folders") return { status: 200, body: folders };
		if (url === "/api/sessions") return { status: 200, body: sessions };
		if (url === "/api/providers") return { status: 200, body: answers.providers };
		if (url === "/api/providers/catalog") return { status: 200, body: answers.providerCatalog };
		if (url === "/api/providers/credential") return { status: 200, body: answers.credential };
		if (url === "/api/providers/save") return { status: 200, body: answers.providerSaved };
		if (url === "/api/providers/discover") return { status: 200, body: answers.discovered };
		return { status: 200, body: {} };
	}, undefined, { permission: "default" }, undefined, { languages: ["fr-FR"] });
	feed.push({ type: "snapshot", threads: [], folders }); await delay();
	p.element("gear").onclick!(); p.element("tab-providers").onclick!();
	const root = p.element("provider-manager");
	const button = (text: string) => all(root).find((element) => element.localName === "button" && element.textContent === text);
	const input = (label: string) => all(root).find((element) => ["input", "select"].includes(element.localName) && element.getAttribute("aria-label") === label)!;
	const click = async (label: string) => { assert.ok(button(label), label); button(label)!.onclick!(); await delay(); };
	const value = (label: string, value: string) => { const element = input(label); assert.ok(element, label); element.value = value; if (element.localName === "select") element.onchange!(); else element.oninput?.(); };
	await until(() => button("Ajouter un fournisseur") !== undefined);
	return { p, root, button, input, click, value };
}
const posts = (p: Awaited<ReturnType<typeof page>>, route: string) => p.seen.flatMap((step) => step.fetch?.url === route ? [step.fetch.body as Record<string, unknown>] : []);

describe("the provider settings panel", () => {
	it("offers the saved provider's selected model as an explicit profile and shows its classifier before saving", async () => {
		const { p, click, value } = await setup();
		await click("Ajouter un fournisseur"); value("Clé API ou jeton longue durée", "SYNTHETIC"); await click("Enregistrer");
		const slot = p.element("provider-profiles");
		const offer = all(slot).find(node => node.localName === "button" && node.textContent.includes("anthropic") && node.textContent.includes("claude-sonnet"));
		assert.ok(offer, "the selected model remains available as a profile proposal");
		assert.equal(posts(p, "/api/profiles/save").length, 0);
		offer.onclick!(); await delay();
		const inputs = all(slot).filter(node => node.localName === "input");
		assert.deepEqual(inputs.slice(0, 3).map(node => node.value), ["anthropic", "anthropic", "claude-sonnet"]);
		assert.match(slot.textContent, /anthropic\/claude-sonnet-5-5/);
		inputs[3].value = "other/judge"; inputs[3].oninput!(); assert.match(slot.textContent, /other\/judge/);
		assert.equal(posts(p, "/api/profiles/save").length, 0, "showing the proposal never writes a profile");
		all(slot).find(node => node.localName === "button" && node.textContent === "Enregistrer le profil")!.onclick!(); await delay();
		assert.deepEqual(posts(p, "/api/profiles/save"), [{ fields: { name: "anthropic", provider: "anthropic", model: "claude-sonnet", thinking: null, classifier: "other/judge" } }]);
	});
	it("keeps an edited profile when a provider finishes saving and retains its separate proposal", async () => {
		const { p, click, value } = await setup(); const slot = p.element("provider-profiles");
		all(slot).find(node => node.localName === "button" && node.textContent === "Créer un profil")!.onclick!(); await delay();
		const name = all(slot).find(node => node.localName === "input")!; name.value = "My unsaved profile";
		await click("Ajouter un fournisseur"); value("Clé API ou jeton longue durée", "SYNTHETIC"); await click("Enregistrer");
		assert.ok(all(slot).includes(name), "the existing editor keeps its own inputs"); assert.equal(name.value, "My unsaved profile");
		all(slot).find(node => node.localName === "button" && node.textContent === "Annuler")!.onclick!(); await delay();
		assert.ok(all(slot).some(node => node.localName === "button" && node.textContent.includes("anthropic") && node.textContent.includes("claude-sonnet")));
		assert.equal(posts(p, "/api/profiles/save").length, 0);
	});
	it("resumes login observation after a failed cancellation request", async (t) => {
		for (const failure of ["http", "transport"]) {
			let polls = 0;
			const { p, root, click, button } = await setup(url => {
				if (url === "/api/providers/login/start") return { status: 200, body: answers.login };
				if (url === "/api/providers/login/cancel") return failure === "http" ? { status: 503, body: { error: "server.stopping", params: {} } } : Promise.reject(new Error("synthetic transport loss"));
				if (url === "/api/providers/login/state") { polls++; return { status: 200, body: { ...answers.login, status: "complete", prompt: null, event: null } }; }
			});
			t.after(() => p.element("settings-close").onclick!());
			await click("Ajouter un fournisseur"); await click("Se connecter à ce fournisseur"); await click("Annuler la connexion");
			await until(() => polls > 0 && button("Ajouter un fournisseur") !== undefined);
			assert.doesNotMatch(root.textContent, /Annuler la connexion/);
			p.element("settings-close").onclick!();
		}
	});
	it("invalidates a captured save when capabilities or the model list change", async (t) => {
		const { p, click, value, input, button } = await setup((url, body) => url === "/api/providers/save" && body.keyInClear !== true ? { status: 428, body: { error: "destination.keyInClear", params: {} } } : undefined);
		t.after(() => p.element("settings-close").onclick!());
		await click("Ajouter un fournisseur"); value("Type de fournisseur", "custom"); value("Identifiant du fournisseur", "local"); value("Adresse de base", "http://example.test/v1");
		await click("Ajouter un modèle"); value("Modèle", "first");
		await click("Enregistrer"); assert.ok(button("Confirmer"));
		input("Images").checked = true; input("Images").onchange!(); assert.ok(!button("Confirmer"));
		await click("Enregistrer"); assert.ok(button("Confirmer"));
		await click("Ajouter un modèle"); assert.ok(!button("Confirmer"));
		await click("Enregistrer"); assert.ok(button("Confirmer"));
		await click("Retirer le modèle"); assert.ok(!button("Confirmer"));
		await click("Enregistrer"); await click("Confirmer");
		const calls = posts(p, "/api/providers/save");
		assert.equal(calls.length, 5);
		const models = calls.map((row) => (row.definition as { models: { images: boolean }[] }).models);
		assert.equal(models[0][0].images, false); assert.equal(models[1][0].images, true);
		assert.equal(models[2].length, 2); assert.equal(models[3].length, 1); assert.deepEqual(models[3], models[4]);
		assert.equal(calls[4].keyInClear, true);
	});
	it("keeps polling authoritative when an answer arrives before or after a newer prompt or completion", async (t) => {
		for (const state of ["prompt", "complete"] as const) for (const late of [false, true]) {
			let release!: (value: unknown) => void; let polls = 0;
			const next = state === "complete" ? { ...answers.login, status: "complete", prompt: null, event: null } : { ...answers.login, prompt: { ...answers.login.prompt, id: 2 } };
			const { p, root, click, button, input } = await setup((url) => {
				if (url === "/api/providers/login/start") return { status: 200, body: answers.login };
				if (url === "/api/providers/login/state") { polls++; return { status: 200, body: next }; }
				if (url === "/api/providers/login/answer") return new Promise((resolve) => { release = resolve; });
			});
			t.after(() => { p.element("settings-close").onclick!(); release?.({ status: 200, body: next }); });
			await click("Ajouter un fournisseur"); await click("Se connecter à ce fournisseur");
			input("Réponse de connexion").value = "SYNTHETIC"; button("Continuer")!.onclick!(); await until(() => release !== undefined);
			if (late) { await until(() => polls > 0); await delay(); }
			release({ status: 200, body: { ...answers.login, prompt: null } });
			await until(() => polls > 0); await delay();
			if (state === "complete") {
				assert.ok(button("Ajouter un fournisseur")); assert.doesNotMatch(root.textContent, /Annuler la connexion/);
			} else {
				assert.ok(button("Continuer"), "a newer prompt survives an older acknowledgment");
				input("Réponse de connexion").value = "SECOND"; button("Continuer")!.onclick!(); await delay();
				assert.equal(posts(p, "/api/providers/login/answer")[1].prompt, 2);
				release({ status: 200, body: next }); await delay();
			}
			p.element("settings-close").onclick!();
		}
	});
	it("keeps polling when cancellation meets an account already saved and still refreshing", async (t) => {
		const { p, root, click, button } = await setup((url) => {
			if (url === "/api/providers/login/start" || url === "/api/providers/login/cancel") return { status: 200, body: answers.login };
			if (url === "/api/providers/login/state") return { status: 200, body: { ...answers.login, status: "complete", prompt: null, event: null, warning: { code: "login.refreshFailed", params: {} } } };
		});
		t.after(() => p.element("settings-close").onclick!());
		await click("Ajouter un fournisseur"); await click("Se connecter à ce fournisseur"); await click("Annuler la connexion");
		await until(() => button("Ajouter un fournisseur") !== undefined);
		assert.match(root.textContent, /Redémarrez/); assert.doesNotMatch(root.textContent, /Annuler la connexion/);
		p.element("settings-close").onclick!();
	});
	it("invalidates a pending HTTP confirmation on key edits for save and discovery", async (t) => {
		for (const action of ["Enregistrer", "Rechercher les modèles"]) {
			const route = action === "Enregistrer" ? "/api/providers/save" : "/api/providers/discover";
			let handles = 0;
			const { p, root, click, value, button } = await setup((url, body) => {
				if (url === "/api/providers/credential") return { status: 200, body: { handle: `synthetic-handle-${++handles}` } };
				if (url === route && body.keyInClear !== true) return { status: 428, body: { error: "destination.keyInClear", params: {} } };
			});
			t.after(() => p.element("settings-close").onclick!());
			await click("Ajouter un fournisseur"); value("Type de fournisseur", "custom"); value("Identifiant du fournisseur", "local"); value("Adresse de base", "http://example.test/v1");
			value("Clé API ou jeton longue durée", "SYNTHETIC-OLD"); await click(action); assert.ok(button("Confirmer"));
			value("Clé API ou jeton longue durée", "SYNTHETIC-NEW");
			assert.ok(button("Confirmer") === undefined, "editing the key invalidates the captured request");
			assert.equal(posts(p, route).length, 1);
			await click(action); await click("Confirmer");
			assert.deepEqual(posts(p, "/api/providers/credential"), [{ key: "SYNTHETIC-OLD" }, { key: "SYNTHETIC-NEW" }]);
			const calls = posts(p, route); assert.notEqual(calls[0].handle, calls[1].handle); assert.equal(calls[1].handle, calls[2].handle); assert.equal(calls[2].keyInClear, true);
			assert.doesNotMatch(JSON.stringify(calls), /SYNTHETIC-(OLD|NEW)/); assert.doesNotMatch(root.textContent, /SYNTHETIC-(OLD|NEW)/);
			p.element("settings-close").onclick!();
		}
	});
	it("holds its API examples to the catalog and login shapes", () => {
		assert.deepEqual(check(PROVIDER_CATALOG, answers.providerCatalog), []);
		assert.deepEqual(check(LOGIN_STATE, answers.login), []);
		assert.ok(check(LOGIN_STATE, { ...answers.login, access: "should-not-be-here" }).length > 0);
	});
	it("sends a typed key only to the credential route and saves custom models by handle with their chosen capabilities", async () => {
		const { p, root, click, value, input } = await setup();
		await click("Ajouter un fournisseur"); value("Type de fournisseur", "custom");
		value("Identifiant du fournisseur", "local"); value("Nom affiché", "Local"); value("Adresse de base", "http://127.0.0.1:8080/v1");
		value("Clé API ou jeton longue durée", "PRIVATE-CANARY");
		await click("Ajouter un modèle"); value("Modèle", "my-model"); value("Fenêtre de contexte (tokens)", "64000");
		input("Images").checked = true; input("Images").onchange!();
		await click("Enregistrer");
		assert.deepEqual(posts(p, "/api/providers/credential"), [{ key: "PRIVATE-CANARY" }]);
		const body = posts(p, "/api/providers/save")[0]; assert.equal(body.handle, answers.credential.handle);
		assert.deepEqual((body.definition as { models: unknown }).models, [{ id: "my-model", contextWindow: 64000, reasoning: false, images: true }]);
		assert.doesNotMatch(JSON.stringify(body), /PRIVATE-CANARY/); assert.doesNotMatch(root.textContent, /PRIVATE-CANARY/);
		assert.match(root.textContent, /Redémarrez/);
	});
	it("requires explicit confirmation before retrying cleartext transmission, preserves form values across language changes, and clears typed secrets on close", async () => {
		const { p, click, value, input, root } = await setup((url, body) => url === "/api/providers/discover" && body.keyInClear !== true ? { status: 428, body: { error: "destination.keyInClear", params: {} } } : undefined);
		await click("Ajouter un fournisseur"); value("Type de fournisseur", "custom"); value("Identifiant du fournisseur", "local"); value("Adresse de base", "http://example.test/v1"); value("Clé API ou jeton longue durée", "PRIVATE-CANARY");
		await click("Rechercher les modèles");
		assert.equal(posts(p, "/api/providers/discover").length, 1);
		assert.equal(input("Clé API ou jeton longue durée").value, "");
		await click("Confirmer"); assert.equal(posts(p, "/api/providers/discover")[1].keyInClear, true);
		assert.match(root.textContent, /claude-sonnet|Modèles trouvés/);
		p.element("language-en").onclick!(); await delay();
		assert.equal(input("Provider identifier").value, "local");
		input("API key or long-lived token").value = "SECOND-CANARY";
		p.element("settings-close").onclick!(); await delay(); assert.equal(input("API key or long-lived token").value, "");
	});
	it("cancels a login whose start response arrives after settings close", async () => {
		let release!: (value: unknown) => void;
		const { p, click, button } = await setup((url) => url === "/api/providers/login/start" ? new Promise((resolve) => { release = resolve; }) : undefined);
		await click("Ajouter un fournisseur"); button("Se connecter à ce fournisseur")!.onclick!(); await delay();
		p.element("settings-close").onclick!(); await delay();
		release({ status: 200, body: answers.login }); await delay();
		assert.deepEqual(posts(p, "/api/providers/login/cancel"), [{ id: answers.login.id }]);
	});
	it("starts its own login, answers only the current prompt with a cleared secret field, and cancels when settings close", async () => {
		const { p, click, input } = await setup((url) => url === "/api/providers/login/start" ? { status: 200, body: answers.login } : url === "/api/providers/login/answer" ? { status: 200, body: { ...answers.login, prompt: null } } : undefined);
		await click("Ajouter un fournisseur"); await click("Se connecter à ce fournisseur");
		input("Réponse de connexion").value = "TEST-CODE";
		await click("Continuer");
		assert.deepEqual(posts(p, "/api/providers/login/answer"), [{ id: answers.login.id, prompt: 1, value: "TEST-CODE" }]);
		p.element("settings-close").onclick!(); await delay();
		assert.deepEqual(posts(p, "/api/providers/login/cancel"), [{ id: answers.login.id }]);
	});
	it("does not resurrect a closed login when its answer arrives late", async () => {
		let release!: (value: unknown) => void;
		const { p, click, input, button } = await setup((url) => url === "/api/providers/login/start" ? { status: 200, body: answers.login } : url === "/api/providers/login/answer" ? new Promise((resolve) => { release = resolve; }) : undefined);
		await click("Ajouter un fournisseur"); await click("Se connecter à ce fournisseur"); input("Réponse de connexion").value = "TEST-CODE";
		button("Continuer")!.onclick!(); await delay(); p.element("settings-close").onclick!(); await delay();
		release({ status: 200, body: answers.login }); await delay();
		p.element("gear").onclick!(); await delay(); await click("Se connecter à ce fournisseur");
		assert.equal(posts(p, "/api/providers/login/start").length, 2);
		p.element("settings-close").onclick!(); await delay();
	});
	it("returns to the provider list after its own login completes and keeps refresh failures visible", async () => {
		const { p, root, click, button } = await setup((url) => url === "/api/providers/login/start" ? { status: 200, body: answers.login } : url === "/api/providers/login/state" ? { status: 200, body: { ...answers.login, status: "complete", prompt: null, event: null, warning: { code: "login.refreshFailed", params: {} } } } : undefined);
		await click("Ajouter un fournisseur"); await click("Se connecter à ce fournisseur");
		await until(() => button("Ajouter un fournisseur") !== undefined);
		assert.match(root.textContent, /Redémarrez/); assert.equal(posts(p, "/api/providers/credential").length, 0);
		p.element("settings-close").onclick!(); await delay();
	});
});

it("offers the committed provider even when its optional listing refresh fails", async () => {
    let saved = false;
    const { p, click, value } = await setup((url) => {
        if (url === "/api/providers/save") {
            saved = true;
            return { status: 200, body: answers.providerSaved };
        }
        if (url === "/api/providers" && saved) return { status: 503, body: { error: "server.stopping", params: {} } };
    });
    await click("Ajouter un fournisseur");
    value("Clé API ou jeton longue durée", "SYNTHETIC");
    await click("Enregistrer");
    const slot = p.element("provider-profiles");
    const offered = all(slot).some(node => node.localName === "button" && node.textContent.includes("anthropic") && node.textContent.includes("claude-sonnet"));
    assert.equal(saved, true);
    assert.equal(posts(p, "/api/profiles/save").length, 0);
    assert.equal(offered, true);
    assert.equal(posts(p, "/api/profiles/save").length, 0);
});

it("offers the committed provider after login even when the listing refresh fails", async () => {
    let complete = false;
    const { p, click } = await setup((url) => {
        if (url === "/api/providers/login/start") return { status: 200, body: answers.login };
        if (url === "/api/providers/login/state") {
            complete = true;
            return { status: 200, body: { ...answers.login, status: "complete", prompt: null, event: null } };
        }
        if (url === "/api/providers" && complete) return { status: 503, body: { error: "server.stopping", params: {} } };
    });
    await click("Ajouter un fournisseur");
    await click("Se connecter à ce fournisseur");
    await until(() => complete); await delay();
    const slot = p.element("provider-profiles");
    const offered = all(slot).some(node => node.localName === "button" && node.textContent.includes(String(answers.login.provider)));
    p.element("settings-close").onclick!();
    assert.equal(offered, true);
    assert.equal(posts(p, "/api/profiles/save").length, 0);
});
