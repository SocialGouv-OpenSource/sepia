import { newProfileChoice } from "/draft-profile.js";
import { questionWords } from "/question-presentation.js";
// The threads of the server, as its one attention stream says them; the one selected, its stream
// of records and what the page does with each record. A notification clicked — the browser's or
// the desktop application's — selects its thread, at once where the attention stream lists it,
// else once it does; a thread the stream says is gone is no longer followed. Every choice of what
// the page shows is applied in the order the user made it (`choose`, `stands`).
import { studioFacts, studioThread, studioRevision, studioExecution, studioTest } from "/studio-data.js";
import { language, onLanguage, onLanguageChange, t } from "/i18n.js";
import { api } from "/api.js";
import { noticeOf, notify } from "/attention.js";
import { queueOf } from "/bounds.js";
import { connectionSays, enabled, enabledDraft, error } from "/controls.js";
import { conversationEnded, conversationOpened, conversationsChanged, draftChanged } from "/conversation-tabs.js";
import { closeSheet, exitedIs, forgetCalls, questionsAre, retell, runIs } from "/atelier.js";
import { ended, fromState, interrupted, started, tick, updated } from "/cards.js";
import { composeFor, DRAFT, leftBehind, putDraft, retellSends, runningIs, sayLeft, threadGone } from "/composer.js";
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
setInterval(() => { tick(); retell(); retellSends(); }, RETOLD)?.unref?.();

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
	if (record.type === "studio_revision") { studioRevision(record.revision); return; }
	if (record.type === "snapshot") {
		const before = threads;
		threads = new Map(record.threads.map((thread) => [thread.id, thread]));
		for (const thread of threads.values()) noticed(before.get(thread.id), thread);
		// A snapshot is every thread of the server: one the page was told of and that it no longer lists is gone, a gone record lost while the stream was cut.
		// A thread the page made and the stream has not listed yet is none of them.
		for (const [id, entry] of before) {
			if (threads.has(id)) continue;
			if (id === selected) goneFromTheServer(entry); else threadGone(id, entry);
		}
		clickedListed();
		looked();
	} else if (record.type === "thread") {
		const before = threads.get(record.thread.id);
		threads.set(record.thread.id, record.thread);
		noticed(before, record.thread);
		clickedListed();
	} else if (record.type === "gone") {
		const entry = threads.get(record.id);
		threads.delete(record.id);
		if (record.id === clicked?.id) clicked = undefined;
		// Every thread's draft follows its thread: the one on screen stays there, the others are kept apart (composer.js).
		if (record.id === selected) goneFromTheServer(entry); else threadGone(record.id, entry);
	}
	if (["snapshot", "thread", "gone", "folders"].includes(record.type)) conversationsChanged(threads, record.type === "gone" ? record.id : undefined);
}

/**
 * The thread on screen is gone from the server (ended from another page): it is no longer
 * followed, the line under the bar says so, and the page shows what it shows with nothing selected
 * — its title, an empty transcript, no control of a thread — rather than a draft, so that nothing
 * takes the composer or the focus from under the user, and the line stays to say why. What the
 * composer held there stays in it, its text and its images (`leftBehind` of composer.js): the field
 * takes input, so that it can be selected and copied; nothing sends it, and no other draft takes it.
 */
function goneFromTheServer(entry) {
	const id = selected;
	controller?.abort(); controller = undefined;
	stopDrawing();
	selected = undefined; studioThread(); selectedName = "";
	const kept = leftBehind(id, entry); forgetQuestion(); showQuestion([]); set($("question"), "hidden", true);
	clearPreview(); clearTranscript(); drawQueue(queueOf(undefined));
	closeSheet(); forgetCalls(); questionsAre(0); runIs(false); exitedIs(false); runningIs(false);
	settingsFor(undefined); enabled(false); closePaths();
	if (kept) set($("message"), "disabled", false);
	putText($("heading"), t("html.heading")); putText($("where"), "");
	// What the composer keeps says the line, and says it again as a send to the thread settles.
	if (kept) sayLeft(); else connectionSays(() => t("threads.goneElsewhere"));
	currentIs(undefined);
}

/** Settles at the first snapshot of the attention stream: the page's first look at the threads. */
let looked;
const firstLook = new Promise((resolve) => { looked = resolve; });
/**
 * The order of the user's choices of what the page shows. Every choice takes a number when it
 * starts — a click, a key, a notification clicked, a draft's first send, which makes a thread — and
 * writing in the composer (its text, its images) is a choice too, of what it shows. A choice is
 * applied (`select`, `openDraft`) only while no later one was made: a choice that completes late
 * (a saved session `/api/open` opens, the thread a draft's first send makes) or one the page keeps
 * (a notification clicked before its thread is listed) never overrides a later choice of the
 * user's. The page's own choice as it opens (`BY_THE_PAGE`) is applied only while the user chose
 * nothing but notifications.
 */
let choices = 0;
/** The number of the latest choice that was not a writing in the composer. */
let moved = 0;
/** Whether every choice of the user so far was a notification clicked. */
let clicksAlone = true;
/** The page's own choice of what it shows as it opens. */
export const BY_THE_PAGE = "page";

/** A choice of the user's starts: its number. `notification` when it is a notification clicked. */
export function choose(notification = false) {
	choices++;
	moved = choices;
	if (!notification) clicksAlone = false;
	return choices;
}

/** The user writes in the composer: a choice of what it shows, later than every choice before. */
export function writing() {
	choices++;
}

/**
 * Images being prepared, counted by the choice current at their gesture. They hold only choices
 * made before that gesture: a later explicit choice remains free to show another thread.
 */
const provisional = new Map();
/**
 * A gesture that brings images to the composer (a paste, a drop, the window's): a writing once one
 * of them joins the draft. What it returns settles it — `true`, an image joined: the writing is made;
 * `false`, none did: no choice was made, and a notification clicked before it stands again.
 */
export function provisionalWriting() {
	const choice = choices;
	provisional.set(choice, (provisional.get(choice) ?? 0) + 1);
	let settled = false;
	return (taken) => {
		if (settled) return;
		settled = true;
		const left = provisional.get(choice) - 1;
		if (left === 0) provisional.delete(choice); else provisional.set(choice, left);
		if (taken && choices === choice) writing();
		clickedListed();
	};
}

/**
 * Whether a choice may still be applied: the page's own while the user chose nothing but
 * notifications; the user's while no later choice was made. A draft's first send (`continuing`)
 * stands also when the user only wrote in the composer since — in that draft, which no later choice
 * took off the screen: the thread it makes is that draft's.
 */
export function stands(choice, continuing = false) {
	if (choice === BY_THE_PAGE) return clicksAlone;
	return (choice === choices && !provisional.has(choice)) || (continuing && choice === moved);
}

/**
 * The latest notification clicked whose thread the attention stream did not list yet, with the
 * number of its choice: its thread is selected once a snapshot or a thread record lists it, unless
 * a later choice was made meanwhile (another click, a session opened, a draft opened, a writing in
 * the composer), which drops it; the stream saying the thread is gone drops it too.
 */
let clicked;

/** A notification clicked, the browser's or the application's: its thread brought forward, now or once the stream lists it. */
export function notificationClicked(id) {
	const choice = choose(true);
	const thread = threads.get(id);
	if (thread === undefined) { clicked = { id, choice }; return; }
	clicked = undefined;
	select(id, nameOf(thread), choice).catch(error);
}
onNotificationClicked(notificationClicked);

/** The thread of a notification clicked earlier, once the stream lists it: selected, unless a later choice was made. */
function clickedListed() {
	const thread = clicked === undefined ? undefined : threads.get(clicked.id);
	if (thread === undefined) return;
	// Images being made ready may be no writing: the click waits for them, while no other choice was made.
	if (provisional.has(clicked.choice) && clicked.choice === choices) return;
	const { choice } = clicked;
	clicked = undefined;
	select(thread.id, nameOf(thread), choice).catch(error);
}

/**
 * What the page shows as it opens, once it knows the folders and has had its first look at the
 * threads, and only when nothing is shown yet and the user chose nothing but notifications: a
 * choice made meanwhile (a session clicked in the panel, one the search found, even one whose
 * `/api/open` has not answered yet, a notification clicked whose thread is listed) stands. Else the
 * first session of « À traiter » whose question waits, so that the question is seen; else a new
 * session's draft in the folder the rule gives (draftOf of listing.js), which `opening` opens. A
 * notification clicked whose thread is not listed yet still waits for it, and wins over that
 * choice once the stream lists it, unless the user wrote in the composer meanwhile. The draft
 * takes the focus only where nothing holds it: a search typed meanwhile, or the settings open,
 * keep it.
 */
export async function openAtStart(opening) {
	await firstLook;
	if (selected !== undefined) return;
	const waiting = triageRows().map((row) => threads.get(row.id)).find((thread) => thread?.input === true);
	if (waiting !== undefined) return select(waiting.id, nameOf(waiting), BY_THE_PAGE);
	opening(focusedNowhere());
}

/**
 * Follows the attention of every thread on one stream for as long as the page is open,
 * reconnecting to a snapshot when it is cut: a stream for each thread would take the browser's
 * connections to the server.
 */
export function followAttention() {
	void (async () => {
		for (;;) {
			try { await records(await api("attention"), undefined, (record) => { heardAt = Date.now(); attended(record); }); } catch (cause) { error(cause); }
			heardAt = undefined;
			await new Promise((resolve) => setTimeout(resolve, 1500));
		}
	})();
}

/** When the attention stream last said anything, while it is open; undefined while it is cut. */
let heardAt;
/** How long the attention stream may stay silent and still be believed (`believed`, in milliseconds): the server writes a heartbeat every 15 s. */
export const ATTENTION_TIMES = { believed: 40_000 };
/**
 * Whether a question of the thread waits for the user, as an attention stream that is open and was
 * heard lately says it: a stream cut, or silent past BELIEVED_MS, says nothing of it.
 */
export function waitsOnAQuestion(id) {
	// Cut, the stream was heard at no time: `Date.now() - undefined` is no number, believed by no bound.
	return Date.now() - heardAt <= ATTENTION_TIMES.believed && threads.get(id)?.input === true;
}

/** The thread as the attention stream last said it, if it lists it. */
export function entryOf(id) { return threads.get(id); }

/** Selects a thread the attention stream lists, a choice of the user's; whether it was. */
export function openThread(id) {
	const thread = threads.get(id);
	if (thread === undefined) return false;
	select(id, nameOf(thread)).catch(error);
	return true;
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
		studioThread(selected, record.studio);
		studioTest(record.studioTest);
		studioExecution(record.execution);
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
	if (record.type === "studio") { studioThread(selected, record.proposal); return; }
	if (record.type === "studio_test") { studioTest(record.trial); return; }
	if (record.type === "studio_execution") { studioExecution(record.suggestion); return; }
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
	if (record.method === "notify") drawMessage({ role: "custom", content: questionWords(record)?.title ?? record.message });
	if (record.method === "setTitle") { studioFacts({ title: record.title }); putText($("heading"), record.title); }
	if (record.method === "set_editor_text" && !editorRequests.has(`${selected}:${record.id}`)) {
		editorRequests.add(`${selected}:${record.id}`);
		putDraft(record.text);
	}
	if (isChange(record)) { changeIs(record.widgetLines); changeCame(); return; }
	if (record.method === "setStatus" || record.method === "setWidget") takeStatus(record);
}

/**
 * Selects a thread and follows its stream, reconnecting to a snapshot until another is selected:
 * the choice `choice` (a new one by default, the user's choice made now), refused when a later
 * choice was made (`stands`). Whether it was applied.
 */
export async function select(id, name, choice = choose(), continuing = false) {
	if (!stands(choice, continuing)) return false;
	controller?.abort();
	stopDrawing();
	// A language refresh may still be waiting for its snapshot. Neither its scroll position
	// nor any messages or statuses may follow the reader into a different thread.
	if (selected !== id) { scrolledTo = undefined; clearTranscript(); }
	else clearPreview();
	drawQueue(queueOf(undefined));
	selected = id; studioThread(id); forgetQuestion(); composeFor(id); settingsFor(id); set($("question"), "hidden", true);
	closeSheet(); questionsAre(0); runIs(false); exitedIs(false); forgetCalls();
	selectedName = String(name ?? ""); putText($("heading"), name); putText($("where"), ""); enabled(false); draftIs(null); currentIs(id);
	conversationOpened(id, selectedName);
	follow(id);
	return true;
}

/** Follows a thread's stream, reconnecting to a snapshot, until another thread is followed. */
function follow(id) {
	controller?.abort(); controller = new AbortController(); const signal = controller.signal;
	void (async () => {
		while (!signal.aborted) {
			try {
				connectionSays(() => t("threads.connecting"));
				const response = await api("events", { thread: id, language: language() }, signal);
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
	studioFacts({ title, folder: label });
	$("heading").replaceChildren(make("span", { class: "crumb" }, label), make("span", { class: "crumbsep" }, " › "), make("span", { class: "ctitle" }, title));
}

/** The line under the title: where the session works, its path left to right in a run of its own. */
function worksIn(folder) {
	const where = folder.private === true ? t("threads.aPrivateFolder") : whereIs(folder.path) ?? "";
	$("where").replaceChildren(make("span", {}, t("threads.worksIn")), make("span", { class: "path literal" }, where));
}

/** What the bar says of a draft: its folder and « Nouvelle session », and where it will work. */
export function draftShown(draft) {
	draftChanged(true);
	crumb(draft.label, NEW_SESSION);
	if (draft.where === null || draft.where === undefined) putText($("where"), draft.works);
	else $("where").replaceChildren(make("span", {}, t("threads.willWorkIn")), make("span", { class: "path literal" }, draft.where));
}

/**
 * A new session's draft, in a folder: no thread is made on the server before its first send
 * (`startThread`). The thread before stops being followed, the composer writes the draft, and its
 * folder control is shown. The choice `choice` (a new one by default), refused when a later choice
 * was made; whether it was applied.
 */
export function openDraft(draft, firstRun = false, focus = true, choice = choose()) {
	if (!stands(choice)) return false;
	controller?.abort(); controller = undefined;
	stopDrawing();
	clearPreview(); drawQueue(queueOf(undefined));
	selected = DRAFT; studioThread(DRAFT); forgetQuestion(); composeFor(DRAFT); settingsFor(undefined); set($("question"), "hidden", true);
	closeSheet(); forgetCalls(); questionsAre(0); runIs(false); exitedIs(false); clearTranscript();
	enabledDraft(); set($("end"), "disabled", true);
	connectionSays(() => DRAFT_LINE);
	draftIs(draft, firstRun); draftShown(draft); currentIs(DRAFT);
	if (focus) $("message").focus();
	return true;
}

/** What the line under the bar says of a draft. */
export let DRAFT_LINE;
onLanguage(() => { DRAFT_LINE = t("threads.draftLine"); });

/** The draft's first send: its thread, made in the folder chosen (`{ folder }`, `{ private: true }` or `{ path }`). */
export async function startThread(choice, signal, profile = newProfileChoice()) {
	return (await api("new", { ...choice, ...profile, language: language() }, signal)).json();
}

export async function endThread() {
	const id = selected;
	await api("end", { thread: id });
	// The user ended it: its draft is kept apart as a thread gone's, never sent (composer.js).
	threadGone(id, threads.get(id));
	if (selected === id) { controller?.abort(); stopDrawing(); selected = undefined; studioThread(); clearPreview(); drawQueue(queueOf(undefined)); settingsFor(undefined); enabled(false); showQuestion([]); runIs(false); connectionSays(() => t("threads.ended")); currentIs(undefined); }
	conversationEnded(id);
}

/** The package's own question for the permission mode: the one way the page changes it. */
export function askMode() { return api("command", { thread: selected, command: { type: "prompt", message: `/${permissionCommand}` } }); }
