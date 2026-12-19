/** The result of a strict headless print session. The worker's pi writes its JSON events on
 * stdout; they are forwarded unchanged, observed through the shared record reader, and once the
 * stream has ended the host writes exactly one trailing record of its own:
 *   {"type":"sepia_result","version":1,"status":…,"exit":…,…}
 * Its `exit` is the status the launcher ends with: 0 completed with no blocked call, 1 a model
 * error, 2 a call blocked for want of an approval, 3 an incomplete or unknown stream, 78–82 a
 * refusal. An interrupted run's record carries no `exit`: the process status (130 for SIGINT, 143
 * for SIGTERM) is the one to read. Once the host has recognised a print invocation, every path
 * that ends it writes exactly one such record (HeadlessTrailer). The observation reads a stream that
 * processes inside the worker can also write to: it describes the run, it is no security verdict. */
import type { Writable } from "node:stream";
import { RecordReader } from "../extensions/shared/record-reader.ts";
import { sessionBasename } from "../gui/session-paths.ts";
import { sessionDiagnostic } from "./native-session.ts";

/** The end of the reason the permission extension gives a call that needs an approval while no
 * interactive session is attached (extensions/permissions/index.ts): what "blocked" counts. */
export const HEADLESS_BLOCK_REASON = " This needs the user's approval and no interactive session is attached.";

export type HeadlessStatus = "completed" | "model_error" | "blocked" | "incomplete" | "interrupted" | "refused";
/** Why a stream is incomplete; the set is closed. */
export type IncompleteReason = "oversized" | "unparsable" | "forged" | "truncated" | "unsettled" | "no_answer" | "unfinished";

/** pi's stop reasons (pi-ai `StopReason`); any other value is reported as "unknown". */
const STOP_REASONS = new Set(["pending", "stop", "length", "toolUse", "error", "aborted", "deferred"]);
/** The stop reasons pi's own print mode ends with status 1 for. */
const MODEL_ERRORS = new Set(["error", "aborted", "length"]);

export interface HeadlessObservation {
	/** Records that parsed as an object with a string `type`. */
	records: number;
	/** Lines that are no such object. */
	unparsable: number;
	/** Records longer than the reader's bound, passed over unread. */
	oversized: number;
	/** Records of the host's own trailing type found inside the worker's stream. */
	forged: number;
	/** Bytes of the stream. */
	bytes: number;
	/** Whether the stream ended on a line feed (an empty stream does). */
	endsWithLineFeed: boolean;
	/** Whether the last `agent_start` was followed by `agent_settled`. */
	settled: boolean;
	/** Whether the most recent settled attempt was aborted. */
	aborted: boolean;
	/** The stop reason of the last completed assistant message since agent_start, or "unknown" for a value outside pi's set. */
	stopReason: string | undefined;
	/** Tool calls blocked because they needed an approval no session could give. */
	blocked: number;
}

/** Whether a `tool_execution_end` record is a call the permission extension blocked for want of an
 * approval: an error whose tool never ran (no `durationMs`) and whose one text is that reason. */
export function blockedForApproval(record: Record<string, unknown>): boolean {
	if (record.isError !== true || record.durationMs !== undefined) return false;
	const content = (record.result as { content?: unknown } | undefined)?.content;
	if (!Array.isArray(content) || content.length !== 1) return false;
	const part = content[0] as { type?: unknown; text?: unknown } | undefined;
	return part?.type === "text" && typeof part.text === "string" && part.text.endsWith(HEADLESS_BLOCK_REASON);
}

/** Observes a pi JSON event stream as it is forwarded, chunk by chunk. */
export class HeadlessObserver {
	private readonly reader: RecordReader;
	private readonly state: HeadlessObservation = { records: 0, unparsable: 0, oversized: 0, forged: 0, bytes: 0, endsWithLineFeed: true, settled: false, aborted: false, stopReason: undefined, blocked: 0 };
	private last = 0x0a;
	private ended = false;

	constructor() {
		this.reader = new RecordReader((line) => this.line(line), () => { this.state.oversized++; });
	}

	write(chunk: Buffer): void {
		if (this.ended) throw new Error("SEPIA_HEADLESS_STREAM_ENDED");
		if (chunk.length === 0) return;
		this.state.bytes += chunk.length;
		this.last = chunk[chunk.length - 1]!;
		this.reader.write(chunk);
	}

	end(): void {
		if (this.ended) return;
		this.ended = true;
		this.state.endsWithLineFeed = this.last === 0x0a;
		this.reader.end();
	}

	observation(): HeadlessObservation {
		return { ...this.state };
	}

	private line(line: string): void {
		let record: unknown;
		try { record = JSON.parse(line); } catch { this.state.unparsable++; return; }
		if (record === null || typeof record !== "object" || Array.isArray(record) || typeof (record as { type?: unknown }).type !== "string") { this.state.unparsable++; return; }
		this.state.records++;
		const event = record as Record<string, unknown>;
		switch (event.type) {
			case "agent_start": this.state.settled = false; this.state.stopReason = undefined; break;
			case "agent_settled": this.state.settled = true; this.state.aborted = event.aborted === true; break;
			case "message_end": {
				const message = event.message as { role?: unknown; stopReason?: unknown } | undefined;
				if (message?.role === "assistant") this.state.stopReason = typeof message.stopReason === "string" && STOP_REASONS.has(message.stopReason) ? message.stopReason : "unknown";
				break;
			}
			case "tool_execution_end": if (blockedForApproval(event)) this.state.blocked++; break;
			case "sepia_result": this.state.forged++; break;
		}
	}
}

/** How the worker's run ended, as the host saw it. */
export type HeadlessEnding =
	| { kind: "exited" }
	| { kind: "interrupted"; signal: "SIGINT" | "SIGTERM" }
	| { kind: "refused"; exit: number; code: string };

export interface HeadlessResult {
	type: "sepia_result";
	version: 1;
	status: HeadlessStatus;
	/** Absent from an interrupted run's record: the process status is the one to read for a signal. */
	exit?: number;
	stopReason: string | null;
	blocked: number;
	records: number;
	session: string | null;
	incomplete?: IncompleteReason;
	code?: string;
}

/** The status a process ends with when a signal stopped it. */
export function signalExit(signal: "SIGINT" | "SIGTERM"): number {
	return signal === "SIGINT" ? 130 : 143;
}

/** The codes a refused record may carry: a controller's, the host's own refusal, a deployment's. */
const REFUSAL_CODE = /^(SEPIA_CONTROLLER_[A-Z]{1,16}|SEPIA_BOOTSTRAP_REFUSED|CONFIG_[A-Z_]{1,32})$/;

/** Why an observed stream that exited cleanly still cannot be trusted to say how the run ended. */
export function incompleteReason(o: HeadlessObservation): IncompleteReason | undefined {
	if (o.oversized > 0) return "oversized";
	if (o.unparsable > 0) return "unparsable";
	if (o.forged > 0) return "forged";
	if (!o.endsWithLineFeed) return "truncated";
	if (!o.settled) return "unsettled";
	if (o.stopReason === undefined) return "no_answer";
	if (o.stopReason !== "stop" && !MODEL_ERRORS.has(o.stopReason)) return "unfinished";
	return undefined;
}

/** The trailing record of a run. Precedence: an untrustworthy stream (3) before a blocked call (2)
 * before a model error (1); only a settled run whose last answer stopped normally is completed. */
export function headlessResult(o: HeadlessObservation, ending: HeadlessEnding, session?: string): HeadlessResult {
	const base = { type: "sepia_result" as const, version: 1 as const, stopReason: o.stopReason ?? null, blocked: o.blocked, records: o.records, session: sessionName(session) };
	if (ending.kind === "interrupted") return { ...base, status: "interrupted" };
	if (ending.kind === "refused") {
		if (!Number.isInteger(ending.exit) || ending.exit < 78 || ending.exit > 82 || !REFUSAL_CODE.test(ending.code)) throw new Error("SEPIA_HEADLESS_REFUSAL_UNKNOWN");
		return { ...base, status: "refused", exit: ending.exit, code: ending.code };
	}
	const incomplete = incompleteReason(o);
	if (incomplete) return { ...base, status: "incomplete", exit: 3, incomplete };
	if (o.blocked > 0) return { ...base, status: "blocked", exit: 2 };
	if (o.aborted || MODEL_ERRORS.has(o.stopReason!)) return { ...base, status: "model_error", exit: 1 };
	return { ...base, status: "completed", exit: 0 };
}

/** The session file's own name, as `--session` takes it back; nothing of the path above it. A name
 * that is no transcript's (`sessionBasename`) is said by no name. */
function sessionName(session: string | undefined): string | null {
	if (session === undefined) return null;
	const name = session.slice(session.lastIndexOf("/") + 1);
	return sessionBasename(name) ? name : null;
}

/** The trailing record as written after the stream: on a line of its own, even after a stream cut
 * mid-line. */
export function resultLine(result: HeadlessResult, o: HeadlessObservation): string {
	return (o.endsWithLineFeed ? "" : "\n") + JSON.stringify(result) + "\n";
}

/** What a run that never wrote a byte was seen to do. */
const NOTHING_SEEN: HeadlessObservation = { records: 0, unparsable: 0, oversized: 0, forged: 0, bytes: 0, endsWithLineFeed: true, settled: false, aborted: false, stopReason: undefined, blocked: 0 };

/** How a failure that ends a recognised print invocation is told in its record: only a code of the
 * closed set, read off the error's own message, never its text otherwise. */
export function refusalOf(error: unknown): HeadlessEnding {
	const message = error instanceof Error ? error.message : "";
	const deployment = /^SEPIA_BOOTSTRAP_REFUSED: (CONFIG_[A-Z_]{1,32})$/.exec(message);
	if (deployment) return { kind: "refused", exit: 78, code: deployment[1]! };
	if (/^SEPIA_CONTROLLER_[A-Z]{1,16}$/.test(message)) return { kind: "refused", exit: sessionDiagnostic(error)?.exit ?? 78, code: message };
	return { kind: "refused", exit: 78, code: "SEPIA_BOOTSTRAP_REFUSED" };
}

/** The one trailing record of a recognised print invocation. Every path that ends such an
 * invocation goes through the same trailer, which writes once: later calls write nothing. */
export class HeadlessTrailer {
	private readonly output: Writable;
	private exit: number | undefined;

	constructor(output: Writable) {
		this.output = output;
	}

	get written(): boolean {
		return this.exit !== undefined;
	}

	/** Writes the record of a run (once) and returns the status the process ends with. */
	end(o: HeadlessObservation, ending: HeadlessEnding, session?: string): number {
		if (this.exit !== undefined) return this.exit;
		const result = headlessResult(o, ending, session);
		this.exit = result.exit ?? (ending.kind === "interrupted" ? signalExit(ending.signal) : 78);
		this.output.write(resultLine(result, o));
		return this.exit;
	}

	/** Writes the record of a failure (once): interrupted when signal was aborted, refused otherwise. */
	failed(error: unknown, signal: AbortSignal | undefined, o: HeadlessObservation = NOTHING_SEEN, session?: string): number {
		if (signal?.aborted) return this.end(o, { kind: "interrupted", signal: signal.reason === "SIGINT" ? "SIGINT" : "SIGTERM" }, session);
		return this.end(o, refusalOf(error), session);
	}
}

/** The internal status the authenticated host ends with for a headless result 1–3, which only
 * the bootstrap and the strict carrier read (bootstrap.HeadlessExit, strictcheck.ResultExit):
 * 83, 84, 85. A plain 1–3 from Node or the bootstrap stays a refusal at every hop. Other statuses
 * are unchanged. */
export function hostExit(exit: number): number {
	return exit >= 1 && exit <= 3 ? 82 + exit : exit;
}
