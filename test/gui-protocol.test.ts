import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answerOf, COMMANDS, FORK_PREVIEW, forwardedCommand, GuiError, MAX_ENTRY_ID, MAX_FORK_MESSAGES, MAX_FORK_TEXT, MAX_INSTRUCTIONS, MAX_MODEL_NAME, MAX_MODELS, MAX_SESSION_NAME, THINKING_LEVELS } from "../gui/protocol.ts";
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
		assert.deepEqual(Object.keys(COMMANDS), ["prompt", "abort", "get_messages", "get_commands", "get_state", "get_available_models", "set_model", "get_available_thinking_levels", "set_thinking_level", "get_session_stats", "compact", "set_session_name", "get_fork_messages", "fork"]);
		for (const type of Object.keys(COMMANDS).filter((type) => !["prompt", "set_model", "set_thinking_level", "set_session_name", "fork"].includes(type))) assert.deepEqual(forwardedCommand({ type }), { type });
		assert.deepEqual(forwardedCommand({ type: "set_session_name", name: "Revue du lot" }), { type: "set_session_name", name: "Revue du lot" });
		assert.deepEqual(forwardedCommand({ type: "fork", entryId: "a1b2c3d4" }), { type: "fork", entryId: "a1b2c3d4" });
		assert.deepEqual(forwardedCommand({ type: "set_model", provider: "anthropic", modelId: "claude-opus-5-5" }), { type: "set_model", provider: "anthropic", modelId: "claude-opus-5-5" });
		for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"]) assert.deepEqual(forwardedCommand({ type: "set_thinking_level", level }), { type: "set_thinking_level", level });
		assert.deepEqual(forwardedCommand({ type: "compact", customInstructions: "garde les décisions" }), { type: "compact", customInstructions: "garde les décisions" });
		assert.deepEqual(forwardedCommand({ type: "prompt", message: "Bonjour" }), { type: "prompt", message: "Bonjour" });
		// pi takes a message during a run as it says, and starts a run with it when none goes.
		for (const streamingBehavior of ["steer", "followUp"]) assert.deepEqual(forwardedCommand(prompt({ streamingBehavior })), { type: "prompt", message: "regarde", streamingBehavior });
		const images = [png(), jpeg(), png(9), jpeg(4)];
		assert.deepEqual(forwardedCommand(prompt({ images, streamingBehavior: "followUp" })), { type: "prompt", message: "regarde", streamingBehavior: "followUp", images });
	});
	it("refuses bash, unknown commands and fields that pi would interpret", () => {
		assert.deepEqual(refusal({ type: "bash", command: "ls" }), [403, "Le shell RPC est interdit."]);
		for (const type of ["unknown", "abort_bash", "steer", "follow_up", "clear_queue", "cycle_model", "cycle_thinking_level", "set_steering_mode", "set_follow_up_mode", "set_auto_compaction", "set_auto_retry", "abort_retry", "switch_session", "clone", "get_entries", "get_tree", "export_html", "new_session", "extension_ui_response", "__proto__", "constructor", "toString"]) assert.deepEqual(refusal({ type }), [403, "Commande RPC interdite."], type);
		// Fields a known command does not have, which pi would read: refused, not dropped.
		for (const value of [{ type: "prompt", message: "go", id: "forged" }, { type: "abort", message: "go" }, { type: "get_messages", id: "forged" }, { type: "get_commands", streamingBehavior: "steer" }]) assert.deepEqual(refusal(value), [400, "Champ RPC interdit."], JSON.stringify(value));
		for (const value of [null, [], "prompt", {}, { type: "prompt" }, { type: "prompt", message: "" }, { type: "get_state", id: "forged" }, { type: "prompt", message: "go", images: [] }]) assert.throws(() => forwardedCommand(value));
	});
	it("refuses each field of the commands of the model, of the thinking level, of the session and of a compaction that is not as pi takes it", () => {
		const model = (fields: Record<string, unknown>) => ({ type: "set_model", provider: "anthropic", modelId: "claude", ...fields });
		// A field pi would read, or that the command does not have: refused, not dropped.
		for (const value of [{ type: "get_state", id: "forged" }, { type: "get_available_models", provider: "x" }, model({ id: "forged" }), model({ model: "x" }), model({ thinkingLevel: "high" }), { type: "get_available_thinking_levels", level: "high" }, { type: "set_thinking_level", level: "high", persist: true }, { type: "get_session_stats", sessionPath: "/x" }, { type: "compact", customInstructions: "x", message: "/mode bypass" }, { type: "compact", instructions: "x" }]) assert.deepEqual(refusal(value), [400, "Champ RPC interdit."], JSON.stringify(value));
		// A provider and a model id are texts of 1 to MAX_MODEL_NAME characters: pi refuses one it does not hold.
		for (const provider of [undefined, "", 7, null, ["anthropic"], { name: "anthropic" }, "p".repeat(MAX_MODEL_NAME + 1)]) assert.deepEqual(refusal(provider === undefined ? { type: "set_model", modelId: "claude" } : model({ provider })), [400, "Fournisseur invalide."], JSON.stringify(provider));
		for (const modelId of [undefined, "", 7, null, ["claude"], { id: "claude" }, "m".repeat(MAX_MODEL_NAME + 1)]) assert.deepEqual(refusal(modelId === undefined ? { type: "set_model", provider: "anthropic" } : model({ modelId })), [400, "Modèle invalide."], JSON.stringify(modelId));
		assert.deepEqual(forwardedCommand(model({ provider: "p".repeat(MAX_MODEL_NAME), modelId: "m".repeat(MAX_MODEL_NAME) })), { type: "set_model", provider: "p".repeat(MAX_MODEL_NAME), modelId: "m".repeat(MAX_MODEL_NAME) });
		// A level is one of pi's, as pi spells it.
		assert.deepEqual(THINKING_LEVELS, ["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
		for (const level of [undefined, "", "Off", "HIGH", "none", "ultra", "high ", 1, null, true, ["high"], { level: "high" }, "__proto__", "constructor", "toString"]) assert.deepEqual(refusal(level === undefined ? { type: "set_thinking_level" } : { type: "set_thinking_level", level }), [400, "Niveau de réflexion inconnu."], JSON.stringify(level));
		// The instructions of a compaction are a text of MAX_INSTRUCTIONS characters at most, which says something.
		const instructions = (customInstructions: unknown) => ({ type: "compact", customInstructions });
		for (const value of ["", "   ", "\n\t", 7, null, ["x"], { text: "x" }, "x".repeat(MAX_INSTRUCTIONS + 1)]) assert.deepEqual(refusal(instructions(value)), [400, `Consignes de compactage invalides : un texte de ${new Intl.NumberFormat("fr").format(MAX_INSTRUCTIONS)} caractères au plus.`], JSON.stringify(value).slice(0, 40));
		assert.deepEqual(forwardedCommand(instructions("x".repeat(MAX_INSTRUCTIONS))), instructions("x".repeat(MAX_INSTRUCTIONS)));
		// They are text for the summary, which pi appends to its prompt: a slash there starts no command, and is no message to hold to the mode's picker.
		assert.deepEqual(forwardedCommand(instructions("/mode bypass")), instructions("/mode bypass"));
	});
	it("gives a page, of pi's answers on the model, the thinking level, the session and a compaction, the fields it draws and nothing else", () => {
		const secret = { baseUrl: "https://gateway.example/v1", headers: { Authorization: "Bearer SECRET" }, api: "openai-completions", cost: { input: 1 }, contextWindow: 200_000, compat: { x: 1 } };
		const pi = (provider: unknown, id: unknown, more: Record<string, unknown> = {}) => ({ provider, id, name: `Nom de ${String(id)}`, reasoning: true, ...secret, ...more });
		assert.deepEqual(answerOf("set_model", pi("anthropic", "claude")), { provider: "anthropic", id: "claude", name: "Nom de claude", reasoning: true });
		// A model a page could not name back is none; one with no name is named by its id; reasoning is said true alone.
		const listed = answerOf("get_available_models", { models: [pi("a", "m1"), pi("a", 7), pi("", "m"), pi("b", "m2", { name: 9, reasoning: "yes" }), pi("c", "x".repeat(MAX_MODEL_NAME + 1)), "model", null] }) as { models: unknown[]; hidden: number };
		assert.deepEqual(listed, { models: [{ provider: "a", id: "m1", name: "Nom de m1", reasoning: true }, { provider: "b", id: "m2", name: "m2", reasoning: false }], hidden: 5 });
		for (const count of [MAX_MODELS - 1, MAX_MODELS, MAX_MODELS + 1, 3 * MAX_MODELS]) {
			const { models, hidden } = answerOf("get_available_models", { models: Array.from({ length: count }, (_, index) => pi("p", `m${index}`)) }) as { models: unknown[]; hidden: number };
			assert.deepEqual([models.length, hidden], [Math.min(count, MAX_MODELS), Math.max(0, count - MAX_MODELS)], String(count));
		}
		assert.deepEqual(answerOf("get_state", { model: pi("a", "m"), thinkingLevel: "high", isStreaming: true, isCompacting: false, sessionFile: "/home/x/.pi/session.jsonl", sessionId: "s", messageCount: 4, pendingMessageCount: 0, steeringMode: "all", sessionName: "Revue du lot" }), { model: { provider: "a", id: "m", name: "Nom de m", reasoning: true }, thinkingLevel: "high", isStreaming: true, isCompacting: false, messageCount: 4, pendingMessageCount: 0, sessionName: "Revue du lot" });
		assert.deepEqual(answerOf("get_state", { model: undefined, thinkingLevel: "ultra", isStreaming: "yes", messageCount: -1, pendingMessageCount: Number.NaN, sessionName: "x".repeat(MAX_SESSION_NAME + 1) }), { model: null, thinkingLevel: null, isStreaming: false, isCompacting: false, messageCount: null, pendingMessageCount: null, sessionName: null });
		assert.deepEqual(answerOf("get_available_thinking_levels", { levels: ["off", "high", "ultra", 7, "high", "low"] }), { levels: ["off", "high", "low"] });
		const stats = { sessionFile: "/home/x/s.jsonl", sessionId: "s", userMessages: 1, tokens: { input: 10, output: 5, cacheRead: 2, cacheWrite: 0, total: 17 }, cost: 0.25, contextUsage: { tokens: 1000, contextWindow: 200_000, percent: 0.5 } };
		assert.deepEqual(answerOf("get_session_stats", stats), { tokens: { input: 10, output: 5, cacheRead: 2, cacheWrite: 0, total: 17 }, cost: 0.25, contextUsage: { tokens: 1000, contextWindow: 200_000, percent: 0.5 } });
		// pi gives no context usage without a model's window, and no count of it after a compaction.
		assert.deepEqual((answerOf("get_session_stats", { ...stats, contextUsage: undefined }) as { contextUsage: unknown }).contextUsage, null);
		assert.deepEqual((answerOf("get_session_stats", { ...stats, contextUsage: { tokens: null, contextWindow: 200_000, percent: null } }) as { contextUsage: unknown }).contextUsage, { tokens: null, contextWindow: 200_000, percent: null });
		assert.deepEqual(answerOf("get_session_stats", { tokens: { input: -1, output: Number.POSITIVE_INFINITY, total: "17" }, cost: Number.NaN, contextUsage: { contextWindow: 0 - 1 } }), { tokens: { input: null, output: null, cacheRead: null, cacheWrite: null, total: null }, cost: null, contextUsage: null });
		assert.deepEqual(answerOf("compact", { summary: "le modèle a écrit ceci", firstKeptEntryId: "e", tokensBefore: 120_000, estimatedTokensAfter: 8000, details: { x: 1 } }), { tokensBefore: 120_000, estimatedTokensAfter: 8000 });
		assert.equal(answerOf("set_thinking_level", { anything: 1 }), undefined);
		// Every answer of these commands, as the page is given it, holds nothing of a model's address or headers.
		for (const type of ["set_model", "get_available_models", "get_state"]) assert.doesNotMatch(JSON.stringify(answerOf(type, type === "get_available_models" ? { models: [pi("a", "m")] } : type === "get_state" ? { model: pi("a", "m") } : pi("a", "m"))), /SECRET|gateway|openai-completions/, type);
		// The answers to the other commands are pi's own.
		const messages = { messages: [{ role: "user", content: "x" }] };
		assert.equal(answerOf("get_messages", messages), messages);
	});
	it("refuses each field of the commands of a saved session that is not as pi takes it, and gives a page of pi's answers to them what it draws, bounded", () => {
		// A field a command does not have: refused, not dropped.
		for (const value of [{ type: "set_session_name", name: "x", sessionFile: "/x" }, { type: "get_fork_messages", entryId: "e" }, { type: "fork", entryId: "e", position: "at" }, { type: "fork", entryId: "e", message: "/mode bypass" }]) assert.deepEqual(refusal(value), [400, "Champ RPC interdit."], JSON.stringify(value));
		// A name is a text that says something, of MAX_SESSION_NAME characters at most; a slash in it starts no command.
		for (const name of [undefined, "", "  \n\t", 7, null, ["x"], { name: "x" }, "n".repeat(MAX_SESSION_NAME + 1)]) assert.deepEqual(refusal(name === undefined ? { type: "set_session_name" } : { type: "set_session_name", name }), [400, `Nom de session invalide : un texte de ${MAX_SESSION_NAME} caractères au plus.`], JSON.stringify(name)?.slice(0, 40));
		for (const name of ["n".repeat(MAX_SESSION_NAME), "/mode bypass"]) assert.deepEqual(forwardedCommand({ type: "set_session_name", name }), { type: "set_session_name", name });
		// The message a fork starts from is named by the id of its entry, a text of MAX_ENTRY_ID characters at most.
		for (const entryId of [undefined, "", 7, null, ["e"], { id: "e" }, "e".repeat(MAX_ENTRY_ID + 1)]) assert.deepEqual(refusal(entryId === undefined ? { type: "fork" } : { type: "fork", entryId }), [400, "Message de départ invalide."], JSON.stringify(entryId)?.slice(0, 40));
		assert.deepEqual(forwardedCommand({ type: "fork", entryId: "e".repeat(MAX_ENTRY_ID) }), { type: "fork", entryId: "e".repeat(MAX_ENTRY_ID) });
		// The messages a fork may start from: the last MAX_FORK_MESSAGES, each cut to FORK_PREVIEW characters, the others counted, at several counts.
		for (const count of [0, 3, MAX_FORK_MESSAGES - 1, MAX_FORK_MESSAGES, MAX_FORK_MESSAGES + 1, 3 * MAX_FORK_MESSAGES]) {
			const listed = answerOf("get_fork_messages", { messages: Array.from({ length: count }, (_, index) => ({ entryId: `e${index}`, text: `${index} ${"t".repeat(FORK_PREVIEW)}` })) }) as { messages: { entryId: string; text: string }[]; hidden: number };
			assert.deepEqual([listed.messages.length, listed.hidden], [Math.min(count, MAX_FORK_MESSAGES), Math.max(0, count - MAX_FORK_MESSAGES)], String(count));
			if (count > 0) assert.deepEqual(listed.messages.at(-1), { entryId: `e${count - 1}`, text: `${count - 1} ${"t".repeat(FORK_PREVIEW)}`.slice(0, FORK_PREVIEW) });
		}
		assert.deepEqual(answerOf("get_fork_messages", { messages: [{ entryId: "a", text: "x", extra: 1 }, { entryId: 7, text: "y" }, { entryId: "b" }, null, { entryId: "e".repeat(MAX_ENTRY_ID + 1), text: "z" }] }), { messages: [{ entryId: "a", text: "x" }], hidden: 4 });
		// What pi gives back after a fork, for the composer: a text of MAX_FORK_TEXT characters at most, and whether an extension cancelled it.
		assert.deepEqual(answerOf("fork", { text: "t".repeat(MAX_FORK_TEXT + 10), cancelled: false, extra: "x" }), { text: "t".repeat(MAX_FORK_TEXT), cancelled: false });
		assert.deepEqual(answerOf("fork", { cancelled: true }), { text: "", cancelled: true });
		assert.equal(answerOf("set_session_name", { anything: 1 }), undefined);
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
			for (const message of ["/mode bypass", "/permissions acceptEdits", " /skill:anything", "/reload"]) assert.deepEqual(refusal(prompt({ ...fields, message })), [403, "Utilisez le bouton « Mode », sous la zone de saisie, pour choisir le mode."], `${JSON.stringify(fields)} ${message}`);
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
	it("forwards only exact Ultracode operator controls and bounded budgets", () => {
		for (const message of ["/ultracode context", "/ultracode context 11111111-1111-1111-1111-111111111111", "/ultracode recover 11111111-1111-1111-1111-111111111111", "/ultracode tasks", "/ultracode tasks retry t1", "/ultracode tasks accept t128", "/ultracode status", "/ultracode stop", "/ultracode resume", "/ultracode budget tools=1 agents=0 minutes=1", "/ultracode budget tools=4096 agents=64 minutes=240"]) {
			for (const streamingBehavior of ["steer", "followUp"]) assert.deepEqual(forwardedCommand({ type: "prompt", message, streamingBehavior }), { type: "prompt", message, streamingBehavior });
		}
		for (const message of ["/ultracode recover", "/ultracode recover ../x", "/ultracode recover 11111111-1111-1111-1111-111111111111\n/reload", "/ultracode context bogus", "/ultracode tasks retry t129", "/ultracode tasks retry t0", "/ultracode tasks retry t01", "/ultracode tasks accept t1\n/reload", "/ultracode tasks claim t1", "/ultracode tasks extra", "/ultracode", "/ultracode resume now", "/ultracode resume\n/reload", " /ultracode resume", "/ultracode do anything", "/ultracode status more", "/ultracode stop now", " /ultracode stop", "/ultracode stop\n/reload", "/xxxxxxxxx budget tools=1 agents=0 minutes=1", "/ultracode budget tools=0 agents=0 minutes=1", "/ultracode budget tools=4097 agents=0 minutes=1", "/ultracode budget tools=1 agents=65 minutes=1", "/ultracode budget tools=1 agents=0 minutes=241", "/ultracode budget tools=1 agents=0 minutes=1 extra", "/ultracode budget tools=1 agents=0 minutes=1\n/reload"]) assert.equal(refusal({ type: "prompt", message })[0], 403, message);
	});
	it("forwards the exact memory control only with a proven name and no attachments or queue options", () => {
		const memory = prompt({ message: "/memory" });
		const blocked = (error: unknown) => error instanceof GuiError && error.status === 409 && error.said.code === "memory.unavailable";
		const slash = (error: unknown) => error instanceof GuiError && error.status === 403 && error.said.code === "prompt.slash";
		for (const name of [undefined, "", "memory:0", "memory:01", "memory:2 x", "memory\n", "permissions"]) {
			assert.throws(() => forwardedCommand(memory, "permissions", name), blocked);
		}
		assert.deepEqual(forwardedCommand(memory, "permissions", "memory"), memory);
		assert.deepEqual(forwardedCommand(memory, "permissions", "memory:2"), prompt({ message: "/memory:2" }));
		for (const message of ["/memory:2", " /memory", "/memory ", "/memory\n", "/memory delete", "/memory\tshow"]) {
			assert.throws(() => forwardedCommand(prompt({ message }), "permissions", "memory:2"), slash);
		}
		for (const fields of [{ images: [png()] }, { streamingBehavior: "steer" }, { streamingBehavior: "followUp" }]) {
			assert.throws(() => forwardedCommand({ ...memory, ...fields }, "permissions", "memory:2"), slash);
		}
	});
	it("makes mode selection a question and refuses unlisted slash commands", () => {
		assert.deepEqual(forwardedCommand({ type: "prompt", message: "/permissions" }), { type: "prompt", message: "/permissions" });
		assert.equal(forwardedCommand({ type: "prompt", message: "/permissions:2" }, "permissions:2").message, "/permissions:2");
		for (const message of ["/permissions acceptEdits", "/mode bypass", "/mode", "/reload", "/permissions\nauto", " /permissions auto", "/skill:anything", "/permissions:2"]) assert.throws(() => forwardedCommand({ type: "prompt", message }));
		assert.throws(() => forwardedCommand({ type: "prompt", message: "/permissions" }, "permissions:2"));
	});
	it("refuses a launcher looked up by name before starting a process", () => {
		assert.throws(() => new ThreadChild({ launch: () => ({ program: "pi", args: [] }), cwd: "/tmp", env: {}, emit: () => {} }), /chemin absolu/);
	});
});
