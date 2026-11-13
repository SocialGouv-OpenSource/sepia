/**
 * HTML to readable text, and search-result extraction. No dependency: the goal is text a
 * model can read, not a faithful rendering.
 */

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	hellip: "…",
	mdash: "—",
	ndash: "–",
	laquo: "«",
	raquo: "»",
	copy: "©",
};

export function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
		if (entity[0] === "#") {
			const code = entity[1].toLowerCase() === "x" ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
		}
		return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
	});
}

function stripTags(html: string): string {
	return decodeEntities(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

/** A title longer than this is cut: it is a line of the result, not the page. */
const LONGEST_TITLE = 200;

/**
 * The title a document gives itself, on one line; undefined when it has none. The head of a
 * document is left out of its text, and the title with it: a page may say what it is nowhere
 * else. Looked up once, from the first `<title`, so that a page cannot make the search long.
 */
export function pageTitle(html: string): string | undefined {
	const lower = html.toLowerCase();
	const open = lower.indexOf("<title");
	if (open === -1) return undefined;
	const start = lower.indexOf(">", open);
	const end = start === -1 ? -1 : lower.indexOf("</title", start);
	if (end === -1) return undefined;
	const title = stripTags(html.slice(start + 1, end)).slice(0, LONGEST_TITLE);
	return title === "" ? undefined : title;
}

/** Convert an HTML document to markdown-flavoured text: headings, links, lists and code survive. */
export function htmlToText(html: string, baseUrl?: string): string {
	const absolute = (href: string): string => {
		try {
			return new URL(decodeEntities(href), baseUrl).toString();
		} catch {
			return href;
		}
	};
	let text = html
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<(script|style|noscript|svg|head|template|iframe)\b[\s\S]*?<\/\1\s*>/gi, "");
	const codeBlocks: string[] = [];
	text = text.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_match, body: string) => {
		codeBlocks.push(decodeEntities(body.replace(/<[^>]+>/g, "")).replace(/\n+$/, ""));
		return `\n\n\u0000CODE${codeBlocks.length - 1}\u0000\n\n`;
	});
	text = text
		.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_match, level: string, body: string) => `\n\n${"#".repeat(Number(level))} ${stripTags(body)}\n\n`)
		.replace(/<a\b[^>]*?href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a\s*>/gi, (_match, href: string, body: string) => {
			const label = stripTags(body);
			if (!label) return "";
			return href.startsWith("#") || href.toLowerCase().startsWith("javascript:") ? label : `[${label}](${absolute(href)})`;
		})
		.replace(/<code\b[^>]*>([\s\S]*?)<\/code\s*>/gi, (_match, body: string) => `\`${stripTags(body)}\``)
		.replace(/<li\b[^>]*>/gi, "\n- ")
		.replace(/<(br|hr)\b[^>]*\/?>/gi, "\n")
		.replace(/<\/(p|div|section|article|header|footer|main|aside|nav|ul|ol|table|tr|blockquote|dd|dt|figure)\s*>/gi, "\n\n")
		.replace(/<\/(td|th)\s*>/gi, " | ")
		.replace(/<[^>]+>/g, "");
	text = decodeEntities(text)
		.replace(/[ \t\f\v\u00a0]+/g, " ")
		.replace(/ *\n */g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
	return text.replace(/\u0000CODE(\d+)\u0000/g, (_match, index: string) => `\`\`\`\n${codeBlocks[Number(index)]}\n\`\`\``);
}

export interface SearchResult {
	title: string;
	url: string;
	snippet: string;
}

/** DuckDuckGo wraps result links in a redirect that carries the target in `uddg`. */
function unwrapRedirect(href: string): string {
	try {
		const url = new URL(decodeEntities(href), "https://duckduckgo.com");
		return url.searchParams.get("uddg") ?? url.toString();
	} catch {
		return href;
	}
}

/** Extract results from DuckDuckGo's HTML endpoint. Returns none when the page has another shape. */
export function parseDuckDuckGoResults(html: string, limit: number): SearchResult[] {
	const results: SearchResult[] = [];
	const linkPattern = /<a\b[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
	const snippetPattern = /<a\b[^>]*class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
	const links = [...html.matchAll(linkPattern)];
	for (let index = 0; index < links.length && results.length < limit; index++) {
		const link = links[index];
		const end = links[index + 1]?.index ?? html.length;
		snippetPattern.lastIndex = link.index;
		const snippet = snippetPattern.exec(html);
		const url = unwrapRedirect(link[1]);
		// Sponsored entries point back at the search engine rather than at a result.
		if (/^https?:\/\/(www\.)?duckduckgo\.com\/y\.js/.test(url)) continue;
		results.push({
			title: stripTags(link[2]),
			url,
			snippet: snippet && snippet.index < end ? stripTags(snippet[1]) : "",
		});
	}
	return results;
}
