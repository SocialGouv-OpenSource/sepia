// The conversation of the selected thread: its messages, the answer being written, and the
// statuses and widgets its extensions set. Of these, the package's mode is drawn in the row under
// the composer (settings.js), and its task list in a panel of its own above the composer, put
// away while a question waits as the extension puts it away on a terminal; the others are drawn
// together.
//
// An answer's text is Markdown, drawn by prose.js; a reasoning is folded; a tool call is a card
// (cards.js). What the user wrote, a tool's result, a notice and every question stay text: no
// Markdown and no link. A message draws MESSAGE_LIMIT characters at most, and says it was cut.
import { grouped, headOf, MESSAGE_LIMIT } from "/bounds.js";
import { callCard, forgetCards, resulted } from "/cards.js";
import { copyButton } from "/controls.js";
import { hasQuestion } from "/dialogs.js";
import { $, make, set } from "/dom.js";
import { fold, forgetFolds } from "/fold.js";
import { drawMarkdown } from "/prose.js";
import { called, changed, changeUnread, forgetChanges } from "/review.js";
import { modeIs } from "/settings.js";
import { messageBlocks, withoutColours } from "/text.js";

const LABELS = { user: "Vous", assistant: "Assistant", toolResult: "Résultat de l’outil", custom: "Information" };
/** What the page calls the messages the package's agents send (subagents/index.ts), by their kind: a background agent's report, a message of the team. */
const CUSTOM = Object.freeze({ "sepia-agent-result": "Rapport d’un agent en arrière-plan", "sepia-team-message": "Message d’un agent" });
/** The package's mode, a status of the permission extension, and its task list, a widget of the todo extension: each drawn in a place of its own. */
const MODE = "setStatus:sepia-mode";
const TODO = "setWidget:sepia-todo";
/** Each kind of pi's queue, by when pi delivers its messages. */
const QUEUED = { steering: "Après le tour en cours", followUp: "À la fin de l’exécution" };
/** What the page says of pi's queue, which it shows and never changes. */
export const QUEUE_NOTE = "Pi remet ces messages au modèle de lui-même ; cette page ne les retire pas. « Interrompre » arrête l’exécution sans les retirer : ils partent avec l’exécution suivante.";
/** The statuses and widgets of the thread, by method and key, in the order each was first set. */
const statuses = new Map();

/** A message as an article of blocks: an answer's text as Markdown, a reasoning folded, a tool call as its card. */
export function drawMessage(message, target = $("messages")) {
	if (message?.role === "toolResult") { resulted(message); changed(message); return; }
	const article = make("article");
	const head = make("div", { class: "head" });
	const custom = message?.role === "custom" && typeof message.customType === "string" && Object.hasOwn(CUSTOM, message.customType);
	head.append(make("strong", {}, custom ? CUSTOM[message.customType] : LABELS[message?.role] ?? "Message"));
	article.append(head);
	let room = MESSAGE_LIMIT;
	let cut = false;
	const answer = [];
	for (const block of messageBlocks(message)) {
		if (block.kind === "call") { called(block.id, block.tool, block.arguments); article.append(callCard(block)); continue; }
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

/**
 * What the server says of the history of a resumed session, before its messages: how many
 * messages it read and does not show, and whether the session goes on before what it read.
 */
export function drawHistory(record) {
	const hidden = Number.isSafeInteger(record.hidden) && record.hidden > 0 ? record.hidden : 0;
	const said = record.earlier === true
		? `Session reprise de son fichier : des messages plus anciens${hidden > 0 ? ` (${grouped(hidden)} au moins)` : ""} ne sont pas affichés.`
		: hidden > 0 ? `Session reprise de son fichier : ses ${grouped(hidden)} message(s) les plus anciens ne sont pas affichés.` : "Session reprise de son fichier.";
	$("messages").append(make("p", { class: "note" }, said));
}

/** What the page says of the summaries a resumed history holds, by their kind: the model reads them in the place of what they sum up. */
export const SUMMARY_NOTES = Object.freeze({
	compaction: "Compaction : au-dessus de ce point, le modèle ne voit plus les messages, seulement ce résumé.",
	branch: "Résumé d’une branche quittée de la conversation, que le modèle lit :",
});

/** A summary of a resumed history (a compaction's, an abandoned branch's), as text, with what it stands for and how much of it was cut. */
export function drawSummary(record) {
	const article = make("article");
	article.append(make("p", { class: "note" }, record.kind === "branch" ? SUMMARY_NOTES.branch : SUMMARY_NOTES.compaction));
	article.append(make("pre", {}, typeof record.summary === "string" ? record.summary : ""));
	if (Number.isSafeInteger(record.cut) && record.cut > 0) article.append(make("p", { class: "note" }, `Résumé coupé : ${grouped(record.cut)} caractère(s) non affiché(s).`));
	$("messages").append(article);
}

/** A message of a resumed history nested too deep for the server to send it. */
export function drawNested() {
	$("messages").append(make("p", { class: "note" }, "Un message de l’historique est trop imbriqué pour être affiché : le modèle le lit pourtant."));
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
	// A message not read may be the result of an edit or a write: the changes of the session say so.
	if (record.recordType === "message_end") changeUnread();
}

/** The statuses and widgets of the thread, each in its place. */
function drawStatuses() {
	$("status").replaceChildren(...[...statuses].filter(([id]) => id !== MODE && id !== TODO).map(([, text]) => make("pre", {}, text)));
	modeIs(statuses.get(MODE));
	drawTodo();
}

/**
 * The package's task list, pinned above the composer, its height bounded by the page's style (it
 * scrolls), as the thread's state holds it (256 lines at most). It is put away while a question
 * of the thread waits, as the extension puts it away on a terminal, and comes back after it.
 */
export function drawTodo() {
	const section = $("todo");
	const text = statuses.get(TODO);
	section.replaceChildren();
	set(section, "hidden", text === undefined || hasQuestion());
	if (text !== undefined && !hasQuestion()) section.append(make("h3", {}, "Tâches de l’agent"), make("pre", {}, text));
}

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

/**
 * pi's queue, as its last `queue_update` or the thread's state says it (queueOf of bounds.js):
 * read only. It also holds what the package's own agents send, which no page may drop.
 */
export function drawQueue(queue) {
	const section = $("queue");
	const items = [...queue.steering.map((text) => [QUEUED.steering, text]), ...queue.followUp.map((text) => [QUEUED.followUp, text])];
	section.replaceChildren();
	set(section, "hidden", items.length === 0 && queue.hidden === 0);
	if (items.length === 0 && queue.hidden === 0) return;
	section.append(make("h3", {}, `Messages en attente (${items.length + queue.hidden})`));
	const list = make("ul");
	for (const [kind, text] of items) {
		const item = make("li");
		item.append(make("strong", {}, `${kind} · `), make("span", {}, text));
		list.append(item);
	}
	section.append(list);
	if (queue.hidden > 0) section.append(make("p", { class: "note" }, `${grouped(queue.hidden)} autre(s) message(s) en attente, non affiché(s).`));
	section.append(make("p", { class: "note" }, QUEUE_NOTE));
}

/** A conversation drawn from nothing. */
export function clearTranscript() {
	$("messages").replaceChildren(); $("active").replaceChildren(); statuses.clear(); drawStatuses();
	forgetCards(); forgetFolds(); forgetChanges();
}
