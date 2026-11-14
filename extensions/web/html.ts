/**
 * HTML to readable text, and search-result extraction. No dependency: the goal is text a
 * model can read, not a faithful rendering.
 *
 * A page is text someone else writes, and it is read on pi's only thread: nothing here reads
 * a character more than a bounded number of times, whatever the page holds. A regular
 * expression that looks for the end of something from every place it may start reads the
 * rest of the page once per start. So no pattern of this file looks further than a run of
 * characters no other match of it shares: an end that may be far is looked up once and kept
 * (`ahead`), a tag is looked for up to the last `>` only (`replaceTags`), and an element is
 * closed from the list of the closing tags (`replaceElements`). `test/web.test.ts` lists every
 * regular expression of this folder and times each function on pages built against them.
 *
 * The text made of a page is bounded by the page too, in size and in memory: nothing the page
 * does not hold is repeated in it. The one thing added to a page is the address of the page
 * itself, in each link written whole, and `htmlToText` adds it within a bound.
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

/**
 * Where a pattern next matches at or after a position. An answer holds for every position
 * from the one asked up to the match, so positions asked in rising order read the text once.
 */
function ahead(text: string, pattern: RegExp): (from: number) => RegExpExecArray | undefined {
	let asked = 0;
	let found: RegExpExecArray | null | undefined;
	return (from) => {
		if (found === undefined || from < asked || (found !== null && from > found.index)) {
			pattern.lastIndex = from;
			found = pattern.exec(text);
			asked = from;
		}
		return found ?? undefined;
	};
}

/**
 * A text with the tags a pattern matches replaced. A tag ends at a `>`: there is none past the
 * last `>` of the text, and before it a scan from any `<` finds one. On the whole text the
 * pattern would read to the end from every `<` that follows the last `>`.
 */
function replaceTags(text: string, tag: RegExp, replacement: string): string {
	const end = text.lastIndexOf(">") + 1;
	return text.slice(0, end).replace(tag, replacement) + text.slice(end);
}

function stripTags(html: string): string {
	return decodeEntities(replaceTags(html, /<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

/** A text without the line breaks at its end. A pattern for them would read a run of line breaks once per line break of it. */
function withoutFinalLineBreaks(text: string): string {
	let end = text.length;
	while (end > 0 && text[end - 1] === "\n") end--;
	return text.slice(0, end);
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

/**
 * The closing tags of one name, in the order of the text: where each starts and where it
 * ends, as numbers side by side. A page may hold a million of them, and an object for each
 * costs more to keep than the tag to find.
 */
interface Closings {
	starts: number[];
	ends: number[];
}

/** The closing tags a pattern matches, by the name it captures; under one name when it captures none. */
function closingsOf(text: string, closing: RegExp): Map<string, Closings> {
	const closings = new Map<string, Closings>();
	for (const match of text.matchAll(closing)) {
		const name = (match[1] ?? "").toLowerCase();
		let named = closings.get(name);
		if (named === undefined) {
			named = { starts: [], ends: [] };
			closings.set(name, named);
		}
		named.starts.push(match.index);
		named.ends.push(match.index + match[0].length);
	}
	return closings;
}

/** Which of a list of places, in rising order, is the first at or after a position: the length of the list when none is. */
function firstFrom(places: readonly number[], from: number): number {
	let low = 0;
	let high = places.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (places[middle] < from) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** The start of an element. */
interface Opening {
	/** Where its opening tag starts. */
	at: number;
	/** Where its content starts. */
	content: number;
	/** Which closing tags end it: the ones of this name. */
	name: string;
	/** What the opening tag holds for the replacement: the address of a link. */
	value?: string;
}

/**
 * A text with its elements replaced: each opening, in the order of the text, with what follows
 * it up to the first closing tag of its name. An opening nothing closes stays as it is, and so
 * does one inside an element already replaced. This is what `<name…>([\s\S]*?)</name>` matches;
 * that pattern reads to the end of the text from every opening nothing closes, where this
 * lists the closing tags once and finds the one after an opening in the list.
 */
function replaceElements(text: string, openings: Iterable<Opening>, closing: RegExp, replace: (opening: Opening, content: string) => string): string {
	const closings = closingsOf(text, closing);
	const parts: string[] = [];
	let done = 0;
	for (const opening of openings) {
		if (opening.at < done) continue;
		const named = closings.get(opening.name);
		if (named === undefined) continue;
		const closed = firstFrom(named.starts, opening.content);
		if (closed === named.starts.length) continue;
		parts.push(text.slice(done, opening.at), replace(opening, text.slice(opening.content, named.starts[closed])));
		done = named.ends[closed];
	}
	parts.push(text.slice(done));
	return parts.join("");
}

/** The openings a pattern matches whole: a `<!--`, or the `<name` of an element whose content is no text. */
function* startsOf(text: string, start: RegExp): Generator<Opening> {
	for (const match of text.matchAll(start)) yield { at: match.index, content: match.index + match[0].length, name: (match[1] ?? "").toLowerCase() };
}

/** The opening tags a pattern matches the start of: each runs to the next `>`. */
function* tagsOf(text: string, start: RegExp): Generator<Opening> {
	const closed = ahead(text, />/g);
	for (const match of text.matchAll(start)) {
		const end = closed(match.index + match[0].length);
		// No `>` from here on: no tag either.
		if (end === undefined) return;
		yield { at: match.index, content: end.index + 1, name: (match[1] ?? "").toLowerCase() };
	}
}

/**
 * The opening tags of the links: `<a`, the first `href=` with a quote before the next `>`, the
 * address up to the next quote, and the `>` after it. The address itself may hold a `>`. The
 * first `href` of a tag decides: where a quote, a `>` or a closing tag lacks after it, it lacks
 * after a later one too.
 */
function* linksOf(text: string): Generator<Opening> {
	const tagEnd = ahead(text, />/g);
	const address = ahead(text, /href\s*=\s*["']/gi);
	const quote = ahead(text, /["']/g);
	const closed = ahead(text, />/g);
	for (const match of text.matchAll(/<a\b/gi)) {
		const from = match.index + match[0].length;
		const href = address(from);
		// What lacks from here to the end lacks for every later `<a` as well.
		if (href === undefined) return;
		if (href.index >= (tagEnd(from)?.index ?? text.length)) continue;
		const valueAt = href.index + href[0].length;
		const valueEnd = quote(valueAt);
		if (valueEnd === undefined) return;
		const end = closed(valueEnd.index + 1);
		if (end === undefined) return;
		yield { at: match.index, content: end.index + 1, name: "", value: text.slice(valueAt, valueEnd.index) };
	}
}

/**
 * The longest address of a page its links are written whole against. A link is completed
 * with the address of its page, and resolving one reads that address: a server makes it as
 * long as a header may be (a redirect that changes only the query is followed), and the model
 * asks for it as long as it likes. Under a longer address the links stay as the page writes
 * them, and the result names the address they are relative to.
 */
const LONGEST_BASE = 300;

/** What writing the links of a page whole may add to its text at least, whatever the size of the page: as many characters as web_fetch returns of itself. */
const LEAST_ROOM = 40_000;

/**
 * Convert an HTML document to markdown-flavoured text: headings, links, lists and code survive.
 *
 * The text is as long as the page makes it, not as its address does: links are written whole
 * for as long as that adds no more characters than the page holds (and no more than `most`,
 * the characters the caller keeps of the text); the links after that stay as the page writes
 * them.
 */
export function htmlToText(html: string, baseUrl?: string, most = Number.POSITIVE_INFINITY): string {
	const base = baseUrl !== undefined && baseUrl.length <= LONGEST_BASE ? baseUrl : undefined;
	// What the links may still add to the text by being written whole.
	let room = Math.max(html.length, LEAST_ROOM);
	if (most < room) room = most;
	const absolute = (href: string): string => {
		if (room <= 0) return href;
		const whole = URL.parse(decodeEntities(href), base)?.toString();
		if (whole === undefined) return href;
		room -= Math.max(0, whole.length - href.length);
		return whole;
	};
	let text = replaceElements(html, startsOf(html, /<!--/g), /-->/g, () => "");
	text = replaceElements(text, startsOf(text, /<(script|style|noscript|svg|head|template|iframe)\b/gi), /<\/(script|style|noscript|svg|head|template|iframe)\s*>/gi, () => "");
	const codeBlocks: string[] = [];
	text = replaceElements(text, tagsOf(text, /<pre\b/gi), /<\/pre\s*>/gi, (_opening, body) => {
		codeBlocks.push(withoutFinalLineBreaks(decodeEntities(replaceTags(body, /<[^>]+>/g, ""))));
		return `\n\n\u0000CODE${codeBlocks.length - 1}\u0000\n\n`;
	});
	text = replaceElements(text, tagsOf(text, /<h([1-6])\b/gi), /<\/h([1-6])\s*>/gi, (opening, body) => `\n\n${"#".repeat(Number(opening.name))} ${stripTags(body)}\n\n`);
	text = replaceElements(text, linksOf(text), /<\/a\s*>/gi, (opening, body) => {
		const href = opening.value ?? "";
		const label = stripTags(body);
		if (!label) return "";
		return href.startsWith("#") || href.toLowerCase().startsWith("javascript:") ? label : `[${label}](${absolute(href)})`;
	});
	text = replaceElements(text, tagsOf(text, /<code\b/gi), /<\/code\s*>/gi, (_opening, body) => `\`${stripTags(body)}\``);
	text = replaceTags(text, /<li\b[^>]*>/gi, "\n- ");
	text = replaceTags(text, /<(br|hr)\b[^>]*\/?>/gi, "\n");
	text = text.replace(/<\/(p|div|section|article|header|footer|main|aside|nav|ul|ol|table|tr|blockquote|dd|dt|figure)\s*>/gi, "\n\n").replace(/<\/(td|th)\s*>/gi, " | ");
	text = replaceTags(text, /<[^>]+>/g, "");
	// Blanks are one space by the time the line breaks are looked at: a space or none stands on each side of one.
	text = decodeEntities(text)
		.replace(/[ \t\f\v\u00a0]+/g, " ")
		.replace(/ ?\n ?/g, "\n")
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

/** Where the first `class="…"` of a tag's attributes that holds a class name ends; undefined when none holds it. */
function classEnd(attributes: string, name: RegExp): number | undefined {
	for (const match of attributes.matchAll(/class="/gi)) {
		const from = match.index + match[0].length;
		const closed = attributes.indexOf('"', from);
		// No quote from here on: none closes a later class either.
		if (closed === -1) break;
		if (name.test(attributes.slice(from, closed))) return closed + 1;
	}
	return undefined;
}

/** The value of the last `href="…"` of a tag's attributes, from a position on, that a quote closes. */
function lastAddress(attributes: string, from: number): string | undefined {
	const start = /href="/gi;
	start.lastIndex = from;
	let address: string | undefined;
	for (let match = start.exec(attributes); match !== null; match = start.exec(attributes)) {
		const end = attributes.indexOf('"', start.lastIndex);
		if (end === -1) break;
		address = attributes.slice(start.lastIndex, end);
	}
	return address;
}

/**
 * Extract results from DuckDuckGo's HTML endpoint. Returns none when the page has another shape.
 * A result is a link of the class `result__a`, with the first link of the class `result__snippet`
 * that stands before the next result. The links of the page are read once, each tag on its own
 * (it stops at the next `<`), and a snippet goes to its result by its place. A tag that meets
 * another `<` before its `>` is therefore no link: a pattern that runs on to the next `>`
 * reads the two tags as one, with the class of the first and the address of the second.
 */
export function parseDuckDuckGoResults(html: string, limit: number): SearchResult[] {
	const closings = closingsOf(html, /<\/a>/gi).get("") ?? { starts: [], ends: [] };
	const result = /\bresult__a\b/i;
	const words = /\bresult__snippet\b/i;
	/** A link of one of the two classes: where its tag starts, and where its content starts and ends. */
	interface Anchor {
		at: number;
		content: number;
		end: number;
	}
	const links: (Anchor & { address: string })[] = [];
	const snippets: Anchor[] = [];
	let linked = 0;
	for (const tag of html.matchAll(/<a\b([^<>]*)>/gi)) {
		const content = tag.index + tag[0].length;
		const closed = firstFrom(closings.starts, content);
		// No closing tag from here on: no link either.
		if (closed === closings.starts.length) break;
		const end = closings.starts[closed];
		const classed = tag.index < linked ? undefined : classEnd(tag[1], result);
		const address = classed === undefined ? undefined : lastAddress(tag[1], classed);
		if (address !== undefined) {
			links.push({ at: tag.index, content, end, address });
			linked = closings.ends[closed];
		}
		if (classEnd(tag[1], words) !== undefined) snippets.push({ at: tag.index, content, end });
	}
	const results: SearchResult[] = [];
	let next = 0;
	for (let index = 0; index < links.length && results.length < limit; index++) {
		const link = links[index];
		const before = links[index + 1]?.at ?? html.length;
		while (next < snippets.length && snippets[next].at < link.at) next++;
		const snippet = snippets[next];
		const url = unwrapRedirect(link.address);
		// Sponsored entries point back at the search engine rather than at a result.
		if (/^https?:\/\/(www\.)?duckduckgo\.com\/y\.js/.test(url)) continue;
		results.push({
			title: stripTags(html.slice(link.content, link.end)),
			url,
			snippet: snippet !== undefined && snippet.at < before ? stripTags(html.slice(snippet.content, snippet.end)) : "",
		});
	}
	return results;
}
