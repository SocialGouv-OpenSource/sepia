// Starters are ordinary editable widget trees, built from exactly the same
// primitives that the model and the graphical composer can combine.
import { t } from "/i18n.js";

const stat = (label, text) => ({ kind: "stat", label, text });
const grid = (...children) => ({ kind: "grid", columns: 2, children });
const stack = (...children) => ({ kind: "stack", children });
const insert = (label, text) => ({ kind: "button", action: "insert", label, text });
export function starters() {
	const context = { kind: "progress", label: t("studio.context"), value: "{{context}}" };
	const progress = { kind: "progress", label: t("studio.tasks"), value: "{{progress}}" };
	const summary = grid(stat(t("studio.tokens"), "{{tokens}}"), stat(t("studio.cost"), "{{cost}}"));
	const changes = { kind: "chart", items: [t("studio.added"), t("studio.removed")], rows: [["{{added}}"], ["{{removed}}"]] };
	return [
		{ id: "brief", slot: "composer", title: t("studio.brief"), chrome: "quiet", body: { kind: "row", children: [
			{ kind: "field", label: t("studio.topic"), key: "topic" },
			insert(t("studio.plan"), t("studio.planText") + " {{local.topic}}"),
			insert(t("studio.explain"), t("studio.explainText") + " {{local.topic}}"),
		] } },
		{ id: "progress", slot: "page", title: t("studio.dashboard"), computed: [
			{ key: "complete", op: "checked", args: ["{{local.items}}"] }, { key: "all", op: "total", args: ["{{local.items}}"] },
			{ key: "ratio", op: "percent", args: ["{{local.complete}}", "{{local.all}}"] },
			{ key: "percent", op: "round", args: ["{{local.ratio}}"] },
		], body: stack({ kind: "progress", label: t("studio.progress"), value: "{{local.percent}}" },
			grid({ kind: "checklist", key: "items", label: t("studio.daily"), items: [t("studio.plan"), t("studio.tests"), t("studio.review")] },
				stack({ kind: "timer", minutes: 25, key: "focus", label: t("studio.focus") }, { kind: "note", key: "notes", label: t("studio.notes") }))) },
		{ id: "overview", slot: "view", title: t("studio.overview"), body: stack(
			{ kind: "heading", text: "{{title}}" }, { kind: "badge", text: "{{model}} · {{level}}" },
			grid(stack(progress, { kind: "list", source: "tasks" }), stack(context, summary)),
			grid(changes, { kind: "note", key: "notes", label: t("studio.notes") })) },
		{ id: "focus", slot: "workshop", title: t("studio.focus"), chrome: "accent",
			body: { kind: "timer", key: "clock", label: t("studio.interval"), minutes: 25 } },
		{ id: "daily", slot: "sidebar", title: t("studio.daily"), body: { kind: "checklist", key: "list", label: t("studio.tasks") } },
		{ id: "shortcuts", slot: "actions", title: t("studio.shortcuts"), chrome: "plain",
			body: { kind: "row", children: [insert(t("studio.review"), t("studio.reviewText")), insert(t("studio.tests"), t("studio.testsText")), insert(t("studio.summary"), t("studio.summaryText"))] } },
		{ id: "meter", slot: "header", title: t("studio.meter"), chrome: "plain", body: { kind: "row", children: [
			{ kind: "badge", text: "{{model}}" }, { kind: "text", text: "{{tokens}} / {{capacity}} · {{context}}%" }, { kind: "text", text: "{{cost}}", tone: "accent" },
		] } },
		{ id: "pad", slot: "workshop", title: t("studio.notes"), body: { kind: "note", key: "memo", label: t("studio.personal") } },
		{ id: "changes", slot: "workshop", title: t("studio.diff"), body: stack(changes, { kind: "button", label: t("studio.showFiles"), action: "panel", target: "changes" }) },
		{ id: "session", slot: "chat", title: t("studio.session"), body: { kind: "tabs", items: [t("studio.tasks"), t("studio.context")],
			children: [stack(progress, { kind: "list", source: "tasks" }), stack(context, summary)] } },
	];
}

export function newBlock(kind, key) {
	const label = t("studio.kind." + kind);
	const child = { kind: "text", text: t("studio.sampleText") };
	switch (kind) {
		case "stack": case "row": return { kind, children: [child] };
		case "grid": return { kind, columns: 2, children: [child] };
		case "tabs": return { kind, items: [label], children: [child] };
		case "fold": return { kind, label, children: [child] };
		case "divider": return { kind };
		case "heading": case "badge": case "text": case "code": return { kind, text: label };
		case "stat": return { kind, label, text: "{{tokens}}" };
		case "progress": return { kind, label, value: "{{context}}" };
		case "chart": return { kind, items: [label], rows: [["{{done}}"]] };
		case "table": return { kind, columnsText: [label], rows: [["{{model}}"]] };
		case "list": return { kind, source: "tasks" };
		case "button": return { kind, label, action: "insert", text: t("studio.reviewText") };
		case "choice": return { kind, label, key, items: [t("studio.plan"), t("studio.explain")] };
		case "timer": return { kind, label, key, minutes: 25 };
		default: return { kind, label, key };
	}
}
