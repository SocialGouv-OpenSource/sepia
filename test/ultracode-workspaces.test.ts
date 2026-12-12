import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, renameSync, symlinkSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { workspacePath, workspaceCommand, validTaskWorkspace, workspaceOverlap, type TaskWorkspace } from "../extensions/shared/ultracode-workspaces.ts";
import { inspectWorkspace } from "../extensions/shared/workspace-directory.ts";
import { bindTaskWorkspace, changeTask, restoredTaskBoard, validTaskTransition, validTaskReply, type TaskBoard } from "../extensions/shared/ultracode-tasks.ts";
import { DEFAULT_BUDGET, UltracodeRun, observedRun, restoredRun, type RunSnapshot } from "../extensions/shared/ultracode-run.ts";
import { forwardedCommand } from "../gui/protocol.ts";
const space = (path = "tasks/one", inode = "3"): TaskWorkspace => ({ path, root: { device: "1", inode: "2" }, directory: { device: "1", inode } });
function board(count = 2): TaskBoard { const b: TaskBoard = { revision: 0, tasks: [] }; for (let i = 0; i < count; i++) changeTask(b, "lead", { action: "create", title: `task ${i}` }); return b; }
function folder() { const root = mkdtempSync(join(tmpdir(), "workspace-observation-")); mkdirSync(join(root, "tasks", "one"), { recursive: true }); return root; }

test("Workspaces command schema bounds paths and GUI accepts only the closed operator grammar", () => {
 for (const path of ["tasks/one", "tasks/two words", "équipe/source"]) { assert.ok(workspacePath(path)); assert.deepEqual(workspaceCommand(`workspace attach t128 ${path}`), { action: "attach", id: "t128", path }); }
 for (const path of ["", ".", "..", "../outside", "/absolute", "a//b", "a/../b", "a/./b", "a/", "a\\b", "a\nnext", "a\u0000b", "a\u007fb", "a/ b", "a/b ", "x/".repeat(32) + "x", "é".repeat(513), "\ud800"]) assert.equal(workspacePath(path), false, JSON.stringify(path));
 assert.ok(workspacePath("x".repeat(1024))); assert.ok(workspacePath(Array(32).fill("a").join("/")));
 for (const text of ["workspace", "workspace inspect t1", "workspace attach t128 tasks/one"]) {
  assert.ok(workspaceCommand(text)); assert.equal(forwardedCommand({ type: "prompt", message: "/ultracode " + text }).message, "/ultracode " + text);
 }
 for (const text of ["workspace inspect t0", "workspace inspect t129", "workspace inspect t01", "workspace remove t1", "workspace attach t1 ../outside", "workspace attach t1 a\n/permissions", "workspace attach t1 ", "workspace inspect t1 extra"]) {
  assert.equal(workspaceCommand(text), undefined); assert.throws(() => forwardedCommand({ type: "prompt", message: "/ultracode " + text }));
 }
});
test("Workspaces directory inspection observes metadata without touching project content", () => {
 const root = folder(); const file = join(root, "tasks/one/canary"); writeFileSync(file, "human changes");
 try {
  const paths: string[] = []; const inspected = inspectWorkspace(root, "tasks/one", p => { paths.push(p); return true; });
  assert.equal(inspected.state, "current"); if (inspected.state !== "current") throw new Error("missing observation");
  assert.ok(validTaskWorkspace(inspected.workspace)); assert.equal(inspected.workspace.path, "tasks/one");
  assert.deepEqual(inspectWorkspace(root, "tasks/one", () => true, inspected.workspace), inspected);
  assert.ok(paths.every(p => [root, join(root, "tasks"), join(root, "tasks/one")].includes(p)));
  assert.equal(readFileSync(file, "utf8"), "human changes");
 } finally { rmSync(root, { recursive: true, force: true }); }
});
test("Workspaces inspection refuses revoked policy links non-directories and replaced identities", () => {
 const root = folder();
 try {
  const before = inspectWorkspace(root, "tasks/one", () => true); assert.equal(before.state, "current"); if (before.state !== "current") throw new Error("missing observation");
  for (const denied of [root, join(root, "tasks"), join(root, "tasks/one")]) assert.equal(inspectWorkspace(root, "tasks/one", p => p !== denied).state, "denied");
  assert.equal(inspectWorkspace(root, "tasks/one", () => { throw new Error("policy unavailable"); }).state, "unavailable");
  symlinkSync("tasks", join(root, "alias")); symlinkSync("one", join(root, "tasks/link")); writeFileSync(join(root, "plain"), "not a directory");
  for (const path of ["alias/one", "tasks/link", "plain", "missing", "../outside"]) assert.notEqual(inspectWorkspace(root, path, () => true).state, "current", path);
  renameSync(join(root, "tasks/one"), join(root, "tasks/old")); mkdirSync(join(root, "tasks/one"));
  assert.equal(inspectWorkspace(root, "tasks/one", () => true, before.workspace).state, "changed");
  assert.equal(inspectWorkspace(root, "tasks/old", () => true, before.workspace).state, "changed");
  const another = folder(); try { assert.equal(inspectWorkspace(another, "tasks/one", () => true, before.workspace).state, "changed"); } finally { rmSync(another, { recursive: true, force: true }); }
 } finally { rmSync(root, { recursive: true, force: true }); }
});
test("Workspaces refuses a directory moved during live inspection", () => {
 const root = folder(); let moved = false;
 try {
  const result = inspectWorkspace(root, "tasks/one", p => {
   if (p === join(root, "tasks/one") && !moved) { moved = true; renameSync(join(root, "tasks"), join(root, "old")); mkdirSync(join(root, "tasks/one"), { recursive: true }); }
   return true;
  });
  assert.ok(moved); assert.notEqual(result.state, "current");
 } finally { rmSync(root, { recursive: true, force: true }); }
});
test("Workspaces metadata is bounded immutable and disjoint within a workflow", () => {
 const b = board(17); const before = structuredClone(b.tasks[0]); const w = space();
 assert.ok(bindTaskWorkspace(b, "t1", w)); w.path = "changed"; assert.equal(b.tasks[0].workspace!.path, "tasks/one"); assert.equal(b.revision, 18);
 assert.ok(validTaskTransition(before, b.tasks[0], false)); assert.ok(restoredTaskBoard(b, new Set(["lead"])));
 for (const other of [space(), space("tasks", "4"), space("tasks/one/deep", "5"), space("different", "3"), { ...space("two", "4"), root: { device: "1", inode: "99" } }]) assert.equal(bindTaskWorkspace(b, "t2", other), false);
 assert.equal(bindTaskWorkspace(b, "t1", space("new", "4")), false);
 assert.equal(validTaskTransition(b.tasks[0], { ...b.tasks[0], workspace: space("new", "4") }, false), false);
 assert.equal(validTaskTransition(b.tasks[0], { ...b.tasks[0], workspace: undefined }, false), false);
 assert.equal(validTaskTransition(undefined, b.tasks[0], false), false);
 for (let i = 2; i <= 16; i++) assert.ok(bindTaskWorkspace(b, `t${i}`, space(`selected/${i}`, String(i + 10))));
 assert.equal(bindTaskWorkspace(b, "t17", space("selected/17", "27")), false);
 assert.ok(restoredTaskBoard(b, new Set(["lead"])));
 assert.equal(workspaceOverlap(space("a", "3"), space("ab", "4")), false);
 const tooMany = structuredClone(b); tooMany.tasks[16].workspace = space("selected/17", "27"); assert.equal(restoredTaskBoard(tooMany, new Set(["lead"])), undefined);
 const overlap = structuredClone(b); overlap.tasks[1].workspace = space("tasks/one/deep", "999"); assert.equal(restoredTaskBoard(overlap, new Set(["lead"])), undefined);
 const claimed = board(); changeTask(claimed, "lead", { action: "claim", id: "t1" }); assert.equal(bindTaskWorkspace(claimed, "t1", space()), false);
 const exhausted = board(); exhausted.revision = 99_999; assert.equal(bindTaskWorkspace(exhausted, "t1", space()), false);
});
test("Workspaces restore rejects malformed identities and preserves legacy task observations", () => {
 assert.ok(restoredTaskBoard(board(), new Set(["lead"])));
 for (const bad of [null, {}, { ...space(), extra: true }, { ...space(), path: "../outside" }, { ...space(), root: { device: 1, inode: "2" } }, { ...space(), root: { device: "01", inode: "2" } }, { ...space(), directory: { device: "1", inode: "0" } }, { ...space(), directory: { device: "1", inode: "2".repeat(33) } }]) {
  assert.equal(validTaskWorkspace(bad), false); const b = board(); b.tasks[0].workspace = bad as TaskWorkspace; assert.equal(restoredTaskBoard(b, new Set(["lead"])), undefined);
 }
});
async function runFixture() {
 let fail = false; const saved: RunSnapshot[] = [];
 const run = new UltracodeRun(s => { if (fail) throw new Error("synthetic storage failure"); saved.push(s); }, () => {}, () => 0, () => true);
 await run.begin(DEFAULT_BUDGET); run.anchorRequest("request"); run.admitTool("create", undefined, "team_tasks"); assert.ok(run.tasks("lead", { action: "create", title: "work" }, "create")); run.result("create", false);
 return { run, saved, fail: () => { fail = true; } };
}
test("Workspaces root requires stopped exact authorized state and persists before acknowledgement", async () => {
 const f = await runFixture();
 try {
  assert.equal(await f.run.attachWorkspace(f.run.snapshot()!, "t1", space(), () => true), false);
  await f.run.stop(); const source = f.run.snapshot()!;
  assert.equal(await f.run.attachWorkspace(source, "t1", space(), () => false), false);
  assert.equal(await f.run.attachWorkspace(source, "t1", space(), () => { throw new Error("revoked"); }), false);
  assert.equal(await f.run.attachWorkspace({ ...source, tools: source.tools + 1 }, "t1", space(), () => true), false);
  assert.ok(await f.run.attachWorkspace(source, "t1", space(), () => true)); assert.deepEqual(f.saved.at(-1)!.taskBoard!.tasks[0].workspace, space());
  assert.equal(await f.run.attachWorkspace(source, "t1", space(), () => true), false);
  assert.deepEqual(restoredRun(f.run.snapshot())!.taskBoard!.tasks[0].workspace, space());
  assert.ok(await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET)); assert.deepEqual(f.run.snapshot()!.taskBoard!.tasks[0].workspace, space());
 } finally { await f.run.stop(); }
});
test("Workspaces recording failure refuses acknowledgement and rolls back the attachment", async () => {
 const f = await runFixture(); await f.run.stop(); const source = f.run.snapshot()!; f.fail();
 assert.equal(await f.run.attachWorkspace(source, "t1", space(), () => true), false);
 assert.equal(f.run.snapshot()!.taskBoard!.tasks[0].workspace, undefined); assert.equal(f.run.snapshot()!.reason, "recording");
});
test("Workspaces journal validates the one attachment transition and fences removed observations", async () => {
 const f = await runFixture(); await f.run.stop(); assert.ok(await f.run.attachWorkspace(f.run.snapshot()!, "t1", space(), () => true));
 const snapshots = f.saved.filter(s => s.taskBoard); let old = new Map<string, string>();
 const entries = snapshots.map(snapshot => { const { taskBoard, ...summary } = snapshot; const taskDelta = taskBoard!.tasks.filter(t => old.get(t.id) !== JSON.stringify(t)); for (const t of taskDelta) old.set(t.id, JSON.stringify(t)); return { type: "custom", customType: "sepia-ultracode-run-v1", data: { ...summary, taskRevision: taskBoard!.revision, taskCount: taskBoard!.tasks.length, taskDelta } }; });
 assert.deepEqual(observedRun(entries)!.taskBoard!.tasks[0].workspace, space());
 const last = structuredClone(entries.at(-1)!); last.data.taskRevision++; last.data.taskDelta[0].workspace = undefined;
 assert.equal(observedRun([...entries, last])!.reason, "recording");
});


test("Workspaces team replies carry historical paths without internal directory identities", async () => {
 const f = await runFixture(); await f.run.stop();
 try {
  assert.ok(await f.run.attachWorkspace(f.run.snapshot()!, "t1", space(), () => true));
  assert.ok(await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET));
  for (const action of [{ action: "list" }, { action: "claim", id: "t1" }] as const) {
   const call = "call-" + action.action; assert.ok(f.run.admitTool(call, undefined, "team_tasks"));
   const response = f.run.tasks("lead", action, call)!; f.run.result(call, false);
   assert.deepEqual(response.tasks[0].workspace, { path: "tasks/one" }); assert.ok(validTaskReply(response));
   assert.equal(validTaskReply({ ...response, tasks: [{ ...response.tasks[0], workspace: space() }] }), false);
  }
  assert.deepEqual(f.run.snapshot()!.taskBoard!.tasks[0].workspace, space());
 } finally { await f.run.stop(); }
});
test("Workspaces journal refuses two attachment operations in a single revision", async () => {
 const f = await runFixture();
 f.run.admitTool("second", undefined, "team_tasks"); f.run.tasks("lead", { action: "create", title: "second" }, "second"); f.run.result("second", false); await f.run.stop();
 const before = f.run.snapshot()!, { taskBoard, ...summary } = before;
 const entries = [{ type: "custom", customType: "sepia-ultracode-run-v1", data: before }, { type: "custom", customType: "sepia-ultracode-run-v1", data: { ...summary,
  taskRevision: taskBoard!.revision + 1, taskCount: 2, taskDelta: taskBoard!.tasks.map((t, i) => ({ ...t, workspace: space(`dir${i}`, String(3 + i)) })) } }];
 assert.equal(observedRun(entries)!.reason, "recording");
});
