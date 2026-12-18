/** Branch-local operator bookmarks. No inference, prompt injection, grants or replay. */
import { createHash } from "node:crypto";
import type { ExtensionAPI, SessionEntry, SessionManager } from "@earendil-works/pi-coding-agent";
import { printable } from "./visible.ts";

export const MEMORY_ENTRY = "sepia-task-memory-v1";
export const MEMORY_LIMIT = 32;
export const MEMORY_EVENTS = 256;
type Session = Pick<SessionManager, "getSessionId" | "getSessionFile" | "getBranch" | "getLeafId">;
type Writer = Pick<ExtensionAPI, "appendEntry">;
type Kind = "decision" | "requirement" | "evidence";
interface Selection {
	kind: Kind;
	source: string;
	part: number;
	start: number;
	end: number;
}
export type MemoryChange =
	| ({ op: "add" | "replace"; topic: string } & Selection)
	| { op: "forget"; topic: string };
type Reference = Selection & { fingerprint: string };
type RecordData = {
	version: 1;
	revision: number;
	previous: string | null;
	topic: string;
} & ({ op: "add" | "replace"; ref: Reference } | { op: "forget" });

export type MemoryItem = Readonly<Selection & { topic: string; revision: number } & (
	| { status: "current"; text: string }
	| { status: "stale" }
)>;
export interface MemoryView {
	revision: number;
	items: readonly MemoryItem[];
}

type Reason = "invalid" | "source" | "conflict" | "limit" | "volatile" | "uncertain";
type Refusal = { ok: false; reason: Reason };
type Result<T> = Refusal | { ok: true; value: T };
const fail = (reason: Reason): Refusal => ({ ok: false, reason });
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const identifier = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
const topicName = (v: unknown): v is string => typeof v === "string" && /^[a-z][a-z0-9.-]{0,47}$/.test(v);
const toolId = (v: unknown): v is string => typeof v === "string" && /^[!-~]{1,256}$/.test(v);
const index = (n: number) => Number.isSafeInteger(n) && n >= 0;
const fields = (obj: object, names: string[]) =>
	Object.keys(obj).length === names.length && names.every(name => Object.hasOwn(obj, name));

function selectionValid(s: Selection): boolean {
	return ["requirement", "decision", "evidence"].includes(s.kind) && identifier(s.source)
		&& index(s.part) && s.part < 256 && index(s.start) && index(s.end)
		&& s.start < s.end && s.end <= 65536 && s.end - s.start <= 1024;
}

function recordValid(value: unknown): value is RecordData {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const r = value as RecordData;
	if (r.version !== 1 || !topicName(r.topic)) return false;
	const keys = ["version", "revision", "previous", "topic", "op"];
	if (r.op === "forget") return fields(r, keys);
	if ((r.op !== "add" && r.op !== "replace") || !fields(r, [...keys, "ref"])) return false;
	const { ref } = r;
	return !!ref && typeof ref === "object" && fields(ref, ["source", "kind", "part", "start", "end", "fingerprint"])
		&& selectionValid(ref) && typeof ref.fingerprint === "string" && /^[a-f0-9]{96}$/.test(ref.fingerprint);
}

interface Branch {
	conversation: boolean;
	leaf: string | null;
	revision: number;
	previous: string | null;
	entries: Map<string, SessionEntry>;
	edited: Set<string>;
	active: Map<string, { revision: number; ref: Reference }>;
}

// Leave room to forget every remaining topic, including stale ones.
function apply(b: Branch, record: RecordData): Reason | undefined {
	if (record.revision !== b.revision + 1 || record.previous !== b.previous) return "invalid";
	if (b.active.has(record.topic) !== (record.op !== "add")) return "conflict";
	if (record.op === "forget") b.active.delete(record.topic);
	else {
		if (!b.entries.has(record.ref.source)) return "source";
		b.active.set(record.topic, { revision: record.revision, ref: record.ref });
	}
	if (b.active.size > MEMORY_LIMIT || record.revision + b.active.size > MEMORY_EVENTS) return "limit";
	b.revision = record.revision;
}

function restore(session: Session): Result<Branch> {
	const b: Branch = { conversation: false, leaf: null, revision: 0, previous: null, entries: new Map(), edited: new Set(), active: new Map() };
	for (const entry of session.getBranch()) {
		if (!identifier(entry.id) || b.entries.has(entry.id) || entry.parentId !== b.leaf) return fail("invalid");
		if (entry.type === "message" && (entry.message?.role === "user" || entry.message?.role === "assistant")) b.conversation = true;
		if (entry.type === "context_edit") {
			if (!b.entries.has(entry.targetId)) return fail("invalid");
			b.edited.add(entry.targetId);
		}
		if (entry.type === "custom" && entry.customType === MEMORY_ENTRY) {
			if (!recordValid(entry.data) || apply(b, entry.data)) return fail("invalid");
			b.previous = entry.id;
		}
		b.entries.set(entry.id, entry);
		b.leaf = entry.id;
	}
	return b.leaf === session.getLeafId() ? ok(b) : fail("invalid");
}

// Only hash a bounded, explicitly selected text part. Never serialize whole messages,
// tool details, images, assistant reasoning, compaction summaries or other branches.
function resolve(b: Branch, topic: string, s: Selection) {
	const entry = b.entries.get(s.source);
	if (entry?.type !== "message" || b.edited.has(s.source)) return;
	const m = entry.message;
	if (!m || (m.role !== "user" && m.role !== "toolResult")) return;
	const tool = m.role === "toolResult";
	if (tool !== (s.kind === "evidence")) return;
	if (tool && (m.isError !== false || !toolId(m.toolName) || !toolId(m.toolCallId))) return;
	const part = Array.isArray(m.content) ? m.content[s.part] : undefined;
	const raw = !tool && s.part === 0 && typeof m.content === "string" ? m.content
		: part?.type === "text" ? part.text : undefined;
	if (typeof raw !== "string" || raw.length > 65536 || s.end > raw.length) return;
	const text = raw.slice(s.start, s.end);
	if (!text.trim() || !text.isWellFormed() || Buffer.byteLength(text) > 1024 || printable(text) !== text) return;
	const fingerprint = createHash("sha384").update(JSON.stringify([
		MEMORY_ENTRY, topic, s.kind, s.source, s.part, s.start, s.end, m.role,
		tool ? m.toolName : null, tool ? m.toolCallId : null, raw,
	])).digest("hex");
	return { text, fingerprint };
}

function item(b: Branch, topic: string): MemoryItem | undefined {
	const slot = b.active.get(topic);
	if (!slot) return;
	const { fingerprint, ...selection } = slot.ref;
	const hit = resolve(b, topic, selection);
	const base = { topic, revision: slot.revision, ...selection };
	return hit?.fingerprint === fingerprint
		? Object.freeze({ ...base, status: "current", text: hit.text })
		: Object.freeze({ ...base, status: "stale" });
}

export function readTaskMemory(session: Session): Result<MemoryView> {
	const state = restore(session);
	if (!state.ok) return state;
	const b = state.value;
	return ok({ revision: b.revision, items: Array.from(b.active.keys(), topic => item(b, topic)!) });
}

interface Preview {
	readonly before?: MemoryItem;
	readonly after?: MemoryItem;
	confirm(): Result<number>;
}

/** Supplied by the exclusive transcript owner while idle. The same object lives for
 * one lease only. Revocation, a session switch or re-acquisition must invalidate it.
 * A file path alone cannot establish that the caller holds the writer lease. */
export interface MemoryOwner {
	readonly session: Session;
	readonly writer: Writer;
}

export function prepareTaskMemory(current: () => MemoryOwner | undefined, change: MemoryChange): Result<Preview> {
	const owner = current();
	if (!owner) return fail("conflict");
	const { session, writer } = owner;
	const file = session.getSessionFile(), id = session.getSessionId();
	if (!file) return fail("volatile");
	const state = restore(session);
	if (!state.ok) return state;
	const b = state.value;
	// Pi defers the first flush until a conversation exists, even with a file name.
	if (!b.conversation) return fail("volatile");
	const { op, topic } = change;
	if (!topicName(topic)) return fail("invalid");
	const common = { version: 1, revision: b.revision + 1, previous: b.previous, topic } as const;
	let record: RecordData;
	if (op === "forget") record = { ...common, op };
	else {
		if ((op !== "add" && op !== "replace") || !selectionValid(change)) return fail("invalid");
		const { kind, source, part, start, end } = change;
		const hit = resolve(b, topic, change);
		if (!hit) return fail("source");
		record = { ...common, op, ref: { kind, source, part, start, end, fingerprint: hit.fingerprint } };
	}
	const before = item(b, topic);
	const error = apply(b, record);
	if (error) return fail(error);
	const after = item(b, topic);
	const leaf = b.leaf;
	let used = false;
	function confirm(): Result<number> {
		if (used) return fail("conflict");
		used = true;
		if (current() !== owner || owner?.session !== session || owner.writer !== writer) return fail("conflict");
		const live = session;
		if (live.getSessionId() !== id || live.getSessionFile() !== file) return fail("conflict");
		const fresh = restore(live);
		if (!fresh.ok || fresh.value.leaf !== leaf) return fail("conflict");
		const now = fresh.value;
		if (JSON.stringify(item(now, topic)) !== JSON.stringify(before) || apply(now, record)
			|| JSON.stringify(item(now, topic)) !== JSON.stringify(after)) return fail("conflict");
		try {
			writer.appendEntry(MEMORY_ENTRY, record);
			if (current() !== owner) return fail("uncertain");
			const committed = session;
			if (committed.getSessionId() !== id || committed.getSessionFile() !== file) return fail("uncertain");
			const tail = committed.getBranch().at(-1);
			if (tail?.type !== "custom" || tail.customType !== MEMORY_ENTRY || tail.id !== committed.getLeafId() || tail.parentId !== leaf
				|| JSON.stringify(tail.data) !== JSON.stringify(record)) return fail("uncertain");
			return ok(record.revision);
		} catch {
			// A failed sync need not mean the bytes never reached storage. Never retry.
			return fail("uncertain");
		}
	}
	return ok(Object.freeze({ before, after, confirm }));
}
