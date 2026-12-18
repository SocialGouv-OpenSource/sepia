/** Optional, one-request projection. Never append a recall message to Pi's history. */
import type { ContextEvent, ExtensionContext, InputEvent } from "@earendil-works/pi-coding-agent";
import { recallPrefix, recallSuffix } from "./recall-options.ts";
import { offlineView, PROJECT_ENTRY, projectView, type Linked } from "./project-memory.ts";
import { projectSources } from "./project-sources.ts";
import { ask, notify } from "./dialogs.ts";
import { joined, text as p, type Value } from "./presentation.ts";
import { readTaskMemory, type MemoryItem } from "./task-memory.ts";
import { printable } from "./visible.ts";

type Citation = Extract<MemoryItem, { status: "current" }> | Linked;
type Session = ExtensionContext["sessionManager"];
const cancel = p("dialog.cancel");
const limits = [1024, 2048, 4096];
const envelope = (items: Citation[]) => recallPrefix + JSON.stringify(items) + recallSuffix;

// Lexical ranking changes the order, never the selection. Bound the work on a
// long prompt and keep all current topics accessible even with zero overlap.
function terms(text: string): Set<string> {
	return new Set(text.slice(0, 4096).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(s => s.length >= 2));
}
function eligible(session: Session, ctx?: ExtensionContext, selected?: Citation[]) {
	if (!session.getBranch().some(entry => entry.type === "custom" && entry.customType === PROJECT_ENTRY)) return readTaskMemory(session);
	const project = projectSources(session, process.env.SEPIA_SESSION_STORAGE === "broker");
	if (!project) {
		const value = offlineView(session);
		if (ctx && value.blocked) notify(ctx, p("dialog.projectBlocked"), "warning");
		return { ok: true as const, value };
	}
	const value = projectView(session, project, selected && new Set(selected.map(item => item.topic)));
	if (ctx && value.links.some(link => link.status !== "current")) notify(ctx, p("dialog.projectBlocked"), "warning");
	return { ok: true as const, value };
}

function ranked(session: Session, prompt: string, ctx: ExtensionContext) {
	const view = eligible(session, ctx);
	if (!view.ok) throw new Error("Invalid memory");
	const query = terms(prompt);
	const score = (text: string) => [...terms(text)].filter(word => query.has(word)).length;
	const items: readonly MemoryItem[] = view.value.items;
	const current = items.filter((item): item is Citation => item.status === "current");
	return current.map(item => ({ item, score: 3 * score(item.topic) + score(item.text) }))
		.sort((a, b) => b.score - a.score || b.item.revision - a.item.revision).map(row => row.item);
}

export interface Recall {
	prompt: string;
	accepts(ctx: ExtensionContext): boolean;
	project(ctx: ExtensionContext, messages: ContextEvent["messages"]): ContextEvent["messages"] | undefined;
}

function plain(message: ContextEvent["messages"][number], prompt: string) {
	return message.role === "user" && Array.isArray(message.content) && message.content.length === 1
		&& message.content[0].type === "text" && message.content[0].text === prompt;
}

export async function chooseRecall(event: InputEvent, ctx: ExtensionContext, current: () => boolean,
	matches: () => boolean, describe: (item: MemoryItem) => Value): Promise<Recall | "empty" | undefined> {
	const prompt = event.text.slice("@memory".length).trimStart();
	const session = ctx.sessionManager, leaf = session.getLeafId(), file = session.getSessionFile(), id = session.getSessionId();
	const model = ctx.model;
	if (!leaf || !file || !model || model.api === "pi-virtual" || !prompt || prompt.startsWith("/") || event.images?.length
		|| event.streamingBehavior || !((ctx.mode === "tui" && event.source === "interactive") || (ctx.mode === "rpc" && event.source === "rpc"))) {
		throw new Error("Interactive text required");
	}
	const target = model.provider + "/" + model.id;
	const same = (live: ExtensionContext) => live.sessionManager === session && session.getSessionId() === id
		&& session.getSessionFile() === file && live.model === model && model.provider + "/" + model.id === target;
	const check = () => {
		if (!current() || !same(ctx) || session.getLeafId() !== leaf) throw new Error("Changed request");
	};
	check();
	const order = ranked(session, prompt, ctx);
	const available = [...order];
	if (!available.length) return "empty";
	if (!matches()) throw new Error("Changed transcript");
	return ask(ctx, async ui => {
		check();
		const budget = await ui.choose(p("dialog.recallBudget"), [cancel, ...limits.map(bytes => p("dialog.recallBytes", { bytes }))]);
		if (!budget) return;
		let limit = limits[budget - 1];
		const selected: Citation[] = [];
		let offset = 0;
		while (available.length && selected.length < 5) {
			check();
			const page = available.slice(offset, offset + 4);
			const options = [cancel, ...(selected.length ? [p("dialog.recallPreview")] : []),
				...page.map(item => "project" in item ? p("dialog.projectOrigin", { topic: item.topic }) : item.topic)];
			const undo = options.length;
			if (selected.length) options.push(p("dialog.recallUndo"));
			if (offset + page.length < available.length) options.push(p("dialog.memoryMore"));
			const used = selected.length ? Buffer.byteLength(envelope(selected)) : 0;
			const choice = await ui.choose(p("dialog.recallSelect", { count: selected.length, used, limit }), options);
			if (!choice) return;
			if (selected.length && choice === 1) break;
			if (selected.length && choice === undo) {
				available.push(selected.pop()!);
				available.sort((a, b) => order.indexOf(a) - order.indexOf(b));
				offset = 0;
				continue;
			}
			const index = choice - (selected.length ? 2 : 1);
			if (!page[index]) { offset += page.length; continue; }
			const bytes = Buffer.byteLength(envelope([...selected, page[index]]));
			if (bytes > limit) {
				check();
				const higher = limits.filter(n => n >= bytes);
				const correction = await ui.choose(p("dialog.recallLarge", { bytes, limit }),
					[cancel, p("dialog.recallBack"), ...higher.map(n => p("dialog.recallBytes", { bytes: n }))]);
				if (!correction) return;
				if (correction === 1) continue;
				limit = higher[correction - 2];
			}
			selected.push(...available.splice(offset + index, 1));
			offset = 0;
		}
		check();
		const block = envelope(selected);
		const preview = p("dialog.recallConfirm", {
			target: printable(target), question: JSON.stringify(printable(prompt.slice(0, 200).toWellFormed())) + (prompt.length > 200 ? "…" : ""),
			bytes: Buffer.byteLength(block), limit, quotes: joined(selected.map(describe), "\n\n"),
		});
		if (await ui.choose(preview, [cancel, p("dialog.recallSend")]) !== 1) return;
		const fresh = () => {
			const view = eligible(session, undefined, selected);
			return view.ok && selected.every(item => view.value.items.some(entry => JSON.stringify(entry) === JSON.stringify(item)))
				&& matches() && (!("current" in view.value) || view.value.current());
		};
		check();
		if (!fresh()) throw new Error("Changed citation");
		return {
			prompt,
			accepts: live => same(live) && session.getLeafId() === leaf,
			project(live, messages) {
				if (!same(live) || live.hasPendingMessages()) return;
				// Pi persists the user message before the first context hook. A
				// workflow may append its own records or add its playbook after it.
				const branch = session.getBranch(), at = branch.findIndex(entry => entry.id === leaf);
				if (at < 0) return;
				const requests = branch.slice(at + 1).filter(entry => entry.type === "message" && entry.message.role === "user");
				const request = requests[0];
				if (requests.length !== 1 || request.type !== "message" || !plain(request.message, prompt)) return;
				const index = messages.findLastIndex(message => message.role === "user");
				const user = messages[index];
				if (!user || user.role !== "user" || !plain(user, prompt) || user.timestamp !== request.message.timestamp || !fresh()) return;
				const projected = { ...user, content: [{ type: "text" as const, text: block }, { type: "text" as const, text: prompt }] };
				// The pinned stream adapter excludes this projection from cache
				// warming and retries. The symbol never goes over the wire.
				Object.defineProperty(projected, Symbol.for("sepia.memoryRecall.v1"), { value: true });
				return messages.with(index, projected);
			},
		};
	});
}
