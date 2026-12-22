// Portable regression tests. No GitHub token, host install or provider needed.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { checkDispatch, checkTarget, checkWindowsBinary, macHardware, nsisData } from "./ci.mjs";
import { engineEnvironment, launchEngine } from "./host.mjs";

const source = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const native = parse(source(".github/workflows/desktop-native.yml"));
const manual = parse(source(".github/workflows/desktop-qualification.yml"));
const job = native.jobs.native;

test("manual dispatch on main, no write permissions, credentials, caches or artifact uploads", () => {
    assert.deepEqual(manual.on, { workflow_dispatch: null });
    assert.deepEqual(native.on, { workflow_call: null });
    for (const workflow of [manual, native]) {
        assert.deepEqual(workflow.permissions, { contents: "read" });
        assert.doesNotMatch(JSON.stringify(workflow), /secrets|github\.token|upload-artifact|actions\/cache|gh release|git push|continue-on-error/i);
    }
    assert.deepEqual(Object.keys(manual.jobs), ["guard", "qualify"]);
    assert.deepEqual(manual.jobs.qualify, { needs: "guard", uses: "./.github/workflows/desktop-native.yml" });
    assert.deepEqual(manual.jobs.guard.permissions, {});
    assert.match(manual.jobs.guard.steps[0].run, /refs\/heads\/main/);
    assert.deepEqual(Object.keys(native.jobs), ["native"]);
    assert.match(job.if, /github\.event_name == 'workflow_dispatch'/);
    assert.match(job.if, /github\.ref == 'refs\/heads\/main'/);
    assert.match(job.if, /github\.repository == 'SocialGouv-OpenSource\/sepia'/);
    assert.equal(job.permissions, undefined);
    const actions = job.steps.filter(step => step.uses);
    assert.equal(actions.length, 2);
    assert.match(actions[0].uses, /^actions\/checkout@[0-9a-f]{40}$/);
    assert.equal(actions[0].with["persist-credentials"], false);
    assert.equal(actions[0].with.ref, "$" + "{{ github.sha }}");
    assert.match(actions[1].uses, /^actions\/setup-node@[0-9a-f]{40}$/);
    assert.equal(actions[1].with["node-version"], "24.24.0");
    assert.equal(actions[1].with["package-manager-cache"], false);
    assert.equal(job.steps[0].run, 'test "$RUNNER_ENVIRONMENT" = github-hosted');
    assert.deepEqual(job.steps.filter(step => step.run).map(step => step.run.trim()), [
        'test "$RUNNER_ENVIRONMENT" = github-hosted',
        "npm ci --ignore-scripts --no-audit --no-fund --loglevel=error\n" +
        "npm ci --prefix desktop/native --ignore-scripts --no-audit --no-fund --loglevel=error",
        "node desktop/native/ci.mjs"
    ]);
});

test("extract only the NSIS payload, accounting for odd-length ar members", () => {
    const member = (name, body) => name.padEnd(16) + " ".repeat(32) + String(body.length).padEnd(10) +
        "\x60\n" + body + (body.length % 2 ? "\n" : "");
    const control = "!<arch>\n" + member("control.tar.zst", "odd");
    const archive = Buffer.from(control + member("data.tar.zst", "payload"));
    assert.equal(nsisData(archive).toString(), "payload");
    assert.throws(() => nsisData(Buffer.from(control)));
    assert.throws(() => nsisData(archive.subarray(0, -2)));
    assert.throws(() => nsisData(archive.subarray(1)));
});

test("reject implicit events, forks, alternative refs and persistent hosts before setup", () => {
    const source = {
        GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted", GITHUB_EVENT_NAME: "workflow_dispatch",
        GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: "SocialGouv-OpenSource/sepia"
    };
    checkDispatch(source);
    for (const invalid of [{ GITHUB_ACTIONS: undefined }, { RUNNER_ENVIRONMENT: "self-hosted" },
        { GITHUB_EVENT_NAME: "push" }, { GITHUB_EVENT_NAME: "pull_request_target" },
        { GITHUB_REF: "refs/tags/main" }, { GITHUB_REPOSITORY: "fork/sepia" }]) {
        assert.throws(() => checkDispatch({ ...source, ...invalid }));
    }
});

test("three independent native jobs, never Rosetta, cross-target Node or self-hosted", () => {
    assert.equal(job.strategy["fail-fast"], false);
    assert.equal(job["runs-on"], "$" + "{{ matrix.image }}");
    assert.deepEqual(job.strategy.matrix, { include: [
        { target: "darwin-arm64", image: "macos-26" },
        { target: "darwin-x64", image: "macos-26-intel" },
        { target: "win32-x64", image: "windows-2025" }
    ] });
    const arm = macHardware("Apple M1");
    const intel = macHardware("Intel(R) Core(TM)");
    assert.throws(() => macHardware("unknown"));
    checkTarget("darwin-arm64", "darwin", "arm64", "macOS", "ARM64", arm);
    checkTarget("darwin-x64", "darwin", "x64", "macOS", "X64", intel);
    checkTarget("win32-x64", "win32", "x64", "Windows", "X64", "x64");
    assert.throws(() => checkTarget("darwin-x64", "darwin", "x64", "macOS", "X64", arm));
    assert.throws(() => checkTarget("darwin-arm64", "darwin", "x64", "macOS", "ARM64", arm));
    assert.throws(() => checkTarget("win32-x64", "win32", "x64", "Windows", "X64", arm));
    assert.throws(() => checkTarget("linux-x64", "linux", "x64", "Linux", "X64", "x64"));
});

function directory(t) {
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "Sepia été ")));
    t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
    return dir;
}

test("Windows package must use an x64 PE32+ header", t => {
    const exe = join(directory(t), "binary.exe");
    const header = Buffer.alloc(512);
    header.write("MZ");
    header.writeUInt32LE(128, 60);
    header.write("PE", 128);
    header.writeUInt16LE(0x8664, 132);
    header.writeUInt16LE(0x20b, 152);
    writeFileSync(exe, header);
    checkWindowsBinary(exe);
    for (const [offset, value] of [[0, 0], [60, 500], [128, 0], [132, 0x14c], [152, 0x10b]]) {
        const bad = Buffer.from(header);
        bad.writeUInt16LE(value, offset);
        writeFileSync(exe, bad);
        assert.throws(() => checkWindowsBinary(exe));
    }
});

test("standalone Node starts and stops over IPC with Electron RunAsNode disabled", { timeout: 15000 }, async t => {
    const home = directory(t);
    const entry = join(home, "moteur à tester.mjs");
    writeFileSync(entry, [
        "if (!process.connected || process.env.NODE_OPTIONS || process.env.ELECTRON_RUN_AS_NODE) process.exit(1);",
        "process.once('message', msg => process.exit(msg === 'stop' ? 0 : 1));",
        "process.send('ready');"
    ].join("\n"));
    const env = engineEnvironment({ SystemRoot: process.env.SystemRoot, NODE_OPTIONS: "bad", ELECTRON_RUN_AS_NODE: "1" }, home);
    const child = launchEngine(process.execPath, entry, env, home);
    t.after(() => { if (child.exitCode === null && !child.signalCode) child.kill(); });
    const exited = once(child, "exit");
    assert.equal((await Promise.race([once(child, "message"), exited]))[0], "ready");
    child.send("stop");
    assert.deepEqual(await exited, [0, null]);
    assert.doesNotMatch(source("desktop/native/host.mjs"), /\bfork\s*\(/);
    assert.match(source("desktop/native/build.mjs"), /disable = \[options\.RunAsNode/);
});
