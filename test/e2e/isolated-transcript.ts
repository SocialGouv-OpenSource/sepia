/** Synthetic namespace fixture, not a production launcher or worker policy. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { LAUNCHER_CARRIES_THE_PACKAGE, PACKAGE_ROOT, packageUnderTest, piStart, REPO_ROOT } from "../pi-under-test.ts";
import { FAKE_PROVIDER } from "./harness.ts";

let helper: string | undefined;
function leaseHelper(): string {
 if (helper) return helper;
 const directory = mkdtempSync("/tmp/sepia-lease-helper-");
 const binary = path.join(directory, "lease");
 const built = spawnSync("go", ["build", "-C", path.join(REPO_ROOT, "carrier"), "-o", binary, "../test/fixtures/session-lease/main.go"], { encoding: "utf8", timeout: 60_000 });
 assert.equal(built.status, 0, built.stderr);
 const init = spawnSync("go", ["build", "-C", path.join(REPO_ROOT, "carrier"), "-o", path.join(directory, "init"), "./cmd/session-init"], { encoding: "utf8", timeout: 60_000 });
 assert.equal(init.status, 0, init.stderr);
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
 import { createServer } from "node:net";
 export default function(pi) { pi.on("session_start", async () => {
  // No connection or external address: socket creation itself must be denied.
  const inetSocket = await new Promise(resolve => {
   const server = createServer();
   server.once("error", error => resolve(error.code));
   server.listen(0, "127.0.0.1", () => server.close(() => resolve("allowed")));
  });
  const hidden = ${JSON.stringify([vault, path.join(root, "other-history"), "/session/../control/owner.lock", "/session/control/owner.lock", "/session/owner.lock"])};
  writeFileSync("/session/boundary.json", JSON.stringify({
   inetSocket,
   hidden: hidden.map(p => [p, existsSync(p)]),
   names: readdirSync("/session"),
   status: readFileSync("/proc/self/status", "utf8"),
  }));
 }); pi.on("context", event => { writeFileSync("/session/context.json", JSON.stringify(event.messages)); }); }
 `);
 writeFileSync(path.join(root, "other-history"), "another session's synthetic history");
 return { root, vault, agent, project };
}

export function isolatedTranscriptLaunch(box: ReturnType<typeof transcriptFixture>, id: string, piArgs: string[], censusDirectory?: string, censusTargets: string[] = [], readonlyFiles: { source: string; target: string }[] = []) {
 const pi = piStart(piArgs);
 const found = spawnSync("which", ["bwrap"], { encoding: "utf8", timeout: 5000 });
 assert.equal(found.status, 0, found.stderr);
 const launcher = found.stdout.trim();
 assert.ok(path.isAbsolute(launcher), "namespace launcher must be absolute");
 const args = ["--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL", "--new-session", "--die-with-parent", "--clearenv"];
 for (const runtime of ["/usr", "/bin", "/lib", "/lib64", "/nix"]) if (existsSync(runtime)) args.push("--ro-bind", runtime, runtime);
 for (const runtime of new Set([REPO_ROOT, PACKAGE_ROOT, realpathSync(path.join(REPO_ROOT, "node_modules"))])) args.push("--ro-bind", runtime, runtime);
 args.push("--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--dir", "/home", "--dir", "/home/worker", "--bind", box.agent, box.agent, "--bind", box.project, "/project");
 // The launcher-census fixture alone grants its synthetic marker directory.
 if (censusDirectory) args.push("--bind", censusDirectory, censusDirectory);
 else if (!pi.program.startsWith(`${REPO_ROOT}/`)) args.push("--ro-bind", pi.program, pi.program);
 for (const target of censusTargets) args.push("--ro-bind", target, target);
 for (const file of readonlyFiles) args.push("--ro-bind", file.source, file.target);
 const env = { HOME: "/home/worker", TMPDIR: "/tmp", PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C.UTF-8", PI_CODING_AGENT_DIR: box.agent, PI_OFFLINE: "1", SEPIA_LANGUAGE: "en", SEPIA_FAKE_SCRIPT: path.join(box.agent, "script.json") };
 for (const [key, value] of Object.entries(env)) args.push("--setenv", key, value);
 args.push("--chdir", "/project", "--", pi.program, ...pi.args);
 return { program: leaseHelper(), args: [box.vault, id, launcher, ...args] };
}

export function runIsolatedTranscript(box: ReturnType<typeof transcriptFixture>, id: string, prompt: string, censusDirectory?: string, censusTargets: string[] = []) {
 const run = isolatedTranscriptLaunch(box, id, ["--mode", "json", "-p", "--session", "/session/current.jsonl", "--session-dir", "/session", "--model", "fake/main", prompt], censusDirectory, censusTargets);
 return spawnSync(run.program, run.args, { encoding: "utf8", timeout: 60_000, maxBuffer: 8 * 1024 * 1024 });
}

/** Expected package path inside a freshly extracted standalone worker home. */
export function isolatedPackageRoot(box: ReturnType<typeof transcriptFixture>): string {
 if (!LAUNCHER_CARRIES_THE_PACKAGE) return PACKAGE_ROOT;
 const data = path.join(box.root, "package-query");
 const host = packageUnderTest({ ...process.env, XDG_DATA_HOME: data });
 return path.join("/home/worker/.local/share", path.relative(data, host));
}
