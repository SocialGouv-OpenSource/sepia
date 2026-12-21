/**
 * Environment variables that carry harness state from an agent to the agents it starts. The
 * caller sets them on the child it starts; they are not kept in the caller's own environment,
 * where every command it runs would inherit them.
 */

/** Name of this agent inside its team. Unset in the session the user talks to. */
export const ENV_AGENT_NAME = "SEPIA_AGENT_NAME";
/** Permission mode the agent starts in. */
export const ENV_PERMISSION_MODE = "SEPIA_PERMISSION_MODE";
/** JSON list of allow rules granted for the session. */
export const ENV_SESSION_ALLOW = "SEPIA_SESSION_ALLOW";
/** Directory of the team mailbox shared by an agent and its subagents. */
export const ENV_TEAM_DIR = "SEPIA_TEAM_DIR";
/**
 * Root of the project the user's session works in. A subagent started in a subdirectory keeps
 * this as its workspace and takes the project's rules from here.
 */
export const ENV_PROJECT_ROOT = "SEPIA_PROJECT_ROOT";
/** How many agents sit between this one and the user. */
export const ENV_DEPTH = "SEPIA_DEPTH";

/**
 * The real path of the project a GUI server started this pi for, which the server sets on the
 * child of each of its threads alone. pi runs a session in the folder its file's header names,
 * which it reads again at a fork: a session of that pi that works in another folder runs nothing.
 */
export const ENV_GUI_PROJECT = "SEPIA_GUI_PROJECT";

/** A new local GUI thread gets the server's frozen choice over RPC after the package check.
 * The marker carries no profile data and is consumed before any agent can inherit it. */
export const ENV_GUI_NEW_SESSION = "SEPIA_GUI_NEW_SESSION";

/**
 * The project ENV_GUI_PROJECT names, taken out of the environment the first time it is asked:
 * the commands the agent runs and the agents it starts are no thread of the server, and inherit
 * nothing of it. It is kept on globalThis, since a reload loads the permission extension anew.
 */
export function guiProject(): string | undefined {
	const holder = globalThis as { [key: symbol]: { project: string | undefined } | undefined };
	const key = Symbol.for("sepia.guiProject");
	if (process.env[ENV_GUI_PROJECT] !== undefined) {
		holder[key] = { project: process.env[ENV_GUI_PROJECT] || undefined };
		delete process.env[ENV_GUI_PROJECT];
	}
	return holder[key]?.project;
}

/**
 * Set to `1` by the local GUI's server on the pi of each thread, and by nothing else: that pi's
 * questions over RPC go to a page that scrolls, whole up to GUI_PAGE characters and in pages of
 * that many past it, instead of in pages of a terminal's size. A pi an agent starts from such
 * a thread's shell inherits it, and so is asked its own RPC questions so too. It is read for
 * what is sent to the page alone (the paging of questions, the mode by its name, the change
 * published beside a question: isGuiPage), never for a decision.
 */
export const ENV_GUI_HOST = "SEPIA_GUI_HOST";

/**
 * The command of this package (`extensions/providers.ts`) that has pi read models.json and
 * auth.json again: the GUI's server sends it to each live thread after it changed a provider, as
 * a prompt of its own, never opened to a page (`forwardedCommand` refuses every other slash), and
 * reads pi's answer as its acknowledgement (`refreshModels` of gui/child.ts).
 */
export const REFRESH_COMMAND = "sepia-models";

/** The variables above that carry a caller's state, as opposed to the agent's own name. */
export const HARNESS_STATE_VARIABLES = [ENV_PERMISSION_MODE, ENV_SESSION_ALLOW, ENV_TEAM_DIR, ENV_PROJECT_ROOT, ENV_DEPTH, "SEPIA_AGENT_GRANT", "SEPIA_ULTRACODE_TEAM"] as const;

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

/** Whether the GUI's server started this process, or a process it started did (ENV_GUI_HOST). */
export function isGuiHost(): boolean {
	return process.env[ENV_GUI_HOST] === "1";
}

/** Whether what this session shows goes to the GUI's page: pi driven over RPC by the GUI's server (isGuiHost). */
export function isGuiPage(mode: string): boolean {
	return mode === "rpc" && isGuiHost();
}
