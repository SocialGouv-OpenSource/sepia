/**
 * The engine takes some forms of a line for ones that change no file by themselves: the
 * header of a loop, the end of a block, an assignment, and a few builtins of bash
 * (`BUILTINS_THAT_CHANGE_NO_FILE`). That is a claim about bash, and it is held against bash:
 * each form is run in the bash of the PATH and in the host's, in a folder of the run with a
 * home and a temporary directory of its own.
 *
 * Two observers look at each run. The folders are listed before and after, name by name, with
 * what each file holds. And where the machine has strace, the run is traced: no call that
 * opens a file to write, makes, removes, renames or links one, or changes its mode may
 * succeed. Lines that do write are run the same way, and both observers must see them.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { BUILTINS_THAT_CHANGE_NO_FILE, runsNothingThatWrites } from "../extensions/permissions/bash-analysis.ts";

/** Each builtin of the list with lines that run it, the ways people write it. */
const BUILTINS: Readonly<Record<string, readonly string[]>> = {
	":": [":", ": a b c", ': "$HOME" *.txt', "for f in a b; do :; done"],
	true: ["true", "true a b", "while true; do break; done"],
	false: ["false", "false || :", "until false; do break; done", "if false; then :; fi"],
	break: ["for f in a b; do break; done", "while :; do break 1; done", "break"],
	continue: ["for f in a b; do continue; done", "for f in a b; do for g in c d; do continue 2; done; done", "continue"],
	wait: ["wait", "sleep 0 & wait", "sleep 0 & wait $!", "sleep 0 & sleep 0 & wait -n", "wait 99999999"],
	shift: ["f() { shift; echo \"$1\"; }; f a b", "f() { shift 2; }; f a b c", "shift"],
	return: ["f() { return 3; }; f", "f() { return; }; f; f", "return 1"],
	read: [
		"read -r a b < in.txt",
		"read a",
		"read -r line",
		"IFS= read -r line < in.txt",
		"IFS=, read -r a b c < in.txt",
		"while read -r l; do :; done < in.txt",
		"while IFS= read -r l; do continue; done < in.txt",
		"read -ra words < in.txt",
		"read -n 1 key < in.txt",
		"read -t 1 x < /dev/null",
		"read -d '' all < in.txt",
		"read -p 'name: ' x",
		"read -s secret",
		"cat in.txt | while read -r a b; do :; done",
		"read",
	],
};

/** The forms that run no command of their own: a header, the end of a block, reserved words, assignments. */
const NO_COMMAND: readonly string[] = [
	"for f in a b; do :; done",
	"for f in *.txt; do :; done",
	"for f; do :; done",
	"for ((i = 0; i < 3; i++)); do :; done",
	"select x in a b; do break; done",
	"case x in x) :;; y|z) :;; *) :;; esac",
	'case "$HOME" in /*) :;; esac',
	"if true; then :; elif false; then :; else :; fi",
	"while false; do :; done",
	"until true; do :; done",
	"{ :; }",
	"! true",
	"time true",
	"time -p true",
	"function g { :; }; g",
	"function g() { :; }",
	"x=1",
	"x=1 y=2",
	"x+=a",
	"list=(a b c)",
	"x=$HOME/y",
];

/** Lines that write, each with the same forms: what the observers must see. */
const WRITES: readonly string[] = [": > made.txt", "read -r x < in.txt > made.txt", "x=1 > made.txt", "for f in a; do :; done > made.txt", "while read -r l; do echo x; done < in.txt >> log.txt", "mkdir made", "true; rm in.txt", "wait; mv in.txt other.txt", "false; ln -s in.txt link"];

/** Both bash: the one the PATH finds, and the host's when it is another. */
function shells(): string[] {
	const found = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
	const files = [found, "/bin/bash"].filter((file) => file !== "" && existsSync(file));
	return files.filter((file, index) => files.findIndex((other) => realpathSync(other) === realpathSync(file)) === index);
}

const STRACE = spawnSync("sh", ["-c", "command -v strace"], { encoding: "utf8" }).stdout.trim();
/** The calls that change a file, a folder or a name, and the ones that may open a file to write. strace is told to pass over the ones a machine does not have. */
const CHANGING = ["creat", "mkdir", "mkdirat", "rmdir", "unlink", "unlinkat", "rename", "renameat", "renameat2", "link", "linkat", "symlink", "symlinkat", "truncate", "ftruncate", "chmod", "fchmod", "fchmodat", "chown", "fchown", "fchownat", "lchown", "mknod", "mknodat", "utime", "utimes", "utimensat", "futimesat", "setxattr", "lsetxattr", "fsetxattr"];
const OPENING = ["open", "openat", "openat2"];

/** Everything a folder holds, name by name: the kind of each entry, and what a file or a link holds. */
function listed(folder: string): string[] {
	const found: string[] = [];
	const walk = (directory: string) => {
		for (const name of readdirSync(directory).sort()) {
			const entry = path.join(directory, name);
			const stat = lstatSync(entry);
			const shown = path.relative(folder, entry);
			if (stat.isDirectory()) {
				found.push(`${shown}/`);
				walk(entry);
			} else if (stat.isSymbolicLink()) found.push(`${shown} -> ${readlinkSync(entry)}`);
			else found.push(`${shown} ${stat.mode.toString(8)} ${JSON.stringify(readFileSync(entry, "utf8"))}`);
		}
	};
	walk(folder);
	return found;
}

/** What a line did when a shell ran it in a folder of its own: how the folders differ afterwards, and the calls of its trace that changed a file. */
function ran(shell: string, line: string, scratch: string): { differs: boolean; calls: string[]; traced: boolean } {
	const root = mkdtempSync(path.join(scratch, "run-"));
	const folders = ["work", "home", "tmp", "trace"].map((name) => path.join(root, name));
	for (const folder of folders) mkdirSync(folder);
	const [work, home, tmp, trace] = folders;
	for (const [name, content] of [["in.txt", "first second third\nlast\n"], ["a.txt", "a\n"], ["b.txt", "b\n"]]) writeFileSync(path.join(work, name), content);
	const before = [work, home, tmp].map(listed);
	const environment = { PATH: process.env.PATH ?? "", HOME: home, TMPDIR: tmp, LC_ALL: "C" };
	const traced = STRACE !== "";
	const command = traced ? [STRACE, "-ff", "-qq", "-o", path.join(trace, "calls"), "-e", `trace=${[...CHANGING, ...OPENING].map((call) => `?${call}`).join(",")}`, shell, "--norc", "--noprofile", "-c", line] : [shell, "--norc", "--noprofile", "-c", line];
	// What the line reads is a file: a line that reads nothing ends before anything could be written to a pipe.
	writeFileSync(path.join(root, "typed"), "typed words\n");
	const typed = openSync(path.join(root, "typed"), "r");
	const run = spawnSync(command[0], command.slice(1), { cwd: work, env: environment, stdio: [typed, "pipe", "pipe"], encoding: "utf8", timeout: 20_000 });
	closeSync(typed);
	assert.equal(run.error, undefined, `${shell} could not be started for: ${line}`);
	const after = [work, home, tmp].map(listed);
	const calls: string[] = [];
	for (const file of traced ? readdirSync(trace) : []) {
		for (const call of readFileSync(path.join(trace, file), "utf8").split("\n")) {
			const name = /^([a-z0-9_]+)\(/.exec(call)?.[1];
			// A call that failed changed nothing; a file opened is one written when the flags say so, and no device is a file of the run.
			if (name === undefined || !/\)\s+= \d+/.test(call)) continue;
			if (CHANGING.includes(name)) calls.push(call);
			else if (OPENING.includes(name) && /O_(?:WRONLY|RDWR|CREAT|TRUNC|APPEND)/.test(call) && !/"\/dev\//.test(call)) calls.push(call);
		}
	}
	return { differs: JSON.stringify(before) !== JSON.stringify(after), calls, traced };
}

describe("the forms of a line taken for ones that change no file, run in bash", () => {
	const scratch = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-changes-no-file-")));
	const both = shells();

	it("finds a bash to run them in, and a line for each builtin of the list", () => {
		assert.ok(both.length > 0, "no bash on this machine: the list is unproven here");
		assert.deepEqual([...BUILTINS_THAT_CHANGE_NO_FILE].sort(), Object.keys(BUILTINS).sort(), "a builtin of the list has no line here, or a line here is for a builtin the list does not hold");
		for (const [name, lines] of Object.entries(BUILTINS)) assert.ok(lines.length > 0 && lines.every((line) => line.split(/[^A-Za-z:]+/).includes(name)), `no line runs ${name}`);
	});

	it("sees a line that writes, by the folders and by the trace: the same forms with a redirection to a file, and programs that make, remove and rename", () => {
		for (const shell of both) {
			for (const line of WRITES) {
				const { differs, calls, traced } = ran(shell, line, scratch);
				assert.equal(differs, true, `${shell}: the folders are as they were after: ${line}`);
				if (traced) assert.ok(calls.length > 0, `${shell}: the trace holds no call that changes a file for: ${line}`);
			}
		}
	});

	for (const [name, lines] of Object.entries(BUILTINS)) {
		it(`${name} writes no file, whatever it is given`, (t) => {
			for (const shell of both) {
				for (const line of lines) {
					const { differs, calls, traced } = ran(shell, line, scratch);
					assert.deepEqual([differs, calls], [false, []], `${shell}: ${line}`);
					if (!traced) t.diagnostic(`no strace on this machine: ${line} was judged on the folders alone`);
				}
			}
		});
	}

	it("a header, the end of a block, the reserved words in front of a command and an assignment write no file", () => {
		for (const shell of both) {
			for (const line of NO_COMMAND) {
				const { differs, calls } = ran(shell, line, scratch);
				assert.deepEqual([differs, calls], [false, []], `${shell}: ${line}`);
			}
		}
	});

	it("are the forms the analysis reads so: the builtins of the list behind reserved words and assignments, and no read told its descriptor", () => {
		for (const words of [[":"], ["do", ":"], ["then", "true", "x"], ["while", "read", "-r", "l"], ["while", "IFS=", "read", "-r", "l"], ["!", "false"], ["time", "-p", "wait"], ["{", "return", "1"], ["function", "g", "{", "shift"], ["x=1"], ["x=1", "y=2"], ["do"], ["done"], ["fi"], ["esac"], ["for", "f", "in", "a"], ["select", "x", "in", "a"], ["case", "x", "in"], ["function", "g"]]) {
			assert.equal(runsNothingThatWrites(words), true, words.join(" "));
		}
		for (const words of [["read", "-u", "3", "l"], ["while", "read", "-ru3", "l"], ["do", "touch", "x"], ["while", "make"], ["x=1", "make"], ["done", "x"], ["echo", "done"], ["coproc", "read", "x"], ["time", "make"], ["function", "g", "{", "make"], ["mapfile", "-t", "lines"], ["eval", ":"], ["exec", "true"], ["source", "x"], ["cd", "x"], ["export", "x=1"]]) {
			assert.equal(runsNothingThatWrites(words), false, words.join(" "));
		}
	});
});
