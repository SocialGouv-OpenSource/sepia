#!/usr/bin/env node
/**
 * The payload of the standalone binary: the tree the carrier embeds, the manifest that says
 * what the tree holds, and the archive the carrier unpacks.
 *
 * Two things a carrier needs, and the one that makes them:
 *
 *   assemble  builds the tree from what this repository pins: the official Node program, the
 *             dependency closure of pi, this package, the ripgrep and the fd of devbox.
 *   pack      writes `MANIFEST.json` and `payload.tar.gz` beside each other, the archive
 *             holding exactly the entries of the manifest.
 *
 * The manifest is the document that decides what a start accepts, so it is written the way a
 * person reads it: one entry a line, sorted by path, and nothing taken from the machine that
 * a later build could change (an owner, a time, a mode of the source). Every file carries the
 * sha256 of each of its pieces of `pieceSize` bytes, which is what a start verifies: one hash
 * over a whole file would give the 126 MB of Node to one worker, where the pieces of a file
 * are read by several.
 *
 * A store holds `node`, `bin/rg`, `bin/fd` and `pkg/`; the manifest lists exactly those and no
 * manifest of its own, since each store's copy is written by the start that extracted it, from
 * the one this binary embeds.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

/** The time every entry of a store is given: 2000-01-01T00:00:00Z. */
export const MTIME = 946684800;

/** The size of the pieces a file is hashed in: four megabytes. */
export const PIECE_SIZE = 4 << 20;

/** What of this package a store holds, besides its dependencies. */
export const CARRIED = ["extensions", "agents", "skills", "prompts", "config", "package.json", "bin/pi", "bin/pi-store"];

/** The table of transforms a store carries, beside the launcher the carrier starts (`bin/pi-store`). */
export const TRANSFORMS = "pkg/bin/transforms.json";

const KIND_FILE = "file";
const KIND_DIR = "dir";
const KIND_LINK = "link";

const MANIFEST = "MANIFEST.json";
const ARCHIVE = "payload.tar.gz";

/**
 * Why a path of the tree is refused, or "": the archive carries a name as it stands, and an
 * extractor that had to read `..` or a doubled slash would be guessing where a file goes.
 */
export function badName(name) {
	if (name === "") return "that is empty";
	if (name.startsWith("/")) return "that is absolute";
	if (name.includes("\0")) return "that holds a NUL";
	if (name.endsWith("/")) return "that is not in its simplest form (\".\", \"..\", a doubled or trailing slash)";
	if (path.posix.normalize(name) !== name) return "that is not in its simplest form (\".\", \"..\", a doubled or trailing slash)";
	return "";
}

/** Why the target of a link is refused, or "": a store is reached through no link, so a link has to stay inside it by its text. */
export function badTarget(link, target) {
	if (target === "" || target.startsWith("/") || target.includes("\0")) return "the target of a link is relative";
	const resolved = path.posix.join(path.posix.dirname(link), target);
	if (resolved === ".." || resolved.startsWith("../")) return "the target of a link stays inside the store";
	return "";
}

/** The sha256 of each piece of a body, the last piece short; a file of no byte has one piece, of nothing. */
function piecesOf(body, pieceSize) {
	if (!Number.isSafeInteger(pieceSize) || pieceSize <= 0) throw new Error("a piece is at least one byte");
	const pieces = [];
	for (let at = 0; at < body.length; at += pieceSize) {
		pieces.push(createHash("sha256").update(body.subarray(at, at + pieceSize)).digest("hex"));
	}
	if (pieces.length === 0) pieces.push(createHash("sha256").digest("hex"));
	return pieces;
}

/** The entry a file, a folder or a link of `tree` gets in the manifest. */
function entryOf(tree, name, pieceSize) {
	const full = path.join(tree, name);
	const info = lstatSync(full);
	if (info.isDirectory()) return { path: name, kind: KIND_DIR, mode: "0555" };
	if (info.isSymbolicLink()) {
		const target = readlinkSync(full);
		const problem = badTarget(name, target);
		if (problem !== "") throw new Error(`the link ${JSON.stringify(name)} is refused: ${problem}`);
		return { path: name, kind: KIND_LINK, target };
	}
	if (!info.isFile()) throw new Error(`${JSON.stringify(name)} is neither a file, a folder nor a link`);
	const body = readFileSync(full);
	const mode = info.mode & 0o111 ? "0555" : "0444";
	return { path: name, kind: KIND_FILE, mode, size: body.length, pieces: piecesOf(body, pieceSize) };
}

/** Every entry of `tree`, sorted by path. */
export function entriesOf(tree, { pieceSize = PIECE_SIZE } = {}) {
	const names = [];
	const walk = (relative) => {
		for (const item of readdirSync(path.join(tree, relative), { withFileTypes: true })) {
			const name = relative === "" ? item.name : `${relative}/${item.name}`;
			const problem = badName(name);
			if (problem !== "") throw new Error(`the tree holds the name ${JSON.stringify(name)}, which is ${problem}`);
			names.push(name);
			if (item.isDirectory()) walk(name);
		}
	};
	walk("");
	// The listing of a folder comes sorted by name (the sort of readdir), and the walk keeps
	// that order: the manifest is written in it, and a test holds it.
	return names.map((name) => entryOf(tree, name, pieceSize));
}

function compareNames(left, right) {
	return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * The bytes of `MANIFEST.json` for a tree: one entry a line so that two manifests are compared
 * by eye, and the same bytes for the same tree on any machine.
 */
export function manifestOf(tree, { carries = {}, pieceSize = PIECE_SIZE, mtime = MTIME } = {}) {
	const entries = entriesOf(tree, { pieceSize });
	const carried = Object.keys(carries)
		.sort(compareNames)
		.map((key) => `${JSON.stringify(key)}:${JSON.stringify(String(carries[key]))}`)
		.join(",");
	const lines = entries.map((entry) => JSON.stringify(entry));
	return `{"format":1,"mtime":${mtime},"pieceSize":${pieceSize},"carries":{${carried}},"entries":[\n${lines.join(",\n")}\n]}\n`;
}

/** The id of a store: the sha256 of the bytes of its manifest. */
export function idOf(manifest) {
	return createHash("sha256").update(manifest).digest("hex");
}

/**
 * The bytes of a tar of `tree` holding the entries of the manifest, and nothing else: sorted,
 * of one time, owned by nobody, so that two builds of one tree make one file.
 */
export function tarOf(tree, entries) {
	const blocks = [];
	for (const entry of entries) {
		// A path of the npm tree goes past what a header holds: the record that carries the
		// whole of it comes first, and the header holds as much of it as fits.
		const name = entry.kind === KIND_DIR ? `${entry.path}/` : entry.path;
		const linkname = entry.kind === KIND_LINK ? entry.target : "";
		blocks.push(...paxFor(name, linkname));
		switch (entry.kind) {
			case KIND_DIR:
				blocks.push(headerOf({ name, mode: 0o555, size: 0, type: "5" }));
				break;
			case KIND_LINK:
				blocks.push(headerOf({ name, mode: 0o777, size: 0, type: "2", linkname }));
				break;
			case KIND_FILE: {
				const body = readFileSync(path.join(tree, entry.path));
				if (body.length !== entry.size) throw new Error(`${JSON.stringify(entry.path)} changed while the payload was being written`);
				blocks.push(headerOf({ name, mode: Number.parseInt(entry.mode, 8), size: body.length, type: "0" }));
				blocks.push(body, Buffer.alloc(paddingOf(body.length)));
				break;
			}
			default:
				throw new Error(`${JSON.stringify(entry.path)}: kind ${JSON.stringify(entry.kind)} is not known`);
		}
	}
	blocks.push(Buffer.alloc(1024));
	return Buffer.concat(blocks);
}

function paddingOf(size) {
	return (512 - (size % 512)) % 512;
}

/** The first characters of `text` whose bytes fit in `most`. */
function bytesWithin(text, most) {
	if (Buffer.byteLength(text) <= most) return text;
	let taken = "";
	for (const character of text) {
		if (Buffer.byteLength(taken + character) > most) break;
		taken += character;
	}
	return taken;
}

/**
 * The header a tar holds for one entry, with its checksum. A name too long for the header goes
 * in a PAX record written before it (`paxFor`), and the header carries as much of it as fits:
 * a reader of the record takes the one before the entry.
 */
function headerOf({ name, mode, size, type, linkname = "" }) {
	const header = Buffer.alloc(512);
	const octal = (value, length) => {
		const text = Math.trunc(value).toString(8);
		if (text.length > length - 1) throw new Error(`${value} does not fit in ${length} bytes of octal`);
		return `${"0".repeat(length - 1 - text.length)}${text}\0`;
	};
	header.write(bytesWithin(name, 100), 0, "utf8");
	header.write(octal(mode, 8), 100, "latin1");
	header.write(octal(0, 8), 108, "latin1");
	header.write(octal(0, 8), 116, "latin1");
	header.write(octal(size, 12), 124, "latin1");
	header.write(octal(MTIME, 12), 136, "latin1");
	header.write("        ", 148, "latin1");
	header.write(type, 156, "latin1");
	header.write(bytesWithin(linkname, 100), 157, "utf8");
	header.write("ustar\0", 257, "latin1");
	header.write("00", 263, "latin1");
	header.write(octal(0, 8), 329, "latin1");
	header.write(octal(0, 8), 337, "latin1");
	let sum = 0;
	for (const byte of header) sum += byte;
	header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "latin1");
	return header;
}

/**
 * The PAX record a name or a link target longer than a header holds, and the entry that
 * carries it. A record is `<length> <key>=<value>\n`, its own length counted: the length is
 * worked out again until it stops growing, since its digits are part of it.
 */
function paxFor(name, target) {
	const records = [];
	if (Buffer.byteLength(name) > 100) records.push(`path=${name}`);
	if (Buffer.byteLength(target) > 100) records.push(`linkpath=${target}`);
	if (records.length === 0) return [];
	let body = "";
	for (const record of records) {
		let length = Buffer.byteLength(record) + 3;
		for (;;) {
			const total = Buffer.byteLength(record) + String(length).length + 2;
			if (total === length) break;
			length = total;
		}
		body += `${length} ${record}\n`;
	}
	const whole = Buffer.from(body, "utf8");
	return [headerOf({ name: bytesWithin(`PaxHeaders/${name}`, 100), mode: 0o644, size: whole.length, type: "x" }), whole, Buffer.alloc(paddingOf(whole.length))];
}

/**
 * Writes the manifest and the archive of a tree into `out`, and answers the id of the store
 * they make. The two names are this script's own: it writes over what an earlier build left
 * there, and refuses anything else under them.
 */
export function pack(tree, out, options = {}) {
	mkdirSync(out, { recursive: true });
	for (const name of [MANIFEST, ARCHIVE]) {
		const full = path.join(out, name);
		if (exists(full) && !lstatSync(full).isFile()) throw new Error(`${JSON.stringify(full)} is there and is no file`);
	}
	const pieceSize = options.pieceSize ?? PIECE_SIZE;
	const entries = entriesOf(tree, { pieceSize });
	const manifest = manifestOf(tree, { carries: options.carries ?? {}, pieceSize, mtime: options.mtime ?? MTIME });
	const archive = tarOf(tree, entries);
	const id = idOf(manifest);
	writeFileSync(path.join(out, MANIFEST), manifest, { mode: 0o644 });
	// gzip writes no time of its own: the same tree makes the same bytes.
	writeFileSync(path.join(out, ARCHIVE), gzipSync(archive, { level: 9 }), { mode: 0o644 });
	return { id, entries: entries.length, bytes: archive.length };
}

function exists(full) {
	try {
		lstatSync(full);
		return true;
	} catch {
		return false;
	}
}

/**
 * What this package and pi need at run time, each with the place it takes in the store's
 * `node_modules`. The needs start from the package's `peerDependencies` — what its extensions
 * import, pi among them — and follow each package's `dependencies`, every name resolved the
 * way node resolves it from the folder that asks (`resolvePackage`).
 *
 * A place is chosen the way node reads them back: looking up a name from the place of the one
 * that asks, the first place that holds that name answers. So a need is met by the first
 * occupied place on that path when it holds this very copy; otherwise the copy goes to the
 * shallowest free place below it — at the root when nothing on the path holds the name, as an
 * install hoists it. A name installed twice (`retry`, beside `proper-lockfile` and at the
 * root) is kept twice. This repository's devDependencies are not part of it: a store is what
 * runs, not what this repository tests with.
 *
 * Once every copy is placed, each need is looked up again as node would look it up in the
 * store, and the payload is refused when one of them would find another copy: a store that
 * loads another version than the one installed is worse than no store.
 */
export function dependencyClosure(root) {
	const own = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
	const entries = Object.keys(own.peerDependencies ?? {});
	if (entries.length === 0) throw new Error(`${JSON.stringify(path.join(root, "package.json"))} names no peerDependencies: a store would hold nothing to run`);
	/** The place each copy takes, and the folder it is copied from. */
	const placed = new Map();
	/** Every need met: who asks (its place, "" for this package), the name, the copy installed for it. */
	const needs = [];
	const queue = entries.map((name) => ({ name, from: root, where: "" }));
	while (queue.length > 0) {
		const { name, from, where } = queue.shift();
		const resolved = resolvePackage(from, name);
		if (resolved === undefined) throw new Error(`${JSON.stringify(name)} is needed and not installed: run \`task setup\``);
		needs.push({ where, name, resolved });
		// Deepest first, as node looks.
		const candidates = slotsFor(where, name);
		const first = candidates.findIndex((candidate) => placed.has(candidate));
		if (first >= 0 && placed.get(candidates[first]) === resolved) continue;
		// Free places are the ones node reaches before the first occupied one, but the folder of
		// a scope: node looks there from every package of the scope, so a copy put there for one
		// would be met by its siblings, which an install never does.
		const free = (first >= 0 ? candidates.slice(0, first) : candidates).filter((candidate) => !IN_A_SCOPE_FOLDER.test(candidate));
		const slot = free.at(-1);
		if (slot === undefined) {
			throw new Error(`${JSON.stringify(name)} cannot be placed for ${JSON.stringify(where || "the package")}: the first place node looks holds another copy`);
		}
		placed.set(slot, resolved);
		const manifest = JSON.parse(readFileSync(path.join(resolved, "package.json"), "utf8"));
		for (const dependency of Object.keys(manifest.dependencies ?? {})) queue.push({ name: dependency, from: resolved, where: slot });
	}
	const wrong = misplaced(placed, needs);
	if (wrong.length > 0) throw new Error(`the store would not load what is installed:\n${wrong.join("\n")}`);
	return placed;
}

/**
 * The needs a placement does not meet: for each, who asks, the name, and the copy node would
 * find in the store looking from there — the first place on its path that holds the name —
 * where another is installed.
 */
export function misplaced(placed, needs) {
	const wrong = [];
	for (const { where, name, resolved } of needs) {
		const found = slotsFor(where, name).find((candidate) => placed.has(candidate));
		if (found === undefined || placed.get(found) !== resolved) {
			wrong.push(
				`${JSON.stringify(where || "the package")} would load ${JSON.stringify(name)} from ${JSON.stringify(found === undefined ? "nowhere" : placed.get(found))}, where it is installed from ${JSON.stringify(resolved)}`,
			);
		}
	}
	return wrong;
}

/** A place in the `node_modules` of a scope's own folder (`node_modules/@scope/node_modules/…`). */
const IN_A_SCOPE_FOLDER = /(?:^|\/)node_modules\/@[^/]+\/node_modules\//;

/**
 * The places node looks a name up from, deepest first: the `node_modules` of the package that
 * asks, then the ones above it, leaving out the folders that are one already.
 */
function slotsFor(where, name) {
	const slots = [];
	let at = where;
	for (;;) {
		slots.push(`${at === "" ? "" : `${at}/`}node_modules/${name}`);
		if (at === "") return slots;
		let above = at.split("/").slice(0, -1).join("/");
		while (above !== "" && above.split("/").at(-1) === "node_modules") above = above.split("/").slice(0, -1).join("/");
		at = above;
	}
}

/** Where node finds the package `name` from the folder a package stands in. */
function resolvePackage(from, name) {
	let folder = from;
	for (;;) {
		const candidate = path.join(folder, "node_modules", name);
		if (exists(path.join(candidate, "package.json"))) return realpathSync(candidate);
		const above = path.dirname(folder);
		if (above === folder) return undefined;
		folder = above;
	}
}

/**
 * Puts the payload tree of this repository under `target`: `node`, `bin/rg`, `bin/fd` and
 * `pkg/`. The sources are named, never guessed: what a machine's PATH holds is not what a
 * binary carries.
 *
 * The tree is made beside its name and renamed onto it, so that a start never finds half a
 * payload, and a tree of an earlier build is put aside until the new one stands: this runs
 * again, and a folder that is not a payload tree is left where it is.
 */
export function assemble(target, sources) {
	const previous = `${target}.old-${process.pid}`;
	if (exists(target)) {
		if (!isPayloadTree(target)) throw new Error(`${JSON.stringify(target)} is there and is no payload tree: remove it first`);
		renameSync(target, previous);
	}
	const incoming = `${target}.incoming-${process.pid}`;
	try {
		if (exists(incoming)) throw new Error(`${JSON.stringify(incoming)} is already there`);
		mkdirSync(incoming, { recursive: false });
		fill(incoming, sources);
		if (exists(target)) throw new Error(`${JSON.stringify(target)} was put there while the payload was being written`);
		renameSync(incoming, target);
	} catch (error) {
		removeIncoming(target, incoming);
		if (exists(previous) && !exists(target)) renameSync(previous, target);
		throw error;
	}
	if (exists(previous)) removeIncoming(target, previous);
	return target;
}

/** Whether a folder is one `assemble` made: a payload tree is `node`, `bin` and `pkg`, and nothing else. */
export function isPayloadTree(folder) {
	if (!exists(folder) || !lstatSync(folder).isDirectory()) return false;
	const names = readdirSync(folder).sort(compareNames);
	return names.length === 3 && names[0] === "bin" && names[1] === "node" && names[2] === "pkg";
}

function fill(into, { packageRoot, node, rg, fd, nodeSha256 }) {
	const body = readFileSync(node);
	const sum = createHash("sha256").update(body).digest("hex");
	if (nodeSha256 !== undefined && sum !== nodeSha256) {
		throw new Error(`the Node program is ${sum}, not the ${nodeSha256} this repository pins`);
	}
	mkdirSync(path.join(into, "bin"), { recursive: true });
	writeFileSync(path.join(into, "node"), body);
	// The programs are taken by the file the kernel reaches: a devbox shell names them by a
	// link, and node's copy refuses a link to a file that is there.
	for (const [name, source] of [["bin/rg", rg], ["bin/fd", fd]]) cpSync(realpathSync(source), path.join(into, name));
	for (const name of ["node", "bin/rg", "bin/fd"]) chmodSync(path.join(into, name), 0o555);

	const pkg = path.join(into, "pkg");
	mkdirSync(pkg, { recursive: true });
	for (const name of CARRIED) cpSync(path.join(packageRoot, name), path.join(pkg, name), { recursive: true, dereference: true });

	mkdirSync(path.join(pkg, "node_modules"), { recursive: true });
	for (const [slot, from] of dependencyClosure(packageRoot)) {
		cpSync(from, path.join(pkg, slot), { recursive: true, dereference: true });
	}
}

/** Removes a folder this process made, and nothing else: the name of the guard, under the folder it was to be in. */
function removeIncoming(target, incoming) {
	if (path.dirname(incoming) !== path.dirname(target)) return;
	const name = path.basename(incoming);
	if (!name.startsWith(`${path.basename(target)}.incoming-`) && !name.startsWith(`${path.basename(target)}.old-`)) return;
	// The tree is read-only, as a store is: the right to write is given back before it goes.
	const open = (folder) => {
		try {
			chmodSync(folder, 0o700);
		} catch {
			return;
		}
		for (const item of readdirSync(folder, { withFileTypes: true })) {
			if (item.isDirectory()) open(path.join(folder, item.name));
		}
	};
	open(incoming);
	rmSync(incoming, { recursive: true, force: true });
}

/** The files of a package jiti compiles, below its root and out of its dependencies, sorted. */
function compiledSources(pkg) {
	const found = [];
	const walk = (folder) => {
		for (const item of readdirSync(folder, { withFileTypes: true })) {
			const full = path.join(folder, item.name);
			if (item.isDirectory()) {
				if (full !== path.join(pkg, "node_modules")) walk(full);
			} else if (item.isFile() && /\.[cm]?tsx?$/.test(item.name)) found.push(full);
		}
	};
	walk(pkg);
	return found.sort(compareNames);
}

/**
 * The table of transforms a store carries (`bin/pi-store`): for every source of the package jiti
 * compiles, in every shape of request the run of pi asked for, jiti's own transform made without
 * a file name, keyed by the sha256 of the source and that shape. What pi asked for is the oracle:
 * each recorded transform must be the one made here, or the table is refused.
 */
export function transformTable(pkg, recorded) {
	if (recorded.length === 0) throw new Error("the run of pi asked for no transform: the table would hold nothing it loads");
	const shapes = [...new Set(recorded.map(({ key }) => key.slice(key.indexOf(" ") + 1)))].sort(compareNames);
	const fromPi = createRequire(path.join(pkg, "node_modules", "@earendil-works", "pi-coding-agent", "package.json"));
	const jiti = fromPi("jiti").createJiti(path.join(pkg, "package.json"), { fsCache: false, moduleCache: false });
	const transforms = {};
	for (const file of compiledSources(pkg)) {
		const source = readFileSync(file, "utf8");
		const digest = createHash("sha256").update(source).digest("hex");
		for (const shape of shapes) transforms[`${digest} ${shape}`] = jiti.transform({ ...JSON.parse(shape), source });
	}
	for (const { file, key, code } of recorded) {
		if (transforms[key] !== code) throw new Error(`the transform pi asked for ${JSON.stringify(file)} is not the one made here: the table would not be what pi loads`);
	}
	return Object.fromEntries(Object.keys(transforms).sort(compareNames).map((key) => [key, transforms[key]]));
}

/** Starts the pi of a tree through its launcher, over RPC, and gives what it answered to `get_commands`. */
function startTree(tree, scratch) {
	const pkg = path.join(tree, "pkg");
	const run = spawnSync(path.join(tree, "node"), [path.join(pkg, "bin", "pi-store"), "-e", pkg, "--mode", "rpc", "--no-session"], {
		cwd: scratch,
		env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: scratch, PI_CODING_AGENT_DIR: path.join(scratch, "agent"), PI_OFFLINE: "1", JITI_FS_CACHE: "0", NODE_DISABLE_COMPILE_CACHE: "1" },
		input: `${JSON.stringify({ id: "payload", type: "get_commands" })}\n`,
		encoding: "utf8",
		timeout: 120_000,
		killSignal: "SIGKILL",
		maxBuffer: 64 << 20,
	});
	const answer = (run.stdout ?? "")
		.split("\n")
		.map((line) => {
			try {
				return JSON.parse(line);
			} catch {
				return undefined;
			}
		})
		.find((record) => record?.id === "payload" && record.type === "response");
	const commands = answer?.success === true && Array.isArray(answer.data?.commands) ? answer.data.commands.map((command) => command.name) : undefined;
	if (commands === undefined || !commands.includes("permissions")) {
		throw new Error(`the pi of ${JSON.stringify(tree)} did not come up with this package loaded (status ${run.status ?? run.signal}): ${(run.stderr ?? "").slice(-2000)}`);
	}
	return commands;
}

/**
 * Writes the table of transforms of a tree: pi is started once with the launcher told to record
 * what its loader asks for, the table is made from that, and pi is started again on the table
 * alone, where a source of the package it does not hold stops pi.
 */
export function writeTransforms(tree) {
	const table = path.join(tree, TRANSFORMS);
	const scratch = mkdtempSync(path.join(os.tmpdir(), "pi-claw-transforms-"));
	try {
		const record = path.join(scratch, "record.jsonl");
		writeFileSync(table, `${JSON.stringify({ format: 1, recordTo: record })}\n`);
		startTree(tree, scratch);
		const recorded = existsSync(record) ? readFileSync(record, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line)) : [];
		const transforms = transformTable(path.join(tree, "pkg"), recorded);
		writeFileSync(table, `${JSON.stringify({ format: 1, transforms })}\n`);
		startTree(tree, scratch);
		return { recorded: recorded.length, transforms: Object.keys(transforms).length };
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

/**
 * What the manifest says the payload carries: the pi this repository pins, this package, the
 * Node build and the two search programs — each read off what it is, never typed twice.
 */
export function carriesOf(packageRoot, { node, rg, fd }) {
	const manifest = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8"));
	const pi = manifest.devDependencies?.["@earendil-works/pi-coding-agent"];
	if (typeof pi !== "string") throw new Error(`${JSON.stringify(path.join(packageRoot, "package.json"))} does not pin pi`);
	return { node, pi, package: `${manifest.name}-${manifest.version}`, rg: versionOf(rg), fd: versionOf(fd) };
}

/** The version a program answers about itself, on the first line it prints. */
function versionOf(program) {
	const out = execFileSync(program, ["--version"], { encoding: "utf8", timeout: 30_000 });
	const version = out
		.split("\n")[0]
		.trim()
		.split(/\s+/)
		.find((word) => /^v?\d+(\.\d+)+$/.test(word));
	if (version === undefined) throw new Error(`${JSON.stringify(program)} answers no version: ${JSON.stringify(out.slice(0, 80))}`);
	return version.replace(/^v/, "");
}

function usage() {
	return [
		"usage:",
		"  payload.mjs build <tree> <out dir> --package <repository> --node <program> [--node-version <v>] [--node-sha256 <hex>] --rg <program> --fd <program>",
		"  payload.mjs pack <tree> <out dir> [--piece-size <bytes>] [--mtime <seconds>] [--carry <key=value>]...",
		"  payload.mjs manifest <tree> [--piece-size <bytes>] [--mtime <seconds>] [--carry <key=value>]... [--out <file>]",
	].join("\n");
}

function main(argv) {
	const [word, ...rest] = argv;
	const options = { pieceSize: PIECE_SIZE, mtime: MTIME, carries: {} };
	const positional = [];
	for (let at = 0; at < rest.length; at++) {
		const argument = rest[at];
		if (!argument.startsWith("--")) {
			positional.push(argument);
			continue;
		}
		const equals = argument.indexOf("=");
		const name = equals < 0 ? argument.slice(2) : argument.slice(2, equals);
		const value = equals < 0 ? rest[++at] : argument.slice(equals + 1);
		if (value === undefined) fail(`--${name} takes a value\n${usage()}`);
		switch (name) {
			case "piece-size":
				options.pieceSize = Number(value);
				break;
			case "mtime":
				options.mtime = Number(value);
				break;
			case "carry": {
				const cut = value.indexOf("=");
				if (cut <= 0) fail(`--carry takes key=value, not ${JSON.stringify(value)}`);
				options.carries[value.slice(0, cut)] = value.slice(cut + 1);
				break;
			}
			case "out":
				options.out = value;
				break;
			case "package":
				options.packageRoot = value;
				break;
			case "node":
				options.node = value;
				break;
			case "node-sha256":
				options.nodeSha256 = value;
				break;
			case "node-version":
				options.nodeVersion = value;
				break;
			case "rg":
				options.rg = value;
				break;
			case "fd":
				options.fd = value;
				break;
			default:
				fail(`${JSON.stringify(argument)} is not known\n${usage()}`);
		}
	}
	switch (word) {
		case "assemble": {
			if (positional.length !== 1) fail(`assemble takes one tree\n${usage()}`);
			for (const required of ["packageRoot", "node", "rg", "fd"]) {
				if (options[required] === undefined) fail(`assemble needs --${required === "packageRoot" ? "package" : required}\n${usage()}`);
			}
			process.stdout.write(`${assemble(path.resolve(positional[0]), options)}\n`);
			return 0;
		}
		case "build": {
			// One word for the whole payload: the tree, and the manifest of what it carries.
			if (positional.length !== 2) fail(`build takes a tree and a folder\n${usage()}`);
			for (const required of ["packageRoot", "node", "rg", "fd"]) {
				if (options[required] === undefined) fail(`build needs --${required === "packageRoot" ? "package" : required}\n${usage()}`);
			}
			const tree = path.resolve(positional[0]);
			assemble(tree, options);
			const { recorded, transforms } = writeTransforms(tree);
			process.stdout.write(`${recorded} transforms asked by pi, ${transforms} in the table\n`);
			const carries = carriesOf(options.packageRoot, { node: options.nodeVersion ?? "unknown", rg: options.rg, fd: options.fd });
			const { id, entries, bytes } = pack(tree, path.resolve(positional[1]), { ...options, carries });
			process.stdout.write(`id ${id}\n${entries} entries, ${bytes} bytes of tar\n${JSON.stringify(carries)}\n`);
			return 0;
		}
		case "pack": {
			if (positional.length !== 2) fail(`pack takes a tree and a folder\n${usage()}`);
			const { id, entries, bytes } = pack(path.resolve(positional[0]), path.resolve(positional[1]), options);
			process.stdout.write(`id ${id}\n${entries} entries, ${bytes} bytes of tar\n`);
			return 0;
		}
		case "manifest": {
			if (positional.length !== 1) fail(`manifest takes one tree\n${usage()}`);
			const text = manifestOf(path.resolve(positional[0]), options);
			if (options.out === undefined) process.stdout.write(text);
			else writeFileSync(options.out, text, 0o644);
			return 0;
		}
		default:
			fail(usage());
	}
}

function fail(message) {
	process.stderr.write(`payload: ${message}\n`);
	process.exit(2);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
	process.exit(main(process.argv.slice(2)));
}
