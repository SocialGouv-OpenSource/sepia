/**
 * Asking an endpoint which models it serves: the one discovery of `/provider add` and of the GUI's
 * server, through the destination policy (`destination.ts`): the address judged and pinned, no
 * redirect followed, the answer bounded in bytes, time, models and id length.
 *
 * The key, where one is given, goes into the one request, to the one address judged; it goes in
 * clear only to the machine or the LAN unless the caller says the user confirmed it
 * (`plainKeyConfirmed`). Every failure is a fixed kind with what the caller may say of it (the
 * endpoint by its place, a status): no message of an exception, no text of the answer, and no
 * model id that holds a part of the key (an endpoint may echo what it was sent), which is counted
 * (`withheld`) instead.
 */
import { LONGEST_MODEL_ID, MOST_MODELS, type ProviderApi } from "./provider-store.ts";
import { type Destination, destinationOf, keyInClear, pinnedRequest, type Resolver, sendableHeader, systemResolver } from "./destination.ts";

/** The bytes of an answer read at most. */
export const DISCOVERY_BYTES = 4 << 20;
/** The milliseconds a discovery takes at most, from the first byte sent to the last read. */
export const DISCOVERY_MS = 15_000;
/** The characters of a part of a key that a model id may not hold. */
export const KEY_PART = 12;

/** A model an endpoint lists, with what it says of it: null where it says nothing. */
export interface DiscoveredModel {
	id: string;
	contextWindow: number | null;
	reasoning: boolean | null;
	images: boolean | null;
}

export interface Discovered {
	models: DiscoveredModel[];
	/** Models past MOST_MODELS, not given. */
	hidden: number;
	/** Ids that hold a part of the key, not given. */
	withheld: number;
	/** Ids longer than LONGEST_MODEL_ID, or that are no id a definition takes, not given. */
	tooLong: number;
}

/** Why a discovery gave no models, with the endpoint asked by its place (an origin and a path: nothing the address may carry beside them). */
export type DiscoveryFailure =
	| { failure: "address" | "forbidden" | "unresolved" | "keyInClear" | "badKey" | "slow" | "tooLarge" | "notJson"; endpoint: string }
	| { failure: "unreachable"; endpoint: string; kind: string }
	| { failure: "status"; endpoint: string; status: number }
	/** `location`: where it leads, by its place, when that holds no part of the key. */
	| { failure: "redirect"; endpoint: string; location: string | null };

/** An address by its place: its origin and its path. */
export function placeOf(address: string): string {
	const url = new URL(address);
	return `${url.origin}${url.pathname}`;
}

/** Whether a text holds a part of the key: the key, or any KEY_PART characters of it in a row. */
export function holdsAPartOf(text: string, key: string | undefined): boolean {
	if (key === undefined || key === "") return false;
	if (key.length <= KEY_PART) return text.includes(key);
	for (let at = 0; at + KEY_PART <= text.length; at++) if (key.includes(text.slice(at, at + KEY_PART))) return true;
	return false;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** A count of tokens an entry gives, or null. */
function contextOf(entry: Record<string, unknown>): number | null {
	const provider = isRecord(entry.top_provider) ? entry.top_provider : {};
	for (const value of [entry.context_length, entry.context_window, entry.max_model_len, entry.max_input_tokens, entry.inputTokenLimit, entry.contextWindow, provider.context_length]) {
		if (Number.isSafeInteger(value) && (value as number) > 0) return value as number;
	}
	return null;
}

/** Whether an entry says the model reasons: OpenRouter's parameters, Gemini's `thinking`; null where it says nothing. */
function reasoningOf(entry: Record<string, unknown>): boolean | null {
	if (Array.isArray(entry.supported_parameters)) return entry.supported_parameters.includes("reasoning");
	if (typeof entry.thinking === "boolean") return entry.thinking;
	return null;
}

/** Whether an entry says the model reads images: its input modalities; null where it says nothing. */
function imagesOf(entry: Record<string, unknown>): boolean | null {
	const modalities = isRecord(entry.architecture) ? entry.architecture.input_modalities : entry.input_modalities;
	return Array.isArray(modalities) ? modalities.includes("image") : null;
}

/** The models an answer lists: OpenAI's `data[].id`, Gemini's `models[].name` (`models/` taken off). */
export function modelsOf(payload: unknown, key: string | undefined): Discovered {
	const listed = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);
	const body = isRecord(payload) ? payload : {};
	const entries = [
		...listed(body.data).map((entry) => ({ id: entry.id, entry })),
		...listed(body.models).map((entry) => ({ id: typeof entry.name === "string" ? entry.name.replace(/^models\//, "") : entry.name, entry })),
	];
	const seen = new Map<string, DiscoveredModel>();
	let withheld = 0;
	let tooLong = 0;
	for (const { id, entry } of entries) {
		if (typeof id !== "string" || id === "") continue;
		if (holdsAPartOf(id, key)) { withheld++; continue; }
		if (id.length > LONGEST_MODEL_ID || id !== id.trim() || CONTROL.test(id)) { tooLong++; continue; }
		if (!seen.has(id)) seen.set(id, { id, contextWindow: contextOf(entry), reasoning: reasoningOf(entry), images: imagesOf(entry) });
	}
	const models = [...seen.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
	return { models: models.slice(0, MOST_MODELS), hidden: Math.max(0, models.length - MOST_MODELS), withheld, tooLong };
}

/** The path and headers of the request that lists an API's models. */
function requestFor(base: URL, api: ProviderApi, key: string | undefined): { path: string; headers: Record<string, string> } {
	const root = base.pathname.replace(/\/+$/, "");
	const headers: Record<string, string> = { accept: "application/json" };
	if (api === "anthropic-messages") {
		headers["anthropic-version"] = "2023-06-01";
		if (key) headers["x-api-key"] = key;
		return { path: `${root}/v1/models`, headers };
	}
	if (api === "google-generative-ai") {
		if (key) headers["x-goog-api-key"] = key;
		return { path: `${root}/models`, headers };
	}
	if (key) headers.authorization = `Bearer ${key}`;
	return { path: `${root}/models`, headers };
}

/**
 * Asks the endpoint at `baseUrl` for its models. `key` goes into the request alone. The address
 * is judged first (`destinationOf`); a key in clear beyond the machine and the LAN is refused
 * unless `plainKeyConfirmed`.
 */
export async function discoverModels(options: { baseUrl: string; api: ProviderApi; key?: string; plainKeyConfirmed?: boolean; resolve?: Resolver; timeoutMs?: number; maxBytes?: number }): Promise<Discovered | DiscoveryFailure> {
	const { baseUrl, api, key } = options;
	if (!URL.canParse(baseUrl)) return { failure: "address", endpoint: "" };
	const base = new URL(baseUrl);
	const { path, headers } = requestFor(base, api, key);
	const endpoint = `${base.origin}${path}`;
	if (base.username !== "" || base.password !== "" || base.search !== "" || base.hash !== "" || baseUrl.includes("?") || baseUrl.includes("#")) return { failure: "address", endpoint };
	const destination: Destination | { refused: string } = await destinationOf(baseUrl, options.resolve ?? systemResolver);
	if ("refused" in destination) return { failure: destination.refused as "address" | "forbidden" | "unresolved", endpoint };
	if (key && keyInClear(destination) && !options.plainKeyConfirmed) return { failure: "keyInClear", endpoint };
	if (key !== undefined && !Object.values(headers).every(sendableHeader)) return { failure: "badKey", endpoint };
	const answer = await pinnedRequest(destination, path, headers, { timeoutMs: options.timeoutMs ?? DISCOVERY_MS, maxBytes: options.maxBytes ?? DISCOVERY_BYTES });
	if ("failure" in answer) return answer.failure === "unreachable" ? { failure: "unreachable", endpoint, kind: answer.kind } : { failure: answer.failure, endpoint };
	if (answer.status >= 300 && answer.status < 400) {
		const location = typeof answer.headers.location === "string" && URL.canParse(answer.headers.location, endpoint) ? placeOf(new URL(answer.headers.location, endpoint).toString()) : null;
		return { failure: "redirect", endpoint, location: location !== null && !holdsAPartOf(location, key) ? location : null };
	}
	if (answer.status < 200 || answer.status >= 300) return { failure: "status", endpoint, status: answer.status };
	let payload: unknown;
	try {
		payload = JSON.parse(answer.body.toString("utf8"));
	} catch {
		return { failure: "notJson", endpoint };
	}
	return modelsOf(payload, key);
}
