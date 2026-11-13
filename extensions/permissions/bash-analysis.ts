/**
 * Static analysis of bash commands for the permission engine.
 *
 * It answers one question: is this command line plainly read-only, so that it may run without
 * anyone being asked? The answer is yes only for an invocation the analysis fully understands.
 * Each known command has a positive grammar: the options listed are the ones known to be
 * harmless, and an option that is not listed makes the invocation unknown. A list of dangerous
 * options would have to follow every spelling a program accepts (attached values, clusters,
 * abbreviations); a list of safe ones does not.
 *
 * A command line that uses a shell construct whose effect cannot be read off the text
 * (substitution, expansion, a redirection to a file) is "opaque" and is never read-only.
 *
 * This decides which commands need no question. It does not contain a hostile command.
 */

export interface BashAnalysis {
	/** Simple commands in execution order, each split into words with quotes removed. */
	segments: string[][];
	/** For each segment, whether its standard input is the output of the command before it. */
	piped: boolean[];
	/** For each segment, whether it stands inside `[[ … ]]`: bash expands no pattern there and runs none of its words. */
	conditions: boolean[];
	/** Shell constructs that prevent static reasoning; empty for a plain command. */
	opaque: string[];
	/** Files a redirection writes to, or opens in a way the text does not settle. */
	redirections: string[];
	/** Files read through `< file`. */
	inputs: string[];
	/** Here-document bodies and here-strings: input for the command they feed, which may run it as a script. */
	embedded: string[];
	/** Words that contain an unquoted glob character, which the shell expands to file names. */
	globWords: string[];
	/** Words and redirection targets in which bash expands a tilde: unquoted, at the start or after `=` or `:`. */
	tildeWords: string[];
	/** Words and redirection targets that hold an unquoted brace expansion, which bash turns into several words. */
	braceWords: string[];
	/** A brace expansion stands in a word that is quoted in part: what bash makes of it cannot be read off the word. */
	unlistedBraces: boolean;
	/** The line hands a shell a script, nested deeper than this reads: what that script names is not known. */
	unreadScripts?: boolean;
}

/** Where bash ends a word. Only these: a no-break space or a carriage return is part of the word. */
const WORD_END = /[ \t\n;|&<>()]/;
const REDIRECTION = /^(?:&>>|&>|<<<|<<-|<<|<>|<&|>>|>&|>\||<|>)/;
/** Characters bash builds its operators from. */
const OPERATOR_CHARACTER = /[|&<>;()]/;

/** The largest number bash takes for a file descriptor: more digits than that are an argument like any other. */
const LARGEST_DESCRIPTOR = 2147483647;
/** `{name}` or `{name[subscript]}`: the variable bash assigns the number of a descriptor it opens. */
const DESCRIPTOR_VARIABLE = /^\{[A-Za-z_][A-Za-z0-9_]*(?:\[.*\])?\}$/;

/**
 * What an unquoted word glued in front of a redirection operator is to bash, when it is not
 * an argument: the number of the descriptor the redirection applies to, or the variable that
 * is to receive one. In both cases the program is not passed the word.
 */
function descriptorIn(word: string): "number" | "variable" | undefined {
	if (DESCRIPTOR_VARIABLE.test(word)) return "variable";
	if (!/^[0-9]+$/.test(word)) return undefined;
	const digits = word.replace(/^0+(?=[0-9])/, "");
	return digits.length <= 10 && Number(digits) <= LARGEST_DESCRIPTOR ? "number" : undefined;
}

/** Split a command line into simple commands and flag constructs that hide its effect. */
export function analyzeBash(command: string): BashAnalysis {
	const segments: string[][] = [];
	const piped: boolean[] = [];
	const conditions: boolean[] = [];
	/** Between `[[` and `]]`: the words are text bash compares, or files it tests. */
	let conditional = false;
	let segmentConditional = false;
	/** How many `(` of the line are open: a `)` beyond them ends the patterns of a `case` branch. */
	let open = 0;
	/** The character before this one was a `$` outside quotes: a `{` then opens a parameter, not a list of words. */
	let afterDollar = false;
	const opaque = new Set<string>();
	const redirections: string[] = [];
	const inputs: string[] = [];
	const embedded: string[] = [];
	const globWords: string[] = [];
	const tildeWords: string[] = [];
	const braceWords: string[] = [];
	let unlistedBraces = false;
	let wordsWithBraces = 0;
	/** The word holds a tilde bash expands, or an unquoted opening brace. */
	let wordTilde = false;
	let wordBrace = false;
	let words: string[] = [];
	/** Whether the command of the segment has been read, and whether it is a builtin that declares variables. */
	let commandRead = false;
	let declares = false;
	let word = "";
	let hasWord = false;
	let wordHasGlob = false;
	/** Where the word holds an unquoted `[`: a pattern only once a `]` follows it. */
	let wordBrackets: number[] = [];
	/** Part of the word was quoted or escaped: it is then text, never a file descriptor number. */
	let wordQuoted = false;
	/** Last character appended to the word outside quotes, for tilde expansion after `=` or `:`. */
	let previousUnquoted = "";
	let quote: "'" | '"' | undefined;
	let segmentPiped = false;
	/** A redirection operator whose target is the next word. */
	let pending: string | undefined;
	/** Here-documents opened on the current line; their bodies start after its newline. */
	const heredocs: { delimiter: string; stripTabs: boolean; literal: boolean }[] = [];

	const takeRedirection = (operator: string, target: string, quoted: boolean) => {
		const descriptor = !quoted && /^(?:[0-9]+|-)$/.test(target);
		if (operator === "<<<") {
			embedded.push(target);
			return;
		}
		if (operator === "<<" || operator === "<<-") {
			opaque.add("here-document");
			heredocs.push({ delimiter: target, stripTabs: operator === "<<-", literal: quoted });
			return;
		}
		if (operator === "<") {
			inputs.push(target);
			return;
		}
		if ((operator === ">&" || operator === "<&") && descriptor) return;
		if (operator !== "<>" && operator !== "<&" && target === "/dev/null") return;
		opaque.add("redirection");
		redirections.push(target);
	};
	const endWord = () => {
		if (!hasWord) return;
		if (wordTilde) tildeWords.push(word);
		if (wordBrace) {
			// Quoted in part, a word is not what its text says once the quotes are gone: bash may
			// expand it where the text shows no list. Only `{}` is then taken for what it reads.
			const tooMany = ++wordsWithBraces > MOST_BRACE_WORDS_OF_A_LINE;
			const words = wordQuoted || tooMany ? undefined : braceExpansions(word);
			if (wordQuoted || tooMany ? word !== "{}" : words === undefined || words.length !== 1 || words[0] !== word) {
				opaque.add("brace expansion");
				if (wordQuoted || tooMany) unlistedBraces = true;
				else braceWords.push(word);
			}
		}
		wordTilde = false;
		wordBrace = false;
		if (pending !== undefined) {
			takeRedirection(pending, word, wordQuoted);
			pending = undefined;
		} else {
			words.push(word);
			// bash expands no pattern in an assignment: in front of the command, by itself, or given
			// to a builtin that declares variables. A name written in quotes is no assignment.
			const assigns = !wordQuoted && ASSIGNMENT.test(word) && (!commandRead || declares);
			if (!commandRead && !assigns && (wordQuoted || !RESERVED.has(word))) {
				commandRead = true;
				declares = !wordQuoted && DECLARES.has(word);
				if (!wordQuoted && word === "[[") conditional = true;
			}
			if (conditional) segmentConditional = true;
			// A `[` that nothing closes is the character itself: `[` and `[[` are commands. Any `]`
			// behind it counts, a quoted one and one beyond a slash too: braces may bring them together.
			// Between `[[` and `]]` bash matches a pattern against a text and expands none.
			if (!assigns && !conditional && (wordHasGlob || wordBrackets.some((at) => word.indexOf("]", at + 1) !== -1))) globWords.push(word);
			if (conditional && !wordQuoted && word === "]]") conditional = false;
		}
		word = "";
		hasWord = false;
		wordHasGlob = false;
		wordBrackets = [];
		wordQuoted = false;
		previousUnquoted = "";
	};
	const endSegment = (nextIsPiped: boolean) => {
		endWord();
		if (pending !== undefined) {
			// An operator with no target: bash rejects the line, and nothing here can be relied on.
			opaque.add("redirection");
			pending = undefined;
		}
		if (words.length > 0) {
			segments.push(words);
			piped.push(segmentPiped);
			conditions.push(segmentConditional);
		}
		words = [];
		commandRead = false;
		declares = false;
		segmentConditional = conditional;
		segmentPiped = nextIsPiped;
	};
	/**
	 * A `)` that no `(` of the line opened ends the patterns of a `case` branch. bash matches
	 * them against a text and runs none of them: they are no command, and no pattern over the
	 * files of a directory. The alternatives of one list are joined by `|`, which reads as a
	 * pipe: each stands in a segment of its own, back to the `in` of the case or to the branch
	 * before.
	 */
	const endLabel = () => {
		endWord();
		const dropped: string[] = [];
		let label = words;
		let joined = segmentPiped;
		let kept: string[] | undefined;
		for (;;) {
			const head = label.indexOf("case");
			if (head !== -1 && label[head + 2] === "in") {
				dropped.push(...label.slice(head + 3));
				kept = label.slice(0, head + 3);
				break;
			}
			dropped.push(...label);
			if (!joined || segments.length === 0) break;
			label = segments.pop() as string[];
			joined = piped.pop() as boolean;
			conditions.pop();
		}
		if (kept !== undefined) {
			segments.push(kept);
			piped.push(joined);
			conditions.push(false);
		}
		for (const word of dropped) {
			for (const marked of [globWords, tildeWords, braceWords]) {
				const at = marked.lastIndexOf(word);
				if (at !== -1) marked.splice(at, 1);
			}
		}
		words = [];
		commandRead = false;
		declares = false;
		segmentPiped = false;
	};
	const append = (char: string, unquoted: boolean) => {
		word += char;
		hasWord = true;
		previousUnquoted = unquoted ? char : "";
		if (!unquoted) wordQuoted = true;
	};
	/** Skip the bodies of the here-documents opened on the line that ends at `newline`. */
	const skipHereDocuments = (newline: number): number => {
		let position = newline + 1;
		for (const { delimiter, stripTabs, literal } of heredocs) {
			const body: string[] = [];
			const nextLine = (): string => {
				const end = command.indexOf("\n", position);
				const line = command.slice(position, end === -1 ? command.length : end);
				position = end === -1 ? command.length : end + 1;
				return stripTabs ? line.replace(/^\t+/, "") : line;
			};
			for (;;) {
				if (position >= command.length) break;
				let line = nextLine();
				// Unless the delimiter was quoted, bash takes a backslash at the end of a line
				// of the body for a continuation, and compares the joined line with the delimiter.
				while (!literal && /(?:^|[^\\])(?:\\\\)*\\$/.test(line) && position < command.length) line = line.slice(0, -1) + nextLine();
				if (line === delimiter) break;
				body.push(line);
			}
			embedded.push(body.join("\n"));
		}
		heredocs.length = 0;
		return position - 1;
	};

	/**
	 * Whether the line continuation at `index` stands between two operator characters. Bash
	 * drops a continuation before it reads operators, so the two are one operator for it:
	 * `|`, a continuation and `|` is `||`, not two pipes.
	 */
	const joinsOperators = (index: number): boolean => {
		let before = index - 1;
		while (before >= 1 && command[before] === "\n" && command[before - 1] === "\\") before -= 2;
		let after = index + 2;
		while (command[after] === "\\" && command[after + 1] === "\n") after += 2;
		return OPERATOR_CHARACTER.test(command[before] ?? "") && OPERATOR_CHARACTER.test(command[after] ?? "");
	};

	for (let index = 0; index < command.length; index++) {
		const char = command[index];
		const next = command[index + 1];
		const opensParameter = afterDollar && char === "{";
		afterDollar = false;

		if (quote === "'") {
			if (char === "'") quote = undefined;
			else append(char, false);
			continue;
		}
		if (char === "\\") {
			if (next === undefined) {
				opaque.add("trailing backslash");
				continue;
			}
			if (next !== "\n") append(next, false);
			else if (joinsOperators(index)) opaque.add("line continuation");
			index++;
			continue;
		}
		if (char === "`") {
			opaque.add("command substitution");
			// What stands between backquotes is a command of its own, not more words of this one.
			if (quote === undefined) endSegment(false);
			continue;
		}
		if (char === "$") {
			opaque.add(next === "(" ? "command substitution" : "variable expansion");
			append(char, false);
			afterDollar = true;
			continue;
		}
		if (quote === '"') {
			if (char === '"') quote = undefined;
			else append(char, false);
			continue;
		}
		if (char === "'" || char === '"') {
			quote = char;
			hasWord = true;
			wordQuoted = true;
			previousUnquoted = "";
			continue;
		}
		if (char === " " || char === "\t") {
			endWord();
			continue;
		}
		if (char === "\n") {
			endSegment(false);
			if (heredocs.length > 0) index = skipHereDocuments(index);
			continue;
		}
		if (char === ";") {
			endSegment(false);
			continue;
		}
		if (char === "&" && next === "&") {
			endSegment(false);
			index++;
			continue;
		}
		if (char === "|") {
			const pipe = next !== "|";
			endSegment(pipe);
			if (next === "|" || next === "&") index++;
			continue;
		}
		if (conditional && (char === "<" || char === ">")) {
			// Between `[[` and `]]` these compare two texts: nothing is redirected.
			append(char, true);
			continue;
		}
		if (char === "<" || char === ">" || (char === "&" && next === ">")) {
			const operator = (REDIRECTION.exec(command.slice(index, index + 3)) as RegExpExecArray)[0];
			// `2>file`: what stands right before the operator may be the descriptor it applies
			// to, and then bash passes no word for it. Not before `&>`, which takes none:
			// `1&>file` runs a command named `1`.
			const names = hasWord && !wordQuoted && !operator.startsWith("&") ? descriptorIn(word) : undefined;
			if (names !== undefined) {
				// `{name}>file` opens a descriptor and assigns its number to the variable; a
				// subscript in the name is evaluated. Nothing of that is read-only.
				if (names === "variable") opaque.add("named descriptor");
				word = "";
				hasWord = false;
				wordHasGlob = false;
				wordBrackets = [];
				wordTilde = false;
				wordBrace = false;
				previousUnquoted = "";
			} else {
				endWord();
			}
			if (pending !== undefined) opaque.add("redirection");
			index += operator.length - 1;
			if ((operator === "<" || operator === ">") && command[index + 1] === "(") {
				opaque.add("process substitution");
				pending = undefined;
				continue;
			}
			pending = operator;
			continue;
		}
		if (char === "&") {
			// `cmd & next`: the word after the ampersand starts another command.
			opaque.add("background job");
			endSegment(false);
			continue;
		}
		if (char === "(" || char === ")") {
			// A parenthesis starts or ends a list of commands: a subshell, a substitution, the
			// body of a function. What follows is a command, whatever the word in front was.
			opaque.add("grouping");
			if (char === "(") open++;
			else if (open > 0) open--;
			else {
				endLabel();
				continue;
			}
			endSegment(false);
			continue;
		}
		if (opensParameter) {
			// `${name}`: the braces of a parameter, which bash expands as no list of words.
			append(char, false);
			continue;
		}
		if (char === "{") {
			// A brace alone in front of a blank opens a group of commands. Any other is part of a
			// word, which may be a brace expansion: whether it is one is asked of the whole word
			// once it ends, of the very function that expands it, so that the two cannot differ.
			if (!hasWord && (next === undefined || next === " " || next === "\t" || next === "\n")) opaque.add("grouping");
			else wordBrace = true;
			append(char, true);
			continue;
		}
		if (char === "}" && !hasWord) {
			opaque.add("grouping");
			continue;
		}
		if (char === "#" && !hasWord) {
			// A comment runs to the end of the line; what follows on the next line is code again.
			const end = command.indexOf("\n", index);
			if (end === -1) break;
			index = end - 1;
			continue;
		}
		if (char === "~") {
			// The shell expands `~` and `~/…` to the home directory, which the path check handles.
			// `~user`, `~+`, `~-` and a tilde after `=` or `:` name other places it cannot predict.
			const startsWord = !hasWord;
			const plainHome = startsWord && (next === undefined || next === "/" || WORD_END.test(next));
			const expands = startsWord || previousUnquoted === "=" || previousUnquoted === ":";
			if (expands && !plainHome) opaque.add("tilde expansion");
			if (expands) wordTilde = true;
		}
		if (char === "*" || char === "?") wordHasGlob = true;
		if (char === "[") wordBrackets.push(word.length);
		append(char, true);
	}
	if (quote) opaque.add("unterminated quote");
	endSegment(false);
	return { segments, piped, conditions, opaque: [...opaque], redirections, inputs, embedded, globWords, tildeWords, braceWords, unlistedBraces };
}

/** A word with braces longer than this is not looked into: what bash makes of it is then unknown. */
const LONGEST_BRACE_WORD = 512;
/** A range between braces is written in fewer characters than this: two numbers and a step. */
const LONGEST_RANGE = 64;
/** A line with more words that hold a brace than this has the rest taken for expansions that cannot be listed. */
const MOST_BRACE_WORDS_OF_A_LINE = 64;

/** A brace expansion gives at most this many words before it is taken for one that cannot be listed. */
const MOST_BRACE_WORDS = 512;

/**
 * The words bash makes of a word that holds a brace expansion: a list between braces with a
 * comma outside any inner braces, or a range `a..b` with an optional step, each put between
 * what stands before and after it, inner ones expanded in their turn. Braces that are
 * neither stay as written, and a word that comes out empty is no word. Two versions of bash
 * read braces around two dots that are no range differently: the words of both readings are
 * given, since which bash runs the line is not known here. Undefined when there are more
 * words than are listed. The expansion is of the text: bash does it before any other, and
 * the word reaches this without its quotes, which is why a word quoted in part is not given
 * to it.
 */
export function braceExpansions(word: string): string[] | undefined {
	// Finding which brace closes which takes a time that grows with the square of the word: a word longer than any a person writes is not listed.
	if (word.length > LONGEST_BRACE_WORD) return undefined;
	const readings = [false, true].map((rangesOnly) => expandBraces(word, { left: MOST_BRACE_WORDS }, rangesOnly));
	if (readings.some((reading) => reading === undefined)) return undefined;
	return [...new Set(readings.flatMap((reading) => reading as string[]))].filter((part) => part !== "");
}

/**
 * One reading of the braces of a text. Two dots between braces close them like a comma does
 * (bash up to 5.2), or only where what the braces hold is a range (`rangesOnly`, bash 5.3).
 */
function expandBraces(text: string, budget: { left: number }, rangesOnly: boolean): string[] | undefined {
	// The first brace that opens an expansion: one that a brace closes after a comma or a range
	// that stand outside any inner braces. A closing brace met before either is a character
	// like another, as is an opening one that nothing closes so.
	let open = -1;
	let close = -1;
	for (let from = 0; close < 0; from = open + 1) {
		open = text.indexOf("{", from);
		if (open < 0) return [text];
		// `${` starts a parameter expansion, which is not looked into; `{}` at the very start opens nothing.
		if (text[open - 1] === "$" || (open === 0 && text[1] === "}")) continue;
		let depth = 0;
		let separators = 0;
		for (let at = open + 1; at < text.length; at++) {
			const char = text[at];
			if (char === "}" && depth === 0 && (separators > 0 || (rangesOnly && at - open <= LONGEST_RANGE && rangeOf(text.slice(open + 1, at)) !== undefined))) {
				close = at;
				break;
			}
			if (char === "{") depth++;
			else if (char === "}" && depth > 0) depth--;
			else if (depth === 0 && (char === "," || (!rangesOnly && text.startsWith("..", at) && text[at + 2] !== "}"))) separators++;
		}
	}
	const before = text.slice(0, open);
	const inner = text.slice(open + 1, close);
	const rest = text.slice(close + 1);
	let middles: string[];
	if (!inner.includes(",")) {
		// No list: a range, or the braces as written when something follows them, or the whole word as it is.
		const range = rangeOf(inner);
		if (range === undefined && rest === "") return [text];
		middles = range ?? [`{${inner}}`];
	} else {
		// The parts between the commas that stand outside any inner braces, each expanded in its turn.
		const parts: string[] = [];
		let depth = 0;
		let start = 0;
		for (let at = 0; at <= inner.length; at++) {
			const char = inner[at];
			if (char === "{") depth++;
			else if (char === "}" && depth > 0) depth--;
			else if (at === inner.length || (char === "," && depth === 0)) {
				parts.push(inner.slice(start, at));
				start = at + 1;
			}
		}
		middles = [];
		for (const part of parts) {
			const expanded = expandBraces(part, budget, rangesOnly);
			if (expanded === undefined) return undefined;
			middles.push(...expanded);
		}
	}
	const after = expandBraces(rest, budget, rangesOnly);
	if (after === undefined) return undefined;
	const result: string[] = [];
	for (const middle of middles) {
		for (const end of after) {
			if (--budget.left < 0) return undefined;
			result.push(`${before}${middle}${end}`);
		}
	}
	return result;
}

/** The words of a range between braces: `1..5`, `a..e`, `05..10..5`. Undefined when the text is no range. */
function rangeOf(inner: string): string[] | undefined {
	const range = /^([-+]?\d+|[A-Za-z])\.\.([-+]?\d+|[A-Za-z])(?:\.\.([-+]?\d+))?$/.exec(inner);
	if (!range) return undefined;
	const [, from, to, by] = range;
	const letters = /^[A-Za-z]$/.test(from) && /^[A-Za-z]$/.test(to);
	if (!letters && !(/\d/.test(from) && /\d/.test(to))) return undefined;
	// A range this does not count as bash counts it is not listed: numbers beyond what bash
	// keeps in a machine word of every size it is built with, letters of two cases, between
	// which stand characters bash passes in a way of its own.
	const uncounted = letters ? /[a-z]/.test(from) !== /[a-z]/.test(to) : [from, to, by ?? "1"].some((value) => value.replace(/^[-+]?0*/, "").length > 10 || Math.abs(Number(value)) > 2147483647);
	if (uncounted) return Array.from({ length: MOST_BRACE_WORDS + 1 }, () => "");
	const first = letters ? from.charCodeAt(0) : Number(from);
	const last = letters ? to.charCodeAt(0) : Number(to);
	const step = Math.max(1, Math.abs(Number(by ?? 1)) || 1);
	// More words than are listed: as many as it takes for the caller to stop.
	if (Math.abs(last - first) / step > MOST_BRACE_WORDS) return Array.from({ length: MOST_BRACE_WORDS + 1 }, () => "");
	// A number written with a zero in front makes every number as wide as the widest.
	const padded = !letters && [from, to].some((value) => /^-?0\d/.test(value));
	const width = padded ? Math.max(from.length, to.length) : 0;
	const write = (value: number): string => {
		if (letters) return String.fromCharCode(value);
		if (!padded) return String(value);
		return value < 0 ? `-${String(-value).padStart(width - 1, "0")}` : String(value).padStart(width, "0");
	};
	const values: string[] = [];
	for (let value = first; first <= last ? value <= last : value >= last; value += first <= last ? step : -step) values.push(write(value));
	return values;
}

/**
 * The options of a command that are known to be harmless. Anything else makes the invocation
 * unknown: an unlisted flag, an abbreviation of a long flag, a flag given a value it does not
 * take. The value of a listed option is never a file the command opens.
 *
 * Whether an option takes a value, and from where, is the program's own rule and differs from
 * one option to the next; `test/grammar-parity.test.ts` checks the "next word" kind against
 * the installed programs.
 */
interface Grammar {
	/** Short flags without a value, as letters: "rnu" accepts -r, -n, -u and clusters of them. */
	short?: string;
	/** Short flags that require a value: attached (-k2) or the next word (-k 2). */
	shortValue?: string;
	/** Short flags whose value is optional: only ever attached (-M90), never the next word. */
	shortOptional?: string;
	/** Long flags without a value, without the leading dashes. Exact names only. */
	long?: readonly string[];
	/** Long flags that require a value: --name=value or --name value. */
	longValue?: readonly string[];
	/** Long flags whose value is optional: --name or --name=value, never the next word. */
	longOptional?: readonly string[];
	/** Long flags the program only reads as --name=value. */
	longEquals?: readonly string[];
	/** Accept -5 as a count. */
	numeric?: boolean;
	/** Further condition on the operands (the arguments that are not options). It must not depend on their order. */
	operands?: (operands: string[], flags: ReadonlySet<string>) => boolean;
	/** Further condition on the value given to an option. */
	value?: (value: string) => boolean;
}

type Spec = "any" | "none" | Grammar | ((args: string[]) => boolean) | { subcommands: Record<string, Spec> };

interface Parsed {
	operands: string[];
	/** Flags seen, in canonical form: "-x" or "--name". */
	flags: Set<string>;
	/** Values given to options, each with its flag. */
	values: [flag: string, value: string][];
}

/** Parse arguments against a grammar. Returns undefined when any argument is not covered by it. */
function parse(grammar: Grammar, args: readonly string[]): Parsed | undefined {
	const operands: string[] = [];
	const flags = new Set<string>();
	const values: [string, string][] = [];
	// The next word as an option's value. A word that looks like an option is never taken for
	// one: should a table be wrong about an option, the word it would hide is still judged.
	const nextValue = (index: number): string | undefined => {
		const value = args[index];
		return value === undefined || (value.startsWith("-") && value !== "-") ? undefined : value;
	};
	for (let index = 0; index < args.length; index++) {
		const arg = args[index];
		if (arg === "--") {
			operands.push(...args.slice(index + 1));
			break;
		}
		if (arg === "-" || !arg.startsWith("-")) {
			operands.push(arg);
			continue;
		}
		if (arg.startsWith("--")) {
			const equals = arg.indexOf("=");
			const name = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
			const flag = `--${name}`;
			if (equals !== -1) {
				if (!(grammar.longValue?.includes(name) || grammar.longOptional?.includes(name) || grammar.longEquals?.includes(name))) return undefined;
				flags.add(flag);
				values.push([flag, arg.slice(equals + 1)]);
				continue;
			}
			if (grammar.long?.includes(name) || grammar.longOptional?.includes(name)) {
				flags.add(flag);
				continue;
			}
			if (!grammar.longValue?.includes(name)) return undefined;
			const value = nextValue(++index);
			if (value === undefined) return undefined;
			flags.add(flag);
			values.push([flag, value]);
			continue;
		}
		if (grammar.numeric && /^-\d+$/.test(arg)) continue;
		for (let position = 1; position < arg.length; position++) {
			const letter = arg[position];
			const flag = `-${letter}`;
			const rest = arg.slice(position + 1);
			if (grammar.short?.includes(letter)) {
				flags.add(flag);
				continue;
			}
			if (grammar.shortOptional?.includes(letter)) {
				flags.add(flag);
				if (rest !== "") values.push([flag, rest]);
				break;
			}
			if (!grammar.shortValue?.includes(letter)) return undefined;
			const value = rest !== "" ? rest : nextValue(++index);
			if (value === undefined) return undefined;
			flags.add(flag);
			values.push([flag, value]);
			break;
		}
	}
	if (grammar.operands && !grammar.operands(operands, flags)) return undefined;
	if (grammar.value && !values.every(([, value]) => (grammar.value as (value: string) => boolean)(value))) return undefined;
	return { operands, flags, values };
}

/** Display options shared by the git commands that print diffs. None writes a file or runs a program. */
const GIT_DIFF: Grammar = {
	short: "pusqwbzaRW",
	shortValue: "SG",
	shortOptional: "UMCB",
	long: [
		"patch", "no-patch", "shortstat", "numstat", "name-only", "name-status", "summary", "compact-summary", "cached", "staged", "no-color",
		"ignore-all-space", "ignore-space-change", "ignore-blank-lines", "ignore-space-at-eol", "minimal", "patience", "histogram", "no-renames",
		"check", "full-index", "binary", "exit-code", "quiet", "no-ext-diff", "no-textconv", "text", "merge-base", "raw", "function-context",
		"no-prefix",
	],
	longOptional: [
		// Not `--submodule`: it makes a diff look into the repositories of submodules, checked out or not, in the index or not.
		"stat", "color", "word-diff", "color-words", "abbrev", "find-renames", "find-copies", "relative", "dirstat", "unified",
		"ignore-submodules", "color-moved",
	],
	longValue: ["diff-filter", "diff-algorithm", "src-prefix", "dst-prefix", "line-prefix", "ws-error-highlight", "inter-hunk-context"],
};

/**
 * Revision-walking options of git log and its relatives. Nothing that verifies a signature:
 * git starts gpg for that, on data the repository supplies, and gpg writes under the home
 * directory. That rules out --show-signature and the `%G` placeholders of a format.
 */
const GIT_LOG: Grammar = {
	value: (value) => !value.includes("%G"),
	short: `${GIT_DIFF.short}g`,
	shortValue: `${GIT_DIFF.shortValue}nL`,
	shortOptional: GIT_DIFF.shortOptional,
	numeric: true,
	long: [
		...(GIT_DIFF.long ?? []),
		"oneline", "graph", "no-decorate", "all", "merges", "no-merges", "first-parent", "reverse", "follow", "abbrev-commit", "no-abbrev-commit",
		"date-order", "topo-order", "author-date-order", "source", "full-history", "simplify-merges", "left-right", "cherry-pick",
		"cherry", "boundary", "walk-reflogs", "ancestry-path", "count", "objects",
	],
	longOptional: [...(GIT_DIFF.longOptional ?? []), "decorate", "branches", "tags", "remotes", "pretty", "notes", "no-walk"],
	longEquals: ["format", "min-parents", "max-parents"],
	longValue: [
		...(GIT_DIFF.longValue ?? []),
		"max-count", "skip", "since", "after", "until", "before", "author", "committer", "grep", "date", "glob", "exclude", "encoding",
	],
};

const REMOTE_NAME = /^[A-Za-z0-9._-]+$/;
const LISTING: Grammar["operands"] = (operands, flags) => operands.length === 0 || flags.has("--list") || flags.has("-l");
/** A format of the ref-listing commands may ask for `%(signature)`, which starts gpg. */
const NO_SIGNATURE: Grammar["value"] = (value) => !/signature/i.test(value);

const GIT: Record<string, Spec> = {
	status: {
		short: "sbvz",
		shortOptional: "u",
		long: ["short", "branch", "long", "verbose", "ahead-behind", "no-ahead-behind", "renames", "no-renames", "show-stash", "no-column"],
		longOptional: ["porcelain", "untracked-files", "ignored", "ignore-submodules", "find-renames", "column"],
	},
	log: GIT_LOG,
	whatchanged: GIT_LOG,
	show: GIT_LOG,
	diff: GIT_DIFF,
	// shortlog and rev-list parse their own options first: they share only part of git log's.
	shortlog: {
		short: "nsec",
		shortOptional: "w",
		long: ["numbered", "summary", "email", "committer", "all", "merges", "no-merges", "first-parent"],
		longEquals: ["since", "after", "until", "before", "author", "group", "format"],
	},
	"rev-list": { ...GIT_LOG, shortValue: "SGn" },
	reflog: { ...GIT_LOG, operands: (operands) => !operands.some((operand) => ["expire", "delete", "drop"].includes(operand)) },
	stash: (args) => (args[0] === "list" ? parse(GIT_LOG, args.slice(1)) !== undefined : args[0] === "show" ? parse(GIT_DIFF, args.slice(1)) !== undefined : false),
	blame: {
		short: "bswefnlptc",
		shortValue: "L",
		shortOptional: "MC",
		long: ["show-email", "show-name", "show-number", "porcelain", "line-porcelain", "incremental", "root", "first-parent", "color-lines", "color-by-age"],
		longOptional: ["abbrev"],
		longValue: ["date"],
		longEquals: ["since"],
	},
	"rev-parse": "any",
	// Not --eol: with -o it opens every untracked file, the ones a deny rule hides included.
	"ls-files": {
		short: "cdoismktvfz",
		long: ["cached", "deleted", "others", "ignored", "stage", "unmerged", "killed", "modified", "exclude-standard", "error-unmatch", "full-name", "debug", "sparse", "deduplicate"],
		longOptional: ["abbrev"],
		longValue: ["exclude", "with-tree", "format"],
	},
	"ls-tree": { short: "drtlz", long: ["name-only", "name-status", "full-name", "full-tree", "long", "object-only"], longOptional: ["abbrev"], longValue: ["format"] },
	describe: {
		long: ["all", "tags", "contains", "exact-match", "debug", "long", "always", "first-parent", "broken"],
		longOptional: ["abbrev", "dirty"],
		longValue: ["candidates", "match", "exclude"],
	},
	"merge-base": { short: "a", long: ["all", "octopus", "independent", "is-ancestor", "fork-point"] },
	// No batch mode: it reads the objects to print from its input, which nothing here checks.
	"cat-file": { short: "tsep" },
	"for-each-ref": {
		value: NO_SIGNATURE,
		long: ["shell", "perl", "python", "tcl", "ignore-case", "omit-empty"],
		longOptional: ["color"],
		longValue: ["format", "sort", "count", "points-at", "merged", "no-merged", "contains", "no-contains"],
	},
	"name-rev": { long: ["tags", "all", "name-only", "always", "undefined", "no-undefined"], longValue: ["refs", "exclude"] },
	"count-objects": { short: "vH", long: ["verbose", "human-readable"] },
	// Tracked files only: --untracked and --no-index would search files git does not track, hidden ones included.
	grep: {
		short: "ivwanHhIlLcEGFPzoqpW",
		shortValue: "eABCm",
		numeric: true,
		long: [
			"ignore-case", "invert-match", "word-regexp", "text", "line-number", "column", "files-with-matches", "name-only", "files-without-match",
			"count", "extended-regexp", "basic-regexp", "fixed-strings", "perl-regexp", "null", "only-matching", "quiet", "heading", "break",
			"show-function", "function-context", "cached", "full-name", "all-match", "and", "or", "not", "no-color", "no-textconv",
		],
		longOptional: ["color"],
		longValue: ["max-depth", "threads", "max-count", "after-context", "before-context", "context"],
	},
	branch: {
		value: NO_SIGNATURE,
		short: "avrqli",
		long: ["all", "remotes", "verbose", "list", "show-current", "no-color", "no-column", "no-abbrev", "ignore-case", "omit-empty"],
		longOptional: ["color", "column", "abbrev"],
		longValue: ["contains", "no-contains", "merged", "no-merged", "points-at", "sort", "format"],
		operands: LISTING,
	},
	tag: {
		value: NO_SIGNATURE,
		short: "li",
		shortOptional: "n",
		long: ["list", "no-column", "ignore-case", "omit-empty"],
		longOptional: ["column"],
		longEquals: ["points-at"],
		longValue: ["contains", "no-contains", "merged", "no-merged", "sort", "format"],
		operands: LISTING,
	},
	remote: (args) => {
		if (args.length === 0 || (args.length === 1 && (args[0] === "-v" || args[0] === "--verbose"))) return true;
		const [action, ...rest] = args;
		if (action === "get-url") return parse({ long: ["push", "all"], operands: (operands) => operands.length === 1 && REMOTE_NAME.test(operands[0]) }, rest) !== undefined;
		// `show` asks the other machine unless it is told not to: only `show -n` reads what is here.
		if (action === "show") return rest.includes("-n") && parse({ short: "n", operands: (operands) => operands.length === 1 && REMOTE_NAME.test(operands[0]) }, rest) !== undefined;
		return false;
	},
	worktree: (args) => args[0] === "list" && parse({ short: "vz", long: ["porcelain", "verbose"] }, args.slice(1)) !== undefined,
};

/** find takes an expression, not options: every word that starts with a dash must be a known test or action. */
const FIND_WORDS = new Set([
	"-H", "-P", "-name", "-iname", "-path", "-ipath", "-wholename", "-iwholename", "-regex", "-iregex", "-regextype", "-type", "-xtype",
	"-maxdepth", "-mindepth", "-depth", "-newer", "-anewer", "-cnewer", "-mtime", "-mmin", "-atime", "-amin", "-ctime", "-cmin", "-size",
	"-empty", "-user", "-group", "-uid", "-gid", "-nouser", "-nogroup", "-perm", "-readable", "-writable", "-executable", "-links", "-inum",
	"-samefile", "-lname", "-ilname", "-print", "-print0", "-printf", "-ls", "-prune", "-quit", "-not", "-and", "-or", "-a", "-o", "-true",
	"-false", "-xdev", "-mount", "-daystart", "-noleaf", "-warn", "-nowarn", "-used", "-fstype",
]);
/** find tests whose argument is a file to compare with. */
const FIND_FILE_TESTS = /^-(?:newer|anewer|cnewer|samefile|newer[aBcmt]{2})$/;
const isFindWord = (arg: string): boolean => FIND_WORDS.has(arg) || /^-newer[aBcmt]{2}$/.test(arg);

// Not recursive: -r, -d recurse and -D would read every file under a directory, hidden ones included.
const GREP: Grammar = {
	short: "EFGPivwxcLlqsHhnobaIzUTZ",
	shortValue: "emABC",
	numeric: true,
	long: [
		"extended-regexp", "fixed-strings", "basic-regexp", "perl-regexp", "ignore-case", "no-ignore-case", "invert-match", "word-regexp",
		"line-regexp", "count", "files-with-matches", "files-without-match", "quiet", "silent", "no-messages", "with-filename", "no-filename",
		"line-number", "only-matching", "byte-offset", "text", "null", "null-data", "binary", "initial-tab", "line-buffered",
	],
	longOptional: ["color", "colour"],
	longValue: ["regexp", "max-count", "after-context", "before-context", "context", "binary-files", "label"],
};

// Without -L, rg does not follow links out of the directory it searches.
const RG: Grammar = {
	short: "inwxvcloHINFSsUPa",
	shortValue: "egtTmABCjMdrE",
	long: [
		"ignore-case", "smart-case", "case-sensitive", "word-regexp", "line-regexp", "invert-match", "count", "count-matches", "files-with-matches",
		"files-without-match", "only-matching", "with-filename", "no-filename", "line-number", "no-line-number", "column", "fixed-strings",
		"files", "text", "multiline", "multiline-dotall", "pcre2", "json", "heading", "no-heading", "trim", "vimgrep", "pretty", "stats", "null",
		"no-messages", "sort-files", "no-config", "crlf", "glob-case-insensitive", "one-file-system", "passthru", "null-data",
	],
	longValue: [
		"regexp", "glob", "iglob", "type", "type-not", "max-count", "after-context", "before-context", "context", "threads", "max-columns", "max-depth",
		"replace", "encoding", "sort", "sortr", "color", "colors", "max-filesize", "field-match-separator", "context-separator", "path-separator",
	],
};

const FD: Grammar = {
	short: "paF1sig0q",
	shortValue: "edtEcSjo",
	long: ["full-path", "absolute-path", "fixed-strings", "glob", "regex", "case-sensitive", "ignore-case", "print0", "quiet", "show-errors", "one-file-system", "prune", "relative-path"],
	longValue: ["extension", "max-depth", "min-depth", "exact-depth", "type", "exclude", "color", "size", "threads", "owner", "changed-within", "changed-before", "max-results"],
};

// One level only: -r would print every file under two directories.
const DIFF: Grammar = {
	short: "qsNuaBbwiEZyt",
	shortValue: "UCxIW",
	long: [
		"brief", "report-identical-files", "new-file", "text", "ignore-case", "ignore-all-space", "ignore-space-change", "ignore-blank-lines",
		"side-by-side", "minimal", "strip-trailing-cr", "ignore-trailing-space", "ignore-tab-expansion", "expand-tabs",
	],
	longOptional: ["unified", "context", "color"],
	longValue: ["exclude", "ignore-matching-lines", "width", "label"],
};

/** The checksum programs print a digest of the files named. Not -c: it reads the names of the files to open from a file. */
const CHECKSUM: Grammar = { short: "btz", long: ["binary", "text", "tag", "zero"] };

/**
 * Commands the table knows, with what each one accepts. "any" is a claim about the program:
 * whatever its arguments, it writes nothing, starts nothing, and opens no file but the ones
 * named as arguments. The guarantee tests run every option of each program against it.
 */
const READONLY: Record<string, Spec> = {
	// Not -L: with -R it lists what the links below a directory lead to. -H follows only the
	// operands, which are checked.
	ls: {
		short: "aAbBcCdfFgGhHiklmnNopqQrRsStuUvxXZ1",
		shortValue: "IwT",
		long: [
			"all", "almost-all", "author", "escape", "ignore-backups", "directory", "group-directories-first", "no-group", "human-readable", "si",
			"dereference-command-line", "dereference-command-line-symlink-to-dir", "inode", "kibibytes", "numeric-uid-gid", "literal",
			"hide-control-chars", "show-control-chars", "quote-name", "reverse", "recursive", "size", "context", "zero", "file-type", "full-time",
		],
		longOptional: ["color", "classify", "hyperlink"],
		longValue: ["block-size", "format", "hide", "ignore", "indicator-style", "quoting-style", "sort", "time", "time-style", "tabsize", "width"],
	},
	pwd: "any",
	cat: "any",
	head: "any",
	tail: "any",
	// Not --files0-from: the files to count would be named in a file, or on its input.
	wc: { short: "clmwL", long: ["bytes", "chars", "lines", "words", "max-line-length"], longEquals: ["total"] },
	nl: "any",
	tac: "any",
	stat: "any",
	// Not --files0-from, nor -X and --exclude-from, which read names from a file. Not -L:
	// it follows the links it meets on the way down, out of the directory it was given.
	du: {
		short: "0abcDhHklmPsSx",
		shortValue: "dBt",
		long: [
			"null", "all", "apparent-size", "bytes", "total", "dereference-args", "human-readable", "inodes", "count-links", "no-dereference",
			"separate-dirs", "si", "summarize", "one-file-system",
		],
		longOptional: ["time"],
		longValue: ["max-depth", "block-size", "threshold", "exclude", "time-style"],
	},
	df: "any",
	basename: "any",
	dirname: "any",
	realpath: "any",
	readlink: "any",
	echo: "any",
	// bash's printf has one option, -v, which assigns to a variable and evaluates its subscript.
	printf: (args) => args.length === 0 || args[0] === "--" || !args[0].startsWith("-"),
	true: "any",
	false: "any",
	id: "any",
	uname: "any",
	which: "any",
	type: "any",
	cut: "any",
	tr: "any",
	column: "any",
	cmp: "any",
	comm: "any",
	md5sum: CHECKSUM,
	sha1sum: CHECKSUM,
	sha256sum: CHECKSUM,
	cksum: { short: "z", shortValue: "al", long: ["tag", "untagged", "base64", "raw", "zero"], longValue: ["algorithm", "length"] },
	seq: "any",
	rev: "any",
	fold: "any",
	whoami: "none",
	hostname: "none",
	// A date operand other than a +FORMAT sets the clock, and -f reads a file.
	date: {
		short: "uR",
		shortValue: "d",
		shortOptional: "I",
		long: ["utc", "universal", "rfc-email"],
		longOptional: ["iso-8601"],
		longValue: ["date", "rfc-3339"],
		operands: (operands) => operands.every((operand) => operand.startsWith("+")),
	},
	// Not -p: it sets the access time of the files back.
	file: {
		short: "biLhkNnrs0",
		long: ["brief", "mime", "mime-type", "mime-encoding", "dereference", "no-dereference", "keep-going", "no-pad", "raw", "special-files", "print0"],
	},
	diff: DIFF,
	sort: {
		short: "bdfgiMhnRrVcCmsuz",
		shortValue: "ktS",
		long: [
			"ignore-leading-blanks", "dictionary-order", "ignore-case", "general-numeric-sort", "ignore-nonprinting", "month-sort", "human-numeric-sort",
			"numeric-sort", "random-sort", "reverse", "version-sort", "merge", "stable", "unique", "zero-terminated", "debug",
		],
		longOptional: ["check"],
		longValue: ["key", "field-separator", "sort", "parallel", "buffer-size", "batch-size"],
	},
	// The second operand of uniq is an output file.
	uniq: {
		short: "cdDiuz",
		shortValue: "fsw",
		long: ["count", "repeated", "ignore-case", "unique", "zero-terminated"],
		longOptional: ["all-repeated", "group"],
		longValue: ["skip-fields", "skip-chars", "check-chars"],
		operands: (operands) => operands.length <= 1,
	},
	grep: GREP,
	egrep: GREP,
	fgrep: GREP,
	rg: RG,
	fd: FD,
	find: (args) => args.every((arg) => !arg.startsWith("-") || isFindWord(arg)),
	git: (args) => {
		const rest = args[0] === "--no-pager" ? args.slice(1) : args;
		return accepts({ subcommands: GIT }, rest);
	},
};

/** The names of the commands the table knows. */
export function readOnlyCommands(): string[] {
	return Object.keys(READONLY);
}

function accepts(spec: Spec, args: readonly string[]): boolean {
	if (spec === "any") return true;
	if (spec === "none") return args.length === 0;
	if (typeof spec === "function") return spec([...args]);
	if ("subcommands" in spec) {
		const next = Object.hasOwn(spec.subcommands, args[0] ?? "") ? spec.subcommands[args[0]] : undefined;
		return next !== undefined && accepts(next, args.slice(1));
	}
	return parse(spec, args) !== undefined;
}

/** Whether a simple command, given as words, is a recognised read-only invocation. */
export function isReadOnlyInvocation(words: readonly string[]): boolean {
	const [name, ...args] = words;
	if (!name || !Object.hasOwn(READONLY, name)) return false;
	// Asking a known program for its version or its help has no other effect.
	if (args.length === 1 && (args[0] === "--version" || args[0] === "--help")) return true;
	return accepts(READONLY[name], args);
}

/**
 * Options of the file commands that edit modes allow inside the workspace. No -t: every target
 * is an operand. No -L or -H for cp: a link is copied as a link, never as what it points to.
 */
const FILE_COMMANDS: Record<string, Grammar> = {
	mkdir: { short: "pv", shortValue: "m", long: ["parents", "verbose"], longValue: ["mode"] },
	touch: { short: "acmh", shortValue: "d", long: ["no-create", "no-dereference"], longValue: ["date", "time"] },
	mv: { short: "fnivuT", long: ["force", "no-clobber", "interactive", "verbose", "no-target-directory"], longOptional: ["update"] },
	cp: {
		short: "rRavpnufiPdxT",
		long: ["recursive", "archive", "verbose", "force", "no-clobber", "interactive", "no-dereference", "parents", "no-target-directory", "one-file-system"],
		longOptional: ["preserve", "reflink", "update"],
		longValue: ["no-preserve", "sparse"],
	},
};

/** Whether a simple command only creates, moves or copies files, with every file named as an operand. */
export function isFileCommand(words: readonly string[]): boolean {
	return fileCommandOperands(words) !== undefined;
}

/** The operands and flags of a recognised file command. */
export function fileCommandOperands(words: readonly string[]): { operands: string[]; flags: ReadonlySet<string> } | undefined {
	const [name, ...args] = words;
	return name !== undefined && Object.hasOwn(FILE_COMMANDS, name) ? parse(FILE_COMMANDS[name], args) : undefined;
}

/** How a listed option takes its value: not at all, required, optional and attached, or only after `=`. */
export type OptionKind = "flag" | "value" | "optional" | "equals";

/**
 * Every option the tables list, with the command it belongs to and how it takes its value.
 * The tests run each of them against the installed program: the tables are claims about
 * programs, and are checked against them rather than trusted.
 */
export function tableOptions(): { command: string[]; option: string; kind: OptionKind }[] {
	const found: { command: string[]; option: string; kind: OptionKind }[] = [];
	const visit = (command: string[], spec: Spec): void => {
		if (typeof spec !== "object") return;
		if ("subcommands" in spec) {
			for (const [name, sub] of Object.entries(spec.subcommands)) visit([...command, name], sub);
			return;
		}
		const add = (kind: OptionKind, options: readonly string[]) => {
			for (const option of options) found.push({ command, option, kind });
		};
		add("flag", [...(spec.short ?? "")].map((letter) => `-${letter}`));
		add("value", [...(spec.shortValue ?? "")].map((letter) => `-${letter}`));
		add("optional", [...(spec.shortOptional ?? "")].map((letter) => `-${letter}`));
		add("flag", (spec.long ?? []).map((name) => `--${name}`));
		add("value", (spec.longValue ?? []).map((name) => `--${name}`));
		add("optional", (spec.longOptional ?? []).map((name) => `--${name}`));
		add("equals", (spec.longEquals ?? []).map((name) => `--${name}`));
	};
	for (const [name, spec] of Object.entries(READONLY)) visit([name], spec);
	for (const [name, spec] of Object.entries(GIT)) visit(["git", name], spec);
	for (const [name, spec] of Object.entries(FILE_COMMANDS)) visit([name], spec);
	return found;
}

/** The options the tables let take their value from the next word. */
export function separateValueOptions(): { command: string[]; option: string }[] {
	return tableOptions().filter((entry) => entry.kind === "value");
}

/**
 * For a command that prints the content of every file under a directory it is given: the
 * operands that must not be directories, or "working directory" when it searches the current
 * one. Undefined for every other command. The output of such a search cannot be filtered, so
 * it is not something to run unasked where deny rules hide files.
 */
export function directorySearch(words: readonly string[], piped: boolean): string[] | "working directory" | undefined {
	const [name, ...args] = words;
	if (name === "diff") return parse(DIFF, args)?.operands;
	if (name !== "rg") return undefined;
	const parsed = parse(RG, args);
	// --files lists names and prints no content.
	if (!parsed || parsed.flags.has("--files")) return undefined;
	const paths = parsed.flags.has("-e") || parsed.flags.has("--regexp") ? parsed.operands : parsed.operands.slice(1);
	if (paths.length > 0) return paths;
	// Fed by a pipe, rg searches its input; otherwise the current directory.
	return piped ? undefined : "working directory";
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
const RESERVED = new Set(["!", "if", "then", "elif", "else", "do", "while", "until", "{"]);
/** Builtins that declare variables: bash reads a `NAME=value` given to one as an assignment. */
const DECLARES = new Set(["export", "declare", "typeset", "local", "readonly"]);
/** Programs that read a command line as a script. */
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "mksh", "ash", "fish", "csh", "tcsh"]);
/** Programs that run the command given in their arguments. */
const WRAPPERS = new Set([
	...SHELLS,
	"command", "builtin", "exec", "eval", "trap", "time", "coproc", "nohup", "env", "nice", "ionice", "timeout", "stdbuf", "setsid", "sudo", "doas", "xargs",
	"watch", "flock", "script", "npx", "bunx", "pnpx", "uvx", "node", "bun", "deno", "taskset", "chrt", "prlimit", "unshare",
	"strace", "ltrace", "numactl", "systemd-run", "chroot", "fakeroot", "su", "runuser", "sg", "unbuffer", "parallel", "firejail", "bwrap",
]);
/** A rule names a command by its first words; a form keeps no more than this many. */
const FORM_WORDS = 16;
/** A word holds a command line when bash, reading it as one, would end a word inside it. */
const HOLDS_A_COMMAND_LINE = WORD_END;

const GIT_GLOBAL_VALUE_OPTIONS = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env", "--super-prefix", "--attr-source"];
/** How deep a command line inside a command line is read. Deeper, what it runs is unknown. */
const MAX_DEPTH = 6;

/** Index of the first word after the options git takes before its subcommand. */
function afterGitGlobals(words: readonly string[], start: number): number {
	let index = start;
	while (index < words.length && words[index].startsWith("-")) index += GIT_GLOBAL_VALUE_OPTIONS.includes(words[index]) ? 2 : 1;
	return index;
}

/**
 * The command that starts at `index`: its program reduced to a name, git without its global
 * options, and git's own `git-<subcommand>` programs as `git <subcommand>`. A word that holds
 * a blank is not a path to a program and is kept whole.
 */
function formAt(words: readonly string[], index: number): string[] {
	const head = words[index];
	const name = /[ \t\n]/.test(head) ? head : head.slice(head.lastIndexOf("/") + 1);
	const dashed = /^git-([a-z][a-z0-9-]*)$/.exec(name);
	if (dashed) return ["git", dashed[1], ...words.slice(index + 1, index + FORM_WORDS)];
	if (name !== "git") return [name, ...words.slice(index + 1, index + FORM_WORDS)];
	const subcommand = afterGitGlobals(words, index + 1);
	return ["git", ...words.slice(subcommand, subcommand + FORM_WORDS)];
}

/**
 * The commands a segment runs, as far as they can be told: the command itself, with the
 * assignments and reserved words in front of it dropped, and behind a wrapper every word that
 * may start the command it runs (the wrapper's own options are not modelled). An argument that
 * holds a whole command line, as for `sh -c`, is read too.
 */
export function commandForms(words: readonly string[], depth = 0): string[][] {
	let start = 0;
	while (start < words.length && (ASSIGNMENT.test(words[start]) || RESERVED.has(words[start]))) start++;
	if (start >= words.length) return [];
	const forms = [formAt(words, start)];
	if (!WRAPPERS.has(forms[0][0])) return forms;
	for (let index = start + 1; index < words.length; index++) {
		if (ASSIGNMENT.test(words[index])) continue;
		forms.push(formAt(words, index));
		if (depth < MAX_DEPTH && HOLDS_A_COMMAND_LINE.test(words[index])) {
			for (const nested of analyzeBash(words[index]).segments) forms.push(...commandForms(nested, depth + 1));
		}
	}
	return forms;
}

/** Stands for a git subcommand that cannot be known: an alias whose value is not on the line. */
export const UNKNOWN_GIT_SUBCOMMAND = "\u0000";
/** Stands for a command that cannot be known: one nested deeper than this reads. */
export const UNKNOWN_COMMAND = "\u0001";

/** The parts of a word that bash would expand into several: `{git,push}` gives `git` and `push`. */
function braceParts(word: string): string[] | undefined {
	return /\{[^{}]*,[^{}]*\}/.test(word) ? word.split(/[{},]/).filter(Boolean) : undefined;
}

/**
 * Every word sequence of a segment that could be a command it runs: an over-approximation for
 * ask and deny rules, which must not be dodged by what is put in front of a command. Each word
 * may start one; git's subcommand may follow any number of options; an alias defined on the
 * line stands for its value; a word that holds a command line is read as one, and so are the
 * parts of a brace expansion.
 */
export function possibleCommands(words: readonly string[], depth = 0): string[][] {
	if (depth > MAX_DEPTH) return [[UNKNOWN_COMMAND]];
	const found: string[][] = [];
	const nestedLine = (text: string) => {
		for (const nested of analyzeBash(text).segments) found.push(...possibleCommands(nested, depth + 1));
	};
	for (let index = 0; index < words.length; index++) {
		if (ASSIGNMENT.test(words[index])) {
			// `GIT_SSH_COMMAND=…`, `PAGER=…`, `EDITOR=…`: a variable may hold a command the program runs.
			nestedLine(words[index].slice(words[index].indexOf("=") + 1).replace(/^!/, ""));
			continue;
		}
		const form = formAt(words, index);
		found.push(form);
		// What an editor or another program that reads commands takes for "run this": `:!command`, `!command`.
		const bare = words[index].replace(/^[:!|]+/, "");
		if (bare !== "" && bare !== words[index]) found.push(formAt([...words.slice(0, index), bare, ...words.slice(index + 1)], index));
		if (form[0] === "git" && !/^git-/.test(words[index].slice(words[index].lastIndexOf("/") + 1))) {
			// The subcommand follows git's options, and an option this does not know may take the
			// next word as its value: every word is a candidate up to the first that is neither
			// an option nor the word right after one, which is the subcommand for certain.
			let afterOption = false;
			for (let later = index + 1; later < words.length; later++) {
				const word = words[later];
				const option = word.startsWith("-");
				found.push(["git", ...words.slice(later, later + FORM_WORDS)]);
				// `-c alias.p=push` names what `p` runs; `--config-env alias.p=VAR` takes it from the environment.
				const fromEnvironment = word.startsWith("--config-env") || words[later - 1] === "--config-env";
				const alias = fromEnvironment ? null : /^(?:-c)?alias\.[^=]+=(.*)$/s.exec(word);
				// An alias that starts with `!` is a shell command line, not a git subcommand.
				if (alias?.[1].startsWith("!")) nestedLine(alias[1].slice(1));
				else if (alias) found.push(["git", ...alias[1].split(/\s+/).filter(Boolean)]);
				else if (/alias\./.test(word)) found.push(["git", UNKNOWN_GIT_SUBCOMMAND]);
				// Configuration that is not on the line (an included file, the environment, another
				// directory of git's own programs) may define any alias and name any program.
				if (fromEnvironment || /^(?:-c)?include(?:if)?\./i.test(word) || word.startsWith("--exec-path=")) found.push([UNKNOWN_COMMAND]);
				// Any other setting may name a program git runs: a pager, an editor, a transport.
				const setting = alias || fromEnvironment ? null : /^(?:-c)?[A-Za-z][\w.-]*=(.+)$/s.exec(word);
				if (setting && (word.startsWith("-c") || words[later - 1] === "-c")) nestedLine(setting[1]);
				if (!option && !afterOption) break;
				afterOption = option;
			}
		}
		if (HOLDS_A_COMMAND_LINE.test(words[index])) nestedLine(words[index]);
		const parts = braceParts(words[index]);
		if (parts) found.push(...possibleCommands(parts, depth + 1));
	}
	return found;
}

/** Programs that take the rest of their command from their input. */
const READS_ARGUMENTS = new Set(["xargs", "parallel"]);

/**
 * Commands of a segment whose last arguments are not on the line: behind `xargs`, what follows
 * each of these word sequences comes from the input.
 */
export function openEndedCommands(words: readonly string[]): string[][] {
	const reader = words.findIndex((word) => READS_ARGUMENTS.has(word.slice(word.lastIndexOf("/") + 1)));
	if (reader === -1) return [];
	const found: string[][] = [];
	for (let index = reader + 1; index < words.length; index++) found.push(formAt(words, index));
	return found;
}

/** Whether a program, by its name, takes its input for data: a table command, a file command, or tee. */
export function neverRunsItsInput(name: string): boolean {
	return Object.hasOwn(READONLY, name) || Object.hasOwn(FILE_COMMANDS, name) || name === "tee";
}

/**
 * Whether a simple command runs nothing but itself: a recognised read-only invocation or
 * file command. Its arguments are then data. The name alone does not say so: `find -exec`
 * and a git alias run programs.
 */
export function runsNothingElse(words: readonly string[]): boolean {
	return isReadOnlyInvocation(words) || isFileCommand(words);
}

/**
 * The command lines a here-document or a here-string holds, by how sure it is that they run.
 * With a shell anywhere on the line (as a command, behind a wrapper, in an alias, after
 * `-exec`), they are a script it runs. When every program of the line takes its input for
 * data, they are text: a commit message, a file written through `cat`. Anything else may run
 * them.
 */
export function scriptSegments(analysis: BashAnalysis): { certain: string[][]; possible: string[][] } {
	const bodies = analysis.embedded.flatMap((body) => analyzeBash(body).segments);
	if (bodies.length === 0) return { certain: [], possible: [] };
	if (feedsAShell(analysis)) return { certain: bodies, possible: [] };
	const text = analysis.segments.every((words) => commandForms(words).length === 0 || takesItsInputForData(words));
	if (text) return { certain: [], possible: [] };
	// git hands what it is fed to an editor, and an editor runs whatever the keys it is fed make:
	// text typed, then run, holds no line that reads as a command.
	const editor = analysis.segments.some((words) => !takesItsInputForData(words) && possibleCommands(words).some((form) => form[0] === "git"));
	return { certain: [], possible: editor ? [...bodies, [UNKNOWN_COMMAND]] : bodies };
}

/** Whether a shell, or the builtin that reads a file as one does, stands among the commands a line may run: what the line feeds it is then a script. */
function feedsAShell(analysis: BashAnalysis): boolean {
	return analysis.segments.some((words) => possibleCommands(words).some((form) => SHELLS.has(form[0])) || commandForms(words).some((form) => form[0] === "source" || form[0] === "."));
}

/**
 * What is given a script among its own words: a shell, the builtin that runs its arguments
 * as a line, and the programs that hand the command line they are given to a shell.
 */
const RUNS_ITS_WORDS = new Set([...SHELLS, "eval", "trap", "watch", "su", "runuser", "sg", "script", "flock", "parallel"]);
/** The option by which env is given a whole command line in one word. */
const SPLITS_A_STRING = /^(?:-[A-Za-z]*S|--split-string(?:=|$))/;
/** An alias of git that starts with `!`: a line git hands a shell. */
const SHELL_ALIAS = /^(?:-c)?alias\.[^=]+=!(.*)$/s;

/**
 * The command lines a line hands a shell for certain, as text: where a shell or `eval` is a
 * word of a segment, each word that holds a command line; an alias of git that starts with
 * `!`; and what the line feeds a shell. What a program that is no shell is given stays text:
 * a message, a pattern to search for.
 */
export function scriptsHandedToAShell(analysis: BashAnalysis): string[] {
	const scripts: string[] = [];
	for (const words of analysis.segments) {
		if (runsNothingElse(words)) continue;
		const given = words.filter((word) => !ASSIGNMENT.test(word));
		// A word that holds a command line is a script whatever it starts with: `FOO=1 cat file` is one.
		const lines = words.filter((word) => HOLDS_A_COMMAND_LINE.test(word));
		if (given.some((word) => RUNS_ITS_WORDS.has(word.slice(word.lastIndexOf("/") + 1)))) scripts.push(...lines);
		if (given.some(isGitWord)) scripts.push(...given.flatMap((word) => SHELL_ALIAS.exec(word)?.[1] ?? []));
		if (given.some((word) => word === "env" || word.endsWith("/env")) && given.some((word) => SPLITS_A_STRING.test(word))) scripts.push(...lines.map((word) => word.replace(/^--split-string=/, "")));
	}
	if (feedsAShell(analysis)) scripts.push(...analysis.embedded);
	return scripts;
}

const isGitWord = (word: string): boolean => word === "git" || word.endsWith("/git");

/**
 * A line with the scripts it hands a shell, as if their commands were written on it: what
 * they name, where they go and what they move are the line's own. Deeper than a command line
 * inside a command line is read, the scripts are said to be unread.
 */
export function withItsScripts(analysis: BashAnalysis, depth = 0): BashAnalysis {
	const texts = scriptsHandedToAShell(analysis);
	if (texts.length === 0) return analysis;
	if (depth >= MAX_DEPTH) return { ...analysis, unreadScripts: true };
	const all = [analysis, ...texts.map((text) => withItsScripts(analyzeBash(text), depth + 1))];
	return {
		segments: all.flatMap((one) => one.segments),
		piped: all.flatMap((one) => one.piped),
		conditions: all.flatMap((one) => one.conditions),
		opaque: [...new Set(all.flatMap((one) => one.opaque))],
		redirections: all.flatMap((one) => one.redirections),
		inputs: all.flatMap((one) => one.inputs),
		embedded: all.flatMap((one) => one.embedded),
		globWords: all.flatMap((one) => one.globWords),
		tildeWords: all.flatMap((one) => one.tildeWords),
		braceWords: all.flatMap((one) => one.braceWords),
		unlistedBraces: all.some((one) => one.unlistedBraces),
		unreadScripts: all.some((one) => one.unreadScripts === true),
	};
}

/** Subcommands of git that read what they are fed as a patch or an object, and run none of it. */
const GIT_READS_DATA = new Set(["hash-object", "stripspace", "interpret-trailers", "patch-id", "apply", "am"]);

/** The words under which a subcommand of git that writes a message takes what it is fed for that message. */
interface MessageGrammar {
	/** Letters that give the message: the rest of the word, or the next word, is their value. */
	message: string;
	/** Long options that give the message, by `=` or by the next word. */
	messageLong: readonly string[];
	/** Long options without a value under which no editor is opened although no message is given. */
	noEditor: readonly string[];
	/** Letters and long options without a value that neither open an editor nor read the input. */
	flags: string;
	long: readonly string[];
	/** Long options with a value, by `=` or by the next word, that do neither. */
	valued: readonly string[];
	/** What the first operand must be, where the subcommand has actions of its own. */
	actions?: readonly string[];
}

/**
 * Subcommands that write a message. Without one on the line they open an editor, which reads
 * what the line feeds it; so do `--edit` however it is spelled, a session that picks hunks,
 * `git tag --no-edit` without a message. The grammar is of the words known to do neither:
 * any other word leaves an editor possible.
 */
const GIT_WRITES_A_MESSAGE: Readonly<Record<string, MessageGrammar>> = {
	commit: {
		message: "mFC",
		messageLong: ["message", "file", "reuse-message"],
		noEditor: ["no-edit"],
		flags: "aqsvn",
		long: ["all", "quiet", "signoff", "no-signoff", "verbose", "no-verify", "allow-empty", "allow-empty-message", "amend", "no-gpg-sign"],
		valued: ["author", "date", "cleanup"],
	},
	tag: { message: "mF", messageLong: ["message", "file"], noEditor: [], flags: "asf", long: ["annotate", "sign", "no-sign", "force"], valued: ["cleanup"] },
	notes: { message: "mFC", messageLong: ["message", "file", "reuse-message"], noEditor: [], flags: "f", long: ["force", "allow-empty"], valued: [], actions: ["add", "append"] },
};

/** Whether every word given to such a subcommand is of its grammar, and one of them says where the message comes from or that none is edited. */
function givesItsMessage(grammar: MessageGrammar, args: readonly string[]): boolean {
	let given = false;
	let operands = 0;
	for (let index = 0; index < args.length; index++) {
		const word = args[index];
		if (word === "--") break;
		if (word === "-") return false;
		if (!word.startsWith("-")) {
			if (operands++ === 0 && grammar.actions !== undefined && !grammar.actions.includes(word)) return false;
			continue;
		}
		if (word.startsWith("--")) {
			const equals = word.indexOf("=");
			const name = word.slice(2, equals === -1 ? undefined : equals);
			const valued = grammar.messageLong.includes(name) || grammar.valued.includes(name);
			if (!valued && (equals !== -1 || !(grammar.long.includes(name) || grammar.noEditor.includes(name)))) return false;
			if (grammar.messageLong.includes(name) || grammar.noEditor.includes(name)) given = true;
			if (valued && equals === -1) index++;
			continue;
		}
		for (let at = 1; at < word.length; at++) {
			if (grammar.message.includes(word[at])) {
				given = true;
				if (at === word.length - 1) index++;
				break;
			}
			if (!grammar.flags.includes(word[at])) return false;
		}
	}
	return given && (grammar.actions === undefined || operands > 0);
}

/**
 * Whether a command is known to take what it is fed for data: a recognised read-only
 * invocation or file command, `tee`, and git writing a commit, a tag or a note. The name of
 * the program does not say so: `find -exec` and a git alias start other programs, which may
 * be an interpreter. Any other command may run what it is fed.
 */
function takesItsInputForData(words: readonly string[]): boolean {
	if (runsNothingElse(words) || words[0] === "tee") return true;
	if (words[0] !== "git") return false;
	const at = words[1] === "--no-pager" ? 2 : 1;
	const subcommand = words[at] ?? "";
	if (Object.hasOwn(GIT_WRITES_A_MESSAGE, subcommand)) return givesItsMessage(GIT_WRITES_A_MESSAGE[subcommand], words.slice(at + 1));
	return GIT_READS_DATA.has(subcommand);
}

/**
 * Whether a line tells git through its environment where to find its configuration or its
 * own programs: what git runs may then come from a place that is not on the line.
 */
export function configuresGitByEnvironment(segments: readonly (readonly string[])[]): boolean {
	return segments.some((words) => words.some((word) => /^GIT_(?:CONFIG[A-Z0-9_]*|EXEC_PATH)=/.test(word)));
}

/** Commands whose arguments are text, never files to open. */
const TEXT_ONLY_COMMANDS = new Set(["echo", "printf", "seq", "true", "false", "basename", "dirname", "whoami", "id", "uname", "hostname", "which", "type", "pwd"]);

/** Commands whose first operand is a pattern unless a flag supplies it. */
const PATTERN_FIRST: Record<string, { grammar: Grammar; patternFlags: readonly string[] }> = {
	grep: { grammar: GREP, patternFlags: ["-e", "--regexp"] },
	egrep: { grammar: GREP, patternFlags: ["-e", "--regexp"] },
	fgrep: { grammar: GREP, patternFlags: ["-e", "--regexp"] },
	rg: { grammar: RG, patternFlags: ["-e", "--regexp", "--files"] },
	fd: { grammar: FD, patternFlags: [] },
};

/** What follows the last colon of `REV:path`, `:0:path` or a `-L start,end:path` range. */
const afterColon = (text: string): string[] => (text.includes(":") ? [text.slice(text.lastIndexOf(":") + 1)] : []);

/**
 * The files an invocation names, for a command whose grammar is known: its operands, minus the
 * one that is a search pattern. Undefined when the command or this use of it is not known.
 */
function knownFiles(name: string, args: readonly string[]): string[] | undefined {
	const search = Object.hasOwn(PATTERN_FIRST, name) ? PATTERN_FIRST[name] : undefined;
	if (search) {
		const parsed = parse(search.grammar, args);
		if (parsed) return search.patternFlags.some((flag) => parsed.flags.has(flag)) ? parsed.operands : parsed.operands.slice(1);
		// Options the grammar does not know: the pattern is the first operand, unless anything on
		// the line could supply it another way, in which case every operand is taken for a file.
		const supplied = args.some((arg) => /^-[A-Za-z]*[ef]/.test(arg) || arg.startsWith("--regexp") || arg.startsWith("--file") || arg === "--");
		const files = possibleFiles(args);
		const pattern = supplied ? undefined : args.find((arg) => !arg.startsWith("-") || arg === "-");
		if (pattern !== undefined) files.splice(files.indexOf(pattern), 1);
		return files;
	}
	if (name === "find") {
		if (!args.every((arg) => !arg.startsWith("-") || isFindWord(arg))) return undefined;
		// After the link options, the starting points come first; in the expression only a few
		// tests take a file.
		let first = 0;
		while (["-H", "-P"].includes(args[first])) first++;
		let expression = first;
		while (expression < args.length && !(args[expression].startsWith("-") || args[expression] === "(" || args[expression] === "!")) expression++;
		const files = args.slice(first, expression);
		for (let index = expression; index < args.length - 1; index++) {
			if (FIND_FILE_TESTS.test(args[index])) files.push(args[index + 1]);
		}
		return files;
	}
	if (name === "git") {
		const rest = args[0] === "--no-pager" ? args.slice(1) : args;
		const spec = Object.hasOwn(GIT, rest[0] ?? "") ? GIT[rest[0]] : undefined;
		if (typeof spec !== "object" || "subcommands" in spec) return undefined;
		const parsed = parse(spec, rest.slice(1));
		if (!parsed) return undefined;
		// `git grep PATTERN` searches for its first operand; every other operand may be a path.
		const operands = rest[0] === "grep" && !parsed.flags.has("-e") ? parsed.operands.slice(1) : parsed.operands;
		const ranges = parsed.values.filter(([flag]) => flag === "-L").map(([, value]) => value);
		return [...operands, ...[...operands, ...ranges].flatMap(afterColon)];
	}
	const spec = Object.hasOwn(READONLY, name) ? READONLY[name] : undefined;
	if (typeof spec !== "object" || "subcommands" in spec) return undefined;
	return parse(spec, args)?.operands;
}

/** The tests of `[[ … ]]` that take a file, and the ones that compare two. */
const TESTS_A_FILE = /^-[abcdefghkprsuwxGLNOS]$/;
const COMPARES_TWO_FILES = new Set(["-nt", "-ot", "-ef"]);

/**
 * The files a segment inside `[[ … ]]` names: what a test of a file is given. Every other
 * word is a text bash compares, a pattern included: no file is opened for it.
 */
export function conditionFiles(words: readonly string[]): string[] {
	const files: string[] = [];
	words.forEach((word, index) => {
		if (TESTS_A_FILE.test(word)) files.push(words[index + 1] ?? "");
		if (COMPARES_TWO_FILES.has(word)) files.push(words[index - 1] ?? "", words[index + 1] ?? "");
	});
	return files.filter((file) => file !== "" && file !== "]]" && file !== "[[");
}

/**
 * Whether a line gives a name a program to run that its words do not show: bash's table of
 * commands written into (`hash -p`, `BASH_CMDS`), or an alias defined where bash expands
 * aliases (the option of that name, or the mode of the standard). A rule on a command names
 * a program by a word of the line: such a line may run any.
 */
export function bindsNamesToPrograms(analysis: BashAnalysis): boolean {
	const words = analysis.segments.flat();
	const commands = analysis.segments.flatMap((segment) => commandForms(segment));
	if (commands.some((form) => form[0] === "hash" && form.slice(1).some((word) => /^-[A-Za-z]*p/.test(word)))) return true;
	if (words.some((word) => /^BASH_CMDS(?:\[|\+?=)/.test(word))) return true;
	const defines = commands.some((form) => form[0] === "alias" && form.slice(1).some((word) => word.includes("="))) || words.some((word) => /^BASH_ALIASES(?:\[|\+?=)/.test(word));
	const expands =
		process.env.POSIXLY_CORRECT !== undefined ||
		/expand_aliases|posix/.test(`${process.env.BASHOPTS ?? ""}:${process.env.SHELLOPTS ?? ""}`) ||
		words.some((word) => word === "expand_aliases" || word === "posix" || word === "--posix" || /^(?:POSIXLY_CORRECT|BASHOPTS|SHELLOPTS)\+?=/.test(word));
	return defines && expands;
}

/** Every argument that could name a file when nothing is known about the command. */
function possibleFiles(args: readonly string[]): string[] {
	const files: string[] = [];
	for (const arg of args) {
		if (!arg.startsWith("-") || arg === "-") {
			files.push(arg);
			// `if=file`: an operand written as a name and a value, which bash expands a tilde in as it does for an assignment.
			if (ASSIGNMENT.test(arg)) files.push(arg.slice(arg.indexOf("=") + 1));
			continue;
		}
		const equals = arg.indexOf("=");
		if (equals !== -1) files.push(arg.slice(equals + 1));
		// `-t/dir`, `-f.env`, `-fserver.pem`: a short option with its value attached.
		else if (!arg.startsWith("--") && arg.length > 2) files.push(arg.slice(2));
	}
	return files;
}

/**
 * Arguments of a simple command that may name a filesystem location. For a command whose
 * grammar is known, the operands it opens; for any other, every operand, `=` value and
 * attached short-option value, so that a file named in clear text is always checked against
 * the deny rules and the workspace.
 */
export function pathArguments(words: readonly string[]): string[] {
	// What stands in front of a command as NAME=value goes to the program in its environment,
	// and a program opens the file such a value names (`BASH_ENV=file bash`), each part
	// between colons. An assignment by itself sets a variable that a later command of the line
	// is handed once it is exported (`export`, `set -a`): its value is a file of the line too.
	const values = (assignments: readonly string[]): string[] => assignments.flatMap((word) => word.slice(word.indexOf("=") + 1).split(":")).filter((value) => value !== "" && value !== "-");
	const command = words.findIndex((word) => !ASSIGNMENT.test(word));
	if (command < 0) return values(words);
	const given = values(words.slice(0, command));
	const [name, ...args] = words.slice(command);
	if (!name || TEXT_ONLY_COMMANDS.has(name)) return given;
	const files = knownFiles(name, args) ?? possibleFiles(args);
	return [...given, ...files.filter((candidate) => candidate !== "" && candidate !== "-")];
}
