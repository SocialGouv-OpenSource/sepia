/**
 * Filter for the results of pi's search tools: grep, find and ls.
 *
 * A search over a directory is judged on the directory, but it returns lines and names of the
 * files inside, some of which a deny rule may cover. What comes back is held to the deny rules
 * entry by entry: a line or a name is kept only when the entries it may be of are found in the
 * folder searched and no rule covers any of them. One that cannot be given to an entry is left
 * out too, and counted apart: it is not said to be a denied file's.
 *
 * pi's grep prints `file:line: text` for a match and `file-line- text` for a context line. A
 * file or directory name may itself contain `:12: ` or `-12- `, and so may the text, so the
 * place where the name ends cannot be told from the line alone: every such place is a name the
 * line may be of. pi does not escape names: one that holds a line break is printed over
 * several lines, the text after the last one.
 *
 * A name is read back as its tool prints it, which is not always as the file system holds it
 * (grep.js, find.js and ls.js of pi):
 * - a name that is no valid UTF-8 is printed with U+FFFD in the place of what is not;
 * - grep prints a backslash of a name as a slash;
 * - grep prints the base name alone for an entry whose path from the folder searched starts
 *   with two dots, which a first folder may be named with (`..services`);
 * - find prints a name without the blanks at its end, and each line of a name with a line
 *   break as a name of its own: such names are found under no entry, and left out.
 *
 * A line of pi's own is one pi says it wrote: the notice under a result it cut, which the
 * details of the result announce, and what it says when it found nothing. Every other line
 * is a name, a line of a file, or a piece of a name printed over several lines, and is held
 * to the rules. No line is taken for pi's own because no entry was found for it.
 *
 * The work over one result is bounded by the size of the result, not by what the files or
 * the rules hold: a name is looked up in listings of the folders kept for the result, the
 * rules read an entry once and are given a fixed amount of work, and past a fixed amount of
 * any of these nothing more is told of a name. Whatever is not told is left out: a name past
 * a bound, a name told before the bound was passed, a line that may be a piece of a name, and
 * every name once a folder on the way to one could not be listed.
 */

import { entryPath, type FolderEntry, folderEntries } from "../shared/folder-entries.ts";

const NAME_END = /[:-]\d+[:-] /g;
/** How many line breaks a name may hold and still be read back. */
export const MOST_BREAKS = 8;
/** How many names that stand for an entry one line may end and still be read. */
export const MOST_NAMES_OF_A_LINE = 4;
/** The longest path the kernel opens, and so the longest name a search prints. */
const LONGEST_NAME = 4096;

/** What the entries a tool prints under one name are to the deny rules. */
export type Standing =
	/** No entry is printed under that name. */
	| "nothing"
	/** Entries no rule covers. */
	| "free"
	/** An entry a rule covers. */
	| "denied"
	/** Not told: more work than one result is given. */
	| "unknown";

export interface PrintedNames {
	/** What the entries printed under a name are to the deny rules. */
	standsFor: (name: string) => Standing;
	/** Whether the name printed for some entry starts with this text and goes on with a line break. "unknown" when that is not told: it may. */
	goesOn: (start: string) => boolean | "unknown";
}

/** What the deny rules make of an entry, and what asking them costs. */
export interface Rules {
	/** Whether a rule covers the path. */
	covers: (file: string) => boolean;
	/** The work the rules take over the path, in steps of their matcher (`stepsOfRules`). */
	cost: (file: string) => number;
}

export interface Filtered {
	text: string;
	/** Lines or names left out as an entry's that a deny rule covers. */
	omitted: number;
	/** Lines or names left out because they could be given to no entry, or to more entries than are read for one line. */
	unattributed: number;
	/** Lines or names left out because nothing was told of a name: the result holds more than is checked. */
	unchecked: number;
}

function breaksIn(text: string): number {
	let count = 0;
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count++;
	return count;
}

/** What pi's grep says when it has no line to give. */
const NO_LINE = "No matches found";
/** What pi's find and ls say when they have no name to give. */
const NO_NAME = new Set(["No files found matching pattern", "(empty directory)"]);
/** What pi puts under a result it cut: an empty line, then its notice on one line, in brackets. */
const NOTICE_OF_A_CUT = /\n\n\[[^\n]*\]$/;
/** What pi sets in the details of a search result when it cut the result: it puts a notice under the result then, and only then (grep.js, find.js and ls.js of pi). */
const SAYS_A_CUT = ["matchLimitReached", "resultLimitReached", "entryLimitReached", "linesTruncated", "truncation"];

/** Whether the details pi gives with a search result say that it cut the result, and so that its last line is pi's own notice. */
export function saysACut(details: unknown): boolean {
	return typeof details === "object" && details !== null && SAYS_A_CUT.some((key) => (details as Record<string, unknown>)[key] !== undefined);
}

/**
 * The notice pi put under a result, where pi says it cut the result (`noticed`). Under any
 * other result the same lines are the end of a name: a name may hold an empty line and one
 * in brackets.
 */
function noticeOf(text: string, noticed: boolean): RegExpExecArray | null {
	return noticed ? NOTICE_OF_A_CUT.exec(text) : null;
}

/**
 * The lines of a grep result that are an entry's no rule covers. A bare predicate says which
 * names are denied where nothing is known of the entries: every place a line may end a name
 * is then a name that is there, and each line is read alone. `noticed` says that pi cut the
 * result, and so wrote the last line itself.
 */
export function withoutDeniedLines(text: string, checks: PrintedNames | ((file: string) => boolean), noticed = false): Filtered {
	const names: PrintedNames = typeof checks === "function" ? { standsFor: (name) => (checks(name) ? "denied" : "free"), goesOn: () => false } : checks;
	if (text === NO_LINE) return { text, omitted: 0, unattributed: 0, unchecked: 0 };
	const notice = noticeOf(text, noticed);
	const kept: string[] = [];
	const left = { denied: 0, unattributed: 0, unchecked: 0 };
	// The starts of names that go on over a line break, up to the line read last.
	let heads: string[] = [];
	// The characters still to come of a name with more line breaks than are read back: the lines it may reach are pieces of a name that is not read, the one that ends it included.
	let beyond = 0;
	// The lines read last that end no name: each is a piece of one, and goes the way of the line that ends it. `untold` marks one that may be a piece of a name nothing is told of.
	let held: { line: string; untold: boolean }[] = [];
	// Pieces no line ended a name for: of a name that is not there, or of one nothing is told of.
	const leftOut = (pieces: typeof held): void => {
		for (const piece of pieces) left[piece.untold ? "unchecked" : "unattributed"]++;
	};
	for (const line of (notice ? text.slice(0, notice.index) : text).split("\n")) {
		const ends = [...line.matchAll(NAME_END)].map((match) => match.index as number);
		// A start that may go on is followed as one that does: the line that ends its name is then asked about behind it.
		const asked = [line, ...heads.map((head) => `${head}\n${line}`)].map((start) => ({ start, on: names.goesOn(start) }));
		const going = asked.filter(({ on }) => on !== false).map(({ start }) => start);
		const untold = asked.some(({ on }) => on === "unknown");
		const starts = going.filter((start) => breaksIn(start) < MOST_BREAKS);
		const unread = beyond > 0;
		beyond = starts.length < going.length ? LONGEST_NAME : Math.max(0, beyond - line.length - 1);
		// A line that ends no name is a piece of one, whether or not an entry is found for it: it comes back only with the line that ends its name.
		if (ends.length === 0) held.push({ line, untold });
		else {
			// Every place the line may end a name, alone and behind each start of a name: what stands for an entry decides.
			let verdict: "kept" | keyof typeof left | undefined;
			let there = 0;
			let span = 0;
			for (const end of ends) {
				for (let at = -1; at < heads.length && verdict === undefined; at++) {
					if (at === -1 && end === 0) continue;
					const standing = names.standsFor(at === -1 ? line.slice(0, end) : `${heads[at]}\n${line.slice(0, end)}`);
					if (standing === "nothing") continue;
					if (standing === "denied") verdict = "denied";
					else if (standing === "unknown") verdict = "unchecked";
					else if (++there > MOST_NAMES_OF_A_LINE) verdict = "unattributed";
					else if (at !== -1) span = Math.max(span, breaksIn(heads[at]) + 1);
				}
				if (verdict !== undefined) break;
			}
			// A line that may end a name that is not read is given to no other entry.
			verdict ??= there === 0 || unread ? "unattributed" : "kept";
			// A line given to no entry while a name it may end is not told of is one nothing is told of.
			if (verdict === "unattributed" && (untold || held.some((piece) => piece.untold))) verdict = "unchecked";
			if (verdict === "kept") {
				// The pieces of the name this line ends come back with it; pieces before them were of no name.
				const pieces = Math.min(span, held.length);
				leftOut(held.slice(0, held.length - pieces));
				kept.push(...held.slice(held.length - pieces).map((piece) => piece.line), line);
			} else left[verdict] += held.length + 1;
			held = [];
		}
		heads = starts;
	}
	leftOut(held);
	return { text: `${kept.join("\n")}${notice ? notice[0] : ""}`, omitted: left.denied, unattributed: left.unattributed, unchecked: left.unchecked };
}

/**
 * The names of a find or ls result that are an entry's no rule covers: one name a line, a
 * folder with a slash behind it. `noticed` says that pi cut the list, and so wrote the last
 * line itself.
 */
export function withoutDeniedNames(text: string, names: PrintedNames, noticed = false): Filtered {
	if (NO_NAME.has(text)) return { text, omitted: 0, unattributed: 0, unchecked: 0 };
	const notice = noticeOf(text, noticed);
	const kept: string[] = [];
	let omitted = 0;
	let unattributed = 0;
	let unchecked = 0;
	for (const line of (notice ? text.slice(0, notice.index) : text).split("\n")) {
		const standing = names.standsFor(line.endsWith("/") ? line.slice(0, -1) : line);
		if (standing === "free") kept.push(line);
		else if (standing === "denied") omitted++;
		else if (standing === "unknown") unchecked++;
		else unattributed++;
	}
	return { text: `${kept.join("\n")}${notice ? notice[0] : ""}`, omitted, unattributed, unchecked };
}

/** The work one result is given: past any of these nothing more is told of a name, and what it is printed for is left out. */
export interface Limits {
	/** The entries under the folders named with two dots: past it nothing is told of a name pi's grep prints alone. */
	filesPrintedByName: number;
	/** The entries of the folders listed. */
	entriesListed: number;
	/** The folders looked into for a name, one for each folder a name leads through. */
	foldersLookedInto: number;
	/** The entries the rules are given, which cost a time for each entry and for each character of its path. */
	entriesJudged: number;
	charactersJudged: number;
	/** The work of the rules over the entries they are given, in steps of their matcher: what the rules themselves cost, however many and however long they are. */
	workOfTheRules: number;
}

/**
 * As many entries judged as pi's find returns names when it is given no limit, which is the
 * most of its search tools. The work of the rules is a third of a second of their matcher on
 * a machine that does nothing else: 1000 entries under the rules a session starts with and a
 * hundred more as people write them, two dozen entries at most under a megabyte of rules
 * built to cost.
 */
export const LIMITS: Limits = { filesPrintedByName: 2000, entriesListed: 200_000, foldersLookedInto: 200_000, entriesJudged: 1000, charactersJudged: 200_000, workOfTheRules: 300_000_000 };

/**
 * What a rule costs over a path whatever the two hold, in steps: one written from `**` is
 * matched as it is, any other is first spelled from the project and the home, and its
 * spellings are looked up again every other second.
 */
const STEPS_OF_A_RULE = { anywhere: 1000, placed: 6000 };

/**
 * The work path rules take over one path, in steps of their matcher, by the length of the
 * path. A rule is read mark by mark (`*`, `?`) over the places of the path it may have
 * reached: a mark costs the length of the path, and no more marks are read than twice the
 * characters of the path, one that takes a character behind one that takes any. A rule also
 * costs a fixed part. The time is what is bounded, and it is not measured: the same result is
 * checked as far on a machine that is busy.
 */
export function stepsOfRules(patterns: readonly string[]): (length: number) => number {
	let fixed = 0;
	const marks = new Uint32Array(patterns.length);
	patterns.forEach((pattern, index) => {
		fixed += pattern.startsWith("**") ? STEPS_OF_A_RULE.anywhere : STEPS_OF_A_RULE.placed;
		for (let at = 0; at < pattern.length; at++) if (pattern[at] === "*" || pattern[at] === "?") marks[index]++;
	});
	marks.sort();
	// The marks of the rules in rising order, summed up to each: the rules with no more marks than are read over a path cost their own, the others as many as are read.
	const upTo = new Float64Array(marks.length + 1);
	for (let index = 0; index < marks.length; index++) upTo[index + 1] = upTo[index] + marks[index];
	return (length) => {
		const read = 2 * length;
		let low = 0;
		let high = marks.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (marks[middle] <= read) low = middle + 1;
			else high = middle;
		}
		return fixed + length * (upTo[low] + (marks.length - low) * read);
	};
}

interface Entry {
	/** The path of the entry as bytes, which is how its folder is listed. */
	bytes: Buffer;
	/** The path as text, which is how the rules read it. */
	text: string;
	/** The name as text. */
	name: string;
	/** A folder a search walks into: a link to one is none. */
	directory: boolean;
}

interface Listing {
	all: Entry[];
	/** Entries by the text printed for their name, when that text holds no slash. */
	plain: Map<string, Entry[]>;
	/** Entries printed with a slash in their name, with that text. */
	slashed: [string, Entry][];
	/** The texts printed for the entries whose name holds a line break. */
	broken: string[];
}

/**
 * The names a search tool of pi prints for the entries of the folder searched, read back from
 * the folder itself: each folder a name leads through is listed once, by the bytes of its
 * names, and an entry is judged by the rules on its own path, not on the text printed for it.
 *
 * Every answer is "unknown" once a bound of the work is passed or a folder could not be
 * listed, for a name that was told before too: what the folders hold is then not known, and a
 * name that reads as a free entry's may be the end of another's.
 */
export function namesAsPrinted(tool: "grep" | "find" | "ls", base: string, rules: Rules, limits: Limits = LIMITS): PrintedNames {
	const grep = tool === "grep";
	const printed = (name: string): string => (grep ? name.replace(/\\/g, "/") : name);
	const root: Entry = { bytes: Buffer.from(base), text: base, name: "", directory: true };
	const listings = new Map<string, Listing>();
	let listed = 0;
	let looked = 0;
	let judged = 0;
	let characters = 0;
	let work = 0;
	// A folder a name leads through that could not be listed: an entry it holds may be printed under any name asked about.
	let unlisted = false;
	const spent = (): boolean => listed > limits.entriesListed || looked > limits.foldersLookedInto || judged > limits.entriesJudged || characters > limits.charactersJudged || work > limits.workOfTheRules;
	/** Whether nothing more is told of a name. */
	const blind = (): boolean => unlisted || spent();

	const listing = (folder: Entry): Listing => {
		const key = folder.bytes.toString("latin1");
		const known = listings.get(key);
		if (known) return known;
		const found: Listing = { all: [], plain: new Map(), slashed: [], broken: [] };
		listings.set(key, found);
		let entries: FolderEntry[];
		try {
			entries = folderEntries(folder.bytes);
		} catch {
			// A folder that cannot be listed: what it holds is not known, and nothing more is told of any name.
			unlisted = true;
			return found;
		}
		listed += entries.length;
		for (const own of entries) {
			const entry: Entry = { bytes: entryPath(folder.bytes, own.bytes), text: `${folder.text.replace(/\/+$/, "")}/${own.text}`, name: own.text, directory: own.kind === "directory" };
			const text = printed(own.text);
			found.all.push(entry);
			if (text.includes("/")) found.slashed.push([text, entry]);
			else found.plain.set(text, [...(found.plain.get(text) ?? []), entry]);
			if (text.includes("\n")) found.broken.push(text);
		}
		return found;
	};

	/** The entries of a folder whose printed name is the start of `rest`, each with the length it takes of it. */
	const steps = (found: Listing, rest: string): [number, Entry][] => {
		const cut = rest.indexOf("/");
		const first = cut === -1 ? rest : rest.slice(0, cut);
		const taken: [number, Entry][] = (found.plain.get(first) ?? []).map((entry) => [first.length, entry]);
		for (const [text, entry] of found.slashed) if (rest === text || rest.startsWith(`${text}/`)) taken.push([text.length, entry]);
		return taken;
	};

	/** The entries printed as `rest`, a path from a folder. */
	const reached = (folder: Entry, rest: string, into: Entry[]): void => {
		const found = listing(folder);
		looked += 1 + found.slashed.length;
		if (blind()) return;
		for (const [taken, entry] of steps(found, rest)) {
			if (taken === rest.length) into.push(entry);
			else if (entry.directory) reached(entry, rest.slice(taken + 1), into);
		}
	};

	/** Whether an entry is printed as `rest`, a path from a folder, then a line break and more. */
	const continues = (folder: Entry, rest: string): boolean => {
		const found = listing(folder);
		looked += 1 + found.slashed.length + found.broken.length;
		if (blind()) return false;
		if (found.broken.some((text) => text.startsWith(`${rest}\n`))) return true;
		return steps(found, rest).some(([taken, entry]) => taken < rest.length && entry.directory && continues(entry, rest.slice(taken + 1)));
	};

	// The files pi's grep prints by their base name alone, each name with the files it may stand for, and the starts of those names that a line break follows.
	let alone: Map<string, Entry[]> | "unknown" | undefined;
	const pieces = new Set<string>();
	const printedAlone = (): Map<string, Entry[]> | "unknown" => {
		if (alone !== undefined) return alone;
		const found = new Map<string, Entry[]>();
		const pending = listing(root).all.filter((entry) => entry.name.startsWith(".."));
		let seen = 0;
		while (pending.length > 0) {
			const current = pending.pop() as Entry;
			if (++seen > limits.filesPrintedByName) {
				alone = "unknown";
				return alone;
			}
			if (current.directory) {
				for (const entry of listing(current).all) pending.push(entry);
				continue;
			}
			found.set(current.name, [...(found.get(current.name) ?? []), current]);
			for (let at = current.name.indexOf("\n"); at !== -1; at = current.name.indexOf("\n", at + 1)) pieces.add(current.name.slice(0, at));
		}
		alone = found;
		return alone;
	};

	const look = (name: string): Standing => {
		const entries: Entry[] = [];
		reached(root, name, entries);
		if (grep && !name.includes("/")) {
			const byName = printedAlone();
			if (byName === "unknown") return "unknown";
			entries.push(...(byName.get(name) ?? []));
		}
		if (blind()) return "unknown";
		if (entries.length === 0) return "nothing";
		for (const entry of entries) {
			judged++;
			characters += entry.text.length;
			// What the rules cost is counted before they are asked: an entry past the bound is not given to them.
			work += rules.cost(entry.text);
			if (spent()) return "unknown";
			if (rules.covers(entry.text)) return "denied";
		}
		return "free";
	};

	const standings = new Map<string, Standing>();
	return {
		standsFor: (name) => {
			// Asked first: an answer kept from before the bound was passed is not given after it.
			if (blind()) return "unknown";
			let standing = standings.get(name);
			if (standing === undefined) {
				standing = look(name);
				standings.set(name, standing);
			}
			return standing;
		},
		goesOn: (start) => {
			if (blind()) return "unknown";
			if (grep && !start.includes("/") && printedAlone() !== "unknown" && pieces.has(start)) return true;
			const on = continues(root, start);
			// The bound may be passed, or a folder found closed, on the way: the answer is then of a part of the folders only.
			if (blind()) return "unknown";
			if (on) return true;
			// More files are printed by their name alone than are listed: a line without a slash may be a piece of the name of one.
			// That is said of each such line by itself. Of several lines together no more needs saying: the name of such a file
			// ends with a piece without a slash, which stands for nothing that is told, whatever lines came before it.
			return grep && !start.includes("/") && !start.includes("\n") && printedAlone() === "unknown" ? "unknown" : false;
		},
	};
}

/** What ripgrep writes in front of a line of an ignore file it could not read as a pattern: the line itself follows, on the same line of the error. */
const QUOTES_A_FILE = "error parsing glob";

/**
 * What ripgrep's standard error may say when pi returns it as the error of a call. ripgrep
 * quotes there each line of an ignore file it could not read as a pattern, a link in the
 * place of one included, always behind the same words and on the same line: every line
 * with those words is left out. Lines are judged one by one and not by what stands above
 * them: ripgrep prints names as they are, and a name with a line break can put any line
 * there, the first words of another kind of error included. The one line kept with those
 * words is the first, when it is ripgrep's report on the glob of the call itself, which it
 * makes before it reads any file.
 */
export function grepErrorWithoutContent(text: string, glob: string | undefined): { text: string; omitted: number } {
	// pi's own errors (a path not found, a malformed file URL) come before ripgrep runs.
	if (!text.startsWith("rg: ")) return { text, omitted: 0 };
	const kept: string[] = [];
	let omitted = 0;
	text.split("\n").forEach((line, index) => {
		const ownGlob = index === 0 && glob !== undefined && line.startsWith(`rg: ${QUOTES_A_FILE} '${glob}'`) && line.split(QUOTES_A_FILE).length === 2;
		if (line.includes(QUOTES_A_FILE) && !ownGlob) omitted++;
		else kept.push(line);
	});
	return { text: kept.join("\n"), omitted };
}
