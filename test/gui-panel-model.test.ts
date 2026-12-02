/**
 * The panel's model of the sessions (gui/page/listing.js and gui/page/triage.js), fed the examples
 * of the contract (test/fixtures/gui-l9a-api.ts): « À traiter » and its order, what leaves it, the
 * groups and their order, the pinned sessions, a live thread joined to its saved session, five
 * saved sessions a group, folded groups, the chronological view, the filter and the search. Where
 * an order is claimed, the input is given in both orders.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DAYS, dayOf, draftOf, EMPTY_GROUP, follow, panel, PER_GROUP, SKIPPED_GROUP, whenText, whereOf } from "../gui/page/listing.js";
import { type Entry, nextOf, stateOf, triage, wordsOf } from "../gui/page/triage.js";
import { attention, folders, sessions, threads } from "./fixtures/gui-l9a-api.ts";

const A = folders.folders[0].id;
const B = folders.folders[1].id;
const C = folders.folders[2].id;
const at = (attention[2] as { lastActivity: number }).lastActivity;
const minute = 60_000;
const entry = (index: number, change: Partial<Record<keyof Entry, unknown>> = {}) => ({ ...threads[index], ...change }) as Entry;
const reversed = <T>(list: readonly T[]): T[] => [...list].reverse();
const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);
const keys = (rows: readonly { key: string }[]) => rows.map((row) => row.key);
/** The folders with each added folder changed as given, by its id. */
const foldersWith = (changes: Record<string, Record<string, unknown>>, extra: object[] = []) => ({ ...folders, folders: [...folders.folders.map((folder) => ({ ...folder, ...(changes[folder.id] ?? {}) })), ...extra] }) as unknown as typeof folders;
const listed = (handle: string, folder: string, modified: number, change: Record<string, unknown> = {}) => ({ handle, title: `Session ${handle}`, named: true, modified, created: null, folder, pinned: false, ...change });
const group = (folder: string, list: object[], more = 0) => ({ folder, sessions: list, more, unread: more, ignored: 0, unlooked: 0, unsure: 0 });

describe("« À traiter »", () => {
	it("names a thread by the server's said text, and a thread the server says has no title yet a new session, in the card as in the panel", () => {
		// In « Sans dossier », a group the contract does not fold.
		const untitled = entry(5, { input: true, folder: "private" });
		const card = triage([entry(0), untitled], folders);
		assert.deepEqual(card.rows.map((row) => [row.id, row.name, row.title]).sort(), [["t1", "Fil 1", "Cartes par type d’outil"], ["t6", "Fil 6", "Nouvelle session"]]);
		const rows = panel({ folders, threads: [untitled], sessions, now: at }).groups.flatMap((each) => each.rows).filter((row) => row.thread === "t6");
		assert.deepEqual(rows.map((row) => [row.name, row.title]), [["Fil 6", "Nouvelle session"]]);
	});
	it("orders the questions, then the stopped not seen, then the ended not seen, each the longest waiting first, whatever the order of the entries", () => {
		// Two ended runs: the one that ended first waits longest, whatever its last activity says.
		const ended = [entry(3, { id: "t8", endedAt: at - 20 * minute, lastActivity: at - minute }), entry(3, { id: "t9", endedAt: at - 30 * minute, lastActivity: at - 40 * minute })];
		const stopped = entry(2, { id: "t10", lastActivity: at - 30 * minute });
		const all = [...threads, ...ended, stopped];
		for (const given of [all, reversed(all)]) {
			const card = triage(given, folders);
			assert.deepEqual(ids(card.rows), ["t1", "t2", "t10", "t3", "t9", "t8", "t4"]);
			assert.deepEqual(card.rows.map((row) => row.kind), ["question", "question", "stopped", "stopped", "done", "done", "done"]);
		}
	});

	it("names each row's folder and its state, and counts what runs with the labels of its folders in the panel's order", () => {
		for (const given of [threads, reversed(threads)]) {
			const card = triage(given, folders, "t2");
			assert.deepEqual(card.rows.map((row) => [row.id, row.folder.label, row.words, row.current]), [
				["t1", "sepia", "question en attente", false],
				["t2", "Sans dossier", "question en attente", true],
				["t3", "iterion", "arrêté (code 1)", false],
				["t4", "sepia", "fini, non vu", false],
			]);
			assert.equal(card.running.count, 2);
			assert.equal(card.running.text, "2 en cours — sepia, iterion");
			assert.deepEqual(card.running.filter, ["running"]);
		}
		assert.deepEqual(triage([], folders).running, { count: 0, labels: [], text: "", filter: ["running"] });
	});

	it("lets a row go when its cause goes: the question answered, the run seen, the stopped thread seen or ended; a running thread never enters", () => {
		let state = follow({ threads: new Map(), folders }, attention[0]);
		assert.deepEqual(ids(triage(state.threads, state.folders).rows), ["t1", "t2", "t3", "t4"]);
		// The question of t1 answered: it runs on, and is counted, not listed.
		state = follow(state, { type: "thread", thread: entry(0, { input: false }) });
		assert.deepEqual(ids(triage(state.threads, state.folders).rows), ["t2", "t3", "t4"]);
		assert.equal(triage(state.threads, state.folders).running.count, 3);
		// The ended run of t4 shown on a page: the server clears `done`.
		state = follow(state, attention[1]);
		assert.deepEqual(ids(triage(state.threads, state.folders).rows), ["t2", "t3"]);
		// The stopped t3 shown: `exitSeen`. Its row goes, the thread stays live, stopped.
		state = follow(state, { type: "thread", thread: entry(2, { exitSeen: true }) });
		assert.deepEqual(ids(triage(state.threads, state.folders).rows), ["t2"]);
		assert.equal(stateOf(state.threads.get("t3")!), "stopped");
		// A stopped thread ended before it was seen goes with its entry.
		state = follow(follow(state, { type: "thread", thread: entry(2) }), attention[4]);
		assert.deepEqual(ids(triage(state.threads, state.folders).rows), ["t2"]);
		// A thread at work enters for nothing it does: an entry has no field for a failed tool call.
		assert.deepEqual(ids(triage([entry(4), entry(5)], folders).rows), []);
	});

	it("steps to the next and the previous row round the card, from the first or the last when the thread on screen is not on it", () => {
		const rows = triage(threads, folders).rows;
		assert.equal(nextOf(rows, "t1", 1), "t2");
		assert.equal(nextOf(rows, "t4", 1), "t1");
		assert.equal(nextOf(rows, "t1", -1), "t4");
		assert.equal(nextOf(rows, "t3", -1), "t2");
		assert.equal(nextOf(rows, "t5", 1), "t1");
		assert.equal(nextOf(rows, null, -1), "t4");
		assert.equal(nextOf([], "t1", 1), undefined);
	});

	it("says a stopped thread's status or signal, and nothing the server sends in their place", () => {
		assert.equal(wordsOf(entry(2, { code: null, signal: "SIGKILL" })), "arrêté (signal SIGKILL)");
		assert.equal(wordsOf(entry(2, { code: null, signal: "<b>x</b>" })), "arrêté");
		assert.equal(wordsOf(entry(5, { working: false })), "ouvert");
	});
});

describe("the groups of the panel", () => {
	it("orders the pinned folders by their order, then the others by last activity, « Sans dossier » last, whatever the order given", () => {
		const changed = foldersWith({ [C]: { pinned: true, order: 0 }, [A]: { order: 1 } });
		// « Sans dossier » pinned, with the newest activity: last all the same.
		const given = { ...changed, private: { ...changed.private, pinned: true, order: 0, lastActivity: at } } as unknown as typeof folders;
		for (const list of [given.folders, reversed(given.folders)]) {
			const model = panel({ folders: { ...given, folders: list } as unknown as typeof folders, threads, sessions, now: at });
			assert.deepEqual(model.groups.map((each) => each.label), ["Notes", "sepia", "iterion", "Sans dossier"]);
		}
		assert.deepEqual(panel({ folders, threads, sessions, now: at }).groups.map((each) => each.label), ["sepia", "iterion", "Notes", "Sans dossier"]);
		// The running line names « Sans dossier » last too, though its activity is newer than iterion's.
		const running = [entry(4, { folder: "private" }), entry(5)];
		for (const list of [running, reversed(running)]) assert.equal(triage(list, folders).running.text, "2 en cours — iterion, Sans dossier");
	});

	it("moves a group where a folder_activity record puts it", () => {
		let state = follow({ threads: new Map(), folders }, attention[0]);
		assert.deepEqual(panel({ ...state, sessions, now: at }).groups.map((each) => each.label), ["sepia", "iterion", "Notes", "Sans dossier"]);
		state = follow(state, { type: "folder_activity", id: C, lastActivity: at });
		assert.deepEqual(panel({ ...state, sessions, now: at }).groups.map((each) => each.label), ["sepia", "Notes", "iterion", "Sans dossier"]);
		// The folders a record names replace them whole; a heartbeat changes nothing.
		assert.equal(follow(state, attention[5]), state);
		assert.deepEqual(follow(state, attention[3]).folders.proposals, []);
	});

	it("shows a pinned session in « Épinglées » alone, naming its folder, its group saying how many are above", () => {
		const both = { ...sessions, groups: [...sessions.groups, group(C, [listed("h20", C, at - 5 * minute, { pinned: true }), listed("h21", C, at - 4 * minute, { pinned: true })])], skipped: [] } as unknown as typeof sessions;
		for (const given of [both, { ...both, groups: reversed(both.groups) }]) {
			const model = panel({ folders, threads, sessions: given, now: at });
			assert.deepEqual(model.pinned.map((row) => [row.key, row.folder.label]), [["s:h21", "Notes"], ["s:h20", "Notes"], ["s:h3", "iterion"]]);
			const rows = model.groups.flatMap((each) => each.rows);
			for (const handle of ["h3", "h20", "h21"]) assert.equal(rows.filter((row) => row.session === handle).length, 0, handle);
			const byLabel = new Map(model.groups.map((each) => [each.label, each]));
			assert.equal(byLabel.get("iterion")!.pinnedText, "+ 1 épinglée plus haut");
			assert.equal(byLabel.get("Notes")!.pinnedText, "+ 2 épinglées plus haut");
			assert.equal(byLabel.get("Notes")!.empty, false);
			assert.equal(byLabel.get("sepia")!.pinnedText, "");
		}
		// A live thread whose session is pinned is in « Épinglées » alone too, live.
		const held = panel({ folders: foldersWith({ [B]: { folded: false } }), threads: [entry(5, { session: "h3" })], sessions, now: at });
		assert.deepEqual(held.pinned.map((row) => [row.key, row.live, row.session]), [["t:t6", true, "h3"]]);
		assert.deepEqual(held.groups.find((each) => each.id === B)!.rows, []);
	});

	it("joins a live thread to its saved session in one row, in its group, by the handle or by the thread the listing names", () => {
		const given = { ...sessions, groups: [
			group(A, [listed("h5", A, at - 30 * minute, { title: "Ancien titre" }), ...sessions.groups[0].sessions]),
			group(B, [...sessions.groups[1].sessions, listed("h99", B, at - 50 * minute, { thread: { id: "t6", name: { code: "thread.name", params: { number: 6 } } } })]),
			sessions.groups[2],
		], } as unknown as typeof sessions;
		for (const list of [threads, reversed(threads)]) {
			const model = panel({ folders: foldersWith({ [B]: { folded: false } }), threads: list, sessions: given, now: at });
			const rows = [...model.pinned, ...model.groups.flatMap((each) => each.rows)];
			assert.deepEqual(rows.filter((row) => row.session === "h5" || row.thread === "t1").map((row) => [row.key, row.title, row.live, row.saved?.handle]), [["t:t1", "Cartes par type d’outil", true, "h5"]]);
			assert.deepEqual(rows.filter((row) => row.thread === "t6" || row.session === "h99").map((row) => [row.key, row.session]), [["t:t6", "h99"]]);
			const sepia = model.groups.find((each) => each.id === A)!;
			// Live rows first, the newest first, then the saved ones.
			assert.deepEqual(keys(sepia.rows), ["t:t1", "t:t4", "t:t5", "s:h1", "s:h2"]);
		}
	});

	it("shows five saved sessions a group, then « Afficher N de plus », and as many as were asked for", () => {
		const seven = Array.from({ length: 7 }, (_, index) => listed(`s${index}`, A, at - (index + 1) * 60 * minute));
		const given = { ...sessions, groups: [group(A, seven, 12), ...sessions.groups.slice(1)] } as unknown as typeof sessions;
		for (const list of [given, { ...given, groups: [{ ...given.groups[0], sessions: reversed(seven) }, ...given.groups.slice(1)] }]) {
			const sepia = panel({ folders, sessions: list as unknown as typeof sessions, now: at }).groups.find((each) => each.id === A)!;
			assert.equal(PER_GROUP, 5);
			assert.deepEqual(keys(sepia.rows), ["s:s0", "s:s1", "s:s2", "s:s3", "s:s4"]);
			assert.equal(sepia.more, 14);
			assert.equal(sepia.moreText, "Afficher 14 de plus");
		}
		const wider = panel({ folders, sessions: given, shown: { [A]: 7 }, now: at }).groups.find((each) => each.id === A)!;
		assert.equal(wider.rows.length, 7);
		assert.equal(wider.moreText, "Afficher 12 de plus");
	});

	it("folds a group into the counts of what matters in it, and unfolds it under a filter that keeps one of its sessions", () => {
		const model = panel({ folders, threads, sessions, now: at });
		const iterion = model.groups.find((each) => each.id === B)!;
		assert.equal(iterion.folded, true);
		assert.deepEqual(iterion.rows, []);
		assert.deepEqual(iterion.summary, [{ kind: "stopped", count: 1, text: "1 arrêtée" }, { kind: "running", count: 1, text: "1 en cours" }]);
		// A stopped thread seen is no longer said, nor a group at rest.
		const seen = panel({ folders, threads: [entry(2, { exitSeen: true }), entry(5), entry(5, { id: "t11" })], sessions, now: at }).groups.find((each) => each.id === B)!;
		assert.deepEqual(seen.summary, [{ kind: "running", count: 2, text: "2 en cours" }]);
		const filtered = panel({ folders, threads, sessions, filter: ["stopped"], now: at }).groups.find((each) => each.id === B)!;
		assert.equal(filtered.folded, false);
		assert.deepEqual(keys(filtered.rows), ["t:t3"]);
	});

	it("says a folder with no session, a folder past the reading budget, and what the server did not read", () => {
		const model = panel({ folders, threads: [], sessions: { ...sessions, groups: [{ ...sessions.groups[0], ignored: 2, unsure: 1 }, ...sessions.groups.slice(1)] } as unknown as typeof sessions, now: at });
		const notes = model.groups.find((each) => each.id === C)!;
		assert.equal(notes.skipped, true);
		assert.equal(notes.skippedText, SKIPPED_GROUP);
		// It names no control the page does not have.
		assert.equal(SKIPPED_GROUP, "Ce dossier n’a pas été lu cette fois : le serveur a lu ce que son temps permettait. La liste se relit d’elle-même : à la fin d’un fil, au changement d’un dossier, à une recherche.");
		assert.equal(notes.empty, false);
		assert.deepEqual(model.groups.find((each) => each.id === A)!.notes.length, 2);
		const empty = panel({ folders, threads: [], sessions: { ...sessions, skipped: [] }, now: at }).groups.find((each) => each.id === C)!;
		assert.deepEqual([empty.empty, empty.emptyText, empty.rows.length], [true, EMPTY_GROUP, 0]);
	});

	it("keeps a row of a folder the record does not name in a group of its own, before « Sans dossier »", () => {
		const model = panel({ folders, threads: [entry(5, { folder: "f_ZZZZZZZZZZZZZZZZZZZZZZ" })], sessions, now: at });
		assert.deepEqual(model.groups.map((each) => each.label), ["sepia", "iterion", "Notes", "Dossier inconnu", "Sans dossier"]);
		assert.equal(triage([entry(5, { folder: "f_ZZZZZZZZZZZZZZZZZZZZZZ" })], folders).running.text, "1 en cours — Dossier inconnu");
	});
});

describe("what a group's head shows", () => {
	it("shows a folder's path only where the label does not say it or two labels clash, the home folder as ~", () => {
		const model = panel({ folders, now: at });
		assert.deepEqual(model.groups.map((each) => [each.label, each.where, each.pathShown]), [
			["sepia", "~/lab/ai/pi-claw", true],
			["iterion", "~/lab/ai/iterion", false],
			["Notes", "~/notes", true],
			["Sans dossier", null, false],
		]);
		const twice = foldersWith({}, [{ ...folders.folders[1], id: "f_DDDDDDDDDDDDDDDDDDDDDD", path: "/srv/Iterion", label: "Iterion", lastActivity: at - 20 * minute }]);
		assert.deepEqual(panel({ folders: twice, now: at }).groups.filter((each) => each.label.toLowerCase() === "iterion").map((each) => [each.where, each.pathShown]), [["~/lab/ai/iterion", true], ["/srv/Iterion", true]]);
		assert.equal(whereOf("/home/jo", "/home/jo"), "~");
		assert.equal(whereOf("/home/jo/", "/home/jo/"), "~");
		assert.equal(whereOf("/home/jose/x", "/home/jo"), "/home/jose/x");
		assert.equal(whereOf("/srv/x", "/"), "/srv/x");
	});

	it("hands every text that comes from someone else on as it came: no markup is made", () => {
		const hostile = "<img src=x onerror=alert(1)>‮\u0007";
		const model = panel({ folders: foldersWith({ [A]: { label: hostile } }), threads: [entry(0, { title: hostile, name: hostile })], sessions, now: at });
		const sepia = model.groups.find((each) => each.id === A)!;
		assert.equal(sepia.label, hostile);
		assert.equal(sepia.rows[0].title, hostile);
		assert.equal(model.triage.rows[0].folder.label, hostile);
	});
});

describe("the views, the filter and the search", () => {
	it("lists every session under the day it last changed in the chronological view, each naming its folder, the pinned in place", () => {
		const now = new Date(2026, 10, 25, 15, 0).getTime();
		const local = (days: number, hours: number) => new Date(2026, 10, 25 - days, hours, 0).getTime();
		const given = { ...sessions, groups: [group(A, [listed("a", A, local(0, 9)), listed("b", A, local(1, 18), { pinned: true })]), group(B, [listed("c", B, local(3, 10)), listed("d", B, local(30, 10)), listed("e", B, local(0, 12))])] } as unknown as typeof sessions;
		for (const list of [given, { ...given, groups: reversed(given.groups) }]) {
			const model = panel({ folders, threads: [entry(5, { lastActivity: local(0, 14) })], sessions: list as unknown as typeof sessions, view: "chrono", now });
			// A day is grouped by its id, and its head says its words.
			assert.deepEqual(model.days.map((day) => [day.day, day.label, keys(day.rows)]), [["today", "Aujourd’hui", ["t:t6", "s:e", "s:a"]], ["yesterday", "Hier", ["s:b"]], ["week", "Cette semaine", ["s:c"]], ["earlier", "Plus tôt", ["s:d"]]]);
			assert.deepEqual(model.days[1].rows.map((row) => [row.folder.label, row.pinned]), [["sepia", true]]);
			assert.deepEqual([model.pinned, model.groups], [[], []]);
		}
		assert.deepEqual([dayOf(undefined), DAYS], ["earlier", ["today", "yesterday", "week", "earlier"]]);
		assert.equal(whenText(local(0, 9), now), "09:00");
		assert.equal(whenText(local(1, 18), now), "hier 18:00");
		assert.equal(whenText(new Date(2026, 10, 3, 8, 0).getTime(), now), "3 nov.");
		assert.equal(whenText(new Date(2025, 10, 3, 8, 0).getTime(), now), "3 nov. 2025");
	});

	it("keeps the union of the kinds a filter holds, hides and counts the folders without one, and leaves « À traiter » whole", () => {
		const whole = panel({ folders, threads, sessions, now: at });
		assert.deepEqual(whole.chips.map((chip) => [chip.kind, chip.count, chip.on]), [["question", 2, false], ["running", 2, false], ["done", 1, false], ["stopped", 1, false]]);
		assert.equal(whole.filter, null);
		const running = panel({ folders, threads, sessions, filter: ["running"], now: at });
		assert.deepEqual(running.groups.map((each) => [each.label, keys(each.rows), each.more]), [["sepia", ["t:t5"], 0], ["iterion", ["t:t6"], 0]]);
		assert.deepEqual(running.filter, { kinds: ["En cours"], hidden: 2, hiddenLabels: ["Notes", "Sans dossier"], hiddenText: "2 dossiers sans session de ce filtre" });
		const union = panel({ folders, threads, sessions, filter: ["question", "running"], now: at });
		assert.deepEqual(union.groups.map((each) => [each.label, keys(each.rows)]), [["sepia", ["t:t1", "t:t5"]], ["iterion", ["t:t6"]], ["Sans dossier", ["t:t2"]]]);
		assert.equal(union.filter!.hiddenText, "1 dossier sans session de ce filtre");
		for (const model of [running, union]) assert.deepEqual(model.triage, whole.triage);
		assert.deepEqual(ids(union.triage.rows), ["t1", "t2", "t3", "t4"]);
	});

	it("groups a search by folder, marks the query in each title, and says what was searched and what was not", () => {
		const searched = { groups: [group(B, [listed("h3", B, at - 60 * minute, { title: "Revue du moteur de workflow", pinned: true })]), group(A, [listed("h1", A, at - 26 * 60 * minute, { title: "La revue du paquet" })]), group("private", [])], skipped: [], searched: { query: "revue", titles: 2000, notSearched: 340, folderNames: true } } as unknown as typeof sessions;
		const live = [...threads, entry(5, { id: "t12", folder: C, title: "Une REVUE de Notes" })];
		for (const list of [live, reversed(live)]) {
			const model = panel({ folders, threads: list, sessions: searched, now: at });
			assert.deepEqual(model.groups.map((each) => [each.label, keys(each.rows), each.rows.map((row) => row.match)]), [["sepia", ["s:h1"], [[3, 8]]], ["iterion", ["s:h3"], [[0, 5]]], ["Notes", ["t:t12"], [[4, 9]]]]);
			assert.deepEqual(model.pinned, []);
			assert.deepEqual(model.search, { query: "revue", found: 3, folders: 3, text: "3 sessions dans 3 dossiers, sur les titres et les noms de dossiers", counted: "2\u202f000 cherchées, 340 non cherchées" });
		}
		const none = panel({ folders, threads, sessions: { groups: [], skipped: [], searched: { query: "zzz", titles: 1, notSearched: 0, folderNames: false } }, now: at });
		assert.deepEqual([none.search!.text, none.search!.counted, none.groups.length], ["Aucune session ne correspond à « zzz ».", "1 cherchée", 0]);
	});

	it("passes the proposals, the old folders found and the notice on as data, with their path as the panel shows it, and says the first run", () => {
		const model = panel({ folders, threads, sessions, now: at });
		assert.deepEqual(model.proposals, [{ ...folders.proposals[0], where: "~/lab/ai/docs" }]);
		assert.deepEqual(model.migration, { folders: [{ ...folders.migration.folders[0], where: "~/lab/old" }], more: 0 });
		assert.equal(model.notice, null);
		assert.equal(model.firstRun, false);
		const first = { ...folders, folders: [], proposals: [], migration: null, start: { path: "/home/jo/lab", label: "lab" } } as unknown as typeof folders;
		assert.equal(panel({ folders: first, now: at }).firstRun, true);
		assert.equal(panel({ folders: first, threads: [entry(1)], now: at }).firstRun, false);
	});

	it("starts a draft in the folder given, else the starting folder while it is no group, else the one used last, else « Sans dossier »", () => {
		assert.deepEqual(draftOf(folders, B), { choice: { folder: B }, label: "iterion", where: "~/lab/ai/iterion", works: "Travaillera dans ~/lab/ai/iterion" });
		assert.deepEqual(draftOf(folders, "private").choice, { private: true });
		// A folder given that the page has no record of yet is kept: the server checks it at the first send.
		assert.deepEqual(draftOf(folders, "f_ZZZZZZZZZZZZZZZZZZZZZZ"), { choice: { folder: "f_ZZZZZZZZZZZZZZZZZZZZZZ" }, label: "Dossier inconnu", where: null, works: "Travaillera dans un dossier que la page ne connaît pas encore : le serveur le vérifie à l’envoi." });
		assert.deepEqual(draftOf(null, "private").choice, { private: true });
		assert.deepEqual(draftOf({ ...folders, start: { path: "/home/jo/lab", label: "lab" } } as unknown as typeof folders, null), { choice: { path: "/home/jo/lab" }, label: "lab", where: "~/lab", works: "Travaillera dans ~/lab" });
		assert.deepEqual(draftOf(folders, null).choice, { folder: A });
		assert.deepEqual(draftOf({ ...folders, folders: [] } as unknown as typeof folders, null), { choice: { private: true }, label: "Sans dossier", where: null, works: "Travaillera dans un dossier privé, créé à l’envoi" });
		assert.deepEqual(panel({ folders, threads, current: "t3", now: at }).draft.choice, { folder: B });
	});
});
