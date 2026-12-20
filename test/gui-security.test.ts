import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { request } from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { connect } from "node:net";
import { describe, it } from "node:test";
import { allowedRequest, CSP, KEY_HEADER } from "../gui/security.ts";
import { startGui } from "../gui/server.ts";
import { componentAsset, COMPONENT_ROUTES } from "../gui/studio-assets.ts";
import { homeBeside } from "./fixtures/gui-home.ts";

/** An environment whose home and agent directory are a folder of the test's own. */
function throwaway(): NodeJS.ProcessEnv {
	const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-security-"));
	return { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" };
}

const origin = "http://127.0.0.1:43123";
const key = "AbC-test-key";
function check(headers: Record<string, string> = {}, api = true, raw?: string[]) {
	const given = { host: "127.0.0.1:43123", origin, [KEY_HEADER]: key, ...headers };
	return allowedRequest({ headers: given, rawHeaders: raw ?? Object.entries(given).flat() }, origin, key, api);
}

describe("GUI request boundary", () => {
	it("accepts only the exact Host, Origin and case-sensitive key", () => {
		assert.equal(check(), true);
		for (const host of ["localhost:43123", "rebind.example:43123", "127.0.0.1", "127.0.0.1:43124", "127.0.0.1:43123.evil"]) assert.equal(check({ host }), false);
		for (const from of ["http://127.0.0.1:43124", "https://127.0.0.1:43123", "null", "", `${origin}/`]) assert.equal(check({ origin: from }), false);
		for (const value of ["", "wrong", key.toLowerCase(), key.toUpperCase()]) assert.equal(check({ [KEY_HEADER]: value }), false);
		assert.equal(allowedRequest({ headers: { host: "127.0.0.1:43123", origin }, rawHeaders: [] }, origin, key, true), false);
		assert.equal(allowedRequest({ headers: { host: "127.0.0.1:43123", [KEY_HEADER]: key }, rawHeaders: [] }, origin, key, true), false);
	});
	it("refuses duplicate security headers and cross-site requests", () => {
		for (const name of ["Host", "Origin", "X-Sepia-Key"]) assert.equal(check({}, true, [name, "one", name.toLowerCase(), "two"]), false);
		assert.equal(check({ "sec-fetch-site": "cross-site" }), false);
	});
	it("allows a navigation without Origin or key, but checks a supplied Origin", () => {
		assert.equal(allowedRequest({ headers: { host: "127.0.0.1:43123" }, rawHeaders: [] }, origin, key, false), true);
		assert.equal(check({ origin: "http://elsewhere" }, false), false);
		assert.match(CSP, /default-src 'none'/);
		assert.match(CSP, /frame-ancestors 'none'/);
		assert.doesNotMatch(CSP, /unsafe-|https:|data:/);
	});
	it("opens with a one-time code, traded once for the key and replaced by a new address", async () => {
		const announced: string[] = [];
		const gui = await startGui({ env: throwaway(), launch: () => { throw new Error("must not start"); }, announce: (url) => announced.push(url) });
		const trade = (code: unknown, headers: Record<string, string> = { Origin: gui.origin }, extra: Record<string, unknown> = {}) => fetch(`${gui.origin}/api/key`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ code, ...extra }) });
		try {
			const first = new URL(gui.url).hash.slice(1);
			assert.match(first, /^[A-Za-z0-9_-]{43}$/); assert.notEqual(first, gui.key);
			// A code is no key, and the key is no code.
			assert.equal((await fetch(`${gui.origin}/api/threads`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": first, "Content-Type": "application/json" }, body: "{}" })).status, 403);
			assert.equal((await trade(gui.key)).status, 403);
			// A request from elsewhere spends nothing.
			for (const headers of [{}, { Origin: "http://127.0.0.1:1" }] as Record<string, string>[]) assert.equal((await trade(first, headers)).status, 403);
			assert.equal((await trade(first, { Origin: gui.origin }, { more: 1 })).status, 400);
			assert.deepEqual(announced, []);
			const traded = await trade(first);
			assert.equal(traded.status, 200); assert.equal(traded.headers.get("cache-control"), "no-store");
			assert.deepEqual(await traded.json(), { key: gui.key });
			// Spent: it opens nothing again, and the server says the address that does.
			assert.equal((await trade(first)).status, 403);
			assert.equal(announced.length, 1); assert.equal(gui.url, announced[0]);
			const second = new URL(announced[0]).hash.slice(1);
			assert.match(second, /^[A-Za-z0-9_-]{43}$/); assert.notEqual(second, first); assert.notEqual(second, gui.key);
			assert.deepEqual(await (await trade(second)).json(), { key: gui.key });
			assert.equal(announced.length, 2);
		} finally { await gui.close(); }
	});
	it("listens on 127.0.0.1 alone", async () => {
		const gui = await startGui({ env: throwaway(), launch: () => { throw new Error("must not start"); } });
		try {
			assert.match(gui.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
			const port = Number(new URL(gui.origin).port);
			// Another address of the loopback reaches a socket bound to every address, and not one bound to 127.0.0.1.
			const reached = (host: string) => new Promise<string>((resolve) => {
				const socket = connect({ host, port }, () => { socket.destroy(); resolve("connected"); });
				socket.on("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? "error"));
			});
			assert.equal(await reached("127.0.0.1"), "connected");
			assert.equal(await reached("127.0.0.2"), "ECONNREFUSED");
		} finally { await gui.close(); }
	});
	it("serves the component runtime intact under a dedicated worker policy without changing the page policy", async () => {
		const gui = await startGui({ env: throwaway(), launch: () => { throw new Error("no thread"); } });
		try {
			for (const route of COMPONENT_ROUTES) {
				const asset = componentAsset(route);
				assert.ok(asset, route);
				const result = await fetch(gui.origin + route, { credentials: "omit", redirect: "error" });
				assert.equal(result.status, 200, route);
				assert.equal(result.headers.get("content-type"), asset.type);
				assert.equal(result.headers.get("content-security-policy"), asset.policy);
				assert.equal(result.headers.get("cross-origin-resource-policy"), "same-origin");
				assert.equal(result.headers.get("x-content-type-options"), "nosniff");
				assert.equal(result.headers.get("cache-control"), "no-store");
				assert.equal(result.headers.has("set-cookie"), false);
				assert.ok(Buffer.from(await result.arrayBuffer()).equals(asset.bytes), route);
			}
			for (const route of ["/", "/studio-components.js", "/studio-shortcuts.js", "/studio-targets.js"]) {
				const result = await fetch(gui.origin + route);
				assert.equal(result.status, 200, route);
				assert.equal(result.headers.get("content-security-policy"), CSP);
				assert.doesNotMatch(CSP, /unsafe-eval/);
				await result.arrayBuffer();
			}
		} finally { await gui.close(); }
	});

	it("protects every HTTP API, serves only fixed assets and never sets a cookie", async () => {
		let launches = 0;
		const gui = await startGui({ env: throwaway(), launch: () => { launches++; throw new Error("must not start"); } });
		try {
			assert.match(gui.url, new RegExp(`^${gui.origin}/#[A-Za-z0-9_-]{43}$`));
			const page = await fetch(gui.origin);
			assert.equal(page.status, 200); assert.equal(page.headers.get("content-security-policy"), CSP); assert.equal(page.headers.get("set-cookie"), null);
			assert.doesNotMatch(await page.text(), new RegExp(gui.key));
			for (const route of ["threads", "new", "open", "events", "attention", "command", "answer", "end", "folders", "folders/check", "folders/change", "folders/forget", "folders/proposal", "folders/migration", "sessions", "sessions/pin", "sessions/measure", "sessions/delete"]) {
				const result = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { origin: gui.origin, "Content-Type": "application/json" }, body: "{}" });
				assert.equal(result.status, 403); await result.text();
			}
			assert.equal((await fetch(`${gui.origin}/server.ts`)).status, 404);
			const result = await new Promise<number>((resolve, reject) => {
				const req = request(`${gui.origin}/api/threads`, { method: "POST", headers: { Origin: gui.origin, "X-SEPIA-KEY": gui.key, "Content-Type": "application/json" } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode!)); });
				req.on("error", reject); req.end("{}");
			});
			assert.equal(result, 200, "header names follow HTTP case insensitivity, their values do not");
			assert.equal(launches, 0);
		} finally { await gui.close(); }
	});
});
