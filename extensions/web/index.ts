/**
 * Web access: web_fetch reads a page as text, web_search queries DuckDuckGo.
 *
 * Both tools are read-only and reach the open web, so the permission extension asks before
 * a new domain in the asking modes and lets the classifier judge in auto mode. That decision
 * is about the address in the call, which a rule may name down to its path: a redirect that
 * leads elsewhere (another host, another port, another path) is therefore not followed, it is
 * reported, so that the next call is judged on where it really goes.
 */

import { runtimeHarness } from "../shared/harness.ts";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { holdSessionsToTheVerifiedStore } from "../shared/verified-store.ts";
import { htmlToText, pageTitle, parseDuckDuckGoResults } from "./html.ts";

const USER_AGENT = "Mozilla/5.0 (compatible; sepia/0.1; +https://pi.dev)";
const FETCH_TIMEOUT_MS = 30_000;
const MAX_RESPONSE_BYTES = 3 * 1024 * 1024;
const SEARCH_ENDPOINT = "https://html.duckduckgo.com/html/";
const MAX_REDIRECTS = 5;

interface FetchDetails {
	url: string;
	characters: number;
	truncated: boolean;
	/** Set when the URL redirects elsewhere, which was not followed. */
	redirectedTo?: string;
}

/** A redirect that leaves the address the call was allowed for. */
export class RedirectElsewhere extends Error {
	readonly from: string;
	readonly target: string;
	constructor(from: string, target: string) {
		super(`${from} redirects elsewhere: ${target}`);
		this.from = from;
		this.target = target;
	}
}

/** A host as rules compare it: lower case, without the trailing dot of a fully qualified name. */
const hostOf = (url: URL): string => url.hostname.toLowerCase().replace(/\.$/, "");

/**
 * Whether a redirect leaves a call on the address it was let through for: the same host, the
 * same port, and the same path but for one slash at its end. From http it may go to https,
 * never the other way. A rule may allow one part of a site, one service of a machine: any
 * other redirect leads to an address nobody judged. The query is not compared.
 */
export function staysOnAddress(asked: URL, next: URL): boolean {
	if (next.protocol !== asked.protocol && !(asked.protocol === "http:" && next.protocol === "https:")) return false;
	// A port that is the default of its scheme is written as none: http to https on the default ports is one address.
	if (hostOf(next) !== hostOf(asked) || next.port !== asked.port) return false;
	return next.pathname === asked.pathname || next.pathname === `${asked.pathname}/` || `${next.pathname}/` === asked.pathname;
}

/** Read the body of a response as text, up to the size limit. */
async function readBody(response: Response, url: string): Promise<string> {
	const reader = response.body?.getReader();
	if (!reader) return "";
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > MAX_RESPONSE_BYTES) {
			await reader.cancel();
			throw new Error(`${url} is larger than ${MAX_RESPONSE_BYTES} bytes; fetch a more specific page`);
		}
		chunks.push(value);
	}
	return Buffer.concat(chunks).toString("utf8");
}

/**
 * Fetch a text resource. Redirects are followed by hand, and only while they stay on the
 * address that was asked: each step is held to that address, not to the step before it, so a
 * chain cannot walk away from it. One that leaves it throws RedirectElsewhere.
 */
export async function download(url: string, signal: AbortSignal | undefined, timeoutMs = FETCH_TIMEOUT_MS): Promise<{ body: string; contentType: string; finalUrl: string }> {
	const timeout = AbortSignal.timeout(timeoutMs);
	const asked = new URL(url);
	let current = url;
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		const response = await fetch(current, {
			redirect: "manual",
			headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5" },
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
		});
		const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
		if (location !== null) {
			await response.body?.cancel();
			const next = new URL(location, current);
			if (next.protocol !== "http:" && next.protocol !== "https:") throw new Error(`${current} redirects to a ${next.protocol} URL, which cannot be fetched`);
			if (!staysOnAddress(asked, next)) throw new RedirectElsewhere(current, next.toString());
			current = next.toString();
			continue;
		}
		if (!response.ok) throw new Error(`${current} answered HTTP ${response.status} ${response.statusText}`);
		const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
		if (!/^(text\/|application\/(json|xml|xhtml\+xml|javascript|ld\+json))/.test(contentType) && contentType !== "") {
			throw new Error(`${current} is ${contentType}, which web_fetch cannot read as text`);
		}
		return { body: await readBody(response, current), contentType, finalUrl: current };
	}
	throw new Error(`${url} redirects more than ${MAX_REDIRECTS} times`);
}

function requireHttpUrl(value: string): URL {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new Error(`Not a valid URL: ${value}`);
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`Only http and https URLs can be fetched, not ${url.protocol}`);
	return url;
}

export default function (pi: ExtensionAPI) {
	holdSessionsToTheVerifiedStore(pi);
	const { searchResults, fetchChars, webTimeout, searchesPerRun } = runtimeHarness(getAgentDir());
	if (fetchChars) pi.registerTool({
		name: "web_fetch",
		label: "Web fetch",
		description:
			"Fetch a web page or a text resource and return it as readable text (HTML is converted to markdown-like text). Use it for documentation, changelogs, issues and API references.",
		promptSnippet: "Fetch a URL and return its content as text",
		promptGuidelines: [
			"Use web_fetch to read a known URL, and web_search first when you do not have one. Prefer primary sources such as official documentation and repositories.",
		],
		parameters: Type.Object({
			url: Type.String({ description: "Absolute http(s) URL" }),
			maxChars: Type.Optional(Type.Number({ description: `Maximum characters to return (default ${fetchChars})` })),
		}),
		annotations: { readOnlyHint: true, openWorldHint: true },
		async execute(_toolCallId, params, signal) {
			const url = requireHttpUrl(params.url);
			let page: Awaited<ReturnType<typeof download>>;
			try {
				page = await download(url.toString(), signal, webTimeout);
			} catch (error) {
				if (!(error instanceof RedirectElsewhere)) throw error;
				// Not followed: permission was given for the address that was asked for.
				return {
					content: [{ type: "text", text: `${error.from} redirects elsewhere and was not followed:\n${error.target}\nCall web_fetch on that URL to read it.` }],
					details: { url: error.from, characters: 0, truncated: false, redirectedTo: error.target } satisfies FetchDetails as FetchDetails,
				};
			}
			const { body, contentType, finalUrl } = page;
			const html = contentType.includes("html") || /^\s*<(!doctype|html)/i.test(body);
			const limit = params.maxChars === undefined ? fetchChars : Math.max(1000, Math.floor(params.maxChars));
			// The text is built for what is kept of it: its links are written whole up to the characters returned, not for the whole page.
			const text = html ? htmlToText(body, finalUrl, limit) : body;
			const title = html ? pageTitle(body) : undefined;
			const clipped = text.length > limit;
			const content = clipped ? `${text.slice(0, limit)}\n\n[Truncated: ${text.length - limit} more characters. Pass a larger maxChars to read on.]` : text;
			return {
				content: [{ type: "text", text: `Source: ${finalUrl}\n${title === undefined ? "" : `Title: ${title}\n`}\n${content || "(empty response)"}` }],
				details: { url: finalUrl, characters: text.length, truncated: clipped } satisfies FetchDetails as FetchDetails,
			};
		},
	});

	let searches = 0;
	if (searchResults && searchesPerRun) pi.on("agent_start", () => { searches = 0; });
	if (searchResults) pi.registerTool({
		name: "web_search",
		label: "Web search",
		description: "Search the web and return result titles, URLs and snippets. Follow up with web_fetch to read a result.",
		promptSnippet: "Search the web for pages",
		parameters: Type.Object({
			query: Type.String({ description: "Search query" }),
			limit: Type.Optional(Type.Number({ description: `Maximum number of results (default ${searchResults}, at most 20)` })),
		}),
		annotations: { readOnlyHint: true, openWorldHint: true },
		async execute(_toolCallId, params, signal) {
			if (searchesPerRun && searches++ >= searchesPerRun) throw new Error("Web search limit reached for this run.");
			const limit = Math.min(20, Math.max(1, Math.floor(params.limit ?? searchResults)));
			const { body } = await download(`${SEARCH_ENDPOINT}?q=${encodeURIComponent(params.query)}`, signal, webTimeout);
			const results = parseDuckDuckGoResults(body, limit);
			if (results.length === 0) {
				// Either nothing matches or the engine answered with something other than a result page.
				const reason = /result__a/.test(body) ? "no usable results" : "the search engine did not return a result page (it may be rate limiting)";
				throw new Error(`web_search found nothing for "${params.query}": ${reason}`);
			}
			const text = results.map((result, index) => `${index + 1}. ${result.title}\n   ${result.url}\n   ${result.snippet}`).join("\n\n");
			return { content: [{ type: "text", text }], details: { query: params.query, results } };
		},
	});
}
