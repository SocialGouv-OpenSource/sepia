/**
 * Agent definitions: markdown files whose frontmatter configures a subagent and whose body
 * is appended to its system prompt.
 *
 *   ---
 *   name: review
 *   description: Reads a change and reports defects
 *   tools: read, grep, find, ls, bash     # optional; default is the session's tools
 *   model: openai-codex/gpt-6-sol         # optional; default is the caller's model
 *   thinking: high                        # optional
 *   permissionMode: plan                  # optional; can only tighten the caller's mode
 *   mcp: true                             # optional; connect the MCP servers (default: no)
 *   ---
 *
 * Definitions come from this package, then the user's agent directory, which may replace
 * one of the package's by name, then the project, which can only add: a repository does not
 * get to replace an agent the user knows by name, nor to have MCP servers started.
 *
 * A field that restricts the agent and cannot be read restricts it the most: a mode that is
 * not a mode means read-only, a tool list that names nothing means no tools, and a key that
 * was meant to restrict under a spelling this does not read means both.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { CONFIG_DIR_NAME, getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";
import { canonicalToolName } from "../permissions/rules.ts";
import { isMode, type Mode } from "../shared/modes.ts";
import { readRegularFile } from "../shared/regular-file.ts";

export type AgentSource = "builtin" | "user" | "project";

export interface AgentDefinition {
	name: string;
	description: string;
	tools?: string[];
	model?: string;
	profile?: string;
	thinking?: string;
	permissionMode?: Mode;
	/** A `permissionMode` value that is not a mode. The agent then runs read-only, see parseAgentFile. */
	invalidPermissionMode?: string;
	/** What is wrong with the file, for the user: fields that could not be used as written. */
	problems: string[];
	/** Whether the agent connects the configured MCP servers. Off by default: each one is a process to start. */
	mcp: boolean;
	systemPrompt: string;
	source: AgentSource;
	filePath: string;
}

type AgentFrontmatter = {
	name?: unknown;
	description?: unknown;
	tools?: unknown;
	model?: unknown;
	profile?: unknown;
	thinking?: unknown;
	permissionMode?: unknown;
	mcp?: unknown;
};

/** The tools a definition names. An absent field means "the caller's"; a field that names nothing means none. */
function toolList(value: unknown): string[] | undefined {
	if (value === undefined) return undefined;
	const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
	return raw
		.filter((entry): entry is string => typeof entry === "string")
		.map((entry) => canonicalToolName(entry.trim()))
		.filter(Boolean);
}

/** Spellings of the mode field that are not the one read, each of which was meant to restrict. */
const MODE_KEY_LOOKALIKE = /^permission[-_ ]?mode$/i;
const KNOWN_KEYS = new Set(["name", "description", "tools", "model", "profile", "thinking", "permissionMode", "mcp"]);
/** A key this does not read that was meant to restrict what the agent may do. */
const RESTRICTION_LOOKALIKE = /tool|mode|permission|allow|deny|sandbox|read-?only/i;

const optionalString = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** Parse one definition. Returns undefined when the file lacks a name or a description. */
export function parseAgentFile(content: string, filePath: string, source: AgentSource): AgentDefinition | undefined {
	const { frontmatter, body } = parseFrontmatter<AgentFrontmatter>(content);
	const name = optionalString(frontmatter.name);
	const description = optionalString(frontmatter.description);
	if (!name || !description) return undefined;
	// A mode that does not exist was meant to restrict the agent. Guessing which one was meant
	// could leave it with the caller's mode, so it gets the strictest.
	const problems: string[] = [];
	const fields = frontmatter as Record<string, unknown>;
	const modeKey = Object.keys(fields).find((key) => MODE_KEY_LOOKALIKE.test(key));
	const rawMode = modeKey === undefined ? undefined : fields[modeKey];
	const requestedMode = modeKey === "permissionMode" && typeof rawMode === "string" ? rawMode.trim() : undefined;
	// Any value under that key that is not a mode, an empty one or a list included.
	const invalidPermissionMode = modeKey !== undefined && !isMode(requestedMode) ? JSON.stringify(rawMode ?? null) : undefined;
	if (invalidPermissionMode !== undefined) problems.push(`"${modeKey}: ${invalidPermissionMode}" is not a permission mode: the agent runs read-only`);
	const tools = toolList(frontmatter.tools);
	if (tools !== undefined && tools.length === 0) problems.push('"tools" names no tool: the agent has none');
	const unknown = Object.keys(fields).filter((key) => !KNOWN_KEYS.has(key) && !MODE_KEY_LOOKALIKE.test(key));
	const unread = unknown.filter((key) => RESTRICTION_LOOKALIKE.test(key));
	const ignored = unknown.filter((key) => !RESTRICTION_LOOKALIKE.test(key));
	if (unread.length > 0) problems.push(`${unread.map((key) => `"${key}"`).join(", ")} is not a field of an agent definition (known: ${[...KNOWN_KEYS].join(", ")}): the agent runs read-only, without tools`);
	if (ignored.length > 0) problems.push(`${ignored.map((key) => `"${key}"`).join(", ")} ignored: not a field of an agent definition`);
	return {
		name,
		description,
		tools: unread.length > 0 ? [] : tools,
		model: optionalString(frontmatter.model),
		profile: optionalString(frontmatter.profile),
		thinking: optionalString(frontmatter.thinking),
		permissionMode: invalidPermissionMode !== undefined || unread.length > 0 ? "plan" : (requestedMode as Mode | undefined),
		invalidPermissionMode,
		problems,
		mcp: frontmatter.mcp === true,
		systemPrompt: body.trim(),
		source,
		filePath,
	};
}

/** The largest agent definition read. */
const LARGEST_DEFINITION = 1 << 20;

function loadDirectory(dir: string, source: AgentSource, problems: string[]): AgentDefinition[] {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		// A source directory that does not exist contributes no agents.
		return [];
	}
	const agents: AgentDefinition[] = [];
	for (const entry of entries) {
		if (!entry.name.endsWith(".md") || (!entry.isFile() && !entry.isSymbolicLink())) continue;
		const filePath = path.join(dir, entry.name);
		try {
			// A link may lead to a pipe or a device, which a read would never see the end of.
			const read = readRegularFile(filePath, LARGEST_DEFINITION);
			if (!("text" in read)) throw new Error("missing" in read ? "no such file" : read.detail);
			const agent = parseAgentFile(read.text, filePath, source);
			if (agent) agents.push(agent);
			else problems.push(`${filePath}: no name or no description, ignored`);
		} catch (error) {
			// One file that cannot be read must not take every other agent down with it.
			problems.push(`${filePath}: ${error instanceof Error ? error.message : String(error)}, ignored`);
		}
	}
	return agents;
}

/** Every usable definition, and what is wrong with the files that could not be used. */
export function discoverAgentFiles(packageRoot: string, cwd: string, includeProject: boolean): { definitions: AgentDefinition[]; problems: string[] } {
	const byName = new Map<string, AgentDefinition>();
	const problems: string[] = [];
	const sources: [string, AgentSource][] = [
		[path.join(packageRoot, "agents"), "builtin"],
		[path.join(getAgentDir(), "agents"), "user"],
	];
	if (includeProject) sources.push([path.join(cwd, CONFIG_DIR_NAME, "agents"), "project"]);
	for (const [dir, source] of sources) {
		for (const agent of loadDirectory(dir, source, problems)) {
			const known = byName.get(agent.name);
			if (source === "project" && known) {
				problems.push(`${agent.filePath}: an agent named "${agent.name}" already exists (${known.source}); a project cannot replace it, ignored`);
				continue;
			}
			if (source === "project" && agent.mcp) {
				agent.mcp = false;
				agent.problems.push('"mcp: true" is ignored in a project definition: only the user decides which agents start MCP servers');
			}
			byName.set(agent.name, agent);
		}
	}
	return { definitions: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)), problems };
}

export function discoverAgents(packageRoot: string, cwd: string, includeProject: boolean): AgentDefinition[] {
	return discoverAgentFiles(packageRoot, cwd, includeProject).definitions;
}

/** Whether a call of the agent tool starts an agent whose definition lets it connect the MCP servers. */
export function startsAnAgentWithMcp(input: Record<string, unknown>, definitions: readonly AgentDefinition[]): boolean {
	const tasks: unknown[] = Array.isArray(input.tasks) ? input.tasks : [];
	const kinds = [input.agent, ...tasks.map((task) => (typeof task === "object" && task !== null ? (task as { agent?: unknown }).agent : undefined))];
	return kinds.some((kind) => definitions.some((definition) => definition.name === kind && definition.mcp));
}
