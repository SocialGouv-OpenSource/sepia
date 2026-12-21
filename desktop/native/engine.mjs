// Runs in bundled Node. The inherited IPC channel carries the ready message.
// No access code is exposed on stdout, the filesystem or the command line.
import { spawn } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
if (!process.connected || typeof process.send !== "function") process.exit(78);
let gui;
let stopping = false;
async function stop() {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), 15000).unref();
    if (gui) {
        try { await gui.close(); process.exit(0); } catch { process.exit(1); }
    }
}
process.on("disconnect", stop);
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
process.on("message", request => {
    if (request === "stop") void stop();
    if (request === "status" && gui && process.connected) process.send({ busy: gui.atWork > 0 });
});

async function guardTree() {
    const guard = spawn(join(root, "bin", "guardian" + (process.platform === "win32" ? ".exe" : "")), [], {
        stdio: ["pipe", "pipe", "ignore"], windowsHide: true, shell: false
    });
    const abort = () => process.exit(78);
    guard.on("error", abort);
    guard.on("exit", abort);
    guard.stdin.on("error", abort);
    await new Promise(resolve => {
        const deadline = setTimeout(abort, 10000);
        guard.stdout.once("data", data => {
            if (data.length !== 1 || data[0] !== 1) abort();
            clearTimeout(deadline);
            resolve();
        });
        guard.stdin.write(Buffer.from([1]));
    });
}

async function start() {
    await guardTree();
    // Reject ambient dependencies from outside the installed package.
    registerHooks({ resolve(name, context, next) {
        const result = next(name, context);
        if (result.url.startsWith("node:")) return result;
        if (result.url.startsWith("file:") && fileURLToPath(result.url).startsWith(root + sep)) return result;
        throw Object.assign(new Error("Outside Sepia"), { code: "ERR_MODULE_NOT_FOUND" });
    } });
    const { sandboxAdmission } = await import("./gui/sandbox.ts");
    sandboxAdmission(process.env);
    const { dataRootOf } = await import("./extensions/shared/data-root.ts");
    const { ensurePrivateFolder, readPrivateFile, writePrivateFile } = await import("./bin/desktop-store.mjs");
    const data = dataRootOf(process.env);
    const agent = join(data, "agent");
    process.env.PI_CODING_AGENT_DIR = agent;
    if (process.platform !== "win32") process.umask(0o077);
    ensurePrivateFolder(data, data);
    ensurePrivateFolder(agent);
    const tmp = join(agent, "tmp");
    ensurePrivateFolder(tmp);
    process.env.TMP = process.env.TEMP = process.env.TMPDIR = tmp;
    for (const name of ["keybindings.json", "settings.json"]) {
        const target = join(agent, name);
        if (readPrivateFile(target, 1 << 20) === undefined) writePrivateFile(target, readFileSync(join(root, "config", name)), false);
    }
    const { desktopAgentArgs } = await import("./extensions/permissions/desktop.ts");
    const { startGui } = await import("./gui/server.ts");
    const launch = args => ({
        program: process.execPath,
        args: [join(root, "bin", "pi"), "-e", root, ...desktopAgentArgs(), ...args]
    });
    gui = await startGui({ launch, packageRoot: root, start: false, cwd: realpathSync.native(process.cwd()) });
    if (stopping || !process.connected) { await gui.close(); process.exit(0); }
    const prefs = join(agent, "desktop.json");
    let settings = {};
    const saved = readPrivateFile(prefs, 4096);
    if (saved) {
        try {
            const { theme, language } = JSON.parse(saved);
            settings = { theme, language };
        } catch { /* Continue with defaults. */ }
    }
    process.on("message", request => {
        if (!request || !Number.isSafeInteger(request.id)) return;
        const { id, field, value } = request;
        let saved = false;
        if ((field === "theme" && ["system", "dark", "light"].includes(value)) ||
            (field === "language" && ["system", "en", "fr"].includes(value))) {
            try {
                const next = { ...settings, [field]: value };
                writePrivateFile(prefs, JSON.stringify(next), true);
                settings = next;
                saved = true;
            } catch { /* Acknowledge failure without echoing any content. */ }
        }
        if (process.connected) process.send({ id, saved });
    });
    process.send({ port: Number(new URL(gui.origin).port), key: gui.key, settings });
}
start().catch(() => process.exit(78));
