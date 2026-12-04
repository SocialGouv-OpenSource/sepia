import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { it } from "node:test";
import { modelsUntilExit } from "../supervisor/owned-model-channel.ts";
import { ThreadChild, type Launch } from "../gui/child.ts";
import type { ModelLease } from "../supervisor/model-channel.ts";
function fixture() {
 let count = 0;
 const lease: ModelLease = { attach: socket => socket.destroy(), revoke: () => { count++; } };
 const child = Object.assign(new EventEmitter(), { exitCode: null as number | null, signalCode: null as string | null });
 return { lease, child, count: () => count };
}
for (const event of ["exit", "error", "close"]) it(`owned model channel revokes on ${event}`, () => {
 const f = fixture(); const revoke = modelsUntilExit(f.lease, f.child as unknown as ChildProcess);
 f.child.emit(event, event === "error" ? new Error("synthetic") : 0); assert.equal(f.count(), 1); revoke();
 assert.equal(f.count(), 1);
});
it("owned model channel revokes an already exited owner", () => {
 const f = fixture(); f.child.exitCode = 0; modelsUntilExit(f.lease, f.child as unknown as ChildProcess); assert.equal(f.count(), 1);
});
it("owned model channel revokes synchronously on explicit stop", () => {
 const f = fixture(); const revoke = modelsUntilExit(f.lease, f.child as unknown as ChildProcess); revoke(); assert.equal(f.count(), 1); revoke(); assert.equal(f.count(), 1);
});
it("GUI stop revokes its host-issued model lease before waiting for the child", async () => {
 const f = fixture();
 const launch: Launch = () => ({ program: "/bin/cat", args: [], models: f.lease });
 const child = new ThreadChild({ launch, cwd: "/tmp", env: {}, emit: () => {} });
 try { const stopped = child.stop(); assert.equal(f.count(), 1); await stopped; } finally { await child.stop(); }
});
it("GUI rejected launch revokes its host-issued model lease", () => {
 const f = fixture();
 assert.throws(() => new ThreadChild({ launch: () => ({ program: "relative", args: [], models: f.lease }), cwd: "/tmp", env: {}, emit: () => {} }));
 assert.equal(f.count(), 1);
});
