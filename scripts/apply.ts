#!/usr/bin/env node
/**
 * Install the pi-claw defaults into the pi agent directory.
 *
 *   node scripts/apply.ts            apply
 *   node scripts/apply.ts --dry-run  show what would change, write nothing
 *   node scripts/apply.ts --force    also overwrite values that differ from the defaults, and
 *                                    put back the rules, tools and servers a list of yours lacks
 *
 * The agent directory is $PI_CODING_AGENT_DIR, or ~/.pi/agent. The merge only adds what is
 * missing: a value you changed is kept and reported. What loosens the agent (a rule that
 * allows, a tool, a server) is yours once your file holds the list: an entry you took out is
 * named and not added back. Running it again changes nothing.
 *
 * A file that cannot be read, parsed or written is reported with what stands in the way. The
 * other files are still applied, the rule file is still checked, and the run ends with 1.
 */

import { loadConfig, userConfigPath } from "../extensions/permissions/config.ts";
import { holdsJsonComments, parsedAsPi } from "../extensions/permissions/json-file.ts";
import { readRegularFile } from "../extensions/shared/regular-file.ts";
import { lstatSync, mkdirSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { type Json, type MergeChange, type MergeOptions, mergeMissing } from "./merge.ts";

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const force = args.has("--force");
for (const arg of args) {
	if (arg !== "--dry-run" && arg !== "--force") {
		console.error(`Unknown option ${arg}. Usage: node scripts/apply.ts [--dry-run] [--force]`);
		process.exit(2);
	}
}

const agentDir = path.resolve(process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi", "agent"));

/** The largest file that is read, of the agent directory or of the defaults. */
const LARGEST_FILE = 4 << 20;

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Why a text is not JSON, without the text the parser quotes: it quotes the characters around
 * the place it stops at (`Unexpected token 's', ..."apiKey": sk-…"... is not valid JSON`), and
 * in the file of the models or of the servers those may be a key.
 */
function syntaxProblem(error: unknown): string {
	const message = reason(error);
	const quote = message.search(/, (?:\.\.\.)?"/);
	return quote === -1 ? message : message.slice(0, quote);
}

/**
 * A file of the agent directory as pi reads it: a mark at its start is no error, nor are
 * comments in the file of the models. Undefined when nothing is there. It is opened through
 * the one reader of a regular file: a pipe in its place would be waited on for ever.
 */
function readJson(file: string): { value: Json; comments: boolean; text: string } | undefined {
	const read = readRegularFile(file, LARGEST_FILE);
	if ("missing" in read) return undefined;
	if (!("text" in read)) throw new Error(`${file} cannot be read: ${read.detail}`);
	const { text } = read;
	try {
		const models = path.basename(file) === "models.json";
		return { value: parsedAsPi(text, models) as Json, comments: models && holdsJsonComments(text), text };
	} catch (error) {
		throw new Error(`${file} is not JSON: ${syntaxProblem(error)}`);
	}
}

/** Write a file of the agent directory, and the folder it stands in. */
function write(file: string, text: string): void {
	try {
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, text, "utf8");
	} catch (error) {
		throw new Error(`${file} cannot be written: ${reason(error)}`);
	}
}

interface Target {
	/** Path of the defaults, relative to the repository. */
	source: string;
	/** Path inside the agent directory. */
	destination: string;
	options?: MergeOptions;
	/** Adjust the defaults before merging, for values only known at install time. */
	prepare?: (defaults: Json) => Json;
}

/** Replace `<pi-claw>` by the path of this checkout in every string of a value. */
function withRepoRoot(value: Json): Json {
	if (typeof value === "string") return value.replaceAll("<pi-claw>", repoRoot);
	if (Array.isArray(value)) return value.map(withRepoRoot);
	if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withRepoRoot(entry)]));
	return value;
}

// A list is sorted by what an entry added to it does. One that tightens (rules that ask or
// deny), and the one that holds this package, is a set: what it lacks is added. One that
// loosens (a tool, code to load, a server, an endpoint, a rule that allows, a directory to
// work in) is the user's once their file holds it: an entry it lacks may have been taken out.
const targets: Target[] = [
	{
		source: "config/settings.json",
		destination: "settings.json",
		// pi makes this file before the first merge, with no list of tools: an absent one is added.
		options: { setPaths: ["packages"], looseningPaths: ["defaultTools", "extensions", "skills", "prompts", "themes"] },
		// The package is this checkout: pi loads it from here, so edits apply on /reload.
		prepare: (defaults) => ({ ...(defaults as { [key: string]: Json }), packages: [repoRoot] }),
	},
	{
		source: "config/mcp.json",
		destination: "mcp.json",
		options: { unitPaths: ["mcpServers"], looseningPaths: ["mcpServers"], keepAbsent: true },
		// Servers that ship with this checkout are started from it: `<pi-claw>` stands for its
		// path. Nothing is fetched when a session starts, unlike with npx.
		prepare: withRepoRoot,
	},
	{ source: "config/models.json", destination: "models.json", options: { unitPaths: ["providers"], looseningPaths: ["providers"] } },
	{ source: "config/keybindings.json", destination: "keybindings.json" },
	{
		source: "config/permissions.json",
		destination: path.join("claw", "permissions.json"),
		options: { setPaths: ["ask", "deny"], looseningPaths: ["allow", "additionalDirectories"], keepAbsent: true },
	},
];

const SYMBOLS: Record<MergeChange["kind"], string> = { added: "+", extended: "+", kept: "=", overwritten: "!" };
let wroteSomething = false;
let keptSomething = false;
let failedSomething = false;

/**
 * Run one step of the installation. What stands in its way is said under its name, and the
 * steps after it still run: one file that cannot be read does not keep the others from being applied.
 */
function step(name: string, run: (named: () => void) => void): void {
	let isNamed = false;
	try {
		run(() => {
			isNamed = true;
		});
	} catch (error) {
		if (!isNamed) console.log(name);
		console.log(`  ✖ not applied: ${reason(error)}`);
		failedSomething = true;
	}
}

function applyTarget(target: Target, named: () => void): void {
	const file = path.join(agentDir, target.destination);
	const defaults = readJson(path.join(repoRoot, target.source));
	if (defaults === undefined) throw new Error(`${path.join(repoRoot, target.source)} is missing from this checkout`);
	const read = readJson(file);
	const current = read?.value;
	const { value, changes } = mergeMissing(target.prepare ? target.prepare(defaults.value) : defaults.value, current, { ...target.options, force });
	const modifying = changes.filter((change) => change.kind !== "kept");
	console.log(`${target.destination}${current === undefined ? " (new)" : modifying.length === 0 ? " (up to date)" : ""}`);
	named();
	for (const change of changes) {
		// A new file is one addition; listing its root as a change adds nothing.
		if (change.path === "" && change.kind === "added") continue;
		console.log(`  ${SYMBOLS[change.kind]} ${change.kind} ${change.path}${change.detail ? `: ${change.detail}` : ""}`);
		if (change.kind === "kept") keptSomething = true;
	}
	if (modifying.length === 0 || dryRun) return;
	if (read?.comments) {
		// Writing the merged value would lose them: the file is the user's to change.
		console.log("  not written: the file holds comments, which writing it would lose. Add the lines above by hand.");
		keptSomething = true;
		return;
	}
	if (read !== undefined && changes.some((change) => change.kind === "overwritten")) {
		// The copy holds the text that was merged, whatever stands in the place of the file by now.
		const backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
		write(backup, read.text);
		console.log(`  backup: ${backup}`);
	}
	write(file, `${JSON.stringify(value, null, 2)}\n`);
	wroteSomething = true;
}

/** AGENTS.md is prose, so it is linked rather than merged: one copy, edited in the repository. */
function linkInstructions(named: () => void): void {
	const source = path.join(repoRoot, "config", "AGENTS.md");
	const link = path.join(agentDir, "AGENTS.md");
	let existing: ReturnType<typeof lstatSync> | undefined;
	try {
		existing = lstatSync(link);
	} catch {
		existing = undefined;
	}
	if (!existing) {
		console.log(`AGENTS.md (new)\n  + link → ${source}`);
		named();
		if (!dryRun) {
			try {
				mkdirSync(agentDir, { recursive: true });
				symlinkSync(source, link);
			} catch (error) {
				throw new Error(`${link} cannot be made: ${reason(error)}`);
			}
			wroteSomething = true;
		}
		return;
	}
	if (existing.isSymbolicLink() && path.resolve(agentDir, readlinkSync(link)) === source) {
		console.log("AGENTS.md (up to date)");
		return;
	}
	keptSomething = true;
	console.log(`AGENTS.md\n  = kept: ${link} is yours and was left alone; the harness notes are in ${source}`);
}

console.log(`pi-claw → ${agentDir}${dryRun ? " (dry run, nothing is written)" : ""}\n`);
for (const target of targets) step(target.destination, (named) => applyTarget(target, named));
step("AGENTS.md", linkInstructions);

console.log("");
if (dryRun) console.log("Dry run: nothing was written.");
else if (failedSomething) console.log(wroteSomething ? "Applied, but for what is marked ✖." : "Nothing was applied: see what is marked ✖.");
else console.log(wroteSomething ? "Applied." : "Already up to date.");
if (keptSomething && !force) {
	console.log("Lines marked = were left as they are: a value of yours that differs from the default, or entries of the defaults that a list of yours does not hold. Use --force to replace the first and add the second.");
}
if (failedSomething) process.exitCode = 1;

// A rule file the loader cannot read in full puts every session in lockdown. That is found
// here, where it can be fixed, rather than at the next start.
const ruleFile = userConfigPath(agentDir);
const rules = loadConfig(ruleFile, undefined);
if (rules.lockdown) {
	console.error(`\n${ruleFile} is not valid:\n${rules.problems.map((problem) => `  ${problem}`).join("\n")}\nUntil it is fixed, pi-claw asks before every action.`);
	process.exitCode = 1;
}
