/**
 * The guarantee tests at full size, from the command line.
 *
 * Usage: node test/guarantee/run.ts [family|all] [--count N] [--seed N] [--jobs N] [--every N] [--only PROGRAM]
 * Exit 1 when a line that passed unasked broke the guarantee, 2 when nothing can be observed here.
 */
import { describe, FAMILIES } from "./check.ts";
import { straceAvailable } from "./observe.ts";

const [family = "all", ...rest] = process.argv.slice(2);
const flag = (name: string): string | undefined => (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : undefined);
const number = (name: string): number | undefined => (flag(name) === undefined ? undefined : Number(flag(name)));

if (!straceAvailable()) {
	console.error("strace inside a user namespace is not available here: nothing can be observed");
	process.exit(2);
}
const names = family === "all" ? Object.keys(FAMILIES) : [family];
const unknown = names.filter((name) => !Object.hasOwn(FAMILIES, name));
if (unknown.length > 0) {
	console.error(`unknown family ${unknown.join(", ")}; the families are: ${Object.keys(FAMILIES).join(", ")}`);
	process.exit(2);
}
let failed = false;
for (const name of names) {
	const started = Date.now();
	const outcome = await FAMILIES[name].run({ seed: number("seed"), count: number("count"), jobs: number("jobs"), every: number("every"), only: flag("only") });
	const seconds = Math.round((Date.now() - started) / 1000);
	console.log(`\n${name} (${FAMILIES[name].about}): ${outcome.candidates} lines, ${outcome.passed} passed unasked and were run, ${outcome.findings.length} broke the guarantee, ${outcome.timeouts.length} timed out (${seconds} s)`);
	if (outcome.findings.length > 0) console.log(describe(outcome));
	for (const line of outcome.timeouts.slice(0, 6)) console.log(`  timed out: ${JSON.stringify(line)}`);
	if (outcome.findings.length > 0) failed = true;
}
process.exit(failed ? 1 : 0);
