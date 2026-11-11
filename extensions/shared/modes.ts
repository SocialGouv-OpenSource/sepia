/**
 * Permission modes, and which of two is the stricter. Shared by the permission extension,
 * which enforces a mode, and the subagent extension, which hands one to a child.
 */

export const MODES = ["default", "acceptEdits", "plan", "auto", "bypass"] as const;
export type Mode = (typeof MODES)[number];

export function isMode(value: unknown): value is Mode {
	return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

/** From the mode that allows least to the one that allows most. */
const BY_STRICTNESS: readonly Mode[] = ["plan", "default", "acceptEdits", "auto", "bypass"];

/** The mode that allows less. A child, or a restored session, never ends up looser than this. */
export function stricterMode(a: Mode, b: Mode): Mode {
	return BY_STRICTNESS.indexOf(a) <= BY_STRICTNESS.indexOf(b) ? a : b;
}
