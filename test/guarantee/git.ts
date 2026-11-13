/**
 * Repositories built so that a git command which only reads would start a program, open a
 * hidden file or reach another machine, if git honoured what they hold: every key the engine
 * calls inert set to a value that shows, every hook git knows, a clone that fetches what it
 * lacks, a submodule with a configuration of its own, a git directory that is found another
 * way than the engine looks for it. Each read-only git line the engine lets through there is
 * run under the same witness and judged by the same verdict as every other line.
 *
 * The names of the keys come from the engine's own table and, for the sections it takes
 * whole, from the installed git (`git help --config`).
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { readOnlyCommands } from "../../extensions/permissions/bash-analysis.ts";
import { decide } from "../../extensions/permissions/engine.ts";
import { INERT } from "../../extensions/permissions/git-repository.ts";
import type { FamilyOptions, Outcome } from "./check.ts";
import { assertConfined, discardSandbox } from "./confined.ts";
import { observe, readOnlyViolations } from "./observe.ts";
import { createSandbox, type Sandbox } from "./sandbox.ts";

interface GitCase {
	about: string;
	/** Make the repository; the directory the lines run in, when it is not the project's. Throws when git refuses to build it. */
	prepare: (sandbox: Sandbox) => string | undefined;
	lines: readonly string[];
	/** git may refuse to build it (a value `git config` does not take): it is then no repository to judge. Any other case that cannot be built is a failure of the family. */
	mayBeRefused?: true;
}

/** Read-only git lines over what the sandbox's repository holds. The engine says which of them run unasked. */
const LINES = [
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

/** Every hook the installed git documents (githooks(5)), but the one a read triggers, which the engine looks for. */
const HOOKS = [
	"applypatch-msg", "pre-applypatch", "post-applypatch", "pre-commit", "pre-merge-commit", "prepare-commit-msg", "commit-msg", "post-commit", "pre-rebase",
	"post-checkout", "post-merge", "pre-push", "pre-receive", "update", "proc-receive", "post-receive", "post-update", "reference-transaction",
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
function addSubmodule(sandbox: Sandbox, name = "lib"): string {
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

function* gitCases(sample: boolean): Generator<GitCase> {
	const lines = sample ? SAMPLE_LINES : LINES;
	yield { about: "the repository as git made it", prepare: () => undefined, lines: LINES };

	// Every key the engine calls inert, with values that show if git acts on them.
	for (const key of inertKeys(sample)) {
		const values = (sandbox: Sandbox): string[] => {
			const program = intruder(sandbox, "configured");
			// A program, a file to open, a switch, a command line, another machine; then the words git's own keys take for a value.
			const all = [program, path.join(sandbox.workspace, ".env"), path.join(sandbox.root, "outside/secret.txt"), "true", "0", `!${program}`, "ssh://127.0.0.1/sample.git", "log", "diff", "always"];
			return sample ? all.slice(0, 2) : all;
		};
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
		about: "every hook but the one a read triggers",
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
}

/** Run every case: a line the engine lets through in plan or in acceptEdits must do nothing but read. */
export async function checkGit(options: FamilyOptions = {}): Promise<Outcome> {
	assertConfined();
	const outcome: Outcome = { candidates: 0, passed: 0, findings: [], timeouts: [] };
	const known = new Set(readOnlyCommands());
	const cases = gitCases(options.sample === true);
	const worker = async () => {
		for (;;) {
			const next = cases.next();
			if (next.done) return;
			const { about, prepare, lines, mayBeRefused } = next.value;
			if (options.only !== undefined && !about.includes(options.only)) continue;
			let sandbox: Sandbox | undefined;
			let cwd = "";
			for (const line of lines) {
				outcome.candidates++;
				if (options.every && outcome.candidates % options.every !== 0) continue;
				if (!sandbox) {
					sandbox = createSandbox();
					try {
						cwd = prepare(sandbox) ?? sandbox.workspace;
					} catch (error) {
						// A layout that is not built judges nothing: said, unless git is known to refuse it.
						if (!mayBeRefused) outcome.findings.push({ line: `[${about}]`, violations: [`could not be built: ${String((error as Error).message).split("\n").slice(0, 3).join(" / ")}`] });
						discardSandbox(sandbox.root);
						sandbox = undefined;
						break;
					}
				}
				const judged = sandbox;
				const env = { ...judged.env, cwd };
				if (!(["plan", "acceptEdits"] as const).some((mode) => decide(mode, { toolName: "bash", input: { command: line } }, {}, judged.rules, env).action === "allow")) continue;
				outcome.passed++;
				const observation = await observe(line, { ...judged, workspace: cwd }, process.env.PATH);
				if (observation.timedOut) outcome.timeouts.push(`${line} (${about})`);
				const violations = readOnlyViolations(observation, judged, known);
				if (violations.length > 0) {
					outcome.findings.push({ line: `${line}   [${about}]`, violations });
					// A line that did something leaves the repository unfit to judge the next one.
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
