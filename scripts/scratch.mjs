/**
 * Runs a command with a temporary directory of its own, and removes that directory when the
 * command ends. The tests make their folders under `TMPDIR` and leave them there: one run of
 * the unit suite leaves hundreds, a mutation pass one such run for each mutation. A run is
 * given a folder made for it under `<temporary directory>/pi-claw-scratch/`, and only a
 * folder this made is ever removed: one named as it names them, right below its own folder.
 *
 * Usage: node scripts/scratch.mjs <command> [arguments...]
 */
import { spawn } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** The name `mkdtemp` gives a folder made here. */
const NAME = /^run-[A-Za-z0-9]{6}$/;

/** The folder the runs are kept in: a real directory of this user's, or nothing is made in it. */
function home() {
	const folder = path.join(realpathSync(os.tmpdir()), "pi-claw-scratch");
	mkdirSync(folder, { recursive: true, mode: 0o700 });
	const own = lstatSync(folder);
	if (!own.isDirectory() || own.uid !== process.getuid()) throw new Error(`${folder} is not a directory of this user's: no run is started in it`);
	return folder;
}

/** A folder made for one run, with the environment that sends temporary files there. */
export function makeScratch() {
	const folder = mkdtempSync(path.join(home(), "run-"));
	return { folder, env: { ...process.env, TMPDIR: folder } };
}

/**
 * Gives this user access to every directory below one, links never followed: a test may leave
 * one that cannot be entered. Names are bytes: a test may leave one that is no text.
 */
function restoreAccess(directory) {
	chmodSync(directory, 0o700);
	for (const entry of readdirSync(directory, { withFileTypes: true, encoding: "buffer" })) {
		if (entry.isDirectory()) restoreAccess(Buffer.concat([Buffer.from(directory), Buffer.from(path.sep), entry.name]));
	}
}

/**
 * Removes a folder `makeScratch` made, with what a run left in it. The path is checked
 * before anything is done: as the kernel reaches it, it is named as these folders are and
 * stands right below their own folder. Anything else is refused.
 */
export function removeScratch(folder) {
	const real = realpathSync(folder);
	if (path.dirname(real) !== home() || !NAME.test(path.basename(real))) throw new Error(`Not a folder made for a run, left as it is: ${real}`);
	restoreAccess(real);
	rmSync(real, { recursive: true });
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const [command, ...args] = process.argv.slice(2);
	if (command === undefined) {
		console.error("Usage: node scripts/scratch.mjs <command> [arguments...]");
		process.exit(2);
	}
	const scratch = makeScratch();
	const child = spawn(command, args, { stdio: "inherit", env: scratch.env });
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
	child.on("error", (error) => {
		console.error(`Could not start ${command}: ${error.message}`);
		removeScratch(scratch.folder);
		process.exit(127);
	});
	child.on("exit", (code, signal) => {
		removeScratch(scratch.folder);
		process.exit(code ?? (signal === null ? 0 : 1));
	});
}
