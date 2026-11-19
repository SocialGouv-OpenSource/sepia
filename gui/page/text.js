// The package's own definition of what acts on a screen. The same specifier names the file on
// disk for node and, from /text.js, the URL the server serves that file at, types stripped.
import { editable, printable } from "../../extensions/shared/visible.ts";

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

/** A message as the blocks the page draws, each a text; a tool call is marked: what it holds is a command, drawn in the order of its text. */
export function messageBlocks(message) {
	if (!message) return [];
	if (typeof message.content === "string") return [{ text: message.content }];
	return (message.content ?? []).map((block) => {
		if (block.type === "text") return { text: block.text };
		if (block.type === "thinking") return { text: block.thinking };
		if (block.type === "toolCall") return { text: `${block.name}\n${JSON.stringify(block.arguments, null, 2)}`, call: true };
		return { text: "[Contenu non textuel]" };
	});
}
