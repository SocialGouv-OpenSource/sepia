import { REPO_ROOT } from "./pi-under-test.ts";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { startGui } from "../gui/server.ts";

it("refuses required sandbox in the real GUI before state, listener or launch", async () => {
 const old = process.env.SEPIA_SANDBOX;
 try {
  for (const selection of ["required", "", "private-value"]) for (const host of [false, true]) {
   if (host) process.env.SEPIA_SANDBOX = selection; else delete process.env.SEPIA_SANDBOX;
   const root = mkdtempSync(join(tmpdir(), "sepia-admission-"));
   let launched = false;
   const env = { HOME: root, XDG_DATA_HOME: join(root,"data"), PI_CODING_AGENT_DIR: join(root,"agent"), ...(host ? {} : { SEPIA_SANDBOX: selection }) };
   let caught: unknown;
   try {
    const gui = await startGui({ cwd: root, env, start: false, launch: () => { launched=true; throw new Error("must not launch"); } });
    await gui.close();
   } catch (e) { caught = e; }
   assert.match(String(caught), selection === "required" ? /SEPIA_SANDBOX_UNAVAILABLE/ : /SEPIA_SANDBOX_SELECTION/);
   assert.equal(String(caught).includes("private-value"), false);
   assert.equal(launched, false);
   assert.deepEqual(readdirSync(root), []);
  }
 } finally { if (old === undefined) delete process.env.SEPIA_SANDBOX; else process.env.SEPIA_SANDBOX=old; }
});

it("refuses required sandbox in the GUI command before launcher path inspection", () => {
 const root=mkdtempSync(join(tmpdir(), "sepia-admission-command-"));
 const run=spawnSync(process.execPath,[fileURLToPath(new URL("../gui/server.ts",import.meta.url)), "--launcher",join(root,"missing"),"--package-root",REPO_ROOT],{encoding:"utf8",timeout:10000,env:{HOME:root,SEPIA_SANDBOX:"required",SEPIA_LANGUAGE:"en"}});
 assert.equal(run.status,1,run.stderr);
 assert.match(run.stderr,/SEPIA_SANDBOX_UNAVAILABLE/);
 assert.doesNotMatch(run.stderr,/ENOENT/);
 assert.deepEqual(readdirSync(root),[]);
});
