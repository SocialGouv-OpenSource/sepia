// A proposal never changes the saved GUI on arrival. The comparison strip is
// outside every customizable slot and stays available while trying a design.
import { api } from "/api.js";
import { action, button, error } from "/controls.js";
import { $, make, set, studioTokens, studioPanelOrder } from "/dom.js";
import { onLanguageChange, t } from "/i18n.js";
import { appendStudioDraft, studioEnter } from "/composer.js";
import { openPanel, closeSheet } from "/atelier.js";
import { defaultDetails } from "/fold.js";
import { closeSettings, openStudioSettings } from "/settings-modal.js";
import { connectStudio, targetWidget, studioChanged } from "/studio-panel.js";
import { observeStudio, studioFacts } from "/studio-data.js";
import { studioColors } from "/studio-colors.js";
import { renderWidgets, updateWidgets, showConversation } from "/studio-widgets.js";
import { blankDesign, checkedDesign, layoutChoices, panels, slots } from "../../extensions/shared/studio-design.ts";

const request = async data => (await api("studio", data)).json();
let current, thread, proposal, preview, harnessDetails = false, creator = false, busy = false;
let placements = new Map();
let lastLayout, notice, pendingSaves = Promise.resolve(), refreshAfter, lastRevision = 0;
const shown = () => preview?.design ?? current?.design ?? blankDesign();
const panelID = key => key === "budget" ? "budget-panel" : "p-" + key;
const widgetIn = (design, id) => design.widgets.find(w => w.id === id);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function studioDetails(preferred) {
	harnessDetails = preferred;
	const tools = shown().layout.tools;
	defaultDetails(!tools || tools === "default" ? preferred : tools === "expanded");
}
function layoutOf(layout) {
	const classes = Object.keys(layoutChoices).filter(k => layout[k]).map(k => "ui-" + k + "-" + layout[k]);
	if (layout.radius !== undefined) classes.push("ui-radius");
	if (layout.fontSize !== undefined) classes.push("ui-fontSize");
	set($("studio-layout"), "class", classes.join(" "));
	studioTokens(layout, studioColors(layout));
	if (layout.workshop !== lastLayout?.workshop) set($("rail-toggle"), "aria-pressed", String(!layout.workshop || layout.workshop === "open"));
	if (!same(layout.panels, lastLayout?.panels)) {
		for (const panel of panels) studioPanelOrder(panelID(panel), (layout.panels ?? panels).indexOf(panel));
	}
	set($("message"), "placeholder", layout.placeholder ?? t("html.messagePlaceholder"));
	if (layout.enter !== lastLayout?.enter) studioEnter(layout.enter);
	if (layout.tools !== lastLayout?.tools) studioDetails(harnessDetails);
	lastLayout = layout;
}
function focus() {
	showConversation();
	closeSettings();
	closeSheet();
	$("message").focus();
}
function insert(text, position, suffix) {
	if (!appendStudioDraft(text, position, suffix)) throw new Error(t("studio.cannotInsert"));
	creator = false;
	banner();
	focus();
}
function ask(slot, w) {
	const text = w ? t("studio.editPrompt", { id: w.id, title: w.title }) :
		slot ? t("studio.slotPrompt", { area: t("studio.slot." + slot), slot }) : t("studio.prompt");
	insert(text);
}
function edit(id) {
	targetWidget(id);
	openStudioSettings();
}
function render(openView) {
	const design = shown();
	layoutOf(design.layout);
	const values = preview ? preview.values : current?.values ?? {};
	const origin = preview;
	renderWidgets(design, values, {
		openView, insert, focus, edit, closeSheet,
		panel: key => {
			if ($("sheet").getAttribute("aria-pressed") !== "true" && $("atelier").getBoundingClientRect?.().width === 0) set($("sheet"), "aria-pressed", "true");
			openPanel(panelID(key));
		},
		store(key, value) {
			if (origin !== preview) return;
			if (origin) origin.values[key] = value;
			else saveValue(key, value);
		},
	});
	banner();
}
function saveValue(key, value) {
	if (!current) return;
	const state = current, before = state.values[key] ?? null;
	if (same(before, value)) return;
	state.values[key] = value;
	pendingSaves = pendingSaves.then(async () => {
		try {
			await request({ action: "value", revision: state.revision, key, before, value });
		} catch (cause) {
			// Leave the local edit on screen so it can be copied before a reload.
			notice = "studio.valueFailed";
			banner();
			error(cause);
		}
	});
}
function accept(state) {
	if (!state?.design || !Number.isSafeInteger(state.revision) || state.revision < lastRevision) return;
	checkedDesign(state.design);
	current = state;
	lastRevision = state.revision;
	if (proposal && proposal.revision !== state.revision) placements.clear();
	preview = undefined;
	render();
	studioChanged();
}
async function refresh(revision) {
	if (revision !== undefined && revision <= lastRevision) return;
	if (busy) { refreshAfter = revision; return; }
	await pendingSaves;
	const state = await request({ action: "read" });
	if (!busy && (revision === undefined || state.revision > lastRevision)) accept(state);
}
async function change(actionName, data = {}) {
	if (!current || busy) return;
	busy = true;
	const revision = current.revision;
	try {
		await pendingSaves;
		const state = await request({ action: actionName, revision, ...data });
		if (actionName === "apply" && data.thread === thread && proposal?.sequence === data.sequence) proposal = undefined;
		notice = actionName === "save" || actionName === "apply" ? "studio.applied" : undefined;
		accept(state);
	} catch (cause) {
		notice = cause.code === "studio" + ".conflict" ? "said.studio.conflict" : "said.studio.unavailable";
		banner();
		throw cause;
	} finally {
		busy = false;
		if (refreshAfter !== undefined) {
			const next = refreshAfter;
			refreshAfter = undefined;
			void refresh(next).catch(error);
		}
	}
}
function select(id, next) {
	if (next) checkedDesign(next.design);
	const moved = thread !== id;
	if (moved) {
		showConversation();
		thread = id;
		creator = false;
		studioFacts({ title: undefined, folder: undefined });
	}
	if (!moved && proposal?.sequence === next?.sequence) return;
	if (moved || next || (proposal && proposal.sequence === preview?.sequence)) {
		const restore = !!preview;
		preview = undefined;
		if (restore) render();
	}
	placements.clear();
	proposal = next;
	if (proposal) {
		notice = undefined;
		creator = false;
		if (!current || proposal.revision > lastRevision) void refresh(proposal.revision).catch(error);
	}
	banner();
}
function tryDesign(design, sequence) {
	checkedDesign(design);
	if (!current) throw new Error(t("said.studio.unavailable"));
	const changedView = design.widgets.find(w => (w.slot === "view" || w.slot === "page") && !same(w, widgetIn(current.design, w.id)));
	preview = { design, sequence, values: {} };
	creator = false;
	notice = undefined;
	closeSettings();
	closeSheet();
	render(changedView?.id);
}
function compare() {
	preview = undefined;
	render();
}
async function discard() {
	const target = proposal;
	if (target?.sequence && (!preview || preview.sequence === target.sequence)) {
		await request({ action: "discard", thread, sequence: target.sequence });
		if (target === proposal) proposal = undefined;
	}
	compare();
}
function describe(design) {
	const base = current?.design ?? blankDesign();
	const names = [];
	const keys = new Set([...Object.keys(base.layout), ...Object.keys(design.layout)]);
	for (const k of keys) if (!same(base.layout[k], design.layout[k])) names.push(t("studio.key." + k));
	for (const w of design.widgets) if (!same(w, widgetIn(base, w.id))) names.push(w.title + " · " + t("studio.slot." + w.slot));
	for (const w of base.widgets) if (!widgetIn(design, w.id)) names.push("− " + w.title);
	return names.join("  /  ") || t("studio.same");
}
function placedDesign() {
	return { ...proposal.design, widgets: proposal.design.widgets.map(w => placements.has(w.id) ? { ...w, slot: placements.get(w.id) } : w) };
}

/** A decision card at the end of the answer, and a compact recovery strip
 * above the transcript even when the user scrolled away from that answer. */
function offer() {
	const area = $("studio-offer");
	const visible = !!proposal && !!current && !preview && proposal.revision === current.revision;
	set(area, "hidden", !visible);
	area.replaceChildren();
	if (!visible) return;
	const heading = make("h3", {}, t("studio.proposed"));
	area.append(heading, make("p", { class: "note" }, t("studio.offerHint")));
	for (const w of proposal.design.widgets) {
		if (same(w, widgetIn(current.design, w.id))) continue;
		const row = make("label", { class: "studio-location" }, w.title);
		const pick = make("select", { "aria-label": t("studio.locationOf", { title: w.title }) });
		for (const slot of slots) pick.append(make("option", { value: slot }, t("studio.slot." + slot)));
		pick.value = placements.get(w.id) ?? w.slot;
		pick.onchange = () => {
			placements.set(w.id, pick.value);
			try { checkedDesign(placedDesign()); }
			catch {
				placements.delete(w.id);
				pick.value = w.slot;
				error(new Error(t("studio.usedView")));
			}
		};
		row.append(pick);
		area.append(row);
	}
	const prepare = button(t("studio.preview"), () => tryDesign(placedDesign(), proposal.sequence));
	set(prepare, "class", "primary");
	area.append(prepare, button(t("studio.refine"), () => insert(t("studio.refinePrompt"))));
}
function banner() {
	offer();
	const bar = $("studio-bar");
	const items = [];
	if (creator) {
		items.push(make("strong", {}, t("studio.createWhere")));
		for (const slot of ["composer", "actions", "workshop", "sidebar", "view", "page"]) items.push(button(t("studio.slot." + slot), () => ask(slot)));
		items.push(button(t("studio.whole"), () => ask()), button(t("studio.title"), () => { creator = false; banner(); edit(); }),
			button(t("studio.close"), () => { creator = false; banner(); }));
	} else if (!preview && proposal && current && proposal.revision !== current.revision) {
		items.push(make("strong", {}, t("studio.stale")), button(t("studio.refine"), () => insert(t("studio.rebasePrompt"))),
			button(t("studio.dismiss"), discard));
	} else if (preview || proposal) {
		const next = preview ?? proposal;
		const summary = make("div", { class: "studio-summary" });
		summary.append(make("strong", {}, t(preview ? "studio.previewing" : "studio.proposed")), make("span", {}, describe(next.design)));
		items.push(summary);
		const primary = preview ? button(t("studio.apply"), () => {
			if (next !== preview) return;
			return next.sequence ? change("apply", { design: next.design, sequence: next.sequence, thread }) : change("save", { design: next.design });
		}) : button(t("studio.preview"), () => { if (next === proposal) tryDesign(placedDesign(), next.sequence); });
		set(primary, "class", "primary");
		set(primary, "disabled", !current || same(next.design, current.design));
		items.push(primary);
		if (preview?.sequence) items.push(button(t("studio.compare"), compare));
		if (next.sequence) items.push(button(t("studio.refine"), () => insert(t("studio.refinePrompt"))));
		items.push(button(t("studio.inspect"), () => edit(":review")), button(t("studio.dismiss"), discard));
	} else if (notice) {
		items.push(make("strong", {}, t(notice)));
		if (notice === "studio.applied" && current?.undo) items.push(button(t("studio.undo"), () => change("undo")));
		if (notice !== "studio.applied") items.push(button(t("studio.reload"), async () => { notice = undefined; await refresh(); }));
		items.push(button(t("studio.close"), () => { notice = undefined; banner(); }));
	}
	bar.replaceChildren(...items);
	set(bar, "hidden", !items.length);
}
export function wireStudio() {
	observeStudio({ select, refresh: revision => { void refresh(revision).catch(error); }, update: updateWidgets });
	connectStudio({
		state: () => current, draft: () => preview?.design ?? (proposal && proposal.revision === current?.revision ? placedDesign() : current?.design),
		refresh, change, ask, insert, preview: design => tryDesign(design, proposal?.revision === current?.revision ? proposal?.sequence : undefined),
		load: async name => tryDesign((await request({ action: "load", name })).preview),
	});
	$("studio-home").onclick = action(() => edit());
	$("studio-compose").onclick = action(() => { creator = !creator; banner(); });
	$("studio-add").onclick = action(() => ask("workshop"));
}
export async function beginStudio() { await refresh(); }
onLanguageChange(() => { if (current) render(); else banner(); });
