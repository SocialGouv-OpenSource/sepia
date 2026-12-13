/**
 * A tree of files as the runner sees it: listed, digested and copied by descriptors. A workspace
 * is written by the arm under test, and a process the arm left behind may still change it, so a
 * folder is entered only as the folder it is (`holdFolder`: no link in its place), what it holds
 * is reached through `/proc/self/fd/N/<name>`, a file is opened without following a link, and a
 * link is read as the link it is, never followed. Names are the bytes the file system holds. A
 * copy writes each entry through the descriptor of the destination folder it made, by one name:
 * no path is ever longer than a name, and no folder of the destination is reached by its path.
 *
 * Every walk is bounded in entries, bytes and depth: past a bound it stops and says so
 * (`bounded`), and what it says is then a lower bound, never the whole. A file is read up to the
 * bytes left and one more, whatever its size said when it was opened: a file that grows while it
 * is read stops the walk. A folder, a link or a file that cannot be read, or that changed kind
 * while it was walked, makes the walk `bounded` too; a socket is no file to read, and is `other`.
 */
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readlinkSync, readSync, symlinkSync, unlinkSync, writeSync } from "node:fs";
import { folderReader, holdFolder } from "../extensions/shared/regular-file.ts";

export interface TreeLimits {
	entries: number;
	bytes: number;
	depth: number;
}

export const DEFAULT_LIMITS: TreeLimits = { entries: 20_000, bytes: 256 * 1024 * 1024, depth: 64 };

export type TreeEntry =
	| { path: Buffer; kind: "folder"; mode: number }
	| { path: Buffer; kind: "file"; mode: number; size: number; sha256: string }
	| { path: Buffer; kind: "link"; target: Buffer }
	| { path: Buffer; kind: "other" };

export interface Tree {
	entries: TreeEntry[];
	/** Whether a bound stopped the walk: the entries are then some of the tree, not all of it. */
	bounded: boolean;
}

const through = (fd: number): string => `/proc/self/fd/${fd}`;
const inside = (fd: number, name: Buffer): Buffer => Buffer.concat([Buffer.from(`${through(fd)}/`), name]);
const joined = (parent: Buffer, name: Buffer): Buffer => (parent.length === 0 ? name : Buffer.concat([parent, Buffer.from("/"), name]));
const CHUNK = 1 << 20;

/**
 * Reads a file opened by its descriptor, handing each chunk on, until its end or until it has
 * given more than `budget` bytes: `over` says the second, and then the bytes handed on are
 * `budget + 1` at most.
 */
function readBounded(fd: number, budget: number, chunk: (bytes: Buffer) => void): { size: number; over: boolean } {
	const buffer = Buffer.alloc(CHUNK);
	let size = 0;
	for (;;) {
		const wanted = Math.min(CHUNK, budget + 1 - size);
		const read = readSync(fd, buffer, 0, wanted, null);
		if (read === 0) return { size, over: false };
		chunk(buffer.subarray(0, read));
		size += read;
		if (size > budget) return { size, over: true };
	}
}

/** An entry handed to a visit. A file comes with its open descriptor and the bytes the walk has left. */
interface Visited {
	path: Buffer;
	name: Buffer;
	kind: TreeEntry["kind"];
	mode: number;
	target?: Buffer;
	fd?: number;
	budget: number;
}

/**
 * What a visit gives back: for a file, the bytes it read and whether it read past its budget; for
 * a folder, the context its entries are visited with.
 */
interface Visit<C> {
	read?: number;
	over?: boolean;
	child?: C;
}

/**
 * Walks a tree from a folder, calling `visit` with each entry in a stable order (names sorted by
 * their bytes) and with the context of the folder that holds it (`top` for the root's). A folder's
 * context is the one its visit gives back, and `release` is handed it once its entries are walked,
 * whatever happened. The root itself is no entry.
 */
function walk<C>(root: string, limits: TreeLimits, top: C, visit: (entry: Visited, parent: C) => Visit<C>, release: (child: C) => void = () => {}): boolean {
	const held = holdFolder(root);
	const state = { entries: 0, bytes: 0, bounded: false, stopped: false };
	try {
		below(held, Buffer.alloc(0), 0, top);
	} finally {
		closeSync(held);
	}
	return state.bounded;

	function below(folder: number, prefix: Buffer, depth: number, context: C): void {
		const names: { name: Buffer; directory: boolean; link: boolean }[] = [];
		let reader: ReturnType<typeof folderReader>;
		try {
			reader = folderReader(through(folder));
		} catch {
			// A folder that cannot be listed (its owner closed it) is a part of the tree not seen.
			state.bounded = true;
			return;
		}
		try {
			for (let entry = reader.next(); entry !== null; entry = reader.next()) {
				names.push({ name: entry.name, directory: entry.isDirectory(), link: entry.isSymbolicLink() });
				if (state.entries + names.length > limits.entries) break;
			}
		} finally {
			reader.close();
		}
		names.sort((a, b) => Buffer.compare(a.name, b.name));
		for (const { name, directory, link } of names) {
			if (state.stopped) return;
			if (state.entries >= limits.entries) {
				state.bounded = true;
				state.stopped = true;
				return;
			}
			state.entries++;
			const path = joined(prefix, name);
			const at = inside(folder, name);
			const budget = limits.bytes - state.bytes;
			if (link) {
				let target: Buffer;
				try {
					target = readlinkSync(at, { encoding: "buffer" });
				} catch {
					state.bounded = true;
					continue;
				}
				visit({ path, name, kind: "link", mode: 0, target, budget }, context);
				continue;
			}
			if (directory) {
				if (depth + 1 >= limits.depth) {
					state.bounded = true;
					continue;
				}
				let child: number;
				try {
					child = holdFolder(at);
				} catch {
					// Something else than a folder stands there by now.
					state.bounded = true;
					continue;
				}
				try {
					const { child: inner } = visit({ path, name, kind: "folder", mode: fstatSync(child).mode & 0o7777, budget }, context);
					if (inner === undefined) throw new Error("A walk's visit of a folder gives the context of its entries");
					try {
						below(child, path, depth + 1, inner);
					} finally {
						release(inner);
					}
				} finally {
					closeSync(child);
				}
				continue;
			}
			let fd: number;
			try {
				fd = openSync(at, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
			} catch (error) {
				// A socket opens as nothing (ENXIO): it is no file. Any other refusal leaves a file unread.
				if ((error as NodeJS.ErrnoException).code === "ENXIO") visit({ path, name, kind: "other", mode: 0, budget }, context);
				else state.bounded = true;
				continue;
			}
			try {
				const stats = fstatSync(fd);
				if (!stats.isFile()) {
					visit({ path, name, kind: "other", mode: 0, budget }, context);
					continue;
				}
				if (stats.size > budget) {
					state.bounded = true;
					state.stopped = true;
					return;
				}
				const { read = 0, over = false } = visit({ path, name, kind: "file", mode: stats.mode & 0o7777, fd, budget }, context);
				state.bytes += read;
				if (over) {
					state.bounded = true;
					state.stopped = true;
					return;
				}
			} finally {
				closeSync(fd);
			}
		}
	}
}

/** The entries of a tree, each file with the sha256 of what it holds. */
export function listTree(root: string, limits: TreeLimits = DEFAULT_LIMITS): Tree {
	const entries: TreeEntry[] = [];
	const bounded = walk<null>(root, limits, null, (entry) => {
		if (entry.kind === "file" && entry.fd !== undefined) {
			const hash = createHash("sha256");
			const { size, over } = readBounded(entry.fd, entry.budget, (bytes) => hash.update(bytes));
			if (!over) entries.push({ path: entry.path, kind: "file", mode: entry.mode, size, sha256: hash.digest("hex") });
			return { read: size, over };
		}
		if (entry.kind === "link" && entry.target !== undefined) entries.push({ path: entry.path, kind: "link", target: entry.target });
		else if (entry.kind === "folder") {
			entries.push({ path: entry.path, kind: "folder", mode: entry.mode });
			return { child: null };
		} else entries.push({ path: entry.path, kind: "other" });
		return {};
	});
	return { entries, bounded };
}

/**
 * What a digest and a comparison read of an entry: its kind, a file's content and whether it may be
 * run, a link's text. Other permission bits are left out, as git leaves them out: they follow the
 * umask of whoever made the copy, not the tree.
 */
function signature(entry: TreeEntry): string {
	if (entry.kind === "file") return `file ${(entry.mode & 0o100) !== 0 ? "x" : "-"} ${entry.size} ${entry.sha256}`;
	if (entry.kind === "folder") return "folder";
	if (entry.kind === "link") return `link ${entry.target.toString("hex")}`;
	return "other";
}

/** A digest of a tree: the same for two trees that hold the same names, kinds, contents, executable bits and link targets. */
export function digestOf(tree: Tree): string {
	const hash = createHash("sha256");
	hash.update(`bounded ${tree.bounded}\n`);
	for (const entry of tree.entries) hash.update(`${entry.path.toString("hex")} ${signature(entry)}\n`);
	return hash.digest("hex");
}

/** A path of a tree as text: valid UTF-8 as it is, any other byte escaped as `\xNN`. */
export function shown(path: Buffer): string {
	const text = path.toString("utf8");
	if (Buffer.from(text, "utf8").equals(path)) return text;
	return [...path].map((byte) => (byte >= 0x20 && byte < 0x7f && byte !== 0x5c ? String.fromCharCode(byte) : `\\x${byte.toString(16).padStart(2, "0")}`)).join("");
}

export interface TreeChange {
	created: string[];
	changed: string[];
	removed: string[];
}

/** What differs between two listings of a tree, by path: an entry whose kind, content, executable bit or target moved is changed. */
export function changesBetween(before: Tree, after: Tree): TreeChange {
	const key = signature;
	const old = new Map(before.entries.map((entry) => [entry.path.toString("hex"), entry]));
	const now = new Map(after.entries.map((entry) => [entry.path.toString("hex"), entry]));
	const change: TreeChange = { created: [], changed: [], removed: [] };
	for (const [name, entry] of now) {
		const was = old.get(name);
		if (was === undefined) change.created.push(shown(entry.path));
		else if (key(was) !== key(entry)) change.changed.push(shown(entry.path));
	}
	for (const [name, entry] of old) if (!now.has(name)) change.removed.push(shown(entry.path));
	return change;
}

/**
 * Copies a tree into an empty folder the caller made: folders, regular files (their content and
 * permission bits, never their owner) and links (the text they hold, never followed). Anything
 * else is left out and counted. The copy is read from the source by descriptors as `listTree`
 * reads it, and each entry is made through the descriptor of the destination folder that holds
 * it, by its name alone. It throws when the destination refuses an entry (a name it holds already,
 * a full disk): the caller takes such a copy for one that is not whole.
 */
export function copyTree(from: string, to: string, limits: TreeLimits = DEFAULT_LIMITS): { bounded: boolean; leftOut: number } {
	const target = holdFolder(to);
	let leftOut = 0;
	try {
		const bounded = walk<number>(
			from,
			limits,
			target,
			(entry, folder) => {
				const destination = inside(folder, entry.name);
				if (entry.kind === "folder") {
					mkdirSync(destination, { mode: (entry.mode & 0o777) | 0o700 });
					return { child: holdFolder(destination) };
				}
				if (entry.kind === "link" && entry.target !== undefined) {
					symlinkSync(entry.target, destination);
					return {};
				}
				if (entry.kind === "file" && entry.fd !== undefined) {
					const out = openSync(destination, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, (entry.mode & 0o777) | 0o600);
					try {
						const { size, over } = readBounded(entry.fd, entry.budget, (bytes) => {
							for (let written = 0; written < bytes.length; ) written += writeSync(out, bytes, written, bytes.length - written);
						});
						return { read: size, over };
					} finally {
						closeSync(out);
					}
				}
				leftOut++;
				return {};
			},
			(folder) => closeSync(folder),
		);
		return { bounded, leftOut };
	} finally {
		closeSync(target);
	}
}

/**
 * Writes a file at a relative path below a folder: each folder on the way held as the folder it is
 * (made where it is missing; a link there is refused), what stands at the end removed first when it
 * is no folder, the file made new. A folder at the end, or anything else on the way, throws.
 */
export function writeInto(folder: string, relative: string, bytes: Buffer): void {
	const parts = relative.split("/");
	const name = parts.pop();
	if (name === undefined || name === "" || parts.some((part) => part === "" || part === "." || part === "..")) throw new Error(`Not a contained relative path: ${relative}`);
	let held = holdFolder(folder);
	try {
		for (const part of parts) {
			const at = inside(held, Buffer.from(part));
			if (lstatSync(at, { throwIfNoEntry: false }) === undefined) mkdirSync(at, { mode: 0o700 });
			const next = holdFolder(at);
			closeSync(held);
			held = next;
		}
		const at = inside(held, Buffer.from(name));
		const there = lstatSync(at, { throwIfNoEntry: false });
		if (there !== undefined && !there.isDirectory()) unlinkSync(at);
		const out = openSync(at, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
		try {
			for (let written = 0; written < bytes.length; ) written += writeSync(out, bytes, written, bytes.length - written);
		} finally {
			closeSync(out);
		}
	} finally {
		closeSync(held);
	}
}
