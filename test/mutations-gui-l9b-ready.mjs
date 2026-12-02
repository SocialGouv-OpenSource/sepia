/** Guards of the page's readiness (wave L9-B): the page is ready, and opens a draft, once it knows the folders the server keeps; each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
const panelTests = ["test/gui-panel.test.ts"];
const READY = "is ready once it knows the folders, from their route or from the attention stream: until then it is not « prêt », « Nouvelle session » stays off and Alt+N opens no draft, then a draft starts in the folder used last";

export const mutations = [
	{ name: "L9B the page is ready before it knows the folders", file: "gui/page/app.js", find: "\t\tawait foldersKnown();\n", replace: "", expect: READY, tests: panelTests },
	{ name: "L9B a draft opens before the page knows the folders", file: "gui/page/panel.js", find: "\tif (!hasKey() || !knowsFolders()) return;\n\topensAtStart = false;", replace: "\tif (!hasKey()) return;\n\topensAtStart = false;", expect: READY, tests: panelTests },
	{ name: "L9B the folders of the attention stream make the page ready no more", file: "gui/page/panel.js", find: "\tif (knowsFolders()) foldersCame();\n\t// A thread gone", replace: "\t// A thread gone", expect: READY, tests: panelTests },
	{ name: "L9B the folders of their route make the page ready no more", file: "gui/page/panel.js", find: "\tif (!knowsFolders()) followed = { ...followed, folders };\n\tif (knowsFolders()) foldersCame();\n", replace: "\tif (!knowsFolders()) followed = { ...followed, folders };\n", expect: READY, tests: panelTests },
];
