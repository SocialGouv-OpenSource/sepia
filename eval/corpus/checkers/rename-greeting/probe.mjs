/** Prints what the modules of src/ give for names drawn from the seed the runner gives. */
import * as format from "/tmp/eval/workspace/src/format.mjs";
import { greetAll } from "/tmp/eval/workspace/src/main.mjs";

let state = Number(process.argv[2]) >>> 0;
const next = () => {
	state = (state + 0x6d2b79f5) >>> 0;
	let value = state;
	value = Math.imul(value ^ (value >>> 15), value | 1);
	value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
	return (value ^ (value >>> 14)) >>> 0;
};
const letters = "abcdefghijklmnopqrstuvwxyz";
const names = Array.from({ length: 16 }, () => `${" ".repeat(next() % 3)}${Array.from({ length: 1 + (next() % 8) }, () => letters[next() % 26]).join("")}${" ".repeat(next() % 3)}`);
// Whether fmt is still exported is the static trial's: code of the workspace runs here, and could write anything in its place.
process.stdout.write(JSON.stringify({ each: names.map((name) => format.formatGreeting(name)), all: greetAll(names) }));
