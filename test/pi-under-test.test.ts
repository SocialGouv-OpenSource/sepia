/**
 * The pi of this repository and the pi the tests start: `bin/pi` held to the version
 * package.json pins and to how it starts pi, the one definition of the pi under test, what
 * devbox gives for the names `pi`, `rg` and `fd`, and the sources and the tasks read for a pi
 * started any other way.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { searchProgram } from "./fixtures/pi-package.ts";
import { PACKAGE_ROOT, packageRunBy, PINNED_PI_OUT_OF_REACH, piStart, piUnderTest, REPO_ROOT, shellLine, STORE_PACKAGE } from "./pi-under-test.ts";

/** The launcher of this repository, found by this file itself: the definition hands it to no one. */
const REPO_PI = path.join(realpathSync(new URL("..", import.meta.url).pathname), "bin", "pi");
/** `bin/pi`, from the root of a repository. */
const LAUNCHER = path.relative(REPO_ROOT, REPO_PI);
/** Where npm puts the package of pi under a root. */
const PI_PACKAGE = path.join("node_modules", "@earendil-works", "pi-coding-agent");
/** The program the manifest of the pinned pi names for `pi`. */
const PINNED_ENTRY = (JSON.parse(readFileSync(path.join(REPO_ROOT, PI_PACKAGE, "package.json"), "utf8")) as { bin: Record<string, string> }).bin[path.basename(REPO_PI)];

/** What the entry of a repository made for a test saw of its start. */
interface Seen {
	entry: string;
	script: string;
	args: string[];
	cwd: string;
	envUnchanged: boolean;
	pid: number;
}

// Compare the synthetic environment in the child. Even a failed probe must never echo its environment.
const probeEnv = (base: string) => ({ PATH: path.dirname(process.execPath), root: "kept", entry: "kept", PI_CODING_AGENT_DIR: path.join(base, "an agent directory"), VALUE: "a b\n* $HOME" });
const saysWhatItSaw = (base: string) => `
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
const envUnchanged = isDeepStrictEqual({ ...process.env }, ${JSON.stringify(probeEnv(base))});
process.stdout.write(JSON.stringify({ entry: fileURLToPath(import.meta.url), script: process.argv[1], args: process.argv.slice(2), cwd: process.cwd(), envUnchanged, pid: process.pid }));
`;

interface Made {
	base: string;
	root: string;
	pi: string;
	manifest: string;
	entry: string;
	elsewhere: string;
}

/**
 * A repository made for a test under a folder of its own: a copy of `bin/pi`, and in the place
 * of pi's package a manifest that names, for `pi`, a script that says what it was started
 * with. The script lies elsewhere than the entry of the pinned pi, where another one stands
 * for a file an older install left. `kind` is how the package.json of the repository has node
 * read the launcher; without it nothing around the launcher says. With `installed` false there
 * is no package of pi at all.
 */
function repository(name: string, options: { bin?: unknown; kind?: "module" | "commonjs"; installed?: boolean } = {}): Made {
	const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-launcher-")));
	const root = path.join(base, name);
	const manifest = path.join(root, PI_PACKAGE, "package.json");
	const entry = path.join(root, PI_PACKAGE, "main", "pi.js");
	const left = path.join(root, PI_PACKAGE, PINNED_ENTRY);
	const pi = path.join(root, LAUNCHER);
	const elsewhere = path.join(base, "elsewhere");
	for (const folder of [path.dirname(pi), elsewhere]) mkdirSync(folder, { recursive: true });
	copyFileSync(REPO_PI, pi);
	writeFileSync(path.join(root, "bin/session-patch.mjs"), "export function installSessionStorage() {}\n");
	if (options.kind !== undefined) writeFileSync(path.join(root, "package.json"), JSON.stringify({ type: options.kind }));
	if (options.installed === false) return { base, root, pi, manifest, entry, elsewhere };
	for (const folder of [path.dirname(entry), path.dirname(left)]) mkdirSync(folder, { recursive: true });
	writeFileSync(manifest, JSON.stringify({ type: "module", bin: options.bin === undefined ? { [path.basename(REPO_PI)]: "main/pi.js" } : options.bin }));
	writeFileSync(entry, saysWhatItSaw(base));
	writeFileSync(left, 'process.stdout.write("a file an older install left");\n');
	return { base, root, pi, manifest, entry, elsewhere };
}

interface Started {
	status: number | null;
	pid: number;
	stdout: string;
	stderr: string;
	seen: Seen | undefined;
}

function start(program: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }): Started {
	const run = spawnSync(program, args, { cwd: options.cwd, env: options.env ?? { PATH: process.env.PATH }, encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL" });
	let seen: Seen | undefined;
	try {
		seen = JSON.parse(run.stdout) as Seen;
	} catch {
		// What was printed is no start of the entry: the test reads it as it is.
		seen = undefined;
	}
	return { status: run.status, pid: run.pid, stdout: run.stdout, stderr: `${run.stderr}${run.error ? String(run.error) : ""}`, seen };
}

/** The entry a start reached, or what the start said instead. */
function reached(run: Started): string {
	return run.status === 0 && run.seen ? run.seen.entry : `status ${run.status}: ${run.stdout}${run.stderr}`;
}

/** A name with a blank and a line break in it, as a folder may have. */
const HOSTILE_NAME = "re po\nsitory";

/** What the launcher says when a file it looks for is not there, for a root. */
const setUp = (root: string): string => `If ${JSON.stringify(root)} is the sepia repository, run \`task setup\` in it`;

describe("bin/pi, the pi of this repository,", () => {
	it("answers the version of pi that package.json pins, and so does the pi under test", () => {
		const pinned = (JSON.parse(readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")) as { devDependencies: Record<string, string> }).devDependencies["@earendil-works/pi-coding-agent"];
		assert.match(pinned, /^\d+\.\d+\.\d+$/, "package.json pins pi at one version");
		// An agent directory and a folder of the test's own: nothing of the user's is read.
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-version-"));
		const env = { ...process.env, PI_OFFLINE: "1", PI_CODING_AGENT_DIR: place };
		const underTest = piStart(["--version"]);
		// Under the gate of the standalone binary bin/pi starts the decoy: there the pi under test alone answers, and `task check` holds bin/pi.
		const starts: (readonly [string, readonly string[]])[] = [[underTest.program, underTest.args]];
		if (!PINNED_PI_OUT_OF_REACH && underTest.program !== REPO_PI) starts.unshift([REPO_PI, ["--version"]]);
		for (const [program, args] of starts) {
			const run = spawnSync(program, args, { cwd: place, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000, killSignal: "SIGKILL" });
			assert.equal(`${run.status}: ${run.stdout.trim()}${run.stderr}`, `0: ${pinned}`, `${program} --version`);
		}
	});

	it("runs the program the manifest of pi names for pi, as an entry of a list or alone, and not a file left where the pinned pi keeps its own", () => {
		assert.notEqual(PINNED_ENTRY, "main/pi.js");
		const listed = repository("plain");
		assert.equal(reached(start(listed.pi, [], { cwd: listed.elsewhere })), listed.entry);
		const alone = repository("plain", { bin: "./main/pi.js" });
		assert.equal(reached(start(alone.pi, [], { cwd: alone.elsewhere })), alone.entry);
	});

	it("runs pi in its own process, whose script stays the launcher: a subagent, started as node on that script, comes through the launcher again", () => {
		const made = repository("plain");
		const run = start(made.pi, ["one"], { cwd: made.elsewhere });
		assert.equal(reached(run), made.entry);
		assert.equal(run.seen?.pid, run.pid, "pi runs in a process the launcher started");
		assert.equal(run.seen?.script, made.pi);
		// What extensions/subagents/runner.ts starts: the runtime of the process on its script.
		const again = start(process.execPath, [run.seen?.script as string, "--mode", "rpc"], { cwd: made.elsewhere });
		assert.equal(reached(again), made.entry);
		assert.deepEqual([again.seen?.script, again.seen?.args], [made.pi, ["--mode", "rpc"]]);
	});

	it("hands pi its arguments unchanged: what looks like an option of node, a blank, a line break, a pattern, a substitution, an empty word", () => {
		const made = repository("plain");
		writeFileSync(path.join(made.elsewhere, "a file a pattern would name"), "");
		for (const args of [
			["--version"],
			["--eval", "process.exit(3)", "-e", "-p", "--", "-c", "-", "--inspect"],
			["", "a b", "  two  blanks ", "line\nbreak", "tab\there"],
			["*", "?", "[a-z]*", "~", "$HOME", "$(touch planted)", "`touch planted`", "'", '"', "\\", "a;b", "a|b", "a&b", "!x", "#x"],
			[],
		]) {
			const run = start(made.pi, args, { cwd: made.elsewhere });
			assert.deepEqual(run.seen?.args, args, `${JSON.stringify(args)}: status ${run.status} ${run.stderr}`);
		}
		assert.deepEqual(readdirSync(made.elsewhere), ["a file a pattern would name"]);
	});

	it("hands pi the environment and the working directory it was started with: it sets nothing and goes nowhere", () => {
		const made = repository("plain");
		const run = start(made.pi, [], { cwd: made.elsewhere, env: probeEnv(made.base) });
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.seen?.envUnchanged, true);
		assert.equal(run.seen?.cwd, made.elsewhere);
	});

	it("finds its repository in a folder whose name holds a blank and a line break", () => {
		const made = repository(HOSTILE_NAME);
		const run = start(made.pi, ["a b"], { cwd: made.elsewhere });
		assert.equal(reached(run), made.entry);
		assert.deepEqual(run.seen?.args, ["a b"]);
	});

	it("finds its repository through symbolic links: written from the folder of the link, written from the root, a chain, a name that ends with a line break, a link in the place of its directory", () => {
		const made = repository(HOSTILE_NAME);
		// Deeper than the folder pi is started in: the same text read from there leads nowhere.
		const relative = path.join(made.base, "links", "deeper", "relative");
		mkdirSync(path.dirname(relative), { recursive: true });
		symlinkSync(path.relative(path.dirname(relative), made.pi), relative);
		const absolute = path.join(made.base, "absolute");
		symlinkSync(made.pi, absolute);
		const second = path.join(made.base, "second\n");
		symlinkSync(path.basename(absolute), second);
		const first = path.join(made.base, "first");
		symlinkSync(path.basename(second), first);
		const tools = path.join(made.base, "tools");
		symlinkSync(path.dirname(made.pi), tools);
		for (const link of [relative, absolute, first, path.join(tools, path.basename(made.pi))]) {
			const run = start(link, [], { cwd: made.elsewhere });
			assert.equal(reached(run), made.entry, link);
			// The script of the process is the link: a subagent comes through it again.
			assert.equal(run.seen?.script, link);
			assert.equal(reached(start(process.execPath, [link], { cwd: made.elsewhere })), made.entry, `node on ${link}`);
		}
	});

	it("finds its repository when it is started by a relative path, and by its name through the PATH", () => {
		const made = repository("plain");
		assert.equal(reached(start(LAUNCHER, [], { cwd: made.root })), made.entry);
		assert.equal(reached(start(`./${path.basename(made.pi)}`, [], { cwd: path.dirname(made.pi) })), made.entry);
		const byName = start(path.basename(made.pi), [], { cwd: made.elsewhere, env: { PATH: `${path.dirname(made.pi)}${path.delimiter}${process.env.PATH}` } });
		assert.equal(reached(byName), made.entry);
	});

	it("runs whether node reads it as an ES module or as a CommonJS one, by the package.json around it or by none", () => {
		for (const kind of ["module", "commonjs", undefined] as const) {
			const made = repository("plain", { kind });
			assert.equal(reached(start(made.pi, [], { cwd: made.elsewhere })), made.entry, String(kind));
			assert.equal(reached(start(process.execPath, [made.pi], { cwd: made.elsewhere })), made.entry, `node on it, ${kind}`);
		}
	});

	it("stops a shell that is handed it as a script at its first line of code: no word of it is run", () => {
		const made = repository("plain");
		// Messages in one language, whatever the machine speaks.
		const env = { PATH: process.env.PATH, LC_ALL: "C", LANG: "C" };
		for (const shell of ["sh", "bash"]) {
			// By its name alone, as a shell finds it on the PATH, and by its path.
			for (const [name, cwd] of [[path.basename(made.pi), path.dirname(made.pi)], [made.pi, made.elsewhere]]) {
				const run = start(shell, [name, "--version"], { cwd, env });
				assert.equal(`${run.status}: ${run.stdout}`, "2: ", `${shell} ${name}: ${run.stderr}`);
				assert.match(run.stderr.split("\n")[0], /:(?: line)? 2: .*syntax error/i, `${shell} ${name}`);
			}
		}
	});

	it("says in one line what it looked for and to run `task setup`, and ends with 127, when no pi is installed beside it: in its repository, and beside a hard link of it", () => {
		const expected = (root: string): string =>
			`pi: no pi is installed beside this launcher: ${JSON.stringify(path.join(root, PI_PACKAGE, "package.json"))} cannot be read (ENOENT). ${setUp(root)}. A copy or a hard link of the launcher looks for pi where it lies: link to it with \`ln -s\`.\n`;
		const made = repository(HOSTILE_NAME, { installed: false });
		const run = start(made.pi, ["--version"], { cwd: made.elsewhere });
		assert.deepEqual([run.status, run.stdout, run.stderr], [127, "", expected(made.root)]);
		assert.equal(run.stderr.split("\n").length, 2, "one line, whatever the path holds");
		// A hard link of the launcher of a repository where pi is installed, in another folder:
		// a file of that folder, which looks for a pi there.
		const full = repository("plain");
		const other = path.join(full.base, "other", LAUNCHER);
		mkdirSync(path.dirname(other), { recursive: true });
		linkSync(full.pi, other);
		const beside = start(other, ["--version"], { cwd: full.elsewhere });
		assert.deepEqual([beside.status, beside.stdout, beside.stderr], [127, "", expected(path.join(full.base, "other"))]);
	});

	it("says what the manifest lacks, or which program it names is not there, and ends with 127", () => {
		for (const bin of [{ other: "main/pi.js" }, undefined, 7, ""]) {
			const made = repository("plain", { bin: bin === undefined ? null : bin });
			const run = start(made.pi, [], { cwd: made.elsewhere });
			assert.deepEqual([run.status, run.stdout, run.stderr], [127, "", `pi: ${JSON.stringify(made.manifest)} names no program for pi. ${setUp(made.root)}.\n`], JSON.stringify(bin));
		}
		const unreadable = repository("plain");
		writeFileSync(unreadable.manifest, '{"bin":');
		const invalid = start(unreadable.pi, [], { cwd: unreadable.elsewhere });
		assert.deepEqual(
			[invalid.status, invalid.stderr],
			[127, `pi: ${JSON.stringify(unreadable.manifest)} names no program for pi. ${setUp(unreadable.root)}.\n`],
		);
		for (const [named, reason] of [["gone/pi.js", "ENOENT"], ["main", "no file"]]) {
			const made = repository("plain", { bin: { [path.basename(REPO_PI)]: named } });
			const run = start(made.pi, [], { cwd: made.elsewhere });
			const entry = path.join(made.root, PI_PACKAGE, named);
			assert.deepEqual([run.status, run.stdout, run.stderr], [127, "", `pi: ${JSON.stringify(entry)}, the program ${JSON.stringify(made.manifest)} names for pi, cannot be run (${reason}). ${setUp(made.root)}.\n`], named);
		}
	});

	it("runs a file of pi's package and no other, and reads a file for its manifest and nothing else: a program named outside the package, a pipe in the place of the manifest, end with 127", () => {
		// Each name leads to a script that would say it ran: in the repository, above it, by an absolute path.
		for (const named of ["../../../outside.mjs", "../../../../above.mjs", (made: Made) => path.join(made.elsewhere, "absolute.mjs")]) {
			const made = repository("plain");
			const name = typeof named === "string" ? named : named(made);
			writeFileSync(made.manifest, JSON.stringify({ type: "module", bin: { [path.basename(REPO_PI)]: name } }));
			writeFileSync(path.resolve(path.dirname(made.manifest), name), 'process.stdout.write("a file outside the package ran");\n');
			const run = start(made.pi, [], { cwd: made.elsewhere });
			assert.deepEqual([run.status, run.stdout, run.stderr], [127, "", `pi: ${JSON.stringify(made.manifest)} names for pi ${JSON.stringify(name)}, which is no file of pi's package. ${setUp(made.root)}.\n`], name);
		}
		// A name outside the package that is a link back to its program: a file of the package is named from inside it.
		const back = repository("plain", { bin: { [path.basename(REPO_PI)]: "../back.js" } });
		symlinkSync(back.entry, path.resolve(path.dirname(back.manifest), "../back.js"));
		const led = start(back.pi, [], { cwd: back.elsewhere });
		assert.deepEqual([led.status, led.stdout, led.stderr], [127, "", `pi: ${JSON.stringify(back.manifest)} names for pi "../back.js", which is no file of pi's package. ${setUp(back.root)}.\n`]);
		const piped = repository("plain");
		unlinkSync(piped.manifest);
		assert.equal(spawnSync("mkfifo", [piped.manifest]).status, 0);
		const run = start(piped.pi, [], { cwd: piped.elsewhere });
		assert.deepEqual([run.status, run.stdout, run.stderr], [127, "", `pi: ${JSON.stringify(piped.manifest)} is no file. ${setUp(piped.root)}.\n`]);
	});

	it("runs no file the kernel reaches outside pi's package: a link of the package that leads to a file outside it, a folder of the package that is a link out of it, end with 127", () => {
		const says = 'process.stdout.write("a file outside the package ran");\n';
		// The manifest names a link of the package, which leads to a script elsewhere.
		const linked = repository("plain", { bin: { [path.basename(REPO_PI)]: "main/link.js" } });
		writeFileSync(path.join(linked.elsewhere, "outside.mjs"), says);
		symlinkSync(path.join(linked.elsewhere, "outside.mjs"), path.join(path.dirname(linked.entry), "link.js"));
		// The manifest names a script through a folder of the package that is a link to a folder elsewhere.
		const through = repository("plain", { bin: { [path.basename(REPO_PI)]: "out/outside.mjs" } });
		writeFileSync(path.join(through.elsewhere, "outside.mjs"), says);
		symlinkSync(through.elsewhere, path.join(path.dirname(through.manifest), "out"));
		for (const [made, named] of [[linked, "main/link.js"], [through, "out/outside.mjs"]] as const) {
			const run = start(made.pi, [], { cwd: made.elsewhere });
			const outside = path.join(made.elsewhere, "outside.mjs");
			assert.deepEqual([run.status, run.stdout, run.stderr], [127, "", `pi: ${JSON.stringify(made.manifest)} names for pi ${JSON.stringify(named)}, which leads out of pi's package, to ${JSON.stringify(outside)}. ${setUp(made.root)}.\n`], named);
		}
	});

	it("runs pi where the package of pi, or the node_modules that holds it, is a link: the package is the folder the kernel reaches, as its files are", () => {
		for (const moved of [PI_PACKAGE, PI_PACKAGE.split(path.sep)[0]]) {
			const made = repository("plain");
			const kept = path.join(made.base, "kept elsewhere");
			renameSync(path.join(made.root, moved), kept);
			symlinkSync(kept, path.join(made.root, moved));
			const run = start(made.pi, [], { cwd: made.elsewhere });
			assert.equal(reached(run), path.join(kept, path.relative(path.join(made.root, moved), made.entry)), moved);
		}
	});

	it("reads no more of the manifest than a bound that no manifest of pi comes near, and ends with 127 past it: a manifest that leads to /proc/self/pagemap, one of two megabytes", () => {
		/** The memory the launcher is given, in kilobytes: a read without a bound ends there, and not in the machine's memory. */
		const CAP_KB = 4 << 20;
		const pagemap = repository("plain");
		unlinkSync(pagemap.manifest);
		symlinkSync("/proc/self/pagemap", pagemap.manifest);
		// A manifest that names the program of pi as any other, then two megabytes of a key pi does not read.
		const large = repository("plain");
		writeFileSync(large.manifest, JSON.stringify({ type: "module", bin: { [path.basename(REPO_PI)]: "main/pi.js" }, padding: "x".repeat(2 << 20) }));
		for (const made of [pagemap, large]) {
			const started = Date.now();
			const run = start("sh", ["-c", `ulimit -v ${CAP_KB} && exec "$@"`, "sh", process.execPath, made.pi], { cwd: made.elsewhere });
			assert.deepEqual([run.status, run.stdout, run.stderr], [127, "", `pi: ${JSON.stringify(made.manifest)} holds more than 1048576 bytes, which no manifest of pi does. ${setUp(made.root)}.\n`]);
			assert.ok(Date.now() - started < 10_000, `${made.manifest}: ${Date.now() - started} ms`);
		}
		// A manifest of the bound itself is read.
		const atTheBound = repository("plain");
		const text = JSON.stringify({ type: "module", bin: { [path.basename(REPO_PI)]: "main/pi.js" }, padding: "" });
		writeFileSync(atTheBound.manifest, text.replace('"padding":""', `"padding":"${"x".repeat((1 << 20) - Buffer.byteLength(text))}"`));
		assert.equal(readFileSync(atTheBound.manifest).length, 1 << 20);
		assert.equal(reached(start(atTheBound.pi, [], { cwd: atTheBound.elsewhere })), atTheBound.entry);
	});

	it("looks at the manifest once: it opens it without waiting, and what it checks and reads is what that one look opened", { skip: spawnSync("strace", ["-V"]).error ? "strace is not on the PATH" : false }, () => {
		const made = repository("plain");
		const trace = path.join(made.base, "trace.txt");
		// The calls of the launcher's own thread that name a file.
		const run = start("strace", ["-qq", "-s", "4096", "-e", "trace=%file", "-o", trace, process.execPath, made.pi], { cwd: made.elsewhere });
		assert.equal(reached(run), made.entry);
		const calls = readFileSync(trace, "utf8").split("\n");
		// Up to the first call that names the program of pi: node reads the manifest again by itself, as the package.json of a module it loads.
		const first = calls.findIndex((call) => call.includes(JSON.stringify(made.entry)));
		assert.ok(first > 0, `no call names the program of pi among ${calls.length}`);
		const looks = calls.slice(0, first).filter((call) => call.includes(JSON.stringify(made.manifest))).map((call) => call.replace(/\) = .*$/, ")"));
		assert.deepEqual(looks, [`openat(AT_FDCWD, ${JSON.stringify(made.manifest)}, O_RDONLY|O_NONBLOCK|O_CLOEXEC)`]);
	});
});

describe("the pi under test", () => {
	const place = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-named-")));
	/** A launcher a test names: a file that can be run. */
	const launcher = (name: string, mode = 0o755): string => {
		const file = path.join(place, name);
		writeFileSync(file, '#!/bin/sh\nprintf "%s\\n" "$@"\n');
		chmodSync(file, mode);
		return file;
	};

	it("is the pi of this repository, through bin/pi, when the environment names none", () => {
		assert.equal(piUnderTest({}), REPO_PI);
	});

	it("is the launcher SEPIA_PI_UNDER_TEST names", () => {
		const named = launcher("another launcher");
		assert.equal(piUnderTest({ SEPIA_PI_UNDER_TEST: named }), named);
	});

	it("is never a name the PATH would resolve: a launcher is named by an absolute path", () => {
		launcher("relative");
		for (const named of [path.basename(REPO_PI), "", LAUNCHER, "./relative", path.relative(process.cwd(), path.join(place, "relative"))]) {
			assert.throws(() => piUnderTest({ SEPIA_PI_UNDER_TEST: named }), /SEPIA_PI_UNDER_TEST is "[^"]*": the launcher of the pi under test is named by an absolute path/, JSON.stringify(named));
		}
	});

	it("is never the repository's own pi in the place of a launcher that is not there", () => {
		const missing = path.join(place, "no such launcher");
		assert.throws(() => piUnderTest({ SEPIA_PI_UNDER_TEST: missing }), /which cannot be reached \(ENOENT\): no pi is started in its place/);
	});

	it("is never a folder", () => {
		assert.throws(() => piUnderTest({ SEPIA_PI_UNDER_TEST: place }), /which is no file: no pi is started in its place/);
	});

	it("is never a file that may not be run", () => {
		const named = launcher("not a program", 0o644);
		assert.throws(() => piUnderTest({ SEPIA_PI_UNDER_TEST: named }), /which this user may not run: no pi is started in its place/);
	});

	it("is started whole by what the definition gives: the program, its arguments, and one line of a shell that starts the same", () => {
		const args = ["--mode", "rpc", "a b", "c'd"];
		const pi = piStart(args);
		assert.deepEqual([pi.program, pi.args], [piUnderTest(), args]);
		assert.equal(pi.line, shellLine([pi.program, ...args]));
	});

	it("is one line of a shell, whatever the path of its launcher holds", () => {
		const named = launcher("it's a 'launcher' $HOME *");
		const run = spawnSync("sh", ["-c", `${shellLine([named, "a b", "c'd"])} last`], { encoding: "utf8", cwd: place });
		assert.equal(`${run.status}: ${run.stdout}${run.stderr}`, "0: a b\nc'd\nlast\n");
	});
});

describe("the package the pi under test loads", () => {
	const place = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-package-")));
	/** A launcher of a test's own: a shell script that writes the words it is given to a file, then runs `body`. */
	const launcher = (name: string, body: string): { file: string; asked: string } => {
		const file = path.join(place, name);
		const asked = path.join(place, `${name}.asked`);
		writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${asked}'\n${body}`);
		chmodSync(file, 0o755);
		return { file, asked };
	};
	/** What a carrier answers to `self path`: the store under the data root of its environment, and on its error output whether it is extracted. */
	const ANSWERS_AS_A_CARRIER = `[ "$*" = "self path" ] || exit 9\nprintf '%s/sepia/store/%s\\n' "$XDG_DATA_HOME" 0123abc\necho extracted >&2\n`;

	it("is this checkout for a launcher that does not carry the package, which is not asked", () => {
		const { file, asked } = launcher("plain", ANSWERS_AS_A_CARRIER);
		assert.equal(packageRunBy(file, false, { XDG_DATA_HOME: "/data" }), PACKAGE_ROOT);
		assert.equal(existsSync(asked), false);
	});

	it("is the package folder of the store a launcher that carries the package names, for the data root of the environment it is started with", () => {
		const { file, asked } = launcher("carrier", ANSWERS_AS_A_CARRIER);
		for (const data of ["/data one", "/data two"]) {
			assert.equal(packageRunBy(file, true, { XDG_DATA_HOME: data }), `${data}/sepia/store/0123abc/pkg`);
		}
		assert.equal(readFileSync(asked, "utf8"), "self path\nself path\n");
	});

	it("is never taken from a launcher that fails or names no store of one absolute path, and never the checkout in its place", () => {
		const cases: [string, string][] = [
			[launcher("fails", `printf '%s\\n' /data/sepia/store/x\nexit 1\n`).file, "a launcher that fails"],
			[launcher("silent", "exit 0\n").file, "a launcher that names nothing"],
			[launcher("relative", `printf '%s\\n' data/sepia/store/x\n`).file, "a relative path"],
			[launcher("two", `printf '%s\\n' /data/sepia/store/x /data/sepia/store/y\n`).file, "two paths"],
			[path.join(place, "no such launcher"), "a launcher that is not there"],
		];
		for (const [file, what] of cases) {
			assert.throws(() => packageRunBy(file, true, { XDG_DATA_HOME: "/data" }), /self path ended with status (?:\d+|null) and named no store of one absolute path/, what);
		}
	});

	it("is under the folder of the store the carrier hands pi as its package", () => {
		const source = readFileSync(path.join(REPO_ROOT, "carrier", "environment.go"), "utf8");
		const named = /^func storePackage\(store string\) string\s*\{\s*return filepath\.Join\(store, "([^"]*)"\)\s*\}$/m.exec(source);
		assert.ok(named, "storePackage of carrier/environment.go is not read as it should be");
		assert.equal(STORE_PACKAGE, named[1]);
	});
});

describe("devbox", () => {
	const config = JSON.parse(readFileSync(path.join(REPO_ROOT, "devbox.json"), "utf8")) as { packages: string[]; env?: Record<string, string> };
	/** The two programs pi needs at run time, with the version devbox.json asks for. */
	const pinned = (program: string): string | undefined => config.packages.find((entry) => entry.startsWith(`${program}@`))?.slice(program.length + 1);

	it("puts the bin folder of the repository first on the PATH: devbox writes the folder of devbox.json for $PWD", () => {
		assert.equal(config.env?.PATH, `$PWD/${path.dirname(LAUNCHER)}:$PATH`);
	});

	it("pins ripgrep and fd at one version each, and its lock holds them", () => {
		const lock = JSON.parse(readFileSync(path.join(REPO_ROOT, "devbox.lock"), "utf8")) as { packages: Record<string, { version?: string }> };
		for (const program of ["ripgrep", "fd"]) {
			const version = pinned(program);
			assert.match(version ?? "", /^\d+\.\d+\.\d+$/, `${program} in devbox.json`);
			assert.equal(lock.packages[`${program}@${version}`]?.version, version, `${program} in devbox.lock`);
		}
	});

	// What devbox makes of its configuration shows only inside it, for this very checkout.
	const inside = process.env.DEVBOX_PROJECT_ROOT !== undefined && realpathSync(process.env.DEVBOX_PROJECT_ROOT) === REPO_ROOT;
	it("gives the pi of this repository for the name alone, and its own ripgrep and fd at the versions pinned, which are the ones pi's grep and find start", { skip: inside ? false : "not started by devbox in this checkout" }, () => {
		// A run of the tests puts a decoy for the name in front (scripts/scratch.mjs): what devbox gives is behind it.
		const behindTheDecoy = (process.env.PATH ?? "").split(path.delimiter).filter((entry) => entry !== process.env.SEPIA_BARE_PI_DECOY).join(path.delimiter);
		const found = (program: string): string => spawnSync("sh", ["-c", 'command -v "$1"', "sh", program], { encoding: "utf8", env: { ...process.env, PATH: behindTheDecoy } }).stdout.trim();
		assert.equal(found(path.basename(REPO_PI)), REPO_PI);
		for (const [program, name] of [["rg", "ripgrep"], ["fd", "fd"]] as const) {
			assert.ok(found(program).startsWith(path.join(REPO_ROOT, ".devbox") + path.sep), `${program} is ${found(program)}`);
			assert.equal(spawnSync(program, ["--version"], { encoding: "utf8" }).stdout.split("\n")[0], `${name} ${pinned(name)}`);
			// pi's own lookup, in this process: the name alone, which the PATH resolves.
			assert.equal(searchProgram(program), program);
		}
	});

	it("has pi's grep and find start the programs of the PATH whatever the agent directory of the environment holds: what runs them loads pi once an agent directory of its own is named", () => {
		// An agent directory that holds programs of these names, as one where pi installed its own.
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-agent-with-programs-"));
		mkdirSync(path.join(agentDir, "bin"));
		for (const program of ["rg", "fd"]) {
			writeFileSync(path.join(agentDir, "bin", program), "#!/bin/sh\nexit 1\n");
			chmodSync(path.join(agentDir, "bin", program), 0o755);
		}
		// A run of the tests inside this one is a run of its own, not a file of this one.
		const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, NODE_TEST_CONTEXT: undefined };
		const programs = '{"rg":"rg","fd":"fd"}';
		for (const loaded of ["test/fixtures/pi-package.ts", "test/guarantee/tools/harness.ts"]) {
			const run = spawnSync(process.execPath, [path.join(REPO_ROOT, "test", "fixtures", "search-programs.ts"), path.join(REPO_ROOT, loaded)], { encoding: "utf8", env, timeout: 60_000, killSignal: "SIGKILL" });
			assert.equal(`${run.status}: ${run.stdout.trim()}`, `0: ${programs}`, `${loaded}: ${run.stderr}`);
		}
		// The file of tests that runs pi's grep and find says the same of itself.
		const itself = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "--test-name-pattern=are the ripgrep and the fd of the PATH", path.join(REPO_ROOT, "test", "grep-tool.test.ts")], { encoding: "utf8", env, timeout: 60_000, killSignal: "SIGKILL" });
		assert.equal(itself.status, 0, itself.stdout + itself.stderr);
		assert.match(itself.stdout, /^# pass 1$/m, itself.stdout);
	});
});

/** The sources of the tests and of the scripts, but the text of the defects the mutation runner plants. */
function sources(): string[] {
	const planted = ["test/mutations.mjs", "test/mutations-review.mjs", "test/mutations-gui.mjs"];
	return ["scripts", "test"]
		.flatMap((folder) => (readdirSync(path.join(REPO_ROOT, folder), { recursive: true }) as string[]).filter((name) => /\.(?:ts|mjs|mts)$/.test(name)).map((name) => path.join(folder, name)))
		.filter((file) => !planted.includes(file) && !/^test\/mutations-gui-[a-z0-9]+\.mjs$/.test(file))
		.sort();
}

/** The code of a source: without the lines that are comments, and without what follows `//` at the end of a line. */
function code(file: string): string {
	return readFileSync(path.join(REPO_ROOT, file), "utf8")
		.split("\n")
		.map((line) => (/^\s*(?:\/\/|\/\*|\*)/.test(line) ? "" : line.replace(/\s\/\/\s.*$/, "")))
		.join("\n");
}

/**
 * An early warning, by reading: it sees a text that is `pi` or a path to a file of that name,
 * and such a text handed to a function of node:child_process on the line of the call. It does
 * not see a pi named in the middle of a line of a shell, a call written over several lines, a
 * path put together from parts, npx, the runner's own default, a function imported under
 * another name, or a shell script. What holds that no test and no script starts a bare pi is
 * the run itself: scripts/scratch.mjs puts a decoy for the name first on the PATH of every run
 * and fails the run in which it was started (test/scratch.test.ts). The pinned pi started by a
 * path of its own (node on its entry, the link npm makes, npx) is seen by neither.
 */
describe("a pi that a test or a script starts, as far as reading the sources shows,", () => {
	it("is named in one place: every other text that names pi, alone or at the end of a path, is counted, and none is a program to start", () => {
		const names = /(["'`])(?:(?:(?!\1)\S)*\/)?pi\1/g;
		const found = Object.fromEntries(sources().map((file) => [file, [...code(file).matchAll(names)].length] as const).filter(([, count]) => count > 0));
		assert.ok(sources().length >= 60, `${sources().length} sources: the sources are not read as they should be`);
		// One more in a file that has some is looked at as one in a file that had none: a pi is
		// started through test/pi-under-test.ts, by what `piStart` gives.
		assert.deepEqual(found, {
			// A path of the payload tree: the launcher of this package under `pkg`, copied as it
			// ships, never started by the builder.
			"scripts/payload.mjs": 1,
			// Destination of the synthetic native capsule worker, copied rather than launched here.
			"test/fixtures/task-workspace-build.mjs": 1,
			// The decoy of a run: the name it stands for, and what it says of itself.
			"scripts/scratch.mjs": 2,
			// A name and words handed to the analysis of a shell line.
			"test/bash-analysis.test.ts": 2,
			// The launcher of a package as a payload carries it: files of the fixture trees, made
			// and read, never started.
			"test/payload.test.ts": 2,
			"test/unasked-lines.test.ts": 6,
			// The facts of a process handed to `piInvocation` and `runsAsPi`, and what they answer.
			"test/dialogs-and-state.test.ts": 4,
			"test/embedding.test.ts": 9,
			// The title a pi gives its process, given to this one for the time of a test.
			"test/shipped-defaults.test.ts": 1,
			// A relative launcher is rejected before the GUI starts any process.
			"test/gui-protocol.test.ts": 1,
			// The launcher of this repository, copied to a checkout where pi is not installed.
			"test/e2e/egress.e2e.ts": 1,
			// The title a pi gives its process; a program of that name in the project of a session, and the decoy of the run, named and never started.
			"test/e2e/pi-under-test.e2e.ts": 5,
			// Expected argv of the sealed capsule entry, observed by its in-capsule census.
			"test/e2e/runtime-session.e2e.ts": 1,
			// The launcher of this repository as a file a session is asked before it changes: named and copied, never started.
			"test/e2e/started-programs.e2e.ts": 1,
			"test/started-programs.test.ts": 1,
			// The launcher of this checkout and the link npm makes in a checkout of the test's own, each started where its pi is the decoy.
			"test/standalone-gate.test.ts": 2,
			// The launcher of a store hands over to bin/pi beside it, copied into a store of the test's own, and taken away from one, which the launcher is seen to name.
			"test/pi-store.test.ts": 3,
			// The name of a tmux session.
			"test/e2e/terminal.ts": 4,
			// A command line put in the place of this process's own.
			"test/named-code.test.ts": 2,
			// The definition: `bin/pi` of this repository; what this file holds it to, and the
			// lines its reading of the tasks is seen to refuse.
			"test/pi-under-test.ts": 1,
			// A mutation target and an intentionally refused bootstrap path, never executed.
			"test/mutations-session-durability.mjs": 1,
			// Mutation data for the RPC transport: its direct launcher must fail the runtime census.
			"test/mutations-provider-faults.mjs": 1,
			"test/session-durability.test.ts": 1,
			"test/pi-under-test.test.ts": 4,
			// A program of that name put on a PATH, for the decoy of a run to stand in front of; the files of the decoy, listed.
			"test/scratch.test.ts": 3,
			// A decoy of that name put on the PATH of the GUI, to see a thread start no pi by its name.
			"test/e2e/gui-standalone.e2e.ts": 1,
		});
	});

	it("is never handed to a function that starts a program by a text of its own: not as the program, not at the start of a line of a shell", () => {
		const starts = /(?<![.\w])(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\s*\(/;
		// A text that is pi, a path to a file of that name, or a line of a shell whose command is pi.
		const namesPi = /(["'`])(?:(?:exec\s+)?pi(?:\s(?:(?!\1).)*)?|(?:(?!\1)\S)*\/pi)\1/;
		// The module of these functions reached as a whole, by a default, by `require` or by a call of `import`.
		const asAWhole = /(?:import\s+(?:\*\s+as\s+\w+|\w+)[^;{]*from|require\s*\(|import\s*\()\s*["']node:child_process["']|["']child_process["']/;
		const calls: string[] = [];
		const given: string[] = [];
		const otherwise: string[] = [];
		for (const file of sources()) {
			const text = code(file);
			// A function that is not imported by its name is one this does not see called.
			if (asAWhole.test(text)) otherwise.push(file);
			for (const line of text.split("\n")) {
				const at = line.search(starts);
				if (at < 0) continue;
				calls.push(file);
				if (namesPi.test(line.slice(at))) given.push(`${file}: ${line.trim().slice(0, 200)}`);
			}
		}
		assert.ok(calls.length >= 50, `${calls.length} lines that start a program were found: the sources are not read as they should be`);
		assert.deepEqual(otherwise, [], "these reach the functions that start a program otherwise than by an import of their names: import them by name");
		assert.deepEqual(given, [], "these start a pi of their own: start the one test/pi-under-test.ts gives");
	});

	it("is hidden behind no folder a test puts on the PATH of a session: every end-to-end source that gives a sandbox a PATH makes it with the function that keeps the decoy of the run in front", () => {
		const giving = sources()
			.filter((file) => file.startsWith(path.join("test", "e2e") + path.sep))
			.flatMap((file) => code(file).split("\n").filter((line) => /\benv\.PATH\s*=(?!=)/.test(line)).map((line) => `${file}: ${line.trim()}`));
		assert.ok(giving.length >= 1, "no end-to-end source gives a sandbox a PATH: the sources are not read as they should be");
		assert.deepEqual(giving.filter((line) => !/\benv\.PATH = pathBehindTheDecoy\(/.test(line)), []);
	});

	it("is the launcher the environment names for this file alone: no other source asks the definition for a launcher by an environment of its own", () => {
		const asking = sources().filter((file) => /\bpiUnderTest\b/.test(code(file)));
		assert.deepEqual(asking, ["test/pi-under-test.test.ts", "test/pi-under-test.ts"]);
	});
});

describe("the tasks", () => {
	const taskfile = readFileSync(path.join(REPO_ROOT, "Taskfile.yml"), "utf8");
	/** The launcher of the repository as the tasks name it: one word of a shell, whatever the path of the checkout holds. */
	const DEFINITION = `  PI: '{{shellQuote (printf "%s/${LAUNCHER}" .ROOT_DIR)}}'`;
	const THROUGH = "{{.PI}}";
	/** What a task prints, and does not run. */
	const TOLD = ["(pi auth login $provider)", "'pi %s (%s)\\n'"];
	/** The lines a task runs: every line but the definition above, the descriptions, the messages and the comments. */
	const commands = taskfile.split("\n").filter((line) => line !== DEFINITION && !/^\s*(?:#|desc:|msg:)/.test(line));

	/** Whether a line starts a pi otherwise than by the launcher of the repository: pi as a word, alone, in quotes or at the end of any path. */
	function startsAnotherPi(line: string): boolean {
		const rest = TOLD.reduce((text, told) => text.replaceAll(told, ""), line.replaceAll(THROUGH, ""));
		return /(?<![\w.-])pi(?![\w.-])/.test(rest);
	}

	it("start the pi of this repository, each one that starts a pi: none names pi otherwise, alone or by another path", () => {
		assert.deepEqual(commands.filter(startsAnotherPi), [], `these start another pi than the one of this repository: use ${THROUGH}`);
		// What the reading rests on is there to be read: the definition, the tasks that start pi, the texts they only print.
		assert.equal(taskfile.split(DEFINITION).length - 1, 1, `the tasks name the launcher by ${DEFINITION}`);
		assert.ok(commands.join("\n").split(THROUGH).length - 1 >= 7, "the tasks that start pi were not found: the Taskfile is not read as it should be");
		for (const told of TOLD) assert.ok(commands.some((line) => line.includes(told)), told);
	});

	it("are read for a pi named in any way a line of a shell has", () => {
		const bare = ["pi list", "pi", "pi 2>/dev/null || true", 'pi "$@"', "exec pi", '"pi" {{.CLI_ARGS}}', "node_modules/.bin/pi {{.CLI_ARGS}}", "/usr/local/bin/pi {{.CLI_ARGS}}", "npx pi", "pi; echo done", '"{{.ROOT_DIR}}/bin/pi" list', '"$(command -v pi)" list'];
		for (const line of bare) assert.equal(startsAnotherPi(`      - PI_CODING_AGENT_DIR={{.DEV_AGENT_DIR}} ${line}`), true, line);
		const fine = [`${THROUGH} list`, `'${THROUGH} mcp list || true'`, `env -u PI_OFFLINE ${THROUGH} update --models`, "npm install @earendil-works/pi-coding-agent@1.6.0", "ls ~/.pi/agent", "curl https://pi.dev/", `echo "not logged in  ${TOLD[0]}"`];
		for (const line of fine) assert.equal(startsAnotherPi(`      - ${line}`), false, line);
	});

	it("hand the path of the checkout to a shell as one word, never as text the shell expands", () => {
		const naming = taskfile.split("\n").filter((line) => line.includes("ROOT_DIR") && !/^\s*#/.test(line));
		assert.ok(naming.length >= 2, "the lines that name the checkout were not found");
		for (const line of naming) assert.match(line, /^ {2}[A-Z_]+: '\{\{shellQuote \(printf "%s[^"]*" \.ROOT_DIR\)\}\}'$/, line);
	});

	it("start the launcher of a checkout whose path holds a blank, a substitution and a backquote, or a line break and quotes, and run nothing of that path", { skip: spawnSync("task", ["--version"]).error ? "task is not on the PATH" : false }, () => {
		for (const name of ["a $(touch SUBSTITUTED)b `touch BACKQUOTED` $HOME c", "line\nbreak 'single' \"double\" \\ -x *"]) {
			const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-odd-checkout-")));
			const checkout = path.join(base, name);
			mkdirSync(path.join(checkout, "bin"), { recursive: true });
			mkdirSync(path.join(checkout, "scripts"));
			writeFileSync(path.join(checkout, "Taskfile.yml"), taskfile);
			// In the place of the launcher and of the merge: programs that say how they were started.
			writeFileSync(path.join(checkout, LAUNCHER), '#!/bin/sh\nprintf "%s\\n" "launcher: $0 $* with $PI_CODING_AGENT_DIR"\n');
			chmodSync(path.join(checkout, LAUNCHER), 0o755);
			writeFileSync(path.join(checkout, "scripts", "apply.ts"), 'console.log("merge: " + process.env.PI_CODING_AGENT_DIR);\n');
			const run = spawnSync("task", ["dev", "--", "--version"], { cwd: checkout, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
			const agentDir = path.join(checkout, ".scratch", "agent");
			assert.equal(`${run.status}: ${run.stdout}`, `0: merge: ${agentDir}\nlauncher: ${path.join(checkout, LAUNCHER)} --version with ${agentDir}\n`, run.stderr);
			assert.deepEqual(readdirSync(checkout).sort(), ["Taskfile.yml", "bin", "scripts"]);
			assert.deepEqual(readdirSync(base), [name]);
		}
	});
});
