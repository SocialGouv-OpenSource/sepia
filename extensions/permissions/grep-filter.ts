/**
 * Filter for the results of pi's grep tool.
 *
 * A search over a directory is judged on the directory, but it returns lines of the files
 * inside, some of which a deny rule may cover. pi prints `file:line: text` for a match and
 * `file-line- text` for a context line. A file or directory name may itself contain `:12: ` or
 * `-12- `, so the place where the name ends cannot be told from the line alone: a line is
 * dropped as soon as any possible name is a denied file.
 */

const NAME_END = /[:-]\d+[:-] /g;

export function withoutDeniedLines(text: string, isDenied: (file: string) => boolean): { text: string; omitted: number } {
	let omitted = 0;
	const kept = text.split("\n").filter((line) => {
		for (const match of line.matchAll(NAME_END)) {
			if (match.index > 0 && isDenied(line.slice(0, match.index))) {
				omitted++;
				return false;
			}
		}
		return true;
	});
	return { text: kept.join("\n"), omitted };
}
