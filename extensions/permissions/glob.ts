/**
 * Minimal glob matching for permission rules.
 *
 * Two dialects:
 * - path globs: `*` and `?` stop at `/`, `**` crosses directories;
 * - text globs (bash commands, URLs, tool names): `*` matches any run of characters.
 *
 * A pattern is written by whoever writes a rule, a project that is not trusted included, and
 * is matched against every call. No pattern is handed to a regular expression, which may try
 * every way of sharing a text among its stars, and a pattern is read only as far as the text
 * keeps up with it:
 * - a text glob is cut at its stars as it goes, and each piece is looked for once, from where
 *   the one before it ended. The time is the length of the text, plus what was read of the
 *   pattern; for a piece with a `?` that the text follows, that length times the machine
 *   words the piece takes.
 * - a path glob is taken mark by mark over the places of the path it may have reached, which
 *   only move forward: at most the square of the length of the path, whatever the pattern.
 */

/** The characters that end a line: `?` in a text glob stands for none of them. */
const ENDS_A_LINE = new Set(["\n", "\r", "\u2028", "\u2029"]);

/**
 * What a part of a path glob is: the characters between two marks, or a mark.
 *   one          one character, any but `/`;
 *   run          any run of characters but `/`, the empty one included;
 *   anything     any run of characters, `/` included;
 *   directories  whole directories: nothing, or any run of characters that ends with `/`.
 */
type Part = "literal" | "one" | "run" | "anything" | "directories";

const SLASH = "/".charCodeAt(0);

/**
 * The places of a path a glob may have reached once it is read to its end, between the first
 * and the last of them; undefined when none is. A file name may hold any character but `/`
 * and NUL, a line break included, and `*`, `?` and `**` match those too.
 *
 * The glob is read part by part, and no further than the part that leaves no place reached.
 * A part that takes a character moves the first place reached forward, so no more of them
 * than the path has characters are read; marks that follow one another and reach together
 * what one of them reaches are read as that one.
 */
function reachedInPath(glob: string, text: string): { places: Uint8Array; first: number; last: number } | undefined {
	const length = text.length;
	let reached = new Uint8Array(length + 1);
	let next = new Uint8Array(length + 1);
	reached[0] = 1;
	let first = 0;
	let last = 0;
	let before: Part | undefined;
	// The next mark of each kind from the place read on: looked for again only once it is passed.
	let star = glob.indexOf("*");
	let question = glob.indexOf("?");
	let index = 0;
	while (index < glob.length) {
		const character = glob[index];
		let part: Part;
		let end = index + 1;
		if (character === "*" && glob[index + 1] === "*") {
			// `**/` matches zero or more whole directories; any other `**` matches the rest.
			part = glob[index + 2] === "/" ? "directories" : "anything";
			end = index + (part === "directories" ? 3 : 2);
		} else if (character === "*" || character === "?") {
			part = character === "*" ? "run" : "one";
		} else {
			part = "literal";
			if (star !== -1 && star < index) star = glob.indexOf("*", index);
			if (question !== -1 && question < index) question = glob.indexOf("?", index);
			end = Math.min(star === -1 ? glob.length : star, question === -1 ? glob.length : question);
		}
		const from = index;
		index = end;
		// After `**` every later place is reached already, and the same mark twice reaches what it reaches once.
		if (part !== "literal" && part !== "one" && (before === "anything" || before === part)) continue;
		before = part;
		// The first and the last place this part reaches.
		let low = -1;
		let high = -1;
		if (part === "literal") {
			const literal = glob.slice(from, end);
			for (let at = first; at <= last; at++) {
				if (reached[at] !== 1 || !text.startsWith(literal, at)) continue;
				high = at + literal.length;
				next[high] = 1;
				if (low === -1) low = high;
			}
		} else if (part === "one") {
			for (let at = first; at <= last && at < length; at++) {
				if (reached[at] !== 1 || text.charCodeAt(at) === SLASH) continue;
				high = at + 1;
				next[high] = 1;
				if (low === -1) low = high;
			}
		} else if (part === "run") {
			// A run goes on from where it was, by one more character it may hold.
			low = first;
			for (let at = first; at <= length; at++) {
				if ((at <= last && reached[at] === 1) || (at > first && next[at - 1] === 1 && text.charCodeAt(at - 1) !== SLASH)) {
					next[at] = 1;
					high = at;
				} else if (at > last) break;
			}
		} else if (part === "anything") {
			next.fill(1, first, length + 1);
			low = first;
			high = length;
		} else {
			// Nothing, or anything from a place reached before, up to a `/`.
			low = first;
			for (let at = first; at <= length; at++) {
				if ((at <= last && reached[at] === 1) || (at > first && text.charCodeAt(at - 1) === SLASH)) {
					next[at] = 1;
					high = at;
				}
			}
		}
		if (low === -1) return undefined;
		reached.fill(0, first, last + 1);
		const cleared = reached;
		reached = next;
		next = cleared;
		first = low;
		last = high;
	}
	return { places: reached, first, last };
}

export function matchesPathGlob(glob: string, path: string): boolean {
	const reached = reachedInPath(glob, path);
	return reached !== undefined && reached.last === path.length;
}

/**
 * Whether a path glob covers a path as an ignore file would: it matches the path, or one of
 * the directories above it, each written with or without a final `/`. What a directory holds
 * goes with the directory. `holds` says of a directory above the path whether it counts: it
 * is given the directory as the path writes it, the empty text for the one the path starts
 * at. The path itself always counts.
 */
export function pathGlobCovers(glob: string, path: string, holds?: (directory: string) => boolean): boolean {
	const text = path.endsWith("/") ? path : `${path}/`;
	const reached = reachedInPath(glob, text);
	if (reached === undefined) return false;
	// The path itself ends in front of the final `/` of the text, or after it.
	const itself = text.length - 1;
	// A beginning of the path that ends where a name ends: in front of a `/`, or just after one.
	// The longest first: the path itself, then the directory nearest to it.
	for (let at = reached.last; at >= Math.max(reached.first, 1); at--) {
		if (reached.places[at] !== 1) continue;
		const after = text[at - 1] === "/";
		if (!after && text[at] !== "/") continue;
		if (holds === undefined || at >= itself || holds(text.slice(0, after ? at - 1 : at))) return true;
	}
	return false;
}

/** Whether a piece of a text glob, which holds no `*`, matches the text from a place on. */
function pieceMatchesAt(piece: string, text: string, at: number): boolean {
	if (at < 0 || at + piece.length > text.length) return false;
	for (let index = 0; index < piece.length; index++) {
		const expected = piece[index];
		const found = text[at + index];
		if (expected === "?" ? ENDS_A_LINE.has(found) : expected !== found) return false;
	}
	return true;
}

/**
 * The first place from `from` to `last` where a piece of a text glob matches, or -1. A piece
 * without a `?` is a string to look for. One with a `?` is followed over the text with one
 * bit for each of its characters: the bits set say which beginnings of the piece end at the
 * character just read, and each character of the text moves them all at once.
 */
function findPiece(piece: string, text: string, from: number, last: number): number {
	if (last < from) return -1;
	if (!piece.includes("?")) {
		const at = text.indexOf(piece, from);
		return at === -1 || at > last ? -1 : at;
	}
	const words = Math.ceil(piece.length / 32);
	const masks = new Map<string, Int32Array>();
	// Which characters of the piece a character of the text may stand where.
	const maskOf = (character: string): Int32Array => {
		const mask = new Int32Array(words);
		const any = !ENDS_A_LINE.has(character);
		for (let index = 0; index < piece.length; index++) {
			if (piece[index] === "?" ? any : piece[index] === character) mask[index >> 5] |= 1 << (index & 31);
		}
		masks.set(character, mask);
		return mask;
	};
	const state = new Int32Array(words);
	const whole = 1 << ((piece.length - 1) & 31);
	// The first character of the piece that is no `?`: where no beginning of the piece is under way, the next one starts at one of those.
	const anchor = piece.search(/[^?]/);
	let under = false;
	for (let at = from; at < last + piece.length; at++) {
		if (!under && anchor !== -1) {
			const next = text.indexOf(piece[anchor], at + anchor);
			if (next === -1 || next - anchor > last) return -1;
			at = next - anchor;
		}
		const mask = masks.get(text[at]) ?? maskOf(text[at]);
		let carry = 1;
		let any = 0;
		for (let word = 0; word < words; word++) {
			const before = state[word];
			state[word] = ((before << 1) | carry) & mask[word];
			carry = before >>> 31;
			any |= state[word];
		}
		under = any !== 0;
		if ((state[words - 1] & whole) !== 0) return at - piece.length + 1;
	}
	return -1;
}

/**
 * Whether a text glob matches the whole text. Between two stars only the first place a piece
 * matches counts: a star takes whatever stands before it, so nothing later is reached that
 * this place does not reach. The pieces are cut as they are looked for: a pattern is not
 * read beyond the piece the text does not hold.
 */
export function matchesTextGlob(glob: string, text: string): boolean {
	const star = glob.indexOf("*");
	if (star === -1) return glob.length === text.length && pieceMatchesAt(glob, text, 0);
	const final = glob.lastIndexOf("*");
	const limit = text.length - (glob.length - final - 1);
	if (star > limit || !pieceMatchesAt(glob.slice(0, star), text, 0) || !pieceMatchesAt(glob.slice(final + 1), text, limit)) return false;
	let at = star;
	for (let from = star + 1; from <= final; ) {
		const to = glob.indexOf("*", from);
		if (to > from) {
			const found = findPiece(glob.slice(from, to), text, at, limit - (to - from));
			if (found === -1) return false;
			at = found + (to - from);
		}
		from = to + 1;
	}
	return true;
}

/**
 * Whether some text `glob` matches starts with `start`: a beginning of the pattern matches it,
 * and the rest of the pattern can always go on from there. That beginning is as long as
 * `start` when no star stands in it, and ends with the first star otherwise.
 */
export function textGlobMayStartWith(glob: string, start: string): boolean {
	const star = glob.indexOf("*");
	const piece = star === -1 ? glob : glob.slice(0, star);
	if (piece.length >= start.length) return pieceMatchesAt(piece.slice(0, start.length), start, 0);
	return star !== -1 && pieceMatchesAt(piece, start, 0);
}
