/**
 * ask_user: the agent puts a question to the user, optionally with choices.
 *
 * In a subagent the dialog travels to the parent session, so the user sees it there.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { ask } from "./shared/dialogs.ts";
import { printable, visible } from "./shared/visible.ts";
import { holdSessionsToTheVerifiedStore } from "./shared/verified-store.ts";

const OTHER = "Autre réponse…";

export default function (pi: ExtensionAPI) {
	holdSessionsToTheVerifiedStore(pi);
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
			const answer = await ask(ctx, async (ui): Promise<string | undefined> => {
				if (options.length === 0) return ui.input(title);
				const labels = options.map((option) => visible(option.description ? `${option.label} — ${option.description}` : option.label));
				// The choice of a free answer is told from the model's options by its text: it takes one none of them has.
				let other = OTHER;
				while (labels.includes(other)) other = `${other} (saisie libre)`;
				const choice = await ui.select(title, [...labels, other]);
				const index = choice === undefined ? -1 : labels.indexOf(choice);
				return index >= 0 ? options[index].label : choice === other ? ui.input(title) : undefined;
			});
			if (!answer?.trim()) {
				return { content: [{ type: "text", text: "The user dismissed the question without answering." }], details: { answered: false } };
			}
			return { content: [{ type: "text", text: `The user answered: ${answer.trim()}` }], details: { answered: true, answer: answer.trim() } };
		},
	});
}
