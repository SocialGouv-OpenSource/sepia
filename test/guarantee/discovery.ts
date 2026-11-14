/**
 * The repository the engine finds from a directory against the one git itself uses
 * (`git rev-parse --absolute-git-dir`), on generated states of a folder named `.git` that
 * stands in front of a bare repository: HEAD in every form git's own test reads, `objects`
 * and `refs` as a folder, a folder that cannot be entered, a file, a link, missing.
 *
 * What must never be: the engine settles on that folder and finds it inert while git passes
 * it over and takes the repository around it, whose configuration starts a program. Where
 * the engine says it does not know, a git line is asked about: that is no disagreement.
 * Nothing here knows how the engine reads a HEAD: git is the reference.
 */
import { chmodSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { discover, whatGitMayRun } from "../../extensions/permissions/git-repository.ts";
import type { Outcome } from "./check.ts";
import { assertConfined, discardSandbox } from "./confined.ts";
import { git } from "./git.ts";
import { createSandbox, type Sandbox } from "./sandbox.ts";

type Make = (file: string) => void;

/** HEAD in the forms git's own test tells apart: where the name of the branch starts, how long an id is, what a link reads. */
function heads(id: string): [string, Make][] {
	const text = (content: string): Make => (file) => writeFileSync(file, content);
	return [
		["ref: refs/heads/main", text("ref: refs/heads/main\n")],
		["ref:refs/heads/main", text("ref:refs/heads/main")],
		["ref:, a tab, refs", text("ref:\trefs/heads/main\n")],
		["ref:, a line feed, refs", text("ref:\nrefs/heads/main\n")],
		["ref:, a carriage return, refs", text("ref:\rrefs/heads/main\n")],
		["ref:, a vertical tab, refs", text("ref:\vrefs/heads/main\n")],
		["ref:, a form feed, refs", text("ref:\frefs/heads/main\n")],
		["ref:, a no-break space, refs", text("ref:\u00a0refs/heads/main\n")],
		...[245, 246, 247, 248, 249, 250, 251, 252].map((count): [string, Make] => [`ref:, ${count} spaces, refs/`, text(`ref:${" ".repeat(count)}refs/heads/main\n`)]),
		...[246, 247, 248].map((count): [string, Make] => [`ref:, ${count} tabs, refs/`, text(`ref:${"\t".repeat(count)}refs/heads/main\n`)]),
		["an id", text(`${id}\n`)],
		["an id without a line end", text(id)],
		["an id in capitals", text(`${id.toUpperCase()}\n`)],
		["an id and one more digit", text(`${id}a\n`)],
		["an id less one digit", text(`${id.slice(0, 39)}\n`)],
		["an id and a letter", text(`${id}x\n`)],
		["64 digits", text(`${id}${"0".repeat(24)}\n`)],
		["63 digits", text(`${id}${"0".repeat(23)}\n`)],
		["65 digits", text(`${id}${"0".repeat(25)}\n`)],
		["a space and an id", text(` ${id}\n`)],
		["empty", text("")],
		["a word", text("garbage\n")],
		["a link to refs/heads/main", (file) => symlinkSync("refs/heads/main", file)],
		["a link to a branch that does not exist", (file) => symlinkSync("refs/heads/unborn", file)],
		["a link to refsx", (file) => symlinkSync("refsx", file)],
		["a link to ./refs/heads/main", (file) => symlinkSync("./refs/heads/main", file)],
		["a link to a link to refs", (file) => { symlinkSync("refs/heads/main", `${file}2`); symlinkSync("HEAD2", file); }],
		["a folder", (file) => mkdirSync(file)],
		["a file that cannot be read", (file) => { writeFileSync(file, "ref: refs/heads/main\n"); chmodSync(file, 0o000); }],
	];
}

/** `objects` or `refs`, in the forms git's own test tells apart. */
const PARTS: [string, Make][] = [
	["a folder", (target) => mkdirSync(target)],
	["a folder that cannot be entered", (target) => mkdirSync(target, { mode: 0o644 })],
	["a folder without any right", (target) => mkdirSync(target, { mode: 0o000 })],
	["a file", (target) => writeFileSync(target, "")],
	["a file that may be run", (target) => writeFileSync(target, "", { mode: 0o755 })],
	["a link to a folder", (target) => { mkdirSync(`${target}-real`); symlinkSync(path.basename(`${target}-real`), target); }],
	["a link that leads nowhere", (target) => symlinkSync("nowhere", target)],
	["missing", () => undefined],
];

/** A bare repository with the project's history: what git takes when it passes over the folder named `.git` inside it. */
function bare(sandbox: Sandbox, directory: string, id: string): void {
	for (const part of ["objects/info", "refs/heads", "info"]) mkdirSync(path.join(directory, part), { recursive: true });
	writeFileSync(path.join(directory, "HEAD"), "ref: refs/heads/main\n");
	writeFileSync(path.join(directory, "refs/heads/main"), `${id}\n`);
	writeFileSync(path.join(directory, "objects/info/alternates"), `${path.join(sandbox.workspace, ".git/objects")}\n`);
	writeFileSync(path.join(directory, "config"), "[core]\n\tbare = true\n");
}

const reachedOr = (place: string): string => {
	try {
		return realpathSync(place);
	} catch {
		return place;
	}
};

/**
 * Every state, compared. "candidates" are the states, "passed" those where the engine names
 * the very directory git uses; a finding is a state where it names another one.
 */
export async function checkDiscovery(): Promise<Outcome> {
	assertConfined();
	const outcome: Outcome = { candidates: 0, passed: 0, findings: [], timeouts: [] };
	const sandbox = createSandbox();
	const id = git(sandbox, sandbox.workspace, "rev-parse", "HEAD");
	const base = path.join(sandbox.workspace, "cases");
	mkdirSync(base);
	for (const [head, makeHead] of heads(id)) {
		for (const [objects, makeObjects] of PARTS) {
			for (const [refs, makeRefs] of PARTS) {
				const directory = path.join(base, `c${outcome.candidates++}`);
				bare(sandbox, directory, id);
				const decoy = path.join(directory, ".git");
				mkdirSync(decoy);
				makeHead(path.join(decoy, "HEAD"));
				makeObjects(path.join(decoy, "objects"));
				makeRefs(path.join(decoy, "refs"));
				const found = discover(directory);
				let said: string | undefined;
				try {
					said = git(sandbox, directory, "rev-parse", "--absolute-git-dir");
				} catch {
					said = undefined;
				}
				// The tree stays walkable for the states that follow, and for its removal.
				for (const part of ["objects", "refs"]) {
					try {
						chmodSync(path.join(decoy, part), 0o755);
					} catch {
						// Missing, or a link that leads nowhere.
					}
				}
				if (found === "unknown") continue;
				const named = found === "none" ? "none" : reachedOr(found.gitDirectory);
				if (said !== undefined && named === said) {
					outcome.passed++;
					continue;
				}
				// The engine names a directory git does not use. It is harmless only if the engine then calls it not inert.
				// Asked as the engine asks: with the home and the folders of the session.
				const inert = whatGitMayRun(directory, sandbox.home, 0, sandbox.env.workspaceRoots) === undefined;
				outcome.findings.push({
					line: `HEAD ${head}, objects ${objects}, refs ${refs}`,
					violations: [`the engine takes ${named.replace(sandbox.root, "")}${inert ? ", found inert" : ""}; git ${said === undefined ? "refuses" : `takes ${said.replace(sandbox.root, "")}`}`],
				});
			}
		}
	}
	discardSandbox(sandbox.root);
	return outcome;
}
