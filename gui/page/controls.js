// The controls of the page: its buttons, what a click does when it fails, which of the
// controls of a thread take input, and the copy of a text.
import { onLanguage, onLanguageChange, t } from "/i18n.js";
import { $, make, set } from "/dom.js";
import { copiedAsDrawn, putText } from "/text.js";

/** The controls that act on the selected thread. */
const OF_A_THREAD = ["task-workspaces", "session-links", "classifier", "permissions", "model", "level", "compact", "end", "message", "send", "queue-send", "abort", "rename", "fork", "memory", "profile"];
/** Why a text is not copied: what is pasted would not be what is read. */
export let NOT_COPIED;
onLanguage(() => { NOT_COPIED = t("controls.notCopied"); });

/** What the line of the connection says, kept as what computes it, so that a change of language draws it anew. */
let connectionWords = () => t("html.connecting");
/** The line of the connection says something: its words, computed now and at each change of language. */
export function connectionSays(words) { connectionWords = words; putText($("connection"), words()); }
onLanguageChange(() => putText($("connection"), connectionWords()));

export function error(cause) { putText($("error"), cause.message ?? cause); }

/** What a click runs: the error line cleared first, then filled with what fails. */
export function action(run) { return () => { putText($("error"), ""); Promise.resolve().then(run).catch(error); }; }

export function button(label, run) { const node = make("button", { type: "button" }, label); node.onclick = action(run); return node; }

export function enabled(value) { for (const id of OF_A_THREAD) set($(id), "disabled", !value); }

/** The composer stays editable while a draft's first send is creating its thread. */
const OF_A_DRAFT = ["message", "send"];
export function enabledDraft() {
	for (const id of OF_A_THREAD) set($(id), "disabled", !OF_A_DRAFT.includes(id));
	enableDraftSettings(true);
}
export function enableDraftSettings(value) {
	for (const id of ["profile", "model", "level", "classifier"]) set($(id), "disabled", !value);
}

/** Copies a text drawn on the page, as it is drawn: refused when the page spells out any of it but a tab and a line feed. */
export async function copy(text) {
	if (!copiedAsDrawn(text)) throw new Error(NOT_COPIED);
	await navigator.clipboard.writeText(text);
}

/** A button that copies `text`, and says so once it did. */
export function copyButton(text, label = t("controls.copy")) {
	const node = button(label, async () => {
		await copy(text);
		putText(node, t("controls.copied"));
		setTimeout(() => putText(node, label), 1500);
	});
	return node;
}
