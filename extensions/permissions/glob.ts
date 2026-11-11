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

/** Compile a path glob into an anchored regular expression. */
export function pathGlobToRegExp(glob: string): RegExp {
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
	return new RegExp(`^${source}$`);
}

/** Compile a text glob into an anchored regular expression where `*` matches anything. */
export function textGlobToRegExp(glob: string): RegExp {
	const source = glob
		.split("*")
		.map((part) => part.split("?").map(escapeLiteral).join("."))
		.join("[\\s\\S]*");
	return new RegExp(`^${source}$`);
}

export function matchesPathGlob(glob: string, path: string): boolean {
	return pathGlobToRegExp(glob).test(path);
}

export function matchesTextGlob(glob: string, text: string): boolean {
	return textGlobToRegExp(glob).test(text);
}
