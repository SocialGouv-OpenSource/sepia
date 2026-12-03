/**
 * The GUI server's management of providers (`gui/providers.ts`, the routes `/api/providers*`): what
 * the wizard lists without a thread, a key held for a moment behind a handle, the discovery of an
 * endpoint's models under the destination policy, the save and the removal through the one writer,
 * the live threads told to read their models again, and a canary key that no answer, stream,
 * console line or file but auth.json ever holds. Every endpoint is a server of the test's own on the
 * loopback, every name is resolved by the test, and every child is a script of the test's.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { type Resolver } from "../extensions/shared/destination.ts";
import { KEY_PART } from "../extensions/shared/discovery.ts";
import { CREDENTIAL_MS, CREDENTIAL_USES, Credentials, MOST_CREDENTIALS } from "../gui/providers.ts";
import { startGui } from "../gui/server.ts";
import { homeBeside } from "./fixtures/gui-home.ts";
import { check, CREDENTIAL_HELD, DISCOVERED, ERROR, PROVIDER_REMOVED, PROVIDER_SAVED, PROVIDERS } from "./fixtures/gui-l9a-api.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");
const providersExtension = path.join(REPO_ROOT, "extensions/providers.ts");

/**
 * A child that proves this package and, unless its mode is `nocommand`, lists the package's refresh
 * command (from another file of the package: `foreign`); at that command it says it ran (`ok`), says
 * it failed then that it ran (`error`), says it started a run (`started`), or says nothing (`silent`,
 * and `asking`, which put a question first); `exit` ends once proven. A refresh sent to a child that
 * lists none is written to its error output.
 */
const child = `import { createInterface } from 'node:readline';
const mode = process.argv[process.argv.length - 1];
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
const input = createInterface({ input: process.stdin });
input.on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') {
		const commands = [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }];
		// A command of that name from another file of the package is none of this package's refresh.
		if (mode !== 'nocommand') commands.push({ name: 'sepia-models', sourceInfo: { path: mode === 'foreign' ? ${JSON.stringify(permissions)} : ${JSON.stringify(providersExtension)} } });
		send({ type: 'response', id: request.id, success: true, data: { commands } });
		if (mode === 'asking') send({ type: 'extension_ui_request', id: 'asked', method: 'select', title: 'Pick', options: ['a', 'b'] });
		if (mode === 'exit') setTimeout(() => process.exit(0), 50);
	} else if (request.type === 'prompt' && request.message.startsWith('/sepia-models')) {
		if (mode === 'nocommand' || mode === 'foreign') process.stderr.write('MARK-refresh-sent-to-a-child-without-it\\n');
		if (mode === 'error') send({ type: 'extension_error', extensionPath: 'command:sepia-models', event: 'command', error: 'models.json could not be read' });
		if (mode !== 'silent' && mode !== 'asking') send({ type: 'response', id: request.id, command: 'prompt', success: true, data: { disposition: mode === 'started' ? 'started' : 'handled' } });
	} else send({ type: 'response', id: request.id, success: true, data: {} });
});`;

/** A server whose threads are children of the test's, each in the mode `modes` gives in turn. */
async function serverWith(options: { modes?: string[]; resolve?: Resolver; refreshMs?: number } = {}) {
	const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-providers-"));
	const env = { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" };
	const modes = [...(options.modes ?? [])];
	const gui = await startGui({ cwd: place, env, packageRoot: REPO_ROOT, resolve: options.resolve ?? (async () => { throw new Error("no name resolves here"); }), refreshMs: options.refreshMs, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", child, modes.shift() ?? "ok"] }) });
	const seen: string[] = [];
	const api = async (route: string, data: unknown = {}) => {
		const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data), signal: AbortSignal.timeout(15_000) });
		const text = await response.text();
		seen.push(text);
		return { status: response.status, body: JSON.parse(text) as Record<string, unknown> };
	};
	return { gui, place, agent: env.PI_CODING_AGENT_DIR, api, seen };
}

/** An endpoint of the test's own: `answer` by the path asked, and every request it was sent. */
async function endpoint(answer: (url: string, response: import("node:http").ServerResponse, headers: import("node:http").IncomingHttpHeaders) => void): Promise<{ server: Server; origin: string; asked: { url: string; authorization: string | undefined; host: string | undefined }[] }> {
	const asked: { url: string; authorization: string | undefined; host: string | undefined }[] = [];
	const server = createServer((request, response) => {
		asked.push({ url: request.url ?? "", authorization: request.headers.authorization, host: request.headers.host });
		answer(request.url ?? "", response, request.headers);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked };
}

const listing = (data: Record<string, unknown> = {}) => ({ data: [{ id: "small", context_length: 32_000 }, { id: "large" }], ...data });
const definition = (baseUrl: string, key: unknown = "none") => ({ name: "Local", baseUrl, api: "openai-completions", key, models: [{ id: "small", contextWindow: 32_000, reasoning: false, images: false }] });

describe("the providers the GUI lists", () => {
	it("lists models.json's providers and pi's own, with no thread, saying where a key comes from and whether one is stored, never a key, a literal one nor one an address carries", async () => {
		const { gui, agent, api } = await serverWith();
		mkdirSync(agent, { recursive: true });
		writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: {
			"by-variable": { name: "By variable", baseUrl: "https://gw.example/v1", api: "openai-completions", apiKey: "${GW_KEY}", models: [{ id: "m", contextWindow: 64_000, reasoning: true, input: ["text", "image"], cost: { input: 3, output: 15 } }] },
			literal: { baseUrl: "https://x.example/v1?key=SECRET-IN-ADDRESS", api: "openai-completions", apiKey: "sk-SECRET-LITERAL", models: [{ id: "n" }] },
			command: { baseUrl: "http://192.168.1.2:4000/v1", api: "anthropic-messages", apiKey: "!pass show SECRET-COMMAND", models: [] },
			stored: { baseUrl: "http://127.0.0.1:11434/v1", api: "openai-completions", models: [{ id: "o", contextWindow: 8000 }] },
		} }));
		writeFileSync(path.join(agent, "auth.json"), JSON.stringify({ anthropic: { type: "api_key", key: "sk-ant-SECRET-STORED" }, stored: { type: "api_key", key: "SECRET-STORED-2" } }));
		try {
			const listed = await api("providers");
			assert.equal(listed.status, 200);
			assert.deepEqual(check(PROVIDERS, listed.body), []);
			assert.doesNotMatch(JSON.stringify(listed.body), /SECRET|pass show/);
			const custom = listed.body.custom as Record<string, unknown>[];
			assert.deepEqual(custom.map((entry) => [entry.id, entry.key, entry.variable, entry.stored, entry.baseUrl]), [
				["by-variable", "env", "GW_KEY", false, "https://gw.example/v1"],
				["literal", "other", null, false, "https://x.example/v1"],
				["command", "other", null, false, "http://192.168.1.2:4000/v1"],
				["stored", "stored", null, true, "http://127.0.0.1:11434/v1"],
			]);
			// What the file states of a model, null where it states nothing: a cost it does not state is unknown, not zero.
			assert.deepEqual((custom[0].models as unknown[])[0], { id: "m", contextWindow: 64_000, reasoning: true, images: true, cost: { input: 3, output: 15, cacheRead: null, cacheWrite: null } });
			assert.deepEqual((custom[3].models as unknown[])[0], { id: "o", contextWindow: 8000, reasoning: null, images: null, cost: null });
			const builtin = listed.body.builtin as { id: string; stored: boolean }[];
			assert.deepEqual(builtin.filter((entry) => entry.stored).map((entry) => entry.id), ["anthropic"]);
			assert.ok(builtin.some((entry) => entry.id === "openai"));
			assert.deepEqual(listed.body.defaults, { contextWindow: 128_000, reasoning: false, images: false });
			assert.match(String(listed.body.revision), /^sha256:[0-9a-f]{64}$/);
		} finally { await gui.close(); }
	});
});

describe("a key the page types", () => {
	it("is posted on its own route alone, held behind a handle for a bounded number of uses and of keys, and forgotten once a save took it", async () => {
		const { server, origin, asked } = await endpoint((_url, response) => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(listing())));
		const { gui, agent, api } = await serverWith();
		try {
			// No other route takes a key: a body that holds one is no body of theirs.
			for (const [route, body] of [["providers/discover", { baseUrl: `${origin}/v1`, api: "openai-completions", key: "sk-x" }], ["providers/save", { id: "p", revision: "missing", definition: definition(`${origin}/v1`), key: "sk-x" }], ["providers/save", { id: "p", revision: "missing", definition: { ...definition(`${origin}/v1`), apiKey: "sk-x" } }], ["providers", { key: "sk-x" }]] as const) {
				const refused = await api(route, body);
				assert.equal(refused.status, 400, `${route} ${JSON.stringify(refused.body)}`);
			}
			for (const key of ["", "a\nb", "x".repeat(16 * 1024 + 1)]) assert.deepEqual((await api("providers/credential", { key })).body, { error: "credential.invalid", params: {} });
			const held = await api("providers/credential", { key: "sk-uses-0123456789" });
			assert.deepEqual(check(CREDENTIAL_HELD, held.body), []);
			assert.equal(held.body.uses, CREDENTIAL_USES);
			for (let use = 0; use < CREDENTIAL_USES; use++) {
				const found = await api("providers/discover", { baseUrl: `${origin}/v1`, api: "openai-completions", handle: held.body.handle });
				assert.equal(found.status, 200, JSON.stringify(found.body));
				assert.deepEqual(check(DISCOVERED, found.body), []);
			}
			assert.deepEqual((await api("providers/discover", { baseUrl: `${origin}/v1`, api: "openai-completions", handle: held.body.handle })).body, { error: "credential.unknown", params: {} });
			assert.deepEqual(asked.map((request) => request.authorization), Array(CREDENTIAL_USES).fill("Bearer sk-uses-0123456789"));
			// At most MOST_CREDENTIALS keys at once.
			const handles = [];
			for (let index = 0; index < MOST_CREDENTIALS; index++) handles.push((await api("providers/credential", { key: `sk-many-${index}` })).body.handle);
			assert.deepEqual(await api("providers/credential", { key: "sk-one-more" }), { status: 429, body: { error: "credential.tooMany", params: { max: MOST_CREDENTIALS } } });
			// A save takes the key, and the handle serves nothing after it.
			const revision = (await api("providers")).body.revision;
			const saved = await api("providers/save", { id: "local", revision, definition: definition(`${origin}/v1`, "stored"), handle: handles[0] });
			assert.equal(saved.status, 200, JSON.stringify(saved.body));
			assert.deepEqual(check(PROVIDER_SAVED, saved.body), []);
			assert.equal(JSON.parse(readFileSync(path.join(agent, "auth.json"), "utf8")).local.key, "sk-many-0");
			assert.deepEqual((await api("providers/discover", { baseUrl: `${origin}/v1`, api: "openai-completions", handle: handles[0] })).body, { error: "credential.unknown", params: {} });
			assert.equal((await api("providers/credential", { key: "sk-room-again" })).status, 200);
			assert.equal(gui.heldKeys, MOST_CREDENTIALS);
			await gui.close();
			assert.equal(gui.heldKeys, 0);
		} finally { await gui.close(); server.close(); }
	});

	it("is forgotten once its time is spent, and when the server stops", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
		const credentials = new Credentials();
		const kept = credentials.put("sk-time");
		assert.equal(kept.expires, Date.now() + CREDENTIAL_MS);
		t.mock.timers.tick(CREDENTIAL_MS - 1);
		assert.equal(credentials.take(kept.handle), "sk-time");
		t.mock.timers.tick(1);
		assert.throws(() => credentials.take(kept.handle), { said: { code: "credential.unknown", params: {} } });
		const other = credentials.put("sk-stop");
		credentials.clear();
		assert.equal(credentials.size, 0);
		assert.throws(() => credentials.take(other.handle), { said: { code: "credential.unknown", params: {} } });
	});
});

describe("the destination of a provider's address", () => {
	it("refuses a metadata address and a link-local one for a discovery and a save, writing nothing; reaches a name by the address it was resolved to once", async () => {
		const { server, origin, asked } = await endpoint((_url, response) => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(listing())));
		const port = new URL(origin).port;
		const calls: string[] = [];
		const resolve: Resolver = async (hostname) => {
			calls.push(hostname);
			if (hostname === "litellm.lan") return [{ address: calls.length === 1 ? "127.0.0.1" : "169.254.169.254", family: 4 }];
			if (hostname === "metadata.google.internal") return [{ address: "169.254.169.254", family: 4 }];
			throw new Error("unknown");
		};
		const { gui, agent, api } = await serverWith({ resolve });
		try {
			for (const baseUrl of ["http://169.254.169.254/latest", "http://[::ffff:169.254.169.254]/v1", "http://0xa9fea9fe/v1", "http://metadata.google.internal/v1", "http://[fe80::1]:4000/v1", "http://[fd00:ec2::254]/v1"]) {
				assert.deepEqual(await api("providers/discover", { baseUrl, api: "openai-completions" }), { status: 403, body: { error: "destination.forbidden", params: {} } }, baseUrl);
				assert.deepEqual(await api("providers/save", { id: "meta", revision: "missing", definition: definition(baseUrl) }), { status: 403, body: { error: "destination.forbidden", params: {} } }, baseUrl);
			}
			assert.deepEqual(readdirSync(agent).filter((name) => name.endsWith(".json")), []);
			assert.deepEqual(await api("providers/discover", { baseUrl: "http://nowhere.test/v1", api: "openai-completions" }), { status: 502, body: { error: "destination.unresolved", params: {} } });
			// Resolved once, to the loopback: the request goes there with the name it was typed with, whatever the name resolves to afterwards.
			calls.length = 0;
			const found = await api("providers/discover", { baseUrl: `http://litellm.lan:${port}/v1`, api: "openai-completions" });
			assert.equal(found.status, 200, JSON.stringify(found.body));
			assert.deepEqual(calls, ["litellm.lan"]);
			assert.deepEqual(asked.map((request) => request.host), [`litellm.lan:${port}`]);
		} finally { await gui.close(); server.close(); }
	});

	it("sends a key in clear beyond the machine and the LAN only once the user confirmed it, and writes an address that will carry one only so", async () => {
		const resolve: Resolver = async (hostname) => (hostname === "far.test" ? [{ address: "203.0.113.5", family: 4 }] : [{ address: "192.168.1.20", family: 4 }]);
		const { gui, agent, api } = await serverWith({ resolve });
		try {
			const { handle } = (await api("providers/credential", { key: "sk-clear-0123456789" })).body;
			assert.deepEqual(await api("providers/discover", { baseUrl: "http://far.test/v1", api: "openai-completions", handle }), { status: 428, body: { error: "destination.keyInClear", params: {} } });
			// Confirmed, it is asked: nothing answers in a namespace without network.
			const confirmed = await api("providers/discover", { baseUrl: "http://far.test/v1", api: "openai-completions", handle, keyInClear: true });
			assert.equal(confirmed.status, 502, JSON.stringify(confirmed.body));
			assert.equal((confirmed.body as { error: string }).error, "discovery.unreachable");
			// To the LAN, a key goes in clear unasked; with no key, any address that is allowed.
			assert.notEqual((await api("providers/discover", { baseUrl: "http://lan.test:1/v1", api: "openai-completions", handle })).status, 428);
			const revision = (await api("providers")).body.revision;
			assert.deepEqual(await api("providers/save", { id: "far", revision, definition: definition("http://far.test/v1", { env: "FAR_KEY" }) }), { status: 428, body: { error: "destination.keyInClear", params: {} } });
			assert.equal((await api("providers/save", { id: "far-open", revision, definition: definition("http://far.test/v1", "none") })).status, 200);
			const now = (await api("providers")).body.revision;
			assert.equal((await api("providers/save", { id: "far", revision: now, definition: definition("http://far.test/v1", { env: "FAR_KEY" }), keyInClear: true })).status, 200);
			// A key alone, for a provider whose address models.json holds, is judged by that address.
			const later = (await api("providers")).body.revision;
			assert.deepEqual(await api("providers/save", { id: "far-open", revision: later, handle }), { status: 428, body: { error: "destination.keyInClear", params: {} } });
			assert.deepEqual(Object.keys(JSON.parse(readFileSync(path.join(agent, "models.json"), "utf8")).providers).sort(), ["far", "far-open"]);
		} finally { await gui.close(); }
	});
});

describe("a provider saved or removed from the GUI", () => {
	it("is written against the revision the page read, and every live thread is told to read its models again, a thread that did not say so said with why", async () => {
		const modes = ["ok", "error", "silent", "nocommand", "foreign", "started", "asking", "exit"];
		const { gui, agent, place, api } = await serverWith({ modes, refreshMs: 500 });
		const logged: string[] = [];
		const original = console.error;
		console.error = (...args: unknown[]) => { logged.push(args.join(" ")); };
		try {
			const threads: string[] = [];
			for (let index = 0; index < modes.length; index++) threads.push((await api("new", { path: place })).body.id as string);
			// The last thread's child has ended: no thread that ended is told anything.
			await new Promise((resolve) => setTimeout(resolve, 300));
			const listed = await api("providers");
			assert.equal(listed.body.revision, "missing");
			assert.deepEqual(await api("providers/save", { id: "Bad Id", revision: "missing", definition: definition("http://127.0.0.1:9/v1") }), { status: 400, body: { error: "providers.badId", params: {} } });
			const saved = await api("providers/save", { id: "local", revision: "missing", definition: definition("http://127.0.0.1:9/v1") });
			assert.equal(saved.status, 200, JSON.stringify(saved.body));
			const why = (number: number) => ((saved.body.threads as { unrefreshed: { id: string; why: { code: string } }[] }).unrefreshed.find((entry) => entry.id === threads[number])?.why.code);
			assert.equal((saved.body.threads as { refreshed: number }).refreshed, 1);
			assert.deepEqual(threads.map((_, index) => why(index)), [undefined, "models.refreshFailed", "models.refreshLate", "models.refreshNoCommand", "models.refreshNoCommand", "models.refreshFailed", "models.refreshLate", undefined]);
			assert.equal((saved.body.threads as { unrefreshed: unknown[] }).unrefreshed.length, 6);
			assert.deepEqual(JSON.parse(readFileSync(path.join(agent, "models.json"), "utf8")).providers.local, { name: "Local", baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "none", models: [{ id: "small", reasoning: false, input: ["text"], contextWindow: 32_000 }] });
			// A save against a revision read before is refused, and the file stays.
			assert.deepEqual(await api("providers/save", { id: "other", revision: "missing", definition: definition("http://127.0.0.1:9/v1") }), { status: 409, body: { error: "providers.conflict", params: {} } });
			assert.deepEqual(await api("providers/remove", { id: "local", revision: "missing" }), { status: 409, body: { error: "providers.conflict", params: {} } });
			const removed = await api("providers/remove", { id: "local", revision: saved.body.revision });
			assert.equal(removed.status, 200, JSON.stringify(removed.body));
			assert.deepEqual(check(PROVIDER_REMOVED, removed.body), []);
			assert.equal((removed.body.threads as { refreshed: number }).refreshed, 1);
			assert.deepEqual(JSON.parse(readFileSync(path.join(agent, "models.json"), "utf8")).providers, {});
			// The refresh command is the server's: a page cannot send it.
			assert.deepEqual(await api("command", { thread: threads[0], command: { type: "prompt", message: "/sepia-models" } }), { status: 403, body: { error: "prompt.slash", params: {}, delivery: "refused" } });
			assert.deepEqual(logged.filter((line) => line.includes("MARK-refresh")), []);
		} finally { console.error = original; await gui.close(); }
	});
});

describe("a canary key, end to end", () => {
	it("is in no answer, no stream, no console line and no file but auth.json, whatever an endpoint echoes of it in its errors, its headers and its model ids", async () => {
		const CANARY = "sk-canary-7f3e9a1c2b4d6e8f0a1b2c3d";
		const { server, origin } = await endpoint((url, response, headers) => {
			const sent = (headers.authorization ?? "").slice("Bearer ".length);
			if (url === "/echo-ids/models") response.writeHead(200, { "content-type": "application/json", "x-echo": sent }).end(JSON.stringify({ data: [{ id: sent }, { id: `model-${sent.slice(3, 25)}` }, { id: "clean" }] }));
			else if (url === "/echo-error/models") response.writeHead(401, { "www-authenticate": sent }).end(`invalid key ${sent}`);
			else if (url === "/echo-location/models") response.writeHead(302, { location: `${origin}/to/${sent}` }).end();
			else if (url === "/echo-text/models") response.writeHead(200).end(`not json ${sent}`);
			else response.writeHead(404).end(sent);
		});
		const { gui, agent, place, api, seen } = await serverWith({ modes: ["ok"] });
		const printed: string[] = [];
		const originals = { error: console.error, log: console.log, warn: console.warn };
		console.error = (...args: unknown[]) => { printed.push(args.map(String).join(" ")); };
		console.log = console.error;
		console.warn = console.error;
		const streams: string[] = [];
		const controllers: AbortController[] = [];
		const follow = async (route: string, data: unknown) => {
			const controller = new AbortController();
			controllers.push(controller);
			const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data), signal: controller.signal });
			const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
			void (async () => { try { while (true) { const chunk = await reader.read(); if (chunk.done) return; streams.push(chunk.value); } } catch { /* aborted */ } })();
		};
		try {
			await follow("attention", {});
			const thread = (await api("new", { path: place })).body.id;
			await follow("events", { thread });
			const { handle } = (await api("providers/credential", { key: CANARY })).body;
			const ids = await api("providers/discover", { baseUrl: `${origin}/echo-ids`, api: "openai-completions", handle });
			assert.deepEqual(ids.body, { models: [{ id: "clean", contextWindow: null, reasoning: null, images: null }], hidden: 0, withheld: 2, tooLong: 0 });
			assert.deepEqual(await api("providers/discover", { baseUrl: `${origin}/echo-error`, api: "openai-completions", handle }), { status: 502, body: { error: "discovery.status", params: { endpoint: `${origin}/echo-error/models`, status: 401 } } });
			assert.deepEqual(await api("providers/discover", { baseUrl: `${origin}/echo-location`, api: "openai-completions", handle }), { status: 502, body: { error: "discovery.redirect", params: { endpoint: `${origin}/echo-location/models` } } });
			assert.deepEqual(await api("providers/discover", { baseUrl: `${origin}/echo-text`, api: "openai-completions", handle }), { status: 502, body: { error: "discovery.notJson", params: { endpoint: `${origin}/echo-text/models` } } });
			for (const body of seen.slice(-3)) assert.deepEqual(check(ERROR, JSON.parse(body)), []);
			const revision = (await api("providers")).body.revision;
			const saved = await api("providers/save", { id: "canary", revision, definition: definition(`${origin}/echo-ids`, "stored"), handle });
			assert.equal(saved.status, 200, JSON.stringify(saved.body));
			assert.equal((saved.body.threads as { refreshed: number }).refreshed, 1);
			await api("providers");
			await api("command", { thread, command: { type: "get_state" } });
			await new Promise((resolve) => setTimeout(resolve, 200));
			// Every text the server gave, streamed or printed, and every file under the agent directory but auth.json.
			const files: string[] = [];
			const walk = (folder: string): void => {
				for (const entry of readdirSync(folder, { withFileTypes: true })) {
					const full = path.join(folder, entry.name);
					if (entry.isDirectory()) walk(full);
					else if (entry.isFile() && entry.name !== "auth.json") files.push(readFileSync(full, "utf8"));
				}
			};
			walk(agent);
			const everything = [...seen, ...streams, ...printed, ...files].join("\n");
			for (let at = 0; at + KEY_PART <= CANARY.length; at++) assert.ok(!everything.includes(CANARY.slice(at, at + KEY_PART)), `a part of the canary at ${at}`);
			assert.ok(seen.length > 8 && streams.join("").includes("snapshot"), "the answers and the streams were read");
			// auth.json holds it, as pi's own store keeps a key: 0600, as a key of type api_key.
			assert.deepEqual(JSON.parse(readFileSync(path.join(agent, "auth.json"), "utf8")).canary, { type: "api_key", key: CANARY });
			assert.equal(statSync(path.join(agent, "auth.json")).mode & 0o777, 0o600);
		} finally {
			for (const controller of controllers) controller.abort();
			Object.assign(console, originals);
			await gui.close();
			server.close();
		}
	});
});

describe("the refresh command of the package", () => {
	it("has pi read models.json and auth.json again, offline, and says a failure in a fixed text, never what pi says of the file", async () => {
		const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> }>();
		const pi = new Proxy({}, { get: (_target, name) => (name === "registerCommand" ? (command: string, options: { handler: (args: string, ctx: unknown) => Promise<void> }) => commands.set(command, options) : () => {}) });
		const { default: providers } = await import("../extensions/providers.ts");
		providers(pi as never);
		const refresh = commands.get("sepia-models");
		assert.ok(refresh !== undefined);
		const asked: unknown[] = [];
		const ctx = (error: string | undefined) => ({ modelRegistry: { refresh: async (options: unknown) => { asked.push(options); return { errors: new Map() }; }, getError: () => error } });
		await refresh.handler("", ctx(undefined));
		await assert.rejects(refresh.handler("", ctx('Unexpected token "sk-SECRET-IN-FILE"')), (error: Error) => error.message === "models.json could not be read");
		assert.deepEqual(asked, [{ allowNetwork: false }, { allowNetwork: false }]);
	});
});
