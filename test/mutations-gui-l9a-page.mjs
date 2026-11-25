/** Guards of the page's model of the panel (wave L9-A, lot P1: gui/page/listing.js and gui/page/triage.js), each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
const ORDER = "orders the questions, then the stopped not seen, then the ended not seen, each the longest waiting first, whatever the order of the entries";
const NAMES = "names each row's folder and its state, and counts what runs with the labels of its folders in the panel's order";
const LEAVE = "lets a row go when its cause goes: the question answered, the run seen, the stopped thread seen or ended; a running thread never enters";
const NEXT = "steps to the next and the previous row round the card, from the first or the last when the thread on screen is not on it";
const EXIT = "says a stopped thread's status or signal, and nothing the server sends in their place";
const GROUPS = "orders the pinned folders by their order, then the others by last activity, « Sans dossier » last, whatever the order given";
const ACTIVITY = "moves a group where a folder_activity record puts it";
const PINNED = "shows a pinned session in « Épinglées » alone, naming its folder, its group saying how many are above";
const JOIN = "joins a live thread to its saved session in one row, in its group, by the handle or by the thread the listing names";
const FIVE = "shows five saved sessions a group, then « Afficher N de plus », and as many as were asked for";
const FOLD = "folds a group into the counts of what matters in it, and unfolds it under a filter that keeps one of its sessions";
const EMPTY = "says a folder with no session, a folder past the reading budget, and what the server did not read";
const UNKNOWN = "keeps a row of a folder the record does not name in a group of its own, before « Sans dossier »";
const PATH = "shows a folder's path only where the label does not say it or two labels clash, the home folder as ~";
const CHRONO = "lists every session under the day it last changed in the chronological view, each naming its folder, the pinned in place";
const FILTER = "keeps the union of the kinds a filter holds, hides and counts the folders without one, and leaves « À traiter » whole";
const SEARCH = "groups a search by folder, marks the query in each title, and says what was searched and what was not";
const PASSED = "passes the proposals, the old folders found and the notice on as data, with their path as the panel shows it, and says the first run";
const DRAFT = "starts a draft in the folder given, else the starting folder while it is no group, else the one used last, else « Sans dossier »";
const tests = ["test/gui-panel-model.test.ts"];
const TRIAGE = "gui/page/triage.js";
const LISTING = "gui/page/listing.js";

export const mutations = [
	{ name: "L9-A « À traiter » mixes its kinds", file: TRIAGE, find: "rows.sort((a, b) => TRIAGE.indexOf(a.kind) - TRIAGE.indexOf(b.kind) || ascending(a.since, b.since)", replace: "rows.sort((a, b) => ascending(a.since, b.since)", expect: ORDER, tests },
	{ name: "L9-A « À traiter » puts the newest first", file: TRIAGE, find: "|| ascending(a.since, b.since) || compareText(a.id, b.id));", replace: "|| descending(a.since, b.since) || compareText(a.id, b.id));", expect: ORDER, tests },
	{ name: "L9-A an ended run waits since its last activity", file: TRIAGE, find: "(kind === \"done\" ? (finite(entry.endedAt) ?? finite(entry.lastActivity)) : finite(entry.lastActivity))", replace: "finite(entry.lastActivity)", expect: ORDER, tests },
	{ name: "L9-A a stopped thread seen stays in « À traiter »", file: TRIAGE, find: "if (state === \"stopped\" && entry.exitSeen !== true) return state;", replace: "if (state === \"stopped\") return state;", expect: LEAVE, tests },
	{ name: "L9-A a running thread enters « À traiter »", file: TRIAGE, find: "if (state === \"question\" || state === \"done\") return state;", replace: "if (state === \"question\" || state === \"done\" || state === \"running\") return state;", expect: LEAVE, tests },
	{ name: "L9-A a gone thread stays", file: LISTING, find: "threads.delete(record.id);", replace: "", expect: LEAVE, tests },
	{ name: "L9-A the running line names its folders in the order of the entries", file: TRIAGE, find: "const labels = groups.filter((group) => running.some((entry) => entry.folder === group.id)).map((group) => group.label);", replace: "const labels = [...new Set(running.map((entry) => folderOf(groups, entry.folder).label))].filter((label) => label !== UNKNOWN_FOLDER);", expect: NAMES, tests },
	{ name: "L9-A the next row does not come round the card", file: TRIAGE, find: "return rows[(at + (step > 0 ? 1 : rows.length - 1)) % rows.length].id;", replace: "return rows[at + step]?.id;", expect: NEXT, tests },
	{ name: "L9-A the previous row from outside the card is the first", file: TRIAGE, find: "return rows[step > 0 ? 0 : rows.length - 1].id;", replace: "return rows[0].id;", expect: NEXT, tests },
	{ name: "L9-A a stopped thread says any signal the server sends", file: TRIAGE, find: "/^SIG[A-Z0-9]{1,12}$/.test(entry.signal)", replace: "entry.signal !== \"\"", expect: EXIT, tests },
	{ name: "L9-A « Sans dossier » is ordered like the other groups", file: TRIAGE, find: "if (a.private !== b.private) return a.private ? 1 : -1;", replace: "", expect: GROUPS, tests },
	{ name: "L9-A pinned groups come by activity, not by their order", file: TRIAGE, find: "return (a.pinned ? ascending(finite(a.order), finite(b.order)) : 0)", replace: "return (0)", expect: GROUPS, tests },
	{ name: "L9-A pinned groups do not come first", file: TRIAGE, find: "if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;", replace: "", expect: GROUPS, tests },
	{ name: "L9-A a folder_activity record moves nothing", file: LISTING, find: "return { ...state, folders: withActivity(state.folders, record.id, record.lastActivity) };", replace: "return state;", expect: ACTIVITY, tests },
	{ name: "L9-A a pinned saved session is also in its group", file: LISTING, find: "const saved = own.filter((row) => !row.live && !(pinnedApart && row.pinned)).sort(newestFirst);", replace: "const saved = own.filter((row) => !row.live).sort(newestFirst);", expect: PINNED, tests },
	{ name: "L9-A a pinned live thread is also in its group", file: LISTING, find: "const live = own.filter((row) => row.live && !(pinnedApart && row.pinned)).sort(newestFirst);", replace: "const live = own.filter((row) => row.live).sort(newestFirst);", expect: PINNED, tests },
	{ name: "L9-A a group with pinned sessions above says it has none", file: LISTING, find: "const empty = !narrowed && !isSkipped && rows.length === 0 && more === 0 && pinnedAbove === 0;", replace: "const empty = !narrowed && !isSkipped && rows.length === 0 && more === 0;", expect: PINNED, tests },
	{ name: "L9-A a group past the budget says it has no session", file: LISTING, find: "const empty = !narrowed && !isSkipped && rows.length === 0 && more === 0 && pinnedAbove === 0;", replace: "const empty = !narrowed && rows.length === 0 && more === 0 && pinnedAbove === 0;", expect: EMPTY, tests },
	{ name: "L9-A a live thread is not joined to its saved session", file: LISTING, find: "const saved = (typeof entry.session === \"string\" ? byHandle.get(entry.session) : undefined) ?? listed.find((session) => session.thread?.id === entry.id);", replace: "const saved = undefined;", expect: JOIN, tests },
	{ name: "L9-A a live thread is joined by its handle alone", file: LISTING, find: "?? listed.find((session) => session.thread?.id === entry.id);", replace: ";", expect: JOIN, tests },
	{ name: "L9-A a joined session is also a saved row", file: LISTING, find: "if (saved !== undefined) joined.add(saved.handle);", replace: "", expect: JOIN, tests },
	{ name: "L9-A a group's live rows keep the order of the entries", file: LISTING, find: "const live = own.filter((row) => row.live && !(pinnedApart && row.pinned)).sort(newestFirst);", replace: "const live = own.filter((row) => row.live && !(pinnedApart && row.pinned));", expect: JOIN, tests },
	{ name: "L9-A a group shows every saved session", file: LISTING, find: "const shownSaved = saved.slice(0, limit);", replace: "const shownSaved = saved;", expect: FIVE, tests },
	{ name: "L9-A « Afficher N de plus » leaves out what the group cut", file: LISTING, find: " + saved.length - shownSaved.length;", replace: ";", expect: FIVE, tests },
	{ name: "L9-A a folded group shows its rows", file: LISTING, find: "rows: folded ? [] : rows,", replace: "rows,", expect: FOLD, tests },
	{ name: "L9-A a folded group counts a stopped thread already seen", file: LISTING, find: "count((row) => row.state === \"stopped\" && !row.exitSeen)", replace: "count((row) => row.state === \"stopped\")", expect: FOLD, tests },
	{ name: "L9-A a folded group stays folded under a filter", file: LISTING, find: "const folded = head.folded && !narrowed;", replace: "const folded = head.folded;", expect: FOLD, tests },
	{ name: "L9-A « Sans dossier » comes before the unknown group", file: LISTING, find: "const ordered = [...known.filter((group) => group.private !== true), ...unknown, ...known.filter((group) => group.private === true)];", replace: "const ordered = [...known, ...unknown];", expect: UNKNOWN, tests },
	{ name: "L9-A a folder's path is shown whether it helps or not", file: LISTING, find: "const pathShown = group.label !== lastPartOf(group.path) || clashes.has(String(group.label).toLowerCase());", replace: "const pathShown = true;", expect: PATH, tests },
	{ name: "L9-A two labels that clash hide their paths", file: LISTING, find: "const pathShown = group.label !== lastPartOf(group.path) || clashes.has(String(group.label).toLowerCase());", replace: "const pathShown = group.label !== lastPartOf(group.path);", expect: PATH, tests },
	{ name: "L9-A two labels clash only in the same case", file: LISTING, find: "const label = group.label.toLowerCase();", replace: "const label = group.label;", expect: PATH, tests },
	{ name: "L9-A a folder whose name starts as the home's is under the home", file: LISTING, find: "if (path.startsWith(`${own}/`)) return `~${path.slice(own.length)}`;", replace: "if (path.startsWith(own)) return `~${path.slice(own.length)}`;", expect: PATH, tests },
	{ name: "L9-A the chronological view takes the pinned sessions apart", file: LISTING, find: "const pinnedApart = !chrono && searched === null;", replace: "const pinnedApart = searched === null;", expect: CHRONO, tests },
	{ name: "L9-A a search takes the pinned sessions apart", file: LISTING, find: "const pinnedApart = !chrono && searched === null;", replace: "const pinnedApart = !chrono;", expect: SEARCH, tests },
	{ name: "L9-A a day keeps the order of the listing", file: LISTING, find: "=== day).sort(newestFirst) }))", replace: "=== day) }))", expect: CHRONO, tests },
	{ name: "L9-A the filter narrows « À traiter »", file: LISTING, find: "triage: triage(entries, folders, current),", replace: "triage: triage(filtering ? entries.filter((entry) => kinds.has(stateOf(entry))) : entries, folders, current),", expect: FILTER, tests },
	{ name: "L9-A the filter keeps what every kind holds", file: LISTING, find: ".filter((row) => !filtering || kinds.has(filterKindOf(row)))", replace: ".filter((row) => !filtering || [...kinds].every((kind) => filterKindOf(row) === kind))", expect: FILTER, tests },
	{ name: "L9-A the folders a filter hides are not counted", file: LISTING, find: "if (narrowed && own.length === 0) { hidden.push(head); continue; }", replace: "if (narrowed && own.length === 0) continue;", expect: FILTER, tests },
	{ name: "L9-A a search leaves out the live threads it did not list", file: LISTING, find: "const hit = (row) => row.listed || (", replace: "const hit = (row) => row.listed || false && (", expect: SEARCH, tests },
	{ name: "L9-A a search does not say what it did not search", file: LISTING, find: "${finite(searched.notSearched) > 0 ? `, ${grouped(searched.notSearched)} non cherchée${searched.notSearched === 1 ? \"\" : \"s\"}` : \"\"}", replace: "", expect: SEARCH, tests },
	{ name: "L9-A a proposal's path is not shown as the panel shows paths", file: LISTING, find: "proposals: (Array.isArray(folders?.proposals) ? folders.proposals : []).map((proposal) => ({ ...proposal, where: whereOf(proposal.path, home) })),", replace: "proposals: folders?.proposals ?? [],", expect: PASSED, tests },
	{ name: "L9-A a draft passes over the starting folder", file: LISTING, find: "if (start !== null && typeof start === \"object\" && typeof start.path === \"string\") return", replace: "if (false) return", expect: DRAFT, tests },
];
