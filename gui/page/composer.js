// The composer of the selected thread: its draft and the images it carries, the keys that send,
// interrupt and recall, and the sending itself.
//
// Enter sends and Shift+Enter starts a new line. During a run, Enter sends a message pi
// delivers once the current turn is over (`steer`), Alt+Enter one it delivers once the run would
// end (`followUp`): pi queues it, or starts a run with it, as the run stands when it comes, so
// that a message sent as a run ends is not lost. Out of a run a message is a plain prompt.
// Escape interrupts the run, unless a question waits: interrupting cancels every question, and no
// key of the composer answers one. Up on an empty composer gives back the last text sent to the
// thread. An image is pasted or dropped on the composer; a file dropped anywhere else is refused,
// since the browser would open it in place of the page, which would lose its key.
import { api } from "/api.js";
import { grouped } from "/bounds.js";
import { action, button, error } from "/controls.js";
import { hasQuestion } from "/dialogs.js";
import { $, make, set } from "/dom.js";
import { imageOf, isImage, MAX_IMAGES } from "/images.js";
import { editableText, putText } from "/text.js";

/** What the line under the composer says of its keys, out of a run and during one. */
export const KEYS = Object.freeze({
	idle: "Entrée : envoyer · Maj+Entrée : nouvelle ligne · ↑ : dernier message envoyé · une image se colle ou se dépose ici",
	running: "Entrée : remis au modèle après le tour en cours · Alt+Entrée : remis à la fin de l’exécution · Échap : interrompre",
});
/** Why Escape interrupts nothing while a question waits. */
export const QUESTION_WAITS = "Une question attend votre réponse : Échap n’interrompt pas l’exécution. Répondez-y, ou utilisez « Interrompre », qui l’annule.";

/** The draft of each thread: its text, the images it carries, and how many are being made. */
const drafts = new Map();
/** The last text sent to each thread, which Up gives back. */
const sent = new Map();
let thread;
let running = false;

function draftOf(id) {
	if (!drafts.has(id)) drafts.set(id, { text: "", images: [], preparing: 0 });
	return drafts.get(id);
}

function showKeys() { putText($("keys"), running ? KEYS.running : KEYS.idle); }

/** The images of the selected thread's draft, each its own canvas, and a word while one is made. */
function showImages() {
	const draft = thread === undefined ? undefined : drafts.get(thread);
	$("images").replaceChildren(...(draft?.images ?? []).map((image) => {
		const item = make("div", { class: "image" });
		item.append(image.canvas, make("span", { class: "note" }, `${image.mimeType === "image/png" ? "PNG" : "JPEG"} · ${image.width} × ${image.height} · ${grouped(Math.ceil((image.data.length * 3) / 4 / 1024))} Kio`), button("Retirer", () => {
			draft.images = draft.images.filter((kept) => kept !== image);
			showImages();
		}));
		return item;
	}));
	if (draft?.preparing > 0) $("images").append(make("p", { class: "note" }, "Préparation de l’image…"));
}

/**
 * The composer now writes to `id`, and shows its draft. The draft of the thread before is kept
 * already: every change of the composer's text keeps it (`keepDraft`).
 */
export function composeFor(id) {
	thread = id;
	running = false;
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

/** Whether a run goes in the selected thread, as its records say. */
export function runningIs(value) {
	running = value === true;
	showKeys();
}

/** The draft of the selected thread, kept as it is typed. */
export function keepDraft() { if (thread !== undefined) draftOf(thread).text = $("message").value; }

/** A text an extension puts in the composer (`set_editor_text`), a tab kept as a tab. */
export function putDraft(text) {
	$("message").value = editableText(text);
	keepDraft();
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
	if (draft.preparing > 0) throw new Error("Une image est en préparation : envoyez une fois son aperçu affiché.");
	if (!message.trim()) {
		if (images.length > 0) throw new Error("Écrivez un texte avec l’image : un message ne part pas sans texte.");
		return;
	}
	const command = { type: "prompt", message };
	if (running) command.streamingBehavior = behavior;
	if (images.length > 0) command.images = images.map(({ mimeType, data }) => ({ type: "image", data, mimeType }));
	set($("send"), "disabled", true);
	void api("command", { thread: id, command }).then(() => {
		sent.set(id, message);
		const kept = draftOf(id);
		kept.images = kept.images.filter((image) => !images.includes(image));
		if (thread === id) {
			if ($("message").value === message) $("message").value = "";
			keepDraft();
			showImages();
		} else if (kept.text === message) kept.text = "";
	}).catch(error).finally(() => { if (thread === id) set($("send"), "disabled", false); });
}

/** The Send button: as Enter sends. */
export function submitted(submit) {
	submit.preventDefault();
	action(() => send("steer"))();
}

export function abortRun() { return api("command", { thread, command: { type: "abort" } }); }

/** The keys of the composer. None of them answers a question. */
export function onKey(event) {
	// A key that ends the composition of a character (an input method) is not the user's Enter.
	if (event.isComposing || event.keyCode === 229) return;
	if (event.shiftKey || event.ctrlKey || event.metaKey) return;
	if (event.key === "Enter") {
		event.preventDefault();
		action(() => send(event.altKey ? "followUp" : "steer"))();
	} else if (event.key === "Escape" && !event.altKey) {
		event.preventDefault();
		action(() => {
			if (hasQuestion()) throw new Error(QUESTION_WAITS);
			return abortRun();
		})();
	} else if (event.key === "ArrowUp" && !event.altKey && $("message").value === "" && sent.has(thread)) {
		event.preventDefault();
		$("message").value = sent.get(thread);
		keepDraft();
	}
}

/**
 * Adds files to the draft of the selected thread, one at a time: its images, as many as the
 * message has room for, each made ready by images.js. What is not taken is said, and why.
 */
async function add(files) {
	const id = thread;
	if (id === undefined) return;
	const draft = draftOf(id);
	const images = files.filter(isImage);
	const taken = images.slice(0, Math.max(0, MAX_IMAGES - draft.images.length - draft.preparing));
	const said = [];
	if (images.length < files.length) said.push(`${files.length - images.length} fichier(s) ignoré(s) : seules les images s’ajoutent à un message.`);
	if (taken.length < images.length) said.push(`Un message porte ${MAX_IMAGES} images au plus : ${images.length - taken.length} non ajoutée(s).`);
	draft.preparing += taken.length;
	if (thread === id) showImages();
	for (const file of taken) {
		try { draft.images.push(await imageOf(file)); } catch (cause) { said.push(cause.message); } finally { draft.preparing--; }
		if (thread === id) showImages();
	}
	if (said.length > 0) error(said.join(" "));
}

const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes("Files");

/** A paste on the composer: the images it holds join the message, and nothing else of it is pasted. */
export function onPaste(event) {
	const files = [...(event.clipboardData?.files ?? [])];
	if (!files.some(isImage)) return;
	event.preventDefault();
	void add(files).catch(error);
}

/** A file dragged over the composer may be dropped there. */
export function onDragOver(event) {
	if (!hasFiles(event)) return;
	event.preventDefault();
	event.stopPropagation();
	event.dataTransfer.dropEffect = "copy";
}

/** Files dropped on the composer: its images join the message. */
export function onDrop(event) {
	if (!hasFiles(event)) return;
	event.preventDefault();
	void add([...event.dataTransfer.files]).catch(error);
}

/** A file dragged anywhere else may not be dropped. */
export function refuseDrag(event) {
	if (!hasFiles(event)) return;
	event.preventDefault();
	event.dataTransfer.dropEffect = "none";
}

/** A file dropped anywhere else is not opened. */
export function refuseDrop(event) { if (hasFiles(event)) event.preventDefault(); }
