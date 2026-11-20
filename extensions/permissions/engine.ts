/**
 * Permission engine: decides what happens to one tool call under a permission mode.
 *
 * The decision is a pure function of the mode, the call, the rules and the environment, so it
 * can be tested without a running agent. Order of precedence:
 *
 *   1. deny rules          always win, in every mode
 *   2. bypass mode         allows everything that is not denied
 *   3. protected paths     changing the agent's own configuration always goes to the user
 *   4. ask rules
 *   5. plan mode           refuses anything that changes state
 *   6. another agent       starting one from the shell goes to the user
 *   7. allow rules
 *   8. built-in defaults   by kind of tool and by mode
 *
 * A shell line that may run what a deny rule names, or may reach a file one names, without
 * that being certain, goes to the user in every mode, bypass included.
 *
 * "classify" is the auto-mode answer for a call that no rule or default settles: a model
 * judges it against what the user asked for.
 */

import { type Dirent, lstatSync, readdirSync, statSync } from "node:fs";
import * as path from "node:path";
import { CARRIER_PROGRAM } from "../shared/carrier.ts";
import type { Mode } from "../shared/modes.ts";
import { showsAsItself } from "../shared/visible.ts";
import {
	analyzeBash,
	argumentsFromInput,
	type BashAnalysis,
	behindOneOf,
	type BuiltinsOff,
	bindsNamesToPrograms,
	builtinsTurnedOff,
	braceExpansions,
	commandBehindReservedWords,
	commandForms,
	conditionFiles,
	directorySearch,
	findStartsAndRuns,
	holdsTextsEvaluatedLate,
	isFileCommand,
	isReadOnlyInvocation,
	linkTargets,
	MOST_LAST_OPERANDS_OF_A_LINK,
	namesATableProgram,
	namesFromInput,
	neverRunsItsInput,
	onlyReadsWhatItCopies,
	onlySaysWhatANameIs,
	PASSES_OVER_PROGRAMS,
	pathArguments,
	possibleCommands,
	programOf,
	ranByBashItself,
	readerBehindAWrapper,
	runByFind,
	runByXargs,
	runsNothingElse,
	runsNothingThatWrites,
	scriptSegments,
	setsVariable,
	type StartedWord,
	startedWords,
	tableProgramNames,
	type Transfer,
	transferRead,
	UNKNOWN_COMMAND,
	UNKNOWN_GIT_SUBCOMMAND,
	withItsScripts,
	wordsOnlyRead,
	wordsThatMayBeStarted,
} from "./bash-analysis.ts";
import { hookOfAReadIn, namesAProgramGitStarts, programGitStarts, TELLS_GIT_TO_SIGN, whatAWritingGitLineReads, whatGitMayRun, workedFrom } from "./git-repository.ts";
import { readRegularBytes } from "../shared/regular-file.ts";
import { readJsonFile } from "./json-file.ts";
import { expandWord, isInside, isOrHolds, leftToItsOpener, type Location, mayHoldAPattern, physicalPath, placeOf, shellPath, shellPaths } from "./paths.ts";
import {
	allowRuleForSegment,
	FAMILIES_ALWAYS_ALLOW_OFFERS as PREFIX_RULE_OK,
	findMatchingRule,
	findPossibleBashRule,
	isAboveRule,
	isExactLineRule,
	type PathContext,
	pathRuleMatches,
	pathRuleMayMatch,
	READ_TOOLS,
	type Rule,
	type RuleSet,
	type Target,
	type ToolCall,
	targetLocation,
	WRITE_TOOLS,
} from "./rules.ts";
import {
	isRelativeEntry,
	leadingInside,
	mayBeRun,
	type ProgramFolders,
	programFolders,
	programOnPath,
	programsOfLine,
	programsOfTool,
	type SearchPath,
	shellEntries,
	sourcedOnPath,
	startsAProgram,
} from "./search-path.ts";
import { namedForRipgrep, namesIn, readerForGit, type StartedByItself } from "./started-by-itself.ts";

export { isMode, MODES, type Mode } from "../shared/modes.ts";

export interface EngineEnv extends PathContext {
	/** Directories the agent works in: file edits here follow the mode. */
	workspaceRoots: readonly string[];
	/** Further directories that may be read without a question. */
	readableRoots: readonly string[];
	/** Single files that may be read without a question, by the path the kernel reaches. */
	readableFiles?: readonly string[];
	/** Path globs whose modification always needs the user. */
	protectedPaths: readonly string[];
	/** Path globs the agent's configuration names: the code it loads or starts. Their modification always needs the user too. */
	namedPaths?: readonly string[];
	/** Files and folders of the pi that runs this session and of what starts it. Changing one, or what one holds, always needs the user too. */
	agentPlaces?: readonly string[];
	/** The symbolic links the kernel goes through on its way to those places. Another link, or anything else, put at one of them leads the same path elsewhere: that needs the user too. What is written below one by its name lands where it leads. */
	agentLinks?: readonly string[];
	/**
	 * The files that tell a program the session starts what to start by itself, and are no part
	 * of the agent's configuration: the configuration git reads besides a repository's, the
	 * options ripgrep reads, the file bash reads before each line it runs. What they name is
	 * taken for the user's choice, so changing one always needs the user too, wherever it
	 * lies; so does putting something else at such a file, at a folder above it or at a
	 * symbolic link on the way to it.
	 */
	programConfigurations?: readonly ProgramConfiguration[];
	/**
	 * The PATH the session starts programs by name with. A folder of it inside the workspace is
	 * not changed without the user, and a name it resolves to a file of the workspace is no
	 * program a table describes. Not given: no name is looked up, and no folder is one of the PATH.
	 */
	searchPath?: SearchPath;
	/**
	 * The variables a program the session starts inherits, as they stood when the session
	 * started. git and ripgrep read in them which configuration to take and which programs to
	 * start by themselves. Not given: none is set, and the configuration of git is the one of
	 * the system and of the home directory.
	 */
	environment?: Readonly<Record<string, string | undefined>>;
	/** Another call decided with this one, and not run yet, may change the files: see `PathContext`. */
	foldersMayAppear?: boolean;
}

/** A kind of file a program the session starts reads for what to start by itself: see `EngineEnv.programConfigurations`. */
export interface ProgramConfiguration {
	/** What the files are, as it is said to the user: "the configuration git reads". */
	what: string;
	/** Each file by the path it is named by and by the path the kernel reaches, whether or not a file stands there. */
	places: readonly string[];
	/** The symbolic links the kernel goes through on its way to those files. */
	links: readonly string[];
}

export interface ToolMeta {
	/** Harness tools that only talk to the user, the task list or other agents. */
	internal?: boolean;
	readOnly?: boolean;
	/** Reaches the network or another open set of external systems. */
	openWorld?: boolean;
}

export type Decision =
	| { action: "allow"; reason: string }
	| { action: "deny"; reason: string }
	| {
			action: "ask";
			reason: string;
			suggestedRule?: string;
			/** The rule is one for this session only: what the line starts depends on where its names lead in this project, so it is not offered to be saved for every project. */
			sessionOnly?: true;
	  }
	| { action: "classify"; reason: string; suggestedRule?: string };

interface SegmentFacts {
	words: string[];
	/** The words bash passes the program, patterns expanded; undefined when they cannot be listed. */
	run: string[] | undefined;
	/** A recognised read-only invocation that prints nothing but what it is given by name. */
	readOnly: boolean;
	/** A recognised content search that descends into a directory. */
	searchesDirectory: boolean;
	fileCommand: boolean;
	/** Every argument that may name a file, as the shell and the kernel resolve it: one that is not known to name any says so (`Target.supposed`). */
	paths: Target[];
	/** For mv and cp: what is moved or copied, and where to; `recursive` where it brings a tree. */
	transfer: { sources: Location[]; destination: Location[]; recursive?: boolean } | undefined;
	/** A pattern of the segment read where a command of the line, or another call, may have made names: what it stands for is not what is listed now. */
	behindPatterns: string[];
	/** What the moves, the copies and the links a find of the segment is told to run take from or link to, with what find found in the place of `{}`: see `BashFacts.takenByFind`. */
	takenByFind: Location[];
	/** The same for what an xargs of the segment is told to run, with the words it is handed from its input: see `BashFacts.takenByXargs`. */
	takenByXargs: Location[];
	/** The arguments that name a place relative to the directory the command runs in. */
	relative: string[];
	/** A program of the workspace the command starts, or may start, under a name of the line: see `startedInTheWorkspace`. */
	local: StartedThere | undefined;
	/**
	 * Those of its paths that are only read: by bash itself (the folders of a PATH set in front
	 * of the command, the script it sources, what `[[ … ]]` tests), and by a program of the
	 * tables in an invocation that only reads.
	 */
	onlyRead: Location[];
	/** The places the command may put something else at: see `BashFacts`. */
	replaces: Location[];
	/** The places a link of the command is made at: see `BashFacts`. */
	linkedAt: Location[];
}

interface BashFacts {
	segments: SegmentFacts[];
	opaque: string[];
	/** Nothing hides what the line runs. */
	plain: boolean;
	/** Files the line redirects from or to. */
	redirected: Location[];
	/** What the line names from the directory a command runs in: arguments, and what it redirects from or to. */
	relative: string[];
	/** Those of them bash expands as a pattern. */
	relativePatterns: string[];
	/** What the line moves or copies, and where to. */
	transfers: { sources: Location[]; destination: Location[]; recursive?: boolean }[];
	/**
	 * What the moves, the copies and the links a find of the line is told to run take from or
	 * link to, read off their words with each starting point of the find in the place of `{}`.
	 * What find hands such a command is an entry it found at that place or below: it may be the
	 * folder itself, and it may be a file that has nothing to do with it.
	 */
	takenByFind: Location[];
	/**
	 * What the moves, the copies and the links an `xargs` of a segment is told to run take from or
	 * link to (`runByXargs`): the words it is handed from its input may name the place it writes.
	 * One of them this cannot read is a place the command may write at, which is asked about.
	 */
	takenByXargs: Location[];
	/** Every location the line names: one read from a word that is not known to name a file says so (`Target.supposed`). */
	paths: Target[];
	readOnly: boolean;
	fileCommandsOnly: boolean;
	/** Read-only but for a content search over a directory. */
	recursiveSearch: boolean;
	/** Name of another agent harness this line starts, if any. */
	startsAgent: string | undefined;
	/** A git command that rewrites the repository's configuration. */
	rewritesGitConfig: boolean;
	/** The line changes directory to a place that cannot be read off it: `cd -`, a pattern, a name looked up in CDPATH. */
	unknownDirectory: boolean;
	/** A word of the line starts with a tilde that bash turns into a directory this cannot name. */
	unknownPlace: boolean;
	/** A pattern of the line stands for names that cannot be listed: too many of them, or one that is no valid text. */
	unlistedPattern: boolean;
	/** Patterns of the line read where a command of it, or another call, may have made names: what each stands for may be a file a rule covers. */
	behindPatterns: string[];
	/** A copy of the line is told to follow the links of a tree that cannot be walked: what it takes is not known. */
	unlistedTree: boolean;
	/** The line runs git where it reads a repository or a configuration that is not the project's own, protected one: what it runs is not known. */
	foreignGit: boolean;
	/** Why the repository git finds by itself may make it run something else, when that is the case. */
	foreignRepository: string | undefined;
	/** The key by which the configuration of that repository names a program a git line that does more than read may start. */
	foreignProgram: string | undefined;
	/** A glob at the start of a word: it may expand, now or by the time the line runs, to a name that starts with a dash. */
	optionGlob: boolean;
	/** A program the line starts by a name that the PATH resolves to a file of the workspace, said as the reason the line is asked about for. */
	workspaceProgram: string | undefined;
	/** Such a program the line may start, said the same way: where what a name starts cannot be told, for a name a program starts by itself, and where the words that name what the line starts cannot be told (`mayStartInTheWorkspace`). */
	possibleWorkspaceProgram: string | undefined;
	/** The places among `paths` that bash itself only reads, each as many times as the line names it so. */
	onlyRead: Location[];
	/**
	 * The places the line may put something else at: what a move takes away, where a link is
	 * made, the entry a move or a copy puts a link at or writes with a tree that cannot be
	 * listed, and what a move or a copy outside the grammar of the file commands may write to.
	 */
	replaces: Location[];
	/**
	 * The places a link of the line is made at (`linkPlaces`), the ones a find of the line is told
	 * to make included, a folder that stands at the last operand taken to stay: the links are
	 * then made inside it. What stands at such a place afterwards has another name too, the one
	 * the link leads to: the files below it are not the line's to list.
	 */
	linkedAt: Location[];
}

/**
 * Other agent harnesses, by the names their programs and packages go by. Starting one from
 * the shell hands it work outside this session's checks.
 */
const AGENT_PROGRAMS = new Map([
	["pi", "pi"],
	["pi-coding-agent", "pi"],
	// The carrier starts pi: a line that starts it starts another agent, as a line of pi does.
	[CARRIER_PROGRAM, "pi"],
	["claude", "claude"],
	["claude-code", "claude"],
	["codex", "codex"],
	["opencode", "opencode"],
	["opencode-ai", "opencode"],
	["kimi", "kimi"],
	["gemini", "gemini"],
	["gemini-cli", "gemini"],
	["aider", "aider"],
	["aider-chat", "aider"],
	["goose", "goose"],
	["amp", "amp"],
]);
/** A file inside the installed package of an agent, as an interpreter would be given it. */
const AGENT_PACKAGE_FILE = /(?:^|\/)(pi-coding-agent|claude-code|gemini-cli|opencode-ai|aider-chat)\/./;

/**
 * This package, by the name its manifest gives it, and the files of it that start pi: the
 * launcher of a checkout, the one of a store, and the GUI's server, which starts a pi for each
 * thread a page opens and answers that pi's questions for whoever holds the page's address.
 */
export const THIS_PACKAGE = "pi-claw";
export const LAUNCHERS_OF_THIS_PACKAGE: readonly string[] = ["bin/pi", "bin/pi-store", "gui/server.ts"];
/** A manifest larger than this is not read: a folder that holds one is no checkout of this package. */
const LARGEST_MANIFEST = 1 << 20;

/** git subcommands that write `.git/config` or install hooks: what git runs next depends on them. */
const GIT_CONFIGURATION_COMMANDS = new Set(["config", "remote", "submodule", "init", "lfs", "maintenance"]);

/** Beyond this many entries a directory tree is not walked: what it holds is then unknown. */
const MAX_TREE_ENTRIES = 2000;
/** A line names at most this many working directories before the rest are ignored. */
const MAX_DIRECTORIES = 16;

/**
 * Where a shell word may lead from a directory: the place it names as written and, when bash
 * expands it as a pattern, every file it may stand for. Whether bash does is the caller's to
 * say: a word in quotes and the value of an assignment are the text they are. An expansion
 * that cannot be listed gives an unknown location and is told to `unlisted`: the word may
 * then be any file.
 */
function locations(arg: string, cwd: string, home: string, pattern: boolean, hidden = false, unlisted?: () => void, asWritten = true): Location[] {
	// Every place the word may name: a tilde at its start has more than one reading.
	const places = (word: string): Location[] =>
		(shellPaths(word, cwd, home) ?? [shellPath(word, cwd, home)]).map((written) => {
			// One walk says where the word leads and whether it goes on below a place only its opener knows.
			const place = placeOf(written, { cwd });
			return place.left === "descriptor" ? { lexical: path.resolve(written), physical: undefined, unnamed: true } : { lexical: path.resolve(written), physical: place.physical };
		});
	if (!pattern || !mayHoldAPattern(arg)) return places(arg);
	const expanded = expandWord(arg, cwd, home, hidden);
	if (expanded === undefined) {
		unlisted?.();
		return [{ lexical: path.resolve(shellPath(arg, cwd, home)), physical: undefined }];
	}
	// Without a match bash passes the pattern as written: a name for a program that may match
	// it by itself, and no file for one that only opens what it is given. The folder bash lists
	// to look for a match is read either way.
	return [...places(asWritten ? arg : listedFolder(arg)), ...expanded.flatMap(places)];
}

/** The folder bash lists first to expand a pattern: the path in front of the first component that holds one. */
function listedFolder(word: string): string {
	const parts = word.split("/");
	const first = parts.findIndex(mayHoldAPattern);
	if (first < 0) return word;
	const before = parts.slice(0, first).join("/");
	return before !== "" ? before : word.startsWith("/") ? "/" : ".";
}

function isDirectory(target: string): boolean {
	try {
		return statSync(target).isDirectory();
	} catch {
		return false;
	}
}

/** Whether something may stand at a path: it does, or whether it does cannot be told. */
function mayExist(target: string): boolean {
	try {
		return lstatSync(target, { throwIfNoEntry: false }) !== undefined;
	} catch {
		return true;
	}
}

/** The path an address of a file gives, behind its scheme: what follows the host, as written and with what `%` stands for. */
/**
 * The file a word hands a program by a mark, as curl and others read one: `@file`,
 * `field=@file`, `field=<file`, with what may follow the name behind a `;`. A word that names
 * no file that way gives none.
 */
function fileBehindAMark(word: string): string[] {
	const marked = /^(?:[^=@<]*=)?[@<]([^-@<=][^;]*)/.exec(word)?.[1];
	return marked === undefined || marked === "" ? [] : [marked];
}

/**
 * The names a download is kept under where the program names the file after the address:
 * `wget URL` unless it is told where to write, `curl -O URL`. Each is a file the line writes,
 * in the directory it runs in or in the folder it is told (`-P`, `--directory-prefix`,
 * `--output-dir`).
 */
function namesOfDownloads(words: readonly string[]): string[] {
	const programs = words.map((word) => word.slice(word.lastIndexOf("/") + 1));
	const toldTheName = words.some((word) => /^-[A-Za-z]*O/.test(word) || word.startsWith("--remote-name") || word.startsWith("--output-document"));
	// wget keeps a page under the name its address ends with unless told where; curl only when told to.
	if (programs.includes("wget") ? toldTheName : !(programs.includes("curl") && toldTheName)) return [];
	const names = words.flatMap((word) => {
		const pathOf = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]*([^?#]*)/.exec(word)?.[1];
		const last = pathOf?.split("/").filter((part) => part !== "").pop();
		if (last === undefined) return [];
		try {
			return [...new Set([last, decodeURIComponent(last)])];
		} catch {
			return [last];
		}
	});
	const folders = words.flatMap((word, index) => {
		const attached = /^(?:-P|--directory-prefix=|--output-dir=)(.+)$/.exec(word)?.[1];
		if (attached !== undefined) return [attached];
		return word === "-P" || word === "--directory-prefix" || word === "--output-dir" ? words.slice(index + 1, index + 2) : [];
	});
	return names.flatMap((name) => [name, ...folders.map((folder) => `${folder}/${name}`)]);
}

function fileOfAddress(rest: string): string[] {
	const written = rest.replace(/^[^/]*/, "");
	if (written === "") return [];
	try {
		return [...new Set([written, decodeURIComponent(written)])];
	} catch {
		return [written];
	}
}

/** Whether a word starts with a dash or with what bash may read as a pattern: what it expands to may start with a dash. */
const startsWithGlob = (word: string): boolean => /^(?:[*?-]|\[[^/]*\])/.test(word);

/**
 * The words bash hands a program: each word that holds an unquoted glob replaced by the file
 * names it may expand to. A program is judged on these, not on the pattern: a pattern is one
 * word where bash passes several, and a file may be named like an option. Undefined when the
 * expansion cannot be listed or may hold a name that starts with a dash. `asListedNow` asks
 * for the words as the files stand now, a pattern at the start of a word listed too: what the
 * program would be handed if nothing changed before it runs, a name that starts with a dash
 * among them, which the grammar of the program then reads as the option it is.
 */
function asRun(words: readonly string[], globs: ReadonlySet<string>, env: EngineEnv, hidden: boolean, asListedNow = false): string[] | undefined {
	const run: string[] = [];
	for (const word of words) {
		if (!globs.has(word)) {
			run.push(word);
			continue;
		}
		// The files are listed now and the line runs later: a pattern that can match a name
		// starting with a dash is never taken for a list of operands, whatever it matches now.
		if (startsWithGlob(word) && !asListedNow) return undefined;
		const names = expandWord(word, env.cwd, env.home, hidden);
		if (names === undefined) return undefined;
		// Without a match bash passes the pattern itself.
		run.push(...(names.length === 0 ? [word] : names));
	}
	return run;
}

/** Where the commands of a line may run. */
interface Directories {
	/** The directories that can be read off the line: the session's, and each one the line goes to. */
	known: readonly string[];
	/** The line goes somewhere that cannot be read off it: `cd -`, a name looked up in CDPATH, more directories than are followed. Any relative path of the line may then lead anywhere. */
	unknown: boolean;
	/**
	 * The line goes to a directory that is not on the line: one a variable or a substitution
	 * names, or one a word names under a root of the workspace that is no folder as the files
	 * stand and that no `mkdir` of the line makes (the string a program puts each of its
	 * arguments in the place of, a folder another command makes). Such a word is one `cd` or
	 * `pushd` is given, or one an option names for a program that runs another, or for git in
	 * front of its subcommand: what is started from that directory is read for those, and for
	 * any other program the option may be another one. For a path of the line that
	 * is no more unknown than any path a variable hides; a name looked up under an entry of
	 * the PATH read from the directory a command runs in may start a file of that directory.
	 * A folder that is not there outside every root hides nothing: what stands there by the
	 * time a command runs is no file of the workspace, as for a folder that is there.
	 */
	hidden: boolean;
	/** How that directory is hidden, said as what ends a reason about the directory a line goes to. */
	hiddenAs?: string;
}

/** What is said of a directory a line goes to and does not show: see `Directories.hidden`. */
const NAMED_BY_A_VARIABLE = "a variable or a substitution names";
const NOT_THERE = "that is no folder as the files stand";

/**
 * The directories the commands of a line may run in: the session's, and each one a `cd` or
 * `pushd` of the line leads to. A relative path of the line is resolved against all of them.
 */
function workingDirectories(segments: readonly string[][], env: EngineEnv): Directories {
	const known = [env.cwd];
	// What bash may hold as its own idea of the directory: `cd` takes `..` off the text of
	// that path, not off the directory a link led to.
	const logical = [env.cwd];
	let unknown = false;
	let hiddenAs: string | undefined;
	/** The commands each segment runs, as far as they can be told. */
	const commands = segments.map((words) => commandForms(words));
	/** The words each `mkdir` of the line is given for a folder. */
	const given = commands
		.flat()
		.filter((form) => form[0] === "mkdir")
		.flatMap((form) => form.slice(1).filter((word) => !word.startsWith("-")));
	/**
	 * Each folder an `mkdir` of the line is given, from a directory the line may be in, with the folders above it: it is there by the
	 * time a command runs in it, with nothing in it the line does not put there. Worked out once for each such directory.
	 */
	const made = new Set<string>();
	let madeFrom = 0;
	const isMade = (place: string): boolean => {
		for (; madeFrom < known.length; madeFrom++) {
			for (const operand of given) {
				for (const folder of shellPaths(operand, known[madeFrom], env.home) ?? []) {
					for (let above = path.resolve(folder); above !== path.dirname(above) && !made.has(above); above = path.dirname(above)) made.add(above);
				}
			}
		}
		return made.has(path.resolve(place));
	};
	/** Whether a word the line goes to names a folder from one of some directories: one that stands there, or one the line makes. */
	const isThere = (target: string, from: readonly string[]): boolean => from.some((directory) => (shellPaths(target, directory, env.home) ?? []).some((place) => isDirectory(physicalPath(place) ?? "") || isMade(place)));
	/** Whether a word the line goes to may name a place under a root of the workspace, from one of some directories: one whose place cannot be told may. */
	const mayLieInTheWorkspace = (target: string, from: readonly string[]): boolean =>
		from.some((directory) =>
			(shellPaths(target, directory, env.home) ?? []).some((place) => {
				const reached = physicalPath(place);
				return reached === undefined || isInside({ lexical: place, physical: reached }, env.workspaceRoots);
			}),
		);
	const reach = (place: string | undefined) => {
		if (place === undefined || known.includes(place)) return;
		// More directories than are followed: where the next command runs is not known any more.
		if (known.length >= MAX_DIRECTORIES) unknown = true;
		else known.push(place);
	};
	// A directory the line goes to and this cannot name (a descriptor that is a folder, a path too long to follow): the line runs somewhere unknown from there.
	const reachOrUnknown = (place: string | undefined) => {
		if (place === undefined) unknown = true;
		else reach(place);
	};
	const add = (target: string) => {
		// A tilde bash turns into a directory this cannot name leads nowhere here: the line is then asked about as a whole.
		for (const from of [...known]) for (const place of shellPaths(target, from, env.home) ?? []) reachOrUnknown(physicalPath(place));
		for (const from of [...logical]) {
			for (const place of shellPaths(target, from, env.home) ?? []) {
				const textual = path.resolve(place);
				if (!logical.includes(textual) && logical.length < MAX_DIRECTORIES) logical.push(textual);
				reachOrUnknown(physicalPath(textual));
			}
		}
	};
	// With CDPATH, `cd name` looks the name up in each of its directories before the current one.
	const searchPath = [process.env.CDPATH, ...segments.flatMap((words) => words.filter((word) => word.startsWith("CDPATH=")).map((word) => word.slice(7)))].filter((value) => value !== undefined);
	const change = (target: string, hides: boolean) => {
		// What a variable or a substitution names is not on the line: as for any path, it is
		// left to what the line shows, and said for the lookup of a name, which an entry of the
		// PATH may be read from there. A pattern names the directories it matches.
		if (/[$`]/.test(target)) {
			hiddenAs ??= NAMED_BY_A_VARIABLE;
			return;
		}
		if (mayHoldAPattern(target)) {
			for (const from of [...known]) {
				const names = expandWord(target, from, env.home);
				if (names === undefined) unknown = true;
				else for (const name of names) add(name);
			}
			return;
		}
		// A word that names no folder from anywhere the line may be, as the files stand, and that the line does not make: a
		// program puts something else in its place (`xargs -I{} git -C {} diff`, `find -exec`), or another command makes
		// the folder. Where the line goes is then not on it, as for a directory a variable names, unless it lies outside
		// every root of the workspace.
		let there = isThere(target, known);
		const inside = mayLieInTheWorkspace(target, known);
		add(target);
		if (!/^(?:[/~]|\.\.?(?:\/|$))/.test(target)) {
			for (const value of searchPath) {
				if (/[$`]/.test(value) || mayHoldAPattern(value)) unknown = true;
				else {
					// bash expands a tilde at the start of each entry: one it turns into a place this cannot name leads nowhere known.
					for (const entry of value.split(":")) {
						const places = shellPaths(entry === "" ? "." : entry, env.cwd, env.home);
						if (places === undefined) unknown = true;
						else {
							for (const place of places) add(path.join(place, target));
							there ||= isThere(target, places);
						}
					}
				}
			}
		}
		if (hides && !there && inside) hiddenAs ??= NOT_THERE;
	};
	// The line may set what a `cd` without a directory and `cd -` read: where they lead is then not what this process was started with.
	const setsHome = setsVariable(segments, "HOME");
	const setsOldDirectory = setsVariable(segments, "OLDPWD");
	const setsStack = setsVariable(segments, "DIRSTACK");
	// A search path a builtin was given by name holds a value that is not on the line; an option of bash may make `cd` read its operand as a variable.
	const searchPathUnknown = setsVariable(segments, "CDPATH", true) || segments.some((words) => words.some((word) => word.startsWith("CDPATH+=") || word.startsWith("CDPATH[")));
	const readsOperandsOtherwise = segments.some((words) => words.some(setsAnOptionOfBash));
	for (const [index, words] of segments.entries()) {
		const forms = commands[index];
		for (const form of forms) {
			// `popd` and `cd -` lead back to a directory the line has been in, or to the one bash was told it came from.
			// The stack of directories, once the line has written into it, leads where it says.
			if ((form[0] === "popd" || form[0] === "pushd") && setsStack) unknown = true;
			if (form[0] !== "cd" && form[0] !== "pushd") continue;
			const operand = form.slice(1).find((word) => word === "-" || !word.startsWith("-"));
			if (operand === "-") {
				if (setsOldDirectory) unknown = true;
				else reach(process.env.OLDPWD === undefined ? undefined : physicalPath(process.env.OLDPWD));
			} else {
				if (setsHome && (operand === undefined || operand.startsWith("~"))) unknown = true;
				if (operand !== undefined && (readsOperandsOtherwise || (searchPathUnknown && !/^(?:[/~]|\.\.?(?:\/|$))/.test(operand)))) unknown = true;
				// `pushd +2` turns the stack of directories: it leads to one the line has been in.
				if (form[0] === "pushd" && operand !== undefined && /^[+-][0-9]+$/.test(operand)) continue;
				change(operand ?? "~", true);
			}
		}
		// A program told to work elsewhere: `env -C dir`, `git -C dir`, `make -C dir`, `tar -C dir`. A word that names no folder
		// hides where the line goes for a program that runs another, which starts its command there, and for git told so in front
		// of its subcommand, which reads its configuration from there. For any other program the option may be another one, and
		// its word no directory (`grep -C 3`, `ssh -C host`, `git blame -C`).
		words.forEach((word, index) => {
			const separate = word === "-C" || word === "--directory" || word === "--chdir";
			const directory = separate ? words[index + 1] : /^--(?:directory|chdir)=./.test(word) ? word.slice(word.indexOf("=") + 1) : /^-C./.test(word) ? word.slice(2) : undefined;
			if (directory !== undefined) change(directory, forms.length > 1 || amongTheOptionsOfGit(words, index));
		});
		// A program that runs another may start it in any directory it is given, under any
		// option: each of its arguments that is a directory is one the command may run in.
		if (forms.length > 1) {
			for (const word of words) {
				const value = word.startsWith("-") && word.includes("=") ? word.slice(word.indexOf("=") + 1) : word;
				if (value === "" || value.startsWith("-") || /[$`]/.test(value) || mayHoldAPattern(value)) continue;
				if ([...known].some((from) => isDirectory(physicalPath(shellPath(value, from, env.home)) ?? ""))) add(value);
			}
		}
	}
	return { known, unknown, hidden: hiddenAs !== undefined, hiddenAs };
}

/**
 * What `cp` and `mv` write besides the operands they name: copying or moving into a
 * directory writes an entry of that directory for each source, and a link already there
 * under that name is written through. A tree brings every entry it holds below the entry
 * written: each is a file of the line, reached as the kernel reaches it, so that a link at
 * the place it lands on is seen. `taken` is each of them where it is before: a copy reads it
 * there, a move takes it from there.
 *
 * What is written is listed for a command of the grammar of the file commands whose roles
 * are told. For any other one, the files of the trees it may take are read where they are,
 * for the rules that deny a file by its name: those of what it copies or moves as its roles
 * are read, and those of every operand where they are not: any of them may be the tree taken.
 */
function copyTargets(transfer: Transfer | undefined, fileCommand: boolean, env: EngineEnv): { written: Location[]; taken: Location[] } {
	if (transfer === undefined || transfer.program === "ln") return { written: [], taken: [] };
	const { roles } = transfer;
	if (roles === undefined || !transfer.told || !fileCommand) return { written: [], taken: transfer.trees ? filesOfTrees(roles?.sources ?? transfer.operands, env) : [] };
	const destination = shellPath(roles.destination, env.cwd, env.home);
	const reached = physicalPath(destination);
	// A destination that is a directory is written into, whether it is named last or by `-t`, unless `-T` says it is the entry itself.
	const intoDirectory = reached !== undefined && isDirectory(reached) && !roles.flags.has("-T") && !roles.flags.has("--no-target-directory");
	const sources = roles.sources;
	const entries = intoDirectory ? sources.map((source) => `${reached}/${roles.flags.has("--parents") ? source : path.basename(source)}`) : [destination];
	const targets: Location[] = [];
	const taken: Location[] = [];
	entries.forEach((entry, index) => {
		const target = { lexical: path.resolve(entry), physical: physicalPath(entry) };
		targets.push(target);
		const written = shellPath(sources[index] ?? sources[0], env.cwd, env.home);
		// A link put at the entry leads where it says, whatever stood there.
		if (mayBeALink(written, env)) targets.push({ ...entryAt(entry), replaced: true });
		// What a tree brings: every file of the source lands below the entry written, under the
		// name it has there. A file a rule covers, code the agent loads: each is written as if by name.
		const source = physicalPath(written);
		if (transfer.trees && source !== undefined && isDirectory(source)) {
			const links: string[] = [];
			const brought = entriesBelow(source, links);
			// A tree that cannot be listed may hold a link under any name: the entry it is written at is one the line puts something else at.
			if (brought === undefined) targets.push({ ...entryAt(entry), replaced: true });
			if (brought === undefined) targets.push({ lexical: target.lexical, physical: undefined });
			else {
				// A link the tree brings stands at its place below the entry, in the place of a folder that was there or was to be made there.
				targets.push(...links.map((below) => ({ ...entryAt(path.join(entry, below)), replaced: true as const })));
				targets.push(...brought.map((below) => ({ lexical: path.resolve(entry, below), physical: physicalPath(path.join(entry, below)) })));
				// A copy reads each file where it is, and a move takes it from there: one a rule covers by the name it has there is a file of the line.
				taken.push(...brought.map((below) => ({ lexical: path.join(source, below), physical: path.join(source, below) })));
			}
		}
	});
	// A destination that is no directory as the files stand may be one by the time the command runs: the trees of its other sources are taken too.
	if (transfer.trees && !intoDirectory) taken.push(...filesOfTrees(sources.slice(1), env));
	return { written: targets, taken };
}

/** The files below each of some operands that is a folder, where they are: what a copy or a move that takes that tree reads or takes away. A tree that cannot be listed gives none. */
function filesOfTrees(operands: readonly string[], env: EngineEnv): Location[] {
	return operands.flatMap((operand) => {
		const source = physicalPath(shellPath(operand, env.cwd, env.home));
		const below = source !== undefined && isDirectory(source) ? entriesBelow(source) : undefined;
		return (below ?? []).map((entry) => ({ lexical: path.join(source as string, entry), physical: path.join(source as string, entry) }));
	});
}

/**
 * Whether what a move or a copy takes from a path may be a symbolic link: one stands there,
 * what stands there cannot be looked at, or nothing does and another call decided with this
 * one may put one there by the time the line runs.
 */
function mayBeALink(target: string, env: EngineEnv): boolean {
	try {
		const found = lstatSync(target, { throwIfNoEntry: false });
		return found === undefined ? env.foldersMayAppear === true : found.isSymbolicLink();
	} catch {
		return true;
	}
}

/**
 * The path of everything below a directory, from it. Undefined when the tree is too large to
 * walk, cannot be listed, or holds a name that is no text: what it brings is then not known.
 * The symbolic links among them are told to `links`.
 */
function entriesBelow(directory: string, links: string[] = []): string[] | undefined {
	const found: string[] = [];
	const pending = [""];
	while (pending.length > 0) {
		const current = pending.pop() as string;
		let entries: Dirent<Buffer>[];
		try {
			entries = readdirSync(path.join(directory, current), { withFileTypes: true, encoding: "buffer" });
		} catch {
			return undefined;
		}
		for (const entry of entries) {
			const name = entry.name.toString("utf8");
			if (!Buffer.from(name, "utf8").equals(entry.name) || found.length >= MAX_TREE_ENTRIES) return undefined;
			const below = current === "" ? name : `${current}/${name}`;
			found.push(below);
			if (entry.isSymbolicLink()) links.push(below);
			if (entry.isDirectory()) pending.push(below);
		}
	}
	return found;
}

/** What one decision found out about the programs the session starts by name. */
interface Started {
	/** The folders of the PATH inside the workspace, with the links on the way to them. */
	folders?: ProgramFolders;
	/** Those of them that hold the user's own programs: see `usersOwnFolders`. */
	own?: readonly string[];
	/** Whether an entry of the PATH is read from the directory a program is started in. */
	relative?: boolean;
	/** Whether an entry of the PATH is a place of the workspace the session writes without a question: one read from the directory a command runs in, or a root. */
	open?: boolean;
	/** The entries of the PATH that may lead a name to a file of the workspace at all. */
	inside?: readonly string[];
	/** For a name and the directory it is looked up from: the file of the workspace it starts, if it starts one, and the entry of the PATH its lookup went past that this cannot name. */
	programs: Map<string, { file: string | undefined; unnamed: string | undefined }>;
	/** For a program of the tables: the program of the workspace it may start by itself, said as a reason. Looked for once in a decision. */
	byItself: Map<string, string | undefined>;
	/** Whether the user's configuration keeps the text of a diff driver, which makes a `reference-transaction` hook one a read starts. */
	keepsText?: boolean;
}

/** Kept under the environment of one decision, and gone with it. */
const STARTED = new WeakMap<object, Started>();

function startedUnder(env: EngineEnv): Started {
	let started = STARTED.get(env);
	if (started === undefined) {
		started = { programs: new Map(), byItself: new Map() };
		STARTED.set(env, started);
	}
	return started;
}

const NO_FOLDERS: ProgramFolders = { folders: [], fixed: [], shared: [], links: [] };

/** The folders of the session's PATH inside the workspace, each as written and as the kernel reaches it, with the links on the way to them: looked for once in a decision. */
function programFoldersOf(env: EngineEnv): ProgramFolders {
	if (env.searchPath === undefined) return NO_FOLDERS;
	const started = startedUnder(env);
	started.folders ??= programFolders(env.searchPath, env.cwd, env.workspaceRoots, env.home);
	return started.folders;
}

/**
 * The folders of the PATH that hold the user's own programs, though they lie in the
 * workspace: the ones the PATH names in full below a root that is the home directory or holds
 * it. A session that works from the home directory has the user's installation in its
 * workspace (`~/.cargo/bin`, `~/.local/bin`): those folders are written with the user's word
 * only, as any folder of the PATH there, and what stands in them is what the user put on the
 * PATH. None where no root holds the home directory: a folder of the PATH below the root of a
 * project holds programs of the project. Looked for once in a decision.
 */
function usersOwnFolders(env: EngineEnv): readonly string[] {
	const started = startedUnder(env);
	if (started.own === undefined) {
		const homes = [env.home, physicalPath(env.home)].filter((home) => home !== undefined);
		const holders = env.workspaceRoots.filter((root) => homes.some((home) => isOrHolds(root, home)));
		started.own = holders.length === 0 ? [] : programFoldersOf(env).fixed.filter((folder) => holders.some((root) => folder.startsWith(`${root}/`)));
	}
	return started.own;
}

/**
 * The entries of the session's PATH that lead a name to a file of the workspace as the files
 * stand, looked for once in a decision: among the ones the session kept when it started,
 * where it handed them, among every entry otherwise. An entry the session found nothing at
 * is one of them once its folder is there.
 */
function entriesInsideOf(env: EngineEnv): readonly string[] {
	if (env.searchPath === undefined) return [];
	const started = startedUnder(env);
	started.inside ??= leadingInside(env.searchPath.inside ?? shellEntries(env.searchPath), env.workspaceRoots);
	return started.inside;
}

/**
 * Whether a file a name starts is a program of the project. The folder the name stands in
 * says so first: what stands in a folder the kernel reaches inside the workspace is the
 * project's whatever it is, a link to a program of the machine included, since whoever writes
 * the folder chooses where a link there leads and under which name. In a folder reached
 * outside the workspace (a folder of the machine, the profile of a package manager the
 * project holds a link to), the file the kernel reaches decides: a link of the machine to a
 * file of the workspace is that file. pi's own folder of programs is the agent's wherever it
 * lies, and is written with the user's word only; so is a folder of the user's own programs
 * (`usersOwnFolders`), whose files are the user's wherever they lead. A place that cannot be
 * told counts as one of the workspace. Every answer to "is this a program of the project" is
 * this one: for a name of the tables, for a name found in a place the session writes unasked,
 * for what a program starts by itself and for what pi starts for its own tools.
 */
function isOfTheWorkspace(file: string, env: EngineEnv): boolean {
	if (env.searchPath?.agentBin !== undefined && path.dirname(file) === env.searchPath.agentBin) return false;
	const folder = physicalPath(path.dirname(file));
	if (folder === undefined) return true;
	if (isInside({ lexical: folder, physical: folder }, env.workspaceRoots)) return !usersOwnFolders(env).includes(folder);
	const reached = physicalPath(file);
	return reached === undefined || isInside({ lexical: file, physical: reached }, env.workspaceRoots);
}

/** What is said of a line that starts a program of the workspace under a name, and of one that may. */
const STARTS = "Starts a program of the workspace by its name";
const MAY_START = "May start a program of the workspace by its name";

/**
 * The words a segment is read as a command from: those behind the reserved words bash reads in
 * front of a command, and every word for the header of a `for`, a `select` or a `case`, whose
 * list binds names a command of its body may open as files.
 */
function commandWords(words: readonly string[]): readonly string[] {
	const behind = commandBehindReservedWords(words);
	return behind.length === 0 ? words : behind;
}

/**
 * What a segment starts in the workspace under a name, said as the reason the line is asked
 * about for. `certain` when the line starts that program; otherwise it may: what the name
 * starts cannot be told, another program is handed the name and may run it, or a program of
 * the line starts it by itself.
 */
interface StartedThere {
	reason: string;
	certain: boolean;
}

/**
 * What the lookup of a name gives: the file of the workspace the name starts, said as the
 * name and that file; and why what it starts cannot be told, said as the reason a line is
 * asked about for.
 */
interface Led {
	starts?: string;
	mayStart?: string;
}

/**
 * A program a segment starts by a name of the tables that the PATH of a shell line leads to a
 * file of the workspace for. bash looks a command word without a slash up in the PATH unless
 * the word is one of its own, and a program that runs another looks up the name it is given:
 * such a file is a program of the project under the name of one of the machine's, and what a
 * table says of that name is not said of it. An entry of the PATH that is relative is read
 * from each directory the command may run in; where that directory cannot be read off the
 * line, and where bash looks the name up in a folder this cannot name, the name may start a
 * file of any folder. What a program of the tables starts by itself is looked up with the
 * word that names the program (`startedByItself`), whichever way the word leads to it: by a
 * path, by the standard PATH bash is told to find it in, as one of git's own `git-<subcommand>`
 * programs (`programOf`). A segment of a text another program may run (`mayNotRun`) may start
 * what it names. Each name is looked up once in a decision. `builtinsOff` are the builtins
 * of bash the line turns off: each is then looked up as any other name.
 */
function startedInTheWorkspace(words: readonly string[], directories: Directories, env: EngineEnv, mayNotRun: boolean, rebound: string | undefined, builtinsOff: BuiltinsOff): StartedThere | undefined {
	const searchPath = env.searchPath;
	if (searchPath === undefined) return undefined;
	let possible = rebound;
	for (const { word, byBash, byAProgram, standard } of startedWords(words)) {
		if (word === "") continue;
		// Named by a path or found in the standard PATH, the program is the same one: what it starts by itself is still looked up, in the PATH it inherits.
		possible ??= startedByItself(programOf(word), directories, env);
		// A word that is a path names the file it starts by itself, one bash finds in its standard PATH is no name of the session's, and bash looks none of its own names up.
		if (word.includes("/") || standard === true || (byBash && ranByBashItself(word, builtinsOff))) continue;
		const led = namesATableProgram(word) ? leadsIntoTheWorkspace(word, directories, searchPath, env, [], byAProgram !== true) : leadsToAnOpenPlace(word, directories, searchPath, env, byAProgram !== true);
		if (led.starts !== undefined && !mayNotRun) return { reason: `${STARTS} (${led.starts})`, certain: true };
		possible ??= led.starts !== undefined ? `${MAY_START} (${led.starts})` : led.mayStart;
	}
	return possible === undefined ? undefined : { reason: possible, certain: false };
}

/**
 * Where the PATH of a shell line leads a name, from the directories a command may run in: a
 * file of the workspace, unless the folder it stands in is one of `kept`; and, whether or not
 * it leads to one, why the name may start a file this cannot tell. bash went past an entry of
 * the PATH it reads as a folder this cannot name, where bash is what looks the name up
 * (`asBash`): a program that looks one up reads such an entry as the folder of that name. Or
 * an entry is read from the directory a command runs in, and the line goes to one that
 * cannot be read off it, or to one that is not on it (`Directories.hidden`).
 */
function leadsIntoTheWorkspace(word: string, directories: Directories, searchPath: SearchPath, env: EngineEnv, kept: readonly string[] = [], asBash = true): Led {
	const started = startedUnder(env);
	started.relative ??= shellEntries(searchPath).some(isRelativeEntry);
	let starts: string | undefined;
	let unnamed: string | undefined;
	for (const directory of started.relative ? directories.known : [env.cwd]) {
		const key = `${directory}/${word}`;
		let found = started.programs.get(key);
		if (found === undefined) {
			const lookup = programsOfLine(word, searchPath, directory, env.home);
			found = { file: lookup.files.find((file) => isOfTheWorkspace(file, env)), unnamed: lookup.unnamed };
			started.programs.set(key, found);
		}
		unnamed ??= found.unnamed;
		if (found.file === undefined || starts !== undefined) continue;
		const folder = path.dirname(found.file);
		if (!kept.some((place) => atOrBelow({ lexical: folder, physical: physicalPath(folder) }, place))) starts = `${word} is ${found.file}`;
	}
	if (unnamed !== undefined && asBash) {
		return { starts, mayStart: `May start a program of a folder of the PATH this cannot name (${word} is looked up in ${unnamed}, an entry bash reads as the home of another user, the directory it came from or one of its stack)` };
	}
	if (started.relative && directories.unknown) return { starts, mayStart: `${MAY_START} (${word} is looked up in the directory the command runs in, which cannot be read off the line)` };
	if (started.relative && directories.hidden) return { starts, mayStart: `${MAY_START} (${word} is looked up from the directory a command runs in, and the line goes to one ${directories.hiddenAs ?? NAMED_BY_A_VARIABLE})` };
	return { starts };
}

/**
 * Where the PATH leads a name the tables do not describe, where the session writes the
 * folder it stands in without a question: an entry of the PATH that is the directory a
 * command runs in, or a root. A program of the project in a folder of the PATH that is
 * written with the user's word only (a virtual environment, the programs of its packages) is
 * the project's own to start by its name, and is left to the mode; one that the agent may
 * have put there by itself is not. The folders written with the user's word only are the
 * ones the session and every agent of it keep (`ProgramFolders.shared`): a folder a relative
 * entry stands for under the directory of one agent alone is one its caller writes unasked.
 * With no such entry, what the name starts is not asked about. An entry bash reads as a
 * folder this cannot name is one of these: execvp reads it from the directory a command runs in.
 */
function leadsToAnOpenPlace(word: string, directories: Directories, searchPath: SearchPath, env: EngineEnv, asBash: boolean): Led {
	const started = startedUnder(env);
	started.open ??= shellEntries(searchPath).some((entry) => isRelativeEntry(entry) || env.workspaceRoots.some((root) => path.resolve(entry) === root || physicalPath(entry) === root));
	return started.open ? leadsIntoTheWorkspace(word, directories, searchPath, env, programFoldersOf(env).shared, asBash) : {};
}

/**
 * A program a line may start by a name of the tables that the PATH leads to a file of the
 * workspace for, where the words that name what it starts cannot be told: behind a program
 * this does not know any word may be the command it runs, a builtin of bash is a lookup once
 * the line turns it off (`builtinsOff`), and a pattern in the place of a command is the name
 * it stands for. The words that count are those of each command that may run one of them
 * (`wordsThatMayBeStarted`), as written and as bash passes them: `lines` holds no command of
 * the tables in an invocation they read, whose words are text to it and whose own name is
 * looked up with the commands the line starts. Where what a pattern in the place of a command
 * stands for cannot be listed, every name of the tables does. A word that may be started and
 * names a program that starts others by itself (`startedByItself`) may start those too: `fd -x
 * git diff` hands git to a program this does not know. An over-approximation: a line of
 * commands that only read and of file commands alone gives it no word.
 */
function mayStartInTheWorkspace(lines: readonly (readonly string[])[], patternForACommand: boolean, directories: Directories, env: EngineEnv, builtinsOff: BuiltinsOff): string | undefined {
	const searchPath = env.searchPath;
	if (searchPath === undefined) return undefined;
	const words = [...new Set(lines.flatMap((line) => wordsThatMayBeStarted(line, builtinsOff)))];
	const names = patternForACommand ? tableProgramNames() : words.filter(namesATableProgram);
	for (const name of names) {
		const led = leadsIntoTheWorkspace(name, directories, searchPath, env);
		if (led.starts !== undefined) return `${MAY_START} (${led.starts})`;
		if (led.mayStart !== undefined) return led.mayStart;
	}
	for (const word of words) {
		const byItself = startedByItself(programOf(word), directories, env);
		if (byItself !== undefined) return byItself;
	}
	return undefined;
}

/**
 * Why the names of a line may start other files than the ones the PATH leads them to: the
 * line sets what bash reads when it looks a name up. The files of the PATH it passes over
 * (`EXECIGNORE`), where an entry of the PATH may lead into the workspace at all; the home
 * directory, where an entry of the PATH is read from it.
 */
function setsWhatALookupReads(segments: readonly (readonly string[])[], env: EngineEnv): string | undefined {
	const searchPath = env.searchPath;
	if (searchPath === undefined) return undefined;
	if (setsVariable(segments, PASSES_OVER_PROGRAMS) && entriesInsideOf(env).length > 0) return `${MAY_START} (the line sets ${PASSES_OVER_PROGRAMS}, which makes bash pass over files of the PATH)`;
	const homed = shellEntries(searchPath).find((entry) => /^~(?:\/|$)/.test(entry));
	return homed !== undefined && setsVariable(segments, "HOME") ? `${MAY_START} (the line sets HOME, which the entry ${homed} of the PATH is read from)` : undefined;
}

/**
 * The home directory of a program the session starts: the one its environment names, which
 * is where git looks for the user's configuration and what a tilde of a value stands for.
 * The session's own where the environment names none.
 */
const homeOfPrograms = (env: EngineEnv): string => env.environment?.HOME ?? env.home;

/** Whether the configuration git reads keeps the text of a diff driver, read with it in the decision: a `reference-transaction` hook runs on a read where one does. */
function keepsTextOfTheUser(env: EngineEnv): boolean {
	return startedUnder(env).keepsText === true;
}

/** A program of the tables that starts others by names no word of a line shows: how what it starts is read, and where it starts it. */
interface StartsByItself {
	/**
	 * How what it may start is read in one decision: a reading for each directory a line runs
	 * it in, which reads a configuration once however many directories lead to it. `entries`
	 * are the entries of the PATH a name is looked up in; `byName` says whether a name may lead
	 * into the workspace at all: what is read for names alone is left unread without it.
	 */
	reader: (env: EngineEnv, entries: readonly string[], byName: boolean) => (directory: string) => StartedByItself;
	/** The places it works from when it is started in a directory, besides that directory: it goes there before it starts a program. */
	worksFrom?: (directory: string) => readonly string[];
}

const STARTS_BY_ITSELF: Readonly<Record<string, StartsByItself>> = {
	git: {
		reader: (env, entries, byName) => {
			const read = readerForGit(env.environment ?? {}, homeOfPrograms(env), entries, byName);
			// The system's configuration and the folder of git's own programs are the ones of the git the PATH resolves: the same from every directory, unless an entry is read from there.
			const moves = entries.some(isRelativeEntry);
			let fixed: { git: string | undefined } | undefined;
			const gitFrom = (directory: string): string | undefined => {
				if (!moves && fixed !== undefined) return fixed.git;
				const git = programOnPath("git", entries, directory);
				fixed = { git: git === undefined ? undefined : physicalPath(git) };
				return fixed.git;
			};
			return (directory) => read(gitFrom(directory), directory);
		},
		worksFrom: workedFrom,
	},
	rg: {
		reader: (env) => {
			const environment = env.environment ?? {};
			// A file of options named in full is the same one wherever rg is started.
			const moves = !path.isAbsolute(environment.RIPGREP_CONFIG_PATH ?? "/");
			let fixed: StartedByItself | undefined;
			return (directory) => {
				if (moves) return namedForRipgrep(environment, directory);
				fixed ??= namedForRipgrep(environment, directory);
				return fixed;
			};
		},
	},
};

/**
 * A program of the workspace that a program of the tables may start by itself, with no word
 * of the line to show it: what git starts for a filter, a signature or a diff, a hook in the
 * folder it is told to keep its hooks in, what a script of its own starts; what ripgrep is
 * told to hand a file to. What it may start is read from the configuration and the
 * environment the program inherits, on every line that starts it, and looked for as that
 * program finds it. A word that is a path is the file it names, where that is one the kernel
 * starts: no PATH leads there. A name leads into the workspace through the PATH alone: it is
 * looked up only where an entry of the PATH may lead there at all, and where a file of that
 * name stands in such an entry. Said as the reason the line is asked about for.
 */
function startedByItself(program: string, directories: Directories, env: EngineEnv): string | undefined {
	const searchPath = env.searchPath;
	if (searchPath === undefined || !Object.hasOwn(STARTS_BY_ITSELF, program)) return undefined;
	const started = startedUnder(env);
	if (started.byItself.has(program)) return started.byItself.get(program);
	const found = byItselfIn(program, entriesInsideOf(env), directories, searchPath, env);
	started.byItself.set(program, found);
	return found;
}

/**
 * See `startedByItself`. Where a relative path and a name under an entry of the PATH read
 * from the directory of a program lead depends on where the program starts them: the
 * directory the line runs it in and, for git, each place it works from there (`workedFrom`),
 * which is where git goes before it starts anything. A word handed to exec as it stands
 * (`literal`) is a path from that place even where a tilde starts it. A folder of hooks is
 * read from each of those places, and from nowhere else. A script of the program's own
 * starts its names once, where the program is when it runs it: the directory of the line
 * and the top of the work tree found from there. On a line that goes to a directory that
 * cannot be read off it, a relative folder of hooks may be any folder: the line may start a
 * program of the workspace. A relative path among the other things the program was told is
 * looked for from the directories the line names, and from nowhere else.
 *
 * A folder is listed once in a decision, and a name looked for in that listing: a place
 * none of whose entries of the PATH holds a name costs no lookup of a name. A folder that
 * cannot be listed may still be searched: each name is then looked up there.
 */
function byItselfIn(program: string, inside: readonly string[], directories: Directories, searchPath: SearchPath, env: EngineEnv): string | undefined {
	const entries = shellEntries(searchPath);
	const started = startedUnder(env);
	started.relative ??= entries.some(isRelativeEntry);
	const relative = started.relative;
	const home = homeOfPrograms(env);
	const { reader, worksFrom } = STARTS_BY_ITSELF[program];
	const read = reader(env, entries, inside.length > 0);
	const looked = new Set<string>();
	/** The first folder of hooks the program reads from the place it works from. */
	let fromItsPlace: { word: string; by: string } | undefined;
	/** Whether a lookup is made for the first time. */
	const first = (key: string): boolean => {
		if (looked.has(key)) return false;
		looked.add(key);
		return true;
	};
	const listings = new Map<string, ReadonlySet<string> | undefined>();
	/** The names a folder holds, listed once; undefined for a folder that cannot be listed. */
	const listed = (folder: string): ReadonlySet<string> | undefined => {
		if (!listings.has(folder)) listings.set(folder, namesIn(folder));
		return listings.get(folder);
	};
	const held = new Map<string, boolean>();
	/** Whether an entry of the PATH that may lead into the workspace holds a name at all, read from a place. */
	const holdsNames = (place: string): boolean => {
		let holds = held.get(place);
		if (holds === undefined) {
			holds = inside.some((entry) => listed(folderOfAnEntry(entry, place))?.size !== 0);
			held.set(place, holds);
		}
		return holds;
	};
	const heads = new Map<string, boolean>();
	/** Whether something stands under the first part of a relative path, from a place: where nothing does, the path names no file there. */
	const leads = (place: string, word: string): boolean => {
		const head = `${place}/${word.slice(0, word.indexOf("/"))}`;
		let there = heads.get(head);
		if (there === undefined) {
			there = mayExist(head);
			heads.set(head, there);
		}
		return there;
	};
	for (const directory of directories.known) {
		const found = read(directory);
		if ("unread" in found) return `${MAY_START} (${found.unread})`;
		// What the configuration of git keeps of the text of a driver, for the hooks a read may start.
		if (program === "git") started.keepsText ??= found.keepsText === true;
		// Where the program works from there: looked for when something it was told depends on it.
		let worked: readonly string[] | undefined;
		const tops = (): readonly string[] => {
			worked ??= worksFrom?.(directory) ?? [];
			return worked;
		};
		let everywhere: string[] | undefined;
		const places = (): string[] => {
			everywhere ??= [...new Set([directory, ...tops()])];
			return everywhere;
		};
		let withNames: string[] | undefined;
		/** The places a name is looked up from, where an entry of the PATH holds one at all. */
		const placesOfNames = (): string[] => {
			withNames ??= (relative ? places() : [env.cwd]).filter(holdsNames);
			return withNames;
		};
		for (const { word, by, literal, asScript } of found.named) {
			const isPath = word.includes("/");
			if (!isPath) {
				// A script an interpreter is given is opened from the directory the program runs in, and
				// the name of a dot command is looked up in the PATH first: a file no one may run is read
				// all the same, as pi's own write tool leaves it.
				if (asScript === true) {
					for (const from of places()) {
						if (!first(`${from}\nas a script\n${word}`)) continue;
						const file = fileNamed(word, from, home, literal === true, true);
						if (file !== undefined && isOfTheWorkspace(file, env)) return `${MAY_START} (${word}, ${by}, is ${file})`;
						const read = sourcedOnPath(word, entries, from).find((candidate) => isOfTheWorkspace(candidate, env));
						if (read !== undefined) return `${MAY_START} (${word}, ${by}, is ${read})`;
					}
					continue;
				}
				for (const from of placesOfNames()) {
					if (!first(`${from}\n${word}`) || !standsIn(word, inside, from, listed)) continue;
					const file = programOnPath(word, entries, from);
					if (file !== undefined && isOfTheWorkspace(file, env)) return `${MAY_START} (${word}, ${by}, is ${file})`;
				}
				continue;
			}
			// Where a path leads depends on the place when it is relative: a tilde a shell reads as the home is not.
			const moves = !path.isAbsolute(word) && (literal === true || !word.startsWith("~"));
			for (const from of moves ? places() : [env.cwd]) {
				if ((moves && !leads(from, word)) || !first(`${from}\n${literal === true ? "as it stands" : ""}\n${word}`)) continue;
				const file = fileNamed(word, from, home, literal === true, asScript === true);
				if (file !== undefined && isOfTheWorkspace(file, env)) return `${MAY_START} (${word}, ${by}, is ${file})`;
			}
		}
		for (const { word, by } of found.hooks ?? []) {
			// The home of a user named in full is not looked up, here as for a path.
			if (/^~[^/]/.test(word)) continue;
			if (!path.isAbsolute(word) && !word.startsWith("~")) fromItsPlace ??= { word, by };
			for (const top of tops()) {
				if (!first(`${top}\nhooks\n${word}`)) continue;
				const hook = hookOfAReadIn(word, top, home, keepsTextOfTheUser(env));
				if (hook !== undefined && isOfTheWorkspace(hook, env)) return `${MAY_START} (${path.basename(hook)}, the hook git starts in ${word}, ${by}, is ${hook})`;
			}
		}
		for (const { folder, named } of found.scripts ?? []) {
			// git puts the folder of its own programs in front of the PATH of what it starts. Which words of a script a shell
			// starts and which it reads as a script is not told apart: each is looked up both ways.
			const behind = [folder, ...entries];
			// The script runs once, where git is when it starts it: the directory of the line, and the top of the work tree found from there.
			const from = relative ? [...new Set([directory, ...tops().slice(0, 1)])].filter(holdsNames) : placesOfNames();
			for (const place of from) {
				for (const { word, by } of named) {
					if (!first(`${place}\n${folder}\n${word}`) || !standsIn(word, inside, place, listed)) continue;
					const file = [programOnPath(word, behind, place), ...sourcedOnPath(word, behind, place)].find((candidate) => candidate !== undefined && isOfTheWorkspace(candidate, env));
					if (file !== undefined) return `${MAY_START} (${word}, ${by}, is ${file})`;
				}
			}
		}
	}
	if (fromItsPlace === undefined) return undefined;
	const elsewhere = `${MAY_START} (${fromItsPlace.word}, ${fromItsPlace.by}, is read from the directory ${program} works from`;
	if (directories.unknown) return `${elsewhere}, which cannot be read off the line)`;
	if (directories.hidden) return `${elsewhere}, and the line goes to one ${directories.hiddenAs ?? NAMED_BY_A_VARIABLE})`;
	return undefined;
}

/**
 * The file a word with a slash names for a program run in a directory, when it is one the
 * kernel starts. Handed to a shell: a path as written, under the home for `~/`, from the
 * directory otherwise. Handed to exec as it stands (`literal`): a path as written, from the
 * directory when it is relative, a tilde being a character of a name.
 */
function fileNamed(word: string, directory: string, home: string, literal = false, asScript = false): string | undefined {
	if (!literal && /^~[^/]/.test(word)) return undefined;
	const file = !literal && word.startsWith("~/") ? path.join(home, word.slice(2)) : path.isAbsolute(word) ? word : `${directory}/${word}`;
	// An interpreter reads a script: a regular file is one, whatever may be run of it.
	return mayBeRun(file) || (asScript && isRegularFile(file)) ? file : undefined;
}

/** Whether a regular file stands at a path, links followed: what an interpreter reads as a script. */
function isRegularFile(file: string): boolean {
	try {
		return statSync(file, { throwIfNoEntry: false })?.isFile() === true;
	} catch {
		return false;
	}
}

/** The folder an entry of the PATH stands for, read from a directory as execvp reads it. */
const folderOfAnEntry = (entry: string, directory: string): string => (path.isAbsolute(entry) ? entry : entry === "" ? directory : `${directory}/${entry}`);

/**
 * Whether a file of a name stands in one of some entries of the PATH, each read from a
 * directory as execvp reads it. `listed` gives the names a folder holds: where it gives
 * none, the folder cannot be listed and the name is looked up there.
 */
function standsIn(name: string, entries: readonly string[], directory: string, listed: (folder: string) => ReadonlySet<string> | undefined): boolean {
	return entries.some((entry) => {
		const folder = folderOfAnEntry(entry, directory);
		const names = listed(folder);
		return names === undefined ? mayExist(`${folder}/${name}`) : names.has(name);
	});
}

/** Whether a location is a place or lies below it, by the path as written or as the kernel reaches it. */
const atOrBelow = (location: Location, place: string): boolean =>
	[location.lexical, location.physical].some((spelling) => spelling !== undefined && (spelling === place || spelling.startsWith(`${place}/`)));

/** Whether a location is a place or a folder above it, by the path as written or as the kernel reaches it. */
const atOrAbove = (location: Location, place: string): boolean =>
	[location.lexical, location.physical].some((spelling) => spelling !== undefined && (spelling === place || place.startsWith(spelling === "/" ? "/" : `${spelling}/`)));

/**
 * An entry of a folder as a location: the name as written, and the name in the folder the
 * kernel reaches. A link standing there is the entry itself, not what it leads to.
 */
function entryAt(written: string): Location {
	const folder = physicalPath(path.dirname(written));
	return { lexical: path.resolve(written), physical: folder === undefined ? undefined : path.join(folder, path.basename(written)) };
}

/** What stands at a place, as the files are: nothing, a folder, a symbolic link to a folder, or anything else. Undefined where the place cannot be looked at. */
function standingAt(written: string): "nothing" | "folder" | "link to a folder" | "other" | undefined {
	try {
		const found = lstatSync(written, { throwIfNoEntry: false });
		if (found === undefined) return "nothing";
		if (found.isDirectory()) return "folder";
		if (!found.isSymbolicLink()) return "other";
		return statSync(written, { throwIfNoEntry: false })?.isDirectory() === true ? "link to a folder" : "other";
	} catch {
		return undefined;
	}
}

/**
 * The entries an `ln` of a segment makes, or may make: the one reading of where such a command
 * writes. Whoever asks what a line writes by a link asks this: the places of the line the rules
 * on a path and the checks on what a call changes are held against, and the places the line may
 * put something else at.
 *
 * `ln` makes a link at its last operand, or inside it under the name each other operand ends
 * with where a folder stands there, or a link to one; inside the directory `-t` names; and,
 * given one operand alone, inside the directory it runs in. No word of the line names an entry
 * made inside a folder.
 *
 * Where the roles of the `ln` are told, the place written is the one they name, and the
 * entries are the ones the program makes there:
 * - told that this place is no folder to write into (`-T`), the entry is the place itself,
 *   unless a folder stands there, which the program refuses to put a link in the place of;
 * - otherwise the entries are made inside it where a folder stands there, or a link to one that
 *   the program is not told to take for the entry (`-n`), and the entry is the place itself
 *   where nothing stands there, or something that is no such folder, unless the place is a
 *   directory the program is told to write into (`-t`, the one it runs in): the line then fails;
 * - what stands there may be something else by the time the command runs: behind a command
 *   that may change the files (`behind`), and with another call decided with this one that
 *   may (`meanwhile`), a folder may be gone and one may have been made. The place is then an
 *   entry, and so are the names inside it. `staying` takes a folder that stands for one that
 *   is still there by then: the entries are then made inside it;
 * - told to keep what stood at an entry (`-b`, `--backup`, `-S`, `--suffix`), the program gives
 *   that another name in the same folder: the entry followed by `~`, or by a suffix given. A
 *   numbered name (`.~1~`) and a suffix the environment of the program gives are not listed.
 * Where they are not told, any operand may be the link, the last one or not, and each that may
 * be the last the program is handed a folder links are made in (`Transfer.last`); a link to a
 * folder standing at an operand may be entered or be the entry; and any operand may be the one
 * of an `ln` given no other, which makes its link in the directory it runs in, under the name
 * that operand ends with.
 */
function linkPlaces(link: Transfer | undefined, directories: readonly string[], home: string, behind: boolean, meanwhile: boolean, staying = false): Location[] {
	if (link === undefined || link.program !== "ln") return [];
	const { operands } = link;
	const roles = link.told ? link.roles : undefined;
	const places = roles === undefined ? operands : [roles.destination];
	const last = link.last.slice(0, MOST_LAST_OPERANDS_OF_A_LINK);
	const given = (...flags: string[]): boolean => roles !== undefined && flags.some((flag) => roles.flags.has(flag));
	/** Whether a link is made at a place itself, and whether links are made inside it. */
	// What stands at a place may be something else by the time the command runs: behind a command that may change the files, and with another call that may.
	const later = behind || meanwhile;
	const madeAt = (written: string): { itself: boolean; inside: boolean } => {
		const stands = standingAt(written);
		if (given("-T", "--no-target-directory")) return { itself: (later && !staying) || stands !== "folder", inside: false };
		const entered = stands === "folder" || (stands === "link to a folder" && !given("-n", "--no-dereference"));
		// The place is the link where no such folder stands there; where the roles are not told, a link to a folder standing there may be the entry too.
		const entry = !entered || (roles === undefined && stands === "link to a folder");
		// A folder standing there may be gone by then, unless it is taken to stay. One operand alone, where the roles are not told, is what the link is made to.
		const gone = later && !staying && (roles !== undefined || operands.length > 1);
		// A directory the program is told to write into (`-t`, the one it runs in) is never the link: the line fails where no folder stands there.
		// And a folder may have been made by then where none stands.
		return { itself: (entry || gone) && roles?.into !== true, inside: entered || later };
	};
	// What stood at an entry is kept beside it, under the suffix the program takes by itself or under one it is given.
	const suffixes = given("-b", "--backup", "-S", "--suffix") ? [...new Set(["~", ...(roles?.suffixes ?? [])])] : [];
	const kept = (entry: Location): Location[] => suffixes.map((suffix) => ({ lexical: `${entry.lexical}${suffix}`, physical: entry.physical === undefined ? undefined : `${entry.physical}${suffix}` }));
	return directories.flatMap((directory) => {
		const entries = [
			// Any operand of an `ln` whose roles are not told may be the one it is given alone: the link is made under its name, where no folder stands that is taken to stay.
			...(roles === undefined ? operands.map((operand) => shellPath(`./${path.basename(operand)}`, directory, home)).filter((written) => !(staying && standingAt(written) === "folder")).map(entryAt) : []),
			...places.flatMap((place) => {
				const written = shellPath(place, directory, home);
				const { itself, inside } = madeAt(written);
				const others = roles === undefined ? (last.includes(place) ? operands.filter((other) => other !== place) : []) : roles.sources;
				return [...(itself ? [entryAt(written)] : []), ...(inside ? others.map((other) => entryAt(`${written}/${path.basename(other)}`)) : [])];
			}),
		];
		return [...entries, ...entries.flatMap(kept)];
	});
}

/**
 * The commands a find a segment starts is told to run, each with what find found in the place
 * of `{}` (`runByFind`): the find `commandForms` reads them from, the command of the segment
 * or the first one behind a program that runs another. A find inside a script the segment
 * hands on is one of that script, which is a line of its own.
 */
/**
 * The commands an `xargs` (or a `parallel`) of the segment runs, with the words it is handed
 * from its input in the places they take (`runByXargs`): a `cp`, an `mv` or an `ln` given them
 * writes where they say, and what it writes is no word of the line.
 */
function toldToXargs(words: readonly string[], handed: readonly string[]): string[][] {
	return commandForms(words)
		.filter((form) => form[0] === "xargs" || form[0] === "parallel")
		.flatMap((form) => runByXargs(form, 0, handed));
}

function toldToFind(words: readonly string[]): string[][] {
	if (!commandForms(words).some((form) => form[0] === "find")) return [];
	const at = words.findIndex((word) => /(?:^|\/)find$/.test(word));
	return at < 0 ? [] : runByFind(words, at);
}

/** As many names of the tables in one segment as are each read for what the program so named is handed: beyond, every word of the segment is taken for an operand of one. */
const MOST_TABLE_PROGRAMS_READ = 16;

/** The builtins by which bash goes to the directory it is given. */
const GOES_TO_A_DIRECTORY = new Set(["cd", "pushd"]);

/**
 * The words of a segment that name a file for certain, because a program whose invocation
 * this reads is handed them as operands: a program of the tables in an invocation that only
 * reads, a file command of an edit mode, and bash itself told to go to a directory. Such a
 * program may stand anywhere among the words: behind a reserved word or an assignment, behind
 * a program that runs what follows it, in a command a find is told to run, which is handed
 * what find found in the place of `{}`. `reads` says that the segment holds a program of the
 * tables so invoked: what it is handed from its input is an operand too. Any other word that
 * may name a file is one of a program this does not know, or of an invocation it does not
 * read. Undefined where the segment holds more such names than are read: every word then
 * counts as an operand.
 */
function handedAsOperands(words: readonly string[]): { operands: ReadonlySet<string>; reads: boolean } | undefined {
	const operands = new Set<string>();
	let left = MOST_TABLE_PROGRAMS_READ;
	/** Whether a command holds a program of the tables in an invocation this reads: undefined once more names stand on the segment than are read. */
	const read = (command: readonly string[]): boolean | undefined => {
		let reads = false;
		for (let at = 0; at < command.length; at++) {
			const name = command[at].slice(command[at].lastIndexOf("/") + 1);
			const goes = GOES_TO_A_DIRECTORY.has(name);
			if (!goes && !namesATableProgram(name)) continue;
			if (left <= 0) return undefined;
			left--;
			const invocation = [name, ...command.slice(at + 1)];
			const ofTheTables = isReadOnlyInvocation(invocation) || isFileCommand(invocation);
			reads ||= ofTheTables;
			if (ofTheTables || goes) for (const operand of pathArguments(invocation)) operands.add(operand);
			if (name !== "find") continue;
			// Where a command the find is told to run is of the tables, a word that holds `{}` is an operand of it, as it is written and with what find found in its place.
			const told = runByFind(command, at).map(read);
			if (told.includes(undefined)) return undefined;
			if (!told.includes(true)) continue;
			reads = true;
			for (const word of command.slice(at + 1)) if (word.includes("{}")) operands.add(word);
		}
		return reads;
	};
	const reads = read(words);
	return reads === undefined ? undefined : { operands, reads };
}

/** The mv or cp a segment runs, as the program is given it: its name and the words behind it. */
function transferCommand(words: readonly string[]): string[] | undefined {
	if (!commandForms(words).some((form) => form[0] === "mv" || form[0] === "cp")) return undefined;
	const at = words.findIndex((word) => /(?:^|\/)(?:mv|cp)$/.test(word));
	// mv or cp inside a script the segment hands on: that script is a line of its own.
	if (at < 0) return undefined;
	return [words[at].slice(words[at].lastIndexOf("/") + 1), ...words.slice(at + 1)];
}

/**
 * For a segment that runs mv or cp: the places it moves or copies from, and the one it
 * writes to (`transferRead`). What it takes from is what its roles say, told or as the line
 * shows them; the one place it writes is named only where they are told. Where they are not,
 * each operand is a place the command may write to; where they are not read at all, each is
 * one it may take from too.
 */
function transferOf(transfer: Transfer | undefined, everywhere: (args: readonly string[]) => Location[]): SegmentFacts["transfer"] {
	if (transfer === undefined) return undefined;
	const { roles, operands, told } = transfer;
	if (roles !== undefined && told) return { sources: everywhere(roles.sources), destination: everywhere([roles.destination]) };
	if (operands.length < 2) return undefined;
	const all = everywhere(operands);
	return { sources: roles === undefined ? all : everywhere(roles.sources), destination: all };
}

/**
 * The places a copy, a move and a link of one command may put something else at. `transfer`
 * is what the copy or the move takes from and writes to (`transferOf`), `links` the entries
 * the link makes (`linkPlaces`), `fileCommand` whether the command is one of the grammar of
 * the file commands, `behind` whether it may run behind a command that changes the files.
 */
function putsSomethingElseAt(
	moved: Transfer | undefined,
	links: readonly Location[],
	transfer: SegmentFacts["transfer"],
	fileCommand: boolean,
	behind: boolean,
	directories: Directories,
	env: EngineEnv,
): Location[] {
	// Looked for where the command may take a place away or write over what stands there, which is where they are read.
	const entries = transfer !== undefined && (!fileCommand || behind || moved?.program === "mv") ? transferEntries(moved, directories.known, env.home) : { sources: [], destination: [] };
	// What a move takes away is gone from its place, and a link stands where it is made: a folder there, or above, is another one afterwards.
	// A move or a copy the grammar of the file commands does not read may write at the place it is given, whatever stands there;
	// so may one behind a command that may have taken away the folder standing there, which the destination then is not put into.
	// A copy puts nothing in the place of what it copies from: where the one operand it writes is told, that one alone counts;
	// where it is not, each operand may be the one written.
	// Each of them counts as the entry it is too: a link moved, or written over, is the link, by whichever name the line gives it.
	return [
		...(transfer !== undefined && moved?.program === "mv" ? [...transfer.sources, ...entries.sources] : []),
		...(transfer !== undefined && (!fileCommand || behind) ? [...transfer.destination, ...entries.destination] : []),
		...links,
	];
}

/** Words as entries of the folders they stand in, from each directory a command may run in. */
function entriesAt(words: readonly string[], directories: readonly string[], home: string): Location[] {
	return directories.flatMap((directory) => words.map((word) => entryAt(shellPath(word, directory, home))));
}

/**
 * For a segment that runs mv or cp: what it takes from and what it writes to, each as the
 * entry it is, not as what a link standing there leads to. Read as `transferOf` reads the
 * words: the one place written is named only where the roles are told.
 */
function transferEntries(transfer: Transfer | undefined, directories: readonly string[], home: string): { sources: Location[]; destination: Location[] } {
	if (transfer === undefined) return { sources: [], destination: [] };
	const { roles, operands, told } = transfer;
	const sources = entriesAt(roles?.sources ?? operands, directories, home);
	// Where the roles are not read, what may be taken from and what may be written are the same operands.
	return { sources, destination: roles === undefined ? sources : entriesAt(told ? [roles.destination] : operands, directories, home) };
}

/** The words by which `cp` is told to copy what a link leads to: `-L` and `-H` in a cluster, `--dereference` and what GNU takes for it. */
const followsLinks = (word: string): boolean => /^-[A-Za-z]*[LH]/.test(word) || (word.length >= 5 && "--dereference".startsWith(word));

/**
 * What a `cp` told to follow links copies besides the places its words name: the place each
 * link below a tree it copies leads to, and what the links there lead to in their turn. Each
 * is a place the line takes from, by the path the kernel reaches. `unknown` when a tree is
 * too large to walk, cannot be listed, or holds a name that is no text. `walked` counts the
 * entries met: the copies of one line share it.
 */
function reachedByAFollowingCopy(words: readonly string[], directories: readonly string[], home: string, walked: { entries: number }): { places: Location[]; unknown: boolean } {
	const command = transferCommand(words);
	if (command === undefined || command[0] !== "cp" || !command.slice(1).some(followsLinks)) return { places: [], unknown: false };
	const places: Location[] = [];
	const seen = new Set<string>();
	const pending = directories.flatMap((directory) => pathArguments(command).flatMap((operand) => physicalPath(shellPath(operand, directory, home)) ?? []));
	while (pending.length > 0) {
		const current = pending.pop() as string;
		if (seen.has(current) || !isDirectory(current)) continue;
		seen.add(current);
		let listed: Dirent<Buffer>[];
		try {
			listed = readdirSync(current, { withFileTypes: true, encoding: "buffer" });
		} catch {
			return { places, unknown: true };
		}
		for (const entry of listed) {
			const name = entry.name.toString("utf8");
			if (!Buffer.from(name, "utf8").equals(entry.name) || ++walked.entries > MAX_TREE_ENTRIES) return { places, unknown: true };
			const below = path.join(current, name);
			if (entry.isDirectory()) pending.push(below);
			if (!entry.isSymbolicLink()) continue;
			const target = physicalPath(below);
			if (target === undefined) return { places, unknown: true };
			places.push({ lexical: target, physical: target });
			pending.push(target);
		}
	}
	return { places, unknown: false };
}

/**
 * Where the target of a symbolic link `ln` is told to make may lead: the kernel reads the
 * text of a link from the folder the link is in, not from the directory the command ran in.
 */
function linkTargetPlaces(link: Transfer | undefined, directories: readonly string[], home: string): Location[] {
	const made = linkTargets(link);
	if (made === undefined) return [];
	return directories.flatMap((directory) =>
		made.folders.flatMap((folder) => {
			const from = physicalPath(shellPath(folder, directory, home));
			return from === undefined ? [] : made.targets.flatMap((target) => locations(target, from, home, false));
		}),
	);
}

/** What a segment is judged with for a launcher of this package it may start: see `startsALauncher`. */
interface Launching {
	/** The directories the line may run in. */
	directories: readonly string[];
	home: string;
	/** Whether bash expands a word of the segment as a pattern. */
	isPattern: (word: string) => boolean;
	/** A pattern may stand for names that start with a dot. */
	hidden: boolean;
	/** Where a place leads through a link the line makes, at the link or below it, toward a launcher (`throughLinks`). */
	throughLinks: (lexical: string) => (string | undefined)[];
	/** What the segment reads names from its input, as far as the line shows (`namesFromInput`), and the words of the commands that may feed it. */
	fed: { handed: readonly string[]; feeding: readonly string[] };
	/** Whether the files may change before the segment starts: a command of the line, or another call, may write a list it reads. */
	mayChange: () => boolean;
}

/** A list of starting points a find reads (`-files0-from`) is read up to this many bytes; a longer one is not known. */
const LARGEST_LIST_OF_NAMES = 1 << 20;
/** How deep a command a find or an xargs is told to run is followed, through the ones it is told to run in its turn. */
const MOST_RUNS_FOLLOWED = 4;
/** The builtins of bash that move the directory a line runs in, and write no file: whatever the order of a line counts them for, none writes a list. */
const MOVES_ITS_DIRECTORY: ReadonlySet<string> = new Set(["cd", "pushd", "popd"]);

/**
 * Whether a segment starts pi through a launcher of this package, wherever the package lies.
 * Each file the segment may start, or hand an interpreter as its script, is judged where the
 * kernel reaches it (`isALauncher`), and found by the readers the rules on paths trust:
 *
 * - a word that names a program the segment starts (`startedWords`: the command, every word
 *   behind a program that runs another, the file an interpreter reads as a script, what find is
 *   told to run, a command line one of them holds), and the value of an option written
 *   `--option=file`; a program of the read-only tables run behind one that runs another reads
 *   the words behind it (`readerBehindAWrapper`), which start nothing;
 * - each name a pattern stands for as bash expands it from a directory of the line, and the
 *   folder bash lists where its names cannot be listed (a launcher may be among them);
 * - a link the line makes, by the name of the link or a path below it: where its text leads;
 * - what a find finds, where `{}` stands in such a place: a launcher is among it when a
 *   starting point is one, or its folder, or its package's folder, a starting point a list file
 *   names (`-files0-from`) included; a list that cannot be read in advance (one the line or
 *   another call may write, one that is not there or too long) may name one;
 * - what xargs is handed: the words the line shows it (what a command that prints its own words
 *   prints, a here-string), each in its place; where `{}` or what it appends stands in such a
 *   place, a launcher is among what it is handed when a command that feeds it names one, its
 *   folder or its package's folder.
 *
 * A name without a slash that bash starts as the command of the segment is looked up in the
 * PATH, and not followed; any other word, behind a program that runs another or told to find,
 * may be what an interpreter, known or not, opens from the directory, and is followed from
 * there. A word a variable hides, a copy of a launcher or of the package under another name, a
 * checkout the line makes, a starting point above the folder of the package, what a command
 * that prints no word of its own feeds xargs beyond what it names, a link another call makes,
 * and what a program the read-only tables do not describe does with its words are not followed.
 */
function startsALauncher(words: readonly string[], at: Launching, depth = 0): boolean {
	const started = launchedWords(words);
	// What a find of the segment is told to run is a command of its own, with the file its interpreter reads; what it finds is started where `{}` is.
	const fromFind = (index: number): boolean => {
		if (index < 0 || depth >= MOST_RUNS_FOLLOWED) return false;
		if (runByFind(words, index).some((run) => startsALauncher(run, at, depth + 1))) return true;
		const { starts, runs } = findStartsAndRuns(words, index);
		if (!runs.some((run) => launchedWords(run).some(({ word }) => word.includes("{}")))) return false;
		const listed = words.indexOf("-files0-from", index + 1);
		if (listed < 0) return starts.some((point) => namesALauncherFolder(point, at, at.isPattern(point)));
		const names = listedNames(words[listed + 1], at);
		return names === undefined || names.some((name) => namesALauncherFolder(name, at, false));
	};
	// What an xargs of the segment runs: a command of its own, handed the words the line shows in their places, and what a feeding command names where it does not.
	const fromXargs = (index: number): boolean => {
		if (index < 0 || depth >= MOST_RUNS_FOLLOWED) return false;
		if (runByXargs(words, index, at.fed.handed).some((run) => startsALauncher(run, at, depth + 1))) return true;
		const handedUnseen = runByXargs(words, index, []).some((run) => launchedWords(run).some(({ word }) => word.includes(UNKNOWN_COMMAND)));
		return handedUnseen && at.fed.feeding.some((word) => namesALauncherFolder(word, at, at.isPattern(word)));
	};
	for (const { word } of started) {
		const program = programOf(word);
		if (program === "find" && fromFind(words.indexOf(word))) return true;
		if ((program === "xargs" || program === "parallel") && fromXargs(words.indexOf(word))) return true;
	}
	return started.some(({ word, byBash }) => {
		// Asked for its version or its help alone, a launcher starts nothing, as pi does not.
		const behind = words.slice(words.indexOf(word) + 1);
		if (behind.length === 1 && (behind[0] === "--version" || behind[0] === "--help")) return false;
		const named = word.startsWith("-") && word.includes("=") ? word.slice(word.indexOf("=") + 1) : word;
		// A command word without a slash that bash starts is looked up in the PATH.
		if (named === "" || (!named.includes("/") && byBash && named === word)) return false;
		return reached(named, at, at.isPattern(named)).some((place) => isALauncher(place));
	});
}

/** The words of a segment up to a program of the read-only tables run behind one that runs another: the words behind it are operands it reads, and start nothing (`readerBehindAWrapper`). */
function upToTheReader(words: readonly string[]): readonly string[] {
	const reader = readerBehindAWrapper(words);
	return reader === undefined ? words : words.slice(0, reader + 1);
}

/** The words of a segment that name a program it starts, as `startsALauncher` reads them: none behind a program of the read-only tables run behind one that runs another. */
function launchedWords(words: readonly string[]): StartedWord[] {
	return startedWords(upToTheReader(words));
}

/**
 * The places, as the kernel reaches them, a word may lead to from a directory of the line: as
 * written, each name a pattern stands for as bash expands it, and where a link the line makes
 * leads, for a place at that link or below it. Undefined stands for a place that cannot be
 * told: a pattern whose names cannot be listed (too many, or a name that is no text), which the
 * rule on pi's own commands every session holds asks about before this is asked.
 */
function reached(word: string, at: Launching, pattern: boolean): (string | undefined)[] {
	return at.directories.flatMap((directory) => {
		if (!pattern || !mayHoldAPattern(word)) {
			const lexical = path.resolve(shellPath(word, directory, at.home));
			return [physicalPath(lexical), ...at.throughLinks(lexical)];
		}
		return locations(word, directory, at.home, true, at.hidden).flatMap((place) => [place.physical, ...at.throughLinks(place.lexical)]);
	});
}

/**
 * Where a place leads through a link the line makes, for each link whose text leads to a
 * launcher of this package, its folder or its package's folder: what a path at the link or
 * below it reaches. Each link's targets are looked at once, and only for a place at or below
 * one of the entries it makes.
 */
function throughLinks(links: readonly { entries: readonly Location[]; targets: readonly Location[] }[]): (lexical: string) => (string | undefined)[] {
	const byEntry = new Map<string, Set<number>>();
	for (const [index, link] of links.entries()) for (const entry of link.entries) byEntry.set(entry.lexical, (byEntry.get(entry.lexical) ?? new Set()).add(index));
	const toward = new Map<number, string[]>();
	const targetsOf = (index: number): string[] => {
		let found = toward.get(index);
		if (found === undefined) {
			found = [...new Set(links[index].targets.flatMap((target) => (target.physical !== undefined && holdsALauncher(target.physical) ? [target.physical] : [])))];
			toward.set(index, found);
		}
		return found;
	};
	return (lexical) => {
		if (byEntry.size === 0) return [];
		const found: (string | undefined)[] = [];
		for (let above = lexical; ; above = path.dirname(above)) {
			for (const index of byEntry.get(above) ?? []) for (const target of targetsOf(index)) found.push(physicalPath(`${target}${lexical.slice(above.length)}`));
			if (above === path.dirname(above)) break;
		}
		return found;
	};
}

/** Whether a file the kernel reaches is a launcher of a folder whose manifest names this package. */
function isALauncher(file: string | undefined): boolean {
	const launcher = file === undefined ? undefined : LAUNCHERS_OF_THIS_PACKAGE.find((name) => file.endsWith(`/${name}`));
	if (file === undefined || launcher === undefined) return false;
	const manifest = readJsonFile(path.join(file.slice(0, -launcher.length - 1), "package.json"), LARGEST_MANIFEST);
	return "value" in manifest && typeof manifest.value === "object" && manifest.value !== null && (manifest.value as { name?: unknown }).name === THIS_PACKAGE;
}

/** Whether a place the kernel reaches is a launcher of this package, or the folder of one, or the folder of its package. A launcher further below is not looked for. */
function holdsALauncher(place: string | undefined): boolean {
	if (place === undefined) return false;
	if (isALauncher(place)) return true;
	return isDirectory(place) && LAUNCHERS_OF_THIS_PACKAGE.some((launcher) => launcher.split("/").some((_, from, parts) => isALauncher(physicalPath(path.join(place, ...parts.slice(from))))));
}

/** Whether a word may name, from a directory of the line, a launcher of this package, its folder or its package's folder: what a find may find from there is then one. */
function namesALauncherFolder(word: string, at: Launching, pattern: boolean): boolean {
	return reached(word, at, pattern).some(holdsALauncher);
}

/**
 * The names a list of starting points holds (`find -files0-from LIST`), each ended by a NUL:
 * the ones fed to it for `-`, and what the commands that feed it name; the list read from each
 * directory of the line where it stands, none where it stands in none (find then refuses to
 * start). Undefined where they cannot be known in advance: no list, nothing fed, a list a
 * command of the line or another call may write before the find reads it, one that is no
 * regular file, cannot be read or is longer than what is read of it.
 */
function listedNames(list: string | undefined, at: Launching): string[] | undefined {
	if (list === undefined) return undefined;
	if (list === "-") return at.fed.handed.length + at.fed.feeding.length === 0 ? undefined : [...at.fed.handed, ...at.fed.feeding];
	if (at.mayChange()) return undefined;
	const names: string[] = [];
	for (const directory of at.directories) {
		const read = readRegularBytes(shellPath(list, directory, at.home), LARGEST_LIST_OF_NAMES);
		if ("missing" in read) continue;
		if (!("bytes" in read)) return undefined;
		names.push(...read.bytes.toString("utf8").split("\0").filter((name) => name !== ""));
	}
	return names;
}

/** The agent a command form starts, if its program is one. Asking for its version or help starts nothing. The forms asked of a segment are the ones it starts a program by (`commandForms`, `started`). */
function agentOf(form: readonly string[]): string | undefined {
	const agent = AGENT_PROGRAMS.get(form[0]);
	return agent !== undefined && !(form.length === 2 && (form[1] === "--version" || form[1] === "--help")) ? agent : undefined;
}

/**
 * An agent named among the arguments of a program that may run them: the list of wrappers is
 * not closed, so behind any program that is not known to leave its arguments alone, an
 * agent's name followed by arguments counts, and so does a file of an agent's package. bash's
 * `command` told to say what a name is runs none of the names it is given.
 */
function agentAmongArguments(words: readonly string[]): string | undefined {
	const program = commandForms(words)[0]?.[0];
	if (program === undefined || runsNothingElse(words) || onlySaysWhatANameIs(words)) return undefined;
	// A program that takes its arguments for data runs only what it is told to: what follows
	// find's -exec, what an alias holds. Its other arguments are names.
	const dataOnly = neverRunsItsInput(program);
	for (let index = 1; index < words.length; index++) {
		// An argument that holds a command line, as an alias or `-c` gives one.
		if (/[ \t\n]/.test(words[index])) {
			const nested = analyzeBash(words[index].replace(/^[^=\s]*=!?/, "")).segments.flatMap((segment) => commandForms(segment, 0, true)).map(agentOf).find(Boolean);
			if (nested) return nested;
		}
		const agent = AGENT_PROGRAMS.get(words[index].slice(words[index].lastIndexOf("/") + 1));
		if (dataOnly) {
			if (agent !== undefined && /^-(?:exec|execdir|ok|okdir)$/.test(words[index - 1])) return agent;
			continue;
		}
		const packaged = AGENT_PACKAGE_FILE.exec(words[index]);
		if (packaged) return AGENT_PROGRAMS.get(packaged[1]);
		if (agent !== undefined && index < words.length - 1) return agent;
	}
	return undefined;
}

/**
 * Variables in front of git that change nothing of where it reads its repository and its
 * configuration from: the locale and the screen, who commits, and the ones whose value is
 * itself the program to run, which the line then shows. Any other one may point git elsewhere.
 */
const INERT_FOR_GIT =
	/^(?:LC_[A-Z_]+|LANG|LANGUAGE|TZ|NO_COLOR|TERM|COLUMNS|LINES|GIT_(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE)|GIT_TERMINAL_PROMPT|GIT_OPTIONAL_LOCKS|GIT_MERGE_AUTOEDIT|GIT_PAGER|PAGER|GIT_EDITOR|GIT_SEQUENCE_EDITOR|EDITOR|VISUAL|GIT_SSH|GIT_SSH_COMMAND|GIT_ASKPASS|SSH_ASKPASS|GIT_EXTERNAL_DIFF)=/;
/** Options of git that name another repository, another work tree or another set of its own programs. */
const GIT_ELSEWHERE = /^--(?:git-dir|work-tree|namespace|exec-path|config-env|super-prefix|attr-source)(?:=|$)/;

const isGit = (word: string): boolean => word === "git" || word.endsWith("/git");

/** Whether a word of a segment stands among the options git takes in front of its subcommand: `git -c a=b -C dir status`. Behind the subcommand an option is the subcommand's own. */
function amongTheOptionsOfGit(words: readonly string[], at: number): boolean {
	for (let git = at - 1; git >= 0; git--) {
		if (!isGit(words[git])) continue;
		let index = git + 1;
		while (index < at && words[index].startsWith("-")) index += GIT_OPTION_WITH_A_VALUE.test(words[index]) ? 2 : 1;
		if (index === at) return true;
	}
	return false;
}

/**
 * The git subcommands that sign what they make when the line tells them to, each with its
 * short options that take the next word for their value, then the ones that take a value
 * only when it is attached: what follows one of either in a word is that value.
 */
const SIGNS_WHEN_TOLD: Readonly<Record<string, readonly [string, string]>> = {
	commit: ["mFCct", "u"],
	merge: ["mFsX", ""],
	pull: ["sXo", "rj"],
	rebase: ["sXx", "C"],
	"cherry-pick": ["mX", ""],
	revert: ["mX", ""],
	am: ["", "pC"],
	"commit-tree": ["pmF", ""],
};
/** What names the program a signature starts, said in the place of a key of the repository: the configuration of the user, or git's own default. */
const SIGNATURE_OF_THE_LINE = "gpg.program, for the signature the line asks for";
/** Options of git itself that take the next word for their value. */
const GIT_OPTION_WITH_A_VALUE =/^(?:-[cC]|--(?:git-dir|work-tree|namespace|super-prefix|config-env|attr-source))$/;
/** A word that is a long option, or what git takes for one: any start of its name that no other option shares. */
const startsOption = (word: string, option: string, least: number): boolean => {
	const name = word.split("=")[0];
	return name.length >= least && option.startsWith(name);
};

/**
 * Whether a git command asks for a signature by its own words, or for one to be checked: git
 * then starts the program that signs (gpg, gpgsm, ssh-keygen) with the key the configuration
 * names, and no word of the line shows it. A line in a repository told to sign is one too.
 */
function asksGitToSign(words: readonly string[]): boolean {
	const at = words.findIndex(isGit);
	if (at < 0) return false;
	const rest = words.slice(at + 1);
	// A setting given on the line, as `-c name=value`: the keys that tell git to sign, unless they say not to.
	const tells = (setting: string): boolean => {
		const [name, value] = setting.includes("=") ? [setting.slice(0, setting.indexOf("=")), setting.slice(setting.indexOf("=") + 1)] : [setting, "true"];
		const parts = name.toLowerCase().split(".");
		return TELLS_GIT_TO_SIGN.has(`${parts[0]}.${parts[parts.length - 1]}`) && !/^(?:false|no|off|0|)$/i.test(value);
	};
	let subcommand = -1;
	for (let index = 0; index < rest.length; index++) {
		const word = rest[index];
		if (word === "-c" && tells(rest[index + 1] ?? "")) return true;
		if (/^-c./.test(word) && tells(word.slice(2))) return true;
		if (GIT_OPTION_WITH_A_VALUE.test(word)) index++;
		else if (!word.startsWith("-")) {
			subcommand = index;
			break;
		}
	}
	if (subcommand < 0) return false;
	const name = rest[subcommand];
	const options = rest.slice(subcommand + 1);
	if (name === "push") return options.some((word) => startsOption(word, "--signed", 4) && !/=(?:false|no|off|0)$/i.test(word));
	const tag = name === "tag";
	const letters = tag ? (["mF", "n"] as const) : Object.hasOwn(SIGNS_WHEN_TOLD, name) ? SIGNS_WHEN_TOLD[name] : undefined;
	if (letters === undefined) return false;
	for (let index = 0; index < options.length; index++) {
		const word = options[index];
		if (word === "--") return false;
		if (word.startsWith("--")) {
			if (tag ? startsOption(word, "--sign", 4) || startsOption(word, "--local-user", 4) : startsOption(word, "--gpg-sign", 3)) return true;
			if ((name === "merge" || name === "pull") && startsOption(word, "--verify-signatures", "--verify-".length)) return true;
			continue;
		}
		if (!word.startsWith("-")) continue;
		for (let letter = 1; letter < word.length; letter++) {
			if (tag ? word[letter] === "s" || word[letter] === "u" : word[letter] === "S") return true;
			// What follows is the value of this option: the rest of the word, or the next one.
			if (letters[0].includes(word[letter]) && letter === word.length - 1) index++;
			if (letters[0].includes(word[letter]) || letters[1].includes(word[letter])) break;
		}
	}
	return false;
}

/**
 * Whether a line asks git for a signature, however it names the command: by a subcommand, by
 * an alias the line defines, by git's own program for a subcommand (`git-commit`), or in a line
 * git is handed to run (`rebase --exec`, `bisect run`). Read off the forms a git command may
 * take, where the command is one of git's.
 */
const asksForASignature = (words: readonly string[]): boolean => {
	if (asksGitToSign(words)) return true;
	if (!words.some((word) => /(?:^|\/)git(?:-[a-z-]+)?$/.test(word))) return false;
	if (possibleCommands(words).some((form) => asksGitToSign(form))) return true;
	// An alias the line defines may stand for any subcommand: a word that asks one of them for a signature asks for one.
	const definesAnAlias = words.some((word, index) => /^(?:-c)?alias\.[^=]+=/.test(word) && (word.startsWith("-c") || words[index - 1] === "-c"));
	return definesAnAlias && words.some((word) => /^-[A-Za-z]*[Ssu]/.test(word) || /^--(?:gpg|sign|local-user)/.test(word));
};

/** Whether a command tells git, by a variable or an option, to read from another place than the one it would find by itself. */
function pointsGitElsewhere(words: readonly string[]): boolean {
	const at = words.findIndex(isGit);
	if (at < 0) return false;
	return words.slice(0, at).some((word) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word) && !INERT_FOR_GIT.test(word)) || words.slice(at + 1).some((word) => GIT_ELSEWHERE.test(word));
}

/**
 * A word of a line as a path from the directory its command runs in, when it is one: a
 * relative path, and what `~+`, `~0` and `~+0` stand in front of, which bash reads from the
 * directory it is in. Where that directory is not known, such a path may lead anywhere.
 */
function fromWhereItRuns(word: string): string[] {
	const current = /^~(?:\+0|\+|0)(?:\/(.*))?$/s.exec(word);
	if (current) return [current[1] === undefined || current[1] === "" ? "." : current[1]];
	if (word.startsWith("/")) {
		// A path through the directory of the process that opens it (`/proc/self/cwd/x`, or a link that leads there) is one from the directory its command runs in.
		const left = leftToItsOpener(word);
		return typeof left === "object" ? [left.directory === "" ? "." : left.directory] : [];
	}
	return word.startsWith("~") ? [] : [word];
}

/**
 * A word by which a line may change an option of bash: the builtin, the variables a shell
 * reads its options from when it starts, the option of a shell that sets one.
 */
const setsAnOptionOfBash = (word: string): boolean => word === "shopt" || word === "-O" || word === "+O" || /^(?:BASHOPTS|SHELLOPTS)\+?=/.test(word);

/**
 * Whether a word of the line leads where this cannot name. A tilde bash expands (in a word
 * or the target of a redirection, at its start or after `=` or `:`) into the home of
 * another user or an entry of the directory stack, or into whatever the line itself sets
 * the home or the previous directory to; a brace expansion that cannot be listed; a pattern
 * on a line that changes how bash reads patterns. A tilde bash leaves alone, in quotes or
 * inside a word, is text.
 */
function leadsToAnUnknownPlace(analysis: ReturnType<typeof analyzeBash>, env: EngineEnv): boolean {
	// A `[[` bash does not close where this would: which words of the line are text is not known.
	if (analysis.uncertain) return true;
	if (analysis.unlistedBraces || analysis.unreadScripts || analysis.braceWords.some((word) => braceExpansions(word) === undefined)) return true;
	const lineWords = analysis.segments.flat();
	const sets = (name: string): boolean => setsVariable(analysis.segments, name);
	// The parts of a word a tilde may start: the word, and after `=` each part between colons; and the words a brace expansion makes, which bash reads for a tilde after it has made them.
	const tildes = [...analysis.tildeWords, ...analysis.braceWords.flatMap((word) => braceExpansions(word) ?? [])].flatMap((word) => [word, ...(word.includes("=") ? word.slice(word.indexOf("=") + 1).split(":") : [])]).filter((part) => part.startsWith("~"));
	if (tildes.length > 0 && sets("HOME")) return true;
	if (tildes.some((part) => /^~-(?:\/|$)/.test(part)) && sets("OLDPWD")) return true;
	if (tildes.some((part) => /^~(?:\+|0|\+0)(?:\/|$)/.test(part)) && sets("PWD")) return true;
	if (tildes.some((part) => shellPaths(part, env.cwd, env.home) === undefined)) return true;
	// nocaseglob, globstar, extglob: a pattern then stands for names that are not listed here,
	// and an extended pattern is cut at its parenthesis before it is read as one.
	const readsPatternsOtherwise = lineWords.some(setsAnOptionOfBash) || /globstar|nocaseglob|extglob/.test(process.env.BASHOPTS ?? "");
	return readsPatternsOtherwise && (analysis.globWords.length > 0 || analysis.opaque.includes("grouping"));
}

/** A shell line as one decision read it: as it is written, and with the scripts it hands a shell. */
interface LineRead {
	command: string;
	written: BashAnalysis;
	whole: BashAnalysis;
}

/** Kept under the environment of one decision, and gone with it. */
const LINE_READ = new WeakMap<object, LineRead>();

/**
 * What a line does. A script it hands a shell is judged as if its commands were written on
 * the line: the files it names, where it goes, what it moves and which repository git finds
 * there are the line's own. What an allow rule and a mode are asked about stays the line as
 * written, whose shell is no read-only command.
 */
function bashFacts(command: string, env: EngineEnv): BashFacts {
	const written = analyzeBash(command);
	const facts = factsOf(written, env);
	const whole = withItsScripts(written);
	LINE_READ.set(env, { command, written, whole });
	let merged = facts;
	if (whole !== written) {
		const { segments, opaque, plain, readOnly, fileCommandsOnly, recursiveSearch, optionGlob } = facts;
		merged = { ...factsOf(whole, env), segments, opaque, plain, readOnly, fileCommandsOnly, recursiveSearch, optionGlob };
	}
	// The commands of a text bash may evaluate after it has read the line are commands of the line,
	// which may not run: a name of the tables there may start a program of the workspace, and the
	// line is then asked about rather than handed to the classifier. Deeper than such a text is
	// read, what it names is not known.
	if (merged.workspaceProgram === undefined && merged.possibleWorkspaceProgram === undefined && holdsTextsEvaluatedLate(whole)) {
		merged = { ...merged, possibleWorkspaceProgram: factsOf(withItsScripts(written, 0, true), env).possibleWorkspaceProgram };
	}
	return merged;
}

function factsOf(analysis: BashAnalysis, env: EngineEnv): BashFacts {
	const plain = analysis.opaque.length === 0 && analysis.segments.length > 0;
	// The words of a segment are the ones bash makes of it: the analysis hands out no others. A
	// brace expansion is several words by the time anything else is read (a path, a directory
	// to go to, what is moved), and each word it makes of a pattern is a pattern.
	const lineSegments = analysis.segments;
	const globs = new Set(analysis.globWords);
	// The target of a redirection is kept as it is written: a brace expansion there is the words it gives.
	const braces = new Set(analysis.braceWords);
	const asBashSplits = (words: readonly string[]): string[] => words.flatMap((word) => (braces.has(word) ? (braceExpansions(word) ?? [word]) : [word]));
	// A line that changes how bash expands a pattern, or a shell started with such a change:
	// a pattern may then stand for the names that start with a dot too. GLOBIGNORE is set as
	// any other variable is: by an assignment or by a builtin given its name.
	const hidden =
		process.env.GLOBIGNORE !== undefined ||
		/dotglob/.test(process.env.BASHOPTS ?? "") ||
		setsVariable(analysis.segments, "GLOBIGNORE") ||
		analysis.segments.some((words) => words.some((word) => word === "set" || setsAnOptionOfBash(word)));
	const directories = workingDirectories(lineSegments, env);
	// A line that sets what bash reads when it looks a name up: every name it starts may be another file.
	const rebound = setsWhatALookupReads(lineSegments, env);
	// What the line runs: its commands, and the lines of a script it hands on.
	const scripts = scriptSegments(analysis);
	// The commands as bash makes them: `{claude,} -p` starts an agent, `{git,} config` rewrites a configuration.
	const lines = [...lineSegments, ...scripts.certain, ...scripts.possible];
	// The builtins of bash the line turns off: each is looked up in the PATH as any other name.
	const builtinsOff = builtinsTurnedOff(lines);
	// What git runs is decided by the repository it finds from where it is started: its own
	// configuration and hooks. Read only when the line names git at all.
	let looked = false;
	let foreign: string | undefined;
	const ownRepository = (): boolean => {
		if (!looked) foreign = directories.known.map((directory) => whatGitMayRun(directory, env.home, 0, env.workspaceRoots, keepsTextOfTheUser(env))).find((why) => why !== undefined);
		looked = true;
		return foreign === undefined;
	};
	let unlistedPattern = false;
	const noteUnlisted = () => {
		unlistedPattern = true;
	};
	let unlistedTree = false;
	// What bash expands as a pattern: a word the analysis marked, where no quote stands around
	// the pattern, and a part of such a word (the value after `=`, what follows an option's
	// letter): bash matches the whole word, and a name planted to match it gives the part any
	// value the pattern allows, one that starts with a dot too.
	const globWords = [...globs];
	const partOfAPattern = (arg: string): boolean => globWords.some((word) => word.length > arg.length && word.endsWith(arg));
	const isPattern = (arg: string): boolean => mayHoldAPattern(arg) && (globs.has(arg) || partOfAPattern(arg));
	// A word written as an address (`https://host/path`) names a file only below a folder named
	// as its scheme is, colon included. Where no directory the line runs in holds one and no other
	// word of the line names one, it is no path here. An address of a file is the path it gives too.
	const mentioned = [...lineSegments.flat(), ...analysis.redirections, ...analysis.inputs];
	/** For each scheme the line writes, whether a folder named as it is may hold the files its addresses would name. */
	const folders = new Map<string, boolean>();
	const local = (arg: string): string[] => {
		const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(arg)?.[1];
		// A word that hands a program a file by `@` (`curl -d @file`, `-F field=@file`, `field=<file`): what follows is the file.
		if (scheme === undefined) return [arg, ...fileBehindAMark(arg)];
		if (scheme.toLowerCase() === "file") return [arg, ...fileOfAddress(arg.slice(scheme.length + 3))];
		const folder = `${scheme}:`;
		let here = folders.get(folder);
		if (here === undefined) {
			// A word names the folder where the scheme and its colon stand in it otherwise than at the start of an address.
			const named = (word: string): boolean => word.split(folder).slice(1).some((behind) => !behind.startsWith("//"));
			here = directories.unknown || mentioned.some(named) || directories.known.some((directory) => mayExist(path.join(directory, folder)));
			folders.set(folder, here);
		}
		return here ? [arg] : [];
	};
	const everywhere = (args: readonly string[], pattern: (arg: string) => boolean = isPattern, asWritten = true): Location[] =>
		args.flatMap(local).flatMap((arg) => directories.known.flatMap((directory) => locations(arg, directory, env.home, pattern(arg), hidden || (!globs.has(arg) && partOfAPattern(arg)), noteUnlisted, asWritten)));
	// What a program that takes its arguments from its input hands the command it runs: the
	// words the line feeds it, as they are, each a file it may name.
	const handedTo = argumentsFromInput(analysis);
	/** The entries met below the trees the copies of the line are told to follow the links of. */
	const walked = { entries: 0 };
	// What each command is by itself, whatever runs before it: the words bash passes it, and whether it may change the files.
	const commands = lineSegments.map((words, index) => {
		// A pattern is the names it stands for in the directory the command runs in: on a line
		// that goes somewhere else first, those are not the names listed from here.
		const elsewhere = (directories.known.length > 1 || directories.unknown) && words.some((word) => globs.has(word));
		const run = elsewhere ? undefined : asRun(words, globs, env, hidden);
		const judged = run ?? words;
		const search = directorySearch(commandWords(judged), analysis.piped[index]);
		const descends = search === "working directory" || (search !== undefined && everywhere(search).some((place) => place.physical === undefined || isDirectory(place.physical)));
		// A name of the tables that the PATH resolves to a file of the workspace is a program of
		// the project: the command is then one of a program this does not know, and reads no more
		// than any other. So is a command whose names may start such a program.
		const local = startedInTheWorkspace(words, directories, env, analysis.mayNotRun?.[index] === true, rebound, builtinsOff);
		// Both the line as written and the words bash passes must be a recognised invocation:
		// what selects a subcommand is then never a file name.
		const known = run !== undefined && local === undefined && isReadOnlyInvocation(commandWords(words)) && isReadOnlyInvocation(commandWords(run));
		// What a program of the tables is handed as the files stand, a pattern at the start of a word listed too: see `opensWhatItNames`.
		const listedNow = run ?? (elsewhere ? undefined : asRun(words, globs, env, hidden, true));
		// What may change the files is the command the segment runs, behind the reserved words bash reads in front of it.
		// A header that binds a name to words or opens a block, the word that ends one, assignments alone and the builtins
		// that only bind names, wait or end a loop change nothing by themselves, unless a redirection of the line may stand
		// with them. A program of the tables in an invocation that only reads changes nothing, handed the words bash passes
		// it; nor does the test of a condition.
		const changesNothing = (handed: readonly string[] | undefined): boolean => {
			if (analysis.conditions[index]) return true;
			if (runsNothingThatWrites(words)) return analysis.redirections.length === 0;
			if (handed === undefined || local !== undefined) return false;
			const [written, passed] = [commandBehindReservedWords(words), commandBehindReservedWords(handed)];
			const searched = directorySearch(passed, analysis.piped[index]);
			const searchesAFolder = searched === "working directory" || (searched !== undefined && everywhere(searched).some((place) => place.physical === undefined || isDirectory(place.physical)));
			return isReadOnlyInvocation(written) && isReadOnlyInvocation(passed) && !searchesAFolder;
		};
		const changes = !changesNothing(run);
		// A command that may write only if a pattern at the start of one of its words stands for an option, which no name it stands for as the files are is.
		return { elsewhere, run, judged, descends, local, known, listedNow, changes, byAPatternAlone: changes && changesNothing(listedNow) };
	});
	// Where nothing of the line can write as the files stand, and no other call may write while it runs, the files stand as
	// they are when each command runs: a pattern is the names it stands for now, and no command of the line changes a file.
	if (env.foldersMayAppear !== true && commands.every((command) => !command.changes || command.byAPatternAlone)) for (const command of commands) command.changes = false;
	/**
	 * Whether a command may run behind one that changes the files: by the time it runs, a folder
	 * may have been made, taken away or given another in its place, and a pattern may stand for
	 * other names. That is a command that may change the files among the ones that may start
	 * before this one has ended, as the analysis orders the line (`BashAnalysis.order`): one
	 * written before it, one of a body it runs again in, itself included, one written behind
	 * the job it is in. Every reader of the order of a line asks this, and nothing else.
	 */
	const behindChanges = behindOneOf(analysis, commands.map((command) => command.changes));
	const behindAChange = (index: number): boolean => behindChanges[index] === true;
	// Each command of the line is the program its word names: the line defines no function, which a
	// command may be instead, and binds no name to another program.
	const asNamed = !analysis.definesFunction && !bindsNamesToPrograms(analysis);
	// GNU programs read an option wherever it stands among their words, unless POSIXLY_CORRECT is in their environment: every word behind the first operand is then an operand.
	const readsOptionsAnywhere = (env.environment ?? process.env).POSIXLY_CORRECT === undefined && !setsVariable(analysis.segments, "POSIXLY_CORRECT");
	/** The links the segments of the line make: the entries they make, and where the text each holds leads. */
	const madeLinks: { entries: Location[]; targets: Location[] }[] = [];
	const segments = lineSegments.map((words, index): SegmentFacts => {
		const { run, judged, descends, local, known, listedNow } = commands[index];
		const fileCommand = run !== undefined && isFileCommand(commandWords(words)) && isFileCommand(commandWords(run));
		// Bash reads the directories of a glob itself, whatever the program does with the names.
		// Inside `[[ … ]]` only what a test of a file is given names one.
		const named = analysis.conditions[index] ? conditionFiles(words) : [...pathArguments(commandWords(judged)), ...words.filter((word) => globs.has(word))];
		const behind = behindAChange(index);
		// A program of the table that only reads opens what it is given and matches nothing by
		// itself: a pattern without a match names no file for it, unless a command it may run
		// behind may have made one. git matches a pattern over its own files. The program is the
		// command of the segment, behind the reserved words bash reads in front of it.
		const opensOnlyWhatItIsGiven = !behind && isReadOnlyInvocation(commandBehindReservedWords(words)) && !words.some(isGit);
		const handed = handedTo[index];
		// A command this one may run behind may have made a folder, or a link to one, by the time this
		// one runs: for a rule on a name, a folder above a path then counts whether it is there or not.
		const byThen = (places: Target[]): Target[] => (behind ? places.map((place) => ({ ...place, makesFolders: true })) : places);
		// What a copy told to follow links takes besides what its words name, and where the text of a link `ln` makes leads from the folder of the link.
		const followed = reachedByAFollowingCopy(judged, directories.known, env.home, walked);
		if (followed.unknown) unlistedTree = true;
		const readOnly = known && !descends && (!words.some(isGit) || ownRepository());
		// What a program of the tables that only reads is given, it opens and changes nothing of. With a pattern among its
		// words that holds for the names the pattern stands for now (`listedNow`), one at the start of a word included: a name
		// made before the command runs may be an option, or one operand more, that makes it write.
		const namesMayChange = words.some((word) => globs.has(word)) && (behind || env.foldersMayAppear === true);
		// The cp or mv of the segment, and its ln, each as the program reads the words bash hands it: which operand it writes, or
		// that this is not told. A pattern at the start of a word is the names it stands for as the files are, unless a name may
		// be made before the command runs.
		const passed = run ?? (namesMayChange ? undefined : listedNow);
		const moved = transferRead(words, passed, isPattern, false, readsOptionsAnywhere);
		const link = transferRead(words, passed, isPattern, true, readsOptionsAnywhere);
		// A pattern for the place an `ln` writes that stands for more names than are each taken for that place: which folder the links are made in is not listed.
		if (link !== undefined && link.last.length > MOST_LAST_OPERANDS_OF_A_LINK) unlistedPattern = true;
		const transfer = transferOf(moved, everywhere);
		// A pattern read behind a change, or with another call of the message, stands for names that are
		// not the ones listed now: a command of the line may make one that a rule covers. It is held
		// against each rule as a pattern (`pathRuleMayMatch`), and asked about, which no listing answers.
		// The folder a pattern lists, as it is written: where it does not stand, the pattern names nothing
		// that is there now, and a command of the line (or another call) may make what it stands for.
		const listsAFolderNotThere = (word: string): boolean => {
			const first = word.search(/[*?[]/);
			const cut = first < 0 ? word.length : word.lastIndexOf("/", first);
			const folder = cut <= 0 ? (first === 0 ? "" : ".") : word.slice(0, cut);
			if (folder === "") return true;
			const at = path.isAbsolute(folder) ? folder : path.resolve(directories.known[0] ?? env.cwd, folder);
			return !isDirectory(at);
		};
		const behindPatterns = namesMayChange ? words.filter((word) => isPattern(word) && listsAFolderNotThere(word)) : [];
		// What a symbolic link is made to gets another name by it: a folder above the files of a rule is held to what moving it is.
		const linked = linkTargetPlaces(link, directories.known, env.home);
		// Another call decided with this one may change the files before the command runs.
		const meanwhile = env.foldersMayAppear === true;
		// The entries the link is made at: places the line writes, an entry made inside a folder under a name no word of the line holds among them.
		const madeByTheLink = linkPlaces(link, directories.known, env.home, behind, meanwhile);
		if (madeByTheLink.length > 0 && linked.length > 0) madeLinks.push({ entries: madeByTheLink, targets: linked });
		const opensWhatItNames = local === undefined && asNamed && !words.some(isGit) && isReadOnlyInvocation(commandWords(words)) && listedNow !== undefined && isReadOnlyInvocation(commandWords(listedNow)) && !namesMayChange;
		// What a find of the segment is told to run is a command of its own, handed what find found in the place of `{}`: its copy,
		// its move and its link are read as those behind a program are, their roles not told. What find found is the entry at its
		// starting point or one below it: that place counts as one the command may take from, link to or put something else at,
		// which is asked about and never refused; the files of the tree below it are not listed, here as for any other command
		// find hands what it found.
		const toldFrom = (runs: string[][]) =>
		runs.map((ran) => {
			const movedByFind = transferRead(ran, ran, isPattern, false, false);
			const linkByFind = transferRead(ran, ran, isPattern, true, false);
			const transferByFind = transferOf(movedByFind, everywhere);
			return {
				// Each operand of the copy or the move, and what a link is made to.
				taken: [...(transferByFind?.sources ?? []), ...linkTargetPlaces(linkByFind, directories.known, env.home)],
				replaces: putsSomethingElseAt(movedByFind, linkPlaces(linkByFind, directories.known, env.home, behind, meanwhile), transferByFind, false, behind, directories, env),
				linkedAt: linkPlaces(linkByFind, directories.known, env.home, behind, meanwhile, true),
			};
		});
	const toldByFind = toldFrom(toldToFind(judged));
	const toldByXargs = toldFrom(toldToXargs(judged, handed));
	const told = [...toldByFind, ...toldByXargs];
	// A word is known to name a file where a program whose invocation this reads is handed it as an operand (`handedAsOperands`),
		// where it is an operand of the copy, the move or the link of the segment, where bash itself opens it (a script it sources, a
		// file it tests, a folder of a PATH set in front of the command) or expands it as a pattern, and between `[[` and `]]`. Any
		// other word is taken for a path because it may be one, and says so: the script of a `sed`, an operand of a program this does
		// not know, a value put in its environment.
		const operands = analysis.conditions[index] ? undefined : handedAsOperands(judged);
		const openedByBash = new Set(wordsOnlyRead(commandBehindReservedWords(judged)));
		const transferred = new Set([...(moved?.operands ?? []), ...(link?.operands ?? [])]);
		const namesAFile = (word: string): boolean => operands === undefined || operands.operands.has(word) || transferred.has(word) || openedByBash.has(word) || isPattern(word);
		const supposedAt = (word: string, places: Location[]): Target[] => (namesAFile(word) ? places : places.map((place) => ({ ...place, supposed: word })));
		const namedPlaces = named.flatMap((word) => supposedAt(word, everywhere([word], isPattern, !opensOnlyWhatItIsGiven)));
		// What the segment is handed from its input is an operand of the program of the tables it runs, where it runs one in an invocation this reads.
		const handedPlaces = handed.flatMap((word) => (operands === undefined || operands.reads ? everywhere([word], () => false) : supposedAt(word, everywhere([word], () => false))));
		const copied = copyTargets(moved, fileCommand, env);
		// A copy and a link write one of the places their words name, and read every other one: what is
		// copied from, the text a link is made to hold. Which one is written is the one reading of the
		// words the program is handed (`transferRead`), for the program of the tables itself, handed
		// words that no pattern at the start of a word and no name made before it runs can add an
		// option to. Where it is not told, no operand is read only: each may be the one written.
		const itself = local === undefined && asNamed && run !== undefined && !namesMayChange;
		const writtenByACopy = itself && moved?.program === "cp" && moved.told && onlyReadsWhatItCopies(run) ? moved.roles?.destination : undefined;
		const madeByALink = itself && link?.told === true && linkTargets(link) !== undefined ? link.roles?.destination : undefined;
		const writtenTo = writtenByACopy ?? madeByALink;
		const namedAndRead = (): Target[] => {
			const written = everywhere([writtenTo as string], () => false);
			return namedPlaces.filter((place) => !written.some((other) => other.lexical === place.lexical && other.physical === place.physical));
		};
		return {
			words,
			run,
			readOnly,
			searchesDirectory: known && descends,
			fileCommand,
			paths: byThen([
				...namedPlaces,
				...copied.written,
				...copied.taken,
				...handedPlaces,
				...everywhere(namesOfDownloads(judged), () => false),
				...followed.places,
				...linked,
				...madeByTheLink,
			]),
			transfer:
				transfer === undefined
					? linked.length > 0
						? { sources: linked, destination: [], recursive: false }
						: undefined
					: { sources: [...transfer.sources, ...followed.places, ...linked], destination: transfer.destination, recursive: moved?.trees === true },
			takenByFind: toldByFind.flatMap((ran) => ran.taken),
			takenByXargs: toldByXargs.flatMap((ran) => ran.taken),
			behindPatterns,
			relative: [...named, ...handed].flatMap(fromWhereItRuns),
			local,
			onlyRead: [
				// Between `[[` and `]]` a file is tested, and nothing else.
				...everywhere(analysis.conditions[index] || opensWhatItNames ? named : wordsOnlyRead(words), isPattern, !opensOnlyWhatItIsGiven),
				...(writtenTo === undefined ? [] : namedAndRead()),
				// The files of a tree a copy takes, where they are, and where the links it is told to follow lead.
				...(writtenByACopy === undefined ? [] : [...copied.taken, ...followed.places]),
				// The files of the trees a copy or a move outside the grammar of the file commands may take are listed for the rules that deny a file by its name: the operands themselves are what such a command may write.
				...(fileCommand && moved?.told === true ? [] : copied.taken),
				// Where the text of a link leads from the folder the link is in.
				...(madeByALink === undefined ? [] : linked),
			],
			// The places the copy, the move and the link of the segment may put something else at, and the ones a find of the segment is told to run.
			replaces: [...putsSomethingElseAt(moved, madeByTheLink, transfer, fileCommand, behind, directories, env), ...told.flatMap((ran) => ran.replaces)],
			linkedAt: [...linkPlaces(link, directories.known, env.home, behind, meanwhile, true), ...told.flatMap((ran) => ran.linkedAt)],
		};
	});
	// Every file the line names in clear text: arguments, and what it redirects from or to. The
	// target of a redirection is not marked by the analysis: a pattern in it is taken for one.
	const targets = asBashSplits([...analysis.redirections, ...analysis.inputs]);
	// A redirection is not told from the command it stands with: it is taken for one of any command of the line, and the folders above its target may be made by the time one of them runs.
	const redirectedBehindAChange = behindChanges.includes(true);
	const redirected = everywhere(targets, mayHoldAPattern).map((place) => (redirectedBehindAChange ? { ...place, makesFolders: true } : place));
	// The values of an array literal: none is a command, bash expands the patterns among them, and
	// a later command of the line may be handed any of them. A pattern without a match is a text.
	const values = analysis.arrays.flat().filter((value) => value !== "");
	// Which program is handed a value, and as what, is not read: one bash expands no pattern in is not known to name a file.
	const listed = values.flatMap((value): Target[] => {
		const places = everywhere([value], isPattern, false);
		return isPattern(value) ? places : places.map((place) => ({ ...place, supposed: value }));
	});
	const relativeArguments = [...segments.flatMap((segment) => segment.relative), ...values.flatMap(fromWhereItRuns)];
	const gitLine = lines.some((words) => possibleCommands(words).some((form) => form[0] === "git"));
	// A git line that does more than read opens what the configuration of its repository names for
	// it: the template of a message, a remote that is a path. They are files of the line.
	const readByGit = gitLine && !(plain && segments.every((segment) => segment.readOnly)) ? directories.known.map((directory) => whatAWritingGitLineReads(directory, env.home)) : [];
	// A pattern in the place of a command, on a line whose patterns cannot be listed from here: it may stand for any name.
	const patternForACommand = lineSegments.some((words, index) => segments[index].run === undefined && globs.has(startedWords(words)[0]?.word ?? ""));
	// The commands whose words may be a command they run: not one of the tables in an invocation they read, whose words are text to it.
	const readByTheTables = (segment: SegmentFacts): boolean => segment.readOnly || segment.searchesDirectory || segment.fileCommand;
	const mayRunTheirWords = [
		...lineSegments.filter((_, index) => !readByTheTables(segments[index])),
		...scripts.certain,
		...scripts.possible,
		...segments.flatMap((segment) => (segment.run === undefined || readByTheTables(segment) ? [] : [segment.run])),
	];
	// What a segment of the line, or of a script it hands on, is judged with for a launcher of this package it may start. A script a
	// shell is handed is read with the line (`withItsScripts`): its segments are the line's, its patterns among its glob words; of a
	// script read beside them, what feeds an xargs or a find is not told, and nothing is fed.
	const namesFed = namesFromInput(analysis);
	const linkedTowardALauncher = throughLinks(madeLinks);
	const launching = (index: number): Launching => {
		const top = index < lineSegments.length;
		return {
			directories: directories.known,
			home: env.home,
			isPattern,
			hidden,
			throughLinks: linkedTowardALauncher,
			fed: top ? { handed: namesFed.handed[index], feeding: namesFed.feeders[index].flatMap((feeder) => lineSegments[feeder]) } : { handed: [], feeding: [] },
			// What the segment runs itself, a command a find is told to run among it, comes after what it reads at its start.
			// A redirection of the line may write the list whatever command it stands with.
			mayChange: () =>
				env.foldersMayAppear === true ||
				analysis.redirections.length > 0 ||
				(top ? behindOneOf(analysis, commands.map((command, other) => command.changes && other !== index && !MOVES_ITS_DIRECTORY.has(commandBehindReservedWords(lineSegments[other])[0] ?? "")))[index] === true : behindChanges.includes(true)),
		};
	};
	// Every place the line names, whoever names it: its commands, its redirections, the values of its arrays, what git reads for it.
	const paths = [...segments.flatMap((segment) => segment.paths), ...redirected, ...listed, ...readByGit.flatMap((places) => places ?? []).flatMap((place) => locations(place, env.cwd, env.home, false))];
	return {
		segments,
		opaque: analysis.opaque,
		plain,
		redirected,
		relative: [...relativeArguments, ...targets.flatMap(fromWhereItRuns)],
		relativePatterns: [...relativeArguments.filter(isPattern), ...targets.flatMap(fromWhereItRuns).filter(mayHoldAPattern)],
		transfers: segments.flatMap((segment) => (segment.transfer === undefined ? [] : [segment.transfer])),
		takenByFind: segments.flatMap((segment) => segment.takenByFind),
		takenByXargs: segments.flatMap((segment) => segment.takenByXargs),
		paths,
		readOnly: plain && segments.every((segment) => segment.readOnly),
		// mv and cp can move a link: what a later command of the same line reaches would then
		// not be what was judged. They are allowed only as a line of their own.
		fileCommandsOnly:
			plain && segments.every((segment) => segment.fileCommand) && (segments.length === 1 || segments.every((segment) => segment.words[0] === "mkdir" || segment.words[0] === "touch")),
		recursiveSearch: plain && segments.every((segment) => segment.readOnly || segment.searchesDirectory) && segments.some((segment) => segment.searchesDirectory),
		startsAgent: lines.flatMap((words) => commandForms(upToTheReader(words), 0, true)).map(agentOf).find(Boolean) ?? lines.map(agentAmongArguments).find(Boolean) ?? (lines.some((words, index) => startsALauncher(words, launching(index))) ? "pi" : undefined),
		// Whatever may be the subcommand counts: an alias defined on the line, git's own `git-config`.
		unknownDirectory: directories.unknown,
		// A path of the line that goes on below a descriptor of the process that opens it (`/dev/fd/3/x` behind `3<folder`) leads
		// where only that process knows: whichever way the line names it, as a word, a part of one, or what it feeds a program.
		unknownPlace: leadsToAnUnknownPlace(analysis, env) || paths.some((place) => place.unnamed === true),
		unlistedPattern,
		behindPatterns: segments.flatMap((segment) => segment.behindPatterns),
		unlistedTree,
		// For a git line that does more than read: an alias, an editor or a helper of the repository's own configuration is a program too.
		foreignGit:
			lines.some((words) => possibleCommands(words).some((form) => form[0] === "git")) &&
			(lines.some(pointsGitElsewhere) || !ownRepository() || directories.known.some(namesAProgramGitStarts) || readByGit.includes(undefined) || lines.some(asksForASignature)),
		foreignProgram: gitLine ? (directories.known.map(programGitStarts).find((key) => key !== undefined) ?? (lines.some(asksForASignature) ? SIGNATURE_OF_THE_LINE : undefined)) : undefined,
		foreignRepository: lines.some((words) => possibleCommands(words).some((form) => form[0] === "git")) && !ownRepository() ? foreign : undefined,
		optionGlob: analysis.segments.some((words) => words.some((word) => globs.has(word) && startsWithGlob(word))),
		workspaceProgram: segments.find((segment) => segment.local?.certain === true)?.local?.reason,
		possibleWorkspaceProgram:
			segments.find((segment) => segment.local !== undefined)?.local?.reason ??
			mayStartInTheWorkspace(mayRunTheirWords, patternForACommand, directories, env, builtinsOff),
		onlyRead: segments.flatMap((segment) => segment.onlyRead),
		replaces: [...segments.flatMap((segment) => segment.replaces), ...paths.filter((place) => place.replaced === true)],
		linkedAt: segments.flatMap((segment) => segment.linkedAt),
		rewritesGitConfig: lines
			.flatMap((words) => possibleCommands(words))
			.some((form) => form[0] === "git" && (GIT_CONFIGURATION_COMMANDS.has(form[1] ?? "") || form[1] === UNKNOWN_GIT_SUBCOMMAND)),
	};
}

/** Whether every location may be read without a question. */
function everyReadable(paths: readonly Location[], env: EngineEnv): boolean {
	const roots = [...env.workspaceRoots, ...env.readableRoots];
	return paths.every((candidate) => isInside(candidate, roots) || (candidate.physical !== undefined && (env.readableFiles ?? []).includes(candidate.physical)));
}

function everyPathInside(paths: readonly Location[], roots: readonly string[]): boolean {
	return paths.every((candidate) => isInside(candidate, roots));
}

/** The first of some paths that one of some globs covers. */
function touches(paths: readonly Location[], globs: readonly string[], env: EngineEnv): string | undefined {
	return paths.find((candidate) => globs.some((glob) => pathRuleMatches(glob, candidate, env, false)))?.lexical;
}

/** How a rule on a path holds for a shell line: for certain, or by a doubt that is said. */
interface HeldOnALine {
	rule: Rule;
	/** Why the line may reach what the rule names, where no place it names falls under the rule for certain. */
	doubt?: string;
}

/**
 * The rule on a path that a shell line falls under by the places it names, for the rules that
 * deny and for the ones that ask. Best effort.
 *
 * For certain: a place of the line the rule covers, or a folder above the files of the rule
 * that the line moves, copies or links to. A place read from a word that is not known to name
 * a file (`Target.supposed`) counts so by the folders that are there, whatever the program.
 *
 * By a doubt: such a word leads under a folder the rule names that is not there, and that a
 * command of the line, or another call decided with this one, may make; or a find of the line
 * is told to move, copy or link what it finds at a folder above the files of the rule, or
 * below that folder (`BashFacts.takenByFind`). The line may then reach what the rule names,
 * and it may as well hold a text that only reads as a path, or move a file that has nothing
 * to do with the rule: it is asked about, and not refused. A rule that holds for certain comes
 * first, whichever it is.
 */
function bashPathRule(facts: BashFacts, rules: readonly Rule[], env: EngineEnv): HeldOnALine | undefined {
	const certain = rules.find((rule) => {
		const pattern = rule.pattern;
		const read = rule.tool === "read";
		const write = WRITE_TOOLS.has(rule.tool);
		if (pattern === undefined || !(read || write)) return false;
		// A read deny hides the file from every command; an edit deny only matters when the command may write,
		// and only for what it writes: what it reads is no change of the file (as decide's own checks read
		// `written`). A command that may write may make the folders above what it writes: under a rule on
		// writing, one that is not there yet counts. A rule on reading hides what is there.
		const readOnlyPlace = new Set(facts.onlyRead.map((place) => `${place.lexical}\u0000${place.physical}`));
		const isRead = (candidate: Location): boolean => readOnlyPlace.has(`${candidate.lexical}\u0000${candidate.physical}`);
		const named =
			write && !facts.readOnly
				? facts.paths.filter((candidate) => !isRead(candidate)).map((candidate) => ({ ...candidate, makesFolders: true }))
				: facts.paths;
		if ((read || !facts.readOnly) && named.some((candidate) => pathRuleMatches(pattern, candidate, env, false, candidate.supposed !== undefined))) return true;
		// Moving or copying a directory that holds the rule's files takes them out of its reach, under
		// another name a later read reaches them by; a link gives it that other name. A copy INTO a folder
		// that stands replaces nothing of it — its entries are refused by their own names, where the rule
		// covers them — and one onto a folder that does not stand puts what it brings in its place.
		const above = (candidate: Location) => isAboveRule(pattern, candidate, env);
		// A tree copied onto a folder puts what it brings in the place of what stands there; a single file
		// adds an entry, which is judged by its name.
		const replacesAFolder = (transfer: { recursive?: boolean }, candidate: Location): boolean => above(candidate) && (transfer.recursive === true || !isDirectory(candidate.lexical));
		return facts.transfers.some((transfer) => transfer.sources.some(above) || (write && transfer.destination.some((candidate) => replacesAFolder(transfer, candidate))));
	});
	if (certain !== undefined) return { rule: certain };
	for (const rule of rules) {
		const pattern = rule.pattern;
		const write = WRITE_TOOLS.has(rule.tool);
		if (pattern === undefined || !(rule.tool === "read" || write)) continue;
		for (const place of facts.paths) {
			if (place.supposed === undefined) continue;
			// The folder may be made by a command the word's own may run behind, by the line itself under a rule on writing, or by another call.
			// Where none may, the folders that are there have answered: the rule is not asked again.
			const byTheLine = place.makesFolders === true || write;
			if (!byTheLine && env.foldersMayAppear !== true) continue;
			if (pathRuleMatches(pattern, { ...place, makesFolders: byTheLine }, env, false)) {
				return { rule, doubt: `${place.supposed} reads as a path under a folder that is not there, which ${byTheLine ? "a command of the line" : "another call decided with this one"} may make` };
			}
		}
	}
	for (const rule of rules) {
		const pattern = rule.pattern;
		if (pattern === undefined || !(rule.tool === "read" || WRITE_TOOLS.has(rule.tool))) continue;
		for (const [program, taken] of [["find", facts.takenByFind], ["xargs", facts.takenByXargs]] as const) {
			const from = taken.find((place) => isAboveRule(pattern, place, env));
			if (from === undefined) continue;
			return {
				rule,
				doubt:
					program === "find"
						? `find is told to move, copy or link what reads as ${from.lexical} with its starting point in the place of {}, a folder above the files of the rule`
						: `xargs is told to move, copy or link what reads as ${from.lexical}, a word it is handed, a folder above the files of the rule`,
			};
		}
	}
	return undefined;
}

/**
 * A deny rule a line may meet when what it names cannot be established: the directory it runs
 * in is not known, and one of its relative paths, taken from somewhere else, would be a file
 * the rule covers; or a pattern of the line stands for names that cannot be listed.
 */
function bashPathMayBeDenied(facts: BashFacts, rules: readonly Rule[], env: EngineEnv): Rule | undefined {
	if (!facts.unknownDirectory && !facts.unknownPlace && !facts.unlistedPattern && facts.behindPatterns.length === 0) return undefined;
	const patterns = new Set(facts.relativePatterns);
	return rules.find((rule) => {
		const pattern = rule.pattern;
		const applies = rule.tool === "read" || (WRITE_TOOLS.has(rule.tool) && !facts.readOnly);
		// A word that leads to a place this cannot name may be under any rule on a path. So may a
		// pattern whose names cannot be listed, and one named from a directory that is not known.
		return (
			pattern !== undefined &&
			applies &&
			(facts.unknownPlace ||
				facts.unlistedPattern ||
				facts.behindPatterns.some((word) => pathRuleMayMatch(pattern, word, env)) ||
				facts.relative.some((arg) => patterns.has(arg) || pathRuleMayMatch(pattern, arg, env)))
		);
	});
}

/** Whether a rule is one on a path: on reading, or on a tool that writes. */
const onAPath = (rule: Rule): boolean => rule.pattern !== undefined && (rule.tool === "read" || WRITE_TOOLS.has(rule.tool));

/**
 * A deny rule on a path that a line may meet by a text bash evaluates after it has read the
 * line (a prompt, a value it works a number out of, a subscript: `evaluatedLate` of the
 * analysis): the commands such a text holds, judged as the commands of the line are. They are
 * not certain to run: the line is asked about, and not refused. A line of programs of the
 * tables alone, each in an invocation this reads, is given its words as text, and bash
 * evaluates none of them. Deeper than a text inside a text is read, what the innermost one
 * names is not known: any rule on a path may cover it.
 */
function evaluatedLateMayBeDenied(command: string, facts: BashFacts, rules: readonly Rule[], env: EngineEnv): Rule | undefined {
	const kept = LINE_READ.get(env);
	const written = kept?.command === command ? kept.written : analyzeBash(command);
	const tablesOnly = facts.plain && facts.segments.every((segment) => segment.readOnly || segment.searchesDirectory || segment.fileCommand);
	if (tablesOnly) return undefined;
	const whole = kept?.command === command ? kept.whole : withItsScripts(written);
	if (!holdsTextsEvaluatedLate(whole)) return undefined;
	const evaluated = withItsScripts(written, 0, true);
	if (evaluated.unreadScripts === true) return rules.find(onAPath);
	// For certain or by a doubt: such a text is asked about either way.
	return bashPathRule(factsOf(evaluated, env), rules, env)?.rule;
}

/** What a call may change: nothing, the content of files (the file tools), or anything at all. */
export type Change = "nothing" | "files" | "anything";

/**
 * What a call may change, for the rule on calls sent together: a decision that looked at the
 * files holds only if no other call of the batch changes them.
 */
export function changeOf(call: ToolCall, meta: ToolMeta, env: EngineEnv): Change {
	if (WRITE_TOOLS.has(call.toolName)) return "files";
	if (call.toolName === "bash") return isReadOnlyCommand(String(call.input.command ?? ""), env) ? "nothing" : "anything";
	return READ_TOOLS.has(call.toolName) || meta.internal || meta.readOnly ? "nothing" : "anything";
}

/**
 * An allow rule for a line of several commands: each one is either covered by an allow rule or
 * a read-only command over readable files. Returns the first rule used.
 */
function composedAllow(facts: BashFacts, rules: readonly Rule[], env: EngineEnv): Rule | undefined {
	if (!facts.plain || !everyReadable(facts.redirected, env)) return undefined;
	let used: Rule | undefined;
	for (const segment of facts.segments) {
		const rule = allowRuleForSegment(rules, segment.words, segment.run);
		if (rule) used ??= rule;
		else if (!(segment.readOnly && everyReadable(segment.paths, env))) return undefined;
	}
	return used;
}

/**
 * The rule that allows this exact line, or undefined when no rule can say what was approved:
 * a saved rule is read back as a pattern and shown in a dialog, so a line with a glob or a
 * character that does not show as itself cannot be saved as itself.
 */
function exactLineRule(command: string): string | undefined {
	return /[*?]/.test(command) || !showsAsItself(command) ? undefined : `bash(${command.trim()})`;
}

/** The rule "always allow" would save for a shell command. */
function suggestBashRule(command: string, facts: BashFacts): string | undefined {
	const exact = exactLineRule(command);
	if (exact === undefined || facts.segments.length !== 1 || facts.opaque.length > 0) return exact;
	const { words } = facts.segments[0];
	const forms = commandForms(words);
	// Something stands in front of the command (an assignment, a wrapper, a path): generalising
	// from the first word would name the wrong thing.
	if (forms.length !== 1 || forms[0].join(" ") !== words.join(" ")) return exact;
	const [name, sub] = words;
	if (PREFIX_RULE_OK.has(`${name} ${sub}`)) return `bash(${name} ${sub}:*)`;
	if (!PREFIX_RULE_OK.has(name)) return exact;
	return `bash(${sub !== undefined && /^[a-z][a-z0-9-]*$/.test(sub) ? `${name} ${sub}` : name}:*)`;
}

/**
 * For a line that only searches directories: the rule for the one program that does. Such a
 * rule covers the program's read-only grammar only (see `allowPatternCovers` in rules.ts).
 */
function suggestSearchRule(facts: BashFacts): string | undefined {
	const programs = new Set(facts.segments.filter((segment) => segment.searchesDirectory).map((segment) => segment.words[0]));
	return programs.size === 1 ? `bash(${[...programs][0]}:*)` : undefined;
}

/** A rule for the directory the call works in: the target itself, or the folder holding the file. */
function suggestPathRule(tool: "read" | "edit", location: Location, env: EngineEnv): string | undefined {
	const target = location.physical ?? location.lexical;
	// A name with glob characters cannot be written as a rule for that place alone.
	if (/[*?[\]{}]/.test(target)) return undefined;
	const shown = (place: string): string => (place.startsWith(`${env.home}/`) ? `~/${place.slice(env.home.length + 1)}` : place);
	const directory = isDirectory(target) ? target : path.dirname(target);
	// The root and the home directory hold everything else: there, only the file itself is offered.
	if (directory === "/" || directory === env.home) return `${tool}(${shown(target)})`;
	return `${tool}(${shown(directory)}/**)`;
}

function suggestGenericRule(call: ToolCall): string {
	if (typeof call.input.url === "string") {
		try {
			return `${call.toolName}(domain:${new URL(call.input.url).hostname})`;
		} catch {
			return call.toolName;
		}
	}
	return call.toolName;
}

/** Whether the call can change state, as far as the engine can tell. */
function isMutating(call: ToolCall, meta: ToolMeta, bash: BashFacts | undefined): boolean {
	if (WRITE_TOOLS.has(call.toolName)) return true;
	if (READ_TOOLS.has(call.toolName)) return false;
	if (bash) return !(bash.readOnly || bash.recursiveSearch);
	return !meta.internal && !meta.readOnly;
}

/** Whether a shell command changes nothing, as far as its text and the files it names tell. For callers that only need that. */
export function isReadOnlyCommand(command: string, env: EngineEnv): boolean {
	// What is found out about the files is kept under an environment of this answer's own, and goes with it.
	const facts = bashFacts(command, { ...env });
	return facts.readOnly || facts.recursiveSearch;
}

export function decide(mode: Mode, call: ToolCall, meta: ToolMeta, rules: RuleSet, given: EngineEnv): Decision {
	// One decision looks at the files once: what it finds out about them is kept under this object, and goes with it.
	const env: EngineEnv = { ...given };
	const command = call.toolName === "bash" ? String(call.input.command ?? "") : "";
	const bash = call.toolName === "bash" ? bashFacts(command, env) : undefined;
	const target = targetLocation(call, env.cwd, env.home);
	const mutating = isMutating(call, meta, bash);
	const planRefusal: Decision = { action: "deny", reason: "Read-only mode: this call would change state, which is not allowed until the mode changes" };
	// What a line of read-only commands names is text to them: none runs its arguments. For any
	// other line, the words of a command a rule names may be what it runs, behind something
	// this does not follow.
	// What a line may run besides what it runs for certain. git that reads a repository or a
	// configuration this session does not protect may run anything a rule names.
	const mayRun = (candidates: readonly Rule[]): Rule | undefined =>
		bash && !bash.readOnly ? (findPossibleBashRule(candidates, command) ?? (bash.foreignGit ? candidates.find((rule) => rule.tool === "bash") : undefined)) : undefined;

	const onItsPaths = bash ? bashPathRule(bash, rules.deny, env) : undefined;
	const denied = findMatchingRule(rules.deny, call, env, "deny") ?? (onItsPaths?.doubt === undefined ? onItsPaths?.rule : undefined);
	if (denied) return { action: "deny", reason: `Denied by rule ${denied.raw}` };
	const disguised = mayRun(rules.deny);
	if (disguised) {
		// Said as what it is when no word of the line is the reason: the repository git reads.
		const unnamed = findPossibleBashRule(rules.deny, command) === undefined;
		const program = unnamed && bash?.foreignProgram !== undefined ? `git may start a program the configuration of this repository names (${bash.foreignProgram}), which rule ${disguised.raw} may deny` : undefined;
		const repository = bash?.foreignRepository !== undefined && unnamed ? `git may start other programs in this repository: ${bash.foreignRepository}` : program;
		if (mode === "plan" && mutating) return repository === undefined ? planRefusal : { action: "deny", reason: `Read-only mode: ${repository}` };
		return { action: "ask", reason: repository ?? `May run a command that rule ${disguised.raw} denies` };
	}
	const elsewhere = bash && bashPathMayBeDenied(bash, rules.deny, env);
	if (elsewhere) {
		const why = bash?.unknownPlace
			? "where a word of the line leads cannot be read off it"
			: bash?.unlistedPattern
				? "the names a pattern of the line stands for cannot be listed"
				: bash?.unknownDirectory
					? "the directory the command runs in cannot be read off the line"
					: "a pattern of the line is read where a command of the line, or another call, may have made one of the names it stands for";
		return mode === "plan" && mutating ? planRefusal : { action: "ask", reason: `May reach a file that rule ${elsewhere.raw} denies: ${why}` };
	}
	// A doubt on a path, as `bashPathRule` says it: what is certain is refused above, what only may be is asked about, in every mode.
	if (onItsPaths?.doubt !== undefined) return mode === "plan" && mutating ? planRefusal : { action: "ask", reason: `May reach a file that rule ${onItsPaths.rule.raw} denies: ${onItsPaths.doubt}` };
	// A copy told to follow the links of a tree that cannot be walked may take a file any rule on a path covers.
	const unwalked = bash?.unlistedTree ? rules.deny.find((rule) => rule.pattern !== undefined && (rule.tool === "read" || WRITE_TOOLS.has(rule.tool))) : undefined;
	if (unwalked) return mode === "plan" ? planRefusal : { action: "ask", reason: `May reach a file that rule ${unwalked.raw} denies: the links of a tree the copy is told to follow cannot be listed` };
	// A text bash may evaluate after it has read the line holds commands of its own: what they name is asked about, in every mode.
	const evaluatedLate = bash && evaluatedLateMayBeDenied(command, bash, rules.deny, env);
	if (evaluatedLate) return mode === "plan" && mutating ? planRefusal : { action: "ask", reason: `May reach a file that rule ${evaluatedLate.raw} denies: a text of the line holds a command that bash runs once it evaluates that text` };

	if (mode === "bypass") return { action: "allow", reason: "bypass mode" };

	// pi starts rg and fd by itself for its grep and its find: one that is a file of the workspace
	// is a program of the project, started with no word of a line to show it. pi runs the name
	// once from the directory it works in, to learn that it is there, and grep then starts rg in
	// the folder it searches, where a relative entry of the PATH is read from: each is a start.
	const searched = call.toolName === "grep" && target?.physical !== undefined && isDirectory(target.physical) ? target.physical : env.cwd;
	const searchers = env.searchPath !== undefined && startsAProgram(call.toolName) ? programsOfTool(call.toolName, env.searchPath, env.cwd, searched) : [];
	const searcher = searchers.find((file) => isOfTheWorkspace(file, env));
	if (searcher !== undefined) {
		return { action: "ask", reason: `pi's ${call.toolName} tool starts ${searcher}, a program inside the workspace` };
	}

	if (mutating) {
		const candidates = target ? [target] : bash ? [...bash.paths, ...(bash.rewritesGitConfig ? locations(".git/config", env.cwd, env.home, false) : [])] : [];
		// What the call may change: the file a tool of pi writes; for a shell line, the places it names
		// but the ones it only reads (a script it sources, what a program of the tables is handed, what a
		// copy is taken from), each as many times as the line names it so. Every check below judges these.
		const read = [...(bash?.onlyRead ?? [])];
		const written = candidates.filter((candidate) => {
			const at = read.findIndex((place) => place.lexical === candidate.lexical && place.physical === candidate.physical);
			if (at >= 0) read.splice(at, 1);
			return at < 0;
		});
		// A tool of pi changes the file it names. A shell line names the place; whether it writes there is not read off it.
		const changes = target ? "Changes" : "May change";
		const protectedHit = touches(written, env.protectedPaths, env);
		if (protectedHit) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `${changes} the agent's own configuration (${protectedHit})` };
		}
		// Not the configuration itself: something it names, which is said as such.
		const named = touches(written, env.namedPaths ?? [], env);
		if (named) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `${changes} what the agent's configuration names, which it may load or start next time (${named})` };
		}
		// The pi that runs this session and what starts it, wherever they lie.
		const places = env.agentPlaces ?? [];
		const own = written.find((candidate) => places.some((place) => atOrBelow(candidate, place)))?.lexical;
		if (own) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `${changes} the pi this session runs, or what starts it (${own})` };
		}
		// What a program the session starts reads for what to start by itself: git's configuration besides the repository's, ripgrep's options.
		const configurations = env.programConfigurations ?? [];
		const configured = configurations.flatMap(({ what, places: files }) => written.filter((candidate) => files.some((file) => atOrBelow(candidate, file))).map((candidate) => ({ what, at: candidate.lexical })))[0];
		if (configured) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `${changes} ${configured.what}, where it is told what to start by itself (${configured.at})` };
		}
		// A folder of the PATH inside the workspace: what is written there runs under a name the session starts.
		const kept = programFoldersOf(env);
		const program = written.find((candidate) => kept.folders.some((folder) => atOrBelow(candidate, folder)))?.lexical;
		if (program) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `${changes} a folder of the PATH, where the session finds the programs it starts by name (${program})` };
		}
		// Such a folder, or one above it, moved away or given another one in its place: the same names then start other files.
		// So for a symbolic link the kernel goes through on its way to one: what is put at that entry leads the folder elsewhere.
		const led = [...kept.folders, ...kept.links, ...places, ...(env.agentLinks ?? [])];
		const swapped = bash?.replaces.find((place) => led.some((one) => atOrAbove(place, one)))?.lexical;
		if (swapped) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `May put another folder in the place of one the session starts programs from: a folder of the PATH, or the pi it runs (${swapped})` };
		}
		// So for such a configuration: a folder above it moved away or given another one in its place, a link on the way to it given another target.
		// The file itself is a place the line writes, an entry a link is made at in its folder under its name included (`linkPlaces`): the check above answers for it.
		// What a link is told to be made to is none of the places the line may put something else at: a link made elsewhere to the file changes nothing of it.
		const moved = configurations.flatMap(({ what, places: files, links }) => (bash?.replaces ?? []).filter((place) => [...files, ...links].some((one) => atOrAbove(place, one))).map((place) => ({ what, at: place.lexical })))[0];
		if (moved) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `May put something else in the place of ${moved.what}, or of a folder or a link on the way to it (${moved.at})` };
		}
		// So for the agent's own configuration and what it names: a link made at a folder above one of those places, as their patterns name them. What
		// stands there afterwards keeps the other name the link leads to: what is written under that name is then read under this one. The folder counts
		// by its name, whatever it holds: the place a link is made at holds nothing yet. A folder that stands where the link is told to be made is taken to
		// stay, and the link to be made inside it: a line that makes a link into the home directory behind another command replaces nothing of it. A move
		// and a copy give no other name, and the files they bring are places the line writes.
		const above = (globs: readonly string[]): string | undefined => bash?.linkedAt.find((place) => globs.some((glob) => isAboveRule(glob, place, env, true)))?.lexical;
		const aboveOwn = above(env.protectedPaths);
		const aboveNamed = aboveOwn === undefined ? above(env.namedPaths ?? []) : undefined;
		if (aboveOwn !== undefined || aboveNamed !== undefined) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `May put another folder in the place of one above ${aboveOwn !== undefined ? "the agent's own configuration" : "what the agent's configuration names"} (${aboveOwn ?? aboveNamed})` };
		}
	}

	// A rule that asks on a path sees the files a shell line names, as one that denies does: for certain, or by a doubt that is said.
	const askedOnItsPaths = bash ? bashPathRule(bash, rules.ask, env) : undefined;
	const asked = findMatchingRule(rules.ask, call, env, "ask") ?? mayRun(rules.ask) ?? (askedOnItsPaths?.doubt === undefined ? askedOnItsPaths?.rule : undefined);
	if (asked && !(mode === "plan" && mutating)) return { action: "ask", reason: `Matches ask rule ${asked.raw}` };
	if (askedOnItsPaths?.doubt !== undefined && !(mode === "plan" && mutating)) return { action: "ask", reason: `May reach a file that rule ${askedOnItsPaths.rule.raw} asks about: ${askedOnItsPaths.doubt}` };

	// A program of the workspace under a name of the line: in plan mode the refusal says so.
	const started = bash?.workspaceProgram ?? bash?.possibleWorkspaceProgram;
	const refused: Decision = started === undefined ? planRefusal : { action: "deny", reason: `Read-only mode: ${started[0].toLowerCase()}${started.slice(1)}` };
	if (mode === "plan" && (mutating || started !== undefined)) return refused;

	// Another agent would do its work outside this session's checks. A rule for a family of
	// commands does not cover that: only one for this exact line does.
	if (bash?.startsAgent) {
		const exact = rules.allow.find((rule) => isExactLineRule(rule, command));
		if (exact) return { action: "allow", reason: `Allowed by rule ${exact.raw}` };
		return { action: "ask", reason: `Starts another agent (${bash.startsAgent})`, suggestedRule: exactLineRule(command) };
	}

	// A name of a program of the machine that starts a file of the project: the line does not show
	// it, so neither a rule for a family of commands nor the classifier is asked. Only a rule for
	// this exact line allows it. So for a name the line may start: any word of a line of programs
	// this does not know may be the command one of them runs. The rule the question offers is one
	// for this session: the same line starts another file in another project.
	if (started !== undefined) {
		const approved = rules.allow.find((rule) => isExactLineRule(rule, command));
		if (approved) return { action: "allow", reason: `Allowed by rule ${approved.raw}` };
		return { action: "ask", reason: started, suggestedRule: exactLineRule(command), sessionOnly: true };
	}

	const allowed = findMatchingRule(rules.allow, call, env, "allow") ?? (bash && composedAllow(bash, rules.allow, env));
	if (allowed) return { action: "allow", reason: `Allowed by rule ${allowed.raw}` };

	const unsettled = (reason: string, suggestedRule: string | undefined): Decision => ({
		action: mode === "auto" ? "classify" : "ask",
		reason,
		suggestedRule,
	});
	const editsAllowed = mode === "acceptEdits" || mode === "auto";

	if (target && READ_TOOLS.has(call.toolName)) {
		if (everyReadable([target], env)) return { action: "allow", reason: "read inside the workspace" };
		return unsettled("Reads outside the workspace", suggestPathRule("read", target, env));
	}

	if (target && WRITE_TOOLS.has(call.toolName)) {
		const inside = isInside(target, env.workspaceRoots);
		if (inside && editsAllowed) return { action: "allow", reason: `edit inside the workspace (${mode} mode)` };
		const suggestion = suggestPathRule("edit", target, env);
		if (inside) return { action: "ask", reason: "Edits a file", suggestedRule: suggestion };
		return unsettled("Edits outside the workspace", suggestion);
	}

	if (bash) {
		if (bash.readOnly && everyReadable(bash.paths, env)) return { action: "allow", reason: "read-only command" };
		if (bash.fileCommandsOnly && editsAllowed && everyPathInside(bash.paths, env.workspaceRoots)) {
			return { action: "allow", reason: `file command inside the workspace (${mode} mode)` };
		}
		if (bash.recursiveSearch) {
			// What such a search prints cannot be filtered, so files that deny rules hide may come out.
			const reason = "Searches a directory from the shell, where deny rules cannot filter what is printed";
			if (mode === "plan") return { action: "deny", reason: `${reason}. Use the grep tool, whose results are filtered, or name the files to search.` };
			return unsettled(reason, suggestSearchRule(bash));
		}
		const why = bash.opaque.length > 0 ? `Shell command with ${bash.opaque.join(", ")}` : bash.optionGlob ? "Shell command with a pattern that may expand to an option: write ./* rather than *" : "Shell command";
		return unsettled(why, suggestBashRule(command, bash));
	}

	if (meta.internal) return { action: "allow", reason: "harness tool" };
	if (meta.readOnly && !meta.openWorld) return { action: "allow", reason: "read-only tool" };
	return unsettled(meta.readOnly ? "Reaches external systems" : "Tool may change state", suggestGenericRule(call));
}
