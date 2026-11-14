/**
 * Where the guarantee tests run: a namespace in which the whole file system is read-only but
 * a private, in-memory /tmp, and there is no network.
 *
 * These tests run command lines for real, on the strength of the engine's verdict. With a
 * guard broken (which is what a mutation plants on purpose) the engine lets through a line
 * that writes or deletes, and it would do so with the user's own rights. Inside the namespace
 * such a line can reach nothing but the scratch space of the run, which is gone when the run
 * ends: nothing is left on disk, and nothing is ever deleted outside.
 */
import { spawnSync } from "node:child_process";
import { accessSync, constants, rmSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MARKER = "PI_CLAW_CONFINED";

/**
 * bwrap's arguments for the namespace, in front of the program to run in it. The namespace
 * has process ids of its own: a generated line sees and signals no process of the machine,
 * and what it starts and leaves behind (a function that calls itself in forked shells) ends
 * with the namespace.
 */
const NAMESPACE = ["--ro-bind", "/", "/", "--tmpfs", "/tmp", "--dev", "/dev", "--proc", "/proc", "--unshare-net", "--unshare-pid", "--die-with-parent", "--setenv", MARKER, "1", "--setenv", "TMPDIR", "/tmp"];

function writable(target: string): boolean {
	try {
		accessSync(target, constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * Whether this process is inside the namespace. The marker says it was started there; that
 * the repository and the home directory cannot be written is what makes it true.
 */
export function isConfined(): boolean {
	return process.env[MARKER] === "1" && !writable(REPO_ROOT) && !writable(os.homedir());
}

/** Stops a run that would execute generated command lines with the user's rights. */
export function assertConfined(): void {
	if (!isConfined()) throw new Error("Refusing to run generated command lines outside the confined namespace: start this through test/guarantee/run.ts.");
}

/** Whether the namespace can be created here and a traced program run in it. */
/**
 * Drop a sandbox of this run. It lives in the run's own in-memory /tmp, and nowhere else can
 * be written from here: the name is checked all the same, before anything is removed.
 */
export function discardSandbox(root: string): void {
	assertConfined();
	if (!/^\/tmp\/pi-claw-guarantee-[A-Za-z0-9]+$/.test(root)) throw new Error(`Not a sandbox of this run: ${root}`);
	rmSync(root, { recursive: true, force: true });
}

export function canConfine(): boolean {
	return spawnSync("bwrap", [...NAMESPACE, "strace", "-o", "/dev/null", "true"], { stdio: "ignore" }).status === 0;
}

/** Run a program inside the namespace, with what it reads on its input. */
export function runProgramConfined(program: string, args: readonly string[], input = ""): { status: number | null; output: string } {
	const run = spawnSync("bwrap", [...NAMESPACE, program, ...args], { cwd: REPO_ROOT, encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
	return { status: run.status, output: `${run.stdout ?? ""}${run.stderr ?? ""}` };
}

/** Run node with these arguments inside the namespace, from the repository. */
export function runConfined(args: readonly string[], options: { inherit?: boolean } = {}): { status: number | null; output: string } {
	const run = spawnSync("bwrap", [...NAMESPACE, process.execPath, ...args], { cwd: REPO_ROOT, encoding: "utf8", stdio: options.inherit ? "inherit" : ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
	return { status: run.status, output: `${run.stdout ?? ""}${run.stderr ?? ""}` };
}
