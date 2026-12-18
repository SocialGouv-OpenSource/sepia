import { workspaceCommand } from "../extensions/shared/ultracode-workspaces.ts";
import { parseBudget } from "../extensions/shared/ultracode-run.ts";
import { IMAGES_BASE64, MAX_IMAGES } from "./page/bounds.js";
import { type Code, consoleText, type ParamsArg, type Said, said } from "./said.ts";

/**
 * A refusal of the server: its status, and what it says as a code with its parameters (`said`),
 * which the page draws in its own words. Its message is that text in the process's language, for the server's
 * console alone.
 */
export class GuiError<C extends Code = Code> extends Error {
	status: number;
	said: Said;
	constructor(status: number, code: C, ...params: ParamsArg<C>) {
		const text = said(code, ...params);
		super(consoleText(text));
		this.status = status;
		this.said = text;
	}

	/** A refusal that says what another said text says, at another status. */
	static saying(status: number, text: Said): GuiError {
		const error = new GuiError(status, "server.error");
		error.said = text;
		error.message = consoleText(text);
		return error;
	}
}

export function object(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The deliberately small subset of RpcCommand in pi's modes/rpc/rpc-types.ts. `steer`,
 * `follow_up` and `clear_queue` are not among them: a message sent during a run is a `prompt`
 * with its `streamingBehavior`, which pi queues or starts as the run stands when it comes, and
 * pi's queue also holds what the package's own agents send, which no page may drop.
 */
export const COMMANDS = {
	prompt: "Prompting: sends text, and images, through AgentSession and the extension's permission hooks; during a run, queued as its streamingBehavior says.",
	abort: "Prompting: interrupts the current agent run; no shell is started.",
	get_messages: "Messages: reads the conversation for initial display and reconnection.",
	get_commands: "Commands: reads registered commands, including their source paths for the trust proof.",
	get_state: "State: reads the model, the thinking level and whether a run or a compaction goes; the server reads it for the thread's state.",
	get_available_models: "Model: lists the models pi holds credentials for, for the picker.",
	set_model: "Model: switches to a model of that list by its provider and id; pi refuses one it does not hold.",
	get_available_thinking_levels: "Thinking: lists the levels the current model takes.",
	set_thinking_level: "Thinking: sets one of pi's levels, which pi clamps to what the model takes.",
	get_session_stats: "Session: tokens, cost and the context used; the server reads it for the thread's state.",
	compact: "Compaction: summarises the conversation, with optional instructions for the summary. pi aborts a run first: the thread refuses it during one or while a question waits (child.ts).",
	set_session_name: "Session: names the session, as pi's /name does; pi writes the name in the session file.",
	get_fork_messages: "Session: lists the user's messages of the session a fork may start from, each by its entry id.",
	fork: "Session: replaces the session, in the same child, by a new file that holds it up to the user's message named, whose text pi gives back for the composer. pi stops the session's agents: the thread refuses it during a run, while a question waits and while a background agent may be at work (child.ts).",
} as const;

/** The fields of each command a page may send, `type` included. */
const FIELDS: Readonly<Record<keyof typeof COMMANDS, readonly string[]>> = {
	prompt: ["type", "message", "streamingBehavior", "images"],
	abort: ["type"],
	get_messages: ["type"],
	get_commands: ["type"],
	get_state: ["type"],
	get_available_models: ["type"],
	set_model: ["type", "provider", "modelId"],
	get_available_thinking_levels: ["type"],
	set_thinking_level: ["type", "level"],
	get_session_stats: ["type"],
	compact: ["type", "customInstructions"],
	set_session_name: ["type", "name"],
	get_fork_messages: ["type"],
	fork: ["type", "entryId"],
};
/** pi's thinking levels (`ThinkingLevel` of pi-agent-core), in their order. */
export const THINKING_LEVELS: readonly string[] = Object.freeze(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
/** The characters of a provider's name, of a model's id or of its name the page names or is given. */
export const MAX_MODEL_NAME = 256;
/** The models of pi's list the page is given at most: the others are counted. */
export const MAX_MODELS = 1000;
/** The characters of a session's name, and of the id of an entry of the session, at most. */
export const MAX_SESSION_NAME = 256;
export const MAX_ENTRY_ID = 256;
/** The user's messages a fork may start from that a page is given at most, the last ones, each cut to FORK_PREVIEW characters; the others are counted. */
export const MAX_FORK_MESSAGES = 200;
export const FORK_PREVIEW = 512;
/** The characters of the text pi gives back after a fork, for the composer, at most: what a message may hold. */
export const MAX_FORK_TEXT = 128_000;
/** The characters of the instructions a compaction is given at most. */
export const MAX_INSTRUCTIONS = 2000;
/** How pi takes a message that comes during a run: delivered after the current turn, or once the run would end. */
export const STREAMING = new Set(["steer", "followUp"]);
/** The types of an image a page sends, each with the bytes its file starts with. */
export const IMAGE_TYPES: ReadonlyMap<string, readonly number[]> = new Map([
	["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
	["image/jpeg", [0xff, 0xd8, 0xff]],
]);
/** Base64 as `btoa` writes it: the 64 characters by fours, the last four padded. */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * The images of a message, rebuilt field by field: one to MAX_IMAGES of them, each a PNG or a
 * JPEG in base64 whose bytes start as its type says, IMAGES_BASE64 characters of base64 together
 * at most. Their sizes are checked before any data is read.
 */
function imagesOf(value: unknown): { type: "image"; data: string; mimeType: string }[] {
	if (!Array.isArray(value) || value.length === 0) throw new GuiError(400, "images.invalid");
	if (value.length > MAX_IMAGES) throw new GuiError(400, "images.tooMany", { max: MAX_IMAGES });
	let total = 0;
	for (const image of value) {
		if (!object(image) || Object.keys(image).sort().join(",") !== "data,mimeType,type" || image.type !== "image" || typeof image.data !== "string") throw new GuiError(400, "image.invalid");
		total += image.data.length;
	}
	if (total > IMAGES_BASE64) throw new GuiError(413, "images.tooLarge");
	return value.map((image: { data: string; mimeType: unknown }) => {
		const magic = IMAGE_TYPES.get(image.mimeType as string);
		if (magic === undefined) throw new GuiError(400, "image.type");
		if (image.data.length === 0 || !BASE64.test(image.data)) throw new GuiError(400, "image.notBase64");
		// A file shorter than its type's first bytes differs from them where it has none.
		const head = Buffer.from(image.data.slice(0, 16), "base64");
		if (magic.some((byte, at) => head[at] !== byte)) throw new GuiError(400, "image.notOfType");
		return { type: "image", data: image.data, mimeType: image.mimeType as string };
	});
}

/** A provider's name or a model's id as a page names it: a text of 1 to MAX_MODEL_NAME characters. */
const modelName = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_MODEL_NAME;

/** Only explicit operator controls; free-form Ultracode requests remain ordinary prompts. */
function ultracodeControl(value: unknown): boolean {
 if (typeof value === "string" && value.startsWith("/ultracode ") && workspaceCommand(value.slice(11))) return true;
 if (value === "/ultracode messages") return true;
 if (typeof value === "string" && /^\/ultracode messages (?:show|cancel) [a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value)) return true;
 if (typeof value === "string" && /^\/ultracode messages resend [a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12} [A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(value)) return true;
 if (value === "/ultracode status" || value === "/ultracode stop" || value === "/ultracode resume" || value === "/ultracode tasks" || value === "/ultracode context") return true;
 if (typeof value === "string" && /^\/ultracode (?:context|recover) [a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value)) return true;
 if (typeof value === "string" && /^\/ultracode tasks (?:retry|accept) t(?:[1-9]|[1-9][0-9]|1[01][0-9]|12[0-8])$/.test(value)) return true;
 return typeof value === "string" && value.startsWith("/ultracode budget ") && parseBudget(value.slice(18)) !== undefined;
}

/** pi can number an extension command when another one has the same name. */
export function memoryCommandName(name: unknown): name is string {
	return typeof name === "string" && /^memory(?::[1-9]\d*)?$/.test(name);
}

/** Rebuild each command from its fields: a page cannot supply an RPC id or extra options. */
export function forwardedCommand(value: unknown, permissionCommand = "permissions", memoryCommand?: string): Record<string, unknown> {
	if (!object(value) || typeof value.type !== "string") throw new GuiError(400, "command.invalid");
	// RPC bash bypasses tool permission checks; it never reaches a child.
	if (value.type === "bash") throw new GuiError(403, "command.shell");
	if (!Object.hasOwn(COMMANDS, value.type)) throw new GuiError(403, "command.forbidden");
	const fields = FIELDS[value.type as keyof typeof COMMANDS];
	if (Object.keys(value).some((key) => !fields.includes(key))) throw new GuiError(400, "command.field");
	const command: Record<string, unknown> = { type: value.type };
	if (value.type === "prompt") {
		if (typeof value.message !== "string" || !value.message.trim() || value.message.length > 128_000) throw new GuiError(400, "prompt.invalid");
		command.message = value.message;
		if (Object.hasOwn(value, "streamingBehavior")) {
			if (!STREAMING.has(value.streamingBehavior as string)) throw new GuiError(400, "prompt.streaming");
			command.streamingBehavior = value.streamingBehavior;
		}
		if (Object.hasOwn(value, "images")) command.images = imagesOf(value.images);
	}
	if (value.type === "set_model") {
		if (!modelName(value.provider)) throw new GuiError(400, "model.provider");
		if (!modelName(value.modelId)) throw new GuiError(400, "model.id");
		command.provider = value.provider;
		command.modelId = value.modelId;
	}
	if (value.type === "set_thinking_level") {
		if (typeof value.level !== "string" || !THINKING_LEVELS.includes(value.level)) throw new GuiError(400, "thinking.level");
		command.level = value.level;
	}
	// The instructions of a compaction are text for the summary: pi appends them to the prompt
	// that asks the model for it ("Additional focus: …", compaction.ts), and no command is read
	// in them. They carry no `message`, and the slash check below does not apply to them.
	if (value.type === "compact" && Object.hasOwn(value, "customInstructions")) {
		if (typeof value.customInstructions !== "string" || !value.customInstructions.trim() || value.customInstructions.length > MAX_INSTRUCTIONS) throw new GuiError(400, "compact.instructions", { max: MAX_INSTRUCTIONS });
		command.customInstructions = value.customInstructions;
	}
	// A name is text pi writes in the session file, on one line: no command is read in it, and the slash check does not apply to it.
	if (value.type === "set_session_name") {
		if (typeof value.name !== "string" || !value.name.trim() || value.name.length > MAX_SESSION_NAME) throw new GuiError(400, "session.nameInvalid", { max: MAX_SESSION_NAME });
		command.name = value.name;
	}
	if (value.type === "fork") {
		if (typeof value.entryId !== "string" || value.entryId.length === 0 || value.entryId.length > MAX_ENTRY_ID) throw new GuiError(400, "fork.entry");
		command.entryId = value.entryId;
	}
	// Only the server can supply the proven invocation. Never queue this dialog as model input.
	if (command.message === "/memory") {
		if (Object.hasOwn(command, "images") || Object.hasOwn(command, "streamingBehavior")) throw new GuiError(403, "prompt.slash");
		if (!memoryCommandName(memoryCommand)) throw new GuiError(409, "memory.unavailable");
		return { type: "prompt", message: `/${memoryCommand}` };
	}
	// Extension commands execute before model hooks, during a run as well. Only this package's
	// picker and the bounded Ultracode operator controls are exposed: /mode acceptEdits
	// would otherwise change the mode without a question. Every message is held to this list.
	if (Object.hasOwn(command, "message") && String(command.message).trimStart().startsWith("/") && command.message !== `/${permissionCommand}` && !ultracodeControl(command.message)) throw new GuiError(403, "prompt.slash");
	return command;
}

export type ModelSeen = { provider: string; id: string; name: string; reasoning: boolean };
/** A count pi gives, or null when it gives none: a finite number that is not negative. */
const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
/** A session's name pi gives, or null when it has none a page could show. */
const sessionNameOf = (value: unknown): string | null => (typeof value === "string" && value.length > 0 && value.length <= MAX_SESSION_NAME ? value : null);
/** A thinking level pi gives, or null when it is none of pi's. */
const levelOf = (value: unknown): string | null => (typeof value === "string" && THINKING_LEVELS.includes(value) ? value : null);

/**
 * A model as a page is given it: its provider, id and name, and whether it reasons. Nothing
 * else of what pi holds of a model reaches a page: its address and its headers, which may carry
 * a key, stay on the server. A model whose provider or id is no text a page could name back is
 * none.
 */
export function modelOf(value: unknown): ModelSeen | null {
	if (!object(value) || !modelName(value.provider) || !modelName(value.id)) return null;
	return { provider: value.provider, id: value.id, name: typeof value.name === "string" && value.name.length > 0 && value.name.length <= MAX_MODEL_NAME ? value.name : value.id, reasoning: value.reasoning === true };
}

/**
 * What a page, and the thread's state, are given of pi's answer to a command: for the commands
 * of the model, of the thinking level, of the session and of a compaction, the fields they draw,
 * each of its type, and nothing else; for the others, the answer as pi gives it.
 */
export function answerOf(type: unknown, data: unknown): unknown {
	const given = object(data) ? data : {};
	switch (type) {
		case "get_available_models": {
			const listed = Array.isArray(given.models) ? given.models : [];
			const models = listed.slice(0, MAX_MODELS).map(modelOf).filter((model) => model !== null);
			return { models, hidden: listed.length - models.length };
		}
		case "set_model":
			return modelOf(data);
		case "get_state":
			return { model: modelOf(given.model), thinkingLevel: levelOf(given.thinkingLevel), isStreaming: given.isStreaming === true, isCompacting: given.isCompacting === true, messageCount: count(given.messageCount), pendingMessageCount: count(given.pendingMessageCount), sessionName: sessionNameOf(given.sessionName) };
		case "get_available_thinking_levels":
			return { levels: (Array.isArray(given.levels) ? given.levels : []).filter((level, index, levels) => levelOf(level) !== null && levels.indexOf(level) === index) };
		case "get_session_stats": {
			const tokens = object(given.tokens) ? given.tokens : {};
			const usage = object(given.contextUsage) && count(given.contextUsage.contextWindow) !== null ? { tokens: count(given.contextUsage.tokens), contextWindow: count(given.contextUsage.contextWindow), percent: count(given.contextUsage.percent) } : null;
			return { tokens: { input: count(tokens.input), output: count(tokens.output), cacheRead: count(tokens.cacheRead), cacheWrite: count(tokens.cacheWrite), total: count(tokens.total) }, cost: count(given.cost), contextUsage: usage };
		}
		case "compact":
			return { tokensBefore: count(given.tokensBefore), estimatedTokensAfter: count(given.estimatedTokensAfter) };
		case "get_fork_messages": {
			const listed = Array.isArray(given.messages) ? given.messages : [];
			const messages = listed.slice(-MAX_FORK_MESSAGES).flatMap((message) => (object(message) && typeof message.entryId === "string" && message.entryId.length > 0 && message.entryId.length <= MAX_ENTRY_ID && typeof message.text === "string" ? [{ entryId: message.entryId, text: message.text.slice(0, FORK_PREVIEW) }] : []));
			return { messages, hidden: listed.length - messages.length };
		}
		case "fork":
			return { text: typeof given.text === "string" ? given.text.slice(0, MAX_FORK_TEXT) : "", cancelled: given.cancelled === true };
		case "set_thinking_level":
		case "set_session_name":
			return undefined;
		default:
			return data;
	}
}
