import type { Opaque } from "./opaque-reason.ts";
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
import { CARRIER_PROGRAM, carrierCommand } from "../shared/carrier.ts";
import { BASH_BUILTINS, BASH_RESERVED_WORDS } from "./search-path.ts";

export interface BashAnalysis {
	/**
	 * Simple commands, each as the words bash makes of it: quotes removed, a brace expansion
	 * that can be listed replaced by the words it gives. The commands inside a substitution
	 * come before the command they stand in.
	 */
	segments: string[][];
	/** For each segment, whether its standard input is the output of the command before it. */
	piped: boolean[];
	/** For each segment, whether it stands inside `[[ … ]]`: bash expands no pattern there and runs none of its words. */
	conditions: boolean[];
	/**
	 * For each segment, the segments that stand inside a substitution among its words or the
	 * targets of its redirections (`$(…)`, backquotes, `<(…)`): what they print is a word or an
	 * input of the segment.
	 */
	substituted: number[][];
	/**
	 * The segments that stand inside `<(…)` and `>(…)`: bash hands the line a file for each, which
	 * any command of the line may be fed, by a redirection of a group, of a loop, of the shell itself.
	 */
	processes: number[];
	/** Shell constructs that prevent static reasoning; empty for a plain command. */
	opaque: Opaque[];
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
	/**
	 * The words of each array literal (`name=(a b)`): values bash stores, once it has expanded
	 * the patterns among them. None is a command the line runs; each may name a file.
	 */
	arrays: string[][];
	/**
	 * bash may read the line otherwise than this does, or refuses it: a `[[` is still open where
	 * its command ends; the line nests deeper, or has bash look further ahead, than this follows.
	 */
	uncertain: boolean;
	/** When each segment may run among the others: see `Order`. Every reader of the order of a line asks `behindOneOf`. */
	order: Order;
	/** The line defines a function: a command of the line may be that function, whatever program goes by its name. */
	definesFunction: boolean;
	/** The line hands a shell a script, nested deeper than this reads: what that script names is not known. */
	unreadScripts?: boolean;
	/**
	 * For each segment, whether it is a command of a text some program may run and no shell is
	 * handed for certain: the value of a variable such a program reads, a setting git is given.
	 * Not set for a line read without its scripts: every segment is then a command of the line.
	 */
	mayNotRun?: boolean[];
}

/**
 * When each segment of a line may run among the others. The segments stand in the order bash
 * starts them in where each runs once: the commands inside a substitution before the command
 * they stand in, the ones in the body of a here-document before the command it feeds. A
 * segment `other` may start before the segment `index` has ended when `other < until[index]`,
 * or when `other >= beside[index]`.
 *
 * A command that runs once, where it is written, has its own place for `until`: what is
 * written before it may run before it, and nothing else. The commands of a body that runs
 * again run until the place behind the last of them: each is behind every one of them, itself
 * included. A loop is such a body, and so is a program that runs the command it is given more
 * than once. The body of a function runs where it is called, which no word of the line needs
 * to show: until the line ends. A job (`&`, a coprocess, a process substitution, a program that
 * returns before the command it started has ended) has for `beside` the place behind its last
 * segment: every segment from there on may start before it has ended. Any other segment has none.
 */
export interface Order {
	until: number[];
	beside: number[];
}

/** Where bash ends a word. Only these: a no-break space or a carriage return is part of the word. */
const WORD_END = /[ \t\n;|&<>()]/;
const REDIRECTION = /^(?:&>>|&>|<<<|<<-|<<|<>|<&|>>|>&|>\||<|>)/;
/** Characters bash builds its operators from. */
const OPERATOR_CHARACTER = /[|&<>;()]/;

/** The largest number bash takes for a file descriptor: more digits than that are an argument like any other. */
const LARGEST_DESCRIPTOR = 2147483647;
/**
 * Stands in the shape of a word for each part of it that is written in quotes, behind a
 * backslash or as a substitution: a character no word holds outside quotes.
 */
const QUOTED = "'";
/** A parameter that names an element of an array, from the `${` that opens it: `${name[`, `${!name[`, `${#name[`. Held to one place of a word by `lastIndex`. */
const ELEMENT_OF_A_PARAMETER = /\$\{[!#]?[A-Za-z_][A-Za-z0-9_]*\[/y;
/** The name of a variable, behind the brace that opens the word a redirection is given it by. */
const VARIABLE_NAME = /^\{[A-Za-z_][A-Za-z0-9_]*/;

/**
 * Whether a word glued in front of `<` or `>` is the variable bash assigns the number of a
 * descriptor it opens: `{name}` or `{name[subscript]}`, read off the shape of the word as bash
 * reads it off the word as written. The braces, the name and the brackets around the subscript
 * are written without a quote. The subscript holds anything but nothing, quotes of each kind
 * and substitutions included: the bracket that closes it, counted among the ones written
 * without a quote, stands right in front of the brace.
 */
function variableIn(shape: string): boolean {
	const name = VARIABLE_NAME.exec(shape)?.[0].length;
	if (name === undefined || !shape.endsWith("}")) return false;
	if (name === shape.length - 1) return true;
	if (shape[name] !== "[") return false;
	let depth = 0;
	for (let at = name; at < shape.length - 1; at++) {
		if (shape[at] === "[") depth++;
		else if (shape[at] === "]" && --depth === 0) return at === shape.length - 2 && at > name + 1;
	}
	return false;
}

/**
 * What a word glued in front of a redirection operator is to bash, when it is not an argument:
 * the number of the descriptor the redirection applies to, written without a quote, or the
 * variable that is to receive one. In both cases the program is not passed the word. `shape`
 * is the word with `QUOTED` in the place of each part that is not written plainly.
 */
function descriptorIn(shape: string): "number" | "variable" | undefined {
	if (variableIn(shape)) return "variable";
	if (!/^[0-9]+$/.test(shape)) return undefined;
	const digits = shape.replace(/^0+(?=[0-9])/, "");
	return digits.length <= 10 && Number(digits) <= LARGEST_DESCRIPTOR ? "number" : undefined;
}

/** The last item of a list; none for an empty one, which is asked for no item at a place before its first. */
const last = <Item>(list: readonly Item[]): Item | undefined => (list.length > 0 ? list[list.length - 1] : undefined);

/** Split a command line into simple commands and flag constructs that hide its effect. */
export function analyzeBash(command: string): BashAnalysis {
	return analyze(command, false, 0);
}

/**
 * An arithmetic expression that runs nothing and hides no parenthesis: names, numbers,
 * operators and parameters. No quote, no backslash, no backquote and no `$(`, which bash reads
 * otherwise; no `#` behind a blank, where a comment may start. The statements of an
 * arithmetic `for` are parted by `;`.
 */
const ARITHMETIC = /^(?:[A-Za-z0-9_ \t+\-*/%<>=!&|^~?:,.()[\]{}@]|\$(?!\()|(?<=[^ \t])#)*$/;
const ARITHMETIC_STATEMENTS = /^(?:[A-Za-z0-9_ \t+\-*/%<>=!&|^~?:,.()[\]{}@;]|\$(?!\()|(?<=[^ \t])#)*$/;

/** A quote the line is in: single, double, `$'…'`, single quotes that only pair up inside a parameter bash expands as text, the text of a here-document. */
type Quote = "'" | '"' | "$'" | "pair" | "text" | undefined;

/** What a `case` of the line is reading: its subject, the `in` behind it, the patterns of a branch, the commands of one. */
interface Case {
	stage: "subject" | "in" | "patterns" | "body";
}

/**
 * What the characters behind a backslash stand for in `$'…'`, as bytes, with how many
 * characters they are. No bytes at all for a NUL: bash ends the string there.
 */
function ansiEscape(text: string, at: number): { bytes: number[] | undefined; length: number } {
	const char = text[at + 1];
	const simple: Record<string, number> = { a: 7, b: 8, e: 27, E: 27, f: 12, n: 10, r: 13, t: 9, v: 11, "\\": 92, "'": 39, '"': 34, "?": 63 };
	if (Object.hasOwn(simple, char)) return { bytes: [simple[char]], length: 2 };
	const coded = (value: number, length: number): { bytes: number[] | undefined; length: number } => ({ bytes: value === 0 ? undefined : [value], length });
	const digits = (pattern: RegExp, from: number): string => pattern.exec(text.slice(from, from + 8))?.[0] ?? "";
	if (/[0-7]/.test(char)) {
		const octal = digits(/^[0-7]{1,3}/, at + 1);
		return coded(Number.parseInt(octal, 8) & 255, 1 + octal.length);
	}
	if (char === "x") {
		const braced = /^\{([0-9A-Fa-f]+)\}/.exec(text.slice(at + 2, at + 20));
		if (braced) return coded(Number.parseInt(braced[1], 16) & 255, 2 + braced[0].length);
		const hex = digits(/^[0-9A-Fa-f]{1,2}/, at + 2);
		if (hex !== "") return coded(Number.parseInt(hex, 16), 2 + hex.length);
	}
	if (char === "u" || char === "U") {
		const hex = digits(char === "u" ? /^[0-9A-Fa-f]{1,4}/ : /^[0-9A-Fa-f]{1,8}/, at + 2);
		const code = hex === "" ? -1 : Number.parseInt(hex, 16);
		if (code === 0) return { bytes: undefined, length: 2 + hex.length };
		if (code > 0 && code <= 0x10ffff) return { bytes: [...Buffer.from(String.fromCodePoint(code), "utf8")], length: 2 + hex.length };
	}
	if (char === "c" && text[at + 2] !== undefined) return coded(text.charCodeAt(at + 2) & 31, 3);
	// Any other character keeps its backslash.
	return { bytes: [92, ...Buffer.from(char, "utf8")], length: 2 };
}

/** Segments one after the other: its first, and the place behind its last. */
type Run = [first: number, behind: number];

/**
 * A compound command open where a line is read: its first segment, the first segment of the
 * list it stands in, and for a loop the first segment of what it runs again, which for `for`
 * and `select` (`header`) starts at `do`. It may be the command of a `coproc` (`job`: the
 * first segment of that job) or the body of a function.
 */
interface Compound {
	kind: "loop" | "if" | "case" | "brace";
	start: number;
	list: number;
	header: boolean;
	again?: number;
	job: number | undefined;
	body: boolean;
}

/** The segments of a list of commands as bash starts them, and when each may run among the others. */
type Placed = Pick<BashAnalysis, "segments" | "piped" | "conditions" | "substituted" | "processes" | "order">;

/**
 * Commands of a line that run where bash performs a redirection, not where they are written:
 * the ones inside the body of a here-document bash expands, and the ones inside the target of
 * a redirection or inside a here-string (a substitution, a process substitution). bash
 * performs the redirections of a command in the order they are written in: the ones of a
 * simple command behind the expansion of its words and of the assignments in front of it,
 * right before it runs the command; the ones of a compound command, and of a condition
 * between `[[` and `]]`, before it runs or expands anything of it. `before` is the segment the
 * commands run in front of. Of two blocks in front of one segment, the one with the lower rank
 * runs first: the one of a command that stands around the other, then the one written first.
 * `inner` is the segment of the line whose own substitutions the commands stand in.
 */
interface Block {
	inside: Placed;
	before: number;
	rank: number;
	inner?: number;
}

/**
 * The analysis of a line, or of the body of a here-document whose delimiter is not quoted
 * (`document`): there bash expands the text, and only a substitution in it is a command.
 */
function analyze(command: string, document: boolean, depth: number): BashAnalysis {
	const segments: string[][] = [];
	const piped: boolean[] = [];
	const conditions: boolean[] = [];
	const substituted: number[][] = [];
	const processes: number[] = [];
	const arrays: string[][] = [];
	let uncertain = false;
	let definesFunction = false;
	/**
	 * How each segment stands among the ones around it, by how many places: how far behind its
	 * own place it may still run, and how far behind it the commands that run beside it start.
	 * See `Order`.
	 */
	const later: number[] = [];
	const aside: number[] = [];
	/** The runs of segments that run again, the ones that are a job, and the bodies of functions. */
	const again: Run[] = [];
	const jobs: Run[] = [];
	const bodies: Run[] = [];
	/** The runs that end with the segment being read. */
	let ending: Run[] = [];
	const blocks: Block[] = [];
	/** The compound commands open where the line is read, the innermost last. */
	let compounds: Compound[] = [];
	/** The first segment of the list of commands being read: what `&` puts in the background starts there. */
	let listStart = 0;
	/** The first segment of the compound command that ended right before the place the line is read at: a redirection there is its own. */
	let closed: number | undefined;
	/** The first segment of the command a `coproc` read in front of it runs as a job. */
	let coproc: number | undefined;
	/** A function is being defined: its name is to come, or its body. */
	let defining: "name" | "body" | undefined;
	/** A here-document was read where bash counts parentheses: its body is read as the commands it holds, where they are written. */
	let unplaced = false;
	/** How many characters were read ahead of the place the line is read at, to find where a `((` ends. */
	let ahead = 0;
	let unreadScripts = false;
	/** Between `[[` and `]]`: the words are text bash compares, or files it tests. */
	let conditional = false;
	/** The first segment read since the `[[` that is open. */
	let conditionFrom = 0;
	let segmentConditional = false;
	/**
	 * Where bash reads a reserved word: at the start of a command, behind a reserved word that
	 * starts no command of its own, behind the option of `time`, behind the name `coproc` or
	 * `function` is given. Never behind an assignment, a redirection or any other word.
	 */
	let reserved = true;
	/** The word before was `time` or its option; `coproc` or `function`, which may be given a name. */
	let timed = false;
	let naming: "coproc" | "function" | undefined;
	/** The segments inside the substitutions of the command being read. */
	let inner: number[] = [];
	/** The `case` statements open where the line is read, the innermost last. */
	let cases: Case[] = [];
	/** While the patterns of a `case` branch are read: where they start among the words of the command, and the marks they got. */
	let label = 0;
	let labelMarks: [list: string[], at: number][] = [];
	const opaque = new Set<Opaque>();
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
	/** How far an unquoted list in braces has been read in the word: 1 behind its `{`, 2 behind a `,` or `..` that follows it, 3 behind the `}` that follows that. bash expands no word that does not get to 3. */
	let wordBraceRead = 0;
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
	/** The word as it is written: its characters outside quotes, and `QUOTED` for each part in quotes, behind a backslash or made by a substitution. */
	let wordShape = "";
	/**
	 * How far the word being read may still be an assignment, worked out as it is written: a
	 * name, then `=`, `+=` or `[`. Asking the whole shape at every substitution a here-document
	 * holds costs the square of its length; a character at a time costs one step.
	 */
	let shapeRead: "start" | "name" | "plus" | "settled" = "start";
	/** The `=`, `+=` or `[` behind the name of the word being read, once the shape of it settles that: see `shapeRead`. */
	let wordAssignment: string | undefined;
	/** The word holds a substitution: what its commands print is a part of it that is not on the line. */
	let wordSubstituted = false;
	/** Last character appended to the word outside quotes, for tilde expansion after `=` or `:`. */
	let previousUnquoted = "";
	let quote: Quote = document ? "text" : undefined;
	/** The bytes of the `$'…'` being read, and whether a NUL ended what bash keeps of it. */
	let ansi: number[] = [];
	let ansiEnded = false;
	let segmentPiped = false;
	/** A redirection operator whose target is the next word. */
	let pending: string | undefined;
	/** Here-documents opened on the current line; their bodies start after its newline. */
	let heredocs: { delimiter: string; stripTabs: boolean; literal: boolean; before: number | undefined; rank: number }[] = [];
	/**
	 * The subscripts of the variables the redirections of the command being read are given
	 * (`{name[subscript]}>file`), each as the word holds it without its quotes: bash works a
	 * number out of each when it performs the redirection, and runs the substitutions it holds.
	 * `closed` is the compound command the redirection stands behind, when it does. Without the
	 * quotes, a substitution a backslash hides from bash outside single quotes reads as one it
	 * runs; so does one in quotes under a name the line makes an associative array, whose
	 * subscript bash keeps as text.
	 */
	let subscripts: { text: string; closed: number | undefined; rank: number }[] = [];
	/**
	 * The lists of commands taken out of the targets of the redirections of the command being
	 * read (see `Block`). The ones of a simple command get their place where the command ends
	 * (`settled` is false until then): behind every substitution among its words.
	 */
	let taken: { block: Block; settled: boolean }[] = [];
	/** How many redirections that may hold commands were read: see `rankHere`. */
	let performed = 0;
	/**
	 * How many words the command being read had when a word of it shaped as an assignment held
	 * commands, or -1; and whether another word of it held commands behind that one. See `holdsCommands`.
	 */
	let assigned = -1;
	let unordered: false | "parts" | "whole" = false;

	/** What the command being read is left with while a list of commands inside it is read. */
	const save = () => ({
		words, commandRead, declares, segmentPiped, segmentConditional, reserved, timed, naming, inner, cases, label, labelMarks, conditional, conditionFrom,
		pending, heredocs, subscripts, word, hasWord, wordHasGlob, wordBrackets, wordQuoted, wordShape, shapeRead, wordAssignment, wordSubstituted, wordTilde, wordBrace, wordBraceRead, previousUnquoted, quote,
		compounds, listStart, closed, coproc, defining, ending, taken, assigned, unordered,
	});
	type Saved = ReturnType<typeof save>;
	const restore = (saved: Saved): void => {
		({
			words, commandRead, declares, segmentPiped, segmentConditional, reserved, timed, naming, inner, cases, label, labelMarks, conditional, conditionFrom,
			pending, heredocs, subscripts, word, hasWord, wordHasGlob, wordBrackets, wordQuoted, wordShape, shapeRead, wordAssignment, wordSubstituted, wordTilde, wordBrace, wordBraceRead, previousUnquoted, quote,
			compounds, listStart, closed, coproc, defining, ending, taken, assigned, unordered,
		} = saved);
	};
	/**
	 * What each `(`, backquote and `${` still open has opened, the innermost last. A substitution
	 * (`$(…)`, backquotes, `<(…)`) and an array literal hold a list of their own, and the command
	 * around them is taken up again where they close; a group ends the command in front of it;
	 * a parenthesis of a condition and the braces of a parameter open no list.
	 */
	type Frame = (
		| {
				kind: "substitution" | "backquote" | "process" | "array";
				saved: Saved;
				first: number;
				/** How many blocks, runs of each kind and segments of a `<(…)` the line had where this opened: the ones read since stand inside it. */
				read: { blocks: number; again: number; jobs: number; bodies: number; processes: number };
				escaped?: boolean;
				counted?: boolean;
				from?: number;
		  }
		| {
				kind: "group";
				saved: Pick<Saved, "conditional" | "conditionFrom" | "cases" | "label" | "labelMarks" | "compounds" | "listStart">;
				counted?: boolean;
				/** Its first segment; whether it stands behind a word, as the parentheses of a function definition do; the job or the body of a function it is. */
				first: number;
				named: boolean;
				job: number | undefined;
				body: boolean;
		  }
		| { kind: "condition" }
		| {
				kind: "parameter";
				quote: Quote;
				/** Where its `${` stands in the word, and whether a parameter around it names an element: see `inAnElement`. */
				at: number;
				element: boolean;
		  }
	) & {
		/** How bash finds the end of what is read while this frame is the innermost: see `counted`. */
		under: "substitution" | "arithmetic" | undefined;
		/**
		 * bash works a number out of what is read while this frame is the innermost: an arithmetic
		 * command, or what `$((` opens where the second of the two parentheses that close it follows
		 * the first. It expands the parameters and runs the substitutions there, and no word of it
		 * as a pattern: a star multiplies. Said of the frames a word may end in.
		 */
		number?: boolean;
	};
	const frames: Frame[] = [];
	/** How many of the frames open are a substitution between backquotes, a `$(…)` or a `<(…)`, a `$((`. */
	const opened = { backquote: 0, list: 0, counted: 0 };
	const inArray = (): boolean => last(frames)?.kind === "array";
	/**
	 * Whether bash finds the end of what is being read by counting parentheses in its text, and
	 * for which construct: what `$((` opens, or an arithmetic command. Quotes hide a parenthesis
	 * there; no here-document and no pattern of a `case` does. A comment hides one in what `$((`
	 * opens, where a blank stands in front of it, and none in an arithmetic command. A
	 * substitution inside either is read as any other: it starts a list of its own. Anything
	 * else that opens (a group, an array, a parameter, the parenthesis of a condition) is read
	 * as what it stands in is.
	 */
	const counted = (): "substitution" | "arithmetic" | undefined => last(frames)?.under;
	const counting = (): boolean => counted() !== undefined;
	/** Whether what is being read is text bash works a number out of: see `Frame.number`. */
	const inANumber = (): boolean => last(frames)?.number === true;
	/**
	 * Where bash finds the parenthesis that closes one opened just before `from`, counting them
	 * in the text: a backslash, quotes of each kind, backquotes and the braces of a parameter hide
	 * the ones they hold. -1 when none closes it. The line is read ahead a bounded number of
	 * times its length: beyond, where a `((` ends is not known, and the line is one bash may read
	 * otherwise than this does.
	 */
	const closingOf = (from: number): number => {
		if (ahead > MOST_READ_AHEAD * command.length) {
			uncertain = true;
			return -1;
		}
		const end = closingFrom(from, ")", 0);
		ahead += (end < 0 ? command.length : end) - from;
		return end;
	};
	const closingFrom = (from: number, close: string, nested: number): number => {
		if (nested > MOST_NESTED) {
			uncertain = true;
			return -1;
		}
		let depth = 1;
		for (let at = from; at < command.length; at++) {
			const char = command[at];
			if (char === "\\") at++;
			else if (char === "'" || char === "`" || char === '"') {
				// Single quotes hide everything but for `$'…'`, where a backslash hides the quote behind it; the others hide what a backslash is in front of.
				const plain = char === "'" && command[at - 1] !== "$";
				for (at++; at < command.length && command[at] !== char; at++) {
					if (command[at] === "\\" && !plain) at++;
					else if (char === '"' && command[at] === "$" && (command[at + 1] === "(" || command[at + 1] === "{")) at = closingFrom(at + 2, command[at + 1] === "(" ? ")" : "}", nested + 1);
					if (at < 0) return -1;
				}
				if (at >= command.length) return -1;
			} else if (char === "$" && command[at + 1] === "{") {
				at = closingFrom(at + 2, "}", nested + 1);
				if (at < 0) return -1;
			} else if (close === ")" && char === "(") depth++;
			else if (char === close && --depth === 0) return at;
		}
		return -1;
	};
	const inBackquotes = (): boolean => opened.backquote > 0;
	/** Whether the patterns of a `case` branch are being read: words bash matches against a text and runs none of. */
	const inPatterns = (): boolean => last(cases)?.stage === "patterns";
	/** Mark a word; while the patterns of a `case` branch are read, the mark is one to take back with them. */
	const mark = (list: string[], value: string): void => {
		if (inPatterns()) labelMarks.push([list, list.length]);
		list.push(value);
	};

	/** The runs that end with the segment that was read last end behind it. */
	const settle = (): void => {
		for (const run of ending) run[1] = segments.length;
		ending = [];
	};
	/** A compound command ends: what it runs again, the job or the body of a function it is end with the segment being read. */
	const finish = (one: Compound): void => {
		const run = (runs: Run[], first: number): void => {
			const made: Run = [first, first];
			runs.push(made);
			ending.push(made);
		};
		if (one.kind === "loop") run(again, one.again ?? one.start);
		if (one.job !== undefined) run(jobs, one.job);
		if (one.body) run(bodies, one.start);
		// The list the compound command stands in goes on, and a redirection behind the word that ends it is its own.
		listStart = one.list;
		closed = one.start;
	};
	/** The word that ends a compound command of a kind ends the innermost one of that kind, with what is still open inside it. */
	const endCompound = (kind: Compound["kind"]): void => {
		const at = compounds.findLastIndex((one) => one.kind === kind);
		if (at < 0) return;
		for (const one of compounds.splice(at).reverse()) finish(one);
	};
	/** Where a list of commands ends, every compound command still open in it ends: bash refuses such a line, or reads its end elsewhere. */
	const leaveCompounds = (): void => {
		for (const one of compounds.splice(0).reverse()) finish(one);
		settle();
	};

	/**
	 * The segment the redirection read here is performed in front of, where it is one of a
	 * compound command that has ended or of a condition between `[[` and `]]`: bash performs
	 * those before it runs any command of the compound command, and before it expands the words
	 * of the condition. None for the redirection of a simple command, which is performed once
	 * the words of the command are expanded: its place is known where the command ends.
	 */
	const redirectedFrom = (): number | undefined => closed ?? (segmentConditional && !conditional ? conditionFrom : undefined);
	/**
	 * The rank of the redirection read here among the ones performed in front of one segment
	 * (see `Block`): by how many compound commands are open around it, then by where it is
	 * written. The redirections of a compound command are read once it has ended, the ones of
	 * what it holds before: the fewer commands around, the further out.
	 */
	const rankHere = (): number => {
		let around = compounds.length;
		for (const frame of frames) if ("saved" in frame) around += frame.saved.compounds.length + (frame.kind === "group" ? 1 : 0);
		return around * (command.length + 1) + performed++;
	};
	/**
	 * Whether the word is being read inside the braces of a parameter that names an element
	 * (`${name[subscript]…}`), or of one inside such a parameter. bash works the subscript out
	 * once to see whether the element is set, and once more to give it the value it lacks
	 * (`${name[subscript]:=value}`): the commands in there may run twice, and the ones of the
	 * value between the two.
	 */
	const inAnElement = (): boolean => {
		const top = last(frames);
		if (top?.kind !== "parameter") return false;
		ELEMENT_OF_A_PARAMETER.lastIndex = top.at;
		return top.element || ELEMENT_OF_A_PARAMETER.test(word);
	};
	/**
	 * A word of the command being read holds commands: a substitution, the values of an array.
	 * `shape` is the word as it is written up to them. bash expands the assignments in front of
	 * a command behind its other words, wherever they are written, and which words it takes for
	 * assignments is not followed here (`set -k` makes one of a word behind the command). Once a
	 * word shaped as an assignment holds commands, the ones another word of the command holds
	 * may run before them, unless that word is a plain assignment written right behind it. And bash expands the value given to an element before it works out
	 * the subscript: the commands of the value run before the ones of the subscript, in one
	 * word. Such a command is `unordered`: the parts among its words are read as able to start
	 * each before any other has ended. Inside a parameter that names an element they may run
	 * more than once (see `inAnElement`), in a word or in the target of a redirection: the
	 * command is then read `whole` that way, with its redirections and itself.
	 */
	const holdsCommands = (): void => {
		const assignment = wordAssignment;
		// A plain assignment right behind another: bash takes both for assignments or neither, and expands them in the order written.
		const follows = assignment !== undefined && assignment !== "[" && assigned === words.length - 1;
		if (inAnElement()) unordered = "whole";
		else if (assigned >= 0 && assigned !== words.length && !follows && unordered === false) unordered = "parts";
		// An element is behind any other part, one of its own word included.
		if (assignment !== undefined) assigned = assignment === "[" ? Number.POSITIVE_INFINITY : words.length;
	};
	/**
	 * The commands inside the target of a redirection, which a substitution that closes here
	 * holds: taken out of the line with the runs and the blocks read with them, placed among
	 * each other as a line of their own, and put where bash performs the redirection (see `Block`).
	 */
	const performedWithTheRedirection = (frame: { first: number; read: { blocks: number; again: number; jobs: number; bodies: number; processes: number } }): void => {
		const { first, read } = frame;
		const runsFrom = (runs: Run[], from: number): Run[] => runs.splice(from).map(([start, behind]) => [start - first, behind - first]);
		// A body whose end is not followed runs until the line ends: what is read from here on is read as that body too.
		const endless = bodies.slice(read.bodies).some(([, behind]) => behind === Number.POSITIVE_INFINITY);
		const inside = inOrder(
			{
				segments: segments.splice(first),
				piped: piped.splice(first),
				conditions: conditions.splice(first),
				substituted: substituted.splice(first).map((those) => those.map((at) => at - first)),
				processes: processes.splice(read.processes).map((at) => at - first),
				later: later.splice(first),
				aside: aside.splice(first),
			},
			blocks.splice(read.blocks).map((block) => ({ ...block, before: block.before - first, ...(block.inner === undefined ? {} : { inner: block.inner - first }) })),
			{ again: runsFrom(again, read.again), jobs: runsFrom(jobs, read.jobs), bodies: runsFrom(bodies, read.bodies) },
		);
		if (endless) bodies.push([first, Number.POSITIVE_INFINITY]);
		const before = redirectedFrom();
		const block: Block = { inside, before: before ?? first, rank: rankHere() };
		blocks.push(block);
		taken.push({ block, settled: before !== undefined });
	};
	const takeRedirection = (operator: string, target: string, quoted: boolean) => {
		const descriptor = !quoted && /^(?:[0-9]+|-)$/.test(target);
		if (operator === "<<<") {
			embedded.push(target);
			return;
		}
		if (operator === "<<" || operator === "<<-") {
			opaque.add("here-document");
			// Where bash counts parentheses in the text, the lines behind the operator are no body: they are text like the rest.
			if (!counting()) heredocs.push({ delimiter: target, stripTabs: operator === "<<-", literal: quoted, before: redirectedFrom(), rank: rankHere() });
			else unplaced = true;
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
	/** The word being read is done with, taken for a word of the command or kept by bash for a redirection: nothing of it is left for the next one. */
	let probeClosedAt = -1;
	const forgetWord = () => {
		word = "";
		hasWord = false;
		wordHasGlob = false;
		wordBrackets = [];
		wordQuoted = false;
		wordShape = "";
		shapeRead = "start";
		wordAssignment = undefined;
		wordSubstituted = false;
		wordTilde = false;
		wordBrace = false;
		wordBraceRead = 0;
		previousUnquoted = "";
	};
	const endWord = () => {
		if (!hasWord) return;
		// A word that is a substitution and nothing else still stands where it stands: the command, an operand.
		if (word === "" && wordSubstituted) word = "$";
		wordSubstituted = false;
		if (wordTilde) mark(tildeWords, word);
		/** The words bash makes of the word: itself, or what a brace expansion that can be listed gives. */
		let made = [word];
		if (wordBrace) {
			// Quoted in part, a word is not what its text says once the quotes are gone: bash may
			// expand it where the text shows no list. Only `{}` is then taken for what it reads.
			const tooMany = ++wordsWithBraces > MOST_BRACE_WORDS_OF_A_LINE;
			const words = wordQuoted || tooMany ? undefined : braceExpansions(word);
			if (wordQuoted || tooMany ? word !== "{}" && (tooMany || wordBraceRead === 3) : words === undefined || words.length !== 1 || words[0] !== word) {
				opaque.add("brace expansion");
				if (wordQuoted || tooMany) unlistedBraces = true;
				else mark(braceWords, word);
				// bash expands braces before it reads anything else of a word: the program, the builtin and
				// the option a word names are the ones of the words it makes.
				if (words !== undefined) made = words;
			}
		}
		wordTilde = false;
		wordBrace = false;
		wordBraceRead = 0;
		const pattern = wordHasGlob || wordBrackets.some((at) => word.indexOf("]", at + 1) !== -1);
		if (pending !== undefined) {
			takeRedirection(pending, word, wordQuoted);
			pending = undefined;
		} else if (inArray()) {
			// A word of an array literal is a value: `[key]=value` gives a key and a value bash expands
			// no pattern in; any other is expanded as a word of a command is.
			const keyed = wordQuoted ? null : /^\[[^\]]*\]\+?=(.*)$/s.exec(word);
			if (keyed) words.push(...(keyed[1] === "" ? [] : [keyed[1]]));
			else {
				words.push(...made);
				if (pattern && !inANumber()) globWords.push(...made);
			}
		} else {
			// bash expands no pattern in an assignment: in front of the command, by itself, or given
			// to a builtin that declares variables. A name written in quotes is no assignment.
			const assigns = !wordQuoted && ASSIGNMENT.test(word) && (!commandRead || declares);
			// A reserved word only where bash reads one, and only written without a quote.
			const first = reserved && !wordQuoted && !inPatterns();
			const keeps = first && STARTS_NO_COMMAND.has(word);
			const names = naming === "function" || (naming === "coproc" && !(first && (keeps || word === "case" || word === "[[")));
			timed = (keeps && word === "time") || (timed && !wordQuoted && (word === "-p" || word === "--"));
			naming = keeps && (word === "coproc" || word === "function") ? word : undefined;
			if (naming === "function") definesFunction = true;
			// The compound command the word opens, where bash reads a reserved word.
			const opens = !first ? undefined : LOOPS.has(word) ? "loop" : word === "if" ? "if" : word === "{" ? "brace" : word === "case" && !counting() ? "case" : undefined;
			// A coprocess is the command behind the word, and the body of a function the compound command behind its name.
			if (naming === "coproc") coproc = segments.length;
			else if (naming === "function") defining = "name";
			else if (defining === "name") defining = "body";
			else if (defining === "body" && opens === undefined) {
				// A condition for a body: where it ends is not followed, and every segment from here on is read as the body.
				if (first && word === "[[") bodies.push([segments.length, Number.POSITIVE_INFINITY]);
				defining = undefined;
			}
			// What follows the word that opens a compound command stands inside it: the next word is no body of its own.
			if (opens !== undefined) {
				compounds.push({ kind: opens, start: segments.length, list: listStart, header: word === "for" || word === "select", job: coproc, body: defining === "body" });
				coproc = undefined;
			}
			if (first && word === "do") {
				// `for` and `select` expand their words once: what runs again starts here.
				const loop = last(compounds);
				if (loop?.header) loop.again = segments.length;
			}
			if (first && word === "done") endCompound("loop");
			if (first && word === "fi") endCompound("if");
			reserved = keeps || names || timed;
			const branch = last(cases);
			if (inPatterns()) {
				// `esac` where a pattern may stand ends the case.
				if (!wordQuoted && word === "esac" && words.length === label) {
					cases.pop();
					endCompound("case");
				}
			} else if (branch?.stage === "subject") {
				branch.stage = "in";
			} else if (branch?.stage === "in") {
				// `case WORD in`: the patterns of the first branch follow. Anything else is no case.
				if (!wordQuoted && word === "in") {
					branch.stage = "patterns";
					label = words.length + made.length;
					labelMarks = [];
				} else cases.pop();
			} else if (first && word === "esac" && branch?.stage === "body") {
				cases.pop();
				endCompound("case");
			}
			if (first && word === "case" && !counting()) cases.push({ stage: "subject" });
			if (first && word === "[[") {
				conditional = true;
				conditionFrom = segments.length;
			}
			words.push(...made);
			if (!commandRead && !assigns && (wordQuoted || !RESERVED.has(word))) {
				commandRead = true;
				declares = !wordQuoted && DECLARES.has(word);
			}
			if (conditional) segmentConditional = true;
			// A `[` that nothing closes is the character itself: `[` and `[[` are commands. Any `]`
			// behind it counts, a quoted one and one beyond a slash too: braces may bring them together.
			// Between `[[` and `]]` bash matches a pattern against a text and expands none; nor does it in what it works a number out of.
			if (!assigns && !conditional && !inANumber() && pattern) for (const one of made) mark(globWords, one);
			if (conditional && !wordQuoted && word === "]]") {
				conditional = false;
				// bash reads a reserved word in one more word than this one (`if [[ … ]] then …`): the
				// segment of the condition ends at `]]`, `then`, `do`, `else`, `elif`, `fi` and the like
				// are read behind it as bash reads them. A redirection written right behind the `]]` is
				// performed in front of the condition, as one of a compound command is (see `redirectedFrom`).
				probeClosedAt = words.length;
				// The word is done with before the segment ends: `endSegment` ends the word being read first.
				forgetWord();
				endSegment(false);
				segmentConditional = true;
			}
		}
		forgetWord();
	};
	/**
	 * The subscripts of the variables the redirections of the command that ends here are given.
	 * bash works a number out of each when it performs the redirection: it expands the text as it
	 * expands the body of a here-document, running the substitutions it holds, behind the
	 * expansion of the words of the command and before the command runs. Their commands are
	 * commands of the line, put in front of the command as the ones of such a body are. Where
	 * such a redirection stands among the other redirections of its command is not followed:
	 * the commands of a subscript, the ones inside the substitutions of the command, the ones of
	 * its here-documents and the command itself, or the compound command the redirection stands
	 * behind, may each start before any other of them has ended.
	 */
	const takeSubscripts = (): void => {
		// The place behind the command: the one of its own segment, when it has words.
		const behind = segments.length + (words.length > 0 ? 1 : 0);
		for (const { text, closed: compound, rank } of subscripts) {
			const read = blocks.length;
			take(text, { before: compound ?? segments.length, rank });
			if (blocks.length > read) again.push([compound ?? inner[0] ?? segments.length, behind]);
		}
		subscripts = [];
	};
	const endSegment = (nextIsPiped: boolean) => {
		endWord();
		// The words of an array literal are values: nothing ends a command among them.
		if (inArray()) return;
		if (pending !== undefined) {
			// An operator with no target: bash rejects the line, and nothing here can be relied on.
			opaque.add("redirection");
			pending = undefined;
		}
		// Patterns of a `case` that no parenthesis ended: bash refuses the line. They stay words of the command.
		if (inPatterns() && words.length > label) cases[cases.length - 1].stage = "body";
		// A here-document read with a command is expanded right before that command runs: behind the substitutions among its words.
		for (const one of heredocs) one.before ??= segments.length;
		// So are the commands inside the targets of its redirections. What they print is a word or an input of the command.
		for (const { block, settled } of taken) {
			if (!settled) block.before = segments.length;
			if (words.length > 0) block.inner = segments.length;
		}
		// The parts of a command whose assignments may run behind its words: each may start before any other has ended.
		if (unordered === "parts") again.push([inner[0], segments.length]);
		// What may run more than once in a word or a target of the command: so may each part of it, its redirections, the command or the compound command they stand behind.
		if (unordered === "whole") again.push([closed ?? inner[0] ?? segments.length, segments.length + (words.length > 0 ? 1 : 0)]);
		takeSubscripts();
		if (words.length > 0) {
			const runs = whenItRuns(words);
			segments.push(words);
			piped.push(segmentPiped);
			// A segment of a condition stays one past the `]]` it closed at, and one inside a number bash works out is no command either.
			conditions.push((segmentConditional && (conditional || probeClosedAt === words.length)) || inANumber());
			substituted.push(inner);
			later.push(runs.again ? 1 : 0);
			aside.push(runs.beside ? 1 : Number.POSITIVE_INFINITY);
		}
		// The simple command behind `coproc` is a job.
		if (coproc !== undefined) jobs.push([coproc, segments.length]);
		coproc = undefined;
		settle();
		closed = undefined;
		// A pipe feeds the command that follows it wherever that one starts: behind a line break, inside a parenthesis.
		const stillFed = words.length === 0 && segmentPiped;
		words = [];
		inner = [];
		taken = [];
		assigned = -1;
		unordered = false;
		commandRead = false;
		declares = false;
		reserved = true;
		timed = false;
		naming = undefined;
		segmentConditional = conditional;
		probeClosedAt = -1;
		segmentPiped = nextIsPiped || stillFed;
		label = 0;
		labelMarks = [];
	};
	/**
	 * The parenthesis that ends the patterns of a `case` branch. bash matches them against a
	 * text and runs none of them: they are no command, and no pattern over the files of a
	 * directory. Only the parenthesis of a list of patterns that is being read ends one: any
	 * other one that nothing opened leaves the words in front of it words of a command.
	 */
	const endLabel = () => {
		// Each mark the patterns got goes with them, the last first: the ones before keep their place.
		for (const [list, at] of labelMarks.reverse()) list.splice(at, 1);
		words.length = label;
		cases[cases.length - 1].stage = "body";
		// What stands in front of the patterns, `case WORD in`, is a command like any other.
		endSegment(false);
		listStart = segments.length;
	};
	/** A `[[` still open where its command ends: what was read as the text of a condition is words like any other. */
	const leaveCondition = () => {
		// The word being read may be the `]]` that closes it.
		endWord();
		if (!conditional) return;
		uncertain = true;
		conditional = false;
		segmentConditional = false;
		conditions.fill(false, conditionFrom);
	};
	/**
	 * Adds characters to the shape of the word being read, and settles what kind of assignment
	 * the word may be as soon as its first characters say: a name, then `=`, `+=` or `[`.
	 * `QUOTED` stands for a part in quotes or made by a substitution, which is in no name.
	 */
	const growShape = (characters: string): void => {
		wordShape += characters;
		if (shapeRead === "settled") return;
		if (shapeRead === "start") {
			shapeRead = /^[A-Za-z_]$/.test(characters) ? "name" : "settled";
			return;
		}
		if (shapeRead === "name") {
			if (/^[A-Za-z0-9_]$/.test(characters)) return;
			if (characters === "=" || characters === "[") {
				wordAssignment = characters;
				shapeRead = "settled";
			} else shapeRead = characters === "+" ? "plus" : "settled";
			return;
		}
		// A `+` behind the name belongs to `+=` alone.
		wordAssignment = characters === "=" ? "+=" : undefined;
		shapeRead = "settled";
	};
	const append = (char: string, unquoted: boolean) => {
		word += char;
		growShape(unquoted ? char : QUOTED);
		hasWord = true;
		previousUnquoted = unquoted ? char : "";
		if (!unquoted) wordQuoted = true;
	};
	/** A part of the word that adds no character to it here: a quote that opens, what a substitution or an arithmetic expansion gives. The word is one all the same, and none that is written plainly. */
	const quotedPart = () => {
		growShape(QUOTED);
		hasWord = true;
		wordQuoted = true;
		previousUnquoted = "";
	};
	/** A list of commands inside the command being read: that one is set aside until the list closes. */
	const open = (kind: "substitution" | "backquote" | "process" | "array", escaped = false) => {
		const read = { blocks: blocks.length, again: again.length, jobs: jobs.length, bodies: bodies.length, processes: processes.length };
		frames.push({ kind, saved: save(), first: segments.length, read, escaped, under: kind === "array" ? counted() : undefined, number: kind === "array" && inANumber() });
		if (kind === "backquote") opened.backquote++;
		if (kind === "substitution" || kind === "process") opened.list++;
		restore({
			words: [], commandRead: false, declares: false, segmentPiped: false, segmentConditional: false, reserved: true, timed: false, naming: undefined, inner: [], cases: [], label: 0, labelMarks: [],
			conditional: false, conditionFrom: segments.length, pending: undefined, heredocs: [], subscripts: [], word: "", hasWord: false, wordHasGlob: false, wordBrackets: [], wordQuoted: false,
			wordShape: "", shapeRead: "start", wordAssignment: undefined, wordSubstituted: false, wordTilde: false, wordBrace: false, wordBraceRead: 0, previousUnquoted: "", quote: undefined,
			compounds: [], listStart: segments.length, closed: undefined, coproc: undefined, defining: undefined, ending: [], taken: [], assigned: -1, unordered: false,
		});
	};
	/** Close what was opened last, at the parenthesis that closes it when one does. Every word read inside it stays a word of a command. */
	const close = (at?: number) => {
		const frame = frames[frames.length - 1];
		if (frame.kind === "parameter") {
			frames.pop();
			quote = frame.quote;
			return;
		}
		if (frame.kind === "array") {
			// The last word of an array literal is a value like the ones before it.
			endWord();
			frames.pop();
			const values = words;
			const inside = inner;
			restore(frame.saved);
			arrays.push(values);
			inner.push(...inside);
			if (inside.length > 0) holdsCommands();
			return;
		}
		// The command being read ends where the list it stands in closes, before anything around it is taken up again.
		if (frame.kind !== "condition") leaveCondition();
		endSegment(false);
		frames.pop();
		if (frame.kind === "backquote") opened.backquote--;
		if (frame.kind === "substitution" || frame.kind === "process") opened.list--;
		if (frame.kind !== "condition" && frame.kind !== "group" && frame.counted === true) opened.counted--;
		if (frame.kind === "condition") return;
		if (frame.kind === "group") {
			leaveCompounds();
			const empty = segments.length === frame.first;
			({ conditional, conditionFrom, cases, label, labelMarks, compounds, listStart } = frame.saved);
			segmentConditional = conditional;
			// The subshell is a command that has ended: a redirection behind it is its own.
			closed = frame.first;
			if (frame.job !== undefined) jobs.push([frame.job, segments.length]);
			if (frame.body) bodies.push([frame.first, segments.length]);
			// `name()`: the compound command behind it is the body of a function.
			if (frame.named && empty) defining = "body";
			return;
		}
		// Once bash has found where `$((` ends, it reads what stands in it as any list of commands: with
		// its here-documents, its comments and its `case`, which were text while the parentheses were counted.
		// Inside another `$((` that reading is the outer one's, which holds this one whole. What it works a
		// number out of is read no second time.
		if (frame.counted === true && !frame.number && opened.counted === 0 && frame.from !== undefined && at !== undefined && /<<|#|case/.test(command.slice(frame.from, at))) take(command.slice(frame.from, at));
		leaveCompounds();
		// A here-document whose body was read where it is written: which of the commands around it runs first is not followed, and each may run before any other.
		if (unplaced && frame.counted === true) again.push([frame.first, segments.length]);
		// bash runs what stands in `<(…)` and `>(…)` beside the command, and waits for neither.
		if (frame.kind === "process") jobs.push([frame.first, segments.length]);
		// The command around a substitution goes on with one more word, or more of the word it was at.
		// Deeper than this follows, the commands stay commands of the line and the line is one bash may read otherwise.
		const deep = frames.length >= MOST_NESTED;
		if (deep) uncertain = true;
		const inside = deep ? [] : Array.from({ length: segments.length - frame.first }, (_, made) => frame.first + made);
		if (frame.kind === "process") for (const one of inside) processes.push(one);
		restore(frame.saved);
		// The commands in the target of a redirection run where bash performs it; any other where bash expands the word they stand in.
		if (pending !== undefined && !deep && !inAnElement()) performedWithTheRedirection(frame);
		else {
			for (const one of inside) inner.push(one);
			if (inside.length > 0) holdsCommands();
		}
		// What the commands print is not on the line, and may be nothing: the word is what stands around
		// the substitution. For `<(…)` bash hands the command the name of a descriptor.
		quotedPart();
		wordSubstituted = true;
		// With no command in it, `<(…)` leaves no word either.
		if (frame.kind === "process" && inside.length > 0) for (const char of "/dev/fd/N") append(char, false);
	};
	/** Close everything down to the innermost substitution between backquotes of one kind: bash finds the backquote that ends one before it reads what is in it. */
	const closeBackquotes = (escaped: boolean) => {
		while (frames.length > 0) {
			const frame = frames[frames.length - 1];
			quote = undefined;
			close();
			if (frame.kind === "backquote" && frame.escaped === escaped) return;
		}
	};
	/**
	 * A text of the line read by itself, and what it holds made the line's own: the body of a
	 * here-document whose delimiter is not quoted (`document`), which bash expands, running the
	 * substitutions in it; what stands in `$((`, once its end is known.
	 */
	const take = (text: string, document?: { before: number; rank: number }) => {
		if (document !== undefined && !/[$`]/.test(text)) return;
		if (depth >= MAX_DEPTH) {
			unreadScripts = true;
			return;
		}
		const inside = analyze(text, document !== undefined, depth + 1);
		const add = <Item>(list: Item[], more: readonly Item[]): void => {
			for (const one of more) list.push(one);
		};
		add(arrays, inside.arrays);
		for (const construct of inside.opaque) opaque.add(construct);
		add(redirections, inside.redirections);
		add(inputs, inside.inputs);
		add(embedded, inside.embedded);
		add(globWords, inside.globWords);
		add(tildeWords, inside.tildeWords);
		add(braceWords, inside.braceWords);
		unlistedBraces ||= inside.unlistedBraces;
		uncertain ||= inside.uncertain;
		definesFunction ||= inside.definesFunction;
		unreadScripts ||= inside.unreadScripts === true;
		if (document !== undefined) {
			// The commands of a body are put in front of the command it feeds once the line is read: see `Block`.
			if (inside.segments.length > 0) blocks.push({ inside, before: document.before, rank: document.rank });
			return;
		}
		const offset = segments.length;
		add(segments, inside.segments);
		add(piped, inside.piped);
		add(conditions, inside.conditions);
		add(substituted, inside.substituted.map((those) => those.map((at) => at + offset)));
		add(processes, inside.processes.map((at) => at + offset));
		// The segments keep how they stand among each other.
		inside.segments.forEach((_, at) => {
			later.push(inside.order.until[at] - at);
			aside.push(inside.order.beside[at] - at);
		});
	};
	/**
	 * Skip the bodies of the here-documents opened on the line that ends at `newline`. Inside
	 * `$(…)` bash also ends a here-document at a line that starts with its delimiter and holds
	 * the parenthesis that closes the substitution, and reads that line as code again; between
	 * backquotes the text of the substitution, and the here-document with it, ends at the
	 * backquote.
	 */
	const skipHereDocuments = (newline: number): number => {
		let position = newline + 1;
		const substitution = opened.list > 0;
		const backquoted = inBackquotes();
		for (const { delimiter, stripTabs, literal, before, rank } of heredocs) {
			const body: string[] = [];
			let code = false;
			const nextLine = (): string => {
				const end = command.indexOf("\n", position);
				const line = command.slice(position, end === -1 ? command.length : end);
				position = end === -1 ? command.length : end + 1;
				return stripTabs ? line.replace(/^\t+/, "") : line;
			};
			for (;;) {
				if (position >= command.length) break;
				const start = position;
				let line = nextLine();
				// Unless the delimiter was quoted, bash takes a backslash at the end of a line
				// of the body for a continuation, and compares the joined line with the delimiter.
				while (!literal && /(?:^|[^\\])(?:\\\\)*\\$/.test(line) && position < command.length) line = line.slice(0, -1) + nextLine();
				if (line === delimiter) break;
				const backquote = backquoted ? /(?:^|[^\\])(?:\\\\)*`/.exec(command.slice(start, position)) : null;
				if (backquote || (substitution && line.startsWith(delimiter) && line.includes(")", delimiter.length))) {
					// What stands in front of the backquote is still the body; the line of the delimiter is all code.
					if (backquote) body.push(command.slice(start, start + backquote.index + backquote[0].length - 1));
					position = backquote ? start + backquote.index + backquote[0].length - 1 : start;
					code = true;
					break;
				}
				body.push(line);
			}
			embedded.push(body.join("\n"));
			if (!literal) take(body.join("\n"), { before: before ?? segments.length, rank });
			// What follows is code: the other here-documents of the line have no body this can tell from it.
			if (code) break;
		}
		heredocs.length = 0;
		return position - 1;
	};

	/**
	 * Whether the line continuation at `index` stands between two operator characters. Bash
	 * drops a continuation before it reads operators, so the two are one operator for it:
	 * `|`, a continuation and `|` is `||`, not two pipes.
	 */
	let runEnds = -1;
	let runJoins = false;
	const joinsOperators = (index: number): boolean => {
		if (index < runEnds) return runJoins;
		let before = index - 1;
		while (before >= 1 && command[before] === "\n" && command[before - 1] === "\\") before -= 2;
		let after = index + 2;
		while (command[after] === "\\" && command[after + 1] === "\n") after += 2;
		runEnds = after;
		runJoins = OPERATOR_CHARACTER.test(command[before] ?? "") && OPERATOR_CHARACTER.test(command[after] ?? "");
		return runJoins;
	};

	for (let index = 0; index < command.length; index++) {
		const char = command[index];
		const next = command[index + 1];
		const top = last(frames);

		// bash finds the backquote that ends a substitution before it reads what is in it: no quote in there hides one.
		if (char === "`" && inBackquotes()) {
			closeBackquotes(false);
			continue;
		}
		if (quote === "'") {
			if (char === "'") quote = undefined;
			else append(char, false);
			continue;
		}
		if (quote === "$'") {
			// `$'…'`: a backslash and what follows it stand for a character. What a NUL cuts off is no part of the word.
			if (char === "'") {
				for (const decoded of Buffer.from(ansi).toString("utf8")) append(decoded, false);
				quote = undefined;
			} else if (char === "\\" && next !== undefined) {
				// What an escape stands for is worked out here as bash works it out: a line that holds one is not one whose words are plainly read.
				opaque.add("escape in a string");
				const escape = ansiEscape(command, index);
				if (escape.bytes === undefined) ansiEnded = true;
				else if (!ansiEnded) ansi.push(...escape.bytes);
				index += escape.length - 1;
			} else if (!ansiEnded) ansi.push(...Buffer.from(char, "utf8"));
			continue;
		}
		if (char === "\\") {
			if (next === undefined) {
				opaque.add("trailing backslash");
				continue;
			}
			// Between backquotes, backslashes in front of a backquote make it the backquote of a substitution inside this one.
			let run = 1;
			while (command[index + run] === "\\") run++;
			if (inBackquotes() && command[index + run] === "`") {
				if (frames.some((frame) => frame.kind === "backquote" && frame.escaped === true)) closeBackquotes(true);
				else open("backquote", true);
				index += run;
				continue;
			}
			if (next !== "\n") append(next, false);
			else if (joinsOperators(index)) opaque.add("line continuation");
			index++;
			continue;
		}
		if (char === "`") {
			opaque.add("command substitution");
			// What stands between backquotes is a list of commands of its own, not more words of this one.
			open("backquote");
			continue;
		}
		if (char === "$") {
			if (next === "$") {
				// `$$`: the second dollar is the name of the parameter, and opens nothing.
				opaque.add("variable expansion");
				append(char, false);
				append(next, false);
				index++;
				continue;
			}
			if (quote === undefined && next === "'") {
				quote = "$'";
				ansi = [];
				ansiEnded = false;
				quotedPart();
				index++;
				continue;
			}
			// `$"…"`: a string in double quotes, which bash passes without the dollar, put into the
			// language of the session where a catalog of messages gives it another text.
			if (quote === undefined && next === '"') {
				opaque.add("translated string");
				continue;
			}
			opaque.add(next === "(" ? "command substitution" : "variable expansion");
			if (next === "(") {
				// `$((`: bash finds where it ends by counting parentheses, before it reads what is in it. Where the
				// parenthesis that closes the second one stands right in front of another, it works a number out of
				// what stands between them; anything else it runs as commands.
				const closing = command[index + 2] === "(" ? closingOf(index + 3) : -1;
				const number = closing >= 0 && command[closing + 1] === ")";
				// Made of names, numbers and operators alone, the expression runs nothing: no word of it is one of the line.
				if (number && ARITHMETIC.test(command.slice(index + 3, closing))) {
					quotedPart();
					wordSubstituted = true;
					index = closing + 1;
					continue;
				}
				// `$(…)`, in quotes or not: a list of commands, whose output is a part of the word.
				opaque.add("grouping");
				open("substitution");
				if (command[index + 2] === "(") {
					Object.assign(frames[frames.length - 1], { counted: true, from: index + 2, under: "substitution", number });
					opened.counted++;
				}
				index++;
				continue;
			}
			append(char, false);
			if (next === "{") {
				// `${…}`: the braces of a parameter, which bash reads to the brace that closes them: no blank,
				// operator or parenthesis in there is one of the line.
				append(next, false);
				frames.push({ kind: "parameter", quote, at: word.length - 2, element: inAnElement(), under: counted() });
				quote = undefined;
				index++;
			}
			continue;
		}
		if (top?.kind === "parameter") {
			if (quote === '"' || quote === "pair") {
				if (char === (quote === '"' ? '"' : "'")) quote = undefined;
				else append(char, false);
				continue;
			}
			// Inside a parameter bash expands as text (in double quotes, in a here-document), single
			// quotes only say where the braces close: a substitution between them is still run.
			if (char === "'") quote = top.quote === undefined ? "'" : "pair";
			else if (char === '"') quote = '"';
			else {
				if (char === "}") close();
				append(char, false);
			}
			continue;
		}
		if (quote === '"' || quote === "text") {
			if (char === '"' && quote === '"') quote = undefined;
			else append(char, false);
			continue;
		}
		if (char === "'" || char === '"') {
			quote = char;
			quotedPart();
			continue;
		}
		if (char === " " || char === "\t") {
			endWord();
			continue;
		}
		if (char === "\n") {
			endSegment(false);
			listStart = segments.length;
			if (heredocs.length > 0) index = skipHereDocuments(index);
			continue;
		}
		if (char === ";") {
			// bash allows no `;` between `[[` and `]]`: a condition that is still open is none it reads as this does.
			if (!inArray()) leaveCondition();
			endSegment(false);
			listStart = segments.length;
			const branch = last(cases);
			if (branch?.stage === "body" && (next === ";" || next === "&")) {
				// `;;`, `;&` and `;;&` end a branch of a case: the patterns of the next one follow.
				index += next === ";" && command[index + 2] === "&" ? 2 : 1;
				branch.stage = "patterns";
			}
			continue;
		}
		if (char === "&" && next === "&") {
			endSegment(false);
			index++;
			continue;
		}
		if (char === "|") {
			// Between the patterns of a `case` branch a bar joins two of them: it is no pipe.
			if (inPatterns() && next !== "|") {
				endWord();
				continue;
			}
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
		if ((char === "<" || char === ">") && next === "(") {
			// `<(…)` and `>(…)`: a list of commands, which bash hands the command as a file. It may stand inside a word.
			opaque.add("process substitution");
			opaque.add("grouping");
			open("process");
			index++;
			continue;
		}
		if (inANumber() && (char === "<" || char === ">")) {
			append(char, true);
			continue;
		}
		if (char === "<" || char === ">" || (char === "&" && next === ">")) {
			const operator = (REDIRECTION.exec(command.slice(index, index + 3)) as RegExpExecArray)[0];
			// `2>file`: what stands right before the operator may be the descriptor it applies
			// to, and then bash passes no word for it. Not before `&>`, which takes none:
			// `1&>file` runs a command named `1`.
			const names = hasWord && !operator.startsWith("&") ? descriptorIn(wordShape) : undefined;
			if (names !== undefined) {
				// `{name}>file` opens a descriptor and assigns its number to the variable. Nothing of that is read-only.
				if (names === "variable") opaque.add("named descriptor");
				// `{name[subscript]}>file`: bash works a number out of the subscript, whatever quotes it is written in.
				if (names === "variable" && word.includes("[")) subscripts.push({ text: word.slice(word.indexOf("[") + 1, -2), closed, rank: rankHere() });
				forgetWord();
			} else {
				endWord();
			}
			if (pending !== undefined) opaque.add("redirection");
			index += operator.length - 1;
			reserved = false;
			pending = operator;
			continue;
		}
		if (char === "&") {
			// `cmd & next`: the word after the ampersand starts another command, which runs while the list before it still does.
			opaque.add("background job");
			if (!inArray()) leaveCondition();
			endSegment(false);
			jobs.push([listStart, segments.length]);
			continue;
		}
		if (char === "(") {
			opaque.add("grouping");
			// The parenthesis bash allows in front of the patterns of a `case` branch opens nothing.
			if (inPatterns() && !hasWord && words.length === label) continue;
			if (hasWord && !wordQuoted && pending === undefined && !conditional && !inPatterns() && ARRAY_NAME.test(word) && (!commandRead || declares)) {
				// `name=(…)`: the words up to the parenthesis that closes it are the values of an
				// assignment. None is a command; bash expands the patterns among them.
				open("array");
				continue;
			}
			if (conditional) {
				// Between `[[` and `]]` a parenthesis groups tests, or is a part of an expression to match.
				endSegment(false);
				frames.push({ kind: "condition", under: counted() });
				continue;
			}
			// `((` where a command may start, and behind `for`: an arithmetic command when the parenthesis
			// that closes the second one, counted in the text, stands right in front of another. Two
			// subshells otherwise, read as any other.
			const second = next === "(" && !hasWord && (reserved || last(words) === "for") ? closingOf(index + 2) : -1;
			const arithmetic = second >= 0 && command[second + 1] === ")";
			if (second >= 0 && !hasWord && last(words) === "for") { const loop = last(compounds); if (loop?.kind === "loop") loop.header = false; }
			// Made of names, numbers and operators alone, it is a number bash works out: no word of it is a command.
			if (arithmetic && ARITHMETIC_STATEMENTS.test(command.slice(index + 2, second))) {
				const header = !hasWord && last(words) === "for";
				endWord();
				index = second + 1;
				if (header) endSegment(false);
				continue;
			}
			// A parenthesis starts a list of commands: a subshell, the body of a function. What
			// follows is a command, whatever the word in front was. Behind a word of a command it is
			// the parenthesis of a function definition, of an extended pattern where bash is told to
			// read one (`!(a|b)`), or one bash refuses the line for: a subshell stands where a command
			// may start. Each of the three is read as a line that defines a function.
			const named = (hasWord || !reserved) && !(next === "(" && !hasWord && last(words) === "for");
			if (named) definesFunction = true;
			// A parenthesis where a command may start opens the command of the `coproc` in front of it, or the body of the function named in front of it.
			const runs = { job: coproc, body: !named && defining === "body" };
			endSegment(false);
			frames.push({
				kind: "group",
				saved: { conditional, conditionFrom, cases, label, labelMarks, compounds, listStart },
				counted: arithmetic,
				under: arithmetic ? "arithmetic" : counted(),
				number: arithmetic || inANumber(),
				first: segments.length,
				named,
				...runs,
			});
			conditional = false;
			cases = [];
			compounds = [];
			listStart = segments.length;
			continue;
		}
		if (char === ")") {
			opaque.add("grouping");
			// The word in front of it may be the `esac` that ends a case: only then is it known what the parenthesis closes.
			endWord();
			if (inPatterns()) endLabel();
			// A parenthesis nothing opened: bash refuses the line, or reads it inside a construct this
			// does not follow. The words in front of it stay words of a command, and one ends there.
			else if (top === undefined || top.kind === "backquote") endSegment(false);
			else close(index);
			continue;
		}
		if (char === "{") {
			// A brace alone in front of a blank opens a group of commands. Any other is part of a
			// word, which may be a brace expansion: whether it is one is asked of the whole word
			// once it ends, of the very function that expands it, so that the two cannot differ.
			if (!hasWord && (next === undefined || next === " " || next === "\t" || next === "\n")) opaque.add("grouping");
			else {
				wordBrace = true;
				if (wordBraceRead === 0) wordBraceRead = 1;
			}
			append(char, true);
			continue;
		}
		// A brace alone closes a group of commands. In front of anything else it is the first character of a word (`}k`), as for bash.
		if (char === "}" && !hasWord && (next === undefined || /[ \t\n;&|)<>]/.test(next))) {
			opaque.add("grouping");
			// Where bash reads a reserved word, it ends the group the innermost `{` opened.
			if (reserved && !inPatterns()) endCompound("brace");
			continue;
		}
		if (char === "#" && !hasWord && (counted() === undefined || (counted() === "substitution" && /[ \t\n]/.test(command[index - 1])))) {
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
		if (wordBraceRead === 1 && (char === "," || (char === "." && previousUnquoted === "."))) wordBraceRead = 2;
		else if (wordBraceRead === 2 && char === "}") wordBraceRead = 3;
		append(char, true);
	}
	if (quote !== undefined && quote !== "text") opaque.add("unterminated quote");
	// What is still open where the line ends: bash refuses the line, or waits for more. Every word read stays a word.
	while (frames.length > 0) {
		quote = undefined;
		close();
	}
	leaveCondition();
	// The text of a here-document is no command: only what its substitutions hold is. They are the parts of one text bash expands.
	if (!document) endSegment(false);
	else if (unordered) again.push([inner[0], segments.length]);
	leaveCompounds();
	const placed = inOrder({ segments, piped, conditions, substituted, processes, later, aside }, blocks, { again, jobs, bodies });
	return { ...placed, opaque: [...opaque], redirections, inputs, embedded, globWords, tildeWords, braceWords, unlistedBraces, arrays, uncertain, definesFunction, ...(unreadScripts ? { unreadScripts } : {}) };
}

/** Calls `each` for every place one of the runs covers, with the place behind the last of the runs that cover it, joined together where they meet. */
function covered(runs: readonly Run[], size: number, each: (index: number, behind: number) => void): void {
	const sorted = [...runs].sort((one, other) => one[0] - other[0]);
	let at = 0;
	let behind = 0;
	for (let index = 0; index < size && (at < sorted.length || index < behind); index++) {
		for (; at < sorted.length && sorted[at][0] <= index; at++) behind = Math.max(behind, sorted[at][1]);
		if (index < behind) each(index, behind);
	}
}

/**
 * The segments of a line as bash starts them, and when each may run among the others: the
 * commands of the body of a here-document put in front of the segment they run in front of,
 * then what the runs of the line say of the segments they cover. A body in front of the first
 * segment of a run counts as inside it: bash expands the document of a command each time the
 * command runs, and the one of a function each time it is called.
 */
function inOrder(
	line: { segments: string[][]; piped: boolean[]; conditions: boolean[]; substituted: number[][]; processes: number[]; later: number[]; aside: number[] },
	blocks: readonly Block[],
	runs: { again: readonly Run[]; jobs: readonly Run[]; bodies: readonly Run[] },
): Placed {
	const count = line.segments.length;
	const sorted = [...blocks].sort((one, other) => one.before - other.before || one.rank - other.rank);
	const segments: string[][] = [];
	const piped: boolean[] = [];
	const conditions: boolean[] = [];
	const substituted: number[][] = [];
	const processes: number[] = [];
	const order: Order = { until: [], beside: [] };
	/** The place each segment of the line gets, and the place of the first segment put in front of it. */
	const place: number[] = [];
	const front: number[] = [];
	/** For a segment of the line, the places of the commands put in front of it that stand in its own substitutions. */
	const own = new Map<number, number[]>();
	let next = 0;
	for (let old = 0; old <= count; old++) {
		front.push(segments.length);
		for (; next < sorted.length && sorted[next].before <= old; next++) {
			const { inside, inner } = sorted[next];
			const base = segments.length;
			if (inner !== undefined) {
				const those = own.get(inner) ?? [];
				for (let at = 0; at < inside.segments.length; at++) those.push(base + at);
				own.set(inner, those);
			}
			inside.segments.forEach((words, at) => {
				segments.push(words);
				piped.push(inside.piped[at]);
				conditions.push(inside.conditions[at]);
				substituted.push(inside.substituted[at].map((other) => other + base));
				order.until.push(inside.order.until[at] + base);
				order.beside.push(inside.order.beside[at] + base);
			});
			for (const at of inside.processes) processes.push(at + base);
		}
		if (old === count) break;
		const at = segments.length;
		place.push(at);
		segments.push(line.segments[old]);
		piped.push(line.piped[old]);
		conditions.push(line.conditions[old]);
		// The segments inside the substitutions of a command are read before it.
		substituted.push([...line.substituted[old].map((other) => place[other]), ...(own.get(old) ?? [])].sort((one, other) => one - other));
		order.until.push(at + line.later[old]);
		order.beside.push(at + line.aside[old]);
	}
	for (const at of line.processes) processes.push(place[at]);
	processes.sort((one, other) => one - other);
	const size = segments.length;
	const placed = (given: readonly Run[]): Run[] => given.map(([first, behind]) => [front[Math.min(first, count)], behind >= count ? size : front[behind]]);
	covered(placed(runs.again), size, (index, behind) => {
		order.until[index] = Math.max(order.until[index], behind);
	});
	// The body of a function runs where it is called, which no word of the line needs to show: until the line ends.
	covered(placed(runs.bodies), size, (index) => {
		order.until[index] = Number.POSITIVE_INFINITY;
	});
	// Of the jobs a segment stands in, the innermost ends first: each place takes the job that ends first among the ones that cover it.
	const free = Array.from({ length: size + 1 }, (_, index) => index);
	const nextFree = (index: number): number => {
		let found = index;
		while (free[found] !== found) found = free[found];
		for (let at = index; free[at] !== at; ) {
			const following = free[at];
			free[at] = found;
			at = following;
		}
		return found;
	};
	for (const [first, behind] of placed(runs.jobs).sort((one, other) => one[1] - other[1])) {
		for (let index = nextFree(first); index < behind; index = nextFree(index)) {
			order.beside[index] = Math.min(order.beside[index], behind);
			free[index] = index + 1;
		}
	}
	return { segments, piped, conditions, substituted, processes, order };
}
/** How many lists of commands, one inside the other, are followed: deeper, the line is one bash may read otherwise than this does. */
const MOST_NESTED = 256;
/** How many times its length a line is read ahead to find where a `((` ends. */
const MOST_READ_AHEAD = 8;

/** A word with braces longer than this is not looked into: what bash makes of it is then unknown. */
const LONGEST_BRACE_WORD = 512;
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
			if (char === "}" && depth === 0 && (separators > 0 || (rangesOnly && rangeOf(text.slice(open + 1, at)) !== undefined))) {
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
 * Options of the file commands that edit modes allow inside the workspace. `-t` names the
 * directory mv and cp write into, and every operand is then a source (`transferRead`). No
 * -L or -H for cp: a link is copied as a link, never as what it points to.
 */
const FILE_COMMANDS: Record<string, Grammar> = {
	mkdir: { short: "pv", shortValue: "m", long: ["parents", "verbose"], longValue: ["mode"] },
	touch: { short: "acmh", shortValue: "d", long: ["no-create", "no-dereference"], longValue: ["date", "time"] },
	mv: { short: "fnivuT", shortValue: "t", long: ["force", "no-clobber", "interactive", "verbose", "no-target-directory"], longOptional: ["update"], longValue: ["target-directory"] },
	cp: {
		short: "rRavpnufiPdxT",
		shortValue: "t",
		long: ["recursive", "archive", "verbose", "force", "no-clobber", "interactive", "no-dereference", "parents", "no-target-directory", "one-file-system"],
		longOptional: ["preserve", "reflink", "update"],
		longValue: ["no-preserve", "sparse", "target-directory"],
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

/** The programs that copy, move or link the places their operands name. */
export type TransferProgram = "cp" | "mv" | "ln";

/**
 * Every option GNU `cp`, `mv` and `ln` take, by how each takes its value: which words of
 * such a command are operands depends on all of them, the ones no edit mode allows included
 * (`FILE_COMMANDS` lists the ones it does). `test/transfer-grammar.test.ts` holds each list
 * against the installed programs, with the beginnings of a long option they take for it.
 */
const TRANSFER_OPTIONS: Readonly<Record<TransferProgram, Grammar>> = {
	cp: {
		short: "abdfiHLPlnpRrsTuvxZ",
		shortValue: "St",
		long: [
			"archive", "attributes-only", "copy-contents", "debug", "force", "interactive", "dereference", "no-dereference", "keep-directory-symlink", "link", "no-clobber",
			"parents", "recursive", "remove-destination", "strip-trailing-slashes", "symbolic-link", "no-target-directory", "verbose", "one-file-system", "help", "version",
		],
		longOptional: ["backup", "preserve", "reflink", "update", "context"],
		longValue: ["no-preserve", "sparse", "suffix", "target-directory"],
	},
	mv: {
		short: "bfinTuvZ",
		shortValue: "St",
		long: ["debug", "exchange", "force", "interactive", "no-clobber", "no-copy", "strip-trailing-slashes", "no-target-directory", "verbose", "context", "help", "version"],
		longOptional: ["backup", "update"],
		longValue: ["suffix", "target-directory"],
	},
	ln: {
		short: "bdFfiLnPrsTv",
		shortValue: "St",
		long: ["directory", "force", "interactive", "logical", "no-dereference", "physical", "relative", "symbolic", "no-target-directory", "verbose", "help", "version"],
		longOptional: ["backup"],
		longValue: ["suffix", "target-directory"],
	},
};

/** The options `cp`, `mv` and `ln` are read with, each with how it takes its value: what the tests hold against the installed programs. */
export function transferOptions(): { program: TransferProgram; option: string; kind: OptionKind }[] {
	return (Object.keys(TRANSFER_OPTIONS) as TransferProgram[]).flatMap((program) => {
		const grammar = TRANSFER_OPTIONS[program];
		const listed = (kind: OptionKind, options: readonly string[]) => options.map((option) => ({ program, option, kind }));
		return [
			...listed("flag", [...(grammar.short ?? "")].map((letter) => `-${letter}`)),
			...listed("value", [...(grammar.shortValue ?? "")].map((letter) => `-${letter}`)),
			...listed("flag", (grammar.long ?? []).map((name) => `--${name}`)),
			...listed("value", (grammar.longValue ?? []).map((name) => `--${name}`)),
			...listed("optional", (grammar.longOptional ?? []).map((name) => `--${name}`)),
		];
	});
}

/**
 * The words of a GNU command with each long option written in full: such a program takes any
 * beginning of the name of a long option that names one alone, and a name written in full
 * before any it begins. Undefined for a word that names no option of the grammar, or several.
 */
function longOptionsInFull(grammar: Grammar, args: readonly string[]): string[] | undefined {
	const names = [...(grammar.long ?? []), ...(grammar.longValue ?? []), ...(grammar.longOptional ?? []), ...(grammar.longEquals ?? [])];
	const full: string[] = [];
	for (let index = 0; index < args.length; index++) {
		const arg = args[index];
		if (arg === "--") return [...full, ...args.slice(index)];
		if (!arg.startsWith("--")) {
			full.push(arg);
			continue;
		}
		const equals = arg.indexOf("=");
		const written = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
		const meant = names.includes(written) ? [written] : names.filter((name) => name.startsWith(written));
		if (meant.length !== 1) return undefined;
		full.push(`--${meant[0]}${equals === -1 ? "" : arg.slice(equals)}`);
	}
	return full;
}

/** Whether a word may be the option that tells `cp` to go into folders, in a command whose options are not read: `-r`, `-R` or `-a` in a cluster, a beginning of `--recursive` or `--archive`. */
const mayTellToTakeTrees = (word: string): boolean => /^-[A-Za-z]*[rRa]/.test(word) || (word.length > 2 && ["--recursive", "--archive"].some((option) => option.startsWith(word.split("=")[0])));

/** A `cp`, an `mv` or an `ln` of a segment, as the program reads the words bash hands it: see `transferRead`. */
export interface Transfer {
	program: TransferProgram;
	/**
	 * The words that may name a place the program takes from or writes to. Where its roles are
	 * read: its operands, and the directory `-t` names. Where they are not: every word that may
	 * be an operand, the value of an option among them.
	 */
	operands: string[];
	/** Which of them the program writes, as its grammar reads the words. Undefined where they cannot be read so. */
	roles?: TransferRoles;
	/**
	 * Whether those roles are told: the words read are the ones the program is handed, in that
	 * order. Roles that are not told are what the words of the line show, a word bash expands
	 * read as the word it stands for: what such a word hides may make them others.
	 */
	told: boolean;
	/** Whether the program may take a folder with everything it holds: `mv` does, and `cp` told to go into folders, or one a word that is not read may tell to. */
	trees: boolean;
	/**
	 * The operands one of which is the last the program is handed: the place it writes, or
	 * writes into. Where the roles are read, their destination. Where a pattern stands for the
	 * destination, each name it stands for. Otherwise the last operand that is no word bash
	 * expands: such a word behind it may be no word at all.
	 */
	last: string[];
}

/** What a `cp`, an `mv` or an `ln` takes from, and the one place it writes. */
export interface TransferRoles {
	/** What is copied or moved; for `ln`, what its links are made to. */
	sources: string[];
	/** The place written: the last operand, the directory `-t` names, or the directory an `ln` given one operand alone runs in (`.`). */
	destination: string;
	/** The destination is a directory the program writes into, and nothing else: one `-t` names, or the directory of that `ln`. The last operand is either: the entry written, or a folder written into, by what stands there. */
	into: boolean;
	/** The options given, in canonical form: `-r`, `--no-target-directory`. */
	flags: ReadonlySet<string>;
	/** The suffixes given for the name under which what stood at an entry is kept (`-S`, `--suffix`): the program takes the last of them. */
	suffixes: readonly string[];
}

/**
 * The one reading of which operand a `cp`, an `mv` or an `ln` writes: whoever asks what such a
 * command takes from, writes to or puts in the place of a folder asks this. `words` are the
 * words of a segment as they are written; `passed` the same words as bash hands them to the
 * program, each pattern replaced by the names it stands for, or undefined where those cannot
 * be listed. `links` asks for the `ln` of the segment, otherwise for its `cp` or `mv`.
 * Undefined for a segment that runs none.
 *
 * The roles are read by the grammar of the program off the words it is handed, and they are
 * told only where those words are the ones read here, in the order read here:
 * - the command of the segment is the program itself, behind nothing but the reserved words
 *   bash reads in front of a command: another program in front of it, or an assignment, may
 *   hand it other words, or have it read them otherwise;
 * - the words bash passes can be listed (`passed`), none of the names a pattern stands for is
 *   an option, and the caller knows of nothing that makes the program read them otherwise
 *   (`mayBeTold`);
 * - both the words as written and as passed are of the grammar of the program;
 * - the word the destination comes from is no pattern, nor is the value of any option: bash
 *   hands the names a pattern stands for in the order of the locale, and which of them comes
 *   last, or first behind an option, is not known here;
 * - no word of the segment holds `$` or a backquote: what bash makes of such a word may be no
 *   word, several, or an option.
 * Where the last condition alone fails and the word of the destination is none bash expands,
 * the roles are still read, and not told: they are what the line shows, as every path a
 * variable hides is left to what the line shows. Where they are not read at all, every operand
 * may be the one written, and any may be taken from.
 */
export function transferRead(words: readonly string[], passed: readonly string[] | undefined, isPattern: (word: string) => boolean, links: boolean, mayBeTold = true): Transfer | undefined {
	const judged = passed ?? words;
	const at = links ? judged.findIndex((word) => /(?:^|\/)ln$/.test(word)) : commandForms(judged).some((form) => form[0] === "mv" || form[0] === "cp") ? judged.findIndex((word) => /(?:^|\/)(?:mv|cp)$/.test(word)) : -1;
	// The program inside a script the segment hands on: that script is a line of its own.
	if (at < 0) return undefined;
	const program = judged[at].slice(judged[at].lastIndexOf("/") + 1) as TransferProgram;
	const behind = judged.slice(at + 1);
	const expands = (word: string): boolean => /[$`]/.test(word);
	const expanded = words.some(expands);
	const every = pathArguments([program, ...behind]);
	const unread: Transfer = {
		program,
		operands: every,
		told: false,
		trees: program === "mv" || (program === "cp" && (passed === undefined || expanded || behind.some(mayTellToTakeTrees))),
		last: every.filter((operand) => !expands(operand)).slice(-1),
	};
	// No pattern stands in front of the command: the words in front of it are the same as written and as passed.
	if (!mayBeTold || passed === undefined || words[at] !== program || !words.slice(0, at).every((word) => RESERVED.has(word))) return unread;
	// A name a pattern stands for that starts with a dash is an option where bash puts it, which is not known here.
	if (passed.some((word) => word.startsWith("-") && !words.includes(word))) return unread;
	const grammar = TRANSFER_OPTIONS[program];
	const read = (args: readonly string[]): Parsed | undefined => {
		const full = longOptionsInFull(grammar, args);
		return full === undefined ? undefined : parse(grammar, full);
	};
	const asWritten = read(words.slice(at + 1));
	const asPassed = read(behind);
	if (asWritten === undefined || asPassed === undefined) return unread;
	const named = (parsed: Parsed): string[] => parsed.values.filter(([flag]) => flag === "-t" || flag === "--target-directory").map(([, value]) => value);
	const lastWritten = asWritten.operands[asWritten.operands.length - 1];
	// A pattern for the destination: any of the names bash makes of the patterns of the line may be the one handed last, or first behind the option.
	if (asWritten.values.some(([, value]) => isPattern(value)) || (named(asWritten).length === 0 && lastWritten !== undefined && isPattern(lastWritten))) return { ...unread, last: behind.filter((word) => !words.includes(word)) };
	const directories = named(asPassed);
	const { operands, flags } = asPassed;
	const trees = program === "mv" || (program === "cp" && (expanded || ["-r", "-R", "-a", "--recursive", "--archive"].some((flag) => flags.has(flag))));
	// A destination bash expands may be no word at all: the operand in front of it is then the one written.
	const suffixes = asPassed.values.filter(([flag]) => flag === "-S" || flag === "--suffix").map(([, value]) => value);
	const withRoles = (sources: string[], destination: string, into: boolean): Transfer =>
		expands(destination) ? unread : { program, operands: [...operands, ...directories], roles: { sources, destination, into, flags, suffixes }, told: !expanded, trees, last: [destination] };
	if (directories.length === 1 && operands.length > 0) return withRoles(operands, directories[0], true);
	// With two directories to write into, or none and no second operand, `cp` and `mv` refuse the line; an `ln` given one operand alone makes its link in the directory it runs in.
	if (directories.length > 0) return unread;
	if (operands.length >= 2) return withRoles(operands.slice(0, -1), operands[operands.length - 1], false);
	// Where a word of the line may give no operand, one operand may be none: the directory is then no place such an `ln` is known to write into.
	return program === "ln" && operands.length === 1 && !expanded ? withRoles(operands, ".", true) : unread;
}

/** The grammar of `cp` among the file commands, with the options that make it copy what a link leads to: they change what is read, never what is done to it. */
const CP_FOLLOWING_LINKS: Grammar = { ...FILE_COMMANDS.cp, short: `${FILE_COMMANDS.cp.short}LH`, long: [...(FILE_COMMANDS.cp.long ?? []), "dereference"] };

/**
 * Whether the words of a `cp` are of the grammar of the file commands, told or not to follow
 * links (`-L`, `-H`, `--dereference`): such a `cp` only reads what it copies from. Told
 * otherwise it may do more: a hard link (`-l`) is a second name for the file it is made to.
 */
export function onlyReadsWhatItCopies(words: readonly string[]): boolean {
	const [name, ...args] = words;
	return name === "cp" && parse(CP_FOLLOWING_LINKS, args) !== undefined;
}

/** The folder a path stands in, as it is written: what stands in front of its last name, the slashes that end it apart. A path made of slashes alone is the root. */
function folderOf(written: string): string {
	let end = written.length;
	while (end > 1 && written[end - 1] === "/") end--;
	const slash = written.lastIndexOf("/", end - 1);
	return slash < 0 ? "." : written.slice(0, slash) || "/";
}

/** As many operands of an `ln` whose roles are not told as are each taken for the last it is handed: the work on such a line grows with its operands, not with their pairs. Beyond, which folder its links are made in is not listed. */
export const MOST_LAST_OPERANDS_OF_A_LINK = 16;

/**
 * For an `ln` that makes symbolic links: the texts it is given, and the folders a link may be
 * made in. The text of such a link is read by the kernel from the folder of the link, not from
 * the directory the command runs in. Undefined for any other command, and for `ln -r`, which is
 * given a place as any command is and works the text out by itself. Where the roles of the
 * `ln` are not read, every operand may be a text, and a link may be made in the directory
 * the command runs in, or in each operand that may be the last it is handed and the folder
 * that one stands in (`Transfer.last`, `MOST_LAST_OPERANDS_OF_A_LINK` of them).
 */
export function linkTargets(link: Transfer | undefined): { targets: string[]; folders: string[] } | undefined {
	if (link === undefined || link.program !== "ln" || link.operands.length === 0) return undefined;
	const { roles, operands } = link;
	if (roles === undefined) {
		const last = link.last.slice(0, MOST_LAST_OPERANDS_OF_A_LINK);
		return { targets: operands, folders: [...new Set([".", ...last, ...last.map(folderOf)])] };
	}
	const { flags, sources, destination, into } = roles;
	if (!(flags.has("-s") || flags.has("--symbolic")) || flags.has("-r") || flags.has("--relative")) return undefined;
	// The last operand is the link, or a folder the links are made in.
	return { targets: sources, folders: into ? [destination] : [destination, folderOf(destination)] };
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
/** What stands right in front of the parenthesis of an array literal: a name and `=` or `+=`, nothing behind them. */
const ARRAY_NAME = /^[A-Za-z_][A-Za-z0-9_]*\+?=$/;
const RESERVED = new Set(["!", "if", "then", "elif", "else", "do", "while", "until", "{"]);
/** The reserved words behind which bash still reads a reserved word: the ones that start no command of their own, or end one. */
const STARTS_NO_COMMAND = new Set([...RESERVED, "}", "done", "esac", "fi", "time", "coproc", "function"]);
/** The reserved words that open a loop: its commands run as many times as the loop goes round. */
const LOOPS = new Set(["for", "select", "while", "until"]);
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
	"busybox", "toybox",
]);
/** The names of the programs that run the command given in their arguments. */
export function wrappers(): string[] {
	return [...WRAPPERS];
}

/**
 * Programs that run the command they are given more than once, and wait for it. `find` does
 * with each program it is told to run: it hands them the words written and what it found, so a
 * find that runs programs of the tables alone, each in an invocation that only reads, changes
 * nothing from one run to the next.
 */
const RUNS_AGAIN = new Set(["watch", "xargs", "parallel"]);
/** The name a word gives a program: what stands behind its last slash. */
const programNamed = (word: string): string => word.slice(word.lastIndexOf("/") + 1);
/** Whether one of the options a wrapper reads in front of the program it runs, from `from` up to the first word that is none, is one of a kind. */
const toldInFront = (words: readonly string[], from: number, is: (word: string) => boolean): boolean => {
	for (let at = from; at < words.length && words[at] !== "--" && words[at].startsWith("-"); at++) if (is(words[at])) return true;
	return false;
};
/** Whether a word is a long option as getopt reads it: the name, or a start of it of at least `least` characters that no other option of the program shares. */
const longOption = (word: string, name: string, least: number): boolean => word.length >= least && (name.startsWith(word) || word.startsWith(`${name}=`));
/**
 * Programs that may return before the command they started has ended, each with what its
 * words say of it. `setsid` starts its program in a process of its own when told to (`-f`),
 * and whenever it leads a process group: it waits only when told to (`-w`). `sudo` leaves its
 * command in the background with `-b`; which of its words is that command is not read, so the
 * option counts wherever it stands. `systemd-run` hands its command to the service manager and
 * returns once it has started, unless told to wait or to run it itself (`--wait`, `--scope`).
 * `timeout` ends the program it started when the time is out, and returns: what that program
 * started may still run, so a timeout over a program that runs another is one: a wrapper, or a
 * `find` told to run a program. `parallel` leaves its command in the background when used as
 * a semaphore; which of its words make it one is not read, so it always counts.
 */
/**
 * The programs that start their command in a process of its own rather than exec it: told
 * `--foreground`, `timeout` ends the program it started and leaves what that one forked running.
 */
const FORKS_ITS_COMMAND: ReadonlySet<string> = new Set([...SHELLS, "xargs", "find", "watch", "parallel"]);
/** The signal `timeout` is told to send: `-s NAME`, `-sNAME`, `--signal=NAME`, or `--signal NAME`. */
const signalOfTimeout = (options: readonly string[]): string | undefined => {
	for (let at = 0; at < options.length; at++) {
		const option = options[at];
		if (option === "-s" || option === "--signal") return options[at + 1];
		if (option.startsWith("--signal=")) return option.slice("--signal=".length);
		const attached = /^-[A-Za-z]*s([A-Za-z0-9]+)$/.exec(option);
		if (attached !== null) return attached[1];
	}
	return undefined;
};
/**
 * The options of a `timeout` and the command behind its duration, read off its words from `from`:
 * `-k`, `-s`, `--kill-after` and `--signal` take a word of their own.
 */
const partsOfTimeout = (words: readonly string[], from: number): { options: string[]; command: string[] } | undefined => {
	const options: string[] = [];
	let at = from;
	while (at < words.length) {
		const word = words[at];
		if (word === "--") {
			at++;
			break;
		}
		if (!word.startsWith("-") || word === "-") break;
		options.push(word);
		const takesTheNext = /^-[A-Za-z]*[ks]$/.test(word) || word === "--signal" || word === "--kill-after";
		if (takesTheNext) options.push(words[at + 1] ?? "");
		at += takesTheNext ? 2 : 1;
	}
	// The word at `at` is the duration, which timeout reads.
	return at >= words.length ? undefined : { options, command: words.slice(at + 1) };
};
const RETURNS_EARLY: Readonly<Record<string, (words: readonly string[], from: number) => boolean>> = {
	parallel: () => true,
	timeout: (words, from) => {
		const parts = partsOfTimeout(words, from);
		if (parts === undefined) return false;
		// With `--foreground` timeout ends the program it started and no other: one that forked its command leaves it running.
		if (parts.options.some((option) => longOption(option, "--foreground", 4))) return parts.command.some((word) => FORKS_ITS_COMMAND.has(programNamed(word)));
		// Group signalling is not a join of watch's repeated children. Keep a following command unordered with them.
		if (parts.command.some((word) => programNamed(word) === "watch")) return true;
		// Escaped groups and ignored signals can also leave descendants running.
		if (parts.command.some((word) => programNamed(word) === "setsid")) return true;
		return /^(?:HUP|SIGHUP|1)$/i.test(signalOfTimeout(parts.options) ?? "") && parts.command.some((word) => programNamed(word) === "nohup");
	},
	setsid: (words, from) => !toldInFront(words, from, (word) => /^-[A-Za-z]*w/.test(word) || longOption(word, "--wait", 3)),
	sudo: (words, from) => words.some((word, at) => at >= from && (/^-[A-Za-z]*b/.test(word) || longOption(word, "--background", 4))),
	"systemd-run": (words, from) => !toldInFront(words, from, (word) => longOption(word, "--wait", 4) || longOption(word, "--scope", 4)),
};

/**
 * When a segment runs the command it is given, where that is not once and before the segment
 * ends: more than once (`RUNS_AGAIN`, a `find` told to run a program that may change the
 * files), or beside what is written behind the segment (`RETURNS_EARLY`). The program is the
 * command of the segment; behind a wrapper, any of its words may be the program that wrapper
 * runs. The first `find` among them reads every command told behind it, and the first `sudo`
 * every word behind it: a second one adds nothing.
 */
function whenItRuns(words: readonly string[]): { again: boolean; beside: boolean } {
	let start = 0;
	while (start < words.length && (ASSIGNMENT.test(words[start]) || RESERVED.has(words[start]))) start++;
	const runs = { again: false, beside: false };
	if (start >= words.length) return runs;
	const end = WRAPPERS.has(programNamed(words[start])) ? words.length : start + 1;
	const read = new Set<string>();
	for (let at = start; at < end; at++) {
		const program = programNamed(words[at]);
		if (RUNS_AGAIN.has(program)) runs.again = true;
		if ((program === "find" || program === "sudo") && read.has(program)) continue;
		read.add(program);
		if (program === "find" && runByFind(words, at).some((run) => !isReadOnlyInvocation(run))) runs.again = true;
		if (Object.hasOwn(RETURNS_EARLY, program) && RETURNS_EARLY[program](words, at + 1)) runs.beside = true;
	}
	return runs;
}

/**
 * The grammar of a program that runs another, as GNU coreutils has it: the options it reads in
 * front of the program it runs (the ones that take no value, and the ones that take one attached
 * or in the next word), read up to its first operand or to `--`; what it reads between those
 * options and the program it runs; and the options whose value is a command line it runs in
 * front of its operands, behind which no operand is that program.
 */
interface WrapperGrammar {
	options: Grammar;
	/** The operands it reads in front of the program it runs, and how many at most. */
	inFront?: { is: RegExp; most?: number };
	runsItsValue?: { short: string; long: readonly string[] };
}

/** A duration timeout reads in front of the program it runs: `10`, `1.5`, `5s`. */
const A_DURATION = /^[0-9]+(?:\.[0-9]+)?[smhd]?$/;

/**
 * The programs that run another whose grammar is held: each says which word is the program it
 * runs. `test/grammar-parity.test.ts` runs each option, and the word each line is cut at, against
 * the installed program.
 */
const WRAPPER_GRAMMARS: Readonly<Record<string, WrapperGrammar>> = {
	env: {
		options: { short: "i0v", shortValue: "uCS", long: ["ignore-environment", "null", "debug", "list-signal-handling"], longValue: ["unset", "chdir", "split-string"], longOptional: ["block-signal", "default-signal", "ignore-signal"] },
		inFront: { is: ASSIGNMENT },
		runsItsValue: { short: "S", long: ["split-string"] },
	},
	stdbuf: { options: { shortValue: "ioe", longValue: ["input", "output", "error"] } },
	nice: { options: { shortValue: "n", longValue: ["adjustment"], numeric: true } },
	timeout: { options: { short: "v", shortValue: "ks", long: ["preserve-status", "foreground", "verbose"], longValue: ["kill-after", "signal"] }, inFront: { is: A_DURATION, most: 1 } },
};

/** The options of the programs that run another that a grammar is held for: see `WRAPPER_GRAMMARS`. */
export function wrapperOptions(): { command: string[]; option: string; kind: OptionKind }[] {
	return Object.entries(WRAPPER_GRAMMARS).flatMap(([name, { options: grammar }]) => [
		...[...(grammar.short ?? "")].map((letter) => ({ command: [name], option: `-${letter}`, kind: "flag" as const })),
		...[...(grammar.shortValue ?? "")].map((letter) => ({ command: [name], option: `-${letter}`, kind: "value" as const })),
		...(grammar.long ?? []).map((option) => ({ command: [name], option: `--${option}`, kind: "flag" as const })),
		...(grammar.longValue ?? []).map((option) => ({ command: [name], option: `--${option}`, kind: "value" as const })),
		...(grammar.longOptional ?? []).map((option) => ({ command: [name], option: `--${option}`, kind: "optional" as const })),
	]);
}

/**
 * How many words behind it one of the options of a program that runs another takes, by its
 * grammar: none for a flag or a value attached to it, one for a value in the next word. A cluster
 * of short flags gives its value to the first letter that takes one: the rest of the word, or the
 * next word when that letter ends it. Undefined where the grammar cannot tell (an option it does
 * not hold, an abbreviation of a long one among them, which may be any of the options it begins)
 * and where the value is a command line the program runs: which word is the program it runs is
 * then not known.
 */
function wordsTakenBy(wrapper: WrapperGrammar, option: string): 0 | 1 | undefined {
	const grammar = wrapper.options;
	const runs = wrapper.runsItsValue;
	if (option.startsWith("--")) {
		const name = option.slice(2).split("=")[0];
		if ((runs?.long ?? []).includes(name)) return undefined;
		if ((grammar.long ?? []).includes(name) || (grammar.longOptional ?? []).includes(name)) return 0;
		if ((grammar.longValue ?? []).includes(name)) return option.includes("=") ? 0 : 1;
		return undefined;
	}
	if (grammar.numeric === true && /^-[0-9]+$/.test(option)) return 0;
	for (let at = 1; at < option.length; at++) {
		if ((runs?.short ?? "").includes(option[at])) return undefined;
		if ((grammar.shortValue ?? "").includes(option[at])) return at === option.length - 1 ? 1 : 0;
		if (!(grammar.short ?? "").includes(option[at])) return undefined;
	}
	return 0;
}

/**
 * Whether the words of a command are those of a program that reads every operand it is given
 * and starts none of them: an invocation of the read-only tables, or sed read by its grammar
 * (`filesOfSed`), whose operands are files it reads. What a sed script runs by its `e` command
 * is not read, here as for a sed that runs alone.
 */
function readsItsOperands(words: readonly string[]): boolean {
	return isReadOnlyInvocation(words) || (words[0] === "sed" && filesOfSed(words.slice(1)) !== undefined);
}

/**
 * Whether one word may stand for any number of them once bash has expanded it: a substitution
 * outside quotes (`$name`, `$(…)`, a backquote) may be empty or hold blanks bash splits at, an
 * unquoted glob may name several files, an unquoted brace list is several words, and `"$@"` or
 * `"${name[@]}"` are several words wherever they stand. What quotes and escapes hold is one
 * word whatever it expands to: `'$X'`, `"\$X"`, `\*`, `"$*"`, `"$name"`, `$(…)` and `$'a b'`
 * stay one. The cut behind a program that runs another is refused where a word its grammar
 * consumed may change the count: which word is the one it runs is then not the word as written.
 * The bracket and brace rules are bash's own, read as `mayHoldAPattern` and the tokenizer read
 * them: a `[` is a pattern only once a `]` follows it before the next slash, and a brace list
 * needs a `,` or `..` behind its `{`.
 */
function mayChangeTheWordCount(word: string): boolean {
	let quote: "'" | '"' | undefined;
	for (let at = 0; at < word.length; at++) {
		const character = word[at];
		if (quote === undefined && character === "\\") { at++; continue; }
		if (quote === undefined && (character === "'" || character === '"')) { quote = character; continue; }
		if (quote === "'") continue;
		if (quote === '"' && character === "\\" && /[$`"\\]/.test(word[at + 1] ?? "")) { at++; continue; }
		if (quote === '"' && character === '"') { quote = undefined; continue; }
		if (quote === undefined && character === "`") return true;
		if (character === "$") {
			if (quote === '"') {
				if (word[at + 1] === "@" || word[at + 1] === "`") return true;
				if (word[at + 1] === "{") {
					const closing = word.indexOf("}", at);
					if (closing === -1) return false;
					if (word.slice(at, closing + 1).endsWith("[@]}")) return true;
					at = closing;
				}
				continue;
			}
			// `$'…'` and `$"…"` are quoted words of their own: one word, whatever they hold.
			if (word[at + 1] === "'" || word[at + 1] === '"') { quote = word[at + 1] as "'" | '"'; at++; continue; }
			return true;
		}
		if (quote !== undefined) continue;
		if (character === "*" || character === "?") return true;
		if (character === "[") {
			const closing = word.indexOf("]", at);
			if (closing !== -1 && !word.slice(at, closing).includes("/")) return true;
			continue;
		}
		if (character === "{") {
			const closing = word.indexOf("}", at);
			if (closing !== -1) {
				const inside = word.slice(at + 1, closing);
				if (inside.includes(",") || inside.includes("..")) return true;
				at = closing;
			}
		}
	}
	return false;
}

/**
 * Where a program that reads its operands stands behind a program that runs another, as the
 * command that one runs: the index of its word, behind which every word is an operand it reads
 * (`readsItsOperands` of the words from there). Only behind a program whose grammar is held
 * (`WRAPPER_GRAMMARS`), named as the PATH finds it, and only at the word its grammar says is the
 * program it runs: behind its options, read up to its first operand or to `--`, and what it reads
 * in front of the program. Undefined anywhere else: behind another program that runs another,
 * whose first operand may be a lock, a mask, a folder or a line it joins with the words behind;
 * behind a file of that name; behind an option the grammar cannot tell the words of, or whose
 * value is the command line it runs (`wordsTakenBy`); wherever a word the grammar consumed
 * may expand to any number of words (`mayChangeTheWordCount`): bash then runs another word than
 * the one the cut stands at; and where `ours` says the name the PATH finds under the wrapper's
 * is a file of the workspace, whoever wrote that folder chose what runs behind the name — the
 * grammar is the installed program's to hold only for the machine's own.
 */
export function readerBehindAWrapper(words: readonly string[], ours?: (name: string) => boolean): number | undefined {
	let start = 0;
	while (start < words.length && (ASSIGNMENT.test(words[start]) || RESERVED.has(words[start]))) start++;
	const wrapper = start < words.length && Object.hasOwn(WRAPPER_GRAMMARS, words[start]) ? WRAPPER_GRAMMARS[words[start]] : undefined;
	if (wrapper === undefined) return undefined;
	if (ours !== undefined && ours(words[start])) return undefined;
	let at = start + 1;
	for (; at < words.length && words[at].startsWith("-") && words[at] !== "-"; at++) {
		if (words[at] === "--") {
			at++;
			break;
		}
		const taken = wordsTakenBy(wrapper, words[at]);
		if (taken === undefined) return undefined;
		at += taken;
	}
	// Without its duration timeout runs nothing: a cut at the word that stands there starts nothing either.
	const inFront = wrapper.inFront;
	const first = at;
	while (inFront !== undefined && at < words.length && at - first !== inFront.most && inFront.is.test(words[at])) at++;
	for (let consumed = start + 1; consumed < at; consumed++) if (mayChangeTheWordCount(words[consumed])) return undefined;
	return at < words.length && readsItsOperands(words.slice(at)) ? at : undefined;
}

/** A rule names a command by its first words; a form keeps no more than this many. A command `find` is told to run is kept whole. */
const FORM_WORDS = 16;
/** A word holds a command line when bash, reading it as one, would end a word inside it. */
const HOLDS_A_COMMAND_LINE = WORD_END;
/** pi's npm package: a runner told to fetch it, or a file of it given to an interpreter, runs pi. */
const PI_PACKAGE = "pi-coding-agent";
/** A file inside that package, as an interpreter is handed it. */
const PI_PACKAGE_FILE = /(?:^|\/)pi-coding-agent\/./;
/**
 * Programs named as a shell is that hand the line they are given to a shell of another
 * machine: the files that line names are not the ones a rule here covers.
 */
const REMOTE_SHELLS = new Set(["ssh", "rsh", "slogin", "mosh", "autossh"]);
/** A program named by a link bash follows and this cannot: bash's own image, a descriptor it holds. */
const UNNAMED_PROGRAM = /^\/(?:proc|dev\/fd)\//;

/**
 * Whether the name of a program is one a shell goes by. The list of shells is not closed
 * (`rbash`, a shell built into busybox, one installed under a name of its own): a name that
 * ends as theirs do is taken for one. A word that holds a blank is no name of a program.
 */
function namesAShell(name: string): boolean {
	// A name with an extension (`./scripts/release.sh`) is a script of the project: what it is given is its own.
	return !HOLDS_A_COMMAND_LINE.test(name) && /(?:^|\/)[^./]*sh$/.test(name) && !REMOTE_SHELLS.has(name);
}

/** Whether a command is a shell under any name: one of the words where its program may stand goes by a shell's name, or is a link this cannot follow. */
function mayBeAShell(words: readonly string[]): boolean {
	// The program of the command goes by a shell's name, or is a link this cannot follow.
	const program = words.find((word) => !ASSIGNMENT.test(word));
	if ((program !== undefined && namesAShell(program)) || words.some((word) => UNNAMED_PROGRAM.test(word))) return true;
	// Further on, a word where a program may stand is a shell this knows by name, or one that ends as a
	// shell's name does and is used as one: handed a line with `-c`, or left to read its input. Elsewhere
	// such a word is an argument (`npx vsce publish -m …`, `git stash push -m …`).
	return commandForms(words).some((form) => SHELLS.has(form[0]) || (namesAShell(form[0]) && (form.length === 1 || /^-[A-Za-z]*c$/.test(form[1]))));
}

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
 * a blank is not a path to a program and is kept whole. pi is pi under the names it is
 * fetched and started by, and the carrier's own words are taken off what it hands pi.
 */
function formAt(words: readonly string[], index: number): string[] {
	const head = words[index];
	const name = /[ \t\n]/.test(head) ? head : head.slice(head.lastIndexOf("/") + 1);
	// A package a runner is told to fetch, a file of one given to an interpreter, is pi: a rule
	// on pi's own commands covers it as it covers pi.
	if (name === PI_PACKAGE || (name !== head && PI_PACKAGE_FILE.test(head))) return ["pi", ...words.slice(index + 1, index + FORM_WORDS)];
	if (name === CARRIER_PROGRAM) {
		const command = carrierCommand(words.slice(index + 1));
		return "pi" in command ? ["pi", ...command.pi.slice(0, FORM_WORDS - 1)] : [CARRIER_PROGRAM, ...command.own.slice(0, FORM_WORDS - 1)];
	}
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
 *
 * A rule on a command reads every word behind a wrapper, whatever the wrapper does with it.
 * Asked for the forms a segment starts a program by (`started`), bash's `command` told to say
 * what a name is gives its own form alone, here and in a command line an argument holds: the
 * names behind it are looked up and printed, and none is run.
 */
export function commandForms(words: readonly string[], depth = 0, started = false): string[][] {
	let start = 0;
	while (start < words.length && (ASSIGNMENT.test(words[start]) || RESERVED.has(words[start]))) start++;
	if (start >= words.length) return [];
	const forms = [formAt(words, start)];
	// What `find` is told to run is a command of the segment, with the forms of its own.
	const told = (index: number): string[][] => (depth < MAX_DEPTH ? runByFind(words, index).flatMap((run) => commandForms(run, depth + 1, started)) : []);
	if (forms[0][0] === "find") forms.push(...told(start));
	if (!WRAPPERS.has(forms[0][0]) || (started && onlySaysWhatANameIs(words))) return forms;
	// Behind a wrapper, the first find reads every command told behind it: a second one adds none.
	let find = false;
	for (let index = start + 1; index < words.length; index++) {
		if (ASSIGNMENT.test(words[index])) continue;
		const form = formAt(words, index);
		forms.push(form);
		if (form[0] === "find" && !find) {
			find = true;
			forms.push(...told(index));
		}
		if (depth < MAX_DEPTH && HOLDS_A_COMMAND_LINE.test(words[index])) {
			for (const nested of analyzeBash(words[index]).segments) forms.push(...commandForms(nested, depth + 1, started));
		}
	}
	return forms;
}

/** The words that open a block and run no command by themselves: each binds a name to words, or picks a branch by one. */
const OPENS_A_BLOCK = new Set(["for", "select", "case"]);
/** The words that end a block: each stands alone where a command may start. */
const ENDS_A_BLOCK = new Set(["done", "fi", "esac"]);

/**
 * The command a segment runs: its words behind the reserved words bash reads in front of a
 * command (`do`, `then`, `else`, `elif`, `if`, `while`, `until`, `!`, `{`, `time` with its
 * options, `function NAME`). Empty where the segment runs none by itself: the header of a
 * `for`, a `select` or a `case`, the word that ends a block, or such reserved words alone.
 */
export function commandBehindReservedWords(words: readonly string[]): readonly string[] {
	let start = words[0] === "function" ? Math.min(2, words.length) : 0;
	for (;;) {
		// bash reads a reserved word behind `coproc`, as behind `time`: the words after it are the command the job runs.
		if (words[start] === "coproc") start++;
		else if (RESERVED.has(words[start])) start++;
		else if (words[start] === "time") {
			start++;
			while (words[start] === "-p" || words[start] === "--") start++;
		} else break;
	}
	const command = words.slice(start);
	return OPENS_A_BLOCK.has(command[0]) || (command.length === 1 && ENDS_A_BLOCK.has(command[0])) ? [] : command;
}

/**
 * The builtins of bash, beside the names of the read-only table, that open no file to write
 * and start nothing, whatever they are given: what ends a loop or a function, what waits for
 * a job, what does nothing, what binds names to a line of its input, what tests a file or
 * compares two words, what works a number out, and what declares a variable or takes one
 * away. No other one is listed from memory: `test/changes-no-file.test.ts` runs each of them
 * in both bash and looks for a file written. None changes which program a name of the line
 * runs, nor what a pattern of the line stands for: `hash`, `enable`, `alias`, `set` and
 * `shopt` write no file either, and a read behind one of them is no read of the files as
 * they stand.
 */
export const BUILTINS_THAT_CHANGE_NO_FILE: ReadonlySet<string> = new Set([
	":", "true", "false", "break", "continue", "wait", "shift", "return", "read", "[", "test", "let", "unset", "export", "declare", "typeset", "local", "readonly",
]);

/**
 * Whether what a segment runs changes no file by itself, as its words alone tell: it runs no
 * command (a header, the end of a block, assignments alone), or a builtin of
 * `BUILTINS_THAT_CHANGE_NO_FILE`, behind the assignments made for the time it runs, or bash's
 * `command` told to say what a name is. `read` told which descriptor to read from (`-u`) is
 * not taken for one. A redirection that stands with such a segment writes all the same: that
 * is the caller's to know, the analysis hands the redirections of a line apart from its
 * commands. So are the commands inside a substitution among its words, each a segment of its
 * own, and the ones in a text bash works a number out of (`test -v 'a[$(…)]'`), which
 * `evaluatedLate` reads.
 */
export function runsNothingThatWrites(words: readonly string[]): boolean {
	const command = commandBehindReservedWords(words);
	// What stands in front of a builtin as NAME=value is set for the time it runs: `IFS= read -r line`.
	const at = command.findIndex((word) => !ASSIGNMENT.test(word));
	if (at < 0) return true;
	if (onlySaysWhatANameIs(command.slice(at))) return true;
	return BUILTINS_THAT_CHANGE_NO_FILE.has(command[at]) && !(command[at] === "read" && command.slice(at + 1).some((word) => /^-[A-Za-z]*u/.test(word)));
}

/** The words behind which `find` names a program it starts. */
export const FIND_RUNS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
/** The options `find` takes in front of its starting points, and the one of them that takes a value. */
const FIND_OPTIONS = /^-(?:[HLP]|O[0-9]*)$/;

/** The options of `xargs` that take their value in the next word, and the ones that take it attached. */
const XARGS_VALUE_NEXT = new Set(["-E", "-d", "-I", "-L", "-n", "-P", "-s", "-a"]);
const XARGS_VALUE_ATTACHED = /^-[EdILnPsa].+/;
const XARGS_TAKES_NOTHING = new Set(["-0", "-r", "-t", "-x", "-p", "--null", "--no-run-if-empty", "--verbose", "--exit", "--interactive", "--open-tty"]);

/**
 * The command an `xargs` (or a `parallel`) that stands at `at` among the words of a segment
 * runs, with the words it is handed from its input in the places they take: appended to the
 * command, or put where the string of `-I` stands in one of its words. Every one of the words
 * it is handed may name a file; one that stands where the command's destination is makes that
 * place a destination this does not know, which is asked about and never refused.
 */
export function runByXargs(words: readonly string[], at: number, handed: readonly string[]): string[][] {
	let next = at + 1;
	let replace: string | undefined;
	while (next < words.length) {
		const word = words[next];
		if (word === "--") {
			next++;
			break;
		}
		if (XARGS_TAKES_NOTHING.has(word)) {
			next++;
			continue;
		}
		if (/^-I/.test(word)) {
			replace = word === "-I" ? words[next + 1] ?? "" : word.slice(2);
			next += word === "-I" ? 2 : 1;
			continue;
		}
		if (XARGS_VALUE_NEXT.has(word)) {
			next += 2;
			continue;
		}
		if (XARGS_VALUE_ATTACHED.test(word)) {
			next++;
			continue;
		}
		if (word.startsWith("-") && word !== "-") {
			next++;
			continue;
		}
		break;
	}
	// The command xargs runs: what stands behind its options, `echo` where it runs none.
	const command = words.slice(next);
	if (command.length === 0) return [];
	if (replace !== undefined) {
		// Each word of the command that holds the string of `-I` is run once for each word handed, in its place.
		const fed = handed.length > 0 ? handed : [UNKNOWN_COMMAND];
		return fed.map((one) => command.map((word) => (word.includes(replace) ? word.split(replace).join(one) : word)));
	}
	// A word this does not know where the command's destination stands: the place is one this cannot tell, which is asked about.
	return [[...command, ...(handed.length > 0 ? handed : [UNKNOWN_COMMAND])]];
}

/**
 * The commands a `find` that stands at `at` among the words of a segment is told to run, one
 * for each `-exec`, `-execdir`, `-ok` and `-okdir`: the words up to the `;` that ends it, or to
 * the `+` behind a `{}`. Neither is a word of the command. `{}` stands for what find found,
 * which starts with one of its starting points: each of them is put in its place, as a word
 * of its own or inside one. A command with no end is one find refuses: its words are kept.
 */
export function runByFind(words: readonly string[], at: number): string[][] {
	const { starts, runs } = findStartsAndRuns(words, at);
	return runs.map((run) => run.flatMap((word) => (word.includes("{}") ? starts.map((point) => word.replaceAll("{}", point)) : [word])));
}

/**
 * The starting points of a `find` that stands at `at` among the words of a segment, `.` where
 * none is written, and the commands it is told to run as they are written, `{}` in the place
 * of what it finds: see `runByFind`. `listed` says that it reads its starting points from a list
 * (`-files0-from`), a word of its expression outside the commands it is told to run: what that
 * list holds is not read.
 */
export function findStartsAndRuns(words: readonly string[], at: number): { starts: string[]; runs: string[][]; listed: boolean } {
	let next = at + 1;
	while (next < words.length && (FIND_OPTIONS.test(words[next]) || words[next] === "-D")) next += words[next] === "-D" ? 2 : 1;
	const starts: string[] = [];
	for (; next < words.length && !/^[-(!,)]/.test(words[next]); next++) starts.push(words[next]);
	if (starts.length === 0) starts.push(".");
	const runs: string[][] = [];
	let listed = false;
	for (; next < words.length; next++) {
		listed ||= words[next] === "-files0-from";
		if (!FIND_RUNS.has(words[next])) continue;
		let end = next + 1;
		while (end < words.length && words[end] !== ";" && !(words[end] === "+" && words[end - 1] === "{}" && end - 1 > next)) end++;
		runs.push(words.slice(next + 1, end));
		next = end;
	}
	return { starts, runs: runs.filter((run) => run.length > 0), listed };
}

/**
 * The names of the tables that some machines hold as a script, each with the names that
 * script starts in its turn: the shell that runs it looks those up in the PATH again. GNU
 * grep installs `egrep` and `fgrep` as scripts that start `grep`; Debian's `which` is a script
 * that starts nothing.
 */
export const STARTED_BY_A_SCRIPT_OF_THE_TABLES: Readonly<Record<string, readonly string[]>> = { egrep: ["grep"], fgrep: ["grep"], which: [] };

/**
 * The words of a segment that name a program it starts, as they are written: the command
 * itself, behind a wrapper every word that may be the command it runs (the words
 * `commandForms` reads, a command line held in one of them included), and what `find` is told
 * to run. `byBash` says that bash itself reads the word as a command: a builtin of bash under
 * that name is then no program. Behind a wrapper the word is taken for a program whatever the
 * wrapper is: `env` and `xargs` start the file the PATH holds under a name bash has a builtin for.
 * `byAProgram` says that a program other than bash looks the word up, which reads an entry of
 * the PATH as execvp does: what a program that is no shell and no word of bash's own is given
 * to run. A name some machines hold as a script comes with the names that script starts.
 */
export function startedWords(words: readonly string[], depth = 0): StartedWord[] {
	return namedToStart(words, depth).flatMap((started) => {
		// Named by a path, the script is the same one: what it starts is still looked up by name.
		const name = started.word.slice(started.word.lastIndexOf("/") + 1);
		return [started, ...(Object.hasOwn(STARTED_BY_A_SCRIPT_OF_THE_TABLES, name) ? STARTED_BY_A_SCRIPT_OF_THE_TABLES[name] : []).map((word) => ({ word, byBash: false }))];
	});
}

/** A word of a segment that names a program it starts: see `startedWords`. */
export interface StartedWord {
	word: string;
	byBash: boolean;
	byAProgram?: boolean;
	/** bash is told to find the word in its standard PATH (`command -p`): the PATH of the session is not asked for it, and what the program it names starts by itself still is. */
	standard?: boolean;
	/**
	 * An interpreter reads the file this word names as a script: a regular file is enough, and a
	 * shell or `node` opens a name without a slash from the directory it runs in.
	 */
	asScript?: true;
}

/**
 * The program a word that names a started program stands for, as a command form names it
 * (`formAt`): its base name, and `git` for one of git's own `git-<subcommand>` programs,
 * which is git under another name. Whoever asks what a started program does by itself asks
 * for it under this name.
 */
export function programOf(word: string): string {
	return formAt([word], 0)[0];
}

/** The builtins of bash a line turns off: their names, or every one where which of them cannot be read off the line. */
export type BuiltinsOff = ReadonlySet<string> | "any";

/**
 * Whether bash runs a command word by itself, and asks no PATH for it: one of its reserved
 * words, or one of its builtins unless the line turns that one off (`builtinsTurnedOff`).
 * The one answer to "is this name looked up", for the command a line starts and for the
 * words that may be one.
 */
export function ranByBashItself(word: string, off: BuiltinsOff): boolean {
	return BASH_RESERVED_WORDS.has(word) || (BASH_BUILTINS.has(word) && off !== "any" && !off.has(word));
}

/**
 * The builtins of bash a line turns off (`enable -n NAME`, the option alone or in a cluster):
 * such a name is then looked up in the PATH as any other. Read off every command the line may
 * run, behind a wrapper and in a command line a word holds. Any builtin where the names are
 * not on the line: a word bash expands, a pattern.
 */
export function builtinsTurnedOff(lines: readonly (readonly string[])[]): BuiltinsOff {
	const names = new Set<string>();
	for (const form of lines.flatMap((words) => commandForms(words))) {
		if (form[0] !== "enable" || !form.slice(1).some((word) => /^-[A-Za-z]*n/.test(word))) continue;
		for (const word of form.slice(1)) {
			if (word.startsWith("-")) continue;
			if (/[$`*?[]/.test(word)) return "any";
			names.add(word);
		}
	}
	return names;
}

/**
 * The builtins of bash that start no program, whatever words they are given: none of their
 * words is a command bash or another program runs. A list, and no rule over `BASH_BUILTINS`:
 * `command`, `builtin`, `exec`, `eval`, `trap`, `source` and `.` run what they are given,
 * `mapfile` and `jobs` have an option that does, `set` hands its words to a later `"$@"`,
 * and `enable`, `hash` and `alias` change what a name runs. `test/looked-up-names.test.ts`
 * runs each of the list in both bash, with a program of the PATH under the name of every word.
 */
export const BUILTINS_THAT_START_NOTHING: ReadonlySet<string> = new Set([":", "[", "cd", "echo", "false", "popd", "printf", "pushd", "pwd", "read", "test", "true", "type"]);
/** A line that turns no builtin of bash off. */
const NO_BUILTIN: BuiltinsOff = new Set();

/** The words of bash's own behind which bash itself looks up the command they are given. */
const BASH_LOOKS_UP = new Set(["command", "builtin", "exec", "eval", "trap", "time", "coproc"]);

/**
 * Whether a segment is bash's `command` told to say what a name is (`-v`, `-V`, alone or in a
 * cluster of its options): it then starts nothing, whatever names follow. Told to run a name,
 * it starts it.
 */
export function onlySaysWhatANameIs(words: readonly string[]): boolean {
	let start = 0;
	while (start < words.length && (ASSIGNMENT.test(words[start]) || RESERVED.has(words[start]))) start++;
	if (words[start] !== "command") return false;
	for (const word of words.slice(start + 1)) {
		if (word === "--" || word === "-" || !word.startsWith("-")) return false;
		if (/^-[A-Za-z]*[vV]/.test(word)) return true;
	}
	return false;
}

/**
 * For bash's `command` and `builtin` told to run a command: where that command starts among
 * the words, behind their options, and whether bash is told to find it in its standard PATH
 * (`command -p`). bash reads the command as it reads any, the functions of the line apart: a
 * builtin of its own stays one, and any other name is looked up. With `-p` bash finds the
 * name in the folders of the machine's standard utilities, whatever the PATH of the session
 * holds; what that command starts in its turn is looked up in the PATH it inherits. Undefined
 * for any other segment, and where no command follows.
 */
function lookedUpInTheStandardPath(words: readonly string[], start: number): { at: number; standard: boolean } | undefined {
	if (words[start] !== "command" && words[start] !== "builtin") return undefined;
	let standard = false;
	for (let index = start + 1; index < words.length; index++) {
		const word = words[index];
		if (word === "--") return index + 1 < words.length ? { at: index + 1, standard } : undefined;
		if (word === "-" || !word.startsWith("-")) return { at: index, standard };
		if (words[start] === "command" && /^-[A-Za-z]*p/.test(word)) standard = true;
	}
	return undefined;
}

/**
 * The words of a segment that may be a command it runs through the PATH of the session, where
 * which of them is cannot be told. All of them where the command of the segment is a program
 * this does not know, or a word bash expands: any word may be the command it runs. None for a
 * builtin of bash that starts nothing whatever it is given (`BUILTINS_THAT_START_NOTHING`),
 * which bash runs by itself (`ranByBashItself`), and for bash's `command` told to say what a
 * name is. Behind bash's `command` and `builtin`, the command they are given is read the same
 * way, and is left out where bash is told to find it in its standard PATH. `off` are the
 * builtins the line turns off: each is then a name like any other.
 */
export function wordsThatMayBeStarted(words: readonly string[], off: BuiltinsOff = NO_BUILTIN, standard = false): readonly string[] {
	if (onlySaysWhatANameIs(words)) return [];
	let start = 0;
	while (start < words.length && (ASSIGNMENT.test(words[start]) || RESERVED.has(words[start]))) start++;
	if (start >= words.length) return [];
	const handed = lookedUpInTheStandardPath(words, start);
	if (handed !== undefined) return wordsThatMayBeStarted(words.slice(handed.at), off, handed.standard);
	if (BUILTINS_THAT_START_NOTHING.has(words[start]) && ranByBashItself(words[start], off)) return [];
	return standard ? words.filter((_, index) => index !== start) : words;
}

/** The words of a segment that name a program it starts, without what such a program starts in its turn. */
function namedToStart(words: readonly string[], depth: number): StartedWord[] {
	let start = 0;
	while (start < words.length && (ASSIGNMENT.test(words[start]) || RESERVED.has(words[start]))) start++;
	if (start >= words.length) return [];
	const found: StartedWord[] = [{ word: words[start], byBash: true }];
	if (onlySaysWhatANameIs(words)) return found;
	// The file an interpreter of the segment reads as a script: `startedWords` says so of its word.
	const script = scriptWordOf(formAt(words, start)[0], words, start + 1);
	// The command bash's `command` or `builtin` is given is one bash reads as it reads any: the words behind it are its own.
	const handed = lookedUpInTheStandardPath(words, start);
	if (handed !== undefined) {
		const [command, ...behind] = namedToStart(words.slice(handed.at), depth);
		return command === undefined ? found : [...found, handed.standard ? { ...command, standard: true } : command, ...behind];
	}
	if (words[start] === "command" || words[start] === "builtin") return found;
	const name = formAt(words, start)[0];
	if (name === "find") {
		for (let index = start + 2; index < words.length; index++) if (FIND_RUNS.has(words[index - 1])) found.push({ word: words[index], byBash: false });
	}
	if (!WRAPPERS.has(name)) {
		// `.` and `source` read the file they are given, which is no program of the tables.
		if (script >= 0) found.push({ word: words[script], byBash: false, asScript: true });
		return found;
	}
	// A shell, and a word of bash's own, look the command up as bash does; any other program as execvp does.
	const byAProgram = !SHELLS.has(name) && !BASH_LOOKS_UP.has(name);
	// Any word behind a wrapper may be the program it runs: the file an interpreter among them reads is a script, as the one the segment's own interpreter reads is.
	const scripts = new Set([script]);
	for (let index = start + 1; index < words.length; index++) if (!ASSIGNMENT.test(words[index])) scripts.add(scriptWordOf(programOf(words[index]), words, index + 1));
	for (let index = start + 1; index < words.length; index++) {
		if (ASSIGNMENT.test(words[index])) continue;
		found.push({ word: words[index], byBash: false, byAProgram, ...(scripts.has(index) ? { asScript: true as const } : {}) });
		if (depth < MAX_DEPTH && HOLDS_A_COMMAND_LINE.test(words[index])) {
			for (const nested of analyzeBash(words[index]).segments) found.push(...namedToStart(nested, depth + 1));
		}
	}
	return found;
}

/** The interpreters that open a file of one of their words and read it as a script: a shell, and the runtimes a configuration is seen to hand one. */
const READS_A_SCRIPT_FILE: ReadonlySet<string> = new Set([...SHELLS, "node", "bun", "deno"]);
/** The options of a shell that take the next word as their own value: the command of `-c`, the name `-o` sets. `-O`, `--rcfile` and `--init-file` of bash do the same. */
const AN_OPTION_OF_A_SHELL_WITH_A_WORD = (option: string): boolean => /^[-+][A-Za-z]*[co]$/.test(option) || option === "-O" || option === "--rcfile" || option === "--init-file";
/** The options of `node`, `bun` and `deno` that take the next word as their own value: the code of `-e`, the module of `--require`. */
const AN_OPTION_OF_A_RUNTIME_WITH_A_WORD: ReadonlySet<string> = new Set(["-e", "--eval", "-p", "--print", "-r", "--require", "--loader", "--import", "-C", "--condition", "--input-type"]);
/** What `deno` is told to do before the file it reads: `deno run script.ts`, `deno eval '…'`. */
const DENO_SUBCOMMANDS: ReadonlySet<string> = new Set(["run", "eval", "repl", "test", "bench", "task", "serve", "compile", "check", "doc", "fmt", "lint", "bundle", "cache"]);

/**
 * The word an interpreter reads as a script among the ones behind it: the first operand of a
 * shell or of `node`, `bun` or `deno`, and none behind an option that takes the next word as
 * its own value (`-c` of a shell, `-e` of a runtime); the operand of `.` or `source`. -1 where
 * the command reads no file of its own. A shell and `node` open a name without a slash from
 * the directory they run in; `.` looks it up in the PATH first, as `sourcedOnPath` reads it.
 */
function scriptWordOf(name: string, words: readonly string[], from: number): number {
	if (!READS_A_SCRIPT_FILE.has(name) && name !== "." && name !== "source") return -1;
	const shell = SHELLS.has(name) || name === "." || name === "source";
	let index = from;
	if (name === "deno" && index < words.length && DENO_SUBCOMMANDS.has(words[index])) index++;
	let takesTheNext = false;
	for (; index < words.length; index++) {
		if (takesTheNext) {
			takesTheNext = false;
			continue;
		}
		const word = words[index];
		if (word.startsWith("-")) {
			takesTheNext = shell ? AN_OPTION_OF_A_SHELL_WITH_A_WORD(word) : AN_OPTION_OF_A_RUNTIME_WITH_A_WORD.has(word);
			continue;
		}
		return index;
	}
	return -1;
}

/** Whether a name is one the tables describe: a program of the read-only table, or a file command of an edit mode. */
export function namesATableProgram(name: string): boolean {
	return Object.hasOwn(READONLY, name) || Object.hasOwn(FILE_COMMANDS, name);
}

/** The names the tables describe: the programs of the read-only table and the file commands of an edit mode. */
export function tableProgramNames(): string[] {
	return [...new Set([...Object.keys(READONLY), ...Object.keys(FILE_COMMANDS)])];
}

/**
 * The words of a simple command that bash itself only reads: the folders of a PATH set in
 * front of the command, which are searched, the script `source` or `.` is given, and the
 * files its own `test` or `[` is asked about. Each is a word `pathArguments` gives, in the
 * same order.
 */
export function wordsOnlyRead(words: readonly string[]): string[] {
	const command = words.findIndex((word) => !ASSIGNMENT.test(word));
	const folders = (command < 0 ? words : words.slice(0, command))
		.filter((word) => /^PATH\+?=/.test(word))
		.flatMap((word) => word.slice(word.indexOf("=") + 1).split(":"))
		.filter((value) => value !== "" && value !== "-");
	if (command >= 0 && (words[command] === "test" || words[command] === "[")) return [...folders, ...pathArguments(words.slice(command))];
	const script = command >= 0 && (words[command] === "source" || words[command] === ".") ? words[command + 1] : undefined;
	return script === undefined || script.startsWith("-") ? folders : [...folders, script];
}

/**
 * For each segment of a line, whether one of the segments marked may start before it has
 * ended: what that one does may then be done by the time the segment reads its files. That is
 * a marked segment written before it, and what `Order` says besides: one of a body the segment
 * runs again in, itself included; one written behind the job the segment is in.
 */
export function behindOneOf(analysis: BashAnalysis, marked: readonly boolean[]): boolean[] {
	const { until, beside } = analysis.order;
	// The marked segment written first, and the one written last: none when no segment is marked.
	const first = marked.indexOf(true);
	const last = marked.lastIndexOf(true);
	return analysis.segments.map((_, index) => first >= 0 && (first < until[index] || last >= beside[index]));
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
 * The variables whose value a program is known to run as a command line: a command, an editor,
 * a pager, a program that asks for a password, a remote shell, a browser. A rule on a path
 * reads the value of these as a script. The value of any other variable is the text it is
 * for such a rule: a message, a pattern, a document kept for a later command.
 */
const RUN_BY_A_PROGRAM = /^(?:[A-Za-z0-9_]*_)?(?:COMMAND|CMD|EDITOR|PAGER|ASKPASS|RSH|SSH|BROWSER)$|^(?:VISUAL|MANPAGER|LESSOPEN|LESSCLOSE|GIT_EXTERNAL_DIFF|FCEDIT|TEXEDIT)$/;

/** Whether a variable is one whose value a program is known to run as a command line. */
export function namesWhatAProgramRuns(variable: string): boolean {
	return RUN_BY_A_PROGRAM.test(variable);
}

/**
 * The values among the words of a command that a program may run as a command line: what a
 * variable holds (`GIT_SSH_COMMAND=…`, `PAGER=…`, `EDITOR=…`), and a setting git is given with
 * `-c` (a pager, an editor, a transport, an alias). A rule on a command reads the value of any
 * variable as a line the command may run, which is asked about; a rule on a path reads as a
 * script only the value of a variable a program is known to run (`knownToBeRun`) or that the
 * line itself runs (`runOnTheLine`), since what a script names is refused.
 */
function valuesThatMayBeRun(words: readonly string[], knownToBeRun = false, runOnTheLine?: ReadonlySet<string>): string[] {
	const values: string[] = [];
	const git = words.findIndex(isGitWord);
	const run = (name: string): boolean => !knownToBeRun || RUN_BY_A_PROGRAM.test(name) || runOnTheLine?.has(name) === true;
	words.forEach((word, index) => {
		// A `!` in front of a value is how git is told that an alias is a command line: the line is what follows it.
		if (ASSIGNMENT.test(word) && run(word.slice(0, word.indexOf("=")).replace(/\+$/, ""))) values.push(word.slice(word.indexOf("=") + 1).replace(/^!/, ""));
		else if (git >= 0 && index > git && (word.startsWith("-c") || words[index - 1] === "-c")) values.push(...(/^(?:-c)?[A-Za-z][\w.-]*=!?(.+)$/s.exec(word)?.slice(1) ?? []));
	});
	return values;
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
	const nestedLine = (text: string, word = false) => {
		const lines = analyzeBash(text).segments;
		// A word bash reads as the one word it is (a parameter with a blank between its braces) holds no command line.
		if (word && lines.length === 1 && lines[0].length === 1 && lines[0][0] === text) return;
		for (const nested of lines) found.push(...possibleCommands(nested, depth + 1));
	};
	for (const value of valuesThatMayBeRun(words)) nestedLine(value);
	// So is the command line a builtin of bash is given by one of its options, however it is attached to the option.
	for (const line of commandLinesGivenToBuiltins(words)) nestedLine(line);
	for (let index = 0; index < words.length; index++) {
		if (ASSIGNMENT.test(words[index])) continue;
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
				if (!option && !afterOption) break;
				afterOption = option;
			}
		}
		if (HOLDS_A_COMMAND_LINE.test(words[index])) nestedLine(words[index], true);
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
 * data, they are text: a commit message, a file written through `cat`. Text to its reader, a
 * here-document may still come back to bash, which may evaluate it (`evaluatedLate`): the
 * commands it then holds may run. Anything else may run them.
 */
export function scriptSegments(analysis: BashAnalysis): { certain: string[][]; possible: string[][] } {
	const bodies = analysis.embedded.flatMap((body) => analyzeBash(body).segments);
	if (bodies.length === 0) return { certain: [], possible: [] };
	if (feedsAShell(analysis)) return { certain: bodies, possible: [] };
	const text = analysis.segments.every((words) => commandForms(words).length === 0 || takesItsInputForData(words));
	if (text) return { certain: [], possible: evaluatedLate(analysis, new Map()).flatMap((late) => late.segments) };
	// git hands what it is fed to an editor, and an editor runs whatever the keys it is fed make:
	// text typed, then run, holds no line that reads as a command.
	const editor = analysis.segments.some((words) => !takesItsInputForData(words) && possibleCommands(words).some((form) => form[0] === "git"));
	return { certain: [], possible: editor ? [...bodies, [UNKNOWN_COMMAND]] : bodies };
}

/** Programs that read a file of rules and hand a shell the recipes it holds: fed one on their input, they run it. */
const RUNS_RECIPES = new Set(["make", "gmake"]);

/**
 * Whether a command reads what it is fed as a script: a shell under any name among the
 * commands it may be, the builtin that reads a file as a shell does, a program that runs the
 * recipes it is fed.
 */
const readsItsInputAsAScript = (words: readonly string[]): boolean =>
	(mayBeAShell(words) || possibleCommands(words).some((form) => SHELLS.has(form[0]) || RUNS_RECIPES.has(form[0])) || commandForms(words).some((form) => form[0] === "source" || form[0] === "."));

/** Whether a shell, or the builtin that reads a file as one does, stands among the commands a line may run: what the line feeds it is then a script. */
function feedsAShell(analysis: BashAnalysis): boolean {
	return analysis.segments.some(readsItsInputAsAScript);
}

/**
 * What is given a script among its own words: a shell, the builtin that runs its arguments
 * as a line, and the programs that hand the command line they are given to a shell.
 */
const RUNS_ITS_WORDS = new Set([...SHELLS, "eval", "trap", "watch", "su", "runuser", "sg", "script", "flock", "parallel", "tmux", "screen", "rsync"]);
/** How a builtin of bash is given a command line among its words. */
interface GivenACommandLine {
	/** The letters of its options that take a value: the rest of the word, or the next word. */
	valued: string;
	/** Of them, the one whose value is the command line. */
	command?: string;
	/** The letter of the option under which its operands, joined by a blank, are the command line. */
	operands?: string;
	/** What stands in the value in front of the command line: `bind -x` is given a key, a colon, then the command. */
	behind?: string;
}

/**
 * The builtins of bash that are given a command line by an option, and run it themselves or
 * keep it to run: the callback of `mapfile`, the command of a completion, the command bound to
 * a key, the editor `fc` starts, the entry `history -s` adds, which `fc -s` runs. `help` of
 * each builtin says which option takes it and which other ones take a value. `eval` and
 * `trap`, whose operands are the command line, are words of `RUNS_ITS_WORDS`.
 */
export const BUILTINS_GIVEN_A_COMMAND_LINE: Readonly<Record<string, GivenACommandLine>> = {
	mapfile: { valued: "dnOsuCc", command: "C" },
	readarray: { valued: "dnOsuCc", command: "C" },
	compgen: { valued: "oAGWFCXPSV", command: "C" },
	complete: { valued: "oAGWFCXPS", command: "C" },
	bind: { valued: "mfqurx", command: "x", behind: ":" },
	fc: { valued: "e", command: "e" },
	history: { valued: "d", operands: "s" },
};

/**
 * The command lines the builtins of bash named among some words are given, read as bash reads
 * the options of a builtin: letters behind one dash, the value of a letter that takes one in
 * the rest of the word or in the next word, up to `--` or the first word that is no option.
 * A letter this does not know is one that takes no value. The builtin is any word that goes
 * by its name: behind `command`, `builtin`, `time`, an assignment, a reserved word.
 */
export function commandLinesGivenToBuiltins(words: readonly string[]): string[] {
	const lines: string[] = [];
	words.forEach((word, at) => {
		const builtin = Object.hasOwn(BUILTINS_GIVEN_A_COMMAND_LINE, word) ? BUILTINS_GIVEN_A_COMMAND_LINE[word] : undefined;
		if (builtin === undefined) return;
		let operands = false;
		let index = at + 1;
		for (; index < words.length; index++) {
			const option = words[index];
			if (option === "--") {
				index++;
				break;
			}
			if (!option.startsWith("-") || option === "-") break;
			for (let letter = 1; letter < option.length; letter++) {
				if (option[letter] === builtin.operands) operands = true;
				if (!builtin.valued.includes(option[letter])) continue;
				const value = letter + 1 < option.length ? option.slice(letter + 1) : words[++index];
				if (option[letter] === builtin.command && value !== undefined) {
					lines.push(value);
					// Which of the marks ends what stands in front is not told: the command line may start behind any of them.
					if (builtin.behind !== undefined) for (let mark = value.indexOf(builtin.behind); mark >= 0; mark = value.indexOf(builtin.behind, mark + 1)) lines.push(value.slice(mark + 1));
				}
				break;
			}
		}
		if (operands && index < words.length) lines.push(words.slice(index).join(" "));
	});
	return lines;
}

/** The option by which env is given a whole command line in one word. */
const SPLITS_A_STRING = /^(?:-[A-Za-z]*S|--split-string(?:=|$))/;
/** Commands that print their words and nothing else. */
const PRINTS_ITS_WORDS = new Set(["echo", "printf"]);

/**
 * A text with the escapes `printf` and `echo -e` read turned into what they stand for.
 * `afterZero` reads an octal number as `echo` does, behind a zero.
 */
function unescaped(text: string, afterZero: boolean): string {
	const bytes: number[] = [];
	for (let at = 0; at < text.length; at++) {
		if (text[at] !== "\\" || at === text.length - 1) {
			bytes.push(...Buffer.from(text[at], "utf8"));
			continue;
		}
		const octal = afterZero ? /^0([0-7]{1,3})/.exec(text.slice(at + 1, at + 5)) : null;
		const escape = octal ? { bytes: [Number.parseInt(octal[1], 8) & 255], length: 1 + octal[0].length } : ansiEscape(text, at);
		// A NUL ends nothing here: what follows it is printed too.
		bytes.push(...(escape.bytes ?? []));
		at += escape.length - 1;
	}
	return Buffer.from(bytes).toString("utf8");
}

/**
 * What a command shows of the text it prints, for whatever reads that text as a script or
 * as arguments: each of its words that holds a command line, and for a command that prints
 * its words the text they make, as written and with its escapes read. What a command prints
 * that is not on the line (a file, a page it fetches) is not known.
 */
function printedBy(words: readonly string[]): string[] {
	const texts = words.filter((word) => HOLDS_A_COMMAND_LINE.test(word));
	const at = words.findIndex((word) => PRINTS_ITS_WORDS.has(word.slice(word.lastIndexOf("/") + 1)));
	if (at < 0) return texts;
	const given = words.slice(at + 1);
	// `printf FORMAT WORD…` puts a word where the format has a `%`, and starts the format again for the words left.
	const formatted = (): string => {
		// `printf -v NAME` gives a variable the text it makes: the format is what follows the name.
		const made = given[0] === "-v" ? given.slice(2) : /^-v./.test(given[0] ?? "") ? given.slice(1) : given;
		const [format = "", ...rest] = made[0] === "--" ? made.slice(1) : made;
		let text = "";
		do text += format.replace(/%(?:%|[-+ #0-9.*]*[A-Za-z])/g, (directive) => (directive === "%%" ? "%" : (rest.shift() ?? "")));
		while (rest.length > 0 && /%[^%]/.test(format));
		return text;
	};
	const text = words[at].endsWith("printf") ? formatted() : given.join(" ");
	return [...texts, text, unescaped(text, false), unescaped(text, true)];
}

/**
 * The variables a line runs by their own word: `$x` where a command stands, or given whole to
 * a shell or to a command that runs its words (`eval "$x"`, `bash -c "$x"`). What the line
 * gives such a variable is a script of the line.
 */
function variablesRunOnTheLine(analysis: BashAnalysis): Set<string> {
	const names = new Set<string>();
	// `$x`, `${x}`, and an element of a list (`${x[0]}`, `${x[@]}`): the variable is run whichever of its values is.
	const named = (word: string | undefined): string | undefined => /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)(?:\[[^\]]*\])?\}|([A-Za-z_][A-Za-z0-9_]*))$/.exec(word ?? "")?.slice(1).find((name) => name !== undefined);
	const note = (word: string | undefined): void => {
		const name = named(word);
		if (name !== undefined) names.add(name);
	};
	// The forms a command may take hold the line a shell or `eval` is given: a variable that is the whole of one stands where a command does.
	for (const words of analysis.segments) for (const form of commandForms(words)) note(form[0]);
	return names;
}

/**
 * The command lines a line hands a shell for certain, as text: where a shell or `eval` is a
 * word of a segment, each word that holds a command line; the word behind `-c`, whatever the
 * program is called; the command line a builtin of bash is given by one of its options
 * (`mapfile -C`, `compgen -C`); a value a variable or a setting of git holds, which the
 * program may run (an alias that starts with `!` among them); and what the line feeds a
 * shell, by a pipe, a substitution, a here-document or a here-string. What a program that is
 * no shell is given stays text: a message, a pattern to search for.
 */
export function scriptsHandedToAShell(analysis: BashAnalysis): string[] {
	return [...scriptsOf(analysis).keys()];
}

/**
 * Those command lines, each with whether a shell is handed it for certain. The value of a
 * variable or of a setting of git is one a program may run: handed on by no other way, it is
 * not certain to run.
 */
function scriptsOf(analysis: BashAnalysis): Map<string, boolean> {
	// A text handed on twice is one script, certain to run when one of the ways is.
	const scripts = new Map<string, boolean>();
	const runOnTheLine = variablesRunOnTheLine(analysis);
	const hand = (texts: readonly string[], certain = true): void => {
		for (const text of texts) scripts.set(text, certain || scripts.get(text) === true);
	};
	const printed = (index: number): string[] => printedBy(analysis.segments[index]);
	for (const [index, words] of analysis.segments.entries()) {
		if (runsNothingElse(words)) continue;
		const given = words.filter((word) => !ASSIGNMENT.test(word));
		// A word that holds a command line is a script whatever it starts with: `FOO=1 cat file` is one.
		const lines = words.filter((word) => HOLDS_A_COMMAND_LINE.test(word));
		// What the commands inside its substitutions print is a word of the command too: a script, when its words are.
		if (given.some((word) => RUNS_ITS_WORDS.has(word.slice(word.lastIndexOf("/") + 1))) || mayBeAShell(words)) hand([...lines, ...analysis.substituted[index].flatMap(printed)]);
		if (given.some((word) => word === "env" || word.endsWith("/env")) && given.some((word) => SPLITS_A_STRING.test(word))) hand(lines.map((word) => word.replace(/^--split-string=/, "")));
		// A builtin of bash given a command line by one of its options runs it itself, or keeps it to run.
		hand(commandLinesGivenToBuiltins(words));
		// A value that only names a program holds no file: one that holds a command line is a script,
		// where the variable is one a program is known to run.
		hand(valuesThatMayBeRun(words, true, runOnTheLine).filter((value) => HOLDS_A_COMMAND_LINE.test(value)), false);
	}
	// What the line feeds a command that reads its input as a script.
	for (const feeders of fedTo(analysis, (words) => !runsNothingElse(words) && readsItsInputAsAScript(words)).values()) hand(feeders.flatMap(printed));
	if (feedsAShell(analysis)) hand(analysis.embedded);
	return scripts;
}

/**
 * The segments whose output may reach each segment `reads` picks: the ones inside the
 * substitutions among its own words; every one before it on the line once a pipe stands
 * before it, since what stands on either side of a pipe may be a group or a loop of several
 * commands; and the ones inside every `<(…)` of the line, which a redirection of a group, of
 * a loop or of the shell itself may feed it. The ones before a segment and the ones inside a
 * `<(…)` are given to the first segment they may feed: what a line is fed is judged for the
 * line.
 */
function fedTo(analysis: BashAnalysis, reads: (words: readonly string[]) => boolean): Map<number, number[]> {
	const fed = new Map<number, number[]>();
	let pipe = false;
	let next = 0;
	for (const [index, words] of analysis.segments.entries()) {
		pipe ||= analysis.piped[index];
		if (!reads(words)) continue;
		const feeders = [...analysis.substituted[index], ...(fed.size === 0 ? analysis.processes : [])];
		if (pipe) for (; next < index; next++) feeders.push(next);
		fed.set(index, feeders);
	}
	return fed;
}

/**
 * For each segment of a line, the words it may be handed as arguments by a program that
 * reads them from its input (`xargs`, `parallel`): the words the commands that feed it print,
 * and the words of a here-document or a here-string when no pipe feeds it. Each may name a
 * file. What the here-documents of a line hold is given to the first command no pipe feeds:
 * what a line is handed is judged for the line.
 */
export function argumentsFromInput(analysis: BashAnalysis): string[][] {
	const handed: string[][] = analysis.segments.map(() => []);
	// Only a command that prints its own words shows what it prints: the pattern of a search, the name of a folder to list are not what comes out.
	const printed = (feeder: number): string[] => {
		const feeding = analysis.segments[feeder];
		const at = feeding.findIndex((word) => TEXT_ONLY_COMMANDS.has(word.slice(word.lastIndexOf("/") + 1)));
		return at < 0 ? [] : [...feeding.slice(at + 1), ...printedBy(feeding)];
	};
	let text = false;
	for (const [index, feeders] of fedTo(analysis, readsArguments)) {
		const fed = analysis.piped[index] || text ? [] : analysis.embedded;
		text ||= !analysis.piped[index];
		// A name is a word of what is printed: what stands between two blanks, or between two NUL. A word that starts with a dash is handed on: where it lands is the command's to read, and the one that says a find reads its starting points from a list counts wherever the line runs.
		for (const text of [...feeders.flatMap(printed), ...fed]) {
			for (const word of [text, ...text.split(/[\s\u0000]+/)]) {
				if (word !== "") handed[index].push(word);
			}
		}
	}
	return handed;
}

/** Whether a segment runs a program that takes the rest of its command from its input. */
const readsArguments = (words: readonly string[]): boolean => !runsNothingElse(words) && words.some((word) => READS_ARGUMENTS.has(word.slice(word.lastIndexOf("/") + 1)));

/**
 * For each segment of a line that reads the arguments of its command from its input (`xargs`,
 * `parallel`): the names it is handed as far as the line shows them (see `argumentsFromInput`),
 * and the segments that may feed it, whose own words say what they print where nothing else does.
 */
export function namesFromInput(analysis: BashAnalysis): { handed: string[][]; feeders: number[][] } {
	const feeders: number[][] = analysis.segments.map(() => []);
	for (const [index, fed] of fedTo(analysis, readsArguments)) feeders[index] = fed;
	return { handed: argumentsFromInput(analysis), feeders };
}

const isGitWord = (word: string): boolean => word === "git" || word.endsWith("/git");

/** Builtins of bash that give a name what the line feeds them. */
const BINDS_ITS_INPUT = new Set(["read", "mapfile", "readarray", "select"]);

/** The name a word gives a variable by, without the element it may name of it: `NAME[0]` is `NAME`. */
const withoutItsElement = (word: string): string => word.replace(/\[.*$/s, "");

/** A word a program goes by: a name or a path, with nothing in it bash expands. */
const PLAIN_NAME = /^[A-Za-z0-9_.+/@:%,-]+$/;

/** The words behind bash's `exec` and its options (`-c`, `-l`, `-a NAME`): the program it is told to start, and what that one is handed. */
function behindExec(words: readonly string[]): readonly string[] {
	let at = 1;
	// The name `-a` gives the program is the next word.
	for (; at < words.length && words[at].startsWith("-"); at++) if (/^-[A-Za-z]*a$/.test(words[at])) at++;
	return words.slice(at);
}

/**
 * Whether a command hands its words to a program and keeps none: bash evaluates no word of
 * such a command after it has read the line. Behind the reserved words and the assignments in
 * front of it, that is an invocation of the tables this reads (`echo` and `printf` print
 * their words; `printf -v`, which binds a name, is none), or a command whose word is a plain
 * name (no variable, no pattern) that is no builtin of bash and no reserved word; and what
 * bash's `command`, `builtin` and `exec` are told to run, read the same way: `exec` starts a
 * file, whatever builtin goes by its name. A shell is such a program: a word it is handed
 * that holds a command line is a script of the line, which `scriptsOf` reads.
 */
function handsItsWordsToAProgram(words: readonly string[]): boolean {
	const command = commandBehindReservedWords(words);
	const start = command.findIndex((word) => !ASSIGNMENT.test(word));
	return start >= 0 && keepsNoWord(command.slice(start));
}

/** Whether the words of a command, the word it goes by first, are an invocation of the tables or go to a program that is no word of bash's own: see `handsItsWordsToAProgram`. */
function keepsNoWord(run: readonly string[]): boolean {
	if (runsNothingElse(run)) return true;
	const [name] = run;
	if (name === "exec") {
		const [program] = behindExec(run);
		return program !== undefined && PLAIN_NAME.test(program);
	}
	if (name === "command" || name === "builtin") {
		// The command they are told to run is one bash reads as any other.
		const handed = lookedUpInTheStandardPath(run, 0);
		return handed !== undefined && keepsNoWord(run.slice(handed.at));
	}
	return PLAIN_NAME.test(name) && !BASH_BUILTINS.has(name) && !BASH_RESERVED_WORDS.has(name);
}

/**
 * The words of a command that are the text of a message git is told to write: of a commit, a
 * tag, a note. git keeps such a text as it is, and no rule on a path reads it.
 */
function messagesGivenToGit(words: readonly string[]): string[] {
	const command = words.findIndex((word) => !ASSIGNMENT.test(word));
	if (command < 0 || words[command] !== "git") return [];
	const args = words.slice(command + 1);
	const subcommand = afterGitGlobals(args, 0);
	const grammar = Object.hasOwn(GIT_WRITES_A_MESSAGE, args[subcommand] ?? "") ? GIT_WRITES_A_MESSAGE[args[subcommand]] : undefined;
	const texts = new Set<number>();
	if (grammar === undefined || !givesItsMessage(grammar, args.slice(subcommand + 1), texts)) return [];
	return args.slice(subcommand + 1).filter((_, at) => texts.has(at));
}

/**
 * The length of the longest name `RUN_BY_A_PROGRAM` takes whole, `GIT_EXTERNAL_DIFF`. A name
 * it takes by its end (`GIT_SSH_COMMAND`) ends with a shorter one it takes too (`COMMAND`).
 */
const LONGEST_RUN_NAME = 17;

/**
 * The variables whose value is run (one a program is known to run, `RUN_BY_A_PROGRAM`, or one
 * the line runs by its own word, `run`) that a builtin of a command is given the name of, as
 * `setsVariable` reads a name: a word of its own, or behind the letters of an option
 * (`-vNAME`), where the name starts at any of them. A name a program is known to run is
 * looked for at the end of such a word, no further back than the longest of them goes.
 */
function runVariablesNamed(words: readonly string[], run: ReadonlySet<string>): string[] {
	const known = words.flatMap((word) => {
		const name = withoutItsElement(word);
		return word.startsWith("-") ? Array.from({ length: Math.min(name.length - 1, LONGEST_RUN_NAME) }, (_, at) => name.slice(name.length - 1 - at)) : [name];
	});
	return [...new Set([...known.filter((name) => RUN_BY_A_PROGRAM.test(name)), ...run])].filter((name) => setsVariable([words], name, true));
}

/**
 * What a line says of every command of it and of the texts it holds, which a text read by
 * itself does not show: a script the line hands a shell, a text bash may evaluate late.
 */
interface Around {
	/** Each command is the program its word names: nothing of the line defines a function or binds a name to another program. */
	named: boolean;
	/** Something keeps what it is fed: a builtin gives a name what it reads; a command that is no program for certain is given what a substitution prints; a substitution reads a file. */
	kept: boolean;
	/** What a program is handed or prints may come back to bash: something keeps what it is fed, or a substitution stands there, whose output is not followed to where it lands (a word of a program, a number bash works out, the target of a redirection). */
	comesBack: boolean;
}

/** Whether a word of a command is the name of a builtin of bash that gives a name what the line feeds it: the command itself, or what it hands on. */
const bindsItsInput = (words: readonly string[]): boolean => words.some((word) => BINDS_ITS_INPUT.has(word));

/** What a text says of its commands, by itself or inside a line that says more (`outer`): what holds for the line holds for the text. */
function around(analysis: BashAnalysis, outer?: Around): Around {
	const named = outer?.named !== false && !analysis.definesFunction && !bindsNamesToPrograms(analysis);
	const substitutes = analysis.opaque.includes("command substitution");
	const kept =
		outer?.kept === true ||
		analysis.segments.some(bindsItsInput) ||
		analysis.segments.some((words, index) => analysis.substituted[index].length > 0 && !(named && handsItsWordsToAProgram(words))) ||
		(analysis.inputs.length > 0 && substitutes);
	return { named, kept, comesBack: outer?.comesBack === true || kept || substitutes };
}

/**
 * The texts of a line that bash may evaluate after it has read the line, each read for the
 * commands it holds.
 *
 * A text bash did not expand when it read the line (in single quotes, behind a backslash, in
 * `$'…'`) still holds its `$(` and its backquotes. Handed back to bash as a prompt (`PS4`,
 * `${x@P}`) or as a value it works a number out of (a subscript, an operand of `-eq`, an
 * offset), it is expanded then, and the commands of its substitutions run. Which word of a
 * line makes bash do so is not listed: such a text is every word that holds one where bash
 * itself may come to evaluate it.
 *
 * That is the value of an assignment, alone or in front of any command; a word of a command
 * bash runs itself (a builtin, a reserved word, a function or an alias of the line, a command
 * word that is no plain name); every value of an array and every target of a redirection.
 *
 * A word a program is handed for certain (`handsItsWordsToAProgram`) is data to bash, and so
 * is the text `echo` and `printf` print. Three things make such a word a text bash may
 * evaluate all the same. It holds a parameter (`${name[subscript]}`) on a line where bash
 * expands one: bash expands it, with the text it holds, before the program is handed
 * anything. Its command holds `$[`: bash works a number out of every word up to the bracket
 * that closes it. Or what the program prints may come back to bash: the line holds a
 * substitution, or a builtin that gives a name what it reads.
 *
 * A here-document and a here-string are such texts where the line keeps what it feeds a
 * command: where a builtin gives a name what it reads, where a command that is no program for
 * certain is given what a substitution prints, or where a substitution reads a file.
 *
 * Each text is read as bash reads the body of a here-document: only a substitution in it is
 * a command, a quote in it hides none, a backslash in front of the dollar or the backquote
 * does.
 *
 * A variable whose value is run is given a line otherwise than by a value written in its
 * assignment: by a builtin that is given its name (`read PROMPT_COMMAND`, `for step in`), by
 * a substitution (`x=$(…); $x`); so is a command that runs its words (`eval "$(…)"`). What
 * the builtin is given behind the name, the text `printf -v` makes of it, what the commands
 * of the substitution print and what the line feeds them is a line that may be run: it is
 * read whole.
 *
 * Not the message git is told to write, on a line that feeds nothing back to bash; not a text
 * the line hands a shell (`handed`), which is read as the line it is, its words in their turn.
 * `outer` is what the line such a text stands in says of its commands.
 */
function evaluatedLate(analysis: BashAnalysis, handed: ReadonlyMap<string, boolean>, outer?: Around): BashAnalysis[] {
	const expanded = new Set<string>();
	const run = new Set<string>();
	const holdsASubstitution = (text: string): boolean => text.includes("$(") || text.includes("`");
	const prints = (words: readonly string[]): boolean => words.some((word) => PRINTS_ITS_WORDS.has(word.slice(word.lastIndexOf("/") + 1)));
	const { named, kept, comesBack } = around(analysis, outer);
	// The commands whose words a program is handed for certain: bash evaluates none of them by itself.
	const handsOn = analysis.segments.map((words) => named && handsItsWordsToAProgram(words));
	// What a command prints comes back to bash through a pipe or a substitution.
	const feedsBack = analysis.piped.some(Boolean) || analysis.substituted.some((inside) => inside.length > 0);
	const runOnTheLine = variablesRunOnTheLine(analysis);
	const isRun = (name: string): boolean => RUN_BY_A_PROGRAM.test(name) || runOnTheLine.has(name);
	// A parameter bash expands in a word (`${name[subscript]}`) is expanded before any program is handed the word, with the text it holds.
	// So is the number `$[…]` stands for, which bash works out of every word up to the bracket that closes it.
	const expands = analysis.opaque.includes("variable expansion");
	const expandedByBash = (word: string): boolean => expands && word.includes("${");
	const holdsANumber = (words: readonly string[]): boolean => expands && words.some((word) => word.includes("$["));
	for (const [index, words] of analysis.segments.entries()) {
		const inside = analysis.substituted[index];
		const messages = feedsBack ? [] : messagesGivenToGit(words);
		// What a program is handed is data to bash, and so is what it prints, unless it may come back.
		const data = handsOn[index] && !comesBack && !holdsANumber(words);
		// An assignment in front of the command is one bash makes, whatever the command is: its value is no word the program is handed.
		const behind = commandBehindReservedWords(words);
		const command = words.length - behind.length + behind.findIndex((word) => !ASSIGNMENT.test(word));
		for (const [at, word] of words.entries()) if ((!data || at < command || expandedByBash(word)) && holdsASubstitution(word) && !messages.includes(word)) expanded.add(word);
		if (!data && prints(words)) for (const text of printedBy(words)) if (holdsASubstitution(text)) expanded.add(text);
		const named = runVariablesNamed(words, runOnTheLine);
		// What the builtin is given behind the name: the line its words make.
		if (named.length > 0) run.add(words.slice(words.findIndex((word) => named.some((name) => withoutItsElement(word).endsWith(name))) + 1).join(" "));
		// And the text `printf` makes of them for the variable: its format filled, its escapes read.
		if (named.length > 0 && prints(words)) for (const text of printedBy(words)) run.add(text);
		const assigned = inside.length > 0 && words.some((word) => ASSIGNMENT.test(word) && isRun(withoutItsElement(word.slice(0, word.indexOf("=")).replace(/\+$/, ""))));
		const runsItsWords = inside.length > 0 && words.some((word) => RUNS_ITS_WORDS.has(word.slice(word.lastIndexOf("/") + 1)));
		if (named.length === 0 && !assigned && !runsItsWords) continue;
		for (const at of inside) for (const text of printedBy(analysis.segments[at])) run.add(text);
		if (inside.length > 0 || bindsItsInput(words)) for (const text of analysis.embedded) run.add(text);
	}
	for (const value of analysis.arrays.flat()) if (holdsASubstitution(value)) expanded.add(value);
	// The target of a redirection is a word too, and a bash older than 5.3 expands the one behind `>&` a second time.
	for (const target of [...analysis.redirections, ...analysis.inputs]) if (holdsASubstitution(target)) expanded.add(target);
	if (kept) for (const text of analysis.embedded) if (holdsASubstitution(text)) expanded.add(text);
	const holdsACommand = (read: BashAnalysis): boolean => read.segments.length > 0 || read.inputs.length > 0 || read.redirections.length > 0;
	return [
		...[...expanded].filter((text) => !handed.has(text)).map((text) => analyze(text, true, 0)),
		...[...run].filter((text) => text !== "" && !handed.has(text)).map((text) => analyzeBash(text)),
	].filter(holdsACommand);
}

/**
 * Whether a line, read with its scripts, holds a text bash may evaluate after it has read the
 * line: see `evaluatedLate`.
 */
export function holdsTextsEvaluatedLate(analysis: BashAnalysis): boolean {
	return evaluatedLate(analysis, new Map()).length > 0;
}

/**
 * A line with the scripts it hands a shell, as if their commands were written on it: what
 * they name, where they go and what they move are the line's own. Deeper than a command line
 * inside a command line is read, the scripts are said to be unread. With `evaluated`, the
 * commands of the texts bash may evaluate after it has read the line stand among them too
 * (`evaluatedLate`), as commands that may not run: a line is asked about for what they name,
 * and is not refused on it. They have no place of their own in the order of the line: each
 * may start before any command of the line has ended, and runs behind every one of them.
 * `outer` is what the line a text stands in says of its commands (`Around`).
 */
export function withItsScripts(analysis: BashAnalysis, depth = 0, evaluated = false, outer?: Around): BashAnalysis {
	const texts = scriptsOf(analysis);
	// What holds for a line holds for each text of it: a function one script defines is one another script may call, and what
	// a program prints in a script may come back on the line. The line is read once with its scripts to say so.
	const line = evaluated ? (outer ?? around(withItsScripts(analysis, depth))) : undefined;
	const late = evaluated ? evaluatedLate(analysis, texts, line) : [];
	if (texts.size === 0 && late.length === 0) return analysis;
	if (depth >= MAX_DEPTH) return { ...analysis, unreadScripts: true };
	const scripts = [
		...[...texts].map(([text, certain]) => ({ certain, read: withItsScripts(analyzeBash(text), depth + 1, evaluated, line) })),
		...late.map((read) => ({ certain: false, read: withItsScripts(read, depth + 1, evaluated, line) })),
	];
	const all = [analysis, ...scripts.map((script) => script.read)];
	// A segment is named by its place among the segments: the ones of a script stand behind the ones before it.
	let before = 0;
	const processes: number[] = [];
	const order: Order = { until: [], beside: [] };
	// The texts bash may evaluate late stand behind the line and the scripts it hands a shell.
	const evaluatedFrom = all.length - late.length;
	let lateFrom = Number.POSITIVE_INFINITY;
	const substituted = all.flatMap((one, which) => {
		const offset = before;
		before += one.segments.length;
		if (which === evaluatedFrom) lateFrom = offset;
		for (const at of one.processes) processes.push(at + offset);
		// A script runs behind every command written before it; its commands keep how they stand among each other.
		for (const at of one.order.until) order.until.push(at + offset);
		for (const at of one.order.beside) order.beside.push(at + offset);
		return one.substituted.map((those) => those.map((at) => at + offset));
	});
	// Which command of a line makes bash evaluate such a text is not listed: its commands may start before any command has
	// ended, and each runs behind every command of the line and of the texts, itself included, until the line ends.
	for (let index = 0; index < order.until.length; index++) {
		if (index < lateFrom) order.beside[index] = Math.min(order.beside[index], lateFrom);
		else order.until[index] = Number.POSITIVE_INFINITY;
	}
	return {
		segments: all.flatMap((one) => one.segments),
		piped: all.flatMap((one) => one.piped),
		conditions: all.flatMap((one) => one.conditions),
		substituted,
		processes,
		arrays: all.flatMap((one) => one.arrays),
		uncertain: all.some((one) => one.uncertain),
		order,
		definesFunction: all.some((one) => one.definesFunction),
		opaque: [...new Set(all.flatMap((one) => one.opaque))],
		redirections: all.flatMap((one) => one.redirections),
		inputs: all.flatMap((one) => one.inputs),
		embedded: all.flatMap((one) => one.embedded),
		globWords: all.flatMap((one) => one.globWords),
		tildeWords: all.flatMap((one) => one.tildeWords),
		braceWords: all.flatMap((one) => one.braceWords),
		unlistedBraces: all.some((one) => one.unlistedBraces),
		unreadScripts: all.some((one) => one.unreadScripts === true),
		// The commands of the line are its own; those of a script a program may run are not certain to run, nor is what such a script hands on in its turn.
		mayNotRun: [...analysis.segments.map(() => false), ...scripts.flatMap(({ certain, read }) => read.segments.map((_, index) => !certain || read.mayNotRun?.[index] === true))],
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
function givesItsMessage(grammar: MessageGrammar, args: readonly string[], texts?: Set<number>): boolean {
	let given = false;
	let operands = 0;
	// The words that are the text of a message: what `-m` and `--message` are given, attached or as the next word.
	const text = (at: number): void => {
		texts?.add(at);
	};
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
			if (name === "message") text(equals === -1 ? index + 1 : index);
			if (valued && equals === -1) index++;
			continue;
		}
		for (let at = 1; at < word.length; at++) {
			if (grammar.message.includes(word[at])) {
				if (word[at] === "m") text(at === word.length - 1 ? index + 1 : index);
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
/**
 * The options of sed that take the next word for their own value, and the letters of its short
 * options that do: `sed --help` lists them.
 */
const SED_TAKES_A_WORD: ReadonlySet<string> = new Set(["--expression", "--file", "--line-length"]);
const SED_LETTERS_WITH_A_WORD = "efl";
/** The short options of sed, which may stand in a cluster. */
const SED_SHORT_OPTIONS = /^[nefilErsuz]+$/;
/** The long options of sed that take no value of their own; `--in-place` takes one attached. */
const SED_LONG_OPTIONS: ReadonlySet<string> = new Set(["--quiet", "--silent", "--debug", "--follow-symlinks", "--posix", "--regexp-extended", "--separate", "--sandbox", "--unbuffered", "--null-data", "--help", "--version"]);

/** One address of a sed command, and the range a second one makes: `3`, `$`, `/re/`, `3,5`, `/a/,/b/`. */
const AN_ADDRESS = /^(?:\d+|\$|\/(?:[^/\\]|\\.)*\/)(?:[ \t]*,[ \t]*(?:\d+|\$|\/(?:[^/\\]|\\.)*\/))?/;

/**
 * The files a sed script names: the words of its `r`, `R`, `w` and `W` commands, and of the `w`
 * or `W` flag of an `s`. Everything else in a script is text — a pattern, a replacement — and
 * names no file, so `s/server.pem/tls.pem/` opens neither of the two. Read from each command
 * alone: at the start of a line, behind a `;` or a `}`, and behind the addresses of the command.
 */
function filesOfASedScript(script: string): string[] {
	const files: string[] = [];
	for (const line of script.split("\n")) {
		for (const part of line.split(";")) {
			let command = part.trim();
			// A comment runs to the end of the line.
			if (command.startsWith("#")) continue;
			// One address, or the two of a range, stands in front of the command.
			let stripped = AN_ADDRESS.exec(command);
			if (stripped !== null) {
				command = command.slice(stripped[0].length).trimStart();
				stripped = AN_ADDRESS.exec(command);
				if (stripped !== null) command = command.slice(stripped[0].length).trimStart();
			}
			command = command.replace(/^[{}\s]+/, "");
			const letter = command[0];
			if (letter === undefined) continue;
			if (letter === "r" || letter === "R" || letter === "w" || letter === "W") {
				const named = /^[ \t]+(.+)$/.exec(command.slice(1));
				if (named !== null) files.push(named[1].trim());
				continue;
			}
			if (letter === "s" || letter === "y") {
				const delimiter = command[1];
				if (delimiter === undefined || delimiter === "\\") continue;
				// The two parts the delimiter sets apart, its escapes honoured; what follows them are the flags.
				let at = 2;
				for (let part = 0; part < 2 && at < command.length; part++) {
					while (at < command.length && command[at] !== delimiter) at += command[at] === "\\" ? 2 : 1;
					at++;
				}
				const flags = /^[0-9gpiImM]*[wW][ \t]*(.+)$/.exec(command.slice(at));
				if (flags !== null) files.push(flags[1].trim());
			}
		}
	}
	return files;
}

/**
 * The files a sed invocation opens, as sed's own grammar reads them: the script files `-f` and
 * `--file` give, and the files a command of the script names (`filesOfASedScript`). The script
 * itself is text. Undefined where an option is none of the ones `sed --help` lists: the words
 * are then read as any program's, which names at most what a rule may cover.
 */
function filesOfSed(args: readonly string[]): string[] | undefined {
	const files: string[] = [];
	const scripts: string[] = [];
	let toldAScript = false;
	let operands = false;
	for (let at = 0; at < args.length; at++) {
		const arg = args[at];
		if (operands) {
			files.push(arg);
			continue;
		}
		if (arg === "--") {
			operands = true;
			continue;
		}
		if (arg.startsWith("--")) {
			const equals = arg.indexOf("=");
			const name = equals < 0 ? arg : arg.slice(0, equals);
			if (name === "--in-place" || SED_LONG_OPTIONS.has(name)) continue;
			if (!SED_TAKES_A_WORD.has(name)) return undefined;
			const value = equals < 0 ? args[++at] : arg.slice(equals + 1);
			if (value === undefined) return undefined;
			if (name === "--file") {
				files.push(value);
				toldAScript = true;
			} else if (name === "--expression") {
				scripts.push(value);
				toldAScript = true;
			}
			continue;
		}
		if (arg.startsWith("-") && arg !== "-") {
			for (let letter = 1; letter < arg.length; letter++) {
				const option = arg[letter];
				if (!SED_SHORT_OPTIONS.test(option)) return undefined;
				// The suffix of `-i` is the rest of its word, when one is there: `-i.bak`.
				if (option === "i") break;
				if (!SED_LETTERS_WITH_A_WORD.includes(option)) continue;
				const attached = arg.slice(letter + 1);
				const value = attached === "" ? args[++at] : attached;
				if (value === undefined) return undefined;
				if (option === "f") {
					files.push(value);
					toldAScript = true;
				} else if (option === "e") {
					scripts.push(value);
					toldAScript = true;
				}
				break;
			}
			continue;
		}
		// The first operand is the script when no `-e`, `-f`, `--expression` or `--file` gave one.
		if (!toldAScript) {
			scripts.push(arg);
			toldAScript = true;
			continue;
		}
		files.push(arg);
	}
	for (const script of scripts) files.push(...filesOfASedScript(script));
	return files;
}

/**
 * The files a perl invocation is given: every word as any program's, but the program `-e` and
 * `-E` hold, which is text and names no file by what it holds. The program stands behind the
 * letter in its own word (`-pe'…'`) or in the next one (`-e '…'`), as perl reads it: a word
 * whose letters before the `e` are no option letter (`-Idir/e`) is no option of perl's.
 */
function filesOfPerl(args: readonly string[]): string[] {
	const programs = new Set<string>();
	for (let at = 0; at < args.length; at++) {
		const arg = args[at];
		if (arg === "--") break;
		const given = /^-([A-Za-z]*)[eE](.*)$/.exec(arg);
		if (given === null) continue;
		programs.add(given[2] === "" ? (args[at + 1] ?? "") : given[2]);
	}
	return possibleFiles(args).filter((word) => !programs.has(word));
}

function knownFiles(name: string, args: readonly string[]): string[] | undefined {
	if (name === "sed") return filesOfSed(args);
	if (name === "perl") return filesOfPerl(args);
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
		// The words of a command find is told to run are that command's, judged as one: the guard below reads the expression alone.
		const insideARun = new Set<number>();
		for (let at = 0; at < args.length; at++) {
			if (!FIND_RUNS.has(args[at])) continue;
			let end = at + 1;
			insideARun.add(at);
			while (end < args.length && args[end] !== ";" && args[end] !== "+") insideARun.add(end++);
			insideARun.add(end);
			at = end;
		}
		if (!args.every((arg, at) => insideARun.has(at) || !arg.startsWith("-") || isFindWord(arg))) return undefined;
		// After the link options, the starting points come first; in the expression only a few
		// tests take a file.
		let first = 0;
		while (["-H", "-P"].includes(args[first])) first++;
		let expression = first;
		while (expression < args.length && !(args[expression].startsWith("-") || args[expression] === "(" || args[expression] === "!")) expression++;
		const files = args.slice(first, expression);
		for (let index = expression; index < args.length - 1; index++) {
			if (FIND_FILE_TESTS.test(args[index])) files.push(args[index + 1]);
			// What a find is told to run is a command of its own, judged as one: its words are the operands of its program, `{}` aside.
			if (FIND_RUNS.has(args[index])) {
				let end = index + 1;
				while (end < args.length && args[end] !== ";" && args[end] !== "+") end++;
				files.push(...pathArguments(args.slice(index + 1, end).filter((word) => word !== "{}")));
				index = end;
			}
		}
		return files;
	}
	if (name === "xargs") {
		// The file `-a` gives xargs to read, and what the command it runs is given: a command of its own.
		const files: string[] = [];
		for (let at = 0; at < args.length; at++) {
			const arg = args[at];
			if (arg === "-a" || arg === "--arg-file") files.push(args[at + 1] ?? "");
			else if (arg.startsWith("--arg-file=")) files.push(arg.slice("--arg-file=".length));
			// `-a` may stand in a cluster of xargs's options: the rest of its word names the file, or the next word where it ends it.
			else if (arg.startsWith("-") && !arg.startsWith("--") && arg.includes("a", 1)) {
				const atTheA = arg.indexOf("a", 1);
				files.push(atTheA === arg.length - 1 ? (args[at + 1] ?? "") : arg.slice(atTheA + 1));
			}
		}
		for (const run of runByXargs(args, 0, [])) files.push(...pathArguments(run.filter((word) => word !== UNKNOWN_COMMAND)));
		return files;
	}
	if (name === "git") {
		// A commit, a tag or a note told where its message comes from: the text of the message is no
		// file, whatever it names. Every other word may be one, the options git takes in front too.
		const subcommand = afterGitGlobals(args, 0);
		const texts = new Set<number>();
		const messages = Object.hasOwn(GIT_WRITES_A_MESSAGE, args[subcommand] ?? "") ? GIT_WRITES_A_MESSAGE[args[subcommand]] : undefined;
		if (messages !== undefined && givesItsMessage(messages, args.slice(subcommand + 1), texts)) {
			return possibleFiles([...args.slice(0, subcommand), ...args.slice(subcommand + 1).filter((_, at) => !texts.has(at))]);
		}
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

/** Builtins that declare a name as a reference to another variable, with `-n`. */
const REFERS = new Set(["declare", "typeset", "local"]);

/** Builtins that give a variable a value by its name: `read NAME`, `printf -v NAME`, `for NAME in`, a reference declared to it. */
const SETS_BY_NAME = new Set(["read", "printf", "mapfile", "readarray", "for", "select", "declare", "typeset", "local", "export", "readonly", "unset", "getopts"]);

/**
 * Whether a line gives a variable a value: by an assignment, wherever it stands, or by a
 * builtin that is given the name. `byNameOnly` leaves the assignments out, whose value is on
 * the line.
 */
export function setsVariable(segments: readonly (readonly string[])[], name: string, byNameOnly = false): boolean {
	const assigned = (word: string): boolean => word.startsWith(`${name}=`) || word.startsWith(`${name}+=`) || word.startsWith(`${name}[`);
	// The name as a builtin may be given it: a word of its own, the value attached to an option
	// (`-vNAME`, `-raNAME`), the target of a reference (`r=NAME`), each with an element behind it.
	const names = (word: string): boolean => {
		const bare = word.replace(/\[.*$/s, "");
		return bare === name || bare.endsWith(`=${name}`) || (word.startsWith("-") && bare.endsWith(name));
	};
	const named = (words: readonly string[]): boolean => words.some((word) => SETS_BY_NAME.has(word)) && words.some(names);
	// A name declared as a reference stands for whatever variable it is pointed at later on the line.
	const refers = (words: readonly string[]): boolean => words.some((word) => REFERS.has(word)) && words.some((word) => /^-[A-Za-z]*n/.test(word));
	return segments.some((words) => (!byNameOnly && words.some(assigned)) || named(words) || refers(words));
}

/** The variable by which bash is told which files of the PATH to pass over when it looks a name up. */
export const PASSES_OVER_PROGRAMS = "EXECIGNORE";

/**
 * Whether a line gives a name a program to run that its words do not show: bash's table of
 * commands written into (`hash -p`, `BASH_CMDS`), the files of the PATH it is told to pass
 * over (`EXECIGNORE`, set in a command of its own), or an alias defined where bash expands
 * aliases (the option of that name, or the mode of the standard). A rule on a command names
 * a program by a word of the line: such a line may run any.
 */
export function bindsNamesToPrograms(analysis: BashAnalysis): boolean {
	const words = analysis.segments.flat();
	const commands = analysis.segments.flatMap((segment) => commandForms(segment));
	if (commands.some((form) => form[0] === "hash" && form.slice(1).some((word) => /^-[A-Za-z]*p/.test(word)))) return true;
	if (words.some((word) => /^BASH_CMDS(?:\[|\+?=)/.test(word))) return true;
	if (setsVariable(analysis.segments, PASSES_OVER_PROGRAMS)) return true;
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
