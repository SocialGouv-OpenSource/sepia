// What the page shows of a long text: the head of a message, the tail of a tool's running
// output, the messages waiting in pi's queue, and the bounds of the images a message carries.
// The server holds the same tail and the same queue for a page that joins later, and checks
// the same images (thread-state.ts and protocol.ts import this file), so that both cut at the
// same place.

/** The bytes of UTF-8 of a tool's running output a card shows at most: its last ones. */
export const TAIL_BYTES = 64 * 1024;
/** The characters of one message the page draws at most: its first ones. */
export const MESSAGE_LIMIT = 100_000;
/** The images one message carries at most. */
export const MAX_IMAGES = 4;
/**
 * The characters of base64 the images of one message hold together. pi writes the user's
 * message back with them, its text beside them: the record stays under the 4 Mi characters a
 * thread reads (MAX_RECORD), so that it is never passed over.
 */
export const IMAGES_BASE64 = 3 * 1024 * 1024;
/** The texts of each kind of pi's queue held, and the characters of each, past which it is cut and marked. */
export const QUEUE_TEXTS = 16;
export const QUEUE_TEXT = 2048;

const isHigh = (code) => code >= 0xd800 && code <= 0xdbff;
const isLow = (code) => code >= 0xdc00 && code <= 0xdfff;

/** The bytes of UTF-8 of a text, a lone surrogate counted as the three of the character that replaces it. */
function bytesOf(text) {
	let bytes = 0;
	for (let at = 0; at < text.length; at++) {
		const code = text.charCodeAt(at);
		if (isHigh(code) && at + 1 < text.length && isLow(text.charCodeAt(at + 1))) { bytes += 4; at++; }
		else bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
	}
	return bytes;
}

/**
 * The end of a text that holds at most `limit` bytes of UTF-8, never a character cut in two,
 * and the bytes before it that are not shown.
 */
export function tailOf(text, limit = TAIL_BYTES) {
	const whole = String(text ?? "");
	let start = whole.length;
	let kept = 0;
	while (start > 0) {
		const pair = isLow(whole.charCodeAt(start - 1)) && start > 1 && isHigh(whole.charCodeAt(start - 2));
		const code = whole.charCodeAt(start - 1);
		const width = pair ? 4 : code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
		if (kept + width > limit) break;
		kept += width;
		start -= pair ? 2 : 1;
	}
	if (start === 0) return { text: whole, hidden: 0 };
	return { text: whole.slice(start), hidden: bytesOf(whole.slice(0, start)) };
}

/** The first `limit` characters of a text, a pair of surrogates never split, and whether the rest was cut. */
export function headOf(text, limit = MESSAGE_LIMIT) {
	const whole = String(text ?? "");
	if (whole.length <= limit) return { text: whole, cut: false };
	return { text: whole.slice(0, limit > 0 && isHigh(whole.charCodeAt(limit - 1)) ? limit - 1 : limit), cut: true };
}

/**
 * What the page says of a block that is no text: an image by its size (the server sends no
 * image's data, only what it weighed), anything else by its kind alone.
 */
export function otherBlock(block) {
	if (block?.type !== "image") return "[Contenu non textuel]";
	return Number.isSafeInteger(block.bytes) && block.bytes >= 0 ? `[Image de ${grouped(Math.ceil(block.bytes / 1024))} Kio, non affichée]` : "[Image non affichée]";
}

/**
 * The text of a tool's result or of its running output: its text blocks one under the other,
 * each other block said and not shown. A value of another shape has no text.
 */
export function outputOf(value) {
	if (value === null || typeof value !== "object") return "";
	if (typeof value.content === "string") return value.content;
	if (!Array.isArray(value.content)) return "";
	return value.content.map((block) => (block?.type === "text" && typeof block.text === "string" ? block.text : otherBlock(block))).join("\n");
}

/** A text of the queue, cut to QUEUE_TEXT characters, a pair of surrogates never split, with the mark after it. */
function queued(text) {
	const { text: head, cut } = headOf(text, QUEUE_TEXT);
	return cut ? `${head}…` : head;
}

/**
 * pi's queue as the page shows it: the first QUEUE_TEXTS texts of each kind, each cut, and how
 * many of them are not held. `value` is pi's `queue_update` or a queue this function made.
 */
export function queueOf(value) {
	const kind = (list) => (Array.isArray(list) ? list : []);
	const steering = kind(value?.steering);
	const followUp = kind(value?.followUp);
	const before = Number.isSafeInteger(value?.hidden) && value.hidden > 0 ? value.hidden : 0;
	return {
		steering: steering.slice(0, QUEUE_TEXTS).map(queued),
		followUp: followUp.slice(0, QUEUE_TEXTS).map(queued),
		hidden: before + Math.max(0, steering.length - QUEUE_TEXTS) + Math.max(0, followUp.length - QUEUE_TEXTS),
	};
}

/** A count written with its thousands apart, as French writes it. */
export function grouped(count) {
	return String(count).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}
