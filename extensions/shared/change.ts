/**
 * The change a permission question asks to approve, published beside the question for a program
 * that draws it as a change (the local GUI). The permission extension publishes it over RPC
 * alone, as a widget of its own key (CHANGE_KEY), just before the question that asks to approve
 * it, and takes it away once that question is answered. A model reaches a widget only under the
 * key of the task list: this one is the extension's.
 *
 * What is published is the call the extension judges, as pi prepared it: the replacements of an
 * edit, a pair given beside its list among them, or the content of a write; the title of the
 * question as pi is given it; and the parts of that title around the change (`head`, the reason
 * and the call, and `foot`, a rule offered in full). A program draws the change for the one
 * question whose title is that title, and any other question as its text: one a model writes
 * in the shape of a change is never drawn as one.
 *
 * The GUI's page imports this file at the URL its server serves it at, types stripped: the
 * extension, the server and the page read one definition.
 */

/** The key of the widget a change is published under. */
export const CHANGE_KEY = "sepia-change";
/**
 * The characters of a change's JSON, the one line of its widget, past which it is not published:
 * the question carries the change as its text all the same, and a page draws that text.
 */
export const MAX_CHANGE = 128_000;

export type Replacement = { oldText: string; newText: string };
/** The parts of a question's title a page draws around the change: its title, what stands before the change and what stands after it. */
export type Asked = { title: string; head: string; foot: string };
export type Change = Asked & ({ tool: "edit"; path: string; edits: Replacement[] } | { tool: "write"; path: string; content: string });

/** Every replacement an edit runs: the ones of its list, and a pair given beside the list, which pi adds to it. */
export function replacementsOf(input: Record<string, unknown>): Replacement[] {
	const listed = Array.isArray(input.edits) ? (input.edits as { oldText?: unknown; newText?: unknown }[]) : [];
	const beside = input.oldText !== undefined || input.newText !== undefined ? [{ oldText: input.oldText, newText: input.newText }] : [];
	return [...listed, ...beside].map((edit) => ({ oldText: String(edit.oldText ?? ""), newText: String(edit.newText ?? "") }));
}

/** Every character from U+007F on, each unit of a pair of surrogates apart. */
const BEYOND_ASCII = /[\u007f-\uffff]/g;

/**
 * The one line of the widget that publishes what a call of `tool` changes, with the question
 * that asks about it; undefined for a call that changes no text by its arguments, or whose
 * line would pass MAX_CHANGE. The line is ASCII alone: JSON writes a control character out,
 * and every character from U+007F on is written `\uXXXX` too, so that a program that draws the
 * line as text draws nothing that acts on a screen or moves the text around it; JSON.parse
 * reads it back as it was.
 */
export function publishedChange(tool: string, input: Record<string, unknown>, asked: Asked): string | undefined {
	if (typeof input.path !== "string") return undefined;
	const change: Change | undefined =
		tool === "edit" ? { tool, path: input.path, edits: replacementsOf(input), ...asked }
		: tool === "write" && typeof input.content === "string" ? { tool, path: input.path, content: input.content, ...asked }
		: undefined;
	if (change === undefined) return undefined;
	const line = JSON.stringify(change).replace(BEYOND_ASCII, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`);
	return line.length <= MAX_CHANGE ? line : undefined;
}

const isText = (value: unknown): value is string => typeof value === "string";

/**
 * A change as a program reads it back from the lines of its widget: one line of MAX_CHANGE
 * characters at most, of the shape published, rebuilt field by field. Anything else is none.
 */
export function changeIn(lines: unknown): Change | undefined {
	if (!Array.isArray(lines) || lines.length !== 1 || !isText(lines[0]) || lines[0].length > MAX_CHANGE) return undefined;
	let value: unknown;
	try { value = JSON.parse(lines[0]); } catch { return undefined; }
	if (value === null || typeof value !== "object") return undefined;
	const given = value as Record<string, unknown>;
	if (!isText(given.path) || !isText(given.title) || !isText(given.head) || !isText(given.foot)) return undefined;
	const asked = { title: given.title, head: given.head, foot: given.foot };
	if (given.tool === "write") return isText(given.content) ? { tool: "write", path: given.path, content: given.content, ...asked } : undefined;
	if (given.tool !== "edit" || !Array.isArray(given.edits)) return undefined;
	const edits: Replacement[] = [];
	for (const edit of given.edits as unknown[]) {
		if (edit === null || typeof edit !== "object") return undefined;
		const { oldText, newText } = edit as Record<string, unknown>;
		if (!isText(oldText) || !isText(newText)) return undefined;
		edits.push({ oldText, newText });
	}
	return { tool: "edit", path: given.path, edits, ...asked };
}
