// The question the selected thread waits on: the first of its queue, and the choices it offers.
// Its text is review.js's: the change a permission question asks to approve, as a diff, when the
// change published beside it is this question's own.
import { button } from "/controls.js";
import { $, make, set } from "/dom.js";
import { questionText } from "/review.js";
import { editableText } from "/text.js";

let currentQuestion;
/** The element that holds the text of the question drawn. */
let shownText;

/** Forgets the question drawn: the next queue draws its first question anew. */
export function forgetQuestion() { currentQuestion = undefined; }

/** Whether a question of the selected thread is drawn, waiting for an answer. */
export function hasQuestion() { return currentQuestion !== undefined; }

/**
 * Draws the first question of `queue`; `answer` sends the response the user gives it. A question
 * takes no focus: the composer's Enter goes on sending, and only a click answers.
 */
export function dialogs(queue, answer) {
	const request = queue[0];
	// Heartbeats and updates do not discard an answer the user is typing.
	if (request && request.id === currentQuestion?.id) return;
	currentQuestion = request;
	const question = $("question");
	question.replaceChildren(); set(question, "hidden", !request);
	if (!request) return;
	const reply = (fields) => answer({ type: "extension_ui_response", id: request.id, ...fields });
	shownText = make("div", { class: "text" });
	shownText.append(...questionText(request));
	question.append(shownText);
	if (request.message) question.append(make("pre", {}, request.message));
	const choices = make("div", { class: "actions" });
	if (request.method === "select") for (const option of request.options) choices.append(button(option, () => reply({ value: option })));
	else if (request.method === "confirm") choices.append(button("Confirmer", () => reply({ confirmed: true })), button("Refuser", () => reply({ confirmed: false })));
	else {
		const input = make(request.method === "editor" ? "textarea" : "input", { placeholder: request.placeholder ?? "Votre réponse", "aria-label": "Votre réponse" });
		input.value = editableText(request.prefill ?? "");
		question.append(input); choices.append(button("Valider", () => reply({ value: input.value })));
	}
	choices.append(button("Annuler", () => reply({ cancelled: true })));
	question.append(choices);
}

/** The change published for the question drawn came or went: its text is drawn anew, and nothing typed in it is lost. */
export function changeCame() {
	if (currentQuestion !== undefined) shownText.replaceChildren(...questionText(currentQuestion));
}
