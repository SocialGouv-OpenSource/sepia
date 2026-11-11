/**
 * Environment variables that carry harness state from an agent to the agents it starts. The
 * caller sets them on the child it starts; they are not kept in the caller's own environment,
 * where every command it runs would inherit them.
 */

/** Name of this agent inside its team. Unset in the session the user talks to. */
export const ENV_AGENT_NAME = "PI_CLAW_AGENT_NAME";
/** Permission mode the agent starts in. */
export const ENV_PERMISSION_MODE = "PI_CLAW_PERMISSION_MODE";
/** JSON list of allow rules granted for the session. */
export const ENV_SESSION_ALLOW = "PI_CLAW_SESSION_ALLOW";
/** Directory of the team mailbox shared by an agent and its subagents. */
export const ENV_TEAM_DIR = "PI_CLAW_TEAM_DIR";
/**
 * Root of the project the user's session works in. A subagent started in a subdirectory keeps
 * this as its workspace and takes the project's rules from here.
 */
export const ENV_PROJECT_ROOT = "PI_CLAW_PROJECT_ROOT";
/** How many agents sit between this one and the user. */
export const ENV_DEPTH = "PI_CLAW_DEPTH";

/** The variables above that carry a caller's state, as opposed to the agent's own name. */
export const HARNESS_STATE_VARIABLES = [ENV_PERMISSION_MODE, ENV_SESSION_ALLOW, ENV_TEAM_DIR, ENV_PROJECT_ROOT, ENV_DEPTH] as const;

/** Name of the agent the user talks to. */
export const LEAD_AGENT_NAME = "lead";

export function currentAgentName(): string {
	return process.env[ENV_AGENT_NAME] || LEAD_AGENT_NAME;
}

/** What tells whether the user is looking at pi's own terminal interface. */
export interface ScreenFacts {
	isPi: boolean;
	electron: boolean;
	/** pi runs its terminal interface: the mode pi itself reports, not what its output is connected to. */
	tui: boolean;
	subagent: boolean;
}

/**
 * Whether the user's screen shows this session's tool calls as pi's terminal interface draws
 * them: the diff of an edit, the plan of exit_plan_mode. Only there may a dialog leave out
 * what the call carries. Anywhere else (pi driven over RPC, embedded in an app, a subagent)
 * the dialog is all the user is sure to see.
 */
export function isPiTerminal(facts: ScreenFacts): boolean {
	return facts.isPi && !facts.electron && facts.tui && !facts.subagent;
}

/** The screen facts of this process, for a session in the mode pi reports. */
export function screenFacts(mode: string): ScreenFacts {
	return { isPi: process.env.PI_CODING_AGENT === "true", electron: process.versions.electron !== undefined, tui: mode === "tui", subagent: isSubagent() };
}

export function isSubagent(): boolean {
	return Boolean(process.env[ENV_AGENT_NAME]);
}
