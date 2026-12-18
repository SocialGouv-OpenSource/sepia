import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import fs, { appendFileSync, linkSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { prepareProject, publications } from "../extensions/shared/project-memory.ts";
import { prepareTaskMemory } from "../extensions/shared/task-memory.ts";
import { projectSources, validProjectKey } from "../extensions/shared/project-sources.ts";
import { sessionFolderOf } from "../gui/sessions.ts";

const header = (cwd: string, id: string) => ({ type: "session", version: 3, timestamp: "2026-12-01T10:00:00Z", id, cwd });
const entry = (id: string, parentId: string | null = null) =>
	({ type: "message", id, parentId, message: { role: "user", content: "Synthetic " + id, timestamp: 1 } });
const lines = (...records: object[]) => records.map(record => JSON.stringify(record)).join("\n") + "\n";
const cliDir = (agent: string, cwd: string) => join(agent, "sessions", "--" + cwd.slice(1).replaceAll("/", "-") + "--");

function fixture(t: TestContext) {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "project-sources-")));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const agent = join(home, "agent"), cwd = join(home, "a", "b"), other = join(home, "a-b");
	mkdirSync(cwd, { recursive: true });
	mkdirSync(other);
	const gui = sessionFolderOf(cwd, { PI_CODING_AGENT_DIR: agent }).folder;
	const cli = cliDir(agent, cwd);
	for (const dir of [gui, cli]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(cli, "current.jsonl");
	const save = (path: string, id: string, root = cwd) =>
		writeFileSync(path, lines(header(root, id), entry("first")), { mode: 0o600 });
	save(file, "current");
	const live = { file, id: "current", dir: cli, cwd, leaf: "first" };
	const session = {
		getCwd: () => live.cwd, getSessionDir: () => live.dir, getSessionFile: () => live.file,
		getLeafId: () => live.leaf, getSessionId: () => live.id, getHeader: () => header(live.cwd, live.id),
	} as Parameters<typeof projectSources>[0];
	const sources = () => projectSources(session, false, agent);
	const reader = sources();
	assert.ok(reader);
	return { agent, home, gui, cli, cwd, other, file, save, live, session, sources, reader };
}

test("project source keys only address simple transcript names", () => {
	for (const kind of ["strict", "cli", "gui"]) {
		assert.ok(validProjectKey(kind + "/2026-01_abc.1.jsonl"));
		assert.ok(validProjectKey(kind + "/" + "x".repeat(154) + ".jsonl"));
		assert.equal(validProjectKey(kind + "/" + "x".repeat(155) + ".jsonl"), false);
	}
	for (const key of [null, 1, [], {}, "a.jsonl", "private/a.jsonl", "/session/a.jsonl", "gui/../a.jsonl",
		"cli/a..b.jsonl", "cli/.a.jsonl", "cli/a.jsonl\n", "cli/a.json", "cli/dir/a.jsonl", "cli/a\\b.jsonl",
		"strict/é.jsonl", "strict/a\0.jsonl", "gui/a%2Fb.jsonl"]) assert.equal(validProjectKey(key), false);
});

test("project sources prove the exact project and cross the CLI and GUI stores", t => {
	const f = fixture(t);
	assert.equal(cliDir(f.agent, f.other), f.cli);
	f.save(join(f.cli, "foreign.jsonl"), "alien", f.other);
	f.save(join(f.gui, "foreign.jsonl"), "forged", f.other);
	f.save(join(f.gui, "copy.jsonl"), "current");
	f.save(join(f.gui, "second.jsonl"), "second");
	assert.equal(f.reader.self, "cli/current.jsonl");
	assert.deepEqual(f.reader.list().keys, ["gui/second.jsonl"]);
	assert.equal(f.reader.read("gui/second.jsonl")?.getSessionId(), "second");
	assert.equal(f.reader.read("gui/second.jsonl")?.getSessionFile(), "gui/second.jsonl");
	for (const key of ["cli/current.jsonl", "gui/copy.jsonl", "strict/second.jsonl", "gui/foreign.jsonl", "cli/foreign.jsonl"])
		assert.equal(f.reader.read(key), undefined);
	Object.assign(f.live, { dir: f.gui, file: join(f.gui, "second.jsonl"), id: "second" });
	const gui = f.sources();
	assert.equal(gui?.self, "gui/second.jsonl");
	assert.equal(gui?.read("cli/current.jsonl")?.getSessionId(), "current");
	assert.equal(projectSources(f.session, true, f.agent), undefined);
});

test("project sources reopen the current generation and reject replaced bindings", t => {
	const f = fixture(t);
	const source = join(f.gui, "one.jsonl"), replacement = join(f.gui, "new.jsonl");
	f.save(source, "source");
	const read = () => f.reader.read("gui/one.jsonl");
	const original = read();
	assert.equal(original?.getSessionId(), "source");
	assert.equal(original?.current?.(), true);
	f.save(replacement, "source");
	renameSync(replacement, source);
	assert.equal(original?.current?.(), false);
	const changed = read();
	assert.equal(changed?.current?.(), true);
	appendFileSync(source, lines(entry("next", "first")));
	assert.equal(changed?.current?.(), false);
	assert.equal(read()?.getLeafId(), "next");
	f.save(replacement, "second");
	renameSync(replacement, source);
	assert.equal(read()?.getSessionId(), "second");
	f.save(replacement, "second", f.other);
	renameSync(replacement, source);
	assert.equal(read(), undefined);
	unlinkSync(source);
	assert.equal(read(), undefined);
	f.save(source, "source");
	f.live.dir = f.gui;
	assert.equal(read(), undefined);
	f.live.dir = f.cli;
	f.save(f.file, "changed");
	assert.equal(read(), undefined);
	assert.deepEqual(f.reader.list(), { keys: [], partial: true });
	assert.equal(f.sources(), undefined);
});

test("project sources refuse links and private or arbitrary roots", t => {
	const f = fixture(t);
	const source = join(f.gui, "one.jsonl");
	f.save(source, "source");
	symlinkSync(source, join(f.cli, "alias.jsonl"));
	assert.equal(f.reader.read("cli/alias.jsonl"), undefined);
	const duplicate = join(f.cli, "duplicate.jsonl");
	linkSync(source, duplicate);
	assert.equal(f.reader.read("gui/one.jsonl"), undefined);
	assert.equal(f.reader.read("cli/duplicate.jsonl"), undefined);
	unlinkSync(duplicate);
	const otherRoot = join(f.home, "elsewhere");
	renameSync(dirname(f.gui), otherRoot);
	symlinkSync(otherRoot, dirname(f.gui));
	assert.equal(f.reader.read("gui/one.jsonl"), undefined);
	assert.deepEqual(f.reader.list().keys, []);
	for (const dir of [join(f.agent, "sepia", "gui-sessions", "private"), join(f.home, "custom")]) {
		mkdirSync(dir, { recursive: true });
		const file = join(dir, "current.jsonl");
		f.save(file, "current");
		Object.assign(f.live, { file, dir });
		assert.equal(f.sources(), undefined);
	}
});

test("project sources validate every graph edge before projecting the last branch", t => {
	const f = fixture(t), path = join(f.cli, "tree.jsonl");
	const read = () => f.reader.read("cli/tree.jsonl");
	const h = header(f.cwd, "tree"), root = entry("a"), sibling = entry("b", "a"), leaf = entry("c", "a");
	writeFileSync(path, "\ufeff" + lines(h, root, sibling, leaf).trimEnd());
	const snapshot = read();
	assert.equal(snapshot?.getLeafId(), "c");
	assert.deepEqual(snapshot?.getEntries?.().map(e => e.id), ["a", "b", "c"]);
	assert.deepEqual(snapshot?.getBranch().map(e => e.id), ["a", "c"]);
	assert.deepEqual(snapshot?.getBranch("a").map(e => e.id), ["a"]);
	assert.deepEqual(snapshot?.getBranch("b"), []);
	for (const bytes of [
		lines(h), lines({ ...h, version: 2 }, root), lines({ ...h, id: "../bad" }, root),
		lines(h, root, h, leaf), lines(h, root, entry("a"), leaf), lines(h, root, entry("b", "c"), leaf),
		lines(h, root, entry("b", "unknown"), leaf), lines(h, root, entry("b", "b"), leaf),
		"\ufeff\ufeff" + lines(h, root), lines(h) + "\ufeff" + lines(root), lines(h, root) + "{",
		Buffer.concat([Buffer.from(lines(h, root) + '{"type":"custom","id":"z","parentId":"a","value":"'), Buffer.from([255]), Buffer.from('"}')]),
	]) {
		writeFileSync(path, bytes);
		assert.equal(read(), undefined);
	}
});

test("project sources bound transcript bytes and physical records", t => {
	const f = fixture(t), file = join(f.gui, "long.jsonl");
	const read = () => f.reader.read("gui/long.jsonl");
	const data = lines(header(f.cwd, "long"), entry("a"));
	writeFileSync(file, data.padEnd(8 << 20));
	assert.ok(read());
	appendFileSync(file, " ");
	assert.equal(read(), undefined);
	assert.deepEqual(f.reader.list(), { keys: [], partial: true });
	writeFileSync(file, data + "\n".repeat(32_767));
	assert.ok(read());
	appendFileSync(file, "\n");
	assert.equal(read(), undefined);
});

test("project source listings bound results and keep newest first", t => {
	const f = fixture(t), expected: string[] = [];
	for (let i = 1; i <= 65; i++) {
		const gui = i % 2 === 0;
		const name = "session" + i + ".jsonl", file = join(gui ? f.gui : f.cli, name);
		f.save(file, "session" + i);
		utimesSync(file, i, i);
		expected.unshift((gui ? "gui/" : "cli/") + name);
	}
	let clock = 0, tick = 0;
	t.mock.method(performance, "now", () => (clock += tick));
	assert.deepEqual(f.reader.list(), { keys: expected.slice(0, 64), partial: true });
	unlinkSync(join(f.cli, "session1.jsonl"));
	assert.deepEqual(f.reader.list(), { keys: expected.slice(0, 64), partial: false });
	tick = 500;
	assert.deepEqual(f.reader.list(), { keys: [], partial: true });
});

test("project sources bound JSON structure in headers and records but preserve quoted text", t => {
	const f = fixture(t), file = join(f.gui, "shape.jsonl");
	const read = () => f.reader.read("gui/shape.jsonl");
	const h = header(f.cwd, "shape"), first = entry("a");
	const array = (n: number) => "[".repeat(n) + "0" + "]".repeat(n);
	const extend = (object: object, value: string) => JSON.stringify(object).slice(0, -1) + ',"extra":' + value + "}\n";
	writeFileSync(file, extend(h, array(255)) + extend(first, array(255)));
	assert.equal(read()?.getSessionId(), "shape");
	writeFileSync(file, extend(h, array(256)) + lines(first));
	assert.deepEqual(f.reader.list().keys, []);
	assert.equal(read(), undefined);
	writeFileSync(file, lines(h) + extend(first, array(256)));
	assert.equal(read(), undefined);
	writeFileSync(file, lines(h) + extend(first, "[" + "0,".repeat(1 << 20) + "0]"));
	assert.equal(read(), undefined);
	const quoted = '\\"' + "[,:{".repeat(1 << 18) + "\\";
	writeFileSync(file, lines({ ...h, extra: quoted.slice(0, 1000) }, { ...first, extra: quoted }));
	assert.equal(read()?.getSessionId(), "shape");
	writeFileSync(file, lines({ ...h, extra: " ".repeat(32 << 10) }, first));
	assert.deepEqual(f.reader.list().keys, []);
	assert.equal(read(), undefined);
});

test("project sources use the same session id grammar as citations", t => {
	const f = fixture(t), name = join(f.gui, "other.jsonl");
	for (const id of ["_", "-", "A".repeat(128)]) {
		f.save(name, id);
		assert.equal(f.reader.read("gui/other.jsonl")?.getSessionId(), id);
	}
	for (const id of ["", "a.b", "A".repeat(129), "space here", "a\n"]) {
		f.save(name, id);
		assert.equal(f.reader.read("gui/other.jsonl"), undefined);
		assert.deepEqual(f.reader.list().keys, []);
		f.live.id = id;
		f.save(f.file, id);
		assert.equal(f.sources(), undefined);
		f.live.id = "current";
		f.save(f.file, f.live.id);
	}
});

test("no body byte is read for a different project in the same CLI directory", t => {
	const f = fixture(t), name = join(f.cli, "foreign.jsonl");
	const first = lines(header(f.other, "foreign"));
	writeFileSync(name, first + lines(entry("first")));
	const ino = fs.lstatSync(name, { bigint: true }).ino;
	let bytes = 0;
	const read = fs.readSync;
	try {
		fs.readSync = new Proxy(read, {
			apply(target, receiver, args) {
				const n = Reflect.apply(target, receiver, args) as number;
				if (fs.fstatSync(args[0], { bigint: true }).ino === ino) bytes += n;
				return n;
			},
		});
		syncBuiltinESMExports();
		assert.equal(f.reader.read("cli/foreign.jsonl"), undefined);
		assert.equal(bytes, Buffer.byteLength(first));
		bytes = 0;
		assert.deepEqual(f.reader.list().keys, []);
		assert.equal(bytes, Buffer.byteLength(first));
	} finally { fs.readSync = read; syncBuiltinESMExports(); }
});

test("project sources require the open descriptor itself to match owner, link count and generation", t => {
	const f = fixture(t), name = join(f.gui, "descriptor.jsonl");
	f.save(name, "saved");
	const ino = fs.lstatSync(name, { bigint: true }).ino;
	const stat = fs.fstatSync;
	for (const field of ["uid", "nlink", "ino", "ctimeNs"] as const) {
		let checked = false;
		try {
			fs.fstatSync = new Proxy(stat, {
				apply(target, receiver, args) {
					const actual = Reflect.apply(target, receiver, args) as fs.BigIntStats;
					if (actual.ino === ino) { checked = true; Object.defineProperty(actual, field, { value: actual[field] + 1n }); }
					return actual;
				},
			});
			syncBuiltinESMExports();
			assert.equal(f.reader.read("gui/descriptor.jsonl"), undefined, field);
			assert.ok(checked, field);
		} finally { fs.fstatSync = stat; syncBuiltinESMExports(); }
	}
});

test("project sources recheck the descriptor after parsing a transcript", t => {
	const f = fixture(t), file = join(f.gui, "moved.jsonl");
	writeFileSync(file, lines(header(f.cwd, "moved"), entry("marker")));
	let changed = false;
	t.mock.method(JSON, "parse", new Proxy(JSON.parse, {
		apply(target, receiver, args) {
			const result = Reflect.apply(target, receiver, args) as { id?: string } | undefined;
			if (result?.id === "marker" && !changed) {
				changed = true;
				appendFileSync(file, lines(entry("after", "marker")));
			}
			return result;
		},
	}));
	assert.equal(f.reader.read("gui/moved.jsonl"), undefined);
	assert.ok(changed);
	assert.equal(f.reader.read("gui/moved.jsonl")?.getLeafId(), "after");
});

test("publication requires a complete saved graph including the selected leaf", t => {
	const f = fixture(t), h = header(f.cwd, "current"), root = entry("first");
	const allowed = () => f.reader.canPublish?.();
	assert.equal(allowed(), true);
	const sibling = entry("sibling", "first"), last = entry("last", "first");
	writeFileSync(f.file, lines(h, root, sibling, last));
	f.live.leaf = "sibling";
	assert.equal(allowed(), true);
	f.live.leaf = "missing";
	assert.equal(allowed(), false);
	f.live.leaf = "first";
	for (const data of [lines(h, root).trimEnd(), lines(h, root, root), lines(h, root, entry("a", "missing")),
		lines(header(f.other, "current"), root), lines(header(f.cwd, "changed"), root), lines(h, root) + "{\n"]) {
		writeFileSync(f.file, data);
		assert.equal(allowed(), false);
	}
});

test("publication reserves 2048 bytes, one physical line and JSON structure headroom", t => {
	const f = fixture(t), data = lines(header(f.cwd, "current"), entry("first"));
	const allowed = () => f.reader.canPublish?.();
	const padding = (8 << 20) - 2048 - Buffer.byteLength(data);
	writeFileSync(f.file, data.slice(0, -1) + " ".repeat(padding) + "\n");
	assert.equal(allowed(), true);
	appendFileSync(f.file, "\n");
	assert.equal(allowed(), false);
	writeFileSync(f.file, data + "\n".repeat(32_766));
	assert.equal(allowed(), true);
	appendFileSync(f.file, "\n");
	assert.equal(allowed(), false);
	const wide = data.slice(0, -2) + ',"items":[' + "0,".repeat((1 << 20) - 512) + "0]}\n";
	writeFileSync(f.file, wide);
	assert.equal(allowed(), false);
});

test("real Pi branch navigation and forks do not undo a saved withdrawal", t => {
	const f = fixture(t), topic = "delivery";
	let session = SessionManager.create(f.cwd, f.gui);
	const file = session.getSessionFile()!;
	const source = session.appendMessage({ role: "user", content: "ship after review", timestamp: 1 });
	const writer = { appendEntry(type: string, data: unknown) { session.appendCustomEntry(type, data); } };
	const owner = { session, writer };
	const local = prepareTaskMemory(() => owner, { op: "add", topic, kind: "decision", source, part: 0, start: 0, end: 4 });
	assert.ok(local.ok && local.value.confirm().ok);
	const localLeaf = session.getLeafId()!;
	const key = projectSources(session, false, f.agent)!.self;
	function act(op: "publish" | "withdraw") {
		const proposal = prepareProject(() => owner, projectSources(session, false, f.agent)!, { op, topic });
		assert.ok(proposal.ok && proposal.value.confirm().ok);
	}
	act("publish");
	const publication = session.getLeafId()!;
	session.branch(localLeaf);
	assert.equal(publications(f.reader, key)[0].text, "ship", "unsaved navigation is invisible");
	session.branch(publication);
	act("withdraw");
	session.branch(publication);
	session.appendMessage({ role: "user", content: "another path", timestamp: 2 });
	assert.deepEqual(publications(f.reader, key), []);
	session = SessionManager.open(file, f.gui);
	const fork = session.createBranchedSession(publication)!;
	assert.notEqual(fork, file);
	const forked = SessionManager.open(fork, f.gui);
	const forkKey = projectSources(forked, false, f.agent)!.self;
	assert.deepEqual(publications(f.reader, forkKey), []);
	assert.deepEqual(publications(f.reader, key), []);
});
