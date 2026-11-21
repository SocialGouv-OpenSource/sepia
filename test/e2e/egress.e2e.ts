/**
 * What pi contacts without being asked, as scripts/egress.mjs counts it: each start under
 * strace, behind a proxy of its own that lets nothing out. Here the check runs on the pi under
 * test, and on launchers that are not a pi that came up; what it counts beside the proxy, and
 * for which start, is held in test/e2e/egress-check.e2e.ts.
 *
 * The last test, of a subagent's start, counts otherwise: through a proxy of its own alone,
 * with no trace. It sees the HTTP and HTTPS requests that follow the proxy of the environment,
 * and nothing that goes beside it: a socket opened to an address, a lookup of a name, a
 * program told to ignore the proxy.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { LAUNCHER_CARRIES_THE_PACKAGE, piStart, REPO_ROOT, shellLine } from "../pi-under-test.ts";
import { atMost, comesUpAsPiThen, countedAt, egressOf, launcherThat, SCRIPT, timingEnv } from "./egress-check.ts";
import { createSandbox, Session } from "./harness.ts";

const egress = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { ...process.env, ...timingEnv(6, 12) }, ...atMost(6, 12) });

describe("what pi contacts on its own", () => {
	it("is asked of the pi under test, at both starts: the launcher the environment names, on a terminal and bare", () => {
		const starts = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-starts-")), "starts.log");
		// A launcher that writes down how it is started, then is the pi under test.
		const launcher = launcherThat(`if [ -t 0 ]; then where=terminal; else where=bare; fi\nprintf '%s\\n' "$where: $*" >> ${shellLine([starts])}\nexec ${piStart().line} "$@"`);
		const run = egressOf(launcher, 6, 12);
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.deepEqual(readFileSync(starts, "utf8").split("\n").filter(Boolean), ["terminal: ", "bare: --mode rpc --no-session"]);
	});

	it("accepts readiness later than the observation budget at both starts", () => {
		const run = egressOf(comesUpAsPiThen("", [], 3600), 3, 8);
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.deepEqual(countedAt("interactive", run.stdout), ["interactive: 0 connection attempts"]);
		assert.deepEqual(countedAt("rpc, started bare by another program", run.stdout), ["rpc, started bare by another program: 0 connection attempts"]);
	});

	it("counts loopback connections before readiness and inside the full window after each readiness signal", () => {
		const connect = `setTimeout(() => connectLoopback(bare ? 9 : 8), 2100);`;
		const beforeReady = `function connectLoopback(port) {
	const socket = connectTo(port, "127.0.0.1");
	socket.on("error", () => {});
	socket.setTimeout(300, () => socket.destroy());
}
connectLoopback(bare ? 7 : 6);`;
		const run = egressOf(comesUpAsPiThen(connect, [], 1700, ['import { connect as connectTo } from "node:net";'], beforeReady), 3, 8);
		assert.equal(run.status, 1, run.stdout + run.stderr);
		assert.deepEqual(countedAt("interactive", run.stdout), [
			"interactive: 2 connection attempts",
			"  1 x connect 127.0.0.1:6 (not through the proxy)",
			"  1 x connect 127.0.0.1:8 (not through the proxy)",
		]);
		assert.deepEqual(countedAt("rpc, started bare by another program", run.stdout), [
			"rpc, started bare by another program: 2 connection attempts",
			"  1 x connect 127.0.0.1:7 (not through the proxy)",
			"  1 x connect 127.0.0.1:9 (not through the proxy)",
			"  (startup catalog requests can precede package loading; PI_OFFLINE=1 or --offline disables those requests)",
		]);
	});

	for (const start of ["interactive", "bare RPC"]) {
		it(`does not count an early exit from the ${start} observation window after readiness`, () => {
			// The exit falls after the original launch-relative deadline, but before observation ends.
			const early = `if (bare === ${start === "bare RPC"}) setTimeout(() => process.exit(7), 2000);`;
			const run = egressOf(comesUpAsPiThen(early, [], 1500), 3, 3);
			assert.equal(run.status, 3, run.stdout + run.stderr);
			assert.match(run.stderr, new RegExp(`did not complete the ${start} observation: it ended by itself during the 3 s observation window \\(status 7\\)`));
			assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
		});
	}

	for (const start of ["interactive", "bare RPC"]) {
		it(`does not count the ${start} observation when the launcher exits but leaves a traced descendant`, () => {
			const early = `if (bare === ${start === "bare RPC"}) setTimeout(() => {
	const descendant = spawn("/bin/sleep", ["15"], { detached: true, stdio: "ignore" });
	descendant.unref();
	process.exit(7);
}, 500);`;
			const run = egressOf(comesUpAsPiThen(early, [], 0, ['import { spawn } from "node:child_process";']), 3, 5);
			assert.equal(run.status, 3, run.stdout + run.stderr);
			assert.match(run.stderr, new RegExp(`did not complete the ${start} observation: it ended by itself during the 3 s observation window \\(status 7\\)`));
			assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
		});
	}

	it("is not counted for a pi that ended by itself: a launcher that fails at once, the launcher of a checkout where pi is not installed", () => {
		const fails = egressOf(launcherThat('echo "the launcher fell over" >&2\nexit 7'), 6, 3);
		assert.equal(fails.status, 3, fails.stdout + fails.stderr);
		assert.match(fails.stderr, /did not come up at the interactive start: it ended by itself before readiness \(status 7\)\. Its output: "the launcher fell over/);
		assert.doesNotMatch(fails.stdout + fails.stderr, /connection attempt/);
		// The launcher of this repository, in a checkout where `task setup` has not run.
		const checkout = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-checkout-"));
		mkdirSync(path.join(checkout, "bin"));
		copyFileSync(path.join(REPO_ROOT, "bin", "pi"), path.join(checkout, "bin", "launcher"));
		const notSetUp = egressOf(path.join(checkout, "bin", "launcher"), 6, 3);
		assert.equal(notSetUp.status, 3, notSetUp.stdout + notSetUp.stderr);
		assert.match(notSetUp.stderr, /did not come up at the interactive start: it ended by itself before readiness \(status 127\)\. Its output: "pi: no pi is installed beside this launcher/);
		assert.doesNotMatch(notSetUp.stdout + notSetUp.stderr, /connection attempt/);
	});

	it("is not counted for a start on a terminal that draws no interface: a program that waits there is not a pi that came up", () => {
		// Ordinary output reaches the readiness detector without drawing the interface.
		const run = egressOf(launcherThat('printf "starting\\n"\nexec /bin/sleep 60'), 2, 3);
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not come up at the interactive start: it drew no interface on its terminal for 3 s/);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
	});

	it("is not counted for a bare start that leaves an RPC command without a response: a program that stays up is not a pi that came up", () => {
		const run = egressOf(launcherThat('if [ -t 0 ]; then printf "\\033[?2004h"; fi\nexec /bin/sleep 60'), 2, 4);
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not come up at the bare RPC start: it left the RPC command get_state without a response for 4 s/);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
	});

	it("takes for the response of a bare start a record that is one, to the command it sent, and a success: what else a program writes is shown, on both outputs, and not counted", () => {
		const written = [
			"no record at all",
			JSON.stringify({ id: "another", type: "response", command: "get_state", success: true }),
			JSON.stringify({ id: "egress", type: "response", command: "get_state", success: false, error: "refused" }),
			JSON.stringify({ id: "egress", type: "extension_ui_request", success: true }),
		];
		const partial = JSON.stringify({ id: "egress", type: "response", command: "get_state", success: true });
		// The last response has valid JSON but no LF to complete its record.
		const run = egressOf(launcherThat(`if [ -t 0 ]; then printf '\\033[?2004h'; else\nprintf '%s\\n' ${shellLine(written)}\nprintf '%s' ${shellLine([partial])}\necho "said on the error output" >&2\nfi\nexec /bin/sleep 60`), 2, 4);
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not come up at the bare RPC start: it left the RPC command get_state without a response for 4 s\. Its output: "no record at all\\n.*"; its error output: "said on the error output\\n"$/m);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
	});

	it("is not counted when a start cannot be made: no program gives pi a terminal", () => {
		// A PATH that holds strace and no other program: `script`, which gives the interactive start its terminal, is not found.
		const only = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-strace-alone-"));
		symlinkSync(spawnSync("sh", ["-c", "command -v strace"], { encoding: "utf8" }).stdout.trim(), path.join(only, "strace"));
		const run = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", env: { ...process.env, ...timingEnv(6, 3), PATH: only }, ...atMost(6, 3) });
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not come up at the interactive start: it ended by itself before readiness \(status 1\)\. Its output: ""; its error output: "strace: [^"]*script/);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
	});

	it("is nothing at an interactive start with the shipped defaults", () => {
		const run = egress();
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.match(run.stdout, /interactive: 0 connection attempts/);
		// The check says what it counts, and what it does not see.
		assert.match(run.stdout, /^Counted, for each start and until every process it left has ended: what reached the proxy its environment names, and each connect, sendto, sendmsg and sendmmsg to an IPv4 or IPv6 address beside that proxy, a loopback one included\.$/m);
		assert.match(run.stdout, /^Not seen: what a pi that is left running does after the 6 s a start is watched for after readiness; what a unix socket leads to; a connection made through io_uring; what another program of the machine does for pi without being started by it; what a process that was killed would have done later\.$/m);
	});

	it("is pi's own behaviour again when the switch is turned off", () => {
		const run = egress("--online");
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.match(run.stdout, /interactive: [1-9]\d* connection attempts/);
		assert.match(run.stdout, /pi\.dev/);
	});

	// With the standalone binary the session never reaches out at its start: the carrier writes
	// the offline switch into the environment it execs, before any package loads. Its own starts
	// are what scripts/egress.mjs measures, and there is no start of this session to measure here.
	it("is nothing when a subagent starts", { skip: LAUNCHER_CARRIES_THE_PACKAGE ? "the launcher of the pi under test sets the offline switch itself: no start of this session reaches out" : false }, async () => {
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
