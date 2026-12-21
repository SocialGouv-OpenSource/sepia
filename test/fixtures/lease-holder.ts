/**
 * A holder of a write lease, for the tests of what waits for one: leases need python3 and a
 * kernel that grants them (`/proc/sys/fs/leases-enable`).
 */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

export const LEASES = spawnSync("/usr/bin/python3", ["-c", "pass"]).status === 0 && readFileSync("/proc/sys/fs/leases-enable", "utf8").trim() === "1";

/**
 * A process that holds a write lease on a file, as a program that cooperates does: it gives the
 * lease up `release` seconds after another process opens the file, and takes the lease again if
 * anything else breaks it first (a reader of the file may come before the one the test is
 * watching for). It prints "leased" once it holds the lease.
 */
export const leased = async (file: string, release: number): Promise<{ broken: () => boolean; end: () => Promise<void> }> => {
	const script = [
		"import fcntl, os, signal, sys, time",
		"fd = os.open(sys.argv[1], os.O_RDONLY)",
		"broken = []",
		"def taken(*_):",
		"    broken.append(time.time())",
		"    try: fcntl.fcntl(fd, fcntl.F_SETLEASE, fcntl.F_WRLCK)",
		"    except OSError: pass",
		"signal.signal(signal.SIGIO, taken)",
		"fcntl.fcntl(fd, fcntl.F_SETLEASE, fcntl.F_WRLCK)",
		"print('leased', flush=True)",
		"while not broken: time.sleep(0.01)",
		"print('broken', flush=True)",
		"time.sleep(float(sys.argv[2]))",
		"fcntl.fcntl(fd, fcntl.F_SETLEASE, fcntl.F_UNLCK)",
		"time.sleep(60)",
	].join("\n");
	const holder = spawn("/usr/bin/python3", ["-c", script, file, String(release)], { stdio: ["ignore", "pipe", "inherit"] });
	const closed = new Promise<void>((resolve) => holder.once("close", () => resolve()));
	let said = "";
	holder.stdout.setEncoding("utf8");
	await new Promise<void>((resolve, reject) => {
		holder.stdout.on("data", (chunk: string) => {
			said += chunk;
			if (said.includes("leased")) resolve();
		});
		holder.on("exit", (code) => reject(new Error(`the holder of the lease ended (${code}) before it held one: ${said}`)));
	});
	return { broken: () => said.includes("broken"), end: () => { holder.kill("SIGKILL"); return closed; } };
};
