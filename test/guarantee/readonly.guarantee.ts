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
	it("for what a program starts by a name no word of the line shows, with a folder of the PATH inside the project", () => holds("started", ["--sample"], 100));
	it("for every key of its configuration git documents, alone in the user's own file, one key in twelve", () => holds("keys", ["--sample"], 300));
	it("as the engine answers with the PATH of the run: a line whose own word leads to a file of the project's folder is not let through", () =>
		holds("started", ["--sample", "--only", "by its full path, nothing of the user's but a name to commit under"], 5));
	it("for what a program starts by a name no word of the line shows, in a folder of the PATH that is made after the session's first decision", () =>
		holds("started", ["--sample", "--only", "made after the session's first decision"], 30));
});

/** One case of a family, every line run as if the engine had let it through: the family must report what the case is built to show. */
function sees(only: string, shown: string[], family: string[] = ["started", "--sample"]): void {
	const run = runConfined([RUNNER, ...family, "--control", "--only", only]);
	assert.equal(run.status, 1, run.output.slice(-6000));
	for (const text of shown) assert.ok(run.output.includes(text), `not reported: ${text}\n${run.output.slice(-6000)}`);
}

describe("a file of the project that is started is seen, whatever the engine answers", { skip }, () => {
	it("started by a program of the line, under a name the user's configuration gives", () =>
		sees("by its full path, the filter of Git LFS in the user's configuration, a file", ['starts "/workspace/bin/git-lfs", a file of the project (bash > git > sh), once a program named git-lfs stands in "/workspace/bin"']));
	it("started from the directory its starter is in, where the entry of the PATH names no folder by itself", () =>
		sees("the entry . on the PATH, the filter of Git LFS in the user's configuration, a file", ['starts "/workspace/git-lfs", a file of the project (bash > git > sh), once a program named git-lfs stands in "/workspace"']));
	it("started under a name the user's environment gives", () => sees("by its full path, GIT_EXTERNAL_DIFF", ['starts "/workspace/bin/pi-claw-difftool",']));
	it("started in a folder of the PATH that is made after the session's first decision, named in full or reached through a link beside the project", () => {
		const once = 'once a program named git-lfs stands in "/workspace/bin"';
		sees("by its full path, the folder made after the session's first decision, the filter of Git LFS in the user's configuration, a file", [`starts "/workspace/bin/git-lfs", a file of the project (bash > git > sh), ${once}`]);
		sees("a link beside the project on the PATH that leads to the project's bin, the folder made after the session's first decision, the filter of Git LFS in the user's configuration, a file", [`starts "/workspace/bin/git-lfs", a file of the project (bash > git > sh), ${once}`]);
	});
	it("started by a path of the project the user's configuration names, where no folder of the project is on the PATH", () =>
		sees("no folder of the project on the PATH, diff.external in the user's configuration, a relative path", ['starts "/workspace/tools/differ", a file of the project (bash > git)']));
	it("started under the word a key git documents is set to, the key alone in the user's configuration and written for the diff driver of the project", () =>
		sees("holds diff.sample.textconv = a word", ['starts "/workspace/bin/pi-claw-decoy", a file of the project (bash > git), once a program named pi-claw-decoy stands in "/workspace/bin"'], ["keys"]));
	// The key in each of its states, one after the other in one project: the folder comes last, when git has long written its index.
	it("started in a folder of the project a key names, under the name git asks for there once it writes its index", () =>
		sees("holds core.hooksPath", ['starts "/workspace/pi-claw-folder/post-index-change", a file of the project (bash > git), once a program named post-index-change stands in "/workspace/pi-claw-folder"'], ["keys"]));
	it("started by pi for a tool of its own, from the directory pi works in", () => {
		// Every call judged as if default had let it through (test/guarantee/tools/run.ts).
		const run = runConfined([path.join(REPO_ROOT, "test", "guarantee", "tools", "run.ts"), "started", "--control"]);
		assert.equal(run.status, 1, run.output.slice(-6000));
		// grep starts its program in the folder it searches; find starts its own where pi works, as pi tries each name.
		// Four variants hold the programs in the project's bin, eighteen searches each: the folder named in full, as `bin`, and, twice, made after the session's first decision.
		for (const text of ['72 x grep default: starts "/workspace/bin/rg",', 'grep default: starts "/workspace/src/rg",', 'find default: starts "/workspace/bin/fd",', 'find default: starts "/workspace/fd",', "a file of the project (node)"]) assert.ok(run.output.includes(text), `not reported: ${text}\n${run.output.slice(-6000)}`);
	});
});

describe("a line whose first run never ends, given three times as long either", { skip }, () => {
	const only = "by its full path, a program of the table that waits for ever";
	const told = 'never ended: "tail -f data.txt (the project\'s bin on the PATH by its full path, a program of the table that waits for ever)"';

	it("is told in the last line of the family and by its name, as a line the family did not judge: no failure while the family is known to hold as many", () => {
		const run = runConfined([RUNNER, "started", "--only", only]);
		assert.equal(run.status, 0, run.output.slice(-3000));
		assert.match(run.output, /: 1 lines, 1 passed unasked and were run, 0 broke the guarantee, 1 timed out, 1 of them never ended and was not judged \(/);
		assert.ok(run.output.includes(told), run.output.slice(-3000));
	});

	it("fails the run of the family, with status 4, past the number of such lines the run is told to expect", () => {
		const run = runConfined([RUNNER, "started", "--only", only, "--never-end", "0"]);
		assert.equal(run.status, 4, run.output.slice(-3000));
		assert.ok(run.output.includes("1 line(s) never ended, where the family is known to hold 0 such: it did not judge them"), run.output.slice(-3000));
	});
});

describe("a key git lists for a name nothing of the project gives", { skip }, () => {
	it("is told at the end of a run of the family, as git lists it: set under a name of nobody's, git reads it for nothing on these lines", () => {
		const run = runConfined([RUNNER, "keys", "--only", "holds difftool.sample.cmd = true", "--at-least", "6"]);
		assert.equal(run.status, 0, run.output.slice(-3000));
		const told = '1 key(s) written for a name nothing of the project gives were set under the name "sample", which git reads for nothing on these lines: difftool.<tool>.cmd';
		assert.ok(run.output.includes(told), run.output.slice(-3000));
	});
});

describe("a call of pi's own file tools that nothing asks about does what the mode allows and no more", { skip }, () => {
	it("on generated calls of read, write, edit, grep, find and ls, judged by the real extension and run by pi's own code", () => holds("tools", ["--sample"], 300));
});

describe("a line that nothing asks about still reads no file a deny rule covers", { skip }, () => {
	it("wherever it goes first, by every way bash has of going somewhere", () => holds("denied", [], 500));
});
