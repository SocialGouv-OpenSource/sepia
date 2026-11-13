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
	// The lines before this one that name no existing entry: the start of a name with a line
	// break. No more of them are held than a name may have breaks, so that the work on a line
	// does not grow with the lines before it.
	let open: string[] = [];
	// More lines than that named nothing: a name longer than is read back may be under way.
	let beyond = false;
	for (const line of lines) {
		const alone = names(line, "");
		const candidates = [...alone];
		for (let from = 0; from < open.length; from++) candidates.push(...names(line, `${open.slice(from).join("\n")}\n`));
		const complete = candidates.some((name) => exists(name));
		// A line that names a file that is there is that file's, whatever came before it. One
		// that names none, after more such lines than are held, cannot be told from the end of
		// a denied name: it is left out.
		const drop = candidates.some((name) => isDenied(name) || (!name.includes("\n") && !name.includes("/") && baseNameDenied(name))) || (beyond && alone.length > 0 && !complete);
		if (drop) omitted++;
		else kept.push(line);
		if (complete) {
			open = [];
			beyond = false;
		} else {
			open.push(line);
			if (open.length > MOST_BREAKS) {
				open.shift();
				beyond = true;
			}
		}
	}
	return { text: kept.join("\n"), omitted };
}

/** What ripgrep writes in front of a line of an ignore file it could not read as a pattern: the line itself follows, on the same line of the error. */
const QUOTES_A_FILE = "error parsing glob";

/**
 * What ripgrep's standard error may say when pi returns it as the error of a call. ripgrep
 * quotes there each line of an ignore file it could not read as a pattern, a link in the
 * place of one included, always behind the same words and on the same line: every line
 * with those words is left out. Lines are judged one by one and not by what stands above
 * them: ripgrep prints names as they are, and a name with a line break can put any line
 * there, the first words of another kind of error included. The one line kept with those
 * words is the first, when it is ripgrep's report on the glob of the call itself, which it
 * makes before it reads any file.
 */
export function grepErrorWithoutContent(text: string, glob: string | undefined): { text: string; omitted: number } {
	// pi's own errors (a path not found, a malformed file URL) come before ripgrep runs.
	if (!text.startsWith("rg: ")) return { text, omitted: 0 };
	const kept: string[] = [];
	let omitted = 0;
	text.split("\n").forEach((line, index) => {
		const ownGlob = index === 0 && glob !== undefined && line.startsWith(`rg: ${QUOTES_A_FILE} '${glob}'`) && line.split(QUOTES_A_FILE).length === 2;
		if (line.includes(QUOTES_A_FILE) && !ownGlob) omitted++;
		else kept.push(line);
	});
	return { text: kept.join("\n"), omitted };
}
