// One strip per page, browser or desktop. The server owns the threads. Hiding a tab here
// neither ends a thread nor removes its row, notifications, or unsent text from the page.
import { markOf } from "/attention.js";
import { DRAFT, newDraftFolder } from "/composer.js";
import { action } from "/controls.js";
import { $, focused, icon, make, set } from "/dom.js";
import { canChooseDraft } from "/draft-profile.js";
import { onLanguageChange, t } from "/i18n.js";
import { labelOf, newSession } from "/panel.js";
import { openDraft, select, selectedThread } from "/threads.js";
import { nameOf } from "/triage.js";

let list, add, close;
let live = new Map();
const hidden = new Set();
// /new and /open can answer before attention lists the thread.
const unlisted = new Map();
let buttons = new Map();

export function conversationsChanged(threads, gone) {
	live = threads;
	for (const id of live.keys()) unlisted.delete(id);
	if (gone !== undefined) unlisted.delete(gone);
	for (const id of hidden) if (id !== DRAFT && !live.has(id) && !unlisted.has(id)) hidden.delete(id);
	draw();
}

export function conversationOpened(id, name) {
	if (!live.has(id)) unlisted.set(id, name);
	hidden.delete(id);
	draw(true);
}

// /end can also answer before the corresponding attention record.
export function conversationEnded(id) {
	unlisted.delete(id);
	if (live.has(id)) hidden.add(id);
	draw();
}

export function draftChanged(opened = false) {
	if (opened) hidden.delete(DRAFT);
	draw(opened);
}

function show(id) {
	if (id === selectedThread()) return;
	if (id === DRAFT) {
		const draft = newDraftFolder();
		return draft && openDraft(draft, false, false);
	}
	const thread = live.get(id);
	if (thread) return select(id, nameOf(thread));
	if (unlisted.has(id)) return select(id, unlisted.get(id));
}

function start() {
	if (selectedThread() === DRAFT && canChooseDraft()) { $("message").focus(); return; }
	const draft = newDraftFolder();
	if (draft && selectedThread() !== DRAFT) return openDraft(draft);
	newSession();
}

async function hide(id) {
	const ids = [...buttons.keys()];
	const index = ids.indexOf(id);
	if (index < 0 || (id === DRAFT && ids.length === 1)) return;
	const next = ids[index + 1] ?? ids[index - 1];
	hidden.add(id);
	if (id !== selectedThread()) draw();
	else if (next === undefined) start();
	else await show(next);
	(buttons.get(next) ?? buttons.get(selectedThread()) ?? add).focus();
}

// Move focus alone. Activating a tab with Enter or Space follows its stream and marks it seen.
function navigate(event, id) {
	if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
	const ids = [...buttons.keys()];
	const index = ids.indexOf(id);
	if (index < 0) return;
	let next;
	switch (event.key.toLowerCase()) {
		case "arrowright": next = (index + 1) % ids.length; break;
		case "arrowleft": next = (index + ids.length - 1) % ids.length; break;
		case "home": next = 0; break;
		case "end": next = ids.length - 1; break;
		case "delete": break;
		default: return;
	}
	event.preventDefault();
	event.stopPropagation();
	if (next === undefined) action(() => hide(id))();
	else buttons.get(ids[next]).focus();
}

function tab(id, selected, first, draft) {
	let node = buttons.get(id);
	if (!node) {
		node = make("button", { type: "button", role: "tab", "aria-controls": "conversation-panel" });
		node.onclick = action(() => show(id));
		node.onkeydown = (event) => navigate(event, id);
	}
	const entry = live.get(id);
	const label = id === DRAFT ? t("panel.draft") : entry?.title || nameOf(entry) || unlisted.get(id) || t("html.newSession");
	const mark = entry ? markOf(entry) : undefined;
	const folder = id === DRAFT ? draft.label : labelOf(entry?.folder);
	const title = [id === DRAFT ? t("panel.draftRow") : label, folder, mark?.text, entry?.linked ? t("tabs.linked") : ""].filter(Boolean).join(" · ");
	if (node.getAttribute("title") !== title) {
		set(node, "title", title);
		set(node, "aria-label", title);
		set(node, "class", `conversation-tab ${id === DRAFT ? "draft" : mark?.kind ?? "open"}`);
		node.replaceChildren(icon(id === DRAFT ? "compose" : mark?.sign ?? "ring"), make("span", {}, entry?.linked ? "↔ " + label : label));
	}
	set(node, "aria-selected", String(id === selected));
	set(node, "tabindex", id === first ? "0" : "-1");
	if (id === selected) {
		describe(close, id === DRAFT ? t("tabs.closeDraft") : t("tabs.close", { name: label }));
		close.onclick = action(() => hide(id));
	}
	return node;
}

function describe(button, title) {
	set(button, "title", title);
	set(button, "aria-label", title);
}

function draw(reveal = false) {
	if (!list) return;
	const draft = newDraftFolder();
	const ids = [...live.keys(), ...unlisted.keys()];
	if (draft) ids.push(DRAFT);
	const shown = ids.filter(id => !hidden.has(id));
	const selected = selectedThread();
	const first = shown.includes(selected) ? selected : shown[0];
	const previous = buttons;
	buttons = new Map(shown.map(id => [id, tab(id, selected, first, draft)]));
	// A change of status must leave keyboard focus and horizontal scrolling alone.
	if (previous.size !== buttons.size || [...previous.keys()].some((id, i) => shown[i] !== id)) {
		const active = focused();
		const hadFocus = [...previous.values()].includes(active);
		list.replaceChildren(...buttons.values());
		if (hadFocus) (active.isConnected ? active : buttons.get(first) ?? add).focus();
	}
	set(close, "hidden", !buttons.has(selected) || (selected === DRAFT && buttons.size === 1));
	if (reveal) buttons.get(selected)?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function wireConversationTabs() {
	list = make("div", { role: "tablist" });
	add = make("button", { type: "button", class: "conversation-new" });
	add.append(icon("plus"));
	add.onclick = action(start);
	close = make("button", { type: "button", class: "conversation-close" }, "×");
	$("conversation-tabs").replaceChildren(list, close, add);
	function translate() {
		set(list, "aria-label", t("tabs.conversations"));
		describe(add, t("html.newSession"));
		draw();
	}
	onLanguageChange(translate);
	translate();
}
