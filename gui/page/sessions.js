// The saved sessions of the project. pi saves each thread's session on disk, in the folder the
// server chose for the project, and the side bar lists them: the ones changed last, by the name
// each was given or its first message, with a search by title. A session opens as a thread of
// its own, by the handle the server gave it, never by a path; one a live thread holds selects
// that thread. In the row under the composer, the selected thread's session is renamed
// (`set_session_name`), and started again from one of the user's messages (`get_fork_messages`,
// `fork`): pi replaces the session in the same thread by a new one that holds the conversation up
// to that message, the one before stays saved, and the message's text comes back to the
// composer.
import { api, hasKey } from "/api.js";
import { grouped } from "/bounds.js";
import { putDraft } from "/composer.js";
import { button, error } from "/controls.js";
import { $, make, set } from "/dom.js";
import { putText } from "/text.js";
import { closePicker, openPicker, rowThread, sessionName } from "/settings.js";
import { select } from "/threads.js";

/** The milliseconds the search waits for the typing to pause before it asks the server. */
export const SEARCH_DELAY = 250;
/** What the fork's choice says before the user picks a message. */
export const FORK_NOTE = "Pi repart du message choisi, dans ce même fil : une nouvelle session reprend la conversation jusqu’à ce message, dont le texte revient dans la zone de saisie, et la session d’avant reste enregistrée. C’est refusé pendant une exécution ou un compactage, quand une question attend, et tant que des agents lancés en arrière-plan peuvent encore travailler : pi les arrêterait.";
/** What the rename panel says. */
export const RENAME_NOTE = "Le nom s’écrit dans le fichier de la session ; la liste des sessions enregistrées le montre à la place du premier message.";

/** The listing asked last: an answer to one asked before it is not drawn. */
let asked = 0;
let searching;

const isCount = (value) => Number.isSafeInteger(value) && value > 0;
const two = (value) => String(value).padStart(2, "0");

/** The days the list groups the sessions by, the one changed last first: today, yesterday, the six days before, then earlier. */
const DAYS = Object.freeze(["Aujourd’hui", "Hier", "Cette semaine", "Plus tôt"]);
const DAY = 24 * 60 * 60 * 1000;

/** When a session's file last changed, or nothing when the server does not say. */
const whenOf = (session) => (typeof session.modified === "number" && Number.isFinite(session.modified) ? new Date(session.modified) : undefined);

/** The group of a date: how many days before today it is, by the page's clock. */
function dayOf(when) {
	if (when === undefined) return DAYS[3];
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	const days = Math.floor((today.getTime() - new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime()) / DAY);
	return days <= 0 ? DAYS[0] : days === 1 ? DAYS[1] : days < 7 ? DAYS[2] : DAYS[3];
}

/** A session as the list names it: its title, or that it has none, then, dim, when its file last changed: the time of a day of this week, the date of an earlier one. */
function labelOf(session, node) {
	const title = typeof session.title === "string" && session.title !== "" ? session.title : "Session sans titre";
	const when = whenOf(session);
	node.append(make("span", { class: "sname" }, title));
	if (when !== undefined) node.append(make("span", { class: "meta" }, ` · ${dayOf(when) === DAYS[3] ? `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())} ` : ""}${two(when.getHours())}:${two(when.getMinutes())}`));
	return node;
}

/** Opens a saved session: the thread that holds it, or a thread of its own. */
async function openSaved(session) {
	if (typeof session.thread?.id === "string") {
		await select(session.thread.id, session.thread.name);
		return;
	}
	const thread = await (await api("open", { handle: session.handle })).json();
	await select(thread.id, thread.name);
	await refreshSessions();
}

/** Draws the list the server gave, and what it did not read or did not take for a session of this project. */
function drawSessions(listing, query) {
	const sessions = (Array.isArray(listing?.sessions) ? listing.sessions : []).filter((session) => typeof session?.handle === "string");
	const list = $("saved");
	list.replaceChildren();
	let day;
	for (const session of sessions) {
		// The sessions come the one changed last first: a day's group starts at its first.
		const group = dayOf(whenOf(session));
		if (group !== day) { day = group; list.append(make("p", { class: "day" }, group)); }
		const node = labelOf(session, button("", () => openSaved(session)));
		if (typeof session.thread?.name === "string") node.append(make("span", { class: "mark" }, ` · ouverte dans ${session.thread.name}`));
		list.append(node);
	}
	putText($("session-count"), sessions.length === 0 ? "" : grouped(sessions.length));
	if (sessions.length === 0) list.append(make("p", { class: "note" }, query ? `Aucune session ne correspond à « ${query} ».` : "Aucune session pour l’instant : chaque fil s’enregistre ici dès son premier message."));
	if (isCount(listing?.unread)) list.append(make("p", { class: "note" }, `${grouped(listing.unread)} fichier(s) non lu(s), plus ancien(s) ou au-delà du temps d’une lecture : cherchez par titre pour remonter plus loin.`));
	if (isCount(listing?.ignored)) list.append(make("p", { class: "note" }, `${grouped(listing.ignored)} fichier(s) ignoré(s) : ni session lisible de ce projet, ni fichier ordinaire.`));
	if (isCount(listing?.unlooked)) list.append(make("p", { class: "note" }, `${grouped(listing.unlooked)} entrée(s) du dossier non examinée(s), récentes ou non : le dossier en tient plus que le serveur n’en regarde.`));
	if (isCount(listing?.unsure)) list.append(make("p", { class: "note" }, `${grouped(listing.unsure)} session(s) longue(s) dont le titre n’est peut-être pas le dernier nom donné : le serveur n’a pas lu le milieu de leur fichier.`));
}

/** Asks the server for the saved sessions, those the search names if it says something, and draws them. */
export async function refreshSessions() {
	if (!hasKey()) return;
	const mine = ++asked;
	const query = $("search").value.trim();
	const listing = await (await api("sessions", query ? { query } : {})).json();
	if (mine === asked) drawSessions(listing, query);
}

/** The search, once the typing pauses. */
export function searchSessions() {
	clearTimeout(searching);
	searching = setTimeout(() => { void refreshSessions().catch(error); }, SEARCH_DELAY);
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
