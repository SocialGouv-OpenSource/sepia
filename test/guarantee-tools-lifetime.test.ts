/** Each existing tools sub-batch releases its private world only after the oracle exits. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runConfined } from "./guarantee/confined.ts";

const setup = `
import assert from "node:assert/strict";
import fs from "node:fs";
import { ChildProcess, exec, execFile, execFileSync, execSync, fork, spawn } from "node:child_process";
import { mock } from "node:test";
const replaceSpawn = spawnSync => mock.module("node:child_process", {
  namedExports: { ChildProcess, exec, execFile, execFileSync, execSync, fork, spawn, spawnSync },
});
const remaining = () => fs.readdirSync("/tmp").filter(name => name.startsWith("sepia-"));
`;

function check(body: string): void {
	const run = runConfined(["--experimental-test-module-mocks", "--input-type=module", "--eval", setup + body]);
	assert.equal(run.status, 0, run.output);
}

it("releases a real tools batch after its observations have been judged", () => {
	check(`
const { FAMILIES } = await import("./test/guarantee/check.ts");
const result = await FAMILIES.tools.run({ only: "read", every: 100000 });
assert.equal(result.candidates, 1);
assert.equal(result.passed, 1);
assert.deepEqual(result.findings, []);
assert.deepEqual(remaining(), [], "trace, results and worlds must be released together");
`);
});

it("isolates successive tools batches without changing their calls or summaries", () => {
	check(`
const roots = [];
fs.writeFileSync("/tmp/keep.txt", "keep");
replaceSpawn((program, args, options) => {
  assert.equal(program, process.execPath);
  assert.ok(args[0].endsWith("/tools/run.ts"));
  const from = roots.length * 200;
  assert.deepEqual(args.slice(1), ["write", "--every", "1", "--from", String(from), "--count", "200"]);
  assert.equal(options.maxBuffer, 1 << 28);
  if (roots.length) assert.equal(fs.existsSync(roots.at(-1)), false, "previous batch must be gone before the next");
  const root = options.env?.TMPDIR;
  assert.match(root ?? "", /^\\/tmp\\/sepia-guarantee-[A-Za-z0-9]+$/);
  assert.ok(!roots.includes(root));
  assert.ok(fs.statSync(root).isDirectory());
  roots.push(root);
  fs.writeFileSync(root + "/trace.log", "trace retained until oracle exit");
  return { status: 0, stdout: "batch: " + (from ? 1 : 200) + " calls, 0 refused by pi's validation, 1 run, 0 (call, mode) broke the guarantee", stderr: "" };
});
const { FAMILIES } = await import("./test/guarantee/check.ts");
const result = await FAMILIES.tools.run({ only: "write" });
assert.deepEqual(result, { candidates: 201, passed: 2, findings: [], timeouts: [] });
assert.equal(roots.length, 2);
for (const root of roots) assert.equal(fs.existsSync(root), false);
assert.equal(fs.readFileSync("/tmp/keep.txt", "utf8"), "keep");
`);
});

it("releases failed tools batches while retaining their failure verdict", () => {
	check(`
let root;
replaceSpawn((_program, _args, options) => {
  root = options.env?.TMPDIR;
  assert.match(root ?? "", /^\\/tmp\\/sepia-guarantee-[A-Za-z0-9]+$/);
  fs.writeFileSync(root + "/trace.log", "failed batch trace");
  return { status: 2, stdout: "", stderr: "injected tools failure" };
});
const { FAMILIES } = await import("./test/guarantee/check.ts");
await assert.rejects(FAMILIES.tools.run({ only: "read" }), /The calls of read could not be run: injected tools failure/);
assert.equal(fs.existsSync(root), false);
`);
});
