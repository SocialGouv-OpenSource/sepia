// An outline editor for the same tree as compose_ui. Every container can
// accept any other block. Moving a tab also moves its caption.
import { t } from "/i18n.js";
import { make } from "/dom.js";
import { adjustableControl, inputSources, preferenceKinds, widgetPreferences, widgetParents, deckKeys, nativeActions, kinds, containers, bindings, shapes, comparisons, insertions, operations, panels, widgetIcons, widgetSettings, acceptsLook, lookChoices } from "../../extensions/shared/studio-design.ts";
import { newBlock, newMark } from "/studio-catalog.js";

const styled = new WeakSet();
// Common contexts are also available without writing a binding or a
// Boolean literal. A manually authored condition keeps its full editor.
const contextual = new Map([
	["narrow", ["studio.deckWhen.narrow", { key: "{{narrow}}", equals: true }]],
	["wide", ["studio.whenWide", { key: "{{narrow}}", equals: false }]],
	["empty", ["studio.deckWhen.empty", { key: "{{empty}}", equals: true }]],
	["writing", ["studio.whenWriting", { key: "{{empty}}", equals: false }]],
	["running", ["studio.deckWhen.running", { key: "{{running}}", equals: true }]],
	["idle", ["studio.whenIdle", { key: "{{running}}", equals: false }]],
	["attachments", ["studio.deckWhen.attachments", { key: "{{attachments}}", atLeast: 1 }]],
	["questions", ["studio.deckWhen.questions", { key: "{{questions}}", atLeast: 1 }]],
]);


function freshKey(widget, preferred) {
	const taken = new Set([...(widget.links ?? []), ...(widget.computed ?? [])].map(item => item.key));
	function collect(b) { if (b.key) taken.add(b.key); b.children?.forEach(collect); }
	collect(widget.body);
	if (preferred && !taken.has(preferred)) return preferred;
	let i = 1;
	while (taken.has("field" + i)) i++;
	return "field" + i;
}
const depth = block => 1 + Math.max(0, ...(block.children ?? []).map(depth));
const move = (items, from, to) => items.splice(to, 0, items.splice(from, 1)[0]);
const lines = text => text.split("\n").map(row => row.trim()).filter(Boolean);
const numberOrText = text => text.trim() && String(Number(text)) === text ? Number(text) : text;

export function settingsLabel(key) {
	const labels = { appearance: "html.tabAppearance", language: "html.tabLanguage", harness: "harness.title", studio: "studio.title", shortcuts: "html.tabShortcuts" };
	return t(labels[key]);
}
// Both ends are edited in the same draft. No control values are needed
// to author a connection, and it only takes effect when the draft is used.
function connections(widget, widgets, ui) {
	const { row, input, select, click, refresh, onOff } = ui;
	const published = widget.publish ?? [], links = widget.links ?? [];
	const section = make("details", { class: "se-card", open: !!(links.length || published.length) });
	const hint = text => make("p", { class: "note" }, text);
	section.append(make("summary", {}, t("studio.connections")), hint(t("studio.linkHelp")));
	const options = new Map();
	for (const source of widgets) {
		if (source === widget || (source.scope ?? "shared") !== (widget.scope ?? "shared")) continue;
		for (const [field, { control }] of inputSources(source, [])) {
			if (links.some(link => link.from === source.id && link.field === field)) continue;
			if ((source.publish?.length ?? 0) >= 12 && !source.publish.includes(field)) continue;
			const id = source.id + "." + field;
			options.set(id, { source, field, label: source.title + " · " + control.label + " (" + id + ")" });
		}
	}
	function allowButtons(source, field, enabled) {
		if (!source) return;
		if (enabled) {
			if (!source.adjustable?.includes(field)) source.adjustable = [...(source.adjustable ?? []), field];
		} else if (source.adjustable && !widgets.some(item =>
			item.links?.some(link => link.adjust && link.from === source.id && link.field === field))) {
			source.adjustable = source.adjustable.filter(key => key !== field);
			if (!source.adjustable.length) delete source.adjustable;
		}
	}
	const inputs = inputSources(widget, widgets);
	for (const link of links) {
		const id = link.from + "." + link.field;
		const field = inputs.get(link.key);
		section.append(row(input(t("studio.linkAlias", { id }), link.key, v => { link.key = v; }),
			click(t("studio.unlink", { id }), () => {
				widget.links = links.filter(item => item !== link);
				if (!widget.links.length) delete widget.links;
				if (link.adjust) allowButtons(field?.source, link.field, false);
				refresh();
			})));
		if (adjustableControl(field?.control) || link.adjust)
			section.append(onOff(t("studio.allowButtons", { id }), !!link.adjust, enabled => {
				if (enabled) link.adjust = true; else delete link.adjust;
				allowButtons(field?.source, link.field, enabled);
				refresh();
			}));
	}
	if (options.size && links.length < 12) {
		let choice = options.keys().next().value;
		section.append(row(select(t("studio.linkFrom"), [...options.keys()], choice, v => { choice = v; }, id => options.get(id).label),
			click(t("studio.linkInput"), () => {
				const { source, field } = options.get(choice);
				if (!source.publish?.includes(field)) source.publish = [...(source.publish ?? []), field];
				widget.links = [...links, { from: source.id, field, key: freshKey(widget, field) }];
				refresh();
			})));
	} else if (!links.length) section.append(hint(t("studio.noSources")));
	const fields = inputSources(widget, []);
	for (const field of new Set([...published, ...fields.keys()])) {
		const readers = widgets.filter(item => item.links?.some(link => link.from === widget.id && link.field === field));
		if (readers.length && fields.has(field)) {
			section.append(hint(t("studio.fieldReaders", { field, names: readers.map(w => w.title).join(", ") })));
			continue;
		}
		if (published.length < 12 || published.includes(field))
			section.append(onOff(t("studio.shareField", { field }), published.includes(field), enabled => {
				widget.publish = enabled ? [...published, field] : published.filter(key => key !== field);
				if (!widget.publish.length) delete widget.publish;
				if (!enabled) allowButtons(widget, field, false);
				refresh();
			}));
	}
	return section;
}

function scenarioEditor(block, ui) {
	const { group, row, click, select, input, onOff, refresh } = ui;
	const section = group("se-block");
	const steps = block.scenario ?? [];
	section.append(make("strong", {}, t("studio.scenario")), make("p", { class: "note" }, t("studio.scenarioHelp")));
	for (const [index, step] of steps.entries()) {
		const n = index + 1, line = group("se-fields");
		const kind = typeof step.value;
		line.append(input(t("studio.stepEvent", { n }), step.event, value => { step.event = value; }),
			select(t("studio.stepValueKind", { n }), ["undefined", "string", "boolean", "number"], kind, value => {
				if (value === "undefined") delete step.value;
				else step.value = value === "string" ? "" : value === "number" ? 1 : true;
				refresh();
			}, key => t(({ undefined: "studio.stepClick", boolean: "studio.stepCheck", number: "studio.stepNumber", string: "studio.stepChoice" })[key])));
		if (kind === "boolean") line.append(onOff(t("studio.stepValue", { n }), step.value, value => { step.value = value; }));
		else if (kind !== "undefined") line.append(input(t("studio.stepValue", { n }), step.value,
			value => { step.value = kind === "number" ? Number(value) : value; }));
		line.append(input(t("studio.stepExpect", { n }), step.expect ?? "", value => {
			if (value) step.expect = value; else delete step.expect;
		}));
		const commands = row();
		if (index) commands.append(click(t("studio.up"), () => { move(steps, index, index - 1); refresh(); }));
		if (n < steps.length) commands.append(click(t("studio.down"), () => { move(steps, index, index + 1); refresh(); }));
		commands.append(click(t("studio.removeStep", { n }), () => {
			steps.splice(index, 1);
			if (!steps.length) delete block.scenario;
			refresh();
		}));
		section.append(line, commands);
	}
	const actions = row();
	if (steps.length < 4) actions.append(click(t("studio.addStep"), () => {
		block.scenario = [...steps, { event: "next" }];
		refresh();
	}));
	const report = make("p", { class: "note" });
	actions.append(click(t("studio.trySteps"), () => ui.testBlock(block, report)));
	section.append(actions, report);
	return section;
}

// The extension name belongs to the provider. A contribution does not
// depend on that package being present, or on its current authorizations.
function mountEditor(widget, widgets, ui) {
	if (!widget.mount && (["page", "view"].includes(widget.slot) || widgetParents(widgets).has(widget.id) ||
		deckKeys(ui.recipe).includes("@" + widget.id))) return;
	const { row, input, select, refresh } = ui;
	const section = make("details", { class: "se-card", open: !!widget.mount });
	const choices = new Map([["", t("studio.noMount")]]);
	for (const [key, owner] of ui.ports()) {
		if (owner.plugin !== ui.plugin) choices.set(key, owner.widget.title + " · " + key);
	}
	const id = widget.mount ? widget.mount.plugin + "." + widget.mount.port : "";
	choices.set("*", t("studio.otherPort"));
	const value = choices.has(id) ? id : "*";
	section.append(make("summary", {}, t("studio.joinSlot")), make("p", { class: "note" }, t("studio.mountHelp")),
		select(t("studio.hostSlot"), [...choices.keys()], value, v => {
			if (v === "") delete widget.mount;
			else if (v === "*") widget.mount = { plugin: "", port: "" };
			else {
				const [plugin, port] = v.split(".");
				widget.mount = { plugin, port };
			}
			refresh();
		}, v => choices.get(v)));
	if (value === "*") section.append(row(
		input(t("studio.hostId"), widget.mount.plugin, v => { widget.mount.plugin = v; }),
		input(t("studio.portId"), widget.mount.port, v => { widget.mount.port = v; })));
	return section;
}

export function editWidget(widget, widgets, ui) {
	const { row, group, input, select, click, refresh, option, onOff } = ui;
	function references(mode, calculation) {
		const result = new Map();
		const checklists = ["checked", "total"].includes(calculation?.op);
		const targets = { step: ["counter", "slider"], toggle: ["check"], clear: [] }[mode];
		function collect(b) {
			if (b.key && b.kind !== "component" && (!targets || b.preference !== "panel") && (!checklists || b.kind === "checklist") && (!targets?.length || targets.includes(b.kind))) {
				result.set(targets ? b.key : "{{local." + b.key + "}}", b.label);
			}
			b.children?.forEach(collect);
		}
		collect(widget.body);
		for (const [key, { source, control, adjust }] of inputSources(widget, widgets)) {
			if (targets && !(adjust && targets.includes(control.kind))) continue;
			if (source !== widget && (!checklists || control.kind === "checklist"))
				result.set(targets ? key : "{{local." + key + "}}", source.title + " · " + control.label);
		}
		if (targets || checklists) return result;
		for (const item of mode === "component" ? [] : widget.computed ?? []) {
			if (item === calculation) break;
			if (item.key) result.set("{{local." + item.key + "}}", t("studio.op." + item.op));
		}
		for (const key of bindings) result.set("{{" + key + "}}", t("studio.binding." + key));
		return result;
	}
	const bound = (label, value, change, lines = false, mode = "text", calculation) =>
		input(label, value, change, lines, {
			options: () => references(mode, calculation),
			mode: ["step", "clear", "toggle"].includes(mode) ? "value" : mode,
		});
	const outer = group("se-editor");
	const settings = group("se-fields");
	settings.append(
		input(t("studio.name"), widget.title, v => { Object.assign(widget, { title: v }); }),
		ui.placement(widget),
		select(t("studio.icon"), ["", ...widgetIcons], widget.icon ?? "", v => {
			if (v) widget.icon = v; else delete widget.icon;
		}, v => v ? t("studio.icon." + v) : t("studio.noIcon")),
		select(t("studio.frame"), ["card", "quiet", "plain", "accent"], widget.chrome ?? "card", v => { widget.chrome = v; }, option),
		input(t("studio.order"), widget.order ?? 0, v => { widget.order = Number(v); }),
		onOff(t("studio.enabled"), widget.enabled !== false, v => { widget.enabled = v; }),
		onOff(t("studio.collapsed"), !!widget.collapsed, v => { widget.collapsed = v; }),
		select(t("studio.inputScope"), widgetPreferences(widget).length ? ["shared"] : ["shared", "thread"], widget.scope ?? "shared", v => {
			if (v === "thread") widget.scope = v; else delete widget.scope;
			refresh();
		}, v => t(v === "thread" ? "studio.perThread" : "studio.sharedInputs")),
	);
	if (["page", "view"].includes(widget.slot)) settings.append(onOff(t("studio.pinned"), widget.pinned !== false, v => { widget.pinned = v; }));
	outer.append(settings, make("p", { class: "note" }, t("studio.scopeHelp")), make("p", { class: "note" }, t("studio.bindingHint")), make("code", {}, widget.id));
	if (widgetPreferences(widget).length) outer.append(make("p", { class: "note" }, t("studio.prefShared")));
	outer.append(connections(widget, widgets, ui));
	const mount = mountEditor(widget, widgets, ui);
	if (mount) outer.append(mount);
	function appearance(block, parents) {
		const fields = group("se-fields");
		for (const [key, choices] of Object.entries(lookChoices)) {
			if (!acceptsLook(block.kind, key)) continue;
			const values = choices.filter(value => value !== "spread" || block.kind === "row");
			fields.append(select(t("studio.look." + key), ["", ...values], block.look?.[key] ?? "", value => {
				if (value) (block.look ??= {})[key] = value;
				else if (block.look) {
					delete block.look[key];
					if (!Object.keys(block.look).length) delete block.look;
				}
			}, value => !value ? t("studio.default") : key === "icon" ? t("studio.icon." + value) : option(value)));
		}
		const panel = group("se-appearance");
		panel.append(fields, ui.blockPalette(block, parents), click(t("studio.clearLook"), () => {
			delete block.look;
			delete block.colors;
			refresh();
		}));
		return panel;
	}
	function conditionEditor(fields, block) {
		if (block.when) {
			const selected = [...contextual].find(([, [, test]]) =>
				Object.entries(test).every(([key, value]) => block.when[key] === value))?.[0] ?? "";
			fields.append(select(t("studio.whenPreset"), ["", ...contextual.keys()], selected, key => {
				block.when = key ? { ...contextual.get(key)[1] } : { key: "{{words}}", atLeast: 1 };
				refresh();
			}, key => t(key ? contextual.get(key)[0] : "studio.whenOther")));
			if (selected) {
				fields.append(click(t("studio.noCondition"), () => { delete block.when; refresh(); }));
				return;
			}
			const match = comparisons.find(key => Object.hasOwn(block.when, key));
			const name = { equals: "studio.equals", differs: "studio.differs", atLeast: "studio.atLeast", below: "studio.below" };
			fields.append(bound(t("studio.condition"), block.when.key, v => { block.when.key = v; }, false, "value"),
				select(t("studio.compareValue"), comparisons, match, v => {
					const value = block.when[match];
					const numeric = v === "atLeast" || v === "below";
					block.when = { key: block.when.key, [v]: numeric && typeof value !== "number" ? 1 : value };
					refresh();
				}, v => t(name[v])),
				input(t("studio.threshold"), block.when[match], v => {
					block.when[match] = match === "atLeast" || match === "below" ? Number(v) :
						v === "true" ? true : v === "false" ? false : numberOrText(v);
				}),
				click(t("studio.noCondition"), () => { delete block.when; refresh(); }));
		} else fields.append(click(t("studio.addCondition"), () => { block.when = { key: "{{words}}", atLeast: 1 }; refresh(); }));
	}
	function outletEditor(block) {
		const panel = group("se-card");
		const parents = widgetParents(widgets);
		const deck = new Set(deckKeys(ui.recipe));
		const ancestors = new Set();
		for (let item = widget; item && !ancestors.has(item.id); item = parents.get(item.id)?.host) ancestors.add(item.id);
		const height = root => {
			const nested = [...parents].filter(([, entry]) => entry.host.id === root).map(([id]) => id);
			return 1 + Math.max(0, ...nested.map(height));
		};
		const choices = widgets.filter(item => !item.mount && !["view", "page"].includes(item.slot) && !parents.has(item.id) &&
			!deck.has("@" + item.id) && !ancestors.has(item.id) && ancestors.size + height(item.id) <= 4);
		const title = id => (widgets.find(w => w.id === id)?.title ?? id) + " · " + id;
		panel.append(make("p", { class: "note" }, t("studio.outletHint")),
			input(t("studio.publishPort"), block.port ?? "", v => { if (v) block.port = v; else delete block.port; }),
			make("p", { class: "note" }, t("studio.portHelp")),
			onOff(t("studio.firstMatch"), !!block.first, v => { if (v) block.first = true; else delete block.first; }));
		for (const [i, entry] of block.entries.entries()) {
			const bar = row(make("strong", {}, title(entry.widget)));
			const shift = offset => { move(block.entries, i, i + offset); refresh(); };
			if (i) bar.append(click(t("studio.up"), () => shift(-1)));
			if (i + 1 < block.entries.length) bar.append(click(t("studio.down"), () => shift(1)));
			bar.append(click(t("studio.editChild"), () => ui.editChild(entry.widget)),
				click(t("studio.releaseWidget"), () => { block.entries.splice(i, 1); refresh(); }));
			const fields = group("se-fields");
			conditionEditor(fields, entry);
			panel.append(bar, fields);
		}
		if (choices.length && block.entries.length < 12) {
			let next = choices[0].id;
			panel.append(row(select(t("studio.childChoice"), choices.map(w => w.id), next, id => { next = id; }, title),
				click(t("studio.embedWidget"), () => { block.entries.push({ widget: next }); refresh(); })));
		} else if (!block.entries.length) panel.append(make("p", { class: "note" }, t("studio.outletNone")));
		return panel;
	}
	function edit(block, path, parent, index, parents = []) {
		const node = group("se-block");
		const bar = row(make("strong", {}, t("studio.kind." + block.kind)));
		const shift = offset => {
			for (const values of [parent.children, parent.kind === "tabs" && parent.items]) if (values) move(values, index, index + offset);
			refresh();
		};
		if (parent) {
			bar.append(click(t("studio.askBlock"), () => ui.askBlock(block.kind, path)));
			if (index > 0) bar.append(click(t("studio.up"), () => shift(-1)));
			if (index < parent.children.length - 1) bar.append(click(t("studio.down"), () => shift(1)));
			if (parent.kind !== "split" && parent.children.length > 1) bar.append(click(t("studio.remove"), () => {
				parent.children.splice(index, 1);
				if (parent.kind === "tabs") parent.items.splice(index, 1);
				refresh();
			}));
		}
		const replace = replacement => {
			if (parent) parent.children[index] = replacement;
			else widget.body = replacement;
			refresh();
		};
		if (block.children?.length === 1) bar.append(click(t("studio.unwrap"), () => replace(block.children[0])));
		if (block.kind === "split") bar.append(click(t("studio.unsplit"), () => replace({ kind: "stack", children: block.children })));
		node.append(bar);
		if (parent?.kind === "tabs") node.append(input(t("studio.tabLabel"), parent.items[index], v => { parent.items[index] = v; }));
		const fields = group("se-fields");
		fields.append(select(t("studio.tone"), ["normal", "muted", "accent", "strong"], block.tone ?? "normal", v => { block.tone = v; }, option));
		if (path.length + depth(block) < 6) fields.append(select(t("studio.wrap"), ["", ...containers], "", kind => {
			if (kind) replace({ ...newBlock(kind), children: [block] });
		}, v => v ? t("studio.kind." + v) : t("studio.chooseGroup")));
		if ("label" in block) fields.append(input(t("studio.label"), block.label, v => { block.label = v; }));
		if ("key" in block) fields.append(input(t("studio.fieldKey"), block.key, v => { block.key = v; }));
		if (block.kind === "grid") fields.append(select(t("studio.columns"), ["1", "2", "3", "4"], String(block.columns), v => { block.columns = Number(v); }));
		if (block.kind === "split") {
			fields.append(input(t("studio.splitRatio"), block.initial ?? 50, value => { block.initial = Number(value); }));
			node.append(make("p", { class: "note" }, t("studio.splitHelp")));
		}
		if (block.kind === "timer") {
			fields.append(input(t("studio.minutes"), block.minutes, v => { block.minutes = Number(v); }),
				onOff(t("studio.pomodoro"), "rounds" in block, enabled => {
					if (enabled) { block.rest = 5; block.rounds = 4; }
					else { delete block.rest; delete block.rounds; }
					refresh();
				}));
			if ("rounds" in block) fields.append(input(t("studio.rest"), block.rest, v => { block.rest = Number(v); }),
				input(t("studio.rounds"), block.rounds, v => { block.rounds = Number(v); }));
		}
		if (block.kind === "drawing") {
			fields.append(input(t("studio.sceneHeight"), block.height, v => { block.height = Number(v); }));
			node.append(make("p", { class: "note" }, t("studio.sceneHint")));
			for (const [j, mark] of block.marks.entries()) {
				const layer = group("se-card");
				const selectors = group("se-fields");
				selectors.append(select(t("studio.shape"), shapes, mark.shape, v => {
					block.marks[j] = { ...newMark(v), ink: mark.ink };
					refresh();
				}, v => t("studio.shape." + v)), input(t("studio.ink"), mark.ink, v => { mark.ink = v.trim(); }));
				if (mark.shape === "line" || mark.shape === "arc") selectors.append(input(t("studio.weight"), mark.weight ?? 2, v => { mark.weight = Number(v); }));
				layer.append(selectors, bound(t("studio.coordinates"), mark.points.join(", "), v => {
					mark.points = v.split(",").map(a => numberOrText(a.trim()));
				}, false, "arg"));
				const actions = row();
				if (j > 0) actions.append(click(t("studio.up"), () => { move(block.marks, j, j - 1); refresh(); }));
				if (j + 1 < block.marks.length) actions.append(click(t("studio.down"), () => { move(block.marks, j, j + 1); refresh(); }));
				if (block.marks.length > 1) actions.append(click(t("studio.remove"), () => { block.marks.splice(j, 1); refresh(); }));
				layer.append(actions);
				node.append(layer);
			}
			if (block.marks.length < 36) node.append(click(t("studio.addMark"), () => { block.marks.push(newMark("circle")); refresh(); }));
		}
		if (block.kind === "slider") fields.append(
			input(t("studio.minimum"), block.min, v => { block.min = Number(v); }),
			input(t("studio.max"), block.max, v => { block.max = Number(v); }));
		if (block.kind === "progress") {
			fields.append(bound(t("studio.value"), block.value, v => { block.value = numberOrText(v); }, false, "value"),
				input(t("studio.max"), block.max ?? 100, v => { block.max = Number(v); }));
		}
		if (block.kind === "button") {
			const views = widgets.filter(w => w.slot === "view" || w.slot === "page").map(w => w.id);
			const choices = ["insert", "native", "focus", "panel", "view", "studio", "settings", "toggle", "clear", "step"]
				.filter(action => action !== "view" || views.length || block.action === "view");
			fields.append(select(t("studio.action"), choices, block.action, v => {
				Object.assign(block, { action: v });
				delete block.position;
				delete block.shortcut;
				delete block.suffix;
				delete block.text;
				delete block.target;
				delete block.value;
				if (v === "step") block.value = 1;
				if (v === "native") Object.assign(block, { target: "model" });
				if (v === "insert") block.text = t("studio.reviewText");
				if (v === "settings") Object.assign(block, { target: "harness" });
				if (v === "panel") Object.assign(block, { target: "todo" });
				if (v === "view") Object.assign(block, { target: views[0] ?? "" });
				if (v === "toggle" || v === "clear" || v === "step") Object.assign(block, { target: "" });
				refresh();
			}, v => t("studio.action." + v)));
			if (block.action === "insert") {
				fields.append(input(t("studio.shortcutName"), block.shortcut ?? "", v => {
					if (v) block.shortcut = v;
					else delete block.shortcut;
				}));
				node.append(make("p", { class: "note" }, t("studio.shortcutHelp")));
				fields.append(select(t("studio.insertion"), insertions, block.position ?? "append", v => {
					block.position = v;
					if (v === "wrap") block.suffix ??= "**"; else delete block.suffix;
					refresh();
				}, v => t("studio.position." + v)));
				if (block.position === "wrap") fields.append(bound(t("studio.suffix"), block.suffix, v => { block.suffix = v; }, true));
			}
			if (block.action === "step") fields.append(input(t("studio.step"), block.value, v => { block.value = Number(v); }));
			if (block.action === "native") fields.append(select(t("studio.target"), nativeActions, block.target, v => { Object.assign(block, { target: v }); }, v => t("studio.native." + v)));
			else if (block.action === "panel") fields.append(select(t("studio.target"), panels, block.target, v => { Object.assign(block, { target: v }); }, v => t("studio.panel." + v)));
			else if (block.action === "settings") fields.append(select(t("studio.target"), widgetSettings, block.target, v => { Object.assign(block, { target: v }); }, settingsLabel));
			else if (block.action === "view") fields.append(select(t("studio.target"), views, block.target, v => { Object.assign(block, { target: v }); }));
			else if ("target" in block) fields.append(bound(t("studio.fieldKey"), block.target, v => { Object.assign(block, { target: v }); }, false, block.action));
		}
		if (block.kind === "list") fields.append(select(t("studio.source"), ["tasks", "agents", "commands", "custom"], block.source ?? "custom", v => {
			if (v === "custom") { delete block.source; block.items = [t("studio.sampleText")]; }
			else { delete block.items; block.source = v; }
			refresh();
		}, v => t("studio.source." + v)));
		if (preferenceKinds.includes(block.kind) && widget.scope !== "thread")
			fields.append(select(t("studio.prefPlacement"), ["", "both", "panel"], block.preference ?? "", v => {
				if (v) block.preference = v; else delete block.preference;
				refresh();
			}, v => t(v === "both" ? "studio.prefBoth" : v === "panel" ? "studio.prefOnly" : "studio.prefNone")));
		if (block.kind === "check") fields.append(onOff(t("studio.initial"), !!block.initial, v => { block.initial = v; }));
		if (["note", "field", "choice", "counter", "slider"].includes(block.kind)) fields.append(input(t("studio.initial"), block.initial ?? "", v => {
			if (v === "") delete block.initial;
			else block.initial = block.kind === "counter" || block.kind === "slider" ? Number(v) : v;
		}));
		conditionEditor(fields, block);
		fields.append(click(t(styled.has(block) ? "studio.hideLook" : "studio.blockLook"), () => {
			if (styled.has(block)) styled.delete(block); else styled.add(block);
			refresh();
		}));
		node.append(fields);
		if (styled.has(block)) node.append(appearance(block, parents));
		if (block.kind === "outlet") node.append(outletEditor(block));
		if (block.kind === "component") {
			const editor = group("sc-editor");
			const entries = new Map([...references("component")].map(([key, text]) => [key.slice(2, -2), text]));
			entries.set("selection", t("studio.selectionRead"));
			const selected = block.inputs ?? [];
			const available = [...entries.keys()].filter(key => !selected.includes(key));
			const field = key => (entries.get(key) ?? key) + " · " + key;
			editor.append(make("p", { class: "note" }, t("studio.jsScope")), make("strong", {}, t("studio.jsInputs")));
			if (selected.length) for (const key of selected) editor.append(row(make("span", {}, field(key)), click(t("studio.remove"), () => {
				block.inputs = selected.filter(item => item !== key);
				refresh();
			})));
			else editor.append(make("span", {}, t("studio.jsNone")));
			if (available.length && selected.length < 12) {
				let next = available[0];
				editor.append(row(select(t("studio.jsAddInput"), available, next, value => { next = value; }, field),
					click(t("studio.add"), () => { block.inputs = [...selected, next]; refresh(); })));
			}
			const granted = block.actions ?? [];
			const remaining = nativeActions.filter(k => !granted.includes(k));
			editor.append(make("strong", {}, t("studio.nativeChoices")));
			for (const key of granted) editor.append(row(make("span", {}, t("studio.native." + key)), click(t("studio.remove"), () => {
				block.actions = granted.filter(item => item !== key);
				refresh();
			})));
			if (remaining.length) {
				let next = remaining[0];
				editor.append(row(select(t("studio.nativeAdd"), remaining, next, value => { next = value; }, key => t("studio.native." + key)),
					click(t("studio.add"), () => { block.actions = [...granted, next]; refresh(); })));
			}
			if (selected.includes("selection")) editor.append(make("p", { class: "note" }, t("studio.selectionHelp")));
			editor.append(input(t("studio.jsCode"), block.script, value => { block.script = value; }, true),
				make("p", { class: "note" }, t("studio.jsHelp")), scenarioEditor(block, ui),
				row(click(t("studio.preview"), ui.preview, true), click(t("studio.jsShare"), () => ui.shareCode(path, block))),
				make("p", { class: "note" }, t("studio.jsShareHint")));
			node.append(editor);
		}
		if ("text" in block) node.append(bound(t("studio.content"), block.text, v => { block.text = v; }, true));
		if (["checklist", "chart", "choice"].includes(block.kind) || (block.kind === "list" && !block.source)) {
			const values = block.kind === "list" ? bound : input;
			node.append(values(t("studio.items"), (block.items ?? []).join("\n"), v => {
				block.items = lines(v);
				if (!block.items.length && block.kind === "checklist") delete block.items;
			}, true));
		}
		if (block.columnsText) node.append(input(t("studio.headers"), block.columnsText.join("|"), v => { block.columnsText = v.split("|"); }));
		if (block.rows) node.append(bound(t("studio.rows"), block.rows.map(r => r.join("|")).join("\n"), v => { block.rows = lines(v).map(s => s.split("|")); }, true));
		if (block.children) {
			block.children.forEach((child, i) => node.append(edit(child, [...path, i], block, i, [...parents, block])));
			if (block.kind !== "split" && path.length < 5 && block.children.length < (block.kind === "tabs" ? 8 : 24)) node.append(addBlock(block));
		}
		return node;
	}
	function addBlock(parent) {
		let kind = "text";
		return row(select(t("studio.block"), kinds, kind, v => { kind = v; }, v => t("studio.kind." + v)),
			click(t("studio.addBlock"), () => {
				const child = newBlock(kind, freshKey(widget));
				if (!parent) widget.body = { kind: "stack", children: [widget.body, child] };
				else {
					parent.children.push(child);
					if (parent.kind === "tabs") parent.items.push(t("studio.kind." + kind));
				}
				refresh();
			}));
	}
	outer.append(edit(widget.body, []));
	if (!widget.body.children) outer.append(addBlock());
	const calculations = group("se-card");
	calculations.append(make("strong", {}, t("studio.calculations")), make("p", { class: "note" }, t("studio.calcHint")));
	for (const [i, item] of (widget.computed ?? []).entries()) {
		const fields = group("se-fields");
		fields.append(input(t("studio.fieldKey"), item.key, v => { item.key = v; }),
			select(t("studio.operation"), operations, item.op, v => { item.op = v; }, v => t("studio.op." + v)),
			bound(t("studio.arguments"), item.args.join(", "), v => { item.args = v.split(",").map(a => numberOrText(a.trim())); }, false, "arg", item),
			click(t("studio.remove"), () => { widget.computed.splice(i, 1); refresh(); }));
		calculations.append(fields);
	}
	if ((widget.computed?.length ?? 0) < 12) calculations.append(click(t("studio.addCalculation"), () => {
		widget.computed ??= [];
		widget.computed.push({ key: "calc" + (widget.computed.length + 1), op: "sum", args: ["{{added}}", "{{removed}}"] });
		refresh();
	}));
	outer.append(calculations);
	return outer;
}
