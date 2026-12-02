// The saved sessions of every folder, beside the panel that lists them (panel.js). pi saves each
// thread's session on disk, in the folder the server keeps for the session's folder; a session
// opens as a thread of its own, by the handle the server gave it, never by a path, and one a live
// thread holds selects that thread. In the row under the composer, the selected thread's session
// is renamed (`set_session_name`), and started again from one of the user's messages
// (`get_fork_messages`, `fork`): pi replaces the session in the same thread by a new one that holds
// the conversation up to that message, the one before stays saved, and the message's text comes
// back to the composer.
import { api } from "/api.js";
import { grouped } from "/bounds.js";
import { putDraft } from "/composer.js";
import { button } from "/controls.js";
import { $, make, set } from "/dom.js";
import { refreshSessions } from "/panel.js";
import { said } from "/said.js";
import { closePicker, openPicker, rowThread, sessionName } from "/settings.js";
import { select } from "/threads.js";

/** What the fork's choice says before the user picks a message. */
export const FORK_NOTE = "Pi repart du message choisi, dans ce même fil : une nouvelle session reprend la conversation jusqu’à ce message, dont le texte revient dans la zone de saisie, et la session d’avant reste enregistrée. C’est refusé pendant une exécution ou un compactage, quand une question attend, et tant que des agents lancés en arrière-plan peuvent encore travailler : pi les arrêterait.";
/** What the rename panel says. */
export const RENAME_NOTE = "Le nom s’écrit dans le fichier de la session ; la liste des sessions le montre à la place du premier message.";

const isCount = (value) => Number.isSafeInteger(value) && value > 0;

/** Opens a saved session: the thread that holds it, or a thread of its own. */
export async function openSession(session) {
	if (typeof session.thread?.id === "string") {
		await select(session.thread.id, said(session.thread.name));
		return;
	}
	const thread = await (await api("open", { handle: session.handle })).json();
	await select(thread.id, said(thread.name));
	await refreshSessions();
}

/** The panel that renames the selected thread's session. */
export function renameSession() {
	const id = rowThread();
	if (id === undefined) return;
	const field = make("input", { "aria-label": "Nom de la session", placeholder: "Nom de la session" });
	field.value = sessionName() ?? "";
	const actions = make("div", { class: "actions" });
	actions.append(button("Renommer", async () => {
		await api("command", { thread: id, command: { type: "set_session_name", name: field.value } });
		if (rowThread() === id) closePicker();
		await refreshSessions();
	}), button("Annuler", closePicker));
	const picker = $("picker");
	picker.replaceChildren(make("h3", {}, "Renommer la session"), make("p", { class: "note" }, RENAME_NOTE), field, actions);
	set(picker, "hidden", false);
}

/** The user's messages of the selected thread's session, the last first, to start it again from one of them. */
export async function forkFrom() {
	const id = rowThread();
	if (id === undefined) return;
	const answer = (await (await api("command", { thread: id, command: { type: "get_fork_messages" } })).json()).data;
	if (rowThread() !== id) return;
	const messages = (Array.isArray(answer?.messages) ? answer.messages : []).filter((message) => typeof message?.entryId === "string" && typeof message?.text === "string");
	openPicker("Repartir d’un message", [...messages].reverse().map((message) => ({
		label: message.text,
		current: false,
		choose: async () => {
			const forked = (await (await api("command", { thread: id, command: { type: "fork", entryId: message.entryId } })).json()).data;
			if (rowThread() !== id) return;
			closePicker();
			if (forked?.cancelled === true) throw new Error("Pi n’est pas reparti de ce message : une extension l’en a empêché.");
			if (typeof forked?.text === "string") putDraft(forked.text);
			await refreshSessions();
		},
	})), [FORK_NOTE, ...(messages.length === 0 ? ["Cette session n’a encore aucun message de votre part."] : []), ...(isCount(answer?.hidden) ? [`${grouped(answer.hidden)} message(s) plus ancien(s) non proposé(s).`] : [])]);
}
