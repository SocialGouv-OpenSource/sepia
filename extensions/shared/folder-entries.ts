/**
 * The entries of a folder, by the bytes of their names.
 *
 * A file name is bytes and need not be valid UTF-8. Node gives a name as text, with U+FFFD in
 * the place of what is not: a path built from that text names no entry, so a folder listed as
 * text hides such an entry, and everything below it, from whoever looks each name up. Here a
 * name is kept as the file system holds it, beside the text node, pi and the readers of
 * ripgrep's and fd's output make of it, and whether that text spells it.
 */
import { type Dirent, readdirSync } from "node:fs";

export interface FolderEntry {
	/** The name as the file system holds it. */
	bytes: Buffer;
	/** The name decoded as UTF-8, U+FFFD in the place of what is not. */
	text: string;
	/** Whether the text spells the name: a path built from it then reaches this entry, and no other name decodes to it. */
	spelled: boolean;
	/** What the entry is, a link not followed. */
	kind: "file" | "directory" | "link" | "other";
}

/** The entries of a folder. Throws as `readdirSync` does when the folder cannot be listed. */
export function folderEntries(folder: string | Buffer): FolderEntry[] {
	return readdirSync(folder, { encoding: "buffer", withFileTypes: true }).map((entry: Dirent<Buffer>): FolderEntry => {
		const text = entry.name.toString("utf8");
		return {
			bytes: entry.name,
			text,
			spelled: Buffer.from(text, "utf8").equals(entry.name),
			kind: entry.isSymbolicLink() ? "link" : entry.isDirectory() ? "directory" : entry.isFile() ? "file" : "other",
		};
	});
}

/** The path of an entry of a folder, as bytes. */
export function entryPath(folder: string | Buffer, name: Buffer): Buffer {
	return Buffer.concat([typeof folder === "string" ? Buffer.from(folder, "utf8") : folder, Buffer.from("/"), name]);
}
