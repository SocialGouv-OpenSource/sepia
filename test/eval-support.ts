/**
 * What the tests of the pilot's runner share: a stand-in for the rule that judges a run, the bwrap
 * the checker's tests run under, and copies of the corpus a test may change.
 *
 * The stand-in is no description of the rule: it reads a refusal from a marker a test writes
 * (`REFUSED-QUOTA: …`, `REFUSED-AUTH: …`) where test/real/classify.ts reads the provider's own
 * texts. The public command line runs the real classifier without this test double.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { ClassifyStop, StopOutcome, StopReceipt } from "../eval/classify.ts";
import { copyTree } from "../eval/tree.ts";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CORPUS = path.join(REPO_ROOT, "eval", "corpus");
export const CONFIGS = path.join(REPO_ROOT, "eval", "configs");

/** A stand-in for test/real/classify.ts's `classify`, on markers of the tests' own. */
export const standInClassify: ClassifyStop = (outcome: StopOutcome): StopReceipt => {
	const failedChecks = outcome.checks.filter(([, held]) => !held).map(([what]) => what);
	const base = { scenario: outcome.scenario, model: outcome.model, durationMs: outcome.durationMs, failedChecks };
	const threw = outcome.sessionError !== undefined;
	if (!threw && outcome.checks.length > 0 && failedChecks.length === 0) return { ...base, status: "held", reason: "all-checks-held" };
	for (const text of [outcome.lastAnswerStop?.stopReason === "error" ? outcome.lastAnswerStop.errorMessage : undefined, threw ? outcome.sessionError?.split("\n", 1)[0] : undefined]) {
		if (text?.startsWith("REFUSED-QUOTA:")) return { ...base, status: "blocked", reason: "provider-quota" };
		if (text?.startsWith("REFUSED-AUTH:")) return { ...base, status: "blocked", reason: "provider-auth" };
	}
	if (threw) return { ...base, status: "failed", reason: "session-error" };
	return { ...base, status: "failed", reason: outcome.checks.length === 0 ? "no-check" : "check-failed" };
};

/**
 * The bwrap of the tests: the one `SEPIA_EVAL_BWRAP` names with the sha256 `SEPIA_EVAL_BWRAP_SHA256`
 * gives, else the host's `/usr/bin/bwrap` with the sha256 it has now. A machine with neither fails
 * the tests that need it: the checker never runs unconfined.
 */
export function testBwrap(): { program: string; sha256: string } {
	const named = process.env.SEPIA_EVAL_BWRAP;
	if (named !== undefined) {
		const sha256 = process.env.SEPIA_EVAL_BWRAP_SHA256;
		if (sha256 === undefined) throw new Error("SEPIA_EVAL_BWRAP is set without SEPIA_EVAL_BWRAP_SHA256");
		return { program: named, sha256 };
	}
	const program = "/usr/bin/bwrap";
	return { program, sha256: createHash("sha256").update(readFileSync(program)).digest("hex") };
}

/** A folder of the test's own under the run's temporary directory. */
export function scratch(prefix: string): string {
	return mkdtempSync(path.join(os.tmpdir(), `sepia-eval-test-${prefix}-`));
}

/** A copy of the corpus a test may change, with each task file passed through `edit`. */
export function corpusCopy(edit: (task: Record<string, unknown>) => void = () => {}): string {
	const folder = path.join(scratch("corpus"), "corpus");
	mkdirSync(folder);
	const copied = copyTree(CORPUS, folder);
	if (copied.bounded || copied.leftOut > 0) throw new Error("The corpus could not be copied whole");
	for (const id of ["fix-range-sum", "rename-greeting", "test-parse-duration"]) {
		const file = path.join(folder, "tasks", `${id}.json`);
		const task = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
		edit(task);
		writeFileSync(file, `${JSON.stringify(task, null, 2)}\n`);
	}
	return folder;
}
