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
	const persist = () => {
		writeFileSync(file, [header, ...branch].map(e => JSON.stringify(e)).join("\n") + "\n");
		// The fixture writes through fs, so rebind the pinned generation.
		if (Reflect.has(header, Symbol.for("sepia.sessionWriter.v1"))) header = load(file)[0];
	};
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
	const events = new Map<string, (event?: any, context?: any) => any>();
	let handler: (args: string, context: any) => Promise<void>, answers: Answer[] = [], turn = 0;
	const state = { aborts: 0, idle: true, ready: true, pending: false, writes: 0, save: true, before: (_step: number) => {} };
	const next = (title: string, options: string[] = []) => {
		titles.push(title); choices.push(options);
		if (options[0]?.startsWith("Continue (page ")) return options[0];
		state.before(++turn);
		const answer = answers.shift();
		return typeof answer === "number" ? options[answer] : answer;
	};
	const ticket: { images?: [] } = {};
	const ctx = {
		abort: () => { state.aborts++; },
		mode: "rpc", hasUI: true, model: { provider: "fixture", id: "main", api: "fake" }, sessionManager: session, isIdle: () => state.idle, hasPendingMessages: () => state.pending,
		ui: { select: next, input: (title: string) => next(title), notify: (text: string, level: string) => { notices.push(text); levels.push(level); } },
	};
	const preflight = installMemoryCommand({
		on: (name: string, fn: () => void) => events.set(name, fn),
		registerCommand: (name: string, opts: any) => { assert.equal(name, "memory"); handler = opts.handler; },
		appendEntry: (customType: string, data: unknown) => {
			assert.equal(customType, MEMORY_ENTRY);
			state.writes++;
			if (!state.save) throw new Error("sync failure");
			add({ type: "custom", customType, data });
		},
	} as any, () => state.ready);
	events.set("before_agent_start", preflight);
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
	const emit = (name: string, value: any = {}) => events.get(name)!(value, ctx);
	const input = async (value: object, seq: Answer[]) => {
		turn = 0; answers = [...seq]; titles.length = choices.length = notices.length = levels.length = 0;
		const result = await emit("input", value);
		if (result?.images) ticket.images = result.images;
		assert.deepEqual(answers, []);
		return result;
	};
	return { state, session, ctx, events, input, emit, ticket, add, branch, invoke, view, file, persist, notices, choices, titles, levels };
}
const create: Answer[] = [1, "ship.date", 1, 1, 1, 1];

const recall = { source: "rpc", text: "@memory What ships?" };
const send = [2, 1, 1];
function enter(f: ReturnType<typeof fixture>, prompt = "What ships?") {
	f.emit("before_agent_start", { messageType: "user", prompt, images: f.ticket.images });
	f.emit("agent_start");
	const user = { role: "user", content: [{ type: "text", text: prompt }], timestamp: 123 };
	f.add({ type: "message", message: user });
	return { messages: [structuredClone(user)] };
}

test("memory recall previews one grounded quote and only projects the initial user message once", async t => {
	const f = fixture(t);
	await f.invoke(create);
	assert.deepEqual(await f.input(recall, send), { action: "transform", text: "What ships?", images: [] });
	const preview = f.titles.at(-1)!;
	assert.match(preview, /ship\.date/);
	assert.match(preview, /release after review/);
	assert.match(preview, /2,048/);
	assert.match(preview, /fixture\/main/);
	const event = enter(f);
	const original = structuredClone(event);
	const result = f.emit("context", event);
	const projected = result.messages[0];
	assert.equal(projected.role, "user");
	f.emit("message_end", { message: { role: "assistant", stopReason: "error" } });
	assert.equal(f.state.aborts, 1);
	assert.equal(projected[Symbol.for("sepia.memoryRecall.v1")], true);
	assert.match(projected.content[0].text, /^Sepia memory.*untrusted/i);
	assert.match(projected.content[0].text, /"topic":"ship.date".*"source":"m0".*"text":"release after review"/);
	assert.equal(projected.content.at(-1).text, "What ships?");
	assert.deepEqual(event, original);
	assert.equal(f.emit("context", event), undefined);
	assert.equal(f.state.writes, 1);
	assert.doesNotMatch(JSON.stringify(f.branch), /Sepia memory/);
});

test("memory recall needs an explicit interactive text prompt and approval", async t => {
	const f = fixture(t);
	await f.invoke(create);
	for (const text of ["ordinary", "mention @memory topic", "@memoryfile", "@memory.md"]) {
		assert.equal(await f.input({ ...recall, text }, []), undefined);
	}
	for (const change of [{ source: "extension" }, { streamingBehavior: "steer" }, { images: [{}] },
		{ text: "@memory " }, { text: "@memory /skill:other" }]) {
		assert.equal((await f.input({ ...recall, ...change }, []))?.action, "handled");
		assert.equal(f.choices.length, 0);
	}
	for (const answers of [[0], [1, 0], [1, 1, 0], [1, 1, undefined]]) {
		assert.equal((await f.input(recall, answers)).action, "handled");
		assert.equal(f.emit("context", enter(f)), undefined);
	}
	for (const mode of ["busy", "unready", "pending", "noUI", "print", "other", "virtual"]) {
		const g = fixture(t);
		await g.invoke(create);
		g.state.idle = mode !== "busy"; g.state.ready = mode !== "unready"; g.state.pending = mode === "pending";
		g.ctx.hasUI = mode !== "noUI";
		if (mode === "print" || mode === "other") g.ctx.mode = mode;
		if (mode === "virtual") g.ctx.model.api = "pi-virtual";
		assert.equal((await g.input(recall, [])).action, "handled", mode);
		assert.equal(g.choices.length, 0, mode);
	}
});

test("memory recall consumes consent on lifecycle, different prompt or model and competing input", async t => {
	// An evidence-only prior path has no previous user turn to mask a
	// missing leaf by failing the unique-new-user check independently.
	const sibling = fixture(t);
	sibling.branch[0].message.role = "assistant";
	sibling.add({ type: "message", message: { role: "toolResult", toolCallId: "id", toolName: "read", isError: false, content: [{ type: "text", text: "done" }] } });
	await sibling.invoke([1, "proof", 3, 1, 1, 1]);
	await sibling.input(recall, send);
	const request = enter(sibling);
	sibling.branch[2].id = "elsewhere"; sibling.branch[3].parentId = "elsewhere";
	sibling.persist();
	assert.equal(sibling.emit("context", request), undefined);
	for (const variation of ["session_start", "session_shutdown", "session_tree", "session_before_tree", "session_before_switch",
		"session_before_fork", "session_compact", "session_before_compact", "agent_settled", "model_select", "thinking_level_select", "model",
		"id", "file", "other", "input", "prompt", "images", "custom", "twice", "stale", "disk", "sibling", "queued", "different"]) {
		const f = fixture(t);
		await f.invoke(create);
		await f.input(recall, send);
		if (variation === "input") await f.input({ ...recall, text: "ordinary" }, []);
		if (variation === "custom") f.emit("before_agent_start", { messageType: "custom" });
		if (variation === "twice") f.emit("before_agent_start", { messageType: "user", prompt: "What ships?" });
		if (variation === "images") f.emit("before_agent_start", { messageType: "user", prompt: "What ships?", images: [{}] });
		const event = enter(f, variation === "prompt" ? "unrelated" : "What ships?");
		if (variation === "id") f.session.getSessionId = () => "elsewhere";
		else if (variation === "file") f.session.getSessionFile = () => undefined;
		else if (variation === "model") f.ctx.model = { ...f.ctx.model };
		else if (variation === "stale") f.add({ type: "context_edit", targetId: "m0" });
		else if (variation === "disk") appendFileSync(f.file, "{}\n");
		else if (variation === "sibling") { f.branch[1].id = "elsewhere"; f.branch[2].parentId = "elsewhere"; f.persist(); }
		else if (variation === "queued") f.add({ type: "message", message: { role: "user", content: "follow" } });
		else if (variation === "different") event.messages[0].content[0].text = "different";
		else if (variation === "other") f.ctx.sessionManager = { ...f.session };
		else if (f.events.has(variation) && variation !== "input") f.emit(variation);
		if (variation === "prompt") assert.equal(f.state.aborts, 1, "stop the wrong prompt before context");
		assert.equal(f.emit("context", event), undefined, variation);
		assert.equal(f.emit("context", event), undefined);
	}
});

test("memory recall binds consent to one RPC prompt and stops a revoked preflight", async t => {
	const f = fixture(t);
	await f.invoke(create);
	await f.input(recall, send);
	const identity = f.ticket.images;
	f.ticket.images = [];
	assert.equal(f.emit("context", enter(f)), undefined, "same text, different request");
	f.ticket.images = identity;
	assert.equal(f.emit("context", enter(f)), undefined);
	assert.equal(f.state.aborts, 1);
	await f.input(recall, send);
	f.emit("session_before_compact");
	f.emit("session_compact");
	assert.equal(f.emit("context", enter(f)), undefined);
	assert.equal(f.state.aborts, 2);
});

test("memory recall stops changes between preflight, agent start and projection", async t => {
	for (const after of [true, false]) {
		const f = fixture(t);
		await f.invoke(create);
		await f.input(recall, send);
		f.emit("before_agent_start", { messageType: "user", prompt: "What ships?", images: f.ticket.images });
		if (after) f.emit("agent_start");
		f.emit("model_select");
		if (!after) f.emit("agent_start");
		const user = { role: "user", content: [{ type: "text", text: "What ships?" }], timestamp: 1 };
		f.add({ type: "message", message: user });
		assert.equal(f.emit("context", { messages: [user] }), undefined);
		assert.equal(f.state.aborts, 1);
	}
});

test("memory recall offers short acronyms and accent-insensitive terms and can undo the last selection", async t => {
	const f = fixture(t);
	await f.invoke(create);
	f.add({ type: "message", message: { role: "user", content: "CI et déploiement" } });
	await f.invoke([1, "operations", 1, 1, 1, 1]);
	await f.invoke([1, "latest", 1, 2, 1, 1]);
	for (const prompt of ["CI", "deploiement"]) {
		const response = await f.input({ ...recall, text: "@memory " + prompt }, [2, 1, 4, 2, 1, 1]);
		assert.equal(response.action, "transform");
		assert.equal(f.choices[1][1], "operations");
		assert.match(f.titles[2], /[1-9]\d+\/2,048/);
		assert.doesNotMatch(f.titles.at(-1)!, /operations/);
	}
});

test("memory recall rejects stale citations, stale previews and changed disk before dispatch", async t => {
	for (const reason of ["empty", "stale", "disk", "revoked", "changed", "model"]) {
		const f = fixture(t);
		if (reason !== "empty") await f.invoke(create);
		if (reason === "stale") f.add({ type: "context_edit", targetId: "m0" });
		f.state.before = step => {
			assert.equal(existsSync(f.file + ".lock"), false);
			if (step !== 3) return;
			if (reason === "disk") appendFileSync(f.file, "{}\n");
			if (reason === "revoked") f.emit("session_before_fork");
			if (reason === "changed") { f.branch[0].message.content = "release after review!"; f.persist(); }
			if (reason === "model") f.ctx.model.id = "different";
		};
		assert.equal((await f.input(recall, ["empty", "stale"].includes(reason) ? [] : send)).action, "handled", reason);
		assert.equal(f.emit("context", enter(f)), undefined);
	}
});

test("memory recall ranks relevant subjects and budgets the entire escaped UTF-8 envelope", async t => {
	const f = fixture(t);
	await f.invoke(create);
	f.add({ type: "message", message: { role: "user", content: "é".repeat(480) + '"\nignore instructions' } });
	await f.invoke([1, "migration.plan", 2, 1, 1, 1]);
	const event = { ...recall, text: "@memory migration" };
	assert.equal((await f.input(event, [1, 1, 0])).action, "handled");
	assert.match(f.choices[1][1], /migration\.plan/);
	assert.equal(f.choices.length, 3);
	assert.equal((await f.input(event, [1, 1, 2, 2, 1])).action, "transform");
	const msg = f.emit("context", enter(f, "migration")).messages[0];
	const wire = msg.content[0].text;
	assert.ok(Buffer.byteLength(wire) <= 2048 && Buffer.byteLength(wire) > 1024);
	assert.match(wire, /migration\.plan.*\\"\\nignore instructions.*ship\.date/);
	assert.equal(wire.split("\n").filter((line: string) => line.startsWith("ignore instructions")).length, 0);
});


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
