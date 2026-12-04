// The saved sessions of every folder, beside the panel that lists them (panel.js). pi saves each
// thread's session on disk, in the folder the server keeps for the session's folder; a session
// opens as a thread of its own, by the handle the server gave it, never by a path, and one a live
// thread holds selects that thread. In the row under the composer, the selected thread's session
// is renamed (`set_session_name`), and started again from one of the user's messages
// (`get_fork_messages`, `fork`): pi replaces the session in the same thread by a new one that holds
// the conversation up to that message, the one before stays saved, and the message's text comes
// back to the composer.
import { language, onLanguage, said, t } from "/i18n.js";
import { api } from "/api.js";
import { putDraft } from "/composer.js";
import { button } from "/controls.js";
import { $, make, set } from "/dom.js";
import { refreshSessions } from "/panel.js";
import { closePicker, keepPicker, openPicker, rowThread, sessionName } from "/settings.js";
import { choose, select } from "/threads.js";

/** What the fork's choice says before the user picks a message. */
export let FORK_NOTE;
onLanguage(() => { FORK_NOTE = t("sessions.forkNote"); });
/** What the rename panel says. */
export let RENAME_NOTE;
onLanguage(() => { RENAME_NOTE = t("sessions.renameNote"); });

const isCount = (value) => Number.isSafeInteger(value) && value > 0;

/**
 * Opens a saved session: the thread that holds it, or a thread of its own. The choice is the
 * user's from the click (threads.js): where a later one was made before the server answered, the
 * thread opened is listed and not shown. Whether it was shown.
 */
export async function openSession(session) {
	const choice = choose();
	if (typeof session.thread?.id === "string") return select(session.thread.id, said(session.thread.name), choice);
	const thread = await (await api("open", { handle: session.handle, language: language() })).json();
	const shown = await select(thread.id, said(thread.name), choice);
	await refreshSessions();
	return shown;
}

/** The panel that renames the selected thread's session. */
export function renameSession() {
	const id = rowThread();
	if (id === undefined) return;
	const field = make("input", { "aria-label": t("sessions.name"), placeholder: t("sessions.name") });
	field.value = sessionName() ?? "";
	const actions = make("div", { class: "actions" });
	actions.append(button(t("sessions.rename"), async () => {
		await api("command", { thread: id, command: { type: "set_session_name", name: field.value } });
		if (rowThread() === id) closePicker();
		await refreshSessions();
	}), button(t("dialogs.cancel"), closePicker));
	const picker = $("picker");
	picker.replaceChildren(make("h3", {}, t("sessions.renameTitle")), make("p", { class: "note" }, RENAME_NOTE), field, actions);
	set(picker, "hidden", false);
	keepPicker(renameSession);
}

/** The user's messages of the selected thread's session, the last first, to start it again from one of them. */
export async function forkFrom() {
	const id = rowThread();
	if (id === undefined) return;
	const answer = (await (await api("command", { thread: id, command: { type: "get_fork_messages" } })).json()).data;
	if (rowThread() !== id) return;
	const messages = (Array.isArray(answer?.messages) ? answer.messages : []).filter((message) => typeof message?.entryId === "string" && typeof message?.text === "string");
	openPicker(t("sessions.forkTitle"), [...messages].reverse().map((message) => ({
		label: message.text,
		current: false,
		choose: async () => {
			const forked = (await (await api("command", { thread: id, command: { type: "fork", entryId: message.entryId } })).json()).data;
			if (rowThread() !== id) return;
			closePicker();
			if (forked?.cancelled === true) throw new Error(t("sessions.forkCancelled"));
			if (typeof forked?.text === "string") putDraft(forked.text);
			await refreshSessions();
		},
	})), [FORK_NOTE, ...(messages.length === 0 ? [t("sessions.noMessage")] : []), ...(isCount(answer?.hidden) ? [t("sessions.olderHidden", { count: answer.hidden })] : [])]);
	keepPicker(forkFrom);
}
