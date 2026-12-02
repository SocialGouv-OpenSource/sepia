// The address the server prints carries a one-time code in its fragment, which never reaches
// HTTP. The browser writes that address to its history: the page takes the code out of the
// tab's URL at once, trades it for the key, and keeps the key in this module's memory alone. A
// reloaded page has no key, and is opened again at the next address the server prints. In the
// desktop application's window the page asks the window for a code instead (desktop.js), at each
// load: no code is ever in an address there.
import { IN_THE_WINDOW } from "/desktop.js";
import { refusalOf, said } from "/said.js";

let key = "";
export const NO_KEY = IN_THE_WINDOW
	? "La fenêtre n’a pas reçu sa clé : fermez sepia et rouvrez-le."
	: "Cette page n’a pas de clé : une page rechargée la perd. Ouvrez la dernière adresse à usage unique que le serveur a affichée ; il en affiche une nouvelle chaque fois qu’une adresse a servi.";

/** What a body that holds no refusal the page can read is drawn as. */
export const REFUSED = "Requête refusée.";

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
