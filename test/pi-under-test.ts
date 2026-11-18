/**
 * The pi the tests and the scripts of this repository start: the one definition. Every start
 * of a pi is made of what `piStart` gives: the program, its arguments, and the same as a line
 * of a shell.
 *
 * The pi is the one this repository pins, through `bin/pi`. `PI_CLAW_PI_UNDER_TEST` names
 * another launcher by an absolute path: the same suites then run through that one.
 *
 * That no test and no script starts a pi otherwise is held by the runs themselves: a run of
 * the tests finds a decoy for the name `pi` first on its PATH (scripts/scratch.mjs), and
 * fails when the decoy was started.
 */
import { accessSync, constants, type Stats, statSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { OUT_OF_REACH } from "../scripts/standalone-gate.mjs";

/** This checkout. */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The root the end-to-end tests hand this package to a pi from: what the settings file of a
 * sandbox lists under `packages`, what `-e` is given, what a test copies. An agent directory
 * that scripts/apply.ts makes (the egress script, the sessions against a real model) lists the
 * checkout that script is in, whatever this says.
 */
export const PACKAGE_ROOT = REPO_ROOT;

/** The launcher of this repository: the pi that package.json pins. */
const REPO_PI = path.join(REPO_ROOT, "bin", "pi");

/**
 * Whether the launcher under test brings this package itself. The carrier does: it hands pi the
 * package of its store. A sandbox that listed the checkout as well would be two roots, which a
 * session refuses — so the gate of the standalone binary says so, and the sandbox lists none.
 */
export const LAUNCHER_CARRIES_THE_PACKAGE = process.env.PI_CLAW_LAUNCHER_CARRIES_PACKAGE === "1";

/**
 * Whether this run is one where the pi this checkout pins cannot be started: the gate of the
 * standalone binary puts a decoy in the place of its programs (scripts/standalone-gate.mjs), and
 * a start of it fails the gate. A test of `bin/pi` itself leaves that part to `task check`.
 */
export const PINNED_PI_OUT_OF_REACH = process.env[OUT_OF_REACH] === "1";

/**
 * The launcher of the pi to start, as an environment asks for it. A launcher named there is
 * taken as it is named or not at all: a name that is no absolute path, or no file that can be
 * run, is an error, never a reason to start the repository's own pi in its place.
 */
export function piUnderTest(env: NodeJS.ProcessEnv = process.env): string {
	const named = env.PI_CLAW_PI_UNDER_TEST;
	if (named === undefined) return REPO_PI;
	if (!path.isAbsolute(named)) throw new Error(`PI_CLAW_PI_UNDER_TEST is ${JSON.stringify(named)}: the launcher of the pi under test is named by an absolute path`);
	const inPlace = "no pi is started in its place";
	let found: Stats;
	try {
		found = statSync(named);
	} catch (error) {
		throw new Error(`PI_CLAW_PI_UNDER_TEST is ${JSON.stringify(named)}, which cannot be reached (${(error as NodeJS.ErrnoException).code}): ${inPlace}`);
	}
	if (!found.isFile()) throw new Error(`PI_CLAW_PI_UNDER_TEST is ${JSON.stringify(named)}, which is no file: ${inPlace}`);
	try {
		accessSync(named, constants.X_OK);
	} catch {
		throw new Error(`PI_CLAW_PI_UNDER_TEST is ${JSON.stringify(named)}, which this user may not run: ${inPlace}`);
	}
	return named;
}

/** The launcher the tests and the scripts of this process start. */
const LAUNCHER = piUnderTest();

/** Words as one line of a shell: each in single quotes. */
export function shellLine(words: readonly string[]): string {
	return words.map((word) => `'${word.replace(/'/g, "'\\''")}'`).join(" ");
}

/** A start of pi: what `spawn` takes, and the same as one line of a shell. */
export interface PiStart {
	program: string;
	args: string[];
	line: string;
}

/**
 * What starts the pi under test with these arguments. Every test and every script that starts
 * a pi takes the program and its arguments from here, whole: a launcher that has words of its
 * own gets them in this one place.
 */
export function piStart(args: readonly string[] = []): PiStart {
	return { program: LAUNCHER, args: [...args], line: shellLine([LAUNCHER, ...args]) };
}
