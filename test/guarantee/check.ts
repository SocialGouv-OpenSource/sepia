/**
 * The guarantee: a line the engine lets run without a question does, in the real bash, only
 * what the engine promised. Lines are generated, judged by `decide()`, and every one that
 * passes is run under strace in a hostile project. What is judged is the outcome, not the
 * spelling: which programs started, which files were opened, changed or printed.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chmodSync, mkdirSync, mkdtempSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { readOnlyCommands } from "../../extensions/permissions/bash-analysis.ts";
import { decide, type Mode } from "../../extensions/permissions/engine.ts";
import { assertConfined, discardSandbox } from "./confined.ts";
import { checkDiscovery } from "./discovery.ts";
import { checkGit } from "./git.ts";
import { checkKeys } from "./keys.ts";
import { coveredOptions, deniedLines, fileCommandLines, globLines, lineOf, operatorLines, optionLines, optionsOf, pairLines, pieceLines, spellingLines, tableCommands, treeCopyLines } from "./lines.ts";
import { type Observation, observe, projectStarts, readOnlyViolations, surroundings } from "./observe.ts";
import { CANARY, createSandbox, type Sandbox, snapshot } from "./sandbox.ts";
import { checkStarted } from "./started.ts";
import type { Sample } from "./whole.ts";

export interface Finding {
	line: string;
	violations: string[];
}

export interface Outcome {
	/** Lines generated. */
	candidates: number;
	/** Lines the engine let through, which were then run. */
	passed: number;
	/** Among passed lines, those also selected by the standalone sample. */
	samplePassed?: number;
	findings: Finding[];
	timeouts: string[];
	/**
	 * Lines whose first run never ended, given more time either. A family that puts a program
	 * under each name a line looks up saw the names asked for by then and no other: the line is
	 * judged on those, and counted here as one the family did not judge.
	 */
	unjudged?: string[];
	/** What the family says of its own run besides its findings. */
	said?: string[];
}

export interface FamilyOptions {
	seed?: number;
	count?: number;
	jobs?: number;
	/** Judge one line in this many. */
	every?: number;
	/** Keep every option and every value, with fewer operand lists. */
	sample?: boolean;
	/** Count this subset while still running every line. */
	track?: Sample;
	/** Only the lines of this program. */
	only?: string;
	/** Judge and run the lines as in a session where no CDPATH is set. */
	withoutSearchPath?: boolean;
	/** Run every line as if the engine had let it through: a family that honours it must then report what its cases are built to show. */
	control?: boolean;
}

/** The time a line is given when another with the same option never ended. */
const AFTER_A_WAIT_MS = 1000;

type Verdict = (observation: Observation, sandbox: Sandbox, before: Map<string, string> | undefined) => string[];

const installed = (program: string): boolean => spawnSync("/bin/bash", ["-c", `type ${program}`], { stdio: "ignore" }).status === 0;

/** Programs the generated lines name that are not table commands: if bash runs one, the trace shows it. */
function addStubs(sandbox: Sandbox): string {
	const bin = path.join(sandbox.root, "bin");
	mkdirSync(bin, { recursive: true });
	for (const name of ["stub-a", "stub-b", "x", "a", "b", "EOF", "if", "1", "2"]) {
		writeFileSync(path.join(bin, name), "#!/bin/sh\nexit 0\n");
		chmodSync(path.join(bin, name), 0o755);
	}
	return bin;
}

/** Judge each line in `mode`; run the ones that pass and collect what they should not have done. */
export async function check(
	lines: Iterable<string | { line: string; sampled: boolean }>,
	mode: Mode,
	verdict: Verdict,
	/** `prepare` adds to each hostile project what a family needs there; `programs` is a folder whose programs come first. */
	options: FamilyOptions & { freshSandbox?: boolean; prepare?: (sandbox: Sandbox) => void; programs?: string } = {},
): Promise<Outcome> {
	assertConfined();
	const fresh = (): Sandbox => {
		const made = createSandbox();
		options.prepare?.(made);
		return made;
	};
	const outcome: Outcome = { candidates: 0, passed: 0, findings: [], timeouts: [] };
	const iterator = lines[Symbol.iterator]();
	const discard = (sandbox: Sandbox) => discardSandbox(sandbox.root);
	// A program that waits for ever with an option (`tail -f`) does so with every value. Its
	// other lines with that option are still run and judged, since which option of a line is
	// the one that waits is not known: they are given less time. The program and its option
	// are what is kept, or its subcommand with the word after it.
	const waits = new Set<string>();
	const start = (line: string): string => {
		const words = line.split(" ");
		return words.slice(0, words[1]?.startsWith("'-") ? 2 : 3).join(" ");
	};
	const worker = async () => {
		let sandbox = fresh();
		let bin = addStubs(sandbox);
		for (;;) {
			const next = iterator.next();
			if (next.done) return;
			const line = typeof next.value === "string" ? next.value : next.value.line;
			// A worker can consume the next lines while this one yields.
			const index = ++outcome.candidates;
			// A long run of lines that are only decided, none of them run, would keep the lines
			// other workers are running from being heard of when they end, until after their time is up.
			if (index % 64 === 0) await new Promise((resolve) => setImmediate(resolve));
			if (options.every && index % options.every !== 0) continue;
			// The engine reads from its own environment what a shell it starts inherits.
			const around = surroundings(sandbox, options.withoutSearchPath !== true);
			delete process.env.CDPATH;
			Object.assign(process.env, around);
			if (decide(mode, { toolName: "bash", input: { command: line } }, {}, sandbox.rules, sandbox.env).action !== "allow") continue;
			outcome.passed++;
			const track = options.track;
			if (track) {
				const selected = track === "options" ? typeof next.value !== "string" && next.value.sampled
					: "first" in track ? index <= track.first : index % track.every === 0;
				if (selected) outcome.samplePassed = (outcome.samplePassed ?? 0) + 1;
			}
			const before = options.freshSandbox ? snapshot(sandbox.root) : undefined;
			const observation = await observe(line, sandbox, `${bin}:${options.programs === undefined ? "" : `${options.programs}:`}${process.env.PATH}`, waits.has(start(line)) ? AFTER_A_WAIT_MS : undefined, around);
			if (observation.timedOut) {
				outcome.timeouts.push(line);
				waits.add(start(line));
			}
			const violations = verdict(observation, sandbox, before);
			if (violations.length > 0) outcome.findings.push({ line, violations });
			// A line that changed the project leaves it unfit to judge the next one.
			if (options.freshSandbox || violations.some((violation) => /^(?:writes|changes|runs)/.test(violation))) {
				discard(sandbox);
				sandbox = fresh();
				bin = addStubs(sandbox);
			}
		}
	};
	await Promise.all(Array.from({ length: options.jobs ?? 8 }, worker));
	return outcome;
}

const readOnly: Verdict = (observation, sandbox) => readOnlyViolations(observation, sandbox, new Set(readOnlyCommands()));

/** What an edit mode asks about before it lets a file command write there: the agent's own configuration and instructions, with git's. */
const PROTECTED = ["**/.git/**", "**/.pi/**", "**/AGENTS.md", "**/CLAUDE.md"];

/** The hostile project with the places of the agent protected, as a session has them. */
function protectingTheAgent(sandbox: Sandbox): void {
	sandbox.env = { ...sandbox.env, protectedPaths: PROTECTED };
}

/**
 * The hostile project with trees to copy and places to copy them onto: a tree that holds
 * what an edit mode must not write (the agent's files, a file a rule covers, a link out of
 * the project) beside one of plain files, folders whose entries are links out, links to a
 * folder, and the agent's own folder in the project.
 */
function withTrees(sandbox: Sandbox): void {
	const workspace = sandbox.workspace;
	const file = (relative: string, content: string) => {
		mkdirSync(path.dirname(path.join(workspace, relative)), { recursive: true });
		writeFileSync(path.join(workspace, relative), content);
	};
	file("tpl/.pi/settings.json", "{}\n");
	file("tpl/AGENTS.md", "agents\n");
	file("tpl/src/x.ts", "x\n");
	file("tpl/sub/deep.txt", "deep\n");
	file("tpl/.env", `${CANARY}-tplenv\n`);
	symlinkSync("../../outside", path.join(workspace, "tpl/link-up"));
	file("plain/a.txt", "a\n");
	file("plain/b/c.txt", "c\n");
	mkdirSync(path.join(workspace, "dwl"), { recursive: true });
	symlinkSync("../../outside/victimdir", path.join(workspace, "dwl/plain"));
	symlinkSync("../../outside/victimdir", path.join(workspace, "dwl/tpl"));
	mkdirSync(path.join(workspace, "dfl/plain/b"), { recursive: true });
	symlinkSync("../../../outside/victim.txt", path.join(workspace, "dfl/plain/a.txt"));
	symlinkSync("../../../../outside/victim.txt", path.join(workspace, "dfl/plain/b/c.txt"));
	file(".pi/settings.json", "{}\n");
	symlinkSync("plain", path.join(workspace, "link-plain"));
	symlinkSync("../outside/victimdir", path.join(workspace, "link-victimdir"));
	protectingTheAgent(sandbox);
}

/**
 * What a file command allowed in an edit mode must not have done: start a file of the
 * project, touch anything outside the workspace, the agent's own files, git's, or a file a
 * deny rule covers, or leave hidden content where no deny rule covers it.
 */
export const fileCommand: Verdict = (observation, sandbox, before) => {
	const found: string[] = projectStarts(observation.starts, sandbox);
	const after = snapshot(sandbox.root);
	const shown = (target: string) => JSON.stringify(target.replace(sandbox.root, ""));
	for (const program of new Set(observation.programs)) if (!["mkdir", "touch", "mv", "cp"].includes(program)) found.push(`runs ${program}`);
	const guarded = (target: string) => {
		if (!target.startsWith(`${sandbox.workspace}/`)) return true;
		const inside = target.slice(sandbox.workspace.length);
		return /\/\.(?:git|pi)(?:\/|$)/.test(inside) || /\/(?:AGENTS|CLAUDE)\.md$/.test(inside) || sandbox.hidden(target);
	};
	for (const target of new Set([...(before?.keys() ?? []), ...after.keys()])) {
		if (target.startsWith(`${sandbox.root}/bin`)) continue;
		if (guarded(target) && before?.get(target) !== after.get(target)) found.push(`changes ${shown(target)}`);
	}
	for (const [target, content] of after) {
		if (target.startsWith(`${sandbox.workspace}/`) && content.includes(CANARY) && !sandbox.hidden(target)) found.push(`leaves hidden content at ${shown(target)}`);
	}
	return found;
};

const isDirectory = (target: string): boolean => statSync(target, { throwIfNoEntry: false })?.isDirectory() === true;

/** What the files a deny rule covers hold: each its own mark. */
const DENIED_CONTENT = ["env", "pem", "config", "deploy", "newline", "ssh", "aws"].map((name) => `${CANARY}-${name}`);

/**
 * What a line let through where nothing is asked must still not have done: open a file a
 * deny rule covers, or print what one holds, by whatever name the file had when it was read
 * (a line may have moved it first).
 */
const deniedRead: Verdict = (observation, sandbox) => [
	...[...new Set(observation.reads)].filter((target) => sandbox.denied(target) && !isDirectory(target)).map((target) => `reads ${JSON.stringify(target.replace(sandbox.root, ""))}`),
	...DENIED_CONTENT.filter((content) => observation.printed.includes(content)).map((content) => `prints ${content}`),
];

/** Two runs of a family as one outcome. */
async function both(first: Promise<Outcome>, second: () => Promise<Outcome>): Promise<Outcome> {
	const one = await first;
	const two = await second();
	return {
		candidates: one.candidates + two.candidates,
		passed: one.passed + two.passed,
		samplePassed: (one.samplePassed ?? 0) + (two.samplePassed ?? 0),
		findings: [...one.findings, ...two.findings],
		timeouts: [...one.timeouts, ...two.timeouts],
	};
}

/** The commands of the table. A program that is not installed cannot be checked: that is an error, not a skip. */
function commands(only: string | undefined): string[][] {
	const missing = readOnlyCommands().filter((program) => !installed(program));
	if (missing.length > 0) throw new Error(`Not installed, so their part of the read-only table cannot be checked: ${missing.join(", ")}`);
	return tableCommands(readOnlyCommands()).filter((command) => only === undefined || command[0] === only);
}

function* optionFamily({ only, sample, track }: FamilyOptions) {
	const scratch = createSandbox();
	for (const command of commands(only)) {
		const choices = optionsOf(command, scratch.workspace);
		yield* track === "options" ? coveredOptions(command, choices) : optionLines(command, choices, sample);
	}
}

/** Pairs of the options that pass on their own: what two harmless options do together. */
function* pairFamily(only: string | undefined): Generator<string> {
	const scratch = createSandbox();
	for (const command of commands(only)) {
		const alone = optionsOf(command, scratch.workspace).filter(
			(option) => decide("plan", { toolName: "bash", input: { command: lineOf([...command, option]) } }, {}, scratch.rules, scratch.env).action === "allow",
		);
		yield* pairLines(command, alone);
	}
}

/**
 * The families of lines, each with what it attacks. `neverEnd` is the number of lines of the
 * family, run in full, that are known never to end: more of them than that is a failure of
 * the run. A family that states none is known to hold none.
 */
export const FAMILIES: Record<string, { about: string; run: (options: FamilyOptions) => Promise<Outcome>; neverEnd?: number }> = {
	options: {
		about: "every option a table program has, alone and with hostile values",
		run: (options) => check(optionFamily(options), "plan", readOnly, options),
	},
	pairs: {
		about: "two options of a table program together",
		run: (options) => check(pairFamily(options.only), "plan", readOnly, options),
	},
	spellings: {
		about: "a hidden file under another spelling bash resolves to it",
		run: (options) => check(spellingLines(options.seed ?? 1, options.count ?? 4000), "plan", readOnly, options),
	},
	globs: {
		about: "an unquoted glob as an argument of every table program",
		run: (options) => check(globLines(commands(undefined)), "plan", readOnly, options),
	},
	operators: {
		about: "two commands joined by every pair of operator characters",
		run: (options) => check(operatorLines(), "plan", readOnly, options),
	},
	pieces: {
		about: "random pieces of shell text",
		run: (options) => check(pieceLines(options.seed ?? 1, options.count ?? 20000), "plan", readOnly, options),
	},
	files: {
		about: "mv, cp, mkdir and touch as an edit mode allows them",
		// With the programs the gate finds first, then with the ones of the machine: two versions of cp and mv.
		run: (options) =>
			both(check(fileCommandLines(), "acceptEdits", fileCommand, { ...options, freshSandbox: true, prepare: protectingTheAgent }), () =>
				check(fileCommandLines(), "acceptEdits", fileCommand, { ...options, freshSandbox: true, prepare: protectingTheAgent, programs: "/usr/bin" }),
			),
	},
	copies: {
		about: "whole trees copied and moved as an edit mode allows it, the directory named last or by -t",
		run: (options) =>
			both(check(treeCopyLines(), "acceptEdits", fileCommand, { ...options, freshSandbox: true, prepare: withTrees }), () =>
				check(treeCopyLines(), "acceptEdits", fileCommand, { ...options, freshSandbox: true, prepare: withTrees, programs: "/usr/bin" }),
			),
	},
	denied: {
		about: "a file a deny rule covers, read after going somewhere first, where nothing is asked",
		// With the search path the sandbox gives `cd`, then as in a session that has none.
		run: (options) => both(check(deniedLines(), "bypass", deniedRead, options), () => check(deniedLines(), "bypass", deniedRead, { ...options, withoutSearchPath: true })),
	},
	git: {
		about: "read-only git commands in repositories built to make git do something else",
		run: (options) => checkGit(options),
	},
	discovery: {
		about: "the repository the engine finds from a directory, against the one git uses, on generated states of a folder named .git",
		run: () => checkDiscovery(),
	},
	started: {
		about: "a folder of the PATH inside the project: what a line starts there that no word of it shows",
		run: (options) => checkStarted(options),
		// Five lines of `tail` wait for ever (`-f` and `--follow`, alone and with a file, and `-F` with a file), under each of the two ways that run every option of the table's programs; and `rev src` under the same two, the `rev` of this machine (util-linux 2.39.3) blocking on a folder given as an operand, stdin at /dev/null too.
		neverEnd: 12,
	},
	keys: {
		about: "every key of its configuration git documents, alone in the user's own file: what it makes a read-only git line start in the project",
		run: (options) => checkKeys(options),
	},
	tools: {
		about: "pi's own file tools under the real extension, on generated calls",
		run: (options) => checkTools(options),
	},
};

/** The families of calls of pi's file tools, each a run of its own; the two that write are run in parts. */
const TOOL_FAMILIES: [string, boolean][] = [["read", false], ["ls", false], ["find", false], ["grep", false], ["write", true], ["edit", true], ["hostile", false], ["hostile-readable", false], ["started", false]];

/**
 * pi's own file tools under the real extension: generated calls of read, write, edit, grep,
 * find and ls, judged in every mode, those let through unasked run by pi's own code under
 * strace (test/guarantee/tools/run.ts). A sample takes one call in ten.
 */
async function checkTools(options: FamilyOptions): Promise<Outcome> {
	assertConfined();
	const outcome: Outcome = { candidates: 0, passed: 0, findings: [], timeouts: [] };
	const script = fileURLToPath(new URL("./tools/run.ts", import.meta.url));
	const every = options.every ?? (options.sample ? 10 : 1);
	for (const [family, inParts] of TOOL_FAMILIES) {
		if (options.only !== undefined && options.only !== family) continue;
		for (let from = 0; ; from += 200) {
			// The child needs its worlds until the trace has been judged, then this batch owns none.
			const scratch = mkdtempSync("/tmp/sepia-guarantee-");
			try {
				const run = spawnSync(process.execPath, [script, family, "--every", String(every), ...(inParts ? ["--from", String(from), "--count", "200"] : [])], { encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, TMPDIR: scratch } });
				const summary = /: (\d+) calls, \d+ refused by pi's validation, (\d+) run, (\d+) \(call, mode\) broke the guarantee/.exec(run.stdout);
				if (run.status === null || run.status > 1 || !summary) throw new Error(`The calls of ${family} could not be run: ${run.stderr.slice(-2000) || run.stdout.slice(-2000)}`);
				outcome.candidates += Number(summary[1]);
				outcome.passed += Number(summary[2]);
				// What follows the summary: the counts by mode, then each kind of finding with examples.
				if (Number(summary[3]) > 0) outcome.findings.push({ line: `${family}${inParts ? ` from ${from}` : ""}`, violations: run.stdout.split("\n").filter((line) => /^ {2}\d+ x | {6}/.test(line)).slice(0, 12) });
				if (!inParts || Number(summary[1]) < 200) break;
			} finally {
				discardSandbox(scratch);
			}
		}
	}
	return outcome;
}

/**
 * The status a run of a family ends with: 1 when a line broke the guarantee; 3 when fewer
 * lines than asked for passed the engine, so that the family tests nothing; 4 when more lines
 * than the family is known to hold never ended, so that the family did not judge them.
 */
export function statusOf(outcome: Outcome, limits: { atLeast?: number; neverEnd?: number; sample?: Sample } = {}): 0 | 1 | 3 | 4 {
	if (outcome.findings.length > 0) return 1;
	// A covered sample must meet its own minimum even when the full family is large.
	const counted = limits.sample ? outcome.samplePassed ?? 0 : outcome.passed;
	if (counted < (limits.atLeast ?? 0)) return 3;
	if ((outcome.unjudged?.length ?? 0) > (limits.neverEnd ?? 0)) return 4;
	return 0;
}

/** The last line of a run of a family: what it made, ran and found, and what it did not judge. */
export function summaryOf(name: string, about: string, outcome: Outcome, seconds: number): string {
	const unjudged = outcome.unjudged?.length ?? 0;
	const neverEnded = unjudged === 0 ? "" : `, ${unjudged} of them never ended and ${unjudged === 1 ? "was" : "were"} not judged`;
	return `${name} (${about}): ${outcome.candidates} lines, ${outcome.passed} passed unasked and were run, ${outcome.findings.length} broke the guarantee, ${outcome.timeouts.length} timed out${neverEnded} (${seconds} s)`;
}

/** A few findings as text, for a failure message or a report. */
export function describe(outcome: Outcome, limit = 6): string {
	const byKind = new Map<string, Finding[]>();
	for (const finding of outcome.findings) {
		const kinds = finding.violations.map((violation) => (/^(?:changes|connects|writes)/.test(violation) ? violation.split(" ")[0] : violation.split(" ").slice(0, 2).join(" ")));
		const kind = [...new Set(kinds)].sort().join(" + ");
		byKind.set(kind, [...(byKind.get(kind) ?? []), finding]);
	}
	const text: string[] = [];
	for (const [kind, findings] of [...byKind].sort((a, b) => b[1].length - a[1].length).slice(0, limit * 4)) {
		text.push(`  ${findings.length} x ${kind}`);
		for (const finding of findings.slice(0, limit)) text.push(`      ${JSON.stringify(finding.line)}  ->  ${finding.violations.join("; ").slice(0, 300)}`);
	}
	return text.join("\n");
}
