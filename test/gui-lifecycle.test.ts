import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, statSync, symlinkSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { setImmediate } from "node:timers/promises";
import { it } from "node:test";
import { ThreadChild } from "../gui/child.ts";
import { GuiError } from "../gui/protocol.ts";
import { startGui } from "../gui/server.ts";
import { untilShutdown } from "../gui/shutdown.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import type { RecordData } from "../gui/dialogs.ts";

/**
 * A thread's child as a node script of the test's own: it lists the permissions command of this
 * package, then runs `onPrompt` (the source of a function of `id`, `write` and `spawn`) when a
 * prompt comes.
 */
function peer(onPrompt: string, records: RecordData[]): ThreadChild {
	const permissions = JSON.stringify(`${REPO_ROOT}/extensions/permissions/index.ts`);
	const code = `import { spawn } from 'node:child_process'; import { createInterface } from 'node:readline'; const write = (record) => process.stdout.write(JSON.stringify(record) + '\\n'); createInterface({ input: process.stdin }).on('line', (line) => { const request = JSON.parse(line); if (request.type === 'get_commands') write({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${permissions} } }] } }); if (request.type === 'prompt') (${onPrompt})(request.id, write, spawn); });`;
	return new ThreadChild({ launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", code] }), cwd: REPO_ROOT, env: { PATH: process.env.PATH }, emit: (record) => records.push(record) });
}

const until = async (holds: () => boolean, what: string): Promise<void> => {
	for (let tries = 0; tries < 500; tries++) { if (holds()) return; await new Promise((resolve) => setTimeout(resolve, 10)); }
	assert.fail(`never: ${what}`);
};

it("records status 127 and signals, cancels consent and rejects all post-exit work", async (t) => {
	for (const [code, signal] of [[127, null], [null, "SIGKILL"]] as const) {
		const records: RecordData[] = [];
		const ending = code === null ? `process.kill(process.pid, 'SIGKILL')` : `process.exit(${code})`;
		const child = peer(`(id, write) => { write({ type: 'extension_ui_request', id: 'q', method: 'confirm', title: 'Consent' }); setTimeout(() => ${ending}, 100); }`, records);
		t.after(() => child.stop());
		await child.trust(REPO_ROOT);
		await assert.rejects(child.command({ type: "prompt", message: "waiting" }), (error: GuiError) => { assert.equal(error.status, 502); assert.deepEqual(error.said, { code: "pi.stopped", params: {} }); return true; });
		assert.ok(records.some((record) => record.type === "dialogs" && (record.dialogs as unknown[]).length === 1), "the question was shown while the child lived");
		const ended = records.find((record) => record.type === "child_exit");
		assert.equal(ended?.code, code); assert.equal(ended?.signal, signal);
		assert.deepEqual(child.dialogs.replay(), []);
		await assert.rejects(child.command({ type: "prompt", message: "after" }));
		assert.throws(() => child.dialogs.answer({ type: "extension_ui_response", id: "q", confirmed: true }));
		await child.stop();
	}
});

it("shows no question a child writes once its thread has ended on an error, while the process still runs", async (t) => {
	const records: RecordData[] = [];
	const child = peer(`(id, write) => setTimeout(() => { write({ type: 'extension_ui_request', id: 'late', method: 'confirm', title: 'Too late' }); setTimeout(() => process.exit(0), 100); }, 300)`, records);
	t.after(() => child.stop());
	await child.trust(REPO_ROOT);
	const pending = assert.rejects(child.command({ type: "prompt", message: "waiting" }), (error: GuiError) => { assert.equal(error.status, 502); assert.deepEqual(error.said, { code: "pi.stopped", params: {} }); return true; });
	await setImmediate();
	// An error of the process object (a signal that could not be sent) ends the thread; the process lives on.
	const process = (child as unknown as { child: ChildProcess }).child;
	process.emit("error", new Error("kill EPERM"));
	await pending;
	await once(process, "close");
	await child.stop();
	assert.deepEqual(child.dialogs.replay(), []);
	assert.deepEqual(records.filter((record) => record.type === "dialogs" && (record.dialogs as unknown[]).length > 0), []);
});

it("delivers what the child wrote between its exit and the close of its output", async () => {
	// A process's exit comes before its last output: here a process the child left behind holds
	// the output open and writes the answer once the child has exited.
	const records: RecordData[] = [];
	const child = peer(`(id, write, spawn) => { const last = [{ type: 'message_end', message: { role: 'assistant', content: 'last words' } }, { type: 'response', id, success: true, data: 'done' }].map((record) => JSON.stringify(record) + '\\n').join(''); spawn(process.execPath, ['-e', 'setTimeout(() => process.stdout.write(' + JSON.stringify(last) + '), 300)'], { stdio: ['ignore', 'inherit', 'ignore'], detached: true }).unref(); process.exit(127); }`, records);
	await child.trust(REPO_ROOT);
	assert.equal(await child.command({ type: "prompt", message: "last words" }), "done");
	await until(() => records.some((record) => record.type === "child_exit"), "the thread ends");
	assert.deepEqual(records.filter((record) => record.type === "message_end" || record.type === "child_exit").map((record) => record.type), ["message_end", "child_exit"]);
	assert.equal(records.find((record) => record.type === "child_exit")?.code, 127);
	await child.stop();
});

/** A child whose error output is logged too, for the tests of what a process it leaves behind holds. */
function leaving(onPrompt: string, records: RecordData[], logged: string[]): ThreadChild {
	const permissions = JSON.stringify(`${REPO_ROOT}/extensions/permissions/index.ts`);
	const code = `import { spawn } from 'node:child_process'; import { createInterface } from 'node:readline'; const write = (record) => process.stdout.write(JSON.stringify(record) + '\\n'); createInterface({ input: process.stdin }).on('line', (line) => { const request = JSON.parse(line); if (request.type === 'get_commands') write({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${permissions} } }] } }); if (request.type === 'prompt') (${onPrompt})(request.id, write, spawn); });`;
	return new ThreadChild({ launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", code] }), cwd: REPO_ROOT, env: { PATH: process.env.PATH }, emit: (record) => records.push(record), log: (line) => logged.push(line) });
}

/** Ends a process of the test's own that may have ended by itself. */
function killed(pid: number | undefined): void {
	if (pid === undefined) return;
	try { process.kill(pid, "SIGKILL"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
}

it("ends a thread whose child exited while a process it left holds its output, with that output read to its end and the exit's status", async () => {
	for (const held of ["stdout", "stderr"]) {
		const records: RecordData[] = [];
		const logged: string[] = [];
		// The process left behind holds one output for a minute and writes on it after 2 s, past the grace; the child's last record and last line of error output have no line end.
		const stdio = held === "stdout" ? "['ignore', 'inherit', 'ignore']" : "['ignore', 'ignore', 'inherit']";
		const late = held === "stdout" ? `JSON.stringify({ type: 'message_end', message: { role: 'assistant', content: 'too late' } }) + '\\n'` : "'too late\\n'";
		const holder = `setTimeout(() => process.${held}.write(${late}), 2000); setTimeout(() => {}, 60000);`;
		const child = leaving(`(id, write, spawn) => { const kept = spawn(process.execPath, ['-e', ${JSON.stringify(holder)}], { stdio: ${stdio}, detached: true }); kept.unref(); write({ type: 'response', id, success: true, data: kept.pid }); process.stdout.write(JSON.stringify({ type: 'message_end', message: { role: 'assistant', content: 'last words' } })); process.stderr.write('last line', () => process.exit(3)); }`, records, logged);
		let kept: number | undefined;
		try {
			await child.trust(REPO_ROOT);
			kept = (await child.command({ type: "prompt", message: "leave a process behind" })) as number;
			const asked = Date.now();
			await until(() => child.exited, `the thread ends while a process holds its ${held}`);
			await child.stop();
			// What the process left behind writes once the thread has ended is not read.
			await new Promise((resolve) => setTimeout(resolve, Math.max(0, asked + 2500 - Date.now())));
			assert.deepEqual(records.flatMap((record) => (record.type === "message_end" ? [(record.message as { content: string }).content] : record.type === "child_exit" ? ["exit"] : [])), ["last words", "exit"], held);
			assert.equal(records.find((record) => record.type === "child_exit")?.code, 3);
			assert.deepEqual(logged, ["last line"], held);
		} finally {
			killed(kept);
			await child.stop();
		}
	}
});

it("reads a process the child left behind for as long as it writes, the grace taken again at each chunk of either output", async () => {
	for (const writes of ["stdout", "stderr"]) {
		const records: RecordData[] = [];
		const logged: string[] = [];
		// Once the child has exited, the process it left writes every 400 ms, three times on one output and then a last record: 1.6 s, past the grace of one write alone.
		const chunk = writes === "stdout" ? "JSON.stringify({ type: 'message_end', message: { role: 'assistant', content: 'chunk ' + count } }) + '\\n'" : "'chunk ' + count + '\\n'";
		const later = `let count = 0; const timer = setInterval(() => { count++; if (count < 4) process.${writes}.write(${chunk}); else { clearInterval(timer); process.stdout.write(JSON.stringify({ type: 'message_end', message: { role: 'assistant', content: 'last' } }) + '\\n'); } }, 400);`;
		const child = leaving(`(id, write, spawn) => { spawn(process.execPath, ['-e', ${JSON.stringify(later)}], { stdio: ['ignore', 'inherit', 'inherit'], detached: true }).unref(); write({ type: 'response', id, success: true }); process.exit(5); }`, records, logged);
		try {
			await child.trust(REPO_ROOT);
			await child.command({ type: "prompt", message: "write after the exit" });
			await until(() => child.exited, "the thread ends");
			const said = records.flatMap((record) => (record.type === "message_end" ? [(record.message as { content: string }).content] : record.type === "child_exit" ? ["exit"] : []));
			assert.deepEqual(said, [...(writes === "stdout" ? ["chunk 1", "chunk 2", "chunk 3"] : []), "last", "exit"], writes);
			if (writes === "stderr") assert.deepEqual(logged, ["chunk 1", "chunk 2", "chunk 3"]);
			assert.equal(records.find((record) => record.type === "child_exit")?.code, 5);
		} finally { await child.stop(); }
	}
});

it("keeps both signal handlers until cleanup finishes even during startup", async () => {
	for (const duringStart of [false, true]) {
		const signals = new EventEmitter();
		let ready!: (value: { close(): Promise<void> }) => void;
		let reaped!: () => void;
		let closes = 0;
		const cleanup = new Promise<void>((resolve) => { reaped = resolve; });
		const starting = new Promise<{ close(): Promise<void> }>((resolve) => { ready = resolve; });
		let ended = false;
		const run = untilShutdown(() => starting, signals).then((status) => { ended = true; return status; });
		assert.equal(signals.listenerCount("SIGINT"), 1);
		if (!duringStart) { ready({ close: () => { closes++; return cleanup; } }); await setImmediate(); }
		signals.emit("SIGINT"); signals.emit("SIGTERM");
		if (duringStart) ready({ close: () => { closes++; return cleanup; } });
		await setImmediate();
		assert.equal(closes, 1); assert.equal(ended, false);
		assert.equal(signals.listenerCount("SIGTERM"), 1);
		reaped(); assert.equal(await run, 130);
		assert.equal(signals.listenerCount("SIGINT"), 0); assert.equal(signals.listenerCount("SIGTERM"), 0);
	}
});

it("runs one server for an agent directory, whatever path names it, until it closes; only a test's second server runs beside it", async (t) => {
	// This test checks the French server-console guidance, not the page language.
	const previousLanguage = process.env.SEPIA_LANGUAGE;
	process.env.SEPIA_LANGUAGE = "fr";
	t.after(() => { if (previousLanguage === undefined) delete process.env.SEPIA_LANGUAGE; else process.env.SEPIA_LANGUAGE = previousLanguage; });
	const where = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-gui-one-")));
	const agent = path.join(where, "agent");
	mkdirSync(agent);
	symlinkSync(agent, path.join(where, "through"));
	mkdirSync(path.join(where, "project"));
	const env = (agentDir: string): NodeJS.ProcessEnv => ({ PATH: process.env.PATH, HOME: path.join(where, "home"), PI_CODING_AGENT_DIR: agentDir, TMPDIR: where, LANG: "C.UTF-8" });
	const launch = () => { throw new Error("no thread is made"); };
	const first = await startGui({ cwd: path.join(where, "project"), env: env(agent), launch });
	let beside: Awaited<ReturnType<typeof startGui>> | undefined;
	try {
		for (const agentDir of [agent, path.join(where, "through")]) {
			// A mutant may start this forbidden server. Keep it for cleanup only
			// after assert.rejects has observed the unexpected fulfillment.
			await assert.rejects(startGui({ cwd: where, env: env(agentDir), launch }).then(gui => {
				t.after(() => gui.close());
				return gui;
			}), (error: Error) => {
				assert.equal(error.message, `Une interface sepia tourne déjà pour ce dossier d’agent (${agent}) : une seule par dossier d’agent. Ajoutez-y ce dossier depuis sa page (« Dossier » → tapez ${where}), ou quittez-la d’abord.`);
				return true;
			}, agentDir);
		}
		beside = await startGui({ cwd: where, env: env(agent), launch, secondServer: true });
		// The name it holds is a socket of the agent directory's folder of holds, the user's alone.
		assert.equal(statSync(path.join(agent, "sepia", "holds")).mode & 0o777, 0o700);
		assert.ok(lstatSync(path.join(agent, "sepia", "holds", "server")).isSocket());
	} finally { await beside?.close(); await first.close(); }
	await (await startGui({ cwd: where, env: env(path.join(where, "through")), launch })).close();
});
