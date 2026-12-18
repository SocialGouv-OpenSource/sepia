/** The operator manages citations or explicitly recalls them on one text request. */
import type { BeforeAgentStartEvent, ExtensionAPI, ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import { chooseProject, projectPreview } from "./project-dialogs.ts";
import { localDecisions, prepareProject, type Linked, type ProjectChange } from "./project-memory.ts";
import { projectSources, type ProjectSources } from "./project-sources.ts";
import { chooseRecall, type Recall } from "./memory-recall.ts";
import { parsedAsPi } from "../permissions/json-file.ts";
import { ask, notify, type Dialogs } from "./dialogs.ts";
import { withPiLock } from "./pi-lock.ts";
import { joined, text as p, type Value } from "./presentation.ts";
import { readRegularBytes, withNoLeaseWait } from "./regular-file.ts";
import { strictParent, strictTask, strictWorker } from "./strict-control.ts";
import { prepareTaskMemory, readTaskMemory, type MemoryChange, type MemoryItem, type MemoryOwner } from "./task-memory.ts";
import { printable } from "./visible.ts";
import { tr } from "./words.ts";

type Session = ExtensionContext["sessionManager"];
type Source = { source: string; part: number; raw: string };
const labels = {
	decision: p("dialog.memoryDecision"),
	requirement: p("dialog.memoryRequirement"),
	evidence: p("dialog.memoryEvidence"),
};
const cancel = p("dialog.cancel"), close = p("dialog.memoryClose"), more = p("dialog.memoryMore");
const changed = p("dialog.memoryChanged"), badSpan = p("dialog.memoryBadSpan");
const refusal = {
	invalid: changed, conflict: changed, source: badSpan, limit: p("dialog.memoryLimit"),
	volatile: p("dialog.memoryVolatile"), uncertain: p("dialog.memoryUncertain"),
};

function quote(raw: string, limit: number): string {
	const clipped = raw.slice(0, limit).toWellFormed();
	return JSON.stringify(printable(clipped)) + (raw.length > limit ? "…" : "");
}

function describe(item: MemoryItem | Linked): Value {
	const { topic, kind, revision, source, part, start, end } = item;
	const citation = p("dialog.memoryItem", {
		topic, kind: labels[kind], revision, source, part, start, end,
		quote: item.status === "current" ? JSON.stringify(item.text) : p("dialog.memoryStale"),
	});
	return "project" in item ? p("dialog.projectCitation", { ...item.project, item: citation }) : citation;
}

// Keep one page of labels, newest first. Never display removed content, hidden
// reasoning, assistant messages, tool details or images as potential citations.
function* sources(branch: SessionEntry[], evidence: boolean): Generator<Source> {
	const edited = new Set<string>();
	for (let i = branch.length - 1; i >= 0; i--) {
		const entry = branch[i];
		if (entry.type === "context_edit") edited.add(entry.targetId);
		if (entry.type !== "message" || edited.has(entry.id)) continue;
		const m = entry.message;
		if (m.role !== "user" && m.role !== "toolResult") continue;
		if (evidence !== (m.role === "toolResult")) continue;
		if (m.role === "toolResult" && (m.isError !== false || typeof m.toolName !== "string"
			|| typeof m.toolCallId !== "string" || !/^[!-~]{1,256}$/.test(m.toolName) || !/^[!-~]{1,256}$/.test(m.toolCallId))) continue;
		const parts = typeof m.content === "string" && m.role === "user" ? [{ type: "text", text: m.content }] : m.content;
		if (!Array.isArray(parts)) continue;
		for (let part = 0; part < Math.min(parts.length, 256); part++) {
			const block = parts[part];
			if (block?.type !== "text") continue;
			const raw = block.text;
			if (typeof raw === "string" && raw.length <= 65536 && raw.trim()) yield { source: entry.id, part, raw };
		}
	}
}

async function cite(ui: Dialogs, session: Session, topic: string, op: "add" | "replace", warn: (error: Value) => void): Promise<MemoryChange | undefined> {
	const kindIndex = await ui.choose(p("dialog.memoryKind"), [cancel, labels.decision, labels.requirement, labels.evidence]);
	if (!kindIndex) return;
	const kind = (["decision", "requirement", "evidence"] as const)[kindIndex - 1];
	const evidence = kind === "evidence", candidates = sources(session.getBranch(), evidence);
	const heading = evidence ? p("dialog.memoryTools") : p("dialog.memoryUsers");
	let selected: Source | undefined, next = candidates.next();
	while (!next.done) {
		const page: Source[] = [];
		while (!next.done && page.length < 6) { page.push(next.value); next = candidates.next(); }
		const options: Value[] = [cancel, ...page.map(({ source, part, raw }) =>
			p("dialog.memorySource", { source, part, quote: quote(raw, 40) }))];
		if (!next.done) options.push(more);
		const choice = await ui.choose(heading, options);
		if (!choice) return;
		selected = page[choice - 1];
		if (selected) break;
	}
	if (!selected) { warn(p("dialog.memoryNone")); return; }
	const { source, part, raw } = selected;
	const whole = Buffer.byteLength(raw) <= 1024 && raw.isWellFormed() && printable(raw) === raw;
	const action = await ui.choose(p("dialog.memoryChoose", { source, part, size: raw.length, quote: quote(raw, 512) }),
		[cancel, ...(whole ? [p("dialog.memoryWhole")] : []), p("dialog.memoryPhrase"), p("dialog.memoryRange")]);
	if (!action) return;
	let start = 0, end = raw.length;
	const method = whole ? action : action + 1;
	if (method === 2) {
		const phrase = await ui.input(p("dialog.memoryMatch"));
		if (phrase === undefined) return;
		start = raw.indexOf(phrase);
		if (!phrase || start < 0 || raw.lastIndexOf(phrase) !== start) { warn(badSpan); return; }
		end = start + phrase.length;
	} else if (method === 3) {
		const offsets = await ui.input(p("dialog.memoryOffsets"));
		if (offsets === undefined) return;
		const match = /^(\d{1,5}) +(\d{1,5})$/.exec(offsets);
		if (!match) { warn(badSpan); return; }
		start = Number(match[1]); end = Number(match[2]);
	}
	return { op, topic, kind, source, part, start, end };
}

function projectChange(change: MemoryChange | ProjectChange): change is ProjectChange {
	return change.op === "publish" || change.op === "withdraw" || change.op === "link" || change.op === "unlink";
}

async function chooseChange(ui: Dialogs, session: Session, warn: (error: Value) => void, project?: ProjectSources):
	Promise<MemoryChange | ProjectChange | undefined> {
	const view = readTaskMemory(session);
	if (!view.ok) { warn(changed); return; }
	const { items } = view.value;
	const size = project ? 4 : 5;
	for (let offset = 0; ; offset += size) {
		const page = items.slice(offset, offset + size);
		const options: Value[] = [close, p("dialog.memoryAdd"), ...page.map(item => item.topic)];
		const hasMore = offset + page.length < items.length;
		if (hasMore) options.push(more);
		if (project) options.push(p("dialog.projectMenu"));
		const choice = await ui.choose(p("dialog.memoryTitle", { used: items.length }), options);
		if (!choice) return;
		if (choice === 1) {
			const name = await ui.input(p("dialog.memoryTopic"), p("dialog.memoryHint"));
			if (name === undefined) return;
			if (!/^[a-z][a-z0-9.-]{0,47}$/.test(name) || items.some(item => item.topic === name)) {
				warn(p("dialog.memoryInvalid")); return;
			}
			return cite(ui, session, name, "add", warn);
		}
		const item = page[choice - 2];
		if (!item) {
			if (project && choice === options.length - 1) return chooseProject(ui, session, project, describe, warn);
			if (hasMore) continue;
			return;
		}
		const decisions = project && localDecisions(session, project);
		const shared = decisions?.shared.includes(item.topic);
		const updated = shared || decisions?.linked.includes(item.topic);
		const heading = p("dialog.memoryCurrent", { item: describe(item) });
		const actions = [close, p("dialog.memoryEdit"), p("dialog.memoryRemove")];
		if (project && (shared || item.status === "current")) actions.push(shared ? p("dialog.projectStop") : p("dialog.projectShare"));
		const action = await ui.choose(updated ? joined([heading, p("dialog.projectRevise")], "\n\n") : heading, actions);
		if (action === 3 && project) return { op: shared ? "withdraw" : "publish", topic: item.topic };
		if (action === 1) return cite(ui, session, item.topic, "replace", warn);
		if (action === 2) return { op: "forget", topic: item.topic };
		return;
	}
}

// Compare records, not JSON whitespace. Read only the bounded local transcript,
// including sibling branches, and never render its contents in a diagnostic.
function matchesDisk(session: Session, file: string): boolean {
	const read = withNoLeaseWait(() => readRegularBytes(file, 64 << 20, { follow: false }));
	if (!("bytes" in read)) return false;
	const header = session.getHeader();
	if (!header || header.id !== session.getSessionId()) return false;
	const { bytes } = read, entries = session.getEntries();
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
	let index = -1;
	const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
	for (let at = bom ? 3 : 0; at < bytes.length;) {
		const next = bytes.indexOf(10, at);
		const line = decoder.decode(bytes.subarray(at, next === -1 ? bytes.length : next));
		at = next === -1 ? bytes.length : next + 1;
		if (!line.trim()) continue;
		const expected = index === -1 ? header : entries[index];
		// The session loader strips one BOM from the file. parsedAsPi would
		// also strip one from each record, so reject any remaining prefix.
		if (!expected || line.startsWith("\ufeff") || JSON.stringify(parsedAsPi(line)) !== JSON.stringify(expected)) return false;
		index++;
	}
	return index === entries.length;
}

export function installMemoryCommand(pi: ExtensionAPI, ready: (ctx: ExtensionContext) => boolean) {
	let busy = false, epoch = 0;
	// Issued only by an explicit prompt, live for its first context projection.
	// Keep no session-global default and never add the quote to Pi's user input.
	// Pinned Pi carries a text prompt's empty images array by identity from
	// input to before_agent_start. Two concurrent prompts with equal text
	// must never be able to consume each other's confirmation.
	const pending = new WeakMap<object, { choice: Recall; generation: number }>();
	type Projection = { choice: Recall; generation: number };
	let starting: Projection | undefined, active: Projection | undefined;
	const invalidate = () => { epoch++; };
	let projected = false;
	const settle = () => { invalidate(); starting = active = undefined; projected = false; };
	const idleOwner = (ctx: ExtensionContext) => ctx.isIdle() && !ctx.hasPendingMessages() && ready(ctx);
	const writer = (session: Session, broker: boolean) => {
		const header = session.getHeader();
		if (!header || Reflect.get(header, Symbol.for("sepia.sessionWriter.v1")) !== (broker ? "broker" : "local")) return;
		return header;
	};
	pi.on("session_start", settle);
	pi.on("session_before_switch", invalidate);
	pi.on("session_before_fork", invalidate);
	pi.on("session_before_tree", invalidate);
	pi.on("session_tree", invalidate);
	pi.on("session_before_compact", invalidate);
	pi.on("session_compact", invalidate);
	pi.on("session_shutdown", settle);
	pi.on("model_select", invalidate);
	pi.on("thinking_level_select", invalidate);
	pi.on("agent_settled", settle);
	pi.on("input", async (event, ctx) => {
		invalidate();
		if (!event?.text || !/^@memory(?:\s|$)/.test(event.text)) return;
		const stop = (why: Value) => {
			try { if (ctx.hasUI) notify(ctx, why, "warning"); } catch { /* Never submit on a display error. */ }
			return { action: "handled" as const };
		};
		const refused = p("dialog.recallUnavailable");
		if (busy || !ctx.hasUI) return stop(refused);
		busy = true;
		try {
			const generation = epoch, session = ctx.sessionManager, file = session.getSessionFile();
			const broker = process.env.SEPIA_SESSION_STORAGE === "broker", header = writer(session, broker);
			if (!file || !header
				|| strictTask() || broker !== strictWorker() || (broker && strictParent() !== null)) return stop(refused);
			const current = () => epoch === generation && idleOwner(ctx);
			const matches = () => {
				const latest = Reflect.get(writer(session, broker) ?? {}, Symbol.for("sepia.sessionCurrent.v1"));
				return typeof latest === "function" && latest(file);
			};
			const choice = await chooseRecall(event, ctx, current, matches, describe);
			if (!choice) return stop(p("dialog.recallCancelled"));
			if (choice === "empty") return stop(p("dialog.recallEmpty"));
			if (!current() || !choice.accepts(ctx)) return stop(refused);
			const images: [] = [];
			pending.set(images, { choice, generation });
			return { action: "transform", text: choice.prompt, images };
		} catch { return stop(refused); }
		finally { busy = false; }
	});
	function preflight(event: BeforeAgentStartEvent, ctx: ExtensionContext): boolean {
		const ticket = event.messageType === "user" && event.images && pending.get(event.images);
		const generation = epoch;
		settle();
		if (!ticket || event.messageType !== "user" || !event.images) return true;
		pending.delete(event.images);
		if (ticket.generation === generation && event.prompt === ticket.choice.prompt && !event.images.length && ticket.choice.accepts(ctx)) {
			starting = { choice: ticket.choice, generation: epoch };
			return true;
		}
		ctx.abort();
		notify(ctx, p("dialog.recallStopped"), "warning");
		return false;
	}
	pi.on("agent_start", () => {
		active = starting;
		starting = undefined;
		// Invalidate outstanding dialogs even when this is an ordinary run.
		if (!active) invalidate();
	});
	pi.on("context", (event, ctx) => {
		const choice = active;
		active = undefined;
		if (!choice) return;
		try {
			const messages = choice.generation === epoch && choice.choice.project(ctx, event.messages);
			if (messages) { projected = true; return { messages }; }
		} catch { /* A missing or unreadable source also revokes recall. */ }
		ctx.abort();
		notify(ctx, p("dialog.recallStopped"), "warning");
	});
	pi.on("message_end", (event, ctx) => {
		if (!projected || event.message.role !== "assistant") return;
		projected = false;
		// Session retries run the context hook again without a fresh approval.
		if (event.message.stopReason === "error") ctx.abort();
	});
	pi.registerCommand("memory", {
		description: tr("ext.memoryDescription"),
		handler: async (args, ctx) => {
			const warn = (error: Value) => notify(ctx, error, "warning");
			const idle = () => idleOwner(ctx);
			const broker = process.env.SEPIA_SESSION_STORAGE === "broker";
			if (args.trim() || busy || !ctx.hasUI || (ctx.mode !== "rpc" && ctx.mode !== "tui") || !idle()
				|| strictTask() || broker !== strictWorker() || (broker && strictParent() !== null)) {
				warn(p("dialog.memoryBusy")); return;
			}
			busy = true;
			let writing = false;
			try {
				const session = ctx.sessionManager;
				const id = session.getSessionId(), file = session.getSessionFile(), leaf = session.getLeafId(), generation = epoch;
				const current = () => generation === epoch && idle() && session.getSessionId() === id && session.getSessionFile() === file;
				const check = () => { if (!current() || session.getLeafId() !== leaf) throw new Error("Session changed"); };
				await ask(ctx, async dialogs => {
					check();
					const ui: Dialogs = {
						...dialogs,
						async choose(...args) { check(); const answer = await dialogs.choose(...args); check(); return answer; },
						async input(...args) { check(); const answer = await dialogs.input(...args); check(); return answer; },
					};
					const project = writer(session, broker) ? projectSources(session, broker) : undefined;
					const change = await chooseChange(ui, session, warn, project);
					if (!change) return;
					check();
					if (!file) { warn(refusal.volatile); return; }
					if (!writer(session, broker)) {
						warn(p("dialog.memoryReadOnly")); return;
					}
					// The strict supervisor already owns the transcript. Else serialize
					// operators for the two short checks, never across human input.
					const underLease = async <T>(run: (owner: () => MemoryOwner | undefined) => T): Promise<T> => {
						const held = () => {
							check();
							if (!broker && !matchesDisk(session, file)) throw new Error("Transcript changed");
							const owner = { session, writer: pi };
							let live = true;
							try { return run(() => live && current() ? owner : undefined); }
							finally { live = false; }
						};
						return broker ? held() : withPiLock(file, target => {
							if (target !== file) throw new Error("Noncanonical transcript");
							return held();
						}, { waitMs: 0 });
					};
					if (projectChange(change)) {
						if (!project) { warn(changed); return; }
						const unavailable = p("dialog.projectUnavailable");
						const preview = await underLease(owner => prepareProject(owner, project, change));
						if (!preview.ok) { warn(unavailable); return; }
						const remove = change.op === "unlink" || change.op === "withdraw";
						const approval = await ui.choose(projectPreview(preview.value, describe),
							[cancel, remove ? p("dialog.memoryRemove") : p("dialog.memorySave")]);
						if (approval !== 1) return;
						const saved = await underLease(owner => {
							const active = projectSources(session, broker);
							if (!active || active.self !== project.self) throw new Error("Project changed");
							const plan = prepareProject(owner, active, change);
							if (!plan.ok || JSON.stringify(plan.value) !== JSON.stringify(preview.value)) return;
							writing = true;
							const result = plan.value.confirm();
							if (result.ok && !broker && !matchesDisk(session, file)) throw new Error("Unconfirmed save");
							return result;
						});
						if (!saved?.ok) warn(saved?.reason === "uncertain" ? refusal.uncertain : unavailable);
						else notify(ctx, p("dialog.projectSaved"));
						return;
					}
					const preview = await underLease(owner => prepareTaskMemory(owner, change));
					if (!preview.ok) { warn(refusal[preview.reason]); return; }
					const { before, after } = preview.value;
					const title = !after ? p("dialog.memoryDeletion", { item: describe(before!) })
						: !before ? p("dialog.memoryNew", { item: describe(after) })
						: p("dialog.memoryReplacement", { before: describe(before), after: describe(after) });
					const choice = await ui.choose(title, [cancel, after ? p("dialog.memorySave") : p("dialog.memoryRemove")]);
					if (choice !== 1) return;
					const result = await underLease(owner => {
						const fresh = prepareTaskMemory(owner, change);
						if (!fresh.ok) return fresh;
						if (JSON.stringify(fresh.value) !== JSON.stringify(preview.value)) throw new Error("Preview changed");
						writing = true;
						const saved = fresh.value.confirm();
						if (saved.ok && !broker && !matchesDisk(session, file)) throw new Error("Unconfirmed save");
						return saved;
					});
					if (!result.ok) { warn(refusal[result.reason]); return; }
					notify(ctx, after ? p("dialog.memorySaved") : p("dialog.memoryDeleted"));
				});
			} catch { warn(writing ? refusal.uncertain : changed); }
			finally { busy = false; }
		},
	});
	return preflight;
}
