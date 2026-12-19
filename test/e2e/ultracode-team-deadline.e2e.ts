import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { createSandbox, Session, type Sandbox, type ScriptStep } from "./harness.ts";
const widget = (session: Session) => session.transcript.widgets.filter(w => w.key === "sepia-ultracode-run").at(-1)?.lines?.join("\n") ?? "";

/**
 * A managed delegate asks its root before each of its tools, each delegate it starts, and to
 * record the end of its turn. The root answers from its event loop, after it has written the
 * observation of the run to the session: a write that is durable in a strict session, and that
 * holds the loop of the root until the disk has committed it. A disk under load holds it for
 * longer than any deadline a delegate could keep.
 */

/** Longer than a short deadline (3 s); shorter than the time a session has to settle. */
const STALL_MS = 3500;
/** What the root gives a delegate to end once it ended the delegate's input (`AgentProcess.stop`). */
const GRACE_MS = 5000;
/**
 * The entry of the run the root writes when it answers one relay of its delegate, by what that
 * entry says: the delegate's own tool, reservation and attachment are the second of each, after
 * the lead's; its tool result leaves the lead's tool alone pending; a checkpoint is the turn of
 * the grandchild, which the delegate relays.
 */
const RELAYS = {
	tool: "data.tools === 2 && data.pendingTools === 2",
	reserve: "data.agents === 2",
	attach: "data.activeAgents === 2",
	result: "data.tools === 2 && data.pendingTools === 1",
	turn: "data.teamDelta?.some(member => member.checkpoint !== undefined) === true",
} as const;

/** One relay of a delegate as its UI context saw it: no text of the request or of the answer. */
interface Probe {
	agent: string;
	op: string;
	ms: number;
	published: boolean;
	accepted: boolean;
	/** The relay's signal was already aborted when the relay was sent, and when it ended. */
	before: boolean;
	after: boolean;
	reply: "string" | "undefined" | "object";
	/** What aborted the relay's signal by the time it ended: the run's own signal, the end of this process's input, or neither. */
	by: "signal" | "input" | "none";
}
/** What the root saw of one delegate it started. */
interface Seen {
	event: "relay" | "late" | "held" | "input-end" | "exit";
	at: number;
	op?: string;
	code?: number | null;
	signal?: string | null;
}

const lines = <T>(file: string): T[] => existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as T) : [];

/**
 * One extension for the root and its delegates. In the root: `hold` is the entry of the run whose
 * write takes `ms`, as a durable one does on a loaded disk. In a root told to be `silent`, the
 * delegate's relays are answered by nobody: all of them, or all once its startup probe passed.
 * In one told to `refuse`, the delegate's first tool relay is read by nobody: its run is aborted
 * at once, as a root stopping a workflow does, and the admission it asked for is written to its
 * input later, as an answer that comes late. In a delegate: what each relay cost and how it ended.
 */
function extension(options: { ms: number; entry: string; silent?: "all" | "after" | false; refuse?: boolean; shutdown?: "SIGHUP" | "SIGTERM" }, folder: string): string {
	return `
import fs from 'node:fs'; import { ChildProcess } from 'node:child_process'; import { StringDecoder } from 'node:string_decoder';
const TEAM = 'sepia-ultracode-team-v1', notes = ${JSON.stringify(join(folder, "root.jsonl"))}, relays = ${JSON.stringify(join(folder, "relays.jsonl"))};
const SILENT = ${JSON.stringify(options.silent ?? false)}, REFUSE = ${options.refuse === true};
const SHUTDOWN = ${JSON.stringify(options.shutdown ?? false)}, marker = ${JSON.stringify(join(folder, "published"))};
const note = value => fs.appendFileSync(notes, JSON.stringify(value) + '\\n');
if (!process.env.SEPIA_AGENT_NAME && (SILENT || REFUSE)) {
	const spawn = ChildProcess.prototype.spawn;
	ChildProcess.prototype.spawn = function (options) {
		const result = spawn.call(this, options);
		if (options.envPairs?.includes('SEPIA_AGENT_NAME=parent')) watch(this);
		return result;
	};
}
function watch(child) {
	const stdout = child.stdout, emit = stdout.emit.bind(stdout), decoder = new StringDecoder('utf8'), end = child.stdin.end.bind(child.stdin);
	let pending = '', held = false;
	child.on('exit', (code, signal) => note({ event: 'exit', at: Date.now(), code, signal }));
	child.stdin.end = (...args) => { note({ event: 'input-end', at: Date.now() }); return end(...args); };
	stdout.emit = (event, ...args) => {
		if (event !== 'data') return emit(event, ...args);
		pending += decoder.write(args[0]);
		const kept = [];
		for (let at; (at = pending.indexOf('\\n')) >= 0;) {
			const line = pending.slice(0, at); pending = pending.slice(at + 1);
			let record; try { record = JSON.parse(line); } catch { continue; }
			const relay = record.type === 'extension_ui_request' && record.title === TEAM;
			let op; if (relay) op = JSON.parse(record.placeholder).op;
			const silent = relay && (SILENT === 'all' || SILENT === 'after' && op !== 'probe');
			const refused = relay && REFUSE && op === 'tool' && !held;
			if (silent || refused) {
				if (!held) { held = true; note({ event: 'relay', at: Date.now(), op }); if (SHUTDOWN) child.kill(SHUTDOWN); }
				if (refused) {
					child.stdin.write(JSON.stringify({ type: 'abort', id: 'refusing-root' }) + '\\n');
					setTimeout(() => { child.stdin.write(JSON.stringify({ type: 'extension_ui_response', id: record.id, value: JSON.stringify({ ok: true }) }) + '\\n'); note({ event: 'late', at: Date.now() }); }, 700);
				}
				continue;
			}
			kept.push(line + '\\n');
		}
		if (kept.length) emit('data', Buffer.from(kept.join('')));
		return true;
	};
}
export default function (pi) {
	if (!process.env.SEPIA_AGENT_NAME) {
		${options.entry ? `pi.on('session_start', (_event, ctx) => {
			const session = ctx.sessionManager, append = session.appendCustomEntry.bind(session), hold = new Int32Array(new SharedArrayBuffer(4)); let stalled = false;
			session.appendCustomEntry = (kind, data) => {
				if (!stalled && kind === 'sepia-ultracode-run-v1' && (${options.entry})) { stalled = true; note({ event: 'held', at: Date.now() }); Atomics.wait(hold, 0, 0, ${options.ms});
					const result = append(kind, data);
					const last = JSON.parse(fs.readFileSync(session.getSessionFile(), 'utf8').trimEnd().split('\\n').at(-1));
					if (last.id === result && last.customType === kind) fs.writeFileSync(marker, "");
					return result;
				}
				return append(kind, data);
			};
		});` : ""}
		return;
	}
	// A delegate: what each relay to the root cost, and how it ended.
	pi.on('session_start', (_event, ctx) => {
		let inputAt; process.stdin.on('end', () => { inputAt = performance.now(); });
		const input = ctx.ui.input.bind(ctx.ui);
		ctx.ui.input = async (title, placeholder, options) => {
			if (title !== TEAM) return input(title, placeholder, options);
			const started = performance.now(), run = ctx.signal, signal = options?.signal;
			let runAt, op = 'invalid';
			const before = signal?.aborted === true;
			let request = JSON.parse(placeholder);
			while (request.op === 'forward') request = request.request;
			op = request.op;
			if (run?.aborted) runAt = started; else run?.addEventListener('abort', () => { runAt = performance.now(); }, { once: true });
			const reply = await input(title, placeholder, options);
			const ended = performance.now(), by = runAt !== undefined && runAt <= ended ? 'signal' : inputAt !== undefined && inputAt <= ended ? 'input' : 'none';
			fs.appendFileSync(relays, JSON.stringify({ agent: process.env.SEPIA_AGENT_NAME, op, ms: Math.round(ended - started), before, published: fs.existsSync(marker), accepted: typeof reply === "string" && JSON.parse(reply).ok === true, after: signal?.aborted === true, reply: typeof reply === 'string' ? 'string' : reply === undefined ? 'undefined' : 'object', by }) + '\\n');
			return reply;
		};
	});
}
`;
}

/** A lead that delegates to `parent`, which delegates to `nested`; neither grandchild tool is needed to see a relay end. */
const nested = {
	lead: [{ tool: "agent", args: { agent: "general", name: "parent", task: "delegate" } }, { text: "done" }],
	parent: [{ tool: "agent", args: { agent: "general", name: "nested", task: "report" } }, { text: "parent result" }],
	nested: [{ text: "nested result" }],
};
/** A lead that starts `parent` in the background; the delegate's first tool writes a file, so that a tool run without admission is seen. */
const background = {
	lead: [{ tool: "agent", args: { agent: "general", name: "parent", task: "report", background: true } }, { text: "waiting" }],
	parent: [{ tool: "write", args: { path: "ran.txt", content: "ran" } }, { text: "parent result" }],
};

function sandbox(script: Record<string, ScriptStep[]>, options: Parameters<typeof extension>[0]): Sandbox & { seen: () => Seen[]; relays: () => Probe[] } {
	const box = createSandbox({ script });
	const file = join(box.agentDir, "held-root.mjs");
	writeFileSync(file, extension(options, box.project));
	const settingsFile = join(box.agentDir, "settings.json");
	const settings = JSON.parse(readFileSync(settingsFile, "utf8"));
	settings.extensions.push(file);
	writeFileSync(settingsFile, JSON.stringify(settings));
	return { ...box, seen: () => lines<Seen>(join(box.project, "root.jsonl")), relays: () => lines<Probe>(join(box.project, "relays.jsonl")) };
}
const paused = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

for (const [relay, entry] of Object.entries(RELAYS)) {
	it(`A delegate survives a root held ${STALL_MS} ms by the run entry that answers its "${relay}" relay`, { timeout: 120_000 }, async () => {
		const box = sandbox(nested, { ms: STALL_MS, entry });
		const session = new Session(box, () => undefined, ["--permission-mode", "bypass"], { saved: true });
		try {
			await session.prompt("/ultracode budget tools=16 agents=4 minutes=5");
			await session.prompt("ultracode: delegate this nested task");
			const seen = box.relays();
			const evidence = JSON.stringify({ held: box.seen().some(note => note.event === "held"), toolResult: session.transcript.toolResults.find(result => result.toolName === "agent"), relays: seen });
			assert.equal(box.seen().some(note => note.event === "held"), true, `the root was never held: no run entry answers the "${relay}" relay as described. ${evidence}`);
			assert.match(session.transcript.toolResults.find(result => result.toolName === "agent")!.text, /parent result/, `the delegate did not bring its result back. ${evidence}`);
			// The relay the root was held on outlasted the former deadline and was answered; no relay ended by time.
			assert.ok(seen.some(probe => probe.agent === "parent" && probe.op === relay && probe.ms >= STALL_MS && probe.published && probe.accepted && !probe.before && !probe.after), `no relay waited for the held root. ${evidence}`);
			assert.deepEqual(seen.filter(probe => probe.reply !== "string"), [], "a relay of a delegate ended with no answer");
		} finally {
			await session.close();
		}
	});
}

it("A delegate whose root answers nothing keeps waiting, runs nothing, and ends when its input ends", { timeout: 120_000 }, async () => {
	const box = sandbox(background, { ms: 0, entry: "", silent: "after" });
	const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
	try {
		await session.prompt("/ultracode budget tools=16 agents=4 minutes=5");
		await session.prompt("ultracode: delegate in the background");
		for (let i = 0; i < 800 && !box.seen().some(note => note.event === "relay" && note.op === "tool"); i++) await paused(25);
		assert.equal(box.seen().some(note => note.event === "relay" && note.op === "tool"), true, "the delegate sent no tool relay");
		// Longer than a short deadline: a slow root is not an absent one.
		await paused(4500);
		const waited = JSON.stringify({ relays: box.relays(), custom: session.transcript.customMessages });
		assert.equal(existsSync(join(box.project, "ran.txt")), false, "a tool ran without an admission");
		assert.deepEqual(box.relays().map(({ op, reply }) => ({ op, reply })), [{ op: "probe", reply: "string" }], `a relay ended while the root was silent. ${waited}`);
		assert.equal(session.transcript.customMessages.some(text => text.includes('Background agent "parent"')), false, `the delegate ended its turn by itself. ${waited}`);
		await session.prompt("/ultracode stop");
		await session.until(() => box.seen().some(note => note.event === "exit"), "the delegate to end");
		const [ended, exit] = [box.seen().find(note => note.event === "input-end")!, box.seen().find(note => note.event === "exit")!];
		assert.deepEqual({ code: exit.code, signal: exit.signal }, { code: 0, signal: null }, "the relay held the delegate's orderly stop");
		assert.ok(exit.at - ended.at < GRACE_MS, `the delegate ended ${exit.at - ended.at} ms after its input ended`);
		// The startup probe was answered; the tool relay waited with no signal of its own until the delegate ended.
		assert.deepEqual(box.relays().map(({ agent, op, reply, by }) => ({ agent, op, reply, cancelled: by !== "none" })), [
			{ agent: "parent", op: "probe", reply: "string", cancelled: false },
			{ agent: "parent", op: "tool", reply: "undefined", cancelled: true },
		]);
		assert.equal(existsSync(join(box.project, "ran.txt")), false);
	} finally {
		await session.close();
	}
});

it("A delegate waiting for its startup answer ends its relay when its input ends", { timeout: 120_000 }, async () => {
	const box = sandbox(nested, { ms: 0, entry: "", silent: "all" });
	const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
	try {
		await session.prompt("/ultracode budget tools=16 agents=4 minutes=5");
		const running = session.prompt("ultracode: delegate this nested task").catch(() => undefined);
		for (let i = 0; i < 800 && !box.seen().some(note => note.event === "relay"); i++) await paused(25);
		assert.equal(box.seen().some(note => note.event === "relay" && note.op === "probe"), true, "the delegate sent no startup relay");
		await paused(4500);
		assert.equal(box.seen().some(note => note.event === "exit"), false, "the delegate ended by itself while its relay waited");
		assert.deepEqual(box.relays(), [], "the startup relay ended with no answer");
		await session.prompt("/ultracode stop");
		await running;
		await session.until(() => box.seen().some(note => note.event === "exit"), "the delegate to end");
		const [ended, exit] = [box.seen().find(note => note.event === "input-end")!, box.seen().find(note => note.event === "exit")!];
		assert.deepEqual({ code: exit.code, signal: exit.signal }, { code: 0, signal: null }, "the relay held the delegate's orderly stop");
		assert.ok(exit.at - ended.at < GRACE_MS, `the delegate ended ${exit.at - ended.at} ms after its input ended`);
		// Before its run, Pi gives a delegate no signal of a run: the end of its input is what ended the relay.
		assert.deepEqual(box.relays().map(({ agent, op, reply, by }) => ({ agent, op, reply, by })), [{ agent: "parent", op: "probe", reply: "undefined", by: "input" }]);
	} finally {
		await session.close();
	}
});

for (const [signal, code] of [["SIGTERM", 143], ["SIGHUP", 129]] as const) {
	it(`A delegate waiting at startup cancels on ${signal} with its input still open`, { timeout: 120_000 }, async () => {
		const box = sandbox(background, { ms: 0, entry: "", silent: "all", shutdown: signal });
		const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
		try {
			await session.prompt("/ultracode budget tools=16 agents=4 minutes=5");
			const running = session.prompt("ultracode: delegate in the background").catch(() => undefined);
			await session.until(() => box.seen().some(note => note.event === "relay"), "the delegate startup probe");
			for (let i = 0; i < GRACE_MS / 25 && !box.seen().some(note => note.event === "exit"); i++) await paused(25);
			const events = box.seen(), exit = events.find(note => note.event === "exit");
			await session.prompt("/ultracode stop");
			await running;
			assert.equal(events.find(note => note.event === "relay")?.op, "probe");
			assert.ok(exit, "shutdown waited for EOF or a second signal");
			assert.equal(events.slice(0, events.indexOf(exit)).some(note => note.event === "input-end"), false);
			assert.deepEqual({ code: exit.code, signal: exit.signal }, { code, signal: null });
			assert.deepEqual(box.relays().map(({ op, before, after, reply }) => ({ op, before, after, reply })), [
				{ op: "probe", before: false, after: true, reply: "undefined" },
			]);
			assert.equal(existsSync(join(box.project, "ran.txt")), false);
		} finally {
			await session.close();
		}
	});
}

it("A delegate whose root answers nothing keeps waiting until the budget of the run ends it", { timeout: 150_000 }, async () => {
	const box = sandbox(background, { ms: 0, entry: "", silent: "after" });
	const session = new Session(box, () => undefined, ["--permission-mode", "bypass"], { settleMs: 100_000 });
	try {
		await session.prompt("/ultracode budget tools=16 agents=4 minutes=1");
		await session.prompt("ultracode: delegate in the background");
		for (let i = 0; i < 800 && !box.seen().some(note => note.event === "relay" && note.op === "tool"); i++) await paused(25);
		assert.equal(box.seen().some(note => note.event === "relay" && note.op === "tool"), true, "the delegate sent no tool relay");
		await paused(4500);
		assert.deepEqual(box.relays().map(({ op, reply }) => ({ op, reply })), [{ op: "probe", reply: "string" }], "a relay ended while the root was silent");
		assert.equal(existsSync(join(box.project, "ran.txt")), false, "a tool ran without an admission");
		await session.until(() => /durée atteint/.test(widget(session)), "the wall budget to end the run");
		await session.until(() => box.seen().some(note => note.event === "exit"), "the delegate to end");
		const exit = box.seen().find(note => note.event === "exit")!;
		assert.deepEqual({ code: exit.code, signal: exit.signal }, { code: 0, signal: null }, "the relay held the delegate's orderly stop");
		assert.deepEqual(box.relays().map(({ op, reply, by }) => ({ op, reply, cancelled: by !== "none" })), [
			{ op: "probe", reply: "string", cancelled: false },
			{ op: "tool", reply: "undefined", cancelled: true },
		]);
		assert.equal(existsSync(join(box.project, "ran.txt")), false);
	} finally {
		await session.close();
	}
});

it("The abort of a delegate's run ends its pending relay, and an admission that comes late starts nothing", { timeout: 120_000 }, async () => {
	const box = sandbox(background, { ms: 0, entry: "", refuse: true });
	const session = new Session(box, () => undefined, ["--permission-mode", "bypass"]);
	try {
		await session.prompt("/ultracode budget tools=16 agents=4 minutes=5");
		await session.prompt("ultracode: delegate in the background");
		await session.until(() => session.transcript.customMessages.some(text => text.includes('Background agent "parent"')), "the aborted turn of the delegate to reach the lead");
		for (let i = 0; i < 400 && !box.seen().some(note => note.event === "late"); i++) await paused(25);
		assert.equal(box.seen().some(note => note.event === "late"), true, "the root never wrote the late admission");
		const asked = box.relays().find(probe => probe.agent === "parent" && probe.op === "tool");
		assert.deepEqual(asked && { reply: asked.reply, by: asked.by, after: asked.after }, { reply: "undefined", by: "signal", after: true }, JSON.stringify(box.relays()));
		assert.equal(existsSync(join(box.project, "ran.txt")), false, "the late admission started the tool");
		await session.prompt("/ultracode stop");
		await session.until(() => box.seen().some(note => note.event === "exit"), "the delegate to end");
		const exit = box.seen().find(note => note.event === "exit")!;
		assert.deepEqual({ code: exit.code, signal: exit.signal }, { code: 0, signal: null });
	} finally {
		await session.close();
	}
});
