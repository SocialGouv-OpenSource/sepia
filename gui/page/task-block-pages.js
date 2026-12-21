// An operator reads one view of one task file at a time. The supervisor
// validates native pages. Here we join them to what this picker showed and
// what its operator picked. No path, partner or diff goes back to the host.
const fileID = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const slot = value => typeof value === "string" && /^task-[a-f0-9]{59}$/.test(value);
const taskID = value => typeof value === "string" && /^t[1-9]\d{0,2}$/.test(value) && Number(value.slice(1)) <= 128;
const empty = list => Array.isArray(list) && list.length === 0;
const bounded = (n, limit = 65536) => Number.isSafeInteger(n) && n >= 0 && n <= limit;
const sequence = ids => Array.isArray(ids) && ids.length > 0 && ids.length <= 128 &&
	ids.every((n, i) => bounded(n, 65535) && !Object.is(n, -0) && (i === 0 || n > ids[i - 1]));
const requirePage = valid => { if (!valid) throw new Error("task.blocks.invalid"); };

/** A conflict with the *whole* proposal can leave independent blocks.
 * An existing installation can only be changed through its own view. */
export function blockOptions(record, answer, row) {
	const { native: id, task } = record;
	// A fresh review can observe archival after inspection. Only move forward
	// to an archive of this exact native slot, never to a different attempt.
	const attempt = answer.task;
	const newlyArchived = !record.archive && record.phase === "settled" && typeof attempt === "string" &&
		attempt.startsWith(id + ".") && fileID(attempt.slice(id.length + 1));
	const { project } = answer;
	const { id: file, path, kind, competingTask: other } = row;
	if (record.publication !== "confirmed" || record.outcome !== "completed" || !["settled", "archived"].includes(record.phase) ||
		!slot(id) || !taskID(task) || answer.version !== 1 || (attempt !== (record.archive || id) && !newlyArchived) ||
		answer.status !== "review" || !empty(answer.completed) || typeof project !== "string" || !project.startsWith("/") ||
		typeof answer.revision !== "string" || !/^[a-f0-9]{64}(?:[a-f0-9]{32})?$/.test(answer.revision) ||
		!fileID(file) || !path || typeof path !== "string" || !["add", "delete", "modify"].includes(kind) ||
		!["apply", "preview", "conflict", "blocks"].includes(row.state) || row.pendingBlocks !== undefined) return [];
	const installed = row.state === "blocks";
	if (installed ? !sequence(row.appliedBlocks) || !["file", "merge"].includes(row.blockMode)
		: row.appliedBlocks !== undefined || row.blockMode !== undefined || row.lastAction === "apply") return [];
	const active = installed ? [...row.appliedBlocks] : [];
	const base = { id, task, attempt, project, file, path, kind, active, other };
	const options = [];
	if (row.blockMode !== "merge") options.push({ ...base, merged: false });
	if (row.blockMode !== "file" && taskID(other) && other !== task) options.push({ ...base, merged: true });
	return options;
}

const projectStates = new Set(["unchanged", "compatible", "already-present", "conflict", "unavailable"]);
const reasons = new Set(["overlap", "different-base", "add-add", "delete-modify", "ambiguous", "coarse", "capacity"]);
const samePeer = (a, b) => b === undefined ? a === undefined : a?.task === b.task && a?.id === b.id && a?.file === b.file;
const inScope = (target, report) => report?.version === 1 && report.task === target.attempt &&
	report.project === target.project && empty(report.changes) && report.uncertain === undefined;
const inverse = kind => kind === "add" ? "delete" : kind === "delete" ? "add" : kind;

function checkMerge(page) {
	const m = page.merge;
	requirePage(Array.isArray(m?.conflicts));
	if (m.status === "clean") {
		requirePage(m.reason === undefined && m.conflictCount === 0 && empty(m.conflicts));
		return;
	}
	requirePage(m.status === "conflict" && reasons.has(m.reason) && page.projectState === "not-checked" &&
		page.total === 0 && page.header === "" && empty(page.blocks) && page.next === undefined);
	requirePage(bounded(m.conflictCount, 131072) && m.conflictCount > 0 && (m.reason === "overlap"
		? m.conflicts.length === Math.min(m.conflictCount, 128) && m.conflicts.every(c =>
			bounded(c.primary, 65535) && bounded(c.peer, 65535) && bounded(c.baseStart) && bounded(c.baseLines) && c.baseStart + c.baseLines <= 65536)
		: m.conflictCount === 1 && empty(m.conflicts)));
}

const encoder = new TextEncoder();
const coordinates = b => [b.index, b.bytes, b.baseStart, b.baseLines, b.resultStart, b.resultLines, b.source];
const cursorPattern = /^p1\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,7})\.[a-f0-9]{96}$/;

// Only a cursor and the coordinates of a split block survive a page turn.
// Cursor indices count the selection. Block labels remain proposal indices.
function continuation(page, start, merged, plan) {
	let { ordinal, offset, split, lead } = start;
	let size = 0;
	for (const b of page.blocks) {
		requirePage(ordinal < page.total && b.index === (plan ? plan.ids[ordinal] : ordinal) && b.offset === offset);
		requirePage(bounded(b.baseStart) && bounded(b.baseLines) && b.baseStart + b.baseLines <= 65536 &&
			bounded(b.resultStart) && bounded(b.resultLines) && b.resultStart + b.resultLines <= 65536 && b.baseLines + b.resultLines > 0);
		requirePage(merged ? ["primary", "peer", "both"].includes(b.source) : b.source === undefined);
		if (split) requirePage(coordinates(b).every((n, i) => n === split[i]));
		if (plan) {
			const chosen = plan.selected.get(b.index);
			requirePage(chosen.source === b.source && b.baseLines === (plan.undo ? chosen.resultLines : chosen.baseLines) &&
				b.resultLines === (plan.undo ? chosen.baseLines : chosen.resultLines));
		}
		requirePage(typeof b.text === "string" && b.text.length > 0 && b.text.length <= 65536 && !/[\uD800-\uDFFF]/u.test(b.text) && bounded(b.bytes, 16 << 20));
		const length = encoder.encode(b.text).length;
		offset += length;
		size += length;
		requirePage(size <= 65536 && offset <= b.bytes);
		if (offset === b.bytes) {
			ordinal++;
			offset = 0;
			split = lead = undefined;
		} else {
			requirePage(b === page.blocks.at(-1));
			split = coordinates(b);
			// A continuation may start with a literal + or - inside a line.
			const at = b.text.lastIndexOf("\n") + 1;
			lead = at > 0 || !lead ? b.text[at] : lead;
		}
	}
	if (ordinal === page.total) {
		requirePage(page.next === undefined);
		return;
	}
	requirePage(typeof page.next === "string" && cursorPattern.test(page.next) && page.next.startsWith("p1." + ordinal + "." + offset + "."));
	return { cursor: page.next, ordinal, offset, split, lead };
}

/** Freeze the operator's choice independently of the visible checkboxes.
 * Keep just enough of each chosen block to recognise its plan. */
export function selection(target, preview, undo, chosen) {
	const ids = [...chosen.keys()].sort((a, b) => a - b);
	requirePage(sequence(ids) && ids.every(id => id < preview.total && target.active.includes(id) === undo));
	requirePage(undo || ids.length + target.active.length <= 128);
	return { ids, selected: new Map(chosen), undo, peer: preview.peer };
}

// The two revision families for a plan are deliberately different. Its
// intermediate pages cannot grant a write. Each turn, including a return
// to an earlier page, re-reads through the original cursor chain.
export function blockReader(target, request, plan) {
	const { merged, id, file, path } = target;
	const operation = merged ? "merged-blocks" : "blocks";
	const view = plan ? (plan.undo ? "undo-" : "") + operation : merged ? "merge" : "project";
	const kind = plan?.undo ? inverse(target.kind) : target.kind;
	const identity = { id, file, ...(plan ? { blocks: plan.ids } : {}) };
	const trail = [{ ordinal: 0, offset: 0 }];
	let position = -1, first, finalRevision, current;
	let sent = false;
	return async at => {
		requirePage(!sent && Number.isInteger(at) && trail[at] && Math.abs(position - at) === 1);
		current = undefined;
		const start = trail[at];
		const report = await request({ action: "review", ...identity, view, ...(start.cursor ? { cursor: start.cursor } : {}) });
		requirePage(inScope(target, report) && report.status === (plan ? "plan" : "preview") && empty(report.completed));
		const { peer, preview: p, revision } = report;
		requirePage(merged ? peer?.task === target.other && slot(peer.id) && peer.id !== id && fileID(peer.file) : peer === undefined);
		if (plan) requirePage(samePeer(peer, plan.peer));
		requirePage(p?.mode === view && p.confirm === undefined && p.path === path && p.file === file && p.kind === kind && bounded(p.total) &&
			typeof p.coarse === "boolean" && Array.isArray(p.blocks) && p.blocks.length <= 128);
		if (view === "merge") checkMerge(p);
		else requirePage(p.merge === undefined);
		const conflict = p.merge?.status === "conflict";
		if (!conflict) {
			requirePage(plan ? p.total === plan.ids.length && p.projectState === undefined :
				projectStates.has(p.projectState) && target.active.every(n => n < p.total));
			const before = kind === "add" ? "/dev/null" : "a/" + path;
			const after = kind === "delete" ? "/dev/null" : "b/" + path;
			requirePage(p.header === "--- " + before + "\n+++ " + after + "\n");
		}
		requirePage(p.blocks.length || (p.total === 0 && at === 0));
		const next = continuation(p, start, merged, plan);
		const final = plan && !next;
		const pattern = !plan ? /^preview-v1-[a-f0-9]{96}$/ : final ? /^blocks-v1-[a-f0-9]{96}$/ : /^block-page-v1-[a-f0-9]{96}$/;
		requirePage(typeof revision === "string" && pattern.test(revision));
		if (first) {
			requirePage(p.total === first.total && p.coarse === first.coarse && p.projectState === first.state && samePeer(peer, first.peer));
			if (!final) requirePage(revision === first.revision);
		} else first = { total: p.total, coarse: p.coarse, state: p.projectState, peer, revision };
		if (at + 1 < trail.length) requirePage(next?.cursor === trail[at + 1].cursor);
		else if (next) trail.push(next);
		position = at;
		const page = { ...p, peer, at, lead: start.lead };
		if (!final) return page;
		requirePage(!finalRevision || revision === finalRevision);
		finalRevision = revision;
		// The write closure comes only from the last page. A different page
		// or a second call cannot reuse it, even if the request was lost.
		current = page;
		page.confirm = async () => {
			requirePage(!sent && current === page);
			sent = true;
			const result = await request({ action: plan.undo ? "undo" : "apply", ...identity, view: operation, revision, confirm: true });
			return inScope(target, result) && result.status === "complete" && result.revision === revision &&
				samePeer(peer, result.peer) && result.preview === undefined && Array.isArray(result.completed) &&
				result.completed.length === 1 && result.completed[0] === file;
		};
		return page;
	};
}
