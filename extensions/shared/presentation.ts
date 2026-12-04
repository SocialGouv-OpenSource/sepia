/** Owned words carry an identity; text supplied by a user, file, model or provider stays literal.
 * This module is shared by the extension, server and page. Rendering never interprets literals.
 */
import { CATALOGS, textIn } from "../../gui/page/words.js";
import type { Language } from "./language.ts";
import { visible } from "./visible.ts";

export type Value = string | number | Text | { list: readonly Value[]; separator: string } | { lower: Value } | { visible: Value } | { block: { header: Value; body: string; footer: Value } };
export type Text = { key: `reason.${string}` | `dialog.${string}`; params: Readonly<Record<string, Value>> };
export const MAX_PRESENTATION = 250_000;
export const text = (key: Text["key"], params: Text["params"] = {}): Text => ({ key, params });
export const joined = (list: readonly Value[], separator = ""): Value => ({ list, separator });
export const lowerFirst = (lower: Value): Value => ({ lower });
export const visibleText = (value: Value): Value => ({ visible: value });
/** A long literal body, between owned words: pagination never slices a translation. */
export const textBlock = (header: Value, body: string, footer: Value = ""): Value => ({ block: { header, body, footer } });
export function owned(value: Value): boolean {
	if (typeof value !== "object") return false;
	if ("key" in value) return true;
	if ("list" in value) return value.list.some(owned);
	if ("block" in value) return owned(value.block.header) || owned(value.block.footer);
	return owned("lower" in value ? value.lower : value.visible);
}

/** Compatibility projection of producer data: only its owned phrase nodes become English.
 * Producers call this on their own result objects, never on a parsed tool/model payload. */
export type English<T> = T extends Text | { list: readonly Value[]; separator: string } | { lower: Value } | { visible: Value } | { block: { header: Value; body: string; footer: Value } } ? string : T extends readonly (infer U)[] ? English<U>[] : T extends object ? { [K in keyof T]: English<T[K]> } : T;
const englishObjects = new WeakMap<object, unknown>();
export function englishData<T>(value: T): English<T> {
	if (value === null || typeof value !== "object") return value as English<T>;
	if (englishObjects.has(value)) return englishObjects.get(value) as English<T>;
	const result = Array.isArray(value) ? value.map(englishData) : "key" in value && "params" in value || "lower" in value || "visible" in value || "block" in value || "list" in value && "separator" in value ? render("en", value as Value) : Object.fromEntries(Object.entries(value).map(([name, part]) => [name, englishData(part)]));
	englishObjects.set(value, result);
	return result as English<T>;
}

/** English uses the exact owned templates too, independently of the process/page locale. */
export function render(language: Language, value: Value): string {
	if (typeof value === "string" || typeof value === "number") return String(value);
	if ("list" in value) return value.list.map(part => render(language, part)).join(value.separator);
	if ("lower" in value) { const shown = render(language, value.lower); return shown.charAt(0).toLowerCase() + shown.slice(1); }
	if ("visible" in value) return visible(render(language, value.visible));
	if ("block" in value) return `${render(language, value.block.header)}\n\n${value.block.body}${render(language, value.block.footer)}`;
	return textIn(language, value.key, Object.fromEntries(Object.entries(value.params).map(([name, part]) => [name, value.key.startsWith("dialog.") && typeof part === "number" ? part : render(language, part)])));
}

/** Rebuild a bounded tree from an untrusted transport, accepting only known owned keys. */
export function presentationOf(given: unknown): Value | undefined {
	let size = 0;
	let nodes = 0;
	const read = (value: unknown, depth: number): Value | undefined => {
		if (++nodes > 2048 || depth > 24) return undefined;
		if (typeof value === "string") { size += value.length; return size <= MAX_PRESENTATION ? value : undefined; }
		if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
		if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
		const item = value as Record<string, unknown>;
		if (Object.keys(item).join(",") === "block") {
			const block = item.block as Record<string, unknown> | null;
			if (block === null || typeof block !== "object" || Object.keys(block).sort().join(",") !== "body,footer,header" || typeof block.body !== "string") return undefined;
			const header = read(block.header, depth + 1), body = read(block.body, depth + 1), footer = read(block.footer, depth + 1);
			return header === undefined || body === undefined || footer === undefined ? undefined : { block: { header, body: body as string, footer } };
		}
		if (Object.keys(item).join(",") === "lower") {
			const lower = read(item.lower, depth + 1); return lower === undefined ? undefined : { lower };
		}
		if (Object.keys(item).join(",") === "visible") {
			const shown = read(item.visible, depth + 1); return shown === undefined ? undefined : { visible: shown };
		}
		if (Object.keys(item).sort().join(",") === "list,separator") {
			if (!Array.isArray(item.list) || item.list.length > 256 || typeof item.separator !== "string" || item.separator.length > 32) return undefined;
			const list = item.list.map(part => read(part, depth + 1));
			return list.some(part => part === undefined) ? undefined : { list: list as Value[], separator: item.separator };
		}
		if (Object.keys(item).sort().join(",") !== "key,params" || typeof item.key !== "string" || !/^(?:reason|dialog)\.[A-Za-z0-9.]+$/.test(item.key) || !Object.hasOwn(CATALOGS.en, item.key)) return undefined;
		if (item.params === null || typeof item.params !== "object" || Array.isArray(item.params)) return undefined;
		const entries = Object.entries(item.params);
		if (entries.length > 32) return undefined;
		const entry = (CATALOGS.en as Record<string, string | Record<string, string>>)[item.key];
		const templates = typeof entry === "string" ? [entry] : Object.values(entry);
		const names = [...new Set(templates.flatMap(template => [...template.matchAll(/\{(\w+)\}/g)].map(match => match[1])))].sort();
		if (entries.map(([name]) => name).sort().join(",") !== names.join(",")) return undefined;
		const params: Record<string, Value> = {};
		for (const [name, part] of entries) {
			if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) return undefined;
			const found = read(part, depth + 1); if (found === undefined) return undefined;
			Object.defineProperty(params, name, { value: found, enumerable: true });
		}
		return { key: item.key as Text["key"], params };
	};
	return read(given, 0);
}
