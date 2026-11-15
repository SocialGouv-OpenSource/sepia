/**
 * The guarantee tests, from the command line. Started anywhere, this starts itself again
 * inside the confined namespace (see confined.ts) and the families run there.
 *
 * Usage: node test/guarantee/run.ts [family|all] [--count N] [--seed N] [--jobs N] [--every N] [--only PROGRAM] [--sample] [--at-least N] [--control]
 * Exit 1 when a line that passed unasked broke the guarantee, 2 when nothing can be observed
 * here, 3 when fewer than --at-least lines passed the engine (the family tests nothing).
 * With --control the families `started` and `keys` run every line as if the engine had let
 * it through: they must then exit 1, on what their cases are built to show.
 */
import { fileURLToPath } from "node:url";
import { canConfine, isConfined, runConfined } from "./confined.ts";

const [family = "all", ...rest] = process.argv.slice(2);
const flag = (name: string): string | undefined => (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : undefined);
const number = (name: string): number | undefined => (flag(name) === undefined ? undefined : Number(flag(name)));

if (!isConfined()) {
	if (!canConfine()) {
		console.error("bwrap and strace are needed to run command lines where they can reach nothing: nothing can be observed here");
		process.exit(2);
	}
	process.exit(runConfined([fileURLToPath(import.meta.url), ...process.argv.slice(2)], { inherit: true }).status ?? 2);
}

// Only inside the namespace: this module runs command lines for real.
const { describe, FAMILIES } = await import("./check.ts");
const names = family === "all" ? Object.keys(FAMILIES) : [family];
const unknown = names.filter((name) => !Object.hasOwn(FAMILIES, name));
if (unknown.length > 0) {
	console.error(`unknown family ${unknown.join(", ")}; the families are: ${Object.keys(FAMILIES).join(", ")}`);
	process.exit(2);
}
let status = 0;
for (const name of names) {
	const started = Date.now();
	const outcome = await FAMILIES[name].run({ seed: number("seed"), count: number("count"), jobs: number("jobs"), every: number("every"), only: flag("only"), sample: rest.includes("--sample"), control: rest.includes("--control") });
	const seconds = Math.round((Date.now() - started) / 1000);
	console.log(`\n${name} (${FAMILIES[name].about}): ${outcome.candidates} lines, ${outcome.passed} passed unasked and were run, ${outcome.findings.length} broke the guarantee, ${outcome.timeouts.length} timed out (${seconds} s)`);
	if (outcome.findings.length > 0) console.log(describe(outcome));
	for (const line of outcome.timeouts.slice(0, 6)) console.log(`  timed out: ${JSON.stringify(line)}`);
	if (outcome.findings.length > 0) status = 1;
	else if (outcome.passed < (number("at-least") ?? 0) && status === 0) {
		console.log(`  only ${outcome.passed} lines passed the engine: the family no longer tests anything`);
		status = 3;
	}
}
process.exit(status);
