/** Guards of what the server and the desktop's proxy say to the page as codes, drawn by the page (lot U0-idsgui: gui/said.ts, gui/page/said.js, their readers), each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
const said = ["test/gui-said.test.ts"];
const pageTests = ["test/gui-page.test.ts"];
const panelTests = ["test/gui-panel.test.ts"];
const modelTests = ["test/gui-panel-model.test.ts"];
const serverTests = ["test/gui-server.test.ts"];
const TABLE = "draws every code of the server's list, and no other, from exactly the parameters the list names";
const UNKNOWN = "draws a text someone else wrote as it is, a code it does not hold by a fixed text that names it, and anything else as an unknown error";
const PARAMS = "draws a parameter as it came, a said one in its turn, a list item by item";
const BODY = "reads a refusal's body as its code and parameters, and nothing else as one";
const COMPACTION = "says what a compaction does, that it interrupts a run, sends it with the instructions given or none, and says why pi refused it";
const NOTIFIED = "notifies, with a fixed text and the server's name of the thread alone, when a thread the page does not show asks a question or ends a run, and never for the one it shows";
const DAYS_MODEL = "lists every session under the day it last changed in the chronological view, each naming its folder, the pinned in place";
const DAYS_DRAWN = "lists every session under the day it last changed in the chronological view, each naming its folder";
const ORDER = "orders the pinned folders by their order, then the others by last activity, « Sans dossier » last, whatever the order given";
const NAMED = "names a thread by the server's said text, and a thread the server says has no title yet a new session, in the card as in the panel";
const OPENED = "draws « À traiter » across folders in its own list and tab stop — questions, then stopped, then ended, each the longest waiting first, each naming its folder — and counts what runs, « voir » filtering it";
const NOT_FOUND = "answer 404 to an address that is none of them, before its body is read";

export const mutations = [
	{ name: "U0 a code the table does not hold is drawn by what every object has", file: "gui/page/said.js", find: "\tif (!isCode(value.code)) return UNKNOWN(value.code, lang);\n", replace: "", expect: UNKNOWN, tests: said },
	{ name: "U0 what is no said text is read as one", file: "gui/page/said.js", find: "\tif (value === null || typeof value !== \"object\" || typeof value.code !== \"string\") return NOT_SAID(lang);\n", replace: "", expect: UNKNOWN, tests: said },
	{ name: "U0 a drawing that cannot read its parameters throws", file: "gui/page/said.js", find: "\t\tif (!Array.isArray(params[list])) return UNKNOWN(value.code, lang);\n", replace: "", expect: PARAMS, tests: said },
	{ name: "U0 a said parameter is handed on undrawn", file: "gui/page/said.js", find: "\treturn saidIn(lang, value);\n}\n\n/**", replace: "\treturn value;\n}\n\n/**", expect: PARAMS, tests: said },
	{ name: "U0 a list's items are handed on undrawn", file: "gui/page/said.js", find: "\tif (Array.isArray(value)) return value.map((item) => (typeof item === \"string\" ? item : saidIn(lang, item)));\n", replace: "", expect: PARAMS, tests: said },
	{ name: "U0 the table lacks a code of the server's list", file: "gui/page/fr.js", find: "\t\"said.folder.private\": \"Sans dossier\",\n", replace: "", expect: TABLE, tests: said },
	{ name: "U0 the server's list lacks a code the table draws", file: "gui/said.ts", find: "\t\"folder.private\": [],\n", replace: "", expect: TABLE, tests: said },
	{ name: "U0 a drawing reads a parameter the list does not name", file: "gui/page/fr.js", find: "\"said.thread.name\": \"Fil {number}\",", replace: "\"said.thread.name\": \"Fil {number}{suffix}\",", expect: TABLE, tests: said },
	{ name: "U0 a body whose error is no text is read as a refusal", file: "gui/page/said.js", find: "\tif (body === null || typeof body !== \"object\" || typeof body.error !== \"string\") return undefined;\n", replace: "\tif (body === null || typeof body !== \"object\") return undefined;\n", expect: BODY, tests: said },
	{ name: "U0 a refusal is drawn as its code", file: "gui/page/api.js", find: "const refusal = new Error(text === undefined ? REFUSED : said(text));", replace: "const refusal = new Error(text === undefined ? REFUSED : text.code);", expect: COMPACTION, tests: pageTests },
	{ name: "U0 a notification names a thread by a number of any kind", file: "gui/page/attention.js", find: "const serversName = (name) => name?.code === \"thread.name\" && Number.isSafeInteger(name.params?.number) && name.params.number >= 1 && name.params.number <= 999_999;", replace: "const serversName = (name) => name?.code === \"thread.name\";", expect: NOTIFIED, tests: pageTests },
	{ name: "U0 a day is grouped by its words", file: "gui/page/listing.js", find: "export const DAYS = Object.freeze([\"today\", \"yesterday\", \"week\", \"earlier\"]);", replace: "export const DAYS = Object.freeze([\"Aujourd’hui\", \"Hier\", \"Cette semaine\", \"Plus tôt\"]);", expect: DAYS_MODEL, tests: modelTests },
	{ name: "U0 a day's head says its id", file: "gui/page/listing.js", find: "({ day, label: DAY_LABELS[day], rows:", replace: "({ day, label: day, rows:", expect: DAYS_MODEL, tests: modelTests },
	{ name: "U0 a day's head drawn by its id", file: "gui/page/panel.js", find: "body.append(make(\"p\", { class: \"day\" }, day.label));", replace: "body.append(make(\"p\", { class: \"day\" }, day.day));", expect: DAYS_DRAWN, tests: panelTests },
	{ name: "U0 « Sans dossier » is a group without a label", file: "gui/page/triage.js", find: "[{ ...folders.private, label: privateLabel() }]", replace: "[folders.private]", expect: ORDER, tests: modelTests },
	{ name: "U0 a thread's name is the said text as it came", file: "gui/page/triage.js", find: "export const nameOf = (entry) => (entry?.name === undefined ? \"\" : said(entry.name));", replace: "export const nameOf = (entry) => String(entry?.name ?? \"\");", expect: NAMED, tests: modelTests },
	{ name: "U0 a thread without a title has none in the card", file: "gui/page/triage.js", find: "typeof entry?.title === \"string\" ? entry.title : NEW_SESSION", replace: "typeof entry?.title === \"string\" ? entry.title : \"\"", expect: NAMED, tests: modelTests },
	{ name: "U0 a thread without a title takes another in the panel", file: "gui/page/listing.js", find: "const title = entry.title === null ? NEW_SESSION : ", replace: "const title = ", expect: NAMED, tests: modelTests },
	{ name: "U0 the bar names « Sans dossier » by a label it was not sent", file: "gui/page/threads.js", find: "crumb(record.folder.private === true ? privateLabel() : record.folder.label,", replace: "crumb(record.folder.label,", expect: OPENED, tests: panelTests },
	{ name: "U0 the server's refusal is its French text", file: "gui/server.ts", find: "\tjson(response, error.status, { error: error.said.code, params: error.said.params, ...(stage === undefined ? {} : { delivery: stage }) });", replace: "\tjson(response, error.status, { error: error.message });", expect: NOT_FOUND, tests: serverTests },
	{ name: "U0 the proxy's refusal carries no parameters", file: "desktop/internal/proxy/proxy.go", find: "body, _ := json.Marshal(map[string]any{\"error\": code, \"params\": said})", replace: "body, _ := json.Marshal(map[string]any{\"error\": code, \"said\": said})", expect: "TestATradeIsOnePostOfJSONHoldingTheCodeAlone", runner: "go" },
	{ name: "U0 the proxy names the server's status nowhere", file: "desktop/internal/proxy/proxy.go", find: "p.refuse(w, false, status, \"proxy.refused\", map[string]any{\"status\": answer.StatusCode})", replace: "p.refuse(w, false, status, \"proxy.refused\")", expect: "TestAnAnswerNoHandlerOfTheServerMadeIsTheProxysOwn", runner: "go" },
];
