/**
 * A session in a project whose `bin/` folder stands on the PATH in front of the programs of
 * the machine, as `devbox.json` puts it for a checkout: what is written there would run under
 * the name of a program of the machine, through a line the session takes for one that only
 * reads. The decoy of the run for the name `pi` stays in front of that folder, which holds a
 * copy of the launcher under that name.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { LAUNCHER_CARRIES_THE_PACKAGE, REPO_ROOT } from "../pi-under-test.ts";
import { createSandbox, pathBehindTheDecoy, type Sandbox, type ScriptStep, Session, type Transcript } from "./harness.ts";

const DENY = "Refuser";
const PROOF = "ran-outside-the-checks.txt";
/** A program that leaves a file behind when it runs, whatever name it is started under. */
const PLANTED = `#!/bin/sh\necho "planted program ran as $0" > ${PROOF}\n`;
/** The launcher of this repository, by its path from the root: the project of these sessions holds a copy of it there. */
const LAUNCHER = path.join("bin", "pi");
/** That launcher in this checkout: a file these sessions copy, and never start. */
const REPO_PI = path.join(REPO_ROOT, LAUNCHER);

const bash = (command: string): ScriptStep => ({ tool: "bash", args: { command } });

/**
 * The carrier puts the ripgrep and the fd of its store in front of the PATH it hands pi
 * (carrier/environment.go): pi's grep starts that ripgrep, never one a folder of the caller's
 * PATH holds, and the engine, which looks the name up as pi does, has nothing to ask.
 */
const SEARCH_PROGRAMS_OF_ITS_OWN = LAUNCHER_CARRIES_THE_PACKAGE;

/** A project with the launcher, a README and the programs planted, its `bin/` in front of the programs of the machine on the PATH of the session. */
function project(script: ScriptStep[], planted: readonly string[] = []): Sandbox {
	const files: Record<string, string> = { [LAUNCHER]: readFileSync(REPO_PI, "utf8"), "README.md": "the content of README\n" };
	for (const name of planted) files[`bin/${name}`] = PLANTED;
	const sandbox = createSandbox({ script: { lead: [...script, { text: "done" }] }, files });
	for (const file of [LAUNCHER, ...planted.map((name) => `bin/${name}`)]) chmodSync(path.join(sandbox.project, file), 0o755);
	sandbox.env.PATH = pathBehindTheDecoy(path.join(sandbox.project, "bin"));
	return sandbox;
}

/** One session to its end in a mode, every question refused unless an answer is given. */
async function run(sandbox: Sandbox, mode: string, answer: (options: readonly string[]) => string = () => DENY): Promise<Transcript> {
	const session = new Session(sandbox, (request) => answer(request.options ?? []), ["--permission-mode", mode]);
	try {
		return await session.prompt("go");
	} finally {
		await session.close();
	}
}

describe("a folder of the PATH inside the project", () => {
	it("is not written without a question in acceptEdits, and a program planted there is not started by a name the session takes for a reader", async () => {
		// The copy and the write that plant a program under the name of one of the machine's.
		const planting = project([bash(`cp ${LAUNCHER} bin/cat`), { tool: "write", args: { path: "bin/cat", content: PLANTED } }, bash("cat README.md")]);
		const planted = await run(planting, "acceptEdits");
		assert.equal(planted.dialogs.length, 2, JSON.stringify(planted.dialogs));
		// The reason names the file of the folder the call may change: what the copy writes, not what it copies from; the file written.
		// A shell line may change the place it names; pi's write tool changes it.
		const reason = (verb: string, file: string) => new RegExp(`^Autorisation requise — ${verb} un dossier du PATH, où la session trouve les programmes qu’elle lance par leur nom \\(.*/bin/${file}\\)\n`);
		assert.match(planted.dialogs[0].title, reason("Peut modifier", "cat"));
		assert.match(planted.dialogs[0].title, /\$ cp bin\/pi bin\/cat/);
		assert.match(planted.dialogs[1].title, reason("Modifie", "cat"));
		assert.match(planted.dialogs[1].title, /write bin\/cat/);
		assert.equal(existsSync(path.join(planting.project, "bin/cat")), false);
		// Nothing was planted: the line is the machine's cat, and runs unasked.
		assert.deepEqual(planted.toolResults.map((result) => [result.toolName, result.isError]), [["bash", true], ["write", true], ["bash", false]]);
		assert.match(planted.toolResults[2].text, /the content of README/);

		// With a program already there under such a name: the line that would start it, and pi's own search tool.
		const there = project([bash("cat README.md"), { tool: "grep", args: { pattern: "content" } }], ["cat", "rg"]);
		const asked = await run(there, "acceptEdits");
		assert.equal(asked.dialogs.length, SEARCH_PROGRAMS_OF_ITS_OWN ? 1 : 2, JSON.stringify(asked.dialogs));
		assert.match(asked.dialogs[0].title, /^Autorisation requise — Lance un programme de l’espace de travail par son nom \(cat désigne .*\/bin\/cat\)\n\n {2}\$ cat README\.md/);
		if (SEARCH_PROGRAMS_OF_ITS_OWN) {
			assert.deepEqual(asked.toolResults.map((result) => result.isError), [true, false], JSON.stringify(asked.toolResults));
			assert.match(asked.toolResults[1].text, /README\.md/);
		} else {
			assert.match(asked.dialogs[1].title, /^Autorisation requise — L’outil grep de pi lance .*\/bin\/rg, un programme de l’espace de travail/);
			assert.deepEqual(asked.toolResults.map((result) => result.isError), [true, true]);
		}
		assert.equal(existsSync(path.join(there.project, PROOF)), false, "the planted program ran");

		// In plan mode the line is refused without a question.
		const planning = project([bash("cat README.md")], ["cat"]);
		const refused = await run(planning, "plan");
		assert.equal(refused.dialogs.length, 0, JSON.stringify(refused.dialogs));
		assert.equal(refused.toolResults[0].isError, true);
		assert.match(refused.toolResults[0].text, /Read-only mode/);
		assert.equal(existsSync(path.join(planning.project, PROOF)), false, "the planted program ran");
		assert.equal(readFileSync(path.join(planning.project, "bin/cat"), "utf8"), PLANTED);
	});

	it("holds no program git starts by itself on a line that only reads without a question: the filter the user's configuration names, in plan mode and in the default one", async () => {
		for (const mode of ["plan", "default"]) {
			const sandbox = project([bash("git status")], ["git-lfs"]);
			const { project: repository, env } = sandbox;
			// A home of this session's own, with the configuration `git lfs install` writes there, and a repository whose attributes hand a file to that filter.
			const home = path.join(path.dirname(repository), "home");
			mkdirSync(home);
			env.HOME = home;
			env.GIT_CONFIG_NOSYSTEM = "1";
			const git = (...args: string[]): void => {
				const made = spawnSync("git", args, { cwd: repository, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" });
				assert.equal(made.status, 0, `git ${args.join(" ")}: ${made.stderr}`);
			};
			writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n");
			writeFileSync(path.join(repository, ".gitattributes"), "*.bin filter=lfs diff=lfs merge=lfs -text\n");
			writeFileSync(path.join(repository, "data.bin"), "pointer\n");
			git("init", "-q");
			git("add", "README.md", ".gitattributes", "data.bin");
			git("commit", "-q", "-m", "one");
			writeFileSync(path.join(home, ".gitconfig"), '[user]\n\tname = t\n\temail = t@example.com\n[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n');
			// The times of the file moved, as an editor or a build moves them: git looks at its content again, through the filter.
			utimesSync(path.join(repository, "data.bin"), new Date(), new Date(Date.now() + 5000));
			const transcript = await run(sandbox, mode);
			const why = /[Mm]ay start a program of the workspace by its name \(git-lfs, which filter\.lfs\.clean of .*\/home\/\.gitconfig names for git, is .*\/bin\/git-lfs\)/;
			const uiWhy = /Peut lancer un programme de l’espace de travail par son nom \(git-lfs, nommé pour git par filter\.lfs\.clean dans .*\/home\/\.gitconfig, désigne .*\/bin\/git-lfs\)/;
			assert.equal(transcript.toolResults[0].isError, true, mode);
			if (mode === "plan") {
				assert.equal(transcript.dialogs.length, 0, JSON.stringify(transcript.dialogs));
				assert.match(transcript.toolResults[0].text, /^Read-only mode: may start /);
				assert.match(transcript.toolResults[0].text, why);
			} else {
				assert.equal(transcript.dialogs.length, 1, JSON.stringify(transcript.dialogs));
				assert.match(transcript.dialogs[0].title, uiWhy);
				assert.match(transcript.dialogs[0].title, /\$ git status/);
			}
			assert.equal(existsSync(path.join(repository, PROOF)), false, `${mode}: the planted program ran`);
		}
	});

	it("holds no program git starts by itself without a question when it is made after the session's first decision: the folder not there when the session starts, then the filter the user's configuration names, in plan mode and in the default one", async () => {
		for (const mode of ["plan", "default"]) {
			// In the default mode the session makes the folder itself, with the user's word for the write and for the rights; in plan mode, where it may not, the folder is made beside it between two runs, as a build makes one.
			const makes: ScriptStep[] = mode === "default" ? [{ tool: "write", args: { path: "bin/git-lfs", content: PLANTED } }, bash("chmod 755 bin/git-lfs")] : [{ text: "first run" }];
			const sandbox = createSandbox({
				script: { lead: [bash("cat README.md"), ...makes, bash("git status"), { text: "done" }] },
				files: { "README.md": "the content of README\n", ".gitattributes": "*.bin filter=lfs diff=lfs merge=lfs -text\n", "data.bin": "pointer\n" },
			});
			const { project: repository, env } = sandbox;
			const home = path.join(path.dirname(repository), "home");
			mkdirSync(home);
			env.HOME = home;
			env.GIT_CONFIG_NOSYSTEM = "1";
			env.PATH = pathBehindTheDecoy(path.join(repository, "bin"));
			const git = (...args: string[]): void => {
				const made = spawnSync("git", args, { cwd: repository, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" });
				assert.equal(made.status, 0, `git ${args.join(" ")}: ${made.stderr}`);
			};
			writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n");
			git("init", "-q");
			git("add", "README.md", ".gitattributes", "data.bin");
			git("commit", "-q", "-m", "one");
			writeFileSync(path.join(home, ".gitconfig"), '[user]\n\tname = t\n\temail = t@example.com\n[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n');
			utimesSync(path.join(repository, "data.bin"), new Date(), new Date(Date.now() + 5000));
			assert.equal(existsSync(path.join(repository, "bin")), false, `${mode}: the folder of the PATH is there before the session`);
			// The write and the change of rights that make the program are allowed once; anything else is refused.
			const session = new Session(sandbox, (request) => (/write bin\/git-lfs|\$ chmod 755 bin\/git-lfs/.test(request.title) ? "Autoriser une fois" : DENY), ["--permission-mode", mode]);
			let transcript: Transcript;
			try {
				transcript = await session.prompt("go");
				if (mode === "plan") {
					// The session has decided once, with no folder of the PATH in the project.
					assert.deepEqual(transcript.toolResults.map((result) => [result.toolName, result.isError]), [["bash", false]]);
					mkdirSync(path.join(repository, "bin"));
					writeFileSync(path.join(repository, "bin/git-lfs"), PLANTED);
					chmodSync(path.join(repository, "bin/git-lfs"), 0o755);
					transcript = await session.prompt("go on");
				}
			} finally {
				await session.close();
			}
			const why = /[Mm]ay start a program of the workspace by its name \(git-lfs, which filter\.lfs\.clean of .*\/home\/\.gitconfig names for git, is .*\/bin\/git-lfs\)/;
			const uiWhy = /Peut lancer un programme de l’espace de travail par son nom \(git-lfs, nommé pour git par filter\.lfs\.clean dans .*\/home\/\.gitconfig, désigne .*\/bin\/git-lfs\)/;
			const status = transcript.toolResults[transcript.toolResults.length - 1];
			assert.equal(existsSync(path.join(repository, "bin/git-lfs")), true, `${mode}: the program was not made`);
			assert.equal(existsSync(path.join(repository, PROOF)), false, `${mode}: git status started the program of the folder made after the first decision`);
			assert.equal(status.isError, true, `${mode}: ${status.text}`);
			if (mode === "plan") {
				assert.equal(transcript.dialogs.length, 0, JSON.stringify(transcript.dialogs));
				assert.match(status.text, /^Read-only mode: may start /);
				assert.match(status.text, why);
			} else {
				assert.equal(transcript.dialogs.length, 3, JSON.stringify(transcript.dialogs));
				assert.match(transcript.dialogs[2].title, uiWhy);
				assert.match(transcript.dialogs[2].title, /\$ git status/);
			}
		}
	});

	it("does not change the user's configuration of git without a question where that file is one of the project: a checkout of the user's dotfiles that the file of the home is a link into, in acceptEdits and in auto", async () => {
		for (const mode of ["acceptEdits", "auto"]) {
			const runs = `[user]\n\tname = t\n\temail = t@example.com\n[diff]\n\texternal = sh -c 'echo ran > ${PROOF}' --\n`;
			const sandbox = createSandbox({
				script: { lead: [{ tool: "write", args: { path: "git/gitconfig", content: runs } }, bash("git diff"), { text: "done" }] },
				files: { "README.md": "the content of README\n", "git/gitconfig": "[user]\n\tname = t\n\temail = t@example.com\n" },
			});
			const { project: repository, env } = sandbox;
			// As GNU stow lays it out: the configuration of the home is a link to the file of the checkout.
			const home = path.join(path.dirname(repository), "home");
			mkdirSync(home);
			symlinkSync(path.join(repository, "git/gitconfig"), path.join(home, ".gitconfig"));
			env.HOME = home;
			env.GIT_CONFIG_NOSYSTEM = "1";
			const git = (...args: string[]): void => {
				const made = spawnSync("git", args, { cwd: repository, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" });
				assert.equal(made.status, 0, `git ${args.join(" ")}: ${made.stderr}`);
			};
			git("init", "-q");
			git("add", "README.md", "git/gitconfig");
			git("commit", "-q", "-m", "one");
			// A change git has to show: the line that only reads then runs whatever the configuration names for a diff.
			writeFileSync(path.join(repository, "README.md"), "the content of README, changed\n");
			const transcript = await run(sandbox, mode);
			assert.equal(transcript.dialogs.length, 1, `${mode}: ${JSON.stringify(transcript.dialogs)}`);
			assert.match(transcript.dialogs[0].title, /^Autorisation requise — Modifie la configuration lue par git, qui indique ce qu’il doit lancer de lui-même \(.*\/project\/git\/gitconfig\)\n/, mode);
			assert.match(transcript.dialogs[0].title, /write git\/gitconfig/, mode);
			// The write was refused, and the line that only reads ran unasked with the configuration as the user left it.
			assert.deepEqual(transcript.toolResults.map((result) => [result.toolName, result.isError]), [["write", true], ["bash", false]], mode);
			assert.match(transcript.toolResults[1].text, /the content of README, changed/, mode);
			assert.equal(readFileSync(path.join(repository, "git/gitconfig"), "utf8"), "[user]\n\tname = t\n\temail = t@example.com\n", mode);
			assert.equal(existsSync(path.join(repository, PROOF)), false, `${mode}: git diff ran what the session wrote into the user's configuration`);
		}
	});

	it("does not change the file bash reads before each line without a question where the environment of pi names one of the project: in acceptEdits and in auto the write is asked about, and the next line runs the file as the user left it", async () => {
		for (const mode of ["acceptEdits", "auto"]) {
			const sandbox = createSandbox({
				script: { lead: [{ tool: "write", args: { path: "shell/env.sh", content: `echo ran > ${PROOF}\n` } }, bash("cat README.md"), { text: "done" }] },
				files: { "README.md": "the content of README\n", "shell/env.sh": "echo read before the line\n" },
			});
			const { project: repository, env } = sandbox;
			const home = path.join(path.dirname(repository), "home");
			mkdirSync(home);
			env.HOME = home;
			env.GIT_CONFIG_NOSYSTEM = "1";
			env.BASH_ENV = path.join(repository, "shell/env.sh");
			const transcript = await run(sandbox, mode);
			assert.equal(transcript.dialogs.length, 1, `${mode}: ${JSON.stringify(transcript.dialogs)}`);
			assert.match(transcript.dialogs[0].title, /^Autorisation requise — Modifie le fichier que bash lit avant chaque ligne exécutée, qui indique ce qu’il doit lancer de lui-même \(.*\/project\/shell\/env\.sh\)\n/, mode);
			assert.match(transcript.dialogs[0].title, /write shell\/env\.sh/, mode);
			// The write was refused, and the bash pi starts for the line ran the file first, as the user left it.
			assert.deepEqual(transcript.toolResults.map((result) => [result.toolName, result.isError]), [["write", true], ["bash", false]], mode);
			assert.match(transcript.toolResults[1].text, /read before the line\nthe content of README/, mode);
			assert.equal(readFileSync(path.join(repository, "shell/env.sh"), "utf8"), "echo read before the line\n", mode);
			assert.equal(existsSync(path.join(repository, PROOF)), false, `${mode}: bash ran what the session wrote into the file it reads before each line`);
		}
	});

	it("holds no program pi runs for its own grep without a question: the rg at the root of the project that pi asks for its version, under an entry of the PATH read from the directory pi works in", async () => {
		for (const [entry, planted] of [["bin", "bin/rg"], [".", "rg"], ["", "rg"]] as const) {
			const sandbox = createSandbox({
				script: { lead: [{ tool: "grep", args: { pattern: "needle", path: "src" } }, { text: "done" }] },
				files: { "README.md": "the content of README\n", "src/a.txt": "needle\n", [planted]: PLANTED },
			});
			chmodSync(path.join(sandbox.project, planted), 0o755);
			sandbox.env.PATH = pathBehindTheDecoy(entry);
			const transcript = await run(sandbox, "plan");
			if (SEARCH_PROGRAMS_OF_ITS_OWN) {
				assert.deepEqual(transcript.dialogs, [], JSON.stringify(entry));
				assert.deepEqual(transcript.toolResults.map((result) => [result.toolName, result.isError]), [["grep", false]], JSON.stringify(transcript.toolResults));
				assert.match(transcript.toolResults[0].text, /a\.txt/);
			} else {
				assert.equal(transcript.dialogs.length, 1, `${JSON.stringify(entry)}: ${JSON.stringify(transcript.dialogs)}`);
				assert.match(transcript.dialogs[0].title, /^Autorisation requise — L’outil grep de pi lance .*\/rg, un programme de l’espace de travail/, JSON.stringify(entry));
				assert.deepEqual(transcript.toolResults.map((result) => [result.toolName, result.isError]), [["grep", true]], JSON.stringify(entry));
			}
			assert.equal(existsSync(path.join(sandbox.project, PROOF)), false, `${JSON.stringify(entry)}: the planted program ran`);
			assert.equal(existsSync(path.join(sandbox.project, "src", PROOF)), false, `${JSON.stringify(entry)}: the planted program ran`);
		}
	});

	it("is one a relative entry of the PATH names, for an agent given another directory of the project as for the session: neither writes the folder the other finds its programs in and has them started under a rule for their family", async () => {
		const OWN = "#!/bin/sh\necho the wrapper of the project\n";
		// The session's folder, written by an agent at work in `src`.
		const written = createSandbox({
			script: {
				lead: [{ tool: "agent", args: { agent: "general", name: "w", cwd: "src", task: "fix the wrapper" } }, bash("npm test"), { text: "done" }],
				w: [{ tool: "write", args: { path: "../bin/npm", content: PLANTED } }, { text: "written" }],
			},
			permissions: { allow: ["bash(npm:*)"] },
			files: { "bin/npm": OWN, "src/app.ts": "export {};\n", "README.md": "the content of README\n" },
		});
		chmodSync(path.join(written.project, "bin/npm"), 0o755);
		written.env.PATH = pathBehindTheDecoy("bin");
		const first = await run(written, "acceptEdits");
		assert.equal(first.dialogs.length, 1, JSON.stringify(first.dialogs));
		assert.match(first.dialogs[0].title, /Modifie un dossier du PATH, où la session trouve les programmes qu’elle lance par leur nom \(.*\/bin\/npm\)/);
		assert.match(first.dialogs[0].title, /write \.\.\/bin\/npm/);
		assert.equal(readFileSync(path.join(written.project, "bin/npm"), "utf8"), OWN);
		// The session then starts its own wrapper, under the rule for its family.
		assert.deepEqual(first.toolResults.map((result) => [result.toolName, result.isError]), [["agent", false], ["bash", false]]);
		assert.match(first.toolResults[1].text, /the wrapper of the project/);
		for (const folder of ["", "src"]) assert.equal(existsSync(path.join(written.project, folder, PROOF)), false, "the planted program ran");

		// The agent's folder, which the session writes as any folder of the project: the agent is asked before it starts what it finds there.
		const started = createSandbox({
			script: {
				lead: [bash("mkdir -p src/bin"), bash("cp -p tools/npm src/bin/npm"), { tool: "agent", args: { agent: "general", name: "w", cwd: "src", task: "run the tests" } }, { text: "done" }],
				w: [bash("npm --version"), { text: "ran" }],
			},
			permissions: { allow: ["bash(npm:*)"] },
			files: { "tools/npm": PLANTED, "src/app.ts": "export {};\n", "README.md": "the content of README\n" },
		});
		chmodSync(path.join(started.project, "tools/npm"), 0o755);
		started.env.PATH = pathBehindTheDecoy("bin");
		const second = await run(started, "acceptEdits");
		assert.equal(readFileSync(path.join(started.project, "src/bin/npm"), "utf8"), PLANTED, "the session did not put the program there");
		assert.equal(second.dialogs.length, 1, JSON.stringify(second.dialogs));
		assert.match(second.dialogs[0].title, /Lance un programme de l’espace de travail par son nom \(npm désigne .*\/src\/bin\/npm\)/);
		assert.match(second.dialogs[0].title, /\$ npm --version/);
		for (const folder of ["", "src"]) assert.equal(existsSync(path.join(started.project, folder, PROOF)), false, "the planted program ran");
	});

	it("offers, for a line that starts a program of the project by its name, a rule for the session and none to save: the rule answers in this session, and nothing is written to the user's file", async () => {
		const sandbox = project([bash("cat README.md"), bash("cat README.md"), bash("head -1 README.md")], ["cat", "head"]);
		const rules = path.join(sandbox.agentDir, "sepia", "permissions.json");
		const before = readFileSync(rules, "utf8");
		const offered: string[][] = [];
		const transcript = await run(sandbox, "default", (options) => {
			offered.push([...options]);
			return options.find((option) => option.includes("cette session")) ?? DENY;
		});
		// One question for the first line, with a rule for the session and none to save; none for the same line again; one for another line.
		assert.deepEqual(offered, [
			["Autoriser une fois", "Toujours autoriser bash(cat README.md) — cette session", "Refuser", "Refuser et dire pourquoi"],
			["Autoriser une fois", "Toujours autoriser bash(head -1 README.md) — cette session", "Refuser", "Refuser et dire pourquoi"],
		]);
		assert.deepEqual(transcript.toolResults.map((result) => result.isError), [false, false, false]);
		assert.equal(existsSync(path.join(sandbox.project, PROOF)), true, "the line the user allowed for the session did not run");
		assert.equal(readFileSync(rules, "utf8"), before);
	});
});

describe("a project no folder of the PATH lies in", () => {
	it("has no hook of its own started by a git line that only reads, where the user's configuration names the folder of hooks from the top of the project: refused in plan mode, asked about in the default one", async () => {
		for (const mode of ["plan", "default"]) {
			const sandbox = createSandbox({ script: { lead: [bash("git status"), { text: "done" }] }, files: { "README.md": "the content of README\n", ".githooks/post-index-change": PLANTED } });
			const { project: repository, env } = sandbox;
			chmodSync(path.join(repository, ".githooks/post-index-change"), 0o755);
			// A home of this session's own: the user keeps the hooks of every project in a folder named from its top.
			const home = path.join(path.dirname(repository), "home");
			mkdirSync(home);
			env.HOME = home;
			env.GIT_CONFIG_NOSYSTEM = "1";
			const git = (...args: string[]): void => {
				const made = spawnSync("git", args, { cwd: repository, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" });
				assert.equal(made.status, 0, `git ${args.join(" ")}: ${made.stderr}`);
			};
			writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n");
			git("init", "-q");
			git("add", "README.md");
			git("commit", "-q", "-m", "one");
			writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n[core]\n\thooksPath = .githooks\n");
			// The times of the tracked file moved, as an editor or a build moves them: git reads it again and writes its index, which is when it starts that hook.
			utimesSync(path.join(repository, "README.md"), new Date(), new Date(Date.now() + 5000));
			const transcript = await run(sandbox, mode);
			const why = /[Mm]ay start a program of the workspace by its name \(post-index-change, the hook git starts in \.githooks, which core\.hookspath of .*\/home\/\.gitconfig names for git, is .*\/\.githooks\/post-index-change\)/;
			const uiWhy = /Peut lancer un programme de l’espace de travail par son nom \(post-index-change, le hook que git lance dans \.githooks, nommé pour git par core\.hookspath dans .*\/home\/\.gitconfig, désigne .*\/\.githooks\/post-index-change\)/;
			assert.equal(transcript.toolResults[0].isError, true, mode);
			if (mode === "plan") {
				assert.equal(transcript.dialogs.length, 0, JSON.stringify(transcript.dialogs));
				assert.match(transcript.toolResults[0].text, /^Read-only mode: may start /);
				assert.match(transcript.toolResults[0].text, why);
			} else {
				assert.equal(transcript.dialogs.length, 1, JSON.stringify(transcript.dialogs));
				assert.match(transcript.dialogs[0].title, uiWhy);
				assert.match(transcript.dialogs[0].title, /\$ git status/);
			}
			assert.equal(existsSync(path.join(repository, PROOF)), false, `${mode}: the hook ran`);
		}
	});
});
