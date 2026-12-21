/**
 * The guarantee tests, from the command line. Started anywhere, this starts itself again
 * inside the confined namespace (see confined.ts) and the families run there.
 *
 * Usage: node test/guarantee/run.ts [family|all] [--count N] [--seed N] [--jobs N] [--every N] [--only PROGRAM] [--sample] [--at-least N] [--never-end N] [--control]
 * Exit 1 when a line that passed unasked broke the guarantee, 2 when nothing can be observed
 * here, 3 when fewer than --at-least lines passed the engine (the family tests nothing), 4
 * when more lines than the family is known to hold (or than --never-end) never ended on their
 * first run, given more time either: the family did not judge them.
 * With --control the families `started` and `keys` run every line as if the engine had let
 * it through: they must then exit 1, on what their cases are built to show.
 */
import { fileURLToPath } from "node:url";
import { canConfine, isConfined, runConfined } from "./confined.ts";
import { COVERED_FAMILIES } from "./whole.ts";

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
const { describe, FAMILIES, statusOf, summaryOf } = await import("./check.ts");
const names = family === "all" ? Object.keys(FAMILIES) : [family];
// A filtered run can legitimately be smaller. The complete gate must still cover every
// family delegated to it by readonly.guarantee.ts, even if a family is removed by mistake.
const full = family === "all" && (rest.length === 0 || (rest.length === 2 && rest[0] === "--jobs"));
const required = full ? Object.keys(COVERED_FAMILIES) : names;
const unknown = required.filter((name) => !Object.hasOwn(FAMILIES, name));
if (unknown.length > 0) {
	console.error(`unknown family ${unknown.join(", ")}; the families are: ${Object.keys(FAMILIES).join(", ")}`);
	process.exit(2);
}
let status = 0;
for (const name of names) {
	const started = performance.now();
	const coverage = full ? COVERED_FAMILIES[name] : undefined;
	const outcome = await FAMILIES[name].run({
		track: coverage?.sample, seed: number("seed"), count: number("count"), jobs: number("jobs"),
		every: number("every"), only: flag("only"), sample: rest.includes("--sample"), control: rest.includes("--control"),
	});
	const seconds = Math.round((performance.now() - started) / 1000);
	console.log(`\n${summaryOf(name, FAMILIES[name].about, outcome, seconds)}`);
	if (outcome.findings.length > 0) console.log(describe(outcome));
	for (const line of outcome.timeouts.slice(0, 6)) console.log(`  timed out: ${JSON.stringify(line)}`);
	for (const line of outcome.unjudged ?? []) console.log(`  never ended: ${JSON.stringify(line)}`);
	for (const text of outcome.said ?? []) console.log(`  ${text}`);
	const neverEnd = number("never-end") ?? FAMILIES[name].neverEnd;
	const atLeast = coverage?.atLeast ?? number("at-least");
	const ended = statusOf(outcome, { atLeast, neverEnd, sample: coverage?.sample });
	if (coverage?.sample) console.log(`  ${outcome.samplePassed ?? 0} sample lines passed the engine (minimum ${atLeast})`);
	else if (ended === 3) console.log(`  only ${outcome.passed} lines passed the engine, expected at least ${atLeast}`);
	if (ended === 4) console.log(`  ${outcome.unjudged?.length} line(s) never ended, where the family is known to hold ${neverEnd ?? 0} such: it did not judge them`);
	if (ended === 1) status = 1;
	else if (ended !== 0 && status === 0) status = ended;
}
process.exit(status);
