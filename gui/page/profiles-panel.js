import { putText } from "/text.js";
import { defaultClassifierOf } from "../../extensions/shared/classifier-defaults.ts";
// Profile defaults are copied into a session. Editing this list never edits an existing session.
import { api } from "/api.js";
import { action } from "/controls.js";
import { $, make, set } from "/dom.js";
import { chooseDraftProfile, newProfileChoice } from "/draft-profile.js";
import { onLanguage, t } from "/i18n.js";
import { openPicker, closePicker, keepPicker, profileSettings } from "/settings.js";

let listing = { profiles: [], defaultId: null };
let thread;
let state;
let generation = 0;
let editing;
let offered;
const listeners = new Set();
const PROBLEMS = Object.freeze({ unavailable: "profiles.problem.unavailable", applyFailed: "profiles.problem.applyFailed", rollbackFailed: "profiles.problem.rollbackFailed", notSaved: "profiles.problem.notSaved" });
const FIELD_LABELS = Object.freeze({ name: "profiles.field.name", provider: "profiles.field.provider", model: "profiles.field.model", thinking: "profiles.field.thinking", classifier: "profiles.field.classifier" });

const button = (label, run) => { const node = make("button", { type: "button" }, label); node.onclick = action(run); return node; };
const fieldsOf = (profile) => Object.fromEntries(["name", "provider", "model", "thinking", "classifier"].map((key) => [key, profile[key]]));

export function onProfileChosen(listener) { listeners.add(listener); return () => listeners.delete(listener); }
/** Saving credentials proposes a profile; it never creates one or changes a session by itself. */
export function offerProviderProfile(selected) {
	if (typeof selected?.provider !== "string") return;
	offered = { provider: selected.provider, ...(typeof selected.model === "string" ? { model: selected.model } : {}) };
	if (!editing) drawList();
}
export function profileControls() {
	const controls = [];
	const visit = (node) => { if (["button", "input", "select"].includes(node.localName)) controls.push(node); for (const child of node.children) visit(child); };
	visit($("provider-profiles"));
	return controls;
}
export { newProfileChoice };
export function profileThread(id) { thread = id; state = undefined; generation++; drawStatus(); }
export function profileStatus(text) {
	try { accept(JSON.parse(text)); } catch { /* A missing status is no newer state. */ }
	drawStatus();
}
function accept(value) {
	if (value?.version !== 1 || !Number.isSafeInteger(value.revision) || !value.selection?.overrides || !value.effective) return;
	if (state && value.revision < state.revision) return;
	state = value;
	profileSettings(state.effective);
}
function drawStatus() {
	const node = $("profile"); if (!node) return;
	const chosen = newProfileChoice().profileId;
	const selected = thread === undefined ? listing.profiles.find((item) => item.id === (chosen ?? listing.defaultId)) : state?.selection?.profile;
	const missing = thread === undefined && chosen !== undefined && selected === undefined;
	putText(node, t("profiles.selected", { name: selected?.name ?? t(missing ? "profiles.missing" : "profiles.defaultSettings") }));
	const judge = state?.selection?.overrides.classifier ?? selected?.classifier ?? (selected ? defaultClassifierOf(selected.provider) : undefined);
	const classifier = $("classifier"); if (classifier) { putText(classifier, t("profiles.classifier", { name: judge ?? t("profiles.providerDefault") })); set(classifier, "disabled", thread === undefined); }
	const status = $("profile-state");
	if (status) putText(status, state?.problem ? t(PROBLEMS[state.problem] ?? "profiles.problem.unavailable") : state?.pending ? t("profiles.pending") : "");
}
export async function refreshProfiles() {
	const answer = await (await api("profiles", {})).json();
	listing = { profiles: Array.isArray(answer.profiles) ? answer.profiles : [], defaultId: answer.defaultId ?? null, notices: answer.notices ?? [], writable: answer.writable !== false };
	drawStatus();
	if (!editing) drawList();
	return listing;
}
async function apply(data, id = thread) {
	if (id === undefined) return;
	const answer = await (await api("profile", { thread: id, ...data })).json();
	if (thread === id) { accept(answer.profile); drawStatus(); }
}
export async function profileOverride(id, override) { await apply({ override }, id); }
export async function chooseProfile() {
	const id = thread, epoch = generation;
	await refreshProfiles();
	if (epoch !== generation) return;
	openPicker(t("profiles.choose"), listing.profiles.map((profile) => ({
		label: `${profile.name} — ${profile.provider}`,
		current: profile.id === (id === undefined ? newProfileChoice().profileId ?? listing.defaultId : state?.selection.profile?.id),
		choose: async () => {
			if (epoch !== generation) return;
			if (id === undefined) { if (!chooseDraftProfile(profile.id)) return; drawStatus(); for (const listener of listeners) listener(profile); }
			else await apply({ profileId: profile.id }, id);
			if (epoch === generation) closePicker();
		},
	})), [t("profiles.snapshotNote")]);
	keepPicker(chooseProfile);
}
export async function chooseClassifier() {
	const id = thread, epoch = generation;
	if (id === undefined) return;
	const answer = await (await api("command", { thread: id, command: { type: "get_available_models" } })).json();
	if (epoch !== generation) return;
	const models = (answer.data?.models ?? []).filter((model) => typeof model.provider === "string" && typeof model.id === "string");
	openPicker(t("profiles.chooseClassifier"), models.map((model) => ({ label: `${model.provider}/${model.id}`, current: state?.selection.overrides.classifier === `${model.provider}/${model.id}`, choose: async () => { await apply({ override: { classifier: `${model.provider}/${model.id}` } }, id); if (epoch === generation) closePicker(); } })), [t("profiles.classifierNote")]);
	const reference = make("input", { type: "text", "aria-label": t("profiles.customJudge"), maxlength: "385", autocomplete: "off" });
	reference.value = state?.selection.overrides.classifier ?? "";
	$("picker").append(reference, button(t("profiles.useJudge"), async () => { await apply({ override: { classifier: reference.value.trim() } }, id); if (epoch === generation) closePicker(); }));
	keepPicker(chooseClassifier);
}
function drawList() {
	const slot = $("provider-profiles"); if (!slot) return;
	const rows = listing.profiles.map((profile) => {
		const row = make("div", { class: "profile-row" });
		row.append(make("strong", {}, profile.name), make("span", {}, ` ${profile.provider} `), button(t("profiles.edit"), () => edit(profile)), button(t("profiles.remove"), async () => {
			// A second explicit click confirms deletion and says that session copies are kept.
			row.replaceChildren(make("p", {}, t("profiles.removeConfirm", { name: profile.name })), button(t("profiles.remove"), async () => { await api("profiles/remove", { expected: profile }); await refreshProfiles(); }), button(t("dialogs.cancel"), drawList));
		}), button(t(profile.id === listing.defaultId ? "profiles.isDefault" : "profiles.makeDefault"), async () => { await api("profiles/default", { id: profile.id, expectedDefault: listing.defaultId }); await refreshProfiles(); }));
		return row;
	});
	slot.replaceChildren(make("h3", {}, t("profiles.title")), make("p", { class: "note" }, t("profiles.snapshotNote")), ...rows, button(t("profiles.add"), () => edit()));
	if (offered) {
		const choice = offered;
		slot.append(button(t("profiles.fromProvider", { provider: choice.provider, model: choice.model ?? t("profiles.providerOnly") }), () => {
			if (offered !== choice || editing) return;
			offered = undefined;
			edit(undefined, { name: choice.provider.slice(0, 80), ...choice });
		}));
	}
	if (listing.notices?.length) slot.append(make("div", { role: "status" }, t("profiles.readWarning")));
	if (state?.selection.profile) slot.append(button(t("profiles.saveSession"), () => {
		const snapshot = state.selection.profile;
		const current = listing.profiles.find((profile) => profile.id === snapshot.id);
		const model = state.effective.model ?? ""; const slash = model.indexOf("/");
		edit(current, { ...snapshot, provider: slash < 0 ? snapshot.provider : model.slice(0, slash), model: slash < 0 ? snapshot.model : model.slice(slash + 1), thinking: state.effective.thinking, classifier: state.selection.overrides.classifier ?? snapshot.classifier });
	}));
}
function edit(expected, initial = expected) {
	const slot = $("provider-profiles"); if (!slot) return;
	const inputs = {};
	const form = make("div", { class: "profile-editor" });
	const labels = {};
	for (const key of ["name", "provider", "model", "thinking", "classifier"]) {
		const input = key === "thinking" ? make("select") : make("input", { type: "text", maxlength: key === "name" ? "80" : "385", autocomplete: "off" });
		if (key === "thinking") for (const level of ["", "off", "minimal", "low", "medium", "high", "xhigh", "max"]) input.append(make("option", { value: level }, level || t("profiles.inherit")));
		input.value = initial?.[key] ?? ""; inputs[key] = input;
		const label = make("label"); labels[key] = make("span", {}, t(FIELD_LABELS[key])); label.append(labels[key], input); form.append(label);
	}
	const judge = make("p", { class: "note" });
	const drawJudge = () => putText(judge, t("profiles.classifierPreview", { model: inputs.classifier.value.trim() || defaultClassifierOf(inputs.provider.value.trim()) || t("profiles.globalClassifier") }));
	inputs.provider.oninput = drawJudge; inputs.classifier.oninput = drawJudge;
	drawJudge(); form.append(judge);
	const save = button(t("profiles.save"), async () => {
		const fields = fieldsOf(Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value.trim() || null])));
		await api("profiles/save", { fields, ...(expected ? { expected } : {}) });
		editing = undefined; await refreshProfiles();
	});
	const cancel = button(t("dialogs.cancel"), () => { editing = undefined; drawList(); });
	form.append(save, cancel); slot.replaceChildren(form);
	editing = () => { for (const [key, label] of Object.entries(labels)) putText(label, t(FIELD_LABELS[key])); putText(save, t("profiles.save")); putText(cancel, t("dialogs.cancel")); drawJudge(); };
	inputs.name.focus();
}
onLanguage(() => { drawStatus(); if (editing) editing(); else drawList(); });
