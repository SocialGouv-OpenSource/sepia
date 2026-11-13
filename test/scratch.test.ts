/**
 * The temporary directory a run of the tests is given, and its removal: only a folder made
 * for a run is ever removed.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { makeScratch, removeScratch } from "../scripts/scratch.mjs";

describe("the temporary directory of a run", () => {
	it("is made for the run and removed with what the run left, a folder that cannot be entered included", () => {
		const scratch = makeScratch();
		assert.equal(scratch.env.TMPDIR, scratch.folder);
		assert.match(scratch.folder, /\/pi-claw-scratch\/run-[A-Za-z0-9]{6}$/);
		mkdirSync(path.join(scratch.folder, "left", "closed"), { recursive: true });
		writeFileSync(path.join(scratch.folder, "left", "closed", "file.txt"), "x\n");
		chmodSync(path.join(scratch.folder, "left", "closed"), 0);
		// A folder whose name is no text, with one below it that cannot be entered either.
		const odd = Buffer.concat([Buffer.from(`${path.join(scratch.folder, "left")}${path.sep}`), Buffer.from([0xfe])]);
		mkdirSync(Buffer.concat([odd, Buffer.from(`${path.sep}closed`)]), { recursive: true });
		chmodSync(Buffer.concat([odd, Buffer.from(`${path.sep}closed`)]), 0);
		removeScratch(scratch.folder);
		assert.equal(existsSync(scratch.folder), false);
	});

	it("removes nothing that it did not make: another folder, one named otherwise, a link in the place of one", () => {
		// Folders of this test's own: were the check to give way, nothing else could go.
		const other = mkdtempSync(path.join(os.tmpdir(), "pi-claw-not-a-run-"));
		writeFileSync(path.join(other, "kept.txt"), "x\n");
		assert.throws(() => removeScratch(other), /Not a folder made for a run/);
		const scratch = makeScratch();
		const beside = path.join(path.dirname(scratch.folder), "kept-by-this-test");
		mkdirSync(beside, { recursive: true });
		assert.throws(() => removeScratch(beside), /Not a folder made for a run/);
		const link = path.join(path.dirname(scratch.folder), "run-Linked");
		if (!existsSync(link)) symlinkSync(other, link);
		assert.throws(() => removeScratch(link), /Not a folder made for a run/);
		assert.throws(() => removeScratch(path.join(scratch.folder, "..", "..")), /Not a folder made for a run/);
		assert.equal(existsSync(path.join(other, "kept.txt")), true);
		assert.equal(existsSync(beside), true);
		removeScratch(scratch.folder);
	});

	it("is where a command started through it makes its temporary files, and is gone when the command ends", () => {
		const run = spawnSync(process.execPath, [path.join(import.meta.dirname, "../scripts/scratch.mjs"), process.execPath, "-e", "const os = require('node:os'); const fs = require('node:fs'); fs.writeFileSync(os.tmpdir() + '/made.txt', 'x'); console.log(os.tmpdir()); process.exit(7);"], { encoding: "utf8" });
		assert.equal(run.status, 7);
		const used = run.stdout.trim();
		assert.match(used, /\/pi-claw-scratch\/run-[A-Za-z0-9]{6}$/);
		assert.equal(existsSync(used), false);
	});
});
