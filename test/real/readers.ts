/**
 * What the sessions against a real model read, apart from running them, so that each guard has a
 * unit test (test/real-sessions-readers.test.ts): the error of a session's last answer, a session
 * file that cannot be read, and the names of a provider's credential variables without their values.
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
