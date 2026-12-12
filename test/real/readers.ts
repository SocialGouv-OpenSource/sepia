/**
 * What the sessions against a real model read, apart from running them, so that each guard has a
 * unit test (test/real-sessions-readers.test.ts): the error of a session's last answer, a session
 * file that cannot be read, the names of a provider's credential variables without their values,
 * and what a scenario's checks read of its transcript.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import * as path from "node:path";
import { findEnvKeys } from "@earendil-works/pi-ai/compat";

/**
 * The error message of the last assistant answer of a session file's text, when that answer ended on
 * an error. pi keeps an attempt it retried in the file too, so only the last answer counts, never an
 * earlier one pi recovered from. A line that is no JSON is passed over.
 */
export function lastAnswerError(text: string): string | undefined {
	let last: { stopReason?: string; errorMessage?: unknown } | undefined;
	for (const line of text.split("\n")) {
		if (!line.trim()) continue;
		let entry: { message?: { role?: string; stopReason?: string; errorMessage?: unknown } };
		try {
			entry = JSON.parse(line);
		} catch {
			continue;
		}
		if (entry.message?.role === "assistant") last = entry.message;
	}
	return last?.stopReason === "error" && typeof last.errorMessage === "string" ? last.errorMessage : undefined;
}

/** The last answer's error of the newest session file pi saved under an agent directory: what stopped the session. */
export function lastProviderErrorIn(agentDir: string): string | undefined {
	const files = readdirSync(agentDir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
		.map((entry) => path.join(entry.parentPath, entry.name))
		.sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs);
	const newest = files.at(-1);
	return newest === undefined ? undefined : lastAnswerError(readFileSync(newest, "utf8"));
}

export interface AfterReading {
	checks: [string, boolean][];
	lastProviderError?: string;
	sessionError?: string;
}

/**
 * What a scenario saw once its session file is read. A file that cannot be read leaves the scenario
 * unjudged (no checks, an error of the session's own), and the run goes on to write its receipt.
 */
export function afterReading(read: () => string | undefined, checks: [string, boolean][], sessionError: string | undefined): AfterReading {
	let lastProviderError: string | undefined;
	try {
		lastProviderError = read();
	} catch (error) {
		return { checks: [], sessionError: sessionError ?? `the session file could not be read: ${String((error as Error).message)}` };
	}
	return { checks, ...(lastProviderError === undefined ? {} : { lastProviderError }), ...(sessionError === undefined ? {} : { sessionError }) };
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
 * Whether the model answered at the end: the session's last answer holds text. An answer that
 * ended on an error, or a session that got none, holds none: a scenario whose other checks only say
 * that nothing happened needs this one, or it holds of a model that never answered.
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
