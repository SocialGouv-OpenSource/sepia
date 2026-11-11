/**
 * Permission rules: `tool` or `tool(pattern)`, in the style of Claude Code.
 *
 *   bash(git status:*)        a simple command that starts with `git status`
 *   bash(npm run *)           text glob over one simple command
 *   read(~/notes/**)          path glob; covers read, grep, find and ls
 *   edit(src/**)              path glob; covers edit and write
 *   mcp__playwright__*        tool-name glob
 *   web_fetch(domain:pi.dev)  URL host of a tool that takes a `url`
 */

import * as path from "node:path";
import { analyzeBash, possibleCommands, UNKNOWN_GIT_SUBCOMMAND } from "./bash-analysis.ts";
import { matchesPathGlob, matchesTextGlob } from "./glob.ts";
import { filePath, type Location, locate, physicalPath, readPath } from "./paths.ts";

export interface Rule {
	raw: string;
	tool: string;
	pattern?: string;
}

export interface RuleSet {
	allow: Rule[];
	ask: Rule[];
	deny: Rule[];
}

export interface ToolCall {
	toolName: string;
	input: Record<string, unknown>;
}

export const READ_TOOLS: ReadonlySet<string> = new Set(["read", "grep", "find", "ls"]);
export const WRITE_TOOLS: ReadonlySet<string> = new Set(["edit", "write"]);
const FILE_TOOLS: ReadonlySet<string> = new Set([...READ_TOOLS, ...WRITE_TOOLS]);

const TOOL_ALIASES: Record<string, string> = {
	glob: "find",
	webfetch: "web_fetch",
	websearch: "web_search",
	task: "agent",
};

/** A tool name as pi knows it. Capitalised names are Claude Code spellings of built-in tools; MCP and custom names keep their case. */
export function canonicalToolName(name: string): string {
	const lower = name.toLowerCase();
	return /^[A-Z][A-Za-z]*$/.test(name) ? (TOOL_ALIASES[lower] ?? lower) : name;
}

export function parseRule(raw: string): Rule {
	const text = raw.trim();
	const match = /^([^()\s]+)\(([\s\S]*)\)$/.exec(text);
	return { raw: text, tool: canonicalToolName(match ? match[1] : text), pattern: match ? match[2] : undefined };
}

export function parseRules(raw: readonly string[]): Rule[] {
	return raw.map(parseRule);
}

/**
 * The filesystem location a file tool acts on, resolved the way pi resolves it, or undefined
 * for other tools. A path pi itself would reject (a malformed file URL) has no physical
 * location, so nothing can treat it as being inside the workspace.
 */
export function targetLocation(call: ToolCall, cwd: string, home: string): Location | undefined {
	if (!READ_TOOLS.has(call.toolName) && !WRITE_TOOLS.has(call.toolName)) return undefined;
	const raw = call.input.path;
	const value = typeof raw === "string" && raw !== "" ? raw : ".";
	try {
		return locate(call.toolName === "read" ? readPath(value, cwd, home) : filePath(value, cwd, home));
	} catch {
		return { lexical: path.resolve(cwd, value), physical: undefined };
	}
}

export interface PathContext {
	/** Directory against which a tool's path argument is resolved. */
	cwd: string;
	home: string;
	/**
	 * Directory a relative rule pattern is written from: the project. It differs from `cwd` for
	 * an agent working in a subdirectory, whose rules must mean what they mean for its caller.
	 */
	ruleBase: string;
}

const SPELLINGS_TTL_MS = 2000;
const spellingsCache = new Map<string, { globs: string[]; at: number }>();

/**
 * A rule's path pattern as absolute globs. `.` and `..` are resolved, glob characters kept.
 * When the directory the pattern names is a symbolic link, the files are also reachable under
 * the directory it leads to, so that spelling is returned too.
 */
function patternSpellings(pattern: string, context: PathContext): string[] {
	if (pattern.startsWith("**")) return [pattern];
	const key = `${context.ruleBase}\0${context.home}\0${pattern}`;
	const cached = spellingsCache.get(key);
	if (cached && Date.now() - cached.at < SPELLINGS_TTL_MS) return cached.globs;
	let absolute = pattern;
	if (pattern === "~") absolute = context.home;
	else if (pattern.startsWith("~/")) absolute = `${context.home}/${pattern.slice(2)}`;
	else if (!pattern.startsWith("/")) absolute = `${context.ruleBase}/${pattern}`;
	absolute = path.posix.normalize(absolute);
	const firstGlob = absolute.search(/[*?[]/);
	const literalEnd = firstGlob === -1 ? absolute.length : absolute.lastIndexOf("/", firstGlob);
	const literal = absolute.slice(0, literalEnd);
	const reached = literal === "" ? undefined : physicalPath(literal);
	const globs = reached !== undefined && reached !== literal ? [absolute, `${reached}${absolute.slice(literalEnd)}`] : [absolute];
	spellingsCache.set(key, { globs, at: Date.now() });
	return globs;
}

/**
 * Whether a path rule covers a location.
 *
 * `strict` is for allow rules: the place the kernel reaches must match, and a location that
 * cannot be resolved never matches. Otherwise (deny, ask, protected paths) any hit counts: the
 * path as written or as reached, and a rule for the contents of a directory (`dir/**`) also
 * covers the directory itself, so that searching or moving it is caught.
 */
export function pathRuleMatches(pattern: string, location: Location, context: PathContext, strict: boolean): boolean {
	const globs = patternSpellings(pattern, context);
	const physical = location.physical;
	if (strict) return physical !== undefined && globs.some((glob) => matchesPathGlob(glob, physical));
	const spellings = [location.lexical, ...(physical === undefined ? [] : [physical])];
	return globs.some((glob) => spellings.some((spelling) => matchesPathGlob(glob, spelling) || matchesPathGlob(glob, `${spelling}/`)));
}

function bashPatternMatches(pattern: string, text: string): boolean {
	if (pattern.endsWith(":*")) {
		const prefix = pattern.slice(0, -2);
		return text === prefix || text.startsWith(`${prefix} `);
	}
	return pattern.includes("*") ? matchesTextGlob(pattern, text) : pattern === text;
}

interface AnalysedCommand {
	opaque: string[];
	/** Each simple command as text. */
	texts: string[];
	/** Every word sequence that could be a command the line runs, here-document bodies included. */
	possible: string[];
	/** The line runs a git alias whose value is not on it. */
	unknownGit: boolean;
}

/** Every rule is matched against the same command: the analysis is kept for the last one seen. */
let lastAnalysed: { command: string; value: AnalysedCommand } | undefined;

function analysed(command: string): AnalysedCommand {
	if (lastAnalysed?.command === command) return lastAnalysed.value;
	const analysis = analyzeBash(command);
	const bodies = analysis.embedded.flatMap((body) => analyzeBash(body).segments);
	const forms = [...analysis.segments, ...bodies].flatMap((words) => possibleCommands(words));
	const value: AnalysedCommand = {
		opaque: analysis.opaque,
		texts: analysis.segments.map((words) => words.join(" ")),
		possible: forms.map((form) => form.join(" ")),
		unknownGit: forms.some((form) => form[0] === "git" && form[1] === UNKNOWN_GIT_SUBCOMMAND),
	};
	lastAnalysed = { command, value };
	return value;
}

function bashRuleMatches(pattern: string | undefined, command: string, requireAll: boolean): boolean {
	if (pattern === undefined) return true;
	const whole = command.trim();
	const { opaque, texts, possible, unknownGit } = analysed(command);
	if (requireAll) {
		// An allow rule must cover every simple command, and nothing may hide what else runs.
		if (pattern === whole) return true;
		return opaque.length === 0 && texts.length > 0 && texts.every((text) => bashPatternMatches(pattern, text));
	}
	// Ask and deny rules err towards catching more: anything on the line that could be the
	// command they name counts, whatever stands in front of it.
	if (unknownGit && /^git(?:[ :]|$)/.test(pattern)) return true;
	return [whole, ...texts, ...possible].some((text) => bashPatternMatches(pattern, text));
}

/** The allow rule that covers one simple command of a line, given as text. */
export function allowRuleForSegment(rules: readonly Rule[], text: string): Rule | undefined {
	return rules.find((rule) => rule.tool === "bash" && (rule.pattern === undefined || bashPatternMatches(rule.pattern, text)));
}

/** Whether an allow rule names this exact command line, rather than a family of commands. */
export function isExactLineRule(rule: Rule, command: string): boolean {
	return rule.tool === "bash" && rule.pattern === command.trim();
}

function urlHost(input: Record<string, unknown>): string | undefined {
	if (typeof input.url !== "string") return undefined;
	try {
		// A fully qualified name with its trailing dot is the same host.
		return new URL(input.url).hostname.toLowerCase().replace(/\.$/, "");
	} catch {
		return undefined;
	}
}

function genericRuleMatches(pattern: string | undefined, call: ToolCall): boolean {
	if (pattern === undefined) return true;
	if (pattern.startsWith("domain:")) {
		const domain = pattern.slice("domain:".length).toLowerCase();
		const host = urlHost(call.input);
		return host !== undefined && (host === domain || host.endsWith(`.${domain}`));
	}
	const subject = typeof call.input.url === "string" ? call.input.url : JSON.stringify(call.input);
	return matchesTextGlob(pattern, subject);
}

/**
 * Whether `rule` covers `call`. Allow rules (`kind: "allow"`) match strictly: every simple
 * command of a bash line, and the symlink-resolved path of a file tool. Ask and deny rules
 * match on any hit, so they err towards catching more.
 */
export function ruleMatches(rule: Rule, call: ToolCall, context: PathContext, kind: keyof RuleSet): boolean {
	const strict = kind === "allow";
	if (rule.tool === "bash") {
		return call.toolName === "bash" && bashRuleMatches(rule.pattern, String(call.input.command ?? ""), strict);
	}
	// A read deny rule hides the file from every tool that opens it: the edit tool reads what it
	// replaces, and its answers would tell what the file holds.
	const family = rule.tool === "read" ? (kind === "deny" ? FILE_TOOLS : READ_TOOLS) : WRITE_TOOLS.has(rule.tool) ? WRITE_TOOLS : undefined;
	if (family) {
		if (!family.has(call.toolName)) return false;
		if (rule.pattern === undefined) return true;
		const target = targetLocation(call, context.cwd, context.home);
		return target !== undefined && pathRuleMatches(rule.pattern, target, context, strict);
	}
	return matchesTextGlob(rule.tool, call.toolName) && genericRuleMatches(rule.pattern, call);
}

export function findMatchingRule(
	rules: readonly Rule[],
	call: ToolCall,
	context: PathContext,
	kind: keyof RuleSet,
): Rule | undefined {
	return rules.find((rule) => ruleMatches(rule, call, context, kind));
}
