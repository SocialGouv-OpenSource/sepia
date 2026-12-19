import { messageAccess, messageBody, validMessageRef, validMessageAction, validMessageView, validMessage, validSendReceipt, type MessageAction, type MessageView, type DurableMessage, type MessageRef, type SendReceipt } from "./ultracode-messages.ts";
/** Bounded internal RPC over the existing parent/child pipes. No new listener or authority file. */
import { randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionContext, RpcExtensionUIRequest, RpcExtensionUIResponse } from "@earendil-works/pi-coding-agent";
import { ultracodeRun, UltracodeRun, type TeamRecord } from "./ultracode-run.ts";
import { validTaskAction, validTaskReply, type TaskAction, type TaskReply } from "./ultracode-tasks.ts";
import { validRecipe, validCheckpoint, recoveryFields, recoveryText, validContextAction, validContextReply, type RecoveryBinding, type AgentRecipe, type AgentCheckpoint, type ContextAction, type ContextReply } from "./ultracode-recovery.ts";
import { printable } from "./visible.ts";
import { tr } from "./words.ts";

export const TEAM_RPC = "sepia-ultracode-team-v1";
export const TEAM_SEAL = "sepia-ultracode-team-closed-v1";
export const TEAM_ENV = "SEPIA_ULTRACODE_TEAM";
export const TEAM_COMMAND = "sepia-ultracode-team";
const MAX_BYTES = 16_384;
const clean = (value: string) => printable(value.slice(0, 160).replace(/[\r\n]/g, " ")).slice(0, 160);
type Request = { op: "message-probe" } | { op: "send"; id: string; targets: { name: string; grantLease?: string }[]; body: string }
 | { op: "messages"; id: string; action: MessageAction } | { op: "offer" | "ack" | "message-current"; ref: MessageRef } | { op: "probe" } | { op: "tool"; id: string; name?: string } | { op: "tasks"; id: string; action: TaskAction } | { op: "result"; id: string; error: boolean; steps?: TeamRecord["steps"] }
	| { op: "contexts"; id: string; action: ContextAction } | { op: "turn"; checkpoint: AgentCheckpoint; terminal: boolean }
	| { op: "reserve"; name: string; task: string; recipe?: AgentRecipe; resumedFrom?: string } | { op: "forward"; id: string; request: Request }
	| { op: "ended"; sealed: boolean; maySettle: boolean; status: "completed" | "failed" | "stopped" }
	| { op: "attach"; name?: string; grantLease?: string } | { op: "activity"; busy: boolean } | { op: "finish"; status: "completed" | "failed" | "stopped" };
interface Reply { ok: boolean; id?: string; tasks?: TaskReply; contexts?: ContextReply; messages?: MessageView; offered?: DurableMessage; sent?: SendReceipt }
export type Endpoint = (request: Request) => Promise<Reply>;
const denied = (): Reply => ({ ok: false });
function valid(value: unknown, depth = 0): value is Request {
	if (!value || typeof value !== "object" || depth > 8) return false;
	const r = value as Request;
	const id = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 256;
	switch (r.op) {
		case "probe": case "message-probe": return true;
  case "send": return id(r.id) && messageBody(r.body) && Array.isArray(r.targets) && r.targets.length > 0 && r.targets.length <= 64 && r.targets.every(t => t && typeof t.name === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(t.name) && (t.grantLease === undefined || id(t.grantLease)));
  case "messages": return id(r.id) && validMessageAction(r.action);
  case "offer": case "ack": case "message-current": return validMessageRef(r.ref);
		case "attach": return (r.name === undefined || (typeof r.name === "string" && r.name.length <= 160)) && (r.grantLease === undefined || id(r.grantLease));
		case "tool": return id(r.id) && (r.name === undefined || (typeof r.name === "string" && r.name.length <= 64));
		case "tasks": return id(r.id) && validTaskAction(r.action);
		case "result": return id(r.id) && typeof r.error === "boolean" && (r.steps === undefined || (Array.isArray(r.steps) && r.steps.length <= 8 && r.steps.every(s => s && typeof s.content === "string" && s.content.length <= 160 && ["pending", "in_progress", "completed"].includes(s.status))));
		case "contexts": return id(r.id) && validContextAction(r.action);
  case "turn": return validCheckpoint(r.checkpoint) && typeof r.terminal === "boolean";
		case "reserve": return (r.recipe === undefined || validRecipe(r.recipe)) && (r.resumedFrom === undefined || id(r.resumedFrom)) && typeof r.name === "string" && r.name.length <= 160 && typeof r.task === "string" && r.task.length <= 160;
		case "forward": return id(r.id) && valid(r.request, depth + 1);
		case "activity": return typeof r.busy === "boolean";
		case "ended": return typeof r.sealed === "boolean" && typeof r.maySettle === "boolean" && ["completed", "failed", "stopped"].includes(r.status);
		case "finish": return ["completed", "failed", "stopped"].includes(r.status);
		default: return false;
	}
}

/** A scope is captured before provider consent and never follows a later run or branch. */
export class TeamScope {
	readonly id: string;
	private readonly epoch: string | undefined;
	private readonly generation: number;
	private readonly managed: boolean;
	private readonly children = new Map<string, TeamScope>();
	private readonly calls = new Set<string>();
	private stopping?: Promise<unknown>;
	private activity?: (busy: boolean) => void;
	private closed = false;
	private ended = false;
	private stop: () => Promise<unknown>;
	private readonly run: UltracodeRun;
	private readonly parentAvailable: () => boolean;
	private readonly reservation: ReturnType<UltracodeRun["reserveAgent"]>;
	constructor(run: UltracodeRun, id = "lead", stop: () => Promise<unknown> = async () => {}, reservation?: ReturnType<UltracodeRun["reserveAgent"]>, parentAvailable = () => true) {
		this.run = run; this.generation = run.generation; this.parentAvailable = parentAvailable;
		this.id = id; this.epoch = run.snapshot()?.id; this.managed = run.active; this.stop = stop; this.reservation = reservation;
	}
	private current(): boolean { return this.generation === this.run.generation && this.epoch === this.run.snapshot()?.id; }
	private available(): boolean { return !this.closed && this.parentAvailable() && this.current() && (!this.managed || this.run.active) && (this.reservation?.allowed() ?? true); }
	setStop(stop: () => Promise<unknown>): void { this.stop = stop; }
 messagesAvailable(): boolean { return this.available() && this.managed && this.run.messageScopeCurrent(); }
	private observed(): Reply { return { ok: !this.managed || this.run.observationsCurrent }; }
	private repeated(): Reply { return { ok: !this.managed || this.run.canRepeatObservation() }; }
	private shutdown(): Promise<unknown> { return this.stopping ??= Promise.resolve().then(() => this.stop()); }
	async request(value: Request): Promise<Reply> {
		if (!valid(value) || !this.current()) return denied();
		if (value.op === "forward") return this.children.get(value.id)?.request(value.request) ?? denied();
		if (value.op === "result") {
			if (!this.calls.delete(value.id)) return denied();
			return { ok: !this.managed || this.run.result(`${this.id}:${value.id}`, value.error, value.steps, this.id) };
		}
		if (value.op === "ended") {
			if (this.ended) return this.repeated();
			// During branch restoration the old process must still report whether
			// its subtree stopped. This acknowledges cleanup only, never a new write.
			const draining = this.run.branchDetached;
			this.ended = true;
			const uncertain = !value.sealed && [...this.children.values()].some(child => child.activity !== undefined && !child.ended);
			for (const child of this.children.values()) child.reconcile(uncertain ? "interrupted" : "stopped");
			if (uncertain) this.run.shutdownUnconfirmed();
			if (!this.closed) { this.closed = true; this.activity?.(false); this.run.observeAgent(this.id, { status: value.status }); }
			if (value.maySettle) this.run.settleAfterExit();
			if (draining) return { ok: true };
			// First exit may publish descendant settlement even after the parent's finish.
			return this.observed();
		}
		if (value.op === "finish") {
			if (this.closed) return this.repeated();
			this.closed = true; this.activity?.(false);
			this.run.observeAgent(this.id, { status: value.status });
			return this.observed();
		}
		if (value.op === "activity" && this.closed && !value.busy) return this.repeated();
		if (!this.available()) return denied();
		switch (value.op) {
			case "probe": return { ok: true };
   case "message-probe": return { ok: this.messagesAvailable() };
   case "send": {
    const sent = this.managed ? this.run.sendMessages(this.id, `${this.id}:${value.id}`, value.targets, value.body) : undefined;
    return sent ? { ok: true, sent: { runId: this.run.snapshot()!.id, deliveries: sent.map(m => ({ id: m.id, toName: m.toName })) } } : denied();
   }
   case "messages": { const messages = this.managed ? this.run.messages(this.id, `${this.id}:${value.id}`, value.action) : undefined; return messages ? { ok: true, messages } : denied(); }
   case "offer": { const offered = this.managed ? this.run.offerMessage(this.id, value.ref) : undefined; return offered ? { ok: true, offered } : denied(); }
   case "ack": return { ok: this.managed && this.run.acknowledgeMessage(this.id, value.ref) };
   case "message-current": return { ok: this.managed && this.run.messageCurrent(this.id, value.ref) };
			case "contexts": {
    const contexts = this.managed ? this.run.contexts(this.id, value.action, `${this.id}:${value.id}`) : undefined;
    return contexts ? { ok: true, contexts } : denied();
   }
   case "turn": {
    if (!this.managed || !this.activity || !this.run.checkpointAgent(this.id, value.checkpoint, value.terminal)) return denied();
    this.activity(false);
    if (value.terminal) this.closed = true;
    const ok = this.run.observationsCurrent;
    if (!ok && !this.run.branchDetached) this.run.observeAgent(this.id, { status: "interrupted" });
    return { ok };
   }
			case "tasks": {
				const tasks = this.managed ? this.run.tasks(this.id, value.action, `${this.id}:${value.id}`) : undefined;
				return tasks ? { ok: true, tasks } : denied();
			}
			case "tool": {
				if (this.calls.has(value.id) || this.calls.size >= 4096) return denied();
				if (this.managed && !this.run.admitTool(`${this.id}:${value.id}`, this.id, value.name)) return denied();
				this.calls.add(value.id);
				return { ok: this.available() };
			}
			case "reserve": {
				if (this.children.size >= 64 || value.resumedFrom !== undefined && this.id !== "lead") return denied();
				const id = randomUUID();
				const reservation = this.run.reserveAgent({ id, parent: this.id, name: value.name, task: value.task, ...recoveryFields(value) });
				if (!reservation) return denied();
				const scope = new TeamScope(this.run, id, () => this.shutdown(), reservation, () => this.available());
				this.children.set(id, scope);
				return { ok: true, id };
			}
			case "attach":
				if (!this.reservation || this.activity) return denied();
    if (value.grantLease && (!value.name || !this.run.bindMailbox(this.id, value.name, value.grantLease))) return denied();
				this.activity = this.reservation.attach(() => this.shutdown());
				if (!this.available()) return denied();
				this.run.observeAgent(this.id, { status: "running", ...(value.name ? { name: clean(value.name) } : {}) });
				return { ok: this.available() };
			case "activity":
				if (!this.activity) return denied();
				this.activity(value.busy);
				this.run.observeAgent(this.id, { status: value.busy ? "running" : "idle" });
				return { ok: this.available() };
		}
	}
	private reconcile(status: "interrupted" | "stopped"): void {
		for (const child of this.children.values()) child.reconcile(status);
		if (!this.closed) { this.closed = true; this.activity?.(false); this.run.observeAgent(this.id, { status }); }
		this.ended = true;
	}
	child(id: string): TeamScope | undefined { return this.children.get(id); }
}

function remotes(): WeakMap<object, Endpoint> {
	const holder = globalThis as { [key: symbol]: WeakMap<object, Endpoint> | undefined };
	return holder[Symbol.for("sepia.ultracode.team.v1")] ??= new WeakMap();
}
const roots = new WeakMap<UltracodeRun, TeamScope>();
export interface TeamAdmission {
	managed: boolean;
	sealed(): boolean;
	exited(status: "completed" | "failed" | "stopped", maySettle?: boolean): Promise<void>;
	allowed(): Promise<boolean>;
	attach(stop: () => Promise<unknown>, name?: string, grantLease?: string, messageAccess?: () => Promise<boolean>): Promise<(busy: boolean) => void>;
	finish(status: "completed" | "failed" | "stopped"): Promise<void>;
 turn(output: string, outcome: AgentCheckpoint["outcome"], terminal: boolean, incomplete?: boolean): Promise<boolean>;
	relay(request: RpcExtensionUIRequest): Promise<RpcExtensionUIResponse | undefined>;
}
export async function reserveTeamAgent(session: object, name: string, task: string, recipe?: AgentRecipe, resumedFrom?: string, binding?: RecoveryBinding): Promise<TeamAdmission | undefined> {
	let endpoint = remotes().get(session);
	const run = ultracodeRun(session);
 const recoveryCurrent = () => {
  if (!resumedFrom) return true;
  try { return !!binding && !!run?.active && run.generation === binding.generation && run.snapshot()?.id === binding.runId && binding.authorized(); } catch { return false; }
 };
 if (!recoveryCurrent() || resumedFrom !== undefined && endpoint !== undefined) return;
	if (!endpoint && !run?.active) {
		const admission = run?.reserveAgent();
		if (run && !admission) return;
		return { managed: false, sealed: () => true, exited: async () => {}, allowed: async () => admission?.allowed() ?? true, attach: async stop => admission?.attach(stop) ?? (() => {}), finish: async () => {}, turn: async () => true, relay: async () => undefined };
	}
	let root: TeamScope | undefined;
	if (!endpoint && run) {
		root = roots.get(run);
		if (!root || !(await root.request({ op: "probe" })).ok) { if (!recoveryCurrent()) return; root = new TeamScope(run); roots.set(run, root); }
		endpoint = r => root!.request(r);
	}
	if (!endpoint || !recoveryCurrent()) return;
	const response = await endpoint({ op: "reserve", name: clean(name), task: clean(task), ...(recipe ? { recipe } : {}), ...(resumedFrom ? { resumedFrom } : {}) });
	if (!response.ok || !response.id || !recoveryCurrent()) return;
	let sealed = false;
 let allowedMessages: (() => Promise<boolean>) | undefined;
	const id = response.id, parent = endpoint;
	let serial: Promise<unknown> = Promise.resolve(), turn = 0;
 const send: Endpoint = r => { const reply = serial.then(() => parent({ op: "forward", id, request: r })); serial = reply.catch(() => {}); return reply; };
	return {
		managed: true,
		sealed: () => sealed,
		exited: async (status, maySettle = false) => { await send({ op: "ended", status, sealed, maySettle }); },
		allowed: async () => recoveryCurrent() && (await send({ op: "probe" })).ok && recoveryCurrent(),
		attach: async (stop, name, grantLease, messageAccess) => {
   allowedMessages = messageAccess;
			root?.child(id)?.setStop(stop);
			if (!recoveryCurrent() || !(await send({ op: "attach", ...(name ? { name: clean(name) } : {}), ...(grantLease ? { grantLease } : {}) })).ok || !recoveryCurrent()) throw new Error(tr("ultra.blocked"));
			return busy => { void send({ op: "activity", busy }).then(r => { if (!r.ok) void stop(); }).catch(() => { void stop(); }); };
		},
		finish: async status => { await send({ op: "finish", status }); },
  turn: async (output, outcome, terminal, incomplete = false) => { const text = recoveryText(output); return (await send({ op: "turn", checkpoint: { turn: ++turn, ...text, truncated: text.truncated || incomplete, outcome }, terminal })).ok; },
		relay: async request => {
			if (request.method === "setStatus" && request.statusKey === TEAM_SEAL) { sealed = request.statusText === "settled"; return; }
			if (request.method !== "input" || request.title !== TEAM_RPC) return;
			let result = denied();
			try {
				if (typeof request.placeholder === "string" && Buffer.byteLength(request.placeholder) <= MAX_BYTES) {
					const value: unknown = JSON.parse(request.placeholder);
					if (valid(value) && value.op !== "turn" && value.op !== "attach") {
      const messageRequest = (v: Request): boolean => v.op === "forward" ? messageRequest(v.request) : ["send", "messages", "offer", "ack", "message-current", "message-probe"].includes(v.op);
      if (!messageRequest(value) || allowedMessages && await allowedMessages()) {
       const reply = await send(value);
       if (!messageRequest(value)) result = reply;
       else if (allowedMessages && await allowedMessages()) {
        // The root checks synchronously after the last grant wait. Nested relays finish
        // with a fresh root authorization; a reply is linearized there, not a lasting lease.
        const current = root ? root.child(id)?.messagesAvailable() === true
         : value.op === "message-probe" ? reply.ok : (await send({ op: "message-probe" })).ok;
        if (current) result = reply;
       }
      }
     }
				}
			} catch { /* Missing, malformed and stale channel requests fail closed. */ }
			return { type: "extension_ui_response", id: request.id, value: JSON.stringify(result) };
		},
	};
}

/** The stream a relay waits on the end of: the one Pi reads this process's commands from. */
export interface TeamInput {
	on(event: "end" | "close", listener: () => void): unknown;
	readonly readableEnded: boolean;
	readonly destroyed: boolean;
}

/** One controller per input stream, kept across reloads: a reloaded client reuses the same end signal. */
interface RelayLifetime { closed: AbortController; watchShutdown(): void }
function relayLifetime(input: TeamInput): RelayLifetime {
	const registry = globalThis as { [key: symbol]: WeakMap<TeamInput, RelayLifetime> | undefined };
	const key = Symbol.for("sepia.teamInputClosed.v2");
	const byInput = registry[key] ??= new WeakMap();
	let lifetime = byInput.get(input);
	if (!lifetime) {
		const closed = new AbortController();
		const ended = () => closed.abort();
		input.on("end", ended);
		input.on("close", ended);
		// Pi installs its handlers after session_start. Join only signals already handled
		// by the RPC host, when the first request arrives, leaving exit policy to Pi.
		let watching = false;
		lifetime = { closed, watchShutdown() {
			if (watching || input !== process.stdin || closed.signal.aborted) return;
			watching = true;
			for (const name of ["SIGTERM", "SIGHUP"] as const) {
				if (!process.listenerCount(name)) continue;
				process.once(name, ended);
				closed.signal.addEventListener("abort", () => process.off(name, ended), { once: true });
			}
		} };
		byInput.set(input, lifetime);
	}
	const { closed } = lifetime;
	if ((input.readableEnded || input.destroyed) && !closed.signal.aborted) closed.abort();
	return lifetime;
}

function abortRelay(ctx: ExtensionContext): void {
	try { ctx.abort(); } catch { /* A stale context cannot undo the refusal. */ }
}

/** Session-start only installs the port: Pi attaches its RPC input reader afterwards. */
export function installTeamClient(pi: ExtensionAPI, input: TeamInput = process.stdin): void {
	pi.registerCommand(TEAM_COMMAND, { description: "Internal team budget gate", handler: async () => {} });
	let latest: ExtensionContext | undefined;
	let failed = false;
	/**
	 * Aborted once this process's input has ended: no answer comes after that. Pi gives a run's
	 * signal only while the run is at work, so this is what ends a relay sent before a run starts
	 * or once it has settled.
	 */
	const { closed, watchShutdown } = relayLifetime(input);
	const send: Endpoint = async request => {
		if (!latest || failed) return denied();
		const caller = latest;
		try {
			// No deadline: the root answers once it has written its observation, and a disk under
			// load holds that write for longer than any deadline of ours. While a run is at work,
			// aborting it ends the relay; in every case, the end of this process's input does.
			watchShutdown();
			const run = latest.signal;
			const signal = run === undefined ? closed.signal : AbortSignal.any([run, closed.signal]);
			const reply = await latest.ui.input(TEAM_RPC, JSON.stringify(request), { signal });
			if (signal.aborted || failed || typeof reply !== "string" || Buffer.byteLength(reply) > MAX_BYTES) throw new Error("Unavailable team gate");
			const result = JSON.parse(reply) as Reply;
			if (typeof result?.ok !== "boolean" || (result.id !== undefined && (typeof result.id !== "string" || result.id.length > 256)) || (result.tasks !== undefined && !validTaskReply(result.tasks)) || (request.op === "tasks" && result.ok && !validTaskReply(result.tasks)) || (result.contexts !== undefined && !validContextReply(result.contexts)) || (request.op === "contexts" && result.ok && !validContextReply(result.contexts))) throw new Error("Invalid team response");
   if (result.messages !== undefined && !validMessageView(result.messages) || request.op === "messages" && result.ok && !validMessageView(result.messages)
    || result.offered !== undefined && !validMessage(result.offered) || request.op === "offer" && result.ok && !validMessage(result.offered)
    || result.sent !== undefined && !validSendReceipt(result.sent) || request.op === "send" && result.ok && !validSendReceipt(result.sent)) throw new Error("Invalid delivery response");
			return result;
		} catch { failed = true; abortRelay(caller); return denied(); }
	};
	pi.on("session_start", (_event, ctx) => { latest = ctx; remotes().set(ctx.sessionManager, send); });
	pi.on("before_agent_start", async (_event, ctx) => { latest = ctx; if (!(await send({ op: "probe" })).ok) abortRelay(ctx); });
	pi.on("tool_call", async (event, ctx) => { latest = ctx; if (!(await send({ op: "tool", id: event.toolCallId, ...(["team_tasks", "team_context", "team_messages", "send_message"].includes(event.toolName) ? { name: event.toolName } : {}) })).ok) return { block: true, reason: tr("ultra.blocked") }; });
	pi.on("tool_result", async (event, ctx) => {
		latest = ctx;
		const todos = (event.details as { todos?: unknown } | undefined)?.todos;
		const steps = event.toolName === "todo" && Array.isArray(todos) ? todos.slice(0, 8).flatMap(t => t && typeof t.content === "string" && ["pending", "in_progress", "completed"].includes(t.status) ? [{ content: clean(t.content), status: t.status }] : []) : undefined;
		await send({ op: "result", id: event.toolCallId, error: event.isError, ...(steps ? { steps } : {}) });
	});
}

/** The root and each child use the same tool; the transport supplies the actor identity. */
export async function requestTeamTasks(session: object, callId: string, action: TaskAction): Promise<TaskReply | undefined> {
	const remote = remotes().get(session);
	if (remote) { const result = await remote({ op: "tasks", id: callId, action }); return result.ok ? result.tasks : undefined; }
	return ultracodeRun(session)?.tasks("lead", action, callId);
}

export async function requestTeamContexts(session: object, id: string, action: ContextAction): Promise<ContextReply | undefined> {
 if (!validContextAction(action)) return;
 const remote = remotes().get(session);
 if (remote) { const result = await remote({ op: "contexts", id, action }); return result.ok ? result.contexts : undefined; }
 return ultracodeRun(session)?.contexts("lead", action, id);
}

export function hasManagedTeam(session: object): boolean { return remotes().has(session) || ultracodeRun(session)?.active === true; }
export async function sendTeamMessage(session: object, id: string, targets: { name: string; grantLease?: string }[], body: string, retryOf?: string): Promise<SendReceipt | undefined> {
 const remote = remotes().get(session);
 if (remote) { if (retryOf) return; const r = await remote({ op: "send", id, targets, body }); return r.ok ? r.sent : undefined; }
 const run = ultracodeRun(session), sent = run?.sendMessages("lead", id, targets, body, retryOf);
 return sent ? { runId: run!.snapshot()!.id, deliveries: sent.map(m => ({ id: m.id, toName: m.toName })) } : undefined;
}
export async function receiveTeamMessage(session: object, ref: MessageRef): Promise<DurableMessage | undefined> {
 if (!validMessageRef(ref) || !await messageAccess(session)) return;
 const remote = remotes().get(session);
 if (remote) { const r = await remote({ op: "offer", ref }); return r.ok && await messageAccess(session) && (await remote({ op: "message-probe" })).ok ? r.offered : undefined; }
 return ultracodeRun(session)?.offerMessage("lead", ref);
}
export async function currentTeamMessage(session: object, ref: MessageRef): Promise<boolean> {
 if (!validMessageRef(ref) || !await messageAccess(session)) return false;
 const remote = remotes().get(session);
 return remote ? (await remote({ op: "message-current", ref })).ok : ultracodeRun(session)?.messageCurrent("lead", ref) === true;
}
export async function ackTeamMessage(session: object, ref: MessageRef): Promise<boolean> {
 if (!validMessageRef(ref) || !await messageAccess(session)) return false;
 const remote = remotes().get(session);
 return remote ? (await remote({ op: "ack", ref })).ok : ultracodeRun(session)?.acknowledgeMessage("lead", ref) === true;
}
export async function requestTeamMessages(session: object, id: string, action: MessageAction): Promise<MessageView | undefined> {
 if (!validMessageAction(action) || !await messageAccess(session)) return;
 const remote = remotes().get(session);
 if (remote) { const r = await remote({ op: "messages", id, action }); return r.ok && await messageAccess(session) && (await remote({ op: "message-probe" })).ok ? r.messages : undefined; }
 return ultracodeRun(session)?.messages("lead", id, action);
}

/** A local final check complements the remote reply's root authorization point. */
export function messageLocallyCurrent(session: object): boolean {
 const run = ultracodeRun(session); return run ? run.messageScopeCurrent() : remotes().has(session);
}
