/** Test-only commands observing pi's real setters and session entries, without starting another process. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { notify } from "../../extensions/shared/dialogs.ts";
import { PROFILE_ENTRY } from "../../extensions/shared/session-profile.ts";
export default function (pi: ExtensionAPI): void {
	let release: (() => void) | undefined;
	let held: Promise<void> | undefined;
	pi.registerCommand("profile-hold", { description: "Hold the next run at its start for a test", handler: async () => { held = new Promise((resolve) => { release = resolve; }); } });
	pi.registerCommand("profile-release", { description: "Release a held run for a test", handler: async () => { release?.(); held = undefined; } });
	pi.on("before_agent_start", async (_event, ctx) => { if (held) { notify(ctx, "PROFILE-HOLD", "info"); await held; } });

	pi.registerCommand("profile-question", { description: "Hold a native dialog for a test", handler: async (_args, ctx) => { await ctx.ui.confirm("PROFILE-QUESTION", "Wait for the test to answer"); } });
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
