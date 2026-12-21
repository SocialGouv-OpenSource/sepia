import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifierConfigFor, classifiersFor, ProfileSession, profileStateOf, selectionOf, type Effective, type ProfileHost, type ProfileState, type Selection } from "../extensions/shared/session-profile.ts";
const profile = { id: "pr_1234567890123456789012", name: "Claude", provider: "anthropic", model: "sonnet", thinking: "high" as const, classifier: null };
const choice = (): Selection => ({ profile: { ...profile }, overrides: {} });
function host() {
	let current: Effective = { model: "openai/a", thinking: "off" };
	let idle = true;
	let listings = 0;
	const saved: ProfileState[] = [];
	const applied: string[] = [];
	const api: ProfileHost = {
		current: () => ({ ...current }), available: async () => { listings++; return ["openai/a", "anthropic/sonnet", "anthropic/b"]; },
		setModel: async (model) => { applied.push(model); current.model = model; return true; },
		setThinking: (level) => { current.thinking = level; }, idle: () => idle,
		save: (state) => { saved.push(structuredClone(state)); }, show: () => {},
	};
	return { api, saved, applied, listings: () => listings, busy: (value: boolean) => { idle = !value; } };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((yes) => { resolve = yes; }); return { promise, resolve }; }

describe("session profiles", () => {
	it("applies the selected provider, model and thinking before the first prompt", async () => {
		const h = host(); const session = new ProfileSession(h.api, choice());
		assert.equal(session.state.ready, false);
		await session.settle();
		assert.deepEqual(h.api.current(), { model: "anthropic/sonnet", thinking: "high" });
		assert.equal(session.state.ready, true); assert.equal(session.state.pending, null);
	});
	it("copies the snapshot and overrides so later profile edits and removal cannot change it", async () => {
		const h = host(); const selected = choice(); const session = new ProfileSession(h.api, selected);
		selected.profile!.model = "other";
		await session.settle();
		assert.equal(session.state.selection.profile!.model, "sonnet");
		const stored = profileStateOf(h.saved.at(-1)); assert.ok(stored);
		const resumed = new ProfileSession(h.api, { profile: null, overrides: {} }, stored);
		stored.selection.profile!.name = "Changed after reading";
		assert.equal(resumed.state.selection.profile!.name, "Claude");
	});
	it("keeps the latest busy choice durable and applies it only when idle", async () => {
		const h = host(); const session = new ProfileSession(h.api, choice()); await session.settle();
		h.busy(true);
		await session.choose({ ...choice(), overrides: { model: "anthropic/b" } });
		await session.choose({ ...choice(), overrides: { model: "openai/a", thinking: "low" } });
		assert.equal(h.api.current().model, "anthropic/sonnet");
		assert.equal(h.listings(), 1, "busy choices do not read credentials or models");
		assert.equal(h.saved.at(-1)!.pending!.overrides.model, "openai/a");
		h.busy(false); await session.settle();
		assert.deepEqual(h.api.current(), { model: "openai/a", thinking: "low" });
	});
	it("restores a pending choice after process restart", async () => {
		const h = host(); const session = new ProfileSession(h.api, choice());
		h.busy(true); await session.choose({ ...choice(), overrides: { model: "anthropic/b" } });
		const stored = profileStateOf(h.saved.at(-1)); assert.ok(stored);
		h.busy(false); const resumed = new ProfileSession(h.api, choice(), stored); await resumed.settle();
		assert.equal(resumed.state.effective.model, "anthropic/b");
	});
	it("does not fall back to another provider when the requested model is unavailable", async () => {
		const h = host(); const session = new ProfileSession(h.api, { ...choice(), overrides: { model: "anthropic/missing" } });
		await session.settle(); assert.equal(session.state.ready, false); assert.equal(session.state.problem, "unavailable");
		assert.deepEqual(h.applied, []);
	});
	it("resolves an omitted model only within the selected provider", async () => {
		const h = host(); const selected = choice(); selected.profile!.model = null;
		const session = new ProfileSession(h.api, selected); await session.settle();
		assert.equal(session.state.effective.model, "anthropic/sonnet");
	});
	it("rolls model and thinking back when the second setter fails", async () => {
		const h = host(); const set = h.api.setThinking;
		h.api.setThinking = (level) => { if (level === "high") throw new Error("unsupported"); set(level); };
		const session = new ProfileSession(h.api, choice()); await session.settle();
		assert.deepEqual(h.api.current(), { model: "openai/a", thinking: "off" });
		assert.equal(session.state.problem, "applyFailed"); assert.equal(session.state.ready, false);
	});
	it("reports the real partial state and blocks input when rollback itself fails", async () => {
		const h = host(); const set = h.api.setModel;
		h.api.setModel = async (model) => model === "openai/a" ? false : set(model);
		h.api.setThinking = () => { throw new Error("setter failed"); };
		const session = new ProfileSession(h.api, choice()); await session.settle();
		assert.equal(session.state.problem, "rollbackFailed"); assert.equal(session.state.effective.model, "anthropic/sonnet"); assert.equal(session.state.ready, false);
	});
	it("does not trust a rollback setter that reports success without restoring the model", async () => {
		const h = host(); const session = new ProfileSession(h.api, { profile: null, overrides: {} });
		const set = h.api.setModel;
		h.api.setModel = async (model) => model === "openai/a" ? true : set(model);
		// The thinking setter fails once; its rollback returns normally but the model never returns.
		let calls = 0; h.api.setThinking = () => { if (++calls === 1) throw new Error("failed"); };
		await session.choose(choice());
		assert.equal(session.state.problem, "rollbackFailed"); assert.equal(session.state.ready, false);
		assert.equal(session.state.effective.model, "anthropic/sonnet");
	});
	it("does not claim persistence when a session entry cannot be saved", async () => {
		const h = host(); h.api.save = () => { throw new Error("disk full"); };
		const session = new ProfileSession(h.api, choice()); await session.settle();
		assert.equal(session.state.problem, "notSaved"); assert.equal(session.state.ready, false);
	});
	it("rechecks idle and latest choice after awaiting the registry", async () => {
		const h = host(); const wait = deferred<string[]>(); h.api.available = () => wait.promise;
		const session = new ProfileSession(h.api, choice()); const run = session.settle();
		await Promise.resolve(); h.busy(true); wait.resolve(["anthropic/sonnet"]); await run;
		assert.deepEqual(h.applied, []); assert.ok(session.state.pending);
		h.busy(false); await session.settle(); assert.equal(session.state.ready, true);
	});
	it("preserves native model and thinking changes made while profile availability waits", async () => {
		const h = host(); const wait = deferred<string[]>(); const entered = deferred<void>();
		h.api.available = () => { entered.resolve(); return wait.promise; };
		const session = new ProfileSession(h.api, { profile: null, overrides: {} });
		const run = session.choose({ profile: null, overrides: { classifier: "anthropic/judge" } });
		await entered.promise;
		await h.api.setModel("anthropic/b"); h.api.setThinking("low");
		session.changed({ model: "anthropic/b", thinking: "low" });
		wait.resolve(["openai/a", "anthropic/b"]); await run;
		assert.deepEqual(h.api.current(), { model: "anthropic/b", thinking: "low" });
		assert.equal(session.state.problem, null);
		assert.equal(session.state.selection.overrides.model, "anthropic/b");
		assert.equal(session.state.selection.overrides.thinking, "low");
		assert.equal(session.state.selection.overrides.classifier, "anthropic/judge");
	});
	it("rolls a failed profile back to the native settings present after availability", async () => {
		const h = host(); const wait = deferred<string[]>(); const entered = deferred<void>();
		h.api.available = () => { entered.resolve(); return wait.promise; };
		const session = new ProfileSession(h.api, { profile: null, overrides: {} });
		const run = session.choose({ profile: null, overrides: { classifier: "anthropic/judge" } });
		await entered.promise;
		await h.api.setModel("anthropic/b"); h.api.setThinking("low");
		session.changed({ model: "anthropic/b", thinking: "low" });
		const set = h.api.setThinking; let fail = true;
		h.api.setThinking = (level) => { if (fail) { fail = false; set("high"); throw new Error("synthetic setter failure after mutation"); } set(level); };
		wait.resolve(["openai/a", "anthropic/b"]); await run;
		assert.deepEqual(h.api.current(), { model: "anthropic/b", thinking: "low" });
		assert.equal(session.state.problem, "applyFailed");
		assert.equal(session.state.selection.overrides.model, "anthropic/b");
	});
	it("keeps the saved model when a native thinking change arrives during restoration", async () => {
		const h = host(); const wait = deferred<string[]>(); const entered = deferred<void>();
		const selected = choice(); selected.profile!.model = null;
		const saved: ProfileState = { version: 1, revision: 1, selection: selected, effective: { model: "anthropic/sonnet", thinking: "high" }, pending: null, problem: null, ready: true };
		await h.api.setModel("anthropic/b");
		h.api.available = () => { entered.resolve(); return wait.promise; };
		const session = new ProfileSession(h.api, selected, saved);
		const run = session.settle(); await entered.promise;
		h.api.setThinking("low"); session.changed({ thinking: "low" });
		wait.resolve(["anthropic/b", "anthropic/sonnet"]); await run;
		assert.deepEqual(h.api.current(), { model: "anthropic/sonnet", thinking: "low" });
		assert.equal(session.state.problem, null);
	});
	for (const outcome of ["applied", "refused"] as const) it(`keeps native controls during a suspended profile setter when ${outcome}`, async () => {
		const h = host(); const entered = deferred<void>(); const release = deferred<void>();
		const set = h.api.setModel;
		h.api.setModel = async (model) => {
			if (model !== "anthropic/sonnet") return set(model);
			entered.resolve(); await release.promise;
			await set(model);
			return outcome === "applied";
		};
		const session = new ProfileSession(h.api, { profile: null, overrides: {} });
		const run = session.choose(choice()); await entered.promise;
		await set("anthropic/b"); h.api.setThinking("low");
		session.changed({ model: "anthropic/b", thinking: "low" });
		release.resolve(); await run;
		const native = { model: "anthropic/b", thinking: "low" };
		assert.deepEqual(h.api.current(), native);
		assert.deepEqual(session.state.selection.overrides, native);
		assert.deepEqual(h.saved.at(-1)?.effective, native);
		assert.equal(session.state.problem, outcome === "applied" ? null : "applyFailed");
		assert.equal(session.state.selection.profile?.id, outcome === "applied" ? profile.id : undefined);
		assert.equal(session.state.pending, null);
	});
	for (const [outcome, target] of [
		["applied", "anthropic/b"], ["refused", "anthropic/b"], ["rejected", "anthropic/b"],
		["refused", "openai/a"], ["rejected", "openai/a"],
	] as const) it(`keeps a native model selected during rollback authentication when ${outcome} for ${target}`, async () => {
		const h = host(); const entered = deferred<void>(); const release = deferred<void>();
		const set = h.api.setModel;
		h.api.setModel = async (model) => {
			if (model === "openai/a") {
				entered.resolve(); await release.promise;
				if (outcome === "refused") return false;
				if (outcome === "rejected") throw new Error("synthetic rollback auth refused");
			}
			await set(model);
			return model !== "anthropic/sonnet";
		};
		const session = new ProfileSession(h.api, { profile: null, overrides: {} });
		const run = session.choose(choice()); await entered.promise;
		await set(target); h.api.setThinking("low");
		session.changed({ model: target, thinking: "low" });
		release.resolve(); await run;
		const native = { model: target, thinking: "low" };
		assert.deepEqual(h.api.current(), native);
		assert.deepEqual(session.state.selection.overrides, native);
		assert.deepEqual(h.saved.at(-1)?.effective, native);
		assert.equal(session.state.problem, "applyFailed");
		assert.equal(session.state.ready, true);
	});
	it("retains a newer choice received while the model setter awaited", async () => {
		const h = host(); const wait = deferred<boolean>(); const setter = h.api.setModel;
		h.api.setModel = async (model) => { if (model === "anthropic/sonnet") await wait.promise; return setter(model); };
		const session = new ProfileSession(h.api, choice()); const first = session.settle();
		await Promise.resolve(); await Promise.resolve();
		const second = session.choose({ ...choice(), overrides: { model: "anthropic/b" } });
		wait.resolve(true); await Promise.all([first, second]);
		assert.equal(session.state.effective.model, "anthropic/b"); assert.equal(session.state.pending, null);
	});
	it("keeps quick controls as overrides and reports clamped thinking as actually applied", async () => {
		const h = host(); const set = h.api.setThinking; h.api.setThinking = () => set("medium");
		const session = new ProfileSession(h.api, choice()); await session.settle();
		assert.equal(session.state.effective.thinking, "medium");
		await h.api.setModel("anthropic/b"); session.changed({ model: "anthropic/b" });
		assert.equal(h.saved.at(-1)!.selection.overrides.model, "anthropic/b");
	});
	it("selects classifier precedence without keeping fallback providers for a named judge", () => {
		const selected = choice(); const globals = ["openai/judge", "zai/judge"];
		assert.deepEqual(classifiersFor(selected, globals), ["anthropic/claude-sonnet-5-5"]);
		selected.profile!.classifier = "zai/explicit";
		assert.deepEqual(classifiersFor(selected, globals), ["zai/explicit"]);
		selected.overrides.classifier = "openai/session";
		assert.deepEqual(classifiersFor(selected, globals), ["openai/session"]);
		assert.deepEqual(classifiersFor({ profile: null, overrides: {} }, globals), globals);
	});
	it("disables fallback to the conversation model for a named classifier", () => {
		const config = { models: ["openai/global"], useSessionModel: true, timeoutMs: 42 };
		assert.deepEqual(classifierConfigFor(choice(), config), { models: ["anthropic/claude-sonnet-5-5"], useSessionModel: false, timeoutMs: 42 });
		assert.deepEqual(classifierConfigFor({ profile: null, overrides: {} }, config), config);
	});

	it("leaves a previously working profile effective when a later choice is unavailable", async () => {
		const h = host(); const session = new ProfileSession(h.api, choice()); await session.settle();
		await session.choose({ profile: null, overrides: { model: "other/missing" } });
		assert.equal(session.state.ready, true); assert.equal(session.state.selection.profile!.name, "Claude");
		assert.equal(session.state.effective.model, "anthropic/sonnet"); assert.equal(session.state.problem, "unavailable");
	});
	it("drops an older registry lookup when a newer explicit choice arrived", async () => {
		const h = host(); const wait = deferred<string[]>(); h.api.available = () => wait.promise;
		const session = new ProfileSession(h.api, choice()); const first = session.settle();
		await Promise.resolve();
		const second = session.choose({ profile: null, overrides: { model: "anthropic/b" } });
		wait.resolve(["anthropic/sonnet", "anthropic/b"]); await Promise.all([first, second]);
		assert.deepEqual(h.applied, ["anthropic/b"]);
	});
	it("rejects a refused setter even if it changed the model before refusing", async () => {
		const h = host(); const set = h.api.setModel;
		h.api.setModel = async (model) => { await set(model); return model === "openai/a"; };
		const session = new ProfileSession(h.api, choice()); await session.settle();
		assert.equal(session.state.ready, false); assert.equal(session.state.problem, "applyFailed");
		assert.equal(h.api.current().model, "openai/a");
	});
	it("restores the saved effective model even when the branch model is different and the profile model was omitted", async () => {
		const h = host(); const selected = choice(); selected.profile!.model = null;
		const session = new ProfileSession(h.api, selected); await session.settle();
		const stored = profileStateOf(h.saved.at(-1)); assert.ok(stored);
		await h.api.setModel("anthropic/b");
		const resumed = new ProfileSession(h.api, choice(), stored); await resumed.settle();
		assert.equal(resumed.state.effective.model, "anthropic/sonnet");
		assert.deepEqual(resumed.state.selection.overrides, {});
	});
	it("blocks a resumed chat when pi starts on a different provider and its saved model is unavailable", async () => {
		const h = host();
		const selected = choice(); selected.profile!.model = null;
		await new ProfileSession(h.api, selected).settle();
		const stored = h.saved.at(-1)!;
		const next = host();
		next.api.available = async () => ["openai/a", "anthropic/b"];
		const resumed = new ProfileSession(next.api, choice(), stored);
		assert.equal(resumed.state.ready, false);
		await resumed.settle();
		assert.equal(resumed.state.problem, "unavailable");
		assert.equal(resumed.state.ready, false);
		assert.deepEqual(resumed.state.effective, next.api.current());
		const retry = new ProfileSession(next.api, choice(), next.saved.at(-1)!);
		await retry.settle();
		assert.equal(retry.state.ready, false);
		assert.deepEqual(next.applied, []);
		await retry.choose({ profile: null, overrides: { model: "anthropic/b" } });
		assert.equal(retry.state.ready, true);
		assert.equal(retry.state.effective.model, "anthropic/b");
	});
	it("does not reuse readiness after a failed setter on resume", async () => {
		const original = host(); await new ProfileSession(original.api, choice()).settle();
		const next = host(); next.api.setModel = async () => false;
		const resumed = new ProfileSession(next.api, choice(), original.saved.at(-1)!);
		await resumed.settle();
		assert.equal(resumed.state.ready, false);
		assert.equal(resumed.state.problem, "applyFailed");
		assert.equal(resumed.state.effective.model, "openai/a");
	});
	it("keeps the previous provider when a queued thinking change resumes on a different default", async () => {
		const h = host();
		const session = new ProfileSession(h.api, { profile: null, overrides: {} });
		h.busy(true);
		await session.choose({ profile: null, overrides: { thinking: "low" } });
		const next = host();
		await next.api.setModel("anthropic/b");
		const resumed = new ProfileSession(next.api, choice(), h.saved.at(-1)!);
		await resumed.settle();
		assert.deepEqual(resumed.state.effective, { model: "openai/a", thinking: "low" });
	});
	it("rejects malformed saved state rather than treating it as an effective profile", async () => {
		const h = host(); const session = new ProfileSession(h.api, choice()); await session.settle();
		const good = h.saved.at(-1)!;
		assert.ok(profileStateOf(good));
		for (const patch of [
			{ version: 2 }, { revision: -1 }, { revision: 1.5 }, { ready: "yes" }, { selection: {} }, { pending: {} },
			{ effective: [] }, { effective: { model: "invalid", thinking: "high" } }, { effective: { model: null, thinking: "wild" } }, { problem: "other" },
		]) assert.equal(profileStateOf({ ...good, ...patch }), undefined, JSON.stringify(patch));
		assert.equal(selectionOf({ ...choice(), extra: true }), undefined);
		assert.equal(selectionOf({ ...choice(), overrides: [] }), undefined);
		assert.equal(selectionOf(null), undefined);
	});
	it("validates stored selections and rejects malformed or extra overrides", () => {
		assert.ok(selectionOf(choice()));
		for (const overrides of [{ model: "bad" }, { thinking: "wild" }, { classifier: "/model" }, { secret: "not allowed" }]) assert.equal(selectionOf({ ...choice(), overrides }), undefined);
		assert.equal(profileStateOf({ version: 2 }), undefined);
		assert.equal(selectionOf({ ...choice(), profile: { ...profile, provider: "bad provider" } }), undefined);
	});
});
