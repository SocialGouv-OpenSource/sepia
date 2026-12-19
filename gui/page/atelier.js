// The workshop of the selected thread (« Atelier »): what goes on beside the transcript, one
// glance away at every width. The rail's four panels — the agents in the background and the
// commands that run (Arrière-plan), the agent's task list (Tâches), the session's changes
// (Modifications) and the context (Contexte) —, the chips that stand for them when the rail is
// folded or the window narrow, and the bar's run line, its question pill and its two triage
// jumps (the next failed card, the next card that waits).
//
// Everything here is told by the modules that read the thread's records: the cards (cards.js),
// the messages (transcript.js), the changes (review.js), pi's session (settings.js), the
// questions (dialogs.js) and the run (threads.js). Nothing is asked of the server. What a model
// wrote reaches the page through putText(); a name, a command and a path are `literal`.
import { studioFacts } from "/studio-data.js";
import { revealStudioPanel } from "/dom.js";
import { cost, count as counted, onLanguage, onLanguageChange, t } from "/i18n.js";
import { headOf } from "/bounds.js";
import { button } from "/controls.js";
import { $, icon, make, set } from "/dom.js";
import { putText } from "/text.js";

/** The agents the rail keeps, the ones heard of last, and the characters of a report it clamps. */
export const MAX_AGENTS = 64;
const REPORT = 600;
/** The calls the atelier follows at most, the ones started last: past it, the one started longest ago goes. */
export const MAX_FOLLOWED = 2000;
/** How long a running command stays silent before the rail says it waits, in milliseconds (cards.js says the same of its line). */
const QUIET = 60_000;
/** The cells of the context gauge, and of the task list's progress rule. */
const CELLS = 10;
const TASK_CELLS = 5;
/** What the panels say when they hold nothing: the place where things will appear stays. */
export let EMPTY;
onLanguage(() => { EMPTY = Object.freeze({
	agents: t("atelier.noAgent"),
	commands: t("atelier.noCommand"),
	tasks: t("html.noTask"),
	changes: t("html.noChange"),
}); });
/** What a sign of the task list says: the mark the todo extension writes in front of each task. */
const TASK_MARKS = Object.freeze({ "☑": "done", "▶": "cur", "☐": "todo" });

/** The calls of the thread, in the order they were first told, each as cards.js last said it. */
const calls = new Map();
/** The agents heard of, by name: their kind, the state of their run, what they did last, their report. */
const agents = new Map();
/** The task list's lines, as the todo extension last drew it; none when it took it away while no question waits. */
let tasks;
/** The task list as the last `todo` call's result says it, which the extension wrote: it holds while the widget is put away. */
let listed;
/** The tasks of a list the page draws at most, and the characters of each. */
export const MAX_TASKS = 256;
const TASK_TEXT = 512;
/** The mark of each state of a task, as the todo extension writes it in front of its line. */
const MARKS_OF = Object.freeze({ completed: "☑", in_progress: "▶", pending: "☐" });
/** The session's changes: how many files, and the lines added and taken out. */
let changes = { files: 0, plus: 0, minus: 0 };
/** What pi last said of the session's context, tokens and cost, and how many compactions the page saw. */
let session;
let compactions = 0;
/** How many questions of the thread wait, and the order the shown one stands in. */
let questions = 0;
/** Whether a run goes, and since when, by the page's clock. */
let running = false;
let runSince;
/** Whether the thread's process ended. */
let exited = false;
/** Where each triage jump stands: the card it last went to. */
const jumped = { failed: undefined, waiting: undefined };
let scheduled = false;

const now = () => Date.now();
/** A duration in minutes as the rail says it: `6 min`, `less than a minute`. */
function minutes(ms) {
	if (!Number.isFinite(ms) || ms < 0) return "";
	const whole = Math.floor(ms / 60_000);
	if (whole < 1) return t("atelier.lessThanAMinute");
	return whole < 60 ? t("duration.minutes", { m: String(whole) }) : t("duration.hours", { h: String(Math.floor(whole / 60)), mm: String(whole % 60).padStart(2, "0") });
}

/** Draws the workshop once for the changes that come together. */
function schedule() { if (!scheduled) { scheduled = true; setTimeout(draw, 0); } }

/** A card of the transcript, as cards.js says it now. */
export function callIs(id, info) {
	if (typeof id !== "string") return;
	const before = calls.get(id);
	calls.set(id, info);
	if (before === undefined && calls.size > MAX_FOLLOWED) calls.delete(calls.keys().next().value);
	// An agent a `stop_agent` call stopped, once the call ended well.
	if (info.tool === "stop_agent" && info.state === "ended" && typeof info.args?.name === "string" && agents.has(info.args.name)) {
		const agent = agents.get(info.args.name);
		agent.status = "stopped";
		agent.stoppedAt = now();
	}
	schedule();
}

/** The transcript is drawn anew: the calls, the agents and the jumps of the one before are gone. */
export function forgetCalls() {
	drawnFrom.clear();
	calls.clear();
	agents.clear();
	jumped.failed = jumped.waiting = undefined;
	compactions = 0;
	tasks = undefined;
	listed = undefined;
	schedule();
}

/** The rows of the agents an `agent` call says it started, the newest state of each. */
export function agentsFrom(rows) {
	for (const row of rows) {
		if (!row.name) continue;
		const known = agents.get(row.name);
		const agent = known ?? { name: row.name, since: now() };
		Object.assign(agent, { agent: row.agent, profile: row.profile, model: row.model, status: row.status, background: row.background || agent.background === true, activity: row.activity, error: row.error, at: now() });
		agents.delete(row.name);
		agents.set(row.name, agent);
		if (agents.size > MAX_AGENTS) agents.delete(agents.keys().next().value);
	}
	schedule();
}

/**
 * A background agent's report came, as the package's message says it (its name and the state
 * of its run in the message's details): the rail keeps its start, and a button that brings the
 * message into view.
 */
export function reported(name, status, text, element) {
	if (typeof name !== "string" || name === "") return;
	const agent = agents.get(name) ?? { name, since: now(), background: true };
	const { text: head, cut } = headOf(text, REPORT);
	Object.assign(agent, { status: status === "failed" ? "failed" : "reported", report: cut ? `${head}…` : head, reportAt: now(), element });
	agents.delete(name);
	agents.set(name, agent);
	if (agents.size > MAX_AGENTS) agents.delete(agents.keys().next().value);
	schedule();
}

/** The task list as the todo extension draws it, or none when it took it away; kept while a question waits, since the extension puts it away for the question. */
export function tasksAre(lines) {
	if (lines === undefined && questions > 0 && tasks !== undefined) return;
	tasks = lines;
	schedule();
}

/**
 * The task list a `todo` call's result holds (`details.todos`, as the todo extension writes it):
 * each task's state and text, MAX_TASKS of them, each text cut. It stands in the place of the
 * widget's lines, which the extension takes away while a question waits and once every task is done.
 */
export function todosAre(todos) {
	if (!Array.isArray(todos)) return;
	listed = todos.slice(0, MAX_TASKS).map((todo) => {
		const content = typeof todo?.content === "string" ? todo.content : "";
		const { text, cut } = headOf(content.split("\n", 1)[0], TASK_TEXT);
		return `${MARKS_OF[todo?.status] ?? MARKS_OF.pending} ${cut ? `${text}…` : text}`;
	});
	schedule();
}

/** The session's changes, as review.js counts them. */
export function changesAre(counted) { changes = counted; schedule(); }

/** What pi last said of the session (its stats), and whether a compaction ended. */
export function sessionStatsAre(stats) { session = stats; schedule(); }
export function compacted() { compactions++; schedule(); }

/** How many questions of the thread wait. */
export function questionsAre(count) { questions = count; schedule(); }

/** Whether a run goes, and since when: now, or when the user's message that started it was written. */
export function runIs(value, since) {
	if (value && (!running || Number.isFinite(since))) runSince = Number.isFinite(since) ? since : now();
	running = value === true;
	if (running) exited = false;
	schedule();
}

/** The thread's process ended, or the page shows another thread: nothing runs. */
export function exitedIs(value) { exited = value === true; if (exited) running = false; schedule(); }

/** Draws again what time changes: how long a run, a command and an agent have gone. */
export function retell() { schedule(); }

const isCommand = (call) => call.tool === "bash" && (call.state === "running" || call.state === "waiting" || call.state === "awaiting");
const isFailed = (call) => call.state === "failed";
const isWaiting = (call) => call.state === "awaiting" || call.state === "waiting";

/** The sign and the words of a state, as the rail draws them. */
function stateSign(kind, words) {
	const sign = make("span", { class: `st ${kind}` });
	sign.append(icon(kind === "run" ? "half" : kind === "wait" ? "ring" : kind === "stopped" ? "stopped" : kind === "err" ? "failed" : "tick"));
	if (words) sign.append(make("span", {}, words));
	return sign;
}

/** One row of an agent: its sign, its name, its kind and its time, then its last activity, its state's sentence or its report. */
function agentRow(agent) {
	const kind = agent.status === "running" ? "run" : agent.status === "stopped" || agent.status === "aborted" ? "stopped" : agent.status === "failed" ? "err" : "done";
	const row = make("div", { class: `arow ${kind}` });
	const top = make("div", { class: "top" });
	const time = agent.status === "running" ? (now() - agent.since >= 60_000 ? t("atelier.runningFor", { time: minutes(now() - agent.since) }) : t("atelier.running")) : t(agent.status === "stopped" ? "atelier.stopped" : agent.status === "aborted" ? "atelier.aborted" : agent.status === "failed" ? "atelier.failed" : agent.status === "reported" ? "atelier.reported" : "atelier.ended");
	top.append(stateSign(kind), make("span", { class: "name literal" }, agent.name), make("span", { class: "akind literal" }, agent.agent || ""), stateSign(kind, time));
	row.append(top);
	if (agent.profile) row.append(make("p", { class: "sub literal" }, t("cards.agentProfile", { name: agent.profile })));
	if (agent.model) row.append(make("p", { class: "sub literal" }, t("cards.agentModel", { model: agent.model })));
	if (agent.status === "running" && agent.activity) row.append(make("p", { class: "sub literal" }, `→ ${agent.activity}`));
	else if (agent.status === "stopped") row.append(make("p", { class: "sub" }, t("atelier.stoppedByStopAgent")));
	else if (agent.error) row.append(make("p", { class: "sub" }, agent.error));
	if (agent.report !== undefined) {
		row.append(make("p", { class: "sub clamp" }, agent.report));
		if (agent.element) {
			const read = button(t("atelier.readInThread"), () => { agent.element.scrollIntoView?.({ block: "start" }); });
			set(read, "class", "small");
			row.append(read);
		}
	}
	return row;
}

/** One row of a running command: its line, how long it has run and its state, then its last output or how long it has been silent. */
function commandRow(call) {
	const row = make("div", { class: "cmdrow" });
	const line = make("div", { class: "cline" });
	const quiet = now() - (call.outputAt ?? call.startedAt ?? now());
	const kind = call.state === "awaiting" ? "await" : quiet >= QUIET ? "wait" : "run";
	line.append(stateSign(kind === "await" ? "wait" : kind), make("span", { class: "mono literal" }, `$ ${call.key}`), make("span", { class: "meta" }, `${call.startedAt !== undefined ? minutes(now() - call.startedAt) : ""}${kind === "await" ? t("atelier.awaitingDecision") : kind === "wait" ? t("atelier.waiting") : ""}`));
	row.append(line);
	const said = call.state === "awaiting" ? t("atelier.awaitsYourDecision") : call.lastLine && quiet < QUIET ? call.lastLine : call.lastLine ? t("atelier.silentLastLine", { time: minutes(quiet), line: call.lastLine }) : t("atelier.silentNoOutput", { time: minutes(quiet) });
	row.append(make("p", { class: `peek${call.lastLine && quiet < QUIET ? " literal" : ""}` }, said));
	return row;
}

/** The background panel: its count, its agents, then its running commands. */
function drawBackground(commands) {
	const shown = [...agents.values()].filter((agent) => agent.background || agent.status === "running").reverse();
	const at = shown.filter((agent) => agent.status === "running").length;
	const time = now();
	const said = [shown.map((agent) => [agent.name, agent.agent, agent.profile, agent.model, agent.status, agent.activity, agent.error, agent.report, minutes(time - agent.since)]), commands.map((call) => [call.key, call.state, call.lastLine, minutes(time - (call.startedAt ?? time)), minutes(time - (call.outputAt ?? call.startedAt ?? time))])];
	anew("background", said, () => {
		const count = $("count-background");
		count.replaceChildren();
		if (commands.length > 0) count.append(make("span", { class: "hot" }, t("atelier.commands", { count: commands.length })));
		if (commands.length > 0 && at > 0) count.append(make("span", { class: "cool" }, " · "));
		if (at > 0) count.append(make("span", { class: "cool" }, t("atelier.inProgress", { count: at })));
		$("agents").replaceChildren(...(shown.length > 0 ? shown.map(agentRow) : [make("p", { class: "empty" }, EMPTY.agents)]));
		$("commands").replaceChildren(...(commands.length > 0 ? commands.map(commandRow) : [make("p", { class: "empty" }, EMPTY.commands)]));
	});
	return { agents: at, commands: commands.length, shown: shown.length };
}

/** The task panel: a progress rule of TASK_CELLS cells, then each task with its sign. */
function drawTasks() {
	const list = $("todo");
	const lines = listed ?? tasks ?? [];
	set(list, "hidden", lines.length === 0);
	const parsed = lines.map((line) => ({ status: TASK_MARKS[line[0]] ?? "todo", text: Object.hasOwn(TASK_MARKS, line[0]) ? line.slice(1).trimStart() : line }));
	const done = parsed.filter((task) => task.status === "done").length;
	putText($("count-todo"), lines.length === 0 ? "" : t("atelier.doneOf", { done, all: lines.length }));
	if (lines.length === 0) { list.replaceChildren(); return { done, all: 0 }; }
	const rule = make("div", { class: "todo-gauge" });
	const lit = Math.round((done / lines.length) * TASK_CELLS);
	for (let cell = 0; cell < TASK_CELLS; cell++) rule.append(make("span", { class: cell < lit ? "cell on" : "cell" }));
	list.replaceChildren(rule, ...parsed.map((task) => {
		const row = make("div", { class: `task ${task.status}` });
		const sign = make("span", { class: `tm ${task.status}` });
		sign.append(icon(task.status === "done" ? "tick" : task.status === "cur" ? "half" : "planned"));
		row.append(sign, make("span", {}, task.text), make("span", { class: "visually-hidden" }, ` (${t(task.status === "done" ? "atelier.taskDone" : task.status === "cur" ? "atelier.taskCurrent" : "atelier.taskTodo")})`));
		return row;
	}));
	return { done, all: lines.length };
}

/** The share of the window the context takes, when pi gives it. */
function contextShare() {
	const percent = session?.contextUsage?.percent;
	return typeof percent === "number" && Number.isFinite(percent) && percent >= 0 ? Math.round(percent) : undefined;
}

/** A gauge of CELLS cells, lit to a share, all dark when the share is unknown. */
export function gauge(share, big = false) {
	const cells = make("span", { class: big ? "gauge big" : "gauge" });
	const lit = share === undefined ? 0 : Math.min(CELLS, Math.round(share / (100 / CELLS)));
	for (let cell = 0; cell < CELLS; cell++) cells.append(make("span", { class: cell < lit ? "cell on" : "cell" }));
	return cells;
}

const isCount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** The context panel: the share in big, its gauge, the tokens of the window, the cost and the compactions. */
function drawContext() {
	const share = contextShare();
	anew("context", [share, session?.contextUsage?.tokens, session?.contextUsage?.contextWindow, session?.cost, compactions], () => drawContextPanel(share));
	return share;
}

function drawContextPanel(share) {
	putText($("count-context"), share === undefined ? "" : t("settings.percent", { share }));
	const big = make("div", { class: "bigpct" });
	big.append(make("span", {}, share === undefined ? t("settings.unknown") : t("settings.percent", { share })), gauge(share, true));
	const rows = [big];
	const row = (label, value) => { const line = make("div", { class: "crow" }); line.append(make("span", { class: "lab" }, label), make("span", { class: "val" }, value)); return line; };
	const usage = session?.contextUsage;
	rows.push(row(t("atelier.tokens"), isCount(usage?.tokens) && isCount(usage?.contextWindow) ? `${counted(Math.round(usage.tokens))} / ${counted(Math.round(usage.contextWindow))}` : t("settings.unknown")));
	rows.push(row(t("atelier.cost"), isCount(session?.cost) && session.cost > 0 ? cost(session.cost) : t("settings.unknown")));
	rows.push(row(t("atelier.compactions"), counted(compactions)));
	$("context-panel").replaceChildren(...rows);
}

/** A chip: a button that opens the rail at a panel, its sign and its words. */
function chip(sign, words, panel, hot = false) {
	const node = button("", () => openPanel(panel));
	set(node, "class", hot ? "chip hot" : "chip");
	node.append(icon(sign), make("span", {}, words));
	return node;
}

/** Opens the rail, at a panel: unfolded, on screen, the panel open and in view. */
export function openPanel(id) {
	revealStudioPanel(id);
	set($("rail-toggle"), "aria-pressed", "true");
	const panel = $(id);
	panelChoices.set(id, true);
	if (id !== "budget-panel") set(panel, "open", true);
	panel.scrollIntoView?.({ block: "start" });
}

/** The words the bar and the end of the ledger say of the run: what waits first, in accent. */
function runWords(counts) {
	const awaitingChanges = [...calls.values()].filter((call) => call.state === "awaiting" && (call.tool === "edit" || call.tool === "write")).length;
	const hot = questions > 0 ? (awaitingChanges > 0 ? t("atelier.changesAwait", { count: awaitingChanges }) : t("atelier.questionsAwait", { count: questions })) : "";
	const parts = [];
	if (running) parts.push(runSince !== undefined ? t("atelier.runFor", { time: minutes(now() - runSince) }) : t("atelier.run"));
	else if (exited) parts.push(t("atelier.processEnded"));
	if (counts.commands > 0) parts.push(t("atelier.commandsRun", { count: counts.commands }));
	if (counts.agents > 0) parts.push(t("atelier.agentsInBackground", { count: counts.agents }));
	return { cool: parts.join(" · "), hot };
}

/** Draws a run line: its words, the hot part in accent. */
function runLine(element, words, sign) {
	element.replaceChildren();
	if (sign && (words.cool || words.hot)) { const mark = make("span", { class: "st run" }); mark.append(icon(words.hot ? "ring" : "half")); element.append(mark); }
	if (words.cool) element.append(make("span", {}, words.cool));
	if (words.cool && words.hot) element.append(make("span", {}, " · "));
	if (words.hot) element.append(make("span", { class: "waiting" }, words.hot));
}

/** What each part of the workshop was last drawn from: a part whose words did not change is not drawn again. */
const drawnFrom = new Map();
/** A deliberate fold takes precedence over automatic opening when a panel gains content. */
const panelChoices = new Map();
const PANELS = ["background", "todo", "changes", "context"];

/** Native summary activation (mouse or keyboard) is the user's choice for that panel. */
export function wireWorkshop() {
	for (const name of PANELS) $("h-" + name).onclick = () => {
		const id = "p-" + name;
		panelChoices.set(id, !$(id).hasAttribute("open"));
	};
}

function showPanel(name, content) {
	const id = "p-" + name;
	set($(id), "open", panelChoices.get(id) ?? content);
}
/** Draws a part anew when what it says changed since it was drawn last. */
function anew(part, said, drawing) {
	const key = JSON.stringify(said);
	if (drawnFrom.get(part) === key) return;
	drawnFrom.set(part, key);
	drawing();
}

function draw() {
	scheduled = false;
	const commands = [...calls.values()].filter(isCommand);
	const counts = drawBackground(commands);
	const todo = drawTasks();
	const share = drawContext();
	showPanel("background", counts.shown > 0 || counts.commands > 0);
	showPanel("todo", todo.all > 0);
	showPanel("changes", changes.files > 0);
	showPanel("context", share !== undefined || compactions > 0 || (session?.cost ?? 0) > 0);
	putText($("count-changes"), changes.files === 0 ? "" : t("atelier.changedFiles", { count: changes.files, delta: `+${counted(changes.plus)} −${counted(changes.minus)}` }));
	// The chips, under the bar of a narrow window and in the folded rail: what each panel holds, in words.
	const chips = () => [
		...(questions > 0 ? [chip("question", t("html.question"), "p-background", true)] : []),
		...(counts.agents + counts.commands > 0 ? [chip("half", t("atelier.inProgress", { count: counts.agents + counts.commands }), "p-background")] : []),
		...(todo.all > 0 ? [chip("tasks", `${counted(todo.done)}/${counted(todo.all)}`, "p-todo")] : []),
		...(changes.files > 0 ? [chip("edit", t("kinds.files", { count: changes.files }), "p-changes")] : []),
		...(share !== undefined ? [chip("gauge", t("settings.percent", { share }), "p-context")] : []),
	];
	anew("chips", [questions, counts, todo, changes.files, share], () => {
		$("chips").replaceChildren(...chips());
		$("rail-chips").replaceChildren(...chips());
	});
	// The bar: the run line, the question pill and the triage jumps.
	const words = runWords(counts);
	studioFacts({
		tasks: todo.all, done: todo.done, progress: todo.all ? Math.round(todo.done * 100 / todo.all) : 0,
		files: changes.files, added: changes.plus, removed: changes.minus, context: share,
		tokens: session?.contextUsage?.tokens, capacity: session?.contextUsage?.contextWindow,
		cost: isCount(session?.cost) ? cost(session.cost) : undefined, compactions,
		commands: counts.commands, agents: counts.agents, questions, since: running ? runSince : undefined,
		status: words.hot || words.cool || t("studio.idle"),
		lists: { tasks: listed ?? tasks ?? [], agents: [...agents.values()].slice(-32).map(item => item.name + " · " + item.status),
			commands: commands.slice(-32).map(item => item.tool + " · " + item.state) },
	});
	runLine($("runline"), words, false);
	runLine($("runline-end"), words, true);
	set($("runline-end"), "hidden", !running && !words.hot);
	set($("goto-question"), "hidden", questions === 0);
	set($("next-error"), "hidden", ![...calls.values()].some(isFailed));
	set($("next-wait"), "hidden", ![...calls.values()].some(isWaiting));
}

/** Goes to the next card in a state, after the one it went to last, from the first again past the last. */
function jump(kind, holds) {
	const found = [...calls.entries()].filter(([, call]) => holds(call));
	if (found.length === 0) return;
	const after = found.findIndex(([id]) => id === jumped[kind]);
	const [id, call] = found[(after + 1) % found.length];
	jumped[kind] = id;
	call.element.scrollIntoView?.({ block: "center" });
	const summary = call.element.children?.[0]?.children?.[0];
	summary?.focus?.();
}

/** The bar's « Erreur suivante » and « Attente suivante ». */
export function nextFailed() { jump("failed", isFailed); }
export function nextWaiting() { jump("waiting", isWaiting); }

/** The rail folded or unfolded, as its button says. */
export function toggleRail() {
	const toggle = $("rail-toggle");
	set(toggle, "aria-pressed", String(toggle.getAttribute("aria-pressed") !== "true"));
}

/** The sheet of a narrow window, which holds the threads, the sessions and the rail, open or closed. */
export function toggleSheet() {
	const sheet = $("sheet");
	set(sheet, "aria-pressed", String(sheet.getAttribute("aria-pressed") !== "true"));
}
export function closeSheet() { set($("sheet"), "aria-pressed", "false"); }

// A change of language: every part of the workshop is drawn anew, though what it says did not change.
onLanguageChange(() => { drawnFrom.clear(); schedule(); });
