/** Counters and verdicts on a provider request, for the scenario that resumes a GUI session by the
 * strict print: the model, the user messages, whether the first and the last of them are the
 * conversation's first prompt and its new one, each alone, and how many times a marker of memory
 * stands in the texts as pi sends them — the one every recall carries, and the topic, which no turn
 * of the conversation writes.
 *
 * Counted in the texts and never in the body: a line end inside a message is escaped there, and the
 * marker of a recall ends by one, so counted in the body it was never found and "no recall" was
 * believed for free (Sol, 19 December). `test/memory-resume-request.test.ts` holds the counters to
 * a request that holds a recall and a note. */
import { recallPrefix } from "../../extensions/shared/recall-options.ts";

export const resumePrompts: readonly string[] = ["Ship after review.", "Continue the review."];
// The topic is the operator's to choose: a name no turn, no file of the project and no prompt of pi's holds.
export const resumeTopic = "resume-probe.q7x4";

export function seen(body: string, expected: readonly string[], topic: string) {
	const input = JSON.parse(body);
	const messages: any[] = input.messages;
	const users = messages.filter((message) => message.role === "user");
	const text = (content: unknown) => typeof content === "string" ? content
		: (Array.isArray(content) ? content : []).filter((part: any) => part.type === "text").map((part: any) => part.text).join("");
	const kinds = (content: unknown) => (Array.isArray(content) ? content : [{ type: "text" }]).map((part: any) => part.type).join();
	const alone = (message: any | undefined, prompt: string | undefined) => text(message?.content) === prompt && kinds(message?.content) === "text";
	const texts = messages.map((message) => text(message.content)).join("\n");
	return {
		model: input.model as string,
		users: users.length,
		firstIsPrompt: alone(users[0], expected[0]),
		lastIsPrompt: alone(users.at(-1), expected.at(-1)),
		recalls: texts.split(recallPrefix.trimEnd()).length - 1,
		notes: texts.split(topic).length - 1,
	};
}
