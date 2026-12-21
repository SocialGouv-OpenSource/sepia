// A profile choice belongs to the exact composer draft, including a draft kept aside. This
// module has no imports: the settings' immediate language callback can read it without a cycle.
let activeDraft;

export function activateDraft(draft) { activeDraft = draft; }
export function isNewDraft() { return activeDraft?.home.kind === "new"; }
export function canChooseDraft() { return isNewDraft() && activeDraft.send === undefined; }

/** Snapshot exactly what the first send should add to /api/new. */
export function newProfileChoice(draft = activeDraft) {
	if (draft?.home.kind !== "new") return {};
	const choice = draft.profileId === undefined ? {} : { profileId: draft.profileId };
	if (draft.override) choice.override = { ...draft.override };
	return choice;
}
export function chooseDraftProfile(id) {
	if (!canChooseDraft()) return false;
	activeDraft.profileId = id;
	delete activeDraft.override;
	return true;
}
export function chooseDraftOverride(field, value) {
	if (!canChooseDraft()) return false;
	const override = activeDraft.override ?? {};
	if (value === undefined) delete override[field];
	else override[field] = value;
	activeDraft.override = Object.keys(override).length ? override : undefined;
	return true;
}
