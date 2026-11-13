#!/usr/bin/env node
/**
 * Install the pi-claw defaults into the pi agent directory.
 *
 *   node scripts/apply.ts            apply
 *   node scripts/apply.ts --dry-run  show what would change, write nothing
 *   node scripts/apply.ts --force    also overwrite values that differ from the defaults
 *
 * The agent directory is $PI_CODING_AGENT_DIR, or ~/.pi/agent. The merge only adds what is
 * missing: a value you changed is kept and reported. Running it again changes nothing.
 */

import { loadConfig, userConfigPath } from "../extensions/permissions/config.ts";
import { holdsJsonComments, parsedAsPi } from "../extensions/permissions/json-file.ts";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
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

/** A file of the agent directory as pi reads it: a mark at its start is no error, nor are comments in the file of the models. */
function readJson(file: string): { value: Json; comments: boolean } {
	try {
		const text = readFileSync(file, "utf8");
		const models = path.basename(file) === "models.json";
		return { value: parsedAsPi(text, models) as Json, comments: models && holdsJsonComments(text) };
	} catch (error) {
		throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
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

const targets: Target[] = [
	{
		source: "config/settings.json",
		destination: "settings.json",
		options: { setPaths: ["packages", "defaultTools", "extensions", "skills", "prompts", "themes"] },
		// The package is this checkout: pi loads it from here, so edits apply on /reload.
		prepare: (defaults) => ({ ...(defaults as { [key: string]: Json }), packages: [repoRoot] }),
	},
	{
		source: "config/mcp.json",
		destination: "mcp.json",
		options: { unitPaths: ["mcpServers"] },
		// Servers that ship with this checkout are started from it: `<pi-claw>` stands for its
		// path. Nothing is fetched when a session starts, unlike with npx.
		prepare: withRepoRoot,
	},
	{ source: "config/models.json", destination: "models.json", options: { unitPaths: ["providers"] } },
	{ source: "config/keybindings.json", destination: "keybindings.json" },
	{
		source: "config/permissions.json",
		destination: path.join("claw", "permissions.json"),
		options: { setPaths: ["allow", "ask", "deny", "additionalDirectories"] },
	},
];

const SYMBOLS: Record<MergeChange["kind"], string> = { added: "+", extended: "+", kept: "=", overwritten: "!" };
let wroteSomething = false;
let keptSomething = false;

function applyTarget(target: Target): void {
	const file = path.join(agentDir, target.destination);
	const defaults = readJson(path.join(repoRoot, target.source)).value;
	const read = existsSync(file) ? readJson(file) : undefined;
	const current = read?.value;
	const { value, changes } = mergeMissing(target.prepare ? target.prepare(defaults) : defaults, current, { ...target.options, force });
	const modifying = changes.filter((change) => change.kind !== "kept");
	console.log(`${target.destination}${current === undefined ? " (new)" : modifying.length === 0 ? " (up to date)" : ""}`);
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
	mkdirSync(path.dirname(file), { recursive: true });
	if (current !== undefined && changes.some((change) => change.kind === "overwritten")) {
		const backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
		copyFileSync(file, backup);
		console.log(`  backup: ${backup}`);
	}
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
	wroteSomething = true;
}

/** AGENTS.md is prose, so it is linked rather than merged: one copy, edited in the repository. */
function linkInstructions(): void {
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
		if (!dryRun) {
			mkdirSync(agentDir, { recursive: true });
			symlinkSync(source, link);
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
for (const target of targets) applyTarget(target);
linkInstructions();

console.log("");
if (dryRun) console.log("Dry run: nothing was written.");
else console.log(wroteSomething ? "Applied." : "Already up to date.");
if (keptSomething && !force) console.log("Values marked = differ from the defaults and were kept. Use --force to replace them.");

// A rule file the loader cannot read in full puts every session in lockdown. That is found
// here, where it can be fixed, rather than at the next start.
const ruleFile = userConfigPath(agentDir);
const rules = loadConfig(ruleFile, undefined);
if (rules.lockdown) {
	console.error(`\n${ruleFile} is not valid:\n${rules.problems.map((problem) => `  ${problem}`).join("\n")}\nUntil it is fixed, pi-claw asks before every action.`);
	process.exitCode = 1;
}
