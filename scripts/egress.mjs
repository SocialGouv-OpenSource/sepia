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
 * A count is given only for a pi that came up: the interactive one is still running when its
 * time is over, the bare one has answered an RPC command by then. A start that ended by
 * itself, or that did not answer, ends the check with what it left on its outputs.
 *
 * The interactive start must be silent. The bare RPC start is reported for information: pi
 * asks for model catalogs there before it loads any package, which nothing in a package can
 * prevent.
 *
 * Usage: node scripts/egress.mjs            exit 1 when the interactive start reached out
 *        node scripts/egress.mjs --online   the same with pi-claw's offline switch turned off,
 *                                           to see what it prevents; exit 0 whatever is contacted
 * Exit 2 when the agent directory could not be made, 3 when a pi did not come up.
 * PI_CLAW_EGRESS_SECONDS sets how long each start is watched (default 15).
 */

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { piStart, REPO_ROOT } from "../test/pi-under-test.ts";

const online = process.argv.includes("--online");
const SECONDS = Number(process.env.PI_CLAW_EGRESS_SECONDS) || 15;
/** The status of a check whose pi did not come up. */
const DID_NOT_COME_UP = 3;
/** What pi's terminal library writes when it takes a terminal (bracketed paste on): a start that never wrote it drew no interface. */
const TAKES_THE_TERMINAL = "\x1b[?2004h";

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

/** The end of what a start wrote, with what acts on a terminal made visible. */
const tail = (text) => JSON.stringify(text.slice(-1500));

/** Whether a line of pi's RPC output is the response to a command. */
function respondsTo(line, command) {
	if (!line.startsWith("{")) return false;
	let record;
	try {
		record = JSON.parse(line);
	} catch {
		// A line that is cut, or no JSON: no response yet.
		return false;
	}
	return record.type === "response" && record.id === command.id && record.success === true;
}

/**
 * Runs a command for a while, then stops it and everything it started. Gives the reason the
 * command cannot be counted as a pi that came up, if there is one: it could not be started, it
 * ended by itself, `answers` is an RPC command it left without a response, or `draws` is what
 * an interface writes on its terminal and it never wrote it.
 */
async function runFor(seconds, command, args, answers, draws) {
	const child = spawn(command, args, { cwd: project, env, stdio: ["pipe", "pipe", "pipe"], detached: true });
	let stdout = "";
	let stderr = "";
	let answered = answers === undefined;
	child.stdout.on("data", (chunk) => {
		stdout += chunk;
		if (!answered) answered = stdout.split("\n").some((line) => respondsTo(line, answers));
	});
	child.stderr.on("data", (chunk) => {
		stderr += chunk;
	});
	// A pi that is gone does not take its input.
	child.stdin.on("error", () => {});
	if (answers !== undefined) child.stdin.write(`${JSON.stringify(answers)}\n`);
	const ended = await new Promise((resolve) => {
		const timer = setTimeout(() => resolve(undefined), seconds * 1000);
		child.once("error", (error) => {
			clearTimeout(timer);
			resolve(`could not be started: ${error.message}`);
		});
		child.once("exit", (code, signal) => {
			clearTimeout(timer);
			resolve(`ended by itself after less than ${seconds} s (${signal === null ? `status ${code}` : signal})`);
		});
	});
	try {
		if (child.pid !== undefined) process.kill(-child.pid, "SIGTERM");
	} catch {
		// Already gone.
	}
	await new Promise((resolve) => setTimeout(resolve, 500));
	const drew = draws === undefined || stdout.includes(draws);
	const reason = ended ?? (answered ? (drew ? undefined : `drew no interface on its terminal for ${seconds} s`) : `left the RPC command ${answers.type} without a response for ${seconds} s`);
	return reason === undefined ? undefined : `${reason}. Its output: ${tail(stdout)}; its error output: ${tail(stderr)}`;
}

/** Ends the check: a pi that did not come up contacted nobody, and that says nothing of pi. */
function didNotComeUp(start, reason) {
	sink.close();
	console.error(`The pi under test (${piStart().line}) did not come up at the ${start} start: it ${reason}`);
	console.error("No count is given: a pi that did not start contacts nobody.");
	process.exit(DID_NOT_COME_UP);
}

phase = "interactive";
const interactive = await runFor(SECONDS, "script", ["-qfec", piStart().line, "/dev/null"], undefined, TAKES_THE_TERMINAL);
if (interactive !== undefined) didNotComeUp("interactive", interactive);
phase = "rpc";
const bare = piStart(["--mode", "rpc", "--no-session"]);
const rpc = await runFor(SECONDS, bare.program, bare.args, { id: "egress", type: "get_state" });
if (rpc !== undefined) didNotComeUp("bare RPC", rpc);
sink.close();

const seen = (name) => attempts.filter((attempt) => attempt.phase === name).map((attempt) => attempt.line);
function report(title, lines) {
	const counts = new Map();
	for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
	console.log(`\n${title}: ${lines.length} connection attempt${lines.length === 1 ? "" : "s"}`);
	for (const [line, count] of counts) console.log(`  ${count} x ${line}`);
}

console.log(`pi (${piStart().line}) started against ${agentDir}${online ? " with the offline switch turned off" : ""}`);
report("interactive", seen("interactive"));
report("rpc, started bare by another program", seen("rpc"));
if (seen("rpc").length > 0) console.log("  (decided before any package loads: PI_OFFLINE=1 in the environment, or --offline, prevents it)");
if (!online && seen("interactive").length > 0) {
	console.error("\npi reached out on its own at an interactive start.");
	process.exit(1);
}
