/**
 * Permission configuration: `<agent-dir>/sepia/permissions.json` for the user, and
 * `<project>/.pi/sepia/permissions.json` for a project; for a package that runs from a store of
 * the standalone binary, the rules the store ships under both.
 *
 * The two files are not equals. The user's file sets the mode, the classifier and every kind
 * of rule. A project file can only tighten: it adds deny and ask rules. A repository must not
 * be able to grant itself anything, and pi's notion of a trusted project does not cover this
 * file, so nothing in it is ever taken as permission.
 *
 * A store ships `config/permissions.json`, the file `task apply` merges into the user's in a
 * checkout. Of it the deny and ask rules are taken, as a layer the files above add to and take
 * nothing from, as they take nothing from the built-in rules: what it allows, the mode it
 * starts in and its classifier are a checkout's defaults, and not taken.
 *
 * The files are loaded independently, and a file that cannot be used as written never means
 * fewer protections: what it denies and asks for is kept as far as it can be read. A broken
 * project file is reported and takes nothing away from the user's rules. A broken user file
 * also has what it allows dropped, and the session is locked down until it is fixed; so is a
 * session whose shipped rules cannot be read in full.
 */

import { existsSync, lstatSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { CARRIER_OWN_COMMAND, CARRIER_PROGRAM } from "../shared/carrier.ts";
import { isMode, type Mode } from "../shared/modes.ts";
import { readJsonFile } from "./json-file.ts";
import { canonicalToolName } from "./rules.ts";

export interface ClassifierConfig {
	/** Candidate models as `provider/id`, tried in order; the first with credentials is used. */
	models: string[];
	/** Fall back to the session's own model when no candidate is available. */
	useSessionModel: boolean;
	/** Typed classifier models block at this probability of "must be blocked", between 0 and 1. */
	blockThreshold: number;
	timeoutMs: number;
	/** After this many blocks in a row, the user is asked instead. */
	maxConsecutiveBlocks: number;
	/** After this many blocks in one session, the user is asked instead. */
	maxTotalBlocks: number;
}

export interface PermissionsConfig {
	defaultMode: Mode;
	allow: string[];
	ask: string[];
	deny: string[];
	additionalDirectories: string[];
	classifier: ClassifierConfig;
}

export const DEFAULT_CONFIG: PermissionsConfig = {
	defaultMode: "default",
	allow: [],
	ask: [],
	deny: [],
	additionalDirectories: [],
	classifier: {
		models: [],
		useSessionModel: true,
		blockThreshold: 0.5,
		timeoutMs: 30_000,
		maxConsecutiveBlocks: 3,
		maxTotalBlocks: 20,
	},
};

const USER_KEYS = new Set(["$schema", "$comment", "defaultMode", "allow", "ask", "deny", "additionalDirectories", "classifier"]);
const CLASSIFIER_KEYS = new Set(["models", "useSessionModel", "blockThreshold", "timeoutMs", "maxConsecutiveBlocks", "maxTotalBlocks"]);
/** The largest delay a timer accepts. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export function userConfigPath(agentDir: string): string {
	return path.join(agentDir, "sepia", "permissions.json");
}

export function projectConfigPath(projectRoot: string, configDirName: string): string {
	return path.join(projectRoot, configDirName, "sepia", "permissions.json");
}

/**
 * A rule is `tool` or `tool(pattern)`. Anything else would load as a rule that matches
 * nothing, which for a deny rule means protection that silently is not there.
 */
function requireRule(rule: string, field: string, file: string): void {
	// Every rule is read against every call: one longer than a person writes costs each call the time to read it.
	if (rule.length > LONGEST_RULE) throw new Error(`${file}: "${field}" has a rule of ${rule.length} characters, ${JSON.stringify(`${rule.slice(0, 60)}…`)}: a rule is at most ${LONGEST_RULE} characters long`);
	const match = /^([^()\s]+)(?:\(([\s\S]*)\))?$/.exec(rule.trim());
	if (!match) throw new Error(`${file}: "${field}" has a malformed rule ${JSON.stringify(rule)}: write tool or tool(pattern)`);
	const [, tool, pattern] = match;
	const refuse = (why: string): never => {
		throw new Error(`${file}: "${field}" rule ${JSON.stringify(rule)} ${why}`);
	};
	const named = canonicalToolName(tool);
	if (pattern === undefined) return;
	if (pattern.startsWith("domain:")) {
		// A domain is a host name: it covers its subdomains by itself, and is compared as the URL parser writes it.
		if (normalizedHost(pattern.slice("domain:".length)) === undefined) refuse("does not name a host: write the domain itself, which covers its subdomains");
		// A site is compared with the address of a call. A rule that refuses or asks on a tool that takes none would match no call; one that allows may miss a call, which is then asked about.
		if (field !== "allow" && TOOLS_WITHOUT_AN_ADDRESS.has(named)) refuse("names a site, and a call of this tool takes no address, so it would match no call: write domain:host on web_fetch or on a tool that takes a url");
		return;
	}
	if (tool.toLowerCase() === "bash") {
		// `bash(rm :*)` would look for a command named `rm `: no command is.
		if (pattern !== pattern.trim() || /\s:\*$/.test(pattern)) refuse("has a blank at the edge of its pattern or in front of `:*`, so it would match no command");
		return;
	}
	// A rule that refuses or asks must not miss the call it names: one that allows may miss it, and the call is then asked about.
	if (field !== "allow") {
		// The address of a page is written in many ways for one site (the case of the host, a port, a final dot): only the site is compared.
		if (named === "web_fetch") refuse("is matched against the site, not the address as written: write web_fetch(domain:host)");
		// Any other tool but an agent's is one of this package, of an MCP server or of another
		// extension. Its arguments are compared as the JSON they are written in, which starts and
		// ends with a brace, or as its address, which one site writes in many ways.
		if (!PATH_RULE_TOOLS.has(named) && named !== "agent" && !(/^[*{]/.test(pattern) && /[*}]$/.test(pattern))) {
			refuse("is matched against the arguments of the call written as JSON, or against its address as written: a pattern that does not start and end with * matches no call, or misses the other ways the address is written (write *text*, or domain:host for a site)");
		}
	}
	if (!PATH_RULE_TOOLS.has(tool.toLowerCase())) return;
	if (/[{}]/.test(pattern)) refuse("uses braces, which path patterns do not support: write one rule per alternative");
	if (/[[\]]/.test(pattern)) refuse("uses a character set, which path patterns do not support: write one rule per alternative");
	if (pattern !== pattern.trim()) refuse("has a blank at the edge of its pattern, so it would match no file");
	if (pattern.startsWith("!")) refuse('starts with "!": a path pattern cannot be negated');
}

/** The longest rule a file may hold. The longest of the rules this package installs is some forty characters. */
export const LONGEST_RULE = 4096;

/** Tools whose rule pattern is a path: the file tools, under pi's names and Claude Code's. */
const PATH_RULE_TOOLS = new Set(["read", "edit", "write", "grep", "find", "ls", "glob"]);

/**
 * The tools whose call is known to hold no address: a command, a path, and the tools of this
 * package but `web_fetch`. A site named on one of them is compared with nothing. The tool of
 * an MCP server or of another extension is not known here: it may take one.
 */
export const TOOLS_WITHOUT_AN_ADDRESS: ReadonlySet<string> = new Set(["bash", ...PATH_RULE_TOOLS, "lsp", "web_search", "todo", "team_tasks", "team_context", "team_messages", "ask_user", "compose_ui", "exit_plan_mode", "agent", "send_message", "session_message", "list_agents", "stop_agent", "lsp_apply"]);

/** A host as the URL parser writes it (lower case, punycode), or undefined when the text is not a plain host name. */
export function normalizedHost(text: string): string | undefined {
	if (!/^[^\s/:*?#@\[\]]+$/u.test(text)) return undefined;
	try {
		return new URL(`http://${text}`).hostname.replace(/\.$/, "") || undefined;
	} catch {
		return undefined;
	}
}

/** The rules of a list that can be used, for a file that is refused as a whole. */
function usableRules(value: unknown, field: string, file: string): string[] {
	if (!Array.isArray(value)) return [];
	return value.filter((rule): rule is string => {
		if (typeof rule !== "string") return false;
		try {
			requireRule(rule, field, file);
			return true;
		} catch {
			return false;
		}
	});
}

function ruleList(value: unknown, field: string, file: string): string[] {
	const rules = stringList(value, field, file);
	for (const rule of rules) requireRule(rule, field, file);
	return rules;
}

function stringList(value: unknown, field: string, file: string): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
		throw new Error(`${file}: "${field}" must be a list of strings`);
	}
	return value as string[];
}

/** A rule file larger than this is not one a person wrote. */
const LARGEST_RULE_FILE = 1 << 20;

function readJsonObject(file: string): Record<string, unknown> {
	const read = readJsonFile(file, LARGEST_RULE_FILE);
	if ("missing" in read) throw new Error(`${file}: no such file`);
	if ("problem" in read) throw new Error(`${file}: ${read.problem === "too large" ? "too large to be a rule file" : read.detail}`);
	if (typeof read.value !== "object" || read.value === null || Array.isArray(read.value)) {
		throw new Error(`${file}: expected a JSON object`);
	}
	return read.value as Record<string, unknown>;
}

function requireKnownKeys(source: Record<string, unknown>, known: ReadonlySet<string>, where: string, file: string): void {
	const unknown = Object.keys(source).filter((key) => !known.has(key));
	if (unknown.length > 0) {
		throw new Error(`${file}: unknown ${where} ${unknown.map((key) => `"${key}"`).join(", ")} (known: ${[...known].filter((key) => !key.startsWith("$")).join(", ")})`);
	}
}

function numberField(source: Record<string, unknown>, field: string, fallback: number, file: string, check: (value: number) => boolean, expected: string): number {
	const value = source[field];
	if (value === undefined) return fallback;
	if (typeof value !== "number" || !Number.isFinite(value) || !check(value)) {
		throw new Error(`${file}: "classifier.${field}" must be ${expected}`);
	}
	return value;
}

/** Parse the user's file. Throws with the file path on any unknown or malformed field. */
export function parseUserConfig(raw: Record<string, unknown>, file: string): PermissionsConfig {
	requireKnownKeys(raw, USER_KEYS, "key", file);
	const mode = raw.defaultMode ?? DEFAULT_CONFIG.defaultMode;
	if (!isMode(mode)) throw new Error(`${file}: "defaultMode" must be one of default, acceptEdits, plan, auto, bypass`);
	const classifier = raw.classifier ?? {};
	if (typeof classifier !== "object" || classifier === null || Array.isArray(classifier)) {
		throw new Error(`${file}: "classifier" must be an object`);
	}
	const settings = classifier as Record<string, unknown>;
	requireKnownKeys(settings, CLASSIFIER_KEYS, "classifier key", file);
	const defaults = DEFAULT_CONFIG.classifier;
	const useSessionModel = settings.useSessionModel ?? defaults.useSessionModel;
	if (typeof useSessionModel !== "boolean") throw new Error(`${file}: "classifier.useSessionModel" must be a boolean`);
	const count = (value: number) => Number.isInteger(value) && value >= 1;
	return {
		defaultMode: mode,
		allow: ruleList(raw.allow, "allow", file),
		ask: ruleList(raw.ask, "ask", file),
		deny: ruleList(raw.deny, "deny", file),
		additionalDirectories: stringList(raw.additionalDirectories, "additionalDirectories", file),
		classifier: {
			models: stringList(settings.models, "classifier.models", file),
			useSessionModel,
			blockThreshold: numberField(settings, "blockThreshold", defaults.blockThreshold, file, (value) => value >= 0 && value <= 1, "a number between 0 and 1"),
			timeoutMs: numberField(settings, "timeoutMs", defaults.timeoutMs, file, (value) => Number.isInteger(value) && value >= 1 && value <= MAX_TIMEOUT_MS, `a whole number of milliseconds between 1 and ${MAX_TIMEOUT_MS}`),
			maxConsecutiveBlocks: numberField(settings, "maxConsecutiveBlocks", defaults.maxConsecutiveBlocks, file, count, "a whole number of at least 1"),
			maxTotalBlocks: numberField(settings, "maxTotalBlocks", defaults.maxTotalBlocks, file, count, "a whole number of at least 1"),
		},
	};
}

/** The rules one file gave the session, for display: where each rule comes from. */
export interface RuleLayer {
	file: string;
	/** `shipped`: what a store of the standalone binary ships with its version. */
	kind: "shipped" | "user" | "project";
	deny: string[];
	ask: string[];
	allow: string[];
}

export interface LoadedConfig {
	config: PermissionsConfig;
	/** Files that contributed, for display. */
	sources: string[];
	/** The rules of each file that gave some, the shipped ones first: `config` holds them all. */
	layers: RuleLayer[];
	/** What was wrong with either file. It is reported; rules that could be read stay in force. */
	problems: string[];
	/**
	 * The user's own file could not be used as written. Its rules may be incomplete, so nothing
	 * runs without the user's approval until it is fixed.
	 */
	lockdown: boolean;
}

/** Whether something is at this path, a link to nowhere included. */
function isPresent(file: string): boolean {
	try {
		lstatSync(file);
		return true;
	} catch {
		return false;
	}
}

/**
 * Load the user's configuration and add the deny and ask rules of a project file, and of the
 * file of rules a store ships (`shippedFile`) when the package runs from one. Never throws:
 * what is wrong with a file is returned as a problem.
 */
export function loadConfig(userFile: string, projectFile: string | undefined, shippedFile?: string): LoadedConfig {
	const sources: string[] = [];
	const problems: string[] = [];
	const layers: RuleLayer[] = [];
	let config: PermissionsConfig = structuredClone(DEFAULT_CONFIG);
	let lockdown = false;
	const shipped: { deny: string[]; ask: string[] } = { deny: [], ask: [] };
	if (shippedFile !== undefined) {
		// A file of a store, verified with the rest of it when the binary starts: one that cannot
		// be read now has changed since, or the store holds no such file, and the rules it gives
		// may be fewer than it should.
		let raw: Record<string, unknown> | undefined;
		try {
			raw = readJsonObject(shippedFile);
			shipped.deny = ruleList(raw.deny, "deny", shippedFile);
			shipped.ask = ruleList(raw.ask, "ask", shippedFile);
			sources.push(shippedFile);
		} catch (error) {
			lockdown = true;
			problems.push(`${error instanceof Error ? error.message : String(error)} (the rules sepia ships with this version cannot all be read: the ones that can are kept, and \`${CARRIER_PROGRAM} ${CARRIER_OWN_COMMAND} verify\` says what of its store changed)`);
			shipped.deny = usableRules(raw?.deny, "deny", shippedFile);
			shipped.ask = usableRules(raw?.ask, "ask", shippedFile);
		}
		layers.push({ file: shippedFile, kind: "shipped", ...shipped, allow: [] });
	}
	if (isPresent(userFile)) {
		let raw: Record<string, unknown> | undefined;
		try {
			raw = readJsonObject(userFile);
			config = parseUserConfig(raw, userFile);
			sources.push(userFile);
		} catch (error) {
			lockdown = true;
			problems.push(error instanceof Error ? error.message : String(error));
			config = structuredClone(DEFAULT_CONFIG);
			config.deny = usableRules(raw?.deny, "deny", userFile);
			config.ask = usableRules(raw?.ask, "ask", userFile);
		}
		layers.push({ file: userFile, kind: "user", deny: [...config.deny], ask: [...config.ask], allow: [...config.allow] });
	}
	if (projectFile && existsSync(projectFile)) {
		let project: Record<string, unknown> | undefined;
		const added: { deny: string[]; ask: string[] } = { deny: [], ask: [] };
		try {
			project = readJsonObject(projectFile);
			added.deny = ruleList(project.deny, "deny", projectFile);
			added.ask = ruleList(project.ask, "ask", projectFile);
			const ignored = Object.keys(project).filter((key) => key !== "deny" && key !== "ask" && !key.startsWith("$"));
			if (ignored.length > 0) {
				problems.push(`${projectFile}: ${ignored.map((key) => `"${key}"`).join(", ")} ignored. A project file can only add deny and ask rules.`);
			}
			sources.push(projectFile);
		} catch (error) {
			// The rules of it that can be read still apply: a project that asks for protection gets what can be given.
			problems.push(`${error instanceof Error ? error.message : String(error)} (the rest of the project file is ignored; its other deny and ask rules are kept)`);
			added.deny = usableRules(project?.deny, "deny", projectFile);
			added.ask = usableRules(project?.ask, "ask", projectFile);
		}
		config.deny.push(...added.deny);
		config.ask.push(...added.ask);
		layers.push({ file: projectFile, kind: "project", ...added, allow: [] });
	}
	config.deny = [...shipped.deny, ...config.deny];
	config.ask = [...shipped.ask, ...config.ask];
	return { config, sources, problems, lockdown, layers };
}

/** Append an allow rule to the user's file, keeping every other field as it is. */
export function saveAllowRule(userFile: string, rule: string): void {
	const current = existsSync(userFile) ? readJsonObject(userFile) : {};
	const allow = stringList(current.allow, "allow", userFile);
	if (allow.includes(rule)) return;
	// A rule the file would be refused for at its next reading is not written into it.
	requireRule(rule, "allow", userFile);
	mkdirSync(path.dirname(userFile), { recursive: true });
	writeFileSync(userFile, `${JSON.stringify({ ...current, allow: [...allow, rule] }, null, 2)}\n`, "utf8");
}
