import { IMAGES_BASE64, MAX_IMAGES } from "./page/bounds.js";

export class GuiError extends Error {
	status: number;
	constructor(status: number, message: string) { super(message); this.status = status; }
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
} as const;

/** The fields of each command a page may send, `type` included. */
const FIELDS: Readonly<Record<keyof typeof COMMANDS, readonly string[]>> = {
	prompt: ["type", "message", "streamingBehavior", "images"],
	abort: ["type"],
	get_messages: ["type"],
	get_commands: ["type"],
};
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
	if (!Array.isArray(value) || value.length === 0) throw new GuiError(400, "Images invalides.");
	if (value.length > MAX_IMAGES) throw new GuiError(400, `Un message porte ${MAX_IMAGES} images au plus.`);
	let total = 0;
	for (const image of value) {
		if (!object(image) || Object.keys(image).sort().join(",") !== "data,mimeType,type" || image.type !== "image" || typeof image.data !== "string") throw new GuiError(400, "Image invalide.");
		total += image.data.length;
	}
	if (total > IMAGES_BASE64) throw new GuiError(413, "Images trop volumineuses pour un message.");
	return value.map((image: { data: string; mimeType: unknown }) => {
		const magic = IMAGE_TYPES.get(image.mimeType as string);
		if (magic === undefined) throw new GuiError(400, "Type d’image refusé : PNG ou JPEG seulement.");
		if (image.data.length === 0 || !BASE64.test(image.data)) throw new GuiError(400, "Image invalide : ses données ne sont pas en base64.");
		// A file shorter than its type's first bytes differs from them where it has none.
		const head = Buffer.from(image.data.slice(0, 16), "base64");
		if (magic.some((byte, at) => head[at] !== byte)) throw new GuiError(400, "Image invalide : son contenu n’est pas du type annoncé.");
		return { type: "image", data: image.data, mimeType: image.mimeType as string };
	});
}

/** Rebuild each command from its fields: a page cannot supply an RPC id or extra options. */
export function forwardedCommand(value: unknown, permissionCommand = "permissions"): Record<string, unknown> {
	if (!object(value) || typeof value.type !== "string") throw new GuiError(400, "Commande invalide.");
	// RPC bash bypasses tool permission checks; it never reaches a child.
	if (value.type === "bash") throw new GuiError(403, "Le shell RPC est interdit.");
	if (!Object.hasOwn(COMMANDS, value.type)) throw new GuiError(403, "Commande RPC interdite.");
	const fields = FIELDS[value.type as keyof typeof COMMANDS];
	if (Object.keys(value).some((key) => !fields.includes(key))) throw new GuiError(400, "Champ RPC interdit.");
	const command: Record<string, unknown> = { type: value.type };
	if (value.type === "prompt") {
		if (typeof value.message !== "string" || !value.message.trim() || value.message.length > 128_000) throw new GuiError(400, "Message invalide ou trop long.");
		command.message = value.message;
		if (Object.hasOwn(value, "streamingBehavior")) {
			if (!STREAMING.has(value.streamingBehavior as string)) throw new GuiError(400, "Mode d’envoi inconnu.");
			command.streamingBehavior = value.streamingBehavior;
		}
		if (Object.hasOwn(value, "images")) command.images = imagesOf(value.images);
	}
	// Extension commands execute before model hooks, during a run as well. Only this package's
	// picker is exposed, without arguments: /mode acceptEdits would otherwise change the mode
	// without a question. Every command that carries a message is held to it.
	if (Object.hasOwn(command, "message") && String(command.message).trimStart().startsWith("/") && command.message !== `/${permissionCommand}`) throw new GuiError(403, "Utilisez le bouton Permissions pour choisir le mode.");
	return command;
}
