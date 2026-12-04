/** A bounded, cancellable bridge to pi's own login engine. Tokens never enter its public view. */
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AuthEvent, AuthPrompt, Models } from "@earendil-works/pi-ai";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { readModels, type Revision, saveOAuthCredential } from "../extensions/shared/provider-store.ts";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { GuiError } from "./protocol.ts";
import { said, type Said } from "./said.ts";

export const LOGIN_MS = 10 * 60_000;
export const MAX_LOGINS = 4;
const MAX_TEXT = 4096;
export type LoginEngine = Pick<Models, "getProviders" | "login">;
type PublicPrompt = { id: number; type: AuthPrompt["type"]; message: Said; options?: { id: string; label: Said }[] };
type Flow = {
	id: string; provider: string; status: "pending" | "complete" | "failed" | "cancelled";
	controller: AbortController; expires: number; timer: ReturnType<typeof setTimeout>; sequence: number;
	event?: Record<string, unknown>; prompt?: PublicPrompt; answer?: (value: string) => void; threads?: unknown; refreshing?: boolean; warning?: Said;
};
const invalid = () => new GuiError(400, "login.invalid");
function exact(data: Record<string, unknown>, names: string[]): void {
	if (Object.keys(data).length !== names.length || names.some((name) => !Object.hasOwn(data, name))) throw invalid();
}
function bounded(value: unknown, limit = MAX_TEXT): string {
	if (typeof value !== "string" || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw invalid();
	return value;
}
function address(value: unknown): string {
	const url = new URL(bounded(value, 8192));
	if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw invalid();
	return url.href;
}
/** A non-secret installation identity; no existing pi or third-party configuration is read. */
export function loginDevice(agent: string): string {
	const dir = join(agent, "sepia");
	const file = join(dir, "login-device.json");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const existing = readRegularBytes(file, 100);
	if ("missing" in existing) {
		try { writeFileSync(file, JSON.stringify(randomUUID()), { flag: "wx", mode: 0o600 }); }
		catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
	}
	const read = readRegularBytes(file, 100);
	if (!("bytes" in read)) throw invalid();
	const id: unknown = JSON.parse(read.bytes.toString("utf8"));
	if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw invalid();
	return id;
}

/** One server's login flows. Each engine has only a temporary in-memory credential store. */
export class ProviderLogins {
	private flows = new Map<string, Flow>();
	private options: { agent: string; engine?: () => LoginEngine; refresh?: () => Promise<unknown>; duration?: number };
	constructor(options: { agent: string; engine?: () => LoginEngine; refresh?: () => Promise<unknown>; duration?: number }) { this.options = options; }
	private engine(): LoginEngine { return this.options.engine?.() ?? builtinModels({ authContext: { env: async () => undefined, fileExists: async () => false } }); }
	/** Metadata only; constructing the builtin registry does not start login or discovery. */
	catalog(): { id: string; name: string; models: { id: string; contextWindow: number; reasoning: boolean; images: boolean; cost: unknown }[]; oauth: boolean }[] {
		return this.engine().getProviders().map((provider) => ({ id: provider.id, name: provider.name, oauth: provider.auth.oauth !== undefined,
			models: provider.getModels().slice(0, 256).map((model) => ({ id: model.id, contextWindow: model.contextWindow, reasoning: model.reasoning, images: model.input.includes("image"), cost: model.cost })) }));
	}
	start(data: Record<string, unknown>): Record<string, unknown> {
		exact(data, ["provider", "revision"]);
		if (typeof data.provider !== "string" || typeof data.revision !== "string") throw invalid();
		const engine = this.engine();
		if (!engine.getProviders().some((p) => p.id === data.provider && p.auth.oauth !== undefined)) throw new GuiError(400, "login.unsupported");
		const read = readModels(this.options.agent);
		if ("refused" in read || read.revision !== data.revision || Object.hasOwn(read.content.providers ?? {}, data.provider)) throw new GuiError(409, "login.changed");
		if (this.flows.size >= MAX_LOGINS || [...this.flows.values()].some((f) => f.provider === data.provider && f.status === "pending")) throw new GuiError(429, "login.busy");
		const id = randomBytes(24).toString("base64url");
		const duration = this.options.duration ?? LOGIN_MS;
		const controller = new AbortController();
		const timer = setTimeout(() => { this.stop(id); this.flows.delete(id); }, duration); timer.unref();
		const flow: Flow = { id, provider: data.provider, controller, timer, status: "pending", expires: Date.now() + duration, sequence: 0 };
		this.flows.set(id, flow);
		void this.run(flow, engine, data.revision as Revision);
		return this.view(flow);
	}
	private async run(flow: Flow, engine: LoginEngine, revision: Revision): Promise<void> {
		try {
			const credential = await engine.login(flow.provider, "oauth", {
				signal: flow.controller.signal,
				prompt: (prompt) => this.ask(flow, prompt),
				notify: (event) => this.notify(flow, event),
			}, { agentName: "Sepia", getDeviceId: () => loginDevice(this.options.agent) });
			flow.controller.signal.throwIfAborted();
			await saveOAuthCredential(this.options.agent, flow.provider, credential, revision, flow.controller.signal);
			// Persistence is complete; cancelling a finished flow must not claim nothing was saved.
			flow.status = "complete";
			flow.refreshing = true;
			try { flow.threads = await this.options.refresh?.(); } catch { flow.warning = said("login.refreshFailed"); }
		} catch { if (flow.status !== "cancelled") flow.status = "failed"; flow.controller.abort(); }
		finally { flow.refreshing = false; flow.prompt = undefined; flow.answer = undefined; flow.event = undefined; }
	}
	private notify(flow: Flow, event: AuthEvent): void {
		if (flow.status !== "pending" || flow.controller.signal.aborted) return;
		if (event.type === "auth_url") flow.event = { type: event.type, url: address(event.url) };
		else if (event.type === "device_code") flow.event = { type: event.type, url: address(event.verificationUri), code: bounded(event.userCode, 256) };
		else if (event.type === "info" && event.links?.length) flow.event = { type: "auth_url", url: address(event.links[0].url) };
		// Upstream progress/error text can include credentials. Generic translated status suffices.
	}
	private ask(flow: Flow, question: AuthPrompt): Promise<string> {
		flow.controller.signal.throwIfAborted(); question.signal?.throwIfAborted();
		if (flow.answer !== undefined) throw invalid();
		const options = question.type === "select" ? question.options.map((o, index) => ({ id: bounded(o.id, 256), label: o.id === "browser" ? said("login.browser") : o.id === "copy_code" ? said("login.copyCode") : ["device_code", "device-code"].includes(o.id) ? said("login.device") : said("login.option", { index: index + 1 }) })) : undefined;
		if (options !== undefined && (options.length === 0 || options.length > 32 || new Set(options.map((o) => o.id)).size !== options.length)) throw invalid();
		// Upstream text can contain a response or a remote error. The pinned flows' prompt
		// kinds and method ids suffice; no upstream message or label crosses this boundary.
		const message = question.type === "select" ? said("login.choose") : question.type === "manual_code" ? said("login.code") : flow.provider === "github-copilot" && question.type === "text" ? said("login.domain") : said("login.response");
		const prompt: PublicPrompt = { id: ++flow.sequence, type: question.type, message, ...(options === undefined ? {} : { options }) };
		flow.prompt = prompt;
		return new Promise((resolve, reject) => {
			const clear = () => { flow.controller.signal.removeEventListener("abort", cancel); question.signal?.removeEventListener("abort", cancel); if (flow.prompt === prompt) { flow.prompt = undefined; flow.answer = undefined; } };
			const cancel = () => { clear(); reject(new Error("login.cancelled")); };
			flow.answer = (value) => { clear(); resolve(value); };
			flow.controller.signal.addEventListener("abort", cancel, { once: true }); question.signal?.addEventListener("abort", cancel, { once: true });
		});
	}
	private get(data: Record<string, unknown>): Flow {
		const flow = typeof data.id === "string" ? this.flows.get(data.id) : undefined;
		if (flow === undefined) throw new GuiError(404, "login.unknown");
		return flow;
	}
	private view(flow: Flow): Record<string, unknown> {
		return { id: flow.id, provider: flow.provider, status: flow.refreshing ? "pending" : flow.status, expires: flow.expires, event: flow.event ?? null, prompt: flow.prompt ?? null, threads: flow.threads ?? null, warning: flow.warning ?? null };
	}
	state(data: Record<string, unknown>): Record<string, unknown> { exact(data, ["id"]); return this.view(this.get(data)); }
	answer(data: Record<string, unknown>): Record<string, unknown> {
		exact(data, ["id", "prompt", "value"]);
		const flow = this.get(data);
		const value = bounded(data.value, 8192);
		if (flow.status !== "pending" || flow.prompt === undefined || flow.prompt.id !== data.prompt || flow.answer === undefined || (flow.prompt.options !== undefined && !flow.prompt.options.some((o) => o.id === value))) throw new GuiError(409, "login.stale");
		flow.answer(value);
		return this.view(flow);
	}
	cancel(data: Record<string, unknown>): Record<string, unknown> { exact(data, ["id"]); const flow = this.get(data); this.stop(flow.id); return this.view(flow); }
	private stop(id: string): void {
		const flow = this.flows.get(id);
		if (flow?.status !== "pending") return;
		flow.status = "cancelled"; flow.controller.abort(); flow.prompt = undefined; flow.answer = undefined; flow.event = undefined;
	}
	close(): void { for (const flow of this.flows.values()) { this.stop(flow.id); clearTimeout(flow.timer); } this.flows.clear(); }
}
