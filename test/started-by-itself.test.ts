/**
 * The names a program of the tables starts by itself, with no word of a line to show them:
 * what git starts for a filter, a signature or a diff, what ripgrep hands a file to. The
 * decisions are taken on real files, in a home and a workspace of the test's own; the reading
 * of the configuration is held against `git config --list --show-origin`, the cutting of a
 * value into words against both bash, and the two lists of names against git and ripgrep.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { type Decision, decide, type EngineEnv, type Mode, MODES } from "../extensions/permissions/engine.ts";
import { INERT } from "../extensions/permissions/git-repository.ts";
import type { RuleSet, ToolCall } from "../extensions/permissions/rules.ts";
import { programOnPath } from "../extensions/permissions/search-path.ts";
import { configurationFilesOfGit, DECOMPRESSION_PROGRAMS, namedForGit, namedForRipgrep, readConfigurationOfGit, SIGNATURE_PROGRAMS, wordsAsBashCuts } from "../extensions/permissions/started-by-itself.ts";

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

	it("is not asked about, and nothing of the configuration is read, where no entry of the PATH may lead into the workspace: the names are the machine's", () => {
		const { workspace, home, machine, env } = layout();
		writeFileSync(path.join(home, ".gitconfig"), LFS);
		// A program under such a name in a folder of the workspace the PATH does not name.
		executable(path.join(workspace, "tools/git-lfs"));
		executable(path.join(workspace, "tools/gpg"));
		const outside: EngineEnv = { ...env, searchPath: { entries: [machine] } };
		for (const line of READS) for (const mode of MODES) assert.equal(action(mode, line, outside), "allow", `${mode}: ${line}`);
		// A configuration that cannot be read is not looked at there, and is said where the PATH leads into the workspace.
		mkdirSync(path.join(home, ".config/git/config"), { recursive: true });
		assert.equal(action("plan", "git status", outside), "allow");
		assert.equal(reason("auto", "git status", env), `May start a program of the workspace by its name (${home}/.config/git/config, a configuration git reads, cannot be read: not a regular file)`);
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
