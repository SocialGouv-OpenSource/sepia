// The composer of the selected thread: its draft and the images it carries, the keys that send,
// interrupt and recall, and the sending itself.
//
// Enter sends and Shift+Enter starts a new line. During a run, Enter sends a message pi
// delivers once the current turn is over (`steer`), Alt+Enter one it delivers once the run would
// end (`followUp`): pi queues it, or starts a run with it, as the run stands when it comes, so
// that a message sent as a run ends is not lost. Out of a run a message is a plain prompt.
// Escape interrupts the run, unless a question waits: interrupting cancels every question, and no
// key of the composer answers one. Up on an empty composer gives back the last text sent to the
// thread. An image is pasted or dropped on the composer; in the desktop application's window, an
// image of the file manager dropped there, or of the clipboard pasted there, which WebKitGTK does not
// hand the page, comes from the window's own handlers (desktop.js, brought). A link dropped on it is
// refused and said; a file or an address dropped anywhere else is refused, since the browser would
// open it in place of the page, which would lose its key. An `@` typed at
// the start of a word offers the paths the thread has already shown (mentions.js): Up and Down
// choose, Enter or Tab writes the one chosen as text, a click too. While the list is on screen,
// Escape closes it and interrupts nothing, and Enter writes the one chosen as text, or sends the
// message as typed when it writes none (the name typed whole, or nothing offered).
import { studioDraft, studioScope } from "/studio-data.js";
import { closeShortcuts, offerShortcuts, shortcutKey } from "/studio-shortcuts.js";
import { onLanguage, onLanguageChange, said as drawn, t } from "/i18n.js";
import { api } from "/api.js";
import { action, button, connectionSays, copyButton, enableDraftSettings, error } from "/controls.js";
import { draftChanged } from "/conversation-tabs.js";
import { closePicker, settingsFor } from "/settings.js";
import { hasQuestion } from "/dialogs.js";
import { $, make, set } from "/dom.js";
import { activateDraft, newProfileChoice } from "/draft-profile.js";
import { imageOf, isImage, MAX_IMAGES } from "/images.js";
import { closePaths, completes, completesChoice, forgetPaths, mentionAt, mentionOf, moveChoice, offerPaths, offersAPath, pathsShown } from "/mentions.js";
import { editableText, putCode, putText } from "/text.js";
import { askConfirmation, draftChoice } from "/folders.js";
import { brought, DESKTOP } from "/desktop.js";
import { choose, entryOf, openDraft, openThread, provisionalWriting, select, startThread, waitsOnAQuestion, writing } from "/threads.js";
import { nameOf } from "/triage.js";
import { isShortcut, queueOnEnter, setQueueOnEnter, newline, setNewline } from "/keys.js";

/** The id the composer writes to while a new session is a draft: no thread holds it before its first send. */
export const DRAFT = "draft";

/** What the line under the composer says of its keys, out of a run and during one. */
export let KEYS;
onLanguage(() => { KEYS = Object.freeze({
	idle: t("composer.keysIdle"),
	running: t("composer.keysRunning"),
}); });
/** What the main button of the composer says: it sends out of a run, and orients the run during one. */
export let SEND;
onLanguage(() => { SEND = Object.freeze({ idle: t("html.send"), running: t("composer.steer") }); });
/** Why Escape interrupts nothing while a question waits. */
export let QUESTION_WAITS;
onLanguage(() => { QUESTION_WAITS = t("composer.questionWaits"); });

/** Why a send is refused while the one before it from the same draft has not been answered: the same text would go twice. */
export let SENDING;
onLanguage(() => { SENDING = t("composer.sending"); });
/** What the composer says while a draft's first send makes its thread, and why a second send from it waits. */
export let STARTING;
onLanguage(() => { STARTING = t("composer.starting"); });

/**
 * How many drafts may hold a send under way or one that did not end well, the drafts kept apart
 * included (`aside`): past it a send is refused, saying why, and nothing is ever dropped to make room.
 */
export const OPEN_SENDS = 8;
/** Retirement evidence is local to each pending creation, bounded even under thread churn. */
export const CREATION_RETIREMENTS = 256;
/**
 * The times of a send, in milliseconds. `late`: from its start, the composer says how long it has
 * waited. `making`: the bound of a first send's `/api/new`, past the server's own (the start of a
 * child and its proof, `requestMs` of child.ts, 60 s). `command`: the bound of a send's
 * `/api/command`, past the server's own (`commandMs`, 60 s), which does not run while the
 * attention stream says a question of the thread waits (`waitsOnAQuestion`), as the server's does
 * not; `again`: how soon a bound reached while a question waits is looked at again. Past a bound the
 * page stops waiting (the request is aborted), and says how far the send went.
 */
export const SEND_TIMES = { late: 10_000, making: 90_000, command: 75_000, again: 5_000 };

/**
 * A draft: what the composer writes in one place. `home` is where it belongs — a live thread
 * (`thread`, with its id), the new session (`new`, until its first send makes a thread), or a thread
 * gone (`gone`, with the attention stream's entry of it): never sent from there. `textRevision` moves
 * at every edit of its text, the images are told apart by identity; `send` is its send under way,
 * `outcome` what the last one came to when it is worth saying, until the next send; `retry` the name
 * of a send whose answer is not known, which the same text sends again under (`idFor`); `folder` the
 * folder a new session's draft starts in; `order` when it last changed in a way the strip of the
 * drafts kept apart says; `dismissed` a thread's draft the user took off that strip.
 */
function newDraft(home) {
	return { home, studioKey: {}, text: "", images: [], preparing: 0, textRevision: 0, send: undefined, outcome: undefined, retry: undefined, folder: undefined, order: 0, dismissed: false };
}
/** The draft of each live thread. */
const byThread = new Map();
/** The new session's draft: what « Nouvelle session » opens. */
let fresh;
/** Drafts outside their usual slot: a displaced new draft, a gone thread's, or an alternate draft of a thread listed before its creation response. */
const loose = new Set();
/** The draft the composer shows; the field writes to it, and to nothing else. */
let onScreen;

/** The folder the draft tab can return to. A first send left running in the background
 * belongs to its own future thread. Opening a new draft then starts in the current folder. */
export function newDraftFolder() {
	if (!fresh) return;
	if (fresh === onScreen) return draftChoice();
	if (!fresh.send) return fresh.folder;
}

/** Every send under way. */
const pending = new Set();
/** The last text each thread took, which Up gives back. */
const sent = new Map();
let running = false;
let stamp = 0;

/** Whether a draft holds anything: text, an image, one being made. */
const hasContent = (draft) => draft.text !== "" || draft.images.length > 0 || draft.preparing > 0;
/** Whether the last send of a draft did not end well: not sent, or sent with no answer. */
const unresolved = (draft) => draft.outcome?.kind === "unsent" || draft.outcome?.kind === "uncertain";
const retained = (draft) => hasContent(draft) || draft.send !== undefined || unresolved(draft);
/** A draft changed in a way the strip of the drafts kept apart says: first there, and on it again if the user had taken it off. */
function touch(draft) { draft.order = ++stamp; draft.dismissed = false; }

/**
 * Whether a draft is kept apart, on the strip « Envois en suspens » (`#aside`): every draft not on
 * screen whose content or send the user could otherwise not find. A thread's draft is found in its
 * thread: it is on the strip while its send is late, or its last one did not end well, until the user
 * takes it off. An alternate thread draft stays on the strip while it holds content, a send or an unresolved outcome, since
 * the thread's slot holds another draft. The new session's draft is found by « Nouvelle session ». Any other — a new
 * session's draft whose first send goes on, or was set aside, a thread gone's — is on it as long as
 * it holds anything or an unresolved send, even if its editable content was cleared meanwhile.
 */
function keptApart(draft) {
	if (draft === onScreen) return false;
	if (draft.home.kind === "thread") return loose.has(draft) ? retained(draft) : !draft.dismissed && (draft.send?.late === true || unresolved(draft));
	// Clearing the editable text does not acknowledge the result of an earlier send.
	return retained(draft);
}
/** The drafts kept apart, the latest changed first. */
function aside() {
	return [...new Set([...byThread.values(), ...loose])].filter(keptApart).sort((a, b) => b.order - a.order);
}
/** How many drafts hold a send under way or are kept apart: OPEN_SENDS at most before a send is refused. */
function openCount() { return new Set([...[...pending].map((send) => send.draft), ...aside()]).size; }

export function preferQueue(value) {
	setQueueOnEnter(value);
	showKeys();
}

export function studioEnter(value) {
	setNewline(value === "newline");
	showKeys();
}

/** A widget writes into the visible draft without erasing any existing text
 * or passing its contents back to the widget. No keyboard events or send. */
export function appendStudioDraft(text, position = "append", suffix = "", design) {
	const field = $("message");
	if (!onScreen || field.disabled || !text.trim() || /^\s*\//.test(text)) return false;
	const current = field.value, before = editableText(text), gap = current ? "\n\n" : "";
	let next, start, end;
	if (position === "wrap" || position === "caret") {
		const left = field.selectionStart, right = position === "wrap" ? field.selectionEnd : left;
		next = current.slice(0, left) + before + current.slice(left, right) +
			(position === "wrap" ? editableText(suffix) : "") + current.slice(right);
		start = left + before.length;
		end = right + before.length;
	} else if (position === "prepend") {
		next = before + gap + current;
		start = end = before.length + gap.length;
	} else {
		next = current + gap + before;
		start = end = next.length;
	}
	if (next.length > 120000 || /^\s*\//.test(next)) return false;
	field.value = next;
	field.setSelectionRange(start, end);
	if (design) {
		onScreen.design = design;
		showDesign();
	}
	typed(false);
	field.focus();
	return true;
}

// A component may receive only an explicit selection on a named user click.
// Keep the original text, surrounding draft and undo on this side of the
// worker boundary. A late reply or a stale button cannot edit a newer draft.
let selectionRequest;
export function clearStudioSelection(owner) {
	if (!selectionRequest || owner && selectionRequest.owner !== owner) return;
	selectionRequest = undefined;
	$("studio-selection").replaceChildren();
}
export function studioSelection(owner) {
	const field = $("message"), draft = onScreen;
	const start = field.selectionStart, end = field.selectionEnd;
	if (!draft || draft.send || field.disabled || start >= end || end - start > 4000) return;
	const before = field.value, text = before.slice(start, end);
	const revision = draft.textRevision;
	clearStudioSelection();
	const request = { owner };
	selectionRequest = request;
	const region = $("studio-selection");
	const current = () => selectionRequest === request && draft === onScreen && !draft.send && !field.disabled &&
		draft.textRevision === revision && field.value === before && start === field.selectionStart && end === field.selectionEnd;
	const cancel = () => { if (selectionRequest === request) clearStudioSelection(); };
	const stale = () => { cancel(); throw new Error(t("studio.selectionStale")); };
	const replace = (value, length) => {
		field.value = value;
		field.setSelectionRange(start, start + length);
		typed(false);
		field.focus();
	};
	return {
		text, cancel, current,
		review(after) {
			if (!current()) return false;
			const next = before.slice(0, start) + after + before.slice(end);
			if (next.length > 120000 || /^\s*\//.test(next) || editableText(after) !== after) return false;
			const confirm = button(t("studio.selectionReplace"), () => {
				if (!current()) return stale();
				replace(next, after.length);
				const applied = draft.textRevision;
				selectionRequest = request;
				const undo = button(t("studio.selectionUndo"), () => {
					if (selectionRequest !== request || draft !== onScreen || draft.send || field.disabled ||
						applied !== draft.textRevision || field.value !== next) return stale();
					replace(before, text.length);
				});
				region.replaceChildren(make("span", {}, t("studio.selectionDone")), undo, button(t("studio.close"), cancel));
			});
			set(confirm, "class", "primary");
			const side = (title, value) => {
				const node = make("div", { class: "sc-comparison" });
				node.append(make("strong", {}, title), putCode(make("pre"), value));
				return node;
			};
			region.replaceChildren(side(t("studio.selectionBefore"), text), side(t("studio.selectionAfter"), after),
				confirm, button(t("studio.selectionCancel"), cancel));
			region.scrollIntoView?.({ block: "nearest" });
			return true;
		},
	};
}

// This attachment is for the host only. It never enters promptOf(), history
// of sent messages, images, or the worker process. The user can detach it.
export function detachDesign() {
	if (onScreen) delete onScreen.design;
	showDesign();
}
function showDesign() {
	const region = $("studio-context"), draft = onScreen;
	region.replaceChildren();
	if (!draft?.design) return;
	const detach = button(t("studio.detach"), () => { if (draft === onScreen) detachDesign(); });
	set(detach, "disabled", draft.send?.design === draft.design);
	region.append(make("span", {}, t("studio.attached")), detach);
}

function showKeys() {
	putText($("keys"), newline ? t("studio.newlineHint") : running ? queueOnEnter ? t("composer.queueFirst") : KEYS.running : KEYS.idle);
	putText($("send-label"), running ? SEND.running : SEND.idle);
}

/** An image of a draft: its canvas, what it is, and « Retirer », which takes it out of the draft. */
function imageItem(draft, image, drawn) {
	const item = make("div", { class: "image" });
	item.append(image.canvas, make("span", { class: "note" }, `${image.mimeType === "image/png" ? "PNG" : "JPEG"} · ${image.width} × ${image.height} · ${t("unit.kib", { size: Math.ceil((image.data.length * 3) / 4 / 1024) })}`), button(t("composer.remove"), () => {
		draft.images = draft.images.filter((kept) => kept !== image);
		drawn();
	}));
	return item;
}

/** The images of the draft on screen, each its own canvas, and a word while one is made. */
function showImages() {
	showDesign();
	const draft = onScreen;
	studioDraft(draft?.text ?? "", draft?.images.length ?? 0);
	$("images").replaceChildren(...(draft?.images ?? []).map((image) => imageItem(draft, image, showImages)));
	if (draft?.preparing > 0) $("images").append(make("p", { class: "note" }, t("composer.preparing")));
}

/** What a send's outcome says of why: the server's words, or the page's own. */
const reasonOf = (outcome) => (outcome.said !== undefined ? drawn(outcome.said) : t(outcome.why));
/** How long a send has gone, in whole seconds. */
const secondsOf = (send) => Math.floor((Date.now() - send.startedAt) / 1000);

/** What the composer says of a draft's send: under way (its thread being made, or late), or what the last one came to. */
function stateOf(draft) {
	const send = draft?.send;
	if (send !== undefined) {
		if (send.stage === "making") return send.late ? t("composer.startLate", { seconds: secondsOf(send) }) : STARTING;
		return send.late ? t("composer.sendLate", { seconds: secondsOf(send) }) : "";
	}
	const outcome = draft?.outcome;
	if (outcome === undefined) return "";
	if (outcome.kind === "changed") return t("composer.changedMeanwhile");
	return t(outcome.kind === "unsent" ? "composer.unsent" : "composer.uncertain", { reason: reasonOf(outcome) });
}

/** Where a draft kept apart was going: its thread, the new session in its folder, or a thread gone. */
function whereOf(draft) {
	if (draft.home.kind === "thread") return t("aside.toThread", { name: nameOf(entryOf(draft.home.id)) });
	if (draft.home.kind === "gone") return t("aside.gone", { name: nameOf(draft.home.entry) });
	return t("aside.toNew", { folder: draft.folder?.label ?? "" });
}

/** What the strip says of a draft kept apart: its send under way, what its last one came to, or that it was set aside. */
function asideStateOf(draft) {
	if (draft.send !== undefined) return t(draft.send.stage === "making" ? "aside.making" : "aside.sending", { seconds: secondsOf(draft.send) });
	if (draft.outcome?.kind === "unsent") return t("aside.unsent", { reason: reasonOf(draft.outcome) });
	if (draft.outcome?.kind === "uncertain") return t("aside.uncertain", { reason: reasonOf(draft.outcome) });
	return t(draft.home.kind === "gone" ? "aside.goneKept" : "aside.setAside");
}

/**
 * The strip of the drafts kept apart, above the field, on every screen; hidden when it holds none.
 * Each draft: the first line of its text, its images (a thread gone's drawn, to be seen and taken
 * out), where it was going, its state, and what may be done: « Ouvrir » its thread, « Reprendre » a
 * new session's draft, « Copier » its text, « Retirer » once no send of it is under way.
 */
function drawAside() {
	const drafts = aside();
	const strip = $("aside");
	set(strip, "hidden", drafts.length === 0);
	if (drafts.length === 0) { strip.replaceChildren(); return; }
	const list = make("ul", { class: "sends" });
	for (const draft of drafts) {
		const line = draft.text.split("\n")[0];
		const shown = line.length > 80 ? `${line.slice(0, 80)}…` : line;
		const item = make("li", { class: "send" });
		item.append(make("p", { class: "first" }, shown), make("p", { class: "note" }, [whereOf(draft), draft.images.length > 0 ? t("aside.images", { count: draft.images.length }) : "", asideStateOf(draft)].filter((part) => part !== "").join(" · ")));
		if (draft.home.kind === "gone" && draft.images.length > 0) {
			const images = make("div", { class: "images" });
			images.append(...draft.images.map((image) => imageItem(draft, image, drawSending)));
			item.append(images);
		}
		const actions = make("div", { class: "actions" });
		if (draft.home.kind === "thread") actions.append(linkish(t("aside.open"), () => openKept(draft)));
		if (draft.home.kind === "new" && draft.send === undefined) actions.append(linkish(t("aside.resume"), () => resume(draft)));
		if (draft.text !== "") actions.append(copyButton(draft.text));
		if (draft.send === undefined) actions.append(linkish(t("aside.remove"), () => takeOff(draft)));
		item.append(actions);
		list.append(item);
	}
	strip.replaceChildren(make("p", { class: "note" }, t("aside.title", { count: drafts.length })), list);
}
const linkish = (label, run) => { const node = button(label, run); set(node, "class", "linkish"); return node; };

/** What the composer says of the send of the draft on screen, and the strip of the drafts kept apart. */
function drawSending() {
	for (const draft of loose) if (!retained(draft)) loose.delete(draft);
	const state = stateOf(onScreen);
	// The line holds nothing while there is nothing to say, and is not drawn then (style.css).
	putText($("send-state"), state);
	drawAside();
	if (onScreen?.home.kind === "gone") sayLeft();
}

/** The seconds a late send has gone, said again (threads.js, every RETOLD). */
export function retellSends() { drawSending(); }

/**
 * The composer now shows the draft of `id` — a thread's, the new session's (`DRAFT`), or none.
 * The draft it showed before stays what it is: a thread's in its thread, the new session's in
 * « Nouvelle session », the folder of the draft on screen kept with it; any other is kept apart
 * (`aside`). A new session's draft whose first send goes on is another draft from the one
 * « Nouvelle session » opens next: that one is new, empty.
 */
export function composeFor(id) {
	clearStudioSelection();
	const before = onScreen;
	if (before?.home.kind === "new") before.folder = draftChoice() ?? before.folder;
	if (id === undefined) onScreen = undefined;
	else if (id === DRAFT) {
		if (fresh === undefined || fresh.send !== undefined) {
			if (fresh !== undefined) { loose.add(fresh); touch(fresh); }
			fresh = newDraft({ kind: "new" });
		}
		onScreen = fresh;
	} else {
		if (!byThread.has(id)) byThread.set(id, newDraft({ kind: "thread", id, entry: undefined }));
		onScreen = byThread.get(id);
	}
	activateDraft(onScreen);
	closeShortcuts();
	running = false;
	forgetPaths();
	$("message").value = onScreen?.text ?? "";
	showImages();
	// Render thread-local controls only once this draft's counts are ready.
	studioScope(onScreen?.studioKey);
	showKeys();
	drawSending();
}

/**
 * A thread gone from the server that the composer does not show, or one the user ended: its draft
 * belongs to no thread any more, and is kept apart while it holds anything or a send (a thread
 * gone's: copied, its images seen, never sent). `entry` is the thread as the attention stream said
 * it last, for its name.
 */
export function threadGone(id, entry) {
	sent.delete(id);
	looseGone(id, entry);
	const draft = byThread.get(id);
	if (draft === undefined) return;
	byThread.delete(id);
	draft.home = { kind: "gone", id, entry: entry ?? draft.home.entry };
	// A draft that holds nothing goes with its thread: a send under way leaves its text in it.
	if (retained(draft)) { loose.add(draft); touch(draft); }
	if (draft === onScreen) composeFor(undefined);
	else drawSending();
}

/**
 * The thread on screen gone from the server: what the composer holds there — its text, its images,
 * a send under way — stays in it, to be selected and copied; nothing sends it, and no other draft
 * takes it. Whether anything stayed: a draft that holds nothing and no send is let go.
 */
export function leftBehind(id, entry) {
	sent.delete(id);
	looseGone(id, entry);
	const draft = byThread.get(id);
	byThread.delete(id);
	if (draft === undefined) { composeFor(undefined); return false; }
	draft.home = { kind: "gone", id, entry };
	if (!retained(draft)) { composeFor(undefined); return false; }
	loose.add(draft);
	touch(draft);
	closeShortcuts();
	running = false;
	forgetPaths();
	showImages();
	showKeys();
	drawSending();
	return true;
}

/** Every alternate draft follows the same thread's disappearance as the draft in its composer. */
function looseGone(id, entry) {
	for (const sending of pending) if (sending.retired !== undefined) {
		if (sending.retired.size < CREATION_RETIREMENTS || sending.retired.has(id)) sending.retired.set(id, entry);
		else sending.retirementOverflow = true;
	}
	for (const draft of loose) if (draft.home.kind === "thread" && draft.home.id === id) {
		draft.home = { kind: "gone", id, entry: entry ?? draft.home.entry };
		touch(draft);
	}
}

/** What the line under the bar says of a thread gone whose draft is on screen: a send to it under way, or of unknown fate; what stays; nothing. */
const goneSays = (draft) => (draft.send !== undefined || draft.outcome?.kind === "uncertain" ? "threads.goneSending" : hasContent(draft) ? "threads.goneKept" : "threads.goneElsewhere");
/** The line under the bar, for the draft of a thread gone on screen, said anew as its send settles. */
export function sayLeft() {
	const draft = onScreen;
	if (draft?.home.kind === "gone") connectionSays(() => t(goneSays(draft)));
}

/** Whether a run goes in the selected thread, as its records say. */
export function runningIs(value) {
	running = value === true;
	showKeys();
}

/** The mention the caret ends, if any: none while text is selected. */
function mentionHere() {
	const message = $("message");
	return message.selectionStart === message.selectionEnd ? mentionAt(message.value, message.selectionStart) : undefined;
}

/**
 * The paths offered for the mention the caret ends, if any. A list opens on what the user types
 * alone (`opening`); any other change of the text follows the list it finds open, or closes it.
 */
function follow(opening) {
	closeShortcuts();
	const mention = mentionHere();
	if (mention !== undefined && (opening || pathsShown())) offerPaths(mention, write);
	else closePaths();
}

function writeSnippet(start, end, { text, suffix }) {
	const field = $("message");
	if (!onScreen || onScreen.send || field.disabled) return;
	const before = editableText(text), after = editableText(suffix);
	const next = field.value.slice(0, start) + before + after + field.value.slice(end);
	if (!before.trim() || /^\s*\//.test(before) || /^\s*\//.test(next) || next.length > 120000)
		throw new Error(t("studio.cannotInsert"));
	field.value = next;
	field.setSelectionRange(start + before.length, start + before.length);
	keepDraft();
	field.focus();
}

/**
 * Writes a name in the place of the mention it completes, as the mention pi's own editor writes,
 * a space after it, and puts the caret after that space.
 */
function write(name, { start, end }) {
	const message = $("message");
	// A composer that takes no input, its thread's process ended or its stream cut, is written nothing.
	if (message.disabled) {
		closePaths();
		return;
	}
	const text = message.value;
	const mention = mentionOf(name);
	const after = text.slice(end);
	message.value = `${text.slice(0, start)}${mention}${after.startsWith(" ") ? "" : " "}${after}`;
	const caret = start + mention.length + 1;
	message.setSelectionRange(caret, caret);
	message.focus();
	keepDraft();
}

/** The composer's text is an edit of the draft on screen: its text revision moves, whatever the text. */
function keep() {
	clearStudioSelection();
	if (onScreen === undefined) return;
	onScreen.text = $("message").value;
	if (onScreen.design && !onScreen.text.trim()) detachDesign();
	studioDraft(onScreen.text, onScreen.images.length);
	onScreen.textRevision++;
}

/** The draft of the selected thread, kept as it is typed, a choice of the user's (threads.js); an `@` being typed offers the paths seen. */
export function typed(fromInput = true) {
	writing();
	keep();
	follow(true);
	if (fromInput && !pathsShown() && onScreen && !onScreen.send) offerShortcuts(writeSnippet);
}

/** The draft of the selected thread, kept after a change the user did not type. */
export function keepDraft() {
	keep();
	follow(false);
}

/** A text an extension puts in the composer (`set_editor_text`), a tab kept as a tab. */
export function putDraft(text) {
	$("message").value = editableText(text);
	keepDraft();
}

/** The prompt pi is sent: the message and its images. */
function promptOf(message, images) {
	const command = { type: "prompt", message };
	if (images.length > 0) command.images = images.map(({ mimeType, data }) => ({ type: "image", data, mimeType }));
	return command;
}

/** A name for a send, made by the page: 22 characters of base64url, 16 random bytes. */
function newSendId() {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** Whether two lists hold the same images, in the same order. */
const sameImages = (a, b) => a.length === b.length && a.every((image, at) => image === b[at]);
/**
 * The name of a send from a draft: the name of its send whose answer is not known when the same
 * text and images go to the same thread again — the server answers it as it answered that one, and
 * never writes it to pi twice — else a new one.
 */
function idFor(draft, images) {
	const retry = draft.retry;
	if (retry !== undefined && retry.textRevision === draft.textRevision && sameImages(retry.images, images)) return retry.id;
	return newSendId();
}

/**
 * Sends the composer's message, its images with it, from the draft on screen: a new session's
 * draft makes its thread first (`firstSend`); a thread's draft is sent to its thread, during a run as
 * `behavior` says (`steer` or `followUp`), otherwise as a plain prompt. The send is bound to the
 * draft and to the revision of its text: once pi took it, the images sent leave that draft, and its
 * text too when it was not edited since; a send that did not end well takes nothing out of it.
 */
export function send(behavior) {
	closeShortcuts();
	const draft = onScreen;
	if (draft === undefined) return;
	const message = $("message").value;
	// The field is the draft's text: what a program put there without an input event is what is sent, and what the draft holds.
	draft.text = message;
	const images = [...draft.images];
	if (draft.preparing > 0) throw new Error(t("composer.imagePreparing"));
	if (!message.trim()) {
		if (images.length > 0) throw new Error(t("composer.textWithImage"));
		return;
	}
	if (draft.home.kind === "gone") throw new Error(t(goneSays(draft)));
	if (draft.send !== undefined) throw new Error(draft.send.stage === "making" ? STARTING : SENDING);
	const chosen = draft.home.kind === "new" ? draftChoice() : undefined;
	if (chosen === null) throw new Error(t("composer.chooseFolder"));
	if (openCount() >= OPEN_SENDS) throw new Error(t("composer.tooManyOpen", { max: OPEN_SENDS }));
	const thread = draft.home.kind === "thread" ? draft.home.id : undefined;
	const sending = { draft, textRevision: draft.textRevision, text: message, images, id: idFor(draft, images), stage: draft.home.kind === "new" ? "making" : "sending", startedAt: Date.now(), late: false, timedOut: false, abort: new AbortController(), timers: [], lateTimer: undefined };
	if (thread !== undefined && running) sending.behavior = behavior;
	if (draft.design) sending.design = draft.design;
	clearStudioSelection();
	// The send is the draft's from now: a second one from it waits, whatever comes between.
	draft.send = sending;
	if (sending.design) showDesign();
	draft.outcome = undefined;
	pending.add(sending);
	sending.lateTimer = setTimeout(() => { sending.late = true; if (keptApart(draft)) touch(draft); drawSending(); }, SEND_TIMES.late);
	sending.lateTimer?.unref?.();
	drawSending();
	if (thread === undefined) { draft.folder = chosen; void firstSend(sending, chosen); return; }
	void deliver(sending, thread);
}

/**
 * Bounds a step of a send: past `limit` the page stops waiting for it. For a command, the bound
 * does not run while the attention stream says a question of its thread waits. The bound of the
 * step before goes: each step has its own.
 */
function bound(sending, limit, thread) {
	for (const timer of sending.timers) clearTimeout(timer);
	sending.timers = [];
	const expire = () => {
		if (thread !== undefined && waitsOnAQuestion(thread)) { arm(SEND_TIMES.again); return; }
		sending.timedOut = true;
		sending.abort.abort();
	};
	const arm = (ms) => { const timer = setTimeout(expire, ms); timer?.unref?.(); sending.timers.push(timer); };
	arm(limit);
}

/** The command of a send to its thread, and what it came to. */
async function deliver(sending, thread) {
	sending.stage = "sending";
	sending.thread = thread;
	const command = promptOf(sending.text, sending.images);
	if (sending.behavior !== undefined) command.streamingBehavior = sending.behavior;
	bound(sending, SEND_TIMES.command, thread);
	drawSending();
	if (sending.design) {
		try {
			await api("studio", { action: "stage", thread, ...sending.design }, sending.abort.signal);
			if (sending.draft.design === sending.design) delete sending.draft.design;
			if (sending.draft === onScreen) showDesign();
		} catch {
			// No command has been attempted. Keep text and images available and
			// let the user detach or update a stale design before retrying.
			settle(sending, { kind: "unsent", why: "studio.stageFailed" });
			return;
		}
	}
	try {
		await api("command", { thread, command, send: sending.id }, sending.abort.signal);
	} catch (cause) {
		settle(sending, outcomeOf(sending, cause));
		return;
	}
	settle(sending, { kind: "taken" });
}

/**
 * What a send's failed command came to, as the server says how far it went (`delivery`): refused
 * before pi read it, or refused by pi — not sent; written with no answer, no answer of the server's,
 * or none in time — maybe taken, and the same text sent again goes under the same name.
 */
function outcomeOf(sending, cause) {
	if (sending.timedOut) return { kind: "uncertain", why: "composer.noAnswerInTime" };
	const said = cause?.said;
	if (cause?.delivery === "refused" || cause?.delivery === "answered") return said === undefined ? { kind: "unsent", why: "composer.refused" } : { kind: "unsent", said };
	return said === undefined ? { kind: "uncertain", why: "composer.noAnswer" } : { kind: "uncertain", said };
}

/**
 * A send settles: taken, its images leave its draft, and its text when the draft's text was not
 * edited since; otherwise the draft keeps everything and says what the send came to.
 */
function settle(sending, outcome) {
	const draft = sending.draft;
	for (const timer of sending.timers) clearTimeout(timer);
	clearTimeout(sending.lateTimer);
	pending.delete(sending);
	if (draft.send === sending) draft.send = undefined;
	if (outcome.kind === "taken") {
		if (sending.thread !== undefined && draft.home.kind === "thread") sent.set(sending.thread, sending.text);
		draft.images = draft.images.filter((image) => !sending.images.includes(image));
		draft.retry = undefined;
		if (draft.textRevision === sending.textRevision) { draft.text = ""; draft.textRevision++; draft.outcome = undefined; } else draft.outcome = { kind: "changed" };
	} else {
		draft.outcome = outcome;
		draft.retry = outcome.kind === "uncertain" ? { id: sending.id, textRevision: sending.textRevision, images: sending.images } : undefined;
		touch(draft);
	}
	if (draft === onScreen) {
		if (draft.home.kind === "new") enableDraftSettings(true);
		// The field holds the draft's text already when it was edited since: it is left as it is, its caret too.
		if ($("message").value !== draft.text) $("message").value = draft.text;
		follow(false);
		showImages();
		// What did not end well is said where the user looks, as it happens: the line under the composer keeps it.
		if (outcome.kind === "unsent" || outcome.kind === "uncertain") error(outcome.said !== undefined ? drawn(outcome.said) : stateOf(draft));
	} else if (draft === fresh) {
		// A failed creation makes this parked draft available again unless a newer one took its place.
		draftChanged();
	}
	drawSending();
}

/**
 * The first send of a new session's draft: its thread made in the folder chosen, then the prompt
 * sent to it. Nothing is made on the server before. The draft becomes the thread's as it is (what the
 * user wrote in it meanwhile included); the thread is shown with it when the send, a choice of the
 * user's (threads.js), still stands and the draft is still on screen — else it is listed, the prompt
 * sent to it all the same, and its draft found there. A thread that could not be made sent nothing:
 * the draft stays as it was, the new session's still, or kept apart when another took its place.
 */
async function firstSend(sending, chosen) {
	const draft = sending.draft;
	const profile = newProfileChoice(draft);
	closePicker();
	enableDraftSettings(false);
	sending.retired = new Map();
	const choice = choose();
	bound(sending, SEND_TIMES.making);
	let made;
	try { made = await startThread(chosen.choice, sending.abort.signal, profile); } catch (cause) {
		// No prompt was sent, whatever stopped it; a thread made while the page stopped waiting is listed, empty.
		sending.retired = undefined;
		settle(sending, sending.timedOut ? { kind: "unsent", why: "composer.madeLate" } : cause?.said === undefined ? { kind: "unsent", why: "composer.noAnswer" } : { kind: "unsent", said: cause.said });
		// The home folder, or another the server asks about, waits for the user's word in the folder's popover — of this draft alone.
		if (cause?.status === 428 && typeof chosen.choice.path === "string" && draft === onScreen) askConfirmation(chosen, cause.said ?? cause.message);
		return;
	}
	const retired = sending.retired.has(made.id);
	const retiredEntry = sending.retired.get(made.id);
	sending.retired = undefined;
	if (retired) {
		draft.home = { kind: "gone", id: made.id, entry: retiredEntry ?? made };
		if (fresh === draft) { fresh = undefined; }
		loose.add(draft);
		settle(sending, { kind: "unsent", why: "threads.goneElsewhere" });
		return;
	}
	if (sending.retirementOverflow) {
		settle(sending, { kind: "unsent", why: "composer.creationUnverified" });
		return;
	}
	// The thread is made: a bound the page reached meanwhile stopped nothing, and the prompt has a bound of its own.
	if (sending.timedOut) { sending.timedOut = false; sending.abort = new AbortController(); }
	draft.home = { kind: "thread", id: made.id, entry: undefined };
	// Attention can list this thread before /api/new answers. A draft already written there owns
	// its slot; this original draft remains separate, including its send, edits and image identities.
	if (!byThread.has(made.id)) { byThread.set(made.id, draft); loose.delete(draft); }
	else { loose.add(draft); touch(draft); }
	const shown = draft === onScreen;
	if (fresh === draft) fresh = undefined;
	// Shown while the send, a choice, still stands (select holds it to that); else, where the draft was on
	// screen, the screen stays a new session's draft, a new one.
	const selected = await select(made.id, drawn(made.name), choice, true);
	if (!selected && shown) { composeFor(DRAFT); settingsFor(undefined); enableDraftSettings(true); }
	await deliver(sending, made.id);
}

/**
 * « Reprendre »: a new session's draft kept apart becomes the new session's again, and is opened
 * in its folder, a choice of the user's. The new session's draft it takes the place of is kept
 * apart in its turn, when it holds anything or a send: nothing is cleared, nothing dropped.
 */
function resume(draft) {
	if (fresh !== undefined && fresh !== draft) {
		loose.add(fresh);
		touch(fresh);
	}
	loose.delete(draft);
	fresh = draft;
	draft.outcome = undefined;
	openDraft(draft.folder, false, true, choose());
}

/** Opens this exact thread draft; a different draft in its slot is kept apart, never overwritten. */
function openKept(draft) {
	const id = draft.home.id;
	if (entryOf(id) === undefined) throw new Error(t("aside.notListed"));
	const before = byThread.get(id);
	if (before !== undefined && before !== draft) { loose.add(before); touch(before); }
	byThread.set(id, draft);
	loose.delete(draft);
	openThread(id);
}

/** « Retirer »: a settled draft leaves the strip; the draft in a thread's slot stays there, an alternate or other loose draft goes. */
function takeOff(draft) {
	if (draft.home.kind === "thread" && !loose.has(draft)) draft.dismissed = true;
	else loose.delete(draft);
	drawSending();
}

/** The « Mettre en file » button: as Alt+Enter sends. */
export function queued() { send("followUp"); }

/** The Send button: as Enter sends. */
export function submitted(submit) {
	submit.preventDefault();
	action(() => send("steer"))();
}

/** Interrupts the run of the selected thread; a draft has none, nor what a thread gone left behind. */
export function abortRun() { return onScreen?.home.kind === "thread" ? api("command", { thread: onScreen.home.id, command: { type: "abort" } }) : undefined; }

/**
 * A key of the list of paths, while one is drawn; whether the key was the list's. A key acts on
 * the list as it is drawn, never on one made again at the key. Escape closes it and interrupts
 * nothing, wherever the caret went. Enter writes the name drawn as chosen when it is a completion
 * of what is typed; when there is none — the caret gone from the word, the list offering nothing,
 * or only names that hold what is typed without starting with it — the list closes and Enter sends
 * the message as typed, while Tab is the browser's.
 */
function choosing(event) {
	if (!pathsShown() || event.altKey) return false;
	const here = completes(mentionHere());
	if (event.key === "Escape") closePaths();
	else if (!here) { closePaths(); return false; }
	else if (event.key === "Enter" || event.key === "Tab") {
		const choice = completesChoice();
		// A completion of what is typed is written; none, and Enter sends the message as typed while Tab is
		// the browser's.
		if (!choice) { closePaths(); if (event.key === "Enter") return false; event.preventDefault(); return true; }
		write(choice.name, choice.mention);
	}
	else if (!offersAPath()) return false;
	else if (event.key === "ArrowDown" || event.key === "ArrowUp") moveChoice(event.key === "ArrowDown" ? 1 : -1);
	else return false;
	event.preventDefault();
	return true;
}

/** The keys of the composer. None of them answers a question. */
export function onKey(event) {
	// A key that ends the composition of a character (an input method) is not the user's Enter.
	if (event.isComposing || event.keyCode === 229) return;
	if (shortcutKey(event)) return;
	if (event.shiftKey || event.ctrlKey || event.metaKey) return;
	if (choosing(event)) return;
	if (newline && isShortcut("send", event)) return;
	if (isShortcut("send", event) || isShortcut("queue", event)) {
		event.preventDefault();
		action(() => send(isShortcut("queue", event) !== queueOnEnter ? "followUp" : "steer"))();
	} else if (isShortcut("interrupt", event)) {
		event.preventDefault();
		action(() => {
			if (hasQuestion()) throw new Error(QUESTION_WAITS);
			return abortRun();
		})();
	} else if (isShortcut("recall", event) && $("message").value === "" && onScreen?.home.kind === "thread" && sent.has(onScreen.home.id)) {
		event.preventDefault();
		$("message").value = sent.get(onScreen.home.id);
		keepDraft();
	}
}

/**
 * Adds files to `draft`, the draft on screen at the gesture that brought them, one at a time: its
 * images, as many as the message has room for, each made ready by images.js. What is not taken is
 * said, and why. Images it takes are a writing in the composer, as text typed is, once one of them
 * joins the draft (`provisionalWriting`); what it refuses, at once or once read, is none.
 */
async function add(draft, files, ignored = 0, gesture) {
	if (draft === undefined) return;
	const images = files.filter(isImage);
	const taken = images.slice(0, Math.max(0, MAX_IMAGES - draft.images.length - draft.preparing));
	const said = [];
	const notImages = files.length - images.length + ignored;
	if (notImages > 0) said.push(t("composer.notImages", { count: notImages }));
	if (taken.length < images.length) said.push(t("composer.tooManyImages", { max: MAX_IMAGES, count: images.length - taken.length }));
	const chose = gesture ?? (taken.length > 0 ? provisionalWriting() : undefined);
	draft.preparing += taken.length;
	if (onScreen === draft) showImages();
	let joined = false;
	for (const file of taken) {
		try { draft.images.push(await imageOf(file)); joined = true; } catch (cause) { said.push(cause.message); } finally { draft.preparing--; }
		if (onScreen === draft) showImages(); else drawSending();
	}
	chose?.(joined);
	if (said.length > 0) error(said.join(" "));
}

const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes("Files");
/**
 * Whether a drag brings addresses and no file: a link, or in the desktop application's window a file
 * of the system's file manager, which WebKitGTK gives by its address alone.
 */
const addressesAlone = (event) => { const types = [...(event.dataTransfer?.types ?? [])]; return types.includes("text/uri-list") && !types.includes("Files"); };

/**
 * What the composer says of addresses dropped on it: links, or a file given by its address, which
 * the page cannot read (WebKitGTK gives the window a file of the file manager so, and hides its
 * address from the page).
 */
export let DROPPED_ADDRESS;
onLanguage(() => { DROPPED_ADDRESS = Object.freeze({
	file: t("composer.dropFile"),
	link: t("composer.dropLink"),
	unread: t("composer.dropUnread"),
}); });
/** The addresses of a list of them (text/uri-list), its comments left out. */
const addressesOf = (event) => String(event.dataTransfer?.getData?.("text/uri-list") ?? "").split(/\r?\n/).filter((line) => line !== "" && !line.startsWith("#"));

/**
 * The images a gesture brought to the window, which WebKitGTK did not hand the page, join the
 * message as a file of the page would; a drop that brought nothing is said, a paste that brought no
 * image is a paste of text.
 */
async function fromTheWindow(draft, kind) {
	// The native bridge may answer after another choice: its gesture belongs before that choice.
	const gesture = provisionalWriting();
	try {
		const { files, ignored } = await brought(kind);
		if (files.length === 0 && ignored === 0) {
			if (kind === "drop") error(DROPPED_ADDRESS.unread);
			return;
		}
		await add(draft, files, ignored, gesture);
	} finally {
		// Also release a failed bridge or one that brought no usable image. Settling is idempotent.
		gesture(false);
	}
}

/**
 * A paste on the composer: the images it holds join the message, and nothing else of it is pasted.
 * In the window, a paste that holds none asks the window for the image of the clipboard its own
 * handler saw at the user's Ctrl+V, and the text is pasted as it is.
 */
export function onPaste(event) {
	// The draft on screen at the paste takes what it brings, whatever the screen shows once it is read.
	const draft = onScreen;
	const files = [...(event.clipboardData?.files ?? [])];
	if (!files.some(isImage)) {
		if (DESKTOP) void fromTheWindow(draft, "paste").catch(error);
		return;
	}
	event.preventDefault();
	void add(draft, files).catch(error);
}

/**
 * A file dragged into or over the composer may be dropped there; so may addresses alone, which the
 * composer refuses once dropped, saying why.
 */
export function onDragOver(event) {
	if (!hasFiles(event) && !addressesAlone(event)) return;
	event.preventDefault();
	event.stopPropagation();
	event.dataTransfer.dropEffect = "copy";
}

/**
 * Files dropped on the composer: its images join the message. Addresses alone are refused, and
 * said: a file of the file manager given by its address, which the page cannot read, or a link.
 */
export function onDrop(event) {
	// The draft on screen at the drop takes what it brings, whatever the screen shows once it is read.
	const draft = onScreen;
	if (hasFiles(event)) {
		event.preventDefault();
		void add(draft, [...event.dataTransfer.files]).catch(error);
		return;
	}
	if (!addressesAlone(event)) return;
	event.preventDefault();
	event.stopPropagation();
	const addresses = addressesOf(event);
	if (addresses.length > 0 && addresses.every((address) => !/^file:/i.test(address))) { error(DROPPED_ADDRESS.link); return; }
	// In the window, a file of the file manager comes by its hidden address: the window's own handler
	// saw the drop, and gives its images.
	if (DESKTOP) { void fromTheWindow(draft, "drop").catch(error); return; }
	error(DROPPED_ADDRESS.file);
}

/**
 * Whether a drag brings what the page would be left for once it is dropped: files, or addresses —
 * a link, and a file of the system's file manager, which WebKitGTK gives by its address alone.
 */
const bringsAPlace = (event) => { const types = [...(event.dataTransfer?.types ?? [])]; return types.includes("Files") || types.includes("text/uri-list"); };

/** A file or an address dragged anywhere else may not be dropped. */
export function refuseDrag(event) {
	if (!bringsAPlace(event)) return;
	event.preventDefault();
	event.dataTransfer.dropEffect = "none";
}

/** A file or an address dropped anywhere else is not opened. */
export function refuseDrop(event) { if (bringsAPlace(event)) event.preventDefault(); }

// A change of language: the keys, the main button, the images of the draft, its send and the drafts kept apart say it in the new words; every draft is kept as typed.
onLanguageChange(() => { showKeys(); showImages(); drawSending(); });
