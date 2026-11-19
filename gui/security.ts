import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const KEY_HEADER = "x-pi-claw-key";
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'none'; font-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

/** Whether a secret a request supplies is the one expected, compared in constant time. */
export function sameSecret(supplied: unknown, expected: string): boolean {
	if (typeof supplied !== "string") return false;
	const actual = Buffer.from(supplied);
	const wanted = Buffer.from(expected);
	return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

/**
 * Duplicate security headers are refused before Node's normalization can hide them. An API
 * request carries the key, but the one that trades the page's one-time code for it, which is
 * given no key (`undefined`).
 */
export function allowedRequest(request: Pick<IncomingMessage, "headers" | "rawHeaders">, origin: string, key: string | undefined, api: boolean): boolean {
	for (const name of ["host", "origin", KEY_HEADER]) {
		if (request.rawHeaders.filter((_, index) => index % 2 === 0 && request.rawHeaders[index].toLowerCase() === name).length > 1) return false;
	}
	if (request.headers.host !== new URL(origin).host) return false;
	const from = request.headers.origin;
	if (api ? from !== origin : from !== undefined && from !== origin) return false;
	if (request.headers["sec-fetch-site"] === "cross-site") return false;
	if (!api || key === undefined) return true;
	return sameSecret(request.headers[KEY_HEADER], key);
}
