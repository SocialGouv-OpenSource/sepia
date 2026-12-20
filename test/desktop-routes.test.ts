import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { COMMAND_BODY_LIMIT, PAGE, ROUTES } from "../gui/server.ts";
import { COMPONENT_ROUTES } from "../gui/studio-assets.ts";

/**
 * The routes the desktop's proxy forwards to the server (desktop/internal/proxy/routes.json), held
 * to what the server serves: every file of the page but its document, which the proxy reads and
 * gives the theme itself, and every route of the API but two. /api/key is answered by the proxy and
 * never forwarded; /api/threads is no route the page asks for. The file also bounds the bytes of a
 * body the proxy reads whole before it forwards it, held to the server's own bound. The Go tests of
 * the proxy hold the proxy to this file.
 */
const ROUTES_FILE = new URL("../desktop/internal/proxy/routes.json", import.meta.url);
/** The routes of the API the proxy does not forward, each with why. */
const NOT_FORWARDED = new Map([
	["/api/key", "answered by the proxy for a token of the page's own"],
	["/api/threads", "no module of the page asks for it"],
]);

describe("the routes of the desktop's proxy", () => {
	const file = JSON.parse(readFileSync(ROUTES_FILE, "utf8")) as Record<string, unknown>;

	it("are a page and an api, lists of paths, and the bound of a body, and nothing else", () => {
		assert.deepEqual(Object.keys(file).sort(), ["api", "mostBody", "page"]);
		for (const list of [file.page, file.api]) {
			assert.ok(Array.isArray(list) && list.every((route) => typeof route === "string" && route.startsWith("/")));
			assert.equal(new Set(list).size, list.length, "a route is written twice");
		}
	});

	it("forward every file of the page but its document, and no other", () => {
		assert.ok(PAGE.has("/"), "the page's document is /");
		assert.deepEqual([...(file.page as string[])].sort(), [...PAGE.keys(), ...COMPONENT_ROUTES].filter((route) => route !== "/").sort());
	});

	it("read whole any body the server takes: its largest bound in UTF-16 units, at three bytes of UTF-8 each", () => {
		// A unit of UTF-16 is at most three bytes of UTF-8 (four bytes make two units), and an
		// ill-formed sequence, three bytes at most, is one unit (U+FFFD) once the server decodes it.
		assert.equal(file.mostBody, 3 * COMMAND_BODY_LIMIT);
	});

	it("forward every route of the API but /api/key and /api/threads, and no other", () => {
		for (const route of NOT_FORWARDED.keys()) assert.ok(ROUTES.has(route), `${route} is a route of the server`);
		assert.deepEqual([...(file.api as string[])].sort(), [...ROUTES].filter((route) => !NOT_FORWARDED.has(route)).sort());
	});
});
