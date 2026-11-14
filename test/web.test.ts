/**
 * The web tools on a page someone else writes: how long it can hold pi, which reads it on its
 * only thread, and that its text is the one the patterns of `fixtures/html-as-patterns.ts`
 * state. The time is measured as it grows with the page, up to the largest body web_fetch
 * reads: a page that takes four times as long when it is twice as large holds pi for hours
 * at that size, whatever it takes at one size. And which address web_fetch asks once a call
 * was let through on its address: where a redirect may take it, against servers of this
 * machine.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { htmlToText, pageTitle, parseDuckDuckGoResults } from "../extensions/web/html.ts";
import * as web from "../extensions/web/index.ts";
import { htmlToTextAsPatterns, searchResultsAsPatterns } from "./fixtures/html-as-patterns.ts";

const WEB = path.join(import.meta.dirname, "..", "extensions", "web");

/** The largest body web_fetch reads (`MAX_RESPONSE_BYTES`). */
const LARGEST = 3 * 1024 * 1024;
/** Sizes of a page, each four times the one before, up to the largest. */
const SIZES = [LARGEST / 1024, LARGEST / 256, LARGEST / 64, LARGEST / 16, LARGEST / 4, LARGEST];
/** Four times the size is four times the time when each character is read a bounded number of times, sixteen when it is read once per character before it. */
const MOST_GROWTH = 10;
/** A time, in milliseconds, under which a run says nothing of growth. */
const NOISE = 100;
/** The most time, in milliseconds, a page of the largest size may take. */
const LONGEST = 3000;

/**
 * The processor time this thread has used, in milliseconds. The time of the whole process
 * also counts the other threads of the collector, which on four times the text do up to
 * twelve times the work while the thread that reads the page does four to six. Where node
 * does not tell the time of a thread (before 23.9), the wall tells.
 */
const used: () => number =
	typeof process.threadCpuUsage === "function"
		? () => {
				const time = process.threadCpuUsage();
				return (time.user + time.system) / 1000;
			}
		: () => performance.now();

/** The time of a call, in milliseconds. It is run again, twice at most, while it takes more than what is allowed: the least time counts. */
function cost(run: () => void, allowed: number): number {
	let least = Number.POSITIVE_INFINITY;
	for (let attempt = 0; attempt < 3 && least > allowed; attempt++) {
		const before = used();
		run();
		least = Math.min(least, used() - before);
	}
	return least;
}

/** A text of a size, made of a part repeated between a start and an end. */
type Shape = [name: string, start: string, repeated: string, end: string];

const page = ([, start, repeated, end]: Shape, size: number): string => start + repeated.repeat(Math.ceil(size / repeated.length)).slice(0, size) + end;

/** Fails when a function takes, on a shape, a time that grows faster than the page, or too long at the largest size. */
function growsAsThePage(shapes: Shape[], read: (text: string) => void): void {
	for (const shape of shapes) {
		let previous = 0;
		for (const size of SIZES) {
			const text = page(shape, size);
			const allowed = NOISE + MOST_GROWTH * previous;
			const spent = cost(() => read(text), allowed);
			assert.ok(
				spent <= allowed,
				`${shape[0]}: ${size} characters took ${spent.toFixed(0)} ms, and ${previous.toFixed(0)} ms at a quarter of that size: it grows faster than the page`,
			);
			previous = spent;
		}
		assert.ok(previous <= LONGEST, `${shape[0]}: ${LARGEST} characters took ${previous.toFixed(0)} ms`);
	}
}

const toText = (text: string): void => {
	htmlToText(text, "http://127.0.0.1/");
};

describe("a page built against the patterns that read it", () => {
	it("is read in a time that grows as the page does: tags that nothing ends", () => {
		growsAsThePage(
			[
				["<", "", "<", ""],
				["< then one >", "", "<", ">"],
				["<>", "", "<>", ""],
				["<li", "", "<li", ""],
				["<li spaced", "", "<li ", ""],
				["<br", "", "<br", ""],
				["<hr/", "", "<hr/", ""],
				["<br then <li>: the tag that ends the first pattern is gone for the second", "", "<br ", "<li>"],
				["<li then <br>", "", "<li ", "<br>"],
				["<x then </p>", "", "<x ", "</p>"],
				["</p", "", "</p", ""],
				["</p and blanks", "", "</p ", ""],
				["</p and many blanks", "</p", " ", ""],
				["</td and blanks", "", "</td ", ""],
				["< in a block of code", "<pre>", "<", "</pre>"],
				["< in a heading", "<h1>", "<", "</h1>"],
				["< in a link", '<a href="x">', "<", "</a>"],
				["< in a span of code", "<code>", "<", "</code>"],
			],
			toText,
		);
	});

	it("is read in a time that grows as the page does: elements that nothing closes", () => {
		growsAsThePage(
			[
				["<!--", "", "<!--", ""],
				["<!-- then its end before", "-->", "<!--", ""],
				["<!-->", "", "<!-->", ""],
				["<script>", "", "<script>", ""],
				["<script", "", "<script", ""],
				["<style> then </script>", "", "<style>", "</script>"],
				["</script and blanks", "<script>", "</script ", ""],
				["<head><svg", "", "<head><svg", ""],
				["<pre>", "", "<pre>", ""],
				["<pre> after its end", "</pre>", "<pre>", ""],
				["<pre> then one end", "", "<pre>", "</pre>"],
				["<pre", "", "<pre ", ""],
				["<pre then one >", "", "<pre ", ">x</pre>"],
				["</pre and blanks", "<pre>", "</pre ", ""],
				["<h1>", "", "<h1>", ""],
				["<h1> then the end of another", "", "<h1>", "</h2>"],
				["<h1", "", "<h1 ", ""],
				["<h1><h2>...", "", "<h1><h2><h3><h4><h5><h6>", ""],
				["<code>", "", "<code>", ""],
				["<code", "", "<code ", ""],
				["whole elements", "", "<pre>a</pre><h2>b</h2><code>c</code><!--d--><script>e</script>", ""],
				["whole comments", "", "<!---->", ""],
				["ends of comments", "", "-->", ""],
				["ends of blocks of code", "", "</pre>", ""],
				["ends of links", "", "</a>", ""],
			],
			toText,
		);
	});

	it("is read in a time that grows as the page does: links", () => {
		growsAsThePage(
			[
				["<a href=''", "", "<a href=''", ""],
				["<a href=''>", "", "<a href=''>", ""],
				["<a href='x'> then one end", "", "<a href='x'>", "</a>"],
				["one <a of many href", "<a", ' href=""', ""],
				["one <a of many href, ended", "<a", ' href=""', ">x</a>"],
				["one <a of many href, then a tag and one end", "<a", ' href=""', "<b>x</a>"],
				["many <a, one href", "", "<a ", 'href="x">y</a>'],
				["many <a, one >", "", "<a ", ">"],
				['<a href="', "", '<a href="', ""],
				['<a href="  then one end', "", '<a href="', "</a>"],
				["<a href='x \"", "", "<a href='x \"", ""],
				["<a href and no =", "", "<a href ", ""],
				["<a href and many blanks", "<a href", " ", ""],
				["<a href = and many blanks", "<a href =", " ", "x"],
				["an address of any length", '<a href="', "x", '">y</a>'],
				["an address that holds >", "", '<a href=">', ""],
				["an address that holds > and is closed", "", '<a href=">">', "</a>"],
				["</a and blanks", '<a href="x">', "</a ", ""],
				["whole links", "", '<a class="c" href="/x?y=1&amp;z=2">label</a> ', ""],
			],
			toText,
		);
	});

	it("is read in a time that grows as the page does: blanks, entities and the marks of a block of code", () => {
		growsAsThePage(
			[
				["spaces", "", " ", ""],
				["tabs and no-break spaces", "", "\t\u00a0", ""],
				["line breaks", "", "\n", ""],
				["a space and a line break", "", " \n", ""],
				["two line breaks and a letter", "", "\n\nx", ""],
				["spaces then a letter", "", " ", "x"],
				["line breaks at the end of a block of code, then a letter", "<pre>", "\n", "x</pre>"],
				["&a", "", "&a", ""],
				["& and letters", "&", "a", ""],
				["&#x1", "", "&#x1", ""],
				["&# and digits", "&#", "1", ""],
				["&#x and digits", "&#x", "1", ""],
				["&amp;", "", "&amp;", ""],
				["the mark of a block of code", "", "\u0000CODE1", ""],
				["the mark of a block of code and digits", "\u0000CODE", "1", ""],
				["ordinary paragraphs", "", "<p>hello <b>world</b> &amp; all</p>\n", ""],
			],
			toText,
		);
	});

	it("is read in a time that grows as the page does: the title", () => {
		growsAsThePage(
			[
				["<title", "", "<title", ""],
				["<title>", "", "<title>", ""],
				["< in a title", "<title>", "<", "</title>"],
				["blanks in a title", "<title>", " \n", "</title>"],
				["& in a title", "<title>", "&a", "</title>"],
			],
			(text) => {
				pageTitle(text);
			},
		);
	});

	it("is read in a time that grows as the page does: the results of a search", () => {
		growsAsThePage(
			[
				["results", "", '<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fe.example%2F">A <b>title</b></a><a class="result__snippet" href="x">words</a>\n', ""],
				["results and no snippet", "", '<a class="result__a" href="https://e.example/">t</a>', ""],
				["sponsored results and no snippet", "", '<a class="result__a" href="https://duckduckgo.com/y.js?x">t</a>', ""],
				["results nothing closes", "", '<a class="result__a" href="x">', ""],
				["results nothing closes, then one end", "", '<a class="result__a" href="x">', "</a>"],
				["snippets nothing closes", "", '<a class="result__snippet">', ""],
				["snippets, then one result", "", '<a class="result__snippet">s</a>', '<a class="result__a" href="x">t</a>'],
				['<a class="result__a" href="', "", '<a class="result__a" href="', ""],
				["one <a of many class names", '<a class="', "result__a ", '" href="x">t</a>'],
				["one <a of many class names and no address", '<a class="', "result__a ", '">t</a>'],
				["one <a of many classes", "<a", ' class="result__a"', ">t</a>"],
				["one <a of many classes nothing closes", "<a", ' class="result__a', ">t</a>"],
				["one <a of many addresses", '<a class="result__a"', ' href="x"', ">t</a>"],
				["one <a of many addresses nothing closes", '<a class="result__a"', ' href="x', ">t</a>"],
				["many <a, one >", "", "<a ", 'class="result__a" href="x">t</a>'],
				["<a", "", "<a ", ""],
				["< in a title", '<a class="result__a" href="x">', "<", "</a>"],
				["</a", "", "</a", ""],
				["</a>", "", "</a>", ""],
				["<a></a>", "", "<a></a>", ""],
				["</a> then one result", "", "</a>", '<a class="result__a" href="x">t</a>'],
			],
			(text) => {
				parseDuckDuckGoResults(text, 20);
			},
		);
	});
});

describe("the text made of a page, whatever the address of the page", () => {
	/** The address of a page, as long as asked: a server makes its query as long as a header may be, by a redirect that changes nothing else. */
	const address = (length: number): string => {
		const start = "http://127.0.0.1:8080/docs/page?q=";
		return start + "q".repeat(Math.max(0, length - start.length));
	};
	/** As short as addresses are, the longest a link is completed against, one character more, and as long as a header may be. */
	const ADDRESSES = [34, 300, 301, 15_000];
	/** What web_fetch returns of a text by itself (`DEFAULT_MAX_CHARS`): the links of a small page may add as much. */
	const RETURNED = 40_000;
	const links: Shape[] = [
		["links to the page itself", "", '<a href="">x</a>', ""],
		["links to a part of the page", "", '<a href="?p=1">x</a>', ""],
		["links to another page of the site", "", '<a href="/y">x</a>', ""],
		["links to a page beside this one", "", '<a href="y">x</a>', ""],
		["links written whole", "", '<a href="https://e.example/">x</a>', ""],
		["links whose address is written otherwise once whole", "", '<a href="é é">x</a>', ""],
	];
	const others: Shape[] = [
		["blocks of code", "", "<pre></pre>", ""],
		["headings", "", "<h1>x</h1>", ""],
		["items of a list", "", "<li>", ""],
		["cells of a table", "", "</td>", ""],
		["entities", "", "&amp;", ""],
	];

	it("is no longer than the page makes it: the page, and as much again for its links written whole, under an address of any length", () => {
		for (const shape of [...links, ...others]) {
			for (const length of ADDRESSES) {
				// From the smallest page on: a text that grows with the address stops the test before the largest is made.
				for (const size of [LARGEST / 1024, LARGEST / 64, LARGEST / 4]) {
					const html = page(shape, size);
					const text = htmlToText(html, address(length));
					const most = html.length + Math.max(html.length, RETURNED) + 1000;
					assert.ok(text.length <= most, `${shape[0]}: a page of ${html.length} characters under an address of ${length} makes a text of ${text.length} characters, ${(text.length / html.length).toFixed(1)} times the page`);
				}
			}
		}
		// One link whose address is six times as long once written whole: the text is that link, whatever the address of the page.
		for (const length of ADDRESSES) {
			const html = page(["one link of a long address", '<a href="', "é", '">x</a>'], LARGEST / 64);
			assert.ok(htmlToText(html, address(length)).length <= 7 * html.length, `one link of a long address under an address of ${length}`);
		}
	});

	it("is no longer than what is kept of it asks for: links are written whole up to the characters the caller keeps, and stay as the page writes them after", () => {
		const html = Array.from({ length: 10 }, (_, index) => `<p><a href="/p${index}">link ${index}</a></p>`).join("");
		const base = "https://docs.example/guide/";
		const whole = (index: number): string => `[link ${index}](https://docs.example/p${index})`;
		const written = (index: number): string => `[link ${index}](/p${index})`;
		const lines = (count: number): string => Array.from({ length: 10 }, (_, index) => (index < count ? whole(index) : written(index))).join("\n\n");
		// Each link written whole adds the twenty characters of the site.
		assert.equal(htmlToText(html, base), lines(10));
		assert.equal(htmlToText(html, base, 60), lines(3));
		assert.equal(htmlToText(html, base, 61), lines(4));
		assert.equal(htmlToText(html, base, 0), lines(0));
		// A page of the size web_fetch returns of itself, all links: every link of what is returned is whole.
		const many = '<a href="/y">x</a> '.repeat(4000);
		const text = htmlToText(many, base, RETURNED);
		assert.ok(text.length > RETURNED, `${text.length} characters`);
		assert.doesNotMatch(text.slice(0, RETURNED), /\]\(\/y\)/);
		assert.match(text, /\]\(\/y\)$/);
	});

	it("gives the links of a page as the page writes them under an address longer than links are completed against, and whole under any other", () => {
		const html = '<p><a href="/a">a</a> <a href="b?c=1">b</a> <a href="">here</a> <a href="HTTPS://E.example/x">x</a> <a href="#top">top</a></p>';
		const short = address(300);
		assert.equal(short.length, 300);
		assert.equal(htmlToText(html, short), `[a](http://127.0.0.1:8080/a) [b](http://127.0.0.1:8080/docs/b?c=1) [here](${short}) [x](https://e.example/x) top`);
		assert.equal(htmlToText(html, address(301)), "[a](/a) [b](b?c=1) [here]() [x](https://e.example/x) top");
		// Generated pages: under an address too long the text is the one the patterns state for a page whose address is not known.
		const pick = numbers(86420);
		const pieces = ['<a href="/x">', '<a href="y?z=1&amp;w=2">', "<a href=''>", '<a href="https://e.example/p">', '<a href="#t">', '<a href="mailto:x@e.example">', "</a>", "label", "<b>x</b>", " ", "<p>", "</p>", "<li>", "&amp;"];
		for (let count = 0; count < 20_000; count++) {
			const text = Array.from({ length: 1 + pick(12) }, () => pieces[pick(pieces.length)]).join("");
			assert.equal(htmlToText(text, address(301)), htmlToTextAsPatterns(text, undefined), JSON.stringify(text));
			assert.equal(htmlToText(text, short), htmlToTextAsPatterns(text, short), JSON.stringify(text));
		}
	});

	it("is read in a time that grows as the page does, under an address of any length: links", () => {
		for (const length of [300, 15_000]) {
			const base = address(length);
			growsAsThePage(links, (text) => {
				htmlToText(text, base);
			});
		}
	});

	it("is made in a memory the page bounds: the largest page web_fetch reads, all links, in a process whose heap is an eighth of a gigabyte", () => {
		// A process of its own: one that runs out of memory ends, and takes nothing with it. Its heap is forty times the page.
		for (const length of [34, 300, 15_000]) {
			const script = [
				`import { htmlToText } from ${JSON.stringify(pathToFileURL(path.join(WEB, "html.ts")).href)};`,
				`const html = '<a href="">x</a>'.repeat(${LARGEST} / 16);`,
				`const text = htmlToText(html, ${JSON.stringify(address(length))});`,
				"console.log(JSON.stringify({ characters: text.length }));",
			].join("\n");
			const run = spawnSync(process.execPath, ["--max-old-space-size=128", "--input-type=module", "-e", script], { encoding: "utf8", timeout: 120_000 });
			assert.equal(run.status, 0, `under an address of ${length} characters the conversion ended with ${run.status ?? run.signal}: ${run.stderr.replace(/\s+/g, " ").slice(0, 300)}`);
			const { characters } = JSON.parse(run.stdout) as { characters: number };
			assert.ok(characters <= 2 * LARGEST + 1000, `${characters} characters under an address of ${length}`);
		}
	});
});

/**
 * The regular expression literals of a source, as written. A `/` starts one where a value may
 * stand: not after a name, a number, a `)` or a `]`, where it divides. Strings, the text of a
 * template and comments hold none.
 */
function regularExpressions(source: string): string[] {
	const found: string[] = [];
	let last = "";
	const endOfString = (at: number, quote: string): number => {
		for (let index = at + 1; index < source.length; index++) {
			if (source[index] === "\\") index++;
			else if (source[index] === quote) return index + 1;
		}
		return source.length;
	};
	const endOfTemplate = (at: number): number => {
		for (let index = at + 1; index < source.length; index++) {
			if (source[index] === "\\") index++;
			else if (source[index] === "`") return index + 1;
			else if (source[index] === "$" && source[index + 1] === "{") index = code(index + 2, true) - 1;
		}
		return source.length;
	};
	/** Reads code from a place on; inside a template, up to the brace that ends the value. Gives the place after it. */
	function code(at: number, inTemplate: boolean): number {
		let depth = 0;
		let index = at;
		while (index < source.length) {
			const character = source[index];
			if (character === '"' || character === "'" || character === "`") {
				index = character === "`" ? endOfTemplate(index) : endOfString(index, character);
				last = character;
			} else if (character === "/" && source[index + 1] === "/") {
				const end = source.indexOf("\n", index);
				index = end === -1 ? source.length : end;
			} else if (character === "/" && source[index + 1] === "*") {
				const end = source.indexOf("*/", index + 2);
				index = end === -1 ? source.length : end + 2;
			} else if (character === "/" && !/[\w$)\]]/.test(last)) {
				let end = index + 1;
				for (let inClass = false; end < source.length && (inClass || source[end] !== "/"); end++) {
					if (source[end] === "\\") end++;
					else if (source[end] === "[") inClass = true;
					else if (source[end] === "]") inClass = false;
				}
				end++;
				while (/[a-z]/.test(source[end] ?? "")) end++;
				found.push(source.slice(index, end));
				index = end;
				last = "/";
			} else {
				if (inTemplate && character === "}" && depth === 0) return index + 1;
				if (inTemplate && character === "{") depth++;
				if (inTemplate && character === "}") depth--;
				if (!/\s/.test(character)) last = character;
				index++;
			}
		}
		return source.length;
	}
	code(0, false);
	return found;
}

/**
 * Every regular expression of the web tools, with what keeps a page from making it read a
 * character more than a bounded number of times. One that is added without a line here fails
 * the test below: it gets its line, and pages built against it in the tests above.
 */
const BOUNDED: Record<string, string> = {
	// html.ts
	"/&(#x[0-9a-f]+|#\\d+|[a-z]+);/gi": "from a `&`, the letters or digits up to the next `&`, which no other start shares",
	"/<[^>]+>/g": "run by replaceTags, up to the last `>`: from a `<` the scan ends at a `>`, and goes on after it",
	"/<li\\b[^>]*>/gi": "run by replaceTags, as above",
	"/<(br|hr)\\b[^>]*\\/?>/gi": "run by replaceTags, as above",
	"/\\s+/g": "a run of blanks is one match",
	"/>/g": "one character; asked through ahead, which keeps the answer for the positions before it",
	"/[\"']/g": "one character; asked through ahead",
	"/href\\s*=\\s*[\"']/gi": "from an `href`, the blanks that follow it, which no other start shares; asked through ahead",
	"/<a\\b/gi": "three characters",
	"/<!--/g": "four characters",
	"/-->/g": "three characters",
	"/<(script|style|noscript|svg|head|template|iframe)\\b/gi": "a name",
	"/<\\/(script|style|noscript|svg|head|template|iframe)\\s*>/gi": "a name and the blanks that follow it, which no other start shares",
	"/<pre\\b/gi": "a name",
	"/<\\/pre\\s*>/gi": "a name and the blanks that follow it",
	"/<h([1-6])\\b/gi": "a name",
	"/<\\/h([1-6])\\s*>/gi": "a name and the blanks that follow it",
	"/<\\/a\\s*>/gi": "a name and the blanks that follow it",
	"/<code\\b/gi": "a name",
	"/<\\/code\\s*>/gi": "a name and the blanks that follow it",
	"/<\\/(p|div|section|article|header|footer|main|aside|nav|ul|ol|table|tr|blockquote|dd|dt|figure)\\s*>/gi": "a name and the blanks that follow it",
	"/<\\/(td|th)\\s*>/gi": "a name and the blanks that follow it",
	"/[ \\t\\f\\v\\u00a0]+/g": "a run of blanks is one match",
	"/ ?\\n ?/g": "three characters at most",
	"/\\n{3,}/g": "a run of line breaks is one match, or fails after two",
	"/\\u0000CODE(\\d+)\\u0000/g": "from a mark, the digits that follow it, which no other start shares",
	'/class="/gi': "seven characters",
	'/href="/gi': "six characters",
	"/<\\/a>/gi": "four characters",
	"/<a\\b([^<>]*)>/gi": "from an `<a`, up to the next `<` or `>`, which no other start shares",
	"/\\bresult__a\\b/i": "a word, looked for in the value of one attribute",
	"/\\bresult__snippet\\b/i": "a word, looked for in the value of one attribute",
	"/^https?:\\/\\/(www\\.)?duckduckgo\\.com\\/y\\.js/": "held to the start of an address",
	// index.ts
	"/\\.$/": "one character, in the name of a host",
	"/^(text\\/|application\\/(json|xml|xhtml\\+xml|javascript|ld\\+json))/": "held to the start of a header",
	"/^\\s*<(!doctype|html)/i": "held to the start of the body: the blanks it starts with are read once",
	"/result__a/": "a word",
};

describe("the regular expressions of the web tools", () => {
	it("are each listed with what bounds its reading of a page: none is added unseen, and none is built from text", () => {
		const sources = readdirSync(WEB)
			.filter((name) => name.endsWith(".ts"))
			.map((name) => readFileSync(path.join(WEB, name), "utf8"));
		assert.ok(sources.length >= 2, `${sources.length} sources`);
		const written = [...new Set(sources.flatMap(regularExpressions))];
		assert.ok(written.length >= 20, `${written.length} regular expressions were found: the sources are not read as they should be`);
		assert.deepEqual(written.filter((pattern) => !(pattern in BOUNDED)), [], "regular expressions of extensions/web that nothing here bounds");
		assert.deepEqual(Object.keys(BOUNDED).filter((pattern) => !written.includes(pattern)), [], "regular expressions listed here that extensions/web no longer holds");
		for (const source of sources) assert.ok(!/\bRegExp\s*\(/.test(source), "a regular expression is built from text");
	});
});

/**
 * A generator of numbers that gives the same ones at each run (mulberry32). Each number takes
 * every bit of the state: the remainder of a state that is only multiplied and added to
 * repeats after a few draws, and the texts made from it are a few shapes over and over.
 */
function numbers(seed: number): (below: number) => number {
	let state = seed >>> 0;
	return (below) => {
		state = (state + 0x6d2b79f5) >>> 0;
		let mixed = Math.imul(state ^ (state >>> 15), state | 1);
		mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
		return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * below);
	};
}

describe("the text of a page", () => {
	it("is the one the patterns state, on generated pages whose elements are closed", () => {
		const pick = numbers(12345);
		const words = ["alpha", "beta &amp; gamma", "x &lt; y", "caf&eacute;", "&#x41;&#66;", "a  b", "  ", "1 2", "a\n\n\n\nb", "&nbsp;c", "tab\there"];
		const word = (): string => words[pick(words.length)];
		const element = (depth: number): string => {
			const inner = (): string => (depth > 3 ? word() : Array.from({ length: 1 + pick(3) }, () => (pick(2) ? word() : element(depth + 1))).join(" "));
			switch (pick(17)) {
				case 0:
					return `<a class="c" href="${["/x", "#top", "https://e.example/p?q=1&amp;r=2", "javascript:void(0)", "rel/../p", "", "a>b", "mailto:x@e.example"][pick(8)]}">${inner()}</a>`;
				case 1:
					return `<A HREF = '${["/y", "?q"][pick(2)]}' title="t">${word()}</A >`;
				case 2: {
					const level = 1 + pick(6);
					return `<h${level} id="h">${inner()}</h${level}>`;
				}
				case 3:
					return `<pre class="x"><code>${word()}\n${word()}\n\n</code></pre>`;
				case 4:
					return `<code>${inner()}</code>`;
				case 5:
					return `<ul><li>${word()}</li><li class="i">${inner()}</li></ul>`;
				case 6:
					return ["<br/>", "<br>", "<hr>", "<BR />"][pick(4)];
				case 7:
					return `<script type="t">var a = 1 < 2 && "</div>";</script>`;
				case 8:
					return "<style>p > a { color: red }</style>";
				case 9:
					return `<!-- ${word()} -->`;
				case 10:
					return `<table><tr><td>${word()}</td><th>${inner()}</th></tr></table>`;
				case 11:
					return `<noscript><iframe src="x"></iframe></noscript>`;
				case 12:
					return `<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>`;
				case 13:
					return `<a name="anchor">${word()}</a>`;
				case 14:
					return `<p>${inner()}</p>`;
				case 15:
					return `<div class="k">${inner()}</div>`;
				default:
					return `<span>${inner()}</span>`;
			}
		};
		for (let count = 0; count < 20_000; count++) {
			const html = `<html><head><title>T</title></head><body>${Array.from({ length: 1 + pick(6) }, () => element(0)).join("\n")}</body></html>`;
			assert.equal(htmlToText(html, "https://e.example/dir/"), htmlToTextAsPatterns(html, "https://e.example/dir/"), JSON.stringify(html));
		}
	});

	it("is the one the patterns state, on generated texts where nothing has to be closed", () => {
		const pick = numbers(54321);
		const pieces = [
			"<", ">", "</", "/>", "<!--", "-->", "<!-->", "<a", "<a ", "</a>", "</a >", "</A\n>", "href", "href=", " href = ", '"', "'", "=", " ", "\n", "\n\n\n", "\t", "x", "y z", "&amp;", "&", ";", "#",
			"<pre>", "<pre", "</pre>", "<code>", "</code>", "<h1>", "<h2 ", "</h1>", "</h2>", "<li>", "<li", "<br>", "<br", "<hr/>", "<p>", "</p>", "</p ", "</td>", "</th >", "<script>", "<script", "</script>", "</SCRIPT >",
			"<style", "</style>", "<head>", "</head>", "<svg", "</svg>", "<b>", "</b>", "<title>", "</title>", "javascript:", "/x", "\u0000CODE0\u0000", "\u00a0",
			"HREF='", ' href="/p"', "<A", "<pre\n>", "</pre >", "<h3>", "</h3>", "<code ", "<!", "--", "<noscript>", "</noscript>", "<iframe", "</iframe>", "<template>", "</template>",
		];
		for (let count = 0; count < 120_000; count++) {
			// Half of the texts are made of a few pieces only: the same ones then meet in every order.
			const few = Array.from({ length: 2 + pick(5) }, () => pieces[pick(pieces.length)]);
			const from = count % 2 === 0 ? pieces : few;
			const html = Array.from({ length: 1 + pick(16) }, () => from[pick(from.length)]).join("");
			assert.equal(htmlToText(html, "https://e.example/dir/"), htmlToTextAsPatterns(html, "https://e.example/dir/"), JSON.stringify(html));
		}
	});

	it("is the one the patterns state, on generated links nothing has to close", () => {
		const pick = numbers(97531);
		// The parts of a link, and what may stand between them. A text is made of the parts and of three of the others: the parts then meet in every order.
		const parts = ["<a", "<a ", "href=", " href = ", '"', "'", ">", "</a>", "x"];
		const others = ["<A\n", " ", "href", "HREF=", "<", "/y", "#z", "javascript:", "</a >", "<b>", "=", "\n", "&amp;", "<pre>", "</pre>", "<code>", "</code>", "<h1>", "</h1>", "<!--", "-->"];
		for (let count = 0; count < 60_000; count++) {
			const pieces = [...parts, ...Array.from({ length: 3 }, () => others[pick(others.length)])];
			const html = Array.from({ length: 1 + pick(18) }, () => pieces[pick(pieces.length)]).join("");
			assert.equal(htmlToText(html, "https://e.example/dir/"), htmlToTextAsPatterns(html, "https://e.example/dir/"), JSON.stringify(html));
		}
		// A link in its order, each of its parts one of a few: among them none, and the ones that end the tag or the address too early or never.
		const slots = [
			["<a", "<a", "<A", "<ab", "x<a"],
			[" ", "", "\n", " x ", ">", " >", " <"],
			["href=", " href = ", "HREF=", "href", "", "href =\n"],
			['"', "'", "", "="],
			["", "x", "/y", "#z", ">", "<", "javascript:x", "a b"],
			['"', "'", ""],
			["", " ", ">", " x>", "<", "> >", ' href="/z">'],
			["", "x", "<b>x</b>", " ", "&amp;"],
			["</a>", "</a >", "", "</A\n>", "<", "</b>"],
		];
		for (let count = 0; count < 60_000; count++) {
			const html = Array.from({ length: 1 + pick(3) }, () => slots.map((slot) => slot[pick(slot.length)]).join("")).join(pick(2) === 0 ? "" : " ");
			assert.equal(htmlToText(html, "https://e.example/dir/"), htmlToTextAsPatterns(html, "https://e.example/dir/"), JSON.stringify(html));
		}
	});

	it("gives the results of a search the patterns state, on generated pages of results", () => {
		const pick = numbers(2468);
		const titles = ["Pi <b>docs</b>", "A &amp; B", "  spaced\n title ", "plain", "<span>x</span> y"];
		const targets = ["//duckduckgo.com/l/?uddg=https%3A%2F%2Fpi.dev%2Fdocs&amp;rut=abc", "https://e.example/a?b=1&amp;c=2", "https://duckduckgo.com/y.js?ad_domain=ads.example", "/relative", "https://www.duckduckgo.com/y.js?x"];
		const others = ['rel="nofollow"', 'data-x="1"', 'id="r"', 'target="_blank"'];
		const anchor = (name: string, body: string): string => {
			const before = Array.from({ length: pick(3) }, () => others[pick(others.length)]);
			const after = Array.from({ length: pick(2) }, () => others[pick(others.length)]);
			const classes = [name, `${name} extra`, `first ${name}`, `first ${name} last`][pick(4)];
			return `<a ${[...before, `class="${classes}"`, `href="${targets[pick(targets.length)]}"`, ...after].join(" ")}>${body}</a>`;
		};
		for (let count = 0; count < 5000; count++) {
			const html = Array.from({ length: pick(8) }, () => {
				const snippet = pick(3) === 0 ? "" : `\n<a class="result__url" href="/u">e.example</a>${anchor("result__snippet", "The <b>words</b> of it.")}`;
				return `<div class="result"><h2>${anchor("result__a", titles[pick(titles.length)])}</h2>${snippet}</div>`;
			}).join("\n<a href=\"/other\">other</a>\n");
			const limit = 1 + pick(10);
			assert.deepEqual(parseDuckDuckGoResults(html, limit), searchResultsAsPatterns(html, limit), JSON.stringify(html));
		}
	});

	it("reads the results of a search tag by tag where the patterns read two tags as one: a tag that meets another `<` before its `>` is no link, and gives its class to no other", () => {
		// The patterns read the two tags as one link: the class of the first, the address of the second. Read on its own, the first has no end and the second is no result.
		const shape = 'T<a  class="result__a"<a class="x" href="https://g.example/" class="result__a"></a><b>';
		assert.deepEqual(searchResultsAsPatterns(shape, 20), [{ title: "", url: "https://g.example/", snippet: "" }]);
		assert.deepEqual(parseDuckDuckGoResults(shape, 20), []);
		// A result behind such a tag is read as the link it is, where the patterns take it for the title of the one they made.
		const behind = `<a class="result__a"<a class="x" href="https://g.example/">T<a class="result__a" href="https://j.example/">J</a>`;
		assert.deepEqual(searchResultsAsPatterns(behind, 20), [{ title: "TJ", url: "https://g.example/", snippet: "" }]);
		assert.deepEqual(parseDuckDuckGoResults(behind, 20), [{ title: "J", url: "https://j.example/", snippet: "" }]);
		// Pages of results whose tags are cut anywhere: the two readings differ only on a page that holds that shape, and every result read is the address of a link whose tag is whole and holds the class.
		const pick = numbers(1357);
		const pieces = [
			'<a class="result__a" href="https://a.example/">', '<a href="https://b.example/" class="result__a">', '<a class="result__a" title=">" href="https://c.example/">', '<a class="result__snippet">', "</a>", "<b>", "</b>", "T", "<", ">", '"',
			' href="https://d.example/"', ' class="result__a"', "<a ", "\n", "&amp;", '<a class="result__a" href="https://e.example/" href="https://f.example/">', '<a class="x" href="https://g.example/" class="result__a">',
			'<a class="result__a"href="https://h.example/">', '<A CLASS="result__a" HREF="https://i.example/">', '<a class="result__a result__snippet" href="https://j.example/">',
		];
		let narrower = 0;
		for (let count = 0; count < 60_000; count++) {
			const html = Array.from({ length: 1 + pick(10) }, () => pieces[pick(pieces.length)]).join("");
			const read = parseDuckDuckGoResults(html, 20);
			const stated = searchResultsAsPatterns(html, 20);
			const whole = [...html.matchAll(/<a\b([^<>]*)>/gi)].map((tag) => tag[1].toLowerCase());
			for (const result of read) {
				assert.ok(
					whole.some((attributes) => /\bresult__a\b/.test(attributes) && attributes.includes(`href="${result.url}"`)),
					`a result that is the address of no whole link of the class: ${JSON.stringify(result)} of ${JSON.stringify(html)}`,
				);
			}
			if (JSON.stringify(read) === JSON.stringify(stated)) continue;
			narrower++;
			assert.match(html, /<a\b[^<>]*</i, `the readings differ on a page without the shape: ${JSON.stringify(html)}`);
		}
		assert.ok(narrower > 0, "no generated page holds the shape");
	});
});

describe("the address web_fetch asks, once a call was let through on its address", () => {
	/** What each server was asked, in order. */
	const asked: string[] = [];
	const servers: Server[] = [];
	const listen = async (handler: RequestListener): Promise<number> => {
		const server = createServer(handler);
		servers.push(server);
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		return (server.address() as AddressInfo).port;
	};
	let base = "";
	let other = "";
	/** The characters of the query a server adds to an address by a redirect, and the page it then gives: links to itself. */
	const LONG_QUERY = 15_000;
	const PAGE_OF_LINKS = `<html><body>${'<a href="">x</a>'.repeat(1024)}</body></html>`;
	before(async () => {
		// Another service of the same machine: the same host, another port.
		const otherPort = await listen((request, response) => {
			asked.push(`other:${request.url}`);
			response.writeHead(200, { "content-type": "text/plain" }).end("ANOTHER SERVICE");
		});
		other = `http://127.0.0.1:${otherPort}`;
		const redirects: Record<string, string> = {
			"/docs/go": "/admin/export?all=1",
			"/docs/port": `${other}/docs/port`,
			"/docs/dir": "/docs/dir/",
			"/docs/slash/": "/docs/slash",
			"/docs/q": "/docs/q?lang=fr",
			"/docs/walk": "/docs/walk/",
			"/docs/walk/": "/docs/walk//",
			"/docs/up": "../admin/export",
			"/docs/deeper": "/docs/deeper/more",
			// The same address with a query as long as a header may be: such a redirect is followed.
			"/docs/long": `/docs/long?${"q".repeat(LONG_QUERY)}`,
		};
		const port = await listen((request, response) => {
			asked.push(`main:${request.url}`);
			const location = redirects[request.url ?? ""];
			if (location !== undefined) response.writeHead(302, { location }).end();
			else if (request.url?.startsWith("/docs/long?")) response.writeHead(200, { "content-type": "text/html" }).end(PAGE_OF_LINKS);
			else if (request.url === "/docs/links") response.writeHead(200, { "content-type": "text/html" }).end(PAGE_OF_LINKS.replaceAll('href=""', 'href="/y"'));
			else response.writeHead(200, { "content-type": "text/plain" }).end(`page ${request.url}`);
		});
		base = `http://127.0.0.1:${port}`;
	});
	after(() => {
		for (const server of servers) server.close();
	});
	/** The requests a download makes, and what it gives or where it says the address leads. */
	const fetched = async (address: string): Promise<{ requests: string[]; body?: string; finalUrl?: string; leadsTo?: string; message?: string }> => {
		const from = asked.length;
		try {
			const page = await web.download(`${base}${address}`, undefined);
			return { requests: asked.slice(from), body: page.body, finalUrl: page.finalUrl };
		} catch (error) {
			if (!(error instanceof web.RedirectElsewhere)) throw error;
			return { requests: asked.slice(from), leadsTo: error.target, message: error.message };
		}
	};

	it("is not another path of the host: a redirect to one is not followed, and where it leads is said", async () => {
		assert.deepEqual(await fetched("/docs/go"), { requests: ["main:/docs/go"], leadsTo: `${base}/admin/export?all=1`, message: `${base}/docs/go redirects elsewhere: ${base}/admin/export?all=1` });
		assert.deepEqual((await fetched("/docs/up")).requests, ["main:/docs/up"]);
		assert.deepEqual((await fetched("/docs/deeper")).requests, ["main:/docs/deeper"]);
	});

	it("is not another port of the host: a redirect to one is not followed, and where it leads is said", async () => {
		assert.deepEqual(await fetched("/docs/port"), { requests: ["main:/docs/port"], leadsTo: `${other}/docs/port`, message: `${base}/docs/port redirects elsewhere: ${other}/docs/port` });
	});

	it("is the same address with a slash more or less at its end, or another query: such a redirect is followed", async () => {
		assert.deepEqual(await fetched("/docs/dir"), { requests: ["main:/docs/dir", "main:/docs/dir/"], body: "page /docs/dir/", finalUrl: `${base}/docs/dir/` });
		assert.deepEqual(await fetched("/docs/slash/"), { requests: ["main:/docs/slash/", "main:/docs/slash"], body: "page /docs/slash", finalUrl: `${base}/docs/slash` });
		assert.deepEqual(await fetched("/docs/q"), { requests: ["main:/docs/q", "main:/docs/q?lang=fr"], body: "page /docs/q?lang=fr", finalUrl: `${base}/docs/q?lang=fr` });
	});

	it("is held to the address that was asked at every step: redirects that each add a slash do not walk away from it", async () => {
		assert.deepEqual(await fetched("/docs/walk"), { requests: ["main:/docs/walk", "main:/docs/walk/"], leadsTo: `${base}/docs/walk//`, message: `${base}/docs/walk/ redirects elsewhere: ${base}/docs/walk//` });
	});

	it("is the same host, port and path, over https when it was asked over http and never the other way", () => {
		const stays = (from: string, to: string): boolean | undefined => web.staysOnAddress?.(new URL(from), new URL(to));
		const followed: [string, string][] = [
			["http://site.example/docs", "https://site.example/docs"],
			["http://site.example/docs", "https://site.example/docs/"],
			["http://site.example:8080/docs", "https://site.example:8080/docs"],
			["https://site.example/docs", "https://SITE.example./docs?page=2#top"],
			["https://site.example/docs/", "https://site.example:443/docs"],
			["http://site.example/", "http://site.example:80"],
		];
		const reported: [string, string][] = [
			["https://site.example/docs", "http://site.example/docs"],
			["http://site.example/docs", "https://site.example:8443/docs"],
			["http://site.example:8080/docs", "https://site.example/docs"],
			["https://site.example/docs", "https://site.example:444/docs"],
			["https://site.example/docs", "https://www.site.example/docs"],
			["https://site.example/docs", "https://site.example/docs/more"],
			["https://site.example/docs/more", "https://site.example/docs"],
			["https://site.example/docs", "https://site.example/docs//"],
			["https://site.example/docs", "https://site.example/Docs"],
			["https://site.example/docs", "https://site.example/"],
			["https://site.example/docs/a", "https://site.example/docs/b"],
		];
		for (const [from, to] of followed) assert.equal(stays(from, to), true, `${from} -> ${to}`);
		for (const [from, to] of reported) assert.equal(stays(from, to), false, `${from} -> ${to}`);
	});

	it("is named in the result of the tool, which says the redirect leads elsewhere: the next call is the model's, and is judged on that address", async () => {
		interface Tool {
			name: string;
			execute(id: string, params: { url: string }, signal: AbortSignal | undefined): Promise<{ content: { text: string }[]; details: Record<string, unknown> }>;
		}
		const tools = new Map<string, Tool>();
		web.default({ registerTool: (tool: Tool) => tools.set(tool.name, tool) } as never);
		const from = asked.length;
		const result = await tools.get("web_fetch")?.execute("call", { url: `${base}/docs/go` }, undefined);
		assert.equal(result?.content[0].text, `${base}/docs/go redirects elsewhere and was not followed:\n${base}/admin/export?all=1\nCall web_fetch on that URL to read it.`);
		assert.deepEqual(result?.details, { url: `${base}/docs/go`, characters: 0, truncated: false, redirectedTo: `${base}/admin/export?all=1` });
		assert.deepEqual(asked.slice(from), ["main:/docs/go"]);
	});

	it("is not what the text of the page is made of: a server that makes the address long by a redirect gets the text of its page, and no more", async () => {
		interface Tool {
			name: string;
			execute(id: string, params: { url: string; maxChars?: number }, signal: AbortSignal | undefined): Promise<{ content: { text: string }[]; details: { url: string; characters: number; truncated: boolean } }>;
		}
		const tools = new Map<string, Tool>();
		web.default({ registerTool: (tool: Tool) => tools.set(tool.name, tool) } as never);
		const long = `${base}/docs/long?${"q".repeat(LONG_QUERY)}`;
		for (const maxChars of [undefined, 1_000_000_000]) {
			const from = asked.length;
			const result = await tools.get("web_fetch")?.execute("call", { url: `${base}/docs/long`, ...(maxChars === undefined ? {} : { maxChars }) }, undefined);
			assert.deepEqual(asked.slice(from).map((request) => request.slice(0, 20)), ["main:/docs/long", "main:/docs/long?qqqq"], "the redirect is followed");
			assert.equal(result?.details.url, long);
			// 1024 links of five characters once read, each `[x]()` and a few more: not 1024 times the address.
			assert.ok((result?.details.characters ?? 0) <= 2 * PAGE_OF_LINKS.length, `${result?.details.characters} characters made of a page of ${PAGE_OF_LINKS.length} under an address of ${long.length}, asked for ${maxChars ?? "what web_fetch returns of itself"}`);
			assert.ok((result?.content[0].text.length ?? 0) <= long.length + 2 * PAGE_OF_LINKS.length + 100, `${result?.content[0].text.length} characters returned`);
			assert.ok(result?.content[0].text.startsWith(`Source: ${long}\n\n[x](`), result?.content[0].text.slice(-60));
		}
		// The text is made for what is kept of it: of 1024 links to another page of the site, the ones returned are whole, and the ones after stay as the page writes them.
		const written = "[x](/y)".repeat(1024).length;
		const kept = await tools.get("web_fetch")?.execute("call", { url: `${base}/docs/links`, maxChars: 1000 }, undefined);
		assert.equal(kept?.details.truncated, true);
		assert.ok((kept?.details.characters ?? 0) <= written + 1000 + base.length, `${kept?.details.characters} characters made for 1000 to return, of a page that writes ${written}`);
		assert.doesNotMatch((kept?.content[0].text ?? "").slice(0, 1000), /\]\(\/y\)/);
		const whole = await tools.get("web_fetch")?.execute("call", { url: `${base}/docs/links` }, undefined);
		assert.equal(whole?.details.truncated, false);
		assert.equal(whole?.content[0].text, `Source: ${base}/docs/links\n\n${`[x](${base}/y)`.repeat(1024)}`);
	});
});
