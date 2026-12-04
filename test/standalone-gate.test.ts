/**
 * The gate of the standalone binary runs where the pi this checkout pins cannot be started:
 * every program of pi's package is a decoy for the time of the command, a start of it is
 * written down and ends the gate with a status of its own, and the library the tests import
 * stays as it is. Held on a checkout made for each case, and on this one.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as os from "node:os";
import * as path from "node:path";
import { DECOY_STATUS, OUT_OF_REACH, PI_PACKAGE, STARTED, gate, pinnedPrograms } from "../scripts/standalone-gate.mjs";
import { REPO_ROOT } from "./pi-under-test.ts";

const NO_BWRAP = spawnSync("bwrap", ["--version"]).error ? "bwrap is not on the PATH" : false;
const NODE = process.execPath;

interface Checkout {
	root: string;
	marks: string;
	program: string;
	rpc: string;
	library: string;
	linked: string;
}

/** A checkout of its own: pi's package with its program, a second entry and the library, each of which leaves a mark when it runs. */
function checkout(): Checkout {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-gate-")));
	const marks = path.join(root, "marks");
	const pkg = path.join(root, "node_modules", PI_PACKAGE);
	mkdirSync(path.join(pkg, "dist", "bundle"), { recursive: true });
	const manifest = {
		name: PI_PACKAGE,
		type: "module",
		bin: { pi: "dist/bundle/cli.js" },
		exports: { ".": { types: "./dist/index.d.ts", import: "./dist/index.js" }, "./rpc-entry": { types: "./dist/bundle/rpc-entry.d.ts", import: "./dist/bundle/rpc-entry.js" } },
	};
	writeFileSync(path.join(pkg, "package.json"), JSON.stringify(manifest));
	const marking = (name: string): string => `#!/usr/bin/env node\nprocess.getBuiltinModule("node:fs").appendFileSync(${JSON.stringify(marks)}, ${JSON.stringify(`${name}\n`)});\n`;
	const program = path.join(pkg, "dist", "bundle", "cli.js");
	const rpc = path.join(pkg, "dist", "bundle", "rpc-entry.js");
	const library = path.join(pkg, "dist", "index.js");
	writeFileSync(program, marking("program"), { mode: 0o755 });
	writeFileSync(rpc, marking("rpc"), { mode: 0o755 });
	writeFileSync(library, marking("library"));
	for (const types of ["index.d.ts", path.join("bundle", "rpc-entry.d.ts")]) writeFileSync(path.join(pkg, "dist", types), "export {};\n");
	mkdirSync(path.join(root, "node_modules", ".bin"));
	const linked = path.join(root, "node_modules", ".bin", "pi");
	symlinkSync(path.join("..", PI_PACKAGE, "dist", "bundle", "cli.js"), linked);
	return { root, marks, program, rpc, library, linked };
}

function marksOf(marks: string): string[] {
	return existsSync(marks) ? readFileSync(marks, "utf8").split("\n").filter((line) => line !== "") : [];
}

function run(root: string, command: string, args: string[] = []): ReturnType<typeof gate> {
	return gate({ root, folder: path.join(root, "gate"), command, args, stdio: "ignore" });
}

describe("the gate of the standalone binary", { skip: NO_BWRAP }, () => {
	it("names every program of pi's package and not its library: what its manifest names under bin, and the entries it exports besides itself, but their types", () => {
		const made = checkout();
		assert.deepEqual(pinnedPrograms(made.root), [made.program, made.rpc].sort());
	});

	it("ends with 3 when the pinned pi is started, by node on its program, by its link under node_modules/.bin or by its other entry, and none of them runs", () => {
		const made = checkout();
		const starts: [string, string[]][] = [
			[NODE, [made.program]],
			[made.linked, []],
			[NODE, [made.rpc]],
		];
		for (const [command, args] of starts) {
			const outcome = run(made.root, command, args);
			assert.equal(outcome.status, STARTED, [command, ...args].join(" "));
			assert.equal(outcome.starts.length, 1);
			assert.match(outcome.starts[0], /"argv":/);
		}
		assert.deepEqual(marksOf(made.marks), []);
	});

	it("ends with 3 when the command goes on as if the start had done what it should", () => {
		const made = checkout();
		const seen = path.join(made.root, "seen");
		const outcome = run(made.root, "sh", ["-c", `"$0" "$1"; echo $? > "$2"; exit 0`, NODE, made.program, seen]);
		assert.equal(outcome.status, STARTED);
		assert.equal(readFileSync(seen, "utf8").trim(), String(DECOY_STATUS));
	});

	it("leaves the library as it is: a test imports it, and it runs", () => {
		const made = checkout();
		const outcome = run(made.root, NODE, ["-e", `import(${JSON.stringify(made.library)})`]);
		assert.equal(outcome.status, 0);
		assert.deepEqual(marksOf(made.marks), ["library"]);
	});

	it("ends with the status of the command when nothing of the pinned pi was started, the signal that ended it included", () => {
		const made = checkout();
		assert.equal(run(made.root, "true").status, 0);
		assert.equal(run(made.root, NODE, ["-e", "process.exit(5)"]).status, 5);
		assert.equal(run(made.root, "sh", ["-c", "kill -TERM $$"]).status, 128 + 15);
		// bwrap itself ended by a signal: no status, which is no success.
		assert.equal(run(made.root, "sh", ["-c", "kill -KILL $PPID"]).status, 128 + 9);
	});

	it("tells the command that the pinned pi is out of reach", () => {
		const made = checkout();
		assert.equal(run(made.root, NODE, ["-e", `process.exit(process.env.${OUT_OF_REACH} === "1" ? 0 : 9)`]).status, 0);
	});

	it("starts each run with an empty journal: a start of the run before is not counted again", () => {
		const made = checkout();
		assert.equal(run(made.root, NODE, [made.program]).status, STARTED);
		assert.equal(run(made.root, "true").status, 0);
	});

	it("refuses the gate's substituted bootstrap before the launcher can execute it, while a direct start reaches the decoy", () => {
		const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-gate-here-"));
		const errorFile = path.join(folder, "launcher-error");
		const errors = openSync(errorFile, "w", 0o600);
		try {
			const outcome = gate({ root: REPO_ROOT, folder, command: NODE, args: [path.join(REPO_ROOT, "bin", "pi"), "--version"], stdio: ["ignore", "ignore", errors] });
			assert.equal(outcome.status, 1);
			assert.equal(outcome.starts.length, 0);
		} finally { closeSync(errors); }
		assert.match(readFileSync(errorFile, "utf8"), /SEPIA_SESSION_PATCH_ENTRY_MISMATCH/);
		const direct = gate({ root: REPO_ROOT, folder, command: NODE, args: [pinnedPrograms(REPO_ROOT)[0]], stdio: "ignore" });
		assert.equal(direct.status, STARTED);
		assert.equal(direct.starts.length, 1);
	});
});
