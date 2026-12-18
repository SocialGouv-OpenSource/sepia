import { Socket } from "node:net";
/** Private trusted provider process. No CLI options, ambient auth, logs or plugins.
 * One bounded packet arrives over stdin. Output is bounded SDK events only.
 * Explicit exit stops SDK background work; the owner still waits for native close.
 */
import { hasRecall, recallOptions } from "../extensions/shared/recall-options.ts";
import { providerEvent } from "./provider-events.mjs";
import { normalizeContext } from "@earendil-works/pi-ai";
const implementations = {
 "openai-completions": () => import("@earendil-works/pi-ai/api/openai-completions"),
 "openai-responses": () => import("@earendil-works/pi-ai/api/openai-responses"),
 "anthropic-messages": () => import("@earendil-works/pi-ai/api/anthropic-messages"),
 "google-generative-ai": () => import("@earendil-works/pi-ai/api/google-generative-ai"),
};
// This descriptor stays open in the native owner for the whole operation.
// A killed owner closes it in the kernel; stdin is only the bounded request.
const life = new Socket({ fd: 3, readable: true, writable: false });
life.on("end", () => process.exit(1)); life.on("error", () => process.exit(1)); life.resume();
async function run() {
 let size = 0; const chunks = [];
 for await (const bytes of process.stdin) {
  size += bytes.length; if (size > (4 << 20) + 65536) throw new Error(); chunks.push(bytes);
 }
 const { authority, messages, context, maxTokens, requestMs } = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
 if (!Number.isSafeInteger(requestMs) || requestMs < 10 || requestMs > 300_000) throw new Error();
 // Independent fallback gives the owner one second to enforce its own deadline.
 setTimeout(() => process.exit(1), requestMs + 1000);
 const load = implementations[authority.model.api]; if (!load || !Array.isArray(messages)) throw new Error();
 const { streamSimple } = await load();
 const options = { apiKey: authority.apiKey, headers: authority.model.headers, reasoning: authority.reasoning, maxTokens, maxRetries: 0, env: {} };
 const stream = streamSimple(authority.model, normalizeContext({ messages, systemPrompt:context?.systemPrompt, tools:context?.tools }), hasRecall(messages) ? recallOptions(options) : options);
 let total = 0, terminal = false;
 for await (const event of stream) {
  // Provider failures can quote request headers. They never cross this pipe.
  if (event.type === "error" || terminal) throw new Error();
  const line = JSON.stringify(providerEvent(event)) + "\n"; const length = Buffer.byteLength(line); total += length;
  if (length > 4 << 20 || total > 64 << 20) throw new Error();
  await new Promise((resolve, reject) => process.stdout.write(line, error => error ? reject(new Error()) : resolve()));
  terminal = event.type === "done";
 }
 if (!terminal) throw new Error();
}
process.on("uncaughtException", () => process.exit(1));
process.on("unhandledRejection", () => process.exit(1));
run().then(() => process.exit(0), () => process.exit(1));
