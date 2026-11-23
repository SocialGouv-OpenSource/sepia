// The card of each tool call: its name and its state always, and, folded, the arguments as the
// model wrote them, the end of its running output and its result.
//
// pi starts a call (`tool_execution_start`) before the package's permission check decides it,
// with the arguments as the model wrote them: the card then awaits a decision. Each update
// (`tool_execution_update`) carries the whole output so far: the card keeps the last one, drawn
// once for the updates that come together, and shows its end alone (bounds.js). The result is
// the tool's result message, a refused call's included, which holds the engine's reason. The
// arguments and the result are text: no Markdown, no link.
//
// The card of an `agent` call has a row for each agent it started, under its fold: its name, its
// kind and the state of its run, from the details of the call's updates and then of its result
// (bounds.js cuts them as the thread's state does), what it did last while it runs, and its
// error. A background agent's report comes later as a message of its own (transcript.js). The
// page stops no agent.
import { $, make, set } from "/dom.js";
import { agentRowsOf, grouped, headOf, MESSAGE_LIMIT, outputOf, tailOf } from "/bounds.js";
import { fold } from "/fold.js";
import { putText } from "/text.js";

/** What the page says of each state of a call. */
export const STATES = Object.freeze({
	planned: "Prévu",
	awaiting: "En attente de décision",
	running: "En cours",
	ended: "Terminé",
	failed: "Terminé avec une erreur",
	stopped: "Interrompu",
});
/** What the page says of the state of an agent's run. */
export const AGENT_STATES = Object.freeze({
	running: "En cours",
	completed: "Terminé",
	failed: "Échec",
	aborted: "Interrompu",
	unknown: "État inconnu",
});
/** What the row of an agent in the background says while it runs. */
export const IN_THE_BACKGROUND = "en arrière-plan : son rapport arrivera comme un message";
/** The characters of a call's arguments the summary of its card shows on one line. */
const BRIEF = 160;

/** The cards of the transcript drawn now, by the id of their call. */
const cards = new Map();
/** The last output of each running card not drawn yet, drawn once for the updates that come together. */
const pending = new Map();
let scheduled = false;

/** A text in a block of the class given and, when it was cut, the note that says so. */
function cutText(text, kind) {
	const head = headOf(text);
	const block = make("pre", { class: kind }, head.text);
	return head.cut ? [block, make("p", { class: "note" }, `Coupé à ${grouped(MESSAGE_LIMIT)} caractères.`)] : [block];
}

function cardOf(id, tool, args) {
	const status = make("span", { class: "state" }, STATES.planned);
	const shown = args === undefined ? "" : JSON.stringify(args, null, 2) ?? "";
	const brief = headOf(args === undefined ? "" : JSON.stringify(args) ?? "", BRIEF);
	const summary = make("summary");
	summary.append(make("span", { class: "literal tool" }, typeof tool === "string" ? tool : "?"), status, make("span", { class: "literal brief" }, brief.cut ? `${brief.text}…` : brief.text));
	const details = fold(summary);
	details.append(make("p", { class: "note" }, args === undefined ? "Arguments non conservés par cette page." : "Arguments tels que le modèle les a écrits :"));
	// What the model wrote is a command: drawn in the order of its text.
	if (args !== undefined) for (const element of cutText(shown, "literal")) details.append(element);
	const body = make("div", { class: "body" });
	details.append(body);
	const element = make("div", { class: "card planned" });
	const agents = make("div", { class: "agents" });
	element.append(details, agents);
	const card = { element, status, body, agents, tool, state: "planned", result: false };
	if (typeof id === "string") cards.set(id, card);
	return card;
}

function stateOf(card, state) {
	if (card.result) return;
	card.state = state;
	putText(card.status, STATES[state]);
	set(card.element, "class", `card ${state}`);
}

/** The card of a call no message of the transcript holds: drawn on its own, at the end. */
function alone(id, tool, args) {
	const card = cardOf(id, tool, args);
	const article = make("article");
	article.append(make("strong", {}, "Outil"), card.element);
	$("messages").append(article);
	return card;
}

const known = (record) => cards.get(record.toolCallId) ?? alone(record.toolCallId, record.toolName, record.args);

/** The card of a tool call block of an assistant message, before pi starts it. */
export function callCard(block) { return cardOf(block.id, block.tool, block.arguments).element; }

/** The end of an output, and how many bytes before it are not shown. */
function drawTail(card, text, hidden) {
	putText(card.body, "");
	card.body.append(make("p", { class: "note" }, hidden > 0 ? `${grouped(hidden)} octets non affichés (début de la sortie).` : "Sortie en cours :"), make("pre", { class: "output" }, text));
}

/**
 * The rows of the agents an `agent` call started, from the details of its update or its result,
 * or from the rows the thread's state holds; a call of another tool has none.
 */
function drawAgents(card, value) {
	if (card.tool !== "agent") return;
	const { rows, hidden } = agentRowsOf(value);
	card.agents.replaceChildren(...rows.map((row) => {
		const line = make("div", { class: "agent" });
		line.append(make("span", { class: "literal name" }, row.name || "?"), make("span", { class: "kind" }, ` (${row.agent || "?"})`), make("span", { class: "state" }, ` · ${AGENT_STATES[row.status]}${row.background && row.status === "running" ? ` · ${IN_THE_BACKGROUND}` : ""}`));
		if (row.status === "running" && row.activity) line.append(make("p", { class: "note literal" }, `→ ${row.activity}`));
		if (row.error) line.append(make("p", { class: "note" }, row.error));
		return line;
	}));
	if (hidden > 0) card.agents.append(make("p", { class: "note" }, `${grouped(hidden)} autre(s) agent(s) non affiché(s).`));
}

function flush() {
	scheduled = false;
	for (const [card, result] of pending) {
		const { text, hidden } = tailOf(outputOf(result));
		drawTail(card, text, hidden);
		drawAgents(card, result?.details);
	}
	pending.clear();
}

/** pi starts a call, before the permission check decides it. */
export function started(record) { stateOf(known(record), "awaiting"); }

/** An update of a running call: its whole output so far, of which the card draws the end. */
export function updated(record) {
	const card = known(record);
	if (card.result) return;
	stateOf(card, "running");
	pending.set(card, record.partialResult);
	if (!scheduled) { scheduled = true; setTimeout(flush, 0); }
}

/** A call has ended; its result comes in the tool's result message. */
export function ended(record) {
	const card = cards.get(record.toolCallId);
	if (!card) return;
	pending.delete(card);
	stateOf(card, record.isError === true ? "failed" : "ended");
}

/** A tool's result message: the result in its call's card, or in a card of its own. */
export function resulted(message) {
	const card = cards.get(message.toolCallId) ?? alone(message.toolCallId, message.toolName, undefined);
	pending.delete(card);
	stateOf(card, message.isError === true ? "failed" : "ended");
	card.result = true;
	putText(card.body, "");
	card.body.append(make("p", { class: "note" }, "Résultat :"));
	for (const element of cutText(outputOf(message), "result")) card.body.append(element);
	// A result without the rows of its agents (an `agent` call refused, or that failed before any) leaves those of its updates.
	if (Array.isArray(message.details?.runs)) drawAgents(card, message.details);
}

/** The calls a snapshot says are running, with the end of their output the server keeps. */
export function fromState(calls) {
	for (const call of Array.isArray(calls) ? calls : []) {
		const card = cards.get(call.id) ?? alone(call.id, call.name, undefined);
		if (card.result) continue;
		stateOf(card, call.state === "running" ? "running" : "awaiting");
		if (typeof call.tail === "string") {
			const { text, hidden } = tailOf(call.tail);
			drawTail(card, text, hidden + (Number.isSafeInteger(call.hidden) && call.hidden > 0 ? call.hidden : 0));
		}
		if (call.agents !== undefined) drawAgents(card, call.agents);
	}
}

/** The thread's process has ended: a call that has no result now never will. */
export function interrupted() {
	pending.clear();
	for (const card of cards.values()) if (!card.result && card.state !== "ended" && card.state !== "failed") stateOf(card, "stopped");
}

/** The transcript is drawn anew: the cards drawn before are gone. */
export function forgetCards() {
	cards.clear();
	pending.clear();
}
