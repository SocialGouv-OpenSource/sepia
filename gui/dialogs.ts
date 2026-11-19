import { GuiError, object } from "./protocol.ts";

export type RecordData = Record<string, unknown>;
/** The methods of pi's UI requests that wait for an answer. */
export const QUESTIONS = new Set(["select", "confirm", "input", "editor"]);

/** Questions stay pending across subscribers; only the first may be answered, once. */
export class DialogQueue {
	private pending = new Map<string, { request: RecordData; timer?: ReturnType<typeof setTimeout> }>();
	private closed = false;
	private send: (response: RecordData) => void;
	private changed: () => void;
	constructor(send: (response: RecordData) => void, changed: () => void) { this.send = send; this.changed = changed; }

	add(request: RecordData): boolean {
		if (!QUESTIONS.has(String(request.method)) || typeof request.id !== "string") return false;
		// Taken and not queued: nobody may be shown a question nobody can answer.
		if (this.closed) return true;
		if (this.pending.has(request.id)) return true;
		const id = request.id;
		const entry: { request: RecordData; timer?: ReturnType<typeof setTimeout> } = { request: structuredClone(request) };
		this.pending.set(id, entry);
		if (typeof request.timeout === "number" && request.timeout > 0) {
			entry.request.expiresAt = Date.now() + request.timeout;
			entry.timer = setTimeout(() => this.remove(id, { type: "extension_ui_response", id, cancelled: true }), Math.min(request.timeout, 2_147_483_647));
		}
		this.changed();
		return true;
	}

	replay(): RecordData[] { return [...this.pending.values()].map(({ request }) => structuredClone(request)); }

	answer(value: unknown): void {
		if (!object(value) || value.type !== "extension_ui_response" || typeof value.id !== "string") throw new GuiError(400, "Réponse invalide.");
		const first = this.pending.values().next().value;
		if (!first || first.request.id !== value.id) throw new GuiError(409, "Cette question n’est plus la première en attente.");
		const request = first.request;
		const keys = Object.keys(value).sort().join(",");
		let response: RecordData;
		if (keys === "cancelled,id,type" && value.cancelled === true) response = { type: value.type, id: value.id, cancelled: true };
		else if (keys === "confirmed,id,type" && request.method === "confirm" && typeof value.confirmed === "boolean") response = { type: value.type, id: value.id, confirmed: value.confirmed };
		else if (keys === "id,type,value" && request.method !== "confirm" && typeof value.value === "string" && value.value.length <= 128_000) {
			if (request.method === "select" && (!Array.isArray(request.options) || !request.options.includes(value.value))) throw new GuiError(400, "Choix inconnu.");
			response = { type: value.type, id: value.id, value: value.value };
		} else throw new GuiError(400, "Réponse incompatible avec la question.");
		this.remove(value.id, response);
	}

	private remove(id: string, response: RecordData): void {
		const entry = this.pending.get(id);
		if (!entry) return;
		clearTimeout(entry.timer);
		this.pending.delete(id);
		this.send(response);
		this.changed();
	}

	/** Every question cancelled, and no later one queued: the input that would carry an answer ends. */
	close(): void {
		this.closed = true;
		this.cancelAll();
	}

	cancelAll(): void {
		for (const id of [...this.pending.keys()]) this.remove(id, { type: "extension_ui_response", id, cancelled: true });
	}
}
