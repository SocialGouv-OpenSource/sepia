// The question the selected thread waits on: the first of its queue, and the choices it offers.
// Its text is review.js's: the change a permission question asks to approve, as a diff, when the
// change published beside it is this question's own. Its head says what it asks (an
// authorization, when the change is published for it), and how many questions wait behind it.
// Its choices carry numbers drawn by the style, to find one's way in the list: no key answers a
// question, a click alone does.
import { onLanguage, t } from "/i18n.js";
import { questionsAre } from "/atelier.js";
import { button } from "/controls.js";
import { $, icon, make, set } from "/dom.js";
import { deltaText } from "/kinds.js";
import { changeDelta, questionText } from "/review.js";
import { editableText } from "/text.js";

/** What the page says under the choices: their numbers orient the list, and answer nothing. */
export let NUMBERS_NOTE;
onLanguage(() => { NUMBERS_NOTE = t("dialogs.numbersNote"); });

let currentQuestion;
/** The field of the question drawn that takes a text, and what was typed in a question before the page drew it anew. */
let shownInput;
let typedBefore;
/** The element that holds the text of the question drawn, its head, and how many questions wait. */
let shownText;
let shownHead;
let waiting = 0;
/** The first choice of the question drawn, which the bar's pill focuses. */
let firstChoice;

/**
 * The question drawn will be drawn anew, in another language: what is typed in it is kept, and
 * written back in its field when the same question is drawn next.
 */
export function keepTypedAnswer() {
	typedBefore = currentQuestion !== undefined && shownInput !== undefined ? { id: currentQuestion.id, value: shownInput.value } : undefined;
}

/** Forgets the question drawn: the next queue draws its first question anew. */
export function forgetQuestion() { currentQuestion = undefined; firstChoice = undefined; }

/** Whether a question of the selected thread is drawn, waiting for an answer. */
export function hasQuestion() { return currentQuestion !== undefined; }

/** The head of the question drawn: an authorization and its change when one is published for it, the order of the question among those that wait. */
function headOf(request) {
	const delta = changeDelta(request);
	const head = make("div", { class: "qhead" });
	const shield = make("span", { class: "shield" });
	shield.append(icon(delta ? "shield" : "question"));
	head.append(shield, make("span", { class: "qtitle" }, t(delta ? "dialogs.authorization" : "dialogs.question")));
	if (delta) head.append(make("span", { class: "qmeta literal" }, t(delta.tool === "edit" ? "dialogs.edit" : "dialogs.write", { path: delta.path, delta: deltaText(delta) })));
	head.append(make("span", { class: "qright" }, t(waiting > 1 ? "dialogs.firstOfMany" : "dialogs.firstOf", { count: waiting })));
	return head;
}

/**
 * Draws the first question of `queue`; `answer` sends the response the user gives it. A question
 * takes no focus: the composer's Enter goes on sending, and only a click answers.
 */
export function dialogs(queue, answer) {
	const request = queue[0];
	waiting = queue.length;
	questionsAre(queue.length);
	// Heartbeats and updates do not discard an answer the user is typing.
	if (request && request.id === currentQuestion?.id) { shownHead.replaceChildren(headOf(request)); return; }
	currentQuestion = request;
	firstChoice = undefined;
	shownInput = undefined;
	const question = $("question");
	question.replaceChildren(); set(question, "hidden", !request);
	if (!request) return;
	const reply = (fields) => answer({ type: "extension_ui_response", id: request.id, ...fields });
	shownHead = make("div", { class: "qheadbox" });
	shownHead.append(headOf(request));
	shownText = make("div", { class: "text" });
	shownText.append(...questionText(request));
	question.append(shownHead, shownText);
	if (request.message) question.append(make("pre", {}, request.message));
	const choices = make("div", { class: "actions choices" });
	if (request.method === "select") for (const option of request.options) choices.append(button(option, () => reply({ value: option })));
	else if (request.method === "confirm") choices.append(button(t("dialogs.confirm"), () => reply({ confirmed: true })), button(t("dialogs.refuse"), () => reply({ confirmed: false })));
	else {
		const input = make(request.method === "editor" ? "textarea" : "input", { placeholder: request.placeholder ?? t("dialogs.yourAnswer"), "aria-label": t("dialogs.yourAnswer") });
		input.value = typedBefore?.id === request.id ? typedBefore.value : editableText(request.prefill ?? "");
		shownInput = input;
		question.append(input); choices.append(button(t("dialogs.submit"), () => reply({ value: input.value })));
	}
	choices.append(button(t("dialogs.cancel"), () => reply({ cancelled: true })));
	firstChoice = choices.children[0];
	question.append(choices, make("p", { class: "qnote" }, NUMBERS_NOTE));
}

/** The change published for the question drawn came or went: its text and its head are drawn anew, and nothing typed in it is lost. */
export function changeCame() {
	if (currentQuestion === undefined) return;
	shownText.replaceChildren(...questionText(currentQuestion));
	shownHead.replaceChildren(headOf(currentQuestion));
}

/** The bar's question pill: the question in view, its first choice focused, which a click or Enter then answers. */
export function toQuestion() {
	$("question").scrollIntoView?.({ block: "nearest" });
	firstChoice?.focus();
}
