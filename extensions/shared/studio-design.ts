/**
 * The data language shared by the GUI, the model tool and the operator's store.
 * No document selectors, URLs or generic actions. Component source is data
 * for a separate, opt-in interpreter, never page code. Changes are
 * validated as a complete design, including references between controls.
 */
export const STUDIO_CHANNEL = "sepia-compose-ui-v1";
export const MAX_DESIGN = 48 * 1024;
export const PLUGIN_TEST_MS = 90_000;
export const slots = ["sidebar", "header", "welcome", "chat", "footer", "composer", "actions", "workshop", "view", "page", "floating"] as const;
export const widgetSettings = ["appearance", "language", "studio", "harness", "shortcuts"] as const;
export const panels = ["background", "todo", "changes", "context", "budget"] as const;
export const paletteKeys = ["accent", "paper", "darkAccent", "darkPaper"] as const;
export type Palette = Partial<Record<typeof paletteKeys[number], string>>;
export const colorRegions = ["composer", "conversation", "sessions", "workshop", "header"] as const;
type RegionColors = Partial<Record<typeof colorRegions[number], Palette>>;
export const layoutChoices = {
	sessions: ["left", "right"], sidebar: ["open", "rail"], workshop: ["open", "rail", "hidden"],
	font: ["system", "serif", "mono", "rounded"], codeFont: ["system", "serif", "mono", "rounded"], density: ["compact", "normal", "airy"],
	messages: ["plain", "bubbles", "cards"], align: ["left", "split"], composer: ["bottom", "top"],
	hints: ["show", "hide"], enter: ["send", "newline"], tools: ["default", "folded", "expanded"],
} as const;
export const layoutRanges = {
	sessionWidth: [220, 380], workshopWidth: [240, 420], chatWidth: [480, 1600], fontSize: [13, 23],
	radius: [0, 24], composerHeight: [44, 220], composerFont: [13, 24], codeSize: [12, 24],
} as const;
export const contextFlags = ["narrow", "running", "empty"] as const;
export const bindings = ["title", "folder", "model", "level", "mode", "status", "tasks", "done", "progress", "files",
	"added", "removed", "context", "tokens", "capacity", "cost", "compactions", "agents", "commands", "questions",
	"words", "characters", "attachments", "date", "time", "elapsed", ...contextFlags] as const;
export const shapes = ["rect", "circle", "line", "polygon", "arc"] as const;
export type Mark = { shape: typeof shapes[number]; ink: string; points: (number | string)[]; weight?: number };
export const insertions = ["append", "prepend", "caret", "wrap"] as const;
export const comparisons = ["equals", "differs", "atLeast", "below"] as const;
export const operations = ["sum", "subtract", "multiply", "divide", "percent", "average", "minimum", "maximum", "round", "length", "checked", "total"] as const;
export type Calculation = { key: string; op: typeof operations[number]; args: (number | string)[] };
export const preferenceKinds = ["choice", "slider", "check"] as const;
export const containers = ["stack", "row", "grid", "tabs", "fold"] as const;
export const kinds = [...containers, "split", "outlet", "heading", "text", "badge", "code", "divider", "stat",
	"progress", "table", "list", "chart", "drawing", "button", "check", "field", "note", "choice", "counter", "slider", "timer", "checklist", "component"] as const;
export type Layout = Record<string, string | number | string[] | RegionColors>;
type Condition = { key: string } & Partial<Record<typeof comparisons[number], string | number | boolean>>;
export type Block = {
	entries?: { widget: string; when?: Condition }[]; first?: boolean; port?: string;
	preference?: "panel" | "both";
	scenario?: { event: string; value?: string | number | boolean; expect?: string }[];
	look?: BlockLook; colors?: Palette;
	kind: typeof kinds[number]; label?: string; text?: string; key?: string; initial?: string | number | boolean;
	value?: string | number; min?: number; max?: number; children?: Block[]; columns?: number; columnsText?: string[];
	rows?: string[][]; items?: string[]; source?: string; action?: string; target?: string; minutes?: number; rest?: number; rounds?: number;
	height?: number; marks?: Mark[]; script?: string; inputs?: string[]; actions?: string[];
	position?: typeof insertions[number]; suffix?: string; shortcut?: string;
	tone?: string; when?: Condition;
};
// Even phases are work intervals. The last interval has no trailing break.
export function timerSeconds(block: Block, phase = 0) {
	return (phase % 2 ? block.rest! : block.minutes!) * 60;
}
export function initialTimer(block: Block, phase = 0) {
	const seconds = timerSeconds(block, phase);
	return block.rounds ? { phase, seconds, until: 0 } : { seconds, until: 0 };
}
export const widgetIcons = ["read", "write", "compose", "folder", "web", "tasks", "agents", "message", "plug",
	"script", "report", "bell", "image", "gauge", "clock"] as const;
export const lookChoices = {
	surface: ["card", "quiet", "tinted", "outline"], align: ["left", "center", "right", "spread"],
	size: ["small", "body", "large", "display"], font: layoutChoices.font, spacing: layoutChoices.density,
	corners: ["square", "soft", "round"], width: ["grow", "full"], icon: widgetIcons, emphasis: ["primary", "quiet"],
} as const;
export type BlockLook = Partial<{ [K in keyof typeof lookChoices]: typeof lookChoices[K][number] }>;
export const acceptsLook = (kind: unknown, key: string) => {
	if (key === "icon") return ["heading", "text", "badge", "stat", "button"].includes(String(kind));
	if (key === "emphasis") return kind === "button";
	return true;
};
export type InputLink = { key: string; from: string; field: string; adjust?: true };
export type Widget = {
	publish?: string[]; adjustable?: string[]; links?: InputLink[]; mount?: { plugin: string; port: string };
	icon?: typeof widgetIcons[number]; pinned?: boolean; scope?: "shared" | "thread";
	computed?: Calculation[]; colors?: Palette; frame?: Frame;
	id: string; slot: typeof slots[number]; title: string; body: Block; order?: number;
	enabled?: boolean; collapsed?: boolean; chrome?: "card" | "quiet" | "plain" | "accent";
};
export const nativeActions = ["model", "level", "profile", "workspaces", "details", "workshop", "latest", "question"] as const;
export const composerParts = ["editor", "hints", "create", "queue", "send", "abort", "model", "level", "usage", "context", "attachments", "profile", "classifier"] as const;
export const composerContexts = ["narrow", "attachments", "questions", "running", "empty"] as const;
export type ComposerDeck = { rows: string[][]; variants?: { when: typeof composerContexts[number]; rows: string[][] }[] };
export function deckKeys(recipe?: ComposerDeck) {
	return recipe ? [...new Set([recipe, ...(recipe.variants ?? [])].flatMap(part => part.rows.flat()))] : [];
}
export type Frame = { x: number; y: number; width: number; height: number };
export type PluginInfo = {
	id: string; name: string; version: string; description: string;
	widgets: string[]; composer?: ComposerDeck;
};
export type PluginBundle = Omit<PluginInfo, "widgets"> & { format: "sepia.plugin/1"; widgets: Widget[] };
export interface Design { layout: Layout; widgets: Widget[]; composer?: ComposerDeck; plugins?: PluginInfo[] }
export const blankDesign = (): Design => ({ layout: {}, widgets: [] });
export const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const oneOf = (x: unknown, values: readonly string[]) => typeof x === "string" && values.includes(x);
const int = (x: unknown, low: number, high: number) => typeof x === "number" && Number.isSafeInteger(x) && x >= low && x <= high;
const name = (x: unknown): x is string => typeof x === "string" && /^[a-z][a-z0-9_-]{0,39}$/.test(x) && !(x in Object.prototype);
const string = (x: unknown, max = 256): x is string => typeof x === "string" && x.length <= max
	&& !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(x);
const label = (x: unknown, max = 100): x is string => string(x, max) && !!x.trim() && !/[\n\t]/.test(x);
function check(ok: unknown, where: string): asserts ok {
	if (!ok) {
		const field = where.split(" ")[0];
		throw Object.assign(new Error("Invalid compose_ui field: " + where), { field });
	}
}
function only(obj: Record<string, unknown>, fields: string[], path: string) {
	check(Object.keys(obj).every(k => fields.includes(k)), path + " (allowed: " + fields.join(", ") + ")");
}
function strings(x: unknown, max: number, length = 200): x is string[] {
	return Array.isArray(x) && x.length > 0 && x.length <= max && x.every(item => label(item, length));
}
function color(value: unknown) {
	return typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
}
function palette(x: unknown, path: string) {
	check(isRecord(x) && Object.keys(x).length, path);
	for (const [k, value] of Object.entries(x)) check(oneOf(k, paletteKeys) && color(value), path);
}
/** Merge a partial palette without replacing the other scheme or accent. */
function patchPalette(before: unknown, changes: unknown, path: string) {
	if (changes === null) return;
	check(isRecord(changes), path);
	const next: Record<string, unknown> = isRecord(before) ? { ...before } : {};
	for (const [key, value] of Object.entries(changes)) {
		check(oneOf(key, paletteKeys), path + " key");
		if (value === null) delete next[key]; else next[key] = value;
	}
	if (Object.keys(next).length) return next;
}

function patchRegions(layout: Record<string, unknown>, changes: unknown) {
	check(isRecord(changes), "layout.regions");
	const next: Record<string, unknown> = isRecord(layout.regions) ? { ...layout.regions } : {};
	for (const [region, colors] of Object.entries(changes)) {
		check(oneOf(region, colorRegions), "layout.regions");
		const updated = patchPalette(next[region], colors, "layout.regions." + region);
		if (updated) next[region] = updated; else delete next[region];
	}
	if (Object.keys(next).length) layout.regions = next; else delete layout.regions;
}

function layoutOf(layout: unknown): Layout {
	check(isRecord(layout), "layout");
	for (const [k, x] of Object.entries(layout)) {
		let ok = false;
		if (Object.hasOwn(layoutChoices, k)) ok = oneOf(x, layoutChoices[k as keyof typeof layoutChoices]);
		else if (Object.hasOwn(layoutRanges, k)) {
			const [low, high] = layoutRanges[k as keyof typeof layoutRanges];
			ok = int(x, low, high);
		} else if (oneOf(k, paletteKeys)) ok = color(x);
		else if (k === "regions") {
			check(isRecord(x) && Object.keys(x).length, "layout.regions");
			for (const [region, choices] of Object.entries(x)) {
				check(oneOf(region, colorRegions), "layout.regions");
				palette(choices, "layout.regions." + region);
			}
			ok = true;
		} else if (k === "placeholder") ok = label(x, 160);
		else if (k === "panels") ok = Array.isArray(x) && x.length <= panels.length && new Set(x).size === x.length && x.every(p => oneOf(p, panels));
		check(ok, "layout." + (name(k) || oneOf(k, paletteKeys) || Object.hasOwn(layoutRanges, k) ? k : "?"));
	}
	return layout as Layout;
}

type Context = {
	actions?: readonly string[]; output: boolean; selection?: boolean; components: number; drawings: number; clears: Set<string>; steps: Set<string>; toggles: Set<string>; left: number; views: Set<string>; keys: Map<string, Block>; references: Set<string> };
const binding = /^\{\{(local\.)?([a-z][a-z0-9_-]{0,39})\}\}$/;
function drawing(x: Record<string, unknown>, ctx: Context, path: string) {
	check(++ctx.drawings <= 6 && int(x.height, 32, 240), path + ".height / drawing limit");
	check(Array.isArray(x.marks) && x.marks.length > 0 && x.marks.length <= 36, path + ".marks");
	for (const [index, item] of x.marks.entries()) {
		const at = path + ".marks[" + index + "]";
		check(isRecord(item) && oneOf(item.shape, shapes), at + ".shape");
		const stroke = item.shape === "line" || item.shape === "arc";
		only(item, stroke ? ["shape", "ink", "points", "weight"] : ["shape", "ink", "points"], at);
		check(typeof item.ink === "string" && /^#[\da-f]{6}$/i.test(item.ink), at + ".ink");
		check(!("weight" in item) || int(item.weight, 1, 24), at + ".weight");
		const points = item.points;
		const size = item.shape === "rect" ? 4 : item.shape === "circle" ? 3 : item.shape === "arc" ? 5 : undefined;
		check(Array.isArray(points) && (size ? points.length === size :
			points.length % 2 === 0 && points.length >= (stroke ? 4 : 6) && points.length <= 64), at + ".points");
		for (const coordinate of points) {
			const ref = typeof coordinate === "string" && binding.exec(coordinate);
			if (ctx.output) check(!ref, at + ".points (literal coordinates)");
			if (ref && ref[1]) ctx.references.add(ref[2]);
			else check(ref ? oneOf(ref[2], bindings) : typeof coordinate === "number" && Number.isFinite(coordinate) && Math.abs(coordinate) <= 800, at + ".points (coordinate or binding)");
		}
	}
}

function condition(w: unknown, ctx: Context, path: string) {
	check(isRecord(w) && Object.keys(w).length === 2 && typeof w.key === "string", path + ".when");
	const comparison = comparisons.find(key => Object.hasOwn(w, key));
	check(comparison, path + ".when (choose exactly one comparison)");
	const expected = w[comparison];
	const number = typeof expected === "number" && Number.isFinite(expected) && Math.abs(expected) <= 1e12;
	check(number || (comparison === "equals" || comparison === "differs") &&
		(string(expected) || typeof expected === "boolean"), path + ".when." + comparison);
	const ref = binding.exec(w.key);
	if (ref && !ref[1]) {
		check(oneOf(ref[2], bindings), path + ".when.key");
		if (oneOf(ref[2], contextFlags)) check(typeof expected === "boolean", path + ".when (choose a Boolean)");
	} else {
		const key = ref?.[2] ?? w.key;
		check(name(key), path + ".when.key");
		ctx.references.add(key);
	}
}
function block(x: unknown, ctx: Context, path: string, depth = 1): void {
	check(isRecord(x) && oneOf(x.kind, kinds) && depth <= 6 && --ctx.left >= 0, path + ".kind / depth / node limit");
	if (ctx.output) {
		check(!("source" in x) && !("when" in x) && oneOf(x.kind, [...containers, "heading", "text", "badge", "code", "divider",
			"stat", "progress", "table", "list", "chart", "drawing", "button", "check", "choice", "slider", "counter"]),
			path + ".kind (display block or component control)");
	}
	const allowed = ["kind", "tone", "when", "colors", "look"];
	if ("preference" in x) {
		check(!ctx.output && oneOf(x.kind, preferenceKinds) && oneOf(x.preference, ["panel", "both"]), path + ".preference (panel or both on choice, check or slider)");
		allowed.push("preference");
	}
	if ("colors" in x) palette(x.colors, path + ".colors");
	if ("look" in x) {
		check(isRecord(x.look) && Object.keys(x.look).length, path + ".look");
		for (const [key, value] of Object.entries(x.look)) {
			check(Object.hasOwn(lookChoices, key) && acceptsLook(x.kind, key) && oneOf(value, lookChoices[key as keyof BlockLook]), path + ".look");
			if (value === "spread") check(x.kind === "row", path + ".look.align (spread needs a row)");
		}
	}
	if ("tone" in x) check(oneOf(x.tone, ["normal", "muted", "accent", "strong"]), path + ".tone");
	if ("when" in x) condition(x.when, ctx, path);
	const needsLabel = () => { allowed.push("label"); check(label(x.label), path + ".label"); };
	const needsText = (limit = 2000) => { allowed.push("text"); check(string(x.text, limit) && x.text.trim(), path + ".text"); };
	const control = () => {
		needsLabel();
		allowed.push("key");
		check(name(x.key) && !ctx.keys.has(x.key), path + ".key (unique within this widget)");
		ctx.keys.set(x.key, x as Block);
	};
	switch (x.kind) {
		case "outlet": {
			needsLabel();
			allowed.push("entries", "first", "port");
			if ("port" in x) check(name(x.port), path + ".port (named extension slot)");
			check(!("first" in x) || typeof x.first === "boolean", path + ".first");
			check(Array.isArray(x.entries) && x.entries.length <= 12, path + ".entries (max 12)");
			for (const [i, entry] of x.entries.entries()) {
				const at = path + ".entries[" + i + "]";
				check(isRecord(entry) && name(entry.widget), at + ".widget");
				only(entry, ["widget", "when"], at);
				if ("when" in entry) condition(entry.when, ctx, at);
			}
			break;
		}
		case "stack": case "grid": case "row": case "tabs": case "fold": case "split": {
			allowed.push("children");
			check(Array.isArray(x.children) && x.children.length > 0 && x.children.length <= 24, path + ".children");
			if (x.kind === "split") {
				control();
				allowed.push("initial");
				check(x.children.length === 2, path + ".children (split needs exactly two panes)");
				check(!("initial" in x) || int(x.initial, 20, 80), path + ".initial (first pane, 20..80 percent)");
			}
			if (x.kind === "grid") {
				allowed.push("columns");
				check(int(x.columns, 1, 4), path + ".columns");
			}
			if (x.kind === "tabs") {
				allowed.push("items");
				check(strings(x.items, 8, 50) && x.items.length === x.children.length, path + ".items (one tab per child)");
			}
			if (x.kind === "fold") needsLabel();
			x.children.forEach((v, i) => block(v, ctx, path + ".children[" + i + "]", depth + 1));
			break;
		}
		case "heading": case "text": case "badge": case "code": needsText(); break;
		case "divider": break;
		case "stat": needsLabel(); needsText(200); break;
		case "progress":
			needsLabel();
			allowed.push("value", "max");
			check((int(x.value, 0, 1_000_000) || string(x.value, 80)) && (!("max" in x) || int(x.max, 1, 1_000_000)), path + ".value / max");
			break;
		case "table":
			allowed.push("columnsText", "rows");
			check(strings(x.columnsText, 8, 64), path + ".columnsText");
			const width = x.columnsText.length;
			check(Array.isArray(x.rows) && x.rows.length > 0 && x.rows.length <= 40 && x.rows.every(row => Array.isArray(row) && row.length === width && row.every(cell => string(cell, 200))), path + ".rows");
			break;
		case "list":
			if ("source" in x) {
				allowed.push("source");
				check(oneOf(x.source, ["tasks", "agents", "commands"]), path + ".source");
			} else {
				allowed.push("items");
				check(strings(x.items, 50, 400), path + ".items");
			}
			break;
		case "drawing":
			needsLabel();
			allowed.push("height", "marks");
			drawing(x, ctx, path);
			break;
		case "chart":
			allowed.push("items", "rows");
			check(strings(x.items, 20, 50), path + ".items");
			check(Array.isArray(x.rows) && x.rows.length === x.items.length && x.rows.every(row => Array.isArray(row) && row.length === 1 && string(row[0], 80)), path + ".rows (one numeric text per row)");
			break;
		case "component":
			control();
			allowed.push("script", "inputs", "actions", "scenario");
			if ("scenario" in x) {
				check(Array.isArray(x.scenario) && x.scenario.length > 0 && x.scenario.length <= 4, path + ".scenario (1..4 steps)");
				for (const [i, step] of x.scenario.entries()) {
					const at = path + ".scenario[" + i + "]";
					check(isRecord(step) && name(step.event), at + ".event");
					only(step, ["event", "value", "expect"], at);
					if ("value" in step) check(typeof step.value === "boolean" || int(step.value, -99999, 99999) || label(step.value, 120), at + ".value");
					if ("expect" in step) check(string(step.expect, 160) && !!step.expect.trim(), at + ".expect");
				}
			}
			if ("actions" in x) check(Array.isArray(x.actions) && x.actions.length <= nativeActions.length &&
				new Set(x.actions).size === x.actions.length && x.actions.every(item => oneOf(item, nativeActions)), path + ".actions");
			check(++ctx.components <= 6, path + " (max 6 components)");
			check(string(x.script, 12000) && !!x.script.trim() && !/[\p{Cf}\u2028\u2029]/u.test(x.script), path + ".script");
			if ("inputs" in x) {
				check(Array.isArray(x.inputs) && x.inputs.length <= 12 && new Set(x.inputs).size === x.inputs.length, path + ".inputs");
				for (const item of x.inputs) {
					if (typeof item === "string" && item.startsWith("local.") && name(item.slice(6))) ctx.references.add(item.slice(6));
					else check(item === "selection" || oneOf(item, bindings), path + ".inputs (binding name, selection or local.key)");
				}
			}
			break;
		case "button":
			needsLabel();
			allowed.push("action");
			if (ctx.output && (x.action === "event" || ctx.selection && x.action === "transform")) {
				allowed.push("target");
				check(name(x.target), path + ".target (event)");
				break;
			}
			if (x.action === "native") {
				allowed.push("target");
				check(oneOf(x.target, nativeActions) && (!ctx.output || ctx.actions?.includes(x.target as string)), path + ".target (permitted Sepia action)");
				break;
			}
			if (ctx.output) check(x.action === "insert", path + ".action (event or insert)");
			check(oneOf(x.action, ["insert", "focus", "panel", "view", "studio", "settings", "toggle", "clear", "step"]), path + ".action");
			if (x.action === "insert") {
				needsText(4000);
				allowed.push("position");
				if (!ctx.output && "shortcut" in x) {
					allowed.push("shortcut");
					check(typeof x.shortcut === "string" && /^[a-z][a-z0-9_-]{0,23}$/.test(x.shortcut), path + ".shortcut (1..24 lowercase letters, digits, _ or -, letter first)");
				}
				check(!("position" in x) || oneOf(x.position, insertions), path + ".position");
				if (x.position === "wrap") {
					allowed.push("suffix");
					check(string(x.suffix, 1000) && x.suffix.length, path + ".suffix");
				}
				check(!/^\s*\//.test(x.text as string), path + ".text (cannot insert commands)");
			} else if (x.action === "settings") {
				allowed.push("target");
				check(oneOf(x.target, widgetSettings), path + ".target (settings tab)");
			} else if (x.action === "panel" || x.action === "view" || x.action === "toggle" || x.action === "clear" || x.action === "step") {
				allowed.push("target");
				check(name(x.target), path + ".target");
				if (x.action === "panel") check(oneOf(x.target, panels), path + ".target (panel)");
				else if (x.action === "view") check(ctx.views.has(x.target), path + ".target (view)");
				else if (x.action === "step") {
					allowed.push("value");
					check(int(x.value, -99999, 99999) && x.value !== 0, path + ".value (non-zero counter step)");
					ctx.steps.add(x.target);
				} else if (x.action === "toggle") ctx.toggles.add(x.target);
				else ctx.clears.add(x.target);
			}
			break;
		case "check": case "field": case "note": case "choice": case "counter": case "checklist":
			control();
			if (x.kind === "choice" || x.kind === "checklist") {
				allowed.push("items");
				check((x.kind === "checklist" && x.items === undefined) || strings(x.items, 24, 120), path + ".items");
			}
			if ("initial" in x) {
				allowed.push("initial");
				check(x.kind === "check" ? typeof x.initial === "boolean" : x.kind === "counter" ? int(x.initial, -99999, 99999) :
					x.kind === "choice" ? oneOf(x.initial, x.items as string[]) : x.kind !== "checklist" && string(x.initial, 1000), path + ".initial");
			}
			break;
		case "slider":
			control();
			allowed.push("min", "max", "initial");
			check(int(x.min, -99999, 99999) && int(x.max, -99999, 99999) && Number(x.min) < Number(x.max), path + ".min / max");
			check(!("initial" in x) || int(x.initial, Number(x.min), Number(x.max)), path + ".initial");
			break;
		case "timer":
			control();
			allowed.push("minutes", "rest", "rounds");
			check(int(x.minutes, 1, 1440), path + ".minutes");
			if ("rest" in x || "rounds" in x) {
				check(int(x.rest, 1, 240), path + ".rest (1..240 minutes)");
				check(int(x.rounds, 2, 12), path + ".rounds (2..12 work intervals)");
			}
			break;
	}
	only(x, allowed, path);
	if (ctx.output) return; // Strings from a component are literal, never bindings.
	// A local reference is explicit. Unknown braces (sample code, a literal template)
	// stay text, never an expression or a lookup on an arbitrary object.
	for (const field of [x.text, x.value, x.suffix, ...(Array.isArray(x.items) ? x.items : []), ...(Array.isArray(x.rows) ? x.rows.flat() : [])]) {
		if (typeof field === "string") for (const match of field.matchAll(/\{\{local\.([a-z][a-z0-9_-]{0,39})\}\}/g)) ctx.references.add(match[1]);
	}
}

export type ComponentValue = { active: boolean; state: Record<string, unknown> };
/** A small, ordinary JSON object. Neither approvals nor component state belong
 * to a portable design, a proposal, the agent's outline or a sibling control. */
export function componentState(value: unknown): value is Record<string, unknown> {
	let left = 256;
	function visit(x: unknown, depth: number): boolean {
		if (--left < 0 || depth > 5) return false;
		if (x === null || typeof x === "boolean" || typeof x === "number" && Number.isFinite(x) || string(x, 2000)) return true;
		if (Array.isArray(x)) return x.length <= left && x.every(item => visit(item, depth + 1));
		return isRecord(x) && Object.keys(x).every(key => /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(key) &&
			!(key in Object.prototype) && visit(x[key], depth + 1));
	}
	return isRecord(value) && visit(value, 0) && new TextEncoder().encode(JSON.stringify(value)).length <= 4096;
}
/** Output has its own budget, and no authority over the outer widget. Event
 * buttons and discrete controls dispatch only to this component. Free text
 * requires an explicitly granted sibling field. Insert requires a user click. */
export function checkedComponentResult(json: unknown, selection = false, actions: readonly string[] = []) {
	check(typeof json === "string" && json.length <= 24576, "result");
	const value: unknown = JSON.parse(json);
	check(isRecord(value) && componentState(value.state), "result.state");
	only(value, ["view", "state"], "result");
	const context = blockContext(new Set(), true);
	context.selection = selection;
	context.actions = actions;
	block(value.view, context, "result.view");
	return { view: value.view as Block, state: value.state };
}

/** A selection transform returns just text, never a state update or UI tree. */
export function checkedReplacement(json: unknown) {
	check(typeof json === "string" && json.length <= 24576, "replacement");
	const value: unknown = JSON.parse(json);
	check(isRecord(value) && string(value.view, 8192) && !!value.view.trim(), "replacement.text");
	only(value, ["view"], "replacement");
	return value.view;
}

function blockContext(views: Set<string>, output = false): Context {
	return { drawings: 0, components: 0, output, clears: new Set(), steps: new Set(), toggles: new Set(),
		left: output ? 64 : 192, views, keys: new Map(), references: new Set() };
}

/** A recipe places real, unique controls, never selectors. A form without
 * the native editor cannot contain a submission control. The standard
 * composer and interrupt command are always recoverable outside the recipe. */
function deck(value: unknown, widgets: Widget[], own: Set<string>, at: string): asserts value is ComposerDeck {
	check(isRecord(value), at);
	only(value, ["rows", "variants"], at);
	deckRows(value, widgets, own, at);
	if ("variants" in value) {
		const contexts = new Set<string>();
		check(Array.isArray(value.variants) && value.variants.length <= composerContexts.length, at + ".variants");
		for (const [i, variant] of value.variants.entries()) {
			const path = at + ".variants[" + i + "]";
			check(isRecord(variant) && typeof variant.when === "string" && oneOf(variant.when, composerContexts) &&
				!contexts.has(variant.when), path + ".when (choose a unique context)");
			only(variant, ["when", "rows"], path);
			contexts.add(variant.when);
			deckRows(variant, widgets, own, path);
		}
	}
}
function deckRows(value: Record<string, unknown>, widgets: Widget[], own: Set<string>, at: string) {
	check(Array.isArray(value.rows) && value.rows.length && value.rows.length <= 8, at + ".rows");
	const seen = new Set<string>();
	for (const row of value.rows) {
		check(strings(row, 10, 41), at + ".rows (1..10 items)");
		for (const key of row) {
			check(!seen.has(key), at + ".rows (duplicate control)");
			seen.add(key);
			if (oneOf(key, composerParts)) continue;
			const w = key.startsWith("@") && widgets.find(item => item.id === key.slice(1));
			check(w && own.has(w.id) && (w.slot === "composer" || w.slot === "actions"), at + ".rows (native control or @composer widget)");
		}
	}
	if (!seen.has("editor")) {
		check([...seen].some(key => key.startsWith("@")) && !seen.has("send") && !seen.has("queue"), at + ".rows (forms need a widget and cannot send)");
	}
}

function checkPlugin(info: unknown, at: string): asserts info is PluginInfo {
	check(isRecord(info) && name(info.id), at + ".id");
	only(info, ["id", "name", "version", "description", "widgets", "composer"], at);
	check(label(info.name, 64) && label(info.description, 320), at + ".name / description");
	check(typeof info.version === "string" && /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(info.version), at + ".version (major.minor.patch)");
	check(Array.isArray(info.widgets) && info.widgets.length <= 24 && info.widgets.every(name) &&
		(info.widgets.length > 0 || info.composer !== undefined), at + ".widgets");
}

/** Settings are a projection of declared controls, never a second copy
 * of their values. Only the authenticated GUI can submit a settings form. */
export function widgetPreferences(widget: Widget) {
	const entries: Block[] = [];
	function visit(b: Block) {
		if (b.preference) entries.push(b);
		b.children?.forEach(visit);
	}
	visit(widget.body);
	return entries;
}

export function adjustableControl(control?: Block) {
	return !!control && !control.preference && oneOf(control.kind, ["check", "counter", "slider"]);
}

/** Only an explicit agreement on both ends admits a click on a linked
 * counter, slider or checkbox. Programs always receive read-only values. */
export function inputSources(widget: Widget, widgets: Widget[]) {
	const inputs = new Map<string, { source: Widget; control: Block; adjust?: true }>();
	function controls(source: Widget, b: Block, link?: InputLink) {
		if (b.key && b.kind !== "component" && (!link || link.field === b.key)) {
			const adjust = link?.adjust && source.adjustable?.includes(b.key) && adjustableControl(b);
			inputs.set(link?.key ?? b.key, { source, control: b, ...(adjust ? { adjust: true } : {}) });
		}
		b.children?.forEach(child => controls(source, child, link));
	}
	controls(widget, widget.body);
	for (const link of widget.links ?? []) {
		const source = widgets.find(w => w.id === link.from);
		if (source?.publish?.includes(link.field)) controls(source, source.body, link);
	}
	return inputs;
}

/** A local program grant follows the actual labelled field. Renaming a
 * source or pointing the same alias elsewhere requires a fresh decision. */
export function inputGrants(widget: Widget, widgets: Widget[], inputs?: string[]) {
	if (!inputs?.length) return;
	const sources = inputSources(widget, widgets);
	return inputs.map(input => {
		const field = input.startsWith("local.") && sources.get(input.slice(6));
		return field ? [input, field.source.id, field.control.key, field.control.kind, field.control.label,
			...(field.control.preference ? [field.control.preference] : [])] : input;
	});
}

/** Collect physical placements, including conditional and folded slots.
 * A widget has at most one parent, so only one copy can edit its fields. */
export function widgetParents(widgets: Widget[]) {
	const parents = new Map<string, { host: Widget; outlet: Block }>();
	for (const host of widgets) {
		const visit = (outlet: Block) => {
			for (const { widget } of outlet.entries ?? []) {
				check(!parents.has(widget), "outlet.entries (widget already placed)");
				parents.set(widget, { host, outlet });
			}
			outlet.children?.forEach(visit);
		};
		visit(host.body);
	}
	return parents;
}

/** Ports are named by the providing package. Publishing a place to render
 * is independent of publishing fields. Each side keeps its own grants. */
export function pluginPorts(design: Design) {
	const ports = new Map<string, { plugin: string; port: string; widget: Widget; outlet: Block }>();
	for (const plugin of design.plugins ?? []) {
		for (const widget of design.widgets) {
			if (!plugin.widgets.includes(widget.id)) continue;
			function collect(outlet: Block) {
				if (outlet.port) {
					const key = plugin.id + "." + outlet.port;
					check(!ports.has(key), "outlet.port (unique within the plugin)");
					ports.set(key, { widget, plugin: plugin.id, port: outlet.port, outlet });
				}
				outlet.children?.forEach(collect);
			}
			collect(widget.body);
		}
	}
	return ports;
}

/** Resolve only the placement, leaving both packages untouched. A missing
 * or paused provider leaves each contribution in its original top-level slot.
 * Existing entries come last so a first-match outlet can have a fallback. */
function resolvePorts(design: Design, available?: Set<string>) {
	const ports = pluginPorts(design);
	if (!ports.size) return design.widgets;
	const guests = new Map<Block, Widget[]>();
	for (const w of design.widgets) {
		if (!w.mount || available && !available.has(w.id)) continue;
		const host = ports.get(w.mount.plugin + "." + w.mount.port);
		if (!host || available && !available.has(host.widget.id)) continue;
		const children = guests.get(host.outlet) ?? [];
		children.push(w);
		check(children.length + host.outlet.entries!.length <= 12, "outlet.port (max 12 entries including contributions)");
		guests.set(host.outlet, children);
	}
	if (!guests.size) return design.widgets;
	function fill(b: Block): Block {
		const items = guests.get(b);
		if (items) {
			const entries = items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(w => ({ widget: w.id }));
			return { ...b, entries: [...entries, ...b.entries!] };
		}
		if (!b.children) return b;
		const children = b.children.map(fill);
		return children.every((v, i) => v === b.children![i]) ? b : { ...b, children };
	}
	return design.widgets.map(w => {
		const body = fill(w.body);
		return body === w.body ? w : { ...w, body };
	});
}

/** An extension owns its own widgets and navigation. Its data and activation
 * are local to the operator. They are never part of a portable manifest. */
function composition(data: Record<string, unknown>, design: Design) {
	const remaining = new Set(design.widgets.map(w => w.id));
	const owners = new Map<string, string>();
	if ("plugins" in data) {
		check(Array.isArray(data.plugins) && data.plugins.length <= 12, "plugins (max 12)");
		const ids = new Set<string>();
		for (const info of data.plugins) {
			checkPlugin(info, "plugin");
			check(!ids.has(info.id), "plugins.id (duplicate)");
			ids.add(info.id);
			for (const id of info.widgets) {
				check(remaining.delete(id), "plugins.widgets (missing or already owned)");
				owners.set(id, info.id);
			}
			if ("composer" in info) deck(info.composer, design.widgets, new Set(info.widgets), "plugin.composer");
		}
		if (data.plugins.length) design.plugins = data.plugins as PluginInfo[];
	}
	if ("composer" in data) {
		deck(data.composer, design.widgets, remaining, "composer");
		design.composer = data.composer;
	}
	const staticParents = widgetParents(design.widgets);
	const reserved = new Set([design, ...(design.plugins ?? [])].flatMap(owner => deckKeys(owner.composer)));
	for (const w of design.widgets) {
		if (!w.mount) continue;
		check(!staticParents.has(w.id) && w.slot !== "page" && w.slot !== "view" && !reserved.has("@" + w.id),
			"widgets.mount (choose a top-level widget outside the composer rows)");
		check(owners.get(w.id) !== w.mount.plugin, "widgets.mount (use outlet.entries for the same plugin)");
	}
	const parents = widgetParents(resolvePorts(design));
	for (const [id, { host }] of parents) {
		const child = design.widgets.find(w => w.id === id);
		check(child && (!staticParents.has(id) || owners.get(id) === owners.get(host.id)), "outlet.entries (choose a widget in the same package)");
		check(child.slot !== "page" && child.slot !== "view" && !reserved.has("@" + id),
			"outlet.entries (cannot move a navigation page or composer control)");
		let parent = parents.get(id);
		for (let depth = 1; parent; depth++) {
			check(depth < 4, "outlet.entries (cycle or more than four nested widgets)");
			parent = parents.get(parent.host.id);
		}
	}
	for (const w of design.widgets) {
		for (const link of w.links ?? []) {
			const source = design.widgets.find(item => item.id === link.from);
			check(source && source !== w && source.publish?.includes(link.field), "widgets.links (choose a published control on another widget)");
			check(!link.adjust || source.adjustable?.includes(link.field), "widgets.links (source must allow button adjustments)");
			check(owners.get(w.id) === owners.get(source.id), "widgets.links (different package)");
			check((w.scope ?? "shared") === (source.scope ?? "shared"), "widgets.links (different input scope)");
		}
		const sources = inputSources(w, design.widgets);
		for (const item of w.computed ?? []) {
			if (item.op === "checked" || item.op === "total") {
				const key = binding.exec(String(item.args[0]))![2];
				check(sources.get(key)?.control.kind === "checklist", "widgets.computed (checklist)");
			}
		}
		const visit = (b: Block) => {
			if (b.action === "view") check(owners.get(w.id) === owners.get(b.target!), "plugin.widgets (linked view belongs to another package)");
			if (b.action === "step" || b.action === "toggle") {
				const field = sources.get(b.target!);
				check(field && (field.source === w || field.adjust), "widgets.button (choose a local control or an adjustable link)");
				if (b.action === "step") check(oneOf(field.control.kind, ["counter", "slider"]), "widgets.button (step requires a counter or slider)");
				else check(field.control.kind === "check", "widgets.button (toggle requires a check)");
			}
			b.children?.forEach(visit);
		};
		visit(w.body);
	}
}

export function checkedDesign(data: unknown): Design {
	check(isRecord(data) && Array.isArray(data.widgets) && data.widgets.length <= 24, "design.widgets (max 24)");
	only(data, ["layout", "widgets", "composer", "plugins"], "design");
	const layout = layoutOf(data.layout);
	const ids = new Set<string>(), views = new Set<string>();
	for (const w of data.widgets) {
		check(isRecord(w) && name(w.id) && !ids.has(w.id), "widgets.id (unique lowercase id)");
		ids.add(w.id);
		if (w.slot === "view" || w.slot === "page") views.add(w.id);
	}
	const ctx = blockContext(views);
	for (const [i, w] of data.widgets.entries()) {
		const at = "widgets[" + i + "]";
		only(w, ["id", "slot", "title", "body", "order", "enabled", "collapsed", "chrome", "computed", "colors", "pinned", "icon", "scope", "frame", "publish", "adjustable", "links", "mount"], at);
		if ("mount" in w) {
			check(isRecord(w.mount) && name(w.mount.plugin) && name(w.mount.port), at + ".mount (plugin and port)");
			only(w.mount, ["plugin", "port"], at + ".mount");
		}
		if ("frame" in w) {
			const frame = w.frame;
			check(isRecord(frame), at + ".frame");
			only(frame, ["x", "y", "width", "height"], at + ".frame");
			check(int(frame.x, 0, 100) && int(frame.y, 0, 100) && int(frame.width, 200, 960) && int(frame.height, 120, 900), at + ".frame (percent x/y and pixel width/height)");
		}
		check(!("scope" in w) || oneOf(w.scope, ["shared", "thread"]), at + ".scope (shared or thread)");
		check(!("icon" in w) || oneOf(w.icon, widgetIcons), at + ".icon");
		check(!("pinned" in w) || typeof w.pinned === "boolean", at + ".pinned");
		if ("colors" in w) palette(w.colors, at + ".colors");
		check(label(w.title, 80) && oneOf(w.slot, slots), at + ".title / slot");
		check(!("order" in w) || int(w.order, -1000, 1000), at + ".order");
		check(!("enabled" in w) || typeof w.enabled === "boolean", at + ".enabled");
		check(!("collapsed" in w) || typeof w.collapsed === "boolean", at + ".collapsed");
		check(!("chrome" in w) || oneOf(w.chrome, ["card", "quiet", "plain", "accent"]), at + ".chrome");
		ctx.keys.clear(); ctx.references.clear(); ctx.toggles.clear(); ctx.steps.clear(); ctx.clears.clear();
		block(w.body, ctx, at + ".body");
		for (const [key, b] of ctx.keys) {
			if (!b.preference) continue;
			check(w.scope !== "thread", at + ".preference (shared widgets only)");
			if (b.preference === "panel") check(!ctx.clears.has(key) && !ctx.steps.has(key) && !ctx.toggles.has(key),
				at + ".preference (panel-only fields are read-only for buttons)");
		}
		const local = new Set([...ctx.keys.keys()].filter(k => ctx.keys.get(k)?.kind !== "component"));
		if ("publish" in w) {
			check(Array.isArray(w.publish) && w.publish.length <= 12 && new Set(w.publish).size === w.publish.length &&
				w.publish.every((key: unknown) => name(key) && local.has(key)), at + ".publish (unique direct controls)");
		}
		if ("adjustable" in w) {
			const published = new Set(Array.isArray(w.publish) ? w.publish : []);
			check(Array.isArray(w.adjustable) && w.adjustable.length <= 12 && new Set(w.adjustable).size === w.adjustable.length &&
				w.adjustable.every((key: unknown) => name(key) && published.has(key) && adjustableControl(ctx.keys.get(key))),
				at + ".adjustable (published checks, counters or sliders without preferences)");
		}
		if ("links" in w) {
			check(Array.isArray(w.links) && w.links.length <= 12, at + ".links (max 12)");
			for (const link of w.links) {
				check(isRecord(link) && name(link.key) && name(link.from) && name(link.field) &&
					!ctx.keys.has(link.key) && !local.has(link.key), at + ".links (unique alias, from, field)");
				only(link, ["key", "from", "field", "adjust"], at + ".links");
				check(!("adjust" in link) || link.adjust === true, at + ".links.adjust (true or omit)");
				local.add(link.key);
			}
		}
		for (const b of ctx.keys.values()) if (b.kind === "component") {
			for (const input of b.inputs ?? []) if (input.startsWith("local.")) {
				check(local.has(input.slice(6)), at + " (component needs a local control)");
			}
		}
		if ("computed" in w) {
			check(Array.isArray(w.computed) && w.computed.length <= 12, at + ".computed");
			for (const [j, item] of w.computed.entries()) {
				const where = at + ".computed[" + j + "]";
				check(isRecord(item) && name(item.key) && !ctx.keys.has(item.key) && !local.has(item.key) && oneOf(item.op, operations), where + ".key / op");
				only(item, ["key", "op", "args"], where);
				const arity = oneOf(item.op, ["round", "length", "checked", "total"]) ? 1 :
					oneOf(item.op, ["subtract", "divide", "percent"]) ? 2 : undefined;
				check(Array.isArray(item.args) && (arity ? item.args.length === arity : item.args.length >= 1 && item.args.length <= 12), where + ".args");
				for (const arg of item.args) {
					const ref = typeof arg === "string" && binding.exec(arg);
					const valid = ref && (ref[1] ? local.has(ref[2]) : oneOf(ref[2], bindings));
					if (item.op === "checked" || item.op === "total") check(ref && ref[1] && valid, where + ".args (checklist)");
					else check(valid || typeof arg === "number" && Number.isFinite(arg) && Math.abs(arg) <= 1e12, where + ".args (number or earlier binding)");
				}
				local.add(item.key);
			}
		}
		for (const key of ctx.clears) check(ctx.keys.has(key) && ctx.keys.get(key)?.kind !== "component", at + " (clear requires an input)");
		for (const key of ctx.references) check(local.has(key), at + " (unknown local field)");
	}
	const design: Design = { layout, widgets: data.widgets as Widget[] };
	composition(data, design);
	check(new TextEncoder().encode(JSON.stringify(design)).length <= MAX_DESIGN, "design (max 48 KiB)");
	return design;
}

/**
 * Edit a leaf, insert a child or remove one by its path in a widget. A model
 * that sees only the outline can refine it without obtaining private text.
 * The new tree shares untouched subtrees and never mutates the active design.
 */
function editAt(body: Block, path: number[], edit: Record<string, unknown>): Block {
	if (path.length) {
		const [index, ...rest] = path;
		check(body && Array.isArray(body.children) && index < body.children.length, "edit.path");
		const children = body.children.slice();
		children[index] = editAt(children[index], rest, edit);
		return { ...body, children };
	}
	// Wrapping a leaf or group never requires the model to reproduce its
	// contents. Validate the entire resulting tree and its depth below.
	if ("wrap" in edit) {
		check(body && isRecord(edit.wrap) && oneOf(edit.wrap.kind, containers) && !("children" in edit.wrap), "edit.wrap");
		return { ...edit.wrap, children: [body] } as Block;
	}
	if ("unwrap" in edit) {
		check(edit.unwrap === true && body && oneOf(body.kind, containers) && body.children?.length === 1, "edit.unwrap (one child)");
		return body.children[0];
	}
	if ("set" in edit) {
		check(isRecord(edit.set) && body && Object.keys(edit.set).length, "edit.set");
		const result: Record<string, unknown> = { ...body };
		for (const [k, v] of Object.entries(edit.set)) {
			check(!(k in Object.prototype), "edit.set field");
			if ((k === "look" || k === "colors") && isRecord(v)) {
				const merged: Record<string, unknown> = { ...body[k] };
				for (const [key, value] of Object.entries(v)) {
					check(k === "look" ? Object.hasOwn(lookChoices, key) : oneOf(key, paletteKeys), "edit.set." + k);
					if (value === null) delete merged[key]; else merged[key] = value;
				}
				if (Object.keys(merged).length) result[k] = merged; else delete result[k];
			} else if (v === null) delete result[k]; else result[k] = v;
		}
		return result as Block;
	}
	check(body && Array.isArray(body.children), "edit.path (container required)");
	const children = body.children.slice();
	const items = body.kind === "tabs" ? body.items?.slice() : undefined;
	if ("insert" in edit) {
		const op = edit.insert;
		check(isRecord(op), "edit.insert");
		only(op, ["at", "block", "tab"], "edit.insert");
		const index = op.at ?? children.length;
		check(int(index, 0, children.length) && isRecord(op.block), "edit.insert.at / block");
		children.splice(index as number, 0, op.block as Block);
		if (items) {
			check(label(op.tab, 50), "edit.insert.tab");
			items.splice(index as number, 0, op.tab);
		} else check(!("tab" in op), "edit.insert.tab");
	} else if ("moveChild" in edit) {
		const op = edit.moveChild;
		check(isRecord(op), "edit.moveChild");
		only(op, ["from", "to"], "edit.moveChild");
		check(int(op.from, 0, children.length - 1) && int(op.to, 0, children.length - 1), "edit.moveChild.from / to");
		function move<T>(list: T[], from: number, to: number) {
			list.splice(to, 0, list.splice(from, 1)[0]);
		}
		move(children, op.from as number, op.to as number);
		if (items) move(items, op.from as number, op.to as number);
	} else {
		check(int(edit.deleteChild, 0, children.length - 1), "edit.deleteChild");
		children.splice(edit.deleteChild as number, 1);
		items?.splice(edit.deleteChild as number, 1);
	}
	return { ...body, children, ...(items ? { items } : {}) };
}

/** Incremental changes always start from the last preview of this conversation or the active design. */
export function compose(base: Design, changes: unknown): Design {
	check(isRecord(changes) && Object.keys(changes).length > 0, "changes");
	only(changes, ["reset", "layout", "remove", "widgets", "edit", "composer"], "changes");
	check(!("reset" in changes) || changes.reset === true, "reset");
	const current = changes.reset ? blankDesign() : base;
	const layout: Record<string, unknown> = { ...current.layout };
	if ("layout" in changes) {
		check(isRecord(changes.layout), "layout");
		for (const [k, v] of Object.entries(changes.layout)) {
			check(k !== "__proto__" && !(k in Object.prototype), "layout key");
			if (v === null) delete layout[k];
			else if (k === "regions") patchRegions(layout, v);
			else layout[k] = v;
		}
	}
	const map = new Map<string, unknown>(current.widgets.map(w => [w.id, w]));
	if ("remove" in changes) {
		check(Array.isArray(changes.remove) && changes.remove.length <= 24, "remove");
		for (const id of changes.remove) check(name(id) && map.delete(id), "remove (unknown widget)");
	}
	if ("widgets" in changes) {
		check(Array.isArray(changes.widgets) && changes.widgets.length <= 24, "widgets");
		const seen = new Set<string>();
		for (const item of changes.widgets) {
			check(isRecord(item) && name(item.id) && !seen.has(item.id), "widgets.id");
			seen.add(item.id);
			const before = map.get(item.id) as Widget | undefined;
			const merged: Record<string, unknown> = { ...before, ...item };
			if (item.frame === null) delete merged.frame;
			if (item.icon === null) delete merged.icon;
			if (item.pinned === null) delete merged.pinned;
			if (item.scope === null) delete merged.scope;
			if (item.publish === null) delete merged.publish;
			if (item.adjustable === null) delete merged.adjustable;
			if (item.links === null) delete merged.links;
			if (item.mount === null) delete merged.mount;
			if ("colors" in item) {
				const next = patchPalette(before?.colors, item.colors, "widgets.colors");
				if (next) merged.colors = next; else delete merged.colors;
			}
			map.set(item.id, merged);
		}
	}
	if ("edit" in changes) {
		check(Array.isArray(changes.edit) && changes.edit.length <= 32, "edit");
		for (const edit of changes.edit) {
			check(isRecord(edit) && name(edit.id) && map.has(edit.id) && Array.isArray(edit.path) &&
				edit.path.length <= 5 && edit.path.every(i => int(i, 0, 23)), "edit.id / path");
			only(edit, ["id", "path", "set", "insert", "deleteChild", "moveChild", "wrap", "unwrap"], "edit");
			check(Object.keys(edit).length === 3, "edit (one operation per path)");
			const w = map.get(edit.id) as Widget;
			map.set(w.id, { ...w, body: editAt(w.body, edit.path, edit) });
		}
	}
	const extra: Record<string, unknown> = {};
	if (current.plugins) extra.plugins = current.plugins;
	const recipe = "composer" in changes ? changes.composer : current.composer;
	if (recipe !== null && recipe !== undefined) extra.composer = recipe;
	return checkedDesign({ layout, widgets: [...map.values()], ...extra });
}

/** A reusable widget carries its linked views, but never unrelated widgets,
 * the global layout or runtime values. Visit cyclic navigation just once. */
export function widgetBundle(design: Design, id: string): Design {
	const wanted = new Set([id]), widgets: Widget[] = [];
	function visit(b: Block) {
		if (b.kind === "button" && b.action === "view") wanted.add(b.target!);
		for (const entry of b.entries ?? []) wanted.add(entry.widget);
		b.children?.forEach(visit);
	}
	for (const key of wanted) {
		const item = design.widgets.find(w => w.id === key);
		check(item, "widgets.id (missing linked view)");
		widgets.push(item);
		for (const link of item.links ?? []) wanted.add(link.from);
		visit(item.body);
	}
	return checkedDesign({ layout: {}, widgets });
}

/** Paste widgets into a design without changing it or redirecting a link to
 * an unrelated page that happens to have the same name in the destination. */
export function appendWidgets(base: Design, source: Design): Design {
	const incoming = structuredClone(checkedDesign(source).widgets);
	check(incoming.length, "widgets (empty)");
	const ids = new Set(base.widgets.map(w => w.id));
	const rename = new Map<string, string>();
	for (const w of incoming) {
		let next = w.id, n = 1;
		while (ids.has(next)) next = w.id.slice(0, 34) + "-" + (++n);
		ids.add(next);
		rename.set(w.id, next);
		w.id = next;
	}
	function rewrite(b: Block) {
		if (b.kind === "button" && b.action === "view") b.target = rename.get(b.target!)!;
		for (const entry of b.entries ?? []) entry.widget = rename.get(entry.widget)!;
		b.children?.forEach(rewrite);
	}
	for (const w of incoming) {
		for (const link of w.links ?? []) link.from = rename.get(link.from)!;
		rewrite(w.body);
	}
	return checkedDesign({ ...base, widgets: [...base.widgets, ...incoming] });
}

/** Validate bundles as standalone designs first. A coincident id never
 * becomes an implicit permission to replace a different user's widget. */
export function checkedPlugin(source: unknown): PluginBundle {
	check(isRecord(source) && source.format === "sepia.plugin/1" && Array.isArray(source.widgets), "plugin.format");
	const { format, widgets, ...fields } = source;
	const info = { ...fields, widgets: widgets.map(w => isRecord(w) ? w.id : undefined) };
	checkPlugin(info, "plugin");
	const design = checkedDesign({ layout: {}, widgets, plugins: [info] });
	return { ...fields, format, widgets: design.widgets } as PluginBundle;
}
export function pluginBundle(design: Design, id: string): PluginBundle {
	const info = design.plugins?.find(p => p.id === id);
	check(info, "plugin.id (not installed)");
	return { ...info, format: "sepia.plugin/1", widgets: info.widgets.map(key => design.widgets.find(w => w.id === key)!) };
}
export function removePlugin(base: Design, id: string): Design {
	const { widgets } = pluginBundle(base, id);
	const ids = new Set(widgets.map(w => w.id));
	return checkedDesign({ ...base, plugins: base.plugins!.filter(p => p.id !== id), widgets: base.widgets.filter(w => !ids.has(w.id)) });
}
export type PluginCatalog = { format: "sepia.catalog/1"; packages: PluginBundle[] };
export function checkedCatalog(value: unknown): PluginCatalog {
	check(isRecord(value) && value.format === "sepia.catalog/1", "catalog.format");
	only(value, ["format", "packages"], "catalog");
	check(Array.isArray(value.packages) && value.packages.length > 0 && value.packages.length <= 24, "catalog.packages (1..24)");
	const packages = value.packages.map(checkedPlugin);
	const ids = new Set(packages.map(item => item.id + "@" + item.version));
	check(ids.size === packages.length, "catalog.packages (duplicate version)");
	const catalog: PluginCatalog = { format: value.format, packages };
	check(new TextEncoder().encode(JSON.stringify(catalog)).length <= 192 * 1024, "catalog (max 192 KiB)");
	return catalog;
}

/** Never silently replace different content at an existing version. */
export function addToCatalog(packages: PluginBundle[], incoming: unknown) {
	const entries = packages.slice();
	for (const item of checkedCatalog(incoming).packages) {
		const old = packages.find(p => p.id === item.id && p.version === item.version);
		if (old) check(JSON.stringify(old) === JSON.stringify(item), "catalog.packages (version already stored with different content)");
		else entries.push(item);
	}
	return checkedCatalog({ format: "sepia.catalog/1", packages: entries }).packages;
}

export function compareVersions(version: string, previous: string) {
	const parts = (s: string) => s.split(".").reduce((n, part) => n * 1000000n + BigInt(part), 0n);
	const a = parts(version), b = parts(previous);
	return a > b ? 1 : a < b ? -1 : 0;
}
export function installPlugin(base: Design, source: unknown, revising = false): Design {
	return placePlugin(base, source, revising, false);
}
/** Only the explicit choice of a saved version can move backwards. */
export function selectVersion(base: Design, source: unknown): Design {
	return placePlugin(base, source, false, true);
}
function placePlugin(base: Design, source: unknown, revising: boolean, selected: boolean): Design {
	const { format, widgets, ...info } = checkedPlugin(source);
	const previous = base.plugins?.find(p => p.id === info.id);
	if (previous) {
		const order = compareVersions(info.version, previous.version);
		check(order > 0 || revising && order === 0 || selected && order < 0, "plugin.version (update needs a newer version)");
	}
	const clean = previous ? removePlugin(base, info.id) : base;
	const free = new Set(clean.widgets.map(w => w.id));
	check(!widgets.some(w => free.has(w.id)), "plugin.widgets (id already in use)");
	const entry: PluginInfo = { ...info, widgets: widgets.map(w => w.id) };
	const plugins = previous ? base.plugins!.map(p => p.id === info.id ? entry : p) : [...(base.plugins ?? []), entry];
	return checkedDesign({ ...clean, plugins, widgets: [...clean.widgets, ...widgets] });
}

// Consent follows the exact package the operator reviewed. Moving a window
// or docking it again does not grant new data, code or actions.
export function samePlugin(before: Design, after: Design, id: string) {
	function scope(design: Design) {
		if (!design.plugins?.some(p => p.id === id)) return;
		const bundle = pluginBundle(design, id);
		return JSON.stringify({ ...bundle, widgets: bundle.widgets.map(({ slot, frame, order, ...body }) => body) });
	}
	const previous = scope(before);
	return !!previous && previous === scope(after);
}
/** Operator choices are private to the installed package, never a property
 * of the portable manifest. A new version starts with its declared defaults. */
export function widgetSwitches(previous: Design, design: Design, switches?: Record<string, boolean>) {
	const keep: Record<string, boolean> = {};
	if (switches) for (const plugin of design.plugins ?? []) {
		if (!samePlugin(previous, design, plugin.id)) continue;
		for (const id of plugin.widgets) if (Object.hasOwn(switches, id)) keep[id] = switches[id];
	}
	return keep;
}
export function enabledWidgets(widgets: Widget[], parents = widgetParents(widgets)) {
	const enabled = (w: Widget): boolean => w.enabled !== false && (!parents.has(w.id) || enabled(parents.get(w.id)!.host));
	return widgets.filter(enabled);
}
/** Operator-only choices. A plugin cannot put itself in front of other
 * composers, opt in a second plugin or export any of these choices. */
export type ComposerMode = typeof composerContexts[number] | "widgets";
export type ComposerModes = Record<string, ComposerMode>;
export function composerChain(design: Design, grants: readonly string[], modes?: ComposerModes) {
	const chain: { id: string; name: string; when: typeof composerContexts[number]; composer: ComposerDeck }[] = [];
	if (modes) for (const id of [...grants].reverse()) {
		const when = modes[id];
		if (!when || when === "widgets") continue;
		const plugin = design.plugins?.find(p => p.id === id);
		if (plugin?.composer) chain.push({ id, name: plugin.name, when, composer: plugin.composer });
	}
	return chain;
}
export function displayedDesign(design: Design, grants: readonly string[], switches?: Record<string, boolean>, modes?: ComposerModes): Design {
	if (!design.plugins?.length) return design;
	const hidden = new Set<string>();
	let composer = design.composer;
	for (const plugin of design.plugins) {
		if (!grants.includes(plugin.id)) plugin.widgets.forEach(id => hidden.add(id));
		else if (plugin.composer && !modes?.[plugin.id]) composer = plugin.composer;
	}
	const widgets = design.widgets.filter(w => !hidden.has(w.id)).map(w =>
		switches && Object.hasOwn(switches, w.id) ? { ...w, enabled: switches[w.id] } : w);
	const visible = { ...design, widgets, ...(composer ? { composer } : {}) };
	if (!widgets.some(w => w.mount)) return visible;
	const available = new Set(enabledWidgets(widgets).map(w => w.id));
	return { ...visible, widgets: resolvePorts(visible, available) };
}

/** Permissions are derived from the validated tree, never a self-reported list.
 * Include invisible branches as well as currently rendered content. */
export function pluginAccess(bundle: PluginBundle) {
	const reads = new Set<string>(), actions = new Set<string>(), local = new Set<string>(), controls = new Set<string>();
	const parts = deckKeys(bundle.composer).filter(key => !key.startsWith("@"));
	const contexts = bundle.composer?.variants?.map(variant => variant.when);
	let scripts = 0, selection = false, drafting = false;
	function scan(value: unknown) {
		if (typeof value === "string") {
			for (const [, field, key] of value.matchAll(/\{\{(local\.)?([a-z][a-z0-9_-]*)\}\}/g)) {
				if (field) local.add(key);
				else if (oneOf(key, bindings)) reads.add(key);
			}
		} else if (Array.isArray(value)) value.forEach(scan);
		else if (isRecord(value)) Object.values(value).forEach(scan);
	}
	function visit(block: Block) {
		const { script, scenario, children, ...fields } = block;
		scan(fields);
		// Conditions also accept a bare local key. Actions on a local control
		// name their target directly instead of using a template binding.
		if (block.when && !binding.test(block.when.key)) local.add(block.when.key);
		for (const entry of block.entries ?? []) if (entry.when && !binding.test(entry.when.key)) local.add(entry.when.key);
		if (block.target && (block.action === "step" || block.action === "toggle" || block.action === "clear"))
			local.add(block.target);
		if (block.source) reads.add("list." + block.source);
		if (block.kind === "component") {
			scripts++;
			for (const key of block.inputs ?? []) {
				if (key === "selection") selection = true;
				else if (key.startsWith("local.")) local.add(key.slice(6));
				else reads.add(key);
			}
			for (const op of block.actions ?? []) actions.add(op);
		}
		if (block.action === "native") actions.add(block.target!);
		else if (block.action && block.action !== "insert") controls.add(block.action);
		if (block.action === "insert" || block.kind === "component") drafting = true;
		children?.forEach(visit);
	}
	for (const w of bundle.widgets) { visit(w.body); scan(w.computed); }
	const links = bundle.widgets.flatMap(w => (w.links ?? []).map(link => ({ ...link, to: w.id })));
	const incoming: string[] = [];
	const outgoing: { widget: string; plugin: string; port: string }[] = [];
	function ports(b: Block) {
		if (b.port) incoming.push(b.port);
		b.children?.forEach(ports);
	}
	for (const w of bundle.widgets) {
		if (w.mount) outgoing.push({ widget: w.id, ...w.mount });
		ports(w.body);
	}
	const preferences = bundle.widgets.flatMap(w => widgetPreferences(w).map(b => w.id + "." + b.key));
	const placements = [...widgetParents(bundle.widgets)].map(([child, { host }]) => ({ child, host: host.id }));
	return { ...(incoming.length ? { incoming } : {}), ...(outgoing.length ? { outgoing } : {}),
		...(preferences.length ? { preferences } : {}), ...(contexts?.length ? { contexts } : {}), ...(links.length ? { links } : {}), ...(placements.length ? { placements } : {}), reads: [...reads], local: [...local], actions: [...actions], controls: [...controls], parts, scripts, drafting, selection, composer: !!bundle.composer };
}
