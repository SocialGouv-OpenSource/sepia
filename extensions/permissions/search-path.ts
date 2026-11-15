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
 *   programsOfLine  the files a command word of a shell line may start (bash, in and out of its POSIX mode)
 *   programOfTool   the rg or the fd pi starts for a tool (pi's `getToolPath`, then the spawn of the tool)
 */

import { accessSync, constants, existsSync, statSync } from "node:fs";
import * as path from "node:path";
import { physicalPath } from "./paths.ts";

/** The PATH a session starts programs by name with. */
export interface SearchPath {
	/** The entries of PATH in order, as the variable holds them. An empty or relative one is read from the directory a program is started in. */
	entries: readonly string[];
	/** pi's own folder of programs, `<agent directory>/bin`: pi looks there before the PATH for rg and fd, and puts it in front of the PATH of a shell line. */
	agentBin?: string;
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
 * the directory the command runs in. Undefined for a tilde bash turns into a directory this
 * does not name (the home of another user, `~-`, an entry of the directory stack).
 */
function folderOf(entry: string, cwd: string, home?: string): string | undefined {
	const tilde = home === undefined ? null : /^~([^/]*)(\/.*)?$/.exec(entry);
	if (!tilde) return path.isAbsolute(entry) ? entry : entry === "" || entry === "." ? cwd : `${cwd}/${entry}`;
	const [, name, rest = ""] = tilde;
	return name === "" ? `${home}${rest}` : name === "+" ? `${cwd}${rest}` : undefined;
}

/**
 * The file a name without a slash starts, as execvp and bash find it: in the first entry of
 * the PATH that holds a regular file of that name this user may run, links followed. A folder
 * of that name, and a file that may not be run, are passed over. An entry is read as
 * `folderOf` reads it: with a home directory, as bash does outside its POSIX mode. The path is
 * the entry and the name as written: where it leads is the caller's to ask.
 */
export function programOnPath(name: string, entries: readonly string[], cwd: string, home?: string): string | undefined {
	for (const entry of entries) {
		const folder = folderOf(entry, cwd, home);
		if (folder === undefined) continue;
		const candidate = `${folder}/${name}`;
		try {
			if (statSync(candidate, { throwIfNoEntry: false })?.isFile() !== true) continue;
			accessSync(candidate, constants.X_OK);
			return candidate;
		} catch {
			// Not to be looked at, or not to be run: the next entry is tried, as execvp does.
		}
	}
	return undefined;
}

/** Whether an entry of the PATH names no folder by itself: execvp reads it from the directory a program is started in. */
export function isRelativeEntry(entry: string): boolean {
	return !path.isAbsolute(entry);
}

/**
 * The files a command word without a slash may start on a shell line run in a directory: the
 * one bash finds with the PATH pi gives the line, a tilde at the start of an entry read as
 * bash reads it, and the one it finds in its POSIX mode, where an entry is read as execvp
 * reads it. Which mode the shell of a line is in is the environment's to say.
 */
export function programsOfLine(name: string, searchPath: SearchPath, cwd: string, home: string): string[] {
	const entries = shellEntries(searchPath);
	const found = [programOnPath(name, entries, cwd, home), ...(entries.some((entry) => entry.startsWith("~")) ? [programOnPath(name, entries, cwd)] : [])];
	return [...new Set(found.filter((file) => file !== undefined))];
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
 * The file pi starts for its grep or its find tool. pi's `getToolPath` picks whatever stands
 * under the program's name in pi's own folder of programs, and failing that the first of its
 * names the PATH resolves from the directory pi works in; the tool then starts that name in a
 * directory of its own (`startedIn`: grep runs rg in the folder it searches), where a relative
 * entry of the PATH is read again. Undefined when pi finds none, when the name leads nowhere
 * from the directory the tool starts it in, and for a tool that starts no program.
 */
export function programOfTool(tool: string, searchPath: SearchPath, cwd: string, startedIn: string = cwd): string | undefined {
	if (!startsAProgram(tool)) return undefined;
	const { own, named } = TOOL_PROGRAMS[tool];
	const local = searchPath.agentBin === undefined ? undefined : path.join(searchPath.agentBin, own);
	if (local !== undefined && existsSync(local)) return local;
	const name = named.find((candidate) => programOnPath(candidate, searchPath.entries, cwd) !== undefined);
	return name === undefined ? undefined : programOnPath(name, searchPath.entries, startedIn);
}

/**
 * The folders of a PATH that lie inside a workspace root, each by the path as written and by
 * the path the kernel reaches, when that one is inside a root too. An entry is read both as
 * execvp and as bash read it; one that is empty or relative is read from the directory the
 * session works in. An entry that is a root or holds one is left out: everything of the
 * project lies there, and what a name resolves to there is judged when it is started. A
 * folder below a root is one of these whoever works in it: a session started there, as a
 * subagent given that directory is, changes it with the user's word as any other does.
 */
export function programFolders(searchPath: SearchPath, cwd: string, roots: readonly string[], home: string): string[] {
	const folders = new Set<string>();
	for (const entry of shellEntries(searchPath)) {
		for (const written of new Set([folderOf(entry, cwd), folderOf(entry, cwd, home)])) {
			if (written === undefined) continue;
			for (const spelling of [path.resolve(written), physicalPath(written)]) {
				if (spelling !== undefined && roots.some((root) => spelling.startsWith(`${root}/`))) folders.add(spelling);
			}
		}
	}
	return [...folders];
}
