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
import { canConfine, runProgramConfined } from "./confined.ts";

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
			// Where the analysis says that bash expands a word in a way it does not follow, it claims no words.
			if (analysis.opaque.includes("brace expansion") && /\{a,b\}/.test(line)) return;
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
