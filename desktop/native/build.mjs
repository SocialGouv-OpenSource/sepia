// Run from the checkout after npm ci in the checkout and in desktop/native.
// No signing identity, repository credentials or publishing step.
import { phase } from "./phases.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { flipFuses, FuseState, FuseV1Options as options, FuseVersion, getCurrentFuseWire } from "@electron/fuses";
import { CARRIED, NOT_CARRIED, dependencyClosure } from "../../scripts/payload.mjs";
import { manifest } from "./host.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const target = process.argv[2] ?? (process.platform + "-" + process.arch);
// Upstream SHA-256 from the exact published SHASUMS256.txt for each archive.
// SHA-384 for our own manifest and checksums, independently of upstream.
const inputs = {
    "win32-x64": ["995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3", "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"],
    "darwin-arm64": ["4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e", "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14"],
    "darwin-x64": ["5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f", "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272"],
    "linux-x64": ["fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3", "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17"]
};
if (!Object.hasOwn(inputs, target)) throw new Error("Unsupported platform");
const [os, arch] = target.split("-");
const windows = os === "win32", mac = os === "darwin";
const suffix = windows ? ".exe" : "";
const node = "24.24.0", electron = "45.8.2";
const version = JSON.parse(readFileSync(join(root, "package.json"))).version;
const goenv = { ...process.env, CGO_ENABLED: "0", GOOS: windows ? "windows" : os,
    GOARCH: arch === "x64" ? "amd64" : arch, GOTOOLCHAIN: "local" };
const cache = join(root, ".scratch/native-cache");
const artifacts = join(root, ".scratch/desktop");
mkdirSync(cache, { recursive: true });
mkdirSync(artifacts, { recursive: true });
const staging = mkdtempSync(join(artifacts, target + "-"));
const run = (tool, args, cwd = staging, env = process.env) => execFileSync(tool, args, {
    cwd, env, windowsHide: true, stdio: ["ignore", "inherit", "inherit"]
});
phase("tool-versions");
const toolVersion = execFileSync("go", ["env", "GOVERSION"], { env: goenv, cwd: root, encoding: "utf8" }).trim();
if (toolVersion !== "go1.26.0" || process.versions.node !== node) throw new Error("Use Go 1.26.0 and Node " + node);
function digest(path, algorithm = "sha384") {
    return createHash(algorithm).update(readFileSync(path)).digest("hex");
}
function obtain(url, hash) {
    const file = join(cache, basename(url));
    if (!existsSync(file)) {
        const temporary = join(staging, basename(file) + ".part");
        run("curl" + (process.platform === "win32" ? ".exe" : ""),
            ["-q", "--fail", "--silent", "--show-error", "--location", "--proto", "=https", "--proto-redir", "=https",
                "--max-time", "600", "--retry", "2", "--output", temporary, url]);
        if (digest(temporary, "sha256") !== hash) throw new Error("Distribution checksum mismatch");
        renameSync(temporary, file);
    }
    if (!lstatSync(file).isFile() || digest(file, "sha256") !== hash) throw new Error("Invalid distribution cache");
    return file;
}
function copy(file, to) {
    if (!lstatSync(file).isFile()) throw new Error("Expected an ordinary file");
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(file, to);
}
function payload(pkg) {
    // Reuse the standalone dependency closure. Only versioned files, never a
    // recursive copy of the user's checkout, caches, local .env files, etc.
    const tracked = execFileSync("git", ["ls-files", "-z", "--", ...CARRIED], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
    for (const name of CARRIED) if (!tracked.some(path => path === name || path.startsWith(name + "/"))) throw new Error("Missing packaged source " + name);
    for (const path of tracked) {
        if (!NOT_CARRIED.includes(path)) copy(join(root, path), join(pkg, path));
    }
    copy(join(root, "LICENSE"), join(pkg, "LICENSE"));
    phase("dependencies");
    for (const [slot, from] of dependencyClosure(root)) {
        if (!from.startsWith(join(root, "node_modules") + sep)) throw new Error("External dependency");
        cpSync(from, join(pkg, slot), { recursive: true, filter: source => source !== join(from, "node_modules") });
    }
    copy(join(here, "engine.mjs"), join(pkg, "engine.mjs"));
    phase("go-binaries");
    for (const path of ["carrier/cmd/desktop-store", "carrier/cmd/desktop-project", "desktop/cmd/guardian"]) {
        const output = join(pkg, "bin", basename(path) + suffix);
        run("go", ["build", "-mod=readonly", "-buildvcs=false", "-trimpath", "-ldflags=-s -w", "-o", output, "."], join(root, path), goenv);
    }
}
function unpack(file, where, names = []) {
    mkdirSync(where, { recursive: true });
    if (process.platform === "win32") run(join(process.env.SystemRoot, "System32/tar.exe"), ["-xf", file, ...names], where);
    else if (file.endsWith(".zip")) run("unzip", ["-q", file, ...names], where);
    else run("tar", ["-xf", file, ...names], where);
}
function finish(path) {
    const out = join(artifacts, basename(path));
    phase("digest");
    const hash = digest(path);
    renameSync(path, out);
    writeFileSync(out + ".sha384", hash + "  " + basename(path) + "\n");
    console.log("Created", relative(root, out));
}

// Optional Linux x86_64 builder. Isolate both tools from user configuration,
// keychains and publishing credentials. Always check distributions AND binaries.
function crossTools() {
    const env = { HOME: join(staging, "tool-home"), PATH: "/usr/bin:/bin", GOMAXPROCS: "1" };
    mkdirSync(env.HOME);
    const tools = join(staging, "tools");
    mkdirSync(tools);
    for (const [name, url, sha256, member, sha384] of [
        ["rcodesign", "https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/0.29.0/apple-codesign-0.29.0-x86_64-unknown-linux-musl.tar.gz",
            "dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002", "apple-codesign-0.29.0-x86_64-unknown-linux-musl/rcodesign",
            "cf7a46af57553c1c746715d4c4b0f5293d64ff5c60b24a580113ed65e4eafe2b6c0c82022e54ebca08dc105f702ed70a"],
        ["zapp", "https://github.com/ironpark/zapp/releases/download/v1.7.1/zapp_Linux_x86_64.tar.gz",
            "7ddd2945ed0ad6ac7822796a516daa3df8b4b76fdfa3dc1ad17d7f610796d7ef", "zapp",
            "53797b36e1a8854ff8bf1e964ffd35109a8b7baaccac569cb327c88a8ee1dcc49dfb9fb1b6c60d0e043885ac4bdd2d0a"]
    ]) {
        const archive = obtain(url, sha256);
        run("tar", ["-xzf", archive, "--strip-components=" + (member.split("/").length - 1), member], tools, env);
        if (digest(join(tools, name)) !== sha384) throw new Error("Unrecognized packaging tool");
    }
    const sign = (path, ...args) => run(join(tools, "rcodesign"),
        ["-C", "/dev/null", "sign", "--timestamp-url", "none", ...args, path], staging, env);
    return {
        sign,
        image(path) {
            run(join(tools, "zapp"), ["dmg", "--no-config", "--no-sign", "--no-notarize",
                "--title", "Sepia", "--app", bundle, "--fs", "hfsplus", "--format", "udzo", "--out", path], staging, env);
            run("7z", ["t", "-bso0", "-mmt=1", path], staging, env);
        }
    };
}

const runtimeName = "node-v" + node + "-" + target.replace("win32", "win");
phase("node-archive");
const nodeFile = obtain("https://nodejs.org/dist/v" + node + "/" + runtimeName + (windows ? ".zip" : mac ? ".tar.gz" : ".tar.xz"), inputs[target][1]);
const nodePath = windows ? "node.exe" : "bin/node";
phase("node-unpack");
unpack(nodeFile, staging, [runtimeName + "/" + nodePath, runtimeName + "/LICENSE"]);
const nativeMac = mac && process.platform === "darwin";
const cross = mac && process.platform === "linux" && process.arch === "x64" && process.argv[3] === "--cross-dmg" ? crossTools() : null;
const engineOnly = mac && !nativeMac && !cross || os === "linux" && process.argv[3] === "--engine";
const dir = join(staging, "Sepia");
const bundle = join(dir, "Sepia.app");
const resources = nativeMac || cross ? join(bundle, "Contents/Resources") : join(dir, "resources");
const engine = join(resources, "engine");
const pkg = join(engine, "pkg");
const app = join(resources, "app");
const helpers = [];

function plist(file, fields) {
    if (cross) {
        run("/usr/bin/python3", ["-I", "-c", [
            "import json,plistlib,sys,pathlib",
            "p=pathlib.Path(sys.argv[1])",
            "data=plistlib.loads(p.read_bytes())",
            "data.update(json.loads(sys.argv[2]))",
            "p.write_bytes(plistlib.dumps(data))"
        ].join("\n"), file, JSON.stringify(fields)]);
    } else for (const [field, value] of Object.entries(fields)) {
        const insert = field === "CFBundleExecutable";
        run("/usr/bin/plutil", [insert ? "-insert" : "-replace", field, "-string", value, file]);
    }
}

if (!engineOnly) {
    phase("electron-archive");
    const distribution = obtain("https://github.com/electron/electron/releases/download/v" + electron +
        "/electron-v" + electron + "-" + target + ".zip", inputs[target][0]);
    phase("electron-unpack");
    unpack(distribution, dir);
    if (mac) {
        phase("bundle-layout");
        renameSync(join(dir, "Electron.app"), bundle);
        for (const name of ["LICENSE", "LICENSES.chromium.html"]) copy(join(dir, name), join(resources, name));
        plist(join(bundle, "Contents/Info.plist"), { CFBundleName: "Sepia", CFBundleDisplayName: "Sepia",
            CFBundleIdentifier: "fr.socialgouv.sepia", CFBundleVersion: version, CFBundleShortVersionString: version });
        // Electron infers helper executable names. Make them explicit so all
        // nested code is included in the outer resource seal on both hosts.
        const frameworks = join(bundle, "Contents/Frameworks");
        for (const name of readdirSync(frameworks).filter(n => n.endsWith(".app")).sort()) {
            const helper = join(frameworks, name);
            const executable = basename(name, ".app");
            if (!lstatSync(join(helper, "Contents/MacOS", executable)).isFile()) throw new Error("Missing helper");
            plist(join(helper, "Contents/Info.plist"), { CFBundleExecutable: executable,
                CFBundleIdentifier: "fr.socialgouv.sepia." + executable.toLowerCase().replace(/[^a-z]/g, "") });
            helpers.push(helper);
        }
        if (helpers.length !== 4) throw new Error("Unexpected Electron helper set");
    } else renameSync(join(dir, "electron" + suffix), join(dir, "Sepia" + suffix));
    unlinkSync(join(resources, "default_app.asar"));
    const binary = mac ? bundle : join(dir, "Sepia" + suffix);
    const disable = [options.RunAsNode, options.EnableNodeOptionsEnvironmentVariable, options.EnableNodeCliInspectArguments,
        options.GrantFileProtocolExtraPrivileges];
    phase("electron-fuses");
    await flipFuses(binary, { version: FuseVersion.V1, ...Object.fromEntries(disable.map(n => [n, false])) });
    const wire = await getCurrentFuseWire(binary);
    if (disable.some(n => wire[n] !== FuseState.DISABLE)) throw new Error("Missing Electron restriction");
}

console.log("Staging", target, relative(root, staging));
phase("source-inventory");
payload(pkg);
phase("engine-layout");
copy(join(staging, runtimeName, nodePath), join(engine, "node" + suffix));
copy(join(staging, runtimeName, "LICENSE"), join(engine, "LICENSE-Node"));
if (!windows) chmodSync(join(engine, "node"), 0o755);
for (const name of ["host.mjs", "main.mjs", "preload.cjs", "proxy.mjs"]) copy(join(here, name), join(app, name));
copy(join(here, "../internal/proxy/routes.json"), join(app, "routes.json"));
writeFileSync(join(app, "package.json"), JSON.stringify({ name: "sepia-desktop", productName: "Sepia", version, type: "module", main: "main.mjs" }));


phase("sign-engine");
if (nativeMac || cross) {
    // Local ad hoc signatures only. Do not select any certificate, identity
    // or notary credentials from a developer's keychain.
    for (const file of ["node", "pkg/bin/desktop-store", "pkg/bin/desktop-project", "pkg/bin/guardian"]) {
        if (cross) cross.sign(join(engine, file));
        else run("/usr/bin/codesign", ["--force", "--sign", "-", "--timestamp=none", join(engine, file)]);
    }
}
phase("engine-manifest");
writeFileSync(join(app, "engine.json"), manifest(engine));

if (engineOnly && mac) {
    // This is explicitly an engine test kit, never renamed to a disk image.
    const name = "Sepia-engine-macOS-" + arch + ".tar.gz";
    run("tar", ["-czf", join(staging, name), "-C", dir, "resources"]);
    finish(join(staging, name));
} else if (cross) {
    cross.sign(bundle, "--exclude", "Contents/Resources/**");
    const seal = readFileSync(join(bundle, "Contents/_CodeSignature/CodeResources"), "utf8");
    if (!helpers.every(dir => seal.includes("Frameworks/" + basename(dir)))) throw new Error("Unsealed Electron helper");
    if (manifest(engine) !== readFileSync(join(app, "engine.json"), "utf8")) throw new Error("Engine changed when signing");
    const dmg = join(staging, "Sepia-macOS-" + arch + ".dmg");
    cross.image(dmg);
    finish(dmg);
} else if (nativeMac) {
    // Sign from the leaves up. The pinned Electron archives include
    // unsigned frameworks as well as helpers outside the main framework.
    const frameworks = join(bundle, "Contents/Frameworks");
    phase("sign-frameworks");
    const sign = path => run("/usr/bin/codesign", ["--force", "--sign", "-", "--timestamp=none", path]);
    const libraries = join(frameworks, "Electron Framework.framework/Versions/A");
    for (const file of ["Libraries/libffmpeg.dylib", "Libraries/libvk_swiftshader.dylib",
        "Helpers/app_shim_loader", "Helpers/chrome_crashpad_handler"]) sign(join(libraries, file));
    sign(join(frameworks, "Squirrel.framework/Versions/A/Resources/ShipIt"));
    for (const name of ["Mantle", "ReactiveObjC", "Squirrel", "Electron Framework"]) {
        sign(join(frameworks, name + ".framework"));
    }
    phase("sign-app");
    for (const helper of helpers) sign(helper);
    sign(bundle);
    phase("verify-signature");
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]);
    const image = join(staging, "Image");
    mkdirSync(image);
    renameSync(bundle, join(image, "Sepia.app"));
    symlinkSync("/Applications", join(image, "Applications"));
    const dmg = join(staging, "Sepia-macOS-" + arch + ".dmg");
    phase("dmg-create");
    run("hdiutil", ["create", "-volname", "Sepia", "-srcfolder", image, "-format", "UDZO", "-fs", "HFS+", dmg]);
    phase("dmg-verify");
    run("hdiutil", ["verify", dmg]);
    finish(dmg);
} else if (windows) {
    // Explicit uninstall entries. No recursive deletion of user files.
    const remove = [];
    function inventory(where) {
        for (const name of readdirSync(where).sort()) {
            if (/["$\r\n]/.test(name)) throw new Error("Unsupported installer name");
            const path = join(where, name);
            const directory = lstatSync(path).isDirectory();
            if (directory) inventory(path);
            remove.push((directory ? "RMDir" : "Delete") + ' "$INSTDIR\\' + relative(dir, path).split(sep).join("\\") + '"');
        }
    }
    phase("nsis-inventory");
    inventory(dir);
    writeFileSync(join(staging, "uninstall.nsh"), "\ufeff" + remove.join("\r\n"));
    copy(join(here, "windows.nsi"), join(staging, "windows.nsi"));
    phase("nsis-compile");
    run(process.env.MAKENSIS || "makensis", [process.platform === "win32" ? "/V2" : "-V2", "windows.nsi"]);
    finish(join(staging, "Sepia-Windows-x64.exe"));
} else {
    console.log("Linux test layout only. The Linux package remains Wails.");
}
