// Only what the currently visible thread already draws. No DOM scraping or
// conversation contents, and no outbound data binding.
import { inputGrants, displayedDesign, enabledWidgets } from "../../extensions/shared/studio-design.ts";

export const facts = Object.create(null);
let listener;
// One page-wide breakpoint. Programs may read a Boolean with consent,
// never viewport measurements or a user-supplied media query.
const compact = typeof matchMedia === "function" ? matchMedia("(max-width: 719px)") : undefined;
export const narrowScreen = () => !!compact?.matches;
compact?.addEventListener?.("change", () => listener?.update());
export function observeStudio(events) { listener = events; }
let scheduled = false;
export function studioFacts(patch) {
	Object.assign(facts, patch);
	if (scheduled || !listener) return;
	scheduled = true;
	queueMicrotask(() => { scheduled = false; listener.update(); });
}
export function forgetStudioFacts() {
	// Never render a newly selected thread with the previous one's metrics
	// while waiting for the new session's snapshot.
	for (const key of Object.keys(facts)) delete facts[key];
	studioFacts({});
}
export function studioDraft(text, attachments) {
	if (!listener) return;
	studioFacts({ words: text.match(/\S+/gu)?.length ?? 0, characters: [...text].length, attachments });
}
export function studioThread(id, proposal) { listener?.select(id, proposal); }
export function studioTest(value) { listener?.test?.(value); }
export function studioExecution(value) { listener?.execution(value); }
export function studioRevision(revision) { listener?.refresh(revision); }

// A dismissed recommendation stays dismissed on replay in the same window.
// The draft identity follows a new conversation through its first send.
const dismissed = new WeakMap();
export function studioSuggestion(call, data) {
	if (!draft || typeof call !== "string" || !call.length || call.length > 256 || !data) return;
	const owner = draft;
	if (dismissed.get(owner)?.has(call)) return;
	return listener?.suggest?.(data, () => {
		if (!dismissed.has(owner)) dismissed.set(owner, new Set());
		const seen = dismissed.get(owner);
		seen.add(call);
		if (seen.size > 64) seen.delete(seen.values().next().value);
	});
}

// Widget inputs with scope "thread" follow the draft object that becomes
// the conversation on first send. Keep only an opaque identity, never the
// draft, and let discarded drafts take their private values with them.
let draft, temporary = new Map();
// The wizard may be closed for a notification or a change of conversation.
// Never make its free text part of a design, a proposal, or a saved setting.
const requests = new WeakMap();
export function creationPlan(clear = false) {
	const fresh = () => ({ kind: "custom", slot: "workshop", idea: "" });
	if (!draft) return fresh();
	if (clear || !requests.has(draft)) requests.set(draft, fresh());
	return requests.get(draft);
}
export function studioScope(owner) {
	if (draft === owner) return;
	draft = owner;
	listener?.switchDraft(temporary.size > 0);
}
export function localFields(design, grants = [], switches, modes) {
	const next = new Map();
	const available = new Set(enabledWidgets(displayedDesign(design, grants, switches, modes).widgets).map(w => w.id));
	for (const w of design.widgets) {
		if (w.scope !== "thread") continue;
		const controls = new Map();
		function visit(block) {
			if (block.key) controls.set(block.key, block);
			block.children?.forEach(visit);
		}
		visit(w.body);
		for (const [name, block] of controls) {
			const key = w.id + "." + name;
			const grant = inputGrants(w, design.widgets, block.inputs);
			// A move or palette change keeps the notes. Changing an input's
			// meaning, program or grants starts it fresh in every conversation.
			const owner = design.plugins?.find(p => p.widgets.includes(w.id))?.id;
			const active = block.kind === "component" && available.has(w.id);
			const id = JSON.stringify([block.kind, block.label, block.min, block.max, block.minutes, block.rest, block.rounds, block.items, block.script, block.actions, grant, owner, active]);
			const previous = temporary.get(key);
			next.set(key, previous?.id === id ? previous : { id, values: new WeakMap() });
		}
	}
	temporary = next;
}
export function localInputs(saved) {
	const owner = draft, controls = temporary;
	const values = { ...saved };
	for (const [key, field] of controls) {
		if (owner && field.values.has(owner)) values[key] = field.values.get(owner);
	}
	return {
		values,
		keep(key, value) {
			const field = controls.get(key);
			if (!field) return false;
			if (owner && owner === draft && controls === temporary) field.values.set(owner, value);
			return true;
		},
	};
}
