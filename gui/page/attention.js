// What each thread asks of the user, as the server's attention stream says it: the mark a live
// session carries in the panel, and a notification of the browser when a thread the page does
// not show asks a question or ends a run. The state of a thread is said once, in triage.js; a mark
// is that state's sign and words. A notification says a fixed text, the thread's name as the
// server makes it (`Fil N`) and its folder's label where that label shows as itself, never what a
// model, a tool or an extension wrote. The browser is asked for the permission to notify on a
// click of the user's alone, never as the page opens.
import { $, icon, make, set } from "/dom.js";
import { showsAsItself } from "/text.js";
import { stateOf, wordsOf } from "/triage.js";

/** The class and the sign of each state of a live thread: a static shape beside its words, never colour alone. */
const MARKS = Object.freeze({
	stopped: Object.freeze({ kind: "exited", sign: "stopped" }),
	question: Object.freeze({ kind: "input", sign: "question" }),
	running: Object.freeze({ kind: "working", sign: "half" }),
	done: Object.freeze({ kind: "done", sign: "dot" }),
	open: Object.freeze({ kind: "open", sign: "ring" }),
});
/** The longest folder label a notification names. */
export const NOTIFIED_LABEL = 80;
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

/** The mark of a live thread: the class of its state, its sign and its words, with how its process ended (triage.js). */
export function markOf(entry) {
	const { kind, sign } = MARKS[stateOf(entry)];
	return { kind, sign, text: wordsOf(entry) };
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

/** A folder's label as a notification says it: as it is where it shows as itself and is short, « un dossier » otherwise. */
export function labelNotified(label) {
	return typeof label === "string" && label !== "" && label.length <= NOTIFIED_LABEL && showsAsItself(label) ? label : "un dossier";
}

/** A notification of the browser, once the user let the page notify: the thread's name, its folder's label and a fixed text. */
export function notify(entry, notice, label) {
	if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
	const name = SERVER_NAME.test(String(entry.name)) ? entry.name : "un fil";
	// The tag puts it in the place of the thread's notification before, whichever page made it.
	new Notification(`sepia · ${name} · ${labelNotified(label)}`, { body: NOTICES[notice], tag: `sepia-${entry.id}` });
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
