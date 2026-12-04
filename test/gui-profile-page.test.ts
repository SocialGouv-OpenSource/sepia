import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cookieJar, Feed, page, type ElementDouble } from "./fixtures/gui-page.ts";
import * as contract from "./fixtures/gui-l9a-api.ts";
const pause = () => new Promise((resolve) => setTimeout(resolve, 25));
async function until(test: () => boolean) { for (let i = 0; i < 120; i++) { if (test()) return; await pause(); } assert.fail("profile page did not settle"); }
const all = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(all)];
const profile = { id: "pr_1234567890123456789012", name: "One", provider: "anthropic", model: "sonnet", thinking: "high", classifier: null };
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
		return { status: 200, body: {} };
	}, undefined, undefined, cookieJar(), { languages: ["en"] });
	await pause();
	return { p, profiles: await p.module("profiles-panel.js") as any };
}

describe("the profile controls", () => {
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
		await choose(p, profiles, "Two"); write(p, "draft A"); composer.send(); await until(() => releases.length === 1);
		p.element("new").onclick!(); await pause(); assert.equal(p.element("profile").textContent, "Profile: One");
		await choose(p, profiles, "One"); write(p, "draft B"); composer.send(); await until(() => releases.length === 2);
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
	it("shows queued and partial failure states while keeping the effective profile name", async () => {
		const { p, profiles } = await view(); profiles.profileThread("thread");
		profiles.profileStatus(JSON.stringify({ ...snapshot(1, "Effective"), pending: { profile: { ...profile, name: "Pending" }, overrides: {} } }));
		assert.equal(p.element("profile").textContent, "Profile: Effective"); assert.match(p.element("profile-state").textContent, /queued/);
		profiles.profileStatus(JSON.stringify({ ...snapshot(2, "Effective"), problem: "rollbackFailed", ready: false }));
		assert.match(p.element("profile-state").textContent, /Only part/);
	});
});

const newCalls = (p: Awaited<ReturnType<typeof page>>) => p.seen.flatMap(row => row.fetch?.url === "/api/new" ? [row.fetch.body as { profileId?: string }] : []);
function write(p: Awaited<ReturnType<typeof page>>, text: string) { p.element("message").value = text; p.element("message").oninput!(); }
async function choose(p: Awaited<ReturnType<typeof page>>, profiles: any, name: string) {
	await profiles.chooseProfile(); const picked = all(p.element("picker")).find(node => node.localName === "button" && node.textContent.startsWith(`${name} —`)); assert.ok(picked); picked.onclick!(); await pause();
}
