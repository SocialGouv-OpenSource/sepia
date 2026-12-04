// Language boundaries: process, child and each connected page.
export const mutations = [
	{
		"name": "U4 the extension language ignores its explicit choice",
		"file": "extensions/shared/words.ts",
		"find": "languageOf(env.SEPIA_LANGUAGE, env)",
		"replace": "languageOf(undefined, env)",
		"expect": "extension words use their process language without changing the page's or interpreting parameter text",
		"tests": [
			"test/extension-language.test.ts"
		]
	},
	{
		"name": "U4 the extension language ignores the process environment",
		"file": "extensions/shared/words.ts",
		"find": "return textIn(processLanguage(env), key, params);",
		"replace": "return textIn(\"fr\", key, params);",
		"expect": "extension words use their process language without changing the page's or interpreting parameter text",
		"tests": [
			"test/extension-language.test.ts"
		]
	},
	{
		"name": "U4 image tails keep only the process language",
		"file": "gui/thread-state.ts",
		"find": "call.localized = { en: tailOf(outputOf(record.partialResult, \"en\")), fr: tailOf(outputOf(record.partialResult, \"fr\")) };",
		"replace": "call.localized = undefined;",
		"expect": "a reconnecting page gets image markers in its own language without changing tool text or retaining both variants in snapshots",
		"tests": [
			"test/extension-language.test.ts"
		]
	},
	{
		"name": "U4 evicted tails retain their language variants",
		"file": "gui/thread-state.ts",
		"find": "delete gone.localized;",
		"replace": "",
		"expect": "a reconnecting page gets image markers in its own language without changing tool text or retaining both variants in snapshots",
		"tests": [
			"test/extension-language.test.ts"
		]
	},
	{
		"name": "U4 image snapshots ignore the page language",
		"file": "gui/thread-state.ts",
		"find": "tail: localized[language].text, hidden: localized[language].hidden",
		"replace": "tail: localized.fr.text, hidden: localized.fr.hidden",
		"expect": "a reconnecting page gets image markers in its own language without changing tool text or retaining both variants in snapshots",
		"tests": [
			"test/extension-language.test.ts"
		]
	},
	{
		"name": "U4 new children inherit only the server language",
		"file": "gui/server.ts",
		"find": "if (language !== undefined) childEnv.SEPIA_LANGUAGE = language;",
		"replace": "",
		"expect": "gives each new child its page's language and each reconnecting page its own image marker",
		"tests": [
			"test/gui-server.test.ts"
		]
	},
	{
		"name": "U4 page snapshots ignore their language",
		"file": "gui/server.ts",
		"find": "snapshotOf(thread, folderOf(thread), language)",
		"replace": "snapshotOf(thread, folderOf(thread))",
		"expect": "gives each new child its page's language and each reconnecting page its own image marker",
		"tests": [
			"test/gui-server.test.ts"
		]
	},
	{
		"name": "U4 new children accept an unsupported language",
		"file": "gui/server.ts",
		"find": "if (language !== undefined && language !== \"en\" && language !== \"fr\") throw new GuiError(400, ERRORS.badRequest);",
		"replace": "",
		"expect": "gives each new child its page's language and each reconnecting page its own image marker",
		"tests": [
			"test/gui-server.test.ts"
		]
	},
	{
		"name": "U4 new session requests omit the page language",
		"file": "gui/page/threads.js",
		"find": "{ ...choice, ...profile, language: language() }",
		"replace": "{ ...choice, ...profile }",
		"expect": "a page sends its resolved language for a new child, a resumed child and the snapshot of an existing thread",
		"tests": [
			"test/extension-language.test.ts"
		]
	},
	{
		"name": "U4 resumed session requests omit the page language",
		"file": "gui/page/sessions.js",
		"find": "{ handle: session.handle, language: language() }",
		"replace": "{ handle: session.handle }",
		"expect": "a page sends its resolved language for a new child, a resumed child and the snapshot of an existing thread",
		"tests": [
			"test/extension-language.test.ts"
		]
	}
,
{
	"name": "U4 an output replacement keeps old image language variants",
	"file": "gui/thread-state.ts",
	"find": "const call: Call = { name:",
	"replace": "const call: Call = { ...before, name:",
	"expect": "a reconnecting page gets image markers in its own language without changing tool text or retaining both variants in snapshots",
	"tests": [
		"test/extension-language.test.ts"
	]
}
];
