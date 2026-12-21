// The canvas is the available conversation area. It never covers a
// permission request, the emergency controls or the preview strip.
import { $, make, set, placeStudioWindow } from "/dom.js";
import { t } from "/i18n.js";
import { button } from "/controls.js";
import { putText } from "/text.js";

const clamp = (n, low, high) => Math.round(Math.max(low, Math.min(high, n)));
export const defaultFrame = (index = 0) => ({ x: 100 - index % 5 * 6, y: index % 5 * 8, width: 320, height: 260 });
export function floating(w, element, place, index) {
	const canvas = $("studio-floating");
	const outer = make("div", { class: "sf-panel", role: "group", "aria-label": t("studio.floatTitle", { title: w.title }) });
	const bar = make("div", { class: "sf-bar" });
	const controls = make("section", { hidden: true });
	const content = make("div", { class: "sf-content" });
	const baseline = w.frame ?? defaultFrame(index);
	let frame = { ...baseline }, drag, folded = false;
	const label = make("span", { class: "sf-size" });
	const commit = button(t("studio.keepWindow"), () => outer.isConnected && place(w, "floating", frame));
	const cancel = button(t("studio.cancelWindow"), () => { frame = { ...baseline }; paint(); });
	controls.append(label, commit, cancel);
	function paint() {
		placeStudioWindow(outer, frame);
		set(controls, "hidden", Object.keys(baseline).every(k => baseline[k] === frame[k]));
		putText(label, frame.width + " × " + frame.height + " · " + frame.x + "% / " + frame.y + "%");
	}
	// These targets share the canvas coordinates used for the drag. They never
	// intercept the pointer or cover the composer and disappear on cancellation.
	function targets() {
		const guides = make("div", { class: "sf-guides", inert: true });
		const zones = new Map();
		for (const slot of ["sidebar", "workshop", "header", "composer"]) {
			const tab = make("span", { class: ["sf-guide", "sf-" + slot].join(" ") }, t("studio.slot." + slot));
			zones.set(slot, tab);
			guides.append(tab);
		}
		canvas.append(guides);
		return {
			at(e) {
				let dock;
				for (const [slot, tab] of zones) {
					const rect = tab.getBoundingClientRect();
					const hit = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
					if (hit) dock = slot;
					set(tab, "class", ["sf-guide", "sf-" + slot, hit ? "sf-over" : ""].join(" ").trim());
				}
				return dock;
			},
			clear: () => guides.remove(),
		};
	}
	function end() {
		drag?.targets?.clear();
		drag = undefined;
	}
	function handle(resize) {
		const node = make("button", {
			type: "button", class: resize ? "sf-resize" : "sf-move",
			title: t(resize ? "studio.resizeHint" : "studio.moveHint"),
			"aria-label": t(resize ? "studio.resizeWindow" : "studio.moveWindow", { title: w.title }),
		}, resize ? "◢" : "⠿  " + w.title);
		node.onpointerdown = e => {
			if (e.button !== 0 || drag || !outer.isConnected) return;
			const rect = outer.getBoundingClientRect(), area = canvas.getBoundingClientRect();
			node.setPointerCapture(e.pointerId);
			drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, frame, rect, area };
			node.focus({ preventScroll: true });
			e.preventDefault();
		};
		node.onpointermove = e => {
			if (!drag || drag.pointer !== e.pointerId || !outer.isConnected) return;
			const { x, y, frame: start, rect, area } = drag;
			const dx = e.clientX - x, dy = e.clientY - y;
			if (!drag.targets && !resize) {
				if (Math.hypot(dx, dy) < 6) return;
				drag.targets = targets();
			}
			drag.targets?.at(e);
			const width = resize ? clamp(rect.width + dx, 200, Math.min(area.width, 960)) : start.width;
			const height = resize ? clamp(rect.height + dy, 120, Math.min(area.height, 900)) : start.height;
			const roomX = area.width - (resize ? width : rect.width);
			const roomY = area.height - (resize ? height : rect.height);
			frame = {
				x: roomX > 0 ? clamp(100 * (rect.left - area.left + (resize ? 0 : dx)) / roomX, 0, 100) : start.x,
				y: roomY > 0 ? clamp(100 * (rect.top - area.top + (resize ? 0 : dy)) / roomY, 0, 100) : start.y,
				width, height,
			};
			paint();
		};
		node.onpointerup = e => {
			if (drag?.pointer !== e.pointerId) return;
			const dock = drag.targets?.at(e);
			end();
			if (dock && outer.isConnected) void place(w, dock, frame);
		};
		node.onlostpointercapture = node.onpointercancel = e => {
			if (drag?.pointer !== e.pointerId) return;
			frame = drag.frame;
			end();
			paint();
		};
		node.onkeydown = e => {
			if (e.key === "Escape") { frame = { ...baseline }; end(); }
			else {
				const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
				if (!direction || e.altKey || e.ctrlKey || e.metaKey) return;
				const step = resize ? (e.shiftKey ? 40 : 10) : (e.shiftKey ? 10 : 2);
				const [dx, dy] = direction.map(n => n * step);
				frame = resize ? { ...frame, width: clamp(frame.width + dx, 200, 960), height: clamp(frame.height + dy, 120, 900) }
					: { ...frame, x: clamp(frame.x + dx, 0, 100), y: clamp(frame.y + dy, 0, 100) };
			}
			e.preventDefault();
			e.stopPropagation();
			paint();
		};
		return node;
	}
	const fold = button("−", () => {
		folded = !folded;
		set(fold, "aria-expanded", String(!folded));
		set(outer, "class", folded ? "sf-panel sf-min" : "sf-panel");
		putText(fold, folded ? "+" : "−");
	});
	set(fold, "aria-label", t("studio.foldWindow", { title: w.title }));
	set(fold, "aria-expanded", "true");
	const destination = make("select", { "aria-label": t("studio.dockWindow", { title: w.title }) });
	destination.append(make("option", { value: "" }, t("studio.dock")));
	for (const slot of ["workshop", "sidebar", "composer", "actions", "header", "view", "page"]) {
		destination.append(make("option", { value: slot }, t("studio.slot." + slot)));
	}
	destination.onchange = () => {
		const slot = destination.value;
		destination.value = "";
		if (slot && outer.isConnected) void place(w, slot, frame);
	};
	bar.append(handle(false), destination, fold);
	content.append(element);
	outer.append(bar, controls, content, handle(true));
	canvas.append(outer);
	paint();
}

export function frameEditor(w, { group, input, hint }) {
	const area = group("se-row");
	const current = w.frame ?? defaultFrame();
	for (const key of ["x", "y", "width", "height"]) {
		area.append(input(t("studio.frame." + key), current[key], value => {
			w.frame = { ...(w.frame ?? current), [key]: Number(value) };
		}));
	}
	return [area, hint(t("studio.frameHint"))];
}
