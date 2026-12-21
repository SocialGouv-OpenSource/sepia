// The page records the location of editable blocks while drawing them.
// Picking never reads DOM content, control values, labels or component code.
import { $, make, onStudioClick, set } from "/dom.js";
import { action, button } from "/controls.js";
import { t } from "/i18n.js";
import { colorRegions } from "../../extensions/shared/studio-design.ts";

const locations = new WeakMap();
export function address(node, id, kind, path) {
	locations.set(node, blockAddress(id, kind, path));
}

export function blockAddress(id, kind, path) {
	return { id, kind, path: path ? path.slice(1).split(".").map(Number) : [] };
}

export function listenForBlock(picking, select, surfaces) {
	// Use the very same roots as regional appearance. The innermost mapped
	// target wins, so a widget keeps its exact address inside a native area.
	for (const [region, ids] of Object.entries(surfaces)) {
		for (const id of ids) locations.set($(id), { region });
	}
	// Keep the emergency stop, picker exit and open reviews under operator control.
	const protectedNodes = new Set(["abort", "studio-compose", "studio-switch", "studio-access", "studio-test", "aside", "studio-offer", "folder-popover", "session-menu"].map(id => $(id)));
	onStudioClick(event => {
		if (!picking() || !$("question").hidden || !$("settings-modal").hidden) return;
		for (let node = event.target; node; node = node.parentElement) {
			if (protectedNodes.has(node)) return;
			const target = locations.get(node);
			if (!target || !node.isConnected) continue;
			event.preventDefault();
			event.stopImmediatePropagation();
			action(() => { if (picking() && node.isConnected && $("question").hidden && $("settings-modal").hidden) select(target); })();
			return;
		}
	});
}

// The list gives keyboard users and narrow layouts the same addresses as a
// direct click, including blocks inside collapsed groups and inactive views.
export function targetPicker(design, select, cancel) {
	const group = make("div", { class: "si-picker" });
	const options = make("select", { "aria-label": t("studio.pickElement") });
	const addresses = [];
	const add = (title, target) => {
		const value = String(addresses.length);
		addresses.push(target);
		options.append(make("option", { value }, title));
	};
	for (const region of colorRegions) add(t("studio.region." + region), { region });
	for (const widget of design.widgets) {
		function visit(block, path) {
			const at = path.length ? " · " + path.map(i => i + 1).join(".") : "";
			add(widget.title + at + " · " + t("studio.kind." + block.kind), { id: widget.id, kind: block.kind, path });
			block.children?.forEach((child, i) => visit(child, [...path, i]));
		}
		visit(widget.body, []);
	}
	options.value = "0";
	const confirm = button(t("studio.ask"), () => select(addresses[Number(options.value)]));
	set(confirm, "class", "primary");
	group.append(make("strong", {}, t("studio.targetHint")), options, confirm, button(t("studio.close"), cancel));
	return { mode: options, items: [group] };
}
