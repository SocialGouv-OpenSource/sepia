// Disposable, interactive native runners only. There is deliberately no
// workflow trigger, upload, checkout, credential lookup or release action here.
import { execFileSync } from "node:child_process";
import { constants, copyFileSync, mkdtempSync, realpathSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const windows = process.platform === "win32";
if (process.argv[2] !== "--disposable-host" ||
    (windows ? process.arch !== "x64" : process.platform !== "darwin" || !["arm64", "x64"].includes(process.arch))) {
    throw new Error("Requires a disposable native host");
}
const root = fileURLToPath(new URL("../../", import.meta.url));
const target = process.platform + "-" + process.arch;
const environment = { ...process.env, GOTOOLCHAIN: "local", CGO_ENABLED: "0" };
function run(cwd, program, args) {
    execFileSync(program, args, { cwd, env: environment, stdio: "inherit", timeout: 1_800_000 });
}
function node(...args) { run(root, process.execPath, args); }
if (windows) {
    const version = execFileSync(process.env.MAKENSIS || "makensis", ["/VERSION"], { encoding: "utf8" }).trim();
    if (!/^v3\.09(?:-\d+)?$/.test(version)) throw new Error("Use NSIS 3.09");
}
// Produce the package before the tests so that the local file is available
// for diagnosis even if this particular OS fails a qualification step.
node("desktop/native/build.mjs", target);
for (const project of ["carrier/cmd/desktop-store", "carrier/cmd/desktop-project", "desktop/cmd/guardian"]) {
    run(join(root, project), "go", ["test", "-p=1", "-mod=readonly", "-count=1", "."]);
}
const name = windows ? "desktop-store.exe" : "desktop-store";
const temp = realpathSync.native(mkdtempSync(join(tmpdir(), "Sepia-build-")));
const output = join(temp, name);
const helper = join(root, "bin", name);
run(join(root, "carrier/cmd/desktop-store"), "go", ["build", "-mod=readonly", "-buildvcs=false", "-trimpath", "-o", output, "."]);
copyFileSync(output, helper, constants.COPYFILE_EXCL);
try {
    node("--test", "--test-concurrency=1", "desktop/native/proxy.test.mjs",
        "test/desktop-agent-permissions.test.ts", "test/desktop-folders.test.ts");
} finally {
    unlinkSync(helper);
}
node("desktop/native/qualify.mjs", "--disposable-host");
