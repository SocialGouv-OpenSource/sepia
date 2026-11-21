import assert from "node:assert/strict";
import { it } from "node:test";
import { AssistantPreview } from "../gui/assistant-preview.ts";

function begin(): AssistantPreview {
	const preview = new AssistantPreview();
	preview.start({ role: "assistant", content: [] });
	return preview;
}

it("keeps indexed text in order and replaces a completed block without duplicating its deltas", () => {
	const preview = begin();
	preview.update({ type: "text_start", contentIndex: 3 });
	preview.update({ type: "text_delta", contentIndex: 3, delta: "second" });
	preview.update({ type: "thinking_delta", contentIndex: 2, delta: "not part of the preview" });
	preview.update({ type: "text_start", contentIndex: 0 });
	preview.update({ type: "text_delta", contentIndex: 0, delta: "fir" });
	preview.update({ type: "text_end", contentIndex: 0, content: "first" });
	assert.deepEqual(preview.snapshot(), { type: "assistant_preview", blocks: ["first", "second"] });
});

it("marks an invalid text update incomplete until the next message", () => {
	const preview = begin();
	preview.update({ type: "text_start", contentIndex: 0 });
	preview.update({ type: "text_delta", contentIndex: 0, delta: "before" });
	preview.update({ type: "text_delta", contentIndex: -1, delta: "invalid" });
	preview.update({ type: "text_delta", contentIndex: 0, delta: "after" });
	assert.deepEqual(preview.snapshot(), { type: "assistant_preview", blocks: ["before"], limit: "incomplete" });
	preview.start({ role: "assistant", content: [{ type: "text", text: "next" }] });
	assert.deepEqual(preview.snapshot(), { type: "assistant_preview", blocks: ["next"] });
	preview.clear();
	assert.equal(preview.snapshot(), undefined);
});

it("bounds the preview by UTF-8 bytes including a pair split across updates", () => {
	const preview = begin();
	const prefix = "é".repeat(16382);
	preview.update({ type: "text_start", contentIndex: 0 });
	for (const delta of [prefix, "\ud83d", "\ude00"]) preview.update({ type: "text_delta", contentIndex: 0, delta });
	assert.equal((preview.snapshot()?.blocks as string[]).join("") === prefix + "😀", true);
	assert.equal(preview.snapshot()?.limit, undefined);
	preview.update({ type: "text_delta", contentIndex: 0, delta: "x" });
	assert.equal(preview.snapshot()?.limit, "truncated");
	assert.equal((preview.snapshot()?.blocks as string[]).join("") === prefix + "😀", true);
});

it("keeps the fitting prefix of an oversized first fragment", () => {
	const preview = begin();
	preview.update({ type: "text_start", contentIndex: 0 });
	preview.update({ type: "text_delta", contentIndex: 0, delta: "é".repeat(16385) });
	assert.equal(preview.snapshot()?.limit, "truncated");
	assert.equal((preview.snapshot()?.blocks as string[])[0].length, 16384);
});

it("reconciles initial text with the completed block without replaying its deltas", () => {
	const preview = begin();
	preview.start({ role: "assistant", content: [{ type: "text", text: "already here" }] });
	preview.update({ type: "text_start", contentIndex: 0 });
	preview.update({ type: "text_delta", contentIndex: 0, delta: "already here" });
	assert.deepEqual(preview.snapshot(), { type: "assistant_preview", blocks: ["already here"] });
	preview.update({ type: "text_end", contentIndex: 0, content: "complete" });
	assert.deepEqual(preview.snapshot(), { type: "assistant_preview", blocks: ["complete"] });
});

it("caps the block index without allocating sparse preview entries", () => {
	const preview = begin();
	preview.update({ type: "text_start", contentIndex: 128 });
	assert.deepEqual(preview.snapshot(), { type: "assistant_preview", blocks: [], limit: "truncated" });
});
