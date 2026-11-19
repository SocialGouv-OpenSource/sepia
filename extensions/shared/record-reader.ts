import { StringDecoder } from "node:string_decoder";

/** The longest pi RPC record, measured in decoded UTF-16 characters. */
export const MAX_RECORD = 4 * 1024 * 1024;
/** Enough of a passed-over record to identify its type, id and method. */
const HEAD = 1024;

export interface SkippedRecord { head: string; length: number }

/** The primitive fields at the front of a record, even when the full record is unavailable. */
export function leadingFields(head: string): { type?: unknown; id?: unknown; method?: unknown } {
	const fields: { type?: unknown; id?: unknown; method?: unknown } = {};
	const opening = /^\s*\{/.exec(head);
	if (!opening) return fields;
	const member = /\s*("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*|true|false|null)\s*([,}])/y;
	member.lastIndex = opening[0].length;
	for (let match = member.exec(head); match !== null; match = match[3] === "," ? member.exec(head) : null) {
		let name: unknown;
		let value: unknown;
		try { name = JSON.parse(match[1]); value = JSON.parse(match[2]); } catch { break; }
		if (name === "type" || name === "id" || name === "method") fields[name] = value;
	}
	return fields;
}

/** Decodes byte chunks, splits on LF only, and passes over a line above the bound. */
export class RecordReader {
	private readonly decoder = new StringDecoder("utf8");
	private line = "";
	private over: SkippedRecord | undefined;
	private ended = false;
	private readonly onLine: (line: string) => void;
	private readonly onSkip: (record: SkippedRecord) => void;

	constructor(onLine: (line: string) => void, onSkip: (record: SkippedRecord) => void) {
		this.onLine = onLine;
		this.onSkip = onSkip;
	}

	write(chunk: Buffer): void {
		if (this.ended) throw new Error("The record stream has ended");
		this.consume(this.decoder.write(chunk));
	}

	end(): void {
		if (this.ended) return;
		this.consume(this.decoder.end());
		this.ended = true;
		if (this.over || this.line) this.complete();
	}

	private consume(text: string): void {
		for (let from = 0; ;) {
			const end = text.indexOf("\n", from);
			const part = text.slice(from, end === -1 ? undefined : end);
			if (this.over) this.over.length += part.length;
			else if (this.line.length + part.length > MAX_RECORD) {
				this.over = { head: (this.line + part.slice(0, Math.max(0, HEAD - this.line.length))).slice(0, HEAD), length: this.line.length + part.length };
				this.line = "";
			} else this.line += part;
			if (end === -1) return;
			this.complete();
			from = end + 1;
		}
	}

	private complete(): void {
		if (this.over) {
			const over = this.over;
			this.over = undefined;
			this.onSkip(over);
		} else {
			const line = this.line;
			this.line = "";
			this.onLine(line.endsWith("\r") ? line.slice(0, -1) : line);
		}
	}
}
