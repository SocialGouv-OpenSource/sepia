/**
 * Defects planted for the guards written after the adversarial review. Same format as
 * mutations.mjs, which includes this list.
 */

const bash = "extensions/permissions/bash-analysis.ts";
const paths = "extensions/permissions/paths.ts";
const engine = "extensions/permissions/engine.ts";
const config = "extensions/permissions/config.ts";
const verdicts = "extensions/permissions/classifier-prompt.ts";
const permissions = "extensions/permissions/index.ts";
const subagents = "extensions/subagents/index.ts";
const agents = "extensions/subagents/agents.ts";
const modes = "extensions/shared/modes.ts";

const permissionSessions = ["test/e2e/permissions.e2e.ts"];
const agentSessions = ["test/e2e/subagents.e2e.ts"];
const reviewSessions = ["test/e2e/review.e2e.ts"];

export const reviewMutations = [
	{
		name: "any program may be asked for its version",
		file: bash,
		find: `	if (!name || !Object.hasOwn(READONLY, name)) return false;`,
		replace: `	if (!name) return false;
	if (!Object.hasOwn(READONLY, name)) return args.length === 1 && (args[0] === "--version" || args[0] === "version");`,
		expect: "is not read-only: node version",
	},
	{
		name: "a lone dash is not counted as an operand",
		file: bash,
		find: `		if (arg === "-" || !arg.startsWith("-")) {`,
		replace: `		if (!arg.startsWith("-")) {`,
		expect: "is not read-only: uniq - out.txt",
	},
	{
		name: "a tilde that names another directory is not opaque",
		file: bash,
		find: `			if (expands && !plainHome) opaque.add("tilde expansion");`,
		replace: ``,
		expect: "is not read-only: cat ~jo/x",
	},
	{
		name: "a file URL is read as a relative path",
		file: paths,
		find: `	if (/^file:\\/\\//.test(text)) text = fileURLToPath(text);`,
		replace: ``,
		expect: "a file:// URL is the file it names, percent-encoding included",
	},
	{
		name: "unicode spaces are kept as written",
		file: paths,
		find: `	let text = value.replace(UNICODE_SPACES, " ");`,
		replace: `	let text = value;`,
		expect: "a path written with a non-breaking space is the path with a space",
	},
	{
		name: "a link whose target is missing is not followed",
		file: paths,
		find: `			// Nothing here: what follows would be created, or fail, exactly as written.
			return path.join(candidate, ...pending);`,
		replace: `			return absolute;`,
		expect: "a link whose target does not exist yet is judged as that target",
	},
	{
		name: "a project file may add allow rules",
		file: config,
		find: `			added.ask = ruleList(project.ask, "ask", projectFile);`,
		replace: `			added.ask = ruleList(project.ask, "ask", projectFile);
			config.allow.push(...stringList(project.allow, "allow", projectFile));`,
		expect: "lets a project tighten only",
	},
	{
		name: "unknown keys in the user's rule file are ignored",
		file: config,
		find: `	requireKnownKeys(raw, USER_KEYS, "key", file);`,
		replace: ``,
		expect: "refuses the Claude Code layout",
	},
	{
		name: "pi's credentials are only denied when the configuration says so",
		file: permissions,
		find: "			`read(${agentDir}/auth.json)`,\n			`read(${agentDir}/mcp-auth.json)`,\n			\"read(/**/agent/auth.json)\",\n			\"read(/**/agent/mcp-auth.json)\",\n			\"bash(pi auth:*)\",\n",
		replace: ``,
		expect: "deny pi's own credentials to the agent whatever the configuration, even in bypass mode",
		tests: permissionSessions,
	},
	{
		name: "the classifier is asked about an action it cannot see in full",
		file: permissions,
		find: `		if (!actionFitsInFull({ tool: call.toolName, input: call.input })) {`,
		replace: `		if (false) {`,
		expect: "is not asked about an action too long to be shown in full: the user is",
		tests: reviewSessions,
	},
	{
		name: "a top-level session takes its mode from the environment",
		file: permissions,
		find: `		const inherited = isSubagent() ? process.env[ENV_PERMISSION_MODE] : undefined;`,
		replace: `		const inherited = process.env[ENV_PERMISSION_MODE];`,
		expect: "ignores a permission mode and session grants found in the environment of a top-level session",
		tests: reviewSessions,
	},
	{
		name: "a line of a command passes for a line of the dialog",
		file: permissions,
		find: "	if (call.toolName === \"bash\") return { what: `$ ${visible(String(call.input.command ?? \"\"))}`, change: \"\" };",
		replace: "	if (call.toolName === \"bash\") return { what: `$ ${String(call.input.command ?? \"\")}`, change: \"\" };",
		expect: "marks each line break of a command",
	},
	{
		name: "only the project's own .pi directory is protected",
		file: permissions,
		find: "				`**/${CONFIG_DIR_NAME}/**`,",
		replace: "				`${root}/${CONFIG_DIR_NAME}/**`,",
		expect: "a .pi directory anywhere in the project is protected, not only at its root",
		tests: reviewSessions,
	},
	{
		name: "a directory search returns the lines of denied files",
		file: permissions,
		find: `		if (tool !== "grep" && tool !== "find" && tool !== "ls") return undefined;`,
		replace: `		return undefined;`,
		expect: "returns the other files' matches and leaves the denied file's lines out",
		tests: reviewSessions,
	},
	{
		name: "a subagent may start in any directory",
		file: subagents,
		find: "		if (childDir === undefined || !(childDir === projectRoot || childDir.startsWith(`${projectRoot}${path.sep}`))) {",
		replace: `		if (childDir === undefined) {`,
		expect: "cannot be a directory outside the caller's project",
		tests: reviewSessions,
	},
	{
		name: "a subagent gets tools its caller lacks",
		file: subagents,
		find: `		const allowed = definition.tools ? definition.tools.filter((name) => callerTools.includes(name)) : callerTools;`,
		replace: `		const allowed = definition.tools ?? [...callerTools, "bash", "write"];`,
		expect: "gets no tool its caller does not have",
		tests: reviewSessions,
	},
	{
		name: "a subagent's workspace is its own directory",
		file: subagents,
		find: `					[ENV_PROJECT_ROOT]: projectRoot,
`,
		replace: ``,
		expect: "keeps the caller's project as the workspace, so an edit elsewhere is still asked",
		tests: reviewSessions,
	},
	{
		name: "the looser of two modes wins",
		file: modes,
		find: `	return BY_STRICTNESS.indexOf(a) <= BY_STRICTNESS.indexOf(b) ? a : b;`,
		replace: `	return BY_STRICTNESS.indexOf(a) <= BY_STRICTNESS.indexOf(b) ? b : a;`,
		expect: "stays read-only when its definition says so, even under a caller in bypass mode",
		tests: agentSessions,
	},
];
