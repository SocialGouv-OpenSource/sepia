/**
 * Text as it may be shown in a dialog or a notification.
 *
 * Whatever comes from a command, a file name, a repository or another agent may carry terminal
 * escape sequences: sent to the terminal as they are, they erase or repaint what the user
 * reads, up to making "allow" read "refuse". Everything of that kind goes through here first.
 */

/**
 * The characters that do not show as themselves, read from Unicode's own properties as the
 * running engine knows them, never listed by hand: the controls (Cc), the format characters
 * (Cf, the marks that set the direction of text among them), the code points a renderer draws
 * as nothing (`Default_Ignorable_Code_Point`: zero-width characters, variation selectors, tags,
 * fillers) and the line and paragraph separators (Zl, Zp). Each of them can act on a terminal,
 * or hide or reorder the text around it on a page.
 */
const NOT_SHOWN = String.raw`[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]`;
const EACH_NOT_SHOWN = new RegExp(NOT_SHOWN, "gu");
const ONE_NOT_SHOWN = new RegExp(NOT_SHOWN, "u");

/** A character written by its code point, as JavaScript writes it in a string. */
function spelledOut(char: string): string {
	const code = char.codePointAt(0) as number;
	const hex = code.toString(16);
	return code < 0x100 ? `\\x${hex.padStart(2, "0")}` : code <= 0xffff ? `\\u${hex.padStart(4, "0")}` : `\\u{${hex}}`;
}

/** Spell out every character that would act on the terminal, or hide or move text, instead of being shown. Line feeds stay. */
export function printable(text: string): string {
	return text.replace(EACH_NOT_SHOWN, (char) => (char === "\n" ? char : spelledOut(char)));
}

/**
 * A text the user is given to edit, whose edited form is the answer: a tab stays a tab, and
 * only what would act on the screen or hide in the text is spelled out.
 */
export function editable(text: string): string {
	return text.replace(EACH_NOT_SHOWN, (char) => (char === "\n" || char === "\t" ? char : spelledOut(char)));
}

/**
 * Whether every character of a text shows as itself: none is one printable() spells out, nor a
 * line feed or a tab. A rule saved for a line is read back as text and shown in a dialog.
 */
export function showsAsItself(text: string): boolean {
	return !ONE_NOT_SHOWN.test(text);
}

/**
 * Like `printable`, for a value shown as one item: a line break stays a line break, marked so
 * that the next line cannot pass for a new item.
 */
export function visible(text: string): string {
	return printable(text.replace(/\r?\n/g, "\u23ce\n    "));
}

/**
 * A text shown as one item of a list: spelled out like `visible`, without marking again a
 * line break that already carries its mark.
 */
export function oneItem(text: string): string {
	return printable(text.replace(/(?<!\u23ce)\r?\n/g, "\u23ce\n    "));
}

/** What does not show as itself but the line feed and the tab, which a terminal shows as a line break and blanks. */
const ACTS_ON_SCREEN = new RegExp(String.raw`(?![\n\t])${NOT_SHOWN}`, "u");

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

/**
 * Rows of pi's terminal that a select dialog takes besides its title and its choices: its two
 * borders, its four blank rows and its line of key hints, the three lines pi keeps under it
 * (working directory, usage, statuses) and the row it keeps above: a dialog that takes that
 * row too is drawn without its last one.
 */
const AROUND_A_DIALOG = 11;
/** A page holds one row at least: a terminal too short for that row and the choices cannot show a dialog whole. */
const FEWEST_ROWS = 1;

/**
 * The page that fits a terminal of this size, under a header of `header` rows and over
 * `choices` rows of choices. A screen whose size is not known gets the default page.
 */
export function pageFor(terminal: { rows?: number; columns?: number }, header = 1, choices = 5, more = 0): PageSize {
	return {
		// The header, a blank row, the page, the choices; `more` is what else is on screen.
		// A page is as tall as the screen leaves it: each one more is a key more to press.
		rows: terminal.rows === undefined ? DEFAULT_PAGE.rows : Math.max(FEWEST_ROWS, terminal.rows - AROUND_A_DIALOG - more - header - 1 - choices),
		columns: Math.max(20, (terminal.columns ?? DEFAULT_PAGE.columns) - 4),
	};
}

/**
 * What ends each piece of a line too long for a page but the last: the line goes on, where no
 * line break stands, on the next page. Without it a cut reads as a break of the line.
 */
export const CONTINUES = "\u21b4";

/**
 * Cut a text into pages that fit a dialog. Nothing is dropped: a text too tall for one dialog
 * is shown over several, so that what is approved has been on screen in full. `rowsOf` says
 * how many rows the screen gives a line; the one that draws the dialog knows best. A line too
 * long for a page is cut into pieces, each but the last marked CONTINUES, the mark measured
 * with its piece.
 */
export function pages(text: string, size: PageSize = DEFAULT_PAGE, rowsOf: (line: string) => number = (line) => Math.ceil(displayWidth(line) / size.columns)): string[] {
	const result: string[] = [];
	let current: string[] = [];
	let rows = 0;
	const flush = () => {
		// A page of blank lines alone holds nothing to read.
		if (current.some((line) => line.trim() !== "")) result.push(current.join("\n"));
		current = [];
		rows = 0;
	};
	// No page holds more characters than it has cells: a start of a line is never measured beyond that.
	const cells = size.rows * size.columns;
	/** A line as pieces that each fit a page: each the longest start of what is left that the screen lays out on a page with its mark. */
	const cut = (line: string): string[] => {
		const points = Array.from(line);
		const pieces: string[] = [];
		let from = 0;
		while (points.length - from > cells || rowsOf(points.slice(from).join("")) > size.rows) {
			// `fits` characters fit a page with the mark (one always goes on it), `over` do not: found by bisection.
			let fits = 1;
			let over = Math.min(points.length - from, cells) + 1;
			while (over - fits > 1) {
				const middle = Math.floor((fits + over) / 2);
				if (rowsOf(`${points.slice(from, from + middle).join("")}${CONTINUES}`) <= size.rows) fits = middle;
				else over = middle;
			}
			pieces.push(`${points.slice(from, from + fits).join("")}${CONTINUES}`);
			from += fits;
		}
		pieces.push(points.slice(from).join(""));
		return pieces;
	};
	for (const line of text.split("\n")) {
		const pieces = cut(line);
		pieces.forEach((part) => {
			const needed = Math.max(1, rowsOf(part));
			if (rows + needed > size.rows) flush();
			current.push(part);
			rows += needed;
		});
	}
	flush();
	return result.length > 0 ? result : [""];
}

/** A screen a paged dialog is drawn on. */
export interface Screen {
	/** The terminal's size, where the dialog is drawn on pi's own terminal. */
	rows?: number;
	columns?: number;
	/** How the screen lays a text out on lines of a width. pi's interface wraps at words. */
	wrap?: (text: string, width: number) => string[];
	/**
	 * Where the screen is a page that scrolls (the local GUI's): the characters of a title one
	 * dialog holds at most. A longer title goes in pages of that many (scrolledPages).
	 */
	scrolls?: number;
}

/** The line of key hints under the choices of pi's dialog. On a narrow terminal it takes more than a row. */
const KEY_HINTS = "\u2191\u2193 navigate  enter select  escape/ctrl+c cancel";

/** A header of more rows than this is paged with the text, under a short title. */
const HEADER_ROWS = 5;
/** Room kept in a header for the place of a page among the others. */
const WIDEST_POSITION = " — page 9999/9999";

/**
 * The titles of the dialogs that show `title`, one per page. A title that fits the screen
 * over its choices is shown as it is. One that does not is cut where its first blank line
 * is: what stands before stays on every page, what follows is paged under it, and the
 * choices come under the last page only. What is below the screen is approved without
 * having been read. `choices` holds the list the last page is shown over, then the list
 * every other page is shown over when it is another: each page is as tall as its own list
 * leaves it. Rows are counted as the screen lays a line out, by its own function where it
 * gives one.
 */
export function dialogPages(title: string, choices: readonly (readonly string[])[], screen: Screen = {}): string[] {
	if (screen.scrolls !== undefined) return scrolledPages(title, screen.scrolls);
	const { columns } = pageFor(screen);
	// pi's dialog draws its title and its choices two columns narrower than the terminal.
	const width = Math.max(1, (screen.columns ?? DEFAULT_PAGE.columns) - 2);
	const wrap = screen.wrap;
	const rowsOf = wrap ? (line: string): number => wrap(line, width).length : (line: string): number => Math.max(1, Math.ceil(displayWidth(line) / columns));
	const tall = (text: string): number => text.split("\n").reduce((rows, line) => rows + rowsOf(line), 0);
	// pi draws a mark of two columns in front of each choice.
	const under = (list: readonly string[]): number => tall(list.map((label) => `\u2192 ${label}`).join("\n"));
	const underTheLast = under(choices[0] ?? []);
	const underTheOthers = under(choices[1] ?? choices[0] ?? []);
	// The rows the key hints take beyond the one that is counted.
	const more = wrap ? wrap(KEY_HINTS, width).length - 1 : 0;
	const blank = title.indexOf("\n\n");
	const asked = blank < 0 ? title : title.slice(0, blank);
	const shown = blank < 0 ? undefined : title.slice(blank + 2);
	// The rows a title may take: what the screen leaves it, or a header and a page where the screen is not known.
	const room = screen.rows === undefined ? HEADER_ROWS + 1 + DEFAULT_PAGE.rows : screen.rows - AROUND_A_DIALOG - more - underTheLast;
	if (tall(title) <= room && (screen.rows !== undefined || shown === undefined || tall(shown) <= DEFAULT_PAGE.rows)) return [title];
	// A header that is tall itself (a reason that names a path with line breaks), or a title
	// that is nothing else, is paged whole under a short title.
	const kept = shown !== undefined && tall(asked) <= HEADER_ROWS;
	const header = kept ? asked : `${asked.split("\n")[0].slice(0, 40)}…`;
	const headerRows = tall(`${header}${WIDEST_POSITION}`);
	const parts = pages(kept ? shown : title, pageFor(screen, headerRows, underTheOthers, more), rowsOf);
	// The last page stands over the choices of the question itself, which may be more: what
	// of it does not fit over them stays on a page before it.
	const last = pages(parts.pop() as string, pageFor(screen, headerRows, underTheLast, more), rowsOf);
	const all = [...parts, ...last];
	return all.map((part, index) => `${header} — page ${index + 1}/${all.length}\n\n${part}`);
}

/** A header longer than this, in characters, is paged with the text of a scrolled title, under a short title. */
export const SCROLLED_HEADER = 4096;

/**
 * The titles of the dialogs that show `title` on a page that scrolls: the title whole where it
 * holds `budget` characters at most. A longer one goes in pages of `budget` characters at most,
 * each under the part of the title before its first blank line, as dialogPages heads its pages,
 * the choices under the last only. Nothing is dropped: a line longer than a page is cut into
 * pieces, each but the last marked CONTINUES. A character of a title takes six bytes of JSON at
 * most (a lone surrogate, written `\uXXXX`): the record of a dialog stays bounded whatever its text.
 */
export function scrolledPages(title: string, budget: number): string[] {
	if (title.length <= budget) return [title];
	const blank = title.indexOf("\n\n");
	const asked = blank < 0 ? title : title.slice(0, blank);
	const kept = blank >= 0 && asked.length <= SCROLLED_HEADER;
	const header = kept ? asked : `${Array.from(asked.split("\n", 1)[0].slice(0, 80)).slice(0, 40).join("")}…`;
	// Each page is its header, its place among the others, a blank line and its part.
	const parts = pagesOfCharacters(kept ? title.slice(blank + 2) : title, Math.max(3, budget - header.length - WIDEST_POSITION.length - 2));
	return parts.map((part, index) => `${header} — page ${index + 1}/${parts.length}\n\n${part}`);
}

/**
 * A text cut into pages of `room` characters at most, at its line breaks where it can: a line
 * longer than a page is cut into pieces of a page with their mark (CONTINUES), never inside a
 * pair of surrogates (a page holds three characters at least: two of a pair and the mark).
 * Nothing is dropped, and the work is linear in the text.
 */
export function pagesOfCharacters(text: string, room: number): string[] {
	const result: string[] = [];
	let current: string[] = [];
	// The characters of the page being filled: its pieces and a line break between two.
	let length = -1;
	const put = (piece: string): void => {
		if (current.length > 0 && length + 1 + piece.length > room) {
			result.push(current.join("\n"));
			current = [];
			length = -1;
		}
		current.push(piece);
		length += 1 + piece.length;
	};
	for (const line of text.split("\n")) {
		let from = 0;
		while (line.length - from > room) {
			let to = from + room - CONTINUES.length;
			const last = line.charCodeAt(to - 1);
			if (last >= 0xd800 && last <= 0xdbff) to--;
			put(`${line.slice(from, to)}${CONTINUES}`);
			from = to;
		}
		put(line.slice(from));
	}
	result.push(current.join("\n"));
	return result;
}
