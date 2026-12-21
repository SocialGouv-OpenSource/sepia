// The page records the location of editable blocks while drawing them.
// Picking never reads DOM content, control values, labels or component code.
import { $, make, onStudioClick, set } from "/dom.js";
import { action, button } from "/controls.js";
import { t } from "/i18n.js";
import { putCode } from "/text.js";
import { colorRegions, pluginPorts, slots } from "../../extensions/shared/studio-design.ts";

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

// Keep the user's brief in this creator only. The text below is assembled
// locally, including the reviewed ids of named slots. It never reads the
// current message, selections, values, example titles, or program source.
export function guidedRequest(design, plan, commit, clear, close) {
	const group = make("div", { class: "sg-creator" });
	const row = make("div", { class: "sg-choices" });
	const recipes = new Map([
		["custom", ["studio.guideCustom", "studio.briefCustom", "workshop"]],
		["timer", ["studio.guideFocus", "studio.briefFocus", "floating"]],
		["writing", ["studio.guideWriting", "studio.briefWriting", "page"]],
		["metrics", ["studio.guideMetric", "studio.briefMetric", "header"]],
		["deck", ["studio.guideComposer", "studio.briefComposer", "composer"]],
		["transform", ["studio.guideTransform", "studio.briefTransform", "actions"]],
	]);
	const formats = new Map([
		["preview", "studio.guideProposal"], ["compare", "studio.guideAlternates"],
		["package", "studio.guideBundle"], ["install", "studio.guideReview"],
	]);
	function choice(key, title, labels, change) {
		const label = make("label", {}, t(title));
		const node = make("select", { "aria-label": t(title) });
		for (const [value, text] of labels) node.append(make("option", { value }, text));
		if (!labels.has(plan[key])) plan[key] = labels.keys().next().value;
		node.value = plan[key];
		node.onchange = () => {
			if (!labels.has(node.value)) return;
			plan[key] = node.value;
			change?.();
			review();
		};
		label.append(node);
		row.append(label);
		return node;
	}
	const recipe = choice("kind", "studio.guideKind", new Map([...recipes].map(([id, [label]]) => [id, t(label)])), () => {
		location.value = plan.slot = recipes.get(plan.kind)[2];
	});
	const ports = pluginPorts(design);
	const targets = new Map(slots.map(key => [key, t("studio.slot." + key)]));
	for (const id of ports.keys()) targets.set(id, t("studio.guideHost", { id }));
	const location = choice("slot", "studio.guideLocation", targets);
	const scope = choice("scope", "studio.guideScope", new Map([["thread", t("studio.perThread")], ["shared", t("studio.sharedInputs")]]));
	choice("output", "studio.guidePolicy", new Map([...formats].map(([id, label]) => [id, t(label)])));
	const text = make("textarea", { "aria-label": t("studio.guideIdea"), placeholder: t("studio.guideHint"), maxlength: "2000" });
	text.value = plan.idea;
	text.oninput = () => { plan.idea = text.value; review(); };
	const label = make("label", {}, t("studio.guideIdea"));
	label.append(text);
	const full = make("details", { open: !!plan.expanded });
	const copy = make("p");
	full.ontoggle = () => { if (full.isConnected) plan.expanded = full.open; };
	full.append(make("summary", {}, t("studio.guideDraft")), copy);
	const actions = make("div", { class: "sg-actions" });
	const submit = button(t("studio.guideContinue"), () => {
		if (submit.isConnected) commit(request());
	});
	set(submit, "class", "primary");
	const reset = button(t("studio.clearRequest"), () => { if (reset.isConnected) clear(); });
	actions.append(submit, reset, button(t("studio.close"), close), make("span", { class: "note" }, t("studio.guideExplain")));
	group.append(row, label, full, actions);
	function request() {
		const lines = [t("studio.briefStart"), t(recipes.get(plan.kind)[1])];
		const target = ports.get(plan.slot);
		if (target) {
			const mount = JSON.stringify({ plugin: target.plugin, port: target.port });
			lines.push(t("studio.briefMount", { mount }));
		} else if (plan.kind !== "deck") {
			lines.push(t("studio.briefPlace", { area: targets.get(plan.slot), slot: plan.slot }));
		}
		if (!scope.disabled) lines.push(t(plan.scope === "thread" ? "studio.briefThread" : "studio.briefShared"));
		lines.push(t(plan.output === "preview" ? "studio.briefProposal" : plan.output === "compare" ? "studio.briefAlternates" : "studio.briefBundle"));
		if (plan.output === "install") lines.push(t("studio.briefReview"));
		if (plan.idea.trim()) lines.push("", plan.idea.trim());
		return lines.join("\n");
	}
	function review() {
		set(location, "disabled", plan.kind === "deck");
		set(scope, "disabled", ["deck", "transform", "metrics"].includes(plan.kind));
		putCode(copy, request());
	}
	review();
	return { mode: recipe, items: [group] };
}
