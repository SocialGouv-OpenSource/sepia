import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { ENV_GUI_HOST, ENV_GUI_NEW_SESSION, ENV_GUI_PROJECT } from "../../extensions/shared/env.ts";
import { addProfile, readProfiles, removeProfile, updateProfile } from "../../extensions/shared/profiles.ts";
import { createSandbox, Session } from "./harness.ts";
import { REPO_ROOT } from "../pi-under-test.ts";
import { join } from "node:path";
import type { ProfileState } from "../../extensions/shared/session-profile.ts";

const extensions = ["-e", join(REPO_ROOT, "test/fixtures/profile-session-probe.ts"), "-e", join(REPO_ROOT, "test/fixtures/session-commands.ts")];
async function probe(session: Session): Promise<{ model: string; thinking: string; idle: boolean; state: ProfileState }> {
	await session.prompt("/profile-probe");
	const line = session.transcript.notifications.filter((text) => text.startsWith("PROFILE-PROBE:")).at(-1);
	assert.ok(line, "the real extension must report its current model and stored profile");
	return JSON.parse(line.slice("PROFILE-PROBE:".length));
}

describe("profiles in a real pi session", () => {
	it("keeps the default profile in RPC children that inherit paging without a complete new GUI session", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const saved = await addProfile(sandbox.agentDir, { name: "Default", provider: "fake", model: "thinker", thinking: "high" });
		assert.ok(saved.ok);
		// An inherited display hint, even with either half of the session context,
		// must not postpone selection for an RPC command that will never arrive.
		for (const partial of [{}, { [ENV_GUI_NEW_SESSION]: "1" }, { [ENV_GUI_PROJECT]: sandbox.project }]) {
			const env = { ...sandbox.env, [ENV_GUI_HOST]: "1", ...partial };
			const session = new Session({ ...sandbox, env }, () => true, extensions);
			try {
				const result = await probe(session);
				assert.equal(result.state.selection.profile?.id, saved.id);
				assert.equal(result.model, "fake/thinker");
				assert.equal(result.thinking, "high");
			} finally { await session.close(); }
		}
	});
	it("starts parallel CLI sessions with distinct named profiles without changing the default", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const first = await addProfile(sandbox.agentDir, { name: "Quick", provider: "fake", model: "main", thinking: "off" });
		assert.ok(first.ok);
		assert.ok((await addProfile(sandbox.agentDir, { name: "Deep work", provider: "fake", model: "thinker", thinking: "high", classifier: "fakejudge/judge" })).ok);
		const a = new Session(sandbox, () => true, [...extensions, "--profile", "Deep work"]);
		const b = new Session(sandbox, () => true, [...extensions, "--profile", "Quick"]);
		try {
			const [deep, quick] = await Promise.all([probe(a), probe(b)]);
			assert.equal(deep.model, "fake/thinker"); assert.equal(deep.thinking, "high");
			assert.equal(deep.state.selection.profile?.classifier, "fakejudge/judge");
			assert.equal(quick.model, "fake/main"); assert.equal(quick.thinking, "off");
			assert.equal(quick.state.selection.profile?.classifier, null);
			assert.equal(readProfiles(sandbox.agentDir).defaultId, first.id);
		} finally { await Promise.all([a.close(), b.close()]); }
	});
	it("never sends a prompt on the default provider for an unknown CLI profile", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "wrong provider" }] } });
		await addProfile(sandbox.agentDir, { name: "Quick", provider: "fake", model: "main" });
		const session = new Session(sandbox, () => true, [...extensions, "--profile", "Not saved"]);
		try {
			await session.prompt("must be blocked");
			assert.deepEqual(session.transcript.assistantTexts, []);
			assert.ok(session.transcript.notifications.some(text => text.includes("profil")));
		} finally { await session.close(); }
	});
	it("bounds a stalled profile authentication and keeps the previous model without consuming a prompt", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(sandbox, () => true, extensions, { saved: true });
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await probe(session);
			await session.prompt("/profile-stalled-catalog");
			await Promise.race([
				session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model: "fake/thinker" } })}`),
				new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("profile authentication exceeded its deadline")), 12_500); }),
			]);
			const refused = await probe(session);
			assert.equal(refused.model, "fake/main"); assert.equal(refused.state.problem, "unavailable");
			assert.deepEqual(session.transcript.assistantTexts, []);
		} finally { clearTimeout(timer); await session.close(); }
	});
	it("carries the profile deadline across the extension loader into pi's bundled setter", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(sandbox, () => true, extensions, { saved: true });
		let timer: ReturnType<typeof setTimeout> | undefined;
		let change: Promise<unknown> | undefined;
		try {
			await probe(session);
			await session.prompt("/profile-stalled-setter");
			change = session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model: "fake/thinker" } })}`);
			void change.catch(() => undefined);
			await session.until((transcript) => transcript.notifications.some((text) => text.startsWith("PROFILE-SETTER-AUTH:")), "the real post-discovery auth to reach its synthetic barrier");
			assert.ok(session.transcript.notifications.includes("PROFILE-SETTER-AUTH:shared"));
			await session.prompt("/profile-abort-setter");
			const bounded = await Promise.race([change.then(() => true), new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), 1500); })]);
			clearTimeout(timer);
			await session.prompt("/profile-release-setter"); await change;
			const result = await probe(session);
			assert.deepEqual({ bounded, model: result.model, problem: result.state.problem }, { bounded: true, model: "fake/main", problem: "applyFailed" });
			assert.deepEqual(session.transcript.assistantTexts, []);
		} finally { clearTimeout(timer); await session.close(); if (change) await change.catch(() => undefined); }
	});
	it("applies a profile through the bundled setter while its real auth snapshot is held stale", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(sandbox, () => true, extensions, { saved: true });
		try {
			await probe(session); await session.prompt("/profile-stale-native");
			assert.ok(session.transcript.notifications.includes("PROFILE-NATIVE-SNAPSHOT:held"));
			await session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model: "profile-native/main" } })}`);
			const result = await probe(session);
			assert.equal(result.model, "profile-native/main"); assert.equal(result.state.problem, null);
			await session.prompt("/profile-release-native");
		} finally { await session.close(); }
	});
	it("the bundled setter refuses cancellation after successful authentication", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(sandbox, () => true, extensions, { saved: true });
		try {
			await probe(session); await session.prompt("/profile-cancel-after-auth");
			await session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model: "fake/thinker" } })}`);
			assert.ok(session.transcript.notifications.includes("PROFILE-CANCELLED-AFTER-AUTH"));
			const result = await probe(session);
			assert.deepEqual({ model: result.model, problem: result.state.problem }, { model: "fake/main", problem: "applyFailed" });
		} finally { await session.close(); }
	});
	it("the bundled setter still requires live authentication after discovery succeeds", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(sandbox, () => true, extensions, { saved: true });
		try {
			await probe(session); await session.prompt("/profile-refused-setter");
			await session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model: "fake/thinker" } })}`);
			const result = await probe(session);
			assert.ok(session.transcript.notifications.includes("PROFILE-LIVE-AUTH:refused"));
			assert.deepEqual({ model: result.model, problem: result.state.problem }, { model: "fake/main", problem: "applyFailed" });
		} finally { await session.close(); }
	});
	it("applies an authenticated profile while the compatibility availability snapshot is stale", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "selected model worked" }] } });
		const session = new Session(sandbox, () => true, extensions, { saved: true });
		try {
			await probe(session);
			await session.prompt("/profile-stale-catalog");
			await session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model: "fake/thinker", thinking: "high" } })}`);
			const applied = await probe(session);
			assert.equal(applied.model, "fake/thinker", JSON.stringify(applied));
			assert.equal(applied.state.ready, true); assert.equal(applied.state.problem, null);
			await session.prompt("answer with the chosen model");
			assert.ok(session.transcript.assistantTexts.includes("selected model worked"));
		} finally { await session.close(); }
	});
	it("applies the initial snapshot and retains overrides through profile edits, reload and a fork before the choice", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "first" }, { text: "second" }] } });
		const added = await addProfile(sandbox.agentDir, { name: "Reasoning", provider: "fake", model: "thinker", thinking: "high", classifier: "fakejudge/judge" });
		assert.ok(added.ok && added.id);
		const profile = readProfiles(sandbox.agentDir).profiles[0];
		const session = new Session(sandbox, () => true, extensions, { saved: true });
		try {
			let observed = await probe(session);
			assert.equal(observed.model, "fake/thinker"); assert.equal(observed.thinking, "high"); assert.equal(observed.state.ready, true); assert.deepEqual(observed.state.selection.overrides, {});
			await session.prompt("/profile-native-thinking");
			observed = await probe(session);
			assert.equal(observed.thinking, "low");
			assert.deepEqual(observed.state.selection.overrides, { thinking: "low" });
			await session.prompt("first user prompt");
			await session.prompt(`/sepia-profile ${JSON.stringify({ profile, overrides: { model: "fake/main", thinking: "off", classifier: "fakejudge/missing" } })}`);
			assert.ok((await updateProfile(sandbox.agentDir, added.id, { ...profile, name: "Edited", model: "thinker" }, profile)).ok);
			await session.prompt("/reload-for-a-test");
			observed = await probe(session);
			assert.equal(observed.model, "fake/main"); assert.equal(observed.state.selection.profile?.name, "Reasoning");
			assert.equal(observed.state.selection.overrides.classifier, "fakejudge/missing");
			await removeProfile(sandbox.agentDir, added.id);
			await session.prompt("/profile-fork");
			observed = await probe(session);
			assert.equal(observed.model, "fake/main"); assert.equal(observed.state.selection.profile?.id, added.id);
			assert.equal(observed.state.selection.overrides.classifier, "fakejudge/missing");
		} finally { await session.close(); }
	});
	it("keeps a switch pending during a run and applies it after the run settles", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "finished" }] } });
		const session = new Session(sandbox, () => true, extensions, { saved: true });
		try {
			await probe(session);
			await session.prompt("/profile-hold");
			const run = session.prompt("wait briefly");
			await session.until((transcript) => transcript.notifications.includes("PROFILE-HOLD"), "the test run to reach its barrier");
			await session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model: "fake/thinker", thinking: "high", classifier: "fakejudge/judge" } })}`);
			const during = await probe(session);
			assert.equal(during.idle, false); assert.equal(during.state.pending?.overrides.model, "fake/thinker");
			assert.equal(during.model, "fake/main");
			await session.prompt("/profile-release");
			await run;
			const after = await probe(session);
			assert.equal(after.model, "fake/thinker"); assert.equal(after.state.pending, null); assert.equal(after.thinking, "high");
		} finally { await session.close(); }
	});
	it("keeps a switch pending during a native dialog even when the agent is idle", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		let arrived!: () => void, answer!: (value: boolean) => void;
		const asking = new Promise<void>((resolve) => { arrived = resolve; });
		const reply = new Promise<boolean>((resolve) => { answer = resolve; });
		const session = new Session(sandbox, (request) => { if (request.title === "PROFILE-QUESTION") { arrived(); return reply; } return true; }, extensions, { saved: true });
		try {
			await probe(session);
			const question = session.prompt("/profile-question"); await asking;
			await session.prompt(`/sepia-profile ${JSON.stringify({ profile: null, overrides: { model: "fake/thinker", thinking: "high" } })}`);
			const during = await probe(session);
			assert.equal(during.idle, true); assert.equal(during.state.pending?.overrides.model, "fake/thinker"); assert.equal(during.model, "fake/main");
			answer(true); await question;
			// pi queues ui_prompt_end without awaiting its async handlers. Observe the
			// published completion, not the earlier response to the dialog command.
			await session.until(() => {
				const state = JSON.parse(session.statuses.get("sepia-profile") ?? "null") as ProfileState | null;
				return state?.selection.overrides.model === "fake/thinker" && state.pending === null;
			}, "the pending profile to finish after the native dialog closes");
			const after = await probe(session);
			assert.equal(after.model, "fake/thinker"); assert.equal(after.state.pending, null);
		} finally { answer(false); await session.close(); }
	});
	it("names the GUI's initial auto judge and asks when that judge is unavailable without a fallback", async () => {
		const sandbox = createSandbox({ permissions: { defaultMode: "auto", classifier: { models: ["fakejudge/judge"], useSessionModel: true } }, script: { lead: [{ tool: "bash", args: { command: "node -e \"require('fs').writeFileSync('unjudged.txt','')\"" } }, { text: "done" }] } });
		sandbox.env.SEPIA_GUI_HOST = "1"; sandbox.env.SEPIA_LANGUAGE = "en";
		await addProfile(sandbox.agentDir, { name: "Missing judge", provider: "fake", model: "main", classifier: "fakejudge/missing" });
		const session = new Session(sandbox, (request) => request.title.startsWith("Enable auto mode?") ? true : undefined, extensions, { saved: true });
		try {
			await session.prompt("make a file");
			const refusedState = session.transcript.dialogs.length ? undefined : await probe(session);
			assert.ok(session.transcript.dialogs[0], JSON.stringify({ transcript: session.transcript, refusedState }));
			assert.match(session.transcript.dialogs[0].title, /Enable auto mode/);
			assert.match(session.transcript.dialogs[0].message ?? "", /fakejudge\/missing/);
			assert.ok(session.transcript.assistantTexts.includes("done"), "the session model must not consume a script step as a fallback classifier");
			assert.ok(session.transcript.dialogs.some((dialog) => dialog.title.includes("classifier unavailable")), JSON.stringify(session.transcript.dialogs));
			assert.equal(existsSync(join(sandbox.project, "unjudged.txt")), false);
		} finally { await session.close(); }
	});

});
