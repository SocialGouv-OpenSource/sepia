// The threads of the server, as its one attention stream says them; the one selected, its stream
// of records and what the page does with each record. A notification clicked — the browser's or
// the desktop application's — selects its thread, at once where the attention stream lists it,
// else once it does; a thread the stream says is gone is no longer followed.
import { onLanguage, onLanguageChange, t } from "/i18n.js";
import { api } from "/api.js";
import { noticeOf, notify } from "/attention.js";
import { queueOf } from "/bounds.js";
import { connectionSays, enabled, enabledDraft, error } from "/controls.js";
import { closeSheet, exitedIs, forgetCalls, questionsAre, retell, runIs } from "/atelier.js";
import { ended, fromState, interrupted, started, tick, updated } from "/cards.js";
import { composeFor, DRAFT, forget, putDraft, runningIs } from "/composer.js";
import { changeCame, dialogs, drawQuestionAnew, forgetQuestion } from "/dialogs.js";
import { onNotificationClicked, onScreen } from "/desktop.js";
import { $, focusedNowhere, make, set } from "/dom.js";
import { draftChoice, draftIs } from "/folders.js";
import { attentionIs, currentIs, labelOf, triageRows, whereIs } from "/panel.js";
import { closePaths, seenIn, seenInCall } from "/mentions.js";
import { changeIs, changesFromRecent, isChange } from "/review.js";
import { closePicker, compactingIs, sessionIs, settingsFor } from "/settings.js";
import { childExitText, putText } from "/text.js";
import { nameOf, NEW_SESSION, privateLabel } from "/triage.js";
import { clearPreview, clearTranscript, drawHistory, drawMessage, drawNested, drawPreview, drawQueue, drawSkipped, drawSummary, placeAlone, runEnds, runGoes, runStartedAt, runStarts, statusesOf, takeStatus } from "/transcript.js";

/** How often what time changes is said again (how long a run and a command have gone, how long a command has been silent), in milliseconds. */
export const RETOLD = 15_000;
// Time changes words alone: nothing moves on its own. A timer of a page's double does not keep its test running.
setInterval(() => { tick(); retell(); }, RETOLD)?.unref?.();

/** The records of a snapshot drawn before the page yields to the browser, so that a long conversation never holds it. */
const SLICE = 50;

let selected;
/** The name the selected thread was selected by: the bar says it until its snapshot gives a title. */
let selectedName = "";
let controller;
let permissionCommand = "permissions";
const editorRequests = new Set();
/** The threads of the server in the order they were made, each as the attention stream last said it. */
let threads = new Map();

/** Gives `each` every record of a stream of the server, a line of JSON at a time, until it ends or `signal` stops it. */
async function records(response, signal, each) {
	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = "";
	while (!signal?.aborted) {
		const { value, done } = await reader.read(); if (done) return;
		buffer += value;
		let end;
		while ((end = buffer.indexOf("\n")) !== -1) { const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!signal?.aborted) each(JSON.parse(line)); }
	}
}

/** A notification for what a thread now asks of the user, unless the page shows it: it is selected and its tab is on screen, its window focused in the application. */
function noticed(before, thread) {
	const notice = noticeOf(before, thread);
	if (notice !== undefined && !(thread.id === selected && onScreen())) notify(thread, notice, labelOf(thread.folder), notificationClicked);
}

/**
 * What the page does with a record of the attention stream: the panel follows every record (the
 * threads, the folders), and a notification says what changed of a thread: a snapshot's threads,
 * a thread made or changed, a thread ended.
 */
function attended(record) {
	attentionIs(record);
	if (record.type === "snapshot") {
		const before = threads;
		threads = new Map(record.threads.map((thread) => [thread.id, thread]));
		for (const thread of threads.values()) noticed(before.get(thread.id), thread);
		// A snapshot is every thread of the server: one the page was told of and that it no longer lists is gone, a gone record lost while the stream was cut.
		if (before.has(selected) && !threads.has(selected)) goneFromTheServer();
		clickedListed();
		looked();
	} else if (record.type === "thread") {
		const before = threads.get(record.thread.id);
		threads.set(record.thread.id, record.thread);
		noticed(before, record.thread);
		clickedListed();
	} else if (record.type === "gone") {
		threads.delete(record.id);
		if (record.id === clicked) clicked = undefined;
		if (record.id === selected) goneFromTheServer();
	}
}

/**
 * The thread on screen is gone from the server (ended from another page): it is no longer
 * followed, the line under the bar says so, and the page shows what it shows with nothing selected
 * — its title, an empty transcript, no control of a thread — rather than a draft, so that nothing
 * takes the composer or the focus from under the user, and the line stays to say why.
 */
function goneFromTheServer() {
	const id = selected;
	controller?.abort(); controller = undefined;
	stopDrawing();
	selected = undefined; selectedName = "";
	forget(id); forgetQuestion(); showQuestion([]); set($("question"), "hidden", true);
	clearPreview(); clearTranscript(); drawQueue(queueOf(undefined));
	closeSheet(); forgetCalls(); questionsAre(0); runIs(false); exitedIs(false); runningIs(false);
	settingsFor(undefined); enabled(false); closePaths();
	putText($("heading"), t("html.heading")); putText($("where"), "");
	connectionSays(() => t("threads.goneElsewhere"));
	currentIs(undefined);
}

/** Settles at the first snapshot of the attention stream: the page's first look at the threads. */
let looked;
const firstLook = new Promise((resolve) => { looked = resolve; });
/**
 * The thread of the latest notification clicked that the attention stream did not list yet: selected
 * once a snapshot or a thread record lists it, before and after the page's first look alike. A
 * notification clicked later replaces it; a choice of the user's (`select`, `openDraft`) and the
 * stream saying the thread is gone drop it; the page's own choice as it opens does not.
 */
let clicked;
/** True while the page chooses by itself what it shows as it opens: that choice leaves a clicked notification waiting. */
let choosingByItself = false;

/** A notification clicked, the browser's or the application's: its thread brought forward, now or once the stream lists it. */
export function notificationClicked(id) {
	const thread = threads.get(id);
	if (thread === undefined) { clicked = id; return; }
	select(id, nameOf(thread)).catch(error);
}
onNotificationClicked(notificationClicked);

/** The thread of a notification clicked earlier, selected once the stream lists it. */
function clickedListed() {
	const thread = clicked === undefined ? undefined : threads.get(clicked);
	if (thread !== undefined) select(thread.id, nameOf(thread)).catch(error);
}

/**
 * What the page shows as it opens, once it knows the folders and has had its first look at the
 * threads, and only when nothing is shown yet: a choice made meanwhile (a session clicked in the
 * panel, one the search found, a notification clicked whose thread is listed) stands. Else the
 * first session of « À traiter » whose question waits, so that the question is seen; else a new
 * session's draft in the folder the rule gives (draftOf of listing.js), which `opening` opens. A
 * notification clicked whose thread is not listed yet still waits for it, and wins over that
 * choice once the stream lists it. The draft takes the focus only where nothing holds it: a search
 * typed meanwhile, or the settings open, keep it.
 */
export async function openAtStart(opening) {
	await firstLook;
	if (selected !== undefined) return;
	choosingByItself = true;
	try {
		const waiting = triageRows().map((row) => threads.get(row.id)).find((thread) => thread?.input === true);
		if (waiting !== undefined) return select(waiting.id, nameOf(waiting));
		opening(focusedNowhere());
	} finally { choosingByItself = false; }
}

/**
 * Follows the attention of every thread on one stream for as long as the page is open,
 * reconnecting to a snapshot when it is cut: a stream for each thread would take the browser's
 * connections to the server.
 */
export function followAttention() {
	void (async () => {
		for (;;) {
			try { await records(await api("attention"), undefined, attended); } catch (cause) { error(cause); }
			await new Promise((resolve) => setTimeout(resolve, 1500));
		}
	})();
}

/** Draws the first question of a queue of the selected thread, answered on that thread; the task list makes way for it. */
function showQuestion(queue) {
	const thread = selected;
	dialogs(queue, async (response) => {
		await api("answer", { thread, response });
	});
}

/** The snapshot being drawn: each one drawn anew, or a thread selected, ends the one before. */
let drawing = 0;
/** The records that came while a snapshot is drawn, drawn after it in their order; none when no snapshot is drawn. */
let held;

/** Stops the snapshot being drawn: nothing more of it is drawn. */
function stopDrawing() { drawing++; held = undefined; }

/** What the page does with a record of the selected thread's stream. */
export function event(record) {
	if (record.type === "snapshot") { drawSnapshot(record).catch(error); return; }
	if (held) { held.push(record); return; }
	apply(record);
}

/**
 * A thread as a page that joins it is sent it: its question and its controls at once, then its
 * records SLICE at a time, the page yielding between two slices, then the calls still running,
 * the answer being written and what came meanwhile. A snapshot that cannot be drawn says why,
 * and what came meanwhile is drawn all the same.
 */
async function drawSnapshot(record) {
	stopDrawing();
	const mine = drawing;
	held = [];
	try {
		clearTranscript(); drawQuestionAnew();
		permissionCommand = record.permissionCommand;
		// « Sans dossier » comes without a label, which the page names; a thread without a title is a new session.
		if (record.folder !== null && typeof record.folder === "object") { crumb(record.folder.private === true ? privateLabel() : record.folder.label, record.title === null ? NEW_SESSION : typeof record.title === "string" && record.title !== "" ? record.title : selectedName); worksIn(record.folder); }
		// The change published beside the question, before the question it is drawn in.
		changeIs(record.state.change);
		showQuestion(record.dialogs);
		statusesOf(record.state);
		runningIs(record.state.running);
		sessionIs(record.state.session);
		compactingIs(record.state.compacting === true);
		drawQueue(queueOf(record.state.queue));
		enabled(!record.exited); if (record.exited) closePaths(); set($("end"), "disabled", false);
		exitedIs(record.exited === true);
		if (record.truncated) { connectionSays(() => t("threads.connectedRecent")); changesFromRecent(); }
		if (record.exited) connectionSays(() => childExitText(record.code, record.signal));
		for (let from = 0; from < record.events.length; from += SLICE) {
			if (from > 0) {
				await new Promise((resolve) => setTimeout(resolve, 0));
				if (mine !== drawing) return;
			}
			for (const item of record.events.slice(from, from + SLICE)) apply(item);
		}
		fromState(record.state.calls, placeAlone);
		if (record.state.running === true) { runGoes(); runIs(true, runStartedAt()); } else runEnds();
		if (record.exited) interrupted();
		if (record.active) apply(record.active);
	} catch (cause) { error(cause); }
	const later = held;
	held = undefined;
	for (const item of later) apply(item);
	// A snapshot drawn for a change of language leaves the transcript where the reader had it.
	if (scrolledTo !== undefined && mine === drawing) { $("scroll").scrollTop = scrolledTo; scrolledTo = undefined; }
}

/** Where the transcript was scrolled to when a change of language drew it anew. */
let scrolledTo;

function apply(record) {
	if (record.type === "dialogs") { showQuestion(record.dialogs); return; }
	if (record.type === "child_exit" || record.type === "agent_settled" || (record.type === "record_skipped" && record.recordType === "message_end")) clearPreview();
	if (record.type === "child_exit") { interrupted(); runEnds(); runIs(false); exitedIs(true); runningIs(false); drawQueue(queueOf(undefined)); compactingIs(false); closePicker(); enabled(false); closePaths(); set($("end"), "disabled", false); connectionSays(() => childExitText(record.code, record.signal)); return; }
	if (record.type === "agent_start") { runStarts(); runIs(true); runningIs(true); }
	if (record.type === "agent_settled") { runEnds(); runIs(false); runningIs(false); }
	if (record.type === "session_state") sessionIs(record.session);
	if (record.type === "compaction_start") compactingIs(true);
	if (record.type === "compaction_end") compactingIs(false, record);
	if (record.type === "queue_update") drawQueue(queueOf(record));
	if (record.type === "message_end") { clearPreview(); drawMessage(record.message); seenIn(record.message); }
	if (record.type === "tool_execution_start") { started(record, placeAlone); seenInCall(record.args); }
	if (record.type === "tool_execution_update") updated(record, placeAlone);
	if (record.type === "tool_execution_end") ended(record);
	if (record.type === "record_skipped") drawSkipped(record);
	if (record.type === "assistant_preview") drawPreview(record);
	if (record.type === "session_history") drawHistory(record);
	if (record.type === "history_summary") drawSummary(record);
	if (record.type === "history_nested") drawNested();
	if (record.type !== "extension_ui_request") return;
	if (record.method === "notify") drawMessage({ role: "custom", content: record.message });
	if (record.method === "setTitle") putText($("heading"), record.title);
	if (record.method === "set_editor_text" && !editorRequests.has(`${selected}:${record.id}`)) {
		editorRequests.add(`${selected}:${record.id}`);
		putDraft(record.text);
	}
	if (isChange(record)) { changeIs(record.widgetLines); changeCame(); return; }
	if (record.method === "setStatus" || record.method === "setWidget") takeStatus(record);
}

/** Selects a thread and follows its stream, reconnecting to a snapshot until another is selected. */
export async function select(id, name) {
	if (!choosingByItself) clicked = undefined;
	controller?.abort();
	stopDrawing();
	clearPreview(); drawQueue(queueOf(undefined));
	selected = id; forgetQuestion(); composeFor(id); settingsFor(id); set($("question"), "hidden", true);
	closeSheet(); questionsAre(0); runIs(false); exitedIs(false); forgetCalls();
	selectedName = String(name ?? ""); putText($("heading"), name); putText($("where"), ""); enabled(false); draftIs(null); currentIs(id);
	follow(id);
}

/** Follows a thread's stream, reconnecting to a snapshot, until another thread is followed. */
function follow(id) {
	controller?.abort(); controller = new AbortController(); const signal = controller.signal;
	void (async () => {
		while (!signal.aborted) {
			try {
				connectionSays(() => t("threads.connecting"));
				const response = await api("events", { thread: id }, signal);
				connectionSays(() => t("threads.connected"));
				await records(response, signal, event);
			} catch (cause) { if (signal.aborted) return; error(cause); }
			if (signal.aborted) return;
			closePaths(); enabled(false); connectionSays(() => t("threads.reconnecting"));
			await new Promise((resolve) => setTimeout(resolve, 1500));
		}
	})();
}

/**
 * A change of language: the bar says the page's own title, a draft's folder, or the thread on
 * screen, which is followed anew, so that its snapshot draws every record in the new language —
 * the question it asks keeping what is typed in it, the transcript where the reader left it. The
 * question is drawn at once (dialogs.js); what the transcript drew stays in the language it was
 * drawn in until the snapshot comes.
 */
onLanguageChange(() => {
	if (selected === undefined) { putText($("heading"), t("html.heading")); return; }
	if (selected === DRAFT) { const draft = draftChoice(); if (draft !== null && draft !== undefined) draftShown(draft); return; }
	const thread = threads.get(selected);
	if (thread !== undefined) selectedName = nameOf(thread);
	putText($("heading"), selectedName);
	scrolledTo = $("scroll").scrollTop;
	stopDrawing();
	follow(selected);
});

/** The thread on screen, or the draft. */
export function selectedThread() { return selected; }

/** The bar's title: the folder's label, then the session's title. */
function crumb(label, title) {
	$("heading").replaceChildren(make("span", { class: "crumb" }, label), make("span", { class: "crumbsep" }, " › "), make("span", { class: "ctitle" }, title));
}

/** The line under the title: where the session works, its path left to right in a run of its own. */
function worksIn(folder) {
	const where = folder.private === true ? t("threads.aPrivateFolder") : whereIs(folder.path) ?? "";
	$("where").replaceChildren(make("span", {}, t("threads.worksIn")), make("span", { class: "path literal" }, where));
}

/** What the bar says of a draft: its folder and « Nouvelle session », and where it will work. */
export function draftShown(draft) {
	crumb(draft.label, NEW_SESSION);
	if (draft.where === null || draft.where === undefined) putText($("where"), draft.works);
	else $("where").replaceChildren(make("span", {}, t("threads.willWorkIn")), make("span", { class: "path literal" }, draft.where));
}

/**
 * A new session's draft, in a folder: no thread is made on the server before its first send
 * (`startThread`). The thread before stops being followed, the composer writes the draft, and its
 * folder control is shown.
 */
export function openDraft(draft, firstRun = false, focus = true) {
	if (!choosingByItself) clicked = undefined;
	controller?.abort(); controller = undefined;
	stopDrawing();
	clearPreview(); drawQueue(queueOf(undefined));
	selected = DRAFT; forgetQuestion(); composeFor(DRAFT); settingsFor(undefined); set($("question"), "hidden", true);
	closeSheet(); forgetCalls(); questionsAre(0); runIs(false); exitedIs(false); clearTranscript();
	enabledDraft(); set($("end"), "disabled", true);
	connectionSays(() => DRAFT_LINE);
	draftIs(draft, firstRun); draftShown(draft); currentIs(DRAFT);
	if (focus) $("message").focus();
}

/** What the line under the bar says of a draft. */
export let DRAFT_LINE;
onLanguage(() => { DRAFT_LINE = t("threads.draftLine"); });

/** The draft's first send: its thread, made in the folder chosen (`{ folder }`, `{ private: true }` or `{ path }`). */
export async function startThread(choice) {
	return (await api("new", choice)).json();
}

export async function endThread() {
	const id = selected;
	await api("end", { thread: id });
	forget(id);
	if (selected === id) { controller?.abort(); stopDrawing(); selected = undefined; clearPreview(); drawQueue(queueOf(undefined)); settingsFor(undefined); enabled(false); showQuestion([]); runIs(false); connectionSays(() => t("threads.ended")); currentIs(undefined); }
}

/** The package's own question for the permission mode: the one way the page changes it. */
export function askMode() { return api("command", { thread: selected, command: { type: "prompt", message: `/${permissionCommand}` } }); }
