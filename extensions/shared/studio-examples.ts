import { isRecord, slots } from "./studio-design.ts";

/** Rechecked when replaying a session. A suggestion carries plain copy or
 * a reference to a shipped example, never a package, URL or action. */
export function creationSuggestion(input: unknown) {
	if (!isRecord(input) || Object.keys(input).length !== 2) return;
	if (Object.hasOwn(input, "example") && Object.hasOwn(input, "version")) {
		const { example, version } = input;
		if (typeof example === "string" && typeof version === "string" &&
			bundledPlugins(() => "").some(p => p.id === example && p.version === version)) return { example, version };
	} else if (Object.hasOwn(input, "idea") && Object.hasOwn(input, "slot")) {
		const { idea, slot } = input;
		if (typeof idea === "string" && idea.length <= 320 && idea.trim() &&
			!/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(idea) && typeof slot === "string" &&
			slots.some(name => name === slot)) return { idea: idea.trim(), slot };
	}
}

/** Ordinary, editable component source shared by the gallery and the model's
 * component_help reference. No library or runtime access is required. */
export const dashboard = String.raw`const words = data.words ?? 0;
const minutes = Math.ceil(words / 180);
return h("stack", null,
  h("heading", null, data.model ?? "—"),
  h("row", null, h("stat", {label: "min"}, minutes),
    h("stat", {label: locale === "fr" ? "Jetons" : "Tokens"}, data.tokens ?? 0)),
  h("button", {action: "native", target: "model"}, data.model ?? "…"));`;

// The same published fields drive a preview, a pair of local snippets
// and the compact composer. The private notes are deliberately omitted.
function writingDesk(tr: (key: string) => string) {
	const fields = ["topic", "audience", "format"];
	const links = () => fields.map(key => ({ key, from: "desk-brief", field: key }));
	const summary = [
		tr("studio.deskTopic") + " · {{local.topic}}",
		tr("studio.deskContext") + " · {{local.audience}}",
		tr("studio.deskFormat") + " · {{local.format}}",
	].join("\n");
	const outline = tr("studio.deskPlan") + "\n" + summary;
	const draft = tr("studio.deskDraft") + "\n" + summary;
	const buttons = (shortcuts: boolean) => [
		{ kind: "button", action: "insert", label: tr("studio.deskPlanButton"), text: outline,
			...(shortcuts ? { shortcut: "plan" } : {}) },
		{ kind: "button", action: "insert", label: tr("studio.deskDraftButton"), text: draft,
			...(shortcuts ? { shortcut: tr("studio.deskDraftShortcut") } : {}) },
	];
	const base = ["create", "model", "send", "abort"];
	return {
		id: "sepia-desk", name: tr("studio.deskName"), description: tr("studio.deskIntro"),
		composer: {
			rows: [["@desk-tools"], ["editor"], base],
			variants: [
				{ when: "running", rows: [["editor"], ["create", "queue", "abort"]] },
				{ when: "narrow", rows: [["editor"], base] },
			],
		},
		widgets: [
			{ id: "desk-view", slot: "view", title: tr("studio.deskName"), icon: "write", body: { kind: "stack", children: [
				{ kind: "check", key: "show-progress", label: tr("studio.deskShowWords"), initial: true, preference: "panel" },
				{ kind: "progress", label: tr("studio.deskLength"), value: "{{words}}", max: 400, when: { key: "show-progress", equals: true } },
				{ kind: "split", key: "layout", label: tr("studio.deskName"), initial: 46, children: [
					{ kind: "outlet", label: tr("studio.deskBrief"), entries: [{ widget: "desk-brief" }] },
					{ kind: "outlet", label: tr("studio.deskReview"), entries: [{ widget: "desk-preview" }] },
				] },
				{ kind: "outlet", label: tr("studio.deskMore"), port: "extras", entries: [] },
			] } },
			{ id: "desk-brief", title: tr("studio.deskBrief"), slot: "workshop", scope: "thread", publish: fields,
				body: { kind: "stack", children: [
					{ kind: "field", key: "topic", label: tr("studio.deskTopic") },
					{ kind: "field", key: "audience", label: tr("studio.deskReader") },
					{ kind: "choice", key: "format", label: tr("studio.deskFormat"),
						items: [tr("studio.deskArticle"), tr("studio.deskMemo"), tr("studio.deskMail")] },
					{ kind: "note", key: "notes", label: tr("studio.deskNotes") },
				] } },
			{ id: "desk-preview", title: tr("studio.deskReview"), slot: "workshop", scope: "thread", links: links(),
				body: { kind: "tabs", items: [tr("studio.deskRequest"), tr("studio.deskCheck")], children: [
					{ kind: "stack", children: [
						{ kind: "text", text: summary, look: { surface: "tinted", corners: "soft" } },
						{ kind: "row", children: buttons(true) },
						{ kind: "text", text: tr("studio.deskNotice"), look: { size: "small" } },
					] },
					{ kind: "checklist", key: "review", label: tr("studio.deskCheckList"),
						items: [tr("studio.deskFacts"), tr("studio.deskStart"), tr("studio.deskCut")] },
				] } },
			{ id: "desk-tools", slot: "actions", title: tr("studio.deskTools"), scope: "thread", chrome: "plain", links: links(),
				body: { kind: "row", children: [
					{ kind: "button", action: "view", target: "desk-view", label: tr("studio.deskOpen"), look: { icon: "write" } },
					...buttons(false),
				] } },
		],
	};
}

/** Localized, editable defaults. The GUI and compose_ui build the very
 * same examples without opening an installed plugin or personal catalog. */
export function bundledPlugins(tr: (key: string) => string) {
	const basis = { format: "sepia.plugin/1", version: "1.0.0" };
	return [
		{ ...basis, id: "sepia-focus", version: "1.1.0", name: tr("studio.focusTitle"), description: tr("studio.focusIntro"), widgets: [
			{ id: "focus-timer", title: tr("studio.focusTitle"), slot: "floating", frame: { x: 95, y: 6, width: 324, height: 416 },
				body: { kind: "stack", children: [
					{ kind: "timer", key: "session", label: tr("studio.focusTime"), minutes: 25, rest: 5, rounds: 4 },
					{ kind: "check", key: "show-words", label: tr("studio.focusWords"), initial: true, preference: "panel" },
					{ kind: "text", text: tr("studio.focusWords") + " {{words}}", when: { key: "show-words", equals: true } },
					{ kind: "outlet", port: "notes", label: tr("studio.focusNotePort"), entries: [] },
					{ kind: "button", label: tr("studio.focusLog"), action: "insert", text: tr("studio.focusText") },
				] } },
		] },
		{ ...basis, id: "sepia-brief", name: tr("studio.briefTitle"), description: tr("studio.briefIntro"),
			composer: { rows: [["@brief-form"], ["model", "level", "create", "abort"]] }, widgets: [
				{ id: "brief-form", title: tr("studio.briefTitle"), slot: "composer", scope: "thread", body: { kind: "stack", children: [
					{ kind: "field", label: tr("studio.briefSubject"), key: "subject" },
					{ kind: "row", children: [
						{ kind: "button", label: tr("studio.briefShort"), action: "insert", text: tr("studio.briefShort") + " · {{local.subject}}" },
						{ kind: "button", label: tr("studio.briefDetailed"), action: "insert", text: tr("studio.briefDetailed") + " · {{local.subject}}" },
					] },
				] } },
			] },
		{ ...basis, id: "sepia-cockpit", name: tr("studio.cockpitTitle"), description: tr("studio.cockpitIntro"), widgets: [
			{ id: "cockpit-stats", title: tr("studio.cockpitTitle"), slot: "workshop", body: {
				kind: "component", key: "stats", label: tr("studio.cockpitTitle"), inputs: ["words", "tokens", "model"], actions: ["model"],
				script: dashboard,
			} },
		] },
		{ ...basis, id: "sepia-intent", name: tr("studio.intentTitle"), description: tr("studio.intentIntro"), widgets: [
			{ id: "intent-field", title: tr("studio.intentTitle"), slot: "workshop", scope: "thread",
				mount: { plugin: "sepia-focus", port: "notes" },
				body: { kind: "field", key: "intent", label: tr("studio.intentField") } },
		] },
		{ ...basis, ...writingDesk(tr) },
	];
}

export const readingTime = String.raw`const fr = locale === "fr";
const words = data.words ?? 0;
if (event === "rate") state.rate = value;
if (event === "silent") state.silent = value;
const speed = state.silent ? 250 : state.rate ?? 160;
const seconds = Math.ceil(60 * words / speed);
const time = Math.floor(seconds / 60) + " min " + seconds % 60 + " s";

return h("row", null,
  h("stat", { label: fr ? "Durée" : "Duration", look: { icon: "clock", surface: "tinted" } }, time),
  !state.silent && h("slider", { key: "rate", label: fr ? "Mots/min" : "Words/min",
    min: 80, max: 320, initial: speed }),
  state.silent && h("badge", null, speed, fr ? " mots/min" : " words/min"),
  h("check", { key: "silent", label: fr ? "Lecture silencieuse" : "Silent reading", initial: !!state.silent })
);`;

export const topicWheel = String.raw`const fr = locale === "fr";
const topics = (local.topics ?? "").split(/[,\n]/)
  .map(s => s.trim().slice(0, 100)).filter(Boolean);
if (!topics.length) return h("text", null,
  fr ? "Écris un ou plusieurs sujets." : "Enter one or more topics.");

const step = event === "next" ? 1 : event === "back" ? -1 : 0;
const i = ((state.i ?? 0) + topics.length + step) % topics.length;
if (event) state.i = i;
const prompt = (fr ? "Explique-moi " : "Explain ") + topics[i] +
  (fr ? " en partant d’un exemple." : " with an example.");

return h("stack", null,
  h("progress", { label: fr ? "Sujet" : "Topic", value: i + 1, max: topics.length }),
  h("heading", { look: { size: "large", font: "serif", icon: "message" } }, topics[i]),
  h("row", null,
    h("button", { event: "back" }, fr ? "Précédent" : "Previous"),
    h("button", { event: "next" }, fr ? "Suivant" : "Next"),
    h("button", { insert: prompt, look: { emphasis: "primary" } }, fr ? "Expliquer" : "Explain")
  )
);`;

export const rehearsal = String.raw`const fr = locale === "fr";
if (event === "minutes") state.minutes = value;
if (event === "speed") state.speed = value;
if (event === "reset") { delete state.speed; delete state.minutes; }
const words = data.words ?? 0;
const minutes = state.minutes ?? 3, speed = state.speed ?? 140;
const total = minutes * speed;
const remaining = total - words, extra = remaining < 0;
const seconds = Math.ceil(60 * words / speed);
const time = Math.floor(seconds / 60) + " min " + seconds % 60 + " s";
const used = Math.round(100 * words / total);
const length = fr ? "Durée cible (min)" : "Target (min)";
const pace = fr ? "Mots par minute" : "Words per minute";
const title = fr ? "Temps de parole" : "Speaking time";
const limit = extra ? (fr ? "Mots en trop" : "Words over") : (fr ? "Mots disponibles" : "Words left");
const ask = fr ? "Adapte ce texte à l’oral en " + total + " mots maximum." :
  "Adapt this text for speaking in at most " + total + " words.";
const marks = Array.from({ length: 32 }, (_, i) => {
  const x = 6 + 12.25 * i, major = i % 4 === 0;
  const full = i < Math.round(32 * words / total);
  return { shape: "line", points: [x, major ? 7 : 12, x, major ? 29 : 24],
    ink: full ? (extra ? "#ffac80" : "#bdebc6") : "#5c8386", weight: 5 };
});

return h("stack", null,
  h("stack", { look: { surface: "quiet", corners: "round" },
    colors: { paper: "#12383d", accent: "#bdebc6" } },
    h("row", { look: { align: "spread" } },
      h("heading", { look: { font: "serif", size: "large", icon: "clock" } }, title),
      h("badge", { look: { font: "mono" } }, words, " / ", total, fr ? " mots" : " words")),
    h("drawing", { height: 36, label: title + " · " + used + "%", marks })),
  h("grid", { columns: 2 },
    h("stat", { label: fr ? "Durée estimée" : "Estimated time",
      look: { surface: "tinted", size: "display" } }, time),
    h("stat", { label: limit, look: { surface: "card", size: "display" },
      colors: extra ? { paper: "#fff1df", accent: "#a13019" } : undefined }, Math.abs(remaining))),
  h("grid", { columns: 2, look: { surface: "quiet", spacing: "airy" } },
    h("slider", { key: "minutes", label: length, min: 1, max: 30, initial: minutes }),
    h("slider", { key: "speed", label: pace, min: 80, max: 240, initial: speed })),
  h("row", null,
    words > 0 && h("button", { insert: ask, position: "prepend",
      look: { icon: "write", emphasis: "primary" } }, fr ? "Adapter à l’oral" : "Adapt for speaking"),
    h("button", { event: "reset" }, fr ? "Réinitialiser" : "Reset"))
);`;

export const listTransform = String.raw`const fr = locale === "fr";
if (selection !== null) {
  return selection.split("\n").map(line => {
    const text = line.trim();
    if (!text) return line;
    const item = text.replace(/^(?:[-*+] |\d+[.)] )(?:\[[xX ]\] )?/, "");
    return (event === "todo" ? "- [ ] " : "• ") + item;
  }).join("\n");
}
return h("row", null,
  h("button", { transform: "todo" }, fr ? "Cases à cocher" : "Checklist"),
  h("button", { transform: "bullets" }, fr ? "Puces" : "Bullets")
);`;
