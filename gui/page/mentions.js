// The paths the composer offers after an `@`: the ones the selected thread has already shown.
//
// A path is seen in the thread's own records, as the page draws them: the `path` and `file_path`
// arguments of a tool call, as the model wrote them (pi's read, write, edit, grep, find and ls
// name their file or folder by `path`), and the mentions of the user's earlier messages: `@name`,
// or `@"name"` for a name with a blank, as pi's own editor writes them. Nothing is asked of the
// server, nothing of the project is read and no program is started: a path is offered because the
// thread showed it, not because it is there. A name is offered only when every character of it
// shows as itself (showsAsItself), it holds MAX_PATH characters at most and it can be written as
// one mention; the others are counted, and never written. The page keeps MAX_PATHS names, the ones
// seen last, and offers MAX_SHOWN at a time: the one that is what is typed first, then the ones seen
// last. A list drawn does not change under a key: what a key writes is the name drawn as chosen.
import { grouped } from "/bounds.js";
import { button } from "/controls.js";
import { $, make, set } from "/dom.js";
import { messageBlocks, showsAsItself } from "/text.js";

/** The names the page keeps for the thread it draws: the ones seen last. */
export const MAX_PATHS = 500;
/** The names the list offers at a time. */
export const MAX_SHOWN = 12;
/** The characters of a name the page writes as a mention at most: what the kernel takes for a path (PATH_MAX). */
export const MAX_PATH = 4096;
/** The arguments of a tool call that name a path. */
const PATH_ARGUMENTS = Object.freeze(["path", "file_path"]);
/** What ends a mention that is not in quotes. */
const BLANKS = new Set([" ", "\t", "\n"]);
/** What makes pi's own editor write a mention in quotes: a blank of any kind, or a punctuation mark of CJK text (pi-tui's autocompleteSeparatorRegex). */
const QUOTED = /\s|(?=\p{Punctuation})[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script_Extensions=Hangul}\p{Script_Extensions=Bopomofo}]|[，．：；！？（）［］｛｝“”‘’…—]/u;
/** A lone surrogate, which the browser draws as U+FFFD, an unassigned code point, which it draws as a box, and one of private use, which it draws as a box or as a font's icon. */
const NOT_DRAWN = /[\p{Cs}\p{Cn}\p{Co}]/u;

/** What the list says before its choices. */
export const PATH_KEYS = "Chemins déjà vus dans ce fil · ↑ ↓ : choisir · Entrée : insérer, ou envoyer tel quel · Tab : insérer · Échap : fermer";
/** What the list says of its keys when it offers no name. */
export const CLOSE_KEYS = "Échap : fermer · Entrée : envoyer";
/** What the list says when the thread has shown no path. */
export const NO_PATH_SEEN = "Aucun chemin vu dans ce fil : @ propose les chemins que ses appels d’outils ont nommés et ceux que vous avez déjà mentionnés.";
/** Why some of the names seen are not offered. */
export const NOT_OFFERED = "non proposé(s) : la page ne les écrirait pas tels qu’ils sont (caractère invisible, de contrôle, non attribué ou incomplet, nom trop long, guillemet en tête, ou guillemet dans un nom écrit entre guillemets).";

/** The names seen, the one seen last at the end, each with whether it is offered and its text in small letters, which the list is filtered on. */
const names = new Map();
/** The list drawn now: the mention it completes, what it offers and the choice under the keys; none when closed. */
let open;

const startsAMention = (text, at) => at === 0 || BLANKS.has(text[at - 1]);
/** Whether a name is written in quotes, as pi's own editor writes it. */
const quoted = (name) => QUOTED.test(name);

/** Whether a name can be written as one mention that is read back as itself. */
function writable(name) {
	if (name.length > MAX_PATH || !showsAsItself(name)) return false;
	if (NOT_DRAWN.test(name)) return false;
	// A mention in quotes ends at the next quote, and a mention without quotes that starts with one opens quotes.
	return !(name.includes('"') && (quoted(name) || name.startsWith('"')));
}

/** A name the thread showed, kept as the one seen last. A name longer than MAX_PATH is kept cut, and is never offered. */
function note(value) {
	if (typeof value !== "string" || value === "") return;
	const name = value.length > MAX_PATH ? value.slice(0, MAX_PATH + 1) : value;
	names.delete(name);
	names.set(name, { offered: writable(name), folded: name.toLowerCase() });
	if (names.size > MAX_PATHS) names.delete(names.keys().next().value);
}

/** The mention written for a name: `@name`, or `@"name"` when it holds a blank or a punctuation mark of CJK text, as pi's own editor writes it. */
export function mentionOf(name) { return quoted(name) ? `@"${name}"` : `@${name}`; }

/**
 * Each name a text mentions, given to `take` in its order, as the composer reads one: an `@` at the
 * start of the text or after a space, a tab or a line feed, then a name in quotes up to the next
 * quote on its line, or a name up to the next of those. The text is read once: a look for a closing
 * quote stops at the next quote, which no other look passes.
 */
export function mentionsIn(text, take) {
	const whole = String(text ?? "");
	for (let at = 0; at < whole.length; at++) {
		if (whole[at] !== "@" || !startsAMention(whole, at)) continue;
		if (whole[at + 1] === '"') {
			let close = at + 2;
			while (close < whole.length && whole[close] !== '"' && whole[close] !== "\n") close++;
			// No quote closes it on its line: it is no mention, and what follows it is read as the rest of the text.
			if (whole[close] !== '"') continue;
			take(whole.slice(at + 2, close));
			at = close;
			continue;
		}
		let end = at + 1;
		while (end < whole.length && !BLANKS.has(whole[end])) end++;
		take(whole.slice(at + 1, end));
		at = end;
	}
}

/** The paths a tool call names: its `path` and its `file_path`, as the model wrote them. */
export function seenInCall(args) {
	if (args === null || typeof args !== "object") return;
	for (const key of PATH_ARGUMENTS) if (Object.hasOwn(args, key)) note(args[key]);
}

/** The paths a message shows: those its tool calls name and, in a message of the user's, those it mentions. */
export function seenIn(message) {
	for (const block of messageBlocks(message)) {
		if (block.kind === "call") seenInCall(block.arguments);
		else if (block.kind === "text" && message.role === "user") mentionsIn(block.text, note);
	}
}

/** The thread drawn is another one, or none: the names seen go, and so does the list. */
export function forgetPaths() {
	names.clear();
	closePaths();
}

/**
 * The mention the caret ends, if any: where it starts, where the word it is in ends (for a mention
 * in quotes, after its closing quote when one follows on its line, and the caret otherwise), and
 * what is typed of it before the caret.
 */
export function mentionAt(text, caret) {
	const before = text.slice(0, caret);
	const quote = before.lastIndexOf('"');
	if (quote > 0 && before[quote - 1] === "@" && startsAMention(before, quote - 1) && !before.includes("\n", quote)) {
		let close = caret;
		while (close < text.length && text[close] !== '"' && text[close] !== "\n") close++;
		// The completion replaces past the caret only to the mention's own closing quote, and never across a
		// blank: what the user typed after the caret holds, when a blank or no quote stands before the next one.
		const passes = text[close] === '"' && !/^[^\t\n ]*[\t\n ]/.test(text.slice(caret, close));
		return { start: quote - 1, end: passes ? close + 1 : caret, query: before.slice(quote + 1) };
	}
	let start = caret;
	while (start > 0 && !BLANKS.has(text[start - 1])) start--;
	if (start === caret || text[start] !== "@" || text[start + 1] === '"') return undefined;
	let end = caret;
	while (end < text.length && !BLANKS.has(text[end])) end++;
	return { start, end, query: before.slice(start + 1) };
}

/**
 * The names seen that hold `query`, whatever the case of its letters: the first MAX_SHOWN of those
 * offered, how many more are offered, and how many are not. The name that is `query` comes first,
 * then one that is it whatever the case, then the others, the one seen last first: Enter on a
 * mention typed whole keeps it, never a longer name seen since.
 */
export function pathsFor(query) {
	const folded = query.toLowerCase();
	const offered = [];
	let withheld = 0;
	for (const [name, kept] of [...names].reverse()) {
		if (!kept.folded.includes(folded)) continue;
		if (kept.offered) offered.push(name);
		else withheld++;
	}
	const rank = (name) => (name === query ? 0 : names.get(name).folded === folded ? 1 : 2);
	offered.sort((one, other) => rank(one) - rank(other));
	return { shown: offered.slice(0, MAX_SHOWN), more: Math.max(0, offered.length - MAX_SHOWN), withheld, seen: names.size };
}

/** Whether a list is drawn, and whether it offers a name. */
export function pathsShown() { return open !== undefined; }
export function offersAPath() { return open !== undefined && open.shown.length > 0; }

/**
 * Whether the list drawn completes `mention`, the one the caret ends now: it is the mention the
 * list was drawn for, which starts where that one starts, since every change of the text follows
 * the list. Asked while a list is drawn.
 */
export function completes(mention) { return mention?.start === open.mention.start; }

/**
 * The name the list completes: the one chosen, unless it is what is typed (whatever the case of their
 * letters) — that one is already in the message, and Enter sends it as typed while Tab is the browser's.
 */
export function completesChoice() {
	if (open === undefined || open.shown.length === 0) return undefined;
	const name = open.shown[open.chosen];
	// The name typed whole is already in the message: Enter sends it as typed, and Tab is the browser's.
	if (name.toLowerCase() === open.mention.query.toLowerCase()) return undefined;
	return { name, mention: open.mention };
}

/** Draws the list: what it says, then its choices, the one under the keys marked; the list in view, and in it the one chosen. */
function draw() {
	const { mention, shown, more, withheld, seen, chosen, write } = open;
	const list = $("mentions");
	const notes = [];
	if (seen === 0) notes.push(NO_PATH_SEEN);
	else if (shown.length === 0 && withheld === 0) notes.push(`Aucun chemin vu dans ce fil ne contient « ${mention.query} ».`);
	if (more > 0) notes.push(`${grouped(more)} autre(s) chemin(s) correspondant(s), non affiché(s) : précisez.`);
	if (withheld > 0) notes.push(`${grouped(withheld)} nom(s) vu(s) ${NOT_OFFERED}`);
	const choices = make("div", { class: "choices" });
	const buttons = shown.map((name, index) => set(button(name, () => write(name, mention)), "aria-current", String(index === chosen)));
	choices.append(...buttons);
	const keys = shown.length > 0 ? [make("p", { class: "note" }, PATH_KEYS), choices] : [make("p", { class: "note" }, CLOSE_KEYS)];
	list.replaceChildren(...keys, ...notes.map((note) => make("p", { class: "note" }, note)));
	set(list, "hidden", false);
	list.scrollIntoView({ block: "nearest" });
	buttons[chosen]?.scrollIntoView({ block: "nearest" });
}

/**
 * Offers the names that hold what is typed of `mention`; `write` writes the one clicked. While the
 * mention and what is typed of it stay, the name under the keys stays chosen, wherever the names
 * seen since put it, as long as it is offered.
 */
export function offerPaths(mention, write) {
	const same = open !== undefined && open.mention.start === mention.start && open.mention.query === mention.query;
	const offer = pathsFor(mention.query);
	const kept = same ? offer.shown.indexOf(open.shown[open.chosen]) : -1;
	open = { mention, ...offer, write, chosen: Math.max(0, kept) };
	draw();
}

/** The choice under the keys moves by `by`, round the list. */
export function moveChoice(by) {
	open.chosen = (open.chosen + by + open.shown.length) % open.shown.length;
	draw();
}

export function closePaths() {
	if (open === undefined) return;
	open = undefined;
	const list = $("mentions");
	list.replaceChildren();
	set(list, "hidden", true);
}
