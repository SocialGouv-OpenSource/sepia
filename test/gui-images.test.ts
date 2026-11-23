/**
 * The images of pi's records, as the GUI's server reads them: every one replaced by what it
 * weighed, wherever it stands, before anything holds the record.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withoutImageData } from "../gui/images.ts";

const image = (data: string) => ({ type: "image", data, mimeType: "image/png" });
const weighed = (bytes: number) => ({ type: "image", omitted: true, bytes });

describe("the images of a record pi writes", () => {
	it("are replaced by what they weighed, wherever they stand below the record, their padding counted", () => {
		const record = JSON.parse(JSON.stringify({
			type: "message_end",
			message: { role: "user", content: [{ type: "text", text: "regarde" }, image("QUJD"), image("QUI="), image("QQ=="), image(""), image("=")] },
			details: { nested: [[{ deeper: image("QUJDQUJD") }]], other: { type: "image", data: 7 }, done: weighed(9) },
		}));
		assert.equal(withoutImageData(record), record, "the record is changed in place");
		assert.deepEqual(record, {
			type: "message_end",
			message: { role: "user", content: [{ type: "text", text: "regarde" }, weighed(3), weighed(2), weighed(1), weighed(0), weighed(0)] },
			// A block of type image without data of text is no image, and one already weighed stays as it is.
			details: { nested: [[{ deeper: weighed(6) }]], other: { type: "image", data: 7 }, done: weighed(9) },
		});
	});
	it("are reached at any depth, without recursion", () => {
		for (const depth of [1, 1000, 100_000]) {
			const record = JSON.parse(`{"type":"x","value":${"[".repeat(depth)}${JSON.stringify(image("QUJD"))}${"]".repeat(depth)}}`);
			withoutImageData(record);
			let value = record.value;
			for (let level = 0; level < depth; level++) value = value[0];
			assert.deepEqual(value, weighed(3), String(depth));
		}
	});
});
