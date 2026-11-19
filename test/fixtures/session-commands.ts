/**
 * Commands a session test runs to have pi read its packages again, as the user does with
 * /reload and /new: an extension of the test's own, outside any store.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI): void {
	pi.registerCommand("reload-for-a-test", { description: "Reload, for a test", handler: async (_args, ctx) => ctx.reload() });
	pi.registerCommand("new-for-a-test", {
		description: "Start a new session, for a test",
		handler: async (_args, ctx) => {
			await ctx.newSession();
		},
	});
}
