/**
 * The text of a file, read only when it is a regular file of a bounded size.
 *
 * A project, and every agent of a team, may put anything in the place of a file this package
 * reads by itself: a pipe, which a read waits on for ever; a device, which never ends; a file of
 * /proc, which says its size is 0 and has no end; a link to any of them; and it may put one there
 * between a look at the file and its read. Every such read goes through here, so that a start or
 * a check ends whatever stands there. `test/named-code.test.ts` reads the sources to keep it so.
 *
 * A regular file is read as pi, node and git read it: an open that another process's write lease
 * holds waits for the lease to be given up, or for the kernel to break it
 * (`/proc/sys/fs/lease-break-time`), and what is read then is the file.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { atOrBelow, isLocalPath } from "./data-root.ts";
import { closeSync, constants, type Dirent, fstatSync, lstatSync, openSync, opendirSync, realpathSync, readFileSync, readSync, type Stats, statSync } from "node:fs";

export type FileText = { text: string } | { missing: true } | { problem: "not a regular file" | "too large" | "unreadable" | "held"; detail: string };
/** `from`: where in the file the bytes start, for a read of its tail. */
export type FileBytes = { bytes: Buffer; from?: number } | { missing: true } | { problem: "not a regular file" | "too large" | "unreadable" | "held"; detail: string };

const NOT_REGULAR = { problem: "not a regular file", detail: "not a regular file" } as const;
const HELD = { problem: "held", detail: "another process holds a write lease on this file" } as const;

/**
 * At most one open of the reads inside `run` waits for another process's write lease to be
 * given up (`lease-break-time` at most): the reads of one decision, of one answer about what a
 * shell line changes, or of one session start. Past it a leased file is said `held`, which
 * every reader of what a file may name treats as one whose contents name anything. A scope
 * opened inside another does not reset the budget of the one already running. Outside a scope
 * a read waits as it did: the readers that decide nothing (the team's mailbox, the GUI's page
 * files) keep today's behaviour.
 */
let leaseWaitsLeft = Number.POSITIVE_INFINITY;
let leaseScopes = 0;
export function withOneLeaseWait<T>(run: () => T): T {
	leaseScopes++;
	const saved = leaseWaitsLeft;
	if (leaseScopes === 1) leaseWaitsLeft = 1;
	try {
		return run();
	} finally {
		leaseScopes--;
		leaseWaitsLeft = saved;
	}
}
/**
 * No open of the reads inside `run` waits for another process's write lease: a leased file is
 * said `held` at once. For the readers that decide nothing and can look again later (the GUI's
 * listing of its sessions), which must never hold their process for `lease-break-time`.
 */
export function withNoLeaseWait<T>(run: () => T): T {
	leaseScopes++;
	const saved = leaseWaitsLeft;
	leaseWaitsLeft = 0;
	try {
		return run();
	} finally {
		leaseScopes--;
		leaseWaitsLeft = saved;
	}
}
/** What is read first of a file whose size says nothing: a file of /proc says 0. */
const FIRST_READ = 64 << 10;
/** Every read asks for a multiple of this: a file of /proc may refuse another count (`pagemap` reads by 8 bytes). */
const READ_UNIT = 4096;
const inUnits = (bytes: number): number => Math.ceil(bytes / READ_UNIT) * READ_UNIT;
/** The architectures on which Linux's O_PATH has this value, which node's constants do not hold. */
const O_PATH_ARCHITECTURES: ReadonlySet<string> = new Set(["x64", "ia32", "arm", "arm64", "riscv64", "loong64", "ppc64", "s390x"]);
/**
 * Linux's O_PATH, where it is known: a descriptor that names a file and opens nothing of it, so
 * that a device does not act, a writer that waits on a pipe goes on waiting and a lease is not
 * broken. Elsewhere a file is opened without waiting, and a lease reads as "unreadable".
 */
const O_PATH = process.platform === "linux" && O_PATH_ARCHITECTURES.has(process.arch) ? 0o10000000 : undefined;

// Only the desktop targets need the helper. A missing helper on either target
// is fatal. Linux stores (including old ones) need no native desktop binary.
export const desktopStore: typeof import("../../bin/desktop-store.mjs") | undefined =
	process.platform === "win32" || process.platform === "darwin" ? createRequire(import.meta.url)("../../bin/desktop-store.mjs") : undefined;

const unreadable = (error: unknown): FileBytes => ({ problem: "unreadable", detail: error instanceof Error ? error.message : String(error) });

/**
 * The bytes of the regular file at `file`, when it holds at most `limit` of them. What stands
 * there is looked at once, through a descriptor that opens nothing of it (`O_PATH`): what is no
 * regular file is never opened (a device may act when it is, and a writer that waits on a pipe
 * for a reader would go on), and a regular file is opened for reading through that very
 * descriptor (`/proc/self/fd/N`): the file that was looked at, whatever is put under its name
 * meanwhile, by an open that waits only for a lease to be given up, as pi's own would. Where
 * O_PATH is not known the look is by the name; where /proc holds no descriptor the file is
 * opened by its name without waiting; either way what was opened is what is judged, and read.
 * It reads into a buffer of whole units of 4096 bytes (a short read is followed by a read of
 * what the buffer has left), never past the first whole unit that holds `limit` bytes and one,
 * whatever size the kernel gives: more than `limit` bytes is a file
 * too large, or, with `cut`, its first `limit` bytes. `follow`: a link is followed to what it
 * leads to, or refused. `tail`: the file is looked at and opened the same way, and its last
 * `limit` bytes are read, as far as its size reaches when it is opened (`lastBytes`).
 */
export function readRegularBytes(file: string, limit: number, { follow = true, cut = false, tail = false, authorize, privateFile = false }: { follow?: boolean; cut?: boolean; tail?: boolean; authorize?: (physical: string) => boolean; privateFile?: boolean } = {}): FileBytes {
	if (desktopStore) {
		// An authorization callback requires a descriptor pinned across the
		// decision. Never emulate this with two independent path lookups.
		if (authorize) return { problem: "unreadable", detail: "descriptor authorization unavailable on this platform" };
		try {
			const path = resolve(file);
			if (!isLocalPath(path)) return { problem: "unreadable", detail: "local file required" };
			const agent = process.env.PI_CODING_AGENT_DIR;
			const owned = privateFile || (!!agent && atOrBelow(path, agent));
			// No following links or junctions inside private storage. Windows
			// also refuses public reparse points, before any network lookup.
			const target = follow && !owned && process.platform === "darwin" ? realpathSync.native(path) : path;
			const publicFile = !owned && (!agent || !atOrBelow(target, agent));
			return desktopStore.safeRead(target, { limit, cut, tail, publicFile });
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			return code === "ENOENT" || code === "ENOTDIR" ? { missing: true } : unreadable(error);
		}
	}
	let named: number | undefined;
	let opened: number | undefined;
	try {
		let looked: Stats | undefined;
		try {
			if (O_PATH === undefined) looked = (follow ? statSync : lstatSync)(file, { throwIfNoEntry: false });
			else {
				named = openSync(file, O_PATH | (follow ? 0 : constants.O_NOFOLLOW));
				looked = fstatSync(named);
			}
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code === "ENOENT" || code === "ENOTDIR") return { missing: true };
			throw error;
		}
		if (looked === undefined) return { missing: true };
		if (!looked.isFile()) return NOT_REGULAR;
		// Index readers authorize the pinned descriptor before any content read.
		// There is no pathname-only fallback for this security-sensitive mode.
		if (authorize && (named === undefined || !authorize(realpathSync(`/proc/self/fd/${named}`)))) return { problem: "unreadable", detail: "read policy refused" };
		const throughDescriptor = named === undefined ? undefined : reopened(named);
		if (throughDescriptor === "held") return HELD;
		if (authorize && throughDescriptor === undefined) return { problem: "unreadable", detail: "descriptor unavailable" };
		opened = throughDescriptor ?? openSync(file, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOCTTY | (follow ? 0 : constants.O_NOFOLLOW));
		// Opened by its name, something else may stand there since the look: what was opened is what is judged, and read.
		const stats = fstatSync(opened);
		if (!stats.isFile()) return NOT_REGULAR;
		if (tail) return lastBytes(opened, stats.size, limit);
		// The size the kernel gives sizes the first read, and bounds nothing.
		const most = limit + 1;
		const room = inUnits(most);
		let buffer = Buffer.allocUnsafe(Math.min(room, stats.size > 0 ? inUnits(stats.size + 1) : FIRST_READ));
		let length = 0;
		while (length < most) {
			if (length === buffer.length) {
				const larger = Buffer.allocUnsafe(Math.min(room, 2 * buffer.length));
				buffer.copy(larger, 0, 0, length);
				buffer = larger;
			}
			const read = readSync(opened, buffer, length, buffer.length - length, null);
			if (read === 0) break;
			length += read;
		}
		if (length <= limit) return { bytes: buffer.subarray(0, length) };
		return cut ? { bytes: buffer.subarray(0, limit) } : { problem: "too large", detail: `larger than ${limit} bytes` };
	} catch (error) {
		// A regular file under a write lease refuses a non-blocking open at once (`EAGAIN`): that is a held file, not an unreadable one.
		if ((error as NodeJS.ErrnoException).code === "EAGAIN") return HELD;
		return unreadable(error);
	} finally {
		if (opened !== undefined) closeSync(opened);
		if (named !== undefined) closeSync(named);
	}
}

/** GUI state and transcript reads always need ownership and link checks, even
 * when the server is given a separate environment for its children. */
export function readPrivateBytes(file: string, limit: number, options: { follow: false; cut?: boolean; tail?: boolean }): FileBytes {
	return readRegularBytes(file, limit, { ...options, privateFile: true });
}

/**
 * The last `limit` bytes of an opened regular file, as far as the size it had when it was opened
 * reaches, and where they start in it: read in whole units from the start of a unit, never more
 * than `limit` bytes and one unit, whatever the file grows to meanwhile.
 */
function lastBytes(opened: number, size: number, limit: number): FileBytes {
	const from = Math.max(0, size - limit);
	const start = from - (from % READ_UNIT);
	const buffer = Buffer.allocUnsafe(inUnits(size - start));
	let length = 0;
	while (length < buffer.length) {
		const read = readSync(opened, buffer, length, buffer.length - length, start + length);
		if (read === 0) break;
		length += read;
	}
	return { bytes: buffer.subarray(from - start, Math.max(from - start, Math.min(length, size - start))), from };
}

/**
 * The file a descriptor that opens nothing names, opened for reading through /proc: the very
 * file, which is a regular one. Undefined where /proc does not hold the descriptors of this
 * process (none is mounted there): the file is then opened by its name. `"held"` where another
 * process's write lease refuses the non-blocking open and the budget of blocking waits
 * (`withOneLeaseWait`) is spent: the plain open would wait up to `lease-break-time`.
 */
function reopened(named: number): number | "held" | undefined {
	try {
		return openSync(`/proc/self/fd/${named}`, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOCTTY);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT") return undefined;
		if (code !== "EAGAIN") throw error;
		if (leaseWaitsLeft > 0) {
			leaseWaitsLeft--;
			try {
				return openSync(`/proc/self/fd/${named}`, constants.O_RDONLY | constants.O_NOCTTY);
			} catch (again) {
				if ((again as NodeJS.ErrnoException).code === "ENOENT") return undefined;
				throw again;
			}
		}
		return "held";
	}
}

/** Validate a header before reading the rest from the very same regular file.
 * Linux only. No fallback to a pathname or waiting on a lease. The callback
 * owns neither descriptor and must finish its reads synchronously. */
export function withRegularDescriptor<T>(file: string,
	use: (fd: number, read: (buffer: Buffer, offset: number, length: number, position: number) => number) => T): T | undefined {
	if (O_PATH === undefined) return;
	const pinned = openSync(file, O_PATH | constants.O_NOFOLLOW);
	try {
		if (!fstatSync(pinned).isFile()) return;
		const fd = withNoLeaseWait(() => reopened(pinned));
		if (typeof fd !== "number") return;
		try {
			return use(fd, (buffer, offset, length, position) => readSync(fd, buffer, offset, length, position));
		} finally { closeSync(fd); }
	} finally { closeSync(pinned); }
}

/**
 * A folder held by a descriptor that opens nothing of it (`O_PATH`), as the folder it is: a link
 * in its place is refused (`ENOTDIR` under `O_NOFOLLOW` with `O_DIRECTORY`), and so is anything
 * that is no folder. What it holds is reached through `/proc/self/fd/N/<name>`, which names the
 * very folder whatever is put under its name later. Linux only: elsewhere it throws. For the GUI's
 * removal of a private folder, which walks by descriptors and reads no file.
 */
export function holdFolder(at: string | Buffer): number {
	if (O_PATH === undefined) throw new Error("a folder is held by a descriptor on Linux alone");
	return openSync(at, O_PATH | constants.O_NOFOLLOW | constants.O_DIRECTORY);
}

/**
 * A folder read an entry at a time, never listed whole (node's `opendir`, which asks the kernel for
 * a few entries at a time): `next()` gives the next entry, its name as the bytes the file system
 * holds and its type as the folder gives it, a link never followed; null at the end. `close()` lets
 * the folder go. Throws as `opendirSync` does when the folder cannot be opened.
 */
export function folderReader(folder: string): { next(): Dirent<Buffer> | null; close(): void } {
	// node's types give no "buffer" encoding for opendir, which takes it.
	const dir = opendirSync(folder, { encoding: "buffer" as BufferEncoding });
	return { next: () => dir.readSync() as Dirent<Buffer> | null, close: () => dir.closeSync() };
}

/** What the regular file at `file` holds as text, when it holds at most `limit` bytes. A link is followed to what it leads to. */
export function readRegularFile(file: string, limit: number): FileText {
	const read = readRegularBytes(file, limit);
	return "bytes" in read ? { text: read.bytes.toString("utf8") } : read;
}

/** The text of such a file, or undefined for anything else that stands there. */
export function textOfRegularFile(file: string, limit: number): string | undefined {
	const read = readRegularFile(file, limit);
	return "text" in read ? read.text : undefined;
}

/**
 * The size and the sha256 of the regular file at `file`, a link not followed: opened without
 * waiting, and what is digested is the file that was opened. A file whose size is not `size`,
 * when it is given, is not read: its size says it is another one.
 */
export function digestOfRegularFile(file: string | Buffer, size?: number): { size: number; sha256: string | undefined } | { problem: string } {
	let opened: number | undefined;
	try {
		if (desktopStore) {
			const text = file.toString();
			if (Buffer.isBuffer(file) && !Buffer.from(text).equals(file)) return { problem: "unreadable" };
			const stats = lstatSync(file);
			if (!stats.isFile()) return { problem: "not a regular file" };
			if (size !== undefined && stats.size !== size) return { size: stats.size, sha256: undefined };
			const read = readRegularBytes(text, stats.size, { follow: false });
			if (!("bytes" in read) || read.bytes.length !== stats.size) return { problem: "unreadable" };
			return { size: stats.size, sha256: createHash("sha256").update(read.bytes).digest("hex") };
		}
		opened = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
		const stats = fstatSync(opened);
		if (!stats.isFile()) return { problem: "not a regular file" };
		if (size !== undefined && stats.size !== size) return { size: stats.size, sha256: undefined };
		return { size: stats.size, sha256: createHash("sha256").update(readFileSync(opened)).digest("hex") };
	} catch (error) {
		return { problem: (error as NodeJS.ErrnoException).code ?? (error instanceof Error ? error.message : String(error)) };
	} finally {
		if (opened !== undefined) closeSync(opened);
	}
}
