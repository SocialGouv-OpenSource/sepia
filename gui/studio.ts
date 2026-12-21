/** The GUI host owns designs, their private control values and the undo stack.
 * A worker can only prepare a thread-local preview. No worker response carries
 * the operator's text, widget values, saved manifests or conversation data.
 */
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defaults, fields as preferences, limits, readHarness, type Field, type Harness } from "../extensions/shared/harness.ts";
import { withPiLock } from "../extensions/shared/pi-lock.ts";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { bundledPlugins } from "../extensions/shared/studio-examples.ts";
import { processLanguage } from "../extensions/shared/words.ts";
import { textIn } from "./page/words.js";
import { PLUGIN_TEST_MS, checkedPlugin, type PluginBundle, blankDesign, timerSeconds, composerContexts, type ComposerModes, type ComposerMode, type PluginInfo, checkedDesign, checkedCatalog, addToCatalog, selectVersion, componentState, compose, displayedDesign, enabledWidgets, inputGrants, widgetSwitches, installPlugin, removePlugin, isRecord, pluginAccess, pluginBundle, samePlugin, widgetBundle, type Block, type Design } from "../extensions/shared/studio-design.ts";
import { GuiError } from "./protocol.ts";

type Values = Record<string, unknown>;
type Workspace = { design: Design; values: Values };
type Gallery = { edition: number; items: Design[] };
type Catalog = { edition: number; packages: PluginBundle[] };
type Store = {
	gallery?: Gallery;
	catalog?: Catalog;
	/** Application-local grants never travel with a design or an undo entry. */
	grants?: string[];
	composerModes?: ComposerModes;
	switches?: Record<string, boolean>;
	version: 1; revision: number; active: Workspace; past: Workspace[]; future: Workspace[];
	library: { name: string; design: Design }[];
};
const HISTORY = 12, LIBRARY = 12, MAX_VALUES = 128 * 1024, MAX_BYTES = 4 << 20;
const fileOf = (agent: string) => join(agent, "sepia", "studio.json");
const invalid = (): never => { throw new GuiError(400, "studio.invalid"); };
const conflict = (): never => { throw new GuiError(409, "studio.conflict"); };
const unavailable = (): never => { throw new GuiError(409, "studio.unavailable"); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function exact(x: Record<string, unknown>, ...keys: string[]) {
	if (Object.keys(x).length !== keys.length || keys.some(k => !Object.hasOwn(x, k))) invalid();
}
function text(x: unknown, max: number): x is string {
	return typeof x === "string" && x.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(x);
}
function label(x: unknown): x is string {
	return text(x, 64) && x.trim() === x && !!x && !/[\n\t]/.test(x);
}

function fields(design: Design) {
	const entries = new Map<string, Block>();
	for (const widget of design.widgets) {
		// Thread-only data lives in the page. It has no valid persistent key.
		if (widget.scope === "thread") continue;
		const visit = (block: Block) => {
			if (block.key) entries.set(widget.id + "." + block.key, block);
			block.children?.forEach(visit);
		};
		visit(widget.body);
	}
	return entries;
}
function fits(block: Block | undefined, value: unknown) {
	switch (block?.kind) {
		case "component": return isRecord(value) && Object.keys(value).length === 2 &&
			typeof value.active === "boolean" && componentState(value.state);
		case "check": return typeof value === "boolean";
		case "split": return typeof value === "number" && Number.isSafeInteger(value) && value >= 20 && value <= 80;
		case "slider": return typeof value === "number" && Number.isSafeInteger(value) && value >= block.min! && value <= block.max!;
		case "counter": return typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 99999;
		case "field": return text(value, 1000);
		case "note": return text(value, 4000);
		case "choice": return typeof value === "string" && block.items?.includes(value);
		case "checklist": return Array.isArray(value) && value.length <= 40 && value.every(row =>
			isRecord(row) && Object.keys(row).length === 2 && text(row.text, 160) && !!row.text.trim() && typeof row.done === "boolean");
		case "timer": {
			if (!isRecord(value) || Object.keys(value).length !== (block.rounds ? 3 : 2)) return false;
			const phase = block.rounds ? value.phase : 0;
			return typeof phase === "number" && Number.isSafeInteger(phase) && phase >= 0 && phase <= ((block.rounds ?? 1) - 1) * 2 &&
				typeof value.seconds === "number" && Number.isSafeInteger(value.seconds) && value.seconds >= 0 && value.seconds <= timerSeconds(block, phase) &&
				typeof value.until === "number" && Number.isSafeInteger(value.until) && value.until >= 0 && value.until <= 8.64e15;
		}
		default: return false;
	}
}
function validated(value: unknown): Design {
	try { return checkedDesign(value); } catch { return invalid(); }
}
function workspace(value: unknown): Workspace {
	if (!isRecord(value) || !isRecord(value.values)) return invalid();
	exact(value, "design", "values");
	const design = validated(value.design), controls = fields(design);
	for (const [k, item] of Object.entries(value.values)) if (!fits(controls.get(k), item)) invalid();
	if (Buffer.byteLength(JSON.stringify(value.values)) > MAX_VALUES) invalid();
	return { design, values: value.values };
}
function portable(value: unknown): Design {
	const design = validated(value);
	const first = design.widgets[0];
	if (!first || Object.keys(design.layout).length || !same(widgetBundle(design, first.id), design)) return invalid();
	return design;
}
function checkedGallery(value: unknown): Gallery {
	if (!isRecord(value) || typeof value.edition !== "number" || !Number.isSafeInteger(value.edition) || value.edition < 0 ||
		!Array.isArray(value.items) || value.items.length > LIBRARY) return invalid();
	exact(value, "edition", "items");
	return { edition: value.edition, items: value.items.map(portable) };
}
function savedCatalog(value: unknown): Catalog {
	if (!isRecord(value) || typeof value.edition !== "number" || !Number.isSafeInteger(value.edition) || value.edition < 0 ||
		!Array.isArray(value.packages)) return invalid();
	exact(value, "edition", "packages");
	const packages = value.packages.length ? checkedCatalog({ format: "sepia.catalog/1", packages: value.packages }).packages : [];
	return { edition: value.edition, packages };
}
// Look up only the requested package. Previous private values and unrelated
// designs stay in the local history, even on a single-package rollback.
function historyVersions(state: Store) {
	const found = new Map<string, { id: string; version: string; design: Design }>();
	for (let i = state.past.length - 1; i >= 0; i--) {
		const design = state.past[i].design;
		for (const { id, version } of design.plugins ?? []) {
			const key = id + "@" + version;
			if (found.has(key) || state.active.design.plugins?.some(p => p.id === id && p.version === version)) continue;
			found.set(key, { id, version, design });
		}
	}
	return [...found.values()];
}
function savedPlugin(state: Store, source: unknown, id: unknown, version: unknown): PluginBundle {
	if (typeof id !== "string" || typeof version !== "string") return invalid();
	if (source === "catalog") return state.catalog?.packages.find(p => p.id === id && p.version === version) ?? conflict();
	if (source !== "history") return invalid();
	const selected = historyVersions(state).find(p => p.id === id && p.version === version);
	return selected ? pluginBundle(selected.design, id) : conflict();
}
function read(agent: string): Store {
	const data = readRegularBytes(fileOf(agent), MAX_BYTES, { follow: false });
	if ("missing" in data) return { version: 1, revision: 0, active: { design: blankDesign(), values: {} }, past: [], future: [], library: [] };
	if (!("bytes" in data)) return unavailable();
	try {
		const x: unknown = JSON.parse(data.bytes.toString("utf8"));
		if (!isRecord(x) || x.version !== 1 || typeof x.revision !== "number" || !Number.isSafeInteger(x.revision) || x.revision < 0 ||
			!Array.isArray(x.past) || !Array.isArray(x.future) || x.past.length + x.future.length > HISTORY ||
			!Array.isArray(x.library) || x.library.length > LIBRARY) return unavailable();
		exact(x, "version", "revision", "active", "past", "future", "library", ...("gallery" in x ? ["gallery"] : []), ...("grants" in x ? ["grants"] : []), ...("composerModes" in x ? ["composerModes"] : []), ...("switches" in x ? ["switches"] : []), ...("catalog" in x ? ["catalog"] : []));
		const catalog = "catalog" in x ? savedCatalog(x.catalog) : undefined;
		const gallery = "gallery" in x ? checkedGallery(x.gallery) : undefined;
		const names = new Set<string>();
		const library = x.library.map((entry: unknown) => {
			if (!isRecord(entry) || !label(entry.name) || names.has(entry.name)) return unavailable();
			exact(entry, "name", "design");
			names.add(entry.name);
			return { name: entry.name, design: validated(entry.design) };
		});
		const active = workspace(x.active);
		const grants = x.grants;
		const composerModes: ComposerModes = {};
		if ("composerModes" in x) {
			if (!isRecord(x.composerModes) || !Array.isArray(grants)) return unavailable();
			for (const [id, mode] of Object.entries(x.composerModes)) {
				const plugin = active.design.plugins?.find(p => p.id === id);
				if (!plugin || !grants.includes(id) || !validMode(plugin, mode)) return unavailable();
				composerModes[id] = mode;
			}
		}
		if ("grants" in x) {
			if (!Array.isArray(grants) || new Set(grants).size !== grants.length ||
				grants.some(id => !active.design.plugins?.some(p => p.id === id)) ||
				(active.design.plugins ?? []).filter(p => p.composer && grants.includes(p.id) && !composerModes[p.id]).length > 1) return unavailable();
		}
		const switches = x.switches;
		if ("switches" in x) {
			if (!isRecord(switches)) return unavailable();
			for (const [id, enabled] of Object.entries(switches)) {
				if (typeof enabled !== "boolean" || !active.design.plugins?.some(p => p.widgets.includes(id))) return unavailable();
			}
		}
		return { version: 1, revision: x.revision, active, composerModes: Object.keys(composerModes).length ? composerModes : undefined,
			switches: switches as Store["switches"], grants: grants as string[] | undefined, past: x.past.map(workspace), future: x.future.map(workspace), library, gallery, catalog };
	} catch { return unavailable(); }
}
function view(state: Store) {
	const versions = historyVersions(state).map(({ id, version }) => ({ id, version }));
	return { ...state.active, ...(versions.length ? { versions } : {}), ...(state.catalog ? { catalog: state.catalog } : {}), ...(state.grants ? { grants: state.grants } : {}),
		...(state.composerModes ? { composerModes: state.composerModes } : {}),
		...(state.switches ? { switches: state.switches } : {}), gallery: state.gallery ?? { edition: 0, items: [] }, revision: state.revision, undo: state.past.length, redo: state.future.length, library: state.library.map(entry => entry.name) };
}
function sameGrant(key: string, inputs: string[] | undefined, before: Design, after: Design) {
	const id = key.split(".")[0];
	const grants = (design: Design) => inputGrants(design.widgets.find(w => w.id === id)!, design.widgets, inputs);
	return same(grants(before), grants(after));
}

// A design change is not an edit to the user's notes. Restore removed controls
// from history, but retain newer input when the field is still compatible.
function withLatestValues(from: Workspace, to: Workspace): Workspace {
	const before = fields(from.design), after = fields(to.design);
	const values = { ...to.values };
	for (const [k, value] of Object.entries(from.values)) {
		const old = before.get(k), next = after.get(k);
		const id = k.split(".")[0];
		const owner = (design: Design) => design.plugins?.find(p => p.widgets.includes(id))?.id;
		const plugin = owner(from.design);
		if (plugin !== owner(to.design)) continue;
		if (!next || old?.kind !== next.kind || !fits(next, value)) continue;
		// Updated plugins may reuse an id for a field with a different meaning.
		if ((plugin || old.preference || next.preference) && old.label !== next.label) continue;
		if (next.kind === "timer" && (old.minutes !== next.minutes || old.rest !== next.rest || old.rounds !== next.rounds)) continue;
		// Activation is never portable. Editing code or the granted inputs
		// creates a new component, even if it has the same control key.
		if (next.kind === "component" && (old.script !== next.script || !same(old.inputs, next.inputs) || !same(old.actions, next.actions) ||
			!sameGrant(k, next.inputs, from.design, to.design))) continue;
		values[k] = value;
	}
	if (Buffer.byteLength(JSON.stringify(values)) > MAX_VALUES) return invalid();
	return { design: to.design, values };
}
function validMode(plugin: PluginInfo, mode: unknown): mode is ComposerMode {
	return !!plugin.composer && (mode === "widgets" && plugin.widgets.length > 0 || composerContexts.some(choice => choice === mode));
}
function grant(state: Store, id: unknown, allow: unknown, mode?: unknown) {
	const plugin = state.active.design.plugins?.find(p => p.id === id);
	if (!plugin || typeof allow !== "boolean") return invalid();
	const grants = new Set(state.grants);
	// An agent can request activation but cannot reorder or broaden an
	// existing local choice without a separate, explicit decision.
	if (allow && grants.has(plugin.id) && mode === undefined) return;
	const modes = { ...state.composerModes };
	delete modes[plugin.id];
	grants.delete(plugin.id);
	if (mode !== undefined) {
		if (!allow || !plugin.composer) return invalid();
		if (validMode(plugin, mode)) modes[plugin.id] = mode;
		else if (mode !== "default") return invalid();
	}
	if (allow) {
		// Only one default takeover. Conditional composers keep their
		// grants and the most recently prioritized match wins.
		if (plugin.composer && !modes[plugin.id]) {
			for (const p of state.active.design.plugins ?? []) if (p.composer && !modes[p.id]) grants.delete(p.id);
		}
		grants.add(plugin.id);
	}
	state.grants = [...grants];
	state.composerModes = Object.keys(modes).length ? modes : undefined;
}
function availableWidgets(state: Store) {
	const displayed = displayedDesign(state.active.design, state.grants ?? [], state.switches, state.composerModes);
	return new Set(enabledWidgets(displayed.widgets).map(w => w.id));
}
function suspendPaused(state: Store) {
	// Pausing a package or an individual row suspends its whole subtree.
	// Undo and redo cannot restore consent for a paused program.
	const available = availableWidgets(state);
	for (const [key, value] of Object.entries(state.active.values)) {
		if (!available.has(key.split(".")[0]) && isRecord(value) && value.active === true)
			state.active.values[key] = { ...value, active: false };
	}
}
// Treat one preferences form as a single transaction. An operator can
// prepare a paused package without enabling it or waking up its scripts.
function configuredValues(state: Store, data: Record<string, unknown>) {
	exact(data, "action", "revision", "scope", "id", "changes");
	const { scope, id, changes } = data;
	if (typeof id !== "string" || (scope !== "plugin" && scope !== "widget") ||
		!Array.isArray(changes) || !changes.length) return invalid();
	const { design, values } = state.active;
	const fieldsOfDesign = fields(design);
	if (changes.length > fieldsOfDesign.size) return invalid();
	const next = { ...values }, seen = new Set<string>();
	for (const entry of changes) {
		if (!isRecord(entry)) return invalid();
		exact(entry, "key", "before", "value");
		const { key, before, value } = entry;
		if (typeof key !== "string" || seen.has(key)) return invalid();
		seen.add(key);
		const field = fieldsOfDesign.get(key);
		if (!field?.preference || (value !== null && !fits(field, value))) return invalid();
		const widget = key.split(".")[0], owner = design.plugins?.find(p => p.widgets.includes(widget));
		if (scope === "plugin" ? owner?.id !== id : owner || widget !== id) return invalid();
		if (!same(values[key] ?? null, before)) return conflict();
		if (value === null) delete next[key]; else next[key] = value;
	}
	if (Buffer.byteLength(JSON.stringify(next)) > MAX_VALUES) return invalid();
	return next;
}
type PreferenceChange = { key: string; before: unknown; value: unknown };
// The caller names a public preference and a typed value. Choice labels
// and actual values stay on the GUI host. The baseline is captured here,
// never supplied by a caller or included in the live decision card.
function preferenceProposal(state: Store, id: string, input: unknown): PreferenceChange[] {
	if (!Array.isArray(input) || !input.length || input.length > 12) return invalid();
	const declared = fields(state.active.design);
	const changes = input.map(entry => {
		if (!isRecord(entry)) return invalid();
		exact(entry, "key", "value");
		const { key } = entry;
		if (typeof key !== "string") return invalid();
		const field = declared.get(key);
		if (!field?.preference) return invalid();
		let { value } = entry;
		if (field.kind === "choice" && value !== null) {
			if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > field.items!.length) return invalid();
			value = field.items![value - 1];
		}
		return { key, before: state.active.values[key] ?? null, value };
	});
	configuredValues(state, { action: "configure", revision: state.revision, scope: "plugin", id, changes });
	return changes;
}

function change(state: Store, data: Record<string, unknown>) {
	if (data.revision !== state.revision) conflict();
	const previousDesign = state.active.design;
	switch (data.action) {
		case "configure": state.active.values = configuredValues(state, data); break;
		case "switch_widget": {
			exact(data, "action", "revision", "id", "widget", "enabled");
			const { id, widget, enabled } = data;
			const plugin = previousDesign.plugins?.find(p => p.id === id);
			if (typeof widget !== "string" || !plugin?.widgets.includes(widget) || typeof enabled !== "boolean") return invalid();
			const declared = previousDesign.widgets.find(w => w.id === widget)!.enabled !== false;
			const switches = state.switches ?? {};
			if (declared === enabled) delete switches[widget];
			else switches[widget] = enabled;
			state.switches = Object.keys(switches).length ? switches : undefined;
			break;
		}
		case "grant": {
			exact(data, "action", "revision", "id", "allow", ...("mode" in data ? ["mode"] : []));
			grant(state, data.id, data.allow, data.mode);
			break;
		}
		case "save": {
			exact(data, "action", "revision", "design");
			const design = validated(data.design);
			if (same(state.active.design, design)) return;
			state.past.push(state.active);
			if (state.past.length > HISTORY) state.past.shift();
			state.future = [];
			state.active = withLatestValues(state.active, { design, values: {} });
			break;
		}
		case "undo": case "redo": {
			exact(data, "action", "revision");
			const [from, to] = data.action === "undo" ? [state.past, state.future] : [state.future, state.past];
			const previous = from.pop() ?? conflict();
			to.push(state.active);
			state.active = withLatestValues(state.active, previous);
			break;
		}
		case "bookmark": case "forget": {
			exact(data, "action", "revision", "name");
			if (!label(data.name)) return invalid();
			const found = state.library.findIndex(entry => entry.name === data.name);
			if (data.action === "bookmark") {
				if (found !== -1 || state.library.length >= LIBRARY) return invalid();
				state.library.push({ name: data.name, design: state.active.design });
			} else {
				if (found === -1) return conflict();
				state.library.splice(found, 1);
			}
			break;
		}
		case "catalog_add": case "catalog_forget": {
			const adding = data.action === "catalog_add";
			exact(data, "action", "revision", "edition", ...(adding ? ["catalog"] : ["id", "version"]));
			const catalog = state.catalog ??= { edition: 0, packages: [] };
			if (data.edition !== catalog.edition) return conflict();
			if (adding) {
				let next: PluginBundle[];
				try { next = addToCatalog(catalog.packages, data.catalog); } catch { return invalid(); }
				if (next.length === catalog.packages.length) return;
				catalog.packages = next;
			} else {
				const i = catalog.packages.indexOf(savedPlugin(state, "catalog", data.id, data.version));
				if (i < 0) return conflict();
				catalog.packages.splice(i, 1);
			}
			if (!Number.isSafeInteger(++catalog.edition)) return unavailable();
			return;
		}
		case "collect": case "uncollect": {
			// A template edit does not displace a preview or invalidate a note.
			const adding = data.action === "collect";
			exact(data, "action", "revision", "edition", adding ? "design" : "index");
			const gallery = state.gallery ??= { edition: 0, items: [] };
			if (data.edition !== gallery.edition) return conflict();
			if (adding) {
				const item = portable(data.design);
				if (gallery.items.some(other => same(other, item))) return;
				if (gallery.items.length >= LIBRARY) return invalid();
				gallery.items.push(item);
			} else {
				const i = data.index;
				if (typeof i !== "number" || !Number.isSafeInteger(i) || i < 0 || i >= gallery.items.length) return invalid();
				gallery.items.splice(i, 1);
			}
			if (!Number.isSafeInteger(++gallery.edition)) return unavailable();
			return;
		}
		case "value": {
			exact(data, "action", "revision", "key", "before", "value");
			const key = data.key, values = state.active.values;
			if (typeof key !== "string") return invalid();
			const field = fields(state.active.design).get(key);
			if (field?.preference === "panel" || !fits(field, data.value)) return invalid();
			if (!availableWidgets(state).has(key.split(".")[0])) return invalid();
			if (!same(values[key] ?? null, data.before)) return conflict();
			values[key] = data.value;
			if (Buffer.byteLength(JSON.stringify(values)) > MAX_VALUES) invalid();
			// A note edit cannot invalidate a design preview. Each control has its own compare-and-swap.
			return;
		}
		default: return invalid();
	}
	if (state.switches && previousDesign !== state.active.design) {
		const keep = widgetSwitches(previousDesign, state.active.design, state.switches);
		state.switches = Object.keys(keep).length ? keep : undefined;
	}
	if (state.grants && previousDesign !== state.active.design) {
		state.grants = state.grants.filter(id => samePlugin(previousDesign, state.active.design, id));
		if (state.composerModes) {
			for (const id of Object.keys(state.composerModes)) if (!state.grants.includes(id)) delete state.composerModes[id];
			if (!Object.keys(state.composerModes).length) delete state.composerModes;
		}
	}
	suspendPaused(state);
	if (!Number.isSafeInteger(++state.revision)) unavailable();
}

/** Authenticated GUI path only. Invalid or future-version files are never replaced. */
export async function studioRequest(agent: string, data: Record<string, unknown>, stillCurrent?: () => boolean) {
	if (data.action === "read") { exact(data, "action"); return view(read(agent)); }
	if (data.action === "load_version") {
		exact(data, "action", "revision", "id", "version");
		const state = read(agent);
		if (state.revision !== data.revision) return conflict();
		return { ...view(state), release: savedPlugin(state, "history", data.id, data.version) };
	}
	if (data.action === "load") {
		exact(data, "action", "name");
		const state = read(agent);
		return { ...view(state), preview: state.library.find(entry => entry.name === data.name)?.design ?? conflict() };
	}
	return writeStudio(agent, state => {
		// A replacement proposal may arrive while another window holds the file lock.
		if (stillCurrent && !stillCurrent()) return conflict();
		change(state, data);
	});
}

async function writeStudio(agent: string, update: (state: Store) => void) {
	const file = fileOf(agent);
	try {
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
		return await withPiLock(file, () => {
			const state = read(agent);
			update(state);
			const json = JSON.stringify(state) + "\n";
			if (Buffer.byteLength(json) > MAX_BYTES) return invalid();
			const tmp = file + "." + process.pid + ".tmp";
			writeFileSync(tmp, json, { flag: "wx", mode: 0o600, flush: true });
			try { renameSync(tmp, file); } catch (error) { unlinkSync(tmp); throw error; }
			return view(state);
		});
	} catch (error) { if (error instanceof GuiError) throw error; return unavailable(); }
}

type PreferencePatch = Partial<Record<Field, number>> & { profile?: "choose" | null };
type Suggestion = { sequence: number; changes: PreferencePatch };

/** A separate review for execution settings. No model operation writes the
 * harness, names a profile or receives a profile id. Only the authenticated
 * settings panel gets the profile list and the operator's complete baseline. */
export class HarnessSuggestions {
	private sequence = 0;
	private before?: Harness;
	suggestion?: Suggestion;
	current(agent: string, sequence: unknown) {
		const entry = this.suggestion;
		if (!entry || entry.sequence !== sequence || !same(this.before, readHarness(agent))) throw new GuiError(409, "harness.conflict");
		return entry;
	}
	discard(sequence: unknown) {
		if (!this.suggestion || this.suggestion.sequence !== sequence) throw new GuiError(409, "harness.conflict");
		this.suggestion = undefined;
		this.before = undefined;
	}
	request(agent: string, request: Record<string, unknown>) {
		const proposing = request.action === "propose_settings";
		if (!proposing && request.action !== "inspect_settings") return invalid();
		exact(request, "action", ...(proposing ? ["changes"] : []));
		const saved = readHarness(agent) ?? unavailable();
		let suggestion = same(saved, this.before) ? this.suggestion : undefined;
		if (proposing) {
			const changes = request.changes;
			if (!isRecord(changes) || !Object.keys(changes).length) return invalid();
			if (Object.keys(changes).some(key => key !== "profile" && !Object.hasOwn(limits, key))) return invalid();
			const patch: PreferencePatch = { ...suggestion?.changes };
			for (const key of preferences) if (Object.hasOwn(changes, key)) {
				const value = changes[key] === null ? defaults[key] : changes[key];
				if (typeof value !== "number" || !Number.isSafeInteger(value) || value < limits[key].min || value > limits[key].max) {
					throw new Error("Invalid compose_ui field: " + key + " (" + limits[key].min + ".." + limits[key].max + ")");
				}
				patch[key] = value;
			}
			if (Object.hasOwn(changes, "profile")) {
				if (changes.profile !== "choose" && changes.profile !== null) return invalid();
				patch.profile = changes.profile;
			}
			this.before = saved;
			this.suggestion = suggestion = { sequence: ++this.sequence, changes: patch };
		}
		return {
			state: suggestion ? "settings awaiting operator review and save" : "active settings",
			...(proposing ? {} : { limits, active: { ...saved, profile: saved.profile ? "selected" : "inherited" } }),
			pending: suggestion?.changes,
		};
	}
}

type Alternative = { name: string; design: Design };
type ProposedDesign = { design: Design; name?: string; alternatives?: Alternative[] };
export type Proposal = ProposedDesign & { sequence: number; revision: number; savedVersion?: "history" | "catalog" };

// A set of alternatives shares one sequence and baseline. Build all options
// before replacing the pending preview. A bad branch leaves it untouched.
function propose(base: Design, pending: Proposal | undefined, changes: unknown): ProposedDesign {
	if (!isRecord(changes)) return invalid();
	const { variants, fromVariant, ...common } = changes;
	if (Object.hasOwn(changes, "fromVariant")) {
		if (!pending?.alternatives || typeof fromVariant !== "number" || !Number.isSafeInteger(fromVariant) ||
			fromVariant < 1 || fromVariant > pending.alternatives.length + 1)
			throw new Error("Invalid compose_ui field: fromVariant (choose a pending variant by number)");
		base = fromVariant === 1 ? pending.design : pending.alternatives[fromVariant - 2].design;
	}
	if (Object.keys(common).length) base = compose(base, common);
	if (!Object.hasOwn(changes, "variants")) {
		if (!Object.keys(changes).length) return invalid();
		return { design: base };
	}
	if (!Array.isArray(variants) || variants.length < 2 || variants.length > 4)
		throw new Error("Invalid compose_ui field: variants (2 to 4 alternatives)");
	const names = new Set<string>();
	const [first, ...alternatives] = variants.map((item, index) => {
		if (!isRecord(item) || !label(item.name) || names.has(item.name) || !isRecord(item.changes) || Object.keys(item).length !== 2)
			throw new Error("Invalid compose_ui field: variants[" + index + "] (distinct name and changes)");
		names.add(item.name);
		return { name: item.name, design: compose(base, item.changes) };
	});
	return { ...first, alternatives };
}
// Only examples shipped with Sepia are readable by the model. Never resolve
// the id against installed packages or operator catalogs, even on a collision.
function exampleList(changes: unknown, proposing = false) {
	const input = changes === undefined && !proposing ? {} : changes;
	if (!isRecord(input)) return invalid();
	if (proposing) exact(input, "id", "version", "language");
	else if (Object.keys(input).some(k => k !== "id" && k !== "language")) return invalid();
	const language = input.language === undefined ? processLanguage() : input.language;
	if (language !== "en" && language !== "fr") return invalid();
	const examples = bundledPlugins(key => textIn(language, key)).map(checkedPlugin);
	if (input.id === undefined && !proposing) return { language, examples: examples.map(bundle => ({
		id: bundle.id, version: bundle.version, name: bundle.name, description: bundle.description, access: pluginAccess(bundle),
	})) };
	const example = examples.find(bundle => bundle.id === input.id);
	if (!example || proposing && input.version !== example.version) return invalid();
	return { language, example };
}

function candidate(saved: Store, pending: Proposal | undefined, changes: unknown) {
	const base = pending?.design ?? saved.active.design;
	const id = isRecord(changes) ? changes.id : undefined;
	if (typeof id !== "string") return invalid();
	const revising = !!pending && !samePlugin(saved.active.design, base, id);
	const design = installPlugin(base, changes, revising);
	// A pending edit cannot turn a published version into its own update.
	if (revising && saved.active.design.plugins?.some(p => p.id === id)) installPlugin(saved.active.design, changes);
	return { design, id };
}

type Decision = {
	operation: "install" | "enable" | "pause" | "remove" | "verify" | "enable_widget" | "pause_widget" | "configure";
	revision: number; proposal?: number; widget?: string; mode?: ComposerMode | "default";
	settings?: Pick<PreferenceChange, "key" | "value">[];
};
/** A worker cannot install, publish, clear or read a pending preview's contents. */
export class StudioSession {
	readonly execution = new HarnessSuggestions();
	// Tests initiated by a model wait for an explicit GUI decision. Only a
	// bounded receipt goes back to the caller. Never echo a browser-provided
	// message, stack, rendered view, sample, program source or input value.
	private testSequence = 0;
	private testing?: {
		offer: { sequence: number; bundle: PluginBundle } & Partial<Decision>;
		changeset?: PreferenceChange[];
		finish: (result: Record<string, unknown>) => void;
	};
	get trial() { return this.testing?.offer; }
	cancelTrial() { this.testing?.finish({ status: "cancelled" }); }
	expireDecision(revision?: number) {
		const offer = this.trial;
		if (offer?.operation && ((revision !== undefined && offer.revision! < revision) ||
			(offer.proposal !== undefined && offer.proposal !== this.proposal?.sequence))) {
			this.testing?.finish({ status: "superseded" });
		}
	}
	private askDecision(bundle: PluginBundle, changed: () => void, decision?: Decision, changeset?: PreferenceChange[]) {
		if (this.testing) return conflict();
		if (!decision && !pluginAccess(bundle).scripts) return { status: "no-code", codeExecuted: false };
		const sequence = ++this.testSequence;
		return new Promise(resolve => {
			const finish = (result: Record<string, unknown>) => {
				if (this.testing?.offer.sequence !== sequence) return;
				clearTimeout(timer);
				this.testing = undefined;
				resolve(result);
				changed();
			};
			const timer = setTimeout(() => finish({ status: "expired" }), PLUGIN_TEST_MS);
			timer.unref();
			this.testing = { offer: { sequence, bundle, ...decision }, changeset, finish };
			changed();
		});
	}
	private requestDecision(agent: string, changes: unknown, changed: () => void) {
		if (!isRecord(changes)) return invalid();
		const { id, version, operation } = changes;
		const row = operation === "enable_widget" || operation === "pause_widget";
		exact(changes, "operation", "id", "version", ...(row ? ["widget"] : operation === "configure" ? ["settings"] : []),
			...("mode" in changes && (operation === "enable" || operation === "install") ? ["mode"] : []));
		if (typeof id !== "string" || typeof version !== "string" ||
			!(row || operation === "configure" || operation === "install" || operation === "enable" || operation === "pause" || operation === "remove" || operation === "verify")) return invalid();
		const saved = read(agent);
		const pending = operation === "install" ? this.proposal : undefined;
		const design = pending?.design ?? saved.active.design;
		const plugin = design.plugins?.find(p => p.id === id && p.version === version);
		if (!plugin) throw new Error("Invalid compose_ui field: id/version (inspect the current version first)");
		let mode: Decision["mode"];
		if ("mode" in changes) {
			if (!plugin.composer || changes.mode !== "default" && !validMode(plugin, changes.mode)) return invalid();
			mode = changes.mode;
		}
		const bundle = pluginBundle(design, id);
		if (operation === "install") {
			// A single-package decision must never approve unrelated pending edits.
			if (!pending || pending.alternatives || pending.revision !== saved.revision ||
				!same(pending.savedVersion ? selectVersion(saved.active.design, savedPlugin(saved, pending.savedVersion, id, version)) :
					installPlugin(saved.active.design, bundle), pending.design))
				throw new Error("Invalid compose_ui field: install (propose one isolated plugin first, or let the user review the full preview)");
		}
		if (operation === "configure") {
			const changeset = preferenceProposal(saved, id, changes.settings);
			const settings = changeset.map(({ key, value }) => ({ key, value }));
			return this.askDecision(bundle, changed, { operation, revision: saved.revision, settings }, changeset);
		}
		if (row) {
			const widget = changes.widget;
			if (typeof widget !== "string" || !bundle.widgets.some(w => w.id === widget)) return invalid();
			return this.askDecision(bundle, changed, { operation, widget, revision: saved.revision });
		}
		return this.askDecision(bundle, changed, { operation, revision: saved.revision, proposal: pending?.sequence, ...(mode ? { mode } : {}) });
	}
	/** Only the authenticated GUI can settle a management request. The worker
	 * supplies no approval, program state, replacement design or receipt text. */
	async decide(agent: string, sequence: unknown, revision: unknown, decision: unknown) {
		const pending = this.testing;
		if (!pending || pending.offer.sequence !== sequence || !pending.offer.operation ||
			pending.offer.revision !== revision) return conflict();
		const { bundle, operation, proposal, widget, mode } = pending.offer;
		const { id, version } = bundle;
		if (decision === "decline") { pending.finish({ status: "declined" }); return; }
		const current = () => this.testing === pending && (proposal === undefined || this.proposal?.sequence === proposal);
		const check = (state: Store) => {
			if (!current() || state.revision !== revision) {
				pending.finish({ status: "superseded" });
				conflict();
			}
		};
		if (operation === "verify") {
			if (!isRecord(decision)) return invalid();
			exact(decision, "mounted", "visible", "ready", "failed", ...(bundle.composer ? ["composer"] : []));
			const { mounted, visible, ready, failed, composer } = decision;
			const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
			const saved = read(agent);
			check(saved);
			const active = saved.grants?.includes(id) ?? false;
			if (!count(mounted) || !count(visible) || visible > mounted || !count(ready) || !count(failed) || mounted > bundle.widgets.length ||
				bundle.composer && (typeof composer !== "boolean" || composer && !active) ||
				ready + failed > pluginAccess(bundle).scripts || !active && (mounted || ready || failed)) return invalid();
			pending.finish({ status: "verified", id, version, active, mounted, visible, ready, failed, ...(bundle.composer ? { composer } : {}) });
			return;
		}
		if (decision !== "approve" && !(decision === "activate" && operation === "install")) return invalid();
		const result = await writeStudio(agent, state => {
			check(state);
			if (operation === "configure") {
				if (!pending.changeset) return invalid();
				// Value edits can race this decision without a revision change.
				if (pending.changeset.some(entry => !same(state.active.values[entry.key] ?? null, entry.before))) {
					pending.finish({ status: "superseded" });
					return conflict();
				}
				change(state, { action: "configure", scope: "plugin", id, revision, changes: pending.changeset });
			} else if (operation === "install" || operation === "remove") {
				const source = operation === "install" ? this.proposal?.savedVersion : undefined;
				let design: Design;
				if (source) {
					try {
						design = selectVersion(state.active.design, savedPlugin(state, source, id, version));
						if (!same(design, this.proposal?.design)) return conflict();
					} catch {
						pending.finish({ status: "superseded" });
						return conflict();
					}
				} else design = operation === "remove" ? removePlugin(state.active.design, id) : installPlugin(state.active.design, bundle);
				change(state, { action: "save", revision, design });
				// The package approval and install are one atomic file update.
				// Updated programs always start paused, even on immediate activation.
				if (decision === "activate") {
					grant(state, id, true, mode);
					suspendPaused(state);
				}
			} else if (widget) {
				change(state, { action: "switch_widget", id, widget, enabled: operation === "enable_widget", revision });
			} else change(state, { action: "grant", id, allow: operation === "enable", revision, ...(mode ? { mode } : {}) });
		});
		if (operation === "configure") {
			pending.finish({ status: "configured", id, version, count: pending.changeset!.length });
			return result;
		}
		if (proposal !== undefined && this.proposal?.sequence === proposal) this.proposal = undefined;
		const status = operation === "remove" ? "removed" : operation === "install" ? "installed" :
			operation === "enable" || operation === "enable_widget" ? "enabled" : "paused";
		const active = result.grants?.includes(id) ?? false;
		pending.finish({ status, id, version, ...(widget ? { widget } : {}), ...(active && mode ? { mode } : {}), active });
		return result;
	}
	answerTest(sequence: unknown, report: unknown) {
		const pending = this.testing;
		if (!pending || sequence !== pending.offer.sequence || pending.offer.operation) return conflict();
		if (!isRecord(report)) return invalid();
		const { status, component, problem, gesture, line } = report;
		if (status === "passed" || status === "declined") {
			exact(report, "status");
			return pending.finish({ status });
		}
		exact(report, "status", "component", "problem", "gesture", ...("line" in report ? ["line"] : []));
		const bound = (x: unknown, min: number, max: number) => typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;
		if (status !== "failed" || typeof problem !== "string" ||
			!["syntax", "failed", "limit", "output", "unavailable", "event", "expectation"].includes(problem) ||
			!bound(component, 1, pluginAccess(pending.offer.bundle).scripts) || !bound(gesture, 0, 4) ||
			("line" in report && !bound(line, 1, 12000))) return invalid();
		if (problem === "event" || problem === "expectation") {
			const scripts: Block[] = [];
			const collect = (b: Block) => { if (b.kind === "component") scripts.push(b); b.children?.forEach(collect); };
			for (const widget of pending.offer.bundle.widgets) collect(widget.body);
			const steps = scripts[Number(component) - 1]?.scenario;
			if (!steps || !bound(gesture, 1, steps.length) || "line" in report) return invalid();
		}
		pending.finish({ status, component, problem, gesture, ...(line ? { line } : {}) });
	}
	exchange(agent: string, request: unknown, trialChanged: () => void = () => {}) {
		if (isRecord(request) && (request.action === "inspect_settings" || request.action === "propose_settings"))
			return this.execution.request(agent, request);
		if (isRecord(request) && request.action === "plugin_examples") {
			exact(request, "action", ...("changes" in request ? ["changes"] : []));
			return exampleList(request.changes);
		}
		if (isRecord(request) && request.action === "plugin_versions") {
			exact(request, "action");
			const saved = read(agent);
			// A model can select by id and version. Names, descriptions, source
			// code, control labels, operator choices and saved values stay local.
			return {
				catalog: (saved.catalog?.packages ?? []).map(({ id, version }) => ({ id, version })),
				history: historyVersions(saved).map(({ id, version }) => ({ id, version })),
			};
		}
		if (isRecord(request) && request.action === "manage_plugin") {
			exact(request, "action", "changes");
			return this.requestDecision(agent, request.changes, trialChanged);
		}
		if (isRecord(request) && (request.action === "check_plugin" || request.action === "test_plugin")) {
			// A dry run of the same version, ownership and composition checks.
			// It has no side effects and never evaluates guest JavaScript.
			exact(request, "action", "changes");
			const saved = read(agent);
			const pending = this.proposal?.revision === saved.revision ? this.proposal : undefined;
			const { design, id } = candidate(saved, pending, request.changes);
			const bundle = pluginBundle(design, id);
			if (request.action === "test_plugin") return this.askDecision(bundle, trialChanged);
			return { checked: true, id, version: bundle.version, widgets: bundle.widgets.length,
				access: pluginAccess(bundle), codeExecuted: false, proposalCreated: false };
		}
		return this.request(agent, request);
	}
	private sequence = 0;
	proposal?: Proposal;
	discard(sequence: unknown) {
		if (!this.proposal || this.proposal.sequence !== sequence) return conflict();
		this.proposal = undefined;
		this.expireDecision();
	}
	/** A reviewed local draft can become the starting point of the next edit.
	 * It lives only in this thread. The worker receives the outline as usual. */
	stage(agent: string, revision: unknown, sequence: unknown, draft: unknown) {
		const saved = read(agent);
		if (revision !== saved.revision || sequence !== (this.proposal?.sequence ?? 0)) return conflict();
		const design = validated(draft);
		this.proposal = { sequence: ++this.sequence, revision: saved.revision, design };
		this.expireDecision();
		return this.proposal;
	}
	request(agent: string, request: unknown) {
		if (!isRecord(request) || !(request.action === "inspect" || request.action === "propose" || request.action === "propose_plugin" || request.action === "propose_example" || request.action === "propose_version")) return invalid();
		const proposing = request.action !== "inspect";
		exact(request, "action", ...(proposing ? ["changes"] : []));
		const saved = read(agent);
		const pending = this.proposal?.revision === saved.revision ? this.proposal : undefined;
		const base = pending?.design ?? saved.active.design;
		let next = pending;
		if (proposing) {
			let choices: ProposedDesign & Pick<Proposal, "savedVersion">;
			if (request.action === "propose_version") {
				if (pending) throw new Error("Invalid compose_ui field: finish the pending preview before selecting a version");
				if (!isRecord(request.changes)) return invalid();
				exact(request.changes, "source", "id", "version");
				const { source, id, version } = request.changes;
				if (source !== "catalog" && source !== "history") return invalid();
				const item = savedPlugin(saved, source, id, version);
				choices = { design: selectVersion(base, item), savedVersion: source };
			} else if (request.action === "propose_plugin" || request.action === "propose_example") {
				const changes = request.action === "propose_example" ? exampleList(request.changes, true).example : request.changes;
				choices = { design: candidate(saved, pending, changes).design };
			} else choices = propose(base, pending, request.changes);
			this.proposal = next = { sequence: ++this.sequence, revision: saved.revision, ...choices };
			this.expireDecision();
		}
		const design = next?.design ?? base;
		const { placeholder, ...layout } = design.layout;
		const outline = (b: Block): object => ({
			kind: b.kind, key: b.key, preference: b.preference,
			...(b.preference && b.kind === "choice" ? { choices: b.items?.length } : {}),
			...(b.preference && b.kind === "slider" ? { min: b.min, max: b.max } : {}),
			first: b.first, port: b.port, entries: b.entries?.map(e => ({ widget: e.widget, conditional: !!e.when })),
			inputs: b.inputs, actions: b.actions, steps: b.scenario?.length, look: b.look, colors: b.colors, action: b.action, target: b.target, position: b.position, shortcut: b.shortcut ? true : undefined, children: b.children?.map(outline),
		});
		return {
			state: proposing || pending ? "preview awaiting user approval" : "active",
			...(next?.alternatives ? { variants: [next, ...next.alternatives].map((v, i) => ({ number: i + 1, name: v.name })) } : {}),
			layout, customPlaceholder: !!placeholder,
			...(design.composer ? { composer: design.composer } : {}),
			...(design.plugins ? { plugins: design.plugins.map(({ id, version, widgets, composer }) => ({ id, version, widgets, composer })) } : {}),
			widgets: design.widgets.map(({ id, slot, order, enabled, collapsed, chrome, colors, icon, pinned, scope, frame, body, computed, publish, adjustable, links, mount }) =>
				({ id, slot, order, enabled, collapsed, chrome, colors, icon, pinned, scope, frame, publish, adjustable, links, mount, computed: computed?.map(({ key, op }) => ({ key, op })), body: outline(body) })),
		};
	}
}
