// Markdown read as a tree of closed node types, which the page's builder draws (prose.js): no
// element is made here, and no HTML is read. The structure of a text is cut on the space, the
// tab and the line feed alone: any other character, a carriage return or a no-break space among
// them, is text. HTML is text, and so is an image (`![…](…)`): nothing a text writes makes the
// page load anything.
//
// Blocks: paragraphs, ATX headings, lists, block quotes, fenced and indented code, GFM tables.
// Spans: emphasis, strong emphasis, code, links, text. Every bound holds whatever the text: the
// nesting of quotes and lists, the columns and rows of a table. Spans nest seven deep at most by
// their making: a run of `*` or `_` closes on the next run of its own character and length, so
// that no span holds one of its own kind, and a link holds no link. The work is linear in the
// text at each level of nesting, the lookups of a closing mark by bisection: no mark is ever
// searched for from each place it might start.

/** The quotes and lists one inside the other, past which what a container holds is text. */
export const MAX_DEPTH = 8;
/** The columns of a table, past which its lines are a paragraph. */
export const MAX_COLUMNS = 64;
/** The rows of a table under its header, past which the lines that follow are read anew. */
export const MAX_ROWS = 1000;

/** The characters a backslash makes text (CommonMark's ASCII punctuation). */
const PUNCTUATION = new Set("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~");
/** The characters that end the address of a link. */
const ADDRESS_ENDS = new Set([" ", "\t", "\n", "(", ")"]);
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;

const isBlank = (character) => character === " " || character === "\t" || character === "\n";
const isWordCharacter = (character) => character !== undefined && LETTER_OR_DIGIT.test(character);

function blankLine(line) {
	for (let at = 0; at < line.length; at++) if (line[at] !== " " && line[at] !== "\t") return false;
	return true;
}

/** A text without the spaces and tabs at its two ends. */
function withoutBlanksAround(text) {
	let start = 0;
	let end = text.length;
	while (start < end && (text[start] === " " || text[start] === "\t")) start++;
	while (end > start && (text[end - 1] === " " || text[end - 1] === "\t")) end--;
	return text.slice(start, end);
}

/** The columns of a line's leading spaces and tabs (a tab reaches the next multiple of four), and where its text starts. */
function indentOf(line) {
	let columns = 0;
	let index = 0;
	for (; index < line.length; index++) {
		if (line[index] === " ") columns++;
		else if (line[index] === "\t") columns += 4 - (columns % 4);
		else break;
	}
	return { columns, index };
}

/** A line without its first `count` columns of indentation; a tab cut in two leaves its other columns as spaces. */
function withoutColumns(line, count) {
	let columns = 0;
	let index = 0;
	while (index < line.length && columns < count) {
		if (line[index] === " ") { columns++; index++; continue; }
		if (line[index] !== "\t") break;
		const width = 4 - (columns % 4);
		if (columns + width > count) return " ".repeat(columns + width - count) + line.slice(index + 1);
		columns += width;
		index++;
	}
	return line.slice(index);
}

/** Lines drawn as they are, without their Markdown: what a container holds past MAX_DEPTH. */
const asText = (lines) => [{ type: "paragraph", children: [{ type: "text", text: lines.join("\n") }] }];

/** The tree of a text: its blocks. */
export function parse(text) {
	return blocks(String(text ?? "").split("\n"), 0);
}

function blocks(lines, depth) {
	const out = [];
	let paragraph;
	const flush = () => {
		if (paragraph) out.push({ type: "paragraph", children: inline(paragraph.join("\n")) });
		paragraph = undefined;
	};
	let at = 0;
	while (at < lines.length) {
		const line = lines[at];
		if (blankLine(line)) { flush(); at++; continue; }
		const { columns, index } = indentOf(line);
		if (columns >= 4) {
			// An indented line goes on a paragraph; with none open it starts a block of code.
			if (paragraph) { paragraph.push(line.slice(index)); at++; continue; }
			const code = [];
			while (at < lines.length && (blankLine(lines[at]) || indentOf(lines[at]).columns >= 4)) code.push(withoutColumns(lines[at++], 4));
			while (code.length > 0 && blankLine(code[code.length - 1])) code.pop();
			out.push({ type: "code", language: "", text: code.join("\n") });
			continue;
		}
		const fence = fenceOf(line, index);
		if (fence) { flush(); at = fenced(lines, at + 1, fence, columns, out); continue; }
		const heading = headingOf(line, index);
		if (heading) { flush(); out.push(heading); at++; continue; }
		if (line[index] === ">") { flush(); at = quoted(lines, at, depth, out); continue; }
		const item = itemOf(line, index, columns);
		// A list interrupts a paragraph only with an item that holds something, and, numbered, from 1.
		if (item && !(paragraph && (item.empty || (item.ordered && item.start !== 1)))) { flush(); at = listed(lines, at, item, depth, out); continue; }
		const head = at + 1 < lines.length ? tableHead(line, lines[at + 1]) : undefined;
		if (head) { flush(); at = tabled(lines, at + 2, head, out); continue; }
		(paragraph ??= []).push(line.slice(index));
		at++;
	}
	flush();
	return out;
}

/** The fence a line opens: three backticks or tildes or more, and the first word after it, the language, as text. */
function fenceOf(line, index) {
	const marker = line[index];
	if (marker !== "`" && marker !== "~") return undefined;
	let end = index;
	while (end < line.length && line[end] === marker) end++;
	if (end - index < 3) return undefined;
	const info = line.slice(end);
	if (marker === "`" && info.includes("`")) return undefined;
	const word = withoutBlanksAround(info);
	let stop = 0;
	while (stop < word.length && word[stop] !== " " && word[stop] !== "\t") stop++;
	return { marker, length: end - index, language: word.slice(0, stop) };
}

/** Collects a fenced block until its closing fence, or the end of what holds it; the line after it is returned. */
function fenced(lines, from, fence, columns, out) {
	const code = [];
	let at = from;
	while (at < lines.length) {
		const line = lines[at++];
		const { columns: indent, index } = indentOf(line);
		if (indent < 4 && closesFence(line, index, fence)) break;
		code.push(withoutColumns(line, columns));
	}
	out.push({ type: "code", language: fence.language, text: code.join("\n") });
	return at;
}

function closesFence(line, index, fence) {
	let end = index;
	while (end < line.length && line[end] === fence.marker) end++;
	return end - index >= fence.length && blankLine(line.slice(end));
}

function headingOf(line, index) {
	let end = index;
	while (end < line.length && line[end] === "#" && end - index < 7) end++;
	const level = end - index;
	if (level < 1 || level > 6 || (end < line.length && line[end] !== " " && line[end] !== "\t")) return undefined;
	let content = withoutBlanksAround(line.slice(end));
	// A closing run of # after a blank, or alone, is no text.
	let close = content.length;
	while (close > 0 && content[close - 1] === "#") close--;
	if (close === 0) content = "";
	else if (close < content.length && (content[close - 1] === " " || content[close - 1] === "\t")) content = withoutBlanksAround(content.slice(0, close));
	return { type: "heading", level, children: inline(content) };
}

/** The lines that start with `>`, without it and one blank after it, as a quote; the line after them is returned. */
function quoted(lines, from, depth, out) {
	const inner = [];
	let at = from;
	while (at < lines.length) {
		const { columns, index } = indentOf(lines[at]);
		if (columns >= 4 || lines[at][index] !== ">") break;
		const rest = lines[at].slice(index + 1);
		inner.push(rest[0] === " " ? rest.slice(1) : rest[0] === "\t" ? withoutColumns(rest, 1) : rest);
		at++;
	}
	out.push({ type: "quote", children: depth + 1 < MAX_DEPTH ? blocks(inner, depth + 1) : asText(inner) });
	return at;
}

/**
 * The item a line starts: a bullet (`-`, `+`, `*`) or a number of nine digits at most and `.`
 * or `)`, then a blank or the end of the line. `width` is the column its content starts at.
 */
function itemOf(line, index, columns) {
	const first = line[index];
	let end;
	let start;
	if (first === "-" || first === "+" || first === "*") end = index + 1;
	else {
		let digits = index;
		while (digits < line.length && digits - index < 10 && line[digits] >= "0" && line[digits] <= "9") digits++;
		if (digits === index || digits - index > 9 || (line[digits] !== "." && line[digits] !== ")")) return undefined;
		start = Number(line.slice(index, digits));
		end = digits + 1;
	}
	if (end < line.length && line[end] !== " " && line[end] !== "\t") return undefined;
	const markerColumns = columns + end - index;
	// The marker as as many spaces: what follows keeps its columns, tabs included.
	const virtual = " ".repeat(markerColumns) + line.slice(end);
	const { columns: content, index: contentIndex } = indentOf(virtual);
	const empty = contentIndex === virtual.length;
	// One to four blanks belong to the marker; five or more start a block of code one column in.
	const width = empty || content - markerColumns > 4 ? markerColumns + 1 : content;
	return { ordered: start !== undefined, marker: line[end - 1], start, width, empty, first: withoutColumns(virtual, width) };
}

/** The items of one list, each the lines indented to its content; the line after the list is returned. */
function listed(lines, from, item, depth, out) {
	const items = [];
	let at = from;
	let current = item;
	while (current) {
		const body = [current.first];
		at++;
		while (at < lines.length) {
			const line = lines[at];
			if (blankLine(line)) body.push("");
			else if (indentOf(line).columns >= current.width) body.push(withoutColumns(line, current.width));
			else break;
			at++;
		}
		while (body.length > 1 && blankLine(body[body.length - 1])) body.pop();
		items.push({ type: "item", children: depth + 1 < MAX_DEPTH ? blocks(body, depth + 1) : asText(body) });
		if (at >= lines.length) break;
		const { columns, index } = indentOf(lines[at]);
		const next = columns < 4 ? itemOf(lines[at], index, columns) : undefined;
		// A list goes on with items of its kind: the same bullet, or numbers with the same delimiter.
		current = next && next.ordered === item.ordered && next.marker === item.marker ? next : undefined;
	}
	out.push({ type: "list", ordered: item.ordered, start: item.start, items });
	return at;
}

/**
 * The cells of a table's line, split on each `|` a backslash does not make text, the pipes at
 * its two ends taken off. At most `limit` cells: the last one holds the rest of the line.
 */
function cells(line, limit) {
	let text = withoutBlanksAround(line);
	if (text.startsWith("|")) text = text.slice(1);
	if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
	const out = [];
	let from = 0;
	for (let at = 0; at < text.length && out.length < limit - 1; at++) {
		if (text[at] === "\\") { at++; continue; }
		if (text[at] === "|") { out.push(text.slice(from, at)); from = at + 1; }
	}
	out.push(text.slice(from));
	return out.map((cell) => withoutBlanksAround(cell).replaceAll("\\|", "|"));
}

/** The alignments of a delimiter row (`| --- | :-: |`), or undefined when the line is none. */
function delimiterRow(line) {
	if (!line.includes("|")) return undefined;
	const align = [];
	for (const cell of cells(line, MAX_COLUMNS + 1)) {
		let start = 0;
		let end = cell.length;
		const left = cell[start] === ":";
		if (left) start++;
		const right = end > start && cell[end - 1] === ":";
		if (right) end--;
		if (end <= start) return undefined;
		for (let at = start; at < end; at++) if (cell[at] !== "-") return undefined;
		align.push(left && right ? "center" : right ? "right" : left ? "left" : null);
	}
	return align;
}

/** The header of a table: a line with a `|`, over a delimiter row of as many cells, MAX_COLUMNS at most. */
function tableHead(line, next) {
	if (!line.includes("|")) return undefined;
	const align = delimiterRow(next);
	if (!align || align.length > MAX_COLUMNS) return undefined;
	const head = cells(line, MAX_COLUMNS + 1);
	return head.length === align.length ? { head, align } : undefined;
}

/** A line that starts a block a table's row cannot be: a fence, a heading or a quote. */
function startsABlock(line) {
	const { columns, index } = indentOf(line);
	return columns < 4 && (fenceOf(line, index) !== undefined || headingOf(line, index) !== undefined || line[index] === ">");
}

/** The rows of a table, MAX_ROWS at most, each with as many cells as its header; the line after them is returned. */
function tabled(lines, from, head, out) {
	const rows = [];
	let at = from;
	while (at < lines.length && rows.length < MAX_ROWS) {
		const line = lines[at];
		if (blankLine(line) || !line.includes("|") || startsABlock(line)) break;
		const row = cells(line, head.head.length);
		while (row.length < head.head.length) row.push("");
		rows.push(row.map(inline));
		at++;
	}
	out.push({ type: "table", align: head.align, head: head.head.map(inline), rows });
	return at;
}

/** The first index of a sorted list whose value is `from` or more, by bisection. */
function firstFrom(list, from, valueOf = (value) => value) {
	let low = 0;
	let high = list.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (valueOf(list[middle]) < from) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** The text of a code span: its line feeds as spaces, one space taken off each end when both have one. */
function codeText(content) {
	const text = content.replaceAll("\n", " ");
	if (text.length >= 2 && text[0] === " " && text[text.length - 1] === " " && !blankLine(text)) return text.slice(1, -1);
	return text;
}

/**
 * The spans of a text. A first pass reads, left to right and once, the escapes, the code spans,
 * the links and the runs of `*` and `_`, each a mark in the order of the text; a second pass
 * pairs a run that opens with the next run of its kind that closes, found by bisection.
 */
function inline(text) {
	const length = text.length;
	// Where a run of each length of backticks starts: a code span closes at the next one.
	const ticks = new Map();
	for (let at = 0; at < length;) {
		if (text[at] !== "`") { at++; continue; }
		let end = at;
		while (end < length && text[end] === "`") end++;
		const list = ticks.get(end - at);
		if (list) list.push(at); else ticks.set(end - at, [at]);
		at = end;
	}
	const marks = [];
	/** The runs that may close, by character and length, in the order of the text. */
	const closers = new Map();
	const links = [];
	let opener = -1;
	for (let at = 0; at < length;) {
		const character = text[at];
		if (character === "\\" && at + 1 < length && PUNCTUATION.has(text[at + 1])) { marks.push({ kind: "escape", at }); at += 2; continue; }
		if (character === "`") {
			let end = at;
			while (end < length && text[end] === "`") end++;
			const list = ticks.get(end - at) ?? [];
			const close = list[firstFrom(list, end)];
			if (close !== undefined) { marks.push({ kind: "code", at, end: close + end - at, text: codeText(text.slice(end, close)) }); at = close + end - at; continue; }
			at = end;
			continue;
		}
		if (character === "[") {
			// `![` opens an image, which stays text: it opens no link either.
			const image = text[at - 1] === "!" && !(marks.length > 0 && marks[marks.length - 1].kind === "escape" && marks[marks.length - 1].at === at - 2);
			opener = image ? -1 : marks.length;
			if (!image) marks.push({ kind: "bracket", at });
			at++;
			continue;
		}
		if (character === "]") {
			if (opener >= 0 && text[at + 1] === "(") {
				let end = at + 2;
				while (end < length && !ADDRESS_ENDS.has(text[end])) end++;
				if (text[end] === ")" && end > at + 2) {
					const link = Object.assign(marks[opener], { kind: "link", textEnd: at, end: end + 1, url: text.slice(at + 2, end) });
					links.push(link);
					opener = -1;
					at = end + 1;
					continue;
				}
			}
			opener = -1;
			at++;
			continue;
		}
		if (character === "*" || character === "_") {
			let end = at;
			while (end < length && text[end] === character) end++;
			const before = at > 0 ? text[at - 1] : undefined;
			const after = end < length ? text[end] : undefined;
			let opens = after !== undefined && !isBlank(after);
			let closes = before !== undefined && !isBlank(before);
			// `_` inside a word is text: snake_case_name.
			if (character === "_") { opens &&= !isWordCharacter(before); closes &&= !isWordCharacter(after); }
			if (end - at <= 3) {
				marks.push({ kind: "run", at, size: end - at, character, opens });
				if (closes) {
					const key = `${character}${end - at}`;
					const list = closers.get(key);
					if (list) list.push(at); else closers.set(key, [at]);
				}
			}
			at = end;
			continue;
		}
		at++;
	}
	const markFrom = (from) => firstFrom(marks, from, (mark) => mark.at);
	/** Where the run that opens at `mark` closes inside `end`, or undefined. */
	const closerOf = (mark, end) => {
		const list = closers.get(`${mark.character}${mark.size}`) ?? [];
		const close = list[firstFrom(list, mark.at + mark.size + 1)];
		if (close === undefined || close + mark.size > end) return undefined;
		// A run inside a link that starts after the opener would cross the link.
		const link = links[firstFrom(links, close, (each) => each.at) - 1];
		if (link && link.at > mark.at && close < link.end) return undefined;
		return close;
	};
	const build = (start, end) => {
		const nodes = [];
		let cursor = start;
		const textTo = (to) => {
			if (to <= cursor) return;
			const piece = text.slice(cursor, to);
			const last = nodes[nodes.length - 1];
			if (last?.type === "text") last.text += piece; else nodes.push({ type: "text", text: piece });
		};
		// A code span or a link that starts in the range ends in it: the end of a range is the `]` of
		// a link or a run that closes, and neither is read inside a code span, an address or, for a
		// run, a link that started after its opener.
		for (let index = markFrom(start); index < marks.length && marks[index].at < end;) {
			const mark = marks[index];
			if (mark.kind === "escape") { textTo(mark.at); cursor = mark.at + 1; index++; continue; }
			if (mark.kind === "code") {
				textTo(mark.at);
				nodes.push({ type: "inlineCode", text: mark.text });
				cursor = mark.end;
				index = markFrom(cursor);
				continue;
			}
			if (mark.kind === "link") {
				textTo(mark.at);
				nodes.push({ type: "link", url: mark.url, source: text.slice(mark.at, mark.end), children: build(mark.at + 1, mark.textEnd) });
				cursor = mark.end;
				index = markFrom(cursor);
				continue;
			}
			if (mark.kind === "run" && mark.opens) {
				const close = closerOf(mark, end);
				if (close !== undefined) {
					textTo(mark.at);
					const children = build(mark.at + mark.size, close);
					nodes.push(mark.size === 1 ? { type: "emphasis", children } : mark.size === 2 ? { type: "strong", children } : { type: "strong", children: [{ type: "emphasis", children }] });
					cursor = close + mark.size;
					index = markFrom(cursor);
					continue;
				}
			}
			index++;
		}
		textTo(end);
		return nodes;
	};
	return build(0, length);
}
