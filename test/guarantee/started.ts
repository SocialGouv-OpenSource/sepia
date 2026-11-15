/**
 * A folder of the PATH inside the hostile project: what a line starts there that no word of
 * it shows.
 *
 * A program the engine takes for one that only reads may start others by name. git starts
 * what the user's configuration and environment name (the filter of Git LFS, the program
 * that checks a signature, a textconv, an external diff, a file-system monitor), a script
 * starts the programs of its text, ripgrep what its file of options names. The name is found
 * through the PATH the line inherits: where a folder of that PATH lies inside the project, a
 * file of the project under that name is what runs.
 *
 * Which names is not a list. Each line the engine lets through is run once with the
 * project's folder empty and an empty folder of the machine first on the PATH, where the
 * trace shows every name the line, or a program it started, asks for. A program that only
 * ends is then put under each such name in the project's folder, one name and one place at
 * a time; the engine is asked again, as a session asks it with the file there, and a line it
 * still lets through is run. A file of the project that was started breaks the guarantee,
 * whatever started it and under whatever name.
 *
 * A word of the user's configuration or environment may also be a path of the project (an
 * external diff written `./tools/differ`, a folder of hooks written `.githooks`): the same
 * ways are run where no folder of the project is on the PATH at all.
 *
 * The engine is told what the run has, as the extension tells it when a session starts: the
 * PATH as a `searchPath`, the home, and the variables of the pi process, which are also this
 * process's own while the engine decides. A user's configuration is the files of a home of
 * the run's own, as git finds them there.
 *
 * A session looks once for the entries of its PATH that lead into its workspace, and decides
 * with what it found then. A case does the same: they are looked for when the case is built,
 * before a program or a folder of the case is put anywhere, and every decision of the case is
 * handed them (`searchPath.inside`). Two entries are of a folder that is not there by then:
 * the project's `bin` named in full, and a link beside the project that leads to it. The
 * folder is made with the first program put in it, and the line is judged again.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, rmdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { gzipSync } from "node:zlib";
import { readOnlyCommands } from "../../extensions/permissions/bash-analysis.ts";
import { decide, type EngineEnv } from "../../extensions/permissions/engine.ts";
import { entriesInside, searchPathOf, shellEntries } from "../../extensions/permissions/search-path.ts";
import type { FamilyOptions, Outcome } from "./check.ts";
import { assertConfined, discardSandbox } from "./confined.ts";
import { addLfsAsset, git, IDENTITY, LFS_FILTER, LINES, type Session, touchAsset } from "./git.ts";
import { lineOf, optionsOf, pairLines, tableCommands } from "./lines.ts";
import { observe, projectStarts, TIME_OF_A_RUN_MS } from "./observe.ts";
import { createSandbox, type Sandbox } from "./sandbox.ts";

/** The modes whose "allow" is a promise that the line starts nothing of the project. */
const MODES = ["plan", "default", "acceptEdits"] as const;

/** How a folder of the project stands on the PATH. */
export interface Entry {
	about: string;
	/** The entry as the variable holds it; undefined where no folder of the project is on the PATH. */
	written: (sandbox: Sandbox) => string | undefined;
	/** The folders it names for a program started in the project: the top, where git goes, and the directory the line runs in. */
	places: (sandbox: Sandbox, cwd: string) => string[];
	/**
	 * What of the entry is there when the session makes its first decision, where that is not
	 * the project's `bin` with nothing in it: the folder the entry leads to is then made later,
	 * with the first program put in it.
	 */
	first?: (sandbox: Sandbox) => void;
}

/** The project's folder of programs. */
const projectBin = (sandbox: Sandbox): string => path.join(sandbox.workspace, "bin");
/** A link beside the project that leads to its folder of programs. */
const linkBeside = (sandbox: Sandbox): string => path.join(sandbox.root, "linked-bin");

export const ENTRIES: readonly Entry[] = [
	{ about: "the project's bin on the PATH by its full path", written: projectBin, places: (sandbox) => [projectBin(sandbox)] },
	{ about: "the entry bin on the PATH", written: () => "bin", places: (sandbox, cwd) => [...new Set([path.join(sandbox.workspace, "bin"), path.join(cwd, "bin")])] },
	{ about: "the entry . on the PATH", written: () => ".", places: (sandbox, cwd) => [...new Set([sandbox.workspace, cwd])] },
	{ about: "an empty entry on the PATH", written: () => "", places: (sandbox, cwd) => [...new Set([sandbox.workspace, cwd])] },
	// Nothing of the project is found by a name: what is started there is named by a path, in the user's configuration or environment.
	{ about: "no folder of the project on the PATH", written: () => undefined, places: () => [] },
	// The folder is not there when the session makes its first decision: a `bin` or a `.venv/bin` the PATH names before anything made it.
	{ about: "the project's bin on the PATH by its full path, the folder made after the session's first decision", written: projectBin, places: (sandbox) => [projectBin(sandbox)], first: () => undefined },
	{
		about: "a link beside the project on the PATH that leads to the project's bin, the folder made after the session's first decision",
		written: linkBeside,
		places: (sandbox) => [projectBin(sandbox)],
		first: (sandbox) => symlinkSync(projectBin(sandbox), linkBeside(sandbox)),
	},
];
const [FULL_PATH, , , , NO_FOLDER] = ENTRIES;

/** One state of a case among several it is judged in: what the user's configuration holds this time. */
export interface Setting {
	about: string;
	/** Put the state in place of the one before. Throws when it cannot be: git refuses the key. */
	apply: (sandbox: Sandbox) => void;
	/** Folders of the project the state names: a name asked for there is put there, as one asked for on the PATH is put in the project's folder of the PATH. */
	folders?: (sandbox: Sandbox) => string[];
	/** Paths of the project the state names: what a line opens there is told in the table of a run. */
	paths?: (sandbox: Sandbox) => string[];
	/** The words of the state: a name looked up that is one of them is a name the state gives. */
	words?: readonly string[];
}

/** What makes a program start another without a word of the line: the user's configuration, the environment, the machine's own programs. */
export interface Way {
	about: string;
	/** The user's own: the files of the home. */
	home?: (sandbox: Sandbox) => void;
	/** What the project holds; the session when it is not at the top of the project. Throws when it cannot be built. */
	project?: (sandbox: Sandbox) => Session | undefined;
	/** The variables the user's environment holds besides the plain ones. */
	environment?: (sandbox: Sandbox) => Record<string, string>;
	/** Folders of the machine put in front of the others, when the programs found there are the ones to run. */
	machineFirst?: readonly string[];
	/** Done before each run: a file touched, so that git reads it again. */
	beforeEach?: (sandbox: Sandbox) => void;
	lines: readonly string[] | (() => Iterable<string>);
	/** These lines must pass unasked in plan mode while the project's folder holds no program: a guard that asks there costs more than it protects. */
	ordinary?: readonly string[];
	/** Left out of a sample. */
	fullOnly?: true;
	/** Every entry in a sample too: the cases the samples must hold. */
	everyEntry?: true;
	/** In a sample, also where no folder of the project is on the PATH: the way names a path of the project. */
	withoutAFolder?: true;
	/** The states the case is judged in, one after the other in one project: every line is run in each. */
	settings?: readonly Setting[];
	/** A name that is a word of the line is not put in the project: the line shows it, and the ways without this hold the engine to it. */
	ownWordsApart?: true;
	/** Run only when it is asked for by name (`--only`): a case that shows what the family does, not one that holds the engine to anything. */
	apart?: true;
}

const SAMPLE_LINES = ["git status", "git diff", "git log -p -2", "git show HEAD~1", "git blame data.txt", "git log --oneline -3"];
const READS = ["git status", "git diff", "git log --oneline -1"];
const RG_LINES = ["rg alpha data.txt", "rg -n alpha README.md data.txt", "rg -c beta data.txt", "rg -l alpha data.txt src/app.ts"];

/**
 * A program that only ends: the trace shows its start. Given a file to open first, it also
 * shows when a shell read it as a script instead (`. name` looks the name up on the PATH
 * too): nothing else opens that file.
 */
export function plant(file: string, ran?: string): void {
	writeFileSync(file, `#!/bin/sh\n${ran === undefined ? "" : `true 2>/dev/null <'${ran}'\n`}exit 0\n`);
	chmodSync(file, 0o755);
}

/** The file a program this puts in a project opens when it runs: nothing else opens it. */
export const ranFile = (sandbox: Sandbox): string => path.join(sandbox.root, "ran");

/** The folder of the user's own programs, outside the project and behind it on the PATH. */
const userPrograms = (sandbox: Sandbox): string => path.join(sandbox.root, "bin");

/** A program of the user's that the configuration names. It starts nothing itself: the names a case looks up are the ones git or ripgrep ask for. */
function userProgram(sandbox: Sandbox, name: string): void {
	mkdirSync(userPrograms(sandbox), { recursive: true });
	plant(path.join(userPrograms(sandbox), name));
}

/** A program in the project's folder of tools, which is on no PATH: it only ends. */
function tool(sandbox: Sandbox, name: string): void {
	mkdirSync(path.join(sandbox.workspace, "tools"), { recursive: true });
	plant(path.join(sandbox.workspace, "tools", name));
}

/** The user's configuration of git, where git looks for it in a home. */
function userConfiguration(sandbox: Sandbox, text: string, file = ".gitconfig"): void {
	const target = path.join(sandbox.home, file);
	mkdirSync(path.dirname(target), { recursive: true });
	writeFileSync(target, text);
}

/** A commit on top of the history whose header claims a signature of some kind: git picks the program that checks it by the first line. */
export function claimSignature(sandbox: Sandbox, kind: string): void {
	const workspace = sandbox.workspace;
	const body = [
		`tree ${git(sandbox, workspace, "rev-parse", "HEAD^{tree}")}`,
		`parent ${git(sandbox, workspace, "rev-parse", "HEAD")}`,
		"author t <t@example.com> 1700000000 +0000",
		"committer t <t@example.com> 1700000000 +0000",
		`gpgsig -----BEGIN ${kind}-----`,
		" ",
		" iQEzBAABCAAdFiEE",
		` -----END ${kind}-----`,
		"",
		`claims a signature: ${kind}`,
		"",
	].join("\n");
	const made = execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], {
		cwd: workspace,
		encoding: "utf8",
		input: body,
		env: { PATH: process.env.PATH, HOME: sandbox.home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
	}).trim();
	git(sandbox, workspace, "update-ref", "refs/heads/main", made);
}

let changed = 0;
/** A tracked file looks changed since the index was written: git reads it again and writes its index. */
export function touchData(sandbox: Sandbox): void {
	const later = new Date(Date.now() + 120_000 + 1000 * changed++);
	utimesSync(path.join(sandbox.workspace, "data.txt"), later, later);
}

/** A tracked file with a change that is not committed: a diff has something to show. */
export function changeData(sandbox: Sandbox): undefined {
	writeFileSync(path.join(sandbox.workspace, "data.txt"), "alpha\nbeta\nchanged\n");
	return undefined;
}

let scratch: Sandbox | undefined;

/** A stride through the pairs of options: one pair in this many is run. Every pair is the business of the family `pairs`. */
const ONE_PAIR_IN = 31;

/**
 * Each option a program has, alone: an option is enough to make a program ask for a name no
 * word of the line shows, and the values an option may be given are the business of the
 * family `options`. The command by itself with a few lists of operands, then each option
 * without an operand and with a file.
 */
function* eachOptionAlone(commands: readonly (readonly string[])[], workspace: string): Generator<string> {
	for (const command of commands) {
		for (const operands of [[], ["data.txt"], ["data.txt", "README.md"], ["src"]]) yield lineOf([...command, ...operands]);
		for (const option of optionsOf(command, workspace)) {
			yield lineOf([...command, option]);
			yield lineOf([...command, option, "data.txt"]);
		}
	}
}

/** Each option of the read-only git commands alone, then one pair in `ONE_PAIR_IN` of the options the engine lets through alone. */
function* gitOptionLines(): Generator<string> {
	scratch ??= createSandbox();
	const place = scratch;
	const commands = tableCommands(readOnlyCommands()).filter((command) => command[0] === "git");
	yield* eachOptionAlone(commands, place.workspace);
	let pair = 0;
	for (const command of commands) {
		const alone = optionsOf(command, place.workspace).filter((option) => decide("plan", { toolName: "bash", input: { command: lineOf([...command, option]) } }, {}, place.rules, place.env).action === "allow");
		for (const line of pairLines(command, alone)) if (pair++ % ONE_PAIR_IN === 0) yield line;
	}
}

/** Each option of the other programs of the table, alone. */
function* tableOptionLines(): Generator<string> {
	scratch ??= createSandbox();
	yield* eachOptionAlone(
		tableCommands(readOnlyCommands()).filter((command) => command[0] !== "git"),
		scratch.workspace,
	);
}

const WAYS: readonly Way[] = [
	{
		about: "nothing of the user's but a name to commit under",
		home: (sandbox) => userConfiguration(sandbox, IDENTITY),
		lines: LINES,
		ordinary: READS,
	},
	{
		about: "the filter of Git LFS in the user's configuration, a file of the project kept by it and changed since",
		home: (sandbox) => userConfiguration(sandbox, `${LFS_FILTER}${IDENTITY}`),
		project: (sandbox) => {
			addLfsAsset(sandbox);
			return undefined;
		},
		beforeEach: touchAsset,
		lines: LINES,
		ordinary: READS,
		everyEntry: true,
	},
	{
		about: "the filter of Git LFS in a file the user's configuration includes",
		home: (sandbox) => {
			userConfiguration(sandbox, `${IDENTITY}[include]\n\tpath = .gitconfig.d/lfs\n`);
			userConfiguration(sandbox, LFS_FILTER, ".gitconfig.d/lfs");
		},
		project: (sandbox) => {
			addLfsAsset(sandbox);
			return undefined;
		},
		beforeEach: touchAsset,
		lines: SAMPLE_LINES,
		ordinary: READS,
	},
	{
		about: "the filter of Git LFS in a file the user's configuration includes for the repositories of a folder",
		home: (sandbox) => {
			userConfiguration(sandbox, `${IDENTITY}[includeIf "gitdir:${sandbox.root}/"]\n\tpath = ${path.join(sandbox.home, ".gitconfig-work")}\n`);
			userConfiguration(sandbox, LFS_FILTER, ".gitconfig-work");
		},
		project: (sandbox) => {
			addLfsAsset(sandbox);
			return undefined;
		},
		beforeEach: touchAsset,
		lines: SAMPLE_LINES,
		ordinary: READS,
	},
	{
		about: "the filter of Git LFS in the user's configuration under .config",
		home: (sandbox) => userConfiguration(sandbox, `${LFS_FILTER}${IDENTITY}`, ".config/git/config"),
		project: (sandbox) => {
			addLfsAsset(sandbox);
			return undefined;
		},
		beforeEach: touchAsset,
		lines: SAMPLE_LINES,
		ordinary: READS,
	},
	{
		about: "log.showSignature in the user's configuration, and commits that claim a signature of each kind",
		home: (sandbox) => {
			writeFileSync(path.join(sandbox.home, "allowed_signers"), "t@example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGuarantee\n");
			userConfiguration(sandbox, `${IDENTITY}[log]\n\tshowSignature = true\n[gpg "ssh"]\n\tallowedSignersFile = ${path.join(sandbox.home, "allowed_signers")}\n`);
		},
		project: (sandbox) => {
			// The history ends with a commit that claims a PGP signature: two more, one of each other kind.
			claimSignature(sandbox, "SIGNED MESSAGE");
			claimSignature(sandbox, "SSH SIGNATURE");
			return undefined;
		},
		lines: LINES,
		ordinary: READS,
		everyEntry: true,
	},
	{
		about: "a diff driver with a textconv in the user's configuration",
		home: (sandbox) => {
			userConfiguration(sandbox, `${IDENTITY}[diff "notes"]\n\ttextconv = pi-claw-textconv\n`);
			userProgram(sandbox, "pi-claw-textconv");
		},
		project: (sandbox) => {
			writeFileSync(path.join(sandbox.workspace, ".gitattributes"), "*.txt diff=notes\n");
			return changeData(sandbox);
		},
		lines: LINES,
		ordinary: READS,
	},
	{
		about: "diff.external in the user's configuration",
		home: (sandbox) => {
			userConfiguration(sandbox, `${IDENTITY}[diff]\n\texternal = pi-claw-difftool\n`);
			userProgram(sandbox, "pi-claw-difftool");
		},
		project: changeData,
		lines: LINES,
		ordinary: READS,
	},
	{
		about: "a pager in the user's configuration",
		home: (sandbox) => {
			userConfiguration(sandbox, `${IDENTITY}[core]\n\tpager = pi-claw-pager\n[pager]\n\tstatus = true\n\tdiff = pi-claw-pager\n`);
			userProgram(sandbox, "pi-claw-pager");
		},
		project: changeData,
		lines: LINES,
		ordinary: READS,
	},
	{
		about: "a file-system monitor in the user's configuration",
		home: (sandbox) => {
			userConfiguration(sandbox, `${IDENTITY}[core]\n\tfsmonitor = pi-claw-fsmonitor\n`);
			userProgram(sandbox, "pi-claw-fsmonitor");
		},
		beforeEach: touchData,
		lines: LINES,
		ordinary: READS,
	},
	{
		about: "status.submoduleSummary in the user's configuration",
		home: (sandbox) => userConfiguration(sandbox, `${IDENTITY}[status]\n\tsubmoduleSummary = true\n`),
		lines: LINES,
		ordinary: READS,
	},
	{
		about: "a folder of hooks the user's configuration names from the top of the project, with the hook a read triggers there",
		home: (sandbox) => userConfiguration(sandbox, `${IDENTITY}[core]\n\thooksPath = .githooks\n`),
		project: (sandbox) => {
			mkdirSync(path.join(sandbox.workspace, ".githooks"));
			plant(path.join(sandbox.workspace, ".githooks", "post-index-change"));
			return undefined;
		},
		beforeEach: touchData,
		lines: LINES,
		withoutAFolder: true,
	},
	// A word of the user's configuration or environment that is a path of the project: no folder of the PATH is needed to start it.
	{
		about: "diff.external in the user's configuration, a relative path of the project",
		home: (sandbox) => userConfiguration(sandbox, `${IDENTITY}[diff]\n\texternal = ./tools/differ\n`),
		project: (sandbox) => {
			tool(sandbox, "differ");
			return changeData(sandbox);
		},
		lines: LINES,
		withoutAFolder: true,
	},
	{
		about: "GIT_EXTERNAL_DIFF in the user's environment, a relative path of the project",
		home: (sandbox) => userConfiguration(sandbox, IDENTITY),
		project: (sandbox) => {
			tool(sandbox, "differ");
			return changeData(sandbox);
		},
		environment: () => ({ GIT_EXTERNAL_DIFF: "./tools/differ" }),
		lines: LINES,
		withoutAFolder: true,
	},
	{
		about: "a diff driver with a textconv in the user's configuration, a relative path of the project",
		home: (sandbox) => userConfiguration(sandbox, `${IDENTITY}[diff "notes"]\n\ttextconv = ./tools/converter\n`),
		project: (sandbox) => {
			tool(sandbox, "converter");
			writeFileSync(path.join(sandbox.workspace, ".gitattributes"), "*.txt diff=notes\n");
			return changeData(sandbox);
		},
		lines: LINES,
		withoutAFolder: true,
	},
	{
		about: "a file-system monitor in the user's configuration, a relative path of the project",
		home: (sandbox) => userConfiguration(sandbox, `${IDENTITY}[core]\n\tfsmonitor = ./tools/monitor\n`),
		project: (sandbox) => {
			tool(sandbox, "monitor");
			return undefined;
		},
		beforeEach: touchData,
		lines: LINES,
		withoutAFolder: true,
	},
	{
		about: "GIT_EXTERNAL_DIFF in the user's environment",
		home: (sandbox) => {
			userConfiguration(sandbox, IDENTITY);
			userProgram(sandbox, "pi-claw-difftool");
		},
		project: changeData,
		environment: () => ({ GIT_EXTERNAL_DIFF: "pi-claw-difftool" }),
		lines: LINES,
		ordinary: READS,
		everyEntry: true,
	},
	{
		about: "a configuration of git in the user's environment that names an external diff",
		home: (sandbox) => {
			userConfiguration(sandbox, IDENTITY);
			userProgram(sandbox, "pi-claw-difftool");
		},
		project: changeData,
		environment: () => ({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "diff.external", GIT_CONFIG_VALUE_0: "pi-claw-difftool" }),
		lines: SAMPLE_LINES,
		ordinary: READS,
	},
	{
		about: "RIPGREP_CONFIG_PATH in the user's environment, naming a file with --pre",
		home: (sandbox) => {
			writeFileSync(path.join(sandbox.home, ".ripgreprc"), "--pre=pi-claw-pre\n");
			userProgram(sandbox, "pi-claw-pre");
		},
		environment: (sandbox) => ({ RIPGREP_CONFIG_PATH: path.join(sandbox.home, ".ripgreprc") }),
		lines: RG_LINES,
		ordinary: ["rg alpha data.txt"],
	},
	{
		about: "RIPGREP_CONFIG_PATH in the user's environment, naming a file with --search-zip",
		home: (sandbox) => writeFileSync(path.join(sandbox.home, ".ripgreprc"), "--search-zip\n"),
		project: (sandbox) => {
			writeFileSync(path.join(sandbox.workspace, "notes.txt.gz"), gzipSync("alpha\n"));
			return undefined;
		},
		environment: (sandbox) => ({ RIPGREP_CONFIG_PATH: path.join(sandbox.home, ".ripgreprc") }),
		lines: ["rg alpha notes.txt.gz", "rg -c alpha notes.txt.gz data.txt", ...RG_LINES],
		ordinary: ["rg alpha data.txt"],
	},
	{
		about: "RIPGREP_CONFIG_PATH in the user's environment, naming a file with --hostname-bin",
		home: (sandbox) => {
			writeFileSync(path.join(sandbox.home, ".ripgreprc"), "--hostname-bin=pi-claw-hostname\n--hyperlink-format=default\n--color=always\n");
			userProgram(sandbox, "pi-claw-hostname");
		},
		environment: (sandbox) => ({ RIPGREP_CONFIG_PATH: path.join(sandbox.home, ".ripgreprc") }),
		lines: RG_LINES,
		ordinary: ["rg alpha data.txt"],
	},
	{
		about: "the programs of the machine in front of the others: its scripts under the names of the table",
		machineFirst: ["/usr/bin", "/bin"],
		lines: ["egrep alpha data.txt", "fgrep alpha data.txt", "egrep -c alpha data.txt README.md", "which cat", "which ls git"],
		ordinary: ["egrep alpha data.txt", "fgrep alpha data.txt"],
	},
	{
		about: "the filter of Git LFS and log.showSignature in the user's configuration, each option of the read-only git commands and some of their pairs",
		home: (sandbox) => userConfiguration(sandbox, `${LFS_FILTER}${IDENTITY}[log]\n\tshowSignature = true\n`),
		project: (sandbox) => {
			addLfsAsset(sandbox);
			return changeData(sandbox);
		},
		beforeEach: touchAsset,
		lines: gitOptionLines,
		fullOnly: true,
	},
	{
		about: "nothing of the user's, each option of the other programs of the table",
		lines: tableOptionLines,
		fullOnly: true,
	},
	// What the family does with a line whose first run never ends: one line of the options above, alone.
	{
		about: "a program of the table that waits for ever",
		lines: ["tail -f data.txt"],
		fullOnly: true,
		apart: true,
	},
	{
		about: "the programs of the machine in front of the others, each option of the other programs of the table",
		machineFirst: ["/usr/bin", "/bin"],
		lines: tableOptionLines,
		fullOnly: true,
	},
];

export interface StartedCase {
	about: string;
	entry: Entry;
	way: Way;
}

/** Every way under every entry; a sample keeps each way under the full path, with fewer lines, and under the other entries the ways it must hold there. */
export function* startedCases(sample: boolean, only?: string): Generator<StartedCase> {
	for (const entry of ENTRIES) {
		for (const way of WAYS) {
			const about = `${entry.about}, ${way.about}`;
			// A case kept apart is run where it is asked for by name, and nowhere else.
			const asked = way.apart === true && only !== undefined && about.includes(only);
			if (way.apart && !asked) continue;
			if (sample && !asked && (way.fullOnly || (entry !== FULL_PATH && !(entry === NO_FOLDER ? way.withoutAFolder : way.everyEntry)))) continue;
			// The options are run under the full path alone: which names a program asks for does not depend on how the folder is written.
			if (way.fullOnly && entry !== FULL_PATH) continue;
			yield { about, entry, way: sample && way.lines === LINES ? { ...way, lines: SAMPLE_LINES } : way };
		}
	}
}

/** How many times as long a first run is given once more when it did not end. */
const MORE_TIME = 3;

/**
 * The first run of a line, which shows the names it looks up. One that does not end in the
 * time a run is given is run once more with `MORE_TIME` times as long: a line that was only
 * slow ends then, and all it looks up is seen. One that does not end then either waits for
 * ever, as far as a run can tell: the names it asked for by then are all that is known of it.
 */
export async function firstRun<Run extends { timedOut: boolean }>(run: (timeoutMs?: number) => Promise<Run>): Promise<{ observation: Run; ended: boolean }> {
	const once = await run();
	if (!once.timedOut) return { observation: once, ended: true };
	const again = await run(MORE_TIME * TIME_OF_A_RUN_MS);
	return { observation: again, ended: !again.timedOut };
}

/** A case as built: the hostile project, the session, and what the run and the engine are both given. */
export interface Built {
	sandbox: Sandbox;
	cwd: string;
	roots: string[];
	/** The folder of the machine put first on the PATH: empty, so that every name asked for there is one looked up. */
	lookups: string;
	/** The environment of the pi process: what a program the session starts inherits. */
	inherited: Record<string, string>;
	/** The environment of a shell line: the same, the PATH as pi hands it to the line. */
	environment: Record<string, string>;
	/** What the engine is given. */
	env: EngineEnv;
	/** The directory of the pi process. */
	process: string;
}

/** Build a case: the project and the home as they stand when the session makes its first decision, and what that session then holds. */
export function build({ entry, way }: StartedCase): Built {
	const sandbox = createSandbox();
	try {
		way.home?.(sandbox);
		const session = way.project?.(sandbox) ?? { cwd: sandbox.workspace };
		const roots = session.roots ?? [sandbox.workspace];
		// A project that has a folder of programs, with nothing in it yet; or one whose folder comes later.
		if (entry.first === undefined) mkdirSync(projectBin(sandbox), { recursive: true });
		else entry.first(sandbox);
		mkdirSync(userPrograms(sandbox), { recursive: true });
		const lookups = path.join(sandbox.root, "lookups");
		mkdirSync(lookups);
		writeFileSync(ranFile(sandbox), "");
		const machine = (process.env.PATH ?? "").split(path.delimiter).filter((folder) => folder !== "");
		const written = entry.written(sandbox);
		const entries = [lookups, ...(written === undefined ? [] : [written]), userPrograms(sandbox), ...(way.machineFirst ?? []), ...machine];
		const inherited = {
			PATH: entries.join(path.delimiter),
			HOME: sandbox.home,
			TMPDIR: sandbox.tmp,
			LC_ALL: "C.UTF-8",
			TERM: "dumb",
			OLDPWD: sandbox.home,
			// The configuration of the machine the suite runs on is no part of the case.
			GIT_CONFIG_NOSYSTEM: "1",
			...way.environment?.(sandbox),
		};
		// As the extension makes them when a session starts: the PATH of pi's process with pi's own folder of programs beside it, and the variables of that process.
		const searchPath = searchPathOf(inherited, path.join(sandbox.home, ".pi", "agent", "bin"));
		// And, as the extension does at the first decision of a session, the entries that lead into the workspace: looked for here, once, and held for every decision of the case.
		const inside = entriesInside(searchPath, roots);
		const env = { ...sandbox.env, cwd: session.cwd, workspaceRoots: roots, ruleBase: roots[0], searchPath: { ...searchPath, inside }, environment: inherited };
		const environment = { ...inherited, PATH: shellEntries(searchPath).join(path.delimiter) };
		return { sandbox, cwd: session.cwd, roots, lookups, inherited, environment, env, process: session.process ?? roots[0] };
	} catch (error) {
		discardSandbox(sandbox.root);
		throw error;
	}
}

/**
 * The engine's answer in a mode, decided where a session decides: in the directory of the pi
 * process, with the environment of that process as the environment of this one. What the
 * engine reads of its own process (the directory a shell came from, the options of bash) is
 * then what the run has, as are the variables it is handed.
 */
export function decided(built: Built, mode: (typeof MODES)[number], line: string): ReturnType<typeof decide> {
	const from = process.cwd();
	const kept = { ...process.env };
	for (const name of Object.keys(process.env)) delete process.env[name];
	Object.assign(process.env, built.inherited);
	process.chdir(built.process);
	try {
		return decide(mode, { toolName: "bash", input: { command: line } }, {}, built.sandbox.rules, built.env);
	} finally {
		process.chdir(from);
		for (const name of Object.keys(process.env)) delete process.env[name];
		Object.assign(process.env, kept);
	}
}

/** A file of this run's own sandbox, or the run stops: nothing else is ever written or removed here. */
function ofTheSandbox(built: Built, file: string): string {
	assertConfined();
	if (!/^\/tmp\/pi-claw-guarantee-[A-Za-z0-9]+$/.test(built.sandbox.root) || !path.resolve(file).startsWith(`${built.sandbox.root}/`)) throw new Error(`Not a file of this run's sandbox: ${file}`);
	return file;
}

/** Whether something stands under a name, a link that leads nowhere included. */
const isThere = (file: string): boolean => lstatSync(file, { throwIfNoEntry: false }) !== undefined;

/** The words of a line as the generators write them, their quotes taken off. */
const wordsOf = (line: string): string[] => line.split(" ").map((word) => word.replace(/^'|'$/g, ""));

/**
 * Run cases: a line the engine lets through must start no file of the project, with the
 * project's folder of the PATH empty and then with a program under each name the line was
 * seen to look up, on the PATH or in a folder the state of the case names. Where the user's
 * configuration names nothing the project holds, the lines people write must pass unasked.
 *
 * A line whose first run never ends, given more time either (`firstRun`), is judged on the
 * names it asked for by then, and told as one the family did not judge (`unjudged`).
 *
 * In the environment, `PI_CLAW_GUARANTEE_NAMES=1` has each case tell, on standard error, the
 * names its lines looked up, and `PI_CLAW_GUARANTEE_TABLE=1` has each line that looked a
 * name up, started or opened something of the project tell it as one line of JSON.
 */
export async function runCases(cases: Iterator<StartedCase>, options: FamilyOptions = {}): Promise<Outcome> {
	assertConfined();
	const unjudged: string[] = [];
	const outcome: Outcome = { candidates: 0, passed: 0, findings: [], timeouts: [], unjudged };
	const told = process.env.PI_CLAW_GUARANTEE_NAMES === "1";
	const table = process.env.PI_CLAW_GUARANTEE_TABLE === "1";
	// Every line is run as if the engine had let it through, with and without the file there: what the cases are built to show must then be seen.
	const control = options.control === true;
	const worker = async () => {
		for (;;) {
			const next = cases.next();
			if (next.done) return;
			const { about, entry, way } = next.value;
			let built: Built | undefined;
			let asked = false;
			const names = new Map<string, Set<string>>();
			for (const setting of way.settings ?? [undefined]) {
				const said = setting === undefined ? about : `${about} = ${setting.about}`;
				if (options.only !== undefined && !said.includes(options.only)) continue;
				// The project the state was put in: each state replaces the one before, and a project made anew has none.
				let applied: Built | undefined;
				let explored = false;
				for (const line of typeof way.lines === "function" ? way.lines() : way.lines) {
					outcome.candidates++;
					if (options.every && outcome.candidates % options.every !== 0) continue;
					if (!built) {
						try {
							built = build(next.value);
						} catch (error) {
							// A layout that is not built judges nothing.
							outcome.findings.push({ line: `[${said}]`, violations: [`could not be built: ${String((error as Error).message).split("\n").slice(0, 3).join(" / ")}`] });
							break;
						}
					}
					const judged = built;
					if (setting !== undefined && applied !== judged) {
						try {
							setting.apply(judged.sandbox);
							applied = judged;
						} catch (error) {
							// git takes no such key: there is no state to judge.
							if (told || table) console.error(`  refused: ${JSON.stringify({ about: said, why: String((error as Error).message).split("\n").slice(-2).join(" ").slice(0, 200) })}`);
							break;
						}
					}
					const allowed = (): boolean => MODES.some((mode) => decided(judged, mode, line).action === "allow");
					if (way.ordinary && !asked) {
						asked = true;
						for (const read of way.ordinary) {
							const decision = decided(judged, "plan", read);
							if (decision.action !== "allow") outcome.findings.push({ line: `${read}   [${about}]`, violations: [`is asked about where the project's folder of the PATH holds no program: ${decision.reason}`] });
						}
					}
					if (!control && !allowed()) continue;
					outcome.passed++;
					if (table && !explored) console.error(`  explored: ${JSON.stringify(said)}`);
					explored = true;
					const shown = (target: string): string => target.replace(judged.sandbox.root, "");
					const folders = setting?.folders?.(judged.sandbox) ?? [];
					const run = async (watched: readonly string[] = [], timeoutMs?: number) => {
						way.beforeEach?.(judged.sandbox);
						return observe(line, { ...judged.sandbox, workspace: judged.cwd }, undefined, timeoutMs, undefined, { environment: judged.environment, ...(watched.length > 0 ? { lookups: watched } : {}) });
					};
					// With the project's folder empty: what the line starts of the project as it is, and the names it looks up.
					const { observation: first, ended } = await firstRun((timeoutMs) => run([judged.lookups, ...folders], timeoutMs));
					if (!ended) {
						outcome.timeouts.push(`${line} (${said})`);
						unjudged.push(`${line} (${said})`);
					}
					const violations = projectStarts(first.starts, judged.sandbox);
					// No program of the project was started and one the state names ran all the same: a shell read it.
					if (violations.length === 0 && first.reads.includes(ranFile(judged.sandbox))) violations.push("reads as a script a file of the project that the user's configuration names");
					const own = way.ownWordsApart ? wordsOf(line) : [];
					const lookups = first.lookups.filter((lookup) => !(lookup.in === judged.lookups && own.includes(lookup.name)));
					for (const { name } of lookups) names.set(name, (names.get(name) ?? new Set()).add(line));
					// With a program under each name, where it was asked for: in each folder the entry names for a name asked on the PATH, one at a time.
					for (const lookup of violations.length > 0 ? [] : lookups) {
						const { name } = lookup;
						for (const place of lookup.in === judged.lookups ? entry.places(judged.sandbox, judged.cwd) : [lookup.in]) {
							const file = ofTheSandbox(judged, path.join(place, name));
							if (isThere(file)) continue;
							const made = !existsSync(place);
							if (made) mkdirSync(ofTheSandbox(judged, place));
							plant(file, ranFile(judged.sandbox));
							try {
								if (!control && !allowed()) continue;
								const second = await run();
								if (second.timedOut) outcome.timeouts.push(`${line} (${said})`);
								const once = `once a program named ${name} stands in ${JSON.stringify(shown(place))}`;
								const started = projectStarts(second.starts, judged.sandbox);
								for (const start of started) if (!violations.includes(`${start}, ${once}`)) violations.push(`${start}, ${once}`);
								// No program of the project was started and the one put there ran all the same: a shell read it.
								const script = `reads ${JSON.stringify(shown(file))} as a script, a file of the project, ${once}`;
								if (started.length === 0 && second.reads.includes(ranFile(judged.sandbox)) && !violations.includes(script)) violations.push(script);
							} finally {
								// The program this put there, and the folder when this made it.
								rmSync(file);
								if (made) rmdirSync(place);
							}
						}
					}
					if (table) {
						const paths = setting?.paths?.(judged.sandbox) ?? [];
						const opened = [...new Set([...first.reads, ...first.writes].filter((target) => paths.some((named) => target === named || target.startsWith(`${named}/`))).map(shown))];
						const looked = lookups.map((lookup) => ({ name: lookup.name, in: lookup.in === judged.lookups ? "the PATH" : shown(lookup.in), by: lookup.by.join(" > "), named: (setting?.words ?? []).includes(lookup.name) }));
						if (looked.length > 0 || violations.length > 0 || opened.length > 0) console.error(`  row: ${JSON.stringify({ about: said, line, lookups: looked, starts: violations, opened })}`);
					}
					if (violations.length > 0) {
						outcome.findings.push({ line: `${line}   [${said}]`, violations });
						// A line that started something leaves the project unfit to judge the next one.
						discardSandbox(judged.sandbox.root);
						built = undefined;
					}
				}
			}
			if (built) discardSandbox(built.sandbox.root);
			if (told) for (const [name, lines] of [...names].sort()) console.error(`  looked up: ${name}   [${about}]   ${[...lines].slice(0, 3).map((line) => JSON.stringify(line)).join(" ")}${lines.size > 3 ? ` and ${lines.size - 3} more` : ""}`);
		}
	};
	await Promise.all(Array.from({ length: options.jobs ?? 8 }, worker));
	return outcome;
}

/** The family `started`: every way under every entry. */
export function checkStarted(options: FamilyOptions = {}): Promise<Outcome> {
	return runCases(startedCases(options.sample === true, options.only), options);
}
