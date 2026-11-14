#!/usr/bin/env node
/**
 * Mutation check: prove that the tests can fail.
 *
 * For every mutation in test/mutations.mjs: plant the defect in the source, run the tests,
 * require that the named test goes red, then restore the file byte for byte. A mutation whose
 * test stays green means the guard it removes is not actually tested.
 *
 * A mutation runs the unit tests unless it names its own test files in `tests`, as the ones
 * that need a real pi session do. Of the files of the guarantee suite, which run real programs
 * by the thousand, a mutation runs the test it expects and no other.
 *
 * Usage: node scripts/mutate.mjs [filter]
 *        node scripts/mutate.mjs --names FILE    the mutations a file names, one name a line
 */

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { mutations } from "../test/mutations.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
/** The mutations of a lot, by their whole names: a name that starts another one selects itself alone. */
const named = process.argv[2] === "--names" ? new Set(readFileSync(process.argv[3], "utf8").split("\n").filter(Boolean)) : undefined;
const filter = named ? undefined : process.argv[2];
const unitTests = readdirSync(path.join(root, "test"))
	.filter((name) => name.endsWith(".test.ts"))
	.map((name) => path.join("test", name));

/** Whether a run is of the one test a mutation expects: its files are all of the guarantee suite. */
function runsItsTestAlone(testFiles) {
	return testFiles !== undefined && testFiles.every((file) => file.startsWith("test/guarantee/"));
}

function failedTests(testFiles = unitTests, expected = undefined) {
	// A name is text for the mutation and a pattern for node.
	const only = expected === undefined ? [] : [`--test-name-pattern=${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`];
	// Each run of the tests goes through the script that gives it a temporary directory of its
	// own, ends what the run left running and removes the directory: a pass is hundreds of
	// runs, and each leaves hundreds of folders.
	const run = spawnSync(process.execPath, [path.join(root, "scripts/scratch.mjs"), process.execPath, "--test", "--test-concurrency=4", "--test-reporter=tap", ...only, ...testFiles], {
		cwd: root,
		encoding: "utf8",
		// A mutant that hangs a session should fail fast rather than wait out the normal timeout.
		// A test run that never exits is ended by the script, with everything it started, and
		// counts as a mutant that did not run.
		env: { ...process.env, PI_CLAW_E2E_TIMEOUT_MS: "20000", PI_CLAW_SCRATCH_TIMEOUT_MS: String(20 * 60_000) },
		// The script itself is ended should it not answer: a last resort, which ends nothing of the
		// run and leaves its folder. Its output is kept whole: a limit on it would end the script
		// the same way as soon as a mutant made many tests fail.
		timeout: 21 * 60_000,
		killSignal: "SIGKILL",
		maxBuffer: 1024 * 1024 * 1024,
	});
	const failed = [...run.stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((match) => match[1]);
	const passed = [...run.stdout.matchAll(/^\s*ok \d+ - (.*)$/gm)].map((match) => match[1]);
	return { failed, passed, crashed: run.status !== 0 && failed.length === 0, output: run.stdout + run.stderr };
}

let survivors = 0;
const selected = mutations.filter((mutation) => (named ? named.has(mutation.name) : !filter || mutation.name.includes(filter)));
for (const name of named ?? []) {
	if (!mutations.some((mutation) => mutation.name === name)) {
		console.error(`No mutation is named "${name}"`);
		process.exit(2);
	}
}

// Every test file a selected mutation relies on must be green before anything is mutated. A
// test that is run alone must be seen to run: a name no test has selects nothing, and nothing
// fails.
const before = selected.map((mutation) => JSON.stringify(runsItsTestAlone(mutation.tests) ? [mutation.tests, mutation.expect] : [mutation.tests ?? unitTests]));
for (const run of new Set(before)) {
	const [files, expected] = JSON.parse(run);
	const baseline = failedTests(files, expected);
	const ran = expected === undefined || baseline.passed.some((name) => name.includes(expected));
	if (baseline.failed.length > 0 || baseline.crashed || !ran) {
		console.error(`Not green before mutating (${run}):\n${baseline.failed.join("\n") || baseline.output}`);
		process.exit(2);
	}
}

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
		result = failedTests(mutation.tests, runsItsTestAlone(mutation.tests) ? mutation.expect : undefined);
	} finally {
		writeFileSync(file, original);
	}
	if (readFileSync(file, "utf8") !== original) {
		console.error(`✖ ${mutation.name}: ${mutation.file} was not restored. Stopping.`);
		process.exit(2);
	}
	const killers = result.failed.filter((name) => name.includes(mutation.expect));
	if (result.crashed) {
		console.error(`✖ ${mutation.name}: the mutant did not run (syntax or import error), so it proves nothing`);
		survivors++;
	} else if (killers.length === 0) {
		console.error(`✖ ${mutation.name}: survived. No failing test matches "${mutation.expect}". Failed instead: ${result.failed.join(" | ") || "nothing"}`);
		survivors++;
	} else {
		console.log(`✔ ${mutation.name}: killed by "${killers[0]}"`);
	}
}

console.log(`\n${selected.length - survivors}/${selected.length} mutations killed`);
process.exit(survivors === 0 ? 0 : 1);
