/**
 * The lock pi takes on a file of its agent directory, taken the way pi takes it, so that a writer
 * of this package and pi's own never write one file at once.
 *
 * pi 1.5.2 serialises its writes of `auth.json` with proper-lockfile 4.1.2
 * (`dist/core/auth-storage.js`, `withLock` and `withLockAsync`): the file is made first when it is
 * not there (`{}`, mode 0600, its folder 0700), its real path is taken (`realpath: true`, so that
 * links to one file share one lock), and the lock is a folder made beside it, `<real path>.lock`,
 * by `mkdir`, which only one process can make. A folder already there is another holder's, unless
 * its time of change is older than the stale bound (pi's: 10 s for its synchronous lock, 30 s for
 * its asynchronous one); a holder refreshes that time every half bound while it holds the lock; a
 * stale lock is removed (`rmdir`) and the lock taken again. pi's package exports neither
 * `AuthStorage` nor proper-lockfile to an extension (its `exports` name `.` and `./rpc-entry`
 * alone), and the store holds an extension to the modules it ships: the protocol is written here
 * once, for every file of the agent directory this package writes under a lock, and held in
 * `test/provider-store.test.ts` against pi's own `AuthStorage` writing the same file at the same
 * time.
 *
 * This lock calls a folder stale only past the longer of pi's two bounds, so a holder pi still
 * counts as live is never taken over, and refreshes its own as pi does.
 */
import { lstatSync, lutimesSync, mkdirSync, realpathSync, rmdirSync, statSync, utimesSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** Past this age a lock folder is a holder's that is gone: pi's own asynchronous bound, the longer of its two. */
export const STALE_MS = 30_000;
/** How long a writer waits for another holder before it gives up: pi's own deadline. */
export const WAIT_MS = 30_000;

/** Raised when the lock could not be taken within its wait: another holder kept it. */
export class LockHeld extends Error {
	readonly code = "ELOCKED";
	readonly file: string;
	constructor(file: string) {
		super(`${file} is locked by another writer`);
		this.file = file;
	}
}

const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/**
 * The real path of a file that may not be there yet: the real path of its folder, then its name.
 * pi makes `auth.json` before it locks it; a file this package locks without making it first
 * (`models.json`) is locked by the same name whether it is there or not.
 */
export function lockTarget(file: string): string {
	// No following a final symlink into another store. Native private reads
	// and writes check the original path against the agent root themselves.
	if (process.platform === "win32" || process.platform === "darwin") return file;
	try {
		return realpathSync.native(file);
	} catch (error) {
		if (code(error) !== "ENOENT") throw error;
		return join(realpathSync.native(dirname(file)), basename(file));
	}
}

/** A lock taken: the real path it guards, and the call that gives it back. */
export interface PiLock {
	target: string;
	release(): void;
}

/**
 * Takes the lock of `file` (`<real path>.lock`, a folder), waiting for another holder up to
 * `waitMs`. A lock folder older than `staleMs` is removed and taken. While it is held its time of
 * change is refreshed every third of `staleMs`, so that a writer that waits for a second lock
 * meanwhile is never taken for one that is gone. `release` gives it back; a lock folder already
 * gone was taken as stale by another writer, and nothing of it is left to give back.
 */
export async function takePiLock(file: string, { waitMs = WAIT_MS, staleMs = STALE_MS }: { waitMs?: number; staleMs?: number } = {}): Promise<PiLock> {
	const target = lockTarget(file);
	const native = process.platform === "win32" || process.platform === "darwin";
	const lock = `${target}.lock`;
	const deadline = Date.now() + waitMs;
	for (let attempt = 0; ; attempt++) {
		try {
			mkdirSync(lock);
			break;
		} catch (error) {
			if (code(error) !== "EEXIST") throw error;
		}
		let modified: number | undefined;
		try {
			const entry = native ? lstatSync(lock) : statSync(lock);
			if (native && !entry.isDirectory()) throw new LockHeld(target);
			modified = entry.mtimeMs;
		} catch (error) {
			// Given back meanwhile: try again at once.
			if (code(error) === "ENOENT") continue;
			throw error;
		}
		if (modified < Date.now() - staleMs) {
			try {
				rmdirSync(lock);
			} catch (error) {
				if (code(error) !== "ENOENT") throw error;
			}
			continue;
		}
		const left = deadline - Date.now();
		if (left <= 0) throw new LockHeld(target);
		// pi's own backoff: 10 ms doubled at each try, up to a second, with a random half on top.
		const base = Math.min(10 * 2 ** Math.min(attempt, 10), 1000);
		await sleep(Math.min(Math.round(base * (1 + Math.random())), left));
	}
	const refresh = setInterval(() => {
		try {
			const now = new Date();
			if (native) lutimesSync(lock, now, now);
			else utimesSync(lock, now, now);
		} catch {
			// The folder gone or refused: the release below says nothing either, and the write it guarded is done or refused on its own.
		}
	}, Math.max(1000, Math.floor(staleMs / 3)));
	refresh.unref();
	let released = false;
	return {
		target,
		release() {
			if (released) return;
			released = true;
			clearInterval(refresh);
			try {
				rmdirSync(lock);
			} catch (error) {
				if (code(error) !== "ENOENT") throw error;
			}
		},
	};
}

/** Runs `run` while the lock of `file` is held (`takePiLock`), and gives the lock back whatever `run` did. */
export async function withPiLock<T>(file: string, run: (target: string) => T | Promise<T>, options: { waitMs?: number; staleMs?: number } = {}): Promise<T> {
	const lock = await takePiLock(file, options);
	try {
		return await run(lock.target);
	} finally {
		lock.release();
	}
}
