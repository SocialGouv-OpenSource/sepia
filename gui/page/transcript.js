// The conversation of the selected thread: its messages, the answer being written, and the
// statuses and widgets its extensions set. Of these, the package's mode is drawn in the row under
// the composer (settings.js), and its task list in the atelier's « Tâches » panel (atelier.js);
// the others are drawn together.
//
// What the user wrote stands on its own. What the assistant does in a turn — its answers, its
// reasonings, its tool calls and the reports of its background agents — stands in the turn's
// group, a fold whose head says, once the turn ended, how many activities of each kind it held
// and how long it took (the digest). The running turn and the last finished one are open; an
// earlier one folds to its digest. An answer's text is Markdown, drawn by prose.js; a reasoning
// and a tool call are each one line of a ledger (cards.js). What the user wrote, a tool's result,
// a notice and every question stay text: no Markdown and no link. A message draws MESSAGE_LIMIT
// characters at most, and says it was cut.
//
// The transcript scrolls alone. While the reader is at its end, what comes is kept in view; once
// they scrolled up, what comes is counted, and « Revenir à la fin » brings them back.
import { grouped, headOf, MESSAGE_LIMIT, outputOf } from "/bounds.js";
import { reported, tasksAre, todosAre } from "/atelier.js";
import { callCard, cardInfo, forgetCards, onCardChange, resulted } from "/cards.js";
import { copyButton } from "/controls.js";
import { $, icon, make, set } from "/dom.js";
import { fold, forgetFolds, settle } from "/fold.js";
import { duration } from "/kinds.js";
import { drawMarkdown } from "/prose.js";
import { called, changed, changeUnread, forgetChanges } from "/review.js";
import { modeIs } from "/settings.js";
import { messageBlocks, putText, withoutColours } from "/text.js";

const LABELS = { user: "Vous", assistant: "Assistant", toolResult: "Résultat de l’outil", custom: "Information" };
/** What the page calls the messages the package's agents send (subagents/index.ts), by their kind: a background agent's report, a message of the team. */
const CUSTOM = Object.freeze({ "sepia-agent-result": "Rapport d’un agent en arrière-plan", "sepia-team-message": "Message d’un agent" });
/** The package's mode by its name, a status of the permission extension, and its task list, a widget of the todo extension: each drawn in a place of its own. */
const MODE = "setStatus:sepia-mode-id";
const TODO = "setWidget:sepia-todo";
/** Each kind of pi's queue, by when pi delivers its messages. */
const QUEUED = { steering: "part après le tour en cours", followUp: "part à la fin de l’exécution" };
/** What the page says of pi's queue, which it shows and never changes. */
export const QUEUE_NOTE = "Pi remet ces messages au modèle de lui-même ; cette page ne les retire pas. « Interrompre » arrête l’exécution sans les retirer : ils partent avec l’exécution suivante.";
/** What a turn's digest calls each kind of activity, one and several. */
const ACTIVITIES = Object.freeze({
	read: ["lecture", "lectures"], grep: ["recherche", "recherches"], find: ["recherche de fichiers", "recherches de fichiers"], ls: ["dossier", "dossiers"],
	bash: ["commande", "commandes"], edit: ["modification", "modifications"], write: ["écriture", "écritures"], thought: ["réflexion", "réflexions"],
	agent: ["appel d’agents", "appels d’agents"], codemode: ["script", "scripts"], web_fetch: ["page web", "pages web"], web_search: ["recherche web", "recherches web"],
	report: ["rapport", "rapports"], other: ["autre", "autres"],
});
/** The statuses and widgets of the thread, by method and key, in the order each was first set. */
const statuses = new Map();

/** The turn being drawn, the turns of the run that goes, and the last turn that finished. */
let turn;
let runTurns = [];
let lastFinished;
/** Whether a run goes, as the thread's records say. */
let inRun = false;
/** When the user's last message was written, by pi's clock: a turn's duration runs from it to the turn's last message. */
let userAt;

/** A turn's group: a fold whose head says what the turn holds, open while it goes. */
function newTurn() {
	const head = make("span", { class: "digest" });
	const summary = make("summary");
	summary.append(head);
	const details = fold(summary, true, { class: "group" });
	const body = make("div", { class: "gbody" });
	details.append(body);
	$("messages").append(details);
	const made = { details, head, body, counts: new Map(), activities: 0, started: userAt, last: undefined, finished: false };
	sayTurn(made);
	if (inRun) runTurns.push(made);
	return made;
}

/** What a turn's head says: going, or its digest once it finished. */
function sayTurn(group) {
	group.head.replaceChildren();
	const kinds = [...group.counts].sort((a, b) => b[1] - a[1]).map(([kind, number]) => `${grouped(number)} ${(ACTIVITIES[kind] ?? ACTIVITIES.other)[number > 1 ? 1 : 0]}`);
	const parts = [`${grouped(group.activities)} activité${group.activities > 1 ? "s" : ""}`, ...kinds];
	if (group.finished && group.took !== undefined) parts.push(duration(group.took));
	group.head.append(make("strong", {}, group.finished ? "Tour fini" : "Tour en cours"), make("span", {}, ` · ${parts.join(" · ")}`));
}

/** A turn counts one more activity of a kind. */
function counted(kind) {
	const group = turnNow();
	group.counts.set(kind, (group.counts.get(kind) ?? 0) + 1);
	group.activities++;
	sayTurn(group);
}

/** The turn being drawn, or a new one. */
function turnNow() { turn ??= newTurn(); return turn; }

/** A turn finished: its head says its digest, and the turn finished before it folds. */
function finish(group) {
	if (group.finished) return;
	group.finished = true;
	group.took = Number.isFinite(group.started) && Number.isFinite(group.last) && group.last > group.started ? group.last - group.started : undefined;
	sayTurn(group);
	if (lastFinished !== undefined && lastFinished !== group) settle(lastFinished.details);
	lastFinished = group;
}

/** The current turn stops here (a message of the user's): outside a run it is finished, within one the run finishes it. */
function breakTurn() {
	if (turn !== undefined && !inRun) finish(turn);
	turn = undefined;
}

/** A run starts: the turn before it is over. */
export function runStarts() {
	breakTurn();
	inRun = true;
	runTurns = [];
}

/** When the run that goes started, as far as the transcript says: when the user's last message was written. */
export const runStartedAt = () => userAt;

/** A snapshot says a run goes, whose start it no longer holds: the turn being drawn is the run's. */
export function runGoes() {
	inRun = true;
	if (turn !== undefined && !runTurns.includes(turn)) runTurns.push(turn);
}

/** A run settled, or the thread's process ended: each turn of the run is finished. */
export function runEnds() {
	inRun = false;
	for (const group of runTurns) finish(group);
	if (turn !== undefined) finish(turn);
	runTurns = [];
	turn = undefined;
}

/** The calls that only read, which a ledger folds into one line once several of them in a row have ended. */
export const READS = Object.freeze({ read: "lecture", grep: "recherche", find: "recherche de fichiers", ls: "dossier" });
/** The lines of each ledger, in their order, whatever line of grouped reads holds some of them. */
const entries = new Map();
/** The line of grouped reads of each run, by the first line it holds: made once, so that it stays open or closed. */
const groupedLines = new Map();
/** The ledgers whose lines are grouped anew once the records that come together are drawn. */
const regrouping = new Set();

/** A line joins a ledger. */
function addTo(ledger, element) {
	if (!entries.has(ledger)) entries.set(ledger, []);
	entries.get(ledger).push(element);
	ledger.append(element);
	regroup(ledger);
}

/** Whether a line is a call that only reads and that ended well: one that runs, waits or failed is never grouped. */
function endedRead(element) {
	const info = cardInfo(element);
	return info !== undefined && Object.hasOwn(READS, info.tool) && info.state === "ended";
}

/** The ledger a line stands in groups its lines anew. */
function regroup(ledger) {
	if (regrouping.size === 0) setTimeout(regroupAll, 0);
	regrouping.add(ledger);
}

/** A card changed its state: its ledger groups its lines anew. */
onCardChange((element) => {
	for (const [ledger, lines] of entries) if (lines.includes(element)) { regroup(ledger); return; }
});

/** One line that holds a run of reads that ended: how many, of which kinds, its lines under its fold. */
function groupedLine(run) {
	let line = groupedLines.get(run[0]);
	if (line === undefined) {
		const summary = make("summary");
		const chevron = make("span", { class: "chev" });
		chevron.append(icon("chevron"));
		const kicon = make("span", { class: "kicon" });
		kicon.append(icon("read"));
		const done = make("span", { class: "st ended" });
		done.append(icon("tick"), make("span", { class: "state" }, "terminées"));
		const kind = make("span", { class: "kind" });
		const key = make("span", { class: "key" });
		summary.append(chevron, kicon, kind, key, make("span", { class: "meta" }), done);
		const details = fold(summary);
		const body = make("div", { class: "lines" });
		details.append(body);
		const element = make("div", { class: "card grouped" });
		element.append(details);
		line = { element, kind, key, body };
		groupedLines.set(run[0], line);
	}
	const counts = new Map();
	for (const element of run) { const tool = cardInfo(element).tool; counts.set(tool, (counts.get(tool) ?? 0) + 1); }
	putText(line.kind, `${grouped(run.length)} lectures terminées`);
	putText(line.key, [...counts].map(([tool, count]) => `${READS[tool]} ×${grouped(count)}`).join(" · "));
	line.body.replaceChildren(...run);
	return line.element;
}

/** Each ledger to group anew: its runs of two reads or more that ended fold into one line each, every other line as it is. */
function regroupAll() {
	for (const ledger of regrouping) {
		const lines = entries.get(ledger) ?? [];
		const drawn = [];
		let run = [];
		const close = () => { if (run.length >= 2) drawn.push(groupedLine(run)); else drawn.push(...run); run = []; };
		for (const element of lines) {
			if (endedRead(element)) { run.push(element); continue; }
			close();
			drawn.push(element);
		}
		close();
		ledger.replaceChildren(...drawn);
	}
	regrouping.clear();
}

/** The ledger at the end of the turn, for a card or a line: the one standing last in it, or a new one. */
function ledgerNow(target) {
	const last = target.children?.at?.(-1);
	if (last !== undefined && last.localName === "div" && last.getAttribute?.("class") === "ledger") return last;
	const ledger = make("div", { class: "ledger" });
	target.append(ledger);
	return ledger;
}

/** Puts the card of a call no message holds at the end of the turn, in a ledger. */
export function placeAlone(element) {
	const group = turnNow();
	addTo(ledgerNow(group.body), element);
	group.activities++;
	sayTurn(group);
	followEnd();
}

/** A reasoning, as one line of the ledger: its first words, italic, and the whole thought under its fold. */
function thoughtCard(text) {
	const summary = make("summary");
	const chevron = make("span", { class: "chev" });
	chevron.append(icon("chevron"));
	const kicon = make("span", { class: "kicon" });
	kicon.append(icon("thought"));
	const firstWords = headOf(text.trim().split("\n", 1)[0], 240).text;
	const done = make("span", { class: "st ended" });
	done.append(icon("tick"), make("span", { class: "visually-hidden" }, "terminée"));
	summary.append(chevron, kicon, make("span", { class: "kind" }, "Réflexion"), make("span", { class: "key" }, firstWords), make("span", { class: "meta" }), done);
	const details = fold(summary);
	const body = make("div", { class: "body" });
	body.append(make("pre", { class: "thought-body" }, text));
	details.append(body);
	const card = make("div", { class: "card thought" });
	card.append(details);
	return card;
}

/** A background agent's report, as one line of the ledger: who reports and its first words, the report whole under its fold. */
function reportCard(message, text) {
	const name = typeof message.details?.name === "string" ? message.details.name : "";
	const failed = message.details?.status === "failed";
	const summary = make("summary");
	const chevron = make("span", { class: "chev" });
	chevron.append(icon("chevron"));
	const kicon = make("span", { class: "kicon" });
	kicon.append(icon("report"));
	const sign = make("span", { class: failed ? "st failed" : "st ended" });
	sign.append(icon(failed ? "failed" : "tick"), make("span", { class: failed ? "" : "visually-hidden" }, failed ? "Échec" : "terminé"));
	const result = /<result>\n?([\s\S]*?)\n?<\/result>/.exec(text)?.[1] ?? text;
	summary.append(chevron, kicon, make("span", { class: "kind" }, "Rapport"), make("span", { class: "key literal" }, `${name || "?"} (arrière-plan) : ${result.trim().split("\n", 1)[0]}`), make("span", { class: "meta" }), sign);
	const details = fold(summary);
	const body = make("div", { class: "body" });
	body.append(make("p", { class: "note" }, CUSTOM["sepia-agent-result"]), make("pre", { class: "report" }, text));
	details.append(body);
	const card = make("div", { class: "card report" });
	card.append(details);
	reported(name, message.details?.status, result.trim(), card);
	return card;
}

/** A message: the user's alone; the assistant's, a report and a notice in the turn's group, its text as Markdown, its reasonings and its calls as lines of a ledger. */
export function drawMessage(message, target) {
	if (message?.role === "toolResult") {
		resulted(message, placeAlone);
		changed(message);
		// The task list as the todo tool wrote it: it holds while the extension puts its widget away.
		if (message.toolName === "todo" && message.isError !== true) todosAre(message.details?.todos);
		return;
	}
	const preview = target !== undefined;
	const custom = message?.role === "custom" && typeof message.customType === "string" && Object.hasOwn(CUSTOM, message.customType);
	if (!preview && message?.role === "user") breakTurn();
	const at = Number.isFinite(message?.timestamp) ? message.timestamp : undefined;
	if (!preview && message?.role === "user") userAt = at;
	// What the user wrote ended the turn before it: it stands on its own, as a notice does between turns; a notice joins the turn that goes.
	const notice = message?.role !== "assistant" && !custom;
	const place = preview ? target : notice && turn === undefined ? $("messages") : turnNow().body;
	if (!preview && message?.role !== "user" && turn !== undefined && at !== undefined) turn.last = at;
	if (!preview && custom && message.customType === "sepia-agent-result") {
		const { text } = headOf(typeof message.content === "string" ? message.content : outputOf(message), MESSAGE_LIMIT);
		addTo(ledgerNow(place), reportCard(message, text));
		counted("report");
		followEnd();
		return;
	}
	const article = make("article", {});
	const head = make("div", { class: "head" });
	head.append(make("strong", {}, custom ? CUSTOM[message.customType] : LABELS[message?.role] ?? "Message"));
	article.append(head);
	let room = MESSAGE_LIMIT;
	let cut = false;
	const answer = [];
	let ledger;
	for (const block of messageBlocks(message)) {
		if (block.kind === "call" || block.kind === "thinking") {
			if (ledger === undefined) { ledger = make("div", { class: "ledger" }); article.append(ledger); }
			if (block.kind === "call") {
				called(block.id, block.tool, block.arguments);
				addTo(ledger, callCard(block));
				if (!preview) counted(Object.hasOwn(ACTIVITIES, block.tool) ? block.tool : "other");
				continue;
			}
			const shown = headOf(block.text, room);
			room -= shown.text.length;
			cut ||= shown.cut;
			addTo(ledger, thoughtCard(shown.text));
			if (!preview) counted("thought");
			continue;
		}
		// A text after a ledger opens a new piece of the answer: the calls after it stand in a ledger of their own.
		ledger = undefined;
		const shown = headOf(block.text, room);
		room -= shown.text.length;
		cut ||= shown.cut;
		if (block.kind === "text" && message.role === "assistant") {
			for (const element of drawMarkdown(shown.text)) article.append(element);
			answer.push(shown.text);
		} else article.append(make("pre", {}, shown.text));
	}
	if (cut) article.append(make("p", { class: "note" }, `Message coupé à ${grouped(MESSAGE_LIMIT)} caractères.`));
	if (answer.some((text) => text !== "")) head.append(copyButton(answer.join("\n\n"), "Copier la réponse"));
	set(article, "class", message?.role === "user" ? "msg-user" : message?.role === "assistant" ? "prose" : "notice");
	place.append(article);
	followEnd();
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
	breakTurn();
	const article = make("article", { class: "notice" });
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
	const todo = statuses.get(TODO);
	tasksAre(todo === undefined ? undefined : todo.split("\n"));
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
 * read only, one folded line that says how many wait and the first of them, each message under
 * the fold with when pi delivers it. It also holds what the package's own agents send, which no
 * page may drop.
 */
export function drawQueue(queue) {
	const section = $("queue");
	const items = [...queue.steering.map((text) => [QUEUED.steering, text]), ...queue.followUp.map((text) => [QUEUED.followUp, text])];
	section.replaceChildren();
	set(section, "hidden", items.length === 0 && queue.hidden === 0);
	if (items.length === 0 && queue.hidden === 0) return;
	const total = items.length + queue.hidden;
	const summary = make("summary");
	const sign = make("span", { class: "qsign" });
	sign.append(icon("queue"));
	summary.append(sign, make("span", { class: "qt" }, `File d’attente · ${grouped(total)}`), make("span", { class: "qnext" }, `${items.length > 0 ? `« ${headOf(items[0][1].split("\n", 1)[0], 80).text}… »` : ""}${total > 1 ? " · la suivante attend derrière" : ""}`));
	const details = make("details", { class: "queue" });
	details.append(summary);
	const body = make("div", { class: "qbody" });
	const list = make("ul");
	for (const [kind, text] of items) {
		const item = make("li");
		item.append(make("span", { class: "qtext" }, text), make("span", { class: "when" }, ` · ${kind}`));
		list.append(item);
	}
	body.append(list);
	if (queue.hidden > 0) body.append(make("p", { class: "note" }, `${grouped(queue.hidden)} autre(s) message(s) en attente, non affiché(s).`));
	body.append(make("p", { class: "note" }, QUEUE_NOTE));
	details.append(body);
	section.append(details);
}

/** Whether the reader is at the end of the transcript, and how many lines came since they left it. */
let atEnd = true;
let unseen = 0;

/** The transcript scrolled: at its end, the count of what came goes; away from it, the chip says how much came. */
export function scrolled() {
	const scroller = $("scroll");
	const left = Number(scroller.scrollHeight) - Number(scroller.scrollTop) - Number(scroller.clientHeight);
	atEnd = !Number.isFinite(left) || left < 48;
	if (atEnd) unseen = 0;
	showBack();
}

function showBack() {
	const back = $("backto");
	set(back, "hidden", atEnd);
	putText($("backto-text"), unseen > 0 ? `Revenir à la fin · ${grouped(unseen)} ligne${unseen > 1 ? "s" : ""} nouvelle${unseen > 1 ? "s" : ""}` : "Revenir à la fin");
}

/** Something came at the end of the transcript: kept in view while the reader is there, counted otherwise. */
function followEnd() {
	if (atEnd) { toEnd(); return; }
	unseen++;
	showBack();
}

/** « Revenir à la fin »: the end of the transcript, its run line, in view. */
export function toEnd() {
	const scroller = $("scroll");
	if (Number.isFinite(Number(scroller.scrollHeight))) scroller.scrollTop = scroller.scrollHeight;
	atEnd = true;
	unseen = 0;
	showBack();
}

/** A conversation drawn from nothing. */
export function clearTranscript() {
	$("messages").replaceChildren(); $("active").replaceChildren(); statuses.clear(); drawStatuses();
	turn = undefined; runTurns = []; lastFinished = undefined; inRun = false; userAt = undefined;
	entries.clear(); groupedLines.clear(); regrouping.clear();
	forgetCards(); forgetFolds(); forgetChanges();
	toEnd();
}
