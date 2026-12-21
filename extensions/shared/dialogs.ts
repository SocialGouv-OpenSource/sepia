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
import { MAX_DESIGN, PLUGIN_TEST_MS, STUDIO_CHANNEL } from "./studio-design.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { isGuiHost, isGuiPage, isSubagent } from "./env.ts";
import { inTurn, questionCloses, questionOpens } from "./state.ts";
import { editable, oneItem, printable, type Screen } from "./visible.ts";
import { processLanguage, tr } from "./words.ts";
import { text, joined, owned, render, type Value } from "./presentation.ts";
import { presentationPages } from "./presentation-pages.ts";
import { changeMark, markOf } from "./change.ts";
import { QUESTION_KEY, presentationLine, type QuestionPresentation } from "./question-presentation.ts";

/** A reserved RPC exchange, intercepted by the GUI host before its human dialog queue. */
export async function studioExchange(ctx: ExtensionContext, data: unknown, signal?: AbortSignal) {
	const wire = JSON.stringify(data);
	if (Buffer.byteLength(wire) > MAX_DESIGN + 8192) throw new Error("compose_ui payload too large.");
	const testing = typeof data === "object" && data !== null && "action" in data && (data.action === "test_plugin" || data.action === "manage_plugin");
	return ctx.ui.input(STUDIO_CHANNEL, wire, { signal, timeout: testing ? PLUGIN_TEST_MS + 5000 : 5000 });
}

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
	choose(title: Value, options: readonly Value[], opts?: DialogOptions & { stops?: readonly number[]; shows?: (title: string) => string | undefined; frame?: { head: Value; foot: Value } }): Promise<number | undefined>;
	/**
	 * `choose` for options that are data, not labels (an identifier, a name), answered by the
	 * option as given. `stops` are options as given.
	 */
	select(title: Value, options: string[], opts?: DialogOptions & { stops?: readonly string[] }): Promise<string | undefined>;
	/** pi's confirm, which is a select between yes and no: paged the same way. */
	confirm(title: Value, message: Value, opts?: Parameters<Ui["confirm"]>[2]): Promise<boolean>;
	input(title: Value, placeholder?: Value, opts?: Parameters<Ui["input"]>[2]): Promise<string | undefined>;
	editor(title: Value, prefill?: string): Promise<string | undefined>;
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
	const language = processLanguage();
	const shown = (value: Value) => printable(render(language, value));
	const screen = screenOf(ctx);
	const publish = (method: QuestionPresentation["method"], title: Value, options: { wire: string; text: Value }[] = [], extra: Partial<Pick<QuestionPresentation, "message" | "placeholder" | "head" | "foot">> = {}, mark?: string) => presentation(ctx, method, title, options, extra, mark);
	const selectPage = async (title: Value, wires: string[], words: readonly Value[], opts: DialogOptions, mark?: string, frame?: { head: Value; foot: Value }) => {
		const held = publish("select", title, wires.map((wire, index) => ({ wire, text: words[index] })), frame, mark);
		try { return await ui.select(held.title, wires, opts); } finally { held.clear(); }
	};
	/** Intermediate pages contain only continuation and stopping choices. */
	const lastPage = async (title: Value, choices: readonly string[], stops: readonly { wire: string; text: Value }[], opts: DialogOptions, ownedChoices = false): Promise<{ title: Value } | { stopped: string | undefined }> => {
		const titles = presentationPages(title, [choices, [nextPage(9999, 9999), ...stops.map(stop => stop.wire)]], screen, language, ownedChoices);
		for (let page = 0; page < titles.length - 1; page++) {
			const next = nextPage(page + 2, titles.length);
			const choice = await selectPage(titles[page], [next, ...stops.map(stop => stop.wire)], [text("dialog.nextPage", { page: page + 2, of: titles.length }), ...stops.map(stop => stop.text)], opts);
			if (choice !== next) return { stopped: choice };
		}
		return { title: titles[titles.length - 1] };
	};
	const cancel = { wire: tr("dialog.cancel"), text: text("dialog.cancel") };
	const choose: Dialogs["choose"] = async (given, options, opts) => {
		const { stops, shows, frame, ...rest } = opts ?? {};
		const labels = distinctLabels(options.map(value => oneItem(render(language, value))));
		const placeOf = (label: string | undefined): number | undefined => {
			const index = label === undefined ? -1 : labels.indexOf(label);
			return index === -1 ? undefined : index;
		};
		const stopLabels = stops?.flatMap(stop => Number.isInteger(stop) && stop >= 0 && stop < labels.length ? [{ wire: labels[stop], text: options[stop] }] : []);
		const paged = await lastPage(given, labels, stopLabels ?? [cancel], rest, options.some(owned));
		if ("stopped" in paged) return stopLabels ? placeOf(paged.stopped) : undefined;
		return placeOf(await selectPage(paged.title, labels, options, rest, shows?.(shown(paged.title)), frame));
	};
	const dialogs: Dialogs = {
		choose,
		select: async (given, options, opts) => {
			const { stops, ...rest } = opts ?? {};
			const places = stops?.flatMap(stop => options.includes(stop) ? [options.indexOf(stop)] : []);
			const place = await choose(given, options, { ...rest, ...(places ? { stops: places } : {}) });
			return place === undefined ? undefined : options[place];
		},
		confirm: async (given, message, opts) => {
			const whole = joined([given, "\n\n", message]);
			const paged = await lastPage(whole, YES_NO, [cancel], opts);
			if ("stopped" in paged) return false;
			let title: Value = given, body: Value = message;
			if (shown(paged.title) !== shown(whole)) {
				// The original paginator's literal fallback preserves every character.
				const rendered = shown(paged.title), blank = rendered.indexOf("\n\n");
				title = rendered.slice(0, blank); body = rendered.slice(blank + 2);
			}
			const held = publish("confirm", title, [], { message: body });
			try { return await ui.confirm(held.title, shown(body), opts); } finally { held.clear(); }
		},
		input: async (title, placeholder, opts) => {
			const held = publish("input", title, [], placeholder === undefined ? {} : { placeholder });
			try { return await ui.input(held.title, placeholder === undefined ? undefined : shown(placeholder), opts); } finally { held.clear(); }
		},
		editor: async (title, prefill) => {
			const held = publish("editor", title);
			try { return await ui.editor(held.title, prefill === undefined ? undefined : editable(prefill)); } finally { held.clear(); }
		},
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

/** Publish only owned presentation, immediately beside its exact wire request. Oversized
 * metadata is omitted: the original, fully paginated question still reaches the user. */
function presentation(ctx: Pick<ExtensionContext, "ui"> & Partial<Pick<ExtensionContext, "mode">>, method: QuestionPresentation["method"], title: Value, options: QuestionPresentation["options"] = [], extra: Partial<Pick<QuestionPresentation, "message" | "placeholder" | "head" | "foot">> = {}, mark?: string): { title: string; clear(): void } {
	const language = processLanguage(), raw = printable(render(language, title));
	const fallback = { title: mark === undefined ? raw : `${raw}\n\n${mark}`, clear() {} };
	if (typeof ctx.ui.setWidget !== "function" || (!isGuiPage(ctx.mode ?? "") && !isSubagent()) || ![title, ...options.map(option => option.text), ...Object.values(extra)].some(owned)) return fallback;
	const id = markOf(`${raw}\n\n${mark}`)?.id ?? randomUUID();
	const line = presentationLine({ id, language, method, title, head: "", foot: "", options, ...extra });
	if (line === undefined) return fallback;
	ctx.ui.setWidget(QUESTION_KEY, [line]);
	return { title: `${raw}\n\n${changeMark(id)}`, clear() { ctx.ui.setWidget(QUESTION_KEY, undefined); } };
}

/** Tell the user something. Model/user text is literal; owned words retain their identity. */
export function notify(ctx: Pick<ExtensionContext, "ui"> & Partial<Pick<ExtensionContext, "mode">>, value: Value, level: "info" | "warning" | "error" = "info"): void {
	const held = presentation(ctx, "notify", value);
	try { ctx.ui.notify(held.title, level); } finally { held.clear(); }
}
