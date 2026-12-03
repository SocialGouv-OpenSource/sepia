// What each thread asks of the user, as the server's attention stream says it: the mark a live
// session carries in the panel, and a notification of the browser when a thread the page does
// not show asks a question or ends a run. The state of a thread is said once, in triage.js; a mark
// is that state's sign and words. A notification says a fixed text, the thread's name as the
// server makes it (`Fil N`) and its folder's label where that label shows as itself, never what a
// model, a tool or an extension wrote. The browser is asked for the permission to notify on a
// click of the user's alone, never as the page opens. In the desktop application's window
// (desktop.js) the browser's notifications are not touched: the application is handed each one,
// and notifies.
import { onLanguage, onLanguageChange, said, t } from "/i18n.js";
import { error } from "/controls.js";
import { bringForward, DESKTOP, notifyApp } from "/desktop.js";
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
let NOTICES;
onLanguage(() => { NOTICES = Object.freeze({
	input: t("attention.input"),
	done: t("attention.done"),
	exited: t("attention.exited"),
}); });
/** A thread's name as the server makes it: a notification names a thread by it, and by no other text. */
/** Whether a thread's name is the server's own, by its number: a notification names no other. */
const serversName = (name) => name?.code === "thread.name" && Number.isSafeInteger(name.params?.number) && name.params.number >= 1 && name.params.number <= 999_999;
/** What the button says of the browser's permission to notify, by the state the browser gives. */
let PERMISSION;
onLanguage(() => { PERMISSION = Object.freeze({
	default: t("attention.permissionDefault"),
	granted: t("attention.permissionGranted"),
	denied: t("attention.permissionDenied"),
}); });
let UNAVAILABLE;
onLanguage(() => { UNAVAILABLE = t("attention.unavailable"); });
/** What the button says in the desktop application's window, which notifies in the page's place. */
export let BY_THE_APPLICATION;
onLanguage(() => { BY_THE_APPLICATION = t("attention.byTheApplication"); });
/** A thread's id as the server makes it, which a notification's tag carries: the tag of any other is the page's alone. */
const SERVER_ID = /^[0-9A-Za-z-]{1,64}$/;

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

/** A folder's label as a notification says it: as it is where it shows as itself and is short, « a folder » in the page's words otherwise. */
export function labelNotified(label) {
	return typeof label === "string" && label !== "" && label.length <= NOTIFIED_LABEL && showsAsItself(label) ? label : t("attention.aFolder");
}

/**
 * A notification of the browser, once the user let the page notify, or of the desktop
 * application: the thread's name, its folder's label and a fixed text. A click on the browser's
 * brings the page's window forward and hands `opened` its thread's id, as the application hands
 * the window's (desktop.js).
 */
export function notify(entry, notice, label, opened) {
	const name = serversName(entry.name) ? said({ code: "thread.name", params: { number: entry.name.params.number } }) : t("attention.aThread");
	const title = `sepia · ${name} · ${labelNotified(label)}`;
	// The tag puts it in the place of the thread's notification before, whichever page made it.
	if (DESKTOP) { notifyApp(SERVER_ID.test(String(entry.id)) ? `sepia-${entry.id}` : "sepia", title, NOTICES[notice]).catch(error); return; }
	if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
	const notification = new Notification(title, { body: NOTICES[notice], tag: `sepia-${entry.id}` });
	notification.onclick = () => { bringForward(); opened?.(entry.id); };
}

/** Says on its button whether the page may notify; the button asks the browser while it has not answered. */
export function showPermission() {
	const control = $("notify");
	if (DESKTOP) {
		control.replaceChildren(icon("bell"), make("span", {}, BY_THE_APPLICATION));
		set(control, "disabled", true);
		return;
	}
	const state = typeof Notification === "undefined" ? undefined : Notification.permission;
	control.replaceChildren(icon("bell"), make("span", {}, typeof state === "string" && Object.hasOwn(PERMISSION, state) ? PERMISSION[state] : UNAVAILABLE));
	set(control, "disabled", state !== "default");
}

/** Asks the browser for the permission to notify: what a click of the user's runs, and nothing else. */
export async function askPermission() {
	if (DESKTOP) return;
	if (typeof Notification === "undefined" || Notification.permission !== "default") return;
	await Notification.requestPermission();
	showPermission();
}

// A change of language: the button says the permission to notify in the new words.
onLanguageChange(showPermission);
