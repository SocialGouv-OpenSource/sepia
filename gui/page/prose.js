// The Markdown of an answer, drawn with the closed builder: each node of the tree markdown.js
// reads is an element of dom.js's table, its text put by putText() or, for code, by putCode(),
// and a link is made by link() alone. What an answer writes can make no other element,
// attribute or address; a link refused stays the text it was written as.
import { copyButton } from "/controls.js";
import { link, make } from "/dom.js";
import { parse } from "/markdown.js";
import { putCode } from "/text.js";

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"];
/** The alignments of a column of a table, each a class of its cells. */
const ALIGNED = new Set(["left", "center", "right"]);

/** Appends each element of a list, one at a time: a list may be longer than a call takes arguments. */
function within(element, children) {
	for (const child of children) element.append(child);
	return element;
}

/** The blocks of a Markdown text, drawn. */
export function drawMarkdown(text) {
	return parse(text).map(block);
}

function block(node) {
	switch (node.type) {
		case "paragraph": return within(make("p"), node.children.map(span));
		case "heading": return within(make(HEADINGS[node.level - 1]), node.children.map(span));
		case "quote": return within(make("blockquote"), node.children.map(block));
		case "list": return within(make(node.ordered ? "ol" : "ul", node.ordered && node.start !== 1 ? { start: node.start } : {}), node.items.map((item) => within(make("li"), item.children.map(block))));
		case "code": return codeBlock(node.text, node.language);
		case "table": return table(node);
	}
	throw new Error(`The page draws no Markdown block of type ${node.type}.`);
}

function span(node) {
	switch (node.type) {
		case "text": return make("span", {}, node.text);
		case "emphasis": return within(make("em"), node.children.map(span));
		case "strong": return within(make("strong"), node.children.map(span));
		case "inlineCode": return putCode(make("code", { class: "literal" }), node.text);
		case "link": {
			const made = link(node.url);
			if (!made) return make("span", {}, node.source);
			within(made.anchor, node.children.map(span));
			return made.whole;
		}
	}
	throw new Error(`The page draws no Markdown span of type ${node.type}.`);
}

/** A block of code: its language, a button that copies it, and its text with its tabs. */
export function codeBlock(text, language) {
	const head = within(make("div", { class: "codehead" }), [make("span", { class: "literal" }, language || "code"), copyButton(text)]);
	const pre = within(make("pre", { class: "literal" }), [putCode(make("code"), text)]);
	return within(make("div", { class: "codeblock" }), [head, pre]);
}

function table(node) {
	const aligned = (column) => (ALIGNED.has(node.align[column]) ? { class: node.align[column] } : {});
	const head = within(make("tr"), node.head.map((cell, column) => within(make("th", aligned(column)), cell.map(span))));
	const rows = node.rows.map((row) => within(make("tr"), row.map((cell, column) => within(make("td", aligned(column)), cell.map(span)))));
	const whole = within(make("table"), [within(make("thead"), [head]), within(make("tbody"), rows)]);
	return within(make("div", { class: "table" }), [whole]);
}
