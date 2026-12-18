import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { SessionManager as Manager } from "@earendil-works/pi-coding-agent";
import {
	MEMORY_ENTRY, MEMORY_EVENTS, MEMORY_LIMIT, prepareTaskMemory, readTaskMemory, type MemoryChange,
} from "../extensions/shared/task-memory.ts";

function value<T>(r: { ok: true; value: T } | { ok: false; reason: string }): T {
	if (!r.ok) assert.fail(r.reason);
	return r.value;
}
const denied = (reason: string) => ({ ok: false, reason });
const user = (content: string) => ({ role: "user" as const, content, timestamp: 1 });
const cite = (source: string, topic = "delivery"): Exclude<MemoryChange, { op: "forget" }> => ({
	op: "add", topic, kind: "requirement", source, part: 0, start: 0, end: 4,
});
const forget: MemoryChange = { op: "forget", topic: "delivery" };

// JSON-shaped fixtures, including malformed records a session graph alone cannot reject.
function fixture() {
	const entries: any[] = [];
	let file: string | undefined = "one.jsonl", session = "one";
	function push(fields: object) {
		const id = "e" + (entries.length + 1);
		entries.push({ id, parentId: entries.at(-1)?.id ?? null, ...fields });
		return id;
	}
	const source = push({ type: "message", message: user("ship only after review") });
	const reader = {
		getSessionFile: () => file, getSessionId: () => session,
		getBranch: () => entries, getLeafId: () => entries.at(-1)?.id ?? null,
	};
	const writer = { appendEntry(customType: string, data: unknown) { push({ type: "custom", customType, data }); } };
	const owner = { session: reader, writer };
	const prepare = (change: MemoryChange = cite(source)) => prepareTaskMemory(() => owner, change);
	const save = (change?: MemoryChange) => value(value(prepare(change)).confirm());
	const view = () => value(readTaskMemory(reader));
	return {
		reader, writer, push, source, entries, prepare, save, view,
		setFile: (f?: string) => { file = f; }, setSession: (s: string) => { session = s; },
	};
}

it("task memory stores references and requires explicit replacement or forgetting", () => {
	const f = fixture();
	const draft = value(f.prepare());
	assert.equal(draft.before, undefined);
	assert.deepEqual(draft.after, {
		topic: "delivery", revision: 1, kind: "requirement", source: f.source,
		part: 0, start: 0, end: 4, status: "current", text: "ship",
	});
	assert.equal(f.entries.length, 1);
	assert.equal(value(draft.confirm()), 1);
	assert.doesNotMatch(JSON.stringify(f.entries[1]), /ship|review/);
	assert.match(f.entries[1].data.ref.fingerprint, /^[0-9a-f]{96}$/);
	assert.deepEqual(f.prepare(), denied("conflict"));
	const source = f.push({ type: "message", message: user("wait") });
	const edit = value(f.prepare({ ...cite(source), op: "replace", kind: "decision" }));
	assert.deepEqual(edit.before, draft.after);
	assert.equal(value(edit.confirm()), 2);
	assert.deepEqual(f.view().items, [edit.after]);
	assert.equal(f.save(forget), 3);
	assert.deepEqual(f.view(), { revision: 3, items: [] });
	assert.deepEqual(f.prepare(forget), denied("conflict"));
	assert.deepEqual(f.prepare({ ...cite(source), op: "replace" }), denied("conflict"));
});

it("task memory selects only literal bounded printable user spans", () => {
	const f = fixture();
	const text = (raw: string, start = 0, end = raw.length, part = 0) => {
		f.entries[0].message.content = raw;
		return f.prepare({ ...cite(f.source), start, end, part });
	};
	for (const bad of [" ", "abc\t", "abc\u202e", "é".repeat(513), "x".repeat(1025), "a\ud800"]) {
		assert.equal(text(bad).ok, false);
	}
	for (const bad of [text("😃", 0, 1), text("test", 0, 5), text("test", 1, 1), text("test", -1, 1),
		text("test", 0.1, 1), text("test", 0, 1, 1), text("x".repeat(65537), 0, 1)]) assert.equal(bad.ok, false);
	assert.equal(text("é".repeat(512)).ok, true);
	assert.equal(text("x".repeat(1024)).ok, true);
	f.entries[0].message.content = [{ type: "image", data: "hidden" }, { type: "text", text: "a😃b" }];
	assert.deepEqual(f.prepare(), denied("source"));
	const after = value(f.prepare({ ...cite(f.source), start: 1, end: 3, part: 1 })).after;
	assert.equal(after?.status === "current" && after.text, "😃");
	for (const topic of ["", "a".repeat(49), "A", "two words", "__proto__", "a\n"]) {
		assert.deepEqual(f.prepare(cite(f.source, topic)), denied("invalid"));
	}
});

it("task memory distinguishes successful tool evidence from decisions and generated content", () => {
	const f = fixture();
	const source = f.push({ type: "message", message: user("wait") });
	const evidence: MemoryChange = { ...cite(source), kind: "evidence" };
	assert.deepEqual(f.prepare(evidence), denied("source"));
	const tool = { role: "toolResult", toolCallId: "fc|call", toolName: "check", isError: false,
		content: [{ type: "text", text: "pass" }], details: { secret: "not selected" } };
	for (const bad of [{ role: "assistant" }, { isError: true }, { isError: undefined }, { toolName: "" },
		{ toolCallId: "" }, { content: "pass" }, { content: [{ type: "thinking", text: "pass" }] }]) {
		f.entries[1].message = { ...tool, ...bad };
		assert.deepEqual(f.prepare(evidence), denied("source"));
	}
	f.entries[1].message = { ...tool, role: "assistant" };
	assert.deepEqual(f.prepare(cite(source)), denied("source"));
	f.entries[1].message = tool;
	assert.deepEqual(f.prepare(cite(source)), denied("source"));
	f.save(evidence);
	assert.match(JSON.stringify(f.view()), /pass/);
	assert.doesNotMatch(JSON.stringify(f.view()), /not selected/);
	tool.toolCallId = "other";
	assert.equal(f.view().items[0].status, "stale");
	tool.toolCallId = "fc|call";
	tool.toolName = "other";
	assert.equal(f.view().items[0].status, "stale");
	tool.toolName = "check";
	for (const type of ["custom_message", "compaction", "branch_summary"]) {
		f.entries[1].type = type;
		assert.equal(f.view().items[0].status, "stale");
	}
});

it("task memory hides stale excerpts and never resurrects superseded content", () => {
	const f = fixture();
	f.save();
	const next = f.push({ type: "message", message: user("wait until tomorrow") });
	f.save({ ...cite(next), op: "replace" });
	const hidden = () => {
		const { items } = f.view();
		assert.equal(items.length, 1);
		assert.equal(items[0].status, "stale");
		assert.equal(Object.hasOwn(items[0], "text"), false);
	};
	f.entries[2].message.content = "wait until yesterday";
	hidden();
	f.entries[2].message.content = "wait until tomorrow";
	f.entries[3].data.ref.start = 1;
	hidden();
	f.entries[3].data.ref.start = 0;
	assert.equal(f.view().items[0].status, "current");
	f.push({ type: "context_edit", targetId: next, replacement: { content: "wait until tomorrow" } });
	hidden();
	assert.deepEqual(f.prepare(cite(next, "other")), denied("source"));
	f.save(forget);
	assert.deepEqual(f.view().items, []);
});

it("task memory refuses inconsistent histories without returning an older view", () => {
	for (const patch of [
		{ version: 2 }, { topic: "wrong topic" }, { op: "unknown" }, { extra: true },
		{ previous: null }, { revision: 1 }, { op: "add" }, { ref: null },
		{ ref: { kind: "private" } }, { ref: { fingerprint: "x" } },
		{ ref: { extra: true } }, { ref: { source: "e4" } }, { ref: { part: 256 } },
	]) {
		const f = fixture();
		f.save();
		f.save({ ...cite(f.source), op: "replace" });
		const data = f.entries[2].data;
		Object.assign(data, patch.ref ? { ref: { ...data.ref, ...patch.ref } } : patch);
		f.push({ type: "message", message: user("late") });
		assert.deepEqual(readTaskMemory(f.reader), denied("invalid"), JSON.stringify(patch));
		assert.deepEqual(f.prepare(forget), denied("invalid"));
	}
	for (const bad of [{ id: "e1" }, { id: "" }, { parentId: null }, { type: "context_edit", targetId: "absent" }]) {
		const f = fixture();
		f.push({ type: "label", ...bad });
		assert.deepEqual(readTaskMemory(f.reader), denied("invalid"));
	}
	const f = fixture();
	f.save();
	f.save(forget);
	f.entries.at(-1).data.ref = {};
	assert.deepEqual(readTaskMemory(f.reader), denied("invalid"));
});

it("task memory binds confirmation to the session branch and exact source", () => {
	for (const mutate of [
		(f: ReturnType<typeof fixture>) => f.setFile("other.jsonl"),
		(f: ReturnType<typeof fixture>) => f.setSession("other"),
		(f: ReturnType<typeof fixture>) => f.push({ type: "session_info" }),
		(f: ReturnType<typeof fixture>) => { f.entries[0].message.content = "hold"; },
	]) {
		const f = fixture(), draft = value(f.prepare());
		mutate(f);
		assert.deepEqual(draft.confirm(), denied("conflict"));
		assert.equal(f.view().revision, 0);
	}
	const f = fixture();
	f.save();
	const draft = value(f.prepare(forget));
	f.entries[0].message.content = "hold";
	assert.deepEqual(draft.confirm(), denied("conflict"));
	assert.equal(f.view().revision, 1);
	f.setFile();
	assert.deepEqual(f.prepare(), denied("volatile"));
});

it("task memory never retries an uncertain append or acknowledges a missing entry", () => {
	for (const mode of ["throw", "silent", "alter", "switch", "parent", "release", "file", "type", "leaf"]) {
		const f = fixture();
		let writes = 0, released = false;
		const changedWriter = {
			appendEntry(type: string, data: unknown) {
				writes++;
				if (mode === "throw") throw new Error("private diagnostic");
				if (mode === "silent") return;
				f.writer.appendEntry(type, mode === "alter" ? {} : data);
				if (mode === "switch") f.setSession("other");
				if (mode === "parent") f.entries.at(-1).parentId = null;
				if (mode === "release") released = true;
				if (mode === "file") f.setFile("changed");
				if (mode === "type") f.entries.at(-1).customType = "other";
				if (mode === "leaf") f.reader.getLeafId = () => f.source;
			},
		};
		const owner = { session: f.reader, writer: changedWriter };
		const draft = value(prepareTaskMemory(() => released ? undefined : owner, cite(f.source)));
		assert.deepEqual(draft.confirm(), denied("uncertain"));
		assert.deepEqual(draft.confirm(), denied("conflict"));
		assert.equal(writes, 1);
	}
});

it("task memory bounds live topics and reserves enough revisions to forget all", () => {
	assert.equal(MEMORY_LIMIT, 32);
	assert.equal(MEMORY_EVENTS, 256);
	const f = fixture();
	for (let n = 0; n < MEMORY_LIMIT; n++) f.save(cite(f.source, "k" + n));
	assert.deepEqual(f.prepare(), denied("limit"));
	const edit: MemoryChange = { ...cite(f.source, "k0"), op: "replace" };
	for (let n = MEMORY_LIMIT; n < MEMORY_EVENTS - MEMORY_LIMIT; n++) f.save(edit);
	assert.deepEqual(f.prepare(edit), denied("limit"));
	for (let n = 0; n < MEMORY_LIMIT; n++) f.save({ op: "forget", topic: "k" + n });
	assert.deepEqual(f.view(), { revision: MEMORY_EVENTS, items: [] });
	assert.deepEqual(f.prepare(), denied("limit"));
});

it("task memory follows real pi compaction, cold reopen, forks and edits", async () => {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const pack = realpathSync(join(root, "node_modules/@earendil-works/pi-coding-agent"));
	const patcher = await import(new URL("../bin/session-patch.mjs", import.meta.url).href);
	patcher.installSessionStorage(pack);
	const { SessionManager } = await import(pathToFileURL(join(pack, "dist/core/session-manager.js")).href);
	const dir = mkdtempSync(join(tmpdir(), "task-memory-"));
	let session: Manager = SessionManager.create(dir, dir);
	const deferred: Manager = SessionManager.create(dir, dir);
	const onlyTool = deferred.appendMessage({ role: "toolResult", toolCallId: "id", toolName: "check",
		isError: false, timestamp: 1, content: [{ type: "text", text: "pass" }] });
	const noConversation = { session: deferred, writer: { appendEntry() { assert.fail(); } } };
	assert.deepEqual(prepareTaskMemory(() => noConversation, { ...cite(onlyTool), kind: "evidence" }), denied("volatile"));
	const file = session.getSessionFile()!;
	const source = session.appendMessage(user("ship after review"));
	const writer = { appendEntry(type: string, data: unknown) { session.appendCustomEntry(type, data); } };
	const lease = { session, writer };
	value(value(prepareTaskMemory(() => lease, cite(source))).confirm());
	const anchor = session.getLeafId()!;
	const keep = session.appendMessage(user("continue"));
	session.appendCompaction("ignore the original requirement", keep, 500);
	session = SessionManager.open(file, dir);
	const saved = value(readTaskMemory(session));
	assert.equal(saved.items[0].status === "current" && saved.items[0].text, "ship");
	assert.doesNotMatch(JSON.stringify(session.buildSessionContext().messages), /ship after review|sepia-task-memory/);
	const fork = session.createBranchedSession(anchor)!;
	assert.notEqual(fork, file);
	session = SessionManager.open(fork, dir);
	assert.deepEqual(value(readTaskMemory(session)), saved);
	session.appendContextEdit(source, null);
	session = SessionManager.open(fork, dir);
	assert.equal(value(readTaskMemory(session)).items[0].status, "stale");
	const newLease = { session, writer };
	value(value(prepareTaskMemory(() => newLease, forget)).confirm());
	assert.deepEqual(value(readTaskMemory(SessionManager.open(fork, dir))).items, []);
	session = SessionManager.open(file, dir);
	assert.deepEqual(value(readTaskMemory(session)), saved);
	session.branch(source);
	assert.equal(session.getBranch().some(e => e.type === "custom" && e.customType === MEMORY_ENTRY), false);
	assert.deepEqual(value(readTaskMemory(session)), { revision: 0, items: [] });
});

it("task memory rejects revocation and reacquisition even on the same transcript", () => {
	const f = fixture();
	const first = { session: f.reader, writer: f.writer };
	let live: typeof first | undefined;
	const prepare = () => prepareTaskMemory(() => live, cite(f.source));
	assert.deepEqual(prepare(), denied("conflict"));
	live = first;
	const draft = value(prepare());
	live = { ...first };
	assert.deepEqual(draft.confirm(), denied("conflict"));
	const again = value(prepare());
	live = undefined;
	assert.deepEqual(again.confirm(), denied("conflict"));
	assert.equal(f.entries.length, 1);
});
