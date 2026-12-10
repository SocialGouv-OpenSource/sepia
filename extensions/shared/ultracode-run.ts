/** Observations and admission budgets, never an effect journal or a replay queue. */
import { randomUUID } from "node:crypto";
import { printable } from "./visible.ts";

export interface RunBudget { tools: number; agents: number; minutes: number }
export const DEFAULT_BUDGET: Readonly<RunBudget> = Object.freeze({ tools: 256, agents: 16, minutes: 30 });
export type RunStatus = "running" | "waiting" | "completed" | "failed" | "stopped" | "budget" | "interrupted";
export interface TeamRecord {
	id: string; parent: string; name: string; task: string; status: "reserved" | "running" | "idle" | "completed" | "failed" | "stopped" | "interrupted";
	tools: number; failedTools: number; steps: { content: string; status: string }[];
}
export interface RunSnapshot {
	team?: TeamRecord[];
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
export function restoredRun(value: unknown): RunSnapshot | undefined {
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
				|| !integer(member.tools, 0, v.tools) || !integer(member.failedTools, 0, member.tools) || !Array.isArray(member.steps) || member.steps.length > 8) return;
			const steps: TeamRecord["steps"] = [];
			for (const step of member.steps) {
				if (!step || typeof step.content !== "string" || !["pending", "in_progress", "completed"].includes(step.status)) return;
				steps.push({ content: clean(step.content), status: step.status });
			}
			ids.add(member.id);
			team.push({ id: member.id, parent: member.parent, name: clean(member.name), task: clean(member.task), status: ["reserved", "running", "idle"].includes(member.status) ? "interrupted" : member.status, tools: member.tools, failedTools: member.failedTools, steps });
		}
	}
	const steps: RunSnapshot["steps"] = [];
	for (const step of v.steps) {
		if (!step || typeof step.content !== "string" || !["pending", "in_progress", "completed"].includes(step.status)) return;
		steps.push({ content: clean(step.content), status: step.status });
	}
	return { version: 1, id: v.id, status: v.status === "running" || v.status === "waiting" ? "interrupted" : v.status, startedAt: v.startedAt, elapsedMs: v.elapsedMs, budget: { tools: v.budget.tools, agents: v.budget.agents, minutes: v.budget.minutes }, tools: v.tools, agents: v.agents, failedTools: v.failedTools, pendingTools: v.pendingTools, activeAgents: v.activeAgents, reason: clean(v.reason), steps, ...(team ? { team } : {}), ...(v.requestId ? { requestId: v.requestId } : {}), ...(continuation ? { continuation } : {}) };
}

/** Rebuild bounded observations from atomic summary-and-delta entries, never executable work. */
export function observedRun(entries: readonly { type: string; customType?: string; data?: unknown }[]): RunSnapshot | undefined {
	let saved: RunSnapshot | undefined, damaged = false;
	for (const entry of entries) {
		if (entry.type !== "custom" || entry.customType !== "sepia-ultracode-run-v1") continue;
		const raw = entry.data as RunSnapshot & { teamCount?: number; teamDelta?: TeamRecord[] };
		const next = restoredRun(raw);
		if (next?.id !== saved?.id) damaged = false;
		if (!next) { saved = undefined; continue; }
		if (raw.teamCount !== undefined) {
			const team = new Map((saved?.id === next.id ? saved.team ?? [] : []).map(member => [member.id, member]));
			if (!integer(raw.teamCount, 0, 64) || !Array.isArray(raw.teamDelta) || raw.teamDelta.length > 64) damaged = true;
			else {
				const changed = new Set<string>();
				for (const member of raw.teamDelta) {
					if (!member || typeof member.id !== "string" || changed.has(member.id)) { damaged = true; break; }
					changed.add(member.id); team.set(member.id, member);
				}
			}
			const merged = restoredRun({ ...next, team: [...team.values()] });
			if (!merged || team.size !== raw.teamCount) damaged = true;
			saved = merged ?? next;
		} else saved = next;
		if (damaged) { saved.status = "interrupted"; saved.reason = "recording"; }
	}
	return saved;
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
	private children = new Set<{ busy: boolean; stop: () => Promise<unknown> }>();
	private stopping: Promise<void> = Promise.resolve();
	private transition = 0;
	private incarnation = 0;
	get generation(): number { return this.incarnation; }
	private observerFailed = false;
	private shutdownFailed = false;
	private changed: (snapshot: RunSnapshot) => void;
	private abort: () => void;
	private now: () => number;
	private quiescent: () => boolean;
	constructor(changed: (snapshot: RunSnapshot) => void, abort: () => void, now = () => performance.now(), quiescent = () => false) { this.changed = changed; this.abort = abort; this.now = now; this.quiescent = quiescent; }
	snapshot(): RunSnapshot | undefined {
		if (!this.state) return;
		return structuredClone({ ...this.state, ...(this.active ? { elapsedMs: Math.max(0, Math.floor(this.now() - this.start)) } : {}) });
	}
	get active(): boolean { return this.state?.status === "running" || this.state?.status === "waiting"; }
	private publish(): void {
		const value = this.snapshot();
		if (!value || this.observerFailed) return;
		try { this.changed(value); }
		catch { this.observerFailed = true; void this.stop("interrupted", "recording"); }
	}
	async restore(value?: RunSnapshot): Promise<void> {
		const ticket = ++this.transition;
		await this.close("interrupted");
		if (ticket !== this.transition) return;
		this.incarnation++;
		this.state = value ? restoredRun(value) : undefined;
		this.guarded = this.observerFailed || this.shutdownFailed;
		this.calls.clear();
		this.publish();
	}
	async begin(budget: RunBudget): Promise<void> {
		const ticket = ++this.transition;
		await this.close("interrupted");
		if (ticket !== this.transition) return;
		if (this.observerFailed || this.shutdownFailed) throw new Error("Ultracode tracking or shutdown failed; inspect the session before restarting");
		if (!validBudget(budget)) throw new Error("Invalid Ultracode budget");
		this.incarnation++;
		this.start = this.now(); this.guarded = true; this.calls.clear();
		this.state = { version: 1, id: randomUUID(), status: "running", startedAt: Date.now(), elapsedMs: 0, budget: { ...budget }, tools: 0, agents: 0, failedTools: 0, pendingTools: 0, activeAgents: 0, reason: "", steps: [], team: [] };
		const owner = this.state;
		this.timer = setTimeout(() => { if (this.state === owner) void this.stop("budget", "time"); }, budget.minutes * 60_000); this.timer.unref();
		this.publish();
	}
	/** Bind only after the runtime persisted the originating user request. */
	anchorRequest(id: string): void {
		if (this.active && !this.state!.requestId && requestId(id)) { this.state!.requestId = id; this.publish(); }
	}
	/** The operator approved this exact terminal observation, on this branch. */
	async resume(source: RunSnapshot, budget: RunBudget, authorize = () => true): Promise<boolean> {
		const ticket = ++this.transition;
		await this.stopping;
		if (ticket !== this.transition || this.observerFailed || this.shutdownFailed || this.active) return false;
		try { if (!authorize()) return false; } catch { return false; }
		const saved = restoredRun(source);
		if (!saved || JSON.stringify(restoredRun(this.snapshot())) !== JSON.stringify(saved) || !resumable(saved, budget)) return false;
		this.incarnation++;
		this.start = this.now() - saved.elapsedMs; this.guarded = true; this.calls.clear();
		this.state = { ...saved, id: randomUUID(), status: "running", startedAt: Date.now(), budget: { ...budget }, pendingTools: 0, activeAgents: 0, reason: "",
			continuation: { workflowId: saved.continuation?.workflowId ?? saved.id, sourceId: saved.id, attempt: (saved.continuation?.attempt ?? 1) + 1, unsettledTools: saved.pendingTools, unfinishedAgents: saved.activeAgents } };
		const owner = this.state;
		this.timer = setTimeout(() => { if (owner === this.state) void this.stop("budget", "time"); }, budget.minutes * 60_000 - saved.elapsedMs); this.timer.unref();
		this.publish();
		return this.active && !this.observerFailed;
	}
	/** A fresh ordinary user request leaves the previous observation visible, without its gate. */
	async release(): Promise<void> { const ticket = ++this.transition; await this.close("interrupted"); if (ticket === this.transition && !this.observerFailed && !this.shutdownFailed) this.guarded = false; }
	private available(): boolean {
		if (this.observerFailed || this.shutdownFailed) return false;
		if (!this.guarded) return true;
		if (!this.active) return false;
		if (this.now() - this.start >= this.state!.budget.minutes * 60_000) { void this.stop("budget", "time"); return false; }
		return true;
	}
	admitTool(id: string, actor?: string): boolean {
		if (!this.available()) return false;
		if (!this.active) return true;
		if (this.state!.tools >= this.state!.budget.tools) { void this.stop("budget", "tools"); return false; }
		const member = this.state!.team?.find(m => m.id === actor); if (member) member.tools++;
		this.state!.tools++; this.calls.add(JSON.stringify([actor ?? "lead", id])); this.state!.pendingTools = this.calls.size; this.publish(); return this.active;
	}
	result(id: string, error: boolean, todos?: unknown, actor?: string): void {
		if (!this.calls.delete(JSON.stringify([actor ?? "lead", id])) || !this.state) return;
		this.state.pendingTools = this.calls.size;
		const member = this.state.team?.find(m => m.id === actor);
		if (error) { this.state.failedTools++; if (member) member.failedTools++; }
		if (!error && Array.isArray(todos)) (member ?? this.state).steps = todos.slice(0, member ? 8 : 24).flatMap(t => t && typeof t.content === "string" && ["pending", "in_progress", "completed"].includes(t.status) ? [{ content: clean(t.content), status: t.status }] : []);
		this.publish();
	}
	/** Counts attempts before awaiting provider consent; parallel admissions cannot oversubscribe. */
	reserveAgent(member?: { id: string; parent: string; name: string; task: string }): { allowed(): boolean; attach(stop: () => Promise<unknown>): (busy: boolean) => void } | undefined {
		if (!this.available()) return;
		const owner = this.state;
		if (this.active) {
			if (owner!.agents >= owner!.budget.agents) { void this.stop("budget", "agents"); return; }
			if (member && (!uuid(member.id) || owner!.team?.some(m => m.id === member.id) || (member.parent !== "lead" && !owner!.team?.some(m => m.id === member.parent)))) return;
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
	settleAfterExit(): void {
		if (this.state?.status === "waiting" && this.state.activeAgents === 0 && this.calls.size === 0 && this.quiescent()) void this.stop("completed");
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
		Object.assign(member, change); this.publish();
	}
	settled(aborted: boolean, failed = false): void {
		if (!this.active) return;
		if (aborted) { void this.stop("stopped"); return; }
		if (failed) { void this.stop("failed"); return; }
		if (this.state!.activeAgents > 0) { this.state!.status = "waiting"; this.publish(); return; }
		void this.stop("completed");
	}
	async stop(status: RunStatus = "stopped", reason = ""): Promise<void> {
		++this.transition;
		await this.close(status, reason);
	}
	private async close(status: RunStatus, reason = ""): Promise<void> {
		if (this.timer) clearTimeout(this.timer); this.timer = undefined;
		if (this.active) {
			this.state = { ...this.snapshot()!, status, reason };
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
