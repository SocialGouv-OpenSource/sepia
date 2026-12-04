import { text as p, render, englishData, type English, type Value } from "../shared/presentation.ts";
/**
 * The names a program of the tables starts by itself, with no word of a line to show them.
 *
 * git starts programs on lines that only read: the filter the attributes of a file select
 * (`git-lfs`), the program that checks a signature, a driver that turns a file into text, an
 * external diff. Which ones is said by the configuration git reads besides the repository's
 * (the system's, the user's, every file they include, what the environment gives) and by
 * variables of the environment. ripgrep takes options from a file its environment names,
 * among them a program to hand each file to. What these name is the user's own choice. Where
 * a name leads is not: each is found through the PATH the program inherits, and a folder of
 * that PATH inside the workspace holds files the session may have written.
 *
 * The configuration is read as git reads it: `settingsAsGitReads` is git's own reader of a
 * file, character by character, and the settings of the environment are cut as git cuts
 * them. A text git refuses is one git starts nothing with, and is said to be unread. So is
 * one whose values name a file by a byte that is no text: git reads bytes, and the name it
 * starts is one a text cannot spell.
 *
 * No key that names a program is listed here. A value whose key is not one `INERT`
 * (git-repository.ts) says runs nothing on a line that only reads is read the two ways git
 * starts a program. Handed to a shell as a command line, it names what the shell starts:
 * the command words and what a wrapper of the tables is handed, as the analysis of a line
 * reads them (`startedWords` of bash-analysis.ts); an argument of a program is no name. A
 * value that analysis cannot read keeps its every word. Handed to exec with no shell, it
 * names one file: the value whole, as it stands, where a tilde is a character like any
 * other. Which keys git starts which way is not listed: every value is read both ways. The
 * path of a file to include names a configuration, which is followed, and no program. Of
 * the environment, the variables read are the ones `bash-analysis.ts` knows a program to run
 * the value of. ripgrep reads its file of options one argument a line, as written: what it
 * may start is the value of an option that takes a command, whole.
 *
 * The only names written down are the ones no value holds: the programs git starts for a
 * signature when no key names one, and the ones ripgrep starts for a compressed file where
 * its options ask for them. `test/started-by-itself.test.ts` holds the reading of the
 * configuration against `git config --list --show-origin` on generated texts, the options
 * that take a command against `rg --help`, and both lists against the programs.
 *
 * A word that is a path names its file with no PATH to lead there: the configuration and the
 * environment are read on every line of git and of ripgrep. Two keys of git are read for
 * what they are besides their value. The folder of hooks (`core.hookspath`) names a folder
 * git starts a hook in when a line that only reads makes it write its index. And a key that
 * makes git run a script of its own (`RUNS_A_SCRIPT_OF_GIT`) names no program at all: the
 * names are the words of that script, read in the folder git keeps its own programs in, and
 * of the scripts it reads in its turn, there or through the PATH.
 */
import { statSync } from "node:fs";
import * as path from "node:path";
import { folderEntries } from "../shared/folder-entries.ts";
import { readRegularFile } from "../shared/regular-file.ts";
import { analyzeBash, namesWhatAProgramRuns, startedWords } from "./bash-analysis.ts";
import { INERT } from "./git-repository.ts";
import { ownAccount } from "./paths.ts";
import { sourcedOnPath } from "./search-path.ts";

/** The variables a program inherits. */
export type Environment = Readonly<Record<string, string | undefined>>;

/** A word a program may start a file by: a name the PATH resolves, or a path. */
export interface PresentedNamed {
	word: string;
	/** What names it, as it is said to the user: the key and its file, the variable, or the program's own default. */
	by: Value;
	/** The word is handed to exec as it stands, by no shell: a tilde at its start is a character of a name, and no home directory. */
	literal?: true;
	/** The word is a script an interpreter reads: a regular file suffices, it needs no right to be run. */
	asScript?: true;
}

/** The names a script of git's own and the scripts it reads start, by the folder of git's programs the script is read in: a shell looks each up with that folder in front of the PATH, to start it or to read it as a script. */
export interface PresentedScriptsOfGit {
	folder: string;
	named: PresentedNamed[];
}

/**
 * What a program starts by itself, or what could not be read, in which case any name may be
 * one. `named` are the words its configuration and its environment name, each a name the
 * PATH resolves or a path, each once. For git, `hooks` are the folders it is told to keep
 * its hooks in, each as git reads the value, and `scripts` the names the scripts of its own
 * start.
 */
export type PresentedStartedByItself = {
	named: PresentedNamed[];
	hooks?: PresentedNamed[];
	scripts?: PresentedScriptsOfGit[];
	/** Whether the configuration keeps the text of a driver (`diff.<driver>.cachetextconv`): git then writes a ref on a diff, a log, a show or a blame, which starts the `reference-transaction` hook. */
	keepsText?: boolean;
} | { unread: Value };

/** The programs git starts to check or to make a signature where no key of its configuration names one: OpenPGP, X.509, SSH. */
export const SIGNATURE_PROGRAMS: readonly string[] = ["gpg", "gpgsm", "ssh-keygen"];

/** The programs ripgrep starts to read a compressed file, each by its name, where its options tell it to search them. */
export const DECOMPRESSION_PROGRAMS: readonly string[] = ["gzip", "bzip2", "xz", "lz4", "brotli", "zstd", "uncompress"];

/** The options of ripgrep that take a command: rg starts the value, whole, with no shell. The ones `rg --help` gives a COMMAND. */
const COMMAND_OPTIONS_OF_RIPGREP: readonly string[] = ["--pre", "--hostname-bin"];

/** The key by which a configuration tells git where its hooks are: a folder, which git reads from the top of the work tree when it is relative. */
const FOLDER_OF_HOOKS = "core.hookspath";

/**
 * The keys that make git run a script of its own on a line that only reads, each with the
 * name of that script in the folder of git's own programs. With `status.submodulesummary`, a
 * status asks `git submodule` for a summary: a shell script, in a git that does not do that
 * work itself. The family `keys` of the guarantee suite sets every key the installed git
 * lists, each alone in the user's file, and runs the lines that only read: a key that
 * belongs here shows there.
 */
export const RUNS_A_SCRIPT_OF_GIT: Readonly<Record<string, string>> = { "status.submodulesummary": "git-submodule" };

/** A configuration, a file of options or a script larger than this is not one a person or a tool wrote: a file alone, and the files of a configuration together. */
const LARGEST_TEXT = 1 << 20;
/** As many texts of git's folder of programs as are read for one script: the script, and the ones its words name. */
const MOST_SCRIPTS = 16;
/** As many names as are looked up through the PATH for the dot commands of one script and of the texts it reads. */
const MOST_NAMES_SOURCED = 256;
/** As many files as git follows from one to the next it includes. */
const DEEPEST_INCLUDE = 10;
/** More files of configuration than this are not read: what the rest names is then unknown. */
const MOST_FILES = 64;
/** As many distinct words as a configuration and an environment may name together: with more, what they name is said to be unread. */
const MOST_NAMES = 1 << 14;
/** A value longer than this is not read as a command line: its every word is kept. */
const LONGEST_COMMAND_LINE = 1 << 12;

/**
 * The words of a text as bash cuts one, and more: at blanks and at the characters bash ends a
 * word with; a part between quotes is one word; a backslash takes the next character as it
 * is, outside quotes, and between double quotes where bash reads it so. Each word is given
 * whole and in the pieces the characters bash gives a meaning to, the `=` among them, cut it
 * into: what stands in a substitution, behind an assignment or an option is a word too. A
 * superset of the words bash would make of the text.
 */
export function wordsAsBashCuts(text: string): string[] {
	const words = new Set<string>();
	const add = (word: string): void => {
		if (word === "") return;
		words.add(word);
		for (const piece of word.split(/[\s$`(){}=,;|&<>!'"]+/)) if (piece !== "") words.add(piece);
	};
	let word = "";
	let quote: string | undefined;
	for (let index = 0; index < text.length; index++) {
		const character = text[index];
		if (quote === undefined && /[ \t\n|&;()<>]/.test(character)) {
			add(word);
			word = "";
		} else if (character === "\\" && index + 1 < text.length && (quote === undefined || (quote === '"' && /[$`"\\\n]/.test(text[index + 1])))) word += text[++index];
		else if (quote === undefined && (character === "'" || character === '"')) quote = character;
		else if (character === quote) quote = undefined;
		else word += character;
	}
	add(word);
	return [...words];
}

/**
 * The words a program may start, each kept once whatever names it again: a configuration of
 * a megabyte may repeat one word a hundred thousand times, and hold as many distinct ones.
 * `over` once more distinct words were given than `MOST_NAMES`: the rest is not kept.
 * `unspelled` is the first word given that holds the mark of a byte that is no text: the
 * file such a word names is one whose name this cannot write, and it is not kept.
 */
interface Names {
	add: (word: string, by: Value, literal?: boolean, asScript?: boolean) => void;
	list: () => PresentedNamed[];
	over: () => boolean;
	unspelled: () => PresentedNamed | undefined;
}

/**
 * The character a text holds where its file holds a byte that is no text: a file written in
 * another encoding has one for each letter with an accent. git and ripgrep read bytes, and
 * start the file whose name holds that byte.
 */
const NO_TEXT = String.fromCharCode(0xfffd);

/** What is said of a word a program may start that holds such a mark. */
const cannotBeSpelled = ({ word, by }: PresentedNamed): Value => p("reason.invalidName", { word, by });

function names(): Names {
	const kept = new Map<string, PresentedNamed>();
	let over = false;
	let unspelled: PresentedNamed | undefined;
	return {
		add: (word, by, literal = false, asScript = false) => {
			if (word === "") return;
			if (word.includes(NO_TEXT)) {
				unspelled ??= { word, by };
				return;
			}
			// Read as it stands or as a shell reads it, a word names the same file unless a tilde starts it.
			const asItStands = literal && word.startsWith("~");
			const key = asItStands ? `\0${word}` : word;
			if (kept.has(key)) {
				// The same word, read as a script this time: it needs no right to be run.
				if (asScript) kept.set(key, { ...(kept.get(key) as PresentedNamed), asScript: true });
				return;
			}
			if (kept.size >= MOST_NAMES) over = true;
			else kept.set(key, { word, by, ...(asItStands ? { literal: true as const } : {}), ...(asScript ? { asScript: true as const } : {}) });
		},
		list: () => [...kept.values()],
		over: () => over,
		unspelled: () => unspelled,
	};
}

const NO_NAMES: ReadonlySet<string> = new Set();

/**
 * The names a folder holds, each as text: none for a folder that is not there. Undefined
 * for a folder that cannot be listed, which says nothing of what it holds: a folder that
 * may be searched and not read still starts the program a name finds there.
 */
export function namesIn(folder: string): ReadonlySet<string> | undefined {
	try {
		return new Set(folderEntries(folder).map((entry) => entry.text));
	} catch (error) {
		const code = error instanceof Error && "code" in error ? error.code : undefined;
		return code === "ENOENT" || code === "ENOTDIR" ? NO_NAMES : undefined;
	}
}

/** What is said of a configuration and an environment that name more words than are kept. */
const TOO_MANY_NAMES = p("reason.tooManyNames", { limit: MOST_NAMES });

/** The mark some editors put at the start of a text, which git passes over there. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/** The blanks of git's reader: a space, a tab, a carriage return, a line end. */
const isGitBlank = (character: string): boolean => character === " " || character === "\t" || character === "\r" || character === "\n";
const isLetter = (character: string): boolean => (character >= "a" && character <= "z") || (character >= "A" && character <= "Z");
/** A character of a key and of the name of a section: a letter, a digit, a dash. */
const isKeyCharacter = (character: string): boolean => isLetter(character) || (character >= "0" && character <= "9") || character === "-";

/**
 * A setting of a configuration as git reads it: the key in full, as git lists it (the
 * section in lower case, the part of its header between quotes as written, the key in lower
 * case), and its value. No value for a key that stands alone, with no `=`: git reads it as
 * "yes".
 */
export interface GitSetting {
	name: string;
	value: string | undefined;
}

/**
 * The settings of a configuration text, in order, as git reads them: git's own reader of a
 * file (config.c), one character at a time. A byte order mark at the start of the text is
 * passed over; CR LF is a line end, and so is the end of the text. A comment runs from a `#`
 * or a `;` to the end of its line, whatever stands before that end. A header is `[section]`,
 * `[section.part]` or `[section "part"]`, and what follows its `]` on the line is read as
 * any line. A key is letters, digits and dashes; alone on its line it has no value. In a
 * value, blanks at both ends are left out and each blank inside is a space; a part between
 * quotes is kept as written; a backslash stands with the next character for a tab, a
 * backspace, a line end, a quote or a backslash, and in front of a line end makes the value
 * go on with the next line, inside quotes too; a `#` or a `;` outside quotes starts a
 * comment that ends with the line.
 *
 * `refused` is the line git stops at and says, when the text is not one it reads: git then
 * ends, whatever it was asked.
 */
export function settingsAsGitReads(text: string): { settings: GitSetting[]; refused?: number } {
	const settings: GitSetting[] = [];
	let at = text.startsWith(BYTE_ORDER_MARK) ? 1 : 0;
	let line = 1;
	let ended = false;
	/** The next character as git takes it: a line end for CR LF, and for the end of the text. */
	const next = (): string => {
		if (at >= text.length) {
			ended = true;
			line++;
			return "\n";
		}
		let character = text[at++];
		if (character === "\r" && text[at] === "\n") {
			at++;
			character = "\n";
		}
		if (character === "\n") line++;
		return character;
	};
	/** The name a header gives, read from behind its `[`: `section`, `section.part`. Undefined for one git refuses. */
	const header = (): string | undefined => {
		let name = "";
		for (;;) {
			let character = next();
			if (ended) return undefined;
			if (character === "]") return name;
			if (isGitBlank(character)) {
				// The part between quotes, as written: `[section "part"]`.
				while (isGitBlank(character)) {
					if (character === "\n") {
						line--;
						return undefined;
					}
					character = next();
				}
				if (character !== '"') return undefined;
				name += ".";
				for (;;) {
					character = next();
					if (character === "\n") {
						line--;
						return undefined;
					}
					if (character === '"') break;
					if (character === "\\") {
						character = next();
						if (character === "\n") {
							line--;
							return undefined;
						}
					}
					name += character;
				}
				return next() === "]" ? name : undefined;
			}
			if (!isKeyCharacter(character) && character !== ".") return undefined;
			name += character.toLowerCase();
		}
	};
	/** The value behind a `=`, up to the end of its last line. Undefined for one git refuses. */
	const valueBehind = (): string | undefined => {
		let value = "";
		let quoted = false;
		let comment = false;
		let blanks = 0;
		for (;;) {
			let character = next();
			if (character === "\n") {
				if (!quoted) return value;
				line--;
				return undefined;
			}
			if (comment) continue;
			if (isGitBlank(character) && !quoted) {
				if (value.length > 0) blanks++;
				continue;
			}
			if (!quoted && (character === ";" || character === "#")) {
				comment = true;
				continue;
			}
			if (blanks > 0) {
				value += " ".repeat(blanks);
				blanks = 0;
			}
			if (character === "\\") {
				character = next();
				// In front of a line end, the value goes on with the next line.
				if (character === "\n") continue;
				if (character === "t") character = "\t";
				else if (character === "b") character = "\b";
				else if (character === "n") character = "\n";
				else if (character !== "\\" && character !== '"') return undefined;
				value += character;
				continue;
			}
			if (character === '"') {
				quoted = !quoted;
				continue;
			}
			value += character;
		}
	};
	/** The setting whose key starts with the letter just read, under a stem. Undefined for one git refuses. */
	const settingBehind = (start: string): GitSetting | undefined => {
		let name = start;
		let character: string;
		for (;;) {
			character = next();
			if (ended || !isKeyCharacter(character)) break;
			name += character.toLowerCase();
		}
		while (character === " " || character === "\t") character = next();
		if (character === "\n") return { name, value: undefined };
		if (character !== "=") return undefined;
		const value = valueBehind();
		return value === undefined ? undefined : { name, value };
	};
	/** The header the settings stand under, with its dot: none at the start of a text. */
	let stem = "";
	let comment = false;
	for (;;) {
		const character = next();
		if (character === "\n") {
			if (ended) return { settings };
			comment = false;
			continue;
		}
		if (comment || isGitBlank(character)) continue;
		if (character === "#" || character === ";") {
			comment = true;
			continue;
		}
		if (character === "[") {
			const name = header();
			if (name === undefined || name === "") break;
			stem = `${name}.`;
			continue;
		}
		if (!isLetter(character)) break;
		const setting = settingBehind(stem + character.toLowerCase());
		if (setting === undefined) break;
		settings.push(setting);
	}
	return { settings, refused: line };
}

/** Whether a key in full is one `INERT` says runs nothing on a line that only reads: by its section, the part in front of its first dot, and its key, the part behind its last. */
function isInert(name: string): boolean {
	const section = name.slice(0, Math.max(0, name.indexOf(".")));
	if (!Object.hasOwn(INERT, section)) return false;
	const keys = INERT[section];
	return keys === "any" || keys.has(name.slice(name.lastIndexOf(".") + 1));
}

/** Whether a key in full names a file of configuration to read with this one: `include.path`, and `includeif.<condition>.path` whatever the condition. */
const includesAFile = (name: string): boolean => name === "include.path" || (name.startsWith("includeif.") && name.endsWith(".path") && name.length >= "includeif.".length + ".path".length);
/** The key of a diff driver whose text git keeps, which makes a `reference-transaction` hook one a read starts. */
const KEEPS_A_TEXT = /^diff\..+\.cachetextconv$/i;

/** Whether git reads a variable of its environment as "yes": anything but what it reads as "no". A value it reads as neither ends git before it starts anything. */
const saysYes = (value: string | undefined): boolean => value !== undefined && !/^(?:|0+|false|no|off)$/i.test(value);

/** A key git runs a script of its own for, with that script and the setting that asks for it, as it is said to the user. */
interface RunsAScript {
	script: string;
	what: Value;
}

/**
 * What a setting tells git besides what its value names: a folder to keep its hooks in, and
 * a script of its own to run. `from` is where the setting stands, as it is said to the user.
 * A key that asks for a script counts unless git reads its value as "no": `false`, `no`,
 * `off`, zero, or nothing behind the `=`; alone, it is "yes".
 */
function toldBesidesItsValue(name: string, value: string | undefined, from: Value, by: Value, told: { hooks: PresentedNamed[]; scripts: RunsAScript[] }): void {
	if (name === FOLDER_OF_HOOKS) told.hooks.push({ word: value ?? "", by });
	if (Object.hasOwn(RUNS_A_SCRIPT_OF_GIT, name) && (value === undefined || saysYes(value))) told.scripts.push({ script: RUNS_A_SCRIPT_OF_GIT[name], what: p("reason.settingFrom", { name, from }) });
}

/** A word of ordinary characters: a shell handed it alone starts it, with nothing to read. */
const ONE_PLAIN_WORD = /^[A-Za-z0-9_./:@%+,-]+$/;
/**
 * The constructs of a line behind which the analysis still gives the commands bash starts:
 * each leaves the command words where they are, or makes commands of its own that the
 * analysis lists. A text that holds any other one (a here-document, a quote left open, a
 * backslash at its end) is not read as a line.
 */
const READ_AS_A_LINE: ReadonlySet<string> = new Set(["grouping", "redirection", "command substitution", "variable expansion", "brace expansion", "tilde expansion", "background job", "process substitution", "named descriptor", "escape in a string"]);
/** Where bash ends a word: an argument that holds one of these may be a command line of its own. */
const ENDS_A_WORD = /[ \t\n;|&<>()]/;
/** As many command lines held in arguments as one value is read with: the analysis follows a line into the lines its arguments hold a bounded number of times. */
const MOST_LINES_HELD = 4;

/**
 * The words a shell starts when it is handed a text as a command line, as the analysis of a
 * line reads them: the command of each simple command, behind its assignments, and what a
 * wrapper of the tables is handed (`startedWords`), a command line an argument of a shell
 * holds included. An argument of any other program is no name. `expanded` says that bash
 * reads a tilde at the start of the word as a home directory. Undefined where what the shell
 * starts cannot be read off the text: one the analysis is not sure of, that feeds a command a
 * text of its own or holds a construct the analysis does not read a line behind; a command
 * word that holds a variable, a substitution or a pattern; arguments that hold more command
 * lines than are followed; a text too long to be a command line a person wrote.
 */
function startedByAShell(text: string): { word: string; expanded: boolean; asScript: boolean }[] | undefined {
	if (text.length > LONGEST_COMMAND_LINE) return undefined;
	if (ONE_PLAIN_WORD.test(text)) return [{ word: text, expanded: false, asScript: false }];
	const analysis = analyzeBash(text);
	if (analysis.uncertain || analysis.embedded.length > 0 || analysis.opaque.some((construct) => !READ_AS_A_LINE.has(construct))) return undefined;
	const started: { word: string; expanded: boolean; asScript: boolean }[] = [];
	let held = 0;
	for (const segment of analysis.segments) {
		for (const { word, asScript } of startedWords(segment)) {
			if (word.includes("$") || analysis.globWords.includes(word)) return undefined;
			if (ENDS_A_WORD.test(word) && ++held > MOST_LINES_HELD) return undefined;
			started.push({ word, expanded: analysis.tildeWords.includes(word), asScript: asScript === true });
		}
	}
	return started;
}

/**
 * What a value names, read the two ways a program is started with it. By a shell handed the
 * value as a command line: the words that shell starts, a tilde read as bash reads it; where
 * they cannot be told, every word of the value, each both ways. And by exec handed the value
 * whole: one file, the value as it stands.
 */
function namedByAValue(value: string, by: Value, into: Names): void {
	const started = startedByAShell(value);
	if (started !== undefined) for (const { word, expanded, asScript } of started) into.add(word, by, !expanded, asScript);
	else {
		for (const word of wordsAsBashCuts(value)) {
			into.add(word, by);
			into.add(word, by, true);
		}
	}
	into.add(value, by, true);
}

/**
 * A key in full as git takes one from its environment: the section and the key in lower
 * case, what stands between them as written. Undefined for a name git refuses: without a
 * section or a key, with a character no section and no key holds, with a line end.
 */
function keyAsGitReads(key: string): string | undefined {
	const last = key.lastIndexOf(".");
	if (last <= 0 || last === key.length - 1) return undefined;
	let name = "";
	let dotted = false;
	for (let index = 0; index < key.length; index++) {
		const character = key[index];
		if (character === ".") dotted = true;
		if (!dotted || index > last) {
			if (!isKeyCharacter(character) || (index === last + 1 && !isLetter(character))) return undefined;
			name += character.toLowerCase();
		} else if (character === "\n") return undefined;
		else name += character;
	}
	return name;
}

/**
 * What stands between the single quotes that open at a place of a list, as git takes it off:
 * up to the quote that closes it, where `'\''` and `'\!'` stand for a quote and for an
 * exclamation mark. `next` is the place behind it, or undefined at the end of the list.
 * Undefined where no quote opens there, or none closes.
 */
function betweenQuotes(list: string, from: number): { text: string; next: number | undefined } | undefined {
	if (list[from] !== "'") return undefined;
	let text = "";
	let at = from;
	for (;;) {
		at++;
		if (at >= list.length) return undefined;
		if (list[at] !== "'") {
			text += list[at];
			continue;
		}
		at++;
		if (at >= list.length) return { text, next: undefined };
		if (list[at] === "\\" && (list[at + 1] === "'" || list[at + 1] === "!") && list[at + 2] === "'") {
			text += list[at + 1];
			at += 2;
			continue;
		}
		return { text, next: at };
	}
}

/** The settings of a list git is handed in `GIT_CONFIG_PARAMETERS`, each as `'key=value'` or as `'key'='value'`. Undefined for a list git refuses. */
function settingsOfAList(list: string): GitSetting[] | undefined {
	const settings: GitSetting[] = [];
	const isBlank = (at: number): boolean => at < list.length && isGitBlank(list[at]);
	let at: number | undefined = 0;
	while (at !== undefined && at < list.length) {
		const key = betweenQuotes(list, at);
		if (key === undefined) return undefined;
		at = key.next;
		let written: string;
		let value: string | undefined;
		if (at === undefined || isBlank(at)) {
			// `'key=value'`: cut at the first `=`, the key without the blanks around it.
			const equals = key.text.indexOf("=");
			let start = 0;
			let end = equals < 0 ? key.text.length : equals;
			while (start < end && isGitBlank(key.text[start])) start++;
			while (end > start && isGitBlank(key.text[end - 1])) end--;
			written = key.text.slice(start, end);
			value = equals < 0 ? undefined : key.text.slice(equals + 1);
		} else if (list[at] === "=") {
			// `'key'='value'`, or `'key'=` for a key that stands alone.
			at++;
			written = key.text;
			if (list[at] === "'") {
				const quoted = betweenQuotes(list, at);
				if (quoted === undefined || (quoted.next !== undefined && !isBlank(quoted.next))) return undefined;
				value = quoted.text;
				at = quoted.next;
			}
		} else return undefined;
		const name = keyAsGitReads(written);
		if (name === undefined) return undefined;
		settings.push({ name, value });
		while (at !== undefined && isBlank(at)) at++;
	}
	return settings;
}

/**
 * The settings git takes from its environment, as git reads them: numbered pairs of a key
 * and a value (`GIT_CONFIG_COUNT`), then a list of them in quotes (`GIT_CONFIG_PARAMETERS`).
 * Each comes with the variable that holds its value. `refused` says why git reads none: a
 * count that is no number, a pair without its key or its value, a key or a list git
 * refuses. git then ends before it starts anything.
 */
function settingsOfTheEnvironment(environment: Environment): { settings: (GitSetting & { variable: string })[] } | { refused: Value } {
	const settings: (GitSetting & { variable: string })[] = [];
	const counted = environment.GIT_CONFIG_COUNT;
	if (counted !== undefined && counted !== "") {
		const number = /^[ \t\n\v\f\r]*(\+|-)?([0-9]+)$/.exec(counted);
		const count = number === null ? Number.NaN : Number(number[2]);
		if (Number.isNaN(count) || (number?.[1] === "-" && count !== 0)) return { refused: p("reason.badConfigCount") };
		for (let index = 0; index < count; index++) {
			const key = environment[`GIT_CONFIG_KEY_${index}`];
			const value = environment[`GIT_CONFIG_VALUE_${index}`];
			const name = key === undefined ? undefined : keyAsGitReads(key);
			if (name === undefined || value === undefined) return { refused: p("reason.badConfigPair", { index }) };
			settings.push({ name, value, variable: `GIT_CONFIG_VALUE_${index}` });
		}
	}
	const listed = environment.GIT_CONFIG_PARAMETERS;
	if (listed !== undefined) {
		const given = settingsOfAList(listed);
		if (given === undefined) return { refused: p("reason.badConfigParameters") };
		for (const setting of given) settings.push({ ...setting, variable: "GIT_CONFIG_PARAMETERS" });
	}
	return { settings };
}

/**
 * The files of configuration git reads besides the repository's, as it finds them: the
 * system's, unless the environment says to read none (`GIT_CONFIG_NOSYSTEM`) or names another
 * (`GIT_CONFIG_SYSTEM`), at `/etc/gitconfig` and under the folder the git of the PATH is
 * installed in; then the user's, at the place the environment names (`GIT_CONFIG_GLOBAL`), or
 * in the folder of configuration (`XDG_CONFIG_HOME`, `~/.config`) and in the home directory;
 * then each file a setting of the environment tells git to include.
 * `git` is the program the PATH resolves the name to, as the kernel reaches it.
 */
export function configurationFilesOfGit(environment: Environment, home: string, git: string | undefined): string[] {
	const given = settingsOfTheEnvironment(environment);
	return filesOfGit(environment, home, git, "settings" in given ? given.settings : []);
}

/** See `configurationFilesOfGit`: `settings` are the ones the environment gives git. */
function filesOfGit(environment: Environment, home: string, git: string | undefined, settings: readonly GitSetting[]): string[] {
	const files: string[] = [];
	if (!saysYes(environment.GIT_CONFIG_NOSYSTEM)) {
		if (environment.GIT_CONFIG_SYSTEM !== undefined) files.push(environment.GIT_CONFIG_SYSTEM);
		else files.push("/etc/gitconfig", ...(git === undefined ? [] : [path.join(path.dirname(path.dirname(git)), "etc/gitconfig")]));
	}
	if (environment.GIT_CONFIG_GLOBAL !== undefined) files.push(environment.GIT_CONFIG_GLOBAL);
	else {
		const folder = environment.XDG_CONFIG_HOME === undefined || environment.XDG_CONFIG_HOME === "" ? path.join(home, ".config") : environment.XDG_CONFIG_HOME;
		files.push(path.join(folder, "git/config"), path.join(home, ".gitconfig"));
	}
	for (const { name, value } of settings) {
		if (!includesAFile(name) || value === undefined) continue;
		// git takes no relative path from there: no file gives it a folder to be read from.
		const included = includedFile(value, undefined, home);
		if (included !== undefined) files.push(included);
	}
	return [...new Set(files.filter((file) => file !== ""))];
}

/**
 * The file a configuration includes, as git finds it: under the home for `~/`, beside the
 * file that includes it for a relative path, which git puts behind the folder of that file
 * as it is written and hands the kernel. Undefined where git would put the home of a user
 * this cannot name, and for a path that holds the mark of a byte that is no text: the file
 * git reads is another one.
 */
function includedFile(named: string, from: string | undefined, home: string): string | undefined {
	if (named.includes(NO_TEXT)) return undefined;
	if (named === "~" || named.startsWith("~/")) return path.join(home, named.slice(1));
	const other = /^~([^/]+)(\/.*)?$/.exec(named);
	if (other) {
		const own = ownAccount();
		return own !== undefined && other[1] === own.username ? `${own.homedir}${other[2] ?? ""}` : undefined;
	}
	if (path.isAbsolute(named)) return named;
	// git refuses a relative path that no file gives it.
	return from === undefined ? undefined : `${path.dirname(from)}/${named}`;
}

/**
 * What a set of configuration files of git names: what the value of each setting whose key
 * is not inert names (`namedByAValue`), each word once with the first key and file that
 * name it, and the files read, the included ones among them. A file is included whatever
 * the condition of its section says: a superset. `unread` when a file that is there cannot
 * be read as a text or is one git refuses, when a file names one this cannot follow, when
 * the files hold more characters together than one may, or when they name more words than
 * are kept: git may then be told to start any name.
 * `hooks` are the folders the files tell git to keep its hooks in, and `scripts` the scripts
 * of its own they make it run.
 */
export function readConfigurationOfGitPresented(files: readonly string[], home: string, directory: string): { named: PresentedNamed[]; read: string[]; hooks: PresentedNamed[]; scripts: RunsAScript[]; keepsText: boolean } | { unread: Value } {
	const kept = names();
	const read: string[] = [];
	// A driver whose text git keeps makes the `reference-transaction` hook one a read starts.
	let keepsText = false;
	const told: { hooks: PresentedNamed[]; scripts: RunsAScript[] } = { hooks: [], scripts: [] };
	const pending = files.map((file) => ({ file: path.resolve(directory, file), depth: 0 }));
	const seen = new Set<string>();
	/** The characters of the files read: every one of them is read, whatever the files repeat. */
	let held = 0;
	for (let at = 0; at < pending.length; at++) {
		const { file, depth } = pending[at];
		// The empty device is how git is told to read no file.
		if (seen.has(file) || file === "/dev/null") continue;
		seen.add(file);
		const found = readRegularFile(file, LARGEST_TEXT);
		if ("missing" in found) continue;
		if ("problem" in found) return { unread: p("reason.gitConfigUnread", { file, detail: fileProblem(found) }) };
		if (read.length >= MOST_FILES) return { unread: p("reason.tooManyConfigs", { limit: MOST_FILES }) };
		held += found.text.length;
		if (held > LARGEST_TEXT) return { unread: p("reason.configTooLong", { limit: LARGEST_TEXT }) };
		read.push(file);
		const { settings, refused } = settingsAsGitReads(found.text);
		if (refused !== undefined) return { unread: p("reason.gitConfigRefused", { file, line: refused }) };
		for (const { name, value } of settings) {
			if (includesAFile(name)) {
				// A file of configuration, which is read in its turn: no program.
				if (value === undefined) return { unread: p("reason.gitNoFile", { file, name }) };
				if (depth >= DEEPEST_INCLUDE) continue;
				const included = includedFile(value, file, home);
				if (included === undefined) return { unread: p("reason.gitMissingInclude", { file, value }) };
				pending.push({ file: included, depth: depth + 1 });
				continue;
			}
			if (saysYes(value) && KEEPS_A_TEXT.test(name)) keepsText = true;
			if (isInert(name)) continue;
			const by = p("reason.namedByConfig", { name, file });
			if (value !== undefined) namedByAValue(value, by, kept);
			toldBesidesItsValue(name, value, p("reason.ofFile", { file }), by, told);
		}
		if (kept.over()) return { unread: TOO_MANY_NAMES };
	}
	const unspelled = kept.unspelled();
	if (unspelled !== undefined) return { unread: cannotBeSpelled(unspelled) };
	return { named: kept.list(), read, ...told, keepsText };
}

/**
 * The folders git may keep its own programs in: the one its environment names
 * (`GIT_EXEC_PATH`), which git takes as it stands; else the folder `git-core` under
 * `libexec` or under `lib` beside the folder the git of the PATH is installed in, which is
 * where a git is built to look. `git` is the file the PATH resolves that name to, as the
 * kernel reaches it. None where no such folder is there.
 */
export function ownProgramsOfGit(environment: Environment, git: string | undefined): string[] {
	const named = environment.GIT_EXEC_PATH;
	if (named !== undefined && named !== "") return [named];
	if (git === undefined) return [];
	const installed = path.dirname(path.dirname(git));
	return ["libexec/git-core", "lib/git-core"].map((kept) => path.join(installed, kept)).filter((folder) => {
		try {
			return statSync(folder, { throwIfNoEntry: false })?.isDirectory() === true;
		} catch {
			// Not to be looked at: no folder this reads a script in.
			return false;
		}
	});
}

/** The words a dot command of a script may be given: on each line, every word behind a word that is `.` or `source`. */
function givenToADotCommand(text: string): string[] {
	const given = new Set<string>();
	for (const line of text.split("\n")) {
		const words = wordsAsBashCuts(line);
		const at = words.findIndex((word) => word === "." || word === "source");
		for (let index = at + 1; at >= 0 && index < words.length; index++) given.add(words[index]);
	}
	return [...given];
}

/** What a shell reads in a text of a script: its words, each once, and the words a dot command of it may be given. */
interface ScriptText {
	words: readonly string[];
	dotted: readonly string[];
}

/** A text of a script as it was read, with what a shell reads in it. */
interface ReadText {
	text: string;
	read: ScriptText;
}

/**
 * The texts the scripts of git held the last time they were read, by their files. A script
 * of git and the library of another program are the same from one decision to the next:
 * the words of a text are cut once, and again when the file holds another text. The texts
 * are compared, and no stamp of their files: a file written again with as many characters
 * within one tick of the clock of its file system has the stamp it had. No more is kept
 * than one reading of the scripts holds.
 */
let lastScriptTexts: ReadonlyMap<string, ReadText> = new Map();

/**
 * What a shell reads in the file at a path, when it is a text: one that is not there, and
 * one that is a program of its own (larger than a text, or holding a byte no text holds), is
 * nothing a shell reads. `unread` for a file that is there and cannot be read. `texts`
 * receives the text, for the next reading.
 */
function scriptAt(file: string, texts: Map<string, ReadText>): ScriptText | undefined | { unread: Value } {
	const found = readRegularFile(file, LARGEST_TEXT);
	// A file another process's write lease holds past the one wait is one git reads as soon as the lease is gone: it may name anything.
	if ("problem" in found && (found.problem === "unreadable" || found.problem === "held")) return { unread: p("reason.gitScriptUnread", { file, detail: fileProblem(found) }) };
	if (!("text" in found) || found.text.includes("\0")) return undefined;
	const last = lastScriptTexts.get(file);
	const read = last !== undefined && last.text === found.text ? last.read : { words: wordsAsBashCuts(found.text), dotted: givenToADotCommand(found.text) };
	texts.set(file, { text: found.text, read });
	return read;
}

/**
 * The texts a shell reads when git runs a script of its own: the script, in a folder of
 * git's own programs, then each text one of them leads to. A script of git reads another by
 * a name the PATH resolves, with git's folder in front of it, or by a path into that folder:
 * each text of the folder that a word names, by itself or as the last part of a path, is
 * read, and so is the file a shell finds for a name a dot command is given (`sourcedOnPath`),
 * which is how the library of another program is read. A file that is not there, and one
 * that is a program of its own, is nothing a shell reads: a git that does the work itself
 * has no script. `entries` are the entries of the PATH, read from `directory`. `unread` when
 * the folder cannot be listed, a text cannot be read, the texts lead to more of them than
 * are read, or their dot commands are given more names than are looked up. `read` receives
 * each text, for the next reading.
 */
function textsOfAScript(folder: string, script: string, entries: readonly string[], directory: string, read: Map<string, ReadText>): { file: string; words: readonly string[] }[] | { unread: Value } {
	let kept: Set<string>;
	try {
		kept = new Set(folderEntries(folder).filter((entry) => entry.spelled && (entry.kind === "file" || entry.kind === "link")).map((entry) => entry.text));
	} catch (error) {
		return { unread: p("reason.gitFolderUnread", { folder, detail: error instanceof Error ? error.message : String(error) }) };
	}
	const texts: { file: string; words: readonly string[] }[] = [];
	const pending = kept.has(script) ? [`${folder}/${script}`] : [];
	const seen = new Set<string>();
	const sourced = new Set<string>();
	for (let at = 0; at < pending.length; at++) {
		const file = pending[at];
		if (seen.has(file)) continue;
		seen.add(file);
		if (texts.length >= MOST_SCRIPTS) return { unread: p("reason.tooManyScripts", { folder, script, limit: MOST_SCRIPTS }) };
		const held = scriptAt(file, read);
		if (held === undefined) continue;
		if ("unread" in held) return held;
		texts.push({ file, words: held.words });
		for (const word of held.words) {
			const last = word.slice(word.lastIndexOf("/") + 1);
			if (kept.has(last)) pending.push(`${folder}/${last}`);
		}
		for (const name of held.dotted) {
			if (name.includes("/") || sourced.has(name)) continue;
			if (sourced.size >= MOST_NAMES_SOURCED) return { unread: p("reason.tooManySources", { folder, script, limit: MOST_NAMES_SOURCED }) };
			sourced.add(name);
			for (const file of sourcedOnPath(name, [folder, ...entries], directory)) pending.push(file);
		}
	}
	return texts;
}

/**
 * What the scripts of its own that git is told to run name: each script as a path, which is
 * the file git starts, and, where a name may lead into the workspace at all (`byName`), every
 * word without a slash of its text and of the texts it reads, by the folder of git's
 * programs they are read from. `entries` are the entries of the PATH a name is looked up
 * in. A folder the environment names by a relative path is read from `directory`. `unread`
 * where the folder of git's programs is not found while names matter, or a script cannot be
 * read: the line may then start a name this does not know.
 */
function scriptsOfGit(run: readonly RunsAScript[], folders: readonly string[], git: string | undefined, directory: string, entries: readonly string[], byName: boolean): { paths: PresentedNamed[]; scripts: PresentedScriptsOfGit[] } | { unread: Value } {
	if (folders.length === 0) {
		if (!byName) return { paths: [], scripts: [] };
		return { unread: p("reason.missingGitPrograms", { what: run[0].what, git: git ?? p("reason.gitNotOnPath") }) };
	}
	const paths: PresentedNamed[] = [];
	const scripts: PresentedScriptsOfGit[] = [];
	const read = new Map<string, ReadText>();
	for (const folder of folders) {
		/** What the names of this folder are made of: each text with its file and the setting it is read for. */
		const made: unknown[] = [folder];
		const sources: { file: string; words: readonly string[]; what: Value }[] = [];
		for (const { script, what } of run) {
			paths.push({ word: `${folder}/${script}`, by: p("reason.gitOwnScript", { what }) });
			if (!byName) continue;
			const texts = textsOfAScript(path.resolve(directory, folder), script, entries, directory, read);
			if ("unread" in texts) return texts;
			for (const { file, words } of texts) {
				sources.push({ file, words, what });
				made.push(file, words, render("en", what));
			}
		}
		if (lastNamesOfScripts === undefined || lastNamesOfScripts.made.length !== made.length || lastNamesOfScripts.made.some((part, index) => part !== made[index])) {
			const named = new Map<string, PresentedNamed>();
			for (const { file, words, what } of sources) {
				for (const word of words) if (!word.includes("/") && !named.has(word)) named.set(word, { word, by: p("reason.gitScriptWord", { file, what }) });
			}
			lastNamesOfScripts = { made, named: [...named.values()] };
		}
		if (lastNamesOfScripts.named.length > 0) scripts.push({ folder, named: lastNamesOfScripts.named });
	}
	lastScriptTexts = read;
	return { paths, scripts };
}

/** The names the texts of a folder gave when they were last put together, with what they were made of: the same texts read for the same settings give the same names. */
let lastNamesOfScripts: { made: readonly unknown[]; named: PresentedNamed[] } | undefined;

/** What the environment gives git as settings, or why git refuses it. */
type GivenByTheEnvironment = { settings: (GitSetting & { variable: string })[] } | { refused: Value };

/**
 * How what git may start by itself is read in one decision: for the git the PATH resolves,
 * as the kernel reaches it, and the directory a line runs it in. The environment is read
 * once, the configuration once for the files it is made of, and the scripts of git once
 * for where they are read from: a line that runs git in ten directories is given one
 * reading, unless the files git reads or the folders a name is looked up in are named from
 * the directory. See `namedForGitPresented`.
 */
export function readerForGitPresented(environment: Environment, home: string, entries: readonly string[] = [], byName = true): (git: string | undefined, directory: string) => PresentedStartedByItself {
	let given: GivenByTheEnvironment | undefined;
	/** What the configuration and the environment name, by the files of that configuration: all but what the scripts of git start. */
	const configured = new Map<string, { named: PresentedNamed[]; hooks: PresentedNamed[]; run: RunsAScript[]; keepsText: boolean } | { unread: Value }>();
	const readings = new Map<string, PresentedStartedByItself>();
	/** Whether where a script of git is read, or a name it reads is looked up, depends on the directory. */
	const scriptsMove = entries.some((entry) => !path.isAbsolute(entry)) || (environment.GIT_EXEC_PATH !== undefined && environment.GIT_EXEC_PATH !== "" && !path.isAbsolute(environment.GIT_EXEC_PATH));
	const withoutScripts = (settings: (GitSetting & { variable: string })[], files: readonly string[], directory: string): { named: PresentedNamed[]; hooks: PresentedNamed[]; run: RunsAScript[]; keepsText: boolean } | { unread: Value } => {
		const kept = names();
		let keepsText = false;
		for (const word of SIGNATURE_PROGRAMS) kept.add(word, p("reason.gitSignatureProgram"));
		const told: { hooks: PresentedNamed[]; scripts: RunsAScript[] } = { hooks: [], scripts: [] };
		for (const { name, value, variable } of settings) {
			if (saysYes(value) && KEEPS_A_TEXT.test(name)) keepsText = true;
			if (includesAFile(name) || isInert(name)) continue;
			const by = p("reason.environmentForGit", { variable });
			if (value !== undefined) namedByAValue(value, by, kept);
			toldBesidesItsValue(name, value, p("reason.ofEnvironment", { variable }), by, told);
		}
		const read = readConfigurationOfGitPresented(files, home, directory);
		if ("unread" in read) return read;
		for (const { word, by, literal, asScript } of read.named) kept.add(word, by, literal, asScript === true);
		for (const [variable, value] of Object.entries(environment)) {
			if (value === undefined || value === "" || !namesWhatAProgramRuns(variable)) continue;
			namedByAValue(value, p("reason.environmentNames", { variable }), kept);
		}
		if (kept.over()) return { unread: TOO_MANY_NAMES };
		const unspelled = kept.unspelled();
		if (unspelled !== undefined) return { unread: cannotBeSpelled(unspelled) };
		return { named: kept.list(), hooks: [...told.hooks, ...read.hooks], run: [...told.scripts, ...read.scripts], keepsText: keepsText || read.keepsText };
	};
	return (git, directory) => {
		given ??= settingsOfTheEnvironment(environment);
		if ("refused" in given) return { unread: given.refused };
		const files = filesOfGit(environment, home, git, given.settings).map((file) => path.resolve(directory, file));
		const key = `${git ?? ""}\n${files.join("\n")}`;
		let told = configured.get(key);
		if (told === undefined) {
			told = withoutScripts(given.settings, files, directory);
			configured.set(key, told);
		}
		if ("unread" in told) return told;
		const place = `${key}\n${told.run.length > 0 && scriptsMove ? directory : ""}`;
		let found = readings.get(place);
		if (found === undefined) {
			if (told.run.length === 0) found = { named: told.named, hooks: told.hooks, keepsText: told.keepsText };
			else {
				const own = scriptsOfGit(told.run, ownProgramsOfGit(environment, git), git, directory, entries, byName);
				found = "unread" in own ? own : { named: [...told.named, ...own.paths], hooks: told.hooks, scripts: own.scripts, keepsText: told.keepsText };
			}
			readings.set(place, found);
		}
		return found;
	};
}

/**
 * What git may start by itself, for a line run in `directory`: the programs it starts for a
 * signature, what the value of each setting of the configuration it reads besides the
 * repository's names when its key is not inert, and what each variable of its environment
 * that names a program another one runs names (`namedByAValue`), each word once; the
 * folders that configuration tells it to keep its hooks in; and the scripts of its own it
 * makes git run, each as a path, with the names those scripts start. `entries` are the
 * entries of the PATH a name is looked up in. Without `byName`, no name may lead into the
 * workspace at all: what is read for names alone, the texts of those scripts, is left
 * unread. `git` is the file the PATH resolves that name to, as the kernel reaches it.
 */
export function namedForGitPresented(environment: Environment, home: string, git: string | undefined, directory: string, entries: readonly string[] = [], byName = true): PresentedStartedByItself {
	return readerForGitPresented(environment, home, entries, byName)(git, directory);
}

/** Whether a character is a blank ripgrep takes off the ends of a line of its file of options: one Unicode calls white space. */
function isBlankForRipgrep(character: string): boolean {
	const code = character.charCodeAt(0);
	return (code >= 0x09 && code <= 0x0d) || code === 0x20 || code === 0x85 || code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000;
}

/**
 * The names ripgrep may start by itself, started in `directory`. Its environment names a
 * file of options (`RIPGREP_CONFIG_PATH`), which it reads one argument a line, as written,
 * the blanks at both ends of a line left out, a line that starts with `#` passed over. What
 * it starts is the value of an option that takes a command (`COMMAND_OPTIONS_OF_RIPGREP`),
 * behind its `=` or on the next line, whole and with no shell; and the programs it starts
 * for a compressed file, where a line tells it to search them. A pattern of names, a kind of
 * file, a path to search are no program. None without that variable: its options are then
 * the ones of the line.
 */
export function namedForRipgrepPresented(environment: Environment, directory: string): PresentedStartedByItself {
	const given = environment.RIPGREP_CONFIG_PATH;
	if (given === undefined || given === "") return { named: [] };
	const file = path.resolve(directory, given);
	const found = readRegularFile(file, LARGEST_TEXT);
	// ripgrep goes on without a file that is not there.
	if ("missing" in found) return { named: [] };
	if ("problem" in found) return { unread: p("reason.rgConfigUnread", { file, detail: fileProblem(found) }) };
	const kept = names();
	const by = p("reason.rgConfigNames", { file });
	/** The line before is an option that takes its command from the next one. */
	let awaited = false;
	let compressed = false;
	for (const raw of found.text.split("\n")) {
		let start = 0;
		let end = raw.length;
		while (start < end && isBlankForRipgrep(raw[start])) start++;
		while (end > start && isBlankForRipgrep(raw[end - 1])) end--;
		const line = raw.slice(start, end);
		if (line === "" || line.startsWith("#")) continue;
		if (awaited) kept.add(line, by, true);
		awaited = COMMAND_OPTIONS_OF_RIPGREP.includes(line);
		for (const option of COMMAND_OPTIONS_OF_RIPGREP) if (line.startsWith(`${option}=`)) kept.add(line.slice(option.length + 1), by, true);
		// The long option, or its letter alone or among others behind one dash.
		if (line === "--search-zip" || (/^-[^-]/.test(line) && line.includes("z"))) compressed = true;
	}
	if (compressed) for (const word of DECOMPRESSION_PROGRAMS) kept.add(word, p("reason.rgCompressed", { file }));
	if (kept.over()) return { unread: p("reason.rgTooManyNames", { file, limit: MOST_NAMES }) };
	const unspelled = kept.unspelled();
	if (unspelled !== undefined) return { unread: cannotBeSpelled(unspelled) };
	return { named: kept.list() };
}

/**
 * The files that tell git, ripgrep and bash what to start by themselves, each as a path,
 * whether or not a file stands there: for git, every file it looks for besides a
 * repository's (`configurationFilesOfGit`) and every file one of them that is there
 * includes, whatever the condition of its section, as deep and as many as
 * `readConfigurationOfGitPresented` follows them; for ripgrep, the file of options its environment
 * names; for bash, the file its environment tells it to read before a line or a script
 * (`BASH_ENV`). A file that is not there is one of them: once it is made, the program reads
 * it. What a relative path names is read from each of `directories`, which is where a
 * program may be started; `gitIn` gives the git the PATH resolves in one of them, as the
 * kernel reaches it.
 */
export function configurationCandidates(environment: Environment, home: string, directories: readonly string[], gitIn: (directory: string) => string | undefined): { git: string[]; ripgrep: string[]; bash: string[] } {
	const git = new Set<string>();
	const ripgrep = new Set<string>();
	const bash = new Set<string>();
	for (const directory of directories) {
		const queue = configurationFilesOfGit(environment, home, gitIn(directory)).map((named) => ({ candidate: path.resolve(directory, named), level: 0 }));
		const listed = new Set<string>();
		let opened = 0;
		for (let at = 0; at < queue.length; at++) {
			const { candidate, level } = queue[at];
			// By the name of the empty device git is told to read no file.
			if (candidate === "/dev/null" || listed.has(candidate)) continue;
			listed.add(candidate);
			git.add(candidate);
			const there = readRegularFile(candidate, LARGEST_TEXT);
			// Past as many files as are read, what the rest names is unknown to the reader too, which then says so of every line.
			if (!("text" in there) || level >= DEEPEST_INCLUDE || ++opened > MOST_FILES) continue;
			// What git reads of the text up to the line it refuses, when it refuses one: a file named before that line is one git may come to read.
			for (const { name, value } of settingsAsGitReads(there.text).settings) {
				const included = includesAFile(name) && value !== undefined ? includedFile(value, candidate, home) : undefined;
				if (included !== undefined) queue.push({ candidate: included, level: level + 1 });
			}
		}
		const options = environment.RIPGREP_CONFIG_PATH;
		if (options !== undefined && options !== "") ripgrep.add(path.resolve(directory, options));
		for (const file of bashStartupFiles(environment, home, directory)) bash.add(file);
	}
	return { git: [...git], ripgrep: [...ripgrep], bash: [...bash] };
}

/** The level of a shell as bash reads it: a legal number, and none for a value that is no number. */
function shellLevelOf(value: string | undefined): number {
	const legal = value === undefined ? null : /^\s*[+-]?\d+\s*$/.exec(value);
	return legal === null ? 0 : Number(legal[0]);
}

/**
 * Whether bash reads the bashrc files before a line it is handed: where a connection started
 * it — `SSH_CLIENT` or `SSH2_CLIENT` in its environment, a name with no value included — and
 * the shell level it works out is below 2, which is the first bash of `ssh host bash -c`. The
 * level is the one bash read, one more; a level of 1000 or more is reset to 1.
 */
function readsItsBashrc(environment: Environment): boolean {
	if (environment.SSH_CLIENT === undefined && environment.SSH2_CLIENT === undefined) return false;
	const level = shellLevelOf(environment.SHLVL) + 1;
	return level < 2 || level >= 1000;
}

/**
 * The files bash reads before it runs a line handed with `-c`: the one `BASH_ENV` names, and,
 * where a connection started it and its level is below 2 (`readsItsBashrc`), the bashrc of the
 * system and the one of the home, with the files a dot command of those names in its text,
 * once. bash expands the value of `BASH_ENV` before it takes it for the name of a file: a
 * parameter, a command between backquotes, a backslash in front of one. What such a value
 * names is not worked out, and nothing is listed for it.
 */
function bashStartupFiles(environment: Environment, home: string, directory: string): string[] {
	const files: string[] = [];
	const script = environment.BASH_ENV;
	if (script !== undefined && script !== "" && !/[$`\\]/.test(script)) files.push(path.resolve(directory, script));
	if (!readsItsBashrc(environment)) return files;
	// bash is built to read one of the two names of the system's file, and reads only that one.
	let sourced = 0;
	for (const file of ["/etc/bashrc", "/etc/bash.bashrc", path.join(home, ".bashrc")]) {
		files.push(file);
		const found = readRegularFile(file, LARGEST_TEXT);
		if (!("text" in found)) continue;
		for (const word of givenToADotCommand(found.text)) {
			// A name without a slash is looked up in the PATH, which is no file of the home.
			if (word === "" || word.startsWith("-") || word.includes(NO_TEXT) || !word.includes("/")) continue;
			const target = includedFile(word, file, home);
			if (target === undefined) continue;
			files.push(target);
			if (++sourced >= MOST_SCRIPTS) break;
		}
	}
	return [...new Set(files)];
}

/** Existing readers keep their English data contract; the permission presentation uses their structured counterparts. */
export type Named = English<PresentedNamed>;
export type ScriptsOfGit = English<PresentedScriptsOfGit>;
export type StartedByItself = English<PresentedStartedByItself>;
export const readConfigurationOfGit = (...args: Parameters<typeof readConfigurationOfGitPresented>) => englishData(readConfigurationOfGitPresented(...args));
export const namedForGit = (...args: Parameters<typeof namedForGitPresented>) => englishData(namedForGitPresented(...args));
export const namedForRipgrep = (...args: Parameters<typeof namedForRipgrepPresented>) => englishData(namedForRipgrepPresented(...args));
export const readerForGit = (...args: Parameters<typeof readerForGitPresented>) => {
	const read = readerForGitPresented(...args);
	return (...given: Parameters<typeof read>) => englishData(read(...given));
};

function fileProblem(found: { problem: string; detail: string }): Value {
	if (found.problem === "not a regular file") return p("reason.fileNotRegular");
	if (found.problem === "held") return p("reason.fileHeld");
	if (found.problem === "too large") return p("reason.fileTooLarge", { limit: LARGEST_TEXT });
	return found.detail; // The operating system's own message is literal.
}
