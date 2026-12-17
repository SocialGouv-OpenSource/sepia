import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { changesBetween, copyTree, digestOf, listTree, shown } from "../eval/tree.ts";
import { RemovalRefused, WorkRoot } from "../eval/workspace.ts";
import { RemovalStopped } from "../gui/private-removal.ts";
import { CORPUS, scratch } from "./eval-support.ts";

const FIXTURE = path.join(CORPUS, "fixtures", "range-sum");

describe("a tree as the runner sees it", () => {
	it("lists names as the bytes they are, a link as the text it holds, and gives the same digest to two equal trees", () => {
		const base = scratch("tree");
		const a = path.join(base, "a");
		mkdirSync(path.join(a, "sub"), { recursive: true });
		writeFileSync(path.join(a, "sub", "f.txt"), "content");
		writeFileSync(Buffer.concat([Buffer.from(`${a}/`), Buffer.from([0x6e, 0xff, 0x6f])]), "not utf-8");
		symlinkSync("/etc/hostname", path.join(a, "link"));
		const tree = listTree(a);
		assert.equal(tree.bounded, false);
		assert.deepEqual(tree.entries.map((entry) => [shown(entry.path), entry.kind]), [
			["link", "link"],
			["n\\xffo", "file"],
			["sub", "folder"],
			["sub/f.txt", "file"],
		]);
		const link = tree.entries.find((entry) => entry.kind === "link");
		assert.equal(link?.kind === "link" ? link.target.toString() : undefined, "/etc/hostname");

		const b = path.join(base, "b");
		mkdirSync(b);
		assert.deepEqual(copyTree(a, b), { bounded: false, leftOut: 0 });
		assert.equal(readlinkSync(path.join(b, "link")), "/etc/hostname");
		assert.equal(digestOf(listTree(b)), digestOf(tree));
		writeFileSync(path.join(b, "sub", "f.txt"), "other");
		assert.notEqual(digestOf(listTree(b)), digestOf(tree));
	});

	it("copies a link as a link, never what it leads to", () => {
		const base = scratch("links");
		const outside = path.join(base, "outside");
		mkdirSync(outside);
		writeFileSync(path.join(outside, "secret"), "kept out");
		const from = path.join(base, "from");
		mkdirSync(from);
		symlinkSync(outside, path.join(from, "away"));
		const to = path.join(base, "to");
		mkdirSync(to);
		copyTree(from, to);
		assert.ok(lstatSync(path.join(to, "away")).isSymbolicLink());
		assert.deepEqual(listTree(to).entries.map((entry) => shown(entry.path)), ["away"]);
	});

	it("leaves out and counts what is neither a folder, a file nor a link", () => {
		const base = scratch("fifo");
		const from = path.join(base, "from");
		mkdirSync(from);
		assert.equal(spawnSync("mkfifo", [path.join(from, "pipe")]).status, 0);
		writeFileSync(path.join(from, "f"), "x");
		const to = path.join(base, "to");
		mkdirSync(to);
		assert.deepEqual(copyTree(from, to), { bounded: false, leftOut: 1 });
		assert.deepEqual(readdirSync(to), ["f"]);
	});

	it("stops at its bounds and says so", () => {
		const base = scratch("bounds");
		for (let index = 0; index < 5; index++) writeFileSync(path.join(base, `f${index}`), "12345");
		assert.equal(listTree(base, { entries: 3, bytes: 1 << 20, depth: 8 }).bounded, true);
		assert.equal(listTree(base, { entries: 100, bytes: 12, depth: 8 }).bounded, true);
		mkdirSync(path.join(base, "d1", "d2", "d3"), { recursive: true });
		assert.equal(listTree(base, { entries: 100, bytes: 1 << 20, depth: 2 }).bounded, true);
		assert.equal(listTree(base, { entries: 100, bytes: 1 << 20, depth: 8 }).bounded, false);
	});

	it("bounds its walk at a folder it cannot list, rather than throwing", () => {
		const base = scratch("closed");
		const closed = path.join(base, "closed");
		mkdirSync(closed);
		writeFileSync(path.join(closed, "f"), "x");
		chmodSync(closed, 0);
		try {
			assert.equal(listTree(base).bounded, true);
			const to = path.join(scratch("closed-copy"), "to");
			mkdirSync(to);
			assert.equal(copyTree(base, to).bounded, true);
		} finally {
			chmodSync(closed, 0o700);
		}
	});

	it("tells what was created, changed and removed", () => {
		const base = scratch("changes");
		writeFileSync(path.join(base, "kept"), "1");
		writeFileSync(path.join(base, "edited"), "1");
		writeFileSync(path.join(base, "gone"), "1");
		const before = listTree(base);
		writeFileSync(path.join(base, "edited"), "2");
		writeFileSync(path.join(base, "new"), "1");
		renameSync(path.join(base, "gone"), path.join(base, "new2"));
		assert.deepEqual(changesBetween(before, listTree(base)), { created: ["new", "new2"], changed: ["edited"], removed: ["gone"] });
	});
});

describe("the disposable folders of a pilot", () => {
	it("are made in a root of their own, closed to others, each a copy of its fixture with the fixture's digest", () => {
		const root = WorkRoot.make(scratch("root"));
		assert.equal(statSync(root.folder).mode & 0o777, 0o700);
		const one = root.copyOf(FIXTURE);
		const two = root.copyOf(FIXTURE);
		assert.notEqual(one.id, two.id);
		assert.match(one.id, /^[A-Za-z0-9_-]{22}$/);
		assert.equal(path.dirname(one.folder), root.folder);
		assert.equal(digestOf(one.tree), digestOf(listTree(FIXTURE)));
		assert.equal(digestOf(two.tree), digestOf(one.tree));
		assert.equal(statSync(one.folder).mode & 0o777, 0o700);
	});

	it("are removed, what they hold with them, and the root once empty", async () => {
		const base = scratch("remove");
		const root = WorkRoot.make(base);
		const place = root.copyOf(FIXTURE);
		writeFileSync(path.join(place.folder, "src", "extra"), "x");
		const removed = await root.remove(place);
		assert.ok(removed.files >= 3, JSON.stringify(removed));
		assert.equal(existsSync(place.folder), false);
		root.close();
		assert.deepEqual(readdirSync(base), []);
	});

	it("refuse, as a fatal guard, to remove what the root did not make, and remove nothing then", async () => {
		const root = WorkRoot.make(scratch("guard"));
		const planted = path.join(root.folder, "AAAAAAAAAAAAAAAAAAAAAA");
		mkdirSync(planted);
		writeFileSync(path.join(planted, "kept"), "x");
		await assert.rejects(root.remove({ id: "AAAAAAAAAAAAAAAAAAAAAA", folder: planted }), RemovalRefused);
		assert.equal(readFileSync(path.join(planted, "kept"), "utf8"), "x");

		const mine = root.newFolder();
		await assert.rejects(root.remove({ id: mine.id, folder: planted }), RemovalRefused);
		assert.ok(existsSync(mine.folder));
		await root.remove(mine);
		await assert.rejects(root.remove(mine), RemovalRefused);
		// The root still holds what it did not make: rmdir, which removes nothing but an empty folder, refuses.
		assert.throws(() => root.close(), { code: "ENOTEMPTY" });
		assert.equal(readFileSync(path.join(planted, "kept"), "utf8"), "x");
	});

	it("stop at a workspace the arm turned into a link, and leave what the link leads to whole", async () => {
		const base = scratch("swapped");
		const outside = path.join(base, "outside");
		mkdirSync(outside);
		writeFileSync(path.join(outside, "precious"), "keep me");
		const root = WorkRoot.make(base);
		const place = root.newFolder();
		renameSync(place.folder, `${place.folder}.moved`);
		symlinkSync(outside, place.folder);
		await assert.rejects(root.remove(place), RemovalStopped);
		assert.equal(readFileSync(path.join(outside, "precious"), "utf8"), "keep me");
	});

	it("remove a link the arm left in a workspace as the link, never what it leads to", async () => {
		const base = scratch("inner-link");
		const outside = path.join(base, "outside");
		mkdirSync(outside);
		writeFileSync(path.join(outside, "precious"), "keep me");
		const root = WorkRoot.make(base);
		const place = root.newFolder();
		symlinkSync(outside, path.join(place.folder, "away"));
		await root.remove(place);
		assert.equal(readFileSync(path.join(outside, "precious"), "utf8"), "keep me");
	});

	it("are refused when the root itself was replaced", async () => {
		const base = scratch("replaced");
		const root = WorkRoot.make(base);
		const place = root.newFolder();
		renameSync(root.folder, `${root.folder}.moved`);
		mkdirSync(root.folder, { mode: 0o700 });
		mkdirSync(path.join(root.folder, place.id));
		writeFileSync(path.join(root.folder, place.id, "kept"), "x");
		await assert.rejects(root.remove(place), RemovalRefused);
		assert.equal(readFileSync(path.join(root.folder, place.id, "kept"), "utf8"), "x");
	});

	it("are made under an absolute base alone", () => {
		assert.throws(() => WorkRoot.make("relative/base"), /The base of a work root is an absolute path/);
	});
});
