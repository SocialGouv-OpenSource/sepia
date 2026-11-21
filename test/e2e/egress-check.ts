/**
 * scripts/egress.mjs as a test starts it: on the pi under test, or on a program the test puts
 * in the place of pi by the launcher it names.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { REPO_ROOT, shellLine } from "../pi-under-test.ts";

export const SCRIPT = path.join(REPO_ROOT, "scripts", "egress.mjs");
/** Two starts, each with a readiness deadline, an observation window and as long again to end, plus setup slack. */
export const atMost = (seconds: number, readySeconds: number) => ({ timeout: (2 * readySeconds + 4 * seconds + 30) * 1000, killSignal: "SIGKILL" as const });

export const timingEnv = (seconds: number, readySeconds: number) => ({ PI_CLAW_EGRESS_SECONDS: String(seconds), PI_CLAW_EGRESS_READY_SECONDS: String(readySeconds) });

/** The check run on a launcher a test makes, with explicit observation and readiness budgets. */
export function egressOf(launcher: string, seconds: number, readySeconds: number, overrides: NodeJS.ProcessEnv = {}): { status: number | null; stdout: string; stderr: string } {
	const run = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", env: { ...process.env, ...timingEnv(seconds, readySeconds), PI_CLAW_PI_UNDER_TEST: launcher, ...overrides }, ...atMost(seconds, readySeconds) });
	return { status: run.status, stdout: run.stdout, stderr: `${run.stderr}${run.error ? String(run.error) : ""}` };
}

/** A program a test puts in the place of pi. */
export function launcherThat(does: string): string {
	const launcher = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-launcher-")), "launcher");
	writeFileSync(launcher, `#!/bin/sh\n${does}\n`);
	chmodSync(launcher, 0o755);
	return launcher;
}

/**
 * A launcher for a program of node that comes up as pi does at both starts, the paste mode
 * taken on a terminal and a response to each RPC command, then runs `does`, which finds
 * whether the start is bare in `bare`. `through` are words put in front of node.
 * `readyAfterMs` delays both readiness signals; `imports` are named imports for the fixture.
 * `beforeReady` runs before either signal.
 */
export function comesUpAsPiThen(does: string, through: string[] = [], readyAfterMs = 0, imports: string[] = [], beforeReady = ""): string {
	const program = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-program-")), "comes-up-as-pi.mjs");
	writeFileSync(
		program,
		[
			...imports,
			'const bare = process.argv.includes("rpc");',
			beforeReady,
			"setInterval(() => {}, 1000);",
			"function afterReady() {",
			does,
			"}",
			"function ready() {",
			'if (!bare) { process.stdout.write("\\x1b[?2004h"); afterReady(); return; }',
			'let buffer = "";',
			'process.stdin.on("data", (chunk) => {',
			"	buffer += chunk;",
			'	for (let at = buffer.indexOf("\\n"); at >= 0; at = buffer.indexOf("\\n")) {',
			"		const line = buffer.slice(0, at);",
			"		buffer = buffer.slice(at + 1);",
			'		if (!line) continue;',
			'		process.stdout.write(JSON.stringify({ type: "response", id: JSON.parse(line).id, success: true }) + "\\n");',
			"		afterReady();",
			"	}",
			"});",
			"}",
			readyAfterMs === 0 ? "ready();" : `setTimeout(ready, ${readyAfterMs});`,
			"",
		].join("\n"),
	);
	return launcherThat(`exec ${shellLine([...through, process.execPath, program])} "$@"`);
}

/** The lines the check printed for a start, from its title to the next blank line. */
export function countedAt(start: string, stdout: string): string[] {
	const lines = stdout.split("\n");
	const from = lines.findIndex((line) => line.startsWith(`${start}: `));
	return from < 0 ? [] : lines.slice(from, lines.indexOf("", from));
}

export const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
