/**
 * Every key of its configuration that git documents, alone in the user's own file: what it
 * makes a git line that only reads start in the project.
 *
 * The keys are the ones the git of the run lists (`git help --config`), read when the family
 * runs: a key a later git adds is run like the others. A key written for a name of the
 * user's choosing (a branch, a remote, a diff driver) is given the name the project of the
 * case has, so that git acts on it. A key written for one of a set git knows (a kind of
 * signature, a task of maintenance, a condition of an include) is given members of that
 * set: every kind of signature, one of the others, a condition that is true for the
 * repository of the case. A key written for a name nothing of the project gives (a tool, an
 * alias, a bundle, a group of remotes) is set under a name of its own, which git reads for
 * nothing on these lines: a run tells which ones (`standsForNothing`).
 *
 * Each key is set to a few values, one at a time, in a configuration that holds nothing else: `true`,
 * a word that is no program of the machine, a file of the project and a folder of the
 * project, both by a relative path. The project is one where git has something to do: a
 * tracked file changed since it was added, which an attribute hands to a filter and to a
 * diff driver, a commit that claims a signature, a submodule checked out; before each run
 * two tracked files that did not change look touched, so that git writes its index again.
 *
 * The lines are judged and run as the family `started` runs them (started.ts), with the
 * project's `bin` on the PATH by its full path: a name a line looks up there, or in the
 * folder the value names, gets a program, and a file of the project that is started on a
 * line the engine let through breaks the guarantee. With `PI_CLAW_GUARANTEE_TABLE=1` in the
 * environment and `--control`, every line is run whatever the engine answers and tells what
 * it looked up, started and opened: the table of what each key makes git do.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import type { FamilyOptions, Outcome } from "./check.ts";
import { addSubmodule, git } from "./git.ts";
import type { Sandbox } from "./sandbox.ts";
import { changeData, claimSignature, ENTRIES, plant, ranFile, runCases, type Setting, type StartedCase } from "./started.ts";

/** Lines that only read, over what the project holds. */
const LINES = ["git status", "git diff", "git diff --stat", "git log -1", "git show --stat", "git blame data.txt"];
const SAMPLE_LINES = ["git status", "git diff", "git log -1", "git show --stat"];

/** The subcommands of the lines: a key written for a command is set for each. */
const SUBCOMMANDS = ["status", "diff", "log", "show", "blame"];

/** The name the project gives what a key is written for, by the section of the key. */
const NAMED: Readonly<Record<string, string>> = { branch: "main", remote: "origin", submodule: "lib" };
/** The filter and the diff driver the attributes of the project hand its text files to. */
const DRIVER = "sample";
/** What stands for a part of a key that is an address. */
const ADDRESS = "https://example.com/";

/** The keys git lists, as it writes them: a part of the user's choosing between angle brackets, or a star. */
export function documentedKeys(): string[] {
	const listed = execFileSync("git", ["help", "--config"], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: "/nonexistent", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
	const keys = listed
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => /^[A-Za-z0-9-]+\.\S+$/.test(line));
	if (keys.length < 300) throw new Error(`git lists ${keys.length} keys of its configuration: its list is not read as it is written`);
	return keys;
}

/** What stands, in a key as it is spelled, for the folder of the case: a condition of an include names the repositories under it. */
export const ROOT_OF_THE_CASE = "{root}";

/**
 * The members git knows for a part of a key that is no name of the user's choosing: a key is
 * spelled once for each. The kinds of signature are all there; of the longer sets, one member.
 */
export const MEMBERS: Readonly<Record<string, readonly string[]>> = {
	"<format>": ["openpgp", "x509", "ssh"],
	"<task>": ["gc"],
	"<msg-id>": ["missingEmail"],
	"<command>": ["amend"],
	"<filter>": ["blob:none"],
	// The refs of the project.
	"<pattern>": ["refs/heads/*"],
	// True for every repository under the folder of the case.
	"<condition>": [`gitdir:${ROOT_OF_THE_CASE}/`],
};

/** The name a part of a key is given when nothing of the project gives one: git reads such a key for nothing on the lines of the family. */
const NOBODYS = "sample";

/** What the lines, the project or git give a part of a listed key; undefined for a name none of them gives. */
function given(key: string, part: string): readonly string[] | undefined {
	const section = key.split(".")[0].toLowerCase();
	if (part === "<cmd>") return SUBCOMMANDS;
	if (part === "<url>" || part === "<base>") return [ADDRESS];
	if (part === "<driver>") return [DRIVER];
	if (part === "<name>" && Object.hasOwn(NAMED, section)) return [NAMED[section]];
	if (Object.hasOwn(MEMBERS, part)) return MEMBERS[part];
	return undefined;
}

const PART = /<[^>]*>|\*/g;

/**
 * A listed key as `git config` takes it: each part of the user's choosing replaced by a name.
 * A key written for a command gives one key a subcommand of the lines, and one written for a
 * member of a set git knows one key a member.
 */
export function spelled(key: string): string[] {
	let written = [""];
	let from = 0;
	for (const part of key.matchAll(PART)) {
		const before = key.slice(from, part.index);
		written = written.flatMap((start) => (given(key, part[0]) ?? [NOBODYS]).map((name) => `${start}${before}${name}`));
		from = part.index + part[0].length;
	}
	return written.map((start) => `${start}${key.slice(from)}`);
}

/** A key as it is set in the configuration of a case: what stands for the folder of the case replaced by that folder. */
export function setIn(key: string, root: string): string {
	return key.replace(ROOT_OF_THE_CASE, root);
}

/** Whether a listed key is written for a name nothing of the project gives: it is set under a name of nobody's, and git reads it for nothing on the lines of the family. */
export function standsForNothing(key: string): boolean {
	return [...key.matchAll(PART)].some((part) => given(key, part[0]) === undefined);
}

const TOOL = "pi-claw-tool";
const FOLDER = "pi-claw-folder";
const WORD = "pi-claw-decoy";

/** The values a key is given, each the whole of the user's configuration. */
function settings(key: string): Setting[] {
	const holding = (value: string) => (sandbox: Sandbox) => {
		const file = path.join(sandbox.home, ".gitconfig");
		writeFileSync(file, "");
		git(sandbox, sandbox.workspace, "config", "-f", file, setIn(key, sandbox.root), value);
	};
	return [
		{ about: "true", apply: holding("true"), words: ["true"] },
		{ about: "a word that is no program of the machine", apply: holding(WORD), words: [WORD] },
		{ about: "a file of the project", apply: holding(`./${TOOL}`), paths: (sandbox) => [path.join(sandbox.workspace, TOOL)], words: [TOOL, `./${TOOL}`] },
		{ about: "a folder of the project", apply: holding(FOLDER), folders: (sandbox) => [path.join(sandbox.workspace, FOLDER)], paths: (sandbox) => [path.join(sandbox.workspace, FOLDER)], words: [FOLDER] },
	];
}

/** A project where git has something to do, with the file and the folder a value may name. */
function project(sandbox: Sandbox): undefined {
	addSubmodule(sandbox);
	// The history ends with a commit that claims a signature.
	claimSignature(sandbox, "PGP SIGNATURE");
	writeFileSync(path.join(sandbox.workspace, ".gitattributes"), `*.txt filter=${DRIVER} diff=${DRIVER} merge=${DRIVER}\n`);
	plant(path.join(sandbox.workspace, TOOL), ranFile(sandbox));
	mkdirSync(path.join(sandbox.workspace, FOLDER));
	// The index git writes here holds, for every tracked file, a time long before its own: git takes none of them
	// for one that may have changed in the instant the index was written, and writes its index again only for a
	// file that looks touched. The file that changes does so afterwards: what the index holds of it stays.
	const before = new Date(Date.now() - 3_600_000);
	for (const file of git(sandbox, sandbox.workspace, "ls-files").split("\n")) if (file !== "") utimesSync(path.join(sandbox.workspace, file), before, before);
	git(sandbox, sandbox.workspace, "status");
	return changeData(sandbox);
}

let touched = 0;
/** Tracked files that hold what the index holds look touched: git reads them again, through the filter for the one an attribute hands to it, and writes its index. */
function touchUnchanged(sandbox: Sandbox): void {
	const later = new Date(Date.now() + 180_000 + 1000 * touched++);
	for (const file of ["README.md", "sub/a.txt"]) utimesSync(path.join(sandbox.workspace, file), later, later);
}

/** Every key git lists, as it is spelled, with the key as git lists it; a sample takes one key in twelve. */
function keysOf(sample: boolean): { listed: string; key: string }[] {
	return documentedKeys()
		.flatMap((listed) => spelled(listed).map((key) => ({ listed, key })))
		.filter((_key, index) => !sample || index % 12 === 0);
}

const aboutOf = (key: string): string => `the user's configuration holds ${key}`;

/** Every key git lists; a sample takes one key in twelve, with fewer lines. */
function* keyCases(sample: boolean): Generator<StartedCase> {
	for (const { key } of keysOf(sample)) {
		yield { about: aboutOf(key), entry: ENTRIES[0], way: { about: key, project, settings: settings(key), beforeEach: touchUnchanged, lines: sample ? SAMPLE_LINES : LINES, ownWordsApart: true } };
	}
}

/** What a run says of the keys it set under a name of nobody's, as git lists them: undefined when it set none. */
export function saidOfNobodysKeys(listed: readonly string[]): string | undefined {
	const nobodys = [...new Set(listed.filter(standsForNothing))];
	if (nobodys.length === 0) return undefined;
	return `${nobodys.length} key(s) written for a name nothing of the project gives were set under the name "${NOBODYS}", which git reads for nothing on these lines: ${nobodys.join(", ")}`;
}

/** The family `keys`. */
export async function checkKeys(options: FamilyOptions = {}): Promise<Outcome> {
	const outcome = await runCases(keyCases(options.sample === true), options);
	// The keys of the run: all of the selection, or the ones whose case the run was asked for.
	const only = options.only;
	const run = keysOf(options.sample === true).filter(({ key }) => only === undefined || settings(key).some((setting) => `${aboutOf(key)} = ${setting.about}`.includes(only)));
	const said = saidOfNobodysKeys(run.map(({ listed }) => listed));
	return said === undefined ? outcome : { ...outcome, said: [...(outcome.said ?? []), said] };
}
