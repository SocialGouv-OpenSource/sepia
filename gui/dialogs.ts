import { GuiError, object } from "./protocol.ts";
import { QUESTION_KEY, questionIn, matchesQuestion, type QuestionPresentation } from "../extensions/shared/question-presentation.ts";

export type RecordData = Record<string, unknown>;
/** The methods of pi's UI requests that wait for an answer. */
export const QUESTIONS = new Set(["select", "confirm", "input", "editor"]);
/**
 * The bytes of JSON the pending questions of a thread hold together. Every snapshot carries
 * them whole, and a snapshot stays under the cut of a page that does not read: a question that
 * would pass this is refused, as one too long to be read is.
 */
export const MAX_PENDING_BYTES = 4_000_000;

type Entry = { request: RecordData; bytes: number; timer?: ReturnType<typeof setTimeout> };

/** Questions stay pending across subscribers; only the first may be answered, once. */
export class DialogQueue {
	private pending = new Map<string, Entry>();
	private bytes = 0;
	private closed = false;
	private presentation?: QuestionPresentation;
	private send: (response: RecordData) => void;
	private changed: () => void;
	private refused: (request: RecordData) => void;
	/** `refused` is told of a question refused for what the pending ones would hold with it, once pi is answered. */
	constructor(send: (response: RecordData) => void, changed: () => void, refused: (request: RecordData) => void) { this.send = send; this.changed = changed; this.refused = refused; }

	add(request: RecordData): boolean {
		if (request.method === "setWidget" && request.widgetKey === QUESTION_KEY) {
			this.presentation = this.closed ? undefined : questionIn(request.widgetLines);
			return true;
		}
		if (request.method === "notify") {
			delete request.sepiaPresentation;
			const presentation = this.presentation;
			this.presentation = undefined;
			if (!this.closed && presentation !== undefined && matchesQuestion(request, presentation)) request.sepiaPresentation = presentation;
			return false;
		}
		if (!QUESTIONS.has(String(request.method)) || typeof request.id !== "string") return false;
		const presentation = this.presentation;
		this.presentation = undefined;
		// Taken and not queued: nobody may be shown a question nobody can answer.
		if (this.closed) return true;
		if (this.pending.has(request.id)) return true;
		const id = request.id;
		const entry: Entry = { request: structuredClone(request), bytes: 0 };
		// Only the reserved channel can attach a presentation, never a field of an arbitrary UI request.
		delete entry.request.sepiaPresentation;
		if (presentation !== undefined && matchesQuestion(request, presentation)) entry.request.sepiaPresentation = presentation;
		if (typeof request.timeout === "number" && request.timeout > 0) {
			entry.request.expiresAt = Date.now() + request.timeout;
			entry.timer = setTimeout(() => this.remove(id, { type: "extension_ui_response", id, cancelled: true }), Math.min(request.timeout, 2_147_483_647));
		}
		// Measured as it is replayed, its deadline included.
		entry.bytes = Buffer.byteLength(JSON.stringify(entry.request));
		if (this.bytes + entry.bytes > MAX_PENDING_BYTES) {
			clearTimeout(entry.timer);
			this.send({ type: "extension_ui_response", id, cancelled: true });
			this.refused(entry.request);
			return true;
		}
		this.pending.set(id, entry);
		this.bytes += entry.bytes;
		this.changed();
		return true;
	}

	replay(): RecordData[] { return [...this.pending.values()].map(({ request }) => structuredClone(request)); }

	/** How many questions wait for an answer, without copying them. */
	get waiting(): number { return this.pending.size; }

	answer(value: unknown): void {
		if (!object(value) || value.type !== "extension_ui_response" || typeof value.id !== "string") throw new GuiError(400, "answer.invalid");
		const first = this.pending.values().next().value;
		if (!first || first.request.id !== value.id) throw new GuiError(409, "answer.notFirst");
		const request = first.request;
		const keys = Object.keys(value).sort().join(",");
		let response: RecordData;
		if (keys === "cancelled,id,type" && value.cancelled === true) response = { type: value.type, id: value.id, cancelled: true };
		else if (keys === "confirmed,id,type" && request.method === "confirm" && typeof value.confirmed === "boolean") response = { type: value.type, id: value.id, confirmed: value.confirmed };
		else if (keys === "id,type,value" && request.method !== "confirm" && typeof value.value === "string" && value.value.length <= 128_000) {
			if (request.method === "select" && (!Array.isArray(request.options) || !request.options.includes(value.value))) throw new GuiError(400, "answer.unknownChoice");
			response = { type: value.type, id: value.id, value: value.value };
		} else throw new GuiError(400, "answer.mismatch");
		this.remove(value.id, response);
	}

	/** Cancel one host-owned question without affecting worker dialogs. */
	cancel(id:string):void {this.remove(id,{type:"extension_ui_response",id,cancelled:true});}
	private remove(id: string, response: RecordData): void {
		const entry = this.pending.get(id);
		if (!entry) return;
		clearTimeout(entry.timer);
		this.pending.delete(id);
		this.bytes -= entry.bytes;
		this.send(response);
		this.changed();
	}

	/** Every question cancelled, and no later one queued: the input that would carry an answer ends. */
	close(): void {
		this.closed = true;
		this.cancelAll();
	}

	cancelAll(): void {
		this.presentation = undefined;
		for (const id of [...this.pending.keys()]) this.remove(id, { type: "extension_ui_response", id, cancelled: true });
	}
}
