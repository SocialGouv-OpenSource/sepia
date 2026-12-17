// The panel of sessions across folders (design B « triage d'abord »): what needs the user first,
// wherever it is, then where a session is. It draws the model of listing.js and triage.js: « À
// traiter » (a list of its own, with its own tab stop), « Épinglées », the folders with their
// sessions live and saved, the chronological view, the filter, the search across every folder, the
// folders a program proposes, the old folders found, the first run, and the rail of a middle-sized
// window. The folders, the threads and the sessions are the server's: the attention stream's
// records (followed here) and `/api/sessions`; a change of a folder is asked of the server, which
// tells every page by the stream.
//
// One tab stop for the tree of the folders (« Épinglées », the heads and their rows): ↑ ↓ Home End
// move in it, → and ← unfold and fold a head (← on a row goes to its head), Entrée opens. Every
// text that comes from someone else — a folder's label or path, a title, a thread's name — is
// drawn as text by make(); a path stands in its own isolated run, left to right.
import { count, onLanguage, onLanguageChange, said, size, t } from "/i18n.js";
import { api, hasKey } from "/api.js";
import { action, button, error } from "/controls.js";
import { $, icon, make, set } from "/dom.js";
import { draftChoice } from "/folders.js";
import { draftOf, follow, panel, whereOf, whenText } from "/listing.js";
import { putText } from "/text.js";
import { privateLabel } from "/triage.js";
import { markOf } from "/attention.js";
import { closeSheet, toggleSheet } from "/atelier.js";
import { openSession, renameSession } from "/sessions.js";
import { BY_THE_PAGE, openDraft, select } from "/threads.js";
import { DRAFT } from "/composer.js";
import { NEW_KEY } from "/desktop.js";
import { showCheckpoints } from "/checkpoints.js";
import { budgetThread } from "/budget-panel.js";

/** The milliseconds the search waits for the typing to pause before it asks the server. */
export const SEARCH_DELAY = 250;
/** The saved sessions « Afficher N de plus » asks the server for at most, a folder alone. */
export const MORE_AT_ONCE = 200;
/** What the draft's row says, on top of its group. */
export let DRAFT_ROW;
onLanguage(() => { DRAFT_ROW = t("panel.draftRow"); });
/** What a proposal says of the folder it brings: a program of the user's account, which the page cannot tell apart. */
export let PROPOSED;
onLanguage(() => { PROPOSED = t("panel.proposed"); });
/** The confirmation of a deletion of a session « Sans dossier », with what goes. */
export const DELETE_ASKED = (measured) => (measured?.kept === true ? DELETE_KEPT : t("panel.deleteAsked", { files: filesText(measured) }));
/** The confirmation of a deletion whose private folder stays: a thread or another session works in it, and the session alone goes. */
export let DELETE_KEPT;
onLanguage(() => { DELETE_KEPT = t("panel.deleteKept"); });
/** What the panel says once a session « Sans dossier » is deleted: what went with it, or that its private folder stayed. */
export const DELETED_SAID = (deleted) => (deleted?.kept === true ? t("panel.deletedKept") : t("panel.deleted", { files: filesText(deleted) }));
/** What « Sans dossier » says under its head. */
export let PRIVATE_NOTE;
onLanguage(() => { PRIVATE_NOTE = t("panel.privateNote"); });
/** A folder whose path no longer leads to it. */
export let GONE_FOLDER;
onLanguage(() => { GONE_FOLDER = t("panel.goneFolder"); });
/** What the first run says: what a session's folder is, what « Sans dossier » does, what « À traiter » gathers, and the keys. */
export let FIRST_RUN;
onLanguage(() => { FIRST_RUN = Object.freeze([
	t("panel.firstRunFolder"),
	t("panel.firstRunPrivate"),
	t("panel.firstRunTriage"),
]); });
/** The keys the first run says: Ctrl+N for a new session in the desktop application's window, Alt+N in a browser. */
export let FIRST_RUN_KEYS;
onLanguage(() => { FIRST_RUN_KEYS = t("panel.firstRunKeys", { key: NEW_KEY }); });

let followed = { threads: new Map(), folders: null };
/** The `/api/sessions` answer drawn: the overview, or what the search found. */
let listing = null;
let view = "folders";
const filter = new Set();
let filtering = false;
/** How many saved sessions a group shows, by its id, once « Afficher N de plus » asked for more. */
const shown = {};
/** The thread on screen, or the draft. */
let current = null;
/** Whether the draft on screen is the one the page opened as it opened: the first run says what it is beside it. */
let opensAtStart = false;
/** The listing asked last: an answer to one asked before it is not drawn. */
let asked = 0;
/** The query the listing drawn answers ("" for the overview). */
let listedFor = "";
let searching;
/** The menu open: a group's (`g:<id>`) or a session's (its row's key). */
let menu = null;
/** The group whose name is being written. */
let renaming = null;
/** The name being written, kept across the drawings of the panel: each draws its field anew. */
let renameText = "";
/** Whether the field of the name takes the focus at the next drawing: once, when the renaming starts. */
let renameStarts = false;
/** The field of the name drawn last, and whether it has the focus: a drawing gives it back, with its caret. */
let renameInput = null;
let renameFocused = false;
/** A question of the server (the home folder) on a proposal or the old folders: where it is drawn, what it asks, what « Oui » sends. */
let asked428 = null;
/** Whether the drawing under way drew that question: one whose proposal or card is gone goes with it. */
let askedDrawn = false;
/** The deletion being confirmed: the row's key, its handle, what it takes away, what the server said. */
let deleting = null;
/** The item of the tree that holds its tab stop, by its key. */
let focusKey = null;
/** The row of « À traiter » that holds its tab stop, by its thread. */
let triageKey = null;
/** Whether an item of the tree had the focus: a drawing gives it back. */
let inTree = false;
/** Each item of the tree and of « À traiter », by its element: what F2 and the menu key act on. */
let items = new Map();
let model = null;

/** The folders the server keeps, as the page knows them. */
export function foldersNow() { return followed.folders; }
/** Whether the page knows the folders the server keeps, by `/api/folders` or by the attention stream. */
const knowsFolders = () => followed.folders !== null && followed.folders !== undefined;
let foldersCame;
const foldersCome = new Promise((resolve) => { foldersCame = resolve; });
/** Settles the first time the page knows the folders, whichever of their route and the attention stream answers first. */
export function foldersKnown() { return foldersCome; }
/** The rows of « À traiter », in the card's order. */
export function triageRows() { return model?.triage.rows ?? []; }
/** The threads the attention stream said, in the order it said them first. */
export function threadIds() { return [...followed.threads.keys()]; }
/** The row of the tree that draws a live thread. */
export function rowOfThread(id) { return [...items.values()].find((each) => each.kind === "row" && each.row.live && each.row.thread === id)?.element; }
/** The label of a folder by its id, as the panel names it. */
export function labelOf(id) {
	const folders = followed.folders;
	if (folders?.private?.id === id) return privateLabel();
	return (folders?.folders ?? []).find((folder) => folder.id === id)?.label;
}

/** A record of the attention stream: the threads and the folders it says, the panel drawn anew. */
export function attentionIs(record) {
	// A snapshot that says no folders keeps the ones the page asked for.
	followed = follow(followed, record?.type === "snapshot" && record.folders === undefined ? { ...record, folders: followed.folders } : record);
	if (knowsFolders()) foldersCame();
	// A thread gone leaves its session saved, folders changed list other groups, and a snapshot after
	// a cut of the stream may say threads the page missed: the listing is asked again.
	const again = record?.type === "snapshot" && snapshots++ > 0;
	if (listing !== null && (record?.type === "gone" || record?.type === "folders" || again)) void refreshSessions().catch(error);
	draw();
}
/** The snapshots of the attention stream the page was sent: the first is the page's first look. */
let snapshots = 0;

/** The thread on screen, or the draft: its rows are marked current. */
export function currentIs(id) { current = id ?? null; menu = null; draw(); }

/** The folder of the session on screen: a new session starts there. */
function currentFolder() {
	if (current === DRAFT) {
		const choice = draftChoice()?.choice;
		return choice?.folder ?? (choice?.private === true ? "private" : null);
	}
	return followed.threads.get(current)?.folder ?? null;
}

/** Opens a new session's draft, in the folder given (its « + »), else in the folder of the session on screen. */
export function newSession(folder) {
	// A draft starts in one of the folders the server keeps: one opened before the page knows them
	// would start « Sans dossier », and stay there once they come.
	if (!hasKey() || !knowsFolders()) return;
	opensAtStart = false;
	// On the first run the folder control is marked, so that it is seen before the first send.
	openDraft(draftOf(followed.folders, folder ?? currentFolder()), model?.firstRun === true);
}

/**
 * The draft the page opens as it opens (openAtStart of threads.js), in the folder the rule gives:
 * the folder the interface was started for, else the one used last, else « Sans dossier ». On the
 * first run what a session's folder is stays said beside it, in the panel, until the user opens
 * another draft. It takes the focus when `focus` says nothing else holds it. The page calls it
 * once it knows the folders and has its key.
 */
export function openingDraft(focus) {
	opensAtStart = true;
	openDraft(draftOf(followed.folders, null), model?.firstRun === true, focus, BY_THE_PAGE);
}

/** The page's first look, once it has its key: the folders, then the sessions. */
export async function begin() {
	const folders = await (await api("folders")).json();
	if (!knowsFolders()) followed = { ...followed, folders };
	if (knowsFolders()) foldersCame();
	set($("search"), "disabled", false);
	draw();
	await refreshSessions();
}

/** Asks the server for the saved sessions, those the search names if it says something, and draws them. */
export async function refreshSessions() {
	if (!hasKey()) return;
	const mine = ++asked;
	const query = $("search").value.trim();
	const answer = await (await api("sessions", query ? { query, privateLabel: privateLabel() } : {})).json();
	if (mine === asked) { listing = answer; listedFor = query; draw(); }
}

/**
 * Entrée in the search: the first row of what the server answered the text typed, the listing asked
 * again first when the one drawn answered another text or the typing has not paused yet; nothing
 * when the text changed meanwhile. Never a row of an answer to another text.
 */
async function openFirstFound() {
	const query = $("search").value.trim();
	const waiting = searching !== undefined;
	clearTimeout(searching);
	searching = undefined;
	if (waiting || listedFor !== query || listing === null) await refreshSessions();
	if ($("search").value.trim() !== query || listedFor !== query) return undefined;
	// The draft's row, drawn first in its group, is the session on screen already: the first found is the first session.
	const first = model?.view === "chrono" ? model.days[0]?.rows[0] : model?.pinned[0] ?? withDraft(model?.groups ?? []).flatMap((group) => group.rows).find((row) => row.draft !== true);
	return first === undefined ? undefined : openRow(first);
}

/** The search, once the typing pauses. */
export function searchSessions() {
	clearTimeout(searching);
	searching = setTimeout(() => { searching = undefined; void refreshSessions().catch(error); }, SEARCH_DELAY);
}

/** Whether the panel is put away at this width (the rail, or one column): the search is then in the sheet. */
const putAway = () => typeof matchMedia === "function" && matchMedia("(max-width: 1199px)").matches;

/** Ctrl+K: the search, in the panel, the sheet opened where the panel is put away. */
export function focusSearch() {
	if ($("sheet").getAttribute("aria-pressed") !== "true" && putAway()) toggleSheet();
	$("search").focus();
}

/** Échap in the search: the query cleared, the list given back; whether there was one. */
export function clearSearch() {
	if ($("search").value === "") return false;
	$("search").value = "";
	clearTimeout(searching);
	searching = undefined;
	void refreshSessions().catch(error);
	return true;
}

/** Closes what the panel holds open (a menu, a name being written, a confirmation): whether there was one. */
export function closeOpen() {
	if (menu === null && renaming === null && deleting === null && asked428 === null && deletedSaid === null) return false;
	menu = null; renaming = null; deleting = null; asked428 = null; deletedSaid = null;
	draw();
	return true;
}

/** A folder's change asked of the server; the folder as it answers is drawn at once, the stream tells the other pages. */
async function change(id, what) {
	const { folder } = await (await api("folders/change", { id, ...what })).json();
	const folders = followed.folders;
	if (folders !== null && typeof folders === "object" && folder !== undefined) {
		followed = { ...followed, folders: folder.private === true ? { ...folders, private: folder } : { ...folders, folders: (folders.folders ?? []).map((each) => (each.id === folder.id ? folder : each)) } };
	}
	menu = null; renaming = null;
	draw();
}

/** Opens a row: its live thread, or its saved session; whether it was opened (a later choice of the user's refuses a late one). */
function openRow(row) {
	if (row.draft) return undefined;
	return row.live ? select(row.thread, row.name) : openSession(row.saved ?? { handle: row.session });
}

/** « Afficher N de plus »: the group's saved sessions, read again with as many as it shows and the ones it did not. */
async function showMore(group) {
	const limit = Math.min(MORE_AT_ONCE, group.count - group.rows.filter((row) => row.live).length);
	const answer = await (await api("sessions", { folder: group.id, limit })).json();
	const one = answer?.groups?.[0];
	if (one === undefined || listing === null) return;
	listing = { ...listing, groups: listing.groups.map((each) => (each.folder === group.id ? one : each)) };
	shown[group.id] = limit;
	draw();
}

/** The number of files and their size, as the confirmation of a deletion says them. */
function filesText(measured) {
	const files = Number.isSafeInteger(measured?.files) ? measured.files : 0;
	const bytes = Number.isSafeInteger(measured?.bytes) ? measured.bytes : 0;
	return t(measured?.bounded === true ? "panel.filesAtLeast" : "panel.files", { files: t("kinds.files", { count: files }), size: size(bytes) });
}

/** « Supprimer… » of a session « Sans dossier »: what it takes away asked first, then the confirmation drawn. */
async function askDelete(row) {
	menu = null; deletedSaid = null;
	deleting = { key: row.key, handle: row.session, measured: null, said: "" };
	draw();
	await measureDeletion(row.key, row.session);
	// The confirmation takes the focus on « Garder », which brings it into view and keeps what goes.
	if (deleting?.key === row.key) keeping?.focus();
}

/** What deleting the session of `key` takes away, asked of the server and drawn in its confirmation. */
async function measureDeletion(key, handle) {
	try {
		const measured = await (await api("sessions/measure", { handle })).json();
		if (deleting?.key === key) deleting = { ...deleting, measured };
	} catch (cause) { if (deleting?.key === key) deleting = { ...deleting, said: cause.said ?? cause.message ?? String(cause) }; }
	draw();
}
/** The « Garder » of the confirmation drawn last. */
let keeping = null;
/** What the panel says of the last deletion, until another is asked or Échap closes it. */
let deletedSaid = null;
/** Whether the drawing under way drew the confirmation of a deletion: one whose saved row is not drawn goes. */
let deletionDrawn = false;

/**
 * The deletion confirmed: the server removes the session and its private folder, or says why not.
 * It is sent with what its confirmation said of the folder (`kept`), which the server holds it to;
 * refused, what it takes away is measured again and the confirmation drawn anew under the refusal.
 */
async function confirmDelete() {
	const asking = deleting;
	if (asking === null || asking.measured === null) return;
	try {
		const deleted = await (await api("sessions/delete", { handle: asking.handle, kept: asking.measured.kept === true })).json();
		if (deleting === asking) deleting = null;
		deletedSaid = () => DELETED_SAID(deleted);
		await refreshSessions();
	} catch (cause) {
		if (deleting !== asking) return;
		deleting = { ...asking, measured: null, said: cause.said ?? cause.message ?? String(cause) };
		draw();
		await measureDeletion(asking.key, asking.handle);
	}
}

/** Pins a session, or unpins it: the server keeps it by its file. */
async function pinSession(row, pinned) {
	menu = null;
	await api("sessions/pin", { handle: row.session, pinned });
	await refreshSessions();
}

/**
 * What the server asked about instead of answering (428: the home folder), drawn where it was
 * asked, `again` sending the same request `confirmed` on « Oui »; any other refusal thrown.
 */
async function askedFirst(where, request, again) {
	try { await request(); } catch (cause) {
		if (cause?.status !== 428) throw cause;
		asked428 = { where, question: cause.said ?? cause.message, again };
		draw();
	}
}

/** The question of the server drawn where it was asked, with « Oui, ajouter » and « Non ». */
function confirmation(where) {
	if (asked428?.where !== where) return [];
	askedDrawn = true;
	const { question, again } = asked428;
	const box = make("div", { class: "confirm", role: "alertdialog", "aria-label": t("panel.confirmFolder") });
	const actions = make("div", { class: "actions" });
	const yes = button(t("panel.yesAdd"), async () => { asked428 = null; await again(); });
	set(yes, "class", "primary");
	actions.append(yes, button(t("folders.no"), () => { asked428 = null; draw(); }));
	box.append(make("p", {}, said(question)), actions);
	return [box];
}

/** A proposal of a folder: added on the user's click, or let go; the home folder once confirmed. */
async function answerProposal(id, accept, confirmed = false) {
	const sent = async () => {
		await api("folders/proposal", confirmed ? { id, accept, confirmed } : { id, accept });
		if (asked428?.where === `p:${id}`) asked428 = null;
		await refreshSessions();
	};
	if (confirmed || !accept) return sent();
	return askedFirst(`p:${id}`, sent, () => answerProposal(id, true, true));
}

/** The old folders found: one added, all, or none; the folders as the server keeps them then; the home folder once confirmed. */
async function answerMigration(what) {
	const sent = async () => {
		const folders = await (await api("folders/migration", what)).json();
		followed = { ...followed, folders };
		if (asked428?.where === "migration") asked428 = null;
		draw();
		await refreshSessions();
	};
	if (what.confirmed === true || what.ignore === true) return sent();
	return askedFirst("migration", sent, () => answerMigration({ ...what, confirmed: true }));
}

/** Forgets a folder: nothing is deleted on disk, and the server refuses while one of its sessions is open. */
async function forget(id) {
	menu = null;
	await api("folders/forget", { id });
	draw();
}

// ——— Drawing ———

/** A path, in its own run, left to right whatever its letters, in the page's monospace. */
const pathNode = (where) => make("span", { class: "path literal" }, where);

/** What the row of a session says: its sign and state for a live one, its title, its age, its folder where the list mixes folders. */
function rowNode(row, mixed, role) {
	const live = row.live || row.draft === true;
	const mark = row.draft ? { kind: "draft", sign: "plus", text: t("panel.draft") } : row.live ? markOf(followed.threads.get(row.thread) ?? { exited: row.state === "stopped", input: row.state === "question", working: row.state === "running", done: row.state === "done" }) : null;
	const node = make("button", { type: "button", class: `srow ${live ? "live" : "saved"} ${mark?.kind ?? "none"}${role === "triage" && row.current ? " current" : ""}`, tabindex: "-1" });
	if (role === "tree") set(node, "role", "treeitem");
	if (row.current && role !== "triage") set(node, "aria-current", "true");
	const sign = make("span", { class: `mk ${mark?.kind ?? "none"}` });
	if (mark !== null) sign.append(icon(mark.sign));
	const name = make("span", { class: "sname" });
	if (row.match === null || row.match === undefined) putText(name, row.draft ? DRAFT_ROW : row.title);
	else name.append(make("span", {}, row.title.slice(0, row.match[0])), make("span", { class: "hit" }, row.title.slice(row.match[0], row.match[1])), make("span", {}, row.title.slice(row.match[1])));
	const age = make("span", { class: "age" });
	if (row.pinned && mixed) age.append(icon("pin"));
	age.append(make("span", {}, row.draft ? "" : whenText(row.when)));
	node.append(sign, name, age);
	const second = make("span", { class: "second" });
	if (mark !== null && !row.draft) second.append(make("span", { class: "visually-hidden" }, " · "), make("span", { class: `word ${mark.kind}` }, row.words ?? mark.text));
	if (mixed) {
		const tag = make("span", { class: "ftag" });
		tag.append(icon(row.folder.private ? "lock" : "folder"), make("span", { class: "visually-hidden" }, ` · ${t("panel.folderWord")} `), make("span", { class: "fname" }, row.folder.label));
		second.append(tag);
	}
	if (second.children.length > 0) node.append(second);
	node.onclick = action(() => openRow(row));
	return node;
}

/** A session's row in a list, with its « … » and, once asked, its menu or the confirmation of its deletion. */
function rowItem(row, mixed, role, index) {
	const item = make("li", { class: "srowi", role: "none" });
	const node = rowNode(row, mixed, role);
	item.append(node);
	if (role === "tree" && !row.draft) {
		const more = make("button", { type: "button", class: "iconbtn rmore", title: t("panel.sessionActions"), tabindex: "-1" });
		more.append(icon("more"), make("span", { class: "visually-hidden" }, t("panel.sessionActions")));
		more.onclick = action(() => { menu = menu === row.key ? null : row.key; draw(); });
		item.append(more);
		if (menu === row.key) item.append(sessionMenu(row));
		if (deleting?.key === row.key) { item.append(deletion()); deletionDrawn = true; }
	}
	return { item, node, index };
}

/** The « … » of a session: open it, pin it, rename it, and delete one « Sans dossier » that no thread holds. */
function sessionMenu(row) {
	const box = make("div", { class: "menu", role: "menu", "aria-label": t("panel.sessionActions") });
	const entry = (label, run) => { const node = button(label, run); set(node, "role", "menuitem"); set(node, "class", "mitem"); return node; };
	box.append(entry(t("panel.open"), () => openRow(row)));
	if (typeof row.session === "string") box.append(entry(t(row.pinned ? "panel.unpin" : "panel.pin"), () => pinSession(row, !row.pinned)));
	box.append(entry(t("html.rename"), () => renameRow(row)));
	if (row.folder.private && !row.live && typeof row.session === "string") box.append(entry(t("panel.deleteEllipsis"), () => askDelete(row)));
	return box;
}

/** The confirmation of a deletion, with what goes, or what the server said. */
function deletion() {
	const box = make("div", { class: "confirm", role: "alertdialog", "aria-label": t("panel.deleteSession") });
	if (deleting.measured === null && deleting.said === "") { box.append(make("p", {}, t("panel.measuring"))); return box; }
	if (deleting.measured !== null) box.append(make("p", {}, DELETE_ASKED(deleting.measured)));
	if (deleting.said !== "") box.append(make("p", { class: "said" }, said(deleting.said)));
	const actions = make("div", { class: "actions" });
	const yes = button(t("panel.delete"), confirmDelete);
	set(yes, "class", "dang");
	set(yes, "disabled", deleting.measured === null);
	const keep = button(t("panel.keep"), () => { deleting = null; draw(); });
	keeping = keep;
	actions.append(yes, keep);
	box.append(actions);
	return box;
}

/** F2 on a session: its thread's rename, the session opened first when no thread holds it. */
async function renameRow(row) {
	menu = null;
	// The session opened late, after another choice of the user's, is not on screen: nothing is renamed.
	if (!row.live) { if (!(await openRow(row))) return; }
	else if (current !== row.thread) await select(row.thread, row.name);
	renameSession();
}

/** The « … » of a folder: rename it, pin it, fold it, forget it; « Sans dossier » is neither renamed nor forgotten. */
function groupMenu(group) {
	const box = make("div", { class: "menu", role: "menu", "aria-label": t("panel.folderActions", { label: group.label }) });
	const entry = (label, run) => { const node = button(label, run); set(node, "role", "menuitem"); set(node, "class", "mitem"); return node; };
	if (!group.private) box.append(entry(t("html.rename"), () => { menu = null; startRenaming(group); draw(); }));
	box.append(entry(t(group.pinned ? "panel.unpin" : "panel.pin"), () => change(group.id, { pinned: !group.pinned })));
	box.append(entry(t(group.folded ? "panel.unfold" : "html.fold"), () => change(group.id, { folded: !group.folded })));
	const available = () => !group.private && typeof group.path === "string" && foldersNow()?.checkpoints?.includes(group.id)
		&& foldersNow().folders.some((folder) => folder.id === group.id && folder.path === group.path);
	if (available()) box.append(entry(t("checkpoint.title"), () => {
		menu = null;
		closeSheet();
		draw();
		return showCheckpoints(group.id, group.path, available);
	}));
	if (!group.private) box.append(entry(t("panel.forget"), () => forget(group.id)));
	return box;
}

/** The renaming of a folder starts: its field holds its name, and takes the focus once. */
function startRenaming(group) {
	renaming = group.id;
	renameText = group.label;
	renameStarts = true;
}

/**
 * The field that renames a folder: Entrée renames, Échap leaves it; empty, the folder takes back the
 * name of its path. Every drawing of the panel makes it anew with the text written so far
 * (`renameText`); the focus is the user's, given to it when the renaming starts and given back to
 * it, with its caret, when it had the focus as the panel was drawn again.
 */
function renameField(group) {
	const box = make("div", { class: "rename" });
	const field = make("input", { "aria-label": t("panel.newName", { label: group.label }), placeholder: t("panel.folderName"), class: "rfield", maxlength: "80" });
	field.value = renameText;
	field.oninput = () => { renameText = field.value; };
	field.onfocus = () => { renameFocused = true; };
	field.onblur = () => { renameFocused = false; };
	renameInput = field;
	const run = () => change(group.id, { name: field.value.trim() === "" ? null : field.value.trim() });
	field.onkeydown = (event) => {
		if (event.key === "Enter") { event.preventDefault(); action(run)(); }
		else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); renaming = null; draw(); }
	};
	const actions = make("div", { class: "actions" });
	actions.append(button(t("sessions.rename"), run), button(t("dialogs.cancel"), () => { renaming = null; draw(); }));
	box.append(field, actions);
	return box;
}

/** A group: its head (fold, name, pin, count, « + », « … »), what it says when folded or empty, its rows. */
function groupNode(group, tree) {
	const box = make("div", { class: `fgroup${group.private ? " private" : ""}${group.rows.some((row) => row.current) ? " current" : ""}${group.pending ? " pending" : ""}`, role: "none" });
	const head = make("div", { class: "ghead" });
	const fold = make("button", { type: "button", class: "gfold", role: "treeitem", "aria-level": "1", "aria-expanded": String(!group.folded), tabindex: "-1", title: group.where ?? group.label });
	fold.append(icon("chevron"), icon(group.private ? "lock" : "folder"), make("span", { class: "gname" }, group.label));
	if (group.pinned) fold.append(icon("pin"), make("span", { class: "visually-hidden" }, ` · ${t("panel.pinned")}`));
	fold.append(make("span", { class: "gcount" }, group.pending ? "" : count(group.count)));
	fold.onclick = action(() => (group.pending ? undefined : change(group.id, { folded: !group.folded })));
	head.append(fold);
	if (!group.pending) {
		const acts = make("span", { class: "gacts" });
		const plus = make("button", { type: "button", class: "iconbtn", title: t("panel.newIn", { label: group.label }), tabindex: "-1" });
		plus.append(icon("plus"), make("span", { class: "visually-hidden" }, t("panel.newIn", { label: group.label })));
		plus.onclick = action(() => newSession(group.id));
		const more = make("button", { type: "button", class: "iconbtn", title: t("panel.folderActions", { label: group.label }), tabindex: "-1" });
		more.append(icon("more"), make("span", { class: "visually-hidden" }, t("panel.folderActions", { label: group.label })));
		more.onclick = action(() => { menu = menu === `g:${group.id}` ? null : `g:${group.id}`; draw(); });
		acts.append(plus, more);
		head.append(acts);
	}
	if (group.private) head.append(make("span", { class: "gpath" }, PRIVATE_NOTE));
	else if (group.pathShown && group.where !== null) { const line = make("span", { class: "gpath" }); line.append(pathNode(group.where)); head.append(line); }
	if (group.summary.length > 0) {
		const line = make("span", { class: "folded" });
		for (const part of group.summary) { const kind = { question: "input", stopped: "exited", done: "done", running: "working" }[part.kind]; const sign = make("span", { class: `fs ${kind}` }); sign.append(icon({ question: "question", stopped: "stopped", done: "dot", running: "half" }[part.kind]), make("span", {}, part.text)); line.append(sign); }
		head.append(line);
	}
	box.append(head);
	tree.push({ key: `g:${group.id}`, element: fold, kind: "head", group });
	if (menu === `g:${group.id}`) box.append(groupMenu(group));
	if (renaming === group.id) box.append(renameField(group));
	if (group.exists === false) box.append(make("p", { class: "gnote" }, GONE_FOLDER));
	if (group.rows.length > 0) {
		const list = make("ul", { class: "rows", role: "group", "aria-label": group.label });
		for (const row of group.rows) {
			const { item, node } = rowItem(row, false, "tree");
			list.append(item);
			tree.push({ key: row.key, element: node, kind: "row", row, group });
		}
		box.append(list);
	}
	if (group.moreText !== "") { const more = button(group.moreText, () => showMore(group)); set(more, "class", "linkish more"); box.append(more); }
	if (group.pinnedText !== "") box.append(make("p", { class: "gnote" }, group.pinnedText));
	if (group.skippedText !== "") box.append(make("p", { class: "gnote" }, group.skippedText));
	for (const note of group.notes ?? []) box.append(make("p", { class: "gnote" }, note));
	if (group.empty) {
		const empty = make("div", { class: "gempty" });
		empty.append(make("p", {}, group.emptyText));
		const here = button(t("panel.newHere"), () => newSession(group.id));
		set(here, "class", "linkish");
		here.prepend(icon("plus"));
		empty.append(here);
		if (!group.private) { const out = button(t("panel.forget"), () => forget(group.id)); set(out, "class", "linkish"); empty.append(out); }
		box.append(empty);
	}
	return box;
}

/** The draft's row on top of its group, or a group of its own for a folder that is no group yet. */
function withDraft(groups) {
	const draft = current === DRAFT ? draftChoice() : null;
	if (draft === null || draft === undefined) return groups;
	const row = { key: "draft", draft: true, live: false, thread: null, name: null, session: null, title: DRAFT_ROW, folder: { id: "", label: draft.label, private: draft.choice.private === true }, state: null, words: null, when: null, pinned: false, current: true, saved: null, listed: false, match: null };
	const id = draft.choice.private === true ? "private" : draft.choice.folder;
	if (id !== undefined && groups.some((group) => group.id === id)) return groups.map((group) => (group.id === id ? { ...group, folded: false, summary: [], empty: false, rows: [row, ...group.rows] } : group));
	const pending = { id: "draft", label: draft.label, path: draft.choice.path ?? null, where: draft.where, pathShown: draft.where !== null, private: draft.choice.private === true, pinned: false, folded: false, exists: true, pending: true, rows: [row], summary: [], count: 1, more: 0, moreText: "", pinnedText: "", skippedText: "", empty: false, notes: [] };
	return [pending, ...groups];
}

/** « À traiter »: its rows across folders, in its own list and tab stop, and what runs, counted. */
function drawTriage(triage) {
	const section = $("triage");
	set(section, "hidden", triage.rows.length === 0 && triage.running.count === 0);
	const head = make("h2", {});
	head.append(icon("bell"), make("span", { class: "tname" }, t("html.triage")), make("span", { class: "tri-n" }, count(triage.rows.length)), make("span", { class: "kb" }, t("panel.triageKey")));
	const list = make("ul", { class: "rows", role: "list", "aria-label": t("panel.triageList") });
	const nodes = [];
	for (const row of triage.rows) {
		const shaped = { key: `x:${row.id}`, live: true, thread: row.id, name: row.name, session: row.session, title: row.title || t("panel.untitled"), folder: row.folder, state: row.kind, words: row.words, when: row.since, pinned: false, current: row.current, match: null };
		const { item, node } = rowItem(shaped, true, "triage");
		list.append(item);
		nodes.push({ key: row.id, element: node, kind: "triage", row: shaped });
	}
	const kept = nodes.find((each) => each.key === triageKey) ?? nodes.find((each) => each.row.current) ?? nodes[0];
	for (const each of nodes) {
		set(each.element, "tabindex", each === kept ? "0" : "-1");
		items.set(each.element, each);
		each.element.onkeydown = (event) => listKey(event, nodes, each);
	}
	section.replaceChildren(head, list);
	if (triage.running.count > 0) {
		const line = button("", () => { filter.clear(); filter.add("running"); view = "folders"; draw(); });
		set(line, "class", "runningline");
		line.append(icon("half"), make("span", {}, triage.running.text), make("span", { class: "go" }, ` · ${t("panel.see")}`));
		section.append(line);
	}
}

/** ↑ ↓ Home End in « À traiter », its own list: the focus moves among its rows. */
function listKey(event, nodes, each) {
	if (event.altKey || event.ctrlKey || event.metaKey) return;
	const at = nodes.indexOf(each);
	const to = event.key === "ArrowDown" ? Math.min(at + 1, nodes.length - 1) : event.key === "ArrowUp" ? Math.max(at - 1, 0) : event.key === "Home" ? 0 : event.key === "End" ? nodes.length - 1 : -1;
	if (to === -1) return;
	event.preventDefault();
	for (const node of nodes) set(node.element, "tabindex", node === nodes[to] ? "0" : "-1");
	triageKey = nodes[to].key;
	nodes[to].element.focus();
}

/** The keys of the tree: ↑ ↓ Home End move, → unfolds a head, ← folds it or goes from a row to its head. */
function treeKey(event, tree, each) {
	if (event.altKey || event.ctrlKey || event.metaKey) return;
	const at = tree.indexOf(each);
	let to = -1;
	if (event.key === "ArrowDown") to = Math.min(at + 1, tree.length - 1);
	else if (event.key === "ArrowUp") to = Math.max(at - 1, 0);
	else if (event.key === "Home") to = 0;
	else if (event.key === "End") to = tree.length - 1;
	else if (event.key === "ArrowRight" && each.kind === "head" && each.group.folded && !each.group.pending) { event.preventDefault(); action(() => change(each.group.id, { folded: false }))(); return; }
	else if (event.key === "ArrowLeft" && each.kind === "head" && !each.group.folded && !each.group.pending) { event.preventDefault(); action(() => change(each.group.id, { folded: true }))(); return; }
	else if (event.key === "ArrowLeft" && each.kind === "row" && each.group !== undefined) to = tree.findIndex((other) => other.kind === "head" && other.group.id === each.group.id);
	if (to === -1) return;
	event.preventDefault();
	moveFocus(tree, tree[to]);
}

function moveFocus(tree, target) {
	for (const each of tree) set(each.element, "tabindex", each === target ? "0" : "-1");
	focusKey = target.key;
	target.element.focus();
}

/** The item of the tree an element is, if it is one: F2 and the menu key act on it while it has the focus. */
export function itemOf(element) { const item = items.get(element); return item?.kind === "triage" ? undefined : item; }

/** F2 on an item of the tree: a folder's name, or a session's. */
export function renameItem(item) {
	if (item.kind === "head") { if (item.group.private || item.group.pending) return; startRenaming(item.group); menu = null; draw(); return; }
	if (item.row.draft) return;
	action(() => renameRow(item.row))();
}

/** Maj+F10 or the menu key on an item of the tree: its « … ». */
export function menuOfItem(item) {
	if (item.kind === "head") { if (item.group.pending) return; menu = `g:${item.group.id}`; }
	else if (item.row.draft) return;
	else menu = item.row.key;
	draw();
}

/** The filter: its chips, each a sign, its words and its count, and the line that says what it hides. */
function drawFilter(chips, applied) {
	set($("panel-filter"), "aria-expanded", String(filtering));
	putText($("filter-count"), filter.size === 0 ? "" : String(filter.size));
	const box = $("filter-chips");
	set(box, "hidden", !filtering);
	box.replaceChildren(...chips.map((chip) => {
		const kind = { question: "input", running: "working", done: "done", stopped: "exited" }[chip.kind];
		const node = make("button", { type: "button", class: `fchip ${kind}`, "aria-pressed": String(chip.on) });
		node.append(icon({ question: "question", running: "half", done: "dot", stopped: "stopped" }[chip.kind]), make("span", {}, chip.words), make("span", { class: "n" }, count(chip.count)));
		node.onclick = action(() => { if (filter.has(chip.kind)) filter.delete(chip.kind); else filter.add(chip.kind); draw(); });
		return node;
	}));
	const line = $("filter-line");
	set(line, "hidden", applied === null);
	if (applied === null) { line.replaceChildren(); return; }
	const text = `${t("panel.filter", { kinds: applied.kinds.join(t("join.names")) })}${applied.hiddenText === "" ? "" : ` · ${applied.hiddenText}`}`;
	const clear = button(t("panel.clear"), () => { filter.clear(); draw(); });
	set(clear, "class", "linkish");
	line.replaceChildren(icon("filter"), make("span", {}, text), clear);
}

/** What the search found and searched, from the server's answer. */
function drawSearch(search) {
	const head = $("search-head");
	set(head, "hidden", search === null);
	if (search === null) { head.replaceChildren(); return; }
	head.replaceChildren(make("p", { class: "found" }, `${search.text} · ${search.counted}`), make("p", { class: "hint" }, t("panel.searchKeys")));
}

/** The folders a program proposes, each added on the user's click alone. */
function drawProposals(proposals) {
	const box = $("proposals");
	set(box, "hidden", proposals.length === 0);
	box.replaceChildren(...proposals.map((proposal) => {
		const line = make("div", { class: "proposal" });
		const text = make("p", {});
		text.append(make("span", {}, `${PROPOSED} `), pathNode(proposal.where ?? proposal.path), make("span", {}, " —"));
		const add = button(t("panel.add"), () => answerProposal(proposal.id, true));
		const ignore = button(t("panel.ignore"), () => answerProposal(proposal.id, false));
		set(add, "class", "linkish"); set(ignore, "class", "linkish");
		line.append(icon("folder"), text, add, ignore, ...confirmation(`p:${proposal.id}`));
		return line;
	}));
}

/** The old folders the server found sessions of: a card until « Tout ajouter » or « Ignorer ». */
function drawMigration(migration) {
	const box = $("migration");
	set(box, "hidden", migration === null);
	if (migration === null) { box.replaceChildren(); return; }
	const list = make("ul", { class: "mlist" });
	for (const folder of migration.folders) {
		const item = make("li", {});
		const add = button(t("panel.add"), () => answerMigration({ add: [folder.id] }));
		set(add, "class", "linkish");
		item.append(pathNode(folder.where ?? folder.path), make("span", { class: "mcount" }, ` · ${t("listing.sessions", { count: folder.sessions })}`), add);
		list.append(item);
	}
	const actions = make("div", { class: "actions" });
	actions.append(button(t("panel.addAll"), () => answerMigration({ all: true })), button(t("panel.ignore"), () => answerMigration({ ignore: true })));
	box.replaceChildren(make("h2", {}, t("panel.migrationFound")), list);
	if (migration.more > 0) box.append(make("p", { class: "note" }, t("panel.migrationMore", { count: migration.more })));
	box.append(actions, ...confirmation("migration"));
}

/** The first run: what a session's folder is, « Sans dossier », « À traiter », and the keys. */
function drawFirstRun(first) {
	const box = $("firstrun");
	set(box, "hidden", !first);
	if (!first) { box.replaceChildren(); return; }
	box.replaceChildren(make("p", { class: "big" }, t("panel.noSessionYet")), ...FIRST_RUN.map((line) => make("p", {}, line)), make("p", { class: "keys" }, FIRST_RUN_KEYS));
}

/** The rail of a middle-sized window: one button for each session of « À traiter », its sign and its folder's initial. */
function drawRail(triage) {
	$("rail-triage").replaceChildren(...triage.rows.map((row) => {
		const mark = markOf(followed.threads.get(row.id) ?? {});
		const words = `${row.title || t("panel.untitled")} — ${row.words} — ${row.folder.label}`;
		const node = make("button", { type: "button", class: `rbtn rtri ${mark.kind}`, title: words });
		if (row.current) set(node, "aria-current", "true");
		node.append(icon(mark.sign), make("span", { class: "rini" }, row.folder.private ? "∅" : Array.from(row.folder.label)[0] ?? "?"), make("span", { class: "visually-hidden" }, words));
		node.onclick = action(() => select(row.id, row.name));
		return node;
	}));
}

/** The panel drawn anew from what the page knows. */
export function draw() {
	budgetThread(current && current !== DRAFT && Array.isArray(foldersNow()?.checkpoints) ? current : undefined);
	model = panel({ folders: followed.folders, threads: followed.threads, sessions: listing, view, filter: [...filter], current, shown });
	const refocus = inTree;
	// Where the caret of the name being written was, as the field drawn last holds it; its text is kept as it is typed (`renameText`).
	const caret = renaming !== null && !renameStarts && renameInput !== null && renameFocused ? [renameInput.selectionStart, renameInput.selectionEnd] : null;
	renameInput = null; renameFocused = false;
	deletionDrawn = false; askedDrawn = false;
	items = new Map();
	const first = model.firstRun && (current !== DRAFT || opensAtStart);
	putText($("sheet-mark"), model.triage.rows.length === 0 ? "" : count(model.triage.rows.length));
	set($("view-folders"), "aria-pressed", String(model.view === "folders"));
	set($("view-chrono"), "aria-pressed", String(model.view === "chrono"));
	drawFilter(model.chips, model.filter);
	drawSearch(model.search);
	const notice = $("notice");
	set(notice, "hidden", model.notice === null && deletedSaid === null);
	notice.replaceChildren(...[model.notice, deletedSaid?.() ?? null].filter((text) => text !== null).map((text) => make("p", { class: "note" }, text)));
	drawProposals(model.proposals);
	drawMigration(model.migration);
	drawFirstRun(first);
	drawTriage(model.triage);
	drawRail(model.triage);

	const tree = [];
	const pinned = $("pinned");
	set(pinned, "hidden", model.pinned.length === 0);
	if (model.pinned.length > 0) {
		const list = make("ul", { class: "rows", role: "group", "aria-label": t("html.pinned") });
		for (const row of model.pinned) { const { item, node } = rowItem(row, true, "tree"); list.append(item); tree.push({ key: row.key, element: node, kind: "row", row }); }
		const head = make("h2", {});
		head.append(icon("pin"), make("span", {}, t("html.pinned")), make("span", { class: "n" }, count(model.pinned.length)));
		pinned.replaceChildren(head, list);
	} else pinned.replaceChildren();

	const groups = $("groups");
	const body = make("div", { class: "tree", role: "tree", "aria-label": t("panel.tree") });
	if (model.view === "chrono") {
		const head = make("h2", {}, t("panel.allSessions"));
		for (const day of model.days) {
			body.append(make("p", { class: "day" }, day.label));
			const list = make("ul", { class: "rows", role: "group", "aria-label": day.label });
			for (const row of day.rows) { const { item, node } = rowItem(row, true, "tree"); list.append(item); tree.push({ key: row.key, element: node, kind: "row", row }); }
			body.append(list);
		}
		groups.replaceChildren(head, body);
	} else {
		const shownGroups = withDraft(model.groups);
		const added = shownGroups.filter((group) => !group.private && !group.pending).length;
		const head = make("h2", {});
		head.append(make("span", {}, t("html.groups")), make("span", { class: "n" }, t("panel.foldersCount", { count: added, private: privateLabel() })));
		for (const group of shownGroups) body.append(groupNode(group, tree));
		groups.replaceChildren(head, body);
	}
	for (const each of tree) {
		items.set(each.element, each);
		each.element.onkeydown = (event) => treeKey(event, tree, each);
		each.element.onfocus = () => { focusKey = each.key; inTree = true; for (const other of tree) set(other.element, "tabindex", other === each ? "0" : "-1"); };
		each.element.onblur = () => { inTree = false; };
	}
	const kept = tree.find((each) => each.key === focusKey) ?? tree.find((each) => each.kind === "row" && each.row.current) ?? tree[0];
	for (const each of tree) set(each.element, "tabindex", each === kept ? "0" : "-1");
	// A confirmation whose saved row is no longer drawn (its session opened in a thread, filtered or
	// folded away) goes: drawn again later, it would say a measure of before.
	if (deleting !== null && !deletionDrawn) deleting = null;
	if (asked428 !== null && !askedDrawn) asked428 = null;
	if (renameInput !== null && (renameStarts || caret !== null)) {
		renameInput.focus();
		if (caret !== null) renameInput.setSelectionRange(caret[0], caret[1]);
	} else if (refocus && kept !== undefined) kept.element.focus();
	renameStarts = false;
}

/** The panel's own controls: the view, the filter, the search. */
export function wirePanel() {
	$("search").oninput = searchSessions;
	set($("search"), "disabled", true);
	$("search").onkeydown = (event) => {
		// Entrée opens the first result: the search is also the quick switcher.
		if (event.key === "Enter" && !event.isComposing) {
			event.preventDefault();
			action(openFirstFound)();
		} else if (event.key === "ArrowDown") {
			const target = [...items.values()].find((each) => each.kind !== "triage");
			if (target !== undefined) { event.preventDefault(); target.element.focus(); }
		}
	};
	$("view-folders").onclick = action(() => { view = "folders"; draw(); });
	$("view-chrono").onclick = action(() => { view = "chrono"; draw(); });
	$("panel-filter").onclick = action(() => { filtering = !filtering; draw(); });
	$("rail-new").onclick = action(() => newSession());
	$("rail-search").onclick = action(focusSearch);
	$("rail-all").onclick = action(toggleSheet);
	draw();
}

/** The whereabouts of a folder, as the bar says them: `~` for the home folder. */
export function whereIs(path) { return whereOf(path, followed.folders?.home); }

// A change of language: the panel is drawn anew from its model, in the new words, its state kept.
onLanguageChange(() => { if (knowsFolders()) draw(); });
