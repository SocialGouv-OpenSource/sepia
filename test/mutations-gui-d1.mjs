/** Guards of GUI lot D1, each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
const IDENTITY = "writes every colour once, in a token that holds its light and its dark colour, and none outside the palette";
const USES = "draws text in a text token, on a ground of the tokens its contrast is held on, the edge of every field in its own token, and no text at an opacity but a disabled control's";
const CONTRAST = "keeps the contrast WCAG asks of text (AA, 4.5:1) for each text token on each ground it is read on, and of a field's edge (3:1), in the light and the dark scheme";
const KEPT = "opens in the theme the browser kept for it, Système when it kept none, the button of that theme alone pressed";
const CLICK = "draws the page in the theme a click chooses, its button alone pressed, keeps it a year for every port of the host, and a page opened later opens in it";
const FORGED = "reads as Système anything else kept under its name, or two values that differ, and leaves them there until a click chooses";
const ROOT = "draws the page's root in one of the three themes alone, and keeps none other";
const REFUSED = "opens in Système and says so once when the browser refuses it its cookies, and draws in a theme chosen there all the same, saying it is not kept";
const IGNORED = "says a theme chosen is not kept when the browser keeps no cookie for the page, and opens in Système there";
const TABS = "takes, when its tab comes back on screen, the theme another tab of the browser chose meanwhile";
const ALONE = "keeps the theme alone in the browser, in a cookie dom.js alone reaches, which the server never reads, and lets the page draw nothing until theme.js ran";
const BUILDER = "refuses a tag outside its table, and an attribute its table does not give a tag, before it makes or sets anything";
const BROWSER_THEMES = "draws the page in Clair or Sombre whatever the system asks, follows the system in Système, and keeps the choice across a reload";
const BROWSER_PORTS = "keeps the choice in one cookie of the host, so that the GUI started again on another port opens in it";
const BROWSER_PREVIEW = "draws the answer pi is writing at AA contrast in Clair and in Sombre, measured while it streams";
const BROWSER_CONTRAST = "draws a thread in Clair and in Sombre with each of its texts at AA contrast on the ground it stands on";

export const mutations = [
	{ name: "a token of the palette holds one colour for both schemes", file: "gui/page/style.css", find: "\t--bg: light-dark(#fbf6e4, #1c1a15);\n", replace: "\t--bg: #fbf6e4;\n", expect: IDENTITY, tests: ["test/gui-page.test.ts"] },
	{ name: "a rule of the page wears a colour of its own", file: "gui/page/style.css", find: "a { color: var(--accent); }", replace: "a { color: #7b5a13; }", expect: IDENTITY, tests: ["test/gui-page.test.ts"] },
	{ name: "a rule of the page wears a named colour", file: "gui/page/style.css", find: "a { color: var(--accent); }", replace: "a { color: goldenrod; }", expect: IDENTITY, tests: ["test/gui-page.test.ts"] },
	{ name: "the dark theme leaves the scheme to the system", file: "gui/page/style.css", find: "html[data-theme=\"dark\"] { color-scheme: dark; }\n", replace: "", expect: IDENTITY, tests: ["test/gui-page.test.ts"] },
	{ name: "the light theme leaves the scheme to the system", file: "gui/page/style.css", find: "html[data-theme=\"light\"] { color-scheme: light; }\n", replace: "", expect: BROWSER_THEMES, tests: ["test/e2e/gui-browser.e2e.ts"] },
	{ name: "the light accent falls below AA on a raised ground and on the quiet accent", file: "gui/page/style.css", find: "\t--accent: light-dark(#7b5a13, #e5c271);\n", replace: "\t--accent: light-dark(#8a6516, #e5c271);\n", expect: CONTRAST, tests: ["test/gui-page.test.ts"] },
	{ name: "the dark danger falls below AA", file: "gui/page/style.css", find: "\t--danger: light-dark(#9e432f, #eba292);\n", replace: "\t--danger: light-dark(#9e432f, #b5594a);\n", expect: CONTRAST, tests: ["test/gui-page.test.ts"] },
	{ name: "the light quiet accent puts the accent below AA on a button pressed, current or hovered", file: "gui/page/style.css", find: "\t--accent-quiet: light-dark(#ecda9f, #4d4125);\n", replace: "\t--accent-quiet: light-dark(#ead796, #4d4125);\n", expect: CONTRAST, tests: ["test/gui-page.test.ts"] },
	{ name: "the dark quiet accent puts the dim text below AA on a button pressed, current or hovered", file: "gui/page/style.css", find: "\t--accent-quiet: light-dark(#ecda9f, #4d4125);\n", replace: "\t--accent-quiet: light-dark(#ecda9f, #574a2a);\n", expect: CONTRAST, tests: ["test/gui-page.test.ts"] },
	{ name: "the light edge of a field is the quiet accent of old, under 3:1", file: "gui/page/style.css", find: "\t--edge: light-dark(#8f7a4a, #8a7b59);\n", replace: "\t--edge: light-dark(#ead796, #8a7b59);\n", expect: CONTRAST, tests: ["test/gui-page.test.ts"] },
	{ name: "a hovered button is drawn on the accent", file: "gui/page/style.css", find: "button:hover:enabled { background: var(--accent-quiet); }", replace: "button:hover:enabled { background: var(--accent); }", expect: BROWSER_CONTRAST, tests: ["test/e2e/gui-browser.e2e.ts"] },
	{ name: "the answer pi is writing is drawn at an opacity", file: "gui/page/style.css", find: "#active article { border: 1px dashed var(--line); }", replace: "#active { opacity: .8; }", expect: BROWSER_PREVIEW, tests: ["test/e2e/gui-browser.e2e.ts"] },
	{ name: "a field's only boundary is the quiet accent", file: "gui/page/style.css", find: "border: 1px solid var(--edge);", replace: "border: 1px solid var(--accent-quiet);", expect: BROWSER_CONTRAST, tests: ["test/e2e/gui-browser.e2e.ts"] },
	{ name: "the placeholder of a field is drawn in the browser's grey", file: "gui/page/style.css", find: "::placeholder { color: var(--fg-dim); opacity: 1; }", replace: "", expect: BROWSER_CONTRAST, tests: ["test/e2e/gui-browser.e2e.ts"] },
	{ name: "make() builds the page's root", file: "gui/page/dom.js", find: "\tcanvas: Object.freeze([\"width\", \"height\"]),\n});", replace: "\tcanvas: Object.freeze([\"width\", \"height\"]),\n\thtml: Object.freeze([\"data-theme\"]),\n});", expect: BUILDER, tests: ["test/gui-page.test.ts"] },
	{ name: "the page's root takes any theme", file: "gui/page/dom.js", find: "\tif (!THEMES.includes(theme)) throw new Error(`The page has no theme \"${visibleText(theme)}\".`);\n", replace: "", expect: ROOT, tests: ["test/gui-page.test.ts"] },
	{ name: "the page's root is never given the theme", file: "gui/page/dom.js", find: "export function applyTheme(theme) { document.documentElement.setAttribute(\"data-theme\", aTheme(theme)); }", replace: "export function applyTheme(theme) { aTheme(theme); }", expect: CLICK, tests: ["test/gui-page.test.ts"] },
	{ name: "two cookies of the theme that differ are read as the first", file: "gui/page/dom.js", find: "values.every((value) => value === values[0]) && ", replace: "", expect: FORGED, tests: ["test/gui-page.test.ts"] },
	{ name: "a cookie of the theme that holds no theme is taken as it is", file: "gui/page/dom.js", find: " && THEMES.includes(values[0]) ? values[0]", replace: " ? values[0]", expect: FORGED, tests: ["test/gui-page.test.ts"] },
	{ name: "a cookie whose name only starts as the theme's is read as the theme's", file: "gui/page/dom.js", find: ".startsWith(`${THEME_COOKIE}=`)", replace: ".startsWith(THEME_COOKIE)", expect: KEPT, tests: ["test/gui-page.test.ts"] },
	{ name: "a click on a theme keeps nothing in the browser", file: "gui/page/dom.js", find: "\tdocument.cookie = `${THEME_COOKIE}=${aTheme(theme)}; Path=/; Max-Age=${THEME_KEPT_FOR}; SameSite=Strict`;\n", replace: "", expect: CLICK, tests: ["test/gui-page.test.ts"] },
	{ name: "the theme is kept for the browser's session alone", file: "gui/page/dom.js", find: "; Max-Age=${THEME_KEPT_FOR}", replace: "", expect: CLICK, tests: ["test/gui-page.test.ts"] },
	{ name: "the theme is kept for the path of the page alone", file: "gui/page/dom.js", find: "; Path=/;", replace: ";", expect: CLICK, tests: ["test/gui-page.test.ts"] },
	{ name: "the theme's cookie goes with the requests of other sites", file: "gui/page/dom.js", find: "; SameSite=Strict`", replace: "`", expect: CLICK, tests: ["test/gui-page.test.ts"] },
	{ name: "a theme the browser does not keep is said kept", file: "gui/page/dom.js", find: "\treturn keptTheme() === theme;\n", replace: "\treturn true;\n", expect: IGNORED, tests: ["test/gui-page.test.ts"] },
	{ name: "the theme is kept in the storage of one origin, which another port does not share", file: "gui/page/dom.js", find: "export function keptTheme() {\n\tconst values = document.cookie.split(\";\").map((pair) => pair.trim()).filter((pair) => pair.startsWith(`${THEME_COOKIE}=`)).map((pair) => pair.slice(THEME_COOKIE.length + 1));\n\treturn values.length > 0 && values.every((value) => value === values[0]) && THEMES.includes(values[0]) ? values[0] : \"system\";\n}\n\n/** Asks the browser to keep a theme for every page of the address's host, whatever its port, a year: whether it did, read back. */\nexport function keepTheme(theme) {\n\tdocument.cookie = `${THEME_COOKIE}=${aTheme(theme)}; Path=/; Max-Age=${THEME_KEPT_FOR}; SameSite=Strict`;\n\treturn keptTheme() === theme;\n}\n", replace: "export function keptTheme() {\n\tconst value = localStorage.getItem(THEME_COOKIE);\n\treturn THEMES.includes(value) ? value : \"system\";\n}\n\n/** Asks the browser to keep a theme for every page of the address's host, whatever its port, a year: whether it did, read back. */\nexport function keepTheme(theme) {\n\tlocalStorage.setItem(THEME_COOKIE, aTheme(theme));\n\treturn keptTheme() === theme;\n}\n", expect: BROWSER_PORTS, tests: ["test/e2e/gui-browser.e2e.ts"] },
	{ name: "a tab that comes on screen is not told", file: "gui/page/dom.js", find: "export function onVisibility(changed) { document.addEventListener(\"visibilitychange\", changed); }", replace: "export function onVisibility(changed) { }", expect: TABS, tests: ["test/gui-page.test.ts"] },
	{ name: "a theme's button is not pressed", file: "gui/page/theme.js", find: "for (const choice of THEMES) set($(BUTTONS[choice]), \"aria-pressed\", String(choice === theme));", replace: "", expect: CLICK, tests: ["test/gui-page.test.ts"] },
	{ name: "the page opens in Système whatever the browser kept", file: "gui/page/theme.js", find: "\nshowKept(true);\nonVisibility", replace: "\nonVisibility", expect: KEPT, tests: ["test/gui-page.test.ts"] },
	{ name: "a browser that refuses its cookies stops the page", file: "gui/page/theme.js", find: "\ttry { theme = keptTheme(); }\n\tcatch (cause) { follows = false; if (announce) putText($(\"error\"), `Le thème choisi n’a pas pu être lu, la page suit celui du système : ${said(cause)}`); }\n", replace: "\ttheme = keptTheme();\n", expect: REFUSED, tests: ["test/gui-page.test.ts"] },
	{ name: "a theme the browser refuses to keep is said in the browser's words alone", file: "gui/page/theme.js", find: "\ttry { kept = keepTheme(theme); }\n\tcatch (cause) { throw new Error(`${NOT_KEPT} : ${said(cause)}`); }\n", replace: "\tkept = keepTheme(theme);\n", expect: REFUSED, tests: ["test/gui-page.test.ts"] },
	{ name: "a tab whose choice the browser did not keep takes the browser's when it comes back on screen", file: "gui/page/theme.js", find: "\tshow(theme);\n\tfollows = false;\n", replace: "\tshow(theme);\n", expect: IGNORED, tests: ["test/gui-page.test.ts"] },
	{ name: "a tab that chose a theme no longer takes another tab's", file: "gui/page/theme.js", find: "\tfollows = true;\n}", replace: "}", expect: TABS, tests: ["test/gui-page.test.ts"] },
	{ name: "the page is drawn before the theme kept is applied", file: "gui/page/index.html", find: "<script type=\"module\" blocking=\"render\" src=\"/theme.js\"></script>", replace: "<script type=\"module\" src=\"/theme.js\"></script>", expect: BROWSER_THEMES, tests: ["test/e2e/gui-browser.e2e.ts"] },
	{
		name: "a theme the browser did not keep is said not kept",
		file: "gui/page/theme.js",
		find: "\tif (!kept) throw new Error(`${NOT_KEPT}.`);",
		replace: "\tif (false) throw new Error(`${NOT_KEPT}.`);",
		expect: "says a theme chosen is not kept when the browser keeps no cookie for the page, and opens in Système there",
		tests: ["test/gui-page.test.ts"],
	},
];
