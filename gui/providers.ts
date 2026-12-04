/**
 * The GUI server's management of providers: what the wizard lists, a key held for a moment, the
 * discovery of an endpoint's models, and the save and removal of a provider. It writes through the
 * one writer of a provider (`extensions/shared/provider-store.ts`) and asks an endpoint through
 * the one discovery (`extensions/shared/discovery.ts`), whose destination policy also judges the
 * address a save writes (`extensions/shared/destination.ts`). It needs no thread: a first provider
 * is set up before any session.
 *
 * A key reaches the server on one route alone (`/api/providers/credential`), whose answer is an
 * opaque handle: the key is kept in this process's memory, for CREDENTIAL_MS and CREDENTIAL_USES
 * uses at most, MOST_CREDENTIALS at once, and forgotten once a save took it, once its time or its
 * uses are spent, and when the server stops. No other route takes a key: every body is read by
 * its exact fields. A key is never in an answer, a refusal, a record or the console: what is said
 * is a code with its parameters, never the text of an exception or of an endpoint's answer.
 */
import { randomBytes } from "node:crypto";
import { DEFAULT_CLASSIFIERS } from "../extensions/shared/classifier-defaults.ts";
import { destinationOf, keyInClear, type Resolver, systemResolver } from "../extensions/shared/destination.ts";
import { DISCOVERY_BYTES, DISCOVERY_MS, type Discovered, discoverModels, placeOf } from "../extensions/shared/discovery.ts";
import { parsedAsPi } from "../extensions/permissions/json-file.ts";
import { APIS, authFileOf, isPlainEndpoint, isStorableKey, LARGEST_AUTH_FILE, LONGEST_MODEL_ID, MOST_MODELS, type ProviderApi, type ProviderDefinition, readModels, type Refusal, removeProvider, type Revision, saveProvider, type Warning } from "../extensions/shared/provider-store.ts";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { readCredentialSnapshot, type ImportGuard } from "../extensions/shared/provider-store.ts";
import { GuiError, object } from "./protocol.ts";
import { type Code, type Said, said } from "./said.ts";

/** How long a key is held, how many uses it serves (discoveries and the save), and how many are held at once. */
export const CREDENTIAL_MS = 10 * 60_000;
export const CREDENTIAL_USES = 8;
export const MOST_CREDENTIALS = 4;
/** The providers of models.json the listing gives at most: the others are counted. */
export const MOST_LISTED = 256;
/** The capabilities a model is said to have where the user states none: pi's own context window, no reasoning, no images. */
export const DEFAULTS = Object.freeze({ contextWindow: 128_000, reasoning: false, images: false });

const isRecord = (value: unknown): value is Record<string, unknown> => object(value);

/** The keys held for a moment, by an opaque handle. */
export class Credentials {
	private held = new Map<string, { key: string; uses: number; timer: ReturnType<typeof setTimeout> }>();

	/** Holds a key: its handle and when it is forgotten. */
	put(key: string): { handle: string; expires: number; uses: number } {
		if (this.held.size >= MOST_CREDENTIALS) throw new GuiError(429, "credential.tooMany", { max: MOST_CREDENTIALS });
		const handle = randomBytes(24).toString("base64url");
		const timer = setTimeout(() => this.forget(handle), CREDENTIAL_MS);
		timer.unref();
		this.held.set(handle, { key, uses: CREDENTIAL_USES, timer });
		return { handle, expires: Date.now() + CREDENTIAL_MS, uses: CREDENTIAL_USES };
	}

	/** The key a handle holds, one use spent; forgotten once its last use is, or at once with `last`. 404 for a handle not held. */
	take(handle: unknown, last = false): string {
		const entry = typeof handle === "string" ? this.held.get(handle) : undefined;
		if (entry === undefined) throw new GuiError(404, "credential.unknown");
		const { key } = entry;
		entry.uses -= 1;
		if (last || entry.uses <= 0) this.forget(handle as string);
		return key;
	}

	/** How many keys are held. */
	get size(): number { return this.held.size; }

	forget(handle: string): void {
		const entry = this.held.get(handle);
		if (entry === undefined) return;
		clearTimeout(entry.timer);
		entry.key = "";
		this.held.delete(handle);
	}

	/** Forgets every key: when the server stops. */
	clear(): void {
		for (const handle of [...this.held.keys()]) this.forget(handle);
	}
}

/** A body that holds these keys, `optional` ones besides, and no other: `provider.invalid` otherwise. */
function fields(data: Record<string, unknown>, required: string[], optional: string[] = []): void {
	const keys = Object.keys(data);
	if (!required.every((name) => Object.hasOwn(data, name)) || keys.some((name) => !required.includes(name) && !optional.includes(name))) throw new GuiError(400, "provider.invalid");
}

/** Where a provider's key comes from, as models.json says it: a variable by its name, auth.json, none, or something else (a literal key or a command), never shown. */
type KeySource = { key: "env"; variable: string } | { key: "stored" | "none" | "other"; variable: null };

function keySourceOf(apiKey: unknown): KeySource {
	if (apiKey === undefined) return { key: "stored", variable: null };
	if (apiKey === "none") return { key: "none", variable: null };
	const named = typeof apiKey === "string" ? /^\$(?:([A-Z_][A-Z0-9_]{0,127})|\{([A-Z_][A-Z0-9_]{0,127})\})$/.exec(apiKey) : null;
	return named === null ? { key: "other", variable: null } : { key: "env", variable: named[1] ?? named[2] };
}

/** A model of models.json as the listing gives it: what the file states, null where it states nothing (pi's defaults then apply, and a cost it does not state is unknown, not zero). */
function listedModel(model: Record<string, unknown>): Record<string, unknown> | null {
	if (typeof model.id !== "string" || model.id === "" || model.id.length > LONGEST_MODEL_ID) return null;
	const cost = isRecord(model.cost) ? model.cost : undefined;
	const price = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
	return {
		id: model.id,
		contextWindow: Number.isSafeInteger(model.contextWindow) && (model.contextWindow as number) > 0 ? model.contextWindow : null,
		reasoning: typeof model.reasoning === "boolean" ? model.reasoning : null,
		images: Array.isArray(model.input) ? model.input.includes("image") : null,
		cost: cost === undefined ? null : { input: price(cost.input), output: price(cost.output), cacheRead: price(cost.cacheRead), cacheWrite: price(cost.cacheWrite) },
	};
}

/** The providers auth.json holds a credential for, by their ids: never a value. Null where the file cannot be read. */
function storedIn(agent: string): Set<string> | null {
	const read = readRegularBytes(authFileOf(agent), LARGEST_AUTH_FILE);
	if ("missing" in read) return new Set();
	if (!("bytes" in read)) return null;
	try {
		const data = parsedAsPi(read.bytes.toString("utf8"));
		return isRecord(data) ? new Set(Object.keys(data)) : null;
	} catch {
		return null;
	}
}

/** The status and the code each refusal of the writer is said with. */
const REFUSED: Readonly<Record<Refusal, readonly [number, Code]>> = Object.freeze({
	badId: [400, "providers.badId"],
	badDefinition: [400, "providers.badDefinition"],
	badKey: [400, "providers.badKey"],
	keySource: [400, "providers.keySource"],
	unreadable: [409, "providers.unreadable"],
	comments: [409, "providers.comments"],
	conflict: [409, "providers.conflict"],
	unknownProvider: [404, "providers.unknownProvider"],
	locked: [409, "providers.locked"],
	authUnreadable: [500, "providers.authUnreadable"],
	writeFailed: [500, "providers.writeFailed"],
});
/** What each warning of the writer is said as. */
const WARNED: Readonly<Record<Warning, Code>> = Object.freeze({ subscriptionToken: "providers.subscriptionToken" });

function refusal(refused: Refusal): GuiError {
	const [status, code] = REFUSED[refused];
	return GuiError.saying(status, said(code as "providers.badId"));
}

/** The API a body names: one of APIS. */
function apiOf(value: unknown): ProviderApi {
	if (typeof value !== "string" || !(APIS as readonly string[]).includes(value)) throw new GuiError(400, "provider.invalid");
	return value as ProviderApi;
}

/** An address a body names: a whole http(s) address of a host and a path, as models.json keeps one. */
function addressOf(value: unknown): string {
	if (typeof value !== "string" || value.length > 2048 || !isPlainEndpoint(value)) throw new GuiError(400, "provider.address");
	return value;
}

/** A definition a body holds, field by field: a model states its capabilities, which the page fills from what discovery said or from DEFAULTS. */
function definitionOf(value: unknown): ProviderDefinition {
	if (!isRecord(value)) throw new GuiError(400, "provider.invalid");
	fields(value, ["name", "baseUrl", "api", "key", "models"]);
	const key = value.key;
	if (!(key === "stored" || key === "none" || (isRecord(key) && Object.keys(key).join(",") === "env" && typeof key.env === "string"))) throw new GuiError(400, "provider.invalid");
	if (!Array.isArray(value.models) || value.models.length > MOST_MODELS) throw new GuiError(400, "provider.invalid");
	const models = value.models.map((model: unknown) => {
		if (!isRecord(model)) throw new GuiError(400, "provider.invalid");
		fields(model, ["id", "contextWindow", "reasoning", "images"]);
		return { id: model.id, contextWindow: model.contextWindow, reasoning: model.reasoning, images: model.images } as ProviderDefinition["models"][number];
	});
	if (typeof value.name !== "string") throw new GuiError(400, "provider.invalid");
	return { name: value.name, baseUrl: addressOf(value.baseUrl), api: apiOf(value.api), key: key as ProviderDefinition["key"], models };
}

/** What the server says of a discovery that gave no models, as a refusal. */
function discoveryRefused(found: Exclude<Awaited<ReturnType<typeof discoverModels>>, Discovered>): GuiError {
	const { endpoint } = found;
	switch (found.failure) {
		case "address": return new GuiError(400, "provider.address");
		case "forbidden": return new GuiError(403, "destination.forbidden");
		case "unresolved": return new GuiError(502, "destination.unresolved");
		case "keyInClear": return new GuiError(428, "destination.keyInClear");
		case "badKey": return new GuiError(400, "credential.unsendable");
		case "unreachable": return new GuiError(502, "discovery.unreachable", { endpoint, kind: found.kind });
		case "slow": return new GuiError(504, "discovery.slow", { endpoint, seconds: DISCOVERY_MS / 1000 });
		case "tooLarge": return new GuiError(502, "discovery.tooLarge", { endpoint, mib: DISCOVERY_BYTES >> 20 });
		case "redirect": return found.location === null ? new GuiError(502, "discovery.redirect", { endpoint }) : new GuiError(502, "discovery.redirectTo", { endpoint, to: found.location });
		case "status": return new GuiError(502, "discovery.status", { endpoint, status: found.status });
		default: return new GuiError(502, "discovery.notJson", { endpoint });
	}
}

/**
 * Judges the address a save writes, as discovery judges it: a refused or unresolved destination
 * is refused, and a key in clear beyond the machine and the LAN asks the user first (428 until
 * the body says `keyInClear: true`).
 */
async function judgeAddress(baseUrl: string, sendsAKey: boolean, confirmed: boolean, resolve: Resolver): Promise<void> {
	const destination = await destinationOf(baseUrl, resolve);
	if ("refused" in destination) throw destination.refused === "forbidden" ? new GuiError(403, "destination.forbidden") : destination.refused === "unresolved" ? new GuiError(502, "destination.unresolved") : new GuiError(400, "provider.address");
	if (sendsAKey && keyInClear(destination) && !confirmed) throw new GuiError(428, "destination.keyInClear");
}

/** The management of providers for one agent directory. `resolve` resolves a name: the system's, or a test's. */
export class Providers {
	readonly credentials = new Credentials();
	private agent: string;
	private resolve: Resolver;

	constructor(options: { agent: string; resolve?: Resolver }) {
		this.agent = options.agent;
		this.resolve = options.resolve ?? systemResolver;
	}

	/** Server-only consent snapshot. No route returns these private credential revisions. */
	importCredentials():Map<string,Revision>{
		const snapshot=readCredentialSnapshot(this.agent);
		if(!(snapshot instanceof Map))throw refusal(snapshot.refused);
		return snapshot;
	}

	/**
	 * What the wizard lists (`/api/providers`): the providers models.json defines (never a key:
	 * where theirs comes from, by a variable's name at most, and whether auth.json holds one), and
	 * pi's own providers with whether auth.json holds a credential for each; models.json's revision,
	 * which a save or a removal hands back; the capabilities a model is said to have by default.
	 */
	list(): Record<string, unknown> {
		const read = readModels(this.agent);
		const stored = storedIn(this.agent);
		const has = (id: string): boolean | null => (stored === null ? null : stored.has(id));
		const providers = "refused" in read ? {} : (read.content.providers ?? {});
		const entries = Object.entries(providers).filter(([, value]) => isRecord(value));
		const custom = entries.slice(0, MOST_LISTED).map(([id, value]) => {
			const models = Array.isArray(value.models) ? value.models.filter(isRecord) : [];
			const listed = models.slice(0, MOST_MODELS).map(listedModel).filter((model) => model !== null);
			return {
				id,
				name: typeof value.name === "string" && value.name.length <= 200 ? value.name : id,
				// An address by its place alone: a hand-written one may carry a key beside its host and path.
				baseUrl: typeof value.baseUrl === "string" && URL.canParse(value.baseUrl) ? placeOf(value.baseUrl) : null,
				api: typeof value.api === "string" && (APIS as readonly string[]).includes(value.api) ? value.api : null,
				...keySourceOf(value.apiKey),
				stored: has(id),
				models: listed,
				hidden: models.length - listed.length,
			};
		});
		return {
			revision: "refused" in read ? null : read.revision,
			readable: !("refused" in read),
			comments: "refused" in read ? false : read.comments,
			custom,
			hidden: entries.length - custom.length,
			builtin: Object.keys(DEFAULT_CLASSIFIERS).sort().map((id) => ({ id, stored: has(id), custom: Object.hasOwn(providers, id) })),
			defaults: DEFAULTS,
		};
	}

	/** `/api/providers/credential` `{ key }`: the key held, its handle given. */
	credential(data: Record<string, unknown>): Record<string, unknown> {
		fields(data, ["key"]);
		if (!isStorableKey(data.key)) throw new GuiError(400, "credential.invalid");
		return this.credentials.put(data.key);
	}

	/** `/api/providers/discover` `{ baseUrl, api, handle?, keyInClear? }`: the models the endpoint lists, with what it says of each. */
	async discover(data: Record<string, unknown>): Promise<Discovered> {
		fields(data, ["baseUrl", "api"], ["handle", "keyInClear"]);
		const baseUrl = addressOf(data.baseUrl);
		const api = apiOf(data.api);
		if (data.keyInClear !== undefined && data.keyInClear !== true) throw new GuiError(400, "provider.invalid");
		const key = data.handle === undefined ? undefined : this.credentials.take(data.handle);
		const found = await discoverModels({ baseUrl, api, key, plainKeyConfirmed: data.keyInClear === true, resolve: this.resolve });
		if ("failure" in found) throw discoveryRefused(found);
		return found;
	}

	/**
	 * `/api/providers/save` `{ id, revision, definition?, handle?, keyInClear? }`: a definition, its
	 * key (a handle), or a key alone for a provider pi knows or models.json defines, written through
	 * the one writer against the revision the page read. The handle is forgotten once the writer
	 * took it, whatever it answered.
	 */
	async save(data: Record<string, unknown>, imported?: ProviderDefinition, importGuard?:ImportGuard): Promise<{ revision: Revision; replaced: boolean; warnings: Said[] }> {
		fields(data, ["id", "revision"], ["definition", "handle", "keyInClear"]);
		if (typeof data.id !== "string" || typeof data.revision !== "string" || (data.keyInClear !== undefined && data.keyInClear !== true)) throw new GuiError(400, "provider.invalid");
		if (data.definition === undefined && data.handle === undefined) throw new GuiError(400, "provider.invalid");
		// Only the server's import snapshot may supply private headers. A page's definition has
		// no credential-bearing fields; ordinary edits retain private fields inside the writer.
		const definition = imported ?? (data.definition === undefined ? undefined : definitionOf(data.definition));
		const confirmed = data.keyInClear === true;
		// The address a key will be sent to: the definition's, or the one models.json holds for a key alone.
		if (definition !== undefined) {
			// An edit may retain private headers absent from the page's projection.
			const read = readModels(this.agent);
			const previous = "refused" in read ? undefined : read.content.providers?.[data.id];
			const headers = definition.headers ?? (importGuard===undefined&&isRecord(previous)&&previous.baseUrl===definition.baseUrl&&previous.api===definition.api&&isRecord(previous.headers) ? previous.headers : {});
			await judgeAddress(definition.baseUrl, definition.key !== "none" || Object.keys(headers).length > 0, confirmed, this.resolve);
		}
		else {
			const read = readModels(this.agent);
			const existing = "refused" in read ? undefined : read.content.providers?.[data.id];
			if (isRecord(existing) && typeof existing.baseUrl === "string") await judgeAddress(existing.baseUrl, true, confirmed, this.resolve);
		}
		const credential = data.handle === undefined ? undefined : this.credentials.take(data.handle, true);
		const saved = await saveProvider(this.agent, { id: data.id, definition, credential, expected: data.revision as Revision, imported:importGuard });
		if (!saved.ok) throw "refused" in saved ? refusal(saved.refused) : new GuiError(500, "providers.definitionWithoutKey");
		return { revision: saved.revision, replaced: saved.replaced, warnings: saved.warnings.map((warning) => said(WARNED[warning] as "providers.subscriptionToken")) };
	}

	/** `/api/providers/remove` `{ id, revision, credential? }`: a provider of models.json taken out, its stored key with it where `credential` says so. */
	async remove(data: Record<string, unknown>): Promise<{ revision: Revision }> {
		fields(data, ["id", "revision"], ["credential"]);
		if (typeof data.id !== "string" || typeof data.revision !== "string" || (data.credential !== undefined && typeof data.credential !== "boolean")) throw new GuiError(400, "provider.invalid");
		const removed = await removeProvider(this.agent, { id: data.id, expected: data.revision as Revision, credential: data.credential === true });
		if (!removed.ok) throw refusal(removed.refused);
		return { revision: removed.revision };
	}

	/** Forgets every key held: when the server stops. */
	close(): void {
		this.credentials.clear();
	}
}
