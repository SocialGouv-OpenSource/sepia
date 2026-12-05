/** Trusted host transport. Control bytes and owner lifetime use separate private
 * descriptors; no request, prompt, key or environment is serialized into argv. */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { Writable } from "node:stream";
import { isAbsolute } from "node:path";

export function spawnNativeSession(program: string, control: Buffer): ChildProcessWithoutNullStreams {
 if (!isAbsolute(program) || !Buffer.isBuffer(control) || control.length > 2 << 20) throw new Error("SEPIA_CONTROLLER_REFUSED");
 const child = spawn(program, [], { cwd: "/", env: {}, shell: false, stdio: ["pipe", "pipe", "pipe", "pipe", "pipe"] });
 // The first three slots are fixed pipes; Node's five-slot overload loses that type.
 const owned = child as ChildProcessWithoutNullStreams;
 owned.stdin.on("error",()=>{});
 const packet = child.stdio[3] as Writable;
 const life = child.stdio[4] as Writable;
 packet.on("error", () => { child.kill("SIGTERM"); }); life.on("error", () => {});
 child.once("close", () => { packet.destroy(); life.destroy(); });
 packet.end(control);
 return owned;
}
