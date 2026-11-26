// The keys of the panel and of a new session, heard by the window before any element (the capture
// phase), each one stopped once it is taken so that no other handler of the page acts on it too:
// Alt+N a new session (a browser keeps Ctrl+N for its own window); Ctrl+K the search across every
// folder, which is also the quick switcher; Échap closes the folder's popover, a menu of the panel
// or the search, and then interrupts nothing; Alt+Maj+↓ and Alt+Maj+↑ open the next and the
// previous session of « À traiter »; F2 renames, and Maj+F10 or the menu key opens the « … » of the
// item of the panel's tree that has the focus, and only then; Ctrl+O (Alt+O, which no browser
// keeps) opens the folder's popover of a new session. In the desktop application's window, which
// no browser shares, Ctrl+N is a new session too and Ctrl+Q quits the application (desktop.js). A
// key that is not one of these goes on to the page as it came.
import { action } from "/controls.js";
import { DESKTOP, quit } from "/desktop.js";
import { $ } from "/dom.js";
import { closePopover, draftChoice, popoverOpen, togglePopover } from "/folders.js";
import { clearSearch, closeOpen, focusSearch, itemOf, menuOfItem, newSession, renameItem, triageRows } from "/panel.js";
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

/** What a key does, or nothing when it is no key of the panel's. */
function actionOf(event) {
	const key = keyOf(event);
	const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
	if (DESKTOP && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
		if (key === "n" || event.code === "KeyN") return () => newSession();
		if (key === "q" || event.code === "KeyQ") return quit;
	}
	if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && altLetter(event, key, "n", "KeyN")) return () => newSession();
	if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (key === "k" || event.code === "KeyK")) return focusSearch;
	if (key === "Escape" && !event.ctrlKey && !event.metaKey && !event.altKey) {
		if (popoverOpen()) return closePopover;
		if (event.target === $("search")) return () => (clearSearch() ? undefined : $("message").focus());
		if (event.target !== $("message") && closeOpen()) return () => undefined;
		return undefined;
	}
	if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && (key === "ArrowDown" || key === "ArrowUp")) {
		return () => {
			const rows = triageRows();
			const id = nextOf(rows, selectedThread(), key === "ArrowDown" ? 1 : -1);
			const row = rows.find((each) => each.id === id);
			return row === undefined ? undefined : select(row.id, row.name);
		};
	}
	const item = itemOf(event.target);
	if (item !== undefined && plain && key === "F2") return () => renameItem(item);
	if (item !== undefined && ((event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && key === "F10") || (plain && key === "ContextMenu"))) return () => menuOfItem(item);
	const command = (event.ctrlKey || event.metaKey) && !event.altKey;
	const alt = event.altKey && !event.ctrlKey && !event.metaKey;
	if (draftChoice() !== null && !event.shiftKey && ((command && (key === "o" || event.code === "KeyO")) || (alt && altLetter(event, key, "o", "KeyO")))) return togglePopover;
	return undefined;
}

/** A key heard by the window before any element: taken, stopped and run, or left to the page. */
export function onWindowKey(event) {
	if (event.isComposing || event.keyCode === 229) return;
	const run = actionOf(event);
	if (run === undefined) return;
	event.preventDefault();
	event.stopPropagation();
	action(run)();
}

/** The window hears the keys of the panel first. */
export function listenKeys() { addEventListener("keydown", onWindowKey, true); }
