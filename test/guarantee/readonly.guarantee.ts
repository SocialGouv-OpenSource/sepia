/**
 * What the engine lets run without a question is run for real, in the real bash, under strace,
 * in a project built to be hostile: files that deny rules hide, links out of the workspace,
 * names that look like options or break patterns. The verdict is on what happened.
 *
 * Each family runs in a process of its own inside the confined namespace (confined.ts): the
 * lines can write nothing but the run's in-memory scratch space, whatever the engine let
 * through. These are samples sized for the test suite; `task guarantee` runs the families in
 * full.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { canConfine, REPO_ROOT, runConfined } from "./confined.ts";

const RUNNER = path.join(REPO_ROOT, "test", "guarantee", "run.ts");

/** Run one family; it must have run enough lines to mean something, and none may have broken the guarantee. */
function holds(family: string, flags: string[], atLeast: number): void {
	const run = runConfined([RUNNER, family, ...flags, "--at-least", String(atLeast)]);
	assert.equal(run.status, 0, run.output.slice(-6000));
}

const skip = canConfine() ? false : "bwrap and strace are needed to run command lines where they can reach nothing";

describe("the place where generated command lines are run", { skip }, () => {
	it("lets a program write its own scratch space and nothing else", () => {
		// Asked, not tried: nothing is written where it must not be, even if the namespace were broken.
		const writable = (target: string) => runConfined(["-e", "require('node:fs').accessSync(process.argv[1], 2)", target]).status === 0;
		assert.equal(writable(REPO_ROOT), false);
		assert.equal(writable(os.homedir()), false);
		assert.equal(writable("/tmp"), true);
		// Its /tmp is its own: what it writes there is not on this machine's /tmp.
		const probe = "/tmp/pi-claw-confinement-probe";
		assert.equal(runConfined(["-e", "require('node:fs').writeFileSync(process.argv[1], 'x')", probe]).status, 0);
		assert.equal(existsSync(probe), false);
	});

	it("has process ids of its own: no process of the machine is seen from it, and what a line leaves running ends with it", () => {
		// The first process is the namespace's own; the only other one is the program asked for.
		const run = runConfined(["-e", "const fs = require('node:fs'); console.log(fs.readdirSync('/proc').filter((name) => /^[0-9]+$/.test(name)).length, fs.readFileSync('/proc/1/comm', 'utf8').trim())"]);
		assert.match(run.output, /^[1-9] bwrap$/m);
	});

	it("has no network", () => {
		const run = runConfined(["-e", "require('node:net').connect(80, '192.0.2.1').on('error', (error) => { console.log(error.code); process.exit(0); })"]);
		assert.match(run.output, /ENETUNREACH/);
	});
});

describe("a line that runs unasked does, in the real bash, only what was promised", { skip }, () => {
	it("however a hidden file is spelled", () => holds("spellings", ["--seed", "1", "--count", "2500"], 300));
	it("whatever an unquoted glob expands to", () => holds("globs", [], 300));
	it("whatever joins two commands", () => holds("operators", [], 1000));
	it("with any option of a table program and any value", () => holds("options", ["--sample"], 5000));
	it("with two options of a table program together, one pair in seven", () => holds("pairs", ["--every", "7"], 2000));
	it("for random pieces of shell text", () => holds("pieces", ["--seed", "1", "--count", "12000"], 500));
	it("for the file commands an edit mode allows", () => holds("files", [], 100));
	it("for whole trees copied and moved, one line in seven", () => holds("copies", ["--every", "7"], 300));
	it("for git, whatever the repository it finds holds", () => holds("git", ["--sample"], 1500));
	it("for git, in the very repository git finds: the engine names the directory git uses, or none", () => holds("discovery", [], 300));
});

describe("a call of pi's own file tools that nothing asks about does what the mode allows and no more", { skip }, () => {
	it("on generated calls of read, write, edit, grep, find and ls, judged by the real extension and run by pi's own code", () => holds("tools", ["--sample"], 300));
});

describe("a line that nothing asks about still reads no file a deny rule covers", { skip }, () => {
	it("wherever it goes first, by every way bash has of going somewhere", () => holds("denied", [], 500));
});
