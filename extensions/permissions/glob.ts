/**
 * Minimal glob matching for permission rules.
 *
 * Two dialects share one compiler:
 * - path globs: `*` and `?` stop at `/`, `**` crosses directories;
 * - text globs (bash commands, URLs, tool names): `*` matches any run of characters.
 */

const REGEX_SPECIALS = /[.+^${}()|[\]\\]/g;

function escapeLiteral(text: string): string {
	return text.replace(REGEX_SPECIALS, "\\$&");
}

/** A rule's glob is compiled once: the same few rules are matched against every path of every call. */
const compiledPathGlobs = new Map<string, RegExp>();
const compiledTextGlobs = new Map<string, RegExp>();

/**
 * Compile a path glob into an anchored regular expression. A file name may hold any character
 * but `/` and NUL, a line break included: `*`, `?` and `**` match those too.
 */
export function pathGlobToRegExp(glob: string): RegExp {
	const known = compiledPathGlobs.get(glob);
	if (known) return known;
	let source = "";
	let index = 0;
	while (index < glob.length) {
		const char = glob[index];
		if (char === "*") {
			if (glob[index + 1] === "*") {
				// `**/` matches zero or more whole directories; a trailing `**` matches the rest.
				if (glob[index + 2] === "/") {
					source += "(?:.*/)?";
					index += 3;
				} else {
					source += ".*";
					index += 2;
				}
				continue;
			}
			source += "[^/]*";
		} else if (char === "?") {
			source += "[^/]";
		} else {
			source += escapeLiteral(char);
		}
		index++;
	}
	const compiled = new RegExp(`^${source}$`, "s");
	compiledPathGlobs.set(glob, compiled);
	return compiled;
}

/** Compile a text glob into an anchored regular expression where `*` matches anything. */
export function textGlobToRegExp(glob: string): RegExp {
	const known = compiledTextGlobs.get(glob);
	if (known) return known;
	const source = glob
		.split("*")
		.map((part) => part.split("?").map(escapeLiteral).join("."))
		.join("[\\s\\S]*");
	const compiled = new RegExp(`^${source}$`);
	compiledTextGlobs.set(glob, compiled);
	return compiled;
}

export function matchesPathGlob(glob: string, path: string): boolean {
	return pathGlobToRegExp(glob).test(path);
}

export function matchesTextGlob(glob: string, text: string): boolean {
	return textGlobToRegExp(glob).test(text);
}

/** Whether some text `glob` matches starts with `start`: a beginning of the pattern matches it, and the rest of the pattern can always go on from there. */
export function textGlobMayStartWith(glob: string, start: string): boolean {
	for (let end = 0; end <= glob.length; end++) {
		if (matchesTextGlob(glob.slice(0, end), start)) return true;
	}
	return false;
}
