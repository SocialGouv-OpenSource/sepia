// The cards and the reasonings of the transcript are folded; one "Détails" button opens or
// closes them all at once. The page keeps no other level of detail, and remembers the choice for
// the time it is open only.
import { $, make, set } from "/dom.js";

/** What the button opens and closes: the folds of the transcript drawn now. */
const folds = new Set();
let opened = false;

/** A fold under `summary`, open as the button says, which the button opens and closes from now on. */
export function fold(summary) {
	const details = make("details", { open: opened });
	details.append(summary);
	folds.add(details);
	return details;
}

/** Opens every fold, or closes them, and says which on the button. */
export function toggleDetails() {
	opened = !opened;
	set($("details"), "aria-pressed", String(opened));
	for (const details of folds) set(details, "open", opened);
}

/** The transcript is drawn anew: the folds drawn before are gone. */
export function forgetFolds() { folds.clear(); }
