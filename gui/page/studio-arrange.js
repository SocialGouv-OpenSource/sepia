// A layout edit only changes a private draft. Keep the widget ids and the
// order of every unrelated widget. Opening the preview is a separate step.
import { checkedDesign, deckKeys, slots, widgetParents } from "../../extensions/shared/studio-design.ts";
import { make, set } from "/dom.js";
import { button } from "/controls.js";
import { putText } from "/text.js";
import { t } from "/i18n.js";

const box = name => make("div", { class: name });
const canNest = w => w.slot !== "view" && w.slot !== "page";
const title = w => w.title + " · " + w.id;
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
export function independentWidgets(design) {
	const occupied = widgetParents(design.widgets);
	const managed = new Set((design.plugins ?? []).flatMap(p => p.widgets));
	const reserved = new Set(deckKeys(design.composer));
	return design.widgets.filter(w => !w.mount && !occupied.has(w.id) && !managed.has(w.id) && !reserved.has("@" + w.id));
}
export function pairCandidates(design) { return independentWidgets(design).filter(canNest); }

// Show only plain, unconditional outlets. A scripted widget, a port or a
// conditional child keeps its own placement rules in the outline editor.
const caption = w => [...w.title.trim()].slice(0, 18).join("").trim();
const pane = w => ({ kind: "outlet", label: caption(w), entries: [{ widget: w.id }] });
const groupName = children => children.slice(0, 2).map(child => child.label).join(" · ") +
	(children.length > 2 ? " +" + (children.length - 2) : "");
function lanes(design) {
	const zones = new Map(slots.map(slot => [slot, { key: slot, items: [] }]));
	const home = new Map(), index = new Map(design.widgets.map(w => [w.id, w]));
	function add(zone, w) {
		zone.items.push(w);
		home.set(w.id, zone);
		const body = w.body;
		if (!["tabs", "split", "row", "stack"].includes(body.kind) || body.when || !body.children.every(b =>
			b.kind === "outlet" && !b.when && !b.port && !b.first && !b.look && b.entries.length <= 1 &&
			b.entries.every(entry => !entry.when && !index.get(entry.widget).mount))) return;
		const group = { key: "@" + w.id, host: w, items: [] };
		zones.set(group.key, group);
		for (const child of body.children) if (child.entries.length) add(group, index.get(child.entries[0].widget));
	}
	for (const w of independentWidgets(design).sort(byOrder)) add(zones.get(w.slot), w);
	return { zones, home, index };
}

// Move an entire outlet with its tab caption when reordering. On extraction
// a split retains both panes and its saved width. A vacancy can be filled
// again, without deleting a host or changing its other children's data.
function changePanes(host, edit) {
	const { children, items } = host.body;
	const old = groupName(children);
	const panes = children.map((child, i) => ({ child, tab: items?.[i] }));
	edit(panes);
	host.body.children = panes.map(p => p.child);
	if (items) host.body.items = panes.map(p => p.tab);
	const next = groupName(host.body.children);
	if (host.title === old) Object.assign(host, { title: next });
	if (host.body.label === old) host.body.label = next;
}
const holds = id => p => p.child.entries[0]?.widget === id;
const vacant = p => !p.child.entries.length;
const seat = w => ({ child: pane(w), tab: caption(w) });
function takeOut(host, id) {
	changePanes(host, panes => {
		const i = panes.findIndex(holds(id));
		if (host.body.kind === "split" || panes.length === 1) {
			const label = t("studio.emptyPane");
			panes[i] = { child: { kind: "outlet", entries: [], label }, tab: label };
		} else panes.splice(i, 1);
	});
}
function insert(host, w, before) {
	changePanes(host, panes => {
		const from = panes.findIndex(holds(w.id));
		const moved = from >= 0 ? panes.splice(from, 1)[0] : seat(w);
		const empty = panes.findIndex(vacant);
		if (from < 0 && empty >= 0) {
			if (!before) { panes[empty] = moved; return; }
			panes.splice(empty, 1);
		}
		const at = before ? panes.findIndex(holds(before)) : panes.length;
		panes.splice(at, 0, moved);
	});
}
function canDissolve(host) {
	return Object.keys(host).every(k => ["id", "slot", "title", "body", "frame", "order"].includes(k)) &&
		Object.keys(host.body).every(k => ["kind", "children", "items", "key", "label", "initial"].includes(k));
}

export function widgetGroup(id, items, kind, slot) {
	const children = items.map(pane);
	const label = groupName(children);
	const body = { kind, children };
	if (kind === "split") Object.assign(body, { key: "width", label, initial: 50 });
	if (kind === "tabs") body.items = items.map(caption);
	const host = { id, title: label, slot, body };
	if (slot === "floating") host.frame = { x: 50, y: 30, width: 680, height: 420 };
	return host;
}

// At a card, insert before it. At a region, append. No renumbering:
// equal orders remain stable through the normal sort used by the renderer.
function move(base, id, key, before, kind) {
	const next = structuredClone(base);
	const { home, zones, index } = lanes(next);
	const from = home.get(id), to = zones.get(key), item = index.get(id);
	if (!from || !to || (before && home.get(before) !== to) || id === before) return;
	if (kind === "dissolve") {
		if (to.host !== item || from.host || !canDissolve(item)) return;
		next.widgets.splice(next.widgets.indexOf(item), 1);
		const design = checkedDesign(next);
		return { design, selected: to.items[0]?.id ?? independentWidgets(design)[0]?.id };
	}
	for (let owner = to.host; owner; owner = home.get(owner.id).host) if (owner === item) return;
	const target = before && index.get(before);
	let placed;
	if (kind === "move") {
		placed = item;
		if (to.host && !canNest(item)) return;
		if (to.host && from !== to) {
			const limit = { tabs: 8, split: 2 }[to.host.body.kind] ?? 24;
			if (to.items.length >= limit) return { error: t("studio.groupFull", { n: limit }) };
		}
		if (from.host && from !== to) takeOut(from.host, item.id);
		if (to.host) {
			insert(to.host, item, before);
			return { design: checkedDesign(next), selected: item.id };
		}
		placed.slot = key;
		next.widgets.splice(next.widgets.indexOf(item), 1);
	} else {
		if (!target || !canNest(item) || !canNest(target)) return;
		if (from.host) takeOut(from.host, item.id);
		let name = "pair", suffix = 1;
		while (index.has(name)) name = "pair-" + (++suffix);
		placed = widgetGroup(name, [target, item], kind, target.slot);
		if (to.host) changePanes(to.host, panes => { panes[panes.findIndex(holds(before))] = seat(placed); });
	}
	const anchor = target || next.widgets.filter(w => w.slot === key).sort(byOrder).at(-1);
	if (anchor?.order === undefined) delete placed.order;
	else placed.order = anchor.order;
	next.widgets.splice(target ? next.widgets.indexOf(target) : next.widgets.length, 0, placed);
	return { design: checkedDesign(next), selected: placed.id };
}

export function arrangeWidgets(source, commit, close) {
	const board = box("sa-board"), bar = box("sg-actions"), grid = box("sa-zones");
	const status = make("div", { role: "status", class: "note" });
	const method = make("select", { "aria-label": t("studio.arrangeHow") });
	method.append(make("option", { value: "move" }, t("studio.arrangeMove")));
	for (const value of ["split", "tabs", "stack", "row"]) {
		method.append(make("option", { value }, t("studio.arrangeGroup", { kind: t("studio.kind." + value) })));
	}
	method.value = "move";
	const edits = [{ design: source, selected: independentWidgets(source).sort(byOrder)[0]?.id }];
	let at = 0, drag, over;
	const current = () => edits[at];
	const travel = delta => {
		if (!board.isConnected || !edits[at + delta]) return;
		at += delta;
		method.value = "move";
		draw(true);
	};
	const undo = button(t("studio.undo"), () => travel(-1));
	const redo = button(t("studio.redo"), () => travel(1));
	const preview = button(t("studio.preview"), () => {
		if (board.isConnected && !preview.disabled) commit(current().design);
	});
	set(preview, "class", "primary");
	bar.append(make("strong", {}, t("studio.arrange")), method, undo, redo, preview, button(t("studio.close"), close));
	board.append(bar, status, grid);
	method.onchange = () => draw(false);

	function drop(id, slot, before, kind = method.value) {
		if (!board.isConnected) return;
		try {
			const entry = move(current().design, id, slot, before, kind);
			if (!entry || entry.error) { putText(status, entry?.error ?? t("studio.arrangeUnavailable")); return; }
			if (JSON.stringify(entry.design) === JSON.stringify(current().design)) return;
			edits.splice(at + 1, edits.length, entry);
			if (edits.length > 33) edits.splice(1, 1);
			at = edits.length - 1;
			method.value = "move";
			draw(true);
		} catch (cause) {
			putText(status, cause?.field ? t("studio.badField", { field: cause.field }) : t("said.studio.invalid"));
		}
	}
	function clear() {
		if (drag) set(drag.node, "class", "sa-chip");
		if (over) set(over.node, "class", over.css);
		drag = over = undefined;
	}
	function draw(focusSelection) {
		clear();
		const state = current();
		const { zones, home, index } = lanes(state.design);
		const chosen = index.get(state.selected);
		const zoneName = zone => zone.host ? t("studio.groupZone", { kind: t("studio.kind." + zone.host.body.kind), name: zone.host.title })
			: t("studio.slot." + zone.key);
		const grouping = method.value !== "move";
		set(undo, "disabled", at === 0);
		set(redo, "disabled", at === edits.length - 1);
		set(preview, "disabled", JSON.stringify(state.design) === JSON.stringify(source));
		set(method, "disabled", !chosen);
		const active = chosen ? t("studio.arrangeSelected", { name: title(chosen), slot: zoneName(home.get(chosen.id)) }) + " " : "";
		putText(status, active + t(grouping ? "studio.arrangeTogether" : "studio.arrangeHelp") +
			(zones.size > slots.length && !grouping ? " " + t("studio.arrangeGroupHelp") : "") +
			(home.size < state.design.widgets.length ? " " + t("studio.arrangeManaged") : ""));
		const destinations = [];
		let focus;
		grid.replaceChildren();
		const hit = e => destinations.find(item => {
			if (drag.node === item.node || item.node.disabled) return false;
			const rect = item.node.getBoundingClientRect();
			return e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
		});
		for (const zone of zones.values()) {
			const { key: slot, items: peers, host } = zone;
			const lane = box(host ? "sa-lane sa-group" : "sa-lane");
			const end = button(zoneName(zone), () => {
				if (end.isConnected && chosen && !grouping) drop(chosen.id, slot);
			});
			set(end, "disabled", grouping || !chosen);
			set(end, "class", "sa-area");
			set(end, "aria-label", host ? t("studio.intoGroup", { name: title(host) }) :
				t("studio.arrangeTo", { slot: t("studio.slot." + slot) }));
			lane.append(end);
			destinations.push({ node: end, css: "sa-area", slot });
			grid.append(lane);
			peers.forEach((widget, index) => {
				const node = button(widget.title, () => {
					if (!node.isConnected) return;
					if (grouping && chosen !== widget) return drop(chosen.id, slot, widget.id);
					state.selected = widget.id;
					draw(true);
				});
				set(node, "class", "sa-chip");
				set(node, "aria-label", title(widget));
				set(node, "aria-pressed", String(chosen === widget));
				if (chosen === widget) focus = node;
				lane.append(node);
				destinations.push({ node, css: "sa-chip", slot, before: widget.id });
				// Pointer capture delivers its click to the source even on a
				// cancelled drop. Only a genuine tap should select or group it.
				let skipClick = false;
				const tap = node.onclick;
				node.onclick = event => { if (!skipClick || !event?.detail) tap(); };
				node.onkeydown = e => {
					if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
					if (drag && e.key === "Escape") { skipClick = true; clear(); }
					else if (!drag && !grouping && e.key === "ArrowUp" && index > 0) drop(widget.id, slot, peers[index - 1].id);
					else if (!drag && !grouping && e.key === "ArrowDown" && index + 1 < peers.length) drop(widget.id, slot, peers[index + 2]?.id);
					else return;
					e.preventDefault();
					e.stopPropagation();
				};
				node.onpointerdown = e => {
					if (drag || !node.isConnected || e.button !== 0) return;
					node.setPointerCapture(e.pointerId);
					node.focus({ preventScroll: true });
					skipClick = false;
					drag = { node, id: e.pointerId, x: e.clientX, y: e.clientY };
					set(node, "class", "sa-chip sa-drag");
				};
				node.onpointermove = e => {
					if (drag?.node !== node || drag.id !== e.pointerId) return;
					if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) >= 5) skipClick = true;
					const item = hit(e);
					if (item === over) return;
					if (over) set(over.node, "class", over.css);
					over = item;
					if (over) set(over.node, "class", over.css + " sa-drop");
				};
				node.onpointerup = e => {
					if (drag?.node !== node || drag.id !== e.pointerId) return;
					const item = hit(e);
					clear();
					if (item) { skipClick = true; drop(widget.id, item.slot, item.before); }
				};
				node.onpointercancel = node.onlostpointercapture = e => {
					if (drag?.node === node && drag.id === e.pointerId) { skipClick = true; clear(); }
				};
			});
			if (host && !home.get(host.id).host && canDissolve(host)) {
				const dissolve = button(t("studio.dissolve"), () => {
					if (dissolve.isConnected) drop(host.id, slot, undefined, "dissolve");
				});
				set(dissolve, "aria-label", t("studio.dissolveGroup", { name: title(host) }));
				lane.append(dissolve);
			}
		}
		if (focusSelection) focus?.focus();
	}
	draw(false);
	return { mode: method, items: [board] };
}
