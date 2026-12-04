// The question the selected thread waits on: the first of its queue, and the choices it offers.
// Its text is review.js's: the change a permission question asks to approve, as a diff, when the
// change published beside it is this question's own. Its head says what it asks (an
// authorization, when the change is published for it), and how many questions wait behind it.
// Its choices carry numbers drawn by the style, to find one's way in the list: no key answers a
// question, a click alone does.
import { onLanguage, onLanguageChange, t } from "/i18n.js";
import { questionsAre } from "/atelier.js";
import { button } from "/controls.js";
import { $, icon, make, set } from "/dom.js";
import { deltaText } from "/kinds.js";
import { changeDelta, questionText } from "/review.js";
import { editableText } from "/text.js";
import { questionWords } from "/question-presentation.js";

/** What the page says under the choices: their numbers orient the list, and answer nothing. */
export let NUMBERS_NOTE;
onLanguage(() => { NUMBERS_NOTE = t("dialogs.numbersNote"); });

let currentQuestion;
/** The queue the question drawn is the first of, and what sends an answer to it. */
let shownQueue;
let shownAnswer;
/** The field of the question drawn that takes a text, and what was typed in it when the page drew it anew: written back when the same question is drawn next. */
let shownInput;
let typedBefore;
/** The element that holds the text of the question drawn, its head, and how many questions wait. */
let shownText;
let shownHead;
let waiting = 0;
/** The first choice of the question drawn, which the bar's pill focuses. */
let firstChoice;

/** Forgets the question drawn: the next queue draws its first question anew. */
export function forgetQuestion() { currentQuestion = undefined; firstChoice = undefined; }

/**
 * The thread's question will be drawn anew (a snapshot, a change of language): the next queue
 * draws its first question anew, and what is typed in the question drawn now, as it stands now, is
 * written back in its field if that question is the one drawn.
 */
export function drawQuestionAnew() {
	typedBefore = currentQuestion !== undefined && shownInput !== undefined ? { id: currentQuestion.id, value: shownInput.value } : undefined;
	forgetQuestion();
}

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

/** The text of the control that answers nothing: unlike every choice of the question, which a model may name as it likes. */
function cancelText(options) {
	let text = t("dialogs.cancel");
	if (options.includes(text)) text = t("dialogs.cancelWithoutAnswer");
	for (let n = 2; options.includes(text); n++) text = `${t("dialogs.cancelWithoutAnswer")} (${n})`;
	return text;
}

/**
 * Draws the first question of `queue`; `answer` sends the response the user gives it. A question
 * takes no focus: the composer's Enter goes on sending, and only a click answers.
 */
export function dialogs(queue, answer) {
	const request = queue[0];
	shownQueue = queue; shownAnswer = answer;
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
	const words = questionWords(request);
	if (request.message) question.append(make("pre", {}, words?.message ?? request.message));
	const choices = make("div", { class: "actions choices" });
	if (request.method === "select") for (const [index, option] of request.options.entries()) choices.append(button(words?.options[index] ?? option, () => reply({ value: option })));
	else if (request.method === "confirm") choices.append(button(t("dialogs.confirm"), () => reply({ confirmed: true })), button(t("dialogs.refuse"), () => reply({ confirmed: false })));
	else {
		const input = make(request.method === "editor" ? "textarea" : "input", { placeholder: words?.placeholder ?? request.placeholder ?? t("dialogs.yourAnswer"), "aria-label": t("dialogs.yourAnswer") });
		input.value = typedBefore?.id === request.id ? typedBefore.value : editableText(request.prefill ?? "");
		shownInput = input;
		question.append(input); choices.append(button(t("dialogs.submit"), () => reply({ value: input.value })));
	}
	choices.append(button(cancelText(request.method === "select" ? words?.options ?? request.options : []), () => reply({ cancelled: true })));
	firstChoice = choices.children[0];
	question.append(choices, make("p", { class: "qnote" }, NUMBERS_NOTE));
}

/** A change of language draws the question at once, what is typed in it kept: its thread's snapshot, which draws it again, may come late. */
onLanguageChange(() => {
	if (currentQuestion === undefined) return;
	drawQuestionAnew();
	dialogs(shownQueue, shownAnswer);
});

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
