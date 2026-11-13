/**
 * A configuration file read as the program it belongs to reads it, and only when it is one.
 *
 * pi takes a byte order mark off the start of every configuration it reads (settings, MCP
 * servers, a package's manifest) before it parses it. A reader that does not would take such
 * a file for no configuration at all, while pi loads what it names. One function reads these
 * files, for pi's own and for the rule files of this package, which an editor may save the
 * same way; `test/named-code.test.ts` holds it against pi's own reading.
 */
import { readRegularFile } from "../shared/regular-file.ts";

export type JsonFile = { value: unknown } | { missing: true } | { problem: "not a regular file" | "too large" | "unreadable" | "not JSON"; detail: string };

/** What a JSON file of at most `limit` bytes holds. Something that is no regular file is not read. */
export function readJsonFile(file: string, limit: number): JsonFile {
	const read = readRegularFile(file, limit);
	if (!("text" in read)) return read;
	try {
		// One byte order mark at the very start, as pi's `stripBom` takes off.
		return { value: JSON.parse(read.text.startsWith("\ufeff") ? read.text.slice(1) : read.text) };
	} catch (error) {
		return { problem: "not JSON", detail: error instanceof Error ? error.message : String(error) };
	}
}
