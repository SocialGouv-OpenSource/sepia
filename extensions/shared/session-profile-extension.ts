import { AsyncLocalStorage } from "node:async_hooks";
import { strictWorker, strictBootstrap } from "./strict-control.ts";
import { text as p } from "./presentation.ts";
/** Runtime bridge: one controller per session manager, custom entries for resume/fork, no process-wide classifier. */
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { withModelDeadline } from "./model-deadline.ts";
import { defaultProfile, readProfiles } from "./profiles.ts";
import { ENV_GUI_NEW_SESSION, guiProject, isSubagent } from "./env.ts";
import { tr } from "./words.ts";
import { notify } from "./dialogs.ts";
import { enterSession, hasQuestions, onQuestionsClosed } from "./state.ts";
import { PROFILE_COMMAND, PROFILE_ENTRY, PROFILE_STATUS, ProfileSession, profileStateOf, selectionOf, type Effective, type ProfileState } from "./session-profile.ts";

export function sessionProfiles(pi: ExtensionAPI): void {
	const newGuiSession = process.env[ENV_GUI_NEW_SESSION] === "1";
	delete process.env[ENV_GUI_NEW_SESSION];
	if (isSubagent()) return;
	pi.registerFlag("profile", { type: "string", description: "Start a new session with a saved Sepia profile by name" });
	const controllers = new WeakMap<object, ProfileSession>();
	const disposers = new WeakMap<object, () => void>();
	// pi dispatches thinking changes without awaiting the listeners. Earlier
	// listeners can delay our event past the setter's return. Tag only the
	// setter's async chain so independent quick controls still count.
	const applying = new AsyncLocalStorage<object>();
	const prompts = new WeakMap<object, number>();
	const timers = new WeakMap<object, ReturnType<typeof setTimeout>>();
	// Manual compaction exposes idle only after session_compact handlers return. Poll only while
	// a durable choice waits; never keep the process alive or carry a timer across session shutdown.
	function pending(manager: object): void {
		if (timers.has(manager) || !controllers.get(manager)?.state.pending) return;
		const timer = setTimeout(() => {
			timers.delete(manager);
			const controller = controllers.get(manager);
			if (controller) void controller.settle().finally(() => pending(manager));
		}, 100);
		timer.unref(); timers.set(manager, timer);
	}
	const current = (ctx: ExtensionContext): Effective => ({ model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null, thinking: pi.getThinkingLevel() });
	function stored(ctx: ExtensionContext): ProfileState | undefined {
		const entries = ctx.sessionManager.getBranch();
		for (let index = entries.length - 1; index >= 0; index--) {
			const entry = entries[index];
			if (entry.type === "custom" && entry.customType === PROFILE_ENTRY) return profileStateOf(entry.data);
		}
		return undefined;
	}
	pi.on("session_start", async (event, ctx) => {
		const manager = ctx.sessionManager;
		disposers.get(manager)?.(); controllers.delete(manager);
		const shared = enterSession(event, manager);
		const host = strictWorker() ? await strictBootstrap() : undefined;
		const restored = host ? undefined : event.reason === "fork" ? shared.profileState ?? stored(ctx) : stored(ctx);
		// A new GUI worker receives exactly one choice over the verified RPC command.
		// Applying the current default here could authenticate a different provider or
		// carry its thinking level into the selected session.
		let selection = host?.selection;
		if (!selection && !restored && !(newGuiSession && event.reason === "startup" && ctx.mode === "rpc" && guiProject())) {
			const profiles = readProfiles(getAgentDir());
			const name = event.reason === "startup" ? pi.getFlag("profile") : undefined;
			const profile = name === undefined ? defaultProfile(profiles) : profiles.profiles.find((item) => item.name === name);
			if (name !== undefined && !profile) throw new Error(tr("profiles.invalidCommand"));
			selection = { profile: profile ?? null, overrides: {} };
		}
		const controller = new ProfileSession({
			current: () => current(ctx),
			// Check only the chosen provider. The pinned setter uses live bounded auth
			// in this profile context instead of a concurrently published snapshot.
			available: async (provider, signal) => (await ctx.modelRegistry.getAvailableOfType("chat", provider, { signal })).map((model) => `${model.provider}/${model.id}`),
			setModel: async (reference, signal = AbortSignal.timeout(10_000)) => {
				const slash = reference.indexOf("/");
				const model = ctx.modelRegistry.find(reference.slice(0, slash), reference.slice(slash + 1));
				if (!model) return false;
				return applying.run(manager, () => withModelDeadline(signal, () => pi.setModel(model)));
			},
			setThinking: (level) => {
				applying.run(manager, () => pi.setThinkingLevel(level));
			},
			idle: () => controllers.get(manager) === controller && ctx.isIdle() && !hasQuestions(manager) && (prompts.get(manager) ?? 0) === 0,
			save: (state) => { pi.appendEntry(PROFILE_ENTRY, state); },
			show: (state) => {
				shared.profileSelection = structuredClone(state.selection);
				shared.profileState = structuredClone(state);
				if (ctx.mode === "rpc") ctx.ui.setStatus(PROFILE_STATUS, JSON.stringify(state));
			},
		}, selection ?? { profile: null, overrides: {} }, restored);
		controllers.set(manager, controller);
		shared.settleProfile = () => controller.settle();
		disposers.set(manager, onQuestionsClosed(manager, () => { void controller.settle(); }));
		controller.remember();
		await controller.settle();
		pending(manager);
	});
	pi.on("session_shutdown", (_event, ctx) => {
		const manager = ctx.sessionManager;
		disposers.get(manager)?.(); clearTimeout(timers.get(manager)); timers.delete(manager); prompts.delete(manager); controllers.delete(manager);
	});
	pi.on("before_agent_start", (_event, ctx) => {
		if (controllers.get(ctx.sessionManager)?.state.ready !== true) ctx.abort();
	});
	pi.on("ui_prompt_start", (_event, ctx) => { prompts.set(ctx.sessionManager, (prompts.get(ctx.sessionManager) ?? 0) + 1); });
	pi.on("ui_prompt_end", async (_event, ctx) => {
		prompts.set(ctx.sessionManager, Math.max(0, (prompts.get(ctx.sessionManager) ?? 1) - 1));
		await controllers.get(ctx.sessionManager)?.settle();
	});
	pi.on("agent_settled", async (_event, ctx) => { await controllers.get(ctx.sessionManager)?.settle(); });
	pi.on("session_tree", (_event, ctx) => { controllers.get(ctx.sessionManager)?.remember(); });
	pi.on("model_select", (event, ctx) => {
		if (applying.getStore() !== ctx.sessionManager) controllers.get(ctx.sessionManager)?.changed({ model: `${event.model.provider}/${event.model.id}` });
	});
	pi.on("thinking_level_select", (event, ctx) => {
		if (applying.getStore() !== ctx.sessionManager) controllers.get(ctx.sessionManager)?.changed({ thinking: event.level });
	});
	pi.on("input", async (_event, ctx) => {
		const controller = controllers.get(ctx.sessionManager);
		if (!controller) { notify(ctx, p("dialog.profilesApplyBeforeSending"), "error"); return { action: "handled" }; }
		await controller.settle();
		if (!controller.state.ready) {
			notify(ctx, p("dialog.profilesApplyBeforeSending"), "error");
			return { action: "handled" };
		}
	});
	pi.registerCommand(PROFILE_COMMAND, {
		description: tr("profiles.commandDescription"),
		handler: async (args, ctx) => {
			if (args.length > 4096) throw new Error(tr("profiles.invalidCommand"));
			let selection;
			try { selection = selectionOf(JSON.parse(args)); } catch { /* Fixed refusal, no echoed input. */ }
			const controller = controllers.get(ctx.sessionManager);
			if (!selection || !controller) throw new Error(tr("profiles.invalidCommand"));
			if(strictWorker()) { const host=await strictBootstrap();if(JSON.stringify(host.selection)!==JSON.stringify(selection))throw new Error(tr("profiles.invalidCommand")); }
			await controller.choose(selection);
			pending(ctx.sessionManager);
		},
	});
}
