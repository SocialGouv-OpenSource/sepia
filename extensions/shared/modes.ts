/**
 * Permission modes, and which of two is the stricter. Shared by the permission extension,
 * which enforces a mode, and the subagent extension, which hands one to a child.
 */

export const MODES = ["default", "acceptEdits", "plan", "auto", "bypass"] as const;
export type Mode = (typeof MODES)[number];

export function isMode(value: unknown): value is Mode {
	return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

/**
 * The mode a session starts in. What was asked for at launch (a flag, or for a subagent its
 * caller's mode) stands in for the configured default. The mode the session was last left in
 * can tighten that, never loosen it: a session file is not protected like the configuration
 * is, and a program that replays the launch flag at every start must not undo what the user
 * chose since.
 */
export function startingMode(requested: Mode | undefined, configured: Mode, restored: Mode | undefined): Mode {
	const base = requested ?? configured;
	return restored ? stricterMode(base, restored) : base;
}

/** From the mode that allows least to the one that allows most. */
const BY_STRICTNESS: readonly Mode[] = ["plan", "default", "acceptEdits", "auto", "bypass"];

/** The mode that allows less. A child, or a restored session, never ends up looser than this. */
export function stricterMode(a: Mode, b: Mode): Mode {
	return BY_STRICTNESS.indexOf(a) <= BY_STRICTNESS.indexOf(b) ? a : b;
}
