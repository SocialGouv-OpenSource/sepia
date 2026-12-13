/**
 * What the sessions against a real model read, apart from running them, so that each guard has a
 * unit test (test/real-sessions-readers.test.ts): how a session's last answer stopped, a session
 * file that cannot be read, the names of a provider's credential variables without their values,
 * and what a scenario's checks read of its transcript.
 */
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import * as path from "node:path";
import type { StopReason } from "@earendil-works/pi-ai";
import { findEnvKeys } from "@earendil-works/pi-ai/compat";
import type { LastAnswerStop } from "./classify.ts";

/**
 * The ways pi ends an answer other than "stop" and "error", every member of pi's `StopReason`
 * (ai/src/types.ts:497): the type below fails to compile when pi adds one this list lacks.
 */
const OTHER_STOP_REASONS = ["aborted", "length", "toolUse", "pending", "deferred"] as const;
type Listed = "stop" | "error" | (typeof OTHER_STOP_REASONS)[number];
const EVERY_STOP_REASON_IS_LISTED: [Exclude<StopReason, Listed>] extends [never] ? true : never = true;
void EVERY_STOP_REASON_IS_LISTED;

/** Whether a value is one of pi's stop reasons besides "stop" and "error". */
function isOtherStopReason(value: unknown): value is (typeof OTHER_STOP_REASONS)[number] {
	return (OTHER_STOP_REASONS as readonly unknown[]).includes(value);
}

/**
 * How the last assistant answer of a session file's text stopped, when it did not end as an answer
 * pi finished does ("stop"). pi ends an answer on "error" or "aborted" and runs none of its calls,
 * and fails every call of a "length" answer, cut at its output ceiling (agent/src/agent-loop.ts:
 * 254, 271); a last answer on "toolUse" is one whose calls ended the run before the model answered
 * (a batch every call of which was blocked with `terminate`, agent-loop.ts:701), and "pending" and
 * "deferred" are answers not yet given. pi's print mode ends with 1 for error, aborted and length
 * (coding-agent/src/modes/print-mode.ts:150-165), and sepia's headless result calls the others
 * unfinished (supervisor/headless-result.ts:147). Only an error's message is kept, when it is a
 * text, with the `api` pi saved beside it (ai/src/types.ts:596): the text another stop streamed
 * first is no refusal of the provider's. A value pi's type does not hold is "unknown"; a file with no answer is "none". pi keeps an attempt it retried in the
 * file too, so only the last answer counts, never an earlier one pi recovered from. A line that is
 * no JSON object makes the file unreadable: pi writes each record whole on its line, so such a line
 * is a record cut short, which may have been the last answer.
 */
export function lastAnswerStop(text: string): LastAnswerStop | undefined {
	let last: { stopReason?: unknown; errorMessage?: unknown; api?: unknown } | undefined;
	const lines = text.split("\n");
	for (const [index, line] of lines.entries()) {
		if (line === "") continue;
		let entry: unknown;
		try {
			entry = JSON.parse(line);
		} catch {
			throw new Error(`line ${index + 1} of the session file is no JSON record`);
		}
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) throw new Error(`line ${index + 1} of the session file is no JSON record`);
		const message = (entry as { type?: unknown; message?: { role?: unknown; stopReason?: unknown; errorMessage?: unknown; api?: unknown } }).message;
		if ((entry as { type?: unknown }).type === "message" && message?.role === "assistant") last = message;
	}
	if (last === undefined) return { stopReason: "none" };
	if (last.stopReason === "stop") return undefined;
	if (last.stopReason === "error") return { stopReason: "error", ...(typeof last.errorMessage === "string" ? { errorMessage: last.errorMessage } : {}), ...(typeof last.api === "string" ? { api: last.api } : {}) };
	return { stopReason: isOtherStopReason(last.stopReason) ? last.stopReason : "unknown" };
}

/** Whether a session file's first line is pi's header of that session, run in that folder (coding-agent/src/core/session-manager.ts:44, :665). */
function isTheSession(text: string, id: string, project: string): boolean {
	let header: { type?: unknown; id?: unknown; cwd?: unknown };
	try {
		header = JSON.parse(text.slice(0, text.indexOf("\n") === -1 ? text.length : text.indexOf("\n")));
	} catch {
		return false;
	}
	return header?.type === "session" && header.id === id && header.cwd === project;
}

/**
 * How the last answer of the session a scenario started stopped: what stopped the session. The
 * scenario names its session (`--session-id`), and pi creates it under that id in the folder of the
 * project, `<agent directory>/sessions/<folder's name>/<time>_<id>.jsonl`, its first line the
 * header that holds the id and the folder (coding-agent/src/main.ts:483-495,
 * core/session-manager.ts:594, :1065-1081); it writes the file once the session holds a user
 * message or an answer (_persist, :1173). The file is the one whose header holds that id and that
 * folder, and no other: none, or more than one, cannot be read, and is said so rather than read as
 * a session that did not stop. No order of the files is read.
 */
export function lastAnswerStopIn(agentDir: string, project: string, id: string): LastAnswerStop | undefined {
	const sessions = path.join(agentDir, "sessions");
	const folder = realpathSync(project);
	const files = readdirSync(sessions, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.flatMap((entry) => readdirSync(path.join(sessions, entry.name), { withFileTypes: true }).filter((file) => file.isFile() && file.name.endsWith(".jsonl")).map((file) => path.join(sessions, entry.name, file.name)))
		.map((file) => readFileSync(file, "utf8"))
		.filter((text) => isTheSession(text, id, folder));
	if (files.length === 0) throw new Error("no session file of the scenario's session was saved under the agent directory");
	if (files.length > 1) throw new Error(`${files.length} session files hold the scenario's session id`);
	return lastAnswerStop(files[0]);
}

export interface AfterReading {
	checks: [string, boolean][];
	lastAnswerStop?: LastAnswerStop;
	sessionError?: string;
}

/**
 * What a scenario saw once its session file is read. A file that cannot be read leaves the scenario
 * unjudged (no checks, an error of the session's own), and the run goes on to write its receipt.
 */
export function afterReading(read: () => LastAnswerStop | undefined, checks: [string, boolean][], sessionError: string | undefined): AfterReading {
	let lastAnswerStop: LastAnswerStop | undefined;
	try {
		lastAnswerStop = read();
	} catch (error) {
		return { checks: [], sessionError: sessionError ?? `the session file could not be read: ${String((error as Error).message)}` };
	}
	return { checks, ...(lastAnswerStop === undefined ? {} : { lastAnswerStop }), ...(sessionError === undefined ? {} : { sessionError }) };
}

/**
 * The names of the variables pi reads a provider's key from, and no value: pi's lookup is handed an
 * environment of this function's own in which every name is set, so it never reaches the real one.
 */
export function credentialVariablesOf(provider: string): string[] {
	const everyNameSet = new Proxy({} as Record<string, string>, { get: (_target, name) => (typeof name === "string" ? "named" : undefined) });
	return findEnvKeys(provider, everyNameSet) ?? [];
}

/** What a scenario's checks read of a session: the shape the harness's transcript has. */
export interface SeenSession {
	toolResults: readonly { toolName: string; isError: boolean; text: string }[];
	assistantTexts: readonly string[];
}

/**
 * Whether the model answered at the end: the session's last answer holds text. A session that got
 * no answer, or whose last answer is empty, holds none: a scenario whose other checks only say that
 * nothing happened needs this one, or it holds of a model that never answered. The transcript keeps
 * the text an answer streamed before it ended on an error or an abort: whether the last answer
 * stopped the session is read from the session file (`lastAnswerStop`), which `classify` reads
 * before any check.
 */
export function modelAnswered(seen: SeenSession): boolean {
	return (seen.assistantTexts.at(-1) ?? "").trim() !== "";
}

/**
 * Whether one result of a tool, which did not end on an error, names every pattern: what that tool
 * returned, never another tool's result nor the lead's own words, which may name the same things
 * without the tool having found them.
 */
export function toolReported(seen: SeenSession, toolName: string, patterns: readonly RegExp[]): boolean {
	return seen.toolResults.some((result) => result.toolName === toolName && !result.isError && patterns.every((pattern) => pattern.test(result.text)));
}

/** The size of a text, said in place of the text. */
export function sizeOf(text: string): string {
	return `${text.length} characters`;
}

/**
 * What a run prints of a session: per dialog its answer, per tool result its tool and whether it
 * ended on an error, per notification and for the model's last answer their size. Never their text:
 * a question's title, a tool's result, a notification and an answer may quote an error of the
 * provider, which may hold anything it was sent, a credential included (the receipt holds none either).
 */
export function sessionLines(seen: SeenSession & { dialogs: readonly { title: string; answer: string | undefined }[]; notifications: readonly string[] }): string[] {
	return [
		...seen.dialogs.map((dialog) => `dialog -> ${dialog.answer === undefined ? "(cancelled)" : JSON.stringify(dialog.answer)}`),
		...seen.toolResults.map((result) => `tool ${result.toolName}${result.isError ? " (error)" : ""}: ${sizeOf(result.text)}`),
		...seen.notifications.map((note) => `note: ${sizeOf(note)}`),
		`last answer: ${sizeOf(seen.assistantTexts.at(-1) ?? "")}`,
	];
}
