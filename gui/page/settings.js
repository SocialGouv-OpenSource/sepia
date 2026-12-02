// The row under the composer: the selected thread's permission mode, its model and thinking
// level, the context it uses, the tokens and the cost pi counted, and the compaction of its
// conversation.
//
// The mode is the package's own status, which names it (`sepia-mode-id`: one of MODE_NAMES' keys),
// and which the page says in its own words; a click on it opens the package's question (askMode
// of threads.js): no command of the page sets it. The model and the thinking level are what pi
// last said of its session, as the thread's state holds it: pi says no change of them over RPC,
// so the server asks it again after a change, at the end of a run and of a compaction, and when a
// page opens the thread (`session_state`). A click lists what pi offers, and a choice is sent as
// pi takes it: a model by its provider and id, a level by its name. Compact asks pi to summarise
// the conversation, with instructions of the user's if any; pi interrupts a run before it
// compacts, which the page says, and the server refuses it during a run or while a question
// waits, saying why. The row also says the name of the thread's session, which sessions.js renames.
import { api } from "/api.js";
import { grouped } from "/bounds.js";
import { compacted, gauge, sessionStatsAre } from "/atelier.js";
import { button } from "/controls.js";
import { $, make, set } from "/dom.js";
import { putText } from "/text.js";

/** What the page calls each permission mode of the package, by the name its status gives (MODES of engine.ts). */
export const MODE_NAMES = Object.freeze({ default: "demander", acceptEdits: "⏵⏵ éditions acceptées", plan: "⏸ plan", auto: "⏵⏵ auto", bypass: "⏵⏵ sans contrôle" });
/** What the page calls each of pi's thinking levels. */
export const LEVELS = Object.freeze({ off: "désactivée", minimal: "minimale", low: "faible", medium: "moyenne", high: "élevée", xhigh: "très élevée", max: "maximale" });
/** What the compaction panel says before the user compacts. */
export const COMPACT_NOTE = "Pi résume la conversation pour libérer du contexte : le modèle ne voit plus, à la place des messages anciens, que ce résumé. Compacter interrompt l’exécution en cours ; c’est pourquoi le compactage est refusé pendant une exécution, ou quand une question attend.";
/** What the row says of the context when pi gives no measure of it, as right after a compaction. */
export const UNKNOWN_CONTEXT = "Contexte : inconnu";

/** The thread the row is of, and the model, the level and the name of the session pi last said it has. */
let thread;
let model;
let level;
let named;

/** The thread the row is of. */
export function rowThread() { return thread; }

/** The name pi last said the thread's session has, or undefined. */
export function sessionName() { return named; }

const isCount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const isModel = (value) => typeof value?.provider === "string" && typeof value?.id === "string";
const levelName = (name) => (typeof name === "string" && Object.hasOwn(LEVELS, name) ? LEVELS[name] : undefined);

/** Under 720 px the row folds behind its « … » button: a click opens it, another folds it. */
export function toggleRow() {
	const more = $("more");
	set(more, "aria-pressed", String(more.getAttribute("aria-pressed") !== "true"));
}

/** The row is of `id` from now on: what it said of another thread goes, and so does an open choice. */
export function settingsFor(id) {
	thread = id;
	closePicker();
	modeIs(undefined);
	sessionIs(undefined);
	compactingIs(false);
}

/** A control of the row: its label dim, its value strong. */
function labelled(element, label, value) {
	element.replaceChildren(make("span", {}, `${label} : `), make("strong", {}, value));
}

/** The mode the package's status names, in the page's words; unknown for none or a name the page does not know. */
export function modeIs(name) { labelled($("permissions"), "Mode", typeof name === "string" && Object.hasOwn(MODE_NAMES, name) ? MODE_NAMES[name] : "inconnu"); }

/** The context gauge: the share of the model's window the conversation takes, or unknown; the window's tokens are the atelier's. */
function gaugeOf(usage) {
	const context = $("context");
	if (!isCount(usage?.percent)) { context.replaceChildren(make("span", {}, UNKNOWN_CONTEXT)); return; }
	const share = Math.round(usage.percent);
	context.replaceChildren(make("span", {}, "Contexte : "), gauge(share), make("strong", {}, `${share} %`));
}

/** The cost pi counted for the session, when the provider bills it; its tokens are the atelier's. */
function usageOf(stats) {
	return isCount(stats?.cost) && stats.cost > 0 ? `Coût : ${stats.cost.toFixed(2).replace(".", ",")} $` : "";
}

/** What pi last said of the thread's session (`state.session` of a snapshot, or a `session_state`): its model, its level, the context, tokens and cost. */
export function sessionIs(session) {
	const state = session?.state;
	const stats = session?.stats;
	model = isModel(state?.model) ? state.model : undefined;
	level = levelName(state?.thinkingLevel) === undefined ? undefined : state.thinkingLevel;
	labelled($("model"), "Modèle", model ? `${model.provider}/${model.id}` : "inconnu");
	labelled($("level"), "Réflexion", levelName(level) ?? "inconnue");
	gaugeOf(stats?.contextUsage);
	putText($("usage"), usageOf(stats));
	sessionStatsAre(stats);
	named = typeof state?.sessionName === "string" && state.sessionName ? state.sessionName : undefined;
	putText($("session"), `Session : ${named ?? "sans nom"}`);
}

/** Whether pi compacts the conversation, as its records and the thread's state say; at its end, how it ended. */
export function compactingIs(value, ended) {
	if (value === true) { putText($("compacting"), "Compactage en cours…"); return; }
	if (typeof ended?.errorMessage === "string" && ended.errorMessage) putText($("compacting"), `Compactage échoué : ${ended.errorMessage}`);
	else if (ended?.aborted === true) putText($("compacting"), "Compactage interrompu.");
	else putText($("compacting"), ended ? "Conversation compactée." : "");
	if (ended !== undefined) compacted();
}

export function closePicker() {
	const picker = $("picker");
	picker.replaceChildren();
	set(picker, "hidden", true);
}

/** Opens the choice under the row: a title, a button per choice (the current one marked), notes, and a button that closes it. */
export function openPicker(title, choices, notes) {
	const picker = $("picker");
	const list = make("div", { class: "choices" });
	for (const choice of choices) {
		const node = button(choice.label, choice.choose);
		set(node, "aria-current", String(choice.current));
		list.append(node);
	}
	picker.replaceChildren(make("h3", {}, title), list, ...notes.map((note) => make("p", { class: "note" }, note)), button("Fermer", closePicker));
	set(picker, "hidden", false);
}

/** pi's answer to a command of the row, for the thread it was sent to. */
async function asked(id, command) { return (await (await api("command", { thread: id, command })).json()).data; }

/** The models pi holds credentials for, to choose one: pi is sent the provider and the id of the one chosen. */
export async function chooseModel() {
	const id = thread;
	if (id === undefined) return;
	const answer = await asked(id, { type: "get_available_models" });
	if (thread !== id) return;
	const models = (Array.isArray(answer?.models) ? answer.models : []).filter(isModel);
	const hidden = isCount(answer?.hidden) && answer.hidden > 0 ? answer.hidden : 0;
	openPicker("Choisir le modèle", models.map((offered) => ({
		label: `${typeof offered.name === "string" ? offered.name : offered.id} · ${offered.provider}/${offered.id}${offered.reasoning === true ? " · réflexion" : ""}`,
		current: offered.provider === model?.provider && offered.id === model?.id,
		choose: async () => { await asked(id, { type: "set_model", provider: offered.provider, modelId: offered.id }); if (thread === id) closePicker(); },
	})), [...(models.length === 0 ? ["Pi ne connaît aucun modèle pour lequel il a des identifiants."] : []), ...(hidden > 0 ? [`${grouped(hidden)} autre(s) modèle(s) non affiché(s).`] : [])]);
}

/** The thinking levels the current model takes, to choose one. */
export async function chooseLevel() {
	const id = thread;
	if (id === undefined) return;
	const answer = await asked(id, { type: "get_available_thinking_levels" });
	if (thread !== id) return;
	const levels = (Array.isArray(answer?.levels) ? answer.levels : []).filter((offered) => levelName(offered) !== undefined);
	openPicker("Niveau de réflexion", levels.map((offered) => ({
		label: levelName(offered),
		current: offered === level,
		choose: async () => { await asked(id, { type: "set_thinking_level", level: offered }); if (thread === id) closePicker(); },
	})), levels.length <= 1 ? ["Ce modèle ne prend pas d’autre niveau."] : []);
}

/** The compaction of the conversation: what it does, instructions for the summary if the user gives some, and the button that asks pi for it. */
export function askCompact() {
	const id = thread;
	if (id === undefined) return;
	const instructions = make("textarea", { "aria-label": "Consignes pour le résumé (facultatives)", placeholder: "Consignes pour le résumé, facultatives : ce qu’il doit garder." });
	const actions = make("div", { class: "actions" });
	actions.append(button("Compacter", async () => {
		const command = { type: "compact" };
		if (instructions.value.trim()) command.customInstructions = instructions.value;
		set($("compact"), "disabled", true);
		try {
			await asked(id, command);
			if (thread === id) closePicker();
		} finally { if (thread === id) set($("compact"), "disabled", false); }
	}), button("Annuler", closePicker));
	const picker = $("picker");
	picker.replaceChildren(make("h3", {}, "Compacter la conversation"), make("p", { class: "note" }, COMPACT_NOTE), instructions, actions);
	set(picker, "hidden", false);
}
