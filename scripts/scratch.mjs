/**
 * Runs a command with a temporary directory of its own, and removes that directory when the
 * command ends. The tests make their folders under `TMPDIR` and leave them there: one run of
 * the unit suite leaves hundreds, a mutation pass one such run for each mutation. A run is
 * given a folder made for it under `<temporary directory>/pi-claw-scratch/`.
 *
 * What is removed is what the folder that was made holds: the folder is held by a descriptor
 * once it is made (and must then be this user's, closed to others and empty), and each entry
 * is removed through the descriptor of the folder that holds it, never through a name that
 * may lead elsewhere by then. A process the run left behind may turn a folder into a link, or
 * put another folder under the name of the run, while the run is being removed: a folder is
 * entered only as the folder it is (Linux, through `/proc/self/fd`), a link is removed as a
 * link, and the name of the run is given to `rmdir` alone, which removes nothing but an empty
 * folder. A run that left a mount point in its folder is left as it is. The command runs in a
 * process group of its own, which is ended before the folder is removed; a process that left
 * that group is out of reach: it may leave files behind, and what it moves into the folder
 * while the folder is emptied goes with it.
 *
 * Usage: node scripts/scratch.mjs <command> [arguments...]
 * `PI_CLAW_SCRATCH_TIMEOUT_MS` ends a command that runs longer, with status 124.
 */
import { spawn } from "node:child_process";
import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmdirSync, unlinkSync } from "node:fs";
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

/**
 * A folder made for one run, with the environment that sends temporary files there. `between`
 * is called once the folder is made and before it is held: a test plays there the process that
 * puts another folder under its name.
 */
export function makeScratch(between) {
	const at = home();
	const name = path.basename(mkdtempSync(`${through(at.fd)}/run-`));
	between?.(path.join(at.folder, name));
	const fd = openSync(`${through(at.fd)}/${name}`, AS_A_FOLDER);
	// Between the making and the holding another folder may have been put under the name: the
	// one that was made is this user's, closed to others, and empty.
	const fresh = fstatSync(fd);
	if (fresh.uid !== process.getuid() || (fresh.mode & 0o777) !== 0o700 || readdirSync(through(fd)).length > 0) {
		closeSync(fd);
		throw new Error(`${path.join(at.folder, name)} is not the folder that was just made: no run is started in it`);
	}
	const folder = path.join(at.folder, name);
	const scratch = { folder, env: { ...process.env, TMPDIR: folder } };
	made.set(scratch, { home: at, name, fd });
	return scratch;
}

/**
 * Removes what a folder holds, by descriptors. Each entry is removed through the descriptor of
 * the folder that holds it; a folder is entered only as the folder it is, opened from that
 * descriptor, and a link found in its place by then is removed as the link it is. A folder is
 * given this user's access before it is listed: a test may leave one that cannot be entered.
 * Names are bytes. `between` is called with the name of each entry before it is looked at, and
 * with the name of the run before anything is removed: a test plays there the process that
 * turns a folder into a link, or moves the run aside.
 */
function removeBelow(fd, between) {
	chmodSync(through(fd), 0o700);
	for (const name of readdirSync(through(fd), { encoding: "buffer" })) {
		const at = Buffer.concat([Buffer.from(`${through(fd)}/`), name]);
		between?.(name);
		let child;
		try {
			child = openSync(at, AS_A_FOLDER);
		} catch (error) {
			// No folder there: a file, or a link (one put in the place of a folder too, which is opened as the link it is and is no directory), is removed as the entry it is; a name that went is not looked for.
			if (error.code === "ENOTDIR") removeEntry(() => unlinkSync(at));
			else if (error.code !== "ENOENT") throw error;
			continue;
		}
		try {
			removeBelow(child, between);
		} finally {
			closeSync(child);
		}
		// Empty by now: rmdir removes nothing but an empty folder, whatever stands under the name.
		removeEntry(() => rmdirSync(at));
	}
}

/** Removes one entry; one that went meanwhile is gone already. */
function removeEntry(remove) {
	try {
		remove();
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
	}
}

/** The mount points below a folder, as the kernel lists them for this process. */
function mountsBelow(folder) {
	const unescaped = (text) => text.replace(/\\([0-7]{3})/g, (_whole, octal) => String.fromCharCode(Number.parseInt(octal, 8)));
	return readFileSync("/proc/self/mountinfo", "latin1")
		.split("\n")
		.map((line) => unescaped(line.split(" ")[4] ?? ""))
		.filter((point) => point.startsWith(`${folder}/`));
}

/**
 * Removes the folder of a run `makeScratch` made, with what the run left in it. Only such a
 * run is accepted, and only while the folder made for it still stands where it was made:
 * another folder under its name is left as it is, with all it holds.
 */
export function removeScratch(scratch, between) {
	const known = made.get(scratch);
	if (known === undefined) throw new Error("Not a folder made for a run, left as it is");
	const place = `${through(known.home.fd)}/${known.name}`;
	const held = fstatSync(known.fd);
	/** Whether the folder that is held still stands under its name; another one there is refused. */
	const stands = () => {
		const there = lstatSync(place, { throwIfNoEntry: false });
		if (there !== undefined && (there.ino !== held.ino || there.dev !== held.dev)) throw new Error(`The folder made for this run is no longer at ${scratch.folder}: what stands there is left as it is`);
		return there !== undefined;
	};
	try {
		if (stands()) {
			// A mount point is no link: a walk by descriptors goes through it into another place.
			const mounts = mountsBelow(readlinkSync(through(known.fd), "latin1"));
			if (mounts.length > 0) throw new Error(`The run left a mount point in its folder (${JSON.stringify(mounts[0])}): the folder is left as it is`);
			// What the held folder holds, wherever that folder is by now: never what stands under its name.
			between?.(Buffer.from(known.name));
			removeBelow(known.fd, between);
			// The folder itself has no other handle than its name: rmdir removes nothing but an empty folder.
			if (stands()) rmdirSync(place);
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
	let child;
	const signalTheGroup = (signal) => {
		// A command that could not be started has no group.
		if (child?.pid === undefined) return;
		try {
			process.kill(-child.pid, signal);
		} catch (error) {
			if (error.code !== "ESRCH") throw error;
		}
	};
	// The command is in a group of its own: what a terminal sends reaches it only through here.
	// The script listens before it makes the folder and starts the command: a signal that comes
	// meanwhile waits for the command and is handed to it, instead of ending the script alone.
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"]) process.on(signal, () => signalTheGroup(signal));
	const scratch = makeScratch();
	// A group of its own: what the command starts and leaves running is ended with it.
	child = spawn(command, args, { stdio: "inherit", env: scratch.env, detached: true });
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
