/**
 * Filter for the results of pi's grep tool.
 *
 * A search over a directory is judged on the directory, but it returns lines of the files
 * inside, some of which a deny rule may cover. pi prints `file:line: text` for a match and
 * `file-line- text` for a context line. A file or directory name may itself contain `:12: ` or
 * `-12- `, so the place where the name ends cannot be told from the line alone: a line is
 * dropped as soon as any possible name is a denied file.
 *
 * pi does not escape names: a name that holds a line break is printed over several lines, the
 * text after the last one. A line none of whose possible names is an entry on disk is the
 * start of such a name, and the line after it is read with it in front. And for an entry whose
 * path, relative to the search root, starts with "..", pi prints its base name alone: the
 * caller says which denied files such a name may stand for.
 */

const NAME_END = /[:-]\d+[:-] /g;
/** How many line breaks a name may hold and still be read back. */
export const MOST_BREAKS = 8;

export interface NameChecks {
	/** Whether a name printed for a file stands for a denied file. */
	isDenied: (file: string) => boolean;
	/** Whether a name, as printed, is an entry that exists: a line that names one is complete. */
	exists?: (file: string) => boolean;
	/** Whether a base name printed alone may stand for a denied file. */
	baseNameDenied?: (name: string) => boolean;
}

export function withoutDeniedLines(text: string, checks: NameChecks | ((file: string) => boolean)): { text: string; omitted: number } {
	const { isDenied, exists = () => true, baseNameDenied = () => false } = typeof checks === "function" ? { isDenied: checks } : checks;
	const lines = text.split("\n");
	const names = (line: string, head: string): string[] =>
		[...line.matchAll(NAME_END)].map((match) => match.index as number).filter((end) => head !== "" || end > 0).map((end) => head + line.slice(0, end));
	let omitted = 0;
	const kept: string[] = [];
	// The lines before this one that name no existing entry: the start of a name with a line break.
	let open: string[] = [];
	for (const line of lines) {
		const candidates = names(line, "");
		for (let from = 0; from < open.length; from++) candidates.push(...names(line, `${open.slice(from).join("\n")}\n`));
		const drop = (open.length > MOST_BREAKS && candidates.length > 0) || candidates.some((name) => isDenied(name) || (!name.includes("\n") && !name.includes("/") && baseNameDenied(name)));
		if (drop) omitted++;
		else kept.push(line);
		const complete = candidates.some((name) => exists(name));
		open = complete ? [] : [...open, line];
	}
	return { text: kept.join("\n"), omitted };
}

/**
 * What ripgrep's standard error may say when pi returns it as the error of a call: an I/O
 * error naming a path, its own report of a bad pattern or of the call's own --glob. Anything
 * else (a line of an ignore file it could not parse, quoted) is left out.
 */
export function grepErrorWithoutContent(text: string, glob: string | undefined): { text: string; omitted: number } {
	// pi's own errors (a path not found, a malformed file URL) come before ripgrep runs.
	if (!text.startsWith("rg: ")) return { text, omitted: 0 };
	const kept: string[] = [];
	let omitted = 0;
	let inRegexError = false;
	for (const line of text.split("\n")) {
		if (line === "rg: regex parse error:") inRegexError = true;
		const keep =
			inRegexError ||
			/^rg: \.?\/.* \(os error \d+\)$/.test(line) ||
			(glob !== undefined && line.startsWith(`rg: error parsing glob '${glob}'`)) ||
			/^(?:Path not found: |Failed to run ripgrep|ripgrep (?:exited|\(rg\) is not)|Operation aborted)/.test(line);
		if (inRegexError && /^error: /.test(line)) inRegexError = false;
		if (keep) kept.push(line);
		else omitted++;
	}
	return { text: kept.join("\n"), omitted };
}
