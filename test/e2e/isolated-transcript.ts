/** Synthetic namespace fixture, not a production launcher or worker policy. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { LAUNCHER_CARRIES_THE_PACKAGE, PACKAGE_ROOT, piStart, REPO_ROOT } from "../pi-under-test.ts";
import { FAKE_PROVIDER } from "./harness.ts";

let helper: string | undefined;
function leaseHelper(): string {
 if (helper) return helper;
 const directory = mkdtempSync("/tmp/sepia-lease-helper-");
 const binary = path.join(directory, "lease");
 const built = spawnSync("go", ["build", "-C", path.join(REPO_ROOT, "carrier"), "-o", binary, "../test/fixtures/session-lease/main.go"], { encoding: "utf8", timeout: 60_000 });
 assert.equal(built.status, 0, built.stderr);
 helper = binary;
 return binary;
}

export function transcriptFixture() {
 // Deliberately outside REPO_ROOT: the read-only source mount cannot expose this vault.
 const root = mkdtempSync("/tmp/sepia-isolated-transcript-");
 const vault = path.join(root, "vault");
 const agent = path.join(root, "agent");
 const project = path.join(root, "project");
 for (const dir of [vault, agent, project]) mkdirSync(dir, { mode: 0o700 });
 writeFileSync(path.join(agent, "settings.json"), JSON.stringify({
  ...(LAUNCHER_CARRIES_THE_PACKAGE ? {} : { packages: [PACKAGE_ROOT] }),
  extensions: [FAKE_PROVIDER, path.join(agent, "boundary.ts")], enableInstallTelemetry: false,
 }));
 writeFileSync(path.join(agent, "script.json"), JSON.stringify({ lead: [{ text: "isolated response" }] }));
 writeFileSync(path.join(agent, "boundary.ts"), `
 import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
 export default function(pi) { pi.on("session_start", () => {
  const hidden = ${JSON.stringify([vault, path.join(root, "other-history"), "/session/../control/owner.lock", "/session/control/owner.lock", "/session/owner.lock"])};
  writeFileSync("/session/boundary.json", JSON.stringify({
   hidden: hidden.map(p => [p, existsSync(p)]),
   names: readdirSync("/session"),
   status: readFileSync("/proc/self/status", "utf8"),
  }));
 }); pi.on("context", event => { writeFileSync("/session/context.json", JSON.stringify(event.messages)); }); }
 `);
 writeFileSync(path.join(root, "other-history"), "another session's synthetic history");
 return { root, vault, agent, project };
}

export function runIsolatedTranscript(box: ReturnType<typeof transcriptFixture>, id: string, prompt: string, censusDirectory?: string, censusTargets: string[] = []) {
 const pi = piStart(["--mode", "json", "-p", "--session", "/session/current.jsonl", "--session-dir", "/session", "--model", "fake/main", prompt]);
 const args = ["--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL", "--new-session", "--die-with-parent", "--clearenv"];
 for (const runtime of ["/usr", "/bin", "/lib", "/lib64", "/nix"]) if (existsSync(runtime)) args.push("--ro-bind", runtime, runtime);
 for (const runtime of new Set([REPO_ROOT, PACKAGE_ROOT, realpathSync(path.join(REPO_ROOT, "node_modules"))])) args.push("--ro-bind", runtime, runtime);
 args.push("--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--dir", "/home", "--dir", "/home/worker", "--bind", box.agent, box.agent, "--bind", box.project, "/project");
 // The launcher-census fixture alone grants its synthetic marker directory.
 if (censusDirectory) args.push("--bind", censusDirectory, censusDirectory);
 else if (!pi.program.startsWith(`${REPO_ROOT}/`)) args.push("--ro-bind", pi.program, pi.program);
 for (const target of censusTargets) args.push("--ro-bind", target, target);
 const env = { HOME: "/home/worker", TMPDIR: "/tmp", PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C.UTF-8", PI_CODING_AGENT_DIR: box.agent, PI_OFFLINE: "1", SEPIA_LANGUAGE: "en", SEPIA_FAKE_SCRIPT: path.join(box.agent, "script.json") };
 for (const [key, value] of Object.entries(env)) args.push("--setenv", key, value);
 args.push("--chdir", "/project", "--", pi.program, ...pi.args);
 return spawnSync(leaseHelper(), [box.vault, id, "bwrap", ...args], { encoding: "utf8", timeout: 60_000, maxBuffer: 8 * 1024 * 1024 });
}
