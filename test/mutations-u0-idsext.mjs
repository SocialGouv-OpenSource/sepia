/** Guards of lot U0-idsext (identities before translations, extensions side), each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
const BY_PLACE = "read a choice back by its place, whatever its label reads: labels that read the same are each their own answer";
const QUESTION = "of a permission question allows, refuses or asks why by its place";
const PLAN = "of a plan approves it in the mode of its place, or keeps planning from the last";
const MODE = "of the mode sets the mode of its place";
const ASK_USER = "of ask_user gives the model's option of its place, or asks for a free answer from the last";
const PROVIDER = "of /provider add writes the protocol and the source of the key of its place";
const MODE_SHOWN = "goes to the GUI's page by its name, and to pi's terminal and any other program by its label";
const MARK = "is bound to the one question whose title ends with the mark of its identifier, after a blank line";
const READ_BACK = "is the line published, rebuilt field by field, and nothing else";
const ROW_MODE = "shows a status and a widget without their colours, and every other control as text: the mode in the row, the task list in its panel, the others among the statuses";
const SNAPSHOT_MODE = "draws the statuses and widgets of a snapshot from the thread's state, without their colours, whatever records it keeps";
const DIALOGS = ["test/dialogs-and-state.test.ts"];
const PAGE = ["test/gui-page.test.ts"];

export const mutations = [
	{ name: "a choice is read back by the text of its label", file: "extensions/shared/dialogs.ts", find: "\t\t\tconst index = label === undefined ? -1 : labels.indexOf(label);\n", replace: "\t\t\tconst index = label === undefined ? -1 : spelled.indexOf(label.replace(/ \\(\\d+\\)$/, \"\"));\n", expect: BY_PLACE, tests: DIALOGS },
	{ name: "a permission question acts on the first choice that reads as the one taken", file: "extensions/permissions/index.ts", find: "const action = place === undefined ? undefined : options[place].action;", replace: "const action = place === undefined ? undefined : options.find((option) => option.label === options[place].label)?.action;", expect: QUESTION, tests: DIALOGS },
	{ name: "a plan is approved in the first mode whose label reads as the one taken", file: "extensions/permissions/index.ts", find: "const chosen = place === undefined || place >= approvals.length ? undefined : approvals[place];", replace: "const chosen = place === undefined ? undefined : approvals.find((next) => labels.approvals[next] === [...approvals.map((other) => labels.approvals[other]), labels.keepPlanning][place]);", expect: PLAN, tests: DIALOGS },
	{ name: "the mode chosen is the first whose label reads as the one taken", file: "extensions/permissions/index.ts", find: "return place === undefined ? undefined : MODES[place];", replace: "return place === undefined ? undefined : MODES.find((name) => MODE_CHOICES[name] === MODE_CHOICES[MODES[place]]);", expect: MODE, tests: DIALOGS },
	{ name: "ask_user answers with the first option that reads as the one taken", file: "extensions/ask-user.ts", find: "return place < options.length ? options[place].label : ui.input(title);", replace: "return labels.indexOf([...labels, other][place]) >= 0 ? options[labels.indexOf([...labels, other][place])].label : ui.input(title);", expect: ASK_USER, tests: DIALOGS },
	{ name: "/provider add writes the first protocol whose label reads as the one taken", file: "extensions/providers.ts", find: "const api = APIS[apiPlace];", replace: "const api = APIS.find((name) => PROVIDER_LABELS.apis[name] === PROVIDER_LABELS.apis[APIS[apiPlace]])!;", expect: PROVIDER, tests: DIALOGS },
	{ name: "/provider add takes the first source of a key whose label reads as the one taken", file: "extensions/providers.ts", find: "const keyChoice = KEY_SOURCES[keyPlace];", replace: "const keyChoice = KEY_SOURCES.find((source) => PROVIDER_LABELS.keys[source] === PROVIDER_LABELS.keys[KEY_SOURCES[keyPlace]])!;", expect: PROVIDER, tests: DIALOGS },
	{ name: "the mode goes to the GUI's page by its label", file: "extensions/permissions/index.ts", find: "\t\tif (isGuiPage(ctx.mode)) {\n\t\t\tctx.ui.setStatus(MODE_ID_KEY, mode);", replace: "\t\tif (false) {\n\t\t\tctx.ui.setStatus(MODE_ID_KEY, mode);", expect: MODE_SHOWN, tests: DIALOGS },
	{ name: "the mode's name carries its label", file: "extensions/permissions/index.ts", find: "\t\t\tctx.ui.setStatus(MODE_ID_KEY, mode);", replace: "\t\t\tctx.ui.setStatus(MODE_ID_KEY, MODE_LABELS[mode]);", expect: MODE_SHOWN, tests: DIALOGS },
	{ name: "pi's terminal is shown the mode by its name under the mark of the GUI's server", file: "extensions/shared/env.ts", find: "\treturn mode === \"rpc\" && isGuiHost();", replace: "\treturn isGuiHost();", expect: MODE_SHOWN, tests: DIALOGS },
	{ name: "a mark of any identifier binds a question", file: "extensions/shared/change.ts", find: "return CHANGE_ID.test(id) ? { id, title: title.slice(0, blank) } : undefined;", replace: "return { id, title: title.slice(0, blank) };", expect: MARK, tests: DIALOGS },
	{ name: "a last line of any brackets is a mark", file: "extensions/shared/change.ts", find: "\tif (!last.startsWith(`[${MARK}`) || !last.endsWith(\"]\")) return undefined;\n", replace: "", expect: MARK, tests: DIALOGS },
	{ name: "a mark without a blank line before it binds a question", file: "extensions/shared/change.ts", find: "\tconst blank = title.lastIndexOf(\"\\n\\n\");\n\tif (blank === -1) return undefined;\n\tconst last = title.slice(blank + 2);", replace: "\tconst blank = Math.max(title.lastIndexOf(\"\\n\"), 0);\n\tconst last = title.slice(blank).trim();", expect: MARK, tests: DIALOGS },
	{ name: "a change of any identifier is read back", file: "extensions/shared/change.ts", find: " || !CHANGE_ID.test(given.id) ||", replace: " ||", expect: READ_BACK, tests: DIALOGS },
	{ name: "the page says a mode it does not know by the name it is given", file: "gui/page/settings.js", find: "Object.hasOwn(MODE_NAMES, name) ? MODE_NAMES[name] : t(\"settings.unknown\")", replace: "Object.hasOwn(MODE_NAMES, name) ? MODE_NAMES[name] : name || t(\"settings.unknown\")", expect: SNAPSHOT_MODE, tests: PAGE },
	{ name: "the page takes a name a mode table inherits for a mode", file: "gui/page/settings.js", find: "Object.hasOwn(MODE_NAMES, name) ? MODE_NAMES[name] : t(\"settings.unknown\")", replace: "name in MODE_NAMES ? String(MODE_NAMES[name]) : t(\"settings.unknown\")", expect: SNAPSHOT_MODE, tests: PAGE },
	{ name: "the page reads the mode from the label pi's terminal shows", file: "gui/page/transcript.js", find: "const MODE = \"setStatus:sepia-mode-id\";", replace: "const MODE = \"setStatus:sepia-mode\";", expect: ROW_MODE, tests: PAGE },
];
