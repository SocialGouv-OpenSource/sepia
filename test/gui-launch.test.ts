import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { PassThrough } from "node:stream";
import { DESKTOP, LAUNCHED, LAUNCHER_FOLDER_REFUSED, LAUNCHER_LINE_IGNORED, LAUNCHER_LINES_DROPPED, launchOptions, MAX_LAUNCHER_LINE, MAX_WAITING_LINES, readLauncherLines } from "../gui/launch.ts";
import { THREAD_ARGS } from "../gui/child.ts";
import { withTimeout } from "./fixtures/with-timeout.ts";

function fixture() {
	const root = mkdtempSync(path.join(os.tmpdir(), "gui-launch-"));
	const pkg = path.join(root, "store", "a".repeat(64), "pkg");
	mkdirSync(pkg, { recursive: true });
	const launcher = path.join(root, "carrier with spaces");
	writeFileSync(launcher, "fixture", { mode: 0o700 });
	const checkout = () => ({ program: process.execPath, args: ["CHECKOUT"] });
	return { root, pkg, launcher, checkout, args: ["--launcher", launcher, "--package-root", pkg] };
}

it("captures the absolute carrier and embedded thread arguments without another package", () => {
	const f = fixture();
	const configured = launchOptions([...f.args, "--port", "0042"], f.pkg, f.checkout);
	assert.equal(configured.port, 42);
	assert.equal(configured.packageRoot, f.pkg);
	assert.deepEqual(configured.launch(THREAD_ARGS), { program: f.launcher, args: ["--pi=embedded", "--", ...THREAD_ARGS] });
	assert.deepEqual(THREAD_ARGS, ["--mode", "rpc", "--no-mcp"]);
});

it("refuses incomplete or wrong host configuration without a checkout fallback", () => {
	const f = fixture();
	for (const args of [[], ["--launcher", f.launcher], ["--package-root", f.pkg], ["--launcher", "relative", "--package-root", f.pkg], ["--launcher", f.launcher, "--package-root", "relative"], ["--launcher", f.launcher, "--package-root", f.root], [...f.args, "--launcher", f.launcher], [...f.args, "extra"], [...f.args, "--bind", "0.0.0.0"], [...f.args, "--port", "65536"], [...f.args, "--port", "-1"], [...f.args, "--port", "1.2"], [...f.args, "--port"], [...f.args, "--port", "1", "--port", "2"]]) {
		assert.throws(() => launchOptions(args, f.pkg, f.checkout), /gui|port|lanceur|paquet/i, JSON.stringify(args));
	}
	assert.equal(launchOptions([], f.root, f.checkout).launch, f.checkout);
	assert.equal(launchOptions(["--port", "65535"], f.root, f.checkout).port, 65535);
	for (const args of [["--launcher", f.launcher], ["--package-root", f.pkg]]) assert.throws(() => launchOptions(args, f.root, f.checkout), /ensemble/);
});

it("requires a GUI restart when the captured carrier moves or is replaced", () => {
	for (const replace of [false, true]) {
		const f = fixture();
		const configured = launchOptions(f.args, f.pkg, f.checkout);
		renameSync(f.launcher, f.launcher + ".old");
		if (replace) writeFileSync(f.launcher, "replacement", { mode: 0o700 });
		assert.throws(() => configured.launch(THREAD_ARGS), /[Rr]edémarr.*interface/);
	}
});

it("takes the launcher's lone word, once, beside the pairs, and nothing else alone", () => {
	const f = fixture();
	assert.equal(launchOptions(f.args, f.pkg, f.checkout).launched, false);
	for (const args of [[...f.args, LAUNCHED], [LAUNCHED, ...f.args], ["--launcher", f.launcher, LAUNCHED, "--package-root", f.pkg, "--port", "0"]]) {
		const configured = launchOptions(args, f.pkg, f.checkout);
		assert.deepEqual([configured.launched, configured.port, configured.packageRoot], [true, 0, f.pkg], JSON.stringify(args));
	}
	assert.equal(launchOptions([LAUNCHED], f.root, f.checkout).launched, true);
	for (const args of [[...f.args, LAUNCHED, LAUNCHED], [...f.args, "--launched=1"], [...f.args, "--port", LAUNCHED], [...f.args, "--other"]]) {
		assert.throws(() => launchOptions(args, f.pkg, f.checkout), /gui|port/i, JSON.stringify(args));
	}
});

it("takes the desktop's lone word, once, beside the pairs, as a start that reads its lines and has no starting folder", () => {
	const f = fixture();
	assert.equal("start" in launchOptions(f.args, f.pkg, f.checkout), false);
	assert.equal("start" in launchOptions([...f.args, LAUNCHED], f.pkg, f.checkout), false);
	for (const args of [[...f.args, DESKTOP], [DESKTOP, ...f.args], ["--launcher", f.launcher, DESKTOP, "--package-root", f.pkg, "--port", "0"]]) {
		const configured = launchOptions(args, f.pkg, f.checkout);
		assert.deepEqual([configured.launched, configured.start, configured.port, configured.packageRoot], [true, false, 0, f.pkg], JSON.stringify(args));
	}
	assert.deepEqual(launchOptions([DESKTOP], f.root, f.checkout).start, false);
	for (const args of [[...f.args, DESKTOP, DESKTOP], [...f.args, DESKTOP, LAUNCHED], [...f.args, LAUNCHED, DESKTOP], [...f.args, "--desktop=1"], [...f.args, "--port", DESKTOP]]) {
		assert.throws(() => launchOptions(args, f.pkg, f.checkout), /gui|port/i, JSON.stringify(args));
	}
});

/** Feeds a reader of the launcher's lines, and answers what it proposed and what it said, once every proposal ended. */
async function fed(chunks: readonly (string | Buffer)[], propose: (path: string) => Promise<unknown> = async () => undefined) {
	const input = new PassThrough();
	const proposed: string[] = [];
	const said: string[] = [];
	const stop = readLauncherLines(input, async (path) => { proposed.push(path); return propose(path); }, (text) => said.push(text));
	for (const chunk of chunks) input.write(chunk);
	input.end();
	await new Promise((resolve) => setImmediate(resolve));
	await new Promise((resolve) => setTimeout(resolve, 20));
	stop();
	return { proposed, said };
}

it("reads each line of the launcher as one folder proposed, whatever the chunks, and says nothing of it", async () => {
	const { proposed, said } = await fed(["dossier\t/a/b\ndoss", "ier\t/c d/é\n", Buffer.from("dossier\t/e\n")]);
	assert.deepEqual(proposed, ["/a/b", "/c d/é", "/e"]);
	assert.deepEqual(said, []);
});

it("says and drops what is no line of the launcher, the path never said", async () => {
	const long = `dossier\t/${"x".repeat(MAX_LAUNCHER_LINE)}\n`;
	const { proposed, said } = await fed(["autre\t/a\n", "dossier /a\n", "dossier\trelatif\n", "dossier\t\n", "DOSSIER\t/a\n", long, "dossier\t/a\tb\r\n", Buffer.from([0x64, 0x6f, 0x73, 0x73, 0x69, 0x65, 0x72, 0x09, 0x2f, 0xff, 0x0a]), "dossier\t/ok\n", "dossier\t/sans-fin"]);
	assert.deepEqual(proposed, ["/a\tb\r", "/ok"]);
	// Said once at once, then counted: the reader's stop says the count left.
	assert.deepEqual(said, [LAUNCHER_LINE_IGNORED, `${LAUNCHER_LINE_IGNORED} (7 de plus)`]);
	assert.ok(said.every((text) => !text.includes("/")));
});

it("takes a line of the launcher of its bound, and refuses one byte more", async () => {
	const at = `dossier\t/${"y".repeat(MAX_LAUNCHER_LINE - 10)}\n`;
	assert.equal(Buffer.byteLength(at), MAX_LAUNCHER_LINE);
	assert.deepEqual((await fed([at])).proposed.length, 1);
	const over = `dossier\t/${"y".repeat(MAX_LAUNCHER_LINE - 9)}\n`;
	assert.deepEqual(await fed([over.slice(0, 100), over.slice(100)]), { proposed: [], said: [LAUNCHER_LINE_IGNORED] });
});

it("says a folder the check refuses without naming it, and goes on with the next line", async () => {
	const { proposed, said } = await fed(["dossier\t/refus\n", "dossier\t/bon\n"], async (path) => { if (path === "/refus") throw new Error(`refusé : ${path}`); });
	assert.deepEqual([proposed, said], [["/refus", "/bon"], [LAUNCHER_FOLDER_REFUSED]]);
});

it("stops reading when it is told to", async () => {
	const input = new PassThrough();
	const proposed: string[] = [];
	const stop = readLauncherLines(input, async (path) => { proposed.push(path); }, () => {});
	stop();
	assert.equal(input.destroyed, true);
	assert.deepEqual(proposed, []);
});

/** A proposal that waits until it is let go, and the proposals made, in their order. */
function held() {
	const proposed: string[] = [];
	const gates: (() => void)[] = [];
	const propose = (path: string) => { proposed.push(path); return new Promise<void>((resolve) => gates.push(resolve)); };
	return { proposed, gates, propose };
}
const turns = async (count = 5) => { for (let i = 0; i < count; i++) await new Promise((resolve) => setImmediate(resolve)); };

it("reads nothing more of its input while a proposal is made, and keeps MAX_WAITING_LINES of a piece read", async (t) => {
	const input = new PassThrough();
	const { proposed, gates, propose } = held();
	const said: string[] = [];
	const stop = readLauncherLines(input, propose, (text) => said.push(text));
	t.after(stop);
	// One piece of 100 lines, then another the reader must leave in the pipe while it proposes.
	input.write(Array.from({ length: 100 }, (_, i) => `dossier\t/f${i}\n`).join(""));
	input.write("dossier\t/later\n");
	await turns();
	assert.deepEqual(proposed, ["/f0"]);
	assert.equal(input.readableLength > 0, true, "the next piece is read while a proposal is made");
	assert.deepEqual(said, [LAUNCHER_LINES_DROPPED]);
	for (let i = 0; i < 40 && proposed.length < MAX_WAITING_LINES + 1; i++) { gates.shift()?.(); await turns(); }
	assert.deepEqual(proposed, [...Array.from({ length: MAX_WAITING_LINES }, (_, i) => `/f${i}`), "/later"]);
	stop();
	assert.deepEqual(said, [LAUNCHER_LINES_DROPPED, `${LAUNCHER_LINES_DROPPED} (${100 - MAX_WAITING_LINES - 1} de plus)`]);
});

it("makes one proposal at a time, even of a piece fed while its input is paused", async () => {
	const input = new PassThrough();
	const { proposed, gates, propose } = held();
	const stop = readLauncherLines(input, propose, () => {});
	input.write("dossier\t/a\n");
	await turns();
	// A source that does not heed the pause: its piece waits behind the proposal made.
	input.emit("data", Buffer.from("dossier\t/b\n"));
	await turns();
	assert.deepEqual(proposed, ["/a"]);
	gates.shift()?.();
	await turns();
	assert.deepEqual(proposed, ["/a", "/b"]);
	stop();
});

it("starts no proposal once it is told to stop, whatever waits", async () => {
	const input = new PassThrough();
	const { proposed, gates, propose } = held();
	const stop = readLauncherLines(input, propose, () => {});
	input.write("dossier\t/a\ndossier\t/b\ndossier\t/c\n");
	await turns();
	assert.deepEqual(proposed, ["/a"]);
	stop();
	gates.shift()?.();
	await turns(10);
	assert.deepEqual(proposed, ["/a"]);
});

it("says each notice at most once per interval, with the count of what it stands for", async (t) => {
	const input = new PassThrough();
	const said: string[] = [];
	const stop = readLauncherLines(input, async () => { throw new Error("refusé"); }, (text) => said.push(text), 300);
	t.after(stop);
	input.write("x\n".repeat(1000));
	input.write("dossier\t/a\ndossier\t/b\n");
	await turns(10);
	assert.deepEqual(said, [LAUNCHER_LINE_IGNORED, LAUNCHER_FOLDER_REFUSED]);
	// The interval ended once: what it stood for is counted, and the next interval begins.
	await new Promise((resolve) => setTimeout(resolve, 400));
	assert.deepEqual(said, [LAUNCHER_LINE_IGNORED, LAUNCHER_FOLDER_REFUSED, `${LAUNCHER_LINE_IGNORED} (999 de plus)`, `${LAUNCHER_FOLDER_REFUSED} (1 de plus)`]);
	input.write("x\n");
	await turns();
	assert.equal(said.length, 4, "a notice is said again before its interval ended");
	// The next interval ends too: what it stood for is said, and a notice with nothing left is not.
	await new Promise((resolve) => setTimeout(resolve, 350));
	assert.deepEqual(said.slice(4), [`${LAUNCHER_LINE_IGNORED} (1 de plus)`]);
	stop();
	assert.equal(said.length, 5);
});

it("makes each proposal in a turn of the event loop of its own, whatever it answers", async () => {
	const input = new PassThrough();
	const proposed: string[] = [];
	const stop = readLauncherLines(input, (path) => { proposed.push(path); return Promise.reject(new Error("refusé")); }, () => {});
	input.write("dossier\t/a\ndossier\t/b\ndossier\t/c\n");
	// A callback of the loop's next turns sees the proposals one at a time.
	const seen: number[] = [];
	for (let i = 0; i < 4; i++) { await new Promise((resolve) => setImmediate(resolve)); seen.push(proposed.length); }
	stop();
	assert.deepEqual(seen.slice(0, 3), [1, 2, 3]);
});

/** VmRSS or VmHWM of a process, in MiB. */
function memoryOf(pid: number, field: "VmRSS" | "VmHWM"): number {
	const found = new RegExp(`${field}:\\s+(\\d+)`).exec(readFileSync(`/proc/${pid}/status`, "utf8"));
	return found === null ? Number.NaN : Number(found[1]) / 1024;
}

/**
 * The server started by the launcher, flooded on its input by a process of the user's with
 * `lines` copies of `line` written as fast as the pipe takes them for a second and a half, then
 * asked to end: what its memory grew by, what it said, and how long it took to end.
 */
async function flooded(line: string, lines: number) {
	const where = realpathSync(mkdtempSync(path.join(os.tmpdir(), "gui-flood-")));
	for (const folder of ["home", "agent", "project", "q"]) mkdirSync(path.join(where, folder));
	const env = { PATH: process.env.PATH, HOME: path.join(where, "home"), PI_CODING_AGENT_DIR: path.join(where, "agent"), TMPDIR: where, LANG: "C.UTF-8", SEPIA_LANGUAGE: "fr" };
	const server = spawn(process.execPath, [path.resolve("gui/server.ts"), "--port", "0", LAUNCHED], { cwd: path.join(where, "project"), env, stdio: ["pipe", "pipe", "pipe"] });
	let out = "";
	let err = "";
	server.stdout.on("data", (chunk) => { out += chunk; });
	server.stderr.on("data", (chunk) => { err += chunk; });
	const exited = new Promise<number | null>((resolve) => server.on("exit", (code) => resolve(code)));
	try {
		for (let i = 0; i < 300 && !out.includes("Ouvrez cette adresse"); i++) await new Promise((resolve) => setTimeout(resolve, 50));
		assert.match(out, /Ouvrez cette adresse/, err);
		const before = memoryOf(server.pid as number, "VmRSS");
		const quiet = err.length;
		server.stdin.on("error", () => {});
		const piece = line.replaceAll("%Q", path.join(where, "q")).repeat(4096);
		const until = Date.now() + 1500;
		for (let written = 0; written < lines && Date.now() < until; written += 4096) {
			if (!server.stdin.write(piece)) {
				const drained = Promise.withResolvers<void>();
				const onDrain = () => drained.resolve();
				server.stdin.once("drain", onDrain);
				await withTimeout(drained.promise, 50, undefined);
				server.stdin.removeListener("drain", onDrain);
			}
		}
		await new Promise((resolve) => setTimeout(resolve, Math.max(0, until - Date.now())));
		const grown = memoryOf(server.pid as number, "VmHWM") - before;
		const asked = Date.now();
		server.kill("SIGTERM");
		const code = await withTimeout(exited, 20_000, "late");
		const took = Date.now() - asked;
		if (code === "late") server.kill("SIGKILL");
		server.stdin.destroy();
		return { grown, said: err.slice(quiet), took, code };
	} finally {
		if (server.exitCode === null && server.signalCode === null) server.kill("SIGKILL");
		server.stdin.destroy();
		await exited;
	}
}

for (const lines of [10_000, 200_000, 2_000_000]) {
	it(`keeps its memory and its end whatever floods its input (${lines} lines)`, { timeout: 60_000 }, async (t) => {
		const valid = await flooded("dossier\t%Q\n", lines);
		t.diagnostic(`valid lines: grew ${valid.grown.toFixed(0)} MiB, ended ${valid.took} ms after SIGTERM (${valid.code})`);
		assert.ok(valid.grown < 64, `the server grew by ${valid.grown.toFixed(0)} MiB under ${lines} lines`);
		assert.ok(valid.took < 5000 && valid.code === 143, `the server ended with ${valid.code} ${valid.took} ms after SIGTERM, under ${lines} lines`);
		const junk = await flooded("x\n", lines);
		t.diagnostic(`ignored lines: grew ${junk.grown.toFixed(0)} MiB, ended ${junk.took} ms after SIGTERM (${junk.code}), said ${Buffer.byteLength(junk.said)} bytes`);
		assert.ok(junk.grown < 64, `the server grew by ${junk.grown.toFixed(0)} MiB under ${lines} ignored lines`);
		assert.ok(junk.took < 5000 && junk.code === 143, `the server ended with ${junk.code} ${junk.took} ms after SIGTERM, under ${lines} ignored lines`);
		assert.ok(Buffer.byteLength(junk.said) < 4096, `the server said ${Buffer.byteLength(junk.said)} bytes of ${lines} ignored lines`);
	});
}

/**
 * The server started from a checkout with `word`, in a project folder of its own: its page's
 * folders once its one-time code is traded, and how to hand it a line and end it.
 */
async function startedWith(word: string) {
	const where = realpathSync(mkdtempSync(path.join(os.tmpdir(), "gui-desktop-")));
	for (const folder of ["home", "agent", "project", "q"]) mkdirSync(path.join(where, folder));
	const env = { PATH: process.env.PATH, HOME: path.join(where, "home"), PI_CODING_AGENT_DIR: path.join(where, "agent"), TMPDIR: where, LANG: "C.UTF-8", SEPIA_LANGUAGE: "fr" };
	const server = spawn(process.execPath, [path.resolve("gui/server.ts"), "--port", "0", word], { cwd: path.join(where, "project"), env, stdio: ["pipe", "pipe", "pipe"] });
	let out = "";
	let err = "";
	server.stdout.on("data", (chunk) => { out += chunk; });
	server.stderr.on("data", (chunk) => { err += chunk; });
	const exited = new Promise<void>((resolve) => server.on("exit", () => resolve()));
	try {
		for (let i = 0; i < 300 && !/http:\/\/127\.0\.0\.1:\d+\/#\S+/.test(out); i++) await new Promise((resolve) => setTimeout(resolve, 50));
		const address = /http:\/\/127\.0\.0\.1:\d+\/#\S+/.exec(out)?.[0];
		assert.ok(address, err);
		const origin = new URL(address).origin;
		const traded = await fetch(`${origin}/api/key`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ code: new URL(address).hash.slice(1) }) });
		assert.equal(traded.status, 200);
		const { key } = (await traded.json()) as { key: string };
		const folders = async () => (await (await fetch(`${origin}/api/folders`, { method: "POST", headers: { Origin: origin, "X-Sepia-Key": key, "Content-Type": "application/json" }, body: "{}" })).json()) as { start: { path: string } | null; proposals: { path: string }[] };
		const end = async () => { server.kill("SIGTERM"); await exited; };
		return { where, folders, line: (text: string) => server.stdin.write(text), end };
	} catch (error) {
		if (server.exitCode === null && server.signalCode === null) server.kill("SIGKILL");
		server.stdin.destroy();
		await exited;
		throw error;
	}
}

it("starts the desktop's server with no starting folder, reading the folders the desktop hands it", { timeout: 60_000 }, async () => {
	const launched = await startedWith(LAUNCHED);
	try {
		assert.equal((await launched.folders()).start?.path, path.join(launched.where, "project"));
	} finally { await launched.end(); }
	const desktop = await startedWith(DESKTOP);
	try {
		assert.equal((await desktop.folders()).start, null);
		desktop.line(`dossier\t${path.join(desktop.where, "q")}\n`);
		for (let i = 0; i < 100 && (await desktop.folders()).proposals.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 50));
		assert.deepEqual((await desktop.folders()).proposals.map((proposal) => proposal.path), [path.join(desktop.where, "q")]);
	} finally { await desktop.end(); }
});
