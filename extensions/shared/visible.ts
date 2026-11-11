/**
 * Text as it may be shown in a dialog or a notification.
 *
 * Whatever comes from a command, a file name, a repository or another agent may carry terminal
 * escape sequences: sent to the terminal as they are, they erase or repaint what the user
 * reads, up to making "allow" read "refuse". Everything of that kind goes through here first.
 */

/** Control characters other than the line feed, and the invisible characters that reorder or hide text. */
const UNPRINTABLE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;

/** Spell out every character that would act on the terminal instead of being shown. Line feeds stay. */
export function printable(text: string): string {
	return text.replace(UNPRINTABLE, (char) => {
		const code = char.charCodeAt(0);
		return code < 0x100 ? `\\x${code.toString(16).padStart(2, "0")}` : `\\u${code.toString(16).padStart(4, "0")}`;
	});
}

/**
 * Like `printable`, for a value shown as one item: a line break stays a line break, marked so
 * that the next line cannot pass for a new item.
 */
export function visible(text: string): string {
	return printable(text.replace(/\r?\n/g, "\u23ce\n    "));
}

/** Rows a dialog may use for the text it asks about, so that its choices stay on screen. */
const PAGE_ROWS = 14;
/** Width assumed when counting rows: a narrower terminal wraps more, a wider one less. */
const PAGE_COLUMNS = 80;

/**
 * Cut a text into pages that fit a dialog. Nothing is dropped: a text too tall for one dialog
 * is shown over several, so that what is approved has been on screen in full.
 */
export function pages(text: string): string[] {
	const result: string[] = [];
	let current: string[] = [];
	let rows = 0;
	const flush = () => {
		if (current.length > 0) result.push(current.join("\n"));
		current = [];
		rows = 0;
	};
	const capacity = PAGE_ROWS * PAGE_COLUMNS;
	for (const line of text.split("\n")) {
		// A line longer than a whole page is cut into page-sized pieces.
		for (let start = 0; start === 0 || start < line.length; start += capacity) {
			const piece = line.slice(start, start + capacity);
			const needed = Math.max(1, Math.ceil(piece.length / PAGE_COLUMNS));
			if (rows + needed > PAGE_ROWS) flush();
			current.push(piece);
			rows += needed;
		}
	}
	flush();
	return result.length > 0 ? result : [""];
}
