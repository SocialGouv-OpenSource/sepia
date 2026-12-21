/**
 * The one writer of a provider: its definition in `<agent directory>/models.json`, and its key in
 * `<agent directory>/auth.json`, the two files pi reads. `/provider add` and `/provider remove`
 * write through it, and so will the GUI's server; nothing else of this package writes either file.
 *
 * models.json. pi only reads it (its `ModelRegistry` reloads it; no writer of pi's touches it).
 * A change is a read-modify-write under the lock pi's discipline gives a file of the agent
 * directory (`pi-lock.ts`, `models.json.lock` beside its real path), so two writers of this
 * package never interleave. The caller hands the revision it read (`readModels`): under the lock
 * the file is read again, and when it is no longer that revision the change is refused
 * (`conflict`), never written over what someone else wrote meanwhile. The change is made in the
 * text itself: only the span of the provider written or removed changes, every other byte of the
 * file stays as it was (its other providers, its key order, its spacing, a byte order mark); a
 * file that holds `//` comments is not written at all, since pi takes them off and a writer that
 * parses would lose them (`comments`). The text is replaced atomically: a draft made new beside
 * the real file (0600, written whole and synced), renamed over it; a link named models.json stays
 * a link, its target replaced.
 *
 * auth.json. pi writes it through its `AuthStorage` (`dist/core/auth-storage.js`), which its
 * package does not export to an extension: the file is made when absent (`{}`, 0600, its folder
 * 0700), locked as pi locks it, read, and written back whole, in place, as pi writes it (so its
 * mode and its links stay what the user made them). A key is stored as a literal: pi expands
 * `$NAME` and `${NAME}` in a stored key and runs one that starts with `!` (`resolve-config-value.js`),
 * so every key written is escaped as pi's `custom-provider.md` says (`$` doubled, a leading `!`
 * written `$!`) and reads back, through pi's own resolution, as it was typed (`literalKey`). It is
 * stored as `{ "type": "api_key", "key": … }`, never as an OAuth credential, which pi would refresh.
 *
 * Both. models.json is written first and auth.json second, under both locks (models.json's, then
 * auth.json's, always in that order). When the key cannot be written once the definition is, the
 * definition is put back as it was (the bytes read, or no file), unless the file no longer holds
 * what was written, in which case nothing is undone and the result says what stands (`partial`):
 * a definition without its key, never a key without its provider.
 *
 * Every refusal is a fixed code with a fixed detail: no message of an exception is handed on, since
 * a parser quotes the text it stopped at and the text may be a key.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { holdsJsonComments, parsedAsPi } from "../permissions/json-file.ts";
import { takePiLock, type PiLock } from "./pi-lock.ts";
import { desktopStore, readRegularBytes } from "./regular-file.ts";

/** The schema a models.json this writer makes names. */
export const MODELS_SCHEMA = "https://pi.dev/schemas/models.schema.json";
/** The largest models.json read. */
export const LARGEST_MODELS_FILE = 4 << 20;
/** The largest auth.json read. */
export const LARGEST_AUTH_FILE = 4 << 20;
/** The longest key stored, in characters. */
export const LONGEST_KEY = 16 * 1024;
/** The models a definition holds at most. */
export const MOST_MODELS = 1000;
/** The longest model id, in characters. */
export const LONGEST_MODEL_ID = 256;
/** The protocols a definition may speak. */
export const APIS = ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"] as const;
export type ProviderApi = (typeof APIS)[number];

/** A provider's identifier as `/provider add` takes it: small letters, digits and dashes, no dash first. */
export const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** The name of an environment variable as they are written: capitals, digits and `_`. */
export const VARIABLE_NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;
/** The origin of Anthropic's own API: a subscription token is meant for it alone. */
export const ANTHROPIC_ORIGIN = "https://api.anthropic.com";

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** What a models.json holds, as far as this writer reads it. */
export interface ModelsFile {
	$schema?: string;
	providers?: Record<string, Record<string, unknown>>;
	[key: string]: unknown;
}

/** A file as it was read: `missing`, or the sha256 of its bytes. */
export type Revision = "missing" | `sha256:${string}`;

/** Server-only import consent. Never sent to a page: one exact credential value, or its absence. */
export interface ImportGuard { credential: Revision }

/** models.json as it stands: its value as pi parses it, whether it holds comments, its revision. */
export interface ModelsRead {
	content: ModelsFile;
	comments: boolean;
	revision: Revision;
}

/** A model of a definition: pi's defaults stand for what is not said. */
export interface ModelSpec {
	id: string;
	reasoning: boolean;
	images: boolean;
	contextWindow: number;
}

/**
 * A custom endpoint. Where its key comes from: the name of a variable pi reads (`env`), the key
 * stored in auth.json (`stored`: by `/login`, or by this writer's `credential`), or none (a local
 * server).
 */
export interface ProviderDefinition {
	name: string;
	baseUrl: string;
	api: ProviderApi;
	key: { env: string } | "stored" | "none";
	models: ModelSpec[];
	/** Literal HTTP headers; values are private configuration, never a page listing. */
	headers?: Record<string, string>;
	authHeader?: boolean;
}

/** Why a change was refused: a code, said by the caller in its own words. */
export type Refusal =
	| "badId"
	| "badDefinition"
	| "badKey"
	| "keySource"
	| "unreadable"
	| "comments"
	| "conflict"
	| "unknownProvider"
	| "locked"
	| "authUnreadable"
	| "writeFailed";

/** What a caller is told beside a change made. `subscriptionToken`: a key that holds `sk-ant-oat` goes to an address that is not Anthropic's, and pi sends it there as Claude Code would. */
export type Warning = "subscriptionToken";

export type Saved =
	| { ok: true; replaced: boolean; revision: Revision; warnings: Warning[] }
	| { ok: false; refused: Refusal }
	/** The definition is written and its key is not, and the definition could not be put back: models.json names a provider whose key auth.json does not hold. */
	| { ok: false; partial: "definitionWithoutKey" };

export type Removed = { ok: true; revision: Revision } | { ok: false; refused: Refusal };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;
const revisionOf = (bytes: Buffer | undefined): Revision => (bytes === undefined ? "missing" : `sha256:${createHash("sha256").update(bytes).digest("hex")}`);

/** A refusal raised inside this module and turned into a result at its edge. */
class Refused extends Error {
	readonly refusal: Refusal;
	constructor(refusal: Refusal) {
		super(refusal);
		this.refusal = refusal;
	}
}

export function modelsFileOf(agentDir: string): string {
	return join(agentDir, "models.json");
}

export function authFileOf(agentDir: string): string {
	return join(agentDir, "auth.json");
}

/**
 * A key as pi stores it so that it reads back as typed: every `$` doubled, then a leading `!`
 * written `$!`. pi reads `$$` as `$` and `$!` as `!` in a value that does not start with `!`, and
 * runs as a command a value that does (`resolve-config-value.js`).
 */
export function literalKey(key: string): string {
	// Split and joined: in a replacement string `$$` means one `$`.
	const doubled = key.split("$").join("$$");
	return doubled.startsWith("!") ? `$${doubled}` : doubled;
}

/** Whether a key is one this writer stores: not empty, LONGEST_KEY characters at most, no control character (a line break is no part of a key, and no header carries one). */
export function isStorableKey(key: unknown): key is string {
	return typeof key === "string" && key.length > 0 && key.length <= LONGEST_KEY && !CONTROL.test(key);
}

/**
 * Whether a base address is one to keep: a whole http or https address with nothing but a host
 * and a path. User information, a query or a fragment is where an address carries a key, and the
 * address is written to models.json and named when the endpoint fails.
 */
export function isPlainEndpoint(address: string): boolean {
	if (!URL.canParse(address)) return false;
	const url = new URL(address);
	if (url.protocol !== "http:" && url.protocol !== "https:") return false;
	return url.username === "" && url.password === "" && !address.includes("?") && !address.includes("#");
}

/** Whether a key turns pi's Claude Code identity on for an address that is not Anthropic's own (`anthropic-messages.js`, `isOAuthToken`). */
export function sendsASubscriptionTokenElsewhere(key: string, provider: string, baseUrl: string | undefined): boolean {
	if (!key.includes("sk-ant-oat")) return false;
	if (baseUrl === undefined) return provider !== "anthropic";
	return !URL.canParse(baseUrl) || new URL(baseUrl).origin !== ANTHROPIC_ORIGIN;
}

/** The bytes of a file this writer reads, or undefined where nothing stands; anything else that stands there is refused with `refusal`. */
function bytesOf(file: string, limit: number, refusal: Refusal): Buffer | undefined {
	const read = readRegularBytes(file, limit);
	if ("missing" in read) return undefined;
	if (!("bytes" in read)) throw new Refused(refusal);
	return read.bytes;
}

/** models.json read from its bytes: its value as pi parses it (a byte order mark, comments and a comma before a closing bracket are no error), or `unreadable`. */
function modelsFrom(bytes: Buffer | undefined): ModelsRead {
	if (bytes === undefined) return { content: {}, comments: false, revision: "missing" };
	const text = bytes.toString("utf8");
	let parsed: unknown;
	try {
		parsed = parsedAsPi(text, true);
	} catch {
		throw new Refused("unreadable");
	}
	if (!isRecord(parsed) || (parsed.providers !== undefined && !isRecord(parsed.providers))) throw new Refused("unreadable");
	return { content: parsed as ModelsFile, comments: holdsJsonComments(text), revision: revisionOf(bytes) };
}

/**
 * models.json as it stands now, with its revision, to hand back to `saveProvider` or
 * `removeProvider`: a file that is no regular file of LARGEST_MODELS_FILE bytes at most, or no
 * JSON object as pi reads one, is `unreadable`.
 */
export function readModels(agentDir: string): ModelsRead | { refused: "unreadable" } {
	try {
		return modelsFrom(bytesOf(modelsFileOf(agentDir), LARGEST_MODELS_FILE, "unreadable"));
	} catch (error) {
		if (error instanceof Refused) return { refused: "unreadable" };
		throw error;
	}
}

/** A definition checked, as models.json holds it; `badDefinition` for one that is not of its shape. */
function definitionValue(definition: ProviderDefinition): Record<string, unknown> {
	const { name, baseUrl, api, key, models } = definition;
	if (definition.authHeader !== undefined && typeof definition.authHeader !== "boolean") throw new Refused("badDefinition");
	const headers = definition.headers;
	if (headers !== undefined && (!isRecord(headers) || Object.keys(headers).length > 32 || Object.entries(headers).some(([name, value]) => name.length > 128 || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || typeof value !== "string" || value.length > 16384 || CONTROL.test(value)) || JSON.stringify(headers).length > 32768)) throw new Refused("badDefinition");
	if (typeof name !== "string" || name.trim() === "" || name.length > 200 || CONTROL.test(name)) throw new Refused("badDefinition");
	if (typeof baseUrl !== "string" || baseUrl.length > 2048 || !isPlainEndpoint(baseUrl)) throw new Refused("badDefinition");
	if (!(APIS as readonly string[]).includes(api)) throw new Refused("badDefinition");
	if (!(key === "stored" || key === "none" || (isRecord(key) && typeof key.env === "string" && VARIABLE_NAME.test(key.env)))) throw new Refused("badDefinition");
	if (!Array.isArray(models) || models.length === 0 || models.length > MOST_MODELS) throw new Refused("badDefinition");
	const ids = new Set<string>();
	for (const model of models) {
		if (!isRecord(model) || typeof model.id !== "string" || model.id.length === 0 || model.id.length > LONGEST_MODEL_ID || model.id !== model.id.trim() || CONTROL.test(model.id) || ids.has(model.id)) throw new Refused("badDefinition");
		if (typeof model.reasoning !== "boolean" || typeof model.images !== "boolean" || !Number.isSafeInteger(model.contextWindow) || model.contextWindow <= 0) throw new Refused("badDefinition");
		ids.add(model.id);
	}
	return {
		name,
		baseUrl,
		api,
		...(headers === undefined ? {} : { headers: Object.fromEntries(Object.entries(headers).map(([name,value]) => [name,literalKey(value)])) }),
		...(definition.authHeader === undefined ? {} : { authHeader: definition.authHeader }),
		// A key from a variable is written as pi's reference to it; a stored key is auth.json's and is not named here.
		...(key === "none" ? { apiKey: "none" } : key === "stored" ? {} : { apiKey: `$${key.env}` }),
		models: models.map((model) => ({ id: model.id, reasoning: model.reasoning, input: model.images ? ["text", "image"] : ["text"], contextWindow: model.contextWindow })),
	};
}

// ---------------------------------------------------------------------------------------------
// The spans of a JSON text: where each member of an object starts and ends, so that a change
// replaces the text of one provider and keeps every other byte. The text is one pi parsed
// already (no comments: a file that holds some is not written), a comma before a closing
// bracket included.

interface Member {
	key: string;
	/** Where the member's key starts, and where its value ends. */
	start: number;
	valueStart: number;
	end: number;
}

interface ObjectSpan {
	open: number;
	close: number;
	members: Member[];
}

const isBlank = (char: string | undefined): boolean => char === " " || char === "\t" || char === "\n" || char === "\r";

function skipBlanks(text: string, at: number): number {
	while (isBlank(text[at])) at++;
	return at;
}

/** The end of the string that starts at `at` (its opening quote), and its value. */
function stringAt(text: string, at: number): { end: number; value: string } {
	let index = at + 1;
	while (index < text.length && text[index] !== '"') index += text[index] === "\\" ? 2 : 1;
	if (index >= text.length) throw new Refused("unreadable");
	return { end: index + 1, value: parsedAsPi(text.slice(at, index + 1)) as string };
}

/** The end of the value that starts at `at`, and its members when it is an object. */
function valueAt(text: string, at: number): { end: number; object?: ObjectSpan } {
	const first = text[at];
	if (first === '"') return { end: stringAt(text, at).end };
	if (first === "{" || first === "[") {
		const close = first === "{" ? "}" : "]";
		const members: Member[] = [];
		let index = skipBlanks(text, at + 1);
		while (text[index] !== close) {
			if (index >= text.length) throw new Refused("unreadable");
			let start = index;
			let key = "";
			let valueStart = index;
			if (first === "{") {
				if (text[index] !== '"') throw new Refused("unreadable");
				const name = stringAt(text, index);
				key = name.value;
				index = skipBlanks(text, name.end);
				if (text[index] !== ":") throw new Refused("unreadable");
				valueStart = index = skipBlanks(text, index + 1);
			} else {
				start = valueStart = index;
			}
			const value = valueAt(text, valueStart);
			members.push({ key, start, valueStart, end: value.end });
			index = skipBlanks(text, value.end);
			if (text[index] === ",") index = skipBlanks(text, index + 1);
			else if (text[index] !== close) throw new Refused("unreadable");
		}
		return { end: index + 1, object: first === "{" ? { open: at, close: index, members } : undefined };
	}
	let index = at;
	while (index < text.length && !isBlank(text[index]) && text[index] !== "," && text[index] !== "}" && text[index] !== "]") index++;
	if (index === at) throw new Refused("unreadable");
	return { end: index };
}

/** The indentation of the line `at` stands on, up to `at`, when only blanks stand before it there. */
function indentationAt(text: string, at: number): string | undefined {
	const lineStart = text.lastIndexOf("\n", at - 1) + 1;
	const before = text.slice(lineStart, at);
	return /^[ \t]*$/.test(before) ? before : undefined;
}

/** A value written as JSON, its lines after the first indented by `indent`, one step being `step`. */
function written(value: unknown, indent: string, step: string): string {
	return JSON.stringify(value, null, step).split("\n").join(`\n${indent}`);
}

/**
 * The text of models.json with the provider `id` set to `value`, or removed (`undefined`): only
 * the span of that member changes, or a member is added at the end of `providers` (or a
 * `providers` member at the end of the file, where it has none).
 */
function withProvider(text: string, id: string, value: Record<string, unknown> | undefined): string {
	const bom = text.startsWith("\ufeff") ? 1 : 0;
	const top = valueAt(text, skipBlanks(text, bom)).object;
	if (top === undefined) throw new Refused("unreadable");
	// The step of the file's indentation: what its first member stands behind, two spaces otherwise.
	const firstTop = top.members[0];
	const topIndent = firstTop === undefined ? undefined : indentationAt(text, firstTop.start);
	const step = topIndent !== undefined && topIndent.length > 0 ? topIndent : "  ";
	const providersMember = top.members.filter((member) => member.key === "providers").at(-1);
	if (providersMember === undefined) {
		if (value === undefined) return text;
		const member = `"providers": ${written({ [id]: value }, step, step)}`;
		return insertMember(text, top, member, step, "");
	}
	const providers = valueAt(text, providersMember.valueStart).object;
	if (providers === undefined) throw new Refused("unreadable");
	const outer = indentationAt(text, providersMember.start) ?? step;
	const inner = providers.members[0] === undefined ? `${outer}${step}` : (indentationAt(text, providers.members[0].start) ?? `${outer}${step}`);
	// pi keeps the last of two members of one name, as JSON.parse does: that is the one replaced.
	const existing = providers.members.filter((member) => member.key === id);
	const current = existing.at(-1);
	if (value === undefined) {
		if (current === undefined) return text;
		return removeMember(text, providers, current);
	}
	if (current !== undefined) return `${text.slice(0, current.valueStart)}${written(value, inner, step)}${text.slice(current.end)}`;
	return insertMember(text, providers, `${JSON.stringify(id)}: ${written(value, inner, step)}`, inner, outer);
}

/** `object` with `member` added after its last member, on a line of its own indented by `indent`, the closing bracket on a line indented by `closing`. */
function insertMember(text: string, object: ObjectSpan, member: string, indent: string, closing: string): string {
	const last = object.members.at(-1);
	if (last === undefined) return `${text.slice(0, object.open + 1)}\n${indent}${member}\n${closing}${text.slice(object.close)}`;
	const after = skipBlanks(text, last.end);
	const trailing = text[after] === ",";
	// After the last member, and after a comma that already follows it, so that what stood behind it (its line end, the closing bracket's indentation) stays as it was.
	const at = trailing ? after + 1 : last.end;
	return `${text.slice(0, at)}${trailing ? "" : ","}\n${indent}${member}${trailing ? "," : ""}${text.slice(at)}`;
}

/** `object` without `member`: its text and the comma that separates it from a neighbour. */
function removeMember(text: string, object: ObjectSpan, member: Member): string {
	const index = object.members.indexOf(member);
	const next = object.members[index + 1];
	if (next !== undefined) {
		// From its key to the key of the next member, which takes its place on its line.
		const lineStart = text.lastIndexOf("\n", member.start - 1) + 1;
		const nextLineStart = text.lastIndexOf("\n", next.start - 1) + 1;
		if (indentationAt(text, member.start) !== undefined && indentationAt(text, next.start) !== undefined && nextLineStart > lineStart) return `${text.slice(0, lineStart)}${text.slice(nextLineStart)}`;
		return `${text.slice(0, member.start)}${text.slice(next.start)}`;
	}
	const previous = object.members[index - 1];
	const after = skipBlanks(text, member.end);
	const end = text[after] === "," ? after + 1 : member.end;
	// The last member: from the end of the one before (its comma with it) to the end of this one.
	if (previous !== undefined) return `${text.slice(0, previous.end)}${text.slice(end)}`;
	return `${text.slice(0, object.open + 1)}${text.slice(skipBlanks(text, end) === object.close ? object.close : end)}`;
}

/** Replaces the file at its real path `target` with `text`: a draft made new beside it, 0600, written whole and synced, renamed over it. */
function replaceAtomically(target: string, text: string): void {
	if (desktopStore) return desktopStore.writePrivateFile(target, text, true);
	const draft = `${target}.${process.pid}.${randomUUID()}.tmp`;
	writeFileSync(draft, text, { flag: "wx", mode: 0o600, flush: true });
	try {
		renameSync(draft, target);
	} catch (error) {
		unlinkSync(draft);
		throw error;
	}
}

/** Makes auth.json where it is not, as pi does before it locks it: `{}`, 0600, in a folder made 0700. */
function ensureAuthFile(file: string): void {
	if (desktopStore) {
		desktopStore.ensurePrivateFolder(dirname(file));
		if (!existsSync(file)) desktopStore.writePrivateFile(file, "{}", false);
		desktopStore.checkPrivateFile(file);
		return;
	}
	const folder = dirname(file);
	if (!existsSync(folder)) mkdirSync(folder, { recursive: true, mode: 0o700 });
	if (!existsSync(file)) writeFileSync(file, "{}", { encoding: "utf8", mode: 0o600 });
}

/** auth.json's text with `provider`'s credential set to `credential`, or taken out (`undefined`), as pi's `AuthStorage` writes it. */
function authData(bytes: Buffer | undefined): Record<string,unknown> {
	let data: unknown = {};
	if (bytes !== undefined && bytes.length > 0) {
		try {
			data = parsedAsPi(bytes.toString("utf8"));
		} catch {
			throw new Refused("authUnreadable");
		}
	}
	if (!isRecord(data)) throw new Refused("authUnreadable");
	return data;
}

function credentialRevision(data: Record<string,unknown>, provider: string): Revision {
	return Object.hasOwn(data,provider) ? revisionOf(Buffer.from(JSON.stringify(data[provider]),"utf8")) : "missing";
}

/** Private per-provider snapshot: unrelated credential changes do not invalidate another candidate. */
export function readCredentialSnapshot(agentDir: string): Map<string,Revision> | {refused:"authUnreadable"} {
	try {
		const data=authData(bytesOf(authFileOf(agentDir),LARGEST_AUTH_FILE,"authUnreadable"));
		return new Map(Object.keys(data).map(id=>[id,credentialRevision(data,id)]));
	} catch { return {refused:"authUnreadable"}; }
}

function authWith(bytes: Buffer | undefined, provider: string, credential: Record<string, unknown> | undefined): string {
	const data=authData(bytes);
	const next: Record<string, unknown> = { ...data };
	if (credential === undefined) delete next[provider];
	else next[provider] = credential;
	return JSON.stringify(next, null, 2);
}

async function locked(file: string): Promise<PiLock> {
	try {
		if (desktopStore) {
			try { desktopStore.checkPrivateFile(file); }
			catch (error) { if (code(error) !== "ENOENT") throw new Refused("unreadable"); }
		}
		return await takePiLock(file);
	} catch (error) {
		if ((error as { code?: unknown }).code === "ELOCKED") throw new Refused("locked");
		throw error;
	}
}

/**
 * Writes a provider: its definition in models.json (`definition`, where one is given), its key in
 * auth.json (`credential`, where one is given, stored as a literal), or both. `expected` is the
 * revision of models.json the caller read (`readModels`): a file that changed since is not written
 * (`conflict`). A definition whose key is `stored` is the one a credential may come with; a
 * credential given beside a definition that names another source is `keySource`. A credential
 * alone is for a provider pi knows by itself, or one models.json defines already.
 */
export async function saveProvider(agentDir: string, { id, definition, credential, expected, imported }: { id: string; definition?: ProviderDefinition; credential?: string; expected: Revision; imported?: ImportGuard }): Promise<Saved> {
	try {
		if (definition === undefined ? !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) : !PROVIDER_ID.test(id)) throw new Refused("badId");
		if (definition === undefined && credential === undefined) throw new Refused("badDefinition");
		const value = definition === undefined ? undefined : definitionValue(definition);
		if(imported!==undefined&&credential===undefined)throw new Refused("badKey");
		if (credential !== undefined) {
			if (!isStorableKey(credential)) throw new Refused("badKey");
			if (definition !== undefined && definition.key !== "stored") throw new Refused("keySource");
		}
		mkdirSync(agentDir, { recursive: true, mode: 0o700 });
		const modelsLock = await locked(modelsFileOf(agentDir));
		let importAuthLock: PiLock | undefined;
		try {
			const before = bytesOf(modelsLock.target, LARGEST_MODELS_FILE, "unreadable");
			const read = modelsFrom(before);
			if (read.revision !== expected) throw new Refused("conflict");
			const replaced = read.content.providers?.[id] !== undefined;
			// A key-only import reviewed a built-in destination, never a hidden custom override.
			if(imported!==undefined&&definition===undefined&&replaced)throw new Refused("conflict");
			// Acquire in the existing models -> auth order. A conflict must publish no model
			// definition, even transiently to readers that do not participate in the locks.
			if(imported!==undefined){
				importAuthLock=await locked(authFileOf(agentDir));
				const authBefore=bytesOf(importAuthLock.target,LARGEST_AUTH_FILE,"authUnreadable");
				if(credentialRevision(authData(authBefore),id)!==imported.credential)throw new Refused("conflict");
			}
			let after = before;
			if (value !== undefined) {
				// An editor never receives secret header values. Omission preserves them under the
				// same revision/lock; an explicit empty map or false replaces them.
				const previous = read.content.providers?.[id];
				if(imported!==undefined){value.headers??={};value.authHeader??=false;}
				if(imported===undefined&&previous?.baseUrl===definition?.baseUrl&&previous?.api===definition?.api){
					if (definition?.headers === undefined && previous?.headers !== undefined) value.headers = previous.headers;
					if (definition?.authHeader === undefined && previous?.authHeader !== undefined) value.authHeader = previous.authHeader;
				}
				if (read.comments) throw new Refused("comments");
				// An edit of capabilities does not erase prices supplied by an earlier import.
				// A changed destination may charge differently: its prices become unknown.
				if (previous !== undefined && previous.baseUrl === value.baseUrl && previous.api === value.api && Array.isArray(previous.models)) {
					for (const model of value.models as Record<string, unknown>[]) {
						const old = previous.models.find((item) => isRecord(item) && item.id === model.id);
						if (isRecord(old) && isRecord(old.cost)) model.cost = old.cost;
					}
				}
				const text = before === undefined ? `${JSON.stringify({ $schema: MODELS_SCHEMA, providers: { [id]: value } }, null, 2)}\n` : withProvider(before.toString("utf8"), id, value);
				after = Buffer.from(text, "utf8");
				try {
					replaceAtomically(modelsLock.target, text);
				} catch {
					throw new Refused("writeFailed");
				}
			}
			const baseUrl = definition?.baseUrl ?? (typeof read.content.providers?.[id]?.baseUrl === "string" ? (read.content.providers[id].baseUrl as string) : undefined);
			const warnings: Warning[] = credential !== undefined && sendsASubscriptionTokenElsewhere(credential, id, baseUrl) ? ["subscriptionToken"] : [];
			if (credential !== undefined) {
				const stored = await storeCredential(agentDir, id, { type: "api_key", key: literalKey(credential) }, undefined, importAuthLock);
				if (stored !== "ok") {
					if (value === undefined) throw new Refused(stored);
					// The key could not be written: the definition goes back to what was read, unless someone changed it meanwhile.
					if (!putBack(modelsLock.target, before, after)) return { ok: false, partial: "definitionWithoutKey" };
					throw new Refused(stored);
				}
			}
			return { ok: true, replaced, revision: revisionOf(after), warnings };
		} finally {
			try{importAuthLock?.release();}finally{modelsLock.release();}
		}
	} catch (error) {
		if (error instanceof Refused) return { ok: false, refused: error.refusal };
		throw error;
	}
}

/** Puts models.json back to `before` (no file where it was missing), when it still holds `written`: whether it was put back. */
function putBack(target: string, before: Buffer | undefined, written: Buffer | undefined): boolean {
	try {
		const now = bytesOf(target, LARGEST_MODELS_FILE, "unreadable");
		if (revisionOf(now) !== revisionOf(written)) return false;
		// Native deletion has no pinned-parent implementation yet. Report a
		// partial write instead of removing an entry by path.
		if (before === undefined && desktopStore) return false;
		if (before === undefined) unlinkSync(target);
		else replaceAtomically(target, before.toString("utf8"));
		return true;
	} catch {
		return false;
	}
}

/** Writes `provider`'s credential in auth.json, or takes it out (`undefined`), under pi's lock. */
async function storeCredential(agentDir: string, provider: string, credential: Record<string, unknown> | undefined, signal?: AbortSignal, heldLock?: PiLock): Promise<"ok" | "authUnreadable" | "locked" | "writeFailed"> {
	const file = authFileOf(agentDir);
	try {
		ensureAuthFile(file);
	} catch {
		return "writeFailed";
	}
	let lock: PiLock;
	try {
		lock = heldLock ?? await locked(file);
	} catch (error) {
		if (error instanceof Refused) return "locked";
		return "writeFailed";
	}
	try {
		let text: string;
		try {
			const bytes=bytesOf(lock.target, LARGEST_AUTH_FILE, "authUnreadable");
			text = authWith(bytes, provider, credential);
		} catch (error) {
			if (error instanceof Refused) return "authUnreadable";
			throw error;
		}
		try {
			signal?.throwIfAborted();
			// In place, as pi writes it: its mode applies when the file is made, and a mode or an ACL the user set stays.
			if (desktopStore) desktopStore.writePrivateFile(lock.target, text, true);
			else writeFileSync(lock.target, text, { encoding: "utf8", mode: 0o600 });
		} catch {
			return "writeFailed";
		}
		return "ok";
	} finally {
		if(heldLock===undefined)lock.release();
	}
}

/**
 * Persists ONLY a credential returned by Sepia's own builtin OAuth login. Unlike pasted keys,
 * these credentials belong to Sepia and may be refreshed by pi. Never accepts an overridden
 * builtin destination, and checks the models revision under the same lock as other writes.
 */
export async function saveOAuthCredential(agentDir: string, id: string, credential: unknown, expected: Revision, signal: AbortSignal): Promise<void> {
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) || !isRecord(credential) || credential.type !== "oauth" || !isStorableKey(credential.access) || typeof credential.refresh !== "string" || credential.refresh.length > LONGEST_KEY || !Number.isFinite(credential.expires) || JSON.stringify(credential).length > LARGEST_AUTH_FILE / 2) throw new Error("oauth.invalid");
	signal.throwIfAborted();
	mkdirSync(agentDir, { recursive: true, mode: 0o700 });
	const lock = await locked(modelsFileOf(agentDir));
	try {
		signal.throwIfAborted();
		const read = modelsFrom(bytesOf(lock.target, LARGEST_MODELS_FILE, "unreadable"));
		if (read.revision !== expected || Object.hasOwn(read.content.providers ?? {}, id)) throw new Error("oauth.changed");
		const stored = await storeCredential(agentDir, id, credential, signal);
		if (stored !== "ok") throw new Error("oauth.store");
	} finally { lock.release(); }
}

/**
 * Removes a provider's definition from models.json (only the span of that member changes), and
 * its stored key from auth.json where `credential` says so, the key first. `expected` is the revision read:
 * a file that changed since is not written (`conflict`); a provider models.json does not define
 * is `unknownProvider`.
 */
export async function removeProvider(agentDir: string, { id, expected, credential = false }: { id: string; expected: Revision; credential?: boolean }): Promise<Removed> {
	try {
		if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)) throw new Refused("badId");
		const modelsLock = await locked(modelsFileOf(agentDir));
		try {
			const before = bytesOf(modelsLock.target, LARGEST_MODELS_FILE, "unreadable");
			const read = modelsFrom(before);
			if (read.revision !== expected) throw new Refused("conflict");
			if (read.content.providers?.[id] === undefined || before === undefined) {
				if (!credential) throw new Refused("unknownProvider");
				const removed = await storeCredential(agentDir, id, undefined);
				if (removed !== "ok") throw new Refused(removed);
				return { ok: true, revision: read.revision };
			}
			if (read.comments) throw new Refused("comments");
			const text = withProvider(before.toString("utf8"), id, undefined);
			// The key first: a key that cannot be taken out leaves the definition as it was, never a key without its provider.
			if (credential) {
				const removed = await storeCredential(agentDir, id, undefined);
				if (removed !== "ok") throw new Refused(removed);
			}
			try {
				replaceAtomically(modelsLock.target, text);
			} catch {
				throw new Refused("writeFailed");
			}
			return { ok: true, revision: revisionOf(Buffer.from(text, "utf8")) };
		} finally {
			modelsLock.release();
		}
	} catch (error) {
		if (error instanceof Refused) return { ok: false, refused: error.refusal };
		throw error;
	}
}
