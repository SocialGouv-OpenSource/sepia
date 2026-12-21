import { putText } from "/text.js";
import { defaultClassifierOf } from "../../extensions/shared/classifier-defaults.ts";
// Profile defaults are copied into a session. Editing this list never edits an existing session.
import { api } from "/api.js";
import { action } from "/controls.js";
import { $, make } from "/dom.js";
import { canChooseDraft, chooseDraftOverride, chooseDraftProfile, isNewDraft, newProfileChoice } from "/draft-profile.js";
import { onLanguage, t } from "/i18n.js";
import { LEVELS, openPicker, closePicker, keepPicker, profileSettings } from "/settings.js";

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
	const { profileId: chosen, override } = newProfileChoice();
	const selected = thread === undefined ? listing.profiles.find((item) => item.id === (chosen === undefined ? listing.defaultId : chosen)) : state?.selection?.profile;
	const missing = thread === undefined && typeof chosen === "string" && selected === undefined;
	const fallback = chosen === null || state?.selection?.profile === null ? t("profiles.noProfile") : t(missing ? "profiles.missing" : "profiles.defaultSettings");
	putText(node, t("profiles.selected", { name: selected?.name ?? fallback }));
	if (thread === undefined && isNewDraft()) profileSettings({
		draft: true, provider: selected?.provider,
		model: override?.model ?? (selected?.model ? `${selected.provider}/${selected.model}` : null),
		thinking: override?.thinking ?? selected?.thinking,
	});
	const overrides = thread === undefined ? override : state?.selection?.overrides;
	const judge = overrides?.classifier ?? selected?.classifier ?? (selected ? defaultClassifierOf(selected.provider) : undefined);
	const classifier = $("classifier"); if (classifier) putText(classifier, t("profiles.classifier", { name: judge ?? t("profiles.providerDefault") }));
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
function draftChanged(profile) {
	drawStatus();
	for (const listener of listeners) listener(profile);
}
export async function chooseProfile() {
	const id = thread, epoch = ++generation;
	await refreshProfiles();
	if (epoch !== generation || (id === undefined && !canChooseDraft())) return;
	const { profileId = listing.defaultId } = newProfileChoice();
	const choices = listing.profiles.map((profile) => ({
		label: `${profile.name} — ${profile.provider}`,
		current: profile.id === (id === undefined ? profileId : state?.selection.profile?.id),
		choose: async () => {
			if (epoch !== generation) return;
			if (id === undefined) { if (!chooseDraftProfile(profile.id)) return; draftChanged(profile); }
			else await apply({ profileId: profile.id }, id);
			if (epoch === generation) closePicker();
		},
	}));
	if (id === undefined) choices.unshift({
		label: t("profiles.noProfile"), current: profileId === null,
		choose: () => { if (epoch === generation && chooseDraftProfile(null)) { draftChanged(); closePicker(); } },
	});
	openPicker(t("profiles.choose"), choices, [t(id === undefined ? "profiles.draftProfileNote" : "profiles.snapshotNote")]);
	keepPicker(chooseProfile);
}

/** Before the first message there is no worker. Offer local references only, leaving
 * availability checks to session creation. A provider may use slashes in model ids. */
const validReference = (value) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\/[^\s\u0000-\u001f\u007f-\u009f][^\u0000-\u001f\u007f-\u009f]{0,255}$/.test(value) && value === value.trim();
async function localReferences() {
	const providers = await (await api("providers")).json();
	const models = new Set();
	const add = (value) => { if (typeof value === "string" && validReference(value)) models.add(value); };
	for (const profile of listing.profiles) {
		if (profile.model) add(`${profile.provider}/${profile.model}`);
		add(profile.classifier);
	}
	for (const provider of providers.custom ?? []) {
		for (const model of provider.models ?? []) add(`${provider.id}/${model.id}`);
	}
	const stored = new Set((providers.builtin ?? []).filter(item => item.stored && !item.custom).map(item => item.id));
	if (stored.size) {
		const catalog = await (await api("providers/catalog")).json();
		for (const provider of catalog.providers ?? []) {
			if (stored.has(provider.id)) for (const model of provider.models ?? []) add(`${provider.id}/${model.id}`);
		}
	}
	return [...models];
}
export async function chooseDraftSetting(field) {
	if (!canChooseDraft()) return;
	const epoch = ++generation;
	const current = newProfileChoice().override?.[field];
	const choose = (value) => {
		if (epoch !== generation || !canChooseDraft()) return;
		if (field !== "thinking" && value !== undefined && !validReference(value)) throw new Error(t("profiles.invalidReference"));
		if (chooseDraftOverride(field, value)) { draftChanged(); closePicker(); }
	};
	const models = field === "thinking" ? [] : await localReferences();
	if (epoch !== generation || !canChooseDraft()) return;
	// Translate this picker in place, keeping the query that filters even the hidden models.
	let previous;
	function render() {
		const choices = [{ label: t("profiles.inherit"), current: current === undefined, choose: () => choose() }];
		if (field === "thinking") {
			for (const [value, label] of Object.entries(LEVELS)) choices.push({ label, current: value === current, choose: () => choose(value) });
			openPicker(t("settings.levelTitle"), choices, [t("profiles.draftLevelNote")]);
		} else {
			const judge = field === "classifier";
			const label = t(judge ? "profiles.customJudge" : "profiles.customModel");
			const input = make("input", { type: "text", "aria-label": label, placeholder: label, maxlength: "385", autocomplete: "off" });
			input.value = previous?.value ?? current ?? "";
			previous = input;
			const apply = button(t(judge ? "profiles.useJudge" : "profiles.useModel"), () => choose(input.value.trim()));
			const notes = [t("profiles.draftModelNote")];
			if (judge) notes.push(t("profiles.classifierNote"));
			const limit = 128, hidden = make("span", { class: "note" });
			const draw = openPicker(t(judge ? "profiles.chooseClassifier" : "settings.chooseModel"), [], notes, [input, apply, hidden]);
			input.oninput = () => {
				const query = input.value.toLowerCase().trim();
				const matches = models.filter(model => model.toLowerCase().includes(query));
				putText(hidden, matches.length > limit ? t("settings.modelsHidden", { count: matches.length - limit }) : "");
				draw([...choices, ...matches.slice(0, limit).map(model => ({ label: model, current: model === current, choose: () => choose(model) }))]);
			};
			input.oninput();
		}
		keepPicker(render);
	}
	render();
}
export async function chooseClassifier() {
	const id = thread, epoch = generation;
	if (id === undefined) return chooseDraftSetting("classifier");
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
	const owner = thread;
	if (state?.effective.model) slot.append(button(t("profiles.saveSession"), () => {
		if (thread !== owner || !state?.effective.model) return;
		const { selection, effective } = state;
		const current = listing.profiles.find(profile => profile.id === selection.profile?.id);
		const slash = effective.model.indexOf("/");
		edit(current, {
			name: selection.profile?.name ?? "",
			provider: effective.model.slice(0, slash), model: effective.model.slice(slash + 1),
			thinking: effective.thinking, classifier: selection.overrides.classifier ?? selection.profile?.classifier,
		});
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
