/** Guards of the panel drawn in the page (wave L9-A, lot P2: gui/page/panel.js, folders.js, keys.js and the changes of threads.js, composer.js, controls.js, attention.js, style.css), each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
const TRIAGE = "draws « À traiter » across folders in its own list and tab stop — questions, then stopped, then ended, each the longest waiting first, each naming its folder — and counts what runs, « voir » filtering it";
const FOLDERS = "draws the folders in their order, pinned ones first and « Sans dossier » last, « Épinglées » apart, a folded group's summary, a path where it helps, and what a group did not read";
const MENU = "asks the server to rename, pin, fold and forget a folder from its « … », draws what it answers, and says its refusal";
const TREE = "keeps one tab stop over the tree: ↓ ↑ Home End move it, → and ← unfold and fold a head, ← on a row goes to its head";
const KEYS = "hears its keys first: Alt+N a draft, Ctrl+K the search, Alt+Maj+↓ and ↑ round « À traiter », F2 and Maj+F10 only on an item of the tree, Échap closing without interrupting";
const DRAFT = "opens a draft in the folder of the session on screen, makes nothing before its first send, then starts its thread there and sends the prompt";
const POPOVER = "chooses the draft's folder in the popover: a typed path checked by the server, its refusal said, the home folder once confirmed, « Sans dossier », and Échap closes it without interrupting";
const RACE = "takes no answer of a typed path once another folder was chosen meanwhile";
const DELETE = "deletes a session « Sans dossier » only, once its confirmation said what goes, and says the server's refusal";
const OFFERED = "draws the folders a program proposes and the old folders found, each added on a click alone, and the first run";
const SEARCH = "says what a search found across folders and what it searched, and opens the first result with Entrée";
const LABEL = "names a thread's folder in a notification by its label where it shows as itself and is 80 characters at most, « un dossier » otherwise";
const FOLLOW = "follows every thread on one stream whatever their number, and draws the list from it: each thread, one made, one ended";
const AUDIT = "draws the panel — « À traiter », a folded group, the filter line, a search hit, the folder's popover, the proposals, the old folders found, a deletion's confirmation — at AA in Clair and in Sombre, at 1440, at 900 as a rail and as a sheet, and at 420 open, nothing wider than its column";
const panelTests = ["test/gui-panel.test.ts"];
const pageTests = ["test/gui-page.test.ts"];
const browser = ["test/e2e/gui-browser.e2e.ts"];
const PANEL = "gui/page/panel.js";
const FOLDER = "gui/page/folders.js";
const KEYSJS = "gui/page/keys.js";

export const mutations = [
	// « À traiter »: a list of its own, one tab stop, aria-current on the group's row only (F17).
	{ name: "L9-A « À traiter » is no list of its own", file: PANEL, find: "const list = make(\"ul\", { class: \"rows\", role: \"list\", \"aria-label\": t(\"panel.triageList\") });", replace: "const list = make(\"ul\", { class: \"rows\" });", expect: TRIAGE, tests: panelTests },
	{ name: "L9-A a row of « À traiter » is current for the screen reader too", file: PANEL, find: "if (row.current && role !== \"triage\") set(node, \"aria-current\", \"true\");", replace: "if (row.current) set(node, \"aria-current\", \"true\");", expect: FOLDERS, tests: panelTests },
	{ name: "L9-A every row of « À traiter » is a tab stop", file: PANEL, find: "\t\tset(each.element, \"tabindex\", each === kept ? \"0\" : \"-1\");\n\t\titems.set(each.element, each);", replace: "\t\tset(each.element, \"tabindex\", \"0\");\n\t\titems.set(each.element, each);", expect: TRIAGE, tests: panelTests },
	{ name: "L9-A ↓ in « À traiter » moves nothing", file: PANEL, find: "const to = event.key === \"ArrowDown\" ? Math.min(at + 1, nodes.length - 1)", replace: "const to = event.key === \"ArrowDown\" ? at", expect: TRIAGE, tests: panelTests },
	{ name: "L9-A « voir » filters nothing", file: PANEL, find: "filter.clear(); filter.add(\"running\"); view = \"folders\"; draw();", replace: "filter.clear(); view = \"folders\"; draw();", expect: TRIAGE, tests: panelTests },
	{ name: "L9-A a row of a mixed list does not name its folder", file: PANEL, find: "\tif (mixed) {\n", replace: "\tif (false) {\n", expect: TRIAGE, tests: panelTests },
	// The tree: one roving tab stop, its keys, the focus given back after a drawing.
	{ name: "L9-A every item of the tree is a tab stop", file: PANEL, find: "\tfor (const each of tree) set(each.element, \"tabindex\", each === kept ? \"0\" : \"-1\");\n\t// A confirmation", replace: "\tfor (const each of tree) set(each.element, \"tabindex\", \"0\");\n\t// A confirmation", expect: TREE, tests: panelTests },
	{ name: "L9-A ↓ in the tree moves nothing", file: PANEL, find: "if (event.key === \"ArrowDown\") to = Math.min(at + 1, tree.length - 1);", replace: "if (event.key === \"ArrowDown\") to = at;", expect: TREE, tests: panelTests },
	{ name: "L9-A ← on a row stays there", file: PANEL, find: "else if (event.key === \"ArrowLeft\" && each.kind === \"row\" && each.group !== undefined) to = tree.findIndex(", replace: "else if (event.key === \"ArrowLeft\" && each.kind === \"row\" && each.group !== undefined) to = -1 + 0 * tree.findIndex(", expect: TREE, tests: panelTests },
	{ name: "L9-A ← on a head folds nothing", file: PANEL, find: "else if (event.key === \"ArrowLeft\" && each.kind === \"head\" && !each.group.folded && !each.group.pending) { event.preventDefault(); action(() => change(each.group.id, { folded: true }))(); return; }", replace: "", expect: TREE, tests: panelTests },
	{ name: "L9-A a drawing loses the focus of the tree", file: PANEL, find: "\t} else if (refocus && kept !== undefined) kept.element.focus();\n", replace: "\t}\n", expect: TREE, tests: panelTests },
	// The folders and their menu.
	{ name: "L9-A « Sans dossier » is renamed", file: PANEL, find: "\tif (!group.private) box.append(entry(t(\"html.rename\"),", replace: "\tif (true) box.append(entry(t(\"html.rename\"),", expect: MENU, tests: panelTests },
	{ name: "L9-A « Sans dossier » is forgotten", file: PANEL, find: "\tif (!group.private) box.append(entry(t(\"panel.forget\"), () => forget(group.id)));", replace: "\tbox.append(entry(t(\"panel.forget\"), () => forget(group.id)));", expect: MENU, tests: panelTests },
	{ name: "L9-A a folder's change waits for the stream", file: PANEL, find: "\tif (folders !== null && typeof folders === \"object\" && folder !== undefined) {", replace: "\tif (false) {", expect: MENU, tests: panelTests },
	{ name: "L9-A a name is sent as typed", file: PANEL, find: "change(group.id, { name: field.value.trim() === \"\" ? null : field.value.trim() })", replace: "change(group.id, { name: field.value })", expect: MENU, tests: panelTests },
	{ name: "L9-A « Afficher N de plus » asks every folder", file: PANEL, find: "await api(\"sessions\", { folder: group.id, limit })", replace: "await api(\"sessions\", {})", expect: FOLDERS, tests: panelTests },
	// A path stands in a run of its own (§5.4).
	{ name: "L9-A a path is drawn as prose", file: PANEL, find: "const pathNode = (where) => make(\"span\", { class: \"path literal\" }, where);", replace: "const pathNode = (where) => make(\"span\", {}, where);", expect: FOLDERS, tests: panelTests },
	{ name: "L9-A the bar's path is drawn as prose", file: "gui/page/threads.js", find: "make(\"span\", {}, t(\"threads.worksIn\")), make(\"span\", { class: \"path literal\" }, where)", replace: "make(\"span\", {}, t(\"threads.worksIn\")), make(\"span\", {}, where)", expect: TRIAGE, tests: panelTests },
	{ name: "L9-A the bar does not name the session's folder", file: "gui/page/threads.js", find: "\t\tif (record.folder !== null && typeof record.folder === \"object\") {", replace: "\t\tif (false) {", expect: TRIAGE, tests: panelTests },
	{ name: "L9-A a path is reordered by the bidi algorithm", file: "gui/page/style.css", find: ".path { unicode-bidi: isolate; direction: ltr; }", replace: "", expect: AUDIT, tests: browser },
	{ name: "L9-A the panel keeps the width it had", file: "gui/page/style.css", find: "body { margin: 0; display: grid; grid-template-columns: 304px minmax(0, 1fr) 340px;", replace: "body { margin: 0; display: grid; grid-template-columns: 248px minmax(0, 1fr) 340px;", expect: AUDIT, tests: browser },
	{ name: "L9-A no rail at a middle-sized window", file: "gui/page/style.css", find: "\t.prail { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 0; }\n", replace: "", expect: AUDIT, tests: browser },
	// Deleting a session « Sans dossier » (Jo's decision on §7.5).
	{ name: "L9-A a session of an added folder is offered to delete", file: PANEL, find: "\tif (row.folder.private && !row.live && typeof row.session === \"string\") box.append(entry(t(\"panel.deleteEllipsis\")", replace: "\tif (!row.live && typeof row.session === \"string\") box.append(entry(t(\"panel.deleteEllipsis\")", expect: DELETE, tests: panelTests },
	{ name: "L9-A a deletion does not say what goes", file: PANEL, find: "\tif (deleting.measured !== null) box.append(make(\"p\", {}, DELETE_ASKED(deleting.measured)));\n", replace: "", expect: DELETE, tests: panelTests },
	{ name: "L9-A a deletion refused is not said", file: PANEL, find: "\t\tdeleting = { ...asking, measured: null, said: cause.said ?? cause.message ?? String(cause) };\n", replace: "\t\tdeleting = null;\n", expect: DELETE, tests: panelTests },
	// The search, the proposals, the old folders, the first run.
	{ name: "L9-A a search does not say what it searched", file: PANEL, find: "make(\"p\", { class: \"found\" }, `${search.text} · ${search.counted}`)", replace: "make(\"p\", { class: \"found\" }, search.text)", expect: SEARCH, tests: pageTests },
	{ name: "L9-A a search hit is not marked", file: PANEL, find: "make(\"span\", { class: \"hit\" }, row.title.slice(row.match[0], row.match[1]))", replace: "make(\"span\", {}, row.title.slice(row.match[0], row.match[1]))", expect: SEARCH, tests: pageTests },
	{ name: "L9-A Entrée in the search opens nothing", file: PANEL, find: "\treturn first === undefined ? undefined : openRow(first);\n", replace: "\treturn undefined;\n", expect: SEARCH, tests: pageTests },
	{ name: "L9-A the search asks the server at each key", file: PANEL, find: "\tsearching = setTimeout(() => { searching = undefined; void refreshSessions().catch(error); }, SEARCH_DELAY);", replace: "\tvoid refreshSessions().catch(error);", expect: "searches the titles once the typing pauses, and says when no session holds the search, or that there is none", tests: pageTests },
	{ name: "L9-A a proposal is refused by « Ajouter »", file: PANEL, find: "const add = button(t(\"panel.add\"), () => answerProposal(proposal.id, true));", replace: "const add = button(t(\"panel.add\"), () => answerProposal(proposal.id, false));", expect: OFFERED, tests: panelTests },
	{ name: "L9-A « Tout ajouter » ignores the old folders", file: PANEL, find: "button(t(\"panel.addAll\"), () => answerMigration({ all: true }))", replace: "button(t(\"panel.addAll\"), () => answerMigration({ ignore: true }))", expect: OFFERED, tests: panelTests },
	{ name: "L9-A the first run says nothing", file: PANEL, find: "const first = model.firstRun && (current !== DRAFT || opensAtStart);", replace: "const first = false;", expect: OFFERED, tests: panelTests },
	{ name: "L9-A a gone thread's session is not listed again", file: PANEL, find: "if (listing !== null && (record?.type === \"gone\" || record?.type === \"folders\" || again))", replace: "if (listing !== null && (record?.type === \"folders\" || again))", expect: FOLLOW, tests: pageTests },
	// The draft and its first send.
	{ name: "L9-A the draft has no row", file: PANEL, find: "const draft = current === DRAFT ? draftChoice() : null;", replace: "const draft = null;", expect: DRAFT, tests: panelTests },
	{ name: "L9-A a draft makes its thread at once", file: "gui/page/threads.js", find: "\tdraftIs(draft, firstRun); draftShown(draft); currentIs(DRAFT);", replace: "\tvoid startThread(draft.choice); draftIs(draft, firstRun); draftShown(draft); currentIs(DRAFT);", expect: DRAFT, tests: panelTests },
	{ name: "L9-A a draft's first send goes to « Sans dossier »", file: "gui/page/composer.js", find: "try { made = await startThread(chosen.choice); }", replace: "try { made = await startThread({ private: true }); }", expect: DRAFT, tests: panelTests },
	{ name: "L9-A a draft can be interrupted", file: "gui/page/composer.js", find: "return thread === DRAFT || thread === LEFT ? undefined : api(\"command\", { thread, command: { type: \"abort\" } });", replace: "return thread === LEFT ? undefined : api(\"command\", { thread, command: { type: \"abort\" } });", expect: DRAFT, tests: panelTests },
	{ name: "L9-A a draft takes every control of a thread", file: "gui/page/controls.js", find: "const OF_A_DRAFT = [\"message\", \"send\"];", replace: "const OF_A_DRAFT = [\"message\", \"send\", \"abort\", \"end\"];", expect: DRAFT, tests: panelTests },
	{ name: "L9-A the folder control outlives its draft", file: FOLDER, find: "\tset(control, \"hidden\", draft === null);", replace: "\tset(control, \"hidden\", false);", expect: DRAFT, tests: panelTests },
	{ name: "L9-A the first run does not mark the folder control", file: FOLDER, find: "\tset(control, \"class\", `fbtn${first ? \" first\" : \"\"}`);", replace: "\tset(control, \"class\", \"fbtn\");", expect: OFFERED, tests: panelTests },
	// The popover: a typed path checked, the home folder confirmed (F12), an answer that came late.
	{ name: "L9-A the home folder is used unasked", file: FOLDER, find: "\t\tif (checked.confirm !== null && typeof checked.confirm === \"object\") { confirming = { ...checked, confirm: () => drawn(checked.confirm) }; drawList(); return; }\n", replace: "", expect: POPOVER, tests: panelTests },
	{ name: "L9-A the home folder confirmed is sent unconfirmed", file: FOLDER, find: ": confirmed ? { path: checked.path, confirmed: true } : { path: checked.path };", replace: ": { path: checked.path };", expect: POPOVER, tests: panelTests },
	{ name: "L9-A a refused path is not said", file: FOLDER, find: "\t\tsaid = cause.said ?? cause.message ?? String(cause);\n", replace: "\t\tsaid = \"\";\n", expect: POPOVER, tests: panelTests },
	{ name: "L9-A a typed path's late answer is taken", file: FOLDER, find: "\t\tif (mine !== asking) return;\n\t\t// The server's question for the home folder, drawn in the page's words.", replace: "\t\t// The server's question for the home folder, drawn in the page's words.", expect: RACE, tests: panelTests },
	// The keys (F15).
	{ name: "L9-A a key of the panel goes on to the page", file: KEYSJS, find: "\tevent.preventDefault();\n\tevent.stopPropagation();\n\taction(run)();", replace: "\tevent.preventDefault();\n\taction(run)();", expect: KEYS, tests: panelTests },
	{ name: "L9-A F2 is the panel's anywhere", file: KEYSJS, find: "matches: (event, key, item) => item !== undefined && plain(event) && key === \"F2\"", replace: "matches: (event, key, item) => plain(event) && key === \"F2\"", expect: KEYS, tests: panelTests },
	{ name: "L9-A Échap in the popover goes on to the composer", file: KEYSJS, find: "\tif (popoverOpen()) return closePopover;\n", replace: "", expect: POPOVER, tests: panelTests },
	{ name: "L9-A Échap in the composer closes the panel's menu", file: KEYSJS, find: "if (event.target !== $(\"message\") && closeOpen())", replace: "if (closeOpen())", expect: KEYS, tests: panelTests },
	{ name: "L9-A Alt+Maj+↑ goes forward", file: KEYSJS, find: "run: () => () => toTheNextToHandle(-1)", replace: "run: () => () => toTheNextToHandle(1)", expect: KEYS, tests: panelTests },
	{ name: "L9-A Ctrl+O is taken without a draft", file: KEYSJS, find: "matches: (event, key) => draftChoice() !== null && !event.shiftKey && ((command", replace: "matches: (event, key) => !event.shiftKey && ((command", expect: KEYS, tests: panelTests },
	// A notification names a folder only by a label that shows as itself, 80 characters at most (§5.4).
	{ name: "L9-A a notification names a folder by any label", file: "gui/page/attention.js", find: "label.length <= NOTIFIED_LABEL && showsAsItself(label)", replace: "label.length <= NOTIFIED_LABEL", expect: LABEL, tests: pageTests },
	{ name: "L9-A a notification names a folder by a label of any length", file: "gui/page/attention.js", find: "label.length <= NOTIFIED_LABEL && showsAsItself(label)", replace: "showsAsItself(label)", expect: LABEL, tests: pageTests },
];
