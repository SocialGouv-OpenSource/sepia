/**
 * The tree the page reads an answer's Markdown into (gui/page/markdown.js): what each construct
 * becomes, what hostile text becomes, the bounds of its nesting and of its tables, and its cost,
 * held at several sizes by the processor time of the thread.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Block, MAX_COLUMNS, MAX_DEPTH, MAX_ROWS, parse, type Span } from "../gui/page/markdown.js";

/** The spans one inside the other at most: `***`, `___`, `**`, `__`, `*`, `_` (the first two each a strong and an emphasis), a link, and its text. */
const DEEPEST_SPANS = 10;

const text = (value: string): Span => ({ type: "text", text: value });
const paragraph = (...children: Span[]): Block => ({ type: "paragraph", children });

/** The node types of the tree, and the keys each one has: nothing else may come out of a text. */
const BLOCK_KEYS: Record<string, string[]> = { paragraph: ["children", "type"], heading: ["children", "level", "type"], quote: ["children", "type"], list: ["items", "ordered", "start", "type"], code: ["language", "text", "type"], table: ["align", "head", "rows", "type"] };
const SPAN_KEYS: Record<string, string[]> = { text: ["text", "type"], emphasis: ["children", "type"], strong: ["children", "type"], inlineCode: ["text", "type"], link: ["children", "source", "type", "url"] };

/** The deepest nesting of containers and of spans of a tree, each node held to its closed type. */
function shape(blocks: Block[]): { containers: number; spans: number } {
	let containers = 0;
	let spans = 0;
	const span = (node: Span, depth: number) => {
		assert.deepEqual(Object.keys(node).sort(), SPAN_KEYS[node.type], JSON.stringify(node).slice(0, 200));
		spans = Math.max(spans, depth);
		if ("children" in node) for (const child of node.children) span(child, depth + 1);
	};
	const block = (node: Block, depth: number) => {
		assert.deepEqual(Object.keys(node).sort(), BLOCK_KEYS[node.type], JSON.stringify(node).slice(0, 200));
		containers = Math.max(containers, depth);
		if (node.type === "quote") for (const child of node.children) block(child, depth + 1);
		else if (node.type === "list") for (const item of node.items) { assert.deepEqual(Object.keys(item).sort(), ["children", "type"]); for (const child of item.children) block(child, depth + 1); }
		else if (node.type === "paragraph" || node.type === "heading") for (const child of node.children) span(child, 1);
		else if (node.type === "table") for (const cell of [...node.head, ...node.rows.flat()]) for (const child of cell) span(child, 1);
		else assert.equal(typeof node.text, "string");
	};
	for (const node of blocks) block(node, 0);
	return { containers, spans };
}

describe("the Markdown tree of the page", () => {
	it("reads each kind of block and of span into its node", () => {
		const tree = parse([
			"# Titre *un*", "###### six ##", "####### sept", "",
			"Un **gras**, un *penché*, un `code`, un [lien](https://example.com/a) et \\*rien\\*.", "suite",
			"", "- a", "- b", "  - c", "", "3. trois", "4) autre liste", "",
			"> cité", "> - dans", "", "```ts extra", "const a = 1;", "\tindent", "```", "", "    indenté", "",
			"| G | C | D | rien |", "|:--|:-:|--:|---|", "| 1 | 2 | 3 | 4 |", "| x |",
		].join("\n"));
		assert.deepEqual(tree, [
			{ type: "heading", level: 1, children: [text("Titre "), { type: "emphasis", children: [text("un")] }] },
			{ type: "heading", level: 6, children: [text("six")] },
			paragraph(text("####### sept")),
			paragraph(text("Un "), { type: "strong", children: [text("gras")] }, text(", un "), { type: "emphasis", children: [text("penché")] }, text(", un "), { type: "inlineCode", text: "code" }, text(", un "), { type: "link", url: "https://example.com/a", source: "[lien](https://example.com/a)", children: [text("lien")] }, text(" et *rien*.\nsuite")),
			{ type: "list", ordered: false, start: undefined, items: [
				{ type: "item", children: [paragraph(text("a"))] },
				{ type: "item", children: [paragraph(text("b")), { type: "list", ordered: false, start: undefined, items: [{ type: "item", children: [paragraph(text("c"))] }] }] },
			] },
			{ type: "list", ordered: true, start: 3, items: [{ type: "item", children: [paragraph(text("trois"))] }] },
			{ type: "list", ordered: true, start: 4, items: [{ type: "item", children: [paragraph(text("autre liste"))] }] },
			{ type: "quote", children: [paragraph(text("cité")), { type: "list", ordered: false, start: undefined, items: [{ type: "item", children: [paragraph(text("dans"))] }] }] },
			{ type: "code", language: "ts", text: "const a = 1;\n\tindent" },
			{ type: "code", language: "", text: "indenté" },
			{ type: "table", align: ["left", "center", "right", null], head: [[text("G")], [text("C")], [text("D")], [text("rien")]], rows: [[[text("1")], [text("2")], [text("3")], [text("4")]], [[text("x")], [], [], []]] },
		]);
		// An emphasis does not cross into a link, and code holds no emphasis.
		assert.deepEqual(parse("*a [b* c](https://x.example/) `*d*`"), [paragraph(text("*a "), { type: "link", url: "https://x.example/", source: "[b* c](https://x.example/)", children: [text("b* c")] }, text(" "), { type: "inlineCode", text: "*d*" })]);
	});
	it("keeps HTML, an image and an address of any scheme as text or as the link node the builder judges, never anything else", () => {
		const hostile = [
			'<script>alert(1)</script>', '<img src=x onerror="alert(1)">', '![image](https://evil.example/x.png)',
			'[js](javascript:alert) [data](data:text/html,x) [user](https://a@b.example/) [relative](/api/key) [call](javascript:alert(1))',
			'\x1b[2J\u202e\u200b\r',
		].join("\n\n");
		const tree = parse(hostile);
		assert.deepEqual(tree.slice(0, 3), [paragraph(text('<script>alert(1)</script>')), paragraph(text('<img src=x onerror="alert(1)">')), paragraph(text("![image](https://evil.example/x.png)"))]);
		const links = (tree[3] as { children: Span[] }).children.filter((span) => span.type === "link");
		// Every address is the text the model wrote: which of them is a link is the builder's to say.
		assert.deepEqual(links.map((link) => link.type === "link" && link.url), ["javascript:alert", "data:text/html,x", "https://a@b.example/", "/api/key"]);
		// A parenthesis ends an address: `javascript:alert(1)` is no link at all.
		assert.ok(JSON.stringify(tree[3]).includes("[call](javascript:alert(1))"));
		assert.deepEqual(tree[4], paragraph(text("\x1b[2J\u202e\u200b\r")));
		shape(tree);
	});
	it("cuts its structure on the space, the tab and the line feed alone", () => {
		// A no-break space, a carriage return, an em space: none is a blank of the structure.
		assert.deepEqual(parse("#\u00a0Titre\n-\u00a0item\n1.\u2003x\n\u00a0   - y"), [paragraph(text("#\u00a0Titre\n-\u00a0item\n1.\u2003x\n\u00a0   - y"))]);
		assert.deepEqual(parse("#\tTitre\n-\titem"), [{ type: "heading", level: 1, children: [text("Titre")] }, { type: "list", ordered: false, start: undefined, items: [{ type: "item", children: [paragraph(text("item"))] }] }]);
		// A no-break space is no blank beside a mark of emphasis either.
		assert.deepEqual(parse("*\u00a0a\u00a0*"), [paragraph({ type: "emphasis", children: [text("\u00a0a\u00a0")] })]);
		// A fence closed by a line that ends with a carriage return is not closed.
		assert.deepEqual(parse("```\nx\n```\r\ny"), [{ type: "code", language: "", text: "x\n```\r\ny" }]);
		assert.deepEqual(parse("a\r\nb"), [paragraph(text("a\r\nb"))]);
	});
	it("holds quotes and lists to MAX_DEPTH, at several sizes, keeping the rest as text, and spans no deeper than their kinds go", () => {
		// Each kind of span once inside the other: as deep as spans go.
		const deepest = "***a ___b **c __d *e _f [g](https://x.example/) f_ e* d__ c** b___ a***";
		assert.equal(shape(parse(deepest)).spans, DEEPEST_SPANS);
		for (const count of [MAX_DEPTH - 1, MAX_DEPTH, MAX_DEPTH + 1, 10 * MAX_DEPTH, 1000]) {
			for (const marker of ["> ", "- ", "1. ", "* "]) {
				const tree = parse(`${marker.repeat(count)}x`);
				const { containers } = shape(tree);
				assert.ok(containers <= MAX_DEPTH, `${JSON.stringify(marker)} × ${count}: ${containers}`);
				assert.ok(JSON.stringify(tree).includes("x"), `${JSON.stringify(marker)} × ${count} keeps its text`);
			}
			const nested = Array.from({ length: count }, (_, level) => `${"  ".repeat(level)}- ${level}`).join("\n");
			assert.ok(shape(parse(nested)).containers <= MAX_DEPTH, `nested items ${count}`);
			// The same, then each kind of span again, inside: no span holds one of its own kind.
			const spans = shape(parse(`${"***a ___b **c __d *e _f [g ".repeat(count)}x${"](https://x.example/) f_ e* d__ c** b___ a***".repeat(count)}`)).spans;
			assert.ok(spans <= DEEPEST_SPANS, `spans ${count}: ${spans}`);
		}
		// Past the bound, a quote holds its lines as text.
		const deep = parse(`${"> ".repeat(MAX_DEPTH + 2)}*x*`);
		let node: Block = deep[0];
		for (let level = 1; level < MAX_DEPTH; level++) { assert.equal(node.type, "quote"); node = (node as { children: Block[] }).children[0]; }
		assert.deepEqual(node, { type: "quote", children: [paragraph(text("> > *x*"))] });
	});
	it("holds a table to MAX_COLUMNS columns and MAX_ROWS rows, the rest of a row in its last cell and the lines after it read anew", () => {
		const table = (columns: number, rows: number) => [`|${"h|".repeat(columns)}`, `|${"-|".repeat(columns)}`, ...Array.from({ length: rows }, (_, row) => `|${`${row}|`.repeat(columns)}`)].join("\n");
		for (const columns of [1, MAX_COLUMNS - 1, MAX_COLUMNS]) assert.equal(parse(table(columns, 2))[0].type, "table", String(columns));
		for (const columns of [MAX_COLUMNS + 1, 10 * MAX_COLUMNS]) assert.deepEqual(parse(table(columns, 2)).map((block) => block.type), ["paragraph"], String(columns));
		for (const rows of [MAX_ROWS - 1, MAX_ROWS, MAX_ROWS + 1, 3 * MAX_ROWS]) {
			const tree = parse(table(2, rows));
			assert.equal(tree[0].type === "table" && tree[0].rows.length, Math.min(rows, MAX_ROWS), String(rows));
			assert.deepEqual(tree.slice(1).map((block) => block.type), rows > MAX_ROWS ? ["paragraph"] : [], String(rows));
		}
		// A row with more cells than its header keeps them in its last cell; one with fewer is filled.
		assert.deepEqual(parse("| a | b |\n|---|---|\n| 1 | 2 | 3 | 4 |\n| 5 |"), [{ type: "table", align: [null, null], head: [[text("a")], [text("b")]], rows: [[[text("1")], [text("2 | 3 | 4")]], [[text("5")], []]] }]);
		// `\|` is a pipe of the cell.
		assert.deepEqual(parse("| a \\| b |\n|---|"), [{ type: "table", align: [null], head: [[text("a | b")]], rows: [] }]);
	});
	it("reads any text in time linear in its length, at several sizes", () => {
		const cpu = (run: () => void) => {
			let best = Infinity;
			for (let round = 0; round < 3; round++) {
				const start = process.threadCpuUsage();
				run();
				const used = process.threadCpuUsage(start);
				best = Math.min(best, used.user + used.system);
			}
			return best;
		};
		let seed = 7;
		const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
		const ALPHABET = "*_[]()!`\\#>-|:~1. a\t\n";
		const generated = Array.from({ length: 6 }, () => Array.from({ length: 1 + Math.floor(random() * 6) }, () => ALPHABET[Math.floor(random() * ALPHABET.length)]).join(""));
		const SHAPES: [string, (count: number) => string][] = [
			["quote markers", (count) => `${"> ".repeat(count)}x`], ["a run of >", (count) => ">".repeat(count)], ["quoted lines", (count) => "> x\n".repeat(count)],
			["list markers", (count) => `${"- ".repeat(count)}x`], ["numbered markers", (count) => "1. ".repeat(count)],
			["indented items", (count) => Array.from({ length: count }, (_, line) => `${"  ".repeat(line % 40)}- x`).join("\n")],
			["a run of *", (count) => "*".repeat(count)], ["openers", (count) => "*a ".repeat(count)], ["closers", (count) => "a* ".repeat(count)],
			["both", (count) => "*a".repeat(count)], ["mixed runs", (count) => "*a**b***c_d__e".repeat(count)], ["underscores", (count) => "_a_b ".repeat(count)],
			["a run of [", (count) => "[".repeat(count)], ["a run of ]", (count) => "]".repeat(count)], ["open addresses", (count) => "[](".repeat(count)],
			["unclosed links", (count) => "[a](b".repeat(count)], ["links", (count) => "[a](b)".repeat(count)], ["images", (count) => "![a](b)".repeat(count)],
			["links in emphasis", (count) => `${"*[a".repeat(count)}${"](b)*".repeat(count)}`],
			["a run of backticks", (count) => "`".repeat(count)], ["backtick runs of each length", (count) => Array.from({ length: count }, (_, run) => `${"`".repeat(1 + (run % 60))}a`).join("")],
			["code spans", (count) => "`a".repeat(count)], ["backslashes", (count) => "\\".repeat(count)], ["escapes", (count) => "\\*\\[".repeat(count)],
			["a wide header", (count) => `${"|a".repeat(count)}\n${"|-".repeat(count)}`], ["rows", (count) => `|a|b|\n|-|-|\n${"|x|y|\n".repeat(count)}`],
			["pipes on every line", (count) => "a | b\n".repeat(count)], ["headings", (count) => "# x\n".repeat(count)], ["a run of #", (count) => "#".repeat(count)],
			["fences", (count) => "```\n".repeat(count)], ["fences and text", (count) => "~~~~\nx\n".repeat(count)], ["indented code", (count) => "    x\n".repeat(count)],
			["blank lines", (count) => "\n".repeat(count)], ["tabs", (count) => "\t".repeat(count)],
			...generated.map((unit, index): [string, (count: number) => string] => [`generated ${index} ${JSON.stringify(unit)}`, (count) => unit.repeat(count)]),
		];
		for (const [name, make] of SHAPES) {
			const small = make(4_000);
			const large = make(32_000);
			const ratio = (cpu(() => parse(large)) + 1) / (cpu(() => parse(small)) + 1);
			// Linear work is eight times as much for eight times the text, quadratic sixty-four.
			assert.ok(ratio < 24 || cpu(() => parse(large)) < 30_000, `${name}: ${ratio.toFixed(1)} times the time for 8 times the text`);
			const { containers, spans } = shape(parse(large));
			assert.ok(containers <= MAX_DEPTH && spans <= DEEPEST_SPANS, `${name}: ${containers} containers, ${spans} spans deep`);
		}
	});
});
