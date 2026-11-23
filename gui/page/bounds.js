// What the page shows of a long text: the head of a message, the tail of a tool's running
// output. The server holds the same tail for a page that joins later (thread-state.ts imports
// this file), so that both cut at the same place.

/** The bytes of UTF-8 of a tool's running output a card shows at most: its last ones. */
export const TAIL_BYTES = 64 * 1024;
/** The characters of one message the page draws at most: its first ones. */
export const MESSAGE_LIMIT = 100_000;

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
 * The text of a tool's result or of its running output: its text blocks one under the other,
 * each other block said and not shown. A value of another shape has no text.
 */
export function outputOf(value) {
	if (value === null || typeof value !== "object") return "";
	if (typeof value.content === "string") return value.content;
	if (!Array.isArray(value.content)) return "";
	return value.content.map((block) => (block?.type === "text" && typeof block.text === "string" ? block.text : "[Contenu non textuel]")).join("\n");
}

/** A count written with its thousands apart, as French writes it. */
export function grouped(count) {
	return String(count).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}
