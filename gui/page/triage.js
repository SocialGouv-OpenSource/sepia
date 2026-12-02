// « À traiter »: the sessions that need the user, across every folder, from the attention stream's
// entries alone. A question first, then a thread whose process stopped and that no page has shown
// since, then a run that ended and that no page has shown; within a kind, the one waiting longest
// first. Each row names its folder by its label. What runs does not need the user: it is counted,
// with the labels of its folders, not listed. A row leaves the card when its cause goes, which the
// server says on the entry: the question answered (`input`), the ended run shown (`done` cleared on
// `/api/events`), the stopped thread shown (`exitSeen`) or ended (`gone`). A failed tool call is no
// field of an entry, and never enters.
//
// The state of a live thread and the order of the folders are said here, once: the panel's
// listing (`listing.js`) reads them from this module. Nothing here makes markup: every text that
// comes from someone else (a label, a title) is handed on as data. What the server names itself
// (« Sans dossier », a thread's name) it sends as a said text, drawn here once (said.js).
import { said } from "./said.js";
import { onLanguage, t } from "./words.js";

/** The words of a live thread's state, as a row says it beside its sign. */
export let STATES;
onLanguage(() => { STATES = Object.freeze({
	question: t("triage.question"),
	running: t("triage.running"),
	done: t("triage.done"),
	stopped: t("triage.stopped"),
	open: t("triage.open"),
}); });
/** The kinds of « À traiter », in the order the card draws them. */
export const TRIAGE = Object.freeze(["question", "stopped", "done"]);
/** The label of a folder the `folders` record does not name. */
export let UNKNOWN_FOLDER;
onLanguage(() => { UNKNOWN_FOLDER = t("triage.unknownFolder"); });
/** The title of a thread whose session has neither a name nor a message of the user's yet: the server sends none. */
export let NEW_SESSION;
onLanguage(() => { NEW_SESSION = t("html.newSession"); });

/** « Sans dossier », as the page names it: the server sends its group without a label. */
export const privateLabel = () => said({ code: "folder.private", params: {} });
/** A thread's name, the server's said text drawn. */
export const nameOf = (entry) => (entry?.name === undefined ? "" : said(entry.name));
/** A thread's title, or NEW_SESSION while the server says it has none. */
export const titleOf = (entry) => (typeof entry?.title === "string" ? entry.title : NEW_SESSION);

const finite = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Smaller first, an unknown value after every known one. */
const ascending = (a, b) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : a - b);
/** Larger first, an unknown value after every known one. */
const descending = (a, b) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a);

/** The state of a live thread, the first that holds: its process stopped, a question waits, a run goes, a run ended unseen, or at rest. */
export function stateOf(entry) {
	if (entry.exited === true) return "stopped";
	if (entry.input === true) return "question";
	if (entry.working === true) return "running";
	if (entry.done === true) return "done";
	return "open";
}

/** How a thread's process ended: its status, or the name of its signal; nothing else the server sends in their place. */
function exitOf(entry) {
	if (Number.isInteger(entry.code)) return ` (${t("triage.code", { code: String(entry.code) })})`;
	return typeof entry.signal === "string" && /^SIG[A-Z0-9]{1,12}$/.test(entry.signal) ? ` (${t("triage.signal", { signal: entry.signal })})` : "";
}

/** A live thread's state in words, with how its process ended. */
export function wordsOf(entry) {
	const state = stateOf(entry);
	return state === "stopped" ? `${STATES.stopped}${exitOf(entry)}` : STATES[state];
}

/** The kind of « À traiter » a thread is, or nothing when it does not need the user. */
export function triageKindOf(entry) {
	const state = stateOf(entry);
	if (state === "question" || state === "done") return state;
	if (state === "stopped" && entry.exitSeen !== true) return state;
	return undefined;
}

/** Since when a thread waits: the end of its run for one that ended, its last activity otherwise. */
const waitingSince = (entry, kind) => (kind === "done" ? (finite(entry.endedAt) ?? finite(entry.lastActivity)) : finite(entry.lastActivity));

/**
 * The order of the folders, the one the panel draws them in and the running line names them in:
 * pinned folders by the order the user gave them, then the others by their last activity, the
 * newest first, « Sans dossier » last whatever it holds.
 */
export function compareGroups(a, b) {
	if (a.private !== b.private) return a.private ? 1 : -1;
	if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
	return (a.pinned ? ascending(finite(a.order), finite(b.order)) : 0)
		|| descending(finite(a.lastActivity), finite(b.lastActivity))
		|| compareText(String(a.label), String(b.label))
		|| compareText(String(a.id), String(b.id));
}

/** The groups of a `folders` answer or record, every added folder and « Sans dossier », in the panel's order. */
export function groupsOf(folders) {
	const added = Array.isArray(folders?.folders) ? folders.folders.filter((folder) => typeof folder?.id === "string") : [];
	const own = folders?.private !== null && typeof folders?.private === "object" ? [{ ...folders.private, label: privateLabel() }] : [];
	return [...added, ...own].sort(compareGroups);
}

/** A folder as a row names it: its id, its label, whether it is « Sans dossier »; a folder the record does not name is said unknown. */
export function folderOf(groups, id) {
	const group = groups.find((each) => each.id === id);
	return group === undefined ? { id: String(id), label: UNKNOWN_FOLDER, private: false } : { id: group.id, label: group.label, private: group.private === true };
}

/** The entries of the attention stream that are threads: from a Map the page keeps, or a list. */
export const entriesOf = (threads) => [...(threads instanceof Map ? threads.values() : (threads ?? []))].filter((entry) => typeof entry?.id === "string");

/**
 * « À traiter » from the entries of the attention stream, every one of them: the rows the card
 * draws, in its order, each with its folder, and what runs, counted with its folders' labels in
 * the panel's order. `current` is the thread on screen: its row is marked, never taken out.
 */
export function triage(threads, folders, current = null) {
	const groups = groupsOf(folders);
	const rows = [];
	const running = [];
	for (const entry of entriesOf(threads)) {
		const kind = triageKindOf(entry);
		if (kind !== undefined) {
			rows.push({ id: entry.id, name: nameOf(entry), title: titleOf(entry), session: typeof entry.session === "string" ? entry.session : null, kind, words: wordsOf(entry), since: waitingSince(entry, kind), folder: folderOf(groups, entry.folder), current: entry.id === current });
		} else if (stateOf(entry) === "running") running.push(entry);
	}
	rows.sort((a, b) => TRIAGE.indexOf(a.kind) - TRIAGE.indexOf(b.kind) || ascending(a.since, b.since) || compareText(a.id, b.id));
	const labels = groups.filter((group) => running.some((entry) => entry.folder === group.id)).map((group) => group.label);
	if (running.some((entry) => !groups.some((group) => group.id === entry.folder))) labels.push(UNKNOWN_FOLDER);
	return {
		rows,
		running: { count: running.length, labels, text: running.length === 0 ? "" : t("triage.runningIn", { count: running.length, labels: labels.join(t("join.names")) }), filter: ["running"] },
	};
}

/**
 * The thread Alt+Shift+↓ (`step` 1) or Alt+Shift+↑ (`step` -1) opens: the next or the previous
 * row of « À traiter » from the thread on screen, round the card; from a thread that is not on
 * it, the first or the last. Nothing when the card is empty.
 */
export function nextOf(rows, current, step) {
	if (rows.length === 0) return undefined;
	const at = rows.findIndex((row) => row.id === current);
	if (at === -1) return rows[step > 0 ? 0 : rows.length - 1].id;
	return rows[(at + (step > 0 ? 1 : rows.length - 1)) % rows.length].id;
}
