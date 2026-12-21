// The page's desktop mode: the page drawn in the main frame of sepia's desktop application
// (`wails://wails/`), which hands it what a browser would — its key, a dialog to choose a folder,
// notifications, links opened apart from it, a theme kept for the next start — through its
// bindings, functions of the application the page calls on `window.go.main.Desktop`, and quits
// through Wails' runtime (`window.runtime`). This module alone reaches `window.go`,
// `window.runtime` and `window.webkit`: every other module asks it. Each value is checked here
// before a binding is handed it, and each value a binding gives back before the page uses it; the
// application checks every argument again. A page served over http is never in desktop mode,
// whatever `window.go` holds; a page of the window without its bindings says so and stays inert.
import { newSessionTitle, onLanguage, onLanguageChange, t } from "/i18n.js";
import { error } from "/controls.js";
import { $, LANGUAGE_CHOICES, onScreen as tabOnScreen, set, THEMES, windowFocused } from "/dom.js";
import { putText, showsAsItself } from "/text.js";

/** The bindings the application gives the page: all of them, or the page is not in desktop mode. */
export const BINDINGS = Object.freeze(["Code", "PickFolder", "Notify", "OpenExternal", "SetTheme", "OpenInBrowser", "Brought", "SetLanguage"]);
/** The functions of Wails' runtime the page uses: the event of a notification clicked, and the quit. */
const RUNTIME = Object.freeze(["EventsOn", "Quit"]);
/** The longest text of each kind a binding is handed or gives back, in characters. */
export const BOUNDS = Object.freeze({ tag: 80, title: 120, body: 300, url: 2048, path: 4096, code: 512 });
/** What a page of the window without its bindings says, in place of the connection's line. */
export let UNBOUND;
onLanguage(() => { UNBOUND = t("desktop.unbound"); });
/** What a page of a browser is told when it asks for what the window alone gives. */
let NOT_IN_THE_WINDOW;
onLanguage(() => { NOT_IN_THE_WINDOW = t("desktop.notInTheWindow"); });
/** The event the application emits when a notification is clicked, with the id of its thread. */
export const FIL_EVENT = "sepia:fil";
/** A code the window gives for the key: the characters of base64url alone. */
const CODE = /^[A-Za-z0-9_-]+$/;

/** Whether the page is drawn by the application's window: its scheme, which no page of a browser has. */
export const IN_THE_WINDOW = location.protocol === "wails:";

/** The application's bindings and Wails' runtime, each function of them there; none outside the window. */
function given() {
	if (!IN_THE_WINDOW) return undefined;
	const bindings = window.go?.main?.Desktop;
	const runtime = window.runtime;
	if (bindings === null || typeof bindings !== "object" || runtime === null || typeof runtime !== "object") return undefined;
	if (!BINDINGS.every((name) => typeof bindings[name] === "function") || !RUNTIME.every((name) => typeof runtime[name] === "function")) return undefined;
	return { bindings, runtime };
}
const BOUND = given();

/** Whether the page is in desktop mode: drawn by the window, with every binding it calls. */
export const DESKTOP = BOUND !== undefined;

/** Whether a value is a text a binding may be given or give back: a string within its bound, every character showing as itself. */
const fits = (text, bound) => typeof text === "string" && text.length <= bound && showsAsItself(text);

/** A binding by its name, or throws: outside the window there is none, and a window without them says so. */
function binding(name) {
	if (!DESKTOP) throw new Error(IN_THE_WINDOW ? UNBOUND : NOT_IN_THE_WINDOW);
	return (...args) => BOUND.bindings[name](...args);
}

/** A one-time code for the key, from the window: "" while its interface is not ready. */
export async function code() {
	const answer = await binding("Code")();
	if (answer === "") return "";
	if (!fits(answer, BOUNDS.code) || !CODE.test(answer)) throw new Error(t("desktop.badCode"));
	return answer;
}

/** A folder chosen in the system's dialog: its absolute path, or "" when the dialog was cancelled. */
export async function pickFolder() {
	const answer = await binding("PickFolder")();
	if (answer === "") return "";
	if (!fits(answer, BOUNDS.path) || !(answer.startsWith("/") || /^[A-Za-z]:\\/.test(answer))) throw new Error(t("desktop.badPath"));
	return answer;
}

/** A notification of the application: a tag, a title and a body, each a text within its bound. */
export async function notifyApp(tag, title, body) {
	if (!fits(tag, BOUNDS.tag) || !fits(title, BOUNDS.title) || !fits(body, BOUNDS.body)) throw new Error(t("desktop.badNotification"));
	await binding("Notify")(tag, title, body);
}

/**
 * Whether an address is one the application is asked to open: within its bound, written as the
 * parser writes it back (as link() of dom.js writes every href), http or https, no user nor
 * password.
 */
function external(url) {
	if (!fits(url, BOUNDS.url)) return false;
	const parsed = URL.parse(url);
	return parsed !== null && parsed.href === url && (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.username === "" && parsed.password === "";
}

/** The application opens an address apart from the page, with the system's opener. */
export async function openExternal(url) {
	if (!external(url)) throw new Error(t("desktop.badAddress"));
	await binding("OpenExternal")(url);
}

/** The types of the images the window gives back of a gesture, as their first bytes say them (internal/brought). */
const BROUGHT_TYPES = Object.freeze(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"]);
/** The images a gesture gives back at most: MAX_IMAGES of bounds.js, MostImages of internal/brought. */
const MOST_BROUGHT = 4;

/** The bytes of a base64 text. */
function bytesOf(text) {
	const binary = atob(text);
	const bytes = new Uint8Array(binary.length);
	for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
	return bytes;
}

/**
 * What a drop or a paste of the user brought to the window that WebKitGTK does not hand the page
 * (a file of the file manager, an image of the clipboard), which the window's own handlers saw:
 * its images as files, each of a type the window read in its bytes, and how many of the things it
 * brought are none. The window gives a gesture once.
 */
export async function brought(kind) {
	if (kind !== "drop" && kind !== "paste") throw new Error(t("desktop.badGesture"));
	const answer = await binding("Brought")(kind);
	const images = answer?.images;
	if (answer === null || typeof answer !== "object" || !Array.isArray(images) || images.length > MOST_BROUGHT || !Number.isSafeInteger(answer.ignored) || answer.ignored < 0) throw new Error(t("desktop.badBrought"));
	const files = images.map((image, at) => {
		if (image === null || typeof image !== "object" || !BROUGHT_TYPES.includes(image.mimeType) || typeof image.data !== "string") throw new Error(t("desktop.badImage"));
		return new File([bytesOf(image.data)], `image-${at + 1}`, { type: image.mimeType });
	});
	return { files, ignored: answer.ignored };
}

/** The application keeps a theme for the next start of the window. */
export async function setTheme(theme) {
	if (!THEMES.includes(theme)) throw new Error(t("desktop.badTheme"));
	await inTurn("SetTheme", theme);
}

/** The application keeps a language choice for the next load of the page, which it writes on the page's root. */
export async function setLanguage(choice) {
	if (!LANGUAGE_CHOICES.includes(choice)) throw new Error(t("desktop.badLanguage"));
	await inTurn("SetLanguage", choice);
}

/** The last call of each binding that keeps a choice: the next waits for it to end, failed or not. */
const handing = new Map();

/**
 * A choice handed to the application by `name`, once the one chosen before has been: the
 * application may run two calls in either order, and the last chosen is then the one kept.
 */
function inTurn(name, value) {
	const kept = (handing.get(name) ?? Promise.resolve()).then(() => binding(name)(value));
	handing.set(name, kept.catch(() => {}));
	return kept;
}

/** Quits the application: Ctrl+Q, which asks first when a session works or waits for an answer. */
export function quit() {
	if (!DESKTOP) throw new Error(IN_THE_WINDOW ? UNBOUND : NOT_IN_THE_WINDOW);
	BOUND.runtime.Quit();
}

/** Brings the page's window forward, as a click on a browser's notification of a thread asks: this module alone names the window. */
export function bringForward() { window.focus?.(); }

/** Hands `opened` what the application gives with each notification the user clicked: the id of its thread, which `opened` looks for among the threads the server listed. */
export function onNotificationClicked(opened) {
	if (!DESKTOP) return;
	BOUND.runtime.EventsOn(FIL_EVENT, (id) => opened(id));
}

/**
 * Whether the page is seen: its tab is on screen and, in the window, the window has the focus,
 * since a window behind others still counts as visible.
 */
export function onScreen() { return tabOnScreen() && (!DESKTOP || windowFocused()); }

/**
 * A click on a link, or a click of another button, anywhere in it: in the window, the page goes
 * nowhere (the main frame holds the page alone) and the middle button and the main one ask the
 * application to open the address apart from it.
 */
function clicked(event) {
	const anchor = typeof event.target?.closest === "function" ? event.target.closest("a[href]") : null;
	if (anchor === null) return;
	event.preventDefault();
	if (event.type === "auxclick" && event.button !== 1) return;
	openExternal(anchor.getAttribute("href")).catch(error);
}

/** What the page says of its keys in the window, where Ctrl+N is a new session too. */
export const NEW_KEY = DESKTOP ? "Ctrl+N" : "Alt+N";

if (DESKTOP) {
	addEventListener("click", clicked, true);
	addEventListener("auxclick", clicked, true);
	putText($("new-key"), NEW_KEY);
	set($("rail-new"), "title", newSessionTitle(NEW_KEY));
	onLanguageChange(() => set($("rail-new"), "title", newSessionTitle(NEW_KEY)));
}
