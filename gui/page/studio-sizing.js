// Native columns and split widgets use the same keyboard and pointer rules.
// A drag paints a temporary size. Release commits it, losing capture cancels.
import { $, make, set } from "/dom.js";
import { button } from "/controls.js";
import { putText } from "/text.js";
import { t } from "/i18n.js";
import { layoutRanges } from "../../extensions/shared/studio-design.ts";

export function separator({ css, label, low, high, initial, read, save, paint, units, direction = 1 }) {
	const node = make("div", { class: css, role: "separator", "aria-orientation": "vertical",
		"aria-label": label, "aria-valuemin": String(low), "aria-valuemax": String(high), tabindex: save ? "0" : "-1" });
	const limit = value => Math.max(low, Math.min(high, Math.round(value)));
	let drag, shown;
	function draw(value) {
		if (value === shown) return;
		shown = value;
		paint(value);
		set(node, "aria-valuenow", String(value));
	}
	const update = () => draw(drag?.value ?? read());
	if (!save) return { node, update };
	function end(commit) {
		const { pointer, value } = drag;
		drag = undefined;
		if (node.hasPointerCapture?.(pointer)) node.releasePointerCapture(pointer);
		if (commit && node.isConnected && value !== read()) save(value);
		else draw(read());
	}
	node.onpointerdown = event => {
		if (drag || event.button !== 0 || !node.isConnected) return;
		const scale = units();
		if (!Number.isFinite(scale) || !scale) return;
		node.focus({ preventScroll: true });
		node.setPointerCapture(event.pointerId);
		drag = { pointer: event.pointerId, x: event.clientX, scale, start: read(), value: read() };
		event.preventDefault();
	};
	node.onpointermove = event => {
		if (!drag || drag.pointer !== event.pointerId || !node.isConnected) return;
		drag.value = limit(drag.start + direction * (event.clientX - drag.x) * drag.scale);
		draw(drag.value);
	};
	node.onpointerup = event => { if (drag && drag.pointer === event.pointerId) end(true); };
	node.onpointercancel = node.onlostpointercapture = event => { if (drag && drag.pointer === event.pointerId) end(false); };
	node.onkeydown = event => {
		if (event.altKey || event.ctrlKey || event.metaKey || !node.isConnected) return;
		const step = direction * (event.shiftKey ? 10 : 1);
		const keys = { ArrowLeft: read() - step, ArrowRight: read() + step, Home: low, End: high, Enter: initial };
		if (drag ? event.key !== "Escape" : !Object.hasOwn(keys, event.key)) return;
		event.preventDefault();
		event.stopPropagation();
		if (drag) end(false);
		else if (limit(keys[event.key]) !== read()) save(limit(keys[event.key]));
	};
	return { node, update };
}

const defaults = { sessionWidth: 304, workshopWidth: 340, chatWidth: 780, composerHeight: 44,
	fontSize: 15, composerFont: 15, codeSize: 13, radius: 8 };

// Only the size tokens change as the user drags. No widget is remounted,
// form value rewritten or proposal altered until the user asks for a preview.
export function sizeControls(original, paint, preview, close) {
	const patch = {}, fields = new Map(), handles = new Map();
	const marker = $("studio-layout");
	const area = make("div", { class: "ss-sliders" });
	const tools = make("div", { class: "se-row" });
	const live = () => area.isConnected && marker.isConnected;
	const apply = button(t("studio.sizePreview"), () => { if (live()) preview(patch); });
	const read = key => Object.hasOwn(patch, key) ? patch[key] ?? defaults[key] : original[key] ?? defaults[key];
	function draw(key, value) {
		const { control, indicator } = fields.get(key);
		control.value = String(value);
		putText(indicator, value + " px");
	}
	function display(transient = {}) {
		const next = { ...original };
		for (const [k, value] of Object.entries({ ...patch, ...transient })) {
			if (value === null) delete next[k]; else next[k] = value;
		}
		paint(next);
		set(apply, "disabled", Object.keys(patch).length === 0);
	}
	function save(key, value) {
		if (!live()) return;
		if ((original[key] ?? null) === value) delete patch[key]; else patch[key] = value;
		draw(key, read(key));
		handles.get(key)?.update();
		display();
	}
	for (const [key, fallback] of Object.entries(defaults)) {
		const label = t("studio.key." + key);
		const [low, high] = layoutRanges[key];
		const holder = make("label", { class: "ss-dimension" }, label);
		const indicator = make("strong");
		const control = make("input", { type: "range", min: String(low), max: String(high), "aria-label": label });
		control.oninput = () => save(key, Number(control.value));
		fields.set(key, { control, indicator });
		draw(key, read(key));
		holder.append(indicator, control);
		area.append(holder);
		if (key === "sessionWidth" || key === "workshopWidth") {
			const sessions = key === "sessionWidth";
			const direction = sessions === (original.sessions === "right") ? -1 : 1;
			const handle = separator({
				css: sessions ? "ss-handle ss-sessions" : "ss-handle ss-workshop",
				label: t("studio.sizeGrip", { label }), low, high, initial: original[key] ?? fallback,
				read: () => read(key), save: value => save(key, value), direction, units: () => 1,
				paint(value) {
					draw(key, value);
					if (live()) display({ [key]: value });
				},
			});
			handles.set(key, handle);
			handle.update();
			marker.append(handle.node);
		}
	}
	set(apply, "disabled", true);
	const reset = button(t("studio.sizeDefaults"), () => {
		if (live()) for (const key of fields.keys()) save(key, null);
	});
	tools.append(make("strong", {}, t("studio.sizeTitle")), apply, reset, button(t("studio.cancelSize"), () => { if (live()) close(); }));
	return { items: [tools, make("span", { class: "note" }, t("studio.sizeHint")), area],
		mode: fields.get("sessionWidth").control, dispose: () => marker.replaceChildren() };
}
