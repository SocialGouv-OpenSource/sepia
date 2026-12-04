// What the page shows of a long text: the head of a message, the tail of a tool's running
// output, the messages waiting in pi's queue, the rows of the agents a call started, the bounds
// of the images a message carries, and of the changes it draws as diffs (review.js).
// The server holds the same tail, queue and rows for a page that joins later, and checks
// the same images (thread-state.ts and protocol.ts import this file), so that both cut at the
// same place. A block that is no text is said in the language of the words (words.js): the
// page's, and English in the server's process, which names no language.
import { t, textIn } from "./words.js";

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
export function otherBlock(block, language) {
	const words = language === undefined ? t : (key, params) => textIn(language, key, params);
	if (block?.type !== "image") return words("bounds.notText");
	return Number.isSafeInteger(block.bytes) && block.bytes >= 0 ? words("bounds.image", { size: words("unit.kib", { size: Math.ceil(block.bytes / 1024) }) }) : words("bounds.imageNotShown");
}

/**
 * The text of a tool's result or of its running output: its text blocks one under the other,
 * each other block said and not shown. A value of another shape has no text.
 */
export function outputOf(value, language) {
	if (value === null || typeof value !== "object") return "";
	if (typeof value.content === "string") return value.content;
	if (!Array.isArray(value.content)) return "";
	return value.content.map((block) => (block?.type === "text" && typeof block.text === "string" ? block.text : otherBlock(block, language))).join("\n");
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

/** The agents of one `agent` call a card shows at most, and the characters of each text of their row. */
export const MAX_AGENT_ROWS = 16;
export const AGENT_NAME = 128;
export const AGENT_TEXT = 512;
/** The states of an agent's run, as the agent tool says them. */
const AGENT_STATES = new Set(["running", "completed", "failed", "aborted"]);

/** A text of an agent's row, cut to `limit` characters and marked, or nothing when it is none. */
function agentText(value, limit) {
	if (typeof value !== "string") return "";
	const { text, cut } = headOf(value, limit);
	return cut ? `${text}…` : text;
}

/**
 * The rows of the agents an `agent` call started, as its updates and its result say them
 * (`details.runs` of the agent tool): the first MAX_AGENT_ROWS, each its name, its kind, the
 * state of its run, whether it runs in the background, what it did last and its error, each text
 * cut; and how many runs are not shown. `value` is the tool's details, or rows this function made.
 */
export function agentRowsOf(value) {
	const runs = Array.isArray(value?.runs) ? value.runs : Array.isArray(value?.rows) ? value.rows : [];
	const notShown = Number.isSafeInteger(value?.hidden) && value.hidden > 0 ? value.hidden : 0;
	return {
		rows: runs.slice(0, MAX_AGENT_ROWS).map((run) => ({
			name: agentText(run?.name, AGENT_NAME),
			agent: agentText(run?.agent, AGENT_NAME),
			...(typeof run?.profile === "string" ? { profile: agentText(run.profile, AGENT_NAME) } : {}),
			...(typeof run?.model === "string" ? { model: agentText(run.model, AGENT_NAME) } : {}),
			status: AGENT_STATES.has(run?.status) ? run.status : "unknown",
			background: run?.background === true,
			activity: agentText(Array.isArray(run?.activity) ? run.activity.at(-1) : run?.activity, AGENT_TEXT),
			error: agentText(run?.error, AGENT_TEXT),
		})),
		hidden: notShown + Math.max(0, runs.length - MAX_AGENT_ROWS),
	};
}


/** The rows of a change's diff a question draws at most: past it, the question's text, which holds the change whole. */
export const MAX_DIFF_ROWS = 4000;
/** The changes of the session the page holds at most, the newest; the others are counted. */
export const MAX_CHANGES = 200;
/** The rows of the diffs the view of the session's changes draws together at most: past it, a diff is said and not drawn. */
export const MAX_VIEW_ROWS = 20_000;
/** The characters of the diffs the view draws together at most, each cut at MESSAGE_LIMIT: past it, a diff is said and not drawn. */
export const MAX_VIEW_CHARS = 1_000_000;
/** The calls of an edit or a write the page remembers the file of, the ones named last: a write's file is its call's. */
export const MAX_CALL_FILES = 1000;
/** The characters of an edit's patch its file is looked for in, among the headers: a path is far shorter, and the look stops there. */
export const PATCH_HEADERS = 16_384;
