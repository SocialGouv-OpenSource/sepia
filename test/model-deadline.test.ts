import assert from "node:assert/strict";
import { it } from "node:test";
import { hasModelDeadline, modelSignal, withModelDeadline } from "../extensions/shared/model-deadline.ts";

it("model deadline refuses an already cancelled operation before starting it", async () => {
	const cancel = new AbortController(); cancel.abort(); let called = false;
	await assert.rejects(async () => withModelDeadline(cancel.signal, async () => { called = true; }));
	assert.equal(called, false); assert.equal(hasModelDeadline(), false);
});

it("model deadline isolates concurrent operations and restores the caller's context", async () => {
	const a = new AbortController(); const b = new AbortController();
	let first!: AbortSignal; let second!: AbortSignal;
	await Promise.all([
		withModelDeadline(a.signal, async () => { await Promise.resolve(); first = modelSignal(); assert.equal(hasModelDeadline(), true); }),
		withModelDeadline(b.signal, async () => { await Promise.resolve(); second = modelSignal(); assert.equal(hasModelDeadline(), true); }),
	]);
	a.abort(); assert.equal(first.aborted, true); assert.equal(second.aborted, false);
	b.abort(); assert.equal(second.aborted, true); assert.equal(hasModelDeadline(), false);
	assert.equal(modelSignal().aborted, false, "one operation's cancellation must not poison a later native model choice");
});
