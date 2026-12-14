/** Ephemeral host/operator authorization, distinct from worker transport.
 * These orders are never minted by a broker request and never persisted. */
import { randomUUID } from "node:crypto";
import { validTaskBinding, type TaskBinding } from "./task-workspace-store.ts";
export interface TaskLaunchPlan extends TaskBinding {
 owner: string; branch: string; generation: number; agent: string; definition: string;
}
const refused = (): never => { throw new Error("SEPIA_TASK_ORDER_REFUSED"); };
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
function validPlan(value: unknown): value is TaskLaunchPlan {
 if (!value || typeof value !== "object" || Array.isArray(value)) return false;
 const { owner, branch, generation, agent, definition, ...binding } = value as TaskLaunchPlan;
 return validTaskBinding(binding) && uuid(owner) && typeof branch === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(branch)
  && Number.isSafeInteger(generation) && generation >= 0 && generation <= 1_000_000
  && typeof agent === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(agent)
  && typeof definition === "string" && /^[a-f0-9]{64}$/.test(definition);
}
export interface TaskPermit {
 readonly plan: Readonly<TaskLaunchPlan>;
 current(): boolean;
 /** Exactly one host callback may cross the admission boundary. Failure consumes it. */
 commit<T>(start: () => T): T;
 revoke(): void;
}
export class TaskOrders {
 readonly #pending = new Map<string, { plan: TaskLaunchPlan; deadline: number; current: () => boolean }>();
 readonly #now: () => number;
 #closed = false;
 constructor(now = () => performance.now()) { this.#now = now; }
 issue(input: TaskLaunchPlan, current: () => boolean): string {
  const plan = structuredClone(input);
  if (this.#closed || !validPlan(plan) || !current()) return refused();
  const now = this.#now();
  for (const [id, value] of this.#pending) if (value.deadline <= now) this.#pending.delete(id);
  if (this.#pending.size >= 8) return refused();
  const id = randomUUID();
  this.#pending.set(id, { plan, deadline: now + 30_000, current }); return id;
 }
 consume(id: string, input: TaskLaunchPlan): TaskPermit {
  const order = this.#pending.get(id);
  // Even a malformed presentation burns its order. It never silently retries.
  this.#pending.delete(id);
  if (this.#closed || !order || !validPlan(input) || JSON.stringify(input) !== JSON.stringify(order.plan)
   || order.deadline <= this.#now() || !order.current()) return refused();
  const plan = Object.freeze(structuredClone(order.plan)); let used = false, admitted = false, revoked = false;
  const current = () => !this.#closed && !revoked && (admitted || this.#now() < order.deadline) && order.current();
  return Object.freeze({ plan, current, revoke: () => { revoked = true; }, commit: <T>(start: () => T): T => {
   if (used) return refused();
   used = true; // Consume before calling the external freshness predicate.
   try {
    if (!current()) return refused();
    const result = start(); // Last, synchronous native dispatch after all preparation.
    if (result && typeof (result as { then?: unknown }).then === "function") return refused();
    admitted = true; return result;
   } catch (error) { revoked = true; throw error; }
  } });
 }
 close(): void { this.#closed = true; this.#pending.clear(); }
}
