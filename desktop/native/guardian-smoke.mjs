// Check supervisor loss with an inert worker. The worker holds the only
// remaining write end of a test pipe after its parent is killed. EOF proves
// shutdown without looking up (or signalling) a PID which could be reused.
import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { once } from "node:events";
import { writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);
const windows = process.platform === "win32";
const env = windows ? { SystemRoot: process.env.SystemRoot } : {};
function event(emitter, name, ms) {
    return once(emitter, name, { signal: AbortSignal.timeout(ms) });
}

if (process.argv[2] === "--worker") {
    // A broken guardian must fail the test and cannot leave a permanent worker.
    setTimeout(() => process.exit(2), 30000);
    writeSync(1, Buffer.from([1]));
} else if (process.argv[2] === "--supervisor" && process.connected) {
    const guard = spawn(process.argv[3], [], { env, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    const ready = event(guard.stdout, "data", 10000);
    guard.stdin.write(Buffer.from([1]));
    assert.deepEqual((await ready)[0], Buffer.from([1]));
    const child = spawn(process.execPath, [self, "--worker"], {
        env, windowsHide: true, stdio: ["ignore", 4, "ignore"]
    });
    child.on("error", () => process.exit(2));
    guard.on("exit", () => process.exit(2));
} else {
    const engine = join(resolve(process.argv[2]), "engine");
    const guard = join(engine, "pkg/bin", windows ? "guardian.exe" : "guardian");
    const parent = fork(self, ["--supervisor", guard], {
        execPath: join(engine, windows ? "node.exe" : "node"), execArgv: [], env,
        detached: !windows, windowsHide: true,
        stdio: ["ignore", "ignore", "ignore", "ipc", "pipe"]
    });
    const witness = parent.stdio[4];
    try {
        const [signal] = await event(witness, "data", 15000);
        assert.deepEqual(signal, Buffer.from([1]));
        assert.equal(parent.exitCode, null);
        const ended = event(witness, "end", 5000);
        const exited = event(parent, "exit", 5000);
        assert.ok(parent.kill("SIGKILL"));
        await Promise.all([ended, exited]);
        console.log("PASS guardian terminated its worker after unexpected engine loss");
    } finally {
        if (parent.exitCode === null && parent.signalCode === null) parent.kill("SIGKILL");
        witness.destroy();
    }
}
