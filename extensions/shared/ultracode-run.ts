import type { TaskPublication } from "./task-workspace-protocol.ts";
import { restoredMessages, validMessageTransition, enqueueMessages, offerMessage, acknowledgeMessage, cancelMessage, interruptMessages, validMessageAction, type MessageLedger, type MessageRef, type DurableMessage } from "./ultracode-messages.ts";
/** Observations and admission budgets, never an effect journal or a replay queue. */
import { randomUUID } from "node:crypto";
import { bindTaskWorkspace, changeTask, validTaskTransition, interruptTasks, reconcileTask, restoredTaskBoard, type TaskBoard, type TaskAction, type TaskReply } from "./ultracode-tasks.ts";
import { printable } from "./visible.ts";
import { validRecoveryFields, validRecoverySource, recoveryFields, validRecoveryTransition, validCheckpoint, validContextAction, validContextReply, type ContextAction, type ContextReply, type RecoveryFields, type AgentCheckpoint } from "./ultracode-recovery.ts";

import type { TaskWorkspace } from "./ultracode-workspaces.ts";

type Publication = void | "detached";
export interface RunBudget { tools: number; agents: number; minutes: number }
export const DEFAULT_BUDGET: Readonly<RunBudget> = Object.freeze({ tools: 256, agents: 16, minutes: 30 });
export type RunStatus = "running" | "waiting" | "completed" | "failed" | "stopped" | "budget" | "interrupted";
export interface TeamRecord extends RecoveryFields {
	id: string; parent: string; name: string; task: string; status: "reserved" | "running" | "idle" | "completed" | "failed" | "stopped" | "interrupted";
	tools: number; failedTools: number; steps: { content: string; status: string }[];
}
export interface RunSnapshot {
	team?: TeamRecord[];
	taskBoard?: TaskBoard;
 messageLedger?: MessageLedger;
	version: 1; id: string; requestId?: string; status: RunStatus; startedAt: number; elapsedMs: number;
	budget: RunBudget; tools: number; agents: number; failedTools: number; pendingTools: number;
	activeAgents: number; reason: string; continuation?: { workflowId: string; sourceId: string; attempt: number; unsettledTools: number; unfinishedAgents: number }; steps: { content: string; status: string }[];
}
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const requestId = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const statuses = new Set(["running", "waiting", "completed", "failed", "stopped", "budget", "interrupted"]);
const clean = (s: string) => printable(s.slice(0, 160).replace(/[\r\n]/g, " ")).slice(0, 160);
const integer = (n: unknown, min: number, max: number): n is number => Number.isSafeInteger(n) && Number(n) >= min && Number(n) <= max;
export function validBudget(b: unknown): b is RunBudget {
	if (!b || typeof b !== "object") return false;
	const v = b as RunBudget;
	return integer(v.tools, 1, 4096) && integer(v.agents, 0, 64) && integer(v.minutes, 1, 240);
}
export function parseBudget(text: string): RunBudget | undefined {
	const match = /^tools=(\d{1,4}) agents=(\d{1,2}) minutes=(\d{1,3})$/.exec(text);
	if (!match) return;
	const budget = { tools: Number(match[1]), agents: Number(match[2]), minutes: Number(match[3]) };
	return validBudget(budget) ? budget : undefined;
}
/** Copy only the bounded schema. A restored active observation is always interrupted. */
export function restoredRun(value: unknown, interrupted = true): RunSnapshot | undefined {
	if (!value || typeof value !== "object") return;
	const v = value as RunSnapshot;
	if (v.version !== 1 || !uuid(v.id) || !statuses.has(v.status) || !validBudget(v.budget)) return;
	if (!integer(v.startedAt, 0, Number.MAX_SAFE_INTEGER) || !integer(v.elapsedMs, 0, Number.MAX_SAFE_INTEGER) || !integer(v.tools, 0, 4096) || !integer(v.agents, 0, 64) || !integer(v.failedTools, 0, v.tools) || !integer(v.pendingTools, 0, v.tools) || !integer(v.activeAgents, 0, v.agents) || typeof v.reason !== "string" || !Array.isArray(v.steps) || v.steps.length > 24) return;
	if (v.requestId !== undefined && !requestId(v.requestId)) return;
	let continuation: RunSnapshot["continuation"];
	if (v.continuation !== undefined) {
		const c = v.continuation;
		if (!c || !uuid(c.workflowId) || !uuid(c.sourceId) || !integer(c.attempt, 2, 64) || !integer(c.unsettledTools, 0, v.tools) || !integer(c.unfinishedAgents, 0, v.agents)) return;
		continuation = { workflowId: c.workflowId, sourceId: c.sourceId, attempt: c.attempt, unsettledTools: c.unsettledTools, unfinishedAgents: c.unfinishedAgents };
	}
	let team: TeamRecord[] | undefined;
	if (v.team !== undefined) {
		if (!Array.isArray(v.team) || v.team.length > v.agents) return;
		team = []; const ids = new Set<string>();
		for (const member of v.team) {
			if (!member || !uuid(member.id) || ids.has(member.id) || (member.parent !== "lead" && !ids.has(member.parent)) || typeof member.name !== "string" || typeof member.task !== "string"
				|| !["reserved", "running", "idle", "completed", "failed", "stopped", "interrupted"].includes(member.status)
				|| !validRecoveryFields(member) || (member.resumedFrom !== undefined && !validRecoverySource(member, v.team.find(m => m.id === member.resumedFrom && ids.has(m.id))))
				|| !integer(member.tools, 0, v.tools) || !integer(member.failedTools, 0, member.tools) || !Array.isArray(member.steps) || member.steps.length > 8) return;
			const steps: TeamRecord["steps"] = [];
			for (const step of member.steps) {
				if (!step || typeof step.content !== "string" || !["pending", "in_progress", "completed"].includes(step.status)) return;
				steps.push({ content: clean(step.content), status: step.status });
			}
			ids.add(member.id);
			team.push({ ...recoveryFields(member), id: member.id, parent: member.parent, name: clean(member.name), task: clean(member.task), status: interrupted && ["reserved", "running", "idle"].includes(member.status) ? "interrupted" : member.status, tools: member.tools, failedTools: member.failedTools, steps });
		}
	}
	const taskBoard = v.taskBoard === undefined ? undefined : restoredTaskBoard(v.taskBoard, new Set(["lead", ...(team ?? []).map(m => m.id)]), interrupted);
	if (v.taskBoard !== undefined && !taskBoard) return;
	const messageLedger = v.messageLedger === undefined ? undefined : restoredMessages(v.messageLedger, new Set(["lead", ...(team ?? []).map(m => m.id)]), interrupted);
 if (v.messageLedger !== undefined && !messageLedger) return;
 const steps: RunSnapshot["steps"] = [];
	for (const step of v.steps) {
		if (!step || typeof step.content !== "string" || !["pending", "in_progress", "completed"].includes(step.status)) return;
		steps.push({ content: clean(step.content), status: step.status });
	}
	return { version: 1, id: v.id, status: interrupted && (v.status === "running" || v.status === "waiting") ? "interrupted" : v.status, startedAt: v.startedAt, elapsedMs: v.elapsedMs, budget: { tools: v.budget.tools, agents: v.budget.agents, minutes: v.budget.minutes }, tools: v.tools, agents: v.agents, failedTools: v.failedTools, pendingTools: v.pendingTools, activeAgents: v.activeAgents, reason: clean(v.reason), steps, ...(team ? { team } : {}), ...(taskBoard ? { taskBoard } : {}), ...(messageLedger ? { messageLedger } : {}), ...(v.requestId ? { requestId: v.requestId } : {}), ...(continuation ? { continuation } : {}) };
}

/** Rebuild bounded observations from atomic summary-and-delta entries, never executable work. */
export function observedRun(entries: readonly { type: string; customType?: string; data?: unknown }[]): RunSnapshot | undefined {
	let saved: RunSnapshot | undefined, damaged = false;
	for (const entry of entries) {
		if (entry.type !== "custom" || entry.customType !== "sepia-ultracode-run-v1") continue;
		const raw = entry.data as RunSnapshot & { teamCount?: number; teamDelta?: TeamRecord[]; taskRevision?: number; taskCount?: number; taskCheckpoint?: boolean; taskDelta?: TaskBoard["tasks"]; messageRevision?: number; messageCount?: number; messageCheckpoint?: boolean; messageDelta?: DurableMessage[] };
		const previous = saved;
		const next = restoredRun(raw, false);
		if (next?.id !== saved?.id) damaged = false;
		if (!next) { if (saved && raw?.id === saved.id) { damaged = true; saved.status = "interrupted"; saved.reason = "recording"; } else saved = undefined; continue; }
		if (raw.teamCount !== undefined) {
			const team = new Map((saved?.id === next.id ? saved.team ?? [] : []).map(member => [member.id, member]));
			if (!integer(raw.teamCount, 0, 64) || !Array.isArray(raw.teamDelta) || raw.teamDelta.length > 64) damaged = true;
			else {
				const changed = new Set<string>();
				for (const member of raw.teamDelta) {
					if (!member || typeof member.id !== "string" || changed.has(member.id)) { damaged = true; break; }
					const prior = team.get(member.id);
					if (prior && !validRecoveryTransition(prior, member)) { damaged = true; break; }
					changed.add(member.id); team.set(member.id, member);
				}
			}
			const merged = restoredRun({ ...next, team: [...team.values()] }, false);
			if (!merged || team.size !== raw.teamCount) damaged = true;
			saved = merged ?? next;
		} else {
   saved = next;
   if (previous?.id === next.id && previous.team?.some(member => {
    const after = next.team?.find(m => m.id === member.id);
    return (member.recipe || member.checkpoint || member.resumedFrom) && (!after || !validRecoveryTransition(member, after));
   })) damaged = true;
  }
  if (next.id !== previous?.id && next.continuation && previous?.team) {
   const prior = restoredRun(previous);
   if (next.continuation.sourceId !== previous.id || JSON.stringify(saved.team) !== JSON.stringify(prior?.team)) damaged = true;
  }
		if (raw.taskRevision !== undefined) {
			const prior = previous?.id === next.id ? previous.taskBoard : undefined;
			const tasks = new Map((prior?.tasks ?? []).map(t => [t.id, t]));
			if (!integer(raw.taskRevision, 0, 100_000) || !integer(raw.taskCount, 0, 128) || !Array.isArray(raw.taskDelta) || raw.taskDelta.length > 128
				|| (raw.taskCheckpoint !== undefined && raw.taskCheckpoint !== true) || (prior && (raw.taskRevision < prior.revision || raw.taskRevision > prior.revision + 1 || (raw.taskRevision > prior.revision && raw.taskDelta.length === 0)))) damaged = true;
			else {
				const changed = new Set<string>();
				for (const task of raw.taskDelta) {
					if (!task || typeof task.id !== "string" || changed.has(task.id) || (prior && raw.taskRevision === prior.revision && JSON.stringify(tasks.get(task.id)) !== JSON.stringify(task))) { damaged = true; break; }
					if (prior && task.workspace !== undefined && tasks.get(task.id)?.workspace === undefined && raw.taskDelta.length !== 1) { damaged = true; break; }
					if (prior && !validTaskTransition(tasks.get(task.id), task, raw.taskCheckpoint === true)) { damaged = true; break; }
					changed.add(task.id); tasks.set(task.id, task);
				}
			}
			const board = restoredTaskBoard({ revision: raw.taskRevision, tasks: [...tasks.values()] }, new Set(["lead", ...(saved.team ?? []).map(m => m.id)]), false);
			if (!board || tasks.size !== raw.taskCount) damaged = true;
			if (board) saved.taskBoard = board;
		} else if (previous?.id === next.id && previous.taskBoard && JSON.stringify(raw.taskBoard) !== JSON.stringify(previous.taskBoard)) { damaged = true; saved.taskBoard = previous.taskBoard; }
		if (next.id !== previous?.id && next.continuation && previous?.taskBoard) {
			const prior = restoredRun(previous);
			if (next.continuation.sourceId !== previous.id || JSON.stringify(saved.taskBoard) !== JSON.stringify(prior?.taskBoard)) damaged = true;
		}
  if (raw.messageRevision !== undefined) {
   const prior = previous?.id === next.id ? previous.messageLedger : undefined;
   const messages = new Map((prior?.messages ?? []).map(m => [m.id, m]));
   if (!integer(raw.messageRevision, 0, 100_000) || !integer(raw.messageCount, 0, 128) || !Array.isArray(raw.messageDelta) || raw.messageDelta.length > 128
    || raw.messageCheckpoint !== undefined && raw.messageCheckpoint !== true
    || prior && (raw.messageRevision < prior.revision || raw.messageRevision > prior.revision + 1 || raw.messageRevision > prior.revision && !raw.messageDelta.length)) damaged = true;
   else {
    const changed = new Set<string>();
    for (const message of raw.messageDelta) {
     if (!message || typeof message.id !== "string" || changed.has(message.id)
      || prior && raw.messageRevision === prior.revision && JSON.stringify(messages.get(message.id)) !== JSON.stringify(message)
      || !validMessageTransition(messages.get(message.id), message, !prior && raw.messageCheckpoint === true)) { damaged = true; break; }
     changed.add(message.id); messages.set(message.id, message);
    }
   }
   const ledger = restoredMessages({ revision: raw.messageRevision, messages: [...messages.values()] }, new Set(["lead", ...(saved.team ?? []).map(m => m.id)]), false);
   if (!ledger || messages.size !== raw.messageCount) damaged = true;
   if (ledger) saved.messageLedger = ledger;
  } else if (previous?.id === next.id && previous.messageLedger && JSON.stringify(raw.messageLedger) !== JSON.stringify(previous.messageLedger)) { damaged = true; saved.messageLedger = previous.messageLedger; }
  if (next.id !== previous?.id && next.continuation && previous?.messageLedger) {
   if (next.continuation.sourceId !== previous.id || JSON.stringify(saved.messageLedger) !== JSON.stringify(restoredRun(previous)?.messageLedger)) damaged = true;
  }
		if (damaged) { saved.status = "interrupted"; saved.reason = "recording"; }
	}
	return restoredRun(saved);
}

/** Explicit continuation spends the remaining workflow budget; it never replays calls. */
export function resumable(source: RunSnapshot | undefined, budget: RunBudget): boolean {
	return !!source && requestId(source.requestId) && ["interrupted", "stopped", "failed", "budget"].includes(source.status)
		&& !["recording", "shutdown"].includes(source.reason) && validBudget(budget)
		&& source.tools < budget.tools && source.agents <= budget.agents && source.elapsedMs < budget.minutes * 60_000
		&& (source.continuation?.attempt ?? 1) < 64;
}

export class UltracodeRun {
	private state?: RunSnapshot;
	private start = 0;
	private timer?: ReturnType<typeof setTimeout>;
	private guarded = false;
	private calls = new Set<string>();
	private taskCalls = new Set<string>();
 private contextCalls = new Set<string>();
 private messageCalls = new Map<string, string>();
 private messageResults = new Set<string>();
 private admissionAuthority: () => boolean = () => true;
 setAdmissionAuthority(check: () => boolean): void { this.admissionAuthority = check; }
 private messageAuthority: () => boolean = () => true;
 setMessageAuthority(check: () => boolean): void { this.messageAuthority = check; }
 messageScopeCurrent(): boolean { return this.active && this.messageAuthorized(); }
 private messageAuthorized(): boolean { try { return this.messageAuthority(); } catch { return false; } }
 private mailboxes = new Map<string, { name: string; grantLease?: string }>();
	private children = new Set<{ busy: boolean; stop: () => Promise<unknown> }>();
	private stopping: Promise<void> = Promise.resolve();
	private transition = 0;
	private incarnation = 0;
 private completionOwner?: symbol;
	get generation(): number { return this.incarnation; }
	private observerFailed = false;
	private detached = false;
	get branchDetached(): boolean { return this.detached; }
	/** Also applies to final observations, once the run no longer admits new work. */
	get observationsCurrent(): boolean { return !this.detached && !this.observerFailed && !this.shutdownFailed; }
	/** Without a new publication the selected branch may have changed since the last write. */
	canRepeatObservation(): boolean {
		try { return this.observationsCurrent && this.admissionAuthority(); }
		catch { return false; }
	}
	private shutdownFailed = false;
	private changed: (snapshot: RunSnapshot, publication?: TaskPublication) => Publication;
	private abort: () => void;
	private now: () => number;
	private quiescent: () => boolean;
	constructor(changed: (snapshot: RunSnapshot, publication?: TaskPublication) => Publication, abort: () => void, now = () => performance.now(), quiescent = () => false) { this.changed = changed; this.abort = abort; this.now = now; this.quiescent = quiescent; }
	snapshot(): RunSnapshot | undefined {
		if (!this.state) return;
		return structuredClone({ ...this.state, ...(this.active ? { elapsedMs: Math.max(0, Math.floor(this.now() - this.start)) } : {}) });
	}
	get active(): boolean { return this.state?.status === "running" || this.state?.status === "waiting"; }
	private publish(publication?: TaskPublication): boolean {
		const value = this.snapshot();
		if (!value || this.observerFailed || this.detached) return false;
		try {
			if (this.changed(value, publication) === "detached") {
				this.detached = true; this.guarded = true;
				// Drain without invalidating the restoration that may already own the transition.
				void this.close("interrupted"); return false;
			}
			return true;
		} catch {
			this.observerFailed = true;
			if (!this.active && this.state) { this.state.status = "interrupted"; this.state.reason = "recording"; }
			void this.stop("interrupted", "recording"); return false;
		}
	}
	async restore(value?: RunSnapshot, authorize = () => true): Promise<boolean> {
		const ticket = ++this.transition;
		this.detached = true; this.guarded = true;
		await this.close("interrupted");
		if (ticket !== this.transition) return false;
		try { if (!authorize()) return false; } catch { return false; }
		this.incarnation++;
		this.state = value ? restoredRun(value) : undefined;
		this.detached = false;
		this.guarded = this.observerFailed || this.shutdownFailed;
		this.calls.clear(); this.taskCalls.clear(); this.contextCalls.clear(); this.messageCalls.clear(); this.messageResults.clear(); this.mailboxes.clear();
		this.publish();
		return !this.detached;
	}
	async begin(budget: RunBudget, authorize = () => true): Promise<boolean> {
		if (this.detached) return false;
		const ticket = ++this.transition;
		await this.close("interrupted");
		if (ticket !== this.transition || this.detached) return false;
		try { if (!authorize()) return false; } catch { return false; }
		if (this.observerFailed || this.shutdownFailed) throw new Error("Ultracode tracking or shutdown failed; inspect the session before restarting");
		if (!validBudget(budget)) throw new Error("Invalid Ultracode budget");
		this.incarnation++;
		this.start = this.now(); this.guarded = true; this.calls.clear(); this.taskCalls.clear(); this.contextCalls.clear(); this.messageCalls.clear(); this.messageResults.clear(); this.mailboxes.clear();
		this.state = { version: 1, id: randomUUID(), status: "running", startedAt: Date.now(), elapsedMs: 0, budget: { ...budget }, tools: 0, agents: 0, failedTools: 0, pendingTools: 0, activeAgents: 0, reason: "", steps: [], team: [], taskBoard: { revision: 0, tasks: [] }, messageLedger: { revision: 0, messages: [] } };
		const owner = this.state;
		this.timer = setTimeout(() => { if (this.state === owner) void this.stop("budget", "time"); }, budget.minutes * 60_000); this.timer.unref();
		return this.publish() && this.active;
	}
	/** Bind only after the runtime persisted the originating user request. */
	anchorRequest(id: string): void {
		if (this.active && !this.state!.requestId && requestId(id)) { this.state!.requestId = id; this.publish(); }
	}
	/** The operator approved this exact terminal observation, on this branch. */
	async resume(source: RunSnapshot, budget: RunBudget, authorize = () => true, nextId: string = randomUUID()): Promise<boolean> {
		if (this.detached) return false;
		const ticket = ++this.transition;
		await this.stopping;
		if (ticket !== this.transition || this.detached || this.observerFailed || this.shutdownFailed || this.active) return false;
		try { if (!authorize()) return false; } catch { return false; }
		const saved = restoredRun(source);
		if (!uuid(nextId) || nextId === source.id || !saved || JSON.stringify(restoredRun(this.snapshot())) !== JSON.stringify(saved) || !resumable(saved, budget)) return false;
		this.incarnation++;
		this.start = this.now() - saved.elapsedMs; this.guarded = true; this.calls.clear(); this.taskCalls.clear(); this.contextCalls.clear(); this.messageCalls.clear(); this.messageResults.clear(); this.mailboxes.clear();
		this.state = { ...saved, id: nextId, status: "running", startedAt: Date.now(), budget: { ...budget }, pendingTools: 0, activeAgents: 0, reason: "",
			continuation: { workflowId: saved.continuation?.workflowId ?? saved.id, sourceId: saved.id, attempt: (saved.continuation?.attempt ?? 1) + 1, unsettledTools: saved.pendingTools, unfinishedAgents: saved.activeAgents } };
		const owner = this.state;
		this.timer = setTimeout(() => { if (owner === this.state) void this.stop("budget", "time"); }, budget.minutes * 60_000 - saved.elapsedMs); this.timer.unref();
		this.publish();
		return this.active && !this.observerFailed;
	}
	/** A fresh ordinary user request leaves the previous observation visible, without its gate. */
	async release(authorize = () => true): Promise<boolean> {
		if (this.detached) return false;
		const ticket = ++this.transition; await this.close("interrupted");
		if (ticket !== this.transition || this.detached || this.observerFailed || this.shutdownFailed) return false;
		try { if (!authorize()) return false; } catch { return false; }
		this.guarded = false; return true;
	}
	private available(): boolean {
  try { if (!this.admissionAuthority()) return false; } catch { return false; }
		if (this.detached || this.observerFailed || this.shutdownFailed) return false;
		if (!this.guarded) return true;
		if (!this.active) return false;
		if (this.now() - this.start >= this.state!.budget.minutes * 60_000) { void this.stop("budget", "time"); return false; }
		return true;
	}
	admitTool(id: string, actor?: string, name?: string): boolean {
  if (this.active && (name === "send_message" || name === "team_messages") && !this.messageAuthorized()) return false;
		if (!this.available()) return false;
		if (!this.active) return true;
		if (this.state!.tools >= this.state!.budget.tools) { void this.stop("budget", "tools"); return false; }
		const member = this.state!.team?.find(m => m.id === actor); if (member) member.tools++;
		if (name === "team_tasks") this.taskCalls.add(JSON.stringify([actor ?? "lead", id]));
  if (name === "team_context") this.contextCalls.add(JSON.stringify([actor ?? "lead", id]));
  if (name === "send_message" || name === "team_messages") { this.messageCalls.set(JSON.stringify([actor ?? "lead", id]), name); this.messageResults.add(JSON.stringify([actor ?? "lead", id])); }
		this.state!.tools++; this.calls.add(JSON.stringify([actor ?? "lead", id])); this.state!.pendingTools = this.calls.size; this.publish(); return this.active;
	}
	result(id: string, error: boolean, todos?: unknown, actor?: string): boolean {
  const message = JSON.stringify([actor ?? "lead", id]);
  if (this.messageResults.has(message) && !this.messageAuthorized()) return false;
  this.messageResults.delete(message);
		if (!this.calls.delete(JSON.stringify([actor ?? "lead", id])) || !this.state) return false;
		this.taskCalls.delete(JSON.stringify([actor ?? "lead", id]));
  this.contextCalls.delete(JSON.stringify([actor ?? "lead", id]));
  this.messageCalls.delete(JSON.stringify([actor ?? "lead", id]));
		this.state.pendingTools = this.calls.size;
		const member = this.state.team?.find(m => m.id === actor);
		if (error) { this.state.failedTools++; if (member) member.failedTools++; }
		if (!error && Array.isArray(todos)) (member ?? this.state).steps = todos.slice(0, member ? 8 : 24).flatMap(t => t && typeof t.content === "string" && ["pending", "in_progress", "completed"].includes(t.status) ? [{ content: clean(t.content), status: t.status }] : []);
		return this.publish() && this.observationsCurrent;
	}
	/** Counts attempts before awaiting provider consent; parallel admissions cannot oversubscribe. */
	reserveAgent(member?: { id: string; parent: string; name: string; task: string } & RecoveryFields): { allowed(): boolean; attach(stop: () => Promise<unknown>): (busy: boolean) => void } | undefined {
		if (!this.available()) return;
		const owner = this.state;
		if (this.active) {
			if (owner!.agents >= owner!.budget.agents) { void this.stop("budget", "agents"); return; }
			if (member && (!validRecoveryFields(member) || (member.resumedFrom !== undefined && !validRecoverySource(member, owner!.team?.find(m => m.id === member.resumedFrom))) || !uuid(member.id) || owner!.team?.some(m => m.id === member.id) || (member.parent !== "lead" && !owner!.team?.some(m => m.id === member.parent)))) return;
			owner!.agents++;
			if (member) (owner!.team ??= []).push({ ...member, name: clean(member.name), task: clean(member.task), status: "reserved", tools: 0, failedTools: 0, steps: [] });
			this.publish();
		}
		if (!this.available()) return;
		return {
			allowed: () => this.state === owner && this.available(),
			attach: stop => {
				if (!this.active || this.state !== owner) return () => {};
				const child = { busy: true, stop }; this.children.add(child); this.state!.activeAgents++; this.publish();
				return busy => { if (child.busy === busy) return; child.busy = busy; if (this.state === owner) { this.state!.activeAgents += busy ? 1 : -1; this.publish(); } };
			},
		};
	}
 /** One durable publication reserves budget, actor, task claim and workspace binding. */
 reserveIsolatedTask(taskId: string, actor: string, claim: string, authorize: () => boolean) {
  if (!authorize() || !this.active || !this.available() || !uuid(actor) || !uuid(claim) || this.state!.activeAgents !== 0 || this.state!.agents >= this.state!.budget.agents) return;
  const state = this.state!, task = state.taskBoard?.tasks.find(t => t.id === taskId);
  if (!task || task.status !== "pending" || task.isolation || state.team?.some(m => m.id === actor)
   || state.taskBoard!.revision >= 99_000 || task.dependsOn.some(id => state.taskBoard!.tasks.find(t => t.id === id)?.status !== "completed")) return;
  const before = structuredClone(state), generation = this.generation;
  task.status = "claimed"; task.owner = actor; task.claim = claim;
  task.isolation = { run: state.id, actor, claim }; state.taskBoard!.revision++;
  state.agents++; (state.team ??= []).push({ id: actor, parent: "lead", name: "task-" + taskId, task: task.title, status: "reserved", tools: 0, failedTools: 0, steps: [] });
  if (!this.publish()) { this.state = before; interruptTasks(before.taskBoard); return; }
  return {
   allowed: () => this.generation === generation && this.state === state && this.available() && authorize(),
   attach: (stop: () => Promise<unknown>) => {
    if (this.state !== state || !this.available()) throw new Error("SEPIA_TASK_REFUSED");
    const child = { busy: true, stop }; this.children.add(child); state.activeAgents++;
    state.team!.find(m => m.id === actor)!.status = "running"; this.publish();
    return () => { if (!child.busy) return; child.busy = false; if (this.state === state) { state.activeAgents--; this.publish(); } };
   },
  };
 }
 /** Called by the owned task adapter only after the native receipt and model outcome. */
 settleIsolatedTask(taskId: string, actor: string, claim: string, checkpoint: AgentCheckpoint, nativeOK: boolean, publication?: TaskPublication): boolean {
  const task = this.state?.taskBoard?.tasks.find(t => t.id === taskId), member = this.state?.team?.find(m => m.id === actor);
  if (!this.active || !this.available() || !task?.isolation || task.status !== "claimed" || task.owner !== actor || task.claim !== claim || task.isolation.run !== this.state!.id
   || !member || !["reserved", "running"].includes(member.status) || !validCheckpoint(checkpoint) || checkpoint.turn !== 1) return false;
  const completed = nativeOK && checkpoint.outcome === "completed" && !checkpoint.truncated && !!checkpoint.text.trim();
  member.checkpoint = { ...checkpoint, outcome: nativeOK ? checkpoint.outcome : "failed" }; member.status = nativeOK ? checkpoint.outcome : "interrupted";
  task.status = completed ? "completed" : "interrupted";
  if (completed) task.result = checkpoint.text.trim().slice(0,512);
  this.state!.taskBoard!.revision++;
  return this.publish(publication);
 }

	/** Actor IDs originate in the root or its owned TeamScope, never in tool parameters. */
	tasks(actor: string, action: TaskAction, callId: string): TaskReply | undefined {
		if (!this.taskCalls.delete(JSON.stringify([actor, callId])) || !this.active || !this.available() || (actor !== "lead" && !this.state!.team?.some(m => m.id === actor && ["running", "idle"].includes(m.status)))) return;
		if (action.action === "list" && action.runId !== undefined && action.runId !== this.state!.id) return;
		const board = this.state!.taskBoard ??= { revision: 0, tasks: [] };
		const before = structuredClone(board);
		const reply = changeTask(board, actor, action);
		if (!reply) return;
		const published = action.action === "list" || this.publish();
		if (!published) { this.state!.taskBoard = before; interruptTasks(before); }
		return this.active && published ? { ...reply, runId: this.state!.id } : undefined;
	}
 async attachWorkspace(source: RunSnapshot, id: string, workspace: TaskWorkspace, authorize: () => boolean): Promise<boolean> {
  const ticket = this.transition;
  await this.stopping;
  if (ticket !== this.transition) return false;
  try { if (!authorize()) return false; } catch { return false; }
  if (this.detached || this.active || this.observerFailed || this.shutdownFailed || !this.state?.taskBoard || ["recording", "shutdown"].includes(this.state.reason) || JSON.stringify(this.snapshot()) !== JSON.stringify(source)) return false;
  const before = structuredClone(this.state.taskBoard);
  if (!bindTaskWorkspace(this.state.taskBoard, id, workspace)) return false;
  const published = this.publish();
  if (!published) this.state.taskBoard = before;
  return published;
 }
	async reconcileTask(source: RunSnapshot, id: string, action: "retry" | "accept", authorize = () => true): Promise<boolean> {
		const ticket = this.transition;
		await this.stopping;
		if (ticket !== this.transition) return false;
		try { if (!authorize()) return false; } catch { return false; }
		if (this.detached || this.active || this.observerFailed || this.shutdownFailed || !this.state?.taskBoard || ["recording", "shutdown"].includes(this.state.reason) || JSON.stringify(this.snapshot()) !== JSON.stringify(source)) return false;
		const before = structuredClone(this.state.taskBoard);
		if (!reconcileTask(this.state.taskBoard, id, action)) return false;
		const published = this.publish();
		if (!published) this.state.taskBoard = before;
		return published;
	}
 /** Append-only metadata pages are observations, not a frozen multi-page snapshot. */
 contexts(actor: string, action: ContextAction, callId: string): ContextReply | undefined {
  if (!this.contextCalls.delete(JSON.stringify([actor, callId])) || !this.active || !this.available() || !validContextAction(action)
   || actor !== "lead" && !this.state!.team?.some(m => m.id === actor && ["running", "idle"].includes(m.status))) return;
  const team = this.state!.team ?? [], offset = action.offset ?? 0;
  const selected = action.agentId ? team.filter(m => m.id === action.agentId) : team.slice(offset, offset + 4);
  if (action.agentId && selected.length !== 1 || offset > team.length) return;
  const reply: ContextReply = { runId: this.state!.id, total: team.length,
   ...(!action.agentId && offset + 4 < team.length ? { next: offset + 4 } : {}),
   members: selected.map(m => ({ id: m.id, name: m.name, status: m.status, ...(action.agentId ? recoveryFields(m) : { ...(m.resumedFrom ? { resumedFrom: m.resumedFrom } : {}) }) })) };
  return validContextReply(reply) ? reply : undefined;
 }
 /** Publish a settled turn and its lifecycle state together, before acknowledging it. */
 checkpointAgent(id: string, checkpoint: AgentCheckpoint, terminal: boolean): boolean {
  const member = this.state?.team?.find(m => m.id === id);
  if (!this.active || !this.available() || !member || !["running", "idle"].includes(member.status) || !validCheckpoint(checkpoint)
   || checkpoint.turn !== (member.checkpoint?.turn ?? 0) + 1) return false;
  const before = structuredClone(member);
  member.checkpoint = { ...checkpoint }; member.status = terminal ? checkpoint.outcome : "idle";
  if (terminal) interruptTasks(this.state?.taskBoard, id);
  const published = this.publish();
  if (!published) {
   const current = this.state?.team?.find(m => m.id === id);
   if (current) { current.status = "interrupted"; delete current.checkpoint; if (before.checkpoint) current.checkpoint = before.checkpoint; }
  }
  return published && this.active;
 }
 /** Bind only the parent-attached live identity; leases never enter persistent observations. */
 bindMailbox(id: string, name: string, grantLease: string): boolean {
  if (!this.active || !this.available() || !this.state!.team?.some(m => m.id === id && ["reserved", "running"].includes(m.status))
   || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(name) || name === "lead" || !uuid(grantLease) || this.mailboxes.has(id)
   || [...this.mailboxes.values()].some(m => m.name === name)) return false;
  this.mailboxes.set(id, { name, grantLease }); return true;
 }
 private pendingDelivery(): boolean { return !!this.state?.messageLedger?.messages.some(m => m.runId === this.state!.id && ["pending", "offered"].includes(m.state) && this.messageActor(m.to)); }
 private messageActor(actor: string): boolean { return this.messageAuthorized() && (actor === "lead" || !!this.state?.team?.some(m => m.id === actor && ["running", "idle"].includes(m.status)) && this.mailboxes.has(actor)); }
 messageCallWasManaged(id: string): boolean { return this.messageResults.has(JSON.stringify(["lead", id])); }
 private messageAdmission(actor: string, callId: string, tool: string): boolean {
  const key = JSON.stringify([actor, callId]), admitted = this.messageCalls.get(key) === tool; this.messageCalls.delete(key);
  return admitted && this.active && this.available() && this.messageActor(actor);
 }
 sendMessages(actor: string, callId: string, targets: readonly { name: string; grantLease?: string }[], body: string, retryOf?: string): DurableMessage[] | undefined {
  if (!this.messageAdmission(actor, callId, "send_message")) return;
  const live = (id: string) => this.messageActor(id), from = actor === "lead" ? { name: "lead" } : this.mailboxes.get(actor)!;
  const recipients = targets.map(t => t.name === "lead" && t.grantLease === undefined ? { id: "lead", name: "lead" }
   : [...this.mailboxes].flatMap(([id, m]) => m.name === t.name && m.grantLease === t.grantLease && live(id) ? [{ id, name: m.name }] : [])[0]);
  if (recipients.some(t => !t)) return;
  const ledger = this.state!.messageLedger ??= { revision: 0, messages: [] }, before = structuredClone(ledger);
  const added = enqueueMessages(ledger, this.state!.id, { id: actor, name: from.name }, recipients, body, retryOf);
  if (!added) return;
  const published = this.publish(); if (!published) this.state!.messageLedger = before;
  return this.active && published ? added : undefined;
 }
 offerMessage(actor: string, ref: MessageRef): DurableMessage | undefined {
  if (!this.active || !this.available() || !this.messageActor(actor) || !this.state!.messageLedger) return;
  const before = structuredClone(this.state!.messageLedger), offered = offerMessage(this.state!.messageLedger, this.state!.id, actor, ref);
  if (!offered) return;
  const published = this.publish(); if (!published) { this.state!.messageLedger = before; interruptMessages(before); }
  return this.active && published ? offered : undefined;
 }
 acknowledgeMessage(actor: string, ref: MessageRef): boolean {
  if (!this.active || !this.available() || !this.messageActor(actor) || !this.state!.messageLedger) return false;
  const before = structuredClone(this.state!.messageLedger);
  if (!acknowledgeMessage(this.state!.messageLedger, this.state!.id, actor, ref)) return false;
  const published = this.publish(); if (!published) { this.state!.messageLedger = before; interruptMessages(before); }
  const accepted = this.active && published;
  this.settleAfterExit(); return accepted;
 }
 messageCurrent(actor: string, ref: MessageRef): boolean {
  return this.active && this.available() && this.messageActor(actor) && ref.runId === this.state!.id
   && !!this.state!.messageLedger?.messages.some(m => m.id === ref.id && m.runId === ref.runId && m.to === actor && ["offered", "received"].includes(m.state));
 }
 messages(actor: string, callId: string, action: { id?: string; offset?: number; cancel?: boolean }): { runId: string; total: number; next?: number; messages: Partial<DurableMessage>[] } | undefined {
  if (!validMessageAction(action) || !this.messageAdmission(actor, callId, "team_messages")) return;
  const ledger = this.state!.messageLedger ?? { revision: 0, messages: [] };
  if (action.cancel) { const before = structuredClone(ledger); if (!action.id || !cancelMessage(ledger, actor, action.id)) return; if (!this.publish()) { this.state!.messageLedger = before; interruptMessages(before); return; } }
  const offset = action.offset ?? 0, all = ledger.messages.filter(m => actor === "lead" || m.from === actor || m.to === actor);
  if (offset > all.length || action.id && !all.some(m => m.id === action.id)) return;
  return { runId: this.state!.id, total: all.length, ...(!action.id && offset + 8 < all.length ? { next: offset + 8 } : {}),
   messages: (action.id ? all.filter(m => m.id === action.id) : all.slice(offset, offset + 8)).map(m => action.id && (actor === "lead" || m.from === actor || m.state === "received") ? { ...m } : { id: m.id, from: m.from, to: m.to, fromName: m.fromName, toName: m.toName, state: m.state, retryOf: m.retryOf }) };
 }
 async cancelSavedMessage(source: RunSnapshot, id: string, authorize: () => boolean): Promise<boolean> {
  const ticket = this.transition; await this.stopping;
  if (ticket !== this.transition || this.detached || !authorize() || this.observerFailed || this.shutdownFailed
   || JSON.stringify(source) !== JSON.stringify({ ...this.snapshot(), elapsedMs: source.elapsedMs }) || !this.state?.messageLedger) return false;
  const before = structuredClone(this.state.messageLedger);
  if (!cancelMessage(this.state.messageLedger, "lead", id)) return false;
  const published = this.publish(); if (!published) this.state.messageLedger = before;
  this.settleAfterExit(); return published;
 }
	settleAfterExit(): void {
		if (!this.completionOwner && !this.pendingDelivery() && this.state?.status === "waiting" && this.state.activeAgents === 0 && this.calls.size === 0 && this.quiescent()) void this.stop("completed");
	}
	/** Lost subtree confirmation latches even after a stop already wrote its terminal snapshot. */
	shutdownUnconfirmed(): void {
		this.shutdownFailed = true;
		if (this.active) { void this.stop("interrupted", "shutdown"); return; }
		if (this.state) { this.state.status = "interrupted"; this.state.reason = "shutdown"; this.publish(); }
	}
	/** Only pipe-owned adapters supply these IDs; records never carry executable work. */
	observeAgent(id: string, change: Partial<Pick<TeamRecord, "name" | "status" | "tools" | "failedTools" | "steps">>): void {
		const member = this.state?.team?.find(m => m.id === id);
		if (!member) return;
		Object.assign(member, change);
		if (change.status && ["completed", "failed", "stopped", "interrupted"].includes(change.status)) interruptTasks(this.state?.taskBoard, id);
		this.publish();
	}
 /** An explicit delegate recovery owns positive completion until its launcher returns. */
 holdCompletion(): ((failed: boolean) => void) | undefined {
  if (!this.active || this.completionOwner) return;
  const owner = Symbol(), generation = this.generation, id = this.state!.id;
  this.completionOwner = owner;
  return failed => {
   if (this.completionOwner !== owner || this.generation !== generation || this.state?.id !== id || !this.active) return;
   this.completionOwner = undefined; this.settled(false, failed);
  };
 }
	settled(aborted: boolean, failed = false): void {
		if (!this.active) return;
		if (aborted) { void this.stop("stopped"); return; }
		if (failed) { void this.stop("failed"); return; }
		if (this.completionOwner || this.state!.activeAgents > 0 || this.pendingDelivery()) { this.state!.status = "waiting"; this.publish(); return; }
		void this.stop("completed");
	}
	async stop(status: RunStatus = "stopped", reason = ""): Promise<void> {
		++this.transition;
		await this.close(status, reason);
	}
	private async close(status: RunStatus, reason = ""): Promise<void> {
  this.completionOwner = undefined;
		if (this.timer) clearTimeout(this.timer); this.timer = undefined;
		if (this.active) {
			if (status === "completed" && this.state!.messageLedger?.messages.some(m => m.runId === this.state!.id && ["pending", "offered", "unknown"].includes(m.state))) { status = "interrupted"; reason = "messages"; }
   if (status === "completed" && this.state!.taskBoard?.tasks.some(t => t.status !== "completed")) { status = "interrupted"; reason = "tasks"; }
			this.state = { ...this.snapshot()!, status, reason };
			interruptTasks(this.state.taskBoard);
   interruptMessages(this.state.messageLedger);
			const owner = this.state;
			const children = [...this.children]; this.children.clear();
			// Install shutdown before invoking observers: storage/UI failures cannot orphan children.
			this.stopping = Promise.allSettled(children.map(c => Promise.resolve().then(c.stop))).then(results => {
				if (results.some(r => r.status === "rejected")) {
					this.shutdownFailed = true;
					if (this.state === owner) { owner.reason = "shutdown"; owner.status = "interrupted"; this.publish(); }
				}
			});
			if (status !== "completed" && (status !== "interrupted" || (reason === "recording" || reason === "shutdown"))) {
				try { this.abort(); } catch { this.shutdownFailed = true; owner.reason = "shutdown"; }
			}
			this.publish();
		}
		await this.stopping;
	}
}
// pi loads extensions with separate module instances; share only by session identity.
function runs(): WeakMap<object, UltracodeRun> {
	const holder = globalThis as { [key: symbol]: WeakMap<object, UltracodeRun> | undefined };
	return holder[Symbol.for("sepia.ultracode.runs.v1")] ??= new WeakMap();
}
export function setUltracodeRun(session: object, run: UltracodeRun): void { runs().set(session, run); }
export function ultracodeRun(session: object): UltracodeRun | undefined { return runs().get(session); }
