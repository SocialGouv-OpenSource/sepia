/**
 * The profiles of an agent directory, kept in `<agent directory>/sepia/profiles.json`: this
 * module is that file's only reader and writer, for the permission extension, the GUI's server
 * and the children it starts alike.
 *
 * A profile (Jo's words, plan « sepia-ux », second round) sets at least its provider, and may set
 * the model, the thinking level and the classifier's model of each new session that uses it; a
 * session may change each afterwards, and only « save to the profile » changes the profile. One
 * profile is the default: the first one made, then the one chosen; while there is a profile there
 * is a default, and when the default is removed the first profile left takes its place.
 *
 * The file (schema 1):
 *
 *   { "version": 1,
 *     "profiles": [ { "id": "pr_<22 base64url>", "name": "…", "provider": "…",
 *                     "model": "…" | null, "thinking": "off" | … | "max" | null,
 *                     "classifier": "<provider>/<model>" | null } ],
 *     "default": "pr_…" | null }
 *
 * An id is made of 16 random bytes when a profile is made and never changes: a name may be changed,
 * a provider re-pointed, and the id stays the profile's own. It is never given again: a new id is
 * drawn until it is no id of the file, and 128 random bits are not drawn twice.
 *
 * Every field is bounded (MAX_PROFILES, MAX_NAME, the shapes of a provider and of a model id) and
 * checked when the file is read: a profile with a wrong field is dropped and counted, an unknown
 * field is not kept, a default that names no profile left falls to the first. The file is read
 * with no link followed, as a regular file of PROFILES_BYTES at most, without waiting for a lease
 * (`readRegularBytes`). Reading changes nothing: what cannot be read (a link, a pipe, too large,
 * held by another program) is said and gives no profile; a file of a newer version is read as far
 * as this schema goes. Nothing is written before the first change, and a change is written by
 * `changeProfiles` alone: under the lock of pi's discipline (`profiles.json.lock`), the file is
 * read again and the change applied to what it holds then, so two writers never lose each other's
 * change; a file that is no JSON or not of this schema is set aside then, under
 * `profiles.json.illisible-<time>`, and the list starts again; one that cannot be read, or of a
 * newer version, is never written. A write is atomic: a draft made new (`wx`, 0600), written whole
 * and synced, renamed over the file. An agent's line or tool never writes it: the permission
 * extension denies it (`builtInDeny`).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parsedAsPi } from "../permissions/json-file.ts";
import { withPiLock } from "./pi-lock.ts";
import { readRegularBytes } from "./regular-file.ts";

/** The name of the file, in `<agent directory>/sepia`. */
export const PROFILES_FILE = "profiles.json";
/** The schema this module reads and writes. */
export const PROFILES_VERSION = 1;
/** The profiles the file holds at most. */
export const MAX_PROFILES = 64;
/** The characters of a profile's name at most. */
export const MAX_NAME = 80;
/** The characters of a model id at most. */
export const MAX_MODEL = 256;
/**
 * The bytes of the file at most: every profile at its widest (a name of MAX_NAME characters of
 * four bytes, a model and a classifier's model of MAX_MODEL such characters, a provider of 128
 * bytes, and the JSON around them) is under 3 KiB, so MAX_PROFILES of them under 200 KiB.
 */
export const PROFILES_BYTES = 512 * 1024;
/** The thinking levels pi 1.5.2 knows (`ThinkingLevel` of pi-agent-core). */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

/** A provider's identifier, as pi names a built-in one or models.json a custom one. */
export const PROVIDER_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const PROFILE_ID = /^pr_[A-Za-z0-9_-]{22}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export interface Profile {
	id: string;
	name: string;
	provider: string;
	model: string | null;
	thinking: ThinkingLevel | null;
	/** The classifier's model, `<provider>/<model id>`. */
	classifier: string | null;
}

export interface Profiles {
	profiles: Profile[];
	/** The default profile's id: null only when there is no profile. */
	defaultId: string | null;
}

/** What a read says beside the profiles: what could not be read, set aside or was dropped. */
export type ProfilesNotice =
	| { kind: "unreadable"; problem: "not a regular file" | "too large" | "unreadable" | "held" }
	| { kind: "notJson" }
	| { kind: "otherSchema" }
	| { kind: "newer"; version: number }
	| { kind: "dropped"; count: number };

export interface ProfilesRead extends Profiles {
	/** Whether a change may be written over the file as it stands: not when it cannot be read, nor when it is of a newer version. */
	writable: boolean;
	notices: ProfilesNotice[];
}

/** What a profile is given when it is made or changed: its name and provider, and the defaults it sets. */
export interface ProfileFields {
	name: string;
	provider: string;
	model?: string | null;
	thinking?: ThinkingLevel | null;
	classifier?: string | null;
}

/** Why a change was refused. */
export type ProfilesRefusal = "conflict" | "badFields" | "nameTaken" | "tooMany" | "unknownProfile" | "unreadable" | "newer" | "locked" | "writeFailed";

export type Changed = { ok: true; profiles: Profiles; id?: string } | { ok: false; refused: ProfilesRefusal };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/** Whether a name has the shape of one the file keeps: trimmed, 1 to MAX_NAME characters, no control character. */
export const isProfileName = (value: unknown): value is string => typeof value === "string" && value === value.trim() && value.length > 0 && [...value].length <= MAX_NAME && !CONTROL.test(value);
/** Whether a model id has the shape of one the file keeps: trimmed, 1 to MAX_MODEL characters, no control character. */
export const isModelId = (value: unknown): value is string => typeof value === "string" && value === value.trim() && value.length > 0 && value.length <= MAX_MODEL && !CONTROL.test(value);
/** Whether a reference is `<provider>/<model id>`, each of its shape. */
export const isModelReference = (value: unknown): value is string => {
	if (typeof value !== "string") return false;
	const slash = value.indexOf("/");
	return slash > 0 && PROVIDER_SHAPE.test(value.slice(0, slash)) && isModelId(value.slice(slash + 1));
};
const isLevel = (value: unknown): value is ThinkingLevel => (THINKING_LEVELS as readonly unknown[]).includes(value);

export function profilesFileOf(agentDir: string): string {
	return join(agentDir, "sepia", PROFILES_FILE);
}

/** A profile of the file, checked; undefined for one that is not of its shape. */
export function profileOf(value: unknown): Profile | undefined {
	if (!isRecord(value)) return undefined;
	const { id, name, provider, model, thinking, classifier } = value;
	if (typeof id !== "string" || !PROFILE_ID.test(id) || !isProfileName(name) || typeof provider !== "string" || !PROVIDER_SHAPE.test(provider)) return undefined;
	if (model !== null && model !== undefined && !isModelId(model)) return undefined;
	if (thinking !== null && thinking !== undefined && !isLevel(thinking)) return undefined;
	if (classifier !== null && classifier !== undefined && !isModelReference(classifier)) return undefined;
	return { id, name, provider, model: model ?? null, thinking: thinking ?? null, classifier: classifier ?? null };
}

/** What the file says, checked: undefined for a value that is not of this schema. */
function parsed(value: unknown): { profiles: Profiles; dropped: number; version: number } | undefined {
	if (!isRecord(value) || !Number.isSafeInteger(value.version) || (value.version as number) < 1 || !Array.isArray(value.profiles)) return undefined;
	if (value.default !== null && value.default !== undefined && typeof value.default !== "string") return undefined;
	const profiles: Profile[] = [];
	const ids = new Set<string>();
	const names = new Set<string>();
	let dropped = 0;
	for (const entry of value.profiles) {
		const profile = profileOf(entry);
		if (profile === undefined || profiles.length >= MAX_PROFILES || ids.has(profile.id) || names.has(profile.name)) {
			dropped++;
			continue;
		}
		ids.add(profile.id);
		names.add(profile.name);
		profiles.push(profile);
	}
	const named = typeof value.default === "string" && ids.has(value.default) ? value.default : undefined;
	return { profiles: { profiles, defaultId: named ?? profiles[0]?.id ?? null }, dropped, version: value.version as number };
}

type FileState = { read: ProfilesRead; set: "aside" | undefined };

/** The file as it stands, read once. */
function readState(file: string): FileState {
	const empty = { profiles: [], defaultId: null };
	const read = readRegularBytes(file, PROFILES_BYTES, { follow: false });
	if ("missing" in read) return { read: { ...empty, writable: true, notices: [] }, set: undefined };
	if (!("bytes" in read)) return { read: { ...empty, writable: false, notices: [{ kind: "unreadable", problem: read.problem }] }, set: undefined };
	let value: unknown;
	try {
		value = parsedAsPi(read.bytes.toString("utf8"));
	} catch {
		return { read: { ...empty, writable: true, notices: [{ kind: "notJson" }] }, set: "aside" };
	}
	const checked = parsed(value);
	if (checked === undefined) return { read: { ...empty, writable: true, notices: [{ kind: "otherSchema" }] }, set: "aside" };
	const notices: ProfilesNotice[] = [];
	if (checked.version > PROFILES_VERSION) notices.push({ kind: "newer", version: checked.version });
	if (checked.dropped > 0) notices.push({ kind: "dropped", count: checked.dropped });
	return { read: { ...checked.profiles, writable: checked.version <= PROFILES_VERSION, notices }, set: undefined };
}

/**
 * The profiles of an agent directory as the file holds them now. Nothing is written: a file that
 * is no JSON or not of this schema reads as no profile, and is set aside at the next change.
 */
export function readProfiles(agentDir: string): ProfilesRead {
	return readState(profilesFileOf(agentDir)).read;
}

/** The profile a session starts from when it names none: the default, or undefined when there is no profile. */
export function defaultProfile(profiles: Profiles): Profile | undefined {
	return profiles.profiles.find((profile) => profile.id === profiles.defaultId);
}

/** A new id: 16 random bytes, drawn again while the file holds it. */
function newId(taken: readonly Profile[]): string {
	for (;;) {
		const id = `pr_${randomBytes(16).toString("base64url")}`;
		if (!taken.some((profile) => profile.id === id)) return id;
	}
}

/** Fields checked: a profile's own, with what is not said set to null; undefined for fields not of their shape. */
function fieldsOf(fields: ProfileFields): Omit<Profile, "id"> | undefined {
	if (!isRecord(fields)) return undefined;
	const { name, provider, model = null, thinking = null, classifier = null } = fields;
	if (!isProfileName(name) || typeof provider !== "string" || !PROVIDER_SHAPE.test(provider)) return undefined;
	if (model !== null && !isModelId(model)) return undefined;
	if (thinking !== null && !isLevel(thinking)) return undefined;
	if (classifier !== null && !isModelReference(classifier)) return undefined;
	return { name, provider, model, thinking, classifier };
}

/** A change to apply to the profiles as the file holds them when the change is written. */
export type ProfilesChange = (profiles: Profiles) => { profiles: Profiles; id?: string } | ProfilesRefusal;

/**
 * Applies `change` to the profiles as the file holds them, under the file's lock, and writes the
 * result atomically. A file that is no JSON or not of this schema is set aside first (its name
 * gets `.illisible-<time>`) and the change applies to no profile; a file that cannot be read, or
 * of a newer version, is not written (`unreadable`, `newer`).
 */
export async function changeProfiles(agentDir: string, change: ProfilesChange, { now = Date.now }: { now?: () => number } = {}): Promise<Changed> {
	const file = profilesFileOf(agentDir);
	try {
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	} catch {
		return { ok: false, refused: "writeFailed" };
	}
	try {
		return await withPiLock(file, async (): Promise<Changed> => {
			// The file by its name, no link followed: a link in its place is never read nor written.
			const target = file;
			const { read, set } = readState(target);
			if (!read.writable) return { ok: false, refused: read.notices.some((notice) => notice.kind === "newer") ? "newer" : "unreadable" };
			const result = change({ profiles: read.profiles.map((profile) => ({ ...profile })), defaultId: read.defaultId });
			if (typeof result === "string") return { ok: false, refused: result };
			const next = result.profiles;
			if (set === "aside") {
				try {
					renameSync(target, `${target}.illisible-${new Date(now()).toISOString().replace(/[:.]/g, "-")}`);
				} catch {
					return { ok: false, refused: "writeFailed" };
				}
			}
			const text = `${JSON.stringify({ version: PROFILES_VERSION, profiles: next.profiles, default: next.defaultId }, null, 2)}\n`;
			if (Buffer.byteLength(text) > PROFILES_BYTES) return { ok: false, refused: "tooMany" };
			try {
				const { revokeProfileGrants } = await import("./agent-grants.ts");
				await revokeProfileGrants(agentDir, read.profiles, next.profiles);
			} catch { return { ok: false, refused: "writeFailed" }; }
			const draft = `${target}.${process.pid}.${randomUUID()}.tmp`;
			try {
				writeFileSync(draft, text, { flag: "wx", mode: 0o600, flush: true });
				renameSync(draft, target);
			} catch {
				try {
					unlinkSync(draft);
				} catch (error) {
					if (code(error) !== "ENOENT") return { ok: false, refused: "writeFailed" };
				}
				return { ok: false, refused: "writeFailed" };
			}
			return result.id === undefined ? { ok: true, profiles: next } : { ok: true, profiles: next, id: result.id };
		});
	} catch (error) {
		if ((error as { code?: unknown }).code === "ELOCKED") return { ok: false, refused: "locked" };
		throw error;
	}
}

/** Makes a profile; the first one made is the default. The result carries its id. */
export function addProfile(agentDir: string, fields: ProfileFields): Promise<Changed> {
	return changeProfiles(agentDir, (current) => {
		const checked = fieldsOf(fields);
		if (checked === undefined) return "badFields";
		if (current.profiles.length >= MAX_PROFILES) return "tooMany";
		if (current.profiles.some((profile) => profile.name === checked.name)) return "nameTaken";
		const id = newId(current.profiles);
		const profiles = [...current.profiles, { id, ...checked }];
		return { profiles: { profiles, defaultId: current.defaultId ?? id }, id };
	});
}

/** Replaces what a profile sets (« save to the profile », a rename, a provider re-pointed); its id stays. */
export function updateProfile(agentDir: string, id: string, fields: ProfileFields, expected?: Profile): Promise<Changed> {
	return changeProfiles(agentDir, (current) => {
		const checked = fieldsOf(fields);
		if (checked === undefined) return "badFields";
		if (expected !== undefined && !sameProfile(current.profiles.find((profile) => profile.id === id), expected)) return "conflict";
		if (!current.profiles.some((profile) => profile.id === id)) return "unknownProfile";
		if (current.profiles.some((profile) => profile.id !== id && profile.name === checked.name)) return "nameTaken";
		return { profiles: { profiles: current.profiles.map((profile) => (profile.id === id ? { id, ...checked } : profile)), defaultId: current.defaultId }, id };
	});
}

/** Removes a profile; when it was the default, the first profile left becomes it. */
export function removeProfile(agentDir: string, id: string): Promise<Changed> {
	return changeProfiles(agentDir, (current) => {
		if (!current.profiles.some((profile) => profile.id === id)) return "unknownProfile";
		const profiles = current.profiles.filter((profile) => profile.id !== id);
		return { profiles: { profiles, defaultId: current.defaultId === id ? (profiles[0]?.id ?? null) : current.defaultId } };
	});
}

/** Makes a profile the default. */
export function setDefaultProfile(agentDir: string, id: string): Promise<Changed> {
	return changeProfiles(agentDir, (current) => {
		if (!current.profiles.some((profile) => profile.id === id)) return "unknownProfile";
		return { profiles: { profiles: current.profiles, defaultId: id }, id };
	});
}

/** Compare the exact snapshot an editor started from, under the write lock. */
export function sameProfile(left: Profile | undefined, right: Profile): boolean {
	return left !== undefined && (["id", "name", "provider", "model", "thinking", "classifier"] as const).every((key) => left[key] === right[key]);
}
