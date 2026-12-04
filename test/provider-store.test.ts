/**
 * The one writer of a provider (`extensions/shared/provider-store.ts`): models.json changed under a
 * lock and only where it is changed, auth.json written as pi writes it, a key stored so that pi
 * reads it back as typed, and what happens when one write is made and the other cannot be.
 * Writers run at once as processes of their own (`test/fixtures/concurrent-writer.ts`), against
 * each other and against pi 1.5.2's own `AuthStorage`.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { parsedAsPi } from "../extensions/permissions/json-file.ts";
import { LockHeld, takePiLock } from "../extensions/shared/pi-lock.ts";
import { literalKey, type ProviderDefinition, readModels, removeProvider, type Revision, saveProvider, sendsASubscriptionTokenElsewhere } from "../extensions/shared/provider-store.ts";

const PI = new URL("../node_modules/@earendil-works/pi-coding-agent/dist/", import.meta.url);
const { resolveConfigValue } = (await import(new URL("core/resolve-config-value.js", PI).href)) as { resolveConfigValue(config: string, env?: Record<string, string>): string | undefined };
const { AuthStorage } = (await import(new URL("core/auth-storage.js", PI).href)) as {
	AuthStorage: { create(file: string): { read(provider: string): Promise<{ type: string; key?: string } | undefined>; modify(provider: string, change: () => Promise<unknown>): Promise<unknown> } };
};
const WRITER = new URL("./fixtures/concurrent-writer.ts", import.meta.url).pathname;

function agentDirectory(): string {
	const root = mkdtempSync(path.join(os.tmpdir(), "sepia-provider-store-"));
	const agentDir = path.join(root, "agent");
	mkdirSync(agentDir);
	return agentDir;
}

const definition = (overrides: Partial<ProviderDefinition> = {}): ProviderDefinition => ({
	name: "Local",
	baseUrl: "http://127.0.0.1:9/v1",
	api: "openai-completions",
	key: "none",
	models: [{ id: "m", reasoning: false, images: false, contextWindow: 1000 }],
	...overrides,
});

function revisionOf(agentDir: string): Revision {
	const read = readModels(agentDir);
	assert.ok(!("refused" in read), "models.json reads");
	return read.revision;
}

/** Runs writers of the fixture at once and gives what each printed. */
async function writersAtOnce(agentDir: string, writers: { kind: string; prefix: string; count: number }[]): Promise<{ written: number; conflicts: number }[]> {
	const runs = writers.map(({ kind, prefix, count }) => {
		const child = spawn(process.execPath, [WRITER, kind, agentDir, prefix, String(count)], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env } });
		let out = "";
		let err = "";
		child.stdout.on("data", (chunk) => { out += chunk; });
		child.stderr.on("data", (chunk) => { err += chunk; });
		return new Promise<{ written: number; conflicts: number }>((resolve, reject) => {
			const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`a writer did not end: ${err}`)); }, 120_000);
			child.on("close", (status) => {
				clearTimeout(timer);
				if (status !== 0) reject(new Error(`writer ${kind} ended with ${status}: ${err}`));
				else resolve(JSON.parse(out.trim().split("\n").pop() ?? "null"));
			});
		});
	});
	// Every writer waits for this file before its first write.
	await new Promise((resolve) => setTimeout(resolve, 300));
	writeFileSync(path.join(agentDir, "go"), "");
	return Promise.all(runs);
}

describe("a key stored by the writer", () => {
	const ADVERSARIAL = ["$HOME", "${HOME}", "${X}", "$X", "!echo pwned", "!", "$!", "$$", "key$", "$", "!$HOME$", "a$b${c}!d", "sk-$(id)", "plain-key-123"];

	it("is escaped so that pi's own resolution reads it back as typed, whatever it holds", () => {
		const env = { X: "from-the-environment", HOME: "/home/someone" };
		for (const key of ADVERSARIAL) assert.equal(resolveConfigValue(literalKey(key), env), key, key);
	});

	it("is read back as typed through pi's AuthStorage, as a key of type api_key", async () => {
		const agentDir = agentDirectory();
		for (const [n, key] of ADVERSARIAL.entries()) {
			const saved = await saveProvider(agentDir, { id: `p${n}`, expected: revisionOf(agentDir), credential: key });
			assert.deepEqual(saved, { ok: true, replaced: false, revision: "missing", warnings: [] }, key);
		}
		const storage = AuthStorage.create(path.join(agentDir, "auth.json"));
		for (const [n, key] of ADVERSARIAL.entries()) assert.deepEqual(await storage.read(`p${n}`), { type: "api_key", key }, key);
		assert.equal(statSync(path.join(agentDir, "auth.json")).mode & 0o777, 0o600);
		assert.equal(existsSync(path.join(agentDir, "models.json")), false);
	});

	it("is refused when it is empty, holds a line break or another control character, or is too long", async () => {
		const agentDir = agentDirectory();
		for (const key of ["", "a\nb", "a\u0000b", "x".repeat(16 * 1024 + 1)]) {
			assert.deepEqual(await saveProvider(agentDir, { id: "p", expected: "missing", credential: key }), { ok: false, refused: "badKey" });
		}
		assert.equal(existsSync(path.join(agentDir, "auth.json")), false);
	});

	it("holding a subscription token, is said to go to an address that is not Anthropic's, and is written all the same", async () => {
		const token = "sk-ant-oat01-abcdef";
		assert.equal(sendsASubscriptionTokenElsewhere(token, "anthropic", undefined), false);
		assert.equal(sendsASubscriptionTokenElsewhere(token, "anthropic", "https://api.anthropic.com"), false);
		assert.equal(sendsASubscriptionTokenElsewhere(token, "anthropic", "https://api.anthropic.com/v1"), false);
		assert.equal(sendsASubscriptionTokenElsewhere(token, "gateway", "https://gateway.example.com/v1"), true);
		assert.equal(sendsASubscriptionTokenElsewhere(token, "zai", undefined), true);
		assert.equal(sendsASubscriptionTokenElsewhere(token, "gateway", "https://api.anthropic.com.example.com"), true);
		assert.equal(sendsASubscriptionTokenElsewhere("sk-ant-api03-x", "gateway", "https://gateway.example.com/v1"), false);
		const agentDir = agentDirectory();
		const elsewhere = await saveProvider(agentDir, { id: "gateway", expected: "missing", credential: token, definition: definition({ api: "anthropic-messages", baseUrl: "https://gateway.example.com/v1", key: "stored" }) });
		assert.ok(elsewhere.ok && elsewhere.warnings.includes("subscriptionToken"), JSON.stringify(elsewhere));
		const anthropic = await saveProvider(agentDir, { id: "anthropic", expected: revisionOf(agentDir), credential: token });
		assert.ok(anthropic.ok && anthropic.warnings.length === 0, JSON.stringify(anthropic));
		// A key for a provider models.json defines already is judged by that provider's address.
		const again = await saveProvider(agentDir, { id: "gateway", expected: revisionOf(agentDir), credential: token });
		assert.ok(again.ok && again.warnings.includes("subscriptionToken"), JSON.stringify(again));
		assert.deepEqual(await AuthStorage.create(path.join(agentDir, "auth.json")).read("gateway"), { type: "api_key", key: token });
	});

	it("comes with a definition that takes its key from auth.json, or is refused", async () => {
		const agentDir = agentDirectory();
		const refused = await saveProvider(agentDir, { id: "local", expected: "missing", credential: "k", definition: definition({ key: { env: "LOCAL_KEY" } }) });
		assert.deepEqual(refused, { ok: false, refused: "keySource" });
		assert.equal(existsSync(path.join(agentDir, "models.json")), false);
		assert.equal(existsSync(path.join(agentDir, "auth.json")), false);
	});
});

describe("models.json changed by the writer", () => {
	// Four spaces, a mark at the start, members in an order of the user's, a field the writer does not know, a comma before a closing bracket.
	const KEEP = `{\n        "baseUrl": "http://keep.example/v1",\n        "models": [ { "id": "m" } ],\n        "api": "openai-completions",\n        "apiKey": "none"\n    }`;
	const LAST = `{ "baseUrl": "http://last.example/v1", "api": "openai-completions", "apiKey": "none", "models": [{"id": "x"}] }`;
	const ORIGINAL = `\ufeff{\n    "note": "mine",\n    "providers": {\n        "keep": ${KEEP},\n        "change": { "baseUrl": "http://old.example/v1", "api": "openai-completions", "models": [] },\n        "last": ${LAST},\n    },\n    "$schema": "https://pi.dev/schemas/models.schema.json"\n}\n`;

	it("keeps every provider it does not touch byte for byte, and the rest of the file too", async () => {
		const agentDir = agentDirectory();
		const file = path.join(agentDir, "models.json");
		writeFileSync(file, ORIGINAL);
		let saved = await saveProvider(agentDir, { id: "change", expected: revisionOf(agentDir), definition: definition({ name: "Changed" }) });
		assert.ok(saved.ok && saved.replaced, JSON.stringify(saved));
		saved = await saveProvider(agentDir, { id: "added", expected: revisionOf(agentDir), definition: definition({ name: "Added", key: { env: "ADDED_KEY" } }) });
		assert.ok(saved.ok && !saved.replaced, JSON.stringify(saved));
		let text = readFileSync(file, "utf8");
		assert.ok(text.startsWith("\ufeff{\n    \"note\": \"mine\",\n    \"providers\": {\n"), text);
		assert.ok(text.includes(`"keep": ${KEEP},\n`), text);
		assert.ok(text.includes(`"last": ${LAST},`), text);
		assert.ok(text.endsWith("    },\n    \"$schema\": \"https://pi.dev/schemas/models.schema.json\"\n}\n"), text);
		const value = parsedAsPi(text, true) as { note: string; providers: Record<string, Record<string, unknown>> };
		assert.equal(value.note, "mine");
		assert.deepEqual(Object.keys(value.providers), ["keep", "change", "last", "added"]);
		assert.deepEqual(value.providers.change, { name: "Changed", baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "none", models: [{ id: "m", reasoning: false, input: ["text"], contextWindow: 1000 }] });
		assert.equal(value.providers.added.apiKey, "$ADDED_KEY");
		const removed = await removeProvider(agentDir, { id: "change", expected: revisionOf(agentDir) });
		assert.ok(removed.ok, JSON.stringify(removed));
		text = readFileSync(file, "utf8");
		assert.ok(text.includes(`"keep": ${KEEP},\n        "last": ${LAST},`), text);
		assert.deepEqual(Object.keys((parsedAsPi(text, true) as { providers: object }).providers), ["keep", "last", "added"]);
		for (const id of ["added", "last"]) assert.ok((await removeProvider(agentDir, { id, expected: revisionOf(agentDir) })).ok, id);
		text = readFileSync(file, "utf8");
		assert.ok(text.includes(`"keep": ${KEEP}\n    }`), text);
		assert.deepEqual(parsedAsPi(text, true), { note: "mine", providers: { keep: parsedAsPi(KEEP) }, $schema: "https://pi.dev/schemas/models.schema.json" });
		assert.equal(statSync(file).mode & 0o777, 0o600);
	});

	it("is made with its schema where there is none, and given a providers member where it has none", async () => {
		const agentDir = agentDirectory();
		assert.ok((await saveProvider(agentDir, { id: "first", expected: "missing", definition: definition() })).ok);
		assert.deepEqual(Object.keys(parsedAsPi(readFileSync(path.join(agentDir, "models.json"), "utf8")) as object), ["$schema", "providers"]);
		const other = agentDirectory();
		writeFileSync(path.join(other, "models.json"), '{"note": 1}');
		assert.ok((await saveProvider(other, { id: "first", expected: revisionOf(other), definition: definition() })).ok);
		const text = readFileSync(path.join(other, "models.json"), "utf8");
		assert.ok(text.startsWith('{"note": 1,'), text);
		assert.deepEqual(Object.keys((parsedAsPi(text) as { providers: object }).providers), ["first"]);
	});

	it("is not written when it changed since it was read: the change made meanwhile stays", async () => {
		const agentDir = agentDirectory();
		const file = path.join(agentDir, "models.json");
		writeFileSync(file, '{"providers": {}}');
		const read = revisionOf(agentDir);
		const meanwhile = '{"providers": {"theirs": {"baseUrl": "http://t/v1", "api": "openai-completions", "models": [{"id": "t"}]}}}';
		writeFileSync(file, meanwhile);
		assert.deepEqual(await saveProvider(agentDir, { id: "mine", expected: read, definition: definition() }), { ok: false, refused: "conflict" });
		assert.deepEqual(await removeProvider(agentDir, { id: "theirs", expected: read }), { ok: false, refused: "conflict" });
		assert.equal(readFileSync(file, "utf8"), meanwhile);
		// Read before it was there, written once it is: a conflict too.
		const missing = agentDirectory();
		writeFileSync(path.join(missing, "models.json"), "{}");
		assert.deepEqual(await saveProvider(missing, { id: "mine", expected: "missing", definition: definition() }), { ok: false, refused: "conflict" });
	});

	it("is not written when it holds comments, and not written when pi cannot read it", async () => {
		const agentDir = agentDirectory();
		const file = path.join(agentDir, "models.json");
		const commented = '// mine\n{"providers": {"a": {"baseUrl": "http://a/v1", "api": "openai-completions", "models": [{"id": "a"}]}}}\n';
		writeFileSync(file, commented);
		assert.deepEqual(await saveProvider(agentDir, { id: "b", expected: revisionOf(agentDir), definition: definition() }), { ok: false, refused: "comments" });
		assert.deepEqual(await removeProvider(agentDir, { id: "a", expected: revisionOf(agentDir) }), { ok: false, refused: "comments" });
		assert.equal(readFileSync(file, "utf8"), commented);
		writeFileSync(file, '{ "providers": { "x": { "apiKey": sk-FAKE } } }');
		assert.deepEqual(readModels(agentDir), { refused: "unreadable" });
		assert.deepEqual(await saveProvider(agentDir, { id: "b", expected: "missing", definition: definition() }), { ok: false, refused: "unreadable" });
	});

	it("takes a definition of its shape alone", async () => {
		const agentDir = agentDirectory();
		for (const wrong of [
			definition({ baseUrl: "https://user:pass@example.com/v1" }),
			definition({ baseUrl: "https://example.com/v1?key=x" }),
			definition({ baseUrl: "ftp://example.com" }),
			definition({ name: "" }),
			definition({ api: "other" as never }),
			definition({ key: { env: "lower-case" } }),
			definition({ models: [] }),
			definition({ models: [{ id: "m", reasoning: false, images: false, contextWindow: 1000 }, { id: "m", reasoning: false, images: false, contextWindow: 1000 }] }),
			definition({ models: [{ id: "m\n", reasoning: false, images: false, contextWindow: 1000 }] }),
			definition({ models: [{ id: "m", reasoning: false, images: false, contextWindow: 0 }] }),
		]) assert.deepEqual(await saveProvider(agentDir, { id: "p", expected: "missing", definition: wrong }), { ok: false, refused: "badDefinition" }, JSON.stringify(wrong));
		assert.deepEqual(await saveProvider(agentDir, { id: "Not Valid", expected: "missing", definition: definition() }), { ok: false, refused: "badId" });
		assert.equal(existsSync(path.join(agentDir, "models.json")), false);
	});

	it("replaces the file a link named models.json leads to, and leaves the link", async () => {
		const agentDir = agentDirectory();
		const real = path.join(path.dirname(agentDir), "dotfiles-models.json");
		writeFileSync(real, "{}");
		const { symlinkSync, lstatSync } = await import("node:fs");
		symlinkSync(real, path.join(agentDir, "models.json"));
		assert.ok((await saveProvider(agentDir, { id: "p", expected: revisionOf(agentDir), definition: definition() })).ok);
		assert.ok(lstatSync(path.join(agentDir, "models.json")).isSymbolicLink());
		assert.deepEqual(Object.keys((parsedAsPi(readFileSync(real, "utf8")) as { providers: object }).providers), ["p"]);
	});
});

describe("a definition and its key, when the key cannot be written", () => {
	it("leaves models.json as it was read, and says why", async () => {
		const agentDir = agentDirectory();
		const file = path.join(agentDir, "models.json");
		const original = '{"providers": {"other": {"baseUrl": "http://o/v1", "api": "openai-completions", "models": [{"id": "o"}]}}}';
		writeFileSync(file, original);
		const auth = path.join(agentDir, "auth.json");
		writeFileSync(auth, "{}", { mode: 0o600 });
		chmodSync(auth, 0o400);
		try {
			const saved = await saveProvider(agentDir, { id: "p", expected: revisionOf(agentDir), credential: "secret-key", definition: definition({ key: "stored" }) });
			assert.deepEqual(saved, { ok: false, refused: "writeFailed" });
			assert.equal(readFileSync(file, "utf8"), original);
			// Where there was no file, there is none again.
			const fresh = agentDirectory();
			writeFileSync(path.join(fresh, "auth.json"), "{}", { mode: 0o400 });
			assert.deepEqual(await saveProvider(fresh, { id: "p", expected: "missing", credential: "secret-key", definition: definition({ key: "stored" }) }), { ok: false, refused: "writeFailed" });
			assert.equal(existsSync(path.join(fresh, "models.json")), false);
		} finally {
			chmodSync(auth, 0o600);
		}
		assert.equal(readFileSync(auth, "utf8"), "{}");
	});

	it("takes the key out first when a provider is removed with it: a key that cannot be taken out leaves the definition", async () => {
		const agentDir = agentDirectory();
		assert.ok((await saveProvider(agentDir, { id: "p", expected: "missing", credential: "secret-key", definition: definition({ key: "stored" }) })).ok);
		const auth = path.join(agentDir, "auth.json");
		chmodSync(auth, 0o400);
		try {
			assert.deepEqual(await removeProvider(agentDir, { id: "p", expected: revisionOf(agentDir), credential: true }), { ok: false, refused: "writeFailed" });
			assert.ok("p" in ((readModels(agentDir) as { content: { providers: object } }).content.providers));
		} finally {
			chmodSync(auth, 0o600);
		}
		assert.ok((await removeProvider(agentDir, { id: "p", expected: revisionOf(agentDir), credential: true })).ok);
		assert.equal(await AuthStorage.create(auth).read("p"), undefined);
	});
});

describe("the lock of a file of the agent directory", () => {
	it("is the folder pi's own lock makes, beside the real path: a holder is waited for, a stale one taken", async () => {
		const agentDir = agentDirectory();
		const file = path.join(agentDir, "auth.json");
		writeFileSync(file, "{}");
		const held = await takePiLock(file);
		assert.ok(statSync(`${file}.lock`).isDirectory());
		await assert.rejects(takePiLock(file, { waitMs: 200 }), LockHeld);
		held.release();
		assert.equal(existsSync(`${file}.lock`), false);
		// A lock folder left by a holder that is gone: older than the stale bound.
		mkdirSync(`${file}.lock`);
		const old = new Date(Date.now() - 31_000);
		utimesSync(`${file}.lock`, old, old);
		const taken = await takePiLock(file, { waitMs: 200 });
		taken.release();
	});

	it("keeps two writers of the module from losing each other's providers", { timeout: 180_000 }, async () => {
		const agentDir = agentDirectory();
		const results = await writersAtOnce(agentDir, [
			{ kind: "models", prefix: "a", count: 20 },
			{ kind: "models", prefix: "b", count: 20 },
			{ kind: "models", prefix: "c", count: 20 },
		]);
		const read = readModels(agentDir);
		assert.ok(!("refused" in read));
		assert.equal(Object.keys(read.content.providers ?? {}).length, 60, JSON.stringify(results));
	});

	it("keeps the module and pi's own AuthStorage from losing each other's keys", { timeout: 180_000 }, async () => {
		const agentDir = agentDirectory();
		const auth = path.join(agentDir, "auth.json");
		const heldStorage = AuthStorage.create(auth);
		const expected = revisionOf(agentDir);
		let entered!: () => void;
		let release!: () => void;
		const inside = new Promise<void>((resolve) => { entered = resolve; });
		const continuePi = new Promise<void>((resolve) => { release = resolve; });
		// Hold pi after its read, so an unlocked writer cannot pass just because the
		// scheduler ran the competing processes one after another.
		const piWrite = heldStorage.modify("held-pi", async () => {
			entered();
			await continuePi;
			return { type: "api_key", key: "key-held-pi" };
		});
		let ourWrite: ReturnType<typeof saveProvider> | undefined;
		try {
			await Promise.race([inside, piWrite.then(() => { throw new Error("pi finished before entering its held write"); })]);
			ourWrite = saveProvider(agentDir, { id: "held-module", expected, credential: "key-held-module" });
			void ourWrite.catch(() => {}); // Observe an early rejection until the join below.
			// Run the module's queued work while pi still owns the file's real lock.
			await new Promise<void>((resolve) => setImmediate(resolve));
			assert.deepEqual(JSON.parse(readFileSync(auth, "utf8")), {}, "the module must not write while pi holds auth.json");
		} finally {
			release();
			await Promise.allSettled([piWrite, ...(ourWrite === undefined ? [] : [ourWrite])]);
		}
		await piWrite;
		assert.ok(ourWrite);
		assert.equal((await ourWrite).ok, true);
		const afterHeldWrite = AuthStorage.create(auth);
		assert.deepEqual(await afterHeldWrite.read("held-pi"), { type: "api_key", key: "key-held-pi" });
		assert.deepEqual(await afterHeldWrite.read("held-module"), { type: "api_key", key: "key-held-module" });
		await writersAtOnce(agentDir, [
			{ kind: "credential", prefix: "ours", count: 30 },
			{ kind: "pi-auth", prefix: "pis", count: 30 },
			{ kind: "credential", prefix: "more", count: 30 },
		]);
		const storage = AuthStorage.create(path.join(agentDir, "auth.json"));
		for (const prefix of ["ours", "pis", "more"]) {
			for (let n = 0; n < 30; n++) assert.deepEqual(await storage.read(`${prefix}${n}`), { type: "api_key", key: `key-${prefix}${n}` }, `${prefix}${n}`);
		}
	});
});
