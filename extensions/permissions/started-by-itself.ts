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
 * No key that names a program is listed here: every word of every value of a configuration
 * is taken for a name, but the values of the keys `INERT` (git-repository.ts) says run nothing
 * on a line that only reads. Of the environment, the variables read are the ones
 * `bash-analysis.ts` knows a program to run the value of. The only names written down are
 * the ones no value holds: the programs git starts for a signature when no key names one,
 * and the ones ripgrep starts for a compressed file. `test/started-by-itself.test.ts` holds
 * the reading of the configuration against `git config --list --show-origin`, and both lists
 * against the programs.
 */
import * as path from "node:path";
import { readRegularFile } from "../shared/regular-file.ts";
import { namesWhatAProgramRuns } from "./bash-analysis.ts";
import { INERT, withoutGitBlanks } from "./git-repository.ts";
import { ownAccount } from "./paths.ts";

/** The variables a program inherits. */
export type Environment = Readonly<Record<string, string | undefined>>;

/** A word a program may start a file by: a name the PATH resolves, or a path. */
export interface Named {
	word: string;
	/** What names it, as it is said to the user: the key and its file, the variable, or the program's own default. */
	by: string;
}

/** What a program starts by itself: the names read, or what could not be read, in which case any name may be one. */
export type StartedByItself = { named: Named[] } | { unread: string };

/** The programs git starts to check or to make a signature where no key of its configuration names one: OpenPGP, X.509, SSH. */
export const SIGNATURE_PROGRAMS: readonly string[] = ["gpg", "gpgsm", "ssh-keygen"];

/** The programs ripgrep starts to read a compressed file, each by its name, where its options tell it to search them. */
export const DECOMPRESSION_PROGRAMS: readonly string[] = ["gzip", "bzip2", "xz", "lz4", "brotli", "zstd", "uncompress"];

/** A configuration or a file of options larger than this is not one a person or a tool wrote. */
const LARGEST_TEXT = 1 << 20;
/** As many files as git follows from one to the next it includes. */
const DEEPEST_INCLUDE = 10;
/** More files of configuration than this are not read: what the rest names is then unknown. */
const MOST_FILES = 64;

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

/** A value of a configuration as git reads it: its quotes taken off, its escapes read, what follows a `#` or a `;` outside quotes left out. */
function asGitReads(raw: string): string {
	let value = "";
	let quoted = false;
	for (let index = 0; index < raw.length; index++) {
		const character = raw[index];
		if (character === "\\") {
			const next = raw[++index] ?? "";
			value += next === "n" ? "\n" : next === "t" ? "\t" : next === "b" ? "\b" : next;
		} else if (character === '"') quoted = !quoted;
		else if (!quoted && (character === "#" || character === ";")) break;
		else value += character;
	}
	// The blanks at its end are no part of it. Each character is looked at once.
	let end = value.length;
	while (end > 0 && (value[end - 1] === " " || value[end - 1] === "\t")) end--;
	return value.slice(0, end);
}

/** The header of a section as git writes it: a name, and a part between quotes. */
const HEADER = /^\[[ \t]*([A-Za-z0-9-]+)(?:[ \t]+"((?:[^"\\]|\\.)*)")?[ \t]*\][ \t]*(.*)$/;

/** What a line of a configuration gives: the key it sets, as far as it can be read, and the text of its value. */
interface Setting {
	/** The section in lower case; undefined where the header above the line cannot be read for certain. */
	section: string | undefined;
	subsection: string | undefined;
	/** The key in lower case; undefined for a line that is no `key = value` this reads for certain. */
	key: string | undefined;
	/** The value as the line writes it, or the whole line where it is not read as a setting. */
	value: string;
	/** For a line behind one that ends with a backslash: the setting it may be the rest of. */
	restOf?: Setting;
}

/**
 * The settings of a configuration text, line by line, read so that no value git reads is
 * left out: a line this cannot read as git does is given whole, with no key. A line behind
 * one that ends with a backslash may be the rest of its value: it is given that way, and the
 * section is unknown from a header that stands there until the next one.
 */
function settingsOf(text: string): Setting[] {
	const settings: Setting[] = [];
	let section: string | undefined;
	let subsection: string | undefined;
	let goesOn = false;
	for (const raw of text.split("\n")) {
		let line = withoutGitBlanks(raw);
		const continued = goesOn;
		goesOn = line.endsWith("\\");
		if (continued) {
			// The rest of a value, or a line of its own behind a comment: its words either way, and a header here is not one for certain.
			if (line.startsWith("[")) section = undefined;
			settings.push({ section: undefined, subsection: undefined, key: undefined, value: line, restOf: settings[settings.length - 1] });
			continue;
		}
		if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
		if (line.startsWith("[")) {
			const header = HEADER.exec(line);
			if (!header) {
				section = undefined;
				subsection = undefined;
				settings.push({ section, subsection, key: undefined, value: line });
				continue;
			}
			section = header[1].toLowerCase();
			subsection = header[2]?.replace(/\\(.)/g, "$1");
			line = header[3];
			if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
		}
		const setting = /^([A-Za-z][A-Za-z0-9-]*)[ \t]*(?:=[ \t]*(.*))?$/.exec(line);
		if (setting === null || section === undefined) settings.push({ section, subsection, key: undefined, value: line });
		else settings.push({ section, subsection, key: setting[1].toLowerCase(), value: setting[2] ?? "" });
	}
	return settings;
}

/** Whether a key is one `INERT` says runs nothing on a line that only reads. */
function isInert(section: string | undefined, key: string | undefined): boolean {
	if (section === undefined || key === undefined || !Object.hasOwn(INERT, section)) return false;
	const keys = INERT[section];
	return keys === "any" || keys.has(key);
}

/** Whether a setting names a file of configuration to read with this one, whatever the condition of its section. */
const includesAFile = (setting: Pick<Setting, "section" | "key">): boolean => (setting.section === "include" || setting.section === "includeif") && setting.key === "path";

/** A key as it is said to the user. */
const said = (setting: Setting): string => (setting.key === undefined || setting.section === undefined ? "a line" : [setting.section, ...(setting.subsection === undefined ? [] : [setting.subsection]), setting.key].join("."));

/** Whether git reads a variable of its environment as "yes": anything but what it reads as "no". A value it reads as neither ends git before it starts anything. */
const saysYes = (value: string | undefined): boolean => value !== undefined && !/^(?:|0+|false|no|off)$/i.test(value);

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
	for (const { key, value } of settingsOfTheEnvironment(environment)) {
		// By its own key, or among the words of the list. git takes no relative path from there.
		const included = includesAFile(keyOf(key)) ? [value] : key === undefined && /\binclude(?:if)?\./i.test(value) ? wordsAsBashCuts(value) : [];
		files.push(...included.filter((word) => path.isAbsolute(word) || word.startsWith("~")).flatMap((word) => includedFile(word, undefined, home) ?? []));
	}
	return [...new Set(files.filter((file) => file !== ""))];
}

/** The section and the key of a setting named in full (`section.subsection.key`), each in lower case; neither for a name that is not one. */
function keyOf(name: string | undefined): { section: string | undefined; key: string | undefined } {
	if (name === undefined || !name.includes(".")) return { section: undefined, key: undefined };
	return { section: name.slice(0, name.indexOf(".")).toLowerCase(), key: name.slice(name.lastIndexOf(".") + 1).toLowerCase() };
}

/** The file a configuration includes, as git finds it: under the home for `~/`, beside the file that includes it for a relative path. Undefined where git would put the home of a user this cannot name. */
function includedFile(named: string, from: string | undefined, home: string): string | undefined {
	if (named === "~" || named.startsWith("~/")) return path.join(home, named.slice(1));
	const other = /^~([^/]+)(\/.*)?$/.exec(named);
	if (other) {
		const own = ownAccount();
		return own !== undefined && other[1] === own.username ? `${own.homedir}${other[2] ?? ""}` : undefined;
	}
	if (path.isAbsolute(named)) return named;
	// git refuses a relative path that no file gives it.
	return from === undefined ? undefined : path.join(path.dirname(from), named);
}

/**
 * What a set of configuration files of git names: every word of every value whose key is not
 * inert, each with the key and the file that hold it, and the files read, the included ones
 * among them. A file is included whatever the condition of its section says: a superset.
 * `unread` when a file that is there cannot be read as a text, or when a file names one this
 * cannot follow: git may then be told to start any name.
 */
export function readConfigurationOfGit(files: readonly string[], home: string, directory: string): { named: Named[]; read: string[] } | { unread: string } {
	const named: Named[] = [];
	const read: string[] = [];
	const pending = files.map((file) => ({ file: path.resolve(directory, file), depth: 0 }));
	const seen = new Set<string>();
	while (pending.length > 0) {
		const { file, depth } = pending.shift() as { file: string; depth: number };
		// The empty device is how git is told to read no file.
		if (seen.has(file) || file === "/dev/null") continue;
		seen.add(file);
		const found = readRegularFile(file, LARGEST_TEXT);
		if ("missing" in found) continue;
		if ("problem" in found) return { unread: `${file}, a configuration git reads, cannot be read: ${found.detail}` };
		if (read.length >= MOST_FILES) return { unread: `the configuration of git includes more files than the ${MOST_FILES} that are read` };
		read.push(file);
		for (const setting of settingsOf(found.text)) {
			if (isInert(setting.section, setting.key)) continue;
			// A file to include, on its line or with its name on the line behind a backslash.
			const whole = setting.restOf === undefined ? setting : { ...setting.restOf, value: `${setting.restOf.value.replace(/\\$/, "")}${setting.value}` };
			if (includesAFile(whole) && depth < DEEPEST_INCLUDE) {
				const included = includedFile(asGitReads(whole.value), file, home);
				if (included === undefined) return { unread: `${file} includes ${whole.value}, a configuration this cannot find` };
				pending.push({ file: included, depth: depth + 1 });
			}
			const by = `which ${said(setting)} of ${file} names for git`;
			for (const word of wordsAsBashCuts(asGitReads(setting.value))) named.push({ word, by });
		}
	}
	return { named, read };
}

/** The settings git takes from its environment: numbered pairs of a key and a value, and a list of them in quotes. Each is given as a key and a value, or as a text where it cannot be cut. */
function settingsOfTheEnvironment(environment: Environment): { variable: string; key: string | undefined; value: string }[] {
	const settings: { variable: string; key: string | undefined; value: string }[] = [];
	const count = Number.parseInt(environment.GIT_CONFIG_COUNT ?? "", 10);
	for (let index = 0; Number.isFinite(count) && index < Math.min(count, 1 << 12); index++) {
		const value = environment[`GIT_CONFIG_VALUE_${index}`];
		if (value !== undefined) settings.push({ variable: `GIT_CONFIG_VALUE_${index}`, key: environment[`GIT_CONFIG_KEY_${index}`], value });
	}
	// Whatever this list holds, in the old form or the new: its words are read as they stand.
	const listed = environment.GIT_CONFIG_PARAMETERS;
	if (listed !== undefined && listed !== "") settings.push({ variable: "GIT_CONFIG_PARAMETERS", key: undefined, value: listed });
	return settings;
}

/**
 * The names git may start by itself, for a line run in `directory`: the programs it starts
 * for a signature, every word of every value of the configuration it reads besides the
 * repository's whose key is not inert, and every word of each variable of its environment
 * that names a program another one runs. `git` is the file the PATH resolves that name to,
 * as the kernel reaches it.
 */
export function namedForGit(environment: Environment, home: string, git: string | undefined, directory: string): StartedByItself {
	const named: Named[] = SIGNATURE_PROGRAMS.map((word) => ({ word, by: "git's own program for a signature" }));
	for (const { variable, key, value } of settingsOfTheEnvironment(environment)) {
		const { section, key: name } = keyOf(key);
		if (isInert(section, name)) continue;
		for (const word of wordsAsBashCuts(value)) named.push({ word, by: `which ${variable} of the environment names for git` });
	}
	const configured = readConfigurationOfGit(configurationFilesOfGit(environment, home, git), home, directory);
	if ("unread" in configured) return configured;
	named.push(...configured.named);
	for (const [variable, value] of Object.entries(environment)) {
		if (value === undefined || value === "" || !namesWhatAProgramRuns(variable)) continue;
		for (const word of wordsAsBashCuts(value)) named.push({ word, by: `which ${variable} of the environment names` });
	}
	return { named };
}

/**
 * The names ripgrep may start by itself, started in `directory`: every word of the file of
 * options its environment names (`RIPGREP_CONFIG_PATH`), which may tell it to hand each file
 * to a program, and the programs it starts for a compressed file, which that file may tell
 * it to search. None without that variable: its options are then the ones of the line.
 */
export function namedForRipgrep(environment: Environment, directory: string): StartedByItself {
	const given = environment.RIPGREP_CONFIG_PATH;
	if (given === undefined || given === "") return { named: [] };
	const file = path.resolve(directory, given);
	const found = readRegularFile(file, LARGEST_TEXT);
	// ripgrep goes on without a file that is not there.
	if ("missing" in found) return { named: [] };
	if ("problem" in found) return { unread: `${file}, the options RIPGREP_CONFIG_PATH gives rg, cannot be read: ${found.detail}` };
	const named: Named[] = [];
	for (const line of found.text.split("\n")) {
		if (line.trim() === "" || line.trim().startsWith("#")) continue;
		for (const word of wordsAsBashCuts(line)) named.push({ word, by: `which ${file}, the options RIPGREP_CONFIG_PATH gives rg, names` });
	}
	named.push(...DECOMPRESSION_PROGRAMS.map((word) => ({ word, by: `which rg starts for a compressed file, where ${file} tells it to search them` })));
	return { named };
}
