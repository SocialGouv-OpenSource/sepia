import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COMMANDS, forwardedCommand, GuiError } from "../gui/protocol.ts";
import { ThreadChild } from "../gui/child.ts";
import { IMAGES_BASE64, MAX_IMAGES } from "../gui/page/bounds.js";
import { MAX_RECORD } from "../extensions/shared/record-reader.ts";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
/** The base64 of a file that starts with `magic` and holds `bytes` bytes. */
const file = (magic: number[], bytes: number) => Buffer.concat([Buffer.from(magic), Buffer.alloc(bytes - magic.length, 7)]).toString("base64");
const png = (bytes = 64) => ({ type: "image", data: file(PNG, bytes), mimeType: "image/png" });
const jpeg = (bytes = 64) => ({ type: "image", data: file(JPEG, bytes), mimeType: "image/jpeg" });
const prompt = (fields: Record<string, unknown>) => ({ type: "prompt", message: "regarde", ...fields });
/** What forwardedCommand refuses a command with: its status and its message. */
function refusal(value: unknown, permissionCommand?: string): [number, string] {
	try { forwardedCommand(value, permissionCommand); } catch (error) {
		assert.ok(error instanceof GuiError, String(error));
		return [error.status, error.message];
	}
	return assert.fail(`forwarded ${JSON.stringify(value).slice(0, 200)}`);
}

describe("GUI RPC allowlist", () => {
	it("forwards only the justified command list", () => {
		assert.deepEqual(Object.keys(COMMANDS), ["prompt", "abort", "get_messages", "get_commands"]);
		for (const type of Object.keys(COMMANDS).filter((type) => type !== "prompt")) assert.deepEqual(forwardedCommand({ type }), { type });
		assert.deepEqual(forwardedCommand({ type: "prompt", message: "Bonjour" }), { type: "prompt", message: "Bonjour" });
		// pi takes a message during a run as it says, and starts a run with it when none goes.
		for (const streamingBehavior of ["steer", "followUp"]) assert.deepEqual(forwardedCommand(prompt({ streamingBehavior })), { type: "prompt", message: "regarde", streamingBehavior });
		const images = [png(), jpeg(), png(9), jpeg(4)];
		assert.deepEqual(forwardedCommand(prompt({ images, streamingBehavior: "followUp" })), { type: "prompt", message: "regarde", streamingBehavior: "followUp", images });
	});
	it("refuses bash, unknown commands and fields that pi would interpret", () => {
		assert.deepEqual(refusal({ type: "bash", command: "ls" }), [403, "Le shell RPC est interdit."]);
		for (const type of ["unknown", "abort_bash", "steer", "follow_up", "clear_queue", "set_model", "get_state", "switch_session", "export_html", "new_session", "extension_ui_response", "__proto__", "constructor", "toString"]) assert.deepEqual(refusal({ type }), [403, "Commande RPC interdite."], type);
		// Fields a known command does not have, which pi would read: refused, not dropped.
		for (const value of [{ type: "prompt", message: "go", id: "forged" }, { type: "abort", message: "go" }, { type: "get_messages", id: "forged" }, { type: "get_commands", streamingBehavior: "steer" }]) assert.deepEqual(refusal(value), [400, "Champ RPC interdit."], JSON.stringify(value));
		for (const value of [null, [], "prompt", {}, { type: "prompt" }, { type: "prompt", message: "" }, { type: "get_state", id: "forged" }, { type: "prompt", message: "go", images: [] }]) assert.throws(() => forwardedCommand(value));
	});
	it("refuses each field of a command that is not as pi takes it: another field, a way of sending, images and their kind, bytes, number and size", () => {
		for (const value of [prompt({ id: "forged" }), prompt({ deliverAs: "steer" }), prompt({ expandPromptTemplates: false }), { type: "abort", message: "x" }, { type: "abort", streamingBehavior: "steer" }, { type: "get_messages", images: [png()] }]) assert.deepEqual(refusal(value), [400, "Champ RPC interdit."], JSON.stringify(value));
		for (const streamingBehavior of ["Steer", "steering", "follow_up", "followup", "", null, 1, true, ["steer"], { steer: true }]) assert.deepEqual(refusal(prompt({ streamingBehavior })), [400, "Mode d’envoi inconnu."], JSON.stringify(streamingBehavior));
		for (const images of [null, {}, "x", png(), [], [null], ["x"]]) assert.ok(refusal(prompt({ images }))[0] === 400, JSON.stringify(images));
		assert.deepEqual(refusal(prompt({ images: Array.from({ length: MAX_IMAGES + 1 }, () => png()) })), [400, `Un message porte ${MAX_IMAGES} images au plus.`]);
		for (const image of [{ ...png(), name: "x.png" }, { type: "image", data: png().data }, { type: "image", mimeType: "image/png" }, { ...png(), type: "Image" }, { ...png(), type: "file" }, { ...png(), data: 7 }, { ...png(), data: [1] }]) assert.deepEqual(refusal(prompt({ images: [image] })), [400, "Image invalide."], JSON.stringify(image).slice(0, 120));
		// The kinds pi takes and the page never sends, and spellings of the two it does.
		for (const mimeType of ["image/gif", "image/webp", "image/svg+xml", "text/html", "IMAGE/PNG", "image/png; charset=x", "image/jpg", "", 7, null]) assert.deepEqual(refusal(prompt({ images: [{ ...png(), mimeType }] })), [400, "Type d’image refusé : PNG ou JPEG seulement."], JSON.stringify(mimeType));
		// Data that is no base64 as btoa writes it, whatever bytes it starts with.
		for (const data of ["", "%%%%", "iVBORw0KGgo", `${file(PNG, 12)}\n`, `${file(PNG, 12)} `, `${file(PNG, 12).slice(0, -1)}-`, `${file(PNG, 12).slice(0, -1)}_`, `${file(PNG, 9)}%%%%`, `${file(PNG, 12)}====`, `=${file(PNG, 12)}`]) assert.deepEqual(refusal(prompt({ images: [{ ...png(), data }] })), [400, "Image invalide : ses données ne sont pas en base64."], JSON.stringify(data));
		// Bytes that are not of the type the image says, or too few of them to say.
		for (const image of [{ ...png(), mimeType: "image/jpeg" }, { ...jpeg(), mimeType: "image/png" }, { ...png(), data: file([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b], 64) }, { ...png(), data: Buffer.from(PNG.slice(0, 6)).toString("base64") }, { ...jpeg(), data: "/9g=" }, { ...png(), data: "AAAA" }]) assert.deepEqual(refusal(prompt({ images: [image] })), [400, "Image invalide : son contenu n’est pas du type annoncé."], JSON.stringify(image).slice(0, 120));
		// The images of a message hold IMAGES_BASE64 characters of base64 together, whatever their number.
		const share = (count: number, extra = 0) => Array.from({ length: count }, (_, index) => ({ ...png(), data: file(PNG, (IMAGES_BASE64 / count / 4) * 3 + (index === 0 ? extra : 0)) }));
		for (const count of [1, 2, MAX_IMAGES]) {
			assert.equal(share(count).reduce((total, image) => total + image.data.length, 0), IMAGES_BASE64);
			assert.equal((forwardedCommand(prompt({ images: share(count) })).images as unknown[]).length, count);
			assert.deepEqual(refusal(prompt({ images: share(count, 1) })), [413, "Images trop volumineuses pour un message."], String(count));
		}
		// A slash command is refused in a message sent during a run, with images, as everywhere.
		for (const fields of [{ streamingBehavior: "steer" }, { streamingBehavior: "followUp" }, { images: [png()] }]) {
			for (const message of ["/mode bypass", "/permissions acceptEdits", " /skill:anything", "/reload"]) assert.deepEqual(refusal(prompt({ ...fields, message })), [403, "Utilisez le bouton Permissions pour choisir le mode."], `${JSON.stringify(fields)} ${message}`);
			assert.equal(forwardedCommand(prompt({ ...fields, message: "/permissions" })).message, "/permissions");
		}
	});
	it("takes no image so large that pi's echo of the message would be a record longer than a thread reads", () => {
		// The longest message, in characters JSON writes six for one, with the most images, as pi writes it back.
		const images = Array.from({ length: MAX_IMAGES }, () => ({ ...png(), data: file(PNG, (IMAGES_BASE64 / MAX_IMAGES / 4) * 3) }));
		const command = forwardedCommand(prompt({ message: "\x01".repeat(128_000), images }));
		const echo = JSON.stringify({ type: "message_end", message: { role: "user", content: [{ type: "text", text: command.message }, ...(command.images as unknown[])], timestamp: Date.now() } });
		assert.ok(echo.length < MAX_RECORD, `${echo.length} characters`);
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
