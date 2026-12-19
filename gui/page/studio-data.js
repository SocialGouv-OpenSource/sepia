// Only what the currently visible thread already draws. No DOM scraping or
// conversation contents, and no outbound data binding.
export const facts = Object.create(null);
let listener;
export function observeStudio(events) { listener = events; }
let scheduled = false;
export function studioFacts(patch) {
	Object.assign(facts, patch);
	if (scheduled || !listener) return;
	scheduled = true;
	queueMicrotask(() => { scheduled = false; listener.update(); });
}
export function studioDraft(text, attachments) {
	if (!listener) return;
	studioFacts({ words: text.match(/\S+/gu)?.length ?? 0, characters: [...text].length, attachments });
}
export function studioThread(id, proposal) { listener?.select(id, proposal); }
export function studioExecution(value) { listener?.execution(value); }
export function studioRevision(revision) { listener?.refresh(revision); }
