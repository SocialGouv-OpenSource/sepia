// The package's own definition of what acts on a screen. The same specifier names the file on
// disk for node and, from /text.js, the URL the server serves that file at, types stripped.
import { actsOnScreen, editable, printable, showsAsItself as shownAsItself } from "../../extensions/shared/visible.ts";
// A relative specifier, as above: the server's node loads this file too (child.ts), where
// `/bounds.js` would name the root of the file system.
import { otherBlock } from "./bounds.js";

/** The page receives a numeric status or the name of a signal, and a fixed explanation, never diagnostic output. */
export function childExitText(code, signal) {
	// pi ends with 127 when the package it runs changed since it was verified: a restart is refused too.
	if (code === 127) return "Le processus de ce fil est terminé (code 127) : le paquet qu’il exécutait a changé depuis sa vérification. Ses questions ne sont plus utilisables et il ne redémarre pas ; le terminal du serveur en donne la raison.";
	if (Number.isInteger(code)) return `Le processus de ce fil est terminé (code ${code}).`;
	return typeof signal === "string" && /^SIG[A-Z0-9]{1,12}$/.test(signal) ? `Le processus de ce fil est terminé (signal ${signal}).` : "Le processus de ce fil est terminé.";
}

/** All content from pi is plain text: every character printable() spells out is spelled out here too. */
export function visibleText(value) { return printable(String(value ?? "")); }

/** A text the user edits and sends back as the answer: a tab stays a tab, as editable() leaves it. */
export function editableText(value) { return editable(String(value ?? "")); }

/** A complete SGR sequence (ESC [ parameters m): on a terminal it only colours the text. */
const COLOURS = /\x1b\[[0-9;:]*m/g;

/** A status or widget an extension draws for a terminal, without its colours; visibleText still shows every other control. */
export function withoutColours(value) { return String(value ?? "").replace(COLOURS, ""); }

export function putText(element, value) { element.textContent = visibleText(value); return element; }

/** Code drawn as it is edited: a tab stays a tab, every other such character is spelled out, as editable() does. */
export function putCode(element, value) { element.textContent = editableText(value); return element; }

/** Whether every character of a text shows as itself, as showsAsItself() of the package says: an address, nothing else. */
export function showsAsItself(value) { return shownAsItself(String(value ?? "")); }

/** Whether a text, copied, is the text drawn: nothing in it is spelled out but a tab and a line feed, which code keeps. */
export function copiedAsDrawn(value) { return !actsOnScreen(String(value ?? "")); }

/**
 * A message as the blocks the page draws, each of a kind: a text, a reasoning, a tool call with
 * its id, name and arguments, or a block of another kind, said and not shown (an image by its
 * size: the server sends none of its data).
 */
export function messageBlocks(message) {
	if (!message) return [];
	if (typeof message.content === "string") return [{ kind: "text", text: message.content }];
	return (Array.isArray(message.content) ? message.content : []).map((block) => {
		if (block?.type === "text") return { kind: "text", text: block.text };
		if (block?.type === "thinking") return { kind: "thinking", text: block.thinking };
		if (block?.type === "toolCall") return { kind: "call", id: block.id, tool: block.name, arguments: block.arguments };
		return { kind: "other", text: otherBlock(block) };
	});
}
