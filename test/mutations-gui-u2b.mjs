// Defects in the lighter session controls and workshop.
export const mutations = [
	{
		"name": "U2B empty panels open",
		"file": "gui/page/atelier.js",
		"find": "panelChoices.get(id) ?? content",
		"replace": "panelChoices.get(id) ?? true",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B explicit panel folds forgotten",
		"file": "gui/page/atelier.js",
		"find": "panelChoices.get(id) ?? content",
		"replace": "content",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B summary choices ignored",
		"file": "gui/page/app.js",
		"find": "wireWorkshop();",
		"replace": "",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B opened panel closes when emptied",
		"file": "gui/page/atelier.js",
		"find": "\tpanelChoices.set(id, true);\n",
		"replace": "",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B zero activity badge shown",
		"file": "gui/page/atelier.js",
		"find": "counts.agents + counts.commands > 0 ?",
		"replace": "counts.agents + counts.commands >= 0 ?",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B empty task badge shown",
		"file": "gui/page/atelier.js",
		"find": "todo.all > 0 ?",
		"replace": "todo.all >= 0 ?",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B empty change badge shown",
		"file": "gui/page/atelier.js",
		"find": "changes.files > 0 ?",
		"replace": "changes.files >= 0 ?",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B unknown context badge shown",
		"file": "gui/page/atelier.js",
		"find": "share !== undefined ? [chip",
		"replace": "true ? [chip",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B changes panel stays folded",
		"file": "gui/page/atelier.js",
		"find": "showPanel(\"changes\", changes.files > 0);",
		"replace": "showPanel(\"changes\", false);",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B context panel stays folded",
		"file": "gui/page/atelier.js",
		"find": "showPanel(\"context\", share !== undefined || compactions > 0 || (session?.cost ?? 0) > 0);",
		"replace": "showPanel(\"context\", false);",
		"expect": "folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B session navigation keeps menu open",
		"file": "gui/page/settings.js",
		"find": "\tcloseSessionMenu();\n",
		"replace": "",
		"expect": "keeps session actions in one native disclosure and closes it when changing the session",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B draft shows session actions",
		"file": "gui/page/settings.js",
		"find": "id === undefined);",
		"replace": "false);",
		"expect": "keeps session actions in one native disclosure and closes it when changing the session",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B escape does not close session menu",
		"file": "gui/page/keys.js",
		"find": "\tif ($(\"session-menu\").hasAttribute(\"open\")) return () => { closeSessionMenu(); $(\"session-menu-label\").focus(); };\n",
		"replace": "",
		"expect": "keeps session actions in one native disclosure and closes it when changing the session",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B outside click leaves menu open",
		"file": "gui/page/app.js",
		"find": "wireSessionMenu();",
		"replace": "",
		"expect": "keeps session actions in one native disclosure and closes it when changing the session",
		"tests": [
			"test/gui-light.test.ts"
		]
	},
	{
		"name": "U2B closed session menu retains layout boxes",
		"file": "gui/page/style.css",
		"find": ".session-menu:not([open]) > .session-actions { display: none; }",
		"replace": "",
		"expect": "draws every part of the page",
		"tests": [
			"test/e2e/gui-browser.e2e.ts"
		]
	}
];
