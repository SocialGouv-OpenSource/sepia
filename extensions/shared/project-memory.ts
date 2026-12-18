/** Branch-local decisions about project citations. A link pins one publication,
 * never an excerpt or a mutable topic. No graph traversal between sessions. */
import { createHash } from "node:crypto";
import { MEMORY_ENTRY, readTaskMemory, type MemoryItem, type MemoryOwner } from "./task-memory.ts";
import { validProjectKey, type ProjectSources, type SourceSession } from "./project-sources.ts";

export const PROJECT_ENTRY = "sepia-project-memory-v1";
type Session = MemoryOwner["session"];
type Current = Extract<MemoryItem, { status: "current" }>;
type Binding = { session: string; publication: string; digest: string };
export type Linked = Current & { project: { session: string; publication: string } };
type Choice = { op: "link"; from: string; source: Binding; local: string | null };
type Action = { op: "publish"; digest: string } | { op: "withdraw" | "unlink" } | Choice;
type RecordData = Action & {
	version: 1; owner: string; session: string; revision: number; previous: string | null; topic: string;
};
export type ProjectChange = { op: "publish" | "withdraw" | "unlink"; topic: string }
	| { op: "link"; topic: string; from: string };
export type ProjectLink = {
	topic: string; from: string; status: "current" | "stale" | "conflict"; citation?: Linked;
};
type Book = {
	revision: number;
	previous: string | null;
	items: readonly MemoryItem[];
	published: Map<string, { owner: string; binding: Binding }>;
	links: Map<string, Choice & { owner: string; superseded?: boolean }>;
};
const refuse = (): never => { throw new Error("SEPIA_PROJECT_MEMORY_UNAVAILABLE"); };
const id = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const topicName = (v: unknown) => typeof v === "string" && /^[a-z][a-z0-9.-]{0,47}$/.test(v);
const digest = (v: unknown) => typeof v === "string" && /^[a-f0-9]{96}$/.test(v);
const exact = (obj: object, keys: string[]) =>
	Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const pin = (item: MemoryItem | undefined) => item
	? createHash("sha384").update(JSON.stringify([PROJECT_ENTRY, item])).digest("hex") : null;

function valid(r: RecordData) {
	if (!r || typeof r !== "object" || r.version !== 1 || !validProjectKey(r.owner) || !id(r.session)
		|| !Number.isSafeInteger(r.revision) || r.revision < 1 || r.revision > 128
		|| !(r.previous === null || id(r.previous)) || !topicName(r.topic)) return false;
	const keys = ["version", "owner", "session", "previous", "revision", "topic", "op"];
	if (r.op === "publish") return digest(r.digest) && exact(r, [...keys, "digest"]);
	if (r.op === "link") return validProjectKey(r.from) && r.from !== r.owner && (r.local === null || digest(r.local))
		&& !!r.source && typeof r.source === "object" && id(r.source.session) && r.source.session !== r.session
		&& id(r.source.publication) && digest(r.source.digest) && exact(r.source, ["session", "publication", "digest"])
		&& exact(r, [...keys, "from", "source", "local"]);
	return (r.op === "withdraw" || r.op === "unlink") && exact(r, keys);
}

function apply(book: Book, record: RecordData, entry: string): void {
	if (!valid(record) || record.revision !== book.revision + 1 || record.previous !== book.previous) refuse();
	const { topic, op } = record;
	if (op === "publish") {
		if (book.published.has(topic)) refuse();
		book.published.set(topic, { owner: record.owner, binding: { session: record.session, publication: entry, digest: record.digest } });
	} else if (op === "withdraw") {
		if (!book.published.delete(topic)) refuse();
	} else if (op === "link") {
		const { from, source, local } = record;
		book.links.set(topic, { op, from, source, local, owner: record.owner });
	} else if (!book.links.delete(topic)) refuse();
	book.revision = record.revision;
	book.previous = entry;
	// Reserve a withdrawal or unlink for every active decision.
	if (book.links.size > 4 || book.published.size > 8 || book.revision + book.links.size + book.published.size > 128) refuse();
}

function restore(session: SourceSession, key?: string): Book {
	const view = readTaskMemory(session);
	if (!view.ok || (key !== undefined && !validProjectKey(key)) || !id(session.getSessionId())) return refuse();
	const book: Book = { items: view.value.items, revision: 0, previous: null, published: new Map(), links: new Map() };
	const branch = session.getBranch(), active = new Set(branch.map(e => e.id));
	const messages = new Map<string, string>();
	// Replay in file order. A decision on another branch may invalidate a
	// grant, never grant one. Going back in /tree cannot undo a withdrawal.
	for (const entry of session.getEntries?.() ?? branch) {
		if (entry.type === "context_edit") {
			for (const [topic, source] of messages) if (source === entry.targetId) book.published.delete(topic);
		}
		if (entry.type !== "custom") continue;
		if (entry.customType === MEMORY_ENTRY) {
			const data = entry.data as { topic: string; ref?: { source: string } } | null;
			if (!data || !topicName(data.topic)) continue;
			book.published.delete(data.topic);
			if (active.has(entry.id)) {
				if (data.ref) messages.set(data.topic, data.ref.source);
				else messages.delete(data.topic);
			}
		}
		if (entry.customType !== PROJECT_ENTRY) continue;
		const record = entry.data as RecordData;
		// A fork gets a different id. A rename keeps one revision chain but
		// cannot grant access under the new key without a fresh decision.
		if (record && id(record.session) && record.session !== session.getSessionId()) continue;
		if (!valid(record)) refuse();
		if (active.has(entry.id)) apply(book, record, entry.id);
		else if (record.op === "publish" || record.op === "withdraw") book.published.delete(record.topic);
		else if (record.op === "unlink") book.links.delete(record.topic);
		else {
			// Choosing a different source elsewhere is not consent to use
			// the local alternative on this branch.
			const prior = book.links.get(record.topic);
			if (prior) prior.superseded = true;
		}
	}
	return book;
}

// Cache within one synchronous pass only. Check generations again after
// parsing, after other sources, and at the final decision boundary.
function reader(sources: ProjectSources) {
	const books = new Map<string, Book | undefined>();
	const checks = new Map<string, () => boolean>();
	function read(from: string) {
		if (from === sources.self || !validProjectKey(from)) return;
		if (books.has(from)) return books.get(from);
		books.set(from, undefined);
		const session = sources.read(from);
		if (!session || session.getSessionFile() !== from) return;
		const book = restore(session, from);
		if (session.current) checks.set(from, session.current);
		books.set(from, book);
		return book;
	}
	return {
		read, self: sources.self,
		stable: (from: string) => checks.get(from)?.() !== false,
		current: () => Array.from(checks.values()).every(check => check()),
	};
}

function published(book: Book, topic: string, from: string) {
	const slot = book.published.get(topic);
	if (slot?.owner !== from) return;
	const { binding } = slot, item = book.items.find(i => i.topic === topic);
	if (!binding || item?.status !== "current" || binding.digest !== pin(item)) return;
	const { session, publication } = binding;
	const citation: Linked = { ...item, project: { session, publication } };
	return { binding, citation };
}

export function publications(sources: ProjectSources, from: string): Linked[] {
	const pass = reader(sources), book = pass.read(from);
	if (!book || !pass.current()) return refuse();
	return [...book.published.keys()].flatMap(topic => published(book, topic, from)?.citation ?? []);
}

function resolveLink(pass: ReturnType<typeof reader>, book: Book, topic: string, choice: Choice & { owner: string; superseded?: boolean }): ProjectLink {
	const { from } = choice;
	if (choice.superseded || choice.owner !== pass.self) return { topic, from, status: "stale" };
	try {
		const other = pass.read(from);
		const hit = other && published(other, topic, from);
		if (hit && same(hit.binding, choice.source)) {
			const local = book.items.find(i => i.topic === topic);
			return { topic, from, status: choice.local === pin(local) ? "current" : "conflict", citation: hit.citation };
		}
	} catch { /* An unreadable or damaged source is never substituted. */ }
	return { topic, from, status: "stale" };
}

export function localDecisions(session: Session, sources: ProjectSources) {
	const book = restore(session, sources.self);
	return { shared: [...book.published.keys()], linked: [...book.links.keys()] };
}

/** A displaced session can still use its unrelated local topics. A saved
 * link must never turn into implicit consent to use the local alternative. */
export function offlineView(session: Session) {
	const book = restore(session);
	return { items: book.items.filter(i => !book.links.has(i.topic)), blocked: book.links.size > 0 };
}

export function projectView(session: Session, sources: ProjectSources, selected?: ReadonlySet<string>) {
	const book = restore(session, sources.self), pass = reader(sources);
	const links: ProjectLink[] = [];
	for (const [topic, choice] of book.links) {
		if (!selected || selected.has(topic)) links.push(resolveLink(pass, book, topic, choice));
	}
	// Never silently revert to an alternative after a stale or disputed link.
	const items: (MemoryItem | Linked)[] = book.items.filter(i => !book.links.has(i.topic));
	for (const [i, link] of links.entries()) {
		const { from, topic } = link;
		if (!pass.stable(from)) links[i] = { topic, from, status: "stale" };
		else if (link.status === "current" && link.citation) items.push(link.citation);
	}
	return { items, links, shared: [...book.published.keys()], current: pass.current };
}

function plan(session: Session, sources: ProjectSources, change: ProjectChange) {
	const book = restore(session, sources.self);
	const { op, topic } = change;
	const local = book.items.find(i => i.topic === topic);
	const chosen = book.links.get(topic);
	const pass = reader(sources);
	// Detaching is a local decision. Its preview identifies the saved link
	// even if the remote session is unavailable or actively changing.
	const before: ProjectLink | undefined = chosen && (op === "unlink"
		? { topic, from: chosen.from, status: "stale" }
		: op === "link" ? resolveLink(pass, book, topic, chosen) : undefined);
	const base = { version: 1, owner: sources.self, session: session.getSessionId(), revision: book.revision + 1, previous: book.previous, topic } as const;
	let record: RecordData, after: Linked | undefined;
	if (op === "publish") {
		if (local?.status !== "current" || sources.canPublish?.() === false) return refuse();
		record = { ...base, op, digest: pin(local)! };
	} else if (op === "link") {
		const other = pass.read(change.from);
		const hit = other && published(other, topic, change.from);
		if (!hit) return refuse();
		after = hit.citation;
		record = { ...base, op, from: change.from, source: hit.binding, local: pin(local) };
	} else if (op === "withdraw" || op === "unlink") record = { ...base, op };
	else return refuse();
	apply(book, record, "preview");
	if (!pass.current()) refuse();
	return { record, local, before, after, current: pass.current };
}

export type ProjectPlan = ReturnType<typeof plan>;
type Failure = { ok: false; reason: "conflict" | "uncertain" };
type Result<T> = Failure | { ok: true; value: T };
const fail = (reason: Failure["reason"] = "conflict"): Failure => ({ ok: false, reason });

export function prepareProject(current: () => MemoryOwner | undefined, sources: ProjectSources, change: ProjectChange):
	Result<ProjectPlan & { confirm(): Result<number> }> {
	try {
		const owner = current();
		if (!owner) return fail();
		const { session, writer } = owner;
		const file = session.getSessionFile(), leaf = session.getLeafId();
		if (!file || !leaf) return fail();
		const preview = plan(session, sources, change);
		const expected = JSON.stringify(preview);
		let used = false;
		const confirm = (): Result<number> => {
			if (used) return fail();
			used = true;
			let writing = false;
			try {
				if (current() !== owner || owner.session !== session || owner.writer !== writer
					|| session.getSessionFile() !== file || session.getLeafId() !== leaf) return fail();
				const fresh = plan(session, sources, change);
				if (JSON.stringify(fresh) !== expected || !same(preview, fresh) || !fresh.current()) return fail();
				writing = true;
				writer.appendEntry(PROJECT_ENTRY, fresh.record);
				const tail = session.getBranch().at(-1);
				if (current() !== owner || session.getSessionFile() !== file || session.getSessionId() !== fresh.record.session
					|| tail?.type !== "custom" || tail.customType !== PROJECT_ENTRY || tail.parentId !== leaf
					|| tail.id !== session.getLeafId() || !same(tail.data, fresh.record)) return fail("uncertain");
				return { ok: true, value: fresh.record.revision };
			} catch { return fail(writing ? "uncertain" : "conflict"); }
		};
		return { ok: true, value: Object.freeze({ ...preview, confirm }) };
	} catch { return fail(); }
}
