/**
 * The one place from which pi-claw puts a question to the user.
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
import { isSubagent } from "./env.ts";
import { inTurn } from "./state.ts";
import { dialogPages, printable, type Screen } from "./visible.ts";

type Ui = ExtensionContext["ui"];
type DialogOptions = Parameters<Ui["select"]>[2];

/** The dialogs of pi's interface, for the time a turn is held. */
export interface Dialogs {
	/**
	 * pi's select. A title too tall for the screen is shown over several pages, the choices
	 * under the last one only: a choice below the screen is taken without having been read.
	 * `stops` are the choices that end the question from any page. Without them a page offers
	 * to go on or to cancel, and a question that is cancelled has no answer.
	 */
	select(title: string, options: string[], opts?: DialogOptions & { stops?: readonly string[] }): Promise<string | undefined>;
	/** pi's confirm, which is a select between yes and no: paged the same way. */
	confirm: Ui["confirm"];
	input: Ui["input"];
	editor: Ui["editor"];
}

const nextPage = (page: number, of: number): string => `Suite (page ${page}/${of})`;
const CANCEL = "Annuler";
/** The choices of pi's confirm. */
const YES_NO = ["Yes", "No"];

/**
 * The screen a dialog of this session is drawn on, as far as this process knows it. On pi's
 * own terminal rows are counted as its interface lays them out, by its own function. A
 * subagent draws nothing: its dialogs go whole to the session above it, which pages them
 * for the screen it has.
 */
function screenOf(ctx: Pick<ExtensionContext, "mode">): Screen | undefined {
	if (isSubagent()) return undefined;
	return ctx.mode === "tui" ? { rows: process.stdout.rows, columns: process.stdout.columns, wrap: wrapTextWithAnsi } : {};
}

/**
 * Hold the conversation's turn for a series of questions: `questions` gets the dialogs once
 * every question asked before has been answered, and the next one waits until it returns.
 * Never call it from inside its own callback: it would wait for itself.
 */
export function ask<T>(ctx: Pick<ExtensionContext, "ui" | "sessionManager" | "mode">, questions: (ui: Dialogs) => Promise<T>): Promise<T> {
	const { ui } = ctx;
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
	const dialogs: Dialogs = {
		select: async (title, options, opts) => {
			const { stops, ...rest } = opts ?? {};
			const shown = await lastPage(title, options, stops ?? [CANCEL], rest);
			if ("stopped" in shown) return stops ? shown.stopped : undefined;
			return ui.select(shown.title, options, rest);
		},
		confirm: async (title, message, opts) => {
			const shown = await lastPage(`${title}\n\n${message}`, YES_NO, [CANCEL], opts);
			if ("stopped" in shown) return false;
			// A question that fits is asked as it was given.
			if (shown.title === `${title}\n\n${message}`) return ui.confirm(title, message, opts);
			const blank = shown.title.indexOf("\n\n");
			return ui.confirm(shown.title.slice(0, blank), shown.title.slice(blank + 2), opts);
		},
		input: ui.input.bind(ui),
		editor: ui.editor.bind(ui),
	};
	return inTurn(ctx.sessionManager, () => questions(dialogs));
}

/** Tell the user something. Line breaks stay; every other character that acts on a terminal is spelled out. */
export function notify(ctx: Pick<ExtensionContext, "ui">, text: string, level: "info" | "warning" | "error" = "info"): void {
	ctx.ui.notify(printable(text), level);
}
