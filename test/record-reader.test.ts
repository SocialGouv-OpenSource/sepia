import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { MAX_RECORD, RecordReader, type SkippedRecord } from "../extensions/shared/record-reader.ts";

function collect(chunks: Buffer[], finish = true): { lines: string[]; skipped: SkippedRecord[] } {
	const lines: string[] = [];
	const skipped: SkippedRecord[] = [];
	const reader = new RecordReader((line) => lines.push(line), (record) => skipped.push(record));
	for (const chunk of chunks) reader.write(chunk);
	if (finish) reader.end();
	return { lines, skipped };
}

describe("RPC record reader", () => {
	it("keeps 2-, 3- and 4-byte characters intact at every byte split", () => {
		for (const value of ["é", "雪", "🦊"]) {
			const record = `{"type":"message_end","value":"${value}"}\n`;
			const bytes = Buffer.from(record);
			const start = bytes.indexOf(Buffer.from(value));
			for (let split = 1; split < Buffer.byteLength(value); split++) {
				const at = start + split;
				assert.deepEqual(collect([bytes.subarray(0, at), bytes.subarray(at)]), { lines: [record.slice(0, -1)], skipped: [] });
			}
		}
	});

	it("accepts a random record at the bound and skips one character over", () => {
		const head = '{"type":"agent_end","data":"';
		const tail = '"}';
		const payload = randomBytes(MAX_RECORD).toString("base64url");
		const exactly = head + payload.slice(0, MAX_RECORD - head.length - tail.length) + tail;
		const over = head + payload.slice(0, MAX_RECORD + 1 - head.length - tail.length) + tail;
		const result = collect([Buffer.from(`${exactly}\n${over}\n`)]);
		assert.equal(result.lines.length, 1);
		assert.equal(result.lines[0], exactly);
		assert.equal(result.skipped.length, 1);
		assert.equal(result.skipped[0].length, MAX_RECORD + 1);
		assert.equal(result.skipped[0].head, over.slice(0, 1024));
	});

	it("passes over an oversize random record and reads the next record", () => {
		const huge = `{"type":"response","id":"sepia-1","data":"${randomBytes(MAX_RECORD).toString("base64url")}"}`;
		const next = '{"type":"agent_settled"}';
		const result = collect([Buffer.from(huge.slice(0, MAX_RECORD + 1)), Buffer.from(`${huge.slice(MAX_RECORD + 1)}\n${next}\n`)]);
		assert.deepEqual(result.lines, [next]);
		assert.deepEqual(result.skipped, [{ head: huge.slice(0, 1024), length: huge.length }]);
	});

	it("flushes a final record with or without a final LF", () => {
		const record = '{"type":"agent_settled"}';
		assert.deepEqual(collect([Buffer.from(record)]).lines, [record]);
		assert.deepEqual(collect([Buffer.from(`${record}\n`)]).lines, [record]);
	});

	it("strips CR before LF and keeps U+2028 inside a JSON string", () => {
		const record = '{"type":"message_end","value":"a\u2028b"}';
		assert.deepEqual(collect([Buffer.from(`${record}\r\n`)]).lines, [record]);
	});
});
