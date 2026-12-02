/** Guards of lot U0-locale (the language sepia speaks: the system's environment as the package and the carrier read it, the browser's list as the page reads it), each paired with the test that observes its removal. */
const go = { runner: "go" };
const ts = "extensions/shared/language.ts";
const goFile = "carrier/instance/language.go";
const pageFile = "gui/page/language.js";
const table = { tests: ["test/language.test.ts"], expect: "is the table's on every row" };
const goTable = { expect: "TestTheLanguageIsTheTables", ...go };
const pageRows = { tests: ["test/gui-language.test.ts"], expect: "is the row's for a choice and a browser's list" };
export const languageMutations = [
	// extensions/shared/language.ts
	{ name: "U0-locale TS an explicit choice does not win", file: ts, find: "\tif (choice === \"en\" || choice === \"fr\") return choice;\n", replace: "\tif (choice === \"fr\" && false) return choice;\n", ...table },
	{ name: "U0-locale TS a choice of no language is taken for system", file: ts, find: "\tif (choice !== undefined && choice !== \"\" && choice !== \"system\") throw", replace: "\tif (false) throw", ...table },
	{ name: "U0-locale TS POSIX is no C locale", file: ts, find: "\treturn name === \"C\" || name === \"POSIX\";\n", replace: "\treturn name === \"C\";\n", ...table },
	{ name: "U0-locale TS C is no C locale", file: ts, find: "\treturn name === \"C\" || name === \"POSIX\";\n", replace: "\treturn name === \"POSIX\";\n", ...table },
	{ name: "U0-locale TS C.UTF-8 is no C locale", file: ts, find: "\tconst name = locale.split(/[.@]/, 1)[0];\n", replace: "\tconst name = locale;\n", ...table },
	{ name: "U0-locale TS LANGUAGE is read under the C locale", file: ts, find: "\tif (locale === undefined || isTheCLocale(locale)) return \"en\";\n", replace: "\tif (locale === undefined) return \"en\";\n", ...table },
	{ name: "U0-locale TS LANG comes before LC_ALL", file: ts, find: "[env.LC_ALL, env.LC_MESSAGES, env.LANG]", replace: "[env.LANG, env.LC_MESSAGES, env.LC_ALL]", ...table },
	{ name: "U0-locale TS LC_MESSAGES comes before LC_ALL", file: ts, find: "[env.LC_ALL, env.LC_MESSAGES, env.LANG]", replace: "[env.LC_MESSAGES, env.LC_ALL, env.LANG]", ...table },
	{ name: "U0-locale TS an empty locale variable is taken", file: ts, find: ".find((value) => value !== undefined && value !== \"\");", replace: ".find((value) => value !== undefined);", ...table },
	{ name: "U0-locale TS LANGUAGE is read from its end", file: ts, find: "\t\tfor (const entry of list.split(\":\")) {\n", replace: "\t\tfor (const entry of list.split(\":\").reverse()) {\n", ...table },
	{ name: "U0-locale TS a LANGUAGE of no spoken language falls back to the locale", file: ts, find: "\t\t}\n\t\treturn \"en\";\n\t}\n\treturn spoken(locale)", replace: "\t\t}\n\t}\n\treturn spoken(locale)", ...table },
	{ name: "U0-locale TS an empty LANGUAGE is a list", file: ts, find: "\tif (list !== undefined && list !== \"\") {\n", replace: "\tif (list !== undefined) {\n", ...table },
	{ name: "U0-locale TS the primary language is the first two letters", file: ts, find: "\tconst primary = name.split(/[_.@]/, 1)[0];\n", replace: "\tconst primary = name.slice(0, 2);\n", ...table },
	{ name: "U0-locale TS the primary language is cut at _ alone", file: ts, find: "\tconst primary = name.split(/[_.@]/, 1)[0];\n", replace: "\tconst primary = name.split(/[_]/, 1)[0];\n", ...table },
	{ name: "U0-locale TS the primary language is read case aside", file: ts, find: "\tconst primary = name.split(/[_.@]/, 1)[0];\n", replace: "\tconst primary = name.split(/[_.@]/, 1)[0].toLowerCase();\n", ...table },
	// The same defects, seen by the comparison with the carrier on generated environments.
	{ name: "U0-locale TS parity LANGUAGE is read under the C locale", file: ts, find: "\tif (locale === undefined || isTheCLocale(locale)) return \"en\";\n", replace: "\tif (locale === undefined) return \"en\";\n", tests: ["test/language.test.ts"], expect: "is the package's on every environment of a generated set" },
	{ name: "U0-locale TS parity an empty LANGUAGE is a list", file: ts, find: "\tif (list !== undefined && list !== \"\") {\n", replace: "\tif (list !== undefined) {\n", tests: ["test/language.test.ts"], expect: "is the package's on every environment of a generated set" },
	// carrier/instance/language.go
	{ name: "U0-locale Go an explicit choice does not win", file: goFile, find: "\tcase \"en\", \"fr\":\n\t\treturn choice, nil\n", replace: "\tcase \"never\":\n\t\treturn choice, nil\n", ...goTable },
	{ name: "U0-locale Go a choice of no language is taken for system", file: goFile, find: "\tdefault:\n\t\treturn \"\", fmt.Errorf(", replace: "\tdefault:\n\t\t_ = fmt.Errorf(", ...goTable },
	{ name: "U0-locale Go POSIX is no C locale", file: goFile, find: "\treturn name == \"C\" || name == \"POSIX\"\n", replace: "\treturn name == \"C\"\n", ...goTable },
	{ name: "U0-locale Go C is no C locale", file: goFile, find: "\treturn name == \"C\" || name == \"POSIX\"\n", replace: "\treturn name == \"POSIX\"\n", ...goTable },
	{ name: "U0-locale Go C.UTF-8 is no C locale", file: goFile, find: "strings.IndexAny(locale, \".@\")", replace: "strings.IndexAny(locale, \"\")", ...goTable },
	{ name: "U0-locale Go LANGUAGE is read under the C locale", file: goFile, find: "\tif locale == \"\" || isTheCLocale(locale) {\n", replace: "\tif locale == \"\" {\n", ...goTable },
	{ name: "U0-locale Go LANG comes before LC_ALL", file: goFile, find: "[]string{\"LC_ALL\", \"LC_MESSAGES\", \"LANG\"}", replace: "[]string{\"LANG\", \"LC_MESSAGES\", \"LC_ALL\"}", ...goTable },
	{ name: "U0-locale Go LC_MESSAGES comes before LC_ALL", file: goFile, find: "[]string{\"LC_ALL\", \"LC_MESSAGES\", \"LANG\"}", replace: "[]string{\"LC_MESSAGES\", \"LC_ALL\", \"LANG\"}", ...goTable },
	{ name: "U0-locale Go an empty locale variable is taken", file: goFile, find: "\t\tif value := lookup(environment, name); value != \"\" {\n", replace: "\t\tif value := lookup(environment, name); true {\n", ...goTable },
	{ name: "U0-locale Go LANGUAGE is read from its end", file: goFile, find: "\t\tfor _, entry := range strings.Split(list, \":\") {\n", replace: "\t\tentries := strings.Split(list, \":\")\n\t\tfor index := range entries {\n\t\t\tentry := entries[len(entries)-1-index]\n", ...goTable },
	{ name: "U0-locale Go a LANGUAGE of no spoken language falls back to the locale", file: goFile, find: "\t\t}\n\t\treturn \"en\", nil\n\t}\n\tif language := spoken(locale)", replace: "\t\t}\n\t}\n\tif language := spoken(locale)", ...goTable },
	{ name: "U0-locale Go the primary language is the first two letters", file: goFile, find: "\tif cut := strings.IndexAny(name, \"_.@\"); cut >= 0 {\n\t\tprimary = name[:cut]\n\t}\n", replace: "\tif len(name) > 2 {\n\t\tprimary = name[:2]\n\t}\n", ...goTable },
	{ name: "U0-locale Go the primary language is cut at _ alone", file: goFile, find: "strings.IndexAny(name, \"_.@\")", replace: "strings.IndexAny(name, \"_\")", ...goTable },
	{ name: "U0-locale Go a variable is any name it begins", file: goFile, find: "strings.CutPrefix(entry, name+\"=\")", replace: "strings.CutPrefix(entry, name)", ...goTable },
	{ name: "U0-locale Go the last entry of a name is read", file: goFile, find: "\tfor _, entry := range environment {\n\t\tif value, found := strings.CutPrefix(entry, name+\"=\"); found {\n\t\t\treturn value\n\t\t}\n\t}\n\treturn \"\"\n", replace: "\tlast := \"\"\n\tfor _, entry := range environment {\n\t\tif value, found := strings.CutPrefix(entry, name+\"=\"); found {\n\t\t\tlast = value\n\t\t}\n\t}\n\treturn last\n", expect: "TestTheFirstEntryOfANameIsTheOneRead", ...go },
	// gui/page/language.js
	{ name: "U0-locale page an explicit choice does not win", file: pageFile, find: "\tif (choice === \"en\" || choice === \"fr\") return choice;\n", replace: "\tif (choice === \"fr\" && false) return choice;\n", ...pageRows },
	{ name: "U0-locale page a choice of no language is taken for system", file: pageFile, find: "\tif (choice !== undefined && choice !== \"\" && choice !== \"system\") throw", replace: "\tif (false) throw", tests: ["test/gui-language.test.ts"], expect: "refuses a choice that is none of system, en, fr" },
	{ name: "U0-locale page the list is read from its end", file: pageFile, find: "\tfor (const tag of languages) {\n", replace: "\tfor (const tag of [...languages].reverse()) {\n", ...pageRows },
	{ name: "U0-locale page the primary subtag is the first two letters", file: pageFile, find: "\tconst primary = tag.split(\"-\", 1)[0].toLowerCase();\n", replace: "\tconst primary = tag.slice(0, 2).toLowerCase();\n", ...pageRows },
	{ name: "U0-locale page the primary subtag is read with its case", file: pageFile, find: "\tconst primary = tag.split(\"-\", 1)[0].toLowerCase();\n", replace: "\tconst primary = tag.split(\"-\", 1)[0];\n", ...pageRows },
	{ name: "U0-locale page a list that is no array is read", file: pageFile, find: "\tif (!Array.isArray(languages)) return \"en\";\n", replace: "", ...pageRows },
	{ name: "U0-locale page an entry that is no text is read", file: pageFile, find: "\tif (typeof tag !== \"string\") return undefined;\n", replace: "", ...pageRows },
	{ name: "U0-locale page the browser's list is not read", file: pageFile, find: "languageOf(choice, navigator.languages)", replace: "languageOf(choice, [])", tests: ["test/gui-language.test.ts"], expect: "is read from the browser's navigator.languages of the page" },
];
