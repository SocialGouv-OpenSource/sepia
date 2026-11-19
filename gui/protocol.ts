export class GuiError extends Error {
	status: number;
	constructor(status: number, message: string) { super(message); this.status = status; }
}

export function object(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The deliberately small subset of RpcCommand in pi's modes/rpc/rpc-types.ts. */
export const COMMANDS = {
	prompt: "Prompting: sends text through AgentSession and the extension's permission hooks.",
	abort: "Prompting: interrupts the current agent run; no shell is started.",
	get_messages: "Messages: reads the conversation for initial display and reconnection.",
	get_commands: "Commands: reads registered commands, including their source paths for the trust proof.",
} as const;

/** Rebuild each command from its fields: a page cannot supply an RPC id or extra options. */
export function forwardedCommand(value: unknown, permissionCommand = "permissions"): Record<string, unknown> {
	if (!object(value) || typeof value.type !== "string") throw new GuiError(400, "Commande invalide.");
	// RPC bash bypasses tool permission checks; it never reaches a child.
	if (value.type === "bash") throw new GuiError(403, "Le shell RPC est interdit.");
	if (!Object.hasOwn(COMMANDS, value.type)) throw new GuiError(403, "Commande RPC interdite.");
	const fields = value.type === "prompt" ? ["type", "message"] : ["type"];
	if (Object.keys(value).some((key) => !fields.includes(key))) throw new GuiError(400, "Champ RPC interdit.");
	if (value.type !== "prompt") return { type: value.type };
	if (typeof value.message !== "string" || !value.message.trim() || value.message.length > 128_000) throw new GuiError(400, "Message invalide ou trop long.");
	// Extension commands execute before model hooks. Only this package's picker is exposed,
	// without arguments: /mode acceptEdits would otherwise change the mode without a question.
	if (value.message.trimStart().startsWith("/") && value.message !== `/${permissionCommand}`) throw new GuiError(403, "Utilisez le bouton Permissions pour choisir le mode.");
	return { type: "prompt", message: value.message };
}
