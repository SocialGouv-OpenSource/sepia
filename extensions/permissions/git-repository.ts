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
 * - its configuration holds nothing but keys known to run nothing, and no hook that a
 *   read-only command triggers. The list is of what is known to be inert: a key that is not
 *   in it makes git an ordinary command in that repository.
 * The configuration of the user and of the system is the user's own and is not read here.
 */
import { readFileSync, realpathSync, statSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** Keys that run no program and move nothing git reads, by section. Names are lower case. */
const INERT: Record<string, ReadonlySet<string> | "any"> = {
	core: new Set([
		"repositoryformatversion", "filemode", "bare", "logallrefupdates", "ignorecase", "precomposeunicode", "symlinks", "autocrlf", "eol", "safecrlf",
		"quotepath", "abbrev", "compression", "loosecompression", "bigfilethreshold", "untrackedcache", "splitindex", "preloadindex", "checkstat",
		"trustctime", "protectntfs", "protecthfs", "longpaths", "sparsecheckout", "sparsecheckoutcone", "commitgraph", "multipackindex", "fscache",
		"hookspath", "excludesfile", "whitespace", "warnambiguousrefs", "sharedrepository", "ignorestat", "deltabasecachelimit", "packedgitlimit",
		"packedgitwindowsize",
	]),
	remote: new Set(["url", "fetch", "pushurl", "push", "tagopt", "prune", "prunetags", "mirror", "skipdefaultupdate", "skipfetchall", "promisor", "partialclonefilter"]),
	branch: "any",
	user: "any",
	author: "any",
	committer: "any",
	init: new Set(["defaultbranch"]),
	pull: "any",
	push: "any",
	fetch: "any",
	rebase: "any",
	merge: new Set(["ff", "conflictstyle", "stat", "log", "renames", "renamelimit", "autostash", "verbosity", "defaulttoupstream", "suppressdest"]),
	diff: new Set([
		"renames", "renamelimit", "algorithm", "colormoved", "colormovedws", "mnemonicprefix", "noprefix", "context", "interhunkcontext", "submodule",
		"ignoresubmodules", "wserrorhighlight", "statgraphwidth", "statnamewidth", "indentheuristic", "relative",
	]),
	log: new Set(["date", "decorate", "abbrevcommit", "follow", "mailmap", "excludedecoration", "initialdecorationset", "graphcolors", "showroot"]),
	tag: new Set(["sort", "forcesignannotated", "gpgsign"]),
	commit: new Set(["gpgsign", "verbose", "status", "cleanup"]),
	submodule: new Set(["url", "active", "branch", "ignore", "fetchrecursesubmodules", "update"]),
	alias: "any",
	color: "any",
	column: "any",
	status: "any",
	advice: "any",
	gc: "any",
	pack: "any",
	repack: "any",
	index: "any",
	feature: "any",
	extensions: "any",
	rerere: "any",
	blame: "any",
	grep: "any",
	lfs: "any",
	gui: "any",
	http: "any",
	url: "any",
};

/** The one hook that a command which only reads may trigger: git refreshes the index when it looks at the work tree. */
const HOOK_OF_A_READ = "post-index-change";

function kind(file: string): "file" | "directory" | "missing" | "unknown" {
	try {
		const stats = statSync(file, { throwIfNoEntry: false });
		return stats === undefined ? "missing" : stats.isDirectory() ? "directory" : "file";
	} catch {
		return "unknown";
	}
}

/** Whether a directory holds what git needs to take it for a git directory. Wider than git's own test. */
function looksLikeGitDirectory(directory: string): boolean {
	return kind(path.join(directory, "HEAD")) !== "missing" && (kind(path.join(directory, "objects")) !== "missing" || kind(path.join(directory, "commondir")) !== "missing");
}

/**
 * The git directory git uses when it is started in `directory`, with the top of the work tree
 * it belongs to: `.git` in the directory or above it, what a file named `.git` points to, or
 * the directory itself when it is a git directory. "none" when there is none up to the root,
 * "unknown" when a step of the search cannot be looked at.
 */
function discover(directory: string): { gitDirectory: string; top: string } | "none" | "unknown" {
	let current = path.resolve(directory);
	for (;;) {
		const dot = path.join(current, ".git");
		const found = kind(dot);
		if (found === "unknown") return "unknown";
		if (found === "directory" && looksLikeGitDirectory(dot)) return { gitDirectory: dot, top: current };
		if (found === "file") {
			let text: string;
			try {
				text = readFileSync(dot, "utf8");
			} catch {
				return "unknown";
			}
			const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(text);
			if (!pointer) return "unknown";
			return { gitDirectory: path.resolve(current, pointer[1]), top: current };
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

/**
 * Whether a configuration file of a repository holds nothing but keys known to run nothing.
 * Anything this does not read for certain (a value continued on the next line, a quoted
 * value for the folder of hooks) counts against it.
 */
export function isInertConfig(text: string): boolean {
	return hooksPathOf(text) !== false;
}

/** The folder of hooks an inert configuration names, undefined when it names none, false when the configuration is not inert. */
function hooksPathOf(text: string): string | undefined | false {
	let section = "";
	let hooks: string | undefined;
	for (const raw of text.split("\n")) {
		let line = raw.trim();
		if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
		if (line.endsWith("\\")) return false;
		if (line.startsWith("[")) {
			const header = /^\[\s*([A-Za-z0-9-]+)(?:\s+"(?:[^"\\]|\\.)*")?\s*\]\s*(.*)$/.exec(line);
			if (!header) return false;
			section = header[1].toLowerCase();
			line = header[2];
			if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
		}
		const entry = /^([A-Za-z][A-Za-z0-9-]*)\s*(?:=\s*(.*))?$/.exec(line);
		if (!entry) return false;
		const key = entry[1].toLowerCase();
		const allowed = Object.hasOwn(INERT, section) ? INERT[section] : undefined;
		if (allowed === undefined || (allowed !== "any" && !allowed.has(key))) return false;
		if (section === "core" && key === "hookspath") {
			const value = entry[2] ?? "";
			if (value === "" || /["\\#;]/.test(value)) return false;
			hooks = value;
		}
	}
	return hooks;
}

/**
 * Whether git, started in `directory`, runs nothing but itself for a command that only reads:
 * the repository it discovers is under a `.git`, and neither its configuration nor its hooks
 * make it start a program.
 */
export function gitRunsOnlyItself(directory: string): boolean {
	const found = discover(directory);
	if (found === "none") return true;
	if (found === "unknown") return false;
	const gitDirectory = underDotGit(found.gitDirectory);
	if (gitDirectory === undefined) return false;
	// A work tree added by git keeps its own files apart and shares the rest: the configuration is the shared one.
	let common = gitDirectory;
	if (kind(path.join(gitDirectory, "commondir")) !== "missing") {
		let pointer: string;
		try {
			pointer = readFileSync(path.join(gitDirectory, "commondir"), "utf8").trim();
		} catch {
			return false;
		}
		const shared = underDotGit(path.resolve(gitDirectory, pointer));
		if (shared === undefined) return false;
		common = shared;
	}
	const hookFolders = [path.join(common, "hooks")];
	for (const file of [path.join(common, "config"), path.join(gitDirectory, "config.worktree")]) {
		const present = kind(file);
		if (present === "missing") continue;
		if (present !== "file") return false;
		let hooks: string | undefined | false;
		try {
			hooks = hooksPathOf(readFileSync(file, "utf8"));
		} catch {
			return false;
		}
		if (hooks === false) return false;
		if (hooks !== undefined) {
			// git reads a relative folder of hooks from the top of the work tree; from the git directory when there is none.
			const named = hooks.startsWith("~/") ? path.join(os.homedir(), hooks.slice(2)) : hooks;
			hookFolders.push(path.resolve(found.top, named), path.resolve(common, named));
		}
	}
	return hookFolders.every((folder) => kind(path.join(folder, HOOK_OF_A_READ)) === "missing");
}
