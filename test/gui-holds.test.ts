/**
 * The holds of the GUI: the one server of an agent directory and the one live thread of a session
 * file, each a unix socket in `<agent directory>/sepia/holds`, a folder of the user's alone. No
 * name stands in the abstract namespace, which /proc/net/unix lists to every user; a socket left
 * by a process that was killed is taken again; a name a live process holds is not.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { GuiError } from "../gui/protocol.ts";
import type { Said } from "../gui/said.ts";
import { startGui } from "../gui/server.ts";
import { holdServer, holdSession, HOLDS, STALE_CLEANING_MS } from "../gui/sessions.ts";

/** An agent directory of the test's own, real, with a session file's path under it. */
function agentDirectory() {
	const where = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-gui-holds-")));
	const agent = path.join(where, "agent");
	mkdirSync(agent);
	return { where, agent, holds: path.join(agent, HOLDS), file: path.join(agent, "sepia", "gui-sessions", "private", "2026-11-25T00-00-00-000Z_s.jsonl") };
}

/**
 * Another process binds `name` in `folder` (through its descriptor, as the holds are, so that the
 * address stays short): `live` keeps it until it is killed, `stale` is killed with SIGKILL once it
 * is bound, which leaves the socket where it was bound.
 */
async function planted(folder: string, name: string, how: "live" | "stale") {
	const code = `const fs = require('node:fs'); const net = require('node:net'); const d = fs.openSync(process.argv[1], fs.constants.O_RDONLY | fs.constants.O_DIRECTORY); net.createServer((c) => c.destroy()).listen({ path: '/proc/self/fd/' + d + '/' + process.argv[2], exclusive: true }, () => { if (process.argv[3] === 'stale') process.kill(process.pid, 'SIGKILL'); else process.stdout.write('ready\\n'); });`;
	const child = spawn(process.execPath, ["-e", code, folder, name, how], { stdio: ["ignore", "pipe", "inherit"] });
	if (how === "stale") { await once(child, "exit"); assert.ok(lstatSync(path.join(folder, name)).isSocket(), "the killed process left its socket"); return undefined; }
	await once(child.stdout!, "data");
	return { kill: async () => { child.kill("SIGKILL"); await once(child, "exit"); } };
}

/** The names of the abstract namespace /proc/net/unix lists, which any user may read. */
const abstractNames = (prefix: string): string[] => readFileSync("/proc/net/unix", "utf8").split("\n").map((line) => line.trim().split(/\s+/)[7] ?? "").filter((name) => name.startsWith(`@${prefix}`));

it("takes no name another user can read and take first: nothing in the abstract namespace, a server started again after another process bound every name it had listed", async () => {
	const { where, agent } = agentDirectory();
	mkdirSync(path.join(where, "project"));
	const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: path.join(where, "home"), PI_CODING_AGENT_DIR: agent, TMPDIR: where, LANG: "C.UTF-8" };
	const launch = () => { throw new Error("no thread is made"); };
	const first = await startGui({ cwd: path.join(where, "project"), env, launch });
	const listed = abstractNames("sepia-");
	await first.close();
	// Another process, which reads /proc/net/unix and nothing of the agent directory, binds what it read there.
	const squatters = [];
	for (const name of listed) {
		const code = `require('node:net').createServer().listen({ path: '\\0' + process.argv[1], exclusive: true }, () => process.stdout.write('ready\\n'));`;
		const child = spawn(process.execPath, ["-e", code, name.slice(1)], { stdio: ["ignore", "pipe", "inherit"] });
		await once(child.stdout!, "data");
		squatters.push(child);
	}
	try {
		const again = await startGui({ cwd: path.join(where, "project"), env, launch });
		await again.close();
		assert.deepEqual(listed, [], "the server's hold stands in the abstract namespace");
	} finally { for (const child of squatters) child.kill("SIGKILL"); }
});

it("holds the server and a session in a folder of the user's alone, takes a socket a killed process left, and leaves nothing when it lets them go", async () => {
	const { agent, holds, file } = agentDirectory();
	const server = await holdServer(agent);
	const session = await holdSession(agent, file);
	assert.ok(server && session);
	assert.equal(lstatSync(holds).mode & 0o777, 0o700);
	const names = readdirSync(holds).sort();
	assert.equal(names.length, 2);
	assert.ok(names.every((name) => lstatSync(path.join(holds, name)).isSocket()), JSON.stringify(names));
	// The same agent directory reached through a link holds the same names.
	symlinkSync(agent, path.join(path.dirname(agent), "through"));
	assert.equal(await holdServer(path.join(path.dirname(agent), "through")), undefined);
	assert.equal(await holdSession(agent, file), undefined);
	server.release(); session.release();
	server.release();
	assert.deepEqual(readdirSync(holds), []);
	// What a process killed while it held a name left there is taken again.
	for (const name of names) await planted(holds, name, "stale");
	const again = [await holdServer(agent), await holdSession(agent, file)];
	assert.ok(again.every(Boolean), "a socket left by a killed process keeps its name");
	for (const hold of again) hold!.release();
	assert.deepEqual(readdirSync(holds), []);
});

it("leaves a name a live process holds in the folder, and takes it once that process is killed", async t => {
	const { agent, holds, file } = agentDirectory();
	const probe = await holdSession(agent, file);
	const [name] = readdirSync(holds);
	probe!.release();
	const live = await planted(holds, name, "live");
	let killed = false;
	t.after(async () => { if (!killed) await live!.kill(); });
	const refused = await holdSession(agent, file);
	t.after(() => refused?.release());
	assert.equal(refused, undefined);
	assert.ok(lstatSync(path.join(holds, name)).isSocket(), "the live socket stays");
	await live!.kill(); killed = true;
	const taken = await holdSession(agent, file);
	t.after(() => taken?.release());
	assert.ok(taken, "the name of a killed process stays held");
	taken.release();
});

it("gives a stale name to one hold of many asked at once, and to one process of many", async () => {
	const { agent, holds, file } = agentDirectory();
	const probe = await holdSession(agent, file);
	const [name] = readdirSync(holds);
	probe!.release();
	await planted(holds, name, "stale");
	const holds8 = await Promise.all(Array.from({ length: 8 }, () => holdSession(agent, file)));
	assert.equal(holds8.filter(Boolean).length, 1, "more than one hold of a stale name");
	for (const hold of holds8) hold?.release();
	// Processes of their own, each asking for the name left stale.
	await planted(holds, name, "stale");
	const sessions = path.resolve(import.meta.dirname, "../gui/sessions.ts");
	const code = `const { holdSession } = await import(${JSON.stringify(sessions)}); const hold = await holdSession(process.argv[1], process.argv[2]); process.stdout.write(hold ? 'held\\n' : 'refused\\n'); await new Promise((done) => setTimeout(done, 1500)); hold?.release();`;
	const children = Array.from({ length: 6 }, () => spawn(process.execPath, ["--input-type=module", "-e", code, agent, file], { stdio: ["ignore", "pipe", "inherit"] }));
	const said = await Promise.all(children.map(async (child) => { let out = ""; child.stdout!.on("data", (chunk) => { out += chunk; }); await once(child, "exit"); return out.trim(); }));
	assert.deepEqual(said.filter((word) => word === "held").length, 1, JSON.stringify(said));
	assert.deepEqual(said.filter((word) => word === "refused").length, 5, JSON.stringify(said));
});

it("holds under an agent directory whose path is longer than a unix address holds", async () => {
	const { where } = agentDirectory();
	const agent = path.join(where, "a".repeat(60), "b".repeat(60), "agent");
	mkdirSync(agent, { recursive: true });
	assert.ok(Buffer.byteLength(path.join(agent, HOLDS, "server")) > 108);
	const server = await holdServer(agent);
	assert.ok(server, "a long agent directory holds nothing");
	assert.equal(await holdServer(agent), undefined);
	server.release();
});

it("takes a name whose cleaning was left by a killed process too, once that cleaning has stood STALE_CLEANING_MS", async () => {
	const { agent, holds, file } = agentDirectory();
	const probe = await holdSession(agent, file);
	const [name] = readdirSync(holds);
	probe!.release();
	// Left long ago: taken at once.
	await planted(holds, name, "stale");
	await planted(holds, `${name}.clean`, "stale");
	const long = new Date(Date.now() - 60_000);
	utimesSync(path.join(holds, `${name}.clean`), long, long);
	const taken = await holdSession(agent, file);
	assert.ok(taken, "a stale cleaning keeps the name");
	taken.release();
	assert.deepEqual(readdirSync(holds), []);
	// Left just now: it may be a live process's that the file system gave a removed socket's inode; taken once it has stood.
	await planted(holds, name, "stale");
	await planted(holds, `${name}.clean`, "stale");
	const asked = Date.now();
	const later = await holdSession(agent, file);
	assert.ok(later, "a stale cleaning keeps the name");
	assert.ok(Date.now() - asked >= STALE_CLEANING_MS - 100, `taken after ${Date.now() - asked} ms`);
	later.release();
	assert.deepEqual(readdirSync(holds), []);
});

it("refuses a folder of holds open to others, a link in its place, a file in the place of a name, and a session file outside the agent directory", async () => {
	{
		const { agent, holds } = agentDirectory();
		mkdirSync(holds, { recursive: true });
		chmodSync(holds, 0o755);
		await assert.rejects(holdServer(agent), (error: GuiError) => { assert.deepEqual([error.said.code, error.said.params.mode, (error.said.params.what as Said).code], ["hold.notYours", "755", "hold.whatServer"]); return true; });
		assert.deepEqual(readdirSync(holds), []);
	}
	{
		const { where, agent, holds } = agentDirectory();
		const elsewhere = path.join(where, "elsewhere");
		mkdirSync(elsewhere, { mode: 0o700 });
		mkdirSync(path.dirname(holds), { recursive: true });
		symlinkSync(elsewhere, holds);
		await assert.rejects(holdServer(agent), (error: GuiError) => { assert.deepEqual([error.said.code, (error.said.params.detail as Said).code], ["hold.made", "sessions.wayNotAFolder"]); return true; });
		assert.deepEqual(readdirSync(elsewhere), []);
	}
	{
		const { agent, holds } = agentDirectory();
		mkdirSync(holds, { recursive: true, mode: 0o700 });
		writeFileSync(path.join(holds, "server"), "");
		await assert.rejects(holdServer(agent), (error: GuiError) => { assert.equal(error.said.code, "hold.notSocket"); return true; });
		assert.ok(existsSync(path.join(holds, "server")));
	}
	{
		const { where, agent } = agentDirectory();
		await assert.rejects(holdSession(agent, path.join(where, "outside.jsonl")), (error: GuiError) => { assert.equal(error.status, 500); assert.deepEqual(error.said, { code: "hold.notUnder", params: {} }); return true; });
	}
	{
		// A folder of the user's alone that may not be written: the bind's own error is said.
		const { agent, holds } = agentDirectory();
		mkdirSync(holds, { recursive: true, mode: 0o700 });
		chmodSync(holds, 0o500);
		await assert.rejects(holdServer(agent), (error: GuiError) => { assert.deepEqual([error.said.code, error.said.params.detail], ["hold.bind", "EACCES"]); return true; });
		chmodSync(holds, 0o700);
	}
});
