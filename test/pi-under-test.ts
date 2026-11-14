/**
 * The pi the tests and the scripts of this repository start, and the package that pi is
 * handed: the one definition. Whatever starts a pi takes its program from here, and whatever
 * names this package to a pi takes its root from here.
 *
 * The pi is the one this repository pins, through `bin/pi`. `PI_CLAW_PI_UNDER_TEST` names
 * another launcher by an absolute path: the same suites then run through that one.
 */
import { accessSync, constants, type Stats, statSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** This checkout. */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The root this package is loaded from by the pi under test: what a settings file lists under `packages`, what `-e` is given. */
export const PACKAGE_ROOT = REPO_ROOT;

/** The launcher of this repository: node on the pi that package.json pins. */
export const REPO_PI = path.join(REPO_ROOT, "bin", "pi");

/** A program and the arguments that come before any other. */
export interface PiCommand {
	command: string;
	args: string[];
}

/**
 * The pi to start, as an environment asks for it. A launcher named there is taken as it is
 * named or not at all: a name that is no absolute path, or no file that can be run, is an
 * error, never a reason to start the repository's own pi in its place.
 */
export function piUnderTest(env: NodeJS.ProcessEnv = process.env): PiCommand {
	const named = env.PI_CLAW_PI_UNDER_TEST;
	if (named === undefined) return { command: REPO_PI, args: [] };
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
	return { command: named, args: [] };
}

/** The pi the tests and the scripts start. */
export const PI_UNDER_TEST: PiCommand = piUnderTest();

/** A command as one line of a shell: each word in single quotes. */
export function shellLine(pi: PiCommand): string {
	return [pi.command, ...pi.args].map((word) => `'${word.replace(/'/g, "'\\''")}'`).join(" ");
}
