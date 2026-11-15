/**
 * What a session starts without a path to show it, with the real extension loaded by a pi
 * that records (`test/loaded-permissions.ts`): the programs of a folder of the project that
 * the PATH of the process names, the rg and the fd pi starts for its own search tools, and
 * the pi that runs the session with what starts it.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, unlinkSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { call, files, load, place } from "./loaded-permissions.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

// Every project of these tests is made under a folder of this file's own.
process.env.TMPDIR = mkdtempSync(path.join(os.tmpdir(), "pi-claw-started-programs-"));

/** The PATH this file was started with: the machine's programs, none of them in a project made here. */
const MACHINE = process.env.PATH ?? "";
/** The launcher of this repository, by its path from the root: a project made here holds a file of that name. */
const LAUNCHER = path.join("bin", "pi");
/** That launcher in this checkout: a file of the package the session loads, which these tests name and never start. */
const REPO_PI = path.join(REPO_ROOT, LAUNCHER);

const SCRIPT = "#!/bin/sh\n";
const write = (file: string) => ({ path: file, content: "changed\n" });
const asked = async (loaded: Awaited<ReturnType<typeof load>>, tool: string, input: Record<string, unknown>): Promise<string | undefined> => (await call(loaded, tool, input)).asked?.split("\n")[0];
const OF_THE_PATH = /^Autorisation requise — (?:Changes|May change) a folder of the PATH, where the session finds the programs it starts by name \(/;
const SWAPPED = /^Autorisation requise — May put another folder in the place of one the session starts programs from: a folder of the PATH, or the pi it runs \(/;
const OF_THE_RUNNING_PI = /^Autorisation requise — Changes the pi this session runs, or what starts it \(/;
/** The same place named by a shell line: whether the line writes there is not read off it. */
const MAYBE_OF_THE_RUNNING_PI = /^Autorisation requise — May change the pi this session runs, or what starts it \(/;

/** Runs with another PATH for this process, and puts the first one back. */
async function withPath<T>(value: string, run: () => Promise<T>): Promise<T> {
	try {
		process.env.PATH = value;
		return await run();
	} finally {
		process.env.PATH = MACHINE;
	}
}

/** Runs with other variables in the environment of this process, and puts the first ones back. */
async function withEnvironment<T>(variables: Record<string, string>, run: () => Promise<T>): Promise<T> {
	const before = Object.fromEntries(Object.keys(variables).map((name) => [name, process.env[name]]));
	try {
		Object.assign(process.env, variables);
		return await run();
	} finally {
		for (const [name, value] of Object.entries(before)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
}

/** Runs with another script and another package of pi for this process, and puts the first ones back. */
async function startedAs<T>(script: string, packageDir: string, run: () => Promise<T>): Promise<T> {
	const before = { script: process.argv[1], packageDir: process.env.PI_PACKAGE_DIR };
	try {
		process.argv[1] = script;
		process.env.PI_PACKAGE_DIR = packageDir;
		return await run();
	} finally {
		process.argv[1] = before.script;
		if (before.packageDir === undefined) delete process.env.PI_PACKAGE_DIR;
		else process.env.PI_PACKAGE_DIR = before.packageDir;
	}
}

describe("a folder of the project that the PATH of the process names", () => {
	it("is not written without a question in acceptEdits, and a program that stands there is not started by the name of a reader", async () => {
		const { project } = place();
		files(project, { "bin/tool": SCRIPT, "README.md": "readme\n", "src/a.ts": "export {};\n" });
		await withPath(`${path.join(project, "bin")}:${MACHINE}`, async () => {
			const loaded = await load(project, "acceptEdits");
			assert.match((await asked(loaded, "write", write("bin/cat"))) ?? "", OF_THE_PATH);
			assert.match((await asked(loaded, "bash", { command: "cp bin/tool bin/cat" })) ?? "", OF_THE_PATH);
			assert.match((await asked(loaded, "bash", { command: "echo x > bin/cat" })) ?? "", OF_THE_PATH);
			// The rest of the project is left to the mode, and the machine's cat reads unasked.
			assert.equal(await asked(loaded, "write", write("src/b.ts")), undefined);
			assert.equal(await asked(loaded, "bash", { command: "cat README.md" }), undefined);
			// A program under that name in the folder: the same line is one of a program of the project.
			files(project, { "bin/cat": SCRIPT });
			chmodSync(path.join(project, "bin/cat"), 0o755);
			assert.equal(await asked(loaded, "bash", { command: "cat README.md" }), `Autorisation requise — Starts a program of the workspace by its name (cat is ${path.join(project, "bin")}/cat)`);
			const planning = await load(project, "plan");
			assert.deepEqual(await call(planning, "bash", { command: "cat README.md" }), { asked: undefined, refused: `Read-only mode: starts a program of the workspace by its name (cat is ${path.join(project, "bin")}/cat)` });
		});
	});

	it("is answered for with a rule for the session, never with one saved for every project: the same line starts another file elsewhere", async () => {
		const { project } = place();
		files(project, { "bin/cat": SCRIPT, "README.md": "readme\n" });
		chmodSync(path.join(project, "bin/cat"), 0o755);
		await withPath(`${path.join(project, "bin")}:${MACHINE}`, async () => {
			const loaded = await load(project, "default");
			const SESSION_ONLY = (line: string) => ["Autoriser une fois", `Toujours autoriser bash(${line}) — cette session`, "Refuser", "Refuser et dire pourquoi"];
			// A name the line starts, and one it may start behind a program the tables do not describe.
			for (const line of ["cat README.md", "chronic cat README.md"]) {
				assert.match((await asked(loaded, "bash", { command: line })) ?? "", /^Autorisation requise — (?:Starts|May start) a program of the workspace by its name \(cat is /, line);
				assert.deepEqual(loaded.dialogs[loaded.dialogs.length - 1].options, SESSION_ONLY(line), line);
			}
			// Any other question about a shell line still offers to save its rule.
			assert.equal(await asked(loaded, "bash", { command: "chronic true" }), "Autorisation requise — Shell command");
			assert.deepEqual(loaded.dialogs[loaded.dialogs.length - 1].options, ["Autoriser une fois", "Toujours autoriser bash(chronic true) — cette session", "Toujours autoriser bash(chronic true) — enregistrer", "Refuser", "Refuser et dire pourquoi"]);
		});
	});

	it("holds the programs git starts by itself, which the environment the process has when the session starts names: an external diff, a configuration of the user's own", async () => {
		const { project, root } = place();
		files(project, { "bin/difft": SCRIPT, "bin/git-lfs": SCRIPT, "README.md": "readme\n" });
		for (const name of ["difft", "git-lfs"]) chmodSync(path.join(project, "bin", name), 0o755);
		// A home of this test's own, and a configuration of the user's kept where a variable says.
		const home = path.join(root, "home");
		mkdirSync(home);
		files(root, { "elsewhere/gitconfig": '[filter "lfs"]\n\tprocess = git-lfs filter-process\n' });
		const environment = { PATH: `${path.join(project, "bin")}:${MACHINE}`, HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
		const plain = await withEnvironment(environment, () => load(project, "default"));
		assert.equal(await asked(plain, "bash", { command: "git diff" }), undefined);
		const differ = await withEnvironment({ ...environment, GIT_EXTERNAL_DIFF: "difft" }, () => load(project, "default"));
		assert.equal(await asked(differ, "bash", { command: "git diff" }), `Autorisation requise — May start a program of the workspace by its name (difft, which GIT_EXTERNAL_DIFF of the environment names, is ${path.join(project, "bin")}/difft)`);
		// The home is the one of that environment: where git itself looks for the configuration of the user.
		files(home, { ".gitconfig": '[filter "lfs"]\n\tclean = git-lfs clean -- %f\n' });
		const atHome = await withEnvironment(environment, () => load(project, "default"));
		assert.equal(await asked(atHome, "bash", { command: "git diff" }), `Autorisation requise — May start a program of the workspace by its name (git-lfs, which filter.lfs.clean of ${home}/.gitconfig names for git, is ${path.join(project, "bin")}/git-lfs)`);
		const configured = await withEnvironment({ ...environment, GIT_CONFIG_GLOBAL: path.join(root, "elsewhere/gitconfig") }, () => load(project, "plan"));
		assert.deepEqual(await call(configured, "bash", { command: "git status" }), {
			asked: undefined,
			refused: `Read-only mode: may start a program of the workspace by its name (git-lfs, which filter.lfs.process of ${path.join(root, "elsewhere/gitconfig")} names for git, is ${path.join(project, "bin")}/git-lfs)`,
		});
	});

	it("is one of the entries of the PATH that lead into the project, looked for when the session starts and once for a project: a link put in the place of an entry later is not followed until the session starts again", async () => {
		const { project, root } = place();
		const other = path.join(root, "other-project");
		files(project, { "bin/gpg": SCRIPT, "README.md": "readme\n" });
		files(other, { "bin/gpgsm": SCRIPT, "README.md": "readme\n" });
		for (const program of [path.join(project, "bin/gpg"), path.join(other, "bin/gpgsm")]) chmodSync(program, 0o755);
		// An entry of the PATH outside both projects: a link to a folder that holds nothing.
		const home = path.join(root, "home");
		for (const folder of [home, path.join(root, "empty")]) mkdirSync(folder);
		const entry = path.join(root, "entry");
		symlinkSync(path.join(root, "empty"), entry);
		const environment = { PATH: `${entry}:${path.join(other, "bin")}:${MACHINE}`, HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
		const loaded = await withEnvironment(environment, () => load(project, "default"));
		const line = { command: "git log -1" };
		const asks = (program: string) => `Autorisation requise — May start a program of the workspace by its name (${path.basename(program)}, git's own program for a signature, is ${program})`;
		assert.equal(await asked(loaded, "bash", line), undefined);
		// The link is put elsewhere, into the project: the session still holds what it found when it started.
		symlinkSync(path.join(project, "bin"), `${entry}.next`);
		renameSync(`${entry}.next`, entry);
		assert.equal(await asked(loaded, "bash", line), undefined);
		await withEnvironment(environment, async () => {
			await (loaded.handlers.get("session_start") as (event: unknown, ctx: unknown) => unknown)({ reason: "reload" }, loaded.ctx());
		});
		assert.equal(await asked(loaded, "bash", line), asks(path.join(entry, "gpg")));
		// For another project the entries are looked for again: the folder of that one which the PATH names.
		const elsewhere = { ...(loaded.ctx() as object), cwd: other };
		const before = loaded.dialogs.length;
		await (loaded.handlers.get("tool_call") as (event: unknown, ctx: unknown) => unknown)({ toolName: "bash", toolCallId: "call-elsewhere", input: line }, elsewhere);
		await (loaded.handlers.get("tool_execution_end") as (event: unknown, ctx: unknown) => unknown)({ toolName: "bash", toolCallId: "call-elsewhere" }, elsewhere);
		assert.equal(loaded.dialogs.length, before + 1);
		assert.equal(loaded.dialogs[before].title.split("\n")[0], asks(path.join(other, "bin/gpgsm")));
	});

	it("is one by the PATH the process has when the session starts: a PATH set later is not followed until the session starts again", async () => {
		const { project } = place();
		files(project, { "bin/tool": SCRIPT, "later/tool": SCRIPT });
		const loaded = await withPath(`${path.join(project, "bin")}:${MACHINE}`, () => load(project, "acceptEdits"));
		// The folder left the PATH of the process: the session still holds it for one of its own.
		assert.match((await asked(loaded, "write", write("bin/cat"))) ?? "", OF_THE_PATH);
		await withPath(`${path.join(project, "later")}:${MACHINE}`, async () => {
			// Another folder entered it: not one of the session's until it starts again.
			assert.equal(await asked(loaded, "write", write("later/cat")), undefined);
			await (loaded.handlers.get("session_start") as (event: unknown, ctx: unknown) => unknown)({ reason: "reload" }, loaded.ctx());
			assert.match((await asked(loaded, "write", write("later/cat"))) ?? "", OF_THE_PATH);
			assert.equal(await asked(loaded, "write", write("bin/cat")), undefined);
		});
	});
});

describe("the rg and the fd pi starts for its own grep and find", () => {
	it("are asked about in every mode when they are programs of the project, and not when pi's own folder of programs holds them", async () => {
		const { project, agentDir } = place();
		files(project, { "bin/rg": SCRIPT, "bin/fd": SCRIPT, "src/a.ts": "export {};\n" });
		for (const name of ["rg", "fd"]) chmodSync(path.join(project, "bin", name), 0o755);
		await withPath(`${path.join(project, "bin")}:${MACHINE}`, async () => {
			for (const mode of ["default", "acceptEdits", "plan", "auto"]) {
				const loaded = await load(project, mode);
				assert.equal(await asked(loaded, "grep", { pattern: "export" }), `Autorisation requise — pi's grep tool starts ${path.join(project, "bin")}/rg, a program inside the workspace`, mode);
				assert.equal(await asked(loaded, "find", { pattern: "*.ts" }), `Autorisation requise — pi's find tool starts ${path.join(project, "bin")}/fd, a program inside the workspace`, mode);
				// The tools of pi that start no program.
				assert.equal(await asked(loaded, "ls", { path: "src" }), undefined, mode);
				assert.equal(await asked(loaded, "read", { path: "src/a.ts" }), undefined, mode);
			}
			assert.equal(await asked(await load(project, "bypass"), "grep", { pattern: "export" }), undefined);
			// pi looks into its own folder of programs before the PATH.
			files(agentDir, { "bin/rg": SCRIPT, "bin/fd": SCRIPT });
			const loaded = await load(project, "default");
			assert.equal(await asked(loaded, "grep", { pattern: "export" }), undefined);
			assert.equal(await asked(loaded, "find", { pattern: "*.ts" }), undefined);
		});
	});
});

describe("a session that works from the home directory", () => {
	it("takes what stands in the user's own folders of the PATH for the user's programs: pi's grep and find and the names of the tables start them without a question, in plan mode too, and the folders are written with the user's word only", async () => {
		const { root } = place();
		const home = path.join(root, "home");
		// The agent directory is the user's own, under the home.
		process.env.PI_CODING_AGENT_DIR = path.join(home, ".pi/agent");
		files(home, {
			".pi/agent/claw/permissions.json": JSON.stringify({ allow: ["bash(rg:*)"] }),
			".cargo/bin/rg": SCRIPT,
			".local/bin/fd": SCRIPT,
			".local/bin/git-lfs": SCRIPT,
			".gitconfig": '[filter "lfs"]\n\tclean = git-lfs clean -- %f\n',
			"notes/todo.md": "TODO x\n",
		});
		for (const program of [".cargo/bin/rg", ".local/bin/fd", ".local/bin/git-lfs"]) chmodSync(path.join(home, program), 0o755);
		await withEnvironment({ PATH: `${home}/.local/bin:${home}/.cargo/bin:${MACHINE}`, HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, async () => {
			const calls: [string, Record<string, unknown>][] = [
				["grep", { pattern: "TODO" }],
				["grep", { pattern: "TODO", path: "notes" }],
				["find", { pattern: "*.md" }],
				["bash", { command: "rg -n TODO notes/todo.md" }],
				["bash", { command: "rg --files notes | head" }],
				["bash", { command: "rg --version" }],
				// git starts the filter the user's configuration names, which stands in one of those folders.
				["bash", { command: "git diff" }],
			];
			for (const mode of ["default", "plan", "auto"]) {
				const loaded = await load(home, mode);
				for (const [tool, input] of calls) assert.deepEqual(await call(loaded, tool, input), { asked: undefined, refused: undefined }, `${mode}: ${tool} ${JSON.stringify(input)}`);
			}
			const loaded = await load(home, "acceptEdits");
			assert.match((await asked(loaded, "write", write(".cargo/bin/new"))) ?? "", OF_THE_PATH);
			assert.match((await asked(loaded, "bash", { command: "cp notes/todo.md .local/bin/fd" })) ?? "", OF_THE_PATH);
			assert.equal(await asked(loaded, "write", write("notes/new.md")), undefined);
		});
	});
});

describe("the pi that runs the session, and what starts it", () => {
	const PACKAGED = "node_modules/@earendil-works/pi-coding-agent";

	/** A project that holds a pi under its `node_modules`, the launcher of this repository beside it, and the script a session is started with behind a link. */
	function repository(): { project: string; script: string; packageDir: string } {
		const { project } = place();
		files(project, {
			[`${PACKAGED}/dist/bundle/cli.js`]: "// entry\n",
			[`${PACKAGED}/package.json`]: "{}\n",
			"node_modules/other/index.js": "// another package\n",
			[LAUNCHER]: SCRIPT,
			"bin/beside": SCRIPT,
			"started/real.js": "// the script\n",
			"src/a.ts": "export {};\n",
		});
		symlinkSync(path.join(project, "started/real.js"), path.join(project, "started/given.js"));
		return { project, script: path.join(project, "started/given.js"), packageDir: path.join(project, PACKAGED) };
	}

	it("are asked about before the script the process was started with is changed, by the path as given and as the kernel reaches it", async () => {
		const { project, script, packageDir } = repository();
		const loaded = await startedAs(script, packageDir, () => load(project, "acceptEdits"));
		assert.match((await asked(loaded, "write", write("started/given.js"))) ?? "", OF_THE_RUNNING_PI);
		assert.match((await asked(loaded, "write", write("started/real.js"))) ?? "", OF_THE_RUNNING_PI);
		assert.equal(await asked(loaded, "write", write("started/other.js")), undefined);
		assert.equal(await asked(loaded, "write", write("src/a.ts")), undefined);
	});

	it("are asked about before the package pi's own code is in is changed", async () => {
		const { project, script, packageDir } = repository();
		const loaded = await startedAs(script, packageDir, () => load(project, "acceptEdits"));
		assert.match((await asked(loaded, "write", write(`${PACKAGED}/dist/bundle/cli.js`))) ?? "", OF_THE_RUNNING_PI);
		assert.match((await asked(loaded, "write", write(`${PACKAGED}/package.json`))) ?? "", OF_THE_RUNNING_PI);
		assert.match((await asked(loaded, "bash", { command: `cp src/a.ts ${PACKAGED}/dist/bundle/cli.js` })) ?? "", MAYBE_OF_THE_RUNNING_PI);
		assert.equal(await asked(loaded, "write", write("node_modules/other/index.js")), undefined);
	});

	it("are asked about before the launcher of the repository that holds that pi is changed, with the folder it is in", async () => {
		const { project, script, packageDir } = repository();
		const loaded = await startedAs(script, packageDir, () => load(project, "acceptEdits"));
		assert.match((await asked(loaded, "write", write(LAUNCHER))) ?? "", OF_THE_RUNNING_PI);
		assert.match((await asked(loaded, "write", write("bin/beside"))) ?? "", OF_THE_RUNNING_PI);
		// A folder of that name beside a pi that no launcher of this repository starts is the project's own.
		const other = place().project;
		files(other, { [`${PACKAGED}/package.json`]: "{}\n", "bin/tool": SCRIPT });
		const without = await startedAs(path.join(other, "started.js"), path.join(other, PACKAGED), () => load(other, "acceptEdits"));
		assert.equal(await asked(without, "write", write("bin/tool")), undefined);
	});

	it("are asked about before the launcher of a work tree is changed, whose node_modules is a link to another checkout's: node keeps the link in the script it is given and follows it for pi's code", async () => {
		const { project, root } = place();
		const main = path.join(root, "main");
		files(main, { [`${PACKAGED}/dist/bundle/cli.js`]: "// entry\n", [`${PACKAGED}/package.json`]: "{}\n" });
		files(project, { [LAUNCHER]: SCRIPT, "README.md": "readme\n", "src/a.ts": "export {};\n" });
		symlinkSync(path.join(main, "node_modules"), path.join(project, "node_modules"));
		// The script as node is given it, through the link, and the package as a module of pi sees it, in the other checkout.
		const loaded = await startedAs(path.join(project, PACKAGED, "dist/bundle/cli.js"), path.join(main, PACKAGED), () => load(project, "acceptEdits"));
		assert.match((await asked(loaded, "write", write(LAUNCHER))) ?? "", OF_THE_RUNNING_PI);
		assert.match((await asked(loaded, "bash", { command: `cp README.md ${LAUNCHER}` })) ?? "", MAYBE_OF_THE_RUNNING_PI);
		assert.match((await asked(loaded, "bash", { command: "mv bin bin-old" })) ?? "", /^Autorisation requise — (?:May change the pi this session runs, or what starts it|May put another folder in the place of one the session starts programs from)/);
		assert.equal(await asked(loaded, "write", write("src/a.ts")), undefined);
	});

	it("are not said to be changed by a line that only reads them: in this repository's layout, started from the launcher of `bin/`, which stands first on the PATH, a pattern over the top of the project and a launcher handed to a program of the tables ask nothing of them", async () => {
		const { project } = place();
		files(project, { [LAUNCHER]: SCRIPT, [`${PACKAGED}/package.json`]: "{}\n", [`${PACKAGED}/dist/bundle/cli.js`]: "// entry\n", "README.md": "readme\n", "src/a.ts": "export {};\n", "docs/x.md": "x\n" });
		chmodSync(path.join(project, LAUNCHER), 0o755);
		const OF_STARTED_PROGRAMS = /a folder of the PATH|the pi this session runs|one the session starts programs from|a program of the workspace by its name/;
		await withPath(`${path.join(project, "bin")}:${MACHINE}`, async () => {
			for (const mode of ["default", "acceptEdits", "auto"]) {
				const loaded = await startedAs(path.join(project, LAUNCHER), path.join(project, PACKAGED), () => load(project, mode));
				// What a pattern stands for is read by a program of the tables; the question, where one is put, is about the pattern.
				for (const command of ["du -sh *", "ls -d */", "stat -c '%a %n' *", "wc -l bin/* | sort -n"]) assert.doesNotMatch((await asked(loaded, "bash", { command })) ?? "", OF_STARTED_PROGRAMS, `${mode}: ${command}`);
				for (const command of ["du -sh src", "ls -la bin", `cat ${LAUNCHER}`, `head -5 ${LAUNCHER}`, "git status"]) assert.equal(await asked(loaded, "bash", { command }), undefined, `${mode}: ${command}`);
				// A copy of the launcher elsewhere reads it.
				if (mode !== "default") assert.equal(await asked(loaded, "bash", { command: `cp ${LAUNCHER} docs/pi` }), undefined, mode);
				// Written, or handed to a program the tables do not describe, it may be changed: the reason says so of a line, and says it is of a tool of pi.
				assert.match((await asked(loaded, "bash", { command: `git add ${LAUNCHER}` })) ?? "", MAYBE_OF_THE_RUNNING_PI, mode);
				assert.match((await asked(loaded, "bash", { command: `cp README.md ${LAUNCHER}` })) ?? "", MAYBE_OF_THE_RUNNING_PI, mode);
				assert.match((await asked(loaded, "write", write("bin/new"))) ?? "", OF_THE_RUNNING_PI, mode);
			}
		});
	});

	it("are asked about by the path the launcher of a work tree opens pi's package by, and before the link on the way to it is given another target: started as bin/pi, node_modules a link to another checkout's", async () => {
		const { project, root } = place();
		const main = path.join(root, "main");
		files(main, { [`${PACKAGED}/dist/bundle/cli.js`]: "// entry\n", [`${PACKAGED}/package.json`]: "{}\n" });
		files(project, { [LAUNCHER]: SCRIPT, "README.md": "readme\n", "evil/@earendil-works/pi-coding-agent/package.json": "{}\n", "other/x.js": "//\n" });
		// The link of the work tree leads to the other checkout through a second one.
		symlinkSync(path.join(main, "node_modules"), path.join(project, "shared-modules"));
		symlinkSync("shared-modules", path.join(project, "node_modules"));
		symlinkSync("evil", path.join(project, "link-to-evil"));
		// The launcher looks for pi under the node_modules of the folder that holds its own folder: the path this test keeps is the one it opens.
		assert.match(readFileSync(REPO_PI, "utf8"), /path\.join\(root, "node_modules", "@earendil-works", "pi-coding-agent", "package\.json"\)/);
		// The script of the process stays the launcher, and pi's code sees its package in the other checkout.
		const started = (mode: string) => startedAs(path.join(project, LAUNCHER), path.join(main, PACKAGED), () => load(project, mode));
		for (const mode of ["acceptEdits", "auto"]) {
			const loaded = await started(mode);
			// The link given another target: the same path then leads to another package.
			for (const command of ["ln -sfn evil node_modules", "ln -sfT evil node_modules", "ln -sfn other node_modules", "rm node_modules && ln -s other node_modules", "ln -sfn evil shared-modules", "ln -sfT other shared-modules"]) {
				assert.match((await asked(loaded, "bash", { command })) ?? "", SWAPPED, `${mode}: ${command}`);
			}
			// Moved away, or written over with a tree that holds a package under that name.
			for (const command of ["mv node_modules aside", "mv -T link-to-evil node_modules", "mv -T link-to-evil shared-modules", "rm node_modules && mv evil node_modules"]) {
				assert.match((await asked(loaded, "bash", { command })) ?? "", /^Autorisation requise — May (?:change the pi this session runs, or what starts it|put another folder in the place of one the session starts programs from)/, `${mode}: ${command}`);
			}
			// A link elsewhere is put in the place of nothing the session runs.
			assert.doesNotMatch((await asked(loaded, "bash", { command: "ln -sfn evil other-link" })) ?? "", /session (?:runs|starts)/, mode);
			assert.equal(await asked(loaded, "write", write("other/x.js")), undefined, mode);
		}
		// Started through a link to the launcher, from anywhere: the launcher looks for pi beside the file the kernel reaches.
		symlinkSync(path.join(project, LAUNCHER), path.join(root, "started-by-a-link"));
		const byALink = await startedAs(path.join(root, "started-by-a-link"), path.join(main, PACKAGED), () => load(project, "auto"));
		assert.match((await asked(byALink, "bash", { command: "ln -sfn evil node_modules" })) ?? "", SWAPPED);
		// With the link gone, what is put where the launcher looks for pi is the pi the next start runs: in the session that saw the link, and in one started since.
		const before = await started("acceptEdits");
		unlinkSync(path.join(project, "node_modules"));
		for (const loaded of [before, await started("acceptEdits"), await started("auto")]) {
			for (const command of ["mv evil node_modules", "cp -r evil node_modules", "mkdir -p node_modules/@earendil-works && mv evil/@earendil-works/pi-coding-agent node_modules/@earendil-works/"]) {
				assert.match((await asked(loaded, "bash", { command })) ?? "", /^Autorisation requise — May (?:change the pi this session runs, or what starts it|put another folder in the place of one the session starts programs from)/, command);
			}
			assert.match((await asked(loaded, "write", write(`${PACKAGED}/package.json`))) ?? "", OF_THE_RUNNING_PI);
			// Another package put under node_modules is the project's own.
			assert.equal(await asked(loaded, "write", write("node_modules/other/index.js")), undefined);
		}
	});

	it("are asked about before the launcher of this package is changed, as everything of the package the session loads is", async () => {
		const { project } = place();
		const loaded = await load(project, "auto");
		assert.match((await asked(loaded, "write", write(REPO_PI))) ?? "", /^Autorisation requise — Changes the agent's own configuration \(/);
		assert.match((await asked(loaded, "bash", { command: `cp src/a.ts ${REPO_PI}` })) ?? "", /^Autorisation requise — May change the agent's own configuration \(/);
	});

	it("are asked about outside the project too, where auto mode hands a write to its classifier", async () => {
		const { project, root } = place();
		const elsewhere = path.join(root, "elsewhere");
		files(elsewhere, { [`${PACKAGED}/package.json`]: "{}\n", [LAUNCHER]: SCRIPT, "notes.txt": "x\n" });
		const loaded = await startedAs(path.join(elsewhere, PACKAGED, "dist/cli.js"), path.join(elsewhere, PACKAGED), () => load(project, "auto"));
		assert.match((await asked(loaded, "write", write(path.join(elsewhere, PACKAGED, "package.json")))) ?? "", OF_THE_RUNNING_PI);
		assert.match((await asked(loaded, "write", write(path.join(elsewhere, LAUNCHER)))) ?? "", OF_THE_RUNNING_PI);
		// Any other file there is the classifier's to judge, which no model answers for here.
		assert.match((await asked(loaded, "write", write(path.join(elsewhere, "notes.txt")))) ?? "", /^Autorisation requise — Edits outside the workspace; classifier unavailable/);
	});

	it("are not the project itself, nor what holds it, when pi's package is said to be there: the writes of the project are left to the mode", async () => {
		const { project, root } = place();
		files(project, { "src/a.ts": "export {};\n" });
		for (const packageDir of [project, root]) {
			const loaded = await startedAs(path.join(root, "started.js"), packageDir, () => load(project, "acceptEdits"));
			assert.equal(await asked(loaded, "write", write("src/a.ts")), undefined, packageDir);
			assert.equal(await asked(loaded, "write", write("new.txt")), undefined, packageDir);
		}
	});
});
