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
 */
import { chmodSync, closeSync, fstatSync, lstatSync, readlinkSync, rmdirSync, type Stats, unlinkSync } from "node:fs";
import { isAbsolute } from "node:path";
import { folderEntries } from "../extensions/shared/folder-entries.ts";
import { holdFolder, readRegularBytes } from "../extensions/shared/regular-file.ts";
import { GuiError } from "./protocol.ts";

/** The name of a private folder: 16 random bytes in base64url. */
export const PRIVATE_ID = /^[A-Za-z0-9_-]{22}$/;
/** The name of a session file of « Sans dossier ». */
export const SESSION_NAME = /^[^/\0]{1,255}\.jsonl$/;
/** The entries a measure counts at most: past them, what it says is a lower bound (`bounded`). */
export const MAX_MEASURED = 10_000;
/** The levels of folders a measure or a deletion goes down at most. */
export const MAX_DEPTH = 64;
/** The bytes of the kernel's list of mount points read at most. */
const MOUNTS_BYTES = 16 << 20;

/** A deletion that stopped: what is left is said, and nothing more is removed. */
export class RemovalStopped extends GuiError {
	constructor(reason: string, left: string) {
		super(409, `La suppression s’est arrêtée (${reason}) : ${left}`);
	}
}

/** The place of a private folder: the real path of the folder of private folders, and the folder's id. */
export type PrivatePlace = { guiPrivate: string; id: string };

const through = (fd: number): string => `/proc/self/fd/${fd}`;
const inside = (fd: number, name: Buffer): Buffer => Buffer.concat([Buffer.from(`${through(fd)}/`), name]);
const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

/** The folder of private folders and the private folder, held; the private folder undefined when it is not there. */
function held(place: PrivatePlace): { parent: number; folder: number | undefined } {
	if (!isAbsolute(place.guiPrivate) || !PRIVATE_ID.test(place.id)) throw new GuiError(400, "Ce n’est pas un dossier privé de l’interface : rien n’est supprimé.");
	const where = `${place.guiPrivate}/${place.id}`;
	let parent: number;
	try {
		parent = holdFolder(place.guiPrivate);
	} catch (error) {
		throw new RemovalStopped(`le dossier des dossiers privés n’est pas un dossier, ou un lien s’y tient (${code(error) ?? "?"})`, `rien n’est supprimé, ${where} reste`);
	}
	if (fstatSync(parent).uid !== process.getuid?.()) {
		closeSync(parent);
		throw new RemovalStopped("le dossier des dossiers privés appartient à un autre utilisateur", `rien n’est supprimé, ${where} reste`);
	}
	let folder: number | undefined;
	try {
		folder = holdFolder(`${through(parent)}/${place.id}`);
	} catch (error) {
		if (code(error) !== "ENOENT") {
			closeSync(parent);
			throw new RemovalStopped(`un lien ou un fichier se tient à la place du dossier privé (${code(error) ?? "?"})`, `rien n’est supprimé, ${where} reste`);
		}
	}
	return { parent, folder };
}

/** What a private folder holds, counted: its files (anything but a folder, a link included) and their bytes, MAX_MEASURED entries and MAX_DEPTH levels at most. */
export function measurePrivate(place: PrivatePlace): { files: number; bytes: number; bounded: boolean } {
	const { parent, folder } = held(place);
	const count = { files: 0, bytes: 0, bounded: false, entries: 0 };
	try {
		if (folder !== undefined) measureBelow(folder, fstatSync(folder).dev, 0, count);
	} finally {
		if (folder !== undefined) closeSync(folder);
		closeSync(parent);
	}
	return { files: count.files, bytes: count.bytes, bounded: count.bounded };
}

function measureBelow(fd: number, device: number, depth: number, count: { files: number; bytes: number; bounded: boolean; entries: number }): void {
	let entries: ReturnType<typeof folderEntries>;
	try {
		entries = folderEntries(through(fd));
	} catch {
		// A folder the agent closed to its owner is listed at the deletion, which opens it again.
		count.bounded = true;
		return;
	}
	for (const entry of entries) {
		if (count.entries >= MAX_MEASURED) { count.bounded = true; return; }
		count.entries++;
		const at = inside(fd, entry.bytes);
		if (entry.kind === "directory") {
			let child: number | undefined;
			try { child = holdFolder(at); } catch { child = undefined; }
			if (child !== undefined) {
				try {
					// Another device below is no part of what the deletion would take: it stops there.
					if (fstatSync(child).dev !== device || depth + 1 >= MAX_DEPTH) count.bounded = true;
					else measureBelow(child, device, depth + 1, count);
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
 * looked at: a test plays there the process that turns a folder into a link.
 */
export function removePrivate(place: PrivatePlace, between?: (name: Buffer) => void): { files: number; bytes: number } {
	const { parent, folder } = held(place);
	const where = `${place.guiPrivate}/${place.id}`;
	const removed = { files: 0, bytes: 0 };
	try {
		if (folder === undefined) return removed;
		const real = readlinkSync(through(folder), "latin1");
		const mounts = mountsAt(real);
		if (mounts === undefined) throw new RemovalStopped("la liste des points de montage ne peut pas être lue", `rien n’est supprimé, ${where} reste`);
		if (mounts.length > 0) throw new RemovalStopped(`un point de montage se tient dans le dossier privé (${JSON.stringify(mounts[0])})`, `rien n’est supprimé, ${where} reste`);
		const kept = fstatSync(folder);
		removeBelow(folder, kept.dev, [], removed, where, between);
		// The folder has no other handle than its name: what stands there is removed only while it is the folder held, and rmdir removes nothing but an empty folder.
		const there = lstatSync(`${through(parent)}/${place.id}`, { throwIfNoEntry: false });
		if (there !== undefined) {
			if (there.ino !== kept.ino || there.dev !== kept.dev) throw new RemovalStopped("un autre dossier a été mis à la place du dossier privé", `ce qu’il tenait est supprimé ; ${where} reste, tel qu’il est`);
			try {
				rmdirSync(`${through(parent)}/${place.id}`);
			} catch (error) {
				if (code(error) !== "ENOENT") throw new RemovalStopped(`le dossier privé n’a pas pu être retiré (${code(error) ?? "?"})`, `${where} reste, avec ce qui y a été mis pendant la suppression`);
			}
		}
		return removed;
	} finally {
		if (folder !== undefined) closeSync(folder);
		closeSync(parent);
	}
}

function removeBelow(fd: number, device: number, names: string[], removed: { files: number; bytes: number }, where: string, between?: (name: Buffer) => void): void {
	const shown = (name?: Buffer): string => [...names, ...(name === undefined ? [] : [name.toString("utf8")])].join("/") || ".";
	const stop = (reason: string, name?: Buffer): never => {
		throw new RemovalStopped(reason, `« ${shown(name)} » et ce qui n’a pas encore été supprimé restent dans ${where}`);
	};
	if (names.length >= MAX_DEPTH) stop(`plus de ${MAX_DEPTH} niveaux de dossiers`);
	let entries: ReturnType<typeof folderEntries>;
	try {
		// A folder the agent closed to its owner is opened again: it is the user's, below a folder of the user's.
		chmodSync(through(fd), 0o700);
		entries = folderEntries(through(fd));
	} catch (error) {
		return stop(`un dossier ne peut pas être lu (${code(error) ?? "?"})`);
	}
	for (const entry of entries) {
		between?.(entry.bytes);
		const at = inside(fd, entry.bytes);
		let child: number | undefined;
		try {
			child = holdFolder(at);
		} catch (error) {
			const why = code(error);
			if (why === "ENOENT") continue;
			if (why !== "ENOTDIR") stop(`une entrée ne peut pas être ouverte (${why ?? "?"})`, entry.bytes);
		}
		if (child === undefined) {
			// No folder there: a file, or a link (one put in the place of a folder too, which is held as no folder), is removed as the entry it is.
			let stats: Stats | undefined;
			try {
				stats = lstatSync(at, { throwIfNoEntry: false });
				if (stats === undefined) continue;
				unlinkSync(at);
			} catch (error) {
				if (code(error) === "ENOENT") continue;
				stop(`une entrée n’a pas pu être retirée (${code(error) ?? "?"})`, entry.bytes);
			}
			removed.files++;
			if (stats!.isFile()) removed.bytes += stats!.size;
			continue;
		}
		try {
			if (fstatSync(child).dev !== device) stop("un point de montage", entry.bytes);
			removeBelow(child, device, [...names, entry.bytes.toString("utf8")], removed, where, between);
		} finally {
			closeSync(child);
		}
		try {
			// Empty by now: rmdir removes nothing but an empty folder, whatever stands under the name, and no link.
			rmdirSync(at);
		} catch (error) {
			if (code(error) !== "ENOENT") stop(`un dossier n’a pas pu être retiré (${code(error) ?? "?"})`, entry.bytes);
		}
	}
}

/** Unlinks a session file of « Sans dossier » from the descriptor of its folder: a regular file only; one not there is gone already. */
export function removeSessionFile(sessions: string, name: string): void {
	if (!isAbsolute(sessions) || !SESSION_NAME.test(name)) throw new GuiError(400, "Session invalide.");
	let fd: number;
	try {
		fd = holdFolder(sessions);
	} catch (error) {
		throw new RemovalStopped(`le dossier des sessions sans dossier n’est pas un dossier, ou un lien s’y tient (${code(error) ?? "?"})`, `la session ${name} reste`);
	}
	try {
		if (fstatSync(fd).uid !== process.getuid?.()) throw new RemovalStopped("le dossier des sessions appartient à un autre utilisateur", `la session ${name} reste`);
		const at = `${through(fd)}/${name}`;
		const stats = lstatSync(at, { throwIfNoEntry: false });
		if (stats === undefined) return;
		if (!stats.isFile()) throw new RemovalStopped("la session n’est pas un fichier ordinaire", `${name} reste`);
		try {
			unlinkSync(at);
		} catch (error) {
			if (code(error) !== "ENOENT") throw new RemovalStopped(`la session n’a pas pu être retirée (${code(error) ?? "?"})`, `${name} reste`);
		}
	} finally {
		closeSync(fd);
	}
}

/**
 * Deletes a session « Sans dossier »: its private folder first, then its file. A deletion that
 * stops in the folder leaves the session, which lists it and can be asked to go again.
 */
export function deletePrivateSession(place: PrivatePlace, sessions: string, name: string, between?: (name: Buffer) => void): { files: number; bytes: number } {
	if (!isAbsolute(sessions) || !SESSION_NAME.test(name)) throw new GuiError(400, "Session invalide.");
	const removed = removePrivate(place, between);
	removeSessionFile(sessions, name);
	return removed;
}
