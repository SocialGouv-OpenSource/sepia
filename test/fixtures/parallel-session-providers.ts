/** Two local providers. Their requests stay in flight until the test answers each dialog. */
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI): void {
	for (const [provider, id] of [["north", "first"], ["south", "second"]]) {
		const fake = fauxProvider({ provider, models: [{ id, reasoning: true }, { id: "judge" }] });
		pi.registerProvider(fake.provider);
		pi.on("session_start", (_event, ctx) => {
			fake.setResponses([async (context, options, _state, model) => {
				const user = context.messages.filter(message => message.role === "user").at(-1);
				const prompt = typeof user?.content === "string" ? user.content : user?.content.find(part => part.type === "text")?.text;
				const route = `${model.provider}/${model.id} ${options?.reasoning}`;
				if (!await ctx.ui.confirm(route, "Release this provider request?")) throw new Error("cancelled");
				return fauxAssistantMessage(`${provider} received ${prompt}`);
			}]);
		});
	}
}
