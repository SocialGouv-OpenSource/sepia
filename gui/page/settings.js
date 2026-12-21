import { studioFacts } from "/studio-data.js";
import { chooseDraftSetting, profileThread, profileOverride } from "/profiles-panel.js";
import { grantsThread } from "/grants-panel.js";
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
import { cost, onLanguage, onLanguageChange, t } from "/i18n.js";
import { api } from "/api.js";
import { compacted, gauge, sessionStatsAre } from "/atelier.js";
import { button, error } from "/controls.js";
import { $, make, set } from "/dom.js";
import { putText } from "/text.js";

/** What the page calls each permission mode of the package, by the name its status gives (MODES of engine.ts). */
export let MODE_NAMES;
onLanguage(() => { MODE_NAMES = Object.freeze({ default: t("settings.modeDefault"), acceptEdits: t("settings.modeAcceptEdits"), plan: t("settings.modePlan"), auto: t("settings.modeAuto"), bypass: t("settings.modeBypass") }); });
/** What the page calls each of pi's thinking levels. */
export let LEVELS;
onLanguage(() => { LEVELS = Object.freeze({ off: t("settings.levelOff"), minimal: t("settings.levelMinimal"), low: t("settings.levelLow"), medium: t("settings.levelMedium"), high: t("settings.levelHigh"), xhigh: t("settings.levelXhigh"), max: t("settings.levelMax") }); });
/** What the compaction panel says before the user compacts. */
export let COMPACT_NOTE;
onLanguage(() => { COMPACT_NOTE = t("settings.compactNote"); });
/** What the row says of the context when pi gives no measure of it, as right after a compaction. */
export let UNKNOWN_CONTEXT;
onLanguage(() => { UNKNOWN_CONTEXT = t("settings.contextUnknown"); });

/** The thread the row is of, and the model, the level and the name of the session pi last said it has. */
let thread;
let profileEffective;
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
	closeSessionMenu();
	set($("session-actions-anchor"), "hidden", id === undefined);
	profileEffective = undefined;
	profileThread(id);
	grantsThread(id);
	closePicker();
	modeIs(undefined);
	sessionIs(undefined);
	compactingIs(false);
}

/** A session action or navigation closes the native disclosure without changing its controls. */
export function closeSessionMenu() { set($("session-menu"), "open", false); }

/** A click outside the disclosure dismisses it; actions keep their normal click handlers. */
export function wireSessionMenu() {
	addEventListener("click", (event) => {
		if (!$("session-menu").contains(event.target)) closeSessionMenu();
	});
}

/** A control of the row: its label dim (its own colon, as the language writes it), its value strong. */
function labelled(element, label, value) {
	element.replaceChildren(make("span", {}, `${label} `), make("strong", {}, value));
}

/** The mode the package's status names, in the page's words; unknown for none or a name the page does not know. */
export function modeIs(name) { studioFacts({ mode: name }); shownMode = name; labelled($("permissions"), t("settings.mode"), typeof name === "string" && Object.hasOwn(MODE_NAMES, name) ? MODE_NAMES[name] : t("settings.unknown")); }

/** The context gauge: the share of the model's window the conversation takes, or unknown; the window's tokens are the atelier's. */
function gaugeOf(usage) {
	const context = $("context");
	if (!isCount(usage?.percent)) { context.replaceChildren(make("span", {}, UNKNOWN_CONTEXT)); return; }
	const share = Math.round(usage.percent);
	context.replaceChildren(make("span", {}, `${t("settings.context")} `), gauge(share), make("strong", {}, t("settings.percent", { share })));
}

/** The cost pi counted for the session, when the provider bills it; its tokens are the atelier's. */
function usageOf(stats) {
	return isCount(stats?.cost) && stats.cost > 0 ? t("settings.cost", { cost: cost(stats.cost) }) : "";
}

/** What pi last said of the thread's session (`state.session` of a snapshot, or a `session_state`): its model, its level, the context, tokens and cost. */
export function sessionIs(session) {
	shownSession = session;
	const state = session?.state;
	const stats = session?.stats;
	model = isModel(state?.model) ? state.model : undefined;
	level = levelName(state?.thinkingLevel) === undefined ? undefined : state.thinkingLevel;
	if (profileEffective) {
		const reference = profileEffective.model;
		const slash = typeof reference === "string" ? reference.indexOf("/") : -1;
		model = slash > 0 ? { provider: reference.slice(0, slash), id: reference.slice(slash + 1) } : undefined;
		level = profileEffective.thinking;
	}
	studioFacts({ model: model?.id, level: levelName(level) });
	const initial = profileEffective?.draft;
	const fallback = initial && profileEffective.provider ? `${profileEffective.provider} · ${t("profiles.providerOnly")}` : t(initial ? "profiles.draftDefault" : "settings.unknown");
	labelled($("model"), t("settings.model"), model ? `${model.provider}/${model.id}` : fallback);
	labelled($("level"), t("settings.level"), levelName(level) ?? t(initial ? "profiles.draftDefault" : "settings.unknownLevel"));
	gaugeOf(stats?.contextUsage);
	putText($("usage"), usageOf(stats));
	sessionStatsAre(stats);
	named = typeof state?.sessionName === "string" && state.sessionName ? state.sessionName : undefined;
	putText($("session"), named === undefined ? t("settings.sessionUnnamed") : t("settings.session", { name: named }));
}

/** Profile status is authoritative even when a delayed get_state response still names the previous model. */
export function profileSettings(effective) { profileEffective = effective; sessionIs(shownSession); }

/** Whether pi compacts the conversation, as its records and the thread's state say; at its end, how it ended. */
export function compactingIs(value, ended) {
	shownCompacting = [value, ended];
	drawCompacting(value, ended);
	if (value !== true && ended !== undefined) compacted();
}

/** What the row says of the compaction: going, or how it ended. */
function drawCompacting(value, ended) {
	if (value === true) { putText($("compacting"), t("settings.compacting")); return; }
	if (typeof ended?.errorMessage === "string" && ended.errorMessage) putText($("compacting"), t("settings.compactFailed", { why: ended.errorMessage }));
	else if (ended?.aborted === true) putText($("compacting"), t("settings.compactAborted"));
	else putText($("compacting"), ended ? t("settings.compacted") : "");
}

/** What the row says now — the mode, the session, the compaction — and what opens the choice under it again: drawn anew at a change of language. */
let shownMode;
let shownSession;
let shownCompacting = [false, undefined];
let pickerAgain;

/** The choice open under the row is opened again by `again` at a change of language, what is typed in its fields kept. */
export function keepPicker(again) { pickerAgain = again; }

/** The fields of an element and of what it holds, in their order. */
const fieldsIn = (element) => [...element.children].flatMap((child) => (child.localName === "input" || child.localName === "textarea" ? [child] : fieldsIn(child)));

onLanguageChange(() => {
	modeIs(shownMode);
	sessionIs(shownSession);
	drawCompacting(...shownCompacting);
	const picker = $("picker");
	if (pickerAgain === undefined || picker.hidden) return;
	const typed = fieldsIn(picker).map((field) => field.value);
	const redraw = pickerAgain;
	Promise.resolve(redraw()).then(() => {
		// A later choice may show an unrelated field at the same position.
		if (picker.hidden || pickerAgain !== redraw) return;
		fieldsIn(picker).forEach((field, at) => { if (at < typed.length) field.value = typed[at]; });
	}).catch(error);
});

export function closePicker() {
	pickerAgain = undefined;
	const picker = $("picker");
	picker.replaceChildren();
	set(picker, "hidden", true);
}

/** Opens the choice under the row: a title, a button per choice (the current one marked), notes, and a button that closes it. */
export function openPicker(title, choices, notes, controls = []) {
	const picker = $("picker");
	const list = make("div", { class: "choices" });
	const draw = (items) => list.replaceChildren(...items.map(choice => {
		const node = button(choice.label, choice.choose);
		set(node, "aria-current", String(choice.current));
		return node;
	}));
	draw(choices);
	picker.replaceChildren(make("h3", {}, title), ...controls, list, ...notes.map((note) => make("p", { class: "note" }, note)), button(t("settings.close"), closePicker));
	set(picker, "hidden", false);
	pickerAgain = undefined;
	return draw;
}

/** pi's answer to a command of the row, for the thread it was sent to. */
async function asked(id, command) { return (await (await api("command", { thread: id, command })).json()).data; }

/** The models pi holds credentials for, to choose one: pi is sent the provider and the id of the one chosen. */
export async function chooseModel() {
	const id = thread;
	if (id === undefined) return chooseDraftSetting("model");
	const answer = await asked(id, { type: "get_available_models" });
	if (thread !== id) return;
	const models = (Array.isArray(answer?.models) ? answer.models : []).filter(isModel);
	const hidden = isCount(answer?.hidden) && answer.hidden > 0 ? answer.hidden : 0;
	openPicker(t("settings.chooseModel"), models.map((offered) => ({
		label: t(offered.reasoning === true ? "settings.modelReasoning" : "settings.modelOffered", { name: typeof offered.name === "string" ? offered.name : offered.id, model: `${offered.provider}/${offered.id}` }),
		current: offered.provider === model?.provider && offered.id === model?.id,
		choose: async () => { await profileOverride(id, { model: `${offered.provider}/${offered.id}` }); if (thread === id) closePicker(); },
	})), [...(models.length === 0 ? [t("settings.noModel")] : []), ...(hidden > 0 ? [t("settings.modelsHidden", { count: hidden })] : [])]);
	keepPicker(chooseModel);
}

/** The thinking levels the current model takes, to choose one. */
export async function chooseLevel() {
	const id = thread;
	if (id === undefined) return chooseDraftSetting("thinking");
	const answer = await asked(id, { type: "get_available_thinking_levels" });
	if (thread !== id) return;
	const levels = (Array.isArray(answer?.levels) ? answer.levels : []).filter((offered) => levelName(offered) !== undefined);
	openPicker(t("settings.levelTitle"), levels.map((offered) => ({
		label: levelName(offered),
		current: offered === level,
		choose: async () => { await profileOverride(id, { thinking: offered }); if (thread === id) closePicker(); },
	})), levels.length <= 1 ? [t("settings.oneLevel")] : []);
	keepPicker(chooseLevel);
}

/** The compaction of the conversation: what it does, instructions for the summary if the user gives some, and the button that asks pi for it. */
export function askCompact() {
	const id = thread;
	if (id === undefined) return;
	const instructions = make("textarea", { "aria-label": t("settings.instructionsLabel"), placeholder: t("settings.instructionsPlaceholder") });
	const actions = make("div", { class: "actions" });
	actions.append(button(t("settings.compact"), async () => {
		const command = { type: "compact" };
		if (instructions.value.trim()) command.customInstructions = instructions.value;
		set($("compact"), "disabled", true);
		try {
			await asked(id, command);
			if (thread === id) closePicker();
		} finally { if (thread === id) set($("compact"), "disabled", false); }
	}), button(t("dialogs.cancel"), closePicker));
	const picker = $("picker");
	picker.replaceChildren(make("h3", {}, t("settings.compactTitle")), make("p", { class: "note" }, COMPACT_NOTE), instructions, actions);
	set(picker, "hidden", false);
	keepPicker(askCompact);
}
