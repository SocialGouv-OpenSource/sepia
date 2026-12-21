/**
 * The payload of the standalone binary: what the manifest says a tree holds, what the archive
 * carries, and what `assemble` makes of the sources this repository pins. The manifest decides
 * what a start accepts, so every property a start relies on is held here: the kind and the mode
 * of each entry, the sha256 of each piece of a file, the link targets, and the archive holding
 * exactly the entries of the manifest and nothing else.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { chmodSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import * as os from "node:os";
import * as path from "node:path";
import { gunzipSync } from "node:zlib";
import { parseAgentFile } from "../extensions/subagents/agents.ts";
import { CARRIED, PIECE_SIZE, assemble, badName, carriesOf, dependencyClosure, entriesOf, idOf, isPayloadTree, manifestOf, misplaced, pack, tarOf } from "../scripts/payload.mjs";
import { REPO_ROOT } from "./pi-under-test.ts";

const SCRIPT = path.join(REPO_ROOT, "scripts", "payload.mjs");

const root = mkdtempSync(path.join(os.tmpdir(), "sepia-payload-"));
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
	it("is refused whatever its target, one that stays inside the tree by its text included: assemble makes none", () => {
		const plain = tree("links");
		mkdirSync(path.join(plain, "bin"));
		writeFileSync(path.join(plain, "bin", "launcher"), "#!/usr/bin/env node\n");
		symlinkSync("launcher", path.join(plain, "bin", "alias"));
		assert.throws(() => entriesOf(plain), /the link "bin\/alias" is refused: a payload holds files and folders only/);
		// Each target stays inside the tree by its text, and the second leads out through the first.
		const composed = tree("composed-links");
		mkdirSync(path.join(composed, "a", "b"), { recursive: true });
		symlinkSync("../..", path.join(composed, "a", "b", "root"));
		symlinkSync("a/b/root/../../..", path.join(composed, "escape"));
		assert.throws(() => entriesOf(composed), /the link "a\/b\/root" is refused/);
		const out = tree("composed-out");
		assert.throws(() => pack(composed, out), /is refused: a payload holds files and folders only/);
		assert.deepEqual(readdirSync(out), []);
	});
});

describe("the archive of a payload", () => {
	it("holds exactly the entries of the manifest, with their modes, and no manifest of its own", () => {
		const made = tree("archive");
		mkdirSync(path.join(made, "bin"));
		writeFileSync(path.join(made, "bin", "run"), "#!/bin/sh\necho ran\n", { mode: 0o755 });
		writeFileSync(path.join(made, "notes.txt"), "text\n", { mode: 0o644 });
		mkdirSync(path.join(made, "empty"));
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
			assert.equal(entry.mode, Number.parseInt(listed.mode, 8), entry.path);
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

	it("is written beside its names, then put in their place: a hard link that stood under one is replaced, and the file it shares is left as it was", () => {
		const made = tree("beside");
		writeFileSync(path.join(made, "f"), "f");
		const out = tree("beside-out");
		const outside = tree("beside-outside");
		for (const name of ["MANIFEST.json", "payload.tar.gz"]) {
			writeFileSync(path.join(outside, name), "mine\n");
			linkSync(path.join(outside, name), path.join(out, name));
		}
		const { id } = pack(made, out);
		for (const name of ["MANIFEST.json", "payload.tar.gz"]) assert.equal(readFileSync(path.join(outside, name), "utf8"), "mine\n", name);
		assert.equal(idOf(readFileSync(path.join(out, "MANIFEST.json"), "utf8")), id);
		assert.deepEqual(readdirSync(out).sort(), ["MANIFEST.json", "payload.tar.gz"]);
	});

	it("holds the bytes it writes to the pieces the manifest lists: a file changed since it was listed is refused, whatever its size", () => {
		const made = tree("held");
		writeFileSync(path.join(made, "f"), "AAAAAAAA");
		const entries = entriesOf(made);
		writeFileSync(path.join(made, "f"), "BBBBBBBB");
		assert.throws(() => tarOf(made, entries), /"f" is not the file the manifest lists: it changed while the payload was being written/);
		writeFileSync(path.join(made, "f"), "AAAAAAAA");
		assert.ok(tarOf(made, entries).length > 0);
	});

	it("refuses a file named as the manifest at the root, and a name that is no valid UTF-8, naming each before anything is written", () => {
		const reserved = tree("reserved");
		writeFileSync(path.join(reserved, "MANIFEST.json"), "data\n");
		mkdirSync(path.join(reserved, "pkg"));
		writeFileSync(path.join(reserved, "pkg", "MANIFEST.json"), "a file of the package\n");
		const out = tree("reserved-out");
		assert.throws(() => pack(reserved, out), /the tree holds "MANIFEST\.json" at its root: that is the name of the manifest a store keeps beside its entries/);
		assert.deepEqual(readdirSync(out), []);
		rmSync(path.join(reserved, "MANIFEST.json"));
		pack(reserved, out);
		// Two names a listing as text gives as one: the byte 0xff, and the character that replaces it.
		const aliased = tree("not-utf8");
		mkdirSync(path.join(aliased, "d"));
		writeFileSync(Buffer.concat([Buffer.from(`${aliased}/d/`), Buffer.from([0x61, 0xff])]), "INVALID");
		writeFileSync(path.join(aliased, "d", "a\ufffd"), "VALID");
		const aliasedOut = tree("not-utf8-out");
		assert.throws(() => pack(aliased, aliasedOut), /the tree holds a name that is no valid UTF-8: in "d", the name of bytes 61 ff/);
		assert.throws(() => manifestOf(aliased), /no valid UTF-8/);
		assert.deepEqual(readdirSync(aliasedOut), []);
	});

	it("gives every entry the time it is told, in the manifest and in each header of the archive, and refuses a time the carrier cannot read", () => {
		const made = tree("time");
		mkdirSync(path.join(made, "d".repeat(60)));
		writeFileSync(path.join(made, "d".repeat(60), "e".repeat(60)), "long name\n");
		writeFileSync(path.join(made, "f"), "f");
		const out = tree("time-out");
		pack(made, out, { mtime: 1234567 });
		assert.match(readFileSync(path.join(out, "MANIFEST.json"), "utf8"), /^\{"format":1,"mtime":1234567,/);
		assert.deepEqual([...new Set(headerTimes(gunzipSync(readFileSync(path.join(out, "payload.tar.gz")))))], [1234567]);
		// The largest time eleven octal digits hold, and the first they do not.
		assert.match(manifestOf(made, { mtime: 2 ** 33 - 1 }), /"mtime":8589934591,/);
		// A text too, which a caller in JavaScript may hand.
		for (const mtime of [Number.NaN, 1.5, 1e21, -1, 2 ** 33, "12"] as number[]) {
			assert.throws(() => manifestOf(made, { mtime }), /the time of the entries is a whole number of seconds from 0 to 8589934591/, String(mtime));
			assert.throws(() => pack(made, tree("time-refused"), { mtime }), /the time of the entries is a whole number of seconds/, String(mtime));
		}
		for (const pieceSize of [Number.NaN, 0, 1.5, 2 ** 53]) {
			assert.throws(() => manifestOf(tree("time-empty"), { pieceSize }), /a piece is a whole number of bytes, at least one/, String(pieceSize));
		}
	});

	it("refuses a table of transforms that records or is no table, and a launcher of a store carried without its table", () => {
		const made = tree("tables");
		mkdirSync(path.join(made, "pkg", "bin"), { recursive: true });
		writeFileSync(path.join(made, "pkg", "bin", "pi-store"), "the launcher\n");
		const table = path.join(made, "pkg", "bin", "transforms.json");
		const out = tree("tables-out");
		assert.throws(() => pack(made, out), /carries "pkg\/bin\/pi-store" without "pkg\/bin\/transforms\.json"/);
		for (const body of [
			JSON.stringify({ format: 1, recordTo: path.join(made, "record.jsonl") }),
			JSON.stringify({ format: 1, recordTo: "x", transforms: {} }),
			JSON.stringify({ format: 2, transforms: {} }),
			JSON.stringify({ format: 1 }),
			JSON.stringify({ format: 1, transforms: [] }),
			JSON.stringify({ format: 1, transforms: { key: 1 } }),
			JSON.stringify({ format: 1, transforms: {}, more: true }),
			"[]",
			"null",
			"no JSON",
		]) {
			writeFileSync(table, body);
			assert.throws(() => pack(made, out), /"pkg\/bin\/transforms\.json" is no table of transforms/, body);
			assert.throws(() => manifestOf(made), /is no table of transforms/, body);
		}
		assert.deepEqual(readdirSync(out), []);
		writeFileSync(table, JSON.stringify({ format: 1, transforms: { key: "code" } }));
		pack(made, out);
	});
});

/** The time each header of a tar holds, the headers of its PAX records included. */
function headerTimes(tar: Buffer): number[] {
	const times: number[] = [];
	for (let at = 0; at + 512 <= tar.length; ) {
		const header = tar.subarray(at, at + 512);
		if (header.every((byte) => byte === 0)) break;
		const octal = (from: number, length: number) => Number.parseInt(header.subarray(from, from + length).toString("latin1").replace(/\0.*$/s, "").trim(), 8);
		times.push(octal(136, 12));
		const size = octal(124, 12);
		at += 512 + Math.ceil(size / 512) * 512;
	}
	return times;
}

describe("the command line of the payload script", () => {
	/** node on the script, with nothing of this environment. */
	const script = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: {}, timeout: 60_000, killSignal: "SIGKILL" });

	it("writes the manifest to the file --out names", () => {
		const made = tree("cli-out");
		writeFileSync(path.join(made, "f"), "f");
		const file = path.join(tree("cli-out-file"), "MANIFEST.json");
		const run = script("manifest", made, "--out", file);
		assert.equal(run.status, 0, run.stderr);
		assert.equal(readFileSync(file, "utf8"), manifestOf(made));
	});

	it("takes a time and a piece size written as a whole number in decimals, and nothing else", () => {
		const made = tree("cli-numbers");
		writeFileSync(path.join(made, "f"), "f");
		for (const value of ["abc", "1.5", "1e21", "-1", "", "0x10", " 12", "012", "8589934592"]) {
			const run = script("manifest", made, `--mtime=${value}`);
			assert.equal(run.status, 2, `${JSON.stringify(value)}: ${run.stderr}`);
			assert.match(run.stderr, /--mtime takes a whole number of seconds from 0 to 8589934591/, value);
		}
		for (const value of ["0", "abc", "1.5", "4194304.0"]) {
			const run = script("manifest", made, `--piece-size=${value}`);
			assert.equal(run.status, 2, `${JSON.stringify(value)}: ${run.stderr}`);
			assert.match(run.stderr, /--piece-size takes a whole number of bytes, at least one/, value);
		}
		const run = script("manifest", made, "--mtime", "8589934591", "--piece-size", "4");
		assert.equal(run.status, 0, run.stderr);
		assert.match(run.stdout, /^\{"format":1,"mtime":8589934591,"pieceSize":4,/);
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
		for (const folder of ["extensions", "agents", "skills", "prompts", "config", "gui", "supervisor"]) mkdirSync(path.join(made, folder));
		writeFileSync(path.join(made, "supervisor/owned-model-channel.ts"), "export {};\n");
		for (const name of ["native-tasks.ts", "task-cli.ts", "checkpoints.ts", "task-orders.ts", "task-port.ts", "task-publication.ts", "task-service.ts", "task-review-policy.ts", "task-worker.ts", "task-workspace-store.ts", "catalog-service.ts", "semantic-catalog.ts", "language-service.ts", "lsp-client.ts", "live-models.ts", "product-models.ts", "session-catalog.ts", "session-model-store.ts", "session-models.ts", "stored-model-auth.ts", "public-start.ts", "native-session.ts", "session-controller.ts", "cli-start.ts", "headless-result.ts", "worker-config.ts", "model-channel.ts", "budget-cli.ts", "provider-monitor.ts", "provider-budget.ts", "provider-balance.ts", "provider-accounting.ts", "provider-usage.ts", "provider-process.ts", "provider-host.mjs", "provider-events.mjs"]) writeFileSync(path.join(made, "supervisor", name), "export {};\n");
		mkdirSync(path.join(made, "bin"));
		// The two launchers a store carries: bin/pi, and bin/pi-store the carrier starts.
		for (const launcher of ["pi", "pi-store"]) writeFileSync(path.join(made, "bin", launcher), "#!/usr/bin/env node\n", { mode: 0o755 });
		for (const name of ["session-storage.mjs", "desktop-store.mjs", "remote-session-storage.mjs", "broker-provider.mjs", "session-patch.mjs", "session-patches.json", "session-recover.mjs"]) writeFileSync(path.join(made, "bin", name), "{}\n");
		// What the package's extensions import: where the needs of a store start.
		writeFileSync(path.join(made, "package.json"), JSON.stringify({ name: "sepia", peerDependencies: { "@earendil-works/pi-coding-agent": "*" } }));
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

	it("carries the native init by explicit source and replaces its payload tree", () => {
		const packageRoot = repository("native-init", { "@earendil-works/pi-coding-agent": {} });
		const bytes = Buffer.alloc(64);
		bytes.writeUInt32BE(0x7f454c46); bytes[4] = 2; bytes[5] = 1;
		bytes.writeUInt16LE(2, 16); bytes.writeUInt16LE(62, 18);
		const native = path.join(root, "native-init-program");
		writeFileSync(native, bytes);
		const sources = { packageRoot, node: program("native-node", "node"), rg: program("native-rg", "rg"), fd: program("native-fd", "fd"), sessionInit: native, transcriptClient: native, sessionController: native };
		const target = path.join(root, "native-init-tree");
		assemble(target, sources);
		assert.deepEqual(readFileSync(path.join(target, "libexec/session-init")), bytes);
		assert.equal(lstatSync(path.join(target, "libexec/session-init")).mode & 0o777, 0o555);
		assert.deepEqual(readFileSync(path.join(target, "libexec/transcript-client")), bytes);
		assert.equal(lstatSync(path.join(target, "libexec/transcript-client")).mode & 0o777, 0o555);
		assert.deepEqual(readFileSync(path.join(target, "libexec/session-controller")), bytes);
        assert.equal(lstatSync(path.join(target, "libexec/session-controller")).mode & 0o777, 0o555);
        assert.throws(()=>assemble(path.join(root,"controller-no-init"),{...sources,sessionInit:undefined}),/requires/);
        assert.throws(()=>assemble(path.join(root,"controller-no-writer"),{...sources,transcriptClient:undefined}),/requires/);
        assert.throws(()=>assemble(path.join(root,"controller-script"),{...sources,sessionController:program("script-controller","#!/bin/sh\n")}),/ELF/);
        assert.equal(isPayloadTree(target), true);
		writeFileSync(path.join(target, "pkg/bin/transforms.json"), JSON.stringify({ format: 1, transforms: {} }));
        assert.equal(entriesOf(target).find(entry => entry.path === "libexec/session-controller")?.pieces?.[0], sha(bytes));

		assert.equal(entriesOf(target).find((entry) => entry.path === "libexec/session-init")?.pieces?.[0], sha(bytes));
		assemble(target, sources);
		assert.deepEqual(readFileSync(path.join(target, "libexec/session-init")), bytes);
		// An unexpected file must never make this removable as an owned payload.
		writeFileSync(path.join(target, "bin/unexpected"), "keep");
		assert.equal(isPayloadTree(target), false);
	});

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
		assert.deepEqual(readdirSync(path.join(target, "pkg")).sort(), ["agents", "bin", "config", "extensions", "gui", "node_modules", "package.json", "prompts", "skills", "supervisor"]);
		assert.deepEqual(readdirSync(path.join(target, "pkg", "node_modules")).sort(), ["@earendil-works", "dep-a", "dep-b"]);
		assert.deepEqual(readdirSync(path.join(target, "pkg", "node_modules", "@earendil-works")), ["pi-coding-agent"]);
		assert.equal(lstatSync(path.join(target, "node")).mode & 0o777, 0o555);
		assert.equal(lstatSync(path.join(target, "bin", "rg")).mode & 0o777, 0o555);
	});

	it("carries the GUI and shared formatter bytes in the manifest and archive", () => {
		const packageRoot = repository("gui-assembly", { "@earendil-works/pi-coding-agent": {} });
		cpSync(path.join(REPO_ROOT, "gui"), path.join(packageRoot, "gui"), { recursive: true });
		cpSync(path.join(REPO_ROOT, "supervisor/owned-model-channel.ts"), path.join(packageRoot, "supervisor/owned-model-channel.ts"));
		for (const name of ["native-tasks.ts", "task-cli.ts", "checkpoints.ts", "task-orders.ts", "task-port.ts", "task-publication.ts", "task-service.ts", "task-review-policy.ts", "task-worker.ts", "task-workspace-store.ts", "catalog-service.ts", "semantic-catalog.ts", "language-service.ts", "lsp-client.ts", "live-models.ts", "product-models.ts", "session-catalog.ts", "session-model-store.ts", "session-models.ts", "stored-model-auth.ts", "public-start.ts", "native-session.ts", "session-controller.ts", "cli-start.ts", "headless-result.ts", "worker-config.ts", "model-channel.ts", "budget-cli.ts", "provider-monitor.ts", "provider-budget.ts", "provider-balance.ts", "provider-accounting.ts", "provider-usage.ts", "provider-process.ts", "provider-host.mjs", "provider-events.mjs"]) cpSync(path.join(REPO_ROOT, "supervisor", name), path.join(packageRoot, "supervisor", name));
		mkdirSync(path.join(packageRoot, "extensions/shared"));
		cpSync(path.join(REPO_ROOT, "extensions/shared/visible.ts"), path.join(packageRoot, "extensions/shared/visible.ts"));
		for (const name of ["session-storage.mjs", "desktop-store.mjs", "remote-session-storage.mjs", "broker-provider.mjs", "session-patch.mjs", "session-patches.json", "session-recover.mjs"]) cpSync(path.join(REPO_ROOT, "bin", name), path.join(packageRoot, "bin", name));
		const target = path.join(root, "gui-tree");
		assemble(target, { packageRoot, node: program("node-gui", "node\n"), rg: program("rg-gui", "rg\n"), fd: program("fd-gui", "fd\n") });
		// This fixture's launcher is inert; its table still has the shape pack requires.
		writeFileSync(path.join(target, "pkg/bin/transforms.json"), JSON.stringify({ format: 1, transforms: {} }));
		const manifest = manifestOf(target);
		const archive = tarOf(target, JSON.parse(manifest).entries);
		for (const name of ["supervisor/checkpoints.ts", "gui/page/checkpoints.js", "supervisor/task-review-policy.ts", "supervisor/catalog-service.ts", "supervisor/semantic-catalog.ts", "supervisor/live-models.ts", "supervisor/language-service.ts", "supervisor/lsp-client.ts", "supervisor/product-models.ts", "supervisor/session-catalog.ts", "supervisor/session-model-store.ts", "supervisor/session-models.ts", "supervisor/stored-model-auth.ts", "supervisor/public-start.ts", "supervisor/native-session.ts", "supervisor/session-controller.ts", "supervisor/cli-start.ts", "supervisor/headless-result.ts", "supervisor/owned-model-channel.ts", "supervisor/worker-config.ts", "supervisor/model-channel.ts", "supervisor/budget-cli.ts", "supervisor/provider-monitor.ts", "gui/page/budget-panel.js", "supervisor/provider-budget.ts", "supervisor/provider-balance.ts", "supervisor/provider-accounting.ts", "supervisor/provider-usage.ts", "supervisor/provider-process.ts", "supervisor/provider-host.mjs", "supervisor/provider-events.mjs", "bin/broker-provider.mjs", "bin/session-storage.mjs", "bin/desktop-store.mjs", "bin/remote-session-storage.mjs", "bin/session-patch.mjs", "bin/session-patches.json", "bin/session-recover.mjs", "gui/server.ts", "gui/child.ts", "gui/thread-state.ts", "gui/page/index.html", "gui/page/app.js", "gui/page/api.js", "gui/page/controls.js", "gui/page/dialogs.js", "gui/page/dom.js", "gui/page/threads.js", "gui/page/transcript.js", "gui/page/text.js", "gui/page/style.css", "extensions/shared/visible.ts"]) {
			assert.ok(existsSync(path.join(target, "pkg", name)), `carried ${name}`);
			const bytes = readFileSync(path.join(REPO_ROOT, name));
			assert.deepEqual(readFileSync(path.join(target, "pkg", name)), bytes);
			assert.ok(JSON.stringify(manifest).includes(sha(bytes)), `manifest holds ${name}`);
			assert.ok(archive.includes(bytes), `archive holds ${name}`);
		}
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

	it("leaves alone what stood beside its target under the names an earlier version of it made its own", () => {
		const packageRoot = repository("sides", { "@earendil-works/pi-coding-agent": {} });
		const sources = { packageRoot, node: program("node-sd", "n\n"), rg: program("rg-sd", "r\n"), fd: program("fd-sd", "f\n") };
		const target = path.join(root, "sides-tree");
		const sides = ["incoming", "old"].map((suffix) => `${target}.${suffix}-${process.pid}`);
		for (const side of sides) {
			mkdirSync(side);
			writeFileSync(path.join(side, "notes"), "mine\n");
		}
		const built = (): string => {
			try {
				assemble(target, sources);
				return "built";
			} catch (error) {
				return String(error);
			}
		};
		// The second puts the tree of the first aside, then removes it.
		const first = built();
		const second = built();
		for (const side of sides) assert.equal(existsSync(path.join(side, "notes")) ? readFileSync(path.join(side, "notes"), "utf8") : "gone", "mine\n", side);
		assert.equal(first, "built");
		assert.equal(second, "built");
		assert.deepEqual(
			readdirSync(root).filter((name) => name.startsWith("sides-tree.")).sort(),
			sides.map((side) => path.basename(side)).sort(),
		);
	});

	it("takes for a payload tree only what assemble makes: three plain files of its names are none, nor links to the parts of one", () => {
		const packageRoot = repository("kinds", { "@earendil-works/pi-coding-agent": {} });
		const sources = { packageRoot, node: program("node-k", "n\n"), rg: program("rg-k", "r\n"), fd: program("fd-k", "f\n") };
		const made = path.join(root, "kinds-tree");
		assemble(made, sources);
		assert.equal(isPayloadTree(made), true);
		const files = tree("three-files");
		for (const name of ["bin", "node", "pkg"]) writeFileSync(path.join(files, name), "mine\n");
		assert.equal(isPayloadTree(files), false);
		assert.throws(() => assemble(files, sources), /is there and is no payload tree: remove it first/);
		for (const name of ["bin", "node", "pkg"]) assert.equal(readFileSync(path.join(files, name), "utf8"), "mine\n", name);
		const linked = tree("linked-parts");
		for (const name of ["bin", "node", "pkg"]) symlinkSync(path.join(made, name), path.join(linked, name));
		assert.equal(isPayloadTree(linked), false);
		const folders = tree("three-folders");
		for (const name of ["bin", "node", "pkg"]) mkdirSync(path.join(folders, name));
		assert.equal(isPayloadTree(folders), false);
		// A payload tree but for one part: each is no payload tree.
		const butFor = (name: string, change: (copy: string) => void): void => {
			const copy = path.join(root, `kinds-but-${name}`);
			cpSync(made, copy, { recursive: true });
			change(copy);
			assert.equal(isPayloadTree(copy), false, name);
		};
		butFor("third-program", (copy) => writeFileSync(path.join(copy, "bin", "other"), "mine\n"));
		butFor("no-manifest", (copy) => rmSync(path.join(copy, "pkg", "package.json")));
		butFor("no-modules", (copy) => rmSync(path.join(copy, "pkg", "node_modules"), { recursive: true }));
	});

	it("copies a package without the node_modules it was installed with: the store holds the places the closure gives and nothing else, and node loads there what it loads in the install", () => {
		// Installed: x@2, q@1 and r@2 at the root; y keeps x@1 of its own; p keeps r@1, which
		// needs q@2, and q@2 beside it. Placed: x@1 for y at the root, so p's x@2 under p; r@1 for
		// p at the root, so z's r@2 under z. Copied with its own node_modules, p brings q@2 beside
		// the x@2 placed under it, and node loads that q for x where the install gives it q@1.
		const packageRoot = repository("whole", {
			"@earendil-works/pi-coding-agent": { dependencies: { y: "1", p: "1", z: "1" } },
			y: { version: "1.0.0", dependencies: { x: "1" } },
			"y/node_modules/x": { version: "1.0.0", dependencies: { q: "1" } },
			p: { version: "1.0.0", dependencies: { x: "2", r: "1" } },
			"p/node_modules/r": { version: "1.0.0", dependencies: { q: "2" } },
			"p/node_modules/q": { version: "2.0.0" },
			z: { version: "1.0.0", dependencies: { r: "2" } },
			x: { version: "2.0.0", dependencies: { q: "1" } },
			q: { version: "1.0.0" },
			r: { version: "2.0.0" },
		});
		// Each package says who it is and what node gave it for each of its dependencies.
		const says = 'const own = require("./package.json");\nmodule.exports = `${own.name.split("/").at(-1)}@${own.version}` + Object.keys(own.dependencies ?? {}).map((name) => ` (${require(name)})`).join("");\n';
		const walkPackages = (folder: string): void => {
			for (const item of readdirSync(folder, { withFileTypes: true })) {
				const at = path.join(folder, item.name);
				if (!item.isDirectory()) continue;
				if (existsSync(path.join(at, "package.json"))) writeFileSync(path.join(at, "index.js"), says);
				walkPackages(at);
			}
		};
		walkPackages(path.join(packageRoot, "node_modules"));
		const target = path.join(root, "whole-tree");
		assemble(target, { packageRoot, node: program("node-w", "n\n"), rg: program("rg-w", "r\n"), fd: program("fd-w", "f\n") });
		const loads = (from: string): string => createRequire(path.join(from, "package.json"))("@earendil-works/pi-coding-agent");
		const installed = loads(packageRoot);
		assert.match(installed, /p@1\.0\.0 \(x@2\.0\.0 \(q@1\.0\.0\)\) \(r@1\.0\.0 \(q@2\.0\.0\)\)/);
		assert.equal(loads(path.join(target, "pkg")), installed);
		assert.deepEqual(packagesIn(path.join(target, "pkg")), [...dependencyClosure(packageRoot).keys()].sort());
	});

	it("carries every agent of this repository but the ones that ask for MCP servers, which a store does not carry", () => {
		const packageRoot = repository("agents", { "@earendil-works/pi-coding-agent": {} });
		cpSync(path.join(REPO_ROOT, "agents"), path.join(packageRoot, "agents"), { recursive: true });
		const target = path.join(root, "agents-tree");
		assemble(target, { packageRoot, node: program("node-a", "n\n"), rg: program("rg-a", "r\n"), fd: program("fd-a", "f\n") });
		const definitions = readdirSync(path.join(REPO_ROOT, "agents")).map((name) => {
			const file = path.join(REPO_ROOT, "agents", name);
			const definition = parseAgentFile(readFileSync(file, "utf8"), file, "builtin");
			assert.ok(definition !== undefined, `${name} is no agent definition`);
			return { name, mcp: definition.mcp };
		});
		assert.ok(definitions.some((definition) => definition.mcp), "no agent of this repository asks for MCP servers: the case is not built");
		assert.deepEqual(
			readdirSync(path.join(target, "pkg", "agents")).sort(),
			definitions.filter((definition) => !definition.mcp).map((definition) => definition.name).sort(),
		);
	});

	it("says the pi and the Node it carries as each answers for itself, and refuses a pi the pin does not name or a Node that is not the one it is told", () => {
		const packageRoot = repository("versions", { "@earendil-works/pi-coding-agent": { version: "1.5.2" } });
		const pinned = (version: string) =>
			writeFileSync(
				path.join(packageRoot, "package.json"),
				JSON.stringify({ name: "sepia", version: "0.1.0", peerDependencies: { "@earendil-works/pi-coding-agent": "*" }, devDependencies: { "@earendil-works/pi-coding-agent": version } }),
			);
		pinned("1.5.2");
		const target = path.join(root, "versions-tree");
		assemble(target, {
			packageRoot,
			node: program("node-v", "#!/bin/sh\necho v24.21.0\n"),
			rg: program("rg-v", "#!/bin/sh\necho 'ripgrep 15.0.0'\n"),
			fd: program("fd-v", "#!/bin/sh\necho 'fd 10.4.2'\n"),
		});
		assert.deepEqual(carriesOf(target, packageRoot, { nodeVersion: "v24.21.0" }), { node: "24.21.0", pi: "1.5.2", package: "sepia-0.1.0", rg: "15.0.0", fd: "10.4.2" });
		assert.deepEqual(carriesOf(target, packageRoot, {}).node, "24.21.0");
		assert.throws(() => carriesOf(target, packageRoot, { nodeVersion: "v99.0.0" }), /the Node program the payload carries answers 24\.21\.0, not the v99\.0\.0 it is said to be/);
		pinned("1.6.0");
		assert.throws(() => carriesOf(target, packageRoot, { nodeVersion: "v24.21.0" }), /pins pi 1\.6\.0, and the payload carries pi 1\.5\.2/);
		pinned("^1.5.2");
		assert.throws(() => carriesOf(target, packageRoot, { nodeVersion: "v24.21.0" }), /pins pi \^1\.5\.2, and the payload carries pi 1\.5\.2/);
	});
});

/** The folders of packages below the node_modules of a tree, by their place from it, sorted. */
function packagesIn(folder: string, relative = ""): string[] {
	const found: string[] = [];
	for (const item of readdirSync(path.join(folder, relative), { withFileTypes: true })) {
		if (!item.isDirectory()) continue;
		const name = relative === "" ? item.name : `${relative}/${item.name}`;
		if (/(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/@][^/]*$/.test(name) && existsSync(path.join(folder, name, "package.json"))) found.push(name);
		found.push(...packagesIn(folder, name));
	}
	return found.sort();
}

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

	it("nothing of a piece size that is no size", () => {
		const made = tree("no-piece");
		writeFileSync(path.join(made, "f"), "f");
		assert.throws(() => entriesOf(made, { pieceSize: 0 }), /a piece is a whole number of bytes, at least one/);
		assert.equal(PIECE_SIZE, 4 << 20);
	});
});

it("strict public runtime carries the provider ledger and usage projection",()=>{
 for(const name of ["supervisor/budget-cli.ts","supervisor/provider-monitor.ts","supervisor/provider-budget.ts","supervisor/provider-balance.ts","supervisor/provider-accounting.ts","supervisor/provider-usage.ts"])assert.ok(CARRIED.includes(name),name);
});

it("strict public runtime carries the host catalogue module closure",()=>{
 for(const name of ['supervisor/catalog-service.ts','supervisor/semantic-catalog.ts'])assert.ok(CARRIED.includes(name),name);
});

it("payload carries the complete host-owned task adapter closure",()=>{
 for(const name of ["native-tasks","task-cli","task-orders","task-port","task-publication","task-service","task-worker","task-workspace-store"])assert.ok(CARRIED.includes("supervisor/"+name+".ts"),name);
});
