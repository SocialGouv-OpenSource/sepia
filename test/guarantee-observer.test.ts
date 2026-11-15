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
import { effectsOf, type Observation, projectStarts, readOnlyViolations } from "./guarantee/observe.ts";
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
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-observer-")));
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
	'2030258 openat(AT_FDCWD</sandbox/workspace>, "/pi-claw-tools-marker/3/start", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
	"2030258 clone3({flags=CLONE_VM|CLONE_VFORK|CLONE_CLEAR_SIGHAND, exit_signal=SIGCHLD, stack=0x7f4b512bb000, stack_size=0x9000}, 88 <unfinished ...>",
	'2030266 execve("/sandbox/blocked", ["/sandbox/blocked", "open-read"], 0x570f58a82b30 /* 191 vars */ <unfinished ...>',
	"2030258 <... clone3 resumed>)           = 2030266",
	"2030266 <... execve resumed>)           = 0",
	'2030266 openat(AT_FDCWD</sandbox/workspace>, "f", O_RDONLY) = ?',
	"2030266 +++ killed by SIGKILL +++",
	'2030258 openat(AT_FDCWD</sandbox/workspace>, "/pi-claw-tools-marker/3/end", O_RDONLY|O_CLOEXEC) = -1 ENOENT (Aucun fichier ou dossier de ce nom)',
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
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-observer-")));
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

describe("what the calls of pi's tools did, read between their markers", () => {
	it("holds the open a program was killed in, as a read of the file its arguments name", async () => {
		const file = path.join(mkdtempSync(path.join(os.tmpdir(), "pi-claw-observer-")), "trace.log");
		writeFileSync(file, `${A_TOOL_ENDS_ITS_PROGRAM}\n`);
		const seen = (await observations(file, "/sandbox/workspace")).get(3);
		assert.deepEqual(seen?.starts.map((start) => start.file), ["/sandbox/blocked"]);
		assert.deepEqual(seen?.reads, [{ path: "/sandbox/workspace/f", directory: false, as: "f" }]);
	});
});
