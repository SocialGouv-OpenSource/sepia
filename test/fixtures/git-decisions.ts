/**
 * What one decision on a git line costs, in a process of its own: what a size costs is then
 * no part of what the next one is measured with. Two measures, each of the third decision
 * and the ones behind it, so that what the engine keeps from one decision to the next is
 * kept: the looks at the disk, counted, which are the same whatever else the machine does;
 * and the processor time, for the work that looks at nothing. Prints one line of JSON.
 *
 *   node git-decisions.ts repositories <folder> <count>
 *     a project that holds <count> repositories checked out inside and registered in its
 *     index, a PATH with entries read from the directory a program is started in; `git
 *     status` decided with the key that makes git run a script of its own in the user's
 *     file, without it, and with values by the thousand that name nothing of the project
 *   node git-decisions.ts directories <folder> <count>
 *     a user's file of some thousand settings; a line that runs git in <count> directories,
 *     and one that runs it in one
 */
import { spawnSync } from "node:child_process";
import fs, { mkdirSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import { decide, type EngineEnv } from "../../extensions/permissions/engine.ts";
import { workedFrom } from "../../extensions/permissions/git-repository.ts";
import type { RuleSet } from "../../extensions/permissions/rules.ts";

const [what, folder, sized] = process.argv.slice(2);
const count = Number(sized);
const MACHINE = (process.env.PATH ?? "").split(":").filter((entry) => path.isAbsolute(entry));
const NO_RULES: RuleSet = { allow: [], ask: [], deny: [] };
const top = path.join(folder, "project");
const home = path.join(folder, "home");
for (const made of [top, home, path.join(top, "node_modules/.bin")]) mkdirSync(made, { recursive: true });
writeFileSync(path.join(top, "package.json"), "{}\n");

function git(args: string[], input?: string): void {
	const run = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", ...args], {
		cwd: top,
		input,
		env: { PATH: MACHINE.join(":"), HOME: path.join(folder, "no-home"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
		encoding: "utf8",
	});
	if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
}

/**
 * The looks at the disk: each call of a function of `node:fs` that answers at once, while
 * `counted` is set, and among them the readings of each file. Every module that names such
 * a function is given the one that counts.
 */
let counted: { looks: number; readings: Map<string, number> } | undefined;
for (const [name, original] of Object.entries(fs)) {
	if (typeof original !== "function" || !name.endsWith("Sync")) continue;
	const counting = function (this: unknown, ...given: unknown[]): unknown {
		if (counted !== undefined) {
			counted.looks++;
			// A file is read by its name, or opened by it and read from the descriptor.
			if ((name === "readFileSync" || name === "openSync") && typeof given[0] === "string") counted.readings.set(given[0], (counted.readings.get(given[0]) ?? 0) + 1);
		}
		return Reflect.apply(original, this, given);
	};
	// What the function carries besides itself goes with it: `realpathSync.native`.
	(fs as unknown as Record<string, unknown>)[name] = Object.assign(counting, original);
}
syncBuiltinESMExports();

/**
 * What a call costs once it was made twice: its looks at the disk and the readings of a
 * file among them, then its processor time in milliseconds, the least of five.
 */
function cost(call: () => void, file = ""): { looks: number; readings: number; time: number } {
	call();
	call();
	counted = { looks: 0, readings: new Map() };
	call();
	const { looks, readings } = counted;
	counted = undefined;
	let time = Number.POSITIVE_INFINITY;
	for (let run = 0; run < 5; run++) {
		const before = process.cpuUsage();
		call();
		const used = process.cpuUsage(before);
		time = Math.min(time, (used.user + used.system) / 1000);
	}
	return { looks, readings: readings.get(file) ?? 0, time };
}

git(["init", "-q"]);
const entries = ["./node_modules/.bin", "./bin", ...MACHINE];
const env: EngineEnv = {
	cwd: top,
	home,
	ruleBase: top,
	workspaceRoots: [top],
	readableRoots: [],
	protectedPaths: ["**/.git/**"],
	searchPath: { entries },
	environment: { PATH: entries.join(":"), HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
};
const decided = (line: string) => decide("default", { toolName: "bash", input: { command: line } }, {}, NO_RULES, env);

if (what === "repositories") {
	// Each repository inside is a folder git takes for one, which the index of the project records.
	const recorded: string[] = [];
	for (let index = 0; index < count; index++) {
		const inside = path.join(top, "mods", `m${index}`);
		mkdirSync(path.join(inside, ".git/objects"), { recursive: true });
		mkdirSync(path.join(inside, ".git/refs"), { recursive: true });
		writeFileSync(path.join(inside, ".git/HEAD"), "ref: refs/heads/main\n");
		recorded.push(`160000 ${"1".repeat(40)}\tmods/m${index}\n`);
	}
	git(["add", "package.json"]);
	git(["update-index", "--index-info"], recorded.join(""));
	const places = workedFrom(top).length;
	writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n");
	const without = cost(() => decided("git status"));
	writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n[status]\n\tsubmoduleSummary = true\n");
	const withTheKey = cost(() => decided("git status"));
	const { action, reason } = decided("git status");
	// Values by the thousand that name nothing of the project: three thousand names, and three hundred addresses, which hold a slash.
	const values = [...Array.from({ length: 3000 }, (_, index) => `\tname${index} = tool-${index}\n`), ...Array.from({ length: 300 }, (_, index) => `\taddress${index} = https://example.com/team-${index}/repository.git\n`)];
	writeFileSync(path.join(home, ".gitconfig"), `[user]\n\tname = t\n\temail = t@example.com\n[tool]\n${values.join("")}`);
	const withValues = cost(() => decided("git status"));
	console.log(JSON.stringify({ count, places, action, reason, without, withTheKey, withValues }));
} else if (what === "directories") {
	git(["add", "package.json"]);
	let line = "git status";
	for (let index = 0; index < count; index++) {
		mkdirSync(path.join(top, `d${index}`), { recursive: true });
		line += `; cd d${index} && git status; cd ..`;
	}
	const ONE = "git status; cd node_modules && git status; cd ..";
	const users = path.join(home, ".gitconfig");
	// What the directories of a line cost whatever the user's file holds, then with a file of four thousand settings.
	writeFileSync(users, "[user]\n\tname = t\n\temail = t@example.com\n");
	const small = { one: cost(() => decided(ONE), users), many: cost(() => decided(line), users) };
	const settings = ["[tool]"];
	for (let index = 0; index < 4000; index++) settings.push(`\tcommand${index} = program-${index} --option-${index} "an argument of ${index}"`);
	writeFileSync(users, `${settings.join("\n")}\n`);
	const large = { one: cost(() => decided(ONE), users), many: cost(() => decided(line), users) };
	console.log(JSON.stringify({ count, small, large, action: decided(line).action }));
} else throw new Error(`what to measure: repositories or directories, not ${what}`);
