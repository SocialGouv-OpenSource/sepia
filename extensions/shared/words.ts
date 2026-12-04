/** The words of server and extension surfaces, using the same EN/FR catalogs as the page. */
import { textIn } from "../../gui/page/words.js";
import { languageOf, type Language } from "./language.ts";

/** A process's explicit choice, else its message locale. No page-global language is changed. */
export function processLanguage(env: Readonly<Record<string, string | undefined>> = process.env): Language {
	try { return languageOf(env.SEPIA_LANGUAGE, env); }
	catch { return "en"; }
}

/** A text for this process. Parameters are data, interpolated once, never interpreted as keys. */
export function tr(key: string, params: Record<string, unknown> = {}, env: Readonly<Record<string, string | undefined>> = process.env): string {
	return textIn(processLanguage(env), key, params);
}
