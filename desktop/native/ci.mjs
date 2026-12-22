// Bootstrap for disposable GitHub-hosted desktop runners. Never import user
// profiles, persist caches or pass the Actions environment on to Sepia.
import { failure } from "./phases.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, openSync, readSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { zstdDecompressSync } from "node:zlib";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const windows = process.platform === "win32";
// Official Go archive checksums from https://go.dev/dl/ for Go 1.26.0.
// Use an explicit download to avoid actions/setup-go's full 'go env' log.
const go = {
    "darwin-arm64": ["darwin-arm64.tar.gz", "b1640525dfe68f066d56f200bef7bf4dce955a1a893bd061de6754c211431023"],
    "darwin-x64": ["darwin-amd64.tar.gz", "1ca28b7703cbea05a65b2a1d92d6b308610ef92f8824578a0874f2e60c9d5a22"],
    "win32-x64": ["windows-amd64.zip", "9bbe0fc64236b2b51f6255c05c4232532b8ecc0e6d2e00950bd3021d8a4d07d4"]
};

export function checkTarget(target, platform, arch, runnerOS, runnerArch, hardware) {
    if (!Object.hasOwn(go, target) || target !== platform + "-" + arch ||
        runnerOS !== (platform === "win32" ? "Windows" : "macOS") ||
        runnerArch !== arch.toUpperCase() || hardware !== arch) {
        throw new Error("Wrong runner, CPU or Node architecture");
    }
}

export function macHardware(brand) {
    if (/^Apple /.test(brand)) return "arm64";
    if (/^Intel/.test(brand)) return "x64";
    throw new Error("Unrecognized Mac hardware");
}

// Require the x64 PE machine type and PE32+ optional header. Check the
// installer before executing it, then each installed executable.
export function checkWindowsBinary(file) {
    const fd = openSync(file, "r");
    const header = Buffer.alloc(4096);
    try {
        const count = readSync(fd, header, 0, header.length, 0);
        const pe = header.readUInt32LE(60);
        if (count < 64 || header.readUInt16LE(0) !== 0x5a4d || pe < 64 || pe + 26 > count ||
            header.readUInt32LE(pe) !== 0x4550 || header.readUInt16LE(pe + 4) !== 0x8664 ||
            header.readUInt16LE(pe + 24) !== 0x20b) throw new Error("Expected an x64 PE32+ binary");
    } finally { closeSync(fd); }
}

function verify(file, algorithm, expected) {
    if (createHash(algorithm).update(readFileSync(file)).digest("hex") !== expected) {
        throw new Error("Unexpected tool archive or executable");
    }
}

// The pinned .deb is an ar archive with short, space-padded names.
// 7-Zip may descend into the compressed tar and return success without
// writing data.tar.zst. Read this one member without path extraction.
export function nsisData(archive) {
    if (archive.toString("ascii", 0, 8) !== "!<arch>\n") throw new Error("Expected ar archive");
    for (let at = 8; at + 60 <= archive.length;) {
        const name = archive.toString("ascii", at, at + 16).trimEnd();
        const length = archive.toString("ascii", at + 48, at + 58).trimEnd();
        const start = at + 60;
        const end = start + Number(length);
        if (!/^\d+$/.test(length) || end > archive.length ||
            archive.toString("ascii", at + 58, start) !== "\x60\n") throw new Error("Invalid ar member");
        if (name === "data.tar.zst") return archive.subarray(start, end);
        at = end + end % 2;
    }
    throw new Error("Missing NSIS payload");
}

export function checkDispatch(source) {
    if (source.GITHUB_ACTIONS !== "true" || source.RUNNER_ENVIRONMENT !== "github-hosted" ||
        source.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
        source.GITHUB_REF !== "refs/heads/main" || source.GITHUB_REPOSITORY !== "SocialGouv-OpenSource/sepia") {
        throw new Error("Requires a manual run on main on GitHub-hosted machines");
    }
}

let stage = "runner configuration";
function prepare(target) {
    const source = process.env;
    checkDispatch(source);
    if (process.versions.node !== "24.24.0") throw new Error("Requires the pinned Node version");
    const env = { GOTOOLCHAIN: "local", GOENV: "off", GOWORK: "off", GOPROXY: "https://proxy.golang.org",
        GOSUMDB: "sum.golang.org", CGO_ENABLED: "0", GIT_TERMINAL_PROMPT: "0" };
    for (const name of ["HOME", "USER", "LOGNAME", "PATH", "LANG", "TMPDIR", "TMP", "TEMP", "SystemRoot",
        "USERPROFILE", "APPDATA", "LOCALAPPDATA", "ProgramFiles", "PATHEXT", "ComSpec", "SystemDrive", "WINDIR"]) {
        if (source[name]) env[name] = source[name];
    }
    const run = (tool, args, cwd = root) => execFileSync(tool, args, {
        cwd, env, timeout: 660000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    stage = "checkout";
    if (run("git", ["rev-parse", "HEAD"]) !== source.GITHUB_SHA ||
        run("git", ["-c", "core.autocrlf=false", "status", "--porcelain", "--untracked-files=no"])) throw new Error("Unexpected checkout");
    stage = "native architecture";
    const hardware = windows ? run("pwsh.exe", ["-NoProfile", "-NonInteractive", "-Command",
        "[Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()"])
        : macHardware(run("/usr/sbin/sysctl", ["-n", "machdep.cpu.brand_string"]));
    checkTarget(target, process.platform, process.arch, source.RUNNER_OS, source.RUNNER_ARCH, hardware);

    // D: can be ReFS on Windows runners. Install and exercise ACLs, hard
    // links and reparse points on the short, local NTFS profile volume.
    stage = "local test volume";
    const temp = realpathSync.native(mkdtempSync(join(windows ? env.LOCALAPPDATA : tmpdir(), "sp-")));
    if (windows) {
        env.TEMP = env.TMP = temp;
        const fs = run("pwsh.exe", ["-NoProfile", "-NonInteractive", "-Command",
            "[IO.DriveInfo]::new([IO.Path]::GetPathRoot($env:TEMP)).DriveFormat"]);
        if (fs !== "NTFS" || temp.length > 75) throw new Error("Short local NTFS test directory required");
    }
    function fetch(url, name, hash, algorithm = "sha384") {
        const path = join(temp, name);
        run(windows ? "curl.exe" : "/usr/bin/curl", ["-q", "--fail", "--silent", "--location", "--proto", "=https",
            "--proto-redir", "=https", "--retry", "2", "--max-time", "180", "--output", path, url]);
        verify(path, algorithm, hash);
        return path;
    }
    stage = "Go toolchain";
    const [archive, checksum] = go[target];
    const file = fetch("https://go.dev/dl/go1.26.0." + archive, archive, checksum, "sha256");
    stage = "Go extraction";
    run(windows ? join(env.SystemRoot, "System32/tar.exe") : "/usr/bin/tar", ["-xf", file], temp);
    env.GOROOT = join(temp, "go");
    env.PATH = join(env.GOROOT, "bin") + delimiter + env.PATH;

    if (windows) {
        // The upstream ZIP lacks NSIS's amd64 Unicode zlib stub. Use only
        // this matching 3.09 stub from Ubuntu, never run package scripts.
        stage = "NSIS archive";
        const zip = fetch("https://downloads.sourceforge.net/project/nsis/NSIS%203/3.09/nsis-3.09.zip", "nsis.zip",
            "4c8a6b1b428c241d4a6b203dfa59608cd28f665256c1af5772e341b14248ce67c91bd58a92ca0279871cdd2a07815c2a");
        stage = "NSIS amd64 stub";
        const deb = fetch("https://archive.ubuntu.com/ubuntu/pool/universe/n/nsis/nsis-common_3.09-4ubuntu1_all.deb", "nsis.deb",
            "d7fb45b5bb4bcb48485d5c03e40766bd42522ee02124c92763cb6c19e05192cffdb8dac6fddc74a15961ebd1767bddd9");
        stage = "NSIS extraction and stub verification";
        const nsis = join(temp, "nsis-3.09");
        const stub = "zlib-amd64-unicode";
        const extract = (...args) => run(join(env.ProgramFiles, "7-Zip/7z.exe"), [...args, "-y", "-bso0"], temp);
        extract("x", zip);
        stage = "NSIS deb extraction";
        const compressed = nsisData(readFileSync(deb));
        stage = "NSIS zstd";
        // Use the pinned Node runtime instead of depending on 7-Zip's
        // optional Zstandard decoder. The verified tar is 6,512,640 bytes.
        const data = zstdDecompressSync(compressed, { maxOutputLength: 16 * 1024 * 1024 });
        stage = "NSIS tar";
        writeFileSync(join(temp, "data.tar"), data, { flag: "wx" });
        stage = "NSIS stub";
        extract("e", "-ttar", "data.tar", "-r", stub, "-o" + join(nsis, "Stubs"));
        stage = "NSIS stub verification";
        verify(join(nsis, "Stubs", stub), "sha384",
            "95ff84843c64f1abeabdfe6bb3009bd4b899f64d662b90bdcdd9ee88b8f7e551aec7baffa0b1907b6069443230f7cef8");
        env.MAKENSIS = join(nsis, "makensis.exe");
    }
    return env;
}

if (import.meta.main) {
    let env;
    try {
        env = prepare(process.env.SEPIA_TARGET);
    } catch {
        failure(null, stage);
        process.exit(1);
    }
    console.log("PASS native runner and pinned tools", process.env.SEPIA_TARGET);
    execFileSync(process.execPath, ["desktop/native/runner.mjs", "--disposable-host"], {
        cwd: root, env, stdio: "inherit", timeout: 2400000
    });
}
