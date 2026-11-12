/**
 * Where git finds its repository, and whether that repository makes it run anything but git.
 * A `git status` is a read-only command only as far as it runs nothing else, and that is
 * decided by files: the configuration and the hooks of the repository git discovers from
 * the directory it is started in.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide } from "../extensions/permissions/engine.ts";
import { gitRunsOnlyItself, isInertConfig } from "../extensions/permissions/git-repository.ts";
import { parseRules } from "../extensions/permissions/rules.ts";

const git = (cwd: string, ...args: string[]): string =>
	execFileSync("git", ["-c", "user.email=t@e", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }).trim();

/** A project with a repository of two commits, as `git init` leaves it. */
function project(): string {
	const root = mkdtempSync(path.join(os.tmpdir(), "pi-claw-git-"));
	const dir = path.join(root, "project");
	mkdirSync(path.join(dir, "sub"), { recursive: true });
	git(dir, "init", "-q");
	writeFileSync(path.join(dir, "a.txt"), "one\n");
	git(dir, "add", "a.txt");
	git(dir, "commit", "-qm", "one");
	writeFileSync(path.join(dir, "a.txt"), "one\ntwo\n");
	git(dir, "commit", "-qam", "two");
	return dir;
}

/** A git directory made of plain files anywhere, sharing the objects of the project: what a session can write unasked. */
function plant(dir: string, at: string, config: string): string {
	const planted = path.join(dir, at);
	for (const part of ["objects/info", "refs/heads", "info"]) mkdirSync(path.join(planted, part), { recursive: true });
	writeFileSync(path.join(planted, "HEAD"), "ref: refs/heads/main\n");
	writeFileSync(path.join(planted, "refs/heads/main"), `${git(dir, "rev-parse", "HEAD")}\n`);
	writeFileSync(path.join(planted, "objects/info/alternates"), `${path.join(dir, ".git", "objects")}\n`);
	writeFileSync(path.join(planted, "info/attributes"), "* diff=planted\n");
	writeFileSync(path.join(planted, "config"), config);
	return planted;
}

const RUNS = '[core]\n\tbare = true\n[diff "planted"]\n\ttextconv = touch PWNED; cat\n';

describe("the repository git discovers from a directory", () => {
	it("is the project's own, from its root and from below", () => {
		const dir = project();
		assert.equal(gitRunsOnlyItself(dir), true);
		assert.equal(gitRunsOnlyItself(path.join(dir, "sub")), true);
	});

	it("is nothing where there is no repository above", () => {
		assert.equal(gitRunsOnlyItself(mkdtempSync(path.join(os.tmpdir(), "pi-claw-nogit-"))), true);
	});

	it("is not trusted when it is a git directory outside any .git, which can be written like any folder", () => {
		const dir = project();
		const planted = plant(dir, "planted", RUNS);
		assert.equal(gitRunsOnlyItself(planted), false);
		assert.equal(gitRunsOnlyItself(path.join(planted, "refs")), false);
		// Even with a configuration that names nothing: the next write changes it.
		assert.equal(gitRunsOnlyItself(plant(dir, "plain", "[core]\n\tbare = true\n")), false);
	});

	it("is not trusted when a file named .git points to such a directory", () => {
		const dir = project();
		plant(dir, "planted", RUNS);
		mkdirSync(path.join(dir, "work"));
		writeFileSync(path.join(dir, "work", ".git"), "gitdir: ../planted\n");
		assert.equal(gitRunsOnlyItself(path.join(dir, "work")), false);
	});

	it("is not trusted when .git is a link to a directory that is not under a .git", () => {
		const dir = project();
		plant(dir, "planted", "[core]\n\tbare = false\n");
		mkdirSync(path.join(dir, "linked"));
		symlinkSync("../planted", path.join(dir, "linked", ".git"));
		assert.equal(gitRunsOnlyItself(path.join(dir, "linked")), false);
	});

	it("is not trusted when a work tree under .git shares the files of a directory that is not", () => {
		const dir = project();
		plant(dir, "planted", RUNS);
		const own = path.join(dir, ".git", "worktrees", "w");
		mkdirSync(own, { recursive: true });
		writeFileSync(path.join(own, "HEAD"), "ref: refs/heads/main\n");
		writeFileSync(path.join(own, "commondir"), "../../../planted\n");
		mkdirSync(path.join(dir, "w"));
		writeFileSync(path.join(dir, "w", ".git"), `gitdir: ${own}\n`);
		assert.equal(gitRunsOnlyItself(path.join(dir, "w")), false);
	});

	it("is a work tree added by git, whose files are under the project's .git", () => {
		const dir = project();
		git(dir, "worktree", "add", "-q", path.join(dir, "..", "other"), "-b", "other");
		assert.equal(gitRunsOnlyItself(path.join(dir, "..", "other")), true);
	});
});

describe("a repository whose own configuration makes git run a program", () => {
	for (const [what, lines] of [
		["a file-system monitor", "[core]\n\tfsmonitor = ./watch.sh\n"],
		["a diff driver", '[diff "x"]\n\ttextconv = ./conv.sh\n'],
		["an external diff", "[diff]\n\texternal = ./diff.sh\n"],
		["a signature program", "[gpg]\n\tprogram = ./gpg.sh\n[log]\n\tshowSignature = true\n"],
		["a pager", "[core]\n\tpager = ./pager.sh\n"],
		["a filter", '[filter "x"]\n\tclean = ./clean.sh\n'],
		["an included file", "[include]\n\tpath = ../elsewhere\n"],
		["a conditional include", '[includeIf "gitdir:/"]\n\tpath = ../elsewhere\n'],
		["a format that asks for a signature", "[format]\n\tpretty = %G?\n"],
		["a named format", "[pretty]\n\tx = %GG\n"],
		["another work tree", "[core]\n\tworktree = /\n"],
		["a key written on the line of its section", "[core] fsmonitor = ./watch.sh\n"],
		// For git the second line is the end of the value: the key that follows is still one of [core].
		["a value that goes on over the next line", "[core]\n\twhitespace = x \\\n[alias]\n\tfsmonitor = ./watch.sh\n"],
		["a key this does not know", "[core]\n\tsomethingNew = 1\n"],
		["a section whose name cannot be read", "[alias]\n\tst = status\n[core\n\tfsmonitor = ./watch.sh\n"],
		["a folder of hooks written in quotes", '[core]\n\thooksPath = ".husky"\n'],
	] as const) {
		it(`is not one where git is read-only: ${what}`, () => {
			const dir = project();
			writeFileSync(path.join(dir, ".git", "config"), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n${lines}`);
			assert.equal(isInertConfig(`[core]\n\trepositoryformatversion = 0\n${lines}`), false);
			assert.equal(gitRunsOnlyItself(dir), false);
		});
	}

	it("is not one where git is read-only: a hook that a status runs", () => {
		const dir = project();
		writeFileSync(path.join(dir, ".git", "hooks", "post-index-change"), "#!/bin/sh\n", { mode: 0o755 });
		assert.equal(gitRunsOnlyItself(dir), false);
	});

	it("is not one where git is read-only: that hook in the folder the configuration names for hooks", () => {
		const dir = project();
		git(dir, "config", "core.hooksPath", ".husky");
		mkdirSync(path.join(dir, ".husky"));
		writeFileSync(path.join(dir, ".husky", "pre-commit"), "#!/bin/sh\n");
		assert.equal(gitRunsOnlyItself(dir), true);
		writeFileSync(path.join(dir, ".husky", "post-index-change"), "#!/bin/sh\n");
		assert.equal(gitRunsOnlyItself(dir), false);
	});

	it("reads a configuration as git does: what it takes for inert holds no key that git reads as another", () => {
		// Every sequence of up to three of these lines. git lists the keys it reads; a text
		// taken for inert must hold none that is not known to be inert.
		const pieces = [
			"[core]", "[alias]", '[diff "x"]', "[core] bare = false", "\tfsmonitor = ./watch.sh", "\ttextconv = ./conv.sh", "\tst = status", "\twhitespace = x \\", "[core] whitespace = x \\",
			"\tname = \"a # b\"", "# [alias]", "",
		];
		const texts: string[] = [];
		for (const a of pieces) {
			texts.push(a);
			for (const b of pieces) {
				texts.push(`${a}\n${b}`);
				for (const c of pieces) texts.push(`${a}\n${b}\n${c}`);
			}
		}
		const root = mkdtempSync(path.join(os.tmpdir(), "pi-claw-gitconfig-"));
		const runs = new Set(["core.fsmonitor", "diff.textconv"]);
		let compared = 0;
		texts.forEach((text, index) => {
			if (!isInertConfig(`${text}\n`)) return;
			const file = path.join(root, `config-${index}`);
			writeFileSync(file, `${text}\n`);
			let listed: string;
			try {
				listed = git(root, "config", "--file", file, "--name-only", "--list");
			} catch {
				// git refuses the file: it runs nothing with it.
				return;
			}
			compared++;
			const keys = listed.split("\n").filter(Boolean).map((name) => `${name.slice(0, name.indexOf("."))}.${name.slice(name.lastIndexOf(".") + 1)}`.toLowerCase());
			assert.deepEqual(keys.filter((key) => runs.has(key)), [], JSON.stringify(text));
		});
		assert.ok(compared > 100, `${compared} configurations compared with git`);
	});

	it("leaves an ordinary configuration alone", () => {
		const ordinary = [
			"[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n\tlogallrefupdates = true\n\tignorecase = true\n\tprecomposeunicode = true",
			'[remote "origin"]\n\turl = git@example.com:a/b.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*',
			'[branch "main"]\n\tremote = origin\n\tmerge = refs/heads/main\n\tvscode-merge-base = origin/main',
			"[user]\n\tname = A B\n\temail = a@b.c\n[pull]\n\trebase = true\n[push]\n\tautoSetupRemote = true",
			'[submodule "lib"]\n\turl = https://example.com/lib.git\n\tactive = true\n[alias]\n\tst = status\n# a comment\n; another',
			"[color]\n\tui = auto\n[lfs]\n\trepositoryformatversion = 0\n[extensions]\n\tworktreeConfig = true",
		].join("\n");
		assert.equal(isInertConfig(ordinary), true);
		assert.equal(isInertConfig(""), true);
	});
});

describe("a git command in a directory whose repository is not the project's", () => {
	const rules = { allow: [], ask: [], deny: parseRules(["bash(pi auth:*)"]) };
	const env = (cwd: string, root: string) => ({ cwd, home: os.homedir(), workspaceRoots: [root], readableRoots: [], protectedPaths: [] });
	const judge = (mode: "plan" | "acceptEdits" | "bypass", command: string, cwd: string, root: string) => decide(mode, { toolName: "bash", input: { command } }, {}, rules, env(cwd, root) as never).action;

	it("is not read-only, in the directory a subagent is started in", () => {
		const dir = project();
		const planted = plant(dir, "planted", RUNS);
		assert.equal(judge("plan", "git show", dir, dir), "allow");
		assert.equal(judge("plan", "git show", planted, dir), "deny");
		assert.equal(judge("acceptEdits", "git show", planted, dir), "ask");
		assert.equal(judge("acceptEdits", "git status", planted, dir), "ask");
	});

	it("is not read-only where the project's own configuration runs a program", () => {
		const dir = project();
		writeFileSync(path.join(dir, ".git", "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tfsmonitor = ./watch.sh\n");
		assert.equal(judge("plan", "git status", dir, dir), "deny");
		assert.equal(judge("acceptEdits", "git log -1", dir, dir), "ask");
	});

	it("may run a command a rule denies: the user is asked in every mode", () => {
		const dir = project();
		plant(dir, "evil", "[core]\n\tbare = true\n[alias]\n\tx = !pi auth print-api-key\n");
		assert.equal(judge("bypass", "git x", dir, dir), "allow");
		for (const line of ["git -C evil x", "cd evil && git x", "GIT_DIR=evil git x", "git --git-dir=evil x", "git --git-dir evil x", "HOME=. git x", "XDG_CONFIG_HOME=xdg git x", "env GIT_DIR=evil git x"]) {
			assert.equal(judge("bypass", line, dir, dir), "ask", line);
		}
		// A variable that changes nothing of where git reads from, or whose value is the program itself.
		assert.equal(judge("bypass", "LC_ALL=C git x", dir, dir), "allow");
		assert.equal(judge("bypass", "TZ=UTC git log -1", dir, dir), "allow");
		assert.equal(judge("bypass", "GIT_PAGER=cat git log", dir, dir), "allow");
		assert.equal(judge("bypass", "GIT_PAGER='pi auth print-api-key' git log", dir, dir), "ask");
		// One this does not know.
		assert.equal(judge("bypass", "GIT_SOMETHING_NEW=1 git x", dir, dir), "ask");
	});
});
