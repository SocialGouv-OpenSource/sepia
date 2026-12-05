/** Public, generated worker input. The trusted owner chooses every admitted model.
 * Never serialize a host provider definition, endpoint, credential or custom code.
 */
import type { Api, Model } from "@earendil-works/pi-ai";
export const BROKER_APIS = Object.freeze(["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"]);
const bad = (): never => { throw new Error("SEPIA_WORKER_CONFIG_REFUSED"); };
const name = (value: string): boolean => typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\x00-\x20\x7f]/.test(value);
const positive = (value: number): boolean => Number.isSafeInteger(value) && value > 0 && value <= 10_000_000;

export function workerConfiguration(models: readonly Model<Api>[], primary: string): { settings: string; broker: string } {
 if (!Array.isArray(models) || !models.length || models.length > 64) return bad();
 const seen = new Set<string>();
 const catalog = models.map((model: Model<Api>) => {
  if (!model || typeof model !== "object") return bad();
  const reference = model.provider + "/" + model.id;
  if (!name(model.provider) || model.provider.includes("/") || !name(model.id) || !BROKER_APIS.includes(model.api) || seen.has(reference) ||
   typeof model.name !== "string" || model.name.length > 256 || typeof model.reasoning !== "boolean" || !positive(model.contextWindow) || !positive(model.maxTokens) || model.maxTokens > 1_000_000 ||
   !Array.isArray(model.input) || !model.input.length || model.input.length > 2 || model.input.some(value => value !== "text" && value !== "image")) return bad();
  seen.add(reference);
  const cost = { input: model.cost?.input, output: model.cost?.output, cacheRead: model.cost?.cacheRead, cacheWrite: model.cost?.cacheWrite };
  if (Object.values(cost).some(value => typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1_000_000)) return bad();
  return { id: model.id, provider: model.provider, name: model.name, api: model.api, baseUrl: "http://sepia.invalid", reasoning: model.reasoning, input: [...model.input], contextWindow: model.contextWindow, maxTokens: model.maxTokens, cost };
 });
 if (!seen.has(primary)) return bad();
 const selected = catalog.find(model => model.provider + "/" + model.id === primary)!;
 const broker = JSON.stringify({ version: 1, models: catalog });
 if (Buffer.byteLength(broker) > 256 << 10) return bad();
 const settings = JSON.stringify({ packages: ["/opt/sepia/pkg"], extensions: ["/opt/sepia/pkg/bin/broker-provider.mjs"], defaultProvider: selected.provider, defaultModel: selected.id, enableInstallTelemetry: false, enableAnalytics: false });
 return { settings, broker };
}
