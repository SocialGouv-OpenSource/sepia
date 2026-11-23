/**
 * The images pi writes in its records, whose data never reaches a page.
 *
 * A page draws an image only from the user's own file, on a canvas; it never draws one from a
 * record. So every image of a record the server reads from pi (the user's message pi writes
 * back, a tool's result, a command's response) is replaced by what it weighed: the page says
 * that an image was there, and nothing a record holds is kept or sent as an image.
 */
import { object } from "./protocol.ts";

/** An image of a record: a block of type `image` that holds its data. */
const isImage = (value: unknown): value is { type: "image"; data: string } => object(value) && value.type === "image" && typeof value.data === "string";

/** What an image of a record weighed, in its place: its kind and its bytes, never its data. */
function weighed(image: { data: string }): { type: "image"; omitted: true; bytes: number } {
	const padding = image.data.endsWith("==") ? 2 : image.data.endsWith("=") ? 1 : 0;
	return { type: "image", omitted: true, bytes: Math.max(0, Math.floor((image.data.length * 3) / 4) - padding) };
}

/**
 * A record read from pi, every image it holds replaced by what it weighed, wherever it stands
 * below it. The record is the one JSON.parse just made, which nothing else holds: it is changed
 * in place, walked with a list of its own rather than by recursion, so that no depth of nesting
 * throws.
 */
export function withoutImageData<T extends object>(record: T): T {
	const pending: object[] = [record];
	while (pending.length > 0) {
		const container = pending.pop() as object;
		const values = container as Record<string, unknown>;
		for (const key of Object.keys(container)) {
			const value = values[key];
			if (value === null || typeof value !== "object") continue;
			if (isImage(value)) values[key] = weighed(value);
			else pending.push(value);
		}
	}
	return record;
}
