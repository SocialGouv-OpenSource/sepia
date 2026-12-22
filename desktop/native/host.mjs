// Supervisor for the installed desktop. Only the engine receives provider data.
// Pass no shell hooks, loader, proxy or Node options from the launcher.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { userInfo } from "node:os";

export function engineEnvironment(source, home) {
    const env = { HOME: home, JITI_FS_CACHE: "0", NODE_DISABLE_COMPILE_CACHE: "1", PI_OFFLINE: "1" };
    for (const name of ["SystemRoot", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "LANG", "LC_ALL",
        "SEPIA_SANDBOX", "SEPIA_LANGUAGE", "NODE_USE_SYSTEM_CA"]) {
        if (source[name] !== undefined) env[name] = source[name];
    }
    env.PATH = process.platform === "win32" ? join(env.SystemRoot, "System32") : "/usr/bin:/bin";
    return env;
}

// Every installed file, including the native executables and dependency closure.
// The manifest lives with the desktop, outside the engine tree.
export function manifest(root) {
    const entries = {};
    function add(dir, prefix) {
        for (const name of readdirSync(dir).sort()) {
            const path = join(dir, name);
            const stat = lstatSync(path);
            if (stat.isDirectory()) add(path, prefix + name + "/");
            else if (stat.isFile() && stat.nlink === 1) {
                entries[prefix + name] = createHash("sha384").update(readFileSync(path)).digest("hex");
            } else throw new Error("Unpackaged engine entry");
        }
    }
    if (!lstatSync(root).isDirectory()) throw new Error("Missing engine");
    add(root, "");
    return JSON.stringify({ algorithm: "sha384", entries }) + "\n";
}

// Electron rejects child_process.fork with the RunAsNode fuse off, even
// with an explicit execPath. Invoke the separate Node executable over IPC.
export function launchEngine(node, entry, env, home) {
    return spawn(node, [entry], {
        env, cwd: home, shell: false, windowsHide: true,
        detached: process.platform !== "win32",
        stdio: ["ignore", "ignore", "ignore", "ipc"]
    });
}

export function startEngine(resources, source = process.env, home = userInfo().homedir) {
    const root = join(resources, "engine");
    if (manifest(root) !== readFileSync(join(resources, "app", "engine.json"), "utf8")) {
        throw new Error("Installed engine has changed");
    }
    const engine = launchEngine(join(root, process.platform === "win32" ? "node.exe" : "node"),
        join(root, "pkg", "engine.mjs"), engineEnvironment(source, home), home);
    let ended = false;
    const exit = new Promise(resolve => {
        engine.once("error", () => { if (!engine.pid) { ended = true; resolve(1); } });
        engine.once("exit", code => { ended = true; resolve(code ?? 1); });
    });
    const ready = new Promise((resolve, reject) => {
        const failed = () => reject(new Error("Engine unavailable"));
        const timer = setTimeout(failed, 60000);
        exit.then(() => { clearTimeout(timer); failed(); });
        engine.once("message", data => { clearTimeout(timer); resolve(data); });
    });
    let sequence = 0;
    return {
        ready, exit,
        save(field, value) {
            return new Promise((resolve, reject) => {
                const id = ++sequence;
                function answer(status) {
                    if (status?.id !== id) return;
                    clearTimeout(timer);
                    engine.off("message", answer);
                    if (status.saved === true) resolve();
                    else reject(new Error("Setting not saved"));
                }
                const timer = setTimeout(() => answer({ id }), 5000);
                engine.on("message", answer);
                engine.send({ id, field, value });
            });
        },
        busy() {
            return new Promise(resolve => {
                if (!engine.connected) return resolve(true);
                function answer(status) {
                    if (status && !Object.hasOwn(status, "busy")) return;
                    clearTimeout(timer);
                    engine.off("message", answer);
                    resolve(status?.busy !== false);
                }
                const timer = setTimeout(answer, 2500);
                engine.on("message", answer);
                engine.send("status");
            });
        },
        async stop() {
            if (engine.connected) engine.send("stop");
            const timer = setTimeout(() => { if (!ended) engine.kill("SIGKILL"); }, 18000);
            const code = await exit;
            clearTimeout(timer);
            return code;
        }
    };
}
