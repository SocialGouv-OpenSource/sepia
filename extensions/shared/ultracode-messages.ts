/** Bounded delivery observations. Receiving is not processing or completion of effects. */
import { randomUUID } from "node:crypto";
import { recoveryId } from "./ultracode-recovery.ts";
import { printable } from "./visible.ts";
export const MESSAGE_LIMIT = 128;
export type DeliveryState = "pending" | "offered" | "received" | "canceled" | "unknown";
export interface DurableMessage {
 id: string; runId: string; from: string; to: string; fromName: string; toName: string;
 body: string; state: DeliveryState; retryOf?: string;
}
export interface MessageLedger { revision: number; messages: DurableMessage[] }
export interface MessageTarget { id: string; name: string }
export interface MessageRef { runId: string; id: string }
const actor = (v: unknown): v is string => v === "lead" || recoveryId(v);
const name = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(v);
export function messageBody(v: unknown): v is string {
 return typeof v === "string" && v.length > 0 && v.length <= 4096 && printable(v) === v && Buffer.byteLength(JSON.stringify(v)) <= 4096;
}
export function validMessageRef(v: unknown): v is MessageRef {
 if (!v || typeof v !== "object") return false;
 const r = v as MessageRef; return recoveryId(r.runId) && recoveryId(r.id);
}
export function validMessage(v: unknown): v is DurableMessage {
 if (!v || typeof v !== "object") return false;
 const m = v as DurableMessage;
 return recoveryId(m.id) && recoveryId(m.runId) && actor(m.from) && actor(m.to) && m.from !== m.to
  && name(m.fromName) && name(m.toName) && messageBody(m.body)
  && ["pending", "offered", "received", "canceled", "unknown"].includes(m.state)
  && (m.retryOf === undefined || recoveryId(m.retryOf));
}
function copy(m: DurableMessage): DurableMessage {
 return { id: m.id, runId: m.runId, from: m.from, to: m.to, fromName: m.fromName, toName: m.toName, body: m.body, state: m.state, ...(m.retryOf ? { retryOf: m.retryOf } : {}) };
}
export function restoredMessages(value: unknown, actors: ReadonlySet<string>, interrupted = true): MessageLedger | undefined {
 if (!value || typeof value !== "object") return;
 const v = value as MessageLedger;
 if (!Number.isSafeInteger(v.revision) || v.revision < 0 || v.revision > 100_000 || !Array.isArray(v.messages) || v.messages.length > MESSAGE_LIMIT) return;
 const messages: DurableMessage[] = [], seen = new Map<string, DurableMessage>();
 for (const m of v.messages) {
  if (!validMessage(m) || seen.has(m.id) || !actors.has(m.from) || !actors.has(m.to)) return;
  if (m.retryOf) { const prior = seen.get(m.retryOf); if (!prior || m.from !== "lead" || prior.body !== m.body) return; }
  seen.set(m.id, m); messages.push({ ...copy(m), state: interrupted && m.state === "offered" ? "unknown" : m.state });
 }
 return { revision: v.revision, messages };
}
export function validMessageTransition(before: DurableMessage | undefined, after: DurableMessage, checkpoint = false): boolean {
 if (!before) return checkpoint || after.state === "pending";
 if (JSON.stringify({ ...before, state: after.state }) !== JSON.stringify(after)) return false;
 return before.state === after.state || before.state === "pending" && ["offered", "canceled"].includes(after.state)
  || before.state === "offered" && (after.state === "received" || after.state === "unknown");
}
export function enqueueMessages(ledger: MessageLedger, runId: string, from: MessageTarget, targets: readonly MessageTarget[], body: string, retryOf?: string): DurableMessage[] | undefined {
 if (!recoveryId(runId) || !actor(from.id) || !name(from.name) || !messageBody(body) || targets.length === 0
  || ledger.messages.length + targets.length > MESSAGE_LIMIT || new Set(targets.map(t => t.id)).size !== targets.length
  || targets.some(t => !actor(t.id) || !name(t.name) || t.id === from.id)) return;
 if (retryOf) { const prior = ledger.messages.find(m => m.id === retryOf); if (from.id !== "lead" || targets.length !== 1 || !prior || prior.body !== body || !["pending", "unknown"].includes(prior.state)) return; }
 const added = targets.map(to => ({ id: randomUUID(), runId, from: from.id, to: to.id, fromName: from.name, toName: to.name, body, state: "pending" as const, ...(retryOf ? { retryOf } : {}) }));
 if (retryOf) { const prior = ledger.messages.find(m => m.id === retryOf)!; if (prior.state === "pending") prior.state = "canceled"; }
 ledger.messages.push(...added); ledger.revision++; return added.map(copy);
}
/** An offer is persisted BEFORE returning content. Lost responses are never automatically retried. */
export function offerMessage(ledger: MessageLedger, runId: string, recipient: string, ref: MessageRef): DurableMessage | undefined {
 const m = ledger.messages.find(m => m.id === ref.id);
 if (!m || ref.runId !== runId || m.runId !== runId || m.to !== recipient || m.state !== "pending") return;
 m.state = "offered"; ledger.revision++; return copy(m);
}
export function acknowledgeMessage(ledger: MessageLedger, runId: string, recipient: string, ref: MessageRef): boolean {
 const m = ledger.messages.find(m => m.id === ref.id);
 if (!m || ref.runId !== runId || m.runId !== runId || m.to !== recipient || !["offered", "received"].includes(m.state)) return false;
 if (m.state !== "received") { m.state = "received"; ledger.revision++; } return true;
}
export function cancelMessage(ledger: MessageLedger, actorId: string, id: string): boolean {
 const m = ledger.messages.find(m => m.id === id);
 if (!m || actorId !== "lead" && actorId !== m.from || m.state !== "pending") return false;
 m.state = "canceled"; ledger.revision++; return true;
}
export function interruptMessages(ledger: MessageLedger | undefined): void {
 if (!ledger || !ledger.messages.some(m => m.state === "offered")) return;
 for (const m of ledger.messages) if (m.state === "offered") m.state = "unknown";
 ledger.revision++;
}

export interface MessageAction { id?: string; offset?: number; cancel?: boolean }
export interface MessageView { runId: string; total: number; next?: number; messages: Partial<DurableMessage>[] }
export interface SendReceipt { runId: string; deliveries: { id: string; toName: string }[] }
export function validMessageAction(v: unknown): v is MessageAction {
 if (!v || typeof v !== "object") return false;
 const a = v as MessageAction;
 return (a.id === undefined || recoveryId(a.id)) && (a.offset === undefined || Number.isSafeInteger(a.offset) && a.offset >= 0 && a.offset <= MESSAGE_LIMIT)
  && !(a.id !== undefined && a.offset !== undefined) && (a.cancel === undefined || typeof a.cancel === "boolean" && !!a.id);
}
export function validMessageView(v: unknown): v is MessageView {
 if (!v || typeof v !== "object" || Buffer.byteLength(JSON.stringify(v)) > 12_288) return false;
 const a = v as MessageView;
 return recoveryId(a.runId) && Number.isSafeInteger(a.total) && a.total >= 0 && a.total <= MESSAGE_LIMIT
  && (a.next === undefined || Number.isSafeInteger(a.next) && a.next >= 0 && a.next < a.total)
  && Array.isArray(a.messages) && a.messages.length <= 8 && a.messages.every(m => m && recoveryId(m.id) && actor(m.from) && actor(m.to)
   && name(m.fromName) && name(m.toName) && ["pending", "offered", "received", "canceled", "unknown"].includes(m.state!)
   && (m.body === undefined || messageBody(m.body)) && (m.retryOf === undefined || recoveryId(m.retryOf)));
}
export function validSendReceipt(v: unknown): v is SendReceipt {
 if (!v || typeof v !== "object") return false;
 const r = v as SendReceipt;
 return recoveryId(r.runId) && Array.isArray(r.deliveries) && r.deliveries.length > 0 && r.deliveries.length <= 64
  && new Set(r.deliveries.map(d => d?.id)).size === r.deliveries.length && r.deliveries.every(d => d && recoveryId(d.id) && name(d.toName));
}

export const DURABLE_MESSAGE_TYPE = "sepia-durable-team-message-v1";
export interface MessageBinding { runId: string; generation: number; authorized(): boolean }
export type MessageResend = (message: DurableMessage, to: string, ctx: import("@earendil-works/pi-coding-agent").ExtensionContext, binding: MessageBinding) => Promise<SendReceipt | undefined>;
function resenders(): WeakMap<object, MessageResend> {
 const holder = globalThis as { [key: symbol]: WeakMap<object, MessageResend> | undefined };
 return holder[Symbol.for("sepia.ultracode.messages.v1")] ??= new WeakMap();
}
export function setMessageResender(session: object, resend: MessageResend): void { resenders().set(session, resend); }
export function messageResender(session: object): MessageResend | undefined { return resenders().get(session); }

function accessChecks(): WeakMap<object, () => Promise<boolean>> {
 const holder = globalThis as { [key: symbol]: WeakMap<object, () => Promise<boolean>> | undefined };
 return holder[Symbol.for("sepia.ultracode.message-access.v1")] ??= new WeakMap();
}
export function setMessageAccess(session: object, check: () => Promise<boolean>): void { accessChecks().set(session, check); }
export async function messageAccess(session: object): Promise<boolean> {
 try { const check = accessChecks().get(session); return check ? await check() : false; } catch { return false; }
}
