/**
 * Permission rules: `tool` or `tool(pattern)`, in the style of Claude Code.
 *
 *   bash(git status:*)        a simple command that starts with `git status`
 *   bash(npm run *)           text glob over one simple command
 *   read(~/notes/**)          path glob; covers read, grep, find and ls
 *   edit(src/**)              path glob; covers edit and write
 *   mcp__playwright__*        tool-name glob
 *   web_fetch(domain:pi.dev)  URL host of a tool that takes a `url`
 */

import { createHash } from "node:crypto";
import { lstatSync, statSync } from "node:fs";
import * as path from "node:path";
import { type FolderEntry, folderEntries } from "../shared/folder-entries.ts";
import {
	analyzeBash,
	bindsNamesToPrograms,
	commandForms,
	configuresGitByEnvironment,
	isReadOnlyInvocation,
	openEndedCommands,
	possibleCommands,
	scriptSegments,
	UNKNOWN_COMMAND,
	UNKNOWN_GIT_SUBCOMMAND,
} from "./bash-analysis.ts";
import { normalizedHost } from "./config.ts";
import { matchesPathGlob, matchesTextGlob, pathGlobCovers, textGlobMayStartWith } from "./glob.ts";
import { desktopGlobCovers, desktopPlatform } from "./desktop.ts";
import { filePath, type Location, locate, mayHoldAPattern, physicalPath, readPath } from "./paths.ts";

export interface Rule {
	raw: string;
	tool: string;
	pattern?: string;
	/** The other names pi may have given the tool the rule names: the tool of an MCP server whose plain name pi could not give. */
	marked?: string[];
}

export interface RuleSet {
	allow: Rule[];
	ask: Rule[];
	deny: Rule[];
}

export interface ToolCall {
	toolName: string;
	input: Record<string, unknown>;
}

export const READ_TOOLS: ReadonlySet<string> = new Set(["read", "grep", "find", "ls"]);
export const WRITE_TOOLS: ReadonlySet<string> = new Set(["edit", "write"]);
const FILE_TOOLS: ReadonlySet<string> = new Set([...READ_TOOLS, ...WRITE_TOOLS]);

const TOOL_ALIASES: Record<string, string> = {
	glob: "find",
	webfetch: "web_fetch",
	websearch: "web_search",
	task: "agent",
};

/** The built-in tools a rule may name, in lower case: pi's own names, and those of this package. */
const BUILT_IN_TOOLS: ReadonlySet<string> = new Set(["read", "edit", "write", "grep", "find", "ls", "bash", "web_fetch", "web_search", "agent"]);

/**
 * A tool name as pi knows it. A built-in tool is named in lower case, and Claude Code's
 * spellings of it are known; a rule that writes either in another case means that tool, or
 * it would be accepted and match nothing. MCP and custom names keep their case.
 */
export function canonicalToolName(name: string): string {
	const lower = name.toLowerCase();
	if (Object.hasOwn(TOOL_ALIASES, lower)) return TOOL_ALIASES[lower];
	// pi names a tool of an MCP server `mcp__<server>__<tool>` with every character but letters,
	// digits and `_` turned into `_`: a rule written with the server's own name means that tool.
	// The marks of a pattern stay.
	if (name.startsWith("mcp__")) return name.replace(/[^A-Za-z0-9_*?]/g, "_");
	// A capitalised word is Claude Code's way of writing a tool that pi names in lower case.
	return /^[A-Z][A-Za-z]*$/.test(name) || BUILT_IN_TOOLS.has(lower) ? lower : name;
}

/** The longest name pi gives a tool. */
const LONGEST_TOOL_NAME = 64;
/** What pi keeps of a name it marks, in front of the mark. */
const KEPT_OF_A_MARKED_NAME = LONGEST_TOOL_NAME - 9;
/** A name pi ended with a mark: what it kept of the name. */
const MARKED_NAME = /^(mcp__[\s\S]*)_[0-9a-f]{8}$/;

/** The places a name is parted at to find its marks. The names of a server and of a tool together hold fewer pairs of underscores. */
const MOST_PLACES_PARTED = 16;

/**
 * The names pi gives the tool of an MCP server when it cannot give the plain one, which is too
 * long or is another tool's too: what it keeps of the name, then a mark made from the server's
 * name and the tool's. Which part of a rule's name is the server's is not written in it, so
 * each place the two may be parted gives a name. A mark is made from the whole name, so the
 * places tried are counted: past them a rule that allows misses a marked name, which is then
 * asked about, and a rule that refuses or asks still covers it by what pi kept of the name.
 */
export function markedToolNames(written: string): string[] {
	const names = new Set<string>();
	const body = written.slice("mcp__".length);
	// What pi keeps of the name is the same wherever the two are parted: only the mark differs.
	const kept = canonicalToolName(written).slice(0, KEPT_OF_A_MARKED_NAME);
	let parted = 0;
	for (let at = body.indexOf("__"); at >= 0 && parted < MOST_PLACES_PARTED; at = body.indexOf("__", at + 1)) {
		const [server, tool] = [body.slice(0, at), body.slice(at + 2)];
		if (server === "" || tool === "") continue;
		parted++;
		const mark = createHash("sha256").update(`${server}\0${tool}`).digest("hex").slice(0, 8);
		names.add(`${kept}_${mark}`);
	}
	return [...names];
}

/**
 * Whether a rule on tool names covers the name pi gave a tool. A rule that allows covers the
 * name as pi gives it, and the marked names of a tool written out in full. A rule that refuses
 * or asks also covers a marked name by the name it stands for: whole where pi kept it whole,
 * as far as it goes where pi cut it.
 */
function namesTheTool(rule: Rule, name: string, strict: boolean): boolean {
	if (matchesTextGlob(rule.tool, name) || rule.marked?.includes(name) === true) return true;
	if (strict) return false;
	const kept = MARKED_NAME.exec(name)?.[1];
	const covers = (glob: string): boolean =>
		matchesTextGlob(glob, name) || (kept !== undefined && (kept.length < KEPT_OF_A_MARKED_NAME ? matchesTextGlob(glob, kept) : textGlobMayStartWith(glob, kept)));
	// A name written out that parts in two is the tool of one server, or another server: every tool of that one too.
	return covers(rule.tool) || (rule.marked !== undefined && covers(`${rule.tool}__*`));
}

export function parseRule(raw: string): Rule {
	const text = raw.trim();
	const match = /^([^()\s]+)\(([\s\S]*)\)$/.exec(text);
	const written = match ? match[1] : text;
	const tool = canonicalToolName(written);
	if (tool.startsWith("mcp__") && !/[*?]/.test(tool)) {
		// A server alone, as Claude Code writes every tool of it: pi names no tool so, and the rule would match no call.
		const server = tool.slice("mcp__".length);
		if (server !== "" && !server.includes("__")) return { raw: text, tool: `${tool}__*`, pattern: match ? match[2] : undefined };
		// The tool of an MCP server written out in full: pi may have given it a marked name.
		return { raw: text, tool, pattern: match ? match[2] : undefined, marked: markedToolNames(written) };
	}
	// A path pattern on one of the tools that read is a rule about reading those files.
	return { raw: text, tool: match && READ_TOOLS.has(tool) ? "read" : tool, pattern: match ? match[2] : undefined };
}

export function parseRules(raw: readonly string[]): Rule[] {
	return raw.map(parseRule);
}

/**
 * The location a call acts on. A call of a tool that writes says so: pi's write makes the
 * folders above its file, so a folder that is not there yet is one the call names all the
 * same. An edit of a file that is not there fails, and is held to the same.
 */
export interface Target extends Location {
	makesFolders?: boolean;
	/**
	 * For a place a shell line names: the word it is read from, where nothing says that word
	 * names a file. It is a word of a program the tables do not describe, or of an invocation
	 * they do not read, and is taken for a path because it may be one: the script of a `sed`,
	 * an operand of a program this does not know, a value put in its environment or kept in an
	 * array. A rule on a path covers such a place for certain by the folders that are there; by
	 * one that is only to be made, the line may reach what the rule names, and is asked about.
	 */
	supposed?: string;
}

/**
 * The filesystem location a file tool acts on, resolved the way pi resolves it, or undefined
 * for other tools. A path pi itself would reject (a malformed file URL) has no physical
 * location, so nothing can treat it as being inside the workspace.
 */
export function targetLocation(call: ToolCall, cwd: string, home: string): Target | undefined {
	if (!READ_TOOLS.has(call.toolName) && !WRITE_TOOLS.has(call.toolName)) return undefined;
	const raw = call.input.path;
	const value = typeof raw === "string" && raw !== "" ? raw : ".";
	const makesFolders = WRITE_TOOLS.has(call.toolName);
	try {
		return { ...locate(call.toolName === "read" ? readPath(value, cwd, home) : filePath(value, cwd, home)), makesFolders };
	} catch {
		return { lexical: path.resolve(cwd, value), physical: undefined, makesFolders };
	}
}

export interface PathContext {
 /** Task-parent decisions must observe current aliases across consent, without TTL reuse. */
 freshPatterns?: boolean;
	/** Directory against which a tool's path argument is resolved. */
	cwd: string;
	home: string;
	/**
	 * Directory a relative rule pattern is written from: the project. It differs from `cwd` for
	 * an agent working in a subdirectory, whose rules must mean what they mean for its caller.
	 */
	ruleBase: string;
	/**
	 * The directories the session works in: the project and the ones the user added. With the
	 * home directory they are the roots a rule that starts with `**` is read from. The project
	 * alone when they are not given.
	 */
	workspaceRoots?: readonly string[];
	/**
	 * Another call decided with this one, and not run yet, may change the files: a folder that
	 * is not there now may be there by the time this one runs.
	 */
	foldersMayAppear?: boolean;
}

const SPELLINGS_TTL_MS = 2000;
/** The directories of a rule's literal part that are looked at for links. A project may hold a tree deeper than any a person keeps, and looking at each directory of it takes the square of its depth. */
const MOST_DIRECTORIES_RESOLVED = 64;
const spellingsCache = new Map<string, { globs: string[]; at: number }>();

/**
 * A rule's path pattern as absolute globs. `.` and `..` are resolved, glob characters kept.
 * When the directory the pattern names is a symbolic link, the files are also reachable under
 * the directory it leads to, so that spelling is returned too. A directory named deeper than
 * links are looked for is taken as it is written.
 */
function patternSpellings(pattern: string, context: PathContext): string[] {
	const windows = process.platform === "win32";
	if (windows) pattern = pattern.replaceAll("\\", "/");
	if (pattern.startsWith("**")) return [pattern];
	const key = `${context.ruleBase}\0${context.home}\0${pattern}`;
	const cached = context.freshPatterns ? undefined : spellingsCache.get(key);
	if (cached && Date.now() - cached.at < SPELLINGS_TTL_MS) return cached.globs;
	let absolute = pattern;
	if (pattern === "~") absolute = context.home;
	else if (pattern.startsWith("~/")) absolute = `${context.home}/${pattern.slice(2)}`;
	else if (windows && path.win32.isAbsolute(pattern)) absolute = path.win32.normalize(pattern);
	else if (!pattern.startsWith("/")) absolute = `${context.ruleBase}/${pattern}`;
	if (windows) absolute = absolute.replaceAll("\\", "/");
	absolute = path.posix.normalize(absolute);
	const firstGlob = absolute.search(/[*?[]/);
	const literalEnd = firstGlob === -1 ? absolute.length : absolute.lastIndexOf("/", firstGlob);
	const literal = absolute.slice(0, literalEnd);
	const reached = literal === "" || literal.split("/").length > MOST_DIRECTORIES_RESOLVED ? undefined : physicalPath(literal);
	const globs = reached !== undefined && reached !== literal ? [absolute, `${reached}${absolute.slice(literalEnd)}`] : [absolute];
	spellingsCache.set(key, { globs, at: Date.now() });
	return globs;
}

/** As many parts of a pattern as are followed over the names of a path, behind its first: what lies beyond is taken for anything. */
const MOST_BEGINNINGS_TRIED = 32;
/** As many folders as are listed to match a part of a pattern against the names they hold: beyond, something it names may stand there. */
const MOST_FOLDERS_LISTED = 16;
/** As many entries as are read below a folder to find what a pattern names however deep: a larger tree may hold it. */
const MOST_ENTRIES_WALKED = 2000;

/**
 * Whether a folder may stand at a place: one does, or nothing does, where one may be made by
 * the time a command runs, or what stands there cannot be looked at. A file standing there
 * holds no file of a rule.
 */
function mayBeAFolder(place: string): boolean {
	try {
		return statSync(place, { throwIfNoEntry: false })?.isDirectory() !== false;
	} catch {
		return true;
	}
}

/** What one look at the trees found, kept under the context it was made for: a decision. */
const WALKED = new WeakMap<object, Map<string, readonly string[] | undefined>>();
/** The names a folder holds, kept under the context of a decision: every rule of one reads the same folders. */
const LISTED = new WeakMap<object, Map<string, readonly FolderEntry[] | undefined>>();

/**
 * The entries of a folder, as they are: undefined where it cannot be listed or a name of it is
 * no text. Kept for the decision it is asked in — a rule matched against many folders asks for
 * the same ones again — so that the cost of a decision grows with what it reads, not with the
 * number of rules times the number of places.
 */
function listedEntries(folder: string, context: object): readonly FolderEntry[] | undefined {
	let listed = LISTED.get(context);
	if (listed === undefined) {
		listed = new Map();
		LISTED.set(context, listed);
	}
	if (listed.has(folder)) return listed.get(folder);
	let entries: readonly FolderEntry[] | undefined;
	try {
		const read = folderEntries(folder);
		entries = read.some((entry) => !entry.spelled) ? undefined : read;
	} catch {
		entries = undefined;
	}
	listed.set(folder, entries);
	return entries;
}

/**
 * The path of everything below a folder, from it, links not followed. Undefined where that is
 * not established: the tree holds more entries than are read, a folder of it cannot be
 * listed, or a name is no text. Kept for the context it is asked for: every rule of one
 * decision asks about the same folders.
 */
function everythingBelow(folder: string, context: object): readonly string[] | undefined {
	let walked = WALKED.get(context);
	if (walked === undefined) {
		walked = new Map();
		WALKED.set(context, walked);
	}
	if (walked.has(folder)) return walked.get(folder);
	const found: string[] = [];
	const pending = [""];
	let established = true;
	while (established && pending.length > 0) {
		const current = pending.pop() as string;
		let entries: FolderEntry[];
		try {
			entries = folderEntries(current === "" ? folder : `${folder}/${current}`);
		} catch {
			established = false;
			break;
		}
		for (const entry of entries) {
			if (!entry.spelled || found.length >= MOST_ENTRIES_WALKED) {
				established = false;
				break;
			}
			const below = current === "" ? entry.text : `${current}/${entry.text}`;
			found.push(below);
			if (entry.kind === "directory") pending.push(below);
		}
	}
	const result = established ? found : undefined;
	walked.set(folder, result);
	return result;
}

/** What stands for the rest of a pattern that is not followed part by part: anything, as `**`, of parts that may hold characters of their own. */
const THE_REST = "***";

/**
 * The parts of a pattern as they are followed over the names of a path: what it holds between
 * its slashes, cut where no more of them are tried. What lies beyond is read as anything
 * (`THE_REST`); so is a part in front of the last that holds `**` beside other characters,
 * from its `**` on (`di**` is read as `di*` followed by anything). Each part in front of the
 * last is then one name, `**`, or the rest, and no `**` stands behind another.
 */
function partsTried(pattern: string): string[] {
	const parts: string[] = [];
	for (let from = 0; from <= pattern.length; ) {
		const slash = pattern.indexOf("/", from);
		const part = pattern.slice(from, slash === -1 ? pattern.length : slash);
		from = slash === -1 ? pattern.length + 1 : slash + 1;
		// A `**` behind a `**` reads what one of them reads.
		if (part === "**" && parts[parts.length - 1] === "**") continue;
		if (parts.length > MOST_BEGINNINGS_TRIED) return [...parts, THE_REST];
		// The last part names the files, and is no folder to follow.
		if (part.includes("**") && part !== "**" && slash !== -1) {
			const front = part.slice(0, part.indexOf("**"));
			return front === "" ? [...parts, THE_REST] : [...parts, `${front}*`, THE_REST];
		}
		parts.push(part);
	}
	return parts;
}

/**
 * Whether something stands below a folder that the rest of a pattern names, as the files are:
 * `parts` are the parts of the pattern below the folder. A part without `*` or `?` is one
 * name, looked up; one with a mark is matched against the names the folder holds; from a `**`
 * on, what the pattern names may lie however deep, and everything below is tried. What is not
 * established counts as standing there: a tree larger than is read, a folder that cannot be
 * listed, more folders than are listed, a name that is no text or cannot be looked up.
 */
function standsBelow(folder: string, parts: readonly string[], context: object): boolean {
	let folders = [folder];
	let listed = 0;
	/** The folders this call has already asked for: a listing is counted once, whatever reads it. */
	const listingsRead = new Set<string>();
	for (const [index, part] of parts.entries()) {
		folders = folders.filter(isDirectory);
		if (folders.length === 0) return false;
		if (part.includes("**")) {
			const deeper = parts.slice(index).join("/");
			return folders.some((top) => {
				const below = everythingBelow(top, context);
				return below === undefined || below.some((entry) => matchesPathGlob(deeper, entry));
			});
		}
		const next: string[] = [];
		for (const current of folders) {
			if (!/[*?]/.test(part)) {
				next.push(`${current}/${part}`);
				continue;
			}
			// A listing already read for this decision costs nothing: only the folders this rule reads
			// first are counted, so that many rules over one tree do not multiply the bound.
			const read = listingsRead.add(current);
			if (read && ++listed > MOST_FOLDERS_LISTED) return true;
			const entries = listedEntries(current, context);
			if (entries === undefined) return true;
			for (const entry of entries) if (matchesPathGlob(part, entry.text)) next.push(`${current}/${entry.text}`);
		}
		// The last part names the files: one of them stands there, a link that leads nowhere included, or cannot be looked at.
		if (index === parts.length - 1) {
			return next.some((place) => {
				try {
					return lstatSync(place, { throwIfNoEntry: false }) !== undefined;
				} catch {
					return true;
				}
			});
		}
		folders = next;
	}
	return false;
}

/** What a pattern holds below a path that a beginning of it reads as a folder. */
interface Below {
	/** The parts of the pattern still to be read below the path. */
	left: string[];
	/** Whether a part without `**` reads the last name of the path: the pattern names that folder, and not only whatever lies at its place. */
	named: boolean;
}

/**
 * What a pattern holds below a path, once for each way a beginning of the pattern reads the
 * path as a folder above what it names: `names` are the names of the path from where the
 * pattern is read, `parts` the parts of the pattern (`partsTried`). The parts are followed
 * over the names, one name at a time: a part without `**` reads one name, which it has to
 * match; a `**`, and the rest of a pattern that is not followed further, reads any number of
 * them, none included. Where every name is read and parts are left, those parts are what the
 * pattern holds below the path.
 *
 * A way counts where giving the folder another name, at another place, takes what lies below
 * it out of the pattern. Where the pattern starts at a place (`placed`), any way does. Where
 * it is read wherever it stands, one whose parts read a name by a character of their own
 * (`sub`, `a?`), one where the rest of the pattern reads a name, and one whose parts read
 * more than two names by stars alone: a link made in a root a rule is read from has two names
 * in front of what it leads to, the empty one the path starts with there and its own, and
 * what `**` and two `*` read is found again under them.
 */
function belowBeginnings(names: readonly string[], parts: readonly string[], placed: boolean): Below[] {
	const readsOneName = (part: string): boolean => part !== "**" && part !== THE_REST;
	// For each part, whether a way that has read the parts in front of it counts: one of them reads a name by a character of its own, or more than two do by stars alone.
	const counted = [placed];
	let byStars = 0;
	for (const part of parts) {
		const own = readsOneName(part) && /[^*]/.test(part);
		if (readsOneName(part) && !own) byStars++;
		counted.push(counted[counted.length - 1] || own || byStars > 2);
	}
	/** A way of reading the names so far: the part to be read next, whether a part without `**` read the last name, whether the rest of the pattern read one. */
	type Way = { at: number; named: boolean; rest: boolean };
	// Two ways that are to read the same part next read the same names from there on: they are kept as one.
	const add = (ways: Map<number, Way>, way: Way): void => {
		const known = ways.get(way.at);
		ways.set(way.at, known === undefined ? way : { at: way.at, named: known.named || way.named, rest: known.rest || way.rest });
		// A `**` may read no name at all: the part behind it is to be read next too.
		if (parts[way.at] === "**") add(ways, { ...way, at: way.at + 1 });
	};
	let ways = new Map<number, Way>();
	add(ways, { at: 0, named: false, rest: false });
	for (const name of names) {
		const next = new Map<number, Way>();
		for (const way of ways.values()) {
			const part = parts[way.at];
			if (part === "**") add(next, { ...way, named: false });
			else if (part === THE_REST) add(next, { at: way.at, named: false, rest: true });
			else if (/[*?]/.test(part) ? matchesPathGlob(part, name) : part === name) add(next, { at: way.at + 1, named: true, rest: false });
		}
		ways = next;
	}
	return [...ways.values()].filter((way) => (counted[way.at] || way.rest) && way.at < parts.length).map((way) => ({ left: parts.slice(way.at), named: way.named }));
}

/**
 * Whether a location is a directory above the files a rule names: one a beginning of its
 * pattern reads as a folder, where the pattern goes on below it. Moving or copying such a
 * directory, or giving it another name by a link, takes the files out of the rule's reach, or
 * puts others in their place.
 *
 * For a rule that starts with a place, the folders the part of the pattern in front of its
 * first `*` or `?` goes through are above its files, that part included (`sub` for
 * `sub/*.txt`), whether or not a file of the rule stands there: a command of the line may put
 * one there before the folder is given another name. A rule without `*` or `?` names one
 * place: the folders above it are the ones its text goes through.
 *
 * Below that part, a folder a beginning of the pattern reads (`sub/dir1` for a rule on a file
 * in each `sub/dir*`; behind a `**`, whatever folder lies there, and the folders the parts
 * behind the `**` read below it) is above the files of the rule where one of them stands
 * below it as the files are (`standsBelow`): a pattern reads many folders, and one that holds
 * none of the files is moved, copied and linked to as any other.
 *
 * A rule that starts with `**` names its files by their names alone, and is read from the
 * deepest root a path is in, of the directories the session works in and the home directory;
 * one written from the root of the file system with `**` behind it is read from there. A file
 * such a rule names by one name is found under that name wherever it lies, and no folder is
 * above it. Where the rule names a folder too (`agent` for a file `auth.json` in any folder
 * `agent`), a folder so named, and what the pattern reads below it, is above its files where
 * one of them stands below it (`belowBeginnings`).
 *
 * `byItsName` asks whether the pattern names the place as a folder, whatever it holds and
 * whether or not it is there: for a place a line makes, which holds nothing yet. A part
 * without `**` has to read the last name of the place: a `**` names no folder.
 */
export function isAboveRule(pattern: string, location: Location, context: PathContext, byItsName = false): boolean {
	const spellings = [location.lexical, ...(location.physical === undefined ? [] : [location.physical])];
	const namesOf = (below: string): string[] => below.split("/").filter((name) => name !== "");
	/** Whether a place the pattern reads as a folder is above some file of the rule, given what the pattern holds below it. */
	const holds = (place: string, below: Below): boolean => (byItsName ? below.named && mayBeAFolder(place) : standsBelow(place, below.left, context));
	/** Whether a beginning of the parts of the pattern reads a place as such a folder, the place given by its names from where the pattern is read. */
	const read = (place: string, names: readonly string[], parts: readonly string[], placed: boolean): boolean => belowBeginnings(names, parts, placed).some((below) => holds(place, below));
	if (pattern.startsWith("**")) {
		const roots = rootsOfNames(context);
		const parts = partsTried(pattern);
		// A rule is handed a path of a root from the slash behind the root on: the path starts there with a name that is empty, which a `*` reads.
		return spellings.some((spelling) => read(spelling, ["", ...namesOf(spelling.slice(rootOf(spelling, roots).length))], parts, false));
	}
	return patternSpellings(pattern, context).some((glob) => {
		const firstMark = glob.search(/[*?]/);
		if (firstMark === -1) return spellings.some((spelling) => glob.startsWith(spelling === "/" ? "/" : `${spelling}/`));
		const literal = glob.slice(0, glob.lastIndexOf("/", firstMark));
		const parts = partsTried(glob.slice(literal.length + 1));
		// Written from the root of the file system with `**` first, the pattern starts at no place: it is read wherever what stands behind the `**` does.
		if (literal === "") return spellings.some((spelling) => read(spelling, namesOf(spelling), parts, parts[0] !== "**"));
		return spellings.some((spelling) => {
			// A folder the part written in clear goes through, and the one it ends at.
			if (spelling === "/" || spelling === literal || literal.startsWith(`${spelling}/`)) return true;
			if (!spelling.startsWith(`${literal}/`)) return false;
			return read(spelling, namesOf(spelling.slice(literal.length)), parts, true);
		});
	});
}

/** The directories of a rule's own literal part a relative path is tried from. A rule that reaches deeper is not followed down. */
const MOST_DIRECTORIES_TRIED = 32;

/** Whether a path is what it resolves to as it is written: no empty name in it, no `.` and no `..`. */
const resolvesToItself = (text: string): boolean => !/\/\/|(?:^|\/)\.\.?(?:\/|$)/.test(text);

/**
 * Whether a path rule could cover a relative path taken from a directory that is not known:
 * it is tried from the root and from every directory of the rule's own literal part. A rule
 * whose literal part is deeper than any tree a person keeps may cover it from one of the
 * directories that are not tried: the answer is yes, and the time stays the rule's length
 * times the number of directories tried.
 */
export function pathRuleMayMatch(pattern: string, relative: string, context: PathContext): boolean {
	const globs = patternSpellings(pattern, context);
	// A relative path with nothing to resolve in it stands after a directory as it is written.
	const asWritten = relative !== "" && !relative.startsWith("/") && resolvesToItself(relative);
	return globs.some((glob) => {
		const firstGlob = glob.search(/[*?[]/);
		let directory = firstGlob === -1 ? glob : glob.slice(0, glob.lastIndexOf("/", firstGlob));
		const from = ["/"];
		while (directory.length > 1) {
			if (from.length > MOST_DIRECTORIES_TRIED) return true;
			from.push(directory);
			directory = path.posix.dirname(directory);
		}
		// A directory of an absolute rule is the beginning of the rule's own text: from there, the
		// rule covers the path when the rest of it covers what follows the directory.
		const goesOn = asWritten && glob.startsWith("/");
		return from.some((base) => {
			const within = goesOn && base !== "/";
			if (within) {
				const rest = glob.slice(base.endsWith("/") ? base.length - 1 : base.length);
				if (rest === "" || pathGlobCovers(rest, `/${relative}`)) return true;
				if (globs.length === 1) return false;
			}
			const candidate = path.posix.normalize(`${base}/${relative}`);
			return globs.some((spelling) => !(within && spelling === glob) && pathGlobCovers(spelling, candidate));
		});
	});
}

/** The roots a rule that starts with `**` is read from: the directories the session works in, and the home directory. */
function rootsOfNames(context: PathContext): string[] {
	return [...(context.workspaceRoots ?? [context.ruleBase]), context.home].map((root) => root.replace(/\/+$/, ""));
}

/** The deepest of some directories a path is in, as it is written; the empty text when it is in none. */
function rootOf(spelling: string, roots: readonly string[]): string {
	let deepest = "";
	for (const root of roots) if (root.length > deepest.length && (spelling === root || spelling.startsWith(`${root}/`))) deepest = root;
	return deepest;
}

/**
 * Whether a directory is there, as the kernel reaches it: a link to one is one, and a file
 * in the way of it leaves none. A place that cannot be looked at (a name too long, a link
 * that loops, a folder that may not be entered) counts as one: nothing says it is not.
 */
function isDirectory(place: string): boolean {
	try {
		return statSync(place, { throwIfNoEntry: false })?.isDirectory() === true;
	} catch {
		return true;
	}
}

const MOST_REACHES_KEPT = 4096;
/** What one look at the files found, kept under the context it was made for: a decision, or the check of one result. */
const REACHES = new WeakMap<object, Map<string, number>>();

/**
 * How far down a path folders are: the length of its longest beginning that is a folder. A
 * longer beginning is none and a shorter one is one, so the place is found by halving: a dozen
 * looks for a path a thousand folders deep, where a look at each beginning for each rule held
 * a decision for seconds. Kept for the context it is asked for and no longer: every rule of
 * one decision asks about the same path, and the next decision looks again.
 */
function reachOfFolders(spelling: string, context: object): number {
	let reaches = REACHES.get(context);
	if (reaches === undefined || reaches.size > MOST_REACHES_KEPT) {
		reaches = new Map();
		REACHES.set(context, reaches);
	}
	const known = reaches.get(spelling);
	if (known !== undefined) return known;
	// Where each beginning of the path ends: in front of a `/`, and at its end.
	const ends: number[] = [];
	for (let index = 1; index < spelling.length; index++) if (spelling[index] === "/") ends.push(index);
	ends.push(spelling.length);
	let folder = -1;
	let none = ends.length;
	while (none - folder > 1) {
		const middle = (folder + none) >> 1;
		if (isDirectory(spelling.slice(0, ends[middle]))) folder = middle;
		else none = middle;
	}
	const reach = folder < 0 ? 0 : ends[folder];
	reaches.set(spelling, reach);
	return reach;
}

/**
 * Whether a beginning of a path is a folder that is there. A name that is no valid text
 * reaches this code with U+FFFD in the place of its bytes: the text is not the name on disk,
 * and from there on nothing says no folder is there.
 */
function isThereAlong(spelling: string, beginning: string, context: object): boolean {
	const lost = spelling.indexOf("\uFFFD");
	if (lost < 0) return beginning.length <= reachOfFolders(spelling, context);
	// The part of the path that is text is looked at; a beginning that goes past it counts where that part is all folders.
	const text = spelling.slice(0, Math.max(spelling.lastIndexOf("/", lost), 0));
	return beginning.length <= text.length ? beginning.length <= reachOfFolders(text, context) : text === "" || reachOfFolders(text, context) === text.length;
}

/**
 * Whether a path rule covers a location.
 *
 * `strict` is for allow rules: the place the kernel reaches must match, and a location that
 * cannot be resolved never matches. Otherwise (deny, ask, protected paths) any hit counts: the
 * path as written or as reached, and the rule is read as an ignore file is. A rule that
 * matches a directory covers what the directory holds, whether the rule names the directory
 * or a pattern of it does (a rule for every `.env` and a folder named `.env`), and a rule
 * for the contents of a directory (`dir/**`) also covers the directory itself, so that
 * searching or moving it is caught.
 *
 * A rule that starts with `**` names its files by their names alone, wherever they lie, and
 * is read as an ignore file at the root the path is in: a directory the session works in, or
 * the home directory, the deepest of them. The name of that root and of the folders above it
 * are not held against the rule, which would hide everything the user chose to work on. And a
 * folder above the path is one such a rule covers only when a folder is there, as the kernel
 * reaches it: a word with a slash is not always a path, and a folder that is not there holds
 * nothing to read. It counts all the same when the call makes it, and when it cannot be
 * looked at. A rule that starts with a place (the root of the file system, the home
 * directory, a path of the project) covers what that place holds whether it is there or not.
 *
 * `asTheFilesStand` asks about the folders that are there and no other: what the call, or
 * another one decided with it, may make does not count. It is asked for a word of a shell
 * line that is not known to name a file (`Target.supposed`).
 */
export function pathRuleMatches(pattern: string, location: Target, context: PathContext, strict: boolean, asTheFilesStand = false): boolean {
	const globs = patternSpellings(pattern, context);
	const physical = location.physical;
	if (desktopPlatform) {
		const windows = process.platform === "win32";
		if (strict) return physical !== undefined && globs.some(glob => desktopGlobCovers(glob, physical, true, windows));
		return globs.some(glob => desktopGlobCovers(glob, location.lexical, false, windows)
			|| (physical !== undefined && desktopGlobCovers(glob, physical, false, windows)));
	}
	if (strict) return physical !== undefined && globs.some((glob) => matchesPathGlob(glob, physical));
	const spellings = physical === undefined || physical === location.lexical ? [location.lexical] : [location.lexical, physical];
	if (!pattern.startsWith("**")) return globs.some((glob) => spellings.some((spelling) => pathGlobCovers(glob, spelling)));
	const roots = rootsOfNames(context);
	const mayBeMade = !asTheFilesStand && (location.makesFolders === true || context.foldersMayAppear === true);
	// What the kernel reaches below its root. A spelling that ends the same way is the same
	// path written through a link above that root: its root is where that ending starts.
	const below = physical?.slice(rootOf(physical, roots).length);
	return spellings.some((spelling) => {
		const written = rootOf(spelling, roots);
		const linked = below !== undefined && spelling.endsWith(below) ? spelling.slice(0, spelling.length - below.length) : "";
		const root = linked.length > written.length ? linked : written;
		return pathGlobCovers(pattern, spelling.slice(root.length), (directory) => mayBeMade || isThereAlong(spelling, `${root}${directory}`, context));
	});
}

function bashPatternMatches(pattern: string, text: string): boolean {
	if (pattern.endsWith(":*")) {
		const prefix = pattern.slice(0, -2);
		return text === prefix || text.startsWith(`${prefix} `);
	}
	return pattern.includes("*") ? matchesTextGlob(pattern, text) : pattern === text;
}

interface AnalysedCommand {
	opaque: string[];
	/** Each simple command as words. */
	segments: string[][];
	/**
	 * Commands the line runs for certain: each simple command, what a wrapper on the line is
	 * given to run, and the lines of a script handed to a shell.
	 */
	certain: string[];
	/** Every other word sequence that could be a command the line runs. */
	possible: string[];
	/** Commands whose last arguments come from an input rather than from the line. */
	openEnded: string[];
	/** The words that hold an unquoted pattern, which bash replaces by the file names it stands for. */
	globs: ReadonlySet<string>;
	/** The line runs a git alias whose value is not on it. */
	unknownGit: boolean;
	/** The line runs something nested too deep to be read. */
	unknown: boolean;
}

/** Every rule is matched against the same command: the analysis is kept for the last one seen. */
let lastAnalysed: { command: string; value: AnalysedCommand } | undefined;

function analysed(command: string): AnalysedCommand {
	if (lastAnalysed?.command === command) return lastAnalysed.value;
	const analysis = analyzeBash(command);
	const scripts = scriptSegments(analysis);
	// The words of a segment are the ones bash makes of it, a brace expansion replaced by the words
	// it gives: `{pi,} auth` runs `pi auth`.
	const run = [...analysis.segments, ...scripts.certain];
	// The values of an array literal are no command, and may be run as one once a variable holds them.
	const lines = [...run, ...scripts.possible, ...analysis.arrays];
	const forms = lines.flatMap((words) => possibleCommands(words));
	// A pattern where a command stands is whichever program its name matches when the line runs: any command.
	if (analysis.globWords.length > 0 && run.some((words) => commandForms(words).some((form) => mayHoldAPattern(form[0] ?? "")))) forms.push([UNKNOWN_COMMAND]);
	// A name the line binds to a program, and a list of words in braces that cannot be read off
	// its word: the commands of the line are then not the ones its words show.
	if (analysis.unlistedBraces || bindsNamesToPrograms(analysis)) forms.push([UNKNOWN_COMMAND]);
	// A `[[` bash does not close where this would: which words of the line are commands is not known.
	if (analysis.uncertain) forms.push([UNKNOWN_COMMAND]);
	// git told through its environment where to find its configuration: what it runs is unknown.
	if (configuresGitByEnvironment(lines) && forms.some((form) => form[0] === "git")) forms.push([UNKNOWN_COMMAND]);
	const value: AnalysedCommand = {
		opaque: analysis.opaque,
		segments: analysis.segments,
		certain: [...analysis.segments, ...run, ...run.flatMap((words) => commandForms(words))].map((form) => form.join(" ")),
		globs: new Set(analysis.globWords),
		possible: forms.map((form) => form.join(" ")),
		openEnded: lines.flatMap(openEndedCommands).map((form) => form.join(" ")),
		unknownGit: forms.some((form) => form[0] === "git" && form[1] === UNKNOWN_GIT_SUBCOMMAND),
		unknown: forms.some((form) => form[0] === UNKNOWN_COMMAND),
	};
	lastAnalysed = { command, value };
	return value;
}

/**
 * Commands for which "always allow" may offer a rule for the whole family: build and test
 * runners, and git's everyday subcommands. For anything else the rule is the exact line: a
 * prefix rule on a command this list does not know would allow whatever else that command
 * can do. Such a family does more than read, whatever its words alone do (`git branch`
 * lists, `git branch -d` deletes): the rule offered for a line of it covers that line.
 */
export const FAMILIES_ALWAYS_ALLOW_OFFERS: ReadonlySet<string> = new Set([
	"make", "task", "just", "pytest", "tsc", "eslint", "prettier", "ruff", "mypy", "vitest", "jest",
	"npm run", "npm test", "pnpm run", "pnpm test", "yarn run", "yarn test", "bun run", "bun test",
	"cargo build", "cargo test", "cargo check", "cargo clippy", "cargo fmt", "go build", "go test", "go vet",
	"git add", "git commit", "git checkout", "git switch", "git restore", "git stash", "git branch", "git tag", "git mv",
]);

/**
 * Whether a pattern is a rule for a family of commands that only read (`rg:*`, `du:*`,
 * `git log:*`): the family alone is a read-only invocation, and it is none of the families
 * "always allow" offers for a command that changes something.
 */
function readingFamily(pattern: string): boolean {
	if (!pattern.endsWith(":*")) return false;
	const family = pattern.slice(0, -2).trim().split(/ +/);
	return isReadOnlyInvocation(family) && !FAMILIES_ALWAYS_ALLOW_OFFERS.has(family.join(" "));
}

/**
 * Whether an allow pattern covers one simple command. A rule for a family of commands that
 * read covers what the read-only grammar of the program accepts, anywhere: not the options
 * that start a program, write, or follow links out of a directory. The grammar is asked of
 * the words as written and of the words bash passes (`run`): a pattern on the line is the
 * file names it stands for, one of which may be named like an option. A family that does
 * more than read (`git commit:*`, `make:*`) is every command that starts with its words.
 */
function allowPatternCovers(pattern: string, words: readonly string[], run: readonly string[] | undefined): boolean {
	if (!bashPatternMatches(pattern, words.join(" "))) return false;
	return !readingFamily(pattern) || (run !== undefined && isReadOnlyInvocation(words) && isReadOnlyInvocation(run));
}

/**
 * How a bash rule relates to a command line.
 *   allow     the rule covers every simple command, and nothing hides what else runs;
 *   certain   the line runs a command the rule names;
 *   possible  the line may run one: the words are there, behind something that could run
 *             them, or the rest of a command comes from an input.
 */
function bashRuleMatches(pattern: string | undefined, command: string, how: "allow" | "certain" | "possible"): boolean {
	if (pattern === undefined) return how !== "possible";
	const whole = command.trim();
	const { opaque, segments, certain, possible, openEnded, unknownGit, unknown, globs } = analysed(command);
	if (how === "allow") {
		if (pattern === whole) return true;
		// What a pattern of the line stands for is known where the files are: there a command
		// with one is judged on the words bash passes it (`allowRuleForSegment`). Without one
		// bash passes the words as written.
		return opaque.length === 0 && segments.length > 0 && segments.every((words) => allowPatternCovers(pattern, words, words.some((word) => globs.has(word)) ? undefined : words));
	}
	if (how === "certain") return [whole, ...certain].some((text) => bashPatternMatches(pattern, text));
	if (unknown || (unknownGit && /^git(?:[ :]|$)/.test(pattern))) return true;
	if (possible.some((text) => bashPatternMatches(pattern, text))) return true;
	// Behind xargs the end of the command is not on the line: a rule for a longer command may be met.
	const prefix = pattern.endsWith(":*") ? pattern.slice(0, -2) : pattern.replace(/\*.*$/s, "").trimEnd();
	return openEnded.some((text) => prefix === text || prefix.startsWith(`${text} `));
}

/** The allow rule that covers one simple command of a line. */
export function allowRuleForSegment(rules: readonly Rule[], words: readonly string[], run: readonly string[] | undefined): Rule | undefined {
	return rules.find((rule) => rule.tool === "bash" && (rule.pattern === undefined || allowPatternCovers(rule.pattern, words, run)));
}

/**
 * The first bash rule a command line may meet without it being certain: an over-approximation
 * for ask and deny rules, which must not be dodged by what is put in front of a command.
 */
export function findPossibleBashRule(rules: readonly Rule[], command: string): Rule | undefined {
	return rules.find((rule) => rule.tool === "bash" && bashRuleMatches(rule.pattern, command, "possible"));
}

/** Whether an allow rule names this exact command line, rather than a family of commands. */
export function isExactLineRule(rule: Rule, command: string): boolean {
	return rule.tool === "bash" && rule.pattern === command.trim();
}

function urlHost(input: Record<string, unknown>): string | undefined {
	if (typeof input.url !== "string") return undefined;
	try {
		// A fully qualified name with its trailing dot is the same host.
		return new URL(input.url).hostname.toLowerCase().replace(/\.$/, "");
	} catch {
		return undefined;
	}
}

/**
 * Whether a pattern written as an address allows the address that is fetched. The pattern is
 * read in the parts an address has, and each is compared with its own: a `*` of a text glob
 * also stands for `/`, `.` and `?`, so the words of the pattern compared with the whole
 * address may stand in the path or the query of another site. The host is compared as a host:
 * written out, or `*.` in front of a name for the hosts under it. Any other mark there
 * matches nothing, as does a pattern in which no host can be read.
 */
function addressPatternAllows(pattern: string, fetched: URL): boolean {
	const parts = /^([^:/?#]*):\/\/([^/?#]*)([\s\S]*)$/.exec(pattern);
	if (!parts) return false;
	const [, scheme, host, rest] = parts;
	// A name and a password in front of the host are sent to it: no pattern on a host says which.
	if (fetched.username !== "" || fetched.password !== "") return false;
	if (!matchesTextGlob(scheme, fetched.protocol.slice(0, -1))) return false;
	const under = host.startsWith("*.") ? host.slice(1) : undefined;
	if (/[*?]/.test(under ?? host)) return false;
	if (under === undefined ? fetched.host !== host : !(fetched.host.length > under.length && fetched.host.endsWith(under))) return false;
	return matchesTextGlob(rest, `${fetched.pathname}${fetched.search}${fetched.hash}`);
}

function genericRuleMatches(pattern: string | undefined, call: ToolCall, strict: boolean): boolean {
	if (pattern === undefined) return true;
	if (pattern.startsWith("domain:")) {
		// Compared as the URL parser writes hosts: lower case, an international name in punycode.
		const written = pattern.slice("domain:".length);
		const domain = normalizedHost(written) ?? written.toLowerCase();
		const host = urlHost(call.input);
		return host !== undefined && (host === domain || host.endsWith(`.${domain}`));
	}
	// A pattern on the agent tool names the kind of agent, as Claude Code's `Task(kind)` does.
	if (call.toolName === "agent") {
		const tasks: unknown[] = Array.isArray(call.input.tasks) ? call.input.tasks : [];
		const kinds = [call.input.agent, ...tasks.map((task) => (typeof task === "object" && task !== null ? (task as { agent?: unknown }).agent : undefined))];
		return kinds.some((kind) => typeof kind === "string" && matchesTextGlob(pattern, kind));
	}
	if (typeof call.input.url !== "string") return matchesTextGlob(pattern, JSON.stringify(call.input));
	// An address is fetched as the URL parser writes it, `..` taken out of its path: a rule that
	// allows is held to that one. A rule that refuses or asks covers the address as written too.
	let fetched: URL | undefined;
	try {
		fetched = new URL(call.input.url);
	} catch {
		// Not an address: nothing is fetched, and nothing is allowed.
	}
	if (strict) return fetched !== undefined && addressPatternAllows(pattern, fetched);
	return matchesTextGlob(pattern, call.input.url) || (fetched !== undefined && matchesTextGlob(pattern, fetched.toString()));
}

/**
 * Whether `rule` covers `call`. Allow rules (`kind: "allow"`) match strictly: every simple
 * command of a bash line, and the symlink-resolved path of a file tool. Ask and deny rules
 * match a path on any hit, and a bash line on the commands it certainly runs;
 * `findPossibleBashRule` tells what else it may run.
 */
export function ruleMatches(rule: Rule, call: ToolCall, context: PathContext, kind: keyof RuleSet): boolean {
	const strict = kind === "allow";
	if (rule.tool === "bash") {
		return call.toolName === "bash" && bashRuleMatches(rule.pattern, String(call.input.command ?? ""), strict ? "allow" : "certain");
	}
	// A read deny rule hides the file from every tool that opens it: the edit tool reads what it
	// replaces, and its answers would tell what the file holds.
	const family = rule.tool === "read" ? (kind === "deny" ? FILE_TOOLS : READ_TOOLS) : WRITE_TOOLS.has(rule.tool) ? WRITE_TOOLS : undefined;
	if (family) {
		if (!family.has(call.toolName)) return false;
		if (rule.pattern === undefined) return true;
		const target = targetLocation(call, context.cwd, context.home);
		return target !== undefined && pathRuleMatches(rule.pattern, target, context, strict);
	}
	// A shell command and a file are allowed only by a rule of their own kind, which reads
	// the command or the path: a pattern on tool names would allow them on the text of the call.
	if (strict && (call.toolName === "bash" || FILE_TOOLS.has(call.toolName))) return false;
	return namesTheTool(rule, call.toolName, strict) && genericRuleMatches(rule.pattern, call, strict);
}

export function findMatchingRule(
	rules: readonly Rule[],
	call: ToolCall,
	context: PathContext,
	kind: keyof RuleSet,
): Rule | undefined {
	return rules.find((rule) => ruleMatches(rule, call, context, kind));
}
