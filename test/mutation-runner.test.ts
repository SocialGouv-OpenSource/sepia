/**
 * The mutation runner, run on a copy made of the scripts of this repository and of a guard,
 * tests and mutations of this file's own: which mutant it calls killed, which it says did not
 * run, and which mutation it refuses before it mutates anything.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";

const SCRIPTS = path.join(import.meta.dirname, "../scripts");
/** The source the mutations of this file change. */
const GUARD = "export const positive = (x: number): boolean => x > 0;\nexport const half = (x: number): number => x / 2;\n";
/** The start of a test file of the copy. */
const IMPORTS = 'import assert from "node:assert/strict";\nimport { describe, it, test } from "node:test";\nimport { half, positive } from "../probe/guard.ts";\n';
/** The mutant every case but one plants: zero is positive. */
const ZERO_IS_POSITIVE = { file: "probe/guard.ts", find: "x > 0;", replace: "x >= 0;" };

/** The carrier of a copy: a Go module of its own, with a guard, a test that holds it, and one that fails whatever the guard does. */
const GO_GUARD = "package probe\n\nfunc Positive(x int) bool { return x > 0 }\n";
const CARRIER = {
	"go.mod": "module probe\n\ngo 1.22\n",
	"guard.go": GO_GUARD,
	"guard_test.go": [
		"package probe",
		"",
		'import "testing"',
		"",
		"func TestRefusesZero(t *testing.T) {",
		"\tif Positive(0) {",
		'\t\tt.Fatal("zero is positive")',
		"\t}",
		"}",
		"",
		"func TestAlreadyRed(t *testing.T) {",
		'\tt.Fatal("red before any mutation")',
		"}",
		"",
	].join("\n"),
};
/** The mutant of the Go guard: zero is positive. */
const GO_ZERO_IS_POSITIVE = { file: "carrier/guard.go", find: "x > 0", replace: "x >= 0", runner: "go" };
/** The desktop's core of a copy: a Go module of its own, whose test is red where cgo is on, as `task desktop:test` runs it without. */
const DESKTOP = {
	"go.mod": "module probe\n\ngo 1.22\n",
	"guard.go": GO_GUARD,
	"guard_test.go": [
		"package probe",
		"",
		'import (\n\t"os"\n\t"testing"\n)',
		"",
		"func TestDesktopRefusesZero(t *testing.T) {",
		'\tif os.Getenv("CGO_ENABLED") != "0" {',
		'\t\tt.Fatal("the desktop\'s core is tested without cgo")',
		"\t}",
		"\tif Positive(0) {",
		'\t\tt.Fatal("zero is positive")',
		"\t}",
		"}",
		"",
	].join("\n"),
};
const DESKTOP_ZERO_IS_POSITIVE = { file: "desktop/guard.go", find: "x > 0", replace: "x >= 0", runner: "go" };

interface Mutation {
	name: string;
	file: string;
	find: string;
	replace: string;
	expect: string;
	tests?: string[];
	runner?: string;
}

/** A copy of the runner with the tests and the mutations of a case; `standIn` is put in the place of the script that runs the tests. */
function copyWith(tests: Record<string, string>, mutations: Mutation[], standIn?: string): string {
	const root = mkdtempSync(path.join(os.tmpdir(), "sepia-mutation-runner-"));
	for (const folder of ["scripts", "test", "probe", "carrier", "desktop"]) mkdirSync(path.join(root, folder));
	for (const name of readdirSync(SCRIPTS).filter((name) => name.endsWith(".mjs"))) copyFileSync(path.join(SCRIPTS, name), path.join(root, "scripts", name));
	if (standIn !== undefined) writeFileSync(path.join(root, "scripts", "scratch.mjs"), standIn);
	writeFileSync(path.join(root, "probe", "guard.ts"), GUARD);
	for (const [name, body] of Object.entries(CARRIER)) writeFileSync(path.join(root, "carrier", name), body);
	for (const [name, body] of Object.entries(DESKTOP)) writeFileSync(path.join(root, "desktop", name), body);
	for (const [name, body] of Object.entries(tests)) writeFileSync(path.join(root, "test", name), `${IMPORTS}${body}\n`);
	writeFileSync(path.join(root, "test", "mutations.mjs"), `export const mutations = ${JSON.stringify(mutations)};\n`);
	return root;
}

/** The Go guard of a copy, as the runner left it. */
const goGuard = (root: string): string => readFileSync(path.join(root, "carrier", "guard.go"), "utf8");

interface Ran {
	status: number | null;
	stdout: string;
	stderr: string;
	/** The source the mutations change, as the runner left it. */
	guard: string;
}

function runner(root: string): Ran {
	// A run of the tests inside this one is a run of its own, not a file of this one.
	const run = spawnSync(process.execPath, [path.join(root, "scripts", "mutate.mjs")], { cwd: root, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined }, timeout: 120_000, killSignal: "SIGKILL" });
	return { status: run.status, stdout: run.stdout, stderr: `${run.stderr}${run.error ? String(run.error) : ""}`, guard: readFileSync(path.join(root, "probe", "guard.ts"), "utf8") };
}

const said = (run: Ran): string => `status ${run.status}\n${run.stdout}${run.stderr}`;

describe("the mutation runner, on a copy made of its scripts and of a guard, tests and mutations of this file's own,", () => {
	it("kills a mutant by a test that failed in a run that failed, and restores the file", () => {
		const root = copyWith({ "plain.test.ts": 'test("refuses zero", () => assert.equal(positive(0), false));' }, [{ name: "zero is positive", ...ZERO_IS_POSITIVE, expect: "refuses zero", tests: ["test/plain.test.ts"] }]);
		const run = runner(root);
		assert.equal(run.status, 0, said(run));
		assert.match(run.stdout, /^✔ zero is positive: killed by "refuses zero"$/m);
		assert.match(run.stdout, /^1\/1 mutations killed$/m);
		assert.equal(run.guard, GUARD);
	});

	it("does not take a failing test marked todo for the death of a mutant, nor for a run that is not green: the run it fails in ends well", () => {
		// Three tests hold the expected text: the one that sees the mutant is marked todo, one marked todo fails with or without it, the third passes with it.
		const tests = [
			'test("refuses zero, a reminder of the guard", { todo: "kept as a reminder" }, () => assert.equal(positive(0), false));',
			'test("halves three into one, a wish of the guard", { todo: "a wish" }, () => assert.equal(half(3), 1));',
			'test("takes one, a test of the guard", () => assert.equal(positive(1), true));',
		].join("\n");
		const root = copyWith({ "todo.test.ts": tests }, [{ name: "zero is positive", ...ZERO_IS_POSITIVE, expect: "of the guard", tests: ["test/todo.test.ts"] }]);
		const run = runner(root);
		assert.equal(run.status, 1, said(run));
		assert.doesNotMatch(run.stdout, /killed by/, said(run));
		assert.match(run.stderr, /^✖ zero is positive: survived\. No failing test matches "of the guard"\. Marked todo, where a failure fails no run: "refuses zero, a reminder of the guard" \(kept as a reminder\), "halves three into one, a wish of the guard" \(a wish\)\. Run it with --whole /m, said(run));
		assert.match(run.stdout, /^0\/1 mutations killed$/m);
		assert.equal(run.guard, GUARD);
	});

	it("refuses, before it mutates anything, a mutation whose test is marked todo: no failure of that test fails a run", () => {
		const root = copyWith({ "todo.test.ts": 'test("refuses zero, marked todo", { todo: "kept as a reminder" }, () => assert.equal(positive(0), false));' }, [
			{ name: "zero is positive", ...ZERO_IS_POSITIVE, expect: "refuses zero, marked todo", tests: ["test/todo.test.ts"] },
		]);
		const run = runner(root);
		assert.equal(run.status, 2, said(run));
		assert.equal(run.stderr, 'Not green before mutating ("refuses zero, marked todo" of ["test/todo.test.ts"]):\nthe test of that name is marked todo (kept as a reminder): no failure of it fails a run, and none kills a mutant\n');
		assert.equal(run.stdout, "", "nothing was mutated");
	});

	it("refuses, before it mutates anything, a mutation whose test is skipped on this machine, and says so", () => {
		const root = copyWith({ "skip.test.ts": 'test("refuses minus one, skipped on this machine", { skip: "not on this machine" }, () => assert.equal(positive(-1), false));' }, [
			{ name: "minus one is positive", file: "probe/guard.ts", find: "x > 0;", replace: "x > -5;", expect: "refuses minus one, skipped on this machine", tests: ["test/skip.test.ts"] },
		]);
		const run = runner(root);
		assert.equal(run.status, 2, said(run));
		assert.equal(run.stderr, 'Not green before mutating ("refuses minus one, skipped on this machine" of ["test/skip.test.ts"]):\nthe test of that name is skipped on this machine (not on this machine): its mutation cannot be run here\n');
		assert.equal(run.stdout, "", "nothing was mutated");
	});

	it("says of a mutant that keeps a test file from loading that it did not run: a file named in the results is no test, whatever its path holds", () => {
		// The expected text is part of the path of the file, which is how the results name a file that did not load.
		const root = copyWith({ "probe-load.test.ts": 'test("probe-load halves a number", () => assert.equal(half(4), 2));' }, [
			{ name: "half is no expression", file: "probe/guard.ts", find: "x / 2;", replace: "x / 2 +;", expect: "probe-load", tests: ["test/probe-load.test.ts"] },
		]);
		const run = runner(root);
		assert.equal(run.status, 1, said(run));
		assert.doesNotMatch(run.stdout, /killed by/, said(run));
		assert.match(run.stderr, /^✖ half is no expression: the mutant did not run \(test\/probe-load\.test\.ts failed outside any test: a file that does not load, or a process that ends badly\), so it proves nothing$/m, said(run));
		assert.equal(run.guard, GUARD);
	});

	it("takes a suite for no test: a mutation that names one is refused, whichever test of the suite would fail", () => {
		const tests = 'describe("the guard of positive numbers", () => {\n\tit("refuses zero", () => assert.equal(positive(0), false));\n\tit("takes one", () => assert.equal(positive(1), true));\n});';
		const root = copyWith({ "suite.test.ts": tests }, [{ name: "zero is positive", ...ZERO_IS_POSITIVE, expect: "the guard of positive numbers", tests: ["test/suite.test.ts"] }]);
		const run = runner(root);
		assert.equal(run.status, 2, said(run));
		assert.equal(run.stderr, 'Not green before mutating ("the guard of positive numbers" of ["test/suite.test.ts"]):\nno test of that name ran\n');
		assert.equal(run.stdout, "", "nothing was mutated");
	});

	it("says of a mutant whose run ended badly with no test that failed that it did not run: a run that was ended, or one in which pi was started by its name alone", () => {
		// In the place of the script that runs the tests: the test passes with the mutant as without it, and the run of the mutant ends with the status of a run that started a bare pi.
		const standIn = [
			'import { readFileSync } from "node:fs";',
			'const mutated = readFileSync(new URL("../probe/guard.ts", import.meta.url), "utf8").includes("x >= 0;");',
			`process.stdout.write(${JSON.stringify("TAP version 13\n# Subtest: refuses zero\nok 1 - refuses zero\n  ---\n  duration_ms: 1\n  type: 'test'\n  ...\n1..1\n")});`,
			"process.exit(mutated ? 3 : 0);",
			"",
		].join("\n");
		const root = copyWith({}, [{ name: "zero is positive", ...ZERO_IS_POSITIVE, expect: "refuses zero", tests: ["test/none.test.ts"] }], standIn);
		const run = runner(root);
		assert.equal(run.status, 1, said(run));
		assert.match(run.stderr, /^✖ zero is positive: the mutant did not run \(the run ended with status 3 and no test failed\), so it proves nothing$/m, said(run));
		assert.equal(run.guard, GUARD);
	});

	it("kills no mutant in a run that ended with status 0, whatever a line of it says failed", () => {
		// In the place of the script that runs the tests: results as node writes them, the failure of the mutant under a directive this reader does not know, and a run that ends well.
		const result = (line: string): string => `TAP version 13\n# Subtest: refuses zero\n${line}\n  ---\n  duration_ms: 1\n  type: 'test'\n  ...\n1..1\n`;
		const standIn = [
			'import { readFileSync } from "node:fs";',
			'const mutated = readFileSync(new URL("../probe/guard.ts", import.meta.url), "utf8").includes("x >= 0;");',
			`process.stdout.write(mutated ? ${JSON.stringify(result("not ok 1 - refuses zero # FIXME later"))} : ${JSON.stringify(result("ok 1 - refuses zero"))});`,
			"",
		].join("\n");
		const root = copyWith({}, [{ name: "zero is positive", ...ZERO_IS_POSITIVE, expect: "refuses zero", tests: ["test/none.test.ts"] }], standIn);
		const run = runner(root);
		assert.equal(run.status, 1, said(run));
		assert.doesNotMatch(run.stdout, /killed by/, said(run));
		assert.match(run.stderr, /^✖ zero is positive: survived\. "refuses zero # FIXME later" is said to have failed in a run that ended with status 0: a mutant that fails no run is not killed\. Run it with --whole /m, said(run));
		assert.equal(run.guard, GUARD);
	});

	it("kills a mutant of the carrier's Go by the Go test that failed for it, and restores the file", () => {
		const root = copyWith({}, [{ name: "zero is positive in Go", ...GO_ZERO_IS_POSITIVE, expect: "TestRefusesZero" }]);
		const run = runner(root);
		assert.equal(run.status, 0, said(run));
		assert.match(run.stdout, /^✔ zero is positive in Go: killed by "TestRefusesZero"$/m);
		assert.equal(goGuard(root), GO_GUARD);
	});

	it("refuses, before it mutates anything, a mutation of the carrier's Go whose test fails without it: a red test kills no mutant", () => {
		const root = copyWith({}, [{ name: "zero is positive in Go", ...GO_ZERO_IS_POSITIVE, expect: "TestAlreadyRed" }]);
		const run = runner(root);
		assert.equal(run.status, 2, said(run));
		assert.equal(run.stderr, `Not green before mutating ("TestAlreadyRed" of the carrier's Go tests):\nTestAlreadyRed\n`);
		assert.equal(run.stdout, "", "nothing was mutated");
		assert.equal(goGuard(root), GO_GUARD);
	});

	it("kills a mutant of the desktop's Go by its test, run in the desktop's module without cgo, and restores the file", () => {
		const root = copyWith({}, [{ name: "zero is positive in the desktop", ...DESKTOP_ZERO_IS_POSITIVE, expect: "TestDesktopRefusesZero" }]);
		const run = runner(root);
		assert.equal(run.status, 0, said(run));
		assert.match(run.stdout, /^✔ zero is positive in the desktop: killed by "TestDesktopRefusesZero"$/m);
		assert.equal(readFileSync(path.join(root, "desktop", "guard.go"), "utf8"), GO_GUARD);
		assert.equal(goGuard(root), GO_GUARD, "the carrier's guard is not the desktop's");
	});

	it("refuses, before it mutates anything, a mutation of the desktop's Go whose test is in the carrier's module alone", () => {
		const root = copyWith({}, [{ name: "zero is positive in the desktop", ...DESKTOP_ZERO_IS_POSITIVE, expect: "TestRefusesZero" }]);
		const run = runner(root);
		assert.equal(run.status, 2, said(run));
		assert.equal(run.stderr, `Not green before mutating ("TestRefusesZero" of the desktop's Go tests):\nno test of that name ran\n`);
		assert.equal(run.stdout, "", "nothing was mutated");
	});

	it("refuses a mutation of Go in a folder that is no module it knows", () => {
		const root = copyWith({}, [{ name: "zero is positive elsewhere", ...GO_ZERO_IS_POSITIVE, file: "probe/guard.go", expect: "TestRefusesZero" }]);
		const run = runner(root);
		assert.equal(run.status, 2, said(run));
		assert.match(run.stderr, /^zero is positive elsewhere: probe\/guard\.go is in no Go module the runner knows \(carrier, desktop\)$/m);
		assert.equal(run.stdout, "", "nothing was mutated");
	});

	it("refuses, before it mutates anything, a mutation of the carrier's Go whose test no Go test is named", () => {
		const root = copyWith({}, [{ name: "zero is positive in Go", ...GO_ZERO_IS_POSITIVE, expect: "TestNobody" }]);
		const run = runner(root);
		assert.equal(run.status, 2, said(run));
		assert.equal(run.stderr, `Not green before mutating ("TestNobody" of the carrier's Go tests):\nno test of that name ran\n`);
		assert.equal(run.stdout, "", "nothing was mutated");
	});
});
