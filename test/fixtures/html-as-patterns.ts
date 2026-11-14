/**
 * What `extensions/web/html.ts` gives, stated as regular expressions run over the whole text.
 *
 * This is the definition the tests hold the real functions to, on generated pages. It is not
 * what runs on a page someone else writes: from every `<` nothing closes, each of these
 * patterns reads on to the end of the text, so a page of a few thousand characters built
 * against one of them takes seconds. Only short texts are given to it.
 */
import { decodeEntities, type SearchResult } from "../../extensions/web/html.ts";

function stripTags(html: string): string {
	return decodeEntities(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

/** An HTML document as markdown-flavoured text. */
export function htmlToTextAsPatterns(html: string, baseUrl?: string): string {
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

function unwrapRedirect(href: string): string {
	try {
		const url = new URL(decodeEntities(href), "https://duckduckgo.com");
		return url.searchParams.get("uddg") ?? url.toString();
	} catch {
		return href;
	}
}

/**
 * The results of a page of DuckDuckGo's HTML endpoint. These patterns run on from an `<a` to
 * the next `>`, over another `<`: where a tag meets a second one before its end they read
 * the two as one link, which `html.ts` reads tag by tag and so does not. On every other
 * page the two readings are the same (`test/web.test.ts` holds both).
 */
export function searchResultsAsPatterns(html: string, limit: number): SearchResult[] {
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
		if (/^https?:\/\/(www\.)?duckduckgo\.com\/y\.js/.test(url)) continue;
		results.push({
			title: stripTags(link[2]),
			url,
			snippet: snippet && snippet.index < end ? stripTags(snippet[1]) : "",
		});
	}
	return results;
}
