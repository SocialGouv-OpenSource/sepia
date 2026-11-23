// The conversation of the selected thread: its messages, the answer being written, and the
// statuses and widgets its extensions set.
//
// An answer's text is Markdown, drawn by prose.js; a reasoning is folded; a tool call is a card
// (cards.js). What the user wrote, a tool's result, a notice and every question stay text: no
// Markdown and no link. A message draws MESSAGE_LIMIT characters at most, and says it was cut.
import { grouped, headOf, MESSAGE_LIMIT } from "/bounds.js";
import { callCard, forgetCards, resulted } from "/cards.js";
import { copyButton } from "/controls.js";
import { $, make } from "/dom.js";
import { fold, forgetFolds } from "/fold.js";
import { drawMarkdown } from "/prose.js";
import { messageBlocks, withoutColours } from "/text.js";

const LABELS = { user: "Vous", assistant: "Assistant", toolResult: "Résultat de l’outil", custom: "Information" };
/** The statuses and widgets of the thread, by method and key, in the order each was first set. */
const statuses = new Map();

/** A message as an article of blocks: an answer's text as Markdown, a reasoning folded, a tool call as its card. */
export function drawMessage(message, target = $("messages")) {
	if (message?.role === "toolResult") { resulted(message); return; }
	const article = make("article");
	const head = make("div", { class: "head" });
	head.append(make("strong", {}, LABELS[message?.role] ?? "Message"));
	article.append(head);
	let room = MESSAGE_LIMIT;
	let cut = false;
	const answer = [];
	for (const block of messageBlocks(message)) {
		if (block.kind === "call") { article.append(callCard(block)); continue; }
		const shown = headOf(block.text, room);
		room -= shown.text.length;
		cut ||= shown.cut;
		if (block.kind === "thinking") {
			const details = fold(make("summary", {}, "Réflexion"));
			details.append(make("pre", {}, shown.text));
			article.append(details);
		} else if (block.kind === "text" && message.role === "assistant") {
			for (const element of drawMarkdown(shown.text)) article.append(element);
			answer.push(shown.text);
		} else article.append(make("pre", {}, shown.text));
	}
	if (cut) article.append(make("p", { class: "note" }, `Message coupé à ${grouped(MESSAGE_LIMIT)} caractères.`));
	if (answer.some((text) => text !== "")) head.append(copyButton(answer.join("\n\n"), "Copier la réponse"));
	target.append(article);
}

/** The answer pi is writing, from the server's preview of it. */
export function drawPreview(record) {
	const active = $("active");
	active.replaceChildren();
	const content = record.blocks.map((text) => ({ type: "text", text }));
	if (record.limit) content.push({ type: "text", text: record.limit === "truncated" ? "Aperçu tronqué." : "Aperçu incomplet." });
	if (content.length) drawMessage({ role: "assistant", content }, active);
}

export function clearPreview() { $("active").replaceChildren(); }

/** What the server says of a record it passed over: too long to be shown, or a question refused. */
export function drawSkipped(record) {
	drawMessage({ role: "custom", content: record.refused ? `Pi a posé une question trop longue pour cette page (${record.length} caractères) : elle a été refusée.` : `Pi a écrit un enregistrement trop long pour cette page (${record.length} caractères) : il n’est pas affiché.` });
}

function drawStatuses() { $("status").replaceChildren(...[...statuses.values()].map((text) => make("pre", {}, text))); }

/** A status or a widget a record sets, without its colours, or takes away. */
export function takeStatus(record) {
	const id = `${record.method}:${record.statusKey ?? record.widgetKey}`;
	const text = record.method === "setStatus" ? record.statusText : record.widgetLines?.join("\n");
	if (typeof text === "string") statuses.set(id, withoutColours(text)); else statuses.delete(id);
	drawStatuses();
}

/** The statuses and widgets of the thread state a snapshot carries, in place of the ones drawn. */
export function statusesOf(state) {
	statuses.clear();
	for (const { key, text } of state.statuses) statuses.set(`setStatus:${key}`, withoutColours(text));
	for (const { key, lines } of state.widgets) statuses.set(`setWidget:${key}`, withoutColours(lines.join("\n")));
	drawStatuses();
}

/** A conversation drawn from nothing. */
export function clearTranscript() {
	$("messages").replaceChildren(); $("active").replaceChildren(); $("status").replaceChildren(); statuses.clear();
	forgetCards(); forgetFolds();
}
