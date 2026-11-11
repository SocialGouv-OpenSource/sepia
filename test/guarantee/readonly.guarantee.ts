/**
 * What the engine lets run without a question is run for real, in the real bash, under strace,
 * in a project built to be hostile: files that deny rules hide, links out of the workspace,
 * names that look like options or break patterns. The verdict is on what happened.
 *
 * These are samples sized for the test suite; `task guarantee` runs the families in full.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describe as report, FAMILIES, type FamilyOptions, type Outcome } from "./check.ts";
import { straceAvailable } from "./observe.ts";

/** A family proves something only if lines passed and were run: fewer than this means the generator or the engine changed. */
async function holds(family: string, options: FamilyOptions, atLeast: number): Promise<void> {
	const outcome: Outcome = await FAMILIES[family].run(options);
	assert.ok(outcome.passed >= atLeast, `only ${outcome.passed} of ${outcome.candidates} lines passed unasked: the family no longer tests anything`);
	assert.equal(outcome.findings.length, 0, `${outcome.findings.length} of ${outcome.passed} lines that passed unasked broke the guarantee:\n${report(outcome)}`);
}

describe("a line that runs unasked does, in the real bash, only what was promised", { skip: straceAvailable() ? false : "strace inside a user namespace is not available here" }, () => {
	it("however a hidden file is spelled", () => holds("spellings", { seed: 1, count: 2500 }, 300));
	it("whatever an unquoted glob expands to", () => holds("globs", {}, 300));
	it("whatever joins two commands", () => holds("operators", {}, 1000));
	it("with any option of a table program and any value, one line in nine", () => holds("options", { every: 9 }, 2000));
	it("for random pieces of shell text", () => holds("pieces", { seed: 1, count: 12000 }, 500));
	it("for the file commands an edit mode allows", () => holds("files", {}, 100));
});
