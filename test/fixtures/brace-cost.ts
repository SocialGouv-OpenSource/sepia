/** The unchanged CPU witness, isolated so an unbounded mutant can be collected. */
import assert from "node:assert/strict";
import { writeSync } from "node:fs";
import { analyzeBash } from "../../extensions/permissions/bash-analysis.ts";
import { threadTime } from "./thread-time.ts";

writeSync(1, "SEPIA_BRACE_SCAN_STARTED\n");
const started = threadTime();
analyzeBash(`echo ${"{".repeat(200_000)}`);
analyzeBash(`echo ${"{a".repeat(100_000)}`);
// Many words, each as long as one is looked into, and each the worst there is for finding which brace closes which.
analyzeBash(Array.from({ length: 2000 }, () => `${"{".repeat(250)}${"}".repeat(250)}`).join(" "));
analyzeBash(Array.from({ length: 2000 }, () => `${"{1..".repeat(120)}`).join(" "));
const spent = threadTime() - started;
writeSync(1, `SEPIA_BRACE_SCAN_CPU ${spent}\n`);
assert.ok(spent < 1000, `${Math.round(spent)} ms`);
