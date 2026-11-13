/**
 * Where git finds its repository, and whether that repository makes it run anything but git.
 * A `git status` is a read-only command only as far as it runs nothing else, and that is
 * decided by files: the configuration and the hooks of the repository git discovers from
 * the directory it is started in.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide } from "../extensions/permissions/engine.ts";
import { discover, gitlinksIn, gitRunsOnlyItself, isInertConfig, whatGitMayRun } from "../extensions/permissions/git-repository.ts";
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
		});
	}

	it("is the .git folder git takes, read by git's own test: a HEAD that names a branch or a commit, a link into refs", () => {
		for (const head of [(file: string) => writeFileSync(file, "ref: refs/heads/main\n"), (file: string) => writeFileSync(file, `${"a".repeat(40)}\n`), (file: string) => symlinkSync("refs/heads/main", file)]) {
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
		const secrets = mkdtempSync(path.join(os.tmpdir(), "pi-claw-secrets-"));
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
		const home = mkdtempSync(path.join(os.tmpdir(), "pi-claw-home-"));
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
		const folder = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-git-")), "project");
		mkdirSync(path.join(folder, "sub"), { recursive: true });
		return { folder, other };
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
		// The registration of ANOTHER work tree is not this folder's: a pointer written to it is refused.
		const forged = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-git-")), "project");
		mkdirSync(forged, { recursive: true });
		writeFileSync(path.join(forged, ".git"), `gitdir: ${path.join(dir, ".git", "worktrees", "tree")}\n`);
		assert.match(whatGitMayRun(forged) ?? "", /not the project's own/);
	});

	it("holds nothing that leads out of it: any entry of the git directory, not seven names", () => {
		const secret = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-secrets-")), "id_rsa");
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
			"objects/ab": (at) => symlinkSync(outside, path.join(at, "objects", "ab")),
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
