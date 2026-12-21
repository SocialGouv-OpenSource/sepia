/**
 * What deleting a session « Sans dossier » takes away, and the deletion itself: the private
 * folder the session worked in, `<data root>/gui-private/<id>`, with what the agent wrote there,
 * then the session file, `<agent directory>/sepia/gui-sessions/private/<name>.jsonl`.
 *
 * Nothing outside those two places can be reached. The folder of the private folders is held by
 * a descriptor from its real path, as the folder it is (no link in its place), and the private
 * folder from that descriptor the same way; every folder below is entered only as the folder it
 * is, from the descriptor of the folder that holds it, never through a name that may lead
 * elsewhere by then (Linux, through `/proc/self/fd`). A link is removed as the link it is, never
 * followed; each name goes to `unlink` or `rmdir` relative to the descriptor of its folder. A
 * mount point is not entered: one listed below the private folder, or a folder on another device
 * met on the way, stops the deletion. Any surprise stops it, and says what is left. Names are
 * bytes. The way it walks is `scripts/scratch.mjs`'s, which removes the folder of a test run.
 *
 * Neither the measure nor the deletion holds the server for long: a folder is read through
 * `opendir` a few entries at a time, never listed whole, and the server runs between every
 * ENTRIES_PER_YIELD entries. The measure stops at MAX_MEASURED entries; the deletion looks at
 * MAX_REMOVED entries at most, and stops past them, saying what is left. Every descriptor is
 * held across those waits, so nothing is reached again by a name meanwhile.
 */
import { chmodSync, closeSync, type Dirent, fstatSync, lstatSync, readlinkSync, rmdirSync, type Stats, unlinkSync } from "node:fs";
import { isAbsolute } from "node:path";
import { folderReader, holdFolder, readRegularBytes } from "../extensions/shared/regular-file.ts";
import { GuiError } from "./protocol.ts";
import { type Said, said } from "./said.ts";

/** The name of a private folder: 16 random bytes in base64url. */
export const PRIVATE_ID = /^[A-Za-z0-9_-]{22}$/;
/** The name of a session file of « Sans dossier ». */
export const SESSION_NAME = /^[^/\0]{1,255}\.jsonl$/;

/** The walker requires Linux O_PATH, mountinfo and directory-relative unlink.
 * The native read and write adapters cannot safely delete an arbitrary tree. */
export function assertPrivateRemoval(): void {
	if (process.platform !== "linux") throw new GuiError(501, "removal.unsupported");
}
/** The entries a measure counts at most: past them, what it says is a lower bound (`bounded`). */
export const MAX_MEASURED = 10_000;
/** The levels of folders a measure or a deletion goes down at most. */
export const MAX_DEPTH = 64;
/** The entries one deletion looks at at most, folders included: past them it stops, and what is left stays. */
export const MAX_REMOVED = 1_000_000;
/** The entries looked at between two moments the server runs. */
export const ENTRIES_PER_YIELD = 256;
/** The entries of one folder read at a time by a deletion, which then removes them and reads that folder again. */
const BATCH = 1024;
/** The bytes of the kernel's list of mount points read at most. */
const MOUNTS_BYTES = 16 << 20;

/** A deletion that stopped: what is left is said, and nothing more is removed. */
export class RemovalStopped extends GuiError<"removal.stopped"> {
	constructor(reason: Said, left: Said) {
		super(409, "removal.stopped", { reason, left });
	}
}

/** The place of a private folder: the real path of the folder of private folders, and the folder's id. */
export type PrivatePlace = { guiPrivate: string; id: string };

const through = (fd: number): string => `/proc/self/fd/${fd}`;
const inside = (fd: number, name: Buffer): Buffer => Buffer.concat([Buffer.from(`${through(fd)}/`), name]);
const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;
/** Lets the server run: what waits on the event loop goes before the walk takes its next entry. */
const yielded = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
/** What a walk is told: a test's call before each entry, whether the server stops, and the entries a deletion looks at at most (MAX_REMOVED unless a test says fewer). */
export type Walk = { between?: (name: Buffer) => void; ending?: () => boolean; most?: number };

/** The folder of private folders and the private folder, held; the private folder undefined when it is not there. */
function held(place: PrivatePlace): { parent: number; folder: number | undefined } {
	assertPrivateRemoval();
	if (!isAbsolute(place.guiPrivate) || !PRIVATE_ID.test(place.id)) throw new GuiError(400, "removal.notPrivate");
	const where = `${place.guiPrivate}/${place.id}`;
	let parent: number;
	try {
		parent = holdFolder(place.guiPrivate);
	} catch (error) {
		throw new RemovalStopped(said("removal.whyRootNotAFolder", { detail: code(error) ?? "?" }), said("removal.leftNothing", { where }));
	}
	if (fstatSync(parent).uid !== process.getuid?.()) {
		closeSync(parent);
		throw new RemovalStopped(said("removal.whyRootOtherUser"), said("removal.leftNothing", { where }));
	}
	let folder: number | undefined;
	try {
		folder = holdFolder(`${through(parent)}/${place.id}`);
	} catch (error) {
		if (code(error) !== "ENOENT") {
			closeSync(parent);
			throw new RemovalStopped(said("removal.whyPrivateNotAFolder", { detail: code(error) ?? "?" }), said("removal.leftNothing", { where }));
		}
	}
	return { parent, folder };
}

/**
 * What a private folder holds, counted: its files (anything but a folder, a link included) and
 * their bytes, MAX_MEASURED entries and MAX_DEPTH levels at most (`bounded` past them). Each
 * folder is read an entry at a time: a folder of a million entries costs what its first
 * MAX_MEASURED do.
 */
export async function measurePrivate(place: PrivatePlace): Promise<{ files: number; bytes: number; bounded: boolean }> {
	const { parent, folder } = held(place);
	const count = { files: 0, bytes: 0, bounded: false, entries: 0 };
	try {
		if (folder !== undefined) await measureBelow(folder, fstatSync(folder).dev, 0, count);
	} finally {
		if (folder !== undefined) closeSync(folder);
		closeSync(parent);
	}
	return { files: count.files, bytes: count.bytes, bounded: count.bounded };
}

async function measureBelow(fd: number, device: number, depth: number, count: { files: number; bytes: number; bounded: boolean; entries: number }): Promise<void> {
	let dir: ReturnType<typeof folderReader>;
	try {
		dir = folderReader(through(fd));
	} catch {
		// A folder the agent closed to its owner is listed at the deletion, which opens it again.
		count.bounded = true;
		return;
	}
	try {
		for (;;) {
			const entry = dir.next();
			if (entry === null) return;
			if (count.entries >= MAX_MEASURED) { count.bounded = true; return; }
			count.entries++;
			if (count.entries % ENTRIES_PER_YIELD === 0) await yielded();
			const at = inside(fd, entry.name);
			if (entry.isDirectory()) {
				let child: number | undefined;
				try { child = holdFolder(at); } catch { child = undefined; }
				if (child !== undefined) {
					try {
						// Another device below is no part of what the deletion would take: it stops there.
						if (fstatSync(child).dev !== device || depth + 1 >= MAX_DEPTH) count.bounded = true;
						else await measureBelow(child, device, depth + 1, count);
					} finally {
						closeSync(child);
					}
					continue;
				}
			}
			let stats: Stats | undefined;
			try { stats = lstatSync(at, { throwIfNoEntry: false }); } catch { stats = undefined; }
			if (stats === undefined) continue;
			count.files++;
			if (stats.isFile()) count.bytes += stats.size;
		}
	} finally {
		dir.close();
	}
}

/** The mount points at or below a path, as the kernel lists them for this process; undefined when the list cannot be read. */
function mountsAt(path: string): string[] | undefined {
	const read = readRegularBytes("/proc/self/mountinfo", MOUNTS_BYTES);
	if (!("bytes" in read)) return undefined;
	const unescaped = (text: string): string => text.replace(/\\([0-7]{3})/g, (_whole, octal: string) => String.fromCharCode(Number.parseInt(octal, 8)));
	return read.bytes
		.toString("latin1")
		.split("\n")
		.map((line) => unescaped(line.split(" ")[4] ?? ""))
		.filter((point) => point === path || point.startsWith(`${path}/`));
}

/**
 * Removes a private folder and what it holds, by descriptors (see the head of this file), then
 * says what went: its files (anything but a folder) and their bytes. A folder that is not there
 * any more is nothing to remove. `between` is called with the name of each entry before it is
 * looked at: a test plays there the process that turns a folder into a link. Once `ending` says
 * the server stops, the deletion stops at its next pause, saying what is left.
 */
export async function removePrivate(place: PrivatePlace, walk: Walk = {}): Promise<{ files: number; bytes: number }> {
	const { parent, folder } = held(place);
	const where = `${place.guiPrivate}/${place.id}`;
	const removed = { files: 0, bytes: 0, entries: 0 };
	try {
		if (folder === undefined) return { files: 0, bytes: 0 };
		const real = readlinkSync(through(folder), "latin1");
		const mounts = mountsAt(real);
		if (mounts === undefined) throw new RemovalStopped(said("removal.whyMountsUnreadable"), said("removal.leftNothing", { where }));
		if (mounts.length > 0) throw new RemovalStopped(said("removal.whyMountInside", { mount: JSON.stringify(mounts[0]) }), said("removal.leftNothing", { where }));
		const kept = fstatSync(folder);
		await removeBelow(folder, kept.dev, [], removed, where, walk);
		// The folder has no other handle than its name: what stands there is removed only while it is the folder held, and rmdir removes nothing but an empty folder.
		const there = lstatSync(`${through(parent)}/${place.id}`, { throwIfNoEntry: false });
		if (there !== undefined) {
			if (there.ino !== kept.ino || there.dev !== kept.dev) throw new RemovalStopped(said("removal.whyReplaced"), said("removal.leftReplaced", { where }));
			try {
				rmdirSync(`${through(parent)}/${place.id}`);
			} catch (error) {
				if (code(error) !== "ENOENT") throw new RemovalStopped(said("removal.whyNotRemoved", { detail: code(error) ?? "?" }), said("removal.leftWithAdded", { where }));
			}
		}
		return { files: removed.files, bytes: removed.bytes };
	} finally {
		if (folder !== undefined) closeSync(folder);
		closeSync(parent);
	}
}

/** The next entries of a folder, BATCH at most, read from its descriptor; the folder is read again for the ones after. */
function nextEntries(fd: number): Dirent<Buffer>[] {
	const dir = folderReader(through(fd));
	try {
		const entries: Dirent<Buffer>[] = [];
		for (let entry = dir.next(); entry !== null; entry = entries.length < BATCH ? dir.next() : null) entries.push(entry);
		return entries;
	} finally {
		dir.close();
	}
}

async function removeBelow(fd: number, device: number, names: string[], removed: { files: number; bytes: number; entries: number }, where: string, walk: Walk): Promise<void> {
	const shown = (name?: Buffer): string => [...names, ...(name === undefined ? [] : [name.toString("utf8")])].join("/") || ".";
	const stop = (reason: Said, name?: Buffer): never => {
		throw new RemovalStopped(reason, said("removal.leftPartial", { name: shown(name), where }));
	};
	if (names.length >= MAX_DEPTH) stop(said("removal.whyTooDeep", { most: MAX_DEPTH }));
	try {
		// A folder the agent closed to its owner is opened again: it is the user's, below a folder of the user's.
		chmodSync(through(fd), 0o700);
	} catch (error) {
		return stop(said("removal.whyFolderUnreadable", { detail: code(error) ?? "?" }));
	}
	// The folder is read a batch at a time, and read again once that batch is removed, until it is empty.
	for (;;) {
		let entries: Dirent<Buffer>[];
		try {
			entries = nextEntries(fd);
		} catch (error) {
			return stop(said("removal.whyFolderUnreadable", { detail: code(error) ?? "?" }));
		}
		if (entries.length === 0) return;
		for (const entry of entries) {
			const most = walk.most ?? MAX_REMOVED;
			if (++removed.entries > most) stop(said("removal.whyTooMany", { most }));
			if (removed.entries % ENTRIES_PER_YIELD === 0) {
				await yielded();
				if (walk.ending?.()) stop(said("removal.whyEnding"));
			}
			await removeEntry(fd, device, names, entry.name, removed, where, walk, stop);
		}
	}
}

async function removeEntry(fd: number, device: number, names: string[], name: Buffer, removed: { files: number; bytes: number; entries: number }, where: string, walk: Walk, stop: (reason: Said, name?: Buffer) => never): Promise<void> {
	walk.between?.(name);
	const at = inside(fd, name);
	let child: number | undefined;
	try {
		child = holdFolder(at);
	} catch (error) {
		const why = code(error);
		if (why === "ENOENT") return;
		if (why !== "ENOTDIR") stop(said("removal.whyEntryNotOpened", { detail: why ?? "?" }), name);
	}
	if (child === undefined) {
		// No folder there: a file, or a link (one put in the place of a folder too, which is held as no folder), is removed as the entry it is.
		let stats: Stats | undefined;
		try {
			stats = lstatSync(at, { throwIfNoEntry: false });
			if (stats === undefined) return;
			unlinkSync(at);
		} catch (error) {
			if (code(error) === "ENOENT") return;
			stop(said("removal.whyEntryNotRemoved", { detail: code(error) ?? "?" }), name);
		}
		removed.files++;
		if (stats!.isFile()) removed.bytes += stats!.size;
		return;
	}
	try {
		if (fstatSync(child).dev !== device) stop(said("removal.whyMount"), name);
		await removeBelow(child, device, [...names, name.toString("utf8")], removed, where, walk);
	} finally {
		closeSync(child);
	}
	try {
		// Empty by now: rmdir removes nothing but an empty folder, whatever stands under the name, and no link.
		rmdirSync(at);
	} catch (error) {
		if (code(error) !== "ENOENT") stop(said("removal.whyFolderNotRemoved", { detail: code(error) ?? "?" }), name);
	}
}

/** Unlinks a session file of « Sans dossier » from the descriptor of its folder: a regular file only; one not there is gone already. */
export function removeSessionFile(sessions: string, name: string): void {
	assertPrivateRemoval();
	if (!isAbsolute(sessions) || !SESSION_NAME.test(name)) throw new GuiError(400, "session.invalid");
	let fd: number;
	try {
		fd = holdFolder(sessions);
	} catch (error) {
		throw new RemovalStopped(said("removal.whySessionsNotAFolder", { detail: code(error) ?? "?" }), said("removal.leftSession", { name }));
	}
	try {
		if (fstatSync(fd).uid !== process.getuid?.()) throw new RemovalStopped(said("removal.whySessionsOtherUser"), said("removal.leftSession", { name }));
		const at = `${through(fd)}/${name}`;
		const stats = lstatSync(at, { throwIfNoEntry: false });
		if (stats === undefined) return;
		if (!stats.isFile()) throw new RemovalStopped(said("removal.whySessionNotRegular"), said("removal.leftFile", { name }));
		try {
			unlinkSync(at);
		} catch (error) {
			if (code(error) !== "ENOENT") throw new RemovalStopped(said("removal.whySessionNotRemoved", { detail: code(error) ?? "?" }), said("removal.leftFile", { name }));
		}
	} finally {
		closeSync(fd);
	}
}

/**
 * Deletes a session « Sans dossier »: its private folder first, then its file. A deletion that
 * stops in the folder leaves the session, which lists it and can be asked to go again.
 */
export async function deletePrivateSession(place: PrivatePlace, sessions: string, name: string, walk: Walk = {}): Promise<{ files: number; bytes: number }> {
	if (!isAbsolute(sessions) || !SESSION_NAME.test(name)) throw new GuiError(400, "session.invalid");
	const removed = await removePrivate(place, walk);
	removeSessionFile(sessions, name);
	return removed;
}
