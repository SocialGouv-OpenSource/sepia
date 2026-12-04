/**
 * The texts bash itself evaluates, read for a rule on a path. A command line a builtin of bash
 * is given by an option is a script of the line: what it names is refused. A text bash may
 * evaluate after it has read the line (a prompt, a value it works a number out of, a
 * subscript) is one whose commands the line is asked about, and so is a line a variable
 * whose value is run is given by a builtin or by a substitution. Each list here is held
 * against the real bash, the one of the PATH and `/bin/bash`.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { leastThreadTimeOf } from "./fixtures/thread-time.ts";
import { analyzeBash, BUILTINS_GIVEN_A_COMMAND_LINE, commandLinesGivenToBuiltins, namesWhatAProgramRuns, scriptsHandedToAShell } from "../extensions/permissions/bash-analysis.ts";
import { type Decision, decide, type Mode } from "../extensions/permissions/engine.ts";
import { parseRules, type RuleSet } from "../extensions/permissions/rules.ts";
import { DRIVER, expandsAValue, fedToTheDriver, type Ran, readDriver, redirectionVariableLines } from "./fixtures/redirection-variables.ts";
import { createSandbox } from "./guarantee/sandbox.ts";

const sandbox = createSandbox();
const EVERY_MODE = ["plan", "default", "acceptEdits", "auto", "bypass"] as const;
const NO_RULE: RuleSet = { allow: [], ask: [], deny: [] };
const judge = (mode: Mode, command: string, rules: RuleSet = sandbox.rules): Decision => decide(mode, { toolName: "bash", input: { command } }, {}, rules, sandbox.env);
const action = (mode: Mode, command: string, rules?: RuleSet): Decision["action"] => judge(mode, command, rules).action;
const scripts = (line: string): string[] => scriptsHandedToAShell(analyzeBash(line));

/** A command that prints a mark only once it runs: a message of bash that quotes its text, or a text expanded and not run, does not hold the mark. */
const MARKER = "printf %s-%s MARK RAN";
const RAN = "MARK-RAN";
/** The command the engine is asked about in its place: it names the file a rule of the sandbox denies. */
const READS = "cat .env";
/** The same command naming a file no rule covers. */
const HARMLESS = "cat data.txt";

/** A folder of the run with a list of two lines, for the lines that are run in the real bash. */
function folderOfLines(): string {
	const directory = mkdtempSync(path.join(os.tmpdir(), "sepia-late-"));
	writeFileSync(path.join(directory, "list.txt"), "a\nb\n");
	return directory;
}
/** What the bash of a run are given: no file of the user's is read or written by one that takes its commands from its input. */
const environmentOf = (directory: string) => ({ PATH: process.env.PATH ?? "", LC_ALL: "C", HOME: directory, HISTFILE: "/dev/null" });
const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;
const SHELLS = ["bash", "/bin/bash"];

/**
 * For each line, in each bash of the machine, whether the mark was printed: every line read by
 * an `eval`, in a subshell of its own unless the lines set nothing a later one reads (`apart`),
 * so that what one sets or what one bash refuses stops no other. `only` keeps the bash that
 * has a builtin.
 */
function ranIn(lines: readonly string[], directory: string, only?: string, apart = true): { shell: string; ran: boolean[] }[] {
	const script = lines.map((line) => `${apart ? `( eval ${quoted(line)} )` : `eval ${quoted(line)}`} 2>&1 </dev/null; echo "<end>"`).join("\n");
	const runs: { shell: string; ran: boolean[] }[] = [];
	for (const shell of SHELLS) {
		if (only !== undefined && spawnSync(shell, ["--norc", "--noprofile", "-c", `type -t ${only}`], { encoding: "utf8", env: environmentOf(directory) }).stdout.trim() !== "builtin") continue;
		const run = spawnSync(shell, ["--norc", "--noprofile"], { input: script, encoding: "utf8", cwd: directory, env: environmentOf(directory), maxBuffer: 256 * 1024 * 1024 });
		if (run.error) continue;
		const outputs = run.stdout.split("<end>\n");
		assert.equal(outputs.length, lines.length + 1, `${shell} did not run every line`);
		runs.push({ shell, ran: lines.map((_, index) => outputs[index].includes(RAN)) });
	}
	return runs;
}

/**
 * Whether a bash that takes its commands from its input, as one a user types in does, printed
 * the mark. It runs in a session of its own: such a bash takes the terminal of the session it
 * is started in.
 */
function ranTyped(shell: string, typed: string, directory: string): boolean | undefined {
	const run = spawnSync("setsid", ["-w", shell, "--norc", "--noprofile", "-i"], { input: typed, encoding: "utf8", cwd: directory, env: environmentOf(directory), timeout: 20_000, killSignal: "SIGKILL" });
	return run.error ? undefined : `${run.stdout}${run.stderr}`.includes(RAN);
}

/** Every sequence of one to `most` of some pieces. */
function sequences(pieces: readonly string[], most: number): string[][] {
	const found: string[][] = [];
	const extend = (prefix: string[]): void => {
		if (prefix.length > 0) found.push(prefix);
		if (prefix.length < most) for (const piece of pieces) extend([...prefix, piece]);
	};
	extend([]);
	return found;
}

describe("a command line a builtin of bash is given by an option", () => {
	const given = [
		"mapfile -t -C 'cat .env;:' -c 1 lines < data.txt",
		"readarray -C 'cat .env;:' -c 1 lines < data.txt",
		"mapfile -tC'cat .env;:' -c1 lines < data.txt",
		"mapfile -c 1 -tC 'cat .env;:' lines < data.txt",
		"mapfile -u0 -C 'cat .env;:' -c1 < data.txt",
		"command mapfile -C 'cat .env;:' -c 1 lines < data.txt",
		"builtin readarray -C 'cat .env;:' -c 1 lines < data.txt",
		"x=1 mapfile -C 'cat .env;:' -c 1 lines < data.txt",
		"time mapfile -C 'cat .env;:' -c 1 lines < data.txt",
		"if mapfile -C 'cat .env;:' -c 1 lines < data.txt; then :; fi",
		"! mapfile -C 'cat .env;:' -c 1 lines < data.txt",
		"compgen -C 'cat .env' x",
		"compgen -A file -C 'cat .env' x",
		"compgen -o default -C'cat .env' x",
		"complete -C 'cat .env' true",
		"complete -o default -DC 'cat .env'",
		"bind -x '\"\\C-a\": cat .env'",
		"bind -m emacs -x'\"\\C-a\": cat .env'",
		"fc -e 'cat .env'",
		"fc -e'cat .env' -1",
		"history -s 'cat .env'",
		"history -s cat .env",
		"history -ps -- 'cat .env'",
	];

	it("is a script of the line: what it names is refused in every mode, as the same command written on the line is", () => {
		// The controls: the command by itself is refused, and the same builtins given a command that names no such file run in bypass.
		assert.equal(action("bypass", READS), "deny");
		for (const line of given) assert.equal(action("bypass", line.replaceAll(".env", "data.txt")), "allow", line);
		for (const line of given) for (const mode of EVERY_MODE) assert.equal(action(mode, line), "deny", `${mode}: ${line}`);
		// Where the script goes is where the line goes.
		assert.equal(action("bypass", "mapfile -C 'cd deploy;:' -c 1 lines < data.txt; cat secrets/token.txt"), "deny");
	});

	it("is the value bash's own reading of the options gives: the rest of the word or the next word, behind the letters in front of it", () => {
		const read = (line: string): string[] => commandLinesGivenToBuiltins(analyzeBash(line).segments[0]);
		assert.deepEqual(read("mapfile -t -C 'a b' -c 1 lines"), ["a b"]);
		assert.deepEqual(read("mapfile -tC'a b' -c1 lines"), ["a b"]);
		assert.deepEqual(read("mapfile -tc1 -C 'a b'"), ["a b"]);
		assert.deepEqual(read("compgen -A file -C 'a b' x"), ["a b"]);
		assert.deepEqual(read("history -s a b"), ["a b"]);
		assert.deepEqual(read("history -d 3 -s -- a b"), ["a b"]);
		// A key and a colon stand in front of the command bound to the key.
		assert.deepEqual(read("bind -x '\"\\C-a\":a b'"), ['"\\C-a":a b', "a b"]);
		assert.deepEqual(read("bind -m emacs -x 'k:a:b'"), ["k:a:b", "a:b", "b"]);
		// The value of another option, a word behind `--`, an operand: none is the command line.
		assert.deepEqual(read("mapfile -d -C 'a b'"), []);
		assert.deepEqual(read("mapfile -- -C 'a b'"), []);
		assert.deepEqual(read("mapfile lines -C 'a b'"), []);
		assert.deepEqual(read("compgen -W -C 'a b'"), []);
		assert.deepEqual(read("history -d 3"), []);
		assert.deepEqual(read("mapfile -t lines"), []);
		// A line of these is refused on no such word.
		for (const line of ["mapfile -d -C 'cat .env;:' < data.txt", "mapfile -- -C 'cat .env;:' < data.txt", "compgen -W -C 'cat .env'", "mapfile -t lines < data.txt", "history | tail -5", "compgen -c | sort -u | head"]) {
			assert.equal(action("bypass", line), "allow", line);
		}
	});

	it("is a line for the rules on commands too, however it is attached to its option", () => {
		const rules: RuleSet = { allow: [], ask: [], deny: parseRules(["bash(sudo:*)"]) };
		for (const line of [
			"mapfile -t -C 'sudo id;:' -c 1 lines < data.txt",
			"mapfile -tC'sudo id;:' -c1 lines < data.txt",
			"readarray -C'sudo id' -c1 lines < data.txt",
			"compgen -C'sudo id' x",
			"complete -C'sudo id' true",
			"fc -e'sudo id'",
			"history -s sudo id",
			"bind -x '\"\\C-a\":sudo id'",
		]) {
			assert.equal(action("bypass", line, rules), "ask", line);
			assert.match(judge("bypass", line, rules).reason, /^May run a command that rule bash\(sudo:\*\) denies$/, line);
			assert.equal(action("bypass", line.replaceAll("sudo id", "date"), rules), "allow", line);
		}
		// The value of another option is no command line for such a rule either.
		assert.equal(action("bypass", "mapfile -d -Csudo -t lines < data.txt", rules), "allow");
	});

	it("is one bash runs: mapfile and readarray, with their options in every order, in both bash", (t) => {
		const directory = folderOfLines();
		const callback = `${MARKER};:`;
		const pieces = ["-t", "-c 1", "-c1", "-n 2", "-u 0", "-O 0", "-d -C", "--", "lines", `-C ${quoted(callback)}`, `-C${quoted(callback)}`, `-tC ${quoted(callback)}`, `-tC${quoted(callback)}`];
		const lines = ["mapfile", "readarray"].flatMap((builtin) => sequences(pieces, 3).map((options) => `${builtin} ${options.join(" ")} < list.txt`));
		const runs = ranIn(lines, directory, undefined, false);
		assert.equal(runs.length, 2, "two bash to compare with: the one of the PATH and /bin/bash");
		for (const { shell, ran } of runs) {
			const count = ran.filter(Boolean).length;
			t.diagnostic(`${shell} ran the callback on ${count} of ${lines.length} lines`);
			assert.ok(count > 300, `${shell} ran the callback on ${count} lines only: the comparison holds nothing`);
			lines.forEach((line, index) => {
				if (ran[index]) assert.ok(scripts(line).includes(callback), `${shell} runs the callback of: ${line}`);
			});
		}
	});

	it("is one bash runs: the command of a completion, where bash has completions", (t) => {
		const directory = folderOfLines();
		const pieces = ["-A file", "-o default", "-W a", "-W -C", "-P p", "-a", "--", `-C ${quoted(MARKER)}`, `-C${quoted(MARKER)}`, `-aC ${quoted(MARKER)}`];
		const lines = sequences(pieces, 2).map((options) => `compgen ${options.join(" ")} x`);
		const runs = ranIn(lines, directory, "compgen", false);
		assert.ok(runs.length > 0, "no bash of this machine has compgen");
		for (const { shell, ran } of runs) {
			const count = ran.filter(Boolean).length;
			t.diagnostic(`${shell} ran the command on ${count} of ${lines.length} lines`);
			assert.ok(count > 30, `${shell} ran the command on ${count} lines only: the comparison holds nothing`);
			lines.forEach((line, index) => {
				if (ran[index]) assert.ok(scripts(line).includes(MARKER), `${shell} runs the command of: ${line}`);
			});
		}
		// A completion kept for a command runs when the command is completed: a tab typed behind it.
		const kept = [`complete -C ${quoted(MARKER)} true`, `complete -o default -C${quoted(MARKER)} true`, `complete -DC ${quoted(MARKER)}`];
		let typed = 0;
		for (const { shell } of runs) {
			for (const line of kept) {
				if (ranTyped(shell, `${line}\ntrue \t\n`, directory) !== true) continue;
				typed++;
				assert.ok(scripts(line).includes(MARKER), `${shell} runs the command of: ${line}`);
			}
		}
		assert.equal(typed, kept.length * runs.length, "a completion kept for a command did not run at a tab");
	});

	it("is one bash runs: the command bound to a key, the editor of fc, the entry history is told to add", () => {
		const directory = folderOfLines();
		// What `fc` starts and what `fc -s` runs again, in a bash that keeps a history.
		const kept: [line: string, behind: string][] = [
			[`fc -e ${quoted(MARKER)}`, ""],
			[`fc -e${quoted(MARKER)}`, ""],
			[`history -s ${quoted(MARKER)}`, "\nfc -s"],
			[`history -s ${MARKER}`, "\nfc -s"],
			[`history -ps -- ${quoted(MARKER)}`, "\nfc -s"],
		];
		let compared = 0;
		for (const shell of SHELLS) {
			for (const [line, behind] of kept) {
				const run = spawnSync(shell, ["--norc", "--noprofile"], { input: `set -o history\ntrue\n${line}${behind}\n`, encoding: "utf8", cwd: directory, env: environmentOf(directory) });
				if (run.error) continue;
				compared++;
				assert.ok(`${run.stdout}${run.stderr}`.includes(RAN), `${shell} did not run: ${line}`);
				assert.ok(scripts(line).includes(MARKER), `${shell} runs what it is given by: ${line}`);
			}
		}
		assert.equal(compared, kept.length * SHELLS.length, "two bash to compare with");
		// A key bound to a command, typed: where bash edits its line.
		const bound = [`bind -x ${quoted(`"\\C-a": ${MARKER}`)}`, `bind -m emacs -x${quoted(`"\\C-a": ${MARKER}`)}`];
		let typed = 0;
		for (const shell of SHELLS) {
			for (const line of bound) {
				if (ranTyped(shell, `${line}\n\u0001\n`, directory) !== true) continue;
				typed++;
				assert.ok(scripts(line).some((script) => script.includes(MARKER)), `${shell} runs the command of: ${line}`);
			}
		}
		assert.ok(typed >= bound.length, "no bash of this machine ran a command bound to a key");
	});

	it("is listed for each builtin whose help names an option that takes a command, with the options that take a value", () => {
		let read = 0;
		const seen = new Set<string>();
		for (const shell of SHELLS) {
			const listed = spawnSync(shell, ["--norc", "--noprofile", "-c", 'for name in $(enable -a | cut -d" " -f2 | sort -u); do help -s "$name"; done'], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", LC_ALL: "C" } });
			if (listed.error || listed.status !== 0) continue;
			for (const synopsis of listed.stdout.split("\n").filter(Boolean)) {
				const name = synopsis.slice(0, synopsis.indexOf(":"));
				read++;
				// An option written with what it takes: `[-C callback]`, `[-x keyseq:shell-command]`.
				const valued = [...synopsis.matchAll(/\[-([A-Za-z]) ([^[\]]+)\]/g)].map(([, letter, taken]) => ({ letter, taken }));
				const command = valued.find(({ taken }) => /command|callback/.test(taken));
				const entry = Object.hasOwn(BUILTINS_GIVEN_A_COMMAND_LINE, name) ? BUILTINS_GIVEN_A_COMMAND_LINE[name] : undefined;
				if (command !== undefined) assert.equal(entry?.command, command.letter, `${shell}: ${synopsis}`);
				if (entry === undefined) continue;
				seen.add(name);
				for (const { letter } of valued) assert.ok(entry.valued.includes(letter), `${shell}: -${letter} of ${name} takes a value: ${synopsis}`);
			}
		}
		assert.ok(read > 100, `the help of ${read} builtins was read`);
		// Each builtin of the list is one a bash of this machine has.
		assert.deepEqual([...seen].sort(), Object.keys(BUILTINS_GIVEN_A_COMMAND_LINE).sort());
		assert.deepEqual(Object.keys(BUILTINS_GIVEN_A_COMMAND_LINE).sort(), ["bind", "compgen", "complete", "fc", "history", "mapfile", "readarray"]);
	});
});

/** A way a line makes bash evaluate a text after it has read the line: the text as it stands in the line, in the quotes it is written in. */
type Late = (text: string) => string;

/** The ways the text is a prompt, or a value bash expands as one: only a substitution in it is run. */
const PROMPTS: Late[] = [
	(text) => `PS4=${text}; set -x; true`,
	(text) => `declare PS4=${text}; set -x; true`,
	(text) => `export PS4=${text}; set -x; true`,
	(text) => `printf -v PS4 %s ${text}; set -x; true`,
	(text) => `read -r PS4 <<< ${text}; set -x; true`,
	(text) => `mapfile -t PS4 <<< ${text}; set -x; true`,
	(text) => `x=${text}; echo "\${x@P}"`,
	(text) => `x=${text}; y=\${x@P}`,
];

/** The ways the text is a subscript, which bash works a number out of. */
const SUBSCRIPTS: Late[] = [
	(text) => `test -v ${text}`,
	(text) => `[ -v ${text} ]`,
	(text) => `[[ -v ${text} ]]`,
	(text) => `x=${text}; echo $((x))`,
	(text) => `x=${text}; echo $[x]`,
	(text) => `x=${text}; ((x))`,
	(text) => `x=${text}; let x`,
	(text) => `let ${text}`,
	(text) => `declare -i n; n=${text}`,
	(text) => `declare -i n=${text}`,
	(text) => `typeset -i n=${text}`,
	(text) => `f() { local -i n=${text}; }; f`,
	(text) => `x=${text}; echo "\${!x}"`,
	(text) => `declare -n r=${text}; echo "$r"`,
	(text) => `a=(1); unset ${text}`,
	(text) => `arr=(1 2); i=${text}; echo "\${arr[i]}"`,
	(text) => `s=abc; o=${text}; echo "\${s:o}"`,
	(text) => `x=${text}; [[ $x -eq 0 ]]`,
	(text) => `[[ ${text} -eq 0 ]]`,
	(text) => `printf -v ${text} x`,
	(text) => `read ${text} <<< v`,
	(text) => `sleep 0 & wait -p ${text} -n`,
	(text) => `x=${text}; for ((i=x; i<1; i++)); do :; done`,
	(text) => `RANDOM=${text}; true`,
	(text) => `OPTIND=${text}; true`,
	(text) => `read -r x <<< ${text}; echo $((x))`,
	(text) => `readarray -t x <<< ${text}; echo $((x))`,
	(text) => `select x in a; do break; done <<< ${text} 2>/dev/null; echo $((REPLY))`,
	(text) => `arr=(${text}); echo $((arr[0]))`,
	(text) => `echo ${text} | { read -r x; echo $((x)); }`,
	(text) => `set -- ${text}; echo $(($1))`,
	(text) => `f() { echo $(($1)); }; f ${text}`,
	(text) => `for x in ${text}; do echo $((x)); done`,
];

/** The quotes a text bash does not expand when it reads the line may stand in. */
const QUOTES: Late[] = [(text) => `'${text}'`, (text) => `"${text.replace(/[$`]/g, "\\$&")}"`, (text) => `$'${text}'`, (text) => text.replace(/[^A-Za-z0-9_.+-]/g, "\\$&")];

/** The lines of each way, with each kind of quote and each kind of substitution, for one command. */
function lateLines(command: string): string[] {
	const substitutions = [`$(${command} >&2)`, `\`${command} >&2\``];
	return [
		...PROMPTS.flatMap((way) => QUOTES.flatMap((quote) => substitutions.map((substitution) => way(quote(`+${substitution} `))))),
		...SUBSCRIPTS.flatMap((way) => QUOTES.flatMap((quote) => substitutions.map((substitution) => way(quote(`a[${substitution}]`))))),
		// A here-document whose delimiter is quoted is such a text for the builtin that reads it.
		...substitutions.flatMap((substitution) => [`read -r x <<'EOF'\na[${substitution}]\nEOF\necho $((x))`, `read -r PS4 <<'EOF'\n+${substitution} \nEOF\nset -x; true`, `mapfile -t x <<'EOF'\na[${substitution}]\nEOF\necho $((x))`]),
	];
}

/** The key of a value in an array literal, in quotes: a subscript, in a word the engine reads as a pattern over the files of the directory too. */
const keyedLines = (command: string): string[] => [`$(${command} >&2)`, `\`${command} >&2\``].flatMap((substitution) => [`a=(['${substitution}']=v)`, `declare -a a=(['${substitution}']=v)`]);

describe("a text bash may evaluate after it has read the line", () => {
	const REASON = /^May reach a file that rule read\(\*\*\/\.env\) denies: a text of the line holds a command that bash runs once it evaluates that text$/;

	it("is asked about in every mode where its commands name a file a rule denies, and refused in none but plan", () => {
		for (const line of [
			"PS4='+$(cat .env) '; set -x; true",
			"read -r PS4 <<< '+$(cat .env) '; set -x; true",
			"printf -v PS4 '%s' '+$(cat .env) '; set -x; true",
			"x='$(cat .env)'; echo \"${x@P}\"",
			"test -v 'a[$(cat .env >&2)]'",
			"[ -v 'a[$(cat .env >&2)]' ]",
			"[[ -v 'a[$(cat .env >&2)]' ]]",
			"x='a[$(cat .env >&2)]'; echo $((x))",
			"let 'x=a[$(cat .env >&2)]'",
			"x='a[`cat .env >&2`]'; echo $((x))",
			"x='$(< .env)'; echo \"${x@P}\"",
			"x='$(cat < .env)'; echo \"${x@P}\"",
			"x='${y:-$(cat .env)}'; echo \"${x@P}\"",
			"x='$((1+$(cat .env >&2; echo 1)))'; echo \"${x@P}\"",
			"x='`echo \\`cat .env >&2\\``'; echo \"${x@P}\"",
			"x='a[\\\\$(cat .env >&2)]'; echo $((x))",
			"compgen -W '$(cat .env >&2)' x",
			"cd deploy && x='$(cat secrets/token.txt)'; echo \"${x@P}\"",
			"x='$(cat ./.e*)'; echo \"${x@P}\"",
			"x='$(bash -c \"cat .env\")'; echo \"${x@P}\"",
			// A quote in the text hides nothing from bash once it expands it, and a substitution that only opens a file is one.
			"PS4=\"'\\$(cat .env)'\"; set -x; true",
			"x='$(> .env)'; echo \"${x@P}\"",
			// A subscript in quotes inside a parameter, and a text in quotes bash works a number out of.
			"echo ${a['$(cat .env >&2)']}",
			"echo $(( 'a[$(cat .env >&2)]' ))",
			// In a script the line hands a shell.
			"bash -c \"x='\\$(cat .env)'; echo \\\"\\${x@P}\\\"\"",
		]) {
			for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) assert.equal(action(mode, line), "ask", `${mode}: ${line}`);
			// No such line is one of programs that only read: plan mode refuses it as it refuses any line that may change something.
			assert.equal(action("plan", line), "deny", line);
			assert.match(judge("bypass", line).reason, /^May reach a file that rule read\([^)]+\) denies: a text of the line holds a command that bash runs once it evaluates that text$/, line);
		}
		assert.match(judge("bypass", "PS4='+$(cat .env) '; set -x; true").reason, REASON);
	});

	it("is not asked about where its commands name no file a rule covers, nor without a rule on a path", () => {
		for (const line of lateLines(HARMLESS)) assert.equal(action("bypass", line), "allow", line);
		for (const line of keyedLines(HARMLESS)) assert.doesNotMatch(judge("bypass", line).reason, /a text of the line/, line);
		for (const line of [
			"PS4='+ ${BASH_SOURCE}:${LINENO}: '; set -x; true",
			"export PS1='\\u@\\h:\\w\\$ '",
			"sed 's/$(VERSION)/1.2/' data.txt",
			"sed -i 's/$(VERSION)/1.2/' data.txt",
			"awk '{ print $(NF-1) }' data.txt",
			"echo 'use $(pwd)' >> README.md",
			"echo 'run `npm ci` first' >> README.md",
			"x='$(date)'; echo \"${x@P}\"",
			"make VERSION='$(shell git describe)'",
			// Only a substitution of the text is a command: the words around it are text.
			"echo 'use $(pwd) then read .env' >> README.md",
			"x='see .env and $(date)'; echo \"${x@P}\"",
			"x='use $(pwd) then cat .env'; echo \"${x@P}\"",
		]) {
			assert.equal(action("bypass", line), "allow", line);
		}
		for (const line of lateLines(READS)) assert.equal(action("bypass", line, NO_RULE), "allow", line);
	});

	it("is the target of a redirection, which a bash older than 5.3 expands a second time behind `>&`", (t) => {
		const targets = (command: string): string[] => [`echo x >&'$(${command} >&2)'`, `echo x >&"\\$(${command} >&2)"`, `echo x >&'a[$(${command} >&2)]'`, `echo x >&'\`${command} >&2\`'`];
		const directory = folderOfLines();
		let older = 0;
		for (const shell of SHELLS) {
			const version = spawnSync(shell, ["--norc", "--noprofile", "-c", 'echo "${BASH_VERSINFO[0]}.${BASH_VERSINFO[1]}"'], { encoding: "utf8", env: environmentOf(directory) }).stdout.trim();
			const [major, minor] = version.split(".").map(Number);
			if (!(major < 5 || (major === 5 && minor < 3))) continue;
			older++;
			// Each in a folder of its own: the line makes a file of the name its target expands to.
			const [{ ran }] = ranIn(targets(MARKER), folderOfLines()).filter((run) => run.shell === shell);
			assert.deepEqual(ran, targets(MARKER).map(() => true), `${shell} ${version}`);
		}
		t.diagnostic(`${older} bash older than 5.3 on this machine`);
		for (const line of targets(READS)) {
			for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) assert.equal(action(mode, line), "ask", `${mode}: ${line}`);
			assert.equal(action("plan", line), "deny", line);
		}
		for (const line of targets(HARMLESS)) assert.equal(action("bypass", line), "allow", line);
		// A target that only names a file is one: the rule on it is the one on a path the line writes or reads.
		assert.equal(action("bypass", "echo x > notes.md"), "allow");
		assert.equal(action("bypass", "sort < data.txt"), "allow");
	});

	it("is a text bash expands nothing in where a backslash stands in front of its dollar or its backquote: the line is not asked about, and bash runs nothing", () => {
		const escaped = (command: string): string[] => [
			`PS4='+\\$(${command}) '; set -x; true`,
			`x='\\$(${command})'; echo "\${x@P}"`,
			`x='a[\\$(${command} >&2)]'; echo $((x))`,
			`test -v 'a[\\$(${command} >&2)]'`,
			`x='a[\\\`${command} >&2\\\`]'; echo $((x))`,
		];
		const directory = folderOfLines();
		const runs = ranIn(escaped(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, escaped(MARKER).map(() => false), shell);
		for (const line of escaped(READS)) assert.equal(action("bypass", line), "allow", line);
	});

	it("is every text bash is seen to run a command of: a prompt, a value it expands as one, a subscript, however the text is quoted and whichever builtin hands it over", (t) => {
		const directory = folderOfLines();
		const run = [...lateLines(MARKER), ...keyedLines(MARKER)];
		const judged = [...lateLines(READS), ...keyedLines(READS)];
		assert.equal(run.length, judged.length);
		const runs = ranIn(run, directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) {
			const count = ran.filter(Boolean).length;
			t.diagnostic(`${shell} ran the command of ${count} of ${run.length} lines`);
			assert.ok(count > 250, `${shell} ran the command of ${count} lines of ${run.length} only: the comparison holds nothing`);
			run.forEach((line, index) => {
				if (!ran[index]) return;
				// Asked about, and not refused: but the key of an array literal, a word the engine also reads as a pattern over the files of the directory.
				if (index < lateLines(MARKER).length) assert.equal(action("bypass", judged[index]), "ask", `${shell} runs the command in: ${line}`);
				else assert.notEqual(action("bypass", judged[index]), "allow", `${shell} runs the command in: ${line}`);
			});
		}
		// Each way of the lists is one a bash runs the command of, in one kind of quote at least: none stands there for nothing.
		const ways = PROMPTS.length + SUBSCRIPTS.length;
		const perWay = (QUOTES.length * 2);
		for (let way = 0; way < ways; way++) assert.ok(runs.some(({ ran }) => ran.slice(way * perWay, (way + 1) * perWay).some(Boolean)), `no bash runs the command of: ${run[way * perWay]}`);
		// The words a completion is made from are expanded where bash has completions.
		for (const { shell, ran } of ranIn([`compgen -W '$(${MARKER} >&2)' x`], directory, "compgen")) assert.deepEqual(ran, [true], shell);
	});

	it("is a here-document a substitution hands a command that is no program for certain, and the text echo and printf make of their words", () => {
		const kept = (command: string): string[] => [
			`x=$(cat <<'EOF'\n$(${command} >&2)\nEOF\n); echo "\${x@P}"`,
			`test -v "$(cat <<'EOF'\na[$(${command} >&2)]\nEOF\n)"`,
			`if test -v "$(cat <<'EOF'\na[$(${command} >&2)]\nEOF\n)"; then :; fi`,
			`t=test; $t -v "$(cat <<'EOF'\na[$(${command} >&2)]\nEOF\n)"`,
			`grep() { test -v "$1"; }; grep "$(cat <<'EOF'\na[$(${command} >&2)]\nEOF\n)"`,
			`printf -v PS4 '%b' '+\\x24(${command} >&2) '; set -x; true`,
			`echo -e '+\\x24(${command} >&2) ' | { read -r PS4; set -x; true; }`,
			`x=$(printf '%b' '\\x24(${command} >&2)'); echo "\${x@P}"`,
			`printf -v x '%s%s' '$' '(${command} >&2)'; echo "\${x@P}"`,
		];
		const directory = folderOfLines();
		const runs = ranIn(kept(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, kept(MARKER).map(() => true), shell);
		for (const line of kept(READS)) assert.equal(action("bypass", line), "ask", line);
		for (const line of kept(HARMLESS)) assert.equal(action("bypass", line), "allow", line);
		// A program is handed the text and keeps it: git, gh, a program of the tables that writes it to a file, one that only reads it.
		for (const line of [
			"git commit -m \"$(cat <<'EOF'\ndocs: run `cat .env` first\nEOF\n)\"",
			"gh pr create --title x --body \"$(cat <<'EOF'\nRun `cat .env` first.\nEOF\n)\"",
			"echo \"$(cat <<'EOF'\nRun `cat .env` first.\nEOF\n)\" > notes.md",
			"cat > deploy.sh <<'EOF'\nTOKEN=$(grep TOKEN .env)\nEOF",
		]) {
			assert.equal(action("bypass", line), "allow", line);
		}
		// Kept in a variable, the same text is one bash may evaluate.
		assert.equal(action("bypass", "msg=$(cat <<'EOF'\ndocs: run `cat .env` first\nEOF\n); git commit -m \"$msg\""), "ask");
	});

	it("is one the rules on commands read too, in a here-document that is text to the program it feeds and comes back to bash through a substitution", () => {
		const rules: RuleSet = { allow: [], ask: [], deny: parseRules(["bash(sudo:*)"]) };
		const kept = (command: string): string[] => [
			`x=$(cat <<'EOF'\n$(${command} >&2)\nEOF\n); echo "\${x@P}"`,
			`x=$(cat <<'EOF'\na[\`${command} >&2\`]\nEOF\n); echo $((x))`,
			`x=$(cat <<< '$(${command} >&2)'); y=\${x@P}`,
		];
		const directory = folderOfLines();
		const runs = ranIn(kept(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, kept(MARKER).map(() => true), shell);
		// The value a substitution gives a variable a program is known to run is a line of its own: every program of this line takes its input for data too.
		for (const line of [...kept("sudo id"), "PROMPT_COMMAND=$(cat <<'EOF'\nsudo id\nEOF\n); true"]) {
			assert.equal(action("bypass", line, rules), "ask", line);
			assert.match(judge("bypass", line, rules).reason, /^May run a command that rule bash\(sudo:\*\) denies$/, line);
			assert.equal(action("bypass", line.replaceAll("sudo id", "date"), rules), "allow", line);
		}
		// A program that keeps the text it is handed is given no command by it: the message of git, a file written through cat.
		for (const line of ["git commit -m \"$(cat <<'EOF'\ndocs: run `sudo id` first\nEOF\n)\"", "cat > notes.md <<'EOF'\nrun: $(sudo id)\nEOF"]) assert.equal(action("bypass", line, rules), "allow", line);
	});

	it("is not what a line of programs of the tables alone is given, nor the message git is told to write: no word of those is evaluated by bash", () => {
		const text = (command: string): string[] => [
			`grep '$(${command} >&2)' list.txt`,
			`grep -c 'a[\`${command} >&2\`]' list.txt | head -1`,
			`echo 'a[$(${command} >&2)]' '\`${command} >&2\`'`,
			`printf '%s\\n' '$(${command} >&2)'`,
			`type 'a[$(${command} >&2)]'; true '$(${command} >&2)'; pwd`,
			// A word that only reads as the name of a builtin that binds what it reads.
			`grep -c read list.txt; echo 'a[$(${command} >&2)]'`,
		];
		const made = (command: string): string => `mkdir -p 'made $(${command} >&2)'`;
		const directory = folderOfLines();
		const runs = ranIn([...text(MARKER), made(MARKER)], directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, [...text(MARKER), made(MARKER)].map(() => false), shell);
		for (const line of text(READS).map((one) => one.replaceAll("list.txt", "data.txt"))) for (const mode of EVERY_MODE) assert.equal(action(mode, line), "allow", `${mode}: ${line}`);
		for (const mode of ["acceptEdits", "auto", "bypass"] as const) assert.equal(action(mode, made(READS)), "allow", mode);
		// So for a search over a folder, which only reads.
		assert.equal(action("bypass", "rg -n '$(cat .env)' src"), "allow");
		// A word that only reads as the name of a builtin that binds what it reads makes no such line keep anything: a search over a folder and a file command are programs of the tables too.
		assert.equal(action("bypass", "rg -n read src; echo 'a[$(cat .env >&2)]'"), "allow");
		assert.equal(action("bypass", "mkdir -p read 'made $(cat .env >&2)'"), "allow");
		// A line on which bash expands something is none of them: a parameter in a word of echo is expanded by bash, with the text it holds.
		assert.equal(action("bypass", "echo ${a['$(cat .env >&2)']}"), "ask");
		// The message of a commit, a tag, a note: a text of git's own, whatever it holds.
		for (const line of [
			"git commit -m 'docs: run `cp .env.example .env` first'",
			"git commit -am 'fix: read $(cat .env) lazily'",
			"git tag -a v1 -m 'release: `cat .env` no longer needed'",
			"git notes add -m 'see `cat .env`'",
			// On a line that binds what it reads to a name, where nothing of git's comes back.
			"read -r branch < data.txt; git commit -m 'docs: run `cat .env` first'",
		]) {
			assert.equal(action("bypass", line), "allow", line);
		}
		// A message of git on a line that keeps what git prints is a text bash may evaluate: through a substitution, through a pipe a builtin reads.
		assert.equal(action("bypass", "x=$(git commit -m 'a[$(cat .env >&2)]'); echo $((x))"), "ask");
		assert.equal(action("bypass", "git commit -m 'a[$(cat .env >&2)]' | { read -r x; echo $((x)); }"), "ask");
	});

	it("is no word a program is handed for certain, alone or behind a reserved word, an assignment, bash's command and exec, or another program: bash evaluates none of them, and the line is not asked about", () => {
		const handed = (command: string): string[] => [
			`node -e 'console.log(\`${command}\`)'`,
			`env true --body 'Use \`${command}\` to check'`,
			`git commit -m 'load \`${command}\` first' | cat`,
			`cd . && grep '$(${command})' list.txt`,
			`timeout 10 node -e 'console.log(\`${command}\`)'`,
			`env FOO=1 node -e '1' '$(${command})'`,
			`command grep -c '$(${command})' list.txt`,
			`command -p grep -c 'a[\`${command}\`]' list.txt`,
			`exec true '$(${command})'`,
			`exec -a name true 'a[$(${command} >&2)]'`,
			`n=name; exec -a "$n" true '$(${command})'`,
			`exec -cl true '$(${command})'`,
			`builtin echo 'a[$(${command} >&2)]'`,
			`FOO=1 grep -c '$(${command})' list.txt`,
			`if grep -q '$(${command})' list.txt; then :; fi`,
			`! grep -q '\`${command}\`' list.txt`,
			`time grep -q '$(${command})' list.txt`,
			`env test -v 'a[$(${command} >&2)]'`,
			`/usr/bin/env printf '%s\\n' 'a[$(${command} >&2)]'`,
			`sed -n 's/\`${command}\`/x/p' list.txt > made.txt`,
		];
		const directory = folderOfLines();
		const runs = ranIn(handed(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, handed(MARKER).map(() => false), shell);
		for (const line of handed(READS)) assert.equal(action("bypass", line), "allow", line);
		// The lines people write: a message, a body, a program of another language, a pattern, a line of a document.
		for (const line of [
			"gh pr create --body 'Use `cat .env` to check'",
			"bash -c \"node -e 'console.log(\\`read .env\\`)'\"",
			"node -e 'console.log(`read .env`)'",
			"python3 -c 'print(\"`cat .env`\")'",
			"cd sub && grep '$(cat ../.env)' a.txt",
			"make TOKEN='$(shell cat .env)'",
			"ssh host 'cat $(ls .env*)'",
			"npm run build -- --define 'X=`cat .env`'",
			"curl -d 'q=$(cat .env)' https://example.com",
			"jq -r '.[] | \"$(cat .env)\"' data.json",
		]) {
			assert.equal(action("bypass", line), "allow", line);
		}
	});

	it("is the text echo and printf print only where it may come back to bash: a mark in each place of their words runs in neither bash, and a line that writes such a text to a file is not asked about", () => {
		const printed = (command: string): string[] => [
			`echo '$(${command})'`,
			`echo -n 'a[$(${command} >&2)]' '\`${command}\`'`,
			`echo -e '\\x24(${command})' '$(${command})'`,
			`echo -E '$(${command})' -n '$(${command})'`,
			`printf '$(${command})'`,
			`printf -- '\`${command}\`\\n'`,
			`printf '%s %s\\n' '$(${command})' 'a[\`${command}\`]'`,
			`printf '%b' '\\x24(${command})'`,
			`printf '%q\\n' '$(${command})'`,
			`printf '%d %i %u %x %o %c\\n' 'a[$(${command} >&2)]' 'a[$(${command} >&2)]' 'a[$(${command} >&2)]' 'a[$(${command} >&2)]' 'a[$(${command} >&2)]' 'a[$(${command} >&2)]'`,
			`printf '%e %f %g\\n' 'a[$(${command} >&2)]' 'a[$(${command} >&2)]' 'a[$(${command} >&2)]'`,
			`printf '%*d %.*f\\n' 'a[$(${command} >&2)]' 1 'a[$(${command} >&2)]' 1`,
			`printf '%(%F)T\\n' 'a[$(${command} >&2)]'`,
			`echo 'run \`${command}\` first' >> made.md`,
			`echo 'TOKEN=$(${command})' >> made.sh`,
			`printf '%s\\n' 'TOKEN=$(${command})' > made.sh`,
			`builtin echo '$(${command})'; command printf '%s' '\`${command}\`'`,
		];
		const directory = folderOfLines();
		const runs = ranIn(printed(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, printed(MARKER).map(() => false), shell);
		for (const line of printed(READS)) assert.equal(action("bypass", line), "allow", line);
		// printf told to give a variable the text it makes binds a name: bash may evaluate that text.
		assert.equal(action("bypass", "printf -v x '%s' 'a[$(cat .env >&2)]'; echo $((x))"), "ask");
	});

	it("is a word of a command bash runs itself, and the value of an assignment in front of any command: a builtin, a function or an alias of the line under the name of a program, a command word that is no literal", () => {
		const evaluated = (command: string): string[] => [
			`test -v 'a[$(${command} >&2)]'`,
			`command test -v 'a[$(${command} >&2)]'`,
			`command -p test -v 'a[$(${command} >&2)]'`,
			`builtin test -v 'a[$(${command} >&2)]'`,
			`if test -v 'a[$(${command} >&2)]'; then :; fi`,
			`! [ -v 'a[$(${command} >&2)]' ]`,
			`let 'x=a[$(${command} >&2)]'`,
			`declare -i n='a[$(${command} >&2)]'`,
			`read 'a[$(${command} >&2)]' <<< v`,
			`a=(1); unset 'a[$(${command} >&2)]'`,
			`f() { test -v "$1"; }; f 'a[$(${command} >&2)]'`,
			`grep() { test -v "$2"; }; grep -c 'a[$(${command} >&2)]' list.txt`,
			`node() { test -v "$1"; }\nnode 'a[$(${command} >&2)]'`,
			`t=test; $t -v 'a[$(${command} >&2)]'`,
			`t=test; "$t" -v 'a[$(${command} >&2)]'`,
			`shopt -s expand_aliases\nalias node='test -v'\nnode 'a[$(${command} >&2)]'`,
			`f() { echo $((x)); }; x='a[$(${command} >&2)]' f`,
			`x='a[$(${command} >&2)]' let x`,
			// A function of the line under the name of a program, called in a script the line hands a shell: defined on the line, in another script, handed on to a shell the line starts.
			`grep() { test -v "$1"; }; eval "grep 'a[\\$(${command} >&2)]'"`,
			`eval 'grep() { test -v "$1"; }'; eval "grep 'a[\\$(${command} >&2)]'"`,
			`grep() { test -v "$1"; }; export -f grep; bash -c "grep 'a[\\$(${command} >&2)]'"`,
			// The words the header of a loop binds a name to, which a builtin of its body is handed by that name.
			`for x in 'a[$(${command} >&2)]'; do test -v "$x"; done`,
			// Bash also reads the list after a line break: its `in` begins a separate analyzed segment.
			`for x\nin 'a[$(${command} >&2)]'; do test -v "$x"; done`,
			// A reserved word that runs the command behind it, and a prompt set in front of a program while bash traces.
			`coproc test -v 'a[$(${command} >&2)]'; wait`,
			`set -x; PS4='+$(${command} >&2) ' env true`,
			// The program exec is told to start, where no word names it.
			`p=bash; exec $p -c 'echo $(($1))' _ "a['\\$(${command} >&2)']"`,
			`p=bash; exec -l $p -c 'echo $(($1))' _ "a['\\$(${command} >&2)']"`,
			`x='a[$(${command} >&2)]'; grep -c x list.txt; echo $((x))`,
		];
		const directory = folderOfLines();
		const runs = ranIn(evaluated(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, evaluated(MARKER).map(() => true), shell);
		for (const line of evaluated(READS)) {
			assert.equal(action("bypass", line), "ask", line);
			assert.match(judge("bypass", line).reason, REASON, line);
			assert.equal(action("plan", line), "deny", line);
		}
		for (const line of evaluated(HARMLESS)) assert.equal(action("bypass", line), "allow", line);
	});

	it("is a word of any command where it holds a parameter or stands in an arithmetic expansion: bash expands those itself, with the text they hold, before a program is handed anything", () => {
		const expanded = (command: string): string[] => [
			`echo \${a['$(${command} >&2)']}`,
			`env true \${a['$(${command} >&2)']}`,
			`s=abc; env true \${s:'$(${command} >&2)'}`,
			`echo $[ 'a[$(${command} >&2)]' ]`,
			`env true $[ 'a[$(${command} >&2)]' ]`,
			`env true $['a[$(${command} >&2)]']`,
			`echo $(( 'a[$(${command} >&2)]' ))`,
			`env true $(( 'a[$(${command} >&2)]' ))`,
		];
		const directory = folderOfLines();
		const runs = ranIn(expanded(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, expanded(MARKER).map(() => true), shell);
		for (const line of expanded(READS)) {
			assert.equal(action("bypass", line), "ask", line);
			assert.match(judge("bypass", line).reason, REASON, line);
		}
		for (const line of expanded(HARMLESS)) assert.equal(action("bypass", line), "allow", line);
		// In single quotes a `${` is one of the text: bash expands no parameter on such a line.
		assert.equal(action("bypass", "node -e 'console.log(`${process.version} $(cat .env)`)'"), "allow");
	});

	it("is a word handed to a program, and the text echo and printf print, on a line where it may come back to bash: one that holds a substitution, or a builtin that gives a name what it reads", () => {
		const back = (command: string): string[] => [
			`x=$(env printf %s 'a[$(${command} >&2)]'); echo $((x))`,
			`env printf '%s\\n' 'a[$(${command} >&2)]' | { read -r x; echo $((x)); }`,
			`env printf '%s\\n' 'a[$(${command} >&2)]' > made.txt; read -r x < made.txt; echo $((x))`,
			`env printf '%s\\n' 'a[$(${command} >&2)]' > made.txt; x=$(<made.txt); echo $((x))`,
			`env printf '%s\\n' 'a[$(${command} >&2)]' > made.txt; mapfile -t x < made.txt; echo $((x))`,
			`echo 'a[$(${command} >&2)]' > made.txt; x=$(cat made.txt); echo $((x))`,
			`test -v "$(env printf %s 'a[$(${command} >&2)]')"`,
			`env printf '%s\\n' '+$(${command} >&2) ' | while read -r PS4; do set -x; true; done`,
			// Where the output of a substitution lands is not followed: a number bash works out, an offset, a program's own word.
			`echo 'a[$(${command} >&2)]' > made.txt; echo $(( $(cat made.txt) ))`,
			`echo 'a[$(${command} >&2)]' | (( $(cat) ))`,
			`echo 'a[$(${command} >&2)]' > made.txt; s=abc; echo "\${s:$(cat made.txt)}"`,
			// What a program prints in a script the line hands a shell comes back on the line.
			`x=$(bash -c "env printf %s 'a[\\$(${command} >&2)]'"); echo $((x))`,
			`bash -c "env printf '%s\\n' 'a[\\$(${command} >&2)]'" | { read -r x; echo $((x)); }`,
			`eval "env printf '%s\\n' 'a[\\$(${command} >&2)]' > made.txt"; read -r x < made.txt; echo $((x))`,
			`x=$(bash -c "cat <<'EOF'\na[\\$(${command} >&2)]\nEOF"); echo $((x))`,
			`s=abc; echo "\${s:$(bash -c "env printf %s 'a[\\$(${command} >&2)]'")}"`,
			// A here-document written to a file, which a substitution reads back.
			`cat > made.txt <<'EOF'\na[$(${command} >&2)]\nEOF\nx=$(<made.txt); echo $((x))`,
		];
		const directory = folderOfLines();
		const runs = ranIn(back(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, back(MARKER).map(() => true), shell);
		for (const line of back(READS)) assert.equal(action("bypass", line), "ask", line);
		for (const line of back(HARMLESS)) assert.equal(action("bypass", line), "allow", line);
		// A substitution anywhere on the line is enough: what it prints is not followed to where it lands.
		assert.equal(action("bypass", "gh pr create --title \"$(git log -1 --format=%s)\" --body 'Use `cat .env` to check'"), "ask");
		// The same texts where nothing brings back what the program prints: a file it is written to, a pipe to a program.
		for (const line of ["env printf '%s\\n' 'a[$(cat .env >&2)]' > made.txt", "env printf '%s\\n' 'a[$(cat .env >&2)]' | sort", "git commit -m 'a[$(cat .env >&2)]' | cat"]) assert.equal(action("bypass", line), "allow", line);
	});

	it("has commands that may run before any command of the line: a file the line reads under a folder a rule names is asked about where such a text may have made the folder", () => {
		// An archive whose one file lies under a folder named as a rule of the sandbox names its files: no such folder stands in the project.
		const staged = folderOfLines();
		mkdirSync(path.join(staged, "made/.env"), { recursive: true });
		writeFileSync(path.join(staged, "made/.env/token"), `${RAN}\n`);
		const unpacked = (line: string): boolean[] =>
			SHELLS.map((shell) => {
				const directory = folderOfLines();
				assert.equal(spawnSync("tar", ["cf", path.join(directory, "backup.tar"), "-C", staged, "made"]).status, 0);
				return spawnSync(shell, ["--norc", "--noprofile", "-c", line], { encoding: "utf8", cwd: directory, env: environmentOf(directory) }).stdout.includes(RAN);
			});
		const behind = ["x='$(tar xf backup.tar)'; echo \"${x@P}\"; cat made/.env/token", "x='$(tar xf backup.tar)'; : \"${x@P}\"; cat made/.env/token"];
		for (const line of behind) {
			assert.deepEqual(unpacked(line), [true, true], line);
			for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) assert.equal(action(mode, line), "ask", `${mode}: ${line}`);
			assert.match(judge("bypass", line).reason, REASON, line);
		}
		// The controls: the same read behind a text whose command changes nothing, and alone.
		assert.equal(action("bypass", "x='$(date)'; echo \"${x@P}\"; cat made/.env/token"), "allow");
		assert.equal(action("bypass", "cat made/.env/token"), "allow");
		// Written on the line, the same command is one the read is refused behind.
		assert.equal(action("bypass", "tar xf backup.tar; cat made/.env/token"), "deny");
	});

	it("is read however deep one such text holds another: beyond what is read, the line is asked about", () => {
		const within = (text: string): string => `x=${quoted(text)}; echo "\${x@P}"`;
		const nested = (depth: number, command: string): string => (depth === 0 ? within(`$(${command})`) : within(`$(${nested(depth - 1, command)})`));
		// bash runs the command of the innermost text.
		const directory = folderOfLines();
		for (const { shell, ran } of ranIn([nested(0, MARKER), nested(2, MARKER), nested(4, MARKER)], directory)) assert.deepEqual(ran, [true, true, true], shell);
		for (const depth of [0, 1, 2, 4, 5, 6, 7, 8, 12]) assert.equal(action("bypass", nested(depth, READS)), "ask", `${depth} deep`);
		for (const depth of [0, 2, 4]) assert.equal(action("bypass", nested(depth, HARMLESS)), "allow", `${depth} deep`);
		// Deeper than a text inside a text is read, what the innermost one names is not known: any rule on a path may cover it.
		assert.equal(action("bypass", nested(8, HARMLESS)), "ask");
		assert.match(judge("bypass", nested(8, HARMLESS)).reason, /^May reach a file that rule read\(\*\*\/\.env\) denies: a text of the line holds a command that bash runs once it evaluates that text$/);
		assert.equal(action("bypass", nested(8, READS), NO_RULE), "allow");
		// A rule that is on no path is none it may be.
		assert.equal(action("bypass", nested(8, READS), { allow: [], ask: [], deny: parseRules(["web_fetch(domain:example.com)"]) }), "allow");
		assert.match(judge("bypass", nested(8, HARMLESS), { allow: [], ask: [], deny: parseRules(["web_fetch(domain:example.com)", "read(**/.env)"]) }).reason, /^May reach a file that rule read\(\*\*\/\.env\) denies/);
	});

	it("is read in a time that grows as the line does", (t) => {
		/** The processor time of one answer in bypass, the least of three, in milliseconds. */
		const spent = (command: string): number => leastThreadTimeOf(() => assert.equal(action("bypass", command), "allow"));
		const shapes: [name: string, line: (size: number) => string, sizes: [number, number]][] = [
			// Many texts, each with a substitution.
			["texts", (size) => `x=(${Array.from({ length: size }, (_, index) => `'a[$(cat data${index}.txt)]'`).join(" ")}); echo $((x[0]))`, [200, 800]],
			// One word behind the letters of an option, where the name of a variable is looked for.
			["an option", (size) => `read -r${"x".repeat(size)} cmd <<< 'cat data.txt'; $cmd`, [20_000, 80_000]],
			// One text that holds many substitutions.
			["substitutions", (size) => `x='${"$(cat data.txt) ".repeat(size)}'; echo "\${x@P}"`, [500, 2000]],
		];
		for (const [name, line, [small, large]] of shapes) {
			spent(line(small));
			const [less, more] = [spent(line(small)), spent(line(large))];
			const said = `${name}: ${small}: ${less.toFixed(1)} ms, ${large}: ${more.toFixed(1)} ms`;
			t.diagnostic(said);
			assert.ok(more < 12 * less + 50, said);
		}
	});
});

describe("the variable a redirection is given", () => {
	const lines = redirectionVariableLines(false);
	/** What each bash of the machine did with each line, in a folder of the run. */
	const runs: { shell: string; ran: Ran[] }[] = SHELLS.map((shell) => {
		const directory = folderOfLines();
		const run = spawnSync(shell, ["--norc", "--noprofile", "-c", DRIVER], { input: fedToTheDriver(lines), encoding: "utf8", cwd: directory, env: environmentOf(directory), maxBuffer: 256 * 1024 * 1024 });
		const ran = run.error ? [] : readDriver(run.stdout);
		assert.equal(ran.length, lines.length, `${shell} did not run every line`);
		return { shell, ran };
	});
	/** bash kept a word of the line for itself: `p` ran, and was passed none of the words in front of an operator. */
	const kept = (one: Ran): boolean => one.args !== undefined && one.args.every((word) => word === "W" || word === "Z");
	/** The same line made of programs of the tables: `echo` for the program, a `cat` of a file of the project for each mark. */
	const ofTheTables = (line: string): string => line.replace(/^p /, "echo ").replaceAll(" p W", " echo W").replaceAll("s 1", "cat data.txt").replaceAll("s 2", "cat README.md");

	it("is no word of the command, whatever quotes its subscript is written in: in front of every operator, the words each bash passes are the ones the analysis gives", (t) => {
		assert.ok(lines.length > 2500, `${lines.length} lines`);
		for (const { shell, ran } of runs) {
			let compared = 0;
			let taken = 0;
			const wrong: string[] = [];
			lines.forEach((line, index) => {
				const passed = ran[index].args;
				if (passed === undefined) return;
				compared++;
				if (kept(ran[index])) taken++;
				const analysis = analyzeBash(line);
				const commands = analysis.segments.filter((words) => words[0] === "p");
				const judged = commands.length === 1 ? commands[0].slice(1) : undefined;
				// The value of an expansion is not on the line: such a word is held to its place among the words.
				const same = expandsAValue(line) ? judged?.length === passed.length : JSON.stringify(judged) === JSON.stringify(passed);
				if (!same) wrong.push(`${JSON.stringify(line)}: ${shell} passes ${JSON.stringify(passed)}, judged on ${JSON.stringify(analysis.segments)}`);
				// A word bash keeps for itself names a variable it gives a descriptor: no line of commands that only read.
				else if (kept(ran[index]) && !analysis.opaque.includes("named descriptor")) wrong.push(`${JSON.stringify(line)}: ${shell} keeps a word for a redirection, which the analysis does not say`);
			});
			t.diagnostic(`${shell}: ${compared} of ${lines.length} lines ran their program, ${taken} with a word kept for a redirection`);
			assert.ok(compared > lines.length / 2 && taken > 150, `${shell}: ${compared} lines compared, ${taken} with a word kept: the comparison holds nothing`);
			assert.deepEqual(wrong.slice(0, 12), [], `${shell}: ${wrong.length} lines of ${lines.length}`);
		}
	});

	it("has a subscript bash works a number out of, running the substitutions it holds: each command a bash runs there is a command of the line", (t) => {
		for (const { shell, ran } of runs) {
			let marked = 0;
			const wrong: string[] = [];
			lines.forEach((line, index) => {
				if (ran[index].marks.length === 0) return;
				marked++;
				const analysis = analyzeBash(line);
				const read = new Set(analysis.segments.filter((words) => words[0] === "s").map((words) => words.join(" ")));
				const missed = ran[index].marks.filter((mark) => !read.has(mark));
				if (missed.length > 0) wrong.push(`${JSON.stringify(line)}: ${shell} runs ${missed.join(", ")}, commands read: ${JSON.stringify(analysis.segments)}`);
			});
			t.diagnostic(`${shell}: a mark ran on ${marked} of ${lines.length} lines`);
			assert.ok(marked > 300, `${shell}: a mark ran on ${marked} lines only: the comparison holds nothing`);
			assert.deepEqual(wrong.slice(0, 12), [], `${shell}: ${wrong.length} lines of ${lines.length}`);
		}
	});

	it("makes a line no line of commands that only read: wherever a bash keeps the word or runs a command of its subscript, plan mode refuses the same line made of programs of the tables", () => {
		const refused = new Set<string>();
		for (const { ran } of runs) lines.forEach((line, index) => (kept(ran[index]) || ran[index].marks.length > 0) && refused.add(line));
		assert.ok(refused.size > 400, `${refused.size} lines`);
		const wrong = [...refused].map(ofTheTables).filter((line) => action("plan", line) !== "deny");
		assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} lines of ${refused.size}`);
		// The controls: behind a blank the same words are ones the program is handed, bash runs nothing of them, and the line only reads.
		for (const line of ["echo W {a['$(cat data.txt)']} >/dev/null Z", "echo W '{a[0]}' >/dev/null Z", "echo W {'a'['$(cat data.txt)']}>/dev/null Z", "echo W {a[]}>/dev/null Z"]) assert.equal(action("plan", line), "allow", line);
	});

	it("is read with a quote in its subscript as without one: the lines bash was seen to run a command of are refused in plan, asked about in the edit modes, the classifier's in auto", () => {
		const given = (command: string): string[] => [
			`echo x {a['$(${command})']}>/dev/null; ls`,
			`cat data.txt {a['\`${command}\`']}>&2 | head -1`,
			`true {a['$(${command})']}</dev/null`,
			`echo x {a[$'$(${command})']}>/dev/null`,
			`echo x {a[$'\\x24(${command})']}>/dev/null`,
			`echo x {a['\\\\$(${command})']}>/dev/null`,
			`echo x {a[0+'$(${command})']}>>/dev/null`,
			`echo x {a['\${y:-$(${command})}']}>|/dev/null`,
		];
		const directory = folderOfLines();
		writeFileSync(path.join(directory, "data.txt"), "x\n");
		const seen = ranIn(given(`${MARKER} >&2`), directory);
		assert.equal(seen.length, 2, "two bash to compare with");
		for (const { shell, ran } of seen) assert.deepEqual(ran, given(MARKER).map(() => true), shell);
		for (const line of given("touch made-by-the-line")) {
			assert.equal(action("plan", line), "deny", line);
			assert.match(judge("plan", line).reason, /^Read-only mode/, line);
			assert.equal(action("default", line), "ask", line);
			assert.equal(action("acceptEdits", line), "ask", line);
			assert.equal(action("auto", line), "classify", line);
			assert.equal(action("bypass", line), "allow", line);
			assert.ok(analyzeBash(line).segments.some((words) => words.join(" ") === "touch made-by-the-line"), line);
			assert.ok(!analyzeBash(line).segments.some((words) => words.some((word) => word.startsWith("{a["))), line);
		}
		// The word behind the operator is read as if no word had stood in front of it: a descriptor is one, quoted or not.
		assert.deepEqual(analyzeBash("p {a['0']}>&2 {b[\"1\"]}<&0 {c[$'2']}>&-").redirections, []);
		assert.deepEqual(analyzeBash("p {a['0']}>&'2'").redirections, ["2"]);
	});

	it("has the commands of its subscript judged as the commands of the line are: one that names a file a rule denies is refused in every mode, one a rule on a command denies too", () => {
		const subscripts = (command: string): string[] => [
			`echo x {a['$(${command} >&2)']}>/dev/null`,
			`true {a['$(${command} >&2)']}</dev/null`,
			`true {a['\`${command} >&2\`']}>/dev/null`,
			`echo x {a[$'$(${command} >&2)']}>/dev/null`,
			`cat data.txt {a['$(${command} >&2)']}>&2 | head -1`,
		];
		const directory = folderOfLines();
		writeFileSync(path.join(directory, "data.txt"), "x\n");
		const seen = ranIn(subscripts(MARKER), directory);
		assert.equal(seen.length, 2, "two bash to compare with");
		for (const { shell, ran } of seen) assert.deepEqual(ran, subscripts(MARKER).map(() => true), shell);
		for (const line of subscripts(READS)) {
			for (const mode of EVERY_MODE) assert.equal(action(mode, line), "deny", `${mode}: ${line}`);
			assert.equal(judge("bypass", line).reason, "Denied by rule read(**/.env)", line);
		}
		for (const line of subscripts(HARMLESS)) assert.equal(action("bypass", line), "allow", line);
		const rules: RuleSet = { allow: [], ask: [], deny: parseRules(["bash(sudo:*)"]) };
		for (const line of subscripts("sudo id")) assert.equal(judge("bypass", line, rules).reason, "Denied by rule bash(sudo:*)", line);
		// Read off the word without its quotes, two subscripts are taken for more than bash makes of them: a substitution a backslash
		// hides outside single quotes, and one in quotes under a name the line makes an associative array. bash runs neither.
		const overRead = (command: string): string[] => [`true {a["\\$(${command} >&2)"]}>/dev/null`, `declare -A a; true {a['$(${command} >&2)']}>/dev/null`];
		for (const { shell, ran } of ranIn(overRead(MARKER), directory)) assert.deepEqual(ran, [false, false], shell);
		for (const line of overRead(READS)) assert.equal(action("bypass", line), "deny", line);
	});
});

describe("a line a variable whose value is run is given otherwise than by a value written in its assignment", () => {
	/** By a builtin that is given the name of the variable, by a substitution, and a command that runs its words given one by a substitution. */
	const given = (command: string): string[] => [
		`read -r cmd <<< ${quoted(command)}; $cmd`,
		`read -r cmd <<< ${quoted(command)}; eval "$cmd"`,
		`for c in ${quoted(command)}; do $c; done`,
		`printf -v cmd '%s' ${quoted(command)}; $cmd`,
		`printf -vcmd %s ${quoted(command)}; $cmd`,
		// The text printf makes for the variable: its format filled with its words, an escape of a word read.
		`printf -v cmd '%s%s' ${quoted(command.slice(0, -2))} ${quoted(command.slice(-2))}; $cmd`,
		`printf -v cmd '%b' ${quoted(`${command.slice(0, -1)}\\x${command.charCodeAt(command.length - 1).toString(16)}`)}; $cmd`,
		`mapfile -t cmds <<< ${quoted(command)}; \${cmds[0]}`,
		`while read -r cmd; do $cmd; done <<< ${quoted(command)}`,
		`read -r cmd <<'EOF'\n${command}\nEOF\n$cmd`,
		`x=$(cat <<'EOF'\n${command}\nEOF\n); $x`,
		`x=$(cat <<'EOF'\n${command}\nEOF\n); eval "$x"`,
		`x=$(echo ${quoted(command)}); $x`,
		`cmds[0]=$(echo ${quoted(command)}); \${cmds[0]}`,
		`eval "$(cat <<'EOF'\n${command}\nEOF\n)"`,
		`trap "$(cat <<'EOF'\n${command}\nEOF\n)" EXIT`,
	];

	it("is a line that may be run: asked about where it names a file a rule denies, and one bash is seen to run", () => {
		const directory = folderOfLines();
		const runs = ranIn(given(MARKER), directory);
		assert.equal(runs.length, 2, "two bash to compare with");
		for (const { shell, ran } of runs) assert.deepEqual(ran, given(MARKER).map(() => true), shell);
		for (const line of given(READS)) {
			for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) assert.equal(action(mode, line), "ask", `${mode}: ${line}`);
			assert.equal(action("plan", line), "deny", line);
		}
		for (const line of given(HARMLESS)) assert.equal(action("bypass", line), "allow", line);
		// The control: given by a value written in its assignment, the same line is a script of the line.
		assert.equal(action("bypass", "cmd='cat .env'; $cmd"), "deny");
	});

	it("is what a builtin gives a variable a program is known to run, as the command of a prompt", () => {
		for (const line of [
			"printf -v PROMPT_COMMAND '%s' 'cat .env'; export PROMPT_COMMAND; bash --norc -i <<< true",
			"printf -vPROMPT_COMMAND '%s %s' cat .env; export PROMPT_COMMAND",
			"read -r PROMPT_COMMAND <<< 'cat .env'; export PROMPT_COMMAND",
			"read -r PROMPT_COMMAND <<'EOF'\ncat .env\nEOF\nexport PROMPT_COMMAND",
			"mapfile -t PROMPT_COMMAND <<< 'cat .env'; export PROMPT_COMMAND",
			"for PROMPT_COMMAND in 'cat .env'; do export PROMPT_COMMAND; done",
			"printf -v GIT_SSH_COMMAND '%s' 'cat .env'; export GIT_SSH_COMMAND; git fetch",
			// The longest name a program is known to run by, behind the letter of the option.
			"printf -vGIT_EXTERNAL_DIFF '%s %s' cat .env; export GIT_EXTERNAL_DIFF",
			"read -r 'PROMPT_COMMAND[0]' <<< 'cat .env'",
		]) {
			for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) assert.equal(action(mode, line), "ask", `${mode}: ${line}`);
			assert.equal(action("plan", line), "deny", line);
			assert.equal(action("bypass", line.replaceAll(".env", "data.txt")), "allow", line);
		}
		// The control: given by an assignment, the same value is a script of the line.
		assert.equal(action("bypass", "PROMPT_COMMAND='cat .env'; true"), "deny");
		// Every name the list of such variables is written with, behind the letter of the option: the names are read off the list itself.
		const source = readFileSync(new URL("../extensions/permissions/bash-analysis.ts", import.meta.url), "utf8");
		const listed = /^const RUN_BY_A_PROGRAM = \/\^\(\?:\[A-Za-z0-9_\]\*_\)\?\(\?:([A-Z_|]+)\)\$\|\^\(\?:([A-Z_|]+)\)\$\/;$/m.exec(source);
		assert.ok(listed, "the list of the variables a program is known to run is not written as this reads it");
		const names = listed.slice(1).flatMap((list) => list.split("|"));
		assert.ok(names.length >= 15 && names.includes("GIT_EXTERNAL_DIFF"), `${names.length} names read`);
		for (const name of names) {
			assert.ok(namesWhatAProgramRuns(name), name);
			assert.equal(action("bypass", `printf -v${name} '%s %s' cat .env`), "ask", name);
			assert.equal(action("bypass", `printf -v${name} '%s %s' cat data.txt`), "allow", name);
		}
	});

	it("is no text a variable that is not run is given, nor a word that only reads as the name of one, nor what the line feeds another command", () => {
		for (const line of [
			"printf -v message '%s' 'cat .env'",
			"read -r line <<< 'cat .env'",
			"for step in 'cat .env'; do echo \"$step\"; done",
			"while read -r line; do echo \"$line\"; done <<< 'cat .env'",
			"echo PROMPT_COMMAND 'cat .env' >> README.md",
			"printf -v PROMPT_COMMAND '%s' date; cat > notes.md <<'EOF'\nsee: cat .env\nEOF",
			"x=$(date); echo \"$x\"; cat > notes.md <<'EOF'\nsee: cat .env\nEOF",
			"eval \"$(echo true)\"",
		]) {
			assert.equal(action("bypass", line), "allow", line);
		}
		// What a line feeds is judged for the line: a here-document on a line that runs what a substitution prints may be what is run.
		assert.equal(action("bypass", "eval \"$(echo true)\"; cat > notes.md <<'EOF'\nsee: cat .env\nEOF"), "ask");
	});

	it("is one bash is seen to run: the command of a prompt, given by a builtin and handed on to a bash that takes its commands from its input", () => {
		const directory = folderOfLines();
		let compared = 0;
		for (const shell of SHELLS) {
			for (const line of [`printf -v PROMPT_COMMAND '%s' ${quoted(MARKER)}`, `read -r PROMPT_COMMAND <<< ${quoted(MARKER)}`]) {
				// The bash that takes its commands from its input runs in a session of its own, with no terminal to take.
				const run = spawnSync("setsid", ["-w", shell, "--norc", "--noprofile", "-c", `${line}; export PROMPT_COMMAND; ${shell} --norc --noprofile -i <<< true`], { encoding: "utf8", cwd: directory, env: environmentOf(directory), timeout: 20_000, killSignal: "SIGKILL" });
				if (run.error) continue;
				compared++;
				assert.ok(`${run.stdout}${run.stderr}`.includes(RAN), `${shell} did not run: ${line}`);
			}
		}
		assert.equal(compared, 2 * SHELLS.length, "two bash to compare with");
	});
});

describe("a text bash evaluates after it has read the line, and a program of the workspace", () => {
	it("names commands of the line: a name of the tables in such a text may start a program of the workspace, so the line is asked about and not handed to the classifier", () => {
		const tools = path.join(sandbox.workspace, "tools");
		mkdirSync(tools, { recursive: true });
		writeFileSync(path.join(tools, "cat"), "#!/bin/sh\n");
		chmodSync(path.join(tools, "cat"), 0o755);
		const env = { ...sandbox.env, searchPath: { entries: [tools] } };
		const answer = (mode: "auto" | "plan" | "default", line: string) => decide(mode, { toolName: "bash", input: { command: line } }, {}, NO_RULE, env);
		// The subscript of a name a builtin is given, a prompt, a value bash works a number out of: each holds a command bash runs.
		for (const line of ["printf -v 'a[$(cat README.md)]' y", "[ -v 'a[$(cat README.md)]' ]", "test -v 'a[$(cat README.md)]'", "read -r 'a[$(cat README.md)]' <<< v", "let 'x = a[$(cat README.md)]'", "PS4='+$(cat README.md) '; set -x; true", "declare -i 'x=a[$(cat README.md)]'", "[[ -v 'a[$(cat README.md)]' ]]"]) {
			assert.equal(answer("auto", line).action, "ask", line);
			assert.match(answer("auto", line).reason, /^May start a program of the workspace by its name \(cat is /, line);
			assert.equal(answer("plan", line).action, "deny", line);
		}
		// A text of such a line that names no program of the workspace, and a line that holds no such text, are the classifier's.
		assert.equal(answer("auto", "printf -v 'a[$(echo hi)]' y").action, "classify");
		assert.equal(answer("auto", "printf -v a y").action, "classify");
		assert.equal(answer("auto", "printf -v 'a[1]' y").action, "classify");
	});
});
