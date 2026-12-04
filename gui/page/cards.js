// The card of each tool call: one line always (its kind, its key argument, its measure and its
// state, a sign beside words), and, folded, the arguments as the model wrote them, the end of its
// running output and its result.
//
// pi starts a call (`tool_execution_start`) before the package's permission check decides it,
// with the arguments as the model wrote them: the card then awaits a decision. Each update
// (`tool_execution_update`) carries the whole output so far: the card keeps the last one, drawn
// once for the updates that come together, shows its end alone (bounds.js) in its fold, and its
// last line under the line, outside the fold (the peek). The result is the tool's result
// message, a refused call's included, which holds the engine's reason. The arguments and the
// result are text: no Markdown, no link.
//
// A call a tool makes while it runs (a script's, `codemode`) carries its parent's id: its card
// stands in the parent's fold, in a ledger of its own, in the order the calls started. The
// parent's result says which of them never ended (cancelled when the script ended first) and
// whether pi kept all of them.
//
// The card of an `agent` call has a row for each agent it started, under its fold: its name, its
// kind and the state of its run, from the details of the call's updates and then of its result
// (bounds.js cuts them as the thread's state does), what it did last while it runs, and its
// error. A background agent's report comes later as a message of its own (transcript.js). The
// page stops no agent.
import { onLanguage, t } from "/i18n.js";
import { agentRowsOf, outputOf, tailOf } from "/bounds.js";
import { callIs, agentsFrom, forgetCalls } from "/atelier.js";
import { icon, make, set } from "/dom.js";
import { fold } from "/fold.js";
import { argumentsOf, duration, kindOf, measureOf, minutesOf, note, resultOf } from "/kinds.js";
import { putText } from "/text.js";

/** What the page says of each state of a call, beside its sign. */
export let STATES;
onLanguage(() => { STATES = Object.freeze({
	planned: t("cards.planned"),
	awaiting: t("cards.awaiting"),
	running: t("cards.running"),
	waiting: t("cards.waiting"),
	ended: t("cards.ended"),
	failed: t("cards.failed"),
	refused: t("cards.refused"),
	stopped: t("cards.stopped"),
	cancelled: t("cards.cancelled"),
}); });
/** The sign of each state: a static shape, never colour alone. */
const SIGNS = Object.freeze({ planned: "planned", awaiting: "ring", running: "half", waiting: "ring", ended: "tick", failed: "failed", refused: "refused", stopped: "stopped", cancelled: "stopped" });
/** The states a call does not leave once it is in one. */
const FINAL = new Set(["ended", "failed", "refused", "stopped", "cancelled"]);
/** What the page says of the state of an agent's run. */
export let AGENT_STATES;
onLanguage(() => { AGENT_STATES = Object.freeze({
	running: t("cards.agentRunning"),
	completed: t("cards.agentCompleted"),
	failed: t("cards.agentFailed"),
	aborted: t("cards.agentAborted"),
	unknown: t("cards.agentUnknown"),
}); });
/** What the row of an agent in the background says while it runs. */
export let IN_THE_BACKGROUND;
onLanguage(() => { IN_THE_BACKGROUND = t("cards.inTheBackground"); });
/** How long a running command stays silent before its line says it waits, in milliseconds. */
export const QUIET = 60_000;
/**
 * The openings of the reasons the permission extension gives a call it does not let run: such a
 * call is refused, not failed. The reason comes in the result of a call that never ran (no
 * update came), which no command it runs can write. These are the model's own texts, in English
 * whatever the page's language: the result a card reads is what the model reads, so they stay the
 * card's keys (`test/gui-said.test.ts` finds each in the extension's sources or in pi's).
 */
export const REFUSALS = ["The user refused this action", "Denied by rule", "Read-only mode", "Blocked by the auto-mode classifier", "The question was closed without an answer", "sepia's permission checks did not start", "The user interrupted the agent before", "Tool execution was blocked"];
/** What the hintline of an edit or a write that awaits a decision says: where the change to approve is. */
export let IN_THE_QUESTION;
onLanguage(() => { IN_THE_QUESTION = t("cards.inTheQuestion"); });

/** The cards of the transcript drawn now, by the id of their call, and by their element. */
const cards = new Map();
const byElement = new WeakMap();
/** The last output of each running card not drawn yet, drawn once for the updates that come together. */
const pending = new Map();
let scheduled = false;

/** The last line of an output that holds a character to show, for the peek. */
function lastLine(output) {
	const lines = output.split("\n");
	for (let index = lines.length - 1; index >= 0; index--) if (lines[index].trim() !== "") return lines[index];
	return "";
}

function cardOf(id, tool, args) {
	const kind = kindOf(tool, args);
	const sign = make("span", { class: "st planned" });
	const words = make("span", { class: "state" }, STATES.planned);
	sign.append(icon(SIGNS.planned), words);
	const meta = make("span", { class: "meta" });
	const key = make("span", { class: "key literal" });
	if (kind.prefix) key.append(make("span", { class: "p" }, kind.prefix));
	key.append(make("span", { class: "k" }, kind.key));
	const summary = make("summary");
	const chevron = make("span", { class: "chev" });
	chevron.append(icon("chevron"));
	const kicon = make("span", { class: "kicon" });
	kicon.append(icon(kind.icon));
	summary.append(chevron, kicon, make("span", { class: "kind" }, kind.label), key, meta, sign);
	const details = fold(summary);
	const given = make("div", { class: "given" });
	given.append(...argumentsOf(tool, args));
	const body = make("div", { class: "out" });
	const nested = make("div", { class: "calls" });
	const agents = make("div", { class: "agents" });
	const inside = make("div", { class: "body" });
	const named = make("p", { class: "note" }, `${t("cards.tool")} `);
	named.append(make("span", { class: "tool literal" }, typeof tool === "string" ? tool : "?"));
	inside.append(named, given, agents, nested, body);
	details.append(inside);
	const peek = make("p", { class: "peek literal" });
	const element = make("div", { class: "card planned" });
	element.append(details, peek);
	const card = { id, element, sign, words, meta, peek, body, agents, nested, ledger: undefined, tool, args, state: "planned", result: false, startedAt: undefined, outputAt: undefined, lastLine: "", children: [] };
	if (typeof id === "string") cards.set(id, card);
	byElement.set(element, card);
	return card;
}

/** The kind and the state of the card an element is, for the grouping of a ledger's lines; none for an element that is no call's card. */
export function cardInfo(element) {
	const card = byElement.get(element);
	return card === undefined ? undefined : { tool: card.tool, state: card.state, result: card.result };
}

/** What runs when a card changes its state: the transcript groups the lines of its ledger anew. */
let changedHook = () => {};
export function onCardChange(hook) { changedHook = hook; }

/** What the atelier and the bar are told of a card: its kind, its key, its state and its times. */
function told(card) {
	callIs(card.id, { tool: card.tool, args: card.args, key: kindOf(card.tool, card.args).key, state: card.state, element: card.element, startedAt: card.startedAt, outputAt: card.outputAt, lastLine: card.lastLine, nested: card.parent !== undefined });
}

function stateOf(card, state) {
	if (FINAL.has(card.state)) return;
	card.state = state;
	putText(card.words, STATES[state]);
	set(card.sign, "class", `st ${state}`);
	card.sign.replaceChildren(icon(SIGNS[state]), card.words);
	set(card.element, "class", `card ${state}`);
	peekOf(card);
	told(card);
	changedHook(card.element);
}

/** What the line says under the fold: the last line of a running output, how long it has been silent, or where the change to approve is. */
function peekOf(card, now = Date.now()) {
	if (card.state === "awaiting" && (card.tool === "edit" || card.tool === "write")) {
		set(card.peek, "class", "peek hint");
		putText(card.peek, IN_THE_QUESTION);
		return;
	}
	if (card.state !== "running" && card.state !== "waiting") { putText(card.peek, ""); return; }
	set(card.peek, "class", "peek literal");
	if (card.lastLine !== "" && now - (card.outputAt ?? now) < QUIET) { putText(card.peek, card.lastLine); return; }
	const since = minutesOf(now - (card.outputAt ?? card.startedAt ?? now));
	set(card.peek, "class", "peek quiet");
	putText(card.peek, card.lastLine === "" ? t("atelier.silentNoOutput", { time: since || t("duration.seconds", { s: "0" }) }) : t("atelier.silentLastLine", { time: since, line: card.lastLine }));
}

/** The measure of a running card: how long it has been running. */
function runningFor(card, now = Date.now()) {
	if (card.startedAt !== undefined && (card.state === "running" || card.state === "waiting" || card.state === "awaiting")) putText(card.meta, duration(now - card.startedAt));
}

/**
 * The running cards, again, as time passes: how long each has run, its last line or how long it
 * has been silent, and a command silent for QUIET says it waits. Nothing else changes on its own.
 */
export function tick(now = Date.now()) {
	for (const card of cards.values()) {
		if (card.state !== "running" && card.state !== "waiting" && card.state !== "awaiting") continue;
		if (card.state !== "awaiting") stateOf(card, now - (card.outputAt ?? card.startedAt ?? now) >= QUIET ? "waiting" : "running");
		runningFor(card, now);
		peekOf(card, now);
	}
}

/** The ledger a card stands in: the one its parent's fold holds for the calls it made, or a ledger of its own at the end of the transcript. */
function ledgerOfParent(parent) {
	if (parent.ledger === undefined) {
		parent.ledger = make("div", { class: "ledger" });
		parent.nested.append(note(t("cards.scriptCalls")));
		const holder = make("div", { class: "nested" });
		holder.append(parent.ledger);
		parent.nested.append(holder);
	}
	return parent.ledger;
}

/** The card of a call no message of the transcript holds: drawn in its parent's fold, or in a ledger of its own at the end of the transcript. */
function alone(id, tool, args, parentId, place) {
	const card = cardOf(id, tool, args);
	const parent = typeof parentId === "string" ? cards.get(parentId) : undefined;
	if (parent) {
		card.parent = parent;
		parent.children.push(card);
		ledgerOfParent(parent).append(card.element);
	} else place(card.element);
	return card;
}

/**
 * The card of a record's call: the one drawn for it, or one made now. `place` puts a card no
 * message holds where the transcript wants it.
 */
const known = (record, place) => cards.get(record.toolCallId) ?? alone(record.toolCallId, record.toolName, record.args, record.parentToolCallId, place);

/** The card of a tool call block of an assistant message, before pi starts it. */
export function callCard(block) { const card = cardOf(block.id, block.tool, block.arguments); told(card); return card.element; }

/** The end of an output, and how many bytes before it are not shown. */
function drawTail(card, text, hidden) {
	card.body.replaceChildren(note(hidden > 0 ? t("cards.outputHidden", { count: hidden }) : t("cards.output")), make("pre", { class: "output literal" }, text));
	card.lastLine = lastLine(text);
}

/**
 * The rows of the agents an `agent` call started, from the details of its update or its result,
 * or from the rows the thread's state holds; a call of another tool has none. The atelier is told
 * of them too: it keeps them after their turn.
 */
function drawAgents(card, value) {
	if (card.tool !== "agent") return;
	const { rows, hidden } = agentRowsOf(value);
	agentsFrom(rows);
	card.agents.replaceChildren(...rows.map((row) => {
		const line = make("div", { class: `agent ${row.status}` });
		const top = make("div", { class: "top" });
		top.append(make("span", { class: "literal name" }, row.name || "?"), make("span", { class: "akind" }, ` (${row.agent || "?"})`), make("span", { class: "state" }, ` · ${AGENT_STATES[row.status]}${row.background && row.status === "running" ? ` · ${IN_THE_BACKGROUND}` : ""}`));
		line.append(top);
		if (row.profile) line.append(make("p", { class: "note literal" }, t("cards.agentProfile", { name: row.profile })));
		if (row.model) line.append(make("p", { class: "note literal" }, t("cards.agentModel", { model: row.model })));
		if (row.status === "running" && row.activity) line.append(make("p", { class: "note literal" }, `→ ${row.activity}`));
		if (row.error) line.append(make("p", { class: "note" }, row.error));
		return line;
	}));
	if (hidden > 0) card.agents.append(note(t("cards.agentsHidden", { count: hidden })));
	if (rows.some((row) => row.background)) card.agents.append(note(t("cards.backgroundNote")));
}

function flush() {
	scheduled = false;
	for (const [card, result] of pending) {
		const { text, hidden } = tailOf(outputOf(result));
		drawTail(card, text, hidden);
		drawAgents(card, result?.details);
		peekOf(card);
		told(card);
	}
	pending.clear();
}

/** pi starts a call, before the permission check decides it. */
export function started(record, place) {
	const card = known(record, place);
	card.startedAt ??= Date.now();
	stateOf(card, "awaiting");
	runningFor(card);
}

/** An update of a running call: its whole output so far, of which the card draws the end. */
export function updated(record, place) {
	const card = known(record, place);
	if (card.result) return;
	card.startedAt ??= Date.now();
	card.outputAt = Date.now();
	stateOf(card, "running");
	pending.set(card, record.partialResult);
	if (!scheduled) { scheduled = true; setTimeout(flush, 0); }
}

/** Whether the result of a call that ended in an error is the permission extension's refusal: it never ran, and its text is one of the extension's reasons. */
function refusal(card, output) {
	return card.state === "awaiting" && REFUSALS.some((opening) => output.startsWith(opening));
}

/** A call has ended; its result comes in the tool's result message (a nested call's comes here, in the record). */
export function ended(record) {
	const card = cards.get(record.toolCallId);
	if (!card) return;
	pending.delete(card);
	if (Number.isFinite(record.durationMs)) card.durationMs = record.durationMs;
	else if (card.startedAt !== undefined) card.durationMs = Date.now() - card.startedAt;
	const output = outputOf(record.result);
	stateOf(card, record.isError !== true ? "ended" : refusal(card, output) ? "refused" : "failed");
	// A call a tool made has no result message of its own: its record holds its result.
	if (card.parent !== undefined && record.result !== null && typeof record.result === "object") resultIn(card, { ...record.result, isError: record.isError === true, toolName: card.tool });
	else if (card.durationMs !== undefined) putText(card.meta, card.durationMs >= 1000 ? duration(card.durationMs) : "");
}

/** What the fold of a card says of its result, and its line of its measure. */
function resultIn(card, message) {
	card.result = true;
	card.body.replaceChildren(...resultOf(card.tool, message, card.args));
	const measure = measureOf(card.tool, message, card.args);
	// A call shorter than a second says no duration: it would be noise on every read.
	const took = card.durationMs !== undefined && card.durationMs >= 1000 ? duration(card.durationMs) : "";
	putText(card.meta, [measure, took].filter((part) => part !== "").join(" · "));
	peekOf(card);
	told(card);
}

/**
 * The calls a script's result says it made: more than the page saw, or a set pi did not keep
 * whole, is said so.
 */
function nestedOf(card, recorded) {
	if (recorded === null || typeof recorded !== "object" || !Array.isArray(recorded.calls)) return;
	const shown = card.children.length;
	if (recorded.complete === false) card.nested.append(note(t("cards.callsIncomplete", { kept: recorded.calls.length, shown })));
	else if (recorded.calls.length > shown) card.nested.append(note(t("cards.callsEarlier", { count: recorded.calls.length - shown })));
}

/** A tool's result message: the result in its call's card, or in a card of its own. */
export function resulted(message, place) {
	const card = cards.get(message.toolCallId) ?? alone(message.toolCallId, message.toolName, undefined, undefined, place);
	pending.delete(card);
	const output = outputOf(message);
	if (!FINAL.has(card.state)) stateOf(card, message.isError !== true ? "ended" : refusal(card, output) ? "refused" : "failed");
	resultIn(card, message);
	// A result without the rows of its agents (an `agent` call refused, or that failed before any) leaves those of its updates.
	if (Array.isArray(message.details?.runs)) drawAgents(card, message.details);
	nestedOf(card, message.nestedCalls);
	if (!FINAL.has(card.state)) return;
	// A script's calls that are still running when it ended never will.
	for (const child of card.children) if (!FINAL.has(child.state) && !child.result) stateOf(child, "cancelled");
}

/** The calls a snapshot says are running, with the end of their output and the times the server keeps. */
export function fromState(calls, place) {
	for (const call of Array.isArray(calls) ? calls : []) {
		const card = cards.get(call.id) ?? alone(call.id, call.name, undefined, call.parent, place);
		if (card.result) continue;
		if (Number.isFinite(call.startedAt)) card.startedAt = call.startedAt;
		if (Number.isFinite(call.outputAt)) card.outputAt = call.outputAt;
		if (typeof call.tail === "string") {
			const { text, hidden } = tailOf(call.tail);
			drawTail(card, text, hidden + (Number.isSafeInteger(call.hidden) && call.hidden > 0 ? call.hidden : 0));
		}
		// A command silent for QUIET waits, from the times the server keeps.
		stateOf(card, call.state !== "running" ? "awaiting" : Date.now() - (card.outputAt ?? card.startedAt ?? Date.now()) >= QUIET ? "waiting" : "running");
		runningFor(card);
		if (call.agents !== undefined) drawAgents(card, call.agents);
	}
}

/** The thread's process has ended: a call that has no result now never will. */
export function interrupted() {
	pending.clear();
	for (const card of cards.values()) if (!card.result && !FINAL.has(card.state)) stateOf(card, "stopped");
}

/** Whether a card of the transcript waits for a decision. */
export function awaitsDecision() { for (const card of cards.values()) if (card.state === "awaiting" && !card.result) return true; return false; }

/** The transcript is drawn anew: the cards drawn before are gone. */
export function forgetCards() {
	cards.clear();
	pending.clear();
	forgetCalls();
}
