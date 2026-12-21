import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { MAX_KEYS, ThreadState } from "../gui/thread-state.ts";
import { PROFILE_STATUS_CHARS } from "../extensions/shared/session-profile.ts";
import { Profiles } from "../gui/profiles.ts";
import { startGui } from "../gui/server.ts";
import { homeBeside } from "./fixtures/gui-home.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import type { Profile } from "../extensions/shared/profiles.ts";

const fields = { name: "One", provider: "fake", model: "main", thinking: "off", classifier: "fake/judge" };
const child = `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
let state = {version:1,revision:0,selection:{profile:null,overrides:{}},effective:{model:'fake/main',thinking:'off'},pending:null,problem:null,ready:process.argv[1]!=='blocked'};
createInterface({input:process.stdin}).on('line', async (line) => {
 const request=JSON.parse(line), answer=(data)=>send({type:'response',id:request.id,success:true,data});
 const show=()=>send({type:'extension_ui_request',method:'setStatus',statusKey:'sepia-profile',statusText:JSON.stringify(state)});
 if(request.type==='get_commands') {show(); answer({commands:[{name:'permissions',sourceInfo:{path:${JSON.stringify(join(REPO_ROOT, "extensions/permissions/index.ts"))}}},{name:'sepia-profile:2',sourceInfo:{path:process.argv[1]==='foreign'?${JSON.stringify(join(REPO_ROOT, "extensions/permissions/index.ts"))}:${JSON.stringify(join(REPO_ROOT, "extensions/providers.ts"))}}}]});}
 else if(request.type==='prompt') {
  if(!request.message.startsWith('/sepia-profile:2 ')) throw new Error('ordinary prompt must not be sent in this test');
  const selection=JSON.parse(request.message.slice('/sepia-profile:2 '.length));
  await new Promise(resolve=>setTimeout(resolve,10));
  state={...state,revision:state.revision+1,selection,effective:{model:selection.overrides.model??(selection.profile?selection.profile.provider+'/'+selection.profile.model:'fake/main'),thinking:selection.overrides.thinking??selection.profile?.thinking??'off'}};
  show(); answer({disposition:'handled'});
 } else if(request.type==='get_state') {const slash=state.effective.model.indexOf('/');answer({model:{provider:state.effective.model.slice(0,slash),id:state.effective.model.slice(slash+1)},thinkingLevel:state.effective.thinking});}
 else answer({});
});`;
async function server(mode = "ok") {
	const place = mkdtempSync(join(tmpdir(), "sepia-gui-profiles-"));
	const env = { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" };
	const gui = await startGui({ cwd: place, env, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", child, mode] }) });
	const api = async (route: string, data: unknown = {}) => {
		const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data), signal: AbortSignal.timeout(10000) });
		return { status: response.status, body: await response.json() as any };
	};
	return { gui, api };
}

describe("GUI profile management", () => {
	it("keeps maximum-size effective and pending profile statuses whole even with JSON escapes", () => {
		const provider = "p".repeat(128), model = '"'.repeat(256), reference = `${provider}/${model}`;
		const selection = { profile: { id: "pr_1234567890123456789012", name: '"'.repeat(80), provider, model, thinking: "high", classifier: reference }, overrides: { model: reference, thinking: "high", classifier: reference } };
		const state = { version: 1, revision: 1, selection, pending: selection, effective: { model: reference, thinking: "high" }, problem: null, ready: true };
		const text = JSON.stringify(state); assert.ok(text.length > 4096); assert.ok(text.length <= PROFILE_STATUS_CHARS);
		const thread = new ThreadState(); thread.take({ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-profile", statusText: text });
		assert.deepEqual(thread.profile(), state);
	});
	it("retains the profile when other extensions cycle through the bounded status slots", () => {
		const state = { version: 1, revision: 1, selection: { profile: null, overrides: {} }, pending: null, effective: { model: "fake/main", thinking: "off" }, problem: null, ready: true };
		const thread = new ThreadState(); thread.take({ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-profile", statusText: JSON.stringify(state) });
		for (let index = 0; index < MAX_KEYS * 3; index++) thread.take({ type: "extension_ui_request", method: "setStatus", statusKey: `other-${index}`, statusText: "working" });
		assert.deepEqual(thread.profile(), state);
		const statuses = thread.snapshot().statuses; assert.ok(Array.isArray(statuses)); assert.equal(statuses.length, MAX_KEYS);
	});
	it("requires the editor's exact snapshot for updates, deletion and default changes", async () => {
		const profiles = new Profiles(mkdtempSync(join(tmpdir(), "sepia-profile-api-")));
		await profiles.save({ fields });
		const original = profiles.list().profiles[0];
		await profiles.save({ fields: { ...fields, name: "Other page" }, expected: original });
		await assert.rejects(profiles.save({ fields: { ...fields, thinking: "high" }, expected: original }), { status: 409 });
		await assert.rejects(profiles.remove({ expected: original }), { status: 409 });
		assert.equal(profiles.list().profiles[0].name, "Other page");
		await profiles.save({ fields: { ...fields, name: "Two" } });
		const second = profiles.list().profiles[1];
		await profiles.setDefault({ id: second.id, expectedDefault: original.id });
		await assert.rejects(profiles.setDefault({ id: original.id, expectedDefault: original.id }));
		assert.equal(profiles.list().defaultId, second.id);
	});
	it("rejects extra fields and malformed selections before writing anything", async () => {
		const profiles = new Profiles(mkdtempSync(join(tmpdir(), "sepia-profile-bounds-")));
		for (const data of [{ fields, key: "secret" }, { fields: { ...fields, apiKey: "secret" } }, { fields: null }, { fields, expected: {} }]) await assert.rejects(profiles.save(data));
		assert.deepEqual(profiles.list().profiles, []);
		assert.throws(() => profiles.override({ thinking: "extreme" }, { profile: null, overrides: {} }));
	});
	it("applies the selected profile before accepting a new thread and merges simultaneous quick overrides", async () => {
		const { gui, api } = await server();
		try {
			assert.equal((await api("profiles/save", { fields })).status, 200);
			const listed = (await api("profiles")).body; const profile = listed.profiles[0] as Profile;
			const made = await api("new", { private: true, profileId: profile.id });
			assert.equal(made.status, 201);
			const thread = made.body.id;
			const [model, level] = await Promise.all([api("profile", { thread, override: { model: "fake/thinker" } }), api("profile", { thread, override: { thinking: "high" } })]);
			assert.equal(model.status, 200); assert.equal(level.status, 200);
			assert.deepEqual(level.body.profile.selection.overrides, { model: "fake/thinker", thinking: "high" });
			assert.deepEqual(level.body.profile.effective, { model: "fake/thinker", thinking: "high" });
			await api("profiles/remove", { expected: profile });
			const judge = await api("profile", { thread, override: { classifier: "fake/other" } });
			assert.equal(judge.body.profile.selection.profile.id, profile.id);
		} finally { await gui.close(); }
	});
	it("never sends a profile slash command to an unproven extension", async () => {
		const { gui, api } = await server("foreign");
		try {
			await api("profiles/save", { fields });
			const answer = await api("new", { private: true });
			assert.equal(answer.status, 409); assert.equal(answer.body.error, "profiles.unavailable");
			assert.deepEqual((await api("threads")).body.threads, []);
		} finally { await gui.close(); }
	});
	it("keeps initial overrides local to their thread, with or without a saved profile", async () => {
		const { gui, api } = await server();
		try {
			const override = { model: "two/other", thinking: "high", classifier: "judges/two" };
			const first = await api("new", { private: true, override });
			assert.equal(first.status, 201);
			const saved = await api("profiles/save", { fields });
			const [second, third, fourth] = await Promise.all([
				api("new", { private: true, profileId: saved.body.id, override: { thinking: "low" } }),
				api("new", { private: true }),
				api("new", { private: true, profileId: null, override: { model: "independent/chat" } }),
			]);
			const current = async (id: string) => (await api("profile", { thread: id, override: {} })).body.profile;
			const [a, b, c, d] = await Promise.all([first, second, third, fourth].map(({ body }) => current(body.id)));
			assert.deepEqual(a.selection, { profile: null, overrides: override });
			assert.deepEqual(a.effective, { model: "two/other", thinking: "high" });
			assert.deepEqual(b.effective, { model: "fake/main", thinking: "low" });
			assert.deepEqual(c.effective, { model: "fake/main", thinking: "off" });
			assert.deepEqual(d.selection, { profile: null, overrides: { model: "independent/chat" } });
			assert.deepEqual((await api("profiles")).body.profiles, [{ ...fields, id: saved.body.id }]);
		} finally { await gui.close(); }
	});
	it("rejects malformed or misplaced draft overrides before creating a thread", async () => {
		const { gui, api } = await server();
		try {
			for (const override of [null, [], { provider: "two" }, { model: "missing-provider" }, { classifier: "/judge" }, { thinking: "huge" }, { extra: true }]) {
				assert.equal((await api("new", { private: true, override })).status, 400);
			}
			assert.equal((await api("open", { handle: "ignored", override: { model: "fake/other" } })).body.error, "profiles.invalid");
			assert.deepEqual((await api("threads")).body.threads, []);
		} finally { await gui.close(); }
	});
	it("refuses a prompt before writing when a partial profile change left the session unready", async () => {
		const { gui, api } = await server("blocked");
		try {
			const thread = (await api("new", { private: true })).body.id;
			const answer = await api("command", { thread, command: { type: "prompt", message: "keep this draft" } });
			assert.equal(answer.status, 409); assert.equal(answer.body.delivery, "refused");
		} finally { await gui.close(); }
	});
	it("refuses an unknown initial profile without consuming a thread slot", async () => {
		const { gui, api } = await server();
		try {
			for (let index = 0; index < 70; index++) assert.equal((await api("new", { private: true, profileId: "missing" })).status, 404);
			assert.equal((await api("new", { private: true })).status, 201);
		} finally { await gui.close(); }
	});
});
