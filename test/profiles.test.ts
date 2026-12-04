/**
 * The profiles' file (`extensions/shared/profiles.ts`): read without changing anything, every
 * field bounded, a default kept while there is a profile, ids that stay, a file set aside only
 * when it is no JSON or not the schema, never written over what cannot be read or is newer, and
 * writers at once that lose nothing (`test/fixtures/concurrent-writer.ts`).
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { addProfile, MAX_NAME, MAX_PROFILES, profilesFileOf, readProfiles, removeProfile, setDefaultProfile, updateProfile } from "../extensions/shared/profiles.ts";

const WRITER = new URL("./fixtures/concurrent-writer.ts", import.meta.url).pathname;

function agentDirectory(): string {
	const agentDir = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-profiles-")), "agent");
	mkdirSync(agentDir);
	return agentDir;
}

const ID = /^pr_[A-Za-z0-9_-]{22}$/;

describe("the profiles of an agent directory", () => {
	it("refuses an older edit without overwriting a concurrent change", async () => {
		const dir = agentDirectory();
		const made = await addProfile(dir, { name: "Before", provider: "anthropic" });
		assert.ok(made.ok && made.id);
		const original = readProfiles(dir).profiles[0];
		assert.ok((await updateProfile(dir, made.id, { ...original, name: "Other page" }, original)).ok);
		assert.deepEqual(await updateProfile(dir, made.id, { ...original, thinking: "high" }, original), { ok: false, refused: "conflict" });
		assert.equal(readProfiles(dir).profiles[0].name, "Other page");
	});

	it("are none where there is no file, and reading makes none", () => {
		const agentDir = agentDirectory();
		assert.deepEqual(readProfiles(agentDir), { profiles: [], defaultId: null, writable: true, notices: [] });
		assert.deepEqual(readdirSync(agentDir), []);
	});

	it("have a default from the first one made, which stays the default until another is chosen or it is removed", async () => {
		const agentDir = agentDirectory();
		const first = await addProfile(agentDir, { name: "Claude", provider: "anthropic", model: "claude-sonnet-5-5", thinking: "high", classifier: "anthropic/claude-haiku-5-5" });
		assert.ok(first.ok && first.id !== undefined && ID.test(first.id), JSON.stringify(first));
		// Written so, not only read so: a reader falls to the first profile by itself.
		assert.equal((JSON.parse(readFileSync(profilesFileOf(agentDir), "utf8")) as { default: string }).default, first.id);
		const second = await addProfile(agentDir, { name: "GLM", provider: "zai" });
		assert.ok(second.ok && second.id !== undefined);
		let read = readProfiles(agentDir);
		assert.equal(read.defaultId, first.id);
		assert.deepEqual(read.profiles[0], { id: first.id, name: "Claude", provider: "anthropic", model: "claude-sonnet-5-5", thinking: "high", classifier: "anthropic/claude-haiku-5-5" });
		assert.deepEqual(read.profiles[1], { id: second.id, name: "GLM", provider: "zai", model: null, thinking: null, classifier: null });
		assert.ok((await setDefaultProfile(agentDir, second.id)).ok);
		assert.equal(readProfiles(agentDir).defaultId, second.id);
		assert.ok((await removeProfile(agentDir, second.id)).ok);
		read = readProfiles(agentDir);
		assert.equal(read.defaultId, first.id);
		// Written so, not only read so: the file names the first profile left.
		assert.equal((JSON.parse(readFileSync(profilesFileOf(agentDir), "utf8")) as { default: string }).default, first.id);
		assert.ok((await removeProfile(agentDir, first.id)).ok);
		assert.deepEqual(readProfiles(agentDir), { profiles: [], defaultId: null, writable: true, notices: [] });
		assert.deepEqual(await removeProfile(agentDir, first.id), { ok: false, refused: "unknownProfile" });
	});

	it("keep their id when they are renamed or re-pointed, and an id removed is not given again", async () => {
		const agentDir = agentDirectory();
		const made = await addProfile(agentDir, { name: "Work", provider: "anthropic" });
		assert.ok(made.ok && made.id !== undefined);
		assert.ok((await updateProfile(agentDir, made.id, { name: "Work (GLM)", provider: "zai", model: "glm-5.3" })).ok);
		assert.deepEqual(readProfiles(agentDir).profiles, [{ id: made.id, name: "Work (GLM)", provider: "zai", model: "glm-5.3", thinking: null, classifier: null }]);
		assert.ok((await removeProfile(agentDir, made.id)).ok);
		const again = await addProfile(agentDir, { name: "Work", provider: "anthropic" });
		assert.ok(again.ok && again.id !== made.id);
		assert.deepEqual(await updateProfile(agentDir, made.id, { name: "x", provider: "zai" }), { ok: false, refused: "unknownProfile" });
	});

	it("take bounded fields alone: a name, a provider, a model, a level and a classifier of their shapes", async () => {
		const agentDir = agentDirectory();
		for (const fields of [
			{ name: "", provider: "anthropic" },
			{ name: " padded", provider: "anthropic" },
			{ name: "x".repeat(MAX_NAME + 1), provider: "anthropic" },
			{ name: "a\nb", provider: "anthropic" },
			{ name: "ok", provider: "" },
			{ name: "ok", provider: "has space" },
			{ name: "ok", provider: "anthropic", model: "" },
			{ name: "ok", provider: "anthropic", model: "x".repeat(257) },
			{ name: "ok", provider: "anthropic", thinking: "extreme" },
			{ name: "ok", provider: "anthropic", classifier: "no-slash" },
			{ name: "ok", provider: "anthropic", classifier: "/model" },
		]) assert.deepEqual(await addProfile(agentDir, fields as never), { ok: false, refused: "badFields" }, JSON.stringify(fields));
		assert.equal(existsSync(profilesFileOf(agentDir)), false);
		assert.ok((await addProfile(agentDir, { name: "x".repeat(MAX_NAME), provider: "openrouter", model: "~anthropic/claude-sonnet-latest", thinking: "max", classifier: "openrouter/anthropic/claude-sonnet-5.5" })).ok);
		assert.deepEqual(await addProfile(agentDir, { name: "x".repeat(MAX_NAME), provider: "zai" }), { ok: false, refused: "nameTaken" });
	});

	it(`are ${MAX_PROFILES} at most`, async () => {
		const agentDir = agentDirectory();
		const profiles = Array.from({ length: MAX_PROFILES }, (_, n) => ({ id: `pr_${String(n).padStart(22, "0")}`, name: `p${n}`, provider: "anthropic", model: null, thinking: null, classifier: null }));
		mkdirSync(path.dirname(profilesFileOf(agentDir)), { recursive: true });
		writeFileSync(profilesFileOf(agentDir), JSON.stringify({ version: 1, profiles, default: profiles[3].id }));
		assert.equal(readProfiles(agentDir).profiles.length, MAX_PROFILES);
		assert.equal(readProfiles(agentDir).defaultId, profiles[3].id);
		assert.deepEqual(await addProfile(agentDir, { name: "one more", provider: "zai" }), { ok: false, refused: "tooMany" });
	});

	it("drop an entry not of its shape, count it, and keep no field they do not know", async () => {
		const agentDir = agentDirectory();
		const file = profilesFileOf(agentDir);
		mkdirSync(path.dirname(file), { recursive: true });
		const good = { id: "pr_AAAAAAAAAAAAAAAAAAAAAA", name: "Good", provider: "anthropic", model: null, thinking: "low", classifier: null, extra: "dropped" };
		writeFileSync(file, JSON.stringify({ version: 1, profiles: [good, { ...good, name: "Same id" }, { id: "bad", name: "x", provider: "anthropic" }, { ...good, id: "pr_BBBBBBBBBBBBBBBBBBBBBB", thinking: "huge" }, "text"], default: "pr_gone_gone_gone_gone_g", other: true }));
		const read = readProfiles(agentDir);
		assert.deepEqual(read.profiles, [{ id: good.id, name: "Good", provider: "anthropic", model: null, thinking: "low", classifier: null }]);
		// A default that names no profile falls to the first.
		assert.equal(read.defaultId, good.id);
		assert.deepEqual(read.notices, [{ kind: "dropped", count: 4 }]);
		assert.ok((await addProfile(agentDir, { name: "New", provider: "zai" })).ok);
		const written = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
		assert.deepEqual(Object.keys(written), ["version", "profiles", "default"]);
		assert.deepEqual(Object.keys((written.profiles as object[])[0]), ["id", "name", "provider", "model", "thinking", "classifier"]);
		assert.equal(statSync(file).mode & 0o777, 0o600);
	});

	it("set aside a file that is no JSON or not of the schema, at the first change and not before", async () => {
		for (const [what, text] of [["no JSON", "{ not json"], ["not the schema", '{"profiles": "x"}']]) {
			const agentDir = agentDirectory();
			const file = profilesFileOf(agentDir);
			mkdirSync(path.dirname(file), { recursive: true });
			writeFileSync(file, text);
			const read = readProfiles(agentDir);
			assert.deepEqual([read.profiles, read.writable], [[], true], what);
			assert.deepEqual(readdirSync(path.dirname(file)), ["profiles.json"], what);
			assert.ok((await addProfile(agentDir, { name: "A", provider: "anthropic", }, )).ok, what);
			const names = readdirSync(path.dirname(file)).sort();
			assert.equal(names.length, 2, what);
			const aside = names.find((name) => name.startsWith("profiles.json.illisible-"));
			assert.ok(aside !== undefined, `${what}: ${names.join(", ")}`);
			assert.equal(readFileSync(path.join(path.dirname(file), aside), "utf8"), text, what);
			assert.equal(readProfiles(agentDir).profiles.length, 1, what);
		}
	});

	it("are never written over a file of a newer version, nor over what cannot be read: a link in its place", async () => {
		const agentDir = agentDirectory();
		const file = profilesFileOf(agentDir);
		mkdirSync(path.dirname(file), { recursive: true });
		const newer = JSON.stringify({ version: 2, profiles: [{ id: "pr_AAAAAAAAAAAAAAAAAAAAAA", name: "Kept", provider: "anthropic" }], default: null, more: 1 });
		writeFileSync(file, newer);
		const read = readProfiles(agentDir);
		assert.deepEqual([read.profiles.map((profile) => profile.name), read.writable, read.notices], [["Kept"], false, [{ kind: "newer", version: 2 }]]);
		assert.deepEqual(await addProfile(agentDir, { name: "B", provider: "zai" }), { ok: false, refused: "newer" });
		assert.equal(readFileSync(file, "utf8"), newer);

		const linked = agentDirectory();
		const target = path.join(path.dirname(linked), "elsewhere.json");
		const elsewhere = JSON.stringify({ version: 1, profiles: [], default: null });
		writeFileSync(target, elsewhere);
		mkdirSync(path.join(linked, "sepia"));
		symlinkSync(target, profilesFileOf(linked));
		assert.deepEqual(readProfiles(linked), { profiles: [], defaultId: null, writable: false, notices: [{ kind: "unreadable", problem: "not a regular file" }] });
		assert.deepEqual(await addProfile(linked, { name: "B", provider: "zai" }), { ok: false, refused: "unreadable" });
		assert.equal(readFileSync(target, "utf8"), elsewhere);
	});

	it("lose nothing when several writers add profiles at once", { timeout: 180_000 }, async () => {
		const agentDir = agentDirectory();
		const runs = ["a", "b", "c"].map((prefix) => {
			const child = spawn(process.execPath, [WRITER, "profiles", agentDir, prefix, "15"], { stdio: ["ignore", "pipe", "pipe"] });
			let err = "";
			child.stderr.on("data", (chunk) => { err += chunk; });
			return new Promise<void>((resolve, reject) => {
				const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("a writer did not end")); }, 120_000);
				child.on("close", (status) => { clearTimeout(timer); status === 0 ? resolve() : reject(new Error(`${status}: ${err}`)); });
			});
		});
		await new Promise((resolve) => setTimeout(resolve, 300));
		writeFileSync(path.join(agentDir, "go"), "");
		await Promise.all(runs);
		const read = readProfiles(agentDir);
		assert.equal(read.profiles.length, 45);
		assert.equal(new Set(read.profiles.map((profile) => profile.id)).size, 45);
		assert.ok(read.defaultId !== null);
	});
});
