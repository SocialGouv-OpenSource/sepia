/** Versioned, data-only mappings from other tools to pi's provider definitions. */
import { createHash } from "node:crypto";
import { DEFAULT_CLASSIFIERS } from "../extensions/shared/classifier-defaults.ts";
import { isStorableKey, type ModelSpec, type ProviderApi, type ProviderDefinition } from "../extensions/shared/provider-store.ts";
import { record, type Table } from "./import-text.ts";

export type ImportTool = "opencode" | "codex" | "kimi" | "claude" | "zcode";
export type ImportState = "ready" | "keyNeeded" | "login" | "encrypted" | "unsupported";
export interface ImportCandidate { id: string; name: string; definition?: ProviderDefinition; key?: string; state: ImportState; login?: string }
const bounded = <T>(values:T[], max:number):T[] => { if(values.length>max)throw new Error("too many entries");return values; };
const obj = (value: unknown): Table => record(value) ? value : Object.create(null) as Table;
const str = (value: unknown): string | undefined => typeof value === "string" && value !== "" ? value : undefined;
const builtin = (id: string) => Object.hasOwn(DEFAULT_CLASSIFIERS, id);
export const safeId = (id: string): string => /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? id : `import-${createHash("sha256").update(id).digest("hex").slice(0,20)}`;
const aliases: Record<string, string> = { "managed:kimi-code": "kimi-coding", "zai-coding-plan": "zai-coding-cn" };
const apiOf = (kind: unknown): ProviderApi | undefined => ({ "@ai-sdk/openai-compatible": "openai-completions", "@ai-sdk/openai": "openai-responses", "@ai-sdk/anthropic": "anthropic-messages", "@ai-sdk/google": "google-generative-ai", openai: "openai-completions", openai_responses: "openai-responses", anthropic: "anthropic-messages", "google-genai": "google-generative-ai", kimi: "openai-completions" } as Record<string, ProviderApi>)[String(kind)];
const inferredApi = (id: string): ProviderApi | undefined => id === "anthropic" ? "anthropic-messages" : id === "google" ? "google-generative-ai" : builtin(id) ? "openai-completions" : undefined;
const key = (value: unknown): string | undefined => isStorableKey(value) && !/\{(?:env|file):/.test(value) ? value : undefined;
const ref = (value: unknown): boolean => typeof value === "string" && /\{(?:env|file):/.test(value);
const modelsOf = (models: unknown): ModelSpec[] => bounded(Object.entries(obj(models)),1000).map(([id, raw]) => {
	const m = obj(raw), cap = obj(m.capabilities), limit = obj(m.limit);
	if(m.headers!==undefined||m.body!==undefined||m.provider!==undefined||m.package!==undefined||m.settings!==undefined||m.options!==undefined)throw new Error("unsupported model overrides");
	const input=cap.input??obj(m.modalities).input;
	return { id: str(m.modelID) ?? str(m.id) ?? id, contextWindow: Number.isSafeInteger(limit.context) && Number(limit.context) > 0 ? Number(limit.context) : 128000, reasoning: m.reasoning === true || obj(cap.reasoning).supported === true, images: Array.isArray(input)&&input.includes("image") };
});
const headersOf = (raw: unknown): Record<string,string> | undefined => {
	if (raw === undefined) return undefined;
	if (!record(raw) || Object.entries(raw).some(([name,value]) => !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || typeof value !== "string" || ref(value) || /[\r\n\0]/.test(value))) throw new Error("unsupported headers");
	return raw as Record<string,string>;
};
function candidate(id: string, rawKey: unknown, definition?: ProviderDefinition, login?: string): ImportCandidate {
	if (id.length>128 || definition !== undefined && (definition.name.length>200 || definition.baseUrl.length>2048 || definition.models.length>1000 || definition.models.some(m=>m.id.length===0||m.id.length>256||/[\u0000-\u001f\u007f]/.test(m.id)))) return unsupported("unknown");
	const literal = key(rawKey);
	return { id: definition === undefined && builtin(id) ? id : safeId(id), name: definition?.name ?? id, definition, key: literal, state: login !== undefined ? "login" : literal !== undefined ? "ready" : "keyNeeded", login };
}
const unsupported = (id: string): ImportCandidate => ({ id: safeId(id), name: id, state: "unsupported" });

/** OpenCode 1.19.6 options/npm and 2.4.3 settings/package; no helper or interpolation is evaluated. */
export function openCodeConfig(config: Table): ImportCandidate[] {
	if(config.provider!==undefined&&config.providers!==undefined)throw new Error("ambiguous format");
	return bounded(Object.entries(obj(config.provider??config.providers)),128).map(([id, raw]) => {
		const p = obj(raw), options = obj(p.options ?? p.settings), kind = p.npm ?? p.package;
		const mapped = aliases[id] ?? id, api = apiOf(kind) ?? (kind === undefined ? inferredApi(mapped) : undefined);
		const baseUrl = str(options.baseURL ?? options.baseUrl), models = modelsOf(p.models);
		try {
			if (api === undefined || ref(options.apiKey) || ref(baseUrl) || options.tls !== undefined || p.body !== undefined || p.api !== undefined || p.canonical !== undefined) return unsupported(id);
			const headers = headersOf(options.headers ?? p.headers);
			if (baseUrl === undefined) return builtin(mapped) && models.length === 0 && headers === undefined ? candidate(mapped, options.apiKey) : unsupported(id);
			return candidate(id, options.apiKey, { name: str(p.name) ?? id, baseUrl, api, key: "stored", models, ...(headers === undefined ? {} : { headers }) });
		} catch { return unsupported(id); }
	});
}
/** V1 auth.json entries; OAuth is detected but never transplanted. */
export function openCodeAuth(config: Table): ImportCandidate[] {
	return bounded(Object.entries(config),128).map(([id, raw]) => {
		const auth = obj(raw), mapped = aliases[id] ?? id;
		if (auth.type === "oauth") return builtin(mapped)?candidate(mapped, undefined, undefined, mapped==="openai"?"openai-codex":mapped):unsupported(id);
		return auth.type === "api" ? candidate(mapped, auth.key) : unsupported(id);
	});
}
/** V2.4.3 active credentials, schema checked before these rows are passed here. */
export function openCodeRows(rows: Table[]): ImportCandidate[] {
	return rows.filter(row => row.active === 1).map(row => {
		const id = str(row.integration_id) ?? "unknown";
		let value: Table; try { value = obj(JSON.parse(String(row.value))); } catch { return unsupported(id); }
		const mapped = aliases[id] ?? id;
		if (value.type === "oauth") return builtin(mapped)?candidate(mapped, undefined, undefined, mapped==="openai"?"openai-codex":mapped):unsupported(id);
		return value.type === "key" ? candidate(mapped, value.key) : unsupported(id);
	});
}
/** Codex rust-v0.173.0's responses-only providers and its separate API key login. */
export function codexConfig(config: Table): ImportCandidate[] {
	return bounded(Object.entries(obj(config.model_providers)),128).map(([id, raw]) => {
		const p = obj(raw), baseUrl = str(p.base_url), model = str(config.model);
		if (p.wire_api !== undefined && p.wire_api !== "responses") return unsupported(id);
		if (p.env_key !== undefined || p.auth !== undefined || p.env_http_headers !== undefined || p.query_params !== undefined || p.requires_openai_auth === true) return unsupported(id);
		try {
			const headers = headersOf(p.http_headers);
			if (baseUrl === undefined) return unsupported(id);
			return candidate(id, p.experimental_bearer_token, { name: str(p.name) ?? id, baseUrl, api: "openai-responses", key: "stored", models: config.model_provider === id && model !== undefined ? [{id:model,contextWindow:128000,reasoning:false,images:false}] : [], ...(headers === undefined ? {} : { headers }) });
		} catch { return unsupported(id); }
	});
}
export function codexAuth(config: Table): ImportCandidate[] {
	if (isStorableKey(config.OPENAI_API_KEY)) return [candidate("openai", config.OPENAI_API_KEY)];
	return config.tokens !== undefined || config.auth_mode === "chatgpt" ? [candidate("openai-codex", undefined, undefined, "openai-codex")] : [];
}
/** Kimi Code 2.8.1 providers/model aliases; OAuth references and environment references stay references. */
export function kimiConfig(config: Table): ImportCandidate[] {
	return bounded(Object.entries(obj(config.providers)),128).map(([id, raw]) => {
		const p = obj(raw), env = obj(p.env), api = apiOf(p.type), mapped = aliases[id] ?? id;
		if (p.oauth !== undefined || id === "managed:kimi-code") return candidate("kimi-coding", undefined, undefined, "kimi-coding");
		if (p.api_key_env !== undefined || api === undefined) return unsupported(id);
		const conventions:Record<string,[string,string]>={kimi:["KIMI_API_KEY","KIMI_BASE_URL"],openai:["OPENAI_API_KEY","OPENAI_BASE_URL"],openai_responses:["OPENAI_API_KEY","OPENAI_BASE_URL"],anthropic:["ANTHROPIC_API_KEY","ANTHROPIC_BASE_URL"],"google-genai":["GOOGLE_API_KEY","GOOGLE_GEMINI_BASE_URL"]};
		const convention=conventions[String(p.type)];
		if(convention===undefined||p.type==="google-genai"&&(env.VERTEXAI_API_KEY!==undefined||env.GOOGLE_VERTEX_BASE_URL!==undefined))return unsupported(id);
		const baseUrl = str(p.base_url) ?? str(env[convention[1]]) ?? (p.type==="kimi"?"https://api.moonshot.ai/v1":undefined);
		const rawKey = p.api_key ?? env[convention[0]];
		const sourceModels=bounded(Object.values(obj(config.models)).filter(raw=>obj(raw).provider===id),1000);
		if(sourceModels.some(raw=>{const m=obj(raw);return m.protocol!==undefined&&apiOf(m.protocol)!==api||m.base_url!==undefined||m.beta_api!==undefined;}))return unsupported(id);
		const models = sourceModels.map(raw => { const m = {...obj(raw),...obj(obj(raw).overrides)}, cap = Array.isArray(m.capabilities) ? m.capabilities : []; return { id: str(m.model) ?? "", contextWindow: Number.isSafeInteger(m.max_context_size) && Number(m.max_context_size)>0 ? Number(m.max_context_size) : 128000, reasoning: cap.includes("thinking"), images: cap.includes("image_in") }; });
		try {
			const headers = headersOf(p.custom_headers);
			if (baseUrl === undefined) return builtin(mapped) && models.length === 0 && headers === undefined ? candidate(mapped, rawKey) : unsupported(id);
			return candidate(id, rawKey, { name: id, baseUrl, api, key:"stored", models, ...(headers === undefined ? {} : { headers }) });
		} catch { return unsupported(id); }
	});
}
/** Claude Code 2.1.334 settings.env only. Its credentials file is never a candidate path. */
export function claudeConfig(config: Table): ImportCandidate[] {
	const env = obj(config.env);
	if (config.apiKeyHelper !== undefined || env.CLAUDE_CODE_USE_BEDROCK !== undefined || env.CLAUDE_CODE_USE_VERTEX !== undefined || env.CLAUDE_CODE_USE_FOUNDRY !== undefined) return [unsupported("anthropic")];
	const rawKey = env.ANTHROPIC_AUTH_TOKEN ?? env.ANTHROPIC_API_KEY;
	const baseUrl = str(env.ANTHROPIC_BASE_URL), modelIds = [...new Set([env.ANTHROPIC_MODEL, env.ANTHROPIC_DEFAULT_OPUS_MODEL, env.ANTHROPIC_DEFAULT_SONNET_MODEL, env.ANTHROPIC_DEFAULT_HAIKU_MODEL].flatMap(x => str(x) === undefined ? [] : [String(x)]))];
	if (rawKey === undefined && baseUrl === undefined && modelIds.length === 0) return [];
	let headers: Record<string,string> | undefined;
	if (env.ANTHROPIC_CUSTOM_HEADERS !== undefined) {
		if (typeof env.ANTHROPIC_CUSTOM_HEADERS !== "string") return [unsupported("anthropic")];
		headers = Object.create(null) as Record<string,string>;
		for (const line of env.ANTHROPIC_CUSTOM_HEADERS.split("\n")) { if (line.trim() === "") continue; const colon = line.indexOf(":"); if (colon < 1) return [unsupported("anthropic")]; headers[line.slice(0,colon).trim()] = line.slice(colon+1).trim(); }
		try { headersOf(headers); } catch { return [unsupported("anthropic")]; }
	}
	if (baseUrl === undefined && modelIds.length === 0 && headers === undefined && env.ANTHROPIC_AUTH_TOKEN === undefined) return [candidate("anthropic",rawKey)];
	return [candidate(baseUrl === undefined ? "anthropic" : "claude-import", rawKey, { name: "Anthropic", baseUrl: baseUrl ?? "https://api.anthropic.com", api:"anthropic-messages", key:"stored", models:modelIds.map(id=>({id,contextWindow:200000,reasoning:false,images:true})), ...(headers === undefined ? {} : {headers}), ...(env.ANTHROPIC_AUTH_TOKEN === undefined ? {} : {authHeader:true}) })];
}

/** ZCode v4 provider_config.json schema 1; keys are deliberately re-entered, never decrypted. */
export function zcodeConfig(data: Table): ImportCandidate[] {
	const rules = obj(obj(data.config).providerConfigRules).providerRules;
	if (data.schemaVersion !== 1 || !Array.isArray(rules)) return [unsupported("zcode")];
	return bounded(rules,128).map(raw => {
		const rule = obj(raw), id = str(rule.providerId) ?? "zcode", p = obj(rule.config), access = obj(p.access);
		// Only these pinned built-in templates can fill a sparse personal rule; no referenced
		// configuration is opened. Other inheritance needs manual configuration.
		const templates:Record<string,{type:string;baseUrl:string}>={"zai-api":{type:"anthropic-messages",baseUrl:"https://api.z.ai/api/anthropic"},"bigmodel-api":{type:"anthropic-messages",baseUrl:"https://open.bigmodel.cn/api/anthropic"},"zai-standard-api":{type:"openai-chat-completions",baseUrl:"https://api.z.ai/api/paas/v4"},"bigmodel-standard-api":{type:"openai-chat-completions",baseUrl:"https://open.bigmodel.cn/api/paas/v4"}};
		const api:Table={...(templates[String(rule.templateId)]??{}),...obj(p.api)};
		const kind = api.type === "openai-chat-completions" ? "openai-completions" : api.type;
		const state = typeof access.apiKey === "string" && access.apiKey.startsWith("enc:") ? "encrypted" : "keyNeeded";
		if (kind !== "anthropic-messages" && kind !== "openai-completions" && kind !== "openai-responses") {
			return unsupported(id);
		}
		const baseUrl = str(api.baseUrl); if (baseUrl === undefined) return unsupported(id);
		try {
			const headers = headersOf(api.headers), models = Array.isArray(p.personalModelIds) ? p.personalModelIds.filter((x):x is string=>typeof x === "string").slice(0,1000).map(model=>({id:model,contextWindow:128000,reasoning:false,images:false})) : [];
			return { ...candidate(id, undefined, {name:str(rule.providerName)??id,baseUrl,api:kind,key:"stored",models,...(headers===undefined?{}:{headers})}), state } as ImportCandidate;
		} catch { return unsupported(id); }
	});
}
