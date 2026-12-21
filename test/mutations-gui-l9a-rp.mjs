/** Guards of the fixes of the page after round 1 of the review of wave L9-A (lot R-page: gui/page/composer.js, panel.js, folders.js, listing.js, keys.js, api.js, style.css), each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
const ONE_THREAD = "makes one thread of a draft however often it is sent while its thread is made, and sends a thread's text once while pi has not taken it";
const ONE_SEND = "sends a thread's text once while pi has not taken it, whichever way it is sent";
const GIVEN = "starts a draft in the folder it was given, which the page may know nothing of yet, never in another";
const MODEL_DRAFT = "starts a draft in the folder given, else the starting folder while it is no group, else the one used last, else « Sans dossier »";
const SKIPPED = "says a folder with no session, a folder past the reading budget, and what the server did not read";
const FOUND = "opens with Entrée in the search the first row of the answer to the text typed, never one of the listing drawn before it";
const GONE = "lets a deletion's confirmation go once its saved row is no longer drawn, and measures again a deletion asked again";
const RENAME = "keeps a folder's name being written across the drawings of the panel, the focus where the user put it";
const OPTION = "leaves to the page a character Alt or Option makes with N or O, and takes Alt+N and Alt+O where the key makes none";
const HOME = "asks before the home folder wherever it comes from — a proposal, the old folders found, the starting folder — and sends it confirmed on « Oui »";
const ASKED_GOES = "lets the question about the home folder go with the proposal it was asked about";
const BROWSER_DRAFT = "opens a draft with Alt+N, checks a typed path (refused, then taken), asks before the home folder, starts the session at its first send in its folder's group, and adds a folder a program proposes on a click alone";
const DELETE = "deletes a session « Sans dossier » only, once its confirmation said what goes, and says the server's refusal";
const KEPT = "says, when a session's private folder stays because a thread or another session works in it, that the session alone goes";
const AUDIT = "draws the panel — « À traiter », a folded group, the filter line, a search hit, the folder's popover, the proposals, the old folders found, a deletion's confirmation — at AA in Clair and in Sombre, at 1440, at 900 as a rail and as a sheet, and at 420 open, nothing wider than its column";
const panelTests = ["test/gui-panel.test.ts"];
const modelTests = ["test/gui-panel-model.test.ts"];
const browser = ["test/e2e/gui-browser.e2e.ts"];
const COMPOSER = "gui/page/composer.js";
const PANEL = "gui/page/panel.js";
const FOLDER = "gui/page/folders.js";
const LISTING = "gui/page/listing.js";
const KEYSJS = "gui/page/keys.js";
const API = "gui/page/api.js";
const CSS = "gui/page/style.css";

export const mutations = [
	// A send waits for the one before it to the same thread (F1).
	{ name: "L9-A R-page a send goes while the one before it waits", file: COMPOSER, find: "\tif (draft.send !== undefined) throw new Error(draft.send.stage === \"making\" ? STARTING : SENDING);\n", replace: "", expect: ONE_THREAD, tests: panelTests },
	{ name: "L9-A R-page a send goes while the one before it waits, in a browser", file: COMPOSER, find: "\tif (draft.send !== undefined) throw new Error(draft.send.stage === \"making\" ? STARTING : SENDING);\n", replace: "", expect: BROWSER_DRAFT, tests: browser },
	{ name: "L9-A R-page a draft's first send does not hold the draft", file: COMPOSER, find: "\tdraft.send = sending;\n", replace: "", expect: ONE_THREAD, tests: panelTests },
	{ name: "L9-A R-page a thread's send does not hold it", file: COMPOSER, find: "\tdraft.send = sending;\n", replace: "", expect: ONE_SEND, tests: panelTests },
	{ name: "L9-A R-page a draft being made says nothing", file: COMPOSER, find: "if (send.stage === \"making\") return send.late ? t(\"composer.startLate\", { seconds: secondsOf(send) }) : STARTING;", replace: "if (send.stage === \"making\") return send.late ? t(\"composer.startLate\", { seconds: secondsOf(send) }) : \"\";", expect: ONE_THREAD, tests: panelTests },
	// A draft starts in the folder it was given (F2).
	{ name: "L9-A R-page a folder the page does not know becomes another", file: LISTING, find: "\tif (typeof folder === \"string\" && folder !== \"\") return { choice: { folder }, get label() { return UNKNOWN_FOLDER; }, where: null, get works() { return UNKNOWN_DRAFT; } };\n", replace: "", expect: MODEL_DRAFT, tests: modelTests },
	{ name: "L9-A R-page the « + » of an unknown folder drafts elsewhere", file: LISTING, find: "\tif (typeof folder === \"string\" && folder !== \"\") return { choice: { folder }, get label() { return UNKNOWN_FOLDER; }, where: null, get works() { return UNKNOWN_DRAFT; } };\n", replace: "", expect: GIVEN, tests: panelTests },
	{ name: "L9-A R-page a typed path known to the server is looked up in the page", file: FOLDER, find: "\tconst where = whereOf(checked.path, foldersNow()?.home);\n", replace: "\tif (typeof checked.known === \"string\") return draftOf(foldersNow(), checked.known);\n\tconst where = whereOf(checked.path, foldersNow()?.home);\n", expect: GIVEN, tests: panelTests },
	{ name: "L9-A R-page the note of a skipped group names « Actualiser »", file: "gui/page/fr.js", find: "La liste se relit d’elle-même : à la fin d’un fil, au changement d’un dossier, à une recherche.\",", replace: "« Actualiser » le relit.\",", expect: SKIPPED, tests: modelTests },
	// Entrée in the search opens a row of the answer to the text typed (F3).
	{ name: "L9-A R-page Entrée opens a row of the listing drawn", file: PANEL, find: "\tif (waiting || listedFor !== query || listing === null) await refreshSessions();\n", replace: "", expect: FOUND, tests: panelTests },
	{ name: "L9-A R-page Entrée opens a row of an answer to a text no longer typed", file: PANEL, find: "\tif ($(\"search\").value.trim() !== query || listedFor !== query) return undefined;\n", replace: "", expect: FOUND, tests: panelTests },
	// A deletion's confirmation goes with its row (F4).
	{ name: "L9-A R-page a deletion's confirmation outlives its row", file: PANEL, find: "\tif (deleting !== null && !deletionDrawn) deleting = null;\n", replace: "", expect: GONE, tests: panelTests },
	// The name being written stays across drawings, the focus the user's (F5).
	{ name: "L9-A R-page the typed name of a folder is not kept for the next drawing", file: PANEL, find: "\tfield.oninput = () => { renameText = field.value; };\n", replace: "", expect: RENAME, tests: panelTests },
	{ name: "L9-A R-page a drawing takes the focus from the field of the name", file: PANEL, find: "\tif (renameInput !== null && (renameStarts || caret !== null)) {", replace: "\tif (renameInput !== null && renameStarts) {", expect: RENAME, tests: panelTests },
	{ name: "L9-A R-page a drawing gives the field of the name the focus wherever it is", file: PANEL, find: "\tif (renameInput !== null && (renameStarts || caret !== null)) {", replace: "\tif (renameInput !== null) {", expect: RENAME, tests: panelTests },
	{ name: "L9-A R-page a drawing loses the caret of the field of the name", file: PANEL, find: "\t\tif (caret !== null) renameInput.setSelectionRange(caret[0], caret[1]);\n", replace: "", expect: RENAME, tests: panelTests },
	{ name: "L9-A R-page the renaming takes the focus at every drawing", file: PANEL, find: "\trenameStarts = false;\n}", replace: "}", expect: RENAME, tests: panelTests },
	// Alt+N and Alt+O leave a character the key makes (F7).
	{ name: "L9-A R-page Alt+N and Alt+O take any key at their place", file: KEYSJS, find: "key === letter || (event.code === code && namesNoCharacter(event.key))", replace: "key === letter || event.code === code", expect: OPTION, tests: panelTests },
	{ name: "L9-A R-page a dead key at N is Alt+N", file: KEYSJS, find: " && value !== \"Dead\";", replace: ";", expect: OPTION, tests: panelTests },
	// The home folder is asked about wherever it comes from (known).
	{ name: "L9-A R-page a refusal does not carry its status", file: API, find: "\trefusal.status = response.status;\n", replace: "", expect: HOME, tests: panelTests },
	{ name: "L9-A R-page the server's question is an error", file: PANEL, find: "\t\tif (cause?.status !== 428) throw cause;\n", replace: "\t\tthrow cause;\n", expect: HOME, tests: panelTests },
	{ name: "L9-A R-page a proposal is not asked about", file: PANEL, find: "\treturn askedFirst(`p:${id}`, sent, () => answerProposal(id, true, true));", replace: "\treturn sent();", expect: HOME, tests: panelTests },
	{ name: "L9-A R-page the old folders are not asked about", file: PANEL, find: "\treturn askedFirst(\"migration\", sent, () => answerMigration({ ...what, confirmed: true }));", replace: "\treturn sent();", expect: HOME, tests: panelTests },
	{ name: "L9-A R-page the starting folder is not asked about", file: COMPOSER, find: "\t\tif (cause?.status === 428 && typeof chosen.choice.path === \"string\" && draft === onScreen) askConfirmation(chosen, cause.said ?? cause.message);\n", replace: "", expect: HOME, tests: panelTests },
	{ name: "L9-A R-page a question outlives the proposal it was asked about", file: PANEL, find: "\tif (asked428 !== null && !askedDrawn) asked428 = null;\n", replace: "", expect: ASKED_GOES, tests: panelTests },
	// A deletion that keeps the private folder says so, before and after (lot R-server's `kept`).
	{ name: "L9-A R-page a deletion that keeps the folder asks with the counts", file: PANEL, find: "(measured?.kept === true ? DELETE_KEPT : t(", replace: "(false ? DELETE_KEPT : t(", expect: KEPT, tests: panelTests },
	{ name: "L9-A R-page a deletion that kept the folder says it went", file: PANEL, find: "(deleted?.kept === true ? t(\"panel.deletedKept\")", replace: "(false ? t(\"panel.deletedKept\")", expect: KEPT, tests: panelTests },
	{ name: "L9-A R-page a deletion says nothing once done", file: PANEL, find: "\t\tdeletedSaid = () => DELETED_SAID(deleted);\n", replace: "", expect: DELETE, tests: panelTests },
	// A long folder name is cut, and the composer and the popover keep their width (F6).
	{ name: "L9-A R-page the composer's column grows with a long folder name", file: CSS, find: ".composer { border: 1px solid var(--edge); border-radius: 12px; background: var(--bg-card); padding: 8px 12px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; }", replace: ".composer { border: 1px solid var(--edge); border-radius: 12px; background: var(--bg-card); padding: 8px 12px; display: grid; gap: 7px; }", expect: AUDIT, tests: browser },
	{ name: "L9-A R-page the popover's list grows with a long folder name", file: CSS, find: ".fp-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1px; }", replace: ".fp-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 1px; }", expect: AUDIT, tests: browser },
	{ name: "L9-A R-page a long folder name is not cut in the popover", file: CSS, find: ".fp-row .fp-name { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }", replace: ".fp-row .fp-name { font-weight: 600; }", expect: AUDIT, tests: browser },
	{ name: "L9-A R-page a long folder name is not cut in its control", file: CSS, find: ".fbtn .fv { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }", replace: ".fbtn .fv { font-weight: 600; }", expect: AUDIT, tests: browser },
];
