/**
 * The language the page's modules speak when a test imports them in node, outside a page: French,
 * the language its assertions are written in. A test file imports this module before any module
 * of the page, some of which name their texts as they load (words.js). A page a test loads through
 * `test/fixtures/gui-page.ts` speaks the language of the browser it is given instead.
 */
import { useLanguage } from "../../gui/page/words.js";

useLanguage("fr");
