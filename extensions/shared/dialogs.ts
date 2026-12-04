/**
 * The one place from which sepia puts a question to the user.
 *
 * pi's terminal interface puts a new dialog over the one that is open and gives it the
 * keyboard: a question that arrives meanwhile takes the answer meant for the other. So every
 * question of a conversation waits its turn: a permission question, a plan and its feedback,
 * `ask_user`, a subagent's relayed question, a command's own dialogs.
 *
 * A notification says something made of what a model, an agent, a file or a server wrote. It
 * goes through `notify`, which spells out what would act on the terminal instead of being read.
 *
 * No other module calls the dialogs or the notifications of pi's interface; a test reads the
 * sources to see that it stays so.
 */
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { isGuiHost, isSubagent } from "./env.ts";
import { inTurn, questionCloses, questionOpens } from "./state.ts";
import { dialogPages, editable, oneItem, printable, type Screen } from "./visible.ts";
import { tr } from "./words.ts";

type Ui = ExtensionContext["ui"];
type DialogOptions = Parameters<Ui["select"]>[2];

/** The dialogs of pi's interface, for the time a turn is held. */
export interface Dialogs {
	/**
	 * pi's select, answered by the place of the choice taken in `options`. A title too tall for
	 * the screen is shown over several pages, the choices under the last one only: a choice
	 * below the screen is taken without having been read. `stops` are the places of the choices
	 * that end the question from any page. Without them a page offers to go on or to cancel, and
	 * a question that is cancelled has no answer. `shows` is told the title of the dialog that
	 * offers the choices, as it is given pi, just before it is asked; a text it returns is put
	 * under that title, after a blank line.
	 *
	 * A choice is known by its place, never by its text: a label is what the user reads, in
	 * whatever language it is drawn, and two of them may read the same.
	 */
	choose(title: string, options: readonly string[], opts?: DialogOptions & { stops?: readonly number[]; shows?: (title: string) => string | undefined }): Promise<number | undefined>;
	/**
	 * `choose` for options that are data, not labels (an identifier, a name), answered by the
	 * option as given. `stops` are options as given.
	 */
	select(title: string, options: string[], opts?: DialogOptions & { stops?: readonly string[] }): Promise<string | undefined>;
	/** pi's confirm, which is a select between yes and no: paged the same way. */
	confirm: Ui["confirm"];
	input: Ui["input"];
	editor: Ui["editor"];
}

const nextPage = (page: number, of: number): string => tr("dialog.nextPage", { page: String(page), of: String(of) });
/** Whether a label reads as the choice to go on to the next page of a question. */
const readsAsNextPage = (label: string): boolean => /^(?:Suite|Continue) \(page \d+\/\d+\)$/.test(label);

/**
 * The labels of a list of choices, each one item and no two alike, none reading as the choice to go on to a next
 * page: the answer is read back by its place, through its label. A label seen before, or one that reads as going on,
 * gets its place appended, again until it is unique: `["Non", "Non (3)", "Non"]` gives `["Non", "Non (3)",
 * "Non (3) (3)"]`, where appending once would make the third the second.
 */
export function distinctLabels(spelled: readonly string[]): string[] {
	const taken = new Set<string>();
	return spelled.map((label, index) => {
		let distinct = label;
		while (taken.has(distinct) || readsAsNextPage(distinct)) distinct = `${distinct} (${index + 1})`;
		taken.add(distinct);
		return distinct;
	});
}
/** The choices of pi's confirm. */
const YES_NO = ["Yes", "No"];

/**
 * The characters of a question the local GUI's page is sent in one dialog at most; a longer one
 * goes in pages of that many. A character takes six bytes of JSON at most, so a dialog's record
 * stays under 1.2 MB: well under what the GUI keeps of the questions that wait together
 * (MAX_PENDING_BYTES of gui/dialogs.ts), past which it refuses a question, and under a record
 * the GUI reads (MAX_RECORD). No question is refused for its length.
 */
export const GUI_PAGE = 200_000;

/**
 * The screen a dialog of this session is drawn on, as far as this process knows it; none where
 * a question goes whole. On pi's own terminal rows are counted as its interface lays them out,
 * by its own function. A subagent draws nothing: its dialogs go whole to the session above it,
 * which pages them for the screen it has. The local GUI's page scrolls: a pi it started over
 * RPC, which it marks (isGuiHost), sends it each question whole up to GUI_PAGE characters, and
 * the choices come with all of it; a longer one in pages of GUI_PAGE characters. Any other
 * program that drives pi over RPC gets pages of the default size.
 */
function screenOf(ctx: Pick<ExtensionContext, "mode">): Screen | undefined {
	if (isSubagent()) return undefined;
	if (ctx.mode === "rpc" && isGuiHost()) return { scrolls: GUI_PAGE };
	return ctx.mode === "tui" ? { rows: process.stdout.rows, columns: process.stdout.columns, wrap: wrapTextWithAnsi } : {};
}

/**
 * Hold the conversation's turn for a series of questions: `questions` gets the dialogs once
 * every question asked before has been answered, and the next one waits until it returns.
 * Never call it from inside its own callback: it would wait for itself.
 */
export function ask<T>(ctx: Pick<ExtensionContext, "ui" | "sessionManager" | "mode">, questions: (ui: Dialogs) => Promise<T>): Promise<T> {
	const { ui } = ctx;
	const CANCEL = tr("dialog.cancel");
	const screen = screenOf(ctx);
	/** Every page but the last, each with the choice to go on. The title of the last, or nothing once the user stopped. */
	const lastPage = async (title: string, choices: readonly string[], stops: readonly string[], opts: DialogOptions): Promise<{ title: string } | { stopped: string | undefined }> => {
		if (!screen) return { title };
		const titles = dialogPages(title, [choices, [nextPage(9999, 9999), ...stops]], screen);
		for (let page = 0; page < titles.length - 1; page++) {
			const next = nextPage(page + 2, titles.length);
			const choice = await ui.select(titles[page], [next, ...stops], opts);
			if (choice !== next) return { stopped: choice };
		}
		return { title: titles[titles.length - 1] };
	};
	// Whatever a caller gives these comes from someone else at some point: a model, an agent,
	// a file, a server. All of it is spelled out here, so that no caller has to remember to.
	const choose: Dialogs["choose"] = async (given, options, opts) => {
		const { stops, shows, ...rest } = opts ?? {};
		// Each choice is one item and no two read the same: the answer is read back by its place.
		const spelled = options.map(oneItem);
		const labels = distinctLabels(spelled);
		const placeOf = (label: string | undefined): number | undefined => {
			const index = label === undefined ? -1 : labels.indexOf(label);
			return index === -1 ? undefined : index;
		};
		const stopLabels = stops?.flatMap((stop) => (Number.isInteger(stop) && stop >= 0 && stop < labels.length ? [labels[stop]] : []));
		const shown = await lastPage(printable(given), labels, stopLabels ?? [CANCEL], rest);
		if ("stopped" in shown) return stopLabels ? placeOf(shown.stopped) : undefined;
		const mark = shows?.(shown.title);
		return placeOf(await ui.select(mark === undefined ? shown.title : `${shown.title}\n\n${mark}`, labels, rest));
	};
	const dialogs: Dialogs = {
		choose,
		select: async (given, options, opts) => {
			const { stops, ...rest } = opts ?? {};
			const places = stops?.flatMap((stop) => (options.includes(stop) ? [options.indexOf(stop)] : []));
			const place = await choose(given, options, { ...rest, ...(places ? { stops: places } : {}) });
			return place === undefined ? undefined : options[place];
		},
		confirm: async (given, text, opts) => {
			const title = printable(given);
			const message = printable(text);
			const shown = await lastPage(`${title}\n\n${message}`, YES_NO, [CANCEL], opts);
			if ("stopped" in shown) return false;
			// A question that fits is asked as it was given.
			if (shown.title === `${title}\n\n${message}`) return ui.confirm(title, message, opts);
			const blank = shown.title.indexOf("\n\n");
			return ui.confirm(shown.title.slice(0, blank), shown.title.slice(blank + 2), opts);
		},
		input: (title, placeholder, opts) => ui.input(printable(title), placeholder === undefined ? undefined : printable(placeholder), opts),
		// What the user edits comes back as the answer: only what would act on the screen is spelled out in it.
		editor: (title, prefill) => ui.editor(printable(title), prefill === undefined ? undefined : editable(prefill)),
	};
	return inTurn(ctx.sessionManager, async () => {
		// What the conversation keeps above the editor is put away for the time of the
		// questions: the dialog and its choices have the screen.
		questionOpens(ctx.sessionManager);
		try {
			return await questions(dialogs);
		} finally {
			questionCloses(ctx.sessionManager);
		}
	});
}

/** Tell the user something. Line breaks stay; every other character that acts on a terminal is spelled out. */
export function notify(ctx: Pick<ExtensionContext, "ui">, text: string, level: "info" | "warning" | "error" = "info"): void {
	ctx.ui.notify(printable(text), level);
}
