/**
 * What scripts/egress.mjs counts, held on programs put in the place of pi: one that reaches
 * out beside the proxy, one that reaches out once it is told to end, one that does not end;
 * and what the check needs to count at all.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { shellLine } from "../pi-under-test.ts";
import { alive, atMost, comesUpAsPiThen, countedAt, egressOf, launcherThat, SCRIPT, timingEnv } from "./egress-check.ts";

describe("what a start reaches, as the egress check counts it,", () => {
	it("is counted beside the proxy too, for every process of a start: a connection to an address, one over IPv6, datagrams, one to a resolver on a loopback address, the connection of another program its launcher starts; a unix socket the start reached is named and not counted", { skip: spawnSync("unshare", ["-rn", "true"]).status !== 0 ? "this user has no namespace without network to keep what the program sends on the machine" : false }, () => {
		const socket = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-egress-socket-")), "listening.sock");
		// On a terminal it reaches out as a program that knows no proxy does. In a namespace without network, nothing leaves.
		const reachesOut = [
			"if (!bare) setTimeout(() => {",
			'	const quiet = (socket) => socket.on("error", () => {});',
			'	quiet(connect(443, "192.0.2.10"));',
			'	quiet(connect(443, "2001:db8::1"));',
			'	const udp = quiet(createSocket("udp4"));',
			// Three datagrams handed over at once, which the library may send by one call.
			'	for (const address of ["192.0.2.53", "192.0.2.54", "127.0.0.53"]) udp.send("x", 53, address, () => {});',
			`	createServer().listen(${JSON.stringify(socket)}, () => quiet(connect(${JSON.stringify(socket)})));`,
			"}, 300);",
		].join("\n");
		// Beside it, on a terminal, the launcher starts another program, which connects to an address too.
		const beside = path.join(path.dirname(socket), "connects.cjs");
		writeFileSync(beside, 'require("node:net").connect(8443, "192.0.2.20").on("error", () => {});\n');
		const withAnotherProgram = ["unshare", "-rn", "sh", "-c", 'if [ -t 0 ]; then "$1" "$2" & fi; shift 2; exec "$@"', "sh", process.execPath, beside];
		const run = egressOf(comesUpAsPiThen(reachesOut, withAnotherProgram, 0, ['import { connect, createServer } from "node:net";', 'import { createSocket } from "node:dgram";']), 4, 5);
		assert.equal(run.status, 1, run.stdout + run.stderr);
		const notThrough = (line: string): RegExp => new RegExp(`^ {2}1 x ${line} \\(not through the proxy\\)$`);
		const counted = countedAt("interactive", run.stdout);
		const expected = [
			/^interactive: 6 connection attempts$/,
			notThrough("connect 192\\.0\\.2\\.10:443"),
			notThrough("connect \\[2001:db8::1\\]:443"),
			notThrough("send(?:to|msg|mmsg) 192\\.0\\.2\\.53:53"),
			notThrough("send(?:to|msg|mmsg) 192\\.0\\.2\\.54:53"),
			notThrough("send(?:to|msg|mmsg) 127\\.0\\.0\\.53:53"),
			notThrough("connect 192\\.0\\.2\\.20:8443"),
			new RegExp(`^ {2}reached, and not counted: the unix socket ${JSON.stringify(socket).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
		];
		for (const line of expected) assert.equal(counted.filter((printed) => line.test(printed)).length, 1, `${line} in\n${counted.join("\n")}`);
		assert.equal(counted.length, expected.length, counted.join("\n"));
		assert.deepEqual(countedAt("rpc, started bare by another program", run.stdout), ["rpc, started bare by another program: 0 connection attempts"]);
		assert.match(run.stderr, /^pi reached out on its own at an interactive start\.$/m);
	});

	it("is credited to the start that made it, what a pi does once it is told to end included: a request through the proxy and a datagram beside it, a second and a half after the terminal went; and a connection to the proxy that asks for nothing is counted", () => {
		const late = [
			"const proxy = new URL(process.env.HTTPS_PROXY);",
			// At its start on a terminal: a connection to the proxy that sends nothing, then goes.
			"if (!bare) connect(Number(proxy.port), proxy.hostname, function () { this.destroy(); });",
			"let told = false;",
			"const once = () => {",
			"	if (told) return;",
			"	told = true;",
			"	setTimeout(() => {",
			// A loopback address where nothing listens: the datagram goes nowhere.
			'		createSocket("udp4").send("x", 9, "127.0.0.1", () => {',
			'			const socket = connect(Number(proxy.port), proxy.hostname, () => socket.write("CONNECT telemetry.example:443 HTTP/1.1\\r\\nHost: telemetry.example:443\\r\\n\\r\\n"));',
			'			socket.on("data", () => process.exit(0));',
			'			socket.on("error", () => process.exit(0));',
			"		});",
			"	}, 1500);",
			"};",
			// Started bare it ends as it is told to.
			'if (!bare) for (const signal of ["SIGTERM", "SIGHUP"]) process.on(signal, once);',
		].join("\n");
		const run = egressOf(comesUpAsPiThen(late, [], 0, ['import { connect } from "node:net";', 'import { createSocket } from "node:dgram";']), 3, 5);
		assert.equal(run.status, 1, run.stdout + run.stderr);
		assert.deepEqual(countedAt("interactive", run.stdout).map((line) => line.replace(/sendto|sendmmsg/, "sendmsg")), [
			"interactive: 3 connection attempts",
			"  1 x a connection to the proxy that sent no request it could read",
			"  1 x CONNECT telemetry.example:443",
			"  1 x sendmsg 127.0.0.1:9 (not through the proxy)",
		]);
		assert.deepEqual(countedAt("rpc, started bare by another program", run.stdout), ["rpc, started bare by another program: 0 connection attempts"]);
	});

	it("ends what a start left when it does not end once it is told to, after as long again as it was watched, and says so: no process of a start is left behind the check", async () => {
		const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-egress-pid-"));
		const pid = path.join(folder, "pid"), program = path.join(folder, "stays.mjs");
		// script may kill its foreground child before the check's grace expires. A traced
		// descendant in its own session survives that terminal cleanup and tests our kill.
		writeFileSync(program, [
			'import { writeFileSync } from "node:fs";',
			'for (const signal of ["SIGTERM", "SIGHUP"]) process.on(signal, () => {});',
			'setInterval(() => {}, 1000);',
			`writeFileSync(${JSON.stringify(pid)}, String(process.pid));`,
			'process.send("ready");',
		].join("\n"));
		const beforeReady = `if (!bare) await new Promise((resolve, reject) => {
			const child = spawn(process.execPath, [${JSON.stringify(program)}], { detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"] });
			child.once("error", reject);
			child.once("exit", () => reject(new Error("fixture exited before readiness")));
			child.once("message", (message) => {
				if (message !== "ready") return reject(new Error("fixture readiness refused"));
				child.disconnect(); child.unref(); resolve();
			});
		});`;
		const run = egressOf(comesUpAsPiThen("", [], 0, ['import { spawn } from "node:child_process";'], beforeReady), 3, 5);
		const left = Number(readFileSync(pid, "utf8"));
		assert.ok(Number.isSafeInteger(left) && left > 1, "invalid fixture PID");
		try {
			assert.equal(run.status, 0, run.stdout + run.stderr);
			assert.deepEqual(countedAt("interactive", run.stdout), ["interactive: 0 connection attempts", "  not ended 3 s after it was told to end: what it left was killed, and what that would have done later is not seen"]);
			assert.deepEqual(countedAt("rpc, started bare by another program", run.stdout), ["rpc, started bare by another program: 0 connection attempts"]);
			// The namespace init reaps the orphan asynchronously after strace's exit.
			for (let attempt = 0; attempt < 100 && alive(left); attempt++) await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(alive(left), false, "the process the interactive start left is still running");
		} finally {
			if (alive(left)) process.kill(left, "SIGKILL");
		}
	});

	for (const variable of ["SEPIA_EGRESS_SECONDS", "SEPIA_EGRESS_READY_SECONDS"]) {
		it(`rejects invalid explicit values of ${variable} before starting strace`, () => {
			const unused = mkdtempSync(path.join(os.tmpdir(), "sepia-egress-no-programs-"));
			const launcher = launcherThat("exit 7");
			for (const value of ["", "0", "-1", "NaN", "Infinity", "0.0009", "2147483.648"]) {
				const run = egressOf(launcher, 2, 4, { PATH: unused, [variable]: value });
				assert.deepEqual([run.status, run.stdout], [2, ""], run.stderr);
				assert.match(run.stderr, new RegExp(`^${variable} must specify a timer delay`, "m"), JSON.stringify(value));
			}
		});
	}

	it("ends the traced start and gives no count when the observation trace cannot be read", () => {
		const dir = mkdtempSync(path.join(os.tmpdir(), "sepia-egress-missing-trace-"));
		const stopped = path.join(dir, "stopped");
		const program = path.join(dir, "start.cjs");
		writeFileSync(program, [
			'const { writeFileSync } = require("node:fs");',
			`process.on("SIGTERM", () => { writeFileSync(${JSON.stringify(stopped)}, "stopped"); process.exit(0); });`,
			'setTimeout(() => process.exit(8), 4000);',
			'process.stdout.write("\\x1b[?2004h");',
		].join("\n"));
		const strace = path.join(dir, "strace");
		writeFileSync(strace, `#!/bin/sh
while [ "$1" != "-o" ]; do shift; done
if [ "\${2##*/}" = tried.txt ]; then : > "$2"; exit 0; fi
exec ${shellLine([process.execPath, program])}
`, { mode: 0o755 });
		const run = egressOf(launcherThat("exit 7"), 1, 4, { PATH: `${dir}${path.delimiter}${process.env.PATH}` });
		assert.equal(run.status, 3, run.stdout + run.stderr);
		assert.match(run.stderr, /did not complete the interactive observation: it could not read the trace.*ENOENT/);
		assert.doesNotMatch(run.stdout + run.stderr, /connection attempt/);
		assert.equal(readFileSync(stopped, "utf8"), "stopped");
	});

	it("is not counted without strace, by the proxy alone: where strace is not there, refuses its options or leaves no trace, the check says so and ends with 2", () => {
		const without = "The check counts what a start reaches beside its proxy by the trace strace writes of it: no count is given without it.\n";
		/** The check with a PATH of this test's making. */
		const checkWith = (searchPath: string) => spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", env: { ...process.env, ...timingEnv(3, 5), PATH: searchPath }, ...atMost(3, 5) });
		/** A PATH with a program of this test's own under the name of strace, in front. */
		const withAStraceThat = (does: string): string => {
			const program = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-egress-a-strace-")), "strace");
			writeFileSync(program, `#!/bin/sh\n${does}\n`);
			chmodSync(program, 0o755);
			return `${path.dirname(program)}${path.delimiter}${process.env.PATH}`;
		};
		const missing = checkWith(mkdtempSync(path.join(os.tmpdir(), "sepia-egress-no-programs-")));
		assert.deepEqual([missing.status, missing.stdout, missing.stderr], [2, "", `strace is not on the PATH (ENOENT). ${without}`]);
		// One that refuses its options, as a strace that does not know them.
		const refused = checkWith(withAStraceThat("echo \"strace: unrecognized option '--kill-on-exit'\" >&2\nexit 1"));
		assert.deepEqual([refused.status, refused.stdout, refused.stderr], [2, "", `strace cannot trace a program here (status 1: "strace: unrecognized option '--kill-on-exit'\\n"). ${without}`]);
		// One that runs the program it is given and writes no trace of it.
		const silent = checkWith(withAStraceThat('while [ "$1" != "-o" ]; do shift; done\nshift 2\nexec "$@" >/dev/null'));
		assert.deepEqual([silent.status, silent.stdout, silent.stderr], [2, "", `strace cannot trace a program here (it ran one and left no trace of it). ${without}`]);
	});
});
