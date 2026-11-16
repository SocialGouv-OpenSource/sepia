/**
 * Words in front of a redirection operator that bash may take for the variable it stores a
 * descriptor in (`{name}`, `{name[subscript]}`), and the lines that are made of them: every
 * word in front of every operator, glued to it and behind a blank, at each place of a command.
 * The lines are run in the real bash by a driver that says which words the program `p` was
 * passed and which marks (`s N`) ran; nothing here says how bash reads a word.
 */

/** A mark: a command that says it ran, and prints nothing a word is made of. */
export const MARK = "s 1";
const OTHER_MARK = "s 2";

/** The words: a name alone, with a subscript, and quotes of each kind around the whole, around the name, inside the subscript. */
export const FRONTS: readonly string[] = [
	// The variable, as bash documents it.
	"{x}", "{x1}", "{_}", "{a[0]}", "{a[1+1]}", "{a[x]}", "{a[x=1]}", "{a[b[0]]}", "{a[@]}", "{a[*]}",
	// Quotes around the whole word, and a backslash in front of a brace.
	"'{x}'", '"{x}"', "$'{x}'", "'{a[0]}'", '"{a[0]}"', "$'{a[0]}'", "\\{x}", "{x\\}", "\\{a[0]}", "{a[0]\\}", "{a[0]'}'", '{a[0]"}"', "'{'a[0]}", "{a[0]}''", "''{a[0]}",
	// Quotes around the name, or in it.
	"{'x'}", '{"x"}', "{\\x}", "{x''}", "{'a'[0]}", '{"a"[0]}', "{$'a'[0]}", "{\\a[0]}", "{a''[0]}", "{a\\[0]}", "{a'['0]}", "{a[0']'}",
	// Quotes inside the subscript.
	"{a['0']}", '{a["0"]}', "{a[$'0']}", "{a[\\0]}", "{a['0'+1]}", "{a[0'']}", "{a[' 0 ']}", '{a[" 0 "]}', "{a[']']}", '{a["]"]}', "{a[\\]]}", "{a['[']}", "{a[$'\\x30']}",
	// What is no subscript, or no name.
	"{a[]}", "{a['']}", "{a[0]]}", "{a[[0]}", "{a[0]x}", "{a[0]}x", "x{a[0]}", "{a[0][1]}", "{1a[0]}", "{[0]}", "{a[0}", "{a-b[0]}", "{a b}", "{}",
	// A substitution in the subscript, in each kind of quote and behind a backslash.
	`{a[$(${MARK})]}`, `{a['$(${MARK})']}`, `{a["$(${MARK})"]}`, `{a[$'$(${MARK})']}`, `{a[$'\\x24(${MARK})']}`, `{a["\\$(${MARK})"]}`, `{a[\\$\\(s\\ 1\\)]}`, `{a['\\$(${MARK})']}`,
	`{a['\\\\$(${MARK})']}`, `{a[$'\\\\$(${MARK})']}`, `{a[0+'$(${MARK})']}`, `{a['$(${MARK})$(${OTHER_MARK})']}`, `{a[$(${MARK})'$(${OTHER_MARK})']}`, `{a['$(${MARK}; ${OTHER_MARK})']}`,
	// Between backquotes.
	`{a[\`${MARK}\`]}`, `{a['\`${MARK}\`']}`, `{a["\`${MARK}\`"]}`, `{a[\\\`s\\ 1\\\`]}`, `{a['\\\`${MARK}\\\`']}`,
	// An arithmetic expression, a parameter, a process substitution.
	"{a[$((1+1))]}", "{a['$((1+1))']}", `{a[$(($(${MARK})+1))]}`, `{a['$(($(${MARK})+1))']}`, "{a[${y:-0}]}", `{a[\${y:-$(${MARK})}]}`, `{a['\${y:-$(${MARK})}']}`, "{a[$y]}", "{a['$y']}", `{a[<(${MARK})]}`,
	// The same substitutions where the word is no variable of a redirection: the name is quoted, or the whole word.
	`{'a'[$(${MARK})]}`, `{'a'['$(${MARK})']}`, `'{a[$(${MARK})]}'`, `"{a[$(${MARK})]}"`, `{a['$(${MARK})']}x`,
];

/** Every redirection operator that takes a word, each with a word it may be given. `<<` takes a delimiter, and its body. */
export const REDIRECTIONS: readonly (readonly [operator: string, target: string])[] = [
	[">", "/dev/null"], [">>", "/dev/null"], [">|", "/dev/null"], ["<", "/dev/null"], ["<>", "/dev/null"], [">&", "2"], [">&", "-"], ["<&", "0"], ["<&", "-"],
	["&>", "/dev/null"], ["&>>", "/dev/null"], ["<<<", "text"], ["<<", "END"], ["<<-", "END"],
];

/** The lines of one word in front of one operator. `all` adds the places a sample leaves out. */
function linesOf(front: string, operator: string, target: string, all: boolean): string[] {
	const body = operator.startsWith("<<") && operator !== "<<<" ? "\nbody\nEND" : "";
	const glued = `${front}${operator}${target}`;
	const lines = [`p W ${glued} Z${body}`, `p W ${front} ${operator}${target} Z${body}`];
	if (all) lines.push(`p W ${front}${operator} ${target} Z${body}`, `${glued} p W Z${body}`, `p W Z ${glued}${body}`, `p ${glued}${body}`);
	return lines;
}

/** The lines: every word in front of every operator. A sample keeps two places of each, the whole list every place. */
export function redirectionVariableLines(all: boolean): string[] {
	return [...new Set(FRONTS.flatMap((front) => REDIRECTIONS.flatMap(([operator, target]) => linesOf(front, operator, target, all))))];
}

/**
 * A script for bash that runs each record of its input (records end with a line that holds
 * one control character) in a subshell of its own, in the directory it is started in. `p`
 * says what it was passed and `s` that it ran, each in one write to a descriptor no line
 * touches.
 */
export const DRIVER = `
exec 9>&1
p() { local line=ARGS word; for word in "$@"; do line+=$'\\037'"$word"; done; printf '%s\\n' "$line" >&9; }
s() { printf 'MARK %s\\n' "$1" >&9; }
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
 * Whether a line holds an expansion whose value is not on the line: an arithmetic expansion, a
 * parameter, the descriptor of a process substitution. A word made of one is compared by its
 * place among the words bash passes, not by its text. A mark prints nothing a word is made of.
 */
export const expandsAValue = (line: string): boolean => /\$\(\(|\$\{|\$y|<\(/.test(line);

/** What the driver is fed for some lines. */
export const fedToTheDriver = (lines: readonly string[]): string => lines.map((line) => `${line}\n\u001e\n`).join("");

/** What bash did with one line: the words `p` was passed where it ran, and the marks that ran. */
export interface Ran {
	args?: string[];
	marks: string[];
}

/** What the driver printed, line by line. */
export function readDriver(output: string): Ran[] {
	const ran: Ran[] = [];
	for (const row of output.split("\n")) {
		if (row === "LINE") ran.push({ marks: [] });
		else if (row.startsWith("ARGS")) ran[ran.length - 1].args = row.split("\u001f").slice(1);
		else if (row.startsWith("MARK ")) ran[ran.length - 1].marks.push(`s ${row.slice(5)}`);
	}
	return ran;
}
