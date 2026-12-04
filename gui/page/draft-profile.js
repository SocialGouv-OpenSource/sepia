// A profile choice belongs to the exact composer draft, including a draft kept aside. This
// module has no imports: the settings' immediate language callback can read it without a cycle.
let activeDraft;

export function activateDraft(draft) { activeDraft = draft; }
export function newProfileChoice(draft = activeDraft) {
	return draft?.home.kind === "new" && draft.profileId !== undefined ? { profileId: draft.profileId } : {};
}
export function chooseDraftProfile(id) {
	if (activeDraft?.home.kind !== "new") return false;
	activeDraft.profileId = id;
	return true;
}
