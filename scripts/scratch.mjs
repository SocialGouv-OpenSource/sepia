/**
 * Runs a command with a temporary directory of its own, and removes that directory when the
 * command ends. The tests make their folders under `TMPDIR` and leave them there: one run of
 * the unit suite leaves hundreds, a mutation pass one such run for each mutation. A run is
 * given a folder made for it under `<temporary directory>/pi-claw-scratch/`.
 *
 * What is removed is the folder that was made, held by a descriptor from the moment it is
 * made: never what a path leads to by the time the run ends. A process the run left behind
 * may turn a folder into a link while the folder is being removed: the folders are walked
 * by descriptors that follow no link (Linux, through `/proc/self/fd`), so that nothing
 * outside the run is ever changed. The command runs in a process group of its own, which is
 * ended before the folder is removed; a process that left that group is out of reach, and
 * may leave files behind.
 *
 * Usage: node scripts/scratch.mjs <command> [arguments...]
 * `PI_CLAW_SCRATCH_TIMEOUT_MS` ends a command that runs longer, with status 124.
 */
import { spawn } from "node:child_process";
import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, realpathSync, rmSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** Linux's O_PATH, which node does not name: a descriptor of a place, opened for nothing. */
const O_PATH = 0o10000000;
/** How a folder is opened: as the folder it is, never through a link in its place. */
const AS_A_FOLDER = O_PATH | constants.O_NOFOLLOW | constants.O_DIRECTORY;
/** The place a descriptor holds, as a path the kernel resolves to that very place. */
const through = (fd) => `/proc/self/fd/${fd}`;

/** The folders the runs are kept in, each with the descriptor that holds it. */
const homes = new Map();
/** The runs made here and not removed yet, with the descriptor that holds each one's folder. */
const made = new Map();

/** The folder the runs are kept in: a real directory of this user's, or nothing is made in it. */
function home() {
	const folder = path.join(realpathSync(os.tmpdir()), "pi-claw-scratch");
	const known = homes.get(folder);
	if (known !== undefined) return { folder, fd: known };
	mkdirSync(folder, { recursive: true, mode: 0o700 });
	let fd;
	try {
		fd = openSync(folder, AS_A_FOLDER);
	} catch (error) {
		throw new Error(`${folder} is not a directory: no run is started in it (${error.code})`);
	}
	const own = fstatSync(fd);
	if (own.uid !== process.getuid()) {
		closeSync(fd);
		throw new Error(`${folder} is not a directory of this user's: no run is started in it`);
	}
	homes.set(folder, fd);
	return { folder, fd };
}

/** A folder made for one run, with the environment that sends temporary files there. */
export function makeScratch() {
	const at = home();
	const name = path.basename(mkdtempSync(`${through(at.fd)}/run-`));
	const fd = openSync(`${through(at.fd)}/${name}`, AS_A_FOLDER);
	const folder = path.join(at.folder, name);
	const scratch = { folder, env: { ...process.env, TMPDIR: folder } };
	made.set(scratch, { home: at, name, fd });
	return scratch;
}

/**
 * Gives this user access to a folder and to every folder below it: a test may leave one that
 * cannot be entered. Each folder is opened from the descriptor of the one that holds it, as
 * a folder: a link found in its place by then is passed over. Names are bytes. `between` is
 * called with the name of each folder before it is opened: a test plays there the process
 * that turns a folder into a link.
 */
function restoreAccess(fd, between) {
	chmodSync(through(fd), 0o700);
	for (const entry of readdirSync(through(fd), { withFileTypes: true, encoding: "buffer" })) {
		if (!entry.isDirectory()) continue;
		between?.(entry.name);
		let child;
		try {
			child = openSync(Buffer.concat([Buffer.from(`${through(fd)}/`), entry.name]), AS_A_FOLDER);
		} catch (error) {
			// No folder there any more: a link in its place is not followed, a name that went is not looked for.
			if (error.code === "ENOTDIR" || error.code === "ELOOP" || error.code === "ENOENT") continue;
			throw error;
		}
		try {
			restoreAccess(child, between);
		} finally {
			closeSync(child);
		}
	}
}

/**
 * Removes the folder of a run `makeScratch` made, with what the run left in it. Only such a
 * run is accepted, and only while the folder made for it still stands where it was made:
 * another folder under its name is left as it is.
 */
export function removeScratch(scratch, between) {
	const known = made.get(scratch);
	if (known === undefined) throw new Error("Not a folder made for a run, left as it is");
	const place = `${through(known.home.fd)}/${known.name}`;
	const there = lstatSync(place, { throwIfNoEntry: false });
	const held = fstatSync(known.fd);
	if (there !== undefined && (there.ino !== held.ino || there.dev !== held.dev)) throw new Error(`The folder made for this run is no longer at ${scratch.folder}: what stands there is left as it is`);
	try {
		if (there !== undefined) {
			try {
				rmSync(place, { recursive: true });
			} catch (error) {
				if (error.code !== "EACCES" && error.code !== "EPERM") throw error;
				// A folder that cannot be entered or written: access is given back, and the removal done again.
				restoreAccess(known.fd, between);
				rmSync(place, { recursive: true });
			}
		}
		made.delete(scratch);
	} finally {
		if (!made.has(scratch)) closeSync(known.fd);
	}
}

/** Waits, for two seconds at most, until no process of a group is left. */
function waitForTheGroupToEnd(pid) {
	const pause = new Int32Array(new SharedArrayBuffer(4));
	for (let turn = 0; turn < 50; turn++) {
		try {
			process.kill(-pid, 0);
		} catch {
			return;
		}
		Atomics.wait(pause, 0, 0, 40);
	}
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const [command, ...args] = process.argv.slice(2);
	if (command === undefined) {
		console.error("Usage: node scripts/scratch.mjs <command> [arguments...]");
		process.exit(2);
	}
	const scratch = makeScratch();
	// A group of its own: what the command starts and leaves running is ended with it.
	const child = spawn(command, args, { stdio: "inherit", env: scratch.env, detached: true });
	const signalTheGroup = (signal) => {
		try {
			process.kill(-child.pid, signal);
		} catch (error) {
			if (error.code !== "ESRCH") throw error;
		}
	};
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => signalTheGroup(signal));
	const limit = Number(process.env.PI_CLAW_SCRATCH_TIMEOUT_MS ?? 0);
	let timedOut = false;
	const timer =
		limit > 0
			? setTimeout(() => {
					timedOut = true;
					signalTheGroup("SIGKILL");
				}, limit)
			: undefined;
	child.on("error", (error) => {
		clearTimeout(timer);
		console.error(`Could not start ${command}: ${error.message}`);
		removeScratch(scratch);
		process.exit(127);
	});
	child.on("exit", (code, signal) => {
		clearTimeout(timer);
		signalTheGroup("SIGKILL");
		waitForTheGroupToEnd(child.pid);
		removeScratch(scratch);
		process.exit(timedOut ? 124 : (code ?? (signal === null ? 0 : 1)));
	});
}
