import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { setImmediate } from "node:timers/promises";
import { it } from "node:test";
import { ThreadChild } from "../gui/child.ts";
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

it("records status 127 and signals, cancels consent and rejects all post-exit work", async () => {
	for (const [code, signal] of [[127, null], [null, "SIGKILL"]] as const) {
		const records: RecordData[] = [];
		const ending = code === null ? `process.kill(process.pid, 'SIGKILL')` : `process.exit(${code})`;
		const child = peer(`(id, write) => { write({ type: 'extension_ui_request', id: 'q', method: 'confirm', title: 'Consent' }); setTimeout(() => ${ending}, 100); }`, records);
		await child.trust(REPO_ROOT);
		await assert.rejects(child.command({ type: "prompt", message: "waiting" }), /arrêté/);
		assert.ok(records.some((record) => record.type === "dialogs" && (record.dialogs as unknown[]).length === 1), "the question was shown while the child lived");
		const ended = records.find((record) => record.type === "child_exit");
		assert.equal(ended?.code, code); assert.equal(ended?.signal, signal);
		assert.deepEqual(child.dialogs.replay(), []);
		await assert.rejects(child.command({ type: "prompt", message: "after" }));
		assert.throws(() => child.dialogs.answer({ type: "extension_ui_response", id: "q", confirmed: true }));
		await child.stop();
	}
});

it("shows no question a child writes once its thread has ended on an error, while the process still runs", async () => {
	const records: RecordData[] = [];
	const child = peer(`(id, write) => setTimeout(() => { write({ type: 'extension_ui_request', id: 'late', method: 'confirm', title: 'Too late' }); setTimeout(() => process.exit(0), 100); }, 300)`, records);
	await child.trust(REPO_ROOT);
	const pending = assert.rejects(child.command({ type: "prompt", message: "waiting" }), /arrêté/);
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
