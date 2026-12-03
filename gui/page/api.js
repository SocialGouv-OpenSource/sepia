// The address the server prints carries a one-time code in its fragment, which never reaches
// HTTP. The browser writes that address to its history: the page takes the code out of the
// tab's URL at once, trades it for the key, and keeps the key in this module's memory alone. A
// reloaded page has no key, and is opened again at the next address the server prints. In the
// desktop application's window the page asks the window for a code instead (desktop.js), at each
// load: no code is ever in an address there.
import { onLanguage, said, t } from "/i18n.js";
import { IN_THE_WINDOW } from "/desktop.js";
import { refusalOf } from "/said.js";

let key = "";
export let NO_KEY;
onLanguage(() => { NO_KEY = t(IN_THE_WINDOW ? "api.noKeyWindow" : "api.noKey"); });

/** What a body that holds no refusal the page can read is drawn as. */
export let REFUSED;
onLanguage(() => { REFUSED = t("api.refused"); });

/** How far a command or a new thread went, as the server says it of a refusal: before pi was written to, answered by pi, or written and not answered. */
export const STAGES = Object.freeze(["refused", "answered", "unknown"]);

/**
 * The error a refusal throws: what the server or the desktop's proxy says, drawn in the page's
 * words (said.js), with its status (428: a question the user answers first) and its code beside it.
 */
async function refused(response) {
	let body;
	try { body = await response.json(); } catch { body = undefined; }
	const text = refusalOf(body);
	const refusal = new Error(text === undefined ? REFUSED : said(text));
	refusal.status = response.status;
	refusal.code = text?.code;
	// What the server said, as it said it: a part of the page that keeps it draws it again in another language.
	refusal.said = text;
	// How far a command or a new thread went, as the server says it (`refused`, `answered`, `unknown`); none from anyone else.
	if (STAGES.includes(body?.delivery)) refusal.delivery = body.delivery;
	return refusal;
}

/** A request of the API, with the key; a refusal throws what the server says, drawn, its status and its code beside it. */
export async function api(route, data = {}, signal) {
	const response = await fetch(`/api/${route}`, { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json", "X-Sepia-Key": key }, body: JSON.stringify(data), signal, cache: "no-store" });
	if (!response.ok) throw await refused(response);
	return response;
}

/** Whether a code has been traded for the key. */
export function hasKey() { return key !== ""; }

/** The code of the tab's address, taken out of the address before anything else is done. */
export function codeOfTheAddress() {
	const code = location.hash.slice(1);
	if (code) history.replaceState(null, "", location.pathname);
	return code;
}

/** The key, for a one-time code. */
export async function open(code) {
	const response = await fetch("/api/key", { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), cache: "no-store" });
	if (!response.ok) throw await refused(response);
	({ key } = await response.json());
}
