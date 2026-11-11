/**
 * State of this pi process that outlives a session: /new, /resume and /reload each build new
 * instances of the extensions. It is shared by the permission extension, which owns the mode
 * and the grants, and the subagent extension, which hands them to the agents it starts.
 *
 * It lives on globalThis and deliberately not in the environment: an environment variable is
 * set by whoever starts the process and inherited by every command the agent runs, so a
 * second pi started from the agent's shell would take it for its own.
 */

import { renameSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import type { Mode } from "./modes.ts";

export interface ProcessState {
	/** The permission mode the user last chose in this process. */
	mode: Mode | undefined;
	/** Allow rules granted "for this session", as written. */
	sessionAllow: string[];
	/** The team directory this process created for its subagents. Only its creator publishes to it. */
	teamDir: string | undefined;
}

export function processState(): ProcessState {
	const holder = globalThis as { [key: symbol]: ProcessState | undefined };
	const key = Symbol.for("pi-claw.state");
	holder[key] ??= { mode: undefined, sessionAllow: [], teamDir: undefined };
	return holder[key];
}

/** Name of the file, in a team directory, that holds the mode of the session the user talks to. */
export const MODE_FILE = "mode";

/**
 * Publish the mode to the agents of a team. The file is replaced in one step, so that a
 * reader never sees it half written. Throws when it cannot be written; the agents then read
 * nothing valid and fall back to read-only.
 */
export function publishMode(teamDir: string, mode: Mode): void {
	const target = path.join(teamDir, MODE_FILE);
	const draft = `${target}.${process.pid}.tmp`;
	writeFileSync(draft, mode, "utf8");
	renameSync(draft, target);
}
