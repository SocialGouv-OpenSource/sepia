#!/usr/bin/env node
/**
 * The gate of the standalone binary, run where the pi this checkout pins cannot be started.
 *
 *   node scripts/standalone-gate.mjs <folder> -- <command> [<argument>…]
 *
 * The command runs in a mount namespace of its own (bwrap, the whole file system bound as it
 * is) in which every program of pi's npm package is a decoy: the files its manifest names under
 * `bin`, which `bin/pi`, `node_modules/.bin` and npx start, and the entries it exports besides
 * the library itself, which the tests import. A start of the decoy writes its command line to
 * `<folder>/pinned-starts.log` and ends with status 97. The gate ends with the status of the
 * command, or with 3 when the decoy was started, whatever the command made of that start: a
 * test that started the pinned pi by a path of its own, where it meant the pi under test, is
 * seen even when its own assertions passed.
 *
 * The command is told by `PI_CLAW_PINNED_PI_OUT_OF_REACH=1`. The tests of `bin/pi` itself read
 * it and step aside: what they start is the pinned pi, and `task check` runs them.
 */

import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** The npm package of pi, as this repository pins it. */
export const PI_PACKAGE = "@earendil-works/pi-coding-agent";

/** The status of a gate in which the pinned pi was started. */
export const STARTED = 3;

/** The status a start of the decoy ends with. */
export const DECOY_STATUS = 97;

/** The variable that tells the command it runs where the pinned pi cannot be started. */
export const OUT_OF_REACH = "PI_CLAW_PINNED_PI_OUT_OF_REACH";

/** The files an entry of a manifest's `exports` names, by every condition but the types. */
function exportedFiles(target) {
	if (typeof target === "string") return [target];
	if (Array.isArray(target)) return target.flatMap(exportedFiles);
	if (target === null || typeof target !== "object") return [];
	return Object.entries(target).flatMap(([condition, value]) => (condition === "types" ? [] : exportedFiles(value)));
}

/** The programs of pi's package under a checkout, by the paths the kernel reaches, sorted. */
export function pinnedPrograms(root) {
	const folder = realpathSync(path.join(root, "node_modules", PI_PACKAGE));
	const manifest = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
	const named = typeof manifest.bin === "string" ? [manifest.bin] : Object.values(manifest.bin ?? {});
	for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
		if (subpath !== ".") named.push(...exportedFiles(target));
	}
	if (named.length === 0) throw new Error(`${path.join(folder, "package.json")} names no program`);
	return [...new Set(named.map((file) => realpathSync(path.resolve(folder, file))))].sort();
}

/** The text of the decoy: a node script, run or imported, that writes its start to the journal and ends. */
export function decoyText(journal) {
	return [
		"#!/usr/bin/env node",
		"// The pi this checkout pins, out of reach under the gate of the standalone binary.",
		`process.getBuiltinModule("node:fs").appendFileSync(${JSON.stringify(journal)}, JSON.stringify({ pid: process.pid, argv: process.argv }) + "\\n");`,
		'process.stderr.write("pi-claw: the pinned pi of the checkout was started under the gate of the standalone binary\\n");',
		`process.exit(${DECOY_STATUS});`,
		"",
	].join("\n");
}

/**
 * Runs the command where the programs of the checkout's pi are the decoy, and says how it
 * ended: its status, or STARTED once the decoy was started, with the starts the journal holds.
 */
export function gate({ root, folder, command, args = [], env = process.env, stdio = "inherit" }) {
	mkdirSync(folder, { recursive: true });
	const at = realpathSync(folder);
	const journal = path.join(at, "pinned-starts.log");
	const decoy = path.join(at, "pinned-decoy.js");
	writeFileSync(journal, "");
	writeFileSync(decoy, decoyText(journal));
	chmodSync(decoy, 0o755);
	const programs = pinnedPrograms(root);
	const binds = programs.flatMap((program) => ["--ro-bind", decoy, program]);
	const run = spawnSync("bwrap", ["--dev-bind", "/", "/", ...binds, "--", command, ...args], {
		stdio,
		env: { ...env, [OUT_OF_REACH]: "1" },
	});
	if (run.error) throw new Error(`bwrap could not be started: ${run.error.message}`);
	const starts = readFileSync(journal, "utf8").split("\n").filter((line) => line !== "");
	if (starts.length > 0) return { status: STARTED, starts, programs };
	return { status: run.status ?? 128 + constants.signals[run.signal], starts, programs };
}

function main(argv) {
	if (argv.length < 3 || argv[1] !== "--") {
		process.stderr.write("usage: standalone-gate.mjs <folder> -- <command> [<argument>…]\n");
		return 2;
	}
	const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
	const programs = pinnedPrograms(root);
	process.stderr.write(`standalone-gate: out of reach for this run, each in the place of a decoy: ${programs.join(", ")}\n`);
	const { status, starts } = gate({ root, folder: path.resolve(argv[0]), command: argv[2], args: argv.slice(3) });
	if (starts.length > 0) {
		const shown = starts.slice(0, 50).join("\n");
		process.stderr.write(`standalone-gate: the pi this checkout pins was started ${starts.length} time(s), where the pi under test was meant:\n${shown}\n`);
	}
	return status;
}

// node runs the file a link leads to, and keeps the link in the script it hands this one: the
// script is this program when it reaches this very file.
if (process.argv[1] !== undefined && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	process.exit(main(process.argv.slice(2)));
}
