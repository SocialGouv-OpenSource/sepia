#!/usr/bin/env node
/**
 * Mutation check: prove that the tests can fail.
 *
 * For every mutation in test/mutations.mjs: plant the defect in the source, run the test the
 * mutation expects to go red, require that it does, then restore the file byte for byte. A
 * mutation whose test stays green means the guard it removes is not actually tested.
 *
 * A mutation looks for its test among the unit tests unless it names its own test files in
 * `tests`, as the ones that need a real pi session do. Of those files it runs the tests whose
 * name holds its `expect` and no other: a pass is a thousand runs, and the whole unit suite
 * is a minute. Each such test is first seen to run and pass alone, before anything is mutated.
 *
 * What a run says of its tests is read by scripts/tap-results.mjs. A mutant is killed by a
 * test of the expected name that failed, in a run that ended with a failure status. A test
 * marked todo or skipped is neither seen to pass nor failed, a suite is no test, and a test
 * file that did not load is a mutant that did not run. A mutation whose test is skipped on
 * this machine, or marked todo, is refused before anything is mutated.
 *
 * A mutation of Go (`runner: "go"`) runs `go test -run` on the one test its `expect` names, in
 * the Go module its file is in — the carrier's (`carrier/`) or the desktop's core (`desktop/`,
 * without cgo, as `task desktop:test` runs it) — and is killed the same way: a mutant that does
 * not compile did not run, and that test is first seen to run and pass alone.
 *
 * Usage: node scripts/mutate.mjs [--whole] [filter]
 *        node scripts/mutate.mjs [--whole] --names FILE    the mutations a file names, one name a line
 *
 * `--whole` runs every test of the files, as a look at what else a mutant breaks.
 */

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { mutations } from "../test/mutations.mjs";
import { notGreen, resultsOf, verdictOf } from "./tap-results.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const given = process.argv.slice(2);
const whole = given.includes("--whole");
const words = given.filter((word) => word !== "--whole");
/** The mutations of a lot, by their whole names: a name that starts another one selects itself alone. */
const named = words[0] === "--names" ? new Set(readFileSync(words[1], "utf8").split("\n").filter(Boolean)) : undefined;
const filter = named ? undefined : words[0];
const unitTests = readdirSync(path.join(root, "test"))
	.filter((name) => name.endsWith(".test.ts"))
	.map((name) => path.join("test", name));

/** What a run of the tests of some files says of them, with its status and its output: all the tests, or the ones whose name holds a text. */
function testsRun(testFiles, expected) {
	// A name is text for the mutation and a pattern for node, which reads one that starts with a slash as written between slashes.
	const only = expected === undefined ? [] : [`--test-name-pattern=(?:${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`];
	// Each run of the tests goes through the script that gives it a temporary directory of its
	// own, ends what the run left running and removes the directory: a pass is hundreds of
	// runs, and each leaves hundreds of folders.
	const run = spawnSync(process.execPath, [path.join(root, "scripts/scratch.mjs"), process.execPath, "--test", "--test-concurrency=4", "--test-reporter=tap", ...only, ...testFiles], {
		cwd: root,
		encoding: "utf8",
		// A mutant that hangs a session should fail fast rather than wait out the normal timeout.
		// A test run that never exits is ended by the script, with everything it started, and
		// counts as a mutant that did not run.
		env: { ...process.env, SEPIA_E2E_TIMEOUT_MS: "20000", SEPIA_SCRATCH_TIMEOUT_MS: String(20 * 60_000) },
		// The script itself is ended should it not answer: a last resort, which ends nothing of the
		// run and leaves its folder. Its output is kept whole: a limit on it would end the script
		// the same way as soon as a mutant made many tests fail.
		timeout: 21 * 60_000,
		killSignal: "SIGKILL",
		maxBuffer: 1024 * 1024 * 1024,
	});
	return { ...resultsOf(run.stdout, testFiles, root), status: run.status, output: run.stdout + run.stderr };
}

/** The Go modules a mutation may name, by their folder, with what their tests are run with. */
const GO_MODULES = new Map([
	["carrier", {}],
	["desktop", { CGO_ENABLED: "0", GOPROXY: "off" }],
]);

/** The Go module of a mutation: the folder its file is in. */
const goModuleOf = (mutation) => mutation.file.split("/")[0];

/** What a run of one of the Go tests of a module says, as a run of the unit tests says it: the tests that passed, failed or were skipped, and whether the package built at all. */
function goRun(module, expected) {
	const run = spawnSync("go", ["test", "-C", module, "-count=1", "-v", "-run", `^${expected}$`, "./..."], {
		cwd: root,
		env: { ...process.env, ...GO_MODULES.get(module) },
		encoding: "utf8",
		timeout: 10 * 60_000,
		maxBuffer: 64 * 1024 * 1024,
	});
	const output = `${run.stdout}${run.stderr}`;
	const said = (verdict) => [...output.matchAll(new RegExp(`^\\s*--- ${verdict}: (\\S+)`, "gm"))].map((match) => match[1]);
	// A package that does not build ran no test: the mutant proves nothing, and the mutation is wrong.
	const built = !/\[build failed\]/.test(output);
	return {
		failed: said("FAIL"),
		passed: said("PASS"),
		skipped: said("SKIP").map((name) => ({ name, reason: "the Go test skips itself" })),
		todo: [],
		filesFailed: built ? [] : [module],
		status: run.status,
		output,
	};
}

/** What a mutation runs: its files, and of them the tests it expects unless every test is asked for. */
const filesOf = (mutation) => mutation.tests ?? unitTests;
const expectedOf = (mutation) => (whole ? undefined : mutation.expect);

let survivors = 0;
const selected = mutations.filter((mutation) => (named ? named.has(mutation.name) : !filter || mutation.name.includes(filter)));
for (const name of named ?? []) {
	if (!mutations.some((mutation) => mutation.name === name)) {
		console.error(`No mutation is named "${name}"`);
		process.exit(2);
	}
}

// A mutation of Go names a file of a module the runner knows.
for (const mutation of selected) {
	if (mutation.runner === "go" && !GO_MODULES.has(goModuleOf(mutation))) {
		console.error(`${mutation.name}: ${mutation.file} is in no Go module the runner knows (${[...GO_MODULES.keys()].join(", ")})`);
		process.exit(2);
	}
}

// What a selected mutation relies on must be green before anything is mutated: its files, or
// the test it expects, run alone as the mutant will be. A test that is run alone must be seen
// to run and pass: a name no test has selects nothing, and nothing fails; a test that is
// skipped on this machine, or marked todo, fails no run. Every run that is not green is told
// before the check stops. A Go test is held to the same: a Go test that fails
// without the mutant would otherwise kill it.
const before = new Set(selected.map((mutation) => JSON.stringify(mutation.runner === "go" ? ["go", mutation.expect, goModuleOf(mutation)] : [filesOf(mutation), expectedOf(mutation)])));
let refused = 0;
for (const run of before) {
	// A run of every test has no name to look for: JSON keeps that as null.
	const [files, name, module] = JSON.parse(run);
	const expected = name ?? undefined;
	const go = files === "go";
	const why = notGreen(go ? goRun(module, expected) : testsRun(files, expected), expected);
	if (why !== undefined) {
		const what = go ? `"${expected}" of the ${module}'s Go tests` : expected === undefined ? JSON.stringify(files) : `"${expected}" of ${files.length > 3 ? `${files.length} files` : JSON.stringify(files)}`;
		console.error(`Not green before mutating (${what}):\n${why}`);
		refused++;
	}
}
if (refused > 0) process.exit(2);

for (const mutation of selected) {
	const file = path.join(root, mutation.file);
	const original = readFileSync(file, "utf8");
	const occurrences = original.split(mutation.find).length - 1;
	if (occurrences !== 1) {
		console.error(`✖ ${mutation.name}: expected exactly one occurrence of the text to mutate in ${mutation.file}, found ${occurrences}`);
		survivors++;
		continue;
	}
	let result;
	try {
		// A function, so that `$` in the replacement is text and not a pattern of String.replace.
		writeFileSync(file, original.replace(mutation.find, () => mutation.replace));
		result = mutation.runner === "go" ? goRun(goModuleOf(mutation), mutation.expect) : testsRun(filesOf(mutation), expectedOf(mutation));
	} finally {
		writeFileSync(file, original);
	}
	if (readFileSync(file, "utf8") !== original) {
		console.error(`✖ ${mutation.name}: ${mutation.file} was not restored. Stopping.`);
		process.exit(2);
	}
	const verdict = verdictOf(result, mutation.expect);
	if (verdict.killedBy !== undefined) {
		console.log(`✔ ${mutation.name}: killed by "${verdict.killedBy}"`);
	} else if (verdict.didNotRun !== undefined) {
		console.error(`✖ ${mutation.name}: the mutant did not run (${verdict.didNotRun}), so it proves nothing`);
		survivors++;
	} else {
		const instead = whole ? `Failed instead: ${result.failed.join(" | ") || "nothing"}` : "Run it with --whole to see what else the mutant breaks";
		console.error(`✖ ${mutation.name}: survived. ${verdict.survived} ${instead}`);
		survivors++;
	}
}

console.log(`\n${selected.length - survivors}/${selected.length} mutations killed`);
process.exit(survivors === 0 ? 0 : 1);
