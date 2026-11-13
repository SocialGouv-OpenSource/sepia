/**
 * A configuration file read as the program it belongs to reads it, and only when it is one.
 *
 * pi takes a byte order mark off the start of every configuration it reads (settings, MCP
 * servers, a package's manifest) before it parses it. A reader that does not would take such
 * a file for no configuration at all, while pi loads what it names. One function reads these
 * files, for pi's own and for the rule files of this package, which an editor may save the
 * same way; `test/named-code.test.ts` holds it against pi's own reading.
 */
import { readFileSync, statSync } from "node:fs";

export type JsonFile = { value: unknown } | { missing: true } | { problem: "not a regular file" | "too large" | "unreadable" | "not JSON"; detail: string };

/**
 * What a JSON file of at most `limit` bytes holds. Something that is no regular file is not
 * read: a pipe in its place would never end, a device never stop.
 */
export function readJsonFile(file: string, limit: number): JsonFile {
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
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		return { problem: "unreadable", detail: error instanceof Error ? error.message : String(error) };
	}
	try {
		// One byte order mark at the very start, as pi's `stripBom` takes off.
		return { value: JSON.parse(text.startsWith("\ufeff") ? text.slice(1) : text) };
	} catch (error) {
		return { problem: "not JSON", detail: error instanceof Error ? error.message : String(error) };
	}
}
