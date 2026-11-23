// The conversation of the selected thread: its messages, the answer being written, and the
// statuses and widgets its extensions set.
import { $, make } from "/dom.js";
import { messageBlocks, withoutColours } from "/text.js";

const LABELS = { user: "Vous", assistant: "Assistant", toolResult: "Résultat de l’outil", custom: "Information" };
/** The statuses and widgets of the thread, by method and key, in the order each was first set. */
const statuses = new Map();

/** A message as an article of blocks; a tool call is a block of its own, marked as a command. */
export function drawMessage(message, target = $("messages")) {
	const article = make("article");
	const blocks = messageBlocks(message).map((block) => make("pre", block.call ? { class: "call" } : {}, block.text));
	article.append(make("strong", {}, LABELS[message?.role] ?? "Message"), ...blocks);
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
}
