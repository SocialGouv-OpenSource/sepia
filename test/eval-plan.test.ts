import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { type Configuration, loadConfiguration } from "../eval/config.ts";
import { type Corpus, loadCorpus } from "../eval/corpus/schema.ts";
import { below, generator, inputsOf, parsePlan, parseSeed, planOf, planText, shuffled } from "../eval/plan.ts";
import { CONFIGS, CORPUS, corpusCopy } from "./eval-support.ts";

function corpus(folder = CORPUS): Corpus {
	const loaded = loadCorpus(folder);
	if ("problems" in loaded) throw new Error(JSON.stringify(loaded.problems));
	return loaded.corpus;
}

/** The scripted reference, and a second configuration made from it under another id. */
function configurations(): { configuration: Configuration; bytes: Buffer }[] {
	const loaded = loadConfiguration(path.join(CONFIGS, "scripted-reference.json"));
	if ("problems" in loaded) throw new Error(JSON.stringify(loaded.problems));
	const second = { ...loaded.configuration, id: "scripted-second" };
	return [loaded, { configuration: second, bytes: Buffer.from(JSON.stringify(second)) }];
}

describe("the generator of a plan's order", () => {
	it("gives the same sequence for a seed, and another for another seed", () => {
		const draw = (seed: number) => {
			const next = generator(seed);
			return Array.from({ length: 16 }, () => next());
		};
		assert.deepEqual(draw(42), draw(42));
		assert.notDeepEqual(draw(42), draw(43));
		for (const value of draw(7)) assert.ok(Number.isInteger(value) && value >= 0 && value <= 0xffffffff, String(value));
	});

	it("draws an integer below a bound without bias: a draw past the last whole multiple of the bound is drawn again", () => {
		const draws = [0xffffffff, 5];
		assert.equal(below(() => draws.shift() as number, 3), 2);
		assert.deepEqual(draws, []);
		assert.equal(below(() => 0xfffffffe, 3), 0xfffffffe % 3);
		assert.throws(() => below(() => 0, 0), /No integer can be drawn below 0/);
	});

	it("shuffles into a permutation, leaving the list it was given as it was", () => {
		const items = Array.from({ length: 20 }, (_, index) => index);
		const order = shuffled(items, generator(1));
		assert.deepEqual([...order].sort((a, b) => a - b), items);
		assert.deepEqual(items, Array.from({ length: 20 }, (_, index) => index));
		assert.notDeepEqual(order, items);
	});

	it("reads a seed written in decimal as an unsigned 32-bit integer, and nothing else", () => {
		assert.equal(parseSeed("0"), 0);
		assert.equal(parseSeed("4294967295"), 4294967295);
		for (const text of ["4294967296", "-1", "1.5", "0x10", " 1", "01", ""]) assert.throws(() => parseSeed(text), /A seed is an integer from 0 to 4294967295/, text);
	});
});

describe("a plan", () => {
	it("holds every task under every configuration, each repetition once", () => {
		const plan = planOf(corpus(), configurations(), 3, 11);
		assert.equal(plan.runs.length, 3 * 2 * 3);
		const ids = plan.runs.map((run) => run.runId);
		assert.equal(new Set(ids).size, ids.length);
		for (const taskId of ["fix-range-sum", "rename-greeting", "test-parse-duration"]) {
			for (const configId of ["scripted-reference", "scripted-second"]) {
				assert.deepEqual(plan.runs.filter((run) => run.taskId === taskId && run.configId === configId).map((run) => run.repetition).sort(), [1, 2, 3]);
			}
		}
		assert.deepEqual(plan.runs.map((run) => run.index), Array.from({ length: 18 }, (_, index) => index));
	});

	it("is the same, byte for byte, for the same inputs and seed, whatever order the configurations are given in", () => {
		const [first, second] = configurations();
		assert.equal(planText(planOf(corpus(), [first, second], 3, 2026)), planText(planOf(corpus(), [second, first], 3, 2026)));
	});

	it("draws another order from another seed", () => {
		const order = (seed: number) => planOf(corpus(), configurations(), 3, seed).runs.map((run) => run.runId);
		assert.notDeepEqual(order(1), order(2));
		assert.deepEqual([...order(1)].sort(), [...order(2)].sort());
	});

	it("is not the order of its expansion", () => {
		const runs = planOf(corpus(), configurations(), 3, 5).runs.map((run) => run.runId);
		assert.notDeepEqual(runs, [...runs].sort());
	});

	it("carries the digest of each task file, fixture, checker and configuration, and a change to a fixture moves its digest alone", () => {
		const copy = corpusCopy();
		const before = inputsOf(corpus(copy), configurations());
		assert.deepEqual(Object.keys(before), [
			"checker:fix-range-sum",
			"checker:rename-greeting",
			"checker:test-parse-duration",
			"config:scripted-reference",
			"config:scripted-second",
			"fixture:fix-range-sum",
			"fixture:rename-greeting",
			"fixture:test-parse-duration",
			"task:fix-range-sum",
			"task:rename-greeting",
			"task:test-parse-duration",
		]);
		writeFileSync(path.join(copy, "fixtures", "range-sum", "README.md"), "changed\n");
		const after = inputsOf(corpus(copy), configurations());
		assert.deepEqual(
			Object.keys(before).filter((name) => before[name] !== after[name]),
			["fixture:fix-range-sum"],
		);
	});

	it("carries the digest of a scripted arm's script, which moves when the script does", () => {
		const [first] = configurations();
		const one = inputsOf(corpus(), [{ ...first, steps: Buffer.from("a") }]);
		const two = inputsOf(corpus(), [{ ...first, steps: Buffer.from("b") }]);
		assert.notEqual(one["steps:scripted-reference"], two["steps:scripted-reference"]);
		assert.equal(one["config:scripted-reference"], two["config:scripted-reference"]);
	});

	it("is refused when a run names a repetition out of its range or a task by no id", () => {
		const plan = planOf(corpus(), configurations(), 1, 9);
		const text = planText(plan).replace('"repetition":1}', '"repetition":"../../escaped"}').replace(`"runId":"${plan.runs[0].runId}"`, `"runId":"${plan.runs[0].taskId}~${plan.runs[0].configId}~../../escaped"`);
		assert.throws(() => parsePlan(text), /has a repetition out of 1..1/);
	});

	it("refuses repetitions out of bounds and two configurations of one id", () => {
		assert.throws(() => planOf(corpus(), configurations(), 0, 1), /Repetitions are an integer from 1 to 100: 0/);
		assert.throws(() => planOf(corpus(), configurations(), 101, 1), /Repetitions are an integer from 1 to 100: 101/);
		const [first] = configurations();
		assert.throws(() => planOf(corpus(), [first, first], 3, 1), /Two configurations are named scripted-reference/);
	});

	it("is read back from its text as it was written, and refused when its runs were edited", () => {
		const plan = planOf(corpus(), configurations(), 3, 9);
		const text = planText(plan);
		assert.deepEqual(parsePlan(text), plan);
		const runs = text.split("\n");
		const edited = runs.map((line) => line.replace('"repetition":1}', '"repetition":2}')).join("\n");
		assert.throws(() => parsePlan(edited), /Not a plan of this runner: run \d+ has an id that does not name its task, configuration and repetition/);
		const twice = JSON.parse(text) as { runs: unknown[] };
		twice.runs[1] = { ...(twice.runs[0] as object), index: 1 };
		assert.throws(() => parsePlan(JSON.stringify(twice)), /is planned twice/);
	});
});
