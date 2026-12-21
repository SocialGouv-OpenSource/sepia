// Starters are ordinary editable widget trees, built from exactly the same
// primitives that the model and the graphical composer can combine.
import { t } from "/i18n.js";
import { readingTime, topicWheel, listTransform, rehearsal } from "../../extensions/shared/studio-examples.ts";

const stat = (label, text) => ({ kind: "stat", label, text });
const grid = (...children) => ({ kind: "grid", columns: 2, children });
const stack = (...children) => ({ kind: "stack", children });
const insert = (label, text) => ({ kind: "button", action: "insert", label, text });
export function newMark(shape) {
	const points = {
		rect: [0, 0, 400, 80], circle: [200, 36, 20], polygon: [0, 80, 120, 25, 300, 80],
		line: [100, 40, 200, 10, 300, 40], arc: [200, 40, 24, 180, 360],
	}[shape];
	return { shape, points, ink: "#7066ad" };
}

function horizon(sun) {
	return { kind: "drawing", height: 72, label: t("studio.scenery"), marks: [
		{ shape: "rect", points: [0, 0, 400, 72], ink: "#f7debd" },
		{ shape: "circle", points: [sun, 29, 19], ink: "#e67950" },
		{ shape: "line", points: [16, 22, 38, 22], weight: 3, ink: "#fff1d8" },
		{ shape: "line", points: [26, 17, 47, 17], weight: 3, ink: "#fff1d8" },
		{ shape: "line", points: [305, 13, 341, 13], weight: 3, ink: "#fff1d8" },
		{ shape: "polygon", points: [0, 46, 22, 37, 54, 43, 101, 28, 149, 43, 198, 32, 262, 50, 304, 34, 400, 52, 400, 72, 0, 72], ink: "#bd8891" },
		{ shape: "polygon", points: [0, 43, 45, 54, 92, 48, 141, 54, 204, 39, 242, 55, 315, 47, 369, 26, 400, 38, 400, 72, 0, 72], ink: "#77638a" },
		{ shape: "polygon", points: [0, 52, 72, 67, 144, 59, 216, 67, 253, 57, 300, 62, 364, 47, 400, 43, 400, 72, 0, 72], ink: "#454364" },
	] };
}
export function starters() {
	const context = { kind: "progress", label: t("studio.context"), value: "{{context}}" };
	const progress = { kind: "progress", label: t("studio.tasks"), value: "{{progress}}" };
	const summary = grid(
		{ ...stat(t("studio.tokens"), "{{tokens}}"), look: { icon: "gauge", size: "large", surface: "card" } },
		{ ...stat(t("studio.cost"), "{{cost}}"), look: { icon: "report", size: "large", surface: "card" } });
	const changes = { kind: "chart", items: [t("studio.added"), t("studio.removed")], rows: [["{{added}}"], ["{{removed}}"]] };
	return [
		{ id: "brief", icon: "message", slot: "composer", title: t("studio.brief"), chrome: "quiet", body: { kind: "row", children: [
			{ kind: "field", label: t("studio.topic"), key: "topic" },
			insert(t("studio.plan"), t("studio.planText") + " {{local.topic}}"),
			insert(t("studio.explain"), t("studio.explainText") + " {{local.topic}}"),
		] } },
		{ id: "progress", icon: "tasks", slot: "page", title: t("studio.dashboard"), computed: [
			{ key: "complete", op: "checked", args: ["{{local.items}}"] }, { key: "all", op: "total", args: ["{{local.items}}"] },
			{ key: "ratio", op: "percent", args: ["{{local.complete}}", "{{local.all}}"] },
			{ key: "percent", op: "round", args: ["{{local.ratio}}"] },
		], body: stack({ kind: "progress", label: t("studio.progress"), value: "{{local.percent}}" },
			grid({ kind: "checklist", key: "items", label: t("studio.daily"), items: [t("studio.plan"), t("studio.tests"), t("studio.review")] },
				stack({ kind: "timer", minutes: 25, key: "focus", label: t("studio.focus") }, { kind: "note", key: "notes", label: t("studio.notes") }))) },
		{ id: "horizon", icon: "image", slot: "composer", title: t("studio.horizon"), chrome: "plain", computed: [
			{ key: "words", op: "minimum", args: ["{{words}}", 100] },
			{ key: "shift", op: "multiply", args: ["{{local.words}}", 3.2] },
			{ key: "sun", op: "sum", args: ["{{local.shift}}", 40] },
		], body: stack(horizon("{{local.sun}}"), { kind: "progress", label: t("studio.draftWords"), value: "{{words}}", max: 100 }) },
		{ id: "goal", icon: "gauge", slot: "composer", title: t("studio.goal"), chrome: "plain", computed: [
			{ key: "ratio", op: "percent", args: ["{{words}}", "{{local.goal}}"] },
			{ key: "percent", op: "round", args: ["{{local.ratio}}"] },
		], body: grid(
			{ kind: "slider", label: t("studio.targetWords"), key: "goal", min: 10, max: 1000, initial: 100 },
			stack({ kind: "progress", label: t("studio.draftWords"), value: "{{local.percent}}" },
				{ kind: "text", text: "{{words}} / {{local.goal}}", when: { key: "ratio", below: 100 } },
				{ kind: "badge", text: t("studio.goalMet"), when: { key: "ratio", atLeast: 100 } })) },
		{ id: "overview", icon: "report", slot: "view", title: t("studio.overview"), body: stack(
			{ kind: "row", look: { align: "spread", surface: "quiet", corners: "round", spacing: "airy" },
				colors: { paper: "#193d38", accent: "#91e2c8" }, children: [
					{ kind: "heading", text: "{{title}}", look: { size: "large", font: "serif", icon: "message" } },
					{ kind: "badge", text: "{{model}} · {{level}}", look: { icon: "plug" } },
				] },
			grid({ ...stack(progress, { kind: "list", source: "tasks" }), look: { surface: "card", spacing: "airy" } },
				{ ...stack(context, summary), look: { surface: "tinted", spacing: "airy" } }),
			grid({ ...stack({ kind: "heading", text: t("studio.diff"), look: { icon: "folder" } }, changes,
				{ kind: "button", label: t("studio.showFiles"), action: "panel", target: "changes", look: { icon: "report", emphasis: "quiet" } }),
				look: { surface: "quiet" } },
				{ kind: "note", key: "notes", label: t("studio.notes"), look: { surface: "quiet" } })) },
		{ id: "focus", icon: "clock", slot: "workshop", title: t("studio.focus"), chrome: "accent",
			body: { kind: "timer", key: "clock", label: t("studio.interval"), minutes: 25 } },
		{ id: "threadpad", icon: "message", title: t("studio.threadpad"), slot: "workshop", scope: "thread",
			body: stack({ kind: "note", key: "notes", label: t("studio.notes") },
				{ kind: "checklist", key: "list", label: t("studio.tasks") }) },
		{ id: "daily", icon: "tasks", slot: "sidebar", title: t("studio.daily"), body: { kind: "checklist", key: "list", label: t("studio.tasks") } },
		{ id: "shortcuts", icon: "plug", slot: "actions", title: t("studio.shortcuts"), chrome: "plain",
			body: { kind: "row", children: [
				{ ...insert(t("studio.review"), t("studio.reviewText")), shortcut: t("studio.reviewAlias") },
				{ ...insert(t("studio.tests"), t("studio.testsText")), shortcut: t("studio.testsAlias") },
				{ ...insert(t("studio.summary"), t("studio.summaryText")), shortcut: t("studio.summaryAlias") },
			] } },
		{ id: "format", icon: "write", slot: "actions", title: t("studio.format"), chrome: "plain",
			body: { kind: "row", children: [
				{ ...insert(t("studio.bold"), "**"), position: "wrap", suffix: "**" },
				{ ...insert(t("studio.snippet"), "```\n"), position: "wrap", suffix: "\n```" },
				{ ...insert(t("studio.bullet"), "• "), position: "caret" },
				{ ...insert(t("studio.context"), t("studio.contextText")), position: "prepend" },
			] } },
		{ id: "meter", icon: "gauge", slot: "header", title: t("studio.meter"), chrome: "plain", body: { kind: "row", children: [
			{ kind: "badge", text: "{{model}}" }, { kind: "text", text: "{{tokens}} / {{capacity}} · {{context}}%" }, { kind: "text", text: "{{cost}}", tone: "accent" },
		] } },
		{ id: "pad", icon: "write", slot: "workshop", title: t("studio.notes"), body: { kind: "note", key: "memo", label: t("studio.personal") } },
		{ id: "changes", icon: "report", slot: "workshop", title: t("studio.diff"), body: stack(changes, { kind: "button", label: t("studio.showFiles"), action: "panel", target: "changes" }) },
		{ id: "rehearsal", icon: "clock", slot: "view", title: t("studio.rehearsal"),
			body: { kind: "component", label: t("studio.speakingTime"), key: "speech", inputs: ["words"], script: rehearsal } },
		{ id: "lists", icon: "tasks", slot: "actions", title: t("studio.selectionLists"), chrome: "plain",
			body: { kind: "component", label: t("studio.selectionLists"), key: "format", inputs: ["selection"], script: listTransform } },
		{ id: "reading-time", icon: "clock", slot: "composer", title: t("studio.jsReader"), chrome: "quiet", body: newBlock("component", "reading") },
		{ id: "topic-wheel", icon: "message", slot: "workshop", title: t("studio.jsTopics"), body: stack(
			{ kind: "field", label: t("studio.jsTopicList"), key: "topics", initial: t("studio.jsTopicsExample") },
			{ kind: "component", label: t("studio.jsTopics"), key: "wheel", inputs: ["local.topics"], script: topicWheel }) },
		{ id: "session", icon: "read", slot: "chat", title: t("studio.session"), body: { kind: "tabs", items: [t("studio.tasks"), t("studio.context")],
			children: [stack(progress, { kind: "list", source: "tasks" }), stack(context, summary)] } },
	];
}

/** These are ordinary compositions. The gallery previews their settings
 * and adds copies of their widgets, leaving existing controls intact. */
export function workspaces(samples) {
	const use = (...ids) => ids.map(id => samples.find(w => w.id === id));
	return [
		{
			name: t("studio.writing"), description: t("studio.writingTools"), symbol: "edit",
			layout: {
				font: "serif", messages: "cards", chatWidth: 920, composerHeight: 100, workshop: "open",
				paper: "#f6fbf7", accent: "#226154", darkPaper: "#162621", darkAccent: "#88dec6",
			},
			widgets: use("goal", "format", "pad"),
		},
		{
			name: t("studio.project"), description: t("studio.projectTools"), symbol: "gauge",
			layout: {
				sessions: "right", density: "compact", font: "system", workshop: "open", messages: "plain",
				paper: "#f4f6fe", accent: "#40559f", darkPaper: "#19223a", darkAccent: "#b2c7ff",
			},
			widgets: use("overview", "meter", "changes", "shortcuts"),
		},
		{
			name: t("studio.reading"), description: t("studio.readingTools"), symbol: "read",
			layout: {
				font: "serif", fontSize: 18, messages: "plain", density: "airy", sidebar: "rail", workshop: "rail", chatWidth: 760,
				paper: "#fff7eb", accent: "#883d1d", darkPaper: "#271e1d", darkAccent: "#ffc4a4",
			},
			widgets: use("horizon"),
		},
		{
			name: t("studio.speech"), description: t("studio.speechTools"), symbol: "clock",
			layout: {
				font: "serif", messages: "cards", chatWidth: 880, workshop: "open", radius: 12, composerHeight: 92,
				paper: "#fbf8ef", accent: "#205856", darkPaper: "#132528", darkAccent: "#a8ddc0",
				regions: {
					sessions: { paper: "#173337", accent: "#b5e5c4" },
					composer: { paper: "#f0f8f2", accent: "#20554a", darkPaper: "#1d3534", darkAccent: "#aff0cb" },
				},
			},
			widgets: use("rehearsal", "topic-wheel", "pad", "lists"),
		},
	];
}

export function newBlock(kind, key) {
	const label = t("studio.kind." + kind);
	const child = { kind: "text", text: t("studio.sampleText") };
	switch (kind) {
		case "stack": case "row": return { kind, children: [child] };
		case "grid": return { kind, columns: 2, children: [child] };
		case "split": return { kind, label, key, initial: 50, children: [
			{ kind: "stack", children: [child] }, { kind: "stack", children: [{ ...child }] },
		] };
		case "tabs": return { kind, items: [label], children: [child] };
		case "fold": return { kind, label, children: [child] };
		case "divider": return { kind };
		case "heading": case "badge": case "text": case "code": return { kind, text: label };
		case "stat": return { kind, label, text: "{{tokens}}" };
		case "progress": return { kind, label, value: "{{context}}" };
		case "drawing": return horizon(200);
		case "chart": return { kind, items: [label], rows: [["{{done}}"]] };
		case "table": return { kind, columnsText: [label], rows: [["{{model}}"]] };
		case "list": return { kind, source: "tasks" };
		case "button": return { kind, label, action: "insert", text: t("studio.reviewText") };
		case "choice": return { kind, label, key, items: [t("studio.plan"), t("studio.explain")] };
		case "slider": return { kind, label, key, min: 0, max: 100, initial: 50 };
		case "outlet": return { kind, label, entries: [] };
		case "timer": return { kind, label, key, minutes: 25 };
		case "component": return { kind, label: t("studio.jsReader"), key, inputs: ["words"], script: readingTime };
		default: return { kind, label, key };
	}
}
