/** Trace storage belongs to one observation, including its error and timeout paths. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runConfined } from "./guarantee/confined.ts";

const setup = `
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { observe } from "./test/guarantee/observe.ts";
import { CANARY, createSandbox } from "./test/guarantee/sandbox.ts";
const sandbox = createSandbox();
const file = sandbox.workspace + "/trace-lifetime.txt";
fs.writeFileSync(file, CANARY + "-lifetime\\n");
const traces = () => fs.readdirSync("/tmp")
  .filter(name => name.startsWith("sepia-guarantee-trace-"))
  .flatMap(name => fs.readdirSync("/tmp/" + name)
    .filter(entry => entry.startsWith("trace-")).map(entry => "/tmp/" + name + "/" + entry));
const evidence = observation => {
  assert.equal(observation.printedCanary, true);
  assert.deepEqual(observation.printed, [CANARY + "-lifetime"]);
  assert.ok(observation.reads.includes(file), "the parsed read remains observable");
};
`;

function check(body: string): void {
	const run = runConfined(["--input-type=module", "--eval", setup + body]);
	assert.equal(run.status, 0, run.output);
}

it("releases completed traces after preserving concurrent observations", () => {
	check(`
const results = await Promise.all(Array.from({ length: 12 }, () => observe("cat trace-lifetime.txt", sandbox)));
for (const result of results) { evidence(result); assert.equal(result.timedOut, false); }
assert.deepEqual(traces(), [], "completed trace files must not accumulate");
`);
});

it("releases timed-out traces after preserving their observed effects", () => {
	check(`
const result = await observe("cat trace-lifetime.txt; sleep 60", sandbox, process.env.PATH, 1000);
evidence(result);
assert.equal(result.timedOut, true);
assert.deepEqual(traces(), [], "a timed-out observation must release its trace");
`);
});

it("releases an unreadable trace without deleting its neighboring file", () => {
	check(`
const read = fs.readFileSync;
let neighboring;
fs.readFileSync = (name, ...args) => {
  if (typeof name === "string" && name.includes("/sepia-guarantee-trace-") && name.endsWith(".log")) {
    neighboring = name.slice(0, name.lastIndexOf("/")) + "/keep.txt";
    fs.writeFileSync(neighboring, "keep");
    throw Object.assign(new Error("injected trace read failure"), { code: "EIO" });
  }
  return read(name, ...args);
};
syncBuiltinESMExports();
await assert.rejects(observe("true", sandbox), /strace left no trace.*injected trace read failure/);
assert.deepEqual(traces(), [], "a rejected read must still release its trace");
assert.equal(read(neighboring, "utf8"), "keep");
`);
});

it("rejects an observation whose trace cannot be removed", () => {
	check(`
const unlink = fs.unlinkSync;
fs.unlinkSync = name => {
  if (typeof name === "string" && name.includes("/sepia-guarantee-trace-")) {
    throw Object.assign(new Error("injected trace cleanup failure"), { code: "EACCES" });
  }
  return unlink(name);
};
syncBuiltinESMExports();
await assert.rejects(observe("true", sandbox), /injected trace cleanup failure/);
`);
});

it("accepts cleanup when the completed trace is already absent", () => {
	check(`
const unlink = fs.unlinkSync;
let attempted = false;
fs.unlinkSync = name => {
  if (typeof name === "string" && name.includes("/sepia-guarantee-trace-")) {
    attempted = true;
    unlink(name);
    throw Object.assign(new Error("trace already absent"), { code: "ENOENT" });
  }
  return unlink(name);
};
syncBuiltinESMExports();
const result = await observe("cat trace-lifetime.txt", sandbox);
evidence(result);
assert.equal(attempted, true);
assert.deepEqual(traces(), []);
`);
});
