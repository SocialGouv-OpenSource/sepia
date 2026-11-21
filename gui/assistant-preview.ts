import type { RecordData } from "./dialogs.ts";

const MAX_BLOCKS = 128;
const MAX_TEXT_BYTES = 32 * 1024;
const object = (value: unknown): RecordData | undefined => typeof value === "object" && value !== null && !Array.isArray(value) ? value as RecordData : undefined;

type Block = { parts: string[]; bytes: number; pending: string; ended: boolean; initial: boolean };

/** A disposable, display-only checkpoint; the final RPC message remains authoritative. */
export class AssistantPreview {
	private blocks = new Map<number, Block>();
	private bytes = 0;
	private active = false;
	private limit?: "truncated" | "incomplete";
	private clippedBlock?: number;

	clear(): void {
		this.blocks.clear();
		this.bytes = 0;
		this.active = false;
		this.limit = undefined;
		this.clippedBlock = undefined;
	}

	start(message: unknown): void {
		this.clear();
		const initial = object(message);
		if (initial?.role !== "assistant") return;
		this.active = true;
		if (!Array.isArray(initial.content)) { this.miss(); return; }
		for (let index = 0; index < initial.content.length && !this.limit; index++) {
			if (index >= MAX_BLOCKS) { this.limit = "truncated"; break; }
			const block = object(initial.content[index]);
			if (block?.type !== "text") continue;
			if (typeof block.text !== "string") { this.miss(); break; }
			this.store(index, block.text, false, false);
			const stored = this.blocks.get(index);
			if (stored) stored.initial = true;
		}
	}

	miss(): boolean {
		if (!this.active || this.limit) return false;
		this.limit = "incomplete";
		return true;
	}

	update(value: unknown): boolean {
		if (!this.active) return false;
		const event = object(value);
		if (this.limit) {
			// The complete block can restore a prefix omitted from the wire deltas.
			if (this.clippedBlock === undefined || event?.type !== "text_end" || event.contentIndex !== this.clippedBlock || typeof event.content !== "string") return false;
			const index = this.clippedBlock;
			this.store(index, event.content, false, true);
			this.clippedBlock = undefined;
			return true;
		}
		if (!event || typeof event.type !== "string") return this.miss();
		if (["thinking_start", "thinking_delta", "thinking_end", "toolcall_start", "toolcall_delta", "toolcall_end"].includes(event.type)) return false;
		const index = event.contentIndex;
		if (typeof index !== "number" || !Number.isInteger(index) || index < 0) return this.miss();
		if (index >= MAX_BLOCKS) { this.limit = "truncated"; return true; }
		const block = this.blocks.get(index);
		if (event.type === "text_start" && !block) return this.store(index, "", false, false);
		if (event.type === "text_start" && block?.initial && !block.ended) return false;
		if (event.type === "text_delta" && block && !block.ended && typeof event.delta === "string") {
			// An initial snapshot may already include these deltas. The block's end is authoritative.
			return block.initial && (block.bytes > 0 || block.pending !== "") ? false : this.store(index, event.delta, true, false);
		}
		if (event.type === "text_end" && block && !block.ended && typeof event.content === "string") return this.store(index, event.content, false, true);
		return this.miss();
	}

	private store(index: number, text: string, append: boolean, ended: boolean): boolean {
		const previous = this.blocks.get(index);
		const parts = append && previous ? previous.parts : [];
		const keptBytes = append ? previous?.bytes ?? 0 : 0;
		let pending = "";
		if (append) text = (previous?.pending ?? "") + text;
		const last = text.charCodeAt(text.length - 1);
		if (!ended && last >= 0xd800 && last <= 0xdbff) {
			pending = text.slice(-1);
			text = text.slice(0, -1);
		}
		const otherBytes = this.bytes - (previous?.bytes ?? 0);
		const available = MAX_TEXT_BYTES - otherBytes - keptBytes;
		let added = Buffer.byteLength(text);
		if (added > available) {
			this.limit = "truncated";
			if (!ended) this.clippedBlock = index;
			pending = "";
			let units = 0;
			added = 0;
			for (const character of text) {
				const width = Buffer.byteLength(character);
				if (added + width > available) break;
				added += width;
				units += character.length;
			}
			text = text.slice(0, units);
		}
		const bytes = keptBytes + added;
		this.bytes = otherBytes + bytes;
		if (text !== "") parts.push(text);
		this.blocks.set(index, { parts, bytes, pending, ended, initial: false });
		return true;
	}

	snapshot(): RecordData | undefined {
		if (!this.active) return undefined;
		const blocks = [...this.blocks].sort(([a], [b]) => a - b).map(([, block]) => block.parts.join("")).filter(Boolean);
		if (!blocks.length && !this.limit) return undefined;
		return { type: "assistant_preview", blocks, ...(this.limit ? { limit: this.limit } : {}) };
	}
}
