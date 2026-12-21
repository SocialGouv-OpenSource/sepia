import { createReadToolDefinition,createEditToolDefinition,createWriteToolDefinition } from "@earendil-works/pi-coding-agent";
import { followedTaskPolicy, publishTaskPolicy, taskFileTarget, restrictTaskPolicy } from "../shared/task-permissions.ts";
import { strictTask } from "../shared/strict-control.ts";
import { publishReadPolicy } from "../shared/read-policy.ts";
/**
 * Permission modes for pi, in the style of Claude Code.
 *
 *   default      edits and state-changing commands are shown to the user first
 *   acceptEdits  edits inside the workspace run; other commands are still asked
 *   plan         read-only until the plan is approved through exit_plan_mode
 *   auto         routine work runs; a classifier model judges everything else
 *   bypass       nothing is asked; deny rules still apply
 *
 * Switch with Shift+Tab, Alt+M, /permissions, or --permission-mode. Rules live in
 * <agent-dir>/sepia/permissions.json. Run from a store of the standalone binary, this package
 * also reads the deny and ask rules the store ships, and hands the model the instructions of
 * its version.
 *
 * A subagent runs this same extension. Its caller hands it the mode and the grants in its
 * environment, it follows the mode published in the team directory, and its questions travel
 * to the parent session over RPC.
 */

import { runtimeHarness } from "../shared/harness.ts";
import { tr, processLanguage } from "../shared/words.ts";
import { text as p, render, joined, visibleText, textBlock, type Value } from "../shared/presentation.ts";
import { createHash, randomUUID } from "node:crypto";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
	CONFIG_DIR_NAME,
	type ExtensionAPI,
	type ExtensionContext,
	getAgentDir,
	truncateTail,
	getMarkdownTheme,
	getPackageDir,
	type ToolCallEventResult,
	type ToolResultEvent,
	type ToolResultEventResult,
} from "@earendil-works/pi-coding-agent";
import { Markdown } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { existsSync, globSync, readdirSync, statSync } from "node:fs";
import { CARRIER_OWN_COMMAND, CARRIER_PROGRAM, runsFromAStore } from "../shared/carrier.ts";
import { atOrBelow, dataRootOf, desktopInstallation, runtimeFolderOf } from "../shared/data-root.ts";
import { holdToTheVerifiedStore } from "../shared/verified-store.ts";
import { ENV_PERMISSION_MODE, ENV_PROJECT_ROOT, ENV_SESSION_ALLOW, ENV_TEAM_DIR, guiProject, isGuiPage, isPiTerminal, isSubagent, screenFacts } from "../shared/env.ts";
import { startingMode, stricterMode } from "../shared/modes.ts";
import { CHANGE_KEY, changeMark, publishedChange, replacementsOf } from "../shared/change.ts";
import { ask, type Dialogs, notify, distinctLabels } from "../shared/dialogs.ts";
import { classifierConfigFor } from "../shared/session-profile.ts";
import { agentsAtWork, enterSession, leaveSession, MODE_FILE, publishMode, type SessionState } from "../shared/state.ts";
import { actsOnScreen, displayWidth, printable, visible, oneItem } from "../shared/visible.ts";
import { runClassifierPresented } from "./classifier.ts";
import { actionFitsInFull, type ClassifierInput, conversationForJudge } from "./classifier-prompt.ts";
import {
	DEFAULT_CONFIG,
	loadConfig,
	type PermissionsConfig,
	projectConfigPath,
	type RuleLayer,
	saveAllowRule,
	userConfigPath,
} from "./config.ts";
import { type Change, changeOf, type Decision, decidePresented, type EngineEnv, isMode, type Mode, MODES, type ProgramConfiguration, type ToolMeta } from "./engine.ts";
import { FILES_WITH_COMMAND_VALUES, PACKAGE_RUNNERS, RUNNER_FLAGS, SERVER_KEYS_THAT_NAME_CODE, SERVERS_THAT_WORK_ON_THEIR_ARGUMENTS, SETTINGS_THAT_NAME_CODE } from "./configuration-keys.ts";
import { grepErrorWithoutContent, namesAsPrinted, saysACut, stepsOfRules, withoutDeniedLines, withoutDeniedNames } from "./grep-filter.ts";
import { parsedAsPi, readJsonFile } from "./json-file.ts";
import { folderEntries } from "../shared/folder-entries.ts";
import { readRegularFile, textOfRegularFile, withOneLeaseWait } from "../shared/regular-file.ts";
import { filePath, isOrHolds, locate, physicalPath, placeOf } from "./paths.ts";
import { parseRule, parseRules, pathRuleMatches, type Rule, type RuleSet, type ToolCall, targetLocation } from "./rules.ts";
import { entriesInside, programOnPath, type SearchPath, searchPathOf, shellEntries } from "./search-path.ts";
import { configurationCandidates } from "./started-by-itself.ts";
import { passedOn, runsAsPi } from "../subagents/runner.ts";
import { desktopPlatform, desktopToolRefusal, projectRelative } from "./desktop.ts";
import { registerDesktopTools } from "./desktop-tools.ts";

const PACKAGE_ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
/** This extension, from the root of its package: what pi lists a copy of this package by. */
const OWN_ENTRY = "extensions/permissions/index.ts";

/**
 * What a store of the standalone binary ships with this package, read from the store the
 * package runs from: its rules, as a layer under the user's file and the project's, and its
 * instructions, handed to the model as a context file. A checkout ships neither: `task apply`
 * merges its rules into the user's file and links its instructions from the agent directory,
 * which pi reads by itself.
 */
const SHIPPED = desktopPlatform || runsFromAStore(PACKAGE_ROOT) ? { rules: path.join(PACKAGE_ROOT, "config", "permissions.json"), instructions: path.join(PACKAGE_ROOT, "config", "AGENTS.md") } : undefined;
/**
 * The folder of stores the package runs from, `<data root>/store`: the store, the other versions,
 * the locks a start holds. Its files are for the carrier alone to write, in every mode.
 */
const STORES = desktopPlatform ? PACKAGE_ROOT : SHIPPED === undefined ? undefined : path.dirname(path.dirname(PACKAGE_ROOT));
/** The instructions a store ships are a page of prose. */
const LARGEST_INSTRUCTIONS = 1 << 20;
/** pi's switches that tell it to read no context file. */
const NO_CONTEXT_FILES = ["--no-context-files", "-nc"];
/** Where the rules of a file come from, as `/permissions rules` says it. */
const RULE_ORIGINS: Record<RuleLayer["kind"], string> = { shipped: tr("ext.rulesShipped"), user: tr("ext.rulesUser"), project: tr("ext.rulesProject") };

const MODE_ENTRY = "sepia-permission-mode";
const STATUS_KEY = "sepia-mode";
/** The status that carries the mode by its name (a value of MODES) to the GUI's page, which draws it in the user's language. */
export const MODE_ID_KEY = "sepia-mode-id";
const PLAN_TOOL = "exit_plan_mode";

/** Harness tools that talk to the user, the task list or other agents: never a permission question. */
const INTERNAL_TOOLS = new Set([
	"todo",
	"team_tasks", "team_context", "team_messages",
	"ask_user",
	"compose_ui",
	PLAN_TOOL,
	"agent",
	"send_message",
	"session_message",
	"list_agents",
	"stop_agent",
	"tool_search",
	"codemode",
 "lsp_apply", // Orchestration only: each nested edit has its own ordinary permission check.
	"list_mcp_resources",
	"list_mcp_resource_templates",
	"read_mcp_resource",
]);

/** Modes reachable with the cycle shortcut. Bypass needs an explicit choice. */
const CYCLE: Mode[] = ["default", "acceptEdits", "plan", "auto"];

/** What pi's terminal shows of each mode in its footer. Over RPC to the GUI's page the mode goes by its name (MODE_ID_KEY). */
const MODE_LABELS: Record<Mode, string> = {
	default: tr("ext.modeDefault"),
	acceptEdits: tr("ext.modeEdits"),
	plan: tr("ext.modePlan"),
	auto: tr("ext.modeAuto"),
	bypass: tr("ext.modeBypass"),
};

/**
 * The labels of the dialogs of this extension: what the user reads, never what a choice is
 * known by. Each choice is read back by its place in its list.
 */
export const PERMISSION_LABELS = {
	allowOnce: p("dialog.allowOnce"),
	deny: p("dialog.deny"),
	denyWithFeedback: p("dialog.denyFeedback"),
	alwaysForSession: (rule: Value): Value => p("dialog.allowSession", { rule }),
	alwaysSaved: (rule: Value): Value => p("dialog.allowSaved", { rule }),
	/** What a choice calls a rule too wide to be repeated in it. */
	proposedRule: p("dialog.proposedRule"),
	/** The approvals of a plan, the one that asks the most afterwards first, and the way back to planning. */
	approvals: { default: p("dialog.approveDefault"), acceptEdits: p("dialog.approveEdits"), auto: p("dialog.approveAuto") } as Record<"default" | "acceptEdits" | "auto", Value>,
	keepPlanning: p("dialog.keepPlanning"),
};

export const MODE_CHOICES: Record<Mode, Value> = {
	default: p("dialog.chooseDefault"),
	acceptEdits: p("dialog.chooseEdits"),
	plan: p("dialog.choosePlan"),
	auto: p("dialog.chooseAuto"),
	bypass: p("dialog.chooseBypass"),
};

const MODE_PROMPTS: Record<Mode, string> = {
	default:
		"Permission mode: default. File edits and commands that change state are shown to the user for approval before they run. Read-only tools and commands run without a question.",
	acceptEdits:
		"Permission mode: acceptEdits. File edits inside the working directory run without a question. Other state-changing commands are shown to the user for approval.",
	plan: `Permission mode: plan. Do not edit files or run commands that change state: such calls are refused. Explore with read-only tools, then call ${PLAN_TOOL} with the complete plan and wait for the user's decision. Do not ask for approval in prose.`,
	auto: "Permission mode: auto. Routine work inside the project runs without a question. A classifier blocks actions that are destructive, reach outside the project, publish or deploy, or touch secrets, unless the user asked for exactly that. When a call is blocked, do not retry it and do not work around the block: take a safer route, or tell the user what you need and why.",
	bypass: "Permission mode: bypass. Tool calls run without approval. Explicit deny rules still apply.",
};

/** Calls sent together are all checked before any of them runs: one that changes state cannot be among them. */
const BATCH_NOTE =
	"Calls sent in one batch are checked before any of them runs. Send a shell command that changes state on its own, and never send a shell command in the same batch as a write or an edit.";
const NOT_ALONE =
	"This shell command changes state and was sent while other tool calls were pending. Calls sent together are all checked before any of them runs, so they could not take its effects into account. Send it again on its own.";
const BEHIND_A_WRITE =
	"A file was written or edited in the same batch. This shell command was checked against the files as they were before that, so the check may no longer hold. Send it again once the write has finished.";
const WRITE_WITH_SHELL =
	"A shell command was sent in the same batch and was checked against the files as they were. This call changes files, so it did not run. Send it again once the command has finished.";
const BEHIND_A_CHANGE =
	"A shell command that changes state was sent in the same batch. This call was checked before that command ran, so the check may no longer hold. Send it again once the command has finished.";
const ASKED_BEHIND_AN_UNASKED_CALL =
	"This call needs a decision, and another call of the same message was already allowed without one and waits for it. Other agents are at work on the same files, and the mode may change: what was allowed may not hold by the time the decision comes. Send this call again in a message of its own.";

/** The files pi loads as instructions from the project and its parent directories. */
const CONTEXT_FILES = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"];
/** How many modules are followed from one that a setting names. */
const MAX_IMPORTED_MODULES = 200;
/** The largest module read for what it imports. */
const LARGEST_MODULE = 4 << 20;
/** The mode file of a team holds one word. */
const LONGEST_MODE_FILE = 64;

/** A settings or MCP file larger than this is not one a person or a tool wrote: it is not read, and the session does not start. */
const LARGEST_CONFIGURATION = 4 << 20;

/** The most values looked at in one configuration file. */
const MOST_VALUES = 200_000;
/** The kinds of resources pi loads from a package: the fields of its manifest, and the folders it looks into when the manifest names none. */
const RESOURCE_KINDS = ["extensions", "skills", "prompts", "themes"];
/** A full-output file of pi's bash tool: `<tmp>/pi-bash-<hex>.log`. */
const BASH_OUTPUT_FILE = /^pi-bash-[0-9a-f]+\.log$/;

/** A subagent in plan mode reports to its caller; it has no plan to get approved. */
const SUBAGENT_READ_ONLY_PROMPT =
	"Permission mode: read-only. Calls that edit files or change state are refused. Work with read-only tools and commands, and give your findings in your final message.";

/** A rule wider than this is shown in the text of the dialog, not repeated in its choices, which must stay on screen. */
const RULE_LABEL_COLUMNS = 60;

/**
 * What an edit or a write would put in the file. Every replacement an edit runs: the ones of
 * its list, and a pair given beside the list, which pi adds to it.
 */
function changeDetail(call: ToolCall): string {
	if (call.toolName === "write" && typeof call.input.content === "string") return `\n${visible(call.input.content)}`;
	if (call.toolName !== "edit") return "";
	return replacementsOf(call.input).map((edit) => `\n- ${visible(edit.oldText)}\n+ ${visible(edit.newText)}`).join("");
}

/**
 * What the user is asked to approve, in full: nothing of it is cut, and nothing of it is
 * left to what draws the call on screen. pi's terminal draws a call from the arguments as
 * the model wrote them, folds a long text and lets a tall one scroll away: what is read
 * there is not for certain what runs. The question carries the change itself.
 */
export function describeCall(call: ToolCall, cwd: string): string {
	const { what, change } = partsOfCall(call, cwd);
	return `${what}${change}`;
}

/** The call in two parts: what is called on what, and the change it makes when it makes one, which starts on a line of its own. */
export function partsOfCall(call: ToolCall, cwd: string): { what: string; change: string } {
	if (call.toolName === "bash") return { what: `$ ${visible(String(call.input.command ?? ""))}`, change: "" };
	if (typeof call.input.path === "string") {
		// Show where the path leads when that is not what it says: a link, a file URL, `..`.
		const reached = targetLocation(call, cwd, os.homedir())?.physical;
		const written = path.resolve(cwd, call.input.path);
		return { what: `${call.toolName} ${visible(call.input.path)}${reached && reached !== written ? ` → ${visible(reached)}` : ""}`, change: changeDetail(call) };
	}
	return { what: `${call.toolName} ${visible(JSON.stringify(call.input))}`, change: "" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A directory as the kernel names it, so that containment compares like with like. */
function realOrSelf(target: string): string {
	return physicalPath(path.resolve(target)) ?? path.resolve(target);
}

/**
 * The built-in rules on the folders the carrier and the desktop keep for the user's interface,
 * read from an environment as the carrier reads it (`extensions/shared/data-root.ts`), each as the
 * kernel reaches it: the runtime folder (`<XDG_RUNTIME_DIR>/sepia`, the lock, the journal and the
 * socket of reopening of each interface), and the data root's `run/` (the same without a runtime
 * directory) and `desktop/` (the desktop's state). A file an agent put there would keep the
 * interface from starting, answer for it, or set what the window shows. They are written from the
 * environment, never by name: a project's own `sepia/run` or `sepia-desktop` folder is the
 * project's. `unread` says why the data root could not be read, where it could not: its two rules
 * are then not written, since no carrier started with that environment keeps anything there.
 */
export function interfaceRules(env: NodeJS.ProcessEnv): { rules: string[]; unread?: string } {
	const runtime = runtimeFolderOf(env);
	const runtimeFolder = runtime === undefined ? undefined : realOrSelf(runtime);
	let dataRoot: string | undefined;
	let unread: string | undefined;
	try {
		dataRoot = realOrSelf(dataRootOf(env));
	} catch (error) {
		unread = error instanceof Error ? error.message : String(error);
	}
	const rules = [
		...(runtimeFolder === undefined ? [] : [`edit(${runtimeFolder}/**)`]),
		...(dataRoot === undefined ? [] : [`edit(${path.join(dataRoot, "run")}/**)`]),
		...(dataRoot === undefined ? [] : [`edit(${path.join(dataRoot, "desktop")}/**)`]),
	];
	return unread === undefined ? { rules } : { rules, unread };
}

/**
 * The built-in read denies on the credential stores of the other coding tools a user may have
 * (plan « sepia-ux », U3; the spike's report, each path read in the tool's source pinned under
 * `.repos/`): an agent never reads another tool's login, whatever the mode, bypass included.
 * Each store by its name from the root of the file system, so that it holds in any home and above
 * the project; and where the tool's own variable moves it, the place that variable names in the
 * environment `env` (pi's process, read once at the start of a session, as `interfaceRules` reads
 * it): Claude Code's `CLAUDE_CONFIG_DIR`, Codex's `CODEX_HOME`, OpenCode's `XDG_DATA_HOME` and
 * `OPENCODE_DB` (an absolute path, or one read from OpenCode's data folder, with its `-wal` and
 * `-shm` beside it), Kimi Code's `KIMI_CODE_HOME`, the old Kimi CLI's `KIMI_SHARE_DIR`, ZCode's
 * `ZCODE_DATA_BASE_DIR` and `ZCODE_CREDENTIALS_FILE`. A variable whose value is not an absolute
 * path is not followed (each tool reads it from its own working directory), and neither is a
 * variable set only in a shell the session does not inherit from.
 */
export function credentialStoreRules(env: NodeJS.ProcessEnv, directories: readonly string[] = []): string[] {
	const absolute = (value: string | undefined): string | undefined => {
		const trimmed = value?.trim();
		return trimmed !== undefined && trimmed !== "" && path.isAbsolute(trimmed) ? realOrSelf(trimmed) : undefined;
	};
	const home = absolute(env.HOME) ?? realOrSelf(os.homedir());
	const claude = absolute(env.CLAUDE_CONFIG_DIR);
	const codex = absolute(env.CODEX_HOME);
	const data = absolute(env.XDG_DATA_HOME) ?? path.join(home, ".local", "share");
	const openCode = path.join(data, "opencode");
	const database = env.OPENCODE_DB?.trim();
	const kimiCode = absolute(env.KIMI_CODE_HOME);
	const kimi = absolute(env.KIMI_SHARE_DIR);
	const zcode = absolute(env.ZCODE_DATA_BASE_DIR);
	const zcodeFile = absolute(env.ZCODE_CREDENTIALS_FILE);
	const zcodeConfig = absolute(env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE);
	const config = absolute(env.XDG_CONFIG_HOME) ?? path.join(home, ".config");
	const openConfig = absolute(env.OPENCODE_CONFIG);
	const openDirectory = absolute(env.OPENCODE_CONFIG_DIR);
	const files = [
		"/**/.claude/.credentials.json",
		"/**/.claude/settings.json",
		"/**/.claude/settings.local.json",
		"/**/.codex/config.toml",
		"/**/.codex/*.config.toml",
		"/**/.kimi-code/config.toml",
		"/**/.kimi/config.json",
		"/**/opencode.json",
		"/**/opencode.jsonc",
		"/**/.config/opencode/config.json",
		"/**/.zcode/v2/provider_config.json",
		"/**/.codex/auth.json",
		"/**/.local/share/opencode/auth.json",
		"/**/.local/share/opencode/opencode*.db*",
		"/**/.kimi-code/credentials/**",
		"/**/.kimi/config.toml",
		"/**/.zcode/v2/credentials.json",
		...(claude === undefined ? [] : [path.join(claude, ".credentials.json"), path.join(claude, "settings.json"), path.join(claude, "settings.local.json")]),
		...(codex === undefined ? [] : [path.join(codex, "auth.json"), path.join(codex, "config.toml"), path.join(codex, "*.config.toml")]),
		path.join(openCode, "auth.json"),
		path.join(config, "opencode", "config.json"),
		path.join(config, "opencode", "opencode.json"),
		path.join(config, "opencode", "opencode.jsonc"),
		...(openConfig === undefined ? [] : [openConfig]),
		...(openDirectory === undefined ? [] : [path.join(openDirectory, "config.json"), path.join(openDirectory, "opencode.json"), path.join(openDirectory, "opencode.jsonc")]),
		// Only OpenCode's explicit relative configuration overrides resolve from a session folder.
		...directories.flatMap(directory => [
			...(env.OPENCODE_CONFIG && !path.isAbsolute(env.OPENCODE_CONFIG) ? [realOrSelf(path.resolve(directory,env.OPENCODE_CONFIG))] : []),
			...(env.OPENCODE_CONFIG_DIR && !path.isAbsolute(env.OPENCODE_CONFIG_DIR) ? ["config.json","opencode.json","opencode.jsonc"].map(name=>realOrSelf(path.resolve(directory,env.OPENCODE_CONFIG_DIR!,name))) : []),
		]),
		path.join(openCode, "opencode*.db*"),
		...(database === undefined || database === "" || database === ":memory:" ? [] : [`${path.isAbsolute(database) ? realOrSelf(database) : path.join(openCode, database)}*`]),
		...(kimiCode === undefined ? [] : [path.join(kimiCode, "credentials", "**"), path.join(kimiCode, "config.toml")]),
		...(kimi === undefined ? [] : [path.join(kimi, "config.toml"), path.join(kimi, "config.json")]),
		...(zcode === undefined ? [] : [path.join(zcode, ".zcode", "v2", "credentials.json"), path.join(zcode, ".zcode", "v2", "provider_config.json")]),
		...(zcodeFile === undefined ? [] : [zcodeFile]),
		...(zcodeConfig === undefined ? [] : [zcodeConfig]),
	];
	return [...new Set(files)].map((file) => `read(${file})`);
}

/**
 * A place protected by its name is one wherever it lies, in a folder above the project too:
 * its pattern starts at the root of the file system. A pattern that starts with two stars is
 * read from the root a path is in, as a rule is, and the names above that root are not held
 * against it.
 */
const anywhere = (glob: string): string => (glob.startsWith("**/") ? `/${glob}` : glob);

/**
 * The mode of the session the user talks to, as a subagent must follow it. When the team
 * directory cannot say, the answer is the strictest mode: a subagent that has lost its caller's
 * mode must not carry on with whatever it started with.
 */
function followedMode(): Mode {
	const teamDir = process.env[ENV_TEAM_DIR];
	if (!teamDir) return "plan";
	// Missing, unreadable or replaced by something else (every agent of the team may write there): nothing valid to follow.
	const value = textOfRegularFile(path.join(teamDir, MODE_FILE), LONGEST_MODE_FILE)?.trim();
	return value !== undefined && isMode(value) ? value : "plan";
}

export default function (pi: ExtensionAPI) {
	const harness = runtimeHarness(getAgentDir());
	/** Pending calls retain the exact approved target up to the start of their one execution. */
	const inFlight = new Map<string, { change: Change; shell: boolean; unasked: boolean; approved?: { tool: string; path: string } }>();
	if (desktopPlatform) {
		registerDesktopTools(pi, (id, tool) => {
			const pending = inFlight.get(id);
			const target = pending?.approved;
			if (pending) delete pending.approved;
			return target?.tool === tool ? target.path : undefined;
		});
	}
 if(strictTask()){
  pi.registerTool({...createReadToolDefinition("/project"),executionMode:"sequential"});
  pi.registerTool({...createEditToolDefinition("/project"),executionMode:"sequential"});
  pi.registerTool({...createWriteToolDefinition("/project"),executionMode:"sequential"});
 }
	// A store is held, from this load on, to what the start of the process verified.
	const store = holdToTheVerifiedStore();
	// The project a GUI server names leaves the environment as this loads, before any command or agent could inherit it.
	guiProject();
	let mode: Mode = DEFAULT_CONFIG.defaultMode;
	let config: PermissionsConfig = structuredClone(DEFAULT_CONFIG);
	let configSources: string[] = [];
	/** The rules of each file, and the built-in ones, as they were read: what `/permissions rules` lists, by where each comes from. */
	let ruleLayers: RuleLayer[] = [];
	let builtInDeny: string[] = [];
	let configuredRules: RuleSet = { allow: [], ask: [], deny: [] };
	/** The instructions the store this package runs from ships, as the context file pi is handed: read when the session starts. */
	let instructions: { path: string; content: string } | undefined;
	/** pi was told to read no context file: the instructions a store ships are one. */
	let contextFilesOff = false;
	/** The user's rule file is unusable: nothing runs without the user's approval. */
	let lockdown = false;
	/** Why no call may run: the checks of this session are not set up yet, or could not be. */
	let notStarted: string | undefined = "the session has not started";
	/** Globs for the code and instructions the settings load from outside the usual places. */
	let referencedResources: string[] = [];
	/** The PATH this process starts programs by name with, as it stands when the session starts. */
	let searchPath: SearchPath = { entries: [] };
	/** The variables a program this process starts inherits, as they stand when the session starts. */
	let inherited: Readonly<Record<string, string | undefined>> = {};
	/** The entries of that PATH that may lead a name into a workspace while the session lasts, with the roots they were looked for with: looked for once for a workspace, as the PATH is read once. The ones the kernel reached nowhere are among them, and each decision looks at those kept again. */
	let leadingInside: { roots: string; entries: readonly string[] } | undefined;
	/** The pi that runs this session and what starts it, as files and folders, with the symbolic links on the way to them. */
	let runningPi: { places: string[]; links: string[] } = { places: [], links: [] };
	/** The files that tell git, ripgrep and bash what to start by themselves, as they are named when the session starts: see `configurationsOfPrograms`. */
	let programConfigurations: ProgramConfiguration[] = [];
	/** Full-output files pi's bash tool wrote in this session: the agent may read them back. */
	const outputFiles = new Set<string>();
	/** What this conversation keeps across /new, /resume and /reload. Set when the session starts. */
	let state: SessionState = { mode: undefined, sessionAllow: [], teamDir: undefined };
	const sessionAllow: Rule[] = [];
	let consecutiveBlocks = 0;
	let totalBlocks = 0;

	pi.registerFlag("permission-mode", {
		description: `Permission mode at startup: ${MODES.join(", ")}`,
		type: "string",
	});

	let taskRules:Pick<RuleSet,"ask"|"deny">={ask:[],deny:[]};
 const rules = (): RuleSet => ({ allow: [...configuredRules.allow, ...sessionAllow], ask:[...configuredRules.ask,...taskRules.ask],deny:[...configuredRules.deny,...taskRules.deny] });
 publishReadPolicy(ctx=>{
  if(notStarted!==undefined)throw new Error("SEPIA_LSP_REFUSED");
  reloadConfig(ctx);
  return file=>notStarted===undefined && !lockdown && decidePresented("plan",{toolName:"read",input:{path:file}},{readOnly:true,openWorld:false},rules(),engineEnv(ctx)).decision.action==="allow";
 },ctx=>{
  if(notStarted!==undefined)throw new Error("SEPIA_LSP_REFUSED");reloadConfig(ctx);
  if(lockdown)throw new Error("SEPIA_LSP_REFUSED");
  return createHash('sha256').update(JSON.stringify({rules:rules(),cwd:ctx.cwd,roots:config.additionalDirectories})).digest('hex');
 });

	/** The project this session works in: its own directory, or for a subagent the caller's project. */
	function projectRoot(ctx: ExtensionContext): string {
		return realOrSelf((isSubagent() && process.env[ENV_PROJECT_ROOT]) || ctx.cwd);
	}

	/** The team directory this session publishes to or follows, if it has one. */
	function teamDirectory(): string | undefined {
		return isSubagent() ? process.env[ENV_TEAM_DIR] || undefined : state.teamDir;
	}

	function engineEnv(ctx: ExtensionContext): EngineEnv {
		const home = os.homedir();
		const agentDir = realOrSelf(getAgentDir());
		const root = projectRoot(ctx);
		const extra = config.additionalDirectories.map((entry) => realOrSelf(filePath(entry, root, home)));
		const team = teamDirectory();
		const workspaceRoots = [root, ...extra];
		// Following every entry of the PATH costs more than most decisions: done once for a workspace. A decision follows the ones kept here, where a folder may have been made since.
		const roots = workspaceRoots.join("\n");
		if (leadingInside?.roots !== roots) leadingInside = { roots, entries: entriesInside(searchPath, workspaceRoots) };
		return {
			cwd: ctx.cwd,
			home,
			ruleBase: root,
			workspaceRoots,
			// What a session may read without a question outside its project: its own skills,
			// prompts, agent definitions and pi's documentation.
			readableRoots: [
				...["skills", "prompts", "agents"].map((entry) => realOrSelf(path.join(PACKAGE_ROOT, entry))),
				...["skills", "prompts", "agents", "install", "npm", "git"].map((entry) => path.join(agentDir, entry)),
			],
			// And, in the temporary directory, only the output files pi wrote for this session.
			readableFiles: [...outputFiles],
			// Everything that decides what code or instructions the agent loads next time, and
			// the channel through which subagents follow the user's mode.
			protectedPaths: [
				`${agentDir}/**`,
				`${realOrSelf(PACKAGE_ROOT)}/**`,
				`**/${CONFIG_DIR_NAME}/**`,
				"**/.agents/skills/**",
				"**/.git/**",
				...CONTEXT_FILES.map((name) => `**/${name}`),
				...(team ? [`${realOrSelf(team)}/**`] : []),
			].map(anywhere),
			// What that configuration names: the code pi loads or starts next time.
			namedPaths: referencedResources,
			agentPlaces: runningPi.places,
			agentLinks: runningPi.links,
			programConfigurations,
			searchPath: { ...searchPath, inside: leadingInside.entries },
			environment: inherited,
		};
	}

	/**
	 * The pi that runs this session and what starts it, as files and folders, each by the path
	 * as given and as the kernel reaches it: the script this process was started with, the
	 * package pi's own code is in, and the folder of launchers of a repository that holds pi
	 * under its `node_modules`, whose `bin/pi` starts that pi. That repository is looked for
	 * from the package as pi's code sees it and from the script as it was given: where its
	 * `node_modules` is a link, node keeps the link in the path of the script and follows it
	 * for the code. The package is kept by the path a launcher that is the script opens it by
	 * too: `bin/pi` looks for pi under the `node_modules` of the folder that holds its own
	 * folder, as the kernel reaches it, and what stands at that path is the pi the next start
	 * runs, whether or not a package stands there. The launchers of this package are protected
	 * with the rest of it. With them come the symbolic links the kernel goes through on its way
	 * to each place: one given another target leads the same path elsewhere. A place that is
	 * the project or the home directory, or holds one, is left out: everything else lives there.
	 * A link is none of these: what stands below it by its name is no place of the running pi.
	 */
	function placesOfTheRunningPi(root: string): { places: string[]; links: string[] } {
		const script = typeof process.argv[1] === "string" && process.argv[1] !== "" ? path.resolve(process.argv[1]) : undefined;
		const packageDir = path.resolve(getPackageDir());
		const repositories = [/^(.*)\/node_modules\/(?:@[^/]+\/)?[^/]+$/.exec(packageDir)?.[1], script === undefined ? undefined : /^(.*?)\/node_modules\//.exec(script)?.[1]];
		const launchers = [...new Set(repositories)].flatMap((repository) => (repository !== undefined && isFile(path.join(repository, "bin", "pi")) ? [path.join(repository, "bin")] : []));
		// The name pi's package goes by under a `node_modules`, which is where a launcher looks for it.
		const packaged = /\/node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(packageDir)?.[1];
		const opened = script === undefined || packaged === undefined ? [] : [path.join(path.dirname(path.dirname(realOrSelf(script))), "node_modules", packaged)];
		const given = [...(script === undefined ? [] : [script]), packageDir, ...launchers, ...opened];
		const kept = (place: string): boolean => !holdsTheProjectOrTheHome(place, root);
		const followed = given.map((place) => ({ place, ...placeOf(place) }));
		return {
			places: [...new Set(followed.flatMap(({ place, physical }) => [place, physical ?? place]))].filter(kept),
			links: [...new Set(followed.flatMap(({ links }) => links))],
		};
	}

	/**
	 * The files that tell git, ripgrep and bash what to start by themselves, as the environment
	 * this process has when the session starts names them: every file git looks for besides a
	 * repository's with every file one of them includes, the file of options of ripgrep, and
	 * the file bash reads before each line it is handed (`BASH_ENV`), whether or not a file
	 * stands there. What they name is taken for the user's choice on every line of git and of
	 * ripgrep, and bash runs its file before every line of the session, so each is kept as the
	 * pi that runs the session is: by the path it is named by and by the path the kernel
	 * reaches, with the symbolic links on the way. A path that is not written in full is read
	 * from the directory the session works in and from the root of its project. A file the
	 * user's configuration comes to include while the session lasts is not one of them until
	 * the session starts again.
	 */
	function configurationsOfPrograms(ctx: ExtensionContext): ProgramConfiguration[] {
		const entries = shellEntries(searchPath);
		// The system's configuration is the one of the git the PATH resolves, as the engine reads it.
		const gitIn = (directory: string): string | undefined => {
			const git = programOnPath("git", entries, directory);
			return git === undefined ? undefined : physicalPath(git);
		};
		const candidates = configurationCandidates(inherited, inherited.HOME ?? os.homedir(), [...new Set([ctx.cwd, projectRoot(ctx)])], gitIn);
		const kept = (what: Value, files: readonly string[]): ProgramConfiguration => {
			const followed = files.map((file) => ({ file, ...placeOf(file) }));
			return { what, places: [...new Set(followed.flatMap(({ file, physical }) => [file, physical ?? file]))], links: [...new Set(followed.flatMap(({ links }) => links))] };
		};
		return [kept(p("reason.configGit"), candidates.git), kept(p("reason.configRipgrep"), candidates.ripgrep), kept(p("reason.configBash"), candidates.bash)];
	}

	/**
	 * A local path pi loads or runs, as globs: the place itself and, for a file, the folder it
	 * is in, since a module imports its neighbours and a script sources them. Not when that
	 * folder is the project or the home directory, or above them: everything else lives there.
	 */
	function codeAt(place: string, root: string): string[] {
		const globs = [place, `${place}/**`];
		const folder = path.dirname(place);
		const holdsEverything = holdsTheProjectOrTheHome(folder, root);
		if (isFile(place) && !holdsEverything) globs.push(`${folder}/**`);
		return globs;
	}

	/** Whether a place is the project or the home directory, or above them: it cannot be kept from the agent whole. */
	const holdsTheProjectOrTheHome = (place: string, root: string): boolean => [root, os.homedir()].some((held) => isOrHolds(place, held));

	/**
	 * A JSON file as an object, or undefined when there is none or pi itself could not read
	 * it. Something that is no regular file (a pipe would never end) is not read. A file too
	 * large to be read here, or one another process's write lease holds past the one wait
	 * (`held`), is one pi may still read: what it names cannot be known, and that stops the
	 * start.
	 */
	function jsonObject(file: string): Record<string, unknown> | undefined {
		const read = readJsonFile(file, LARGEST_CONFIGURATION);
		if ("problem" in read && (read.problem === "too large" || read.problem === "held"))
			throw new Error(read.problem === "held" ? `${file} is held by another process's write lease, so the code it names cannot be read` : `${file} is too large to be read for the code it names`);
		return "value" in read && isRecord(read.value) ? read.value : undefined;
	}

	/** Every string under a value, however deep it is nested. More values than a configuration holds stop the start. */
	function stringsUnder(value: unknown, file: string): string[] {
		const found: string[] = [];
		const pending: unknown[] = [value];
		for (let seen = 0; pending.length > 0; seen++) {
			if (seen > MOST_VALUES) throw new Error(`${file} holds more values than are read for the code they name`);
			const next = pending.pop();
			if (typeof next === "string") found.push(next);
			else if (Array.isArray(next)) for (const inner of next) pending.push(inner);
			else if (isRecord(next)) for (const inner of Object.values(next)) pending.push(inner);
		}
		return found;
	}

	/** Every MCP server a configuration declares: an object with a command or an address, at any depth. */
	function serversIn(config: Record<string, unknown>, file: string): Record<string, unknown>[] {
		const found: Record<string, unknown>[] = [];
		const pending: unknown[] = [config];
		for (let seen = 0; pending.length > 0; seen++) {
			if (seen > MOST_VALUES) throw new Error(`${file} holds more values than are read for the code they name`);
			const next = pending.pop();
			if (Array.isArray(next)) for (const inner of next) pending.push(inner);
			if (!isRecord(next)) continue;
			if (typeof next.command === "string" || typeof next.url === "string") found.push(next);
			else for (const inner of Object.values(next)) pending.push(inner);
		}
		return found;
	}

	/**
	 * Every value of a file that pi would run as a command: a JSON string that starts with `!`,
	 * wherever it stands. They are taken from the text and not from the parsed file, so that
	 * nothing pi tolerates there (a comment, a mark at its start) hides one.
	 */
	function commandsIn(file: string): string[] {
		const read = readRegularFile(file, LARGEST_CONFIGURATION);
		if ("problem" in read && (read.problem === "too large" || read.problem === "held"))
			throw new Error(read.problem === "held" ? `${file} is held by another process's write lease, so the commands it names cannot be read` : `${file} is too large to be read for the code it names`);
		if (!("text" in read)) return [];
		// As pi takes them: from the value it parses, where the mark may be written as an escape and
		// a comment may stand between a key and its value.
		let value: unknown;
		try {
			value = parsedAsPi(read.text, true);
		} catch {
			// A file pi cannot parse either: what its text holds is all there is to read.
		}
		const parsed = stringsUnder(value, file).filter((command) => command.startsWith("!"));
		// And from the text, so that nothing pi tolerates there and this does not hides one.
		const written = [...read.text.matchAll(/"!((?:[^"\\]|\\[\s\S])*)"/g)].map((match) => {
			try {
				return `!${JSON.parse(`"${match[1]}"`)}`;
			} catch {
				return `!${match[1]}`;
			}
		});
		return [...parsed, ...written];
	}

	/** The extensions given on pi's own command line. */
	function extensionsOnCommandLine(cwd: string, root: string): string[] {
		const globs: string[] = [];
		process.argv.forEach((arg, index) => {
			const value = arg === "--extension" || arg === "-e" ? process.argv[index + 1] : arg.startsWith("--extension=") ? arg.slice("--extension=".length) : undefined;
			if (value !== undefined && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) globs.push(...givenAsAPackage(realOrSelf(filePath(value, cwd, os.homedir())), root));
		});
		return globs;
	}

	/**
	 * Every local path a configuration file names for something pi loads or starts, as globs.
	 * Only the keys pi reads such a thing from are read (`configuration-keys.ts`): the settings
	 * that name a program or a place of resources, and of an MCP server its command line. There
	 * a name comes in more ways than can be listed: in a string of several words, as the value
	 * of an option or of a variable, as the directory to start in. So every string under those
	 * keys is cut into words as a shell would and at `=`, and each word is tried as a path from
	 * every directory the file could mean it from. What exists is protected: a file with the
	 * folder its neighbours are in, a directory with what it holds.
	 */
	/** A word that is a file name: its last segment holds a dot and a short extension, as `server.js` or `index.mjs` do. */
	function namesAFile(word: string): boolean {
		return /\.[A-Za-z][A-Za-z0-9]{0,5}$/.test(word);
	}

	function pathsMentionedIn(file: string, bases: readonly string[], root: string, kind: "settings" | "servers" | "commands"): string[] {
		const config = kind === "commands" ? undefined : jsonObject(file);
		const servers = config && kind === "servers" ? serversIn(config, file) : [];
		const strings =
			kind === "commands"
				? commandsIn(file)
				: !config
					? []
					: kind === "settings"
						? SETTINGS_THAT_NAME_CODE.flatMap((key) => stringsUnder(config[key], file))
						: servers.flatMap((server) => SERVER_KEYS_THAT_NAME_CODE.flatMap((key) => stringsUnder(server[key], file)));
		if (strings.length === 0) return [];
		// pi runs a value that starts with `!` as a command, and replaces `${NAME}` and `$NAME`
		// by the variable of its environment: both readings are kept.
		const wordsOf = (texts: readonly string[]): string[] => {
			const replaced = texts.map((text) => text.replace(/^!/, "")).flatMap((text) => [text, text.replace(/\$\{(\w+)\}|\$(\w+)/g, (_all, braced: string | undefined, bare: string | undefined) => process.env[braced ?? bare ?? ""] ?? "")]);
			return [...new Set(replaced.flatMap((text) => [text, ...text.split(/[\s"'=,;:]+/)]))].filter(
				(word) => word !== "" && word.length < 1024 && !/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(word) && !/^[!+-]/.test(word),
			);
		};
		const words = wordsOf(strings);
		// The words that name a package, and those that name an extension: a folder is read by its manifest there, or as a folder of extensions.
		const under = (key: string): Set<string> => new Set(kind === "settings" && config ? wordsOf(stringsUnder(config[key], file)) : []);
		const [packages, extensions] = [under("packages"), under("extensions")];
		// What a server known to work on the folders it is given is given after its name is
		// the project's own, not code of the server. Any other program may be a launcher, and
		// the folder after it what it starts.
		const worksOn = new Set<string>();
		for (const server of servers) {
			const args = Array.isArray(server.args) ? server.args.filter((arg): arg is string => typeof arg === "string") : [];
			const command = path.basename(String(server.command));
			const known = (word: string) => SERVERS_THAT_WORK_ON_THEIR_ARGUMENTS.includes(word.replace(/(?<=.)@[^@/]*$/, ""));
			// The server itself, or the package a runner is told to fetch: the first word after the
			// runner's flags. An option that may take that word for its value is no flag.
			const named = known(command) ? -1 : PACKAGE_RUNNERS.includes(command) ? args.findIndex((arg) => !RUNNER_FLAGS.includes(arg)) : undefined;
			if (named === undefined || (named >= 0 && !known(args[named]))) continue;
			for (const arg of args.slice(named + 1)) worksOn.add(arg);
		}
		const at = (word: string, base: string): { place: string; directory: boolean; missing: boolean } | undefined => {
			let place: string;
			try {
				place = realOrSelf(filePath(word, base, os.homedir()));
			} catch {
				return undefined;
			}
			let stats: ReturnType<typeof statSync>;
			try {
				stats = statSync(place, { throwIfNoEntry: false });
			} catch {
				// A name too long, a link that loops, a folder that may not be entered: not
				// something that can be looked at, so nothing is known of it.
				stats = undefined;
			}
			if (stats) return { place, directory: stats.isDirectory(), missing: false };
			// A name its loader completes: node adds an extension, python reads `a.b` as `a/b.py`.
			const completed = [
				...[".js", ".mjs", ".cjs", ".ts", ".mts", ".json", ".py"].map((extension) => `${place}${extension}`),
				...(/^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+$/.test(word) ? [`${path.join(base, ...word.split("."))}.py`, path.join(base, ...word.split("."), "__init__.py")] : []),
			].find((candidate) => isFile(candidate));
			if (completed !== undefined) return { place: realOrSelf(completed), directory: false, missing: false };
			// Written as a path and not there, or not to be looked at: the file that would be loaded once it is.
			// A word that is a file name — its own extension, which a runtime completes — is one too, where a flag
			// and the name of a package are none.
			return word.includes("/") || namesAFile(word) ? { place, directory: false, missing: true } : undefined;
		};
		const wide = (place: string): boolean => holdsTheProjectOrTheHome(place, root);
		// A directory the file names (a `cwd`, a `--directory`) is protected with all it holds: what
		// another word means from there needs no look of its own.
		const globs: string[] = [];
		for (const word of words) {
			for (const base of bases) {
				const found = at(word, base);
				if (!found) continue;
				if (wide(found.place)) {
					// The project itself, or what holds it, cannot be kept from the agent: what a
					// runtime starts from the project is, with what that imports.
					if (kind === "servers" && found.place === root) globs.push(...entriesOf(root, root).flatMap((entry) => moduleAt(entry, root)));
					// The project, or what holds it, named as a package or as an extension by a setting: what
					// pi loads from it now, and what decides that load, with where pi looks, there yet or not.
					if (packages.has(word) || extensions.has(word)) globs.push(...loadedFromAFolderNotKeptWhole(found.place, root, extensions.has(word)));
					continue;
				}
				if (found.missing) globs.push(found.place, `${found.place}/**`);
				else if (!found.directory) globs.push(...moduleAt(found.place, root));
				else if (!worksOn.has(word)) globs.push(found.place, `${found.place}/**`, ...entriesOf(found.place, root).flatMap((entry) => moduleAt(entry, root)));
			}
		}
		return [...new Set(globs)];
	}

	const isFile = (place: string): boolean => {
		try {
			return statSync(place, { throwIfNoEntry: false })?.isFile() === true;
		} catch {
			return false;
		}
	};

	const isDirectory = (place: string): boolean => {
		try {
			return statSync(place, { throwIfNoEntry: false })?.isDirectory() === true;
		} catch {
			return false;
		}
	};

	/**
	 * What pi loads from a folder that cannot be kept from the agent whole, the project or what
	 * holds it, when it is named as a package or as an extension. What decides the load is
	 * protected whether it is there yet or not: the manifest, an index, the folder pi looks
	 * into for each kind of resource. A folder a setting names as an extension is read as a
	 * folder of extensions for want of a manifest entry and of an index: every script in it is
	 * loaded and every folder in it looked into, so those too, there or not. What pi takes from
	 * the folder now goes with it, and what that imports. A folder above the project is looked
	 * into as the project is: what its manifest names, its index, an extension of its
	 * conventional folder or, read as a folder of extensions, a script or a folder in it, may
	 * be a file of the project or import one.
	 */
	function loadedFromAFolderNotKeptWhole(place: string, root: string, asFolderOfExtensions: boolean): string[] {
		const at = (...names: string[]): string => path.join(place, ...names);
		const globs = [at("package.json"), ...["index.ts", "index.js", "index.mjs", "index.cjs"].map((name) => at(name)), ...RESOURCE_KINDS.flatMap((kind) => [at(kind), `${at(kind)}/**`])];
		const manifest = jsonObject(at("package.json"));
		const declared = isRecord(manifest?.pi) ? manifest.pi : {};
		const entries: unknown[] = Array.isArray(declared.extensions) ? declared.extensions : [];
		const started = entries.some((entry) => typeof entry === "string" && existsSync(path.resolve(place, entry))) || isFile(at("index.ts")) || isFile(at("index.js"));
		const folderOfExtensions = asFolderOfExtensions && !started;
		if (folderOfExtensions) globs.push(at("*.ts"), at("*.js"), at("*", "index.ts"), at("*", "index.js"), at("*", "package.json"));
		const loaded = [...entriesOf(place, root), ...discoveredExtensions(at("extensions"), root), ...(folderOfExtensions ? discoveredExtensions(place, root) : [])];
		return [...globs, ...loaded.flatMap((entry) => moduleAt(entry, root))];
	}

	/** What pi loads from a place given to it as a package: a file with what it imports, a folder whole with what its manifest names outside it. */
	function givenAsAPackage(place: string, root: string): string[] {
		if (!isDirectory(place)) return moduleAt(place, root);
		if (holdsTheProjectOrTheHome(place, root)) return loadedFromAFolderNotKeptWhole(place, root, false);
		return [place, `${place}/**`, ...entriesOf(place, root).flatMap((entry) => moduleAt(entry, root))];
	}

	/**
	 * What an entry of a package's manifest names, as pi reads it: a file, a folder with every
	 * extension in it, or a pattern. A pattern stands for what it matches now and, as a
	 * pattern of its own, for the file that would match it later. node reads more in a pattern
	 * than the matcher of this package does (braces, a set, a group): such a pattern stands
	 * for everything under the folder it starts in, since a narrower reading would leave out
	 * a file pi loads. An entry that names what is not there yet is the file pi loads once it
	 * is. A folder that is the project or holds it is not taken whole: only the extensions
	 * found in it now.
	 */
	function manifestEntry(entry: string, directory: string, root: string, seen: Set<string>): string[] {
		const pattern = entry.includes("*") || entry.includes("?");
		let places = [path.resolve(directory, entry)];
		if (pattern) {
			try {
				places = globSync(entry, { cwd: directory }).map((match) => path.resolve(directory, match));
			} catch {
				// A pattern node cannot expand is one pi cannot load from either.
				places = [];
			}
		}
		const found = places.flatMap((place) => {
			if (isFile(place) || !isDirectory(place)) return [place];
			const inside = discoveredExtensions(place, root, seen);
			return holdsTheProjectOrTheHome(place, root) ? inside : [place, ...inside];
		});
		if (!pattern) return found;
		if (!/[{}[\]()\\]/.test(entry)) return [...found, path.resolve(directory, entry)];
		const parts = entry.split("/");
		const plain = parts.slice(0, parts.findIndex((part) => /[*?{}[\]()\\]/.test(part))).join("/");
		return [...found, path.resolve(directory, plain === "" && entry.startsWith("/") ? "/" : plain)];
	}

	/**
	 * The files pi or node start from in a directory: its index, and what its package.json
	 * names, for node and for each kind of resource pi loads. A manifest may name the folder it
	 * is in, or two may name each other: a folder is read once.
	 */
	function entriesOf(directory: string, root: string, seen = new Set<string>()): string[] {
		const reached = realOrSelf(directory);
		if (seen.has(reached)) return [];
		seen.add(reached);
		const found = ["index.ts", "index.js", "index.mjs", "index.cjs", "__main__.py", "main.py"].map((name) => path.join(directory, name)).filter(isFile);
		// A Go program is every source file of its directory, which go lists by the bytes of the names.
		try {
			const sources = folderEntries(directory).filter((entry) => entry.text.endsWith(".go"));
			found.push(...sources.filter((entry) => entry.spelled).map((entry) => path.join(directory, entry.text)).filter(isFile));
			// A source whose name is no valid UTF-8 is one no path names: which files the program is made of is not known, and every Go source of the directory is protected, by its pattern.
			if (sources.some((entry) => !entry.spelled)) found.push(path.join(directory, "*.go"));
		} catch {
			// Not a directory that can be listed: nothing starts from it.
		}
		const manifest = jsonObject(path.join(directory, "package.json"));
		if (manifest) {
			const named: unknown[] = [manifest.main, ...(typeof manifest.bin === "string" ? [manifest.bin] : Object.values(isRecord(manifest.bin) ? manifest.bin : {}))];
			for (const entry of named) if (typeof entry === "string" && isFile(path.resolve(directory, entry))) found.push(path.resolve(directory, entry));
			const declared = isRecord(manifest.pi) ? manifest.pi : {};
			for (const kind of RESOURCE_KINDS) for (const entry of Array.isArray(declared[kind]) ? declared[kind] : []) if (typeof entry === "string") found.push(...manifestEntry(entry, directory, root, seen));
		}
		return found.map((entry) => realOrSelf(entry));
	}

	/**
	 * Every extension pi finds in a folder of extensions: what the folder's own manifest names
	 * or its index, which pi takes first, then each file, and what each folder there starts from.
	 * The folder is listed as pi's loader lists it, names as text: an entry whose name is no
	 * valid UTF-8 is one pi looks for under another name and does not load.
	 */
	function discoveredExtensions(directory: string, root: string, seen = new Set<string>()): string[] {
		const own = entriesOf(directory, root, seen);
		let names: string[];
		try {
			names = readdirSync(directory);
		} catch {
			return own;
		}
		const inside = names.flatMap((name) => {
			const place = path.join(directory, name);
			if (isFile(place)) return /\.[cm]?[jt]s$/.test(name) ? [realOrSelf(place)] : [];
			return entriesOf(place, root, seen);
		});
		return [...own, ...inside];
	}

	/** A module pi loads, with the modules it imports by a relative path, each with its folder. */
	function moduleAt(place: string, root: string): string[] {
		const globs = new Set<string>();
		const pending = [place];
		const seen = new Set<string>();
		while (pending.length > 0 && seen.size < MAX_IMPORTED_MODULES) {
			const file = pending.pop() as string;
			if (seen.has(file)) continue;
			seen.add(file);
			for (const glob of codeAt(file, root)) globs.add(glob);
			if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
			// A pipe or a device in the place of a module is not read: it is protected, and nothing is known of what it imports.
			const source = textOfRegularFile(file, LARGEST_MODULE);
			if (source === undefined) continue;
			// Each blank is read once: a run of them after a keyword is matched in one way only.
			for (const match of source.matchAll(/(?:from|import|require)\s*(?:\(\s*)?["'](\.{1,2}\/[^"']+)["']/g)) {
				const target = path.resolve(path.dirname(file), match[1]);
				const candidates = [target, ...[".ts", ".tsx", ".mts", ".js", ".mjs", ".cjs", ".json"].map((extension) => `${target}${extension}`), ...["index.ts", "index.js", "index.mjs"].map((name) => path.join(target, name))];
				const found = candidates.find((candidate) => isFile(candidate));
				if (found) pending.push(realOrSelf(found));
			}
		}
		return [...globs];
	}

	function toolMeta(toolName: string): ToolMeta {
		if (INTERNAL_TOOLS.has(toolName)) return { internal: true };
		const hints = pi.getAllTools().find((tool) => tool.name === toolName)?.annotations;
		// MCP semantics: without a hint a tool is neither read-only nor confined to a closed world.
		return { readOnly: hints?.readOnlyHint === true, openWorld: hints?.openWorldHint ?? true };
	}

	function reloadConfig(ctx: ExtensionContext): void {
		const report = (message: Value) => {
			if (ctx.hasUI) notify(ctx, message, "error");
			else console.error(`sepia permissions: ${render(processLanguage(), message)}`);
		};
		// A project file can only add deny and ask rules, so it is read whether or not pi
		// considers the project trusted: tightening needs no trust.
		const root = projectRoot(ctx);
		const loaded = loadConfig(userConfigPath(getAgentDir()), projectConfigPath(root, CONFIG_DIR_NAME), SHIPPED?.rules);
		config = loaded.config;
		configSources = loaded.sources;
		ruleLayers = loaded.layers;
		lockdown = loaded.lockdown;
		// A problem may quote text from a repository's file: it is shown, never sent to the terminal as is.
		for (const problem of loaded.problems) report(p("dialog.permissionsProblem", { detail: printable(problem) }));
		if (lockdown) {
			report(p("dialog.permissionsInvalid", {}));
		}
		// The folders of the user's interface, from the environment of pi's process: where it names no data root, the session says so.
		const ownFolders = interfaceRules(process.env);
		if (ownFolders.unread !== undefined) report(p("dialog.permissionsFolders", { detail: printable(ownFolders.unread) }));
		const agentDir = realOrSelf(getAgentDir());
		const projectDir = path.join(root, CONFIG_DIR_NAME);
		const projectResources = [
			...pathsMentionedIn(path.join(projectDir, "settings.json"), [projectDir, root, ctx.cwd], root, "settings"),
			...pathsMentionedIn(path.join(projectDir, "mcp.json"), [root, ctx.cwd, projectDir], root, "servers"),
		];
		referencedResources = [
			...pathsMentionedIn(path.join(agentDir, "settings.json"), [agentDir, root, ctx.cwd], root, "settings"),
			...pathsMentionedIn(path.join(agentDir, "mcp.json"), [root, ctx.cwd, agentDir], root, "servers"),
			// A command pi runs for a key or a header starts in the directory of the session.
			...FILES_WITH_COMMAND_VALUES.flatMap((name) => pathsMentionedIn(path.join(agentDir, name), [ctx.cwd, root, agentDir], root, "commands")),
			...projectResources,
			...extensionsOnCommandLine(ctx.cwd, root),
			// The extensions pi finds by itself import code too, from anywhere in the project.
			...[path.join(projectDir, "extensions"), path.join(agentDir, "extensions")].flatMap((folder) => discoveredExtensions(folder, root)).flatMap((entry) => moduleAt(entry, root)),
			// What the project's own code imports from a dependency is code pi runs too, from
			// whichever node_modules stands between that code and the root; so is a package
			// that a server is started from by its name alone.
			...(projectResources.length > 0 || ["extensions", "settings.json", "mcp.json"].some((name) => existsSync(path.join(projectDir, name))) ? [`${root}/**/node_modules/**`, `${root}/node_modules/**`] : []),
		];
		// pi's own credentials are never for the agent, whatever the configuration says: this
		// agent directory's, and any other one's by name. The name is looked for from the root
		// of the file system: the directory may be the project itself, or hold it.
		builtInDeny = [
			`read(${agentDir}/auth.json)`,
			`read(${agentDir}/mcp-auth.json)`,
			"read(/**/agent/auth.json)",
			"read(/**/agent/mcp-auth.json)",
			"bash(pi auth:*)",
			`read(${agentDir}/models.json)`,
			"read(/**/agent/models.json)",
			`read(${agentDir}/models.json.*)`,
			"read(/**/agent/models.json.*)",
			// The carrier's own commands verify, repair and apply the installation: the user's
			// to run. What the carrier hands pi is read as pi's (`sepia auth …`).
			`bash(${CARRIER_PROGRAM} ${CARRIER_OWN_COMMAND}:*)`,
			// The stores are written by the carrier alone: a store changed under a session is one
			// its next reload ends, and a lock taken away lets a gc remove a store in use.
			...(STORES === undefined ? [] : [`edit(${realOrSelf(STORES)}/**)`]),
			// The folders the GUI serves are the user's choice, kept by its server alone: a folder
			// an agent put there would be offered as the user's. This agent directory's file and its
			// drafts, and any other agent directory's by name.
			`edit(${agentDir}/sepia/gui-folders.json)`,
			`edit(${agentDir}/sepia/gui-folders.json.*)`,
			"edit(/**/sepia/gui-folders.json)",
			"edit(/**/sepia/gui-folders.json.*)",
			// The GUI holds the one interface of an agent directory, and each session's one live thread,
			// by a socket of this folder: a file an agent put at one of its names would keep the
			// interface or the session from starting. This agent directory's folder, and any other's by name.
			`edit(${agentDir}/sepia/holds/**)`,
			"edit(/**/sepia/holds/**)",
			// Saved designs include private notes and input fields. Only the GUI host owns this store.
			...["read", "edit"].flatMap(op => [
				`${op}(${agentDir}/sepia/studio.json*)`,
				`${op}(/**/sepia/studio.json*)`,
			]),
			// Only the settings panel and the operator's terminal edit harness preferences.
			`edit(${agentDir}/sepia/harness.json)`,
			`edit(${agentDir}/sepia/harness.json.*)`,
			"edit(/**/sepia/harness.json)",
			"edit(/**/sepia/harness.json.*)",
			// The profiles are the user's choice, kept by the GUI's server alone (`shared/profiles.ts`): a
			// profile an agent wrote would point the next session at a provider of its choosing. This agent
			// directory's file, its drafts and its lock, and any other agent directory's by name.
			`edit(${agentDir}/sepia/profiles.json)`,
			`edit(${agentDir}/sepia/profiles.json.*)`,
			"edit(/**/sepia/profiles.json)",
			"edit(/**/sepia/profiles.json.*)",
			`edit(${agentDir}/sepia/login-device.json)`,
			`edit(${agentDir}/sepia/login-device.json.*)`,
			"edit(/**/sepia/login-device.json)",
			"edit(/**/sepia/login-device.json.*)",

			// Agent-provider consent and private launch identities are written only after a user's
			// dialog or GUI action; hashes of request credentials are not model-visible data.
			...["agent-grants.json", "agent-grants.json.*", "agent-leases/**"].flatMap((name) => [
				`read(${agentDir}/sepia/${name})`, `edit(${agentDir}/sepia/${name})`,
				`read(/**/sepia/${name})`, `edit(/**/sepia/${name})`,
			]),
			// The logins of the other coding tools are never for the agent, in any mode.
			...credentialStoreRules(process.env, [ctx.cwd, root]),
			// The lock, the journal and the socket of the user's interface, and the desktop's state:
			// written by the carrier and the desktop alone, from where this environment puts them.
			...ownFolders.rules,
		];
		configuredRules = {
			allow: parseRules(config.allow),
			ask: parseRules(config.ask),
			deny: parseRules([...config.deny, ...builtInDeny]),
		};
	}

	let autoConfirmedFor: string | undefined;
	function judgeLabel(ctx: ExtensionContext): string {
		const selected = state.profileSelection ? classifierConfigFor(state.profileSelection, config.classifier) : config.classifier;
		const models = [...selected.models];
		if (selected.useSessionModel && ctx.model) models.push(`${ctx.model.provider}/${ctx.model.id}`);
		return [...new Set(models)].join(", ");
	}
	// Every new run names its judge after pending profile changes have settled, including startup auto.
	async function confirmJudge(ctx: ExtensionContext): Promise<void> {
		await state.settleProfile?.();
		if (mode !== "auto" || isSubagent() || !isGuiPage(ctx.mode)) return;
		const models = judgeLabel(ctx);
		if (autoConfirmedFor === models) return;
		const accepted = await ask(ctx, (ui) => ui.confirm(p("dialog.profilesAutoTitle"), p("dialog.profilesAutoJudge", { models: models || p("dialog.profilesNoJudge") })));
		if (accepted) autoConfirmedFor = models;
		else setMode("default", ctx);
	}

	function showMode(ctx: ExtensionContext): void {
		if (!ctx.hasUI) return;
		// The GUI's page is told the mode by its name and says it itself; it reads no label.
		if (isGuiPage(ctx.mode)) {
			ctx.ui.setStatus(MODE_ID_KEY, mode);
			return;
		}
		const color = mode === "bypass" ? "error" : mode === "default" ? "dim" : "accent";
		ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg(color, MODE_LABELS[mode]));
	}

	function syncPlanTool(): void {
		if (isSubagent()) return;
		const active = pi.getActiveTools();
		const hasPlanTool = active.includes(PLAN_TOOL);
		if (mode === "plan" && !hasPlanTool) pi.setActiveTools([...active, PLAN_TOOL]);
		if (mode !== "plan" && hasPlanTool) pi.setActiveTools(active.filter((name) => name !== PLAN_TOOL));
	}

	function setMode(next: Mode, ctx: ExtensionContext, persist = true): void {
		mode = next;
		state.mode = next;
		// Subagents started from now on are handed this mode; the ones already running follow
		// it through the team directory this session created.
		if (!isSubagent() && state.teamDir) {
			try {
				publishMode(state.teamDir, next);
			} catch (error) {
				// The agents then read nothing valid and work read-only: say so, since the mode
				// shown here no longer describes them.
				const detail = printable(error instanceof Error ? error.message : String(error));
				if (ctx.hasUI) notify(ctx, p("dialog.modeTransmission", { detail }), "error");
				else console.error(`sepia permissions: could not publish the mode to ${state.teamDir}: ${detail}`);
			}
		}
		consecutiveBlocks = 0;
		if (persist) pi.appendEntry(MODE_ENTRY, { mode: next });
		syncPlanTool();
		showMode(ctx);
	}

	function restoredMode(ctx: ExtensionContext): Mode | undefined {
		const entries = ctx.sessionManager.getBranch();
		for (let index = entries.length - 1; index >= 0; index--) {
			const entry = entries[index];
			if (entry.type !== "custom" || entry.customType !== MODE_ENTRY) continue;
			const stored = (entry.data as { mode?: unknown } | undefined)?.mode;
			if (isMode(stored)) return stored;
		}
		return undefined;
	}

	function startupMode(reason: string, ctx: ExtensionContext): Mode {
		// Within one process the user's last choice survives /new, /resume and /reload. A
		// session that is resumed or forked was itself left in a mode: it starts no looser
		// than that, whatever the conversation it is opened from was doing.
		const current = state.mode;
		if (reason === "reload" && current) return current;
		if (reason !== "startup" && current) {
			const left = restoredMode(ctx);
			return left ? stricterMode(current, left) : current;
		}
		// Only a subagent takes its mode from the environment: its caller put it there.
		const inherited = isSubagent() ? process.env[ENV_PERMISSION_MODE] : undefined;
		const flag = pi.getFlag("permission-mode");
		let requested: Mode | undefined;
		for (const [source, value] of [
			["--permission-mode", flag],
			[ENV_PERMISSION_MODE, inherited],
		] as const) {
			if (typeof value !== "string" || value === "") continue;
			if (isMode(value)) {
				requested ??= value;
				continue;
			}
			const message = p("dialog.modeFlagUnknown", { source, value, modes: MODES.join(", ") });
			if (ctx.hasUI) notify(ctx, message, "error");
			else console.error(`sepia permissions: ${render(processLanguage(), message)}`);
		}
		return startingMode(requested, config.defaultMode, restoredMode(ctx));
	}

	pi.on("session_start", (event, ctx) => {
		store?.atSessionStart(event, pi);
		// pi goes on when this handler throws. The session would then run with what this
		// extension was created with, no rule and the default mode: nothing runs instead.
		notStarted = "the session is starting";
		try {
			// The reads of the start wait for another process's write lease once at most: past it a leased file is held, and the start fails closed on what it names.
			withOneLeaseWait(() => start(event, ctx));
			notStarted = undefined;
		} catch (error) {
			notStarted = error instanceof Error ? error.message : String(error);
			const message = p("dialog.permissionsNotStarted", { detail: printable(notStarted) });
			if (ctx.hasUI) notify(ctx, message, "error");
			else console.error(`sepia permissions: ${render(processLanguage(), message)}`);
		}
	});

	/**
	 * This package is in the session once. pi keeps every extension it loaded, a second copy of
	 * this one too (another root named by the settings, by a project, by `-e`): each copy then
	 * decides every call with a mode of its own and asks its own question. What pi lists as
	 * registered says what it loaded: the `permissions` command is registered once, or the
	 * session runs nothing.
	 */
	function oneCopy(): void {
		const listed: unknown = pi.getCommands();
		const registered = (Array.isArray(listed) ? (listed as { name?: unknown; sourceInfo?: { path?: unknown } }[]) : []).filter((command) => typeof command.name === "string" && /^permissions(?::\d+)?$/.test(command.name));
		const files = registered.map((command) => (typeof command.sourceInfo?.path === "string" ? realOrSelf(command.sourceInfo.path) : "an extension pi names no file for"));
		if (files.length <= 1) return;
		// Each copy by the root of its package, where its file is the one this package keeps the extension in.
		const places = [...new Set(files)].map((file) => (file.endsWith(path.sep + path.normalize(OWN_ENTRY)) ? file.slice(0, -OWN_ENTRY.length - 1) : file));
		throw new Error(
			places.length > 1
				? `sepia is loaded from ${places.length} places in this session: ${places.join(" and ")}. Leave one: take the other out of "packages" in settings.json or off the command line (-e)`
				: `sepia is loaded ${files.length} times in this session, from ${places[0]}`,
		);
	}

	/** The instructions the store this package runs from ships, as a context file; said when they cannot be read, and the session goes on without them. */
	function shippedInstructions(ctx: ExtensionContext): { path: string; content: string } | undefined {
		if (SHIPPED === undefined) return undefined;
		const read = readRegularFile(SHIPPED.instructions, LARGEST_INSTRUCTIONS);
		if ("text" in read) return { path: SHIPPED.instructions, content: read.text };
		const message = p("dialog.instructionsMissing", { file: printable(SHIPPED.instructions), detail: "missing" in read ? p("dialog.absent") : printable(read.detail), verify: `${CARRIER_PROGRAM} ${CARRIER_OWN_COMMAND} verify` });
		if (ctx.hasUI) notify(ctx, message, "warning");
		else console.error(`sepia permissions: ${render(processLanguage(), message)}`);
		return undefined;
	}

	function start(event: { reason: string }, ctx: ExtensionContext): void {
		// A thread of the GUI works in the project its server opened it for: pi runs a session in the folder its file's header names, and reads that header again at a fork.
		const project = guiProject();
		if (project !== undefined && !isSubagent() && realOrSelf(ctx.cwd) !== project) throw new Error(`this session works in ${ctx.cwd}, not in the project the GUI server started it for (${project}): its session file names another folder`);
		oneCopy();
		reloadConfig(ctx);
		instructions = shippedInstructions(ctx);
		// Read as pi reads its command line; a program that embeds pi has a command line of its own.
		contextFilesOff = runsAsPi() && passedOn(process.argv.slice(2), process.cwd()).some((word) => NO_CONTEXT_FILES.includes(word));
		// The PATH is the one of pi's own process, read here once with the rest of its environment: a shell line that sets another one sets it for itself.
		inherited = { ...process.env };
		searchPath = searchPathOf(inherited, path.join(getAgentDir(), "bin"));
		leadingInside = undefined;
		runningPi = placesOfTheRunningPi(projectRoot(ctx));
		programConfigurations = configurationsOfPrograms(ctx);
		// "For this session" grants last as long as the session: a reload keeps them, a new or
		// resumed session starts without. A subagent starts with the grants of its caller.
		sessionAllow.length = 0;
		state = enterSession(event, ctx.sessionManager);
		if (event.reason === "reload") {
			sessionAllow.push(...parseRules(state.sessionAllow));
		} else {
			state.sessionAllow = [];
			const inheritedRules = isSubagent() && event.reason === "startup" ? process.env[ENV_SESSION_ALLOW] : undefined;
			if (inheritedRules) {
				try {
					const parsed: unknown = JSON.parse(inheritedRules);
					if (!Array.isArray(parsed) || parsed.some((rule) => typeof rule !== "string")) throw new Error("expected a list of rules");
					state.sessionAllow = parsed as string[];
					sessionAllow.push(...parseRules(state.sessionAllow));
				} catch (error) {
					console.error(`sepia permissions: ignoring malformed ${ENV_SESSION_ALLOW}: ${String(error)}`);
				}
			}
		}
		totalBlocks = 0;
		// The mode a session starts in is written to it unless it is already what the session
		// says: a session that only inherited a mode would otherwise restart without it.
		const starting = startupMode(event.reason, ctx);
		setMode(starting, ctx, restoredMode(ctx) !== starting);
  publishTaskPolicy(ctx,target=>{
   if(notStarted!==undefined||isSubagent()||ctx.cwd!=="/project"||projectRoot(ctx)!=="/project")throw new Error("SEPIA_TASK_POLICY_REFUSED");
   reloadConfig(ctx);if(lockdown)throw new Error("SEPIA_TASK_POLICY_REFUSED");
   return restrictTaskPolicy(mode,configuredRules,engineEnv(ctx),target);
  });
	}

	// A move to another point of the conversation starts no session: the branch it lands on
	// may hold an older choice of mode, which a later start would read. The mode in force is
	// written there.
	pi.on("session_tree", (_event, ctx) => {
		if (notStarted === undefined && restoredMode(ctx) !== mode) pi.appendEntry(MODE_ENTRY, { mode });
	});

	pi.on("session_shutdown", (event, ctx) => {
		store?.atSessionShutdown(event);
		leaveSession(event, ctx.sessionManager);
	});

	pi.on("before_agent_start", async (event, ctx) => {
		await confirmJudge(ctx);
		const prompt = mode === "plan" && isSubagent() ? SUBAGENT_READ_ONLY_PROMPT : MODE_PROMPTS[mode];
		event.systemPromptOptions.sections.permission_mode = mode === "bypass" || mode === "plan" ? prompt : `${prompt} ${BATCH_NOTE}`;
		// The instructions of the version that runs go ahead of the other context files, as the
		// file the agent directory of a checkout links them from does: in every process of this
		// version, whatever another version running beside it ships. Not when pi reads no context
		// file, and not twice when one of them is the same text.
		const files = event.systemPromptOptions.contextFiles;
		if (instructions !== undefined && !contextFilesOff && !files.some((file) => file.content === instructions?.content)) files.unshift({ ...instructions });
	});

	/** How a question ended without an approval: the user said no, said no and why, or the dialog was closed. */
	type Stopped = "deny" | "feedback" | "dismissed";

	async function refusal(ui: Dialogs, how: Stopped): Promise<ToolCallEventResult> {
		// Closed without a choice (another view was opened, the dialog was cancelled): the
		// action does not run, and the model is not told the user said no.
		if (how === "dismissed") return { block: true, reason: "The question was closed without an answer, so the action did not run. Ask again if it is still needed." };
		if (how === "feedback") {
			const feedback = await ui.input(p("dialog.refusalWhy"));
			if (feedback?.trim()) return { block: true, reason: `The user refused this action: ${feedback.trim()}` };
		}
		return { block: true, reason: "The user refused this action. Do not retry it; ask what they would prefer." };
	}

	/**
	 * Show a text that may be too tall for one dialog, page by page. Resolves with the title of
	 * the last page once the user has gone through the others: only that one may offer to
	 * approve, so nothing is approved that was not on screen.
	 */
	function askUser(ctx: ExtensionContext, call: ToolCall, reason: Value, suggestedRule: string | undefined, sessionOnly = false): Promise<ToolCallEventResult | undefined> {
		if (!ctx.hasUI) {
			return Promise.resolve({ block: true, reason: `${render("en", reason)}. This needs the user's approval and no interactive session is attached.` });
		}
		// One question at a time: a dialog that opens over another takes the keys meant for it.
		return ask(ctx, (ui) => question(ctx, ui, call, reason, suggestedRule, sessionOnly));
	}

	/** One question about a call. `sessionOnly`: the rule it offers is one for this session, and is not offered to be saved in the user's file, which answers in every project. */
	async function question(ctx: ExtensionContext, ui: Dialogs, call: ToolCall, reason: Value, suggestedRule: string | undefined, sessionOnly: boolean): Promise<ToolCallEventResult | undefined> {
		// Nothing is offered to save while the rule file is refused: its allow rules are not read.
		const rule = suggestedRule && !lockdown && !strictTask() ? visible(suggestedRule) : undefined;
		// A rule too wide for a choice is shown with the call, and the choices refer to it.
		const wide = rule !== undefined && (displayWidth(rule) > RULE_LABEL_COLUMNS || rule.includes("\n"));
		const { what, change } = partsOfCall(call, ctx.cwd);
		const proposed = wide ? tr("dialog.proposedRuleText", { rule }) : "";
		// A change is paged under the call it belongs to: every page of it, the one that offers
		// to allow among them, says which file is written. A call without one is the text itself.
		const head = tr("dialog.permissionHead", { reason: visible(render(processLanguage(), reason)), what });
		// A label never carries the rule as written: it is shown through visible(), and the
		// choice is read back by its place in the list.
		const labels = PERMISSION_LABELS;
		const options: { label: Value; action: "once" | "session" | "save" | "deny" | "feedback" }[] = [{ label: labels.allowOnce, action: "once" }];
		if (rule !== undefined) {
			const named = wide ? labels.proposedRule : rule;
			options.push({ label: labels.alwaysForSession(named), action: "session" });
			if (!sessionOnly) options.push({ label: labels.alwaysSaved(named), action: "save" });
		}
		options.push({ label: labels.deny, action: "deny" }, { label: labels.denyWithFeedback, action: "feedback" });
		// Over RPC to the GUI's page the change goes beside the question as well, for the page to
		// draw it as a change: bound to the dialog that offers to allow, and away once it is answered.
		// A subagent's question goes whole to its caller, which relays the question alone.
		const proposedWords = wide ? p("dialog.proposedRuleText", { rule: rule! }) : "";
		const headWords = p("dialog.permissionHead", { reason: visibleText(reason), what });
		const titleWords = change === "" ? textBlock(p("dialog.permissionHeading", { reason: visibleText(reason) }), `  ${what}`, proposedWords) : textBlock(headWords, change.slice(1), proposedWords);

		const optionWords = options.map(option => option.label);
		let published = false;
		const shows = change === "" || !isGuiPage(ctx.mode) || isSubagent() ? undefined : (): string | undefined => {
			// The question and its change are bound by an identifier drawn for this question alone, which the title of the dialog that offers to allow ends with.
			const id = randomUUID();
			const line = publishedChange(call.toolName, call.input, { id, head: printable(head), foot: printable(proposed) });
			if (line !== undefined) { ctx.ui.setWidget(CHANGE_KEY, [line]); published = true; }
			return published ? changeMark(id) : undefined;
		};
		let place: number | undefined;
		try {
			// A refusal ends the question from any page of it; only the last page offers to allow.
			place = await ui.choose(
				titleWords,
				optionWords,
				{ stops: [options.length - 2, options.length - 1], shows, ...(change === "" ? {} : { frame: { head: headWords, foot: proposedWords } }) },
			);
		} finally {
			if (published) ctx.ui.setWidget(CHANGE_KEY, undefined);
		}
		const action = place === undefined ? undefined : options[place].action;

		if (action === "once") return undefined;
		if (suggestedRule && (action === "session" || action === "save")) {
			sessionAllow.push(parseRule(suggestedRule));
			state.sessionAllow = sessionAllow.map((rule) => rule.raw);
			if (action === "save") {
				const file = userConfigPath(getAgentDir());
				try {
					saveAllowRule(file, suggestedRule);
					notify(ctx, p("dialog.ruleSaved", { file }), "info");
				} catch (error) {
					notify(ctx, p("dialog.ruleNotSaved", { detail: printable(String(error)) }), "error");
				}
			}
			return undefined;
		}
		return refusal(ui, action === undefined ? "dismissed" : action === "feedback" ? "feedback" : "deny");
	}

	function classifierInput(ctx: ExtensionContext, call: ToolCall, toolCallId: string): ClassifierInput {
		// The whole branch, not the context the model is given: after a compaction that
		// context starts at the summary, and what the user asked first would be missing.
		const messages = ctx.sessionManager.getBranch().flatMap((entry) => (entry.type === "message" ? [entry.message] : []));
		return {
			cwd: ctx.cwd,
			...conversationForJudge(messages, toolCallId),
			action: { tool: call.toolName, input: call.input },
			delegated: isSubagent(),
		};
	}

	async function classify(
		ctx: ExtensionContext,
		call: ToolCall,
		decision: Extract<Decision, { action: "classify" }>,
		toolCallId: string,
		presentation: Value,
	): Promise<ToolCallEventResult | undefined> {
		// The judge is only asked about an action it can be shown whole.
		if (!actionFitsInFull({ tool: call.toolName, input: call.input })) {
			return askUser(ctx, call, p("reason.classifier.tooLong", { reason: presentation }), decision.suggestedRule);
		}
		if (ctx.hasUI) ctx.ui.setStatus("sepia-classifier", ctx.ui.theme.fg("dim", tr("dialog.classifierRunning")));
		let judged: Awaited<ReturnType<typeof runClassifierPresented>>;
		try {
			judged = await runClassifierPresented(ctx, state.profileSelection ? classifierConfigFor(state.profileSelection, config.classifier) : config.classifier, classifierInput(ctx, call, toolCallId));
		} finally {
			if (ctx.hasUI) ctx.ui.setStatus("sepia-classifier", undefined);
		}
		const { outcome, presentation: verdictWords } = judged;
		// The user stopped the agent while the judge was thinking: there is nothing left to ask.
		if (ctx.signal?.aborted) return { block: true, reason: "The user interrupted the agent before this action was decided." };

		if (outcome.kind === "unavailable") {
			return askUser(ctx, call, p("reason.classifier.unavailable", { reason: presentation, detail: verdictWords }), decision.suggestedRule);
		}
		if (outcome.verdict.decision === "allow") {
			consecutiveBlocks = 0;
			return undefined;
		}

		consecutiveBlocks++;
		totalBlocks++;
		const limits = config.classifier;
		const escalate = consecutiveBlocks >= limits.maxConsecutiveBlocks || totalBlocks >= limits.maxTotalBlocks;
		if (escalate && ctx.hasUI) {
			consecutiveBlocks = 0;
			return askUser(
				ctx,
				call,
				p("reason.classifier.escalation", { verdict: verdictWords, count: totalBlocks }),
				decision.suggestedRule,
			);
		}
		if (ctx.hasUI) notify(ctx, p("dialog.autoBlocked", { reason: verdictWords }), "warning");
		return {
			block: true,
			reason: `Blocked by the auto-mode classifier: ${outcome.verdict.reason}. Do not retry this action and do not work around the block. Take a safer route, or tell the user what you need and why.`,
		};
	}

	pi.on("tool_call", async (event, ctx) => {
		if (notStarted !== undefined) {
			return { block: true, reason: `sepia's permission checks did not start (${notStarted}), so nothing runs in this session. Tell the user: the session has to be reloaded once the cause is fixed.` };
		}
		const call: ToolCall = { toolName: event.toolName, input: event.input as Record<string, unknown> };
		let desktopTarget: string | undefined;
		if (desktopPlatform) {
			const unavailable = desktopToolRefusal(call.toolName);
			if (unavailable) return { block: true, reason: unavailable };
			if (["read", "write", "edit", "ls"].includes(call.toolName)) {
				const source = pi.getAllTools().find(tool => tool.name === call.toolName)?.sourceInfo.path;
				if (strictTask() || !source || realOrSelf(source) !== realOrSelf(path.join(PACKAGE_ROOT, OWN_ENTRY))) {
					return { block: true, reason: "This operation requires Sepia's native project tools." };
				}
				try {
					const raw = typeof call.input.path === "string" && call.input.path ? call.input.path : ".";
					const resolved = filePath(raw, ctx.cwd, os.homedir());
					if (ctx.cwd !== process.cwd() || !projectRelative(ctx.cwd, resolved, process.platform === "win32")) throw new Error();
					const target = targetLocation(call, ctx.cwd, os.homedir());
					if (!target || target.lexical !== target.physical || !projectRelative(ctx.cwd, target.lexical, process.platform === "win32")) throw new Error();
					// A user may open an ancestor of the private data or installation.
					// Exclude these trees independently of rule patterns and permission mode.
					const installation = desktopInstallation();
					if ([installation, dataRootOf(process.env), getAgentDir()].some(root => atOrBelow(target.lexical, root))) {
						return { block: true, reason: "Sepia's installation and private data are unavailable to project tools." };
					}
					desktopTarget = target.lexical;
				} catch {
					return { block: true, reason: "On macOS and Windows file tools require an unambiguous local path inside the current project directory, with no links." };
				}
			}
		}
		const meta = toolMeta(event.toolName);
		// Pi prepares the entire batch before executing any call. Waiting for
		// a slot here would deadlock. Ask for the excess in a later batch.
		if (!meta.internal && harness.parallelTools && inFlight.size >= harness.parallelTools) {
			return { block: true, reason: "Parallel tool limit reached. Send this call in the next step." };
		}
		if (event.toolName === "bash" && harness.shellTimeout) {
			const seconds = harness.shellTimeout / 1000;
			const requested = call.input.timeout;
			if (requested === undefined || typeof requested === "number" && requested > seconds) call.input.timeout = seconds;
		}
		// A subagent follows its caller: if the user's session has moved to a stricter mode
		// since this agent started, the stricter one applies.
		let active = mode;let taskPolicyStamp:string|undefined,taskTargetStamp:string|undefined;
  if(isSubagent()){
   if(strictTask()){
    const target=taskFileTarget(call,ctx.cwd,os.homedir());
    if(!target)return {block:true,reason:"Confined tasks currently support read, edit and write inside their projected workspace only."};
    taskTargetStamp=JSON.stringify(target);
    try{const parent=await followedTaskPolicy(ctx,target);if(JSON.stringify(taskFileTarget(call,ctx.cwd,os.homedir()))!==taskTargetStamp)throw new Error();taskPolicyStamp=JSON.stringify(parent);taskRules={ask:parseRules(parent.ask),deny:parseRules(parent.deny)};active=stricterMode(mode,parent.mode);}
    catch{return {block:true,reason:"The confined task cannot confirm its parent permission policy; this call is refused."};}
   }else active=stricterMode(mode,followedMode());
  }
		// A call decided while another that may change the files has not run yet: a folder, or a
		// link to one, may be there by the time this one runs.
		const env = { ...engineEnv(ctx), foldersMayAppear: [...inFlight.values()].some((other) => other.change !== "nothing") };
		const { decision, presentation } = decidePresented(active, call, meta, rules(), env);
		if (decision.action === "deny") return { block: true, reason: decision.reason };

		// Calls sent together are all decided before any of them runs. A decision that looked
		// at the files (is this path inside the project, is it a link) holds only if nothing
		// moves them in between, so a shell command that changes state runs alone.
		const change = changeOf(call, meta, env);
		const shell = call.toolName === "bash";
		if (active !== "bypass" && !meta.internal) {
			const pending = [...inFlight.values()];
			if (change === "anything" && pending.length > 0) return { block: true, reason: NOT_ALONE };
			if (pending.some((other) => other.change === "anything")) return { block: true, reason: BEHIND_A_CHANGE };
			// A shell line is judged on the files as they are, down to what its globs match: a
			// write of the same batch, before or after it, makes that judgement about other files.
			if (shell && pending.some((other) => other.change === "files")) return { block: true, reason: BEHIND_A_WRITE };
			if (change === "files" && pending.some((other) => other.shell)) return { block: true, reason: WRITE_WITH_SHELL };
		}

		// pi decides every call of a message before it runs any, and a question holds them all
		// until it is answered. A call already let through would then run later, on what may
		// have changed meanwhile: a subagent follows the mode of its caller, which may be
		// tightened at any moment, and wherever another agent is at work (for a subagent, its
		// caller and the others; for a session, the agents it started) the files it was judged
		// on may have been moved, a read as much as a change. The call that needs an answer is
		// sent back to come alone.
		const slow = decision.action === "ask" || decision.action === "classify" || lockdown;
		if (!meta.internal && slow && (isSubagent() || agentsAtWork(ctx.sessionManager) > 0) && [...inFlight.values()].some((other) => other.unasked)) {
			return { block: true, reason: ASKED_BEHIND_AN_UNASKED_CALL };
		}

		// Pending from before any question is put: a call that is decided while this one waits
		// for its answer must find it there.
		if (!meta.internal) inFlight.set(event.toolCallId, { change, shell, unasked: !slow });
		let outcome: ToolCallEventResult | undefined;
		if (lockdown && !meta.internal && decision.action !== "ask") {
			outcome = await askUser(ctx, call, p("reason.invalidPermissions", { reason: presentation }), undefined);
		} else if (decision.action === "ask") {
			outcome = await askUser(ctx, call, presentation, decision.suggestedRule, decision.sessionOnly === true);
		} else if (decision.action === "classify") {
			outcome = await classify(ctx, call, decision, event.toolCallId, presentation);
		}
  if(outcome===undefined&&taskPolicyStamp!==undefined&&slow){
   try{
    const target=taskFileTarget(call,ctx.cwd,os.homedir());if(JSON.stringify(target)!==taskTargetStamp)throw new Error();
    const policy=await followedTaskPolicy(ctx,target!);
    if(JSON.stringify(policy)!==taskPolicyStamp||JSON.stringify(taskFileTarget(call,ctx.cwd,os.homedir()))!==taskTargetStamp)throw new Error();
   }
   catch{outcome={block:true,reason:"The confined task permission policy changed while approval was pending; this call did not run."};}
  }
		if (outcome !== undefined) inFlight.delete(event.toolCallId);
		else if (desktopTarget) {
			const pending = inFlight.get(event.toolCallId);
			if (pending) pending.approved = { tool: call.toolName, path: desktopTarget };
		}
		return outcome;
	});

	// pi ends every call it prepared, also one it never ran because the run was stopped: no
	// result comes for that one, and it must not stay pending.
	pi.on("tool_execution_end", (event) => {
		inFlight.delete(event.toolCallId);
	});

	pi.on("tool_result", (event, ctx) => {
		if (event.toolName === "bash") {
			// The file pi keeps a long output in may be read back, and only that file.
			const file = (event.details as { fullOutputPath?: unknown } | undefined)?.fullOutputPath;
			if (typeof file === "string" && path.dirname(path.resolve(file)) === path.resolve(os.tmpdir()) && BASH_OUTPUT_FILE.test(path.basename(file))) {
				outputFiles.add(realOrSelf(file));
			}
			if (harness.shellBytes) {
				const tail = (text: string) => truncateTail(text, { maxBytes: harness.shellBytes, maxLines: Infinity });
				const result = tail(event.content.map(part => part.type === "text" ? part.text : "").join("\n"));
				const data = event.structuredContent;
				let structured = data;
				if (data && typeof data === "object" && "output" in data && typeof data.output === "string") {
					const clipped = tail(data.output);
					if (clipped.truncated) structured = { ...data, output: clipped.content, truncated: true };
				}
				return {
					content: result.truncated ? [{ type: "text", text: "[Earlier shell output omitted]\n" + result.content }] : event.content,
					details: event.details, structuredContent: structured,
				};
			}
			return undefined;
		}
		// A search over a directory is judged on the directory, but it returns lines and names
		// of the files inside. What a deny rule covers is taken out of the result.
		const tool = event.toolName;
		if (tool !== "grep" && tool !== "find" && tool !== "ls") return undefined;
		try {
			return searchResult(tool, event, ctx);
		} catch (error) {
			// pi gives a result back as it is when a handler throws: one that could not be looked at is withheld, with what pi keeps beside it.
			const reason = printable(error instanceof Error ? error.message : String(error));
			return { content: [{ type: "text" as const, text: `[The result of this search was withheld: it could not be checked against the deny rules (${reason}).]` }], details: {}, isError: true };
		}
	});

	/** The result of a search by one of pi's tools, without what a read deny rule covers. Undefined when all of it stays. */
	function searchResult(tool: "grep" | "find" | "ls", event: Pick<ToolResultEvent, "input" | "content" | "details" | "isError">, ctx: ExtensionContext): ToolResultEventResult | undefined {
		const denies = rules().deny.filter((rule) => rule.tool === "read" && rule.pattern !== undefined);
		if (event.isError) {
			// fd's errors name paths of the search; pi's own come before any file is read.
			if (tool !== "grep") return undefined;
			// pi returns the whole of ripgrep's standard error as the error of a call, and ripgrep
			// quotes there the lines of the ignore files it could not read as patterns, a link to
			// any file in the place of one included: only what names a path of the search or the
			// call's own pattern goes back, whatever the rules are.
			const given = (event.input as { glob?: unknown }).glob;
			const glob = typeof given === "string" ? given.replace(/^(!?)(?:\.\/)+/, "$1") : undefined;
			let dropped = 0;
			const content = event.content.map((block) => {
				if (block.type !== "text") return block;
				const filtered = grepErrorWithoutContent(block.text, glob);
				dropped += filtered.omitted;
				return { ...block, text: filtered.text };
			});
			if (dropped === 0) return undefined;
			return { content: [...content, { type: "text" as const, text: `[${dropped} line(s) of ripgrep's error output were omitted: they may quote files it read for its own configuration.]` }] };
		}
		if (denies.length === 0) return undefined;
		const env = engineEnv(ctx);
		const searched = (event.input as { path?: unknown }).path;
		const base = filePath(typeof searched === "string" && searched !== "" ? searched : ".", ctx.cwd, env.home);
		// A search of one file: every line is that file's, which pi names by its base name alone, and it is the file the call was let through on.
		if (isFile(base)) return undefined;
		// The spellings of the entry asked about last: the cost of the rules over it, then the rules themselves, read the same ones.
		let located: { file: string; spellings: ReturnType<typeof locate> } | undefined;
		const spellingsOf = (file: string): ReturnType<typeof locate> => {
			if (located?.file !== file) {
				const location = locate(file);
				// One spelling where the kernel reaches the path as it is written: the rules read each spelling the same way.
				located = { file, spellings: location.physical === location.lexical ? { lexical: location.lexical, physical: undefined } : location };
			}
			return located.spellings;
		};
		const steps = stepsOfRules(denies.map((rule) => rule.pattern as string));
		const readRules = {
			covers: (file: string): boolean => {
				const spellings = spellingsOf(file);
				return denies.some((rule) => pathRuleMatches(rule.pattern as string, spellings, env, false));
			},
			// Every rule reads every spelling of the path.
			cost: (file: string): number => {
				const spellings = spellingsOf(file);
				return steps(spellings.lexical.length) + (spellings.physical === undefined ? 0 : steps(spellings.physical.length));
			},
		};
		// The names of this result, read back from the folder searched as the tool prints them.
		const names = namesAsPrinted(tool, base, readRules);
		const filter = tool === "grep" ? withoutDeniedLines : withoutDeniedNames;
		// pi wrote the last line of its own text itself where the details of the result say it cut the result; its text is the first.
		let noticed = saysACut(event.details);
		let omitted = 0;
		let unattributed = 0;
		let unchecked = 0;
		const content = event.content.map((block) => {
			if (block.type !== "text") return block;
			const filtered = filter(block.text, names, noticed);
			noticed = false;
			omitted += filtered.omitted;
			unattributed += filtered.unattributed;
			unchecked += filtered.unchecked;
			return { ...block, text: filtered.text };
		});
		if (omitted === 0 && unattributed === 0 && unchecked === 0) return undefined;
		// Each count is said for what it is: only the first is of files a rule covers.
		const notices: string[] = [];
		if (tool === "grep") {
			if (omitted > 0) notices.push(`[${omitted} line(s) from files covered by a deny rule were omitted.]`);
			if (unattributed > 0) notices.push(`[${unattributed} line(s) were omitted: the file they come from could not be told, so they could not be checked against the deny rules. A search of one file, by its path, gives its lines.]`);
			if (unchecked > 0) notices.push(`[${unchecked} line(s) were omitted: this result holds more files than one result is checked against the deny rules for. Narrow the search, or search one file by its path.]`);
		} else {
			if (omitted > 0) notices.push(`[${omitted} name(s) covered by a deny rule were omitted.]`);
			if (unattributed > 0) notices.push(`[${unattributed} name(s) were omitted: no entry was found under them as printed, so they could not be checked against the deny rules.]`);
			if (unchecked > 0) notices.push(`[${unchecked} name(s) were omitted: this result holds more names than one result is checked against the deny rules for. Narrow the search.]`);
		}
		// pi keeps, beside a result it cut, the part of the output it returned: the same text, held to the same rules.
		const kept = (event.details as { truncation?: { content?: unknown } } | undefined)?.truncation;
		const details = kept !== undefined && typeof kept.content === "string" ? { details: { ...(event.details as object), truncation: { ...kept, content: filter(kept.content, names).text } } } : {};
		return { content: [...content, ...notices.map((text) => ({ type: "text" as const, text }))], ...details };
	}

	pi.registerTool({
		name: PLAN_TOOL,
		label: "Exit plan mode",
		description:
			"Present the finished implementation plan to the user and ask to leave plan mode. Call it once the plan is complete instead of asking for approval in prose. The user approves it, or sends you back to planning with feedback.",
		promptSnippet: "Present the plan for approval and leave plan mode",
		parameters: Type.Object({
			plan: Type.String({ description: "The complete plan, in markdown" }),
		}),
		exposure: "model-only",
		defaultActive: false,
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (isSubagent()) throw new Error("Only the session the user talks to can leave plan mode.");
			if (mode !== "plan") {
				return { content: [{ type: "text", text: "Plan mode is not active; continue with the work." }], details: undefined };
			}
			if (!ctx.hasUI) throw new Error("Approving a plan needs an interactive session; none is attached.");
			// The option under the cursor is the one that asks the most afterwards.
			const approvals = ["default", "acceptEdits", "auto"] as const;
			// pi's terminal interface draws the plan above the dialog. Anywhere else the dialog
			// carries it, so that what is approved has been read.
			// The question and the feedback that may follow it are one turn: no other question
			// opens between the two.
			const { approved, feedback } = await ask(ctx, async (ui) => {
				// pi's own terminal has drawn the plan with the call, unless the plan acts on the terminal.
				const drawn = isPiTerminal(screenFacts(ctx.mode)) && !actsOnScreen(params.plan);
				const question = drawn ? p("dialog.planReady") : textBlock(p("dialog.planReady"), `  ${visible(params.plan)}`);
				const labels = PERMISSION_LABELS;
				// Planning goes on from the last place, which ends the question from any page of it.
				const place = await ui.choose(question, [...approvals.map((next) => labels.approvals[next]), labels.keepPlanning], { stops: [approvals.length] });
				const chosen = place === undefined || place >= approvals.length ? undefined : approvals[place];
				return { approved: chosen, feedback: chosen ? undefined : await ui.input(p("dialog.planFeedback")) };
			});
			if (approved) {
				setMode(approved, ctx);
				return {
					content: [{ type: "text", text: `The user approved the plan. Permission mode is now ${approved}. Implement the plan.` }],
					details: undefined,
				};
			}
			return {
				content: [
					{
						type: "text",
						text: `The user did not approve the plan and plan mode stays active.${feedback?.trim() ? ` Feedback: ${feedback.trim()}` : ""}`,
					},
				],
				details: undefined,
			};
		},
		renderCall(args, theme) {
			// A plan is text from the model: what would act on the terminal is spelled out.
			return new Markdown(`${theme.bold("Plan")}\n\n${printable(args.plan ?? "")}`, 0, 0, getMarkdownTheme());
		},
	});

	async function pickMode(ui: Dialogs): Promise<Mode | undefined> {
		const place = await ui.choose(p("dialog.chooseMode", { mode }), MODES.map((name) => MODE_CHOICES[name]));
		return place === undefined ? undefined : MODES[place];
	}

	/** The rules in force, each under where it comes from: a file, this package, this session. */
	function rulesListed(): Value {
		const groups = (kind: "deny" | "ask" | "allow"): { title: Value; rules: string[] }[] => [
			...ruleLayers.map((layer) => ({ title: joined([({ shipped: p("dialog.rulesShipped"), user: p("dialog.rulesUser"), project: p("dialog.rulesProject") })[layer.kind], ` (${visible(layer.file)})`]), rules: layer[kind] })),
			...(kind === "deny" ? [{ title: p("dialog.rulesBuiltIn"), rules: builtInDeny }] : []),
			...(kind === "allow" ? [{ title: p("dialog.rulesSession"), rules: sessionAllow.map((rule) => rule.raw) }] : []),
		];
		const section = (kind: "deny" | "ask" | "allow"): Value => {
			const filled = groups(kind).filter((group) => group.rules.length > 0);
			const count = filled.reduce((sum, group) => sum + group.rules.length, 0);
			return joined([`${kind} (${count})`, ...filled.flatMap((group) => [joined(["  ", group.title]), ...group.rules.map((rule) => `    ${visible(rule)}`)])], "\n");
		};
		return joined([
			p("dialog.modeListed", { mode, warning: lockdown ? p("dialog.rulesInvalidNote") : "" }),
			p("dialog.filesListed", { files: configSources.map(file => visible(file)).join(", ") || p("dialog.noRuleFiles") }),
			section("deny"),
			section("ask"),
			section("allow"),
		], "\n");
	}

	async function chooseMode(args: string, ctx: ExtensionContext): Promise<void> {
		const requested = args.trim();
		if (requested === "rules") {
			notify(ctx, rulesListed(), "info");
			return;
		}
		let next: Mode | undefined;
		if (requested) {
			if (!isMode(requested)) {
				notify(ctx, p("dialog.modeUnknown", { mode: requested, modes: MODES.join(", ") }), "error");
				return;
			}
			next = requested;
		}
		const chosen = await ask(ctx, async (ui): Promise<Mode | undefined> => {
			const picked = next ?? (await pickMode(ui));
			if (picked === "auto" && autoConfirmedFor !== judgeLabel(ctx)) {
				const models = judgeLabel(ctx);
				if (!await ui.confirm(p("dialog.profilesAutoTitle"), p("dialog.profilesAutoJudge", { models: models || p("dialog.profilesNoJudge") }))) return undefined;
				autoConfirmedFor = models;
			}
			if (!picked || picked === mode || picked !== "bypass") return picked;
			const confirmed = await ui.confirm(p("dialog.bypassTitle"), p("dialog.bypassWarning"));
			return confirmed ? picked : undefined;
		});
		if (!chosen || chosen === mode) return;
		setMode(chosen, ctx);
	}

	for (const name of ["permissions", "mode"]) {
		pi.registerCommand(name, {
			description: tr("ext.permissionsDescription"),
			getArgumentCompletions: (prefix) => {
				const items = [...MODES, "rules"].filter((value) => value.startsWith(prefix));
				return items.length > 0 ? items.map((value) => ({ value, label: value })) : null;
			},
			handler: chooseMode,
		});
	}

	const cycleMode = (ctx: ExtensionContext) => {
		const position = CYCLE.indexOf(mode);
		return chooseMode(CYCLE[(position + 1) % CYCLE.length], ctx);
	};
	pi.registerShortcut("shift+tab", { description: "Mode de permission suivant", handler: cycleMode });
	pi.registerShortcut("alt+m", { description: "Mode de permission suivant", handler: cycleMode });
}
