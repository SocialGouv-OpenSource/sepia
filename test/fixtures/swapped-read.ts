/**
 * One read of a file this package opens by itself, in a process of its own: a read that never
 * ends, or one that takes the machine's memory, is then seen by whoever waits for this one,
 * which runs it under a cap. Given something to put in the place of the file, it is put there
 * right after the nth look at the file by its name, in every module: `statSync`, `lstatSync`,
 * and an open that opens nothing of it (`O_PATH`, the look of the one reader on Linux): a file
 * swapped between a look and a read. Prints as JSON what was read, whether the swap was made,
 * the time the read took and what it added to the memory the process held at its peak.
 *
 *   node swapped-read.ts file <file> <limit> [<put in its place>]
 *     the one reader of a regular file, the swap after its first look
 *   node swapped-read.ts git <project> <file of its git directory> <put in its place> <n>
 *     a decision on `git status` there
 *   node swapped-read.ts inbox <team> <name> <file of its inbox> <put in its place>
 *     the messages a member of a team takes
 */
import fs, { mkdirSync, renameSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";

const [what, ...words] = process.argv.slice(2);
const swap = what === "file" ? { file: words[0], replacement: words[2], nth: 1 } : what === "git" ? { file: words[1], replacement: words[2], nth: Number(words[3]) } : { file: words[2], replacement: words[3], nth: 1 };
let looks = 0;
/** Linux's O_PATH: an open with it is a look, and opens nothing. */
const O_PATH = 0o10000000;
if (swap.replacement !== undefined) {
	for (const name of ["statSync", "lstatSync", "openSync"] as const) {
		const look = fs[name];
		const looking = function (this: unknown, ...given: unknown[]): unknown {
			const stats = Reflect.apply(look, this, given);
			const isALook = name !== "openSync" || (typeof given[1] === "number" && (given[1] & O_PATH) !== 0);
			if (isALook && given[0] === swap.file && ++looks === swap.nth) renameSync(swap.replacement, swap.file);
			return stats;
		};
		(fs as unknown as Record<string, unknown>)[name] = Object.assign(looking, look);
	}
	syncBuiltinESMExports();
}

let read: () => unknown;
if (what === "file") {
	const { readRegularFile } = await import("../../extensions/shared/regular-file.ts");
	read = () => {
		const found = readRegularFile(words[0], Number(words[1]));
		return "text" in found ? { length: found.text.length } : found;
	};
} else if (what === "git") {
	const { decide } = await import("../../extensions/permissions/engine.ts");
	const project = words[0];
	const home = path.join(path.dirname(project), "home");
	mkdirSync(home, { recursive: true });
	const env = { cwd: project, home, ruleBase: project, workspaceRoots: [project], readableRoots: [], protectedPaths: ["**/.git/**"], environment: { PATH: process.env.PATH ?? "", HOME: home, GIT_CONFIG_NOSYSTEM: "1" } };
	read = () => decide("default", { toolName: "bash", input: { command: "git status" } }, {}, { allow: [], ask: [], deny: [] }, env);
} else if (what === "inbox") {
	const { takeMessages } = await import("../../extensions/subagents/team.ts");
	read = () => takeMessages(words[0], words[1]);
} else throw new Error(`what to read: file, git or inbox, not ${what}`);

const before = process.resourceUsage().maxRSS;
const started = performance.now();
const found = read();
const ms = performance.now() - started;
console.log(JSON.stringify({ read: found, swapped: looks >= swap.nth, looks, ms, grewKB: process.resourceUsage().maxRSS - before }));
