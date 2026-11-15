/**
 * Which operand a `cp`, an `mv` or an `ln` writes is read off its words by a grammar of the
 * program: every option it takes, with how each takes its value, and every beginning of a
 * long option it takes for that option. A grammar that misses an option with a value of its
 * own takes that value for an operand, and names the wrong one as written.
 *
 * This holds the grammar against the installed programs: the ones the PATH finds, and the
 * host's in `/bin` when they are others. Each option their `--help` lists, each beginning of
 * each long option and each letter is handed to the program, which says what it takes it
 * for, and to the reading, which must say the same. A program that is not installed is
 * skipped: the grammar is then unproven here.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { type TransferProgram, transferOptions, transferRead } from "../extensions/permissions/bash-analysis.ts";

const PROGRAMS: readonly TransferProgram[] = ["cp", "mv", "ln"];

/** The files a name stands for: the one the PATH finds and the host's, once each, by the name each is started under: one file may be several programs. */
function installed(program: string): string[] {
	const found = spawnSync("sh", ["-c", `command -v ${program}`], { encoding: "utf8" }).stdout.trim();
	const files = [found, `/bin/${program}`].filter((file) => file !== "" && existsSync(file));
	return files.filter((file, index) => files.findIndex((other) => realpathSync(other) === realpathSync(file)) === index);
}

/** What a program says of its words, in the language its messages are compared in, from an empty directory of the run. */
function says(file: string, args: readonly string[], cwd: string, environment: Record<string, string> = {}): { status: number | null; output: string } {
	const run = spawnSync(file, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10_000, env: { PATH: process.env.PATH ?? "", LC_ALL: "C", ...environment } });
	return { status: run.status, output: `${run.stdout ?? ""}${run.stderr ?? ""}` };
}

/** How a program takes a word that starts with a dash, read off what it answers when it is given that word alone. */
type Taken = "flag" | "value" | "ambiguous" | "none";
function takenByTheProgram(file: string, option: string, cwd: string): Taken {
	const { status, output } = says(file, [option], cwd);
	// Asked for its help or its version, the program prints it and ends well.
	if (status === 0) return "flag";
	if (/is ambiguous/.test(output)) return "ambiguous";
	if (/unrecogni[sz]ed option|invalid option/.test(output)) return "none";
	return /requires an argument/.test(output) ? "value" : "flag";
}

/** How the reading takes the same word, in front of three operands: a flag leaves them all, an option with a value of its own takes the first. */
function takenByTheReading(program: TransferProgram, option: string): Taken {
	const words = [program, option, "a", "b", "c"];
	const roles = transferRead(words, words, () => false, program === "ln")?.roles;
	if (roles === undefined) return "none";
	// The first word behind it is its value, the directory to write into included, or the first of three operands.
	return roles.sources.includes("a") ? "flag" : "value";
}

/** The options a `--help` lists, each with how its line says it takes a value: `-S, --suffix=SUFFIX`, `--backup[=CONTROL]`, `-R, -r, --recursive`. */
function listedByHelp(help: string): { option: string; kind: "flag" | "value" | "optional" }[] {
	const listed: { option: string; kind: "flag" | "value" | "optional" }[] = [];
	for (const line of help.split("\n")) {
		// The line of an option starts within a few columns; a line that goes on with the words of another one starts further in.
		const options = /^ {2,8}((?:-[A-Za-z](?:,? +|$))*)(?:(--[a-z][a-z-]*)(\[=[A-Z_]+\]|=[A-Z_]+)?)?/.exec(line);
		if (options === null || (options[1] === "" && options[2] === undefined)) continue;
		const kind = options[3] === undefined ? "flag" : options[3].startsWith("[") ? "optional" : "value";
		for (const short of options[1].match(/-[A-Za-z]/g) ?? []) listed.push({ option: short, kind: kind === "optional" ? "flag" : kind });
		if (options[2] !== undefined) listed.push({ option: options[2], kind });
	}
	return listed;
}

describe("the options a cp, an mv and an ln are read with, held against the installed programs", () => {
	const scratch = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-transfer-grammar-")));
	const empty = path.join(scratch, "empty");
	mkdirSync(empty);

	it("finds a program to compare with for each of the three", () => {
		for (const program of PROGRAMS) assert.ok(installed(program).length > 0, `no ${program} on this machine: its grammar is unproven here`);
	});

	for (const program of PROGRAMS) {
		const ours = transferOptions().filter((entry) => entry.program === program);
		for (const file of installed(program)) {
			const version = says(file, ["--version"], empty).output.split("\n")[0];

			it(`${program} lists every option of ${file} (${version}), each with the way it takes its value`, () => {
				const listed = listedByHelp(says(file, ["--help"], empty).output);
				assert.ok(listed.length >= 14, `only ${listed.length} options read off the help of ${file}`);
				const unknown = listed.filter(({ option, kind }) => !ours.some((entry) => entry.option === option && entry.kind === kind)).map(({ option, kind }) => `${option} (${kind})`);
				assert.deepEqual(unknown, [], "options of the program the grammar does not hold, or holds with another way of taking a value");
			});

			it(`${program} takes each beginning of a long option as ${file} does: for the option it names alone, for none when it names several or no option`, () => {
				const names = [...new Set([...ours.map((entry) => entry.option), ...listedByHelp(says(file, ["--help"], empty).output).map((entry) => entry.option)])].filter((option) => option.startsWith("--"));
				const otherwise: string[] = [];
				let ambiguous = 0;
				for (const name of names) {
					for (let length = 3; length <= name.length; length++) {
						const beginning = name.slice(0, length);
						const theirs = takenByTheProgram(file, beginning, empty);
						if (theirs === "ambiguous") ambiguous++;
						// A beginning the program takes for several options, or for none, tells the reading nothing of its roles.
						const expected = theirs === "ambiguous" ? "none" : theirs;
						const read = takenByTheReading(program, beginning);
						// An option of the grammar this version of the program lacks is one it refuses: the line then writes nothing.
						if (read !== expected && !(theirs === "none" && read !== "none")) otherwise.push(`${beginning}: the program ${theirs}, the reading ${read}`);
					}
				}
				assert.deepEqual(otherwise, []);
				assert.ok(ambiguous > 0, "no beginning was ambiguous for the program: the comparison holds nothing of them");
			});

			it(`${program} takes a value behind \`=\` where ${file} does, for each long option written in full`, () => {
				const otherwise: string[] = [];
				for (const { option } of ours.filter((entry) => entry.option.startsWith("--"))) {
					const theirs = says(file, [`${option}=x`], empty).output;
					if (/unrecogni[sz]ed option/.test(theirs)) continue;
					const refused = /doesn't allow an argument/.test(theirs);
					const words = [program, `${option}=x`, "a", "b", "c"];
					const read = transferRead(words, words, () => false, program === "ln")?.roles === undefined;
					if (refused !== read) otherwise.push(`${option}=x: the program ${refused ? "refuses" : "takes"} the value, the reading ${read ? "refuses" : "takes"} it`);
				}
				assert.deepEqual(otherwise, []);
			});

			it(`${program} takes each letter as ${file} does: a flag, an option with a value of its own, or no option`, () => {
				const otherwise: string[] = [];
				for (const letter of "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ") {
					const theirs = takenByTheProgram(file, `-${letter}`, empty);
					const read = takenByTheReading(program, `-${letter}`);
					if (read !== theirs && !(theirs === "none" && read !== "none")) otherwise.push(`-${letter}: the program ${theirs}, the reading ${read}`);
				}
				assert.deepEqual(otherwise, []);
			});

			it(`${program} of ${file} reads an option behind an operand, and takes it for an operand once POSIXLY_CORRECT is in its environment`, () => {
				// `x d -S y`: the suffix `y` and one source put into the folder `d`; or four operands, the last of which is no folder.
				const put = (environment: Record<string, string>): boolean => {
					const folder = mkdtempSync(path.join(scratch, "posix-"));
					for (const name of ["x", "y"]) writeFileSync(path.join(folder, name), "x\n");
					mkdirSync(path.join(folder, "d"));
					says(file, [...(program === "ln" ? ["-s"] : []), "x", "d", "-S", "y"], folder, environment);
					return lstatSync(path.join(folder, "d/x"), { throwIfNoEntry: false }) !== undefined;
				};
				assert.equal(put({}), true, "an option behind the operands is read as one");
				assert.equal(put({ POSIXLY_CORRECT: "1" }), false, "with POSIXLY_CORRECT every word behind the first operand is an operand");
			});
		}
	}
});
