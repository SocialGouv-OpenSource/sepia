/**
 * What a session starts without a path to show it, with the real extension loaded by a pi
 * that records (`test/loaded-permissions.ts`): the programs of a folder of the project that
 * the PATH of the process names, the rg and the fd pi starts for its own search tools, and
 * the pi that runs the session with what starts it.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, symlinkSync } from "node:fs";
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
const OF_THE_RUNNING_PI = /^Autorisation requise — Changes the pi this session runs, or what starts it \(/;

/** Runs with another PATH for this process, and puts the first one back. */
async function withPath<T>(value: string, run: () => Promise<T>): Promise<T> {
	try {
		process.env.PATH = value;
		return await run();
	} finally {
		process.env.PATH = MACHINE;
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
			assert.deepEqual(await call(planning, "bash", { command: "cat README.md" }), { asked: undefined, refused: "Read-only mode: this call would change state, which is not allowed until the mode changes" });
		});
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
		assert.match((await asked(loaded, "bash", { command: `cp src/a.ts ${PACKAGED}/dist/bundle/cli.js` })) ?? "", OF_THE_RUNNING_PI);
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
		assert.match((await asked(loaded, "bash", { command: `cp README.md ${LAUNCHER}` })) ?? "", OF_THE_RUNNING_PI);
		assert.match((await asked(loaded, "bash", { command: "mv bin bin-old" })) ?? "", /^Autorisation requise — (?:Changes the pi this session runs, or what starts it|May put another folder in the place of one the session starts programs from)/);
		assert.equal(await asked(loaded, "write", write("src/a.ts")), undefined);
	});

	it("are asked about before the launcher of this package is changed, as everything of the package the session loads is", async () => {
		const { project } = place();
		const loaded = await load(project, "auto");
		const ITS_OWN = /^Autorisation requise — Changes the agent's own configuration \(/;
		assert.match((await asked(loaded, "write", write(REPO_PI))) ?? "", ITS_OWN);
		assert.match((await asked(loaded, "bash", { command: `cp src/a.ts ${REPO_PI}` })) ?? "", ITS_OWN);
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
