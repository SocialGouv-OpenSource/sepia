import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COMMANDS, forwardedCommand } from "../gui/protocol.ts";
import { ThreadChild } from "../gui/child.ts";

describe("GUI RPC allowlist", () => {
	it("forwards only the justified command list", () => {
		assert.deepEqual(Object.keys(COMMANDS), ["prompt", "abort", "get_messages", "get_commands"]);
		for (const type of Object.keys(COMMANDS).filter((type) => type !== "prompt")) assert.deepEqual(forwardedCommand({ type }), { type });
		assert.deepEqual(forwardedCommand({ type: "prompt", message: "Bonjour" }), { type: "prompt", message: "Bonjour" });
	});
	it("refuses bash, unknown commands and fields that pi would interpret", () => {
		for (const type of ["bash", "unknown", "abort_bash", "set_model", "get_state", "switch_session", "export_html", "new_session", "extension_ui_response", "__proto__", "constructor"]) assert.throws(() => forwardedCommand({ type }));
		for (const value of [null, [], "prompt", {}, { type: "prompt" }, { type: "prompt", message: "" }, { type: "get_state", id: "forged" }, { type: "prompt", message: "go", images: [] }, { type: "prompt", message: "go", streamingBehavior: "steer" }]) assert.throws(() => forwardedCommand(value));
	});
	it("makes mode selection a question and refuses every other slash command", () => {
		assert.deepEqual(forwardedCommand({ type: "prompt", message: "/permissions" }), { type: "prompt", message: "/permissions" });
		assert.equal(forwardedCommand({ type: "prompt", message: "/permissions:2" }, "permissions:2").message, "/permissions:2");
		for (const message of ["/permissions acceptEdits", "/mode bypass", "/mode", "/reload", "/permissions\nauto", " /permissions auto", "/skill:anything", "/permissions:2"]) assert.throws(() => forwardedCommand({ type: "prompt", message }));
		assert.throws(() => forwardedCommand({ type: "prompt", message: "/permissions" }, "permissions:2"));
	});
	it("refuses a launcher looked up by name before starting a process", () => {
		assert.throws(() => new ThreadChild({ launch: () => ({ program: "pi", args: [] }), cwd: "/tmp", env: {}, emit: () => {} }), /chemin absolu/);
	});
});
