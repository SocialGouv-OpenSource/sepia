/** Shared planning state. Claims fence bookkeeping, never filesystem effects or replay. */
import { randomUUID } from "node:crypto";
import { printable } from "./visible.ts";

export const TASK_LIMIT = 128;
export const TASK_PAGE = 4;
export interface SharedTask {
	id: string; title: string; detail: string; dependsOn: string[];
	status: "pending" | "claimed" | "completed" | "interrupted";
	owner?: string; claim?: string; result?: string;
}
export interface TaskBoard { revision: number; tasks: SharedTask[] }
export type TaskAction = { action: "list"; offset?: number; revision?: number; runId?: string } | { action: "create"; title: string; detail?: string; dependsOn?: string[] }
	| { action: "claim"; id: string } | { action: "complete"; id: string; claim: string; result: string };
export interface TaskReply { runId?: string; revision: number; total: number; tasks: SharedTask[]; next?: number }
const integer = (v: unknown, min: number, max: number): v is number => Number.isSafeInteger(v) && Number(v) >= min && Number(v) <= max;
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const taskId = (v: unknown): v is string => typeof v === "string" && /^t[1-9][0-9]{0,2}$/.test(v) && Number(v.slice(1)) <= TASK_LIMIT;
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const clean = (s: string, max: number) => printable(s.replace(/[\r\n]/g, " ")).slice(0, max);
export function validTaskAction(value: unknown): value is TaskAction {
	if (!value || typeof value !== "object") return false;
	const v = value as TaskAction;
	switch (v.action) {
		case "list": return (v.offset === undefined || integer(v.offset, 0, TASK_LIMIT)) && (v.revision === undefined || integer(v.revision, 0, 100_000)) && (v.runId === undefined || uuid(v.runId)) && (!(v.offset && v.offset > 0) || (v.revision !== undefined && v.runId !== undefined));
		case "create": return text(v.title, 160) && !!v.title.trim() && (v.detail === undefined || text(v.detail, 512))
			&& (v.dependsOn === undefined || (Array.isArray(v.dependsOn) && v.dependsOn.length <= 8 && v.dependsOn.every(taskId) && new Set(v.dependsOn).size === v.dependsOn.length));
		case "claim": return taskId(v.id);
		case "complete": return taskId(v.id) && uuid(v.claim) && text(v.result, 512) && !!v.result.trim();
		default: return false;
	}
}
function validTask(value: unknown): value is SharedTask {
	if (!value || typeof value !== "object") return false;
	const t = value as SharedTask;
	return taskId(t.id) && text(t.title, 160) && !!t.title.trim() && text(t.detail, 512)
		&& Array.isArray(t.dependsOn) && t.dependsOn.length <= 8 && t.dependsOn.every(taskId) && new Set(t.dependsOn).size === t.dependsOn.length
		&& ["pending", "claimed", "completed", "interrupted"].includes(t.status)
		&& (t.owner === undefined || t.owner === "lead" || uuid(t.owner)) && (t.claim === undefined || uuid(t.claim))
		&& (t.result === undefined || text(t.result, 512))
		&& (t.status === "pending" ? t.owner === undefined && t.claim === undefined && t.result === undefined : t.owner !== undefined && t.claim !== undefined)
		&& (t.status === "completed" ? !!t.result?.trim() : t.result === undefined);
}
/** Creation-order dependencies make cycles impossible, including in an imported observation. */
export function restoredTaskBoard(value: unknown, actors: ReadonlySet<string>, interrupted = true): TaskBoard | undefined {
	if (!value || typeof value !== "object") return;
	const b = value as TaskBoard;
	if (!integer(b.revision, 0, 100_000) || !Array.isArray(b.tasks) || b.tasks.length > TASK_LIMIT || b.revision < b.tasks.length) return;
	const tasks: SharedTask[] = [];
	for (const raw of b.tasks) {
		if (!validTask(raw) || raw.id !== `t${tasks.length + 1}` || raw.dependsOn.some(id => !tasks.some(t => t.id === id)) || (raw.owner !== undefined && !actors.has(raw.owner))) return;
		if (raw.status !== "pending" && raw.dependsOn.some(id => tasks.find(t => t.id === id)?.status !== "completed")) return;
		tasks.push({ id: raw.id, title: clean(raw.title, 160), detail: clean(raw.detail, 512), dependsOn: [...raw.dependsOn], status: interrupted && raw.status === "claimed" ? "interrupted" : raw.status,
			...(raw.owner !== undefined ? { owner: raw.owner, claim: raw.claim } : {}), ...(raw.result !== undefined ? { result: clean(raw.result, 512) } : {}) });
	}
	return { revision: b.revision, tasks };
}
export function validTaskReply(value: unknown): value is TaskReply {
	if (!value || typeof value !== "object") return false;
	const v = value as TaskReply;
	return (v.runId === undefined || uuid(v.runId)) && integer(v.revision, 0, 100_000) && integer(v.total, 0, TASK_LIMIT) && Array.isArray(v.tasks) && v.tasks.length <= TASK_PAGE && v.tasks.length <= v.total && v.tasks.every(validTask)
		&& (v.next === undefined || integer(v.next, 1, v.total));
}
export function taskReply(board: TaskBoard, tasks: SharedTask[], next?: number): TaskReply {
	return structuredClone({ revision: board.revision, total: board.tasks.length, tasks, ...(next === undefined ? {} : { next }) });
}
/** Called synchronously by the single root owner, before publication and acknowledgement. */
export function changeTask(board: TaskBoard, actor: string, action: TaskAction): TaskReply | undefined {
	if (!validTaskAction(action)) return;
	if (action.action === "list") {
		if (action.revision !== undefined && action.revision !== board.revision) return;
		const offset = action.offset ?? 0; let end = offset;
		while (end < Math.min(offset + TASK_PAGE, board.tasks.length) && Buffer.byteLength(JSON.stringify(taskReply(board, board.tasks.slice(offset, end + 1), end + 1))) <= 12_288) end++;
		return taskReply(board, board.tasks.slice(offset, end), end < board.tasks.length ? end : undefined);
	}
	if (board.revision >= 99_000) return;
	let task: SharedTask | undefined;
	if (action.action === "create") {
		if (board.tasks.length >= TASK_LIMIT || (action.dependsOn ?? []).some(id => !board.tasks.some(t => t.id === id))) return;
		task = { id: `t${board.tasks.length + 1}`, title: clean(action.title, 160), detail: clean(action.detail ?? "", 512), dependsOn: [...action.dependsOn ?? []], status: "pending" };
		board.tasks.push(task);
	} else {
		task = board.tasks.find(t => t.id === action.id);
		if (!task) return;
		if (action.action === "claim") {
			if (task.status !== "pending" || task.dependsOn.some(id => board.tasks.find(t => t.id === id)?.status !== "completed")) return;
			task.status = "claimed"; task.owner = actor; task.claim = randomUUID();
		} else {
			if (task.status !== "claimed" || task.owner !== actor || task.claim !== action.claim) return;
			task.status = "completed"; task.result = clean(action.result, 512);
		}
	}
	board.revision++;
	return taskReply(board, [task]);
}
export function interruptTasks(board: TaskBoard | undefined, actor?: string): boolean {
	const tasks = board?.tasks.filter(t => t.status === "claimed" && (actor === undefined || t.owner === actor)) ?? [];
	if (!tasks.length) return false;
	for (const task of tasks) task.status = "interrupted";
	board!.revision++;
	return true;
}
/** Only an explicitly confirmed operator command may reconcile uncertain work. */
export function reconcileTask(board: TaskBoard, id: string, action: "retry" | "accept"): boolean {
	const task = board.tasks.find(t => t.id === id);
	if (!task || task.status !== "interrupted" || board.revision >= 99_999) return false;
	if (action === "retry") { task.status = "pending"; delete task.owner; delete task.claim; }
	else { task.status = "completed"; task.result = "Explicitly accepted by the operator after reconciliation."; }
	board.revision++;
	return true;
}

/** Validate durable deltas independently of the live transition methods. */
export function validTaskTransition(before: SharedTask | undefined, after: SharedTask, checkpoint: boolean): boolean {
	if (!before) return after.status === "pending";
	if (before.id !== after.id || before.title !== after.title || before.detail !== after.detail || JSON.stringify(before.dependsOn) !== JSON.stringify(after.dependsOn)) return false;
	const status = checkpoint && before.status === "claimed" ? "interrupted" : before.status;
	if (status === after.status) return JSON.stringify({ ...before, status }) === JSON.stringify(after);
	if (status === "completed") return false;
	if (status === "pending") return after.status === "claimed";
	if (status === "interrupted" && after.status === "pending") return true;
	return (after.status === "interrupted" || after.status === "completed") && before.owner === after.owner && before.claim === after.claim;
}
