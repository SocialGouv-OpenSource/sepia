#!/usr/bin/env node
/**
 * Shows which hosts pi contacts on its own, before any prompt is sent.
 *
 * The pi is the one the tests start (test/pi-under-test.ts): this repository's, through
 * bin/pi, unless PI_CLAW_PI_UNDER_TEST names another launcher. It is started twice against a
 * throwaway agent directory that holds this repository's defaults: once as the interactive
 * TUI, inside a pseudo-terminal, and once bare in RPC mode, as another program would start
 * it. Its HTTP and HTTPS traffic is pointed at a local proxy that lets nothing out and writes
 * down every connection attempt. One provider is made to look configured with a dummy key, so
 * that requests which depend on the configured providers show.
 *
 * The interactive start must be silent. The bare RPC start is reported for information: pi
 * asks for model catalogs there before it loads any package, which nothing in a package can
 * prevent.
 *
 * Usage: node scripts/egress.mjs            exit 1 when the interactive start reached out
 *        node scripts/egress.mjs --online   the same with pi-claw's offline switch turned off,
 *                                           to see what it prevents; always exit 0
 * PI_CLAW_EGRESS_SECONDS sets how long each start is watched (default 15).
 */

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { PI_UNDER_TEST, REPO_ROOT, shellLine } from "../test/pi-under-test.ts";

const online = process.argv.includes("--online");
const SECONDS = Number(process.env.PI_CLAW_EGRESS_SECONDS) || 15;

/** Connection attempts, each with the phase it was seen in. */
const attempts = [];
let phase = "setup";
const sink = createServer((request, response) => {
	attempts.push({ phase, line: `${request.method} ${request.url}` });
	response.writeHead(503, { "content-type": "text/plain" }).end("egress check: nothing leaves\n");
});
sink.on("connect", (request, socket) => {
	attempts.push({ phase, line: `CONNECT ${request.url}` });
	socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
});
await new Promise((resolve) => sink.listen(0, "127.0.0.1", resolve));
const proxy = `http://127.0.0.1:${sink.address().port}`;

const agentDir = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-agent-"));
const project = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-project-"));
const applied = spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "apply.ts")], { env: { ...process.env, PI_CODING_AGENT_DIR: agentDir }, encoding: "utf8" });
if (applied.status !== 0) {
	console.error(`apply failed:\n${applied.stdout}${applied.stderr}`);
	process.exit(2);
}

const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy, NO_PROXY: "", no_proxy: "", ZAI_API_KEY: "dummy-key-for-the-egress-check" };
// What pi does by default is what is measured: nothing the surrounding shell switched off.
for (const name of ["PI_OFFLINE", "PI_SKIP_VERSION_CHECK", "PI_TELEMETRY", "PI_CLAW_ONLINE"]) delete env[name];
if (online) env.PI_CLAW_ONLINE = "1";

/** Run a command for a while, then stop it and everything it started. */
async function runFor(seconds, command, args, stdin) {
	const child = spawn(command, args, { cwd: project, env, stdio: [stdin, "ignore", "ignore"], detached: true });
	await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
	try {
		process.kill(-child.pid, "SIGTERM");
	} catch {
		// Already gone.
	}
	await new Promise((resolve) => setTimeout(resolve, 500));
}

phase = "interactive";
await runFor(SECONDS, "script", ["-qfec", shellLine(PI_UNDER_TEST), "/dev/null"], "pipe");
phase = "rpc";
await runFor(SECONDS, PI_UNDER_TEST.command, [...PI_UNDER_TEST.args, "--mode", "rpc", "--no-session"], "pipe");
sink.close();

const seen = (name) => attempts.filter((attempt) => attempt.phase === name).map((attempt) => attempt.line);
function report(title, lines) {
	const counts = new Map();
	for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
	console.log(`\n${title}: ${lines.length} connection attempt${lines.length === 1 ? "" : "s"}`);
	for (const [line, count] of counts) console.log(`  ${count} x ${line}`);
}

console.log(`pi (${shellLine(PI_UNDER_TEST)}) started against ${agentDir}${online ? " with the offline switch turned off" : ""}`);
report("interactive", seen("interactive"));
report("rpc, started bare by another program", seen("rpc"));
if (seen("rpc").length > 0) console.log("  (decided before any package loads: PI_OFFLINE=1 in the environment, or --offline, prevents it)");
if (!online && seen("interactive").length > 0) {
	console.error("\npi reached out on its own at an interactive start.");
	process.exit(1);
}
