/** Own fixture process, deliberately killed by the parent test after HTTP starts. */
import { providerAdapter } from "../../supervisor/provider-process.ts";
const model = { provider: "local", id: "approved", name: "Fixture", api: "openai-completions", baseUrl: process.argv[2]!, reasoning: false, input: ["text"] as "text"[], contextWindow: 8192, maxTokens: 128, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const adapter = providerAdapter({ model, apiKey: "SYNTHETIC_OWNER_DEATH_KEY" }, { requestMs: Number(process.argv[3] ?? 8000), requestBytes: 4096, responseBytes: 4096, frameBytes: 2048 });
const operation = adapter({ model: "local/approved", messages: [{ role: "user", content: "hello", timestamp: 1 }], maxTokens: 32 }, new AbortController().signal);
try { for await (const event of operation.events) void event; await operation.settled; }
catch { process.exitCode = 1; }
