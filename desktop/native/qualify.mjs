// On a disposable native host with a fresh interactive user. Never on a
// developer's profile. An existing installation or profile stops the test.
import { phase, stages } from "./phases.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { userInfo, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dataRootOf } from "../../extensions/shared/data-root.ts";
import { manifest } from "./host.mjs";
import { checkWindowsBinary } from "./ci.mjs";

const windows = process.platform === "win32";
if (windows ? process.arch !== "x64" : process.platform !== "darwin" || !["arm64", "x64"].includes(process.arch)) {
    throw new Error("Run on native macOS or Windows");
}
const root = fileURLToPath(new URL("../../", import.meta.url));
phase("fresh-profile");
const home = userInfo().homedir;
const appData = windows ? process.env.APPDATA : join(home, "Library/Application Support");
const local = windows ? process.env.LOCALAPPDATA : undefined;
const data = dataRootOf({ HOME: home, LOCALAPPDATA: local });
const profile = join(appData, "fr.socialgouv.sepia.ui");
if (process.argv[2] !== "--disposable-host" || [data, profile, ...(windows ? [
    join(local, "Programs/Sepia"), join(appData, "Microsoft/Windows/Start Menu/Programs/Sepia.lnk")
] : ["/Applications/Sepia.app"])].some(p => existsSync(p))) {
    throw new Error("Use a fresh disposable interactive account");
}
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "Sepia été ")));
const name = windows ? "Sepia-Windows-x64.exe" : "Sepia-macOS-" + process.arch + ".dmg";
const file = resolve(process.argv[3] || join(root, ".scratch/desktop"), name);
phase("package-identity");
const digest = createHash("sha384").update(readFileSync(file)).digest("hex");
if (readFileSync(file + ".sha384", "utf8").trim() !== digest + "  " + name) throw new Error("Package mismatch");
console.log("PASS SHA-384", name, digest);
function run(command, args, timeout = 240000) {
    // Capture no program output. Only fixed test milestones leave this runner.
    try { execFileSync(command, args, { stdio: "ignore", cwd: root, timeout }); }
    catch (error) {
        if (args[0] === "desktop/native/smoke.mjs" && stages[error.status - 40]) phase(stages[error.status - 40]);
        if (command === "/usr/bin/swift") {
            const step = ["window-launch", "window-show", "window-observer", "window-quit", "child-cleanup"][error.status - 11];
            if (step) phase(step);
        }
        throw new Error("Step failed: " + command.split(/[\\/]/).at(-1));
    }
}
const witness = join(dir, "témoin.txt");
let app, resources;
if (windows) {
    checkWindowsBinary(file);
    phase("nsis-install");
    writeFileSync(witness, "Sepia", { flag: "wx" });
    app = join(dir, "Sepia");
    // NSIS /D must be the final parameter, with no quotes even for spaces.
    run("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", join(root, "desktop/native/windows.ps1"), "Install", app, file]);
    resources = join(app, "resources");
} else {
    phase("dmg-mount");
    const mount = join(dir, "Volume");
    app = join(dir, "Sepia.app");
    run("/usr/bin/hdiutil", ["verify", file]);
    run("/usr/bin/hdiutil", ["attach", "-readonly", "-nobrowse", "-mountpoint", mount, file]);
    phase("dmg-copy");
    try { run("/usr/bin/ditto", [join(mount, "Sepia.app"), app]); }
    finally { run("/usr/bin/hdiutil", ["detach", mount]); }
    phase("verify-signature");
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
    resources = join(app, "Contents/Resources");
}
phase("architecture");
const executables = [windows ? join(app, "Sepia.exe") : join(app, "Contents/MacOS/Electron"),
    ...["node", "pkg/bin/desktop-store", "pkg/bin/desktop-project", "pkg/bin/guardian"]
        .map(binary => join(resources, "engine", binary + (windows ? ".exe" : "")))];
for (const path of executables) {
    if (windows) checkWindowsBinary(path);
    else {
        const arch = execFileSync("/usr/bin/lipo", ["-archs", path], { encoding: "utf8" }).trim();
        if (arch !== (process.arch === "x64" ? "x86_64" : "arm64")) throw new Error("Wrong installed architecture");
    }
}
console.log("PASS architecture of window, Node and three native helpers");
phase("installed-sources");
for (const [source, installed] of [
    ...["main.mjs", "preload.cjs", "host.mjs", "proxy.mjs"].map(name => ["native/" + name, "app/" + name]),
    ["internal/proxy/routes.json", "app/routes.json"], ["native/engine.mjs", "engine/pkg/engine.mjs"]
]) {
    if (!readFileSync(join(root, "desktop", source)).equals(readFileSync(join(resources, installed)))) {
        throw new Error("Installed application differs from checkout");
    }
}
phase("installed-manifest");
if (manifest(join(resources, "engine")) !== readFileSync(join(resources, "app/engine.json"), "utf8")) {
    throw new Error("Installed files differ");
}
console.log("PASS install, engine manifest and path with accents", name);
phase("guardian");
run(process.execPath, ["desktop/native/guardian-smoke.mjs", resources]);
console.log("PASS isolated worker shutdown on supervisor loss");
phase("project-tools");
const bin = join(resources, "engine/pkg/bin");
run(join(resources, "engine", windows ? "node.exe" : "node"),
    ["carrier/cmd/desktop-project/smoke.mjs", join(resources, "engine/pkg")]);
console.log("PASS installed project tools and target checks");
phase("private-storage");
run(process.execPath, ["carrier/cmd/desktop-store/smoke.mjs", bin]);
console.log("PASS private storage, writer conflict and independent locks");
phase("agent-sessions");
run(process.execPath, ["desktop/native/smoke.mjs", resources]);
console.log("PASS local provider, parallel sessions, model selection, reopen and shutdown");
for (let i = 0; i < 2; i++) {
    phase(i === 0 ? "window-start" : "window-reopen");
    console.log("START window", i + 1);
    if (windows) run("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", join(root, "desktop/native/windows.ps1"), "Launch", app]);
    else run("/usr/bin/swift", ["desktop/native/window.swift", app]);
    phase("profile");
    if (!existsSync(join(data, "agent/settings.json")) || !existsSync(profile)) throw new Error("Missing profile");
    console.log("PASS window, authenticated renderer, close and child cleanup", i + 1);
}
if (windows) {
    phase("uninstall");
    run("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", join(root, "desktop/native/windows.ps1"), "Uninstall", app]);
    if (existsSync(app) || !existsSync(join(data, "agent/settings.json")) || !existsSync(profile) ||
        readFileSync(witness, "utf8") !== "Sepia") throw new Error("Uninstall failure");
    console.log("PASS uninstall keeps profile and adjacent file");
}
