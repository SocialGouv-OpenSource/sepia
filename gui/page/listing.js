// The panel's model of the sessions: from the folders the server keeps (`/api/folders`, or the
// attention stream's `folders` and `folder_activity` records), the attention stream's entries and
// the saved sessions `/api/sessions` lists, one model of rows. A live thread and its saved session
// are one row, joined by the session's handle; a session is live (a thread holds it: a sign and a
// state in words) or saved (neither). In the view by folder, the groups come in the panel's order
// (`compareGroups` of triage.js), a pinned session only in « Épinglées », each group its live rows
// then five saved rows at most; in the chronological view every row under the day it last changed.
// A filter is a union of four kinds of live threads and never applies to « À traiter »; a search
// is what the server searched, grouped by folder.
//
// This module makes no markup and reaches nothing: what P2 draws is data, and every text that
// comes from someone else (a folder's label or path, a session's title, a thread's name) is handed
// on as it came, for `make()` to draw as text.
import { grouped } from "./bounds.js";
import { said } from "./said.js";
import { compareGroups, entriesOf, folderOf, groupsOf, nameOf, NEW_SESSION, privateLabel, stateOf, triage, UNKNOWN_FOLDER, wordsOf } from "./triage.js";

/** The days the chronological view groups the sessions by, by their ids, the one changed last first: today, yesterday, the six days before, then earlier. */
export const DAYS = Object.freeze(["today", "yesterday", "week", "earlier"]);
/** What the head of each day says: words alone, never a key. */
export const DAY_LABELS = Object.freeze({ today: "Aujourd’hui", yesterday: "Hier", week: "Cette semaine", earlier: "Plus tôt" });
const DAY = 24 * 60 * 60 * 1000;
/** The saved sessions a group shows before « Afficher N de plus ». */
export const PER_GROUP = 5;
/** The kinds a filter keeps, each with its words, in the order of its chips. */
export const FILTERS = Object.freeze([
	Object.freeze(["question", "Une question attend"]),
	Object.freeze(["running", "En cours"]),
	Object.freeze(["done", "Fini, non vu"]),
	Object.freeze(["stopped", "Arrêté"]),
]);
const KINDS = FILTERS.map(([kind]) => kind);
/** What a group with no session says. */
export const EMPTY_GROUP = "Aucune session dans ce dossier.";
/** What a group past the server's reading budget says. */
export const SKIPPED_GROUP = "Ce dossier n’a pas été lu cette fois : le serveur a lu ce que son temps permettait. La liste se relit d’elle-même : à la fin d’un fil, au changement d’un dossier, à une recherche.";
const MONTHS = Object.freeze(["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]);
const WEEKDAYS = Object.freeze(["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."]);

const finite = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const two = (value) => String(value).padStart(2, "0");
const plural = (count, one, many) => `${grouped(count)} ${count === 1 ? one : many}`;
/** The newest first, a row whose time is unknown after the others, then by key: one order whatever the order given. */
const newestFirst = (a, b) => (a.when === null ? (b.when === null ? 0 : 1) : b.when === null ? -1 : b.when - a.when) || compareText(a.key, b.key);

/** The id of the group of a date: how many days before today it is, by the page's clock. */
export function dayOf(when, now = new Date()) {
	if (when === undefined) return DAYS[3];
	const today = new Date(now);
	today.setHours(0, 0, 0, 0);
	const days = Math.floor((today.getTime() - new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime()) / DAY);
	return days <= 0 ? DAYS[0] : days === 1 ? DAYS[1] : days < 7 ? DAYS[2] : DAYS[3];
}

/** When a row last changed, as it says it: the time today, « hier » and the time, the day of this week and the time, the date before. */
export function whenText(when, now = new Date()) {
	if (when === null || when === undefined) return "";
	const date = new Date(when);
	const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
	const day = dayOf(date, now);
	if (day === DAYS[0]) return time;
	if (day === DAYS[1]) return `hier ${time}`;
	if (day === DAYS[2]) return `${WEEKDAYS[date.getDay()]} ${time}`;
	return `${date.getDate()} ${MONTHS[date.getMonth()]}${date.getFullYear() === new Date(now).getFullYear() ? "" : ` ${date.getFullYear()}`}`;
}

/** A path without the slashes at its end, taken off by a loop. */
function trimmed(path) {
	let end = path.length;
	while (end > 1 && path[end - 1] === "/") end--;
	return path.slice(0, end);
}

/** A path as the panel shows it: the home folder as `~`. */
export function whereOf(path, home) {
	if (typeof path !== "string") return null;
	const own = typeof home === "string" ? trimmed(home) : "";
	if (own.length > 1) {
		if (trimmed(path) === own) return "~";
		if (path.startsWith(`${own}/`)) return `~${path.slice(own.length)}`;
	}
	return path;
}

/** The last part of a path, its folder's own name. */
const lastPartOf = (path) => { const whole = trimmed(path); return whole.slice(whole.lastIndexOf("/") + 1); };

/**
 * What the attention stream's record does to what the page knows: a snapshot replaces the threads
 * and the folders, a thread is made or changed, one is gone, the folders change, a folder's last
 * activity moves; anything else changes nothing. The state given is never changed: a new one is
 * returned.
 */
export function follow(state, record) {
	switch (record?.type) {
		case "snapshot":
			return { threads: new Map(entriesOf(record.threads).map((entry) => [entry.id, entry])), folders: record.folders };
		case "thread": {
			if (typeof record.thread?.id !== "string") return state;
			const threads = new Map(state.threads);
			threads.set(record.thread.id, record.thread);
			return { ...state, threads };
		}
		case "gone": {
			const threads = new Map(state.threads);
			threads.delete(record.id);
			return { ...state, threads };
		}
		case "folders":
			return { ...state, folders: record.folders };
		case "folder_activity":
			return { ...state, folders: withActivity(state.folders, record.id, record.lastActivity) };
		default:
			return state;
	}
}

/** The folders with one folder's last activity moved: the group comes where that activity puts it. */
export function withActivity(folders, id, lastActivity) {
	if (finite(lastActivity) === null || folders === null || typeof folders !== "object") return folders;
	if (folders.private?.id === id) return { ...folders, private: { ...folders.private, lastActivity } };
	return { ...folders, folders: (folders.folders ?? []).map((folder) => (folder.id === id ? { ...folder, lastActivity } : folder)) };
}

/** A group as the panel draws its head: its label, and its path where the label does not say it. */
function headOf(group, home, clashes) {
	if (group.private === true) return { id: group.id, label: group.label, path: null, where: null, pathShown: false, private: true, pinned: group.pinned === true, order: finite(group.order), folded: group.folded === true, exists: true, lastActivity: finite(group.lastActivity), lastUsed: finite(group.lastUsed), unknown: false };
	if (typeof group.path !== "string") return { id: group.id, label: group.label, path: null, where: null, pathShown: false, private: false, pinned: false, order: null, folded: false, exists: null, lastActivity: null, lastUsed: null, unknown: true };
	const where = whereOf(group.path, home);
	// The path helps where the label is not the folder's own name, or where another folder bears the same label.
	const pathShown = group.label !== lastPartOf(group.path) || clashes.has(String(group.label).toLowerCase());
	return { id: group.id, label: group.label, path: group.path, where, pathShown, private: false, pinned: group.pinned === true, order: finite(group.order), folded: group.folded === true, exists: typeof group.exists === "boolean" ? group.exists : null, lastActivity: finite(group.lastActivity), lastUsed: finite(group.lastUsed), unknown: false };
}

/** The labels two added folders or more bear, as the panel compares them. */
function clashesOf(groups) {
	const seen = new Set();
	const twice = new Set();
	for (const group of groups) {
		if (group.private === true || typeof group.label !== "string") continue;
		const label = group.label.toLowerCase();
		if (seen.has(label)) twice.add(label);
		seen.add(label);
	}
	return twice;
}

/** The kind of a filter a row is, or nothing for a saved one or a live one at rest. */
const filterKindOf = (row) => (row.live && KINDS.includes(row.state) ? row.state : undefined);

/** Where the query stands in a title, as the search marks it: nothing where lower case changes the title's length. */
function matchOf(title, query) {
	if (query === "") return null;
	const lower = title.toLowerCase();
	if (lower.length !== title.length) return null;
	const at = lower.indexOf(query.toLowerCase());
	return at === -1 ? null : [at, at + query.length];
}

/** The rows of every live thread and every saved session, a live thread and its saved session one row. */
function rowsOf(entries, listing, groups, current) {
	const listed = [];
	const byHandle = new Map();
	for (const group of Array.isArray(listing?.groups) ? listing.groups : []) {
		for (const session of Array.isArray(group?.sessions) ? group.sessions : []) {
			if (typeof session?.handle !== "string" || byHandle.has(session.handle)) continue;
			byHandle.set(session.handle, session);
			listed.push(session);
		}
	}
	const joined = new Set();
	const rows = [];
	for (const entry of entries) {
		const saved = (typeof entry.session === "string" ? byHandle.get(entry.session) : undefined) ?? listed.find((session) => session.thread?.id === entry.id);
		if (saved !== undefined) joined.add(saved.handle);
		// A thread the server says has no title yet is a new session; one whose title is empty takes its saved session's.
		const title = entry.title === null ? NEW_SESSION : typeof entry.title === "string" && entry.title !== "" ? entry.title : typeof saved?.title === "string" && saved.title !== "" ? saved.title : "Session sans titre";
		rows.push({ key: `t:${entry.id}`, live: true, thread: entry.id, name: nameOf(entry), session: typeof entry.session === "string" ? entry.session : (saved?.handle ?? null), title, folder: folderOf(groups, entry.folder), state: stateOf(entry), words: wordsOf(entry), exitSeen: entry.exitSeen === true, when: finite(entry.lastActivity), pinned: saved?.pinned === true, current: entry.id === current, saved: saved ?? null, listed: saved !== undefined, match: null });
	}
	for (const session of listed) {
		if (joined.has(session.handle)) continue;
		const title = typeof session.title === "string" && session.title !== "" ? session.title : "Session sans titre";
		rows.push({ key: `s:${session.handle}`, live: false, thread: null, name: null, session: session.handle, title, folder: folderOf(groups, session.folder), state: null, words: null, exitSeen: false, when: finite(session.modified), pinned: session.pinned === true, current: false, saved: session, listed: true, match: null });
	}
	return rows;
}

/** What a folded group says it holds that matters: questions, stopped and not seen, ended and not seen, running. */
function summaryOf(rows) {
	const count = (test) => rows.filter((row) => row.live && test(row)).length;
	const kinds = [
		["question", count((row) => row.state === "question"), "question", "questions"],
		["stopped", count((row) => row.state === "stopped" && !row.exitSeen), "arrêtée", "arrêtées"],
		["done", count((row) => row.state === "done"), "finie, non vue", "finies, non vues"],
		["running", count((row) => row.state === "running"), "en cours", "en cours"],
	];
	return kinds.filter(([, n]) => n > 0).map(([kind, n, one, many]) => ({ kind, count: n, text: plural(n, one, many) }));
}

/** What the server says it did not read of a group, beyond what « Afficher N de plus » covers. */
function notesOf(group) {
	const isCount = (value) => Number.isSafeInteger(value) && value > 0;
	const notes = [];
	if (isCount(group?.unread) && group.unread > (group.more ?? 0)) notes.push(`${grouped(group.unread)} fichier(s) non lu(s), plus ancien(s) ou au-delà du temps d’une lecture : cherchez par titre pour remonter plus loin.`);
	if (isCount(group?.ignored)) notes.push(`${grouped(group.ignored)} fichier(s) ignoré(s) : ni session lisible de ce dossier, ni fichier ordinaire.`);
	if (isCount(group?.unlooked)) notes.push(`${grouped(group.unlooked)} entrée(s) du dossier non examinée(s), récentes ou non : le dossier en tient plus que le serveur n’en regarde.`);
	if (isCount(group?.unsure)) notes.push(`${grouped(group.unsure)} session(s) longue(s) dont le titre n’est peut-être pas le dernier nom donné : le serveur n’a pas lu le milieu de leur fichier.`);
	return notes;
}

/**
 * The whole panel as data. `folders` is the `folders` answer or record, `threads` the attention
 * stream's entries (a Map or a list), `sessions` the `/api/sessions` answer (or nothing yet);
 * `view` "folders" or "chrono"; `filter` the kinds of `FILTERS` that are on; `current` the thread
 * on screen; `shown` how many saved sessions a group shows, by its id, once « Afficher N de plus »
 * asked for more; `now` the page's clock.
 */
export function panel({ folders, threads = [], sessions = null, view = "folders", filter = [], current = null, shown = {}, now = Date.now() }) {
	const entries = entriesOf(threads);
	const home = typeof folders?.home === "string" ? folders.home : null;
	const known = groupsOf(folders);
	const all = rowsOf(entries, sessions, known, current);
	const kinds = new Set(filter.filter((kind) => KINDS.includes(kind)));
	const filtering = kinds.size > 0;
	const searched = sessions?.searched !== null && typeof sessions?.searched === "object" ? sessions.searched : null;
	const query = searched === null ? "" : String(searched.query ?? "");
	const chrono = view === "chrono";

	// A search shows what the server found, and the live threads whose title or folder holds the query.
	const hit = (row) => row.listed || (query !== "" && (row.title.toLowerCase().includes(query.toLowerCase()) || row.folder.label.toLowerCase().includes(query.toLowerCase())));
	const kept = all
		.filter((row) => searched === null || hit(row))
		.filter((row) => !filtering || kinds.has(filterKindOf(row)))
		.map((row) => (searched === null ? row : { ...row, match: matchOf(row.title, query) }));

	// A row of a folder the record does not name keeps a group of its own, before « Sans dossier »: nothing is lost.
	const unknown = [...new Set(all.map((row) => row.folder.id).filter((id) => !known.some((group) => group.id === id)))].sort().map((id) => ({ id, label: UNKNOWN_FOLDER, private: false, pinned: false }));
	const ordered = [...known.filter((group) => group.private !== true), ...unknown, ...known.filter((group) => group.private === true)];
	const clashes = clashesOf(known);
	const listing = new Map((Array.isArray(sessions?.groups) ? sessions.groups : []).map((group) => [group?.folder, group]));
	const skipped = new Set(Array.isArray(sessions?.skipped) ? sessions.skipped : []);

	// « Épinglées » holds the pinned sessions in the view by folder; a search and the chronological view keep them in place.
	const pinnedApart = !chrono && searched === null;
	const pinned = pinnedApart ? kept.filter((row) => row.pinned).sort(newestFirst) : [];

	const groups = [];
	let hidden = [];
	for (const group of ordered) {
		const head = headOf(group, home, clashes);
		const own = kept.filter((row) => row.folder.id === group.id);
		const listedGroup = listing.get(group.id);
		const live = own.filter((row) => row.live && !(pinnedApart && row.pinned)).sort(newestFirst);
		const saved = own.filter((row) => !row.live && !(pinnedApart && row.pinned)).sort(newestFirst);
		const limit = Number.isSafeInteger(shown[group.id]) && shown[group.id] > PER_GROUP ? shown[group.id] : PER_GROUP;
		const shownSaved = saved.slice(0, limit);
		const more = filtering ? 0 : (Number.isSafeInteger(listedGroup?.more) && listedGroup.more > 0 ? listedGroup.more : 0) + saved.length - shownSaved.length;
		const pinnedAbove = pinned.filter((row) => row.folder.id === group.id).length;
		const narrowed = filtering || searched !== null;
		if (narrowed && own.length === 0) { hidden.push(head); continue; }
		const folded = head.folded && !narrowed;
		const isSkipped = skipped.has(group.id);
		const rows = [...live, ...shownSaved];
		const empty = !narrowed && !isSkipped && rows.length === 0 && more === 0 && pinnedAbove === 0;
		groups.push({
			...head,
			folded,
			rows: folded ? [] : rows,
			summary: folded ? summaryOf(rows) : [],
			count: rows.length + more,
			more,
			moreText: more > 0 ? `Afficher ${grouped(more)} de plus` : "",
			pinnedAbove,
			pinnedText: pinnedAbove === 0 ? "" : `+ ${plural(pinnedAbove, "épinglée", "épinglées")} plus haut`,
			skipped: isSkipped,
			skippedText: isSkipped ? SKIPPED_GROUP : "",
			empty,
			emptyText: empty ? EMPTY_GROUP : "",
			notes: notesOf(listedGroup),
		});
	}
	if (chrono) hidden = [];

	const days = chrono ? DAYS.map((day) => ({ day, label: DAY_LABELS[day], rows: kept.filter((row) => dayOf(row.when === null ? undefined : new Date(row.when), new Date(now)) === day).sort(newestFirst) })).filter((day) => day.rows.length > 0) : [];

	const counted = (kind) => all.filter((row) => filterKindOf(row) === kind).length;
	const groupsWithHits = chrono ? new Set(kept.map((row) => row.folder.id)).size : groups.length;
	const draft = draftOf(folders, entries.find((entry) => entry.id === current)?.folder ?? null);
	return {
		view: chrono ? "chrono" : "folders",
		triage: triage(entries, folders, current),
		pinned,
		groups: chrono ? [] : groups,
		days,
		chips: FILTERS.map(([kind, words]) => ({ kind, words, count: counted(kind), on: kinds.has(kind) })),
		filter: filtering ? {
			kinds: FILTERS.filter(([kind]) => kinds.has(kind)).map(([, words]) => words),
			hidden: hidden.length,
			hiddenLabels: hidden.map((head) => head.label),
			hiddenText: hidden.length === 0 ? "" : `${plural(hidden.length, "dossier", "dossiers")} sans session de ce filtre`,
		} : null,
		search: searched === null ? null : {
			query,
			found: kept.length,
			folders: groupsWithHits,
			text: kept.length === 0 ? `Aucune session ne correspond à « ${query} ».` : `${plural(kept.length, "session", "sessions")} dans ${plural(groupsWithHits, "dossier", "dossiers")}, sur les titres${searched.folderNames === true ? " et les noms de dossiers" : ""}`,
			counted: `${plural(finite(searched.titles) ?? 0, "cherchée", "cherchées")}${finite(searched.notSearched) > 0 ? `, ${grouped(searched.notSearched)} non cherchée${searched.notSearched === 1 ? "" : "s"}` : ""}`,
		},
		firstRun: known.every((group) => group.private === true) && (folders?.proposals ?? []).length === 0 && (folders?.migration ?? null) === null && all.length === 0,
		draft,
		proposals: (Array.isArray(folders?.proposals) ? folders.proposals : []).map((proposal) => ({ ...proposal, where: whereOf(proposal.path, home) })),
		migration: folders?.migration === null || typeof folders?.migration !== "object" ? null : { ...folders.migration, folders: (folders.migration.folders ?? []).map((folder) => ({ ...folder, where: whereOf(folder.path, home) })) },
		notice: Array.isArray(folders?.notice) && folders.notice.length > 0 ? folders.notice.map(said).join(" ") : null,
	};
}

/** What the bar says of a draft's folder the page has no record of yet: the server checks it at the first send. */
export const UNKNOWN_DRAFT = "Travaillera dans un dossier que la page ne connaît pas encore : le serveur le vérifie à l’envoi.";

/**
 * The folder a new session's draft starts in, as `/api/new` takes it: the folder given (the
 * current one, or the one whose « + » was pressed), kept even when the page has no record of it
 * yet; with none given, the folder the server started in while it is no group yet, else the folder
 * used last, else « Sans dossier ». With what the bar says of it.
 */
export function draftOf(folders, folder) {
	const groups = groupsOf(folders);
	const home = typeof folders?.home === "string" ? folders.home : null;
	const privately = { choice: { private: true }, label: privateLabel(), where: null, works: "Travaillera dans un dossier privé, créé à l’envoi" };
	const added = (group) => ({ choice: { folder: group.id }, label: group.label, where: whereOf(group.path, home), works: `Travaillera dans ${whereOf(group.path, home)}` });
	const chosen = groups.find((group) => group.id === folder);
	if (chosen !== undefined) return chosen.private === true ? privately : added(chosen);
	if (folder === "private") return privately;
	if (typeof folder === "string" && folder !== "") return { choice: { folder }, label: UNKNOWN_FOLDER, where: null, works: UNKNOWN_DRAFT };
	const start = folders?.start;
	if (start !== null && typeof start === "object" && typeof start.path === "string") return { choice: { path: start.path }, label: start.label, where: whereOf(start.path, home), works: `Travaillera dans ${whereOf(start.path, home)}` };
	const recent = groups.filter((group) => group.private !== true && finite(group.lastUsed) !== null).sort((a, b) => b.lastUsed - a.lastUsed || compareGroups(a, b))[0];
	return recent === undefined ? privately : added(recent);
}
