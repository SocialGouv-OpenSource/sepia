// One draft per opening. The server validates the full snapshot again under its write lock.
import { api } from "/api.js";
import { $, focused, make, set } from "/dom.js";
import { onLanguageChange, t } from "/i18n.js";
import { putText } from "/text.js";

let current;
let afterSave;
let revision = 0;

/** Load page preferences once. A slow reply must not undo a later Save. */
export async function beginHarness(apply) {
	afterSave = apply;
	const before = revision;
	const { values } = await (await api("harness")).json();
	if (values && before === revision) apply(values);
}
const panel = () => $("panel-harness");
export const harnessControls = () => current?.controls ?? [];
export function closeHarness() { current = undefined; }

function button(label, run) {
	const node = make("button", { type: "button" }, label);
	node.onclick = run;
	return node;
}

export async function showHarness(review) {
	if (current) return;
	const state = current = { review, controls: [], inputs: new Map(), status: "harness.loading" };
	draw(state);
	try {
		const view = await (await api("harness", review ? { action: "review", ...review } : {})).json();
		if (current !== state) return;
		if (view.values) {
			revision++;
			afterSave?.(view.values);
			state.view = view;
			state.status = "";
		} else state.status = "said.harness.unavailable";
	} catch (error) { state.status = error?.status === 409 && review ? "said.harness.conflict" : "said.harness.unavailable"; }
	if (current === state) draw(state);
}

function reload() {
	closeHarness();
	$("tab-harness").focus();
	void showHarness();
}

function status(state, key) {
	state.status = key;
	putText(state.notice, key ? t(key) : "");
}

function draft(state) {
	const values = {};
	for (const [key, input] of state.inputs) {
		if (key === "profile") { values.profile = input.value || null; continue; }
		const { min, max, initial } = state.view.limits[key];
		const raw = input.value.trim();
		const value = raw === "" ? initial : /^\d+$/.test(raw) ? Number(raw) : NaN;
		if (!Number.isSafeInteger(value) || value < min || value > max) {
			status(state, "said.harness.invalid");
			input.focus();
			return;
		}
		values[key] = value;
	}
	return values;
}

async function save(state) {
	const values = draft(state);
	if (!values || state.busy) return;
	state.busy = true;
	status(state, "harness.saving");
	for (const control of state.controls) set(control, "disabled", true);
	try {
		await api("harness/save", { expected: state.view.values, values, ...state.review });
		revision++;
		afterSave?.(values);
		if (current !== state) return;
		state.view.values = values;
		const reviewed = !!state.review;
		state.review = undefined;
		delete state.view.suggestion;
		for (const [key, input] of state.inputs) input.value = String(values[key] ?? "");
		status(state, "harness.saved");
		if (reviewed) draw(state);
	} catch (error) {
		if (current === state) status(state, ["said.harness.conflict", "said.harness.invalid"].includes("said." + error.code) ? "said." + error.code : "said.harness.unavailable");
	} finally {
		state.busy = false;
		if (current === state) for (const control of state.controls) set(control, "disabled", false);
	}
}

function display(state, key, value) {
	if (key === "profile") {
		if (value === "choose") return t("harness.choose");
		return value ? state.view.profiles.find(p => p.id === value)?.name ?? t("harness.missing") : t("harness.inherit");
	}
	return state.view.limits[key].max === 1 ? t(value === 1 ? "harness.yes" : "harness.no") : String(value);
}
function reviewSummary(state) {
	const card = make("div", { class: "harness-summary" });
	card.append(make("h3", {}, t("harness.proposed")), make("p", { class: "note" }, t("harness.reviewHint")));
	const list = make("ul");
	for (const [key, next] of Object.entries(state.view.suggestion.changes)) {
		const old = state.view.values[key];
		list.append(make("li", {}, t("harness." + key) + " · " + display(state, key, old) + " → " + display(state, key, next)));
	}
	card.append(list);
	return card;
}
function field(state, key, spec, previous) {
	const title = t("harness." + key);
	const row = make("div", { class: "harness-row" });
	const label = make("label", { class: "harness-field" });
	const select = key === "profile" || spec.max === 1;
	const input = select ? make("select", { "aria-label": title }) : make("input", { type: "text", "aria-label": title, maxlength: "12", autocomplete: "off", placeholder: String(spec.initial) });
	const initial = key === "profile" ? "" : String(spec.initial);
	if (key === "profile") {
		input.append(make("option", { value: "" }, t("harness.inherit")));
		for (const { id, name } of state.view.profiles) input.append(make("option", { value: id }, name));
		const saved = state.view.values.profile;
		if (saved && !state.view.profiles.some(p => p.id === saved)) input.append(make("option", { value: saved }, t("harness.missing")));
	} else if (select) {
		input.append(make("option", { value: "0" }, t("harness.no")), make("option", { value: "1" }, t("harness.yes")));
	}
	const changes = state.view.suggestion?.changes;
	const offered = changes && Object.hasOwn(changes, key);
	const next = offered && changes[key] !== "choose" ? changes[key] : state.view.values[key];
	if (offered) {
		set(row, "class", "harness-row harness-suggested");
		label.append(make("span", { class: "note" }, t("harness.was", { value: display(state, key, state.view.values[key]) })));
	}
	input.value = previous.get(key)?.value ?? String(next ?? "");
	const changed = () => status(state, "harness.draft");
	input.oninput = changed;
	label.append(make("span", {}, title), input);
	if (!select) label.append(make("span", { class: "note" }, t("harness.range", spec)));
	const reset = button(t("harness.reset"), () => { input.value = initial; changed(); input.focus(); });
	set(reset, "aria-label", title + " · " + t("harness.reset"));
	state.inputs.set(key, input);
	state.controls.push(input, reset);
	row.append(label, reset);
	return row;
}

function draw(state) {
	const at = state.controls.indexOf(focused());
	const previous = state.inputs;
	state.inputs = new Map();
	state.controls = [];
	state.notice = make("div", { role: "status", class: "harness-notice" });
	status(state, state.status);
	const retry = button(t("harness.reload"), reload);
	if (!state.view) {
		if (state.status !== "harness.loading") state.controls.push(retry);
		panel().replaceChildren(state.notice, ...state.controls);
		return;
	}
	const parts = [make("p", { class: "note" }, t("harness.scope"))];
	if (state.view.suggestion) parts.unshift(reviewSummary(state));
	for (const group of state.view.groups) {
		const section = make("div", { class: "harness-group" });
		section.append(make("h3", {}, t("harness." + group)), make("p", { class: "note" }, t(`harness.${group}Hint`)));
		for (const [key, spec] of Object.entries(state.view.limits)) {
			if (spec.group === group) section.append(field(state, key, spec, previous));
		}
		if (group === "agents") section.append(field(state, "profile", undefined, previous));
		parts.push(section);
	}
	const bar = make("div", { class: "harness-actions" });
	const apply = button(t(state.review ? "harness.saveReview" : "harness.save"), () => save(state));
	set(apply, "class", "harness-save");
	bar.append(state.notice, retry, apply);
	state.controls.push(retry, apply);
	if (state.busy) for (const control of state.controls) set(control, "disabled", true);
	panel().replaceChildren(...parts, bar);
	if (at >= 0) state.controls[at]?.focus();
}
onLanguageChange(() => { if (current) draw(current); });
