// The folder of a new session, chosen beside the composer before its first send: « Dossier :
// sepia ▾ » at the head of the composer's row, and its popover — a field that filters the folders
// known or takes a typed path, the folders used last, « Choisir un dossier… » (in a browser it
// gives the field the focus: no dialog of the system reaches a page; in the desktop application's
// window it opens the system's dialog, and the folder chosen is checked as a typed path), « Sans
// dossier », and the rule that a session stays in the folder it starts in. A typed path is sent to
// the server on Entrée (`/api/folders/check`), which answers its real path and label, or why it is
// refused; the home folder is used only once the user confirmed it. Nothing is made on the server before the
// first send (threads.js `startThread`); once the thread exists, the control is gone.
import { onLanguage, onLanguageChange, said as drawn, t } from "/i18n.js";
import { api } from "/api.js";
import { action, button } from "/controls.js";
import { DESKTOP, pickFolder } from "/desktop.js";
import { $, icon, make, set } from "/dom.js";
import { draftOf, whereOf } from "/listing.js";
import { draw, foldersNow } from "/panel.js";
import { putText } from "/text.js";
import { draftShown } from "/threads.js";
import { compareGroups, groupsOf } from "/triage.js";

/** What the popover says once: where a session works. */
export let RULE;
onLanguage(() => { RULE = t("folders.rule"); });
/** The choice of « Sans dossier » in the popover. */
export let PRIVATE_CHOICE;
onLanguage(() => { PRIVATE_CHOICE = t("folders.privateChoice"); });
/** What the field says before anything is typed. */
export let FIELD;
onLanguage(() => { FIELD = t("folders.field"); });
/** The longest path the field takes, in characters (the server bounds it in bytes). */
export const MAX_TYPED = 4096;

/** The draft's folder: the choice `/api/new` takes, its label, where it is, and what the bar says of it. */
let draft = null;
let open = false;
/** The text of the field, what the server answered of a typed path, why it refused one, and the confirmation it asks. */
let typed = "";
let said = "";
let confirming = null;
/** The check asked last: an answer to one asked before it is not taken. */
let asking = 0;
let list = null;
let field = null;
/** The first folder the filter keeps, which Entrée chooses. */
let firstKept = null;
let first = false;

/** The draft's folder, or nothing while no draft is open. */
export function draftChoice() { return draft; }
/** Whether the popover is open. */
export function popoverOpen() { return open; }

/** Whether a text is a path the user types, not a filter of the folders known. */
const isPath = (text) => text.startsWith("/") || text.startsWith("~") || /^[A-Za-z]:[\\/]/.test(text);

/** The draft's folder is now `next` (nothing: no draft); the first run marks the control, so that it is seen before the first send. */
export function draftIs(next, firstRun = false) {
	draft = next ?? null;
	first = firstRun;
	open = false; typed = ""; said = ""; confirming = null; asking++;
	drawControl();
}

/** The control and, open, its popover. */
function drawControl() {
	const control = $("folder-control");
	set(control, "hidden", draft === null);
	set(control, "aria-expanded", String(open));
	set(control, "class", `fbtn${first ? " first" : ""}`);
	putText($("folder-chosen"), draft?.label ?? "");
	const popover = $("folder-popover");
	set(popover, "hidden", !open);
	if (!open) { popover.replaceChildren(); list = null; field = null; return; }
	field = make("input", { "aria-label": t("folders.fieldLabel"), placeholder: FIELD, class: "fpfield", maxlength: String(MAX_TYPED) });
	field.value = typed;
	field.oninput = () => { typed = field.value; said = ""; confirming = null; asking++; drawList(); };
	field.onkeydown = (event) => {
		if (event.key !== "Enter" || event.isComposing) return;
		event.preventDefault();
		action(enter)();
	};
	list = make("div", { class: "fp-body" });
	popover.replaceChildren(make("p", { class: "fp-head" }, t("folders.head")), field, list);
	drawList();
}

/** The part of the popover that follows the field: a typed path, the folders known filtered, the other choices, the rule. */
function drawList() {
	if (list === null) return;
	const parts = [];
	const text = typed.trim();
	if (isPath(text)) parts.push(make("p", { class: "fp-typed" }, t("folders.typed")));
	if (said !== "") parts.push(make("p", { class: "fp-error" }, drawn(said)));
	if (confirming !== null) {
		const box = make("div", { class: "fp-confirm" });
		box.append(make("p", {}, confirming.confirm()));
		const yes = button(t("folders.yes"), () => choose(typedDraft(confirming, true)));
		set(yes, "class", "primary");
		box.append(yes, button(t("folders.no"), () => { confirming = null; drawList(); }));
		parts.push(box);
	}
	const folders = foldersNow();
	const home = folders?.home;
	const known = groupsOf(folders).filter((group) => group.private !== true);
	const wanted = isPath(text) ? "" : text.toLowerCase();
	const recent = known
		.filter((group) => wanted === "" || String(group.label).toLowerCase().includes(wanted) || String(whereOf(group.path, home) ?? "").toLowerCase().includes(wanted))
		.sort((a, b) => (b.lastUsed ?? -Infinity) - (a.lastUsed ?? -Infinity) || compareGroups(a, b));
	firstKept = recent[0] ?? null;
	parts.push(make("p", { class: "fp-sect" }, t("folders.recent")));
	const rows = make("ul", { class: "fp-list" });
	for (const group of recent) {
		const chosen = draft?.choice?.folder === group.id;
		const node = make("button", { type: "button", class: "fp-row", title: whereOf(group.path, home) ?? group.label });
		if (chosen) set(node, "aria-current", "true");
		node.append(chosen ? icon("tick") : make("span", {}), icon("folder"), make("span", { class: "fp-name" }, group.label), make("span", { class: "fp-path path literal" }, whereOf(group.path, home) ?? ""));
		node.onclick = action(() => choose(draftOf(folders, group.id)));
		const item = make("li", {});
		item.append(node);
		rows.append(item);
	}
	if (recent.length === 0) parts.push(make("p", { class: "fp-note" }, t(wanted === "" ? "folders.noneYet" : "folders.noneNamed")));
	else parts.push(rows);
	const pick = make("button", { type: "button", class: "fp-row fp-act" });
	pick.append(make("span", {}), icon("folder"), make("span", { class: "fp-name" }, t("folders.choose")), make("span", { class: "fp-note" }, t(DESKTOP ? "folders.chooseDialog" : "folders.chooseTyped")));
	pick.onclick = action(DESKTOP ? picked : () => field?.focus());
	const own = draft?.choice?.private === true;
	const alone = make("button", { type: "button", class: "fp-row" });
	if (own) set(alone, "aria-current", "true");
	alone.append(own ? icon("tick") : make("span", {}), icon("lock"), make("span", { class: "fp-name" }, PRIVATE_CHOICE));
	alone.onclick = action(() => choose(draftOf(folders, folders?.private?.id ?? "private")));
	parts.push(make("p", { class: "fp-sep" }), pick, alone, make("p", { class: "fp-foot" }, RULE));
	list.replaceChildren(...parts);
}

/**
 * A draft for a path the server checked, made from its answer alone: the folder it already knows by
 * its id — which the page may not know yet, its record still to come — or the path itself,
 * confirmed when it asked.
 */
function typedDraft(checked, confirmed) {
	const where = whereOf(checked.path, foldersNow()?.home);
	const choice = typeof checked.known === "string" ? { folder: checked.known } : confirmed ? { path: checked.path, confirmed: true } : { path: checked.path };
	return { choice, label: checked.label, where, get works() { return t("folders.worksIn", { where }); } };
}

/**
 * A draft's first send the server asked about (the home folder, as the starting folder): the
 * popover opens on its question, and « Oui, commencer ici » makes the draft's folder the confirmed
 * one; the message is then sent again.
 */
export function askConfirmation(chosen, question) {
	if (draft === null || draft.choice.path !== chosen.choice.path) return;
	open = true; typed = ""; said = ""; asking++;
	confirming = { path: chosen.choice.path, label: chosen.label, known: null, confirm: () => t("folders.confirm", { question: drawn(question) }) };
	drawControl();
}

/** Entrée in the field: a typed path checked by the server, else the first folder the filter keeps. */
async function enter() {
	const text = typed.trim();
	if (!isPath(text)) {
		if (firstKept !== null) choose(draftOf(foldersNow(), firstKept.id));
		return;
	}
	await check(text);
}

/**
 * A folder chosen in the system's dialog of the desktop application: written in the field as it
 * is, then checked by the server as a typed path; a cancelled dialog changes nothing.
 */
async function picked() {
	const path = await pickFolder();
	if (path === "" || draft === null) return;
	typed = path; said = ""; confirming = null;
	if (field !== null) field.value = path;
	await check(path);
}

/** A path checked by the server: the draft's folder, its question for the home folder, or why it is refused. */
async function check(text) {
	const mine = ++asking;
	said = ""; confirming = null;
	drawList();
	try {
		const checked = await (await api("folders/check", { path: text })).json();
		if (mine !== asking) return;
		// The server's question for the home folder, drawn in the page's words.
		if (checked.confirm !== null && typeof checked.confirm === "object") { confirming = { ...checked, confirm: () => drawn(checked.confirm) }; drawList(); return; }
		choose(typedDraft(checked, false));
	} catch (cause) {
		if (mine !== asking) return;
		said = cause.said ?? cause.message ?? String(cause);
		drawList();
	}
}

/** The draft's folder chosen: the popover closes, the bar and the panel say it. */
function choose(next) {
	draft = next;
	open = false; typed = ""; said = ""; confirming = null; asking++;
	drawControl();
	draftShown(next);
	draw();
	$("folder-control").focus();
}

/** Ctrl+O, or a click on the control: the popover opens, the field given the focus, or closes. */
export function togglePopover() {
	if (draft === null) return;
	open = !open;
	drawControl();
	if (open) field?.focus();
}

/** Échap: the popover closes, the focus back on its control; whether it was open. */
export function closePopover() {
	if (!open) return false;
	open = false; confirming = null;
	drawControl();
	$("folder-control").focus();
	return true;
}

// A change of language: the control and its popover are drawn anew, what is typed in the field kept.
onLanguageChange(drawControl);
