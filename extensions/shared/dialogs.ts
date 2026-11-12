/**
 * The one place from which pi-claw puts a question to the user.
 *
 * pi's terminal interface puts a new dialog over the one that is open and gives it the
 * keyboard: a question that arrives meanwhile takes the answer meant for the other. So every
 * question of a conversation waits its turn: a permission question, a plan and its feedback,
 * `ask_user`, a subagent's relayed question, a command's own dialogs. No other module calls
 * the dialogs of pi's interface; a test reads the sources to see that it stays so.
 */
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { inTurn } from "./state.ts";

/** The dialogs of pi's interface, for the time a turn is held. */
export type Dialogs = Pick<ExtensionContext["ui"], "select" | "confirm" | "input" | "editor">;

/**
 * Hold the conversation's turn for a series of questions: `questions` gets the dialogs once
 * every question asked before has been answered, and the next one waits until it returns.
 * Never call it from inside its own callback: it would wait for itself.
 */
export function ask<T>(ctx: Pick<ExtensionContext, "ui" | "sessionManager">, questions: (ui: Dialogs) => Promise<T>): Promise<T> {
	const { ui } = ctx;
	return inTurn(ctx.sessionManager, () => questions({ select: ui.select.bind(ui), confirm: ui.confirm.bind(ui), input: ui.input.bind(ui), editor: ui.editor.bind(ui) }));
}
