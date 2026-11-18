#!/usr/bin/env node
/**
 * Shows which hosts pi contacts on its own, before any prompt is sent.
 *
 * The pi is the one the tests start (test/pi-under-test.ts): this repository's, through
 * bin/pi, unless PI_CLAW_PI_UNDER_TEST names another launcher. It is started twice against a
 * throwaway agent directory that holds this repository's defaults: once as the interactive
 * TUI, inside a pseudo-terminal, and once bare in RPC mode, as another program would start
 * it. One provider is made to look configured with a dummy key, so that requests which depend
 * on the configured providers show.
 *
 * What is counted, for each start: the requests that reach a local proxy of that start's own,
 * which its HTTP and HTTPS traffic is pointed at and which lets nothing out (the method and
 * the host; a connection that sends no request the proxy can read is counted too), and, under
 * strace, every call of every process the start left that connects or sends to an IPv4 or
 * IPv6 address beside that proxy (scripts/egress-trace.mjs), a loopback address included. An
 * attempt is credited to the start that made it: a start has its own proxy and its own trace,
 * and is over when every process it left has ended. A start is told to end when its time is
 * over, and given as long again to end: what is left of it then is killed, and the check
 * says so.
 *
 * What is not seen: what a pi that is left running does after the time a start is watched
 * for, at the end of which it is told to end; what a unix socket leads to (the ones a start
 * reached are named: a program of the machine behind one may reach out for it); a connection
 * made through io_uring, which makes none of these calls; what another program of the
 * machine does for pi without being started by it; what a process that was killed would have
 * done later. strace is required: without one that can trace a program here, the check ends
 * with a sentence and no count.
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
 * Exit 2 when the check cannot be made (no strace that traces a program, no agent directory),
 * 3 when a pi did not come up.
 * PI_CLAW_EGRESS_SECONDS sets how long each start is watched (default 15), and how long it is
 * given to end once it is told to.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { LAUNCHER_CARRIES_THE_PACKAGE, piStart, REPO_ROOT } from "../test/pi-under-test.ts";
import { besideTheProxy, TRACED } from "./egress-trace.mjs";

const online = process.argv.includes("--online");
const SECONDS = Number(process.env.PI_CLAW_EGRESS_SECONDS) || 15;
/** The status of a check whose pi did not come up. */
const DID_NOT_COME_UP = 3;
/** What pi's terminal library writes when it takes a terminal (bracketed paste on): a start that never wrote it drew no interface. */
const TAKES_THE_TERMINAL = "\x1b[?2004h";

/** The status of a check that cannot be made. */
const CANNOT_BE_MADE = 2;

/** The traces strace writes, one a start. */
const traces = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-trace-"));

// strace is what sees a start reach out beside its proxy: it is tried on a program before any
// start, with the options the starts are traced with.
{
	const trace = path.join(traces, "tried.txt");
	const tried = spawnSync("strace", [...TRACED, "-o", trace, process.execPath, "--version"], { encoding: "utf8" });
	const without = "The check counts what a start reaches beside its proxy by the trace strace writes of it: no count is given without it.";
	if (tried.error) {
		console.error(`strace is not on the PATH (${tried.error.code}). ${without}`);
		process.exit(CANNOT_BE_MADE);
	}
	if (tried.status !== 0 || !existsSync(trace)) {
		const how = tried.status === 0 ? "it ran one and left no trace of it" : `${tried.signal === null ? `status ${tried.status}` : tried.signal}: ${JSON.stringify(tried.stderr.slice(-1500))}`;
		console.error(`strace cannot trace a program here (${how}). ${without}`);
		process.exit(CANNOT_BE_MADE);
	}
}

/**
 * A proxy that lets nothing out, on a port of its own: what it was asked, one line a request,
 * and one line for a connection that sent no request it could read.
 */
async function proxyThatLetsNothingOut() {
	const asked = [];
	/** The connections made to the proxy, each with whether a request came on it. */
	const connections = new Map();
	const server = createServer((request, response) => {
		connections.set(request.socket, true);
		asked.push(`${request.method} ${request.url}`);
		response.writeHead(503, { "content-type": "text/plain" }).end("egress check: nothing leaves\n");
	});
	server.on("connection", (socket) => {
		if (!connections.has(socket)) connections.set(socket, false);
	});
	server.on("connect", (request, socket) => {
		connections.set(request.socket, true);
		asked.push(`CONNECT ${request.url}`);
		socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = server.address().port;
	return {
		port,
		url: `http://127.0.0.1:${port}`,
		/** Closes the proxy and gives what it was asked. */
		close() {
			server.close();
			server.closeAllConnections();
			return [...[...connections.values()].filter((requested) => !requested).map(() => "a connection to the proxy that sent no request it could read"), ...asked];
		},
	};
}

const agentDir = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-agent-"));
const project = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-project-"));
const applied = spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "apply.ts")], { env: { ...process.env, PI_CODING_AGENT_DIR: agentDir }, encoding: "utf8" });
if (applied.status !== 0) {
	console.error(`apply failed:\n${applied.stdout}${applied.stderr}`);
	process.exit(CANNOT_BE_MADE);
}

if (LAUNCHER_CARRIES_THE_PACKAGE) {
	// The launcher brings the package — the carrier hands pi the one of its store — and an agent
	// directory that listed the checkout too would be two roots, which a session refuses.
	const file = path.join(agentDir, "settings.json");
	const settings = JSON.parse(readFileSync(file, "utf8"));
	delete settings.packages;
	writeFileSync(file, JSON.stringify(settings, null, 2));
}

const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, NO_PROXY: "", no_proxy: "", ZAI_API_KEY: "dummy-key-for-the-egress-check" };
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
 * Runs a command for a while under strace, behind a proxy of its own, then tells it to end
 * and waits until every process it left has ended. Gives the `reason` the command cannot be
 * counted as a pi that came up, if there is one: it ended by itself, `answers` is an RPC
 * command it left without a response, or `draws` is what an interface writes on its terminal
 * and it never wrote it. And what the start was seen to do: its `attempts`, the `unix`
 * sockets it reached, and whether what it left had to be `killed`.
 */
async function runFor(seconds, command, args, answers, draws) {
	const proxy = await proxyThatLetsNothingOut();
	const trace = path.join(traces, `start-${proxy.port}.txt`);
	const behindTheProxy = { ...env, HTTP_PROXY: proxy.url, HTTPS_PROXY: proxy.url, http_proxy: proxy.url, https_proxy: proxy.url };
	const child = spawn("strace", [...TRACED, "-o", trace, command, ...args], { cwd: project, env: behindTheProxy, stdio: ["pipe", "pipe", "pipe"], detached: true });
	// strace ends when the last process it follows has ended, and its outputs are closed once no such process holds them.
	const over = new Promise((resolve) => child.once("close", resolve));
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
		child.once("close", (code, signal) => {
			clearTimeout(timer);
			resolve(`ended by itself after less than ${seconds} s (${signal === null ? `status ${code}` : signal})`);
		});
	});
	// Told to end: the group of strace is the command's, and strace itself does not take the
	// signal. A pi on a terminal is in a session of its own, and loses its terminal.
	try {
		process.kill(-child.pid, "SIGTERM");
	} catch (error) {
		// The group is gone with a start that ended by itself.
		if (error.code !== "ESRCH") throw error;
	}
	// Over when every process the start left has ended, which is when strace ends. What is left
	// after as long again is killed: strace, and with it every process it follows.
	let timer;
	const killed = await Promise.race([over.then(() => false), new Promise((resolve) => (timer = setTimeout(() => resolve(true), seconds * 1000)))]);
	clearTimeout(timer);
	if (killed) {
		child.kill("SIGKILL");
		await over;
	}
	// What reached the proxy, then what the trace holds beside it.
	const asked = proxy.close();
	const beside = besideTheProxy(readFileSync(trace, "utf8"), proxy.port);
	const drew = draws === undefined || stdout.includes(draws);
	const reason = ended ?? (answered ? (drew ? undefined : `drew no interface on its terminal for ${seconds} s`) : `left the RPC command ${answers.type} without a response for ${seconds} s`);
	return { reason: reason === undefined ? undefined : `${reason}. Its output: ${tail(stdout)}; its error output: ${tail(stderr)}`, attempts: [...asked, ...beside.attempts], unix: beside.unix, killed };
}

/** Ends the check: a pi that did not come up contacted nobody, and that says nothing of pi. */
function didNotComeUp(start, reason) {
	console.error(`The pi under test (${piStart().line}) did not come up at the ${start} start: it ${reason}`);
	console.error("No count is given: a pi that did not start contacts nobody.");
	process.exit(DID_NOT_COME_UP);
}

const interactive = await runFor(SECONDS, "script", ["-qfec", piStart().line, "/dev/null"], undefined, TAKES_THE_TERMINAL);
if (interactive.reason !== undefined) didNotComeUp("interactive", interactive.reason);
const bare = piStart(["--mode", "rpc", "--no-session"]);
const rpc = await runFor(SECONDS, bare.program, bare.args, { id: "egress", type: "get_state" });
if (rpc.reason !== undefined) didNotComeUp("bare RPC", rpc.reason);

/** What a start was seen to do: its attempts, each kind once with its count, then what was seen of it and is no attempt. */
function report(title, start) {
	const counts = new Map();
	for (const line of start.attempts) counts.set(line, (counts.get(line) ?? 0) + 1);
	console.log(`\n${title}: ${start.attempts.length} connection attempt${start.attempts.length === 1 ? "" : "s"}`);
	for (const [line, count] of counts) console.log(`  ${count} x ${line}`);
	for (const socket of start.unix) console.log(`  reached, and not counted: the unix socket ${socket}`);
	if (start.killed) console.log(`  not ended ${SECONDS} s after it was told to end: what it left was killed, and what that would have done later is not seen`);
}

console.log(`pi (${piStart().line}) started against ${agentDir}${online ? " with the offline switch turned off" : ""}`);
report("interactive", interactive);
report("rpc, started bare by another program", rpc);
if (rpc.attempts.length > 0) console.log("  (decided before any package loads: PI_OFFLINE=1 in the environment, or --offline, prevents it)");
console.log("\nCounted, for each start and until every process it left has ended: what reached the proxy its environment names, and each connect, sendto, sendmsg and sendmmsg to an IPv4 or IPv6 address beside that proxy, a loopback one included.");
console.log(`Not seen: what a pi that is left running does after the ${SECONDS} s a start is watched for; what a unix socket leads to; a connection made through io_uring; what another program of the machine does for pi without being started by it; what a process that was killed would have done later.`);
if (!online && interactive.attempts.length > 0) {
	console.error("\npi reached out on its own at an interactive start.");
	process.exit(1);
}
