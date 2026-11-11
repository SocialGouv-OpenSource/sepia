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

/** Control characters other than the tab and the line feed, and the invisible characters that reorder or hide text. */
const ACTS_ON_SCREEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;

/** Whether a text, written to a terminal as it is, would do something other than show its characters. */
export function actsOnScreen(text: string): boolean {
	return ACTS_ON_SCREEN.test(text);
}

/**
 * Columns a text takes on a terminal, never fewer than it really does: every character from
 * U+1100 on is counted as two, which is what the wide ones (CJK, emoji) take.
 */
export function displayWidth(text: string): number {
	let width = 0;
	for (const char of text) width += (char.codePointAt(0) as number) >= 0x1100 ? 2 : 1;
	return width;
}

/** The size of a page: what a dialog may use for the text it asks about, so that its choices stay on screen. */
export interface PageSize {
	rows: number;
	columns: number;
}

export const DEFAULT_PAGE: PageSize = { rows: 14, columns: 80 };

/** The page that fits a terminal of this size, with room left for the dialog's title and choices. */
export function pageFor(terminal: { rows?: number; columns?: number }): PageSize {
	return {
		rows: Math.max(4, Math.min(DEFAULT_PAGE.rows, (terminal.rows ?? 24) - 10)),
		columns: Math.max(20, (terminal.columns ?? DEFAULT_PAGE.columns) - 4),
	};
}

/**
 * Cut a text into pages that fit a dialog. Nothing is dropped: a text too tall for one dialog
 * is shown over several, so that what is approved has been on screen in full.
 */
export function pages(text: string, size: PageSize = DEFAULT_PAGE): string[] {
	const result: string[] = [];
	let current: string[] = [];
	let rows = 0;
	const flush = () => {
		if (current.length > 0) result.push(current.join("\n"));
		current = [];
		rows = 0;
	};
	const capacity = size.rows * size.columns;
	for (const line of text.split("\n")) {
		// A line wider than a whole page is cut into page-sized pieces, counted in columns.
		const pieces: string[] = [];
		let piece = "";
		let width = 0;
		for (const char of line) {
			const charWidth = displayWidth(char);
			if (width + charWidth > capacity) {
				pieces.push(piece);
				piece = "";
				width = 0;
			}
			piece += char;
			width += charWidth;
		}
		pieces.push(piece);
		for (const part of pieces) {
			const needed = Math.max(1, Math.ceil(displayWidth(part) / size.columns));
			if (rows + needed > size.rows) flush();
			current.push(part);
			rows += needed;
		}
	}
	flush();
	return result.length > 0 ? result : [""];
}
