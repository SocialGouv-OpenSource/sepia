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
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** The characters pi turns into a plain space (UNICODE_SPACES in pi's utils/paths.ts). */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
const NARROW_NO_BREAK_SPACE = "\u202F";
/** Longer paths are not resolved: the kernel refuses them, and walking them is slow. */
const MAX_PATH_BYTES = 4096;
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
	if (text === "~") return path.resolve(home);
	if (text.startsWith("~/")) return path.resolve(path.join(home, text.slice(2)));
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
	if (exists(resolved)) return resolved;
	const curly = (text: string) => text.replace(/'/g, "\u2019");
	const nfd = resolved.normalize("NFD");
	const variants = [resolved.replace(/ (AM|PM)\./gi, `${NARROW_NO_BREAK_SPACE}$1.`), nfd, curly(resolved), curly(nfd)];
	return variants.find((variant) => variant !== resolved && exists(variant)) ?? resolved;
}

/**
 * The absolute path a shell word names, as written: `~` and `~/` become the home directory,
 * and `.` and `..` are kept, because the kernel applies them after following links. Other
 * tilde forms are not handled here; the bash analysis treats them as opaque.
 */
export function shellPath(word: string, cwd: string, home: string): string {
	if (word === "~") return home;
	if (word.startsWith("~/")) return `${home}/${word.slice(2)}`;
	return path.isAbsolute(word) ? word : `${cwd}/${word}`;
}

/**
 * Where the kernel ends up for an absolute path: each symbolic link is followed, `..` is
 * applied to the directory actually reached, and a component that does not exist ends the
 * walk with the rest appended as written. A link whose target does not exist therefore
 * resolves to that target, which is the file a write would create.
 *
 * Returns undefined when the path cannot be resolved (too long, or a loop of links): such a
 * path must never be treated as being inside anything.
 */
export function physicalPath(absolute: string): string | undefined {
	if (Buffer.byteLength(absolute) > MAX_PATH_BYTES) return undefined;
	let pending = absolute.split(path.sep);
	let reached: string = path.sep;
	let hops = 0;
	while (pending.length > 0) {
		const segment = pending.shift() as string;
		if (segment === "" || segment === ".") continue;
		if (segment === "..") {
			reached = path.dirname(reached);
			continue;
		}
		const candidate = path.join(reached, segment);
		let isLink: boolean;
		try {
			isLink = lstatSync(candidate).isSymbolicLink();
		} catch {
			// Nothing here: what follows would be created, or fail, exactly as written.
			return path.join(candidate, ...pending);
		}
		if (!isLink) {
			reached = candidate;
			continue;
		}
		if (++hops > MAX_LINK_HOPS) return undefined;
		const target = readlinkSync(candidate);
		if (path.isAbsolute(target)) reached = path.sep;
		pending = [...target.split(path.sep), ...pending];
	}
	return reached;
}

const GLOB_CHARACTERS = /[*?[]/;
/** Beyond this many results an expansion is given up. */
const MAX_GLOB_RESULTS = 500;

/** One path component of a shell glob as a pattern over a file name. */
function componentPattern(component: string): RegExp {
	let source = "";
	for (let index = 0; index < component.length; index++) {
		const char = component[index];
		if (char === "*") source += ".*";
		else if (char === "?") source += ".";
		else if (char === "[") {
			// A bracket right after the opening one is a member of the set, not its end.
			const close = component.indexOf("]", index + 2);
			if (close === -1) {
				source += "\\[";
				continue;
			}
			source += `[${component.slice(index + 1, close).replace(/\\/g, "\\\\").replace(/^!/, "^")}]`;
			index = close;
		} else source += char.replace(/[.+^${}()|\\\]]/g, "\\$&");
	}
	try {
		return new RegExp(`^${source}$`, "s");
	} catch {
		// A set this cannot express: every name is then a possible match.
		return /^.*$/s;
	}
}

/**
 * The absolute paths an unquoted shell glob may expand to. An over-approximation: names that
 * start with a dot are included, which bash leaves out unless the pattern starts with one.
 * Returns undefined when the expansion cannot be enumerated; the location is then unknown.
 */
export function expandGlob(absolutePattern: string): string[] | undefined {
	if (!GLOB_CHARACTERS.test(absolutePattern)) return [absolutePattern];
	let prefixes = [""];
	for (const component of absolutePattern.split("/").slice(1)) {
		if (!GLOB_CHARACTERS.test(component)) {
			prefixes = prefixes.map((prefix) => `${prefix}/${component}`);
			continue;
		}
		const matcher = componentPattern(component);
		const next: string[] = [];
		for (const prefix of prefixes) {
			const directory = physicalPath(prefix === "" ? "/" : prefix);
			if (directory === undefined) return undefined;
			let names: string[];
			try {
				names = readdirSync(directory);
			} catch {
				continue;
			}
			for (const name of names) {
				if (!matcher.test(name)) continue;
				next.push(`${prefix}/${name}`);
				if (next.length > MAX_GLOB_RESULTS) return undefined;
			}
		}
		if (next.length === 0) return [];
		prefixes = next;
	}
	return prefixes;
}

/** A location as the engine sees it: the path as resolved by its opener, and where that leads. */
export interface Location {
	/** Absolute path before symbolic links are followed. */
	lexical: string;
	/** Absolute path the kernel reaches, or undefined when it cannot be determined. */
	physical: string | undefined;
}

export function locate(lexical: string): Location {
	return { lexical, physical: physicalPath(lexical) };
}

/** Whether a location is certainly inside one of the roots. An unresolvable location never is. */
export function isInside(location: Location, roots: readonly string[]): boolean {
	const target = location.physical;
	if (target === undefined) return false;
	return roots.some((root) => target === root || target.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
}
