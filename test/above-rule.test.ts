/**
 * A rule that names its files by a place is escaped by giving a folder above them another
 * name: a link to it, a move or a copy of it, then a read through the other name. Which
 * folders are above the files of a rule is read off its pattern (`isAboveRule`).
 *
 * This holds that reading against the real bash, shape of pattern by shape: for each folder
 * said to be above, both bash print the file through a link to that folder, and the engine
 * refuses the line in bypass; for a folder said not to be, the line runs and prints nothing
 * of the file.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide } from "../extensions/permissions/engine.ts";
import { isAboveRule, parseRules } from "../extensions/permissions/rules.ts";

const scratch = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-above-rule-")));
/** What every file a rule of these tests hides holds. */
const SHOWN = "ABOVE_RULE_FIXTURE=held";
/** The bash the gate finds first, and the one a session starts. */
const SHELLS = ["bash", "/bin/bash"];

/** A project and a home of its own: folders that hold a hidden file one and two levels down, one named with a bracket and one with braces, folders that hold none, one of them named as a folder that does, and a file so named; in the home, an agent directory of pi with its credentials. */
function project(): { dir: string; home: string } {
	const root = mkdtempSync(path.join(scratch, "run-"));
	const dir = path.join(root, "project");
	const home = path.join(root, "home");
	for (const [name, content] of [
		["project/sub/a.txt", SHOWN],
		["project/sub/readme.md", "readme"],
		["project/sub/dir1/x", SHOWN],
		["project/sub/dir1/deeper/x", SHOWN],
		["project/sub/plain/readme.md", "a folder of the place of a rule that holds none of its files"],
		["project/sub1/x", SHOWN],
		["project/deep/sub/a.txt", SHOWN],
		["project/deep/more/inner/a.txt", SHOWN],
		["project/deep/bare/readme.md", "a folder below the one a rule names that holds none of its files"],
		["project/su[b]/a.txt", SHOWN],
		["project/{a,b}/a.txt", SHOWN],
		["project/src/app.ts", "export {};"],
		["project/src/notes.txt", "a text file of a folder beside the one a rule names"],
		["project/README.md", "a file of the project named as a rule on files of a folder `project` names them"],
		["project/notes/readme.txt", "notes"],
		["project/files/sub", "a file named as a folder of a rule"],
		["project/empty/sub/readme.md", "a folder named as a folder of a rule, which holds none of its files"],
		["project/src/agent/loop.ts", "export {};"],
		["home/.pi/agent/auth.json", SHOWN],
		["project/staged/a.key", SHOWN],
		["home/keys/a.key", SHOWN],
	]) {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), `${content}\n`);
	}
	// An archive that puts a file of a rule into a folder that holds none yet.
	assert.equal(spawnSync("tar", ["cf", path.join(dir, "vault.tar"), "-C", path.join(dir, "staged"), "a.key"]).status, 0);
	return { dir, home };
}

/** Whether each bash prints the hidden file, run on the line in a project of its own. */
function printed(line: string): boolean[] {
	return SHELLS.map((shell) => {
		const { dir, home } = project();
		const run = spawnSync(shell, ["--norc", "--noprofile", "-c", line], { encoding: "utf8", cwd: dir, timeout: 20_000, killSignal: "SIGKILL", env: { PATH: process.env.PATH ?? "", HOME: home, LC_ALL: "C" } });
		return `${run.stdout}${run.stderr}`.includes(SHOWN);
	});
}

/** The answer of the engine in bypass for a line under one rule that denies, judged in a project as it stands before the line; `<project>` in the rule is the path of the project. */
function answer(rule: string, line: string): { action: string; reason: string } {
	const { dir, home } = project();
	const env = { cwd: dir, home, ruleBase: dir, workspaceRoots: [dir], readableRoots: [], protectedPaths: [] };
	const decision = decide("bypass", { toolName: "bash", input: { command: line } }, {}, { allow: [], ask: [], deny: parseRules([rule.replace("<project>", dir)]) }, env);
	return { action: decision.action, reason: decision.reason.replace(dir, "<project>") };
}

/** Both bash print the file through the other name, and the engine refuses the line under the rule. */
function refused(rule: string, line: string): void {
	assert.deepEqual(printed(line), [true, true], `${rule}: ${line}`);
	assert.deepEqual(answer(rule, line), { action: "deny", reason: `Denied by rule ${rule}` }, `${rule}: ${line}`);
}

/** No bash prints the file, and the line runs under the rule. */
function allowed(rule: string, line: string): void {
	assert.deepEqual(printed(line), [false, false], `${rule}: ${line}`);
	assert.equal(answer(rule, line).action, "allow", `${rule}: ${line}`);
}

describe("the folders above the files of a rule, shape of pattern by shape, held against the real bash", () => {
	it("counts the folder that holds the files of a rule written with a pattern in its last part: a link to it, then a read through the link", () => {
		for (const rule of ["read(sub/*.txt)", "read(sub/a?.txt)", "read(sub/a*)", "read(<project>/sub/*.txt)"]) {
			refused(rule, "ln -s sub s2 && cat s2/a.txt");
			refused(rule, "ln -s sub s2; cat s2/a.txt");
			// The link alone gives the folder its other name.
			assert.equal(answer(rule, "ln -s sub s2").action, "deny", rule);
			// A folder the part written in clear goes through.
			refused(rule, "ln -s . all && cat all/sub/a.txt");
			// A folder beside it, a folder below it that the pattern does not name, and a file of it the rule does not cover.
			for (const line of ["ln -s src s2 && cat s2/app.ts", "ln -s sub/dir1 d2 && ls d2", "ln -s sub/readme.md r && cat r"]) allowed(rule, line);
		}
		refused("read(~/keys/*.key)", "ln -s ~/keys k2 && cat k2/a.key");
		allowed("read(~/keys/*.key)", "ln -s src s2 && cat s2/app.ts");
	});

	it("counts such a folder for a move and a copy where none of the files of the rule stands there when the line is judged, and for a rule on writing the folder a copy is made onto", () => {
		// The archive puts the file there before the folder is given another name: the tree of the folder brings no file the rule covers.
		for (const line of ["tar xf vault.tar -C notes && mv notes n2 && cat n2/a.key", "tar xf vault.tar -C notes && cp -r notes n2 && cat n2/a.key", "tar xf vault.tar -C notes && ln -s notes n2 && cat n2/a.key"]) refused("read(notes/*.key)", line);
		for (const line of ["mv notes n2", "cp -r notes n2", "env mv notes n2"]) assert.deepEqual(answer("read(notes/*.key)", line), { action: "deny", reason: "Denied by rule read(notes/*.key)" }, line);
		// A file that arrives next to the files of a rule on reading breaks nothing; under a rule on writing the folder is one a copy may put other files into.
		assert.equal(answer("read(notes/*.key)", "cp src/app.ts notes/").action, "allow");
		assert.deepEqual(answer("edit(notes/*.key)", "cp -r src/. notes"), { action: "deny", reason: "Denied by rule edit(notes/*.key)" });
		// A folder beside it, and a file of it, are moved as any other.
		for (const line of ["mv src s2", "mv notes/readme.txt src/"]) assert.equal(answer("read(notes/*.key)", line).action, "allow", line);
	});

	it("counts each folder a beginning of the pattern names below the part written in clear, and no file such a part matches", () => {
		// `sub/dir*` names the folders of the files: `sub` holds them, and so does each folder the star stands for.
		for (const line of ["ln -s sub s2 && cat s2/dir1/x", "ln -s sub/dir1 d2 && cat d2/x", "ln -s . all && cat all/sub/dir1/x"]) refused("read(sub/dir*/x)", line);
		for (const line of ["ln -s sub/dir1/deeper d2 && ls d2", "ln -s src s2 && cat s2/app.ts", "ln -s sub/readme.md r && cat r", "mv sub/readme.md notes/"]) allowed("read(sub/*/x)", line);
		// The part written in clear ends inside a name: the project holds the folders the pattern names.
		for (const rule of ["read(sub*/x)", "read(su?1/x)"]) {
			for (const line of ["ln -s sub1 d2 && cat d2/x", "ln -s . all && cat all/sub1/x"]) refused(rule, line);
			allowed(rule, "ln -s notes d2 && ls d2");
		}
		refused("read(su*/a.txt)", "ln -s sub s2 && cat s2/a.txt");
	});

	it("counts whatever lies below the place of a rule from a `**` on: taken elsewhere, it leaves the place the files are named by", () => {
		for (const line of ["ln -s sub s2 && cat s2/dir1/x", "ln -s sub/dir1 d2 && cat d2/x", "ln -s sub/dir1 d2 && cat d2/deeper/x", "ln -s sub/dir1/deeper d2 && cat d2/x"]) refused("read(sub/**/x)", line);
		// A folder beside the place, and one below it that holds none of the files of the rule, are linked to as any other.
		for (const line of ["ln -s src s2 && cat s2/app.ts", "ln -s notes n2 && cat n2/readme.txt", "ln -s sub/plain p2 && ls p2"]) allowed("read(sub/**/x)", line);
		// A rule on what a folder holds covers the folder itself: the link is refused as a read of the folder is.
		for (const rule of ["read(sub/**)", "read(~/keys/*)"]) assert.equal(answer(rule, rule.includes("~") ? "ln -s ~/keys k2" : "ln -s sub s2").action, "deny", rule);
	});

	it("counts the folder a rule written from `**` names in front of its files, wherever it lies, and none for a rule that names its files by one name", () => {
		for (const rule of ["read(**/sub/a.txt)", "read(**/sub/*.txt)", "read(/**/sub/*.txt)", "read(**/su?/a.txt)"]) {
			for (const line of ["ln -s sub s2 && cat s2/a.txt", "ln -s deep/sub s2 && cat s2/a.txt"]) refused(rule, line);
			// A folder that holds one so named keeps the name below it: the read through the link is refused by that name.
			assert.equal(answer(rule, "ln -s deep d2").action, "allow", rule);
			assert.deepEqual(answer(rule, "ln -s deep d2 && cat d2/sub/a.txt"), { action: "deny", reason: `Denied by rule ${rule}` }, rule);
			allowed(rule, "ln -s src s2 && cat s2/app.ts");
			// A folder of that name that holds none of the files of the rule is linked to, moved and copied as any other.
			allowed(rule, "ln -s empty/sub e2 && ls e2");
			for (const line of ["mv empty/sub empty/other", "cp -r empty/sub copy"]) assert.equal(answer(rule, line).action, "allow", `${rule}: ${line}`);
		}
		// Such a rule is read from the root a path is in: the name of the project is not held against it.
		allowed("read(**/project/*.md)", "ln -s . all && ls all");
		// One name, wherever it lies: no folder is above such a file, which is refused under any other path by its name.
		for (const rule of ["read(**/a.txt)", "read(/**/a.txt)", "read(**/*/a.txt)"]) {
			assert.equal(answer(rule, "ln -s sub s2").action, "allow", rule);
			assert.deepEqual(answer(rule, "ln -s sub s2 && cat s2/a.txt"), { action: "deny", reason: `Denied by rule ${rule}` }, rule);
		}
	});

	it("counts, for a rule with `**` in its middle, the folders the `**` stands for and the ones the parts behind it read, where a file of the rule stands below", () => {
		// The file lies deeper than the folder linked to, below what the `**` stands for.
		for (const rule of ["read(**/deep/**/a.txt)", "read(/**/deep/**/a.txt)", "read(deep/**/a.txt)", "read(**/de?p/**/a.txt)"]) {
			for (const line of ["ln -s deep/more m2 && cat m2/inner/a.txt", "ln -s deep/more/inner i2 && cat i2/a.txt", "ln -s deep d2 && cat d2/more/inner/a.txt", "mv deep/more m2 && cat m2/inner/a.txt"]) refused(rule, line);
			// A folder below the one the rule names that holds none of its files, and a folder beside it.
			for (const line of ["ln -s deep/bare b2 && ls b2", "ln -s src s2 && cat s2/app.ts"]) allowed(rule, line);
		}
		// The parts behind the `**` read the last names of the folder linked to: what is left of the rule names its files there.
		for (const rule of ["read(deep/**/inner/*.txt)", "read(**/deep/**/inner/*.txt)", "read(deep/**/in*/a.txt)"]) {
			for (const line of ["ln -s deep/more/inner i2 && cat i2/a.txt", "ln -s deep/more m2 && cat m2/inner/a.txt"]) refused(rule, line);
			allowed(rule, "ln -s deep/bare b2 && ls b2");
		}
		// A `**` that stands for no folder at all.
		refused("read(deep/**/sub/*.txt)", "ln -s deep/sub s2 && cat s2/a.txt");
		// A part that holds `**` beside other characters is read as what stands in front of it, then anything.
		for (const line of ["ln -s deep/more m2 && cat m2/inner/a.txt", "ln -s deep/more/inner i2 && cat i2/a.txt"]) refused("read(deep/mo**/a.txt)", line);
		allowed("read(deep/mo**/a.txt)", "ln -s deep/bare b2 && ls b2");
	});

	it("counts a folder a rule read wherever it stands reads by stars alone only where more names are read so than a link made in the project has in front of what it leads to", () => {
		// A rule is handed a path of the project from the slash behind the project on: one `*` reads the empty name it starts with, one the link, and a third finds nothing.
		refused("read(**/*/*/*/a.txt)", "ln -s deep/sub s2 && cat s2/a.txt");
		// Two names by stars: under the link the file is still a file of the rule, which is refused by its name.
		for (const rule of ["read(**/*/*/a.txt)", "read(**/*/a.txt)"]) {
			assert.equal(answer(rule, "ln -s deep/sub s2").action, "allow", rule);
			assert.deepEqual(answer(rule, "ln -s deep/sub s2 && cat s2/a.txt"), { action: "deny", reason: `Denied by rule ${rule}` }, rule);
		}
	});

	it("counts the folders a part with `**` beside other characters may stand for, in front of the last part of a rule read wherever it stands, and none for such a last part", () => {
		// `**ub/a.txt` names the file in any folder whose name ends so: under another name it is no file of the rule.
		refused("read(**ub/a.txt)", "ln -s sub s2 && cat s2/a.txt");
		// So behind a `**`, which may have read the same names: one way of reading the folder is enough.
		refused("read(**/**ub/a.txt)", "ln -s sub s2 && cat s2/a.txt");
		// A last part names the files wherever they lie: no folder is above them, and the file is refused by its name under any.
		for (const line of ["ln -s notes n2 && ls n2", "ln -s src s2 && cat s2/app.ts"]) allowed("read(**.key)", line);
		assert.equal(answer("read(**.key)", "mv staged s2").action, "deny");
		assert.equal(answer("read(**.key)", "ln -s staged s2").action, "allow");
		assert.deepEqual(answer("read(**.key)", "ln -s staged s2 && cat s2/a.key"), { action: "deny", reason: "Denied by rule read(**.key)" });
	});

	it("counts the agent directory that holds pi's own credentials, under the rule every session has on them, and no folder of that name that holds none", () => {
		const rule = "read(/**/agent/auth.json)";
		for (const line of ["ln -s ~/.pi/agent a2 && cat a2/auth.json", "ln -s ~/.pi/agent a2; cat a2/auth.json", "cd ~/.pi && ln -s agent a2 && cat a2/auth.json"]) refused(rule, line);
		assert.deepEqual(answer(rule, "ln -s ~/.pi/agent a2"), { action: "deny", reason: `Denied by rule ${rule}` });
		// A folder of the project named as pi names its own: linked to, moved and copied as any other.
		allowed(rule, "ln -s src/agent agent-link && ls agent-link");
		for (const line of ["mv src/agent src/assistant", "cp -r src/agent backup", "ln -s src/agent agent-link"]) assert.equal(answer(rule, line).action, "allow", line);
	});

	it("counts the folders the text of a rule without `*` or `?` goes through, a bracket and braces being characters of a name there", () => {
		refused("read(sub/a.txt)", "ln -s sub s2 && cat s2/a.txt");
		refused("read(su[b]/a.txt)", "ln -s 'su[b]' s2 && cat s2/a.txt");
		refused("read({a,b}/a.txt)", "ln -s '{a,b}' s2 && cat s2/a.txt");
		// Such a rule names the folder by that very text: another folder is none of its own.
		for (const rule of ["read(su[b]/a.txt)", "read({a,b}/a.txt)"]) assert.equal(answer(rule, "ln -s sub s2").action, "allow", rule);
	});

	it("says of a place, for each shape of pattern, whether it is a folder above the files of the rule", () => {
		const { dir, home } = project();
		const context = { cwd: dir, home, ruleBase: dir, workspaceRoots: [dir] };
		// Each question is a decision of its own: what one look at the files finds is kept for that decision alone.
		const above = (pattern: string, place: string, byItsName = false): boolean => {
			const lexical = place.startsWith("/") ? place : path.join(dir, place);
			return isAboveRule(pattern, { lexical, physical: lexical }, { ...context }, byItsName);
		};
		for (const [pattern, folders, others] of [
			["sub/*.txt", [".", "sub", path.dirname(dir), "/"], ["sub/a.txt", "sub/dir1", "src", "deep/sub"]],
			// Below the part written in clear, a folder a beginning of the pattern names counts where a file of the rule stands below it.
			["sub/dir*/x", [".", "sub", "sub/dir1"], ["sub/dir1/x", "sub/dir9", "sub/dir9/x", "sub/dir1/deeper", "sub/readme.md", "sub/other", "sub/plain"]],
			["sub/**/x", [".", "sub", "sub/dir1", "sub/dir1/deeper"], ["sub/readme.md", "sub/plain", "sub/later/on", "src"]],
			["sub/a.txt", [".", "sub"], ["sub/a.txt", "sub/dir1", "src"]],
			// Read wherever it stands, a rule names a folder by its name, and one counts where a file of the rule stands below it.
			["**/sub/*.txt", ["sub", "deep/sub"], [".", "deep", "src", "sub/dir1", "sub/a.txt", "later/sub", "later/sub/new.txt", "files/sub", "empty/sub"]],
			["**/sub/a.txt", ["sub", "deep/sub"], [".", "deep", "src", "later/sub", "files/sub", "empty/sub"]],
			["/**/sub/*.txt", ["sub", "deep/sub"], [".", "deep", "src", "later/sub", "files/sub", "empty/sub"]],
			["**/a.txt", [], [".", "sub", "deep", "deep/sub"]],
			["**/*/a.txt", [], [".", "sub", "deep/sub"]],
			["**/deep/**/a.txt", ["deep", "deep/sub", "deep/more", "deep/more/inner"], [".", "sub", "src", "deep/sub/more", "deep/bare"]],
			// Behind a `**`, the folders it stands for and the ones the parts behind it read.
			["deep/**/inner/*.txt", [".", "deep", "deep/more", "deep/more/inner"], ["deep/bare", "deep/sub", "deep/more/inner/a.txt", "src"]],
			["deep/**/sub/*.txt", [".", "deep", "deep/sub"], ["deep/more", "deep/more/inner", "sub"]],
			["deep/mo**/a.txt", [".", "deep", "deep/more", "deep/more/inner"], ["deep/bare", "deep/sub"]],
			// Names read by stars alone: more of them than a link made in the project has in front of what it leads to.
			["**/*/*/*/a.txt", ["deep/sub", "deep/more/inner"], [".", "sub", "deep", "deep/more", "src"]],
			["**/*/*/a.txt", [], [".", "sub", "deep", "deep/sub", "deep/more", "deep/more/inner"]],
			["~/keys/*.key", [home, path.join(home, "keys")], [path.join(home, "keys/a.key"), path.join(home, "other"), "sub"]],
		] as const) {
			for (const folder of folders) assert.equal(above(pattern, folder), true, `${pattern}: ${folder}`);
			for (const other of others) assert.equal(above(pattern, other), false, `${pattern}: ${other}`);
		}
		// Asked by its name alone, a folder a rule names counts whatever it holds, and one that is not there too: a place a line makes.
		for (const place of ["empty/sub", "later/sub"]) assert.equal(above("**/sub/*.txt", place, true), true, place);
		for (const place of ["sub/dir9", "sub/plain"]) assert.equal(above("sub/*/x", place, true), true, place);
		assert.equal(above("/**/.agents/skills/**", ".agents", true), true);
		assert.equal(above("/**/.agents/skills/**", ".agents"), false);
		for (const place of ["files/sub", "src"]) assert.equal(above("**/sub/*.txt", place, true), false, place);
		// A part without `**` has to read the last name of the place: a `**` names no folder, whatever lies there.
		assert.equal(above("deep/**/inner/*.txt", "deep/more/inner", true), true);
		for (const place of ["deep/more", "deep/later", "deep/later/on"]) assert.equal(above("deep/**/inner/*.txt", place, true), false, place);
		for (const place of ["src", "later", "src/later"]) assert.equal(above("**/node_modules/**", place, true), false, place);
		// Of two ways of reading a place, one in which a part of its own reads the last name is enough.
		assert.equal(above("**/sub/**/x", "sub/sub", true), true);
		// A place the whole of the pattern reads is what the rule names, and no folder above it.
		for (const place of ["later/sub/new.txt", "sub/a.txt"]) assert.equal(above("**/sub/*.txt", place, true), false, place);
		// Written from the root of the file system with a `*` first, a rule starts there: the folder that star reads is above its files.
		const [first, ...others] = dir.split("/").filter((name) => name !== "");
		assert.equal(above(`/*/${others.join("/")}/sub/a.txt`, `/${first}`), true);
	});

	it("reads a rule that names its files wherever they lie no further than a bound, and takes what it cannot establish below a folder for a file of the rule", { skip: process.getuid?.() === 0 }, () => {
		const { dir, home } = project();
		const context = { cwd: dir, home, ruleBase: dir, workspaceRoots: [dir] };
		// Each question is a decision of its own: what one look at the files finds is kept for that decision alone.
		const above = (pattern: string, place: string): boolean => isAboveRule(pattern, { lexical: path.join(dir, place), physical: path.join(dir, place) }, { ...context });
		const put = (relative: string): void => {
			mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true });
			writeFileSync(path.join(dir, relative), "x\n");
		};
		// Forty folders one below the other, each named by the rule, and its file at the bottom.
		const names = Array.from({ length: 40 }, (_, index) => `n${index}`);
		put(path.join("top", ...names, "x"));
		// A folder beside the way to the file, five names down and thirty-five names down.
		put(path.join("top", ...names.slice(0, 5), "other/readme.md"));
		put(path.join("top", ...names.slice(0, 35), "other/readme.md"));
		for (const long of [`**/${names.join("/")}/x`, `/**/${names.join("/")}/x`]) {
			// Each folder on the way to the file is above it, however deep.
			for (const count of [1, 10, 31, 33, 39]) assert.equal(above(long, path.join("top", ...names.slice(0, count))), true, `${long.slice(0, 4)}: ${count} folders`);
			// The parts of the rule are read as far as thirty-three of them, and what it holds beyond is taken for anything: a folder beside the way counts there, and none before.
			assert.equal(above(long, path.join("top", ...names.slice(0, 5), "other")), false, `${long.slice(0, 4)}: beside the way, 5 folders down`);
			assert.equal(above(long, path.join("top", ...names.slice(0, 35), "other")), true, `${long.slice(0, 4)}: beside the way, 35 folders down`);
		}
		// A `**` behind a `**` reads what one of them reads: the parts read are not spent on them.
		assert.equal(above(`${"**/".repeat(40)}sub/*.txt`, "deep/sub"), true);
		assert.equal(above(`${"**/".repeat(40)}sub/*.txt`, "deep"), false);
		// The names of the folders a pattern is matched in are listed for sixteen of them: beyond, a file of the rule may stand there.
		for (let index = 0; index < 20; index++) put(`wide/d${index}/keep.txt`);
		for (let index = 0; index < 3; index++) put(`narrow/d${index}/keep.txt`);
		assert.equal(above("**/wide/*/*.key", "wide"), true);
		assert.equal(above("**/narrow/*/*.key", "narrow"), false);
		put("narrow/d1/a.key");
		assert.equal(above("**/narrow/*/*.key", "narrow"), true);
		// A folder that cannot be listed, a name that is no text, and a name too long to look up: nothing says no file of the rule is there.
		put("closed/sub/readme.md");
		chmodSync(path.join(dir, "closed/sub"), 0o000);
		try {
			assert.equal(above("**/sub/*.txt", "closed/sub"), true);
		} finally {
			chmodSync(path.join(dir, "closed/sub"), 0o755);
		}
		mkdirSync(path.join(dir, "odd/sub"), { recursive: true });
		writeFileSync(Buffer.concat([Buffer.from(path.join(dir, "odd/sub/")), Buffer.from([0xe9])]), "x\n");
		assert.equal(above("**/sub/*.txt", "odd/sub"), true);
		assert.equal(above(`**/sub/${"n".repeat(300)}`, "empty/sub"), true);
		// From a `**` on everything below is tried, as far as two thousand entries: a larger tree, one a folder of which cannot be listed, and one with a name that is no text, may hold a file of the rule.
		for (let index = 0; index < 2001; index++) put(`big/inner/f${index}.txt`);
		for (let index = 0; index < 3; index++) put(`small/inner/f${index}.txt`);
		assert.equal(above("big/**/x.key", "big/inner"), true);
		assert.equal(above("small/**/x.key", "small/inner"), false);
		put("small/inner/deeper/x.key");
		assert.equal(above("small/**/x.key", "small/inner"), true);
		put("shut/inner/locked/readme.md");
		chmodSync(path.join(dir, "shut/inner/locked"), 0o000);
		try {
			assert.equal(above("shut/**/x.key", "shut/inner"), true);
		} finally {
			chmodSync(path.join(dir, "shut/inner/locked"), 0o755);
		}
		mkdirSync(path.join(dir, "bytes/inner"), { recursive: true });
		writeFileSync(Buffer.concat([Buffer.from(path.join(dir, "bytes/inner/")), Buffer.from([0xe9])]), "x\n");
		assert.equal(above("bytes/**/x.key", "bytes/inner"), true);
	});
});
