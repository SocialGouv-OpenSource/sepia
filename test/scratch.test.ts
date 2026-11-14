/**
 * The temporary directory a run of the tests is given, and its removal: only the folder made
 * for a run is ever removed, and nothing outside it is changed, whatever the run left behind.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { makeScratch, removeScratch, type Scratch } from "../scripts/scratch.mjs";

const script = path.join(import.meta.dirname, "../scripts/scratch.mjs");
/** A folder outside any run, with folders whose modes a removal must leave alone. */
function outside(): { folder: string; modes: () => string } {
	const folder = mkdtempSync(path.join(os.tmpdir(), "pi-claw-not-a-run-"));
	mkdirSync(path.join(folder, "keep", "deeper"), { recursive: true });
	writeFileSync(path.join(folder, "keep", "deeper", "file.txt"), "x\n");
	for (const name of ["", "keep", "keep/deeper"]) chmodSync(path.join(folder, name), 0o755);
	return { folder, modes: () => ["", "keep", "keep/deeper"].map((name) => (statSync(path.join(folder, name)).mode & 0o777).toString(8)).join(" ") };
}
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

describe("the temporary directory of a run", () => {
	it("is made for the run and removed with what the run left, a folder that cannot be entered included", () => {
		const scratch = makeScratch();
		assert.equal(scratch.env.TMPDIR, scratch.folder);
		assert.match(scratch.folder, /\/pi-claw-scratch\/run-[A-Za-z0-9]{6}$/);
		mkdirSync(path.join(scratch.folder, "left", "closed", "inner"), { recursive: true });
		writeFileSync(path.join(scratch.folder, "left", "closed", "inner", "file.txt"), "x\n");
		// A folder whose name is no text, with one below it that cannot be entered either.
		const odd = Buffer.concat([Buffer.from(`${path.join(scratch.folder, "left")}${path.sep}`), Buffer.from([0xfe])]);
		mkdirSync(Buffer.concat([odd, Buffer.from(`${path.sep}closed${path.sep}inner`)]), { recursive: true });
		chmodSync(Buffer.concat([odd, Buffer.from(`${path.sep}closed`)]), 0);
		chmodSync(path.join(scratch.folder, "left", "closed"), 0);
		removeScratch(scratch);
		assert.equal(existsSync(scratch.folder), false);
	});

	it("removes only a run it made: no path, no other object, no run twice", () => {
		const other = outside();
		assert.throws(() => removeScratch(other.folder as unknown as Scratch), /Not a folder made for a run/);
		const scratch = makeScratch();
		assert.throws(() => removeScratch({ folder: scratch.folder, env: scratch.env }), /Not a folder made for a run/);
		assert.throws(() => removeScratch({ ...scratch, folder: other.folder }), /Not a folder made for a run/);
		removeScratch(scratch);
		assert.throws(() => removeScratch(scratch), /Not a folder made for a run/);
		assert.equal(existsSync(path.join(other.folder, "keep", "deeper", "file.txt")), true);
	});

	it("changes nothing outside the run when a folder of the run becomes a link while it is removed", () => {
		const victim = outside();
		const scratch = makeScratch();
		// Folders that cannot be removed as they are, so that access is given back to them one by one.
		for (const name of ["a", "b"]) {
			mkdirSync(path.join(scratch.folder, name, "inner"), { recursive: true });
			chmodSync(path.join(scratch.folder, name), 0);
		}
		const before = victim.modes();
		const swapped: string[] = [];
		// What a process the run left behind does between the listing of a folder and the look at an entry: the entry becomes a link out of the run.
		const turnIntoALink = (name: Buffer) => {
			const entry = path.join(scratch.folder, name.toString());
			if (!["a", "b"].includes(name.toString()) || swapped.includes(entry)) return;
			renameSync(entry, `${entry}.moved`);
			symlinkSync(victim.folder, entry);
			swapped.push(entry);
		};
		// The folders moved aside were not listed and still cannot be entered: the removal fails, closed.
		assert.throws(() => removeScratch(scratch, turnIntoALink), /EACCES|permission denied/i);
		assert.equal(swapped.length, 2);
		assert.equal(victim.modes(), before);
		assert.equal(existsSync(path.join(victim.folder, "keep", "deeper", "file.txt")), true);
		// With nothing racing, the same run is removed.
		removeScratch(scratch);
		assert.equal(existsSync(scratch.folder), false);
		assert.equal(victim.modes(), before);
	});

	it("leaves as it is another folder standing where the run's was made", () => {
		const scratch = makeScratch();
		renameSync(scratch.folder, `${scratch.folder}.moved`);
		mkdirSync(scratch.folder);
		writeFileSync(path.join(scratch.folder, "kept.txt"), "x\n");
		assert.throws(() => removeScratch(scratch), /no longer at/);
		assert.equal(existsSync(path.join(scratch.folder, "kept.txt")), true);
		assert.equal(existsSync(`${scratch.folder}.moved`), true);
	});

	it("starts no run where a link stands in the place of the folder that holds the runs", () => {
		const elsewhere = outside();
		const temporary = mkdtempSync(path.join(os.tmpdir(), "pi-claw-other-tmp-"));
		symlinkSync(elsewhere.folder, path.join(temporary, "pi-claw-scratch"));
		const kept = process.env.TMPDIR;
		process.env.TMPDIR = temporary;
		try {
			assert.throws(() => makeScratch(), /is not a directory/);
		} finally {
			if (kept === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = kept;
		}
		assert.deepEqual(statSync(elsewhere.folder).nlink > 0 && existsSync(path.join(elsewhere.folder, "keep")), true);
	});

	it("starts no run in a folder that is another user's", () => {
		const temporary = mkdtempSync(path.join(os.tmpdir(), "pi-claw-other-tmp-"));
		const keptDirectory = process.env.TMPDIR;
		const keptUser = process.getuid;
		process.env.TMPDIR = temporary;
		// The folder is made by this process: seen from another user, it is someone else's.
		process.getuid = () => (keptUser as () => number)() + 1;
		try {
			assert.throws(() => makeScratch(), /is not a directory of this user's/);
		} finally {
			process.getuid = keptUser;
			if (keptDirectory === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = keptDirectory;
		}
	});

	it("is where a command started through it makes its temporary files, and is gone when the command ends", () => {
		const run = spawnSync(process.execPath, [script, process.execPath, "-e", "const os = require('node:os'); const fs = require('node:fs'); fs.writeFileSync(os.tmpdir() + '/made.txt', 'x'); console.log(os.tmpdir()); process.exit(7);"], { encoding: "utf8" });
		assert.equal(run.status, 7);
		const used = run.stdout.trim();
		assert.match(used, /\/pi-claw-scratch\/run-[A-Za-z0-9]{6}$/);
		assert.equal(existsSync(used), false);
	});

	it("ends what the command left running before it removes the folder", () => {
		const notes = mkdtempSync(path.join(os.tmpdir(), "pi-claw-left-running-"));
		// A process of the run that goes on writing in the folder after the command has ended. It
		// holds none of the command's own output open, so that the command ends for whoever waits for it.
		const command = `(echo $BASHPID > "${notes}/pid"; while :; do mkdir -p "$TMPDIR/again" && date > "$TMPDIR/again/$RANDOM"; sleep 0.01; done) >/dev/null 2>&1 & while [ ! -s "${notes}/pid" ]; do sleep 0.01; done; echo "$TMPDIR"`;
		const run = spawnSync(process.execPath, [script, "bash", "-c", command], { encoding: "utf8" });
		const pid = Number(readFileSync(path.join(notes, "pid"), "utf8"));
		try {
			assert.equal(run.status, 0, run.stderr);
			assert.equal(alive(pid), false, "the process the command left is still running");
			pause(300);
			assert.equal(existsSync(run.stdout.trim()), false, "the folder was made again after it was removed");
		} finally {
			if (alive(pid)) process.kill(pid, "SIGKILL");
		}
	});

	it("ends a command that runs longer than it is given, with everything it started", () => {
		const started = Date.now();
		const run = spawnSync(process.execPath, [script, "bash", "-c", 'echo "$TMPDIR"; sleep 30 >/dev/null 2>&1 & sleep 30'], { encoding: "utf8", env: { ...process.env, PI_CLAW_SCRATCH_TIMEOUT_MS: "300" } });
		assert.equal(run.status, 124);
		assert.ok(Date.now() - started < 10_000, `${Date.now() - started} ms`);
		assert.equal(existsSync(run.stdout.trim()), false);
	});
});
