/**
 * Defects planted by scripts/mutate.mjs. Each one removes or weakens a single guard and names
 * the test that must notice. `find` must occur exactly once in `file`.
 */

import { readFileSync } from "node:fs";
import { reviewMutations } from "./mutations-review.mjs";

/** Defects planted for the guards of the second review round, kept as data: each `find` is exact text. */
const hardeningMutations = JSON.parse(readFileSync(new URL("./mutations-hardening.json", import.meta.url), "utf8"));

const engine = "extensions/permissions/engine.ts";
const rules = "extensions/permissions/rules.ts";
const bash = "extensions/permissions/bash-analysis.ts";
const verdicts = "extensions/permissions/classifier-prompt.ts";
const config = "extensions/permissions/config.ts";
const permissions = "extensions/permissions/index.ts";
const subagents = "extensions/subagents/index.ts";
const team = "extensions/subagents/team.ts";
const ultracode = "extensions/ultracode.ts";
const merge = "scripts/merge.ts";
const payload = "scripts/payload.mjs";
const providers = "extensions/providers.ts";
const providerSessions = ["test/e2e/providers.e2e.ts"];

// Mutations of the wiring are only visible in a real pi session.
const permissionSessions = ["test/e2e/permissions.e2e.ts"];
const agentSessions = ["test/e2e/subagents.e2e.ts"];

export const mutations = [
	{
		name: "bypass mode skips deny rules",
		file: engine,
		find: `	const onItsPaths = bash ? bashPathRule(bash, rules.deny, env) : undefined;`,
		replace: `	if (mode === "bypass") return { action: "allow", reason: "bypass mode" };
	const onItsPaths = bash ? bashPathRule(bash, rules.deny, env) : undefined;`,
		expect: "win over allow rules and over every mode, bypass included",
	},
	{
		name: "file deny rules ignore shell commands",
		file: engine,
		find: `findMatchingRule(rules.deny, call, env, "deny") ?? (onItsPaths?.doubt === undefined ? onItsPaths?.rule : undefined)`,
		replace: `findMatchingRule(rules.deny, call, env, "deny")`,
		expect: "apply a file deny to the paths a shell command names",
	},
	{
		name: "protected paths are not checked",
		file: engine,
		find: `	if (protectedHit) {`,
		replace: `	if (protectedHit && false) {`,
		expect: "always go to the user, whatever the allow rules and the classifier",
	},
	{
		name: "ask rules lose to allow rules",
		file: engine,
		find: `	if (asked && !(mode === "plan" && mutating)) return`,
		replace: `	if (asked && !findMatchingRule(rules.allow, call, env, "allow") && !(mode === "plan" && mutating)) return`,
		expect: "win over allow rules and send the call to the user even in auto mode",
	},
	{
		name: "plan mode lets allow rules through",
		file: engine,
		find: `	if (mode === "plan" && (mutating || started !== undefined)) return refused;`,
		replace: `	if (mode === "plan" && (mutating || started !== undefined) && !findMatchingRule(rules.allow, call, env, "allow")) return refused;`,
		expect: "do not override plan mode",
	},
	{
		name: "workspace check follows the lexical path of an edit",
		file: "extensions/permissions/paths.ts",
		find: `	const target = location.physical;
	if (target === undefined) return false;`,
		replace: `	const target = location.lexical;`,
		expect: "do not make an outside location count as inside the workspace",
	},
	{
		name: "auto mode asks instead of classifying",
		file: engine,
		find: `action: mode === "auto" ? "classify" : "ask",`,
		replace: `action: "ask",`,
		expect: "state-changing command → classify in auto",
	},
	{
		name: "an allow rule needs to match only one command of a line",
		file: rules,
		find: "segments.length > 0 && segments.every((words) => allowPatternCovers(pattern, words, ",
		replace: "segments.length > 0 && segments.some((words) => allowPatternCovers(pattern, words, ",
		expect: "must cover every command of a compound line",
	},
	{
		name: "an allow rule covers an opaque line",
		file: rules,
		find: `return opaque.length === 0 && segments.length > 0`,
		replace: `return segments.length > 0`,
		expect: "do not cover a line that hides part of what it runs",
	},
	{
		name: "a prefix rule matches any command starting with the same letters",
		file: rules,
		find: "return text === prefix || text.startsWith(`${prefix} `);",
		replace: "return text.startsWith(prefix);",
		expect: "do not cover a command that merely starts with the same letters",
	},
	{
		name: "a domain rule matches any host ending with the domain",
		file: rules,
		find: "host === domain || host.endsWith(`.${domain}`)",
		replace: "host.endsWith(domain)",
		expect: "match tool-name globs and URL domains",
	},
	{
		name: "variable expansion is not opaque",
		file: bash,
		find: `opaque.add(next === "(" ? "command substitution" : "variable expansion");`,
		replace: `if (next === "(") opaque.add("command substitution");`,
		expect: "flags variable expansion",
	},
	{
		name: "agent names are not validated",
		file: team,
		find: `	if (!isValidMemberName(name)) {
		throw new Error(`,
		replace: `	if (false) {
		throw new Error(`,
		expect: "rejects names that could escape the team directory",
	},
	{
		name: "messages sent in the same instant lose their order",
		file: team,
		find: `String(sequence).padStart(8, "0"), unique].join("-")`,
		replace: `unique].join("-")`,
		expect: "orders ids by time, then by the sender's sequence",
	},
	{
		name: "a broadcast also reaches agents that have ended",
		file: team,
		find: `.filter((member) => member.name !== from && isReachable(member))`,
		replace: `.filter((member) => member.name !== from)`,
		expect: "broadcasts to every live member except the sender",
	},
	{
		name: "apply overwrites a value the user changed",
		file: merge,
		find: `		if (options.force) {`,
		replace: `		if (true) {`,
		expect: "adds missing keys and keeps every value the user set",
	},
	{
		name: "apply merges into an existing MCP server entry",
		file: merge,
		find: `if (isObject(base) && isObject(existing) && !insideUnit) {`,
		replace: `if (isObject(base) && isObject(existing)) {`,
		expect: "keeps an existing unit whole instead of merging into it",
	},
	{
		name: "a refused dialog counts as approval",
		file: permissions,
		find: `		return { block: true, reason: "The user refused this action. Do not retry it; ask what they would prefer." };`,
		replace: `		return undefined;`,
		expect: "does not run a command the user refuses, and tells the agent",
		tests: permissionSessions,
	},
	{
		name: "a dialog closed without an answer counts as approval",
		file: permissions,
		find: `		if (how === "dismissed") return { block: true, reason: "The question was closed without an answer, so the action did not run. Ask again if it is still needed." };`,
		replace: `		if (how === "dismissed") return undefined;`,
		expect: "does not run a command when the dialog is dismissed",
		tests: permissionSessions,
	},
	{
		name: "no interactive session means approval",
		file: permissions,
		find: `			return Promise.resolve({ block: true, reason: \`\${reason}. This needs the user's approval and no interactive session is attached.\` });`,
		replace: `			return Promise.resolve(undefined);`,
		expect: "refuses a call that needs approval instead of running it",
		tests: permissionSessions,
	},
	{
		name: "a classifier block is ignored",
		file: permissions,
		find: `		if (outcome.verdict.decision === "allow") {`,
		replace: `		if (outcome.verdict.decision !== "") {`,
		expect: "lets the classifier allow routine commands and block dangerous ones, without asking",
		tests: permissionSessions,
	},
	{
		name: "an unavailable classifier means approval",
		file: permissions,
		find: `			return askUser(ctx, call, \`\${decision.reason}; classifier unavailable (\${outcome.reason})\`, decision.suggestedRule);`,
		replace: `			return undefined;`,
		expect: "asks the user when no classifier model is available, rather than allowing",
		tests: permissionSessions,
	},
	{
		name: "repeated classifier blocks never reach the user",
		file: permissions,
		find: `		if (escalate && ctx.hasUI) {`,
		replace: `		if (false) {`,
		expect: "hands over to the user after three blocks in a row",
		tests: permissionSessions,
	},
	{
		name: "a subagent's question is cancelled instead of reaching the user",
		file: subagents,
		find: `		if (!ctx?.hasUI) return Promise.resolve(cancelled);`,
		replace: `		if (true) return Promise.resolve(cancelled);`,
		expect: "puts its permission question to the user of the calling session",
		tests: agentSessions,
	},
	{
		name: "a message from another agent does not start a turn",
		file: subagents,
		find: `overBudget ? { deliverAs: "nextTurn" } : { deliverAs: "steer", triggerTurn: true },`,
		replace: `{ deliverAs: "nextTurn" },`,
		expect: "a background agent asks the lead, gets the answer in its context, and reports back",
		tests: agentSessions,
	},
	{
		name: "a message to an ended agent is dropped without an error",
		file: team,
		find: `		if (!isReachable(member)) throw new Error(`,
		replace: `		if (false) throw new Error(`,
		expect: "cannot be addressed once it has ended",
		tests: agentSessions,
	},
	{
		name: "the value of the key is written to models.json",
		file: providers,
		find: "...(keyVariable ? { apiKey: `$${keyVariable}` }",
		replace: "...(keyVariable ? { apiKey: process.env[keyVariable] ?? `$${keyVariable}` }",
		expect: "add records the name of the key variable, never its value",
		tests: providerSessions,
	},
	{
		name: "the ultracode playbook is repeated on every prompt",
		file: ultracode,
		find: `		if (playbookInContext(ctx)) return undefined;`,
		replace: ``,
		expect: "hands the model the orchestration playbook, once",
		tests: agentSessions,
	},
	// Part B, step 2: a second root and a second name.
	{
		name: "two copies of this package in one session are taken for one",
		file: permissions,
		find: `		if (files.length <= 1) return;`,
		replace: `		if (files.length <= 2) return;`,
		expect: "runs nothing, in bypass too, and names both roots",
		tests: ["test/two-roots.test.ts"],
	},
	{
		name: "the carrier's own words are handed to pi as they stand",
		file: bash,
		find: `	if (name === CARRIER_PROGRAM) {`,
		replace: `	if (name === "never-the-carrier") {`,
		expect: "is refused in bypass by the rule on pi's own, for each form the carrier accepts",
		tests: ["test/carrier-name.test.ts"],
	},
	{
		name: "the carrier starts no agent",
		file: engine,
		find: `	[CARRIER_PROGRAM, "pi"],
`,
		replace: ``,
		expect: "starts another agent, as pi does: asked about outside bypass, and never taken for a routine command",
		tests: ["test/carrier-name.test.ts"],
	},
	{
		name: "the carrier's own commands are the user's to run",
		file: permissions,
		find: `				\`bash(\${CARRIER_PROGRAM} \${CARRIER_OWN_COMMAND}:*)\`,
`,
		replace: ``,
		expect: "are refused in every mode, with or without the word that selects a pi",
		tests: ["test/carrier-name.test.ts"],
	},
	{
		name: "pi's package under its npm name is no pi",
		file: bash,
		find: `	if (name === PI_PACKAGE || (name !== head && PI_PACKAGE_FILE.test(head))) return ["pi", ...words.slice(index + 1, index + FORM_WORDS)];`,
		replace: `	if (name === "never-a-package") return ["pi", ...words.slice(index + 1, index + FORM_WORDS)];`,
		expect: "is refused by a file of pi's package handed to node, and by the package a runner is told to run",
		tests: ["test/carrier-name.test.ts"],
	},
	// Part B, step 4: the payload a store is made of.
	{
		name: "a file of a payload tree keeps the mode of the machine it was built on",
		file: payload,
		find: `	const mode = info.mode & 0o111 ? "0555" : "0444";`,
		replace: `	const mode = info.mode & 0o111 ? "0555" : "0555";`,
		expect: "give a folder 0555, a program 0555 and a file 0444, whatever the source says",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "a file of a payload is hashed whole, whatever its pieces say",
		file: payload,
		find: `	for (let at = 0; at < body.length; at += pieceSize) {`,
		replace: `	for (let at = 0; at < body.length; at += body.length) {`,
		expect: "hash a file by pieces, the last piece short",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "a file of no byte of a payload has no piece",
		file: payload,
		find: `	if (pieces.length === 0) pieces.push(createHash("sha256").digest("hex"));`,
		replace: ``,
		expect: "give a file of no byte one piece: the hash of nothing",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "a name of a payload tree is taken as it is written",
		file: payload,
		find: `	if (path.posix.normalize(name) !== name) return "that is not in its simplest form (\\".\\", \\"..\\", a doubled or trailing slash)";`,
		replace: ``,
		expect: "a name that is not in its simplest form, empty, absolute or holding a NUL",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "a link of a payload tree leads where it says",
		file: payload,
		find: `	if (resolved === ".." || resolved.startsWith("../")) return "the target of a link stays inside the store";`,
		replace: ``,
		expect: "is refused when its target leads out of the store",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "a name too long for a tar header is cut there",
		file: payload,
		find: `		blocks.push(...paxFor(name, linkname));`,
		replace: ``,
		expect: "carries a name too long for a header, through a PAX record",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "a payload is written over a manifest already there",
		file: payload,
		find: `		if (exists(path.join(out, name))) throw new Error(\`\${JSON.stringify(path.join(out, name))} is already there\`);`,
		replace: ``,
		expect: "is refused where a manifest or an archive already stands",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "a payload tree is built over one already there",
		file: payload,
		find: `	if (exists(target)) throw new Error(\`\${JSON.stringify(target)} is already there: remove it first\`);`,
		replace: ``,
		expect: "refuses to build over a tree already there",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "the Node program a payload carries is whichever one is handed to it",
		file: payload,
		find: `	if (nodeSha256 !== undefined && sum !== nodeSha256) {`,
		replace: `	if (nodeSha256 !== undefined && false) {`,
		expect: "refuses a Node program that is not the one this repository pins",
		tests: ["test/payload.test.ts"],
	},
	{
		name: "a store is named by something else than its manifest",
		file: payload,
		find: `	return createHash("sha256").update(manifest).digest("hex");`,
		replace: `	return createHash("sha1").update(manifest).digest("hex");`,
		expect: "make the id of a store the sha256 of its manifest",
		tests: ["test/payload.test.ts"],
	},
	...reviewMutations,
	...hardeningMutations,
];
