import type { RecordData } from "./dialogs.ts";

/** The keys of each kind of entry an extension sets, past which the one set longest ago goes. */
export const MAX_KEYS = 16;
/** The characters of a key, of a tool call's id or of its name: a longer one is not held. */
export const MAX_NAME = 256;
/** The characters of a status kept, past which it is cut and marked. */
export const MAX_STATUS = 4096;
/** The lines of a widget kept, and their characters together, past which it is cut and marked. */
export const MAX_WIDGET_LINES = 256;
export const MAX_WIDGET = 16_384;
/** The tool calls held running, past which the one started longest ago goes. */
export const MAX_CALLS = 64;
/** What marks a text the state cut. */
export const CUT = "…";

type Call = { name: string; state: "started" | "running" };

/** A text cut to `length` characters, a pair of surrogates never split, with the mark after it. */
function cut(text: string, length: number): string {
	if (text.length <= length) return text;
	const last = text.charCodeAt(length - 1);
	return `${text.slice(0, last >= 0xd800 && last <= 0xdbff ? length - 1 : length)}${CUT}`;
}

/** A key, an id or a name the state holds: a string of at most MAX_NAME characters. */
const name = (value: unknown): value is string => typeof value === "string" && value.length <= MAX_NAME;

/** Sets `key` last in `map`, the entry set longest ago leaving once more than `bound` are held. */
function setLast<V>(map: Map<string, V>, key: string, value: V, bound: number): void {
	map.delete(key);
	map.set(key, value);
	if (map.size > bound) map.delete(map.keys().next().value as string);
}

/**
 * What a thread is at, whatever records the server still keeps: the latest status and widget
 * of each key, whether a run goes, the tool calls running and how far, how its child ended.
 * Each part is bounded; a snapshot carries it whole.
 */
export class ThreadState {
	private statuses = new Map<string, string>();
	private widgets = new Map<string, string[]>();
	private running = false;
	private calls = new Map<string, Call>();
	private exit: { code: unknown; signal: unknown } | null = null;

	/** Takes what a record of the thread says of it; a record that says nothing of it changes nothing. */
	take(record: RecordData): void {
		switch (record.type) {
			case "extension_ui_request":
				if (record.method === "setStatus" && name(record.statusKey)) {
					if (typeof record.statusText === "string") setLast(this.statuses, record.statusKey, cut(record.statusText, MAX_STATUS), MAX_KEYS);
					else this.statuses.delete(record.statusKey);
				} else if (record.method === "setWidget" && name(record.widgetKey)) {
					if (Array.isArray(record.widgetLines)) setLast(this.widgets, record.widgetKey, this.lines(record.widgetLines), MAX_KEYS);
					else this.widgets.delete(record.widgetKey);
				}
				return;
			case "agent_start":
				this.running = true;
				return;
			case "tool_execution_start":
			case "tool_execution_update": {
				if (!name(record.toolCallId)) return;
				const call: Call = { name: name(record.toolName) ? record.toolName : "", state: record.type === "tool_execution_start" ? "started" : "running" };
				// A call keeps its place among the others: they stand in the order they started.
				if (this.calls.has(record.toolCallId)) this.calls.set(record.toolCallId, call);
				else setLast(this.calls, record.toolCallId, call, MAX_CALLS);
				return;
			}
			case "tool_execution_end":
				if (typeof record.toolCallId === "string") this.calls.delete(record.toolCallId);
				return;
			case "agent_settled":
				this.running = false;
				this.calls.clear();
				return;
			case "child_exit":
				this.running = false;
				this.calls.clear();
				this.exit = { code: record.code, signal: record.signal };
				return;
		}
	}

	/** The lines of a widget, each a text, cut to MAX_WIDGET_LINES and MAX_WIDGET characters together. */
	private lines(given: unknown[]): string[] {
		const lines: string[] = [];
		let length = 0;
		for (const line of given) {
			const text = typeof line === "string" ? line : String(line);
			if (lines.length === MAX_WIDGET_LINES || length + text.length > MAX_WIDGET) {
				// What room is left takes the start of the line, and the mark says the rest is gone.
				lines.push(lines.length < MAX_WIDGET_LINES && length < MAX_WIDGET ? cut(text, MAX_WIDGET - length) : CUT);
				break;
			}
			lines.push(text);
			length += text.length;
		}
		return lines;
	}

	/** The state as the page is sent it: each kind in the order its entries were last set. */
	snapshot(): RecordData {
		return {
			statuses: [...this.statuses].map(([key, text]) => ({ key, text })),
			widgets: [...this.widgets].map(([key, lines]) => ({ key, lines })),
			running: this.running,
			calls: [...this.calls].map(([id, call]) => ({ id, ...call })),
			exit: this.exit,
		};
	}
}
