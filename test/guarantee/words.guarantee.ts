/**
 * The words a program is judged on are the words bash passes it.
 *
 * Lines are generated around every redirection operator, with everything bash may or may not
 * take for a file descriptor in front of it and behind it. The real bash runs each line with
 * a function in place of the program, inside the confined namespace; what the function was
 * passed, and the files the line wrote, are compared with what the analysis says of the line.
 * Nothing here knows how the analysis reads a descriptor: bash is the reference.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeBash } from "../../extensions/permissions/bash-analysis.ts";
import { DRIVER as VARIABLE_DRIVER, expandsAValue, fedToTheDriver, type Ran as RanWithMarks, readDriver, redirectionVariableLines } from "../fixtures/redirection-variables.ts";
import { canConfine, runProgramConfined } from "./confined.ts";
import { nestedScripts, nestedSoup } from "./lines.ts";

/** What stands right in front of an operator: descriptors, what only looks like one, and plain words. */
const BEFORE = [
	"", "2", "0002", "00000000000000000000002", "2147483647", "2147483648", "02147483648", "4294967296", "99999999999999999999",
	"{x}", "{x1}", "{_}", "{a[0]}", "{1}", "{a,b}", "{}", "{x", "x}", "{x}y", "y{x}",
	"x", "2x", "x2", "-", "'2'", '"2"', "\\2", '"{x}"', "\\{x}", "2'2'",
];
const OPERATORS = [">", ">>", ">|", "<", "<>", ">&", "<&", "&>", "&>>", "<<<"];
/** What stands behind an operator. `in.txt` exists; the other names are files only if the line makes them. */
const TARGETS = ["/dev/null", "in.txt", "out.txt", "0", "1", "2", "-", "1-", "2f", "2147483648", "99999999999999999999", "'1'"];
/** Every name a line may create, to look for after it ran. */
const MADE = ["out.txt", "0", "1", "2", "-", "1-", "2f", "2147483648", "02147483648", "2147483647", "4294967296", "99999999999999999999", "00000000000000000000002", "0002", "x", "y", "W", "Z"];

function lines(): string[] {
	const result: string[] = [];
	for (const before of BEFORE) {
		for (const operator of OPERATORS) {
			for (const target of TARGETS) {
				result.push(`p W ${before}${operator}${target} Z`);
				if (before !== "") result.push(`p W ${before} ${operator}${target} Z`);
			}
			result.push(`p W ${before}${operator} /dev/null Z`, `p ${before}${operator}/dev/null W Z`, `p W Z ${before}${operator}/dev/null`);
		}
	}
	return [...new Set(result)];
}

/**
 * Runs each line of its input in a subshell of its own, in an empty directory. `p` writes
 * what it was passed to descriptor 9, which no generated line touches; after the line, the
 * names it made and whether it changed the one file that existed are written there too.
 */
const DRIVER = `
cd "$(mktemp -d)" || exit 1
exec 9>&1
p() { printf 'ARGS' >&9; for word in "$@"; do printf '\\037%s' "$word" >&9; done; printf '\\n' >&9; }
made=(${MADE.map((name) => `'${name}'`).join(" ")})
number=0
while IFS= read -r line; do
	printf 'alpha\\n' > in.txt
	printf 'LINE %s\\n' "$number" >&9
	( eval "$line" ) </dev/null >/dev/null 2>&1
	for name in "\${made[@]}"; do [[ -e "./$name" ]] && { printf 'MADE %s\\n' "$name" >&9; rm -f -- "./$name"; }; done
	[[ "$(< in.txt)" == alpha ]] || printf 'MADE in.txt\\n' >&9
	number=$((number + 1))
done
`;

interface Ran {
	/** What `p` was passed, when bash ran it. */
	args?: string[];
	made: string[];
}

function runAll(all: readonly string[]): Ran[] {
	const run = runProgramConfined("bash", ["-c", DRIVER], `${all.join("\n")}\n`);
	assert.equal(run.status, 0, run.output.slice(-2000));
	const ran: Ran[] = [];
	for (const row of run.output.split("\n")) {
		if (row.startsWith("LINE ")) ran.push({ made: [] });
		else if (row.startsWith("ARGS")) ran[ran.length - 1].args = row.split("\u001f").slice(1);
		else if (row.startsWith("MADE ")) ran[ran.length - 1].made.push(row.slice(5));
	}
	assert.equal(ran.length, all.length, "bash did not run every line");
	return ran;
}

const skip = canConfine() ? false : "bwrap is needed to run generated command lines where they can reach nothing";

describe("a command line around a redirection", { skip }, () => {
	const all = lines();
	const ran = runAll(all);

	it("is generated in thousands, and bash runs most of them", () => {
		assert.ok(all.length > 3000, `${all.length} lines`);
		assert.ok(ran.filter((line) => line.args).length > all.length / 2, `${ran.filter((line) => line.args).length} lines ran`);
	});

	it("gives a program the words bash passes it", () => {
		const wrong: string[] = [];
		let compared = 0;
		all.forEach((line, index) => {
			const passed = ran[index].args;
			if (!passed) return;
			const analysis = analyzeBash(line);
			// Where the analysis says that it cannot list what bash makes of a brace expansion, it claims no words.
			if (analysis.unlistedBraces) return;
			compared++;
			const judged = analysis.segments.length === 1 && analysis.segments[0][0] === "p" ? analysis.segments[0].slice(1) : undefined;
			if (JSON.stringify(judged) !== JSON.stringify(passed)) wrong.push(`${line}\n    bash passes ${JSON.stringify(passed)}, judged on ${JSON.stringify(analysis.segments)}`);
		});
		assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} lines of ${all.length}`);
		assert.ok(compared > all.length / 2, `${compared} lines compared`);
	});

	it("is not taken for harmless when it writes a file", () => {
		const wrong: string[] = [];
		all.forEach((line, index) => {
			if (ran[index].made.length > 0 && analyzeBash(line).opaque.length === 0) wrong.push(`${line}\n    wrote ${ran[index].made.join(", ")}`);
		});
		assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} lines of ${all.length}`);
	});

	it("is not taken for harmless when bash opens a descriptor under a name it assigns", () => {
		// \`{name}>file\` assigns the variable, and a subscript in the name is evaluated.
		const wrong = all.filter((line, index) => {
			const passed = ran[index].args;
			return passed !== undefined && /\{(?:x|x1|_|a\[0\])\}/.test(line) && !passed.some((word) => /^\{(?:x|x1|_|a\[0\])\}$/.test(word)) && !/["\\]|y\{|\}y/.test(line) && analyzeBash(line).opaque.length === 0;
		});
		assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} lines`);
	});
});

/**
 * The variable a redirection is given: `{name}` and `{name[subscript]}` in front of every
 * operator, with quotes of each kind around the whole word, around the name and inside the
 * subscript, a substitution, backquotes, an arithmetic expression and a parameter in the
 * subscript, glued to the operator and behind a blank, at each place of a command and in front
 * of a here-document (`test/fixtures/redirection-variables.ts`). Each bash says which words the
 * program was passed and which commands of a subscript it ran.
 */
describe("the variable a redirection is given", { skip }, () => {
	const all = redirectionVariableLines(true);
	// The bash the gate finds first, and the one a session starts.
	const shells = ["bash", "/bin/bash"];
	const ran: RanWithMarks[][] = shells.map((shell) => {
		const run = runProgramConfined(shell, ["-c", `cd "$(mktemp -d)" || exit 1\n${VARIABLE_DRIVER}`], fedToTheDriver(all));
		assert.equal(run.status, 0, run.output.slice(-2000));
		const read = readDriver(run.output);
		assert.equal(read.length, all.length, `${shell} did not run every line`);
		return read;
	});
	/** bash kept a word of the line for itself: the program ran, and was passed none of the words in front of an operator. */
	const kept = (one: RanWithMarks): boolean => one.args !== undefined && one.args.every((word) => word === "W" || word === "Z");

	it("is generated in thousands, and each bash runs most of the lines, keeps a word of hundreds and runs a command of a subscript in hundreds", () => {
		assert.ok(all.length > 8000, `${all.length} lines`);
		for (const [index, lines] of ran.entries()) {
			assert.ok(lines.filter((line) => line.args).length > all.length / 2, `${shells[index]} ran ${lines.filter((line) => line.args).length} lines`);
			assert.ok(lines.filter(kept).length > 600, `${shells[index]} kept a word of ${lines.filter(kept).length} lines`);
			assert.ok(lines.filter((line) => line.marks.length > 0).length > 1000, `${shells[index]} ran a command of a subscript in ${lines.filter((line) => line.marks.length > 0).length} lines`);
		}
	});

	it("is no word a program is passed, whatever quotes its subscript is written in: the words are the ones each bash passes", () => {
		const wrong: string[] = [];
		all.forEach((line, index) => {
			const analysis = analyzeBash(line);
			const commands = analysis.segments.filter((words) => words[0] === "p");
			const judged = commands.length === 1 ? commands[0].slice(1) : undefined;
			for (const [shell, lines] of ran.entries()) {
				const passed = lines[index].args;
				if (passed === undefined) continue;
				// The value of an expansion is not on the line: such a word is held to its place among the words.
				const same = expandsAValue(line) ? judged?.length === passed.length : JSON.stringify(judged) === JSON.stringify(passed);
				if (!same) wrong.push(`${JSON.stringify(line)}\n    ${shells[shell]} passes ${JSON.stringify(passed)}, judged on ${JSON.stringify(analysis.segments)}`);
			}
		});
		assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} lines of ${all.length}`);
	});

	it("has a subscript whose commands are commands of the line: every one a bash runs is a command for the analysis", () => {
		const wrong: string[] = [];
		all.forEach((line, index) => {
			const analysis = analyzeBash(line);
			const read = new Set(analysis.segments.filter((words) => words[0] === "s").map((words) => words.join(" ")));
			for (const [shell, lines] of ran.entries()) {
				const missed = lines[index].marks.filter((mark) => !read.has(mark));
				if (missed.length > 0) wrong.push(`${JSON.stringify(line)}\n    ${shells[shell]} runs ${missed.join(", ")}; read as commands: ${JSON.stringify(analysis.segments)}`);
			}
		});
		assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} lines of ${all.length}`);
	});

	it("is not taken for harmless: a line a bash keeps a word of for a redirection, or runs a command of a subscript in, is no plain line", () => {
		const wrong: string[] = [];
		all.forEach((line, index) => {
			const analysis = analyzeBash(line);
			for (const [shell, lines] of ran.entries()) {
				if (kept(lines[index]) && !analysis.opaque.includes("named descriptor")) wrong.push(`${JSON.stringify(line)}\n    ${shells[shell]} keeps a word for a redirection; opaque: ${JSON.stringify(analysis.opaque)}`);
				else if (lines[index].marks.length > 0 && analysis.opaque.length === 0) wrong.push(`${JSON.stringify(line)}\n    ${shells[shell]} runs ${lines[index].marks.join(", ")}`);
			}
		});
		assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} lines of ${all.length}`);
	});
});

/**
 * Where a here-document ends. What follows its end is a command; what bash still reads as its
 * body is text. Every body of up to three of these lines, under each way of writing the
 * delimiter, is followed by a command, and bash says which commands it ran.
 */
const DELIMITERS = ["<<EOF", "<<'EOF'", '<<"EOF"', "<<E\\OF", "<<-EOF", "<<-'EOF'"];
const BODY_LINES = ["text", "EOF", "E\\", "OF", "EOF\\", " EOF", "EOF ", "\tEOF", "\tE\\", "\tOF", "\\EOF", "E\\\\", "E\\\\\\", ""];

function hereDocuments(): string[] {
	const result: string[] = [];
	for (const delimiter of DELIMITERS) {
		for (const first of BODY_LINES) {
			result.push([`cat ${delimiter}`, first, "p after", "EOF", "p end"].join("\n"));
			for (const second of BODY_LINES) {
				result.push([`cat ${delimiter}`, first, second, "p after", "EOF", "p end"].join("\n"));
				for (const third of ["EOF", "OF", "E\\", "\tOF"]) result.push([`cat ${delimiter}`, first, second, third, "p after", "EOF", "p end"].join("\n"));
			}
		}
	}
	return result;
}

/** Runs each script of its input, which are separated by a line that holds one control character, in a subshell of its own. */
const SCRIPT_DRIVER = `
cd "$(mktemp -d)" || exit 1
exec 9>&1
p() { printf 'ARGS' >&9; for word in "$@"; do printf '\\037%s' "$word" >&9; done; printf '\\n' >&9; }
script=
while IFS= read -r line; do
	if [[ "$line" == $'\\036' ]]; then
		printf 'LINE\\n' >&9
		( eval "$script" ) </dev/null >/dev/null 2>&1
		script=
	else
		script+="$line"$'\\n'
	fi
done
`;

/**
 * Runs each script of its input in a subshell of its own. `p` writes its words in one write,
 * so that two of them running at once keep their lines whole; a mark names its script, so a
 * command that runs late (a process substitution) is still counted for the script it is in.
 * Pieces put together at random may define a function that calls itself: functions nest a
 * few deep at most, so that such a script ends.
 */
const MARKED_DRIVER = `
cd "$(mktemp -d)" || exit 1
exec 9>&1
FUNCNEST=8
p() { local line=ARGS word; for word in "$@"; do line+=$'\\037'"$word"; done; printf '%s\\n' "$line" >&9; }
script=
while IFS= read -r line; do
	if [[ "$line" == $'\\036' ]]; then
		( eval "$script" ) </dev/null >/dev/null 2>&1
		script=
	else
		script+="$line"$'\\n'
	fi
done
wait
`;

/** The marks of the commands a bash ran, by script. */
function marksRun(shell: string, scripts: readonly string[]): Map<number, Set<string>> {
	const run = runProgramConfined(shell, ["-c", MARKED_DRIVER], scripts.map((script) => `${script}\n\u001e\n`).join(""));
	assert.equal(run.status, 0, run.output.slice(-2000));
	const ran = new Map<number, Set<string>>();
	for (const row of run.output.split("\n")) {
		const mark = row.startsWith("ARGS") ? row.split("\u001f")[1] : undefined;
		const script = /^m(\d+)x\d+z$/.exec(mark ?? "");
		if (mark === undefined || !script) continue;
		ran.set(Number(script[1]), (ran.get(Number(script[1])) ?? new Set()).add(mark));
	}
	return ran;
}

/**
 * The marks of the commands the analysis reads in a script: `p` where a command stands,
 * outside the text of a condition. Undefined when the analysis says that it cannot read the
 * line: the engine then asks about it in every mode. Two kinds of command are not on the
 * line and are read as what may run, not as what runs: the words of a command whose program
 * a variable or a substitution names (they are the command when it gives nothing), and what
 * the value of a parameter between braces holds.
 */
function marksRead(script: string): Set<string> | undefined {
	const analysis = analyzeBash(script);
	if (analysis.unlistedBraces || analysis.uncertain) return undefined;
	const marks = new Set<string>();
	analysis.segments.forEach((words, index) => {
		for (const word of words) if (word.includes("${")) for (const held of word.matchAll(/p (m\d+x\d+z)/g)) marks.add(held[1]);
		if (analysis.conditions[index]) return;
		const at = words.findIndex((word) => !/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(word) && !["!", "if", "then", "elif", "else", "do", "while", "until", "{", "time", "-p", "--"].includes(word));
		const program = words[at] ?? "";
		if (program === "p" && words[at + 1] !== undefined) marks.add(words[at + 1]);
		if (program.includes("$")) for (const word of words) if (/^m\d+x\d+z$/.test(word)) marks.add(word);
	});
	return marks;
}

describe("a command inside another construct", { skip }, () => {
	const WRITTEN = 3000;
	const scripts = [...nestedScripts(1, WRITTEN), ...nestedSoup(2, 6000, WRITTEN)];
	// The bash the gate finds first, and the one a session starts.
	const shells = ["bash", "/bin/bash"];
	const ran = shells.map((shell) => marksRun(shell, scripts));

	it("is generated in thousands, and each bash runs commands of most of the ones written to be scripts", () => {
		assert.equal(scripts.length, 9000);
		for (const [index, byScript] of ran.entries()) {
			const written = [...byScript.keys()].filter((script) => script < WRITTEN).length;
			assert.ok(written > WRITTEN * 0.8, `${shells[index]} ran commands of ${written} of the ${WRITTEN} scripts`);
			assert.ok(byScript.size - written > 300, `${shells[index]} ran commands of ${byScript.size - written} of the scripts made of pieces`);
		}
	});

	it("is a command for the analysis wherever bash runs it: in a case, a condition, a substitution, behind a parenthesis that closes nothing", () => {
		const wrong: string[] = [];
		scripts.forEach((script, index) => {
			const read = marksRead(script);
			if (read === undefined) return;
			for (const [shell, byScript] of ran.entries()) {
				const missed = [...(byScript.get(index) ?? [])].filter((mark) => !read.has(mark));
				if (missed.length > 0) wrong.push(`${JSON.stringify(script)}\n    ${shells[shell]} runs p ${missed.join(", p ")}; read as commands: ${JSON.stringify(analyzeBash(script).segments)}`);
			}
		});
		assert.deepEqual(wrong.slice(0, 40), [], `${wrong.length} scripts of ${scripts.length}`);
	});
});

describe("a here-document", { skip }, () => {
	const all = hereDocuments();
	const run = runProgramConfined("bash", ["-c", SCRIPT_DRIVER], all.map((script) => `${script}\n\u001e\n`).join(""));
	const ran: string[][][] = [];
	for (const row of run.output.split("\n")) {
		if (row === "LINE") ran.push([]);
		else if (row.startsWith("ARGS")) ran[ran.length - 1].push(row.split("\u001f").slice(1));
	}

	it("is generated in thousands, and bash runs every one", () => {
		assert.equal(run.status, 0, run.output.slice(-2000));
		assert.ok(all.length > 3000, `${all.length} scripts`);
		assert.equal(ran.length, all.length);
		assert.ok(ran.filter((commands) => commands.length > 0).length > all.length / 2);
	});

	it("ends where bash ends it: every command bash runs after it is a command for the analysis", () => {
		const wrong: string[] = [];
		all.forEach((script, index) => {
			const judged = analyzeBash(script)
				.segments.filter((words) => words[0] === "p")
				.map((words) => words.slice(1).join(" "));
			const missing = ran[index].map((args) => args.join(" ")).filter((command) => !judged.includes(command));
			if (missing.length > 0) wrong.push(`${JSON.stringify(script)}\n    bash runs p ${missing.join(", p ")}; judged as commands: ${JSON.stringify(judged)}`);
		});
		assert.deepEqual(wrong.slice(0, 8), [], `${wrong.length} scripts of ${all.length}`);
	});
});
