// A proposal never changes the saved GUI on arrival. The comparison strip is
// outside every customizable slot and stays available while trying a design.
import { api } from "/api.js";
import { action, button, error } from "/controls.js";
import { $, make, set, studioPalette, studioTokens, studioPanelOrder, onVisibility, onScreen } from "/dom.js";
import { language, onLanguageChange, t } from "/i18n.js";
import { appendStudioDraft, clearStudioSelection, detachDesign, studioEnter, studioSelection } from "/composer.js";
import { closeSessionMenu } from "/settings.js";
import { openPanel, closeSheet } from "/atelier.js";
import { defaultDetails } from "/fold.js";
import { closeSettings, openSettingsTab, reviewHarness } from "/settings-modal.js";
import { connectStudio, targetWidget, studioChanged } from "/studio-panel.js";
import { creationPlan, observeStudio, forgetStudioFacts, localFields, localInputs } from "/studio-data.js";
import { guidedRequest, listenForBlock, targetPicker } from "/studio-targets.js";
import { studioColors } from "/studio-colors.js";
import { renderWidgets, updateWidgets, showConversation, pluginHealth, widgetRuntime } from "/studio-widgets.js";
import { previewPlugins, testCard, decisionCard, suggestionCard } from "/studio-plugins.js";
import { revealEditor } from "/studio-deck.js";
import { sizeControls } from "/studio-sizing.js";
import { arrangeWidgets, independentWidgets } from "/studio-arrange.js";
import { blankDesign, checkedDesign, installPlugin, compose, compareVersions, deckKeys, composerChain, displayedDesign, widgetSwitches, samePlugin, layoutChoices, panels, slots } from "../../extensions/shared/studio-design.ts";

const request = async data => (await api("studio", data)).json();
let current, thread, proposal, execution, preview, comparing, harnessDetails = false, creator = false, busy = false;
const waiting = new Map(), trials = new Map(), pickers = new Map();
let selected = 0, placements = new Map();
let saveTimer, failedSave = false, editNumber = 0;
let lastLayout, disposeSize, notice, pendingSaves = Promise.resolve(), refreshAfter, lastRevision = 0;
const shown = () => preview?.design ?? current?.design ?? blankDesign();
const panelID = key => key === "budget" ? "budget-panel" : "p-" + key;
const widgetIn = (design, id) => design.widgets.find(w => w.id === id);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function studioDetails(preferred) {
	harnessDetails = preferred;
	const tools = shown().layout.tools;
	defaultDetails(!tools || tools === "default" ? preferred : tools === "expanded");
}
// Only known native regions get independent colours. No proposal can
// choose selectors or recolour another region through an element id.
const surfaces = {
	sessions: ["fils"], workshop: ["atelier"], conversation: ["scroll", "studio-view"],
	composer: ["composer", "studio-composer", "studio-actions", "studio-deck", "studio-switch"], header: ["topbar", "chips", "studio-header", "studio-tabs"],
};
function layoutOf(layout) {
	const classes = Object.keys(layoutChoices).filter(k => layout[k]).map(k => "ui-" + k + "-" + layout[k]);
	if (layout.radius !== undefined) classes.push("ui-radius");
	if (layout.fontSize !== undefined) classes.push("ui-fontSize");
	if (layout.codeSize !== undefined) classes.push("ui-codeSize");
	set($("studio-layout"), "class", classes.join(" "));
	studioTokens(layout, studioColors(layout));
	for (const [name, ids] of Object.entries(surfaces)) {
		if (!lastLayout?.regions?.[name] && !layout.regions?.[name]) continue;
		const colors = layout.regions?.[name] ? studioColors(layout, layout.regions[name]) : {};
		for (const id of ids) studioPalette($(id), colors);
	}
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
	revealEditor();
	showConversation();
	closeSettings();
	closeSheet();
	$("message").focus();
}
function insert(text, position, suffix, design) {
	if (!appendStudioDraft(text, position, suffix, design)) throw new Error(t("studio.cannotInsert"));
	creator = false;
	banner();
	focus();
}
function prepared(design) {
	if (!design || !current) return;
	const base = proposal?.revision === current.revision ? proposal.design : current.design;
	// Even the default alternative must drop its siblings when refined.
	if (same(base, design) && !(proposal?.alternatives && proposal.revision === current.revision)) return;
	return { revision: current.revision, sequence: proposal?.sequence ?? 0, design: checkedDesign(design) };
}
function refine() {
	const design = preview?.design ?? comparing?.design ?? placedDesign();
	insert(t("studio.refinePrompt"), undefined, undefined, prepared(design));
}
function ask(slot, w, design, block, mode) {
	if (mode === "preferences") {
		return insert(t("studio.configPrompt", { id: block.id, version: block.version }), undefined, undefined, prepared(design));
	}
	if (mode === "sample") {
		const text = t("studio.adaptExamplePrompt", { id: block.id, version: block.version, language: language() });
		return insert(text, undefined, undefined, prepared(design));
	}
	if (mode === "pluginDeck") {
		return insert(t("studio.pluginDeckPrompt", { id: block.plugin.id }), undefined, undefined, prepared(design));
	}
	if (mode === "plugin") {
		const text = block?.reason ? t("studio.pluginRepairPrompt", { reason: block.reason }) :
			block?.plugin ? t("studio.pluginUpdatePrompt", { id: block.plugin.id, version: block.plugin.version }) : t("studio.pluginPrompt");
		return insert(text + (block?.manifest ? "\n\n" + block.manifest : ""), undefined, undefined, prepared(design));
	}
	const text = mode === "deck" ? t("studio.deckPrompt") : mode === "selection" ? t("studio.createTransformPrompt") :
		mode === "component" ? t("studio.createCodePrompt", { area: t("studio.slot." + slot), slot }) :
		block?.diagnostic ? t("studio.repairPrompt", { id: w.id, path: JSON.stringify(block.path), diagnostic: block.diagnostic }) :
		block ? t("studio.editBlockPrompt", { id: w.id, kind: t("studio.kind." + block.kind), path: JSON.stringify(block.path) }) :
		w ? t("studio.editPrompt", { id: w.id, title: w.title }) :
		slot ? t("studio.slotPrompt", { area: t("studio.slot." + slot), slot }) : t("studio.prompt");
	const code = block?.script ? "\n\n" + t("studio.jsPrompt") + "\n" + JSON.stringify({ script: block.script }, null, 2) : "";
	insert(text + code, undefined, undefined, prepared(design));
}
function create(slot, mode) {
	closeSessionMenu();
	const pending = proposal && proposal.revision === current?.revision ? placedDesign() : undefined;
	ask(slot, undefined, preview?.design ?? comparing?.design ?? pending, undefined, mode);
}
function targetChange(target) {
	if (!current) throw new Error(t("said.studio.unavailable"));
	const pending = proposal?.revision === current.revision ? placedDesign() : undefined;
	const design = preview?.design ?? comparing?.design ?? pending ?? current.design;
	if (target.region) {
		const text = t("studio.targetPrompt", { name: t("studio.region." + target.region), region: target.region });
		return insert(text, undefined, undefined, prepared(design));
	}
	const w = widgetIn(design, target.id);
	// A block displayed behind another proposal may no longer correspond
	// to its path. Compare the widget itself before staging a request.
	if (!w || !same(w, widgetIn(shown(), target.id))) throw new Error(t("studio.pickConflict"));
	ask(w.slot, w, design, target);
}
function edit(id) {
	targetWidget(id);
	openSettingsTab("studio");
}
const destinations = new Map([
	["model", "model"], ["level", "level"], ["profile", "profile"], ["workspaces", "task-workspaces"],
	["details", "details"], ["workshop", "rail-toggle"], ["latest", "backto"], ["question", "goto-question"],
]);
function closeRequest() {
	const area = $("studio-access");
	area.replaceChildren();
	set(area, "hidden", true);
}
function requestNative(key, authorized, valid) {
	const id = destinations.get(key);
	if (!id || !valid()) return;
	const run = () => {
		if (!valid()) return;
		closeRequest();
		const command = $(id);
		if (!command?.onclick || command.disabled || command.hidden) throw new Error(t("studio.nativeDenied"));
		// In the narrow layout the workshop shares a sheet with sessions.
		if (key === "workshop" && command.getBoundingClientRect?.().width === 0) {
			if ($("sheet").getAttribute("aria-pressed") === "true") return closeSheet();
			set(command, "aria-pressed", "true");
			set($("sheet"), "aria-pressed", "true");
			$("atelier").scrollIntoView?.({ block: "start" });
			return;
		}
		// A full page can hide both the conversation and the picker dock.
		// Switch only after consent, leaving the page intact on refusal.
		closeSheet();
		if (key !== "workshop" && key !== "question") showConversation();
		// Only existing picker/navigation gestures, never permission, send or task mutations.
		command.onclick();
	};
	if (authorized) return run();
	const area = $("studio-access");
	const confirm = button(t("studio.nativeAllow"), () => { if (confirm.isConnected) run(); });
	set(area, "aria-label", t("studio.native." + key));
	area.replaceChildren(make("strong", {}, t("studio.native." + key)), make("span", {}, t("studio.nativeRequest")),
		confirm, button(t("studio.nativeCancel"), closeRequest));
	set(area, "hidden", false);
	confirm.focus();
}
function render(openView) {
	clearStudioSelection();
	closeRequest();
	const full = shown();
	const testingDeck = full.plugins?.some(p => p.composer && preview?.grants?.has(p.id));
	const grants = preview ? [
		...(current.grants ?? []).filter(id => samePlugin(current.design, full, id) &&
			!(testingDeck && full.plugins?.some(p => p.id === id && p.composer))),
		...(preview.grants ?? []),
	] : current?.grants ?? [];
	const switches = preview ? widgetSwitches(current.design, full, current.switches) : current?.switches;
	const modes = testingDeck ? undefined : current?.composerModes;
	const design = displayedDesign(full, grants, switches, modes);
	layoutOf(design.layout);
	const local = preview ? undefined : localInputs(current?.values ?? {});
	const values = preview ? preview.values : local.values;
	const origin = preview, owner = current;
	const valid = () => origin === preview && current === owner && full === shown();
	renderWidgets(design, values, {
		chain: composerChain(full, grants, modes),
		navOwner: full, openView, targetChange, preview: !!origin, selection: studioSelection, clearSelection: clearStudioSelection, insert, focus, edit, create, closeSheet, settings: openSettingsTab,
		native(key, widget) {
			const selected = thread;
			const plugin = full.plugins?.find(p => p.widgets.includes(widget));
			requestNative(key, !!plugin && grants.includes(plugin.id), () => thread === selected && valid());
		},
		place(widget, slot, frame) {
			if (!valid() || busy) return;
			let next;
			try { next = compose(full, { widgets: [{ id: widget.id, slot, frame }] }); }
			catch (cause) { return error(cause?.field ? t("studio.badField", { field: cause.field }) : t("said.studio.invalid")); }
			if (origin) {
				origin.design = next;
				render();
			} else return change("save", { design: next }).catch(error);
		},
		panel: key => {
			if ($("sheet").getAttribute("aria-pressed") !== "true" && $("atelier").getBoundingClientRect?.().width === 0) set($("sheet"), "aria-pressed", "true");
			openPanel(panelID(key));
		},
		store(key, value, defer) {
			if (origin !== preview || current !== owner) return;
			if (origin) origin.values[key] = value;
			else if (!local.keep(key, value)) saveValue(key, value, defer);
		},
	});
	banner();
}
// Keep a local edit immediately, batch keystrokes, and commit on change, a
// short pause or hiding the page. A conflict leaves the local text on screen.
function flushValues() {
	clearTimeout(saveTimer);
	for (const [key, { state, before }] of waiting) {
		const value = state.values[key];
		if (same(value, before)) continue;
		pendingSaves = pendingSaves.then(async () => {
			try {
				await request({ action: "value", revision: state.revision, key, before, value });
			} catch (cause) {
				if (current !== state) return;
				failedSave = true;
				notice = "studio.valueFailed";
				banner();
				error(cause);
			}
		});
	}
	waiting.clear();
	return pendingSaves;
}
function saveValue(key, value, defer) {
	if (!current) return;
	const before = current.values[key] ?? null;
	if (!same(before, value)) {
		editNumber++;
		if (!waiting.has(key)) waiting.set(key, { state: current, before });
		current.values[key] = value;
	}
	if (!defer) { flushValues(); return; }
	clearTimeout(saveTimer);
	saveTimer = setTimeout(flushValues, 350);
	saveTimer?.unref?.();
}
function accept(state) {
	if (!state?.design || !Number.isSafeInteger(state.revision) || state.revision < lastRevision) return;
	checkedDesign(state.design);
	failedSave = false;
	current = state;
	localFields(state.design, state.grants, state.switches, state.composerModes);
	lastRevision = state.revision;
	if (proposal && proposal.revision !== state.revision) resetVariants();
	preview = comparing = undefined;
	render();
	studioChanged();
}
async function refresh(revision) {
	if (revision !== undefined && revision <= lastRevision) return;
	if (busy) { refreshAfter = revision; return; }
	await flushValues();
	if (revision !== undefined && failedSave) return;
	const at = editNumber;
	const state = await request({ action: "read" });
	if (at !== editNumber) {
		// Editing during a refresh wins. If the design really changed, let the
		// operator decide when to discard that local text.
		if (state.revision > lastRevision) { notice = "studio.valueFailed"; failedSave = true; banner(); }
		return;
	}
	if (!busy && (revision === undefined || state.revision > lastRevision)) {
		// A receipt belongs to exactly one revision. Never offer to undo
		// another window's newer change under the old confirmation.
		if (state.revision > lastRevision) notice = undefined;
		accept(state);
	}
}
async function change(actionName, data = {}) {
	if (!current || busy) return;
	busy = true;
	const revision = current.revision, originalThread = thread;
	const management = actionName === "plugin_decision" ? testOffer : undefined;
	try {
		await flushValues();
		if (failedSave) { notice = "studio.valueFailed"; banner(); return; }
		const at = editNumber;
		if (actionName === "plugin_decision" && (thread !== originalThread || testOffer?.sequence !== data.sequence)) return;
		const state = await request({ action: actionName, revision, ...data });
		if (at !== editNumber) {
			failedSave = true;
			notice = "studio.valueFailed";
			banner();
			return;
		}
		if (thread === originalThread && (actionName === "apply" || actionName === "save")) detachDesign();
		if (actionName === "apply" && data.thread === thread && proposal?.sequence === data.sequence) {
			proposal = undefined;
			resetVariants();
		}
		notice = management?.operation === "configure" ? "studio.prefSaved" :
			actionName === "save" || actionName === "apply" || management?.operation === "install" || management?.operation === "remove" ? "studio.applied" :
			actionName === "undo" ? "studio.undone" : actionName === "redo" ? "studio.restored" : undefined;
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
let testOffer, updateDecision;
function offerTest(item) {
	const area = $("studio-test");
	const owner = thread;
	area.replaceChildren();
	testOffer = item;
	updateDecision = undefined;
	set(area, "hidden", !item);
	if (!item) return;
	if (item.operation) {
		const { sequence, revision } = item;
		const mine = () => testOffer === item && owner === thread;
		const exact = () => item.operation === "install" ? proposal?.sequence === item.proposal &&
			(!preview && !comparing || same((preview ?? comparing).design, proposal.design)) : !preview && !comparing;
		const control = decisionCard(item, {
			state: () => current, health: pluginHealth, valid: () => mine() && exact(),
			preview: () => tryDesign(proposal.design, proposal.sequence),
			async decide(decision) {
				if (!mine() || decision !== "decline" && !exact()) return;
				const data = { thread: owner, sequence, decision };
				if (decision === "decline" || item.operation === "verify") {
					await request({ action: "plugin_decision", revision, ...data });
				} else {
					if (busy || failedSave || current?.revision !== revision) throw new Error(t("said.studio.conflict"));
					await change("plugin_decision", data);
					if (item.operation === "install" && proposal?.sequence === item.proposal && current.revision > revision && thread === owner) {
						proposal = undefined;
						resetVariants();
						detachDesign();
						banner();
					}
					if (current?.revision === revision) return;
				}
				if (mine()) offerTest();
			},
		});
		area.append(control.card);
		updateDecision = control.update;
		control.update();
		return;
	}
	const card = testCard(item, async report => {
		if (testOffer !== item || owner !== thread) return;
		await request({ action: "test_result", thread: owner, sequence: item.sequence, report });
		if (testOffer === item) offerTest();
	});
	area.append(card);
}
function select(id, next) {
	if (next) {
		checkedDesign(next.design);
		if (next.alternatives) {
			if (!Array.isArray(next.alternatives) || next.alternatives.length > 3) throw new Error(t("said.studio.invalid"));
			for (const item of next.alternatives) checkedDesign(item.design);
		}
	}
	const moved = thread !== id;
	if (moved) {
		closeRequest();
		showConversation();
		thread = id;
		offerTest();
		offerExecution();
		creator = false;
		forgetStudioFacts();
	}
	if (!moved && proposal?.sequence === next?.sequence) return;
	if (moved || next || (proposal && proposal.sequence === (preview ?? comparing)?.sequence)) {
		const restore = !!preview;
		preview = comparing = undefined;
		if (restore) render();
	}
	resetVariants();
	proposal = next;
	studioChanged();
	if (proposal) {
		notice = undefined;
		creator = false;
		if (!current || proposal.revision > lastRevision) void refresh(proposal.revision).catch(error);
	}
	banner();
}
function tryDesign(design, sequence, values) {
	checkedDesign(design);
	if (!current) throw new Error(t("said.studio.unavailable"));
	const changedView = design.widgets.find(w => (w.slot === "view" || w.slot === "page") && !same(w, widgetIn(current.design, w.id)));
	preview = { design, sequence, values: values ?? (comparing?.design === design ? comparing.values : {}) };
	comparing = undefined;
	creator = false;
	notice = undefined;
	closeSettings();
	closeSheet();
	render(changedView?.id);
}
function compare() {
	comparing = preview;
	preview = undefined;
	render();
}
async function discard() {
	const target = proposal, originalThread = thread;
	if (target?.sequence && (!(preview ?? comparing) || (preview ?? comparing).sequence === target.sequence)) {
		await request({ action: "discard", thread, sequence: target.sequence });
		if (originalThread !== thread || proposal && target !== proposal) return;
		if (target === proposal) { proposal = undefined; resetVariants(); }
	}
	detachDesign();
	preview = comparing = undefined;
	render();
}
function describe(design) {
	const base = current?.design ?? blankDesign();
	const names = [];
	if (!same(base.composer, design.composer)) names.push(t("studio.composeTab"));
	for (const p of design.plugins ?? []) if (!samePlugin(base, design, p.id)) names.push(p.name + " " + p.version);
	for (const p of base.plugins ?? []) if (!design.plugins?.some(item => item.id === p.id)) names.push("− " + p.name);
	const keys = new Set([...Object.keys(base.layout), ...Object.keys(design.layout)]);
	for (const k of keys) if (!same(base.layout[k], design.layout[k])) names.push(t("studio.key." + k));
	for (const w of design.widgets) if (!same(w, widgetIn(base, w.id))) names.push(w.title + " · " + t("studio.slot." + w.slot));
	for (const w of base.widgets) if (!widgetIn(design, w.id)) names.push("− " + w.title);
	return names.join("  /  ") || t("studio.same");
}
// Each alternative keeps its own changed placements and temporary values.
// These choices belong to a single proposal in this window. Only one design
// ever travels back on apply or when the operator refines it via chat.
function resetVariants() {
	selected = 0;
	placements = new Map();
	trials.clear();
	pickers.clear();
}
function variant() {
	return selected ? proposal.alternatives[selected - 1] : proposal;
}
function variantPicker(area) {
	const offered = proposal, index = selected;
	const entries = [offered, ...offered.alternatives];
	const line = make("label", { class: "studio-variant" }, t("studio.variant"));
	const pick = make("select", { "aria-label": t("studio.variant") });
	entries.forEach((v, i) => pick.append(make("option", { value: String(i) }, (i + 1) + " · " + v.name)));
	pick.value = String(selected);
	pickers.set(area, pick);
	pick.onchange = () => {
		const next = Number(pick.value);
		if (busy || proposal !== offered || selected !== index || pickers.get(area) !== pick ||
			!Number.isInteger(next) || !entries[next] || next === selected) {
			pick.value = String(selected);
			return;
		}
		trials.set(selected, { placements, trial: preview ?? comparing });
		selected = next;
		const saved = trials.get(next);
		placements = saved?.placements ?? new Map();
		const trial = saved?.trial ?? { design: placedDesign(), values: {}, sequence: offered.sequence };
		if (preview) tryDesign(trial.design, offered.sequence, trial.values);
		else {
			if (comparing) comparing = trial;
			banner();
		}
		pickers.get(area)?.focus({ preventScroll: true });
	};
	line.append(pick);
	return line;
}
function placedDesign() {
	const design = variant().design;
	return { ...design, widgets: design.widgets.map(w => placements.has(w.id) ? { ...w, slot: placements.get(w.id) } : w) };
}

/** A decision card at the end of the answer, and a compact recovery strip
 * above the transcript even when the user scrolled away from that answer. */
function offer() {
	const area = $("studio-offer");
	const visible = !!proposal && !!current && !preview && !comparing && proposal.revision === current.revision;
	set(area, "hidden", !visible);
	area.replaceChildren();
	if (!visible) return;
	const heading = make("h3", {}, t("studio.proposed"));
	area.append(heading, make("p", { class: "note" }, t("studio.offerHint")));
	if (proposal.alternatives) area.append(variantPicker("offer"));
	const index = selected, offered = proposal;
	for (const w of variant().design.widgets) {
		if (same(w, widgetIn(current.design, w.id))) continue;
		const row = make("label", { class: "studio-location" }, w.title);
		const pick = make("select", { "aria-label": t("studio.locationOf", { title: w.title }) });
		const inDeck = [variant().design, ...(variant().design.plugins ?? [])].some(p => deckKeys(p.composer).includes("@" + w.id));
		for (const slot of inDeck ? ["composer", "actions"] : slots) pick.append(make("option", { value: slot }, t("studio.slot." + slot)));
		pick.value = placements.get(w.id) ?? w.slot;
		pick.onchange = () => {
			if (busy || !pick.isConnected || selected !== index || proposal !== offered || preview || comparing) return;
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
	const prepare = button(t("studio.preview"), () => {
		if (prepare.isConnected && proposal === offered && selected === index) tryDesign(placedDesign(), offered.sequence);
	});
	set(prepare, "class", "primary");
	area.append(prepare, button(t("studio.refine"), refine));
}
/** Execution limits use a separate panel and require their own explicit save. */
function offerExecution(value) {
	execution = value;
	const region = $("execution-offer");
	set(region, "hidden", !value);
	region.replaceChildren();
	if (!value) return;
	const review = { thread, sequence: value.sequence };
	const check = button(t("harness.review"), () => {
		if (execution === value && thread === review.thread) reviewHarness(review);
	});
	set(check, "class", "primary");
	region.append(make("strong", {}, t("harness.proposed")), check,
		button(t("studio.refine"), () => insert(t("harness.refinePrompt"))),
		button(t("studio.dismiss"), async () => {
			await api("harness", { action: "dismiss", ...review });
			if (execution === value && thread === review.thread) offerExecution();
		}));
}
function organize() {
	const start = shown(), origin = preview;
	const owner = {};
	owner.board = arrangeWidgets(start, design => {
		if (creator !== owner || busy || origin !== preview || start !== shown()) throw new Error(t("said.studio.conflict"));
		if (origin) {
			origin.design = design;
			creator = false;
			render();
		} else tryDesign(design);
	}, closeCreator);
	creator = owner;
	banner(true);
}
function creatorChoices() {
	if (creator.board) return creator.board;
	if (creator.plan) {
		const owner = creator;
		const pending = proposal && proposal.revision === current?.revision ? placedDesign() : undefined;
		const design = preview?.design ?? comparing?.design ?? pending ?? shown();
		return guidedRequest(design, owner.plan, text => {
			if (creator !== owner || owner.thread !== thread || owner.revision !== current?.revision) throw new Error(t("said.studio.conflict"));
			insert(text, undefined, undefined, prepared(design));
			if (!owner.suggested) creationPlan(true);
		}, () => {
			if (creator !== owner || owner.thread !== thread) return;
			owner.plan = owner.suggested ? { kind: "custom", slot: "workshop", idea: "" } : creationPlan(true);
			owner.revision = current?.revision;
			banner(true);
		}, closeCreator);
	}
	if (creator === "size") {
		const origin = preview, start = shown();
		const sizing = sizeControls(start.layout, layoutOf, patch => {
			if (start !== shown() || origin !== preview || busy) return;
			const next = compose(start, { layout: patch });
			if (origin) {
				origin.design = next;
				creator = false;
				render();
			} else tryDesign(next);
		}, closeCreator);
		disposeSize = sizing.dispose;
		return sizing;
	}
	if (creator === "target") return targetPicker(shown(), targetChange, closeCreator);
	// All entry points prepare a draft. In particular the selection shortcut
	// never reads the selected text and does not ask a provider to transform it.
	const coded = creator === "component";
	const group = make("div", { class: "sc-creator" });
	const mode = button(t("studio.createCode"), () => {
		creator = coded ? "blocks" : "component";
		banner(true);
	});
	set(mode, "aria-pressed", String(coded));
	const guide = button(t("studio.guideTitle"), () => {
		if (!guide.isConnected) return;
		creator = { plan: creationPlan(), thread, revision: current?.revision };
		banner(true);
	});
	set(guide, "class", "primary");
	group.append(make("strong", {}, t("studio.createWhere")), guide,
		button(t("studio.pickElement"), () => { creator = "target"; banner(true); }), mode,
		button(t("studio.createTransform"), () => create("actions", "selection")),
		button(t("studio.creator"), () => create(undefined, "plugin")),
		button(t("studio.deckAsk"), () => create("composer", "deck")),
		button(t("studio.pluginOpen"), () => { creator = false; banner(); edit(":plugins"); }),
		button(t("studio.close"), closeCreator));
	const hint = make("span", { class: "sc-prompt" }, t(coded ? "studio.codeHint" : "studio.blocksHint"));
	const places = ["composer", "actions", "workshop", "sidebar", "view", "page", "header", "welcome", "chat", "footer", "floating"]
		.map(slot => button(t("studio.slot." + slot), () => create(slot, coded ? "component" : "blocks")));
	if (!coded) places.push(button(t("studio.variants"), () => {
		const pending = proposal && proposal.revision === current?.revision ? placedDesign() : undefined;
		insert(t("studio.variantsPrompt"), undefined, undefined, prepared(preview?.design ?? comparing?.design ?? pending));
	}), button(t("studio.whole"), () => create()), button(t("harness.title"), () => insert(t("harness.prompt"))));
	if (current && (preview || !proposal && !comparing)) {
		places.unshift(button(t("studio.sizeTitle"), () => { creator = "size"; banner(true); }));
		if (independentWidgets(shown()).length) places.unshift(button(t("studio.arrange"), organize));
	}
	places.push(button(t("studio.browse"), () => { creator = false; banner(); edit(); }));
	return { mode, items: [group, hint, ...places] };
}
function closeCreator() {
	creator = false;
	banner();
	$("studio-compose").focus();
}
function banner(focusCreator = false) {
	if (disposeSize) {
		disposeSize();
		disposeSize = undefined;
		layoutOf(shown().layout);
		if (creator === "size") creator = false;
	}
	updateDecision?.();
	pickers.clear();
	offer();
	const bar = $("studio-bar");
	let toFocus;
	const items = [];
	if (failedSave) {
		items.push(make("strong", {}, t("studio.valueFailed")),
			button(t("studio.reload"), async () => { notice = undefined; await refresh(); }));
	} else if (creator) {
		const choices = creatorChoices();
		items.push(...choices.items);
		if (focusCreator) toFocus = choices.mode;
	} else if (!preview && !comparing && proposal && current && proposal.revision !== current.revision) {
		items.push(make("strong", {}, t("studio.stale")), button(t("studio.refine"), () => insert(t("studio.rebasePrompt"))),
			button(t("studio.dismiss"), discard));
	} else if (preview || comparing || proposal) {
		const next = preview ?? comparing ?? proposal;
		const index = selected, design = preview || comparing ? next.design : placedDesign();
		if (proposal?.alternatives && proposal.sequence === next.sequence) items.push(variantPicker("bar"));
		const summary = make("div", { class: "studio-summary" });
		summary.append(make("strong", {}, t(preview ? "studio.previewing" : comparing ? "studio.original" : "studio.proposed")), make("span", {}, describe(design)));
		items.push(summary);
		// A restored proposal may precede the store. Only a live preview can install it.
		const affected = preview && current ? design.plugins?.filter(p => !samePlugin(current.design, design, p.id)) ?? [] : [];
		const restoring = affected.some(p => current.design.plugins?.some(other => other.id === p.id && compareVersions(p.version, other.version) < 0));
		const label = restoring ? "studio.rollbackPlugin" : affected.length ? (affected.some(p => current.design.plugins?.some(other => other.id === p.id)) ? "studio.installUpdate" : "studio.installPlugin") : "studio.apply";
		if (preview) items.push(...previewPlugins(current, preview, view => {
			if (next === preview) render(view);
		}, (plugin, manifest, reason) => {
			if (next === preview) ask(undefined, undefined, design, { plugin, manifest, reason }, "plugin");
		}));
		const primary = preview ? button(t(label), () => {
			if (next !== preview) return;
			return next.sequence ? change("apply", { design: next.design, sequence: next.sequence, thread }) : change("save", { design: next.design });
		}) : button(t("studio.preview"), () => {
			if (next === comparing) tryDesign(next.design, next.sequence);
			else if (next === proposal && selected === index) tryDesign(placedDesign(), next.sequence);
		});
		set(primary, "class", "primary");
		set(primary, "disabled", !current || same(design, current.design));
		items.push(primary);
		if (preview) items.push(button(t("studio.compare"), compare));
		items.push(button(t("studio.refine"), refine));
		items.push(button(t("studio.inspect"), () => edit(":review")), button(t("studio.dismiss"), discard));
	} else if (notice) {
		items.push(make("strong", {}, t(notice)));
		const shownState = current;
		if (notice === "studio.undone") {
			if (current?.redo) items.push(button(t("studio.redo"), () => current === shownState && change("redo")));
		} else if (notice === "studio.applied" || notice === "studio.restored") {
			if (current?.undo) items.push(button(t("studio.undo"), () => current === shownState && change("undo")));
			if (current?.design.plugins?.length) items.push(button(t("studio.pluginOpen"), () => edit(":plugins")));
		} else if (notice !== "studio.prefSaved") items.push(button(t("studio.reload"), async () => { notice = undefined; await refresh(); }));
		items.push(button(t("studio.close"), () => { notice = undefined; banner(); }));
	}
	bar.replaceChildren(...items);
	set(bar, "hidden", !items.length);
	set($("studio-compose"), "aria-expanded", String(!!creator && !failedSave));
	toFocus?.focus();
}
function suggest(raw, dismiss) {
	const owner = thread;
	function check() {
		if (!current || failedSave || busy) throw new Error(t("said.studio.unavailable"));
		if (proposal || preview || comparing) throw new Error(t("studio.ideaConflict"));
	}
	return suggestionCard(raw, {
		current: () => owner === thread,
		dismiss,
		guide(plan) {
			check();
			creator = { suggested: true, plan, thread, revision: current.revision };
			banner(true);
		},
		inspect(bundle) {
			check();
			if (current.design.plugins?.some(p => p.id === bundle.id)) return edit(":plugins");
			tryDesign(installPlugin(current.design, bundle));
		},
		adapt(bundle) {
			check();
			ask(undefined, undefined, current.design, bundle, "sample");
		},
	});
}

export function wireStudio() {
	listenForBlock(() => creator === "target" && !failedSave, targetChange, surfaces);
	onVisibility(() => { if (!onScreen()) flushValues(); });
	observeStudio({
		select, suggest, test: offerTest, execution: offerExecution,
		switchDraft(hasLocalInputs) {
			if (creator.plan) { creator = false; banner(); }
			if (hasLocalInputs && !preview && current) render();
		},
		refresh: revision => { void refresh(revision).catch(error); },
		update: updateWidgets,
	});
	connectStudio({
		mountedWidgets: () => !preview && { health: pluginHealth, widget: widgetRuntime },
		owner: () => JSON.stringify([thread, proposal?.sequence, selected]),
		state: () => current, draft: () => preview?.design ?? comparing?.design ?? (proposal && proposal.revision === current?.revision ? placedDesign() : current?.design),
		refresh, change, ask, insert, preview: design => tryDesign(design, proposal?.revision === current?.revision ? proposal?.sequence : undefined),
		async catalog(data) {
			const state = current;
			const response = await request({ ...data, revision: state.revision, edition: state.catalog?.edition ?? 0 });
			if (state === current) state.catalog = response.catalog;
		},
		async release(id, version) {
			const state = current;
			const response = await request({ action: "load_version", id, version, revision: state.revision });
			if (state === current) return response.release;
		},
		async gallery(data) {
			const state = current;
			const result = await request({ ...data, revision: state.revision, edition: state.gallery?.edition ?? 0 });
			if (state === current) state.gallery = result.gallery;
		},
		load: async name => tryDesign((await request({ action: "load", name })).preview),
	});
	$("studio-home").onclick = action(() => edit());
	$("studio-compose").onclick = action(() => {
		if (creator) return closeCreator();
		creator = "blocks";
		banner(true);
	});
	$("studio-layout").onkeydown = $("studio-bar").onkeydown = event => {
		if (!creator || event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
		event.preventDefault();
		event.stopPropagation();
		closeCreator();
	};
	$("studio-new-page").onclick = action(() => create("page"));
	$("studio-new-view").onclick = action(() => create("view"));
	$("studio-add").onclick = action(() => create("workshop"));
}
export async function beginStudio() { await refresh(); }
onLanguageChange(() => { offerTest(testOffer); offerExecution(execution); if (current) render(); else banner(); });
