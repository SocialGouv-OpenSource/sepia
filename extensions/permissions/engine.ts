/**
 * Permission engine: decides what happens to one tool call under a permission mode.
 *
 * The decision is a pure function of the mode, the call, the rules and the environment, so it
 * can be tested without a running agent. Order of precedence:
 *
 *   1. deny rules          always win, in every mode
 *   2. bypass mode         allows everything that is not denied
 *   3. protected paths     changing the agent's own configuration always goes to the user
 *   4. ask rules
 *   5. plan mode           refuses anything that changes state
 *   6. another agent       starting one from the shell goes to the user
 *   7. allow rules
 *   8. built-in defaults   by kind of tool and by mode
 *
 * "classify" is the auto-mode answer for a call that no rule or default settles: a model
 * judges it against what the user asked for.
 */

import { statSync } from "node:fs";
import * as path from "node:path";
import type { Mode } from "../shared/modes.ts";
import { analyzeBash, commandForms, directorySearch, isFileCommand, isReadOnlyInvocation, pathArguments } from "./bash-analysis.ts";
import { expandGlob, isInside, type Location, physicalPath, shellPath } from "./paths.ts";
import {
	allowRuleForSegment,
	findMatchingRule,
	isExactLineRule,
	type PathContext,
	pathRuleMatches,
	READ_TOOLS,
	type Rule,
	type RuleSet,
	type ToolCall,
	targetLocation,
	WRITE_TOOLS,
} from "./rules.ts";

export { isMode, MODES, type Mode } from "../shared/modes.ts";

export interface EngineEnv extends PathContext {
	/** Directories the agent works in: file edits here follow the mode. */
	workspaceRoots: readonly string[];
	/** Further directories that may be read without a question. */
	readableRoots: readonly string[];
	/** Single files that may be read without a question, by the path the kernel reaches. */
	readableFiles?: readonly string[];
	/** Path globs whose modification always needs the user. */
	protectedPaths: readonly string[];
}

export interface ToolMeta {
	/** Harness tools that only talk to the user, the task list or other agents. */
	internal?: boolean;
	readOnly?: boolean;
	/** Reaches the network or another open set of external systems. */
	openWorld?: boolean;
}

export type Decision =
	| { action: "allow"; reason: string }
	| { action: "deny"; reason: string }
	| { action: "ask"; reason: string; suggestedRule?: string }
	| { action: "classify"; reason: string; suggestedRule?: string };

interface SegmentFacts {
	words: string[];
	text: string;
	/** A recognised read-only invocation that prints nothing but what it is given by name. */
	readOnly: boolean;
	/** A recognised content search that descends into a directory. */
	searchesDirectory: boolean;
	fileCommand: boolean;
	/** Every argument that may name a file, as the shell and the kernel resolve it. */
	paths: Location[];
}

interface BashFacts {
	segments: SegmentFacts[];
	opaque: string[];
	/** Nothing hides what the line runs. */
	plain: boolean;
	/** Files the line redirects from or to. */
	redirected: Location[];
	/** Every location the line names. */
	paths: Location[];
	readOnly: boolean;
	fileCommandsOnly: boolean;
	/** Read-only but for a content search over a directory. */
	recursiveSearch: boolean;
	/** Name of another agent harness this line starts, if any. */
	startsAgent: string | undefined;
	/** A git command that rewrites the repository's configuration. */
	rewritesGitConfig: boolean;
}

/** Other agent harnesses. Starting one from the shell hands it work outside this session's checks. */
const AGENT_HARNESSES = new Set(["pi", "claude", "codex", "opencode", "kimi", "gemini", "aider", "goose", "amp"]);

/** git subcommands that write `.git/config` or install hooks: what git runs next depends on them. */
const GIT_CONFIGURATION_COMMANDS = new Set(["config", "remote", "submodule", "init", "lfs", "maintenance"]);

/**
 * Where a shell word may lead: the place it names as written and, when it holds a glob, every
 * file the shell may expand it to. An expansion too large to list gives an unknown location.
 */
function locations(arg: string, env: EngineEnv): Location[] {
	const written = shellPath(arg, env.cwd, env.home);
	const lexical = path.resolve(written);
	if (!/[*?[]/.test(arg)) return [{ lexical, physical: physicalPath(written) }];
	const expanded = expandGlob(written);
	if (expanded === undefined) return [{ lexical, physical: undefined }];
	return [{ lexical, physical: physicalPath(written) }, ...expanded.map((match) => ({ lexical: path.resolve(match), physical: physicalPath(match) }))];
}

function isDirectory(target: string): boolean {
	try {
		return statSync(target).isDirectory();
	} catch {
		return false;
	}
}

function bashFacts(command: string, env: EngineEnv): BashFacts {
	const analysis = analyzeBash(command);
	const plain = analysis.opaque.length === 0 && analysis.segments.length > 0;
	const segments = analysis.segments.map((words, index): SegmentFacts => {
		const search = directorySearch(words, analysis.piped[index]);
		const descends =
			search === "working directory" ||
			(search !== undefined && search.flatMap((arg) => locations(arg, env)).some((place) => place.physical === undefined || isDirectory(place.physical)));
		const known = isReadOnlyInvocation(words);
		return {
			words,
			text: words.join(" "),
			readOnly: known && !descends,
			searchesDirectory: known && descends,
			fileCommand: isFileCommand(words),
			paths: pathArguments(words).flatMap((arg) => locations(arg, env)),
		};
	});
	// Every file the line names in clear text: arguments, and what it redirects from or to.
	const redirected = [...analysis.redirections, ...analysis.inputs].flatMap((arg) => locations(arg, env));
	const forms = analysis.segments.flatMap((words) => commandForms(words));
	return {
		segments,
		opaque: analysis.opaque,
		plain,
		redirected,
		paths: [...segments.flatMap((segment) => segment.paths), ...redirected],
		readOnly: plain && segments.every((segment) => segment.readOnly),
		// mv and cp can move a link: what a later command of the same line reaches would then
		// not be what was judged. They are allowed only as a line of their own.
		fileCommandsOnly:
			plain && segments.every((segment) => segment.fileCommand) && (segments.length === 1 || segments.every((segment) => segment.words[0] === "mkdir" || segment.words[0] === "touch")),
		recursiveSearch: plain && segments.every((segment) => segment.readOnly || segment.searchesDirectory) && segments.some((segment) => segment.searchesDirectory),
		startsAgent: forms.find((form) => AGENT_HARNESSES.has(form[0]) && !(form.length === 2 && (form[1] === "--version" || form[1] === "--help")))?.[0],
		rewritesGitConfig: forms.some((form) => form[0] === "git" && GIT_CONFIGURATION_COMMANDS.has(form[1] ?? "")),
	};
}

/** Whether every location may be read without a question. */
function everyReadable(paths: readonly Location[], env: EngineEnv): boolean {
	const roots = [...env.workspaceRoots, ...env.readableRoots];
	return paths.every((candidate) => isInside(candidate, roots) || (candidate.physical !== undefined && (env.readableFiles ?? []).includes(candidate.physical)));
}

function everyPathInside(paths: readonly Location[], roots: readonly string[]): boolean {
	return paths.every((candidate) => isInside(candidate, roots));
}

function touchesProtected(paths: readonly Location[], env: EngineEnv): string | undefined {
	return paths.find((candidate) => env.protectedPaths.some((glob) => pathRuleMatches(glob, candidate, env, false)))?.lexical;
}

/** A deny rule for files also applies to the paths a bash command names. Best effort. */
function bashPathDenied(facts: BashFacts, rules: readonly Rule[], env: EngineEnv): Rule | undefined {
	return rules.find((rule) => {
		if (rule.pattern === undefined) return false;
		// A read deny hides the file from every command; an edit deny only matters when the command may write.
		const applies = rule.tool === "read" || (WRITE_TOOLS.has(rule.tool) && !facts.readOnly);
		return applies && facts.paths.some((candidate) => pathRuleMatches(rule.pattern as string, candidate, env, false));
	});
}

/**
 * An allow rule for a line of several commands: each one is either covered by an allow rule or
 * a read-only command over readable files. Returns the first rule used.
 */
function composedAllow(facts: BashFacts, rules: readonly Rule[], env: EngineEnv): Rule | undefined {
	if (!facts.plain || !everyReadable(facts.redirected, env)) return undefined;
	let used: Rule | undefined;
	for (const segment of facts.segments) {
		const rule = allowRuleForSegment(rules, segment.text);
		if (rule) used ??= rule;
		else if (!(segment.readOnly && everyReadable(segment.paths, env))) return undefined;
	}
	return used;
}

/**
 * Commands for which "always allow" may offer a rule for the whole family: build and test
 * runners, and git's everyday subcommands. For anything else the rule is the exact line: a
 * prefix rule on a command this list does not know would allow whatever else that command
 * can do.
 */
const PREFIX_RULE_OK = new Set([
	"make", "task", "just", "pytest", "tsc", "eslint", "prettier", "ruff", "mypy", "vitest", "jest",
	"npm run", "npm test", "pnpm run", "pnpm test", "yarn run", "yarn test", "bun run", "bun test",
	"cargo build", "cargo test", "cargo check", "cargo clippy", "cargo fmt", "go build", "go test", "go vet",
	"git add", "git commit", "git checkout", "git switch", "git restore", "git stash", "git branch", "git tag", "git mv",
]);

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/**
 * The rule that allows this exact line, or undefined when no rule can say what was approved:
 * a saved rule is read back as a pattern and shown in a dialog, so a line with a glob or a
 * control character cannot be saved as itself.
 */
function exactLineRule(command: string): string | undefined {
	return /[*?]/.test(command) || CONTROL_CHARACTER.test(command) ? undefined : `bash(${command.trim()})`;
}

/** The rule "always allow" would save for a shell command. */
function suggestBashRule(command: string, facts: BashFacts): string | undefined {
	const exact = exactLineRule(command);
	if (exact === undefined || facts.segments.length !== 1 || facts.opaque.length > 0) return exact;
	const { words } = facts.segments[0];
	const forms = commandForms(words);
	// Something stands in front of the command (an assignment, a wrapper, a path): generalising
	// from the first word would name the wrong thing.
	if (forms.length !== 1 || forms[0].join(" ") !== words.join(" ")) return exact;
	const [name, sub] = words;
	if (PREFIX_RULE_OK.has(`${name} ${sub}`)) return `bash(${name} ${sub}:*)`;
	if (!PREFIX_RULE_OK.has(name)) return exact;
	return `bash(${sub !== undefined && /^[a-z][a-z0-9-]*$/.test(sub) ? `${name} ${sub}` : name}:*)`;
}

/** For a line that only searches directories: the rule for the one program that does. */
function suggestSearchRule(facts: BashFacts): string | undefined {
	const programs = new Set(facts.segments.filter((segment) => segment.searchesDirectory).map((segment) => segment.words[0]));
	return programs.size === 1 ? `bash(${[...programs][0]}:*)` : undefined;
}

/** A rule for the directory the call works in: the target itself, or the folder holding the file. */
function suggestPathRule(tool: "read" | "edit", location: Location, env: EngineEnv): string | undefined {
	const target = location.physical ?? location.lexical;
	// A name with glob characters cannot be written as a rule for that place alone.
	if (/[*?[\]{}]/.test(target)) return undefined;
	const shown = (place: string): string => (place.startsWith(`${env.home}/`) ? `~/${place.slice(env.home.length + 1)}` : place);
	const directory = isDirectory(target) ? target : path.dirname(target);
	// The root and the home directory hold everything else: there, only the file itself is offered.
	if (directory === "/" || directory === env.home) return `${tool}(${shown(target)})`;
	return `${tool}(${shown(directory)}/**)`;
}

function suggestGenericRule(call: ToolCall): string {
	if (typeof call.input.url === "string") {
		try {
			return `${call.toolName}(domain:${new URL(call.input.url).hostname})`;
		} catch {
			return call.toolName;
		}
	}
	return call.toolName;
}

/** Whether the call can change state, as far as the engine can tell. */
function isMutating(call: ToolCall, meta: ToolMeta, bash: BashFacts | undefined): boolean {
	if (WRITE_TOOLS.has(call.toolName)) return true;
	if (READ_TOOLS.has(call.toolName)) return false;
	if (bash) return !(bash.readOnly || bash.recursiveSearch);
	return !meta.internal && !meta.readOnly;
}

/** Whether a shell command changes nothing, as far as its text tells. For callers that only need that. */
export function isReadOnlyCommand(command: string): boolean {
	const { segments, opaque } = analyzeBash(command);
	return opaque.length === 0 && segments.length > 0 && segments.every(isReadOnlyInvocation);
}

export function decide(mode: Mode, call: ToolCall, meta: ToolMeta, rules: RuleSet, env: EngineEnv): Decision {
	const command = call.toolName === "bash" ? String(call.input.command ?? "") : "";
	const bash = call.toolName === "bash" ? bashFacts(command, env) : undefined;
	const target = targetLocation(call, env.cwd, env.home);

	const denied = findMatchingRule(rules.deny, call, env, "deny") ?? (bash && bashPathDenied(bash, rules.deny, env));
	if (denied) return { action: "deny", reason: `Denied by rule ${denied.raw}` };

	if (mode === "bypass") return { action: "allow", reason: "bypass mode" };

	const mutating = isMutating(call, meta, bash);
	if (mutating) {
		const candidates = target ? [target] : bash ? [...bash.paths, ...(bash.rewritesGitConfig ? locations(".git/config", env) : [])] : [];
		const protectedHit = touchesProtected(candidates, env);
		if (protectedHit) {
			if (mode === "plan") return { action: "deny", reason: "Plan mode is read-only" };
			return { action: "ask", reason: `Changes the agent's own configuration (${protectedHit})` };
		}
	}

	const asked = findMatchingRule(rules.ask, call, env, "ask");
	if (asked && !(mode === "plan" && mutating)) return { action: "ask", reason: `Matches ask rule ${asked.raw}` };

	if (mode === "plan" && mutating) {
		return { action: "deny", reason: "Read-only mode: this call would change state, which is not allowed until the mode changes" };
	}

	// Another agent would do its work outside this session's checks. A rule for a family of
	// commands does not cover that: only one for this exact line does.
	if (bash?.startsAgent) {
		const exact = rules.allow.find((rule) => isExactLineRule(rule, command));
		if (exact) return { action: "allow", reason: `Allowed by rule ${exact.raw}` };
		return { action: "ask", reason: `Starts another agent (${bash.startsAgent})`, suggestedRule: exactLineRule(command) };
	}

	const allowed = findMatchingRule(rules.allow, call, env, "allow") ?? (bash && composedAllow(bash, rules.allow, env));
	if (allowed) return { action: "allow", reason: `Allowed by rule ${allowed.raw}` };

	const unsettled = (reason: string, suggestedRule: string | undefined): Decision => ({
		action: mode === "auto" ? "classify" : "ask",
		reason,
		suggestedRule,
	});
	const editsAllowed = mode === "acceptEdits" || mode === "auto";

	if (target && READ_TOOLS.has(call.toolName)) {
		if (everyReadable([target], env)) return { action: "allow", reason: "read inside the workspace" };
		return unsettled("Reads outside the workspace", suggestPathRule("read", target, env));
	}

	if (target && WRITE_TOOLS.has(call.toolName)) {
		const inside = isInside(target, env.workspaceRoots);
		if (inside && editsAllowed) return { action: "allow", reason: `edit inside the workspace (${mode} mode)` };
		const suggestion = suggestPathRule("edit", target, env);
		if (inside) return { action: "ask", reason: "Edits a file", suggestedRule: suggestion };
		return unsettled("Edits outside the workspace", suggestion);
	}

	if (bash) {
		if (bash.readOnly && everyReadable(bash.paths, env)) return { action: "allow", reason: "read-only command" };
		if (bash.fileCommandsOnly && editsAllowed && everyPathInside(bash.paths, env.workspaceRoots)) {
			return { action: "allow", reason: `file command inside the workspace (${mode} mode)` };
		}
		if (bash.recursiveSearch) {
			// What such a search prints cannot be filtered, so files that deny rules hide may come out.
			const reason = "Searches a directory from the shell, where deny rules cannot filter what is printed";
			if (mode === "plan") return { action: "deny", reason: `${reason}. Use the grep tool, whose results are filtered, or name the files to search.` };
			return unsettled(reason, suggestSearchRule(bash));
		}
		const why = bash.opaque.length > 0 ? `Shell command with ${bash.opaque.join(", ")}` : "Shell command";
		return unsettled(why, suggestBashRule(command, bash));
	}

	if (meta.internal) return { action: "allow", reason: "harness tool" };
	if (meta.readOnly && !meta.openWorld) return { action: "allow", reason: "read-only tool" };
	return unsettled(meta.readOnly ? "Reaches external systems" : "Tool may change state", suggestGenericRule(call));
}
