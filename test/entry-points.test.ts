/**
 * The programs of this repository that run only when they are the program node was started on.
 * node runs the file a link leads to, and keeps the link in the script it hands the program
 * (`process.argv[1]`): a program reached through a link is the same program, and runs.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { REPO_ROOT } from "./pi-under-test.ts";

/** The sources that decide by `process.argv[1]` whether they are the program node runs. */
function entryPoints(): string[] {
	const found: string[] = [];
	for (const folder of ["scripts", "gui", "bin", "extensions"]) {
		for (const entry of readdirSync(path.join(REPO_ROOT, folder), { recursive: true, withFileTypes: true })) {
			if (!entry.isFile() || !/\.(?:ts|mts|mjs|js)$/.test(entry.name)) continue;
			const file = path.join(entry.parentPath, entry.name);
			const text = readFileSync(file, "utf8");
			if (/process\.argv\[1\][^\n]*import\.meta\.url/.test(text)) found.push(path.relative(REPO_ROOT, file));
		}
	}
	return found.sort();
}

/** What a program with no arguments says it is: each ends with its usage. */
const USAGE = ["scripts/session-capsule.mjs", "scripts/language-assets.mjs", "scripts/deb.mjs", "scripts/elf.mjs", "scripts/payload.mjs", "scripts/scratch.mjs", "scripts/standalone-gate.mjs", "scripts/strict-package.mjs"];
const SERVER = "gui/server.ts";

it("knows every program that decides whether it is the one node runs", () => {
	assert.deepEqual(entryPoints(), [...USAGE, SERVER].sort());
});

it("runs a script of this repository reached through a link, as it runs by its own path", () => {
	const root = mkdtempSync(path.join(os.tmpdir(), "sepia-entry-points-"));
	const link = path.join(root, "checkout");
	symlinkSync(REPO_ROOT, link);
	for (const script of USAGE) {
		for (const program of [path.join(REPO_ROOT, script), path.join(link, script)]) {
			const run = spawnSync(process.execPath, [program], { cwd: root, env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, LANG: "C.UTF-8" }, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
			assert.equal(run.status, 2, `${program}: ${run.stderr}`);
			assert.match(run.stderr, /usage/i, program);
		}
	}
});

it("starts the checkout's GUI server reached through a link, as it starts by its own path", async () => {
	const root = mkdtempSync(path.join(os.tmpdir(), "sepia-entry-points-"));
	const link = path.join(root, "checkout");
	symlinkSync(REPO_ROOT, link);
	for (const program of [path.join(REPO_ROOT, SERVER), path.join(link, SERVER)]) {
		const child = spawn(process.execPath, [program, "--port", "0"], { cwd: root, env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, LANG: "C.UTF-8", PI_OFFLINE: "1" }, stdio: ["ignore", "pipe", "pipe"] });
		let output = "";
		let errors = "";
		child.stdout.on("data", (part) => { output += String(part); });
		child.stderr.on("data", (part) => { errors += String(part); });
		const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
		let closed: { code: number | null; signal: NodeJS.Signals | null } | undefined;
		void ended.then((result) => { closed = result; });
		const deadline = Date.now() + 60_000;
		while (closed === undefined && !/http:\/\/127\.0\.0\.1:\d+\/#/.test(output) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
		if (closed === undefined) child.kill("SIGTERM");
		const end = await ended;
		assert.match(output, /http:\/\/127\.0\.0\.1:\d+\/#/, `${program} printed no address: ${JSON.stringify({ end, output, errors })}`);
		assert.deepEqual(end, { code: 143, signal: null }, program);
	}
});
