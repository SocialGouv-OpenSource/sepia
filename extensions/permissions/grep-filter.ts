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
 * The work over one result is bounded by the size of the result, not by what the files hold:
 * a name is looked up in listings of the folders kept for the result, the rules read an entry
 * once, and past a fixed amount of either nothing more is told of a name.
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
	/** Whether the name printed for some entry starts with this text and goes on with a line break. */
	goesOn: (start: string) => boolean;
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

/**
 * The lines of a grep result that are an entry's no rule covers. A bare predicate says which
 * names are denied where nothing is known of the entries: every place a line may end a name
 * is then a name that is there, and each line is read alone.
 */
export function withoutDeniedLines(text: string, checks: PrintedNames | ((file: string) => boolean)): Filtered {
	const names: PrintedNames = typeof checks === "function" ? { standsFor: (name) => (checks(name) ? "denied" : "free"), goesOn: () => false } : checks;
	const kept: string[] = [];
	const left = { denied: 0, unattributed: 0, unchecked: 0 };
	// The starts of names that go on over a line break, up to the line read last.
	let heads: string[] = [];
	// The characters still to come of a name with more line breaks than are read back: the lines it may reach are pieces of a name that is not read, the one that ends it included.
	let beyond = 0;
	// The lines read last that end no name and are a piece of one: they go the way of the line that ends it.
	let held: string[] = [];
	for (const line of text.split("\n")) {
		const ends = [...line.matchAll(NAME_END)].map((match) => match.index as number);
		const going = [line, ...heads.map((head) => `${head}\n${line}`)].filter((start) => names.goesOn(start));
		const starts = going.filter((start) => breaksIn(start) < MOST_BREAKS);
		const unread = beyond > 0;
		beyond = starts.length < going.length ? LONGEST_NAME : Math.max(0, beyond - line.length - 1);
		if (ends.length === 0) {
			if (going.length > 0 || unread) held.push(line);
			else {
				// A line of pi's own, or of nothing: the pieces before it are of a name that never ended.
				left.unattributed += held.length;
				held = [];
				kept.push(line);
			}
		} else {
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
			if (verdict === "kept") {
				// The pieces of the name this line ends come back with it; pieces before them were of no name.
				const pieces = Math.min(span, held.length);
				left.unattributed += held.length - pieces;
				kept.push(...held.slice(held.length - pieces), line);
			} else left[verdict] += held.length + 1;
			held = [];
		}
		heads = starts;
	}
	left.unattributed += held.length;
	return { text: kept.join("\n"), omitted: left.denied, unattributed: left.unattributed, unchecked: left.unchecked };
}

/** What pi's find and ls say when they have no name to give. */
const NO_NAME = new Set(["No files found matching pattern", "(empty directory)"]);
/** What pi puts under the names when it cut the list: an empty line, then its notice. */
const NOTICE_OF_A_CUT = /\n\n\[[^\n]*limit reached[^\n]*\]$/;

/** The names of a find or ls result that are an entry's no rule covers: one name a line, a folder with a slash behind it. */
export function withoutDeniedNames(text: string, names: PrintedNames): Filtered {
	if (NO_NAME.has(text)) return { text, omitted: 0, unattributed: 0, unchecked: 0 };
	const notice = NOTICE_OF_A_CUT.exec(text);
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
}

/** As many entries judged as pi's find returns names when it is given no limit, which is the most of its search tools. */
export const LIMITS: Limits = { filesPrintedByName: 2000, entriesListed: 200_000, foldersLookedInto: 200_000, entriesJudged: 1000, charactersJudged: 200_000 };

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
 */
export function namesAsPrinted(tool: "grep" | "find" | "ls", base: string, isDenied: (file: string) => boolean, limits: Limits = LIMITS): PrintedNames {
	const grep = tool === "grep";
	const printed = (name: string): string => (grep ? name.replace(/\\/g, "/") : name);
	const root: Entry = { bytes: Buffer.from(base), text: base, name: "", directory: true };
	const listings = new Map<string, Listing>();
	let listed = 0;
	let looked = 0;
	let judged = 0;
	let characters = 0;
	const spent = (): boolean => listed > limits.entriesListed || looked > limits.foldersLookedInto || judged > limits.entriesJudged || characters > limits.charactersJudged;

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
			// A folder that cannot be listed: no name is found under it, and what is printed from it is left out.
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
		if (spent()) return;
		for (const [taken, entry] of steps(found, rest)) {
			if (taken === rest.length) into.push(entry);
			else if (entry.directory) reached(entry, rest.slice(taken + 1), into);
		}
	};

	/** Whether an entry is printed as `rest`, a path from a folder, then a line break and more. */
	const continues = (folder: Entry, rest: string): boolean => {
		const found = listing(folder);
		looked += 1 + found.slashed.length + found.broken.length;
		if (spent()) return false;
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
		if (spent()) return "unknown";
		const entries: Entry[] = [];
		reached(root, name, entries);
		if (grep && !name.includes("/")) {
			const byName = printedAlone();
			if (byName === "unknown") return "unknown";
			entries.push(...(byName.get(name) ?? []));
		}
		if (spent()) return "unknown";
		if (entries.length === 0) return "nothing";
		for (const entry of entries) {
			judged++;
			characters += entry.text.length;
			if (spent()) return "unknown";
			if (isDenied(entry.text)) return "denied";
		}
		return "free";
	};

	const standings = new Map<string, Standing>();
	return {
		standsFor: (name) => {
			let standing = standings.get(name);
			if (standing === undefined) {
				standing = look(name);
				standings.set(name, standing);
			}
			return standing;
		},
		goesOn: (start) => {
			if (spent()) return false;
			if (grep && !start.includes("/") && printedAlone() !== "unknown" && pieces.has(start)) return true;
			return continues(root, start);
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
