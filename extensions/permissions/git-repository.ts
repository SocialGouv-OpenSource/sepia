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
 * - the same holds for every repository the index records as checked out inside this one:
 *   git looks into a submodule with that repository's own configuration and hooks.
 * The configuration of the user and of the system is the user's own and is not read here.
 */
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/**
 * Keys that run no program, open no file of their choosing and reach no other machine, by
 * section. Names are lower case. "any" is for the sections whose every key only changes what
 * git prints, and for the ones git itself does not read (they belong to another program).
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
	fetch: new Set(["prune", "prunetags"]),
	rebase: new Set(["autostash", "autosquash", "updaterefs", "stat"]),
	merge: new Set(["ff", "conflictstyle", "stat", "log", "renames", "renamelimit", "autostash", "verbosity", "defaulttoupstream", "suppressdest", "tool", "guitool"]),
	diff: new Set([
		"renames", "renamelimit", "algorithm", "colormoved", "colormovedws", "mnemonicprefix", "noprefix", "context", "interhunkcontext", "submodule",
		"ignoresubmodules", "wserrorhighlight", "statgraphwidth", "statnamewidth", "indentheuristic", "relative", "tool", "guitool",
	]),
	log: new Set(["date", "decorate", "abbrevcommit", "follow", "mailmap", "excludedecoration", "initialdecorationset", "graphcolors", "showroot"]),
	tag: new Set(["sort", "forcesignannotated", "gpgsign"]),
	commit: new Set(["gpgsign", "verbose", "status", "cleanup"]),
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
	lfs: "any",
	gui: "any",
};

/** The one hook that a command which only reads may trigger: git refreshes the index when it looks at the work tree. */
const HOOK_OF_A_READ = "post-index-change";

/** A configuration or a pointer larger than this is not one git was given by a person or a tool. */
const LARGEST_TEXT = 1 << 20;

/** An index larger than this is not parsed: what it records as checked out is then unknown. */
const LARGEST_INDEX = 1 << 28;

/** How deep a repository checked out inside another is followed. */
const DEEPEST_SUBMODULE = 8;

/**
 * What stands at a path, a link counted for what it leads to. A link that leads nowhere is
 * still there, which is all git asks of HEAD. Anything that is neither a regular file nor a
 * directory (a pipe, a device), and anything that cannot be looked at, is unknown.
 */
function kind(file: string): "file" | "directory" | "missing" | "unknown" {
	try {
		const own = lstatSync(file, { throwIfNoEntry: false });
		if (own === undefined) return "missing";
		const reached = own.isSymbolicLink() ? statSync(file, { throwIfNoEntry: false }) : own;
		if (reached === undefined) return "file";
		return reached.isDirectory() ? "directory" : reached.isFile() ? "file" : "unknown";
	} catch {
		return "unknown";
	}
}

/** The text of a file `kind` found regular, undefined when it is larger than a text git is given or cannot be read. */
function textOf(file: string): string | undefined {
	try {
		return statSync(file).size > LARGEST_TEXT ? undefined : readFileSync(file, "utf8");
	} catch {
		return undefined;
	}
}

/** Whether a directory holds what git needs to take it for a git directory. Wider than git's own test. */
function looksLikeGitDirectory(directory: string): boolean {
	return kind(path.join(directory, "HEAD")) !== "missing" && (kind(path.join(directory, "objects")) !== "missing" || kind(path.join(directory, "commondir")) !== "missing");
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
		if (found === "directory" && looksLikeGitDirectory(dot)) return { gitDirectory: dot, top: current };
		if (found === "file") {
			// git takes for the path everything after the prefix but the line ends that close the file.
			const text = textOf(dot);
			if (text === undefined || !text.startsWith(POINTER)) return "unknown";
			const pointer = text.slice(POINTER.length).replace(/[\r\n]+$/, "");
			if (pointer === "" || pointer.includes("\ufffd")) return "unknown";
			return { gitDirectory: path.resolve(current, pointer), top: current };
		}
		if (looksLikeGitDirectory(current)) return { gitDirectory: current, top: current };
		const parent = path.dirname(current);
		if (parent === current) return "none";
		current = parent;
	}
}

/** Whether a path, as the kernel reaches it, is under a directory named `.git`: where a write is always asked about. */
function underDotGit(place: string): string | undefined {
	let real: string;
	try {
		real = realpathSync(place);
	} catch {
		return undefined;
	}
	return real.split(path.sep).includes(".git") ? real : undefined;
}

/** Whether two paths lead to the same place. False when either cannot be reached. */
function samePlace(one: string, other: string): boolean {
	try {
		return realpathSync(one) === realpathSync(other);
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
	return typeof places !== "string" && places.workTree === undefined;
}

/**
 * The two places an inert configuration may name, which are then looked at: the folder of
 * hooks and the work tree. When the configuration is not inert, what in it is not known.
 */
function placesNamedBy(text: string): { hooks?: string; workTree?: string } | string {
	let section = "";
	const places: { hooks?: string; workTree?: string } = {};
	for (const raw of text.split("\n")) {
		let line = raw.trim();
		if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
		if (line.endsWith("\\")) return "a value that goes on over the next line";
		if (line.startsWith("[")) {
			const header = /^\[\s*([A-Za-z0-9-]+)(?:\s+"(?:[^"\\]|\\.)*")?\s*\]\s*(.*)$/.exec(line);
			if (!header) return "a section whose name cannot be read";
			section = header[1].toLowerCase();
			line = header[2];
			if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
		}
		const entry = /^([A-Za-z][A-Za-z0-9-]*)\s*(?:=\s*(.*))?$/.exec(line);
		if (!entry) return "a line that cannot be read";
		const key = entry[1].toLowerCase();
		// Where the work tree is decides which files git reads: the key is taken, and its value checked by the caller.
		const place = section === "core" && (key === "hookspath" || key === "worktree");
		const allowed = Object.hasOwn(INERT, section) ? INERT[section] : undefined;
		if (!place && (allowed === undefined || (allowed !== "any" && !allowed.has(key)))) return `${section}.${key}, which is not known to run nothing`;
		if (place) {
			const value = entry[2] ?? "";
			if (value === "" || /["\\#;]/.test(value)) return `${section}.${key}, whose value cannot be read for certain`;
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
	let data: Buffer;
	let stamp: string;
	try {
		const stats = statSync(indexFile);
		if (stats.size > LARGEST_INDEX) return undefined;
		stamp = `${stats.ino}:${stats.size}:${stats.mtimeMs}`;
		const known = parsedIndexes.get(indexFile);
		if (known?.stamp === stamp) return known.links;
		data = readFileSync(indexFile);
	} catch {
		return undefined;
	}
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
 * Why git, started in `directory`, may run something else than itself for a command that only
 * reads; undefined when it does not: the repository it discovers is under a `.git`, neither
 * its configuration nor its hooks make it start a program, and the same is true of every
 * repository checked out inside it.
 */
export function whatGitMayRun(directory: string, depth = 0): string | undefined {
	const found = discover(directory);
	if (found === "none") return undefined;
	if (found === "unknown") return "the repository it would use cannot be made out";
	const gitDirectory = underDotGit(found.gitDirectory);
	if (gitDirectory === undefined) return "its git directory is not under a .git";
	// A work tree added by git keeps its own files apart and shares the rest: the configuration is the shared one.
	let common = gitDirectory;
	const sharing = kind(path.join(gitDirectory, "commondir"));
	if (sharing !== "missing") {
		const pointer = sharing === "file" ? textOf(path.join(gitDirectory, "commondir"))?.trim() : undefined;
		const shared = pointer === undefined ? undefined : underDotGit(path.resolve(gitDirectory, pointer));
		if (shared === undefined) return "the git directory it shares is not under a .git";
		common = shared;
	}
	const hookFolders = [path.join(common, "hooks")];
	for (const file of [path.join(common, "config"), path.join(gitDirectory, "config.worktree")]) {
		const present = kind(file);
		if (present === "missing") continue;
		const text = present === "file" ? textOf(file) : undefined;
		if (text === undefined) return "its configuration cannot be read";
		const places = placesNamedBy(text);
		if (typeof places === "string") return `its configuration holds ${places}`;
		if (places.hooks !== undefined) {
			// git reads a relative folder of hooks from the top of the work tree; from the git directory when there is none.
			const named = places.hooks.startsWith("~/") ? path.join(os.homedir(), places.hooks.slice(2)) : places.hooks;
			hookFolders.push(path.resolve(found.top, named), path.resolve(common, named));
		}
		// A work tree named by the configuration is the one git was found from, as git writes it for a submodule, or it is another place.
		if (places.workTree !== undefined && !samePlace(path.resolve(gitDirectory, places.workTree), found.top)) return "its configuration names another work tree";
	}
	if (!hookFolders.every((folder) => kind(path.join(folder, HOOK_OF_A_READ)) === "missing")) return `it has a ${HOOK_OF_A_READ} hook`;
	// A status or a diff looks into every submodule that is checked out, with that repository's own configuration and hooks.
	const links = gitlinksIn(path.join(gitDirectory, "index"));
	if (links === undefined) return "its index cannot be read for certain";
	for (const link of links) {
		const inside = path.join(found.top, link);
		const checkedOut = kind(path.join(inside, ".git"));
		if (checkedOut === "missing") continue;
		const within = checkedOut === "unknown" || depth >= DEEPEST_SUBMODULE ? "it cannot be looked into" : whatGitMayRun(inside, depth + 1);
		if (within !== undefined) return `the repository checked out at ${link}: ${within}`;
	}
	return undefined;
}

/** Whether git, started in `directory`, runs nothing but itself for a command that only reads. */
export function gitRunsOnlyItself(directory: string): boolean {
	return whatGitMayRun(directory) === undefined;
}
