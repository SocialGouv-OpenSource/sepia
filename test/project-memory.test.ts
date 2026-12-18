import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { chooseProject, projectPreview } from "../extensions/shared/project-dialogs.ts";
import type { Dialogs } from "../extensions/shared/dialogs.ts";
import { render, type Value } from "../extensions/shared/presentation.ts";
import { offlineView, prepareProject, PROJECT_ENTRY, projectView, publications } from "../extensions/shared/project-memory.ts";
import { prepareTaskMemory, type MemoryItem, type MemoryOwner } from "../extensions/shared/task-memory.ts";

type Change = Parameters<typeof prepareProject>[2];
const topic = "delivery", remote = "ship after the review";
const publish = { op: "publish", topic } as const;
const withdraw = { op: "withdraw", topic } as const;
const unlink = { op: "unlink", topic } as const;
const link = { op: "link", topic, from: "cli/a.jsonl" } as const;

function value<T>(r: { ok: true; value: T } | { ok: false; reason: string }): T {
	if (!r.ok) assert.fail(r.reason);
	return r.value;
}

function project() {
	const sessions = new Map<string, MemoryOwner["session"]>();
	function actor(name: string) {
		const key = "cli/" + name + ".jsonl";
		// JSON records also let tests model a corrupt transcript or an edited message.
		const entries: any[] = [];
		const state = { id: name };
		function append(fields: object) {
			const id = "e" + (entries.length + 1);
			entries.push({ id, parentId: entries.at(-1)?.id ?? null, ...fields });
			return id;
		}
		function user(content: string) {
			return append({ type: "message", message: { role: "user", content, timestamp: 1 } });
		}
		user("release planning");
		const session = {
			getSessionId: () => state.id, getSessionFile: () => key,
			getBranch: () => entries, getLeafId: () => entries.at(-1)?.id ?? null,
		};
		sessions.set(key, session);
		const writer = { appendEntry(customType: string, data: unknown) { append({ type: "custom", customType, data }); } };
		const owner = { session, writer };
		let lease: MemoryOwner | undefined = owner;
		const current = () => lease;
		const sources = {
			self: key, read: (file: string) => sessions.get(file),
			list: () => ({ keys: [...sessions.keys()].filter(file => file !== key), partial: false }),
		};
		const prepare = (change: Change) => prepareProject(current, sources, change);
		const save = (change: Change) => assert.equal(value(prepare(change)).confirm().ok, true);
		const view = () => projectView(session, sources);
		function cite(label = topic, text = remote, op: "add" | "replace" = "add") {
			const source = user(text);
			value(value(prepareTaskMemory(current, {
				op, topic: label, source, kind: "decision", part: 0, start: 0, end: text.length,
			})).confirm());
			return entries.find(entry => entry.id === source).message;
		}
		function forget() { value(value(prepareTaskMemory(current, { op: "forget", topic })).confirm()); }
		return {
			key, state, entries, user, session, owner, sources, prepare, save, view, cite, forget,
			setLease: (next?: MemoryOwner) => { lease = next; },
		};
	}
	return { a: actor("a"), b: actor("b"), c: actor("c"), sessions };
}

function shared() {
	const f = project();
	const message = f.a.cite();
	f.a.save(publish);
	return { ...f, message };
}

function blocked(view: ReturnType<typeof projectView>, status: "stale" | "conflict") {
	assert.equal(view.links.length, 1);
	assert.equal(view.links[0].status, status);
	if (status === "stale") assert.equal(view.links[0].citation, undefined);
	assert.deepEqual(view.items, []);
}

it("project memory needs two approvals", () => {
	const { a, b } = project();
	assert.equal(a.prepare(publish).ok, false);
	a.cite();
	const offer = value(a.prepare(publish));
	assert.deepEqual(a.view().shared, []);
	assert.equal(b.prepare(link).ok, false);
	assert.deepEqual(publications(b.sources, a.key), []);
	assert.equal(offer.confirm().ok, true);
	assert.deepEqual(a.view().shared, [topic]);
	assert.equal(a.prepare(link).ok, false);
	assert.equal(a.prepare(publish).ok, false);
	const acceptance = value(b.prepare(link));
	assert.deepEqual(b.view().items, []);
	assert.deepEqual(b.view().links, []);
	assert.equal(acceptance.confirm().ok, true);
	const { links, items } = b.view();
	assert.equal(links.length, 1);
	assert.equal(links[0].from, a.key);
	assert.equal(links[0].topic, topic);
	assert.equal(links[0].status, "current");
	assert.equal(links[0].citation?.text, remote);
	assert.deepEqual(links[0].citation?.project, { session: a.state.id, publication: a.entries.at(-1).id });
	assert.deepEqual(items, [links[0].citation]);
	assert.deepEqual(publications(b.sources, a.key), items);
	for (const actor of [a, b]) {
		const entry = actor.entries.at(-1);
		assert.equal(entry.customType, PROJECT_ENTRY);
		assert.doesNotMatch(JSON.stringify(entry.data), /ship after the review/);
	}
	b.save(unlink);
	assert.deepEqual(b.view().items, []);
	assert.deepEqual(b.view().links, []);
	assert.deepEqual(a.view().shared, [topic]);
});

it("project memory expires withdrawn publications", () => {
	const { a, b } = shared();
	b.save(link);
	a.save(withdraw);
	assert.deepEqual(a.view().shared, []);
	blocked(b.view(), "stale");
	a.save(publish);
	assert.deepEqual(a.view().shared, [topic]);
	blocked(b.view(), "stale");
	b.save(unlink);
	b.save(link);
	assert.equal(b.view().links[0].status, "current");
});

it("project memory expires changed or missing sources", () => {
	for (const change of ["replace", "forget", "edit", "missing", "new-session", "different-source", "wrong-file", "corrupt"]) {
		const { a, b, message, sessions } = shared();
		b.cite(topic, "local alternative");
		b.save(link);
		if (change === "replace") a.cite(topic, "wait for approval", "replace");
		if (change === "forget") a.forget();
		if (change === "edit") message.content = "edited after publishing";
		if (change === "missing") sessions.delete(a.key);
		if (change === "new-session" || change === "different-source") {
			// Reuse the same entry IDs at the same path. Only one binding field differs.
			const other = project().a;
			if (change === "new-session") other.state.id = "new-a";
			other.cite(topic, change === "new-session" ? remote : "ship before review");
			other.save(publish);
			sessions.set(a.key, other.session);
		}
		if (change === "wrong-file") sessions.set(a.key, { ...a.session, getSessionFile: () => "cli/other.jsonl" });
		if (change === "corrupt") a.entries.at(-1).data = null;
		if (change === "replace" || change === "forget") assert.deepEqual(a.view().shared, []);
		blocked(b.view(), "stale");
		b.save(unlink);
		assert.equal(b.view().items.length, 1);
	}
});

it("project memory rechecks a remote preview", () => {
	const { a, b, message } = shared();
	const before = b.entries.length;
	const first = value(b.prepare(link));
	message.content = "changed";
	assert.equal(first.confirm().ok, false);
	message.content = remote;
	assert.equal(first.confirm().ok, false);
	const second = value(b.prepare(link));
	a.save(withdraw);
	a.save(publish);
	assert.equal(second.confirm().ok, false);
	assert.equal(b.entries.length, before);
});

it("project memory arbitrates a local conflict", () => {
	const { b } = shared();
	const message = b.cite(topic, "do not ship");
	b.save(link);
	assert.doesNotMatch(JSON.stringify(b.entries.at(-1).data), /do not ship|ship after the review/);
	const initial = b.view();
	assert.equal(initial.links[0].status, "current");
	assert.equal(initial.items[0].status === "current" && initial.items[0].text, remote);
	assert.deepEqual(initial.items, [initial.links[0].citation]);
	message.content = "edited";
	blocked(b.view(), "conflict");
	b.cite(topic, "ship today", "replace");
	blocked(b.view(), "conflict");
	const resolution = value(b.prepare(link));
	assert.equal(resolution.before?.status, "conflict");
	assert.equal(resolution.local?.status === "current" && resolution.local.text, "ship today");
	assert.equal(resolution.after?.text, remote);
	assert.equal(resolution.confirm().ok, true);
	assert.equal(b.view().links[0].status, "current");
	b.save(unlink);
	const local = b.view().items;
	assert.equal(local.length, 1);
	assert.equal(local[0].status === "current" && local[0].text, "ship today");
});

it("project memory isolates forks", () => {
	const { a, b } = shared();
	b.save(link);
	a.state.id = "source-fork";
	assert.deepEqual(a.view().shared, []);
	blocked(b.view(), "stale");
	b.state.id = "target-fork";
	assert.deepEqual(b.view().links, []);
	assert.deepEqual(b.view().items, []);
});

it("project memory refuses transitive sharing", () => {
	const { b, c } = shared();
	b.save(link);
	assert.equal(b.prepare(publish).ok, false);
	assert.equal(c.prepare({ ...link, from: b.key }).ok, false);
	assert.deepEqual(b.view().shared, []);
	assert.deepEqual(c.view().items, []);
});

it("project memory binds one use to the lease and leaf", () => {
	const { b } = shared();
	b.setLease();
	assert.equal(b.prepare(link).ok, false);
	b.setLease(b.owner);
	const first = value(b.prepare(link));
	b.setLease({ ...b.owner });
	assert.equal(first.confirm().ok, false);
	const second = value(b.prepare(link));
	b.user("a different question");
	assert.equal(second.confirm().ok, false);
	assert.deepEqual(b.view().links, []);
	const third = value(b.prepare(link));
	third.record.topic = "edited";
	assert.equal(third.confirm().ok, false);
	const last = value(b.prepare(link));
	assert.equal(last.confirm().ok, true);
	const removal = value(b.prepare(unlink));
	assert.equal(removal.confirm().ok, true);
	const after = b.entries.length;
	assert.equal(last.confirm().ok, false);
	assert.equal(removal.confirm().ok, false);
	assert.equal(b.entries.length, after);

	let writes = 0;
	b.owner.writer.appendEntry = () => { writes++; };
	const missing = value(b.prepare(link));
	assert.deepEqual(missing.confirm(), { ok: false, reason: "uncertain" });
	assert.equal(missing.confirm().ok, false);
	assert.equal(writes, 1);
});

it("project memory enforces both quotas", () => {
	const { a, b, c } = project();
	for (let i = 0; i < 9; i++) {
		const label = "policy." + i;
		a.cite(label);
		const offer = { ...publish, topic: label };
		if (i < 8) a.save(offer);
		else assert.equal(a.prepare(offer).ok, false);
		if (i < 4) b.save({ ...link, topic: label });
	}
	assert.equal(a.view().shared.length, 8);
	assert.equal(b.view().links.length, 4);
	assert.equal(b.prepare({ ...link, topic: "policy.4" }).ok, false);
	b.save({ ...unlink, topic: "policy.0" });
	b.save({ ...link, topic: "policy.4" });
	a.save({ ...withdraw, topic: "policy.0" });
	a.save({ ...publish, topic: "policy.8" });

	c.cite();
	c.cite("reserve");
	for (let i = 0; i < 63; i++) { c.save(publish); c.save(withdraw); }
	c.save(publish);
	// The last operation is reserved for withdrawal.
	assert.equal(c.prepare({ ...publish, topic: "reserve" }).ok, false);
	c.save(withdraw);
	assert.equal(c.prepare(publish).ok, false);
});

it("project memory rejects malformed records", () => {
	const { a, b } = shared();
	b.save(link);
	const entry = a.entries.at(-1);
	const valid = entry.data;
	for (const data of [null, { ...valid, extra: true }, { ...valid, op: "bogus" }, { ...valid, topic: "bad name" },
		{ ...valid, previous: "missing" }, { ...valid, revision: 2 }, { ...valid, digest: "wrong" }]) {
		entry.data = data;
		assert.throws(a.view);
		assert.equal(a.prepare(withdraw).ok, false);
	}
	entry.data = valid;
	const target = b.entries.at(-1);
	target.data = { ...target.data, source: { ...target.data.source, extra: true } };
	assert.throws(b.view);
	assert.equal(b.prepare(unlink).ok, false);
});

it("project memory remembers off-branch withdrawals", () => {
	for (const op of ["withdraw", "edit", "forget", "context"]) {
		const { a, b } = shared();
		b.save(link);
		const leaf = a.entries.length;
		if (op === "context") a.entries.push({ type: "context_edit", id: "edit", parentId: a.entries.at(-1).id, targetId: a.entries[1].id });
		else if (op === "withdraw") a.save(withdraw);
		else if (op === "edit") a.cite(topic, "changed", "replace");
		else a.forget();
		const skipped = a.entries.length;
		function branch() { return [...a.entries.slice(0, leaf), ...a.entries.slice(skipped)]; }
		Object.assign(a.session, { getEntries: () => a.entries, getBranch: branch, getLeafId: () => branch().at(-1).id });
		assert.deepEqual(a.view().shared, []);
		blocked(b.view(), "stale");
		const id = a.user("return to an earlier branch");
		a.entries.at(-1).parentId = a.entries[leaf - 1].id;
		assert.equal(a.session.getLeafId(), id);
		a.save(publish);
		assert.deepEqual(a.view().shared, [topic]);
		blocked(b.view(), "stale");
		b.save(link);
		assert.equal(b.view().links[0].status, "current");
	}
});

it("project memory guards admission and the last read", () => {
	const { a, b } = project();
	a.cite();
	let capacity = false, stable = true;
	Object.assign(a.sources, { canPublish: () => capacity });
	assert.equal(a.prepare(publish).ok, false);
	capacity = true;
	a.save(publish);
	Object.assign(a.session, { current: () => stable });
	const proposal = value(b.prepare(link));
	stable = false;
	assert.equal(proposal.confirm().ok, false);
	assert.throws(() => publications(b.sources, a.key));
	stable = true;
	b.save(link);
	const view = b.view();
	stable = false;
	assert.equal(view.current(), false);
	blocked(b.view(), "stale");
	b.save(unlink);
	assert.deepEqual(b.view().links, []);
});

it("project memory reads each selected session once", () => {
	const { a, b, c } = shared();
	a.cite("other");
	a.save({ ...publish, topic: "other" });
	c.cite("third");
	c.save({ ...publish, topic: "third" });
	b.cite(topic, "local");
	b.cite("unrelated");
	b.save(link);
	b.save({ ...link, topic: "other" });
	b.save({ ...link, topic: "third", from: c.key });
	const reads: string[] = [], read = b.sources.read;
	b.sources.read = key => { reads.push(key); return read(key); };
	assert.equal(b.view().links.length, 3);
	assert.deepEqual(reads.splice(0), [a.key, c.key]);
	assert.equal(projectView(b.session, b.sources, new Set([topic])).links.length, 1);
	assert.deepEqual(reads, [a.key]);
	assert.deepEqual(offlineView(b.session).items.map(i => i.topic), ["unrelated"]);
	assert.equal(offlineView(b.session).blocked, true);
	assert.equal(offlineView(a.session).blocked, false);
	b.save(unlink);
	assert.equal(offlineView(b.session).items.length, 2);
	b.state.id = "fork";
	assert.equal(offlineView(b.session).blocked, false);
});

it("project memory offers comparison and direct lookup", async () => {
	const { a, b } = shared();
	b.cite(topic, "wait for consent");
	const describe = (item: MemoryItem) => item.status === "current" ? item.text : "stale";
	const choose = async (keys: string[], ...answers: number[]) => {
		const ui = {
			choose: async (_title: Value, options: readonly Value[]) => {
				assert.ok(options.length <= 8);
				const index = answers.shift()!;
				assert.ok(options[index]);
				return index;
			},
			input: async () => a.key,
			select: async () => assert.fail(),
			confirm: async () => assert.fail(),
			editor: async () => assert.fail(),
		} satisfies Dialogs;
		const change = await chooseProject(ui, b.session, { ...b.sources, list: () => ({ keys, partial: true }) },
			describe, () => assert.fail());
		assert.deepEqual(answers, []);
		return change;
	};
	assert.equal(await choose([], 0), undefined);
	assert.deepEqual(await choose([], 1, 1, 1), link);
	assert.deepEqual(await choose(["x", "y", "z", "w", "v", a.key], 1, 6, 1, 1), link);
	const offer = value(b.prepare(link));
	const preview = render("en", projectPreview(offer, describe));
	for (const text of [remote, "wait for consent", "versions differ", a.key]) assert.ok(preview.includes(text));
	assert.equal(offer.confirm().ok, true);
	assert.deepEqual(await choose([], 2, 2), link);
	assert.deepEqual(await choose([], 2, 1), unlink);
	assert.equal(await choose([], 2, 0), undefined);
});

it("project memory blocks a superseded link on a sibling branch", () => {
	const { b, c } = shared();
	c.cite(topic, "another choice");
	c.save(publish);
	b.cite(topic, "local");
	b.save(link);
	const prior = b.entries.slice();
	b.save({ ...link, from: c.key });
	Object.assign(b.session, { getEntries: () => b.entries, getBranch: () => prior, getLeafId: () => prior.at(-1).id });
	blocked(b.view(), "stale");
	assert.deepEqual(offlineView(b.session).items, []);
	assert.equal(b.prepare(unlink).ok, true);
	assert.equal(b.prepare(link).ok, true);
});

it("project memory binds consent across a rename", () => {
	const { a, b, sessions } = shared();
	b.cite(topic, "local");
	b.save(link);
	b.sources.self = "cli/renamed.jsonl";
	b.session.getSessionFile = () => b.sources.self;
	blocked(b.view(), "stale");
	assert.deepEqual(offlineView(b.session).items, []);
	b.save(link);
	assert.equal(b.view().links[0].status, "current");
	assert.deepEqual(offlineView(b.session).items, []);
	b.save(unlink);
	assert.equal(offlineView(b.session).items.length, 1);
	a.sources.self = "cli/moved.jsonl";
	a.session.getSessionFile = () => a.sources.self;
	sessions.set(a.sources.self, a.session);
	assert.deepEqual(publications(b.sources, a.sources.self), []);
	a.save(withdraw);
	a.save(publish);
	assert.equal(publications(b.sources, a.sources.self).length, 1);
});
