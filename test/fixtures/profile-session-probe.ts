/** Test-only commands observing pi's real setters and session entries, without starting another process. */
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import type { AuthCheck, AuthOperationOptions, CredentialStore, ModelType } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { notify } from "../../extensions/shared/dialogs.ts";
import { PROFILE_ENTRY } from "../../extensions/shared/session-profile.ts";
export default function (pi: ExtensionAPI): void {
	pi.registerCommand("profile-stale-catalog", { description: "Hold the synchronous availability snapshot empty for a test", handler: async (_args, ctx) => {
		// pi 1.5.2 exposes a synchronous snapshot while native-provider authentication
		// refreshes asynchronously. The live async registry remains available.
		ctx.modelRegistry.getAvailable = () => [];
	} });
	pi.registerCommand("profile-stalled-catalog", { description: "Hold authentication until cancellation for a test", handler: async (_args, ctx) => {
		ctx.modelRegistry.getAvailableOfType = (_type, _provider, options) => new Promise((_resolve, reject) => {
			const signal = options?.signal;
			if (signal?.aborted) reject(new Error("cancelled authentication"));
			else signal?.addEventListener("abort", () => reject(new Error("cancelled authentication")), { once: true });
		});
	} });
	let releaseSetter: (() => void) | undefined;
	let cancelSetter: AbortController | undefined;
	pi.registerCommand("profile-stalled-setter", { description: "Hold only the synthetic provider's post-discovery check", handler: async (_args, ctx) => {
		const auth = ctx.modelRegistry.getProvider("fake")?.auth.apiKey;
		if (!auth) throw new Error("synthetic provider missing");
		const check = auth.check ?? (async (input) => await auth.resolve(input) ? { type: "api_key" as const } : undefined);
		const held = new Promise<void>((resolve) => { releaseSetter = resolve; });
		cancelSetter = new AbortController();
		const deadline = cancelSetter;
		let armed = false; let shared = false;
		auth.check = async (input) => {
			if (armed) { notify(ctx, shared ? "PROFILE-SETTER-AUTH:shared" : "PROFILE-SETTER-AUTH:wrong", "info"); await held; }
			return check(input);
		};
		const available = ctx.modelRegistry.getAvailableOfType.bind(ctx.modelRegistry);
		ctx.modelRegistry.getAvailableOfType = async <T extends ModelType>(type: T, provider?: string, options?: AuthOperationOptions) => {
			const result = await available(type, provider, options);
			shared = options?.signal === deadline.signal; armed = true; return result;
		};
		// Control only the next application deadline, restoring the native timer at
		// that call. The native setter's own cap remains the real 10-second timer.
		const timeout = AbortSignal.timeout;
		AbortSignal.timeout = (milliseconds) => {
			if (milliseconds === 10_000) { AbortSignal.timeout = timeout; return deadline.signal; }
			return timeout(milliseconds);
		};
	} });
	pi.registerCommand("profile-abort-setter", { description: "Expire the synthetic application deadline", handler: async () => { cancelSetter?.abort(); } });
	pi.registerCommand("profile-release-setter", { description: "Release late synthetic auth", handler: async () => { releaseSetter?.(); } });
	let releaseNative: (() => void) | undefined;
	pi.registerCommand("profile-stale-native", { description: "Hold the real bundled registry's auth snapshot", handler: async (_args, ctx) => {
		// Deliberate pinned-runtime test seam, not a production API. This worker's
		// agent directory and providers are synthetic; no host credential store exists.
		const runtime = (ctx.modelRegistry as unknown as { runtime: { credentials: Pick<CredentialStore, "list"> } }).runtime;
		const original = runtime.credentials.list.bind(runtime.credentials);
		let arrived!: () => void;
		const entered = new Promise<void>((resolve) => { arrived = resolve; });
		const held = new Promise<void>((resolve) => { releaseNative = resolve; });
		runtime.credentials.list = async (options) => { arrived(); await held; return original(options); };
		const native = fauxProvider({ provider: "profile-native", models: [{ id: "main" }] });
		pi.registerProvider(native.provider);
		await entered;
		const live = await ctx.modelRegistry.getAvailableOfType("chat", "profile-native", { signal: AbortSignal.timeout(1000) });
		if (live.length !== 1 || ctx.modelRegistry.hasConfiguredAuth(native.getModel())) throw new Error("native snapshot barrier was not established");
		notify(ctx, "PROFILE-NATIVE-SNAPSHOT:held", "info");
	} });
	pi.registerCommand("profile-release-native", { description: "Release the held synthetic snapshot", handler: async () => { releaseNative?.(); } });
	pi.registerCommand("profile-cancel-after-auth", { description: "Cancel after real auth but before the bundled setter mutates", handler: async (_args, ctx) => {
		const runtime = (ctx.modelRegistry as unknown as { runtime: { checkAuth(id: string, options?: AuthOperationOptions): Promise<AuthCheck | undefined> } }).runtime;
		const original = runtime.checkAuth.bind(runtime);
		const deadline = new AbortController();
		runtime.checkAuth = async (id, options) => {
			const result = await original(id, options);
			if (id === "fake") {
				if (!result) throw new Error("synthetic auth did not succeed");
				deadline.abort(); notify(ctx, "PROFILE-CANCELLED-AFTER-AUTH", "info");
			}
			return result;
		};
		const timeout = AbortSignal.timeout;
		AbortSignal.timeout = (milliseconds) => {
			if (milliseconds === 10_000) { AbortSignal.timeout = timeout; return deadline.signal; }
			return timeout(milliseconds);
		};
	} });
	pi.registerCommand("profile-refused-setter", { description: "Refuse only the synthetic provider's post-discovery check", handler: async (_args, ctx) => {
		const auth = ctx.modelRegistry.getProvider("fake")?.auth.apiKey;
		if (!auth) throw new Error("synthetic provider missing");
		const check = auth.check ?? (async (input) => await auth.resolve(input) ? { type: "api_key" as const } : undefined);
		let armed = false;
		auth.check = async (input) => {
			if (armed) { notify(ctx, "PROFILE-LIVE-AUTH:refused", "info"); return undefined; }
			return check(input);
		};
		const available = ctx.modelRegistry.getAvailableOfType.bind(ctx.modelRegistry);
		ctx.modelRegistry.getAvailableOfType = async <T extends ModelType>(type: T, provider?: string, options?: AuthOperationOptions) => {
			const result = await available(type, provider, options); armed = true; return result;
		};
	} });
	let release: (() => void) | undefined;
	let held: Promise<void> | undefined;
	pi.registerCommand("profile-hold", { description: "Hold the next run at its start for a test", handler: async () => { held = new Promise((resolve) => { release = resolve; }); } });
	pi.registerCommand("profile-release", { description: "Release a held run for a test", handler: async () => { release?.(); held = undefined; } });
	pi.on("before_agent_start", async (_event, ctx) => { if (held) { notify(ctx, "PROFILE-HOLD", "info"); await held; } });

	pi.registerCommand("profile-question", { description: "Hold a native dialog for a test", handler: async (_args, ctx) => { await ctx.ui.confirm("PROFILE-QUESTION", "Wait for the test to answer"); } });
	pi.registerCommand("profile-native-thinking", { description: "Change thinking outside a profile transition", handler: async () => { pi.setThinkingLevel("low"); } });
	pi.registerCommand("profile-probe", { description: "Observe the session in a test", handler: async (_args, ctx) => {
		const entry = ctx.sessionManager.getBranch().filter((entry) => entry.type === "custom" && entry.customType === PROFILE_ENTRY).at(-1);
		notify(ctx, `PROFILE-PROBE:${JSON.stringify({ model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null, thinking: pi.getThinkingLevel(), idle: ctx.isIdle(), state: entry?.type === "custom" ? entry.data : null })}`, "info");
	} });
	pi.registerCommand("profile-fork", { description: "Fork before the last profile choice in a test", handler: async (_args, ctx) => {
		const entry = ctx.sessionManager.getBranch().find((entry) => entry.type === "message" && entry.message.role === "user");
		if (!entry) throw new Error("No user entry to fork from");
		await ctx.fork(entry.id);
	} });
}
