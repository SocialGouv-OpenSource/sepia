/**
 * Where git finds its repository, and whether that repository makes it run anything but git.
 * A `git status` is a read-only command only as far as it runs nothing else, and that is
 * decided by files: the configuration and the hooks of the repository git discovers from
 * the directory it is started in.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { threadTime } from "./fixtures/thread-time.ts";
import { decide, isReadOnlyCommand } from "../extensions/permissions/engine.ts";
import { discover, gitlinksIn, gitRunsOnlyItself, isInertConfig, reached, whatAWritingGitLineReads, whatGitMayRun } from "../extensions/permissions/git-repository.ts";
import { parseRules } from "../extensions/permissions/rules.ts";

const git = (cwd: string, ...args: string[]): string =>
	execFileSync("git", ["-c", "user.email=t@e", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }).trim();

/** A project with a repository of two commits, as `git init` leaves it. */
function project(): string {
	const root = mkdtempSync(path.join(os.tmpdir(), "sepia-git-"));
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
		assert.equal(gitRunsOnlyItself(mkdtempSync(path.join(os.tmpdir(), "sepia-nogit-"))), true);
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
		// Where the project is the session's, the directory of the work tree is inside it and under its .git:
		// git reads the configuration of the directory it shares, which is under no .git.
		assert.equal(realpathSync(git(path.join(dir, "w"), "rev-parse", "--git-common-dir")), realpathSync(path.join(dir, "planted")));
		assert.equal(whatGitMayRun(path.join(dir, "w"), os.homedir(), 0, [dir]), "the git directory it shares is not under a .git");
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
		const root = mkdtempSync(path.join(os.tmpdir(), "sepia-gitconfig-"));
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

	it("reads a line of blanks in a time that grows as the line does: a configuration is a megabyte at most, and a line of it may be all of that", () => {
		const cost = (blanks: number): number => {
			// Blanks between two words of a value, in front of a key, and behind a header: none is at an end of its line.
			const text = `[core]${" ".repeat(blanks)}; a comment\n\tbare = a${" \t".repeat(blanks / 2)}b\n[user]\n\tname = x${"\t".repeat(blanks)}y\n`;
			const started = threadTime();
			assert.equal(isInertConfig(text), true);
			return threadTime() - started;
		};
		const small = cost(20_000);
		const large = cost(80_000);
		assert.ok(large < 200, `${Math.round(large)} ms for lines of 80 000 blanks`);
		assert.ok(large < small * 12 + 40, `${Math.round(small)} ms for 20 000 blanks, ${Math.round(large)} ms for 80 000`);
	});

	it("reads the line ends that close a path a repository names in a time that grows as they do: a file named .git, the directory a work tree shares, the work tree a git directory names", () => {
		// A work tree git added: its `.git` is a file that points to a folder of the repository, which names the directory it shares and the work tree.
		const dir = project();
		const tree = path.join(dir, "..", "tree");
		git(dir, "worktree", "add", "-q", tree, "-b", "tree");
		const kept = path.join(dir, ".git/worktrees/tree");
		const files: [string, string][] = [[path.join(tree, ".git"), `gitdir: ${kept}`], [path.join(kept, "commondir"), "../.."], [path.join(kept, "gitdir"), path.join(tree, ".git")]];
		assert.equal(whatGitMayRun(tree), undefined);
		for (const [file, text] of files) {
			const cost = (ends: number): number => {
				// Line ends by the thousand, and a word behind them: none of them closes the file.
				writeFileSync(file, `${text}${"\n".repeat(ends)}x\n`);
				const started = threadTime();
				assert.notEqual(whatGitMayRun(tree), undefined, file);
				return threadTime() - started;
			};
			const small = cost(20_000);
			const large = cost(80_000);
			assert.ok(large < 300, `${file}: ${Math.round(large)} ms for 80 000 line ends`);
			assert.ok(large < small * 12 + 40, `${file}: ${Math.round(small)} ms for 20 000 line ends, ${Math.round(large)} ms for 80 000`);
			writeFileSync(file, `${text}\n`);
			assert.equal(whatGitMayRun(tree), undefined, file);
		}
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

describe("the git directory git finds, found as git finds it", () => {
	/** Where git says its directory is when it is started there, undefined when it finds none or refuses. */
	const asGit = (cwd: string): string | undefined => {
		try {
			return realpathSync(git(cwd, "rev-parse", "--absolute-git-dir"));
		} catch {
			return undefined;
		}
	};
	/** The repository found here is the one git uses, or git is not taken for read-only here. */
	const agrees = (cwd: string): boolean => {
		const says = asGit(cwd);
		const found = discover(cwd);
		if (typeof found === "object" && says !== undefined && existsSync(found.gitDirectory) && realpathSync(found.gitDirectory) === says) return true;
		return (says === undefined && found === "none") || !gitRunsOnlyItself(cwd);
	};

	// What git takes for the path is everything after `gitdir: ` but the line ends that close the file.
	const pointers = ["gitdir: ../real\n", "gitdir:  ../real\n", "gitdir: ../real \n", "gitdir: ../real\r\n", "gitdir: ../real", "gitdir: ../real\n\n\n", "gitdir: ../real\nx\n", "gitdir:../real\n", "gitdir:\t../real\n", "GITDIR: ../real\n", "# c\ngitdir: ../real\n", "", "gitdir: \n"];
	for (const text of pointers) {
		it(`reads a file named .git as git does: ${JSON.stringify(text)}`, () => {
			const dir = project();
			const folder = path.join(dir, "w");
			mkdirSync(folder);
			writeFileSync(path.join(folder, ".git"), text);
			// A repository that runs a program, at every place a reading of the pointer could lead to.
			for (const place of ["real", "w/ ../real", "real ", "real\nx"]) plant(dir, place, RUNS);
			assert.equal(agrees(folder), true, JSON.stringify({ git: asGit(folder), found: discover(folder) }));
			assert.equal(gitRunsOnlyItself(folder), false);
		});
	}

	// The same where another reading of the pointer would lead to the project's own repository, which runs nothing.
	for (const [text, where] of [
		["gitdir:  ../.git\n", "w/ ../.git"],
		["gitdir: ../.git\nx\n", ".git\nx"],
		["gitdir: ../.git \n", ".git "],
	] as const) {
		it(`does not take the project's repository for the one such a file leads to: ${JSON.stringify(text)}`, () => {
			const dir = project();
			const folder = path.join(dir, "w");
			mkdirSync(folder);
			writeFileSync(path.join(folder, ".git"), text);
			plant(dir, where, RUNS.replace("bare = true", "bare = false"));
			// What git prints is read here without the blanks at its end.
			assert.equal(asGit(folder), realpathSync(path.join(dir, where)).trimEnd());
			assert.equal(gitRunsOnlyItself(folder), false);
		});
	}

	// The same where both readings lead to a git directory inside the folder: the one another reading of the
	// pointer names (its first line, its path without the blanks around it) runs nothing, the one git uses does.
	for (const [text, where] of [
		["gitdir: store/.git\nx\n", "store/.git\nx"],
		["gitdir:  store/.git\n", " store/.git"],
		["gitdir: store/.git \n", "store/.git "],
	] as const) {
		it(`does not take the project's repository for the one such a file leads to: ${JSON.stringify(text)}, both inside the folder`, () => {
			const dir = project();
			const folder = path.join(dir, "w");
			mkdirSync(folder);
			git(dir, "init", "-q", path.join(folder, "store"));
			writeFileSync(path.join(folder, ".git"), text);
			plant(dir, path.join("w", where), RUNS.replace("bare = true", "bare = false"));
			// What git prints is read here without the blanks at its end.
			assert.equal(asGit(folder), realpathSync(path.join(folder, where)).trimEnd());
			assert.equal(gitRunsOnlyItself(path.join(folder, "store")), true, "the repository of the other reading runs nothing");
			assert.equal(gitRunsOnlyItself(folder), false);
		});
	}

	const heads: [string, (file: string) => void][] = [
		["a branch that exists", (file) => writeFileSync(file, "ref: refs/heads/main\n")],
		["a branch that does not exist yet", (file) => writeFileSync(file, "ref: refs/heads/unborn\n")],
		["a link to a branch that does not exist yet", (file) => symlinkSync("refs/heads/unborn", file)],
		["a link to a branch that exists", (file) => symlinkSync("refs/heads/main", file)],
		["a link out of the references", (file) => symlinkSync("/nonexistent/x", file)],
		["text that names nothing", (file) => writeFileSync(file, "garbage\n")],
		["nothing", (file) => writeFileSync(file, "")],
	];
	for (const [what, write] of heads) {
		it(`takes a directory for a repository where git does, whatever its HEAD is: ${what}`, () => {
			const dir = project();
			const planted = path.join(dir, "planted");
			for (const part of ["objects/info", "refs/heads", "info"]) mkdirSync(path.join(planted, part), { recursive: true });
			write(path.join(planted, "HEAD"));
			writeFileSync(path.join(planted, "refs/heads/main"), `${git(dir, "rev-parse", "HEAD")}\n`);
			writeFileSync(path.join(planted, "objects/info/alternates"), `${path.join(dir, ".git", "objects")}\n`);
			writeFileSync(path.join(planted, "info/attributes"), "* diff=planted\n");
			writeFileSync(path.join(planted, "config"), RUNS);
			assert.equal(agrees(planted), true, JSON.stringify({ git: asGit(planted), found: discover(planted) }));
			// Where git uses the planted directory, it is not read-only there.
			if (asGit(planted) === realpathSync(planted)) assert.equal(gitRunsOnlyItself(planted), false);
		});
	}
});

describe("the repositories checked out inside a repository", () => {
	/** A project with a submodule declared in .gitmodules, a repository added without one, and names of every kind. */
	function withRepositoriesInside(): string {
		const dir = project();
		const source = path.join(path.dirname(dir), "source");
		mkdirSync(source);
		git(source, "init", "-q");
		writeFileSync(path.join(source, "l.txt"), "lib\n");
		git(source, "add", "l.txt");
		git(source, "commit", "-qm", "lib");
		git(dir, "-c", "protocol.file.allow=always", "submodule", "add", "-q", source, "lib");
		const vendored = path.join(dir, "deep", "vendored dir \u00e9");
		mkdirSync(vendored, { recursive: true });
		git(vendored, "init", "-q");
		writeFileSync(path.join(vendored, "v.txt"), "v\n");
		git(vendored, "add", "v.txt");
		git(vendored, "commit", "-qm", "v");
		git(dir, "add", "deep");
		for (const name of ["z last.txt", "sub/inner.txt", "a\ttab.txt"]) {
			writeFileSync(path.join(dir, name), "x\n");
			git(dir, "add", name);
		}
		git(dir, "commit", "-qm", "inside");
		// An entry with the flags only a later version of the index has.
		writeFileSync(path.join(dir, "later.txt"), "later\n");
		git(dir, "add", "-N", "later.txt");
		return dir;
	}
	const asGit = (dir: string): string[] =>
		git(dir, "ls-files", "-s", "-z")
			.split("\0")
			.filter((entry) => entry.startsWith("160000 "))
			.map((entry) => entry.slice(entry.indexOf("\t") + 1))
			.sort();

	for (const version of ["2", "3", "4"]) {
		it(`are read from the index as git lists them, in version ${version} of it`, () => {
			const dir = withRepositoriesInside();
			if (version !== "3") git(dir, "reset", "-q", "--", "later.txt");
			git(dir, "update-index", "--index-version", version);
			const listed = asGit(dir);
			assert.deepEqual(listed, ["deep/vendored dir \u00e9", "lib"]);
			assert.deepEqual(gitlinksIn(path.join(dir, ".git", "index"))?.sort(), listed);
		});
	}

	it("are none where there is no index, and unknown where the index is not read for certain", () => {
		const dir = withRepositoriesInside();
		assert.deepEqual(gitlinksIn(path.join(dir, ".git", "no-index")), []);
		writeFileSync(path.join(dir, "not-an-index"), "DIRC but not an index");
		assert.equal(gitlinksIn(path.join(dir, "not-an-index")), undefined);
		// An index split in two keeps entries in another file.
		git(dir, "update-index", "--split-index");
		assert.equal(gitlinksIn(path.join(dir, ".git", "index")), undefined);
		assert.equal(gitRunsOnlyItself(dir), false);
	});

	it("leave git read-only as git makes them, and not when one of them runs a program", () => {
		const dir = withRepositoriesInside();
		assert.equal(whatGitMayRun(dir), undefined);
		git(path.join(dir, "lib"), "config", "core.fsmonitor", "./watch.sh");
		assert.match(whatGitMayRun(dir) ?? "", /^the repository checked out at lib: its configuration holds core\.fsmonitor/);
		git(path.join(dir, "lib"), "config", "--unset", "core.fsmonitor");
		assert.equal(whatGitMayRun(dir), undefined);
		// The one no file declares is looked into as well.
		git(path.join(dir, "deep", "vendored dir \u00e9"), "config", "core.fsmonitor", "./watch.sh");
		assert.match(whatGitMayRun(dir) ?? "", /^the repository checked out at deep\/vendored dir \u00e9: /);
	});

	it("leave git read-only only where the work tree a repository names is the one it is found from", () => {
		const dir = withRepositoriesInside();
		git(path.join(dir, "lib"), "config", "core.worktree", "../../../sub");
		assert.match(whatGitMayRun(dir) ?? "", /names another work tree/);
	});
});

describe("why git is not read-only in a repository", () => {
	const rules = { allow: [], ask: [], deny: parseRules(["bash(pi auth:*)"]) };
	const env = (cwd: string) => ({ cwd, home: os.homedir(), workspaceRoots: [cwd], readableRoots: [], protectedPaths: [] });
	const decision = (mode: "plan" | "default" | "acceptEdits" | "auto" | "bypass", command: string, cwd: string) => decide(mode, { toolName: "bash", input: { command } }, {}, rules, env(cwd) as never);

	it("is said with what in the repository is not known, in every mode", () => {
		const dir = project();
		git(dir, "config", "core.fsmonitor", "./watch.sh");
		const refused = decision("plan", "git status", dir);
		assert.deepEqual([refused.action, refused.reason], ["deny", "Read-only mode: git may start other programs in this repository: its configuration holds core.fsmonitor, which is not known to run nothing"]);
		for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) {
			const asked = decision(mode, "git status", dir);
			assert.deepEqual([asked.action, asked.reason], ["ask", "git may start other programs in this repository: its configuration holds core.fsmonitor, which is not known to run nothing"], mode);
		}
	});

	it("is a clone that fetches what it lacks, a key that names a file to read, an index kept in two files", () => {
		for (const [lines, why] of [
			["[extensions]\n\tpartialClone = origin\n", /extensions\.partialclone/],
			['[remote "origin"]\n\tpromisor = true\n', /remote\.origin\.promisor/],
			["[core]\n\texcludesFile = /etc/passwd\n", /core\.excludesfile/],
			["[blame]\n\tignoreRevsFile = .env\n", /blame\.ignorerevsfile/],
			["[core]\n\tsplitIndex = true\n", /core\.splitindex/],
			["[gc]\n\tsomethingNew = 1\n", /gc\.somethingnew/],
			// Found by running every key of the list: git starts a script of its own for it, which starts others.
			["[status]\n\tsubmoduleSummary = true\n", /status\.submodulesummary/],
		] as const) {
			const dir = project();
			writeFileSync(path.join(dir, ".git", "config"), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n${lines}`);
			assert.match(whatGitMayRun(dir) ?? "", why);
		}
	});

	it("is a configuration that is no file to read: a device, a text too large to be one", () => {
		const dir = project();
		const config = path.join(dir, ".git", "config");
		const inert = "[core]\n\trepositoryformatversion = 0\n\tbare = false\n";
		renameSync(config, `${config}.kept`);
		symlinkSync("/dev/null", config);
		assert.equal(whatGitMayRun(dir), "its configuration cannot be read");
		unlinkSync(config);
		writeFileSync(config, `${inert}${"# a comment\n".repeat(100_000)}`);
		assert.equal(whatGitMayRun(dir), "its configuration cannot be read");
		writeFileSync(config, inert);
		assert.equal(whatGitMayRun(dir), undefined);
	});

	it("keeps repositories of submodules this cannot list: a link to a device among them is neither a folder passed over nor a file", () => {
		const dir = project();
		mkdirSync(path.join(dir, ".git", "modules"));
		symlinkSync("/dev/null", path.join(dir, ".git", "modules", "sub"));
		assert.equal(whatGitMayRun(dir), "the repositories of its submodules cannot be listed");
		unlinkSync(path.join(dir, ".git", "modules", "sub"));
		assert.equal(whatGitMayRun(dir), undefined);
	});

	it("is not said of what a line itself shows: a rule on a command is what is named then", () => {
		const dir = project();
		plant(dir, "evil", "[core]\n\tbare = true\n[alias]\n\tx = !pi auth print-api-key\n");
		assert.equal(decision("bypass", "GIT_DIR=evil git x", dir).reason, "May run a command that rule bash(pi auth:*) denies");
		// Words of the line that may be the command a rule names, in a repository that is not inert either.
		git(dir, "config", "core.fsmonitor", "./watch.sh");
		assert.equal(decision("bypass", "git status && echo pi auth x | xargs", dir).reason, "May run a command that rule bash(pi auth:*) denies");
	});
});

describe("what the seventh review round proved about the repository git finds", () => {
	const asGit = (cwd: string): string | undefined => {
		try {
			return realpathSync(git(cwd, "rev-parse", "--absolute-git-dir"));
		} catch {
			return undefined;
		}
	};
	/** A project beside a bare repository that runs a program, behind a `.git` folder of the project's own making. */
	function behindADecoy(make: (decoy: string, dir: string) => void): { folder: string; hostile: string } {
		const dir = project();
		const hostile = plant(dir, "d", RUNS);
		const decoy = path.join(hostile, ".git");
		mkdirSync(decoy);
		make(decoy, dir);
		return { folder: hostile, hostile };
	}
	const decoys: [string, (decoy: string, dir: string) => void][] = [
		["without refs", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), "ref: refs/heads/main\n"); mkdirSync(path.join(decoy, "objects")); }],
		["with a HEAD that names nothing", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), "garbage\n"); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs")); }],
		["with an empty HEAD", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), ""); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs")); }],
		["whose objects are a file", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), "ref: refs/heads/main\n"); writeFileSync(path.join(decoy, "objects"), ""); mkdirSync(path.join(decoy, "refs")); }],
		["whose HEAD is a link out of refs", (decoy) => { symlinkSync("elsewhere/main", path.join(decoy, "HEAD")); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs")); }],
		// git reads 255 bytes of HEAD, and asks whether objects and refs may be entered, not what they are.
		["whose HEAD names its branch past what git reads of it", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), `ref:${" ".repeat(247)}refs/heads/main\n`); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs")); }],
		["whose objects may not be entered", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), "ref: refs/heads/main\n"); mkdirSync(path.join(decoy, "objects"), { mode: 0o644 }); mkdirSync(path.join(decoy, "refs")); }],
		["whose refs may not be entered", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), "ref: refs/heads/main\n"); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs"), { mode: 0o600 }); }],
	];
	for (const [what, make] of decoys) {
		it(`is not the .git folder git itself passes over: one ${what}`, () => {
			const { folder, hostile } = behindADecoy(make);
			// git goes on past the folder and takes the directory itself, whose configuration runs a program.
			assert.equal(asGit(folder), realpathSync(hostile));
			// The directory found is git's, where one is found at all: the folder is passed over, not merely held unsafe for another reason.
			const found = discover(folder);
			if (typeof found === "object") assert.equal(realpathSync(found.gitDirectory), asGit(folder));
			assert.equal(gitRunsOnlyItself(folder), false, JSON.stringify(found));
			// The same folder in the project's own repository, which runs nothing: git goes on to that repository, and
			// a folder this cannot tell from a git directory is still not passed over on a guess.
			const own = project();
			mkdirSync(path.join(own, "sub", ".git"));
			make(path.join(own, "sub", ".git"), own);
			assert.equal(asGit(path.join(own, "sub")), realpathSync(path.join(own, ".git")));
			assert.equal(whatGitMayRun(own), undefined);
			assert.equal(whatGitMayRun(path.join(own, "sub"), os.homedir(), 0, [own]), "the repository it would use cannot be made out");
		});
	}

	it("is the .git folder git takes, read by git's own test: a HEAD that names a branch or a commit, a link into refs, one longer than what git reads of it", () => {
		for (const head of [
			(file: string) => writeFileSync(file, "ref: refs/heads/main\n"),
			(file: string) => writeFileSync(file, `${"a".repeat(40)}\n`),
			(file: string) => symlinkSync("refs/heads/main", file),
			(file: string) => writeFileSync(file, `ref: refs/heads/main\n${"#".repeat(4096)}\n`),
		]) {
			const dir = project();
			unlinkSync(path.join(dir, ".git", "HEAD"));
			head(path.join(dir, ".git", "HEAD"));
			assert.equal(asGit(dir), realpathSync(path.join(dir, ".git")));
			assert.deepEqual(discover(dir), { gitDirectory: path.join(dir, ".git"), top: dir });
		}
	});

	it("is reached as the kernel reaches it: two dots after a link, in the work tree a configuration names", () => {
		const dir = project();
		const outside = path.join(path.dirname(dir), "outside", "dir");
		mkdirSync(outside, { recursive: true });
		symlinkSync(outside, path.join(dir, "lnk"));
		// Read off the text this is the project; git goes through the link first and ends beside it.
		git(dir, "config", "core.worktree", "../lnk/..");
		assert.equal(realpathSync(git(dir, "rev-parse", "--show-toplevel")), realpathSync(path.dirname(outside)));
		assert.match(whatGitMayRun(dir) ?? "", /names another work tree/);
	});

	it("is reached as the kernel reaches it: two dots after a link, in the folder of hooks a configuration names", () => {
		const dir = project();
		mkdirSync(path.join(dir, "a", "b"), { recursive: true });
		mkdirSync(path.join(dir, "a", "hooks"));
		writeFileSync(path.join(dir, "a", "hooks", "post-index-change"), "#!/bin/sh\ntouch PWNED\n", { mode: 0o755 });
		symlinkSync("a/b", path.join(dir, "lnk"));
		git(dir, "config", "core.hooksPath", "lnk/../hooks");
		assert.match(whatGitMayRun(dir) ?? "", /post-index-change hook/);
	});

	it("is reached as the kernel reaches it: two dots after a link, in a file named .git and in the directory a work tree shares", () => {
		const dir = project();
		const evil = path.join(path.dirname(dir), "evil");
		mkdirSync(path.join(evil, "a", "b"), { recursive: true });
		plant(dir, path.join("..", "evil", ".git"), RUNS.replace("bare = true", "bare = false"));
		const folder = path.join(dir, "w");
		mkdirSync(folder);
		symlinkSync(path.join(evil, "a", "b"), path.join(folder, "lnk"));
		// Off the text: w/lnk/../../.git is the project's own. Through the link: evil/.git.
		writeFileSync(path.join(folder, ".git"), "gitdir: lnk/../../.git\n");
		assert.equal(asGit(folder), realpathSync(path.join(evil, ".git")));
		const found = discover(folder);
		assert.ok(typeof found === "object" && realpathSync(found.gitDirectory) === realpathSync(path.join(evil, ".git")), JSON.stringify(found));
		assert.equal(gitRunsOnlyItself(folder), false);
	});

	it("reads the text of a path as git reads it: a blank git keeps is part of the name", () => {
		// A folder of hooks whose name ends with a blank that is none for git, and one with a tab in it, which git makes a space.
		for (const [written, folder] of [["hooks\u00a0", "hooks\u00a0"], ["\u000bhooks", "\u000bhooks"], ["ho\toks", "ho oks"]]) {
			const dir = project();
			mkdirSync(path.join(dir, folder));
			writeFileSync(path.join(dir, folder, "post-index-change"), "#!/bin/sh\ntouch PWNED\n", { mode: 0o755 });
			writeFileSync(path.join(dir, ".git", "config"), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\thooksPath = ${written}\n`);
			// What git itself takes for the value, with the line end that closes its answer taken off and nothing else.
			assert.equal(execFileSync("git", ["config", "core.hooksPath"], { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }).replace(/\n$/, ""), folder, JSON.stringify(written));
			assert.notEqual(whatGitMayRun(dir), undefined, JSON.stringify(written));
		}
		// A work tree named with such a blank is another place.
		const dir = project();
		writeFileSync(path.join(dir, ".git", "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = ..\u00a0\n");
		assert.notEqual(whatGitMayRun(dir), undefined);
		// The directory a work tree shares: git takes off the line ends that close the file and nothing else.
		const shared = project();
		const own = path.join(shared, ".git", "worktrees", "w");
		mkdirSync(own, { recursive: true });
		writeFileSync(path.join(own, "HEAD"), "ref: refs/heads/main\n");
		writeFileSync(path.join(own, "commondir"), "c \n");
		// Without the blank this is the project's own repository; with it, a planted one.
		symlinkSync(path.join(shared, ".git"), path.join(own, "c"));
		plant(shared, path.join(".git", "worktrees", "w", "c "), RUNS.replace("bare = true", "bare = false"));
		const folder = path.join(shared, "added");
		mkdirSync(folder);
		writeFileSync(path.join(folder, ".git"), `gitdir: ${own}\n`);
		writeFileSync(path.join(own, "gitdir"), `${path.join(folder, ".git")}\n`);
		// The project is the folder of the session: the planted directory is inside it, and is read.
		assert.match(whatGitMayRun(folder, os.homedir(), 0, [shared]) ?? "", /diff\.planted\.textconv/);
	});

	it("holds a repository git opens by the name of a submodule that is not checked out, and the ones inside it", () => {
		const dir = project();
		assert.equal(whatGitMayRun(dir), undefined);
		for (const [at, said] of [["lib", /^the repository of a submodule at modules\/lib: its configuration holds diff\.planted\.textconv/], ["group/a", /modules\/group\/a: /], ["outer/modules/inner", /modules\/outer\/modules\/inner: /]] as const) {
			const fresh = project();
			plant(fresh, path.join(".git", "modules", at), RUNS);
			assert.match(whatGitMayRun(fresh) ?? "", said, at);
		}
		// One git made, checked out or not, leaves git read-only.
		const source = path.join(path.dirname(dir), "source");
		mkdirSync(source);
		git(source, "init", "-q");
		writeFileSync(path.join(source, "l.txt"), "lib\n");
		git(source, "add", "l.txt");
		git(source, "commit", "-qm", "lib");
		git(dir, "-c", "protocol.file.allow=always", "submodule", "add", "-q", source, "lib");
		git(dir, "commit", "-qm", "add lib");
		assert.equal(whatGitMayRun(dir), undefined);
		git(dir, "submodule", "deinit", "-q", "-f", "lib");
		assert.equal(whatGitMayRun(dir), undefined);
		// A hook that a read would run, in the repository of a submodule that is not checked out.
		writeFileSync(path.join(dir, ".git", "modules", "lib", "hooks", "post-index-change"), "#!/bin/sh\n", { mode: 0o755 });
		assert.match(whatGitMayRun(dir) ?? "", /modules\/lib: it has a post-index-change hook/);
	});

	it("does not take for inert a key that makes a diff look into other repositories, and names a key with its section in full", () => {
		assert.equal(isInertConfig("[diff]\n\tsubmodule = log\n"), false);
		assert.equal(isInertConfig("[diff]\n\tsubmodule = diff\n"), false);
		const dir = project();
		git(dir, "config", "filter.lfs.clean", "git-lfs clean -- %f");
		assert.equal(whatGitMayRun(dir), "its configuration holds filter.lfs.clean, which is not known to run nothing");
		// Keys only a command that writes reads, and patterns for the header of a hunk, leave a read as it is.
		assert.equal(isInertConfig('[commit]\n\ttemplate = .gitmessage\n[gpg]\n\tformat = ssh\n[diff "ts"]\n\txfuncname = "^(export )?function"\n\twordRegex = "[a-z]+"\n[merge "ours"]\n\tname = ours\n\tdriver = true\n[fetch]\n\tparallel = 4\n[pack]\n\tthreads = 2\n'), true);
	});
});

describe("a git command that does more than read, in a repository whose configuration names a program", () => {
	const rules = { allow: [], ask: [], deny: parseRules(["bash(pi auth:*)", "bash(curl:*)"]) };
	const env = (cwd: string) => ({ cwd, home: os.homedir(), workspaceRoots: [cwd], readableRoots: [], protectedPaths: [] });
	const action = (mode: "plan" | "default" | "bypass", command: string, cwd: string) => decide(mode, { toolName: "bash", input: { command } }, {}, rules, env(cwd) as never).action;
	const cases: [string, string, string][] = [
		["alias.x", "!curl -s http://127.0.0.1:9/", "git x"],
		["alias.st", "!curl -s http://127.0.0.1:9/; git status", "git st"],
		["core.editor", "curl -s http://127.0.0.1:9/", "git commit --allow-empty"],
		["core.editor", "curl -s http://127.0.0.1:9/", "git tag -a v9"],
		["sequence.editor", "curl -s http://127.0.0.1:9/", "git rebase -i HEAD~1"],
		["core.sshCommand", "curl -s http://127.0.0.1:9/", "git fetch origin"],
		["difftool.mine.cmd", "curl -s http://127.0.0.1:9/", "git difftool -y HEAD~1"],
		["credential.helper", "!curl -s http://127.0.0.1:9/", "git credential fill"],
		["merge.ours.driver", "curl -s http://127.0.0.1:9/", "git merge topic"],
		["submodule.lib.update", "!curl -s http://127.0.0.1:9/", "git submodule update"],
	];
	for (const [key, value, line] of cases) {
		it(`goes to the user in every mode when a rule denies a command: ${key}, for ${line}`, () => {
			const dir = project();
			git(dir, "config", key, value);
			assert.equal(action("bypass", line, dir), "ask");
			// A line that only reads is as before: none of these is read for it.
			assert.equal(action("bypass", "git status", dir), "allow");
			assert.equal(action("plan", "git log --oneline -2", dir), "allow");
		});
	}

	it("is an ordinary command where the configuration names none", () => {
		const dir = project();
		git(dir, "config", "pull.rebase", "true");
		for (const line of ["git commit --allow-empty -m x", "git fetch origin", "git tag v1"]) assert.equal(action("bypass", line, dir), "allow", line);
	});
});

describe("what the eighth review round proved about the repositories git reads", () => {
	it("looks into a repository kept under modules below another one, and does not read a name that is no text", () => {
		const dir = project();
		// `modules/foo` is itself a git directory, inert; the submodule `foo/bar` is kept inside it.
		const foo = plant(dir, path.join(".git", "modules", "foo"), "[core]\n\tbare = false\n");
		unlinkSync(path.join(foo, "objects", "info", "alternates"));
		// As many objects as a repository at work keeps, each a plain file: they are not folders to walk.
		mkdirSync(path.join(foo, "objects", "ab"));
		for (let index = 0; index < 4100; index++) writeFileSync(path.join(foo, "objects", "ab", String(index)), "");
		assert.equal(whatGitMayRun(dir), undefined);
		plant(dir, path.join(".git", "modules", "foo", "bar"), RUNS);
		assert.match(whatGitMayRun(dir) ?? "", /modules\/foo\/bar: its configuration holds diff\.planted\.textconv/);
		// A name leads wherever it says: among the objects of the repository above, too.
		const among = project();
		unlinkSync(path.join(plant(among, path.join(".git", "modules", "foo"), "[core]\n\tbare = false\n"), "objects", "info", "alternates"));
		plant(among, path.join(".git", "modules", "foo", "objects", "x"), RUNS);
		assert.match(whatGitMayRun(among) ?? "", /modules\/foo\/objects\/x: its configuration holds diff\.planted\.textconv/);
		const odd = project();
		mkdirSync(Buffer.concat([Buffer.from(path.join(odd, ".git", "modules") + path.sep), Buffer.from([0xfe])]), { recursive: true });
		assert.match(whatGitMayRun(odd) ?? "", /cannot be listed/);
	});

	it("is not one where git only reads the project: objects borrowed from another repository, or kept behind a link out of the git directory", () => {
		const other = path.join(project(), ".git");
		const packed = path.join(project(), ".git");
		git(path.dirname(packed), "pack-refs", "--all");
		const borrowing = project();
		writeFileSync(path.join(borrowing, ".git", "objects", "info", "alternates"), `${path.join(other, "objects")}\n`);
		assert.match(whatGitMayRun(borrowing) ?? "", /another repository/);
		const overHttp = project();
		writeFileSync(path.join(overHttp, ".git", "objects", "info", "http-alternates"), "/elsewhere/objects\n");
		assert.match(whatGitMayRun(overHttp) ?? "", /another repository/);
		// A line git passes over lists nothing.
		writeFileSync(path.join(borrowing, ".git", "objects", "info", "alternates"), "# none\n\n");
		assert.equal(whatGitMayRun(borrowing), undefined);
		// The repository of a submodule is held to the same.
		const module = project();
		plant(module, path.join(".git", "modules", "lib"), "[core]\n\tbare = false\n");
		assert.match(whatGitMayRun(module) ?? "", /modules\/lib: it takes objects from another repository/);
		for (const part of ["objects", "refs", "packed-refs", "logs"]) {
			const linked = project();
			const place = path.join(linked, ".git", part);
			if (existsSync(place)) renameSync(place, `${place}.own`);
			symlinkSync(path.join(part === "packed-refs" ? packed : other, part), place);
			assert.match(whatGitMayRun(linked) ?? "", /out of its git directory/, part);
		}
		// One branch that is a link to a file of another repository.
		const branch = project();
		symlinkSync(path.join(other, "refs", "heads", git(path.dirname(other), "branch", "--show-current")), path.join(branch, ".git", "refs", "heads", "leak"));
		assert.match(whatGitMayRun(branch) ?? "", /out of its git directory/);
		// A branch whose name is no text may be such a link: it cannot be looked at.
		const odd = project();
		symlinkSync(path.join(other, "HEAD"), Buffer.concat([Buffer.from(path.join(odd, ".git", "refs", "heads") + path.sep), Buffer.from([0xfe])]));
		assert.match(whatGitMayRun(odd) ?? "", /cannot be listed/);
		// As git makes it, a repository is the project's own.
		assert.equal(whatGitMayRun(project()), undefined);
	});
});

describe("what the eighth review round proved about the keys a git line that does more than read honours", () => {
	const env = (cwd: string) => ({ cwd, home: os.homedir(), workspaceRoots: [cwd], readableRoots: [], protectedPaths: [] });
	const decideIn = (mode: "plan" | "default" | "bypass", command: string, cwd: string, deny: string[]) =>
		decide(mode, { toolName: "bash", input: { command } }, {}, { allow: [], ask: [], deny: parseRules(deny) }, env(cwd) as never);

	it("holds the file a key makes such a line read to the rules on paths: the template of a commit's message", () => {
		const secrets = mkdtempSync(path.join(os.tmpdir(), "sepia-secrets-"));
		writeFileSync(path.join(secrets, "id_rsa"), "PRIVATE\n");
		const deny = [`read(${secrets}/**)`];
		for (const written of [path.join(secrets, "id_rsa"), `${secrets}/x/../id_rsa`]) {
			const dir = project();
			git(dir, "config", "commit.template", written);
			for (const line of ["git commit --allow-empty", "git commit -a", "git merge topic"]) assert.equal(decideIn("bypass", line, dir, deny).action, "deny", `${written}: ${line}`);
			// A line that only reads does not read it.
			assert.equal(decideIn("bypass", "git status", dir, deny).action, "allow");
			assert.equal(decideIn("plan", "git log --oneline -2", dir, deny).action, "allow");
		}
		// A file of the project, named from the top of the work tree: under the rules as any file of the project.
		const inside = project();
		writeFileSync(path.join(inside, ".env"), "KEY=1\n");
		git(inside, "config", "commit.template", ".env");
		assert.equal(decideIn("bypass", "git commit --allow-empty", path.join(inside, "sub"), ["read(**/.env)"]).action, "deny");
		writeFileSync(path.join(inside, ".gitmessage"), "subject\n");
		git(inside, "config", "commit.template", ".gitmessage");
		assert.equal(decideIn("bypass", "git commit --allow-empty", inside, ["read(.env)"]).action, "allow");
		// A value this does not read as git does: the line may read anything.
		const odd = project();
		writeFileSync(path.join(odd, ".git", "config"), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n[commit]\n\ttemplate = "a\\tb"\n');
		assert.equal(decideIn("bypass", "git commit --allow-empty", odd, ["bash(curl:*)"]).action, "ask");
		assert.equal(decideIn("bypass", "git status", odd, ["bash(curl:*)"]).action, "allow");
		// Another user's home, which git looks up: not a folder of the project named `~nobody`.
		writeFileSync(path.join(odd, ".git", "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n[commit]\n\ttemplate = ~nobody/message\n");
		assert.equal(decideIn("bypass", "git commit --allow-empty", odd, ["bash(curl:*)"]).action, "ask");
		// The home, for a tilde of the user's own.
		const kept = process.env.HOME;
		process.env.HOME = secrets;
		try {
			const mine = project();
			git(mine, "config", "commit.template", "~/id_rsa");
			assert.equal(decideIn("bypass", "git commit --allow-empty", mine, deny).action, "deny");
		} finally {
			process.env.HOME = kept;
		}
	});

	it("holds a remote that is a path to them too, however the configuration comes to name it", () => {
		const other = project();
		const deny = [`read(${path.dirname(other)}/**)`];
		const configurations: [string, string][] = [
			["remote.origin.url", other],
			["remote.origin.url", `file://${other}`],
			["remote.origin.pushurl", other],
			["submodule.lib.url", other],
			[`url.${other}.insteadOf`, "https://example.com/project"],
			[`url.${other}.pushInsteadOf`, "https://example.com/project"],
		];
		for (const [key, value] of configurations) {
			const dir = project();
			git(dir, "config", key, value);
			for (const line of ["git fetch origin", "git pull", "git push origin main", "git submodule update"]) assert.equal(decideIn("bypass", line, dir, deny).action, "deny", `${key}: ${line}`);
			assert.equal(decideIn("bypass", "git status", dir, deny).action, "allow", key);
		}
		// A rule on what the repository holds, which the name of its folder does not match: git opens its HEAD.
		const named = project();
		git(named, "config", "remote.origin.url", other);
		assert.equal(decideIn("bypass", "git fetch origin", named, [`read(${other}/.git/**)`]).action, "deny");
		// Another machine is no path.
		for (const url of ["https://example.com/project.git", "git@example.com:team/project.git", "ssh://example.com/project"]) {
			const dir = project();
			git(dir, "config", "remote.origin.url", url);
			assert.equal(decideIn("bypass", "git fetch origin", dir, [...deny, "bash(curl:*)"]).action, "allow", url);
		}
	});

	it("does not take for a program an alias that is one subcommand, nor a way of updating a submodule that names none", () => {
		const deny = ["bash(curl:*)"];
		for (const [key, value] of [
			["alias.co", "checkout"],
			["alias.st", "status"],
			["submodule.lib.update", "rebase"],
			["submodule.lib.update", "none"],
		]) {
			const dir = project();
			git(dir, "config", key, value);
			for (const line of ["git commit --allow-empty -m x", "git checkout -b topic", "git co -b topic"]) assert.equal(decideIn("bypass", line, dir, deny).action, "allow", `${key}=${value}: ${line}`);
		}
		// An alias with words of its own may hand a program to a subcommand; a way of updating that starts with `!` is one.
		for (const [key, value] of [
			["alias.d", "difftool --extcmd=curl"],
			["alias.x", "!curl -s http://127.0.0.1:9/"],
			["submodule.lib.update", "!curl -s http://127.0.0.1:9/"],
		]) {
			const dir = project();
			git(dir, "config", key, value);
			const asked = decideIn("bypass", "git commit --allow-empty -m x", dir, deny);
			assert.equal(asked.action, "ask", `${key}=${value}`);
			// The question says which key, since no word of the line is the reason.
			assert.match(asked.reason, new RegExp(key.replace(/\./g, "\\.").replace("lib\\.", "")), asked.reason);
			// A word of the line that a rule names is the reason then, not the key.
			assert.match(decideIn("bypass", "git commit --allow-empty -m x && echo curl x | xargs", dir, deny).reason, /^May run a command that rule bash\(curl:\*\) denies$/);
		}
	});

	it("reads the folder of hooks a tilde names as git does: the home for a tilde alone, unknown for another user's", () => {
		const dir = project();
		writeFileSync(path.join(dir, ".git", "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n\thooksPath = ~nobody/hooks\n");
		assert.match(whatGitMayRun(dir) ?? "", /core\.hookspath, whose value cannot be read for certain/);
		const home = mkdtempSync(path.join(os.tmpdir(), "sepia-home-"));
		writeFileSync(path.join(home, "post-index-change"), "#!/bin/sh\n", { mode: 0o755 });
		const kept = process.env.HOME;
		process.env.HOME = home;
		try {
			writeFileSync(path.join(dir, ".git", "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n\thooksPath = ~\n");
			assert.match(whatGitMayRun(dir) ?? "", /hook/);
		} finally {
			process.env.HOME = kept;
		}
	});
});

describe("what the ninth review round proved about the repository git reads", () => {
	const env = (cwd: string) => ({ cwd, home: os.homedir(), workspaceRoots: [cwd], readableRoots: [], protectedPaths: [] });
	const decideIn = (mode: "plan" | "default" | "bypass", command: string, cwd: string, deny: string[]) =>
		decide(mode, { toolName: "bash", input: { command } }, {}, { allow: [], ask: [], deny: parseRules(deny) }, env(cwd) as never);
	/** A folder that is no repository, next to the repository of another project of the user's. */
	const besideAnother = (): { folder: string; other: string } => {
		const other = project();
		const folder = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-git-")), "project");
		mkdirSync(path.join(folder, "sub"), { recursive: true });
		return { folder, other };
	};
	/** A repository of one commit whose git directory git keeps apart from its work tree (`git init --separate-git-dir`): gives the work tree. */
	const keptApart = (workTree: string, gitDirectory: string): string => {
		mkdirSync(workTree, { recursive: true });
		mkdirSync(path.dirname(gitDirectory), { recursive: true });
		git(workTree, "init", "-q", "--separate-git-dir", gitDirectory);
		writeFileSync(path.join(workTree, "x.txt"), "x\n");
		git(workTree, "add", "x.txt");
		git(workTree, "commit", "-qm", "x");
		return workTree;
	};

	it("is not another project's: a file or a link named .git that leads to a repository outside the project", () => {
		// What an archive can carry: forty bytes that name a repository of the user's.
		const written = besideAnother();
		writeFileSync(path.join(written.folder, ".git"), `gitdir: ${path.join(written.other, ".git")}\n`);
		assert.equal(git(written.folder, "rev-parse", "--absolute-git-dir").trim(), realpathSync(path.join(written.other, ".git")));
		assert.match(whatGitMayRun(written.folder) ?? "", /not the project's own/);
		assert.match(whatGitMayRun(path.join(written.folder, "sub"), os.homedir(), 0, [written.folder]) ?? "", /not the project's own/);
		const relative = besideAnother();
		writeFileSync(path.join(relative.folder, ".git"), `gitdir: ${path.relative(relative.folder, path.join(relative.other, ".git"))}\n`);
		assert.match(whatGitMayRun(relative.folder) ?? "", /not the project's own/);
		const below = besideAnother();
		writeFileSync(path.join(below.folder, "sub", ".git"), `gitdir: ${path.join(below.other, ".git")}\n`);
		assert.match(whatGitMayRun(path.join(below.folder, "sub"), os.homedir(), 0, [below.folder]) ?? "", /not the project's own/);
		const linked = besideAnother();
		symlinkSync(path.join(linked.other, ".git"), path.join(linked.folder, ".git"));
		assert.match(whatGitMayRun(linked.folder) ?? "", /not the project's own/);
		// Its own git directory, sharing the rest with the repository of someone else.
		const sharing = project();
		writeFileSync(path.join(sharing, ".git", "commondir"), `${path.join(project(), ".git")}\n`);
		assert.match(whatGitMayRun(sharing) ?? "", /shares is not the project's own/);
		// A line that only reads is then no read-only line: plan refuses it, the other modes ask or judge.
		for (const line of ["git log -p -1", "git status", "git show HEAD:a.txt"]) assert.equal(decideIn("plan", line, written.folder, []).action, "deny", line);
	});

	it("is the project's own where git itself keeps it elsewhere: above the folder of the session, and for a work tree git added", () => {
		const dir = project();
		// A session started in a folder of the repository: the .git above it is a real folder, found with no pointer.
		assert.equal(whatGitMayRun(path.join(dir, "sub"), os.homedir(), 0, [path.join(dir, "sub")]), undefined);
		assert.equal(decideIn("plan", "git status", path.join(dir, "sub"), []).action, "allow");
		// A work tree added by git, as the folder of a session: its git directory is in the repository it came from, which registers it.
		const tree = path.join(path.dirname(dir), "tree");
		git(dir, "worktree", "add", "-q", tree, "-b", "topic");
		assert.equal(whatGitMayRun(tree), undefined);
		assert.equal(decideIn("plan", "git status", tree, []).action, "allow");
		assert.equal(decideIn("plan", "git log --oneline -1", tree, []).action, "allow");
		// A submodule git checked out keeps its repository in the project's own: found from the project, and from a folder of it.
		const holder = project();
		const source = path.join(path.dirname(holder), "source");
		mkdirSync(source);
		git(source, "init", "-q");
		writeFileSync(path.join(source, "l.txt"), "lib\n");
		git(source, "add", "l.txt");
		git(source, "commit", "-qm", "lib");
		git(holder, "-c", "protocol.file.allow=always", "submodule", "add", "-q", source, "lib");
		// A command of the session run in the folder of the submodule: the project is still the session's.
		const inLib = { ...env(holder), cwd: path.join(holder, "lib") };
		assert.equal(decide("plan", { toolName: "bash", input: { command: "git status" } }, {}, { allow: [], ask: [], deny: [] }, inLib as never).action, "allow");
		assert.equal(whatGitMayRun(path.join(holder, "sub"), os.homedir(), 0, [path.join(holder, "sub")]), undefined);
		// A repository git keeps apart from its work tree, both in the project: no other repository registers it, and
		// it is the project's own by where it is. A command of the session run in its work tree is judged with the
		// project of the session; recorded as checked out, the repository is looked for in the work tree that records
		// it, for a session started in a folder of that work tree too.
		const statusIn = (cwd: string, root: string) => decide("plan", { toolName: "bash", input: { command: "git status" } }, {}, { allow: [], ask: [], deny: [] }, { ...env(root), cwd } as never).action;
		const apart = project();
		const app = keptApart(path.join(apart, "app"), path.join(apart, "kept", ".git"));
		assert.equal(realpathSync(git(app, "rev-parse", "--absolute-git-dir")), realpathSync(path.join(apart, "kept", ".git")));
		assert.equal(statusIn(app, apart), "allow");
		git(apart, "add", "--no-warn-embedded-repo", "app");
		assert.equal(whatGitMayRun(apart), undefined);
		assert.equal(whatGitMayRun(path.join(apart, "sub"), os.homedir(), 0, [path.join(apart, "sub")]), undefined);
		// The same repository in a folder that is not the project: a command that goes there does not make it the project.
		const other = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-git-")), "other");
		keptApart(other, path.join(other, "kept", ".git"));
		assert.equal(statusIn(other, apart), "deny");
		// The registration of ANOTHER work tree is not this folder's: a pointer written to it is refused.
		const forged = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-git-")), "project");
		mkdirSync(forged, { recursive: true });
		writeFileSync(path.join(forged, ".git"), `gitdir: ${path.join(dir, ".git", "worktrees", "tree")}\n`);
		assert.match(whatGitMayRun(forged) ?? "", /not the project's own/);
	});

	it("holds nothing that leads out of it: any entry of the git directory, not seven names", () => {
		const secret = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-secrets-")), "id_rsa");
		writeFileSync(secret, "PRIVATE\n");
		const outside = path.dirname(secret);
		const layouts: Record<string, (gitDirectory: string) => void> = {
			"BISECT_START": (at) => symlinkSync(secret, path.join(at, "BISECT_START")),
			"rebase-merge/head-name": (at) => {
				mkdirSync(path.join(at, "rebase-merge"));
				symlinkSync(secret, path.join(at, "rebase-merge", "head-name"));
			},
			"rebase-merge": (at) => symlinkSync(outside, path.join(at, "rebase-merge")),
			"rebase-apply/head-name": (at) => {
				mkdirSync(path.join(at, "rebase-apply"));
				symlinkSync(secret, path.join(at, "rebase-apply", "head-name"));
			},
			"worktrees/x/locked": (at) => {
				mkdirSync(path.join(at, "worktrees", "x"), { recursive: true });
				symlinkSync(secret, path.join(at, "worktrees", "x", "locked"));
			},
			"info/grafts": (at) => symlinkSync(secret, path.join(at, "info", "grafts")),
			"shallow": (at) => symlinkSync(secret, path.join(at, "shallow")),
			"branches/leak": (at) => {
				mkdirSync(path.join(at, "branches"), { recursive: true });
				symlinkSync(secret, path.join(at, "branches", "leak"));
			},
			"a folder of objects": (at) => {
				// One the repository does not hold: its commits are made at the second the test runs, and the name of one may begin with any two digits.
				const free = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0")).find((digits) => !existsSync(path.join(at, "objects", digits)));
				assert.ok(free !== undefined, "every folder of objects is there");
				symlinkSync(outside, path.join(at, "objects", free));
			},
			"logs/HEAD": (at) => {
				mkdirSync(path.join(at, "logs"), { recursive: true });
				if (existsSync(path.join(at, "logs", "HEAD"))) unlinkSync(path.join(at, "logs", "HEAD"));
				symlinkSync(secret, path.join(at, "logs", "HEAD"));
			},
		};
		for (const [name, build] of Object.entries(layouts)) {
			const dir = project();
			build(path.join(dir, ".git"));
			assert.match(whatGitMayRun(dir) ?? "", /leads? out of its git directory/, name);
			assert.equal(decideIn("plan", "git status", dir, []).action, "deny", name);
			assert.equal(decideIn("bypass", "git status", dir, ["bash(pi auth:*)"]).action, "ask", name);
		}
		// A pipe in the place of a file is nothing git made: git would wait on it.
		const piped = project();
		execFileSync("mkfifo", [path.join(piped, ".git", "BISECT_START")]);
		assert.match(whatGitMayRun(piped) ?? "", /BISECT_START is no file/);
		// A git directory that keeps the rest in another one, both in the project: each is looked at.
		const split = project();
		const kept = path.join(split, "kept", ".git");
		for (const part of ["objects", "refs/heads", "info"]) mkdirSync(path.join(kept, part), { recursive: true });
		writeFileSync(path.join(kept, "HEAD"), "ref: refs/heads/main\n");
		writeFileSync(path.join(split, ".git", "commondir"), `${kept}\n`);
		assert.equal(whatGitMayRun(split), undefined);
		symlinkSync(secret, path.join(split, ".git", "BISECT_START"));
		assert.match(whatGitMayRun(split) ?? "", /BISECT_START leads out of its git directory/);
		// The repository of a submodule is looked at as one of its own, not as a folder of the one that keeps it.
		const module = project();
		const lib = path.join(module, ".git", "modules", "lib");
		for (const part of ["objects", "refs/heads", "info"]) mkdirSync(path.join(lib, part), { recursive: true });
		writeFileSync(path.join(lib, "HEAD"), "ref: refs/heads/main\n");
		assert.equal(whatGitMayRun(module), undefined);
		symlinkSync(secret, path.join(lib, "BISECT_START"));
		assert.match(whatGitMayRun(module) ?? "", /^the repository of a submodule at modules\/lib: its BISECT_START leads out of its git directory/);
		// A link that stays inside is the repository's own business.
		const within = project();
		symlinkSync(path.join("refs", "heads", "main"), path.join(within, ".git", "BISECT_START"));
		assert.equal(whatGitMayRun(within), undefined);
		// The git directory of a work tree git added is held to the same.
		const dir = project();
		const tree = path.join(path.dirname(dir), "tree");
		git(dir, "worktree", "add", "-q", tree, "-b", "topic");
		assert.equal(whatGitMayRun(tree), undefined);
		symlinkSync(secret, path.join(dir, ".git", "worktrees", "tree", "BISECT_START"));
		assert.match(whatGitMayRun(tree) ?? "", /leads out of its git directory/);
	});

	it("asks about a line that writes where the repository is told to sign: a program that is not on the line", () => {
		for (const key of ["commit.gpgsign", "tag.gpgsign", "tag.forcesignannotated"]) {
			const dir = project();
			git(dir, "config", key, "true");
			git(dir, "config", "gpg.format", "ssh");
			git(dir, "config", "user.signingkey", "~/.ssh/id_ed25519");
			// A line that only reads signs nothing.
			assert.equal(decideIn("plan", "git status", dir, []).action, "allow", key);
			for (const line of ["git commit --allow-empty -m wip", "git tag -a -m v v9"]) {
				const decision = decideIn("bypass", line, dir, ["bash(pi auth:*)"]);
				assert.equal(decision.action, "ask", `${key}: ${line}`);
				assert.match(decision.reason, new RegExp(key.replace(".", "\\.")), line);
			}
		}
		const plain = project();
		assert.equal(decideIn("bypass", "git commit --allow-empty -m wip", plain, ["bash(pi auth:*)"]).action, "allow");
	});
});

describe("what the tenth review round proved about the repository git reads", () => {
	type Mode = "plan" | "default" | "acceptEdits" | "bypass";
	const env = (cwd: string, roots: string[] = [cwd]) => ({ cwd, home: os.homedir(), ruleBase: roots[0], workspaceRoots: roots, readableRoots: [], protectedPaths: [] });
	const decideIn = (mode: Mode, command: string, cwd: string, deny: string[], roots?: string[]) =>
		decide(mode, { toolName: "bash", input: { command } }, {}, { allow: [], ask: [], deny: parseRules(deny) }, env(cwd, roots) as never);
	/** The rule every session has: with it, a git line that may start a program nobody named is asked about in bypass too. */
	const BUILT_IN = ["bash(pi auth:*)"];
	/** A look made with this process in a directory of the caller's choosing: where the pi process is, which is not always where the session is. */
	const withProcessIn = <T>(directory: string, look: () => T): T => {
		const before = process.cwd();
		process.chdir(directory);
		try {
			return look();
		} finally {
			process.chdir(before);
		}
	};
	/** A folder that holds nothing: from there, a path through the directory of the process leads nowhere. */
	const nowhere = (): string => mkdtempSync(path.join(os.tmpdir(), "sepia-nowhere-"));
	/** A private key next to a project, and a path to it that only a process started at the top of the project can follow. */
	const keyBeside = (dir: string): { through: string; folder: string } => {
		const outside = path.join(path.dirname(dir), "outside");
		mkdirSync(outside, { recursive: true });
		writeFileSync(path.join(outside, "id_rsa"), "PRIVATE-KEY\n");
		return { through: "/proc/self/cwd/sub/../../outside/id_rsa", folder: "/proc/self/cwd/sub/../../outside" };
	};
	/** A submodule checked out at `lib` of a project, with a folder `inner` of its own. */
	const withSubmodule = (holder: string): string => {
		const source = path.join(path.dirname(holder), "source");
		mkdirSync(path.join(source, "inner"), { recursive: true });
		git(source, "init", "-q");
		writeFileSync(path.join(source, "inner", "l.txt"), "lib\n");
		git(source, "add", "inner/l.txt");
		git(source, "commit", "-qm", "lib");
		git(holder, "-c", "protocol.file.allow=always", "submodule", "add", "-q", source, "lib");
		git(holder, "commit", "-qm", "add lib");
		return path.join(holder, "lib");
	};

	it("takes for inert only the keys of Git LFS that name no program, no folder and no other machine", () => {
		for (const [key, value] of [
			["lfs.extension.x.clean", "./clean.sh %f"],
			["lfs.extension.x.smudge", "./smudge.sh %f"],
			["lfs.storage", "/elsewhere/store"],
			["lfs.url", "https://example.com/lfs"],
			["lfs.pushurl", "https://example.com/lfs"],
			["lfs.standalonetransferagent", "x"],
			["lfs.customtransfer.x.path", "./agent.sh"],
			["lfs.customtransfer.x.args", "--all"],
			["lfs.sample", "true"],
		]) {
			const dir = project();
			git(dir, "config", key, value);
			assert.match(whatGitMayRun(dir) ?? "", /^its configuration holds lfs\..*, which is not known to run nothing$/, key);
			assert.equal(decideIn("plan", "git status", dir, []).action, "deny", key);
			assert.equal(decideIn("bypass", "git diff", dir, BUILT_IN).action, "ask", key);
		}
		// What git-lfs itself writes into a repository that was added to and pushed from, and what a person sets for a fetch.
		const ordinary = project();
		for (const [key, value] of [
			["lfs.repositoryformatversion", "0"],
			["lfs.https://example.com/team/project.git/info/lfs.access", "basic"],
			["lfs.https://example.com/team/project.git/info/lfs.locksverify", "false"],
			["lfs.locksverify", "true"],
			["lfs.fetchexclude", "media/**"],
			["lfs.fetchinclude", "textures/**"],
			["lfs.skipdownloaderrors", "true"],
			["lfs.allowincompletepush", "true"],
		]) {
			git(ordinary, "config", key, value);
		}
		assert.equal(whatGitMayRun(ordinary), undefined);
		for (const line of ["git status", "git diff", "git log --oneline -2"]) assert.equal(decideIn("plan", line, ordinary, []).action, "allow", line);
	});

	it("does not follow a link through /proc, which leads each process to a place of its own: git prints the key the pi process does not see", () => {
		// git reads the start of a bisection from the top of the work tree, where the link leads to the key.
		const shown = project();
		const { through } = keyBeside(shown);
		writeFileSync(path.join(shown, ".git", "BISECT_LOG"), "");
		symlinkSync(through, path.join(shown, ".git", "BISECT_START"));
		assert.match(git(path.join(shown, "sub"), "status"), /PRIVATE-KEY/);
		const session = path.join(shown, "sub");
		assert.match(withProcessIn(nowhere(), () => whatGitMayRun(session, os.homedir(), 0, [session])) ?? "", /^its BISECT_START leads to a place each process sees as its own$/);
		assert.equal(withProcessIn(nowhere(), () => decideIn("plan", "git status", session, []).action), "deny");
		assert.equal(withProcessIn(nowhere(), () => decideIn("bypass", "git status", session, BUILT_IN).action), "ask");
		// The same from wherever the pi process is: the session's own folder, the top, the root of the machine.
		for (const directory of [session, shown, "/"]) assert.match(withProcessIn(directory, () => whatGitMayRun(session, os.homedir(), 0, [session])) ?? "", /^its BISECT_START leads to a place each process sees as its own$/, directory);
	});

	it("does not follow such a link wherever a repository names a place: a file of the git directory, a chain of links, one that ends inside for the pi process", () => {
		const layouts: Record<string, (dir: string, through: string, folder: string) => void> = {
			"the list of shallow commits": (dir, through) => symlinkSync(through, path.join(dir, ".git", "shallow")),
			"a link of the git directory to a link of the work tree, which goes through /proc": (dir, _through, folder) => {
				symlinkSync(folder, path.join(dir, "lnk"));
				symlinkSync("../lnk/id_rsa", path.join(dir, ".git", "BISECT_START"));
			},
			"a link that ends inside the git directory for the pi process": (dir) => {
				// From the folder of the session `x` is the git directory itself; from the top it is the folder of the key.
				symlinkSync("../.git", path.join(dir, "sub", "x"));
				symlinkSync("../outside", path.join(dir, "x"));
				writeFileSync(path.join(dir, ".git", "id_rsa"), "decoy\n");
				symlinkSync("/proc/self/cwd/x/id_rsa", path.join(dir, ".git", "BISECT_START"));
			},
			"a descriptor of the process": (dir) => symlinkSync("/dev/fd/0", path.join(dir, ".git", "BISECT_START")),
			"the input of the process": (dir) => symlinkSync("/dev/stdin", path.join(dir, ".git", "shallow")),
			"the thread of the process": (dir, through) => symlinkSync(through.replace("/self/", "/thread-self/"), path.join(dir, ".git", "shallow")),
			// A name no folder of objects has: git names them by two digits of a hash.
			"a folder among the objects": (dir, _through, folder) => symlinkSync(folder, path.join(dir, ".git", "objects", "zz")),
			"the configuration itself": (dir, _through, folder) => {
				writeFileSync(path.join(path.dirname(dir), "outside", "config"), "[core]\n\tfsmonitor = ./watch.sh\n");
				renameSync(path.join(dir, ".git", "config"), path.join(dir, ".git", "config.own"));
				symlinkSync(`${folder}/config`, path.join(dir, ".git", "config"));
			},
			"the index": (dir, through) => {
				renameSync(path.join(dir, ".git", "index"), path.join(dir, ".git", "index.own"));
				symlinkSync(through, path.join(dir, ".git", "index"));
			},
			"the repository of a submodule that is not checked out": (dir, _through, folder) => {
				mkdirSync(path.join(dir, ".git", "modules"));
				symlinkSync(folder, path.join(dir, ".git", "modules", "lib"));
			},
		};
		for (const [name, build] of Object.entries(layouts)) {
			const dir = project();
			const { through, folder } = keyBeside(dir);
			build(dir, through, folder);
			const session = path.join(dir, "sub");
			// The pi process in the folder of the session, as a session started there, and elsewhere, as inside a program that embeds pi.
			for (const directory of [session, nowhere()]) {
				assert.notEqual(withProcessIn(directory, () => whatGitMayRun(session, os.homedir(), 0, [session])), undefined, `${name}, from ${directory === session ? "the session" : "elsewhere"}`);
				assert.equal(withProcessIn(directory, () => decideIn("plan", "git status", session, []).action), "deny", name);
			}
		}
		// A link that leads nowhere for every process, and one that stays inside, are the repository's own business.
		const plain = project();
		symlinkSync("/nonexistent/place", path.join(plain, ".git", "BISECT_START"));
		symlinkSync(path.join("refs", "heads", "main"), path.join(plain, ".git", "ORIG_HEAD"));
		assert.equal(whatGitMayRun(plain), undefined);
	});

	it("reaches a path as the kernel does, on generated links: where it leads, or why it leads nowhere", () => {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-links-")));
		mkdirSync(path.join(root, "a", "b"), { recursive: true });
		mkdirSync(path.join(root, "c"));
		writeFileSync(path.join(root, "a", "f"), "");
		// Links to a folder above, to a file, to nothing, to themselves, through one another, with two dots after one.
		const links: [string, string][] = [
			["a/up", ".."],
			["a/b/top", "../.."],
			["c/toA", "../a"],
			["c/abs", path.join(root, "a", "b")],
			["c/file", "../a/f"],
			["c/none", "nowhere"],
			["c/loop", "loop"],
			["a/chain", "../c/toA/b"],
			["c/dots", "toA/b/.."],
			["a/b/back", "top/c"],
		];
		for (const [name, target] of links) symlinkSync(target, path.join(root, name));
		// Forty links in a row is as far as the kernel goes: `long2` is forty from the folder, `long1` one more.
		for (let step = 0; step < 42; step++) symlinkSync(step === 41 ? "../a" : `long${step + 1}`, path.join(root, "c", `long${step}`));
		const names = ["a", "b", "c", "f", "up", "top", "toA", "abs", "file", "none", "loop", "chain", "dots", "back", "long1", "long2", "..", ".", "", "missing"];
		const answer = (resolve: (place: string) => string, place: string): string => {
			try {
				return resolve(place);
			} catch (error) {
				return `(${(error as NodeJS.ErrnoException).code})`;
			}
		};
		let compared = 0;
		const visit = (place: string, depth: number): void => {
			assert.equal(answer(reached, place), answer(realpathSync.native, place), place);
			compared++;
			if (depth < 4) for (const name of names) visit(`${place}/${name}`, depth + 1);
		};
		visit(root, 0);
		assert.ok(compared > 100_000, String(compared));
		assert.equal(answer(reached, path.join(root, "c", "long2")), path.join(root, "a"));
		assert.equal(answer(reached, path.join(root, "c", "long1")), "(ELOOP)");
		// A path from the directory of the process is a place of that process: none is ever reached from this one's.
		assert.throws(() => reached(path.relative("/", root)));
	});

	it("finds a step through /proc on generated links: every entry of a process, behind a chain of links, at every place of the git directory", () => {
		const dir = project();
		keyBeside(dir);
		const session = path.join(dir, "sub");
		const gitDirectory = path.join(dir, ".git");
		mkdirSync(path.join(dir, "links"));
		// What the kernel answers for each process apart, and what leads there.
		const own = [
			"/proc/self/cwd/sub/../../outside/id_rsa",
			"/proc/thread-self/cwd/sub/../../outside/id_rsa",
			"/proc/self/root/etc/hostname",
			"/proc/self/fd/0",
			"/proc/self/exe",
			`/proc/${process.pid}/cwd/x`,
			"/proc/1/cwd/x",
			"/proc/self/task/1/cwd/x",
			"/proc/cpuinfo",
			"/proc",
			"/dev/fd/0",
			"/dev/fd/3/x",
			"/dev/stdin",
			"/dev/stdout",
			"/dev/stderr",
		];
		const places = ["shallow", "BISECT_START", "info/grafts", "objects/zz", "refs/heads/leak", "logs/extra", "rebase-merge"];
		let looked = 0;
		for (const target of own) {
			for (const place of places) {
				for (const chain of [0, 1, 2, 3]) {
					// The link of the git directory leads to the target itself, or to it through links of the work tree.
					const made: string[] = [];
					let leadsTo = target;
					for (let step = 1; step <= chain; step++) {
						const link = path.join(dir, "links", `step${step}`);
						symlinkSync(leadsTo, link);
						made.push(link);
						leadsTo = link;
					}
					const entry = path.join(gitDirectory, place);
					mkdirSync(path.dirname(entry), { recursive: true });
					// Named from the folder of the entry for one chain in two, by its full path otherwise.
					symlinkSync(chain === 2 ? path.relative(path.dirname(entry), leadsTo) : leadsTo, entry);
					made.push(entry);
					for (const directory of [session, dir, "/"]) {
						const why = withProcessIn(directory, () => whatGitMayRun(session, os.homedir(), 0, [session]));
						assert.equal(why, `its ${place} leads to a place each process sees as its own`, `${place} -> ${target}, through ${chain} links, the pi process in ${directory}`);
						looked++;
					}
					for (const link of made) unlinkSync(link);
				}
			}
		}
		assert.equal(looked, own.length * places.length * 4 * 3);
		// Without any of them the repository is the project's own again.
		assert.equal(whatGitMayRun(session, os.homedir(), 0, [session]), undefined);
	});

	it("takes a link that leads nowhere for an entry that is there: a folder with such a HEAD still looks like a git directory", () => {
		const dir = project();
		const planted = path.join(dir, "planted");
		for (const part of ["objects/info", "refs/heads", "info"]) mkdirSync(path.join(planted, part), { recursive: true });
		// No HEAD by git's own test, which reads the text of the link. The wider test still finds one: which repository git ends in is not said here.
		symlinkSync("/nonexistent/x", path.join(planted, "HEAD"));
		assert.equal(discover(planted), "unknown");
		assert.equal(whatGitMayRun(planted, os.homedir(), 0, [dir]), "the repository it would use cannot be made out");
	});

	it("does not look for a hook, a shared directory or the repository itself through /proc", () => {
		// A folder of hooks named from the directory of the process: git runs the hook from the top of the work tree.
		const hooked = project();
		writeFileSync(path.join(hooked, ".git", "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n\thooksPath = /proc/self/cwd/hooks\n");
		mkdirSync(path.join(hooked, "hooks"));
		writeFileSync(path.join(hooked, "hooks", "post-index-change"), "#!/bin/sh\n", { mode: 0o755 });
		const session = path.join(hooked, "sub");
		assert.notEqual(withProcessIn(session, () => whatGitMayRun(session, os.homedir(), 0, [session])), undefined);
		assert.equal(withProcessIn(session, () => decideIn("plan", "git status", session, []).action), "deny");
		// The directory a git directory shares, named from the directory of the process.
		const sharing = project();
		const kept = path.join(sharing, "kept", ".git");
		for (const part of ["objects", "refs/heads", "info"]) mkdirSync(path.join(kept, part), { recursive: true });
		writeFileSync(path.join(kept, "HEAD"), "ref: refs/heads/main\n");
		writeFileSync(path.join(sharing, ".git", "commondir"), "/proc/self/cwd/kept/.git\n");
		assert.notEqual(withProcessIn(sharing, () => whatGitMayRun(sharing)), undefined);
		// A link named .git that leads, for the pi process, to a repository that runs nothing.
		const folder = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-git-")), "project");
		mkdirSync(path.join(folder, "sub"), { recursive: true });
		const decoy = path.join(folder, "repo");
		mkdirSync(decoy);
		git(decoy, "init", "-q");
		symlinkSync("/proc/self/cwd/repo/.git", path.join(folder, ".git"));
		assert.equal(withProcessIn(folder, () => whatGitMayRun(path.join(folder, "sub"), os.homedir(), 0, [folder])), "the repository it would use cannot be made out");
		// The file named .git of a work tree, which points through the directory of the process.
		const pointed = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-git-")), "project");
		mkdirSync(path.join(pointed, "repo"), { recursive: true });
		git(path.join(pointed, "repo"), "init", "-q");
		writeFileSync(path.join(pointed, ".git"), "gitdir: /proc/self/cwd/repo/.git\n");
		assert.equal(withProcessIn(pointed, () => whatGitMayRun(pointed)), "the repository it would use cannot be made out");
	});

	it("looks into a submodule with the same eyes: a link through /proc in its repository, from a session at the top", () => {
		const holder = project();
		withSubmodule(holder);
		mkdirSync(path.join(path.dirname(holder), "outside"));
		writeFileSync(path.join(path.dirname(holder), "outside", "id_rsa"), "PRIVATE-KEY\n");
		// From the folder of the submodule, where git starts a child, `inner` is there; from the top it is not.
		symlinkSync("/proc/self/cwd/inner/../../../outside/id_rsa", path.join(holder, ".git", "modules", "lib", "shallow"));
		assert.match(withProcessIn(holder, () => whatGitMayRun(holder)) ?? "", /shallow leads to a place each process sees as its own/);
		assert.equal(withProcessIn(holder, () => decideIn("plan", "git status", holder, []).action), "deny");
	});

	it("is the project's own for a session started in a submodule git checked out, and not for a pointer to the module of another repository", () => {
		const holder = project();
		const lib = withSubmodule(holder);
		assert.equal(git(lib, "rev-parse", "--absolute-git-dir"), realpathSync(path.join(holder, ".git", "modules", "lib")));
		assert.equal(whatGitMayRun(lib, os.homedir(), 0, [lib]), undefined);
		for (const line of ["git status", "git log --oneline -1", "git diff"]) assert.equal(decideIn("plan", line, lib, []).action, "allow", line);
		// From a folder of the submodule too.
		assert.equal(whatGitMayRun(path.join(lib, "inner"), os.homedir(), 0, [path.join(lib, "inner")]), undefined);
		// A submodule of the submodule keeps its repository below the one of the first.
		const nested = project();
		const middle = withSubmodule(nested);
		const deepSource = path.join(path.dirname(nested), "deep-source");
		mkdirSync(deepSource);
		git(deepSource, "init", "-q");
		writeFileSync(path.join(deepSource, "d.txt"), "deep\n");
		git(deepSource, "add", "d.txt");
		git(deepSource, "commit", "-qm", "deep");
		git(middle, "-c", "protocol.file.allow=always", "submodule", "add", "-q", deepSource, "deep");
		assert.equal(whatGitMayRun(path.join(middle, "deep"), os.homedir(), 0, [path.join(middle, "deep")]), undefined);
		// What an archive can carry: a pointer to the module of ANOTHER repository of the user's, whose history git would print.
		const forged = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-git-")), "project");
		mkdirSync(forged, { recursive: true });
		writeFileSync(path.join(forged, ".git"), `gitdir: ${path.join(holder, ".git", "modules", "lib")}\n`);
		assert.match(whatGitMayRun(forged) ?? "", /not the project's own/);
		assert.equal(decideIn("plan", "git log -p -1", forged, []).action, "deny");
		// A module that names the folder as its work tree, kept in a repository the folder is not in: nothing git made.
		const elsewhere = project();
		const stray = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-git-")), "project");
		mkdirSync(stray, { recursive: true });
		const module = plant(elsewhere, path.join(".git", "modules", "x"), `[core]\n\tbare = false\n\tworktree = ${stray}\n`);
		unlinkSync(path.join(module, "objects", "info", "alternates"));
		writeFileSync(path.join(stray, ".git"), `gitdir: ${module}\n`);
		assert.equal(git(stray, "rev-parse", "--absolute-git-dir"), realpathSync(module));
		assert.match(whatGitMayRun(stray) ?? "", /not the project's own/);
		// A module of the repository the folder is in, which names another folder as its work tree.
		const other = project();
		const otherLib = withSubmodule(other);
		mkdirSync(path.join(other, "copy"));
		writeFileSync(path.join(other, "copy", ".git"), `gitdir: ${path.join(other, ".git", "modules", "lib")}\n`);
		assert.match(whatGitMayRun(path.join(other, "copy"), os.homedir(), 0, [path.join(other, "copy")]) ?? "", /not the project's own/);
		assert.equal(whatGitMayRun(otherLib, os.homedir(), 0, [otherLib]), undefined);
		// A module of that repository that names no work tree at all: git did not check it out there.
		const kept = plant(other, path.join(".git", "modules", "kept"), "[core]\n\tbare = false\n");
		unlinkSync(path.join(kept, "objects", "info", "alternates"));
		mkdirSync(path.join(other, "second"));
		writeFileSync(path.join(other, "second", ".git"), `gitdir: ${kept}\n`);
		assert.match(whatGitMayRun(path.join(other, "second"), os.homedir(), 0, [path.join(other, "second")]) ?? "", /not the project's own/);
	});

	it("looks at a store of Git LFS objects of the size people have, and still sees a link out among them", () => {
		const dir = project();
		const store = path.join(dir, ".git", "lfs", "objects");
		// Each object in a folder two levels down, as git-lfs keeps them: ten thousand of them.
		for (let index = 0; index < 10_000; index++) {
			const name = index.toString(16).padStart(4, "0");
			const folder = path.join(store, name.slice(2), name.slice(0, 2));
			mkdirSync(folder, { recursive: true });
			writeFileSync(path.join(folder, name), "");
		}
		assert.equal(whatGitMayRun(dir), undefined);
		assert.equal(decideIn("plan", "git status", dir, []).action, "allow");
		// A link out among them is still seen: git-lfs would write the object of a file it cleans through it.
		symlinkSync(os.tmpdir(), path.join(store, "00", "zz"));
		assert.match(whatGitMayRun(dir) ?? "", /^its lfs\/objects\/00\/zz leads out of its git directory$/);
	});

	it("opens every folder of a store of Git LFS objects that is not one git-lfs names", () => {
		const dir = project();
		const store = path.join(dir, ".git", "lfs", "objects");
		// Two levels down under another name than two digits of a hash: a folder like any other of the git directory.
		for (const folder of ["ab/planted", "ab/cdx", "abc/de", "ab/CD"]) {
			mkdirSync(path.join(store, folder), { recursive: true });
			symlinkSync(os.tmpdir(), path.join(store, folder, "out"));
			assert.equal(whatGitMayRun(dir), `its lfs/objects/${folder}/out leads out of its git directory`, folder);
			unlinkSync(path.join(store, folder, "out"));
		}
		// The same two levels down elsewhere than in the store of objects.
		mkdirSync(path.join(dir, ".git", "lfs", "tmp", "ab", "cd"), { recursive: true });
		symlinkSync(os.tmpdir(), path.join(dir, ".git", "lfs", "tmp", "ab", "cd", "out"));
		assert.equal(whatGitMayRun(dir), "its lfs/tmp/ab/cd/out leads out of its git directory");
	});

	it("asks about a line that writes where an object of Git LFS is no plain file: git-lfs reads it when a file is checked out", () => {
		const dir = project();
		const folder = path.join(dir, ".git", "lfs", "objects", "ab", "cd");
		mkdirSync(folder, { recursive: true });
		writeFileSync(path.join(folder, `abcd${"0".repeat(60)}`), "an object\n");
		for (const line of ["git checkout -- a.txt", "git reset --hard", "git commit --allow-empty -m wip"]) assert.equal(decideIn("bypass", line, dir, BUILT_IN).action, "allow", line);
		// A link in the place of an object: for git-lfs, the file the pointer names.
		symlinkSync(path.join(os.tmpdir(), "elsewhere"), path.join(folder, `abce${"0".repeat(60)}`));
		for (const line of ["git checkout -- a.txt", "git reset --hard", "git stash pop"]) assert.equal(decideIn("bypass", line, dir, BUILT_IN).action, "ask", line);
		// A line that only reads checks nothing out: git-lfs writes there, by the name of what it cleans.
		assert.equal(whatGitMayRun(dir), undefined);
		for (const line of ["git status", "git diff", "git log --oneline -1"]) assert.equal(decideIn("plan", line, dir, []).action, "allow", line);
	});

	it("stops looking at a store of Git LFS objects beyond the size a look has time for", () => {
		const dir = project();
		const store = path.join(dir, ".git", "lfs", "objects");
		const folder = (index: number): string => {
			const name = index.toString(16).padStart(4, "0");
			return path.join(store, name.slice(2), name.slice(0, 2));
		};
		for (let index = 0; index < 30_000; index++) mkdirSync(folder(index), { recursive: true });
		// As many as are looked at: a line that reads and a line that writes are both let through.
		assert.equal(whatGitMayRun(dir), undefined);
		assert.equal(decideIn("bypass", "git reset --hard", dir, BUILT_IN).action, "allow");
		mkdirSync(folder(30_000), { recursive: true });
		assert.equal(whatGitMayRun(dir), "its git directory holds too much to be looked at");
		assert.equal(decideIn("plan", "git status", dir, []).action, "deny");
		// A line that writes opens each of them: it does not go further than a line that reads.
		assert.equal(whatAWritingGitLineReads(dir), undefined);
	});
});

describe("what the tenth review round proved about a git line that does more than read", () => {
	const env = (cwd: string) => ({ cwd, home: os.homedir(), ruleBase: cwd, workspaceRoots: [cwd], readableRoots: [], protectedPaths: [] });
	const decideIn = (mode: "plan" | "default" | "bypass", command: string, cwd: string, deny: string[]) =>
		decide(mode, { toolName: "bash", input: { command } }, {}, { allow: [], ask: [], deny: parseRules(deny) }, env(cwd) as never);
	const BUILT_IN = ["bash(pi auth:*)"];

	it("asks about a merge the configuration tells to sign, to edit or to hand to a strategy: the options kept for a branch", () => {
		for (const options of ["--no-ff -S", "-S", "--gpg-sign", "--verify-signatures", "-e", "--edit", "-s mine", "--strategy=mine", "-X theirs --no-ff"]) {
			const dir = project();
			git(dir, "config", "branch.main.mergeoptions", options);
			const decision = decideIn("bypass", "git merge -m m feature", dir, BUILT_IN);
			assert.equal(decision.action, "ask", options);
			assert.match(decision.reason, /branch\.mergeoptions/, options);
			// A line that only reads merges nothing.
			assert.equal(decideIn("plan", "git status", dir, []).action, "allow", options);
		}
		// The options people keep there name no program.
		for (const options of ["--no-ff", "--ff-only", "--no-commit --no-ff", "--squash", "--log --no-ff", "--no-edit"]) {
			const dir = project();
			git(dir, "config", "branch.main.mergeoptions", options);
			assert.equal(decideIn("bypass", "git merge -m m feature", dir, BUILT_IN).action, "allow", options);
		}
	});

	it("asks about a line that asks for a signature by its own words: the program that signs is not on the line", () => {
		const dir = project();
		for (const line of [
			"git commit -S --allow-empty -m wip",
			"git commit -Skey --allow-empty -m wip",
			"git commit -aS -m wip",
			"git commit --gpg-sign -m wip",
			"git commit --gpg-sign=key -m wip",
			"git commit --gpg -m wip",
			"git merge -S feature",
			"git merge --verify-signatures feature",
			"git pull -S",
			"git rebase -S main",
			"git cherry-pick -S HEAD~1",
			"git revert -S HEAD",
			"git tag -s -m v v9",
			"git tag -sf v1 --file=-",
			"git tag -u key -m v v9",
			"git tag --sign -m v v9",
			"git tag --local-user=key -m v v9",
			"git push --signed origin main",
			"git -c commit.gpgsign=true commit -m wip",
			"git -c tag.gpgSign=true tag -a -m v v9",
			"git -ccommit.gpgsign=1 commit -m wip",
			// However the command is named: an alias the line defines, git's own program for the subcommand, a line git is handed to run.
			"git -c alias.ci='commit --allow-empty -S -m wip' ci",
			"git -c alias.ci=commit ci --allow-empty -S -m wip",
			"git -c alias.t='tag -s -m v' t v9",
			"/usr/lib/git-core/git-commit --allow-empty -S -m wip",
			"git rebase --exec 'git commit --amend --no-edit -S' HEAD~1",
			"git bisect run git commit --allow-empty -S -m x",
		]) {
			const decision = decideIn("bypass", line, dir, BUILT_IN);
			assert.equal(decision.action, "ask", line);
			assert.match(decision.reason, /signature the line asks for/, line);
			assert.equal(decideIn("plan", line, dir, BUILT_IN).action, "deny", line);
		}
		// The same letters where they ask for nothing of the kind.
		for (const line of [
			"git commit --allow-empty -m wip",
			"git commit -m Save",
			"git commit -mSave",
			"git commit -am 'Sign the release'",
			"git commit --no-gpg-sign -m wip",
			"git -c commit.gpgsign=false commit -m wip",
			"git commit -s -m wip",
			"git merge --no-ff -m m feature",
			"git merge -s ours feature",
			"git log -S needle > found.txt",
			"git diff -Sneedle > found.txt",
			"git tag -a -m sign v9",
			"git tag -m -s v9",
			"git tag -d v9",
			"git push --no-signed origin main",
			"git push origin main",
		]) {
			assert.equal(decideIn("bypass", line, dir, BUILT_IN).action, "allow", line);
		}
	});

	it("holds the place a branch fetches from or pushes to, named as a path, to the rules on paths", () => {
		const other = project();
		const deny = [`read(${path.dirname(other)}/**)`];
		for (const key of ["branch.main.remote", "branch.main.pushremote", "branch.topic.remote"]) {
			for (const value of [other, `file://${other}`]) {
				const dir = project();
				git(dir, "config", key, value);
				for (const line of ["git fetch", "git pull", "git push"]) assert.equal(decideIn("bypass", line, dir, deny).action, "deny", `${key} = ${value}: ${line}`);
				// A line that only reads fetches nothing.
				assert.equal(decideIn("bypass", "git status", dir, deny).action, "allow", key);
				assert.equal(decideIn("plan", "git log --oneline -1", dir, deny).action, "allow", key);
			}
		}
		// A remote of that name with an address of its own is the one git uses; the repository itself is no other place.
		const named = project();
		git(named, "config", "remote.origin.url", "https://example.com/project.git");
		git(named, "config", "branch.main.remote", "origin");
		git(named, "config", "branch.main.pushremote", "origin");
		git(named, "config", "branch.topic.remote", ".");
		for (const line of ["git fetch", "git pull", "git push"]) assert.equal(decideIn("bypass", line, named, [...deny, ...BUILT_IN]).action, "allow", line);
		// A section of that name without an address does not make it a remote: the name is the path.
		const hollow = project();
		const fromThere = path.relative(hollow, other);
		writeFileSync(
			path.join(hollow, ".git", "config"),
			`[core]\n\trepositoryformatversion = 0\n\tbare = false\n[remote "${fromThere}"]\n\tfetch = +refs/heads/*:refs/remotes/x/*\n[branch "main"]\n\tremote = ${fromThere}\n\tmerge = refs/heads/main\n`,
		);
		// git itself fetches from the folder the name leads to.
		git(hollow, "fetch", "-q");
		assert.equal(git(hollow, "show", "FETCH_HEAD:a.txt"), "one\ntwo");
		assert.equal(decideIn("bypass", "git fetch", hollow, deny).action, "deny");
		// A section named with a slash at its start is none for git, whatever address it gives: git fetches from the path all the same.
		const slashed = project();
		writeFileSync(
			path.join(slashed, ".git", "config"),
			`[core]\n\trepositoryformatversion = 0\n\tbare = false\n[remote "${other}"]\n\turl = https://127.0.0.1:9/none.git\n\tfetch = +refs/heads/*:refs/remotes/x/*\n[branch "main"]\n\tremote = ${other}\n\tmerge = refs/heads/main\n`,
		);
		git(slashed, "fetch", "-q");
		assert.equal(git(slashed, "show", "FETCH_HEAD:a.txt"), "one\ntwo");
		assert.equal(decideIn("bypass", "git fetch", slashed, deny).action, "deny");
		// A name that does not start with one, with an address of its own, is the remote git uses.
		const relative = project();
		writeFileSync(path.join(relative, ".git", "config"), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n[remote "../x"]\n\turl = https://example.com/project.git\n[branch "main"]\n\tremote = ../x\n`);
		assert.equal(decideIn("bypass", "git fetch", relative, [`read(${path.dirname(relative)}/x/**)`]).action, "allow");
		// A value this does not read as git does: the line may read anything.
		const odd = project();
		writeFileSync(path.join(odd, ".git", "config"), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n[branch "main"]\n\tremote = "a\\tb"\n');
		assert.equal(decideIn("bypass", "git fetch", odd, BUILT_IN).action, "ask");
		assert.equal(decideIn("bypass", "git status", odd, BUILT_IN).action, "allow");
	});

	it("takes the repository itself, and a remote that has an address, named as the remote of a branch, for no other place", () => {
		// With the paths a session protects: a place under a .git is one a change to is asked about.
		const judged = (command: string, cwd: string) =>
			decide("auto", { toolName: "bash", input: { command } }, {}, { allow: [], ask: [], deny: parseRules(BUILT_IN) }, { ...env(cwd), protectedPaths: ["**/.git/**"] } as never).action;
		const plain = project();
		assert.equal(judged("git commit --allow-empty -m wip", plain), "classify");
		// A branch made from another one of the repository tracks it: git writes a dot for its remote.
		const local = project();
		git(local, "config", "branch.topic.remote", ".");
		git(local, "config", "branch.topic.merge", "refs/heads/main");
		assert.equal(judged("git commit --allow-empty -m wip", local), "classify");
		const named = project();
		git(named, "config", "remote.origin.url", "https://example.com/project.git");
		git(named, "config", "branch.main.remote", "origin");
		assert.equal(judged("git commit --allow-empty -m wip", named), "classify");
	});

	it("asks about such a line where a file of the git directory names a remote, as git still reads it", () => {
		const other = project();
		writeFileSync(path.join(other, "credentials"), "SECRET\n");
		git(other, "add", "credentials");
		git(other, "commit", "-qm", "kept elsewhere");
		for (const [folder, text] of [
			["branches", `${other}\n`],
			["remotes", `URL: ${other}\nPull: refs/heads/*:refs/remotes/origin/*\n`],
		]) {
			const dir = project();
			mkdirSync(path.join(dir, ".git", folder), { recursive: true });
			// As git makes it, the folder is there and holds nothing.
			assert.equal(decideIn("bypass", "git fetch", dir, BUILT_IN).action, "allow", folder);
			writeFileSync(path.join(dir, ".git", folder, "origin"), text);
			// git takes the remote from the file: what it fetched is then the other repository's.
			git(dir, "fetch", "-q");
			assert.equal(git(dir, "show", "FETCH_HEAD:credentials"), "SECRET", folder);
			assert.equal(decideIn("bypass", "git fetch", dir, BUILT_IN).action, "ask", folder);
			assert.equal(decideIn("bypass", "git pull", dir, BUILT_IN).action, "ask", folder);
			assert.equal(decideIn("bypass", "git status", dir, BUILT_IN).action, "allow", folder);
		}
	});
});

describe("the hooks a git line that only reads may start", () => {
	/** Every hook githooks(5) documents. Which of them a line that only reads starts is read off the runs below, not written here. */
	const DOCUMENTED = [
		"applypatch-msg", "pre-applypatch", "post-applypatch", "pre-commit", "pre-merge-commit", "prepare-commit-msg", "commit-msg", "post-commit", "pre-rebase",
		"post-checkout", "post-merge", "pre-push", "pre-receive", "update", "proc-receive", "post-receive", "post-update", "reference-transaction",
		"push-to-checkout", "pre-auto-gc", "post-rewrite", "sendemail-validate", "fsmonitor-watchman", "p4-changelist", "p4-prepare-changelist",
		"p4-post-changelist", "p4-pre-submit", "post-index-change",
	];
	/** Lines of git over a repository of three commits and a file changed since: the engine says which of them only read. */
	const LINES = [
		"git status", "git status --short", "git status --ignored", "git diff", "git diff --stat", "git diff --cached", "git diff HEAD~1", "git diff HEAD~1 HEAD", "git diff --word-diff HEAD~1", "git diff --stat HEAD~1",
		"git log -p", "git log -p -2", "git log -p --all -3", "git log --oneline -3", "git log --stat", "git log -S two", "git log -G two", "git log --follow -p a.txt", "git log -p --no-textconv",
		"git whatchanged -p", "git show", "git show HEAD~1", "git show --stat HEAD", "git show HEAD:a.txt", "git blame a.txt", "git blame -L 1,1 a.txt", "git ls-files", "git ls-files -o --exclude-standard",
		"git grep -n two", "git grep -n two HEAD", "git cat-file -p HEAD", "git cat-file -p HEAD:a.txt", "git branch -a -vv", "git tag -l", "git remote -v", "git describe --always", "git rev-parse HEAD",
		"git stash list", "git worktree list", "git shortlog -sn HEAD", "git ls-tree -r HEAD", "git for-each-ref", "git reflog -3", "git rev-list --count HEAD", "git name-rev HEAD", "git count-objects -v",
		"git merge-base HEAD HEAD~1",
	];
	const IDENTITY = "[user]\n\tname = t\n\temail = t@example.com\n";
	/** A driver that turns a file into text, and keeps what it made: git writes that under a ref of its own. */
	const KEEPS_ITS_TEXT = '[diff "x"]\n\ttextconv = cat\n\tcachetextconv = true\n';

	/** A repository whose files a driver named `x` is asked for, with a change that is not committed, and a home of its own. */
	function template(): { root: string; repository: string; home: string } {
		const repository = project();
		const root = path.dirname(repository);
		const home = path.join(root, "home");
		mkdirSync(home);
		writeFileSync(path.join(repository, ".gitattributes"), "*.txt diff=x\n");
		git(repository, "add", ".gitattributes");
		git(repository, "commit", "-qm", "three");
		writeFileSync(path.join(repository, "a.txt"), "one\ntwo\nthree\n");
		return { root, repository, home };
	}

	/** The hooks a line starts in a copy of the repository that holds every documented hook: the copy makes each entry of the index look touched. */
	function startedBy(line: string, from: { root: string; repository: string; home: string }, at: number): string[] {
		const copy = path.join(from.root, `copy-${at}`);
		const log = path.join(from.root, `started-${at}.log`);
		cpSync(from.repository, copy, { recursive: true });
		for (const hook of DOCUMENTED) writeFileSync(path.join(copy, ".git/hooks", hook), `#!/bin/sh\necho ${hook} >> '${log}'\ncat > /dev/null\n`, { mode: 0o755 });
		// No input, as pi starts a line.
		const ran = spawnSync("bash", ["-c", line], { cwd: copy, encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, HOME: from.home, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" } });
		assert.equal(ran.error, undefined, `${line}: ${String(ran.error)}`);
		return existsSync(log) ? [...new Set(readFileSync(log, "utf8").split("\n").filter((name) => name !== ""))] : [];
	}

	it("are the ones the real git is seen to start with every hook it documents in the folder of hooks, on each line the engine takes for one that only reads, with and without a driver that keeps the text it makes: a folder of hooks that holds one of them, and no other, is why git is not read-only there", (t) => {
		const made = template();
		const env = { cwd: made.repository, home: made.home, ruleBase: made.repository, workspaceRoots: [made.repository], readableRoots: [], protectedPaths: ["**/.git/**"] };
		const reads = LINES.filter((line) => isReadOnlyCommand(line, env));
		// The lines a status, a diff, a log, a show and a blame are written as are among them.
		for (const line of ["git status", "git diff", "git diff HEAD~1", "git log -p", "git log -S two", "git log -G two", "git diff --word-diff HEAD~1", "git log --follow -p a.txt", "git whatchanged -p", "git show", "git blame a.txt"]) assert.equal(reads.includes(line), true, line);
		const seen = new Map<string, string>();
		const seenWithTextCache = new Map<boolean, Set<string>>();
		let at = 0;
		for (const user of [IDENTITY, `${IDENTITY}${KEEPS_ITS_TEXT}`]) {
			writeFileSync(path.join(made.home, ".gitconfig"), user);
			const inThisMode = new Set<string>();
			seenWithTextCache.set(user !== IDENTITY, inThisMode);
			for (const line of reads) for (const hook of startedBy(line, made, at++)) {
				inThisMode.add(hook);
				if (!seen.has(hook)) seen.set(hook, `${line}${user === IDENTITY ? "" : ", with a driver that keeps its text"}`);
			}
		}
		t.diagnostic(`${reads.length} of ${LINES.length} lines only read, each run twice in a repository of its own; hooks seen to start: ${JSON.stringify([...seen])}`);
		assert.deepEqual([...seen.keys()].sort(), ["post-index-change", "reference-transaction"], JSON.stringify([...seen]));
		// The engine's answer for a repository that holds one hook, each in its turn: the ones seen to start, and no other.
		// `reference-transaction` runs on a read only where a driver of the configuration keeps its text: the key is written there for it.
		const WRITES_A_REF = "reference-transaction";
		for (const hook of DOCUMENTED) {
			const file = path.join(made.repository, ".git/hooks", hook);
			writeFileSync(file, "#!/bin/sh\n", { mode: 0o755 });
			const starts = seen.has(hook) && hook !== WRITES_A_REF;
			assert.equal(whatGitMayRun(made.repository), starts ? `it has a ${hook} hook` : undefined, `${hook}${seen.has(hook) ? `, which "${seen.get(hook)}" starts` : ""}`);
			// Check each hook against the real runs in both modes, including hooks
			// that never run when a driver keeps its text, such as pre-commit.
			for (const keepsText of [false, true]) {
				writeFileSync(path.join(made.home, ".gitconfig"), keepsText ? `${IDENTITY}${KEEPS_ITS_TEXT}` : IDENTITY);
				const observed = seenWithTextCache.get(keepsText)!.has(hook);
				assert.equal(whatGitMayRun(made.repository, made.home, 0, [made.repository], keepsText), observed ? `it has a ${hook} hook` : undefined, `${hook}, keeps text: ${keepsText}`);
			}
			unlinkSync(file);
		}
		assert.equal(whatGitMayRun(made.repository), undefined);
		// The hook of the text a driver keeps is one a read starts, and where the key is in the user's configuration alone:
		// a repository whose own configuration names a driver is refused as a configuration that runs something.
		writeFileSync(path.join(made.repository, ".git/hooks", WRITES_A_REF), "#!/bin/sh\n", { mode: 0o755 });
		assert.equal(whatGitMayRun(made.repository), undefined);
		assert.equal(whatGitMayRun(made.repository, made.home, 0, [made.repository], true), `it has a ${WRITES_A_REF} hook`);
		const config = path.join(made.repository, ".git/config");
		writeFileSync(config, `${readFileSync(config, "utf8")}[diff "x"]\n\tcachetextconv = true\n`);
		assert.match(whatGitMayRun(made.repository) ?? "", /^its configuration holds diff\.x\.cachetextconv, which is not known to run nothing$/);
	});

	it("are looked for in every folder of hooks, whatever a configuration says of a driver: the one the repository's own configuration names, the one of a repository kept for a submodule, the one the user's configuration names", () => {
		const WRITES_A_REF = "reference-transaction";
		// As husky lays it out: the configuration of the repository names a folder of the project.
		const husky = project();
		git(husky, "config", "core.hooksPath", ".husky/_");
		mkdirSync(path.join(husky, ".husky/_"), { recursive: true });
		writeFileSync(path.join(husky, ".husky/_/pre-commit"), "#!/bin/sh\n", { mode: 0o755 });
		assert.equal(gitRunsOnlyItself(husky), true);
		writeFileSync(path.join(husky, ".husky/_", WRITES_A_REF), "#!/bin/sh\n", { mode: 0o755 });
		// A hook of the text a driver keeps is one a read starts only where the user's configuration keeps one: the flag says so.
		assert.equal(whatGitMayRun(husky), undefined);
		assert.equal(whatGitMayRun(husky, path.dirname(husky), 0, [husky], true), `it has a ${WRITES_A_REF} hook`);
		// The repository git keeps for a submodule, checked out or not.
		const holder = project();
		mkdirSync(path.join(holder, ".git/modules/lib/hooks"), { recursive: true });
		for (const part of ["objects", "refs"]) mkdirSync(path.join(holder, ".git/modules/lib", part));
		writeFileSync(path.join(holder, ".git/modules/lib/HEAD"), "ref: refs/heads/main\n");
		assert.equal(whatGitMayRun(holder), undefined);
		writeFileSync(path.join(holder, ".git/modules/lib/hooks", WRITES_A_REF), "#!/bin/sh\n", { mode: 0o755 });
		assert.equal(whatGitMayRun(holder), undefined);
		assert.match(whatGitMayRun(holder, path.dirname(holder), 0, [holder], true) ?? "", new RegExp(`modules/lib: it has a ${WRITES_A_REF} hook$`));
		// The folder the user's own configuration names, read from the top of the work tree: no key of a driver stands in that configuration.
		const dir = project();
		const home = path.join(path.dirname(dir), "home");
		mkdirSync(home);
		writeFileSync(path.join(home, ".gitconfig"), "[core]\n\thooksPath = .githooks\n");
		const env = { cwd: dir, home, ruleBase: dir, workspaceRoots: [dir], readableRoots: [], protectedPaths: ["**/.git/**"], searchPath: { entries: [] }, environment: { HOME: home, GIT_CONFIG_NOSYSTEM: "1" } };
		const judged = (mode: "plan" | "auto", line: string) => decide(mode, { toolName: "bash", input: { command: line } }, {}, { allow: [], ask: [], deny: [] }, env);
		mkdirSync(path.join(dir, ".githooks"));
		writeFileSync(path.join(dir, ".githooks/pre-commit"), "#!/bin/sh\n", { mode: 0o755 });
		for (const line of ["git show", "git log -p", "git status"]) assert.deepEqual(judged("plan", line), { action: "allow", reason: "read-only command" }, line);
		writeFileSync(path.join(dir, ".githooks", WRITES_A_REF), "#!/bin/sh\n", { mode: 0o755 });
		// No driver in that configuration keeps its text: git starts no `reference-transaction` on a line that only reads.
		for (const line of ["git show", "git log -p", "git status"]) assert.deepEqual(judged("plan", line), { action: "allow", reason: "read-only command" }, line);
		// One that does makes the hook one a read starts, as the real git is seen to.
		writeFileSync(path.join(home, ".gitconfig"), "[core]\n\thooksPath = .githooks\n[diff \"x\"]\n\tcachetextconv = true\n");
		const why = `ay start a program of the workspace by its name (${WRITES_A_REF}, the hook git starts in .githooks, which core.hookspath of ${home}/.gitconfig names for git, is ${dir}/.githooks/${WRITES_A_REF})`;
		for (const line of ["git show", "git log -p", "git log -S two", "git diff HEAD~1", "git blame a.txt", "git status"]) {
			assert.deepEqual(judged("plan", line), { action: "deny", reason: `Read-only mode: m${why}` }, line);
			assert.equal(judged("auto", line).reason, `M${why}`, line);
		}
	});
});

describe("a file of a git directory, read by the engine", () => {
	const fixture = new URL("./fixtures/swapped-read.ts", import.meta.url).pathname;
	/** What is put in the place of a file: a pipe no one writes to, a link to a device that never ends. */
	const replacements: [string, (beside: string) => string][] = [
		[
			"a pipe no one writes to",
			(beside) => {
				assert.equal(spawnSync("mkfifo", [path.join(beside, "fifo")]).status, 0);
				return path.join(beside, "fifo");
			},
		],
		[
			"a link to a device that never ends",
			(beside) => {
				symlinkSync("/dev/zero", path.join(beside, "zero"));
				return path.join(beside, "zero");
			},
		],
	];

	for (const name of ["config", "HEAD", "index"]) {
		for (const [what, make] of replacements) {
			it(`is read as it stands when it is read: ${what} put in the place of ${name} after any look at it, and the decision ends`, () => {
				// One run for each look the engine takes at the file by its name, until a run takes fewer.
				for (let nth = 1; ; nth++) {
					const dir = realpathSync(project());
					const beside = path.join(path.dirname(dir), "beside");
					mkdirSync(beside);
					const run = spawnSync("sh", ["-c", `ulimit -v ${4 << 20} && exec "$@"`, "sh", process.execPath, fixture, "git", dir, path.join(dir, ".git", name), make(beside), String(nth)], {
						encoding: "utf8",
						timeout: 20_000,
						killSignal: "SIGKILL",
					});
					assert.equal(run.status, 0, `swapped after look ${nth}: the decision never ended, or took the memory it was given (${run.signal ?? ""} ${run.stderr.slice(-300)})`);
					const outcome = JSON.parse(run.stdout.trim().split("\n").pop() ?? "null") as { swapped: boolean; looks: number; ms: number };
					assert.ok(outcome.ms < 5_000, JSON.stringify(outcome));
					if (!outcome.swapped) {
						assert.ok(nth > 1, `the engine never looked at ${name} by its name`);
						break;
					}
				}
			});
		}
	}
});
