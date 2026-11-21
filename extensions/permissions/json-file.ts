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

export type JsonFile = { value: unknown } | { missing: true } | { problem: "not a regular file" | "too large" | "unreadable" | "held" | "not JSON"; detail: string };

/**
 * A text without its `//` comments and the commas before a closing bracket, as pi's
 * `stripJsonComments` takes them off the file of its models: what a string holds stays.
 */
export function withoutJsonComments(text: string): string {
	return withoutComments(text).replace(/"(?:\\.|[^"\\])*"|,(\s*[}\]])/g, (match, tail) => tail ?? (match[0] === '"' ? match : ""));
}

const withoutComments = (text: string): string => text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*/g, (match) => (match[0] === '"' ? match : ""));

/** Whether a text holds a comment pi takes off: writing the value back would lose it. */
export function holdsJsonComments(text: string): boolean {
	return withoutComments(text) !== text;
}

/** The value a text holds as pi parses it: one byte order mark off its start, as pi's `stripBom` takes off, and for the file of its models the comments too. */
export function parsedAsPi(text: string, comments = false): unknown {
	const plain = text.startsWith("\ufeff") ? text.slice(1) : text;
	return JSON.parse(comments ? withoutJsonComments(plain) : plain);
}

/** What a JSON file of at most `limit` bytes holds. Something that is no regular file is not read. `comments`: the file is one pi reads with its comments. */
export function readJsonFile(file: string, limit: number, comments = false): JsonFile {
	const read = readRegularFile(file, limit);
	if (!("text" in read)) return read;
	try {
		return { value: parsedAsPi(read.text, comments) };
	} catch (error) {
		return { problem: "not JSON", detail: error instanceof Error ? error.message : String(error) };
	}
}
