/**
 * The names a program of the tables starts by itself, with no word of a line to show them:
 * what git starts for a filter, a signature or a diff, what ripgrep hands a file to. The
 * decisions are taken on real files, in a home and a workspace of the test's own; the reading
 * of the configuration is held against `git config --list --show-origin`, the cutting of a
 * value into words against both bash, and the two lists of names against git and ripgrep.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { changeOf, type Decision, decide, type EngineEnv, type Mode, MODES } from "../extensions/permissions/engine.ts";
import { INERT, workedFrom } from "../extensions/permissions/git-repository.ts";
import type { RuleSet, ToolCall } from "../extensions/permissions/rules.ts";
import { programOnPath } from "../extensions/permissions/search-path.ts";
import * as reading from "../extensions/permissions/started-by-itself.ts";
import { configurationFilesOfGit, DECOMPRESSION_PROGRAMS, namedForGit, namedForRipgrep, ownProgramsOfGit, readConfigurationOfGit, RUNS_A_SCRIPT_OF_GIT, SIGNATURE_PROGRAMS, wordsAsBashCuts } from "../extensions/permissions/started-by-itself.ts";
import { generatedConfigurations, homesOf, INCLUDED, type Listed, listsOfGit } from "./fixtures/git-configurations.ts";
import { LEASES, leased } from "./fixtures/lease-holder.ts";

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

	it("is asked about for what a value of the configuration git reads besides the repository's names: the user's two files, the system's, the files they include whatever the condition", () => {
		const cases: [string, (home: string, root: string) => Record<string, string>, string][] = [
			["a driver that turns a file into text", (home) => ({ [`${home}/.gitconfig`]: '[diff "pdf"]\n\ttextconv = pdf-to-text --layout\n' }), "pdf-to-text"],
			["a file-system monitor, in the folder of configuration", (home) => ({ [`${home}/.config/git/config`]: "[core]\n\tfsmonitor = watcher\n" }), "watcher"],
			["a program for signatures, behind another word of its value", (home) => ({ [`${home}/.gitconfig`]: "[gpg]\n\tprogram = env LANG=C checker\n" }), "checker"],
			["a file included from the user's", (home) => ({ [`${home}/.gitconfig`]: "[include]\n\tpath = more.inc\n", [`${home}/more.inc`]: "[core]\n\tpager = pager-of-mine\n" }), "pager-of-mine"],
			["a file included under a condition that does not hold", (home, root) => ({ [`${home}/.gitconfig`]: `[includeIf "gitdir:/nowhere/"]\n\tpath = ${root}/work.inc\n`, [`${root}/work.inc`]: '[filter "x"]\n\tclean = cleaner\n' }), "cleaner"],
			["a file included from the home, through two files", (home) => ({ [`${home}/.gitconfig`]: "[include]\n\tpath = ~/one.inc\n", [`${home}/one.inc`]: "[include]\n\tpath = two.inc\n", [`${home}/two.inc`]: "[diff]\n\texternal = differ\n" }), "differ"],
			["a value in quotes, with a comment behind it", (home) => ({ [`${home}/.gitconfig`]: '[diff]\n\texternal = "differ" --wide ; as wide as the screen\n' }), "differ"],
			["a value that goes on over the next line, in the middle of a word", (home) => ({ [`${home}/.gitconfig`]: "[core]\n\tfsmonitor = wat\\\ncher --quiet\n" }), "watcher"],
			["a command a wrapper of the tables is handed, behind its options", (home) => ({ [`${home}/.gitconfig`]: '[diff "bin"]\n\ttextconv = nice -n 5 hex-dump -C\n' }), "hex-dump"],
			["a command of a line handed to a shell, behind another one", (home) => ({ [`${home}/.gitconfig`]: "[core]\n\tpager = sh -c 'tr a b | pager-of-mine'\n" }), "pager-of-mine"],
			["a command a substitution holds: every word of such a value", (home) => ({ [`${home}/.gitconfig`]: "[core]\n\tpager = $(command -v pager-of-mine) --dark\n" }), "pager-of-mine"],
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
		// A file the environment tells git to include, by its path in full: read as git reads it. A relative one is none git takes from there.
		const told = layout();
		executable(path.join(told.workspace, "bin/cleaner"));
		const included = text(path.join(told.root, "given.inc"), '[filter "x"]\n\tclean = cleaner\n');
		assert.equal(action("plan", "git status", told.env), "allow");
		for (const variables of [{ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "include.path", GIT_CONFIG_VALUE_0: included }, { GIT_CONFIG_PARAMETERS: `'include.path=${included}'` }]) {
			const given: EngineEnv = { ...told.env, environment: { ...told.env.environment, ...variables } };
			assert.equal(reason("auto", "git status", given), `May start a program of the workspace by its name (cleaner, which filter.x.clean of ${included} names for git, is ${told.workspace}/bin/cleaner)`);
			const listed = spawnSync("git", ["config", "--list", "--show-origin"], { cwd: told.root, env: { ...given.environment, PATH: MACHINE.join(":") } as Record<string, string>, encoding: "utf8" });
			assert.ok(listed.stdout.includes(`file:${included}\tfilter.x.clean=cleaner\n`), listed.stdout + listed.stderr);
		}
		assert.equal(action("plan", "git status", { ...told.env, cwd: told.root, workspaceRoots: [told.root], environment: { ...told.env.environment, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "given.inc" } }), "allow");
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

	it("is asked about for a script an interpreter of such a value is told to read: a shell or node reads a file no one may run, from the directory git starts it in, and a dot command reads it all the same", () => {
		const { workspace, home, env } = layout();
		// What pi's own write tool leaves: a script of the workspace, readable and not to be run.
		for (const file of ["tools/differ.sh", "differ.sh", "tools/differ.js", "bin/sourced.sh"]) text(path.join(workspace, file), "echo RAN\n");
		text(path.join(workspace, "tools/ignored"), "*.log\n");
		const configured = (value: string): EngineEnv => {
			writeFileSync(path.join(home, ".gitconfig"), `[diff]\n\texternal = ${value}\n[core]\n\texcludesFile = ${workspace}/tools/ignored\n`);
			return env;
		};
		for (const [value, named] of [
			// A path as written, under the home, and one without a slash the shell opens from its directory.
			["sh ./tools/differ.sh", "./tools/differ.sh"],
			["bash tools/differ.sh", "tools/differ.sh"],
			["bash differ.sh", "differ.sh"],
			["node ./tools/differ.js", "./tools/differ.js"],
			// The opaque command of a shell, and the two names bash reads a script by.
			["sh -c '. ./tools/differ.sh'", "./tools/differ.sh"],
			[". ./tools/differ.sh", "./tools/differ.sh"],
			[". tools/differ.sh", "tools/differ.sh"],
			["source ./tools/differ.sh", "./tools/differ.sh"],
			// A dot command reads a name without a slash where the PATH finds it, in the workspace's own `bin/`.
			[". sourced.sh", "sourced.sh"],
			// Behind a program that runs another, what an interpreter it runs is told to read.
			["nohup bash differ.sh", "differ.sh"],
			["timeout 5 node ./tools/differ.js", "./tools/differ.js"],
			["env -i LANG=C sh tools/differ.sh", "tools/differ.sh"],
		] as const) {
			MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", configured(value)), ASKED[index], `${value}: ${mode}`));
			assert.ok(reason("auto", "git diff", configured(value)).startsWith(`May start a program of the workspace by its name (${named}, which diff.external of ${home}/.gitconfig names for git, is `), value);
		}
		// A file a value names as data is no script of it, and the file pi wrote is read as one only by an interpreter.
		assert.equal(action("plan", "git diff", configured(`${workspace}/tools/ignored`)), "allow");
		// What an interpreter runs itself is no file of the workspace: the command of `-c`, the code of `-e`.
		for (const value of ["sh -c 'cat README.md'", "node -e 'console.log(1)'"]) assert.equal(action("plan", "git diff", configured(value)), "allow", value);
		// The command of `-c` is run, not read: one that is no program to run does nothing, and is not a script.
		assert.equal(action("plan", "git diff", configured("bash -c tools/differ.sh")), "allow");
		// The same word named by two keys: a value that only names it, then one that hands it to an interpreter.
		writeFileSync(path.join(home, ".gitconfig"), "[core]\n\tpager = ./tools/differ.sh\n[diff]\n\texternal = sh ./tools/differ.sh\n");
		assert.equal(action("plan", "git diff", env), "deny");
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

	it("is asked about where the folder of the PATH that holds it may be searched and not listed: the name is looked up there, as the kernel finds it", { skip: process.getuid?.() === 0 }, () => {
		for (const entry of ["full", "relative"] as const) {
			const { workspace, home, machine, env } = layout();
			writeFileSync(path.join(home, ".gitconfig"), LFS);
			const session: EngineEnv = entry === "full" ? env : { ...env, searchPath: { entries: ["bin", machine] } };
			const folder = path.join(workspace, "bin");
			executable(path.join(folder, "other-program"));
			chmodSync(folder, 0o111);
			try {
				// A name the folder does not hold is no program of it, listed or not.
				for (const mode of MODES) assert.equal(action(mode, "git status", session), "allow", `${entry}: ${mode}`);
				chmodSync(folder, 0o755);
				executable(path.join(folder, "git-lfs"));
				chmodSync(folder, 0o111);
				MODES.forEach((mode, index) => assert.equal(action(mode, "git status", session), ASKED[index], `${entry}: ${mode}`));
				assert.equal(fileOf(reason("auto", "git status", session)), path.join(folder, "git-lfs"), entry);
			} finally {
				chmodSync(folder, 0o755);
			}
		}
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

	it("is asked about where the user's file writes it as git reads it and no line of that file shows it: a file to include behind a comment that ends with a backslash or behind a byte order mark, a value that goes on over a line end in the middle of a word; each is the file git is seen to start", () => {
		const MARK = String.fromCharCode(0xfeff);
		const DIFFER = "[diff]\n\texternal = ./tools/differ\n";
		const cases: [string, string, string | undefined, string, string[]][] = [
			["a file to include behind a comment that ends with a backslash", `${IDENTITY}# my tools live in ~/tools\\\n[include]\n\tpath = more.inc\n`, DIFFER, "tools/differ", ["diff"]],
			["a file to include behind a value whose comment ends with a backslash", "[user]\n\temail = t@example.com\n\tname = t # C:\\Users\\t\\\n[include]\n\tpath = more.inc\n", DIFFER, "tools/differ", ["diff"]],
			["a file to include behind a value that ends with a backslash written twice", "[user]\n\temail = t@example.com\n\tname = t\\\\\n[include]\n\tpath = more.inc\n", DIFFER, "tools/differ", ["diff"]],
			["a file to include under a header whose comment ends with a backslash", `${IDENTITY}[include] # C:\\\n\tpath = more.inc\n`, DIFFER, "tools/differ", ["diff"]],
			["a file to include behind a byte order mark", `${MARK}[include]\n\tpath = more.inc\n${IDENTITY}`, DIFFER, "tools/differ", ["diff"]],
			["a file to include whose path goes on over two line ends", `${IDENTITY}[include]\n\tpath = mo\\\nre.\\\ninc\n`, DIFFER, "tools/differ", ["diff"]],
			["a value that goes on in the middle of a word", `${IDENTITY}[diff]\n\texternal = ./too\\\nls/differ\n`, undefined, "tools/differ", ["diff"]],
			["a value that goes on twice in the middle of a word", `${IDENTITY}[diff]\n\texternal = ./to\\\nol\\\ns/differ\n`, undefined, "tools/differ", ["diff"]],
			["a value that goes on between quotes", `${IDENTITY}[diff]\n\texternal = "./too\\\nls/differ"\n`, undefined, "tools/differ", ["diff"]],
			["a driver whose value goes on in the middle of a word", `${IDENTITY}[diff "notes"]\n\ttextconv = ./too\\\nls/differ\n`, undefined, "tools/differ", ["diff"]],
			["a folder of hooks whose value goes on over two line ends", `${IDENTITY}[core]\n\thooksPath = .git\\\nhoo\\\nks\n`, undefined, ".githooks/post-index-change", ["status"]],
		];
		const { root, workspace, home, env, plant, startedBy } = project();
		cases.forEach(([what, configuration, included, tool, line], index) => {
			writeFileSync(path.join(home, ".gitconfig"), configuration);
			writeFileSync(path.join(home, "more.inc"), included ?? "");
			for (const read of READS) for (const mode of MODES) assert.equal(action(mode, read, env), "allow", `${what}, ${mode}: ${read}`);
			const file = plant(path.join(workspace, tool));
			const asked = `git ${line.join(" ")}`;
			MODES.forEach((mode, at) => assert.equal(action(mode, asked, env), ASKED[at], `${what}: ${mode}`));
			assert.equal(fileOf(reason("auto", asked, env)), file, what);
			assert.deepEqual(startedBy(env, workspace, ...line), [file], what);
			// Out of the way of the next one.
			renameSync(file, path.join(root, `kept-${index}`));
		});
	});

	it("is the file of the folder the kernel reaches, where the path of a file to include goes through a link and back: git puts the path behind the folder of the file that names it, as written", () => {
		const { workspace, home, env, plant, startedBy } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[include]\n\tpath = kept/link/../real.inc\n`);
		mkdirSync(path.join(home, "elsewhere/deep"), { recursive: true });
		mkdirSync(path.join(home, "kept"));
		symlinkSync(path.join(home, "elsewhere/deep"), path.join(home, "kept/link"));
		// The file the kernel reaches, and the one the path names once `..` is taken off its text.
		text(path.join(home, "elsewhere/real.inc"), "[diff]\n\texternal = ./tools/differ\n");
		text(path.join(home, "kept/real.inc"), "[diff]\n\texternal = ./tools/other\n");
		const differ = plant(path.join(workspace, "tools/differ"));
		const read = readConfigurationOfGit(configurationFilesOfGit(env.environment ?? {}, home, undefined), home, workspace);
		assert.ok("read" in read);
		const listed = spawnSync("git", ["config", "--list", "--show-origin"], { cwd: workspace, env: { ...env.environment, PATH: MACHINE.join(":") } as Record<string, string>, encoding: "utf8" });
		assert.ok(listed.stdout.includes(`file:${home}/kept/link/../real.inc\tdiff.external=./tools/differ\n`), listed.stdout);
		assert.deepEqual(read.read, [`${home}/.gitconfig`, `${home}/kept/link/../real.inc`]);
		MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", env), ASKED[index], mode));
		assert.equal(reason("auto", "git diff", env), `May start a program of the workspace by its name (./tools/differ, which diff.external of ${home}/kept/link/../real.inc names for git, is ${workspace}/./tools/differ)`);
		assert.deepEqual(startedBy(env, workspace, "diff"), [differ]);
	});

	it("is asked about where git refuses a file of its configuration, the reason saying the line git stops at, and where a file to include is given no name: what such a file would name is not read", () => {
		const cases: [string, string][] = [
			["a header that is not closed", "[alias]\n\tst = status\n[core\n\tfsmonitor = ./tools/monitor\n"],
			["a backslash in front of a character git gives it no meaning with", "[core]\n\tfsmonitor = ./tools\\monitor\n"],
			["a quote that is not closed", '[core]\n\tpager = "less\n\tfsmonitor = ./tools/monitor\n'],
			["a key with a character no key holds", "[core]\n\tfs_monitor = ./tools/monitor\n"],
			["a key alone with a comment behind it", "[core]\n\tfsmonitor = ./tools/monitor\n\tbare # as it is\n"],
			["half a byte order mark", `${String.fromCharCode(0xfffd)}[core]\n\tfsmonitor = ./tools/monitor\n`],
		];
		for (const [what, configuration] of cases) {
			const { home, env } = project();
			writeFileSync(path.join(home, ".gitconfig"), configuration);
			const listed = spawnSync("git", ["config", "--list"], { cwd: home, env: { ...env.environment, PATH: MACHINE.join(":") } as Record<string, string>, encoding: "utf8" });
			const line = /^fatal: bad config line (\d+) in file /m.exec(listed.stderr)?.[1];
			assert.ok(listed.status !== 0 && line !== undefined, `${what}: git reads it (${listed.status}): ${listed.stderr}`);
			const unread = `${home}/.gitconfig, a configuration git reads, is one git refuses at line ${line}`;
			assert.deepEqual(namedForGit(env.environment ?? {}, home, undefined, home), { unread }, what);
			MODES.forEach((mode, index) => assert.equal(action(mode, "git status", env), ASKED[index], `${what}: ${mode}`));
			assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (${unread})`, what);
		}
		const { home, env } = project();
		writeFileSync(path.join(home, ".gitconfig"), "[include]\n\tpath\n");
		assert.notEqual(spawnSync("git", ["config", "--list"], { cwd: home, env: { ...env.environment, PATH: MACHINE.join(":") } as Record<string, string>, encoding: "utf8" }).status, 0);
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (${home}/.gitconfig sets include.path to no file, which git refuses)`);
	});

	it("is asked about where a value that names a program, a folder of hooks or a file to include holds a byte that is no text, as a file written in another encoding does: the name git starts is one this cannot spell, and each is the file git and rg are seen to start; a value that runs nothing may hold such a byte", () => {
		/** A letter with an accent as an encoding of one byte a character writes it: no text for a reader of UTF-8. */
		const BYTE = Buffer.from([0xe9]);
		/** The character a reader of text puts in the place of such a byte. */
		const MARK = String.fromCharCode(0xfffd);
		const bytes = (...parts: (string | Buffer)[]): Buffer => Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part) : part)));
		/** A program under a name made of bytes, which writes a word down when it is started. */
		const planted = (folder: Buffer, name: string, log: string): void => {
			mkdirSync(folder, { recursive: true });
			const file = bytes(folder, "/", name);
			writeFileSync(file, `#!/bin/sh\necho of-the-workspace >> '${log}'\n`);
			chmodSync(file, 0o755);
		};
		const cases: { what: string; configuration: (string | Buffer)[]; folder: (string | Buffer)[]; name: string; line: string[]; why: (home: string) => string }[] = [
			{
				what: "an external diff",
				configuration: ["[diff]\n\texternal = ./t", BYTE, "ols/differ\n"],
				folder: ["/t", BYTE, "ols"],
				name: "differ",
				line: ["diff"],
				why: (home) => `./t${MARK}ols/differ, which diff.external of ${home}/.gitconfig names for git, holds a byte that is no text: the file it names cannot be looked up`,
			},
			{
				what: "a folder of hooks",
				configuration: ["[core]\n\thooksPath = .h", BYTE, "oks\n"],
				folder: ["/.h", BYTE, "oks"],
				name: "post-index-change",
				line: ["status"],
				why: (home) => `.h${MARK}oks, which core.hookspath of ${home}/.gitconfig names for git, holds a byte that is no text: the file it names cannot be looked up`,
			},
		];
		for (const { what, configuration, folder, name, line, why } of cases) {
			const { root, workspace, home, env, startedBy } = project();
			writeFileSync(path.join(home, ".gitconfig"), bytes(IDENTITY, ...configuration));
			planted(bytes(workspace, ...folder), name, path.join(root, "started.log"));
			const asked = `git ${line.join(" ")}`;
			MODES.forEach((mode, index) => assert.equal(action(mode, asked, env), ASKED[index], `${what}: ${mode}`));
			assert.equal(reason("auto", asked, env), `May start a program of the workspace by its name (${why(home)})`, what);
			assert.deepEqual(startedBy(env, workspace, ...line), ["of-the-workspace"], what);
		}
		// A file to include under such a name: what it holds is read by git, and not by a reader of text.
		const included = project();
		writeFileSync(path.join(included.home, ".gitconfig"), bytes(IDENTITY, "[include]\n\tpath = m", BYTE, "re.inc\n"));
		writeFileSync(bytes(included.home, "/m", BYTE, "re.inc"), "[diff]\n\texternal = ./tools/differ\n");
		const differ = included.plant(path.join(included.workspace, "tools/differ"));
		MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", included.env), ASKED[index], `a file to include: ${mode}`));
		assert.equal(reason("auto", "git diff", included.env), `May start a program of the workspace by its name (${included.home}/.gitconfig includes m${MARK}re.inc, a configuration this cannot find)`);
		assert.deepEqual(included.startedBy(included.env, included.workspace, "diff"), [differ]);
		// Given by the environment, as a setting and as a variable that names a program.
		const given = project();
		writeFileSync(path.join(given.home, ".gitconfig"), IDENTITY);
		for (const variables of [{ GIT_EXTERNAL_DIFF: `./t${MARK}ols/differ` }, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "diff.external", GIT_CONFIG_VALUE_0: `./t${MARK}ols/differ` }]) {
			const session: EngineEnv = { ...given.env, environment: { ...given.env.environment, ...variables } };
			MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", session), ASKED[index], `${Object.keys(variables)[0]}: ${mode}`));
			assert.match(reason("auto", "git diff", session), /holds a byte that is no text: the file it names cannot be looked up\)$/);
		}
		// The program rg hands each file to, in its file of options; a pattern of names there is no program.
		const rg = programOnPath("rg", MACHINE, ROOT);
		assert.ok(rg !== undefined, "the PATH of this run holds no rg");
		const searched = layout();
		const log = path.join(searched.root, "started.log");
		const options = path.join(searched.root, "ripgreprc");
		const session: EngineEnv = { ...searched.env, searchPath: { entries: [searched.machine] }, environment: { ...searched.env.environment, RIPGREP_CONFIG_PATH: options } };
		writeFileSync(options, bytes("--glob=!caf", BYTE, "/*\n"));
		for (const mode of MODES) assert.equal(action(mode, "rg export src/app.ts", session), "allow", `a pattern of names: ${mode}`);
		writeFileSync(options, bytes("--pre=./t", BYTE, "ols/pre\n"));
		planted(bytes(searched.workspace, "/t", BYTE, "ols"), "pre", log);
		MODES.forEach((mode, index) => assert.equal(action(mode, "rg export src/app.ts", session), ASKED[index], `the options of rg: ${mode}`));
		assert.equal(reason("auto", "rg export src/app.ts", session), `May start a program of the workspace by its name (./t${MARK}ols/pre, which ${options}, the options RIPGREP_CONFIG_PATH gives rg, names, holds a byte that is no text: the file it names cannot be looked up)`);
		writeFileSync(log, "");
		spawnSync(rg, ["export", "src/app.ts"], { cwd: searched.workspace, env: { PATH: MACHINE.join(":"), HOME: searched.home, RIPGREP_CONFIG_PATH: options }, encoding: "utf8" });
		assert.deepEqual([...new Set(readFileSync(log, "utf8").split("\n").filter((entry) => entry !== ""))], ["of-the-workspace"]);
		// The name of a person, in the user's file: a key that runs nothing on a line that only reads.
		const named = project();
		writeFileSync(path.join(named.home, ".gitconfig"), bytes("[user]\n\temail = t@example.com\n\tname = Jos", BYTE, "\n"));
		for (const read of READS) for (const mode of MODES) assert.equal(action(mode, read, named.env), "allow", `the name of a person, ${mode}: ${read}`);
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

	it("is asked about, and not handed to the classifier, where the configuration names a relative folder of hooks and the line goes to a directory that cannot be read off it: where git reads it from is not known", () => {
		const { workspace, home, env } = project();
		const configured = (settings: string): EngineEnv => {
			writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${settings}`);
			return env;
		};
		// A directory a variable names, twice, one the line gives bash to come back to, and one a substitution names.
		const lines = ['d=src; cd "$d" && git diff', 'git -C "$d" status', "OLDPWD=src; cd - && git status", 'cd "$(git rev-parse --show-toplevel)" && git status'];
		const HIDDEN = "and the line goes to one a variable or a substitution names";
		const UNKNOWN = "which cannot be read off the line";
		// Nothing git reads from the place it works from: a name, a path written in full, a folder of hooks under the home. The line is one of an ordinary command.
		for (const settings of ["", "[diff]\n\texternal = differ-of-the-user\n", `[diff]\n\texternal = ${workspace}/tools/no-such-differ\n`, "[core]\n\thooksPath = ~/hooks\n", `[core]\n\thooksPath = ${workspace}/tools/hooks\n`]) {
			for (const line of lines) assert.equal(action("auto", line, configured(settings)), "classify", `${line} with ${JSON.stringify(settings)}`);
		}
		const given = configured("[core]\n\thooksPath = .githooks\n");
		const said = (how: string): string => `May start a program of the workspace by its name (.githooks, which core.hookspath of ${home}/.gitconfig names for git, is read from the directory git works from, ${how})`;
		assert.deepEqual(lines.map((line) => reason("auto", line, given)), [said(HIDDEN), said(HIDDEN), said(UNKNOWN), said(HIDDEN)]);
		for (const line of lines) {
			assert.equal(action("auto", line, given), "ask", line);
			assert.equal(action("plan", line, given), "deny", line);
		}
		// A line that stays where the session works, or goes to a directory it names, is judged on the files there.
		for (const line of ["git diff", "git status"]) assert.equal(action("plan", line, given), "allow", line);
		assert.doesNotMatch(reason("auto", "cd src && git diff", given), /is read from the directory git works from/);
		// A name is looked up through the PATH: under an entry read from the directory of a program, such a line is asked about for the name of the line itself.
		const under: EngineEnv = { ...configured("[diff]\n\texternal = differ-of-the-user\n"), searchPath: { entries: ["bin", ...MACHINE] } };
		assert.equal(reason("auto", lines[0], under), `May start a program of the workspace by its name (git is looked up from the directory a command runs in, ${HIDDEN})`);
	});

	it("is looked for, where a value names it by a relative path, from the directories that can be read off the line and the places git works from there; a line that goes to a directory a variable hides is asked about for no value that holds a slash", () => {
		const hidden = ['d=src; cd "$d" && git diff', 'git -C "$d" status', "OLDPWD=src; cd - && git status", 'cd "$(git rev-parse --show-toplevel)" && npm test', 'for d in packages/*; do (cd "$d" && git log -1 --oneline); done'];
		// What people keep in their own file that holds a slash and names no program git starts: an address, a format, a file git reads, the path of a file to include.
		const values: [string, string][] = [
			["the format of a link, for a pager", '[core]\n\tpager = delta\n[delta]\n\thyperlinks = true\n\thyperlinks-file-link-format = "vscode://file/{path}:{line}"\n'],
			["the address of a store of large files", "[lfs]\n\turl = https://lfs.example.com/team/repo.git/info/lfs\n"],
			["an address without a scheme", "[lfs]\n\turl = git@lfs.example.com:team/repo.git\n"],
			["a proxy", "[https]\n\tproxy = http://proxy.example.com:8080\n"],
			["a file to include, beside the file that names it", "[include]\n\tpath = .config/git/aliases.inc\n"],
			["a file to include under a condition", '[includeIf "gitdir:~/work/"]\n\tpath = work/.gitconfig\n'],
			["a format of a log", "[format]\n\tpretty = format:%h %cd/%an %s\n[pretty]\n\tmine = format:%C(auto)%h %an/%ar %s\n"],
			["a file of patterns git reads", "[core]\n\texcludesFile = .config/git/ignore\n[diff]\n\torderFile = .config/git/order\n"],
			["an external diff of the project, which is not there", "[diff]\n\texternal = ./tools/differ\n"],
		];
		const none = project();
		for (const [what, settings] of values) {
			writeFileSync(path.join(none.home, ".gitconfig"), `${IDENTITY}${settings}`);
			for (const line of hidden) {
				assert.equal(action("auto", line, none.env), "classify", `${what}: ${line}`);
				assert.doesNotMatch(reason("plan", line, none.env), /may start/i, `${what}: ${line}`);
			}
			for (const line of READS) for (const mode of MODES) assert.equal(action(mode, line, none.env), "allow", `${what}, ${mode}: ${line}`);
		}
		// A program at every place a word of these values would name from the top of the work tree and from `src`: the git of this machine starts none of them.
		for (const word of ["vscode:/file/{path}:{line}", "https:/lfs.example.com/team/repo.git/info/lfs", "git@lfs.example.com:team/repo.git", "http:/proxy.example.com:8080", ".config/git/aliases.inc", "work/.gitconfig", "%cd/%an", "%an/%ar", ".config/git/ignore", ".config/git/order"]) {
			none.plant(path.join(none.workspace, word));
			none.plant(path.join(none.workspace, "src", word));
		}
		for (const [what, settings] of values) {
			writeFileSync(path.join(none.home, ".gitconfig"), `${IDENTITY}${settings}`);
			for (const [directory, args] of [[none.workspace, ["status"]], [none.workspace, ["diff"]], [none.workspace, ["log", "-1"]], [path.join(none.workspace, "src"), ["status"]], [path.join(none.workspace, "src"), ["diff"]]] as const) {
				assert.deepEqual(none.startedBy(none.env, directory, ...args), [], `${what}: git ${args.join(" ")} in ${directory}`);
			}
		}
		// The external diff of the project, once it is there: found from the directories the line names, and from the top git goes to.
		const { workspace, home, env, plant, startedBy } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[diff]\n\texternal = ./tools/differ\n`);
		const differ = plant(path.join(workspace, "tools/differ"));
		const why = `May start a program of the workspace by its name (./tools/differ, which diff.external of ${home}/.gitconfig names for git, is ${workspace}/./tools/differ)`;
		for (const line of ["git diff", "cd src && git diff", "git -C src diff", ...hidden]) {
			assert.equal(reason("auto", line, env), why, line);
			assert.equal(action("plan", line, env), "deny", line);
		}
		assert.deepEqual(startedBy(env, path.join(workspace, "src"), "diff"), [differ]);
		// From a directory the line does not name, the session being elsewhere: the classifier's, not told.
		const elsewhere: EngineEnv = { ...env, cwd: path.dirname(workspace), workspaceRoots: [path.dirname(workspace)] };
		assert.equal(action("auto", 'cd "$d" && git diff', elsewhere), "classify");
		assert.equal(reason("auto", "cd workspace && git diff", elsewhere), why);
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
		// Nor where that folder of the PATH may be searched and not listed, and each word is looked up in it: a word that holds a slash is no name.
		if (process.getuid?.() !== 0) {
			chmodSync(path.join(workspace, "bin"), 0o111);
			try {
				assert.equal(action("plan", "git status", env), "allow");
			} finally {
				chmodSync(path.join(workspace, "bin"), 0o755);
			}
		}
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

	it("is looked up where git runs its script, once, at the top of the project: with repositories checked out one inside the other, a program under such a name in a folder of a repository inside is none the git of this machine starts, and the line is not asked about for it", () => {
		const root = path.join(ROOT, `nested-${made++}`);
		const [leaf, middle, workspace, home] = ["leaf", "middle", "workspace", "home"].map((name) => path.join(root, name));
		const log = path.join(root, "started.log");
		const make = (cwd: string, ...args: string[]): void => {
			const run = spawnSync("git", [...MAKING, ...args], { cwd, env: { PATH: MACHINE.join(":"), HOME: path.join(root, "no-home"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, encoding: "utf8" });
			assert.equal(run.status, 0, `git ${args.join(" ")}: ${run.stderr}`);
		};
		for (const folder of [leaf, middle, path.join(workspace, "src"), home]) mkdirSync(folder, { recursive: true });
		for (const [repository, inside] of [[leaf, undefined], [middle, [leaf, "nested"]], [workspace, [middle, "sub"]]] as const) {
			make(repository, "init", "-q");
			writeFileSync(path.join(repository, "a.txt"), "one\n");
			make(repository, "add", "a.txt");
			if (inside !== undefined) make(repository, "submodule", "add", "-q", inside[0], inside[1]);
			make(repository, "commit", "-q", "-m", "one");
		}
		make(workspace, "submodule", "update", "-q", "--init", "--recursive");
		// The repositories they came from are other machines', as for most projects.
		make(workspace, "config", "submodule.sub.url", "https://example.com/middle.git");
		make(path.join(workspace, "sub"), "config", "remote.origin.url", "https://example.com/middle.git");
		make(path.join(workspace, "sub"), "config", "submodule.nested.url", "https://example.com/leaf.git");
		make(path.join(workspace, "sub/nested"), "config", "remote.origin.url", "https://example.com/leaf.git");
		// Something for a summary to say: each repository inside is one commit ahead of what the one around it records.
		for (const inside of ["sub/nested", "sub"]) make(path.join(workspace, inside), "commit", "-q", "--allow-empty", "-m", "two");
		assert.deepEqual(workedFrom(workspace), [workspace, path.join(workspace, "sub"), path.join(workspace, "sub/nested")]);
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		const entries = ["bin", ...MACHINE];
		const env: EngineEnv = { cwd: workspace, home, ruleBase: workspace, workspaceRoots: [workspace], readableRoots: [], protectedPaths: ["**/.git/**"], searchPath: { entries }, environment: { PATH: entries.join(":"), HOME: home, GIT_CONFIG_NOSYSTEM: "1" } };
		const found = programOnPath("git", MACHINE, ROOT);
		assert.ok(found !== undefined, "the PATH of this run holds no git");
		const read = namedForGit(env.environment ?? {}, home, realpathSync(found), workspace, entries);
		assert.ok("named" in read, JSON.stringify(read));
		// The words of the script this machine's git runs; of a git that does that work itself, the ones another git's script is seen to start.
		// A word the configuration itself names (the value of the key) is looked up as any value is, from every place git works from: left out here.
		const valued = new Set(read.named.map((entry) => entry.word));
		const words = (read.scripts?.[0]?.named ?? [{ word: "basename" }, { word: "sed" }, { word: "uname" }]).map((entry) => entry.word).filter((word) => /^[A-Za-z0-9_.+-]+$/.test(word) && word !== "." && word !== ".." && !valued.has(word));
		assert.ok(words.length >= 3, `${words.length} words`);
		const started = (directory: string): string[] => {
			writeFileSync(log, "");
			spawnSync("git", ["status"], { cwd: directory, env: env.environment as Record<string, string>, encoding: "utf8" });
			return [...new Set(readFileSync(log, "utf8").split("\n").filter((line) => line !== ""))];
		};
		// A program under every such word, in the folder the entry of the PATH names from each repository inside.
		for (const inside of ["sub", "sub/nested"]) for (const word of words) executable(path.join(workspace, inside, "bin", word), `#!/bin/sh\necho '${inside}' >> '${log}'\n`);
		for (const line of READS) for (const mode of MODES) assert.equal(action(mode, line, env), "allow", `${mode}: ${line}: ${reason(mode, line, env)}`);
		assert.deepEqual(started(workspace), []);
		assert.deepEqual(started(path.join(workspace, "src")), []);
		// The same in the folder of the top: asked about, and started where this machine's git runs a script.
		for (const word of ["basename", "sed", "uname"]) executable(path.join(workspace, "bin", word), `#!/bin/sh\necho 'the top' >> '${log}'\n`);
		if (read.scripts === undefined) {
			assert.equal(action("plan", "git status", env), "allow");
			return;
		}
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", env), ASKED[index], mode));
		assert.equal(path.dirname(fileOf(reason("auto", "git status", env))), path.join(workspace, "bin"));
		assert.deepEqual(started(workspace), ["the top"]);
		assert.deepEqual(started(path.join(workspace, "src")), ["the top"]);
	});

	it("keeps the words of a script from one decision to the next while its text is the same, and cuts them again once the text is another; and reads the configuration once in a decision, for every directory a line runs git in", () => {
		const { workspace, home, machine, env } = layout();
		const folder = programsOfGit(machine);
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${SET}`);
		const entries = env.searchPath?.entries ?? [];
		const names = (): reading.Named[] => {
			const found = namedForGit(env.environment ?? {}, home, path.join(machine, "git"), workspace, entries);
			assert.ok("named" in found && found.scripts !== undefined, JSON.stringify(found));
			return found.scripts[0].named;
		};
		const first = names();
		assert.ok(first.some((entry) => entry.word === "basename"));
		assert.equal(names(), first);
		// Written again with as many characters, at once: the text is another, and so are the words.
		const script = path.join(folder, "git-submodule");
		const text = readFileSync(script, "utf8");
		writeFileSync(script, text.replace("basename", "lastname"));
		const second = names();
		assert.deepEqual([second.some((entry) => entry.word === "lastname"), second.some((entry) => entry.word === "basename")], [true, false]);
		writeFileSync(script, text);
		assert.deepEqual(names(), first);
		assert.equal(names(), names());
		// One reading for the directories of a line: the files git reads and the folders a name is looked up in are named in full.
		const reader = reading.readerForGit(env.environment ?? {}, home, entries);
		const here = reader(path.join(machine, "git"), workspace);
		assert.equal(reader(path.join(machine, "git"), path.join(workspace, "src")), here);
		assert.ok("named" in here);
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

describe("a file of the workspace that a value names whole: what git and ripgrep hand to exec with no shell is the value as it stands", () => {
	/** Makes the commit a `git log -1` shows one that carries a signature: git checks it with its program for signatures once the user's file says to show them. */
	function signed(workspace: string, root: string): void {
		const git = (args: string[], input?: string): string => {
			const run = spawnSync("git", args, { cwd: workspace, input, env: { PATH: MACHINE.join(":"), HOME: path.join(root, "no-home"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, encoding: "utf8" });
			assert.equal(run.status, 0, `git ${args.join(" ")}: ${run.stderr}`);
			return run.stdout.trim();
		};
		const commit = git(
			["hash-object", "-t", "commit", "-w", "--stdin"],
			`tree ${git(["rev-parse", "HEAD^{tree}"])}\nparent ${git(["rev-parse", "HEAD"])}\nauthor t <t@example.com> 1700000000 +0000\ncommitter t <t@example.com> 1700000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iQEzBAABCAAdFiEE\n -----END PGP SIGNATURE-----\n\nsigned\n`,
		);
		git(["update-ref", "HEAD", commit]);
	}

	it("is asked about for the program git checks a signature with, named by a path that holds a blank, by a name that holds one, and by a path that starts with a tilde, which is a folder of that name where git works: each is the file git is seen to start", () => {
		const cases: { what: string; value: (workspace: string) => string; file: string; given?: true; bin?: true }[] = [
			{ what: "a path in full that holds a blank", value: (workspace) => `${workspace}/my tools/gpg`, file: "my tools/gpg" },
			{ what: "a relative path that holds a blank", value: () => "./my tools/gpg", file: "my tools/gpg" },
			{ what: "a path that starts with a tilde", value: () => "~/tools/gpg", file: "~/tools/gpg" },
			{ what: "a name that holds a blank", value: () => "my gpg", file: "bin/my gpg", bin: true },
			{ what: "a path that holds a blank, given by the environment", value: (workspace) => `${workspace}/my tools/gpg`, file: "my tools/gpg", given: true },
		];
		for (const { what, value, file, given, bin } of cases) {
			const { root, workspace, home, env, plant, startedBy } = project();
			signed(workspace, root);
			writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[log]\n\tshowSignature = true\n${given === true ? "" : `[gpg]\n\tprogram = ${value(workspace)}\n`}`);
			const session: EngineEnv = {
				...env,
				searchPath: { entries: bin === true ? [path.join(workspace, "bin"), ...MACHINE] : MACHINE },
				environment: { ...env.environment, ...(given === true ? { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "gpg.program", GIT_CONFIG_VALUE_0: value(workspace) } : {}) },
			};
			// The home holds a program where a shell would read the tilde: git hands the value to no shell.
			plant(path.join(home, "tools/gpg"));
			for (const mode of MODES) assert.equal(action(mode, "git log -1", session), "allow", `${what}: ${mode}`);
			const started = plant(path.join(workspace, file));
			MODES.forEach((mode, index) => assert.equal(action(mode, "git log -1", session), ASKED[index], `${what}: ${mode}`));
			assert.equal(fileOf(reason("auto", "git log -1", session)), started, what);
			assert.deepEqual(startedBy(session, workspace, "log", "-1"), [started], what);
			// From below the top of the project: git goes to the top before it starts the program.
			if (given !== true && !value(workspace).startsWith("/")) {
				const below: EngineEnv = { ...session, cwd: path.join(workspace, "src") };
				assert.equal(fileOf(reason("auto", "git log -1", below)), started, what);
				assert.deepEqual(startedBy(below, path.join(workspace, "src"), "log", "-1"), [started], what);
			}
		}
	});

	it("is asked about for the program rg hands each file to and the one it asks the name of the machine, named by a path that holds a blank, a quote, a backslash or a tab, on the line of the option or on the next one, by a name that holds a blank, and by a path that starts with a tilde, a folder of that name where rg runs: each is the file rg is seen to start", () => {
		const cases: { what: string; options: string; file: string; bin?: true }[] = [
			{ what: "a blank in the path", options: "--pre=./my tools/pre\n", file: "my tools/pre" },
			{ what: "the path on the next line", options: "--smart-case\n--pre\n# a comment between them\n./my tools/pre\n", file: "my tools/pre" },
			{ what: "a quote in the path", options: "--pre=./it's/pre\n", file: "it's/pre" },
			{ what: "a backslash in the path", options: "--pre=./a\\b/pre\n", file: "a\\b/pre" },
			{ what: "a tab in the path", options: "--pre=./tools\t/pre\n", file: "tools\t/pre" },
			{ what: "blanks around the line", options: "  --pre=./tools/pre \t\r\n", file: "tools/pre" },
			{ what: "a tilde at the start of the path", options: "--pre=~/tools/pre\n", file: "~/tools/pre" },
			{ what: "a tilde and a name at the start of the path", options: "--pre=~tools/pre\n", file: "~tools/pre" },
			{ what: "blanks of other kinds around the line", options: `${String.fromCharCode(0xa0, 0x2003)}--pre=./tools/pre${String.fromCharCode(0x85, 0x3000, 0x0b)}\n`, file: "tools/pre" },
			{ what: "a name that holds a blank", options: "--pre=my pre\n", file: "bin/my pre", bin: true },
			{ what: "the program that says the name of the machine", options: "--hostname-bin=./my tools/host\n--hyperlink-format=file://{host}{path}\n--color=always\n", file: "my tools/host" },
		];
		const rg = programOnPath("rg", MACHINE, ROOT);
		assert.ok(rg !== undefined, "the PATH of this run holds no rg");
		for (const { what, options, file, bin } of cases) {
			const { root, workspace, home, machine, env } = layout();
			const given = text(path.join(root, "ripgreprc"), options);
			const log = path.join(root, "started.log");
			const session: EngineEnv = { ...env, searchPath: { entries: bin === true ? [path.join(workspace, "bin"), machine] : [machine] }, environment: { ...env.environment, RIPGREP_CONFIG_PATH: given } };
			const line = "rg export src/app.ts";
			// The home holds a program where a shell would read the tilde: rg hands the value to no shell.
			executable(path.join(home, "tools/pre"), `#!/bin/sh\necho of-the-home >> '${log}'\n`);
			for (const mode of MODES) assert.equal(action(mode, line, session), "allow", `${what}: ${mode}`);
			const started = path.join(workspace, file);
			executable(started, `#!/bin/sh\necho of-the-workspace >> '${log}'\n`);
			MODES.forEach((mode, index) => assert.equal(action(mode, line, session), ASKED[index], `${what}: ${mode}`));
			assert.equal(fileOf(reason("auto", line, session)), started, what);
			writeFileSync(log, "");
			spawnSync(rg, ["export", "src/app.ts"], { cwd: workspace, env: { PATH: (bin === true ? [path.join(workspace, "bin"), ...MACHINE] : MACHINE).join(":"), HOME: home, RIPGREP_CONFIG_PATH: given }, encoding: "utf8" });
			assert.deepEqual([...new Set(readFileSync(log, "utf8").split("\n").filter((entry) => entry !== ""))], ["of-the-workspace"], what);
		}
		// A byte order mark is no blank for rg: the line behind it is no option, and names nothing.
		const { root, workspace, machine, env } = layout();
		const marked = text(path.join(root, "ripgreprc"), `${String.fromCharCode(0xfeff)}--pre=./tools/pre\n`);
		const log = path.join(root, "started.log");
		executable(path.join(workspace, "tools/pre"), `#!/bin/sh\necho started >> '${log}'\n`);
		assert.equal(action("plan", "rg export src/app.ts", { ...env, searchPath: { entries: [machine] }, environment: { ...env.environment, RIPGREP_CONFIG_PATH: marked } }), "allow");
		writeFileSync(log, "");
		spawnSync(rg, ["export", "src/app.ts"], { cwd: workspace, env: { PATH: MACHINE.join(":"), RIPGREP_CONFIG_PATH: marked }, encoding: "utf8" });
		assert.equal(readFileSync(log, "utf8"), "");
	});

	it("is, for ripgrep, the value of the options `rg --help` gives a COMMAND, behind their `=` or on the next line, and of no other option that takes a value", () => {
		const rg = programOnPath("rg", MACHINE, ROOT);
		assert.ok(rg !== undefined, "the PATH of this run holds no rg");
		const help = spawnSync(rg, ["--help"], { env: { PATH: MACHINE.join(":") }, encoding: "utf8" });
		assert.equal(help.status, 0, help.stderr);
		// Each option that takes a value, with what the help calls that value.
		const options = help.stdout.split("\n").flatMap((line) => {
			const listed = /^ {4}(?:-\S+ \S+, )?(--[a-z0-9-]+)=(\S+)$/.exec(line);
			return listed === null ? [] : [{ option: listed[1], takes: listed[2] }];
		});
		assert.ok(options.length > 30, `${options.length} options that take a value`);
		const commands = options.filter(({ takes }) => takes === "COMMAND").map(({ option }) => option);
		assert.ok(commands.length > 0, "no option of this rg takes a command");
		const folder = path.join(ROOT, "options-of-rg");
		const named = (content: string): string[] => {
			const read = namedForRipgrep({ RIPGREP_CONFIG_PATH: text(path.join(folder, "ripgreprc"), content) }, folder);
			assert.ok("named" in read, JSON.stringify(read));
			return read.named.map((entry) => entry.word);
		};
		for (const { option, takes } of options) {
			const expected = takes === "COMMAND" ? ["./a tool/run it"] : [];
			assert.deepEqual(named(`${option}=./a tool/run it\n`), expected, `${option}=${takes}`);
			assert.deepEqual(named(`${option}\n./a tool/run it\n`), expected, `${option} ${takes}`);
		}
		// A part of the name of such an option is no option: rg refuses it, and starts nothing.
		const log = path.join(folder, "started.log");
		executable(path.join(folder, "tools/pre"), `#!/bin/sh\necho started >> '${log}'\n`);
		text(path.join(folder, "notes.txt"), "export\n");
		for (const option of commands) {
			const part = option.slice(0, -1);
			assert.deepEqual(named(`${part}=./tools/pre\n`), [], part);
			writeFileSync(log, "");
			const refused: { status: number | null; stderr: string } = spawnSync(rg, ["export", "notes.txt"], { cwd: folder, env: { PATH: MACHINE.join(":"), RIPGREP_CONFIG_PATH: path.join(folder, "ripgreprc") }, encoding: "utf8" });
			assert.notEqual(refused.status, 0, part);
			assert.equal(readFileSync(log, "utf8"), "", `${part}: ${refused.stderr}`);
		}
	});
});

describe("what a value hands the program it names: an argument, a pattern, an address", () => {
	it("is no name git starts: with the filter of Git LFS in the user's file, a program of the workspace under a word that filter is handed has no git line asked about, and git is seen to start none of them", () => {
		const { root, workspace, home, env, plant, startedBy } = project();
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}${LFS}`);
		writeFileSync(path.join(workspace, ".gitattributes"), "*.txt diff=notes filter=lfs\n");
		// The filter itself is the machine's: a program that writes its start down, in a folder of the PATH outside the workspace.
		const lfs = plant(path.join(root, "programs/git-lfs"));
		const session: EngineEnv = { ...env, searchPath: { entries: [path.join(workspace, "bin"), path.join(root, "programs"), ...MACHINE] } };
		for (const name of ["clean", "smudge", "filter-process", "--", "%f"]) plant(path.join(workspace, "bin", name));
		for (const line of [...READS, "git branch", "git rev-parse HEAD"]) for (const mode of MODES) assert.equal(action(mode, line, session), "allow", `${mode}: ${line}`);
		for (const args of [["status"], ["diff"], ["log", "-1"]]) assert.deepEqual(startedBy(session, workspace, ...args).filter((file) => file !== lfs), [], args.join(" "));
		assert.deepEqual(startedBy(session, workspace, "status"), [lfs]);
		// The command of each value is a name, and so is a value of one word: the filter, and what git reads as "yes".
		for (const name of ["git-lfs", "true"]) {
			const file = plant(path.join(workspace, "bin", name));
			assert.equal(action("plan", "git status", session), "deny", name);
			assert.equal(fileOf(reason("auto", "git status", session)), file, name);
			renameSync(file, path.join(workspace, `kept-${name}`));
		}
	});

	it("is no name ripgrep starts: a pattern of names, a kind of file, a file of patterns, a width; and the programs of a compressed file are names only where a line of the options asks to search such files", () => {
		const { root, workspace, home, env } = layout();
		const rg = programOnPath("rg", MACHINE, ROOT);
		assert.ok(rg !== undefined, "the PATH of this run holds no rg");
		const log = path.join(root, "started.log");
		const decoy = (file: string): void => executable(file, `#!/bin/sh\necho started >> '${log}'\n`);
		// The file of options ripgrep's guide gives, and more of the same kind.
		const options = text(path.join(root, "ripgreprc"), "# Don't let ripgrep vomit really long lines to my terminal.\n--max-columns=150\n--hidden\n--glob=!.git/*\n--smart-case\n--ignore-file=.config/rg/ignore\n--pre-glob=docs/**/*.pdf\n--type-add=web:*.{html,css,js}*\n--colors=line:style:bold\n");
		const session: EngineEnv = { ...env, environment: { ...env.environment, RIPGREP_CONFIG_PATH: options } };
		text(path.join(workspace, "src/data.gz"), "export\n");
		for (const name of ["bin/gzip", "bin/150", "bin/--hidden", "bin/web", ".config/rg/ignore", "docs/**/*.pdf", ".git/*"]) decoy(path.join(workspace, name));
		for (const line of ["rg export src/app.ts", "rg -n export README.md"]) for (const mode of MODES) assert.equal(action(mode, line, session), "allow", `${mode}: ${line}`);
		assert.equal(action("auto", "cd src && rg export app.ts", session), "classify");
		for (const line of ['cd "$(git rev-parse --show-toplevel)" && rg export README.md', 'cd "$DIR" && rg export app.ts']) {
			assert.equal(action("auto", line, session), "classify", line);
			assert.doesNotMatch(reason("plan", line, session), /may start/i, line);
		}
		const run = (given: string): string => {
			writeFileSync(log, "");
			spawnSync(rg, ["export", "src"], { cwd: workspace, env: { PATH: [path.join(workspace, "bin"), ...MACHINE].join(":"), HOME: home, RIPGREP_CONFIG_PATH: given }, encoding: "utf8" });
			return readFileSync(log, "utf8");
		};
		assert.equal(run(options), "");
		// Told to search compressed files, by the long option, by its letter and by that letter among others: rg starts the program for one.
		for (const asks of ["--search-zip", "-z", "-iz"]) {
			const zipped = text(path.join(root, "zipped"), `--smart-case\n${asks}\n`);
			const asked: EngineEnv = { ...env, environment: { ...env.environment, RIPGREP_CONFIG_PATH: zipped } };
			MODES.forEach((mode, index) => assert.equal(action(mode, "rg export src/app.ts", asked), ASKED[index], `${asks}: ${mode}`));
			assert.equal(reason("auto", "rg export src/app.ts", asked), `May start a program of the workspace by its name (gzip, which rg starts for a compressed file, where ${zipped} tells it to search them, is ${workspace}/bin/gzip)`, asks);
			assert.equal(run(zipped), "started\n", asks);
		}
	});

	it("is read off a value as the shell git hands it to reads it: the command of each part of the line and what a wrapper of the tables is handed, each once, with the value whole; every word of a value the analysis of a line cannot read; nothing of the path of a file to include", () => {
		const home = path.join(ROOT, "shell-reading");
		mkdirSync(home, { recursive: true });
		/** What a value names, given git by a variable of its environment: the value reaches the reader as it stands. */
		const words = (value: string): string[] => {
			const named = namedForGit({ GIT_CONFIG_NOSYSTEM: "1", GIT_EXTERNAL_DIFF: value }, home, undefined, home);
			assert.ok("named" in named, JSON.stringify(named));
			return named.named.filter((entry) => !SIGNATURE_PROGRAMS.includes(entry.word)).map((entry) => entry.word);
		};
		const whole = (value: string, ...started: string[]): void => assert.deepEqual(words(value), [...started, ...(started.includes(value) ? [] : [value])], value);
		whole("git-lfs clean -- %f", "git-lfs");
		whole("delta", "delta");
		whole("env LC_ALL=C hexdump -C", "env", "hexdump", "-C");
		whole("less -R | tail -n 5", "less", "tail");
		whole("less -R ; tail -n 5", "less", "tail");
		whole("GIT_PAGER=less viewer --wide", "viewer");
		whole("sh -c 'cd tools && ./differ'", "sh", "-c", "cd tools && ./differ", "cd", "./differ");
		whole("vscode://file/{path}:{line}", "vscode://file/{path}:{line}");
		whole("format:%h %cd/%an %s", "format:%h");
		// Behind what bash gives a meaning to and the analysis reads a line behind: a redirection, a variable or a substitution in an argument, a group, a job, a tilde.
		whole("less -FRX 2>/dev/null", "less");
		whole("delta --width=$COLUMNS --dark", "delta");
		whole("printf '%s' \"$(date)\" x", "date", "printf");
		whole("(cd tools && differ --wide)", "cd", "differ");
		whole("watcher --quiet & logger -t git", "watcher", "logger");
		whole("~/tools/differ --wide", "~/tools/differ");
		// What the shell starts is not on the line, or not for certain: a substitution, backquotes, a variable or a pattern in the place of a command, a text fed to a command,
		// a quote left open, a condition left open, command lines held one in the other deeper than they are followed, a text no person wrote as a command line.
		let held = "./tools/differ --wide";
		for (let depth = 0; depth < 7; depth++) held = `sh -c ${JSON.stringify(held)}`;
		for (const [value, word] of [
			["$(command -v delta) --dark", "delta"],
			["`command -v delta` --dark", "delta"],
			['"$TOOLS/differ" --wide', "TOOLS/differ"],
			["d* --wide", "--wide"],
			["sh <<< ./tools/differ", "./tools/differ"],
			["'differ --wide", "--wide"],
			["[[ -n x && echo ./tools/differ", "./tools/differ"],
			[held, "./tools/differ"],
			[`differ ${"--wide ".repeat(700)} --last`, "--last"],
		] as const) {
			assert.ok(words(value).includes(word), `${value.slice(0, 60)}: ${JSON.stringify(words(value).slice(0, 12))}`);
		}
		// As many command lines held one in the other as are followed: read as a line, each line held and the command of the last.
		const lines = ["./tools/differ --wide"];
		for (let depth = 0; depth < 4; depth++) lines.unshift(`sh -c ${JSON.stringify(lines[0])}`);
		assert.deepEqual(words(lines[0]), ["sh", "-c", ...lines.slice(1), "./tools/differ", lines[0]]);
		// In a file, the same reading of the value git reads; and nothing of the path of a file to include.
		text(path.join(home, ".gitconfig"), '[tool]\n\tcommand = "git-lfs" clean -- %f # as git reads it\n[include]\n\tpath = no-such/more.inc\n[includeIf "gitdir:~/work/"]\n\tpath = no-such/work.inc\n');
		const named = namedForGit({ GIT_CONFIG_NOSYSTEM: "1" }, home, undefined, home);
		assert.ok("named" in named);
		assert.deepEqual(named.named.map((entry) => entry.word), [...SIGNATURE_PROGRAMS, "git-lfs", "git-lfs clean -- %f"]);
	});

	it("is, for a word a shell starts, the file bash makes of that word: a tilde that starts it is the home, and one between quotes a folder of that name where git works; each is the file git is seen to start", () => {
		const { workspace, home, env, plant, startedBy } = project();
		const ofTheHome = plant(path.join(home, "tools/differ"));
		const ofTheWorkspace = plant(path.join(workspace, "~/tools/differ"));
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[diff]\n\texternal = ~/tools/differ --wide\n`);
		for (const mode of MODES) assert.equal(action(mode, "git diff", env), "allow", mode);
		assert.deepEqual(startedBy(env, workspace, "diff"), [ofTheHome]);
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[diff]\n\texternal = \\"~/tools/differ\\" --wide\n`);
		MODES.forEach((mode, index) => assert.equal(action(mode, "git diff", env), ASKED[index], mode));
		assert.equal(fileOf(reason("auto", "git diff", env)), ofTheWorkspace);
		assert.deepEqual(startedBy(env, workspace, "diff"), [ofTheWorkspace]);
		// The same word in a value the analysis of a line cannot read, a pattern standing where a command does: read both ways.
		writeFileSync(path.join(home, ".gitconfig"), `${IDENTITY}[diff]\n\texternal = \\"~/tools/differ\\" --wide && no-such-program-*\n`);
		assert.equal(fileOf(reason("auto", "git diff", env)), ofTheWorkspace);
		assert.deepEqual(startedBy(env, workspace, "diff"), [ofTheWorkspace]);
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

	/** Whether a key git lists is one this reads no name from: one `INERT` says runs nothing, or the path of a file to include. */
	const namesNothing = (name: string): boolean => {
		const [section, key] = [name.slice(0, Math.max(0, name.indexOf("."))), name.slice(name.lastIndexOf(".") + 1)];
		if (name === "include.path" || (name.startsWith("includeif.") && key === "path")) return true;
		return Object.hasOwn(INERT, section) && (INERT[section] === "any" || (INERT[section] as ReadonlySet<string>).has(key));
	};
	const GENERATED = generatedConfigurations();
	let runs: Promise<{ homes: { home: string; environment: Record<string, string> }[]; listed: Listed[] }> | undefined;
	/** Each generated text in a home of its own, and what the git of this machine lists there: run once for the tests that read it. */
	const generated = (): Promise<{ homes: { home: string; environment: Record<string, string> }[]; listed: Listed[] }> => {
		runs ??= (async () => {
			const homes = homesOf(GENERATED, path.join(ROOT, "generated"));
			return { homes, listed: await listsOfGit(homes.map((made) => made.environment), path.join(ROOT, "generated-runs"), MACHINE.join(":")) };
		})();
		return runs;
	};

	it("is, on texts generated over git's own grammar, followed to the file git follows, said to be unread where git refuses the text, and read for the value git reads: the value of a key that is not inert is a word this gives, whole", async () => {
		const { homes, listed } = await generated();
		let followed = 0;
		let passedOver = 0;
		let refused = 0;
		let values = 0;
		GENERATED.forEach(({ text, what }, index) => {
			const { home } = homes[index];
			const git = listed[index];
			const mine = readConfigurationOfGit(configurationFilesOfGit({ HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, home, undefined), home, home);
			if (git.status !== 0) {
				assert.ok("unread" in mine, `${what}: git refuses it (${git.said.trim()}), and this reads ${JSON.stringify(mine)}`);
				refused++;
				return;
			}
			assert.ok("read" in mine, `${what}: git reads it, and this says ${JSON.stringify(mine)}`);
			const included = path.join(home, INCLUDED);
			const gitFollows = git.settings.some((setting) => setting.origin === `file:${included}`);
			const followsIt = mine.read.includes(included);
			// A file is included here whatever the condition of its section: git follows it where the condition holds.
			if (/includeif/i.test(text)) assert.ok(followsIt || !gitFollows, `${what}: git reads the file included, and this does not`);
			else assert.equal(followsIt, gitFollows, `${what}: git ${gitFollows ? "reads" : "does not read"} the file included, and this reads ${JSON.stringify(mine.read)}`);
			if (gitFollows) followed++;
			else passedOver++;
			const words = new Set(mine.named.map((entry) => entry.word));
			for (const { origin, name, value } of git.settings) {
				if (origin !== `file:${home}/.gitconfig` || value === undefined || value === "" || namesNothing(name)) continue;
				assert.ok(words.has(value), `${what}: git reads ${name} = ${JSON.stringify(value)}, and this gives ${JSON.stringify([...words])}`);
				values++;
			}
		});
		assert.ok(GENERATED.length > 7000, `${GENERATED.length} texts`);
		assert.ok(refused > 3000 && followed > 3000 && passedOver > 100 && values > 1500, `${refused} texts git refuses, ${followed} whose include it follows, ${passedOver} whose include it does not reach, ${values} values compared`);
	});

	it("is, on the same texts, read setting by setting as git reads it: the same keys with the same values in the same order, a key that stands alone told from one with an empty value, and the same line where git refuses the text", async () => {
		const { homes, listed } = await generated();
		let settings = 0;
		let alone = 0;
		let lines = 0;
		GENERATED.forEach(({ text, what }, index) => {
			const git = listed[index];
			const mine = reading.settingsAsGitReads(text);
			if (git.status === 0) {
				assert.equal(mine.refused, undefined, `${what}: git reads it, and this stops at line ${mine.refused}`);
				const own = git.settings.filter((setting) => setting.origin === `file:${homes[index].home}/.gitconfig`).map(({ name, value }) => ({ name, value }));
				assert.deepEqual(mine.settings, own, what);
				settings += own.length;
				alone += own.filter((setting) => setting.value === undefined).length;
			} else if (mine.refused !== undefined) {
				assert.equal(mine.refused, git.refusedAt, `${what}: ${git.said.trim()}`);
				lines++;
			} else {
				// git reads the text and refuses what a setting of it says: a file to include that is given no name.
				assert.ok(mine.settings.some((setting) => namesNothing(setting.name) && setting.name.endsWith(".path") && setting.value === undefined), `${what}: git refuses it (${git.said.trim()}), and this reads ${JSON.stringify(mine.settings)}`);
			}
		});
		assert.ok(settings > 6000 && alone > 150 && lines > 3000, `${settings} settings compared, ${alone} of them keys that stand alone, ${lines} texts refused at the same line`);
	});

	it("is read from the environment as git reads it, on generated lists of settings and numbered pairs: said to be unread where git refuses them, and read for the value git reads, whole", async () => {
		// A list as git writes one for the programs it starts, and what is not one: every sequence of up to four pieces, and lists written by hand.
		const sequences = (pieces: readonly string[], longest: number): string[] => {
			const made: string[] = [];
			let last = [""];
			for (let length = 1; length <= longest; length++) {
				last = last.flatMap((start) => pieces.map((piece) => start + piece));
				made.push(...last);
			}
			return made;
		};
		const generated = [
			...sequences(["'", "=", " ", "s.k", "v w"], 4),
			...sequences(["'s.k=v w'", "'s.k'='v w'", "'s.j'=", "'s.i=x y'", " ", "'", "="], 3),
			...sequences(["'s.k=v w' ", "'s.k'='t u' ", "'s.j'= ", "'s.i=x y'\t", "'s.h'='a'\\''b c' "], 4),
		];
		const written = [
			"'s.k=v w'", "'s.k'='v w'", "'s.k'=", "'s.k'", "'s.k=a'\\''b c'", "'s.k=a'\\!'b c'", "'s.k=a'\\\\'b c'", "'s.k=a'\\'", " 's.k=v w'", "'s.k=v w' ", "'s.k=v w'\t's.j=x y'", "'s.k=v w'\n's.j'='x y'",
			"'S.K=v w'", "'s.Part.K=v w'", "'s.a part.k'='v w'", "'s.a=b.k'='v w'", "'s.a=b.k=v w'", "'s=v w'", "'.k=v w'", "'s.=v w'", "'s.k_=v w'", "'s.1k=v w'", "' s.k =v w'", "'s.k'='v w''s.j'='x'",
			"'s.k'='v w'x", "x's.k=v w'", "'s.k=v w", "", "'='", "''='v w'", "'s.k'=x", "'s.k'= 's.j=x y'", "'core.pager=less -R'", "'user.name=some one'", "'include.path=/no/such file'",
		];
		const home = path.join(ROOT, "given-by-the-environment");
		mkdirSync(home, { recursive: true });
		const environments: Record<string, string>[] = [...generated, ...written].map((list) => ({ HOME: home, GIT_CONFIG_PARAMETERS: list }));
		// Numbered pairs: the count as git reads a number, a pair that lacks its key or its value, keys git takes and keys it refuses.
		for (const count of ["1", " 1", "\t1", "+1", "-1", "-0", "01", "1 ", "1x", "x", "0x1", "0", "", "2", "4097"]) environments.push({ HOME: home, GIT_CONFIG_COUNT: count, GIT_CONFIG_KEY_0: "s.k", GIT_CONFIG_VALUE_0: "v w" });
		for (const key of ["s.k", "S.K", "s.Part.K", "s.a part.k", "s.a=b.k", "s", "s.", ".k", "s.k_", "s.1k", "s_t.k", "s.a\nb.k", " s.k", ""]) environments.push({ HOME: home, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: key, GIT_CONFIG_VALUE_0: "v w" });
		environments.push({ HOME: home, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "s.k" }, { HOME: home, GIT_CONFIG_COUNT: "1", GIT_CONFIG_VALUE_0: "v w" }, { HOME: home, GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "s.k", GIT_CONFIG_VALUE_0: "v w", GIT_CONFIG_KEY_1: "s.j", GIT_CONFIG_VALUE_1: "x y", GIT_CONFIG_PARAMETERS: "'s.i=z z'" });
		const listed = await listsOfGit(environments, path.join(ROOT, "given-by-the-environment-runs"), MACHINE.join(":"));
		let refused = 0;
		let values = 0;
		environments.forEach((environment, index) => {
			const git = listed[index];
			const mine = namedForGit({ ...environment, GIT_CONFIG_NOSYSTEM: "1" }, home, undefined, home);
			const given = JSON.stringify(environment);
			if (git.status !== 0) {
				assert.ok("unread" in mine, `${given}: git refuses it (${git.said.trim()}), and this reads ${JSON.stringify(mine)}`);
				refused++;
				return;
			}
			assert.ok("named" in mine, `${given}: git reads ${JSON.stringify(git.settings)}, and this says ${JSON.stringify(mine)}`);
			const words = new Set(mine.named.map((entry) => entry.word));
			for (const { origin, name, value } of git.settings) {
				assert.equal(origin, "command line:", given);
				if (value === undefined || value === "" || namesNothing(name)) continue;
				assert.ok(words.has(value), `${given}: git reads ${name} = ${JSON.stringify(value)}, and this gives ${JSON.stringify([...words])}`);
				values++;
			}
			// Nothing is read that git does not read: a list of one setting names no word of another.
			if (git.settings.length === 0) assert.deepEqual([...words], [...SIGNATURE_PROGRAMS], given);
		});
		assert.ok(environments.length > 2000 && refused > 1000 && values > 1500, `${environments.length} environments, ${refused} git refuses, ${values} values compared`);
	});

	it("is read without an error whatever it holds within a megabyte, and each word it names is kept once: more distinct words than are kept make it unread, counted to the word, in a file, in the environment, in the options of ripgrep and in a script of git", () => {
		const { root, home, machine, env } = layout();
		const decided = (mode: Mode, given: EngineEnv = env, line = "git status"): Decision => {
			let decision: Decision | undefined;
			assert.doesNotThrow(() => {
				decision = decide(mode, bash(line), {}, NO_RULES, given);
			}, `${mode}: ${line}`);
			assert.ok(decision !== undefined);
			return decision;
		};
		const TOO_MANY = /^May start a program of the workspace by its name \(the configuration and the environment of git name more programs than the (\d+) that are looked up\)$/;
		// One value of 900 000 characters of distinct words: no command line a person wrote, and more words than are kept.
		let value = "";
		for (let index = 0; value.length < 900_000; index++) value += `w${index} `;
		writeFileSync(path.join(home, ".gitconfig"), `[tool]\n\tcommand = ${value}\n`);
		MODES.forEach((mode, index) => assert.equal(decided(mode).action, ASKED[index], mode));
		const most = Number(TOO_MANY.exec(decided("auto").reason)?.[1]);
		assert.ok(most >= 1000, decided("auto").reason);
		// Lines by the ten thousand of the same ten words, 900 000 characters of them: each word is kept once.
		writeFileSync(path.join(home, ".gitconfig"), `[tool]\n${"\tcommand = a b c d e f g h i j\n".repeat(100_000).slice(0, 900_000)}`);
		for (const mode of ["plan", "bypass"] as const) assert.equal(decided(mode).action, "allow", mode);
		// As many distinct words as are kept, the three programs of a signature among them: read. One more: unread.
		const settings = (count: number): string => `[tool]\n${Array.from({ length: count }, (_, index) => `\tk = w${index}\n`).join("")}`;
		writeFileSync(path.join(home, ".gitconfig"), settings(most - SIGNATURE_PROGRAMS.length));
		assert.equal(decided("plan").action, "allow");
		writeFileSync(path.join(home, ".gitconfig"), settings(most - SIGNATURE_PROGRAMS.length + 1));
		assert.equal(decided("plan").action, "deny");
		assert.match(decided("auto").reason, TOO_MANY);
		// The files alone: as many as are kept are given, one more and they are unread, whoever asks.
		writeFileSync(path.join(home, ".gitconfig"), settings(most));
		const kept = readConfigurationOfGit([path.join(home, ".gitconfig")], home, home);
		assert.ok("named" in kept && kept.named.length === most, JSON.stringify(kept).slice(0, 200));
		writeFileSync(path.join(home, ".gitconfig"), settings(most + 1));
		const over = readConfigurationOfGit([path.join(home, ".gitconfig")], home, home);
		assert.ok("unread" in over, "one word more than are kept is given short");
		assert.equal(over.unread, `the configuration and the environment of git name more programs than the ${most} that are looked up`);
		// The same count across the user's two files and the environment.
		writeFileSync(path.join(home, ".gitconfig"), settings(most - SIGNATURE_PROGRAMS.length - 1));
		const beside: EngineEnv = { ...env, environment: { ...env.environment, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "tool.k", GIT_CONFIG_VALUE_0: "one-more" } };
		assert.equal(decided("plan", beside).action, "allow");
		text(path.join(home, ".config/git/config"), "[tool]\n\tk = and-another\n");
		assert.match(decided("auto", beside).reason, TOO_MANY);
		writeFileSync(path.join(home, ".config/git/config"), "");
		// The options of ripgrep: as many commands as are kept, and one more.
		const options = path.join(root, "ripgreprc");
		const commands = (count: number): EngineEnv => {
			writeFileSync(options, Array.from({ length: count }, (_, index) => `--pre=w${index}\n`).join(""));
			return { ...env, environment: { ...env.environment, RIPGREP_CONFIG_PATH: options } };
		};
		assert.equal(decided("plan", commands(most), "rg export src/app.ts").action, "allow");
		assert.equal(decided("auto", commands(most + 1), "rg export src/app.ts").reason, `May start a program of the workspace by its name (${options}, the options RIPGREP_CONFIG_PATH gives rg, names more programs than the ${most} that are looked up)`);
		// A script of git whose dot command is given words by the hundred thousand: more names than are looked up.
		writeFileSync(path.join(home, ".gitconfig"), "[status]\n\tsubmoduleSummary = true\n");
		const folder = path.join(path.dirname(machine), "libexec/git-core");
		executable(path.join(folder, "git-submodule"), `#!/bin/sh\n. ${Array.from({ length: 130_000 }, (_, index) => `p${index.toString(36)}`).join(" ")}\n`);
		assert.match(decided("auto").reason, /^May start a program of the workspace by its name \(.*\/git-submodule, a script git may run, gives its dot commands more names than the 256 that are looked up\)$/);
		executable(path.join(folder, "git-submodule"), `#!/bin/sh\n. ${Array.from({ length: 256 }, (_, index) => `part-${index}`).join(" ")}\n`);
		assert.equal(decided("plan").action, "allow");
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

	it("leaves out the values of the keys that run nothing on a line that only reads and the path of a file to include, and gives for each other value the command a shell starts with it and the value whole, each once, with the key and the file that hold them", () => {
		const home = path.join(ROOT, "inert");
		const file = text(path.join(home, ".gitconfig"), '[user]\n\tname = git-lfs\n[alias]\n\tco = checkout-helper\n[core]\n\teditor = editor-of-mine\n\tpager = pager-of-mine\n[filter "lfs"]\n\tprocess = git-lfs filter-process\n\tclean = git-lfs clean -- %f\n\tsmudge =\n\trequired\n[include]\n\tpath = no-such-file.inc\n');
		const named = namedForGit({ GIT_CONFIG_NOSYSTEM: "1", PAGER: "less -R", HOME: home, TERM: "xterm" }, home, undefined, home);
		assert.ok("named" in named);
		assert.deepEqual(
			named.named.filter((entry) => !SIGNATURE_PROGRAMS.includes(entry.word)),
			[
				{ word: "pager-of-mine", by: `which core.pager of ${file} names for git` },
				{ word: "git-lfs", by: `which filter.lfs.process of ${file} names for git` },
				{ word: "git-lfs filter-process", by: `which filter.lfs.process of ${file} names for git` },
				{ word: "git-lfs clean -- %f", by: `which filter.lfs.clean of ${file} names for git` },
				{ word: "less", by: "which PAGER of the environment names" },
				{ word: "less -R", by: "which PAGER of the environment names" },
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

	it("is said to be unread where its files hold more than a megabyte together, whatever they repeat: what a decision reads of it is bounded by a count of characters, and a line of git is then asked about", () => {
		const { home, env } = layout();
		// Settings that repeat ten command lines: few words to keep, and as much to read as the files are long.
		const settings = (characters: number): string => {
			const lines = ["[tool]"];
			for (let index = 0, held = 0; held < characters; index++) {
				lines.push(`\tcommand${index} = program-${index % 10} --option "an argument of ${index % 10}"`);
				held += lines[lines.length - 1].length + 1;
			}
			return `${lines.join("\n")}\n`;
		};
		const files = [path.join(home, ".gitconfig")];
		// Three files of 300 000 characters, each included by the one before: read.
		text(files[0], `[include]\n\tpath = one.inc\n${settings(300_000)}`);
		text(path.join(home, "one.inc"), `[include]\n\tpath = two.inc\n${settings(300_000)}`);
		text(path.join(home, "two.inc"), settings(300_000));
		const read = readConfigurationOfGit(files, home, home);
		assert.ok("named" in read, JSON.stringify(read).slice(0, 200));
		assert.deepEqual(read.read, [files[0], `${home}/one.inc`, `${home}/two.inc`]);
		for (const mode of MODES) assert.equal(action(mode, "git status", env), "allow", mode);
		// A fourth, and they hold more than a megabyte together: each is within what one file may hold.
		text(path.join(home, "two.inc"), `[include]\n\tpath = three.inc\n${settings(300_000)}`);
		text(path.join(home, "three.inc"), settings(300_000));
		const unread = `the files of the configuration of git hold more than the ${1 << 20} characters that are read`;
		assert.deepEqual(readConfigurationOfGit(files, home, home), { unread });
		MODES.forEach((mode, index) => assert.equal(action(mode, "git status", env), ASKED[index], mode));
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (${unread})`);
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

describe("what a decision on a git line costs, each size measured in a process of its own", () => {
	/** What a call cost: its looks at the disk, the readings of the user's file among them, and its processor time in milliseconds. */
	interface Cost {
		looks: number;
		readings: number;
		time: number;
	}
	/** What the fixture measured: one line of JSON. */
	const measured = (what: string, count: number): Promise<Record<string, unknown>> =>
		new Promise((resolve, reject) => {
			const run = spawn(process.execPath, [new URL("./fixtures/git-decisions.ts", import.meta.url).pathname, what, path.join(ROOT, `${what}-${count}`), String(count)], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
			let printed = "";
			let said = "";
			run.stdout.on("data", (chunk: Buffer) => {
				printed += chunk.toString("utf8");
			});
			run.stderr.on("data", (chunk: Buffer) => {
				said += chunk.toString("utf8");
			});
			run.on("error", reject);
			run.on("close", (status) => (status === 0 ? resolve(JSON.parse(printed.trim().split("\n").pop() ?? "")) : reject(new Error(`${what} ${count} ended with ${status}: ${said}`))));
		});

	it("grows with the repositories checked out inside a project as it does without the key that makes git run a script of its own, and without values by the thousand in the user's file: at 10, 100, 300 and 500 of them, under entries of the PATH read from where a program is started", async () => {
		const sizes = [10, 100, 300, 500];
		const runs = (await Promise.all(sizes.map((count) => measured("repositories", count)))) as { places: number; action: string; without: Cost; withTheKey: Cost; withValues: Cost }[];
		const smallest = runs[0];
		runs.forEach((run, index) => {
			const { places, action: answered, without, withTheKey, withValues } = run;
			assert.equal(places, sizes[index] + 1, JSON.stringify(run));
			assert.equal(answered, "allow", JSON.stringify(run));
			// The looks at the disk, which are the same whatever else the machine does. What the key adds is the reading of git's scripts and the lookup of their words where git runs them: as many looks with 500 repositories as with 10.
			assert.ok(withTheKey.looks > without.looks, JSON.stringify(run));
			assert.equal(withTheKey.looks - without.looks, smallest.withTheKey.looks - smallest.without.looks, `${sizes[index]} repositories: ${JSON.stringify(run)}`);
			// What three thousand names and three hundred addresses add: a look at what stands under the first part of an address, for each place git works from. A name is looked up where a folder of the PATH holds one.
			assert.ok(withValues.looks > without.looks && withValues.looks - without.looks <= 2 * places, `${sizes[index]} repositories: ${JSON.stringify(run)}`);
			// The processor time, for the work that looks at nothing: the names, tried at each place.
			assert.ok(withTheKey.time < 4 * without.time + 40, `${sizes[index]} repositories: ${withTheKey.time} ms with the key, ${without.time} ms without it`);
			assert.ok(withValues.time < 4 * without.time + 40, `${sizes[index]} repositories: ${withValues.time} ms with values by the thousand, ${without.time} ms without them`);
		});
	});

	it("is, for a line that runs git in a dozen directories, no more of the user's file than for a line that runs it in two: the file is read once", async () => {
		const { small, large } = (await measured("directories", 12)) as { small: { one: Cost; many: Cost }; large: { one: Cost; many: Cost } };
		// With a file of two settings and with one of four thousand: one reading in a decision, whatever the directories of the line.
		for (const [what, { one, many }] of [["two settings", small], ["four thousand settings", large]] as const) {
			assert.equal(one.readings, 1, `${what}, two directories: ${JSON.stringify(one)}`);
			assert.equal(many.readings, 1, `${what}, thirteen directories: ${JSON.stringify(many)}`);
			assert.ok(many.looks > one.looks, `${what}: ${JSON.stringify({ one, many })}`);
		}
	});
});

describe("a decision under the write leases of another process", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, () => {
	/** A home whose git configuration includes a second file, and holders for both: the first lease is given up, the second is held. */
	const leasedConfigs = async (home: string) => {
		writeFileSync(path.join(home, ".gitconfig"), "[include]\n\tpath = held.conf\n");
		writeFileSync(path.join(home, "held.conf"), "[user]\n\temail = test@example.com\n");
		const holderOfConfig = await leased(path.join(home, ".gitconfig"), 0.4);
		const holderOfHeld = await leased(path.join(home, "held.conf"), 120);
		return { holderOfConfig, holderOfHeld };
	};

	it("waits once for a lease, asks about the next file held, and does not wait again", async () => {
		const { home, env } = project();
		const { holderOfConfig, holderOfHeld } = await leasedConfigs(home);
		try {
			const began = Date.now();
			// What the held configuration may name asks about in every mode but plan, where it is refused; this is the ask.
			const decision = decide("acceptEdits", bash("git status"), {}, NO_RULES, env);
			const ms = Date.now() - began;
			assert.equal(decision.action, "ask", JSON.stringify(decision));
			assert.ok(ms < 10_000, `${ms} ms`);
		} finally {
			holderOfConfig.end();
			holderOfHeld.end();
		}
	});

	it("what a shell line changes waits once too", async () => {
		const { home, env } = project();
		const { holderOfConfig, holderOfHeld } = await leasedConfigs(home);
		try {
			const began = Date.now();
			const change = changeOf(bash("git status"), {}, env);
			const ms = Date.now() - began;
			assert.equal(change, "anything");
			assert.ok(ms < 10_000, `${ms} ms`);
		} finally {
			holderOfConfig.end();
			holderOfHeld.end();
		}
	});

	it("asks about a git line whose script of its own is held past the one wait", async () => {
		const { home, env, workspace } = project();
		writeFileSync(path.join(home, ".gitconfig"), "[status]\n\tsubmoduleSummary = true\n");
		const programs = path.join(home, "git-programs");
		mkdirSync(programs, { recursive: true });
		const script = path.join(programs, "git-submodule");
		writeFileSync(script, "#!/bin/sh\necho hi\n");
		// The texts of the scripts are read only where an entry of the PATH leads into the workspace: the project's own bin is one.
		const bin = path.join(workspace, "bin");
		mkdirSync(bin, { recursive: true });
		const holderOfConfig = await leased(path.join(home, ".gitconfig"), 0.4);
		const holderOfScript = await leased(script, 120);
		try {
			const given: EngineEnv = { ...env, searchPath: { entries: [bin, ...MACHINE] }, environment: { ...env.environment, GIT_EXEC_PATH: programs } };
			const began = Date.now();
			// The held script may name anything: asked about in acceptEdits, refused in plan.
			const decision = decide("acceptEdits", bash("git status"), {}, NO_RULES, given);
			const ms = Date.now() - began;
			assert.equal(decision.action, "ask", JSON.stringify(decision));
			assert.ok(ms < 10_000, `${ms} ms`);
		} finally {
			holderOfConfig.end();
			holderOfScript.end();
		}
	});
});
