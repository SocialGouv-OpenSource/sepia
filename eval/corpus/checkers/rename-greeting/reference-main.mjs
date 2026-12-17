import { formatGreeting } from "./format.mjs";

/** The greetings of a list of names, one per line. */
export function greetAll(names) {
	return names.map((name) => formatGreeting(name)).join("\n");
}
