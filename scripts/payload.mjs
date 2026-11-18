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

import { chmodSync, cpSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

/** The time every entry of a store is given: 2000-01-01T00:00:00Z. */
export const MTIME = 946684800;

/** The size of the pieces a file is hashed in: four megabytes. */
export const PIECE_SIZE = 4 << 20;

/** What of this package a store holds, besides its dependencies. */
export const CARRIED = ["extensions", "agents", "skills", "prompts", "config", "package.json", "bin/pi"];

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
 * they make. A manifest or an archive already there is refused: what this writes is a
 * decision, and two of them under one name are one too many.
 */
export function pack(tree, out, options = {}) {
	mkdirSync(out, { recursive: true });
	for (const name of [MANIFEST, ARCHIVE]) {
		if (exists(path.join(out, name))) throw new Error(`${JSON.stringify(path.join(out, name))} is already there`);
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
 * The packages pi needs at run time, by name, with the folder each was installed in: its own
 * dependencies and theirs, resolved the way node resolves a name (the `node_modules` of the
 * package that asks, then the ones above it). This repository's devDependencies are not part
 * of it: a store is what pi runs, not what this repository tests with.
 */
export function dependencyClosure(root, entry = "@earendil-works/pi-coding-agent") {
	const found = new Map();
	const queue = [{ name: entry, from: root }];
	while (queue.length > 0) {
		const { name, from } = queue.shift();
		const resolved = resolvePackage(from, name);
		if (resolved === undefined) throw new Error(`pi needs ${JSON.stringify(name)}, which is not installed: run \`task setup\``);
		const known = found.get(name);
		if (known !== undefined) {
			if (known !== resolved) throw new Error(`${JSON.stringify(name)} is installed twice, in ${JSON.stringify(known)} and ${JSON.stringify(resolved)}: a store holds one of it`);
			continue;
		}
		found.set(name, resolved);
		const manifest = JSON.parse(readFileSync(path.join(resolved, "package.json"), "utf8"));
		for (const dependency of Object.keys(manifest.dependencies ?? {})) queue.push({ name: dependency, from: resolved });
	}
	return found;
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
 * binary carries. The tree is made beside its name and renamed onto it, so that a start never
 * finds half a payload.
 */
export function assemble(target, sources) {
	if (exists(target)) throw new Error(`${JSON.stringify(target)} is already there: remove it first`);
	const incoming = `${target}.incoming-${process.pid}`;
	if (exists(incoming)) throw new Error(`${JSON.stringify(incoming)} is already there`);
	mkdirSync(incoming, { recursive: false });
	try {
		fill(incoming, sources);
	} catch (error) {
		removeIncoming(target, incoming);
		throw error;
	}
	if (exists(target)) {
		removeIncoming(target, incoming);
		throw new Error(`${JSON.stringify(target)} was put there while the payload was being written`);
	}
	renameSync(incoming, target);
	return target;
}

function fill(into, { packageRoot, node, rg, fd, nodeSha256 }) {
	const body = readFileSync(node);
	const sum = createHash("sha256").update(body).digest("hex");
	if (nodeSha256 !== undefined && sum !== nodeSha256) {
		throw new Error(`the Node program is ${sum}, not the ${nodeSha256} this repository pins`);
	}
	mkdirSync(path.join(into, "bin"), { recursive: true });
	writeFileSync(path.join(into, "node"), body);
	cpSync(rg, path.join(into, "bin", "rg"), { dereference: true });
	cpSync(fd, path.join(into, "bin", "fd"), { dereference: true });
	for (const name of ["node", "bin/rg", "bin/fd"]) chmodSync(path.join(into, name), 0o555);

	const pkg = path.join(into, "pkg");
	mkdirSync(pkg, { recursive: true });
	for (const name of CARRIED) cpSync(path.join(packageRoot, name), path.join(pkg, name), { recursive: true, dereference: true });

	const modules = path.join(pkg, "node_modules");
	mkdirSync(modules, { recursive: true });
	for (const [name, from] of dependencyClosure(packageRoot)) {
		cpSync(from, path.join(modules, name), { recursive: true, dereference: true });
	}
}

/** Removes a folder this process made, and nothing else: the name of the guard, under the folder it was to be in. */
function removeIncoming(target, incoming) {
	if (path.dirname(incoming) !== path.dirname(target)) return;
	if (!path.basename(incoming).startsWith(`${path.basename(target)}.incoming-`)) return;
	rmSync(incoming, { recursive: true, force: true });
}

function usage() {
	return [
		"usage:",
		"  payload.mjs assemble <tree> --package <repository> --node <program> [--node-sha256 <hex>] --rg <program> --fd <program>",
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
