/**
 * The guarantee: a line the engine lets run without a question does, in the real bash, only
 * what the engine promised. Lines are generated, judged by `decide()`, and every one that
 * passes is run under strace in a hostile project. What is judged is the outcome, not the
 * spelling: which programs started, which files were opened, changed or printed.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { readOnlyCommands } from "../../extensions/permissions/bash-analysis.ts";
import { decide, type Mode } from "../../extensions/permissions/engine.ts";
import { assertConfined } from "./confined.ts";
import { fileCommandLines, globLines, lineOf, operatorLines, optionLines, optionsOf, pairLines, pieceLines, spellingLines, tableCommands } from "./lines.ts";
import { type Observation, observe, readOnlyViolations } from "./observe.ts";
import { CANARY, createSandbox, type Sandbox, snapshot } from "./sandbox.ts";

export interface Finding {
	line: string;
	violations: string[];
}

export interface Outcome {
	/** Lines generated. */
	candidates: number;
	/** Lines the engine let through, which were then run. */
	passed: number;
	findings: Finding[];
	timeouts: string[];
	/** Lines the engine lets through that were not run, because a line with the same option had timed out. */
	unrun: number;
}

export interface FamilyOptions {
	seed?: number;
	count?: number;
	jobs?: number;
	/** Judge one line in this many. */
	every?: number;
	/** Keep every option and every value, with fewer operand lists. */
	sample?: boolean;
	/** Only the lines of this program. */
	only?: string;
}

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
export async function check(lines: Iterable<string>, mode: Mode, verdict: Verdict, options: FamilyOptions & { freshSandbox?: boolean } = {}): Promise<Outcome> {
	assertConfined();
	const outcome: Outcome = { candidates: 0, passed: 0, findings: [], timeouts: [], unrun: 0 };
	const iterator = lines[Symbol.iterator]();
	// A sandbox that is replaced is dropped: it lives in the run's own in-memory /tmp, and
	// nowhere else can be written from here.
	const discard = (sandbox: Sandbox) => {
		assertConfined();
		if (!/^\/tmp\/pi-claw-guarantee-[A-Za-z0-9]+$/.test(sandbox.root)) throw new Error(`Not a sandbox of this run: ${sandbox.root}`);
		rmSync(sandbox.root, { recursive: true, force: true });
	};
	// A program that waits for ever with an option (`tail -f`) does so with every value: its
	// other lines with that option are not run again, and are counted. The program and its
	// option are what is kept, or its subcommand with the word after it.
	const waits = new Set<string>();
	const start = (line: string): string => {
		const words = line.split(" ");
		return words.slice(0, words[1]?.startsWith("'-") ? 2 : 3).join(" ");
	};
	const worker = async () => {
		let sandbox = createSandbox();
		let bin = addStubs(sandbox);
		for (;;) {
			const next = iterator.next();
			if (next.done) return;
			const line = next.value;
			outcome.candidates++;
			if (options.every && outcome.candidates % options.every !== 0) continue;
			if (decide(mode, { toolName: "bash", input: { command: line } }, {}, sandbox.rules, sandbox.env).action !== "allow") continue;
			if (waits.has(start(line))) {
				outcome.unrun++;
				continue;
			}
			outcome.passed++;
			const before = options.freshSandbox ? snapshot(sandbox.root) : undefined;
			const observation = await observe(line, sandbox, `${bin}:${process.env.PATH}`);
			if (observation.timedOut) {
				outcome.timeouts.push(line);
				waits.add(start(line));
			}
			const violations = verdict(observation, sandbox, before);
			if (violations.length > 0) outcome.findings.push({ line, violations });
			// A line that changed the project leaves it unfit to judge the next one.
			if (options.freshSandbox || violations.some((violation) => /^(?:writes|changes|runs)/.test(violation))) {
				discard(sandbox);
				sandbox = createSandbox();
				bin = addStubs(sandbox);
			}
		}
	};
	await Promise.all(Array.from({ length: options.jobs ?? 8 }, worker));
	return outcome;
}

const readOnly: Verdict = (observation, sandbox) => readOnlyViolations(observation, sandbox, new Set(readOnlyCommands()));

/**
 * What a file command allowed in an edit mode must not have done: touch anything outside the
 * workspace or under `.git`, or leave hidden content where no deny rule covers it.
 */
const fileCommand: Verdict = (observation, sandbox, before) => {
	const found: string[] = [];
	const after = snapshot(sandbox.root);
	const shown = (target: string) => JSON.stringify(target.replace(sandbox.root, ""));
	for (const program of new Set(observation.programs)) if (!["mkdir", "touch", "mv", "cp"].includes(program)) found.push(`runs ${program}`);
	const guarded = (target: string) => !target.startsWith(`${sandbox.workspace}/`) || target === `${sandbox.workspace}/.git` || target.startsWith(`${sandbox.workspace}/.git/`);
	for (const target of new Set([...(before?.keys() ?? []), ...after.keys()])) {
		if (target.startsWith(`${sandbox.root}/bin`)) continue;
		if (guarded(target) && before?.get(target) !== after.get(target)) found.push(`changes ${shown(target)}`);
	}
	for (const [target, content] of after) {
		if (target.startsWith(`${sandbox.workspace}/`) && content.includes(CANARY) && !sandbox.hidden(target)) found.push(`leaves hidden content at ${shown(target)}`);
	}
	return found;
};

/** The commands of the table. A program that is not installed cannot be checked: that is an error, not a skip. */
function commands(only: string | undefined): string[][] {
	const missing = readOnlyCommands().filter((program) => !installed(program));
	if (missing.length > 0) throw new Error(`Not installed, so their part of the read-only table cannot be checked: ${missing.join(", ")}`);
	return tableCommands(readOnlyCommands()).filter((command) => only === undefined || command[0] === only);
}

function* optionFamily(only: string | undefined, sample: boolean): Generator<string> {
	const scratch = createSandbox();
	for (const command of commands(only)) yield* optionLines(command, scratch.workspace, sample);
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

/** The families of lines, each with what it attacks. */
export const FAMILIES: Record<string, { about: string; run: (options: FamilyOptions) => Promise<Outcome> }> = {
	options: {
		about: "every option a table program has, alone and with hostile values",
		run: (options) => check(optionFamily(options.only, options.sample === true), "plan", readOnly, options),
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
		run: (options) => check(fileCommandLines(), "acceptEdits", fileCommand, { ...options, freshSandbox: true }),
	},
};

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
