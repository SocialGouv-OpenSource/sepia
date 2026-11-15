/**
 * The lookups of `extensions/permissions/search-path.ts`, each held against the program it
 * reproduces: the names bash runs by itself against both bash this project uses, the file a
 * name starts against execvp and bash on generated folders, the PATH of a shell line and the
 * program of a search tool against pi's own functions.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, renameSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { readOnlyCommands, STARTED_BY_A_SCRIPT_OF_THE_TABLES, tableOptions, tableProgramNames } from "../extensions/permissions/bash-analysis.ts";
import {
	BASH_BUILTINS,
	BASH_RESERVED_WORDS,
	entriesInside,
	programFolders,
	programOnPath,
	programsOfLine,
	programsOfTool,
	runsWithoutThePath,
	searchPathOf,
	shellEntries,
	sourcedOnPath,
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

/** A program that writes down the mark it is given, what it is started with and where, each time it is started. */
function recorder(file: string, mark: string, log: string, mode = 0o755): void {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' "${mark} [$*] in $PWD" >> '${log}'\necho ${mark}\n`);
	chmodSync(file, mode);
}

/** What the recorders wrote down, a start a line, and the log emptied. */
function recorded(log: string): string[] {
	const starts = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((line) => line !== "") : [];
	writeFileSync(log, "");
	return starts;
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
	function layout(states: readonly (State | "not to be read")[]): { entries: string[]; cwd: string } {
		const base = path.join(ROOT, `layout-${made++}`);
		const cwd = path.join(base, "cwd");
		const folders = [path.join(base, "first"), cwd, path.join(cwd, "rel")];
		states.forEach((state, index) => {
			const file = path.join(folders[index], "tool");
			mkdirSync(folders[index], { recursive: true });
			if (state === "program") program(file, `entry-${index}`);
			if (state === "not to be run") program(file, `entry-${index}`, 0o644);
			if (state === "not to be read") program(file, `entry-${index}`, 0o000);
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

	it("is, for a name a shell is told to read as a script, the file sh and each bash in its POSIX mode read, on every layout of three entries: the first regular file, whether or not it may be run, and the next where bash passes over one it may not read", () => {
		const onPath = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
		const shells: [string, string[]][] = [["/bin/sh", []], ...[...new Map(["/bin/bash", onPath].filter((shell) => shell !== "").map((shell) => [realpathSync(shell), shell])).values()].map((shell): [string, string[]] => [shell, ["--norc", "--noprofile", "--posix"]])];
		assert.ok(shells.length >= 2, "no bash on this machine");
		/** The mark of a file a shell may read; undefined for one it may not. */
		const markAt = (file: string): string | undefined => {
			try {
				return markOf(file);
			} catch {
				return undefined;
			}
		};
		let compared = 0;
		let read = 0;
		let passedOver = 0;
		const states = [...STATES, "not to be read"] as const;
		for (const first of states) {
			for (const second of states) {
				for (const third of states) {
					const { entries, cwd } = layout([first, second, third]);
					const files = sourcedOnPath("tool", entries, cwd);
					const marks = files.map(markAt);
					const readable = marks.filter((mark) => mark !== undefined);
					const where = `${first} / ${second} / ${third}`;
					// Every file given but the last is one that may not be read.
					assert.deepEqual(marks.slice(0, -1).filter((mark) => mark !== undefined), [], where);
					for (const [shell, options] of shells) {
						const run = spawnSync(shell, [...options, "-c", ". tool"], { cwd, env: { PATH: entries.join(":") }, encoding: "utf8" });
						const mark = run.status === 0 ? run.stdout.trim() : undefined;
						// What a shell read is a file this gives, and a shell reads none where this gives none it may read.
						if (mark !== undefined) assert.ok(readable.includes(mark), `${shell} ${options.join(" ")}: ${where}: read ${mark}, and this gives ${JSON.stringify(marks)}`);
						if (readable.length === 0) assert.equal(mark, undefined, `${shell}: ${where}`);
						// Where the first regular file may be read, every shell reads that one.
						if (marks.length === 1 && marks[0] !== undefined) assert.equal(mark, marks[0], `${shell} ${options.join(" ")}: ${where}`);
						// Past a file it may not read, bash goes on to the next; sh stops there.
						if (marks.length > 1 && mark !== undefined) passedOver++;
						compared++;
					}
					if (readable.length > 0) read++;
				}
			}
		}
		assert.equal(compared, states.length ** 3 * shells.length);
		assert.ok(read > 200 && read < states.length ** 3, `${read} layouts hold a file a shell reads`);
		assert.ok(passedOver > 0, "no bash was seen to pass over a file it may not read");
		// A file that may not be run is read where no program is started.
		const { entries, cwd } = layout(["not to be run", "program", "absent"]);
		assert.equal(markAt(sourcedOnPath("tool", entries, cwd)[0]), "entry-0");
		assert.equal(markOf(programOnPath("tool", entries, cwd)), "entry-1");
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

	it("is the one pi's own lookup gives, on every layout of pi's folder of programs and two entries of the PATH, and pi runs to find it the name it keeps, and no name the PATH leads nowhere for", async () => {
		// pi reads where its folder of programs is once, when the module is loaded: in the agent directory of this file.
		const { getToolPath } = (await import(new URL("utils/tools-manager.js", PI).href)) as { getToolPath(tool: "rg" | "fd"): string | null };
		const agentBin = path.join(AGENT_DIR, "bin");
		mkdirSync(AGENT_DIR, { recursive: true });
		const before = process.env.PATH;
		const log = path.join(ROOT, "tools-started.log");
		let compared = 0;
		let ranToBeFound = 0;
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
									if (state === name || state === names.join(" and ")) recorder(path.join(entries[index], name), `${name}-of-entry-${index}`, log);
									if (state === `${name} not to be run`) recorder(path.join(entries[index], name), `${name}-of-entry-${index}`, log, 0o644);
								}
							});
							// pi's folder of programs is a link this test points at the folder of each layout in turn.
							const folder = path.join(base, "folder-of-pi");
							mkdirSync(folder);
							if (own === "program") recorder(path.join(folder, binary), "of-the-folder-of-pi", log);
							if (own === "not to be run") recorder(path.join(folder, binary), "of-the-folder-of-pi", log, 0o644);
							if (own === "folder") mkdirSync(path.join(folder, binary));
							symlinkSync(folder, `${agentBin}.next`);
							renameSync(`${agentBin}.next`, agentBin);
							process.env.PATH = entries.join(":");
							recorded(log);
							const pis = getToolPath(binary);
							// What pi ran to find the program: each name it tried that the PATH resolves, with `--version`.
							const ran = recorded(log);
							const mine = programsOfTool(tool, { entries, agentBin }, process.cwd());
							const where = `${tool}: pi's folder ${own}, then ${first}, then ${second}`;
							// pi starts what its lookup gave: a path as it is, a name through the PATH.
							if (pis === null) assert.deepEqual(mine, [], where);
							else if (pis.includes("/")) assert.deepEqual(mine, [pis], where);
							else assert.deepEqual(mine.map(markOf), [spawnSync(pis, [], { encoding: "utf8" }).stdout.trim()], where);
							// A program of pi's own folder is started by its path alone; a name of the PATH is run once to be found.
							assert.deepEqual(ran, pis === null || pis.includes("/") ? [] : [`${markOf(mine[0])} [--version] in ${process.cwd()}`], where);
							ranToBeFound += ran.length;
							recorded(log);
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
		// Where pi's own folder holds nothing under the name and an entry of the PATH holds one of the names to be run: 5 layouts of 9 for rg, 27 of 36 for fd.
		assert.equal(ranToBeFound, 5 + 27);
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
		const folders = (entries: string[], cwd = root, agentBin?: string) => programFolders({ entries, agentBin }, cwd, [root], path.join(ROOT, "home")).folders.sort();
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
		// A relative entry stands for the folder of that name under the root as under the directory worked in.
		assert.deepEqual(folders(["bin"], path.join(root, "sub")), [path.join(root, "bin"), path.join(root, "sub/bin")]);
		assert.deepEqual(folders(["./bin", "~+/bin"], path.join(root, "sub")), [path.join(root, "bin"), path.join(root, "sub/bin"), path.join(root, "sub/~+/bin"), path.join(root, "~+/bin")]);
		assert.deepEqual(folders(["linked/x"], path.join(root, "sub")), [path.join(root, "linked/x"), path.join(root, "real/x"), path.join(root, "sub/linked/x")]);
		// Under every root: the project and a directory added to the workspace.
		const added = path.join(ROOT, "added");
		assert.deepEqual(programFolders({ entries: ["bin", path.join(root, "real")] }, path.join(root, "sub"), [root, added], path.join(ROOT, "home")).folders.sort(), [path.join(added, "bin"), path.join(root, "bin"), path.join(root, "real"), path.join(root, "sub/bin")]);
		// An entry that starts with a tilde, as bash reads it and as execvp does.
		mkdirSync(path.join(root, "~/kept"), { recursive: true });
		const homed = (entries: string[], home: string) => programFolders({ entries }, root, [root], home).folders.sort();
		assert.deepEqual(homed(["~/kept"], root), [path.join(root, "kept"), path.join(root, "~/kept")]);
		assert.deepEqual(homed(["~/kept"], outside), [path.join(root, "~/kept")]);
		assert.deepEqual(homed(["~", "~+"], path.join(root, "sub")), [path.join(root, "sub"), path.join(root, "~"), path.join(root, "~+")]);
		assert.deepEqual(homed(["~+"], root), [path.join(root, "~+")]);
		// pi's own folder of programs is an entry of the PATH of a line.
		assert.deepEqual(folders(["/usr/bin"], root, path.join(root, "agent/bin")), [path.join(root, "agent/bin")]);
	});

	it("are told apart by whether the entry names its folder in full: written from the root of the file system, or under the home of the user as bash reads a tilde", () => {
		const root = path.join(ROOT, "fixed-workspace");
		for (const folder of ["bin", "real", "sub", "kept"]) mkdirSync(path.join(root, folder), { recursive: true });
		symlinkSync("real", path.join(root, "linked"));
		const fixed = (entries: string[], cwd = root, home = path.join(ROOT, "home")) => programFolders({ entries }, cwd, [root], home).fixed.sort();
		assert.deepEqual(fixed([path.join(root, "bin"), path.join(root, "linked"), "/usr/bin"]), [path.join(root, "bin"), path.join(root, "linked"), path.join(root, "real")]);
		// Read from the directory a program is started in, the entry names no folder by itself.
		assert.deepEqual(fixed(["bin", "./real", "", ".", "~+/kept", "~+"], path.join(root, "sub")), []);
		// A tilde bash reads as the home of the user: the folder under that home, not the one of that name execvp reads.
		assert.deepEqual(fixed(["~/kept", "~"], root, root), [path.join(root, "kept")]);
		const own = os.userInfo();
		assert.deepEqual(programFolders({ entries: [`~${own.username}/kept`] }, "/", [own.homedir], "/nowhere").fixed, [path.join(own.homedir, "kept")]);
	});

	it("are told apart by whether every agent of the session keeps them: the ones an entry names in full and the ones a relative entry stands for under a root, not the one under the directory of an agent alone", () => {
		const root = path.join(ROOT, "shared-workspace");
		const added = path.join(ROOT, "shared-added");
		for (const folder of ["bin", "sub/bin", "sub/tools", "kept"]) mkdirSync(path.join(root, folder), { recursive: true });
		const shared = (entries: string[], cwd = root, roots = [root]) => programFolders({ entries }, cwd, roots, root).shared.sort();
		// At work at the root, the folder under the directory worked in is the one under the root.
		assert.deepEqual(shared(["bin", "./kept"]), [path.join(root, "bin"), path.join(root, "kept")]);
		// An agent given another directory: the folder under the root, and not the one under its own.
		assert.deepEqual(shared(["bin"], path.join(root, "sub")), [path.join(root, "bin")]);
		assert.deepEqual(programFolders({ entries: ["bin"] }, path.join(root, "sub"), [root], root).folders.sort(), [path.join(root, "bin"), path.join(root, "sub/bin")]);
		assert.deepEqual(shared([".", "", "tools", "~+/tools"], path.join(root, "sub")), [path.join(root, "tools"), path.join(root, "~+/tools")]);
		// Named in full, a folder is the same for every agent, the one under the directory of an agent too; so is one under the home as bash reads a tilde.
		assert.deepEqual(shared([path.join(root, "sub/bin"), "bin", "~/kept"], path.join(root, "sub")), [path.join(root, "bin"), path.join(root, "kept"), path.join(root, "sub/bin"), path.join(root, "~/kept")]);
		// Under each root.
		assert.deepEqual(shared(["bin"], path.join(root, "sub"), [root, added]), [path.join(added, "bin"), path.join(root, "bin")]);
	});

	it("come with every symbolic link below a root that the kernel goes through on its way to the folder of an entry, wherever that folder lies", () => {
		const root = path.join(ROOT, "links-workspace");
		const outside = path.join(ROOT, "links-outside");
		mkdirSync(path.join(root, "profile"), { recursive: true });
		mkdirSync(path.join(root, "releases/v2/bin"), { recursive: true });
		mkdirSync(path.join(outside, "store/bin"), { recursive: true });
		// default -> default-2-link -> a store outside; live -> current -> releases/v2.
		symlinkSync(path.join(outside, "store"), path.join(root, "profile/default-2-link"));
		symlinkSync("default-2-link", path.join(root, "profile/default"));
		symlinkSync("current", path.join(root, "live"));
		symlinkSync("releases/v2", path.join(root, "current"));
		symlinkSync(path.join(root, "current"), path.join(outside, "through"));
		symlinkSync(path.join(outside, "store"), path.join(outside, "alias"));
		const links = (entries: string[], cwd = root) => programFolders({ entries }, cwd, [root], path.join(ROOT, "home")).links.sort();
		assert.deepEqual(links([path.join(root, "profile/default/bin")]), [path.join(root, "profile/default"), path.join(root, "profile/default-2-link")]);
		assert.deepEqual(links([path.join(root, "live/bin")]), [path.join(root, "current"), path.join(root, "live")]);
		// An entry outside the roots that goes through a link of the workspace, and one that goes through none.
		assert.deepEqual(links([path.join(outside, "through/bin")]), [path.join(root, "current")]);
		assert.deepEqual(links([path.join(outside, "alias/bin"), path.join(outside, "store/bin"), path.join(root, "releases/v2/bin"), "/usr/bin"]), []);
		// A relative entry is followed from the directory worked in and from the root.
		assert.deepEqual(links(["live/bin"], path.join(root, "releases")), [path.join(root, "current"), path.join(root, "live")]);
		// A link on the way is no folder of the PATH: the folder is, by each name that leads to it.
		assert.deepEqual(programFolders({ entries: [path.join(root, "live/bin")] }, root, [root], path.join(ROOT, "home")).folders.sort(), [path.join(root, "current/bin"), path.join(root, "live/bin"), path.join(root, "releases/v2/bin")]);
	});

	it("are each given as it is spelled through every symbolic link below a root on the way to it too: with a folder in the place of that link, that is where the entry leads", () => {
		const root = path.join(ROOT, "through-workspace");
		const outside = path.join(ROOT, "through-outside");
		for (const folder of [path.join(root, "profile"), path.join(root, "b"), path.join(root, "sub"), path.join(outside, "store/bin")]) mkdirSync(folder, { recursive: true });
		// default -> default-2-link -> a store outside; a -> b/next -> the same store, the second link in another folder than the first; gone -> gone-2 -> nothing.
		symlinkSync(path.join(outside, "store"), path.join(root, "profile/default-2-link"));
		symlinkSync("default-2-link", path.join(root, "profile/default"));
		symlinkSync(path.join(outside, "store"), path.join(root, "b/next"));
		symlinkSync("b/next", path.join(root, "a"));
		symlinkSync(path.join(outside, "not-there"), path.join(root, "profile/gone-2"));
		symlinkSync("gone-2", path.join(root, "profile/gone"));
		symlinkSync(path.join(outside, "store"), path.join(outside, "alias"));
		const kept = (entries: string[], cwd = root) => programFolders({ entries }, cwd, [root], path.join(ROOT, "home"));
		const folders = (entries: string[], cwd = root) => kept(entries, cwd).folders.sort();
		assert.deepEqual(folders([path.join(root, "profile/default/bin")]), [path.join(root, "profile/default-2-link/bin"), path.join(root, "profile/default/bin")]);
		assert.deepEqual(folders([path.join(root, "a/bin")]), [path.join(root, "a/bin"), path.join(root, "b/next/bin")]);
		// A link that leads nowhere is one a folder may be made in the place of all the same.
		assert.deepEqual(folders([path.join(root, "profile/gone/bin")]), [path.join(root, "profile/gone-2/bin"), path.join(root, "profile/gone/bin")]);
		// An entry read from the directory a program is started in, from each place it is read from.
		assert.deepEqual(folders(["profile/default/bin"], path.join(root, "sub")), [path.join(root, "profile/default-2-link/bin"), path.join(root, "profile/default/bin"), path.join(root, "sub/profile/default/bin")]);
		// What follows a link is taken as the kernel takes it behind a folder: two dots lead out of it.
		assert.deepEqual(folders([`${root}/profile/default/x/../bin`]), [path.join(root, "profile/default-2-link/bin"), path.join(root, "profile/default/bin")]);
		assert.deepEqual(folders([`${root}/profile/default/../tools`]), [path.join(root, "profile/tools")]);
		// An entry that is a link itself: each link on the way is the folder by another name. A link outside every root gives none.
		assert.deepEqual(folders([path.join(root, "profile/default")]), [path.join(root, "profile/default"), path.join(root, "profile/default-2-link")]);
		assert.deepEqual(folders([path.join(outside, "alias/bin"), path.join(outside, "store/bin")]), []);
		// Such a spelling is a place the folder is written by: the folders an entry names in full, and the ones every agent keeps, are the ones the entry names.
		assert.deepEqual(kept([path.join(root, "profile/default/bin")]).fixed, [path.join(root, "profile/default/bin")]);
		assert.deepEqual(kept([path.join(root, "profile/default/bin"), "a/bin"]).shared.sort(), [path.join(root, "a/bin"), path.join(root, "profile/default/bin")]);
		// What the kernel does: by the name of the link, a program is written into the folder the entry leads to; and with a folder in
		// the place of that link, the program made under the same name is the one the entry leads to, two dots behind the link included.
		const entries = [path.join(root, "profile/default/bin"), `${root}/profile/default/x/../bin`, path.join(root, "a/bin")];
		program(path.join(root, "profile/default-2-link/bin/tool"), "written through the link");
		assert.equal(realpathSync(path.join(outside, "store/bin/tool")), path.join(outside, "store/bin/tool"));
		for (const entry of entries.slice(0, 1)) assert.equal(markOf(programOnPath("tool", [entry], root)), "written through the link");
		for (const link of ["profile/default-2-link", "b/next"]) {
			unlinkSync(path.join(root, link));
			mkdirSync(path.join(root, link, "x"), { recursive: true });
			program(path.join(root, link, "bin/tool"), `in the place of ${link}`);
		}
		assert.equal(markOf(programOnPath("tool", [entries[0]], root)), "in the place of profile/default-2-link");
		assert.equal(markOf(programOnPath("tool", [entries[1]], root)), "in the place of profile/default-2-link");
		assert.equal(markOf(programOnPath("tool", [entries[2]], root)), "in the place of b/next");
		for (const [entry, spelling] of [[entries[0], "profile/default-2-link/bin"], [entries[1], "profile/default-2-link/bin"], [entries[2], "b/next/bin"]]) assert.equal(realpathSync.native(`${entry}/tool`), path.join(root, spelling, "tool"));
	});
});

describe("the entries of a PATH that may lead a name into the workspace", () => {
	it("are, for a session, the ones read from the directory a program is started in, the ones the kernel reaches at a root or inside one, and the ones it reaches nowhere, whatever the reason: the folder of such an entry may be made, or reached, later", () => {
		const root = path.join(ROOT, "inside-workspace");
		const added = path.join(ROOT, "inside-added");
		const outside = path.join(ROOT, "inside-outside");
		for (const folder of [path.join(root, "bin"), path.join(added, "bin"), path.join(outside, "bin"), path.join(outside, "closed/bin")]) mkdirSync(folder, { recursive: true });
		// Reached inside from outside, reached outside from inside, a link whose target is not there, a loop of links.
		symlinkSync(path.join(root, "bin"), path.join(outside, "alias"));
		symlinkSync(path.join(outside, "bin"), path.join(root, "leaves"));
		symlinkSync(path.join(root, "tools"), path.join(outside, "dangling"));
		symlinkSync(path.join(outside, "loop"), path.join(outside, "loop"));
		const inside = (entries: string[], roots = [root]) => entriesInside({ entries }, roots);
		const reached = [path.join(root, "bin"), path.join(outside, "alias"), root];
		const relative = ["", ".", "bin", "./node_modules/.bin", "~/bin"];
		// Nothing there yet, inside a root or outside every one; a link that leads to nothing yet; a loop.
		const nowhere = [path.join(root, "later"), path.join(root, ".venv/bin"), path.join(outside, "later"), path.join(outside, "dangling"), path.join(outside, "loop"), path.join(outside, "dangling/bin")];
		const elsewhere = [path.join(root, "leaves"), path.join(outside, "bin"), "/usr/bin", "/", ROOT];
		assert.deepEqual(inside([...elsewhere, ...reached, ...relative, ...nowhere]), [...reached, ...relative, ...nowhere]);
		// Under every root.
		assert.deepEqual(inside([path.join(added, "bin"), path.join(root, "bin"), path.join(outside, "bin")], [root, added]), [path.join(added, "bin"), path.join(root, "bin")]);
		// pi's own folder of programs is an entry of the PATH of a line.
		assert.deepEqual(entriesInside({ entries: ["/usr/bin"], agentBin: path.join(root, "agent/bin") }, [root]), [path.join(root, "agent/bin")]);
		// A folder that may not be entered: the kernel reaches nothing through it for this user.
		chmodSync(path.join(outside, "closed"), 0o000);
		try {
			const entered = (() => {
				try {
					return statSync(path.join(outside, "closed/bin")).isDirectory();
				} catch {
					return false;
				}
			})();
			// A user the kernel lets through every folder reaches it, outside every root.
			assert.deepEqual(inside([path.join(outside, "closed/bin")]), entered ? [] : [path.join(outside, "closed/bin")]);
		} finally {
			chmodSync(path.join(outside, "closed"), 0o755);
		}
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
					const lookup = programsOfLine(NAME, { entries }, cwd, home);
					assert.equal(lookup.unnamed, undefined, where);
					const either = lookup.files.map(markOf);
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

	it("is, under an entry written with the name of the user pi runs as, the one each bash starts: in the home the user database gives whatever HOME says, and not there in its POSIX mode", () => {
		const own = os.userInfo();
		let compared = 0;
		// Whether the folder the user database leads the entry to holds the program.
		for (let held = 0; held < 2; held++) {
			const base = path.join(ROOT, `tilde-${made++}`);
			const home = path.join(base, "home");
			const cwd = path.join(base, "cwd");
			const tools = path.join(base, "tools");
			for (const folder of [home, cwd, tools]) mkdirSync(folder, { recursive: true });
			// The folder of this test, written from the home the user database gives: the kernel takes the two dots there.
			const entry = `~${own.username}/${path.relative(own.homedir, tools)}`;
			assert.equal(realpathSync.native(`${own.homedir}/${path.relative(own.homedir, tools)}`), tools, "the home of the user database leads to the folders of this test");
			if (held & 1) program(path.join(tools, NAME), "of-the-user-database");
			const env = { PATH: entry, HOME: home };
			const where = `held ${held}`;
			const asBash = markOf(programOnPath(NAME, [entry], cwd, home));
			const asExecvp = markOf(programOnPath(NAME, [entry], cwd));
			assert.equal(asBash, held & 1 ? "of-the-user-database" : undefined, where);
			// Read as execvp reads it, the entry is a folder of that name in the directory, which holds nothing here.
			assert.equal(asExecvp, undefined, where);
			for (const shell of shells) {
				const run = spawnSync(shell, ["--norc", "--noprofile", "-c", NAME], { cwd, env, encoding: "utf8" });
				assert.equal(run.status === 0 ? run.stdout.trim() : undefined, asBash, `${shell}: ${where}`);
				const posix = spawnSync(shell, ["--norc", "--noprofile", "-c", NAME], { cwd, env: { ...env, POSIXLY_CORRECT: "1" }, encoding: "utf8" });
				assert.equal(posix.status === 0 ? posix.stdout.trim() : undefined, asExecvp, `${shell} in POSIX mode: ${where}`);
			}
			const lookup = programsOfLine(NAME, { entries: [entry] }, cwd, home);
			assert.equal(lookup.unnamed, undefined, where);
			assert.deepEqual(lookup.files.map(markOf).sort(), [asBash, asExecvp].filter((mark) => mark !== undefined).sort(), where);
			// A folder of the PATH inside a workspace, by the place the kernel reaches.
			assert.deepEqual(programFolders({ entries: [entry] }, cwd, [base], home).folders.includes(tools), true, where);
			compared++;
		}
		assert.equal(compared, 2);
	});

	it("is left unknown, and the entry said, where bash goes past an entry it reads as a folder this cannot name: the directory it came from, one of its stack, the home of another user", () => {
		/** An entry, the line each bash is given, and what it finds its folder by. */
		const UNNAMED: readonly { entry: string; line: string; environment: (folder: string) => Record<string, string>; startsIn: (folder: string, cwd: string) => string }[] = [
			{ entry: "~-/tools", line: NAME, environment: (folder) => ({ OLDPWD: folder }), startsIn: (_folder, cwd) => cwd },
			{ entry: "~-/tools", line: `cd ../cwd && ${NAME}`, environment: () => ({}), startsIn: (folder) => folder },
			{ entry: "~1/tools", line: `pushd ../cwd > /dev/null && ${NAME}`, environment: () => ({}), startsIn: (folder) => folder },
			{ entry: "~-0/tools", line: `pushd ../cwd > /dev/null && ${NAME}`, environment: () => ({}), startsIn: (folder) => folder },
		];
		let compared = 0;
		for (const { entry, line, environment, startsIn } of UNNAMED) {
			// Whether a folder of the machine in front of the entry holds the program, and one behind it.
			for (let held = 0; held < 4; held++) {
				const base = path.join(ROOT, `tilde-${made++}`);
				const home = path.join(base, "home");
				const cwd = path.join(base, "cwd");
				const elsewhere = path.join(base, "elsewhere");
				for (const folder of [home, cwd, elsewhere]) mkdirSync(folder, { recursive: true });
				program(path.join(elsewhere, "tools", NAME), "of-a-folder-this-cannot-name");
				if (held & 1) program(path.join(base, "before", NAME), "before");
				if (held & 2) program(path.join(base, "behind", NAME), "behind");
				const entries = [path.join(base, "before"), entry, path.join(base, "behind")];
				const where = `PATH=${entries.join(":")}, line ${line}, held ${held.toString(2).padStart(2, "0")}`;
				const lookup = programsOfLine(NAME, { entries }, cwd, home);
				// The entry is reached only when no folder before it holds the name.
				assert.equal(lookup.unnamed, held & 1 ? undefined : entry, where);
				for (const shell of shells) {
					const run = spawnSync(shell, ["--norc", "--noprofile", "-c", line], { cwd: startsIn(elsewhere, cwd), env: { PATH: `${entries.join(":")}:/usr/bin:/bin`, HOME: home, ...environment(elsewhere) }, encoding: "utf8" });
					const started = run.status === 0 ? run.stdout.trim() : undefined;
					assert.equal(started, held & 1 ? "before" : "of-a-folder-this-cannot-name", `${shell}: ${where}`);
					// What bash starts is a file this gives, or one of the folder it says it cannot name.
					assert.ok(lookup.files.map(markOf).includes(started) || lookup.unnamed !== undefined, `${shell}: ${where}`);
					// In its POSIX mode bash reads the entry as execvp does, a folder of that name in the directory, which holds nothing here: the file is one this gives.
					const posix = spawnSync(shell, ["--norc", "--noprofile", "-c", line], { cwd: startsIn(elsewhere, cwd), env: { PATH: `${entries.join(":")}:/usr/bin:/bin`, HOME: home, POSIXLY_CORRECT: "1", ...environment(elsewhere) }, encoding: "utf8" });
					const asExecvp = held & 1 ? "before" : held & 2 ? "behind" : undefined;
					assert.equal(posix.status === 0 ? posix.stdout.trim() : undefined, asExecvp, `${shell} in POSIX mode: ${where}`);
					assert.equal(markOf(programOnPath(NAME, entries, cwd)), asExecvp, where);
					if (asExecvp !== undefined) assert.ok(lookup.files.map(markOf).includes(asExecvp), where);
				}
				compared++;
			}
		}
		assert.equal(compared, UNNAMED.length * 4);
		// The home of another user: one that is not in the user database is read as the folder of that name, one that is as its home.
		for (const entry of ["~no-such-user-of-this-test/tools", "~root/tools"]) {
			const base = path.join(ROOT, `tilde-${made++}`);
			program(path.join(base, "behind", NAME), "behind");
			const lookup = programsOfLine(NAME, { entries: [entry, path.join(base, "behind")] }, base, path.join(base, "home"));
			assert.equal(lookup.unnamed, entry);
			assert.deepEqual(lookup.files.map(markOf), ["behind"]);
		}
	});
});

describe("the programs pi's own search tools start, and the directory of each", () => {
	it("are the ones pi's own tools are seen to start, on every layout of a program at the root and in a folder searched: the name run with `--version` from the directory pi works in, then started in the folder searched for grep", async () => {
		// No download of a program the PATH lacks.
		process.env.PI_OFFLINE = "1";
		const { createGrepToolDefinition, createFindToolDefinition } = (await import(new URL("index.js", PI).href)) as {
			createGrepToolDefinition(cwd: string): unknown;
			createFindToolDefinition(cwd: string): unknown;
		};
		type Tool = { execute(id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: unknown, ctx: unknown): Promise<unknown> };
		const base = path.join(ROOT, "searched");
		const log = path.join(base, "started.log");
		// pi's folder of programs holds none: the names are looked for on the PATH.
		const agentBin = path.join(AGENT_DIR, "bin");
		mkdirSync(AGENT_DIR, { recursive: true });
		mkdirSync(path.join(base, "folder-of-pi"), { recursive: true });
		symlinkSync(path.join(base, "folder-of-pi"), `${agentBin}.next`);
		renameSync(`${agentBin}.next`, agentBin);
		const before = { path: process.env.PATH ?? "", cwd: process.cwd() };
		const machine = before.path.split(":");
		assert.ok(programOnPath("rg", machine, base) !== undefined && programOnPath("fd", machine, base) !== undefined, "the PATH of this run holds no rg or no fd");
		// A folder of the machine's programs without the first name pi tries for find: pi then tries the second.
		const withoutFd = path.join(base, "machine-without-fd");
		mkdirSync(withoutFd, { recursive: true });
		symlinkSync(realpathSync(programOnPath("rg", machine, base) as string), path.join(withoutFd, "rg"));
		let made = 0;
		let compared = 0;
		const seen = new Set<string>();
		try {
			for (const [tool, make, names] of [["grep", createGrepToolDefinition, ["rg"]], ["find", createFindToolDefinition, ["fd", "fdfind"]]] as const) {
				// Which of the names pi tries stand at the root of the project, and in the folder `sub`.
				const subsets = names.length === 1 ? [[], [...names]] : [[], [names[0]], [names[1]], [...names]];
				for (const atTheRoot of subsets) {
					for (const inTheFolder of subsets) {
						for (const rest of names.length === 1 ? [machine] : [machine, [withoutFd]]) {
							const project = path.join(base, `project-${made++}`);
							mkdirSync(path.join(project, "src"), { recursive: true });
							mkdirSync(path.join(project, "sub"));
							writeFileSync(path.join(project, "src/a.txt"), "needle\n");
							writeFileSync(path.join(project, "sub/b.txt"), "needle\n");
							symlinkSync("sub", path.join(project, "linked"));
							for (const name of atTheRoot) recorder(path.join(project, name), `${name}-at-the-root`, log);
							for (const name of inTheFolder) recorder(path.join(project, "sub", name), `${name}-in-sub`, log);
							const entries = [".", ...rest];
							process.chdir(project);
							process.env.PATH = entries.join(":");
							for (const searched of [undefined, "sub", "linked", "src", "sub/b.txt"]) {
								recorded(log);
								const input = tool === "grep" ? { pattern: "needle", path: searched } : { pattern: "*.txt", path: searched };
								try {
									await (make(project) as Tool).execute(`${tool}-1`, input, AbortSignal.timeout(20_000), undefined, { cwd: project, model: undefined });
								} catch {
									// What the tool makes of the output of a program that is not the one it expects is not the matter here.
								}
								const started = recorded(log);
								// The folder the engine gives: for grep the one searched when it is a folder, as the kernel reaches it.
								const place = searched === undefined ? project : realpathSync(path.join(project, searched));
								const startedIn = tool === "grep" && place !== path.join(project, "sub/b.txt") ? place : project;
								const mine = programsOfTool(tool, { entries, agentBin }, project, startedIn);
								const where = `${tool} ${searched}: at the root ${atTheRoot.join("+") || "none"}, in sub ${inTheFolder.join("+") || "none"}, then ${rest === machine ? "the machine's" : "a folder without fd"}`;
								// The programs of the project among the ones this gives, each by its mark: the ones pi was seen to start, in that order.
								const marks = mine.filter((file) => file.startsWith(`${project}/`)).map(markOf);
								assert.deepEqual([...new Set(started.map((line) => line.split(" ")[0]))], marks, `${where}: pi started ${JSON.stringify(started)}, and this says ${JSON.stringify(mine)}`);
								// The first start of a name is the one that asks for its version, from the directory pi works in.
								if (mine.length > 0 && mine[0].startsWith(`${project}/`)) assert.equal(started[0], `${markOf(mine[0])} [--version] in ${project}`, where);
								// A search is started in the folder this says.
								const searches = started.filter((line) => !line.includes(" [--version] "));
								for (const line of searches) assert.ok(line.endsWith(` in ${startedIn}`), `${where}: ${line}`);
								for (const mark of marks) seen.add(String(mark));
								compared++;
							}
						}
					}
				}
			}
			assert.equal(compared, (2 * 2 * 1 + 4 * 4 * 2) * 5);
			// Every program planted where pi looks was started in some layout, the second name pi tries for find among them: pi's find starts nothing in the folder it searches.
			assert.deepEqual([...seen].sort(), ["fd-at-the-root", "fdfind-at-the-root", "rg-at-the-root", "rg-in-sub"]);
		} finally {
			process.chdir(before.cwd);
			process.env.PATH = before.path;
		}
	});
});
