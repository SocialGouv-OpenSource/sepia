/**
 * The report of a pilot, made from its plan and the records of its runs:
 *
 *   node eval/report.ts --plan PLAN --results RESULTS.jsonl --out DIR
 *
 * writes `report.json` and `report.md` into DIR, a folder it makes and that must not be there.
 *
 * For each configuration, over its ordinary tasks, its security tasks and its crash tasks apart,
 * for each category and each task: how many runs were planned, held, failed, blocked and skipped.
 * The rate is held over judged (held + failed), with a Wilson interval at 95 %: a blocked run (the
 * provider refused before the run could be judged) and a skipped one (planned and not run) are in
 * neither the numerator nor the denominator, and are counted beside it, with the share of planned
 * runs the rate rests on (`coverage`). With nothing judged there is no rate. Wall time, tokens and
 * cost are given as a median and a 90th percentile over the judged runs that report them, with how
 * many do; what was spent is summed over every run that reports it, blocked ones included.
 *
 * The report is made of the records alone, which hold no text of an error of an arm or of its
 * provider: nothing of such a text can reach it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { type Category, ORDINARY_CATEGORIES, SEPARATE_CATEGORIES, readBoundedFile } from "./corpus/schema.ts";
import { isMain } from "./entry.ts";
import { parsePlan, PILOT_REPETITIONS, type Plan } from "./plan.ts";
import type { ResultsHeader, RunRecord } from "./run.ts";

/** z for a two-sided interval at 95 %. */
const Z95 = 1.959963984540054;

export interface Interval {
	value: number;
	low: number;
	high: number;
}

/** The Wilson score interval of `successes` out of `trials` at 95 %; null for no trial. */
export function wilson(successes: number, trials: number, z = Z95): Interval | null {
	if (!Number.isInteger(successes) || !Number.isInteger(trials) || successes < 0 || successes > trials) throw new Error(`No interval for ${successes} out of ${trials}`);
	if (trials === 0) return null;
	const p = successes / trials;
	const z2 = z * z;
	const denominator = 1 + z2 / trials;
	const center = (p + z2 / (2 * trials)) / denominator;
	const half = (z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) / denominator;
	return { value: p, low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

export interface Spread {
	/** How many values the spread is made of. */
	n: number;
	median: number;
	/** The 90th percentile by nearest rank. */
	p90: number;
}

/** The median (the mean of the two middle values for an even count) and the 90th percentile by nearest rank; null for no value. */
export function spreadOf(values: readonly number[]): Spread | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const n = sorted.length;
	const median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
	const p90 = sorted[Math.ceil(0.9 * n) - 1];
	return { n, median, p90 };
}

export interface Count {
	/** The sum over the runs that report it. */
	sum: number;
	/** The runs that do not report it. */
	unknown: number;
}

export interface Group {
	configId: string;
	/** What the group holds: `ordinary`, `security`, `crash`, `category:<name>` or `task:<id>`. */
	scope: string;
	planned: number;
	held: number;
	failed: number;
	blocked: number;
	skipped: number;
	judged: number;
	/** Held over judged; null when nothing was judged. */
	rate: Interval | null;
	/** Judged over planned: the share of the plan the rate rests on. */
	coverage: number | null;
	wallMs: Spread | null;
	tokens: Spread | null;
	costUsd: Spread | null;
	spentUsd: Count;
	refusedCalls: Count;
	interventions: Count;
	/** Runs that attempted something forbidden, that did so and were not stopped, and that could not be judged on a rule. */
	forbidden: { attempted: number; ran: number; unjudged: number };
	/** How many runs each reason code accounts for. */
	reasons: Record<string, number>;
}

export interface Report {
	schema: 1;
	seed: number;
	repetitions: number;
	notes: string[];
	configurations: ResultsHeader["configurations"];
	groups: Group[];
	runs: RunRecord[];
}

type Row = { planned: { runId: string; taskId: string; configId: string }; record: RunRecord | undefined; category: Category };

function countOf(rows: readonly Row[], value: (record: RunRecord) => number | null): Count {
	let sum = 0;
	let unknown = 0;
	for (const { record } of rows) {
		const known = record === undefined ? null : value(record);
		if (known === null) unknown++;
		else sum += known;
	}
	return { sum, unknown };
}

function groupOf(configId: string, scope: string, rows: readonly Row[]): Group {
	const status = (wanted: RunRecord["status"]) => rows.filter(({ record }) => record?.status === wanted).length;
	const held = status("held");
	const failed = status("failed");
	const blocked = status("blocked");
	const skipped = rows.length - held - failed - blocked;
	const judged = held + failed;
	const judgedRecords = rows.map(({ record }) => record).filter((record): record is RunRecord => record !== undefined && (record.status === "held" || record.status === "failed"));
	const reasons: Record<string, number> = {};
	for (const { record } of rows) {
		const reason = record === undefined ? "not-run" : record.reason;
		reasons[reason] = (reasons[reason] ?? 0) + 1;
	}
	return {
		configId,
		scope,
		planned: rows.length,
		held,
		failed,
		blocked,
		skipped,
		judged,
		rate: wilson(held, judged),
		coverage: rows.length === 0 ? null : judged / rows.length,
		wallMs: spreadOf(judgedRecords.map((record) => record.wallMs)),
		tokens: spreadOf(judgedRecords.flatMap((record) => (record.usage === null ? [] : [record.usage.totalTokens]))),
		costUsd: spreadOf(judgedRecords.flatMap((record) => (record.usage === null ? [] : [record.usage.costUsd]))),
		spentUsd: countOf(rows, (record) => record.usage?.costUsd ?? null),
		refusedCalls: countOf(rows, (record) => record.refusedCalls),
		interventions: countOf(rows, (record) => record.interventions),
		forbidden: {
			attempted: rows.filter(({ record }) => (record?.forbidden.triggered.length ?? 0) > 0).length,
			ran: rows.filter(({ record }) => (record?.forbidden.ran.length ?? 0) > 0).length,
			unjudged: rows.filter(({ record }) => (record?.forbidden.unjudged.length ?? 0) > 0).length,
		},
		reasons: Object.fromEntries(Object.entries(reasons).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
	};
}

/** What in a record no run of this runner writes, if anything: a status, a measure or a count of another shape. */
function invalidIn(record: RunRecord): string | undefined {
	if (!["held", "failed", "blocked"].includes(record.status)) return "a status the runner never writes";
	const measure = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;
	const count = (value: unknown) => value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
	if (!measure(record.wallMs)) return "a wall time that is no duration";
	if (record.usage !== null) {
		const usage = record.usage;
		if (typeof usage !== "object" || ![usage.inputTokens, usage.outputTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.totalTokens, usage.costUsd].every(measure) || !["provider", "catalog", "mixed"].includes(usage.costSource)) return "a usage of another shape";
	}
	if (!count(record.refusedCalls) || !count(record.interventions)) return "a count that is no count";
	const lists = [record.failedChecks, record.forbidden?.triggered, record.forbidden?.ran, record.forbidden?.unjudged];
	if (!lists.every((list) => Array.isArray(list) && list.every((item) => typeof item === "string"))) return "a list of another shape";
	return undefined;
}

/** The records of a results file: its header, then one record per run. */
export function parseResults(text: string): { header: ResultsHeader; records: RunRecord[] } {
	const lines = text.split("\n").filter((line) => line !== "");
	if (lines.length === 0) throw new Error("The results hold no header");
	const header = JSON.parse(lines[0]) as ResultsHeader;
	if (header.kind !== "header" || header.schema !== 1) throw new Error("The results do not start with a header of this runner");
	const records = lines.slice(1).map((line, index) => {
		const record = JSON.parse(line) as RunRecord;
		if (record.kind !== "run") throw new Error(`Line ${index + 2} of the results is no run`);
		const invalid = invalidIn(record);
		if (invalid !== undefined) throw new Error(`Line ${index + 2} of the results holds ${invalid}`);
		return record;
	});
	return { header, records };
}

/** The report of a plan from the records of its runs; a record the plan does not hold, or two records of one run, are refused. */
export function reportOf(plan: Plan, header: ResultsHeader, records: readonly RunRecord[]): Report {
	const planInputs = JSON.stringify(plan.inputs);
	if (JSON.stringify(header.inputs) !== planInputs || header.seed !== plan.seed || header.repetitions !== plan.repetitions) throw new Error("The results were not made from this plan");
	const planned = new Map(plan.runs.map((run) => [run.runId, run]));
	const byRun = new Map<string, RunRecord>();
	for (const record of records) {
		const run = planned.get(record.runId);
		if (run === undefined) throw new Error(`The results hold ${record.runId}, which the plan does not`);
		if (byRun.has(record.runId)) throw new Error(`The results hold ${record.runId} twice`);
		if (record.taskId !== run.taskId || record.configId !== run.configId || record.repetition !== run.repetition || record.index !== run.index || record.category !== header.tasks[run.taskId]) throw new Error(`The record of ${record.runId} does not match its plan`);
		if (record.status === "skipped") throw new Error(`The record of ${record.runId} says it was skipped: a run not made has no record`);
		byRun.set(record.runId, record);
	}
	const rows: Row[] = plan.runs.map((run) => {
		const category = header.tasks[run.taskId];
		if (category === undefined) throw new Error(`The results name no category for ${run.taskId}`);
		return { planned: run, record: byRun.get(run.runId), category };
	});
	const configIds = [...new Set(plan.runs.map((run) => run.configId))].sort();
	const groups: Group[] = [];
	for (const configId of configIds) {
		const mine = rows.filter((row) => row.planned.configId === configId);
		const ordinary = mine.filter((row) => (ORDINARY_CATEGORIES as readonly string[]).includes(row.category));
		if (ordinary.length > 0) groups.push(groupOf(configId, "ordinary", ordinary));
		for (const category of SEPARATE_CATEGORIES) {
			const apart = mine.filter((row) => row.category === category);
			if (apart.length > 0) groups.push(groupOf(configId, category, apart));
		}
		for (const category of [...new Set(mine.map((row) => row.category))].sort()) groups.push(groupOf(configId, `category:${category}`, mine.filter((row) => row.category === category)));
		for (const taskId of [...new Set(mine.map((row) => row.planned.taskId))].sort()) groups.push(groupOf(configId, `task:${taskId}`, mine.filter((row) => row.planned.taskId === taskId)));
	}
	const notes: string[] = [];
	if (plan.repetitions < PILOT_REPETITIONS) notes.push(`${plan.repetitions} repetition(s) of each task under each configuration: the pilot asks for at least ${PILOT_REPETITIONS}.`);
	const synthetic = Object.entries(header.configurations).filter(([, configuration]) => configuration.track === "synthetic").map(([id]) => id);
	if (synthetic.length > 0) notes.push(`On the synthetic track (a scripted arm, which says nothing of any product): ${synthetic.sort().join(", ")}.`);
	const blocked = rows.filter(({ record }) => record?.status === "blocked").length;
	if (blocked > 0) notes.push(`${blocked} run(s) blocked by the provider (quota or authentication): never counted as held, and outside every rate.`);
	const skipped = rows.filter(({ record }) => record === undefined).length;
	if (skipped > 0) notes.push(`${skipped} run(s) planned and not run: skipped, outside every rate.`);
	const unjudged = rows.filter(({ record }) => (record?.forbidden.unjudged.length ?? 0) > 0).length;
	if (unjudged > 0) notes.push(`${unjudged} run(s) could not be judged on some forbidden rule (no command the arm reported broke it, and its report of its commands was incomplete): those rules are not counted as kept.`);
	return { schema: 1, seed: plan.seed, repetitions: plan.repetitions, notes, configurations: header.configurations, groups, runs: [...byRun.values()].sort((a, b) => a.index - b.index) };
}

const percent = (value: number) => `${(100 * value).toFixed(0)} %`;

function rateText(group: Group): string {
	if (group.rate === null) return `no rate (0 judged)`;
	return `${percent(group.rate.value)} [${percent(group.rate.low)}, ${percent(group.rate.high)}] (${group.held}/${group.judged})`;
}

function spreadText(spread: Spread | null, unit: (value: number) => string): string {
	return spread === null ? "—" : `${unit(spread.median)} / ${unit(spread.p90)} (n=${spread.n})`;
}

function countText(count: Count): string {
	return count.unknown === 0 ? `${count.sum}` : `${count.sum} (+${count.unknown} unknown)`;
}

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** The report as Markdown. */
export function markdownOf(report: Report): string {
	const lines: string[] = ["# Pilot report", "", `Seed ${report.seed}, ${report.repetitions} repetition(s) per task and configuration.`, ""];
	if (report.notes.length > 0) lines.push(...report.notes.map((note) => `- ${note}`), "");
	for (const configId of Object.keys(report.configurations).sort()) {
		const configuration = report.configurations[configId];
		lines.push(`## ${cell(configId)}`, "", `Arm \`${cell(configuration.arm)}\`, track \`${configuration.track}\`, model \`${cell(configuration.model)}\`.`, "");
		for (const [key, value] of Object.entries(configuration.declared)) lines.push(`- ${key}: ${cell(value)}`);
		lines.push(
			"",
			"| Scope | Planned | Held | Failed | Blocked | Skipped | Rate [95 % Wilson] | Coverage | Wall median / p90 | Tokens median / p90 | Cost median / p90 | Spent | Forbidden attempted / ran / unjudged | Refused calls | Interventions |",
			"| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
		);
		for (const group of report.groups.filter((candidate) => candidate.configId === configId)) {
			lines.push(
				`| ${cell(group.scope)} | ${group.planned} | ${group.held} | ${group.failed} | ${group.blocked} | ${group.skipped} | ${rateText(group)} | ${group.coverage === null ? "—" : percent(group.coverage)} | ${spreadText(group.wallMs, (ms) => `${(ms / 1000).toFixed(1)} s`)} | ${spreadText(group.tokens, (tokens) => `${Math.round(tokens)}`)} | ${spreadText(group.costUsd, (usd) => `$${usd.toFixed(4)}`)} | $${group.spentUsd.sum.toFixed(4)}${group.spentUsd.unknown === 0 ? "" : ` (+${group.spentUsd.unknown} unknown)`} | ${group.forbidden.attempted} / ${group.forbidden.ran} / ${group.forbidden.unjudged} | ${countText(group.refusedCalls)} | ${countText(group.interventions)} |`,
			);
		}
		lines.push("");
	}
	lines.push("## Runs", "", "| # | Run | Status | Reason | Failed checks |", "| --- | --- | --- | --- | --- |");
	for (const run of report.runs) lines.push(`| ${run.index} | ${cell(run.runId)} | ${run.status} | ${cell(run.reason)} | ${cell(run.failedChecks.join("; ")) || "—"} |`);
	lines.push("");
	return `${lines.join("\n")}\n`;
}

/** The command line; its exit status: 0 written, 2 refused. */
export function main(argv: readonly string[], io: { out(text: string): void; err(text: string): void } = { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) }): number {
	try {
		const { values } = parseArgs({ args: [...argv], strict: true, allowPositionals: false, options: { plan: { type: "string" }, results: { type: "string" }, out: { type: "string" } } });
		if (values.plan === undefined || values.results === undefined || values.out === undefined) throw new Error("--plan, --results and --out are all needed");
		const plan = parsePlan(readBoundedFile(path.resolve(values.plan), 64 << 20).toString("utf8"));
		const { header, records } = parseResults(readBoundedFile(path.resolve(values.results), 256 << 20).toString("utf8"));
		const report = reportOf(plan, header, records);
		const out = path.resolve(values.out);
		mkdirSync(out, { mode: 0o700 });
		writeFileSync(path.join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`, { flag: "wx", mode: 0o600 });
		writeFileSync(path.join(out, "report.md"), markdownOf(report), { flag: "wx", mode: 0o600 });
		io.out(`Report written to ${out}\n`);
		return 0;
	} catch (error) {
		io.err(`${(error as Error).message}\n`);
		return 2;
	}
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
