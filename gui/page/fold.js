// The cards, the reasonings and the turns of the transcript are folded; one "Détails" button
// opens or closes them all at once. The page keeps no other level of detail, and remembers the
// choice for the time it is open only. A turn opens as it starts, and folds to its digest once
// a later turn has ended (settle()), unless Détails holds every fold open.
import { $, make, set } from "/dom.js";

/** What the button opens and closes: the folds of the transcript drawn now. */
const folds = new Set();
let opened = false;
let preferred = false;

export function defaultDetails(value) {
	if (preferred === value) return;
	preferred = value;
	if (opened !== preferred) toggleDetails();
}

/** A fold under `summary`, open as the button says (or open whatever it says, for a turn), which the button opens and closes from now on. */
export function fold(summary, open = false, given = {}) {
	const details = make("details", { ...given, open: open || opened });
	details.append(summary);
	folds.add(details);
	return details;
}

/** A fold that is no longer the reader's current concern: it closes, unless Détails holds every fold open. */
export function settle(details) { if (!opened) set(details, "open", false); }

/** Opens every fold, or closes them, and says which on the button. */
export function toggleDetails() {
	opened = !opened;
	set($("details"), "aria-pressed", String(opened));
	for (const details of folds) set(details, "open", opened);
}

/** The transcript is drawn anew: the folds drawn before are gone. */
export function forgetFolds() { folds.clear(); }
