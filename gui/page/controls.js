// The controls of the page: its buttons, what a click does when it fails, which of the
// controls of a thread take input, and the copy of a text.
import { $, make, set } from "/dom.js";
import { copiedAsDrawn, putText } from "/text.js";

/** The controls that act on the selected thread. */
const OF_A_THREAD = ["permissions", "model", "level", "compact", "end", "message", "send", "queue-send", "abort", "rename", "fork"];
/** Why a text is not copied: what is pasted would not be what is read. */
export const NOT_COPIED = "Copie refusée : ce texte contient des caractères qui ne s’affichent pas tels quels (la page les écrit sous la forme \\x… ou \\u…). Ce qui serait collé ne serait pas ce qui est affiché.";

export function error(cause) { putText($("error"), cause.message ?? cause); }

/** What a click runs: the error line cleared first, then filled with what fails. */
export function action(run) { return () => { putText($("error"), ""); Promise.resolve().then(run).catch(error); }; }

export function button(label, run) { const node = make("button", { type: "button" }, label); node.onclick = action(run); return node; }

export function enabled(value) { for (const id of OF_A_THREAD) set($(id), "disabled", !value); }

/** The controls of a new session's draft: its text and its sending, nothing that acts on a thread not made yet. */
export function enabledDraft() { for (const id of OF_A_THREAD) set($(id), "disabled", !OF_A_DRAFT.includes(id)); }
/** The controls a draft takes input from. */
const OF_A_DRAFT = ["message", "send"];

/** Copies a text drawn on the page, as it is drawn: refused when the page spells out any of it but a tab and a line feed. */
export async function copy(text) {
	if (!copiedAsDrawn(text)) throw new Error(NOT_COPIED);
	await navigator.clipboard.writeText(text);
}

/** A button that copies `text`, and says so once it did. */
export function copyButton(text, label = "Copier") {
	const node = button(label, async () => {
		await copy(text);
		putText(node, "Copié");
		setTimeout(() => putText(node, label), 1500);
	});
	return node;
}
