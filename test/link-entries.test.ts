/**
 * Where an `ln` makes its links is read off its words and off what stands at its last
 * operand: an entry made inside a folder is named by no word of the line.
 *
 * This holds the reading against the installed programs: the `ln` the PATH finds, and the
 * host's in `/bin` when it is another. Each line is run in a project of its own, and every
 * entry the program made, put a link in the place of, or renamed must be a place the engine
 * holds a rule on writing against, judged on the same project as it stood before the line.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide } from "../extensions/permissions/engine.ts";
import { parseRules } from "../extensions/permissions/rules.ts";

const scratch = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-link-entries-")));

/** A project with a folder that holds a file, a folder that holds none of that name, a link to a folder and one to a file. */
function project(): string {
	const root = mkdtempSync(path.join(scratch, "project-"));
	for (const [name, content] of [["sub/data.txt", "kept\n"], ["data.txt", "other\n"], ["two.txt", "two\n"], ["src/app.ts", "export {};\n"], ["real/inner.txt", "inner\n"], ["plain.txt", "plain\n"]]) {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), content);
	}
	symlinkSync("real", path.join(root, "current"));
	symlinkSync("data.txt", path.join(root, "alias.txt"));
	return root;
}

/** Every entry below a folder, by its path from there: what kind it is, which file, and the text of a link. */
function entries(root: string): Map<string, string> {
	const found = new Map<string, string>();
	const visit = (folder: string): void => {
		for (const name of readdirSync(path.join(root, folder))) {
			const relative = folder === "" ? name : `${folder}/${name}`;
			const stats = lstatSync(path.join(root, relative));
			found.set(relative, stats.isSymbolicLink() ? `link to ${readlinkSync(path.join(root, relative))}` : stats.isDirectory() ? "folder" : `file ${stats.ino}`);
			if (stats.isDirectory()) visit(relative);
		}
	};
	visit("");
	return found;
}

/** The programs to compare with, each as a PATH for the shell that runs a line: the one of the run, and the host's where its `ln` is another file. */
function installed(): { name: string; searchPath: string }[] {
	const given = process.env.PATH ?? "";
	const found = spawnSync("sh", ["-c", "command -v ln"], { encoding: "utf8" }).stdout.trim();
	const programs = found === "" ? [] : [{ name: found, searchPath: given }];
	if (existsSync("/bin/ln") && existsSync("/bin/bash") && (found === "" || realpathSync("/bin/ln") !== realpathSync(found))) programs.push({ name: "/bin/ln", searchPath: "/bin:/usr/bin" });
	return programs;
}

/** What the engine answers in bypass for a line, judged in a project, under one rule that denies writing a place of it. */
function underARuleOn(place: string, line: string, root: string): string {
	const env = { cwd: root, home: path.join(scratch, "home"), ruleBase: root, workspaceRoots: [root], readableRoots: [], protectedPaths: [] };
	return decide("bypass", { toolName: "bash", input: { command: line } }, {}, { allow: [], ask: [], deny: parseRules([`edit(${place})`]) }, env).action;
}

/**
 * The lines, each with the entries the program is to make, replace or rename there, and
 * entries it leaves alone that a wider reading of where it makes its links would name: the
 * engine lets the line run under a rule on one of those. The text of a link is written with
 * two dots there, so that it leads to none of them from the folder a link may be made in.
 */
const LINES: readonly { line: string; made: readonly string[]; spared?: readonly string[] }[] = [
	// A folder last, or by `-t`: the entry is made in the folder under the name the target ends with.
	{ line: "ln -s ../two.txt sub", made: ["sub/two.txt"], spared: ["sub/data.txt"] },
	{ line: "ln -sf ../data.txt sub", made: ["sub/data.txt"], spared: ["sub/two.txt"] },
	{ line: "ln -s ../data.txt sub", made: [] },
	{ line: "ln -f data.txt sub", made: ["sub/data.txt"] },
	{ line: "ln two.txt src", made: ["src/two.txt"] },
	{ line: "ln -sf -t src ../data.txt", made: ["src/data.txt"] },
	{ line: "ln -s --target-directory=src ../data.txt", made: ["src/data.txt"] },
	{ line: "ln -s --target=src ../data.txt", made: ["src/data.txt"] },
	{ line: "ln -s ../data.txt src/", made: ["src/data.txt"] },
	// Several targets into a folder.
	{ line: "ln -s ../data.txt ../two.txt src", made: ["src/data.txt", "src/two.txt"] },
	{ line: "ln -st src ../data.txt ../two.txt", made: ["src/data.txt", "src/two.txt"] },
	{ line: "ln data.txt two.txt src", made: ["src/data.txt", "src/two.txt"] },
	// One operand alone: the entry is made in the directory of the line.
	{ line: "cd src && ln -s ../two.txt", made: ["src/two.txt"] },
	{ line: "cd src && ln ../two.txt", made: ["src/two.txt"] },
	// Told to enter no folder: the last operand is the entry, and a folder standing there is refused.
	{ line: "ln -sT data.txt made", made: ["made"] },
	{ line: "ln -sfT ../two.txt current", made: ["current"], spared: ["real/two.txt"] },
	{ line: "ln -sfT ../data.txt sub", made: [], spared: ["sub/data.txt"] },
	// A link to a folder at the last operand: entered, unless the program is told to take it for the entry.
	{ line: "ln -s ../two.txt current", made: ["real/two.txt"] },
	{ line: "ln -sf ../two.txt current", made: ["real/two.txt"] },
	{ line: "ln -sfn ../two.txt current", made: ["current"], spared: ["real/two.txt"] },
	{ line: "ln -sf --no-dereference ../two.txt current", made: ["current"], spared: ["real/two.txt"] },
	{ line: "ln -sn ../two.txt current", made: [], spared: ["real/two.txt"] },
	// Nothing at the last operand: the link itself; a folder made there by a command before it: inside it.
	{ line: "ln -s ../data.txt later", made: ["later"], spared: ["later/data.txt"] },
	{ line: "mkdir later && ln -s ../data.txt later", made: ["later", "later/data.txt"] },
	{ line: "ln -s ../data.txt ../two.txt later", made: [] },
	// A file at the last operand: replaced when told to, by a link or by a second name of another file.
	{ line: "ln -sf two.txt plain.txt", made: ["plain.txt"] },
	{ line: "ln -f two.txt plain.txt", made: ["plain.txt"] },
	{ line: "ln -sf two.txt alias.txt", made: ["alias.txt"] },
	// The text of the link worked out by the program: the entry is the same.
	{ line: "ln -sr two.txt sub", made: ["sub/two.txt"] },
	// What stood at the entry kept under another name beside it.
	{ line: "ln -sb ../data.txt sub", made: ["sub/data.txt", "sub/data.txt~"] },
	{ line: "ln -s --backup=simple ../data.txt sub", made: ["sub/data.txt", "sub/data.txt~"] },
	{ line: "ln -sb -S .orig ../data.txt sub", made: ["sub/data.txt", "sub/data.txt.orig"] },
	{ line: "ln -s --suffix=.pem ../data.txt sub", made: ["sub/data.txt", "sub/data.txt.pem"] },
	{ line: "ln -sb two.txt plain.txt", made: ["plain.txt", "plain.txt~"] },
	// Told to keep nothing, the program gives what stood there no other name.
	{ line: "ln -sf ../two.txt sub/data.txt", made: ["sub/data.txt"], spared: ["sub/data.txt~"] },
];

describe("the entries an ln makes, held against the installed programs", () => {
	const programs = installed();

	it("finds an ln to compare with", () => {
		assert.ok(programs.length > 0, "no ln on this machine: where it makes its links is unproven here");
	});

	for (const { name, searchPath } of programs) {
		it(`names every entry ${name} makes, replaces or renames, for a rule on writing that place: an entry inside a folder, the last operand itself, what stood there under another name`, () => {
			for (const { line, made, spared } of LINES) {
				// The line as the program runs it, in a project of its own.
				const ran = project();
				const before = entries(ran);
				const run = spawnSync("bash", ["--norc", "--noprofile", "-c", line], { cwd: ran, encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL", env: { PATH: searchPath, HOME: ran, LC_ALL: "C" } });
				const after = entries(ran);
				const changed = [...after].filter(([entry, what]) => before.get(entry) !== what).map(([entry]) => entry);
				assert.deepEqual(changed.sort(), [...made].sort(), `${line}: status ${run.status}, ${run.stderr}`);
				// The same line judged in such a project as it stands before: each of those entries is a place it writes.
				const judged = project();
				for (const entry of changed) assert.equal(underARuleOn(entry, line, judged), "deny", `${line}: under a rule on ${entry}`);
				for (const entry of spared ?? []) assert.equal(underARuleOn(entry, line, judged), "allow", `${line}: under a rule on ${entry}, which the program leaves alone`);
			}
		});
	}
});
