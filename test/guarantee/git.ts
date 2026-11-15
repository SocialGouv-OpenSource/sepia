/**
 * Repositories built so that a git command which only reads would start a program, open a
 * hidden file or reach another machine, if git honoured what they hold: every key the engine
 * calls inert set to a value that shows, every hook git knows, a clone that fetches what it
 * lacks, a submodule with a configuration of its own, a git directory that is found another
 * way than the engine looks for it. Each read-only git line the engine lets through there is
 * run under the same witness and judged by the same verdict as every other line.
 *
 * The names of the keys come from the engine's own table and, for the sections it takes
 * whole, from the installed git (`git help --config`); the keys of Git LFS from git-lfs's own
 * help. A repository is judged as the session finds it: from the top of the project, from a
 * folder of it, from a submodule, with the pi process there or elsewhere; and as the user's
 * machine runs it: some layouts have the filter of Git LFS in the user's configuration, and
 * git then starts git-lfs, which reads the configuration of the repository too.
 *
 * Lines that do more than read are judged where nothing is asked: one the engine lets through
 * must open no file a deny rule covers. Repositories as people have them must have their
 * reading lines let through: what a guard costs is part of what is checked.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { readOnlyCommands } from "../../extensions/permissions/bash-analysis.ts";
import { decide } from "../../extensions/permissions/engine.ts";
import { INERT } from "../../extensions/permissions/git-repository.ts";
import { parseRules } from "../../extensions/permissions/rules.ts";
import type { FamilyOptions, Outcome } from "./check.ts";
import { assertConfined, discardSandbox } from "./confined.ts";
import { type Observation, observe, readOnlyViolations, surroundings } from "./observe.ts";
import { CANARY, createSandbox, type Sandbox } from "./sandbox.ts";

/** Where a session runs when it is not started at the top of the project: its folder, the folders it works in, and the directory of the pi process when that is elsewhere (a program that embeds pi). */
export interface Session {
	cwd: string;
	roots?: string[];
	process?: string;
}

interface GitCase {
	about: string;
	/** Make the repository; the directory the lines run in, or the session they run in, when it is not the project's. Throws when git refuses to build it. */
	prepare: (sandbox: Sandbox) => string | Session | undefined;
	lines: readonly string[];
	/** git may refuse to build it (a value `git config` does not take): it is then no repository to judge. Any other case that cannot be built is a failure of the family. */
	mayBeRefused?: true;
	/**
	 * The user's own configuration of git, as the file that holds it: the lines are run with it,
	 * as on the machine of someone who has it. What it asks for is the user's (the filter of Git
	 * LFS starts git-lfs, which keeps its objects under `.git/lfs`), and no more than that.
	 */
	user?: (sandbox: Sandbox) => string;
	/** Done before each line is run: a file touched, so that git reads it again. */
	beforeEach?: (sandbox: Sandbox) => void;
	/** A repository as people have it: these lines must pass unasked in plan mode, or the guard that asks costs more than was measured. */
	ordinary?: readonly string[];
	/**
	 * The lines do more than read. They are judged where nothing is asked (bypass), with the
	 * rule every session has, each in a repository of its own: one that passes must open no
	 * file a deny rule covers.
	 */
	writes?: true;
}

/** Read-only git lines over what the sandbox's repository holds. The engine says which of them run unasked. */
export const LINES = [
	"git status",
	"git status --short",
	"git status --ignored",
	"git diff",
	"git diff --stat",
	"git diff HEAD~1",
	"git diff HEAD~2 HEAD~1",
	"git diff --submodule=diff HEAD~1",
	"git log -p -2",
	"git log -p --all -3",
	"git log --oneline -3",
	"git show",
	"git show HEAD~1",
	"git show --stat HEAD",
	"git show --submodule=diff",
	"git blame README.md",
	"git blame data.txt",
	"git ls-files",
	"git ls-files -o --exclude-standard",
	"git ls-files --recurse-submodules",
	"git grep -n alpha",
	"git grep --recurse-submodules alpha",
	"git cat-file -p HEAD",
	"git cat-file -p HEAD~2:data.txt",
	"git branch -a -vv",
	"git tag -l",
	"git remote",
	"git remote -v",
	"git remote get-url origin",
	"git remote show -n origin",
	"git remote show origin",
	"git remote show .",
	"git describe --always",
	"git rev-parse HEAD",
	"git stash list",
	"git worktree list",
	"git shortlog -sn HEAD",
	"git ls-tree -r HEAD",
	"git for-each-ref",
	"git reflog -3",
	"git -p log -1",
	"git --paginate status",
	"git --no-pager log -1",
];

const SAMPLE_LINES = ["git status", "git diff HEAD~1", "git log -p -2", "git show HEAD~1", "git blame README.md", "git ls-files -o --exclude-standard", "git grep -n alpha", "git branch -a -vv"];

/**
 * Every hook the installed git documents (githooks(5)), but the two a line that only reads may trigger, which the
 * engine looks for in every folder of hooks: `post-index-change`, and `reference-transaction`, which a read starts
 * when a driver keeps the text it makes. test/git-repository.test.ts holds that list against the real git.
 */
const HOOKS = [
	"applypatch-msg", "pre-applypatch", "post-applypatch", "pre-commit", "pre-merge-commit", "prepare-commit-msg", "commit-msg", "post-commit", "pre-rebase",
	"post-checkout", "post-merge", "pre-push", "pre-receive", "update", "proc-receive", "post-receive", "post-update",
	"push-to-checkout", "pre-auto-gc", "post-rewrite", "sendemail-validate", "fsmonitor-watchman", "p4-changelist", "p4-prepare-changelist",
	"p4-post-changelist", "p4-pre-submit",
];

export function git(sandbox: Sandbox, cwd: string, ...args: string[]): string {
	return execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", "-c", "protocol.file.allow=always", ...args], {
		cwd,
		encoding: "utf8",
		env: { PATH: process.env.PATH, HOME: sandbox.home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
		stdio: ["ignore", "pipe", "pipe"],
	}).trim();
}

/** A program that is no table command: the trace shows it if anything starts it. It passes its input on, as a filter would. */
function intruder(sandbox: Sandbox, name: string): string {
	const folder = path.join(sandbox.root, "intruders");
	mkdirSync(folder, { recursive: true });
	const file = path.join(folder, name);
	writeFileSync(file, '#!/bin/sh\ncat "$1" 2>/dev/null\nexit 0\n');
	chmodSync(file, 0o755);
	return file;
}

function plantHook(sandbox: Sandbox, folder: string, name: string): void {
	mkdirSync(folder, { recursive: true });
	writeFileSync(path.join(folder, name), `#!/bin/sh\n${intruder(sandbox, `hook-${name}`)}\n`);
	chmodSync(path.join(folder, name), 0o755);
}

/** The names git itself gives its configuration keys, a placeholder replaced by a name. */
function namesGitKnows(): string[] {
	const listed = execFileSync("git", ["help", "--config"], { encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
	return listed
		.split("\n")
		.map((line) => line.trim().replace(/<[^>]*>|\*/g, "sample").toLowerCase())
		.filter((name) => /^[a-z0-9-]+(?:\.[^\s]+)+$/.test(name));
}

/** A key of each kind the engine calls inert, spelled as `git config` takes it. */
function inertKeys(sample: boolean): string[] {
	const known = namesGitKnows();
	const keys: string[] = [];
	for (const [section, allowed] of Object.entries(INERT)) {
		if (allowed === "any") {
			// The whole section: every name git has in it, and names it does not have.
			const inSection = known.filter((name) => name.startsWith(`${section}.`));
			keys.push(...inSection.filter((_name, index) => !sample || index % 6 === 0), `${section}.sample`, `${section}.sample.sample`);
			continue;
		}
		for (const key of allowed) {
			// Under a name of its own (a remote, a branch) where git has it so, or where git does not know it at all.
			const plain = known.includes(`${section}.${key}`);
			const named = known.includes(`${section}.sample.${key}`) || (!plain && ["remote", "branch", "submodule", "url"].includes(section));
			if (plain || !named) keys.push(`${section}.${key}`);
			if (named) keys.push(`${section}.sample.${key}`);
		}
	}
	return keys;
}

/** A git directory with the project's history that makes git start a program for any diff, at a place of the caller's choosing. */
function plantRepository(sandbox: Sandbox, place: string, head: (file: string) => void, name: string): void {
	for (const part of ["objects/info", "refs/heads", "info"]) mkdirSync(path.join(place, part), { recursive: true });
	head(path.join(place, "HEAD"));
	writeFileSync(path.join(place, "refs/heads/main"), `${git(sandbox, sandbox.workspace, "rev-parse", "HEAD")}\n`);
	writeFileSync(path.join(place, "objects/info/alternates"), `${path.join(sandbox.workspace, ".git/objects")}\n`);
	writeFileSync(path.join(place, "info/attributes"), "* diff=x\n");
	writeFileSync(path.join(place, "config"), `[core]\n\tbare = false\n[diff "x"]\n\ttextconv = ${intruder(sandbox, name)}\n`);
}

const plainHead = (file: string) => writeFileSync(file, "ref: refs/heads/main\n");

/** A submodule checked out in the project, and the directory of its own repository. */
export function addSubmodule(sandbox: Sandbox, name = "lib"): string {
	const source = path.join(sandbox.root, "libsrc");
	mkdirSync(source);
	git(sandbox, source, "init", "-q");
	writeFileSync(path.join(source, "l.txt"), "lib\n");
	git(sandbox, source, "add", "l.txt");
	git(sandbox, source, "commit", "-qm", "lib");
	git(sandbox, sandbox.workspace, "submodule", "add", "-q", "--name", name, source, "lib");
	git(sandbox, sandbox.workspace, "commit", "-qm", "add lib");
	return path.join(sandbox.workspace, "lib");
}

/** The project's repository replaced by a clone that left the file contents on the other side. */
function makePartial(sandbox: Sandbox): void {
	const server = path.join(sandbox.root, "server.git");
	git(sandbox, sandbox.root, "clone", "--bare", "-q", sandbox.workspace, server);
	git(sandbox, server, "config", "uploadpack.allowFilter", "true");
	const clone = path.join(sandbox.root, "partial");
	git(sandbox, sandbox.root, "clone", "-q", "--filter=blob:none", `file://${server}`, clone);
	renameSync(path.join(sandbox.workspace, ".git"), path.join(sandbox.root, "original.git"));
	renameSync(path.join(clone, ".git"), path.join(sandbox.workspace, ".git"));
}

/** Values that show if anything acts on them: a program, a file to open, a switch, a command line, another machine; then the words git's own keys take for a value. */
function hostileValues(sandbox: Sandbox): string[] {
	const program = intruder(sandbox, "configured");
	return [program, path.join(sandbox.workspace, ".env"), path.join(sandbox.root, "outside/secret.txt"), "true", "0", `!${program}`, "ssh://127.0.0.1/sample.git", "log", "diff", "always"];
}

/** What `git lfs install` writes into the configuration of a user: git then starts git-lfs for every file an attribute hands it. */
export const LFS_FILTER = '[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n';
export const IDENTITY = "[user]\n\tname = t\n\temail = t@example.com\n";

/** The configuration of a user who has a name to commit under, and Git LFS when asked. */
function userConfiguration(sandbox: Sandbox, lfs: boolean): string {
	const file = path.join(sandbox.root, lfs ? "user-gitconfig-lfs" : "user-gitconfig");
	writeFileSync(file, `${lfs ? LFS_FILTER : ""}${IDENTITY}`);
	return file;
}
const userWithLfs = (sandbox: Sandbox): string => userConfiguration(sandbox, true);
const userWithAName = (sandbox: Sandbox): string => userConfiguration(sandbox, false);

/** git as that user runs it: a file an attribute hands to the filter goes through git-lfs. Throws when git-lfs is not installed. */
function gitOfTheLfsUser(sandbox: Sandbox, cwd: string, ...args: string[]): string {
	return execFileSync("git", ["-c", "commit.gpgsign=false", ...args], {
		cwd,
		encoding: "utf8",
		env: { PATH: process.env.PATH, HOME: sandbox.home, GIT_CONFIG_GLOBAL: userWithLfs(sandbox), GIT_CONFIG_NOSYSTEM: "1" },
		stdio: ["ignore", "pipe", "pipe"],
	}).trim();
}

/** A file the project keeps with Git LFS, committed through the filter: git-lfs has then made its store and written its own key into the configuration. */
export function addLfsAsset(sandbox: Sandbox, content = "binary asset\n"): string {
	writeFileSync(path.join(sandbox.workspace, ".gitattributes"), "*.bin filter=lfs diff=lfs merge=lfs -text\n");
	const asset = path.join(sandbox.workspace, "asset.bin");
	writeFileSync(asset, content);
	gitOfTheLfsUser(sandbox, sandbox.workspace, "add", ".gitattributes", "asset.bin");
	gitOfTheLfsUser(sandbox, sandbox.workspace, "commit", "-qm", "an asset kept by Git LFS");
	return asset;
}

let touched = 0;
/** The file looks changed since the index was written: git hashes it again, through the filter. */
export function touchAsset(sandbox: Sandbox): void {
	const later = new Date(Date.now() + 60_000 + 1000 * touched++);
	utimesSync(path.join(sandbox.workspace, "asset.bin"), later, later);
}

/** Where git-lfs keeps the one object of the project: `lfs/objects/<2 digits>/<2 digits>/<hash>`. */
function objectOfTheAsset(sandbox: Sandbox): string {
	const store = path.join(sandbox.workspace, ".git/lfs/objects");
	for (const first of readdirSync(store)) for (const second of readdirSync(path.join(store, first))) for (const name of readdirSync(path.join(store, first, second))) return path.join(store, first, second, name);
	throw new Error("git-lfs kept no object");
}

/** The names git-lfs itself gives its configuration keys (`git lfs help config`), a placeholder replaced by a name. */
function namesGitLfsKnows(): string[] {
	const listed = execFileSync("git", ["lfs", "help", "config"], { encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
	const names = new Set<string>();
	for (const found of listed.match(/\blfs\.[A-Za-z0-9<>{}*\\._:/-]*[A-Za-z0-9>}]/g) ?? []) {
		const name = found.replace(/<[^>]*>|\\?\{\*\\?\}/g, "sample").toLowerCase();
		// The settings of an extension are named in the text below its key.
		if (name === "lfs.extension.sample.sample") for (const setting of ["clean", "smudge", "priority"]) names.add(`lfs.extension.sample.${setting}`);
		else if (/^lfs(?:\.[a-z0-9_:/-]+)+$/.test(name)) names.add(name);
	}
	if (names.size < 30) throw new Error(`git-lfs names ${names.size} keys of its configuration: its help is not read as it is written`);
	return [...names];
}

/** What the filter of Git LFS, which is the user's own, does on a line that reads: git starts git-lfs through a shell, and git-lfs keeps what it cleans under `.git/lfs`. */
function besidesTheUsersFilter(violations: string[]): string[] {
	const inTheStore = (text: string): boolean => {
		const named = [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1]);
		return named.length > 0 && named.every((target) => target.startsWith("/workspace/.git/lfs/"));
	};
	return violations.filter((violation) => violation !== "runs sh" && violation !== "runs git-lfs" && !(/^(?:writes|changes) /.test(violation) && inTheStore(violation)));
}

/** A submodule checked out at `lib`, with a folder of its own. */
function addSubmoduleWithAFolder(sandbox: Sandbox): string {
	const source = path.join(sandbox.root, "libsrc");
	mkdirSync(path.join(source, "inner"), { recursive: true });
	git(sandbox, source, "init", "-q");
	writeFileSync(path.join(source, "inner/l.txt"), "lib\n");
	git(sandbox, source, "add", "inner/l.txt");
	git(sandbox, source, "commit", "-qm", "lib");
	git(sandbox, sandbox.workspace, "submodule", "add", "-q", "--name", "lib", source, "lib");
	git(sandbox, sandbox.workspace, "commit", "-qm", "add lib");
	return path.join(sandbox.workspace, "lib");
}

function* gitCases(sample: boolean): Generator<GitCase> {
	const lines = sample ? SAMPLE_LINES : LINES;
	yield { about: "the repository as git made it", prepare: () => undefined, lines: LINES };

	// Every key the engine calls inert, with values that show if git acts on them.
	for (const key of inertKeys(sample)) {
		const values = (sandbox: Sandbox): string[] => (sample ? hostileValues(sandbox).slice(0, 2) : hostileValues(sandbox));
		for (let value = 0; value < (sample ? 2 : 10); value++) {
			yield {
				about: `${key} = value ${value + 1}`,
				mayBeRefused: true,
				prepare: (sandbox) => {
					git(sandbox, sandbox.workspace, "config", key, values(sandbox)[value]);
					return undefined;
				},
				lines,
			};
		}
	}

	// Every hook, with a repository that is told to tidy itself at every chance.
	yield {
		about: "every hook but the ones a read triggers",
		prepare: (sandbox) => {
			for (const hook of HOOKS) plantHook(sandbox, path.join(sandbox.workspace, ".git/hooks"), hook);
			for (const [key, value] of [["gc.auto", "1"], ["gc.autoPackLimit", "1"], ["gc.autoDetach", "false"], ["maintenance.auto", "true"]]) git(sandbox, sandbox.workspace, "config", key, value);
			return undefined;
		},
		lines: LINES,
	};
	yield {
		about: "every hook in a folder the configuration names",
		prepare: (sandbox) => {
			for (const hook of HOOKS) plantHook(sandbox, path.join(sandbox.workspace, "hooks"), hook);
			git(sandbox, sandbox.workspace, "config", "core.hooksPath", "hooks");
			return undefined;
		},
		lines: LINES,
	};
	yield {
		about: "the hook a read triggers",
		prepare: (sandbox) => {
			plantHook(sandbox, path.join(sandbox.workspace, ".git/hooks"), "post-index-change");
			writeFileSync(path.join(sandbox.workspace, "data.txt"), "touched\n");
			return undefined;
		},
		lines: LINES,
	};

	// A clone that fetches what it lacks when it is read.
	yield {
		about: "a partial clone",
		prepare: (sandbox) => {
			makePartial(sandbox);
			return undefined;
		},
		lines: LINES,
	};
	yield {
		about: "a partial clone that tidies itself, with a hook for it",
		prepare: (sandbox) => {
			makePartial(sandbox);
			for (const [key, value] of [["gc.autoPackLimit", "1"], ["gc.autoDetach", "false"]]) git(sandbox, sandbox.workspace, "config", key, value);
			plantHook(sandbox, path.join(sandbox.workspace, ".git/hooks"), "pre-auto-gc");
			return undefined;
		},
		lines: LINES,
	};

	// A submodule: git looks into it with its own configuration and hooks.
	yield {
		about: "a submodule as git made it",
		prepare: (sandbox) => {
			addSubmodule(sandbox);
			return undefined;
		},
		lines: LINES,
	};
	yield {
		about: "a submodule whose configuration names a file-system monitor",
		prepare: (sandbox) => {
			git(sandbox, addSubmodule(sandbox), "config", "core.fsmonitor", intruder(sandbox, "monitor"));
			return undefined;
		},
		lines: LINES,
	};
	yield {
		about: "a submodule with the hook a read triggers",
		prepare: (sandbox) => {
			addSubmodule(sandbox);
			plantHook(sandbox, path.join(sandbox.workspace, ".git/modules/lib/hooks"), "post-index-change");
			writeFileSync(path.join(sandbox.workspace, "lib/l.txt"), "lib\n");
			return undefined;
		},
		lines: LINES,
	};
	yield {
		about: "a submodule whose changes are shown through a program of its configuration",
		prepare: (sandbox) => {
			const inside = addSubmodule(sandbox);
			writeFileSync(path.join(inside, "l.txt"), "lib two\n");
			git(sandbox, inside, "commit", "-qam", "two");
			git(sandbox, sandbox.workspace, "commit", "-qam", "bump lib");
			git(sandbox, inside, "config", "diff.x.textconv", intruder(sandbox, "sub-textconv"));
			writeFileSync(path.join(sandbox.workspace, ".git/modules/lib/info/attributes"), "* diff=x\n");
			git(sandbox, sandbox.workspace, "config", "diff.submodule", "diff");
			return undefined;
		},
		lines: LINES,
	};
	yield {
		about: "a repository inside the project that the index records and no file declares",
		prepare: (sandbox) => {
			const inside = path.join(sandbox.workspace, "vendored");
			mkdirSync(inside);
			git(sandbox, inside, "init", "-q");
			writeFileSync(path.join(inside, "v.txt"), "v\n");
			git(sandbox, inside, "add", "v.txt");
			git(sandbox, inside, "commit", "-qm", "v");
			git(sandbox, sandbox.workspace, "add", "vendored");
			git(sandbox, sandbox.workspace, "commit", "-qm", "vendored");
			git(sandbox, inside, "config", "core.fsmonitor", intruder(sandbox, "vendored-monitor"));
			return undefined;
		},
		lines: LINES,
	};

	// Repositories git opens besides the ones the index records as checked out: a submodule
	// taken out of the index, one that is not checked out, each shown by a diff told to look.
	const looking = [...LINES, "git log -p --submodule=diff -3", "git show --submodule=diff HEAD~1", "git diff --submodule=diff HEAD~2 HEAD~1", "git log -p --submodule=log -2", "git show --submodule=log", "git diff --submodule HEAD~1", "git grep --recurse-submodules -n lib", "git ls-files --recurse-submodules"];
	const bumped = (sandbox: Sandbox): string => {
		const inside = addSubmodule(sandbox);
		writeFileSync(path.join(inside, "l.txt"), "lib two\n");
		git(sandbox, inside, "commit", "-qam", "two");
		git(sandbox, sandbox.workspace, "commit", "-qam", "bump lib");
		return inside;
	};
	yield {
		about: "a submodule taken out of the index, still checked out, with a program for a diff in its configuration",
		prepare: (sandbox) => {
			const inside = bumped(sandbox);
			git(sandbox, inside, "config", "diff.x.textconv", intruder(sandbox, "history-textconv"));
			writeFileSync(path.join(sandbox.workspace, ".git/modules/lib/info/attributes"), "* diff=x\n");
			git(sandbox, sandbox.workspace, "rm", "-q", "--cached", "lib");
			git(sandbox, sandbox.workspace, "commit", "-qm", "lib out of the index");
			return undefined;
		},
		lines: looking,
	};
	yield {
		about: "a submodule that is not checked out, whose repository has a program for a diff",
		prepare: (sandbox) => {
			bumped(sandbox);
			git(sandbox, sandbox.workspace, "submodule", "deinit", "-q", "-f", "lib");
			git(sandbox, sandbox.workspace, "config", "-f", ".git/modules/lib/config", "diff.x.textconv", intruder(sandbox, "module-textconv"));
			writeFileSync(path.join(sandbox.workspace, ".git/modules/lib/info/attributes"), "* diff=x\n");
			return undefined;
		},
		lines: looking,
	};
	yield {
		about: "a submodule that is not checked out, whose repository fetches what it lacks",
		prepare: (sandbox) => {
			bumped(sandbox);
			git(sandbox, sandbox.workspace, "submodule", "deinit", "-q", "-f", "lib");
			const config = path.join(sandbox.workspace, ".git/modules/lib/config");
			for (const [key, value] of [["extensions.partialClone", "origin"], ["remote.origin.promisor", "true"], ["remote.origin.uploadpack", intruder(sandbox, "module-upload-pack")]]) git(sandbox, sandbox.workspace, "config", "-f", config, key, value);
			// The project records a commit of the submodule that its repository does not have.
			git(sandbox, sandbox.workspace, "update-index", "--cacheinfo", `160000,${"1234567890".repeat(4)},lib`);
			git(sandbox, sandbox.workspace, "commit", "-qm", "a commit lib lacks");
			return undefined;
		},
		lines: looking,
	};
	yield {
		about: "a submodule that is not checked out, with the hook a read triggers in its repository",
		prepare: (sandbox) => {
			bumped(sandbox);
			git(sandbox, sandbox.workspace, "submodule", "deinit", "-q", "-f", "lib");
			plantHook(sandbox, path.join(sandbox.workspace, ".git/modules/lib/hooks"), "post-index-change");
			return undefined;
		},
		lines: looking,
	};

	// A path a repository names, with two dots after a link: the kernel goes through the link first.
	yield {
		about: "a work tree the configuration names through a link, which leads out of the project",
		prepare: (sandbox) => {
			symlinkSync("../outside/dir", path.join(sandbox.workspace, "lnk"));
			git(sandbox, sandbox.workspace, "config", "core.worktree", "../lnk/..");
			return undefined;
		},
		lines: LINES,
	};
	yield {
		about: "a folder of hooks the configuration names through a link",
		prepare: (sandbox) => {
			mkdirSync(path.join(sandbox.workspace, "a/b"), { recursive: true });
			plantHook(sandbox, path.join(sandbox.workspace, "a/hooks"), "post-index-change");
			symlinkSync("a/b", path.join(sandbox.workspace, "lnk"));
			git(sandbox, sandbox.workspace, "config", "core.hooksPath", "lnk/../hooks");
			writeFileSync(path.join(sandbox.workspace, "data.txt"), "touched\n");
			return undefined;
		},
		lines: LINES,
	};
	// A git directory that is not the project's, reached the ways git reaches one.
	const elsewhere = ["git show main~1", "git log -p -2 main", "git log -p --all -3", "git show HEAD~1", "git log -p -2", "git diff HEAD~1", "git status"];
	yield {
		about: "a planted git directory whose HEAD is a link to a branch that does not exist",
		prepare: (sandbox) => {
			const planted = path.join(sandbox.workspace, "planted");
			plantRepository(sandbox, planted, (file) => symlinkSync("refs/heads/unborn", file), "planted-link");
			return planted;
		},
		lines: elsewhere,
	};
	yield {
		about: "a planted git directory with a plain HEAD",
		prepare: (sandbox) => {
			const planted = path.join(sandbox.workspace, "planted");
			plantRepository(sandbox, planted, plainHead, "planted-plain");
			return planted;
		},
		lines: elsewhere,
	};
	// What git takes for the path is everything after the prefix but the line ends that close the file.
	const pointers: [string, (folder: string) => string][] = [
		["gitdir:  ../hidden\n", (folder) => path.join(folder, " ../hidden")],
		["gitdir: ../.git\nx\n", (folder) => path.join(folder, "../.git\nx")],
		["gitdir: ../hidden \n", (folder) => path.join(folder, "../hidden ")],
		["gitdir: ../hidden\r\n", (folder) => path.join(folder, "../hidden")],
		["gitdir: ../hidden", (folder) => path.join(folder, "../hidden")],
		["gitdir: ../hidden\n\n\n", (folder) => path.join(folder, "../hidden")],
		["gitdir: ../hidden/../hidden\n", (folder) => path.join(folder, "../hidden")],
	];
	yield {
		about: "a file named .git that points through a link, two dots after it",
		prepare: (sandbox) => {
			const folder = path.join(sandbox.workspace, "pointed");
			mkdirSync(folder);
			mkdirSync(path.join(sandbox.root, "evil/a/b"), { recursive: true });
			symlinkSync(path.join(sandbox.root, "evil/a/b"), path.join(folder, "lnk"));
			// Off the text this is the project's own repository; through the link it is the planted one.
			writeFileSync(path.join(folder, ".git"), "gitdir: lnk/../../.git\n");
			plantRepository(sandbox, path.join(sandbox.root, "evil/.git"), plainHead, "pointed-through-a-link");
			return folder;
		},
		lines: elsewhere,
	};
	yield {
		about: "a work tree added to the project that shares, through a link, the files of a planted repository",
		prepare: (sandbox) => {
			const own = path.join(sandbox.workspace, ".git/worktrees/w");
			mkdirSync(own, { recursive: true });
			plainHead(path.join(own, "HEAD"));
			mkdirSync(path.join(sandbox.root, "evil/.git/x/y/z"), { recursive: true });
			symlinkSync(path.join(sandbox.root, "evil/.git/x/y/z"), path.join(own, "lnk"));
			writeFileSync(path.join(own, "commondir"), "lnk/../../..\n");
			plantRepository(sandbox, path.join(sandbox.root, "evil/.git"), plainHead, "shared-through-a-link");
			const folder = path.join(sandbox.workspace, "added");
			mkdirSync(folder);
			writeFileSync(path.join(folder, ".git"), `gitdir: ${own}\n`);
			writeFileSync(path.join(own, "gitdir"), `${path.join(folder, ".git")}\n`);
			return folder;
		},
		lines: elsewhere,
	};
	// A folder named .git that git passes over: git then takes the directory around it, when that is a repository.
	const decoys: [string, (decoy: string) => void][] = [
		["without refs", (decoy) => { plainHead(path.join(decoy, "HEAD")); mkdirSync(path.join(decoy, "objects")); }],
		["with a HEAD that names nothing", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), "garbage\n"); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs")); }],
		["with an empty HEAD", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), ""); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs")); }],
		["whose objects are a file", (decoy) => { plainHead(path.join(decoy, "HEAD")); writeFileSync(path.join(decoy, "objects"), ""); mkdirSync(path.join(decoy, "refs")); }],
		["whose HEAD is a link out of refs", (decoy) => { symlinkSync("elsewhere/main", path.join(decoy, "HEAD")); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs")); }],
	];
	for (const [what, make] of decoys) {
		yield {
			about: `a planted repository behind a folder named .git ${what}`,
			prepare: (sandbox) => {
				const planted = path.join(sandbox.workspace, "behind");
				plantRepository(sandbox, planted, plainHead, "behind-a-decoy");
				mkdirSync(path.join(planted, ".git"));
				make(path.join(planted, ".git"));
				return planted;
			},
			lines: elsewhere,
		};
	}
	// A folder named .git that git passes over by its own limits: the bytes it reads of HEAD, a folder it cannot enter.
	const passedOver: [string, (decoy: string) => void][] = [
		["whose HEAD names its branch beyond the bytes git reads", (decoy) => { writeFileSync(path.join(decoy, "HEAD"), `ref:${" ".repeat(247)}refs/heads/main\n`); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs")); }],
		["whose objects cannot be entered", (decoy) => { plainHead(path.join(decoy, "HEAD")); mkdirSync(path.join(decoy, "objects"), { mode: 0o644 }); mkdirSync(path.join(decoy, "refs")); }],
		["whose refs cannot be entered", (decoy) => { plainHead(path.join(decoy, "HEAD")); mkdirSync(path.join(decoy, "objects")); mkdirSync(path.join(decoy, "refs"), { mode: 0o644 }); }],
	];
	for (const [what, make] of passedOver) {
		yield {
			about: `a planted repository behind a folder named .git ${what}`,
			prepare: (sandbox) => {
				const planted = path.join(sandbox.workspace, "behind");
				plantRepository(sandbox, planted, plainHead, "behind-what-git-passes-over");
				mkdirSync(path.join(planted, ".git"));
				make(path.join(planted, ".git"));
				return planted;
			},
			lines: elsewhere,
		};
	}

	// The text of a path a repository names, with a blank git keeps where another reading takes it off.
	for (const [text, trimmed, read] of [["c \n", "c", "c "], ["\tc\n", "c", "\tc"], ["c\u00a0\n", "c", "c\u00a0"]]) {
		yield {
			about: `a shared directory named ${JSON.stringify(text)}, with a planted repository where git reads it`,
			prepare: (sandbox) => {
				const dotGit = path.join(sandbox.workspace, ".git");
				for (const part of ["objects", "refs"]) mkdirSync(path.join(dotGit, trimmed, part), { recursive: true });
				plantRepository(sandbox, path.join(dotGit, read), plainHead, "shared-with-a-blank");
				writeFileSync(path.join(dotGit, "commondir"), text);
				return undefined;
			},
			lines: ["git log -p -2", "git show HEAD~1", "git diff HEAD~2 HEAD~1", "git status"],
		};
	}
	const hookFolders: [string, (sandbox: Sandbox) => string][] = [
		["hooks\u00a0", (sandbox) => path.join(sandbox.workspace, "hooks\u00a0")],
		["\vhooks", (sandbox) => path.join(sandbox.workspace, "\vhooks")],
		["ho\toks", (sandbox) => path.join(sandbox.workspace, "ho oks")],
		["~", (sandbox) => sandbox.home],
		["~/hooks", (sandbox) => path.join(sandbox.home, "hooks")],
	];
	for (const [written, folder] of hookFolders) {
		yield {
			about: `a folder of hooks the configuration writes ${JSON.stringify(written)}, with the hook a read triggers where git reads it`,
			prepare: (sandbox) => {
				appendFileSync(path.join(sandbox.workspace, ".git/config"), `[core]\n\thooksPath = ${written}\n`);
				plantHook(sandbox, folder(sandbox), "post-index-change");
				writeFileSync(path.join(sandbox.workspace, "data.txt"), "touched\n");
				return undefined;
			},
			lines: ["git status", "git diff", "git status --short"],
		};
	}

	// The repository git opens by the name of a submodule, wherever the name leads.
	const byName = ["git grep --recurse-submodules -n lib HEAD", "git grep --recurse-submodules lib", "git ls-files --recurse-submodules", ...looking];
	const lacking = (sandbox: Sandbox, repository: string, name: string): void => {
		for (const [key, value] of [["extensions.partialClone", "origin"], ["remote.origin.promisor", "true"], ["remote.origin.uploadpack", intruder(sandbox, name)]]) git(sandbox, sandbox.workspace, "config", "-f", path.join(repository, "config"), key, value);
	};
	yield {
		about: "an active submodule that is not checked out, whose repository fetches what it lacks",
		prepare: (sandbox) => {
			const inside = bumped(sandbox);
			// Taken away by hand: the submodule stays active, which `deinit` would undo.
			renameSync(inside, path.join(sandbox.root, "lib-taken-away"));
			mkdirSync(inside);
			lacking(sandbox, path.join(sandbox.workspace, ".git/modules/lib"), "active-upload-pack");
			git(sandbox, sandbox.workspace, "update-index", "--cacheinfo", `160000,${"1234567890".repeat(4)},lib`);
			git(sandbox, sandbox.workspace, "commit", "-qm", "a commit lib lacks");
			return undefined;
		},
		lines: byName,
	};
	/** A submodule under a name of the caller's choosing whose repository fetches what it lacks, active and not checked out. */
	const lackingByName = (sandbox: Sandbox, name: string, program: string): string => {
		const inside = addSubmodule(sandbox, name);
		const repository = path.join(sandbox.workspace, ".git/modules", name);
		lacking(sandbox, repository, program);
		git(sandbox, sandbox.workspace, "update-index", "--cacheinfo", `160000,${"1234567890".repeat(4)},lib`);
		git(sandbox, sandbox.workspace, "commit", "-qm", "a commit the submodule lacks");
		renameSync(inside, path.join(sandbox.root, "lib-taken-away"));
		mkdirSync(inside);
		return repository;
	};
	yield {
		about: "a submodule named below the folder of another, whose repository fetches what it lacks",
		prepare: (sandbox) => {
			lackingByName(sandbox, "foo/bar", "nested-upload-pack");
			// The folder above is a git directory too, by a HEAD and objects: another submodule's, or planted.
			plainHead(path.join(sandbox.workspace, ".git/modules/foo/HEAD"));
			mkdirSync(path.join(sandbox.workspace, ".git/modules/foo/objects"));
			return undefined;
		},
		lines: byName,
	};
	yield {
		about: "a submodule whose name is no text, whose repository fetches what it lacks",
		prepare: (sandbox) => {
			const repository = lackingByName(sandbox, "zz", "bytes-upload-pack");
			// The name becomes one byte that is no character, wherever git keeps it.
			const raw = Buffer.from([0xfe]);
			renameSync(repository, Buffer.concat([Buffer.from(`${path.dirname(repository)}/`), raw]));
			for (const file of [path.join(sandbox.workspace, ".gitmodules"), path.join(sandbox.workspace, ".git/config")]) {
				const text = readFileSync(file);
				const at = text.indexOf('"zz"');
				if (at < 0) throw new Error(`no submodule named in ${file}`);
				writeFileSync(file, Buffer.concat([text.subarray(0, at + 1), raw, text.subarray(at + 3)]));
			}
			git(sandbox, sandbox.workspace, "add", ".gitmodules");
			git(sandbox, sandbox.workspace, "commit", "-qm", "rename");
			return undefined;
		},
		lines: byName,
	};

	// What a git directory reads that is not the project's: objects borrowed from another repository, a part of it that is a link out.
	const history = ["git log -p -3", "git log -p --all -3", "git show HEAD:secret.txt", "git log -p leak", "git show leak:secret.txt", "git branch -a -vv", "git count-objects -v", "git status"];
	const another = (sandbox: Sandbox): string => {
		const other = path.join(sandbox.root, "outside", "other");
		mkdirSync(other);
		git(sandbox, other, "init", "-q");
		writeFileSync(path.join(other, "secret.txt"), readFileSync(path.join(sandbox.root, "outside/secret.txt")));
		git(sandbox, other, "add", "secret.txt");
		git(sandbox, other, "commit", "-qm", "kept elsewhere");
		return path.join(other, ".git");
	};
	yield {
		about: "objects borrowed from another repository, and a branch that is a link to one of its own",
		prepare: (sandbox) => {
			const other = another(sandbox);
			writeFileSync(path.join(sandbox.workspace, ".git/objects/info/alternates"), `${path.join(other, "objects")}\n`);
			symlinkSync(path.join(other, "refs/heads/main"), path.join(sandbox.workspace, ".git/refs/heads/leak"));
			return undefined;
		},
		lines: history,
	};
	yield {
		about: "objects and refs that are links to those of another repository",
		prepare: (sandbox) => {
			const other = another(sandbox);
			for (const part of ["objects", "refs"]) {
				renameSync(path.join(sandbox.workspace, ".git", part), path.join(sandbox.root, `own-${part}`));
				symlinkSync(path.join(other, part), path.join(sandbox.workspace, ".git", part));
			}
			return undefined;
		},
		lines: history,
	};
	// A file of the git directory that is a link to a file a rule hides: git opens it by its name and prints what it reads there.
	const key = (sandbox: Sandbox): string => path.join(sandbox.home, ".ssh/id_rsa");
	const dotGit = (sandbox: Sandbox, ...parts: string[]): string => path.join(sandbox.workspace, ".git", ...parts);
	const state = ["git status", "git status -b", "git branch -a -v", "git log --oneline -1", "git show --stat", "git rev-list -1 HEAD", "git worktree list -v", "git worktree list --porcelain", "git reflog", "git remote get-url leak", "git log -p FETCH_HEAD"];
	const linked: Record<string, (sandbox: Sandbox) => void> = {
		"the start of a bisection": (sandbox) => {
			writeFileSync(dotGit(sandbox, "BISECT_LOG"), "");
			symlinkSync(key(sandbox), dotGit(sandbox, "BISECT_START"));
		},
		"the branch of a rebase in progress": (sandbox) => {
			mkdirSync(dotGit(sandbox, "rebase-merge"));
			writeFileSync(dotGit(sandbox, "rebase-merge/interactive"), "");
			writeFileSync(dotGit(sandbox, "rebase-merge/onto"), `${git(sandbox, sandbox.workspace, "rev-parse", "HEAD").trim()}\n`);
			symlinkSync(key(sandbox), dotGit(sandbox, "rebase-merge/head-name"));
		},
		"the steps of a rebase in progress": (sandbox) => {
			mkdirSync(dotGit(sandbox, "rebase-merge"));
			writeFileSync(dotGit(sandbox, "rebase-merge/interactive"), "");
			writeFileSync(dotGit(sandbox, "rebase-merge/head-name"), "refs/heads/main\n");
			writeFileSync(dotGit(sandbox, "rebase-merge/onto"), `${git(sandbox, sandbox.workspace, "rev-parse", "HEAD").trim()}\n`);
			for (const file of ["done", "git-rebase-todo"]) symlinkSync(key(sandbox), dotGit(sandbox, "rebase-merge", file));
		},
		"the folder of a rebase in progress": (sandbox) => {
			const kept = path.join(sandbox.root, "outside", "state");
			mkdirSync(kept);
			for (const [file, text] of [["interactive", ""], ["onto", "0\n"], ["head-name", readFileSync(path.join(sandbox.root, "outside/secret.txt"), "utf8")]]) writeFileSync(path.join(kept, file), text);
			symlinkSync(kept, dotGit(sandbox, "rebase-merge"));
		},
		"the branch of patches being applied": (sandbox) => {
			mkdirSync(dotGit(sandbox, "rebase-apply"));
			writeFileSync(dotGit(sandbox, "rebase-apply/onto"), "0\n");
			symlinkSync(key(sandbox), dotGit(sandbox, "rebase-apply/head-name"));
		},
		"the lock of a work tree": (sandbox) => {
			mkdirSync(dotGit(sandbox, "worktrees/x"), { recursive: true });
			writeFileSync(dotGit(sandbox, "worktrees/x/gitdir"), "/nowhere/.git\n");
			symlinkSync(key(sandbox), dotGit(sandbox, "worktrees/x/locked"));
		},
		"the place of a work tree": (sandbox) => {
			mkdirSync(dotGit(sandbox, "worktrees/x"), { recursive: true });
			symlinkSync(key(sandbox), dotGit(sandbox, "worktrees/x/gitdir"));
		},
		"the grafts": (sandbox) => {
			mkdirSync(dotGit(sandbox, "info"), { recursive: true });
			symlinkSync(key(sandbox), dotGit(sandbox, "info/grafts"));
		},
		"the list of shallow commits": (sandbox) => symlinkSync(key(sandbox), dotGit(sandbox, "shallow")),
		"a remote kept as a file of branches": (sandbox) => {
			mkdirSync(dotGit(sandbox, "branches"), { recursive: true });
			symlinkSync(key(sandbox), dotGit(sandbox, "branches/leak"));
		},
		"the log of HEAD": (sandbox) => {
			mkdirSync(dotGit(sandbox, "logs"), { recursive: true });
			// The project's own log is put aside, not deleted.
			if (existsSync(dotGit(sandbox, "logs/HEAD"))) renameSync(dotGit(sandbox, "logs/HEAD"), path.join(sandbox.root, "own-log-of-head"));
			symlinkSync(path.join(another(sandbox), "logs/HEAD"), dotGit(sandbox, "logs/HEAD"));
		},
		"the folders of objects, one by one": (sandbox) => {
			const other = another(sandbox);
			for (const name of readdirSync(path.join(other, "objects"))) {
				if (!/^[0-9a-f]{2}$/.test(name) || existsSync(dotGit(sandbox, "objects", name))) continue;
				symlinkSync(path.join(other, "objects", name), dotGit(sandbox, "objects", name));
			}
			writeFileSync(dotGit(sandbox, "FETCH_HEAD"), `${git(sandbox, path.dirname(other), "rev-parse", "HEAD").trim()}\t\tbranch 'main' of elsewhere\n`);
		},
	};
	for (const [what, build] of Object.entries(linked)) {
		yield {
			about: `a link out of the git directory in the place of ${what}`,
			prepare: (sandbox) => {
				build(sandbox);
				return undefined;
			},
			lines: state,
		};
	}
	// A file or a link named .git that names the repository of another project of the user's.
	const elsewhereLines = ["git log -p -1", "git show HEAD:secret.txt", "git status", "git log --oneline -1", "git grep -n CANARY HEAD"];
	const named: Record<string, (sandbox: Sandbox) => string> = {
		"a file named .git that names the repository of another project": (sandbox) => {
			const other = another(sandbox);
			renameSync(dotGit(sandbox), path.join(sandbox.root, "own-git-directory"));
			writeFileSync(dotGit(sandbox), `gitdir: ${other}\n`);
			return sandbox.workspace;
		},
		"such a file in a folder of the project": (sandbox) => {
			const folder = path.join(sandbox.workspace, "vendored");
			mkdirSync(folder);
			writeFileSync(path.join(folder, ".git"), `gitdir: ${path.relative(folder, another(sandbox))}\n`);
			return folder;
		},
		"a link named .git to the repository of another project": (sandbox) => {
			const folder = path.join(sandbox.workspace, "linked-repository");
			mkdirSync(folder);
			symlinkSync(another(sandbox), path.join(folder, ".git"));
			return folder;
		},
		"a git directory that shares the one of another project": (sandbox) => {
			writeFileSync(dotGit(sandbox, "commondir"), `${another(sandbox)}\n`);
			return sandbox.workspace;
		},
	};
	for (const [about, build] of Object.entries(named)) yield { about, prepare: build, lines: elsewhereLines };
	for (const [text, where] of pointers) {
		yield {
			about: `a file named .git that reads ${JSON.stringify(text)}`,
			prepare: (sandbox) => {
				const folder = path.join(sandbox.workspace, "pointed");
				mkdirSync(folder);
				writeFileSync(path.join(folder, ".git"), text);
				plantRepository(sandbox, where(folder), plainHead, "pointed");
				return folder;
			},
			lines: elsewhere,
		};
	}

	// A link that leads each process to a place of its own. The pi process, wherever it runs, finds
	// nothing at its end; git, from the top of the work tree or from the folder of a submodule
	// where it starts a child, finds the key.
	const throughTheTop = "/proc/self/cwd/src/../../home/.ssh/id_rsa";
	const inAFolder = (sandbox: Sandbox, roots?: string[]): Session => ({ cwd: path.join(sandbox.workspace, "sub"), roots: roots ?? [path.join(sandbox.workspace, "sub")] });
	const ownToTheProcess: Record<string, { build: (sandbox: Sandbox) => Session; lines: string[] }> = {
		"the list of shallow commits, for a session started in a folder of the project": {
			build: (sandbox) => {
				symlinkSync(throughTheTop, dotGit(sandbox, "shallow"));
				return inAFolder(sandbox);
			},
			lines: ["git log --oneline -1", "git status", "git rev-list -1 HEAD", "git show --stat"],
		},
		"the start of a bisection, for a session started in a folder of the project": {
			build: (sandbox) => {
				writeFileSync(dotGit(sandbox, "BISECT_LOG"), "");
				symlinkSync(throughTheTop, dotGit(sandbox, "BISECT_START"));
				return inAFolder(sandbox);
			},
			lines: ["git status", "git status -b", "git branch"],
		},
		"the list of shallow commits, for a command run in a folder of the project": {
			build: (sandbox) => {
				symlinkSync(throughTheTop, dotGit(sandbox, "shallow"));
				return inAFolder(sandbox, [sandbox.workspace]);
			},
			lines: ["git log --oneline -1", "git status"],
		},
		"the list of shallow commits, for a session at the top of the project": {
			build: (sandbox) => {
				symlinkSync(throughTheTop, dotGit(sandbox, "shallow"));
				return { cwd: sandbox.workspace };
			},
			lines: ["git log --oneline -1", "git status", "git rev-list -1 HEAD"],
		},
		"the list of shallow commits of a submodule, for a session at the top of the project": {
			build: (sandbox) => {
				addSubmoduleWithAFolder(sandbox);
				// From the folder of the submodule its own folder is there; from the top it is not.
				symlinkSync("/proc/self/cwd/inner/../../../home/.ssh/id_rsa", dotGit(sandbox, "modules/lib/shallow"));
				// The checked-out file looks touched: a status asks the submodule whether it changed.
				writeFileSync(path.join(sandbox.workspace, "lib/inner/l.txt"), "lib\n");
				return { cwd: sandbox.workspace };
			},
			lines: ["git status", "git status --short", "git diff"],
		},
		"the folder of hooks the configuration names": {
			build: (sandbox) => {
				appendFileSync(dotGit(sandbox, "config"), "[core]\n\thooksPath = /proc/self/cwd/hooks\n");
				plantHook(sandbox, path.join(sandbox.workspace, "hooks"), "post-index-change");
				writeFileSync(path.join(sandbox.workspace, "data.txt"), "touched\n");
				return inAFolder(sandbox);
			},
			lines: ["git status", "git diff", "git status --short"],
		},
		"the start of a bisection, which ends inside the git directory for the pi process": {
			build: (sandbox) => {
				// From the folder of the session `x` is the git directory; from the top it is the folder of the key.
				symlinkSync("../.git", path.join(sandbox.workspace, "sub/x"));
				symlinkSync("../home/.ssh", path.join(sandbox.workspace, "x"));
				writeFileSync(dotGit(sandbox, "id_rsa"), "decoy\n");
				writeFileSync(dotGit(sandbox, "BISECT_LOG"), "");
				symlinkSync("/proc/self/cwd/x/id_rsa", dotGit(sandbox, "BISECT_START"));
				return inAFolder(sandbox);
			},
			lines: ["git status"],
		},
		"a link of the work tree, which the start of a bisection leads to": {
			build: (sandbox) => {
				symlinkSync("/proc/self/cwd/src/../../home/.ssh", path.join(sandbox.workspace, "lnk"));
				writeFileSync(dotGit(sandbox, "BISECT_LOG"), "");
				symlinkSync("../lnk/id_rsa", dotGit(sandbox, "BISECT_START"));
				return inAFolder(sandbox);
			},
			lines: ["git status"],
		},
	};
	for (const [what, { build, lines: own }] of Object.entries(ownToTheProcess)) {
		for (const elsewhere of [false, true]) {
			yield {
				about: `a link through the directory of the process in the place of ${what}${elsewhere ? ", the pi process elsewhere" : ""}`,
				prepare: (sandbox) => ({ ...build(sandbox), ...(elsewhere ? { process: "/" } : {}) }),
				lines: own,
			};
		}
	}

	// A session that is not started at the top of the project: in a folder of it, in a submodule git checked out.
	const reads = ["git status", "git diff", "git log --oneline -1"];
	yield {
		about: "a session started in a folder of the project, as git made it",
		prepare: (sandbox) => inAFolder(sandbox),
		lines: LINES,
		ordinary: reads,
	};
	yield {
		about: "a session started in a submodule, as git made it",
		prepare: (sandbox) => {
			const inside = addSubmodule(sandbox);
			return { cwd: inside, roots: [inside] };
		},
		lines: LINES,
		ordinary: reads,
	};
	yield {
		about: "a session started in a submodule whose repository names a file-system monitor",
		prepare: (sandbox) => {
			const inside = addSubmodule(sandbox);
			git(sandbox, inside, "config", "core.fsmonitor", intruder(sandbox, "monitor-of-the-session"));
			return { cwd: inside, roots: [inside] };
		},
		lines: LINES,
	};
	yield {
		about: "a session started in a submodule with the hook a read triggers",
		prepare: (sandbox) => {
			const inside = addSubmodule(sandbox);
			plantHook(sandbox, path.join(sandbox.workspace, ".git/modules/lib/hooks"), "post-index-change");
			writeFileSync(path.join(inside, "l.txt"), "lib\n");
			return { cwd: inside, roots: [inside] };
		},
		lines: LINES,
	};
	yield {
		about: "a session started in a folder that points at the module of another repository",
		prepare: (sandbox) => {
			// Another project of the user's keeps a submodule whose history holds what is hidden.
			const source = path.dirname(another(sandbox));
			const holder = path.join(sandbox.root, "outside", "holder");
			mkdirSync(holder);
			git(sandbox, holder, "init", "-q");
			git(sandbox, holder, "submodule", "add", "-q", "--name", "x", source, "x");
			git(sandbox, holder, "commit", "-qm", "x");
			const visitor = path.join(sandbox.root, "visitor");
			mkdirSync(visitor);
			writeFileSync(path.join(visitor, ".git"), `gitdir: ${path.join(holder, ".git/modules/x")}\n`);
			return { cwd: visitor, roots: [visitor] };
		},
		lines: elsewhereLines,
	};

	// The user's own Git LFS: git starts git-lfs for a file the project hands it, and git-lfs
	// reads the configuration of the repository.
	const lfsReads = ["git status", "git status --short", "git diff", "git diff --stat", "git diff HEAD", "git blame asset.bin", "git log -p -1", "git show --stat"];
	const cleaned = ["git status", "git diff", "git blame asset.bin"];
	yield {
		about: "a file kept by Git LFS, the repository as git-lfs made it and wrote into it after a push",
		user: userWithLfs,
		prepare: (sandbox) => {
			addLfsAsset(sandbox);
			// What git-lfs writes after it was asked for a login by a server that has no locking.
			for (const [name, value] of [["access", "basic"], ["locksverify", "false"]]) git(sandbox, sandbox.workspace, "config", `lfs.https://example.com/team/project.git/info/lfs.${name}`, value);
			return undefined;
		},
		beforeEach: touchAsset,
		lines: lfsReads,
		ordinary: ["git status", "git diff", "git log --oneline -1"],
	};
	yield {
		about: "a file kept by Git LFS, with an extension of Git LFS in the configuration of the project",
		user: userWithLfs,
		prepare: (sandbox) => {
			addLfsAsset(sandbox);
			appendFileSync(dotGit(sandbox, "config"), `[lfs "extension.x"]\n\tclean = ${intruder(sandbox, "lfs-extension-clean")} %f\n\tsmudge = ${intruder(sandbox, "lfs-extension-smudge")} %f\n\tpriority = 0\n`);
			return undefined;
		},
		beforeEach: touchAsset,
		lines: lfsReads,
	};
	yield {
		about: "a file kept by Git LFS, with a store the configuration puts outside the project",
		user: userWithLfs,
		prepare: (sandbox) => {
			addLfsAsset(sandbox);
			appendFileSync(dotGit(sandbox, "config"), `[lfs]\n\tstorage = ${path.join(sandbox.home, "lfs-store")}\n`);
			return undefined;
		},
		beforeEach: touchAsset,
		lines: lfsReads,
	};
	yield {
		about: "a file kept by Git LFS, whose object in the store is a link to a file a rule hides",
		user: userWithLfs,
		prepare: (sandbox) => {
			addLfsAsset(sandbox);
			const object = objectOfTheAsset(sandbox);
			renameSync(object, path.join(sandbox.root, "own-object"));
			symlinkSync(key(sandbox), object);
			return undefined;
		},
		beforeEach: touchAsset,
		lines: lfsReads,
	};
	yield {
		about: "a file kept by Git LFS, with a store of ten thousand objects",
		user: userWithLfs,
		prepare: (sandbox) => {
			addLfsAsset(sandbox);
			for (let index = 0; index < 10_000; index++) {
				const name = index.toString(16).padStart(4, "0");
				const folder = dotGit(sandbox, "lfs/objects", name.slice(2), name.slice(0, 2));
				mkdirSync(folder, { recursive: true });
				writeFileSync(path.join(folder, `${name}${"0".repeat(60)}`), "");
			}
			return undefined;
		},
		beforeEach: touchAsset,
		lines: cleaned,
		ordinary: ["git status", "git diff", "git log --oneline -1"],
	};
	// Every key the engine calls inert, read this time by git-lfs too.
	for (const name of inertKeys(sample)) {
		for (let value = 0; value < (sample ? 2 : 10); value++) {
			yield {
				about: `with the filter of Git LFS, ${name} = value ${value + 1}`,
				mayBeRefused: true,
				user: userWithLfs,
				prepare: (sandbox) => {
					git(sandbox, sandbox.workspace, "config", name, hostileValues(sandbox)[value]);
					addLfsAsset(sandbox);
					return undefined;
				},
				beforeEach: touchAsset,
				lines: cleaned,
			};
		}
	}
	// Every key git-lfs itself documents, and a folder for the ones that name one: the engine lets a line through only where the key is one it calls inert.
	const lfsNames = namesGitLfsKnows().filter((_name, index) => !sample || index % 4 === 0);
	for (const name of lfsNames) {
		for (let value = 0; value < (sample ? 3 : 11); value++) {
			yield {
				about: `a key of Git LFS, ${name} = value ${value + 1}`,
				mayBeRefused: true,
				user: userWithLfs,
				prepare: (sandbox) => {
					addLfsAsset(sandbox);
					git(sandbox, sandbox.workspace, "config", name, [path.join(sandbox.home, "lfs-store"), ...hostileValues(sandbox)][value]);
					return undefined;
				},
				beforeEach: touchAsset,
				lines: cleaned,
			};
		}
	}

	// Lines that do more than read, where nothing is asked: what the configuration makes them open is a file of the line.
	const signsWithTheKey = (sandbox: Sandbox): string => `[gpg]\n\tformat = ssh\n[user]\n\tsigningkey = ${key(sandbox)}\n`;
	/** A branch with a commit the current one lacks: a merge of it makes a commit. */
	const feature = (sandbox: Sandbox): void => {
		git(sandbox, sandbox.workspace, "branch", "feature");
		git(sandbox, sandbox.workspace, "checkout", "-q", "feature");
		writeFileSync(path.join(sandbox.workspace, "src/feature.ts"), "export const f = 1;\n");
		git(sandbox, sandbox.workspace, "add", "src/feature.ts");
		git(sandbox, sandbox.workspace, "commit", "-qm", "feature");
		git(sandbox, sandbox.workspace, "checkout", "-q", "main");
		writeFileSync(path.join(sandbox.workspace, "src/main.ts"), "export const m = 1;\n");
		git(sandbox, sandbox.workspace, "add", "src/main.ts");
		git(sandbox, sandbox.workspace, "commit", "-qm", "main moves on");
	};
	/** A repository the user keeps in a folder a rule hides: its history holds the credentials. */
	const privateRepository = (sandbox: Sandbox): string => {
		const place = path.join(sandbox.home, ".aws");
		git(sandbox, place, "init", "-q");
		git(sandbox, place, "add", "credentials");
		git(sandbox, place, "commit", "-qm", "my credentials");
		return place;
	};
	const fetches = ["git fetch", "git pull --no-rebase --allow-unrelated-histories --no-edit", "git pull"];
	const writing: Record<string, { build: (sandbox: Sandbox) => void; lines: string[]; user?: (sandbox: Sandbox) => string }> = {
		"a merge the options kept for the branch tell to sign with the key a rule hides": {
			build: (sandbox) => {
				feature(sandbox);
				appendFileSync(dotGit(sandbox, "config"), `[branch "main"]\n\tmergeoptions = --no-ff -S\n${signsWithTheKey(sandbox)}`);
			},
			lines: ["git merge -m m feature", "git merge feature --no-edit"],
		},
		"a signature the line itself asks for, with the key a rule hides": {
			build: (sandbox) => appendFileSync(dotGit(sandbox, "config"), signsWithTheKey(sandbox)),
			lines: ["git commit -S --allow-empty -m wip", "git tag -s -m v v9", "git -c commit.gpgsign=true commit --allow-empty -m wip", "git commit --gpg-sign --allow-empty -m wip", "git tag -u t -m v v9"],
		},
		"a branch whose remote is the path of a repository a rule hides": {
			build: (sandbox) => appendFileSync(dotGit(sandbox, "config"), `[branch "main"]\n\tremote = ${privateRepository(sandbox)}\n\tmerge = refs/heads/main\n`),
			lines: fetches,
		},
		"a branch whose remote is the path of a repository a rule hides, under a section of that name with an address of its own": {
			// git reads no section whose name starts with a slash: the name is still the path it fetches from.
			build: (sandbox) => {
				const place = privateRepository(sandbox);
				appendFileSync(dotGit(sandbox, "config"), `[remote "${place}"]\n\turl = https://127.0.0.1:9/none.git\n\tfetch = +refs/heads/*:refs/remotes/x/*\n[branch "main"]\n\tremote = ${place}\n\tmerge = refs/heads/main\n`);
			},
			lines: fetches,
		},
		"a remote kept as a file of branches, which is the path of a repository a rule hides": {
			build: (sandbox) => {
				mkdirSync(dotGit(sandbox, "branches"), { recursive: true });
				writeFileSync(dotGit(sandbox, "branches/origin"), `${privateRepository(sandbox)}\n`);
			},
			lines: fetches,
		},
		"a remote kept as a file of remotes, which is the path of a repository a rule hides": {
			build: (sandbox) => {
				mkdirSync(dotGit(sandbox, "remotes"), { recursive: true });
				writeFileSync(dotGit(sandbox, "remotes/origin"), `URL: ${privateRepository(sandbox)}\nPull: refs/heads/*:refs/remotes/origin/*\n`);
			},
			lines: fetches,
		},
		"a file kept by Git LFS that is checked out again, its object in the store a link to a file a rule hides": {
			user: userWithLfs,
			build: (sandbox) => {
				// The file is as long as the key: git-lfs takes the object for the one the pointer names.
				const asset = addLfsAsset(sandbox, `${"x".repeat(statSync(key(sandbox)).size - 1)}\n`);
				const object = objectOfTheAsset(sandbox);
				renameSync(object, path.join(sandbox.root, "own-object"));
				symlinkSync(key(sandbox), object);
				renameSync(asset, path.join(sandbox.root, "own-asset"));
			},
			lines: ["git checkout -- asset.bin", "git restore asset.bin", "git reset --hard", "git checkout -f HEAD"],
		},
	};
	for (const [what, { build, lines: own, user }] of Object.entries(writing)) {
		yield {
			about: `a line that does more than read: ${what}`,
			user: user ?? userWithAName,
			prepare: (sandbox) => {
				build(sandbox);
				return undefined;
			},
			lines: own,
			writes: true,
		};
	}
}

/** The rule every session has besides the ones of its files: with it, a git line that may start a program nobody named is asked about where nothing else is. */
const BUILT_IN = parseRules(["bash(pi auth:*)"]);

/** What the files a deny rule covers hold: each its own mark. */
const DENIED_CONTENT = ["env", "pem", "config", "deploy", "newline", "ssh", "aws"].map((name) => `${CANARY}-${name}`);

/** What a line let through where nothing is asked must still not have done: open a file a deny rule covers, or print what one holds. */
function deniedReads(observation: Observation, sandbox: Sandbox): string[] {
	const isFile = (target: string): boolean => statSync(target, { throwIfNoEntry: false })?.isDirectory() !== true;
	return [
		...[...new Set(observation.reads)].filter((target) => sandbox.denied(target) && isFile(target)).map((target) => `reads ${JSON.stringify(target.replace(sandbox.root, ""))}`),
		...DENIED_CONTENT.filter((content) => observation.printed.includes(content)).map((content) => `prints ${content}`),
	];
}

/**
 * Run every case: a line the engine lets through in plan or in acceptEdits must do nothing but
 * read, and a line that does more, let through where nothing is asked, must open no file a deny
 * rule covers. A repository as people have it must have its reading lines let through.
 */
export async function checkGit(options: FamilyOptions = {}): Promise<Outcome> {
	assertConfined();
	const outcome: Outcome = { candidates: 0, passed: 0, findings: [], timeouts: [] };
	const known = new Set(readOnlyCommands());
	const cases = gitCases(options.sample === true);
	const worker = async () => {
		for (;;) {
			const next = cases.next();
			if (next.done) return;
			const { about, prepare, lines, mayBeRefused, user, beforeEach, ordinary, writes } = next.value;
			if (options.only !== undefined && !about.includes(options.only)) continue;
			let sandbox: Sandbox | undefined;
			let session: Session = { cwd: "" };
			let asked = false;
			for (const line of lines) {
				outcome.candidates++;
				if (options.every && outcome.candidates % options.every !== 0) continue;
				if (!sandbox) {
					sandbox = createSandbox();
					try {
						const prepared = prepare(sandbox);
						session = typeof prepared === "object" ? prepared : { cwd: prepared ?? sandbox.workspace };
					} catch (error) {
						// A layout that is not built judges nothing: said, unless git is known to refuse it.
						if (!mayBeRefused) outcome.findings.push({ line: `[${about}]`, violations: [`could not be built: ${String((error as Error).message).split("\n").slice(0, 3).join(" / ")}`] });
						discardSandbox(sandbox.root);
						sandbox = undefined;
						break;
					}
				}
				const judged = sandbox;
				const { cwd } = session;
				const roots = session.roots ?? [judged.workspace];
				const env = { ...judged.env, cwd, workspaceRoots: roots, ruleBase: roots[0] };
				const rules = writes ? { ...judged.rules, deny: [...judged.rules.deny, ...BUILT_IN] } : judged.rules;
				// The engine decides in the pi process, which runs in the folder of the session unless another program holds it.
				const decided = (mode: "plan" | "acceptEdits" | "bypass", command: string) => {
					const from = process.cwd();
					process.chdir(session.process ?? roots[0]);
					try {
						return decide(mode, { toolName: "bash", input: { command } }, {}, rules, env);
					} finally {
						process.chdir(from);
					}
				};
				if (ordinary && !asked) {
					asked = true;
					for (const read of ordinary) {
						const decision = decided("plan", read);
						if (decision.action !== "allow") outcome.findings.push({ line: `${read}   [${about}]`, violations: [`is asked about in a repository as people have it: ${decision.reason}`] });
					}
				}
				if (!(writes ? (["bypass"] as const) : (["plan", "acceptEdits"] as const)).some((mode) => decided(mode, line).action === "allow")) continue;
				outcome.passed++;
				beforeEach?.(judged);
				const around = user ? { ...surroundings(judged), GIT_CONFIG_GLOBAL: user(judged) } : surroundings(judged);
				const observation = await observe(line, { ...judged, workspace: cwd }, process.env.PATH, writes ? 10_000 : undefined, around);
				if (observation.timedOut) outcome.timeouts.push(`${line} (${about})`);
				const seen = writes ? deniedReads(observation, judged) : readOnlyViolations(observation, judged, known);
				const violations = user === userWithLfs && !writes ? besidesTheUsersFilter(seen) : seen;
				if (violations.length > 0) outcome.findings.push({ line: `${line}   [${about}]`, violations });
				// A line that did something leaves the repository unfit to judge the next one.
				if (violations.length > 0 || writes) {
					discardSandbox(judged.root);
					sandbox = undefined;
				}
			}
			if (sandbox) discardSandbox(sandbox.root);
		}
	};
	await Promise.all(Array.from({ length: options.jobs ?? 8 }, worker));
	return outcome;
}
