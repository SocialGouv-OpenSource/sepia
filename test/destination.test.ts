/**
 * Where a request for a provider may go (`extensions/shared/destination.ts`) and the discovery of
 * an endpoint's models through it (`extensions/shared/discovery.ts`): the addresses refused in
 * every spelling the URL parser reads, a name resolved once and the request sent to that address,
 * no redirect followed, bounds of bytes and time, and what is said of an answer that echoes a key.
 * Every server is the test's own, on the loopback; a name is resolved by a resolver of the test's.
 */
import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { addressKind, destinationOf, pinnedRequest, type Resolver } from "../extensions/shared/destination.ts";
import { discoverModels, holdsAPartOf, modelsOf } from "../extensions/shared/discovery.ts";
import { MOST_MODELS } from "../extensions/shared/provider-store.ts";

/** What an address the user types is, by the host the URL parser makes of it. */
const kindOfUrl = (address: string) => addressKind(new URL(address).hostname);

/** A server of the test's own on the loopback, and what it was asked. */
async function serving(answer: (url: string, headers: IncomingHttpHeaders, response: import("node:http").ServerResponse) => void): Promise<{ server: Server; port: number; asked: { url: string; headers: IncomingHttpHeaders }[] }> {
	const asked: { url: string; headers: IncomingHttpHeaders }[] = [];
	const server = createServer((request, response) => {
		asked.push({ url: request.url ?? "", headers: request.headers });
		answer(request.url ?? "", request.headers, response);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return { server, port: (server.address() as AddressInfo).port, asked };
}

/** A resolver that gives each name its addresses, one list per call in turn (the last list again past them), and counts its calls. */
function resolverOf(names: Record<string, string[][]>): Resolver & { calls: string[] } {
	const calls: string[] = [];
	const resolve = (async (hostname: string) => {
		calls.push(hostname);
		const lists = names[hostname];
		if (lists === undefined) throw Object.assign(new Error(`no ${hostname}`), { code: "ENOTFOUND" });
		const list = lists[Math.min(calls.filter((name) => name === hostname).length - 1, lists.length - 1)];
		return list.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
	}) as Resolver & { calls: string[] };
	resolve.calls = calls;
	return resolve;
}

describe("the destination of a request for a provider", () => {
	it("refuses link-local and metadata addresses, unspecified, multicast and broadcast, in every spelling the URL parser reads, IPv6 forms carrying one included", () => {
		const refused = [
			"http://169.254.169.254/", "http://2852039166/", "http://0xa9.0xfe.0xa9.0xfe/", "http://0251.0376.0251.0376/", "http://0xa9fea9fe/", "http://169.254.169.254./", "http://169.254.1/",
			"http://[::ffff:169.254.169.254]/", "http://[::ffff:a9fe:a9fe]/", "http://[0:0:0:0:0:ffff:169.254.169.254]/", "http://[::169.254.169.254]/", "http://[64:ff9b::a9fe:a9fe]/",
			"http://[64:ff9b:1::a9fe:a9fe]/", "http://[2002:a9fe:a9fe::1]/", "http://[2001:0:1:2:3:4:5601:5601]/", "http://[fe80::1]/", "http://[FE80::abcd]/", "http://[fd00:ec2::254]/",
			"http://100.100.100.200/", "http://0.0.0.0/", "http://0/", "http://[::]/", "http://224.0.0.1/", "http://255.255.255.255/", "http://[ff02::1]/", "http://192.0.0.192/",
		];
		for (const address of refused) assert.equal(kindOfUrl(address), "refused", address);
	});

	it("allows the machine and the LAN on purpose, and tells them from the rest", () => {
		const kinds: [string, string][] = [
			["http://127.0.0.1:4000/v1", "loopback"], ["http://127.1/", "loopback"], ["http://0x7f000001/", "loopback"], ["http://2130706433/", "loopback"], ["http://0177.0.0.1/", "loopback"],
			["http://[::1]/", "loopback"], ["http://[::ffff:127.0.0.1]/", "loopback"],
			["http://10.0.0.5/", "private"], ["http://172.16.0.1/", "private"], ["http://192.168.1.20:11434/v1", "private"], ["http://100.64.0.1/", "private"], ["http://[fd12:3456::1]/", "private"], ["http://[::ffff:192.168.1.20]/", "private"],
			["https://8.8.8.8/", "public"], ["https://[2001:4860::8888]/", "public"], ["http://172.32.0.1/", "public"], ["https://203.0.113.5/", "public"],
		];
		for (const [address, kind] of kinds) assert.equal(kindOfUrl(address), kind, address);
		assert.equal(addressKind("api.example.test"), undefined);
	});

	it("judges every address a name resolves to, refusing one that has a refused address among allowed ones, and one that does not resolve", async () => {
		const resolve = resolverOf({ "mixed.test": [["127.0.0.1", "169.254.169.254"]], "local.test": [["192.168.1.20", "fd12::1"]], "far.test": [["203.0.113.5", "10.0.0.1"]] });
		assert.deepEqual(await destinationOf("http://mixed.test/v1", resolve), { refused: "forbidden" });
		assert.deepEqual(await destinationOf("http://nowhere.test/v1", resolve), { refused: "unresolved" });
		assert.deepEqual(await destinationOf("ftp://local.test/v1", resolve), { refused: "address" });
		const local = await destinationOf("http://local.test/v1", resolve);
		assert.ok(!("refused" in local) && local.local && local.pinned.address === "192.168.1.20");
		const far = await destinationOf("http://far.test/v1", resolve);
		assert.ok(!("refused" in far) && !far.local);
	});

	it("resolves a name once and sends the request to that address, the name kept in the Host header, whatever the name resolves to afterwards", async () => {
		const { server, port, asked } = await serving((_url, _headers, response) => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "m" }] })));
		// The name resolves to the loopback when it is judged, to the metadata service each time after.
		const resolve = resolverOf({ "rebind.test": [["127.0.0.1"], ["169.254.169.254"]] });
		try {
			const found = await discoverModels({ baseUrl: `http://rebind.test:${port}/v1`, api: "openai-completions", resolve });
			assert.deepEqual(found, { models: [{ id: "m", contextWindow: null, reasoning: null, images: null }], hidden: 0, withheld: 0, tooLong: 0 });
			assert.deepEqual(resolve.calls, ["rebind.test"]);
			assert.deepEqual(asked.map((request) => [request.url, request.headers.host]), [["/v1/models", `rebind.test:${port}`]]);
		} finally { server.close(); }
	});

	it("follows no redirect, and reads an answer within its bounds of bytes and of time", async () => {
		const { server, port, asked } = await serving((url, _headers, response) => {
			if (url === "/moved/models") response.writeHead(302, { location: `http://127.0.0.1:${port}/elsewhere/models` }).end();
			else if (url === "/large/models") response.writeHead(200).end("x".repeat(5000));
			else if (url === "/slow/models") response.writeHead(200).write("{");
			else response.writeHead(200).end("{}");
		});
		const resolve = resolverOf({});
		try {
			const destination = await destinationOf(`http://127.0.0.1:${port}/`, resolve);
			assert.ok(!("refused" in destination));
			const moved = await pinnedRequest(destination, "/moved/models", {}, { timeoutMs: 5000, maxBytes: 1000 });
			assert.ok(!("failure" in moved) && moved.status === 302);
			assert.deepEqual(await pinnedRequest(destination, "/large/models", {}, { timeoutMs: 5000, maxBytes: 1000 }), { failure: "tooLarge" });
			assert.deepEqual(await pinnedRequest(destination, "/slow/models", {}, { timeoutMs: 300, maxBytes: 1000 }), { failure: "slow" });
			assert.deepEqual(asked.map((request) => request.url), ["/moved/models", "/large/models", "/slow/models"]);
			assert.deepEqual(await discoverModels({ baseUrl: `http://127.0.0.1:${port}/moved`, api: "openai-completions", resolve }), { failure: "redirect", endpoint: `http://127.0.0.1:${port}/moved/models`, location: `http://127.0.0.1:${port}/elsewhere/models` });
			assert.equal(asked.some((request) => request.url.startsWith("/elsewhere")), false);
		} finally { server.close(); server.closeAllConnections(); }
	});

	it("sends a key in clear to the machine and the LAN alone, unless the user confirmed it, and sends no key a header cannot carry", async () => {
		const resolve = resolverOf({ "far.test": [["203.0.113.5"]], "lan.test": [["127.0.0.1"]] });
		assert.deepEqual(await discoverModels({ baseUrl: "http://far.test/v1", api: "openai-completions", key: "sk-test", resolve }), { failure: "keyInClear", endpoint: "http://far.test/v1/models" });
		// Without a key, or confirmed, the request goes: nothing answers there in a namespace without network.
		const keyless = await discoverModels({ baseUrl: "http://far.test/v1", api: "openai-completions", resolve, timeoutMs: 2000 });
		assert.ok("failure" in keyless && keyless.failure !== "keyInClear", JSON.stringify(keyless));
		const confirmed = await discoverModels({ baseUrl: "http://far.test/v1", api: "openai-completions", key: "sk-test", plainKeyConfirmed: true, resolve, timeoutMs: 2000 });
		assert.ok("failure" in confirmed && confirmed.failure !== "keyInClear", JSON.stringify(confirmed));
		assert.deepEqual(await discoverModels({ baseUrl: "https://lan.test:1/v1", api: "anthropic-messages", key: "sk-a\nb", resolve }), { failure: "badKey", endpoint: "https://lan.test:1/v1/v1/models" });
		assert.deepEqual(await discoverModels({ baseUrl: "http://169.254.169.254/latest", api: "openai-completions", resolve }), { failure: "forbidden", endpoint: "http://169.254.169.254/latest/models" });
	});
});

describe("what a discovery gives of an endpoint's list", () => {
	it("gives each model with what the endpoint says of its context, reasoning and images, null where it says nothing", () => {
		const listed = modelsOf({ data: [
			{ id: "b-open", context_length: 200_000, supported_parameters: ["tools", "reasoning"], architecture: { input_modalities: ["text", "image"] } },
			{ id: "a-vllm", max_model_len: 32_768 },
			{ id: "c-router", top_provider: { context_length: 64_000 }, supported_parameters: ["tools"], architecture: { input_modalities: ["text"] } },
			{ id: "a-vllm", max_model_len: 1 },
		], models: [{ name: "models/gemini-x", inputTokenLimit: 1_000_000, thinking: true }] }, undefined);
		assert.deepEqual(listed, { models: [
			{ id: "a-vllm", contextWindow: 32_768, reasoning: null, images: null },
			{ id: "b-open", contextWindow: 200_000, reasoning: true, images: true },
			{ id: "c-router", contextWindow: 64_000, reasoning: false, images: false },
			{ id: "gemini-x", contextWindow: 1_000_000, reasoning: true, images: null },
		], hidden: 0, withheld: 0, tooLong: 0 });
	});

	it("withholds an id that holds a part of the key, and bounds the count and the length of the ids", () => {
		const key = "sk-canary-0123456789abcdef";
		assert.ok(holdsAPartOf(`model-${key.slice(5, 17)}`, key));
		assert.equal(holdsAPartOf("model-0123", key), false);
		assert.ok(holdsAPartOf("x-sk-12-y", "sk-12"));
		const echoed = modelsOf({ data: [{ id: key }, { id: `prefix-${key.slice(3, 20)}` }, { id: "kept" }, { id: "x".repeat(257) }, { id: " padded" }] }, key);
		assert.deepEqual(echoed, { models: [{ id: "kept", contextWindow: null, reasoning: null, images: null }], hidden: 0, withheld: 2, tooLong: 2 });
		const many = modelsOf({ data: Array.from({ length: MOST_MODELS + 5 }, (_, index) => ({ id: `m${String(index).padStart(5, "0")}` })) }, undefined);
		assert.equal(many.models.length, MOST_MODELS);
		assert.equal(many.hidden, 5);
	});
});
