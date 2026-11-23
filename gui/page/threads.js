// The threads of the server, the one selected, its stream of records and what the page does
// with each record.
import { api } from "/api.js";
import { queueOf } from "/bounds.js";
import { button, enabled, error } from "/controls.js";
import { ended, fromState, interrupted, started, updated } from "/cards.js";
import { composeFor, forget, putDraft, runningIs } from "/composer.js";
import { dialogs, forgetQuestion } from "/dialogs.js";
import { $, set } from "/dom.js";
import { closePicker, compactingIs, sessionIs, settingsFor } from "/settings.js";
import { childExitText, putText } from "/text.js";
import { clearPreview, clearTranscript, drawMessage, drawPreview, drawQueue, drawSkipped, drawTodo, statusesOf, takeStatus } from "/transcript.js";

/** The records of a snapshot drawn before the page yields to the browser, so that a long conversation never holds it. */
const SLICE = 50;

let selected;
let controller;
let permissionCommand = "permissions";
const editorRequests = new Set();

export async function list() {
	const { threads } = await (await api("threads")).json();
	$("threads").replaceChildren(...threads.map((thread) => set(button(`${thread.name}${thread.questions ? " · question" : ""}${thread.exited ? " · terminé" : ""}`, () => select(thread.id, thread.name)), "aria-current", String(thread.id === selected))));
}

/** Draws the first question of a queue of the selected thread, answered on that thread; the task list makes way for it. */
function showQuestion(queue) {
	const thread = selected;
	dialogs(queue, async (response) => {
		await api("answer", { thread, response });
		await list();
	});
	drawTodo();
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
		clearTranscript(); forgetQuestion();
		permissionCommand = record.permissionCommand;
		showQuestion(record.dialogs);
		statusesOf(record.state);
		runningIs(record.state.running);
		sessionIs(record.state.session);
		compactingIs(record.state.compacting === true);
		drawQueue(queueOf(record.state.queue));
		enabled(!record.exited); set($("end"), "disabled", false);
		if (record.truncated) putText($("connection"), "Connecté · seuls les messages récents sont conservés.");
		if (record.exited) putText($("connection"), childExitText(record.code, record.signal));
		for (let from = 0; from < record.events.length; from += SLICE) {
			if (from > 0) {
				await new Promise((resolve) => setTimeout(resolve, 0));
				if (mine !== drawing) return;
			}
			for (const item of record.events.slice(from, from + SLICE)) apply(item);
		}
		fromState(record.state.calls);
		if (record.exited) interrupted();
		if (record.active) apply(record.active);
	} catch (cause) { error(cause); }
	const later = held;
	held = undefined;
	for (const item of later) apply(item);
}

function apply(record) {
	if (record.type === "dialogs") { showQuestion(record.dialogs); void list().catch(error); return; }
	if (record.type === "child_exit" || record.type === "agent_settled" || (record.type === "record_skipped" && record.recordType === "message_end")) clearPreview();
	if (record.type === "child_exit") { interrupted(); runningIs(false); drawQueue(queueOf(undefined)); compactingIs(false); closePicker(); enabled(false); set($("end"), "disabled", false); putText($("connection"), childExitText(record.code, record.signal)); return; }
	if (record.type === "agent_start") runningIs(true);
	if (record.type === "agent_settled") runningIs(false);
	if (record.type === "session_state") sessionIs(record.session);
	if (record.type === "compaction_start") compactingIs(true);
	if (record.type === "compaction_end") compactingIs(false, record);
	if (record.type === "queue_update") drawQueue(queueOf(record));
	if (record.type === "message_end") { clearPreview(); drawMessage(record.message); }
	if (record.type === "tool_execution_start") started(record);
	if (record.type === "tool_execution_update") updated(record);
	if (record.type === "tool_execution_end") ended(record);
	if (record.type === "record_skipped") drawSkipped(record);
	if (record.type === "assistant_preview") drawPreview(record);
	if (record.type !== "extension_ui_request") return;
	if (record.method === "notify") drawMessage({ role: "custom", content: record.message });
	if (record.method === "setTitle") putText($("heading"), record.title);
	if (record.method === "set_editor_text" && !editorRequests.has(`${selected}:${record.id}`)) {
		editorRequests.add(`${selected}:${record.id}`);
		putDraft(record.text);
	}
	if (record.method === "setStatus" || record.method === "setWidget") takeStatus(record);
}

/** Selects a thread and follows its stream, reconnecting to a snapshot until another is selected. */
export async function select(id, name) {
	controller?.abort(); controller = new AbortController(); const signal = controller.signal;
	stopDrawing();
	clearPreview(); drawQueue(queueOf(undefined));
	selected = id; forgetQuestion(); composeFor(id); settingsFor(id); set($("question"), "hidden", true);
	putText($("heading"), name); enabled(false); await list();
	void (async () => {
		while (!signal.aborted) {
			try {
				putText($("connection"), "Connexion au fil…");
				const response = await api("events", { thread: id }, signal);
				putText($("connection"), "Connecté à ce fil");
				const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
				let buffer = "";
				while (!signal.aborted) {
					const { value, done } = await reader.read(); if (done) break;
					buffer += value;
					let end;
					while ((end = buffer.indexOf("\n")) !== -1) { const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!signal.aborted) event(JSON.parse(line)); }
				}
			} catch (cause) { if (signal.aborted) return; error(cause); }
			if (signal.aborted) return;
			enabled(false); putText($("connection"), "Connexion interrompue · nouvelle tentative…");
			await new Promise((resolve) => setTimeout(resolve, 1500));
		}
	})();
}

export async function newThread() {
	set($("new"), "disabled", true);
	try { const thread = await (await api("new")).json(); await select(thread.id, thread.name); } finally { set($("new"), "disabled", false); }
}

export async function endThread() {
	const id = selected;
	await api("end", { thread: id });
	forget(id);
	if (selected === id) { controller?.abort(); stopDrawing(); selected = undefined; clearPreview(); drawQueue(queueOf(undefined)); settingsFor(undefined); enabled(false); showQuestion([]); putText($("connection"), "Fil terminé."); }
	await list();
}

/** The package's own question for the permission mode: the one way the page changes it. */
export function askMode() { return api("command", { thread: selected, command: { type: "prompt", message: `/${permissionCommand}` } }); }
