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
 * A store holds `node`, `bin/rg`, `bin/fd` and `pkg/`, files and folders only; the manifest lists
 * exactly those and no manifest of its own, since each store's copy is written by the start that
 * extracted it, from the one this binary embeds.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { interpreterOf } from "./elf.mjs";

/** The time every entry of a store is given: 2000-01-01T00:00:00Z. */
export const MTIME = 946684800;

/** The latest time the header of a tar holds: eleven octal digits of seconds. */
const LATEST_MTIME = 0o77777777777;

/** The size of the pieces a file is hashed in: four megabytes. */
export const PIECE_SIZE = 4 << 20;

/** What of this package a store holds, besides its dependencies. */
export const CARRIED = ["supervisor/native-tasks.ts", "supervisor/task-cli.ts", "supervisor/checkpoints.ts", "supervisor/task-orders.ts", "supervisor/task-port.ts", "supervisor/task-publication.ts", "supervisor/task-service.ts", "supervisor/task-review-policy.ts", "supervisor/task-worker.ts", "supervisor/task-workspace-store.ts", "supervisor/catalog-service.ts", "supervisor/semantic-catalog.ts", "supervisor/language-service.ts", "supervisor/lsp-client.ts", "supervisor/public-start.ts", "supervisor/product-models.ts", "supervisor/live-models.ts", "supervisor/session-catalog.ts", "supervisor/session-model-store.ts", "supervisor/session-models.ts", "supervisor/stored-model-auth.ts", "supervisor/native-session.ts", "supervisor/session-controller.ts", "supervisor/cli-start.ts", "supervisor/headless-result.ts","supervisor/owned-model-channel.ts", "supervisor/worker-config.ts", "supervisor/model-channel.ts", "supervisor/budget-cli.ts", "supervisor/provider-monitor.ts", "supervisor/provider-budget.ts", "supervisor/provider-balance.ts", "supervisor/provider-accounting.ts", "supervisor/provider-usage.ts", "supervisor/provider-process.ts", "supervisor/provider-host.mjs", "supervisor/provider-events.mjs", "bin/broker-provider.mjs", "extensions", "agents", "skills", "prompts", "config", "gui", "package.json", "bin/pi", "bin/pi-store", "bin/session-storage.mjs", "bin/desktop-store.mjs", "bin/remote-session-storage.mjs", "bin/session-patch.mjs", "bin/session-patches.json", "bin/session-recover.mjs"];

/**
 * What of `CARRIED` a store leaves out: the agents that ask for MCP servers. A store carries no
 * MCP server (Playwright's is a devDependency of this repository, outside the closure), so such
 * an agent would start without the tools it is written for.
 */
export const NOT_CARRIED = ["agents/browser.md"];

/** The table of transforms a store carries, beside the launcher the carrier starts (`bin/pi-store`). */
export const TRANSFORMS = "pkg/bin/transforms.json";

/** The launcher the carrier starts, which stops without the table beside it. */
const STORE_LAUNCHER = "pkg/bin/pi-store";

const PI_PACKAGE = "@earendil-works/pi-coding-agent";

const KIND_FILE = "file";
const KIND_DIR = "dir";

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

/** A time the carrier reads and a tar header holds, or an error that says what it is not. */
function checkedTime(mtime) {
	if (!Number.isSafeInteger(mtime) || mtime < 0 || mtime > LATEST_MTIME) {
		throw new Error(`the time of the entries is a whole number of seconds from 0 to ${LATEST_MTIME}, not ${shownNumber(mtime)}`);
	}
	return mtime;
}

/** A size of piece the carrier reads, or an error that says what it is not. */
function checkedPieceSize(pieceSize) {
	if (!Number.isSafeInteger(pieceSize) || pieceSize < 1) throw new Error(`a piece is a whole number of bytes, at least one, not ${shownNumber(pieceSize)}`);
	return pieceSize;
}

function shownNumber(value) {
	return typeof value === "number" ? String(value) : JSON.stringify(value);
}

/** The sha256 of each piece of a body, the last piece short; a file of no byte has one piece, of nothing. */
export function piecesOf(body, pieceSize) {
	checkedPieceSize(pieceSize);
	const pieces = [];
	for (let at = 0; at < body.length; at += pieceSize) {
		pieces.push(createHash("sha256").update(body.subarray(at, at + pieceSize)).digest("hex"));
	}
	if (pieces.length === 0) pieces.push(createHash("sha256").digest("hex"));
	return pieces;
}

/**
 * Why the table of transforms a tree carries is refused, or "": the launcher of a store answers
 * jiti from it and records nowhere, so the table is `{format: 1, transforms}` with a text for
 * each key, and nothing else. A table left recording by a build that failed is one of these.
 */
function badTable(body) {
	let table;
	try {
		table = JSON.parse(body.toString("utf8"));
	} catch (error) {
		return `it is no JSON (${error.message.slice(0, 80)})`;
	}
	const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
	if (!isRecord(table)) return "it is no object";
	const keys = Object.keys(table).sort(compareNames);
	if (keys.length !== 2 || keys[0] !== "format" || keys[1] !== "transforms") return `it holds ${JSON.stringify(keys)}, where a table holds "format" and "transforms" alone`;
	if (table.format !== 1) return `its format is ${JSON.stringify(table.format)}, not 1`;
	if (!isRecord(table.transforms)) return "its transforms are no object";
	const notText = Object.keys(table.transforms).find((key) => typeof table.transforms[key] !== "string");
	if (notText !== undefined) return `the transform of ${JSON.stringify(notText.slice(0, 80))} is no text`;
	return "";
}

/** The entry a file or a folder of `tree` gets in the manifest. */
function entryOf(tree, name, pieceSize) {
	const full = path.join(tree, name);
	const info = lstatSync(full);
	if (info.isDirectory()) return { path: name, kind: KIND_DIR, mode: "0555" };
	// assemble copies what a link leads to, and a link whose text stays in the store may still
	// lead out of it through another one: a store has none.
	if (info.isSymbolicLink()) throw new Error(`the link ${JSON.stringify(name)} is refused: a payload holds files and folders only`);
	if (!info.isFile()) throw new Error(`${JSON.stringify(name)} is neither a file nor a folder`);
	const body = readFileSync(full);
	if (name === TRANSFORMS) {
		const problem = badTable(body);
		if (problem !== "") throw new Error(`${JSON.stringify(TRANSFORMS)} is no table of transforms: ${problem}`);
	}
	const mode = info.mode & 0o111 ? "0555" : "0444";
	return { path: name, kind: KIND_FILE, mode, size: body.length, pieces: piecesOf(body, pieceSize) };
}

/** Reads a name of a folder's listing as UTF-8, the bytes it is made of, and nothing near them. */
const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * Every entry of `tree`, sorted by path. A folder is listed by the bytes of its names: a name
 * that is no valid UTF-8 is refused, since its text would name another file or none, and the
 * manifest and the carrier read names as text.
 */
export function entriesOf(tree, { pieceSize = PIECE_SIZE } = {}) {
	checkedPieceSize(pieceSize);
	const names = [];
	const walk = (relative) => {
		for (const item of readdirSync(path.join(tree, relative), { encoding: "buffer", withFileTypes: true })) {
			let text;
			try {
				text = UTF8.decode(item.name);
			} catch {
				const bytes = [...item.name].map((byte) => byte.toString(16).padStart(2, "0")).join(" ");
				throw new Error(`the tree holds a name that is no valid UTF-8: in ${JSON.stringify(relative === "" ? "." : relative)}, the name of bytes ${bytes}`);
			}
			const name = relative === "" ? text : `${relative}/${text}`;
			const problem = badName(name);
			if (problem !== "") throw new Error(`the tree holds the name ${JSON.stringify(name)}, which is ${problem}`);
			if (name === MANIFEST) throw new Error(`the tree holds ${JSON.stringify(MANIFEST)} at its root: that is the name of the manifest a store keeps beside its entries`);
			names.push(name);
			if (item.isDirectory()) walk(name);
		}
	};
	walk("");
	// The listing of a folder comes sorted by name (the sort of readdir), and the walk keeps
	// that order: the manifest is written in it, and a test holds it.
	const entries = names.map((name) => entryOf(tree, name, pieceSize));
	if (names.includes(STORE_LAUNCHER) && !names.includes(TRANSFORMS)) {
		throw new Error(`the tree carries ${JSON.stringify(STORE_LAUNCHER)} without ${JSON.stringify(TRANSFORMS)}: that launcher stops at every start without its table`);
	}
	return entries;
}

function compareNames(left, right) {
	return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * The bytes of `MANIFEST.json` for the entries of a tree: one entry a line so that two
 * manifests are compared by eye, and the same bytes for the same tree on any machine.
 */
function manifestText(entries, { carries = {}, pieceSize = PIECE_SIZE, mtime = MTIME } = {}) {
	checkedPieceSize(pieceSize);
	checkedTime(mtime);
	const carried = Object.keys(carries)
		.sort(compareNames)
		.map((key) => `${JSON.stringify(key)}:${JSON.stringify(String(carries[key]))}`)
		.join(",");
	const lines = entries.map((entry) => JSON.stringify(entry));
	return `{"format":1,"mtime":${mtime},"pieceSize":${pieceSize},"carries":{${carried}},"entries":[\n${lines.join(",\n")}\n]}\n`;
}

/** The bytes of `MANIFEST.json` for a tree. */
export function manifestOf(tree, { carries = {}, pieceSize = PIECE_SIZE, mtime = MTIME } = {}) {
	return manifestText(entriesOf(tree, { pieceSize }), { carries, pieceSize, mtime });
}

/** The id of a store: the sha256 of the bytes of its manifest. */
export function idOf(manifest) {
	return createHash("sha256").update(manifest).digest("hex");
}

/**
 * The bytes of a tar of `tree` holding the entries of the manifest, and nothing else: sorted,
 * of one time, owned by nobody, so that two builds of one tree make one file. Each file is read
 * once, and the bytes written are held to the pieces the manifest lists for it: an archive that
 * a start would refuse is not written.
 */
export function tarOf(tree, entries, { mtime = MTIME, pieceSize = PIECE_SIZE } = {}) {
	checkedTime(mtime);
	const blocks = [];
	for (const entry of entries) {
		// A path of the npm tree goes past what a header holds: the record that carries the
		// whole of it comes first, and the header holds as much of it as fits.
		const name = entry.kind === KIND_DIR ? `${entry.path}/` : entry.path;
		blocks.push(...paxFor(name, mtime));
		switch (entry.kind) {
			case KIND_DIR:
				blocks.push(headerOf({ name, mode: 0o555, size: 0, type: "5", mtime }));
				break;
			case KIND_FILE: {
				const body = readFileSync(path.join(tree, entry.path));
				const pieces = piecesOf(body, pieceSize);
				if (body.length !== entry.size || pieces.length !== entry.pieces.length || pieces.some((piece, at) => piece !== entry.pieces[at])) {
					throw new Error(`${JSON.stringify(entry.path)} is not the file the manifest lists: it changed while the payload was being written`);
				}
				blocks.push(headerOf({ name, mode: Number.parseInt(entry.mode, 8), size: body.length, type: "0", mtime }));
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
function headerOf({ name, mode, size, type, mtime }) {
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
	header.write(octal(mtime, 12), 136, "latin1");
	header.write("        ", 148, "latin1");
	header.write(type, 156, "latin1");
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
 * The PAX record of a name longer than a header holds, and the entry that carries it. A record
 * is `<length> <key>=<value>\n`, its own length counted: the length is worked out again until
 * it stops growing, since its digits are part of it.
 */
function paxFor(name, mtime) {
	if (Buffer.byteLength(name) <= 100) return [];
	const record = `path=${name}`;
	let length = Buffer.byteLength(record) + 3;
	for (;;) {
		const total = Buffer.byteLength(record) + String(length).length + 2;
		if (total === length) break;
		length = total;
	}
	const whole = Buffer.from(`${length} ${record}\n`, "utf8");
	return [headerOf({ name: bytesWithin(`PaxHeaders/${name}`, 100), mode: 0o644, size: whole.length, type: "x", mtime }), whole, Buffer.alloc(paddingOf(whole.length))];
}

/**
 * Writes `body` under a name of its own beside `file`, then renames it onto `file`: what stood
 * under that name, a hard link included, is replaced and never written through.
 */
function writeBeside(file, body) {
	const beside = `${file}.${process.pid}-${randomBytes(6).toString("hex")}.incoming`;
	writeFileSync(beside, body, { mode: 0o644, flag: "wx" });
	try {
		renameSync(beside, file);
	} catch (error) {
		unlinkSync(beside);
		throw error;
	}
}

/**
 * Writes the manifest and the archive of a tree into `out`, and answers the id of the store
 * they make. The tree is walked once: the manifest lists what that walk found, and the archive
 * is written from it. The two names are this script's own: it writes over what an earlier build
 * left there, and refuses anything else under them.
 */
export function pack(tree, out, options = {}) {
	const pieceSize = checkedPieceSize(options.pieceSize ?? PIECE_SIZE);
	const mtime = checkedTime(options.mtime ?? MTIME);
	mkdirSync(out, { recursive: true });
	for (const name of [MANIFEST, ARCHIVE]) {
		const full = path.join(out, name);
		if (exists(full) && !lstatSync(full).isFile()) throw new Error(`${JSON.stringify(full)} is there and is no file`);
	}
	const entries = entriesOf(tree, { pieceSize });
	const manifest = manifestText(entries, { carries: options.carries ?? {}, pieceSize, mtime });
	const archive = tarOf(tree, entries, { mtime, pieceSize });
	const id = idOf(manifest);
	writeBeside(path.join(out, MANIFEST), manifest);
	// gzip writes no time of its own: the same tree makes the same bytes.
	writeBeside(path.join(out, ARCHIVE), gzipSync(archive, { level: 9 }));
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
 * again, and a folder that is not a payload tree is left where it is. Both folders beside the
 * target are made by this call under names no folder had (`mkdtempSync`): what stood beside the
 * target before, whatever its name, is never one of them, and so never removed.
 */
export function assemble(target, sources) {
	let aside;
	if (exists(target)) {
		if (!isPayloadTree(target)) throw new Error(`${JSON.stringify(target)} is there and is no payload tree: remove it first`);
		aside = mkdtempSync(`${target}.old-`);
		renameSync(target, path.join(aside, "tree"));
	}
	let incoming;
	try {
		incoming = mkdtempSync(`${target}.incoming-`);
		fill(incoming, sources);
		if (exists(target)) throw new Error(`${JSON.stringify(target)} was put there while the payload was being written`);
		renameSync(incoming, target);
	} catch (error) {
		if (incoming !== undefined && exists(incoming)) removeMade(target, incoming);
		if (aside !== undefined && !exists(target)) {
			renameSync(path.join(aside, "tree"), target);
			rmdirSync(aside);
		}
		throw error;
	}
	if (aside !== undefined) removeMade(target, aside);
	return target;
}

/**
 * Whether a folder is one `assemble` made: `node` a file, `bin` a folder of the two search
 * programs, `pkg` a folder that holds the package's manifest and its `node_modules`, and nothing
 * else at its top; none of these a link. Such a folder is put aside and removed by the next build.
 */
export function isPayloadTree(folder) {
	const kind = (relative) => {
		const info = lstatSync(path.join(folder, relative), { throwIfNoEntry: false });
		return info === undefined ? "none" : info.isDirectory() ? "folder" : info.isFile() ? "file" : "other";
	};
	const holds = (relative, names) => {
		const listed = readdirSync(path.join(folder, relative)).sort(compareNames);
		return listed.length === names.length && listed.every((name, at) => name === names[at]);
	};
	if (kind("") !== "folder") return false;
	const roots = kind("libexec") === "folder" ? ["bin", "libexec", "node", "pkg"] : ["bin", "node", "pkg"];
	if (!holds("", roots)) return false;
	const nativeNames = ["session-init"];
 if (kind("libexec/transcript-client") === "file") nativeNames.push("transcript-client");
 if (kind("libexec/session-controller") === "file") nativeNames.unshift("session-controller");
	if (roots.includes("libexec") && (!holds("libexec", nativeNames) || kind("libexec/session-init") !== "file")) return false;
	if (kind("node") !== "file" || kind("bin") !== "folder" || kind("pkg") !== "folder") return false;
	if (!holds("bin", ["fd", "rg"]) || kind("bin/fd") !== "file" || kind("bin/rg") !== "file") return false;
	return kind("pkg/package.json") === "file" && kind("pkg/node_modules") === "folder";
}

/**
 * Fills a tree. A package of the closure is copied without the `node_modules` it was installed
 * with: what it keeps there is placed by the closure where it belongs, and a copy the closure did
 * not place would be met by node before the one it did (`misplaced` reads the places, not the
 * disk).
 */
function fill(into, { packageRoot, node, rg, fd, nodeSha256, sessionInit, transcriptClient, sessionController }) {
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

	if (sessionInit !== undefined) {
		// This build-time check is not runtime qualification. The production task
		// compiles our static Go bootstrap; execution still requires sealed bytes.
		mkdirSync(path.join(into, "libexec"));
		const native = path.join(into, "libexec/session-init");
		cpSync(realpathSync(sessionInit), native);
		if (interpreterOf(native) !== undefined) throw new Error("session init must be a static ELF program");
		chmodSync(native, 0o555);
	}

 if (transcriptClient !== undefined) {
  if (sessionInit === undefined) throw new Error("transcript client requires transport init");
  const transport = path.join(into, "libexec/transcript-client");
  cpSync(realpathSync(transcriptClient), transport);
  if (interpreterOf(transport) !== undefined) throw new Error("transcript client must be a static ELF program");
  chmodSync(transport, 0o555);
 }

 if (sessionController !== undefined) {
  if (sessionInit === undefined || transcriptClient === undefined) throw new Error("session controller requires init and transcript client");
  const controller = path.join(into,"libexec/session-controller");
  cpSync(realpathSync(sessionController),controller);
  if (interpreterOf(controller) !== undefined) throw new Error("session controller must be a static ELF program");
  chmodSync(controller,0o555);
 }

	const pkg = path.join(into, "pkg");
	mkdirSync(pkg, { recursive: true });
	const leftOut = new Set(NOT_CARRIED.map((name) => path.join(packageRoot, name)));
	for (const name of CARRIED) {
		cpSync(path.join(packageRoot, name), path.join(pkg, name), { recursive: true, dereference: true, filter: (source) => !leftOut.has(source) });
	}

	mkdirSync(path.join(pkg, "node_modules"), { recursive: true });
	for (const [slot, from] of dependencyClosure(packageRoot)) {
		const installedWith = path.join(from, "node_modules");
		cpSync(from, path.join(pkg, slot), { recursive: true, dereference: true, filter: (source) => source !== installedWith });
	}
}

/** Removes a folder this process made, and nothing else: the name of the guard, under the folder it was to be in. */
function removeMade(target, made) {
	if (path.dirname(made) !== path.dirname(target)) return;
	const name = path.basename(made);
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
	open(made);
	rmSync(made, { recursive: true, force: true });
}

/** The files of a package jiti compiles, below its root and out of its dependencies, sorted. */
function compiledSources(pkg) {
	const found = [];
	const walk = (folder) => {
		for (const item of readdirSync(folder, { withFileTypes: true })) {
			const full = path.join(folder, item.name);
			if (item.isDirectory()) {
				if (full !== path.join(pkg, "node_modules") && full !== path.join(pkg, "gui")) walk(full);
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

/**
 * Starts the pi of a tree through its launcher, over RPC, and gives what it answered to
 * `get_commands`. What a run printed counts only once it has ended by itself with 0: a pi that
 * answered, then failed, was ended by a signal, or left its output held past its time, made no
 * table a store can be sealed with.
 */
function startTree(tree, scratch, timeout) {
	const pkg = path.join(tree, "pkg");
	const provider = fileURLToPath(new URL("../test/fixtures/fake-provider.ts", import.meta.url));
	const script = path.join(scratch, "script.json");
	writeFileSync(script, JSON.stringify({ lead: [] }));
	const run = spawnSync(path.join(tree, "node"), [path.join(pkg, "bin", "pi-store"), "-e", pkg, "-e", provider, "--model", "fake/main", "--mode", "rpc", "--no-session", "--no-mcp"], {
		cwd: scratch,
		env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: scratch, TMPDIR: scratch, LANG: "C.UTF-8", XDG_DATA_HOME: scratch, SEPIA_FAKE_SCRIPT: script, PI_CODING_AGENT_DIR: path.join(scratch, "agent"), PI_OFFLINE: "1", JITI_FS_CACHE: "0", NODE_DISABLE_COMPILE_CACHE: "1" },
		input: `${JSON.stringify({ id: "payload", type: "get_commands" })}\n`,
		encoding: "utf8",
		timeout,
		killSignal: "SIGKILL",
		maxBuffer: 64 << 20,
	});
	const said = (run.stderr ?? "").slice(-2000).trim();
	const failed =
		run.error !== undefined
			? run.error.code === "ETIMEDOUT"
				? `did not end within ${timeout / 1000} s`
				: `failed (${run.error.message})`
			: run.signal !== null
				? `was ended by ${run.signal}`
				: run.status !== 0
					? `ended with status ${run.status}`
					: "";
	if (failed !== "") throw new Error(`the pi of ${JSON.stringify(tree)} ${failed}${said === "" ? "" : `: ${said}`}`);
	const answer = run.stdout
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
		throw new Error(`the pi of ${JSON.stringify(tree)} did not come up with this package loaded: ${said}`);
	}
	return commands;
}

/**
 * What the import check of the GUI runs: a hook of node's that refuses every resolution, by
 * import or by require, of a module outside the tree (a name found in a `node_modules` above
 * it, a relative path above it, a link of the tree that leads out of it), then the server,
 * imported. node resolves a module to the path the kernel reaches, links followed, and every
 * static import before it runs any module: a module outside the tree never runs. The tree is
 * named the same way, since the build may reach it through a link. A builtin and a file of the
 * tree are all the graph may resolve to: no `data:` module either.
 */
function guiImportCheck(tree) {
	return `import { realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import { sep } from "node:path";
import { fileURLToPath } from "node:url";
const tree = realpathSync(${JSON.stringify(tree)});
registerHooks({
	resolve(specifier, context, nextResolve) {
		const resolved = nextResolve(specifier, context);
		if (resolved.url.startsWith("node:")) return resolved;
		const file = resolved.url.startsWith("file:") ? fileURLToPath(resolved.url) : undefined;
		if (file === undefined || !file.startsWith(tree + sep)) throw new Error(\`\${JSON.stringify(context.parentURL)} asks for \${JSON.stringify(specifier)}, which leads out of the tree, to \${JSON.stringify(file ?? resolved.url)}: the GUI runs from a store, which holds the tree alone\`);
		return resolved;
	},
});
await import(${JSON.stringify(pathToFileURL(path.join(tree, "pkg/gui/server.ts")).href)});
`;
}

/** Imports the GUI with the assembled runtime, without starting a listener or pi. */
export function checkGui(tree, scratch, timeout = 120_000) {
	// The GUI runs under plain Node, outside jiti's table. Importing starts no listener and no pi,
	// and checks native TypeScript and that every module of its graph is a builtin or a file of
	// the tree (`guiImportCheck`).
	const gui = spawnSync(path.join(tree, "node"), ["--input-type=module", "-e", guiImportCheck(tree)], {
		cwd: scratch, env: { PATH: "/usr/bin:/bin", HOME: scratch, TMPDIR: scratch, LANG: "C.UTF-8", PI_OFFLINE: "1", XDG_DATA_HOME: scratch },
		encoding: "utf8", timeout, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "pipe"],
	});
	if (gui.error || gui.status !== 0) throw new Error(`the GUI cannot be imported by the assembled Node: ${gui.error?.message ?? gui.stderr}`);
}

/**
 * Writes the table of transforms of a tree: pi is started once with the launcher told to record
 * what its loader asks for, the table is made from that, and pi is started again on the table
 * alone, where a source of the package it does not hold stops pi. When a step fails, the table
 * this wrote goes with it: what is left under that name is no table pi came up on.
 */
export function writeTransforms(tree, { timeout = 120_000 } = {}) {
	const table = path.join(tree, TRANSFORMS);
	const scratch = mkdtempSync(path.join(os.tmpdir(), "sepia-transforms-"));
	let written = false;
	try {
		checkGui(tree, scratch, timeout);
		const record = path.join(scratch, "record.jsonl");
		writeBeside(table, `${JSON.stringify({ format: 1, recordTo: record })}\n`);
		written = true;
		startTree(tree, scratch, timeout);
		const recorded = existsSync(record) ? readFileSync(record, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line)) : [];
		const transforms = transformTable(path.join(tree, "pkg"), recorded);
		writeBeside(table, `${JSON.stringify({ format: 1, transforms })}\n`);
		startTree(tree, scratch, timeout);
		return { recorded: recorded.length, transforms: Object.keys(transforms).length };
	} catch (error) {
		if (written) rmSync(table, { force: true });
		throw error;
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

/**
 * What the manifest says the payload carries: the pi, the Node build and the two search programs
 * of the tree, each as it answers for itself, and this package. The pi is the one the store
 * resolves, and the build is refused unless it is the one this repository pins: the carrier
 * holds a pi of the system to that version. The Node build is refused unless it answers the
 * version it is said to be.
 */
export function carriesOf(tree, packageRoot, { nodeVersion } = {}) {
	const manifest = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8"));
	const pin = manifest.devDependencies?.[PI_PACKAGE];
	if (typeof pin !== "string") throw new Error(`${JSON.stringify(path.join(packageRoot, "package.json"))} does not pin pi`);
	const pi = JSON.parse(readFileSync(path.join(tree, "pkg", "node_modules", ...PI_PACKAGE.split("/"), "package.json"), "utf8")).version;
	if (pi !== pin) throw new Error(`${JSON.stringify(path.join(packageRoot, "package.json"))} pins pi ${pin}, and the payload carries pi ${pi}: run \`task setup\``);
	const node = versionOf(path.join(tree, "node"));
	if (nodeVersion !== undefined && node !== nodeVersion.replace(/^v/, "")) {
		throw new Error(`the Node program the payload carries answers ${node}, not the ${nodeVersion} it is said to be`);
	}
	return { node, pi, package: `${manifest.name}-${manifest.version}`, rg: versionOf(path.join(tree, "bin", "rg")), fd: versionOf(path.join(tree, "bin", "fd")) };
}

/** The version a program answers about itself, on the first line it prints, asked with nothing of this environment. */
function versionOf(program) {
	const out = execFileSync(program, ["--version"], { encoding: "utf8", env: {}, timeout: 30_000, killSignal: "SIGKILL" });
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
		"  payload.mjs build <tree> <out dir> --package <repository> --node <program> [--node-version <v>] [--node-sha256 <hex>] --rg <program> --fd <program> [--session-init <static program>] [--transcript-client <static program>] [--session-controller <static program>]",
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
				options.pieceSize = wholeNumber(value, 1, Number.MAX_SAFE_INTEGER) ?? fail(`--piece-size takes a whole number of bytes, at least one, not ${JSON.stringify(value)}`);
				break;
			case "mtime":
				options.mtime = wholeNumber(value, 0, LATEST_MTIME) ?? fail(`--mtime takes a whole number of seconds from 0 to ${LATEST_MTIME}, not ${JSON.stringify(value)}`);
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
			case "session-controller":
        options.sessionController = value;
        break;
      case "transcript-client":
				options.transcriptClient = value;
				break;
			case "session-init":
				options.sessionInit = value;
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
			const carries = carriesOf(tree, options.packageRoot, { nodeVersion: options.nodeVersion });
			const { recorded, transforms } = writeTransforms(tree);
			process.stdout.write(`${recorded} transforms asked by pi, ${transforms} in the table\n`);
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
			else writeBeside(options.out, text);
			return 0;
		}
		default:
			fail(usage());
	}
}

/** A whole number written in decimals, from `least` to `most`, or undefined. */
function wholeNumber(text, least, most) {
	if (!/^(?:0|[1-9][0-9]*)$/.test(text)) return undefined;
	const value = Number(text);
	return Number.isSafeInteger(value) && value >= least && value <= most ? value : undefined;
}

function fail(message) {
	process.stderr.write(`payload: ${message}\n`);
	process.exit(2);
}

// node runs the file a link leads to, and keeps the link in the script it hands this one: the
// script is this program when it reaches this very file.
if (process.argv[1] !== undefined && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	process.exit(main(process.argv.slice(2)));
}
