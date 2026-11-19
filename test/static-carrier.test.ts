/**
 * The carrier is one static file: a binary that names a program interpreter (`PT_INTERP`) starts
 * only where that loader stands, and one built under devbox named nix's. `scripts/elf.mjs` reads
 * the interpreter a program names, and `task standalone` refuses a carrier that names one.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { interpreterOf } from "../scripts/elf.mjs";

const ROOT = path.join(import.meta.dirname, "..");

/** A Go program built in a folder of the test's own, with cgo on or off. It imports os/user, which links the C library when cgo is on. */
function goProgram(cgo: boolean): string {
	const folder = mkdtempSync(path.join(os.tmpdir(), "pi-claw-static-"));
	writeFileSync(path.join(folder, "go.mod"), "module probe\n\ngo 1.22\n");
	writeFileSync(path.join(folder, "main.go"), 'package main\n\nimport (\n\t"fmt"\n\t"os/user"\n)\n\nfunc main() {\n\tu, err := user.Current()\n\tfmt.Println(u, err)\n}\n');
	const out = path.join(folder, "probe");
	// No version-control stamp: a `.git` some other program left above the temporary directory
	// would make the build ask git about a repository that is none of this test's.
	const built = spawnSync("go", ["build", "-buildvcs=false", "-C", folder, "-o", out, "."], { encoding: "utf8", env: { ...process.env, CGO_ENABLED: cgo ? "1" : "0" } });
	assert.equal(built.status, 0, built.stderr);
	return out;
}

describe("the program interpreter a binary names (scripts/elf.mjs)", () => {
	it("is named for a program built to be handed to the dynamic loader", () => {
		// node of the tools, and a Go program built with cgo, link the C library dynamically.
		assert.match(interpreterOf(process.execPath) ?? "", /\/ld-linux-x86-64\.so\.2$/);
		assert.match(interpreterOf(goProgram(true)) ?? "", /\/ld-linux-x86-64\.so\.2$/);
	});

	it("is none for a Go program built with cgo off", () => {
		assert.equal(interpreterOf(goProgram(false)), undefined);
	});

	it("is not read from a file that is no 64-bit ELF program", () => {
		const folder = mkdtempSync(path.join(os.tmpdir(), "pi-claw-static-"));
		const script = path.join(folder, "script");
		writeFileSync(script, "#!/bin/sh\necho hi\n");
		assert.throws(() => interpreterOf(script), /is no 64-bit little-endian ELF file/);
	});
});

describe("task standalone", () => {
	it("builds the carrier with cgo off, then refuses one that names a program interpreter", () => {
		const taskfile = readFileSync(path.join(ROOT, "Taskfile.yml"), "utf8");
		const task = taskfile.slice(taskfile.indexOf("\n  standalone:\n"), taskfile.indexOf("\n  check:standalone:\n"));
		const commands = task.split("\n").filter((line) => line.trimStart().startsWith("- "));
		const build = commands.findIndex((line) => line.includes("go build -C carrier"));
		assert.notEqual(build, -1, task);
		assert.match(commands[build], /^\s*- env CGO_ENABLED=0 go build -C carrier /);
		assert.equal(commands[build + 1]?.trim(), "- node scripts/elf.mjs static {{.CARRIER}}");
	});
});
