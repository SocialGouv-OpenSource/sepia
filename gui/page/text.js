// The package's own definition of what acts on a screen. The same specifier names the file on
// disk for node and, from /text.js, the URL the server serves that file at, types stripped.
import { editable, printable } from "../../extensions/shared/visible.ts";

/** All content from pi is plain text: every character printable() spells out is spelled out here too. */
export function visibleText(value) { return printable(String(value ?? "")); }

/** A text the user edits and sends back as the answer: a tab stays a tab, as editable() leaves it. */
export function editableText(value) { return editable(String(value ?? "")); }

/** A complete SGR sequence (ESC [ parameters m): on a terminal it only colours the text. */
const COLOURS = /\x1b\[[0-9;:]*m/g;

/** A status or widget an extension draws for a terminal, without its colours; visibleText still shows every other control. */
export function withoutColours(value) { return String(value ?? "").replace(COLOURS, ""); }

export function putText(element, value) { element.textContent = visibleText(value); return element; }

export function messageText(message) {
	if (!message) return "";
	if (typeof message.content === "string") return message.content;
	return (message.content ?? []).map((block) => {
		if (block.type === "text") return block.text;
		if (block.type === "thinking") return block.thinking;
		if (block.type === "toolCall") return `${block.name}\n${JSON.stringify(block.arguments, null, 2)}`;
		return "[Contenu non textuel]";
	}).join("\n");
}
