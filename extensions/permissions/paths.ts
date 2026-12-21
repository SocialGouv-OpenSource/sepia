/**
 * Path resolution for the permission engine.
 *
 * The engine judges a path, then someone else opens a file: pi's file tools, or a program the
 * shell starts. A spelling that the engine reads as one file and the opener as another is a
 * bypass, so each function here reproduces one opener:
 *
 *   filePath / readPath   what pi's file tools make of their `path` argument
 *   shellPath             what a shell word names before the kernel resolves it
 *   physicalPath          where the kernel ends up, symbolic links and `..` included
 */

import { accessSync, constants, lstatSync, readdirSync, readlinkSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { localWindowsPath, windowsShellPath } from "./desktop.ts";

/** The characters pi turns into a plain space (UNICODE_SPACES in pi's utils/paths.ts). */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
const NARROW_NO_BREAK_SPACE = "\u202F";
/**
 * Longer paths are not resolved: the kernel refuses them, and walking them is slow. The kernel
 * measures the path a program is given, which for a relative word is the word alone: joined to
 * its directory it may be twice as long, and is still followed.
 */
const MAX_PATH_BYTES = 2 * 4096;
const MAX_LINK_HOPS = 40;

/**
 * The absolute path pi's write, edit, grep, find and ls tools act on. A copy of pi's
 * `resolveToCwd`, in the same order: unicode spaces, one leading `@`, `~`, `file://`, and
 * only then a lexical resolve against the working directory. Throws on a malformed file URL,
 * as pi does.
 */
export function filePath(value: string, cwd: string, home: string): string {
	let text = value.replace(UNICODE_SPACES, " ");
	if (text.startsWith("@")) text = text.slice(1);
	if (process.platform === "win32") text = windowsShellPath(text);
	if (text === "~") return path.resolve(home);
	if (text.startsWith("~/") || (process.platform === "win32" && text.startsWith("~\\"))) return path.resolve(path.join(home, text.slice(2)));
	if (/^file:\/\//.test(text)) text = fileURLToPath(text);
	return path.resolve(cwd, text);
}

function exists(file: string): boolean {
	try {
		accessSync(file, constants.F_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * The absolute path pi's read tool opens. When the plain path does not exist, pi tries the
 * spellings macOS uses in file names and takes the first that exists; a copy of pi's
 * `resolveReadPath`.
 */
export function readPath(value: string, cwd: string, home: string): string {
	const resolved = filePath(value, cwd, home);
	if (process.platform === "win32" && !localWindowsPath(resolved)) throw new Error("Non-local or ambiguous Windows path");
	if (exists(resolved)) return resolved;
	const curly = (text: string) => text.replace(/'/g, "\u2019");
	const nfd = resolved.normalize("NFD");
	const variants = [resolved.replace(/ (AM|PM)\./gi, `${NARROW_NO_BREAK_SPACE}$1.`), nfd, curly(resolved), curly(nfd)];
	return variants.find((variant) => variant !== resolved && exists(variant)) ?? resolved;
}

/** The account pi runs under, whose home `~name` names when the name is its own. */
export function ownAccount(): { username: string; homedir: string } | undefined {
	try {
		return os.userInfo();
	} catch {
		return undefined;
	}
}

/**
 * The absolute paths a shell word may name, as written: `.` and `..` are kept, because the
 * kernel applies them after following links. A tilde at its start is what bash makes of it:
 * `~` the home directory, `~+`, `~0` and `~+0` the directory the command runs in, `~-` the one bash came
 * from (the one it was started with, or one the line has been in, which is some directory a
 * command of the line runs in), `~name` the home of that user. A word reaches this without
 * its quotes, so the path it names when the tilde was quoted is one of them too. Undefined
 * when bash would put there a directory this cannot name: the home of another user, an
 * entry of the directory stack.
 */
export function shellPaths(word: string, cwd: string, home: string): string[] | undefined {
	// A path through the directory of the process is one from the directory the program is run in.
	return asBashWritesIt(word, cwd, home)?.map((written) => {
		const noted: Noted = {};
		follow(written, { cwd }, noted);
		return noted.fromThere ?? written;
	});
}

/**
 * What a path leaves to the process that opens it, where it goes through a place /proc gives
 * each process of its own. The rest of the path, from the directory of that process, when the
 * opener given has no directory; `"descriptor"` when it goes on below anything else of that
 * process (a descriptor that is a folder, a thread), which nothing here can name. Undefined
 * for a path every opener reaches alike, and for a descriptor or a file of the process named
 * alone: what a descriptor stands for is what the line opened it on.
 */
export function leftToItsOpener(absolute: string, opener: Opener = {}): { directory: string } | "descriptor" | undefined {
	return placeOf(absolute, opener).left;
}

/**
 * A path followed for its opener, in one walk: the place it reaches, what it leaves to that
 * opener, and every symbolic link the kernel goes through on the way, each as the entry it is
 * (the folder reached so far and the name of the link). Another link put at one of those
 * entries leads the same path elsewhere. `through` is the same path spelled through each of
 * those links, in the same order: the entry of the link, then what the path goes on with
 * behind it. With a folder in the place of that link, that is where the path leads.
 */
export function placeOf(absolute: string, opener: Opener = {}): { physical: string | undefined; left: { directory: string } | "descriptor" | undefined; links: string[]; through: string[] } {
	const links: string[] = [];
	const through: string[] = [];
	const noted: Noted = { links, through };
	const physical = follow(absolute, opener, noted);
	return { physical, left: noted.left, links, through };
}

/** Whether a place is another one or a folder above it, by the text of both paths. */
export const isOrHolds = (place: string, other: string): boolean => other === place || other.startsWith(place === path.sep ? path.sep : `${place}${path.sep}`);

/**
 * Whether what follows an entry of a process in /proc goes on below a place only that process
 * knows: a descriptor that is a folder (`fd/3/x`), a file it has mapped, or the directory, the
 * root or a descriptor of one of its threads. A descriptor named alone is what the line opened
 * it on, and the plain files of a process (`status`, `net/dev`) lead nowhere else.
 */
function goesOnBelowAPlaceOfItsOwn(entry: string | undefined, below: readonly string[]): boolean {
	if (entry === "fd" || entry === "map_files") return below.length > 1;
	if (entry !== "task") return false;
	const of = below[1];
	return of === "cwd" || of === "root" || ((of === "fd" || of === "map_files") && below.length > 3);
}

/** The paths a word may name as bash writes them, a tilde at its start replaced, before any step of them is followed. */
function asBashWritesIt(word: string, cwd: string, home: string): string[] | undefined {
	const written = path.isAbsolute(word) ? word : `${cwd}/${word}`;
	const tilde = /^~([^/]*)(\/.*)?$/.exec(word);
	if (!tilde) return [written];
	const [, name, rest = ""] = tilde;
	if (name === "") return [`${home}${rest}`];
	// `~+`, and the top of the directory stack, are the directory the command runs in.
	if (name === "+" || name === "0" || name === "+0") return [`${cwd}${rest}`, written];
	if (name === "-") return [...(process.env.OLDPWD === undefined ? [] : [`${process.env.OLDPWD}${rest}`]), `${cwd}${rest}`, written];
	const own = ownAccount();
	return own !== undefined && name === own.username ? [`${own.homedir}${rest}`, written] : undefined;
}

/** The first of the paths a shell word may name, for a caller that looks at one place; the word as written when it names none. */
export function shellPath(word: string, cwd: string, home: string): string {
	return shellPaths(word, cwd, home)?.[0] ?? `${cwd}/${word}`;
}

/**
 * Where the kernel ends up for an absolute path: each symbolic link is followed, `..` is
 * applied to the directory actually reached, and a component that does not exist ends the
 * walk with the rest appended as written. A link whose target does not exist therefore
 * resolves to that target, which is the file a write would create.
 *
 * A step through /proc leads each process to a place of its own: its directory, its root,
 * what it has open (`/dev/fd` and `/dev/stdin` lead there). The path is resolved as the
 * process that opens it does: pi itself for its own file tools, or a program a shell line
 * starts, whose directory is the one the line runs it in and whose root is the machine's.
 *
 * Returns undefined when the path cannot be resolved (too long, or a loop of links), and when
 * it goes through what only its opener knows (a descriptor, the directory of a program that
 * is run somewhere this was not told): such a path must never be treated as being inside
 * anything.
 */
export function physicalPath(absolute: string, opener: Opener = {}): string | undefined {
	return follow(absolute, opener);
}

/** The process that opens a path: pi itself, or a program of a shell line, run in a directory that may be known. */
export interface Opener {
	/** pi's own file tools: the kernel answers for this very process. */
	self?: true;
	/** The directory a program of a shell line is run in. */
	cwd?: string;
}

/** Where /proc keeps what belongs to the process that looks: the links the kernel answers for each process apart. */
const OWN_TO_EACH_PROCESS = new Set(["/proc/self", "/proc/thread-self"]);
/** The descriptors every program has: its input, its output and its errors (`/dev/stdin`, `/dev/stdout` and `/dev/stderr` lead to them). */
const STANDARD_STREAMS = new Set(["0", "1", "2"]);

/** What following a path found out besides where it leads. */
interface Noted {
	/** The same path written from the directory or the root of the process it went through. */
	fromThere?: string;
	/** What only the opener knows of it: see `leftToItsOpener`. */
	left?: { directory: string } | "descriptor";
	/** Where the symbolic links met are written down, when they are asked for: see `placeOf`. */
	links?: string[];
	/** Where the path as it goes on behind each of those links is written down, when it is asked for: see `placeOf`. */
	through?: string[];
}

/**
 * A path followed to the place its opener reaches. When it goes through the directory or the
 * root of that process, the same path written from there is noted: one every process resolves
 * alike. When it goes through what only its opener knows, that is noted too.
 */
function follow(absolute: string, opener: Opener, noted: Noted = {}): string | undefined {
	if (Buffer.byteLength(absolute) > MAX_PATH_BYTES) return undefined;
	const windows = process.platform === "win32";
	if (windows) {
		absolute = path.normalize(absolute);
		if (!localWindowsPath(absolute)) return undefined;
	}
	let reached: string = windows ? path.parse(absolute).root : path.sep;
	let pending = (windows ? absolute.slice(reached.length) : absolute).split(path.sep);
	let hops = 0;
	while (pending.length > 0) {
		const segment = pending.shift() as string;
		if (segment === "" || segment === ".") continue;
		if (segment === "..") {
			reached = path.dirname(reached);
			continue;
		}
		const candidate = path.join(reached, segment);
		if (opener.self !== true && OWN_TO_EACH_PROCESS.has(candidate)) {
			while (pending[0] === "" || pending[0] === ".") pending.shift();
			// Two dots lead back to /proc, as from any folder: what follows is read from there.
			if (pending[0] === "..") {
				pending.shift();
				reached = path.dirname(candidate);
				continue;
			}
			const entry = pending.shift();
			// A standard stream named as such is what the redirections of the line make it: a stream of the program, no folder and nothing of the project.
			if (entry === "fd" && STANDARD_STREAMS.has(pending.join(path.sep))) return `${candidate}/fd/${pending[0]}`;
			// Its root is the machine's, its directory the one it is run in; anything else of it (a descriptor, the program itself) is no place this can name.
			const base = entry === "root" ? path.sep : entry === "cwd" ? opener.cwd : undefined;
			if (base === undefined) {
				// A descriptor or a file of the process named alone is what the line made it; what goes on below one is a place of the opener's.
				const below = pending.filter((part) => part !== "" && part !== ".");
				if (entry === "cwd") noted.left = { directory: pending.join(path.sep) };
				else if (goesOnBelowAPlaceOfItsOwn(entry, below)) noted.left = "descriptor";
				return undefined;
			}
			// What follows is kept as written: two dots are taken after the links, by whoever resolves it.
			noted.fromThere = pending.length === 0 ? base : `${base === path.sep ? "" : base}${path.sep}${pending.join(path.sep)}`;
			reached = path.sep;
			pending = [...base.split(path.sep), ...pending];
			continue;
		}
		let isLink: boolean;
		try {
			// Missing rule paths are common: preserve the lexical fallback without creating an exception.
			const entry = lstatSync(candidate, { throwIfNoEntry: false });
			if (entry === undefined) return path.join(candidate, ...pending);
			isLink = entry.isSymbolicLink();
		} catch {
			if (windows) return undefined;
			// Nothing here: what follows would be created, or fail, exactly as written.
			return path.join(candidate, ...pending);
		}
		if (!isLink) {
			reached = candidate;
			continue;
		}
		noted.links?.push(candidate);
		// Native desktop project operations do not follow junctions.
		if (windows) return undefined;
		noted.through?.push(path.join(candidate, ...pending));
		if (++hops > MAX_LINK_HOPS) return undefined;
		const target = readlinkSync(candidate);
		if (path.isAbsolute(target)) reached = path.sep;
		pending = [...target.split(path.sep), ...pending];
	}
	return reached;
}

/**
 * Whether bash may read a pattern in a word, or in one component of a path: `*`, `?`, or a
 * `[` that a `]` follows before the next slash. A `[` that nothing closes is the character
 * itself for bash, as in the commands `[` and `[[`.
 */
export const mayHoldAPattern = (word: string): boolean => /[*?]|\[[^/]*\]/.test(word);
/** Beyond this many results an expansion is given up. */
const MAX_GLOB_RESULTS = 500;

/**
 * One path component of a shell glob as a pattern over a file name: a superset of what bash
 * matches. From the first `[` that a `]` closes, anything matches: the word reaches this code
 * without its quotes, so the members of a set, its negation and where it ends cannot be read
 * back from it.
 */
function componentPattern(component: string): RegExp {
	const lastClosing = component.lastIndexOf("]");
	let source = "";
	let index = 0;
	for (const char of component) {
		if (char === "[" && index < lastClosing) {
			source += ".*";
			break;
		}
		index += char.length;
		if (char === "*") source += ".*";
		else if (char === "?") source += ".";
		else source += char.replace(/[.+^${}()|\\[\]/]/g, "\\$&");
	}
	// By character: one that takes two units of a string is one character for `?`.
	return new RegExp(`^${source}$`, "su");
}

/**
 * What bash may expand an unquoted word to, each name spelled as bash spells it: relative
 * when the word is, with `~/` replaced by the home directory. An over-approximation of what
 * any bash does with its default options:
 * - a bracket expression matches anything, since a word arrives without its quotes;
 * - `?` is a character where bash reads characters and a byte where it reads bytes;
 * - a pattern that starts with a dot also stands for `.` and `..`, which shells older than
 *   5.2 match.
 * Names that start with a dot are left out unless the pattern starts with one, as bash
 * does; `hidden` lists them all, for a line that changes how bash expands (`shopt`,
 * `GLOBIGNORE`). Empty when nothing matches, in which case bash keeps the word as it is.
 * Undefined when the expansion cannot be listed: too many names, or a name that is not
 * valid text, which bash passes as bytes that no string here spells.
 */
export function expandWord(word: string, cwd: string, home: string, hidden = false): string[] | undefined {
	if (!mayHoldAPattern(word)) return [word];
	const tilde = word.startsWith("~/");
	const relative = !tilde && !path.isAbsolute(word);
	// Only the word is a pattern: the directory it starts from is taken as it is.
	const base = tilde ? home : relative ? cwd : "";
	let prefixes = [base];
	for (const component of (tilde ? word.slice(2) : word).split("/")) {
		if (component === "") continue;
		if (!mayHoldAPattern(component)) {
			prefixes = prefixes.map((prefix) => `${prefix}/${component}`);
			continue;
		}
		const matcher = componentPattern(component);
		const dotted = component.startsWith(".");
		const next: string[] = [];
		for (const prefix of prefixes) {
			// bash lists the folder itself, from the directory the line is in.
			const directory = physicalPath(prefix === "" ? "/" : prefix, { cwd });
			if (directory === undefined) return undefined;
			let entries: Buffer[];
			try {
				entries = readdirSync(directory, { encoding: "buffer" });
			} catch {
				continue;
			}
			const names = dotted ? [".", ".."] : [];
			for (const entry of entries) {
				const name = entry.toString("utf8");
				if (!Buffer.from(name, "utf8").equals(entry)) return undefined;
				if (name.startsWith(".") && !dotted && !hidden) continue;
				// A shell that reads bytes counts each byte of a character for one `?`.
				if (matcher.test(name) || matcher.test(entry.toString("latin1"))) names.push(name);
			}
			for (const name of names) {
				if ((name === "." || name === "..") && !matcher.test(name)) continue;
				next.push(`${prefix}/${name}`);
				if (next.length > MAX_GLOB_RESULTS) return undefined;
			}
		}
		if (next.length === 0) return [];
		prefixes = next;
	}
	return relative ? prefixes.map((match) => match.slice(base.length + 1)) : prefixes;
}

/** A location as the engine sees it: the path as resolved by its opener, and where that leads. */
export interface Location {
	/** Absolute path before symbolic links are followed. */
	lexical: string;
	/** Absolute path the kernel reaches, or undefined when it cannot be determined. */
	physical: string | undefined;
	/** The path goes on below a place only its opener knows (a descriptor that is a folder): no rule can be tried against where it leads. */
	unnamed?: true;
	/** An entry a copy or a move puts something else at than a file or a listed folder: a link, or a tree that cannot be listed. */
	replaced?: true;
}

/** The location of a path pi itself opens, for its own file tools: this very process follows it. */
export function locate(lexical: string): Location {
	return { lexical, physical: physicalPath(lexical, { self: true }) };
}

/** Whether a location is certainly inside one of the roots. An unresolvable location never is. */
export function isInside(location: Location, roots: readonly string[]): boolean {
	const target = location.physical;
	if (target === undefined) return false;
	return roots.some((root) => target === root || target.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
}
