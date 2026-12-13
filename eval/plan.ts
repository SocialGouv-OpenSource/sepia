/**
 * The plan of a pilot: every task under every configuration, repeated, in an order drawn from a
 * seed. The order is the seed's alone: tasks and configurations are sorted by id before they are
 * expanded, and the shuffle draws from an explicit generator (mulberry32), never `Math.random`.
 * The same corpus, configurations, repetitions and seed give the same plan, byte for byte.
 *
 * The plan carries the digest of what it was made from: each task file, the fixture and checker
 * folders a task names, and each configuration. A run started from a plan looks at them again and
 * refuses to start when one moved.
 */
import { createHash } from "node:crypto";
import * as path from "node:path";
import type { Configuration } from "./config.ts";
import type { Corpus } from "./corpus/schema.ts";
import { digestOf, listTree } from "./tree.ts";

export const PLAN_SCHEMA = 1;
/** The pilot asks for at least this many repetitions of each task under each configuration. */
export const PILOT_REPETITIONS = 3;
export const MAX_REPETITIONS = 100;

export interface PlannedRun {
	/** The place of the run in the order, from 0. */
	index: number;
	runId: string;
	taskId: string;
	configId: string;
	/** The repetition of this task under this configuration, from 1. */
	repetition: number;
}

export interface Plan {
	schema: typeof PLAN_SCHEMA;
	seed: number;
	repetitions: number;
	/** The digest of every input the plan was made from, by name: `task:<id>`, `fixture:<id>`, `checker:<id>`, `config:<id>`. */
	inputs: Record<string, string>;
	runs: PlannedRun[];
}

/** A seed is an unsigned 32-bit integer written in decimal. */
export function parseSeed(text: string): number {
	if (!/^(?:0|[1-9][0-9]{0,9})$/.test(text)) throw new Error(`A seed is an integer from 0 to 4294967295 written in decimal: ${JSON.stringify(text)}`);
	const seed = Number(text);
	if (seed > 0xffffffff) throw new Error(`A seed is an integer from 0 to 4294967295: ${text}`);
	return seed;
}

/** mulberry32: a 32-bit generator, each call the next unsigned 32-bit integer of the seed's sequence. */
export function generator(seed: number): () => number {
	if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error(`A seed is an unsigned 32-bit integer: ${seed}`);
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let value = state;
		value = Math.imul(value ^ (value >>> 15), value | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return (value ^ (value >>> 14)) >>> 0;
	};
}

/** An integer from 0 to `bound - 1`, unbiased: a draw past the last whole multiple of `bound` is drawn again. */
export function below(next: () => number, bound: number): number {
	if (!Number.isInteger(bound) || bound < 1 || bound > 0x100000000) throw new Error(`No integer can be drawn below ${bound}`);
	const limit = 0x100000000 - (0x100000000 % bound);
	for (;;) {
		const draw = next();
		if (draw < limit) return draw % bound;
	}
}

/** The items in an order drawn from `next` (Fisher–Yates), the list given left as it was. */
export function shuffled<T>(items: readonly T[], next: () => number): T[] {
	const order = [...items];
	for (let last = order.length - 1; last > 0; last--) {
		const pick = below(next, last + 1);
		[order[last], order[pick]] = [order[pick], order[last]];
	}
	return order;
}

const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");

/** A configuration as a plan is made from it: its bytes, and those of the script a scripted arm plays. */
export interface ConfigurationInput {
	configuration: Configuration;
	bytes: Buffer;
	steps?: Buffer;
}

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The digest of every input of a plan: task files, the folders they name, and configurations. */
export function inputsOf(corpus: Corpus, configurations: readonly ConfigurationInput[]): Record<string, string> {
	const inputs: Record<string, string> = {};
	for (const task of corpus.tasks) {
		const file = corpus.files.get(task.id);
		if (file === undefined) throw new Error(`The corpus holds no file for ${task.id}`);
		inputs[`task:${task.id}`] = sha256(file);
		if (task.source.kind === "fixture") inputs[`fixture:${task.id}`] = treeDigest(path.join(corpus.root, task.source.path));
		inputs[`checker:${task.id}`] = treeDigest(path.join(corpus.root, task.checker.path));
	}
	for (const { configuration, bytes, steps } of configurations) {
		inputs[`config:${configuration.id}`] = sha256(bytes);
		if (steps !== undefined) inputs[`steps:${configuration.id}`] = sha256(steps);
	}
	return Object.fromEntries(Object.entries(inputs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function treeDigest(folder: string): string {
	const tree = listTree(folder);
	if (tree.bounded) throw new Error(`${folder} is larger than a corpus folder may be`);
	return digestOf(tree);
}

/** Every task under every configuration, `repetitions` times each, in the order the seed draws. */
export function planOf(corpus: Corpus, configurations: readonly ConfigurationInput[], repetitions: number, seed: number): Plan {
	if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > MAX_REPETITIONS) throw new Error(`Repetitions are an integer from 1 to ${MAX_REPETITIONS}: ${repetitions}`);
	if (configurations.length === 0) throw new Error("A plan needs at least one configuration");
	const ids = configurations.map(({ configuration }) => configuration.id);
	const twice = ids.find((id, index) => ids.indexOf(id) !== index);
	if (twice !== undefined) throw new Error(`Two configurations are named ${twice}`);
	const taskIds = corpus.tasks.map((task) => task.id).sort();
	const configIds = [...ids].sort();
	const expanded: Omit<PlannedRun, "index">[] = [];
	for (const taskId of taskIds) {
		for (const configId of configIds) {
			for (let repetition = 1; repetition <= repetitions; repetition++) expanded.push({ runId: `${taskId}~${configId}~${repetition}`, taskId, configId, repetition });
		}
	}
	const runs = shuffled(expanded, generator(seed)).map((run, index) => ({ index, ...run }));
	return { schema: PLAN_SCHEMA, seed, repetitions, inputs: inputsOf(corpus, configurations), runs };
}

/** The plan as it is written: stable JSON, one line per run. */
export function planText(plan: Plan): string {
	const head = JSON.stringify({ schema: plan.schema, seed: plan.seed, repetitions: plan.repetitions, inputs: plan.inputs }, null, 2).slice(0, -2);
	return `${head},\n  "runs": [\n${plan.runs.map((run) => `    ${JSON.stringify(run)}`).join(",\n")}\n  ]\n}\n`;
}

/** A plan read back from its text, held to its shape. */
export function parsePlan(text: string): Plan {
	const value = JSON.parse(text) as Plan;
	const fail = (why: string): never => {
		throw new Error(`Not a plan of this runner: ${why}`);
	};
	if (typeof value !== "object" || value === null) fail("not an object");
	if (value.schema !== PLAN_SCHEMA) fail(`schema ${String(value.schema)}`);
	if (!Number.isInteger(value.seed) || value.seed < 0 || value.seed > 0xffffffff || !Number.isInteger(value.repetitions) || value.repetitions < 1 || value.repetitions > MAX_REPETITIONS) fail("seed or repetitions");
	if (typeof value.inputs !== "object" || value.inputs === null) fail("inputs");
	if (!Array.isArray(value.runs) || value.runs.length === 0) fail("runs");
	const seen = new Set<string>();
	value.runs.forEach((run, index) => {
		if (run.index !== index) fail(`run ${index} says it is run ${String(run.index)}`);
		if (typeof run.taskId !== "string" || !ID.test(run.taskId) || typeof run.configId !== "string" || !ID.test(run.configId)) fail(`run ${index} names a task or a configuration by no id`);
		if (!Number.isInteger(run.repetition) || run.repetition < 1 || run.repetition > value.repetitions) fail(`run ${index} has a repetition out of 1..${value.repetitions}`);
		if (typeof run.runId !== "string" || run.runId !== `${run.taskId}~${run.configId}~${run.repetition}`) fail(`run ${index} has an id that does not name its task, configuration and repetition`);
		if (seen.has(run.runId)) fail(`run ${run.runId} is planned twice`);
		seen.add(run.runId);
	});
	return value;
}
