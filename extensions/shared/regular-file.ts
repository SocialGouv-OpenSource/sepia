/**
 * The text of a file, read only when it is a regular file of a bounded size.
 *
 * A project, and every agent of a team, may put anything in the place of a file this package
 * reads by itself: a pipe, which a read waits on for ever; a device, which never ends; a link
 * to either. Every such read goes through here, so that a start or a check ends whatever
 * stands there. `test/named-code.test.ts` reads the sources to keep it so.
 */
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, statSync } from "node:fs";

export type FileText = { text: string } | { missing: true } | { problem: "not a regular file" | "too large" | "unreadable"; detail: string };

/** What the regular file at `file` holds, when it holds at most `limit` bytes. A link is followed to what it leads to. */
export function readRegularFile(file: string, limit: number): FileText {
	let size: number;
	try {
		const stats = statSync(file, { throwIfNoEntry: false });
		if (stats === undefined) return { missing: true };
		if (!stats.isFile()) return { problem: "not a regular file", detail: "not a regular file" };
		size = stats.size;
	} catch (error) {
		return { problem: "unreadable", detail: error instanceof Error ? error.message : String(error) };
	}
	if (size > limit) return { problem: "too large", detail: `larger than ${limit} bytes` };
	try {
		return { text: readFileSync(file, "utf8") };
	} catch (error) {
		return { problem: "unreadable", detail: error instanceof Error ? error.message : String(error) };
	}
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
