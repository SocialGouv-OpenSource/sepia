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
import { mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { separateValueOptions } from "../extensions/permissions/bash-analysis.ts";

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
