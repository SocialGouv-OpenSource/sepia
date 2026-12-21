// Portable local extensions use exactly the same renderer as other widgets.
// Catalogs, the manifest editor and Creator all go through the same review.
import { slots, checkedCatalog, checkedDesign, checkedPlugin, deckKeys, composerContexts, composerChain, displayedDesign, enabledWidgets, inputSources, widgetParents, widgetPreferences, installPlugin, pluginAccess, pluginBundle, removePlugin, samePlugin, widgetBundle } from "../../extensions/shared/studio-design.ts";
import { catalogPanel, keepVersion, rollbackHint, versionActions } from "/studio-versions.js";
import { bundledPlugins, creationSuggestion } from "../../extensions/shared/studio-examples.ts";
import { copy, button } from "/controls.js";
import { make, set } from "/dom.js";
import { putText } from "/text.js";
import { t } from "/i18n.js";
import { codeDetails, testComponent } from "/studio-components.js";

const hint = value => make("p", { class: "note" }, value);
const box = name => make("div", { class: name });
function pack(bundle, catalog = false) {
	const payload = catalog ? checkedCatalog(bundle) : checkedPlugin(bundle);
	const pretty = JSON.stringify(payload, null, 2);
	return new TextEncoder().encode(pretty).length <= 256 * 1024 ? pretty : JSON.stringify(payload);
}
const active = (state, draft, id) => state.grants?.includes(id) && samePlugin(state.design, draft, id);

export function featuredPlugins() { return bundledPlugins(t).map(checkedPlugin); }

function programs(bundle) {
	const all = [];
	for (const w of bundle.widgets) {
		const visit = b => {
			if (b.kind === "component") all.push([b, inputSources(w, bundle.widgets)]);
			b.children?.forEach(visit);
		};
		visit(w.body);
	}
	return all;
}

// Derive the disclosure from every branch, including collapsed panels. Only
// catalog-supplied names are displayed for the actions an extension can ask for.
function accessLabels(bundle) {
	const access = pluginAccess(bundle);
	const uses = [];
	if (access.composer) uses.push(t("studio.composeTab") + " · " + (access.parts.length ?
		access.parts.map(key => t("studio.part." + key)).join(", ") : t("studio.deckForm")));
	for (const key of access.contexts ?? []) uses.push(t("studio.adapted", { context: t("studio.deckWhen." + key) }));
	for (const key of access.controls) uses.push(t("studio.action." + key));
	if (access.scripts) uses.push(t("studio.pluginScripts", { n: access.scripts }));
	if (access.drafting) uses.push(t("studio.pluginDraft"));
	if (access.selection) uses.push(t("studio.selectionRead"));
	for (const read of access.reads) uses.push(read.startsWith("list.") ? t("studio.source." + read.slice(5)) : t("studio.binding." + read));
	for (const port of access.incoming ?? []) uses.push(t("studio.opensPort", { port }));
	for (const guest of access.outgoing ?? []) uses.push(t("studio.contribution", guest));
	for (const placement of access.placements ?? []) uses.push(t("studio.nestedLabel", placement));
	for (const link of access.links ?? []) uses.push(t(link.adjust ? "studio.adjustLabel" : "studio.linkLabel", link));
	for (const key of access.preferences ?? []) uses.push(t("studio.prefControl", { key }));
	for (const name of access.local) uses.push(t("studio.pluginLocal", { name }));
	for (const key of access.actions) uses.push(t("studio.native." + key));
	return uses;
}
export function permissions(bundle, scripts = true, previous) {
	const info = box("sp-permissions");
	const uses = accessLabels(bundle);
	const old = previous && new Set(accessLabels(previous));
	info.append(make("strong", {}, t("studio.pluginAccess")));
	if (!uses.length) info.append(hint(t("studio.pluginNone")));
	for (const use of uses) {
		const fresh = old && !old.has(use);
		info.append(make("span", { class: fresh ? "sp-cap sp-new" : "sp-cap" }, fresh ? t("studio.extraAccess", { access: use }) : use));
	}
	if (scripts) for (const [b, fields] of programs(bundle)) info.append(codeDetails(b, fields));
	return info;
}

export function previewPlugins(current, preview, refresh, ask) {
	const result = [];
	for (const plugin of preview.design.plugins ?? []) {
		if (active(current, preview.design, plugin.id)) continue;
		const bundle = pluginBundle(preview.design, plugin.id);
		const trial = preview.grants?.has(plugin.id);
		const review = make("details", { class: "sp-review" });
		const previous = current.design.plugins?.some(p => p.id === plugin.id) ? pluginBundle(current.design, plugin.id) : undefined;
		const version = versionLabel(plugin, previous);
		const warning = rollbackHint(bundle, previous);
		review.append(make("summary", {}, (trial ? "✓ " : "") + t("studio.inspectPlugin") + " · " + plugin.name + " · " + version),
			hint(plugin.description), permissions(bundle, true, previous), hint(t("studio.trialScope")));
		if (warning) review.append(warning);
		if (plugin.composer && current.design.plugins?.some(p => p.id !== plugin.id && p.composer && current.grants?.includes(p.id)))
			review.append(hint(t("studio.switchPlugin")));
		const run = button(t(trial ? "studio.stopTrial" : "studio.tryPlugin"), () => {
			if (!run.isConnected) return;
			preview.grants ??= new Set();
			const stop = item => {
				preview.grants.delete(item.id);
				for (const key of Object.keys(preview.values)) {
					if (item.widgets.includes(key.split(".")[0]) && preview.values[key]?.active) preview.values[key].active = false;
				}
			};
			if (trial) stop(plugin);
			else {
				if (plugin.composer) for (const other of preview.design.plugins) if (other.composer && other !== plugin) stop(other);
				preview.grants.add(plugin.id);
			}
			refresh(plugin.widgets.find(id => preview.design.widgets.some(w => w.id === id && ["view", "page"].includes(w.slot))));
		});
		const report = make("p", { class: "note" });
		const actions = box("se-row");
		actions.append(tryBundle(() => bundle, report, { click: button, ask }), run);
		review.append(actions, report);
		result.push(review);
	}
	return result;
}

// Packaging existing widgets is an explicit, local conversion. Imports
// cannot claim an existing id. A changed widget must first be edited in Studio.
export function wrapWidgets(draft, item) {
	const { format, widgets, ...fields } = checkedPlugin(item);
	const ids = widgets.map(w => w.id);
	for (const w of widgets) {
		if (JSON.stringify(w) !== JSON.stringify(draft.widgets.find(entry => entry.id === w.id)))
			throw Object.assign(new Error(t("studio.packageChanged")), { code: "changed" });
	}
	const next = { ...draft, plugins: [...(draft.plugins ?? []), { ...fields, widgets: ids }] };
	if (fields.composer && JSON.stringify(fields.composer) === JSON.stringify(draft.composer)) delete next.composer;
	return checkedDesign(next);
}

function versionLabel(bundle, previous) {
	return (previous && previous.version !== bundle.version ? previous.version + " → " : "") + bundle.version;
}
function identify(bundle, previous) {
	const head = box("sp-heading");
	const version = versionLabel(bundle, previous);
	head.append(make("strong", {}, bundle.name), make("code", {}, bundle.id + " · " + version));
	return head;
}

// The text and identity of a saved tool result are untrusted. Resolve the
// example from this build and never attach a model-supplied action or code.
export function suggestionCard(raw, host) {
	const idea = creationSuggestion(raw);
	if (!idea) return;
	const title = t(idea.example ? "studio.exampleTitle" : "studio.ideaTitle");
	const frame = make("section", { "aria-label": title });
	const card = box("sg-offer"), actions = box("sg-actions");
	const pick = (label, run) => button(label, () => {
		if (frame.isConnected && !frame.hidden && host.current()) run();
	});
	card.append(make("strong", {}, title));
	if (idea.example) {
		const bundle = featuredPlugins().find(p => p.id === idea.example && p.version === idea.version);
		if (!bundle) return;
		card.append(identify(bundle), hint(bundle.description));
		actions.append(pick(t("studio.openExample"), () => host.inspect(bundle)),
			pick(t("studio.adaptExample"), () => host.adapt(bundle)));
	} else {
		card.append(make("p", {}, idea.idea));
		const location = make("select", { "aria-label": t("studio.guideLocation") });
		for (const value of slots) location.append(make("option", { value }, t("studio.slot." + value)));
		location.value = idea.slot;
		actions.append(location, pick(t("studio.useIdea"), () => {
			if (slots.includes(location.value)) host.guide({ kind: "custom", idea: idea.idea, slot: location.value });
		}));
	}
	actions.append(pick(t("studio.ideaLater"), () => {
		host.dismiss();
		set(frame, "hidden", true);
		frame.replaceChildren();
	}));
	card.append(actions, hint(t("studio.ideaInfo")));
	frame.append(card);
	return frame;
}

function preferenceReview(bundle, settings) {
	const entries = new Map();
	for (const widget of bundle.widgets) {
		for (const field of widgetPreferences(widget)) entries.set(widget.id + "." + field.key, { field, widget });
	}
	const list = make("ul", { class: "sp-settings", "aria-label": t("studio.preferences") });
	for (const { key, value } of settings) {
		const { field, widget } = entries.get(key);
		const fallback = field.initial ?? (field.kind === "check" ? false : field.kind === "choice" ? field.items[0] : field.min);
		const show = v => typeof v === "boolean" ? t(v ? "studio.option.on" : "studio.option.off") : String(v);
		const next = value === null ? t("studio.default") + " · " + show(fallback) : show(value);
		const entry = make("li");
		entry.append(make("span", {}, widget.title + " · " + field.label), make("code", {}, key), make("strong", {}, next));
		list.append(entry);
	}
	return list;
}

function liveReport(bundle, report, state) {
	const counts = t("studio.liveCounts", { ...report, state, widgets: bundle.widgets.length, programs: programs(bundle).length });
	if (!bundle.composer) return counts;
	return counts + " · " + t(report.composer ? "studio.liveEditorOn" : "studio.liveEditorOff");
}

// A Creator request only describes the identified package. Approval goes
// directly to the GUI host. The assistant receives a short, closed receipt.
export function decisionCard(item, host) {
	const { operation, revision } = item;
	const bundle = checkedPlugin(item.bundle);
	const card = box("sp-trial"), rollback = make("section", { hidden: true });
	const summary = { configure: "studio.askPreferences", install: "studio.askInstall", enable: "studio.askEnable", pause: "studio.askPause",
		remove: "studio.askRemove", verify: "studio.askVerify", enable_widget: "studio.askWidgetOn", pause_widget: "studio.askWidgetOff" };
	const selected = bundle.widgets.find(w => w.id === item.widget);
	const title = make("strong", {}, t(summary[operation], { name: bundle.name, version: bundle.version,
		widget: selected ? selected.title + " · " + selected.id : "" }));
	const controls = box("se-row"), note = hint(""), receipt = hint("");
	const review = make("details", { class: "sp-review" });
	review.append(make("summary", {}, t("studio.inspectTrial") + " · " + bundle.id), hint(bundle.description));
	const access = box("sp-rights"), source = make("details");
	source.append(make("summary", {}, t("studio.manifest")), make("pre", { class: "sc-script" }, pack(bundle)));
	review.append(access, source);
	const buttons = [];
	let report, running = false, previous;
	const valid = () => card.isConnected && host.valid() && host.state()?.revision === revision;
	async function decide(value) {
		if (running || !card.isConnected || value !== "decline" && !valid()) return;
		running = true;
		update();
		try { await host.decide(value); }
		finally { running = false; update(); }
	}
	function add(label, act) {
		const node = button(t(label), act);
		buttons.push(node);
		controls.append(node);
		return node;
	}
	if (operation === "verify") {
		add("studio.inspectLive", () => {
			if (!valid()) return;
			report = host.health(bundle);
			const state = t(host.state().grants?.includes(bundle.id) ? "studio.pluginOn" : "studio.pluginOff");
			putText(receipt, liveReport(bundle, report, state));
			update();
		});
	} else if (operation === "install") {
		add("studio.inspectOffer", () => { if (valid()) host.preview(); });
		add("studio.approvePaused", () => decide("approve"));
	}
	const approve = add({ configure: "studio.approvePreferences", install: "studio.approveInstall", enable: "studio.approveEnable", pause: "studio.approvePause",
		remove: "studio.approveRemove", verify: "studio.shareLive",
		enable_widget: "studio.approveWidgetOn", pause_widget: "studio.approveWidgetOff" }[operation], () => {
		if (operation === "verify") {
			if (!report || !valid()) return;
			// Sharing must never silently substitute a new measurement.
			const now = host.health(bundle);
			if (Object.keys(report).some(key => report[key] !== now[key])) {
				report = undefined;
				putText(receipt, t("studio.measureAgain"));
				update();
				return;
			}
		}
		return decide(operation === "verify" ? report : operation === "install" ? "activate" : "approve");
	});
	const decline = button(t("studio.refuseOperation"), () => decide("decline"));
	controls.append(decline);
	card.append(title);
	const usage = hint("");
	const activation = bundle.composer && (operation === "install" || operation === "enable");
	if (activation) card.append(usage);
	if (operation === "configure") card.append(preferenceReview(bundle, item.settings));
	card.append(rollback, review, note, receipt, controls);
	function update() {
		const state = host.state();
		if (state && previous !== state) {
			previous = state;
			const old = operation === "install" && state.design.plugins?.some(p => p.id === bundle.id) ?
				pluginBundle(state.design, bundle.id) : undefined;
			const warning = rollbackHint(bundle, old);
			rollback.replaceChildren(...(warning ? [warning] : []));
			set(rollback, "hidden", !warning);
			access.replaceChildren(permissions(bundle, true, old));
			if (selected) access.append(hint(t("studio.switchScope")));
			if (activation) {
				const current = item.mode ?? (operation === "enable" ? state.composerModes?.[bundle.id] : undefined) ?? "default";
				const detail = operation === "enable" && !item.mode && state.grants?.includes(bundle.id)
					? t("studio.keepMode") : modeHint(current, state, bundle.id);
				putText(usage, t("studio.approveMode", { mode: modeLabel(current) }) + " " + detail);
			}
		}
		const usable = valid();
		if (!usable) { report = undefined; putText(receipt, ""); }
		putText(note, !state ? t("studio.decisionLoading") : state.revision !== revision ? t("said.studio.conflict") :
			!usable ? t("studio.decisionReturn") : t(operation === "configure" ? "studio.preferenceReply" : operation === "verify" ? "studio.liveScope" :
				operation === "install" || operation === "enable" ? "studio.decisionScope" : "studio.decisionReply"));
		for (const node of buttons) set(node, "disabled", running || !usable || node === approve && operation === "verify" && !report);
		set(decline, "disabled", running);
	}
	return { card, update };
}

// The operator grants a single synthetic test. Only the closed receipt can
// go back to the model. The manifest never becomes a preview or a live widget.
export function testCard(item, respond) {
	const bundle = checkedPlugin(item.bundle);
	const card = box("sp-trial");
	const code = make("details", { class: "sp-review" });
	code.append(make("summary", {}, t("studio.inspectTrial")), hint(bundle.description), permissions(bundle));
	const output = make("p", { class: "note" });
	const actions = box("se-row");
	const current = () => card.isConnected;
	let running = false;
	async function settle(allow) {
		if (!current() || running) return;
		running = true;
		set(accept, "disabled", true);
		set(refuse, "disabled", true);
		try {
			let receipt = { status: "declined" };
			if (allow) {
				putText(output, t("studio.jsLoading"));
				const result = await trial(bundle, output, current);
				if (!current() || !result) return;
				receipt = result.receipt;
			}
			await respond(receipt);
		} finally {
			running = false;
			set(accept, "disabled", false);
			set(refuse, "disabled", false);
		}
	}
	const accept = button(t("studio.allowTest"), () => settle(true));
	const refuse = button(t("studio.refuseTest"), () => settle(false));
	actions.append(accept, refuse);
	card.append(make("strong", {}, t("studio.testRequest", { name: bundle.name, version: bundle.version })),
		hint(t("studio.testScope")), code, actions, output);
	return card;
}

async function trial(bundle, report, current) {
	const scripts = programs(bundle);
	for (const [index, [b, fields]] of scripts.entries()) {
		const error = await testComponent(b, fields, current);
		if (!current()) return;
		if (error) {
			const { reason, problem, gesture, line } = error;
			putText(report, t("studio.pluginIssue", { name: b.label, reason }));
			set(report, "class", "sp-error");
			return { reason, receipt: { status: "failed", component: index + 1, problem, gesture, ...(line ? { line } : {}) } };
		}
	}
	if (!current()) return;
	set(report, "class", "se-success");
	putText(report, t("studio.pluginPassed", { count: bundle.widgets.length, n: scripts.length }));
	return { receipt: { status: "passed" } };
}

function tryBundle(read, result, { click, ask, check, source, valid }) {
	const test = click(t("studio.pluginCheck"), async () => {
		check?.();
		const text = source?.text;
		const current = () => result.isConnected && (!valid || valid()) && source?.text === text;
		if (!current() || test.disabled) return;
		const item = read();
		set(test, "disabled", true);
		set(result, "class", "note");
		putText(result, t("studio.jsLoading"));
		try {
			const reason = (await trial(item, result, current))?.reason;
			if (reason && current()) result.append(click(t("studio.pluginRepair"), () => {
				if (current()) ask(item, pack(item), reason);
			}));
		} finally { set(test, "disabled", false); }
	});
	return test;
}

function share(read, { row, click, note }, catalog = false) {
	const actions = row(click(t(catalog ? "studio.copyCatalog" : "studio.copyPlugin"), async () => {
		await copy(pack(read(), catalog));
		note(t("controls.copied"), true);
	}));
	// When the browser offers a save dialog, write only a reviewed portable
	// manifest into the user-picked file. The clipboard works on desktop too.
	if (typeof showSaveFilePicker === "function") actions.append(click(t(catalog ? "studio.saveCatalog" : "studio.savePlugin"), async () => {
		try {
			const bundle = read();
			const text = pack(bundle, catalog);
			const destination = await showSaveFilePicker({ suggestedName: catalog ? "catalog.sepia.json" : bundle.id + "-" + bundle.version + ".sepia.json" });
			await new Blob([text], { type: "application/json" }).stream().pipeTo(await destination.createWritable());
			note(t(catalog ? "studio.savedCatalog" : "studio.savedPlugin"), true);
		} catch (error) { if (error?.name !== "AbortError") throw error; }
	}));
	return actions;
}

// This diagnostic stays in the GUI. The remote verification response uses
// the aggregate counters alone and still needs its own operator decision.
function localReport(bundle, host, target) {
	const mounted = host.mountedWidgets();
	if (!mounted) {
		target.replaceChildren(hint(t("studio.livePreview")));
		return;
	}
	const { design, grants, switches, composerModes } = host.state();
	const visible = displayedDesign(design, grants ?? [], switches, composerModes);
	const parents = widgetParents(visible.widgets);
	const available = new Set(enabledWidgets(visible.widgets, parents).map(w => w.id));
	const counts = mounted.health(bundle);
	const state = t(grants?.includes(bundle.id) ? "studio.pluginOn" : "studio.pluginOff");
	target.replaceChildren(make("strong", {}, liveReport(bundle, counts, state)));
	for (const widget of bundle.widgets) {
		const value = mounted.widget(widget.id);
		const label = !available.has(widget.id) ? "studio.runtimePaused" : !value.mounted ? "studio.runtimeAway" :
			value.visible ? "studio.runtimeVisible" : "studio.runtimeHidden";
		const parent = parents.get(widget.id)?.host;
		const place = parent ? t("studio.nestedLabel", { child: widget.title, host: parent.title }) : widget.title + " · " + t("studio.slot." + widget.slot);
		const item = box("sp-runtime-row");
		item.append(make("span", {}, place), make("strong", {}, t(label)));
		if (value.components) item.append(hint(t("studio.runtimePrograms", value)));
		target.append(item);
	}
	target.append(hint(t("studio.runtimeHint")));
}

// These choices change local activation only. The package cannot set a
// priority or place instructions in the picker via its manifest.
function defaultRival(state, id) {
	return state.design.plugins?.find(p => p.id !== id && p.composer &&
		state.grants?.includes(p.id) && !state.composerModes?.[p.id]);
}
function modeLabel(mode) {
	return mode === "default" ? t("studio.defaultMode") : mode === "widgets" ? t("studio.justWidgets") : t("studio.deckWhen." + mode);
}
function modeHint(mode, state, id) {
	const rival = mode === "default" && defaultRival(state, id);
	return rival ? t("studio.replaceDeck", { name: rival.name }) :
		t(mode === "widgets" ? "studio.justWidgetsHint" : mode === "default" ? "studio.defaultHint" : "studio.routeHint");
}
function composerPicker(card, plugin, enabled, state, ui, apply) {
	const original = state.composerModes?.[plugin.id] ?? "default";
	const modes = ["default", ...composerContexts, ...(plugin.widgets.length ? ["widgets"] : [])];
	const warning = hint("");
	let chosen = original;
	const save = ui.click(t("studio.saveMode"), () => apply(chosen));
	function sync(mode) {
		chosen = mode;
		set(save, "disabled", chosen === original);
		putText(warning, modeHint(mode, state, plugin.id));
	}
	const pick = ui.select(t("studio.useComposer", { name: plugin.name }), modes, chosen, sync, modeLabel);
	card.append(ui.row(pick, ...(enabled ? [save] : [])), warning);
	sync(chosen);
	return () => chosen;
}

export function manager(draft, ui) {
	const { row, click, input, onOff, host, source, update, importFile, preview, valid, authorize, ask, note } = ui;
	const state = host.state();
	const clean = () => valid() && JSON.stringify(state.design) === JSON.stringify(draft);
	const installed = draft.plugins ?? [];
	const check = () => { if (!valid()) throw Object.assign(new Error(t("said.studio.conflict")), { code: "stale" }); };
	const report = make("p", { class: "note" });
	const header = box("sp-intro");
	header.append(make("h3", {}, t("studio.plugins")), hint(t("studio.pluginHint")),
		row(click(t("studio.creator"), () => { check(); ask(); }, true)));
	const tab = source.tab;
	const menu = row();
	for (const [key, name] of [["installed", "studio.installedPlugins"], ["discover", "studio.discover"], ["catalog", "studio.catalog"], ["import", "studio.importPlugin"], ["build", "studio.fromWidgets"]]) {
		const select = click(t(name), () => update(key));
		set(select, "aria-pressed", String(key === tab));
		menu.append(select);
	}
	const list = [header, menu];
	const tryItem = (read, result) => tryBundle(read, result, { click, ask, check, source, valid });
	function inspect(bundle, fromDraft = false) {
		check();
		update("import", pack(bundle), fromDraft);
	}
	const versionsUI = { ...ui, check, inspect, identify, permissions, share, tryItem };
	if (tab === "catalog") return [...list, ...catalogPanel(draft, versionsUI)];
	if (tab === "installed") {
		const chain = composerChain(state.design, state.grants ?? [], state.composerModes);
		if (chain.length && clean()) {
			const order = box("se-card");
			order.append(make("strong", {}, t("studio.routeOrder")), hint(t("studio.routeOrderHint")));
			chain.forEach(({ id, name, when }, index) => {
				const line = row(make("span", {}, (index + 1) + ". " + name + " · " + t("studio.deckWhen." + when)));
				if (index) line.append(click(t("studio.deckFirst", { name }), async () => {
					check();
					if (!clean()) return note(t("said.studio.conflict"));
					await authorize(id, true, when);
				}));
				order.append(line);
			});
			list.push(order);
		}
		const entries = new Map(), empty = make("section", { hidden: true });
		empty.append(hint(t("studio.noMatch")));
		if (installed.length > 1) list.push(input(t("studio.findPlugin"), "", text => {
			let found = false;
			const query = text.trim().toLowerCase();
			for (const [section, words] of entries) {
				const show = words.includes(query);
				set(section, "hidden", !show);
				if (show) found = true;
			}
			set(empty, "hidden", found);
		}), empty);
		for (const p of installed) {
			const card = box("se-card sp-card");
			const bundle = pluginBundle(draft, p.id);
			const enabled = active(state, draft, p.id);
			const result = make("p", { class: "note" });
			const previous = state.design.plugins?.find(item => item.id === p.id);
			const current = clean();
			card.append(identify(bundle, previous), hint(p.description),
				make("strong", {}, t(enabled ? "studio.pluginOn" : !current ? "studio.pluginPending" : "studio.pluginOff")),
				permissions(bundle));
			const mode = p.composer && current && composerPicker(card, p, enabled, state, ui, async choice => {
				check();
				if (!clean()) return note(t("said.studio.conflict"));
				await authorize(p.id, true, choice);
			});
			if (bundle.widgets.length) {
				const group = make("details", { class: "sp-review", open: source.widgets === p.id });
				group.append(make("summary", {}, t("studio.widgetOptions", { count: bundle.widgets.length })),
					hint(t("studio.switchScope")));
				for (const widget of bundle.widgets) {
					const title = widget.title + " · " + widget.id;
					const line = row(make("strong", {}, title));
					if (current) {
						const on = state.switches?.[widget.id] ?? (widget.enabled !== false);
						line.append(click(t(on ? "studio.hideWidget" : "studio.showWidget", { title }), async () => {
							check();
							if (!clean()) return note(t("said.studio.conflict"));
							await ui.switchWidget(p.id, widget.id, !on);
						}));
					}
					line.append(click(t("studio.edit", { title: widget.title }), () => { check(); ui.editWidget(widget.id); }));
					group.append(line);
				}
				card.append(group);
			}
			ui.preferences(card, "plugin", p.id, bundle.widgets);
			const actions = row();
			const report = make("div", { class: "sp-runtime", role: "status" });
			if (current) actions.append(click(t(enabled ? "studio.disablePlugin" : "studio.enablePlugin"), async () => {
				check();
				if (!clean()) return note(t("said.studio.conflict"));
				await authorize(p.id, !enabled, enabled || !mode || mode() === "default" ? undefined : mode());
			}, !enabled));
			else actions.append(click(t("studio.preview"), () => { check(); preview(draft); }, true));
			if (programs(bundle).length) actions.append(tryItem(() => bundle, result));
			if (current) actions.append(click(t("studio.localReport"), () => {
				check();
				if (!clean()) return note(t("said.studio.conflict"));
				localReport(bundle, host, report);
			}));
			if (p.composer) actions.append(click(t("studio.editDeck"), () => { check(); ui.editDeck(p.id); }));
			actions.append(click(t("studio.pluginUpdateAI"), () => { check(); ask(p); }));
			const manage = make("details", { class: "sp-review sp-maintain" });
			manage.append(make("summary", {}, t("studio.managePackage")), row(
				click(t("studio.pluginSource"), () => { check(); ask(p, pack(bundle)); }),
				click(t("studio.editPackage"), () => inspect(bundle)),
				click(t("studio.uninstallPlugin"), () => { check(); preview(removePlugin(draft, p.id)); })));
			const versions = share(() => bundle, ui);
			const parts = p.version.split(".").map(Number);
			if (parts[2] < 999999) versions.append(click(t("studio.nextVersion"), () =>
				inspect({ ...bundle, version: [parts[0], parts[1], parts[2] + 1].join(".") })));
			manage.append(versions, versionActions(bundle, versionsUI, actions));
			card.append(actions, result, report, manage);
			const section = make("section");
			section.append(card);
			entries.set(section, [p.name, p.id, p.description, p.version, ...bundle.widgets.map(w => w.title)].join(" ").toLowerCase());
			list.push(section);
		}
		if (!installed.length) list.push(hint(t("studio.noPlugins")));
		return list;
	}

	if (tab === "import") {
		const section = box("sp-import");
		section.append(make("h3", {}, t("studio.importPlugin")), hint(t("studio.importHint")));
		if (source.fromDraft) section.append(hint(t("studio.packageLocal")),
			click(t("studio.plainImport"), () => update("import", "", false)));
		const inputArea = input(t("studio.manifest"), source.text, value => {
			source.text = value;
			putText(report, "");
		}, true);
		const read = () => {
			if (source.text.length > 256 * 1024 || new TextEncoder().encode(source.text).length > 256 * 1024)
				throw Object.assign(new Error(t("studio.fileSize")), { code: "size" });
			return checkedPlugin(JSON.parse(source.text));
		};
		const install = click(t("studio.previewInstall"), () => {
			check();
			const item = read();
			const next = source.fromDraft ? wrapWidgets(draft, item) : installPlugin(draft, item);
			preview(next);
		}, true);
		section.append(importFile(), inputArea, row(tryItem(read, report), install, keepVersion(read, versionsUI)), report, share(read, ui));
		return [header, menu, section];
	}

	if (tab === "discover") {
		const catalog = box("sp-catalog");
		catalog.append(make("h3", {}, t("studio.discover")));
		for (const bundle of featuredPlugins()) {
			const card = box("se-card sp-card");
			card.append(identify(bundle), hint(bundle.description));
			const actions = row(click(t("studio.editPackage"), () => inspect(bundle)),
				click(t("studio.adaptExample"), () => { check(); ui.adaptExample(bundle); }));
			if (!installed.some(p => p.id === bundle.id)) {
				actions.append(click(t("studio.previewInstall"), () => { check(); preview(installPlugin(draft, bundle)); }, true));
			}
			card.append(actions);
			catalog.append(card);
		}
		return [header, menu, catalog];
	}

	const builder = box("sp-build");
	const unavailable = new Set(installed.flatMap(p => p.widgets));
	const ids = new Set();
	const fields = { id: "", name: "", version: "1.0.0", description: "" };
	let include = false;
	builder.append(make("h3", {}, t("studio.fromWidgets")), hint(t("studio.buildHint")),
		row(...Object.entries(fields).map(([key, value]) => input(t("studio.metadata." + key), value, text => { fields[key] = text.trim(); }))));
	const options = box("se-row");
	for (const widget of draft.widgets.filter(w => !unavailable.has(w.id))) {
		options.append(onOff(widget.title, false, chosen => { if (chosen) ids.add(widget.id); else ids.delete(widget.id); }));
	}
	if (draft.composer) options.append(onOff(t("studio.includeDeck"), false, v => { include = v; }));
	builder.append(options, click(t("studio.makePackage"), () => {
		const keys = new Set(ids);
		if (include) for (const key of deckKeys(draft.composer)) if (key.startsWith("@")) keys.add(key.slice(1));
		for (const id of keys) for (const w of widgetBundle(draft, id).widgets) keys.add(w.id);
		inspect(checkedPlugin({ format: "sepia.plugin/1", ...fields, ...(include ? { composer: draft.composer } : {}),
			widgets: draft.widgets.filter(w => keys.has(w.id)) }), true);
	}));

	return [header, menu, builder];
}
