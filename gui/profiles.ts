/** Profile CRUD without credentials. Expected snapshots prevent an older editor overwriting a newer one. */
import { addProfile, changeProfiles, isProfileName, profileOf, readProfiles, sameProfile, updateProfile, type Changed, type ProfilesRefusal, type ProfileFields } from "../extensions/shared/profiles.ts";
import { GuiError, object } from "./protocol.ts";
import { selectionOf, type Selection } from "../extensions/shared/session-profile.ts";

function fields(data: Record<string, unknown>, required: string[], optional: string[] = []): void {
	if (!required.every((key) => Object.hasOwn(data, key)) || Object.keys(data).some((key) => !required.includes(key) && !optional.includes(key))) throw new GuiError(400, "profiles.invalid");
}
const REFUSALS = { conflict: "profiles.conflict", badFields: "profiles.invalid", nameTaken: "profiles.nameTaken", tooMany: "profiles.tooMany", unknownProfile: "profiles.unavailable", unreadable: "profiles.notWritable", newer: "profiles.notWritable", locked: "profiles.notWritable", writeFailed: "profiles.notWritable" } as const satisfies Record<ProfilesRefusal, string>;
function changed(result: Changed): Changed {
	if (!result.ok) throw new GuiError(result.refused === "conflict" ? 409 : 400, REFUSALS[result.refused]);
	return result;
}
export class Profiles {
	private agent: string;
	constructor(agent: string) { this.agent = agent; }
	list() { return readProfiles(this.agent); }
	async save(data: Record<string, unknown>) {
		fields(data, ["fields"], ["expected"]);
		if (!object(data.fields) || Object.keys(data.fields).some((key) => !["name", "provider", "model", "thinking", "classifier"].includes(key)) || !isProfileName(data.fields.name)) throw new GuiError(400, "profiles.invalid");
		const entry = data.fields as unknown as ProfileFields;
		if (data.expected === undefined) return changed(await addProfile(this.agent, entry));
		const expected = profileOf(data.expected);
		if (!expected) throw new GuiError(400, "profiles.invalid");
		return changed(await updateProfile(this.agent, expected.id, entry, expected));
	}
	async remove(data: Record<string, unknown>) {
		fields(data, ["expected"]);
		const expected = profileOf(data.expected);
		if (!expected) throw new GuiError(400, "profiles.invalid");
		return changed(await changeProfiles(this.agent, (current) => {
			if (!sameProfile(current.profiles.find((profile) => profile.id === expected.id), expected)) return "conflict";
			const profiles = current.profiles.filter((profile) => profile.id !== expected.id);
			return { profiles: { profiles, defaultId: current.defaultId === expected.id ? profiles[0]?.id ?? null : current.defaultId } };
		}));
	}
	async setDefault(data: Record<string, unknown>) {
		fields(data, ["id", "expectedDefault"]);
		if (typeof data.id !== "string" || !(data.expectedDefault === null || typeof data.expectedDefault === "string")) throw new GuiError(400, "profiles.invalid");
		return changed(await changeProfiles(this.agent, (current) => {
			if (current.defaultId !== data.expectedDefault) return "conflict";
			if (!current.profiles.some((profile) => profile.id === data.id)) return "unknownProfile";
			return { profiles: { profiles: current.profiles, defaultId: data.id as string } };
		}));
	}
	/** Resolve the id before any async application: removal afterwards cannot change this snapshot. */
	selection(id: unknown): Selection {
		const listed = this.list();
		if (!listed.writable && listed.notices.some((notice) => notice.kind === "unreadable")) throw new GuiError(409, "profiles.unavailable");
		const profile = listed.profiles.find((item) => item.id === (id === null ? listed.defaultId : id));
		if (!profile && id !== null) throw new GuiError(404, "profiles.unavailable");
		return { profile: profile ?? null, overrides: {} };
	}
	/** Omission follows the saved default. An explicit null starts without a profile. */
	draft(id: unknown, override: unknown): Selection {
		if (id !== undefined && id !== null && typeof id !== "string") throw new GuiError(400, "profiles.invalid");
		const base = id === null ? { profile: null, overrides: {} } : this.selection(id ?? null);
		return override === undefined ? base : this.override(override, base);
	}
	/** A quick change merges at execution time with the last acknowledged effective or pending choice. */
	override(data: unknown, selection: Selection): Selection {
		const checked = selectionOf({ profile: selection.profile, overrides: data });
		if (!checked) throw new GuiError(400, "profiles.invalid");
		return { profile: selection.profile, overrides: { ...selection.overrides, ...checked.overrides } };
	}
}
