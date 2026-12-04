/** Synthetic pi provider using only the scoped model socket mounted by the host. */
import { createConnection } from "node:net";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function(pi: ExtensionAPI) {
 const provider = fauxProvider({ provider: "fixture", models: [{ id: "main" }] });
 provider.setResponses(Array.from({ length: 10 }, () => async (context, options) => {
  const text = await new Promise<string>((resolve, reject) => {
   const socket = createConnection({ path: "/model.sock" });
   let buffer = "", result = "", ended = false;
   const cancel = () => socket.destroy(new Error("cancelled"));
   options?.signal?.addEventListener("abort", cancel, { once: true });
   socket.on("connect", () => socket.write(`${JSON.stringify({ version: 1, model: "fixture/main", messages: context.messages, maxTokens: 32 })}\n`));
   socket.on("data", bytes => {
    buffer += bytes.toString();
    if (buffer.length > 65536) { cancel(); return; }
    let at: number;
    while ((at = buffer.indexOf("\n")) >= 0) {
     const frame = JSON.parse(buffer.slice(0, at)); buffer = buffer.slice(at + 1);
     if (frame.type === "event") result += String(frame.event.text ?? "");
     else if (frame.type === "end") { ended = true; resolve(result); socket.end(); }
     else cancel();
    }
   });
   socket.on("error", reject);
   socket.once("close", () => { options?.signal?.removeEventListener("abort", cancel); if (!ended) reject(new Error("model channel closed")); });
  });
  return fauxAssistantMessage(text);
 }));
 pi.registerProvider(provider.provider);
}
