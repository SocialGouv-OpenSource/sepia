import { text as p, render, type Value, type Text } from "../shared/presentation.ts";
/**
 * Where git finds its repository, and whether that repository makes it run anything but git.
 *
 * `git status`, `git log` or `git diff` only read, as far as git runs nothing else. What it
 * runs is not on the command line: it is in the configuration and the hooks of the repository
 * git discovers from the directory it is started in (a file-system monitor, a diff driver, a
 * signature program, a pager, a hook that a refreshed index triggers). Two things are checked,
 * both on files, both when the command is judged:
 * - the repository is under a `.git`, where every write is asked about. A git directory under
 *   any other name is a folder like another, which a session may have written unasked;
 * - its configuration holds nothing but keys known to run nothing, to open no file of their
 *   choosing and to reach no other machine, and no hook that a read-only command triggers.
 *   The list is of what is known to be inert: a key that is not in it makes git an ordinary
 *   command in that repository. `test/guarantee/git.ts` sets every key of it to values that
 *   would show if git honoured them, and runs the read-only commands of the table;
 * - the same holds for every repository the index records as checked out inside this one,
 *   and for every one kept under the `modules` of the git directory, which git opens by the
 *   name of a submodule whether or not it is checked out: git looks into a submodule with
 *   that repository's own configuration and hooks.
 * Every path a repository names (the directory a `.git` file points to, the one a work tree
 * shares, a work tree, a folder of hooks) is reached as git reaches it: links are followed
 * and `..` is taken after them, never off the text. git is another process: a step through
 * /proc leads each process to a place of its own (its directory, what it has open), so a path
 * that takes one is a place this cannot name, and the repository is then asked about.
 * The configuration of the user and of the system is the user's own and is not read here:
 * what it names for git to start is the user's choice. The filter of Git LFS starts git-lfs
 * on a line that only reads, and git-lfs reads the `lfs` keys of the repository. Where such a
 * name leads is not the user's choice: git finds it through the PATH it inherits, where a
 * folder of the workspace may stand, a relative path is read from the top of the work tree,
 * and so is a relative folder of hooks. `started-by-itself.ts` reads the words of that
 * configuration, and the engine looks each up as git does, from the places git works from
 * (`workedFrom`).
 */
import { accessSync, constants, type Dirent, lstatSync, readdirSync, readlinkSync, statSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { readRegularBytes } from "../shared/regular-file.ts";

/**
 * Keys that run no program, open no file of their choosing and reach no other machine, by
 * section. Names are lower case. "any" is for the sections whose every key only changes what
 * git prints, or is read by a program no read-only line starts (`gui`). A section another
 * program reads on a read-only line is a list of its own: `lfs` holds what git-lfs writes
 * into a repository by itself and the keys it takes from a file of the project, but the ones
 * that name another machine.
 */
export const INERT: Readonly<Record<string, ReadonlySet<string> | "any">> = {
	core: new Set([
		"repositoryformatversion", "filemode", "bare", "logallrefupdates", "ignorecase", "precomposeunicode", "symlinks", "autocrlf", "eol", "safecrlf",
		"editor", "sshcommand", "askpass",
		"quotepath", "abbrev", "compression", "loosecompression", "bigfilethreshold", "untrackedcache", "preloadindex", "checkstat", "trustctime",
		"protectntfs", "protecthfs", "longpaths", "sparsecheckout", "sparsecheckoutcone", "commitgraph", "multipackindex", "fscache",
		"whitespace", "warnambiguousrefs", "sharedrepository", "ignorestat", "deltabasecachelimit", "packedgitlimit", "packedgitwindowsize",
	]),
	remote: new Set(["url", "fetch", "pushurl", "push", "tagopt", "prune", "prunetags", "mirror", "skipdefaultupdate", "skipfetchall", "gh-resolved"]),
	branch: new Set(["remote", "merge", "rebase", "pushremote", "description", "mergeoptions", "vscode-merge-base", "gh-merge-base", "autosetupmerge", "autosetuprebase", "sort"]),
	user: "any",
	author: "any",
	committer: "any",
	init: new Set(["defaultbranch"]),
	pull: new Set(["rebase", "ff"]),
	push: new Set(["default", "autosetupremote", "followtags"]),
	fetch: new Set(["prune", "prunetags", "parallel", "output", "fsckobjects"]),
	rebase: new Set(["autostash", "autosquash", "updaterefs", "stat"]),
	merge: new Set(["ff", "conflictstyle", "stat", "log", "renames", "renamelimit", "autostash", "verbosity", "defaulttoupstream", "suppressdest", "tool", "guitool", "name", "driver", "recursive"]),
	diff: new Set([
		"renames", "renamelimit", "algorithm", "colormoved", "colormovedws", "mnemonicprefix", "noprefix", "context", "interhunkcontext",
		"ignoresubmodules", "wserrorhighlight", "statgraphwidth", "statnamewidth", "indentheuristic", "relative", "tool", "guitool",
		// Of a driver named in the attributes: the patterns it reads a hunk with. What it runs (`textconv`, `command`) is not here.
		"xfuncname", "wordregex",
	]),
	log: new Set(["date", "decorate", "abbrevcommit", "follow", "mailmap", "excludedecoration", "initialdecorationset", "graphcolors", "showroot"]),
	tag: new Set(["sort", "forcesignannotated", "gpgsign"]),
	commit: new Set(["gpgsign", "verbose", "status", "cleanup", "template"]),
	gpg: new Set(["format"]),
	pack: new Set(["threads", "windowmemory", "compression"]),
	submodule: new Set(["url", "active", "branch", "ignore", "fetchrecursesubmodules", "update"]),
	status: new Set(["showuntrackedfiles", "relativepaths", "short", "branch", "showstash", "renames", "renamelimit", "aheadbehind", "displaycommentprefix"]),
	blame: new Set(["showemail", "showroot", "blankboundary", "coloring", "date", "markunblamablelines", "markignoredlines"]),
	grep: new Set(["linenumber", "column", "patterntype", "extendedregexp", "threads", "fullname"]),
	gc: new Set(["auto", "autopacklimit", "autodetach", "pruneexpire", "reflogexpire", "reflogexpireunreachable"]),
	maintenance: new Set(["auto", "strategy"]),
	index: new Set(["version", "threads", "skiphash"]),
	feature: new Set(["manyfiles", "experimental"]),
	extensions: new Set(["worktreeconfig"]),
	rerere: new Set(["enabled", "autoupdate"]),
	http: new Set(["sslverify", "proxy", "postbuffer", "extraheader", "version"]),
	url: new Set(["insteadof", "pushinsteadof"]),
	credential: "any",
	difftool: "any",
	mergetool: "any",
	sequence: new Set(["editor"]),
	alias: "any",
	color: "any",
	column: "any",
	advice: "any",
	lfs: new Set(["repositoryformatversion", "access", "locksverify", "fetchinclude", "fetchexclude", "allowincompletepush", "skipdownloaderrors"]),
	gui: "any",
};

/** Keys that tell git to sign what a line makes: it then starts the program that signs, with the key the configuration names. */
export const TELLS_GIT_TO_SIGN: ReadonlySet<string> = new Set(["commit.gpgsign", "tag.gpgsign", "tag.forcesignannotated"]);

/**
 * Keys of the list above that a command which does more than read honours by starting a
 * program that is not on the line: an alias, an editor, a helper, a tool, a driver of the
 * configuration's choosing, the program that signs a commit or a tag with the key the
 * configuration names, and the options a merge is given for a branch, which may ask for any
 * of these. They are inert for a line that only reads, and not for any other git line.
 */
const RUN_BY_A_COMMAND_THAT_WRITES = new Set([
	"alias", "credential", "difftool", "mergetool", "core.editor", "core.sshcommand", "core.askpass", "sequence.editor", "diff.tool", "diff.guitool", "merge.tool", "merge.guitool", "merge.driver",
	"submodule.update", "branch.mergeoptions", ...TELLS_GIT_TO_SIGN,
]);

/** The options kept for the merges of a branch that start nothing: any other one may sign, verify a signature, open the editor or name a strategy, which is a program. */
const MERGE_OPTIONS_THAT_START_NOTHING = new Set(["--ff", "--no-ff", "--ff-only", "--commit", "--no-commit", "--squash", "--no-squash", "--log", "--no-log", "--stat", "--no-stat", "--summary", "--no-summary", "-n", "--no-edit"]);

/**
 * The hooks a command which only reads may trigger. git refreshes the index when it looks at
 * the work tree (`post-index-change`), and writes a ref when a driver that turns a file into
 * text keeps what it made (`reference-transaction`: a diff, a log, a show or a blame then
 * commits under `refs/notes/textconv`). The names are the ones the real git is seen to
 * start with every hook it documents in its folder of hooks (`test/git-repository.test.ts`).
 * Each counts whatever the configuration says of such a driver: no key is read for it.
 */
const HOOKS_OF_A_READ: readonly string[] = ["post-index-change", "reference-transaction"];


/**
 * A hook of a folder of hooks that a command which only reads triggers, where something
 * stands under its name: the file git would start. A file that may not be run counts too:
 * git starts it once it may, and a line that changes the rights of a file names no hook.
 * Every folder of hooks is asked through here: the one of a repository, the one its
 * configuration names, and the one the configuration git reads besides it names.
 */
const hookOfARead = (folder: string, keepsText: boolean): string | undefined =>
	(keepsText ? HOOKS_OF_A_READ : ["post-index-change"]).map((hook) => `${folder}/${hook}`).find((file) => kind(file) !== "missing");

/** Why git is not read-only where a folder of hooks holds such a hook, said by the name of the hook. */
const hasAHookOfARead = (hook: string): Value => p("reason.git.hook", { hook: hook.slice(hook.lastIndexOf("/") + 1) });

/** A configuration or a pointer larger than this is not one git was given by a person or a tool. */
const LARGEST_TEXT = 1 << 20;

/**
 * A step of a path that the kernel answers for each process apart: /proc, where a process
 * finds its own directory, its root and what it has open (`/dev/fd` and `/dev/stdin` lead
 * there), and a path that starts from the directory of the process. git is not this process.
 */
class OwnToEachProcess extends Error {}

/** As many links as the kernel follows on the way to one place. */
const MOST_LINKS = 40;

/** The paths reached during one look at a repository, so that a folder many files are looked for in is walked once. Unset outside a look. */
let reachedInThisLook: Map<string, string> | undefined;

/** One look at a repository: nothing is kept from it for the next, which may find other files. */
function inOneLook<T>(look: () => T): T {
	if (reachedInThisLook !== undefined) return look();
	reachedInThisLook = new Map();
	try {
		return look();
	} finally {
		reachedInThisLook = undefined;
	}
}

/**
 * A path as every process reaches it: links followed, `..` taken after them, as the kernel
 * does. Throws when it leads nowhere, and when a step of it is one the kernel answers for
 * each process apart: where git ends up from there is not known here.
 */
export function reached(place: string, links = { left: MOST_LINKS }): string {
	if (!place.startsWith("/")) throw new OwnToEachProcess(place);
	let real = "/";
	let text = "";
	for (const part of place.split("/")) {
		if (part === "" || part === ".") {
			// A name that stands for the folder itself: the kernel takes it of a folder, and of nothing else.
			if (text !== "" && !lstatSync(real).isDirectory()) throw Object.assign(new Error(`not a directory: ${real}`), { code: "ENOTDIR" });
			continue;
		}
		text += `/${part}`;
		const known = reachedInThisLook?.get(text);
		real = known ?? stepFrom(real, part, links);
		if (known === undefined) reachedInThisLook?.set(text, real);
	}
	return real;
}

/** One name further from a place already reached. */
function stepFrom(real: string, part: string, links: { left: number }): string {
	if (part === "..") {
		// The kernel takes the two dots of a folder, and of nothing else.
		if (!lstatSync(real).isDirectory()) throw Object.assign(new Error(`not a directory: ${real}`), { code: "ENOTDIR" });
		return path.dirname(real);
	}
	const next = real === "/" ? `/${part}` : `${real}/${part}`;
	if (next === "/proc") throw new OwnToEachProcess(next);
	const own = lstatSync(next);
	if (!own.isSymbolicLink()) return next;
	if (--links.left < 0) throw Object.assign(new Error(`too many links: ${next}`), { code: "ELOOP" });
	const target = readlinkSync(next);
	return reached(target.startsWith("/") ? target : `${real}/${target}`, links);
}

/** Whether a path could not be reached because nothing is there, for any process. */
function leadsNowhere(error: unknown): boolean {
	const code = (error as NodeJS.ErrnoException).code;
	return code === "ENOENT" || code === "ENOTDIR";
}

/** A path a repository names from a base, as git hands it to the kernel: put after the base, never normalised. */
const from = (base: string, named: string): string => (named.startsWith("/") ? named : `${base}/${named}`);

/** An index larger than this is not parsed: what it records as checked out is then unknown. */
const LARGEST_INDEX = 1 << 28;

/** How deep a repository checked out inside another is followed. */
const DEEPEST_SUBMODULE = 8;

/**
 * What stands at a path, a link counted for what it leads to. A link that leads nowhere is
 * still there, which is all git asks of HEAD. Anything that is neither a regular file nor a
 * directory (a pipe, a device), and anything that cannot be looked at, is unknown: a path
 * that goes through /proc among them, which leads git elsewhere than this process.
 */
function kind(file: string): "file" | "directory" | "missing" | "unknown" {
	let place: string;
	try {
		place = `${reached(path.dirname(file))}/${path.basename(file)}`;
	} catch (error) {
		return leadsNowhere(error) ? "missing" : "unknown";
	}
	try {
		const own = lstatSync(place, { throwIfNoEntry: false });
		if (own === undefined) return "missing";
		if (!own.isSymbolicLink()) return own.isDirectory() ? "directory" : own.isFile() ? "file" : "unknown";
	} catch {
		return "unknown";
	}
	try {
		const led = statSync(reached(place));
		return led.isDirectory() ? "directory" : led.isFile() ? "file" : "unknown";
	} catch (error) {
		return leadsNowhere(error) ? "file" : "unknown";
	}
}

/** The text of a file `kind` found regular, undefined when it is larger than a text git is given, is no regular file by the time it is read, or cannot be read. */
function textOf(file: string): string | undefined {
	let real: string;
	try {
		real = reached(file);
	} catch {
		return undefined;
	}
	const read = readRegularBytes(real, LARGEST_TEXT);
	return "bytes" in read ? read.bytes.toString("utf8") : undefined;
}

/** Whether a directory holds something of a git directory: wider than git's own test, for what git might take in some state this does not read. */
function looksLikeGitDirectory(directory: string): boolean {
	return kind(path.join(directory, "HEAD")) !== "missing" && (kind(path.join(directory, "objects")) !== "missing" || kind(path.join(directory, "commondir")) !== "missing");
}

/** git's own test of HEAD: a link whose text starts with `refs/`, or a file that names a ref under `refs/` or a commit. */
function headIsValid(file: string): boolean {
	try {
		const place = `${reached(path.dirname(file))}/${path.basename(file)}`;
		const own = lstatSync(place);
		if (own.isSymbolicLink()) return readlinkSync(place).startsWith("refs/");
		if (!own.isFile()) return false;
		// git reads 255 bytes of it, and passes over its own blanks after `ref:`.
		const read = readRegularBytes(place, 255, { cut: true });
		if (!("bytes" in read)) return false;
		const text = read.bytes.toString("latin1");
		const ref = /^ref:[ \t\n\r]*(.*)/s.exec(text);
		return ref ? ref[1].startsWith("refs/") : /^[0-9a-f]{40}(?:[0-9a-f]{24})?(?![0-9a-f])/.test(text);
	} catch {
		return false;
	}
}

/**
 * Whether the kernel lets a process of this user enter a path, which is all git asks of the
 * objects and the refs of a git directory. A path each process reaches apart is not one that
 * may be: the folder is then one this cannot tell, by the wider test.
 */
function mayBeEntered(place: string): boolean {
	try {
		accessSync(reached(place), constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * A text without the line ends that close it, which is how git takes the path a file of a
 * repository holds. Each character is looked at once: such a file may be a megabyte of line
 * ends in front of a word.
 */
function withoutClosingLineEnds(text: string): string {
	let end = text.length;
	while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r")) end--;
	return text.slice(0, end);
}

/** The path a `commondir` file holds, as git takes it: the text but for the line ends that close the file. A blank is part of the name. */
function sharedDirectoryIn(text: string | undefined): string | undefined {
	return text === undefined ? undefined : withoutClosingLineEnds(text);
}

/** git's own test of a git directory: a valid HEAD, and directories of objects and of refs under the directory it shares. */
function isGitDirectory(directory: string): boolean {
	if (!headIsValid(`${directory}/HEAD`)) return false;
	const shared = kind(`${directory}/commondir`) === "file" ? sharedDirectoryIn(textOf(`${directory}/commondir`)) : undefined;
	const common = shared === undefined || shared === "" ? directory : from(directory, shared);
	// git asks whether it may enter them, not what they are.
	return mayBeEntered(`${common}/objects`) && mayBeEntered(`${common}/refs`);
}

/**
 * What a folder is to git: the git directory it takes, one it passes over, or one this
 * cannot tell (git's test and the wider one disagree: which repository git ends in is then
 * a guess, and a guess is not what a read-only command is let through on).
 */
function gitDirectoryAt(directory: string): "taken" | "passed over" | "unknown" {
	if (isGitDirectory(directory)) return "taken";
	return looksLikeGitDirectory(directory) ? "unknown" : "passed over";
}

/** What git writes in front of the path in a file named `.git`: these very characters, or the file is no pointer. */
const POINTER = "gitdir: ";

/**
 * The git directory git uses when it is started in `directory`, with the top of the work tree
 * it belongs to: `.git` in the directory or above it, what a file named `.git` points to, or
 * the directory itself when it is a git directory. "none" when there is none up to the root,
 * "unknown" when a step of the search cannot be looked at.
 */
export function discover(directory: string): { gitDirectory: string; top: string } | "none" | "unknown" {
	let current = path.resolve(directory);
	for (;;) {
		const dot = path.join(current, ".git");
		const found = kind(dot);
		if (found === "unknown") return "unknown";
		if (found === "directory") {
			const here = gitDirectoryAt(dot);
			if (here === "unknown") return "unknown";
			if (here === "taken") return { gitDirectory: dot, top: current };
		}
		if (found === "file") {
			// git takes for the path everything after the prefix but the line ends that close the file.
			const text = textOf(dot);
			if (text === undefined || !text.startsWith(POINTER)) return "unknown";
			const pointer = withoutClosingLineEnds(text.slice(POINTER.length));
			if (pointer === "" || pointer.includes("\ufffd")) return "unknown";
			// The path goes to the kernel as it stands: `..` after a link leads where the link does.
			try {
				return { gitDirectory: reached(from(current, pointer)), top: current };
			} catch {
				return "unknown";
			}
		}
		const bare = gitDirectoryAt(current);
		if (bare === "unknown") return "unknown";
		if (bare === "taken") return { gitDirectory: current, top: current };
		const parent = path.dirname(current);
		if (parent === current) return "none";
		current = parent;
	}
}

/** Whether a path, as the kernel reaches it, is under a directory named `.git`: where a write is always asked about. */
function underDotGit(place: string): string | undefined {
	let real: string;
	try {
		real = reached(place);
	} catch {
		return undefined;
	}
	return real.split(path.sep).includes(".git") ? real : undefined;
}

/** Whether a place, as the kernel reaches it, is one of some folders or under one. */
function insideOneOf(place: string, folders: readonly string[]): boolean {
	return folders.some((folder) => {
		try {
			const real = reached(folder);
			return place === real || place.startsWith(`${real}${path.sep}`);
		} catch {
			return false;
		}
	});
}

/**
 * Whether a git directory outside the project is the one git keeps for a work tree it added
 * at `top`: it holds a file `gitdir` that names the very `.git` of that work tree. A pointer
 * written to the directory of another work tree, or to any repository, has no such answer.
 */
function registersTheWorkTree(gitDirectory: string, top: string): boolean {
	const file = `${gitDirectory}/gitdir`;
	if (kind(file) !== "file") return false;
	const named = sharedDirectoryIn(textOf(file));
	if (named === undefined || named === "" || path.basename(named) !== ".git") return false;
	return samePlace(path.dirname(from(gitDirectory, named)), top);
}

/**
 * Whether a git directory outside the project is the one git keeps for a submodule it checked
 * out at `top`: it lies under the `modules` of the repository the folder above `top` is in,
 * and its own configuration names `top` as its work tree, which `git submodule` writes there.
 * The module of another repository has neither answer, whatever points at it.
 */
function registersTheSubmodule(gitDirectory: string, top: string): boolean {
	const above = discover(path.dirname(top));
	const holder = typeof above === "object" ? reachedOrUndefined(above.gitDirectory) : undefined;
	if (holder === undefined || !gitDirectory.startsWith(`${holder}/modules/`)) return false;
	const file = `${gitDirectory}/config`;
	const text = kind(file) === "file" ? textOf(file) : undefined;
	const entries = text === undefined ? undefined : entriesOf(text);
	// git takes the last value a configuration gives a key.
	const named = entries?.filter((entry) => entry.section === "core" && entry.key === "worktree").pop()?.value;
	return named !== undefined && samePlace(from(gitDirectory, named), top);
}

/** A path as the kernel reaches it, or undefined when it cannot be reached. */
function reachedOrUndefined(place: string): string | undefined {
	try {
		return reached(place);
	} catch {
		return undefined;
	}
}

/** Whether two paths lead to the same place. False when either cannot be reached. */
function samePlace(one: string, other: string): boolean {
	try {
		return reached(one) === reached(other);
	} catch {
		return false;
	}
}

/**
 * Whether a configuration file of a repository holds nothing but keys known to run nothing.
 * Anything this does not read for certain (a value continued on the next line, a quoted
 * value for the folder of hooks) counts against it, and so does a work tree it names, which
 * only the place itself can clear.
 */
export function isInertConfig(text: string): boolean {
	const places = placesNamedBy(text);
	return !("key" in places) && places.workTree === undefined;
}

/** Whether a character is one of the blanks git takes off the ends of a line of a configuration: a space, a tab, a carriage return. */
const isGitBlank = (character: string): boolean => character === " " || character === "\t" || character === "\r";

/**
 * A line of a configuration without the blanks git takes off its ends. Any other blank is a
 * character of the line. Each character is looked at once: a line may be a megabyte of blanks
 * between two words.
 */
export function withoutGitBlanks(line: string): string {
	let start = 0;
	let end = line.length;
	while (start < end && isGitBlank(line[start])) start++;
	while (end > start && isGitBlank(line[end - 1])) end--;
	return line.slice(start, end);
}

/** A path whose tilde git replaces by the home: `~` alone and `~/…`. Any other path is as written. */
const inTheHome = (named: string, home: string): string => (named === "~" ? home : named.startsWith("~/") ? path.join(home, named.slice(2)) : named);

/** The value of a key that names a place, when it is one this reads as git does. */
const PLAIN_PATH_VALUE = /^[A-Za-z0-9._/~+@%-]+(?: [A-Za-z0-9._/~+@%-]+)*$/;

/**
 * The two places an inert configuration may name, which are then looked at: the folder of
 * hooks and the work tree. When the configuration is not inert, what in it is not known.
 */
function placesNamedBy(text: string): { hooks?: string; workTree?: string } | Text {
	let section = "";
	/** The section as its header writes it, the part between quotes included. */
	let named = "";
	const places: { hooks?: string; workTree?: string } = {};
	for (const raw of text.split("\n")) {
		let line = withoutGitBlanks(raw);
		if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
		if (line.endsWith("\\")) return p("reason.git.continuedValue");
		if (line.startsWith("[")) {
			const header = /^\[[ \t]*([A-Za-z0-9-]+)(?:[ \t]+"((?:[^"\\]|\\.)*)")?[ \t]*\][ \t]*(.*)$/.exec(line);
			if (!header) return p("reason.git.unreadSection");
			section = header[1].toLowerCase();
			named = header[2] === undefined ? section : `${section}.${header[2]}`;
			line = header[3];
			if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
		}
		const entry = /^([A-Za-z][A-Za-z0-9-]*)[ \t]*(?:=[ \t]*(.*))?$/.exec(line);
		if (!entry) return p("reason.git.unreadLine");
		const key = entry[1].toLowerCase();
		// Where the work tree is decides which files git reads: the key is taken, and its value checked by the caller.
		const place = section === "core" && (key === "hookspath" || key === "worktree");
		const allowed = Object.hasOwn(INERT, section) ? INERT[section] : undefined;
		if (!place && (allowed === undefined || (allowed !== "any" && !allowed.has(key)))) return p("reason.git.unknownKey", { section: named, name: key });
		if (place) {
			const value = entry[2] ?? "";
			// A path of ordinary characters, single spaces inside: what git makes of anything else (a quote, an escape, a tab, a blank of another kind) is not read here.
			if (!PLAIN_PATH_VALUE.test(value)) return p("reason.git.unknownValue", { section: named, name: key });
			// git reads `~user` at the start of a folder of hooks as the home of that user, which is not looked up here.
			if (key === "hookspath" && /^~[^/]/.test(value)) return p("reason.git.unknownValue", { section: named, name: key });
			places[key === "hookspath" ? "hooks" : "workTree"] = value;
		}
	}
	return places;
}

const parsedIndexes = new Map<string, { stamp: string; links: string[] | undefined }>();

/**
 * The paths an index records as repositories of their own: the submodules git looks into.
 * Undefined when that cannot be told for certain: an index that is not one, of a version or
 * with a part this does not read (a split or a sparse index keeps entries elsewhere), a path
 * that is not valid text.
 */
export function gitlinksIn(indexFile: string): string[] | undefined {
	const present = kind(indexFile);
	if (present === "missing") return [];
	if (present !== "file") return undefined;
	let real: string;
	let stamp: string;
	try {
		real = reached(indexFile);
		const stats = statSync(real);
		if (stats.size > LARGEST_INDEX) return undefined;
		stamp = `${stats.ino}:${stats.size}:${stats.mtimeMs}`;
		const known = parsedIndexes.get(indexFile);
		if (known?.stamp === stamp) return known.links;
	} catch {
		return undefined;
	}
	const read = readRegularBytes(real, LARGEST_INDEX);
	if (!("bytes" in read)) return undefined;
	const data = read.bytes;
	const links = parseGitlinks(data);
	parsedIndexes.set(indexFile, { stamp, links });
	return links;
}

/** The size of what closes an index: the hash of all that stands before it. */
const TRAILER = 20;

function parseGitlinks(data: Buffer): string[] | undefined {
	if (data.length < 12 + TRAILER || data.toString("latin1", 0, 4) !== "DIRC") return undefined;
	const version = data.readUInt32BE(4);
	if (version !== 2 && version !== 3 && version !== 4) return undefined;
	const count = data.readUInt32BE(8);
	const end = data.length - TRAILER;
	const links: string[] = [];
	let at = 12;
	let previous: Buffer = Buffer.alloc(0);
	for (let entry = 0; entry < count; entry++) {
		// Ten fields of four bytes, a hash of twenty, two bytes of flags, two more when the first say so.
		if (at + 62 > end) return undefined;
		const mode = data.readUInt32BE(at + 24);
		const flags = data.readUInt16BE(at + 60);
		let name = at + 62 + ((flags & 0x4000) !== 0 ? 2 : 0);
		if ((flags & 0x4000) !== 0 && version === 2) return undefined;
		let file: Buffer;
		if (version === 4) {
			// The name is what the one before it and this one do not share: a count of bytes to drop, then the rest.
			let byte = data[name++];
			let drop = byte & 0x7f;
			while ((byte & 0x80) !== 0) {
				if (name >= end) return undefined;
				byte = data[name++];
				drop = (drop + 1) * 128 + (byte & 0x7f);
			}
			const stop = data.indexOf(0, name);
			if (stop < 0 || stop >= end || drop > previous.length) return undefined;
			file = Buffer.concat([previous.subarray(0, previous.length - drop), data.subarray(name, stop)]);
			at = stop + 1;
		} else {
			const stop = data.indexOf(0, name);
			if (stop < 0 || stop >= end) return undefined;
			file = data.subarray(name, stop);
			// An entry is padded with one to eight zero bytes to a multiple of eight.
			at += (name - at + file.length + 8) & ~7;
		}
		previous = file;
		if ((mode & 0o170000) === 0o160000) {
			const text = file.toString("utf8");
			if (!Buffer.from(text, "utf8").equals(file)) return undefined;
			links.push(text);
		}
	}
	// What follows the entries: parts named by four characters. Two of them mean entries kept elsewhere.
	while (at < end) {
		if (at + 8 > end) return undefined;
		const part = data.toString("latin1", at, at + 4);
		if (part === "link" || part === "sdir") return undefined;
		at += 8 + data.readUInt32BE(at + 4);
	}
	return at === end ? links : undefined;
}

/**
 * The folder a folder of hooks a configuration names stands for from a base, as git reads
 * the value: the home directory for a tilde, a relative folder from the base. git reads it
 * from the top of the work tree it works in; from the git directory where there is none.
 */
const folderOfHooks = (named: string, base: string, home: string): string => from(base, inTheHome(named, home));

/**
 * A hook a command that only reads triggers in the folder of hooks a configuration besides
 * a repository's names, for a place git works from: the file git would start. The
 * repository's own configuration is asked the same way (`whatGitMayRunPresented`).
 */
export function hookOfAReadIn(named: string, top: string, home: string, keepsText = false): string | undefined {
	return inOneLook(() => hookOfARead(folderOfHooks(named, top, home), keepsText));
}

/**
 * The places git works from when it is started in a directory: the top of the work tree of
 * the repository it finds from there, and the top of each repository checked out inside it,
 * where a status or a diff starts another git. git goes there before it starts a program: a
 * relative path a configuration besides the repository's names, an entry of the PATH that
 * names no folder by itself and a relative folder of hooks are read from there, not from the
 * directory the line runs in. Where a repository has no work tree, the place is its git
 * directory. Repositories are followed as deep as the look at what git may run goes
 * (`DEEPEST_SUBMODULE`). None where git finds no repository; none either where it finds one
 * this cannot make out, a line of git being no line that only reads there (`whatGitMayRunPresented`).
 */
export function workedFrom(directory: string): string[] {
	return inOneLook(() => {
		const tops: string[] = [];
		const look = (start: string, depth: number): void => {
			const found = discover(start);
			if (typeof found === "string" || tops.includes(found.top)) return;
			tops.push(found.top);
			if (depth >= DEEPEST_SUBMODULE) return;
			for (const link of gitlinksIn(path.join(found.gitDirectory, "index")) ?? []) {
				const inside = path.join(found.top, link);
				if (kind(path.join(inside, ".git")) !== "missing") look(inside, depth + 1);
			}
		};
		look(directory, 0);
		return tops;
	});
}

/**
 * Why git, started in `directory`, may run something else than itself for a command that only
 * reads; undefined when it does not: the repository it discovers is under a `.git`, neither
 * its configuration nor its hooks make it start a program, and the same is true of every
 * repository checked out inside it. The repository is the project's own: a folder named
 * `.git` at or above the directory, a git directory inside the project (`roots`), or the one
 * git keeps for a work tree it added there or for a submodule it checked out there. A file or
 * a link named `.git` may name any other repository of the user's, whose history git would
 * then print.
 */
export function whatGitMayRunPresented(directory: string, home = os.homedir(), depth = 0, roots: readonly string[] = [directory], userKeepsText = false): Value | undefined {
	return inOneLook(() => whatItMayRun(directory, home, depth, roots, userKeepsText));
}

function whatItMayRun(directory: string, home: string, depth: number, roots: readonly string[], userKeepsText: boolean): Value | undefined {
	const found = discover(directory);
	if (found === "none") return undefined;
	if (found === "unknown") return p("reason.git.unknownRepository");
	const gitDirectory = underDotGit(found.gitDirectory);
	if (gitDirectory === undefined) return p("reason.git.outsideDotGit");
	// Found by going up, with no pointer and no link on the way: the repository the directory is in,
	// a folder named `.git` there or the folder itself.
	const top = reachedOrUndefined(found.top);
	const direct = top !== undefined && (gitDirectory === top || gitDirectory === `${top}${path.sep}.git`);
	const elsewhere = !direct && !insideOneOf(gitDirectory, roots);
	const registered = elsewhere && registersTheWorkTree(gitDirectory, found.top);
	if (elsewhere && !registered && !registersTheSubmodule(gitDirectory, found.top)) return p("reason.git.foreignDirectory");
	// A work tree added by git keeps its own files apart and shares the rest: the configuration is the shared one.
	let common = gitDirectory;
	const sharing = kind(path.join(gitDirectory, "commondir"));
	if (sharing !== "missing") {
		const pointer = sharing === "file" ? sharedDirectoryIn(textOf(path.join(gitDirectory, "commondir"))) : undefined;
		const shared = pointer === undefined || pointer === "" ? undefined : underDotGit(from(gitDirectory, pointer));
		if (shared === undefined) return p("reason.git.sharedOutside");
		// The directory a work tree git added shares is the repository that keeps it, two folders up.
		const keepsIt = registered && path.dirname(path.dirname(gitDirectory)) === shared;
		if (!keepsIt && !insideOneOf(shared, roots)) return p("reason.git.sharedForeign");
		common = shared;
	}
	const hookFolders = [path.join(common, "hooks")];
	// A driver whose text git keeps makes the `reference-transaction` hook one a read starts. Only the user's
	// configuration can keep one here: a repository whose own configuration names a driver is refused below.
	const keepsText = userKeepsText;
	for (const file of [path.join(common, "config"), path.join(gitDirectory, "config.worktree")]) {
		const present = kind(file);
		if (present === "missing") continue;
		const text = present === "file" ? textOf(file) : undefined;
		if (text === undefined) return p("reason.git.unreadConfiguration");
		const places = placesNamedBy(text);
		if ("key" in places) return p("reason.git.configurationHolds", { detail: places });
		if (places.hooks !== undefined) hookFolders.push(folderOfHooks(places.hooks, found.top, home), folderOfHooks(places.hooks, common, home));
		// A work tree named by the configuration is the one git was found from, as git writes it for a submodule, or it is another place.
		if (places.workTree !== undefined && !samePlace(from(gitDirectory, places.workTree), found.top)) return p("reason.git.otherWorktree");
	}
	const started = hookFolders.map((folder) => hookOfARead(folder, keepsText)).find((file) => file !== undefined);
	if (started !== undefined) return hasAHookOfARead(started);
	const out = whatLeadsOut(gitDirectory, common);
	if (out !== undefined) return out;
	// A status or a diff looks into every submodule that is checked out, with that repository's own configuration and hooks.
	const links = gitlinksIn(path.join(gitDirectory, "index"));
	if (links === undefined) return p("reason.git.unreadIndex");
	for (const link of links) {
		const inside = path.join(found.top, link);
		const checkedOut = kind(path.join(inside, ".git"));
		if (checkedOut === "missing") continue;
		const within = checkedOut === "unknown" || depth >= DEEPEST_SUBMODULE ? p("reason.git.cannotInspect") : whatGitMayRunPresented(inside, home, depth + 1, [...roots, found.top], keepsText);
		if (within !== undefined) return p("reason.git.checkout", { path: link, detail: within });
	}
	// A submodule that is not checked out still has its repository here, which git opens by the submodule's name.
	const kept = repositoriesUnder(path.join(common, "modules"));
	if (kept === undefined) return p("reason.git.unlistedModules");
	for (const module of kept) {
		const within = whatAModuleMayRun(module, keepsText);
		if (within !== undefined) return p("reason.git.module", { path: path.relative(common, module), detail: within });
	}
	return undefined;
}

/**
 * Why a git directory makes git read what is not the project's: objects it borrows from
 * another repository, or anything it holds that leads out of it. git opens dozens of the
 * files of its directory by name (a bisection, a rebase in progress, the folder of a work
 * tree, the grafts, the shallow list, a branch, one folder of objects) and prints what it
 * reads there: the property is of everything the directory holds, never of a list of
 * names. Undefined when all of it is its own. Both directories are given as the kernel
 * reaches them.
 */
function whatLeadsOut(gitDirectory: string, common: string): Value | undefined {
	for (const list of ["objects/info/alternates", "objects/info/http-alternates"]) {
		const present = kind(`${common}/${list}`);
		if (present === "missing") continue;
		const text = present === "file" ? textOf(`${common}/${list}`) : undefined;
		// git passes over an empty line and a line that starts with `#`.
		if (text === undefined || text.split("\n").some((line) => line.trim() !== "" && !line.startsWith("#"))) return p("reason.git.otherObjects");
	}
	let seen = 0;
	let passedOver = 0;
	for (const home of common === gitDirectory ? [common] : [common, gitDirectory]) {
		const pending = [home];
		while (pending.length > 0) {
			const current = pending.pop() as string;
			const entries = whatIsNoPlainFileIn(current);
			if (entries === undefined) return p("reason.git.unlistedDirectory");
			for (const { place, what } of entries) {
				// A folder of the store of Git LFS that holds one object is listed with the others and not
				// opened: nothing reads what it holds on a line that only reads.
				if (what === "folder" && holdsOneObject(home, place)) {
					if (++passedOver > MOST_OBJECT_FOLDERS) return p("reason.git.directoryTooLarge");
					continue;
				}
				if (++seen > MOST_FOLDERS_WALKED) return p("reason.git.directoryTooLarge");
				if (what === "link") {
					// A link is never followed: one that stays inside leads to what is walked from its own place.
					let real: string;
					try {
						real = reached(place);
					} catch (error) {
						// Through /proc it leads git where the directory of git is, not where this process finds it.
						if (error instanceof OwnToEachProcess) return p("reason.git.processPlace", { path: path.relative(home, place) });
						// A link that leads nowhere opens nothing.
						continue;
					}
					if (real !== home && !real.startsWith(`${home}/`)) return p("reason.git.leadsOut", { path: path.relative(home, place) });
					continue;
				}
				// A pipe, a socket or a device in the place of a file is nothing git made.
				if (what !== "folder") return p("reason.git.notFile", { path: path.relative(home, place) });
				// The repository of a submodule is a git directory of its own, looked at as one.
				if (place !== `${common}/modules`) pending.push(place);
			}
		}
	}
	return undefined;
}

/** More folders and links than this in a git directory are not walked: what they hold is then unknown. A look at that many takes some tens of milliseconds. */
const MOST_FOLDERS_WALKED = 4000;

/** As many folders of single objects as a store of Git LFS may hold and still be looked at: each is listed, none is opened, which costs a fifth of a folder that is. */
const MOST_OBJECT_FOLDERS = 30_000;

/**
 * Whether a folder is one git-lfs keeps a single object in: `lfs/objects/<2 digits>/<2 digits>`,
 * where the file is named by its hash. git never opens it. git-lfs reads the object when a
 * file is checked out, which a line that only reads does not do; on such a line it writes the
 * object of a file it cleans there, by its name.
 */
const holdsOneObject = (home: string, folder: string): boolean => /^\/lfs\/objects\/[0-9a-f]{2}\/[0-9a-f]{2}$/.test(folder.slice(home.length));

/**
 * The entries of a folder that are not plain files: folders, links and whatever else, each
 * with what the listing says it is. A repository keeps its objects and its refs as plain
 * files by the thousand, which are passed over at no cost. Undefined when the folder cannot
 * be listed, or when a name in it is no text: git opens an entry by the bytes of its name,
 * which cannot be told from another here.
 */
function whatIsNoPlainFileIn(folder: string): { place: string; what: "folder" | "link" | "other" }[] | undefined {
	let entries: Dirent<Buffer>[];
	try {
		entries = readdirSync(folder, { encoding: "buffer", withFileTypes: true });
	} catch {
		return undefined;
	}
	const found: { place: string; what: "folder" | "link" | "other" }[] = [];
	for (const own of entries) {
		if (own.isFile()) continue;
		const name = own.name.toString("utf8");
		if (!Buffer.from(name, "utf8").equals(own.name)) return undefined;
		found.push({ place: `${folder}/${name}`, what: own.isSymbolicLink() ? "link" : own.isDirectory() ? "folder" : "other" });
	}
	return found;
}

/**
 * Whether every object of a store of Git LFS is a plain file. git-lfs, where the user has it,
 * reads an object when a line checks a file out, and through a link in its place it reads
 * another file. False as well when the store is larger than one that is looked at: each of
 * its folders is opened here, which takes a tenth of a second for the largest.
 */
function objectsArePlainFiles(home: string): boolean {
	const store = `${home}/lfs/objects`;
	if (kind(store) === "missing") return true;
	let opened = 0;
	for (const first of whatIsNoPlainFileIn(store) ?? []) {
		for (const second of first.what === "folder" ? (whatIsNoPlainFileIn(first.place) ?? []) : []) {
			if (!holdsOneObject(home, second.place)) continue;
			if (++opened > MOST_OBJECT_FOLDERS) return false;
			const inside = whatIsNoPlainFileIn(second.place);
			if (inside === undefined || inside.length > 0) return false;
		}
	}
	return true;
}


/** The git directories kept under a folder of modules, at any depth. Undefined when the folder cannot be listed in full. */
function repositoriesUnder(folder: string): string[] | undefined {
	const present = kind(folder);
	if (present === "missing") return [];
	if (present !== "directory") return undefined;
	const found: string[] = [];
	const pending = [folder];
	let seen = 0;
	while (pending.length > 0) {
		const current = pending.pop() as string;
		const entries = whatIsNoPlainFileIn(current);
		if (entries === undefined) return undefined;
		for (const { place: entry } of entries) {
			if (++seen > MOST_FOLDERS_WALKED) return undefined;
			const what = kind(entry);
			if (what === "unknown") return undefined;
			if (what !== "directory") continue;
			if (looksLikeGitDirectory(entry)) found.push(entry);
			// A submodule named `a/b` is kept below the folder of `a`, which may be a repository
			// itself: git opens it wherever its name leads, among the objects of another too.
			pending.push(entry);
		}
	}
	return found;
}

/**
 * Why the repository of a submodule, opened by git from the one that holds it, may make git
 * run something else. It is read as a git directory alone: where its work tree is does not
 * matter until it is checked out, and it is then looked into from there as well. The
 * repositories kept below it are not its business: the listing that found it finds them too.
 */
function whatAModuleMayRun(gitDirectory: string, keepsText: boolean): Value | undefined {
	const real = underDotGit(gitDirectory);
	if (real === undefined) return p("reason.git.outsideDotGit");
	const config = kind(`${real}/config`);
	if (config !== "missing") {
		const text = config === "file" ? textOf(`${real}/config`) : undefined;
		if (text === undefined) return p("reason.git.unreadConfiguration");
		const places = placesNamedBy(text);
		if ("key" in places) return p("reason.git.configurationHolds", { detail: places });
		if (places.hooks !== undefined) return p("reason.git.hooksFolder");
	}
	const own = hookOfARead(`${real}/hooks`, keepsText);
	if (own !== undefined) return hasAHookOfARead(own);
	return whatLeadsOut(real, real);
}

/** The entries of a configuration: section, the part of its header between quotes, key, and the value when the line gives one as `key = value`. Undefined for a header that cannot be read. */
function entriesOf(text: string): { section: string; subsection: string | undefined; key: string; value: string | undefined }[] | undefined {
	const entries: { section: string; subsection: string | undefined; key: string; value: string | undefined }[] = [];
	let section = "";
	let subsection: string | undefined;
	for (const raw of text.split("\n")) {
		let line = withoutGitBlanks(raw);
		if (line.startsWith("[")) {
			const header = /^\[[ \t]*([A-Za-z0-9-]+)(?:[ \t]+"((?:[^"\\]|\\.)*)")?[ \t]*\][ \t]*(.*)$/.exec(line);
			if (!header) return undefined;
			section = header[1].toLowerCase();
			subsection = header[2]?.replace(/\\(.)/g, "$1");
			line = header[3];
		}
		const key = /^([A-Za-z][A-Za-z0-9-]*)/.exec(line)?.[1].toLowerCase();
		if (key !== undefined) entries.push({ section, subsection, key, value: /^[A-Za-z][A-Za-z0-9-]*[ \t]*=[ \t]*(.*)$/.exec(line)?.[1] });
	}
	return entries;
}

/** The ways of updating a submodule that are git's own: any other value is a command. */
const WAYS_OF_UPDATING = new Set(["checkout", "rebase", "merge", "none"]);

/**
 * The key by which a configuration makes a command that does more than read start a program,
 * or what in it cannot be read. Undefined when it holds none.
 */
function programOfACommandThatWrites(text: string): Value | undefined {
	const entries = entriesOf(text);
	// A header that cannot be read may be the section of such a key.
	if (entries === undefined) return p("reason.git.unreadSection");
	for (const { section, key, value } of entries) {
		if (!RUN_BY_A_COMMAND_THAT_WRITES.has(section) && !RUN_BY_A_COMMAND_THAT_WRITES.has(`${section}.${key}`)) continue;
		// An alias that is one word is another subcommand, or another alias, which answers for itself:
		// only words of its own may hand a subcommand a program.
		if (section === "alias" && value !== undefined && /^[A-Za-z][A-Za-z0-9-]*$/.test(value)) continue;
		if (section === "submodule" && key === "update" && value !== undefined && WAYS_OF_UPDATING.has(value)) continue;
		if (section === "branch" && key === "mergeoptions" && value !== undefined && value.split(/[ \t]+/).every((option) => option === "" || MERGE_OPTIONS_THAT_START_NOTHING.has(option))) continue;
		return `${section}.${key}`;
	}
	return undefined;
}

/** The path a URL names when git takes it for a place on this machine: the `file` scheme, or no colon before the first slash. */
function pathOfALocalUrl(url: string): string | undefined {
	if (url.startsWith("file://")) return url.slice("file://".length);
	const colon = url.indexOf(":");
	const slash = url.indexOf("/");
	return colon === -1 || (slash !== -1 && slash < colon) ? url : undefined;
}

/**
 * The files and the repositories on disk a configuration makes a command that does more than
 * read open: the template of a commit's message, a remote that is a path, by its own URL, by
 * the one another is rewritten to, or by the remote of a branch, which git takes for the
 * address itself when no remote of that name has one. Undefined when one of them is not
 * written as a path this reads as git does.
 */
function readByACommandThatWrites(texts: readonly string[], top: string, home: string): string[] | undefined {
	const entries: NonNullable<ReturnType<typeof entriesOf>> = [];
	for (const text of texts) {
		const read = entriesOf(text);
		if (read === undefined) return undefined;
		entries.push(...read);
	}
	// The remotes git has an address for: the name of any other one is the address. git reads no
	// section whose name starts with a slash: such a name is the path, whatever the section gives it.
	const remotes = new Set(entries.filter((entry) => entry.section === "remote" && entry.key === "url" && entry.value !== undefined && entry.subsection?.startsWith("/") !== true).map((entry) => entry.subsection));
	const places: string[] = [];
	for (const { section, subsection, key, value } of entries) {
		const template = section === "commit" && key === "template";
		const ofABranch = section === "branch" && (key === "remote" || key === "pushremote") && value !== "." && !remotes.has(value);
		const url = (section === "remote" && (key === "url" || key === "pushurl")) || (section === "submodule" && key === "url") || ofABranch;
		const rewritten = section === "url" && (key === "insteadof" || key === "pushinsteadof");
		const named = template ? (value ?? "") : url ? pathOfALocalUrl(value ?? "") : rewritten ? pathOfALocalUrl(subsection ?? "") : undefined;
		if (named === undefined) continue;
		// git replaces a tilde in the path of a template, another user's too; a URL is a path as written.
		if (!PLAIN_PATH_VALUE.test(named) || (template && /^~[^/]/.test(named))) return undefined;
		const place = from(top, template ? inTheHome(named, home) : named);
		places.push(place);
		// What git opens first in a repository, with a work tree or without.
		if (!template) places.push(`${place}/HEAD`, `${place}/.git/HEAD`);
	}
	return places;
}

/**
 * The texts of the configuration of the repository git finds from `directory`, with the top
 * of its work tree. "none" where there is no repository, undefined when it cannot be made out
 * or read.
 */
function configurationFrom(directory: string): { top: string; texts: string[]; homes: string[] } | "none" | undefined {
	const found = discover(directory);
	if (found === "none") return "none";
	if (found === "unknown") return undefined;
	const gitDirectory = underDotGit(found.gitDirectory);
	if (gitDirectory === undefined) return undefined;
	let common = gitDirectory;
	if (kind(`${gitDirectory}/commondir`) !== "missing") {
		const pointer = sharedDirectoryIn(textOf(`${gitDirectory}/commondir`));
		const shared = pointer === undefined || pointer === "" ? undefined : underDotGit(from(gitDirectory, pointer));
		if (shared === undefined) return undefined;
		common = shared;
	}
	const texts: string[] = [];
	for (const file of [`${common}/config`, `${gitDirectory}/config.worktree`]) {
		const present = kind(file);
		if (present === "missing") continue;
		const text = present === "file" ? textOf(file) : undefined;
		if (text === undefined) return undefined;
		texts.push(text);
	}
	return { top: found.top, texts, homes: common === gitDirectory ? [common] : [common, gitDirectory] };
}

/**
 * By which key the repository git finds from `directory` may make a git command that does
 * more than read start a program of its configuration's choosing: an alias, an editor, a
 * helper. Said as well when that repository cannot be made out. Undefined when there is none.
 */
export function programGitStartsPresented(directory: string): Value | undefined {
	const configuration = configurationFrom(directory);
	if (configuration === "none") return undefined;
	if (configuration === undefined) return p("reason.git.unknownConfiguration");
	return configuration.texts.map(programOfACommandThatWrites).find((key) => key !== undefined);
}

/** Whether there is such a key. */
export function namesAProgramGitStarts(directory: string): boolean {
	return programGitStartsPresented(directory) !== undefined;
}

/**
 * The files and the repositories on disk that the repository git finds from `directory`
 * makes a git command that does more than read open. Undefined when that cannot be made out.
 */
export function whatAWritingGitLineReads(directory: string, home = os.homedir()): string[] | undefined {
	return inOneLook(() => {
		const configuration = configurationFrom(directory);
		if (configuration === "none") return [];
		if (configuration === undefined) return undefined;
		for (const kept of configuration.homes) {
			// A remote git still takes from a file of its directory: what the file names is not read here.
			if (!REMOTES_KEPT_AS_FILES.every((folder) => holdsNothing(`${kept}/${folder}`))) return undefined;
			if (!objectsArePlainFiles(kept)) return undefined;
		}
		return readByACommandThatWrites(configuration.texts, configuration.top, home);
	});
}

/** The folders of a git directory where a remote is a file named after it, with its address inside: the older ways, which git still reads. */
const REMOTES_KEPT_AS_FILES = ["remotes", "branches"];

/** Whether a folder is missing or empty. */
function holdsNothing(folder: string): boolean {
	const present = kind(folder);
	if (present !== "directory") return present === "missing";
	try {
		return readdirSync(reached(folder)).length === 0;
	} catch {
		return false;
	}
}

/** Whether git, started in `directory`, runs nothing but itself for a command that only reads. */
export function gitRunsOnlyItself(directory: string): boolean {
	return whatGitMayRunPresented(directory) === undefined;
}

/** Stable English readers for callers that do not draw an owned presentation. */
export const whatGitMayRun = (...args: Parameters<typeof whatGitMayRunPresented>): string | undefined => {
	const reason = whatGitMayRunPresented(...args); return reason === undefined ? undefined : render("en", reason);
};
export const programGitStarts = (...args: Parameters<typeof programGitStartsPresented>): string | undefined => {
	const reason = programGitStartsPresented(...args); return reason === undefined ? undefined : render("en", reason);
};
