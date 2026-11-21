import { putText, visibleText, editableText, messageBlocks, withoutColours, childExitText } from "/text.js";

const $ = (id) => document.getElementById(id);
// The address the server prints carries a one-time code in its fragment, which never reaches
// HTTP. The browser writes that address to its history: the page takes the code out of the
// tab's URL at once, trades it for the key, and keeps the key in its memory alone. A reloaded
// page has no key, and is opened again at the next address the server prints.
let key = "";
const NO_KEY = "Cette page n’a pas de clé : une page rechargée la perd. Ouvrez la dernière adresse à usage unique que le serveur a affichée ; il en affiche une nouvelle chaque fois qu’une adresse a servi.";
let selected;
let controller;
let permissionCommand = "permissions";
let currentQuestion;
const statuses = new Map();
const drafts = new Map();
const editorRequests = new Set();

async function api(route, data = {}, signal) {
	const response = await fetch(`/api/${route}`, { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json", "X-Pi-Claw-Key": key }, body: JSON.stringify(data), signal, cache: "no-store" });
	if (!response.ok) throw new Error((await response.json()).error ?? "Requête refusée.");
	return response;
}
function error(cause) { putText($("error"), cause.message ?? cause); }
/** The code of the tab's address, taken out of the address before anything else is done. */
function codeOfTheAddress() {
	const code = location.hash.slice(1);
	if (code) history.replaceState(null, "", location.pathname);
	return code;
}
/** The key, for a one-time code. */
async function open(code) {
	const response = await fetch("/api/key", { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), cache: "no-store" });
	if (!response.ok) throw new Error((await response.json()).error ?? "Requête refusée.");
	({ key } = await response.json());
}
function action(run) { return () => { putText($("error"), ""); Promise.resolve().then(run).catch(error); }; }
function button(label, run) { const node = putText(document.createElement("button"), label); node.type = "button"; node.onclick = action(run); return node; }
function enabled(value) { for (const id of ["permissions", "end", "message", "send", "abort"]) $(id).disabled = !value; }

async function list() {
	const { threads } = await (await api("threads")).json();
	$("threads").replaceChildren(...threads.map((thread) => {
		const node = button(`${thread.name}${thread.questions ? " · question" : ""}${thread.exited ? " · terminé" : ""}`, () => select(thread.id, thread.name));
		node.setAttribute("aria-current", String(thread.id === selected)); return node;
	}));
}

function drawMessage(message, target = $("messages")) {
	const article = document.createElement("article");
	const labels = { user: "Vous", assistant: "Assistant", toolResult: "Résultat de l’outil", custom: "Information" };
	const blocks = messageBlocks(message).map((block) => { const node = putText(document.createElement("pre"), block.text); if (block.call) node.className = "call"; return node; });
	article.append(putText(document.createElement("strong"), labels[message?.role] ?? "Message"), ...blocks);
	target.append(article);
}

function dialogs(queue) {
	const request = queue[0];
	// Heartbeats and updates do not discard an answer the user is typing.
	if (request && request.id === currentQuestion?.id) return;
	currentQuestion = request;
	$("question").replaceChildren(); $("question").hidden = !request;
	if (!request) return;
	const thread = selected;
	const answer = async (fields) => {
		await api("answer", { thread, response: { type: "extension_ui_response", id: request.id, ...fields } });
		await list();
	};
	$("question").append(putText(document.createElement("h3"), request.title));
	if (request.message) $("question").append(putText(document.createElement("pre"), request.message));
	const choices = document.createElement("div"); choices.className = "actions";
	if (request.method === "select") for (const option of request.options) choices.append(button(option, () => answer({ value: option })));
	else if (request.method === "confirm") choices.append(button("Confirmer", () => answer({ confirmed: true })), button("Refuser", () => answer({ confirmed: false })));
	else {
		const input = document.createElement(request.method === "editor" ? "textarea" : "input");
		input.value = editableText(request.prefill ?? ""); input.placeholder = visibleText(request.placeholder ?? "Votre réponse"); input.setAttribute("aria-label", "Votre réponse");
		$("question").append(input); choices.append(button("Valider", () => answer({ value: input.value })));
	}
	choices.append(button("Annuler", () => answer({ cancelled: true })));
	$("question").append(choices);
}

function event(record) {
	if (record.type === "snapshot") {
		$("messages").replaceChildren(); $("active").replaceChildren(); $("status").replaceChildren(); statuses.clear(); currentQuestion = undefined;
		permissionCommand = record.permissionCommand;
		for (const item of record.events) event(item);
		if (record.active) event(record.active);
		dialogs(record.dialogs); enabled(!record.exited); $("end").disabled = false;
		if (record.truncated) putText($("connection"), "Connecté · seuls les messages récents sont conservés.");
		if (record.exited) putText($("connection"), childExitText(record.code, record.signal));
		return;
	}
	if (record.type === "dialogs") { dialogs(record.dialogs); void list().catch(error); return; }
	if (record.type === "child_exit" || record.type === "agent_settled" || (record.type === "record_skipped" && record.recordType === "message_end")) $("active").replaceChildren();
	if (record.type === "child_exit") { enabled(false); $("end").disabled = false; putText($("connection"), childExitText(record.code, record.signal)); return; }
	if (record.type === "message_end") { $("active").replaceChildren(); drawMessage(record.message); }
	if (record.type === "record_skipped") drawMessage({ role: "custom", content: record.refused ? `Pi a posé une question trop longue pour cette page (${record.length} caractères) : elle a été refusée.` : `Pi a écrit un enregistrement trop long pour cette page (${record.length} caractères) : il n’est pas affiché.` });
	if (record.type === "assistant_preview") {
		const active = $("active");
		active.replaceChildren();
		const content = record.blocks.map((text) => ({ type: "text", text }));
		if (record.limit) content.push({ type: "text", text: record.limit === "truncated" ? "Aperçu tronqué." : "Aperçu incomplet." });
		if (content.length) drawMessage({ role: "assistant", content }, active);
	}
	if (record.type !== "extension_ui_request") return;
	if (record.method === "notify") drawMessage({ role: "custom", content: record.message });
	if (record.method === "setTitle") putText($("heading"), record.title);
	if (record.method === "set_editor_text" && !editorRequests.has(`${selected}:${record.id}`)) {
		editorRequests.add(`${selected}:${record.id}`);
		$("message").value = editableText(record.text); drafts.set(selected, $("message").value);
	}
	if (record.method === "setStatus" || record.method === "setWidget") {
		const id = `${record.method}:${record.statusKey ?? record.widgetKey}`;
		statuses.set(id, withoutColours(record.statusText ?? record.widgetLines?.join("\n") ?? ""));
		$("status").replaceChildren(...[...statuses.values()].map((text) => putText(document.createElement("pre"), text)));
	}
}

async function select(id, name) {
	controller?.abort(); controller = new AbortController(); const signal = controller.signal;
	if (selected) drafts.set(selected, $("message").value);
	$("active").replaceChildren();
	selected = id; currentQuestion = undefined; $("message").value = drafts.get(id) ?? ""; $("question").hidden = true;
	putText($("heading"), name); enabled(false); await list();
	void (async () => {
		while (!signal.aborted) {
			try {
				putText($("connection"), "Connexion au fil…");
				const response = await api("events", { thread: id }, signal);
				putText($("connection"), "Connecté à ce fil");
				const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
				let buffer = "";
				while (!signal.aborted) {
					const { value, done } = await reader.read(); if (done) break;
					buffer += value;
					let end;
					while ((end = buffer.indexOf("\n")) !== -1) { const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!signal.aborted) event(JSON.parse(line)); }
				}
			} catch (cause) { if (signal.aborted) return; error(cause); }
			if (signal.aborted) return;
			enabled(false); putText($("connection"), "Connexion interrompue · nouvelle tentative…");
			await new Promise((resolve) => setTimeout(resolve, 1500));
		}
	})();
}

$("message").oninput = () => { if (selected) drafts.set(selected, $("message").value); };
$("new").onclick = action(async () => { $("new").disabled = true; try { const thread = await (await api("new")).json(); await select(thread.id, thread.name); } finally { $("new").disabled = false; } });
$("end").onclick = action(async () => { const id = selected; await api("end", { thread: id }); if (selected === id) { controller?.abort(); drafts.delete(id); selected = undefined; $("active").replaceChildren(); enabled(false); dialogs([]); putText($("connection"), "Fil terminé."); } await list(); });
$("permissions").onclick = action(() => api("command", { thread: selected, command: { type: "prompt", message: `/${permissionCommand}` } }));
$("abort").onclick = action(() => api("command", { thread: selected, command: { type: "abort" } }));
$("composer").onsubmit = (submit) => {
	submit.preventDefault();
	const thread = selected; const message = $("message").value;
	if (!message.trim()) return;
	$("send").disabled = true;
	void api("command", { thread, command: { type: "prompt", message } }).then(() => { if (selected === thread && $("message").value === message) { $("message").value = ""; drafts.set(thread, ""); } }).catch(error).finally(() => { if (selected === thread) $("send").disabled = false; });
};
/** Trades a code; a page that had no key yet then lists the threads. */
function begin(code) {
	const first = !key;
	void open(code).then(async () => {
		if (!first) return;
		$("new").disabled = false; await list();
		putText($("connection"), "Serveur local prêt · choisissez ou créez un fil.");
	}).catch((cause) => { if (!key) putText($("connection"), NO_KEY); error(cause); });
}
// An address opened in the tab that holds the page changes its fragment alone: the page is not
// loaded again, and takes the code from there.
addEventListener("hashchange", () => { const code = codeOfTheAddress(); if (code) begin(code); });
enabled(false); $("new").disabled = true;
const opening = codeOfTheAddress();
if (opening) begin(opening); else putText($("connection"), NO_KEY);
