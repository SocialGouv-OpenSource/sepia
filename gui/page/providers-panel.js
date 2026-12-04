// Providers in the settings: no credential is kept in the form model, a catalog, or a status line.
import { api, hasKey } from "/api.js";
import { button } from "/controls.js";
import { $, focused, link, make, set } from "/dom.js";
import { cost, onLanguageChange, said, t } from "/i18n.js";

let listing;
let catalog = [];
let draft;
let controls = [];
let secret;
let handle;
let busy = false;
let message;
let confirmation;
let flow;
let poll;
let loginField;
let loginPrompt;
let generation = 0;
let saved;
const defaults = () => listing?.defaults ?? { contextWindow: 128000, reasoning: false, images: false };
const request = async (route, body = {}) => (await api(route, body)).json();
const remember = (control) => { controls.push(control); return control; };
const btn = (key, run) => remember(button(t(key), () => guarded(run)));
function showError(cause) { message = cause?.said ? { said: cause.said } : { key: "provider.failed" }; }
async function guarded(run) {
	if (busy) return;
	busy = true; drawProviders();
	try { await run(); } catch (cause) { showError(cause); }
	finally { busy = false; drawProviders(); }
}
/** Hooks for the profiles and importer lots; neither receives a credential. */
export function onProviderSaved(listener) { saved = listener; }
export function providerControls() { return controls; }
export async function refreshProviders() {
	if (!hasKey()) return;
	const [next, known] = await Promise.all([request("providers"), request("providers/catalog")]);
	listing = next; catalog = Array.isArray(known.providers) ? known.providers : [];
	drawProviders();
}
export function showProviders() { if (listing === undefined) void guarded(refreshProviders); else drawProviders(); }
/** Closing clears typed secrets and cancels a login; provider form values remain for reopening. */
export function closeProviders() {
	if (secret) secret.value = "";
	if (loginField) loginField.value = "";
	clearTimeout(poll); generation++;
	if (flow?.status === "pending") { const id = flow.id; flow = undefined; void request("providers/login/cancel", { id }).catch(() => {}); }
}
function field(key, value, changed, type = "text") {
	const input = remember(make("input", { type, "aria-label": t(key), maxlength: "2048" }));
	input.value = String(value ?? "");
	input.oninput = () => { changed(type === "number" ? Number(input.value) : input.value); invalidateConfirmation(); };
	const label = make("label", { class: "provider-field" }, t(key)); label.append(input); return label;
}
function choice(key, value, options, changed) {
	const input = remember(make("select", { "aria-label": t(key) }));
	for (const [id, label] of options) { const option = make("option", { value: id }, label); input.append(option); }
	input.value = value;
	input.onchange = () => { changed(input.value); if (!invalidateConfirmation()) drawProviders(); };
	const label = make("label", { class: "provider-field" }, t(key)); label.append(input); return label;
}
function check(key, value, changed) {
	const input = remember(make("input", { type: "checkbox", "aria-label": t(key) })); input.checked = value;
	input.onchange = () => { changed(input.checked); invalidateConfirmation(); };
	const label = make("label", { class: "provider-check" }); label.append(input, make("span", {}, t(key))); return label;
}
function invalidateConfirmation() {
	if (!confirmation) return false;
	const at = controls.indexOf(focused());
	confirmation = undefined; message = undefined;
	drawProviders();
	// The confirm/cancel pair preceded the form. Keep typing in the same form control.
	if (at >= 2) controls[at - 2]?.focus();
	return true;
}
function begin(existing) {
	secret = undefined; handle = undefined; confirmation = undefined; message = undefined;
	draft = existing ? { kind: "custom", editing: true, id: existing.id, name: existing.name, baseUrl: existing.baseUrl ?? "", api: existing.api ?? "openai-completions", key: existing.key, variable: existing.variable ?? "", models: existing.models.map((m) => ({ ...defaults(), ...m, contextWindow: m.contextWindow ?? defaults().contextWindow, reasoning: m.reasoning ?? false, images: m.images ?? false })) }
		: { kind: "builtin", id: catalog[0]?.id ?? "", name: "", baseUrl: "", api: "openai-completions", key: "stored", variable: "", models: [], editing: false };
	drawProviders();
}
async function credential() {
	if (secret?.value) {
		const value = secret.value; secret.value = "";
		const answer = await request("providers/credential", { key: value }); handle = answer.handle;
	}
	return handle;
}
async function withDestination(route, body, done) {
	try { await done(await request(route, body)); }
	catch (cause) {
		if (cause?.status !== 428 || cause?.said?.code !== "destination.keyInClear") throw cause;
		confirmation = () => withDestination(route, { ...body, keyInClear: true }, done);
		message = { said: cause.said };
	}
}
function resultMessage(result) {
	if (result.threads?.unrefreshed?.length) message = { key: "provider.refreshFailed", params: { names: result.threads.unrefreshed.map((row) => said(row.name)).join(", ") } };
	else if (result.warnings?.length) message = { said: result.warnings[0] };
	else if (result.warning) message = { said: result.warning };
	else message = { key: "provider.saved" };
}
async function save() {
	const held = await credential();
	const body = { id: draft.id, revision: listing.revision, ...(held ? { handle: held } : {}) };
	if (draft.kind === "custom") body.definition = { name: draft.name || draft.id, baseUrl: draft.baseUrl, api: draft.api, key: draft.key === "env" ? { env: draft.variable } : draft.key, models: draft.models.map(({ id, contextWindow, reasoning, images }) => ({ id, contextWindow, reasoning, images })) };
	const selected = { provider: draft.id, model: draft.kind === "builtin" ? draft.model : draft.models[0]?.id };
	await withDestination("providers/save", body, async (result) => {
		handle = undefined; draft = undefined; confirmation = undefined; secret = undefined;
		resultMessage(result); await saved?.(selected); await refreshProviders();
	});
}
async function discover() {
	const held = await credential();
	const body = { baseUrl: draft.baseUrl, api: draft.api, ...(held ? { handle: held } : {}) };
	await withDestination("providers/discover", body, async (result) => {
		confirmation = undefined;
		for (const model of result.models ?? []) if (!draft.models.some((m) => m.id === model.id)) draft.models.push({ ...defaults(), ...model, reasoning: model.reasoning ?? false, images: model.images ?? false, contextWindow: model.contextWindow ?? defaults().contextWindow });
		message = { key: "provider.discovered", params: { count: result.models?.length ?? 0 } };
	});
}
async function remove(provider) {
	confirmation = async () => {
		const result = await request("providers/remove", { id: provider.id, revision: listing.revision, credential: true });
		confirmation = undefined; resultMessage(result); await refreshProviders();
	};
	message = { key: "provider.removeConfirm", params: { name: provider.name } };
}
function drawForm(root) {
	root.append(make("h3", {}, t(draft.editing ? "provider.editTitle" : "provider.addTitle")));
	if (!draft.editing) root.append(choice("provider.kind", draft.kind, [["builtin", t("provider.builtin")], ["custom", t("provider.custom")]], (kind) => { Object.assign(draft, { kind, id: kind === "builtin" ? catalog[0]?.id ?? "" : "" }); secret = undefined; handle = undefined; }));
	if (draft.kind === "builtin") {
		root.append(choice("provider.provider", draft.id, catalog.map((p) => [p.id, p.name]), (id) => { Object.assign(draft, { id, model: undefined }); secret = undefined; handle = undefined; }));
		const provider = catalog.find((p) => p.id === draft.id);
		if (provider?.models.length) { draft.model ??= provider.models[0].id; root.append(choice("provider.model", draft.model, provider.models.map((m) => [m.id, m.id]), (id) => { draft.model = id; })); }
		if (provider?.oauth && !listing.custom?.some((p) => p.id === draft.id)) root.append(btn("provider.login", () => startProviderLogin(draft.id)));
	} else {
		root.append(draft.editing ? make("p", {}, draft.id) : field("provider.id", draft.id, (id) => Object.assign(draft, { id })), field("provider.name", draft.name, (name) => Object.assign(draft, { name })),
			choice("provider.api", draft.api, [["openai-completions", t("provider.openai")], ["openai-responses", t("provider.responses")], ["anthropic-messages", t("provider.anthropic")], ["google-generative-ai", t("provider.google")]], (v) => { draft.api = v; for (const model of draft.models) model.cost = null; }),
			field("provider.address", draft.baseUrl, (v) => { draft.baseUrl = v; for (const model of draft.models) model.cost = null; }));
	}
	if (draft.kind === "custom") root.append(choice("provider.keySource", draft.key, [...(draft.key === "other" ? [["other", t("provider.keyOther")]] : []), ["stored", t("provider.keyStored")], ["none", t("provider.keyNone")], ["env", t("provider.keyEnv")]], (v) => { draft.key = v; secret = undefined; handle = undefined; }));
	if (draft.kind === "builtin" || draft.key === "stored") {
		secret ??= make("input", { type: "password", autocomplete: "new-password", maxlength: "32768", "aria-label": t("provider.key") });
		secret.oninput = () => { handle = undefined; invalidateConfirmation(); };
		set(secret, "aria-label", t("provider.key")); remember(secret);
		const label = make("label", { class: "provider-field" }, t("provider.key")); label.append(secret); root.append(label, make("p", { class: "note" }, t("provider.keyNote")));
	} else if (draft.key === "env") root.append(field("provider.variable", draft.variable, (v) => { draft.variable = v; }));
	if (draft.kind === "custom") {
		root.append(btn("provider.discover", discover), make("p", { class: "note" }, t("provider.manualNote")));
		for (const model of draft.models) {
			const row = make("div", { class: "provider-model" });
			const price = model.cost?.input != null && model.cost?.output != null ? t("provider.cost", { input: cost(model.cost.input), output: cost(model.cost.output) }) : t("provider.unknownCost");
			row.append(field("provider.model", model.id, (id) => Object.assign(model, { id, cost: null })), field("provider.context", model.contextWindow, (v) => { model.contextWindow = v; }, "number"), check("provider.reasoning", model.reasoning, (v) => { model.reasoning = v; }), check("provider.images", model.images, (v) => { model.images = v; }), make("p", { class: "note" }, price), btn("provider.removeModel", () => { draft.models = draft.models.filter((m) => m !== model); invalidateConfirmation(); }));
			root.append(row);
		}
		root.append(btn("provider.addModel", () => { draft.models.push({ id: "", ...defaults() }); invalidateConfirmation(); }));
	}
	root.append(btn("provider.save", save), btn("provider.refresh", refreshProviders), btn("provider.cancel", () => { draft = undefined; secret = undefined; handle = undefined; confirmation = undefined; }));
}

/** Starts Sepia's own login; never reads the importing tool's OAuth store. */
export async function startProviderLogin(provider) {
	if (flow?.status === "pending") throw new Error(t("provider.loginPending"));
	const own = ++generation;
	const started = await request("providers/login/start", { provider, revision: listing.revision });
	if (own !== generation) { await request("providers/login/cancel", { id: started.id }); return; }
	flow = started;
	loginField = undefined; loginPrompt = undefined;
	drawProviders(); schedule(own);
}
function schedule(own) { clearTimeout(poll); poll = setTimeout(() => { void updateLogin(own); }, 1000); poll?.unref?.(); }
async function answerLogin(prompt, value) {
	const own = generation;
	// Answers acknowledge a command. Only the single polling chain observes progress: an
	// acknowledgment can arrive after a newer prompt or completion and must never replace it.
	await request("providers/login/answer", { id: flow.id, prompt, value });
	if (own !== generation || flow?.status !== "pending") return;
	if (flow.prompt?.id === prompt) flow = { ...flow, prompt: null };
}
async function observeLogin(next, own) {
	if (own !== generation) return;
	flow = next;
	if (flow.status === "complete") {
		const selected = { provider: flow.provider, model: draft?.kind === "builtin" && draft.id === flow.provider ? draft.model : undefined };
		if (draft?.id === flow.provider) { draft = undefined; secret = undefined; handle = undefined; confirmation = undefined; }
		resultMessage(flow); await saved?.(selected); await refreshProviders();
	}
	if (own === generation && flow?.status === "pending") schedule(own);
}
async function updateLogin(own) {
	if (own !== generation || flow?.status !== "pending") return;
	try {
		const next = await request("providers/login/state", { id: flow.id });
		await observeLogin(next, own);
	} catch (cause) { if (own !== generation) return; showError(cause); flow = undefined; }
	drawProviders();
}
function drawLogin(root) {
	if (!flow) return;
	const status = { pending: "provider.loginPending", complete: "provider.loginComplete", failed: "provider.loginFailed", cancelled: "provider.loginCancelled" };
	root.append(make("p", {}, t(status[flow.status] ?? "provider.loginFailed")));
	if (flow.status !== "pending") return;
	if (flow.event?.url) { const address = link(flow.event.url); if (address) { address.anchor.append(make("span", {}, t("provider.openLogin"))); remember(address.anchor); root.append(address.whole); } }
	if (flow.event?.code) root.append(make("p", {}, t("provider.deviceCode", { code: flow.event.code })));
	if (flow.prompt) {
		const prompt = flow.prompt;
		root.append(make("p", {}, said(prompt.message)));
		if (prompt.type === "select") {
			for (const option of prompt.options) root.append(remember(button(said(option.label), () => guarded(() => answerLogin(prompt.id, option.id)))));
		} else {
			if (loginPrompt !== prompt.id) { loginPrompt = prompt.id; loginField = make("input", { type: "password", autocomplete: "off", "aria-label": t("provider.loginAnswer"), maxlength: "8192" }); }
			set(loginField, "aria-label", t("provider.loginAnswer")); root.append(remember(loginField), btn("provider.continue", async () => { const value = loginField.value; loginField.value = ""; await answerLogin(prompt.id, value); }));
		}
	}
	root.append(btn("provider.cancelLogin", async () => {
		clearTimeout(poll); const own = ++generation;
		if (loginField) loginField.value = "";
		try { const next = await request("providers/login/cancel", { id: flow.id }); await observeLogin(next, own); }
		catch (cause) {
			// A failed request does not say whether the server cancelled or completed the login.
			if (own === generation && flow?.status === "pending") schedule(own);
			throw cause;
		}
	}));
}
export function drawProviders() {
	const root = $("provider-manager"); if (!root) return;
	const at = controls.indexOf(focused()); controls = [];
	root.replaceChildren(make("h3", {}, t("provider.title")));
	if (message) root.append(make("p", { class: "provider-status" }, message.said ? said(message.said) : t(message.key, message.params)));
	if (confirmation) root.append(btn("provider.confirm", async () => { const run = confirmation; confirmation = undefined; await run(); }), btn("provider.cancel", () => { confirmation = undefined; message = undefined; }));
	if (!listing) root.append(make("p", {}, t(hasKey() ? "provider.loading" : "provider.noKey")));
	else {
		if (draft) drawForm(root);
		else {
			root.append(btn("provider.add", () => begin()), btn("provider.refresh", refreshProviders));
			for (const provider of listing.custom ?? []) {
				const row = make("div", { class: "provider-row" }); row.append(make("strong", {}, provider.name), make("p", { class: "note" }, provider.baseUrl ?? ""), make("p", {}, t("provider.modelCount", { count: provider.models.length })), btn("provider.edit", () => begin(provider)), btn("provider.remove", () => remove(provider))); root.append(row);
			}
			for (const provider of listing.builtin ?? []) if (provider.stored && !provider.custom) {
				const name = catalog.find((p) => p.id === provider.id)?.name ?? provider.id;
				const row = make("div", { class: "provider-row" }); row.append(make("p", {}, t("provider.configured", { name })), btn("provider.edit", () => { begin(); Object.assign(draft, { id: provider.id }); }), btn("provider.remove", () => remove({ id: provider.id, name }))); root.append(row);
			}
		}
	}
	drawLogin(root);
	for (const control of controls) if (control.localName !== "a") set(control, "disabled", busy);
	if (at >= 0 && controls[at]) controls[at].focus();
}
onLanguageChange(drawProviders);
