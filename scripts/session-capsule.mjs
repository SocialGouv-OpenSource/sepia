/** Synthetic session E2E input, never a product startup path or credential reader. */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const STARTUP_FILES = ["bin/session-patches.json", "bin/session-patch.mjs"];
const REFUSED = "Session test capsule is stale or unreadable; rebuild with task test:session-capsule BWRAP=<static-bwrap> CAPSULE_DIR=<new-directory>";

/** Read only fixed public code members; never extract the capsule or echo tar errors.
 * This catches stale startup adapters, not freshness of the entire runtime.
 * Native admission still validates the complete archive against its own receipt. */
export function assertSessionCapsuleCurrent(archive, root = ROOT) {
 for (const name of STARTUP_FILES) {
  const member = spawnSync("tar", ["-xOf", resolve(archive), "--", "opt/sepia/pkg/" + name], {
   timeout: 10_000, maxBuffer: 128 * 1024, env: { PATH: process.env.PATH, LC_ALL: "C" },
  });
  if (member.error || member.status !== 0 || !member.stdout.equals(readFileSync(join(root, name)))) throw new Error(REFUSED);
 }
}

/** Inputs are build-owned payloads. A new output directory prevents reuse/overwrite. */
export function buildSessionCapsule(payload, launcher, output, root = ROOT) {
 for (const name of STARTUP_FILES) {
  if (!readFileSync(join(payload, "pkg", name)).equals(readFileSync(join(root, name)))) throw new Error(REFUSED);
 }
 mkdirSync(output);
 const tree = join(output, "tree");
 cpSync(payload, tree, { recursive: true, dereference: false, errorOnExist: true, force: false });
 mkdirSync(join(tree, "pkg/fixtures"), { recursive: true });
 for (const name of ["broker-provider.ts", "runtime-launch.ts"]) {
  const body = readFileSync(join(root, "test/fixtures", name), "utf8");
  writeFileSync(join(tree, "pkg/fixtures", name), name === "broker-provider.ts" ? body.replaceAll('"/model.sock"', '"/run/model.sock"') : body, { flag: "wx" });
 }
 const packer = resolve(output, "runtime-pack"), archive = resolve(output, "session-runtime.tar");
 const built = spawnSync("go", ["build", "-C", join(root, "carrier"), "-o", packer, "./cmd/runtime-pack"], {
  stdio: "inherit", timeout: 120_000, env: { ...process.env, CGO_ENABLED: "0", GOPROXY: "off", GOTOOLCHAIN: "local", GOENV: "off" },
 });
 if (built.status !== 0) throw new Error("Session test runtime packer build failed");
 const packed = spawnSync(packer, [resolve(tree), resolve(launcher), archive, "/bin/bash", "/usr/bin/git", "/usr/bin/env"], { stdio: "inherit", timeout: 120_000 });
 if (packed.status !== 0) throw new Error("Session test runtime packing failed");
 assertSessionCapsuleCurrent(archive, root);
 return archive;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
 const [payload, launcher, output] = process.argv.slice(2);
 if (!payload || !launcher || !output || process.argv.length !== 5) {
  process.stderr.write("usage: session-capsule.mjs <payload-tree> <static-bwrap> <new-output-directory>\n");
  process.exitCode = 2;
 } else buildSessionCapsule(payload, launcher, output);
}
