/**
 * Minimal glob matching for permission rules.
 *
 * Two dialects:
 * - path globs: `*` and `?` stop at `/`, `**` crosses directories;
 * - text globs (bash commands, URLs, tool names): `*` matches any run of characters.
 *
 * A pattern is written by whoever writes a rule, a project that is not trusted included, and
 * is matched against every call: the time a match takes is bounded by the length of the
 * pattern times the length of the text, whatever the pattern holds. No pattern is handed to
 * a regular expression, which may try every way of sharing a text among its stars.
 */

/** One step of a pattern: a character, or a mark with what it may stand for. */
type Step =
	| { kind: "character"; character: string }
	/** One character: any but `/` in a path, any but the end of a line in a text. */
	| { kind: "one" }
	/** Any run of characters that `one` stands for, the empty one included; any character at all in a text. */
	| { kind: "run" }
	/** Path globs only. Any run of characters, `/` included. */
	| { kind: "anything" }
	/** Path globs only. Whole directories: nothing, or any run of characters that ends with `/`. */
	| { kind: "directories" };

function pathSteps(glob: string): Step[] {
	const steps: Step[] = [];
	let index = 0;
	while (index < glob.length) {
		const character = glob[index];
		if (character === "*" && glob[index + 1] === "*") {
			// `**/` matches zero or more whole directories; any other `**` matches the rest.
			const directories = glob[index + 2] === "/";
			steps.push({ kind: directories ? "directories" : "anything" });
			index += directories ? 3 : 2;
			continue;
		}
		steps.push(character === "*" ? { kind: "run" } : character === "?" ? { kind: "one" } : { kind: "character", character });
		index++;
	}
	return steps;
}

function textSteps(glob: string): Step[] {
	return [...Array(glob.length).keys()].map((index): Step => (glob[index] === "*" ? { kind: "run" } : glob[index] === "?" ? { kind: "one" } : { kind: "character", character: glob[index] }));
}

/** The characters that end a line: `?` in a text glob stands for none of them. */
const ENDS_A_LINE = new Set(["\n", "\r", "\u2028", "\u2029"]);

/**
 * Whether the steps match the whole text. The places of the text the steps taken so far may
 * have reached are kept, and each step moves them all at once: a file name may hold any
 * character but `/` and NUL, a line break included, and `*`, `?` and `**` match those too.
 */
function matches(steps: readonly Step[], text: string, path: boolean): boolean {
	const length = text.length;
	const single = (character: string): boolean => (path ? character !== "/" : !ENDS_A_LINE.has(character));
	let reached = new Uint8Array(length + 1);
	reached[0] = 1;
	for (const step of steps) {
		const next = new Uint8Array(length + 1);
		let any = 0;
		for (let at = 0; at <= length; at++) {
			if (step.kind === "character") {
				if (at > 0 && reached[at - 1] === 1 && text[at - 1] === step.character) next[at] = 1;
			} else if (step.kind === "one") {
				if (at > 0 && reached[at - 1] === 1 && single(text[at - 1])) next[at] = 1;
			} else if (step.kind === "run") {
				// A run goes on from where it was, by one more character it may hold: any, in a text.
				if (reached[at] === 1 || (at > 0 && next[at - 1] === 1 && (!path || text[at - 1] !== "/"))) next[at] = 1;
			} else if (step.kind === "anything") {
				if (reached[at] === 1 || (at > 0 && next[at - 1] === 1)) next[at] = 1;
			} else {
				// Nothing, or anything from a place reached before, up to a `/`.
				if (reached[at] === 1 || (at > 0 && any === 1 && text[at - 1] === "/")) next[at] = 1;
				if (reached[at] === 1) any = 1;
			}
		}
		reached = next;
	}
	return reached[length] === 1;
}

export function matchesPathGlob(glob: string, path: string): boolean {
	return matches(pathSteps(glob), path, true);
}

export function matchesTextGlob(glob: string, text: string): boolean {
	return matches(textSteps(glob), text, false);
}

/** Whether some text `glob` matches starts with `start`: a beginning of the pattern matches it, and the rest of the pattern can always go on from there. */
export function textGlobMayStartWith(glob: string, start: string): boolean {
	for (let end = 0; end <= glob.length; end++) {
		if (matchesTextGlob(glob.slice(0, end), start)) return true;
	}
	return false;
}
