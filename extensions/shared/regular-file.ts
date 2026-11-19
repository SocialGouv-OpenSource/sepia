/**
 * The text of a file, read only when it is a regular file of a bounded size.
 *
 * A project, and every agent of a team, may put anything in the place of a file this package
 * reads by itself: a pipe, which a read waits on for ever; a device, which never ends; a file of
 * /proc, which says its size is 0 and has no end; a link to any of them; and it may put one there
 * between a look at the file and its read. Every such read goes through here, so that a start or
 * a check ends whatever stands there. `test/named-code.test.ts` reads the sources to keep it so.
 */
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";

export type FileText = { text: string } | { missing: true } | { problem: "not a regular file" | "too large" | "unreadable"; detail: string };
export type FileBytes = { bytes: Buffer } | { missing: true } | { problem: "not a regular file" | "too large" | "unreadable"; detail: string };

const NOT_REGULAR = { problem: "not a regular file", detail: "not a regular file" } as const;
/** What is read first of a file whose size says nothing: a file of /proc says 0. */
const FIRST_READ = 64 << 10;
/** Every read asks for a multiple of this: a file of /proc may refuse another count (`pagemap` reads by 8 bytes). */
const READ_UNIT = 4096;
const inUnits = (bytes: number): number => Math.ceil(bytes / READ_UNIT) * READ_UNIT;

const unreadable = (error: unknown): FileBytes => ({ problem: "unreadable", detail: error instanceof Error ? error.message : String(error) });

/**
 * The bytes of the regular file at `file`, when it holds at most `limit` of them. The file is
 * looked at by its name, so that what is no regular file there is not opened (a device may act
 * when it is), then opened once without waiting, and what is read is the file that was opened:
 * what is no regular file by then is refused, and no more than `limit` bytes and one are read,
 * whatever size the kernel gives. `follow`: a link is followed to what it leads to, or refused.
 * `cut`: of a larger file, its first `limit` bytes are what is read.
 */
export function readRegularBytes(file: string, limit: number, { follow = true, cut = false }: { follow?: boolean; cut?: boolean } = {}): FileBytes {
	try {
		const looked = (follow ? statSync : lstatSync)(file, { throwIfNoEntry: false });
		if (looked === undefined) return { missing: true };
		// What is no regular file is not opened: a device may act when it is, and a writer that waits on a pipe for a reader goes on.
		if (!looked.isFile()) return NOT_REGULAR;
	} catch (error) {
		return unreadable(error);
	}
	let opened: number | undefined;
	try {
		opened = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOCTTY | (follow ? 0 : constants.O_NOFOLLOW));
		// Something else may stand there since the look: what was opened is what is judged, and read.
		const stats = fstatSync(opened);
		if (!stats.isFile()) return NOT_REGULAR;
		// The size the kernel gives sizes the first read, and bounds nothing: no more is read than the limit and one byte, in whole units.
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
		return unreadable(error);
	} finally {
		if (opened !== undefined) closeSync(opened);
	}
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
