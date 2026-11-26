/** Guards of the fixes of the bounded round of the review of L9-A (a deletion held to what its confirmation said, a session being deleted said so, a second name said before a mode, the launcher's folder under XDG_RUNTIME_DIR refused): each paired with the test that observes its removal. Its deletions remove private folders: the lead runs this file in the bwrap confinement on a copy of the tree, never with the user's rights. */
const go = { runner: "go" };
const sessions = ["test/gui-sessions.test.ts"];
const panel = ["test/gui-panel.test.ts"];
const SAID = "deletes nothing its confirmation did not say: a private folder measured as kept by another session goes only once measured again, after that session went";
const PAGE_SAID = "deletes nothing its confirmation did not say: a private folder said kept that would go is refused, measured again, and the new confirmation drawn under the refusal";
const BEING = "says of a session it deletes that it is being deleted, to an open, a measure and a deletion asked meanwhile";
export const mutations = [
	{ name: "L9-A R2 a deletion takes a folder its confirmation said kept", file: "gui/folders.ts", find: "\t\tif (drawn !== undefined && kept !== drawn) throw new GuiError(409, ERRORS.deletionChanged);\n", replace: "", expect: SAID, tests: sessions },
	{ name: "L9-A R2 the server does not hold a deletion to what its confirmation said", file: "gui/server.ts", find: "drawn: data.kept as boolean", replace: "drawn: undefined", expect: SAID, tests: sessions },
	{ name: "L9-A R2 the page does not say what its confirmation drew", file: "gui/page/panel.js", find: "{ handle: asking.handle, kept: asking.measured.kept === true }", replace: "{ handle: asking.handle, kept: false }", expect: PAGE_SAID, tests: panel },
	{ name: "L9-A R2 a refused deletion keeps its old measure", file: "gui/page/panel.js", find: "\t\tawait measureDeletion(asking.key, asking.handle);\n", replace: "", expect: PAGE_SAID, tests: panel },
	{ name: "L9-A R2 a session being deleted is measured or deleted again", file: "gui/server.ts", find: "\t\t\t\tif (deleting.has(file)) throw new GuiError(409, BEING_DELETED);\n", replace: "", expect: BEING, tests: sessions },
	{ name: "L9-A R2 a session being deleted is opened", file: "gui/server.ts", find: "\t\t\t\t\t\tif (deleting.has(join(found.sessions.folder, found.name.toString(\"utf8\")))) throw new GuiError(409, BEING_DELETED);\n", replace: "", expect: BEING, tests: sessions },
	{ name: "L9-A R2 a deletion is not known to be under way", file: "gui/server.ts", find: "\t\t\t\tdeleting.add(file);\n", replace: "", expect: BEING, tests: sessions },
	{ name: "L9-A R2 a mode is said before a second name", file: "carrier/instance/files.go", find: "\t// A second name is said before a mode: `chmod` on this name would change the other name's file.\n", replace: "\tcase info.Mode().Perm()&0o077 != 0:\n\t\trefused = &NotOwn{What: fmt.Sprintf(\"%s est accessible au-delà de son propriétaire (mode %04o)\", path, info.Mode().Perm()), Remedy: fmt.Sprintf(\". `chmod 600 %s` lui rend ses droits privés\", path)}\n", expect: "TestNoFileOfTwoNamesIsWritten", ...go },
	{ name: "L9-A R2 the launcher's folder under XDG_RUNTIME_DIR serves a session", file: "gui/folders.ts", find: ", ...(runtime === undefined ? [] : [runtime, realBeside(runtime)])", replace: "", expect: "is refused when it is one of sepia's own folders: the agent directory and below, the data root and below, and every folder that holds one of them but the home folder", tests: ["test/gui-folders.test.ts"] },
];
