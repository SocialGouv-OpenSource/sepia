// Small, composable controls. Only leaves listening to a changed value update.
// In particular an incoming token never recreates a text field or steals focus.
import { address, blockAddress } from "/studio-targets.js";
import { navigation, widgetTitle } from "/studio-nav.js";
import { resetShortcuts, shortcut } from "/studio-shortcuts.js";
import { mountDeck, unmountDeck, updateDeck, usingDeck } from "/studio-deck.js";
import { defaultFrame, floating } from "/studio-floating.js";
import { separator } from "/studio-sizing.js";
import { component, disposeComponents } from "/studio-components.js";
import { inheritedColors, slotColors, studioColors } from "/studio-colors.js";
import { $, barWidth, focused, make, set, studioPalette } from "/dom.js";
import { t, language } from "/i18n.js";
import { button } from "/controls.js";
import { putText } from "/text.js";
import { facts, narrowScreen } from "/studio-data.js";
import { slots, bindings, initialTimer, timerSeconds, deckKeys, inputSources, widgetParents, enabledWidgets } from "../../extensions/shared/studio-design.ts";

const box = name => make("div", { class: name });
const clock = seconds => String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
// A suspended page catches up on the next tick. A clock moved backwards
// cannot lengthen a session beyond the amount recorded when it started.
const remaining = (value, now = Date.now()) => value.until ?
	Math.min(value.seconds, Math.max(0, Math.ceil((value.until - now) / 1000))) : value.seconds;
function initial(b) {
	switch (b.kind) {
		case "check": return b.initial ?? false;
		case "counter": return b.initial ?? 0;
		case "split": return b.initial ?? 50;
		case "slider": return b.initial ?? b.min;
		case "choice": return b.initial ?? b.items[0];
		case "checklist": return (b.items ?? []).map(text => ({ text, done: false }));
		case "timer": return initialTimer(b);
		default: return b.initial ?? "";
	}
}
function display(value) {
	if (Array.isArray(value)) return value.filter(row => row.done).length + "/" + value.length;
	if (value && typeof value === "object") return clock(remaining(value));
	if (typeof value === "boolean") return value ? "✓" : "○";
	return String(value ?? "—");
}
function live(name) {
	switch (name) {
		case "narrow": return narrowScreen();
		case "running": return facts.since != null;
		case "empty": return facts.characters == null ? undefined : !facts.characters && !facts.attachments;
		case "time": return new Date().toLocaleTimeString(language(), { hour: "2-digit", minute: "2-digit" });
		case "date": return new Date().toLocaleDateString(language(), { day: "numeric", month: "long", weekday: "long" });
		case "elapsed": return facts.since ? clock(Math.max(0, Math.floor((Date.now() - facts.since) / 1000))) : "—";
		default: return facts[name];
	}
}

// A missing measurement cannot trigger a conditional action.
function visibleWhen(condition, values) {
	const { key } = condition;
	const name = key.startsWith("{{") ? key.slice(2, -2) : undefined;
	const value = !name ? values.get(key) : name.startsWith("local.") ? values.get(name.slice(6)) : live(name);
	if (value == null) return false;
	if ("equals" in condition) return value === condition.equals;
	if ("differs" in condition) return value !== condition.differs;
	if (!(typeof value === "number" || typeof value === "string" && value.trim())) return false;
	const n = Number(value);
	return Number.isFinite(n) && ("atLeast" in condition ? n >= condition.atLeast : n < condition.below);
}
// Calculations read single bindings in the dependency order of the design.
function calculate(item, values) {
	const args = item.args.map(arg => {
		if (typeof arg === "number") return arg;
		const key = arg.slice(2, -2);
		return key.startsWith("local.") ? values.get(key.slice(6)) : live(key);
	});
	const [first] = args;
	if (item.op === "checked") return first?.filter(row => row.done).length;
	if (item.op === "total") return first?.length;
	if (item.op === "length") return first == null ? undefined : [...display(first)].length;
	const ns = args.map(value => typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN);
	if (!ns.every(Number.isFinite)) return;
	const [a, b] = ns;
	const sum = ns.reduce((total, n) => total + n, 0);
	const result = {
		sum: () => sum, subtract: () => a - b, multiply: () => ns.reduce((total, n) => total * n, 1),
		divide: () => a / b, percent: () => 100 * a / b, average: () => sum / ns.length,
		minimum: () => Math.min(...ns), maximum: () => Math.max(...ns), round: () => Math.round(a),
	}[item.op]();
	return Number.isFinite(result) ? Number(result.toPrecision(12)) : undefined;
}

// Draw into a fixed raster surface. Shapes contain neither path expressions
// nor text, URLs, CSS or callbacks. A missing measurement skips its mark.
function illustration(parent, block, fill, reactive) {
	const canvas = make("canvas", { width: "800", height: String(2 * block.height) });
	set(parent, "role", "img");
	set(parent, "aria-label", block.label);
	parent.append(canvas);
	const pen = canvas.getContext("2d");
	if (!pen) { parent.replaceChildren(make("span", {}, block.label)); return; }
	pen.scale(2, 2);
	pen.lineJoin = "round";
	pen.lineCap = "round";
	let previous;
	const paint = () => {
		const rows = block.marks.map(mark => mark.points.map(v => {
			const n = typeof v === "number" ? v : Number(fill(v));
			return Number.isFinite(n) ? Math.min(800, Math.max(-800, n)) : null;
		}));
		const next = JSON.stringify(rows);
		if (next === previous) return;
		previous = next;
		pen.clearRect(0, 0, 400, block.height);
		for (const [i, mark] of block.marks.entries()) {
			const points = rows[i];
			if (points.includes(null)) continue;
			const [x, y, a, b, c] = points;
			pen.fillStyle = mark.ink;
			if (mark.shape === "rect") { pen.fillRect(x, y, a, b); continue; }
			pen.beginPath();
			if (mark.shape === "circle" || mark.shape === "arc") {
				if (a <= 0) continue;
				if (mark.shape === "circle") pen.arc(x, y, a, 0, 2 * Math.PI);
				else pen.arc(x, y, a, b * Math.PI / 180, c * Math.PI / 180);
			} else {
				pen.moveTo(x, y);
				for (let j = 2; j < points.length; j += 2) pen.lineTo(points[j], points[j + 1]);
			}
			if (mark.shape === "line" || mark.shape === "arc") {
				pen.lineWidth = mark.weight ?? 2;
				pen.strokeStyle = mark.ink;
				pen.stroke();
			} else { pen.closePath(); pen.fill(); }
		}
	};
	if (block.marks.some(mark => mark.points.some(p => typeof p === "string"))) reactive.push(paint);
	else paint();
}

// Populate published values before mounting any widget. Initial rendering
// must give the same result regardless of order, even inside another view.
function connections(widgets, saved) {
	const entries = new Map(), bindings = new Map();
	for (const w of widgets) {
		const fields = inputSources(w, widgets);
		bindings.set(w, fields);
		for (const key of w.publish ?? []) {
			const address = w.id + "." + key;
			entries.set(address, { value: saved[address] ?? initial(fields.get(key).control), readers: new Set() });
		}
	}
	return {
		fields: w => bindings.get(w),
		connect(w, values, refresh, onAdjust) {
			for (const key of w.adjustable ?? []) {
				const entry = entries.get(w.id + "." + key);
				if (entry) entry.adjust = gesture => onAdjust(key, gesture);
			}
			const wires = (w.links ?? []).map(link => {
				const entry = entries.get(link.from + "." + link.field);
				entry?.readers.add(refresh);
				return () => values.set(link.key, entry?.value);
			});
			return () => { for (const read of wires) read(); };
		},
		// Dispatch a human gesture, never an arbitrary value. The source
		// computes from its current value and owns the save and refresh.
		adjust(w, gesture) {
			const field = bindings.get(w)?.get(gesture.target);
			if (field?.adjust) entries.get(field.source.id + "." + field.control.key)?.adjust?.(gesture);
		},
		publish(w, key, value) {
			const entry = entries.get(w.id + "." + key);
			if (!entry || entry.value === value) return;
			entry.value = value;
			for (const update of entry.readers) update();
		},
	};
}

// Keep both subtrees mounted while resizing. Only the final percentage
// reaches the store. A cancelled gesture also leaves dependent widgets alone.
function splitPanes(parent, block, draw, read, save, reactive) {
	const panes = box("sw-panes"), left = box("sw-left"), right = box("sw-right");
	const handle = separator({
		css: "sw-handle", label: t("studio.splitHandle", { label: block.label }),
		low: 20, high: 80, initial: block.initial ?? 50, read, save,
		paint: value => barWidth(left, value), units: () => 100 / panes.getBoundingClientRect().width,
	});
	left.append(draw(block.children[0], 0));
	right.append(draw(block.children[1], 1));
	panes.append(left, handle.node, right);
	parent.append(panes);
	reactive.push(handle.update);
}

function widget(w, saved, actions, listeners) {
	const values = new Map(), nodes = new Map();
	const init = block => {
		if (block.key && block.kind !== "component") {
			nodes.set(block.key, block);
			values.set(block.key, saved[w.id + "." + block.key] ?? initial(block));
		}
		block.children?.forEach(init);
	};
	init(w.body);
	const readLinks = actions.connections?.connect(w, values, refresh, adjust);
	readLinks?.();
	function put(key, value, defer = false) {
		values.set(key, value);
		if (actions.event) actions.event(nodes.get(key), value, defer);
		else actions.store(w.id + "." + key, value, defer);
		actions.connections?.publish(w, key, value);
		refresh();
	}
	const reactive = [];
	function refresh() {
		readLinks?.();
		for (const item of w.computed ?? []) values.set(item.key, calculate(item, values));
		for (const fn of reactive) fn();
	}
	// Replace one level of placeholders. Local values are literal text, even when
	// they themselves contain a token. There is no expression evaluator.
	function fill(source) {
		if (actions.event) return String(source); // a separate view, no access to bindings
		let used = 0;
		return String(source).replace(/\{\{(local\.)?([a-z][a-z0-9_-]{0,39})\}\}/g, (token, local, key) => {
			if (used >= 4096) return "";
			const value = local ? values.get(key) : bindings.includes(key) ? live(key) : token;
			const text = display(value).slice(0, 4096 - used);
			used += text.length;
			return text;
		}).slice(0, 6000);
	}
	const bound = (element, source, look) => {
		let previous;
		const update = () => {
			const next = fill(source);
			if (next !== previous) {
				putText(element, next);
				if (look?.icon) widgetTitle(element, look);
			}
			previous = next;
		};
		if (source.includes("{{")) reactive.push(update); else update();
		return element;
	};
	function bar(row, value, max) {
		const track = box("sw-track"), fillBar = box("sw-fill");
		track.append(fillBar);
		row.append(track);
		reactive.push(() => {
			const percent = value() * 100 / max();
			barWidth(fillBar, Number.isFinite(percent) ? percent : 0);
		});
	}
	function adjust(key, gesture) {
		const control = nodes.get(key);
		if (gesture.action === "toggle" && control?.kind === "check") return put(key, !values.get(key));
		if (gesture.action === "step" && (control?.kind === "counter" || control?.kind === "slider")) {
			return put(key, Math.min(control.max ?? 99999, Math.max(control.min ?? -99999, values.get(key) + gesture.value)));
		}
	}
	function click(b) {
		switch (b.action) {
			case "native": return actions.native?.(b.target, w.id);
			case "event": return actions.event(b);
			case "transform": return actions.transform(b.target);
			case "insert": return actions.insert(fill(b.text), b.position, b.suffix && fill(b.suffix));
			case "focus": return actions.focus();
			case "panel": return actions.panel(b.target);
			case "view": return actions.view(b.target);
			case "studio": return actions.edit(w.id);
			case "settings": return actions.settings(b.target);
			case "toggle": case "step":
				return nodes.has(b.target) ? adjust(b.target, b) : actions.connections?.adjust(w, b);
			case "clear": return put(b.target, initial(nodes.get(b.target)));
		}
	}
	function checklist(parent, b) {
		const rows = box("sw-stack"), entry = box("sw-row");
		const input = make("input", { "aria-label": b.label, placeholder: t("studio.item"), maxlength: "160", autocomplete: "off" });
		const add = () => {
			const items = values.get(b.key);
			if (!input.value.trim() || items.length >= 40) return;
			put(b.key, [...items, { text: input.value.trim(), done: false }]);
			input.value = "";
			input.focus();
		};
		input.onkeydown = event => {
			if (!event.isComposing && event.key === "Enter") { event.preventDefault(); add(); }
		};
		entry.append(input, button(t("studio.add"), add));
		parent.append(make("strong", {}, b.label), rows, entry);
		let before;
		reactive.push(() => {
			const items = values.get(b.key);
			if (before === items) return;
			before = items;
			rows.replaceChildren(...items.map((item, index) => {
				const row = box("sw-row");
				const toggle = button(item.text, () => put(b.key, items.map((v, i) => i === index ? { ...v, done: !v.done } : v)));
				set(toggle, "class", "sw-check");
				set(toggle, "aria-pressed", String(item.done));
				const remove = button("×", () => put(b.key, items.filter((_, i) => i !== index)));
				set(remove, "aria-label", t("studio.removeItem", { item: item.text }));
				row.append(toggle, remove);
				return row;
			}));
		});
	}
	function countdown(parent, b, get, save) {
		const row = box("sw-row");
		const amount = make("span", { class: "sw-amount" });
		const reset = button(t("studio.zero"), () => save(initialTimer(b)));
		const last = (b.rounds - 1) * 2;
		const next = phase => phase === last ? 0 : phase + 1;
		const toggle = button("", () => {
			const now = Date.now();
			let state = get(), seconds = remaining(state, now);
			if (!seconds) {
				state = initialTimer(b, b.rounds ? next(state.phase) : 0);
				seconds = state.seconds;
			}
			save({ ...state, seconds, until: state.until > now ? 0 : now + seconds * 1000 });
		});
		parent.append(make("strong", {}, b.label));
		if (!b.rounds) {
			reactive.push(() => {
				putText(amount, display(get()));
				putText(toggle, t(get().until > Date.now() ? "studio.pause" : "studio.start"));
			});
			row.append(amount, toggle, reset);
			parent.append(row);
			return;
		}
		const top = box("sw-row sw-cycle"), label = make("span");
		top.append(label, amount);
		parent.append(top);
		const duration = () => timerSeconds(b, get().phase);
		bar(parent, () => duration() - remaining(get()), duration);
		const skip = button("", () => {
			const state = get();
			if (state.phase < last) save(initialTimer(b, state.phase + 1));
		});
		row.append(toggle, skip, reset);
		parent.append(row);
		reactive.push(() => {
			const state = get(), phase = state.phase;
			const seconds = remaining(state), rest = phase % 2, done = !seconds && phase === last;
			const current = Math.floor(phase / 2) + 1;
			putText(label, done ? t("studio.cycleDone") : rest ? t("studio.cycleRest", { current, total: b.rounds - 1 }) :
				t("studio.cycleFocus", { current, rounds: b.rounds }));
			putText(amount, clock(seconds));
			putText(toggle, t(done ? "studio.cycleRestart" : !seconds ? (rest ? "studio.cycleBeginWork" : "studio.cycleBeginRest") :
				state.until ? "studio.pause" : seconds < duration() ? "studio.cycleResume" : "studio.start"));
			set(skip, "hidden", !seconds || phase === last);
			putText(skip, t(rest ? "studio.cycleSkipRest" : "studio.cycleSkipWork"));
		});
	}
	function control(parent, b) {
		const get = () => values.get(b.key), save = value => put(b.key, value);
		if (b.kind === "check") {
			const toggle = button(b.label, () => save(!get()));
			set(toggle, "class", "sw-check");
			actions.track?.(b, toggle);
			reactive.push(() => set(toggle, "aria-pressed", String(get())));
			parent.append(toggle);
		} else if (b.kind === "checklist") checklist(parent, b);
		else if (b.kind === "slider") {
			const label = make("label", { class: "sw-input" });
			const row = box("sw-row"), number = make("strong");
			const slider = make("input", { type: "range", "aria-label": b.label, min: String(b.min), max: String(b.max) });
			row.append(make("span", {}, b.label), number);
			actions.track?.(b, slider);
			slider.oninput = () => put(b.key, Number(slider.value), true);
			slider.onchange = () => save(Number(slider.value));
			reactive.push(() => {
				putText(number, String(get()));
				if (slider.value !== String(get())) slider.value = String(get());
			});
			label.append(row, slider);
			parent.append(label);
		} else if (b.kind === "timer") countdown(parent, b, get, save);
		else if (b.kind === "counter") {
			const row = box("sw-row");
			const amount = make("span", { class: "sw-amount" });
			reactive.push(() => putText(amount, display(get())));
			const step = by => save(Math.min(99999, Math.max(-99999, get() + by)));
			const down = button("−", () => step(-1)), up = button("+", () => step(1));
			set(down, "aria-label", t("studio.decrease", { label: b.label }));
			set(up, "aria-label", t("studio.increase", { label: b.label }));
			actions.track?.(b, up);
			actions.track?.(b, down, "-");
			row.append(down, amount, up);
			parent.append(make("strong", {}, b.label), row);
		} else {
			const label = make("label", { class: "sw-input" }, b.label);
			const input = b.kind === "choice" ? make("select", { "aria-label": b.label }) :
				b.kind === "note" ? make("textarea", { "aria-label": b.label, maxlength: "4000" }) :
				make("input", { "aria-label": b.label, maxlength: "1000", autocomplete: "off" });
			actions.track?.(b, input);
			if (b.kind === "choice") for (const item of b.items) input.append(make("option", { value: item }, item));
			reactive.push(() => { if (focused() !== input && input.value !== get()) input.value = get(); });
			if (!actions.event) input.oninput = () => put(b.key, input.value, true);
			input.onchange = () => save(input.value);
			label.append(input);
			parent.append(label);
		}
	}
	function draw(b, parent = inheritedColors(actions.layout, w.colors), path = "", conditions = []) {
		if (b.preference === "panel") return make("section", { hidden: true });
		if (b.when) conditions = [...conditions, b.when];
		const colors = b.colors ? inheritedColors(parent, b.colors) : parent;
		const classes = ["sw-node", "sw-" + b.kind, "sw-tone-" + (b.tone ?? "normal")];
		if (b.kind === "grid") classes.push("sw-cols-" + b.columns);
		if (b.colors) classes.push("sw-local");
		for (const [key, value] of Object.entries(b.look ?? {})) {
			if (key !== "icon") classes.push("sw-" + key + "-" + value);
		}
		const wrap = box(classes.join(" "));
		if (!actions.sample && !actions.event) address(wrap, w.id, b.kind, path);
		if (b.colors) studioPalette(wrap, studioColors(colors));
		const childNode = (child, i) => draw(child, colors, path + "." + i, conditions);
		switch (b.kind) {
			case "stack": case "row": case "grid":
				wrap.append(...b.children.map(childNode));
				break;
			case "split":
				splitPanes(wrap, b, childNode, () => values.get(b.key), actions.sample ? null : value => put(b.key, value), reactive);
				break;
			case "outlet": {
				set(wrap, "role", "group");
				set(wrap, "aria-label", b.label);
				const entries = [];
				for (const entry of b.entries) {
					const holder = make("section");
					const visible = () => !holder.hidden && (!actions.visible || actions.visible()) &&
						conditions.every(condition => visibleWhen(condition, values));
					const child = actions.child(entry.widget, colors, visible);
					if (!child) continue;
					holder.append(child);
					wrap.append(holder);
					entries.push({ holder, when: entry.when });
				}
				// Keep every input mounted through a branch change. The same
				// visibility predicate also guards a child's shortcuts.
				reactive.push(() => {
					let matched = false;
					for (const { holder, when } of entries) {
						const shown = (!b.first || !matched) && (!when || visibleWhen(when, values));
						if (holder.hidden === shown) set(holder, "hidden", !shown);
						matched ||= shown;
					}
				});
				if (!entries.length && actions.sample) wrap.append(make("span", { class: "note" }, t("studio.emptyOutlet")));
				break;
			}
			case "fold": {
				const fold = make("details"), caption = make("summary", {}, b.label);
				const open = actions.section?.(JSON.stringify([path, "fold", b.label]), () => fold.hasAttribute("open"));
				if (open) set(fold, "open", true);
				actions.track?.(b, caption, path);
				fold.append(caption, ...b.children.map(childNode));
				wrap.append(fold);
				break;
			}
			case "tabs": {
				const row = box("sw-row");
				const pages = b.children.map((child, i) => {
					const section = make("section");
					section.append(childNode(child, i));
					return section;
				});
				const tabs = b.items.map((text, i) => {
					const tab = button(text, () => show(i));
					actions.track?.(b, tab, path + "." + i);
					return tab;
				});
				const show = index => pages.forEach((section, i) => {
					set(section, "hidden", i !== index);
					set(tabs[i], "aria-pressed", String(i === index));
				});
				row.append(...tabs);
				wrap.append(row, ...pages);
				const selected = actions.section?.(JSON.stringify([path, "tabs", b.items]),
					() => tabs.findIndex(tab => tab.getAttribute("aria-pressed") === "true"));
				show(selected >= 0 ? selected : 0);
				break;
			}
			case "stat": wrap.append(widgetTitle(make("span", {}, b.label), b.look ?? {}), bound(make("strong"), b.text)); break;
			case "heading": case "badge": case "text": case "code":
				wrap.append(bound(make(b.kind === "heading" ? "h4" : b.kind === "code" ? "pre" : "span"), b.text, b.look));
				break;
			case "divider": break;
			case "progress": {
				const row = box("sw-row");
				row.append(make("span", {}, b.label), bound(make("strong"), String(b.value) + (b.max ? " / " + b.max : "%")));
				wrap.append(row);
				bar(wrap, () => Number(fill(b.value)), () => b.max ?? 100);
				break;
			}
			case "drawing": illustration(wrap, b, fill, reactive); break;
			case "component": {
				const key = w.id + "." + b.key;
				reactive.push(component(wrap, b, {
					fields: actions.connections?.fields(w), sample: actions.sample, preview: actions.preview, value: saved[key], observe: actions.observe,
					read: name => name.startsWith("local.") ? values.get(name.slice(6)) : live(name),
					save: value => actions.store(key, value), edit: () => actions.edit(w.id), insert: actions.insert,
					repair: diagnostic => actions.targetChange({ ...blockAddress(w.id, b.kind, path), script: b.script, diagnostic }),
					selection: actions.selection, clearSelection: actions.clearSelection, focus: actions.focus,
					native: key => actions.native?.(key, w.id),
					draw: (body, handlers) => widget({ body }, {}, { ...handlers, layout: colors }, []),
				}));
				break;
			}
			case "chart": {
				const scores = b.rows.map(r => () => Math.max(0, Number(fill(r[0])) || 0));
				b.items.forEach((label, i) => {
					const row = box("sw-chart-row");
					row.append(make("span", {}, label));
					bar(row, scores[i], () => Math.max(1, ...scores.map(score => score())));
					row.append(bound(make("strong"), b.rows[i][0]));
					wrap.append(row);
				});
				break;
			}
			case "table": {
				const table = make("table"), head = make("thead"), tr = make("tr"), body = make("tbody");
				for (const text of b.columnsText) tr.append(make("th", {}, text));
				head.append(tr);
				for (const cells of b.rows) {
					const row = make("tr");
					for (const text of cells) row.append(bound(make("td"), text));
					body.append(row);
				}
				table.append(head, body);
				wrap.append(table);
				break;
			}
			case "list": {
				const list = make("ul");
				if (b.source) {
					let last;
					reactive.push(() => {
						const items = facts.lists?.[b.source] ?? [];
						if (items === last) return;
						last = items;
						list.replaceChildren(...(items.length ? items.slice(0, 40) : [t("studio.empty")]).map(item => make("li", {}, item)));
					});
				} else for (const text of b.items) list.append(bound(make("li"), text));
				wrap.append(list);
				break;
			}
			case "button": {
				const linked = (b.action === "step" || b.action === "toggle") && !nodes.has(b.target);
				const field = linked && actions.connections?.fields(w)?.get(b.target);
				const label = linked ? t(field?.adjust ? "studio.adjustButton" : "studio.adjustPaused", { label: b.label, field: field?.control.label }) :
					b.action === "native" ? t("studio.native." + b.target) + " · " + b.label :
					b.action === "transform" ? t("studio.jsTransform", { label: b.label }) :
					actions.event && b.action === "insert" ? t("studio.jsDraft", { label: b.label }) : b.label;
				const run = widgetTitle(button(label, () => { if (run.isConnected) return click(b); }), b.look ?? {});
				if (linked && !field?.adjust) set(run, "disabled", true);
				if (field?.adjust) set(run, "title", field.source.title + " · " + field.control.label +
					(b.action === "step" ? " (" + (b.value > 0 ? "+" : "") + b.value + ")" : ""));
				if (b.action === "event") actions.track(b, run);
				if (b.shortcut && !actions.event && !actions.sample) shortcut({
					title: w.title, name: b.shortcut, label: b.label,
					enabled: () => (!actions.visible || actions.visible()) && conditions.every(condition => visibleWhen(condition, values)),
					read: () => ({ text: fill(b.text), suffix: b.suffix ? fill(b.suffix) : "" }),
				});
				if (b.action === "insert") reactive.push(() => set(run, "title", t("studio.insertHint", {
					where: (b.shortcut ? "//" + b.shortcut + " · " : "") + t("studio.position." + (b.position ?? "append")), text: (fill(b.text) + (b.suffix ? "…" + fill(b.suffix) : "")).slice(0, 320),
				})));
				wrap.append(run);
				break;
			}
			default: control(wrap, b);
		}
		if (!b.when) return wrap;
		const section = make("section");
		section.append(wrap);
		reactive.push(() => set(section, "hidden", !visibleWhen(b.when, values)));
		return section;
	}
	if (actions.event) {
		const output = draw(w.body);
		refresh();
		return output;
	}
	const outer = box(["studio-widget", "sw-" + (w.chrome ?? "card")].join(" "));
	if (w.colors || actions.sample) studioPalette(outer, studioColors(actions.layout, w.colors));
	if (!actions.sample) address(outer, w.id, w.body.kind, "");
	set(outer, "role", "group");
	set(outer, "aria-label", t("studio.widget", { title: w.title }));
	const header = box("sw-head");
	const edit = button("…", () => actions.edit(w.id));
	set(edit, "aria-label", t("studio.edit", { title: w.title }));
	set(edit, "title", t("studio.edit", { title: w.title }));
	header.append(widgetTitle(make("strong", {}, w.title), w));
	const tools = box("sw-tools");
	tools.append(edit);
	if (actions.detach) {
		const detach = button("↗", () => { if (detach.isConnected) return actions.detach(); });
		set(detach, "title", t("studio.undockWidget", { title: w.title }));
		set(detach, "aria-label", t("studio.undockWidget", { title: w.title }));
		tools.append(detach);
	}
	header.append(tools);
	const content = draw(w.body);
	if (w.scope === "thread") {
		const hint = make("span", { class: "sw-local-inputs" }, t("studio.temporary"));
		outer.append(hint);
	}
	if (w.collapsed) {
		const details = make("details");
		details.append(widgetTitle(make("summary", {}, w.title), w), content);
		outer.append(details, tools);
	} else outer.append(header, content);
	refresh();
	listeners.push(refresh);
	return outer;
}

// Children occupy their host slot exactly once. Disabling the host
// suspends the full subtree, including subscriptions and program startup.
function widgetTree(widgets, saved, callbacks, listeners) {
	const parents = widgetParents(widgets);
	const active = enabledWidgets(widgets, parents);
	const wires = connections(active, saved);
	const mount = (w, layout, visible, detach) => {
		const checks = [];
		const element = widget(w, saved, { ...callbacks, detach, layout, visible, connections: wires,
			observe: fn => checks.push(fn),
			child(id, colors, allowed) {
				const item = active.find(entry => entry.id === id);
				if (item) return mount(item, colors, allowed);
			},
		}, listeners);
		if (!callbacks.sample) mountedWidgets.set(w.id, { element, checks });
		return element;
	};
	return { active, roots: active.filter(w => !parents.has(w.id)), mount };
}

/** The editor shows a non-interactive sample. It has no connection to the
 * saved workspace, its values, page actions or refresh timer. */
export function widgetSample(spec, layout = {}, widgets = [spec]) {
	const ignore = () => {};
	const tree = widgetTree(widgets, {}, { sample: true, store: ignore, edit: ignore, view: ignore, insert: ignore,
		focus: ignore, panel: ignore, settings: ignore }, []);
	return tree.mount(spec, slotColors(layout, spec.slot));
}

// Only the current page can count connected widgets and successful renders.
const mountedWidgets = new Map();
export function widgetRuntime(id) {
	const entry = mountedWidgets.get(id);
	const mounted = !!entry?.element.isConnected;
	const visible = mounted && (entry.element.getClientRects?.().length ?? 1) > 0;
	const report = { mounted, visible, components: entry?.checks.length ?? 0, ready: 0, failed: 0 };
	for (const check of entry?.checks ?? []) {
		const state = check();
		if (state === "ready" || state === "failed") report[state]++;
	}
	return report;
}
export function pluginHealth(bundle) {
	const report = { mounted: 0, visible: 0, ready: 0, failed: 0 };
	if (bundle.composer) report.composer = usingDeck(bundle.id);
	for (const widget of bundle.widgets) {
		const { mounted, visible, ready, failed } = widgetRuntime(widget.id);
		if (mounted) report.mounted++;
		if (visible) report.visible++;
		report.ready += ready;
		report.failed += failed;
	}
	return report;
}
let updates = [], timer, activeView, showChat;
export function showConversation() { if (activeView) showChat?.(); }
export function updateWidgets() { for (const fn of updates) fn(); updateDeck(); }
export function renderWidgets(design, saved, callbacks) {
	unmountDeck();
	mountedWidgets.clear();
	disposeComponents();
	resetShortcuts();
	clearInterval(timer);
	updates = [];
	const tree = widgetTree(design.widgets, saved, { ...callbacks, view }, updates);
	const widgets = tree.roots.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
	const views = new Map(), pages = new Set(), movable = new Map();
	let windows = 0;
	function view(id) {
		activeView = views.has(id) ? id : undefined;
		set($("studio-view"), "class", pages.has(activeView) ? "studio-slot studio-page" : "studio-slot");
		$("studio-view").replaceChildren(...(activeView ? [views.get(activeView)] : []));
		navigation(callbacks.navOwner ?? design, widgets, activeView, { ...callbacks, view });
	}
	showChat = () => view();
	for (const id of slots) $("studio-" + id).replaceChildren();
	$("studio-tabs").replaceChildren();
	$("studio-tabs").onkeydown = $("studio-page").onkeydown = null;
	const decks = [...(callbacks.chain ?? [])];
	if (design.composer) {
		const owner = design.plugins?.find(p => p.composer === design.composer);
		decks.push({ id: owner?.id ?? "", composer: design.composer });
	}
	const reserved = new Set(decks.flatMap(item => deckKeys(item.composer)));
	for (const w of widgets) {
		const embedded = reserved.has("@" + w.id);
		const fixed = embedded || ["page", "view", "floating"].includes(w.slot);
		const detach = fixed ? undefined : () => {
			callbacks.closeSheet();
			return callbacks.place(w, "floating", w.frame ?? defaultFrame(windows));
		};
		const element = tree.mount(w, slotColors(design.layout, w.slot), embedded ? () => element.isConnected : undefined, detach);
		if (w.slot === "page") pages.add(w.id);
		if (w.slot === "page" || w.slot === "view") views.set(w.id, element);
		else if (w.slot === "floating") floating(w, element, callbacks.place, windows++);
		else {
			if (w.slot === "composer" || w.slot === "actions") movable.set(w.id, element);
			$("studio-" + w.slot).append(element);
		}
	}
	mountDeck(decks, movable, callbacks.edit);
	if (views.size) view(callbacks.openView ?? activeView);
	else activeView = undefined;
	if (tree.active.some(w => /"kind":"(?:timer|component)"|\{\{(time|elapsed|date)\}\}/.test(JSON.stringify(w)))) {
		timer = setInterval(updateWidgets, 1000);
		timer?.unref?.();
	}
}
