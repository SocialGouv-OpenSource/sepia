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

export function widgetGroup(id, items, kind, slot) {
	const captions = items.map(w => [...w.title.trim()].slice(0, 18).join("").trim());
	const children = items.map((w, index) => ({ kind: "outlet", label: captions[index], entries: [{ widget: w.id }] }));
	const label = captions.join(" · ");
	const body = { kind, children };
	if (kind === "split") Object.assign(body, { key: "width", label, initial: 50 });
	if (kind === "tabs") body.items = captions;
	const host = { id, title: label, slot, body };
	if (slot === "floating") host.frame = { x: 50, y: 30, width: 680, height: 420 };
	return host;
}

// At a card, insert before it. At a region, append. No renumbering:
// equal orders remain stable through the normal sort used by the renderer.
function move(base, id, slot, before, kind) {
	const next = structuredClone(base);
	const pool = independentWidgets(next);
	const item = pool.find(w => w.id === id);
	const target = before && pool.find(w => w.id === before && w.slot === slot);
	if (!item || (before && !target) || item === target || !slots.includes(slot)) return;
	let placed;
	if (kind === "move") {
		placed = item;
		placed.slot = slot;
		next.widgets.splice(next.widgets.indexOf(item), 1);
	} else {
		if (!target || !canNest(item) || !canNest(target)) return;
		let name = "pair", suffix = 1;
		while (next.widgets.some(w => w.id === name)) name = "pair-" + (++suffix);
		placed = widgetGroup(name, [target, item], kind, slot);
	}
	const peers = next.widgets.filter(w => w.slot === slot).sort(byOrder);
	const anchor = target || peers.at(-1);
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
			if (!entry) { putText(status, t("studio.arrangeUnavailable")); return; }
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
		const pool = independentWidgets(state.design).sort(byOrder);
		const chosen = pool.find(w => w.id === state.selected);
		const grouping = method.value !== "move";
		set(undo, "disabled", at === 0);
		set(redo, "disabled", at === edits.length - 1);
		set(preview, "disabled", JSON.stringify(state.design) === JSON.stringify(source));
		set(method, "disabled", !chosen);
		const active = chosen ? t("studio.arrangeSelected", { name: title(chosen), slot: t("studio.slot." + chosen.slot) }) + " " : "";
		putText(status, active + t(grouping ? "studio.arrangeTogether" : "studio.arrangeHelp") +
			(pool.length < state.design.widgets.length ? " " + t("studio.arrangeManaged") : ""));
		const destinations = [];
		let focus;
		grid.replaceChildren();
		const hit = e => destinations.find(item => {
			if (drag.node === item.node || item.node.disabled) return false;
			const rect = item.node.getBoundingClientRect();
			return e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
		});
		for (const slot of slots) {
			const lane = box("sa-lane");
			const end = button(t("studio.slot." + slot), () => {
				if (end.isConnected && chosen && !grouping) drop(chosen.id, slot);
			});
			set(end, "disabled", grouping || !chosen);
			set(end, "class", "sa-area");
			set(end, "aria-label", t("studio.arrangeTo", { slot: t("studio.slot." + slot) }));
			lane.append(end);
			destinations.push({ node: end, css: "sa-area", slot });
			grid.append(lane);
			const peers = pool.filter(w => w.slot === slot);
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
		}
		if (focusSelection) focus?.focus();
	}
	draw(false);
	return { mode: method, items: [board] };
}
