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

import { createHash } from "node:crypto";
import * as path from "node:path";
import {
	analyzeBash,
	bindsNamesToPrograms,
	braceExpansions,
	commandForms,
	configuresGitByEnvironment,
	isReadOnlyInvocation,
	openEndedCommands,
	possibleCommands,
	scriptSegments,
	UNKNOWN_COMMAND,
	UNKNOWN_GIT_SUBCOMMAND,
} from "./bash-analysis.ts";
import { normalizedHost } from "./config.ts";
import { matchesPathGlob, matchesTextGlob, textGlobMayStartWith } from "./glob.ts";
import { filePath, type Location, locate, mayHoldAPattern, physicalPath, readPath } from "./paths.ts";

export interface Rule {
	raw: string;
	tool: string;
	pattern?: string;
	/** The other names pi may have given the tool the rule names: the tool of an MCP server whose plain name pi could not give. */
	marked?: string[];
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

/** The built-in tools a rule may name, in lower case: pi's own names, and those of this package. */
const BUILT_IN_TOOLS: ReadonlySet<string> = new Set(["read", "edit", "write", "grep", "find", "ls", "bash", "web_fetch", "web_search", "agent"]);

/**
 * A tool name as pi knows it. A built-in tool is named in lower case, and Claude Code's
 * spellings of it are known; a rule that writes either in another case means that tool, or
 * it would be accepted and match nothing. MCP and custom names keep their case.
 */
export function canonicalToolName(name: string): string {
	const lower = name.toLowerCase();
	if (Object.hasOwn(TOOL_ALIASES, lower)) return TOOL_ALIASES[lower];
	// pi names a tool of an MCP server `mcp__<server>__<tool>` with every character but letters,
	// digits and `_` turned into `_`: a rule written with the server's own name means that tool.
	// The marks of a pattern stay.
	if (name.startsWith("mcp__")) return name.replace(/[^A-Za-z0-9_*?]/g, "_");
	// A capitalised word is Claude Code's way of writing a tool that pi names in lower case.
	return /^[A-Z][A-Za-z]*$/.test(name) || BUILT_IN_TOOLS.has(lower) ? lower : name;
}

/** The longest name pi gives a tool. */
const LONGEST_TOOL_NAME = 64;
/** What pi keeps of a name it marks, in front of the mark. */
const KEPT_OF_A_MARKED_NAME = LONGEST_TOOL_NAME - 9;
/** A name pi ended with a mark: what it kept of the name. */
const MARKED_NAME = /^(mcp__[\s\S]*)_[0-9a-f]{8}$/;

/**
 * The names pi gives the tool of an MCP server when it cannot give the plain one, which is too
 * long or is another tool's too: what it keeps of the name, then a mark made from the server's
 * name and the tool's. Which part of a rule's name is the server's is not written in it, so
 * each place the two may be parted gives a name.
 */
export function markedToolNames(written: string): string[] {
	const names = new Set<string>();
	const body = written.slice("mcp__".length);
	for (let at = body.indexOf("__"); at >= 0; at = body.indexOf("__", at + 1)) {
		const [server, tool] = [body.slice(0, at), body.slice(at + 2)];
		if (server === "" || tool === "") continue;
		const mark = createHash("sha256").update(`${server}\0${tool}`).digest("hex").slice(0, 8);
		names.add(`${canonicalToolName(written).slice(0, KEPT_OF_A_MARKED_NAME)}_${mark}`);
	}
	return [...names];
}

/**
 * Whether a rule on tool names covers the name pi gave a tool. A rule that allows covers the
 * name as pi gives it, and the marked names of a tool written out in full. A rule that refuses
 * or asks also covers a marked name by the name it stands for: whole where pi kept it whole,
 * as far as it goes where pi cut it.
 */
function namesTheTool(rule: Rule, name: string, strict: boolean): boolean {
	if (matchesTextGlob(rule.tool, name) || rule.marked?.includes(name) === true) return true;
	if (strict) return false;
	const kept = MARKED_NAME.exec(name)?.[1];
	const covers = (glob: string): boolean =>
		matchesTextGlob(glob, name) || (kept !== undefined && (kept.length < KEPT_OF_A_MARKED_NAME ? matchesTextGlob(glob, kept) : textGlobMayStartWith(glob, kept)));
	// A name written out that parts in two is the tool of one server, or another server: every tool of that one too.
	return covers(rule.tool) || (rule.marked !== undefined && covers(`${rule.tool}__*`));
}

export function parseRule(raw: string): Rule {
	const text = raw.trim();
	const match = /^([^()\s]+)\(([\s\S]*)\)$/.exec(text);
	const written = match ? match[1] : text;
	const tool = canonicalToolName(written);
	if (tool.startsWith("mcp__") && !/[*?]/.test(tool)) {
		// A server alone, as Claude Code writes every tool of it: pi names no tool so, and the rule would match no call.
		const server = tool.slice("mcp__".length);
		if (server !== "" && !server.includes("__")) return { raw: text, tool: `${tool}__*`, pattern: match ? match[2] : undefined };
		// The tool of an MCP server written out in full: pi may have given it a marked name.
		return { raw: text, tool, pattern: match ? match[2] : undefined, marked: markedToolNames(written) };
	}
	// A path pattern on one of the tools that read is a rule about reading those files.
	return { raw: text, tool: match && READ_TOOLS.has(tool) ? "read" : tool, pattern: match ? match[2] : undefined };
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
 * Whether a location is a directory above the files a rule names: a parent of the part of
 * the pattern that comes before its first glob character. Moving or copying such a directory
 * takes the files out of the rule's reach, or puts others in their place. A rule that starts
 * with `**` names files wherever they are and has no such directory.
 */
export function isAboveRule(pattern: string, location: Location, context: PathContext): boolean {
	if (pattern.startsWith("**")) return false;
	const spellings = [location.lexical, ...(location.physical === undefined ? [] : [location.physical])];
	return patternSpellings(pattern, context).some((glob) => {
		const firstGlob = glob.search(/[*?[]/);
		const literal = firstGlob === -1 ? glob : glob.slice(0, glob.lastIndexOf("/", firstGlob));
		return spellings.some((spelling) => literal.startsWith(spelling === "/" ? "/" : `${spelling}/`));
	});
}

/**
 * Whether a path rule could cover a relative path taken from a directory that is not known:
 * it is tried from the root and from every directory of the rule's own literal part.
 */
export function pathRuleMayMatch(pattern: string, relative: string, context: PathContext): boolean {
	return patternSpellings(pattern, context).some((glob) => {
		const firstGlob = glob.search(/[*?[]/);
		let directory = firstGlob === -1 ? glob : glob.slice(0, glob.lastIndexOf("/", firstGlob));
		const from = ["/"];
		while (directory.length > 1) {
			from.push(directory);
			directory = path.posix.dirname(directory);
		}
		return from.some((base) => pathRuleMatches(pattern, { lexical: path.posix.normalize(`${base}/${relative}`), physical: undefined }, context, false));
	});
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
	return globs.some((glob) => {
		// A pattern without a glob names a place: a directory written that way covers what it holds.
		const directory = /[*?[]/.test(glob) ? undefined : `${glob.replace(/\/+$/, "")}/`;
		return spellings.some((spelling) => matchesPathGlob(glob, spelling) || matchesPathGlob(glob, `${spelling}/`) || (directory !== undefined && `${spelling}/`.startsWith(directory)));
	});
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
	/** Each simple command as words. */
	segments: string[][];
	/**
	 * Commands the line runs for certain: each simple command, what a wrapper on the line is
	 * given to run, and the lines of a script handed to a shell.
	 */
	certain: string[];
	/** Every other word sequence that could be a command the line runs. */
	possible: string[];
	/** Commands whose last arguments come from an input rather than from the line. */
	openEnded: string[];
	/** The words that hold an unquoted pattern, which bash replaces by the file names it stands for. */
	globs: ReadonlySet<string>;
	/** The line runs a git alias whose value is not on it. */
	unknownGit: boolean;
	/** The line runs something nested too deep to be read. */
	unknown: boolean;
}

/** Every rule is matched against the same command: the analysis is kept for the last one seen. */
let lastAnalysed: { command: string; value: AnalysedCommand } | undefined;

function analysed(command: string): AnalysedCommand {
	if (lastAnalysed?.command === command) return lastAnalysed.value;
	const analysis = analyzeBash(command);
	const scripts = scriptSegments(analysis);
	// A brace expansion is several words by the time bash looks for a command: `{pi,} auth` runs `pi auth`.
	const braces = new Set(analysis.braceWords);
	const asBashSplits = (words: string[]): string[] => (words.some((word) => braces.has(word)) ? words.flatMap((word) => (braces.has(word) ? (braceExpansions(word) ?? [word]) : [word])) : words);
	const run = [...analysis.segments.map(asBashSplits), ...scripts.certain];
	const lines = [...run, ...scripts.possible];
	const forms = lines.flatMap((words) => possibleCommands(words));
	// A pattern where a command stands is whichever program its name matches when the line runs: any command.
	if (analysis.globWords.length > 0 && run.some((words) => commandForms(words).some((form) => mayHoldAPattern(form[0] ?? "")))) forms.push([UNKNOWN_COMMAND]);
	// A name the line binds to a program, and a list of words in braces that cannot be read off
	// its word: the commands of the line are then not the ones its words show.
	if (analysis.unlistedBraces || bindsNamesToPrograms(analysis)) forms.push([UNKNOWN_COMMAND]);
	// git told through its environment where to find its configuration: what it runs is unknown.
	if (configuresGitByEnvironment(lines) && forms.some((form) => form[0] === "git")) forms.push([UNKNOWN_COMMAND]);
	const value: AnalysedCommand = {
		opaque: analysis.opaque,
		segments: analysis.segments,
		certain: [...analysis.segments, ...run, ...run.flatMap((words) => commandForms(words))].map((form) => form.join(" ")),
		globs: new Set(analysis.globWords),
		possible: forms.map((form) => form.join(" ")),
		openEnded: lines.flatMap(openEndedCommands).map((form) => form.join(" ")),
		unknownGit: forms.some((form) => form[0] === "git" && form[1] === UNKNOWN_GIT_SUBCOMMAND),
		unknown: forms.some((form) => form[0] === UNKNOWN_COMMAND),
	};
	lastAnalysed = { command, value };
	return value;
}

/**
 * Commands for which "always allow" may offer a rule for the whole family: build and test
 * runners, and git's everyday subcommands. For anything else the rule is the exact line: a
 * prefix rule on a command this list does not know would allow whatever else that command
 * can do. Such a family does more than read, whatever its words alone do (`git branch`
 * lists, `git branch -d` deletes): the rule offered for a line of it covers that line.
 */
export const FAMILIES_ALWAYS_ALLOW_OFFERS: ReadonlySet<string> = new Set([
	"make", "task", "just", "pytest", "tsc", "eslint", "prettier", "ruff", "mypy", "vitest", "jest",
	"npm run", "npm test", "pnpm run", "pnpm test", "yarn run", "yarn test", "bun run", "bun test",
	"cargo build", "cargo test", "cargo check", "cargo clippy", "cargo fmt", "go build", "go test", "go vet",
	"git add", "git commit", "git checkout", "git switch", "git restore", "git stash", "git branch", "git tag", "git mv",
]);

/**
 * Whether a pattern is a rule for a family of commands that only read (`rg:*`, `du:*`,
 * `git log:*`): the family alone is a read-only invocation, and it is none of the families
 * "always allow" offers for a command that changes something.
 */
function readingFamily(pattern: string): boolean {
	if (!pattern.endsWith(":*")) return false;
	const family = pattern.slice(0, -2).trim().split(/ +/);
	return isReadOnlyInvocation(family) && !FAMILIES_ALWAYS_ALLOW_OFFERS.has(family.join(" "));
}

/**
 * Whether an allow pattern covers one simple command. A rule for a family of commands that
 * read covers what the read-only grammar of the program accepts, anywhere: not the options
 * that start a program, write, or follow links out of a directory. The grammar is asked of
 * the words as written and of the words bash passes (`run`): a pattern on the line is the
 * file names it stands for, one of which may be named like an option. A family that does
 * more than read (`git commit:*`, `make:*`) is every command that starts with its words.
 */
function allowPatternCovers(pattern: string, words: readonly string[], run: readonly string[] | undefined): boolean {
	if (!bashPatternMatches(pattern, words.join(" "))) return false;
	return !readingFamily(pattern) || (run !== undefined && isReadOnlyInvocation(words) && isReadOnlyInvocation(run));
}

/**
 * How a bash rule relates to a command line.
 *   allow     the rule covers every simple command, and nothing hides what else runs;
 *   certain   the line runs a command the rule names;
 *   possible  the line may run one: the words are there, behind something that could run
 *             them, or the rest of a command comes from an input.
 */
function bashRuleMatches(pattern: string | undefined, command: string, how: "allow" | "certain" | "possible"): boolean {
	if (pattern === undefined) return how !== "possible";
	const whole = command.trim();
	const { opaque, segments, certain, possible, openEnded, unknownGit, unknown, globs } = analysed(command);
	if (how === "allow") {
		if (pattern === whole) return true;
		// What a pattern of the line stands for is known where the files are: there a command
		// with one is judged on the words bash passes it (`allowRuleForSegment`). Without one
		// bash passes the words as written.
		return opaque.length === 0 && segments.length > 0 && segments.every((words) => allowPatternCovers(pattern, words, words.some((word) => globs.has(word)) ? undefined : words));
	}
	if (how === "certain") return [whole, ...certain].some((text) => bashPatternMatches(pattern, text));
	if (unknown || (unknownGit && /^git(?:[ :]|$)/.test(pattern))) return true;
	if (possible.some((text) => bashPatternMatches(pattern, text))) return true;
	// Behind xargs the end of the command is not on the line: a rule for a longer command may be met.
	const prefix = pattern.endsWith(":*") ? pattern.slice(0, -2) : pattern.replace(/\*.*$/s, "").trimEnd();
	return openEnded.some((text) => prefix === text || prefix.startsWith(`${text} `));
}

/** The allow rule that covers one simple command of a line. */
export function allowRuleForSegment(rules: readonly Rule[], words: readonly string[], run: readonly string[] | undefined): Rule | undefined {
	return rules.find((rule) => rule.tool === "bash" && (rule.pattern === undefined || allowPatternCovers(rule.pattern, words, run)));
}

/**
 * The first bash rule a command line may meet without it being certain: an over-approximation
 * for ask and deny rules, which must not be dodged by what is put in front of a command.
 */
export function findPossibleBashRule(rules: readonly Rule[], command: string): Rule | undefined {
	return rules.find((rule) => rule.tool === "bash" && bashRuleMatches(rule.pattern, command, "possible"));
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

function genericRuleMatches(pattern: string | undefined, call: ToolCall, strict: boolean): boolean {
	if (pattern === undefined) return true;
	if (pattern.startsWith("domain:")) {
		// Compared as the URL parser writes hosts: lower case, an international name in punycode.
		const written = pattern.slice("domain:".length);
		const domain = normalizedHost(written) ?? written.toLowerCase();
		const host = urlHost(call.input);
		return host !== undefined && (host === domain || host.endsWith(`.${domain}`));
	}
	// A pattern on the agent tool names the kind of agent, as Claude Code's `Task(kind)` does.
	if (call.toolName === "agent") {
		const tasks: unknown[] = Array.isArray(call.input.tasks) ? call.input.tasks : [];
		const kinds = [call.input.agent, ...tasks.map((task) => (typeof task === "object" && task !== null ? (task as { agent?: unknown }).agent : undefined))];
		return kinds.some((kind) => typeof kind === "string" && matchesTextGlob(pattern, kind));
	}
	if (typeof call.input.url !== "string") return matchesTextGlob(pattern, JSON.stringify(call.input));
	// An address is fetched as the URL parser writes it, `..` taken out of its path: a rule that
	// allows is held to that one. A rule that refuses or asks covers the address as written too.
	let fetched: string | undefined;
	try {
		fetched = new URL(call.input.url).toString();
	} catch {
		// Not an address: nothing is fetched, and nothing is allowed.
	}
	if (strict) return fetched !== undefined && matchesTextGlob(pattern, fetched);
	return matchesTextGlob(pattern, call.input.url) || (fetched !== undefined && matchesTextGlob(pattern, fetched));
}

/**
 * Whether `rule` covers `call`. Allow rules (`kind: "allow"`) match strictly: every simple
 * command of a bash line, and the symlink-resolved path of a file tool. Ask and deny rules
 * match a path on any hit, and a bash line on the commands it certainly runs;
 * `findPossibleBashRule` tells what else it may run.
 */
export function ruleMatches(rule: Rule, call: ToolCall, context: PathContext, kind: keyof RuleSet): boolean {
	const strict = kind === "allow";
	if (rule.tool === "bash") {
		return call.toolName === "bash" && bashRuleMatches(rule.pattern, String(call.input.command ?? ""), strict ? "allow" : "certain");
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
	// A shell command and a file are allowed only by a rule of their own kind, which reads
	// the command or the path: a pattern on tool names would allow them on the text of the call.
	if (strict && (call.toolName === "bash" || FILE_TOOLS.has(call.toolName))) return false;
	return namesTheTool(rule, call.toolName, strict) && genericRuleMatches(rule.pattern, call, strict);
}

export function findMatchingRule(
	rules: readonly Rule[],
	call: ToolCall,
	context: PathContext,
	kind: keyof RuleSet,
): Rule | undefined {
	return rules.find((rule) => ruleMatches(rule, call, context, kind));
}
