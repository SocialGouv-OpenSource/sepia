// Only public grant descriptions reach this panel. The server owns account identity and consent.
import { api } from "/api.js";
import { make } from "/dom.js";
import { onLanguageChange, said, t } from "/i18n.js";

export const grantElement = make("div");
let thread;
let epoch = 0;
let snapshot;
let busy = false;
let failure;
let controls = [];

export function grantControls() { return controls; }
export function grantsThread(id) {
	if (thread === id) return;
	thread = id; epoch++; snapshot = undefined; busy = false; failure = undefined; draw();
}
function accept(value) {
	if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0 || !Array.isArray(value.grants)) return false;
	if (!value.grants.every(row => row && [row.id, row.name, row.provider, row.model].every(part => typeof part === "string") && ["session", "project"].includes(row.scope) && typeof row.active === "boolean")) return false;
	if (snapshot && value.revision < snapshot.revision) return false;
	snapshot = value; return true;
}
export function grantsStatus(raw) {
	if (thread === undefined) return;
	try { if (accept(JSON.parse(raw))) draw(); } catch { /* Invalid or obsolete status is not a newer snapshot. */ }
}
async function request(route, data) { return (await api(route, data)).json(); }
async function run(operation) {
	if (thread === undefined || busy) return;
	const own = epoch, selected = thread;
	busy = true; failure = undefined; draw();
	try { const answer = await operation(selected); if (own === epoch) accept(answer); }
	catch (cause) { if (own === epoch) failure = cause?.said ?? null; }
	finally { if (own === epoch) { busy = false; draw(); } }
}
export async function refreshGrants() { await run(selected => request("grants/list", { thread: selected })); }
function draw() {
	controls = [];
	const heading = make("h3", {}, t("grants.ui.title"));
	const explanation = make("p", {}, t("grants.ui.explanation"));
	grantElement.replaceChildren(heading, explanation);
	if (thread === undefined) { grantElement.append(make("p", {}, t("grants.ui.chooseSession"))); return; }
	const refresh = make("button", { type: "button", disabled: busy }, t("grants.ui.refresh"));
	refresh.onclick = () => { void refreshGrants(); }; controls.push(refresh); grantElement.append(refresh);
	if (failure !== undefined) grantElement.append(make("p", {}, failure === null ? t("grants.ui.failed") : said(failure)));
	if (!snapshot) { grantElement.append(make("p", {}, t(busy ? "grants.ui.loading" : "grants.ui.notLoaded"))); return; }
	if (snapshot.grants.length === 0) grantElement.append(make("p", {}, t("grants.ui.empty")));
	for (const row of snapshot.grants) {
		const revision = snapshot.revision;
		const label = make("label", { class: "profile-row" });
		const checkbox = make("input", { type: "checkbox", disabled: busy, "aria-label": t("grants.ui.allow", { name: row.name }) });
		checkbox.checked = row.active;
		checkbox.onchange = () => {
			if (!controls.includes(checkbox) || busy) return;
			const active = checkbox.checked; void run(selected => request("grants/change", { thread: selected, id: row.id, active, revision }));
		};
		controls.push(checkbox);
		label.append(checkbox, make("strong", {}, row.name), make("span", {}, row.provider), make("span", {}, row.model === "*" ? t("grants.ui.providerModels") : row.model), make("span", {}, t(row.scope === "project" ? "grants.ui.project" : "grants.ui.session")));
		grantElement.append(label);
	}
}
onLanguageChange(draw);
draw();
