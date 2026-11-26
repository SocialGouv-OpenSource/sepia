// The address the server prints carries a one-time code in its fragment, which never reaches
// HTTP. The browser writes that address to its history: the page takes the code out of the
// tab's URL at once, trades it for the key, and keeps the key in this module's memory alone. A
// reloaded page has no key, and is opened again at the next address the server prints. In the
// desktop application's window the page asks the window for a code instead (desktop.js), at each
// load: no code is ever in an address there.
import { IN_THE_WINDOW } from "/desktop.js";

let key = "";
export const NO_KEY = IN_THE_WINDOW
	? "La fenêtre n’a pas reçu sa clé : fermez sepia et rouvrez-le."
	: "Cette page n’a pas de clé : une page rechargée la perd. Ouvrez la dernière adresse à usage unique que le serveur a affichée ; il en affiche une nouvelle chaque fois qu’une adresse a servi.";

/** A request of the API, with the key; a refusal throws the server's reason, its status beside it (428: a question the user answers first). */
export async function api(route, data = {}, signal) {
	const response = await fetch(`/api/${route}`, { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json", "X-Sepia-Key": key }, body: JSON.stringify(data), signal, cache: "no-store" });
	if (!response.ok) {
		const refusal = new Error((await response.json()).error ?? "Requête refusée.");
		refusal.status = response.status;
		throw refusal;
	}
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
	if (!response.ok) throw new Error((await response.json()).error ?? "Requête refusée.");
	({ key } = await response.json());
}
