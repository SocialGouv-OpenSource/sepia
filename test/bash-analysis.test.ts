import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { threadTime } from "./fixtures/thread-time.ts";
import {
	analyzeBash,
	behindOneOf,
	commandForms,
	directorySearch,
	isFileCommand,
	isReadOnlyInvocation,
	linkTargets,
	MOST_LAST_OPERANDS_OF_A_LINK,
	onlyReadsWhatItCopies,
	pathArguments,
	possibleCommands,
	runByFind,
	transferRead,
	UNKNOWN_GIT_SUBCOMMAND,
	withItsScripts,
} from "../extensions/permissions/bash-analysis.ts";

const words = (command: string): string[] => {
	const { segments } = analyzeBash(command);
	assert.equal(segments.length, 1, `expected one simple command in: ${command}`);
	return segments[0];
};

describe("analyzeBash", () => {
	it("splits on every command separator", () => {
		const { segments, opaque } = analyzeBash("git status && git diff | head -n 5; ls || true\npwd");
		assert.deepEqual(segments, [["git", "status"], ["git", "diff"], ["head", "-n", "5"], ["ls"], ["true"], ["pwd"]]);
		assert.deepEqual(opaque, []);
	});

	it("keeps separators inside quotes as text", () => {
		assert.deepEqual(words(`echo "a;b" 'c|d' e\\ f`), ["echo", "a;b", "c|d", "e f"]);
	});

	it("keeps an empty quoted argument", () => {
		assert.deepEqual(words(`grep "" file`), ["grep", "", "file"]);
	});

	for (const [command, construct] of [
		["echo $(whoami)", "command substitution"],
		["echo `whoami`", "command substitution"],
		['echo "$(whoami)"', "command substitution"],
		["cat $HOME/.ssh/id_rsa", "variable expansion"],
		["cat a > b", "redirection"],
		["cat a >> b", "redirection"],
		["cat <<EOF", "here-document"],
		["diff <(ls a) <(ls b)", "process substitution"],
		["sleep 5 &", "background job"],
		["(cd /tmp; ls)", "grouping"],
		["rm file.{a,b}", "brace expansion"],
		['echo "unterminated', "unterminated quote"],
	] as const) {
		it(`flags ${construct} in: ${command}`, () => {
			assert.ok(analyzeBash(command).opaque.includes(construct), JSON.stringify(analyzeBash(command)));
		});
	}

	for (const command of ["ls 2>/dev/null", "make 2>&1", "ls >/dev/null", "ls &>/dev/null", "ls > /dev/null 2>&1"]) {
		it(`treats the redirection as harmless in: ${command}`, () => {
			assert.deepEqual(analyzeBash(command).opaque, []);
		});
	}

	it("does not expand inside single quotes", () => {
		assert.deepEqual(analyzeBash("echo '$HOME `x` $(y)'").opaque, []);
	});
});

describe("the order a line runs its commands in", () => {
	const IN_ORDER = [
		"rm -rf later && ln -s stash later",
		"a; b | c || d",
		"if a; then b; elif c; then d; else e; fi",
		"case $x in a) b;; c|d) e;; esac",
		"( a; b ); c",
		"{ a; b; }; c",
		"echo $(a; b) `c`",
		"a 2>&1 | b",
		"a &> log; a >& log; a 2>&1; a >&2; a <&0",
		"a && b || c",
		"x=1 a",
		"echo for while until select function coproc",
		"echo 'f() { a; }' '&' \\& \"<(a)\"",
		"[[ a && b ]] && c",
		"time ( a )",
		"! ( a )",
		"if ( a ); then ( b ); fi",
		"a=(b c); d",
		"echo $((1 + 2)) $(( $(a) * 2 ))",
		"cat <<EOF\nfor a & b\nEOF",
		"bash -c 'a; b'",
	];
	/** The commands of a line that hold a word, among its segments with the scripts it hands a shell. */
	const holding = (line: string, word: string): boolean[] => withItsScripts(analyzeBash(line)).segments.map((words) => words.includes(word));
	/** Whether, on a line, a command that holds one word may start before a command that holds another has ended. */
	const mayStartBefore = (line: string, first: string, second: string): boolean => {
		const behind = behindOneOf(withItsScripts(analyzeBash(line)), holding(line, first));
		return holding(line, second).some((holds, index) => holds && behind[index]);
	};
	const segmentsOf = (line: string): string => JSON.stringify(analyzeBash(line).segments);

	it("is the order they are written in for commands one after the other, in a pipe, a group, a condition or a branch", () => {
		for (const line of IN_ORDER) {
			const analysis = withItsScripts(analyzeBash(line));
			// Each segment runs once, where it stands: what is written before it may run before it, and nothing else.
			analysis.segments.forEach((_, index) => assert.deepEqual([analysis.order.until[index], analysis.order.beside[index]], [index, Number.POSITIVE_INFINITY], line));
			analysis.segments.forEach((_, marked) => {
				const behind = behindOneOf(analysis, analysis.segments.map((_words, index) => index === marked));
				assert.deepEqual(behind, analysis.segments.map((_words, index) => index > marked), line);
			});
		}
	});

	it("runs the commands of a loop again, each behind every one of them and itself, and none behind what is written behind the loop", () => {
		for (const line of [
			"x; for i in 1 2; do a; b; done; c",
			"x; for i; do a; b; done; c",
			"x; for ((i = 0; i < 3; i++)); do a; b; done; c",
			"x; select i in 1 2; do a; b; done; c",
			"x; while a; do b; done; c",
			"x; until a; do b; done; c",
			"x; if y; then while a; do b; done; fi; c",
			"x; { until a; do b; done; }; c",
			"x; ! while a; do b; done; c",
			"x; y && while a; do b; done; c",
			"x; while a\ndo b\ndone\nc",
			"x; for i in 1 2; do while a; do b; done; done; c",
			"x; for i in 1; do a; b; done | c",
			"x; for i in 1; do a; b; done > out; c",
		]) {
			assert.equal(mayStartBefore(line, "b", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "a"), true, line);
			assert.equal(mayStartBefore(line, "b", "b"), true, line);
			assert.equal(mayStartBefore(line, "c", "a"), false, line);
			assert.equal(mayStartBefore(line, "c", "b"), false, line);
			assert.equal(mayStartBefore(line, "a", "x"), false, line);
			assert.equal(mayStartBefore(line, "x", "x"), false, line);
			assert.equal(mayStartBefore(line, "x", "b"), true, line);
		}
		// A loop inside a loop runs again with it, and what is written behind the inner one in the outer one may start before it.
		assert.equal(mayStartBefore("x; for i in 1 2; do while a; do b; done; d; done; c", "d", "b"), true);
		assert.equal(mayStartBefore("x; for i in 1 2; do while a; do b; done; d; done; c", "c", "d"), false);
		assert.equal(mayStartBefore("x; while y; do z; while a; do b; done; d; done; c", "d", "b"), true);
		assert.equal(mayStartBefore("x; while y; do z; while a; do b; done; d; done; c", "c", "d"), false);
		// A text bash reads a second time once it has found where `$((` ends: its commands are read twice, and stand among each other the same way both times.
		const twice = analyzeBash("echo $(( while a; do b; done ) # c\n)");
		const read = twice.segments.flatMap((words, index) => (words.includes("b") ? [twice.order.until[index] > index] : []));
		assert.deepEqual(read, [true, true]);
		// In a substitution, and in a script the line hands a shell.
		for (const line of ["echo $(for i in 1; do a; done)", "bash -c 'while a; do b; done'", "cat <<EOF\n$(while a; do b; done)\nEOF", "eval 'for i in 1 2; do a; done'; c"]) assert.equal(mayStartBefore(line, "a", "a"), true, line);
		assert.equal(mayStartBefore("bash -c 'a; b'", "b", "a"), false);
	});

	it("expands the words of a for and of a select once, before what the loop runs again", () => {
		for (const line of ["for i in $(h); do a; done", "select i in $(h); do a; done", "for i in `h`; do a; done"]) {
			assert.equal(mayStartBefore(line, "a", "h"), false, line);
			assert.equal(mayStartBefore(line, "h", "h"), false, line);
			assert.equal(mayStartBefore(line, "h", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "a"), true, line);
		}
		// The commands of the condition of a while run again with it.
		assert.equal(mayStartBefore("while x $(h); do a; done", "a", "h"), true);
		assert.equal(mayStartBefore("while x $(h); do a; done", "h", "h"), true);
	});

	it("takes a loop no word ends for one that runs to the end of the list it stands in", () => {
		for (const line of ["while a; do b; c", "for i in 1 2; { a; b; }; c", "echo $(while a; do b; c) d", "( while a; do b; c ); d"]) {
			assert.equal(mayStartBefore(line, "c", "b"), true, line);
			assert.equal(mayStartBefore(line, "b", "b"), true, line);
		}
		// It ends with the substitution or the subshell it stands in.
		assert.equal(mayStartBefore("echo $(while a; do b; c) d; e", "e", "b"), false);
		assert.equal(mayStartBefore("( while a; do b; c ); d", "d", "b"), false);
		// A word that ends a loop where bash reads no reserved word ends none.
		assert.equal(mayStartBefore("while a; do b; echo done; c; done", "c", "b"), true);
		assert.equal(mayStartBefore("for i in done; do b; c; done", "c", "b"), true);
	});

	it("takes what & puts in the background for a job: what is written behind it may start before it has ended, and it is not behind itself", () => {
		for (const line of [
			"x; a & c",
			"x; a &\nc",
			"x; y && a & c",
			"x; a | y & c",
			"x; { a; y; } & c",
			"x; ( a; y ) & c",
			"x; if y; then a; fi & c",
			"x; while y; do a; break; done & c",
			"x; { a & }; c",
			"x; ( a & ); c",
			"x; if y; then a & fi; c",
		]) {
			assert.equal(mayStartBefore(line, "c", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "c"), true, line);
			assert.equal(mayStartBefore(line, "x", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "c"), false, line);
		}
		// The whole list in front of the & is the job, and its commands keep their order.
		for (const line of ["y && a & c", "{ y; a; } & c", "( y; a ) & c", "y | a & c"]) {
			assert.equal(mayStartBefore(line, "c", "y"), true, line);
			assert.equal(mayStartBefore(line, "a", "y"), false, line);
			assert.equal(mayStartBefore(line, "y", "y"), false, line);
		}
		// A list written before the one the & ends is no part of the job.
		for (const line of ["y; a & c", "y\na & c", "{ y; }; a & c", "if y; then z; fi; a & c", "case v in y) z;; esac; a & c"]) assert.equal(mayStartBefore(line, "c", "y"), false, line);
		// A brace where bash reads no reserved word ends no group, and a list starts behind the pattern of a branch, inside a substitution and inside a subshell.
		assert.equal(mayStartBefore("{ a; echo }; y; } & c", "c", "a"), true);
		assert.equal(mayStartBefore("case v in v) a & c;; esac", "c", "case"), false);
		assert.equal(mayStartBefore("y $(z) $(a & c)", "c", "z"), false);
		assert.equal(mayStartBefore("z && ( a & c )", "c", "z"), false);
		// The words of an array are no list of their own: a substitution among them runs in the job of the command.
		assert.equal(mayStartBefore("x=(\n$(a)\n) y & c", "c", "a"), true);
		assert.equal(mayStartBefore("x=($(a) ; z) y & c", "c", "a"), true);
		// Of two jobs one inside the other, what is written behind the inner one may start before it has ended.
		assert.equal(mayStartBefore("{ a & y; } & c", "y", "a"), true);
		// A job alone is behind nothing, and two jobs may each start before the other has ended.
		assert.equal(mayStartBefore("a &", "a", "a"), false);
		assert.equal(mayStartBefore("a & c &", "c", "a"), true);
		assert.equal(mayStartBefore("a & c &", "a", "c"), true);
		// In a script the line hands a shell.
		assert.equal(mayStartBefore("sh <<'EOF'\na & c\nEOF", "c", "a"), true);
		// `&` in a redirection, in a condition and in what bash works a number out of starts no job.
		for (const line of ["a &> log; c", "a >& log; c", "a 2>&1; c", "[[ a && b ]]; c", "a $((1 & 2)); c", "a |& b; c"]) assert.equal(mayStartBefore(line, "c", "a"), false, line);
	});

	it("takes a coprocess and what stands in a process substitution for a job", () => {
		for (const line of ["x; coproc a; c", "x; coproc { a; }; c", "x; coproc NAME { a; }; c", "x; coproc ( a ); c", "x; coproc if y; then a; fi; c", "x; c <(a)", "x; y <(a); c", "x; y > >(a); c", "x; y < <(a); c", "x; cat a<(a)b; c"]) {
			assert.equal(mayStartBefore(line, "c", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "a"), false, line);
			assert.equal(mayStartBefore(line, "a", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "x"), false, line);
		}
		// The command a process substitution stands in is no part of the job.
		assert.equal(mayStartBefore("y <(a); c", "c", "y"), false);
		// A coprocess is the command behind the word, and no more; the commands of a group it runs keep their order.
		assert.equal(mayStartBefore("coproc a; y; c", "c", "y"), false);
		assert.equal(mayStartBefore("coproc { a; }; y; c", "c", "y"), false);
		assert.equal(mayStartBefore("coproc { a; y; }; c", "y", "a"), false);
		assert.equal(mayStartBefore("echo coproc; a; c", "c", "a"), false);
	});

	it("takes the body of a function for one that runs again, from where it is defined until the line ends", () => {
		for (const line of [
			"x; f() { a; b; }; f; c",
			"x; f () { a; b; }; c; f",
			"x; f()\n{\na\nb\n}\nc",
			"x; function f { a; b; }; f; c",
			"x; function f() { a; b; }; c",
			"x; function f\n{ a; b; }; c",
			"x; f() ( a; b ); c",
			"x; f() if y; then a; b; fi; c",
			"x; f() for i in 1; do a; b; done; c",
			"x; f() while y; do a; b; done; c",
			"x; f() case v in v) a; b;; esac; c",
			"x; f() { g() { a; b; }; g; }; c",
		]) {
			assert.equal(mayStartBefore(line, "c", "a"), true, line);
			assert.equal(mayStartBefore(line, "b", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "c"), true, line);
			assert.equal(mayStartBefore(line, "a", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "c"), false, line);
		}
		// A condition for a body: every command from there on is read as the body.
		assert.equal(mayStartBefore("x; f() [[ -n $(a) ]]; c", "c", "a"), true);
		assert.equal(mayStartBefore("x; f() [[ -n $(a) ]]; c", "a", "x"), false);
		// In a script the line hands a shell, and in a substitution.
		assert.equal(mayStartBefore("bash -c 'f() { a; }; f; c'", "c", "a"), true);
		assert.equal(mayStartBefore("echo $(f() { a; }; f; c)", "c", "a"), true);
		// A parenthesis that holds something defines no function bash reads, and what follows it is no body.
		for (const line of ["ls !(y); a; c", "echo (y); a; c", "x=(y); a; c", "(y); { a; }; c", "echo (y) { a; }; c"]) assert.equal(mayStartBefore(line, "c", "a"), false, line);
		// One compound command is the body: the next one is a command of the line.
		assert.equal(mayStartBefore("f() { a; }; { y; }; c", "c", "y"), false);
		assert.equal(mayStartBefore("f() ( a ); { y; }; c", "c", "y"), false);
		// A compound command behind a command that follows the name is no body either.
		assert.equal(mayStartBefore("function f; y; { a; }; c", "c", "a"), false);
		assert.equal(mayStartBefore("f() y; { a; }; c", "c", "a"), false);
	});

	it("puts the commands in the body of a here-document in front of the command it feeds, behind the substitutions among its words", () => {
		for (const [line, segments] of [
			["a <<EOF\n$(h)\nEOF", [["h"], ["a"]]],
			["a <<EOF\n`h`\nEOF", [["h"], ["a"]]],
			["a <<-EOF\n\t$(h)\n\tEOF", [["h"], ["a"]]],
			["a <<EOF\n${x:-$(h)}\nEOF", [["h"], ["a"]]],
			["a <<EOF b\n$(h)\nEOF", [["h"], ["a", "b"]]],
			["<<EOF a\n$(h)\nEOF", [["h"], ["a"]]],
			["a $(w) <<EOF $(v)\n$(h)\nEOF", [["w"], ["v"], ["h"], ["a", "$", "$"]]],
			["x; a <<EOF; y\n$(h)\nEOF\nz", [["x"], ["h"], ["a"], ["y"], ["z"]]],
			["a <<E <<F\n$(h)\nE\n$(k)\nF", [["h"], ["k"], ["a"]]],
			["a <<E; b <<F\n$(h)\nE\n$(k)\nF", [["h"], ["a"], ["k"], ["b"]]],
			["x && a <<EOF\n$(h)\nEOF", [["x"], ["h"], ["a"]]],
			["x | a <<EOF\n$(h)\nEOF", [["x"], ["h"], ["a"]]],
			["a <<EOF\n$(h; k)\nEOF", [["h"], ["k"], ["a"]]],
			["a <<EOF\n$(h <<F\n$(k)\nF\n)\nEOF", [["k"], ["h"], ["a"]]],
			["echo \"$(a <<EOF\n$(h)\nEOF\n)\"", [["h"], ["a"], ["echo", "$"]]],
			// The document of a compound command is expanded before its first command runs.
			["{ a; b; } <<EOF\n$(h)\nEOF", [["h"], ["{", "a"], ["b"]]],
			["x; { a; b; } <<EOF\n$(h)\nEOF", [["x"], ["h"], ["{", "a"], ["b"]]],
			["( a; b ) <<EOF\n$(h)\nEOF", [["h"], ["a"], ["b"]]],
			["x; ( a $(w); b ) <<EOF\n$(h)\nEOF", [["x"], ["h"], ["w"], ["a", "$"], ["b"]]],
			["if a; then b; fi <<EOF\n$(h)\nEOF", [["h"], ["if", "a"], ["then", "b"], ["fi"]]],
			["case v in v) a;; esac <<EOF\n$(h)\nEOF", [["h"], ["case", "v", "in"], ["a"], ["esac"]]],
			["while a; do b; done <<EOF\n$(h)\nEOF", [["h"], ["while", "a"], ["do", "b"], ["done"]]],
			["{ a; } <<EOF; b\n$(h)\nEOF", [["h"], ["{", "a"], ["b"]]],
			["case v in v) a; esac <<EOF\n$(h)\nEOF", [["h"], ["case", "v", "in"], ["a"], ["esac"]]],
			// The document of a command written behind a compound command is that command's.
			["{ a; }; b <<EOF\n$(h)\nEOF", [["{", "a"], ["h"], ["b"]]],
			["( a ); b <<EOF\n$(h)\nEOF", [["a"], ["h"], ["b"]]],
			["while a; do c; done; b <<EOF\n$(h)\nEOF", [["while", "a"], ["do", "c"], ["done"], ["h"], ["b"]]],
			// The one of a compound command first, then the one of its first command.
			["{ a <<E; b; } <<F\n$(h)\nE\n$(k)\nF", [["k"], ["h"], ["{", "a"], ["b"]]],
			["{ { a; } <<E; } <<F\n$(h)\nE\n$(k)\nF", [["k"], ["h"], ["{", "{", "a"]]],
			// A delimiter in quotes: the body is text.
			["a <<'EOF'\n$(h)\nEOF", [["a"]]],
			["a <<EOF\nno command\nEOF", [["a"]]],
		] as [string, string[][]][]) {
			assert.deepEqual(analyzeBash(line).segments, segments, line);
		}
		// The segments a command is handed keep naming the ones inside its substitutions, and a process substitution its own.
		const read = analyzeBash("x; cat $(w) <(p) <<EOF\n$(h)\nEOF");
		assert.deepEqual(read.segments, [["x"], ["w"], ["p"], ["h"], ["cat", "$", "/dev/fd/N"]]);
		assert.deepEqual(read.substituted, [[], [], [], [], [1, 2]]);
		assert.deepEqual(read.processes, [2]);
		const nested = analyzeBash("y; a <<EOF\n$(k $(h) <(p))\nEOF");
		assert.deepEqual(nested.segments, [["y"], ["h"], ["p"], ["k", "$", "/dev/fd/N"], ["a"]]);
		assert.deepEqual(nested.substituted, [[], [], [], [1, 2], []]);
		assert.deepEqual(nested.processes, [2]);
		// A body put in front of an earlier command moves the segments behind it: each is still named by its own place.
		const moved = analyzeBash("z <<A; cat $(w) <(p)\n$(h)\nA");
		assert.deepEqual(moved.segments, [["h"], ["z"], ["w"], ["p"], ["cat", "$", "/dev/fd/N"]]);
		assert.deepEqual(moved.substituted, [[], [], [], [], [2, 3]]);
		assert.deepEqual(moved.processes, [3]);
	});

	it("takes the document of a command that runs again, or that is a job, for a part of what runs again and of the job", () => {
		// The document of a command of a loop is expanded each time the command runs; the one of the loop once.
		assert.equal(mayStartBefore("for i in 1 2; do a <<EOF\n$(h)\nEOF\nb; done", "b", "h"), true);
		assert.equal(mayStartBefore("for i in 1 2; do a <<EOF\n$(h)\nEOF\nb; done", "h", "h"), true);
		assert.equal(mayStartBefore("while a <<EOF\n$(h)\nEOF\ndo b; done", "b", "h"), true);
		assert.equal(mayStartBefore("x; for i in 1 2; do b; done; a <<EOF\n$(h)\nEOF", "h", "h"), false);
		assert.equal(mayStartBefore("x; for i in 1 2; do b; done; a <<EOF\n$(h)\nEOF", "h", "b"), false);
		// The one of a job is expanded in the job.
		assert.equal(mayStartBefore("a <<EOF &\n$(h)\nEOF\nc", "c", "h"), true);
		assert.equal(mayStartBefore("a & b <<EOF\n$(h)\nEOF\nc", "c", "h"), false);
		// The one of a function is expanded each time the function is called.
		assert.equal(mayStartBefore("f() { a; } <<EOF\n$(h)\nEOF\nc", "c", "h"), true);
		assert.equal(mayStartBefore("f() { a; }; b <<EOF\n$(h)\nEOF\nc", "c", "h"), false);
		// Where bash counts parentheses to find the end of `$((`, a document is read where it is written: its commands and the ones around it may each start before the other.
		assert.equal(mayStartBefore("m $(( $(( a ) <<E\n$(h)\nE\necho 1) + 1 )); c", "h", "a"), true);
		assert.equal(mayStartBefore("m $(( $(( a ) <<E\n$(h)\nE\necho 1) + 1 )); c", "c", "a"), false);
		// Its commands keep how they stand among each other.
		assert.equal(mayStartBefore("a <<EOF\n$(for i in 1 2; do h; done; k)\nEOF", "h", "h"), true);
		assert.equal(mayStartBefore("a <<EOF\n$(for i in 1 2; do h; done; k)\nEOF", "k", "h"), false);
		assert.equal(mayStartBefore("a <<EOF\n$(h & k)\nEOF\nc", "k", "h"), true);
		assert.equal(mayStartBefore("a <<EOF\n$(h & k)\nEOF\nc", "c", "h"), true);
		assert.equal(mayStartBefore("a <<EOF\n$(h; k)\nEOF\nc", "c", "h"), false);
	});

	it("puts the commands in the subscript of the variable a redirection is given in front of the command, and takes them, the substitutions of the command and the command itself for ones that may each start before any other has ended", () => {
		for (const [line, segments] of [
			["a {v['$(h)']}>f", [["h"], ["a"]]],
			["a {v['`h`']}>>f b", [["h"], ["a", "b"]]],
			["{v[$'$(h)']}<f a", [["h"], ["a"]]],
			["x; a $(w) {v['$(h)']}>f; y", [["x"], ["w"], ["h"], ["a", "$"], ["y"]]],
			["a {v['$(h; k)']}>f", [["h"], ["k"], ["a"]]],
			["a {v['$(h)']}>f {u['$(k)']}>g", [["h"], ["k"], ["a"]]],
			// The redirection of a compound command is performed before its first command runs.
			["x; { a; b; } {v['$(h)']}>f", [["x"], ["h"], ["{", "a"], ["b"]]],
			["while a; do b; done {v['$(h)']}>f", [["h"], ["while", "a"], ["do", "b"], ["done"]]],
			// A subscript that holds no substitution, and a backslash in front of the dollar: no command.
			["a {v[1+1]}>f", [["a"]]],
			["a {v['\\$(h)']}>f", [["a"]]],
			// Written without a quote, the substitution is read where it stands, as one among the words of the command.
			["a {v[$(h)]}>f", [["h"], ["a"]]],
			["a {v[\"$(h)\"]}>f", [["h"], ["a"]]],
		] as [string, string[][]][]) {
			assert.deepEqual(analyzeBash(line).segments, segments, line);
		}
		// The redirections stand in the order they are written in, behind the words; where the subscript is worked out among them is not followed.
		const line = "x; a $(w) {v['$(h)']}>f >$(t) <<EOF; y\n$(d)\nEOF";
		assert.deepEqual(analyzeBash(line).segments, [["x"], ["w"], ["h"], ["t"], ["d"], ["a", "$"], ["y"]]);
		for (const other of ["w", "t", "d", "a", "h"]) {
			assert.equal(mayStartBefore(line, other, "h"), true, `${other} before h`);
			assert.equal(mayStartBefore(line, "h", other), true, `h before ${other}`);
		}
		// What is written in front of the command runs before them, and what is written behind it after.
		assert.equal(mayStartBefore(line, "x", "h"), true);
		assert.equal(mayStartBefore(line, "h", "x"), false);
		assert.equal(mayStartBefore(line, "h", "y"), true);
		assert.equal(mayStartBefore(line, "y", "h"), false);
		assert.equal(mayStartBefore("{ a; b; } {v['$(h)']}>f; y", "b", "h"), true);
		assert.equal(mayStartBefore("{ a; b; } {v['$(h)']}>f; y", "y", "h"), false);
		// A command with no such subscript keeps its order.
		assert.equal(mayStartBefore("a $(w) {v[1]}>f >$(t)", "t", "w"), false);
	});

	it("puts the commands in the target of a redirection where bash performs it: behind the words of a simple command, in the order written with the bodies of its here-documents, and in front of a compound command or a condition", () => {
		for (const [line, segments] of [
			// A simple command: its words first, wherever the redirection is written.
			["a $(w) > $(r)", [["w"], ["r"], ["a", "$"]]],
			["> $(r) a $(w)", [["w"], ["r"], ["a", "$"]]],
			["a > $(r) $(w)", [["w"], ["r"], ["a", "$"]]],
			['<<< "$(s)" a $(w)', [["w"], ["s"], ["a", "$"]]],
			["a < <(p) $(w)", [["w"], ["p"], ["a", "$"]]],
			["> $(r) x=$(v)", [["v"], ["r"], ["x="]]],
			["> $(r) x=$(v) a", [["v"], ["r"], ["x=", "a"]]],
			["a > $(r)$(s) 2> $(t)", [["r"], ["s"], ["t"], ["a"]]],
			["a > $(b > $(c))", [["c"], ["b"], ["a"]]],
			// The redirections in the order written, the body of a here-document where its operator stands.
			["a <<E 2> $(r)\n$(h)\nE", [["h"], ["r"], ["a"]]],
			["a 2> $(r) <<E\n$(h)\nE", [["r"], ["h"], ["a"]]],
			["a <<E 2> $(r) <<F\n$(h)\nE\n$(k)\nF", [["h"], ["r"], ["k"], ["a"]]],
			['a <<< "$(s)" <<E > $(r)\n$(h)\nE', [["s"], ["h"], ["r"], ["a"]]],
			["<<E > $(r)\n$(h)\nE", [["h"], ["r"]]],
			// A compound command: its redirections before any command of it.
			["x; { a; b; } 2> $(r); y", [["x"], ["r"], ["{", "a"], ["b"], ["y"]]],
			["( a; b ) > $(r; s)", [["r"], ["s"], ["a"], ["b"]]],
			["if a; then b; fi > $(r)", [["r"], ["if", "a"], ["then", "b"], ["fi"]]],
			["while a; do b; done > $(r)", [["r"], ["while", "a"], ["do", "b"], ["done"]]],
			["for i in $(w); do b; done > $(r)", [["r"], ["w"], ["for", "i", "in", "$"], ["do", "b"], ["done"]]],
			["case $(w) in v) a;; esac > $(r)", [["r"], ["w"], ["case", "$", "in"], ["a"], ["esac"]]],
			["(( $(w) + 1 )) > $(r)", [["r"], ["w"], ["$", "+", "1"]]],
			['{ a; } <<< "$(s)"', [["s"], ["{", "a"]]],
			["{ a; } < <(p)", [["p"], ["{", "a"]]],
			["time { a; } 2> $(r)", [["r"], ["time", "{", "a"]]],
			["x | { a; } 2> $(r)", [["x"], ["r"], ["{", "a"]]],
			["{ a; } <<E 2> $(r) <<F\n$(h)\nE\n$(k)\nF", [["h"], ["r"], ["k"], ["{", "a"]]],
			["{ a; } <<E <<F\n$(h)\nE\n$(k)\nF", [["h"], ["k"], ["{", "a"]]],
			// The ones of the command around first, then the ones of what it holds.
			["{ { a; } 2> $(r); } 2> $(s)", [["s"], ["r"], ["{", "{", "a"]]],
			["{ { a; } <<E 2> $(r); } <<F 2> $(s)\n$(h)\nE\n$(k)\nF", [["k"], ["s"], ["h"], ["r"], ["{", "{", "a"]]],
			["{ a <<E; } 2> $(r)\n$(h)\nE", [["r"], ["h"], ["{", "a"]]],
			["( <<E\n$(h)\nE\n) 2> $(r)", [["r"], ["h"]]],
			["<<E\n$(h)\nE\n( a ) 2> $(r)", [["h"], ["r"], ["a"]]],
			// A condition: its redirections before it expands its words.
			["[[ -n $(w) ]] > $(r)", [["r"], ["w"], ["[[", "-n", "$", "]]"]]],
			["[[ -n $(w) && -n $(v) ]] <<E\n$(h)\nE", [["h"], ["w"], ["[[", "-n", "$"], ["v"], ["-n", "$", "]]"]]],
			["if [[ -n $(w) ]] > $(r); then a; fi", [["r"], ["w"], ["if", "[[", "-n", "$", "]]"], ["then", "a"], ["fi"]]],
			["{ [[ -n $(w) ]] > $(r); } > $(s)", [["s"], ["r"], ["w"], ["{", "[[", "-n", "$", "]]"]]],
		] as [string, string[][]][]) {
			assert.deepEqual(analyzeBash(line).segments, segments, line);
		}
		// What may start before what: the words before the target, the target before the commands of the compound command.
		assert.equal(mayStartBefore("> $(r) a $(w)", "w", "r"), true);
		assert.equal(mayStartBefore("> $(r) a $(w)", "r", "w"), false);
		assert.equal(mayStartBefore("{ a; b; } 2> $(r); y", "r", "a"), true);
		assert.equal(mayStartBefore("{ a; b; } 2> $(r); y", "a", "r"), false);
		assert.equal(mayStartBefore("{ a; b; } 2> $(r); y", "b", "a"), false);
		assert.equal(mayStartBefore("( a ) 2> $(r)", "r", "a"), true);
		assert.equal(mayStartBefore("if a; then b; fi > $(r)", "r", "a"), true);
		assert.equal(mayStartBefore("a <<E 2> $(r)\n$(h)\nE", "h", "r"), true);
		assert.equal(mayStartBefore("a <<E 2> $(r)\n$(h)\nE", "r", "h"), false);
		// The target of the redirection of a loop is expanded once, in front of it: with the words of a for, not with what runs again.
		assert.equal(mayStartBefore("for i in 1 2; do b; done > $(r)", "b", "r"), false);
		assert.equal(mayStartBefore("for i in 1 2; do b; done > $(r)", "r", "r"), false);
		assert.equal(mayStartBefore("for i in 1 2; do b; done > $(r)", "b", "b"), true);
		// The one of a function is expanded each time the function is called, the one of a job in the job.
		assert.equal(mayStartBefore("f() { a; } > $(r); c; f", "c", "r"), true);
		assert.equal(mayStartBefore("f() ( a ) > $(r); c; f", "c", "r"), true);
		assert.equal(mayStartBefore("{ a; } > $(r) & c", "c", "r"), true);
		assert.equal(mayStartBefore("{ a; } > $(r); c", "c", "r"), false);
		assert.equal(mayStartBefore("coproc { a; } > $(r); c", "c", "r"), true);
		// What a process substitution runs for the input of a group starts in front of the group and runs beside it.
		assert.equal(mayStartBefore("{ a; } < <(p); c", "p", "a"), true);
		assert.equal(mayStartBefore("{ a; } < <(p); c", "a", "p"), true);
		assert.equal(mayStartBefore("{ a; } < <(p); c", "c", "p"), true);
		// The runs of the commands in a target keep to them: a loop in there runs nothing of the line again.
		assert.equal(mayStartBefore("x; { a; } > $(for i in 1 2; do r; done; s)", "r", "r"), true);
		assert.equal(mayStartBefore("x; { a; } > $(for i in 1 2; do r; done; s)", "s", "r"), false);
		assert.equal(mayStartBefore("x; { a; } > $(for i in 1 2; do r; done; s)", "a", "a"), false);
		assert.equal(mayStartBefore("x; { a; } > $(for i in 1 2; do r; done; s)", "a", "r"), false);
		// A function whose body is a condition, defined in a target: where that body ends is not followed, and what is read behind it is read as the body.
		assert.equal(mayStartBefore("a > $(f() [[ -n x ]]; y); c", "c", "a"), true);
		assert.equal(mayStartBefore("a > $(f() { k; }; y); c", "c", "a"), false);
		// The segments a command is handed keep naming the ones inside the targets of its redirections, and a process substitution its own.
		const read = analyzeBash('x; sh <<< "$(s)" $(w) < <(p)');
		assert.deepEqual(read.segments, [["x"], ["w"], ["s"], ["p"], ["sh", "$"]]);
		assert.deepEqual(read.substituted, [[], [], [], [], [1, 2, 3]]);
		assert.deepEqual(read.processes, [3]);
		const loop = analyzeBash('while a; do b; done <<< "$(s)" < <(p)');
		assert.deepEqual(loop.segments, [["s"], ["p"], ["while", "a"], ["do", "b"], ["done"]]);
		assert.deepEqual(loop.substituted, [[], [], [], [], [0, 1]]);
		assert.deepEqual(loop.processes, [1]);
		const nested = analyzeBash("y; a > $(k $(h) <(p) > $(r))");
		assert.deepEqual(nested.segments, [["y"], ["h"], ["p"], ["r"], ["k", "$", "/dev/fd/N"], ["a"]]);
		assert.deepEqual(nested.substituted, [[], [], [], [], [1, 2, 3], [1, 2, 3, 4]]);
		assert.deepEqual(nested.processes, [2]);
	});

	it("takes the parts of a command for ones that may each start before any other has ended where an assignment may run behind a word: bash expands the assignments in front of a command last, and the value of an element before its subscript", () => {
		// The words of the command run before the assignment in front of it.
		for (const line of ["x=$(v) a $(w)", "x=$(v) $(w)", "x+=$(v) a $(w)", "x=($(v)) a $(w)", "x[1]=$(v) a $(w)", "if x=$(v) a $(w); then b; fi"]) {
			assert.equal(mayStartBefore(line, "w", "v"), true, line);
			assert.equal(mayStartBefore(line, "v", "w"), true, line);
		}
		// The command itself runs once, behind them.
		assert.equal(mayStartBefore("x=$(v) a $(w); y", "a", "v"), false);
		assert.equal(mayStartBefore("x=$(v) a $(w); y", "y", "w"), false);
		assert.equal(mayStartBefore("z; x=$(v) a $(w)", "v", "z"), false);
		// Which words bash takes for assignments is not followed: `set -k` makes one of a word behind the command, and a name with a subscript may be the command.
		for (const line of ["a x=$(v) $(w)", "x=$(v) y[$(w)]", "x=$(v) y[1]=$(w)", "x=$(v) a y=$(w)", "x=$(v) export y=$(w)", 'x=$(v) "y"=1 z=$(w)', "x=$(v) y=1 z=$(w)"]) assert.equal(mayStartBefore(line, "w", "v"), true, line);
		// A plain assignment written right behind another is one where the first is, and no other: the two keep the order written.
		for (const line of ["x=$(v) y=$(w)", "x=$(v) y=$(w) a", "x=$(v) y+=$(w)", "x=($(v)) y=$(w)", "declare x=$(v) y=$(w)", "export x=$(v) y=$(w)", "if x=$(v) y=$(w) a; then b; fi"]) {
			assert.equal(mayStartBefore(line, "w", "v"), false, line);
			assert.equal(mayStartBefore(line, "v", "v"), false, line);
		}
		// An assignment alone, one behind the words that hold commands, and two substitutions of one value keep the order written.
		for (const line of ["x=$(w); a $(v)", "a $(w) x=$(v)", "x=$(w)$(v) a", 'x="$(w)/$(v)" a', "a $(w) $(v)", '"x"=$(w) $(v)', "x\\=$(w) $(v)", "$(w)=1 $(v)"]) {
			assert.equal(mayStartBefore(line, "v", "w"), false, line);
			assert.equal(mayStartBefore(line, "w", "w"), false, line);
		}
		assert.equal(mayStartBefore("x=$(v) a", "a", "v"), false);
		// The value given to an element runs before its subscript.
		assert.equal(mayStartBefore("x[$(w)]=$(v)", "v", "w"), true);
		assert.equal(mayStartBefore("x[$(w)]+=$(v); y", "v", "w"), true);
		assert.equal(mayStartBefore("x[$(w)]=1; y", "w", "w"), false);
		// The redirections of such a command are performed behind both.
		assert.deepEqual(analyzeBash("> $(r) x=$(v) a $(w)").segments, [["v"], ["w"], ["r"], ["x=", "a", "$"]]);
		assert.equal(mayStartBefore("> $(r) x=$(v) a $(w)", "r", "w"), false);
		assert.equal(mayStartBefore("> $(r) x=$(v) a $(w)", "r", "v"), false);
	});

	it("takes the commands inside a parameter that names an element for ones that may run twice: bash works the subscript out again to give the element the value it lacks", () => {
		for (const line of [": ${x[$(w)]:=$(v)}", ": ${x[$(w)]=$(v)}", ': "${x[$(w)]:=$(v)}"', ": ${x[${u:-$(w)}]:=$(v)}", "a > ${x[$(w)]:=$(v)}", "{ a; } > ${x[$(w)]:=$(v)}", "a <<E\n${x[$(w)]:=$(v)}\nE"]) {
			assert.equal(mayStartBefore(line, "w", "w"), true, line);
			assert.equal(mayStartBefore(line, "v", "w"), true, line);
		}
		assert.equal(mayStartBefore(": ${x[${u:-$(w)}]:=1}", "w", "w"), true);
		// With the redirections of the command, the command and the compound command a target stands behind.
		assert.equal(mayStartBefore("a > ${x[$(w)]:=1} <<E\n$(h)\nE", "h", "w"), true);
		assert.equal(mayStartBefore("{ a; } > ${x[$(w)]:=1}", "w", "a"), true);
		// A parameter that names no element, and a substitution beside one that does, run once.
		for (const line of [": ${x:=$(w)}", ": ${x:-$(w)} $(v)", ": ${x[1]} $(w)", ": $(w) ${x[1]:=2}"]) assert.equal(mayStartBefore(line, "w", "w"), false, line);
	});

	it("takes the commands of a text bash may evaluate late for ones that may start before any command of the line has ended, and that run behind every command of the line and of each other", () => {
		const line = "x='$(late one; late two)'; first; echo \"${x@P}\"; last";
		assert.deepEqual(withItsScripts(analyzeBash(line)).segments, [["x=$(late one; late two)"], ["first"], ["echo", "${x@P}"], ["last"]]);
		const read = withItsScripts(analyzeBash(line), 0, true);
		assert.deepEqual(read.segments, [["x=$(late one; late two)"], ["first"], ["echo", "${x@P}"], ["last"], ["late", "one"], ["late", "two"]]);
		assert.deepEqual(read.mayNotRun, [false, false, false, false, true, true]);
		const only = (marked: number): boolean[] => read.segments.map((_, index) => index === marked);
		// Behind a command of the text: every command of the line, and both commands of the text.
		assert.deepEqual(behindOneOf(read, only(4)), [true, true, true, true, true, true]);
		assert.deepEqual(behindOneOf(read, only(5)), [true, true, true, true, true, true]);
		// Behind a command of the line: what is written behind it, and the commands of the text.
		assert.deepEqual(behindOneOf(read, only(1)), [false, false, true, true, true, true]);
		assert.deepEqual(behindOneOf(read, only(3)), [false, false, false, false, true, true]);
		// A text inside a script the line hands a shell is evaluated where that script runs: its commands stand so among the
		// commands of the script, and the rest of the line is behind the command that hands the script over.
		const handed = withItsScripts(analyzeBash("bash -c \"x='\\$(late one)'; first\"; last"), 0, true);
		assert.deepEqual(handed.segments, [["bash", "-c", "x='$(late one)'; first"], ["last"], ["x=$(late one)"], ["first"], ["late", "one"]]);
		assert.deepEqual(behindOneOf(handed, handed.segments.map((words) => words[0] === "late")), [false, false, true, true, true]);
		assert.deepEqual(behindOneOf(handed, handed.segments.map((words) => words[0] === "bash")), [false, true, true, true, true]);
		// The commands of a script the line hands a shell keep their place, beside a text that has none.
		const mixed = withItsScripts(analyzeBash("x='$(late one)'; bash -c 'inner one'; last"), 0, true);
		assert.deepEqual(mixed.segments, [["x=$(late one)"], ["bash", "-c", "inner one"], ["last"], ["inner", "one"], ["late", "one"]]);
		assert.deepEqual(behindOneOf(mixed, mixed.segments.map((words) => words[0] === "inner")), [false, false, false, false, true]);
		// A text inside another text is one of the line.
		const nested = withItsScripts(analyzeBash("x=\"\\$(y='\\$(late two)'; late one)\"; first"), 0, true);
		assert.deepEqual(nested.segments.filter((words) => words[0] === "late").map((words) => words.join(" ")).sort(), ["late one", "late two"]);
		assert.deepEqual(behindOneOf(nested, nested.segments.map((words) => words.join(" ") === "late two")), nested.segments.map(() => true));
		// A line with no such text keeps its order.
		const plain = withItsScripts(analyzeBash("first; echo x; last"), 0, true);
		assert.deepEqual(behindOneOf(plain, [false, true, false]), [false, false, true]);
	});

	it("takes a program that runs the command it is given more than once for behind itself, and leaves the rest of the line in its order", () => {
		for (const program of [
			"watch -n 1 a", "xargs a", "env watch a", "stdbuf -o0 watch -x a", "nice xargs -n 1 a", "/usr/bin/watch a", "busybox xargs a", "xargs cat a", "watch cat a",
			"find . -exec a \\;", "find . -name y -execdir a {} +", "find . -ok a \\;", "find . -okdir a \\;", "env find . -exec a \\;", "find . -exec cat y \\; -exec a \\;", "find . -exec env cat a \\;",
		]) {
			const line = `x; ${program}; c`;
			assert.equal(mayStartBefore(line, "a", "a"), true, line);
			assert.equal(mayStartBefore(line, "c", "a"), false, line);
			assert.equal(mayStartBefore(line, "a", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "c"), false, line);
			assert.equal(mayStartBefore(line, "x", "x"), false, line);
		}
		// `parallel` runs its command again, and may leave it in the background: a command written behind it may start before it has ended.
		for (const program of ["parallel a ::: 1 2", "parallel --semaphore a", "env parallel -j 2 a"]) {
			const line = `x; ${program}; c`;
			assert.deepEqual([mayStartBefore(line, "a", "a"), mayStartBefore(line, "c", "a"), mayStartBefore(line, "a", "x")], [true, true, false], line);
		}
		// A find that runs nothing, or programs of the tables alone in invocations that only read; a word of a program that is no wrapper.
		for (const line of ["find . -name a; c", "find a -exec cat {} \\;; c", "find a -exec grep -l x {} + -exec wc -l {} \\;; c", "echo watch a; c", "grep xargs a; c", "git log -exec a; c", "env a; c", "timeout 4 a; c"]) {
			assert.equal(mayStartBefore(line, "a", "a"), false, line);
		}
		// Behind a wrapper the first find reads every command told behind it, the ones of a second find too.
		assert.equal(mayStartBefore("env find a -exec cat {} \\; find y -exec a \\;", "a", "a"), true);
		// A program of the tables in an invocation the tables do not read may write.
		assert.equal(mayStartBefore("find a -exec sort -o y {} \\;", "a", "a"), true);
	});

	it("takes a program that may return before the command it started has ended for a job, by what its words say", () => {
		for (const program of [
			"setsid a", "setsid -f a", "setsid --fork a", "setsid --fo a", "setsid -cf a", "setsid -c a", "env setsid -f a", "timeout 9 setsid -f a", "/usr/bin/setsid -f a", "setsid a -w", "setsid -- a -w", "setsid -- -w a", "setsid -w setsid a", "env setsid -w nice setsid a",
			"sudo -b a", "sudo -nb a", "sudo -bn a", "sudo --background a", "sudo --back a", "sudo -u root -b a", "env sudo -b a", "sudo -n sudo -b a",
			"systemd-run a", "systemd-run --user a", "systemd-run -u name --wait a", "systemd-run a --wait", "systemd-run --w a",
		]) {
			const line = `x; ${program}; c`;
			assert.equal(mayStartBefore(line, "c", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "a"), false, line);
			assert.equal(mayStartBefore(line, "a", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "x"), false, line);
		}
		for (const program of ["setsid -w a", "setsid --wait a", "setsid --wa a", "setsid --w a", "setsid -fw a", "setsid -f --wait a", "sudo a", "sudo -n a", "sudo -u b a", "sudo --bell a", "sudo --b a", "systemd-run --wait a", "systemd-run --user --wait a", "systemd-run --wai a", "systemd-run --scope a", "systemd-run --sco a", "nohup a", "env a", "echo setsid a"]) {
			const line = `x; ${program}; c`;
			assert.equal(mayStartBefore(line, "c", "a"), false, line);
		}
	});

	it("takes a timeout over a program that runs another for a job: what that program started may run on once the time is out", () => {
		// `--foreground` ends the program it started alone, so what that one forked goes on; without it the whole group is signalled.
		for (const program of ["timeout --foreground 4 watch -x a", "timeout --foreground 9 xargs a", "timeout --foreground 9 sh -c a", "timeout --foreground 9 find . -exec a \\;", "env timeout --foreground 9 bash a", "/usr/bin/timeout --foreground 9 /usr/bin/xargs a"]) {
			const line = `x; ${program}; c`;
			assert.equal(mayStartBefore(line, "c", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "x"), false, line);
		}
		// A timeout returning does not establish that watch's repeated descendants have settled.
		for (const program of ["timeout 4 watch -x a", "env timeout 4 watch -n 0.3 -x a", "timeout -k 1 4 /usr/bin/watch -x a", "timeout 4 env watch -x a"]) {
			const line = `x; ${program}; c`;
			assert.equal(mayStartBefore(line, "c", "a"), true, line);
			assert.equal(mayStartBefore(line, "a", "x"), false, line);
			assert.equal(mayStartBefore(line, "c", "x"), false, line);
		}
		// A signal a program behind ignores is no signal for it: `nohup` and a HUP, told either way.
		for (const program of ["timeout -s HUP 9 nohup a", "timeout -sHUP 9 nohup a", "timeout --signal=HUP 9 nohup a", "timeout --signal HUP 9 xargs nohup a"]) {
			const line = `x; ${program}; c`;
			assert.equal(mayStartBefore(line, "c", "a"), true, line);
		}
		// A program that starts no other is ended by the time the timeout returns; `find` starts one only where it is told to.
		for (const program of ["timeout 9 a", "timeout --foreground 9 a", "timeout -k 1 -s KILL 9 a b", "timeout 9 find a -name b", "timeout 9 env a", "timeout --foreground 9 env a", "timeout -k 1 9 flock lock a", "timeout -s KILL 9 nohup a", "echo timeout env a", "nice a"]) {
			const line = `x; ${program}; c`;
			assert.equal(mayStartBefore(line, "c", "a"), false, line);
		}
	});

	it("says of a line whether it defines a function: a name followed by parentheses, or the reserved word", () => {
		for (const line of ["f() { a; }; f", "f () { a; }", "cat() { tee \"$1\"; }; cat x", "function f { a; }", "function f() { a; }", "a; g() ( b )", "bash -c 'f() { a; }; f'", "cat <<EOF\n$(f() { a; }; f)\nEOF"]) {
			assert.equal(withItsScripts(analyzeBash(line)).definesFunction, true, line);
		}
		for (const line of [...IN_ORDER, "for i in 1 2; do ( a ); done", "while ( a ); do b; done", "a & ( b )", "coproc ( a )", "cat <(a) >(b)", "echo function"]) {
			assert.equal(withItsScripts(analyzeBash(line)).definesFunction, false, line);
		}
		// A parenthesis behind a word of a command is read as one of a definition whatever it is: an extended pattern too, and a line bash refuses.
		for (const line of ["shopt -s extglob; ls !(*.test).ts", "ls *.@(ts|js)", "echo (a)"]) assert.equal(analyzeBash(line).definesFunction, true, line);
	});
});

describe("what bash works a number out of", () => {
	it("holds no pattern: a star between the parentheses of an arithmetic expansion or command multiplies, whatever else stands there", () => {
		for (const line of [
			"n=$(( $(ls | wc -l) * 2 )); echo $n",
			'echo "$(( $(nproc) * 2 ))"',
			"echo $(( `nproc` * 2 ))",
			'echo $(( "$(nproc)" * 2 ))',
			"(( $(ls | wc -l) * 2 > 5 )) && echo big",
			"echo $(( ( $(nproc) + 1 ) * 2 ))",
			"echo $(( ( $(nproc) * 2 ) + 1 ))",
			"echo $(( x=($(nproc) * 2) ))",
			"echo $(( ${#files[@]} * $(nproc) ))",
			"echo $((echo *))",
			"for (( i = $(nproc) * 2; i > 0; i-- )); do :; done",
		]) {
			assert.deepEqual(analyzeBash(line).globWords, [], line);
		}
		// A substitution inside it is a list of commands, whose words bash expands as anywhere.
		assert.deepEqual(analyzeBash("echo $(( $(ls *.c | wc -l) * 2 ))").globWords, ["*.c"]);
		assert.deepEqual(analyzeBash("(( $(cat *.count) * 2 > 5 ))").globWords, ["*.count"]);
		// Where the two parentheses that close it do not follow each other, bash runs what stands there as commands.
		for (const line of ["echo $((echo *) ; (echo x))", "echo $( (echo *) )", "((echo *) ; (echo x))", "( (echo *) )", "echo $((echo *) )"]) assert.deepEqual(analyzeBash(line).globWords, ["*"], line);
	});

	it("is what each bash expands no pattern in, on every line that holds a star among four pieces behind `$((`: a word bash expands is one the analysis lists", () => {
		const directory = mkdtempSync(path.join(os.tmpdir(), "sepia-arithmetic-"));
		// The one file a star stands for there: bash prints its name where it expands one.
		writeFileSync(path.join(directory, "EXPANDED"), "");
		// A quoted number is one for bash, and makes the expression one the analysis reads word by word.
		const PIECES = ["*", " ", "2", '"2"', "(", ")", ";", "echo "];
		const contents: string[] = [];
		const extend = (prefix: string, left: number): void => {
			contents.push(prefix);
			if (left > 0) for (const piece of PIECES) extend(prefix + piece, left - 1);
		};
		extend("", 4);
		const lines = contents.filter((content) => content.includes("*")).flatMap((content) => [`echo $((${content}))`, `echo $((${content}) )`]);
		const quoted = (line: string): string => `'${line.replaceAll("'", "'\\''")}'`;
		// Each line is read by an `eval` of its own: one bash refuses stops no other. The mark behind it says where its output ends.
		const script = lines.map((line) => `eval ${quoted(line)} 2>/dev/null </dev/null; echo "<end>"`).join("\n");
		let compared = 0;
		let expandedSomewhere = 0;
		for (const shell of ["bash", "/bin/bash"]) {
			const run = spawnSync(shell, ["--norc", "--noprofile"], { input: script, encoding: "utf8", cwd: directory, env: { PATH: process.env.PATH ?? "", LC_ALL: "C" }, maxBuffer: 64 * 1024 * 1024 });
			if (run.error) continue;
			const outputs = run.stdout.split("<end>\n");
			assert.equal(outputs.length, lines.length + 1, `${shell} did not run every line`);
			lines.forEach((line, index) => {
				compared++;
				if (!outputs[index].includes("EXPANDED")) return;
				expandedSomewhere++;
				assert.ok(analyzeBash(line).globWords.some((word) => word.includes("*")), `${shell} expands the star in: ${line}`);
			});
		}
		assert.ok(compared >= lines.length, "no bash to compare with");
		assert.ok(expandedSomewhere > 50, `bash expanded the star on ${expandedSomewhere} lines only: the comparison holds nothing`);
		// And the lines bash works a number out of are ones the analysis marks no pattern in.
		const unmarked = lines.filter((line) => analyzeBash(line).globWords.length === 0);
		for (const line of ["echo $((2 *2))", 'echo $(("2"*2))', 'echo $(("2" *"2"))', 'echo $((("2")*))', "echo $((echo *))"]) assert.ok(unmarked.includes(line), `a multiplication is marked as a pattern: ${line}`);
	});
});

describe("the operands of a copy, a move and a link, as the program reads them", () => {
	/** The roles of a line whose words are handed to the program as they are written, no pattern among them. */
	const read = (line: string, links = line.startsWith("ln ")) => {
		const written = line.split(" ");
		return transferRead(written, written, () => false, links);
	};
	const star = (word: string): boolean => word.includes("*");

	it("says which operand a cp, an mv or an ln writes, by the grammar of the program: the last one, the directory -t names, or the directory an ln given one operand alone runs in", () => {
		const cases: [string, string[], string, boolean][] = [
			["cp a b", ["a"], "b", false],
			["cp a b c", ["a", "b"], "c", false],
			["cp -r a b", ["a"], "b", false],
			["cp -t dir a b", ["a", "b"], "dir", true],
			["cp --target-directory=dir a", ["a"], "dir", true],
			["cp -L a b", ["a"], "b", false],
			["cp -RL a b", ["a"], "b", false],
			["cp -rH a b c", ["a", "b"], "c", false],
			["cp --dereference a b", ["a"], "b", false],
			["cp -Lt dir a", ["a"], "dir", true],
			["cp -- -a b", ["-a"], "b", false],
			["cp a b -T", ["a"], "b", false],
			// An option outside the grammar of an edit mode, which the program takes: a flag, a beginning of its name.
			["cp --backup a b", ["a"], "b", false],
			["cp --backup=numbered a b", ["a"], "b", false],
			["cp -b a b", ["a"], "b", false],
			["cp --deref a b", ["a"], "b", false],
			["cp -l a b", ["a"], "b", false],
			// An option with a value of its own, wherever it stands: the value is no operand.
			["cp -S .bak a b", ["a"], "b", false],
			["cp a b -S .bak", ["a"], "b", false],
			["cp a b -S.bak", ["a"], "b", false],
			["cp --suffix .bak a b", ["a"], "b", false],
			["cp a b --suf .bak", ["a"], "b", false],
			["cp a b --su=.bak", ["a"], "b", false],
			["cp --sparse always a b", ["a"], "b", false],
			["cp --no-p mode a b", ["a"], "b", false],
			["cp a --target dir", ["a"], "dir", true],
			["mv a b", ["a"], "b", false],
			["mv -t dir a", ["a"], "dir", true],
			["mv --backup=numbered a b", ["a"], "b", false],
			["mv a b -S .bak", ["a"], "b", false],
			["mv --exchange a b", ["a"], "b", false],
			["ln -s a b", ["a"], "b", false],
			["ln a", ["a"], ".", true],
			["ln -sf a", ["a"], ".", true],
			["ln -sfn a b", ["a"], "b", false],
			["ln -st dir a b", ["a", "b"], "dir", true],
			["ln -s a -t dir", ["a"], "dir", true],
			["ln --symbolic --target-directory=dir a", ["a"], "dir", true],
			["ln -S .bak -s a b", ["a"], "b", false],
			["ln -s -- -a b", ["-a"], "b", false],
			["ln -s a b --suffix .bak", ["a"], "b", false],
			["ln -sb a b --su .bak", ["a"], "b", false],
			["ln -s a b -S.bak", ["a"], "b", false],
			["ln -s a b --suf=.bak", ["a"], "b", false],
		];
		for (const [line, sources, destination, into] of cases) {
			const found = read(line);
			assert.deepEqual([found?.told, found?.roles?.sources, found?.roles?.destination, found?.roles?.into], [true, sources, destination, into], line);
		}
		// The options are kept as the program names them.
		assert.deepEqual([...(read("cp --rec --no-target a b")?.roles?.flags ?? [])], ["--recursive", "--no-target-directory"]);
		assert.deepEqual([...(read("ln -sr a b")?.roles?.flags ?? [])], ["-s", "-r"]);
	});

	it("does not tell which operand is written where the words are not the ones the program is handed, in that order: every word that may be an operand is then one", () => {
		const unread: [string, string[]][] = [
			// The program refuses the line: one operand, two directories to write into.
			["cp a", ["a"]],
			["cp -t d1 -t d2 a", ["d1", "d2", "a"]],
			// An option the program does not take, a beginning that names several, a value that looks like an option.
			["cp --frobnicate a b", ["a", "b"]],
			["cp --s a b", ["a", "b"]],
			["cp --no a b", ["a", "b"]],
			["cp -t -x a", ["a"]],
			["cp --suffix --su a b", ["a", "b"]],
			["ln -s a b --backup=x --ver", ["a", "b", "x"]],
			// A destination bash expands may be no word at all: the operand in front of it is then the one written.
			["cp a b $x", ["a", "b", "$x"]],
			["cp a b $", ["a", "b", "$"]],
			["cp -t $d a b", ["$d", "a", "b"]],
			["ln -s a b `x`", ["a", "b", "`x`"]],
			["ln -s $t", ["$t"]],
			// Another program in front of it, or the program by a path: what it is handed is not read here.
			["env cp a b", ["a", "b"]],
			["/bin/cp a b", ["a", "b"]],
			["X=1 cp a b", ["a", "b"]],
			["sudo ln -s a b", ["a", "b"]],
			["xargs mv -t dir", ["dir"]],
		];
		for (const [line, operands] of unread) {
			const found = read(line, / ln /.test(` ${line}`));
			assert.deepEqual([found?.told, found?.roles, found?.operands], [false, undefined, operands], line);
		}
		// A word bash expands in front of a destination written in full: the roles are the ones the line shows, and are not told: what the word gives may be an option.
		const shown: [string, string[], string][] = [
			["cp $f b", ["$f"], "b"],
			["cp $ a b", ["$", "a"], "b"],
			["cp ${o} dir a", ["${o}", "dir"], "a"],
			["cp -t dir a $x", ["a", "$x"], "dir"],
			["mv $f dir/", ["$f"], "dir/"],
			["ln -s $target link", ["$target"], "link"],
			["cp -S $suffix a b", ["a"], "b"],
		];
		for (const [line, sources, destination] of shown) {
			const found = read(line);
			assert.deepEqual([found?.told, found?.roles?.sources, found?.roles?.destination], [false, sources, destination], line);
		}
		// The reserved words bash reads in front of a command leave it the command of the segment.
		for (const line of ["if cp a b", "! mv a b", "while ! ln -s a b", "then cp a b", "{ cp a b"]) assert.equal(read(line, line.includes(" ln "))?.told, true, line);
		// A pattern for the destination, for the directory `-t` names or for the value of any option: bash hands its names in an order that is not read here.
		const patterns: [string, string][] = [
			["cp a b*", "cp a b1 b2"],
			["cp b*", "cp b1 b2"],
			["cp b* -T", "cp b1 b2 -T"],
			["cp -t d* a", "cp -t d1 d2 a"],
			["cp --target-directory d* a", "cp --target-directory d1 d2 a"],
			["cp a b -S x*", "cp a b -S x1 x2"],
			["ln -s a b*", "ln -s a b1 b2"],
			["mv b*", "mv b1 b2"],
		];
		for (const [written, passed] of patterns) {
			const found = transferRead(written.split(" "), passed.split(" "), star, written.startsWith("ln"));
			assert.deepEqual([found?.told, found?.roles], [false, undefined], written);
		}
		// A pattern for what is copied, in front of a destination written in full, is the names it stands for.
		assert.deepEqual(transferRead("cp a* b".split(" "), "cp a1 a2 b".split(" "), star, false)?.roles?.sources, ["a1", "a2"]);
		assert.deepEqual(transferRead("cp -t d a*".split(" "), "cp -t d a1 a2".split(" "), star, false)?.roles?.destination, "d");
		assert.deepEqual(transferRead("ln -s a* b".split(" "), "ln -s a1 a2 b".split(" "), star, true)?.roles?.destination, "b");
		// A name a pattern stands for that is an option, wherever bash puts it.
		for (const passed of ["cp -t a b", "cp a -t b", "cp a b --backup"]) assert.equal(transferRead("cp * b".split(" "), passed.split(" "), star, false)?.roles, undefined, passed);
		assert.deepEqual(transferRead("cp * b".split(" "), "cp a1 a2 b".split(" "), star, false)?.roles?.sources, ["a1", "a2"]);
		assert.deepEqual(transferRead("cp -f * b".split(" "), "cp -f a1 a2 b".split(" "), star, false)?.roles?.sources, ["a1", "a2"]);
		// Words bash passes that cannot be listed, and a program the caller knows to read its words otherwise.
		for (const found of [transferRead("cp a b".split(" "), undefined, star, false), transferRead("cp a b".split(" "), "cp a b".split(" "), star, false, false)]) assert.deepEqual([found?.told, found?.roles, found?.operands], [false, undefined, ["a", "b"]]);
		// A segment that runs none of the three.
		for (const line of ["cat a b", "docker cp a b", "git mv a b", "echo x"]) assert.equal(read(line, false), undefined, line);
		assert.equal(read("cp -s a b", true), undefined);
	});

	it("says whether the program may take a folder with everything it holds: mv, a cp told to go into folders, and one a word that is not read may tell to", () => {
		const cases: [string, boolean][] = [
			["mv a b", true],
			["cp a b", false],
			["cp -r a b", true],
			["cp -R a b", true],
			["cp -a a b", true],
			["cp -pa a b", true],
			["cp --rec a b", true],
			["cp --archive a b", true],
			["cp --backup a b", false],
			["cp -t d a", false],
			["ln -s a b", false],
			// Not read by the grammar: a word that may be the option counts, and so does a word bash expands.
			["env cp a b", false],
			["env cp -r a b", true],
			["env cp --frobnicate --rec a b", true],
			["env cp --arch=x a b", true],
			["cp a b $x", true],
			["cp $f b", true],
			["cp --frobnicate a b", false],
			["env mv a b", true],
		];
		for (const [line, trees] of cases) assert.equal(read(line)?.trees, trees, line);
		assert.equal(transferRead("cp a b".split(" "), undefined, star, false)?.trees, true);
	});

	it("says of a cp whether it only reads what it copies from: one of the grammar of the file commands, told or not to follow links", () => {
		const cases: [string, boolean][] = [
			["cp a b", true],
			["cp -r a b c", true],
			["cp -t dir a b", true],
			["cp -L a b", true],
			["cp -RL a b", true],
			["cp -rH a b c", true],
			["cp --dereference a b", true],
			["cp --backup a b", false],
			["cp -b a b", false],
			["cp --deref a b", false],
			["cp -S .bak a b", false],
			["cp -l a b", false],
			["cp -s a b", false],
			["mv a b", false],
			["env cp a b", false],
			["/bin/cp a b", false],
		];
		for (const [line, reads] of cases) assert.equal(onlyReadsWhatItCopies(line.split(" ")), reads, line);
		// The grammar of the file commands itself holds no option that follows a link.
		assert.equal(isFileCommand(["cp", "-L", "a", "b"]), false);
	});

	it("names the texts an ln makes its symbolic links hold, and the folders a link may be made in: the last operand and the folder it stands in, or the directory -t names", () => {
		const cases: [string, ReturnType<typeof linkTargets>][] = [
			["ln -s a b", { targets: ["a"], folders: ["b", "."] }],
			["ln -s a dir/b", { targets: ["a"], folders: ["dir/b", "dir"] }],
			["ln -s a /b", { targets: ["a"], folders: ["/b", "/"] }],
			["ln -sf a b c/", { targets: ["a", "b"], folders: ["c/", "."] }],
			["ln -st dir a b", { targets: ["a", "b"], folders: ["dir"] }],
			["ln -s a", { targets: ["a"], folders: ["."] }],
			["ln --symbolic a b", { targets: ["a"], folders: ["b", "."] }],
			// The slashes that end a path are no name of its own: the folder is the one its last name stands in.
			["ln -s a b///", { targets: ["a"], folders: ["b///", "."] }],
			["ln -s a x//y//", { targets: ["a"], folders: ["x//y//", "x/"] }],
			["ln -s a x/y/", { targets: ["a"], folders: ["x/y/", "x"] }],
			// A path made of slashes alone is the root, and the folder it stands in is the root.
			["ln -s a ////", { targets: ["a"], folders: ["////", "/"] }],
			["ln -s a /", { targets: ["a"], folders: ["/", "/"] }],
			// A hard link and a link whose text ln works out by itself hold no text of the line.
			["ln a b", undefined],
			["ln -sr a b", undefined],
			["ln --symbolic --relative a b", undefined],
			["ln -s --rel a b", undefined],
		];
		for (const [line, made] of cases) assert.deepEqual(linkTargets(read(line)), made, line);
		assert.equal(linkTargets(read("cp -s a b", false)), undefined);
		assert.equal(linkTargets(undefined), undefined);
	});

	it("finds the folder a link stands in in a time that grows as its name does: a run of slashes is read once", () => {
		const cost = (line: string): number => {
			const link = read(line);
			const started = threadTime();
			for (let round = 0; round < 3; round++) linkTargets(link);
			return (threadTime() - started) / 3;
		};
		for (const operand of [(size: number) => `${"/".repeat(size)}x`, (size: number) => `x${"/".repeat(size)}`, (size: number) => "/".repeat(size), (size: number) => `${"d/".repeat(size / 2)}x`]) {
			const small = cost(`ln -s a ${operand(20_000)}`);
			const large = cost(`ln -s a ${operand(80_000)}`);
			assert.ok(large < small * 8 + 50, `${operand(4)}…: ${small.toFixed(1)} ms for 20 000 characters, ${large.toFixed(1)} ms for 80 000`);
		}
	});

	it("takes every operand of an ln whose roles are not read for a text, and for the folders a link may be made in the operands that may be the last it is handed", () => {
		// A word bash expands behind the last operand may be no word: that operand is then the link, or the folder of the links.
		assert.deepEqual(linkTargets(read("ln -s a d/b $x")), { targets: ["a", "d/b", "$x"], folders: [".", "d/b", "d"] });
		assert.deepEqual(linkTargets(read("ln -s a d/b $x $y")), { targets: ["a", "d/b", "$x", "$y"], folders: [".", "d/b", "d"] });
		// Whether it makes symbolic links is not read either.
		assert.deepEqual(linkTargets(read("sudo ln a b", true)), { targets: ["a", "b"], folders: [".", "b"] });
		// A pattern for the link: each name bash makes of the patterns of the line may be the last it hands.
		const names = (written: string, passed: string) => transferRead(written.split(" "), passed.split(" "), star, true);
		assert.deepEqual(names("ln -s a d/*", "ln -s a d/x d/y")?.last, ["d/x", "d/y"]);
		assert.deepEqual(linkTargets(names("ln -s a d/*", "ln -s a d/x d/y")), { targets: ["a", "d/x", "d/y"], folders: [".", "d/x", "d/y", "d"] });
		assert.deepEqual(names("ln -s -t d* a", "ln -s -t d1 d2 a")?.last, ["d1", "d2"]);
		// The work on such a line grows with its operands, not with their pairs: beyond so many names, the folders are not listed.
		const many = Array.from({ length: 40 }, (_, index) => `d/f${index}`);
		const made = names("ln -s a d/*", `ln -s a ${many.join(" ")}`);
		assert.equal(made?.last.length, 40);
		assert.deepEqual(linkTargets(made)?.folders, [".", ...many.slice(0, MOST_LAST_OPERANDS_OF_A_LINK), "d"]);
		// Where the roles are read, the last operand is their destination.
		assert.deepEqual([read("ln -s a b")?.last, read("cp -t d a b", false)?.last, read("ln -s $target dir/link")?.last, read("cp a b $x", false)?.last, read("cp $x", false)?.last], [["b"], ["d"], ["dir/link"], ["b"], []]);
		// A text bash expands, in front of a link written in full: the roles the line shows.
		assert.deepEqual(linkTargets(read("ln -s $target dir/link")), { targets: ["$target"], folders: ["dir/link", "dir"] });
	});
});

describe("isReadOnlyInvocation", () => {
	for (const command of [
		"ls -la",
		"cat README.md",
		"git status",
		"git log --oneline -n 5",
		"git --no-pager diff --stat",
		"git branch -a",
		"git branch --show-current",
		"git tag -l",
		"git remote -v",
		"git stash list",
		"find . -name '*.ts' -type f",
		"rg -n TODO src",
		"sort -u names.txt",
		"uniq -c names.txt",
	]) {
		it(`accepts: ${command}`, () => assert.equal(isReadOnlyInvocation(words(command)), true));
	}

	for (const command of [
		"git push",
		"git commit -m x",
		"git branch -D feature",
		"git branch new-branch",
		"git tag v1",
		"git log --output=out.txt",
		"git -c core.pager=evil log",
		"git config user.name x",
		"git stash pop",
		"git reflog expire --all",
		"find . -delete",
		"find . -exec rm {} +",
		"fd -x rm",
		"rg --pre cat x",
		"sort -o out.txt names.txt",
		"sort -uo out.txt names.txt",
		"uniq in.txt out.txt",
		"./evil --version",
		"FOO=1 ls",
		"rm -rf build",
		"npm install",
		"env",
		"printenv",
		"sed -i s/a/b/ file",
		"awk '{print}' file",
		"date -s tomorrow",
		"hostname evil",
	]) {
		it(`rejects: ${command}`, () => {
			const { segments } = analyzeBash(command);
			assert.equal(segments.every(isReadOnlyInvocation), false);
		});
	}
});

describe("pathArguments", () => {
	it("returns positional arguments and path-like option values", () => {
		assert.deepEqual(pathArguments(words("cat a.txt --config=/etc/x b/c")), ["a.txt", "/etc/x", "b/c"]);
	});

	it("skips the search pattern of grep-like commands", () => {
		// -r is not in grep's grammar: the operands are still told apart, the pattern from the file.
		const recursive = pathArguments(words("grep -rn /api/v1 src"));
		assert.ok(recursive.includes("src") && !recursive.includes("/api/v1"), JSON.stringify(recursive));
		assert.deepEqual(pathArguments(words("rg TODO")), []);
	});

	it("keeps every positional when the pattern comes from a flag", () => {
		assert.deepEqual(pathArguments(words("grep -e needle .env")), [".env"]);
	});

	it("ignores the arguments of commands that only print text", () => {
		assert.deepEqual(pathArguments(words("echo see /etc/passwd")), []);
	});
});

describe("read-only table: the invocations an adversarial review got through", () => {
	const allReadOnly = (command: string): boolean => {
		const { segments, opaque } = analyzeBash(command);
		return opaque.length === 0 && segments.length > 0 && segments.every(isReadOnlyInvocation);
	};

	for (const command of [
		// a positional or a flag that only looks like "version" or "help"
		"node version", "sh version", "make version", "rm version", "touch version", "npx version", "shutdown -h", "node --version",
		// option spellings a blocklist cannot enumerate: attached values, clusters, abbreviations
		"sort -o/tmp/x names.txt", "sort --out=out.txt names.txt", "sort --compress-program=sh names.txt", "sort --files0-from=list", "sort -T /tmp names.txt",
		"fd -g version -xbash", "fd -HIux bash", "fd pattern --exec-batch rm",
		// git subcommands that run programs or write
		"git ls-remote .", "git ls-remote --upload-pack=x .", "git grep -Oless foo", "git grep --open-files-in-pager=less foo",
		"git remote -v add evil https://example.com/x.git", "git branch --set-upstream-to=origin/main", "git reflog --output=f",
		"git shortlog HEAD --output=f", "git rev-list HEAD --output=f", "git log --outp=f", "git config --get user.name", "git diff --ext-diff",
		// files named in an option, environment dumps, commands dropped from the table
		"go list -export -toolexec x .", "uniq - out.txt", "date -f .env", "date 010100002030", "diff --from-file=server.pem README", "file -f.env", "file -C -m magic",
		"jq -n env", "jq . package.json", "ps eww", "gh auth status --show-token", "gh pr view 12", "cargo metadata", "strings @list",
		"rg --hidden TOKEN", "rg -uu TOKEN", "rg --hostname-bin x TOKEN", "grep -r . .secrets", "tree -R -o out", "find . -fprintf out %p", "find . -files0-from list",
		// tilde forms the shell expands to another directory
		"cat ~jo/x", "cat ~+/x", "cat ~-", "ls x=~/y",
	]) {
		it(`is not read-only: ${command}`, () => assert.equal(allReadOnly(command), false));
	}

	for (const command of [
		"git log --oneline @{u}..HEAD", "git diff HEAD@{1}", "git stash show -p stash@{0}", "git rev-parse --abbrev-ref @{upstream}",
		"git status --short --branch", "git log -5 --format=%H --since=2.weeks", "git show --stat HEAD~1", "git diff --cached --name-only", "git blame -L 10,20 src/a.ts",
		"git branch -a -vv", "git branch --list 'feat/*'", "git tag --list", "git remote -v", "git remote get-url origin", "git remote show -n origin",
		"sort -rn -k2 -t, data.csv", "uniq -c names.txt", "rg -n --glob '*.ts' TODO src", "rg -e TODO -e FIXME", "grep -n -i -e needle file.txt",
		"find . -name '*.ts' -not -path './node_modules/*' -type f", "fd -e ts -t f src", "ls -la", "cat a b", "head -n 5 a", "tail -20 a", "wc -l a",
		"diff -u a b", "file a", "du -sh .", "ls -lR src", "date +%F", "git --version", "rg --version", "sort --help", "cat ~/notes.txt", "cat file~",
	]) {
		it(`is read-only: ${command}`, () => assert.equal(allReadOnly(command), true));
	}
});

describe("the tokenizer splits where bash splits, and nowhere else", () => {
	const NBSP = "\u00a0";

	it("keeps a no-break space, a carriage return, a vertical tab and a form feed inside a redirection target", () => {
		for (const blank of [NBSP, "\r", "\v", "\f"]) {
			const analysis = analyzeBash(`printf x >&2${blank}/../.git/config`);
			assert.deepEqual(analysis.redirections, [`2${blank}/../.git/config`], JSON.stringify(blank));
			assert.ok(analysis.opaque.includes("redirection"), JSON.stringify(blank));
			assert.deepEqual(analysis.segments, [["printf", "x"]], JSON.stringify(blank));
		}
	});

	it("reads a quoted or escaped redirection target as the shell does", () => {
		assert.deepEqual(analyzeBash("cat < .e''nv").inputs, [".env"]);
		assert.deepEqual(analyzeBash("cat < .e\\nv").inputs, [".env"]);
		assert.deepEqual(analyzeBash('echo x > "a b"').redirections, ["a b"]);
		assert.deepEqual(analyzeBash("echo x >'out'.txt").redirections, ["out.txt"]);
		assert.ok(analyzeBash("cat < ~root/x").opaque.includes("tilde expansion"));
		assert.ok(analyzeBash("echo x > ~+/y").opaque.includes("tilde expansion"));
	});

	it("takes an input redirection for a read, not for a construct that hides the command", () => {
		const analysis = analyzeBash("wc -l < README.md");
		assert.deepEqual(analysis.opaque, []);
		assert.deepEqual(analysis.inputs, ["README.md"]);
		assert.deepEqual(analysis.segments, [["wc", "-l"]]);
	});

	it("tells a descriptor from a file after >& and <&", () => {
		assert.deepEqual(analyzeBash("make 2>&1").opaque, []);
		assert.deepEqual(analyzeBash("make >&2").opaque, []);
		assert.deepEqual(analyzeBash("make 2>&-").opaque, []);
		assert.deepEqual(analyzeBash("make >&log").redirections, ["log"]);
		assert.deepEqual(analyzeBash("make >&'2'").redirections, ["2"]);
		assert.ok(analyzeBash("make >").opaque.includes("redirection"));
	});

	it("keeps analysing after a comment", () => {
		assert.deepEqual(analyzeBash("ls # then delete"), { ...analyzeBash("ls"), segments: [["ls"]] });
		assert.deepEqual(analyzeBash("true # note\ncat .env").segments, [["true"], ["cat", ".env"]]);
		assert.deepEqual(analyzeBash("true # it's fine\ncat .env").segments, [["true"], ["cat", ".env"]]);
		assert.deepEqual(analyzeBash("echo a#b").segments, [["echo", "a#b"]]);
	});

	it("skips a here-document body and keeps analysing after its delimiter", () => {
		const analysis = analyzeBash("git commit -F - <<'EOF'\nFix: don't crash\nEOF\ngit push");
		assert.deepEqual(analysis.segments, [["git", "commit", "-F", "-"], ["git", "push"]]);
		assert.deepEqual(analysis.embedded, ["Fix: don't crash"]);
		assert.ok(analysis.opaque.includes("here-document"));
		assert.deepEqual(analyzeBash("cat <<-END\n\tbody\n\tEND\nls").segments, [["cat"], ["ls"]]);
	});

	it("says which commands read the output of the one before", () => {
		assert.deepEqual(analyzeBash("cat a | rg x; rg y && ls || rg z").piped, [false, true, false, false, false]);
	});

	for (const command of ["cat {.env,\\ }", "cat {.env,' '}", 'cat {.env,"x y"}', `cat {.env,${NBSP}}`, "echo {a..c}", "rm file.{a,b}", "echo a{b,c}d", "echo {a,b}{c,d}", "echo {a,{b,c}}", "echo {x}y,z}", `echo ${"{a,b}".repeat(200)}`]) {
		it(`flags brace expansion in: ${command}`, () => {
			assert.ok(analyzeBash(command).opaque.includes("brace expansion"));
		});
	}

	for (const command of ["git show HEAD@{1}", "git log @{u}..", "git stash show stash@{0}", "git log HEAD@{2.days.ago}", "git rev-parse @{upstream}", "echo {}", "echo x{", "echo {a,b", "echo a}b,c"]) {
		it(`leaves the braces of ${command} alone`, () => {
			assert.deepEqual(analyzeBash(command).opaque, []);
		});
	}

	it("scans a long run of braces in linear time", (t) => {
		// A removed work bound must fail this test without blocking the mutation runner.
		const scan = spawnSync(process.execPath, [fileURLToPath(new URL("./fixtures/brace-cost.ts", import.meta.url))], {
			encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024,
		});
		const started = scan.stdout?.split("\n").includes("SEPIA_BRACE_SCAN_STARTED");
		const timedOut = scan.error !== undefined && "code" in scan.error && scan.error.code === "ETIMEDOUT" && scan.signal === "SIGKILL";
		const measured = /^SEPIA_BRACE_SCAN_CPU ([0-9.]+)$/m.exec(scan.stdout ?? "");
		const spent = measured ? Number(measured[1]) : NaN;
		const expired = timedOut && measured === null;
		const completed = !scan.error && scan.signal === null && Number.isFinite(spent) &&
			(scan.status === 0 && spent < 1000 || scan.status === 1 && spent >= 1000);
		if (!started || !expired && !completed) {
			// A failed import/spawn or an unexpected crash is not a killed performance mutant.
			t.skip(`the isolated CPU witness has no consistent outcome (started=${!!started}, timeout=${timedOut}, measured=${measured !== null})`);
			process.exitCode = 1;
			return;
		}
		assert.equal(expired, false, "scan exceeded its 30-second collector deadline after starting; CPU duration unavailable");
		assert.ok(spent < 1000, `${Math.round(spent)} ms`);
	});
});

describe("an option whose value is optional never swallows the next word", () => {
	for (const command of [
		"git diff -M --output=f", "git log -1 -C --output=f", "git diff -U --output=f", "git diff -B --output=f", "git diff --submodule --output=f",
		"git diff --ignore-submodules --output=f", "git diff --color-moved --output=f", "git diff --unified --output=f", "git log -1 --pretty --output=f",
		"git log -1 --notes --output=f", "git log --format --output=f", "git log --min-parents --output=f", "git log --max-parents --output=f",
		"git shortlog --format --output=f", "git reflog --notes --output=f", "git whatchanged -M --output=f", "git show --unified --output=f",
		"git rev-list -M --output=f HEAD", "git blame -CL -Sid_rsa README", "git status -u --output=f", "git branch --abbrev planted",
		"git branch --color planted", "git tag --column planted", "git tag -n planted", "date -Id -fserver.pem", "date -I -f list.txt",
		// A value taken from the next word is never a word that looks like an option.
		"git log --author --output=f", "git log -n --output=f", "grep -e -f patterns.txt", "sort -k --output=f", "git log -S --output=f",
	]) {
		it(`is not read-only: ${command}`, () => assert.equal(isReadOnlyInvocation(words(command)), false));
	}

	for (const command of ["cp --preserve -Lout f", "cp --reflink -Hout f", "cp -RL d copy", "cp -L a b", "cp -H a b", "cp --dereference a b"]) {
		it(`is not a plain file command: ${command}`, () => assert.equal(isFileCommand(words(command)), false));
	}

	// The word behind such an option is still read as what it is: the directory to write into, and `f` the one source.
	for (const command of ["cp --preserve -tout f", "cp --reflink -tout f", "cp --update -tout f", "mv --update -tout f"]) {
		it(`reads the directory to write into behind it: ${command}`, () => {
			const roles = transferRead(words(command), words(command), () => false, false)?.roles;
			assert.deepEqual([roles?.sources, roles?.destination], [["f"], "out"]);
		});
	}

	for (const command of [
		"git diff -M90", "git diff -M", "git diff -U5", "git log --pretty=oneline", "git log --pretty", "git diff --unified=3", "git log -n 5", "git log -n5",
		"git log --max-count 5", "git log --since yesterday", "git log --author jo", "git log --format=%h", "git status -uno", "git branch --abbrev=8",
		"git branch --contains HEAD", "git tag -n5 --list", "date -Iseconds", "date -I", "date -d tomorrow +%F", "git shortlog -sn --all", "grep -e needle file",
		"sort -k 2 data.csv", "git blame -M -L 1,5 src/a.ts",
	]) {
		it(`is read-only: ${command}`, () => assert.equal(isReadOnlyInvocation(words(command)), true));
	}

	for (const command of ["cp --preserve=mode a b", "cp -a src copy", "cp --update a b", "mv -u a b", "mkdir -m 755 x"]) {
		it(`is a plain file command: ${command}`, () => assert.equal(isFileCommand(words(command)), true));
	}
});

describe("commands that read more than the files they are given are not in the table", () => {
	for (const command of [
		"grep -d recurse TOKEN .", "grep --directories=recurse TOKEN .", "grep -D read x data", "diff -r a b", "diff -rN a b", "diff --recursive a b",
		"rg -L TOKEN", "rg --follow TOKEN", "git grep --untracked TOKEN", "git grep --no-index TOKEN", "git diff --no-index a b",
		"git cat-file --batch", "git cat-file --batch-check", "npm view left-pad version", "npm info left-pad", "npm outdated", "pnpm ls", "pnpm why x",
		"pnpm outdated", "fd -L x",
	]) {
		it(`is not read-only: ${command}`, () => assert.equal(isReadOnlyInvocation(words(command)), false));
	}

	it("names what a content search would descend into", () => {
		assert.equal(directorySearch(words("rg TODO"), false), "working directory");
		assert.equal(directorySearch(words("rg TODO"), true), undefined);
		assert.deepEqual(directorySearch(words("rg -n TODO src lib"), false), ["src", "lib"]);
		assert.deepEqual(directorySearch(words("rg -e TODO src"), false), ["src"]);
		assert.equal(directorySearch(words("rg --files src"), false), undefined);
		assert.deepEqual(directorySearch(words("diff -u a b"), false), ["a", "b"]);
		assert.equal(directorySearch(words("grep TODO src"), false), undefined);
		assert.equal(directorySearch(words("ls -R"), false), undefined);
	});
});

describe("the files a command names", () => {
	it("finds the search pattern whatever the spelling of the option that gives it", () => {
		for (const command of ["grep -eTOKEN .env", "rg -eTOKEN .env", "grep -ieTOKEN .env", "grep -ie TOKEN .env", "grep --regexp=TOKEN .env", "grep --regexp TOKEN .env", "grep -- -. .env", "rg -- -. .env", "grep -r -e TOKEN .env", "grep -r -- -. .env"]) {
			assert.ok(pathArguments(words(command)).includes(".env"), command);
		}
	});

	it("does not take a search pattern or an option value for a file", () => {
		assert.deepEqual(pathArguments(words("grep TOKEN README.md")), ["README.md"]);
		assert.deepEqual(pathArguments(words("rg -n /api/users src")), ["src"]);
		assert.deepEqual(pathArguments(words("grep -n -e id_rsa README")), ["README"]);
		assert.deepEqual(pathArguments(words("find . -name .env")), ["."]);
		assert.deepEqual(pathArguments(words("find src lib -name '*.pem' -newer ref.txt")), ["src", "lib", "ref.txt"]);
		assert.deepEqual(pathArguments(words("find -H vendor -type f")), ["vendor"]);
		assert.deepEqual(pathArguments(words("fd .env")), []);
		assert.deepEqual(pathArguments(words("fd -e pem . src")), ["src"]);
		assert.deepEqual(pathArguments(words("git log -S.env")), []);
		assert.deepEqual(pathArguments(words("git log --grep=.pem")), []);
		assert.deepEqual(pathArguments(words("git grep TOKEN src")), ["src"]);
	});

	it("finds the file inside a git revision, a stage or a line range", () => {
		assert.ok(pathArguments(words("git show HEAD:.env")).includes(".env"));
		assert.ok(pathArguments(words("git show :0:.env")).includes(".env"));
		assert.ok(pathArguments(words("git log -L1,5:.env")).includes(".env"));
		assert.ok(pathArguments(words("git log -L 1,5:.env")).includes(".env"));
		assert.ok(pathArguments(words("git cat-file -p HEAD:server.pem")).includes("server.pem"));
	});

	it("takes every attached short-option value of an unknown command for a possible file", () => {
		assert.deepEqual(pathArguments(words("tool -fserver.pem -t/out --key=id_rsa data")), ["server.pem", "/out", "id_rsa", "data"]);
	});
});

describe("what find is told to run", () => {
	it("is a command of the segment for each -exec, -execdir, -ok and -okdir: its words up to the ; or the + that ends it, the starting points of the find where {} stands", () => {
		for (const [line, runs] of [
			["find . -maxdepth 0 -exec cp -r stash/bin later ;", [["cp", "-r", "stash/bin", "later"]]],
			["find . -maxdepth 0 -exec rm -rf later ; -exec ln -sT stash later ;", [["rm", "-rf", "later"], ["ln", "-sT", "stash", "later"]]],
			["find later -maxdepth 0 -exec mv {} old ;", [["mv", "later", "old"]]],
			["find a b -name x -exec mv {} {}.bak ;", [["mv", "a", "b", "a.bak", "b.bak"]]],
			["find a b -type f -exec grep -l x {} +", [["grep", "-l", "x", "a", "b"]]],
			["find -name x -execdir cat {} ;", [["cat", "."]]],
			["find -H -O3 -D tree a -ok rm {} ;", [["rm", "a"]]],
			["find a ( -name x -o -name y ) -okdir rm {} ;", [["rm", "a"]]],
			["find a ! -name x -exec echo + {} ;", [["echo", "+", "a"]]],
			["find a -exec {} ;", [["a"]]],
			["find a -exec echo {} + -name y -exec cat x ;", [["echo", "a"], ["cat", "x"]]],
			// A command with no end is one find refuses: its words are kept.
			["find a -exec cat x", [["cat", "x"]]],
			["find a -name x", []],
			["find a -exec ;", []],
		] as [string, string[][]][]) {
			assert.deepEqual(runByFind(line.split(" "), 0), runs, line);
		}
		assert.deepEqual(runByFind(["env", "find", "a", "-exec", "cat", "{}", ";"], 1), [["cat", "a"]]);
	});

	it("is what the real find hands the program it runs, at each of its starting points", () => {
		const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-find-"));
		for (const name of ["a", "b"]) writeFileSync(path.join(folder, name), "");
		for (const line of [
			"find a b -maxdepth 0 -exec echo x {} y ;",
			"find a b -maxdepth 0 -exec echo x {} +",
			"find a -maxdepth 0 -exec echo {}.bak {} ;",
			"find -maxdepth 0 -exec echo {} ;",
			"find a -maxdepth 0 -exec echo 1 ; -exec echo 2 {} ;",
			"find -H a -maxdepth 0 -exec echo {} ;",
			"find a -maxdepth 0 -exec echo + {} ;",
			"find a -maxdepth 0 -exec echo {} + -name b",
			// A test of the expression may keep a starting point from the program: what find hands is among the words read.
			"find a b -maxdepth 0 ( -name a -exec echo in {} ; )",
			"find a b -maxdepth 0 -name b -exec echo {} ;",
		]) {
			const words = line.split(" ");
			const ran = spawnSync(words[0], words.slice(1), { cwd: folder, encoding: "utf8" });
			assert.equal(ran.status, 0, `${line}: ${ran.stderr}`);
			const handed = ran.stdout.split(/\s+/).filter(Boolean);
			const read = runByFind(words, 0);
			assert.ok(read.length > 0 && read.every((run) => run[0] === "echo"), line);
			// Every word find hands the program is a word of a command read; where no test keeps a starting point from it, every word read is handed.
			const given = read.flatMap((run) => run.slice(1));
			assert.deepEqual(handed.filter((word) => !given.includes(word)), [], line);
			if (!line.includes("-name")) assert.deepEqual([...new Set(handed)].sort(), [...new Set(given)].sort(), line);
		}
		// Below a starting point, what find hands starts with it.
		const deep = spawnSync("find", [".", "-exec", "echo", "{}", ";"], { cwd: folder, encoding: "utf8" });
		assert.deepEqual(deep.stdout.split("\n").filter(Boolean).sort(), [".", "./a", "./b"]);
	});

	it("is read by the forms of the segment, alone and behind a wrapper, with the forms of a wrapper find is told to run", () => {
		const forms = (line: string): string[] => analyzeBash(line).segments.flatMap((segment) => commandForms(segment)).map((form) => form.join(" "));
		assert.deepEqual(forms("find . -maxdepth 0 -exec cp -r stash/bin later \\;"), ["find . -maxdepth 0 -exec cp -r stash/bin later ;", "cp -r stash/bin later"]);
		assert.deepEqual(forms("find later -maxdepth 0 -exec mv {} old \\; -exec ln -sT stash {} \\;").slice(1), ["mv later old", "ln -sT stash later"]);
		assert.ok(forms("env find a -exec rm {} \\;").includes("rm a"));
		assert.ok(forms("timeout 9 find a -exec rm {} \\;").includes("rm a"));
		assert.ok(forms("find a -exec env rm {} \\;").includes("rm a"));
		assert.ok(forms("find a -exec sh -c 'git push' \\;").includes("git push"));
		// A find that is told to run nothing has the one form it had.
		assert.deepEqual(forms("find src -name '*.ts' -newer x"), ["find src -name *.ts -newer x"]);
		// A word of a program that is no find is no command.
		assert.deepEqual(forms("grep -exec rm x"), ["grep -exec rm x"]);
	});
});

describe("what a line may run, behind whatever is put in front of it", () => {
	const mayRun = (command: string, expected: string): boolean =>
		analyzeBash(command).segments.some((segment) => possibleCommands(segment).some((form) => form.join(" ") === expected || form.join(" ").startsWith(`${expected} `)));
	const runs = (command: string, program: string): boolean => analyzeBash(command).segments.some((segment) => commandForms(segment).some((form) => form[0] === program));

	for (const command of [
		"env -u X git push", "env -i git push origin", "timeout -s INT 9 git push", "timeout --signal=INT 9 git push", "exec -a x git push", "stdbuf -o L git push",
		"xargs -a F git push", "sudo -u root git push", "doas -u root git push", "nice -n 5 git push", "time -p git push", "eval git push", "eval 'git push'",
		"coproc git push", "A+=1 git push", "a[0]=1 git push", "git --config-env k=V push", "git --config-env=k=V push", "git -c alias.p=push p",
		"git -calias.p=push p", "git -C . --no-pager push", "/usr/bin/git push", "bash -c 'cd . && git push'", 'sh -c "true; git push origin"', "unknownwrapper --flag git push",
	]) {
		it(`sees git push in: ${command}`, () => assert.ok(mayRun(command, "git push")));
	}

	it("cannot know an alias that comes from the environment, and says so", () => {
		for (const command of ["git --config-env alias.p=VAR p", "git --config-env=alias.p=VAR p"]) {
			const forms = possibleCommands(words(command));
			assert.ok(forms.some((form) => form[0] === "git" && form[1] === UNKNOWN_GIT_SUBCOMMAND), command);
		}
	});

	for (const command of ["env -u X pi -p hi", "npx pi -p hi", "node node_modules/.bin/pi -p hi", "time -p pi -p hi", "eval pi -p hi", "sh -c 'cd x && pi -p hi'", "A+=1 pi -p hi", "exec -a x pi"]) {
		it(`sees the program pi in: ${command}`, () => assert.ok(runs(command, "pi")));
	}

	it("does not take an argument of an ordinary command for a program", () => {
		assert.equal(runs("grep pi notes.txt", "pi"), false);
		assert.equal(runs("cat codex", "codex"), false);
	});

	it("keeps a form short, however long the line", () => {
		const long = `git ${"x ".repeat(5000)}`;
		const started = threadTime();
		const forms = possibleCommands(words(long));
		assert.ok(forms.every((form) => form.length <= 17));
		const spent = threadTime() - started;
		assert.ok(spent < 1000, `${Math.round(spent)} ms`);
	});
});
