/**
 * What a run of node's test runner says of its tests, read from the output of its TAP
 * reporter, and what the mutation runner makes of it.
 *
 * A line of results names a test, a suite or a file, and may end with a directive. A test
 * marked todo or skipped fails no run, whatever it did: it is neither one seen to pass nor one
 * that failed. A suite is no test. A file is named there when its process failed outside any
 * test: it did not load, or it ended badly. A name is read as the reporter writes it, `#` and
 * `\` behind a backslash, so that ` # ` in a line starts a directive. A directive this does
 * not know stays in the name: the status of the run still decides what a failure is worth.
 */
import * as path from "node:path";

/** A line of results: its indentation, whether it passed, and what follows the number. */
const RESULT = /^( *)(not ok|ok) \d+ - (.*)$/;
/** The directive at the end of a line of results, and the reason given with it. */
const DIRECTIVE = /^(.*?) # (SKIP|TODO)(?: (.*))?$/;

/**
 * The tests of a run by what became of them. `files` are the test files the run was given and
 * `root` the directory it ran in: a name that is one of them is a file, not a test.
 */
export function resultsOf(tap, files, root) {
	const given = new Set(files.map((file) => path.resolve(root, file)));
	const results = { failed: [], passed: [], skipped: [], todo: [], filesFailed: [] };
	const lines = tap.split("\n");
	for (let at = 0; at < lines.length; at++) {
		const line = RESULT.exec(lines[at]);
		if (line === null) continue;
		const [, indent, status, rest] = line;
		// What a result is follows it, between `---` and `...`, two columns in.
		let suite = false;
		if (lines[at + 1] === `${indent}  ---`) {
			for (let below = at + 2; below < lines.length && lines[below] !== `${indent}  ...`; below++) suite ||= lines[below] === `${indent}  type: 'suite'`;
		}
		if (suite) continue;
		const marked = DIRECTIVE.exec(rest);
		if (marked !== null) {
			(marked[2] === "SKIP" ? results.skipped : results.todo).push({ name: marked[1], reason: marked[3] ?? "no reason given" });
			continue;
		}
		if (indent === "" && given.has(path.resolve(root, rest))) {
			if (status === "not ok") results.filesFailed.push(rest);
			continue;
		}
		(status === "ok" ? results.passed : results.failed).push(rest);
	}
	return results;
}

/** The tests of a list whose name holds a text, each with the reason it was marked for. */
const marked = (tests, text) => tests.filter((test) => test.name.includes(text)).map((test) => `"${test.name}" (${test.reason})`);

/**
 * Why a run made before anything is mutated cannot be relied on, or nothing. `run` is the
 * results of the run with its `status` and its `output`; `expected` is the text the name of
 * the one test to run holds, or nothing when every test of the files ran.
 */
export function notGreen(run, expected) {
	if (run.failed.length > 0) return run.failed.join("\n");
	if (run.status !== 0 || run.filesFailed.length > 0) return run.output;
	if (expected === undefined || run.passed.some((name) => name.includes(expected))) return undefined;
	const skipped = run.skipped.find((test) => test.name.includes(expected));
	if (skipped !== undefined) return `the test of that name is skipped on this machine (${skipped.reason}): its mutation cannot be run here`;
	const todo = run.todo.find((test) => test.name.includes(expected));
	if (todo !== undefined) return `the test of that name is marked todo (${todo.reason}): no failure of it fails a run, and none kills a mutant`;
	return "no test of that name ran";
}

/**
 * What a run of the tests on a mutant makes of the mutant: `killedBy` the test that failed for
 * it, or why it `didNotRun`, or what there is to say of one that `survived`. A mutant is
 * killed by a failing test whose name holds `expect`, in a run that failed: a gate reads the
 * status of a run, and a test that fails no run kills nothing.
 */
export function verdictOf(run, expect) {
	const killers = run.failed.filter((name) => name.includes(expect));
	if (killers.length > 0 && run.status !== 0) return { killedBy: killers[0] };
	if (killers.length > 0) return { survived: `"${killers[0]}" is said to have failed in a run that ended with status 0: a mutant that fails no run is not killed.` };
	if (run.filesFailed.length > 0) return { didNotRun: `${run.filesFailed.join(", ")} failed outside any test: a file that does not load, or a process that ends badly` };
	// A run that was ended, or in which `pi` was started by its name alone, fails with no test that did.
	if (run.status !== 0 && run.failed.length === 0) return { didNotRun: `the run ended with status ${run.status} and no test failed` };
	const todo = marked(run.todo, expect);
	const skipped = marked(run.skipped, expect);
	return {
		survived: [
			`No failing test matches "${expect}".`,
			...(todo.length > 0 ? [`Marked todo, where a failure fails no run: ${todo.join(", ")}.`] : []),
			...(skipped.length > 0 ? [`Skipped on this machine: ${skipped.join(", ")}.`] : []),
		].join(" "),
	};
}
