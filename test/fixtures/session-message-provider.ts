/** A second provider that replies only to an attributed message in its model input. */
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI): void {
	const peer = fauxProvider({ provider: "correspondent", models: [{ id: "reviewer" }] });
	pi.registerProvider(peer.provider);
	pi.on("session_start", (_event, ctx) => {
		peer.setResponses([
			async (context) => {
				const input = context.messages.filter(message => message.role === "user").at(-1)?.content;
				const text = typeof input === "string" ? input : input?.find(part => part.type === "text")?.text;
				const from = text?.match(/\bsession-\d+\b/)?.[0];
				if (!from || !text?.includes("review the blue patch")) return fauxAssistantMessage("missing request");
				// Let the first provider finish its turn so the reply has to wake it afresh.
				if (!await ctx.ui.confirm("Reply ready", "Send the synthetic review?")) return fauxAssistantMessage("cancelled");
				return fauxAssistantMessage(fauxToolCall("session_message", { to: from, message: "blue patch reviewed" }), { stopReason: "toolUse" });
			},
			fauxAssistantMessage("review finished"),
		]);
	});
}
