// The keys the page answers, in one table (SHORTCUTS): the window hears the panel's and the
// page's before any element (the capture phase), each one stopped once it is taken so that no
// other handler of the page acts on it too; the composer hears its own on its field (composer.js),
// by the same table; the settings' tab « Raccourcis clavier » says each of them from it
// (settings-modal.js). Ctrl+, opens the settings from anywhere on the page; Alt+N a new session (a
// browser keeps Ctrl+N for its own window); Ctrl+K the search across every folder, which is also
// the quick switcher; Échap closes the folder's popover, a menu of the panel or the search, and
// then interrupts nothing; Alt+Maj+↓ and Alt+Maj+↑ open the next and the previous session of « À
// traiter »; F2 renames, and Maj+F10 or the menu key opens the « … » of the item of the panel's
// tree that has the focus, and only then; Ctrl+O (Alt+O, which no browser keeps) opens the
// folder's popover of a new session. In the desktop application's window, which no browser
// shares, Ctrl+N is a new session too and Ctrl+Q quits the application (desktop.js). While the
// settings are open, no key of the page acts behind them: Échap closes them and does nothing
// else, Tab goes round their controls, the arrows move between their tabs, and Ctrl+Q alone still
// quits the window; a key held as they close does nothing once they are closed, nor once they are open again, until it is released.
// The letter of a shortcut is the character its key gives; the place of the key
// counts only where the key gives no character of ASCII (with Alt, only where it names none). A
// key that is not one of these goes on to the page as it came.
import { action } from "/controls.js";
import { DESKTOP, quit } from "/desktop.js";
import { $ } from "/dom.js";
import { closePopover, draftChoice, popoverOpen, togglePopover } from "/folders.js";
import { clearSearch, closeOpen, focusSearch, itemOf, menuOfItem, newSession, renameItem, triageRows } from "/panel.js";
import { closeSettings, inTheSettings, keyOfTheSettings, openSettings, settingsOpen, settingsOpening } from "/settings-modal.js";
import { closeSessionMenu } from "/settings.js";
import { nextOf } from "/triage.js";
import { select, selectedThread } from "/threads.js";

/** The key a window event says, the letters in lower case whatever Maj or Verr. Maj make of them. */
const keyOf = (event) => (typeof event.key === "string" && event.key.length === 1 ? event.key.toLowerCase() : event.key);

/**
 * Whether Alt with the key at `code` is the letter `letter`: the key says it, or the key says no
 * character at all. A character the key makes with Alt (Option on a Mac: « ~ » with N, « œ » with
 * O, a dead key that composes the next one) is the user's text, and goes on to the page.
 */
const altLetter = (event, key, letter, code) => key === letter || (event.code === code && namesNoCharacter(event.key));
/** Whether a key's value is the name of a key that makes no character (« Unidentified »), not a character, nor « Dead ». */
const namesNoCharacter = (value) => typeof value === "string" && /^[A-Z][A-Za-z0-9]+$/.test(value) && value !== "Dead";
/** Whether a key's value is a character beyond ASCII, which a key of a Cyrillic or a Greek layout gives (every name of a key is ASCII). */
const beyondAscii = (value) => typeof value === "string" && value.codePointAt(0) > 0x7f;
/**
 * Whether Ctrl or ⌘ with the key at `code` is the letter `letter`: the key says it, or the key gives
 * no character of ASCII — it names none, or gives one beyond ASCII — and stands at the letter's
 * place. A key that gives another character of ASCII is that character wherever it stands: Ctrl
 * with the « a » a French keyboard puts at the place of Q selects, and quits nothing.
 */
const commandLetter = (event, key, letter, code) => key === letter || (event.code === code && (namesNoCharacter(event.key) || beyondAscii(event.key)));

/** Ctrl alone, in the desktop application's window: what its own shortcuts are pressed with. */
const ctrlInTheWindow = (event) => DESKTOP && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
/** Ctrl or ⌘, without Alt nor Maj. */
const command = (event) => (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
/** Alt alone. */
const altAlone = (event) => event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
/** No key held with it. */
const plain = (event) => !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
/** Alt+Maj and an arrow, up or down. */
const altShiftArrow = (event, key, arrow) => event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && key === arrow;

/** Opens the next (1) or the previous (-1) session of « À traiter ». */
function toTheNextToHandle(step) {
	const rows = triageRows();
	const id = nextOf(rows, selectedThread(), step);
	const row = rows.find((each) => each.id === id);
	return row === undefined ? undefined : select(row.id, row.name);
}

/** What Échap does where the page hears it first: the popover, the search, a menu of the panel; nothing taken otherwise. */
function escaped(event) {
	if ($("session-menu").hasAttribute("open")) return () => { closeSessionMenu(); $("session-menu-label").focus(); };
	if (popoverOpen()) return closePopover;
	if (event.target === $("search")) return () => (clearSearch() ? undefined : $("message").focus());
	if (event.target !== $("message") && closeOpen()) return () => undefined;
	return undefined;
}

/**
 * The shortcuts of the page, in the order they are tried and said, each with the keys it says
 * (`keys`) and what it does (`does`), two keys of the catalogs. `matches` tells the key of a window
 * event, given the item of the panel's tree it was pressed on, if any; `run` gives what it does, or
 * nothing when it takes the key nowhere (Échap with nothing to close). `heard` says where the key
 * is heard: by the window first (the default), or by the composer's field
 * (`composer`, composer.js). `where`: `desktop` for a shortcut of the desktop application's window
 * alone. `settings` is true of the one key that still acts while the settings are open.
 */
export const SHORTCUTS = Object.freeze([
	Object.freeze({ id: "settings", keys: "keys.ctrlComma", does: "keys.settings", matches: (event, key) => command(event) && commandLetter(event, key, ",", "Comma"), run: () => openSettings }),
	Object.freeze({ id: "newInTheWindow", where: "desktop", keys: "keys.ctrlN", does: "keys.newSession", matches: (event, key) => ctrlInTheWindow(event) && commandLetter(event, key, "n", "KeyN"), run: () => () => newSession() }),
	Object.freeze({ id: "quit", where: "desktop", settings: true, keys: "keys.ctrlQ", does: "keys.quit", matches: (event, key) => ctrlInTheWindow(event) && commandLetter(event, key, "q", "KeyQ"), run: () => quit }),
	Object.freeze({ id: "newSession", keys: "keys.altN", does: "keys.newSession", matches: (event, key) => altAlone(event) && altLetter(event, key, "n", "KeyN"), run: () => () => newSession() }),
	Object.freeze({ id: "search", keys: "keys.ctrlK", does: "keys.search", matches: (event, key) => command(event) && commandLetter(event, key, "k", "KeyK"), run: () => focusSearch }),
	Object.freeze({ id: "folder", keys: "keys.ctrlO", does: "keys.folder", matches: (event, key) => draftChoice() !== null && !event.shiftKey && ((command(event) && commandLetter(event, key, "o", "KeyO")) || (altAlone(event) && altLetter(event, key, "o", "KeyO"))), run: () => togglePopover }),
	Object.freeze({ id: "nextToHandle", keys: "keys.altShiftDown", does: "keys.nextToHandle", matches: (event, key) => altShiftArrow(event, key, "ArrowDown"), run: () => () => toTheNextToHandle(1) }),
	Object.freeze({ id: "previousToHandle", keys: "keys.altShiftUp", does: "keys.previousToHandle", matches: (event, key) => altShiftArrow(event, key, "ArrowUp"), run: () => () => toTheNextToHandle(-1) }),
	Object.freeze({ id: "rename", keys: "keys.f2", does: "keys.rename", matches: (event, key, item) => item !== undefined && plain(event) && key === "F2", run: (event, item) => () => renameItem(item) }),
	Object.freeze({ id: "menu", keys: "keys.shiftF10", does: "keys.menu", matches: (event, key, item) => item !== undefined && ((event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && key === "F10") || (plain(event) && key === "ContextMenu")), run: (event, item) => () => menuOfItem(item) }),
	Object.freeze({ id: "close", keys: "keys.escape", does: "keys.close", matches: (event, key) => key === "Escape" && !event.ctrlKey && !event.metaKey && !event.altKey, run: escaped }),
	// The composer's own, heard on its field once the mentions' list has taken what is its (composer.js).
	Object.freeze({ id: "send", heard: "composer", keys: "keys.enter", does: "keys.send", matches: (event, key) => key === "Enter" && !event.altKey }),
	Object.freeze({ id: "queue", heard: "composer", keys: "keys.altEnter", does: "keys.queue", matches: (event, key) => key === "Enter" && event.altKey }),
	Object.freeze({ id: "interrupt", heard: "composer", keys: "keys.escape", does: "keys.interrupt", matches: (event, key) => key === "Escape" && !event.altKey }),
	Object.freeze({ id: "recall", heard: "composer", keys: "keys.up", does: "keys.recall", matches: (event, key) => key === "ArrowUp" && !event.altKey }),
]);

/** The shortcut of the table by its id. */
const byId = new Map(SHORTCUTS.map((shortcut) => [shortcut.id, shortcut]));

/** Whether a key event is the shortcut `id` of the table: what the composer asks of its own keys. */
export function isShortcut(id, event) { return byId.get(id).matches(event, keyOf(event), undefined); }

/** The shortcuts the page answers where it is drawn: the window's own only in the desktop application's window. */
export let newline = false;
export function setNewline(value) { newline = value; }
export let queueOnEnter = false;
export function setQueueOnEnter(value) { queueOnEnter = value; }
export function shortcutsHere() {
	return SHORTCUTS.filter(shortcut => shortcut.where !== "desktop" || DESKTOP).map(shortcut => {
		if (newline && shortcut.id === "send") return { ...shortcut, does: "keys.newline" };
		if (!queueOnEnter) return shortcut;
		if (shortcut.id === "send") return { ...shortcut, does: "keys.sendQueued" };
		if (shortcut.id === "queue") return { ...shortcut, does: "keys.steerInstead" };
		return shortcut;
	});
}

/** What a key heard by the window does, or nothing when it is no key of the page's. */
function actionOf(event) {
	const key = keyOf(event);
	const item = itemOf(event.target);
	const shortcut = SHORTCUTS.find((each) => each.heard !== "composer" && each.matches(event, key, item));
	return shortcut?.run(event, item);
}

/**
 * What a key does while the settings are open: Ctrl+Q of the window still quits, Échap closes
 * them, Tab and the arrows move in them (settings-modal.js); any other shortcut of the page is
 * taken and does nothing, behind them as in them, and so is any key pressed on an element behind
 * them. `keep` is a key of theirs that goes on to their control as it came.
 */
function whileTheSettings(event) {
	const key = keyOf(event);
	const item = itemOf(event.target);
	const shortcut = SHORTCUTS.find((each) => each.heard !== "composer" && each.matches(event, key, item));
	if (shortcut?.settings === true) return { run: shortcut.run(event, item) };
	if (shortcut?.id === "close") return { run: closeSettings };
	const theirs = keyOfTheSettings(event);
	if (theirs !== undefined) return { run: theirs };
	// A shortcut acts on nothing, and no key reaches an element behind them.
	if (shortcut !== undefined || !inTheSettings(event.target)) return { run: () => undefined };
	return { keep: true };
}

/**
 * The keys pressed while the settings were open, each by its place (by its value where the
 * browser gives no place), with the opening they were pressed in, until it is released: a key held
 * while they close — Échap, Entrée on their close button, whatever closes them meanwhile (a click on
 * their backdrop, Ctrl+Q's question) — repeats its press, and those repeated presses reach nothing,
 * neither the page behind them nor the settings opened again before the key is released.
 */
const heldFromTheSettings = new Map();
/** A key's place, or its value where the browser gives no place. */
const heldKeyOf = (event) => (typeof event.code === "string" && event.code !== "" ? event.code : String(event.key));

/**
 * Whether a key heard by the window is the repeated press of a key held since an opening of the
 * settings that is over — they are closed, or open again since: taken and stopped, it does nothing.
 * A press anew of such a key is the user's, and goes on.
 */
function repeatedFromTheSettings(event) {
	const held = heldKeyOf(event);
	const opening = settingsOpening();
	if (heldFromTheSettings.has(held) && heldFromTheSettings.get(held) !== opening) {
		if (event.repeat === true) {
			event.preventDefault();
			event.stopPropagation();
			return true;
		}
		heldFromTheSettings.delete(held);
	}
	if (opening !== undefined) heldFromTheSettings.set(held, opening);
	return false;
}

/** A key released: its release does nothing either when it was pressed in an opening of the settings that is over; in the one open, it goes on to their control. */
export function onWindowKeyUp(event) {
	const held = heldKeyOf(event);
	if (!heldFromTheSettings.has(held)) return;
	const pressedIn = heldFromTheSettings.get(held);
	heldFromTheSettings.delete(held);
	if (pressedIn === settingsOpening()) return;
	event.preventDefault();
	event.stopPropagation();
}

/** A key heard by the window before any element: taken, stopped and run, or left to the page. */
export function onWindowKey(event) {
	if (repeatedFromTheSettings(event)) return;
	if (event.isComposing || event.keyCode === 229) return;
	let run;
	if (settingsOpen()) {
		const taken = whileTheSettings(event);
		if (taken.keep === true) return;
		run = taken.run;
	} else run = actionOf(event);
	if (run === undefined) return;
	event.preventDefault();
	event.stopPropagation();
	action(run)();
}

/** The window hears the keys of the panel first, and their releases; a window that loses the focus forgets which keys are held. */
export function listenKeys() {
	addEventListener("keydown", onWindowKey, true);
	addEventListener("keyup", onWindowKeyUp, true);
	addEventListener("blur", () => heldFromTheSettings.clear());
}
