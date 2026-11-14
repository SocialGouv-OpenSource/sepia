/**
 * What pi contacts without being asked. Its traffic is pointed at a local proxy that lets
 * nothing out and counts the attempts.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { piStart, REPO_ROOT, shellLine } from "../pi-under-test.ts";
import { createSandbox, Session } from "./harness.ts";

const SCRIPT = path.join(REPO_ROOT, "scripts", "egress.mjs");
const egress = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { ...process.env, PI_CLAW_EGRESS_SECONDS: "6" } });

/** The check run on a launcher a test makes, each start watched for some seconds. */
function egressOf(launcher: string, seconds: number): { status: number | null; stdout: string; stderr: string } {
	const run = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", env: { ...process.env, PI_CLAW_EGRESS_SECONDS: String(seconds), PI_CLAW_PI_UNDER_TEST: launcher } });
	return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

/** A program a test puts in the place of pi. */
function launcherThat(does: string): string {
	const launcher = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-launcher-")), "launcher");
	writeFileSync(launcher, `#!/bin/sh\n${does}\n`);
	chmodSync(launcher, 0o755);
	return launcher;
}

describe("what pi contacts on its own", () => {
	it("is asked of the pi under test, at both starts: the launcher the environment names, on a terminal and bare", () => {
		const starts = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-starts-")), "starts.log");
		// A launcher that writes down how it is started, then is the pi under test.
		const launcher = launcherThat(`if [ -t 0 ]; then where=terminal; else where=bare; fi\nprintf '%s\\n' "$where: $*" >> ${shellLine([starts])}\nexec ${piStart().line} "$@"`);
		const run = egressOf(launcher, 6);
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.deepEqual(readFileSync(starts, "utf8").split("\n").filter(Boolean), ["terminal: ", "bare: --mode rpc --no-session"]);
	});

	it("is not counted for a pi that ended by itself: a launcher that fails at once, the launcher of a checkout where pi is not installed", () => {
		const fails = egressOf(launcherThat('echo "the launcher fell over" >&2\nexit 7'), 6);
		assert.equal(fails.status, 3, fails.stdout + fails.stderr);
		assert.match(fails.stderr, /did not come up at the interactive start: it ended by itself after less than 6 s \(status 7\)\. Its output: "the launcher fell over/);
		assert.doesNotMatch(fails.stdout + fails.stderr, /connection attempt/);
		// The launcher of this repository, in a checkout where `task setup` has not run.
		const checkout = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-checkout-"));
		mkdirSync(path.join(checkout, "bin"));
		copyFileSync(path.join(REPO_ROOT, "bin", "pi"), path.join(checkout, "bin", "launcher"));
		const notSetUp = egressOf(path.join(checkout, "bin", "launcher"), 6);
		assert.equal(notSetUp.status, 3, notSetUp.stdout + notSetUp.stderr);
		assert.match(notSetUp.stderr, /did not come up at the interactive start: it ended by itself after less than 6 s \(status 127\)\. Its output: "pi: no pi is installed beside this launcher/);
		assert.doesNotMatch(notSetUp.stdout + notSetUp.stderr, /connection attempt/);
	});

	it("is not counted for a start on a terminal that draws no interface: a program that waits there is not a pi that came up", () => {
		// On a terminal it waits; started bare it is the pi under test.
		const run = egressOf(launcherThat(`if [ -t 0 ]; then exec sleep 60; fi\nexec ${piStart().line} "$@"`), 3);
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not come up at the interactive start: it drew no interface on its terminal for 3 s/);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
	});

	it("is not counted for a bare start that leaves an RPC command without a response: a program that stays up is not a pi that came up", () => {
		// On a terminal it is the pi under test; started bare it waits.
		const run = egressOf(launcherThat(`if [ -t 0 ]; then exec ${piStart().line} "$@"; fi\nexec sleep 60`), 6);
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not come up at the bare RPC start: it left the RPC command get_state without a response for 6 s/);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
	});

	it("takes for the response of a bare start a record that is one, to the command it sent, and a success: what else a program writes is shown, on both outputs, and not counted", () => {
		const written = [
			"no record at all",
			JSON.stringify({ id: "another", type: "response", command: "get_state", success: true }),
			JSON.stringify({ id: "egress", type: "response", command: "get_state", success: false, error: "refused" }),
			JSON.stringify({ id: "egress", type: "extension_ui_request", success: true }),
		];
		// On a terminal it is the pi under test; started bare it writes these lines, then stays up.
		const run = egressOf(launcherThat(`if [ -t 0 ]; then exec ${piStart().line} "$@"; fi\nprintf '%s\\n' ${shellLine(written)}\necho "said on the error output" >&2\nexec sleep 60`), 6);
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not come up at the bare RPC start: it left the RPC command get_state without a response for 6 s\. Its output: "no record at all\\n.*"; its error output: "said on the error output\\n"$/m);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
	});

	it("is not counted when a start cannot be made: no program gives pi a terminal", () => {
		// A PATH that holds no program: `script`, which gives the interactive start its terminal, is not found.
		const nowhere = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-no-programs-"));
		const run = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", env: { ...process.env, PI_CLAW_EGRESS_SECONDS: "3", PATH: nowhere } });
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not come up at the interactive start: it could not be started: spawn script ENOENT/);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
	});

	it("is nothing at an interactive start with the shipped defaults", () => {
		const run = egress();
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.match(run.stdout, /interactive: 0 connection attempts/);
	});

	it("is pi's own behaviour again when the switch is turned off", () => {
		const run = egress("--online");
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.match(run.stdout, /interactive: [1-9]\d* connection attempts/);
		assert.match(run.stdout, /pi\.dev/);
	});

	it("is nothing when a subagent starts", async () => {
		const attempts: string[] = [];
		const sink = createServer((request, response) => {
			attempts.push(`${request.method} ${request.url}`);
			response.writeHead(503).end();
		});
		sink.on("connect", (request, socket) => {
			attempts.push(`CONNECT ${request.url}`);
			socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
		});
		await new Promise<void>((resolve) => sink.listen(0, "127.0.0.1", resolve));
		const proxy = `http://127.0.0.1:${(sink.address() as AddressInfo).port}`;
		const sandbox = createSandbox({ script: { lead: [{ tool: "agent", args: { agent: "explore", task: "look" } }, { text: "done" }], "explore-1": [{ text: "looked" }] } });
		// Nothing in the environment says "offline", and one provider looks configured.
		delete sandbox.env.PI_OFFLINE;
		Object.assign(sandbox.env, { HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy, NO_PROXY: "", no_proxy: "", ZAI_API_KEY: "dummy-key-for-the-egress-check" });
		const session = new Session(sandbox, () => undefined);
		try {
			// The session under test is itself started bare in RPC mode: it asks for its model
			// catalogs before any package loads. That shows the sink works, and is over before
			// the subagent starts.
			await new Promise((resolve) => setTimeout(resolve, 4000));
			const before = attempts.length;
			assert.ok(before > 0, "the session's own start should have reached the sink");
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults[0].text, "looked");
			await new Promise((resolve) => setTimeout(resolve, 2000));
			assert.deepEqual(attempts.slice(before), []);
		} finally {
			await session.close();
			sink.close();
		}
	});
});
