/**
 * Runs a command with a temporary directory of its own, and removes that directory when the
 * command ends. The tests make their folders under `TMPDIR` and leave them there: one run of
 * the unit suite leaves hundreds, a mutation pass one such run for each mutation. A run is
 * given a folder made for it under `<temporary directory>/sepia-scratch/`.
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
 * The command also finds a decoy for the name `pi`: a test or a script starts the pi that
 * test/pi-under-test.ts gives, by its path, and whatever starts `pi` by its name alone would
 * start the pi of whichever PATH the run has. In the folder of the run, first on the PATH of
 * the command, a program of that name writes its start down and fails; a run in which it was
 * started ends with status 3, the starts printed. The verdict is given here, once the command
 * and what it left running have ended: the files of a suite run side by side, none is the last.
 * The decoy is found by what looks the name up on that PATH. A program that is given another
 * PATH, or another `/tmp` (the namespace the guarantee tests run generated lines in), does not
 * find it. The decoy is made through the descriptor that holds the folder of the run, and made
 * new: a folder or a link another process put under a name receives nothing. What the command
 * is handed are names all the same, the only thing a PATH and a `TMPDIR` hold: no command is
 * started when the folder of the run is not what stands under its name, and the starts are read
 * by that name when the run ends, where one that cannot be read counts as a start.
 *
 * With `SEPIA_PI_UNDER_TEST` set, the tests and the scripts of a run start the launcher it
 * names (test/pi-under-test.ts): the run says so once, on its error output. A run started
 * inside a run, which finds the decoy of the first in its environment, does not say it again.
 *
 * A run whose PATH names a folder of the nix store that is not there ends with status 69 and
 * starts nothing, naming the entries gone. devbox builds the PATH from the environment it keeps in
 * `.devbox/.nix-print-dev-env-cache`, and a garbage collection of nix may take that environment
 * out of the store while the cache still names it: every program of those folders then falls to
 * the host's in silence, and a run counts what the host's programs give. Another entry of the PATH
 * that is not there is no concern of this check: a PATH may name such folders on purpose.
 *
 * Usage: node scripts/scratch.mjs <command> [arguments...]
 * `SEPIA_SCRATCH_TIMEOUT_MS` ends a command that runs longer, with status 124.
 */
import { spawn } from "node:child_process";
import { chmodSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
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
	const folder = path.join(realpathSync(os.tmpdir()), "sepia-scratch");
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
	// git stops looking for a repository at the folder of the runs: a test that runs git where it made
	// none finds none, wherever the temporary directory lies.
	const ceilings = [at.folder, process.env.GIT_CEILING_DIRECTORIES].filter(Boolean).join(":");
	const scratch = { folder, env: { ...process.env, TMPDIR: folder, GIT_CEILING_DIRECTORIES: ceilings } };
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

/** The status of a run in which `pi` was started by its name alone. */
export const STARTED_A_BARE_PI = 3;

/**
 * The decoy for the name `pi`, in the folder of a run `makeScratch` made: the environment
 * that puts it first on the PATH, and the starts it wrote down so far, one a line.
 * `SEPIA_BARE_PI_DECOY` names its folder, for a test that asks what the PATH holds behind it.
 * A file of starts that cannot be read is a start too: the run may not take away what tells of
 * it. `between` is called once the folder of the decoy is made and before it is opened: a
 * test plays there the process that puts something else in its place, or in it.
 */
export function decoyPi(scratch, between) {
	const known = made.get(scratch);
	if (known === undefined) throw new Error("Not a folder made for a run: no decoy is made for it");
	const folder = path.join(scratch.folder, "sepia-bare-pi");
	const starts = path.join(folder, "starts");
	// Made in the folder that is held, whatever stands under the name of the run by now, and
	// made new: mkdir makes nothing where a name is taken, the folder is opened as the folder it
	// is, and a file is created through it, never written through a name found there.
	const decoyPlace = `${through(known.fd)}/${path.basename(folder)}`;
	mkdirSync(decoyPlace);
	between?.();
	const decoy = openSync(decoyPlace, AS_A_FOLDER);
	const make = (name, text, mode) => {
		try {
			writeFileSync(`${through(decoy)}/${name}`, text, { mode, flag: "wx" });
		} catch (error) {
			closeSync(decoy);
			throw error;
		}
	};
	make("starts", "", 0o666);
	make(
		"pi",
		[
			"#!/bin/sh",
			"# Stands for the name `pi` during a run of the tests: writes its start down and fails.",
			`printf '%s\\n' "pi $* (in $PWD)" >> '${starts.replace(/'/g, "'\\''")}'`,
			"echo 'pi: started by its name alone during a run of the tests: a test starts the pi that test/pi-under-test.ts gives' >&2",
			"exit 99",
			"",
		].join("\n"),
		0o755,
	);
	closeSync(decoy);
	// The command is handed names: its temporary directory and the folder of the decoy. A run
	// whose folder is not what stands under its name would be handed names that lead elsewhere.
	const under = lstatSync(`${through(known.home.fd)}/${known.name}`, { throwIfNoEntry: false });
	const held = fstatSync(known.fd);
	if (under === undefined || under.ino !== held.ino || under.dev !== held.dev) throw new Error(`The folder made for this run is no longer at ${scratch.folder}: no command is started with names that lead elsewhere`);
	// An empty entry of a PATH is the working directory: none is made of a PATH that is not set.
	const behind = scratch.env.PATH ? [scratch.env.PATH] : [];
	return {
		env: { ...scratch.env, PATH: [folder, ...behind].join(path.delimiter), SEPIA_BARE_PI_DECOY: folder },
		started: () => {
			try {
				return readFileSync(starts, "utf8").split("\n").filter(Boolean);
			} catch (error) {
				return [`(the file the decoy writes its starts in cannot be read: ${error.code})`];
			}
		},
	};
}

/** The status of a run whose PATH names folders of the nix store that are gone. */
export const GONE_FROM_THE_STORE = 69;

/** A folder of the nix store, or a folder below one: `/nix/store/<hash>-<name>[/…]`. */
const IN_THE_STORE = /^\/nix\/store\/[0-9a-z]{32}-[^/]+(\/|$)/;

/** Whether a folder is there; one that cannot be looked at for another reason than its absence is no concern of the check. */
function isThere(entry) {
	try {
		return statSync(entry, { throwIfNoEntry: false }) !== undefined;
	} catch {
		return true;
	}
}

/**
 * The entries of a PATH that name a folder of the nix store that is not there, each once, in the
 * order of the PATH. `there` says whether an entry is there; a test hands its own.
 */
export function goneFromTheStore(searchPath, there = isThere) {
	const gone = [];
	for (const entry of (searchPath ?? "").split(path.delimiter)) {
		if (IN_THE_STORE.test(entry) && !gone.includes(entry) && !there(entry)) gone.push(entry);
	}
	return gone;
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

// node runs the file a link leads to, and keeps the link in the script it hands this one: the
// script is this program when it reaches this very file.
if (process.argv[1] !== undefined && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	const [command, ...args] = process.argv.slice(2);
	if (command === undefined) {
		console.error("Usage: node scripts/scratch.mjs <command> [arguments...]");
		process.exit(2);
	}
	// Before anything is made or started: a run on the host's programs in the place of nix's counts what it should not.
	const gone = goneFromTheStore(process.env.PATH);
	if (gone.length > 0) {
		console.error(
			[
				`The PATH of this run names ${gone.length === 1 ? "a folder" : "folders"} of the nix store that ${gone.length === 1 ? "is" : "are"} gone:`,
				...gone.map((entry) => `  ${entry}`),
				`Every program of ${gone.length === 1 ? "that folder" : "those folders"} would be the host's, in silence. devbox still names ${gone.length === 1 ? "it" : "them"} from the environment it keeps: set \`.devbox/.nix-print-dev-env-cache\` aside, then run devbox again, which fetches that environment again. Nothing was started.`,
			].join("\n"),
		);
		process.exit(GONE_FROM_THE_STORE);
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
	const decoy = decoyPi(scratch);
	// Said once: a run started inside a run finds the decoy of the first in its environment.
	const launcher = process.env.SEPIA_PI_UNDER_TEST;
	if (launcher !== undefined && process.env.SEPIA_BARE_PI_DECOY === undefined) console.error(`SEPIA_PI_UNDER_TEST is set: the pi a test or a script of this run starts is the launcher ${JSON.stringify(launcher)}`);
	// A group of its own: what the command starts and leaves running is ended with it.
	child = spawn(command, args, { stdio: "inherit", env: decoy.env, detached: true });
	const limit = Number(process.env.SEPIA_SCRATCH_TIMEOUT_MS ?? 0);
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
		// Read once everything the run started has ended, and before the folder goes.
		const bare = decoy.started();
		removeScratch(scratch);
		if (bare.length > 0) console.error(`\npi was started by its name alone during this run, ${bare.length} time${bare.length === 1 ? "" : "s"}: a test or a script starts the pi test/pi-under-test.ts gives.\n${bare.map((start) => `  ${start}`).join("\n")}`);
		process.exit(timedOut ? 124 : bare.length > 0 ? STARTED_A_BARE_PI : (code ?? (signal === null ? 0 : 1)));
	});
}
