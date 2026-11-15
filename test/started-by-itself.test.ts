/**
 * The names a program of the tables starts by itself, with no word of a line to show them:
 * what git starts for a filter, a signature or a diff, what ripgrep hands a file to. The
 * decisions are taken on real files, in a home and a workspace of the test's own; the reading
 * of the configuration is held against `git config --list --show-origin`, the cutting of a
 * value into words against both bash, and the two lists of names against git and ripgrep.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { type Decision, decide, type EngineEnv, type Mode, MODES } from "../extensions/permissions/engine.ts";
import { INERT, workedFrom } from "../extensions/permissions/git-repository.ts";
import type { RuleSet, ToolCall } from "../extensions/permissions/rules.ts";
import { programOnPath } from "../extensions/permissions/search-path.ts";
import { configurationFilesOfGit, DECOMPRESSION_PROGRAMS, namedForGit, namedForRipgrep, ownProgramsOfGit, readConfigurationOfGit, RUNS_A_SCRIPT_OF_GIT, SIGNATURE_PROGRAMS, wordsAsBashCuts } from "../extensions/permissions/started-by-itself.ts";

// Every folder of these tests is made under one of this file's own.
const ROOT = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-started-by-itself-")));
/** The PATH this file was started with: the machine's programs. */
const MACHINE = (process.env.PATH ?? "").split(":").filter((entry) => path.isAbsolute(entry));
const NO_RULES: RuleSet = { allow: [], ask: [], deny: [] };
const bash = (command: string): ToolCall => ({ toolName: "bash", input: { command } });
/** The answers of a line that always needs the user, in the order of MODES. */
const ASKED: Decision["action"][] = ["ask", "ask", "deny", "ask", "allow"];
/** The configuration `git lfs install` writes for the user. */
const LFS = '[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n';

function executable(file: string, text = "#!/bin/sh\n"): void {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, text);
	chmodSync(file, 0o755);
}

function text(file: string, content: string): string {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, content);
	return file;
}

let made = 0;

/**
 * A workspace whose `bin/` stands first on the PATH, as a checkout under devbox has it, a
 * folder of the machine's programs behind it, and a home of its own. The environment names
 * no system configuration.
 */
function layout() {
	const root = path.join(ROOT, `layout-${made++}`);
	const workspace = path.join(root, "workspace");
	const home = path.join(root, "home");
	const machine = path.join(root, "machine/bin");
	for (const folder of [path.join(workspace, "src"), path.join(workspace, "bin"), home]) mkdirSync(folder, { recursive: true });
	for (const name of ["git", "rg", "cat", "env", "gpg", "git-lfs"]) executable(path.join(machine, name));
	writeFileSync(path.join(workspace, "README.md"), "readme\n");
	writeFileSync(path.join(workspace, "src/app.ts"), "export {};\n");
	const entries = [path.join(workspace, "bin"), machine];
	const env: EngineEnv = {
		cwd: workspace,
		home,
		ruleBase: workspace,
		workspaceRoots: [workspace],
		readableRoots: [],
		protectedPaths: ["**/.git/**"],
		searchPath: { entries },
		environment: { PATH: entries.join(":"), HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
	};
	return { root, workspace, home, machine, env };
}

const action = (mode: Mode, line: string, env: EngineEnv): Decision["action"] => decide(mode, bash(line), {}, NO_RULES, env).action;
const reason = (mode: Mode, line: string, env: EngineEnv): string => decide(mode, bash(line), {}, NO_RULES, env).reason;
/** The lines of git that only read, as a session writes them. */
const READS = ["git status", "git diff", "git diff --stat", "git log -1", "git show --stat"];

describe("a program of the workspace under a name git starts by itself", () => {
	it("is asked about on every git line, refused in plan and never handed to the classifier: the filter of Git LFS the user's configuration names", () => {
		const { workspace, home, env } = layout();
		writeFileSync(path.join(home, ".gitconfig"), `[user]\n\tname = t\n\temail = t@example.com\n${LFS}`);
		// The name is the machine's: a line that only reads runs unasked.
		for (const line of READS) for (const mode of MODES) assert.equal(action(mode, line, env), "allow", `${mode}: ${line}`);
		executable(path.join(workspace, "bin/git-lfs"));
		const why = `May start a program of the workspace by its name (git-lfs, which filter.lfs.clean of ${home}/.gitconfig names for git, is ${workspace}/bin/git-lfs)`;
		for (const line of READS) {
			MODES.forEach((mode, index) => assert.equal(action(mode, line, env), ASKED[index], `${mode}: ${line}`));
			assert.equal(reason("auto", line, env), why, line);
			assert.equal(reason("plan", line, env), `Read-only mode: m${why.slice(1)}`, line);
		}
		// However the line names git, and whatever it asks of it.
		for (const line of ["env git status", "git commit -m message", `${path.join(path.dirname(workspace), "machine/bin/git")} status`, "git status && cat README.md"]) {
			assert.equal(action("auto", line, env), "ask", line);
			assert.equal(reason("auto", line, env), why, line);
		}
		// A line that starts no git is not asked about for it.
		assert.equal(action("plan", "cat README.md", env), "allow");
		// Only a rule for the exact line answers, and the question offers none to save.
		assert.deepEqual(decide("default", bash("git status"), {}, NO_RULES, env), { action: "ask", reason: why, suggestedRule: "bash(git status)", sessionOnly: true });
	});

	it("is asked about for the programs git starts for a signature, which no key names", () => {
		for (const name of SIGNATURE_PROGRAMS) {
			const { workspace, env } = layout();
			assert.equal(action("plan", "git log -1", env), "allow", name);
			executable(path.join(workspace, "bin", name));
			MODES.forEach((mode, index) => assert.equal(action(mode, "git log -1", env), ASKED[index], `${name}: ${mode}`));
			assert.equal(reason("default", "git log -1", env), `May start a program of the workspace by its name (${name}, git's own program for a signature, is ${workspace}/bin/${name})`);
		}
	});

	it("is asked about for a name a variable of the environment holds for a program another one runs, and for one the environment gives git as a setting", () => {
		for (const [variables, name, by] of [
			[{ GIT_EXTERNAL_DIFF: "difft" }, "difft", "which GIT_EXTERNAL_DIFF of the environment names"],
			[{ GIT_PAGER: "delta --dark" }, "delta", "which GIT_PAGER of the environment names"],
			[{ GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "beside", GIT_CONFIG_KEY_1: "diff.external", GIT_CONFIG_VALUE_1: "differ --side" }, "differ", "which GIT_CONFIG_VALUE_1 of the environment names for git"],
			[{ GIT_CONFIG_PARAMETERS: "'core.fsmonitor=watcher'" }, "watcher", "which GIT_CONFIG_PARAMETERS of the environment names for git"],
		] as const) {
			const { workspace, env } = layout();
			const given: EngineEnv = { ...env, environment: { ...env.environment, ...variables } };
			executable(path.join(workspace, "bin", name));
			// Without the variable the name is no one git starts.
			assert.equal(action("plan", "git diff", env), "allow", name);
			MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", given), ASKED[index], `${name}: ${mode}`));
			assert.equal(reason("auto", "git diff", given), `May start a program of the workspace by its name (${name}, ${by}, is ${workspace}/bin/${name})`);
		}
		// The value of a key that is inert, given the same way, names nothing git starts on such a line.
		const { workspace, env } = layout();
		executable(path.join(workspace, "bin/beside"));
		assert.equal(action("plan", "git diff", { ...env, environment: { ...env.environment, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "beside" } }), "allow");
	});

	it("is asked about for every word of a value of the configuration git reads besides the repository's: the user's two files, the system's, the files they include whatever the condition", () => {
		const cases: [string, (home: string, root: string) => Record<string, string>, string][] = [
			["a driver that turns a file into text", (home) => ({ [`${home}/.gitconfig`]: '[diff "pdf"]\n\ttextconv = pdf-to-text --layout\n' }), "pdf-to-text"],
			["a file-system monitor, in the folder of configuration", (home) => ({ [`${home}/.config/git/config`]: "[core]\n\tfsmonitor = watcher\n" }), "watcher"],
			["a program for signatures, behind another word of its value", (home) => ({ [`${home}/.gitconfig`]: "[gpg]\n\tprogram = env LANG=C checker\n" }), "checker"],
			["a file included from the user's", (home) => ({ [`${home}/.gitconfig`]: "[include]\n\tpath = more.inc\n", [`${home}/more.inc`]: "[core]\n\tpager = pager-of-mine\n" }), "pager-of-mine"],
			["a file included under a condition that does not hold", (home, root) => ({ [`${home}/.gitconfig`]: `[includeIf "gitdir:/nowhere/"]\n\tpath = ${root}/work.inc\n`, [`${root}/work.inc`]: '[filter "x"]\n\tclean = cleaner\n' }), "cleaner"],
			["a file included from the home, through two files", (home) => ({ [`${home}/.gitconfig`]: "[include]\n\tpath = ~/one.inc\n", [`${home}/one.inc`]: "[include]\n\tpath = two.inc\n", [`${home}/two.inc`]: "[diff]\n\texternal = differ\n" }), "differ"],
			["a value in quotes, with a comment behind it", (home) => ({ [`${home}/.gitconfig`]: '[diff]\n\texternal = "differ" --wide ; as wide as the screen\n' }), "differ"],
			["a value that goes on over the next line, behind a key that is inert", (home) => ({ [`${home}/.gitconfig`]: "[core]\n\tpager = less \\\n\teditor = wrapper\n" }), "wrapper"],
			["a key under a header this does not read", (home) => ({ [`${home}/.gitconfig`]: "[alias]\n\tst = status\n[core\n\tfsmonitor = watcher\n" }), "watcher"],
			["a section behind a comment that ends with a backslash, which goes on over no line", (home) => ({ [`${home}/.gitconfig`]: '[user]\n\tname = someone # as the tools write it \\\n[filter "y"]\n\tclean = cleaner\n' }), "cleaner"],
			["a value git reads a tab in, between two words", (home) => ({ [`${home}/.gitconfig`]: "[diff]\n\texternal = differ\\t--wide\n" }), "differ"],
		];
		for (const [what, files, name] of cases) {
			const { root, workspace, home, env } = layout();
			for (const [file, content] of Object.entries(files(home, root))) text(file, content);
			assert.equal(action("plan", "git status", env), "allow", what);
			executable(path.join(workspace, "bin", name));
			MODES.forEach((mode, index) => assert.equal(action(mode, "git status", env), ASKED[index], `${what}: ${mode}`));
			assert.match(reason("auto", "git status", env), new RegExp(`^May start a program of the workspace by its name \\(${name}, which .* names for git, is ${workspace}/bin/${name}\\)$`), what);
		}
		// The system's file: the one the environment names, or the one of the folder the git of the PATH is installed in; none when the environment says so.
		const { root, workspace, env } = layout();
		executable(path.join(workspace, "bin/cleaner"));
		text(path.join(root, "machine/etc/gitconfig"), '[filter "x"]\n\tclean = cleaner\n');
		text(path.join(root, "system"), '[filter "x"]\n\tclean = cleaner\n');
		assert.equal(action("plan", "git status", env), "allow");
		assert.equal(action("plan", "git status", { ...env, environment: { ...env.environment, GIT_CONFIG_NOSYSTEM: undefined } }), "deny");
		assert.equal(action("plan", "git status", { ...env, environment: { ...env.environment, GIT_CONFIG_NOSYSTEM: "0" } }), "deny");
		assert.equal(action("plan", "git status", { ...env, environment: { ...env.environment, GIT_CONFIG_SYSTEM: path.join(root, "system") } }), "allow");
		assert.equal(action("plan", "git status", { ...env, environment: { ...env.environment, GIT_CONFIG_NOSYSTEM: undefined, GIT_CONFIG_SYSTEM: path.join(root, "system") } }), "deny");
		assert.equal(action("plan", "git status", { ...env, environment: { ...env.environment, GIT_CONFIG_NOSYSTEM: undefined, GIT_CONFIG_SYSTEM: "/dev/null" } }), "allow");
		// The user's file is the one the environment names, when it names one.
		const other = layout();
		executable(path.join(other.workspace, "bin/cleaner"));
		text(path.join(other.home, ".gitconfig"), '[filter "x"]\n\tclean = cleaner\n');
		assert.equal(action("plan", "git status", other.env), "deny");
		assert.equal(action("plan", "git status", { ...other.env, environment: { ...other.env.environment, GIT_CONFIG_GLOBAL: "/dev/null" } }), "allow");
		assert.equal(action("plan", "git status", { ...other.env, environment: { ...other.env.environment, XDG_CONFIG_HOME: path.join(other.root, "xdg") } }), "deny");
		text(path.join(other.root, "elsewhere"), '[filter "x"]\n\tclean = cleaner\n');
		assert.equal(action("plan", "git status", { ...other.env, home: path.join(other.root, "no-home"), environment: { ...other.env.environment, GIT_CONFIG_GLOBAL: path.join(other.root, "elsewhere") } }), "deny");
	});

	it("is asked about for a word of such a value that is a path to a file of the workspace the kernel starts: as written, under the home, from the directory the line runs in", () => {
		const { root, workspace, home, env } = layout();
		executable(path.join(workspace, "tools/differ"));
		executable(path.join(workspace, "src/tools/differ"));
		executable(path.join(root, "outside/differ"));
		writeFileSync(path.join(workspace, "tools/ignored"), "*.log\n");
		const configured = (value: string): EngineEnv => {
			writeFileSync(path.join(home, ".gitconfig"), `[diff]\n\texternal = ${value}\n[core]\n\texcludesFile = ${workspace}/tools/ignored\n`);
			return env;
		};
		for (const value of [`${workspace}/tools/differ`, "./tools/differ", "tools/differ --wide", `sh -c "${workspace}/tools/differ"`]) {
			MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", configured(value)), ASKED[index], `${value}: ${mode}`));
			assert.match(reason("auto", "git diff", configured(value)), /^May start a program of the workspace by its name \((?:.*\/)?tools\/differ, which diff\.external of .*\.gitconfig names for git, is .*\/tools\/differ\)$/, value);
		}
		// From each directory the line runs in.
		executable(path.join(workspace, "src/only/differ"));
		assert.equal(action("plan", "git diff", configured("./only/differ")), "allow");
		assert.equal(reason("auto", "cd src && git diff", configured("./only/differ")), `May start a program of the workspace by its name (./only/differ, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/src/./only/differ)`);
		// Under the home directory, which this workspace does not hold; a path outside the workspace; a file that is not one to be run; a folder.
		for (const value of ["~/tools/differ", `${root}/outside/differ`, `${workspace}/tools/ignored`, `${workspace}/tools`, "./no-such-file"]) assert.equal(action("plan", "git diff", configured(value)), "allow", value);
		// Under the home directory, where the workspace holds it.
		const inside = path.join(workspace, "user");
		executable(path.join(inside, "tools/differ"));
		text(path.join(inside, ".gitconfig"), "[diff]\n\texternal = ~/tools/differ\n");
		// The home is the one the environment of the session names, where it names one: git reads its own.
		assert.equal(reason("auto", "git diff", { ...env, environment: { ...env.environment, HOME: inside } }), `May start a program of the workspace by its name (~/tools/differ, which diff.external of ${inside}/.gitconfig names for git, is ${inside}/tools/differ)`);
		assert.equal(reason("auto", "git diff", { ...env, home: inside, environment: { ...env.environment, HOME: undefined } }), `May start a program of the workspace by its name (~/tools/differ, which diff.external of ${inside}/.gitconfig names for git, is ${inside}/tools/differ)`);
		assert.equal(action("plan", "git diff", { ...env, home: inside }), "allow");
		// A variable of the environment that holds a path.
		writeFileSync(path.join(home, ".gitconfig"), "");
		assert.equal(action("plan", "git diff", { ...env, environment: { ...env.environment, GIT_EXTERNAL_DIFF: "./tools/differ" } }), "deny");
	});

	it("is not asked about for a name where no entry of the PATH may lead into the workspace: the names are the machine's", () => {
		const { workspace, home, machine, env } = layout();
		writeFileSync(path.join(home, ".gitconfig"), LFS);
		// A program under such a name in a folder of the workspace the PATH does not name.
		executable(path.join(workspace, "tools/git-lfs"));
		executable(path.join(workspace, "tools/gpg"));
		const outside: EngineEnv = { ...env, searchPath: { entries: [machine] } };
		for (const line of READS) for (const mode of MODES) assert.equal(action(mode, line, outside), "allow", `${mode}: ${line}`);
		// A configuration that cannot be read is said wherever the PATH leads: it may name a path as well as a name.
		mkdirSync(path.join(home, ".config/git/config"), { recursive: true });
		for (const given of [env, outside]) assert.equal(reason("auto", "git status", given), `May start a program of the workspace by its name (${home}/.config/git/config, a configuration git reads, cannot be read: not a regular file)`);
		// An entry read from the directory a command runs in leads into it; so does the workspace itself as an entry.
		const elsewhere = layout();
		writeFileSync(path.join(elsewhere.home, ".gitconfig"), LFS);
		for (const entries of [[".", elsewhere.machine], ["", elsewhere.machine], [elsewhere.workspace, elsewhere.machine], ["bin", elsewhere.machine]]) {
			const open: EngineEnv = { ...elsewhere.env, searchPath: { entries } };
			assert.equal(action("plan", "git status", open), "allow", JSON.stringify(entries));
			const planted = entries[0] === "bin" ? "bin/git-lfs" : "git-lfs";
			executable(path.join(elsewhere.workspace, planted));
			assert.equal(action("plan", "git status", open), "deny", JSON.stringify(entries));
			assert.match(reason("auto", "git status", open), /^May start a program of the workspace by its name \(git-lfs, which filter\.lfs\.clean of /, JSON.stringify(entries));
			writeFileSync(path.join(elsewhere.workspace, planted), "not to be run\n");
			chmodSync(path.join(elsewhere.workspace, planted), 0o644);
		}
		// A link of an entry that leads into the workspace from outside it.
		const linked = layout();
		writeFileSync(path.join(linked.home, ".gitconfig"), LFS);
		executable(path.join(linked.workspace, "bin/git-lfs"));
		symlinkSync(path.join(linked.workspace, "bin"), path.join(linked.root, "link-to-bin"));
		assert.equal(action("plan", "git status", { ...linked.env, searchPath: { entries: [path.join(linked.root, "link-to-bin"), linked.machine] } }), "deny");
	});

	it("is not asked about where the name leads to a program of the machine in front of the folder of the workspace, nor for a name pi's own folder of programs holds", () => {
		const { workspace, home, machine, env } = layout();
		writeFileSync(path.join(home, ".gitconfig"), LFS);
		executable(path.join(workspace, "bin/git-lfs"));
		assert.equal(action("plan", "git status", { ...env, searchPath: { entries: [machine, path.join(workspace, "bin")] } }), "allow");
		const agentBin = path.join(home, ".pi/agent/bin");
		executable(path.join(agentBin, "git-lfs"));
		assert.equal(action("plan", "git status", { ...env, searchPath: { entries: [path.join(workspace, "bin"), machine], agentBin } }), "allow");
	});
});

/** What git is told when a test makes a repository: nothing of a configuration of the machine or of a user is read. */
const MAKING = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false", "-c", "protocol.file.allow=always"];
let touched = 0;

/**
 * A project git made, in a workspace no folder of the PATH lies in: a tracked file changed
 * since its commit, another in `src`, an attribute that hands the text files to a diff driver
 * named `notes`, and a repository checked out at `sub`; a home of its own. A program put there
 * writes its own path down when it is started, and `startedBy` says which of them a git line
 * starts: a tracked file of the project and one of `sub` that did not change look touched
 * first, so that each git reads them again and writes its index.
 */
function project() {
	const root = path.join(ROOT, `project-${made++}`);
	const workspace = path.join(root, "workspace");
	const home = path.join(root, "home");
	const origin = path.join(root, "origin");
	const log = path.join(root, "started.log");
	const make = (cwd: string, ...args: string[]): void => {
		const run = spawnSync("git", [...MAKING, ...args], { cwd, env: { PATH: MACHINE.join(":"), HOME: path.join(root, "no-home"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, encoding: "utf8" });
		assert.equal(run.status, 0, `git ${args.join(" ")}: ${run.stderr}`);
	};
	for (const folder of [origin, path.join(workspace, "src"), home]) mkdirSync(folder, { recursive: true });
	make(origin, "init", "-q");
	writeFileSync(path.join(origin, "inner.txt"), "one\n");
	make(origin, "add", "inner.txt");
	make(origin, "commit", "-q", "-m", "one");
	make(workspace, "init", "-q");
	writeFileSync(path.join(workspace, "data.txt"), "one\n");
	writeFileSync(path.join(workspace, "src/app.txt"), "one\n");
	writeFileSync(path.join(workspace, ".gitattributes"), "*.txt diff=notes\n");
	make(workspace, "add", "data.txt", "src/app.txt", ".gitattributes");
	make(workspace, "submodule", "add", "-q", origin, "sub");
	make(workspace, "commit", "-q", "-m", "one");
	// The repository `sub` came from is another machine's, as for most projects: a remote that is a path is a file a git line may write to.
	make(workspace, "config", "submodule.sub.url", "https://example.com/origin.git");
	make(path.join(workspace, "sub"), "config", "remote.origin.url", "https://example.com/origin.git");
	writeFileSync(path.join(workspace, "data.txt"), "one\ntwo\n");
	const env: EngineEnv = {
		cwd: workspace,
		home,
		ruleBase: workspace,
		workspaceRoots: [workspace],
		readableRoots: [],
		protectedPaths: ["**/.git/**"],
		searchPath: { entries: MACHINE },
		environment: { PATH: MACHINE.join(":"), HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
	};
	const plant = (file: string, mode = 0o755): string => {
		executable(file, `#!/bin/sh\nprintf '%s\\n' '${file}' >> '${log}'\n`);
		chmodSync(file, mode);
		return file;
	};
	const startedBy = (given: EngineEnv, directory: string, ...args: string[]): string[] => {
		writeFileSync(log, "");
		const later = new Date(Date.now() + 60_000 + 1000 * touched++);
		for (const file of ["src/app.txt", "sub/inner.txt", "tree/src/app.txt"]) if (existsSync(path.join(workspace, file))) utimesSync(path.join(workspace, file), later, later);
		spawnSync("git", args, { cwd: directory, env: { ...given.environment, PATH: (given.searchPath?.entries ?? []).join(":") } as Record<string, string>, encoding: "utf8" });
		return [...new Set(readFileSync(log, "utf8").split("\n").filter((line) => line !== ""))].sort();
	};
	return { root, workspace, home, env, plant, startedBy, make };
}

/** The file a reason says a line may start, as the kernel names it. */
const fileOf = (why: string): string => path.resolve(/, is (\/.*)\)$/.exec(why)?.[1] ?? "no file in the reason");
const IDENTITY = "[user]\n\tname = t\n\temail = t@example.com\n";

describe("a file of the workspace that a path of the user's configuration or environment names for git, where no folder of the PATH lies in the workspace", () => {
	it("is asked about on every git line and refused in plan, the reason naming the key or the variable and the file, and is the file git is seen to start: an external diff, a driver that turns a file into text, a file-system monitor, each by a relative path", () => {
		const cases: [string, Record<string, string>, string, string[], (home: string) => string][] = [
			["[diff]\n\texternal = ./tools/differ\n", {}, "tools/differ", ["diff"], (home) => `which diff.external of ${home}/.gitconfig names for git`],
			["", { GIT_EXTERNAL_DIFF: "./tools/differ" }, "tools/differ", ["diff"], () => "which GIT_EXTERNAL_DIFF of the environment names"],
			['[diff "notes"]\n\ttextconv = ./tools/converter\n', {}, "tools/converter", ["diff"], (home) => `which diff.notes.textconv of ${home}/.gitconfig names for git`],
			["[core]\n\tfsmonitor = ./tools/monitor\n", {}, "tools/monitor", ["status"], (home) => `which core.fsmonitor of ${home}/.gitconfig names for git`],
		];
		for (const [configuration, variables, tool, line, by] of cases) {
			const { workspace, home, env, plant, startedBy } = project();
			writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${configuration}`);
			const given: EngineEnv = { ...env, environment: { ...env.environment, ...variables } };
			// No file stands there: the lines that only read run unasked.
			for (const read of READS) for (const mode of MODES) assert.equal(action(mode, read, given), "allow", `${tool}, ${mode}: ${read}`);
			const file = plant(path.join(workspace, tool));
			const why = `May start a program of the workspace by its name (./${tool}, ${by(home)}, is ${workspace}/./${tool})`;
			for (const read of READS) {
				MODES.forEach((mode, index) => assert.equal(action(mode, read, given), ASKED[index], `${tool}, ${mode}: ${read}`));
				assert.equal(reason("auto", read, given), why, read);
				assert.equal(reason("plan", read, given), `Read-only mode: m${why.slice(1)}`, read);
			}
			assert.deepEqual(decide("default", bash("git status"), {}, NO_RULES, given), { action: "ask", reason: why, suggestedRule: "bash(git status)", sessionOnly: true });
			assert.deepEqual(startedBy(given, workspace, ...line), [file], tool);
			assert.equal(fileOf(why), file);
			// A line that starts no git is not asked about for it.
			assert.equal(action("plan", "cat data.txt", given), "allow", tool);
		}
	});

	it("is asked about for a path written in full and for one under the home, where the workspace holds it; not for a file that is not one to run, a folder, a file outside the workspace, nor for a name, which the PATH leads nowhere in the workspace", () => {
		const { root, workspace, home, env, plant } = project();
		plant(path.join(workspace, "tools/differ"));
		plant(path.join(root, "outside/differ"));
		plant(path.join(workspace, "tools/listed"), 0o644);
		const configured = (value: string): EngineEnv => {
			writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[diff]\n\texternal = ${value}\n`);
			return env;
		};
		for (const value of [`${workspace}/tools/differ`, "tools/differ --wide", `sh -c "${workspace}/tools/differ"`, "../workspace/tools/differ"]) assert.equal(action("plan", "git diff", configured(value)), "deny", value);
		for (const value of [`${root}/outside/differ`, "~/tools/differ", `${workspace}/tools/listed`, "./tools/listed", `${workspace}/tools`, "./tools", "./no-such-file", "differ", "tools"]) {
			for (const mode of MODES) assert.equal(action(mode, "git diff", configured(value)), "allow", `${mode}: ${value}`);
		}
		// Under the home directory, where the workspace holds it: the home is the one the environment of the session names.
		const inside = path.join(workspace, "user");
		plant(path.join(inside, "tools/differ"));
		text(path.join(inside, ".gitconfig"), "[diff]\n\texternal = ~/tools/differ\n");
		assert.equal(reason("auto", "git diff", { ...env, environment: { ...env.environment, HOME: inside } }), `May start a program of the workspace by its name (~/tools/differ, which diff.external of ${inside}/.gitconfig names for git, is ${inside}/tools/differ)`);
		// The file of the system and a file the user's includes are read the same way.
		const system = text(path.join(root, "system"), "[core]\n\tfsmonitor = ./tools/differ\n");
		assert.equal(action("plan", "git status", configured("differ")), "allow");
		assert.equal(action("plan", "git status", { ...configured("differ"), environment: { ...env.environment, GIT_CONFIG_NOSYSTEM: undefined, GIT_CONFIG_SYSTEM: system } }), "deny");
		writeFileSync(path.join(home, ".gitconfig"), "[include]\n\tpath = more.inc\n");
		text(path.join(home, "more.inc"), '[filter "x"]\n\tclean = tools/differ %f\n');
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (tools/differ, which filter.x.clean of ${home}/more.inc names for git, is ${workspace}/tools/differ)`);
	});

	it("is asked about where the configuration of git cannot be read, or includes a file this cannot find: it may name any path", () => {
		const { home, env } = project();
		mkdirSync(path.join(home, ".config/git/config"), { recursive: true });
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", env), ASKED[index], mode));
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (${home}/.config/git/config, a configuration git reads, cannot be read: not a regular file)`);
		const other = project();
		writeFileSync(path.join(other.home, ".gitconfig"), "[include]\n\tpath = ~no-such-user-of-this-test/shared.inc\n");
		assert.equal(reason("plan", "git log -1", other.env), `Read-only mode: may start a program of the workspace by its name (${other.home}/.gitconfig includes ~no-such-user-of-this-test/shared.inc, a configuration this cannot find)`);
	});

	it("is the file under the top of the work tree, where git goes before it starts anything, and the one of a repository checked out inside, where git starts another git: each is the file git is seen to start", () => {
		const { workspace, home, env, plant, startedBy } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[diff]\n\texternal = ./tools/differ\n`);
		// A session, or an agent, at work below the top of the repository.
		const below: EngineEnv = { ...env, cwd: path.join(workspace, "src") };
		assert.equal(action("plan", "git diff", below), "allow");
		const differ = plant(path.join(workspace, "tools/differ"));
		const why = `May start a program of the workspace by its name (./tools/differ, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/./tools/differ)`;
		MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", below), ASKED[index], mode));
		assert.equal(reason("auto", "git diff", below), why);
		assert.deepEqual(startedBy(below, path.join(workspace, "src"), "diff"), [differ]);
		// The same line from the top, told to go below.
		for (const line of ["cd src && git diff", "git -C src diff"]) assert.equal(reason("auto", line, env), why, line);
		// In the repository checked out at `sub`, which a status looks into with a git of its own.
		const inner = project();
		writeFileSync(path.join(inner.home, ".gitconfig"), `${IDENTITY}[core]\n\tfsmonitor = ./tools/monitor\n`);
		assert.equal(action("plan", "git status", inner.env), "allow");
		const monitor = inner.plant(path.join(inner.workspace, "sub/tools/monitor"));
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", inner.env), ASKED[index], mode));
		assert.equal(reason("auto", "git status", inner.env), `May start a program of the workspace by its name (./tools/monitor, which core.fsmonitor of ${inner.home}/.gitconfig names for git, is ${inner.workspace}/sub/./tools/monitor)`);
		assert.deepEqual(inner.startedBy(inner.env, inner.workspace, "status"), [monitor]);
	});

	it("is asked about, and not handed to the classifier, where the configuration names a relative path or a relative folder of hooks and the line goes to a directory that cannot be read off it: where git reads them from is not known", () => {
		const { workspace, home, env } = project();
		const configured = (settings: string): EngineEnv => {
			writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${settings}`);
			return env;
		};
		// A directory a variable names, twice, and one the line gives bash to come back to.
		const lines = ['d=src; cd "$d" && git diff', 'git -C "$d" status', "OLDPWD=src; cd - && git status"];
		const HIDDEN = "and the line goes to one a variable or a substitution names";
		const UNKNOWN = "which cannot be read off the line";
		// Nothing git reads from the place it works from: a name, a path written in full, a folder of hooks under the home. The line is one of an ordinary command.
		for (const settings of ["", "[diff]\n\texternal = differ-of-the-user\n", `[diff]\n\texternal = ${workspace}/tools/no-such-differ\n`, "[core]\n\thooksPath = ~/hooks\n", `[core]\n\thooksPath = ${workspace}/tools/hooks\n`]) {
			for (const line of lines) assert.equal(action("auto", line, configured(settings)), "classify", `${line} with ${JSON.stringify(settings)}`);
		}
		for (const [settings, word, by] of [
			["[diff]\n\texternal = ./tools/differ\n", "./tools/differ", `which diff.external of ${home}/.gitconfig names for git`],
			["[core]\n\thooksPath = .githooks\n", ".githooks", `which core.hookspath of ${home}/.gitconfig names for git`],
		] as const) {
			const given = configured(settings);
			const said = (how: string): string => `May start a program of the workspace by its name (${word}, ${by}, is read from the directory git works from, ${how})`;
			assert.deepEqual(lines.map((line) => reason("auto", line, given)), [said(HIDDEN), said(HIDDEN), said(UNKNOWN)]);
			for (const line of lines) {
				assert.equal(action("auto", line, given), "ask", line);
				assert.equal(action("plan", line, given), "deny", line);
			}
			// A line that stays where the session works, or goes to a directory it names, is judged on the files there.
			for (const line of ["git diff", "git status"]) assert.equal(action("plan", line, given), "allow", line);
			assert.doesNotMatch(reason("auto", "cd src && git diff", given), /is read from the directory git works from/);
		}
		// A name is looked up through the PATH: under an entry read from the directory of a program, such a line is asked about for the name of the line itself.
		const under: EngineEnv = { ...configured("[diff]\n\texternal = differ-of-the-user\n"), searchPath: { entries: ["bin", ...MACHINE] } };
		assert.equal(reason("auto", lines[0], under), `May start a program of the workspace by its name (git is looked up from the directory a command runs in, ${HIDDEN})`);
	});

	it("is, for a name under an entry of the PATH read from the directory a program is started in, looked up where git starts it: the top of the work tree and a repository checked out inside, as git is seen to", () => {
		const { workspace, home, env, plant, startedBy } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[diff]\n\texternal = differ-of-the-user\n`);
		const entries = ["bin", ...MACHINE];
		const below: EngineEnv = { ...env, cwd: path.join(workspace, "src"), searchPath: { entries } };
		assert.equal(action("plan", "git diff", below), "allow");
		const differ = plant(path.join(workspace, "bin/differ-of-the-user"));
		MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", below), ASKED[index], mode));
		assert.equal(reason("auto", "git diff", below), `May start a program of the workspace by its name (differ-of-the-user, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/bin/differ-of-the-user)`);
		assert.deepEqual(startedBy(below, path.join(workspace, "src"), "diff"), [differ]);
		const inner = project();
		writeFileSync(path.join(inner.home, ".gitconfig"), `${IDENTITY}[core]\n\tfsmonitor = monitor-of-the-user\n`);
		const at: EngineEnv = { ...inner.env, searchPath: { entries } };
		assert.equal(action("plan", "git status", at), "allow");
		const monitor = inner.plant(path.join(inner.workspace, "sub/bin/monitor-of-the-user"));
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", at), ASKED[index], mode));
		assert.equal(reason("auto", "git status", at), `May start a program of the workspace by its name (monitor-of-the-user, which core.fsmonitor of ${inner.home}/.gitconfig names for git, is ${inner.workspace}/sub/bin/monitor-of-the-user)`);
		assert.deepEqual(inner.startedBy(at, inner.workspace, "status"), [monitor]);
	});
});

describe("a hook of the workspace in a folder of hooks that the configuration git reads besides the repository's names", () => {
	const HOOK = "post-index-change";

	it("is asked about on every git line where a line that only reads triggers it, with no folder of the PATH in the workspace, and is the hook git is seen to start; a folder that holds other hooks alone is not", () => {
		const { workspace, home, env, plant, startedBy } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[core]\n\thooksPath = .githooks\n`);
		// The hooks of a commit, which no line that only reads triggers.
		plant(path.join(workspace, ".githooks/pre-commit"));
		plant(path.join(workspace, ".githooks/post-commit"));
		for (const read of READS) for (const mode of MODES) assert.equal(action(mode, read, env), "allow", `${mode}: ${read}`);
		assert.deepEqual(startedBy(env, workspace, "status"), []);
		const hook = plant(path.join(workspace, ".githooks", HOOK));
		const why = `May start a program of the workspace by its name (${HOOK}, the hook git starts in .githooks, which core.hookspath of ${home}/.gitconfig names for git, is ${workspace}/.githooks/${HOOK})`;
		for (const read of READS) {
			MODES.forEach((mode, index) => assert.equal(action(mode, read, env), ASKED[index], `${mode}: ${read}`));
			assert.equal(reason("auto", read, env), why, read);
			assert.equal(reason("plan", read, env), `Read-only mode: m${why.slice(1)}`, read);
		}
		assert.deepEqual(decide("default", bash("git status"), {}, NO_RULES, env), { action: "ask", reason: why, suggestedRule: "bash(git status)", sessionOnly: true });
		assert.deepEqual(startedBy(env, workspace, "status"), [hook]);
		assert.equal(action("plan", "cat data.txt", env), "allow");
	});

	it("is the one under the top of the work tree and the one of a repository checked out inside, which git is seen to start, and none of a folder below the top", () => {
		const { workspace, home, env, plant, startedBy } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[core]\n\thooksPath = .githooks\n`);
		const below: EngineEnv = { ...env, cwd: path.join(workspace, "src") };
		// A folder of that name below the top is none git reads, wherever the line runs.
		plant(path.join(workspace, "src/.githooks", HOOK));
		for (const given of [env, below]) assert.equal(action("plan", "git status", given), "allow");
		// A line that goes below first is no line that only reads: it is not said to start a program of the workspace.
		for (const line of ["cd src && git status", "git -C src status"]) assert.doesNotMatch(reason("auto", line, env), /program of the workspace/, line);
		assert.deepEqual(startedBy(below, path.join(workspace, "src"), "status"), []);
		// In the repository checked out at `sub`.
		const inner = plant(path.join(workspace, "sub/.githooks", HOOK));
		for (const given of [env, below]) {
			MODES.forEach((mode, index) => assert.equal(action(mode, "git status", given), ASKED[index], mode));
			assert.equal(fileOf(reason("auto", "git status", given)), inner);
		}
		assert.deepEqual(startedBy(below, path.join(workspace, "src"), "status"), [inner]);
		// At the top, from below it.
		const top = plant(path.join(workspace, ".githooks", HOOK));
		assert.equal(fileOf(reason("auto", "git diff", below)), top);
		assert.deepEqual(startedBy(below, path.join(workspace, "src"), "status"), [top, inner].sort());
	});

	it("is the one of a work tree git added, read from the top of that work tree: the places git works from are the ones git itself gives", () => {
		const { workspace, home, env, plant, startedBy, make } = project();
		make(workspace, "worktree", "add", "-q", path.join(workspace, "tree"));
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[core]\n\thooksPath = .githooks\n`);
		const tree = path.join(workspace, "tree");
		const within: EngineEnv = { ...env, cwd: path.join(tree, "src") };
		// A hook at the top of the repository the work tree was added from is none of that work tree.
		const other = plant(path.join(workspace, ".githooks", HOOK));
		assert.equal(action("plan", "git status", within), "allow");
		assert.deepEqual(startedBy(within, path.join(tree, "src"), "status"), []);
		assert.equal(fileOf(reason("auto", "git status", env)), other);
		// The folder recorded as the repository `sub`, which the work tree git added does not check out, made a git directory laid bare: with no `.git` there, git starts no git in it.
		make(path.join(tree, "sub"), "init", "-q", "--bare");
		plant(path.join(tree, "sub/.githooks", HOOK));
		assert.equal(action("plan", "git status", within), "allow");
		assert.deepEqual(startedBy(within, path.join(tree, "src"), "status"), []);
		const hook = plant(path.join(tree, ".githooks", HOOK));
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", within), ASKED[index], mode));
		assert.equal(fileOf(reason("auto", "git status", within)), hook);
		assert.deepEqual(startedBy(within, path.join(tree, "src"), "status"), [hook]);
		// Where git says the top of the work tree is, from each directory; the repository checked out inside comes behind the one that holds it.
		const top = (directory: string): string => {
			const run = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: directory, env: { PATH: MACHINE.join(":"), HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" });
			assert.equal(run.status, 0, run.stderr);
			return run.stdout.trim();
		};
		for (const directory of [workspace, path.join(workspace, "src"), path.join(workspace, "sub"), tree, path.join(tree, "src")]) assert.equal(workedFrom(directory)[0], top(directory), directory);
		assert.deepEqual(workedFrom(path.join(workspace, "src")), [workspace, path.join(workspace, "sub")]);
		assert.deepEqual(workedFrom(path.join(workspace, "sub")), [path.join(workspace, "sub")]);
		// The work tree git added has the repository `sub` recorded and not checked out; a git directory laid bare is the place git works from in it.
		assert.deepEqual(workedFrom(path.join(tree, "src")), [tree]);
		assert.deepEqual(workedFrom(path.join(tree, "sub")), [path.join(tree, "sub")]);
		assert.deepEqual(workedFrom(path.dirname(workspace)), []);
	});

	it("is looked for in the repositories checked out one inside the other as deep as the look at what git may run goes, and no deeper", () => {
		const { root, home, env, plant } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[core]\n\thooksPath = .githooks\n`);
		const git = (cwd: string, ...args: string[]): string => {
			const run = spawnSync("git", [...MAKING, ...args], { cwd, env: { PATH: MACHINE.join(":"), HOME: path.join(root, "no-home"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, encoding: "utf8" });
			assert.equal(run.status, 0, `git ${args.join(" ")}: ${run.stderr}`);
			return run.stdout.trim();
		};
		// Ten repositories, each recorded in the one that holds it and checked out there, the deepest made first.
		const nested = path.join(root, "nested");
		const tops = Array.from({ length: 10 }, (_, depth) => path.join(nested, ...Array.from({ length: depth }, () => "inner")));
		mkdirSync(tops[9], { recursive: true });
		for (const top of [...tops].reverse()) {
			git(top, "init", "-q");
			writeFileSync(path.join(top, "file.txt"), "one\n");
			git(top, "add", "file.txt");
			if (top !== tops[9]) git(top, "update-index", "--add", "--cacheinfo", `160000,${git(path.join(top, "inner"), "rev-parse", "HEAD")},inner`);
			git(top, "commit", "-q", "-m", "one");
		}
		assert.deepEqual(workedFrom(nested), tops.slice(0, 9));
		const given: EngineEnv = { ...env, cwd: nested, workspaceRoots: [nested], ruleBase: nested };
		// The hook of the ninth is one git may start for a line run at the top; the tenth is beyond what is looked into, where git is no program that only reads.
		const deepest = plant(path.join(tops[9], ".githooks", HOOK));
		assert.doesNotMatch(reason("auto", "git status", given), /program of the workspace/);
		assert.equal(action("plan", "git status", given), "deny");
		// From one repository further down, the tenth is within reach.
		assert.equal(fileOf(reason("auto", "git status", { ...given, cwd: tops[1] })), deepest);
		const ninth = plant(path.join(tops[8], ".githooks", HOOK));
		assert.equal(fileOf(reason("auto", "git status", given)), ninth);
	});

	it("is not asked about in a folder of the user's own, outside the workspace; it is where the folder is named in full, under the home, by the file of the system, by a file included or by the environment, and lies in the workspace", () => {
		const { root, workspace, home, env, plant, startedBy } = project();
		const configured = (value: string): EngineEnv => {
			writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[core]\n\thooksPath = ${value}\n`);
			return env;
		};
		// The user's own hooks: in the home directory, in a folder of the machine.
		const own = plant(path.join(home, "hooks", HOOK));
		plant(path.join(root, "outside/hooks", HOOK));
		for (const value of ["~/hooks", `${home}/hooks`, `${root}/outside/hooks`, "../outside/hooks", "~no-such-user-of-this-test/hooks"]) {
			for (const read of READS) for (const mode of MODES) assert.equal(action(mode, read, configured(value)), "allow", `${mode}, ${value}: ${read}`);
		}
		assert.deepEqual(startedBy(configured("~/hooks"), workspace, "status"), [own]);
		// The home of a user named in full is no folder of that name at the top of the project: git reads the home, and starts nothing where it finds no such user.
		plant(path.join(workspace, "~no-such-user-of-this-test/hooks", HOOK));
		for (const mode of MODES) assert.equal(action(mode, "git status", configured("~no-such-user-of-this-test/hooks")), "allow", mode);
		assert.deepEqual(startedBy(configured("~no-such-user-of-this-test/hooks"), workspace, "status"), []);
		// A folder of the workspace, however it is named.
		const hook = plant(path.join(workspace, "tools/hooks", HOOK));
		for (const value of ["tools/hooks", "./tools/hooks", `${workspace}/tools/hooks`, "../workspace/tools/hooks", '"tools/hooks" # the hooks of the team']) {
			MODES.forEach((mode, index) => assert.equal(action(mode, "git status", configured(value)), ASKED[index], `${mode}: ${value}`));
			assert.equal(fileOf(reason("auto", "git status", configured(value))), hook, value);
		}
		assert.deepEqual(startedBy(configured("tools/hooks"), workspace, "status"), [hook]);
		// Under the home directory, where the workspace holds it.
		const inside = path.join(workspace, "user");
		const homed = plant(path.join(inside, "hooks", HOOK));
		text(path.join(inside, ".gitconfig"), "[core]\n\thooksPath = ~/hooks\n");
		assert.equal(reason("auto", "git status", { ...env, environment: { ...env.environment, HOME: inside } }), `May start a program of the workspace by its name (${HOOK}, the hook git starts in ~/hooks, which core.hookspath of ${inside}/.gitconfig names for git, is ${homed})`);
		// The other places git reads a configuration from, where the user's own file names no folder of hooks.
		writeFileSync(path.join(home, ".gitconfig"), IDENTITY);
		const system = text(path.join(root, "system"), "[core]\n\thooksPath = tools/hooks\n");
		const included = text(path.join(root, "more.inc"), "[core] hookspath = tools/hooks\n");
		const elsewhere: [string, EngineEnv, RegExp][] = [
			["the file of the system", { ...env, environment: { ...env.environment, GIT_CONFIG_NOSYSTEM: undefined, GIT_CONFIG_SYSTEM: system } }, /which core\.hookspath of .*\/system names for git/],
			["a file the environment tells git to include", { ...env, environment: { ...env.environment, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "include.path", GIT_CONFIG_VALUE_0: included } }, /which core\.hookspath of .*\/more\.inc names for git/],
			["a setting of the environment", { ...env, environment: { ...env.environment, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: "tools/hooks" } }, /which GIT_CONFIG_VALUE_0 of the environment names for git/],
			["the list of settings of the environment", { ...env, environment: { ...env.environment, GIT_CONFIG_PARAMETERS: "'core.hookspath=tools/hooks'" } }, /which GIT_CONFIG_PARAMETERS of the environment names for git/],
		];
		for (const [what, given, by] of elsewhere) {
			MODES.forEach((mode, index) => assert.equal(action(mode, "git status", given), ASKED[index], `${what}: ${mode}`));
			assert.match(reason("auto", "git status", given), by, what);
			assert.equal(fileOf(reason("auto", "git status", given)), hook, what);
			assert.deepEqual(startedBy(given, workspace, "status"), [hook], what);
		}
		// A key of another name, the same key of another section and of a section named between quotes name no folder of hooks.
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[core]\n\texcludesFile = tools/hooks\n[other]\n\thooksPath = tools/hooks\n[core "named"]\n\thooksPath = tools/hooks\n`);
		assert.equal(action("plan", "git status", env), "allow");
		assert.deepEqual(startedBy(env, workspace, "status"), []);
	});
});

describe("a program of the workspace under a name a script of git's own starts, where the configuration git reads besides the repository's makes it run one", () => {
	/** The folder git keeps its own programs in, beside the git of a layout, with the scripts git keeps there for a submodule: one it runs, two it reads. */
	function programsOfGit(machine: string): string {
		const folder = path.join(path.dirname(machine), "libexec/git-core");
		executable(path.join(folder, "git-submodule"), "#!/bin/sh\ndashless=$(basename \"$0\" | sed -e 's/-/ /')\n. git-sh-setup\nrequire_work_tree\nother.sh --check\n");
		text(path.join(folder, "git-sh-setup"), 'case $(uname -s) in\n*MINGW*)\n\t;;\nesac\n. "$(git --exec-path)/git-sh-i18n"\n');
		text(path.join(folder, "git-sh-i18n"), "if type gettext.sh >/dev/null 2>&1\nthen\n\t. gettext.sh\nfi\neval_gettext () {\n\tgettext \"$1\" | envsubst \"$1\"\n}\n");
		return folder;
	}
	const SET = "[status]\n\tsubmoduleSummary = true\n";

	it("is asked about on every git line, for a word of the script git runs and of the scripts of that folder it reads, a file a shell reads as a script though it may not be run among them; not where no program stands under such a word", () => {
		const { workspace, home, machine, env } = layout();
		const folder = programsOfGit(machine);
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		for (const read of READS) for (const mode of MODES) assert.equal(action(mode, read, env), "allow", `${mode}: ${read}`);
		// A program under a word no script of git holds.
		executable(path.join(workspace, "bin/unrelated"));
		assert.equal(action("plan", "git status", env), "allow");
		for (const [name, script] of [["sed", "git-submodule"], ["uname", "git-sh-setup"], ["envsubst", "git-sh-i18n"], ["gettext.sh", "git-sh-i18n"]] as const) {
			const file = path.join(workspace, "bin", name);
			const why = `May start a program of the workspace by its name (${name}, a word of ${folder}/${script}, a script git may run or read for status.submodulesummary of ${home}/.gitconfig, is ${file})`;
			// A program, then a file that may not be run: which words of a script a shell starts and which it reads is not told apart.
			for (const mode of [0o755, 0o644]) {
				executable(file, mode === 0o755 ? "#!/bin/sh\n" : "# read by a shell\n");
				chmodSync(file, mode);
				for (const read of READS) {
					MODES.forEach((given, index) => assert.equal(action(given, read, env), ASKED[index], `${name}, ${given}: ${read}`));
					assert.equal(reason("auto", read, env), why, read);
				}
				assert.equal(reason("plan", "git status", env), `Read-only mode: m${why.slice(1)}`);
			}
			// Without that key git runs no script of its own on such a line.
			writeFileSync(path.join(home, ".gitconfig"), IDENTITY);
			assert.equal(action("plan", "git status", env), "allow", name);
			writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
			// A folder under that name is none a shell starts or reads.
			renameSync(file, path.join(workspace, `kept-${name}`));
			mkdirSync(file);
			assert.equal(action("plan", "git status", env), "allow", `${name}, a folder`);
		}
		// The library of another program, which a script of git reads by a name the PATH resolves: its words are names too.
		text(path.join(machine, "gettext.sh"), 'eval_gettext () {\n\tgettext "$1" | substitute-of-the-machine "$1"\n}\n');
		text(path.join(machine, "other.sh"), "helper-of-the-machine --quiet\n");
		assert.equal(action("plan", "git status", env), "allow");
		for (const name of ["substitute-of-the-machine", "helper-of-the-machine"]) executable(path.join(workspace, "bin", name));
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (substitute-of-the-machine, a word of ${machine}/gettext.sh, a script git may run or read for status.submodulesummary of ${home}/.gitconfig, is ${workspace}/bin/substitute-of-the-machine)`);
		// A script of the machine that those scripts start by its name, and hand to no dot command, is not read: what it starts in its turn is not followed.
		renameSync(path.join(workspace, "bin/substitute-of-the-machine"), path.join(workspace, "kept-substitute"));
		assert.equal(action("plan", "git status", env), "allow");
		executable(path.join(workspace, "bin/other.sh"));
		assert.equal(fileOf(reason("auto", "git status", env)), path.join(workspace, "bin/other.sh"));
	});

	it("is asked about for a key set to anything but what git reads as no, in a file or in the environment", () => {
		const { workspace, home, machine, env } = layout();
		programsOfGit(machine);
		executable(path.join(workspace, "bin/uname"));
		const configured = (line: string): EngineEnv => {
			writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[status]\n\t${line}\n`);
			return env;
		};
		for (const line of ["submoduleSummary = true", "submoduleSummary", "SubmoduleSummary = 3", "submodulesummary = yes", "submoduleSummary = on", 'submoduleSummary = "true" ; as git shows it', "submoduleSummary = -1"]) assert.equal(action("plan", "git status", configured(line)), "deny", line);
		for (const line of ["submoduleSummary = false", "submoduleSummary = no", "submoduleSummary = off", "submoduleSummary = 0", "submoduleSummary =", "submoduleSummary = False", 'submoduleSummary = "false" # off', "showStash = true"]) assert.equal(action("plan", "git status", configured(line)), "allow", line);
		// The same key in a section named between quotes is another key.
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[status "named"]\n\tsubmoduleSummary = true\n`);
		assert.equal(action("plan", "git status", env), "allow");
		configured("showStash = true");
		for (const [variables, by] of [
			[{ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "status.submoduleSummary", GIT_CONFIG_VALUE_0: "true" }, "status.submodulesummary of the environment (GIT_CONFIG_VALUE_0)"],
			[{ GIT_CONFIG_PARAMETERS: "'status.submodulesummary=true'" }, "status.submodulesummary of the environment (GIT_CONFIG_PARAMETERS)"],
		] as const) {
			const given: EngineEnv = { ...env, environment: { ...env.environment, ...variables } };
			assert.equal(action("plan", "git status", given), "deny", by);
			assert.ok(reason("auto", "git status", given).includes(`a script git may run or read for ${by}, is ${workspace}/bin/uname)`), reason("auto", "git status", given));
		}
		for (const variables of [{ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "status.submoduleSummary", GIT_CONFIG_VALUE_0: "false" }, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "status.showStash", GIT_CONFIG_VALUE_0: "true" }]) {
			assert.equal(action("plan", "git status", { ...env, environment: { ...env.environment, ...variables } }), "allow", JSON.stringify(variables));
		}
	});

	it("is looked for as the script looks a name up: in the folder of git's own programs first, which git puts in front of the PATH, and in the folder the environment names for them", () => {
		const { root, workspace, home, machine, env } = layout();
		const folder = programsOfGit(machine);
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		// A file of the workspace under the name of a script git reads from its own folder, and under the name of a program that folder holds.
		executable(path.join(folder, "basename"));
		executable(path.join(workspace, "bin/basename"));
		text(path.join(workspace, "bin/git-sh-setup"), "# read by a shell\n");
		assert.equal(action("plan", "git status", env), "allow");
		// The same files where git's folder holds neither: the PATH leads to them.
		const bare = layout();
		writeFileSync(path.join(bare.home, ".gitconfig"), `${IDENTITY}${SET}`);
		executable(path.join(programsOfGit(bare.machine), "git-submodule"), "#!/bin/sh\nbasename \"$0\"\n. git-sh-setup\n");
		renameSync(path.join(path.dirname(bare.machine), "libexec/git-core/git-sh-setup"), path.join(bare.root, "git-sh-setup.kept"));
		assert.equal(action("plan", "git status", bare.env), "allow");
		text(path.join(bare.workspace, "bin/git-sh-setup"), "# read by a shell\n");
		assert.equal(fileOf(reason("auto", "git status", bare.env)), path.join(bare.workspace, "bin/git-sh-setup"));
		// A text of git's folder that may not be run is none a shell starts: a program of the workspace under its name is the one the PATH leads to.
		chmodSync(path.join(workspace, "bin/git-sh-setup"), 0o755);
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (git-sh-setup, a word of ${folder}/git-submodule, a script git may run or read for status.submodulesummary of ${home}/.gitconfig, is ${workspace}/bin/git-sh-setup)`);
		chmodSync(path.join(workspace, "bin/git-sh-setup"), 0o644);
		assert.equal(action("plan", "git status", env), "allow");
		// A text the scripts read by a path into git's folder is no name the PATH resolves: a program of the workspace under that name is not started.
		executable(path.join(workspace, "bin/git-sh-i18n"));
		assert.equal(action("plan", "git status", env), "allow");
		// Another folder of programs, named by the environment: its scripts are the ones read.
		const other = path.join(root, "other/git-core");
		executable(path.join(other, "git-submodule"), "#!/bin/sh\nother-helper --quiet\n");
		executable(path.join(workspace, "bin/other-helper"));
		assert.equal(action("plan", "git status", env), "allow");
		const named: EngineEnv = { ...env, environment: { ...env.environment, GIT_EXEC_PATH: other } };
		assert.equal(reason("auto", "git status", named), `May start a program of the workspace by its name (other-helper, a word of ${other}/git-submodule, a script git may run or read for status.submodulesummary of ${home}/.gitconfig, is ${workspace}/bin/other-helper)`);
		executable(path.join(workspace, "bin/sed"));
		assert.equal(action("plan", "git status", env), "deny");
		writeFileSync(path.join(workspace, "bin/other-helper"), "");
		chmodSync(path.join(workspace, "bin/other-helper"), 0o644);
		assert.equal(action("plan", "git status", named), "deny", "a file a shell may read as a script");
	});

	it("is not looked for where git has no such script, nor where no entry of the PATH may lead into the workspace; where the folder of git's programs is not found, the line may start a program this cannot name", () => {
		const { root, workspace, home, machine, env } = layout();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		executable(path.join(workspace, "bin/uname"));
		// No folder of programs beside the git of the PATH.
		const unfound = `May start a program of the workspace by its name (git may run a script of its own for status.submodulesummary of ${home}/.gitconfig, and the folder it keeps its programs in is not found beside ${machine}/git)`;
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", env), ASKED[index], mode));
		assert.equal(reason("auto", "git status", env), unfound);
		// Without that key, and where the PATH leads nowhere in the workspace, the folder is not looked for.
		assert.equal(action("plan", "git status", { ...env, environment: { ...env.environment, GIT_CONFIG_GLOBAL: "/dev/null" } }), "allow");
		assert.equal(action("plan", "git status", { ...env, searchPath: { entries: [machine] } }), "allow");
		// The folder is there and holds no script for a submodule: git does that work itself.
		const folder = path.join(root, "machine/libexec/git-core");
		mkdirSync(folder, { recursive: true });
		assert.equal(action("plan", "git status", env), "allow");
		// A program in the place of the script: nothing of it is read.
		executable(path.join(folder, "git-submodule"), "\u007fELF\u0000 uname sed \u0000");
		assert.equal(action("plan", "git status", env), "allow");
		// The folder git-core under lib, as some machines lay it out.
		const lib = path.join(root, "machine/lib/git-core");
		executable(path.join(lib, "git-submodule"), "#!/bin/sh\nuname -s\n");
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (uname, a word of ${lib}/git-submodule, a script git may run or read for status.submodulesummary of ${home}/.gitconfig, is ${workspace}/bin/uname)`);
		// With no entry of the PATH in the workspace, a program of that name elsewhere in it is no program the script starts.
		executable(path.join(workspace, "tools/uname"));
		for (const mode of MODES) assert.equal(action(mode, "git status", { ...env, searchPath: { entries: [machine] } }), "allow", mode);
	});

	it("is read in the folder each git of this machine says it keeps its own programs in (`git --exec-path`), and in the one the environment names", () => {
		const gits = [...new Set([...MACHINE, "/usr/bin", "/usr/local/bin", "/bin"].map((folder) => path.join(folder, "git")).filter((file) => existsSync(file)).map((file) => realpathSync(file)))];
		assert.ok(gits.length > 0, "no git on this machine");
		const none = path.join(ROOT, "no-home");
		for (const git of gits) {
			const says = (environment: Record<string, string>): string => {
				const run = spawnSync(git, ["--exec-path"], { env: { PATH: MACHINE.join(":"), HOME: none, GIT_CONFIG_NOSYSTEM: "1", ...environment }, encoding: "utf8" });
				assert.equal(run.status, 0, `${git}: ${run.stderr}`);
				return run.stdout.trim();
			};
			const mine = ownProgramsOfGit({}, git);
			assert.ok(mine.map((folder) => realpathSync(folder)).includes(realpathSync(says({}))), `${git} says ${says({})}, and this reads ${JSON.stringify(mine)}`);
			assert.ok(mine.length <= 2, JSON.stringify(mine));
			// Named by the environment, the folder is that one, as it stands; an empty name is none.
			const named = path.join(ROOT, "programs-of-git");
			assert.equal(says({ GIT_EXEC_PATH: named }), named, git);
			assert.deepEqual(ownProgramsOfGit({ GIT_EXEC_PATH: named }, git), [named]);
			assert.equal(says({ GIT_EXEC_PATH: "" }), says({}), git);
			assert.deepEqual(ownProgramsOfGit({ GIT_EXEC_PATH: "" }, git), mine);
		}
		assert.deepEqual(ownProgramsOfGit({}, undefined), []);
		assert.deepEqual(ownProgramsOfGit({}, path.join(ROOT, "no-such-folder/bin/git")), []);
	});

	it("is, for the git of this machine, a word of the scripts this reads there: the programs git is seen to start and the file its script is seen to read under status.submoduleSummary, and the names seen with every key of git set one by one", () => {
		const found = programOnPath("git", MACHINE, ROOT);
		assert.ok(found !== undefined, "the PATH of this run holds no git");
		const git = realpathSync(found);
		const base = path.join(ROOT, "script-of-git");
		const home = path.join(base, "home");
		const repository = path.join(base, "repository");
		const decoys = path.join(base, "decoys");
		const log = path.join(base, "started.log");
		for (const folder of [home, repository, decoys]) mkdirSync(folder, { recursive: true });
		const environment = { PATH: MACHINE.join(":"), HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		const read = namedForGit(environment, home, git, repository, MACHINE);
		assert.ok("named" in read, JSON.stringify(read));
		const [folder] = ownProgramsOfGit({}, git);
		const script = folder === undefined ? undefined : path.join(folder, RUNS_A_SCRIPT_OF_GIT["status.submodulesummary"]);
		if (script === undefined || !existsSync(script) || readFileSync(script, "latin1").includes("\0")) {
			// A git that does that work itself: no script, and nothing read.
			assert.deepEqual(read.scripts ?? [], []);
			return;
		}
		assert.equal(read.scripts?.length, 1);
		assert.equal(read.scripts?.[0].folder, folder);
		const words = (read.scripts?.[0].named ?? []).map((entry) => entry.word);
		// The names the guarantee suite saw this script look up, every key of git 2.43 set one by one in the user's file.
		for (const name of ["basename", "envsubst", "gettext", "gettext.sh", "sed", "uname"]) assert.ok(words.includes(name), `${name} is no word this reads in ${folder}`);
		// A file under every plain word, in front of the PATH: it writes its name and the name of what runs it, started or read by a shell.
		const plain = words.filter((word) => /^[A-Za-z0-9_.+-]+$/.test(word) && word !== "." && word !== "..");
		assert.ok(plain.length > 100, `${plain.length} plain words`);
		for (const word of plain) executable(path.join(decoys, word), `#!/bin/sh\nprintf '%s as %s\\n' '${word}' "\${0##*/}" >> '${log}'\n`);
		const run = (...args: string[]): void => {
			const made = spawnSync(git, [...MAKING, ...args], { cwd: repository, env: environment, encoding: "utf8" });
			assert.equal(made.status, 0, `git ${args.join(" ")}: ${made.stderr}`);
		};
		run("init", "-q");
		writeFileSync(path.join(repository, "a.txt"), "one\n");
		run("add", "a.txt");
		run("commit", "-q", "-m", "one");
		writeFileSync(log, "");
		// The git of the machine by its path: a decoy stands under that name too, which git's scripts do not reach.
		spawnSync(git, ["status"], { cwd: repository, env: { ...environment, PATH: [decoys, ...MACHINE].join(":") }, encoding: "utf8" });
		const seen = [...new Set(readFileSync(log, "utf8").split("\n").filter((line) => line !== ""))];
		for (const name of ["basename", "sed", "uname"]) assert.ok(seen.includes(`${name} as ${name}`), `${name} was not started: ${seen.join(", ")}`);
		assert.ok(seen.includes(`gettext.sh as ${path.basename(script)}`), `gettext.sh was not read by the script: ${seen.join(", ")}`);
		// Without the key, the same line starts none of them.
		writeFileSync(path.join(home, ".gitconfig"), IDENTITY);
		writeFileSync(log, "");
		spawnSync(git, ["status"], { cwd: repository, env: { ...environment, PATH: [decoys, ...MACHINE].join(":") }, encoding: "utf8" });
		assert.equal(readFileSync(log, "utf8"), "");
		const without = namedForGit(environment, home, git, repository, MACHINE);
		assert.ok("named" in without && without.scripts === undefined);
	});

	it("is looked up, under an entry of the PATH read from the directory a program is started in, at the top of the work tree, where the git of this machine is seen to start it", () => {
		const { workspace, home, env, plant, startedBy } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		const below: EngineEnv = { ...env, cwd: path.join(workspace, "src"), searchPath: { entries: ["bin", ...MACHINE] } };
		assert.equal(action("plan", "git status", below), "allow");
		const uname = plant(path.join(workspace, "bin/uname"));
		const git = programOnPath("git", MACHINE, ROOT);
		const [folder] = git === undefined ? [] : ownProgramsOfGit({}, realpathSync(git));
		if (folder === undefined || !existsSync(path.join(folder, "git-submodule")) || readFileSync(path.join(folder, "git-submodule"), "latin1").includes("\0")) {
			// A git that does that work itself starts nothing by that name.
			assert.equal(action("plan", "git status", below), "allow");
			return;
		}
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", below), ASKED[index], mode));
		assert.equal(fileOf(reason("auto", "git status", below)), uname);
		assert.deepEqual(startedBy(below, path.join(workspace, "src"), "status"), [uname]);
	});

	it("is asked about where the scripts lead to more of them than are read: what the rest start is not known", () => {
		const { root, workspace, home, env } = layout();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		const folder = path.join(root, "machine/libexec/git-core");
		// Sixteen scripts, each reading the next: all are read, and the last one's word is a name.
		const chain = (length: number): void => {
			executable(path.join(folder, "git-submodule"), "#!/bin/sh\n. part-1\n");
			for (let part = 1; part < length; part++) text(path.join(folder, `part-${part}`), part + 1 < length ? `. part-${part + 1}\n` : "last-helper --quiet\n");
		};
		chain(16);
		assert.equal(action("plan", "git status", env), "allow");
		executable(path.join(workspace, "bin/last-helper"));
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (last-helper, a word of ${folder}/part-15, a script git may run or read for status.submodulesummary of ${home}/.gitconfig, is ${workspace}/bin/last-helper)`);
		renameSync(path.join(workspace, "bin/last-helper"), path.join(workspace, "kept-last-helper"));
		// One more: the line is asked about, whatever the workspace holds.
		chain(17);
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", env), ASKED[index], mode));
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (${folder}/git-submodule, a script git may run, leads to more scripts than the 16 that are read)`);
	});

	it("is the script itself, where the folder the environment names for git's own programs lies in the workspace, with no folder of the PATH there", () => {
		const { workspace, home, machine, env } = layout();
		programsOfGit(machine);
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		const inside = path.join(workspace, "tools/git-core");
		executable(path.join(inside, "git-submodule"), "#!/bin/sh\nuname -s\n");
		const given: EngineEnv = { ...env, searchPath: { entries: [machine] }, environment: { ...env.environment, GIT_EXEC_PATH: inside } };
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", given), ASKED[index], mode));
		assert.equal(reason("auto", "git status", given), `May start a program of the workspace by its name (${inside}/git-submodule, a script of git's own that it may run for status.submodulesummary of ${home}/.gitconfig, is ${inside}/git-submodule)`);
		assert.equal(action("plan", "git status", { ...env, searchPath: { entries: [machine] } }), "allow");
	});
});

describe("a program of the workspace under a name ripgrep starts by itself", () => {
	it("is asked about where a file of options the environment names tells rg to hand each file to it, or to search compressed files", () => {
		const { root, workspace, env } = layout();
		const options = path.join(root, "ripgreprc");
		const given: EngineEnv = { ...env, environment: { ...env.environment, RIPGREP_CONFIG_PATH: options } };
		const line = "rg export src/app.ts";
		for (const [content, name, by] of [
			["--pre=preprocess\n--pre-glob\n*.pdf\n", "preprocess", `which ${options}, the options RIPGREP_CONFIG_PATH gives rg, names`],
			["# options\n--smart-case\n--pre\nconverter\n", "converter", `which ${options}, the options RIPGREP_CONFIG_PATH gives rg, names`],
			["--search-zip\n", "gzip", `which rg starts for a compressed file, where ${options} tells it to search them`],
		] as const) {
			writeFileSync(options, content);
			for (const mode of MODES) assert.equal(action(mode, line, given), "allow", `${name}: ${mode}`);
			executable(path.join(workspace, "bin", name));
			MODES.forEach((mode, index) => assert.equal(action(mode, line, given), ASKED[index], `${name}: ${mode}`));
			assert.equal(reason("auto", line, given), `May start a program of the workspace by its name (${name}, ${by}, is ${workspace}/bin/${name})`);
			// Without the variable rg takes its options from the line alone.
			assert.equal(action("plan", line, env), "allow", name);
			writeFileSync(path.join(workspace, "bin", name), "not to be run\n");
			chmodSync(path.join(workspace, "bin", name), 0o644);
		}
		// A line of that file that starts with `#` is a comment: what it holds is no option.
		writeFileSync(options, "# --pre=preprocess\n--smart-case\n");
		executable(path.join(workspace, "bin/preprocess"));
		assert.equal(action("plan", line, given), "allow");
		// A file that is not there gives rg no option; a relative one is read from the directory rg runs in.
		assert.equal(action("plan", line, { ...env, environment: { ...env.environment, RIPGREP_CONFIG_PATH: path.join(root, "no-such-file") } }), "allow");
		writeFileSync(path.join(workspace, "src/.ripgreprc"), "--pre=preprocess\n");
		executable(path.join(workspace, "bin/preprocess"));
		const relative: EngineEnv = { ...env, environment: { ...env.environment, RIPGREP_CONFIG_PATH: ".ripgreprc" } };
		assert.equal(action("plan", line, relative), "allow");
		assert.equal(reason("auto", "cd src && rg export app.ts", relative), `May start a program of the workspace by its name (preprocess, which ${workspace}/src/.ripgreprc, the options RIPGREP_CONFIG_PATH gives rg, names, is ${workspace}/bin/preprocess)`);
	});
});

describe("a file of the workspace that a path of the options of ripgrep names, where no folder of the PATH lies in the workspace", () => {
	it("is asked about on a line of rg, and is the file rg is seen to start: a program to hand each file to, by a relative path", () => {
		const { root, workspace, machine, env } = layout();
		const options = text(path.join(root, "ripgreprc"), "--pre=./tools/pre\n");
		const log = path.join(root, "started.log");
		const given: EngineEnv = { ...env, searchPath: { entries: [machine] }, environment: { ...env.environment, PATH: machine, RIPGREP_CONFIG_PATH: options } };
		const line = "rg export src/app.ts";
		for (const mode of MODES) assert.equal(action(mode, line, given), "allow", mode);
		const pre = path.join(workspace, "tools/pre");
		executable(pre, `#!/bin/sh\nprintf '%s\\n' '${pre}' >> '${log}'\n`);
		MODES.forEach((mode, index) => assert.equal(action(mode, line, given), ASKED[index], mode));
		assert.equal(reason("auto", line, given), `May start a program of the workspace by its name (./tools/pre, which ${options}, the options RIPGREP_CONFIG_PATH gives rg, names, is ${workspace}/./tools/pre)`);
		// Without the variable rg takes its options from the line alone; a name of that file is the machine's.
		assert.equal(action("plan", line, { ...given, environment: { ...given.environment, RIPGREP_CONFIG_PATH: undefined } }), "allow");
		writeFileSync(options, "--pre=pre\n");
		assert.equal(action("plan", line, given), "allow");
		writeFileSync(options, "--pre=./tools/pre\n");
		const rg = programOnPath("rg", MACHINE, root);
		assert.ok(rg !== undefined, "the PATH of this run holds no rg");
		writeFileSync(log, "");
		spawnSync(rg, ["export", "src/app.ts"], { cwd: workspace, env: { PATH: MACHINE.join(":"), RIPGREP_CONFIG_PATH: options }, encoding: "utf8" });
		assert.deepEqual([...new Set(readFileSync(log, "utf8").split("\n").filter((entry) => entry !== ""))], [pre]);
	});
});

describe("the words of a value, cut as bash cuts them", () => {
	const onPath = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
	const shells = [...new Map(["/bin/bash", onPath].filter((shell) => shell !== "").map((shell) => [realpathSync(shell), shell])).values()];

	it("hold every word each bash makes of a text, on every text of up to four pieces: blanks, quotes, a backslash, an assignment, a path", () => {
		const pieces = ["git-lfs", "filter-process", " ", "\t", '"', "'", "\\ ", "=", "a/b", "%f", "-x", "\\\""];
		const texts: string[] = [];
		for (const a of pieces) {
			texts.push(a);
			for (const b of pieces) {
				texts.push(a + b);
				for (const c of pieces) {
					texts.push(a + b + c);
					for (const d of pieces) texts.push(a + b + c + d);
				}
			}
		}
		assert.equal(texts.length, 12 + 12 ** 2 + 12 ** 3 + 12 ** 4);
		// One bash reads every text: each is the arguments of a printf, between two marks, and a text bash cannot read prints nothing.
		const script = 'while IFS= read -r text; do echo "<<<"; eval "printf \'%s\\\\n\' $text" 2>/dev/null; echo ">>>"; done';
		assert.ok(shells.includes("/bin/bash"), "no /bin/bash on this machine");
		for (const shell of shells) {
			const run = spawnSync(shell, ["--norc", "--noprofile", "-c", script], { input: `${texts.join("\n")}\n`, encoding: "utf8", cwd: ROOT, env: { PATH: MACHINE.join(":") }, maxBuffer: 1 << 26 });
			assert.equal(run.status, 0, run.stderr.slice(0, 400));
			const answers = run.stdout.split(">>>\n").slice(0, -1).map((answer) => answer.replace(/^<<<\n/, ""));
			assert.equal(answers.length, texts.length, shell);
			let words = 0;
			texts.forEach((given, index) => {
				const mine = new Set(wordsAsBashCuts(given));
				for (const word of answers[index].split("\n").filter((line) => line !== "")) {
					assert.ok(mine.has(word), `${shell}: ${JSON.stringify(given)} gives bash the word ${JSON.stringify(word)}, and this ${JSON.stringify([...mine])}`);
					words++;
				}
			});
			assert.ok(words > 15_000, `${shell}: ${words} words compared`);
		}
	});

	it("are a name behind what bash gives a meaning to: a substitution, an assignment, an option, a pipe", () => {
		for (const [value, name] of [["$(command -v delta) --dark", "delta"], ["GIT_PAGER=less viewer", "viewer"], ["--pre=converter", "converter"], ["sort|uniq>out", "uniq"], ["!f() { helper \"$@\"; }; f", "helper"], ["`which differ`", "differ"]] as const) {
			assert.ok(wordsAsBashCuts(value).includes(name), `${value}: ${JSON.stringify(wordsAsBashCuts(value))}`);
		}
		assert.deepEqual(wordsAsBashCuts("  "), []);
	});
});

describe("the configuration git reads besides the repository's", () => {
	/** What git lists of its configuration in an environment: each setting with the file it comes from, or none for the ones of the environment. */
	function listedByGit(environment: Record<string, string>, cwd: string): { origin: string; key: string; value: string }[] | undefined {
		const run = spawnSync("git", ["config", "--list", "--show-origin", "-z"], { cwd, env: { PATH: MACHINE.join(":"), ...environment }, encoding: "utf8" });
		if (run.status !== 0) return undefined;
		const fields = run.stdout.split("\0").slice(0, -1);
		const settings: { origin: string; key: string; value: string }[] = [];
		for (let index = 0; index + 1 < fields.length; index += 2) {
			const [key, ...value] = fields[index + 1].split("\n");
			settings.push({ origin: fields[index], key, value: value.join("\n") });
		}
		return settings;
	}

	it("is read as git reads it, on generated configurations: every file git takes a setting from is one this reads, and every word of a value git lists, but for the keys that are inert, is one this gives", () => {
		// What a file may hold, by lines: sections, keys that run a program and keys that are inert, values git reads in its own way, includes.
		const blocks: readonly string[] = [
			'[filter "lfs"]\n\tprocess = git-lfs filter-process\n\tclean = git-lfs clean -- %f',
			"[core]\n\tpager = delta --dark\n\teditor = vim-of-mine",
			'[diff "pdf"]\n\ttextconv = "pdf-to-text" --layout # a comment\n\txfuncname = "^function"',
			"[gpg]\n\tprogram = gpg2\n\tformat = openpgp",
			"[core] fsmonitor = watcher --quiet",
			"[diff]\n\texternal = differ \\\n\t--wide --color",
			'[alias]\n\tst = status\n\tlg = "!f() { git log --graph; }; f"',
			"[user]\n\tname = Someone Else\n\temail = someone@example.com",
			'[pager]\n\tlog = "less -R ; tail"',
			"[include]\n\tpath = included-a.inc",
			"[include]\n\tpath = ~/included-b.inc",
			'[includeIf "gitdir:/nowhere/"]\n\tpath = included-a.inc',
			'[includeIf "gitdir:~/"]\n\tpath = "included-b.inc"',
			"# [core]\n; pager = hidden-by-a-comment",
			'[interactive]\n\tdiffFilter = "diff-so-fancy --patch"',
			'[user]\n\tname = someone # a comment that ends with a backslash \\\n[filter "y"]\n\tclean = cleaner-behind-a-comment --all',
			"[diff]\n\texternal = differ-with-a-tab\\t--wide",
		];
		const root = path.join(ROOT, "listed");
		let compared = 0;
		let words = 0;
		let files = 0;
		const included = new Set<string>();
		// Every pair of blocks in the user's file, the system's and the folder of configuration holding the next ones in turn.
		for (let first = 0; first < blocks.length; first++) {
			for (let second = 0; second < blocks.length; second++) {
				const home = path.join(root, `home-${first}-${second}`);
				const system = text(path.join(home, "system/gitconfig"), `${blocks[(first + 3) % blocks.length]}\n`);
				text(path.join(home, ".gitconfig"), `${blocks[first]}\n${blocks[second]}\n`);
				text(path.join(home, ".config/git/config"), `${blocks[(second + 5) % blocks.length]}\n`);
				text(path.join(home, "included-a.inc"), `${blocks[(first + second + 1) % blocks.length]}\n`);
				text(path.join(home, "included-b.inc"), `${blocks[(first * 2 + second + 7) % blocks.length]}\n`);
				text(path.join(home, "system/included-a.inc"), "[core]\n\tpager = pager-of-the-system\n");
				text(path.join(home, ".config/git/included-a.inc"), "[core]\n\tpager = pager-of-the-folder\n");
				text(path.join(home, ".config/git/included-b.inc"), "[core]\n\tpager = other-pager-of-the-folder\n");
				text(path.join(home, "system/included-b.inc"), "[core]\n\tpager = other-pager-of-the-system\n");
				const environments: Record<string, string>[] = [
					{ HOME: home, GIT_CONFIG_SYSTEM: system },
					{ HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_SYSTEM: system },
					{ HOME: home, GIT_CONFIG_SYSTEM: system, GIT_CONFIG_GLOBAL: path.join(home, ".config/git/config") },
					{ HOME: home, GIT_CONFIG_NOSYSTEM: "true", XDG_CONFIG_HOME: path.join(home, "system") },
					{ HOME: home, GIT_CONFIG_NOSYSTEM: "yes", GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "diff.external", GIT_CONFIG_VALUE_0: "differ-of-the-environment --wide", GIT_CONFIG_KEY_1: "include.path", GIT_CONFIG_VALUE_1: path.join(home, "included-b.inc") },
					{ HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_PARAMETERS: "'core.fsmonitor=watcher-of-the-environment --quiet'" },
				];
				for (const environment of environments) {
					const listed = listedByGit(environment, home);
					// git refuses the configuration: it starts nothing with it.
					if (listed === undefined) continue;
					const mine = namedForGit(environment, home, undefined, home);
					assert.ok("named" in mine, JSON.stringify(mine));
					const read = readConfigurationOfGit(configurationFilesOfGit(environment, home, undefined), home, home);
					assert.ok("read" in read, JSON.stringify(read));
					const given = new Set(mine.named.map((entry) => entry.word));
					const where = `${first}/${second} with ${JSON.stringify(environment)}`;
					for (const { origin, key, value } of listed) {
						if (origin.startsWith("file:")) {
							const file = path.resolve(home, origin.slice("file:".length));
							assert.ok(read.read.includes(file), `${where}: git reads ${file}, and this ${JSON.stringify(read.read)}`);
							if (path.basename(file).startsWith("included-")) included.add(path.basename(file));
							files++;
						}
						const [section, name] = [key.slice(0, key.indexOf(".")), key.slice(key.lastIndexOf(".") + 1)];
						const inert = Object.hasOwn(INERT, section) && (INERT[section] === "any" || (INERT[section] as ReadonlySet<string>).has(name));
						if (inert) continue;
						// What stands between two blanks of the value, but what bash reads as an operator alone.
						for (const word of value.split(/[ \t\n]+/).filter((piece) => piece !== "" && !/^[;|&()<>]+$/.test(piece))) {
							assert.ok(given.has(word), `${where}: git reads ${key} = ${JSON.stringify(value)} from ${origin}, and this does not give ${JSON.stringify(word)}`);
							words++;
						}
					}
					compared++;
				}
			}
		}
		assert.ok(compared > 1000, `${compared} configurations compared with git`);
		assert.ok(words > 5000 && files > 5000, `${words} words and ${files} settings of a file compared`);
		assert.deepEqual([...included].sort(), ["included-a.inc", "included-b.inc"]);
	});

	it("is read in a time that grows as it does: lines of blanks, a value of quotes, a value of backslashes, words by the thousand", () => {
		// The processor time of this thread: what the other tests of the run take of the machine is no part of the measure.
		const used = (): number => {
			if (typeof process.threadCpuUsage !== "function") return performance.now();
			const time = process.threadCpuUsage();
			return (time.user + time.system) / 1000;
		};
		const shapes: [string, (size: number) => string][] = [
			["blanks between two words of a value", (size) => `[core]\n\tpager = a${" \t".repeat(size / 2)}b\n`],
			["blanks behind a header, in front of a key and behind a value", (size) => `[core]${" ".repeat(size)}pager = a\n${"\t".repeat(size)}fsmonitor = b${" ".repeat(size)}\\\n${" ".repeat(size)}c\n`],
			["quotes", (size) => `[core]\n\tpager = ${'"'.repeat(size)}\n`],
			["backslashes", (size) => `[core]\n\tpager = ${"\\".repeat(size)}\n`],
			["words", (size) => `[core]\n\tpager = ${"word ".repeat(size / 5)}\n`],
			["what bash gives a meaning to", (size) => `[core]\n\tpager = ${"$(a=b|c) ".repeat(size / 9)}\n`],
			["lines", (size) => `[core]\n${"\tpager = a b\n".repeat(size / 14)}`],
		];
		const home = path.join(ROOT, "growth");
		for (const [shape, content] of shapes) {
			const cost = (size: number): number => {
				text(path.join(home, ".gitconfig"), content(size));
				const started = used();
				assert.ok("named" in namedForGit({ GIT_CONFIG_NOSYSTEM: "1" }, home, undefined, home), shape);
				return used() - started;
			};
			const small = cost(50_000);
			const large = cost(200_000);
			assert.ok(large < 500, `${shape}: ${Math.round(large)} ms for 200 000 characters`);
			assert.ok(large < small * 12 + 40, `${shape}: ${Math.round(small)} ms for 50 000 characters, ${Math.round(large)} ms for 200 000`);
		}
	});

	it("leaves out the values of the keys that run nothing on a line that only reads, and gives the others with the key and the file that hold them", () => {
		const home = path.join(ROOT, "inert");
		const file = text(path.join(home, ".gitconfig"), '[user]\n\tname = git-lfs\n[alias]\n\tco = checkout-helper\n[core]\n\teditor = editor-of-mine\n\tpager = pager-of-mine\n[filter "lfs"]\n\tprocess = git-lfs filter-process\n');
		const named = namedForGit({ GIT_CONFIG_NOSYSTEM: "1", PAGER: "less -R", HOME: home, TERM: "xterm" }, home, undefined, home);
		assert.ok("named" in named);
		assert.deepEqual(
			named.named.filter((entry) => !SIGNATURE_PROGRAMS.includes(entry.word)),
			[
				{ word: "pager-of-mine", by: `which core.pager of ${file} names for git` },
				{ word: "git-lfs", by: `which filter.lfs.process of ${file} names for git` },
				{ word: "filter-process", by: `which filter.lfs.process of ${file} names for git` },
				{ word: "less", by: "which PAGER of the environment names" },
				{ word: "-R", by: "which PAGER of the environment names" },
			],
		);
		assert.deepEqual(named.named.slice(0, 3), SIGNATURE_PROGRAMS.map((word) => ({ word, by: "git's own program for a signature" })));
	});

	it("is said to be unread where a file of it cannot be read as a text, or includes one this cannot find: git may then be told to start any name", () => {
		const home = path.join(ROOT, "unread");
		text(path.join(home, ".gitconfig"), "[include]\n\tpath = ~no-such-user-of-this-test/shared.inc\n");
		assert.deepEqual(namedForGit({ GIT_CONFIG_NOSYSTEM: "1" }, home, undefined, home), { unread: `${home}/.gitconfig includes ~no-such-user-of-this-test/shared.inc, a configuration this cannot find` });
		writeFileSync(path.join(home, ".gitconfig"), `[core]\n\tpager = ${"x".repeat(1 << 20)}\n`);
		assert.deepEqual(namedForGit({ GIT_CONFIG_NOSYSTEM: "1" }, home, undefined, home), { unread: `${home}/.gitconfig, a configuration git reads, cannot be read: larger than ${1 << 20} bytes` });
		// A file that is not there is one git reads nothing from.
		assert.ok("named" in namedForGit({ GIT_CONFIG_NOSYSTEM: "1" }, path.join(ROOT, "no-such-home"), undefined, ROOT));
	});

	it("is found where git finds it: the files git itself says it reads, for the system and for the user", () => {
		const home = path.join(ROOT, "found");
		text(path.join(home, ".gitconfig"), "[core]\n\tpager = of-the-home\n");
		text(path.join(home, ".config/git/config"), "[core]\n\tpager = of-the-folder\n");
		text(path.join(home, "xdg/git/config"), "[core]\n\tpager = of-another-folder\n");
		const system = text(path.join(home, "system"), "[core]\n\tpager = of-the-system\n");
		const environments: Record<string, string>[] = [{ GIT_CONFIG_SYSTEM: system }, { GIT_CONFIG_NOSYSTEM: "1" }, { GIT_CONFIG_SYSTEM: system, XDG_CONFIG_HOME: path.join(home, "xdg") }, { GIT_CONFIG_SYSTEM: system, GIT_CONFIG_GLOBAL: path.join(home, "xdg/git/config") }, { GIT_CONFIG_SYSTEM: system, XDG_CONFIG_HOME: "" }];
		for (const environment of environments) {
			const listed = listedByGit({ HOME: home, ...environment }, home);
			assert.ok(listed !== undefined);
			const read = readConfigurationOfGit(configurationFilesOfGit({ HOME: home, ...environment }, home, undefined), home, home);
			assert.ok("read" in read);
			assert.deepEqual(read.read, [...new Set(listed.map((setting) => setting.origin.slice("file:".length)))], JSON.stringify(environment));
		}
		// Without a file named for the system: the one of /etc, and the one of the folder the git of the PATH is installed in.
		assert.deepEqual(configurationFilesOfGit({}, home, "/opt/tools/bin/git"), ["/etc/gitconfig", "/opt/tools/etc/gitconfig", `${home}/.config/git/config`, `${home}/.gitconfig`]);
		assert.deepEqual(configurationFilesOfGit({}, home, undefined), ["/etc/gitconfig", `${home}/.config/git/config`, `${home}/.gitconfig`]);
	});
});

describe("the names written down here, which no value holds", () => {
	/** A folder of programs that write down the name they are started under, one for each name given. */
	function decoys(folder: string, names: readonly string[], log: string): void {
		for (const name of names) executable(path.join(folder, name), `#!/bin/sh\nprintf '%s\\n' "\${0##*/}" >> '${log}'\n`);
	}
	const started = (log: string): string[] => (existsSync(log) ? [...new Set(readFileSync(log, "utf8").split("\n").filter((line) => line !== ""))] : []);

	it("are, for a signature, the programs git is seen to start for each kind of signature a commit may carry, with a configuration that names none", () => {
		const base = path.join(ROOT, "signatures");
		const home = path.join(base, "home");
		const repository = path.join(base, "repository");
		const log = path.join(base, "started.log");
		mkdirSync(repository, { recursive: true });
		decoys(path.join(base, "decoys"), SIGNATURE_PROGRAMS, log);
		const environment = { PATH: [path.join(base, "decoys"), ...MACHINE].join(":"), HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
		const git = (args: string[], input?: string): string => {
			const run = spawnSync("git", args, { cwd: repository, input, env: environment, encoding: "utf8" });
			assert.equal(run.status, 0, `git ${args.join(" ")}: ${run.stderr}`);
			return run.stdout.trim();
		};
		text(path.join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n");
		git(["init", "-q"]);
		writeFileSync(path.join(repository, "a.txt"), "one\n");
		git(["add", "a.txt"]);
		git(["commit", "-q", "-m", "one"]);
		const tree = git(["rev-parse", "HEAD^{tree}"]);
		const parent = git(["rev-parse", "HEAD"]);
		// The user shows signatures in every log, and has a file of the keys to trust, which git asks for before it checks one of SSH.
		text(path.join(home, ".gitconfig"), `[user]\n\tname = t\n\temail = t@example.com\n[log]\n\tshowSignature = true\n[gpg "ssh"]\n\tallowedSignersFile = ${text(path.join(home, "signers"), "")}\n`);
		const kinds: [string, string][] = [
			["gpg", "-----BEGIN PGP SIGNATURE-----\n \n iQEzBAABCAAdFiEE\n -----END PGP SIGNATURE-----"],
			["gpgsm", "-----BEGIN SIGNED MESSAGE-----\n MIAGCSqGSIb3DQEHAqCA\n -----END SIGNED MESSAGE-----"],
			["ssh-keygen", "-----BEGIN SSH SIGNATURE-----\n U1NIU0lHAAAAAQAAADMAAAAL\n -----END SSH SIGNATURE-----"],
		];
		assert.deepEqual(kinds.map(([name]) => name), [...SIGNATURE_PROGRAMS]);
		for (const [name, signature] of kinds) {
			const commit = git(["hash-object", "-t", "commit", "-w", "--stdin"], `tree ${tree}\nparent ${parent}\nauthor t <t@example.com> 1700000000 +0000\ncommitter t <t@example.com> 1700000000 +0000\ngpgsig ${signature}\n\nsigned\n`);
			writeFileSync(log, "");
			// A line that only reads, as the engine takes it: git starts the program for that kind of signature by its name.
			spawnSync("git", ["log", "-1", commit], { cwd: repository, env: environment, encoding: "utf8" });
			assert.deepEqual(started(log), [name], name);
		}
	});

	it("are, for the filter the user's configuration names, started by a line that only reads: git status on a file whose times moved", () => {
		const base = path.join(ROOT, "filter");
		const home = path.join(base, "home");
		const repository = path.join(base, "repository");
		const log = path.join(base, "started.log");
		mkdirSync(repository, { recursive: true });
		decoys(path.join(base, "decoys"), ["git-lfs"], log);
		const environment = { PATH: [path.join(base, "decoys"), ...MACHINE].join(":"), HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
		const git = (...args: string[]): void => {
			const run = spawnSync("git", args, { cwd: repository, env: environment, encoding: "utf8" });
			assert.equal(run.status, 0, `git ${args.join(" ")}: ${run.stderr}`);
		};
		text(path.join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n");
		git("init", "-q");
		writeFileSync(path.join(repository, ".gitattributes"), "*.bin filter=lfs diff=lfs merge=lfs -text\n");
		writeFileSync(path.join(repository, "data.bin"), "version https://git-lfs.github.com/spec/v1\noid sha256:0\nsize 1\n");
		git("add", "-A");
		git("commit", "-q", "-m", "one");
		writeFileSync(path.join(home, ".gitconfig"), `[user]\n\tname = t\n\temail = t@example.com\n${LFS}`);
		utimesSync(path.join(repository, "data.bin"), new Date(), new Date(Date.now() + 5000));
		writeFileSync(log, "");
		spawnSync("git", ["status"], { cwd: repository, env: environment, encoding: "utf8" });
		assert.deepEqual(started(log), ["git-lfs"]);
		// The name is one of the words this reads in that configuration.
		const named = namedForGit(environment, home, undefined, repository);
		assert.ok("named" in named && named.named.some((entry) => entry.word === "git-lfs"));
	});

	it("are, for ripgrep, the programs it is seen to start for a compressed file of each kind, told by its file of options to search them", () => {
		const base = path.join(ROOT, "compressed");
		const log = path.join(base, "started.log");
		const files = path.join(base, "files");
		mkdirSync(files, { recursive: true });
		decoys(path.join(base, "decoys"), DECOMPRESSION_PROGRAMS, log);
		// A file for each ending ripgrep takes for a compressed one.
		const endings: Record<string, string> = { gz: "gzip", tgz: "gzip", bz2: "bzip2", tbz2: "bzip2", xz: "xz", txz: "xz", lz4: "lz4", lzma: "xz", br: "brotli", zst: "zstd", zstd: "zstd", Z: "uncompress" };
		assert.deepEqual([...new Set(Object.values(endings))].sort(), [...DECOMPRESSION_PROGRAMS].sort());
		const rg = programOnPath("rg", MACHINE, base);
		assert.ok(rg !== undefined, "the PATH of this run holds no rg");
		const options = text(path.join(base, "ripgreprc"), "--search-zip\n");
		for (const [ending, name] of Object.entries(endings)) {
			const file = text(path.join(files, `data.${ending}`), "needle\n");
			writeFileSync(log, "");
			spawnSync(rg, ["needle", file], { cwd: files, env: { PATH: [path.join(base, "decoys"), ...MACHINE].join(":"), RIPGREP_CONFIG_PATH: options }, encoding: "utf8" });
			assert.deepEqual(started(log), [name], ending);
			// Without that file of options it starts none.
			writeFileSync(log, "");
			spawnSync(rg, ["needle", file], { cwd: files, env: { PATH: [path.join(base, "decoys"), ...MACHINE].join(":") }, encoding: "utf8" });
			assert.deepEqual(started(log), [], ending);
		}
		const named = namedForRipgrep({ RIPGREP_CONFIG_PATH: options }, files);
		assert.ok("named" in named);
		assert.deepEqual(named.named.map((entry) => entry.word).filter((word) => !word.startsWith("-")), [...DECOMPRESSION_PROGRAMS]);
	});

	it("is, for ripgrep, the program a file of options names to hand each file to: rg starts it by its name", () => {
		const base = path.join(ROOT, "preprocessor");
		const log = path.join(base, "started.log");
		mkdirSync(base, { recursive: true });
		decoys(path.join(base, "decoys"), ["preprocess"], log);
		const rg = programOnPath("rg", MACHINE, base);
		assert.ok(rg !== undefined, "the PATH of this run holds no rg");
		const options = text(path.join(base, "ripgreprc"), "--pre=preprocess\n");
		const file = text(path.join(base, "data.txt"), "needle\n");
		spawnSync(rg, ["needle", file], { cwd: base, env: { PATH: [path.join(base, "decoys"), ...MACHINE].join(":"), RIPGREP_CONFIG_PATH: options }, encoding: "utf8" });
		assert.deepEqual(started(log), ["preprocess"]);
		// Behind a `#` the same words are a comment, and rg starts nothing.
		writeFileSync(log, "");
		spawnSync(rg, ["needle", file], { cwd: base, env: { PATH: [path.join(base, "decoys"), ...MACHINE].join(":"), RIPGREP_CONFIG_PATH: text(path.join(base, "commented"), "  # --pre=preprocess\n--smart-case\n") }, encoding: "utf8" });
		assert.deepEqual(started(log), []);
	});
});
