/**
 * The pi of this repository and the pi the tests start: `bin/pi` held to the version
 * package.json pins and to what it is started with, the one definition of the pi under test,
 * and the sources read for a pi started any other way.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { PI_UNDER_TEST, piUnderTest, REPO_PI, REPO_ROOT, shellLine } from "./pi-under-test.ts";

/** `bin/pi`, from the root of a repository. */
const LAUNCHER = path.relative(REPO_ROOT, REPO_PI);
/** Where npm puts the package of pi under a root. */
const PI_PACKAGE = path.join("node_modules", "@earendil-works", "pi-coding-agent");
/** The program the manifest of the pinned pi names: what `bin/pi` is to start. */
const ENTRY = (JSON.parse(readFileSync(path.join(REPO_ROOT, PI_PACKAGE, "package.json"), "utf8")) as { bin: Record<string, string> }).bin[path.basename(REPO_PI)];

/** What the entry of a repository made for a test saw of its start. */
interface Seen {
	args: string[];
	script: string;
	cwd: string;
	env: Record<string, string>;
}

const SAYS_WHAT_IT_SAW = "process.stdout.write(JSON.stringify({ args: process.argv.slice(2), script: process.argv[1], cwd: process.cwd(), env: process.env }));\n";

/**
 * A repository made for a test under a folder of its own: a copy of `bin/pi`, and in the
 * place of pi's bundle a script that says what it was started with. Another script stands
 * where the package keeps a program its manifest does not name.
 */
function repository(name: string, bundle = true): { base: string; root: string; pi: string; entry: string; elsewhere: string } {
	const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-launcher-")));
	const root = path.join(base, name);
	const entry = path.join(root, PI_PACKAGE, ENTRY);
	const pi = path.join(root, LAUNCHER);
	const elsewhere = path.join(base, "elsewhere");
	for (const folder of [path.dirname(pi), path.dirname(entry), elsewhere]) mkdirSync(folder, { recursive: true });
	copyFileSync(REPO_PI, pi);
	if (bundle) writeFileSync(entry, SAYS_WHAT_IT_SAW);
	writeFileSync(path.join(root, PI_PACKAGE, "dist", "cli.js"), 'process.stdout.write("a program the manifest does not name");\n');
	return { base, root, pi, entry, elsewhere };
}

function start(program: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }): { status: number | null; stdout: string; stderr: string; seen: Seen | undefined } {
	const run = spawnSync(program, args, { cwd: options.cwd, env: options.env ?? process.env, encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL" });
	let seen: Seen | undefined;
	try {
		seen = JSON.parse(run.stdout) as Seen;
	} catch {
		seen = undefined;
	}
	return { status: run.status, stdout: run.stdout, stderr: `${run.stderr}${run.error ? String(run.error) : ""}`, seen };
}

/** The entry a start reached, or what the start said instead. */
function reached(run: ReturnType<typeof start>): string {
	return run.status === 0 && run.seen ? run.seen.script : `status ${run.status}: ${run.stdout}${run.stderr}`;
}

/** A name with a blank and a line break in it, as a folder may have. */
const HOSTILE_NAME = "re po\nsitory";

describe("bin/pi, the pi of this repository,", () => {
	it("answers the version of pi that package.json pins, and so does the pi under test", () => {
		const pinned = (JSON.parse(readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")) as { devDependencies: Record<string, string> }).devDependencies["@earendil-works/pi-coding-agent"];
		assert.match(pinned, /^\d+\.\d+\.\d+$/, "package.json pins pi at one version");
		// An agent directory and a folder of the test's own: nothing of the user's is read.
		const place = mkdtempSync(path.join(os.tmpdir(), "pi-claw-version-"));
		const env = { ...process.env, PI_OFFLINE: "1", PI_CODING_AGENT_DIR: place };
		for (const [program, args] of new Map<string, string[]>([[REPO_PI, []], [PI_UNDER_TEST.command, PI_UNDER_TEST.args]])) {
			const run = spawnSync(program, [...args, "--version"], { cwd: place, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000, killSignal: "SIGKILL" });
			assert.equal(`${run.status}: ${run.stdout.trim()}${run.stderr}`, `0: ${pinned}`, `${program} --version`);
		}
	});

	it("runs the program the manifest of the pinned pi names, whatever else the package holds", () => {
		const made = repository("plain");
		assert.equal(ENTRY, "dist/bundle/cli.js", "the manifest of pi names another program: bin/pi and its hint follow it");
		assert.equal(reached(start(made.pi, [], { cwd: made.elsewhere })), made.entry);
	});

	it("hands pi its arguments unchanged: what looks like an option of node or of sh, a blank, a pattern, a substitution, an empty word", () => {
		const made = repository("plain");
		writeFileSync(path.join(made.elsewhere, "a file a pattern would name"), "");
		for (const args of [
			["--version"],
			["--eval", "process.exit(3)", "-e", "-p", "--", "-c", "-"],
			["", "a b", "  two  blanks ", "line\nbreak", "tab\there"],
			["*", "?", "[a-z]*", "~", "$HOME", "$(touch planted)", "`touch planted`", "'", '"', "\\", "a;b", "a|b", "a&b", "!x", "#x"],
			[],
		]) {
			const run = start(made.pi, args, { cwd: made.elsewhere });
			assert.deepEqual(run.seen?.args, args, `${JSON.stringify(args)}: status ${run.status} ${run.stderr}`);
		}
		assert.deepEqual(readdirSync(made.elsewhere), ["a file a pattern would name"]);
	});

	it("hands pi the environment and the working directory it was started with: no name of its own is set, and it goes nowhere", () => {
		const made = repository("plain");
		// Names the launcher's own text uses, and values a shell would change if it read them.
		const given = { PATH: process.env.PATH ?? "", self: "kept", target: "kept", entry: "kept", pi_entry: "kept", CDPATH: path.join(made.base, "nowhere"), ENV: path.join(made.base, "no-such-profile"), VALUE: "a b\n* $HOME" };
		const run = start(made.pi, [], { cwd: made.elsewhere, env: given });
		assert.equal(run.status, 0, run.stderr);
		const seen = run.seen as Seen;
		assert.deepEqual(Object.fromEntries(Object.keys(given).map((name) => [name, seen.env[name]])), given);
		// What a shell sets by itself when it starts is the shell's, not this file's.
		assert.deepEqual(Object.keys(seen.env).filter((name) => !(name in given) && !["PWD", "OLDPWD", "SHLVL", "_"].includes(name)), []);
		assert.equal(seen.cwd, made.elsewhere);
	});

	it("finds its repository in a folder whose name holds a blank and a line break", () => {
		const made = repository(HOSTILE_NAME);
		const run = start(made.pi, ["a b"], { cwd: made.elsewhere });
		assert.equal(reached(run), made.entry);
		assert.deepEqual(run.seen?.args, ["a b"]);
	});

	it("finds its repository through a link to it, written from the folder of the link", () => {
		const made = repository(HOSTILE_NAME);
		// Deeper than the folder pi is started in: the same text read from there leads nowhere.
		const link = path.join(made.base, "links", "deeper", "relative");
		mkdirSync(path.dirname(link), { recursive: true });
		symlinkSync(path.relative(path.dirname(link), made.pi), link);
		assert.equal(reached(start(link, [], { cwd: made.elsewhere })), made.entry);
	});

	it("finds its repository through a link to it, written from the root", () => {
		const made = repository(HOSTILE_NAME);
		const link = path.join(made.base, "absolute");
		symlinkSync(made.pi, link);
		assert.equal(reached(start(link, [], { cwd: made.elsewhere })), made.entry);
	});

	it("finds its repository through a link to a link whose name ends with a line break", () => {
		const made = repository("plain");
		const second = path.join(made.base, "second\n");
		symlinkSync(made.pi, second);
		const first = path.join(made.base, "first");
		symlinkSync(path.basename(second), first);
		assert.equal(reached(start(first, [], { cwd: made.elsewhere })), made.entry);
	});

	it("finds its repository through a link in the place of its directory", () => {
		const made = repository("plain");
		const tools = path.join(made.base, "tools");
		symlinkSync(path.dirname(made.pi), tools);
		assert.equal(reached(start(path.join(tools, path.basename(made.pi)), [], { cwd: made.elsewhere })), made.entry);
	});

	it("finds its repository when it is started by a relative path, whatever CDPATH holds, and by its name alone", () => {
		const made = repository("plain");
		// A repository that CDPATH leads to, with a directory of the same name.
		const decoy = repository("decoy");
		const env = { ...process.env, CDPATH: decoy.root };
		assert.equal(reached(start(LAUNCHER, [], { cwd: made.root, env })), made.entry);
		assert.equal(reached(start("sh", [path.basename(made.pi)], { cwd: path.dirname(made.pi), env })), made.entry);
	});

	it("finds its repository when it is started by a path that begins with a dash", () => {
		const made = repository("-x");
		assert.equal(reached(start(path.join(path.basename(made.root), LAUNCHER), [], { cwd: made.base })), made.entry);
	});

	it("says that a link to it cannot be read, and starts nothing, when the PATH holds no readlink", () => {
		const made = repository("plain");
		const link = path.join(made.base, "link");
		symlinkSync(made.pi, link);
		// A PATH that holds node and nothing else.
		const only = path.join(made.base, "only-node");
		mkdirSync(only);
		symlinkSync(process.execPath, path.join(only, "node"));
		const run = start(link, [], { cwd: made.elsewhere, env: { PATH: only } });
		assert.equal(`${run.status}: ${run.stdout}`, "127: ", run.stderr);
		assert.ok(run.stderr.includes(`pi: the link ${link} cannot be read\n`), run.stderr);
		assert.equal(reached(start(made.pi, [], { cwd: made.elsewhere, env: { PATH: only } })), made.entry);
	});

	it("takes no other folder for its repository when the one it is started from cannot be entered: not the one pi is started in", () => {
		// Started in a repository that holds a pi, by a path that leads nowhere.
		const made = repository("plain");
		const nowhere = path.join(made.base, "no such folder", LAUNCHER);
		const run = start("sh", ["-c", readFileSync(REPO_PI, "utf8"), nowhere], { cwd: made.root });
		assert.equal(`${run.status}: ${run.stdout}`, "127: ", run.stderr);
		assert.ok(run.stderr.includes(`pi: the repository of ${nowhere} cannot be entered\n`), run.stderr);
	});

	it("says in one line to run `task setup` and ends with 127 when pi is not installed in its repository", () => {
		const made = repository("plain", false);
		const run = start(made.pi, ["--version"], { cwd: made.elsewhere });
		assert.equal(run.status, 127, run.stdout + run.stderr);
		assert.equal(run.stdout, "");
		assert.equal(run.stderr, `pi: pi is not installed in this repository (no ${path.join(PI_PACKAGE, ENTRY)}): run \`task setup\` in ${made.root}\n`);
	});
});

describe("the pi under test", () => {
	const place = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-named-")));
	/** A launcher a test names: a file that can be run. */
	const launcher = (name: string, mode = 0o755): string => {
		const file = path.join(place, name);
		writeFileSync(file, '#!/bin/sh\nprintf "%s\\n" "$@"\n');
		chmodSync(file, mode);
		return file;
	};

	it("is the pi of this repository, through bin/pi, when the environment names none", () => {
		assert.deepEqual(piUnderTest({}), { command: path.join(realpathSync(new URL("..", import.meta.url).pathname), "bin", "pi"), args: [] });
	});

	it("is the launcher PI_CLAW_PI_UNDER_TEST names", () => {
		const named = launcher("another launcher");
		assert.deepEqual(piUnderTest({ PI_CLAW_PI_UNDER_TEST: named }), { command: named, args: [] });
	});

	it("is never a name the PATH would resolve: a launcher is named by an absolute path", () => {
		launcher("relative");
		for (const named of [path.basename(REPO_PI), "", LAUNCHER, "./relative", path.relative(process.cwd(), path.join(place, "relative"))]) {
			assert.throws(() => piUnderTest({ PI_CLAW_PI_UNDER_TEST: named }), /PI_CLAW_PI_UNDER_TEST is "[^"]*": the launcher of the pi under test is named by an absolute path/, JSON.stringify(named));
		}
	});

	it("is never the repository's own pi in the place of a launcher that is not there", () => {
		const missing = path.join(place, "no such launcher");
		assert.throws(() => piUnderTest({ PI_CLAW_PI_UNDER_TEST: missing }), /which cannot be reached \(ENOENT\): no pi is started in its place/);
	});

	it("is never a folder", () => {
		assert.throws(() => piUnderTest({ PI_CLAW_PI_UNDER_TEST: place }), /which is no file: no pi is started in its place/);
	});

	it("is never a file that may not be run", () => {
		const named = launcher("not a program", 0o644);
		assert.throws(() => piUnderTest({ PI_CLAW_PI_UNDER_TEST: named }), /which this user may not run: no pi is started in its place/);
	});

	it("is one line of a shell that starts it, whatever its path holds", () => {
		const named = launcher("it's a 'launcher' $HOME *");
		const run = spawnSync("sh", ["-c", `${shellLine({ command: named, args: ["a b", "c'd"] })} last`], { encoding: "utf8", cwd: place });
		assert.equal(`${run.status}: ${run.stdout}${run.stderr}`, "0: a b\nc'd\nlast\n");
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
	it("gives the pi of this repository for the name alone, and its own ripgrep and fd at the versions pinned", { skip: inside ? false : "not started by devbox in this checkout" }, () => {
		const found = (program: string): string => spawnSync("sh", ["-c", 'command -v "$1"', "sh", program], { encoding: "utf8" }).stdout.trim();
		assert.equal(found(path.basename(REPO_PI)), REPO_PI);
		for (const [program, name] of [["rg", "ripgrep"], ["fd", "fd"]]) {
			assert.ok(found(program).startsWith(path.join(REPO_ROOT, ".devbox") + path.sep), `${program} is ${found(program)}`);
			assert.equal(spawnSync(program, ["--version"], { encoding: "utf8" }).stdout.split("\n")[0], `${name} ${pinned(name)}`);
		}
	});
});

/** The sources of the tests and of the scripts, but the text of the defects the mutation runner plants. */
function sources(): string[] {
	const planted = ["test/mutations.mjs", "test/mutations-review.mjs"];
	return ["scripts", "test"]
		.flatMap((folder) => (readdirSync(path.join(REPO_ROOT, folder), { recursive: true }) as string[]).filter((name) => /\.(?:ts|mjs|mts)$/.test(name)).map((name) => path.join(folder, name)))
		.filter((file) => !planted.includes(file))
		.sort();
}

/** The code of a source: without the lines that are comments, and without what follows `//` at the end of a line. */
function code(file: string): string {
	return readFileSync(path.join(REPO_ROOT, file), "utf8")
		.split("\n")
		.map((line) => (/^\s*(?:\/\/|\/\*|\*)/.test(line) ? "" : line.replace(/\s\/\/\s.*$/, "")))
		.join("\n");
}

describe("a pi that a test or a script starts", () => {
	it("is named in one place: every other text that names pi, alone or at the end of a path, is counted, and none is a program to start", () => {
		const names = /(["'`])(?:(?:(?!\1)\S)*\/)?pi\1/g;
		const found = Object.fromEntries(sources().map((file) => [file, [...code(file).matchAll(names)].length] as const).filter(([, count]) => count > 0));
		assert.ok(sources().length >= 60, `${sources().length} sources: the sources are not read as they should be`);
		// One more in a file that has some is looked at as one in a file that had none: a pi is
		// started through test/pi-under-test.ts, by the program that file gives.
		assert.deepEqual(found, {
			// A name and words handed to the analysis of a shell line.
			"test/bash-analysis.test.ts": 2,
			"test/unasked-lines.test.ts": 5,
			// The facts of a process handed to `piInvocation` and `runsAsPi`, and what they answer.
			"test/dialogs-and-state.test.ts": 4,
			"test/embedding.test.ts": 9,
			// The name of a tmux session.
			"test/e2e/terminal.ts": 4,
			// A command line put in the place of this process's own.
			"test/named-code.test.ts": 2,
			// The definition: `bin/pi` of this repository; and what this file holds it to.
			"test/pi-under-test.ts": 1,
			"test/pi-under-test.test.ts": 1,
		});
	});

	it("is never handed to a function that starts a program by a text of its own: not as the program, not in a line of a shell", () => {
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

	it("is the pi of this repository in every task that starts one", () => {
		const through = `"{{.ROOT_DIR}}/${LAUNCHER}"`;
		const commands = readFileSync(path.join(REPO_ROOT, "Taskfile.yml"), "utf8")
			.split("\n")
			.filter((line) => !/^\s*(?:#|desc:|msg:)/.test(line));
		assert.ok(commands.join("\n").split(through).length - 1 >= 4, "the tasks that start pi were not found: the Taskfile is not read as it should be");
		// pi as the word a command starts with, once the launcher of the repository is taken out.
		// What a user is told to type is no command of a task.
		const told = "(pi auth login $provider)";
		assert.ok(commands.some((line) => line.includes(told)));
		const bare = commands.filter((line) => /(?<![\w./-])pi\s+[-{a-z]/.test(line.replaceAll(through, "").replaceAll(told, "")));
		assert.deepEqual(bare, [], `these start whichever pi the PATH holds: use ${through}`);
	});
});
