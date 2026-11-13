/**
 * Which keys of pi's configuration name something pi loads or runs.
 *
 * A word of a configuration file is read as a path only where pi itself reads one: every
 * word of a prose description tried as a path made ordinary folders of a project "the
 * agent's configuration". The other way round, a key pi reads a path from and that is not
 * listed here would leave code writable without a question. So both lists are complete:
 * every key pi declares is in one of them, and `test/named-code.test.ts` reads pi's own
 * schema and declarations and fails for a key that is in neither.
 */

/** Keys of `settings.json` whose value names a program pi starts or a place it loads resources from. */
export const SETTINGS_THAT_NAME_CODE: readonly string[] = ["externalEditor", "shellPath", "shellCommandPrefix", "npmCommand", "selfUpdateCommand", "packages", "extensions", "skills", "prompts", "themes"];

/** Keys of `settings.json` whose value names nothing pi loads or runs. */
export const SETTINGS_THAT_NAME_NONE: readonly string[] = [
	"$schema", "lastChangelogVersion", "extensionChangelogVersions", "defaultProvider", "defaultModel", "defaultThinkingLevel", "modelThinkingLevels", "transport",
	"sessionShareDestination", "steeringMode", "followUpMode", "theme", "compaction", "branchSummary", "retry", "hideThinkingBlock", "showCacheMissNotices",
	"quietStartup", "defaultProjectTrust", "collapseChangelog", "enableInstallTelemetry", "enableAnalytics", "trackingId", "deviceId", "enableSkillCommands",
	"terminal", "images", "enabledModels", "defaultTools", "doubleEscapeAction", "treeFilterMode", "thinkingBudgets", "editorPaddingX", "outputPad",
	"autocompleteMaxVisible", "showHardwareCursor", "markdown", "warnings", "codemode", "sessionDir", "httpProxy", "httpIdleTimeoutMs", "cacheWarming",
	"websocketConnectTimeoutMs", "tuiMode", "fullscreenExitOutput", "fullscreenScrollbar", "fullscreenCopyOnSelect", "fullscreenWheelScrollLines", "queueMode",
	"websockets",
];

/**
 * Keys of an MCP server that name something started on this machine: its command line (the
 * program, its arguments, its variables, the directory it starts in), and the values pi
 * runs as a command when they start with `!` (a variable, a header, a client secret).
 */
export const SERVER_KEYS_THAT_NAME_CODE: readonly string[] = ["command", "args", "env", "cwd", "headers", "oauth"];

/** Keys of an MCP server that name nothing started on this machine. */
export const SERVER_KEYS_THAT_NAME_NONE: readonly string[] = ["description", "enabled", "timeout", "type", "url", "auth", "exposure", "toolExposure"];

/**
 * Servers known to take the folders they are given for data: the files they serve, the
 * repository they describe. A folder after any other program may be the code it runs, and
 * no list of launchers says otherwise.
 */
export const SERVERS_THAT_WORK_ON_THEIR_ARGUMENTS: readonly string[] = [
	"@modelcontextprotocol/server-filesystem",
	"mcp-server-filesystem",
	"@modelcontextprotocol/server-git",
	"mcp-server-git",
];

/** Programs that fetch a package by its name and start it: the word after their flags is that package. */
export const PACKAGE_RUNNERS: readonly string[] = ["npx", "bunx", "pnpx", "uvx", "pipx"];

/**
 * The flags of those programs that take no value. Any other option in front of the package may
 * take the next word for its value (`-p`, `--package`, `--from`, `--spec`): what follows is then
 * a command line of its own, and the package is not what is started.
 */
export const RUNNER_FLAGS: readonly string[] = ["-y", "--yes", "-q", "--quiet"];

/**
 * The files of the agent directory in which pi runs a value as a shell command when it starts
 * with `!`: the key and the headers of a provider or a model, a stored credential. The
 * settings and the MCP servers have such values too, read by key above.
 * `test/named-code.test.ts` holds the list against the modules of pi that run such a value.
 */
export const FILES_WITH_COMMAND_VALUES: readonly string[] = ["models.json", "auth.json"];
