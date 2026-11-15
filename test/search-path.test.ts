/**
 * The lookups of `extensions/permissions/search-path.ts`, each held against the program it
 * reproduces: the names bash runs by itself against both bash this project uses, the file a
 * name starts against execvp and bash on generated folders, the PATH of a shell line and the
 * program of a search tool against pi's own functions.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, renameSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { readOnlyCommands, STARTED_BY_A_SCRIPT_OF_THE_TABLES, tableOptions, tableProgramNames } from "../extensions/permissions/bash-analysis.ts";
import {
	BASH_BUILTINS,
	BASH_RESERVED_WORDS,
	programFolders,
	programOfTool,
	programOnPath,
	programsOfLine,
	runsWithoutThePath,
	searchPathOf,
	shellEntries,
} from "../extensions/permissions/search-path.ts";

// Every folder of these tests is made under one of this file's own, which is also the agent
// directory pi's modules read when they are loaded below.
const ROOT = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-search-path-")));
const AGENT_DIR = path.join(ROOT, "agent");
process.env.PI_CODING_AGENT_DIR = AGENT_DIR;
const PI = new URL("../node_modules/@earendil-works/pi-coding-agent/dist/", import.meta.url);

/** A program that prints the mark it is given, whatever it is started with. */
function program(file: string, mark: string, mode = 0o755): void {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `#!/bin/sh\necho ${mark}\n`);
	chmodSync(file, mode);
}

/** The mark of the program at a path, read from the file the kernel reaches. */
const markOf = (file: string | undefined): string | undefined => (file === undefined ? undefined : /^echo (.*)$/m.exec(readFileSync(file, "utf8"))?.[1]);

describe("the names bash runs without looking at the PATH", () => {
	// The host's bash, which pi starts a line with, and the one devbox puts on the PATH.
	const onPath = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
	const shells = [...new Map(["/bin/bash", onPath].filter((shell) => shell !== "").map((shell) => [realpathSync(shell), shell])).values()];
	const answer = (shell: string, script: string): { status: number | null; lines: string[] } => {
		const run = spawnSync(shell, ["--norc", "--noprofile", "-c", script], { encoding: "utf8" });
		return { status: run.status, lines: run.stdout.split("\n").filter((line) => line !== "") };
	};
	const tables = [...new Set([...readOnlyCommands(), ...tableOptions().map((entry) => entry.command[0])])];

	it("are the builtins and the reserved words each bash lists: `compgen -b` and `compgen -k`, and `enable -a` where a bash is built without completion", () => {
		assert.ok(shells.includes("/bin/bash"), "no /bin/bash on this machine");
		let listed = 0;
		for (const shell of shells) {
			const enabled = answer(shell, "enable -a").lines.map((line) => line.split(" ").pop() as string);
			assert.ok(enabled.length > 50, `${shell}: enable -a listed ${enabled.length} builtins`);
			const builtins = answer(shell, "compgen -b");
			const words = answer(shell, "compgen -k");
			if (builtins.status === 0 && words.status === 0) {
				listed++;
				assert.deepEqual([...builtins.lines].sort(), [...BASH_BUILTINS].sort(), `${shell}: compgen -b`);
				assert.deepEqual([...words.lines].sort(), [...BASH_RESERVED_WORDS].sort(), `${shell}: compgen -k`);
				assert.deepEqual([...enabled].sort(), [...builtins.lines].sort(), `${shell}: enable -a against compgen -b`);
			} else {
				// A bash without completion: it has no builtin this does not list, and lacks only those of line editing and completion.
				assert.deepEqual(enabled.filter((name) => !BASH_BUILTINS.has(name)), [], `${shell}: enable -a`);
				assert.deepEqual([...BASH_BUILTINS].filter((name) => !enabled.includes(name)).sort(), ["bind", "compgen", "complete", "compopt"], `${shell}: builtins it lacks`);
			}
			// A reserved word is one for every bash, listed or not.
			const kinds = answer(shell, `for word in ${[...BASH_RESERVED_WORDS].map((word) => `'${word}'`).join(" ")}; do type -t -- "$word"; done`);
			assert.deepEqual([...new Set(kinds.lines)], ["keyword"], `${shell}: type -t of the reserved words`);
			assert.equal(kinds.lines.length, BASH_RESERVED_WORDS.size, `${shell}: type -t of the reserved words`);
		}
		assert.ok(listed > 0, "no bash of this machine lists its builtins with compgen");
	});

	it("are, among the names of the tables, exactly the ones each bash runs by itself", () => {
		assert.ok(tables.length > 50 && tables.includes("cat") && tables.includes("mkdir"), `${tables.length} names`);
		for (const shell of shells) {
			// One line a name: the name, then what bash takes it for.
			const kinds = new Map(answer(shell, `for name in ${tables.join(" ")}; do echo "$name $(type -t -- "$name")"; done`).lines.map((line) => line.split(" ") as [string, string | undefined]));
			assert.equal(kinds.size, tables.length, shell);
			const own = tables.filter((name) => kinds.get(name) === "builtin" || kinds.get(name) === "keyword");
			assert.deepEqual(tables.filter(runsWithoutThePath), own, shell);
			assert.ok(own.includes("echo") && own.includes("pwd") && !own.includes("cat"), `${shell}: ${own.join(" ")}`);
		}
	});

	it("are also every word with a slash: bash runs the file it names", () => {
		assert.equal(runsWithoutThePath("./cat"), true);
		assert.equal(runsWithoutThePath("bin/cat"), true);
		assert.equal(runsWithoutThePath("cat"), false);
	});
});

describe("the programs of the tables that this machine holds as scripts", () => {
	// Where a program is found here: the PATH of this process, and the folders a machine keeps its own in.
	const folders = [...new Set([...(process.env.PATH ?? "").split(":"), "/usr/local/bin", "/usr/bin", "/bin"])].filter((folder) => path.isAbsolute(folder));
	/** Whether a file is one the kernel hands to an interpreter: it starts with `#!`. */
	const isScript = (file: string): boolean => {
		if (statSync(file, { throwIfNoEntry: false })?.isFile() !== true) return false;
		const descriptor = openSync(file, "r");
		try {
			const start = Buffer.alloc(2);
			readSync(descriptor, start, 0, 2, 0);
			return start.toString("latin1") === "#!";
		} finally {
			closeSync(descriptor);
		}
	};
	const scripts = tableProgramNames().flatMap((name) => folders.map((folder) => path.join(folder, name)).filter(isScript).map((file) => ({ name, file })));

	it("are each listed with the names they start in their turn, and are seen to start no other: each is run with a program for every word of its text in front of the PATH", () => {
		for (const [index, { name, file }] of scripts.entries()) {
			assert.ok(Object.hasOwn(STARTED_BY_A_SCRIPT_OF_THE_TABLES, name), `${file} is a script: ${name} is to be listed with the names it starts`);
			// A program under every word of the script: one it starts by name is found here first, and says so.
			const decoys = path.join(ROOT, "scripts-of-the-tables", String(index));
			const started = path.join(decoys, ".started");
			mkdirSync(decoys, { recursive: true });
			const words = new Set(readFileSync(file, "latin1").match(/[A-Za-z_][A-Za-z0-9_.+-]*/g) ?? []);
			for (const word of words) {
				writeFileSync(path.join(decoys, word), `#!/bin/sh\necho "\${0##*/}" >> '${started}'\n`);
				chmodSync(path.join(decoys, word), 0o755);
			}
			const run = spawnSync(file, ["x", "/dev/null"], { cwd: ROOT, env: { PATH: [decoys, ...folders].join(":"), HOME: ROOT }, encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
			assert.equal(run.error, undefined, `${file}: ${run.error}`);
			const names = existsSync(started) ? [...new Set(readFileSync(started, "utf8").split("\n").filter((line) => line !== ""))] : [];
			for (const other of names) assert.ok(STARTED_BY_A_SCRIPT_OF_THE_TABLES[name].includes(other), `${file} starts ${other} by its name: ${name} is to be listed with it`);
		}
		// The names listed are names of programs, which the lookup of a line takes as they are.
		for (const names of Object.values(STARTED_BY_A_SCRIPT_OF_THE_TABLES)) for (const name of names) assert.ok(!name.includes("/") && name !== "", name);
	});
});

describe("the file a name starts", () => {
	/** What stands under the name in one entry of the PATH. */
	const STATES = ["absent", "program", "not to be run", "folder", "link to a program", "link to nothing"] as const;
	type State = (typeof STATES)[number];
	let made = 0;

	/** Three entries of a PATH (a path, the empty entry, a relative one), each holding the name in one state. */
	function layout(states: readonly State[]): { entries: string[]; cwd: string } {
		const base = path.join(ROOT, `layout-${made++}`);
		const cwd = path.join(base, "cwd");
		const folders = [path.join(base, "first"), cwd, path.join(cwd, "rel")];
		states.forEach((state, index) => {
			const file = path.join(folders[index], "tool");
			mkdirSync(folders[index], { recursive: true });
			if (state === "program") program(file, `entry-${index}`);
			if (state === "not to be run") program(file, `entry-${index}`, 0o644);
			if (state === "folder") mkdirSync(file);
			if (state === "link to a program") {
				program(path.join(base, "elsewhere", `tool-${index}`), `elsewhere-${index}`);
				symlinkSync(path.join(base, "elsewhere", `tool-${index}`), file);
			}
			if (state === "link to nothing") symlinkSync(path.join(base, "nowhere"), file);
		});
		return { entries: [folders[0], "", "rel"], cwd };
	}

	it("is the one execvp and bash start, on every layout of three entries: the first that holds a regular file this user may run, links followed", () => {
		let compared = 0;
		let started = 0;
		for (const first of STATES) {
			for (const second of STATES) {
				for (const third of STATES) {
					const { entries, cwd } = layout([first, second, third]);
					const found = markOf(programOnPath("tool", entries, cwd));
					const env = { PATH: entries.join(":") };
					// execvp, through node; then bash, which looks a command word up by itself.
					const direct = spawnSync("tool", [], { cwd, env, encoding: "utf8" });
					const shell = spawnSync("/bin/bash", ["--norc", "--noprofile", "-c", "tool"], { cwd, env, encoding: "utf8" });
					const where = `${first} / ${second} / ${third}`;
					assert.equal(direct.error === undefined ? direct.stdout.trim() : undefined, found, `execvp: ${where}`);
					assert.equal(shell.status === 0 ? shell.stdout.trim() : undefined, found, `bash: ${where}`);
					compared++;
					if (found !== undefined) started++;
				}
			}
		}
		assert.equal(compared, STATES.length ** 3);
		assert.ok(started > 100 && started < compared, `${started} layouts start a program`);
	});
});

describe("the PATH pi gives a shell line", () => {
	it("is the one pi's own function makes: pi's folder of programs in front, unless an entry already names it", async () => {
		const { getShellEnv } = (await import(new URL("utils/shell.js", PI).href)) as { getShellEnv(): Record<string, string | undefined> };
		const agentBin = path.join(AGENT_DIR, "bin");
		const before = process.env.PATH;
		try {
			for (const value of ["/usr/bin:/bin", `/usr/bin:${agentBin}:/bin`, `${agentBin}`, "/usr/bin::/bin", ":/usr/bin", "/usr/bin:", ".", "", undefined]) {
				if (value === undefined) delete process.env.PATH;
				else process.env.PATH = value;
				const pis = getShellEnv().PATH ?? "";
				assert.deepEqual(shellEntries(searchPathOf(process.env, agentBin)), pis.split(":"), JSON.stringify(value));
			}
		} finally {
			process.env.PATH = before;
		}
	});
});

describe("the program pi starts for its grep and its find", () => {
	/** What stands under the program's name in pi's own folder of programs. */
	const IN_THE_FOLDER_OF_PI = ["absent", "program", "not to be run", "folder"] as const;
	let made = 0;

	it("is the one pi's own lookup gives, on every layout of pi's folder of programs and two entries of the PATH", async () => {
		// pi reads where its folder of programs is once, when the module is loaded: in the agent directory of this file.
		const { getToolPath } = (await import(new URL("utils/tools-manager.js", PI).href)) as { getToolPath(tool: "rg" | "fd"): string | null };
		const agentBin = path.join(AGENT_DIR, "bin");
		mkdirSync(AGENT_DIR, { recursive: true });
		const before = process.env.PATH;
		let compared = 0;
		const outcomes = new Set<string>();
		try {
			for (const [tool, binary, names] of [["grep", "rg", ["rg"]], ["find", "fd", ["fd", "fdfind"]]] as const) {
				// What an entry of the PATH holds: nothing, or the names pi tries, each to be run or not.
				const held = ["nothing", ...names.flatMap((name) => [name, `${name} not to be run`]), ...(names.length > 1 ? [names.join(" and ")] : [])];
				for (const own of IN_THE_FOLDER_OF_PI) {
					for (const first of held) {
						for (const second of held) {
							const base = path.join(ROOT, `tools-${made++}`);
							const entries = [path.join(base, "first"), path.join(base, "second")];
							[first, second].forEach((state, index) => {
								mkdirSync(entries[index], { recursive: true });
								for (const name of names) {
									if (state === name || state === names.join(" and ")) program(path.join(entries[index], name), `${name}-of-entry-${index}`);
									if (state === `${name} not to be run`) program(path.join(entries[index], name), `${name}-of-entry-${index}`, 0o644);
								}
							});
							// pi's folder of programs is a link this test points at the folder of each layout in turn.
							const folder = path.join(base, "folder-of-pi");
							mkdirSync(folder);
							if (own === "program") program(path.join(folder, binary), "of-the-folder-of-pi");
							if (own === "not to be run") program(path.join(folder, binary), "of-the-folder-of-pi", 0o644);
							if (own === "folder") mkdirSync(path.join(folder, binary));
							symlinkSync(folder, `${agentBin}.next`);
							renameSync(`${agentBin}.next`, agentBin);
							process.env.PATH = entries.join(":");
							const pis = getToolPath(binary);
							const mine = programOfTool(tool, { entries, agentBin }, base);
							const where = `${tool}: pi's folder ${own}, then ${first}, then ${second}`;
							// pi starts what its lookup gave: a path as it is, a name through the PATH.
							if (pis === null) assert.equal(mine, undefined, where);
							else if (pis.includes("/")) assert.equal(mine, pis, where);
							else assert.equal(markOf(mine), spawnSync(pis, [], { encoding: "utf8" }).stdout.trim(), where);
							outcomes.add(pis === null ? "none" : pis.includes("/") ? "pi's folder" : pis);
							compared++;
						}
					}
				}
			}
		} finally {
			process.env.PATH = before;
		}
		assert.equal(compared, 4 * 3 * 3 + 4 * 6 * 6);
		assert.deepEqual([...outcomes].sort(), ["fd", "fdfind", "none", "pi's folder", "rg"]);
	});
});

describe("the folders of a PATH inside the workspace", () => {
	it("are each given as written and as the kernel reaches it, but a root and what holds one: a folder below a root is one whoever works in it", () => {
		const root = path.join(ROOT, "workspace");
		const outside = path.join(ROOT, "outside");
		for (const folder of [path.join(root, "bin"), path.join(root, "real"), path.join(root, "sub"), path.join(outside, "bin")]) mkdirSync(folder, { recursive: true });
		symlinkSync("real", path.join(root, "linked"));
		symlinkSync(path.join(outside, "bin"), path.join(root, "leaves"));
		const folders = (entries: string[], cwd = root, agentBin?: string) => programFolders({ entries, agentBin }, cwd, [root], path.join(ROOT, "home")).sort();
		assert.deepEqual(folders([path.join(root, "bin"), "/usr/bin", path.join(outside, "bin")]), [path.join(root, "bin")]);
		assert.deepEqual(folders([path.join(root, "linked")]), [path.join(root, "linked"), path.join(root, "real")]);
		// As written inside the workspace, as reached outside: the one as written.
		assert.deepEqual(folders([path.join(root, "leaves")]), [path.join(root, "leaves")]);
		assert.deepEqual(folders(["", ".", root, ROOT, "/"]), []);
		assert.deepEqual(folders(["bin", "./sub/../bin", "not-there/bin"]), [path.join(root, "bin"), path.join(root, "not-there/bin")]);
		assert.deepEqual(folders(["."], path.join(root, "sub")), [path.join(root, "sub")]);
		assert.deepEqual(folders([path.join(root, "sub"), ""], path.join(root, "sub")), [path.join(root, "sub")]);
		assert.deepEqual(folders([".."], path.join(root, "sub")), []);
		assert.deepEqual(folders(["../bin"], path.join(root, "sub")), [path.join(root, "bin")]);
		// An entry that starts with a tilde, as bash reads it and as execvp does.
		mkdirSync(path.join(root, "~/kept"), { recursive: true });
		const homed = (entries: string[], home: string) => programFolders({ entries }, root, [root], home).sort();
		assert.deepEqual(homed(["~/kept"], root), [path.join(root, "kept"), path.join(root, "~/kept")]);
		assert.deepEqual(homed(["~/kept"], outside), [path.join(root, "~/kept")]);
		assert.deepEqual(homed(["~", "~+"], path.join(root, "sub")), [path.join(root, "sub"), path.join(root, "~"), path.join(root, "~+")]);
		assert.deepEqual(homed(["~+"], root), [path.join(root, "~+")]);
		// pi's own folder of programs is an entry of the PATH of a line.
		assert.deepEqual(folders(["/usr/bin"], root, path.join(root, "agent/bin")), [path.join(root, "agent/bin")]);
	});
});

describe("the file a command word of a shell line starts", () => {
	const NAME = "tool";
	/** An entry of a PATH, with the folder bash reads it as from a home and a directory, and the one execvp reads it as. */
	const ENTRIES: readonly { entry: string; bash: (home: string, cwd: string) => string; execvp: (cwd: string) => string }[] = [
		{ entry: "~/tools", bash: (home) => `${home}/tools`, execvp: (cwd) => `${cwd}/~/tools` },
		{ entry: "~", bash: (home) => home, execvp: (cwd) => `${cwd}/~` },
		{ entry: "~+/sub", bash: (_home, cwd) => `${cwd}/sub`, execvp: (cwd) => `${cwd}/~+/sub` },
		{ entry: "~+", bash: (_home, cwd) => cwd, execvp: (cwd) => `${cwd}/~+` },
		{ entry: "rel", bash: (_home, cwd) => `${cwd}/rel`, execvp: (cwd) => `${cwd}/rel` },
	];
	const onPath = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
	const shells = [...new Map(["/bin/bash", onPath].filter((shell) => shell !== "").map((shell) => [realpathSync(shell), shell])).values()];
	let made = 0;

	it("is, with a tilde at the start of an entry, the one each bash starts: the home directory outside its POSIX mode, and the folder execvp reads there in that mode", () => {
		let compared = 0;
		const differ = new Set<string>();
		for (const first of ENTRIES) {
			for (const second of ENTRIES) {
				if (first === second) continue;
				// Which of the four folders the two entries may stand for hold the program.
				for (let held = 0; held < 16; held++) {
					const base = path.join(ROOT, `tilde-${made++}`);
					const home = path.join(base, "home");
					const cwd = path.join(base, "cwd");
					for (const folder of [home, cwd]) mkdirSync(folder, { recursive: true });
					const folders = [first.bash(home, cwd), first.execvp(cwd), second.bash(home, cwd), second.execvp(cwd)];
					folders.forEach((folder, index) => {
						if ((held >> index) & 1) program(path.join(folder, NAME), `folder-${index}`);
					});
					const entries = [first.entry, second.entry];
					const env = { PATH: entries.join(":"), HOME: home };
					const where = `PATH=${env.PATH}, held ${held.toString(2).padStart(4, "0")}`;
					const asBash = markOf(programOnPath(NAME, entries, cwd, home));
					const asExecvp = markOf(programOnPath(NAME, entries, cwd));
					for (const shell of shells) {
						const run = spawnSync(shell, ["--norc", "--noprofile", "-c", NAME], { cwd, env, encoding: "utf8" });
						assert.equal(run.status === 0 ? run.stdout.trim() : undefined, asBash, `${shell}: ${where}`);
					}
					const posix = spawnSync("/bin/bash", ["--norc", "--noprofile", "-c", NAME], { cwd, env: { ...env, POSIXLY_CORRECT: "1" }, encoding: "utf8" });
					assert.equal(posix.status === 0 ? posix.stdout.trim() : undefined, asExecvp, `bash in POSIX mode: ${where}`);
					const direct = spawnSync(NAME, [], { cwd, env, encoding: "utf8" });
					assert.equal(direct.error === undefined ? direct.stdout.trim() : undefined, asExecvp, `execvp: ${where}`);
					// A line may be run by a bash in either mode: both files are ones its word may start.
					const either = programsOfLine(NAME, { entries }, cwd, home).map(markOf);
					assert.deepEqual([...new Set([asBash, asExecvp].filter((mark) => mark !== undefined))].sort(), [...either].sort(), where);
					if (asBash !== asExecvp) differ.add(env.PATH);
					compared++;
				}
			}
		}
		assert.equal(compared, ENTRIES.length * (ENTRIES.length - 1) * 16);
		// The two readings part on every PATH that holds a tilde.
		assert.equal(differ.size, ENTRIES.length * (ENTRIES.length - 1));
	});

	it("is not looked for in the home of another user, which bash reads an entry as and this does not name", () => {
		const base = path.join(ROOT, `tilde-${made++}`);
		program(path.join(base, "machine", NAME), "of-the-machine");
		assert.equal(markOf(programOnPath(NAME, ["~no-such-user-of-this-test/tools", path.join(base, "machine")], base, path.join(base, "home"))), "of-the-machine");
	});
});

describe("the directory pi's own search tools start their program in", () => {
	it("is the folder searched for grep, and the one pi works in for find and for a file searched: a relative entry of the PATH is read from there", async () => {
		// No download of a program the PATH lacks.
		process.env.PI_OFFLINE = "1";
		const { createGrepToolDefinition, createFindToolDefinition } = (await import(new URL("index.js", PI).href)) as {
			createGrepToolDefinition(cwd: string): unknown;
			createFindToolDefinition(cwd: string): unknown;
		};
		type Tool = { execute(id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: unknown, ctx: unknown): Promise<unknown> };
		const base = path.join(ROOT, "searched");
		const project = path.join(base, "project");
		const ran = path.join(base, "ran.log");
		// A program that says where it was started, under the names pi starts by itself.
		for (const name of ["rg", "fd"]) {
			mkdirSync(path.join(project, "sub"), { recursive: true });
			writeFileSync(path.join(project, "sub", name), `#!/bin/sh\necho "${name} started in $PWD" >> ${ran}\n`);
			chmodSync(path.join(project, "sub", name), 0o755);
		}
		mkdirSync(path.join(project, "src"));
		writeFileSync(path.join(project, "src/a.txt"), "needle\n");
		writeFileSync(path.join(project, "sub/b.txt"), "needle\n");
		symlinkSync("sub", path.join(project, "linked"));
		// pi's folder of programs holds none: the names are looked for on the PATH.
		const agentBin = path.join(AGENT_DIR, "bin");
		mkdirSync(AGENT_DIR, { recursive: true });
		mkdirSync(path.join(base, "folder-of-pi"), { recursive: true });
		symlinkSync(path.join(base, "folder-of-pi"), `${agentBin}.next`);
		renameSync(`${agentBin}.next`, agentBin);
		const before = { path: process.env.PATH ?? "", cwd: process.cwd() };
		const entries = [".", ...before.path.split(":")];
		assert.ok(programOnPath("rg", before.path.split(":"), project) !== undefined && programOnPath("fd", before.path.split(":"), project) !== undefined, "the PATH of this run holds no rg or no fd");
		try {
			process.chdir(project);
			process.env.PATH = entries.join(":");
			for (const [tool, make, name] of [["grep", createGrepToolDefinition, "rg"], ["find", createFindToolDefinition, "fd"]] as const) {
				for (const searched of [undefined, "sub", "linked", "src", "sub/b.txt"]) {
					writeFileSync(ran, "");
					const input = tool === "grep" ? { pattern: "needle", path: searched } : { pattern: "*.txt", path: searched };
					try {
						await (make(project) as Tool).execute(`${tool}-1`, input, AbortSignal.timeout(20_000), undefined, { cwd: project, model: undefined });
					} catch {
						// What the tool makes of the output of a program that is not the one it expects is not the matter here.
					}
					const started = readFileSync(ran, "utf8").trim();
					// The folder the engine gives: for grep the one searched when it is a folder, as the kernel reaches it.
					const place = searched === undefined ? project : realpathSync(path.join(project, searched));
					const startedIn = tool === "grep" && place !== path.join(project, "sub/b.txt") ? place : project;
					const mine = programOfTool(tool, { entries, agentBin }, project, startedIn);
					const planted = path.join(project, "sub", name);
					assert.equal(mine === planted, started !== "", `${tool} ${searched}: pi started ${JSON.stringify(started)}, and this says ${mine}`);
					if (started !== "") assert.equal(started, `${name} started in ${path.join(project, "sub")}`, `${tool} ${searched}`);
				}
			}
			// The cases above hold both answers.
			writeFileSync(ran, "");
			assert.equal(programOfTool("grep", { entries, agentBin }, project, path.join(project, "sub")), path.join(project, "sub/rg"));
			assert.notEqual(programOfTool("find", { entries, agentBin }, project), path.join(project, "sub/fd"));
		} finally {
			process.chdir(before.cwd);
			process.env.PATH = before.path;
		}
	});
});
