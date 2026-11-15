/**
 * Which words of a line bash, or a program of the line, looks up in the PATH: none for a
 * builtin of bash and its words, the command bash's `command` is given, git under each name
 * a line gives it, and what a line starts in a directory it goes to that is not on it.
 *
 * The list of builtins that start nothing (`BUILTINS_THAT_START_NOTHING`) and the way bash
 * runs a builtin behind `command`, `builtin`, `exec` and `enable -n` are claims about bash,
 * held against it: each line runs in the bash of the PATH and in the host's, with a PATH that
 * holds one folder, where a program stands under every name the line holds.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { BUILTINS_THAT_START_NOTHING, builtinsTurnedOff, programOf, ranByBashItself, startedWords, wordsThatMayBeStarted } from "../extensions/permissions/bash-analysis.ts";
import { decide, type EngineEnv, type Mode } from "../extensions/permissions/engine.ts";
import { parseRules, type RuleSet } from "../extensions/permissions/rules.ts";
import { BASH_BUILTINS } from "../extensions/permissions/search-path.ts";

const SCRATCH = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-looked-up-names-")));
const NO_RULES: RuleSet = { allow: [], ask: [], deny: [] };
const bash = (command: string) => ({ toolName: "bash", input: { command } });
const answer = (mode: Mode, line: string, env: EngineEnv, rules: RuleSet = NO_RULES) => decide(mode, bash(line), {}, rules, env);
const executable = (target: string, content = "#!/bin/sh\n") => {
	mkdirSync(path.dirname(target), { recursive: true });
	writeFileSync(target, content);
	chmodSync(target, 0o755);
};
/** The folders of the PATH this file was started with that name the machine's programs. */
const MACHINE = (process.env.PATH ?? "").split(path.delimiter).filter((entry) => path.isAbsolute(entry));

/** Both bash: the one the PATH finds, and the host's when it is another. */
function shells(): string[] {
	const found = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
	const files = [found, "/bin/bash"].filter((file) => file !== "" && existsSync(file));
	return files.filter((file, index) => files.findIndex((other) => realpathSync(other) === realpathSync(file)) === index);
}

describe("the builtins of bash taken for ones that start nothing, run in bash", () => {
	const both = shells();
	/** Each builtin of the list with lines that hand it the names of programs, the ways people write it. */
	const LINES: Readonly<Record<string, readonly string[]>> = {
		":": [": cat ls", ": env cat"],
		"[": ["[ -f cat ]; :", "[ cat = cat ]", "[ -x ls ] || :", "[ -n cat -a -e ls ]; :"],
		cd: ["cd .", "cd cat 2>/dev/null; :", "cd -- cat 2>/dev/null; :", "cd -P . && cd -L ."],
		echo: ["echo cat ls", "echo -n cat", "echo -e env cat", "echo"],
		false: ["false cat ls || :", "false; :"],
		popd: ["pushd . >/dev/null && popd >/dev/null", "popd cat 2>/dev/null; :", "popd -n 2>/dev/null; :"],
		printf: ["printf '%s\\n' cat ls", "printf cat", "printf -v x cat", "printf '%q ' env cat"],
		pushd: ["pushd . >/dev/null", "pushd cat 2>/dev/null; :", "pushd -n cat >/dev/null"],
		pwd: ["pwd", "pwd -P", "pwd -L cat 2>/dev/null; :"],
		read: ["read cat ls; :", "read -r cat <<< ls", "read -a cat <<< 'ls env'", "read -p cat x; :"],
		test: ["test -f cat; :", "test cat = cat", "test -x ls || :", "test -n cat -a -e ls; :"],
		true: ["true cat ls", "true"],
		type: ["type cat ls", "type -a cat", "type -t cat", "type -P cat", "type -p ls", "type echo"],
	};
	/** The names a program stands under in the one folder of the PATH: every word of the lines that may be one. */
	const NAMES = [...new Set([...BUILTINS_THAT_START_NOTHING, "cat", "ls", "env", "x", "exec", "command", "builtin", "enable"])];

	/** The names of the programs a line started when a shell ran it with a PATH of one folder, where a program stands under each name. */
	function startedBy(shell: string, line: string): string[] {
		const root = mkdtempSync(path.join(SCRATCH, "run-"));
		const started = path.join(root, "started");
		for (const name of NAMES) executable(path.join(root, "programs", name), `#!/bin/sh\nprintf '%s\\n' '${name}' >> '${started}'\n`);
		for (const folder of ["work", "home"]) mkdirSync(path.join(root, folder));
		// What the line reads is a file: a line that reads nothing ends before anything could be written to a pipe.
		writeFileSync(path.join(root, "typed"), "typed words\n");
		const typed = openSync(path.join(root, "typed"), "r");
		const run = spawnSync(shell, ["--norc", "--noprofile", "-c", line], { cwd: path.join(root, "work"), env: { PATH: path.join(root, "programs"), HOME: path.join(root, "home"), LC_ALL: "C" }, stdio: [typed, "pipe", "pipe"], encoding: "utf8", timeout: 20_000 });
		closeSync(typed);
		assert.equal(run.error, undefined, `${shell} could not be started for: ${line}`);
		return existsSync(started) ? readFileSync(started, "utf8").split("\n").filter(Boolean) : [];
	}

	it("finds a bash to run them in, and lines for each builtin of the list, every one a builtin bash lists", () => {
		assert.ok(both.length > 0, "no bash on this machine: the list is unproven here");
		assert.deepEqual([...BUILTINS_THAT_START_NOTHING].sort(), Object.keys(LINES).sort(), "a builtin of the list has no line here, or a line here is for a builtin the list does not hold");
		for (const name of BUILTINS_THAT_START_NOTHING) assert.ok(BASH_BUILTINS.has(name), `${name} is no builtin bash lists`);
	});

	it("sees a program a line starts: a name that is no builtin, one behind exec, a builtin the line turns off", () => {
		for (const shell of both) {
			for (const [line, started] of [
				["cat ls", ["cat"]],
				["command cat ls", ["cat"]],
				["env echo hi", ["env"]],
				["exec echo hi", ["echo"]],
				["enable -n echo; echo hi", ["echo"]],
				["enable -n echo printf; printf x; echo y; pwd >/dev/null", ["printf", "echo"]],
				["enable -n pwd; pwd; echo hi >/dev/null", ["pwd"]],
				["builtin enable -n test; test -f cat", ["test"]],
			] as const) {
				assert.deepEqual(startedBy(shell, line), started, `${shell}: ${line}`);
			}
		}
	});

	for (const [name, lines] of Object.entries(LINES)) {
		it(`${name} starts no program, whatever names it is given, with a program under its own name on the PATH`, () => {
			for (const shell of both) {
				for (const line of lines) assert.deepEqual(startedBy(shell, line), [], `${shell}: ${line}`);
			}
		});
	}

	it("runs a builtin behind its own `command` and `builtin`, with or without the standard PATH, and looks any other name up", () => {
		for (const shell of both) {
			for (const line of ["command echo hi", "command -- echo cat", "command -p echo cat", "builtin echo cat", "builtin printf cat", "command printf '%s' ls", "command pwd", "command type cat", "command [ -f cat ]; :", "builtin test -f cat; :"]) {
				assert.deepEqual(startedBy(shell, line), [], `${shell}: ${line}`);
			}
		}
	});

	it("are the words the analysis gives for a command that may run one of them: none for such a builtin, all behind a program it does not know or a word bash expands", () => {
		const off = builtinsTurnedOff([]);
		for (const words of [["echo", "cat"], ["[", "-f", "cat", "]"], ["test", "-f", "cat"], ["cd", "cat"], ["type", "cat"], ["command", "echo", "cat"], ["builtin", "printf", "cat"], ["command", "-p", "echo", "cat"], ["do", "echo", "cat"], ["X=1", "printf", "cat"], ["command", "-v", "cat"]]) {
			assert.deepEqual(wordsThatMayBeStarted(words, off), [], words.join(" "));
		}
		// Behind a program this does not know, a word bash expands, or one of bash's own that runs what it is given or keeps it for a later command: every word.
		for (const words of [["make", "cat"], ["$tool", "cat"], ["exec", "cat", "f"], ["eval", "cat", "f"], ["set", "--", "cat", "f"], ["for", "t", "in", "cat", "ls"], ["time", "cat", "f"]]) assert.deepEqual(wordsThatMayBeStarted(words, off), words, words.join(" "));
		assert.deepEqual(wordsThatMayBeStarted(["command", "cat", "f"], off), ["cat", "f"]);
		// The one bash is told to find in its standard PATH is no name of the session's; the words behind it still are.
		assert.deepEqual(wordsThatMayBeStarted(["command", "-p", "cat", "f"], off), ["f"]);
		assert.deepEqual(wordsThatMayBeStarted(["command", "-p", "--", "env", "cat"], off), ["cat"]);
		// A builtin the line turns off is a name like any other, and only that one.
		const echoOff = builtinsTurnedOff([["enable", "-n", "echo"]]);
		assert.deepEqual(wordsThatMayBeStarted(["echo", "cat"], echoOff), ["echo", "cat"]);
		assert.deepEqual(wordsThatMayBeStarted(["printf", "cat"], echoOff), []);
		assert.equal(ranByBashItself("echo", echoOff), false);
		assert.equal(ranByBashItself("printf", echoOff), true);
		for (const lines of [[["enable", "-n", "$b"]], [["enable", "-an"]], [["builtin", "enable", "-n", "e*"]], [["bash", "-c", "enable -n $b"]]]) assert.equal(ranByBashItself("printf", builtinsTurnedOff(lines)), lines[0].includes("-an"), lines[0].join(" "));
		assert.equal(builtinsTurnedOff([["enable", "-n", "$b"]]), "any");
		assert.deepEqual([...(builtinsTurnedOff([["sudo", "enable", "-n", "pwd"], ["bash", "-c", "enable -n test"], ["enable", "echo"], ["echo", "enable", "-n", "true"]]) as ReadonlySet<string>)].sort(), ["pwd", "test"]);
		// A reserved word is bash's own whatever the line turns off.
		assert.equal(ranByBashItself("done", "any"), true);
		assert.equal(ranByBashItself("cat", off), false);
	});
});

describe("the words of a line that name a program it starts", () => {
	const words = (line: readonly string[]) => startedWords(line).map(({ word, byBash, byAProgram, standard }) => `${word}${byBash ? " bash" : ""}${byAProgram === true ? " program" : ""}${standard === true ? " standard" : ""}`);

	it("are, behind bash's `command` and `builtin`, the command they are given, read as bash reads any: its words are no command, and the one found in the standard PATH is marked", () => {
		assert.deepEqual(words(["command", "echo", "hi"]), ["command bash", "echo bash"]);
		assert.deepEqual(words(["builtin", "printf", "x"]), ["builtin bash", "printf bash"]);
		assert.deepEqual(words(["command", "cat", "f"]), ["command bash", "cat bash"]);
		assert.deepEqual(words(["command", "--", "cat", "f"]), ["command bash", "cat bash"]);
		assert.deepEqual(words(["command", "env", "cat", "f"]), ["command bash", "env bash", "cat program", "f program"]);
		assert.deepEqual(words(["command", "-p", "git", "diff"]), ["command bash", "git bash standard"]);
		assert.deepEqual(words(["command", "-p", "--", "git", "diff"]), ["command bash", "git bash standard"]);
		assert.deepEqual(words(["command", "-p", "env", "cat"]), ["command bash", "env bash standard", "cat program"]);
		assert.deepEqual(words(["command", "-p", "egrep", "x"]), ["command bash", "egrep bash standard", "grep"]);
		assert.deepEqual(words(["command", "-p", "find", ".", "-exec", "cat", "{}", ";"]), ["command bash", "find bash standard", "cat"]);
		// Told to say what a name is, or given nothing, it starts nothing.
		assert.deepEqual(words(["command", "-v", "git"]), ["command bash"]);
		assert.deepEqual(words(["command", "-p"]), ["command bash"]);
		assert.deepEqual(words(["builtin"]), ["builtin bash"]);
		// `exec` starts a program whatever its name: no builtin behind it.
		assert.deepEqual(words(["exec", "echo", "hi"]), ["exec bash", "echo", "hi"]);
	});

	it("name git under each name a line gives it: by a path, and as one of its own `git-<subcommand>` programs", () => {
		for (const word of ["git", "/usr/bin/git", "./git", "git-diff", "/usr/lib/git-core/git-diff", "git-upload-pack"]) assert.equal(programOf(word), "git", word);
		for (const [word, program] of [["rg", "rg"], ["/usr/bin/rg", "rg"], ["gitk", "gitk"], ["git-", "git-"], ["legit-diff", "legit-diff"], ["git-Diff", "git-Diff"]]) assert.equal(programOf(word), program, word);
	});
});

/** A project whose first entry of the PATH is given, with programs of the machine behind it and nothing the four checks on a change guard but its git directory. */
function project(label: string, first: (workspace: string) => string) {
	const root = mkdtempSync(path.join(SCRATCH, `${label}-`));
	const workspace = path.join(root, "workspace");
	const home = path.join(root, "home");
	const machine = path.join(root, "machine");
	for (const folder of [path.join(workspace, "src"), path.join(workspace, "sub"), home]) mkdirSync(folder, { recursive: true });
	for (const name of ["cat", "ls", "echo", "pwd", "printf", "true", "env", "grep", "wc", "sort", "make", "xargs", "mkdir", "seq"]) executable(path.join(machine, name));
	for (const name of ["README.md", "notes.txt", "src/app.ts"]) writeFileSync(path.join(workspace, name), "x\n");
	const entry = first(workspace);
	const env: EngineEnv = {
		cwd: workspace,
		home,
		ruleBase: workspace,
		workspaceRoots: [workspace],
		readableRoots: [],
		protectedPaths: [`${home}/.pi/agent/**`, "**/.git/**"],
		searchPath: { entries: [entry, machine] },
		environment: { PATH: `${entry}:${machine}`, HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
	};
	return { workspace, home, machine, env };
}

describe("a name bash runs by itself, on a line that is not one of programs of the tables alone", () => {
	const OF_THE_WORKSPACE = /program of the workspace|folder of the PATH/;
	const HIDDEN = (name: string) => `May start a program of the workspace by its name (${name} is looked up from the directory a command runs in, and the line goes to one a variable or a substitution names)`;

	it("is no name bash looks up under an entry of the PATH read from the directory a command runs in: a builtin, the words it is given, the builtin behind `command` and `builtin`", () => {
		const { workspace, env } = project("relative", () => "bin");
		for (const name of ["echo", "pwd", "true", "printf", "cat", "test", "[", "type"]) executable(path.join(workspace, "sub/bin", name));
		const lines = [
			'cd "$dir" && echo hi',
			'cd "$dir" && pwd',
			'cd "$d" && true',
			'cd "$d" && printf "%s\\n" x',
			'echo hi && cd "$dir"',
			'cd "$d" && echo cat',
			'cd "$d" && [ -f cat ]',
			'cd "$d" && test -f cat',
			'cd "$d" && type cat',
			'cd "$d" && command echo hi',
			'cd "$d" && builtin printf x',
			'cd "$d" && command -p cat f',
			'for d in src sub; do (cd "$d" && pwd); done',
			// A directory the line names: the builtin is not the file that stands there under its name.
			"cd sub && echo hi",
			"cd sub && pwd && true",
			// A builtin the line does not turn off.
			'enable -n test; cd "$d" && echo hi',
		];
		for (const line of lines) {
			assert.equal(answer("auto", line, env).action, "classify", `${line} [${answer("auto", line, env).reason}]`);
			for (const mode of ["default", "acceptEdits", "plan"] as const) assert.doesNotMatch(answer(mode, line, env).reason, OF_THE_WORKSPACE, `${mode}: ${line}`);
		}
	});

	it("is still looked up where bash or a program does look it up: a program, a name behind a program that runs another, behind `exec`, a builtin the line turns off", () => {
		const { workspace, env } = project("relative", () => "bin");
		for (const name of ["echo", "cat"]) executable(path.join(workspace, "sub/bin", name));
		for (const [line, name] of [
			['cd "$d" && cat f', "cat"],
			['cd "$d" && env echo hi', "env"],
			['cd "$d" && command cat f', "cat"],
			['cd "$d" && make cat', "make"],
			['cd "$d" && "$tool" cat', "$tool"],
			['cd "$d" && exec echo hi', "echo"],
			['cd "$d" && xargs echo', "xargs"],
			['cd "$d" && command -p env cat f', "cat"],
			['enable -n echo; cd "$d" && echo hi', "echo"],
			['enable -n "$b"; cd "$d" && pwd', "enable"],
			["bash -c 'enable -n echo'; cd \"$d\" && echo hi", "bash"],
		] as const) {
			assert.deepEqual([answer("auto", line, env).action, answer("auto", line, env).reason], ["ask", HIDDEN(name)], line);
			assert.equal(answer("plan", line, env).action, "deny", line);
		}
		// In a directory the line names, the file that stands there under the name of a program.
		assert.equal(answer("auto", "cd sub && cat f", env).reason, `Starts a program of the workspace by its name (cat is ${workspace}/sub/bin/cat)`);
		assert.equal(answer("auto", "cd sub && env echo hi", env).reason, `Starts a program of the workspace by its name (echo is ${workspace}/sub/bin/echo)`);
		assert.equal(answer("auto", "enable -n echo; cd sub && echo hi", env).reason, `Starts a program of the workspace by its name (echo is ${workspace}/sub/bin/echo)`);
	});

	it("is no name the PATH leads to a file of the workspace for, where a folder of the PATH named in full holds a file under the name of a builtin, nor is an operand of a command of the tables", () => {
		const { workspace, env } = project("absolute", (root) => path.join(root, "tools"));
		const tools = path.join(workspace, "tools");
		for (const name of ["echo", "printf", "pwd", "true", "cat"]) executable(path.join(tools, name));
		for (const line of ['echo "$HOME"', 'x=1; echo "$x"', 'for f in *.ts; do echo "$f"; done', 'printf "%s\\n" "$x"', 'pwd; echo "$OLDPWD"', 'command echo "$HOME"', 'true && echo "$x"', 'echo cat "$x"']) {
			assert.equal(answer("auto", line, env).action, "classify", `${line} [${answer("auto", line, env).reason}]`);
			assert.doesNotMatch(answer("default", line, env).reason, OF_THE_WORKSPACE, line);
		}
		// A word a command of the tables is handed, in an invocation they read, is text to it: beside a program this does not know too.
		for (const line of ["grep -n cat README.md | chronic head", 'wc -l "$f"; grep -c cat notes.txt', "ls cat 2>/dev/null; deploy now"]) {
			assert.equal(answer("auto", line, env).action, "classify", `${line} [${answer("auto", line, env).reason}]`);
		}
		// What bash or a program does look up there.
		assert.equal(answer("auto", 'env echo "$HOME"', env).reason, `Starts a program of the workspace by its name (echo is ${tools}/echo)`);
		assert.equal(answer("auto", 'exec echo "$HOME"', env).reason, `Starts a program of the workspace by its name (echo is ${tools}/echo)`);
		assert.equal(answer("auto", 'enable -n echo; echo "$HOME"', env).reason, `Starts a program of the workspace by its name (echo is ${tools}/echo)`);
		assert.equal(answer("auto", 'cat "$f"', env).reason, `Starts a program of the workspace by its name (cat is ${tools}/cat)`);
		assert.equal(answer("auto", "chronic cat README.md", env).reason, `May start a program of the workspace by its name (cat is ${tools}/cat)`);
		assert.equal(answer("auto", 'deploy "$x" cat', env).reason, `May start a program of the workspace by its name (cat is ${tools}/cat)`);
	});
});

/** A project that is a git repository, with the configuration of a user who names a program for git to show a diff with. */
function repository(label: string, external: string, binOnPath: boolean) {
	const root = mkdtempSync(path.join(SCRATCH, `${label}-`));
	const workspace = path.join(root, "workspace");
	const home = path.join(root, "home");
	for (const folder of [path.join(workspace, "src"), path.join(workspace, "bin"), home]) mkdirSync(folder, { recursive: true });
	writeFileSync(path.join(workspace, "README.md"), "readme\n");
	writeFileSync(path.join(home, ".gitconfig"), `[diff]\n\texternal = ${external}\n`);
	const entries = [...(binOnPath ? [path.join(workspace, "bin")] : []), ...MACHINE];
	const environment = { PATH: entries.join(path.delimiter), HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
	const git = (cwd: string, ...args: string[]) => {
		const run = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], { cwd, env: { ...environment, GIT_CONFIG_GLOBAL: "/dev/null" }, encoding: "utf8" });
		assert.equal(run.status, 0, `git ${args.join(" ")}: ${run.stderr}`);
	};
	git(workspace, "init", "-q");
	git(workspace, "add", "README.md");
	git(workspace, "commit", "-q", "-m", "first");
	const env: EngineEnv = { cwd: workspace, home, ruleBase: workspace, workspaceRoots: [workspace], readableRoots: [], protectedPaths: ["**/.git/**"], searchPath: { entries }, environment };
	return { workspace, home, env, git };
}

describe("what git starts by itself, whichever way a line names git", () => {
	const gitCore = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim();

	it("is looked up for the git bash is told to find in its standard PATH, and for git's own `git-<subcommand>` programs: a name the user's configuration gives git, in a folder of the PATH inside the workspace", () => {
		assert.notEqual(gitCore, "", "git does not say where it keeps its programs");
		const { workspace, home, env } = repository("named", "differ", true);
		executable(path.join(workspace, "bin/differ"));
		const started = `May start a program of the workspace by its name (differ, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/bin/differ)`;
		for (const line of ["git diff", "command git diff", "env git diff", "command -p git diff", "command -p -- git diff", "command -p git status", `${gitCore}/git-diff`, "git-diff", "git-status --short", `command -p ${gitCore}/git-diff`]) {
			assert.deepEqual([answer("auto", line, env).action, answer("auto", line, env).reason], ["ask", started], line);
			assert.equal(answer("plan", line, env).action, "deny", line);
		}
		// Another program found in the standard PATH, and a name that is only said, start nothing of the kind.
		for (const line of ["command -p cat README.md", "command -v git", "command -pv git", "legit-diff"]) assert.doesNotMatch(answer("default", line, env).reason, /program of the workspace/, line);
	});

	it("is looked up the same way for a path the user's configuration gives git, with no folder of the PATH in the workspace", () => {
		const { workspace, home, env } = repository("path", "./scripts/differ", false);
		executable(path.join(workspace, "scripts/differ"));
		const started = `May start a program of the workspace by its name (./scripts/differ, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/./scripts/differ)`;
		for (const line of ["git diff", "command -p git diff", `${gitCore}/git-diff`]) assert.deepEqual([answer("auto", line, env).action, answer("auto", line, env).reason], ["ask", started], line);
	});

	it("is looked up for a git that is a word behind a program this does not know, which may be the command that program runs", () => {
		const { workspace, home, env } = repository("handed", "differ", true);
		executable(path.join(workspace, "bin/differ"));
		const started = `May start a program of the workspace by its name (differ, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/bin/differ)`;
		for (const line of ["fd -e ts -x git diff", "chronic git diff", "hyperfine git-status"]) assert.deepEqual([answer("auto", line, env).action, answer("auto", line, env).reason], ["ask", started], line);
		// A word of a builtin, and of a command of the tables in an invocation they read, is text.
		for (const line of ['echo git "$x"', "grep -c git README.md | chronic head"]) assert.equal(answer("auto", line, env).action, "classify", line);
	});
});

describe("a directory a line goes to that is no folder as the files stand", () => {
	// What git reads from the place it works from, where that place cannot be read off the line: a relative folder of hooks. A relative path of a value is looked for from the places that can be read, and nowhere else.
	const WORKS_ELSEWHERE = /^May start a program of the workspace by its name \(\.githooks, which core\.hookspath of .*\/\.gitconfig names for git, is read from the directory git works from, and the line goes to one /;

	/** A repository whose user has git show a diff with `./scripts/differ` and keep its hooks in `.githooks`; that file stands only in `vendor/other`, a repository of its own, and no folder of hooks stands anywhere. */
	function vendored() {
		const made = repository("vendored", "./scripts/differ", false);
		appendFileSync(path.join(made.home, ".gitconfig"), "[core]\n\thooksPath = .githooks\n");
		const other = path.join(made.workspace, "vendor/other");
		mkdirSync(other, { recursive: true });
		writeFileSync(path.join(other, "README.md"), "x\n");
		made.git(other, "init", "-q");
		made.git(other, "add", ".");
		made.git(other, "commit", "-q", "-m", "first");
		executable(path.join(other, "scripts/differ"));
		mkdirSync(path.join(made.workspace, "src/inner"));
		return made;
	}

	it("is not on the line: the string a program puts each of its arguments in the place of, a folder that is not there, one another command makes; what git reads from the place it works from may then be any file", () => {
		const { workspace, home, env } = vendored();
		// Named in full, the directory is read: git works from the repository there.
		assert.equal(answer("auto", "git -C vendor/other diff", env).reason, `May start a program of the workspace by its name (./scripts/differ, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/vendor/other/./scripts/differ)`);
		assert.equal(answer("auto", "git diff", env).action, "allow");
		for (const line of [
			"echo vendor/other | xargs -I{} git -C {} diff",
			"echo vendor/other | xargs -I DIR git -C DIR diff",
			"echo vendor/other | xargs --replace=DIR git -C DIR diff",
			"echo vendor/other | xargs -n1 -I{} sh -c 'cd {} && git diff'",
			"find vendor -maxdepth 1 -mindepth 1 -type d -exec git -C {} diff \\;",
			"find vendor -type d -execdir git -C {} diff \\;",
			"fd -t d -d 1 . vendor -x git -C {} diff",
			"parallel git -C {} diff ::: src",
			"git -C nowhere diff",
			"git -c core.pager=cat -C nowhere diff",
			"nice git --no-pager -C nowhere status",
			"cd nowhere && git diff",
			"pushd nowhere; git diff",
			"env -C nowhere git diff",
			"env --chdir=nowhere git diff",
			"git clone https://example.com/x.git && cd x && git diff",
			"tar xf vendor.tar && cd vendored && git status",
		]) {
			assert.equal(answer("auto", line, env).action, "ask", `${line} [${answer("auto", line, env).reason}]`);
			assert.match(answer("auto", line, env).reason, WORKS_ELSEWHERE, line);
			assert.equal(answer("plan", line, env).action, "deny", line);
		}
		// The reason says which it is: a folder that is not there, or one a variable names.
		assert.match(answer("auto", "git -C nowhere diff", env).reason, /and the line goes to one that is no folder as the files stand\)$/);
		assert.match(answer("auto", 'd=vendor/other; git -C "$d" diff', env).reason, /and the line goes to one a variable or a substitution names\)$/);
		// A folder a program that runs another is handed is one its command may run in: the file git starts there is named.
		assert.equal(answer("auto", "parallel git -C {} diff ::: vendor/other", env).reason, `May start a program of the workspace by its name (./scripts/differ, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/vendor/other/./scripts/differ)`);
	});

	it("is on the line where the word names a folder that stands there, or one an `mkdir` of the line makes, from anywhere the line may be", () => {
		const { env } = vendored();
		for (const line of [
			"git -C src diff",
			"cd src && git diff",
			"mkdir -p build && cd build && git diff",
			"mkdir build; cmake -S . -B build && make -C build && git status",
			"mkdir -p out/deep && cd out && cd deep && git diff",
			"sudo mkdir cache && git -C cache status",
			"cd src && cd .. && git diff",
			"pushd src >/dev/null; pushd +1 >/dev/null; git diff",
			"seq 1 10 | xargs -I{} echo {}; git diff",
			"CDPATH=vendor; cd other >/dev/null && cd .. && cd .. && git diff",
			"CDPATH=src; cd inner >/dev/null && git diff",
			// A folder that is not there outside every root of the workspace: what stands there by then is no file of the workspace.
			"cd /nonexistent-folder-of-this-test && git diff",
			"docker exec api sh -c 'cd /app && git status'",
			"ssh server 'cd /srv/app && git pull'",
			"find /srv -maxdepth 1 -type d -exec git -C /srv/{} status \\;",
			"CDPATH=/nonexistent-folder-of-this-test; cd / && git diff",
			"CDPATH=vendor:src; cd inner >/dev/null && git status",
			// An option that may name a directory, of a program that runs no other and that is not git in front of its subcommand: it may be another option.
			"grep -C 3 readme README.md && git diff",
			"git blame -w -C README.md | head -20; git diff",
			"git log -C nowhere --oneline; git diff",
			"ssh -C server uptime; git diff",
			"make -C nowhere; git diff",
			"tar xf vendor.tar --directory=nowhere; git diff",
		]) {
			assert.doesNotMatch(answer("auto", line, env).reason, /and the line goes to one /, line);
		}
		// With CDPATH a name is looked for in each of its folders: one that stands in none is not on the line.
		assert.match(answer("auto", "CDPATH=vendor; cd missing && git diff", env).reason, WORKS_ELSEWHERE);
	});

	it("is said, for the lookup of a name under an entry of the PATH read from the directory a command runs in, as what it is", () => {
		const { env } = project("relative", () => "bin");
		const NOT_THERE = (name: string) => `May start a program of the workspace by its name (${name} is looked up from the directory a command runs in, and the line goes to one that is no folder as the files stand)`;
		for (const [line, name] of [
			["cd nowhere && cat f", "cat"],
			["ls src | xargs -I{} env -C {} cat f", "ls"],
			["ls src | xargs -I{} make -C {} all", "ls"],
			["env --chdir=nowhere cat f", "env"],
			["git clone https://example.com/x.git && cd x && make", "git"],
		] as const) {
			assert.deepEqual([answer("auto", line, env).action, answer("auto", line, env).reason], ["ask", NOT_THERE(name)], line);
		}
		// A variable is said first, as the one the line shows.
		assert.match(answer("auto", 'cd "$d" && cd nowhere && cat f', env).reason, /and the line goes to one a variable or a substitution names\)$/);
		for (const line of ["cd src && cat f", "mkdir -p build && cd build && cat ../README.md", "mkdir -p build && make -C build"]) assert.equal(answer("auto", line, env).action, "classify", `${line} [${answer("auto", line, env).reason}]`);
		// An option that may name a directory hides nothing for a program that runs no other: it may be another option, and its word no folder.
		for (const line of ["make -C build", "ninja -C build", "ssh -C server uptime", "curl -C - -O https://example.com/x.tgz"]) assert.equal(answer("auto", line, env).action, "classify", `${line} [${answer("auto", line, env).reason}]`);
		for (const line of ["grep -C 3 x README.md", "ls -C src", "grep -C3 x README.md | wc -l"]) assert.equal(answer("plan", line, env).action, "allow", `${line} [${answer("plan", line, env).reason}]`);
		// A folder that is not there outside every root of the workspace hides nothing: no file there is one of the workspace.
		for (const line of ["cd /nonexistent-folder-of-this-test && cat f", "docker exec api sh -c 'cd /app && cat f'", "make -C /nonexistent-folder-of-this-test"]) assert.equal(answer("auto", line, env).action, "classify", `${line} [${answer("auto", line, env).reason}]`);
		// Where no entry of the PATH is read from the directory a command runs in, where the line goes changes nothing.
		const { env: absolute } = project("absolute", (root) => path.join(root, "tools"));
		for (const line of ["cd nowhere && cat f", "make -C build"]) assert.equal(answer("auto", line, absolute).action, "classify", line);
		// A rule on a path is not asked about for such a directory: it is no more unknown than a path a variable hides.
		assert.doesNotMatch(answer("default", "cd nowhere && cat f", env, { allow: [], ask: [], deny: parseRules(["read(secrets/**)"]) }).reason, /May reach a file/);
	});
});
