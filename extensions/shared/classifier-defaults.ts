/**
 * The classifier's model a profile takes by default, by the profile's provider (plan « sepia-ux »,
 * U3: « le classifier sera un modèle correspondant au fournisseur (sonnet pour anthropic, etc.) »).
 *
 * One model of each provider pi 1.5.2's catalog knows, chosen for being small and able: where the
 * provider carries Claude Sonnet, Sonnet (Jo's choice for Anthropic, kept for every provider that
 * sells it); elsewhere the provider's own fast model that reasons (a « flash », « luna », « mini »
 * line), or its only classifier model where it has no chat model (typesafe). The table is data;
 * `test/classifier-defaults.test.ts` holds that every provider of pi's catalog has an entry and
 * that every model named is one the catalog holds for that provider, as a chat or a classifier
 * model. A provider pi does not know (a custom endpoint of models.json) has none: its profile names
 * its classifier, or takes the global list. Session profile precedence uses this table (U3-3).
 */
export const DEFAULT_CLASSIFIERS: Readonly<Record<string, string>> = Object.freeze({
	"amazon-bedrock": "anthropic.claude-sonnet-5-5",
	"ant-ling": "Ling-2.6-flash",
	anthropic: "claude-sonnet-5-5",
	azure: "gpt-6-luna",
	baseten: "zai-org/GLM-5.3-Flash",
	cerebras: "gpt-oss-120b",
	"cloudflare-ai-gateway": "claude-sonnet-5-5",
	"cloudflare-workers-ai": "@cf/zai-org/glm-5.3-flash",
	deepseek: "deepseek-flash",
	fireworks: "accounts/fireworks/models/deepseek-v4p1-flash",
	"github-copilot": "claude-sonnet-5.5",
	google: "gemini-3.8-flash",
	"google-vertex": "gemini-3.8-flash",
	groq: "openai/gpt-oss-120b",
	huggingface: "deepseek-ai/DeepSeek-V4.1-Flash",
	"kimi-coding": "kimi-for-coding-highspeed",
	meta: "muse-ember-1.0",
	minimax: "MiniMax-M3.1-Flash",
	"minimax-cn": "MiniMax-M3.1-Flash",
	mistral: "mistral-small-latest",
	moonshotai: "kimi-k2.7-code",
	"moonshotai-cn": "kimi-k2.7-code",
	nvidia: "z-ai/glm-5.3-flash",
	openai: "gpt-6-luna",
	"openai-codex": "gpt-6-luna",
	opencode: "claude-sonnet-5-5",
	"opencode-go": "glm-5.3-flash",
	openrouter: "anthropic/claude-sonnet-5.5",
	"qwen-token-plan": "qwen3.8-flash",
	"qwen-token-plan-cn": "qwen3.8-flash",
	"qwen-token-plan-individual": "qwen3.8-flash",
	"qwen-token-plan-individual-cn": "qwen3.8-flash",
	radius: "claude-sonnet-5-5",
	together: "zai-org/GLM-5.3-Flash",
	typesafe: "jev-latest",
	"vercel-ai-gateway": "anthropic/claude-sonnet-5.5",
	xai: "grok-4.3",
	xiaomi: "mimo-v2.6-flash",
	"xiaomi-token-plan-ams": "mimo-v2.6-flash",
	"xiaomi-token-plan-cn": "mimo-v2.6-flash",
	"xiaomi-token-plan-sgp": "mimo-v2.6-flash",
	zai: "glm-5.3-flash",
	"zai-coding-cn": "glm-5.3-flash",
});

/** The default classifier of a provider, as `<provider>/<model id>`, or undefined for a provider the table does not know. */
export function defaultClassifierOf(provider: string): string | undefined {
	const model = Object.hasOwn(DEFAULT_CLASSIFIERS, provider) ? DEFAULT_CLASSIFIERS[provider] : undefined;
	return model === undefined ? undefined : `${provider}/${model}`;
}
