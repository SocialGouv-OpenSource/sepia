import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const KEY_HEADER = "x-pi-claw-key";
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'none'; font-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

/** Duplicate security headers are refused before Node's normalization can hide them. */
export function allowedRequest(request: Pick<IncomingMessage, "headers" | "rawHeaders">, origin: string, key: string, api: boolean): boolean {
	for (const name of ["host", "origin", KEY_HEADER]) {
		if (request.rawHeaders.filter((_, index) => index % 2 === 0 && request.rawHeaders[index].toLowerCase() === name).length > 1) return false;
	}
	if (request.headers.host !== new URL(origin).host) return false;
	const from = request.headers.origin;
	if (api ? from !== origin : from !== undefined && from !== origin) return false;
	if (request.headers["sec-fetch-site"] === "cross-site") return false;
	if (!api) return true;
	const supplied = request.headers[KEY_HEADER];
	if (typeof supplied !== "string") return false;
	const actual = Buffer.from(supplied);
	const expected = Buffer.from(key);
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}
