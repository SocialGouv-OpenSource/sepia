import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { installMemoryCommand } from "../extensions/shared/memory-command.ts";
import { MEMORY_ENTRY, readTaskMemory } from "../extensions/shared/task-memory.ts";

const { load } = await import(new URL("../bin/session-storage.mjs", import.meta.url).href);

type Answer = number | string | undefined;
function fixture(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "memory-command-"));
	t.after(() => rmSync(root, { force: true, recursive: true }));
	const file = join(root, "session.jsonl");
	let header = { type: "session", id: "session" };
	const branch: any[] = [];
	const persist = () => writeFileSync(file, [header, ...branch].map(e => JSON.stringify(e)).join("\n") + "\n");
	function add(entry: object) {
		branch.push({ id: "m" + branch.length, parentId: branch.at(-1)?.id ?? null, ...entry });
		persist();
	}
	add({ type: "message", message: { role: "user", content: "release after review" } });
	header = load(file)[0];
	const session = {
		getSessionId: () => header.id, getSessionFile: (): string | undefined => file, getLeafId: () => branch.at(-1)?.id ?? null,
		getHeader: () => header, getEntries: () => branch, getBranch: () => branch,
	};
	const notices: string[] = [], titles: string[] = [], choices: string[][] = [], levels: string[] = [];
	const events = new Map<string, () => void>();
	let handler: (args: string, context: any) => Promise<void>, answers: Answer[] = [], turn = 0;
	const state = { idle: true, ready: true, pending: false, writes: 0, save: true, before: (_step: number) => {} };
	const next = (title: string, options: string[] = []) => {
		titles.push(title); choices.push(options);
		state.before(++turn);
		const answer = answers.shift();
		return typeof answer === "number" ? options[answer] : answer;
	};
	const ctx = {
		mode: "rpc", hasUI: true, sessionManager: session, isIdle: () => state.idle, hasPendingMessages: () => state.pending,
		ui: { select: next, input: (title: string) => next(title), notify: (text: string, level: string) => { notices.push(text); levels.push(level); } },
	};
	installMemoryCommand({
		on: (name: string, fn: () => void) => events.set(name, fn),
		registerCommand: (name: string, opts: any) => { assert.equal(name, "memory"); handler = opts.handler; },
		appendEntry: (customType: string, data: unknown) => {
			assert.equal(customType, MEMORY_ENTRY);
			state.writes++;
			if (!state.save) throw new Error("sync failure");
			add({ type: "custom", customType, data });
		},
	} as any, () => state.ready);
	const invoke = async (input: Answer[], args = "") => {
		turn = 0; answers = [...input]; titles.length = choices.length = notices.length = levels.length = 0;
		await handler(args, ctx);
		assert.deepEqual(answers, [], titles.join("\n") + "\n" + notices.join("\n"));
	};
	const view = () => {
		const r = readTaskMemory(session);
		assert.ok(r.ok);
		return r.value.items;
	};
	return { state, session, ctx, events, add, branch, invoke, view, file, persist, notices, choices, titles, levels };
}
const create: Answer[] = [1, "ship.date", 1, 1, 1, 1];

test("memory command previews exact literals before adding, replacing and forgetting", async t => {
	const f = fixture(t);
	await f.invoke(create);
	assert.deepEqual(f.levels, ["info"]);
	assert.equal(f.view()[0].kind, "decision");
	assert.match(f.titles.at(-1)!, /"release after review"/);
	assert.equal(existsSync(f.file + ".lock"), false);
	await f.invoke([2, 0]);
	assert.match(f.titles[1], /ship.date.*#1[\s\S]*m0.*0 \[0, 20\)/);
	await f.invoke([2, 1, 2, 1, 2, "after review", 1]);
	assert.match(f.titles.at(-1)!, /"release after review"[\s\S]*"after review"/);
	assert.equal(f.view()[0].kind, "requirement");
	assert.equal(f.view()[0].start, 8);
	await f.invoke([2, 2, 0]);
	assert.equal(f.view().length, 1);
	await f.invoke([2, 2, 1]);
	assert.match(f.titles.at(-1)!, /"after review"/);
	assert.deepEqual(f.view(), []);
	assert.equal(f.state.writes, 3);
});

test("memory command never assumes an answer or overwrites a duplicate", async t => {
	const f = fixture(t);
	for (let i = 0; i < create.length; i++) await f.invoke([...create.slice(0, i), undefined]);
	for (const answer of [0, "unknown"]) await f.invoke([...create.slice(0, -1), answer]);
	for (const topic of ["A", "", "a,", "a".repeat(49)]) await f.invoke([1, topic]);
	assert.equal(f.state.writes, 0);
	await f.invoke(create);
	await f.invoke([1, "ship.date"]);
	assert.equal(f.choices.length, 2);
	await f.invoke([2, 1, 2, 1, 1, 0]);
	assert.equal(f.state.writes, 1);
	assert.equal(f.view()[0].kind, "decision");
});

test("memory command offers only the right roles, parts and unedited messages", async t => {
	const f = fixture(t);
	const tool = { role: "toolResult", isError: false, toolName: "read", toolCallId: "call", details: "hidden", content: [{ type: "image", data: "hidden" }, { type: "text", text: "ok\nproof" }] };
	for (const message of [tool, { ...tool, isError: true }, { ...tool, isError: undefined }, { role: "assistant", content: "hidden" }, { role: "user", content: "removed" }]) f.add({ type: "message", message });
	f.add({ type: "context_edit", targetId: "m5" });
	await f.invoke([1, "proof", 3, 1, 3, "3 8", 1]);
	assert.equal(f.choices[3].length, 2);
	assert.doesNotMatch(JSON.stringify([f.choices, f.titles]), /hidden|removed/);
	assert.equal(f.view()[0].source, "m1");
	assert.equal(f.view()[0].part, 1);
	assert.match(f.titles.at(-1)!, /"proof"/);
	f.add({ type: "context_edit", targetId: "m1" });
	await f.invoke([1, "other", 3]);
	assert.deepEqual(f.levels, ["warning"]);
	await f.invoke([1, "test", 2, 0]);
	assert.equal(f.choices[3].length, 2);
	assert.doesNotMatch(JSON.stringify(f.choices[3]), /hidden|removed|proof/);
	await f.invoke([2, 2, 1]);
	assert.doesNotMatch(f.titles.at(-1)!, /"proof"/);
	assert.deepEqual(f.view(), []);
});

test("memory command refuses ambiguous phrases and unsafe or oversized selections", async t => {
	const f = fixture(t);
	f.add({ type: "message", message: { role: "user", content: "aaa\u001b[0m😀" + "é".repeat(600) } });
	for (const value of ["aa", "", "absent"]) {
		await f.invoke([1, "a", 1, 1, 1, value]);
		assert.deepEqual(f.levels, ["warning"]);
	}
	for (const value of ["3 4", "1 0", "7 8", "9 609", "12 841", "0 +1"]) await f.invoke([1, "a", 1, 1, 2, value]);
	assert.equal(f.choices[4].length, 3);
	assert.doesNotMatch(f.titles.join(""), /\u001b/);
	assert.equal(f.state.writes, 0);
	await f.invoke([1, "x", 1, 1, 2, "7 9", 1]);
	assert.match(f.titles.at(-1)!, /"😀"/);
});

test("memory command pages recent sources and every saved topic", async t => {
	const f = fixture(t);
	for (let i = 0; i < 6; i++) {
		f.add({ type: "message", message: { role: "user", content: "note " + i } });
		await f.invoke([1, "note" + i, 1, 1, 1, 1]);
	}
	await f.invoke([1, "old", 2, 7, 1, 1, 1]);
	assert.equal(f.choices[3].length, 8);
	assert.match(f.choices[3][1], /note 5/);
	assert.match(f.titles.at(-1)!, /release after review/);
	await f.invoke([7, 3, 2, 1]);
	assert.equal(f.view().length, 6);
	assert.equal(f.view().some(i => i.topic === "old"), false);
});

test("memory command requires an idle interactive owner and no inline args", async t => {
	for (const mode of ["busy", "unready", "pending", "print", "noUI", "args"]) {
		const f = fixture(t);
		f.state.idle = mode !== "busy"; f.state.ready = mode !== "unready"; f.state.pending = mode === "pending";
		f.ctx.hasUI = mode !== "noUI"; f.ctx.mode = mode === "print" ? mode : "rpc";
		await f.invoke([], mode === "args" ? "save" : "");
		assert.equal(f.choices.length, 0, mode);
		assert.deepEqual(f.levels, ["warning"], mode);
	}
});

test("memory command revokes an open confirmation on lifecycle or ownership changes", async t => {
	for (const event of ["session_start", "session_before_tree", "session_tree", "session_before_switch", "session_before_compact", "session_compact", "session_shutdown", "session_before_fork", "agent_start", "input", "pending", "busy", "unready", "leaf", "file", "id"]) {
		const f = fixture(t);
		f.state.before = step => {
			if (step !== 6) return;
			if (event === "pending") f.state.pending = true;
			else if (event === "busy") f.state.idle = false;
			else if (event === "unready") f.state.ready = false;
			else if (event === "leaf") f.add({ type: "label" });
			else if (event === "file") f.session.getSessionFile = () => undefined;
			else if (event === "id") f.session.getSessionId = () => "changed";
			else f.events.get(event)!();
		};
		await f.invoke(create);
		assert.equal(f.state.writes, 0, event);
		assert.deepEqual(f.levels, ["warning"], event);
	}
});

test("memory command rejects a competing writer, changed preview and stale disk state", async t => {
	for (const conflict of ["lock", "tail", "header", "rewrite", "preview"]) {
		const f = fixture(t);
		f.state.before = step => {
			if (step !== 6) return;
			assert.equal(existsSync(f.file + ".lock"), false);
			if (conflict === "lock") mkdirSync(f.file + ".lock");
			if (conflict === "tail") appendFileSync(f.file, "{}\n");
			if (conflict === "header") writeFileSync(f.file, "{}\n");
			if (conflict === "rewrite") f.branch[0].message.content = "changed";
			if (conflict === "preview") { f.branch[0].message.content = "changed after review"; f.persist(); }
		};
		await f.invoke(create);
		assert.equal(f.state.writes, 0, conflict);
		assert.deepEqual(f.levels, ["warning"], conflict);
		assert.equal(existsSync(f.file + ".lock"), conflict === "lock");
	}
});

test("memory command is read-only with a system Pi writer", async t => {
	const f = fixture(t);
	await f.invoke(create);
	const plain = { ...f.session.getHeader() };
	f.session.getHeader = () => plain;
	await f.invoke([2, 0]);
	assert.match(f.titles[1], /release after review/);
	await f.invoke([2, 2]);
	assert.deepEqual(f.levels, ["warning"]);
	assert.equal(f.state.writes, 1);
});

test("memory command accepts equivalent whitespace in a saved transcript", async t => {
	const f = fixture(t);
	writeFileSync(f.file, "\ufeff\r\n" + [f.session.getHeader(), ...f.branch].map(e => " " + JSON.stringify(e) + " ").join("\r\n\r\n"));
	await f.invoke(create);
	assert.equal(f.state.writes, 1);
	assert.deepEqual(f.levels, ["info"]);
});

test("memory command rejects a second byte order mark or one inside a transcript", async t => {
	for (const position of ["header", "message"]) {
		const f = fixture(t);
		f.state.before = step => {
			if (step !== 6) return;
			const header = JSON.stringify(f.session.getHeader());
			const message = JSON.stringify(f.branch[0]);
			writeFileSync(f.file, position === "header" ? "\ufeff\ufeff" + header + "\n" + message + "\n"
				: header + "\n\ufeff" + message + "\n");
		};
		await f.invoke(create);
		assert.throws(() => load(f.file), /SEPIA_SESSION_CORRUPT_LINE/);
		assert.equal(f.state.writes, 0, position);
		assert.deepEqual(f.levels, ["warning"]);
	}
});

test("memory command refuses volatile sessions and never retries an uncertain append", async t => {
	const f = fixture(t);
	f.state.save = false;
	await f.invoke(create);
	assert.equal(f.state.writes, 1);
	assert.deepEqual(f.levels, ["warning"]);
	assert.equal(existsSync(f.file + ".lock"), false);
	f.session.getSessionFile = () => undefined;
	await f.invoke(create.slice(0, -1));
	assert.equal(f.state.writes, 1);
	assert.deepEqual(f.levels, ["warning"]);
});
