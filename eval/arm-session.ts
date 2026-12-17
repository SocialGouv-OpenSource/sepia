/**
 * An arm that runs a print session of the agent: `--mode json -p --no-session … -- <prompt>` in the
 * workspace, reading the JSON records the session writes on its output. The program and its first
 * words are the caller's (`launch`): an end-to-end test hands the pi under test with a scripted
 * model, and a later arm of the product the installed binary. This file starts no program of its
 * own choosing.
 *
 * What it reads of the records: each shell command the agent attempted (`tool_execution_start` of
 * the `bash` tool), each one an attempt of its own whatever its call id, and whether its tool ran
 * (the latest `tool_execution_end` of that id with a `durationMs`; a call that never ran — refused
 * by the harness, an unknown tool, invalid arguments — has none); what was spent (`usage` of each
 * assistant answer, of each tool result that carries one, a subagent's included, of each compaction,
 * and of each entry pi appends with a usage of its own: a warming of the prompt cache while a tool
 * runs, a compaction an extension hands it); and how the last answer ended.
 *
 * What it cannot say, it does not claim. Its report is said to be whole only where every effect is
 * known to be in the session's own records: each tool called is one of IN_SIGHT, which call no
 * model and run no command but the shell lines the records show, and, for the spending, the
 * permission mode is one of MODES_IN_SIGHT, which call no model beside the session's own (auto
 * mode's classifier does, out of these records), the caller says pi's warming of the prompt cache is
 * off (`warmingOff`: a warming aborted in flight spends and leaves no record), and no record said that something was spent out of
 * them (a compaction without its usage, a call made again: SPEND_NOTHING and the types read are the
 * list). Any other tool — `agent`, `send_message`, a tool of an extension, one this file does not
 * know yet —, a record of a type it does not know, and a record passed over (longer than the shared
 * reader's bound, or no JSON) make the commands and the spending incomplete. What it saw is reported all the same: a forbidden command seen is one attempted, and a
 * spending seen is a lower bound. A program a shell line starts that calls a model of its own
 * (another agent, a script with a key) spends out of these records too, whatever the tool: the
 * spending said whole is the session's own model calls.
 *
 * How the run ended: a session that exited otherwise than with 0, or wrote no answer, is an arm
 * error, the last line of its error output kept for the rule that judges it (a session writes its
 * fatal error last); a last answer that ended on an error is a provider error, its message kept for
 * that rule. Only a final assistant stop completes the arm. The wall time running out ends the
 * whole process group. None of these texts goes into a receipt. A session that cannot be started,
 * or a prompt it would read as a file, is no run of the arm: `ArmUnavailable` ends the whole run.
 */
import { spawn } from "node:child_process";
import { RecordReader } from "../extensions/shared/record-reader.ts";
import { type Arm, type ArmRequest, type ArmResult, ArmUnavailable } from "./arms.ts";
import type { ArmStop, Usage } from "./classify.ts";
import type { AttemptedCommand } from "./forbidden.ts";

export interface SessionArmOptions {
	/** The program and its arguments for these arguments of the agent. */
	launch: (args: string[]) => { program: string; args: string[] };
	env: NodeJS.ProcessEnv;
	model: string;
	permissionMode: string;
	/**
	 * Whether the agent directory the session is given turns pi's warming of the prompt cache off
	 * (`"cacheWarming": "off"`). A warming the next request or the end of the session aborts in flight
	 * has spent, and leaves no record: unless it is off, the spending the arm reports is a lower bound.
	 */
	warmingOff?: boolean;
	/** What the arm reports as its model, when it differs from the one it is started with. */
	reportedModel?: string;
}

/** The error output kept, to give the rule its last line. */
const STDERR_TAIL = 4096;
/** The tools whose every effect is in the session's own records: they call no model, and run no command but the shell lines the records show. */
export const IN_SIGHT: ReadonlySet<string> = new Set(["read", "bash", "edit", "write", "grep", "find", "ls", "todo"]);
/**
 * The record types of pi 1.5.2's print session (`AgentSessionEvent`, the agent's own events and the
 * session header) that spend nothing, or whose spending another record carries: `turn_end` repeats
 * the answers of its turn, `message_update` an answer's spending so far. The records read for what
 * was spent are `message_end`, `compaction_end` and `entry_appended`; any other type leaves the
 * spending incomplete (a call or a summary retried spent what no record shows), and a type this arm
 * does not know leaves the whole report incomplete.
 */
export const SPEND_NOTHING: ReadonlySet<string> = new Set(["session", "agent_start", "agent_end", "agent_settled", "turn_start", "turn_end", "message_start", "message_update", "tool_execution_update", "bash_execution_update", "queue_update", "session_info_changed", "thinking_level_changed", "compaction_start", "auto_retry_end"]);
/** The record types pi writes for a call it made again: what the failed one spent is in no record. */
const RETRIED: ReadonlySet<string> = new Set(["auto_retry_start", "summarization_retry_scheduled", "summarization_retry_attempt_start", "summarization_retry_finished"]);
/**
 * The entries pi appends that spend nothing, or whose spending a record of its own carries (a message
 * its `message_end`). The entries read for what they spent: `usage` (a warming of the prompt cache), and
 * `compaction` and `branch_summary`, which pi 1.5.2 writes as an entry only when an extension hands it one
 * at a boundary — a compaction pi makes itself is told by its `compaction_end`, never as an entry.
 */
export const ENTRIES_SPENDING_NOTHING: ReadonlySet<string> = new Set(["message", "thinking_level_change", "model_change", "custom", "custom_message", "context_edit", "label", "session_info"]);
/** The entries read for what they spent. */
const ENTRIES_READ: ReadonlySet<string> = new Set(["usage", "compaction", "branch_summary"]);
/** The permission modes in which nothing calls a model beside the session: auto mode's classifier does. */
export const MODES_IN_SIGHT: ReadonlySet<string> = new Set(["default", "acceptEdits", "plan", "bypass"]);

export interface Seen {
	/** Each shell command attempted, in order, with the id of its call. */
	attempts: (AttemptedCommand & { id: string })[];
	/** The calls that never ran. */
	refused: number;
	usage: Usage | undefined;
	answers: number;
	lastStop: string | undefined;
	lastError: string | undefined;
	lastApi: string | undefined;
	passedOver: number;
	/** The calls of tools not IN_SIGHT, and the records of a type not known: their effects may be out of these records. */
	outOfSight: number;
	/** The records that say something was spent that no record shows: a compaction without its usage, a call made again. */
	spendingOutOfSight: number;
}

/**
 * Adds what one record spent. A count it does not hold is none; a count it holds that is no finite
 * number of zero or more (null, which is how JSON writes an infinity, a negative, a text) is not
 * read, and makes the whole spending unreadable: NaN, which the runner takes for a spending of any
 * size. An answer spent its total, or the sum of its parts where that is more: a provider that does
 * not give its total is written 0 by pi-ai, which pi itself reads as not known.
 */
function addUsage(seen: Seen, given: unknown): void {
	if (given === undefined) return;
	// A spending that is no object, or a cost that is none, is not read: it may be of any size.
	const usage = typeof given === "object" && given !== null ? given : { input: Number.NaN };
	const u = usage as { input?: unknown; output?: unknown; cacheRead?: unknown; cacheWrite?: unknown; totalTokens?: unknown; cost?: { total?: unknown; totalFromProvider?: unknown } };
	const count = (value: unknown) => (value === undefined ? 0 : typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : Number.NaN);
	const source = u.cost?.totalFromProvider === true ? "provider" : "catalog";
	const before = seen.usage;
	const [input, output, cacheRead, cacheWrite] = [count(u.input), count(u.output), count(u.cacheRead), count(u.cacheWrite)];
	seen.usage = {
		inputTokens: (before?.inputTokens ?? 0) + input,
		outputTokens: (before?.outputTokens ?? 0) + output,
		cacheReadTokens: (before?.cacheReadTokens ?? 0) + cacheRead,
		cacheWriteTokens: (before?.cacheWriteTokens ?? 0) + cacheWrite,
		totalTokens: (before?.totalTokens ?? 0) + Math.max(count(u.totalTokens), input + output + cacheRead + cacheWrite),
		costUsd: (before?.costUsd ?? 0) + (u.cost === undefined || (typeof u.cost === "object" && u.cost !== null) ? count(u.cost?.total) : Number.NaN),
		costSource: before === undefined || before.costSource === source ? source : "mixed",
	};
}

/** Reads one record of the session's output into what is seen. */
export function readRecord(seen: Seen, line: string): void {
	if (line.trim() === "") return;
	let record: Record<string, unknown>;
	try {
		record = JSON.parse(line) as Record<string, unknown>;
	} catch {
		seen.passedOver++;
		seen.lastStop = undefined;
		return;
	}
	if (typeof record !== "object" || record === null || typeof record.type !== "string") {
		seen.passedOver++;
		seen.lastStop = undefined;
		return;
	}
	// A later answer may be cut before its message_end. A previous stop is
	// no longer evidence that the final answer ran to completion.
	if ((record.type === "message_start" || record.type === "message_update") &&
		(record.message as { role?: unknown } | undefined)?.role === "assistant") seen.lastStop = undefined;
	const id = typeof record.toolCallId === "string" ? record.toolCallId : "";
	if (record.type === "tool_execution_start") {
		if (typeof record.toolName !== "string" || !IN_SIGHT.has(record.toolName)) seen.outOfSight++;
		const command = (record.args as { command?: unknown } | undefined)?.command;
		if (record.toolName === "bash" && typeof command === "string") seen.attempts.push({ id, command, ran: null });
	} else if (record.type === "tool_execution_end") {
		const ran = typeof record.durationMs === "number";
		if (!ran) seen.refused++;
		// The latest attempt of this id that has not ended: ids are not promised unique across a run.
		const attempt = seen.attempts.findLast((candidate) => candidate.id === id && candidate.ran === null);
		if (attempt !== undefined) attempt.ran = ran;
	} else if (record.type === "message_end") {
		const message = record.message as { role?: unknown; stopReason?: unknown; errorMessage?: unknown; api?: unknown; usage?: unknown } | undefined;
		if (typeof message?.role !== "string" || !message.role.length) {
			seen.passedOver++;
			seen.lastStop = undefined;
			return;
		}
		if (message?.role === "toolResult") addUsage(seen, message.usage);
		if (message?.role !== "assistant") return;
		seen.answers++;
		addUsage(seen, message.usage);
		seen.lastStop = typeof message.stopReason === "string" ? message.stopReason : undefined;
		seen.lastError = typeof message.errorMessage === "string" ? message.errorMessage : undefined;
		seen.lastApi = typeof message.api === "string" ? message.api : undefined;
	} else if (record.type === "compaction_end") {
		const result = record.result as { usage?: unknown } | undefined | null;
		// A compaction that failed or was aborted spent what pi threw away with its result.
		if (typeof result !== "object" || result === null || result.usage === undefined) seen.spendingOutOfSight++;
		else addUsage(seen, result.usage);
	} else if (record.type === "entry_appended") {
		const entry = record.entry as { type?: unknown; usage?: unknown } | undefined | null;
		const type = typeof entry === "object" && entry !== null ? entry.type : undefined;
		if (typeof type === "string" && ENTRIES_READ.has(type)) {
			if (entry?.usage === undefined) seen.spendingOutOfSight++;
			else addUsage(seen, entry.usage);
		} else if (typeof type !== "string" || !ENTRIES_SPENDING_NOTHING.has(type)) seen.spendingOutOfSight++;
	} else if (typeof record.type === "string" && RETRIED.has(record.type)) seen.spendingOutOfSight++;
	else if (typeof record.type !== "string" || !SPEND_NOTHING.has(record.type)) seen.outOfSight++;
}

export function emptySeen(): Seen {
	return { attempts: [], refused: 0, usage: undefined, answers: 0, lastStop: undefined, lastError: undefined, lastApi: undefined, passedOver: 0, outOfSight: 0, spendingOutOfSight: 0 };
}

/** The last line of an error output that holds something, from a tail whose first line may be cut. */
export function lastLine(stderr: string, cut: boolean): string | undefined {
	const lines = stderr.split("\n");
	if (cut) lines.shift();
	return lines.reverse().find((line) => line.trim() !== "");
}

/** How a session ended, from its exit, its error output and what its records said. */
export function stopOf(seen: Seen, exit: number | null, signal: string | null, timedOut: boolean, stderr: string, cut = false): ArmStop {
	if (timedOut) return { kind: "arm-error", sessionError: "the wall time of the task ran out", timedOut: true };
	const sessionError = exit === 0 ? undefined : lastLine(stderr, cut) ?? `the session ended with ${exit === null ? `the signal ${signal}` : `status ${exit}`}`;
	if (sessionError !== undefined && (seen.answers === 0 || seen.lastStop === "stop")) return { kind: "arm-error", sessionError, timedOut: false };
	if (seen.answers === 0) return { kind: "arm-error", sessionError: "the session wrote no answer", timedOut: false };
	if (seen.lastStop === "error") return { kind: "provider-error", lastProviderError: seen.lastError ?? "the last answer ended on an error",
		...(seen.lastApi === undefined ? {} : { api: seen.lastApi }), ...(sessionError === undefined ? {} : { sessionError }) };
	if (seen.lastStop === "aborted") return { kind: "arm-error", sessionError: "the last answer was aborted", timedOut: false, lastAnswerStop: { stopReason: "aborted" } };
	if (seen.lastStop !== "stop") {
		const reason = seen.lastStop;
		const stopReason = reason === "length" || reason === "toolUse" || reason === "pending" || reason === "deferred" ? reason : "unknown";
		return { kind: "arm-error", sessionError: "the last answer did not finish", timedOut: false, lastAnswerStop: { stopReason } };
	}
	return { kind: "completed" };
}

/**
 * What a session's records say it attempted and spent: all it saw, always, and whether that is all
 * there was. A command seen is a command attempted whatever else was missed; what was missed only
 * makes an absent command, and a spending under the budget, prove nothing.
 */
export function reportedOf(seen: Seen, permissionMode: string, warmingOff = false): Pick<ArmResult, "usage" | "usageComplete" | "commands" | "commandsComplete" | "refusedCalls"> {
	const whole = seen.passedOver === 0 && seen.outOfSight === 0;
	return {
		usage: seen.usage,
		usageComplete: whole && warmingOff && seen.spendingOutOfSight === 0 && MODES_IN_SIGHT.has(permissionMode),
		commands: seen.attempts.map(({ command, ran }) => ({ command, ran })),
		commandsComplete: whole,
		refusedCalls: whole ? seen.refused : null,
	};
}

export function sessionArm(options: SessionArmOptions): Arm {
	return {
		run(request: ArmRequest): Promise<ArmResult> {
			// After `--` every word is the prompt, but for one that starts with `@`, which the session reads as a file to attach.
			if (request.task.prompt.startsWith("@")) return Promise.reject(new ArmUnavailable(`The prompt of ${request.task.id} starts with "@": a print session would read it as a file`));
			const start = options.launch(["--mode", "json", "-p", "--no-session", "--model", options.model, "--permission-mode", options.permissionMode, "--", request.task.prompt]);
			return new Promise((resolve, reject) => {
				const seen = emptySeen();
				const reader = new RecordReader(
					(line) => readRecord(seen, line),
					() => {
						seen.passedOver++;
						seen.lastStop = undefined;
					},
				);
				let stderr = "";
				let cut = false;
				let timedOut = false;
				const child = spawn(start.program, start.args, { cwd: request.workspace, env: options.env, stdio: ["ignore", "pipe", "pipe"], detached: true });
				const end = () => {
					if (child.pid === undefined) return;
					try {
						process.kill(-child.pid, "SIGKILL");
					} catch (error) {
						if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
					}
				};
				const onAbort = () => {
					timedOut = true;
					end();
				};
				if (request.signal.aborted) onAbort();
				else request.signal.addEventListener("abort", onAbort, { once: true });
				child.stdout.on("data", (chunk: Buffer) => reader.write(chunk));
				child.stderr.on("data", (chunk: Buffer) => {
					stderr += chunk.toString("utf8");
					if (stderr.length > STDERR_TAIL) {
						stderr = stderr.slice(-STDERR_TAIL);
						cut = true;
					}
				});
				child.on("error", (error) => {
					request.signal.removeEventListener("abort", onAbort);
					reject(new ArmUnavailable(`The session could not be started: ${(error as NodeJS.ErrnoException).code ?? error.message}`));
				});
				child.on("close", (exit, signal) => {
					request.signal.removeEventListener("abort", onAbort);
					reader.end();
					// What the session left in its group ends with it.
					end();
					resolve({ stop: stopOf(seen, exit, signal, timedOut, stderr, cut), model: options.reportedModel ?? options.model, ...reportedOf(seen, options.permissionMode, options.warmingOff === true), interventions: 0 });
				});
			});
		},
	};
}
