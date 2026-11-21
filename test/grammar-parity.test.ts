/**
 * The read-only tables say which options take their value from the next word. When the real
 * program does not, the table swallows a word the program then reads as an argument of its
 * own, for example `git diff -M --output=file` or `git branch --abbrev name`. This runs every
 * such option of the tables against the installed program, as the last argument: a program
 * that requires the value says so, one for which the value is optional does not.
 *
 * A program that is not installed is skipped; its part of the table is then unproven here.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { readerBehindAWrapper, separateValueOptions, wrapperOptions } from "../extensions/permissions/bash-analysis.ts";

/** How the programs of the tables say that an option was given without its value. */
const VALUE_REQUIRED = [
	/requires (a value|an argument|a numerical value)/i,
	/a value is required/i,
	/missing (a |an )?(value|argument)/i,
	/argument (is )?(expected|missing)/i,
	/needs an? (value|argument)/i,
	/expects? (a|an) (value|argument)/i,
];
/** npm accepts any option name as configuration and never asks for a missing value. */
const NOT_COMPARABLE = new Set(["npm"]);
/**
 * git options that take the next word when there is one and a default when they come last
 * (PARSE_OPT_LASTARG_DEFAULT): they do consume the next word, without requiring one.
 */
const TAKES_NEXT_WORD_OR_DEFAULT = new Set(["--contains", "--no-contains", "--merged", "--no-merged"]);

function scratchRepository(): string {
	const directory = mkdtempSync(path.join(os.tmpdir(), "pi-claw-parity-"));
	writeFileSync(path.join(directory, "file.txt"), "text\n");
	const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd: directory, stdio: "ignore" });
	git("init", "-q");
	git("add", "file.txt");
	git("commit", "-q", "-m", "init");
	return directory;
}

function installed(program: string): boolean {
	return spawnSync("sh", ["-c", `command -v ${program}`], { stdio: "ignore" }).status === 0;
}

describe("an option the tables let take the next word requires a value in the installed program", () => {
	const directory = scratchRepository();
	const byProgram = new Map<string, { command: string[]; option: string }[]>();
	for (const entry of separateValueOptions()) {
		const program = entry.command[0];
		if (NOT_COMPARABLE.has(program) || (program === "git" && TAKES_NEXT_WORD_OR_DEFAULT.has(entry.option))) continue;
		byProgram.set(program, [...(byProgram.get(program) ?? []), entry]);
	}

	it("covers the tables", () => {
		assert.ok(byProgram.size >= 8, `only ${[...byProgram.keys()].join(", ")}`);
		assert.ok((byProgram.get("git") ?? []).length > 20);
	});

	for (const [program, entries] of byProgram) {
		it(`${program}: ${entries.length} options`, { skip: installed(program) ? false : `${program} is not installed` }, () => {
			const optional: string[] = [];
			for (const { command, option } of entries) {
				const run = spawnSync(command[0], [...command.slice(1), option], {
					cwd: directory,
					encoding: "utf8",
					stdio: ["ignore", "pipe", "pipe"],
					timeout: 10_000,
					env: { PATH: process.env.PATH, HOME: directory, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
				});
				const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
				if (!VALUE_REQUIRED.some((pattern) => pattern.test(output))) optional.push(`${command.join(" ")} ${option}`);
			}
			assert.deepEqual(optional, [], "the program accepts these without a value, so it would not consume the next word");
		});
	}
});

describe("the options of a program that runs another, as the grammar the engine holds of them says", () => {
	const entries = wrapperOptions();

	it("cover the programs whose options say which word in front of the program run is a value", () => {
		assert.deepEqual([...new Set(entries.map((entry) => entry.command[0]))].sort(), ["env", "nice", "stdbuf", "timeout"]);
	});

	it("take a value where the grammar says so: the installed program requires one", () => {
		const optional = entries
			.filter((entry) => entry.kind === "value" && installed(entry.command[0]))
			.filter(({ command, option }) => {
				const run = spawnSync(command[0], [option], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10_000, env: { PATH: process.env.PATH, LC_ALL: "C" } });
				return !VALUE_REQUIRED.some((pattern) => pattern.test(`${run.stdout ?? ""}${run.stderr ?? ""}`));
			});
		assert.deepEqual(optional.map(({ command, option }) => `${command[0]} ${option}`), [], "the program accepts these without a value, so it would not consume the next word");
	});

	it("take no word of their own where the grammar says so: the program behind such an option is the one run", () => {
		/** What a program reads in front of the one it runs, besides its options. */
		const between: Record<string, string[]> = { timeout: ["5"] };
		const flags = [...entries.filter((entry) => entry.kind !== "value"), { command: ["nice"], option: "-5", kind: "flag" as const }];
		const consumed = flags.filter(({ command, option }) => {
			if (!installed(command[0])) return false;
			const run = spawnSync(command[0], [option, ...(between[command[0]] ?? []), "printf", "ran"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10_000, env: { PATH: process.env.PATH, LC_ALL: "C" } });
			// env refuses to run a command with --null: it takes no word for that, and runs nothing.
			return run.stdout !== "ran" && !/cannot specify --null \(-0\) with command/.test(run.stderr);
		});
		assert.deepEqual(consumed.map(({ command, option }) => `${command[0]} ${option}`), [], "these took the word behind them, or ran nothing");
	});

	it("are cut where the installed program runs the program of the tables the cut stands at, and nowhere it runs another word", () => {
		/** The words each program may be given in front of the one it runs: its options, with a value where one is taken, and the end of its options. */
		const options: Record<string, string[][]> = {
			env: [["-i"], ["-v"], ["-0"], ["-u", "A"], ["-uA"], ["--unset=A"], ["--unset", "A"], ["-C", "/"], ["--chdir=/"], ["-S", "mark"], ["-Smark"], ["-iS", "mark"], ["--split-string=mark"], ["--split-string", "mark"], ["--split", "mark"], ["--ignore-environment"], ["--ignore-env"], ["--debug"]],
			stdbuf: [["-oL"], ["-o", "L"], ["-i0"], ["-e", "0"], ["--output=L"], ["--output", "L"], ["--out", "L"]],
			nice: [["-n", "1"], ["-n1"], ["-1"], ["--adjustment=1"], ["--adjustment", "1"], ["--adj", "1"]],
			timeout: [["-v"], ["-k", "1"], ["-k1"], ["-s", "TERM"], ["-sTERM"], ["--signal=TERM"], ["--sig", "TERM"], ["--kill-after=1"], ["--foreground"], ["--preserve-status"], ["--verbose"]],
		};
		/** Words each of them may read as an operand in front of the program, or run: an assignment, a count or a time, a dash, a name. */
		const operands = [["--"], ["A=1"], ["5"], ["-"], ["mark"], ["-i"]];
		// Every word in front of the program of the tables is, on the PATH, a program that prints a mark.
		const folder = mkdtempSync(path.join(os.tmpdir(), "pi-claw-wrapper-cut-"));
		const names = new Set(Object.values(options).flat(2).concat(operands.flat()).filter((word) => !word.includes("/")));
		for (const name of names) {
			writeFileSync(path.join(folder, name), `#!/bin/sh\nprintf 'ran %s' ${JSON.stringify(name)}\n`);
			chmodSync(path.join(folder, name), 0o755);
		}
		const wrong: string[] = [];
		const cut = new Map<string, number>();
		for (const [program, own] of Object.entries(options)) {
			if (!installed(program)) continue;
			const tokens = [...own, ...operands];
			const lines = [[], ...tokens.map((one) => [one]), ...tokens.flatMap((one) => tokens.map((two) => [one, two]))].map((sequence) => [program, ...sequence.flat()]);
			for (const front of lines) {
				const at = readerBehindAWrapper([...front, "cat", "notes.txt"]);
				if (at === undefined) continue;
				assert.equal(at, front.length, front.join(" "));
				const run = spawnSync(front[0], [...front.slice(1), "printf", "ran"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10_000, env: { PATH: `${folder}:${process.env.PATH}`, LC_ALL: "C" } });
				// A program that runs nothing has refused what it was given; one that ran a mark, or found nothing under a name or could not run it (127, 126), took another word for the program.
				if (run.stdout !== "ran" && (run.stdout !== "" || run.status === 126 || run.status === 127)) wrong.push(`${front.join(" ")}: ${run.stdout}${run.stderr}`);
				if (run.stdout === "ran") cut.set(program, (cut.get(program) ?? 0) + 1);
			}
		}
		assert.deepEqual(wrong, [], "the program ran another word than the one the cut stands at");
		for (const program of Object.keys(options)) if (installed(program)) assert.ok((cut.get(program) ?? 0) >= 5, `${program}: ${cut.get(program) ?? 0} lines cut and run`);
		// A word the grammar consumed that bash may expand to any number of them moves the cut: none stands there, whatever the reader behind. What quotes and escapes hold is one word whatever it expands to, and the cut stands.
		for (const [program, own] of Object.entries(options)) {
			if (!installed(program)) continue;
			const unsafe = program === "env" ? [["-u", "$X"], ["-u$X"], ["--unset", "$X"], ["--unset=${X}"], ["-u", '"$@"'], ["-iu", "$X"], ["-u", "*.conf"], ["-u", "{a,b}"], ["-u", "[a-c][0-9]"]] : program === "timeout" ? [["-k", "$X"], ["--kill-after=$X"]] : program === "nice" ? [["-n", "$X"]] : [["-o", "$X"]];
			for (const expansion of unsafe) assert.equal(readerBehindAWrapper([program, ...expansion, "cat", "notes.txt"]), undefined, `${program} ${expansion.join(" ")}`);
			const safe = program === "env" ? [["-u", '"$X"'], ["-u", "'$X'"], ["-u", "\\$X"], ["-u", '"$*"'], ["-u", "x.y"]] : program === "timeout" ? [["-k", '"$X"'], ["-v", "5"]] : program === "nice" ? [["-n", '"$X"']] : [["-o", '"$X"']];
			for (const stable of safe) assert.equal(readerBehindAWrapper([program, ...stable, "cat", "notes.txt"]), stable.length + 1, `${program} ${stable.join(" ")}`);
		}
	});
});
