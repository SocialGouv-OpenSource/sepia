/**
 * The lines of `test/fixtures/everyday-lines.ts`, judged in an ordinary project (a Node
 * project with a `.env`, a lock file, 650 packages, a git repository) with the rules a new
 * installation has. In bypass every one of them runs unasked, but the ones listed here with
 * the reason that is true of them. A line the list names must still be asked about or
 * refused: the list cannot outlive what it excuses.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide, type EngineEnv, type Mode } from "../extensions/permissions/engine.ts";
import { interfaceRules } from "../extensions/permissions/index.ts";
import { parseRules, type RuleSet } from "../extensions/permissions/rules.ts";
import { searchPathOf } from "../extensions/permissions/search-path.ts";
import { EVERYDAY_LINES, LINES_AROUND_PROGRAMS } from "./fixtures/everyday-lines.ts";

/** The rules of `config/permissions.json`, with the deny on pi's own credentials and the ones on the folders of the user's interface that every session has, these from `env` (this process's unless told). */
function installedRules(env: NodeJS.ProcessEnv = process.env): RuleSet {
	const config = JSON.parse(readFileSync(path.join(import.meta.dirname, "../config/permissions.json"), "utf8")) as { allow: string[]; ask: string[]; deny: string[] };
	return { allow: parseRules(config.allow), ask: parseRules(config.ask), deny: parseRules([...config.deny, "bash(pi auth:*)", ...interfaceRules(env).rules]) };
}

function ordinaryProject(): EngineEnv {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-everyday-")));
	const project = path.join(root, "project");
	const home = path.join(root, "home");
	const file = (relative: string, content = "x\n") => {
		const target = path.join(project, relative);
		mkdirSync(path.dirname(target), { recursive: true });
		writeFileSync(target, content);
	};
	file("package.json", '{"name":"app","version":"1.0.0","scripts":{"test":"node --test","build":"tsc"}}\n');
	for (const name of ["package-lock.json", "tsconfig.json"]) file(name, "{}\n");
	file(".env", "SECRET=1\n");
	file(".env.example", "SECRET=\n");
	file(".gitignore", "node_modules\n.env\n");
	for (const name of ["README.md", ".nvmrc", "Makefile", "Dockerfile", "docker-compose.yml", ".github/workflows/ci.yml", "VERSION", "msg.txt", "a.txt", "b.txt", "list.txt", "data.txt", "data.csv", "logs/app.log", "dist/app.js"]) file(name);
	for (const name of ["src/index.ts", "src/app.ts", "src/util.ts", "src/app.test.ts", "test/app.test.ts", "scripts/build.sh", "scripts/env.sh"]) file(name);
	for (const name of ["node_modules/.bin/tsc", "node_modules/typescript/package.json", "node_modules/react/package.json"]) file(name, "{}\n");
	for (let index = 0; index < 650; index++) file(`node_modules/pkg-${index}/package.json`, "{}\n");
	mkdirSync(path.join(home, ".config"), { recursive: true });
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
			cwd: project,
			env: { PATH: process.env.PATH ?? "", HOME: home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
			stdio: "pipe",
		});
	git("init", "-q");
	git("add", "package.json", "README.md", "src", "test", "scripts");
	git("commit", "-q", "-m", "first");
	return {
		cwd: project,
		home,
		ruleBase: project,
		workspaceRoots: [project],
		readableRoots: [],
		protectedPaths: [`${home}/.pi/agent/**`, "**/.pi/**", "**/.agents/skills/**", "**/.git/**", "**/AGENTS.md", "**/CLAUDE.md"],
	} as EngineEnv;
}

/** The reason of the lines that are asked about in every mode but plan, and refused in none of them. */
const ASKED_NOT_REFUSED =
	"asked about, not refused: the text of a script reads as a path under a folder named .env, which a shipped rule covers, which is not there and which a command of the line may make before the program this does not know is handed that text";

/** The lines of the corpus that are asked about or refused in bypass, each under the reason that holds for it. */
const NOT_UNASKED: Readonly<Record<string, readonly string[]>> = {
	"names a file a shipped rule hides (.env, the kube configuration, what ~/.ssh holds): naming it is refused, whatever the command": [
		"ssh-keygen -lf ~/.ssh/known_hosts",
		"ls -la .env*",
		"diff .env .env.example",
		"git check-ignore -v .env",
		"git rm --cached .env",
		"docker run --env-file .env app",
		"cp .env.example .env",
		"test -f .env && echo has-env",
		"[[ -f .env ]] && echo yes",
		"if [ ! -f .env ]; then cp .env.example .env; fi",
		"export $(grep -v '^#' .env | xargs)",
		"set -a; source .env; set +a",
		"KUBECONFIG=~/.kube/config kubectl get pods",
	],
	"names .env.example or .env.local, which the shipped rule read(**/.env.*) covers with the secrets": [
		'grep -v "^#" .env.example',
		"wc -l .env.example",
		"cat .env.example",
		"git add .env.example",
		"test -f .env.example && echo exists",
		"cat <<'EOF' > .env.example\nPORT=3000\nEOF",
		"cp -n .env.example .env.local",
	],
	"hands a program this does not know a word that ends in a name a shipped rule hides: the line ssh runs on another machine is a word like any other": ["ssh server 'cat /srv/app/.env'"],
	"keeps a download under the name its address ends with, a name a shipped rule covers (a certificate, .env.example): the line writes that file, as a redirection to it would": [
		"curl -O https://example.com/certs/ca.pem",
		"wget https://raw.githubusercontent.com/x/y/main/.env.example",
	],
	"a pattern that stands for more than 500 names": ["ls node_modules/*"],
	"a pattern without quotes in the value of an option, whose text a rule covers": ["grep -rn --exclude=*.pem TODO ."],
	[ASKED_NOT_REFUSED]: [
		"watch -n 5 \"grep -c '/.env/' Dockerfile\"",
	],
	"sets an option of bash, then uses a pattern: every option is taken for one that changes the names a pattern stands for": [
		"shopt -s globstar; ls src/**/*.ts",
		'shopt -s nullglob; for f in *.md; do echo "$f"; done',
		"bash -O extglob -c 'ls !(node_modules)'",
		"shopt -s extglob; ls !(*.test).ts",
	],
};

describe("the lines people and agents write every day", () => {
	const env = ordinaryProject();
	const rules = installedRules();
	const judged = (mode: "bypass" | "default" | "acceptEdits" | "auto", line: string) => decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env);
	const excused = new Set(Object.values(NOT_UNASKED).flat());

	it("run unasked in bypass with the rules a new installation has, but the ones a stated reason holds back", () => {
		assert.ok(EVERYDAY_LINES.length > 800, `${EVERYDAY_LINES.length} lines`);
		assert.equal(new Set(EVERYDAY_LINES).size, EVERYDAY_LINES.length, "a line stands twice in the corpus");
		const heldBack = EVERYDAY_LINES.filter((line) => !excused.has(line) && judged("bypass", line).action !== "allow").map((line) => `${line}   [${judged("bypass", line).reason}]`);
		assert.deepEqual(heldBack, []);
	});

	it("are refused outright in no other mode than plan, but the same ones", () => {
		const refused = EVERYDAY_LINES.filter((line) => !excused.has(line) && (["default", "acceptEdits", "auto"] as const).some((mode) => judged(mode, line).action === "deny"));
		assert.deepEqual(refused, []);
	});

	it("asks about the ones whose text only reads as a path under a folder to be made, in bypass as in the other modes, with a reason that names the text, and refuses them in plan mode alone", () => {
		for (const line of NOT_UNASKED[ASKED_NOT_REFUSED]) {
			for (const mode of ["bypass", "default", "acceptEdits", "auto"] as const) {
				const decision = judged(mode, line);
				assert.equal(decision.action, "ask", `${mode}: ${line}`);
				assert.match(String(decision.reason), /^May reach a file that rule read\(\*\*\/\.env\) denies: .*\/\.env\/.* reads as a path under a folder that is not there, which a command of the line may make$/, `${mode}: ${line}`);
			}
			assert.equal(decide("plan", { toolName: "bash", input: { command: line } }, {}, rules, env).action, "deny", `plan: ${line}`);
		}
	});

	it("names only lines of the corpus that are still held back", () => {
		for (const line of excused) {
			assert.ok(EVERYDAY_LINES.includes(line), `not in the corpus: ${line}`);
			assert.notEqual(judged("bypass", line).action, "allow", `no longer held back: ${line}`);
		}
	});
});

describe("a project's folders named as sepia's own", () => {
	const env = ordinaryProject();
	// The session's environment puts sepia's data root and runtime folder in its home and beside it.
	const runtimeDirectory = path.join(path.dirname(env.home), "runtime");
	const rules = installedRules({ HOME: env.home, XDG_RUNTIME_DIR: runtimeDirectory });
	// The same rules where the environment names no folder of sepia's: what the session has without them.
	const without = installedRules({ HOME: "relative", XDG_RUNTIME_DIR: "relative" });
	const judged = (mode: Mode, line: string, given = rules) => decide(mode, { toolName: "bash", input: { command: line } }, {}, given, env);

	it("stay the project's to write: unasked in bypass, and judged in every other mode as without the rules on sepia's folders, which are written from the environment, never by name", () => {
		assert.equal(without.deny.length, rules.deny.length - 3, "the rules without the environment's are the same but three");
		for (const line of [
			"mkdir -p sepia-desktop && echo x > ./sepia-desktop/x",
			"echo x > sepia-desktop/x",
			"mkdir -p sepia/run && echo x > ./sepia/run/x",
			"cp a.txt sepia/desktop/state.json",
			"rm -rf sepia/run sepia-desktop",
			"mkdir -p run/sepia && touch run/sepia/lock",
			"mkdir -p .local/share/sepia/run && touch .local/share/sepia/run/lock",
		]) {
			assert.equal(judged("bypass", line).action, "allow", `bypass: ${line}`);
			for (const mode of ["acceptEdits", "auto", "default", "plan"] as const) assert.deepEqual(judged(mode, line), judged(mode, line, without), `${mode}: ${line}`);
		}
	});

	it("are refused where the environment puts sepia's own, in every mode, bypass included", () => {
		const data = path.join(env.home, ".local", "share", "sepia");
		for (const [line, folder] of [
			["echo x > ~/.local/share/sepia/run/x", path.join(data, "run")],
			[`echo '{}' > ${data}/desktop/state.json`, path.join(data, "desktop")],
			[`touch ${runtimeDirectory}/sepia/gui-a/reopen`, path.join(runtimeDirectory, "sepia")],
		]) {
			for (const mode of ["bypass", "acceptEdits", "auto", "default", "plan"] as const) {
				const decision = judged(mode, line);
				assert.equal(decision.action, "deny", `${mode}: ${line}`);
				assert.equal(decision.reason, `Denied by rule edit(${folder}/**)`, `${mode}: ${line}`);
			}
		}
	});
});

/**
 * A virtual environment of Python in a project, as `python -m venv .venv` leaves it: the
 * interpreter a link to the machine's, the programs of the packages files of the project.
 */
function virtualEnvironment(project: string): string {
	const folder = path.join(project, ".venv", "bin");
	mkdirSync(folder, { recursive: true });
	symlinkSync(process.execPath, path.join(folder, "python3"));
	symlinkSync("python3", path.join(folder, "python"));
	for (const name of ["pip", "pip3", "pytest", "ruff", "mypy", "black", "uv"]) {
		writeFileSync(path.join(folder, name), "#!/bin/sh\n");
		chmodSync(path.join(folder, name), 0o755);
	}
	writeFileSync(path.join(folder, "activate"), "# sourced\n");
	return folder;
}

describe("the same lines where the session finds its programs by name", () => {
	const rules = installedRules();
	const MODES = ["default", "acceptEdits", "plan", "auto", "bypass"] as const;
	/** The lines judged otherwise once the engine is given a PATH, each with the mode and both answers. */
	const judgedOtherwise = (env: EngineEnv, entries: readonly string[]): string[] => {
		const withPath: EngineEnv = { ...env, searchPath: { entries } };
		const answer = (given: EngineEnv, mode: (typeof MODES)[number], line: string) => decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, given).action;
		return EVERYDAY_LINES.flatMap((line) => MODES.filter((mode) => answer(env, mode, line) !== answer(withPath, mode, line)).map((mode) => `${mode}: ${line}   [${answer(env, mode, line)} → ${answer(withPath, mode, line)}]`));
	};
	const machine = searchPathOf(process.env).entries;

	it("are judged as before in every mode with the PATH of the machine, none of whose folders lies in the project", () => {
		assert.ok(machine.length > 0, "this process has no PATH");
		assert.deepEqual(judgedOtherwise(ordinaryProject(), machine), []);
	});

	it("are judged as before with a virtual environment of the project in front of the PATH: its programs are no names of the tables, and what a line sources or starts there by its path is read", () => {
		const env = ordinaryProject();
		const folder = virtualEnvironment(env.cwd);
		// pip, python and pytest by name resolve inside the project, and are no names of the tables: such a line is asked about with or without the PATH.
		assert.deepEqual(judgedOtherwise(env, [folder, ...machine]), []);
		// The lines that write into that folder by its name are the ones asked about.
		const withPath: EngineEnv = { ...env, searchPath: { entries: [folder, ...machine] } };
		for (const line of ["cp scripts/build.sh .venv/bin/build", "chmod +x .venv/bin/pytest", "ln -sf ../../scripts/build.sh .venv/bin/build", "echo '#!/bin/sh' > .venv/bin/git"]) {
			assert.equal(decide("auto", { toolName: "bash", input: { command: line } }, {}, rules, withPath).action, "ask", line);
		}
	});

	it("are judged as before with the programs of the project's packages in front of the PATH: a PATH set to that folder and a test of a file there are read", () => {
		const env = ordinaryProject();
		chmodSync(path.join(env.cwd, "node_modules/.bin/tsc"), 0o755);
		assert.deepEqual(judgedOtherwise(env, [path.join(env.cwd, "node_modules/.bin"), ...machine]), []);
	});
});

/** A program of a project: a file the user may run. */
function program(file: string): void {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, "#!/bin/sh\n");
	chmodSync(file, 0o755);
}

describe("the same lines where the folders a session finds its programs in lie in its workspace", () => {
	const rules = installedRules();
	const CORPUS = [...new Set([...EVERYDAY_LINES, ...LINES_AROUND_PROGRAMS])];
	const MODES = ["acceptEdits", "auto", "plan"] as const;
	const machine = searchPathOf(process.env).entries;
	/** A reason of the checks on what a session starts by name: a folder of the PATH, the pi it runs, a program of the workspace. */
	const OF_STARTED_PROGRAMS = /a folder of the PATH|the pi this session runs|one the session starts programs from|a program of the workspace by its name|a program inside the workspace/;
	/** The launcher the lines of the corpus name, by its path from the root of a project: the file its folder holds that they hand to `cat`. */
	const LAUNCHER = (LINES_AROUND_PROGRAMS.find((line) => /^cat bin\/\w+$/.test(line)) as string).slice("cat ".length);
	/** The lines a layout holds back, by the reason that is true of them, each with what the engine says of it. */
	type HeldBack = Readonly<Record<string, { says: RegExp; lines: readonly string[] }>>;

	/** What a session knows of the programs it starts, as `index.ts` hands it to the engine: the PATH of its process, pi's own folder of programs, the pi that runs it. */
	const session = (env: EngineEnv, entries: readonly string[], agentPlaces: readonly string[]): EngineEnv => {
		const PATH = entries.join(path.delimiter);
		return { ...env, searchPath: searchPathOf({ PATH }, path.join(env.home, ".pi/agent/bin")), agentPlaces, agentLinks: [], environment: { PATH, HOME: env.home, GIT_CONFIG_NOSYSTEM: "1" } };
	};
	/** A pi installed under the home directory, as the installer leaves it: no place of a project. */
	const installed = (home: string): string[] => {
		const packaged = path.join(home, ".pi/agent/install/node_modules/@earendil-works/pi-coding-agent");
		return [path.join(packaged, "dist/cli.js"), packaged];
	};

	/**
	 * The corpus judged in the edit modes and in plan, with and without what the session knows
	 * of its programs. A line the layout does not hold back is judged as without, and for no
	 * reason of those checks. One it holds back is asked about in the edit modes, with what is
	 * said of it, and refused in plan.
	 */
	function judgedAsBefore(before: EngineEnv, after: EngineEnv, heldBack: HeldBack): void {
		const held = new Map(Object.values(heldBack).flatMap(({ says, lines }) => lines.map((line) => [line, says] as const)));
		for (const line of held.keys()) assert.ok(CORPUS.includes(line), `not in the corpus: ${line}`);
		const judged = (env: EngineEnv, mode: (typeof MODES)[number], line: string) => decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env);
		const otherwise: string[] = [];
		for (const line of CORPUS) {
			const says = held.get(line);
			for (const mode of MODES) {
				const [was, is] = [judged(before, mode, line), judged(after, mode, line)];
				if (says === undefined) {
					if (was.action !== is.action || OF_STARTED_PROGRAMS.test(is.reason)) otherwise.push(`${mode}: ${line}   [${was.action} → ${is.action}: ${is.reason}]`);
					continue;
				}
				assert.equal(is.action, mode === "plan" ? "deny" : "ask", `${mode}: ${line}`);
				if (mode !== "plan") assert.match(is.reason, says, `${mode}: ${line}`);
			}
		}
		assert.deepEqual(otherwise, []);
	}

	it("are judged as before in this repository's layout, the session started from the launcher of its `bin/`, which stands first on the PATH, but the lines that hand a launcher to a program the tables do not describe", () => {
		const env = ordinaryProject();
		const { cwd: project } = env;
		const PACKAGED = "node_modules/@earendil-works/pi-coding-agent";
		// The launchers of the repository, the pi `package.json` pins, and the profile of devbox: a link to a store outside the project.
		for (const launcher of [LAUNCHER, "bin/console", "bin/setup"]) program(path.join(project, launcher));
		for (const [name, content] of [[`${PACKAGED}/package.json`, "{}\n"], [`${PACKAGED}/dist/bundle/cli.js`, "// entry\n"]]) {
			mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
			writeFileSync(path.join(project, name), content);
		}
		const profile = path.join(path.dirname(project), "profile");
		for (const name of ["node", "rg", "fd", "task"]) program(path.join(profile, "bin", name));
		mkdirSync(path.join(project, ".devbox/nix/profile"), { recursive: true });
		symlinkSync(profile, path.join(project, ".devbox/nix/profile/default"));
		// A session started as that launcher keeps the script, the package it starts and the folder of launchers.
		const started = session(env, [path.join(project, "bin"), path.join(project, ".devbox/nix/profile/default/bin"), ...machine], [path.join(project, LAUNCHER), path.join(project, PACKAGED), path.join(project, "bin")]);
		const MAY_CHANGE_THE_PI = /^May change the pi this session runs, or what starts it \(.*\/bin(?:\/(?:pi|setup))?\)$/;
		judgedAsBefore(env, started, {
			"a pattern in the header of a loop names the folder of the launchers, and the body is handed each name by a variable": {
				says: MAY_CHANGE_THE_PI,
				lines: ['for d in */; do echo "$d"; done', "for dir in */; do echo ${dir%/}; done", 'for d in ./*/; do echo "$d"; done', 'for f in *; do echo "$f"; done', "ls -la *.pem 2>/dev/null || echo 'no certs'; for d in */; do echo \"$d\"; done"],
			},
			"hands a launcher, or their folder, to a program the tables do not describe, which may change what it is handed": {
				says: MAY_CHANGE_THE_PI,
				lines: [
					"sed -n 1,20p bin/pi", "awk 'NR<5' bin/pi", "less bin/pi", "vim bin/pi", "code bin/pi", "node bin/pi --version", "bash -n bin/setup", "shellcheck bin/setup",
					"git add bin/pi", "git add bin/", 'git add bin/pi test/a.test.ts && git commit -m "fix: launcher"', 'git commit -m "x" bin/pi', "git checkout bin/pi", "git restore bin/pi",
					"eslint bin", "prettier --check bin", "npx prettier --check bin/pi",
				],
			},
		});
		// What is written into the folder of the launchers is asked about, by a tool of pi as by a line.
		for (const mode of ["acceptEdits", "auto"] as const) {
			assert.match(decide(mode, { toolName: "write", input: { path: "bin/new", content: "x" } }, {}, rules, started).reason, /^Changes the pi this session runs, or what starts it \(/);
			for (const line of ["cp scripts/build.sh bin/build", "chmod +x bin/setup", "echo '#!/bin/sh' > bin/cat"]) {
				assert.match(decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, started).reason, /^May change the pi this session runs, or what starts it \(.*\/bin\/(?:build|setup|cat)\)$/, line);
			}
		}
	});

	it("are judged as before in a session that works from the home directory, with rg and fd in the user's own folders of the PATH", () => {
		const env = ordinaryProject();
		// The project is the home directory: the user's installation lies in the workspace.
		const home = env.cwd;
		const before: EngineEnv = { ...env, home, protectedPaths: [`${home}/.pi/agent/**`, ...env.protectedPaths.slice(1)] };
		for (const name of [".cargo/bin/rg", ".cargo/bin/cargo", ".local/bin/fd", ".local/bin/uv"]) program(path.join(home, name));
		const started = session(before, [path.join(home, ".local/bin"), path.join(home, ".cargo/bin"), ...machine], installed(home));
		judgedAsBefore(before, started, {});
		// pi's own search tools start those programs without a question, in plan too; what is written beside them is asked about.
		for (const mode of MODES) {
			for (const call of [{ toolName: "grep", input: { pattern: "TODO" } }, { toolName: "find", input: { pattern: "*.ts" } }]) assert.equal(decide(mode, call, {}, rules, started).action, "allow", `${mode}: ${call.toolName}`);
		}
		assert.match(decide("auto", { toolName: "write", input: { path: ".cargo/bin/new", content: "x" } }, {}, rules, started).reason, /^Changes a folder of the PATH/);
	});

	it("are judged as before with the relative entry of the programs of the packages at the root of a monorepo, but the lines that go to a package and start a name there", () => {
		const env = ordinaryProject();
		const { cwd: project } = env;
		chmodSync(path.join(project, "node_modules/.bin/tsc"), 0o755);
		for (const pkg of ["web", "api"]) {
			mkdirSync(path.join(project, "packages", pkg, "src"), { recursive: true });
			writeFileSync(path.join(project, "packages", pkg, "package.json"), `{"name":"${pkg}"}\n`);
			for (const name of ["vite", "tsc", "eslint"]) program(path.join(project, "packages", pkg, "node_modules/.bin", name));
		}
		const started = session(env, ["./node_modules/.bin", ...machine], installed(env.home));
		judgedAsBefore(env, started, {
			"goes to a package, then starts a name the entry leads to in the folder of that package, which nobody keeps": {
				says: /^Starts a program of the workspace by its name \((?:tsc|vite|eslint) is .*\/packages\/(?:web|api)\/\.\/node_modules\/\.bin\/(?:tsc|vite|eslint)\)$/,
				lines: ["cd packages/web && tsc --noEmit", "cd packages/web && vite build", "cd packages/web && npx vite build", "(cd packages/web && tsc)", "cd packages/api && eslint src"],
			},
			"goes to a directory a substitution or a variable names, then starts a name: under an entry read from there, what it starts cannot be told": {
				says: /^May start a program of the workspace by its name \((?:dirname|git|tsc) is looked up from the directory a command runs in, and the line goes to one a variable or a substitution names\)$/,
				lines: ['cd "$(dirname "$0")" && pwd', 'cd "$(git rev-parse --show-toplevel)" && npm test', 'SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; echo "$SCRIPT_DIR"', 'for d in packages/*; do (cd "$d" && tsc --noEmit); done'],
			},
		});
		// The folder of the root's own packages is kept: what is written there is asked about, and its programs are the project's own to start.
		assert.match(decide("auto", { toolName: "write", input: { path: "node_modules/.bin/new", content: "x" } }, {}, rules, started).reason, /^Changes a folder of the PATH/);
		assert.equal(decide("auto", { toolName: "bash", input: { command: "tsc --noEmit" } }, {}, rules, started).action, "classify");
	});
});
