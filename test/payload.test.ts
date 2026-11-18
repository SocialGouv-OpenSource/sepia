/**
 * The payload of the standalone binary: what the manifest says a tree holds, what the archive
 * carries, and what `assemble` makes of the sources this repository pins. The manifest decides
 * what a start accepts, so every property a start relies on is held here: the kind and the mode
 * of each entry, the sha256 of each piece of a file, the link targets, and the archive holding
 * exactly the entries of the manifest and nothing else.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import * as os from "node:os";
import * as path from "node:path";
import { PIECE_SIZE, assemble, badName, badTarget, dependencyClosure, entriesOf, idOf, manifestOf, misplaced, pack } from "../scripts/payload.mjs";

const root = mkdtempSync(path.join(os.tmpdir(), "pi-claw-payload-"));
after(() => {
	allowRemoval(root);
	rmSync(root, { recursive: true, force: true });
});

/** A folder of its own for one case. */
function tree(name: string): string {
	const made = path.join(root, name);
	mkdirSync(made, { recursive: true });
	return made;
}

/** Files of a tree are 0444 and folders 0555 once extracted: removing them needs the right to write again. */
function allowRemoval(folder: string): void {
	let info;
	try {
		info = lstatSync(folder);
	} catch {
		return;
	}
	if (!info.isDirectory()) return;
	chmodSync(folder, 0o700);
	for (const item of readdirSync(folder, { withFileTypes: true })) if (item.isDirectory()) allowRemoval(path.join(folder, item.name));
}

function sha(body: string | Buffer): string {
	return createHash("sha256").update(body).digest("hex");
}

describe("the entries of a payload tree", () => {
	it("give a folder 0555, a program 0555 and a file 0444, whatever the source says", () => {
		const made = tree("modes");
		mkdirSync(path.join(made, "bin"));
		writeFileSync(path.join(made, "bin", "run"), "#!/bin/sh\n", { mode: 0o700 });
		writeFileSync(path.join(made, "notes.txt"), "text\n", { mode: 0o666 });
		chmodSync(path.join(made, "bin"), 0o750);
		const entries = entriesOf(made);
		assert.deepEqual(
			entries.map((entry) => [entry.path, entry.kind, entry.mode]),
			[
				["bin", "dir", "0555"],
				["bin/run", "file", "0555"],
				["notes.txt", "file", "0444"],
			],
		);
	});

	it("hash a file by pieces, the last piece short", () => {
		const made = tree("pieces");
		const body = "0123456789";
		writeFileSync(path.join(made, "f"), body);
		const [entry] = entriesOf(made, { pieceSize: 4 });
		assert.equal(entry.size, 10);
		assert.deepEqual(entry.pieces, [sha("0123"), sha("4567"), sha("89")]);
	});

	it("give a file of no byte one piece: the hash of nothing", () => {
		const made = tree("empty");
		writeFileSync(path.join(made, "empty"), "");
		const [entry] = entriesOf(made, { pieceSize: 4 });
		assert.deepEqual(entry.pieces, [sha("")]);
	});

	it("come sorted by path, and two manifests of one tree are the same bytes", () => {
		// Written in the order the disk is asked to give them back in, and enough of them that a
		// disk which answers in the order they were made answers unsorted.
		const made = tree("sorted");
		for (let at = 200; at > 0; at--) writeFileSync(path.join(made, `f${String(at).padStart(3, "0")}`), `${at}`);
		mkdirSync(path.join(made, "d"));
		writeFileSync(path.join(made, "d", "c"), "c");
		const paths = entriesOf(made).map((entry) => entry.path);
		assert.deepEqual(
			paths,
			[...paths].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)),
		);
		assert.equal(paths.at(-1), "f200");
		assert.ok(paths.includes("d/c"));
		assert.equal(manifestOf(made), manifestOf(made));
	});

	it("make the id of a store the sha256 of its manifest", () => {
		const made = tree("ident");
		writeFileSync(path.join(made, "f"), "f");
		const manifest = manifestOf(made);
		assert.equal(idOf(manifest), sha(manifest));
		assert.match(manifest, /^\{"format":1,"mtime":946684800,"pieceSize":4194304,"carries":\{\},"entries":\[\n/);
	});
});

describe("a link of a payload tree", () => {
	it("is kept as a link, at its target", () => {
		const made = tree("links");
		mkdirSync(path.join(made, "bin"));
		writeFileSync(path.join(made, "bin", "pi"), "#!/usr/bin/env node\n");
		symlinkSync("pi", path.join(made, "bin", "alias"));
		const entry = entriesOf(made).find((item) => item.path === "bin/alias");
		assert.deepEqual(entry, { path: "bin/alias", kind: "link", target: "pi" });
	});

	it("is refused when its target leads out of the store", () => {
		const made = tree("escaping");
		symlinkSync("../outside", path.join(made, "escape"));
		assert.throws(() => entriesOf(made), /the link "escape" is refused: the target of a link stays inside the store/);
	});
});

describe("the archive of a payload", () => {
	it("holds exactly the entries of the manifest, with their modes, and no manifest of its own", () => {
		const made = tree("archive");
		mkdirSync(path.join(made, "bin"));
		writeFileSync(path.join(made, "bin", "run"), "#!/bin/sh\necho ran\n", { mode: 0o755 });
		writeFileSync(path.join(made, "notes.txt"), "text\n", { mode: 0o644 });
		symlinkSync("run", path.join(made, "bin", "alias"));
		const out = tree("archive-out");
		pack(made, out);
		const manifest = JSON.parse(readFileSync(path.join(out, "MANIFEST.json"), "utf8"));
		const there = tree("archive-there");
		execFileSync("tar", ["-xpzf", path.join(out, "payload.tar.gz"), "-C", there]);
		const seen = walk(there).sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
		assert.deepEqual(
			seen.map((entry) => entry.path),
			manifest.entries.map((entry: { path: string }) => entry.path),
		);
		for (const entry of seen) {
			const listed = manifest.entries.find((item: { path: string }) => item.path === entry.path);
			assert.equal(entry.kind, listed.kind, entry.path);
			if (entry.kind === "link") assert.equal(entry.target, listed.target, entry.path);
			else assert.equal(entry.mode, Number.parseInt(listed.mode, 8), entry.path);
			if (entry.kind === "file") assert.equal(entry.body, readFileSync(path.join(made, entry.path), "utf8"), entry.path);
		}
	});

	it("carries a mode a start can check, and a manifest that names no entry of its own", () => {
		const made = tree("modes-out");
		writeFileSync(path.join(made, "program"), "#!/bin/sh\n", { mode: 0o755 });
		writeFileSync(path.join(made, "data"), "data\n", { mode: 0o644 });
		const out = tree("modes-packed");
		pack(made, out);
		const manifest = JSON.parse(readFileSync(path.join(out, "MANIFEST.json"), "utf8"));
		assert.deepEqual(
			manifest.entries.map((entry: { path: string; mode?: string }) => [entry.path, entry.mode]),
			[
				["data", "0444"],
				["program", "0555"],
			],
		);
		const there = tree("modes-there");
		execFileSync("tar", ["-xpzf", path.join(out, "payload.tar.gz"), "-C", there]);
		assert.equal(lstatSync(path.join(there, "program")).mode & 0o777, 0o555);
		assert.equal(lstatSync(path.join(there, "data")).mode & 0o777, 0o444);
		assert.deepEqual(readdirSync(there).sort(), ["data", "program"]);
	});

	it("carries a name too long for a header, through a PAX record", () => {
		const made = tree("long");
		const deep = path.join("a".repeat(60), "b".repeat(60));
		mkdirSync(path.join(made, deep), { recursive: true });
		const name = `${deep}/c.txt`;
		assert.ok(Buffer.byteLength(name) > 100);
		writeFileSync(path.join(made, name), "long\n");
		const out = tree("long-packed");
		pack(made, out);
		const there = tree("long-there");
		execFileSync("tar", ["-xpzf", path.join(out, "payload.tar.gz"), "-C", there]);
		assert.equal(readFileSync(path.join(there, name), "utf8"), "long\n");
	});

	it("is written over what an earlier build left, and refuses another object under its names", () => {
		const made = tree("twice");
		writeFileSync(path.join(made, "f"), "f");
		const out = tree("twice-out");
		const first = pack(made, out);
		assert.equal(pack(made, out).id, first.id);
		const elsewhere = tree("twice-elsewhere");
		mkdirSync(path.join(elsewhere, "payload.tar.gz"));
		assert.throws(() => pack(made, elsewhere), /is there and is no file/);
	});
});

/** What a folder holds, by path, with the bytes of a file and the target of a link. */
function walk(folder: string, relative = ""): { path: string; kind: string; mode: number; body?: string; target?: string }[] {
	const found: { path: string; kind: string; mode: number; body?: string; target?: string }[] = [];
	for (const item of readdirSync(path.join(folder, relative), { withFileTypes: true }).sort((left, right) => (left.name < right.name ? -1 : 1))) {
		const name = relative === "" ? item.name : `${relative}/${item.name}`;
		const full = path.join(folder, name);
		const info = lstatSync(full);
		if (item.isDirectory()) {
			found.push({ path: name, kind: "dir", mode: info.mode & 0o777 });
			found.push(...walk(folder, name));
		} else if (item.isSymbolicLink()) {
			found.push({ path: name, kind: "link", mode: info.mode & 0o777, target: readlinkSync(full) });
		} else {
			found.push({ path: name, kind: "file", mode: info.mode & 0o777, body: readFileSync(full, "utf8") });
		}
	}
	return found;
}

describe("the payload tree of this repository", () => {
	/** A repository of the shape `assemble` reads: the package's own folders, and the closure pi needs. */
	function repository(name: string, dependencies: Record<string, { version?: string; dependencies?: Record<string, string> }>): string {
		const made = tree(name);
		for (const folder of ["extensions", "agents", "skills", "prompts", "config"]) mkdirSync(path.join(made, folder));
		mkdirSync(path.join(made, "bin"));
		// The two launchers a store carries: bin/pi, and bin/pi-store the carrier starts.
		for (const launcher of ["pi", "pi-store"]) writeFileSync(path.join(made, "bin", launcher), "#!/usr/bin/env node\n", { mode: 0o755 });
		// What the package's extensions import: where the needs of a store start.
		writeFileSync(path.join(made, "package.json"), JSON.stringify({ name: "pi-claw", peerDependencies: { "@earendil-works/pi-coding-agent": "*" } }));
		for (const [packageName, manifest] of Object.entries(dependencies)) {
			// A name that holds `/node_modules/` is a copy nested under another package.
			const at = path.join(made, "node_modules", packageName);
			mkdirSync(at, { recursive: true });
			writeFileSync(path.join(at, "package.json"), JSON.stringify({ name: packageName, ...manifest }));
			writeFileSync(path.join(at, "index.js"), "");
		}
		return made;
	}

	function program(name: string, body: string): string {
		const file = path.join(tree("programs"), name);
		writeFileSync(file, body, { mode: 0o755 });
		return file;
	}

	it("holds node, the two search programs and what pi runs, and no devDependency", () => {
		const packageRoot = repository("assembly", {
			"@earendil-works/pi-coding-agent": { dependencies: { "dep-a": "1" } },
			"dep-a": { dependencies: { "dep-b": "1" } },
			"dep-b": {},
			"dev-only": {},
		});
		const target = path.join(root, "assembly-tree");
		assemble(target, {
			packageRoot,
			node: program("node", "node\n"),
			rg: program("rg", "rg\n"),
			fd: program("fd", "fd\n"),
		});
		assert.deepEqual(readdirSync(target).sort(), ["bin", "node", "pkg"]);
		assert.deepEqual(readdirSync(path.join(target, "bin")).sort(), ["fd", "rg"]);
		assert.deepEqual(readdirSync(path.join(target, "pkg")).sort(), ["agents", "bin", "config", "extensions", "node_modules", "package.json", "prompts", "skills"]);
		assert.deepEqual(readdirSync(path.join(target, "pkg", "node_modules")).sort(), ["@earendil-works", "dep-a", "dep-b"]);
		assert.deepEqual(readdirSync(path.join(target, "pkg", "node_modules", "@earendil-works")), ["pi-coding-agent"]);
		assert.equal(lstatSync(path.join(target, "node")).mode & 0o777, 0o555);
		assert.equal(lstatSync(path.join(target, "bin", "rg")).mode & 0o777, 0o555);
	});

	it("carries a package two others need once, at the root", () => {
		const packageRoot = repository("shared", {
			"@earendil-works/pi-coding-agent": { dependencies: { "dep-a": "1", "dep-d": "1" } },
			"dep-a": { dependencies: { "dep-c": "1" } },
			"dep-d": { dependencies: { "dep-c": "1" } },
			"dep-c": {},
		});
		assert.deepEqual([...dependencyClosure(packageRoot).keys()].sort(), [
			"node_modules/@earendil-works/pi-coding-agent",
			"node_modules/dep-a",
			"node_modules/dep-c",
			"node_modules/dep-d",
		]);
	});

	it("gives each package the copy installed for it, where a copy nearer on node's way would hide the one at the root", () => {
		// Installed: dep-r@2 at the root, which needs dep-b@2 at the root; dep-a keeps dep-b@1
		// of its own; dep-z keeps dep-r@1 of its own. Taken in that order, dep-r@1 is hoisted to
		// the root of the store first, so dep-r@2 is placed under dep-a — where dep-a's own
		// dep-b@1 stands between it and the dep-b@2 at the root.
		const packageRoot = repository("hidden", {
			"@earendil-works/pi-coding-agent": { dependencies: { "dep-z": "1", "dep-a": "1", "dep-b": "2" } },
			"dep-z": { dependencies: { "dep-r": "1" } },
			"dep-z/node_modules/dep-r": { version: "1" },
			"dep-a": { dependencies: { "dep-b": "1", "dep-r": "2" } },
			"dep-a/node_modules/dep-b": { version: "1" },
			"dep-b": { version: "2" },
			"dep-r": { version: "2", dependencies: { "dep-b": "2" } },
		});
		const target = path.join(root, "hidden-tree");
		assemble(target, { packageRoot, node: program("node-h", "n\n"), rg: program("rg-h", "r\n"), fd: program("fd-h", "f\n") });
		/** The version node loads for `name`, asked from the folder of a package of the store. */
		const loaded = (from: string, name: string): string => {
			const manifest = createRequire(path.join(target, "pkg", from, "package.json")).resolve(`${name}/package.json`);
			return JSON.parse(readFileSync(manifest, "utf8")).version;
		};
		// The case itself: dep-r@2 is under dep-a, behind dep-a's own dep-b@1.
		const dependencyR = "node_modules/dep-a/node_modules/dep-r";
		assert.equal(JSON.parse(readFileSync(path.join(target, "pkg", dependencyR, "package.json"), "utf8")).version, "2");
		assert.equal(JSON.parse(readFileSync(path.join(target, "pkg", "node_modules/dep-r/package.json"), "utf8")).version, "1");
		assert.equal(loaded(dependencyR, "dep-b"), "2");
		assert.equal(loaded("node_modules/dep-a", "dep-b"), "1");
		assert.equal(loaded("node_modules/dep-a", "dep-r"), "2");
		assert.equal(loaded("node_modules/dep-z", "dep-r"), "1");
	});

	it("gives two packages of one scope each the copy installed for it: none is put in the folder of the scope", () => {
		// node also looks in `node_modules/@s/node_modules` from a package of the scope: dep-n@1,
		// which @s/two keeps, put there would be met by @s/one, installed with dep-n@2. The layout
		// of @aws-sdk in pi's own tree is this one.
		const packageRoot = repository("scope", {
			"@earendil-works/pi-coding-agent": { dependencies: { "@s/one": "1", "@s/two": "1", "dep-n": "2" } },
			"@s/one": { dependencies: { "dep-n": "2" } },
			"@s/two": { dependencies: { "dep-n": "1" } },
			"@s/two/node_modules/dep-n": { version: "1" },
			"dep-n": { version: "2" },
		});
		const slots = [...dependencyClosure(packageRoot).keys()];
		assert.deepEqual(slots.filter((slot) => slot.startsWith("node_modules/@s/node_modules/")), []);
		const target = path.join(root, "scope-tree");
		assemble(target, { packageRoot, node: program("node-s", "n\n"), rg: program("rg-s", "r\n"), fd: program("fd-s", "f\n") });
		const loaded = (from: string, name: string): string =>
			JSON.parse(readFileSync(createRequire(path.join(target, "pkg", from, "package.json")).resolve(`${name}/package.json`), "utf8")).version;
		assert.equal(loaded("node_modules/@s/one", "dep-n"), "2");
		assert.equal(loaded("node_modules/@s/two", "dep-n"), "1");
	});

	it("refuses a placement under which node would load another copy than the one installed", () => {
		const placed = new Map([
			["node_modules/a", "/install/a"],
			["node_modules/a/node_modules/b", "/install/a/node_modules/b"],
			["node_modules/b", "/install/b"],
		]);
		assert.deepEqual(misplaced(placed, [{ where: "node_modules/a", name: "b", resolved: "/install/a/node_modules/b" }]), []);
		assert.deepEqual(misplaced(placed, [{ where: "", name: "b", resolved: "/install/b" }]), []);
		const [wrong] = misplaced(placed, [{ where: "node_modules/a", name: "b", resolved: "/install/b" }]);
		assert.match(wrong, /"node_modules\/a" would load "b" from "\/install\/a\/node_modules\/b", where it is installed from "\/install\/b"/);
		assert.match(misplaced(placed, [{ where: "", name: "c", resolved: "/install/c" }])[0], /would load "c" from "nowhere"/);
	});

	it("keeps a name installed twice, at the two places its packages look", () => {
		const packageRoot = repository("nested", {
			"@earendil-works/pi-coding-agent": { dependencies: { "dep-a": "2", "dep-b": "2" } },
			"dep-a": { dependencies: { "dep-b": "1" } },
			"dep-b": { version: "2" },
			"dep-a/node_modules/dep-b": { version: "1" },
		});
		const target = path.join(root, "nested-tree");
		assemble(target, { packageRoot, node: program("node-n", "n\n"), rg: program("rg-n", "r\n"), fd: program("fd-n", "f\n") });
		const modules = path.join(target, "pkg", "node_modules");
		const nested = path.join(modules, "dep-a", "node_modules", "dep-b", "package.json");
		const justTheNumber = (file: string) => JSON.parse(readFileSync(file, "utf8")).version;
		assert.equal(justTheNumber(path.join(modules, "dep-b", "package.json")), "2");
		assert.equal(justTheNumber(nested), "1");
	});

	it("carries the search programs as files, when they are named by a link", () => {
		const packageRoot = repository("linked", { "@earendil-works/pi-coding-agent": {} });
		const links = tree("linked-programs");
		symlinkSync(program("rg-real", "the real rg\n"), path.join(links, "rg"));
		symlinkSync(program("fd-real", "the real fd\n"), path.join(links, "fd"));
		const target = path.join(root, "linked-tree");
		assemble(target, { packageRoot, node: program("node-l", "n\n"), rg: path.join(links, "rg"), fd: path.join(links, "fd") });
		for (const [name, body] of [["rg", "the real rg\n"], ["fd", "the real fd\n"]]) {
			assert.equal(lstatSync(path.join(target, "bin", name)).isFile(), true, name);
			assert.equal(readFileSync(path.join(target, "bin", name), "utf8"), body);
		}
	});

	it("refuses a Node program that is not the one this repository pins", () => {
		const packageRoot = repository("pinned", { "@earendil-works/pi-coding-agent": {} });
		assert.throws(
			() =>
				assemble(path.join(root, "pinned-tree"), {
					packageRoot,
					node: program("node-other", "not the pinned one\n"),
					rg: program("rg", "rg\n"),
					fd: program("fd", "fd\n"),
					nodeSha256: "0".repeat(64),
				}),
			/not the 0{64} this repository pins/,
		);
		assert.equal(readdirSync(root).includes("pinned-tree"), false);
	});

	it("builds over a payload tree of an earlier build, and leaves another folder where it is", () => {
		const packageRoot = repository("twice-assembly", { "@earendil-works/pi-coding-agent": {} });
		const sources = { packageRoot, node: program("node-t", "n\n"), rg: program("rg-t", "r\n"), fd: program("fd-t", "f\n") };
		const target = path.join(root, "twice-assembly-tree");
		assemble(target, sources);
		assemble(target, sources);
		assert.deepEqual(readdirSync(target).sort(), ["bin", "node", "pkg"]);
		assert.deepEqual(
			readdirSync(root).filter((name) => name.startsWith("twice-assembly-tree.")),
			[],
		);
		const stranger = tree("not-a-payload");
		writeFileSync(path.join(stranger, "notes.txt"), "mine\n");
		assert.throws(() => assemble(stranger, sources), /is there and is no payload tree: remove it first/);
		assert.deepEqual(readdirSync(stranger), ["notes.txt"]);
	});
});

describe("what a payload refuses", () => {
	it("a name that is not in its simplest form, empty, absolute or holding a NUL", () => {
		assert.equal(badName("pkg/bin/pi"), "");
		assert.match(badName(""), /empty/);
		assert.match(badName("/node"), /absolute/);
		assert.match(badName("pkg/../node"), /simplest form/);
		assert.match(badName("pkg//node"), /simplest form/);
		assert.match(badName("pkg/"), /simplest form/);
		assert.match(badName("a\0b"), /NUL/);
	});

	it("a link target that is absolute, empty, or leads out of the store", () => {
		assert.equal(badTarget("pkg/bin/alias", "pi"), "");
		assert.equal(badTarget("pkg/bin/alias", "../lib/x"), "");
		assert.match(badTarget("pkg/bin/alias", "/etc/passwd"), /relative/);
		assert.match(badTarget("pkg/bin/alias", ""), /relative/);
		assert.match(badTarget("alias", "../outside"), /inside the store/);
		assert.match(badTarget("pkg/alias", "../../outside"), /inside the store/);
	});

	it("nothing of a piece size that is no size", () => {
		const made = tree("no-piece");
		writeFileSync(path.join(made, "f"), "f");
		assert.throws(() => entriesOf(made, { pieceSize: 0 }), /a piece is at least one byte/);
		assert.equal(PIECE_SIZE, 4 << 20);
	});
});
