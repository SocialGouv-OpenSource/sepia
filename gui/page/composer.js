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
import { onLanguage, onLanguageChange, said as drawn, t } from "/i18n.js";
import { api } from "/api.js";
import { action, button, connectionSays, error } from "/controls.js";
import { hasQuestion } from "/dialogs.js";
import { $, make, set } from "/dom.js";
import { imageOf, isImage, MAX_IMAGES } from "/images.js";
import { closePaths, completes, completesChoice, forgetPaths, mentionAt, mentionOf, moveChoice, offerPaths, offersAPath, pathsShown } from "/mentions.js";
import { editableText, putText } from "/text.js";
import { askConfirmation, draftChoice } from "/folders.js";
import { brought, DESKTOP } from "/desktop.js";
import { choose, DRAFT_LINE, select, stands, startThread, writing } from "/threads.js";
import { isShortcut } from "/keys.js";

/** The id the composer writes to while a new session is a draft: no thread holds it before its first send. */
export const DRAFT = "draft";
/**
 * The id the composer writes to once the thread on screen is gone from the server while the user
 * had written there (`leftBehind`): no thread holds it, nothing sends it, and no other draft takes it.
 */
export const LEFT = "left";
/** What the line under the bar says of what a thread gone left in the composer (a key of the catalogs), which Entrée says too. */
let leftSays;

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

/** Why a send is refused while the one before it to the same thread has not been taken: the same text would go twice. */
export let SENDING;
onLanguage(() => { SENDING = t("composer.sending"); });
/** What the line under the bar says while a draft's first send makes its thread, and why a second send waits. */
export let STARTING;
onLanguage(() => { STARTING = t("composer.starting"); });

/** The draft of each thread: its text, the images it carries, and how many are being made. */
const drafts = new Map();
/** The last text sent to each thread, which Up gives back. */
const sent = new Map();
/**
 * The threads (and the draft) whose send has not been taken yet: a second send to one waits, since
 * its text, still in the composer until pi took it, would go twice, and a draft's would make a
 * second thread. Every way of sending goes through `send()`: Enter, Alt+Enter, « Envoyer » and
 * « Mettre en file ».
 */
const sending = new Set();
/**
 * The draft whose first send is making its thread, bound to it: a new session's draft opened
 * meanwhile is another draft (`composeFor`), which that send never touches.
 */
let starting;
let thread;
let running = false;

function draftOf(id) {
	if (!drafts.has(id)) drafts.set(id, { text: "", images: [], preparing: 0 });
	return drafts.get(id);
}

function showKeys() {
	putText($("keys"), running ? KEYS.running : KEYS.idle);
	putText($("send-label"), running ? SEND.running : SEND.idle);
}

/** The images of the selected thread's draft, each its own canvas, and a word while one is made. */
function showImages() {
	const draft = thread === undefined ? undefined : drafts.get(thread);
	$("images").replaceChildren(...(draft?.images ?? []).map((image) => {
		const item = make("div", { class: "image" });
		item.append(image.canvas, make("span", { class: "note" }, `${image.mimeType === "image/png" ? "PNG" : "JPEG"} · ${image.width} × ${image.height} · ${t("unit.kib", { size: Math.ceil((image.data.length * 3) / 4 / 1024) })}`), button(t("composer.remove"), () => {
			draft.images = draft.images.filter((kept) => kept !== image);
			showImages();
		}));
		return item;
	}));
	if (draft?.preparing > 0) $("images").append(make("p", { class: "note" }, t("composer.preparing")));
}

/**
 * The composer now writes to `id`, and shows its draft. The draft of the thread before is kept
 * already: every change of the composer's text keeps it (`typed`, `keepDraft`). What a thread gone
 * left behind (`LEFT`) is let go. A new session's draft opened while the draft before is in its
 * first send is a draft of its own, empty.
 */
export function composeFor(id) {
	drafts.delete(LEFT);
	if (id === DRAFT && drafts.get(DRAFT) === starting) drafts.delete(DRAFT);
	thread = id;
	running = false;
	forgetPaths();
	$("message").value = id === undefined ? "" : draftOf(id).text;
	showImages();
	showKeys();
}

/** A thread that has ended: its draft and the last text sent to it go with it. */
export function forget(id) {
	drafts.delete(id);
	sent.delete(id);
	if (thread === id) composeFor(undefined);
}

/** Whether a draft holds nothing: no text, no image, none being made. */
const isEmpty = (draft) => draft.text === "" && draft.images.length === 0 && draft.preparing === 0;

/**
 * A thread on screen gone from the server: like `forget`, but what the composer holds there — its
 * text, its images — stays in it (`LEFT`), to be selected and copied; nothing sends it, and no other
 * draft takes it. What the line under the bar says of it (a key of the catalogs), or undefined when
 * nothing stayed: a send to the thread not taken yet may not have reached it, and is not said unsent.
 */
export function leftBehind(id) {
	const draft = drafts.get(id);
	drafts.delete(id);
	sent.delete(id);
	if (thread !== id) return undefined;
	if (draft === undefined || isEmpty(draft)) { composeFor(undefined); return undefined; }
	leftSays = sending.has(id) ? "threads.goneSending" : "threads.goneKept";
	drafts.set(LEFT, draft);
	thread = LEFT;
	running = false;
	forgetPaths();
	showImages();
	showKeys();
	return leftSays;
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
	const mention = mentionHere();
	if (mention !== undefined && (opening || pathsShown())) offerPaths(mention, write);
	else closePaths();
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

/** The composer's text is the draft of the selected thread. */
function keep() { if (thread !== undefined) draftOf(thread).text = $("message").value; }

/** The draft of the selected thread, kept as it is typed, a choice of the user's (threads.js); an `@` being typed offers the paths seen. */
export function typed() {
	writing();
	keep();
	follow(true);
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

/**
 * Sends the composer's message, its images with it, to the selected thread: during a run as
 * `behavior` says (`steer` or `followUp`), otherwise as a plain prompt. The text is taken out of
 * the composer once pi took it, unless it changed meanwhile, and the images sent leave the draft.
 */
export function send(behavior) {
	const id = thread;
	if (id === undefined) return;
	const message = $("message").value;
	const draft = draftOf(id);
	const images = [...draft.images];
	if (draft.preparing > 0) throw new Error(t("composer.imagePreparing"));
	if (!message.trim()) {
		if (images.length > 0) throw new Error(t("composer.textWithImage"));
		return;
	}
	if (id === LEFT) throw new Error(t(leftSays));
	if (sending.has(id)) throw new Error(id === DRAFT ? STARTING : SENDING);
	if (id === DRAFT) { void firstSend(message, images).catch(error); return; }
	const command = promptOf(message, images);
	if (running) command.streamingBehavior = behavior;
	set($("send"), "disabled", true);
	sending.add(id);
	void api("command", { thread: id, command }).then(() => {
		sent.set(id, message);
		const kept = draftOf(id);
		kept.images = kept.images.filter((image) => !images.includes(image));
		if (thread === id) {
			if ($("message").value === message) $("message").value = "";
			keepDraft();
			showImages();
		} else if (kept.text === message) kept.text = "";
	}).catch(error).finally(() => { sending.delete(id); if (thread === id) set($("send"), "disabled", false); });
}

/**
 * The first send of a draft: its thread made in the folder chosen, then selected, the draft its own
 * (what the user wrote in it meanwhile included), then the same prompt sent to it. Nothing is made
 * on the server before. The send is bound to the draft it started from (`starting`): that draft,
 * and no other, becomes the thread's, and the text and the images sent leave it alone once pi took
 * them; a new session's draft opened meanwhile is never touched. The send is a choice of the
 * user's (threads.js): where a later one was made while the thread was being made (a session
 * opened, a notification clicked), the thread is not selected — it is listed, the prompt is sent to
 * it all the same, and what its draft holds besides is found there. A thread that could not be made
 * gives its draft back to the new session, where no other draft holds anything.
 */
async function firstSend(message, images) {
	const chosen = draftChoice();
	if (chosen === null) throw new Error(t("composer.chooseFolder"));
	const choice = choose();
	const draft = draftOf(DRAFT);
	set($("send"), "disabled", true);
	sending.add(DRAFT);
	starting = draft;
	connectionSays(() => STARTING);
	let made;
	try { made = await startThread(chosen.choice); } catch (cause) {
		if (drafts.get(DRAFT) !== draft && isEmpty(draftOf(DRAFT))) {
			drafts.set(DRAFT, draft);
			if (thread === DRAFT) { $("message").value = draft.text; showImages(); }
		}
		if (thread === DRAFT) connectionSays(() => DRAFT_LINE);
		// The home folder, or another the server asks about, waits for the user's word in the folder's popover.
		if (cause?.status === 428 && typeof chosen.choice.path === "string") askConfirmation(chosen, cause.said ?? cause.message);
		throw cause;
	} finally { starting = undefined; sending.delete(DRAFT); if (thread === DRAFT) set($("send"), "disabled", false); }
	// The thread made holds the draft's text until pi took it: a send to it meanwhile would send it again.
	sending.add(made.id);
	try {
		drafts.set(made.id, draft);
		const shown = drafts.get(DRAFT) === draft;
		if (shown) drafts.delete(DRAFT);
		// The draft on screen, as the composer holds it: the text sent and what was written since.
		if (shown && thread === DRAFT) draft.text = $("message").value;
		if (stands(choice, true)) await select(made.id, drawn(made.name), choice, true);
		else if (shown && thread === DRAFT) { $("message").value = draftOf(DRAFT).text; showImages(); connectionSays(() => DRAFT_LINE); }
		await api("command", { thread: made.id, command: promptOf(message, images) });
	} finally { sending.delete(made.id); }
	sent.set(made.id, message);
	const kept = draftOf(made.id);
	kept.images = kept.images.filter((image) => !images.includes(image));
	if (thread === made.id) {
		if ($("message").value === message) $("message").value = "";
		keepDraft();
		showImages();
	} else if (kept.text === message) kept.text = "";
}

/** The « Mettre en file » button: as Alt+Enter sends. */
export function queued() { send("followUp"); }

/** The Send button: as Enter sends. */
export function submitted(submit) {
	submit.preventDefault();
	action(() => send("steer"))();
}

/** Interrupts the run of the selected thread; a draft has none, nor what a thread gone left behind. */
export function abortRun() { return thread === DRAFT || thread === LEFT ? undefined : api("command", { thread, command: { type: "abort" } }); }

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
	if (event.shiftKey || event.ctrlKey || event.metaKey) return;
	if (choosing(event)) return;
	if (isShortcut("send", event) || isShortcut("queue", event)) {
		event.preventDefault();
		action(() => send(isShortcut("queue", event) ? "followUp" : "steer"))();
	} else if (isShortcut("interrupt", event)) {
		event.preventDefault();
		action(() => {
			if (hasQuestion()) throw new Error(QUESTION_WAITS);
			return abortRun();
		})();
	} else if (isShortcut("recall", event) && $("message").value === "" && sent.has(thread)) {
		event.preventDefault();
		$("message").value = sent.get(thread);
		keepDraft();
	}
}

/**
 * Adds files to the draft of the selected thread, one at a time: its images, as many as the
 * message has room for, each made ready by images.js. What is not taken is said, and why.
 */
async function add(files, ignored = 0) {
	const id = thread;
	if (id === undefined) return;
	const draft = draftOf(id);
	const images = files.filter(isImage);
	const taken = images.slice(0, Math.max(0, MAX_IMAGES - draft.images.length - draft.preparing));
	// Images the composer takes are a writing in it, as text typed is; what it refuses is none.
	if (taken.length > 0) writing();
	const said = [];
	const notImages = files.length - images.length + ignored;
	if (notImages > 0) said.push(t("composer.notImages", { count: notImages }));
	if (taken.length < images.length) said.push(t("composer.tooManyImages", { max: MAX_IMAGES, count: images.length - taken.length }));
	draft.preparing += taken.length;
	if (thread === id) showImages();
	for (const file of taken) {
		try { draft.images.push(await imageOf(file)); } catch (cause) { said.push(cause.message); } finally { draft.preparing--; }
		if (thread === id) showImages();
	}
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
async function fromTheWindow(kind) {
	const { files, ignored } = await brought(kind);
	if (files.length === 0 && ignored === 0) {
		if (kind === "drop") error(DROPPED_ADDRESS.unread);
		return;
	}
	await add(files, ignored);
}

/**
 * A paste on the composer: the images it holds join the message, and nothing else of it is pasted.
 * In the window, a paste that holds none asks the window for the image of the clipboard its own
 * handler saw at the user's Ctrl+V, and the text is pasted as it is.
 */
export function onPaste(event) {
	const files = [...(event.clipboardData?.files ?? [])];
	if (!files.some(isImage)) {
		if (DESKTOP) void fromTheWindow("paste").catch(error);
		return;
	}
	event.preventDefault();
	void add(files).catch(error);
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
	if (hasFiles(event)) {
		event.preventDefault();
		void add([...event.dataTransfer.files]).catch(error);
		return;
	}
	if (!addressesAlone(event)) return;
	event.preventDefault();
	event.stopPropagation();
	const addresses = addressesOf(event);
	if (addresses.length > 0 && addresses.every((address) => !/^file:/i.test(address))) { error(DROPPED_ADDRESS.link); return; }
	// In the window, a file of the file manager comes by its hidden address: the window's own handler
	// saw the drop, and gives its images.
	if (DESKTOP) { void fromTheWindow("drop").catch(error); return; }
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

// A change of language: the keys, the main button and the images of the draft say it in the new words; the draft is kept as typed.
onLanguageChange(() => { showKeys(); showImages(); });
