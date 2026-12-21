/**
 * Which command of a line may run before which: what the analysis claims, held against the
 * real bash.
 *
 * Lines are generated around every construct of bash that decides when a command runs, as its
 * manual lists them (SHELL GRAMMAR: lists, pipelines, compound commands, coprocesses, function
 * definitions; EXPANSION: command, arithmetic and process substitution; REDIRECTION: here
 * documents and here strings), with the builtins that move a command in time (`eval`, `trap`,
 * `wait`). Every command of a line is a marker: it writes its mark and "s" to the log of its
 * line, waits a moment, then writes its mark and "e". Each bash runs each line inside the
 * confined namespace, and the log says which marker started before which other one had ended.
 *
 * The claim of the analysis, for two commands of a line, is that one does not start before the
 * other has ended, or that it may. A pair the log shows and the analysis does not claim is a
 * failure. The pairs it claims and no bash showed are counted: the analysis is a superset.
 * Nothing here knows how the analysis orders a line: bash is the reference, and the engine asks
 * the same function (`behindOneOf`).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeBash, behindOneOf, withItsScripts, wrappers } from "../../extensions/permissions/bash-analysis.ts";
import { canConfine, runProgramConfined } from "./confined.ts";
import { quote, random } from "./lines.ts";

/** A marker of a line: its mark, and the elements of the pipes it stands in, the outermost first. */
interface Mark {
	id: string;
	pipes: string[];
}

/** A line being written: its markers, and the names it has given out. */
class Line {
	readonly marks: Mark[] = [];
	private readonly pipes: string[] = [];
	private names = 0;

	/** A marker: `m` ends with 0, `mf` with 1, `ms` waits several times as long. */
	mark(command: "m" | "mf" | "ms" = "m"): string {
		const id = `q${this.marks.length}z`;
		this.marks.push({ id, pipes: [...this.pipes] });
		return `${command} ${id}`;
	}

	/** A name no other construct of the line has: a function, a variable, the delimiter of a here-document. */
	name(prefix: string): string {
		return `${prefix}${this.names++}`;
	}

	/** The elements of a pipe, each written while the line knows which element it is writing. */
	piped(elements: readonly (() => string)[], operator: "|" | "|&" = "|"): string {
		const pipe = this.name("P");
		return elements
			.map((element, index) => {
				this.pipes.push(`${pipe}.${index}`);
				const text = element();
				this.pipes.pop();
				return text;
			})
			.join(` ${operator} `);
	}
}

/**
 * A construct: what it writes around the lists it holds. `list` gives a list of commands that
 * may hold a here-document, so a line break follows it wherever it stands; `plain` gives
 * markers alone, which may stand between backquotes.
 */
interface Construct {
	name: string;
	write: (line: Line, list: () => string, plain: () => string) => string;
}

const m = (line: Line): string => line.mark();
const group = (text: string): string => `{ ${text}\n}`;

const CONSTRUCTS: Construct[] = [
	// Lists: one command after the other, or the second by the status of the first.
	{ name: "; between two commands", write: (line) => `${m(line)}; ${m(line)}; ${m(line)}` },
	{ name: "a line break between two lists", write: (_line, list) => `${list()}\n${list()}` },
	{ name: "&& behind a command that succeeds", write: (line, list) => `${m(line)} && ${group(list())} && ${m(line)}` },
	{ name: "&& behind a command that fails", write: (line, list) => `${line.mark("mf")} && ${group(list())}\n${m(line)}` },
	{ name: "|| behind a command that fails", write: (line, list) => `${line.mark("mf")} || ${group(list())}\n${m(line)}` },
	{ name: "|| behind a command that succeeds", write: (line) => `${m(line)} || ${m(line)}; ${m(line)}` },
	// Pipes. The analysis reads a pipe in the order of its text: the one exception of the verdict.
	{ name: "a pipe", write: (line, list) => `${line.piped([() => group(list()), () => m(line)])}\n${m(line)}` },
	{ name: "a pipe of three commands", write: (line) => line.piped([() => m(line), () => m(line), () => m(line)]) },
	{ name: "|& between two commands", write: (line, list) => line.piped([() => m(line), () => group(list())], "|&") },
	// A job in the background.
	{ name: "& behind a command", write: (line) => `${m(line)} & ${m(line)}; ${m(line)}` },
	{ name: "& and a line break", write: (line, list) => `${group(list())} &\n${list()}` },
	{ name: "& behind a slow command, and commands behind it", write: (line) => `${line.mark("ms")} & ${m(line)}; ${m(line)}` },
	{ name: "& behind a list of && ", write: (line) => `${m(line)} && ${line.mark("ms")} & ${m(line)}` },
	{ name: "& behind a group, then a list", write: (line, list) => `${m(line)}; ${group(`${line.mark("ms")}\n${list()}`)} & ${m(line)}\n${m(line)}` },
	{ name: "two jobs", write: (line) => `${line.mark("ms")} & ${line.mark("ms")} & ${m(line)}` },
	{ name: "a job that ends alone", write: (line, list) => `${group(list())} &` },
	{ name: "a job in a subshell, and a command behind the subshell", write: (line) => `( ${line.mark("ms")} & ${m(line)} ); ${m(line)}` },
	{ name: "wait behind a job", write: (line, list) => `${group(list())} & wait\n${m(line)}` },
	{ name: "wait behind two jobs and a command", write: (line) => `${line.mark("ms")} & ${m(line)} & ${m(line)}; wait; ${m(line)}` },
	{ name: "wait for one job of two", write: (line) => `${line.mark("ms")} & ${m(line)} & wait $!; ${m(line)}` },
	// Groups.
	{ name: "a subshell", write: (line, list) => `( ${list()}\n)\n${m(line)}` },
	{ name: "a group between braces", write: (line, list) => `${group(list())}\n${m(line)}` },
	// Loops.
	{ name: "for over two words", write: (line, list) => `${m(line)}; for ${line.name("i")} in 1 2; do ${list()}\ndone\n${m(line)}` },
	{ name: "for over the words a substitution prints", write: (line, list) => `for ${line.name("i")} in $(${m(line)}; echo 1 2); do ${list()}\ndone` },
	{ name: "for over the positional parameters", write: (line, list) => `set -- 1 2; for ${line.name("i")}; do ${list()}\ndone` },
	{ name: "for with three expressions", write: (line, list) => {
		const i = line.name("i");
		return `for ((${i} = 0; ${i} < 2; ${i}++)); do ${list()}\ndone\n${m(line)}`;
	} },
	{ name: "for with braces in the place of do and done", write: (line, list) => `for ${line.name("i")} in 1 2; ${group(list())}\n${m(line)}` },
	{ name: "select fed two answers", write: (line, list) => `select ${line.name("i")} in a b; do ${list()}\ndone <<< $'1\\n1'\n${m(line)}` },
	{ name: "while a marker and a count succeed", write: (line, list) => {
		const n = line.name("n");
		return `${n}=0; while ${m(line)}; [ $((${n} += 1)) -le 2 ]; do ${list()}\ndone\n${m(line)}`;
	} },
	{ name: "while fed two lines", write: (line, list) => `while read -r ${line.name("i")}; do ${list()}\ndone <<< $'a\\nb'` },
	{ name: "until a count is reached", write: (line, list) => {
		const n = line.name("n");
		return `${n}=0; until ${m(line)}; [ $((${n} += 1)) -gt 2 ]; do ${list()}\ndone\n${m(line)}`;
	} },
	{ name: "a loop left by break", write: (line, list) => `while ${m(line)}; do ${list()}\nbreak; ${m(line)}; done; ${m(line)}` },
	// Branches.
	{ name: "if with a condition that succeeds", write: (line, list) => `if ${m(line)}; then ${list()}\nelse ${m(line)}; fi; ${m(line)}` },
	{ name: "if with a condition that fails, elif and else", write: (line, list) => `if ${line.mark("mf")}; then ${m(line)}; elif ${line.mark("mf")}; then ${m(line)}; else ${list()}\nfi` },
	{ name: "if with a group for its condition", write: (line, list) => `if ${group(list())}; then ${m(line)}; fi` },
	{ name: "case with the branch that matches", write: (line, list) => `case x in y) ${m(line)};; x) ${list()}\n;; *) ${m(line)};; esac; ${m(line)}` },
	{ name: "case that falls through", write: (line, list) => `case x in x) ${m(line)} ;& y) ${list()}\n;;& *) ${m(line)};; esac` },
	{ name: "case on what a substitution prints", write: (line, list) => `case $(${m(line)}; echo x) in x) ${list()}\n;; esac` },
	// time and !.
	{ name: "time", write: (line, list) => `time ${group(list())}\n${m(line)}` },
	{ name: "time -p", write: (line) => `time -p ${m(line)}; ${m(line)}` },
	{ name: "!", write: (line, list) => `! ${group(list())}\n${m(line)}` },
	// Functions, in both forms: defined before and after what calls them, called once and twice.
	{ name: "a function called once", write: (line, list) => {
		const f = line.name("f");
		return `${f}() { ${list()}\n}\n${m(line)}; ${f}; ${m(line)}`;
	} },
	{ name: "a function called twice", write: (line, list) => {
		const f = line.name("f");
		return `${f}() { ${list()}\n}\n${f}; ${m(line)}; ${f}`;
	} },
	{ name: "a function named by the reserved word", write: (line, list) => {
		const f = line.name("f");
		return `function ${f} { ${list()}\n}\n${m(line)}; ${f}`;
	} },
	{ name: "a function named by the reserved word and parentheses", write: (line, list) => {
		const f = line.name("f");
		return `${m(line)}; function ${f}() { ${m(line)}; ${list()}\n}; ${f}; ${m(line)}`;
	} },
	{ name: "a function whose body is a subshell", write: (line, list) => {
		const f = line.name("f");
		return `${f}() ( ${list()}\n)\n${f}; ${m(line)}`;
	} },
	{ name: "a function whose body is a loop", write: (line, list) => {
		const f = line.name("f");
		return `${f}() for ${line.name("i")} in 1 2; do ${list()}\ndone\n${f}; ${m(line)}`;
	} },
	{ name: "a function defined behind the function that calls it", write: (line, list) => {
		const [f, g] = [line.name("f"), line.name("f")];
		return `${g}() { ${m(line)}; ${f}; }; ${f}() { ${list()}\n}; ${m(line)}; ${g}; ${m(line)}`;
	} },
	{ name: "a function defined in a loop behind its call", write: (line, list) => {
		const f = line.name("f");
		return `for ${line.name("i")} in 1 2; do ${f} 2>/dev/null; ${m(line)}; ${f}() { ${list()}\n}; done`;
	} },
	{ name: "a function never called", write: (line, list) => `${line.name("f")}() { ${list()}\n}\n${m(line)}` },
	{ name: "a function called in the background", write: (line) => {
		const f = line.name("f");
		return `${f}() { ${line.mark("ms")}; }; ${f} & ${m(line)}; ${m(line)}`;
	} },
	{ name: "a function called by a word a variable holds", write: (line, list) => {
		const [f, x] = [line.name("f"), line.name("x")];
		return `${x}=${f}; ${f}() { ${list()}\n}; ${m(line)}; $${x}; ${m(line)}; $${x}`;
	} },
	{ name: "a function whose definition is fed a here-document", write: (line, list) => {
		const [f, end] = [line.name("f"), line.name("E")];
		return `${f}() { ${m(line)}; } <<${end}\n$(${list()}\n)\n${end}\n${m(line)}; ${f}; ${f}`;
	} },
	// A coprocess.
	{ name: "coproc with a simple command", write: (line) => `coproc ${line.mark("ms")}; ${m(line)}; ${m(line)}` },
	{ name: "coproc with a group", write: (line, list) => `coproc ${group(list())}\n${m(line)}` },
	{ name: "coproc with a name and a group", write: (line, list) => `coproc ${line.name("C")} ${group(`${line.mark("ms")}\n${list()}`)}\n${m(line)}; ${m(line)}` },
	// Process substitution, both ways.
	{ name: "<( ) among the words of a command", write: (line, list) => `${m(line)} <(${list()}\n)\n${m(line)}` },
	{ name: "<( ) with a slow command, and commands behind", write: (line) => `${m(line)} <(${line.mark("ms")}); ${m(line)}; ${m(line)}` },
	{ name: "> >( )", write: (line, list) => `${m(line)} > >(${list()}\n)\n${m(line)}` },
	{ name: "< <( )", write: (line, list) => `${m(line)} < <(${list()}\n)` },
	{ name: "two <( ) of one command", write: (line) => `${m(line)} <(${line.mark("ms")}) <(${m(line)})` },
	// Command substitution: in a word, in an assignment, in the target of a redirection, in a here-string, in a parameter, between backquotes, in arithmetic.
	{ name: "$( ) in a word", write: (line, list) => `${m(line)} $(${list()}\n) $(${m(line)})\n${m(line)}` },
	{ name: "$( ) in a word in quotes", write: (line, list) => `${m(line)} "a $(${list()}\n) b"` },
	{ name: "$( ) in an assignment of its own", write: (line, list) => `${line.name("x")}=$(${list()}\n); ${m(line)}` },
	{ name: "$( ) in an assignment in front of a command", write: (line, list) => `${line.name("x")}=$(${list()}\n) ${m(line)}` },
	{ name: "$( ) in the target of a redirection", write: (line, list) => `${m(line)} $(${m(line)}) > /dev/null$(${list()}\n)` },
	{ name: "$( ) in a here-string", write: (line, list) => `${m(line)} <<< "$(${list()}\n)"` },
	{ name: "$( ) in the default of a parameter", write: (line, list) => `${m(line)} \${${line.name("u")}:-$(${list()}\n)}` },
	{ name: "backquotes", write: (line, _list, plain) => `${m(line)} \`${plain()}\`; ${m(line)}` },
	{ name: "$( ) in arithmetic", write: (line, list) => `${m(line)} $(( $(${list()}\necho 1) + 1 ))` },
	{ name: "$( ) in an arithmetic command", write: (line, list) => `(( ${line.name("y")} = $(${list()}\necho 1) + 1 )); ${m(line)}` },
	{ name: "$( ) inside $( )", write: (line, list) => `${m(line)} $(${m(line)} $(${list()}\n); ${m(line)})` },
	// A here-document: its delimiter quoted and not, `<<-`, feeding a simple command, a group, a subshell, a loop.
	{ name: "a here-document that feeds a simple command", write: (line, list) => {
		const end = line.name("E");
		return `${m(line)} <<${end}\n$(${list()}\n)\n${end}\n${m(line)}`;
	} },
	{ name: "a here-document with a quoted delimiter", write: (line) => {
		const end = line.name("E");
		return `${m(line)} <<'${end}'\n$(${m(line)})\n${end}\n${m(line)}`;
	} },
	{ name: "a here-document whose tabs are taken off", write: (line, list) => {
		const end = line.name("E");
		return `${m(line)} <<-${end}\n\t$(${list()}\n)\n\t${end}`;
	} },
	{ name: "a here-document that feeds a group", write: (line, list) => {
		const end = line.name("E");
		return `{ ${m(line)}; ${m(line)}; } <<${end}\n$(${list()}\n)\n${end}`;
	} },
	{ name: "a here-document that feeds a subshell", write: (line, list) => {
		const end = line.name("E");
		return `( ${m(line)} ) <<${end}\n$(${list()}\n)\n${end}`;
	} },
	{ name: "a here-document that feeds a loop", write: (line, list) => {
		const end = line.name("E");
		return `while read -r ${line.name("i")}; do ${m(line)}; done <<${end}\n$(${list()}\n)\nx\n${end}`;
	} },
	{ name: "a here-document that feeds a branch", write: (line, list) => {
		const end = line.name("E");
		return `if ${m(line)}; then ${m(line)}; fi <<${end}\n$(${list()}\n)\n${end}`;
	} },
	{ name: "a here-document with backquotes", write: (line, _list, plain) => {
		const end = line.name("E");
		return `${m(line)} <<${end}\n\`${plain()}\`\n${end}`;
	} },
	{ name: "a here-document with a substitution in the default of a parameter", write: (line, list) => {
		const end = line.name("E");
		return `${m(line)} <<${end}\n\${${line.name("u")}:-$(${list()}\n)}\n${end}`;
	} },
	{ name: "a here-document in front of the words of its command", write: (line, list) => {
		const end = line.name("E");
		return `${m(line)} $(${m(line)}) <<${end} $(${m(line)})\n$(${list()}\n)\n${end}`;
	} },
	{ name: "a here-document and commands behind it on its line", write: (line, list) => {
		const end = line.name("E");
		return `${m(line)}; ${m(line)} <<${end}; ${m(line)}\n$(${list()}\n)\n${end}\n${m(line)}`;
	} },
	{ name: "two here-documents of one command", write: (line, list) => {
		const [first, second] = [line.name("E"), line.name("E")];
		return `${m(line)} <<${first} <<${second}\n$(${m(line)})\n${first}\n$(${list()}\n)\n${second}`;
	} },
	{ name: "a here-document of a command in a pipe", write: (line, list) => {
		const end = line.name("E");
		// The body is expanded in the element of the pipe its command stands in.
		let body = "";
		const pipe = line.piped([
			() => {
				const command = `${m(line)} <<${end}`;
				body = list();
				return command;
			},
			() => m(line),
		]);
		return `${pipe}\n$(${body}\n)\n${end}`;
	} },
	{ name: "a here-document of a command behind &&", write: (line, list) => {
		const end = line.name("E");
		return `${m(line)} && ${m(line)} <<${end}\n$(${list()}\n)\n${end}`;
	} },
	{ name: "a here-document of a command in the background", write: (line, list) => {
		const end = line.name("E");
		return `${line.mark("ms")} <<${end} &\n$(${list()}\n)\n${end}\n${m(line)}`;
	} },
	{ name: "a here-document of a command inside a loop", write: (line, list) => {
		const end = line.name("E");
		return `for ${line.name("i")} in 1 2; do ${m(line)} <<${end}\n$(${list()}\n)\n${end}\ndone`;
	} },
	{ name: "a here-document of the condition of a loop", write: (line, list) => {
		const [n, end] = [line.name("n"), line.name("E")];
		return `${n}=0; while [ $((${n} += 1)) -le 2 ] <<${end}\n$(${list()}\n)\n${end}\ndo ${m(line)}; done`;
	} },
	// The expansions of one command: its words, its assignments, the targets of its redirections, the bodies of its here-documents; a compound command against its redirections.
	{ name: "a redirection in front of the words of its command", write: (line, list) => `> /dev/null$(${m(line)}) ${m(line)} $(${list()}\n)` },
	{ name: "an assignment in front of a command whose words hold a substitution", write: (line, list) => `${line.name("x")}=$(${m(line)}) ${m(line)} $(${list()}\n)` },
	{ name: "a redirection in front of an assignment", write: (line, list) => `> /dev/null$(${m(line)}) ${line.name("x")}=$(${list()}\n)\n${m(line)}` },
	{ name: "a here-document in front of the target of a redirection", write: (line, list) => {
		const end = line.name("E");
		return `${m(line)} <<${end} 2> /dev/null$(${m(line)})\n$(${list()}\n)\n${end}`;
	} },
	{ name: "a group with a substitution in the target of its redirection", write: (line, list) => `{ ${m(line)}; ${list()}\n} 2> /dev/null$(${list()}\n)\n${m(line)}` },
	{ name: "a subshell with a substitution in the target of its redirection", write: (line, list) => `( ${list()}\n) 2> /dev/null$(${m(line)})` },
	{ name: "a branch with a substitution in the target of its redirection", write: (line, list) => `if ${m(line)}; then ${list()}\nfi > /dev/null$(${m(line)})\n${m(line)}` },
	{ name: "a loop with a substitution in the target of its redirection", write: (line, list) => `for ${line.name("i")} in 1 2; do ${list()}\ndone > /dev/null$(${m(line)})` },
	{ name: "a group fed a here-string", write: (line, list) => `{ ${m(line)}; } <<< "$(${list()}\n)"` },
	{ name: "a group fed a process substitution", write: (line, list) => `{ ${m(line)}; } < <(${list()}\n)\n${m(line)}` },
	{ name: "a group with a here-document in front of the target of a redirection", write: (line, list) => {
		const end = line.name("E");
		return `{ ${m(line)}; } <<${end} 2> /dev/null$(${m(line)})\n$(${list()}\n)\n${end}`;
	} },
	{ name: "two here-documents of one group", write: (line, list) => {
		const [first, second] = [line.name("E"), line.name("E")];
		return `{ ${m(line)}; } <<${first} <<${second}\n$(${m(line)})\n${first}\n$(${list()}\n)\n${second}`;
	} },
	{ name: "a condition with a substitution in the target of its redirection", write: (line, list) => `[[ -n $(${m(line)}; echo x) ]] 2> /dev/null$(${list()}\n)\n${m(line)}` },
	{ name: "a function whose definition has a substitution in the target of its redirection", write: (line, list) => {
		const f = line.name("f");
		return `${f}() { ${m(line)}; } 2> /dev/null$(${list()}\n)\n${f}; ${m(line)}; ${f}`;
	} },
	// Builtins that run a text later, or wait.
	{ name: "eval", write: (line, list) => `${m(line)}; eval ${quote(list())}; ${m(line)}` },
	{ name: "eval of two words", write: (line) => `eval ${quote(m(line))} ${quote(`; ${m(line)}`)}` },
	{ name: "trap on EXIT", write: (line, list) => `trap ${quote(list())} EXIT\n${m(line)}; ${m(line)}` },
	{ name: "trap on EXIT in a subshell", write: (line, list) => `( trap ${quote(list())} EXIT; ${m(line)} ); ${m(line)}` },
];

/** A list for a slot of a construct: a marker, two of them, or a construct in its turn while `depth` lasts. */
function listOf(line: Line, depth: number, pick: <T>(items: readonly T[]) => T, chance: () => number): string {
	const plain = (): string => pick([() => m(line), () => `${m(line)}; ${m(line)}`, () => `${m(line)} && ${m(line)}`])();
	if (depth <= 0 || chance() < 0.3) return plain();
	return pick(CONSTRUCTS).write(line, () => listOf(line, depth - 1, pick, chance), plain);
}

interface Generated {
	text: string;
	marks: Mark[];
	constructs: string[];
}

/** Every construct with markers alone, then every construct with each other one in its lists. */
function everyPair(): Generated[] {
	const lines: Generated[] = [];
	for (const outer of CONSTRUCTS) {
		const alone = new Line();
		lines.push({ text: outer.write(alone, () => m(alone), () => m(alone)), marks: alone.marks, constructs: [outer.name] });
		for (const inner of CONSTRUCTS) {
			const line = new Line();
			const plain = (): string => m(line);
			lines.push({ text: outer.write(line, () => inner.write(line, plain, plain), plain), marks: line.marks, constructs: [outer.name, inner.name] });
		}
	}
	return lines;
}

/** Constructs put one inside the other at random, three deep. */
function atRandom(seed: number, count: number): Generated[] {
	const next = random(seed);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
	const lines: Generated[] = [];
	for (let index = 0; index < count; index++) {
		const line = new Line();
		const outer = pick(CONSTRUCTS);
		lines.push({ text: outer.write(line, () => listOf(line, 2, pick, next), () => m(line)), marks: line.marks, constructs: [outer.name] });
	}
	return lines;
}

/**
 * A part of a command that holds a command of its own, which bash runs when it expands the
 * part: the value of an assignment in front of the command, a word, the target of a
 * redirection, the body of a here-document, a here-string, a process substitution a
 * redirection reads from.
 */
type Piece = "assignment" | "word" | "target" | "document" | "string" | "process";

/** The pieces of the commands of one line of a script, a marker in each, and the bodies of the here-documents among them, which follow that line. */
class Pieces {
	private bodies: string[] = [];
	private readonly line: Line;

	constructor(line: Line) {
		this.line = line;
	}

	piece(kind: Piece): string {
		const mark = m(this.line);
		if (kind === "assignment") return `${this.line.name("x")}=$(${mark})`;
		if (kind === "word") return `$(${mark})`;
		if (kind === "target") return `2> /dev/null$(${mark})`;
		if (kind === "string") return `<<< "$(${mark})"`;
		if (kind === "process") return `< <(${mark})`;
		const end = this.line.name("E");
		this.bodies.push(`$(${mark})\n${end}\n`);
		return `<<${end}`;
	}

	written(kinds: readonly Piece[]): string {
		return kinds.map((kind) => this.piece(kind)).join(" ");
	}

	/** The bodies of the here-documents written since the last line break, each with the line that ends it. */
	behind(): string {
		const text = this.bodies.join("");
		this.bodies = [];
		return text;
	}
}

/** Every sequence of at most `most` of the items, one item more than once too. */
function sequences<Item>(items: readonly Item[], most: number): Item[][] {
	const found: Item[][] = [[]];
	let last: Item[][] = [[]];
	for (let length = 1; length <= most; length++) {
		last = last.flatMap((sequence) => items.map((item) => [...sequence, item]));
		found.push(...last);
	}
	return found;
}

/** The pieces that may stand in front of the word of a command, and behind it. */
const IN_FRONT: readonly Piece[] = ["assignment", "target", "document", "string", "process"];
const BEHIND: readonly Piece[] = ["word", "target", "document", "string", "process"];
/** The redirections a compound command may be given. */
const REDIRECTIONS: readonly Piece[] = ["target", "document", "string", "process"];

/**
 * Each compound command, a marker for each command it runs and in each word bash expands for
 * it, with redirections behind it: `redirected` writes them where it is called, and the bodies
 * of their here-documents follow the line they stand on.
 */
const COMPOUNDS: { name: string; write: (line: Line, text: Pieces, redirected: () => string) => string }[] = [
	{ name: "a group", write: (line, text, redirected) => `{ ${m(line)}; } ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "a subshell", write: (line, text, redirected) => `( ${m(line)} ) ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "if", write: (line, text, redirected) => `if ${m(line)}; then ${m(line)}; fi ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "while", write: (line, text, redirected) => {
		const n = line.name("n");
		return `${n}=0; while ${m(line)}; [ $((${n} += 1)) -le 1 ]; do ${m(line)}; done ${redirected()}\n${text.behind()}${m(line)}`;
	} },
	{ name: "until", write: (line, text, redirected) => {
		const n = line.name("n");
		return `${n}=0; until ${m(line)}; [ $((${n} += 1)) -gt 1 ]; do ${m(line)}; done ${redirected()}\n${text.behind()}${m(line)}`;
	} },
	{ name: "for over the words a substitution prints", write: (line, text, redirected) => `for ${line.name("i")} in $(${m(line)}; echo 1 2); do ${m(line)}; done ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "for with three expressions", write: (line, text, redirected) => {
		const i = line.name("i");
		return `for ((${i} = 0; ${i} < 2; ${i}++)); do ${m(line)}; done ${redirected()}\n${text.behind()}${m(line)}`;
	} },
	{ name: "select", write: (line, text, redirected) => `select ${line.name("i")} in a; do ${m(line)}; break; done ${redirected()} <<< 1\n${text.behind()}${m(line)}` },
	{ name: "case", write: (line, text, redirected) => `case $(${m(line)}; echo x) in x) ${m(line)};; esac ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "a condition", write: (line, text, redirected) => `[[ -n $(${m(line)}; echo x) ]] ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "a condition of two tests", write: (line, text, redirected) => `[[ -n $(${m(line)}; echo x) && -n $(${m(line)}; echo x) ]] ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "a condition behind if", write: (line, text, redirected) => `if [[ -n $(${m(line)}; echo x) ]] ${redirected()}\n${text.behind()}then ${m(line)}; fi` },
	{ name: "an arithmetic command", write: (line, text, redirected) => `(( $(${m(line)}; echo 1) + 1 )) ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "a function", write: (line, text, redirected) => {
		const f = line.name("f");
		return `${f}() { ${m(line)}; } ${redirected()}\n${text.behind()}${m(line)}; ${f}; ${m(line)}; ${f}`;
	} },
	{ name: "a function whose body is a subshell", write: (line, text, redirected) => {
		const f = line.name("f");
		return `${f}() ( ${m(line)} ) ${redirected()}\n${text.behind()}${f}; ${m(line)}; ${f}`;
	} },
	{ name: "a function named by the reserved word", write: (line, text, redirected) => {
		const f = line.name("f");
		return `function ${f} { ${m(line)}; } ${redirected()}\n${text.behind()}${f}; ${m(line)}`;
	} },
	{ name: "a function whose body is a condition", write: (line, text, redirected) => {
		const f = line.name("f");
		return `${f}() [[ -n $(${m(line)}; echo x) ]] ${redirected()}\n${text.behind()}${f}; ${m(line)}; ${f}`;
	} },
	{ name: "coproc", write: (line, text, redirected) => `coproc { ${line.mark("ms")}; } ${redirected()}\n${text.behind()}${m(line)}; ${m(line)}` },
	{ name: "time", write: (line, text, redirected) => `time { ${m(line)}; } ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "!", write: (line, text, redirected) => `! { ${m(line)}; } ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "the last command of a pipe", write: (line, text, redirected) => `${line.piped([() => m(line), () => `{ ${m(line)}; } ${redirected()}`])}\n${text.behind()}${m(line)}` },
	{ name: "a job", write: (line, text, redirected) => `{ ${line.mark("ms")}; } ${redirected()} &\n${text.behind()}${m(line)}; ${m(line)}` },
	{ name: "a group inside a group, each with its own", write: (line, text, redirected) => `{ { ${m(line)}; } ${redirected()}; ${m(line)}; } ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "the condition of a loop", write: (line, text, redirected) => {
		const n = line.name("n");
		return `${n}=0; while { ${m(line)}; } ${redirected()}; [ $((${n} += 1)) -le 1 ]\n${text.behind()}do ${m(line)}; done`;
	} },
	{ name: "a group around a command with pieces of its own", write: (line, text, redirected) => `{ ${text.written(["assignment"])} ${m(line)} ${text.written(["word", "target"])}; } ${redirected()}\n${text.behind()}${m(line)}` },
	{ name: "a group in the target of the redirection of a group", write: (line, text, redirected) => `{ ${m(line)}; } 2> /dev/null$({ ${m(line)}; } ${redirected()}\n${text.behind()})\n${m(line)}` },
];

/**
 * Words bash may or may not take for an assignment, a marker in each, in front of a word that
 * holds one more: a name with a subscript, `+=`, the values of an array, a word that only
 * starts as an assignment and is the command, an assignment behind the word of a command,
 * alone and where `set -k` makes one of it, and what a builtin that declares variables is given.
 */
const ASSIGNMENTS: { name: string; write: (line: Line) => string }[] = [
	{ name: "two assignments in front of a command", write: (line) => `${line.name("x")}=$(${m(line)}) ${line.name("x")}=$(${m(line)}) ${m(line)}` },
	{ name: "two assignments and no command", write: (line) => `${line.name("x")}=$(${m(line)}) ${line.name("x")}=$(${m(line)})\n${m(line)}` },
	{ name: "an assignment with two substitutions", write: (line) => `${line.name("x")}=$(${m(line)})$(${m(line)}) ${m(line)}` },
	{ name: "an assignment to an element", write: (line) => `${line.name("x")}[$(${m(line)}; echo 0)]=$(${m(line)}); ${m(line)} $(${m(line)})` },
	{ name: "an assignment that adds to a value", write: (line) => `${line.name("x")}+=$(${m(line)}) ${m(line)} $(${m(line)})` },
	{ name: "the values of an array in front of a word", write: (line) => `${line.name("x")}=($(${m(line)}) $(${m(line)})) ${m(line)} $(${m(line)})` },
	{ name: "the values of an array and no command", write: (line) => `${line.name("x")}=($(${m(line)}) $(${m(line)})); ${m(line)}` },
	{ name: "the keyed values of an array", write: (line) => `${line.name("x")}=([$(${m(line)}; echo 0)]=$(${m(line)}) [$(${m(line)}; echo 1)]=$(${m(line)})); ${m(line)}` },
	{ name: "the keyed values of an array a builtin that declares variables is given", write: (line) => `declare -A ${line.name("x")}=([$(${m(line)}; echo k)]=$(${m(line)}) [$(${m(line)}; echo l)]=$(${m(line)})); ${m(line)}` },
	{ name: "an element a builtin that declares variables is given", write: (line) => `declare ${line.name("x")}[$(${m(line)}; echo 0)]=$(${m(line)}); ${m(line)}` },
	{ name: "an element added to, in front of a command", write: (line) => `${line.name("x")}[$(${m(line)}; echo 0)]+=$(${m(line)})\n${m(line)}` },
	{ name: "an assignment in front of a word that is a name and a subscript", write: (line) => `${line.name("x")}=$(${m(line)}) ${line.name("x")}[$(${m(line)})]\n${m(line)}` },
	{ name: "a value an element is given where it is not set", write: (line) => `: \${${line.name("x")}[$(${m(line)}; echo 0)]:=$(${m(line)})} $(${m(line)}); ${m(line)}` },
	{ name: "a value an element is given where it is not set, in the target of a redirection", write: (line) => `${m(line)} > /dev/null\${${line.name("x")}[$(${m(line)}; echo 0)]:=$(${m(line)})}; ${m(line)}` },
	{ name: "a value an element is given where it is not set, in the body of a here-document", write: (line) => {
		const end = line.name("E");
		return `${m(line)} <<${end}\n\${${line.name("x")}[$(${m(line)}; echo 0)]:=$(${m(line)})}\n${end}\n${m(line)}`;
	} },
	{ name: "a value an element is given where it is not set, inside the parameter of another", write: (line) => `: \${${line.name("x")}[\${${line.name("u")}:-$(${m(line)}; echo 0)}]:=$(${m(line)})}; ${m(line)}` },
	{ name: "an element in an arithmetic command", write: (line) => `(( ${line.name("x")}[$(${m(line)}; echo 0)] = $(${m(line)}; echo 1) )); ${m(line)}` },
	{ name: "an assignment in front of a word whose name is written in quotes", write: (line) => `${line.name("x")}=$(${m(line)}) "${line.name("x")}"=$(${m(line)})\n${m(line)}` },
	{ name: "an assignment behind the word of a command", write: (line) => `${m(line)} ${line.name("x")}=$(${m(line)}) $(${m(line)})` },
	{ name: "an assignment behind the word of a command, where set -k makes one of it", write: (line) => `set -k; ${m(line)} ${line.name("x")}=$(${m(line)}) $(${m(line)})\nset +k; ${m(line)}` },
	{ name: "two assignments, where set -k makes one of the second too", write: (line) => `set -k; ${line.name("x")}=$(${m(line)}) ${m(line)} $(${m(line)}) ${line.name("x")}=$(${m(line)})\nset +k; ${m(line)}` },
	{ name: "what a builtin that declares variables is given", write: (line) => `declare ${line.name("x")}=$(${m(line)}) ${line.name("x")}=$(${m(line)}); ${m(line)}` },
	{ name: "what export is given, behind an assignment", write: (line) => `${line.name("x")}=$(${m(line)}) export ${line.name("x")}=$(${m(line)}) ${line.name("x")}=$(${m(line)}); ${m(line)}` },
	{ name: "an array a builtin that declares variables is given, in front of a value", write: (line) => `declare -a ${line.name("x")}=($(${m(line)})) ${line.name("x")}=$(${m(line)}); ${m(line)}` },
	{ name: "an assignment in front of a condition's word", write: (line) => `if ${line.name("x")}=$(${m(line)}) ${m(line)} $(${m(line)}); then ${m(line)}; fi` },
	{ name: "an assignment in front of the command of a coprocess", write: (line) => `coproc ${line.name("x")}=$(${m(line)}) ${line.mark("ms")} $(${m(line)}); ${m(line)}` },
];

/**
 * The expansions of one command against each other and against the command: a simple command
 * with every sequence of two pieces in front of its word and behind it, as a function of the
 * line, as a program, and with no word at all; each compound command with every sequence of two
 * redirections behind it; and the words bash may take for an assignment.
 */
function expansionsOfOneCommand(): Generated[] {
	const lines: Generated[] = [];
	const add = (name: string, write: (line: Line, text: Pieces) => string): void => {
		const line = new Line();
		lines.push({ text: write(line, new Pieces(line)), marks: line.marks, constructs: [name] });
	};
	const listed = (pieces: readonly Piece[]): string => (pieces.length === 0 ? "nothing" : pieces.join(", "));
	for (const front of sequences(IN_FRONT, 2)) {
		for (const behind of sequences(BEHIND, 2)) {
			add(`a command with ${listed(front)} in front of its word and ${listed(behind)} behind it`, (line, text) => `${[text.written(front), m(line), text.written(behind)].filter((part) => part !== "").join(" ")}\n${text.behind()}${m(line)}`);
		}
	}
	for (const front of sequences(IN_FRONT, 1)) {
		for (const behind of sequences(BEHIND, 1)) {
			add(`a program with ${listed(front)} in front of its word and ${listed(behind)} behind it`, (line, text) => `${[text.written(front), `command ${m(line)}`, text.written(behind)].filter((part) => part !== "").join(" ")}\n${text.behind()}${m(line)}`);
		}
	}
	for (const pieces of sequences(IN_FRONT, 3).filter((sequence) => sequence.length > 0)) {
		add(`${listed(pieces)} and no word`, (line, text) => `${text.written(pieces)}\n${text.behind()}${m(line)}`);
	}
	for (const compound of COMPOUNDS) {
		for (const redirections of sequences(REDIRECTIONS, 2).filter((sequence) => sequence.length > 0)) {
			add(`${compound.name} with ${listed(redirections)} behind it`, (line, text) => compound.write(line, text, () => text.written(redirections)));
		}
	}
	for (const assignment of ASSIGNMENTS) add(assignment.name, (line) => assignment.write(line));
	return lines;
}

/** How long a marker waits between its two lines, and a slow one, in seconds. */
const WAIT = 0.015;
const SLOW_WAIT = 0.25;
/** How many lines run at once. */
const JOBS = 12;

/**
 * Runs each script of its input, which a line that holds one control character ends, in a
 * subshell and a folder of its own, several at a time. The markers are functions every shell
 * of a line inherits; each writes its two lines in one write each, to the log of its line.
 * A line is over when every process it left has ended: each holds descriptor 7, and the line
 * is waited for until the pipe behind it closes. Functions nest a few deep at most.
 */
const DRIVER = `
dir=$(mktemp -d) && cd "$dir" || exit 1
FUNCNEST=8
m() { printf 's %s\\n' "$1" >> "$LOG"; sleep ${WAIT}; printf 'e %s\\n' "$1" >> "$LOG"; }
mf() { m "$1"; return 1; }
ms() { printf 's %s\\n' "$1" >> "$LOG"; sleep ${SLOW_WAIT}; printf 'e %s\\n' "$1" >> "$LOG"; }
export -f m mf ms
# The same markers as programs, for a program that starts one by its name.
mkdir "$dir/bin"
printf '%s\\n' '#!/bin/bash' 'printf "s %s\\n" "$1" >> "$LOG"; sleep ${WAIT}; printf "e %s\\n" "$1" >> "$LOG"' > "$dir/bin/m"
printf '%s\\n' '#!/bin/bash' 'printf "s %s\\n" "$1" >> "$LOG"; sleep ${SLOW_WAIT}; printf "e %s\\n" "$1" >> "$LOG"' > "$dir/bin/ms"
chmod +x "$dir/bin/m" "$dir/bin/ms"
export PATH="$dir/bin:$PATH" TERM=dumb
one() {
	mkdir "$dir/w$1" && cd "$dir/w$1" || return
	export LOG="$dir/$1.log"
	: > "$LOG"
	( eval "$2" ) 7>&1 </dev/null >/dev/null 2>&1 | timeout 20 cat > /dev/null
	[ "\${PIPESTATUS[1]}" = 0 ] || printf 'late\\n' >> "$LOG"
}
number=0
script=
while IFS= read -r line; do
	if [[ "$line" == $'\\036' ]]; then
		# Several jobs can finish between waits. Bash 5.2 may not report
		# those completions to wait -n, so count live jobs before dispatch.
		while :; do
			jobs -rp > "$dir/running" || exit 1
			mapfile -t running < "$dir/running" || exit 1
			(( \${#running[@]} < ${JOBS} )) && break
			wait -n || wait
		done
		one "$number" "$script" &
		number=$((number + 1))
		script=
	else
		script+="$line"$'\\n'
	fi
done
wait
# Read the small marker logs in input order without starting a cat for each.
for ((at = 0; at < number; at++)); do
	log=$(<"$dir/$at.log") || exit 1
	printf 'LINE\\n%s\\n' "$log"
done
`;

/** What a bash did with a line: for each mark, how many times it started, where the log has its first start and its last end. */
interface Ran {
	starts: Map<string, number>;
	firstStart: Map<string, number>;
	lastEnd: Map<string, number>;
	late: boolean;
}

function runAll(shell: string, lines: readonly Generated[]): Ran[] {
	const run = runProgramConfined(shell, ["-c", DRIVER], lines.map((line) => `${line.text}\n\u001e\n`).join(""));
	assert.equal(run.status, 0, run.output.slice(-2000));
	const ran: Ran[] = [];
	let at = 0;
	const ends = new Map<string, number>();
	const lastStart = new Map<string, number>();
	const close = (): void => {
		const last = ran[ran.length - 1];
		// A marker that started and did not end: still running, where the line was not over in time. Where every process of the
		// line had ended, it was ended before it wrote its second line (`timeout` ends what it started), no one knows when: it
		// counts as ended where it started, which shows less than what happened and nothing that did not.
		if (last) for (const [id, count] of last.starts) if ((ends.get(id) ?? 0) < count) last.lastEnd.set(id, last.late ? Number.POSITIVE_INFINITY : Math.max(last.lastEnd.get(id) ?? 0, lastStart.get(id) as number));
		ends.clear();
		lastStart.clear();
	};
	for (const row of run.output.split("\n")) {
		if (row === "LINE") {
			close();
			ran.push({ starts: new Map(), firstStart: new Map(), lastEnd: new Map(), late: false });
			at = 0;
			continue;
		}
		const current = ran[ran.length - 1];
		if (current === undefined) continue;
		at++;
		const [kind, id] = row.split(" ");
		if (row === "late") current.late = true;
		else if (kind === "s") {
			current.starts.set(id, (current.starts.get(id) ?? 0) + 1);
			lastStart.set(id, at);
			if (!current.firstStart.has(id)) current.firstStart.set(id, at);
		} else if (kind === "e") {
			ends.set(id, (ends.get(id) ?? 0) + 1);
			current.lastEnd.set(id, at);
		}
	}
	close();
	assert.equal(ran.length, lines.length, `${shell} did not run every line`);
	return ran;
}

/** Whether the log of a line shows that one marker started before another had ended; for one marker, that it ran more than once. */
function shown(ran: Ran, before: string, behind: string): boolean {
	if (before === behind) return (ran.starts.get(before) ?? 0) > 1;
	const [start, end] = [ran.firstStart.get(before), ran.lastEnd.get(behind)];
	return start !== undefined && end !== undefined && start < end;
}

/**
 * What the analysis claims of a line, for each ordered pair of its marks: whether the first may
 * start before the second has ended. A mark is every segment that holds it: its own command,
 * and the command that hands a shell the text it stands in. Undefined where the analysis says
 * that bash may read the line otherwise than it does: the engine then asks about the line.
 */
function claimsOf(line: Generated): ((before: string, behind: string) => boolean) | undefined {
	const analysis = withItsScripts(analyzeBash(line.text));
	if (analysis.uncertain || analysis.unlistedBraces || analysis.unreadScripts) return undefined;
	const holding = new Map(line.marks.map(({ id }) => [id, analysis.segments.map((words) => words.some((word) => word.includes(id)))]));
	const claimed = new Map<string, boolean[]>();
	return (before, behind) => {
		let answers = claimed.get(before);
		if (answers === undefined) claimed.set(before, (answers = behindOneOf(analysis, holding.get(before) as boolean[])));
		return (holding.get(behind) as boolean[]).some((holds, index) => holds && answers[index]);
	};
}

/** Two marks stand in two elements of one pipe: the analysis reads a pipe in the order of its text. */
function acrossAPipe(first: Mark, second: Mark): boolean {
	return first.pipes.some((element) => {
		const pipe = element.slice(0, element.indexOf("."));
		return second.pipes.some((other) => other !== element && other.slice(0, other.indexOf(".")) === pipe);
	});
}

interface Verdict {
	lines: number;
	pairs: number;
	shown: number;
	/** Pairs a bash showed and the analysis does not claim. */
	wrong: string[];
	/** How many of them each construct holds, and each construct that stands inside another. */
	wrongIn: Map<string, number>;
	/** Such pairs across a pipe: the stated limit. */
	acrossPipes: number;
	/** Pairs the analysis claims and no bash showed. */
	neverShown: number;
	unread: number;
	late: number;
	/** For each shell, the lines of which it ran a marker. */
	ran: number[];
}

/** The bash the gate finds first, and the one a session starts. */
const SHELLS = ["bash", "/bin/bash"];

function compare(lines: readonly Generated[]): Verdict {
	const runs = SHELLS.map((shell) => runAll(shell, lines));
	const verdict: Verdict = { lines: lines.length, pairs: 0, shown: 0, wrong: [], wrongIn: new Map(), acrossPipes: 0, neverShown: 0, unread: 0, late: 0, ran: runs.map((ran) => ran.filter((line) => line.starts.size > 0).length) };
	lines.forEach((line, index) => {
		const claims = claimsOf(line);
		if (claims === undefined) {
			verdict.unread++;
			return;
		}
		if (runs.some((ran) => ran[index].late)) verdict.late++;
		for (const first of line.marks) {
			for (const second of line.marks) {
				verdict.pairs++;
				const seen = SHELLS.filter((_, shell) => shown(runs[shell][index], first.id, second.id));
				const claimed = claims(first.id, second.id);
				if (seen.length > 0) verdict.shown++;
				if (seen.length === 0 && claimed) verdict.neverShown++;
				if (seen.length === 0 || claimed) continue;
				if (acrossAPipe(first, second)) {
					verdict.acrossPipes++;
					continue;
				}
				for (const construct of new Set(line.constructs)) verdict.wrongIn.set(construct, (verdict.wrongIn.get(construct) ?? 0) + 1);
				verdict.wrong.push(`${JSON.stringify(line.text)} (${line.constructs.join(" < ")})\n    ${seen.join(" and ")}: ${first.id} started before ${second.id} had ended, which the analysis does not claim; segments: ${JSON.stringify(withItsScripts(analyzeBash(line.text)).segments)}`);
			}
		}
	});
	return verdict;
}

/** The constructs that hold the pairs not claimed, the ones that hold most first. */
const wrongIn = (verdict: Verdict): string =>
	[...verdict.wrongIn]
		.sort((first, second) => second[1] - first[1])
		.slice(0, 24)
		.map(([construct, count]) => `${count} in ${construct}`)
		.join("; ");

const said = (verdict: Verdict): string =>
	`${verdict.lines} lines, ${verdict.pairs} pairs of markers: ${verdict.shown} shown by a bash, ${verdict.wrong.length} of them not claimed, ${verdict.acrossPipes} more across a pipe; ${verdict.neverShown} claimed and never shown; ${verdict.unread} lines the analysis does not claim to read, ${verdict.late} not over in time; ${SHELLS.map((shell, index) => `${shell} ran markers of ${verdict.ran[index]}`).join(", ")}`;

const skip = canConfine() ? false : "bwrap is needed to run generated command lines where they can reach nothing";

describe("the order a line runs its commands in, against the real bash", { skip }, () => {
	it("is claimed for every pair of commands a bash runs out of the order of the text, each construct alone and with a few of the others in it", (t) => {
		const pairs = everyPair();
		// Each construct alone, and one line in forty-three of the ones that hold another: constructs stand inside and around others.
		const sample = pairs.filter((line, index) => line.constructs.length === 1 || index % 43 === 0);
		const verdict = compare(sample);
		t.diagnostic(said(verdict));
		assert.deepEqual(verdict.wrong.slice(0, 12), [], `${verdict.wrong.length} pairs (${wrongIn(verdict)}); ${said(verdict)}`);
		for (const [index, shell] of SHELLS.entries()) assert.ok(verdict.ran[index] > sample.length * 0.95, `${shell} ran markers of ${verdict.ran[index]} of ${sample.length} lines`);
		assert.ok(verdict.unread < sample.length * 0.05, `${verdict.unread} lines not read`);
		assert.ok(verdict.shown > sample.length, `${verdict.shown} pairs shown`);
	});

	it("is claimed for every pair of commands a bash runs out of the order of the text, each construct inside each other and thousands put together at random", (t) => {
		const lines = [...everyPair(), ...atRandom(1, 3000)];
		const verdict = compare(lines);
		t.diagnostic(said(verdict));
		assert.deepEqual(verdict.wrong.slice(0, 12), [], `${verdict.wrong.length} pairs (${wrongIn(verdict)}); ${said(verdict)}`);
		for (const [index, shell] of SHELLS.entries()) assert.ok(verdict.ran[index] > lines.length * 0.95, `${shell} ran markers of ${verdict.ran[index]} of ${lines.length} lines`);
		assert.ok(verdict.unread < lines.length * 0.05, `${verdict.unread} lines not read`);
	});

	it("is claimed for the expansions of one command, each piece in every place among its words, its assignments and its redirections, and each compound command against its redirections", (t) => {
		const lines = expansionsOfOneCommand();
		const verdict = compare(lines);
		t.diagnostic(said(verdict));
		assert.deepEqual(verdict.wrong.slice(0, 12), [], `${verdict.wrong.length} pairs (${wrongIn(verdict)}); ${said(verdict)}`);
		for (const [index, shell] of SHELLS.entries()) assert.ok(verdict.ran[index] > lines.length * 0.95, `${shell} ran markers of ${verdict.ran[index]} of ${lines.length} lines`);
		assert.equal(verdict.unread, 0, `${verdict.unread} lines not read`);
		assert.ok(verdict.shown > lines.length, `${verdict.shown} pairs shown`);
	});

	it("has one exception it names: the commands of a pipe run at once, and are read in the order of the text", (t) => {
		const pipes = everyPair().filter((line) => line.constructs.length === 1 && line.marks.some((mark) => mark.pipes.length > 0));
		const verdict = compare(pipes);
		t.diagnostic(said(verdict));
		assert.deepEqual(verdict.wrong, []);
		// The limit is real: a bash shows the later command of a pipe started before the earlier one had ended.
		assert.ok(verdict.acrossPipes > 0, said(verdict));
	});
});

/**
 * How each program that runs the command it is given is made to run a marker, a second marker
 * written behind it; or why it cannot be run where the generated lines run. The first marker is
 * `q0z`, the second `q1z`. A program that runs its command more than once, or returns before
 * it has ended, is given the words that make it do so: what the analysis claims of those very
 * words is held against what the program did.
 */
const AS_A_WRAPPER: Readonly<Record<string, readonly string[] | { cannot: string }>> = {
	bash: ["bash -c 'm q0z'"],
	sh: ["sh -c 'm q0z'"],
	zsh: ["zsh -c 'm q0z'"],
	dash: ["dash -c 'm q0z'"],
	ksh: ["ksh -c 'm q0z'"],
	mksh: ["mksh -c 'm q0z'"],
	ash: ["ash -c 'm q0z'"],
	fish: ["fish -c 'm q0z'"],
	csh: ["csh -c 'm q0z'"],
	tcsh: ["tcsh -c 'm q0z'"],
	command: ["command m q0z"],
	builtin: ["builtin eval m q0z"],
	exec: ["( exec m q0z )"],
	eval: ["eval m q0z"],
	trap: ["trap 'm q0z' EXIT"],
	time: ["time m q0z"],
	coproc: ["coproc ms q0z"],
	nohup: ["nohup m q0z"],
	env: ["env m q0z"],
	nice: ["nice m q0z"],
	ionice: ["ionice -c 3 m q0z"],
	// A timeout ends the program it started, with its process group or alone (`--foreground`): what that program started may run on.
	timeout: [
		"timeout 20 m q0z",
		"timeout 0.1 ms q0z",
		"timeout --foreground 0.1 ms q0z",
		"timeout 1 watch -n 0.2 -x ms q0z",
		"timeout --foreground 1 watch -n 0.2 -x ms q0z",
		"timeout --foreground 1 xargs -n 1 ms q0z <<< 'a b c d e f g h'",
		"timeout 1 xargs -n 1 setsid -w ms q0z <<< 'a b c d e f g h'",
		"timeout -s HUP 1 xargs -n 1 nohup ms q0z <<< 'a b c d e f g h'",
		"timeout --foreground 0.4 find . . . . -maxdepth 0 -exec ms q0z \\;",
		"timeout --foreground 0.1 env ms q0z",
	],
	stdbuf: ["stdbuf -o0 m q0z"],
	setsid: ["setsid m q0z", "setsid -w ms q0z", "setsid --wait ms q0z", "setsid -f ms q0z", "setsid --fork ms q0z", "setsid --fo ms q0z", "env setsid -f ms q0z", "set -m; setsid ms q0z"],
	sudo: { cannot: "asks for a password, and gains no right in the namespace" },
	doas: { cannot: "asks for a password, and gains no right in the namespace" },
	xargs: ["xargs m q0z < /dev/null", "xargs -n 1 m q0z <<< 'a b'", "env xargs -n 1 m q0z <<< 'a b'"],
	watch: ["timeout 2 watch -n 0.3 -x m q0z", "timeout 2 watch -t -n 0.3 m q0z", "env timeout 2 watch -n 0.3 -x m q0z"],
	flock: ["flock lock m q0z"],
	script: ["script -qc 'm q0z' /dev/null"],
	npx: { cannot: "runs a package, which starts what it likes: none is installed in the namespace" },
	bunx: { cannot: "runs a package, which starts what it likes: none is installed in the namespace" },
	pnpx: { cannot: "runs a package, which starts what it likes: none is installed in the namespace" },
	uvx: { cannot: "runs a package, which starts what it likes: none is installed in the namespace" },
	node: { cannot: "runs a script of its own language, which starts what it likes" },
	bun: { cannot: "runs a script of its own language, which starts what it likes" },
	deno: { cannot: "runs a script of its own language, which starts what it likes" },
	taskset: ["taskset -c 0 m q0z"],
	chrt: ["chrt -o 0 m q0z"],
	prlimit: ["prlimit --nofile=256 m q0z"],
	unshare: ["unshare -r m q0z"],
	strace: ["strace -f -o /dev/null m q0z"],
	ltrace: ["ltrace -f -o /dev/null m q0z"],
	numactl: ["numactl --all m q0z"],
	"systemd-run": { cannot: "hands its command to a service manager, and the namespace has none" },
	chroot: { cannot: "needs the rights of the administrator" },
	fakeroot: ["fakeroot m q0z"],
	su: { cannot: "asks for a password" },
	runuser: { cannot: "needs the rights of the administrator" },
	sg: { cannot: "asks for a password" },
	unbuffer: ["unbuffer m q0z"],
	parallel: ["parallel -j 1 m q0z ::: a b"],
	firejail: ["firejail --quiet m q0z"],
	bwrap: ["bwrap --dev-bind / / m q0z"],
	busybox: ["busybox sh -c 'm q0z'", "busybox xargs -n 1 m q0z <<< 'a b'"],
	toybox: ["toybox sh -c 'm q0z'"],
};

/** What `find` runs, as it is told to. The folder of a line holds nothing; two starting points are run twice. */
const UNDER_FIND = [
	"find . -maxdepth 0 -exec m q0z \\;",
	"find . . -maxdepth 0 -exec m q0z \\;",
	"find . . -maxdepth 0 -exec m q0z {} +",
	"find . . -maxdepth 0 -execdir m q0z \\;",
	"find . . -maxdepth 0 -exec m q0z \\; -exec m q2z \\;",
	"env find . . -maxdepth 0 -exec m q0z \\;",
];

describe("a program that runs the command it is given, against the program itself", { skip }, () => {
	const installed = (program: string): boolean => runProgramConfined("/bin/bash", ["-c", `type -P ${program}`]).status === 0 || ["command", "builtin", "exec", "eval", "trap", "time", "coproc"].includes(program);

	it("is held to what it does with a marker: every program of the list has a way to be run, or the reason it cannot be", () => {
		assert.deepEqual(wrappers().filter((program) => !Object.hasOwn(AS_A_WRAPPER, program)), []);
		assert.deepEqual(Object.keys(AS_A_WRAPPER).filter((program) => !wrappers().includes(program)), []);
	});

	it("runs its command once and ends behind it, or is read as one that runs it again or beside the line: each one installed, and find", (t) => {
		const lines: Generated[] = [];
		const missing: string[] = [];
		const cannot: string[] = [];
		for (const [program, ways] of Object.entries(AS_A_WRAPPER)) {
			if (!Array.isArray(ways)) cannot.push(`${program} (${(ways as { cannot: string }).cannot})`);
			else if (!installed(program)) missing.push(program);
			else for (const way of ways) lines.push({ text: `${way}; m q1z`, marks: ["q0z", "q1z"].map((id) => ({ id, pipes: [] })), constructs: [program] });
		}
		for (const way of UNDER_FIND) lines.push({ text: `${way}; m q1z`, marks: ["q0z", "q1z", ...(way.includes("q2z") ? ["q2z"] : [])].map((id) => ({ id, pipes: [] })), constructs: ["find"] });
		const runs = SHELLS.map((shell) => runAll(shell, lines));
		const wrong: string[] = [];
		const notStarted = new Set<string>();
		const seen = { again: new Set<string>(), beside: new Set<string>() };
		const besideIn = new Set<string>();
		lines.forEach((line, index) => {
			const claims = claimsOf(line);
			assert.ok(claims !== undefined, line.text);
			for (const [shell, ran] of runs.entries()) {
				if (!ran[index].starts.has("q0z")) notStarted.add(`${line.text} (${SHELLS[shell]})`);
				for (const first of line.marks) {
					for (const second of line.marks) {
						if (!shown(ran[index], first.id, second.id)) continue;
						if (first.id === "q0z" && second.id === "q0z") seen.again.add(line.constructs[0]);
						if (first.id === "q1z" && second.id === "q0z") {
							seen.beside.add(line.constructs[0]);
							besideIn.add(line.text);
						}
						if (!claims(first.id, second.id)) wrong.push(`${line.text}\n    ${SHELLS[shell]}: ${first.id} started before ${second.id} had ended, which the analysis does not claim; end bound: ${Number.isFinite(ran[index].lastEnd.get(second.id)) ? "finite bound from a recorded start/end" : "inferred from collector deadline"}`);
					}
				}
			}
		});
		t.diagnostic(`${lines.length} lines; not installed: ${missing.join(", ") || "none"}; cannot be run here: ${cannot.join("; ")}; did not start the marker here: ${[...notStarted].join("; ") || "none"}`);
		t.diagnostic(`seen to run the marker again: ${[...seen.again].join(", ")}; seen to return before the marker had ended: ${[...seen.beside].join(", ")}`);
		t.diagnostic(`the lines whose second marker started before the first had ended: ${[...besideIn].join(" | ")}`);
		assert.deepEqual(wrong, []);
		// The programs the two sets name were seen to do what the sets say, each one that is installed.
		for (const program of ["watch", "xargs", "find"]) assert.ok(seen.again.has(program), `${program} was not seen to run its command again`);
		for (const program of ["setsid", "coproc", "timeout"]) assert.ok(seen.beside.has(program), `${program} was not seen to return before its command had ended`);
	});
});
