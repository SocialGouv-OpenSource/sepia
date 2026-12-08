import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "node:test";
import { assertSessionCapsuleCurrent, buildSessionCapsule } from "../scripts/session-capsule.mjs";

function fixture(changed?: string, oversized = false) {
 const root = mkdtempSync(join(tmpdir(), "sepia-capsule-fresh-"));
 const source = join(root, "source"), payload = join(root, "input/opt/sepia/pkg"), archive = join(root, "capsule.tar");
 for (const dir of [source, payload]) mkdirSync(join(dir, "bin"), { recursive: true });
 for (const name of ["session-patches.json", "session-patch.mjs"]) {
  writeFileSync(join(source, "bin", name), "current " + name);
  writeFileSync(join(payload, "bin", name), name === changed ? oversized ? "x".repeat(256 * 1024) : "old " + name : "current " + name);
 }
 const packed = spawnSync("tar", ["-cf", archive, "-C", join(root, "input"), "opt"], { encoding: "utf8" });
 assert.equal(packed.status, 0, packed.stderr);
 return { root, source, payload, archive };
}
it("session capsule accepts matching startup code independently of sidecar metadata", () => {
 const f = fixture();
 writeFileSync(f.archive + ".json", '{"sha256":"irrelevant-sidecar"}');
 assert.doesNotThrow(() => assertSessionCapsuleCurrent(f.archive, f.source));
});
for (const name of ["session-patches.json", "session-patch.mjs"]) it(`session capsule refuses stale ${name} bytes`, () => {
 const f = fixture(name);
 assert.throws(() => assertSessionCapsuleCurrent(f.archive, f.source), /capsule is stale or unreadable; rebuild with task test:session-capsule/);
});
it("session capsule refuses missing malformed and oversized archive members without printing their content", () => {
 const f = fixture("session-patches.json", true);
 for (const archive of [f.archive, join(f.root, "missing.tar")]) assert.throws(() => assertSessionCapsuleCurrent(archive, f.source), /capsule is stale or unreadable/);
 writeFileSync(f.archive, "synthetic private diagnostic marker");
 assert.throws(() => assertSessionCapsuleCurrent(f.archive, f.source), error => error instanceof Error && !error.message.includes("diagnostic marker") && /capsule is stale or unreadable/.test(error.message));
 const empty = spawnSync("tar", ["-cf", f.archive, "--files-from=/dev/null"]); assert.equal(empty.status, 0);
 assert.throws(() => assertSessionCapsuleCurrent(f.archive, f.source), /capsule is stale or unreadable/);
});
it("session capsule builder refuses stale inputs before creating output and never overwrites an existing destination", () => {
 const f = fixture("session-patches.json");
 const output = join(f.root, "output");
 assert.throws(() => buildSessionCapsule(join(f.payload, ".."), "/unused", output, f.source), /capsule is stale or unreadable/);
 // The payload above has pkg at its root, just as the real builder expects.
 mkdirSync(output); writeFileSync(join(output, "keep"), "owned by caller");
 writeFileSync(join(f.payload, "bin/session-patches.json"), readFileSync(join(f.source, "bin/session-patches.json")));
 assert.throws(() => buildSessionCapsule(join(f.payload, ".."), "/unused", output, f.source), /EEXIST/);
 assert.equal(readFileSync(join(output, "keep"), "utf8"), "owned by caller");
});

it("session capsule refuses failed tar even when its empty output matches local files", () => {
 const f = fixture();
 for (const name of ["session-patches.json", "session-patch.mjs"]) writeFileSync(join(f.source, "bin", name), "");
 const empty = spawnSync("tar", ["-cf", f.archive, "--files-from=/dev/null"]); assert.equal(empty.status, 0);
 assert.throws(() => assertSessionCapsuleCurrent(f.archive, f.source), /capsule is stale or unreadable/);
});
it("session capsule caps member output even when oversized bytes match local files", () => {
 const f = fixture("session-patches.json", true);
 writeFileSync(join(f.source, "bin/session-patches.json"), "x".repeat(256 * 1024));
 assert.throws(() => assertSessionCapsuleCurrent(f.archive, f.source), /capsule is stale or unreadable/);
});
it("runtime session suite refuses stale capsules before running or skipping any session", () => {
 const f = fixture();
 const childEnv: NodeJS.ProcessEnv = { ...process.env, SEPIA_TEST_SESSION_CAPSULE: f.archive, SEPIA_TEST_CGROUP: "" };
 delete childEnv.NODE_TEST_CONTEXT;
 const run = spawnSync(process.execPath, ["--test", fileURLToPath(new URL("./e2e/runtime-session.e2e.ts", import.meta.url))], {
  env: childEnv, encoding: "utf8", timeout: 20_000,
 });
 assert.equal(run.status, 1, run.stdout + run.stderr);
 assert.match(run.stdout + run.stderr, /capsule is stale or unreadable; rebuild with task test:session-capsule/);
 assert.doesNotMatch(run.stdout + run.stderr, /requires a built session capsule/);
});

it("session capsule task preserves quoted checkout and input paths", () => {
 const root = mkdtempSync(join(tmpdir(), "sepia capsule's recipe-"));
 const taskfile = readFileSync(new URL("../Taskfile.yml", import.meta.url), "utf8");
 const variable = taskfile.split("\n").find(line => line.startsWith("  PAYLOAD_TREE:"));
 const command = taskfile.split("\n").find(line => line.includes("node scripts/session-capsule.mjs"));
 assert.ok(variable && command);
 writeFileSync(join(root, "capture.mjs"), "console.log(JSON.stringify(process.argv.slice(2)))");
 writeFileSync(join(root, "Taskfile.yml"), 'version: "3"\nvars:\n' + variable + '\ntasks:\n  probe:\n    cmds:\n' + command.replace("scripts/session-capsule.mjs", "capture.mjs") + "\n");
 const launcher = join(root, "static bwrap"), output = join(root, "new capsule");
 const result = spawnSync("task", ["--silent", "probe", "BWRAP=" + launcher, "CAPSULE_DIR=" + output], { cwd: root, encoding: "utf8", timeout: 10_000 });
 assert.equal(result.status, 0, result.stderr);
 assert.deepEqual(JSON.parse(result.stdout), [join(root, ".scratch/payload/tree"), launcher, output]);
});
