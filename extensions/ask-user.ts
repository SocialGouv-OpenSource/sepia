import { text as p, joined, render, type Value } from "./shared/presentation.ts";
/**
 * ask_user: the agent puts a question to the user, optionally with choices.
 *
 * In a subagent the dialog travels to the parent session, so the user sees it there.
 */

import { processLanguage } from "./shared/words.ts";
import { runtimeHarness } from "./shared/harness.ts";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { registerStudioTool } from "./shared/studio-tool.ts";
import { ask } from "./shared/dialogs.ts";
import { printable, visible } from "./shared/visible.ts";
import { holdSessionsToTheVerifiedStore } from "./shared/verified-store.ts";

/**
 * The labels ask_user adds to the model's options. What the user reads, never what a choice is
 * known by: the answer is read back by its place in the list.
 */
export const ASK_USER_LABELS: { other: Value; freeText: Value } = { other: p("dialog.otherAnswer"), freeText: p("dialog.freeText") };

/** An option as the dialog shows it: its label, and what choosing it means after a dash. */
const shownAs = (option: { label: string; description?: string }): string => (option.description ? `${option.label} — ${option.description}` : option.label);

export default function (pi: ExtensionAPI) {
	holdSessionsToTheVerifiedStore(pi);
	registerStudioTool(pi);
	if (!runtimeHarness(getAgentDir()).questionTool) return;
	pi.registerTool({
		name: "ask_user",
		label: "Ask user",
		description:
			"Ask the user one question and wait for the answer. Offer two to four options when the choice is between known alternatives; the user can always answer in their own words.",
		promptSnippet: "Ask the user a question, with optional choices",
		promptGuidelines: [
			"Use ask_user only for a decision that is the user's to make and that changes what you do next. Do not use ask_user for facts you can find in the code or for choices with an obvious default.",
		],
		parameters: Type.Object({
			question: Type.String({ description: "The question, complete enough to be answered without other context" }),
			options: Type.Optional(
				Type.Array(
					Type.Object({
						label: Type.String({ description: "Short answer" }),
						description: Type.Optional(Type.String({ description: "What choosing it means" })),
					}),
					{ description: "Suggested answers; put the recommended one first" },
				),
			),
		}),
		exposure: "model-only",
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (!ctx.hasUI) throw new Error("ask_user needs an interactive session and none is attached. Decide with the information you have and state the assumption.");
			// The question and its options are the model's text: shown, never sent to the terminal
			// as is. A subagent's question gets its name from the session that relays it.
			const title = printable(params.question);
			const options = params.options ?? [];
			// One question at a time: a permission dialog or another agent's question may be open.
			const answer = await ask(ctx, async (ui): Promise<{ option: number } | { typed: string | undefined } | undefined> => {
				if (options.length === 0) return { typed: await ui.input(title) };
				const labels = options.map((option) => visible(shownAs(option)));
				// The choice of a free answer comes after the model's options, and is known by that
				// place. It reads unlike any of them, so that the user tells it apart.
				let other = render(processLanguage(), ASK_USER_LABELS.other);
				let otherWords: Value = ASK_USER_LABELS.other;
				const freeText = render(processLanguage(), ASK_USER_LABELS.freeText);
				while (labels.includes(other) && freeText !== "") { other = `${other}${freeText}`; otherWords = joined([otherWords, ASK_USER_LABELS.freeText]); }
				const place = await ui.choose(title, [...labels, otherWords]);
				if (place === undefined) return undefined;
				return place < options.length ? { option: place } : { typed: await ui.input(title) };
			});
			// An option is told by its place and what the user read of it: two options may share a
			// label, and only their descriptions tell them apart.
			if (answer !== undefined && "option" in answer) {
				const chosen = options[answer.option];
				return { content: [{ type: "text", text: `The user chose option ${answer.option + 1} of ${options.length}: ${shownAs(chosen)}` }], details: { answered: true, answer: chosen.label, option: answer.option } };
			}
			const typed = answer?.typed?.trim();
			if (!typed) {
				return { content: [{ type: "text", text: "The user dismissed the question without answering." }], details: { answered: false } };
			}
			return { content: [{ type: "text", text: options.length === 0 ? `The user answered: ${typed}` : `The user answered in their own words: ${typed}` }], details: { answered: true, answer: typed } };
		},
	});
}
