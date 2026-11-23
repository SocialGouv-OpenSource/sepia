// The threads of the server, the one selected, its stream of records and what the page does
// with each record.
import { api } from "/api.js";
import { button, enabled, error } from "/controls.js";
import { dialogs, forgetQuestion } from "/dialogs.js";
import { $, set } from "/dom.js";
import { childExitText, editableText, putText } from "/text.js";
import { clearPreview, clearTranscript, drawMessage, drawPreview, drawSkipped, statusesOf, takeStatus } from "/transcript.js";

let selected;
let controller;
let permissionCommand = "permissions";
const drafts = new Map();
const editorRequests = new Set();

export async function list() {
	const { threads } = await (await api("threads")).json();
	$("threads").replaceChildren(...threads.map((thread) => set(button(`${thread.name}${thread.questions ? " · question" : ""}${thread.exited ? " · terminé" : ""}`, () => select(thread.id, thread.name)), "aria-current", String(thread.id === selected))));
}

/** Draws the first question of a queue of the selected thread, answered on that thread. */
function showQuestion(queue) {
	const thread = selected;
	dialogs(queue, async (response) => {
		await api("answer", { thread, response });
		await list();
	});
}

/** What the page does with a record of the selected thread's stream. */
export function event(record) {
	if (record.type === "snapshot") {
		clearTranscript(); forgetQuestion();
		permissionCommand = record.permissionCommand;
		statusesOf(record.state);
		for (const item of record.events) event(item);
		if (record.active) event(record.active);
		showQuestion(record.dialogs); enabled(!record.exited); set($("end"), "disabled", false);
		if (record.truncated) putText($("connection"), "Connecté · seuls les messages récents sont conservés.");
		if (record.exited) putText($("connection"), childExitText(record.code, record.signal));
		return;
	}
	if (record.type === "dialogs") { showQuestion(record.dialogs); void list().catch(error); return; }
	if (record.type === "child_exit" || record.type === "agent_settled" || (record.type === "record_skipped" && record.recordType === "message_end")) clearPreview();
	if (record.type === "child_exit") { enabled(false); set($("end"), "disabled", false); putText($("connection"), childExitText(record.code, record.signal)); return; }
	if (record.type === "message_end") { clearPreview(); drawMessage(record.message); }
	if (record.type === "record_skipped") drawSkipped(record);
	if (record.type === "assistant_preview") drawPreview(record);
	if (record.type !== "extension_ui_request") return;
	if (record.method === "notify") drawMessage({ role: "custom", content: record.message });
	if (record.method === "setTitle") putText($("heading"), record.title);
	if (record.method === "set_editor_text" && !editorRequests.has(`${selected}:${record.id}`)) {
		editorRequests.add(`${selected}:${record.id}`);
		$("message").value = editableText(record.text); drafts.set(selected, $("message").value);
	}
	if (record.method === "setStatus" || record.method === "setWidget") takeStatus(record);
}

/** Selects a thread and follows its stream, reconnecting to a snapshot until another is selected. */
export async function select(id, name) {
	controller?.abort(); controller = new AbortController(); const signal = controller.signal;
	if (selected) drafts.set(selected, $("message").value);
	clearPreview();
	selected = id; forgetQuestion(); $("message").value = drafts.get(id) ?? ""; set($("question"), "hidden", true);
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

/** The draft of the selected thread, kept as it is typed. */
export function keepDraft() { if (selected) drafts.set(selected, $("message").value); }

export async function newThread() {
	set($("new"), "disabled", true);
	try { const thread = await (await api("new")).json(); await select(thread.id, thread.name); } finally { set($("new"), "disabled", false); }
}

export async function endThread() {
	const id = selected;
	await api("end", { thread: id });
	if (selected === id) { controller?.abort(); drafts.delete(id); selected = undefined; clearPreview(); enabled(false); showQuestion([]); putText($("connection"), "Fil terminé."); }
	await list();
}

/** The package's own question for the permission mode: the one way the page changes it. */
export function askMode() { return api("command", { thread: selected, command: { type: "prompt", message: `/${permissionCommand}` } }); }

export function abortRun() { return api("command", { thread: selected, command: { type: "abort" } }); }

/** Sends the composer's message to the selected thread, which empties it once pi took it, unless it changed meanwhile. */
export function send(submit) {
	submit.preventDefault();
	const thread = selected; const message = $("message").value;
	if (!message.trim()) return;
	set($("send"), "disabled", true);
	void api("command", { thread, command: { type: "prompt", message } }).then(() => { if (selected === thread && $("message").value === message) { $("message").value = ""; drafts.set(thread, ""); } }).catch(error).finally(() => { if (selected === thread) set($("send"), "disabled", false); });
}
