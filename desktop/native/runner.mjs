// Disposable, interactive native runners only. No credential lookup or upload.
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
function run(label, cwd, program, args) {
    // Don't forward arbitrary tool output, failed assertion values or provider data.
    console.log("START", label);
    try {
        execFileSync(program, args, { cwd, env: environment, stdio: "ignore", timeout: 1_800_000 });
    } catch { throw new Error("Failed step: " + label); }
    console.log("PASS", label);
}
if (windows) {
    const bytes = execFileSync(process.env.MAKENSIS || "makensis", ["/VERSION"], {
        stdio: ["ignore", "pipe", "ignore"], timeout: 30000
    });
    const version = bytes.toString(bytes[1] === 0 || bytes[0] === 0xff ? "utf16le" : "utf8").trim();
    if (!/^v3\.09(?:-\d+)?$/.test(version)) throw new Error("Use NSIS 3.09");
}
// Produce the package before the tests so that the local file is available
// for diagnosis even if this particular OS fails a qualification step.
run("build " + target, root, process.execPath, ["desktop/native/build.mjs", target]);
for (const project of ["carrier/cmd/desktop-store", "carrier/cmd/desktop-project", "desktop/cmd/guardian"]) {
    run(project, join(root, project), "go", ["test", "-p=1", "-mod=readonly", "-count=1", "."]);
}
const name = windows ? "desktop-store.exe" : "desktop-store";
const temp = realpathSync.native(mkdtempSync(join(tmpdir(), "Sepia-build-")));
const output = join(temp, name);
const helper = join(root, "bin", name);
run("storage test helper", join(root, "carrier/cmd/desktop-store"), "go", ["build", "-mod=readonly", "-buildvcs=false", "-trimpath", "-o", output, "."]);
copyFileSync(output, helper, constants.COPYFILE_EXCL);
try {
    for (const test of ["desktop/native/workflow.test.mjs", "desktop/native/proxy.test.mjs",
        "test/desktop-agent-permissions.test.ts", "test/desktop-folders.test.ts"]) {
        run(test, root, process.execPath, ["--test", "--test-concurrency=1", test]);
    }
} finally {
    unlinkSync(helper);
}
// Only the qualification harness emits fixed milestones. It suppresses all
// application output, including on failure.
execFileSync(process.execPath, ["desktop/native/qualify.mjs", "--disposable-host"],
    { cwd: root, env: environment, stdio: "inherit", timeout: 1_800_000 });
