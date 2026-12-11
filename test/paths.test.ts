/**
 * A path that goes through /proc leads each process to a place of its own: its directory, its
 * root, what it has open. The engine reads such a path as the one that opens it does: the
 * program a shell line starts, in the directory the line runs it in, or pi itself for its own
 * file tools. Where that cannot be known the path names no place.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide } from "../extensions/permissions/engine.ts";
import { expandWord, leftToItsOpener, locate, physicalPath, shellPaths } from "../extensions/permissions/paths.ts";
import { parseRules } from "../extensions/permissions/rules.ts";

type Mode = "plan" | "default" | "acceptEdits" | "bypass";

/** A project with a file a rule hides two folders down, and a link that leads through the directory of whoever follows it. */
function project(): { dir: string; home: string } {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-paths-")));
	const dir = path.join(root, "project");
	const home = path.join(root, "home");
	mkdirSync(path.join(dir, "deploy", "secrets"), { recursive: true });
	mkdirSync(path.join(home, ".ssh"), { recursive: true });
	writeFileSync(path.join(dir, "README.md"), "# project\n");
	writeFileSync(path.join(dir, "deploy", "notes.txt"), "notes\n");
	writeFileSync(path.join(dir, "deploy", "secrets", "token.txt"), "TOKEN\n");
	writeFileSync(path.join(home, ".ssh", "id_rsa"), "PRIVATE\n");
	symlinkSync("/proc/self/cwd", path.join(dir, "through"));
	return { dir, home };
}

const RULES = { allow: [], ask: [], deny: parseRules(["read(deploy/secrets/**)", "read(~/.ssh/**)", "bash(pi auth:*)"]) };

function action(mode: Mode, call: { toolName: string; input: Record<string, unknown> }, dir: string, home: string): string {
	return decide(mode, call, {}, RULES, { cwd: dir, home, ruleBase: dir, workspaceRoots: [dir], readableRoots: [], protectedPaths: [] } as never).action;
}
const line = (mode: Mode, command: string, dir: string, home: string): string => action(mode, { toolName: "bash", input: { command } }, dir, home);

/** A decision made with this process in a directory of the caller's choosing: the pi process is not always where the session is. */
function withProcessIn<T>(directory: string, look: () => T): T {
	const before = process.cwd();
	process.chdir(directory);
	try {
		return look();
	} finally {
		process.chdir(before);
	}
}

describe("a path of a shell line that goes through the directory of its process", () => {
	it("is the file the program of the line reaches from where the line runs it, not the one the pi process would", () => {
		const { dir, home } = project();
		for (const command of [
			"cd deploy && cat /proc/self/cwd/secrets/token.txt",
			"cd deploy && cat /proc/thread-self/cwd/secrets/token.txt",
			"cd deploy && cat /proc/self/./cwd/secrets/../secrets/token.txt",
			"cd deploy && cat ../through/secrets/token.txt",
			"cd deploy && cat /proc/self/cwd/secrets/*.txt",
			"cd deploy && cat /proc/self/root/proc/self/cwd/secrets/token.txt",
			"cd ~ && cat /proc/self/cwd/.ssh/id_rsa",
		]) {
			assert.equal(withProcessIn(dir, () => line("bypass", command, dir, home)), "deny", command);
		}
		// Without going anywhere first, from a pi process that runs elsewhere than the session: a program that embeds pi.
		for (const directory of [dir, "/", os.tmpdir()]) {
			assert.equal(withProcessIn(directory, () => line("bypass", "cat /proc/self/cwd/deploy/secrets/token.txt", dir, home)), "deny", directory);
			assert.equal(withProcessIn(directory, () => line("bypass", "cat through/deploy/secrets/token.txt", dir, home)), "deny", directory);
			// A file of the project stays one, by that name too.
			assert.equal(withProcessIn(directory, () => line("plan", "cat /proc/self/cwd/README.md", dir, home)), "allow", directory);
			assert.equal(withProcessIn(directory, () => line("bypass", "cd deploy && cat /proc/self/cwd/notes.txt", dir, home)), "allow", directory);
		}
	});

	it("is the same file through the root of the process, which every program of a line shares", () => {
		const { dir, home } = project();
		assert.equal(line("bypass", `cat /proc/self/root${home}/.ssh/id_rsa`, dir, home), "deny");
		assert.equal(line("bypass", `cat /proc/thread-self/root${dir}/deploy/secrets/token.txt`, dir, home), "deny");
		assert.equal(physicalPath(`/proc/self/root${dir}/README.md`), path.join(dir, "README.md"));
	});

	it("is put after the directory the line runs the program in, as written: two dots are taken after the links", () => {
		assert.deepEqual(shellPaths("/proc/self/cwd/x", "/a/b", "/home/u"), ["/a/b/x"]);
		assert.deepEqual(shellPaths("/proc/thread-self/cwd/../x", "/a/b", "/home/u"), ["/a/b/../x"]);
		assert.deepEqual(shellPaths("/proc/self/cwd", "/a/b", "/home/u"), ["/a/b"]);
		// A word that names no such path is the word it was.
		assert.deepEqual(shellPaths("x/../y", "/a/b", "/home/u"), ["/a/b/x/../y"]);
		assert.deepEqual(shellPaths("/proc/cpuinfo", "/a/b", "/home/u"), ["/proc/cpuinfo"]);
		const { dir, home } = project();
		assert.deepEqual(shellPaths("through/deploy/../README.md", dir, home), [`${dir}/deploy/../README.md`]);
		// The names a pattern stands for are the ones of that directory.
		assert.deepEqual(expandWord("/proc/self/cwd/*.txt", path.join(dir, "deploy"), home), ["/proc/self/cwd/notes.txt"]);
	});
});

describe("a path that goes through what only the process that opens it knows", () => {
	it("names no place: a descriptor, the program itself, an entry of a thread", () => {
		for (const written of ["/proc/self/fd/3", "/proc/self/fd/3/secrets/token.txt", "/dev/fd/3/secrets/token.txt", "/dev/fd/10", "/dev/stdin/x", "/proc/self/fd/0/x", "/proc/self/fd", "/dev/fd", "/proc/self/exe", "/proc/thread-self/fd/7", "/proc/self/task/1/cwd/x", "/proc/self/cwd/x", "/proc/self"]) {
			assert.equal(physicalPath(written), undefined, written);
		}
		// With the directory of the one that opens it, the path through that directory is a place.
		assert.equal(physicalPath("/proc/self/cwd/x", { cwd: "/nonexistent/dir" }), "/nonexistent/dir/x");
		assert.equal(physicalPath("/proc/self/fd/3", { cwd: "/nonexistent/dir" }), undefined);
	});

	it("takes a standard stream of the line, named as such, for a stream: no folder, and nothing of the project", () => {
		for (const [written, stream] of [
			["/dev/stdin", "0"],
			["/dev/stdout", "1"],
			["/dev/stderr", "2"],
			["/dev/fd/0", "0"],
			["/dev/fd/2", "2"],
			["/proc/self/fd/1", "1"],
		]) {
			assert.equal(physicalPath(written), `/proc/self/fd/${stream}`, written);
		}
		assert.equal(physicalPath("/proc/thread-self/fd/2"), "/proc/thread-self/fd/2");
		// A program that may walk a folder is given a stream: the line is asked about as a read outside the project is, not refused as a search of a folder.
		const { dir, home } = project();
		for (const directory of [dir, "/"]) {
			assert.equal(withProcessIn(directory, () => line("plan", "diff README.md /dev/stdin", dir, home)), "ask", directory);
			assert.equal(withProcessIn(directory, () => line("plan", "diff README.md /dev/fd/0", dir, home)), "ask", directory);
			assert.equal(withProcessIn(directory, () => line("bypass", "cat /dev/stdin", dir, home)), "allow", directory);
			assert.equal(withProcessIn(directory, () => line("bypass", "echo done > /dev/stderr", dir, home)), "allow", directory);
		}
	});

	it("is asked about in every mode where it goes on below a descriptor: the folder a redirection opened may hold a file a rule hides", () => {
		const { dir, home } = project();
		for (const command of [
			"cat /dev/fd/3/secrets/token.txt 3<deploy",
			"cat /proc/self/fd/3/secrets/token.txt 3<deploy",
			"cat /proc/thread-self/fd/3/secrets/token.txt 3<deploy",
			"cat /dev/stdin/secrets/token.txt < deploy",
			"exec 3<deploy; cat /dev/fd/3/secrets/token.txt",
			"cat /dev/fd/3/notes.txt 3<deploy",
			"cat /proc/self/task/1/cwd/secrets/token.txt",
			"cat {/dev/fd/3/secrets,deploy}/token.txt 3<deploy",
			"files=(/dev/fd/3/secrets/token.txt); cat \"${files[@]}\" 3<deploy",
		]) {
			for (const mode of ["plan", "default", "acceptEdits", "bypass"] as const) assert.notEqual(line(mode, command, dir, home), "allow", `${mode}: ${command}`);
		}
		for (const command of ["cat /dev/fd/3/secrets/token.txt 3<deploy", "cat /dev/stdin/secrets/token.txt < deploy", "cat /dev/fd/3/notes.txt 3<deploy"]) assert.equal(line("bypass", command, dir, home), "ask", command);
		// A descriptor named alone is what the line opened it on, which is judged where it is opened.
		assert.equal(line("bypass", "cat /dev/fd/3 3<deploy/notes.txt", dir, home), "allow");
		assert.equal(line("bypass", "cat /dev/fd/3 3<deploy/secrets/token.txt", dir, home), "deny");
		assert.equal(line("bypass", "cat /dev/stdin < README.md", dir, home), "allow");
		assert.equal(line("bypass", "wc -l /proc/self/status", dir, home), "allow");
	});

	it("is a path from wherever the line runs where it goes through the directory of its process and that directory is not known", () => {
		const { dir, home } = project();
		const through = path.join(dir, "through");
		for (const [written, relative] of [
			["/proc/self/cwd/secrets/token.txt", "secrets/token.txt"],
			["/proc/thread-self/cwd/secrets/token.txt", "secrets/token.txt"],
			[`${through}/secrets/token.txt`, "secrets/token.txt"],
			["/proc/self/cwd", "."],
		]) {
			for (const mode of ["plan", "default", "acceptEdits", "bypass"] as const) {
				assert.equal(line(mode, `OLDPWD=/elsewhere; cd - && cat ${written}`, dir, home), line(mode, `OLDPWD=/elsewhere; cd - && cat ${relative}`, dir, home), `${mode}: ${written}`);
			}
		}
		// From a directory the line does not show, the file may be one a rule hides: a question, in bypass too.
		assert.equal(line("bypass", "OLDPWD=/elsewhere; cd - && cat /proc/self/cwd/secrets/token.txt", dir, home), "ask");
		assert.equal(line("bypass", `OLDPWD=/elsewhere; cd - && cat ${through}/secrets/token.txt`, dir, home), "ask");
		// From a directory the line shows, it is the file there: no question about a place that is known.
		assert.equal(line("bypass", "cat /proc/self/cwd/README.md", dir, home), "allow");
		assert.equal(line("bypass", "cd deploy && cat /proc/self/cwd/notes.txt", dir, home), "allow");
	});

	it("is asked about whichever way the line names it: as a part of a word, as an address, or as what the line feeds a program", () => {
		const { dir, home } = project();
		for (const command of [
			"dd if=/dev/fd/3/secrets/token.txt 3<deploy status=none",
			"xargs -a/dev/fd/3/secrets/token.txt echo 3<deploy",
			"xargs -a /dev/fd/3/secrets/token.txt echo 3<deploy",
			"curl -s file:///dev/fd/3/secrets/token.txt 3<deploy",
			"xargs cat 3<deploy <<< /dev/fd/3/secrets/token.txt",
			"printf '/dev/%s/3/secrets/token.txt' fd | xargs cat 3<deploy",
			"exec 3<deploy; dd if=/dev/fd/3/secrets/token.txt status=none",
		]) {
			for (const mode of ["plan", "default", "acceptEdits", "bypass"] as const) assert.notEqual(line(mode, command, dir, home), "allow", `${mode}: ${command}`);
			assert.equal(line("bypass", command, dir, home), "ask", command);
		}
	});

	it("makes the directory unknown where the line goes into a descriptor: what follows is judged as from anywhere", () => {
		const { dir, home } = project();
		for (const command of ["cd /dev/fd/3 3<deploy && cat secrets/token.txt", "cd /proc/self/fd/3 3<deploy; cat secrets/token.txt", "pushd /dev/fd/3 3<deploy && cat secrets/token.txt"]) {
			for (const mode of ["plan", "default", "acceptEdits", "bypass"] as const) assert.notEqual(line(mode, command, dir, home), "allow", `${mode}: ${command}`);
			assert.equal(line("bypass", command, dir, home), "ask", command);
		}
		// A directory that is known stays known.
		assert.equal(line("bypass", "cd deploy && cat notes.txt", dir, home), "allow");
	});

	it("takes the plain files of a process for what they are, and two dots after /proc/self for the way back to /proc", () => {
		const { dir, home } = project();
		for (const file of ["/proc/self/status", "/proc/self/net/dev", "/proc/self/attr/current", "/proc/self/mounts", "/proc/thread-self/stat", "/proc/self/task/1/status", "/proc/self/fd/3", "/proc/self/map_files"]) {
			assert.equal(leftToItsOpener(file), undefined, file);
			assert.equal(line("bypass", `cat ${file}`, dir, home), "allow", file);
		}
		for (const below of ["/proc/self/fd/3/x", "/proc/self/map_files/400000-401000/x", "/proc/self/task/1/cwd", "/proc/self/task/1/root/etc", "/proc/self/task/1/fd/3/x"]) assert.equal(leftToItsOpener(below), "descriptor", below);
		// `/proc/self/..` is /proc: the path behind it is the one it writes, and a rule that hides the file still does.
		for (const written of ["/proc/self/../self/cwd/deploy/secrets/token.txt", "/proc/thread-self/../self/cwd/deploy/secrets/token.txt", "/proc/self/./../self/cwd/deploy/secrets/token.txt"]) {
			for (const mode of ["plan", "default", "acceptEdits", "bypass"] as const) assert.equal(line(mode, `cat ${written}`, dir, home), "deny", `${mode}: ${written}`);
		}
		assert.equal(physicalPath("/proc/self/../cpuinfo"), "/proc/cpuinfo");
	});

	it("leaves the rest of /proc what it is for every process: a plain file, the entry of a process by its number", () => {
		assert.equal(physicalPath("/proc/cpuinfo"), "/proc/cpuinfo");
		assert.equal(physicalPath("/proc/sys/kernel/ostype"), "/proc/sys/kernel/ostype");
		assert.equal(physicalPath(`/proc/${process.pid}/cwd/x`), path.join(realpathSync(process.cwd()), "x"));
		assert.equal(physicalPath("/dev/null"), "/dev/null");
	});
});

describe("a path of pi's own file tools that goes through /proc", () => {
	it("is the file the pi process itself reaches: a rule that hides it still does, where nothing is asked", () => {
		const { dir, home } = project();
		withProcessIn(dir, () => {
			assert.equal(locate("/proc/self/cwd/deploy/secrets/token.txt").physical, path.join(dir, "deploy", "secrets", "token.txt"));
			for (const tool of ["read", "grep", "ls", "find"]) assert.equal(action("bypass", { toolName: tool, input: { path: "/proc/self/cwd/deploy/secrets/token.txt" } }, dir, home), "deny", tool);
			assert.equal(action("bypass", { toolName: "read", input: { path: "through/deploy/secrets/token.txt" } }, dir, home), "deny");
			assert.equal(action("plan", { toolName: "read", input: { path: "/proc/self/cwd/README.md" } }, dir, home), "allow");
		});
	});
});

describe("a relative word that is long, and a link the line makes", () => {
	it("is followed as the kernel follows it: padded up to what the kernel takes, a word through a link is still the file the link leads to", () => {
		const { dir, home } = project();
		symlinkSync("deploy/secrets", path.join(dir, "k"));
		// The word alone is under the kernel's 4096 bytes; joined to the directory of the line it is over them.
		const padded = `${"./".repeat(2040)}k/token.txt`;
		assert.ok(Buffer.byteLength(padded) < 4096 && Buffer.byteLength(path.join(dir, padded)) + 2 * 2040 > 4096);
		assert.equal(line("bypass", "cat k/token.txt", dir, home), "deny");
		for (const mode of ["plan", "default", "acceptEdits", "bypass"] as const) assert.equal(line(mode, `cat ${padded}`, dir, home), "deny", mode);
	});

	it("refuses a link the line makes to a folder above the files of a rule, as it refuses to move that folder: the files would be read under another name", () => {
		const { dir, home } = project();
		for (const command of ["ln -s ~ h && cat h/.ssh/id_rsa", "ln -s ~ h", `ln -s ${home} h; cat h/.ssh/id_rsa`, "ln -s deploy d && cat d/secrets/token.txt", "ln -sf deploy d", "ln -s -t . ../project/deploy", "mkdir l && ln -s ../deploy l/d"]) {
			for (const mode of ["plan", "default", "acceptEdits", "bypass"] as const) assert.equal(line(mode, command, dir, home), "deny", `${mode}: ${command}`);
		}
		// A link to a folder no rule lies below, and to a file, is a link like another.
		mkdirSync(path.join(dir, "src"));
		for (const command of ["ln -s src s", "ln -s deploy/notes.txt n", "ln -s ../project/src s2"]) assert.equal(line("bypass", command, dir, home), "allow", command);
	});
});


it("stops physical resolution at a missing component while keeping the lexical suffix", () => {
	const { dir } = project();
	symlinkSync("deploy", path.join(dir, "alias"));
	// Existing links are followed, including before a missing leaf.
	assert.equal(physicalPath(`${dir}/alias/absent/child`), `${dir}/deploy/absent/child`);
	// Once a component is missing, a later link in the lexical suffix must not be followed.
	assert.equal(physicalPath(`${dir}/absent/../alias/notes.txt`), `${dir}/alias/notes.txt`);
	assert.equal(physicalPath(`${dir}/absent/../alias/../README.md`), `${dir}/README.md`);
});
