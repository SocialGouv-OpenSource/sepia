import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cookieJar, Feed, page, type ElementDouble } from "./fixtures/gui-page.ts";
import * as contract from "./fixtures/gui-l9a-api.ts";
const pause = () => new Promise((resolve) => setTimeout(resolve, 25));
async function until(test: () => boolean) { for (let i = 0; i < 120; i++) { if (test()) return; await pause(); } assert.fail("profile page did not settle"); }
const all = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(all)];
const profile = { id: "pr_1234567890123456789012", name: "One", provider: "anthropic", model: "sonnet", thinking: "high", classifier: null };
const local = { custom: [{ id: "east", models: [{ id: "chat/v1" }] }, { id: "west", models: [{ id: "chat/v1" }] }] };
const snapshot = (revision: number, name: string) => ({ version: 1, revision, selection: { profile: { ...profile, name }, overrides: {} }, effective: { model: "anthropic/sonnet", thinking: "high" }, pending: null, problem: null, ready: true });
type Answer = { status: number; body: unknown };
async function view(answer: (url: string, data: any) => Answer | Promise<Answer> | undefined = () => undefined) {
	const p = await page("#code", (url, data) => {
		const given = answer(url, data); if (given) return given;
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: contract.sessions };
		if (url === "/api/attention") { const feed = new Feed(); feed.push({ type: "snapshot", threads: [], folders: contract.folders }); return { status: 200, body: feed }; }
		if (url === "/api/profiles") return { status: 200, body: { profiles: [profile, { ...profile, id: "pr_2234567890123456789012", name: "Two" }], defaultId: profile.id, notices: [], writable: true } };
		if (url === "/api/providers") return { status: 200, body: local };
		return { status: 200, body: {} };
	}, undefined, undefined, cookieJar(), { languages: ["en"] });
	await pause();
	return { p, profiles: await p.module("profiles-panel.js") as any };
}

describe("the profile controls", () => {
	it("starts a draft independently of the saved default and its classifier", async () => {
		const { p, profiles } = await view();
		await profiles.chooseProfile();
		findChoice(p, "No profile").onclick!(); await pause();
		await pick(p, "model", "west/chat/v1");
		assert.deepEqual(profiles.newProfileChoice(), { profileId: null, override: { model: "west/chat/v1" } });
		assert.equal(p.element("profile").textContent, "Profile: No profile");
		assert.equal(p.element("level").textContent, "Thinking: Default");
		assert.doesNotMatch(p.element("classifier").textContent, /anthropic/);
	});
	it("filters local built-in models with saved accounts beyond the initial draft list", async () => {
		const { p, profiles } = await view(url => {
			if (url === "/api/providers") return { status: 200, body: { builtin: [{ id: "east", stored: true }, { id: "west", stored: false }] } };
			if (url === "/api/providers/catalog") return { status: 200, body: { providers: [
				{ id: "east", models: Array.from({ length: 140 }, (_, i) => ({ id: `chat/${i}` })) },
				{ id: "west", models: [{ id: "chat/139" }] },
			] } };
		});
		await openSetting(p, "model");
		assert.ok(!p.element("picker").textContent.includes("chat/139"));
		const input = all(p.element("picker")).find(node => node.localName === "input")!;
		input.value = "CHAT/139"; input.oninput!();
		assert.ok(!p.element("picker").textContent.includes("west/chat/139"));
		p.element("language-fr").onclick!();
		await until(() => p.element("picker").textContent.includes("Utiliser ce modèle"));
		const translated = all(p.element("picker")).find(node => node.localName === "input")!;
		assert.equal(translated.value, "CHAT/139");
		assert.ok(!p.element("picker").textContent.includes("east/chat/0"));
		assert.equal(p.seen.filter(row => row.fetch?.url === "/api/providers/catalog").length, 1);
		findChoice(p, "east/chat/139").onclick!(); await pause();
		assert.deepEqual(profiles.newProfileChoice(), { override: { model: "east/chat/139" } });
	});
	it("sets a draft's model, thinking level and classifier without any saved profile or running worker", async () => {
		const { p, profiles } = await view((url) => {
			if (url === "/api/profiles") return { status: 200, body: { profiles: [], defaultId: null } };
			if (url === "/api/new") return { status: 409, body: { error: "profiles.unavailable", params: {} } };
		});
		const composer = await p.module("composer.js") as any;
		assert.equal(p.element("model").textContent, "Model: Default");
		await pick(p, "model", "west/chat/v1");
		await pick(p, "level", "low");
		await openSetting(p, "classifier");
		const input = () => all(p.element("picker")).find(node => node.localName === "input")!;
		input().value = "missing-provider";
		findChoice(p, "Use this classifier").onclick!();
		await until(() => p.element("error").textContent.includes("slash"));
		assert.equal(profiles.newProfileChoice().override.classifier, undefined);
		input().value = "judge/reviewer";
		p.element("language-fr").onclick!();
		await until(() => p.element("picker").textContent.includes("Utiliser ce classifieur"));
		assert.equal(input().value, "judge/reviewer");
		findChoice(p, "Utiliser ce classifieur").onclick!(); await until(() => p.element("picker").hidden);
		assert.deepEqual(["model", "level", "classifier"].map(id => p.element(id).textContent), ["Modèle : west/chat/v1", "Réflexion : faible", "Juge : judge/reviewer"]);
		assert.equal(p.seen.some(row => ["/api/command", "/api/profile", "/api/profiles/save", "/api/providers/discover", "/api/new"].includes(row.fetch?.url ?? "")), false);
		write(p, "first message"); composer.send();
		await until(() => newCalls(p).length === 1 && !p.element("model").disabled);
		assert.deepEqual(newCalls(p)[0].override, { model: "west/chat/v1", thinking: "low", classifier: "judge/reviewer" });
		assert.equal(Object.hasOwn(newCalls(p)[0], "profileId"), false);
		assert.equal(p.element("message").value, "first message");
		assert.equal(p.element("model").textContent, "Modèle : west/chat/v1");
	});
	it("previews the inherited draft settings, resets one override or all on a profile choice, and rejects stale pickers", async () => {
		let release!: (response: Answer) => void;
		const { p, profiles } = await view(url => {
			if (url === "/api/events") return { status: 200, body: new Feed() };
			if (url === "/api/providers") return new Promise<Answer>(resolve => { release = resolve; });
		});
		const threads = await p.module("threads.js") as any, folders = await p.module("folders.js") as any;
		const folder = folders.draftChoice();
		assert.equal(p.element("model").textContent, "Model: anthropic/sonnet");
		assert.equal(p.element("level").textContent, "Thinking: high");
		await pick(p, "level", "low");
		const stale = profiles.chooseClassifier(); await until(() => !!release);
		await openSetting(p, "level");
		const old = findChoice(p, "off");
		await threads.select("other", "Other");
		assert.equal(p.element("level").textContent, "Thinking: unknown");
		threads.openDraft(folder);
		release({ status: 200, body: local }); await stale;
		old.onclick!(); await pause();
		assert.equal(p.element("picker").hidden, true);
		assert.equal(p.element("level").textContent, "Thinking: low");
		await pick(p, "level", "Keep session default");
		assert.deepEqual(profiles.newProfileChoice(), {});
		assert.equal(p.element("level").textContent, "Thinking: high");
		await pick(p, "level", "medium");
		await choose(p, profiles, "Two");
		assert.deepEqual(profiles.newProfileChoice(), { profileId: "pr_2234567890123456789012" });
		assert.equal(p.element("level").textContent, "Thinking: high");
	});
	it("ignores a profile picker callback after its draft stopped being the screen", async () => {
		const { p, profiles } = await view((url) => url === "/api/events" ? { status: 200, body: new Feed() } : undefined);
		const threads = await p.module("threads.js") as any, folders = await p.module("folders.js") as any;
		const folder = folders.draftChoice(); await profiles.chooseProfile();
		const old = all(p.element("picker")).find(node => node.localName === "button" && node.textContent.startsWith("Two —")); assert.ok(old);
		await threads.select("other", "Other"); threads.openDraft(folder);
		old.onclick!(); await pause();
		assert.equal(p.element("profile").textContent, "Profile: One"); assert.deepEqual(profiles.newProfileChoice(), {});
	});
	it("keeps the profile on the same retained draft across navigation, settings refresh and profile removal", async () => {
		let removed = false;
		const { p, profiles } = await view((url) => {
			if (url === "/api/events") return { status: 200, body: new Feed() };
			if (url === "/api/profiles" && removed) return { status: 200, body: { profiles: [profile], defaultId: profile.id } };
			if (url === "/api/new") return { status: 404, body: { error: "profiles.unavailable", params: {} } };
		});
		const threads = await p.module("threads.js") as any, folders = await p.module("folders.js") as any, composer = await p.module("composer.js") as any, settings = await p.module("settings.js") as any;
		const folder = folders.draftChoice();
		await choose(p, profiles, "Two"); write(p, "retained draft text");
		await threads.select("other", "Other"); threads.openDraft(folder);
		assert.equal(p.element("message").value, "retained draft text"); assert.equal(p.element("profile").textContent, "Profile: Two");
		settings.settingsFor(undefined); await profiles.refreshProfiles(); assert.equal(p.element("profile").textContent, "Profile: Two");
		removed = true; await profiles.refreshProfiles(); assert.match(p.element("profile").textContent, /Unavailable profile/);
		composer.send(); await until(() => newCalls(p).length === 1); await pause();
		assert.equal(newCalls(p)[0].profileId, "pr_2234567890123456789012"); assert.equal(p.element("message").value, "retained draft text");
		assert.match(p.element("profile").textContent, /Unavailable profile/);
	});
	it("keeps independent profiles on several pending and resumed first-send drafts", async (t) => {
		const releases: ((answer: Answer) => void)[] = [];
		const refused = { status: 500, body: { error: "server.error", params: {} } };
		t.after(() => { for (const release of releases) release(refused); });
		const { p, profiles } = await view((url) => url === "/api/new" ? new Promise<Answer>((resolve) => { releases.push(resolve); }) : undefined);
		const composer = await p.module("composer.js") as any;
		await choose(p, profiles, "Two"); await pick(p, "model", "east/chat/v1"); await pick(p, "level", "off");
		write(p, "draft A"); composer.send(); await until(() => releases.length === 1);
		for (const id of ["profile", "model", "level", "classifier"]) assert.ok(p.element(id).disabled);
		p.element("new").onclick!(); await pause(); assert.equal(p.element("profile").textContent, "Profile: One");
		assert.equal(p.element("model").textContent, "Model: anthropic/sonnet");
		await choose(p, profiles, "One"); await openSetting(p, "model");
		all(p.element("picker")).find(node => node.localName === "input")!.value = "direct/chat";
		findChoice(p, "Use this model").onclick!(); await until(() => p.element("picker").hidden);
		await pick(p, "classifier", "west/chat/v1");
		write(p, "draft B"); composer.send(); await until(() => releases.length === 2);
		p.element("new").onclick!(); await pause(); await choose(p, profiles, "Two"); write(p, "draft C");
		releases[0](refused); releases[1](refused); await pause();
		const resume = async (text: string, name: string) => {
			const row = all(p.element("aside")).find(node => node.localName === "li" && node.textContent.includes(text)); assert.ok(row);
			const button = all(row).find(node => node.localName === "button" && node.textContent === "Resume"); assert.ok(button); button.onclick!(); await pause();
			assert.equal(p.element("message").value, text); assert.equal(p.element("profile").textContent, `Profile: ${name}`);
		};
		await resume("draft A", "Two"); composer.send(); await until(() => releases.length === 3); releases[2](refused); await pause();
		await resume("draft B", "One"); composer.send(); await until(() => releases.length === 4); releases[3](refused); await pause();
		await resume("draft C", "Two");
		assert.deepEqual(newCalls(p).map(body => body.profileId), ["pr_2234567890123456789012", profile.id, "pr_2234567890123456789012", profile.id]);
		const east = { model: "east/chat/v1", thinking: "off" }, direct = { model: "direct/chat", classifier: "west/chat/v1" };
		assert.deepEqual(newCalls(p).map(body => body.override), [east, direct, east, direct]);
		assert.equal(profiles.newProfileChoice().override, undefined);
	});
	it("lets an explicit draft profile supersede an older notification while a later notification still works", async () => {
		const feed = new Feed(); feed.push({ type: "snapshot", threads: [], folders: contract.folders });
		const { p, profiles } = await view((url) => url === "/api/attention" ? { status: 200, body: feed } : url === "/api/events" ? { status: 200, body: new Feed() } : undefined);
		const threads = await p.module("threads.js") as any;
		threads.notificationClicked("old-notification"); await choose(p, profiles, "Two");
		feed.push({ type: "thread", thread: { id: "old-notification", name: { code: "thread.name", params: { number: 3 } }, folder: "f_AAAAAAAAAAAAAAAAAAAAAA", title: "Old", lastActivity: null, input: false, working: false, done: false, endedAt: null, exited: false, exitSeen: false } }); await pause();
		assert.equal(threads.selectedThread(), "draft"); assert.equal(p.element("profile").textContent, "Profile: Two");
		threads.notificationClicked("old-notification"); await until(() => threads.selectedThread() === "old-notification");
		p.element("new").onclick!(); await pause(); assert.equal(p.element("profile").textContent, "Profile: Two");
	});
	it("passes the profile chosen on a draft to the real new-thread request", async () => {
		const { p, profiles } = await view();
		await profiles.chooseProfile();
		const picked = all(p.element("picker")).find((node) => node.localName === "button" && node.textContent.startsWith("Two —"));
		assert.ok(picked); picked.onclick!(); await pause();
		const threads = await p.module("threads.js") as any;
		await threads.startThread({ private: true });
		assert.deepEqual(p.seen.find((record) => record.fetch?.url === "/api/new")?.fetch?.body, { private: true, profileId: "pr_2234567890123456789012", language: "en" });
	});
	it("keeps the newer streamed profile when an older HTTP response arrives last", async () => {
		let resolve!: (value: Answer) => void;
		const waiting = new Promise<Answer>((yes) => { resolve = yes; });
		const { p, profiles } = await view((url) => url === "/api/profile" ? waiting : undefined);
		profiles.profileThread("thread"); profiles.profileStatus(JSON.stringify(snapshot(1, "Before")));
		const request = profiles.profileOverride("thread", { thinking: "low" });
		await pause(); profiles.profileStatus(JSON.stringify(snapshot(3, "Newer")));
		resolve({ status: 200, body: { profile: snapshot(2, "Older") } }); await request;
		assert.equal(p.element("profile").textContent, "Profile: Newer");
		assert.match(p.element("classifier").textContent, /anthropic\/claude-sonnet-5-5/);
		const settings = await p.module("settings.js") as any;
		settings.sessionIs({ state: { model: { provider: "old", id: "model" }, thinkingLevel: "off" } });
		assert.match(p.element("model").textContent, /anthropic\/sonnet/);
	});
	it("keeps an editor's inputs through a language change and a conflicting save", async () => {
		let sent: any;
		const { p, profiles } = await view((url, data) => {
			if (url !== "/api/profiles/save") return undefined;
			sent = data; return { status: 409, body: { error: "profiles.conflict", params: {} } };
		});
		await profiles.refreshProfiles();
		all(p.element("provider-profiles")).find((node) => node.localName === "button" && node.textContent === "Edit")!.onclick!();
		await pause();
		const inputs = all(p.element("provider-profiles")).filter((node) => node.localName === "input");
		inputs[0].value = "My unsaved edit";
		p.element("language-fr").onclick!(); await pause();
		assert.equal(inputs[0].value, "My unsaved edit");
		all(p.element("provider-profiles")).find((node) => node.localName === "button" && node.textContent === "Enregistrer le profil")!.onclick!();
		await pause();
		assert.equal(sent.fields.name, "My unsaved edit"); assert.deepEqual(sent.expected, profile);
		assert.equal(inputs[0].value, "My unsaved edit"); assert.ok(inputs[0].isConnected);
	});
	it("saves a chat without a profile as a new profile and leaves the default intact", async () => {
		let sent: unknown;
		const { p, profiles } = await view((url, body) => {
			if (url === "/api/profiles/save") { sent = body; return { status: 200, body: {} }; }
		});
		profiles.profileThread("direct");
		profiles.profileStatus(JSON.stringify({
			...snapshot(1, "ignored"), selection: { profile: null, overrides: { classifier: "west/judge" } },
			effective: { model: "west/chat/v1", thinking: "low" },
		}));
		await profiles.refreshProfiles();
		const panel = p.element("provider-profiles");
		const click = (label: string) => all(panel).find(node => node.localName === "button" && node.textContent === label)!.onclick!();
		click("Save session settings to a profile"); await pause();
		const name = all(panel).find(node => node.localName === "input")!;
		assert.equal(name.value, ""); name.value = "West";
		click("Save profile"); await until(() => !!sent);
		assert.deepEqual(sent, { fields: { name: "West", provider: "west", model: "chat/v1", thinking: "low", classifier: "west/judge" } });
	});
	it("shows queued and partial failure states while keeping the effective profile name", async () => {
		const { p, profiles } = await view(); profiles.profileThread("thread");
		profiles.profileStatus(JSON.stringify({ ...snapshot(1, "Effective"), pending: { profile: { ...profile, name: "Pending" }, overrides: {} } }));
		assert.equal(p.element("profile").textContent, "Profile: Effective"); assert.match(p.element("profile-state").textContent, /queued/);
		profiles.profileStatus(JSON.stringify({ ...snapshot(2, "Effective"), problem: "rollbackFailed", ready: false }));
		assert.match(p.element("profile-state").textContent, /Only part/);
	});
});

type Page = Awaited<ReturnType<typeof page>>;
const newCalls = (p: Page) => p.seen.flatMap(row => row.fetch?.url === "/api/new" ? [row.fetch.body as { profileId?: string; override?: unknown }] : []);
async function openSetting(p: Page, id: string) {
	assert.equal(p.element(id).disabled, false);
	p.element(id).onclick!(); await until(() => !p.element("picker").hidden);
}
function findChoice(p: Page, label: string) {
	const picked = all(p.element("picker")).find(node => node.localName === "button" && node.textContent === label);
	assert.ok(picked, label);
	return picked;
}
async function pick(p: Page, id: string, label: string) {
	await openSetting(p, id);
	findChoice(p, label).onclick!(); await until(() => p.element("picker").hidden);
}
function write(p: Awaited<ReturnType<typeof page>>, text: string) { p.element("message").value = text; p.element("message").oninput!(); }
async function choose(p: Awaited<ReturnType<typeof page>>, profiles: any, name: string) {
	await profiles.chooseProfile(); const picked = all(p.element("picker")).find(node => node.localName === "button" && node.textContent.startsWith(`${name} —`)); assert.ok(picked); picked.onclick!(); await pause();
}
