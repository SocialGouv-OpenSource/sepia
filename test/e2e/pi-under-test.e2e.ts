/**
 * The pi the sessions of this suite start is the one test/pi-under-test.ts gives. With another
 * launcher named in the environment, a run in print mode, a session over RPC and a terminal
 * all go through it: that is what lets a gate run the suite through another launcher.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { PI_UNDER_TEST, REPO_ROOT, shellLine } from "../pi-under-test.ts";

describe("the pi a session of the suite starts", () => {
	it("goes through the launcher the environment names: in print mode, over RPC and on a terminal", () => {
		const place = mkdtempSync(path.join(os.tmpdir(), "pi-claw-launcher-"));
		const starts = path.join(place, "starts.log");
		// A launcher that writes down what it is started with, then is the pi under test.
		const launcher = path.join(place, "launcher");
		writeFileSync(launcher, `#!/bin/sh\nprintf '%s\\n' "$*" >> ${shellLine({ command: starts, args: [] })}\nexec ${shellLine(PI_UNDER_TEST)} "$@"\n`);
		chmodSync(launcher, 0o755);
		const run = spawnSync(process.execPath, [path.join(REPO_ROOT, "test", "fixtures", "sessions-of-the-suite.ts")], {
			encoding: "utf8",
			env: { ...process.env, PI_CLAW_PI_UNDER_TEST: launcher },
			timeout: 150_000,
			killSignal: "SIGKILL",
		});
		assert.equal(`${run.status}: ${run.stdout.trim()}`, "0: ran", run.stderr);
		assert.deepEqual(readFileSync(starts, "utf8").split("\n").filter(Boolean), [
			"--mode json -p --no-session --model fake/main go",
			"--mode rpc --no-session --model fake/main",
			"--model fake/main --no-session",
		]);
	});
});
