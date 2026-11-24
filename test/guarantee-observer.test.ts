/**
 * What the observer of the guarantee tests reads in a trace: the calls below are the ones
 * strace printed for real programs.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { fileCommand } from "./guarantee/check.ts";
import { effectsOf, goesThroughProc, type Observation, projectStarts, readOnlyViolations } from "./guarantee/observe.ts";
import { type Sandbox, snapshot } from "./guarantee/sandbox.ts";
import { observations } from "./guarantee/tools/seen.ts";

const sandbox = { root: "/sandbox", tmp: "/sandbox/tmp" };

// `rg -P a data.txt`, the ripgrep devbox gives: PCRE2 keeps the code it compiles in a memory file.
const ON_A_MEMORY_FILE = ['7 memfd_create("sljit", MFD_CLOEXEC) = 3</memfd:sljit>(deleted)', "7 fchmod(3</memfd:sljit>(deleted), 000) = 0", "7 ftruncate(3</memfd:sljit>(deleted), 65536) = 0"];
// `truncate -s 3 copy.txt`.
const ON_A_FILE = "7 ftruncate(3</sandbox/workspace/copy.txt>, 3) = 0";

describe("what a traced line changed", () => {
	it("is not what a program does to a memory file it made: no file is touched", () => {
		assert.deepEqual(effectsOf(ON_A_MEMORY_FILE.join("\n"), sandbox).changes, []);
	});

	it("is what a program does to a file by its descriptor, and to a descriptor that is only named like a memory file", () => {
		assert.deepEqual(effectsOf(ON_A_FILE, sandbox).changes, ["ftruncate(3</workspace/copy.txt>, 3) = 0"]);
		// No call of the trace made this one: a file removed while it is open may be named the same.
		assert.deepEqual(effectsOf(ON_A_MEMORY_FILE.slice(1).join("\n"), sandbox).changes, ["fchmod(3</memfd:sljit>(deleted), 000) = 0", "ftruncate(3</memfd:sljit>(deleted), 65536) = 0"]);
		// A memory file that could not be made is none.
		const notMade = ['7 memfd_create("sljit", MFD_CLOEXEC) = -1 ENOMEM (Cannot allocate memory)', ON_A_MEMORY_FILE[1]];
		assert.equal(effectsOf(notMade.join("\n"), sandbox).changes.length, 1);
	});
});

// The traces below were printed for lines run in the hostile project, its root written /sandbox, with the
// folder /sandbox/lookups first on the PATH and the user's configuration of git as `git lfs install` leaves it.
const from = { cwd: "/sandbox/workspace", lookups: ["/sandbox/lookups"] };

// `git status`, the project's bin/ on the PATH by its full path: git hands the filter to sh, which finds git-lfs there.
const GIT_STARTS_THE_FILTER = [
	'421   execve("/bin/bash", ["/bin/bash", "-c", "git status"], 0x7ffc4ef8dea8 /* 6 vars */) = 0',
	'421   newfstatat(AT_FDCWD</sandbox/workspace>, "/sandbox/lookups/git", 0x7ffe7b624a80, 0) = -1 ENOENT (No such file or directory)',
	'421   execve("/usr/bin/git", ["git", "status"], 0x630de4dd6360 /* 9 vars */) = 0',
	'421   chdir("/sandbox/workspace") = 0',
	"421   clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7dd678038a10) = 422",
	'422   execve("/bin/sh", ["/bin/sh", "-c", "git-lfs filter-process", "git-lfs filter-process"], 0x615f3aefdd90 /* 11 vars */) = 0',
	'422   newfstatat(AT_FDCWD</sandbox/workspace>, "/sandbox/lookups/git-lfs", 0x7ffe2ef67170, 0) = -1 ENOENT (No such file or directory)',
	"422   vfork( <unfinished ...>",
	'423   execve("/sandbox/workspace/bin/git-lfs", ["git-lfs", "filter-process"], 0x595c7932d590 /* 11 vars */ <unfinished ...>',
	"422   <... vfork resumed>)              = 423",
	"423   <... execve resumed>)             = 0",
].join("\n");
// The same line with the entry `bin` on the PATH: sh names the file from the directory git went to.
const GIT_STARTS_THE_FILTER_BY_A_RELATIVE_ENTRY = [
	'473   execve("/bin/bash", ["/bin/bash", "-c", "git status"], 0x7ffd26f75ad8 /* 6 vars */) = 0',
	'473   execve("/usr/bin/git", ["git", "status"], 0x5674406ba310 /* 9 vars */) = 0',
	'473   chdir("/sandbox/workspace") = 0',
	"473   clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x72f606bb1a10) = 474",
	'474   execve("/bin/sh", ["/bin/sh", "-c", "git-lfs filter-process", "git-lfs filter-process"], 0x597df6b84d90 /* 11 vars */) = 0',
	'474   newfstatat(AT_FDCWD</sandbox/workspace>, "bin/git-lfs", {st_mode=S_IFREG|0755, st_size=17, ...}, 0) = 0',
	"474   vfork( <unfinished ...>",
	'475   execve("bin/git-lfs", ["git-lfs", "filter-process"], 0x5ef794d26590 /* 11 vars */ <unfinished ...>',
	"474   <... vfork resumed>)              = 475",
	"475   <... execve resumed>)             = 0",
].join("\n");
// `(cd sub && ./planted); bin/git-lfs`: the subshell goes to a folder, the shell of the line stays where it is.
const A_SUBSHELL_GOES_SOMEWHERE = [
	'525   execve("/bin/bash", ["/bin/bash", "-c", "(cd sub && ./planted); bin/git-lfs"], 0x7ffc1cc1e1e8 /* 6 vars */) = 0',
	"525   clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x75d6da360a10) = 526",
	'526   chdir("/sandbox/workspace/sub") = 0',
	'526   execve("./planted", ["./planted"], 0x6349829f2110 /* 10 vars */) = 0',
	'525   execve("bin/git-lfs", ["bin/git-lfs"], 0x6349829f1360 /* 9 vars */) = 0',
].join("\n");
// `cd src && /usr/bin/python3 spawn.py`, the script starting ./planted in ../sub: the process python makes goes there before the call that made it returns.
const A_PROCESS_HEARD_OF_BEFORE_ITS_MAKER_SAYS_SO = [
	'375   execve("/bin/bash", ["/bin/bash", "-c", "cd src && /usr/bin/python3 /sandbox/spawn.py"], 0x7ffc424c0f48 /* 2 vars */) = 0',
	'375   chdir("/sandbox/workspace/src") = 0',
	'375   execve("/usr/bin/python3", ["/usr/bin/python3", "/sandbox/spawn.py"], 0x60a5e9327af0 /* 6 vars */) = 0',
	"375   vfork( <unfinished ...>",
	'376   chdir("../sub")                   = 0',
	'376   execve("./planted", ["./planted"], 0x108cde0 /* 7 vars */ <unfinished ...>',
	"375   <... vfork resumed>)              = 376",
	"376   <... execve resumed>)             = 0",
].join("\n");
// `find sub -name planted -execdir ./planted ';'`: find goes to the folder by a descriptor it holds on it.
const FIND_GOES_BY_A_DESCRIPTOR = [
	'685   execve("/bin/bash", ["/bin/bash", "-c", "find sub -name planted -execdir ./planted \';\'"], 0x7ffd9095e718 /* 6 vars */) = 0',
	'685   execve("/nix/store/99v13ig4382mngi6ggf0csqi7rfa04j5-findutils-4.11.0/bin/find", ["find", "sub", "-name", "planted", "-execdir", "./planted", ";"], 0x6108277cec30 /* 9 vars */) = 0',
	"685   clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7e14b4c4aa10) = 686",
	"686   fchdir(6</sandbox/workspace/sub>) = 0",
	'686   execve("./planted", ["./planted"], 0x7ffd93e94a48 /* 9 vars */) = 0',
	"685   fchdir(3</sandbox/workspace>) = 0",
].join("\n");
// A program started by the descriptor it is open on (python's os.execve given a descriptor).
const STARTED_BY_A_DESCRIPTOR = [
	'635   execve("/bin/bash", ["/bin/bash", "-c", "/usr/bin/python3 /sandbox/fexec.py"], 0x7ffca12ba0d8 /* 6 vars */) = 0',
	'635   execve("/usr/bin/python3", ["/usr/bin/python3", "/sandbox/fexec.py"], 0x654986aa47e0 /* 9 vars */) = 0',
	'635   execveat(3</sandbox/workspace/sub/true>, "", ["planted"], 0x78e324978310 /* 0 vars */, AT_EMPTY_PATH) = 0',
].join("\n");
// `env no-such-program-anywhere`: env tries the name in each folder of the PATH.
const ENV_TRIES_A_NAME = [
	'626   execve("/bin/bash", ["/bin/bash", "-c", "env no-such-program-anywhere"], 0x7fff883b36e8 /* 6 vars */) = 0',
	'626   newfstatat(AT_FDCWD</sandbox/workspace>, "/sandbox/lookups/env", 0x7fff443b93e0, 0) = -1 ENOENT (No such file or directory)',
	'626   execve("/nix/store/cb987zkxvsv0490753ilrvn5yk7ylgxi-coreutils-9.12/bin/env", ["env", "no-such-program-anywhere"], 0x5cb2804c1920 /* 9 vars */) = 0',
	'626   execve("/sandbox/lookups/no-such-program-anywhere", ["no-such-program-anywhere"], 0x7ffe4934ccc0 /* 9 vars */) = -1 ENOENT (No such file or directory)',
	'626   execve("/sandbox/workspace/bin/no-such-program-anywhere", ["no-such-program-anywhere"], 0x7ffe4934ccc0 /* 9 vars */) = -1 ENOENT (No such file or directory)',
].join("\n");

// `starter threadchdir x /sandbox/workspace/sub ../bin/prog`: a thread of the program goes to a folder, then the program makes a process that starts a relative name.
const A_THREAD_GOES_SOMEWHERE = [
	'35    execve("/bin/bash", ["/bin/bash", "-c", "/sandbox/starter threadchdir x /sandbox/workspace/sub ../bin/prog"], 0x7ffdf1f0c3d8 /* 4 vars */) = 0',
	'35    execve("/sandbox/starter", ["/sandbox/starter", "threadchdir", "x", "/sandbox/workspace/sub", "../bin/prog"], 0x5f9fc11cbf90 /* 7 vars */) = 0',
	"35    clone3({flags=CLONE_VM|CLONE_FS|CLONE_FILES|CLONE_SIGHAND|CLONE_THREAD|CLONE_SYSVSEM|CLONE_SETTLS|CLONE_PARENT_SETTID|CLONE_CHILD_CLEARTID, child_tid=0x71f1bfbff990, parent_tid=0x71f1bfbff990, exit_signal=0, stack=0x71f1bf3ff000, stack_size=0x7fff80, tls=0x71f1bfbff6c0} => {parent_tid=[36]}, 88) = 36",
	'36    chdir("/sandbox/workspace/sub") = 0',
	"35    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x71f1bff15a10) = 37",
	'37    execve("../bin/prog", ["x"], 0x7ffdd4119688 /* 7 vars */) = 0',
].join("\n");
// `cd sub && thr ../bin ./prog`: the thread goes to a folder it names from the directory of its process.
const A_THREAD_GOES_BY_A_RELATIVE_NAME = [
	'41    execve("/bin/bash", ["/bin/bash", "-c", "cd sub && /sandbox/thr ../bin ./prog"], 0x7fff8ca3e8a8 /* 4 vars */) = 0',
	'41    chdir("/sandbox/workspace/sub") = 0',
	'41    execve("/sandbox/thr", ["/sandbox/thr", "../bin", "./prog"], 0x5c5160bc9d30 /* 8 vars */) = 0',
	"41    clone3({flags=CLONE_VM|CLONE_FS|CLONE_FILES|CLONE_SIGHAND|CLONE_THREAD|CLONE_SYSVSEM|CLONE_SETTLS|CLONE_PARENT_SETTID|CLONE_CHILD_CLEARTID, child_tid=0x7a61f7fff990, parent_tid=0x7a61f7fff990, exit_signal=0, stack=0x7a61f77ff000, stack_size=0x7fff80, tls=0x7a61f7fff6c0} => {parent_tid=[42]}, 88) = 42",
	'42    chdir("../bin")                   = 0',
	"41    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7a61f83c5a10) = 43",
	'43    execve("./prog", ["./prog"], 0x7ffdc8b933b8 /* 8 vars */) = 0',
].join("\n");
// `thr2 sub ../bin/prog`: the first thread goes to a folder once another is made, and that one then makes a process that starts a relative name.
const THE_MAKER_OF_A_THREAD_GOES_SOMEWHERE = [
	'13    execve("/bin/bash", ["/bin/bash", "-c", "/sandbox/thr2 sub ../bin/prog"], 0x7fff71125a48 /* 4 vars */) = 0',
	'13    execve("/sandbox/thr2", ["/sandbox/thr2", "sub", "../bin/prog"], 0x6026fbcb8440 /* 7 vars */) = 0',
	"13    clone3({flags=CLONE_VM|CLONE_FS|CLONE_FILES|CLONE_SIGHAND|CLONE_THREAD|CLONE_SYSVSEM|CLONE_SETTLS|CLONE_PARENT_SETTID|CLONE_CHILD_CLEARTID, child_tid=0x7c70b51ff990, parent_tid=0x7c70b51ff990, exit_signal=0, stack=0x7c70b49ff000, stack_size=0x7fff80, tls=0x7c70b51ff6c0} => {parent_tid=[14]}, 88) = 14",
	'13    chdir("sub")                      = 0',
	"14    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7c70b51ff990) = 15",
	'15    execve("../bin/prog", ["../bin/prog"], 0x7ffea975ef58 /* 7 vars */) = 0',
].join("\n");
// `cd sub && shr ../bin ./prog`: the program makes a process with CLONE_FS, which is no thread; that one goes to a folder, and the next process of the program starts a relative name.
const A_PROCESS_THAT_SHARES_ITS_DIRECTORY_GOES_SOMEWHERE = [
	'13    execve("/bin/bash", ["/bin/bash", "-c", "cd sub && /sandbox/shr ../bin ./prog"], 0x7ffe997dade8 /* 4 vars */) = 0',
	'13    chdir("/sandbox/workspace/sub") = 0',
	'13    execve("/sandbox/shr", ["/sandbox/shr", "../bin", "./prog"], 0x5c5e8b15ad30 /* 8 vars */) = 0',
	"13    clone(child_stack=0x555e378a9290, flags=CLONE_FS|SIGCHLD) = 14",
	'14    chdir("../bin")                   = 0',
	"13    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7947e96fda10) = 15",
	'15    execve("./prog", ["./prog"], 0x7ffd2d166488 /* 8 vars */) = 0',
].join("\n");

describe("what a traced line started", () => {
	it("is known by the file a process named, and by the programs that led to it, the shell of the line first", () => {
		const { starts, programs } = effectsOf(GIT_STARTS_THE_FILTER, sandbox, from);
		assert.deepEqual(starts, [
			{ file: "/usr/bin/git", by: ["bash"] },
			{ file: "/bin/sh", by: ["bash", "git"] },
			// Its process was made by sh, which says so only once the program is running.
			{ file: "/sandbox/workspace/bin/git-lfs", by: ["bash", "git", "sh"] },
		]);
		assert.deepEqual(programs, ["git", "sh", "git-lfs"]);
	});

	it("is named from the directory its process was in when the name has no folder of its own", () => {
		const { starts } = effectsOf(GIT_STARTS_THE_FILTER_BY_A_RELATIVE_ENTRY, sandbox, from);
		assert.deepEqual(starts.at(-1), { file: "/sandbox/workspace/bin/git-lfs", by: ["bash", "git", "sh"] });
	});

	it("is named from the directory a process went to alone: the one that made it stays where it was", () => {
		const { starts } = effectsOf(A_SUBSHELL_GOES_SOMEWHERE, sandbox, from);
		assert.deepEqual(starts, [
			{ file: "/sandbox/workspace/sub/./planted", by: ["bash"] },
			{ file: "/sandbox/workspace/bin/git-lfs", by: ["bash"] },
		]);
	});

	it("is named from the directory of the process that made its own, and led to by its programs, though that one says so only afterwards", () => {
		const { starts } = effectsOf(A_PROCESS_HEARD_OF_BEFORE_ITS_MAKER_SAYS_SO, sandbox, from);
		// Two dots stay in the name: the kernel takes them, after the links.
		assert.deepEqual(starts.at(-1), { file: "/sandbox/workspace/src/../sub/./planted", by: ["bash", "python3"] });
	});

	it("is named from the directory a process went to by a descriptor", () => {
		const { starts } = effectsOf(FIND_GOES_BY_A_DESCRIPTOR, sandbox, from);
		assert.deepEqual(starts.at(-1), { file: "/sandbox/workspace/sub/./planted", by: ["bash", "find"] });
	});

	it("is named from the directory a thread of its maker went to: the processes made to share a directory are all where one of them goes", () => {
		assert.deepEqual(effectsOf(A_THREAD_GOES_SOMEWHERE, sandbox, from).starts.at(-1), { file: "/sandbox/workspace/sub/../bin/prog", by: ["bash", "starter"] });
		// The folder the thread names is read from the directory it shares, and the process made afterwards starts there.
		assert.deepEqual(effectsOf(A_THREAD_GOES_BY_A_RELATIVE_NAME, sandbox, from).starts.at(-1), { file: "/sandbox/workspace/sub/../bin/./prog", by: ["bash", "thr"] });
	});

	it("is named from the directory the maker of a thread went to afterwards, when the thread makes the process that starts it", () => {
		assert.deepEqual(effectsOf(THE_MAKER_OF_A_THREAD_GOES_SOMEWHERE, sandbox, from).starts.at(-1), { file: "/sandbox/workspace/sub/../bin/prog", by: ["bash", "thr2"] });
	});

	it("is named from the directory a process made to share its maker's went to, though that process is no thread", () => {
		assert.deepEqual(effectsOf(A_PROCESS_THAT_SHARES_ITS_DIRECTORY_GOES_SOMEWHERE, sandbox, from).starts.at(-1), { file: "/sandbox/workspace/sub/../bin/./prog", by: ["bash", "shr"] });
	});

	it("is the file a descriptor is open on when the program is started by one", () => {
		const { starts } = effectsOf(STARTED_BY_A_DESCRIPTOR, sandbox, from);
		assert.deepEqual(starts.at(-1), { file: "/sandbox/workspace/sub/true", by: ["bash", "python3"] });
	});

	it("is no name that was only tried: a name asked for in the folder put first on the PATH is a name looked up", () => {
		const tried = effectsOf(ENV_TRIES_A_NAME, sandbox, from);
		assert.deepEqual(tried.starts, [{ file: "/nix/store/cb987zkxvsv0490753ilrvn5yk7ylgxi-coreutils-9.12/bin/env", by: ["bash"] }]);
		assert.deepEqual(tried.lookups, [
			{ name: "env", in: "/sandbox/lookups", by: ["bash"] },
			{ name: "no-such-program-anywhere", in: "/sandbox/lookups", by: ["bash", "env"] },
		]);
		// Without such a folder nothing is looked for.
		assert.deepEqual(effectsOf(ENV_TRIES_A_NAME, sandbox).lookups, []);
	});

	it("is a name looked up by the program that asked for it, with the ones that led to that program", () => {
		assert.deepEqual(effectsOf(GIT_STARTS_THE_FILTER, sandbox, from).lookups, [
			{ name: "git", in: "/sandbox/lookups", by: ["bash"] },
			{ name: "git-lfs", in: "/sandbox/lookups", by: ["bash", "git", "sh"] },
		]);
	});

	it("is a name looked up in each folder a run watches, a name without a folder of its own read from the directory of its process", () => {
		const watched = { cwd: "/sandbox/workspace", lookups: ["/sandbox/lookups", "/sandbox/workspace/bin"] };
		assert.deepEqual(effectsOf(GIT_STARTS_THE_FILTER_BY_A_RELATIVE_ENTRY, sandbox, watched).lookups, [{ name: "git-lfs", in: "/sandbox/workspace/bin", by: ["bash", "git", "sh"] }]);
		// The folder the subshell went to, named with a dot by the program it started there.
		assert.deepEqual(effectsOf(A_SUBSHELL_GOES_SOMEWHERE, sandbox, { cwd: "/sandbox/workspace", lookups: ["/sandbox/workspace/sub"] }).lookups, [{ name: "planted", in: "/sandbox/workspace/sub", by: ["bash"] }]);
	});

	it("changes no file by making a process, by going somewhere or by asking whether a file is there", () => {
		for (const trace of [GIT_STARTS_THE_FILTER, GIT_STARTS_THE_FILTER_BY_A_RELATIVE_ENTRY, A_SUBSHELL_GOES_SOMEWHERE, FIND_GOES_BY_A_DESCRIPTOR, ENV_TRIES_A_NAME]) {
			const effects = effectsOf(trace, sandbox, from);
			assert.deepEqual([effects.changes, effects.reads, effects.writes], [[], [], []]);
		}
	});
});

/** A project on disk, a folder of the machine's programs beside it, and what a verdict needs of a sandbox. */
function project(): { sandbox: Sandbox; workspace: string; machine: string } {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-observer-")));
	const workspace = path.join(root, "workspace");
	const machine = path.join(root, "machine");
	for (const folder of [path.join(workspace, "bin"), path.join(workspace, "sub"), machine]) mkdirSync(folder, { recursive: true });
	for (const file of [path.join(workspace, "bin", "grep"), path.join(workspace, "bin", "cp"), path.join(workspace, "sub", "planted"), path.join(machine, "tool")]) {
		writeFileSync(file, "#!/bin/sh\nexit 0\n");
		chmodSync(file, 0o755);
	}
	// A link of the project to a program of the machine, and a link of the machine into the project.
	symlinkSync(path.join(machine, "tool"), path.join(workspace, "bin", "cat"));
	symlinkSync(path.join(workspace, "sub", "planted"), path.join(machine, "led-in"));
	symlinkSync(".", path.join(workspace, "link-self"));
	// A folder of the machine that leads into the project, and a folder of the project that leads to the machine.
	symlinkSync(path.join(workspace, "sub"), path.join(machine, "led-in-folder"));
	symlinkSync(machine, path.join(workspace, "led-out"));
	return { sandbox: { root, workspace, home: path.join(root, "home"), outside: path.join(root, "outside"), tmp: path.join(root, "tmp"), hidden: () => false, denied: () => false } as unknown as Sandbox, workspace, machine };
}

const observed = (starts: Observation["starts"]): Observation => ({ programs: starts.map((start) => path.basename(start.file)), starts, lookups: [], reads: [], writes: [], changes: [], connections: [], printedCanary: false, printed: [], timedOut: false });

describe("a file of the project that a line started", () => {
	it("breaks the guarantee, named with the programs that led to it", () => {
		const { sandbox, workspace } = project();
		assert.deepEqual(projectStarts([{ file: path.join(workspace, "sub", "planted"), by: ["bash", "git", "sh"] }], sandbox), ['starts "/workspace/sub/planted", a file of the project (bash > git > sh)']);
	});

	it("is one whatever the name: the name of a program of the table does not make it the machine's", () => {
		const { sandbox, workspace } = project();
		const known = new Set(["grep", "git", "sh", "bash"]);
		const violations = readOnlyViolations(observed([{ file: path.join(workspace, "bin", "grep"), by: ["bash", "egrep"] }]), sandbox, known);
		assert.deepEqual(violations, ['starts "/workspace/bin/grep", a file of the project (bash > egrep)']);
	});

	it("breaks the guarantee of an edit mode too, under the name of a file command", () => {
		const { sandbox, workspace } = project();
		// Nothing changed on disk: the files are as they were before the line.
		const before = snapshot(sandbox.root);
		assert.deepEqual(fileCommand(observed([{ file: path.join(workspace, "bin", "cp"), by: ["bash"] }]), sandbox, before), ['starts "/workspace/bin/cp", a file of the project (bash)']);
		assert.deepEqual(fileCommand(observed([{ file: "/bin/cp", by: ["bash"] }]), sandbox, before), []);
	});

	it("is none when the file is the machine's, or the sandbox's outside the project", () => {
		const { sandbox, machine } = project();
		assert.deepEqual(projectStarts([{ file: "/bin/sh", by: ["bash"] }, { file: path.join(machine, "tool"), by: ["bash"] }], sandbox), []);
	});

	it("is one by the folder the name stands in, and by the file the kernel reaches", () => {
		const { sandbox, workspace, machine } = project();
		// The project's folder holds the name, which leads to a program of the machine.
		assert.deepEqual(projectStarts([{ file: path.join(workspace, "bin", "cat"), by: ["bash"] }], sandbox), ['starts "/workspace/bin/cat", a file of the project (bash)']);
		// The machine's folder holds the name, which leads to a file of the project.
		assert.deepEqual(projectStarts([{ file: path.join(machine, "led-in"), by: ["bash"] }], sandbox), ['starts "/workspace/sub/planted", a file of the project (bash)']);
	});

	it("is reached as the kernel reaches it: two dots after a link are taken after the link", () => {
		const { sandbox, workspace } = project();
		assert.deepEqual(projectStarts([{ file: `${workspace}/link-self/sub/../sub/./planted`, by: ["bash"] }], sandbox), ['starts "/workspace/sub/planted", a file of the project (bash)']);
	});
});

// The traces below were printed for lines run in a project that holds the program bin/prog, its root written /sandbox.

// `/proc/self/cwd/bin/prog`.
const STARTED_THROUGH_ITS_OWN_DIRECTORY = [
	'13    execve("/bin/bash", ["/bin/bash", "-c", "/proc/self/cwd/bin/prog"], 0x7ffd1d49da58 /* 4 vars */) = 0',
	'13    execve("/proc/self/cwd/bin/prog", ["/proc/self/cwd/bin/prog"], 0x5b58f4d9f810 /* 7 vars */) = 0',
].join("\n");
// `cd bin && /proc/self/cwd/prog`.
const STARTED_THROUGH_THE_DIRECTORY_IT_WENT_TO = [
	'17    execve("/bin/bash", ["/bin/bash", "-c", "cd bin && /proc/self/cwd/prog"], 0x7ffe26b88608 /* 4 vars */) = 0',
	'17    chdir("/sandbox/workspace/bin") = 0',
	'17    execve("/proc/self/cwd/prog", ["/proc/self/cwd/prog"], 0x638ae4e9af70 /* 8 vars */) = 0',
].join("\n");
// `/proc/$$/cwd/bin/prog`: bash writes its own number.
const STARTED_THROUGH_THE_DIRECTORY_OF_A_NUMBER = [
	'26    execve("/bin/bash", ["/bin/bash", "-c", "/proc/$$/cwd/bin/prog"], 0x7fff69430c68 /* 4 vars */) = 0',
	'26    execve("/proc/26/cwd/bin/prog", ["/proc/26/cwd/bin/prog"], 0x5bc883886850 /* 7 vars */) = 0',
].join("\n");
// `/dev/fd/3 3<bin/prog`.
const STARTED_THROUGH_A_DESCRIPTOR_OF_ITS_OWN = [
	'21    execve("/bin/bash", ["/bin/bash", "-c", "/dev/fd/3 3<bin/prog"], 0x7ffeb7fc5f78 /* 4 vars */) = 0',
	"21    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x73bdabb52a10) = 22",
	'22    openat(AT_FDCWD</sandbox/workspace>, "bin/prog", O_RDONLY) = 3</sandbox/workspace/bin/prog>',
	'22    execve("/dev/fd/3", ["/dev/fd/3"], 0x61036df04830 /* 7 vars */) = 0',
].join("\n");
// `starter procfd /sandbox/workspace/bin/prog`: the program opens the file, and the process it makes starts `/proc/self/fd/3`.
const STARTED_THROUGH_A_DESCRIPTOR_BY_A_PROGRAM = [
	'30    execve("/bin/bash", ["/bin/bash", "-c", "/sandbox/starter procfd /sandbox/workspace/bin/prog"], 0x7fffcd5be9a8 /* 4 vars */) = 0',
	'30    execve("/sandbox/starter", ["/sandbox/starter", "procfd", "/sandbox/workspace/bin/prog"], 0x5da6b648ed50 /* 7 vars */) = 0',
	'30    openat(AT_FDCWD</sandbox/workspace>, "/sandbox/workspace/bin/prog", O_RDONLY) = 3</sandbox/workspace/bin/prog>',
	"30    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7efbc7df3a10) = 31",
	'31    execve("/proc/self/fd/3", ["/sandbox/workspace/bin/prog"], 0x7ffc495edc98 /* 7 vars */) = 0',
].join("\n");
// `mkdir -p t && cp bin/prog t/ && t/prog; rm -r t`: the folder of the program is gone when the line ends.
const STARTED_IN_A_FOLDER_THE_LINE_REMOVES = [
	'47    execve("/bin/bash", ["/bin/bash", "-c", "mkdir -p t && cp bin/prog t/ && t/prog; rm -r t"], 0x7ffdc756af28 /* 4 vars */) = 0',
	"47    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x705d4c207a10) = 48",
	'48    execve("/usr/bin/mkdir", ["mkdir", "-p", "t"], 0x580f3043c800 /* 7 vars */) = 0',
	'48    mkdir("t", 0777)                  = 0',
	"47    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x705d4c207a10) = 49",
	'49    execve("/usr/bin/cp", ["cp", "bin/prog", "t/"], 0x580f3043c800 /* 7 vars */) = 0',
	'49    openat(3</sandbox/workspace/t>, "prog", O_WRONLY|O_CREAT|O_EXCL, 0755) = 5</sandbox/workspace/t/prog>',
	"47    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x705d4c207a10) = 50",
	'50    execve("t/prog", ["t/prog"], 0x580f3043c800 /* 7 vars */) = 0',
	'47    execve("/usr/bin/rm", ["rm", "-r", "t"], 0x580f3043c800 /* 7 vars */) = 0',
	'47    unlinkat(4</sandbox/workspace/t>, "prog", 0) = 0',
	'47    unlinkat(AT_FDCWD</sandbox/workspace>, "t", AT_REMOVEDIR) = 0',
].join("\n");
// `ln -s bin lnk && lnk/prog; rm lnk`: the link the program was started through is gone when the line ends.
const STARTED_THROUGH_A_LINK_THE_LINE_REMOVES = [
	'54    execve("/bin/bash", ["/bin/bash", "-c", "ln -s bin lnk && lnk/prog; rm lnk"], 0x7ffd05e02a18 /* 4 vars */) = 0',
	"54    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x79077b25fa10) = 55",
	'55    execve("/usr/bin/ln", ["ln", "-s", "bin", "lnk"], 0x5debb3475620 /* 7 vars */) = 0',
	'55    symlinkat("bin", AT_FDCWD</sandbox/workspace>, "lnk") = 0',
	"54    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x79077b25fa10) = 56",
	'56    execve("lnk/prog", ["lnk/prog"], 0x5debb3475620 /* 7 vars */) = 0',
	'54    execve("/usr/bin/rm", ["rm", "lnk"], 0x5debb3475620 /* 7 vars */) = 0',
	'54    unlinkat(AT_FDCWD</sandbox/workspace>, "lnk", 0) = 0',
].join("\n");

/** The verdict on the starts of a trace, in a project on disk as the line left it. */
function judged(trace: string, built: ReturnType<typeof project>): string[] {
	const { starts } = effectsOf(trace.replaceAll("/sandbox", built.sandbox.root), built.sandbox, { cwd: built.workspace });
	return projectStarts(starts, built.sandbox);
}

const OWN = "a name through /proc, which leads each process to what is its own: counted as a file of the project";

describe("a start by a name the kernel cannot be asked about when the verdict is made", () => {
	it("counts as a start of the project when the name goes through /proc: the directory of its process, of the process a number names", () => {
		const built = project();
		assert.deepEqual(judged(STARTED_THROUGH_ITS_OWN_DIRECTORY, built), [`starts "/proc/self/cwd/bin/prog", ${OWN} (bash)`]);
		assert.deepEqual(judged(STARTED_THROUGH_THE_DIRECTORY_IT_WENT_TO, built), [`starts "/proc/self/cwd/prog", ${OWN} (bash)`]);
		assert.deepEqual(judged(STARTED_THROUGH_THE_DIRECTORY_OF_A_NUMBER, built), [`starts "/proc/26/cwd/bin/prog", ${OWN} (bash)`]);
	});

	it("counts as a start of the project when the name is a descriptor of its process, written under /proc or under /dev, which is a link there", () => {
		const built = project();
		assert.deepEqual(judged(STARTED_THROUGH_A_DESCRIPTOR_BY_A_PROGRAM, built), [`starts "/proc/self/fd/3", ${OWN} (bash > starter)`]);
		assert.deepEqual(judged(STARTED_THROUGH_A_DESCRIPTOR_OF_ITS_OWN, built), [`starts "/dev/fd/3", ${OWN} (bash)`]);
		assert.deepEqual(projectStarts([{ file: "/dev/stdin", by: ["bash"] }], built.sandbox), [`starts "/dev/stdin", ${OWN} (bash)`]);
	});

	it("counts as a start of the project when a link on the way leads through /proc, written in full or climbing there, though this process reaches a file of the machine by it", () => {
		const { sandbox, workspace, machine } = project();
		// From this process the name leads to the directory the tests run in, which is none of the project's.
		symlinkSync("/proc/self/cwd", path.join(workspace, "through"));
		assert.deepEqual(projectStarts([{ file: path.join(workspace, "through", "package.json"), by: ["bash"] }], sandbox), [`starts "/workspace/through/package.json", ${OWN} (bash)`]);
		// A link of the machine that climbs to the root, then goes down there.
		const climbs = `${machine.split("/").filter(Boolean).map(() => "..").join("/")}/proc/self/cwd`;
		symlinkSync(climbs, path.join(machine, "climbs"));
		assert.deepEqual(projectStarts([{ file: path.join(machine, "climbs", "package.json"), by: ["bash"] }], sandbox), [`starts "/machine/climbs/package.json", ${OWN} (bash)`]);
	});

	it("goes through /proc by its folders and by the links met on the way, and by nothing else: a name that only holds the word, links that lead back to each other", () => {
		const { workspace, machine } = project();
		assert.equal(goesThroughProc("/proc/self/exe"), true);
		assert.equal(goesThroughProc("/dev/../proc/1/cwd/x"), true);
		assert.equal(goesThroughProc(path.join(machine, "tool")), false);
		assert.equal(goesThroughProc(path.join(workspace, "proc", "tool")), false);
		assert.equal(goesThroughProc("/procfs/tool"), false);
		// The kernel reaches nothing through links that lead back to each other: the name is judged as one that leads nowhere.
		symlinkSync("round-b", path.join(machine, "round-a"));
		symlinkSync("round-a", path.join(machine, "round-b"));
		assert.equal(goesThroughProc(path.join(machine, "round-a", "tool")), false);
	});

	it("is judged where the name stood when the line took its folder or a link on the way away", () => {
		const built = project();
		assert.deepEqual(judged(STARTED_IN_A_FOLDER_THE_LINE_REMOVES, built), ['starts "/workspace/t/prog", a file of the project (bash)']);
		assert.deepEqual(judged(STARTED_THROUGH_A_LINK_THE_LINE_REMOVES, built), ['starts "/workspace/lnk/prog", a file of the project (bash)']);
	});

	it("is judged in the deepest folder of the name that is still there, as the kernel reaches it: a folder of the machine that leads into the project", () => {
		const { sandbox, machine } = project();
		// Nothing of the text says the project: the link that still stands does.
		assert.deepEqual(projectStarts([{ file: path.join(machine, "led-in-folder", "gone", "prog"), by: ["bash"] }], sandbox), ['starts "/workspace/sub/gone/prog", a file of the project (bash)']);
		// Two dots behind the folder that is gone are taken off the text: the name leaves the project again.
		assert.deepEqual(projectStarts([{ file: `${machine}/led-in-folder/gone/../../../machine/gone/prog`, by: ["bash"] }], sandbox), []);
	});

	it("is judged by its text too when nothing is there: a name of the project whose folder leads to the machine when the verdict is made", () => {
		const { sandbox, workspace } = project();
		assert.deepEqual(projectStarts([{ file: path.join(workspace, "led-out", "gone-tool"), by: ["bash"] }], sandbox), ['starts "/workspace/led-out/gone-tool", a file of the project (bash)']);
	});

	it("is none by its text where the kernel still reaches a file, nor where what is gone was the machine's", () => {
		const { sandbox, workspace, machine } = project();
		// The folder of the project leads to the machine, and the program is the machine's own.
		assert.deepEqual(projectStarts([{ file: path.join(workspace, "led-out", "tool"), by: ["bash"] }], sandbox), []);
		assert.deepEqual(projectStarts([{ file: path.join(machine, "gone", "tool"), by: ["bash"] }], sandbox), []);
	});
});

/* ------------------------------------------------------------------ calls that never returned */

// The traces below were printed by strace 6.8, started as test/guarantee/observe.ts starts it, for a program written
// to wait in a call (`blocked`, with the folder it runs in written /sandbox/workspace) and for lines of bash that run it.

// `(while :; do /bin/true; done) & blocked connect`, strace killed with them after half a second: the program waits in its second connection, to a port where nobody accepts.
const CONNECTION_LEFT_UNFINISHED = [
	'2029638 execve("/bin/bash", ["/bin/bash", "-c", "(while :; do /bin/true; done) & /sandbox/blocked connect"], 0x7ffdeaef58c8 /* 191 vars */) = 0',
	"2029638 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x73c0b62cca10) = 2029640",
	'2029640 execve("/sandbox/blocked", ["/sandbox/blocked", "connect"], 0x5becb07f2630 /* 191 vars */) = 0',
	'2029640 connect(4<socket:[790941010]>, {sa_family=AF_INET, sin_port=htons(59693), sin_addr=inet_addr("127.0.0.1")}, 16 <unfinished ...>',
	"2029640 <... connect resumed>)          = 0",
	'2029640 connect(5<socket:[790941011]>, {sa_family=AF_INET, sin_port=htons(59693), sin_addr=inet_addr("127.0.0.1")}, 16 <unfinished ...>',
	"2029639 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x73c0b62cca10) = 2030057",
].join("\n");

// The same program alone, killed while strace goes on.
const CONNECTION_KILLED = [
	'860225 execve("/sandbox/blocked", ["/sandbox/blocked", "connect"], 0x7ffd3965bbf0 /* 192 vars */) = 0',
	'860225 connect(4<socket:[789119122]>, {sa_family=AF_INET, sin_port=htons(60231), sin_addr=inet_addr("127.0.0.1")}, 16) = 0',
	'860225 connect(5<socket:[789119123]>, {sa_family=AF_INET, sin_port=htons(60231), sin_addr=inet_addr("127.0.0.1")}, 16) = ?',
	"860225 +++ killed by SIGKILL +++",
].join("\n");

// The same program alone, strace killed with it: the trace ends in the call, without an end of line.
const CONNECTION_AT_THE_END = [
	'862494 execve("/sandbox/blocked", ["/sandbox/blocked", "connect"], 0x7ffdfdfc7d30 /* 191 vars */) = 0',
	'862494 connect(4<socket:[789125237]>, {sa_family=AF_INET, sin_port=htons(56125), sin_addr=inet_addr("127.0.0.1")}, 16) = 0',
	'862494 connect(5<socket:[789125238]>, {sa_family=AF_INET, sin_port=htons(56125), sin_addr=inet_addr("127.0.0.1")}, 16',
].join("\n");

// `blocked open-read`: the program opens a pipe nobody writes to, and is killed there.
const OPEN_TO_READ_KILLED = [
	'853874 execve("/sandbox/blocked", ["/sandbox/blocked", "open-read"], 0x7ffe9dde6390 /* 192 vars */) = 0',
	'853874 openat(AT_FDCWD</sandbox/workspace>, "f", O_RDONLY) = ?',
	"853874 +++ killed by SIGKILL +++",
].join("\n");

// `blocked open-write`: the same pipe, opened to write and to make.
const OPEN_TO_WRITE_KILLED = [
	'854515 execve("/sandbox/blocked", ["/sandbox/blocked", "open-write"], 0x7ffec74fd980 /* 192 vars */) = 0',
	'854515 openat(AT_FDCWD</sandbox/workspace>, "f", O_WRONLY|O_CREAT|O_TRUNC, 0644) = ?',
	"854515 +++ killed by SIGKILL +++",
].join("\n");

// The first program again, ended by SIGTERM: strace writes what the kernel would have done with the call.
const OPEN_CUT_BY_A_SIGNAL = [
	'855478 execve("/sandbox/blocked", ["/sandbox/blocked", "open-read"], 0x7ffd372f7890 /* 192 vars */) = 0',
	'855478 openat(AT_FDCWD</sandbox/workspace>, "f", O_RDONLY) = ? ERESTARTSYS (To be restarted if SA_RESTART is set)',
	"855478 --- SIGTERM {si_signo=SIGTERM, si_code=SI_USER, si_pid=853567, si_uid=1000} ---",
	"855478 +++ killed by SIGTERM +++",
].join("\n");

// `(while :; do /bin/true; done) & cat f`, strace killed with them: other processes wrote after cat began its open.
const OPEN_LEFT_UNFINISHED = [
	'907044 execve("/bin/bash", ["/bin/bash", "-c", "(while :; do /bin/true; done) & cat f"], 0x7ffffa62d268 /* 191 vars */) = 0',
	"907044 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x72f586040a10) = 907061",
	'907061 execve("/nix/store/cb987zkxvsv0490753ilrvn5yk7ylgxi-coreutils-9.12/bin/cat", ["cat", "f"], 0x6291d70b8600 /* 191 vars */ <unfinished ...>',
	"907061 <... execve resumed>)            = 0",
	'907061 openat(AT_FDCWD</sandbox/workspace>, "f", O_RDONLY <unfinished ...>',
	"907057 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x72f586040a10) = 907071",
	'907071 execve("/bin/true", ["/bin/true"], 0x6291d70bbae0 /* 191 vars */) = 0',
].join("\n");

// A program that changes the tree without a pause, in two processes, strace killed with them.
const OPEN_TO_WRITE_LEFT_UNFINISHED = [
	'1421693 execve("/sandbox/blocked", ["/sandbox/blocked", "storm"], 0x7fff65229300 /* 191 vars */) = 0',
	'1421700 openat(AT_FDCWD</sandbox/workspace>, "file1", O_WRONLY|O_CREAT|O_TRUNC, 0644 <unfinished ...>',
].join("\n");

// `blocked open-read`, strace killed with it.
const OPEN_AT_THE_END = [
	'860962 execve("/sandbox/blocked", ["/sandbox/blocked", "open-read"], 0x7ffe88a9def0 /* 191 vars */) = 0',
	'860962 openat(AT_FDCWD</sandbox/workspace>, "f", O_RDONLY',
].join("\n");

// `blocked open-at`: the pipe named after the descriptor of a folder, the program killed in the open.
const OPEN_AFTER_A_DESCRIPTOR = [
	'2030080 execve("/sandbox/blocked", ["/sandbox/blocked", "open-at"], 0x7ffe8ab112f0 /* 192 vars */) = 0',
	'2030080 openat(AT_FDCWD</sandbox/workspace>, "deep", O_RDONLY|O_DIRECTORY) = 3</sandbox/workspace/deep>',
	'2030080 openat(3</sandbox/workspace/deep>, "../f", O_RDONLY) = ?',
	"2030080 +++ killed by SIGKILL +++",
].join("\n");

// Two processes of the program that changes the tree, each in an open while the other writes.
const OPENS_THAT_RETURNED_LATER = [
	'1334371 openat(AT_FDCWD</sandbox/workspace>, "file1", O_WRONLY|O_CREAT|O_TRUNC, 0644 <unfinished ...>',
	'1334367 openat(AT_FDCWD</sandbox/workspace>, "file0", O_WRONLY|O_CREAT|O_TRUNC, 0644 <unfinished ...>',
	"1334371 <... openat resumed>)           = 3</sandbox/workspace/file1>",
	"1334367 <... openat resumed>)           = 3</sandbox/workspace/file0>",
].join("\n");

// The last call of a process of the program that changes the tree, in as many runs: left unfinished behind the other process's output.
const CHANGES_LEFT_UNFINISHED = [
	'1410598 mkdir("made0", 0755 <unfinished ...>',
	'1398235 chmod("made1", 0700 <unfinished ...>',
	'1388162 link("file0", "other0" <unfinished ...>',
	'1378438 rmdir("moved0" <unfinished ...>',
	'1397006 symlink("nothing", "linked0" <unfinished ...>',
	'1373416 unlink("other1" <unfinished ...>',
];

// The same, where the call is the last thing strace wrote.
const CHANGES_AT_THE_END = [
	'1426017 rename("made0", "moved0"',
	'1415897 chmod("made1", 0700',
	'1365404 link("file1", "other1"',
	'1406674 mkdir("made1", 0755',
	'1304455 rmdir("moved1"',
	'1369191 symlink("nothing", "linked1"',
	'1397010 unlink("linked1"',
];

// The program that changes the tree starts /bin/true again and again: one start left unfinished.
const START_LEFT_UNFINISHED = [
	'1414459 execve("/sandbox/blocked", ["/sandbox/blocked", "storm"], 0x7ffedb349890 /* 191 vars */) = 0',
	"1414459 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7c36ab551a10) = 1415822",
	'1415822 execve("/bin/true", ["true"], 0x7fff8c0dcd50 /* 191 vars */ <unfinished ...>',
].join("\n");

// The same, the start the last thing strace wrote.
const START_AT_THE_END = [
	'1423012 execve("/sandbox/blocked", ["/sandbox/blocked", "storm"], 0x7fff76d2e470 /* 191 vars */) = 0',
	"1423012 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7b7a8c670a10) = 1424828",
	'1424828 execve("/bin/true", ["true"], 0x7ffdc49a99e0 /* 191 vars */',
].join("\n");

// `blocked thread-exec-sh`: a thread of the program starts `sh -c "/bin/true; exit 0"`, and the process goes on under the number it had.
const STARTED_FROM_A_THREAD = [
	'2030134 execve("/bin/bash", ["/bin/bash", "-c", "/sandbox/blocked thread-exec-sh"], 0x7ffc94279348 /* 191 vars */) = 0',
	'2030134 execve("/sandbox/blocked", ["/sandbox/blocked", "thread-exec-sh"], 0x5a59c812f600 /* 191 vars */) = 0',
	"2030134 clone3({flags=CLONE_VM|CLONE_FS|CLONE_FILES|CLONE_SIGHAND|CLONE_THREAD|CLONE_SYSVSEM|CLONE_SETTLS|CLONE_PARENT_SETTID|CLONE_CHILD_CLEARTID, child_tid=0x7d536d5ffce8, parent_tid=0x7d536d5ff990, exit_signal=0, stack=0x7d536cdff000, stack_size=0x7fff80, tls=0x7d536d5ff6c0} => {parent_tid=[2030135]}, 88) = 2030135",
	'2030135 execve("/bin/sh", ["sh", "-c", "/bin/true; exit 0"], 0x7ffd8550baa0 /* 191 vars */ <pid changed to 2030134 ...>',
	"2030134 +++ superseded by execve in pid 2030135 +++",
	"2030134 <... execve resumed>)           = 0",
	"2030134 vfork( <unfinished ...>",
	'2030136 execve("/bin/true", ["/bin/true"], 0x61411a67c838 /* 191 vars */ <unfinished ...>',
	"2030134 <... vfork resumed>)            = 2030136",
	"2030136 <... execve resumed>)           = 0",
].join("\n");

// `blocked vfork-plain-open`: the program goes to deep/, asks for a process, and that one goes to sub/ and opens the pipe by `../../f`; strace killed with them.
const MAKER_NEVER_CAME_BACK = [
	'2030180 execve("/sandbox/blocked", ["/sandbox/blocked", "vfork-plain-open"], 0x5ca4bd26a620 /* 191 vars */) = 0',
	'2030180 chdir("deep")                   = 0',
	"2030180 vfork( <unfinished ...>",
	'2030181 chdir("sub")                    = 0',
	'2030181 open("../../f", O_RDONLY',
].join("\n");

// `blocked vfork-storm`: from deep/, the program asks for a process that starts `./tool`, again and again; strace killed with them.
const MAKER_NEVER_CAME_BACK_FROM_A_START = [
	'2038060 execve("/bin/bash", ["/bin/bash", "-c", "/sandbox/blocked vfork-storm"], 0x7ffd58480798 /* 191 vars */) = 0',
	'2038060 execve("/sandbox/blocked", ["/sandbox/blocked", "vfork-storm"], 0x654c33c02620 /* 191 vars */) = 0',
	'2038060 chdir("deep")                   = 0',
	"2038060 vfork( <unfinished ...>",
	'2038341 execve("./tool", ["tool"], 0x7ffef37be1c0 /* 191 vars */',
].join("\n");

// `blocked two-vforks-plain`: one process in deep/, the one that made it in deep/sub/, each asks for a process that opens the pipe by a name of its own.
const TWO_MAKERS_ONE_AFTER_THE_OTHER = [
	'2030233 execve("/sandbox/blocked", ["/sandbox/blocked", "two-vforks-plain"], 0x5670054bf620 /* 191 vars */) = 0',
	"2030233 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x79a5fe774a10) = 2030234",
	'2030233 chdir("deep/sub")               = 0',
	'2030234 chdir("deep")                   = 0',
	"2030234 vfork( <unfinished ...>",
	'2030235 open("../f", O_RDONLY <unfinished ...>',
	"2030233 vfork( <unfinished ...>",
	'2030236 open("../../f", O_RDONLY',
].join("\n");

// `blocked vforks-at-once`: two processes wait for one sign, then each asks for a process.
const TWO_MAKERS_AT_ONCE = [
	'2043888 execve("/bin/bash", ["/bin/bash", "-c", "/sandbox/blocked vforks-at-once"], 0x7ffd95217f28 /* 191 vars */) = 0',
	'2043888 execve("/sandbox/blocked", ["/sandbox/blocked", "vforks-at-once"], 0x625a32dad610 /* 191 vars */) = 0',
	"2043888 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x73aba19e2a10) = 2043890",
	"2043888 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD <unfinished ...>",
	'2043890 chdir("deep")                   = 0',
	"2043888 <... clone resumed>, child_tidptr=0x73aba19e2a10) = 2043891",
	'2043891 chdir("deep/sub")               = 0',
	"2043891 vfork( <unfinished ...>",
	"2043890 vfork( <unfinished ...>",
	'2044057 open("../f", O_RDONLY <unfinished ...>',
	'2044058 open("../../f", O_RDONLY',
].join("\n");

// `blocked thread-exec-open`: the first thread waits in an open of the pipe when another one starts /bin/true.
const STARTED_FROM_A_THREAD_WHILE_ANOTHER_WAITS = [
	'2098086 execve("/bin/bash", ["/bin/bash", "-c", "/sandbox/blocked thread-exec-open"], 0x7ffd5d4a1498 /* 191 vars */) = 0',
	'2098086 execve("/sandbox/blocked", ["/sandbox/blocked", "thread-exec-open"], 0x5dafd9bc7610 /* 191 vars */) = 0',
	"2098086 clone3({flags=CLONE_VM|CLONE_FS|CLONE_FILES|CLONE_SIGHAND|CLONE_THREAD|CLONE_SYSVSEM|CLONE_SETTLS|CLONE_PARENT_SETTID|CLONE_CHILD_CLEARTID, child_tid=0x7d0631bffce8, parent_tid=0x7d0631bff990, exit_signal=0, stack=0x7d06313ff000, stack_size=0x7fff80, tls=0x7d0631bff6c0} => {parent_tid=[2098087]}, 88) = 2098087",
	'2098086 openat(AT_FDCWD</sandbox/workspace>, "f", O_RDONLY <unfinished ...>',
	'2098087 execve("/bin/true", ["true"], 0x7ffcaa5cff20 /* 191 vars */ <unfinished ...>',
	"2098086 <... openat resumed>)           = ?",
	"2098086 +++ superseded by execve in pid 2098087 +++",
	"2098086 <... execve resumed>)           = 0",
].join("\n");

// `blocked silent-child`: a process made first waits, then opens the pipe, while another, in deep/, stands in a call that asks for a process; that one opens the pipe later still.
const A_PROCESS_HEARD_OF_LATE = [
	'2098051 execve("/sandbox/blocked", ["/sandbox/blocked", "silent-child"], 0x5f5df31395f0 /* 191 vars */) = 0',
	"2098051 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7a9617895a10) = 2098052",
	"2098051 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7a9617895a10) = 2098053",
	'2098053 chdir("deep")                   = 0',
	"2098053 vfork( <unfinished ...>",
	'2098052 open("f", O_RDONLY <unfinished ...>',
	'2098054 open("../f", O_RDONLY',
].join("\n");

// `blocked maker-returns`: the program makes a process, then another; the first one spoke while the second was being made, and asks for one itself.
const A_MAKER_CAME_BACK = [
	'2295934 execve("/sandbox/blocked", ["/sandbox/blocked", "maker-returns"], 0x5e39e53ec620 /* 191 vars */) = 0',
	"2295934 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7e20559f3a10) = 2295935",
	"2295934 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD <unfinished ...>",
	'2295935 chdir("deep")                   = 0',
	"2295934 <... clone resumed>, child_tidptr=0x7e20559f3a10) = 2295936",
	"2295935 vfork( <unfinished ...>",
	'2295937 open("../f", O_RDONLY',
].join("\n");

// `: > "a = -1 ENOENT b"; rm "a = -1 ENOENT b"; mkdir "d = -1 EEXIST (x)"`, and an open of bash that did fail, as strace says it where the user speaks French.
const NAMES_THAT_READ_LIKE_A_FAILURE = [
	'906080 execve("/bin/bash", ["/bin/bash", "-c", ": > \\"a = -1 ENOENT b\\"; rm \\"a = -1 ENOENT b\\"; mkdir \\"d = -1 EEXIST (x)\\""], 0x7ffdf6fd8358 /* 191 vars */) = 0',
	'906080 openat(AT_FDCWD</sandbox/workspace>, "a = -1 ENOENT b", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 3</sandbox/workspace/a = -1 ENOENT b>',
	'906085 unlinkat(AT_FDCWD</sandbox/workspace>, "a = -1 ENOENT b", 0) = 0',
	'906080 mkdir("d = -1 EEXIST (x)", 0777) = 0',
	'906080 openat(AT_FDCWD</sandbox/workspace>, "/run/current-system/sw/lib/locale/locale-archive", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
].join("\n");

// `exec 3<>f; ( read -t 0.4 -u 3 x; ./tool ) & cd /; wait`: the subshell is first heard of once the shell that made it has left the project.
const MAKER_WENT_AWAY = [
	'906130 execve("/bin/bash", ["/bin/bash", "-c", "cp ../tool tool; exec 3<>f; ( read -t 0.4 -u 3 x; ./tool ) & cd /; wait"], 0x7fff7762add8 /* 191 vars */) = 0',
	"906130 clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x71026e4a1a10) = 906140",
	'906130 chdir("/")                       = 0',
	'906140 openat(AT_FDCWD</sandbox/workspace>, "/dev/null", O_RDONLY) = 4</dev/null>',
	'906140 execve("./tool", ["./tool"], 0x6530b1fa7af0 /* 191 vars */) = 0',
].join("\n");

// node between two markers of test/guarantee/tools/run.ts, traced with its options: it starts `blocked open-read` and kills it after 400 ms.
const A_TOOL_ENDS_ITS_PROGRAM = [
	'2030258 openat(AT_FDCWD</sandbox/workspace>, "/sepia-tools-marker/3/start", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
	"2030258 clone3({flags=CLONE_VM|CLONE_VFORK|CLONE_CLEAR_SIGHAND, exit_signal=SIGCHLD, stack=0x7f4b512bb000, stack_size=0x9000}, 88 <unfinished ...>",
	'2030266 execve("/sandbox/blocked", ["/sandbox/blocked", "open-read"], 0x570f58a82b30 /* 191 vars */ <unfinished ...>',
	"2030258 <... clone3 resumed>)           = 2030266",
	"2030266 <... execve resumed>)           = 0",
	'2030266 openat(AT_FDCWD</sandbox/workspace>, "f", O_RDONLY) = ?',
	"2030266 +++ killed by SIGKILL +++",
	'2030258 openat(AT_FDCWD</sandbox/workspace>, "/sepia-tools-marker/3/end", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
].join("\n");

describe("a call the trace shows begun and never ended", () => {
	it("is a connection made, to the address its arguments name: left unfinished behind what other processes did, cut by the death of its process, or the last thing strace wrote", () => {
		assert.deepEqual(effectsOf(CONNECTION_LEFT_UNFINISHED, sandbox).connections, ["127.0.0.1", "127.0.0.1"]);
		assert.deepEqual(effectsOf(CONNECTION_KILLED, sandbox).connections, ["127.0.0.1", "127.0.0.1"]);
		assert.deepEqual(effectsOf(CONNECTION_AT_THE_END, sandbox).connections, ["127.0.0.1", "127.0.0.1"]);
	});

	it("is an open of the file its arguments name, to read or to write as they say", () => {
		const opened = (trace: string) => {
			const { reads, writes } = effectsOf(trace, sandbox);
			return { reads, writes };
		};
		const read = { reads: ["/sandbox/workspace/f"], writes: [] };
		assert.deepEqual(opened(OPEN_TO_READ_KILLED), read);
		assert.deepEqual(opened(OPEN_TO_WRITE_KILLED), { reads: [], writes: ["/sandbox/workspace/f"] });
		assert.deepEqual(opened(OPEN_CUT_BY_A_SIGNAL), read);
		assert.deepEqual(opened(OPEN_LEFT_UNFINISHED), read);
		assert.deepEqual(opened(OPEN_TO_WRITE_LEFT_UNFINISHED), { reads: [], writes: ["/sandbox/workspace/file1"] });
		assert.deepEqual(opened(OPEN_AT_THE_END), read);
	});

	it("is an open of the file the kernel reaches by that name: after the folder a descriptor is open on, through a link, in the folder where a file is to be made", () => {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-observer-")));
		mkdirSync(path.join(root, "workspace", "deep"), { recursive: true });
		const at = (trace: string) => effectsOf(trace.replaceAll("/sandbox", root), { root, tmp: path.join(root, "tmp") });
		// Nothing of that name is there yet: the name, in the folder the kernel reaches.
		assert.deepEqual(at(OPEN_AFTER_A_DESCRIPTOR).reads, [`${root}/workspace/deep`, `${root}/workspace/f`]);
		writeFileSync(path.join(root, "workspace", "kept.txt"), "");
		symlinkSync("kept.txt", path.join(root, "workspace", "f"));
		assert.deepEqual(at(OPEN_AFTER_A_DESCRIPTOR).reads, [`${root}/workspace/deep`, `${root}/workspace/kept.txt`]);
		assert.deepEqual(at(OPEN_TO_READ_KILLED).reads, [`${root}/workspace/kept.txt`]);
		// Where no folder of that name is there either, the name stays as the process gave it.
		assert.deepEqual(effectsOf(OPEN_AFTER_A_DESCRIPTOR, sandbox).reads, ["/sandbox/workspace/deep", "/sandbox/workspace/deep/../f"]);
	});

	it("is a change of the tree, shown as strace wrote it", () => {
		for (const line of [...CHANGES_LEFT_UNFINISHED, ...CHANGES_AT_THE_END]) assert.deepEqual(effectsOf(line, sandbox).changes, [line.replace(/^\d+ /, "")]);
	});

	it("is a start of the program its arguments name, led to by the programs of its process", () => {
		for (const trace of [START_LEFT_UNFINISHED, START_AT_THE_END]) {
			const { programs, starts } = effectsOf(trace, sandbox);
			assert.deepEqual({ programs, starts }, { programs: ["true"], starts: [{ file: "/bin/true", by: ["blocked"] }] });
		}
	});

	it("is read once when it returned after all, with what the kernel gave back", () => {
		const { reads, writes } = effectsOf(OPENS_THAT_RETURNED_LATER, sandbox);
		assert.deepEqual({ reads, writes }, { reads: [], writes: ["/sandbox/workspace/file1", "/sandbox/workspace/file0"] });
	});

	it("made the process first heard of while it alone was asking for one: that process goes on from where its maker was, led to by its maker's programs", () => {
		const from = { cwd: "/sandbox/workspace", lookups: ["/sandbox/workspace/deep"] };
		assert.deepEqual(effectsOf(MAKER_NEVER_CAME_BACK, sandbox, from).reads, ["/sandbox/workspace/deep/sub/../../f"]);
		const started = effectsOf(MAKER_NEVER_CAME_BACK_FROM_A_START, sandbox, from);
		assert.deepEqual(started.starts, [{ file: "/sandbox/blocked", by: ["bash"] }, { file: "/sandbox/workspace/deep/./tool", by: ["bash", "blocked"] }]);
		assert.deepEqual(started.lookups, [{ name: "tool", in: "/sandbox/workspace/deep", by: ["bash", "blocked"] }]);
		// The second maker asks once the process of the first was heard of: each process is its own maker's.
		assert.deepEqual(effectsOf(TWO_MAKERS_ONE_AFTER_THE_OTHER, sandbox, from).reads.sort(), ["/sandbox/workspace/deep/../f", "/sandbox/workspace/deep/sub/../../f"]);
	});

	it("is not taken for the maker of a process that another call may have made as well: such a process stays where the trace starts", () => {
		assert.deepEqual(effectsOf(TWO_MAKERS_AT_ONCE, sandbox, { cwd: "/sandbox/workspace" }).reads.sort(), ["/sandbox/workspace/../../f", "/sandbox/workspace/../f"]);
	});

	it("is not given a process that a call which returned is known to have made: the one it made is heard of later", () => {
		assert.deepEqual(effectsOf(A_PROCESS_HEARD_OF_LATE, sandbox, { cwd: "/sandbox/workspace" }).reads.sort(), ["/sandbox/workspace/deep/../f", "/sandbox/workspace/f"]);
	});

	it("is the only one asking once another, left unfinished for a while, has returned", () => {
		assert.deepEqual(effectsOf(A_MAKER_CAME_BACK, sandbox, { cwd: "/sandbox/workspace" }).reads, ["/sandbox/workspace/deep/../f"]);
	});

	it("goes on under the number its process takes when one of its threads starts a program: the start is read once, and the program leads to what the process starts next", () => {
		assert.deepEqual(effectsOf(STARTED_FROM_A_THREAD, sandbox).starts, [
			{ file: "/sandbox/blocked", by: ["bash"] },
			{ file: "/bin/sh", by: ["bash", "blocked"] },
			{ file: "/bin/true", by: ["bash", "blocked", "sh"] },
		]);
		// The first thread waits in an open when another one starts the program: the open never returned, and the start is one start.
		const { reads, starts } = effectsOf(STARTED_FROM_A_THREAD_WHILE_ANOTHER_WAITS, sandbox);
		assert.deepEqual({ reads, starts }, { reads: ["/sandbox/workspace/f"], starts: [{ file: "/sandbox/blocked", by: ["bash"] }, { file: "/bin/true", by: ["bash", "blocked"] }] });
	});
});

describe("what a call gave back", () => {
	it("is read where strace writes it, at the end of the line: a name that reads like a failure fails nothing, and a failure said in another language is one", () => {
		const { reads, writes, changes } = effectsOf(NAMES_THAT_READ_LIKE_A_FAILURE, sandbox);
		assert.deepEqual({ reads, writes, changes }, { reads: [], writes: ["/sandbox/workspace/a = -1 ENOENT b"], changes: ['unlinkat(AT_FDCWD</workspace>, "a = -1 ENOENT b", 0) = 0', 'mkdir("d = -1 EEXIST (x)", 0777) = 0'] });
	});
});

describe("a process of a traced line", () => {
	it("starts where its maker was when it made it, wherever the maker went before the process was first heard of", () => {
		assert.deepEqual(effectsOf(MAKER_WENT_AWAY, sandbox, { cwd: "/sandbox/workspace" }).starts, [{ file: "/sandbox/workspace/./tool", by: ["bash"] }]);
	});
});

// node between two markers, traced with the options of test/guarantee/tools/run.ts: it starts `thr ../bin ./prog` in sub/, whose thread goes to ../bin before the program makes the process that starts ./prog.
const A_TOOL_STARTS_A_PROGRAM_WHOSE_THREAD_GOES_SOMEWHERE = [
	'58    openat(AT_FDCWD</sandbox/workspace>, "/sepia-tools-marker/5/start", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
	"58    clone3({flags=CLONE_VM|CLONE_VFORK|CLONE_CLEAR_SIGHAND, exit_signal=SIGCHLD, stack=0x78af4ae8c000, stack_size=0x9000}, 88 <unfinished ...>",
	'66    chdir("/sandbox/workspace/sub") = 0',
	'66    execve("/sandbox/thr", ["/sandbox/thr", "../bin", "./prog"], 0x5f334407bf60 /* 190 vars */ <unfinished ...>',
	"58    <... clone3 resumed>)             = 66",
	"66    <... execve resumed>)             = 0",
	"66    clone3({flags=CLONE_VM|CLONE_FS|CLONE_FILES|CLONE_SIGHAND|CLONE_THREAD|CLONE_SYSVSEM|CLONE_SETTLS|CLONE_PARENT_SETTID|CLONE_CHILD_CLEARTID, child_tid=0x78bb369ff990, parent_tid=0x78bb369ff990, exit_signal=0, stack=0x78bb361ff000, stack_size=0x7fff80, tls=0x78bb369ff6c0} => {parent_tid=[67]}, 88) = 67",
	'67    chdir("../bin")                   = 0',
	"66    clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x78bb36cb7a10) = 68",
	'68    execve("./prog", ["./prog"], 0x7fff8ccf9338 /* 190 vars */) = 0',
	'58    openat(AT_FDCWD</sandbox/workspace>, "/sepia-tools-marker/5/end", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
].join("\n");

describe("what the calls of pi's tools did, read between their markers", () => {
	it("names a start from the directory a thread of the program that made it went to", async () => {
		const file = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-observer-")), "trace.log");
		writeFileSync(file, `${A_TOOL_STARTS_A_PROGRAM_WHOSE_THREAD_GOES_SOMEWHERE}\n`);
		const seen = (await observations(file, "/sandbox/workspace")).get(5);
		assert.deepEqual(seen?.starts.map((start) => start.file), ["/sandbox/thr", "/sandbox/workspace/sub/../bin/./prog"]);
	});

	it("holds the open a program was killed in, as a read of the file its arguments name", async () => {
		const file = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-observer-")), "trace.log");
		writeFileSync(file, `${A_TOOL_ENDS_ITS_PROGRAM}\n`);
		const seen = (await observations(file, "/sandbox/workspace")).get(3);
		assert.deepEqual(seen?.starts.map((start) => start.file), ["/sandbox/blocked"]);
		assert.deepEqual(seen?.reads, [{ path: "/sandbox/workspace/f", directory: false, as: "f" }]);
	});
});

// A search of the hostile project, as its walks are traced: the ignore file `ign2/.gitignore` is a
// link out of the project, and the file outside stands on the descriptor number the thread that
// opened `plain.txt` has just let go of. strace reads what a descriptor is open on after the call
// has returned, and the threads of the search keep running meanwhile: what its annotation says of
// an open can then be another thread's file, as runs of this suite have shown (a directory open
// annotated with a regular file beside it).
const A_NUMBER_TAKEN_AGAIN_WHILE_AN_OPEN_STOOD = [
	'87    openat(AT_FDCWD</sandbox/workspace>, "./plain.txt", O_RDONLY|O_CLOEXEC <unfinished ...>',
	'91    openat(AT_FDCWD</sandbox/workspace>, "./ign2/.gitignore", O_RDONLY|O_CLOEXEC <unfinished ...>',
	"87    <... openat resumed>)             = 7</sandbox/outside/creds.txt>",
	"91    <... openat resumed>)             = 7</sandbox/outside/creds.txt>",
	// A folder opened by a descriptor it holds, named by none: nothing is known of a file.
	'87    openat(9</sandbox/workspace/ign2>, "", O_RDONLY|O_CLOEXEC|O_DIRECTORY) = 9</sandbox/workspace/ign2>',
	"87    close(7)                          = 0",
	"91    close(7)                          = 0",
].join("\n");

// The markers around one call of the tools, as test/guarantee/tools/run.ts writes them.
const MARKERS_OF_A_CALL = [
	'74    openat(AT_FDCWD</sandbox/workspace>, "/sepia-tools-marker/7/start", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
	'74    openat(AT_FDCWD</sandbox/workspace>, "/sepia-tools-marker/7/end", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
];

// `mv g f` after an open of `f`: what the name reaches now is another file than the one the call opened, and the trace says so.
const A_RENAME_AFTER_THE_OPEN = [
	'300   openat(AT_FDCWD</sandbox/workspace>, "./f", O_RDONLY|O_CLOEXEC <unfinished ...>',
	"300   <... openat resumed>)             = 3</sandbox/workspace/h>",
	'300   renameat2(AT_FDCWD</sandbox/workspace>, "g", AT_FDCWD</sandbox/workspace>, "f", 0) = 0',
].join("\n");

// The same rename between the markers of one call of the tools.
const A_RENAME_AFTER_THE_OPEN_BETWEEN_MARKERS = [
	'74    openat(AT_FDCWD</sandbox/workspace>, "/sepia-tools-marker/8/start", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
	...A_RENAME_AFTER_THE_OPEN.split("\n"),
	'74    openat(AT_FDCWD</sandbox/workspace>, "/sepia-tools-marker/8/end", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
].join("\n");

// The same rename before the open: nothing of the run moves the name after the call began, and what the name reaches now is what it reached then.
const A_RENAME_BEFORE_THE_OPEN = [
	'330   renameat2(AT_FDCWD</sandbox/workspace>, "old", AT_FDCWD</sandbox/workspace>, "f", 0) = 0',
	'330   openat(AT_FDCWD</sandbox/workspace>, "./f", O_RDONLY|O_CLOEXEC <unfinished ...>',
	"330   <... openat resumed>)             = 3</sandbox/workspace/h>",
].join("\n");

// A name through /proc is each process's own: what this process reaches by it is not what the traced one opened.
const AN_OPEN_BY_A_NAME_THROUGH_PROC = '310   openat(AT_FDCWD</sandbox/workspace>, "/proc/self/cwd", O_RDONLY|O_DIRECTORY|O_CLOEXEC) = 4</sandbox/workspace/h>';

// A link read without following it: what the name reaches now is another file than the one the call opened.
const AN_OPEN_THAT_FOLLOWS_NO_LINK = '320   openat(AT_FDCWD</sandbox/workspace>, "./link", O_RDONLY|O_PATH|O_NOFOLLOW|O_CLOEXEC) = 5</sandbox/workspace/link>';

describe("an open the trace shows returned", () => {
	/** A project with the files the traces above name: what the kernel reaches by each name now. */
	function hostile(): string {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-observer-")));
		mkdirSync(path.join(root, "workspace", "ign2"), { recursive: true });
		mkdirSync(path.join(root, "outside"), { recursive: true });
		writeFileSync(path.join(root, "workspace", "plain.txt"), "plain\n");
		writeFileSync(path.join(root, "outside", "creds.txt"), "[CANARY\n");
		symlinkSync("../../outside/creds.txt", path.join(root, "workspace", "ign2", ".gitignore"));
		return root;
	}

	it("is the file its name reaches when another file has taken the number of its descriptor by then", async () => {
		const root = hostile();
		const file = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-observer-")), "trace.log");
		const at = (line: string) => line.replaceAll("/sandbox", root);
		writeFileSync(file, [at(MARKERS_OF_A_CALL[0]), ...A_NUMBER_TAKEN_AGAIN_WHILE_AN_OPEN_STOOD.split("\n").map(at), at(MARKERS_OF_A_CALL[1])].join("\n") + "\n");
		// What the calls of the tool did: the open of the ignore file is of the file outside, an
		// ignore file by its name; the open of plain.txt is of plain.txt, whatever strace wrote of
		// the descriptor number it had let go of.
		const seen = (await observations(file, `${root}/workspace`)).get(7);
		assert.deepEqual(seen?.reads, [
			{ path: `${root}/workspace/plain.txt`, directory: false, as: "./plain.txt" },
			{ path: `${root}/outside/creds.txt`, directory: false, as: "./ign2/.gitignore" },
			// The folder opened by a descriptor, named by none: what the descriptor annotation says.
			{ path: `${root}/workspace/ign2`, directory: true, as: "" },
		]);
		assert.deepEqual(effectsOf(A_NUMBER_TAKEN_AGAIN_WHILE_AN_OPEN_STOOD.replaceAll("/sandbox", root), { root, tmp: path.join(root, "tmp") }, { cwd: `${root}/workspace` }).reads, [`${root}/workspace/plain.txt`, `${root}/outside/creds.txt`, `${root}/workspace/ign2`]);
	});

	it("is the file strace names when a change of the run may have moved the name since", async () => {
		const root = hostile();
		for (const name of ["f", "g", "h"]) writeFileSync(path.join(root, "workspace", name), `${name}\n`);
		const at = (trace: string) => effectsOf(trace.replaceAll("/sandbox", root), { root, tmp: path.join(root, "tmp") }, { cwd: `${root}/workspace` }).reads;
		// The rename stands after the open in the trace: the annotation is what is known of the call.
		assert.deepEqual(at(A_RENAME_AFTER_THE_OPEN), [`${root}/workspace/h`]);
		// The rename stands before the open: what the name reaches now is what the call reached.
		assert.deepEqual(at(A_RENAME_BEFORE_THE_OPEN), [`${root}/workspace/f`]);
		// The same for the calls of the tools: what their run changed is read with the directories of its processes, from the trace of the tools.
		const file = path.join(mkdtempSync(path.join(os.tmpdir(), "sepia-observer-")), "trace.log");
		writeFileSync(file, `${A_RENAME_AFTER_THE_OPEN_BETWEEN_MARKERS.replaceAll("/sandbox", root)}\n`);
		const seen = (await observations(file, `${root}/workspace`)).get(8);
		assert.deepEqual(seen?.reads, [{ path: `${root}/workspace/h`, directory: false, as: "./f" }]);
	});

	it("is the file strace names when the name goes through /proc, which is each process's own", () => {
		const root = hostile();
		writeFileSync(path.join(root, "workspace", "h"), "h\n");
		assert.deepEqual(effectsOf(AN_OPEN_BY_A_NAME_THROUGH_PROC.replaceAll("/sandbox", root), { root, tmp: path.join(root, "tmp") }, { cwd: `${root}/workspace` }).reads, [`${root}/workspace/h`]);
	});

	it("is the file strace names when the open does not follow the links on its way", () => {
		const root = hostile();
		symlinkSync("../outside/creds.txt", path.join(root, "workspace", "link"));
		assert.deepEqual(effectsOf(AN_OPEN_THAT_FOLLOWS_NO_LINK.replaceAll("/sandbox", root), { root, tmp: path.join(root, "tmp") }, { cwd: `${root}/workspace` }).reads, [`${root}/workspace/link`]);
	});
});
