// The changes of the selected thread: the one a permission question asks to approve, drawn as a
// diff of its lines in the question, and the changes of the session, from the results of its
// edits and writes.
//
// The permission extension publishes the change it asks about beside its question, over RPC, as
// a widget of a key no model writes, with an identifier drawn for that question alone, which the
// question's title ends with (extensions/shared/change.ts, read here at the URL the server serves
// it at). The page draws a diff for the question marked with that identifier, without its mark,
// and any other question as its text: one a model writes in the shape of a change, or with a mark
// of its own, is never drawn as one. A change of more than MAX_DIFF_ROWS lines is drawn as the
// question's text, which holds it whole: nothing is approved that was not on screen.
//
// The changes of the session come from what pi says of each edit it ran, the diff it computed on
// the arguments it prepared (`details.diff` of the result), never from the model's arguments; a
// write gives none, and is said by the lines its call wrote. An edit's file is the one pi names
// in the patch of the same result (`details.patch`); a write's, and its lines, are the call's,
// which pi's write result says nothing of. They are grouped by file, the file changed last
// first, each file's changes the newest first. A record of pi's too long for the page, and the
// records a snapshot left out, may have held a change: the view says so rather than stay
// silent. The block of a diff is made once, and held while its change is drawn in the view
// alone.
import { CHANGE_KEY, changeIn, markOf } from "../../extensions/shared/change.ts";
import { grouped, headOf, MAX_CHANGES, MAX_DIFF_ROWS, MAX_CALL_FILES, MAX_VIEW_CHARS, MAX_VIEW_ROWS, MESSAGE_LIMIT, PATCH_HEADERS } from "/bounds.js";
import { changesAre } from "/atelier.js";
import { $, make, set } from "/dom.js";
import { putCode, putText } from "/text.js";

/** The sign of each kind of row of a question's diff, written in front of its text. */
const SIGNS = Object.freeze({ same: " ", del: "-", add: "+" });

/** The change published for the question of the selected thread, as changeIn reads it; none when nothing is published. */
let change;

/** Whether a widget a record sets or takes away is the change the permission extension publishes. */
export function isChange(record) { return record?.method === "setWidget" && record.widgetKey === CHANGE_KEY; }

/** The change published beside the question, from the lines of its widget or the thread's state; anything else, or nothing, is none. */
export function changeIs(lines) { change = changeIn(lines); }

/** The title of a question without its mark, when the change published is this question's own (the same identifier); none otherwise. */
function ownTitle(request) {
	const marked = markOf(request?.title);
	return change !== undefined && marked !== undefined && marked.id === change.id ? marked.title : undefined;
}

/** The rows of one replacement: the lines both texts begin and end with as they are, the others taken out then put in. */
function replaced({ oldText, newText }) {
	const before = oldText.split("\n");
	const after = newText.split("\n");
	let start = 0;
	while (start < before.length && start < after.length && before[start] === after[start]) start++;
	let end = 0;
	while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
	return [
		...before.slice(0, start).map((text) => ["same", text]),
		...before.slice(start, before.length - end).map((text) => ["del", text]),
		...after.slice(start, after.length - end).map((text) => ["add", text]),
		...before.slice(before.length - end).map((text) => ["same", text]),
	];
}

/**
 * The lines a change published for a question adds and takes out, for the question's head; none
 * when no change is published for it.
 */
export function changeDelta(request) {
	if (ownTitle(request) === undefined) return undefined;
	const parts = change.tool === "edit" ? change.edits.map(replaced) : [change.content.split("\n").map((text) => ["add", text])];
	let plus = 0;
	let minus = 0;
	for (const part of parts) for (const [kind] of part) { if (kind === "add") plus++; else if (kind === "del") minus++; }
	return { tool: change.tool, path: change.path, plus, minus };
}

/** An empty block of a diff, drawn as code: the question fills it with its rows, the view with pi's own. */
function diffBlock() { return make("pre", { class: "diff literal" }); }

/** The lines of a text, as an editor counts them: none for an empty text, a last line break ending its line. */
function linesOf(text) {
	if (text === "") return 0;
	let count = 0;
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count++;
	return text.endsWith("\n") ? count : count + 1;
}

/**
 * What a question says: when the change published is this question's own (the same identifier),
 * the reason and the call, the change as a diff of its lines, and a rule offered in full;
 * otherwise its text, and for a change of more than MAX_DIFF_ROWS lines its text without its mark.
 */
export function questionText(request) {
	const own = ownTitle(request);
	if (own === undefined) return [make("h3", {}, request.title)];
	const title = make("h3", {}, own);
	// A write's content is all new: pi's write gives no diff, and the page reads no file.
	const parts = change.tool === "edit" ? change.edits.map(replaced) : [change.content.split("\n").map((text) => ["add", text])];
	const rows = parts.reduce((sum, part) => sum + part.length, 0);
	if (rows > MAX_DIFF_ROWS) return [title, make("p", { class: "note" }, `Changement de ${grouped(rows)} lignes, trop long pour être présenté ligne à ligne : il figure en entier dans le texte de la question.`)];
	const elements = [make("h3", {}, change.head)];
	// The replacements, whole, each in a block of its own: a row a line, its sign in front of it and its number beside it (the style counts the lines of each text).
	const well = make("div", { class: "diffs" });
	parts.forEach((part, index) => {
		const block = make("div", { class: "diffblock" });
		if (change.tool === "write") block.append(make("p", { class: "note rh" }, `Contenu écrit, ${grouped(linesOf(change.content))} ligne(s) :`));
		else if (parts.length > 1) block.append(make("p", { class: "note rh" }, `Remplacement ${index + 1} sur ${parts.length} :`));
		const rows = diffBlock();
		// A row is code: a tab stays a tab, drawn as indentation; every other such character is spelled out.
		for (const [kind, text] of part) rows.append(putCode(make("span", { class: kind }), `${SIGNS[kind]} ${text}`));
		block.append(rows);
		well.append(block);
	});
	elements.push(well);
	if (change.foot !== "") elements.push(make("p", { class: "rule" }, change.foot.replace(/^\n+/, "")));
	return elements;
}

/** The changes of the session, the oldest first; each its tool, its file and who names it, and its diff or its lines. */
const changes = [];
/** The changes of the session no longer held. */
let dropped = 0;
/** Records of pi's too long for the page, which may have held a change: none of them was read. */
let unread = 0;
/** Whether the snapshot the transcript was drawn from left out its oldest records, and the changes they held. */
let older = false;
/** The file of each call of an edit or a write, and the lines a write writes, by the id of the call. */
const calls = new Map();
let scheduled = false;

/** A tool call of the thread, as its assistant message names it: an edit's or a write's file, and the lines a write writes. */
export function called(id, tool, args) {
	if (typeof id !== "string" || (tool !== "edit" && tool !== "write") || typeof args?.path !== "string") return;
	calls.delete(id);
	calls.set(id, { path: args.path, lines: tool === "write" && typeof args.content === "string" ? linesOf(args.content) : undefined });
	if (calls.size > MAX_CALL_FILES) calls.delete(calls.keys().next().value);
}

/**
 * The file pi names in the patch it made for an edit's result (`details.patch`): the text its two
 * header lines (`--- ` and `+++ `) both give, a line break in it included; none otherwise.
 */
function patchedFile(patch) {
	if (typeof patch !== "string" || !patch.startsWith("--- ")) return undefined;
	for (let at = patch.indexOf("\n+++ ", 4); at !== -1 && at <= PATCH_HEADERS; at = patch.indexOf("\n+++ ", at + 1)) {
		const path = patch.slice(4, at);
		const after = at + 5 + path.length;
		if (patch.startsWith(path, at + 5) && (after === patch.length || patch[after] === "\n")) return path;
	}
	return undefined;
}

/** How many lines a diff holds. */
function rowsOf(text) {
	let count = 1;
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count++;
	return count;
}

/**
 * A tool's result message: an edit's diff, as pi computed it, or a write, joins the changes of the
 * session. A call that failed changed nothing. An edit's file is the one pi names in the patch of
 * the same result; a write's, and its lines, are the call's, which pi's write result says nothing of.
 */
export function changed(message) {
	if (message?.isError === true || (message?.toolName !== "edit" && message?.toolName !== "write")) return;
	const diff = message.details?.diff;
	if (message.toolName === "edit" && typeof diff !== "string") return;
	const call = calls.get(message.toolCallId);
	const patched = message.toolName === "edit" ? patchedFile(message.details.patch) : undefined;
	const path = patched ?? call?.path;
	const shown = message.toolName === "edit" ? headOf(diff, MESSAGE_LIMIT) : undefined;
	changes.push({ tool: message.toolName, path, byCall: patched === undefined && path !== undefined, diff: shown, rows: shown && rowsOf(shown.text), lines: call?.lines });
	if (changes.length > MAX_CHANGES) { changes.shift(); dropped++; }
	schedule();
}

/** A record of pi's too long for the page was passed over: a change it held is not listed, and the view says so. */
export function changeUnread() { unread++; schedule(); }

/** The transcript is drawn from a snapshot that left out its oldest records: the view says that the changes they held are not listed. */
export function changesFromRecent() { older = true; schedule(); }

function schedule() { if (!scheduled) { scheduled = true; setTimeout(drawChanges, 0); } }

/** The lines an entry adds and takes out: an edit's by the signs of pi's diff, a write's by the lines its call wrote. */
function deltaOfDiff(entry) {
	if (entry.tool === "write") return { plus: entry.lines ?? 0, minus: 0 };
	let plus = 0;
	let minus = 0;
	for (const line of entry.diff.text.split("\n")) {
		if (line.startsWith("+++") || line.startsWith("---")) continue;
		if (line.startsWith("+")) plus++; else if (line.startsWith("-")) minus++;
	}
	return { plus, minus };
}

/** The fold of each file of the view, by its path. */
const folds = new Map();

/** A note of the view. */
const note = (text) => make("p", { class: "note" }, text);

/**
 * One change of a file, as the view draws it, its block made once; `room` is what is left of the
 * rows (MAX_VIEW_ROWS) and of the characters (MAX_VIEW_CHARS) the view draws of its diffs together.
 */
function drawnChange(entry, room) {
	const named = entry.byCall ? " Fichier selon les arguments de l’appel." : "";
	if (entry.tool === "write") return { elements: [note(`${entry.lines === undefined ? "Fichier écrit." : `${grouped(entry.lines)} ligne(s) écrite(s).`}${named}`)], rows: 0, characters: 0 };
	const characters = entry.diff.text.length;
	if (entry.rows > room.rows || characters > room.characters) {
		// Said and not drawn: a block an earlier view drew for it is let go with that view.
		entry.drawn = undefined;
		return { elements: [note(`Différence de ${grouped(entry.rows)} lignes et ${grouped(characters)} caractères, non affichée : la vue en montre ${grouped(MAX_VIEW_ROWS)} lignes et ${grouped(MAX_VIEW_CHARS)} caractères au plus.${named}`)], rows: 0, characters: 0 };
	}
	if (entry.drawn === undefined) {
		const block = diffBlock();
		// What pi did, read and no longer approved: drawn as code, its tabs kept.
		for (const line of entry.diff.text.split("\n")) block.append(putCode(make("span", { class: line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "same" }), line));
		entry.drawn = [block];
		if (entry.diff.cut) entry.drawn.push(note(`Différence coupée à ${grouped(MESSAGE_LIMIT)} caractères.`));
		if (named !== "") entry.drawn.unshift(note(named.trim()));
	}
	return { elements: entry.drawn, rows: entry.rows, characters };
}

/**
 * Draws the view of the session's changes: each file the page knows of, the one changed last
 * first, its changes the newest first. The block of a diff is made once, and moved as changes come.
 */
function drawChanges() {
	scheduled = false;
	const section = $("changes");
	const shown = changes.length > 0 || unread > 0;
	set(section, "hidden", !shown);
	if (!shown) { section.replaceChildren(); changesAre({ files: 0, plus: 0, minus: 0 }); return; }
	const files = new Map();
	for (let index = changes.length - 1; index >= 0; index--) {
		const entry = changes[index];
		if (!files.has(entry.path)) files.set(entry.path, []);
		files.get(entry.path).push(entry);
	}
	const body = [make("p", { class: "pnote" }, `${grouped(changes.length + dropped)} modification(s) de ${grouped(files.size)} fichier(s), la plus récente en tête.`)];
	body.push(note("D’après ce que pi a fait : pour une édition, le fichier et la différence qu’il a calculés ; pour une écriture, dont pi ne dit rien de plus, le fichier et les lignes que l’appel donne."));
	if (dropped > 0) body.push(note(`${grouped(dropped)} modification(s) plus ancienne(s), non affichée(s).`));
	if (older) body.push(note("Seuls les messages récents sont conservés : les modifications des plus anciens ne sont pas listées."));
	if (unread > 0) body.push(note(`${grouped(unread)} enregistrement(s) de pi trop long(s) pour cette page, non lu(s) : une modification qu’il(s) porterai(en)t n’est pas listée.`));
	const room = { rows: MAX_VIEW_ROWS, characters: MAX_VIEW_CHARS };
	let plus = 0;
	let minus = 0;
	for (const [path, entries] of files) {
		// A file is a row that says its path and the lines its edits added and took out, its diffs under its fold.
		const delta = entries.reduce((sum, entry) => { const counted = deltaOfDiff(entry); return { plus: sum.plus + counted.plus, minus: sum.minus + counted.minus }; }, { plus: 0, minus: 0 });
		plus += delta.plus;
		minus += delta.minus;
		// Made once for its file, so that a change that comes leaves it open or closed, and draws its row's count alone anew.
		let fold = folds.get(path);
		if (fold === undefined) {
			const row = make("summary");
			const counted = make("span", { class: "delta" });
			row.append(make("span", { class: "path literal" }, path ?? "Fichier inconnu : l’appel n’est plus dans cette page."), counted);
			fold = { file: make("details", { class: "file" }), row, counted };
			folds.set(path, fold);
		}
		putText(fold.counted, `+${grouped(delta.plus)} −${grouped(delta.minus)}`);
		const { file } = fold;
		file.replaceChildren(fold.row);
		for (const entry of entries) {
			const drawn = drawnChange(entry, room);
			room.rows -= drawn.rows;
			room.characters -= drawn.characters;
			file.append(...drawn.elements);
		}
		body.push(file);
	}
	for (const path of folds.keys()) if (!files.has(path)) folds.delete(path);
	section.replaceChildren(...body);
	changesAre({ files: files.size, plus, minus });
}

/** The transcript is drawn anew: the changes drawn before, and the calls they name, are gone. */
export function forgetChanges() {
	changes.length = 0;
	dropped = 0;
	unread = 0;
	older = false;
	calls.clear();
	folds.clear();
	scheduled = false;
	drawChanges();
}

/** How many drawn blocks the page holds, for the test of the bound they are held under. */
export function drawnHeld() { return changes.reduce((count, entry) => count + (entry.drawn !== undefined ? 1 : 0), 0); }
/** How many changes the view lists, for the tests of its bounds. */
export function changeCount() { return changes.length; }
