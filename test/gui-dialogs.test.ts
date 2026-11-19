import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
import { describe, it } from "node:test";
import { DialogQueue, type RecordData } from "../gui/dialogs.ts";

function queue() {
	const sent: RecordData[] = []; let changes = 0;
	const dialogs = new DialogQueue((record) => sent.push(record), () => changes++);
	return { sent, dialogs, changes: () => changes };
}
const select = { type: "extension_ui_request", method: "select", id: "first", title: "Autoriser ?", options: ["Oui", "Non"] };

describe("GUI dialog queue", () => {
	it("replays unanswered questions in order without consuming them", () => {
		const { dialogs, sent } = queue();
		dialogs.add(select); dialogs.add({ ...select, id: "second" }); dialogs.add(select);
		assert.deepEqual(dialogs.replay(), [select, { ...select, id: "second" }]);
		const snapshot = dialogs.replay(); (snapshot[0].options as string[]).push("forged");
		assert.deepEqual(dialogs.replay()[0], select); assert.equal(sent.length, 0);
		assert.throws(() => dialogs.answer({ type: "extension_ui_response", id: "second", value: "Oui" }));
		dialogs.answer({ type: "extension_ui_response", id: "first", value: "Non" });
		assert.deepEqual(sent, [{ type: "extension_ui_response", id: "first", value: "Non" }]);
		assert.equal(dialogs.replay()[0].id, "second");
		assert.throws(() => dialogs.answer({ type: "extension_ui_response", id: "first", value: "Oui" }));
		dialogs.cancelAll(); assert.deepEqual(dialogs.replay(), []);
	});
	it("validates the answer against the outstanding method and offered choices", () => {
		const { dialogs, sent } = queue(); dialogs.add(select);
		for (const response of [{ value: "forged" }, { confirmed: true }, { cancelled: false }, { value: "Oui", cancelled: true }, { value: "Oui", extra: "field" }]) assert.throws(() => dialogs.answer({ type: "extension_ui_response", id: "first", ...response }));
		assert.equal(sent.length, 0); dialogs.cancelAll();
		for (const method of ["confirm", "input", "editor"]) {
			dialogs.add({ ...select, method });
			const fields = method === "confirm" ? { confirmed: false } : { value: "<script>\x1b[2J" };
			dialogs.answer({ type: "extension_ui_response", id: "first", ...fields });
			assert.deepEqual(sent.at(-1), { type: "extension_ui_response", id: "first", ...fields });
		}
	});
	it("expires a timed question, replays its deadline, and refuses a late answer", async () => {
		const { dialogs, sent, changes } = queue(); dialogs.add({ ...select, timeout: 20 });
		assert.equal(typeof dialogs.replay()[0].expiresAt, "number");
		await setTimeout(40);
		assert.deepEqual(dialogs.replay(), []); assert.equal(changes(), 2);
		assert.deepEqual(sent, [{ type: "extension_ui_response", id: "first", cancelled: true }]);
		assert.throws(() => dialogs.answer({ type: "extension_ui_response", id: "first", value: "Oui" }));
	});
	it("keeps notifications and status out of the answer queue", () => {
		const { dialogs, changes } = queue();
		for (const method of ["notify", "setStatus", "setWidget", "setTitle", "set_editor_text"]) assert.equal(dialogs.add({ ...select, method }), false);
		assert.equal(changes(), 0); assert.deepEqual(dialogs.replay(), []);
	});
});
