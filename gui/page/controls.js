// The controls of the page: its buttons, what a click does when it fails, and which of the
// controls of a thread take input.
import { $, make, set } from "/dom.js";
import { putText } from "/text.js";

/** The controls that act on the selected thread. */
const OF_A_THREAD = ["permissions", "end", "message", "send", "abort"];

export function error(cause) { putText($("error"), cause.message ?? cause); }

/** What a click runs: the error line cleared first, then filled with what fails. */
export function action(run) { return () => { putText($("error"), ""); Promise.resolve().then(run).catch(error); }; }

export function button(label, run) { const node = make("button", { type: "button" }, label); node.onclick = action(run); return node; }

export function enabled(value) { for (const id of OF_A_THREAD) set($(id), "disabled", !value); }
