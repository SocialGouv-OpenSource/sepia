/**
 * The temporary directory a run of the tests is given, and its removal: only the folder made
 * for a run is ever removed, and nothing outside it is changed, whatever the run left behind.
 * And the decoy a run finds for the name `pi`: a run in which it was started fails, whatever
 * its command made of it, and the decoy is made in the folder the run holds, whatever stands
 * under a name by then; the tasks that run the tests go through the script that gives both.
 * A run says which launcher its tests start when the environment names one.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decoyPi, GONE_FROM_THE_STORE, goneFromTheStore, makeScratch, removeScratch, type Scratch, STARTED_A_BARE_PI } from "../scripts/scratch.mjs";

const script = path.join(import.meta.dirname, "../scripts/scratch.mjs");
/** A folder outside any run, with folders whose modes a removal must leave alone. */
function outside(): { folder: string; modes: () => string } {
	const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-not-a-run-"));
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
		assert.match(scratch.folder, /\/sepia-scratch\/run-[A-Za-z0-9]{6}$/);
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
		// Each link is removed as the link it is. The folders moved aside were not listed: the run's folder is not empty, and the removal fails, closed.
		assert.throws(() => removeScratch(scratch, turnIntoALink), /ENOTEMPTY|not empty/i);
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

	it("removes what the folder it holds holds, never what stands under its name: another folder put there while the run is removed keeps its files", () => {
		const scratch = makeScratch();
		writeFileSync(path.join(scratch.folder, "a.txt"), "x\n");
		mkdirSync(path.join(scratch.folder, "sub"));
		let swapped = false;
		// What a process the run left behind does once the removal has looked at the name of the run: it moves the run aside and puts another folder there.
		const putAnotherFolderThere = () => {
			if (swapped) return;
			swapped = true;
			renameSync(scratch.folder, `${scratch.folder}.moved`);
			mkdirSync(path.join(scratch.folder, "theirs"), { recursive: true });
			writeFileSync(path.join(scratch.folder, "theirs", "kept.txt"), "x\n");
		};
		assert.throws(() => removeScratch(scratch, putAnotherFolderThere), /no longer at/);
		assert.equal(swapped, true);
		assert.equal(existsSync(path.join(scratch.folder, "theirs", "kept.txt")), true);
		// The folder that was held, moved aside, is the one that was emptied.
		assert.deepEqual(readdirSync(`${scratch.folder}.moved`), []);
	});

	it("starts no run in a folder that is not the one it just made: another one put under the name before it is held", () => {
		const other = outside();
		let under = "";
		const putAnotherFolderThere = (made: string) => {
			under = made;
			renameSync(made, `${made}.made`);
			renameSync(other.folder, made);
		};
		assert.throws(() => makeScratch(putAnotherFolderThere), /is not the folder that was just made/);
		assert.equal(existsSync(path.join(under, "keep", "deeper", "file.txt")), true);
	});

	it("holds the folder of the runs once, and nothing of a run once it is removed", () => {
		const open = (): number => readdirSync("/proc/self/fd").length;
		removeScratch(makeScratch());
		const before = open();
		for (let round = 0; round < 5; round++) removeScratch(makeScratch());
		assert.equal(open(), before);
	});

	it("leaves a run that left a mount point in its folder as it is: what is mounted there is another place", { skip: spawnSync("unshare", ["-rm", "true"]).status !== 0 }, () => {
		// In a namespace where this user may mount: a folder of memory mounted in the run, with a file in it.
		const program = `
			import { execFileSync } from "node:child_process";
			import { existsSync, mkdirSync, writeFileSync } from "node:fs";
			import { makeScratch, removeScratch } from ${JSON.stringify(script)};
			const scratch = makeScratch();
			mkdirSync(scratch.folder + "/mounted");
			execFileSync("mount", ["-t", "tmpfs", "tmpfs", scratch.folder + "/mounted"]);
			writeFileSync(scratch.folder + "/mounted/kept.txt", "x");
			let said = "removed";
			try { removeScratch(scratch); } catch (error) { said = error.message; }
			console.log(JSON.stringify({ said, kept: existsSync(scratch.folder + "/mounted/kept.txt") }));
		`;
		const run = spawnSync("unshare", ["-rm", process.execPath, "--input-type=module", "-e", program], { encoding: "utf8" });
		const outcome = JSON.parse(run.stdout.trim().split("\n").pop() || "{}") as { said?: string; kept?: boolean };
		assert.match(outcome.said ?? run.stderr, /left a mount point in its folder/);
		assert.equal(outcome.kept, true);
	});

	it("starts no run where a link stands in the place of the folder that holds the runs", () => {
		const elsewhere = outside();
		const temporary = mkdtempSync(path.join(os.tmpdir(), "sepia-other-tmp-"));
		symlinkSync(elsewhere.folder, path.join(temporary, "sepia-scratch"));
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
		const temporary = mkdtempSync(path.join(os.tmpdir(), "sepia-other-tmp-"));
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
		assert.match(used, /\/sepia-scratch\/run-[A-Za-z0-9]{6}$/);
		assert.equal(existsSync(used), false);
	});

	it("is no part of a repository it stands in: git started in the run does not find the one above it", () => {
		// A test that runs git where it made no repository must not reach one around the run: a run whose
		// temporary directory lay in a work tree had a test commit what that work tree had staged.
		const repository = mkdtempSync(path.join(os.tmpdir(), "sepia-repository-around-"));
		assert.equal(spawnSync("git", ["init", "-q", repository]).status, 0);
		const { GIT_CEILING_DIRECTORIES: _inherited, ...environment } = process.env;
		const run = spawnSync(process.execPath, [script, "bash", "-c", 'mkdir "$TMPDIR/sub" && cd "$TMPDIR/sub" && LC_ALL=C git rev-parse --show-toplevel'], { encoding: "utf8", env: { ...environment, TMPDIR: repository } });
		assert.notEqual(run.status, 0, run.stdout);
		assert.match(run.stderr, /not a git repository/);
		assert.doesNotMatch(run.stdout, new RegExp(path.basename(repository)));
	});

	it("ends what the command left running before it removes the folder", () => {
		const notes = mkdtempSync(path.join(os.tmpdir(), "sepia-left-running-"));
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

	it("hands the command what a terminal sends: the command is in a group of its own, and a signal reaches it through the script alone", async () => {
		for (const signal of ["SIGTERM", "SIGQUIT", "SIGINT", "SIGHUP"] as const) {
			const notes = mkdtempSync(path.join(os.tmpdir(), "sepia-signals-"));
			const got = path.join(notes, "got");
			const command = `trap 'echo ${signal} > "${got}"; exit 3' ${signal.slice(3)}; echo "$TMPDIR $$"; while :; do sleep 0.05; done`;
			const child = spawn(process.execPath, [script, "bash", "-c", command], { stdio: ["ignore", "pipe", "inherit"] });
			const [folder, pid] = (await new Promise<string>((resolve) => child.stdout.once("data", (chunk: Buffer) => resolve(chunk.toString().trim())))).split(" ");
			try {
				child.kill(signal);
				// A script that does not hand the signal on does not end, or ends alone: neither is waited for.
				const status = await Promise.race([new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code))), new Promise<string>((resolve) => setTimeout(() => resolve("still running"), 5000).unref())]);
				assert.equal(status, 3, `${signal}: the status of the command, which ended on the signal it was handed`);
				assert.equal(readFileSync(got, "utf8").trim(), signal);
				assert.equal(existsSync(folder), false, signal);
			} finally {
				if (alive(Number(pid))) process.kill(Number(pid), "SIGKILL");
				child.kill("SIGKILL");
			}
		}
	});

	it("removes the folder and says so when the command cannot be started", () => {
		const temporary = mkdtempSync(path.join(os.tmpdir(), "sepia-other-tmp-"));
		const run = spawnSync(process.execPath, [script, path.join(temporary, "no-such-program")], { encoding: "utf8", env: { ...process.env, TMPDIR: temporary } });
		assert.equal(run.status, 127);
		assert.match(run.stderr, /Could not start/);
		assert.deepEqual(readdirSync(path.join(temporary, "sepia-scratch")), []);
	});

	it("does not call a command a signal ended a success", () => {
		const run = spawnSync(process.execPath, [script, "bash", "-c", "kill -KILL $$"], { encoding: "utf8" });
		assert.equal(run.status, 1);
	});

	it("ends a command that runs longer than it is given, with everything it started", () => {
		const started = Date.now();
		const run = spawnSync(process.execPath, [script, "bash", "-c", 'echo "$TMPDIR"; sleep 30 >/dev/null 2>&1 & sleep 30'], { encoding: "utf8", env: { ...process.env, SEPIA_SCRATCH_TIMEOUT_MS: "300" } });
		assert.equal(run.status, 124);
		assert.ok(Date.now() - started < 10_000, `${Date.now() - started} ms`);
		assert.equal(existsSync(run.stdout.trim()), false);
	});
});

describe("the name pi during a run", () => {
	/** A folder that holds a program of that name which answers and succeeds, as the PATH of a machine may. */
	const withAPi = (): string => {
		const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-a-pi-on-the-path-"));
		writeFileSync(path.join(folder, "pi"), "#!/bin/sh\necho 'the pi of the PATH answered'\n");
		chmodSync(path.join(folder, "pi"), 0o755);
		return folder;
	};
	const run = (command: string) => spawnSync(process.execPath, [script, "sh", "-c", command], { encoding: "utf8", env: { ...process.env, PATH: `${withAPi()}${path.delimiter}${process.env.PATH}` } });

	it("is a decoy, in front of whatever the PATH holds: it writes its start down and fails, and the run ends with a status of its own and says each start", () => {
		// The command does not care how its pi ended, and ends well.
		const started = run('pi --version; echo "the first ended with $?"; cd / && pi --mode rpc "a b" >/dev/null 2>&1; true');
		assert.equal(started.stdout, "the first ended with 99\n");
		assert.equal(started.status, STARTED_A_BARE_PI);
		assert.match(started.stderr, /^pi was started by its name alone during this run, 2 times: /m);
		assert.match(started.stderr, new RegExp(`^  pi --version \\(in ${process.cwd().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)\n  pi --mode rpc a b \\(in /\\)$`, "m"));
	});

	it("leaves a run that started no pi the status of its command, and says nothing", () => {
		const quiet = run("exit 7");
		assert.deepEqual([quiet.status, quiet.stdout, quiet.stderr], [7, "", ""]);
	});

	it("counts a run that took away what the decoy writes in as one that started it", () => {
		const scratch = makeScratch();
		try {
			const decoy = decoyPi(scratch);
			// The file the decoy made a moment ago, in the folder this test made for a run.
			unlinkSync(path.join(scratch.folder, "sepia-bare-pi", "starts"));
			assert.deepEqual(decoy.started(), ["(the file the decoy writes its starts in cannot be read: ENOENT)"]);
		} finally {
			removeScratch(scratch);
		}
	});

	it("is the whole PATH of a run that had none: no empty entry stands behind it, which a shell reads as the working directory", () => {
		const scratch = makeScratch();
		try {
			delete scratch.env.PATH;
			const decoy = decoyPi(scratch);
			assert.equal(decoy.env.PATH, decoy.env.SEPIA_BARE_PI_DECOY);
			assert.equal(decoy.env.PATH, path.join(scratch.folder, "sepia-bare-pi"));
			assert.deepEqual(decoy.started(), []);
		} finally {
			removeScratch(scratch);
		}
	});

	it("is made in the folder the run holds, never in what stands under the name of the run: a link put there before the decoy is made receives nothing, and no command is started behind it", () => {
		const theirs = mkdtempSync(path.join(os.tmpdir(), "sepia-not-a-run-"));
		const scratch = makeScratch();
		// What another process does once the folder of the run is made: it moves it aside and puts a link to a folder of its own under the name.
		renameSync(scratch.folder, `${scratch.folder}.moved`);
		symlinkSync(theirs, scratch.folder);
		let said = "a decoy was made";
		try {
			decoyPi(scratch);
		} catch (error) {
			said = (error as Error).message;
		}
		assert.deepEqual(readdirSync(theirs), []);
		// The folder that was held, moved aside, is the one that received the decoy.
		assert.deepEqual(readdirSync(`${scratch.folder}.moved`), ["sepia-bare-pi"]);
		assert.deepEqual(readdirSync(path.join(`${scratch.folder}.moved`, "sepia-bare-pi")).sort(), ["pi", "starts"]);
		assert.match(said, /^The folder made for this run is no longer at .*: no command is started with names that lead elsewhere$/);
	});

	it("is made new, through its folder as the folder it is: a link put in the place of that folder, and a link put in it under the name of a file of the decoy, lead nowhere", () => {
		const elsewhere = mkdtempSync(path.join(os.tmpdir(), "sepia-not-a-run-"));
		const kept = path.join(elsewhere, "kept.txt");
		writeFileSync(kept, "x\n");
		const folderOf = (scratch: Scratch): string => path.join(scratch.folder, "sepia-bare-pi");
		// What another process does once the folder of the decoy is made: it puts a link to a folder of its own in its place.
		const first = makeScratch();
		const putALinkThere = () => {
			rmdirSync(folderOf(first));
			symlinkSync(elsewhere, folderOf(first));
		};
		assert.throws(() => decoyPi(first, putALinkThere), /ENOTDIR/);
		assert.deepEqual(readdirSync(elsewhere), ["kept.txt"]);
		removeScratch(first);
		// Or it puts in that folder, under the name of the file of starts, a link to a file of its own.
		const second = makeScratch();
		assert.throws(() => decoyPi(second, () => symlinkSync(kept, path.join(folderOf(second), "starts"))), /EEXIST/);
		assert.equal(readFileSync(kept, "utf8"), "x\n");
		removeScratch(second);
		assert.deepEqual(readdirSync(elsewhere), ["kept.txt"]);
	});

	it("is made for a run this script made, and for nothing else: no object that names a folder gets one", () => {
		const scratch = makeScratch();
		try {
			assert.throws(() => decoyPi({ folder: scratch.folder, env: scratch.env }), /^Error: Not a folder made for a run: no decoy is made for it$/);
			assert.deepEqual(readdirSync(scratch.folder), []);
		} finally {
			removeScratch(scratch);
		}
	});
});

describe("a PATH that names folders of the nix store that are gone", () => {
	/** A hash as nix writes one: 32 characters of its alphabet. */
	const hashOf = (seed: number): string => {
		const alphabet = "0123456789abcdfghijklmnpqrsvwxyz";
		let state = seed * 2654435761 + 1;
		let hash = "";
		for (let at = 0; at < 32; at++) {
			state ^= state << 13;
			state ^= state >>> 17;
			state ^= state << 5;
			hash += alphabet[(state >>> 0) % alphabet.length];
		}
		return hash;
	};
	/** A folder of the store no one made: the hash of a random number. */
	const goneFolder = (name: string): string => `/nix/store/${hashOf(Math.floor(Math.random() * 2 ** 31))}-${name}`;

	it("is told by its entries: a folder of the store not there, with or without a folder below it, each once and in order; nothing else", () => {
		// What the PATH may hold, each kind with whether the check names it; `there` holds the folders that stand.
		const present = Array.from({ length: 4 }, (_, n) => `/nix/store/${hashOf(n + 1)}-present-${n}/bin`);
		const goneEntries = Array.from({ length: 4 }, (_, n) => `/nix/store/${hashOf(n + 100)}-coreutils-${n}/bin`);
		const goneWithoutBin = Array.from({ length: 3 }, (_, n) => `/nix/store/${hashOf(n + 200)}-gawk-${n}`);
		const goneDeeper = [`/nix/store/${hashOf(300)}-grep/libexec/bin`];
		// Not there either, and none of them a folder of the store.
		const elsewhere = ["/opt/gone/bin", "relative/bin", `nix/store/${hashOf(400)}-relative/bin`, "/nix/store", "/nix/store/", `/nix/storex/${hashOf(401)}-x/bin`, `/nix/store/${hashOf(402).slice(1)}-short/bin`, `/nix/store/${hashOf(403)}x-long/bin`, `/nix/store/${hashOf(404)}`, `//nix/store/${hashOf(405)}-twice/bin`, "~/bin", "."];
		const kinds = [...present, ...goneEntries, ...goneWithoutBin, ...goneDeeper, ...elsewhere, ""];
		const named = new Set([...goneEntries, ...goneWithoutBin, ...goneDeeper]);
		const there = (entry: string): boolean => present.includes(entry);
		let state = 7;
		const next = (): number => {
			state ^= state << 13;
			state ^= state >>> 17;
			state ^= state << 5;
			return state >>> 0;
		};
		let seenNamed = 0;
		let seenNone = 0;
		for (let round = 0; round < 2000; round++) {
			const entries = Array.from({ length: next() % 9 }, () => kinds[next() % kinds.length] as string);
			const expected: string[] = [];
			for (const entry of entries) if (named.has(entry) && !expected.includes(entry)) expected.push(entry);
			assert.deepEqual(goneFromTheStore(entries.join(path.delimiter), there), expected, JSON.stringify(entries));
			if (expected.length > 0) seenNamed++;
			else seenNone++;
		}
		assert.ok(seenNamed > 200 && seenNone > 200, `${seenNamed} named, ${seenNone} not`);
		assert.deepEqual(goneFromTheStore(undefined, there), []);
		assert.deepEqual(goneFromTheStore("", there), []);
	});

	it("asks the disk by default: a folder of the store no one made is gone, one the PATH of this run finds is not", () => {
		const gone = `${goneFolder("findutils")}/bin`;
		assert.deepEqual(goneFromTheStore([gone, os.tmpdir(), "/opt/sepia-no-such-folder/bin"].join(path.delimiter)), [gone]);
		const standing = (process.env.PATH ?? "").split(path.delimiter).filter((entry) => /^\/nix\/store\/[0-9a-z]{32}-/.test(entry) && existsSync(entry));
		if (standing.length === 0) return;
		assert.deepEqual(goneFromTheStore(standing.join(path.delimiter)), []);
	});

	it("ends the run with a status of its own and the cure, before anything is made or started", () => {
		const temporary = mkdtempSync(path.join(os.tmpdir(), "sepia-other-tmp-"));
		const marker = path.join(temporary, "started");
		const gone = [`${goneFolder("coreutils-9.12")}/bin`, goneFolder("gnused-4.9")];
		const run = spawnSync(process.execPath, [script, "sh", "-c", `echo x > "${marker}"`], { encoding: "utf8", env: { ...process.env, TMPDIR: temporary, PATH: [gone[0], "/opt/sepia-no-such-folder/bin", process.env.PATH, gone[1]].join(path.delimiter) } });
		assert.equal(run.status, GONE_FROM_THE_STORE);
		assert.equal(GONE_FROM_THE_STORE, 69);
		assert.equal(run.stdout, "");
		assert.match(run.stderr, /^The PATH of this run names folders of the nix store that are gone:\n/);
		assert.ok(run.stderr.includes(`\n  ${gone[0]}\n  ${gone[1]}\n`), run.stderr);
		assert.doesNotMatch(run.stderr, /sepia-no-such-folder/);
		assert.ok(run.stderr.includes("set `.devbox/.nix-print-dev-env-cache` aside, then run devbox again"), run.stderr);
		assert.equal(existsSync(marker), false, "the command ran");
		assert.equal(existsSync(path.join(temporary, "sepia-scratch")), false, "a folder was made for the run");
	});

	it("leaves a run whose PATH names other folders that are not there to its command", () => {
		const run = spawnSync(process.execPath, [script, "sh", "-c", "exit 7"], { encoding: "utf8", env: { ...process.env, PATH: ["/opt/sepia-no-such-folder/bin", `nix/store/${hashOf(9)}-relative/bin`, "", process.env.PATH].join(path.delimiter) } });
		assert.deepEqual([run.status, run.stderr], [7, ""]);
	});
});

describe("the launcher SEPIA_PI_UNDER_TEST names", () => {
	it("is said once by a run, on its error output: a run inside it does not say it again, and a run with no launcher named says nothing", () => {
		// The environment of a run that is inside no other, and names no launcher.
		const { SEPIA_BARE_PI_DECOY: _decoy, SEPIA_PI_UNDER_TEST: _launcher, ...plain } = process.env;
		const launcher = "/a launcher/named for\nthis test";
		const says = `SEPIA_PI_UNDER_TEST is set: the pi a test or a script of this run starts is the launcher ${JSON.stringify(launcher)}\n`;
		const command = ["sh", "-c", "exit 7"];
		const named = spawnSync(process.execPath, [script, ...command], { encoding: "utf8", env: { ...plain, SEPIA_PI_UNDER_TEST: launcher } });
		assert.deepEqual([named.status, named.stdout, named.stderr], [7, "", says]);
		// The command of the run is a run of its own.
		const inside = spawnSync(process.execPath, [script, process.execPath, script, ...command], { encoding: "utf8", env: { ...plain, SEPIA_PI_UNDER_TEST: launcher } });
		assert.deepEqual([inside.status, inside.stdout, inside.stderr], [7, "", says]);
		const none = spawnSync(process.execPath, [script, process.execPath, script, ...command], { encoding: "utf8", env: plain });
		assert.deepEqual([none.status, none.stdout, none.stderr], [7, "", ""]);
	});
});

describe("the tasks that run the tests, or a check that starts a pi,", () => {
	it("go through the script of a run, each of them: the run has a folder of its own and the decoy", () => {
		const commands = readFileSync(path.join(import.meta.dirname, "../Taskfile.yml"), "utf8")
			.split("\n")
			.filter((line) => /^\s+- /.test(line))
			.map((line) => line.replace(/^\s+- /, ""));
		// What runs tests, generated lines, sessions, or pi behind a proxy.
		const runs = commands.filter((command) => /node\b.* --test\b|test\/guarantee\/run\.ts|test\/real\/sessions\.ts|scripts\/egress\.mjs/.test(command));
		assert.equal(runs.length, 7, `the tasks that run the tests were not found: ${JSON.stringify(runs)}`);
		for (const command of runs) {
			const launch = command.replace(/^SEPIA_FULL_GUARANTEE_FOLLOWS={{shellQuote \.FULL_FOLLOWS}} /, "");
			assert.ok(launch.startsWith("node scripts/scratch.mjs node "), command);
		}
	});
});
