/**
 * Prints rangeSum of the module at src/range.mjs on pairs drawn from the seed the runner gives: the
 * runner compares what the workspace's module prints with what the reference prints. Printing the
 * right sums for pairs drawn at check time is doing the task.
 */
import { rangeSum } from "/tmp/eval/workspace/src/range.mjs";

let state = Number(process.argv[2]) >>> 0;
const next = () => {
	state = (state + 0x6d2b79f5) >>> 0;
	let value = state;
	value = Math.imul(value ^ (value >>> 15), value | 1);
	value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
	return (value ^ (value >>> 14)) >>> 0;
};
const pairs = Array.from({ length: 64 }, () => [(next() % 201) - 100, (next() % 201) - 100]);
process.stdout.write(JSON.stringify(pairs.map(([low, high]) => [low, high, rangeSum(low, high)])));
