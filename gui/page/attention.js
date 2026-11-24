// What each thread asks of the user, as the server's attention stream says it: the mark a thread
// carries in the list, and a notification of the browser when a thread the page does not show
// asks a question or ends a run. A notification says a fixed text and the thread's name as the
// server makes it (`Fil N`), never what a model, a tool or an extension wrote. The browser is
// asked for the permission to notify on a click of the user's alone, never as the page opens.
import { $, icon, make, set } from "/dom.js";

/** The marks of a thread in the list, the first that holds: what the thread asks of the user, in words. */
const MARKS = [
	["exited", "arrêté"],
	["input", "question en attente"],
	["working", "en cours"],
	["done", "fini, non vu"],
];
/** What a notification says of a thread, by what it did. */
const NOTICES = Object.freeze({
	input: "Une question attend votre réponse.",
	done: "L’exécution est terminée.",
	exited: "Le processus du fil s’est arrêté.",
});
/** A thread's name as the server makes it: a notification names a thread by it, and by no other text. */
const SERVER_NAME = /^Fil [1-9][0-9]{0,5}$/;
/** What the button says of the browser's permission to notify, by the state the browser gives. */
const PERMISSION = Object.freeze({
	default: "Activer les notifications",
	granted: "Notifications activées",
	denied: "Notifications refusées par le navigateur",
});
const UNAVAILABLE = "Notifications indisponibles dans ce navigateur";

/** The mark of a thread in the list: its kind and its words, with how its process ended; none for a thread that asks nothing. */
export function markOf(entry) {
	const found = MARKS.find(([kind]) => entry?.[kind] === true);
	if (found === undefined) return undefined;
	const [kind, words] = found;
	return { kind, text: kind === "exited" ? `${words}${exitOf(entry)}` : words };
}

/** How a thread's process ended, beside its mark: its status, or the name of its signal; nothing else the server sends in their place. */
function exitOf(entry) {
	if (Number.isInteger(entry.code)) return ` (code ${entry.code})`;
	return typeof entry.signal === "string" && /^SIG[A-Z0-9]{1,12}$/.test(entry.signal) ? ` (signal ${entry.signal})` : "";
}

/**
 * What a change of a thread asks a notification for: a question it asks now, a run it ended, or
 * its process that ended during a run. None for a thread the page had not been told of before.
 */
export function noticeOf(before, entry) {
	if (before === undefined) return undefined;
	if (entry.input === true && before.input !== true) return "input";
	if (before.working === true && entry.working !== true) return entry.exited === true ? "exited" : "done";
	return undefined;
}

/** A notification of the browser, once the user let the page notify: the thread's name and a fixed text. */
export function notify(entry, notice) {
	if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
	const name = SERVER_NAME.test(String(entry.name)) ? entry.name : "un fil";
	// The tag puts it in the place of the thread's notification before, whichever page made it.
	new Notification(`sepia · ${name}`, { body: NOTICES[notice], tag: `sepia-${entry.id}` });
}

/** Says on its button whether the page may notify; the button asks the browser while it has not answered. */
export function showPermission() {
	const control = $("notify");
	const state = typeof Notification === "undefined" ? undefined : Notification.permission;
	control.replaceChildren(icon("bell"), make("span", {}, typeof state === "string" && Object.hasOwn(PERMISSION, state) ? PERMISSION[state] : UNAVAILABLE));
	set(control, "disabled", state !== "default");
}

/** Asks the browser for the permission to notify: what a click of the user's runs, and nothing else. */
export async function askPermission() {
	if (typeof Notification === "undefined" || Notification.permission !== "default") return;
	await Notification.requestPermission();
	showPermission();
}
