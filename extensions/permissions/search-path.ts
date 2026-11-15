/**
 * The programs a session starts by name, and where they are found.
 *
 * A shell line names a program by a word, and pi starts rg and fd for its own grep and find
 * tools: each is looked up in the PATH of pi's process. A folder of that PATH that lies inside
 * the workspace holds programs the session runs without a path to show it, so the engine asks
 * before such a folder is changed, and does not take a name that resolves to a file of the
 * workspace for the program a table describes.
 *
 * Each function here reproduces one lookup:
 *
 *   shellEntries    the PATH pi gives a shell line (pi's `getShellEnv`)
 *   programOnPath   the file a name starts (execvp, and bash for a word without a slash)
 *   sourcedOnPath   the file a shell reads as a script for a name (the dot command of sh)
 *   programsOfLine  the files a command word of a shell line may start (bash, in and out of its POSIX mode)
 *   programsOfTool  the rg or the fd pi starts for a tool (pi's `getToolPath`, which runs each name it tries, then the spawn of the tool)
 *   entriesInside   the entries of a PATH that may lead a name into a workspace while a session lasts
 *   leadingInside   those of them that lead there as the files stand
 */

import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import * as path from "node:path";
import { ownAccount, placeOf } from "./paths.ts";

/** The PATH a session starts programs by name with. */
export interface SearchPath {
	/** The entries of PATH in order, as the variable holds them. An empty or relative one is read from the directory a program is started in. */
	entries: readonly string[];
	/** pi's own folder of programs, `<agent directory>/bin`: pi looks there before the PATH for rg and fd, and puts it in front of the PATH of a shell line. */
	agentBin?: string;
	/**
	 * The entries that may lead a name to a file of the workspace while the session lasts
	 * (`entriesInside`), as whoever built this found them: a session looks for them once, when
	 * it starts, as it reads its PATH, and each decision looks only at these for the ones that
	 * lead there as the files stand. Not given: every entry is looked at, at each decision.
	 */
	inside?: readonly string[];
}

/**
 * The PATH of an environment, entry by entry: the one reader of that variable. An environment
 * without one, or with an empty one, gives no entry: pi hands a shell line its own folder of
 * programs alone then, and nothing of the workspace is found by name.
 */
export function searchPathOf(environment: Readonly<Record<string, string | undefined>>, agentBin?: string): SearchPath {
	const value = environment.PATH;
	return { entries: value === undefined || value === "" ? [] : value.split(path.delimiter), agentBin };
}

/** The entries of the PATH pi gives a shell line: its own folder of programs first, unless an entry already names it. */
export function shellEntries(searchPath: SearchPath): string[] {
	const { entries, agentBin } = searchPath;
	return agentBin === undefined || entries.includes(agentBin) ? [...entries] : [agentBin, ...entries];
}

/**
 * The names bash runs by itself, whatever the PATH holds: its builtins, as `compgen -b` lists
 * them. A bash built without line editing or completion lacks some of them (`bind`,
 * `compgen`, `complete`, `compopt`); none of those is a name of the engine's tables.
 */
export const BASH_BUILTINS: ReadonlySet<string> = new Set([
	".", ":", "[", "alias", "bg", "bind", "break", "builtin", "caller", "cd", "command", "compgen", "complete", "compopt", "continue", "declare", "dirs", "disown",
	"echo", "enable", "eval", "exec", "exit", "export", "false", "fc", "fg", "getopts", "hash", "help", "history", "jobs", "kill", "let", "local", "logout",
	"mapfile", "popd", "printf", "pushd", "pwd", "read", "readarray", "readonly", "return", "set", "shift", "shopt", "source", "suspend", "test", "times",
	"trap", "true", "type", "typeset", "ulimit", "umask", "unalias", "unset", "wait",
]);

/** The reserved words of bash, as `compgen -k` lists them: none starts a program. */
export const BASH_RESERVED_WORDS: ReadonlySet<string> = new Set([
	"if", "then", "else", "elif", "fi", "case", "esac", "for", "select", "while", "until", "do", "done", "in", "function", "time", "{", "}", "!", "[[", "]]", "coproc",
]);

/** Whether bash runs a command word without looking at the PATH: a path, one of its builtins, a reserved word. */
export function runsWithoutThePath(word: string): boolean {
	return word.includes("/") || BASH_BUILTINS.has(word) || BASH_RESERVED_WORDS.has(word);
}

/**
 * The folder an entry of the PATH stands for, as execvp reads it: an entry that is empty or
 * relative is read from the directory the program is started in. Given a home directory, as
 * bash reads it outside its POSIX mode: a tilde at the start of an entry is that home, `~+`
 * the directory the command runs in, and `~name` the home the user database gives the user
 * pi runs as, when the name is that user's. Undefined for a tilde bash turns into a directory
 * this does not name: the home of another user, `~-`, an entry of the directory stack.
 */
function folderOf(entry: string, cwd: string, home?: string): string | undefined {
	const tilde = home === undefined ? null : /^~([^/]*)(\/.*)?$/.exec(entry);
	if (!tilde) return path.isAbsolute(entry) ? entry : entry === "" || entry === "." ? cwd : `${cwd}/${entry}`;
	const [, name, rest = ""] = tilde;
	if (name === "") return `${home}${rest}`;
	if (name === "+") return `${cwd}${rest}`;
	const own = ownAccount();
	return own !== undefined && name === own.username ? `${own.homedir}${rest}` : undefined;
}

/** Whether a file is one the kernel starts for this user: a regular file it may run, links followed. */
export function mayBeRun(file: string): boolean {
	try {
		if (statSync(file, { throwIfNoEntry: false })?.isFile() !== true) return false;
		accessSync(file, constants.X_OK);
		return true;
	} catch {
		// Not to be looked at, or not to be run.
		return false;
	}
}

/**
 * One lookup of a name through the entries of a PATH: the file it starts, and the first entry
 * it went past that this cannot name, where the name may stand as well.
 */
function lookedUp(name: string, entries: readonly string[], cwd: string, home?: string): { file: string | undefined; unnamed: string | undefined } {
	let unnamed: string | undefined;
	for (const entry of entries) {
		const folder = folderOf(entry, cwd, home);
		if (folder === undefined) unnamed ??= entry;
		// A file that may not be run is passed over: the next entry is tried, as execvp does.
		else if (mayBeRun(`${folder}/${name}`)) return { file: `${folder}/${name}`, unnamed };
	}
	return { file: undefined, unnamed };
}

/**
 * The file a name without a slash starts, as execvp and bash find it: in the first entry of
 * the PATH that holds a regular file of that name this user may run, links followed. A folder
 * of that name, and a file that may not be run, are passed over. An entry is read as
 * `folderOf` reads it: with a home directory, as bash does outside its POSIX mode. The path is
 * the entry and the name as written: where it leads is the caller's to ask.
 */
export function programOnPath(name: string, entries: readonly string[], cwd: string, home?: string): string | undefined {
	return lookedUp(name, entries, cwd, home).file;
}

/**
 * The files a shell may read as a script when its dot command is given a name without a
 * slash, as sh finds one: in the first entry of the PATH that holds a regular file of that
 * name, links followed, whether or not the file may be run. A folder of that name is passed
 * over, and an entry is read as execvp reads it. dash takes the first regular file, and
 * fails on one it may not read; bash, in the POSIX mode it is in when started as sh, passes
 * over such a file: every regular file up to the first that may be read is given. Outside
 * that mode bash also looks in the directory it runs in for a name the PATH does not hold,
 * which this does not follow: a script of `#!/bin/sh` is read by sh.
 */
export function sourcedOnPath(name: string, entries: readonly string[], cwd: string): string[] {
	const files: string[] = [];
	for (const entry of entries) {
		const file = `${folderOf(entry, cwd)}/${name}`;
		try {
			if (statSync(file, { throwIfNoEntry: false })?.isFile() !== true) continue;
			files.push(file);
			accessSync(file, constants.R_OK);
			return files;
		} catch {
			// Not to be looked at, or not to be read: the next entry is tried.
		}
	}
	return files;
}

/** Whether an entry of the PATH names no folder by itself: execvp reads it from the directory a program is started in. */
export function isRelativeEntry(entry: string): boolean {
	return !path.isAbsolute(entry);
}

/**
 * The files a command word without a slash may start on a shell line run in a directory: the
 * one bash finds with the PATH pi gives the line, a tilde at the start of an entry read as
 * bash reads it, and the one it finds in its POSIX mode, where an entry is read as execvp
 * reads it. Which mode the shell of a line is in is the environment's to say. `unnamed` is
 * the first entry bash went past, on its way to the file or to the end of the PATH, that it
 * reads as a folder this cannot name: the name may then start a file of that folder.
 */
export function programsOfLine(name: string, searchPath: SearchPath, cwd: string, home: string): { files: string[]; unnamed: string | undefined } {
	const entries = shellEntries(searchPath);
	const asBash = lookedUp(name, entries, cwd, home);
	const found = [asBash.file, ...(entries.some((entry) => entry.startsWith("~")) ? [programOnPath(name, entries, cwd)] : [])];
	return { files: [...new Set(found.filter((file) => file !== undefined))], unnamed: asBash.unnamed };
}

/** The programs pi starts for its own tools: the name of the file in its folder of programs, then the names it tries on the PATH, in order. */
const TOOL_PROGRAMS: Readonly<Record<string, { own: string; named: readonly string[] }>> = {
	grep: { own: "rg", named: ["rg"] },
	find: { own: "fd", named: ["fd", "fdfind"] },
};

/** Whether pi starts a program for a tool of this name. */
export function startsAProgram(tool: string): boolean {
	return Object.hasOwn(TOOL_PROGRAMS, tool);
}

/**
 * The files pi starts for its grep or its find tool, in the order it starts them. pi's
 * `getToolPath` picks whatever stands under the program's name in pi's own folder of programs,
 * which the tool then starts by that path. Failing that it tries each of its names in turn
 * by running it, with `--version`, from the directory pi works in, and keeps the first the
 * PATH resolves there: a name the PATH leads nowhere for runs nothing. The tool then starts
 * the name kept in a directory of its own (`startedIn`: grep runs rg in the folder it
 * searches), where a relative entry of the PATH is read again. None when pi finds no program,
 * and for a tool that starts none.
 */
export function programsOfTool(tool: string, searchPath: SearchPath, cwd: string, startedIn: string = cwd): string[] {
	if (!startsAProgram(tool)) return [];
	const { own, named } = TOOL_PROGRAMS[tool];
	const local = searchPath.agentBin === undefined ? undefined : path.join(searchPath.agentBin, own);
	if (local !== undefined && existsSync(local)) return [local];
	for (const name of named) {
		const asked = programOnPath(name, searchPath.entries, cwd);
		if (asked === undefined) continue;
		const started = programOnPath(name, searchPath.entries, startedIn);
		return [...new Set([asked, ...(started === undefined ? [] : [started])])];
	}
	return [];
}

/**
 * Where the kernel reaches an entry of the PATH that names its folder in full: at a root of a
 * workspace or inside one, outside every one, or nowhere. Nowhere whatever the reason:
 * nothing stands there, a link on the way leads to nothing, a folder on the way may not be
 * entered, the links loop. Such an entry holds no program, and may hold one later.
 */
function reachedBy(entry: string, roots: readonly string[]): "inside" | "outside" | "nowhere" {
	let place: string;
	try {
		// Nothing there is the usual answer for an entry that leads nowhere, and a stat gives it without an error to make, which is most of what following such a path costs.
		if (statSync(entry, { throwIfNoEntry: false }) === undefined) return "nowhere";
		place = realpathSync.native(entry);
	} catch {
		return "nowhere";
	}
	return roots.some((root) => place === root || place.startsWith(`${root}/`)) ? "inside" : "outside";
}

/**
 * The entries of the PATH of a line that may lead a name to a file of a workspace while a
 * session lasts: one that is read from the directory a program is started in, one the kernel
 * reaches at a root or inside one, and one it reaches nowhere, which is where a folder made
 * later, or the target of a link made later, may be. An entry the kernel reaches outside
 * every root is left out, and stays out for whoever keeps this list: a link put in its
 * place later is not followed. Which of these lead there as the files stand is
 * `leadingInside`.
 */
export function entriesInside(searchPath: SearchPath, roots: readonly string[]): string[] {
	return shellEntries(searchPath).filter((entry) => isRelativeEntry(entry) || reachedBy(entry, roots) !== "outside");
}

/**
 * Those of some entries of a PATH that lead a name to a file of a workspace as the files
 * stand: one that is read from the directory a program is started in, and one the kernel
 * reaches at a root or inside one. An entry the kernel reaches nowhere holds no program.
 * With none of these, no name the PATH resolves stands in a folder of a workspace. Asked at
 * each decision of the entries a session kept (`entriesInside`): the ones that led nowhere
 * when it looked are looked at again, one failing call each.
 */
export function leadingInside(entries: readonly string[], roots: readonly string[]): string[] {
	return entries.filter((entry) => isRelativeEntry(entry) || reachedBy(entry, roots) === "inside");
}

/** The folders of a PATH a session keeps: see `programFolders`. */
export interface ProgramFolders {
	/** The folders inside a workspace root, each as written, as the kernel reaches it, and as it is spelled through each symbolic link on the way to it. */
	folders: string[];
	/** Those of them an entry names in full: the same folder wherever a program is started. */
	fixed: string[];
	/** Those of them every agent of the session keeps, whichever directory it works in: the ones an entry names in full, and the ones a relative entry stands for under a root. */
	shared: string[];
	/** The symbolic links inside a root that the kernel goes through on its way to the folder of an entry. */
	links: string[];
}

/**
 * The folders of a PATH that lie inside a workspace root, each by the path as written and by
 * the path the kernel reaches, when that one is inside a root too. An entry is read both as
 * execvp and as bash read it. One that is read from the directory a program is started in
 * (an empty or a relative one, `~+`) stands for the folder of that name under the directory
 * the session or the agent works in and under every root: an agent given another directory
 * of the project keeps the folders its caller finds its programs in. An entry that is a root
 * or holds one is left out: everything of the project lies there, and what a name resolves
 * to there is judged when it is started. A folder below a root is one of these whoever works
 * in it: a session started there, as a subagent given that directory is, changes it with the
 * user's word as any other does.
 *
 * `fixed` are the folders an entry names by itself: written in full, or under the home of
 * the user as bash reads a tilde. `shared` are those and the ones a relative entry stands for
 * under a root: the session and each of its agents keep them, so what stands there was
 * written with the user's word. One such an entry stands for under the directory of an agent
 * alone is kept by that agent, and written unasked by its caller. `links` are the symbolic
 * links below a root met on the way to the folder of any entry, wherever that folder lies:
 * one replaced leads the entry elsewhere. The folder is one of `folders` by the name of each
 * of those links too (`default-2-link/bin` for an entry `default/bin` where `default` leads
 * to `default-2-link`), whether the kernel reaches it inside a root, outside every one or
 * nowhere: what is written by that name lands in the folder, and with the link taken away
 * and a folder made in its place, that name is where the entry leads. Such a spelling is in
 * neither `fixed` nor `shared`, which say what an entry names.
 */
export function programFolders(searchPath: SearchPath, cwd: string, roots: readonly string[], home: string): ProgramFolders {
	const folders = new Set<string>();
	const fixed = new Set<string>();
	const shared = new Set<string>();
	const links = new Set<string>();
	const below = (place: string): boolean => roots.some((root) => place.startsWith(`${root}/`));
	for (const entry of shellEntries(searchPath)) {
		// Each folder the entry stands for, with whether it stands for that one wherever a program is started, and whether every agent reads it so.
		const written = new Map<string, { named: boolean; byAll: boolean }>();
		const inFull = path.isAbsolute(entry);
		const underAHome = entry.startsWith("~") && !/^~\+(?:\/|$)/.test(entry);
		// The directory worked in first: a folder it gives that a root gives too is one every agent reads, as the one an entry names in full is.
		for (const from of new Set([cwd, ...roots])) {
			for (const [folder, named] of [[folderOf(entry, from), inFull], [folderOf(entry, from, home), inFull || underAHome]] as const) {
				if (folder !== undefined) written.set(folder, { named, byAll: roots.includes(from) });
			}
		}
		for (const [folder, { named, byAll }] of written) {
			const followed = placeOf(folder);
			for (const spelling of [path.resolve(folder), followed.physical]) {
				if (spelling === undefined || !below(spelling)) continue;
				folders.add(spelling);
				if (named) fixed.add(spelling);
				if (byAll) shared.add(spelling);
			}
			for (const link of followed.links) if (below(link)) links.add(link);
			// By the name of a link on the way, the folder is written where the link leads, and is the folder itself once a folder stands in the place of the link.
			for (const spelling of followed.through) if (below(spelling)) folders.add(spelling);
		}
	}
	return { folders: [...folders], fixed: [...fixed], shared: [...shared], links: [...links] };
}
