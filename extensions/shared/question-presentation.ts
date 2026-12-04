/** A reserved, bounded presentation for one permission question. The extension publishes it
 * immediately before the question; the GUI queue consumes it only for its random identifier
 * and exact wire options. The queue retains it with that question, including on reconnection.
 */
import { markOf } from "./change.ts";
import { presentationOf, render, type Value } from "./presentation.ts";
import { printable } from "./visible.ts";
import type { Language } from "./language.ts";

export const QUESTION_KEY = "sepia-question-presentation";
export const MAX_QUESTION_PRESENTATION = 1_500_000;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export type QuestionPresentation = { id: string; language: Language; method?: "select" | "confirm" | "input" | "editor" | "notify"; title: Value; head: Value; foot: Value; message?: Value; placeholder?: Value; options: { wire: string; text: Value }[] };

export function questionPresentation(value: unknown): QuestionPresentation | undefined {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
	const item = value as Record<string, unknown>;
	if (Object.keys(item).some(key => !["foot", "head", "id", "options", "title", "language", "method", "message", "placeholder"].includes(key)) || typeof item.id !== "string" || !ID.test(item.id) || !["en", "fr"].includes(String(item.language)) || item.method !== undefined && !["select", "confirm", "input", "editor", "notify"].includes(String(item.method)) || !Array.isArray(item.options) || item.options.length > 32) return undefined;
	const title = presentationOf(item.title), head = presentationOf(item.head), foot = presentationOf(item.foot);
	if (title === undefined || head === undefined || foot === undefined) return undefined;
	const options: QuestionPresentation["options"] = [];
	for (const part of item.options) {
		if (part === null || typeof part !== "object" || Array.isArray(part) || Object.keys(part).sort().join(",") !== "text,wire" || typeof part.wire !== "string" || part.wire.length > 128_000) return undefined;
		const text = presentationOf(part.text);
		if (text === undefined) return undefined;
		options.push({ wire: part.wire, text });
	}
	const message = item.message === undefined ? undefined : presentationOf(item.message), placeholder = item.placeholder === undefined ? undefined : presentationOf(item.placeholder);
	if (item.message !== undefined && message === undefined || item.placeholder !== undefined && placeholder === undefined) return undefined;
	const found: QuestionPresentation = { id: item.id, language: item.language as Language, ...(item.method === undefined ? {} : { method: item.method as QuestionPresentation["method"] }), title, head, foot, options, ...(message === undefined ? {} : { message }), ...(placeholder === undefined ? {} : { placeholder }) };
	return JSON.stringify(found).replace(/[^\x00-\x7f]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`).length <= MAX_QUESTION_PRESENTATION ? found : undefined;
}

export function presentationLine(value: QuestionPresentation): string | undefined {
	const checked = questionPresentation(value);
	return checked === undefined ? undefined : JSON.stringify(checked).replace(/[^\x00-\x7f]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function questionIn(lines: unknown): QuestionPresentation | undefined {
	if (!Array.isArray(lines) || lines.length !== 1 || typeof lines[0] !== "string" || lines[0].length > MAX_QUESTION_PRESENTATION) return undefined;
	try { return questionPresentation(JSON.parse(lines[0])); } catch { return undefined; }
}

export function matchesQuestion(request: Record<string, unknown>, view: QuestionPresentation): boolean {
	const method = view.method ?? "select";
	const mark = markOf(method === "notify" ? request.message : request.title);
	return request.method === method && mark?.id === view.id && mark.title === printable(render(view.language, view.title))
		&& (view.message === undefined ? method === "notify" || request.message === undefined : request.message === printable(render(view.language, view.message)))
		&& (view.placeholder === undefined ? request.placeholder === undefined : request.placeholder === printable(render(view.language, view.placeholder)))
		&& (method === "select" ? Array.isArray(request.options) && request.options.length === view.options.length && request.options.every((option, index) => option === view.options[index].wire) : view.options.length === 0);
}
