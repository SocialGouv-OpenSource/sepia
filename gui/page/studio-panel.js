// Manual composition, AI launchers and the library share one draft. A preview
// always uses the same validator and live renderer as the server's proposals.
import { $, focused, icon, make, set, studioPalette } from "/dom.js";
import { t, onLanguageChange } from "/i18n.js";
import { copy } from "/controls.js";
import { putText } from "/text.js";
import { checkedPlugin, checkedCatalog, inputSources, pluginPorts, widgetParents, widgetPreferences, deckKeys, pluginBundle, samePlugin, appendWidgets, blankDesign, checkedDesign, compose, widgetBundle, layoutChoices, layoutRanges, colorRegions, paletteKeys, panels, slots, bindings } from "../../extensions/shared/studio-design.ts";
import { starters, workspaces } from "/studio-catalog.js";
import { inheritedColors, slotColors, studioColors } from "/studio-colors.js";
import { widgetTitle } from "/studio-nav.js";
import { codeDetails, testComponent } from "/studio-components.js";
import { widgetSample } from "/studio-widgets.js";
import { editWidget, settingsLabel } from "/studio-editor.js";
import { manager, permissions } from "/studio-plugins.js";
import { deckEditor, releasePart } from "/studio-deck.js";
import { frameEditor } from "/studio-floating.js";

let packageEditor, deckOwner, deckContext;
const deckChips = new Map();
let host, draft, target, active, status, sample, controls = [], page = "gallery", source, revision, owner, locked = false;
export function connectStudio(service) { host = service; }
export function targetWidget(id) { target = id; }
export function studioControls() { return controls; }
export function closeStudio() { deckChips.clear(); active = false; packageEditor = undefined; sample = undefined; controls = []; colorPickers = []; draft = undefined; source = undefined; target = undefined; }
const group = name => make("div", { class: name });
const row = (...items) => { const r = group("se-row"); r.append(...items); return r; };
const panel = () => $("panel-studio");
const option = value => t("studio.option." + value);
const hint = text => make("p", { class: "note" }, text);
function note(text, success = false) {
	set(status, "class", success ? "se-success" : "se-status");
	putText(status, text);
	status.scrollIntoView?.({ block: "nearest" });
}
function click(label, run, primary = false) {
	const element = make("button", { type: "button", class: primary ? "primary" : "se-button" }, label);
	element.onclick = async () => {
		if (locked) return;
		locked = true;
		try { await run(); }
		catch (error) {
			note(error instanceof SyntaxError ? t("studio.badJSON") : error?.field ? t("studio.badField", { field: error.field }) :
				error?.code ? error.message : t("said.studio.invalid"));
		}
		finally { locked = false; }
	};
	controls.push(element);
	return element;
}
// Pick references by their names, never by a live field's contents. The
// native picker needs its options even before the page receives focus.
// Refresh them after a neighbouring control changes its name or key.
function dataPicker(label, field, { options, mode }) {
	const pick = make("select", { "aria-label": t("studio.dataFor", { label }) });
	const empty = () => make("option", { value: "" }, t("studio.chooseData"));
	let previous;
	controls.push(pick);
	const insert = click(t("studio.insertData"), () => {
		const token = pick.value;
		if (!token || !options().has(token)) return;
		const text = field.value;
		let a = field.selectionStart, b = field.selectionEnd;
		if (mode === "value") { a = 0; b = text.length; }
		if (mode === "arg" && a === b) {
			// A calculation or drawing coordinate is a comma-separated
			// argument. Replace the one at the caret, leaving the rest.
			a = text.slice(0, a).lastIndexOf(",") + 1;
			const end = text.indexOf(",", b);
			b = end < 0 ? text.length : end;
			while (a < b && text[a] === " ") a++;
		}
		field.value = text.slice(0, a) + token + text.slice(b);
		field.setSelectionRange(a + token.length, a + token.length);
		field.oninput();
		field.focus();
	});
	const update = () => set(insert, "disabled", !pick.value);
	const populate = () => {
		const entries = options(), old = pick.value;
		const signature = JSON.stringify([...entries]);
		if (previous === signature) return;
		previous = signature;
		pick.replaceChildren(empty(), ...Array.from(entries, ([key, caption]) =>
			make("option", { value: key }, caption + " · " + key)));
		pick.value = entries.has(old) ? old : "";
		update();
	};
	pick.onpointerdown = pick.onfocus = populate;
	pick.onchange = update;
	populate();
	const line = group("se-reference");
	line.append(pick, insert);
	return line;
}
function input(label, value, onEdit, lines = false, references) {
	const wrap = make("label", { class: "se-label" }, label);
	const field = lines ? make("textarea", { "aria-label": label }) : make("input", { "aria-label": label, autocomplete: "off" });
	field.value = String(value);
	field.oninput = () => { onEdit(field.value); sample?.(); };
	controls.push(field);
	wrap.append(field);
	if (!references) return wrap;
	const holder = group("se-bound");
	holder.append(wrap, dataPicker(label, field, references));
	return holder;
}
// Retain the text field for exact values, clearing and keyboard use. The
// native colour control always has a concrete fallback, even when inherited.
let colorPickers = [], colorRegion = "";
function palette(owner, inherit, write) {
	const fields = group("se-fields"), defaults = { paper: "#fbf6e4", accent: "#7b5a13", darkPaper: "#1c1a15", darkAccent: "#e5c271" };
	const original = owner?.colors ?? (owner ? {} : draft.layout);
	for (const key of paletteKeys) {
		const label = t("studio.key." + key);
		const wrap = group("se-color");
		const field = make("input", { "aria-label": label, autocomplete: "off", placeholder: t("studio.default"), maxlength: "7" });
		const picker = make("input", { type: "color", "aria-label": t("studio.pickColor", { label }) });
		function sync() {
			const root = inherit ? inherit() : owner ? draft.layout : {};
			const day = key === "darkAccent" ? "accent" : key === "darkPaper" ? "paper" : key;
			const value = original[key] ?? original[day] ?? root[key] ?? root[day];
			picker.value = /^#[a-f0-9]{6}$/i.test(value) ? value : defaults[key];
		}
		field.value = original[key] ?? "";
		colorPickers.push(sync);
		sync();
		const change = () => {
			const value = field.value.trim();
			if (value) original[key] = value; else delete original[key];
			if (owner) {
				if (Object.keys(original).length) owner.colors = original;
				else delete owner.colors;
			}
			write?.(owner?.colors);
			for (const update of colorPickers) update();
			sample?.();
		};
		field.oninput = change;
		picker.oninput = () => { field.value = picker.value; change(); };
		const text = make("label", { class: "se-label" }, label);
		text.append(field);
		wrap.append(text, picker);
		controls.push(field, picker);
		fields.append(wrap);
	}
	return fields;
}
function select(label, options, value, onEdit, text = v => v) {
	const wrap = make("label", { class: "se-label" }, label);
	const field = make("select", { "aria-label": label });
	for (const item of options) field.append(make("option", { value: item }, text(item)));
	field.value = value;
	field.onchange = () => { onEdit(field.value); sample?.(); };
	controls.push(field);
	wrap.append(field);
	return wrap;
}
const onOff = (name, value, edit) => select(name, ["on", "off"], value ? "on" : "off", v => edit(v === "on"), option);
function loadDraft() {
	colorRegion = "";
	packageEditor = { text: "", tab: "installed", fromDraft: false };
	filterText = filterSlot = filterKind = "";
	const state = host.state();
	draft = structuredClone(host.draft() ?? blankDesign());
	deckContext = target?.context;
	deckOwner = target?.deck ?? draft.plugins?.find(p => p.composer && state?.grants?.includes(p.id))?.id ?? "";
	revision = state?.revision;
	owner = host.owner();
	source = undefined;
}
export function studioChanged() {
	if (active) {
		if (revision === undefined) { loadDraft(); draw(); }
		else if (revision !== host.state()?.revision || owner !== host.owner()) note(t("said.studio.conflict"));
	}
}
export function showStudio() {
	if (active) return;
	active = true;
	page = target === ":plugins" ? "plugins" : target === ":review" ? "review" :
		target?.deck !== undefined ? "deck" : target ? "edit" : "gallery";
	loadDraft();
	draw();
	if (!host.state()) void host.refresh().catch(() => { if (active) note(t("said.studio.unavailable")); });
}
function goTo(name, id) {
	page = name;
	target = id;
	draw();
	panel().scrollTop = 0;
}
function nextId(base) {
	let value = base, i = 1;
	while (draft.widgets.some(w => w.id === value)) value = base.slice(0, 34) + "-" + (++i);
	return value;
}
function add(widget) {
	const added = { ...structuredClone(widget), id: nextId(widget.id) };
	draft.widgets.push(added);
	goTo("edit", added.id);
}
function duplicate(widget) {
	// A personal copy cannot continue to depend on a plugin that may be paused
	// or removed. Copy the linked views and rewrite their local ids as well.
	if (draft.plugins?.some(p => p.widgets.includes(widget.id)) || [...widgetParents(draft.widgets).values()].some(entry => entry.host === widget))
		return paste(widgetBundle(checkedDesign(draft), widget.id));
	add(widget);
}
function paste(source) {
	const at = draft.widgets.length;
	draft = appendWidgets(draft, source);
	goTo("edit", draft.widgets[at].id);
}
function setPlacement(w, slot) {
	if (slot !== "composer" && slot !== "actions") releasePart(draft, w.id);
	w.slot = slot;
}
function releaseWidget(w) {
	const entry = widgetParents(draft.widgets).get(w.id);
	if (entry) entry.outlet.entries = entry.outlet.entries.filter(item => item.widget !== w.id);
}
function placement(w, redraw = true) {
	const parent = widgetParents(draft.widgets).get(w.id);
	const allowed = w.mount ? slots.filter(slot => !["view", "page"].includes(slot)) : slots;
	if (!parent) return select(t(w.mount ? "studio.mountFallback" : "studio.place"), allowed, w.slot, v => {
		setPlacement(w, v);
		if (redraw) draw();
	}, v => t("studio.slot." + v));
	return row(hint(t("studio.nestedLabel", { child: w.title, host: parent.host.title })),
		click(t("studio.editParent"), () => goTo("edit", parent.host.id)),
		click(t("studio.releaseWidget"), () => { releaseWidget(w); draw(); }));
}
function remove(widget) {
	const owner = draft.plugins?.find(p => p.widgets.includes(widget.id));
	if (owner) return note(t("studio.pluginOwner", { name: owner.name }));
	releaseWidget(widget);
	releasePart(draft, widget.id);
	// References remain explicit. A deleted view is never silently retargeted.
	draft.widgets = draft.widgets.filter(w => w !== widget);
	goTo("widgets");
}
function review() {
	const base = host.state().design;
	const list = [make("h3", {}, t("studio.diff"))];
	if (JSON.stringify(draft.composer) !== JSON.stringify(base.composer)) {
		const describeRows = rows => rows.map(parts => parts.map(key => key.startsWith("@") ? key : t("studio.part." + key)).join(" · ")).join(" / ");
		list.push(make("strong", {}, t("studio.deckReview")), hint(draft.composer ? describeRows(draft.composer.rows) : t("studio.deckDefault")));
		for (const part of draft.composer?.variants ?? [])
			list.push(hint(t("studio.deckWhen." + part.when) + " · " + describeRows(part.rows)));
	}
	for (const p of draft.plugins ?? []) if (!samePlugin(base, draft, p.id)) {
		list.push(make("strong", {}, p.name + " · " + p.version), hint(p.description), permissions(pluginBundle(draft, p.id), false));
	}
	for (const p of base.plugins ?? []) if (!draft.plugins?.some(entry => entry.id === p.id)) list.push(make("strong", {}, "− " + p.name));
	for (const k of new Set([...Object.keys(base.layout), ...Object.keys(draft.layout)])) {
		const before = base.layout[k], after = draft.layout[k];
		if (JSON.stringify(before) === JSON.stringify(after)) continue;
		if (k === "regions") {
			for (const region of colorRegions) for (const key of paletteKeys) {
				const oldColor = before?.[region]?.[key], newColor = after?.[region]?.[key];
				if (oldColor !== newColor) list.push(row(
					make("strong", {}, t("studio.region." + region) + " · " + t("studio.key." + key)),
					make("span", {}, (oldColor ?? t("studio.default")) + " → " + (newColor ?? t("studio.default")))));
			}
			continue;
		}
		const show = value => value === undefined ? t("studio.default") : Array.isArray(value) ? value.map(id => t("studio.panel." + id)).join(", ") :
			Object.hasOwn(layoutChoices, k) ? option(value) : String(value);
		list.push(row(make("strong", {}, t("studio.key." + k)), make("span", {}, show(before) + " → " + show(after))));
	}
	for (const w of base.widgets) if (!draft.widgets.some(item => item.id === w.id)) list.push(make("span", {}, "− " + w.title));
	for (const w of draft.widgets) {
		const previous = base.widgets.find(item => item.id === w.id);
		if (JSON.stringify(w) === JSON.stringify(previous)) continue;
		const item = group("se-card");
		item.append(row(make("strong", {}, (previous ? "∆ " : "+ ") + w.title), click(t("studio.modify"), () => goTo("edit", w.id))),
			placement(w, false));
		if (w.icon) item.append(hint(t("studio.icon") + " · " + t("studio.icon." + w.icon)));
		if (["view", "page"].includes(w.slot)) item.append(onOff(t("studio.pinned"), w.pinned !== false, v => { w.pinned = v; }));
		if (previous?.mount && JSON.stringify(w.mount) !== JSON.stringify(previous.mount))
			item.append(hint("− " + t("studio.contribution", { widget: w.id, ...previous.mount })));
		if (w.mount) item.append(hint(t("studio.contribution", { widget: w.id, ...w.mount })));
		if (w.publish?.length) item.append(hint(t("studio.published", { fields: w.publish.join(", ") })));
		for (const link of w.links ?? []) item.append(hint(t("studio.linkLabel", { ...link, to: w.id })));
		function describe(block) {
			if (block.port) item.append(hint(t("studio.opensPort", { port: block.port })));
			for (const entry of block.entries ?? []) item.append(hint(t("studio.nestedLabel", { child: entry.widget, host: w.id })));
			if (block.kind === "component") item.append(codeDetails(block, inputSources(w, draft.widgets)));
			if (block.kind === "button") {
				const how = block.action === "insert" ? t("studio.position." + (block.position ?? "append")) : t("studio.action." + block.action);
				const destination = block.action === "settings" ? settingsLabel(block.target) : block.text ?? block.target ?? "";
				item.append(hint(block.label + " · " + how + " " + destination +
					(block.suffix ? "…" + block.suffix : "") + (block.action === "step" ? " (" + block.value + ")" : "")));
			}
			block.children?.forEach(describe);
		}
		describe(w.body);
		list.push(item);
	}
	return list;
}
function askForChanges(where, widget, block, mode) {
	if (revision !== host.state().revision || owner !== host.owner()) return note(t("said.studio.conflict"));
	host.ask(where, widget, checkedDesign(draft), block, mode);
}
const hasScript = b => b.kind === "component" || b.children?.some(hasScript);
function gallery() {
	const hero = group("se-hero");
	hero.append(make("h3", {}, t("studio.hero")), make("p", {}, t("studio.example")));
	let where = "";
	const location = select(t("studio.place"), ["", ...slots], where, v => { where = v; }, v => v ? t("studio.slot." + v) : t("studio.whole"));
	const scripted = click(t("studio.createCode"), () => askForChanges(where || "composer", undefined, undefined, "component"));
	hero.append(row(location, click(t("studio.ask"), () => askForChanges(where), true), scripted),
		hint(t("studio.galleryCodeHint")), hint(t("studio.reviewFirst")));
	const personal = [];
	for (const [index, design] of (host.state().gallery?.items ?? []).entries()) {
		const w = design.widgets[0];
		const card = group("se-card");
		card.append(row(make("strong", {}, w.title), make("span", { class: "note" }, t("studio.slot." + w.slot)),
			click(t("studio.addTemplate"), () => paste(design)),
			click(t("studio.forget"), async () => {
				await host.gallery({ action: "uncollect", index });
				draw();
			})));
		if (design.widgets.length > 1) card.append(hint(t("studio.linked", { count: design.widgets.length - 1 })));
		personal.push(card);
	}
	const examples = starters();
	const designs = group("se-designs");
	for (const { name, description, symbol, layout, widgets } of workspaces(examples)) {
		const item = click("", () => {
			if (revision !== host.state().revision || owner !== host.owner()) return note(t("said.studio.conflict"));
			const combined = appendWidgets(draft, { layout, widgets });
			host.preview(compose(combined, { layout }));
		});
		set(item, "class", "se-design");
		studioPalette(item, studioColors(layout));
		const title = make("strong", {}, name);
		title.prepend(icon(symbol));
		item.append(title, make("span", {}, description));
		designs.append(item);
	}
	const list = group("se-grid");
	for (const w of examples) {
		const item = click("", () => add(w));
		set(item, "class", "se-starter");
		item.append(widgetTitle(make("strong", {}, w.title), w), make("span", {}, t("studio.slot." + w.slot)));
		if (hasScript(w.body)) item.append(make("span", { class: "se-codeTag" }, t("studio.hasCode")));
		list.append(item);
	}
	return [hero, ...(personal.length ? [make("h3", {}, t("studio.myWidgets")), ...personal] : []),
		make("h3", {}, t("studio.tryDesign")), designs, make("h3", {}, t("studio.fromTemplate")), list];
}
let filterText = "", filterSlot = "", filterKind = "";
function orderWidgets(w, offset) {
	// Keep the order numbers and all other slots intact, including ties.
	const peers = draft.widgets.filter(item => item.slot === w.slot).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
	const orders = peers.map(item => item.order);
	const from = peers.indexOf(w);
	peers.splice(from + offset, 0, peers.splice(from, 1)[0]);
	let i = 0;
	draft.widgets = draft.widgets.map(item => {
		if (item.slot !== w.slot) return item;
		const next = peers[i], order = orders[i++];
		if (order === undefined) delete next.order; else next.order = order;
		return next;
	});
	draw();
}
// Keep the originals and their field identities. Removing the host later
// returns both children to their own slots.
function grouping() {
	const panel = make("details", { class: "se-card" });
	panel.append(make("summary", {}, t("studio.groupPair")));
	const occupied = widgetParents(draft.widgets);
	const reserved = new Set([...(draft.plugins ?? []).flatMap(p => p.widgets), ...deckKeys(draft.composer)
		.filter(key => key.startsWith("@")).map(key => key.slice(1))]);
	const pool = draft.widgets.filter(w => !w.mount && !occupied.has(w.id) && !reserved.has(w.id) && w.slot !== "view" && w.slot !== "page");
	if (pool.length < 2) {
		panel.append(hint(t("studio.noPair")));
		return panel;
	}
	const choices = new Map(pool.map(w => [w.id, w]));
	let first = pool[0].id, second = pool[1].id, kind = "split", slot = "view";
	const line = group("se-fields");
	const title = id => choices.get(id).title + " · " + id;
	line.append(select(t("studio.pairFirst"), choices.keys(), first, value => { first = value; }, title),
		select(t("studio.pairSecond"), choices.keys(), second, value => { second = value; }, title),
		select(t("studio.pairKind"), ["split", "tabs", "stack", "row"], kind, value => { kind = value; }, key => t("studio.kind." + key)),
		select(t("studio.pairSlot"), slots, slot, value => { slot = value; }, key => t("studio.slot." + key)));
	panel.append(hint(t("studio.pairHelp")), line, click(t("studio.pairBuild"), () => {
		if (first === second) return note(t("studio.samePair"));
		const items = [first, second].map(id => choices.get(id));
		const name = w => [...w.title.trim()].slice(0, 18).join("").trim();
		const captions = items.map(name);
		const children = items.map((w, index) => ({ kind: "outlet", label: captions[index], entries: [{ widget: w.id }] }));
		const label = captions.join(" · ");
		const body = { kind, children };
		if (kind === "split") Object.assign(body, { key: "width", label, initial: 50 });
		if (kind === "tabs") body.items = captions;
		const host = { id: nextId("pair"), title: label, slot, body };
		if (slot === "floating") host.frame = { x: 50, y: 30, width: 680, height: 420 };
		checkedDesign({ ...draft, widgets: [...draft.widgets, host] });
		add(host);
	}, true));
	return panel;
}

// The installed extension and the widget share these exact controls. Stage
// changes here until Apply, then commit the form against the values displayed.
function preferences(card, scope, id, widgets) {
	const entries = widgets.map(w => [w, widgetPreferences(w)]).filter(([, list]) => list.length);
	if (!entries.length) return;
	const state = host.state(), screen = status;
	const applied = () => state === host.state() && owner === host.owner() && revision === state.revision &&
		JSON.stringify(draft) === JSON.stringify(state.design);
	const form = make("details", { class: "sp-review sp-preferences" });
	form.append(make("summary", {}, t("studio.preferences")));
	card.append(form);
	if (!applied()) { form.append(hint(t("studio.prefApplyFirst"))); return; }
	form.append(hint(t("studio.prefHelp")));
	const edits = new Map(), reset = [];
	const record = (key, before, value) => {
		if (before === value) edits.delete(key);
		else edits.set(key, { key, before, value });
		set(save, "disabled", edits.size === 0);
	};
	for (const [widget, options] of entries) {
		const fields = group("se-fields");
		if (scope === "plugin") form.append(make("strong", {}, widget.title));
		for (const block of options) {
			const key = widget.id + "." + block.key, before = state.values[key] ?? null;
			const fallback = block.initial ?? (block.kind === "check" ? false : block.kind === "choice" ? block.items[0] : block.min);
			const value = before ?? fallback;
			const write = next => record(key, before, next);
			let field, restore;
			if (block.kind === "slider") {
				const label = make("label", { class: "se-label" }, block.label);
				const meter = make("strong");
				field = make("input", { type: "range", "aria-label": block.label, min: String(block.min), max: String(block.max) });
				const show = () => putText(meter, field.value + " (" + block.min + " – " + block.max + ")");
				field.value = String(value);
				show();
				field.oninput = () => { write(Number(field.value)); show(); };
				label.append(field, meter);
				fields.append(label);
				controls.push(field);
				restore = () => { field.value = String(fallback); show(); };
			} else {
				const toggle = block.kind === "check";
				const entry = toggle ? onOff(block.label, value, write) : select(block.label, block.items, value, write);
				field = entry.children[0];
				fields.append(entry);
				restore = () => { field.value = toggle ? (fallback ? "on" : "off") : fallback; };
			}
			reset.push(() => { restore(); record(key, before, null); });
		}
		form.append(fields);
	}
	const save = click(t("studio.prefSave"), async () => {
		if (!edits.size) return;
		if (!active || status !== screen || !applied()) return note(t("said.studio.conflict"));
		const changes = [...edits.values()];
		await host.change("configure", { scope, id, changes });
		if (active && status === screen && host.state().revision === state.revision + 1 &&
			changes.every(entry => (host.state().values[entry.key] ?? null) === entry.value)) {
			loadDraft();
			draw();
			note(t("studio.prefSaved"), true);
		}
	}, true);
	set(save, "disabled", true);
	const actions = row(save, click(t("studio.prefDefaults"), () => { for (const restore of reset) restore(); }));
	if (scope === "plugin") actions.append(click(t("studio.configAI"), () => {
		if (!active || status !== screen || !applied()) return note(t("said.studio.conflict"));
		if (edits.size) return note(t("studio.preferenceFirst"));
		const plugin = draft.plugins.find(item => item.id === id);
		askForChanges(undefined, undefined, plugin, "preferences");
	}));
	form.append(actions);
}

function widgets() {
	const nodes = [row(click(t("studio.custom"), () => add({ id: "widget", title: t("studio.newTitle"), slot: "workshop", body: { kind: "stack", children: [{ kind: "text", text: t("studio.sampleText") }] } }), true),
		click(t("studio.ask"), () => askForChanges(filterSlot || "workshop")))];
	if (!draft.widgets.length) return [...nodes, hint(t("studio.noWidgets"))];
	nodes.push(grouping());
	const search = make("input", { "aria-label": t("studio.searchWidgets"), placeholder: t("studio.searchWidgets"), autocomplete: "off", maxlength: "100" });
	search.value = filterText;
	controls.push(search);
	const list = [], none = hint(t("studio.noResult"));
	const empty = make("section");
	empty.append(none, click(t("studio.clearFilters"), () => { filterText = filterSlot = filterKind = ""; draw(); }));
	const plain = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
	const update = () => {
		let found = false;
		for (const { w, card, scripted } of list) {
			const visible = (!filterSlot || w.slot === filterSlot) && (!filterKind ||
				(filterKind === "component" ? scripted : (filterKind === "off") === (w.enabled === false))) &&
				plain(w.title + " " + w.id).includes(plain(filterText.trim()));
			set(card, "hidden", !visible);
			if (visible) found = true;
		}
		set(empty, "hidden", found);
	};
	search.oninput = () => { filterText = search.value; update(); };
	const labels = { all: "studio.any", on: "studio.shown", off: "studio.hidden", component: "studio.hasCode" };
	const filters = group("se-filters");
	filters.append(search,
		select(t("studio.place"), ["", ...slots], filterSlot, value => { filterSlot = value; update(); }, key => key ? t("studio.slot." + key) : t("studio.any")),
		select(t("studio.filter"), ["", "on", "off", "component"], filterKind, value => { filterKind = value; update(); }, key => t(labels[key || "all"])));
	nodes.push(filters, empty);
	const sorted = [...draft.widgets].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
	for (const w of sorted) {
		const card = make("section", { "aria-label": t("studio.widget", { title: w.title }) });
		const item = group("se-card"), scripted = hasScript(w.body);
		const caption = row(widgetTitle(make("strong", {}, w.title), w), make("code", {}, w.id));
		if (scripted) caption.append(hint(t("studio.hasCode")));
		const peers = sorted.filter(entry => entry.slot === w.slot);
		const index = peers.indexOf(w);
		const commands = row(click(t("studio.modify"), () => goTo("edit", w.id)),
			click(t("studio.duplicate"), () => duplicate(w)), click(t("studio.remove"), () => remove(w)));
		if (index > 0) commands.append(click(t("studio.up"), () => orderWidgets(w, -1)));
		if (index + 1 < peers.length) commands.append(click(t("studio.down"), () => orderWidgets(w, 1)));
		const fields = row(placement(w),
			onOff(t("studio.enabled"), w.enabled !== false, v => { w.enabled = v; update(); }));
		if (["view", "page"].includes(w.slot)) fields.append(onOff(t("studio.pinned"), w.pinned !== false, v => { w.pinned = v; }));
		item.append(caption, fields, commands);
		if (!draft.plugins?.some(p => p.widgets.includes(w.id))) preferences(item, "widget", w.id, [w]);
		card.append(item);
		list.push({ w, card, scripted });
		nodes.push(card);
	}
	update();
	return nodes;
}
function edit() {
	const w = draft.widgets.find(widget => widget.id === target);
	if (!w) return widgets();
	const ownerOf = widget => draft.plugins?.find(p => p.widgets.includes(widget.id));
	const plugin = ownerOf(w);
	const bundle = () => widgetBundle(checkedDesign(draft), w.id);
	const change = click(t("studio.askEdit"), () => askForChanges(w.slot, w));
	const back = click(t("studio.widgets"), () => goTo("widgets"));
	const saved = click(t("studio.collect"), async () => {
		const design = bundle(), gallery = host.state().gallery?.items ?? [];
		if (gallery.length >= 12 && !gallery.some(item => JSON.stringify(item) === JSON.stringify(design))) return note(t("studio.galleryFull"));
		await host.gallery({ action: "collect", design });
		note(t("studio.collected"), true);
	});
	const copyWidget = click(t("studio.copyWidget"), async () => {
		await copy(JSON.stringify(bundle(), null, 2));
		note(t("controls.copied"), true);
	});
	const trialReports = new Set();
	const sampleBox = make("div", { class: "se-sample", inert: true });
	const container = group("se-render");
	container.append(make("strong", {}, t("studio.sample")), sampleBox);
	sample = () => {
		for (const report of trialReports) putText(report, "");
		trialReports.clear();
		try {
			checkedDesign(draft);
			const state = host.state();
			const paused = plugin && (!state.grants?.includes(plugin.id) || !samePlugin(state.design, draft, plugin.id));
			sampleBox.replaceChildren(paused ? hint(t("studio.samplePaused")) : widgetSample(w, draft.layout, draft.widgets));
		} catch (error) {
			sampleBox.replaceChildren(hint(error?.field ? t("studio.badField", { field: error.field }) : t("said.studio.invalid")));
		}
	};
	sample();
	return [row(change, back),
		row(saved, copyWidget), hint(t("studio.collectHint")), container,
		...(w.slot === "floating" ? frameEditor(w, { group, input, hint }) : []),
		make("strong", {}, t("studio.widgetColors")), palette(w, () => slotColors(draft.layout, w.slot)),
		editWidget(w, draft.widgets.filter(entry => ownerOf(entry) === plugin), {
			row, group, input, select, click, refresh: draw, option, onOff, placement,
			plugin: plugin?.id,
			ports() {
				// Keep an unfinished port name editable, including duplicates.
				try { return pluginPorts(draft); } catch { return new Map(); }
			},
			recipe: (plugin ?? draft).composer, editChild: id => goTo("edit", id),
			blockPalette: (block, parents) => palette(block, () =>
				parents.reduce((colors, item) => inheritedColors(colors, item.colors), inheritedColors(slotColors(draft.layout, w.slot), w.colors))),
			askBlock: (kind, path) => askForChanges(w.slot, w, { kind, path }),
			async testBlock(block, report) {
				if (!report.isConnected) return;
				checkedDesign(draft);
				const code = JSON.stringify(draft);
				const valid = () => report.isConnected && active && code === JSON.stringify(draft);
				putText(report, t("studio.jsLoading"));
				set(report, "class", "note");
				const result = await testComponent(structuredClone(block), inputSources(w, draft.widgets), valid);
				if (!report.isConnected) return;
				if (!valid()) { putText(report, t("studio.scenarioChanged")); return; }
				set(report, "class", result ? "sp-error" : "se-success");
				putText(report, result?.reason ?? t("studio.stepsPassed"));
				trialReports.add(report);
			},
			shareCode: (path, block) => askForChanges(w.slot, w, { kind: block.kind, path, script: block.script }),
			preview: () => {
				if (revision !== host.state().revision || owner !== host.owner()) return note(t("said.studio.conflict"));
				host.preview(checkedDesign(draft));
			},
		}),
		hint(t("studio.bindings") + " " + bindings.map(name => "{{" + name + "}}").join("  "))];
}
function deck() {
	const plugins = draft.plugins ?? [];
	const plugin = plugins.find(p => p.id === deckOwner);
	const state = host.state();
	const current = plugins.find(p => p.composer && state.grants?.includes(p.id) && samePlugin(state.design, draft, p.id));
	const choose = [];
	if (plugins.length) choose.push(select(t("studio.deckOwner"), ["", ...plugins.map(p => p.id)], plugin?.id ?? "",
		id => { deckOwner = id; deckContext = undefined; draw(); }, id => {
			const p = plugins.find(item => item.id === id);
			return p ? p.name + " · " + p.id : t("studio.localDeck");
		}));
	if (plugin) choose.push(hint(t("studio.pluginDeck", { name: plugin.name })));
	if (current && current !== plugin) choose.push(row(hint(t("studio.activeDeck", { name: current.name })),
		click(t("studio.pluginOpen"), () => goTo("plugins"))));
	return [...choose, ...deckEditor(draft, { group, row, hint, click, select, draw, plugin, chips: deckChips,
		context: deckContext, chooseContext: value => { deckContext = value; draw(); },
		ask: () => plugin ? askForChanges("composer", undefined, { plugin }, "pluginDeck") : askForChanges("composer", undefined, undefined, "deck") })];
}
function layoutPalette(values) {
	const region = colorRegion;
	const field = group("se-card");
	const name = id => id ? t("studio.region." + id) : t("studio.whole");
	const scope = select(t("studio.key.regions"), ["", ...colorRegions], region, id => {
		colorRegion = id;
		draw();
	}, name);
	const owner = region ? { colors: values.regions?.[region] } : undefined;
	const preview = group("se-swatch");
	preview.append(make("strong", {}, name(region)), make("span", {}, t("studio.key.accent")));
	const sample = () => studioPalette(preview, studioColors(values, owner?.colors));
	function update(colors) {
		if (!region) return;
		if (colors) (values.regions ??= {})[region] = colors;
		else if (values.regions) {
			delete values.regions[region];
			if (!Object.keys(values.regions).length) delete values.regions;
		}
	}
	const fields = palette(owner, undefined, colors => { update(colors); sample(); });
	const line = row(scope);
	if (region) line.append(click(t("studio.resetRegion"), () => {
		update();
		draw();
	}));
	sample();
	field.append(line, fields, preview);
	return field;
}
function layout() {
	const grid = group("se-fields"), values = draft.layout;
	function setValue(key, value) { if (value === "") delete values[key]; else values[key] = value; }
	for (const [k, choices] of Object.entries(layoutChoices)) {
		grid.append(select(t("studio.key." + k), ["", ...choices], values[k] ?? "", v => setValue(k, v), v => v ? option(v) : t("studio.default")));
	}
	for (const [k, [lo, hi]] of Object.entries(layoutRanges)) {
		grid.append(input(t("studio.key." + k) + " (" + lo + "–" + hi + ")", values[k] ?? "", v => setValue(k, v.trim() ? Number(v) : "")));
	}
	grid.append(input(t("studio.key.placeholder"), values.placeholder ?? "", v => setValue("placeholder", v.trim())));
	const colors = layoutPalette(values);
	const order = group("se-card");
	order.append(make("strong", {}, t("studio.key.panels")));
	const names = values.panels ?? [...panels];
	for (const name of [...names, ...panels.filter(n => !names.includes(n))]) {
		const i = names.indexOf(name);
		const line = row(onOff(t("studio.panel." + name), i !== -1, enabled => {
			values.panels = enabled ? [...names, name] : names.filter(n => n !== name);
			draw();
		}));
		const swap = by => { values.panels = names.slice(); values.panels.splice(i, 1); values.panels.splice(i + by, 0, name); draw(); };
		if (i > 0) line.append(click(t("studio.up"), () => swap(-1)));
		if (i >= 0 && i < names.length - 1) line.append(click(t("studio.down"), () => swap(1)));
		order.append(line);
	}
	return [grid, hint(t("studio.colorHelp")), colors, order, click(t("studio.resetLayout"), () => { draft.layout = {}; colorRegion = ""; draw(); })];
}
function library() {
	const state = host.state();
	const nodes = [hint(t("studio.libraryHint"))];
	let name = "";
	nodes.push(row(input(t("studio.saveName"), "", v => { name = v; }), click(t("studio.bookmark"), async () => {
		await host.change("bookmark", { name: name.trim() });
		loadDraft(); draw();
	}, true)));
	for (const saved of state.library) {
		nodes.push(row(make("strong", {}, saved), click(t("studio.preview"), () => host.load(saved)),
			click(t("studio.forget"), async () => { await host.change("forget", { name: saved }); loadDraft(); draw(); })));
	}
	return nodes;
}
// An explicit local choice fills Source only. Validate before showing
// anything and ignore a late read after editing, choosing again or closing.
function importFile(plugin = false) {
	const label = make("label", { class: "se-label" }, t("studio.openFile"));
	const file = make("input", { type: "file", accept: ".json,application/json", "aria-label": t("studio.openFile") });
	const screen = status;
	let generation = 0;
	file.onchange = async () => {
		const item = file.files?.[0], attempt = ++generation;
		const editing = () => plugin ? packageEditor.tab === "catalog" ? packageEditor.catalogText : packageEditor.text : source;
		const before = editing();
		if (!item) return;
		file.value = "";
		if (!(item.size > 0 && item.size <= 256 * 1024)) return note(t("studio.fileSize"));
		const pending = () => active && status === screen && editing() === before && attempt === generation;
		try {
			const text = await item.text();
			if (!pending()) return;
			const data = JSON.parse(text);
			const catalog = plugin && data?.format === "sepia.catalog/1";
			const clean = (catalog ? checkedCatalog : plugin ? checkedPlugin : checkedDesign)(data);
			const pretty = JSON.stringify(clean, null, 2);
			const value = new TextEncoder().encode(pretty).length <= 256 * 1024 ? pretty : JSON.stringify(clean);
			if (catalog) packageEditor = { tab: "catalog", catalogText: value, text: "", fromDraft: false };
			else if (plugin) packageEditor = { tab: "import", text: value, fromDraft: false }; else source = value;
			draw();
			note(t(catalog ? "studio.catalogReady" : plugin ? "studio.pluginReady" : "studio.fileReady"), true);
		} catch (error) {
			if (pending()) note(error instanceof SyntaxError ? t("studio.badJSON") : t("studio.badFile"));
		}
	};
	controls.push(file);
	label.append(file);
	return label;
}
function plugins() {
	const screen = status;
	const valid = () => active && screen === status && revision === host.state().revision && owner === host.owner();
	return manager(draft, {
		row, click, input, onOff, host, note, valid, preferences, source: packageEditor,
		importFile: () => importFile(true),
		editDeck: id => { deckOwner = id; deckContext = undefined; goTo("deck"); },
		editWidget: id => goTo("edit", id),
		async switchWidget(id, widget, enabled) {
			await host.change("switch_widget", { id, widget, enabled });
			if (active && status === screen) { loadDraft(); packageEditor.widgets = id; draw(); }
		},
		update(tab, text, fromDraft = false) {
			packageEditor.tab = tab;
			if (typeof text === "string") {
				packageEditor.text = text;
				packageEditor.fromDraft = fromDraft;
			}
			draw();
		},
		adaptExample: sample => askForChanges(undefined, undefined, sample, "sample"),
		ask: (plugin, manifest, reason) => askForChanges(undefined, undefined, { plugin, manifest, reason }, "plugin"),
		preview(design) { host.preview(checkedDesign(design)); },
		async authorize(id, allow) {
			await host.change("grant", { id, allow });
			if (active && status === screen) { loadDraft(); draw(); }
		},
	});
}
function inspect() {
	source ??= JSON.stringify(draft, null, 2);
	return [hint(t("studio.sourceHint")), importFile(), input(t("studio.json"), source, value => { source = value; }, true),
		row(click(t("studio.copyDesign"), async () => {
			const clean = checkedDesign(JSON.parse(source));
			await copy(JSON.stringify(clean, null, 2));
			note(t("controls.copied"), true);
		}),
		click(t("studio.addFromJson"), () => paste(JSON.parse(source))),
		click(t("studio.readJson"), () => { draft = checkedDesign(JSON.parse(source)); source = undefined; goTo("widgets"); }))];
}
function draw() {
	if (!active) return;
	const before = controls.indexOf(focused());
	deckChips.clear();
	controls = [];
	colorPickers = [];
	sample = undefined;
	status = make("p", { class: "se-status" });
	const state = host.state();
	const top = group("se-top");
	const reload = () => host.refresh().then(() => { if (active) { loadDraft(); draw(); } });
	if (!state) {
		top.append(hint(t("studio.loading")), click(t("studio.reload"), reload), status);
		panel().replaceChildren(top);
		return;
	}
	const nav = row();
	for (const [id, label] of [["gallery", "studio.gallery"], ["widgets", "studio.widgets"], ["deck", "studio.composeTab"], ["plugins", "studio.plugins"], ["layout", "studio.layout"], ["library", "studio.library"], ["source", "studio.source"]]) {
		const tab = click(t(label), () => goTo(id));
		set(tab, "aria-pressed", String(page === id || (id === "widgets" && page === "edit")));
		nav.append(tab);
	}
	const preview = click(t("studio.preview"), () => {
		if (revision !== host.state().revision || owner !== host.owner()) return note(t("said.studio.conflict"));
		host.preview(checkedDesign(page === "source" && source !== undefined ? JSON.parse(source) : draft));
	}, true);
	const commands = row(preview);
	for (const [key, label] of [["undo", "studio.undo"], ["redo", "studio.redo"]]) if (state[key]) {
		commands.append(click(t(label), async () => { await host.change(key); loadDraft(); draw(); }));
	}
	commands.append(click(t("studio.reset"), () => host.preview(blankDesign())), click(t("studio.reload"), reload));
	top.append(nav, commands, status);
	const content = group(page === "source" ? "se-content se-source" : "se-content");
	if (page !== "source") source = undefined;
	content.append(...({ gallery, widgets, deck, plugins, layout, edit, library, review, source: inspect })[page]());
	panel().replaceChildren(top, content);
	if (before >= 0) controls[before]?.focus();
}
onLanguageChange(draw);
