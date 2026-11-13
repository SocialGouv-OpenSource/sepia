/**
 * Non-destructive merge of the repository's defaults into the user's configuration.
 *
 * The rule is the same everywhere: add what is missing, never change a value that is already
 * there. A value that differs from the default is kept and reported, so the user sees the
 * drift and decides. `force` reverses that for the differing values only.
 *
 * What is missing is not what the user took out. A list that tightens (rules that ask or
 * deny) is extended with the entries it lacks. One that loosens (rules that allow, tools,
 * servers) is the user's once their file holds it: an entry it lacks is named, and left out.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface MergeOptions {
	/** Overwrite existing values that differ from the default, and add the entries a list or an object that loosens lacks. */
	force?: boolean;
	/**
	 * Dotted paths of lists that behave as sets: missing default entries are appended and the
	 * user's entries stay. Every other list is one value.
	 */
	setPaths?: readonly string[];
	/**
	 * Dotted paths of objects whose entries are units: an existing entry is kept whole instead
	 * of being merged field by field. For example one MCP server, or one model provider.
	 */
	unitPaths?: readonly string[];
	/**
	 * Dotted paths of the lists, and of the objects, that loosen what the agent may do: rules
	 * that allow, tools, servers. One the user's file holds is theirs: an entry of the defaults
	 * that it lacks may have been taken out, so it is reported and not added. `force` adds it,
	 * and keeps the entries of the user's own.
	 */
	looseningPaths?: readonly string[];
	/**
	 * The file holds its loosening lists from its first day, so one that is absent from it was
	 * taken out whole: it is reported and not added either. Not for a file that exists before
	 * the first merge without them, as pi's settings do.
	 */
	keepAbsent?: boolean;
}

export interface MergeChange {
	path: string;
	kind: "added" | "extended" | "kept" | "overwritten";
	detail?: string;
}

export interface MergeResult {
	value: Json;
	changes: MergeChange[];
}

function isObject(value: Json | undefined): value is { [key: string]: Json } {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function equal(a: Json, b: Json): boolean {
	if (a === b) return true;
	if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => equal(item, b[index]));
	if (isObject(a) && isObject(b)) {
		const keys = Object.keys(a);
		return keys.length === Object.keys(b).length && keys.every((key) => key in b && equal(a[key], b[key]));
	}
	return false;
}

function preview(value: Json): string {
	const text = JSON.stringify(value);
	return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

/** What a list or an object of the defaults holds, entry by entry: the entries of a list, the names of the units of an object. */
function entries(value: Json): string[] {
	if (Array.isArray(value)) return value.map(preview);
	return isObject(value) ? Object.keys(value) : [preview(value)];
}

/** Merge `defaults` into `current`. Neither argument is modified. */
export function mergeMissing(defaults: Json, current: Json | undefined, options: MergeOptions = {}): MergeResult {
	const changes: MergeChange[] = [];
	const sets = new Set(options.setPaths ?? []);
	const units = new Set(options.unitPaths ?? []);
	const loosening = new Set(options.looseningPaths ?? []);
	/** Whether the entries a loosening list or object lacks stay out. */
	const theirs = (path: string): boolean => loosening.has(path) && !options.force;

	const merge = (base: Json, existing: Json | undefined, path: string, insideUnit: boolean): Json => {
		if (existing === undefined) {
			changes.push({ path, kind: "added" });
			return structuredClone(base);
		}
		if (equal(base, existing)) return existing;
		if (Array.isArray(base) && Array.isArray(existing) && (sets.has(path) || loosening.has(path))) {
			const missing = base.filter((item) => !existing.some((present) => equal(present, item)));
			if (missing.length === 0) return existing;
			if (theirs(path)) {
				changes.push({ path, kind: "kept", detail: `the defaults also hold: ${entries(missing).join(", ")}` });
				return existing;
			}
			changes.push({ path, kind: "extended", detail: missing.map(preview).join(", ") });
			return [...existing, ...structuredClone(missing)];
		}
		if (isObject(base) && isObject(existing) && !insideUnit) {
			const merged: { [key: string]: Json } = { ...existing };
			const lacking: string[] = [];
			for (const [key, value] of Object.entries(base)) {
				const child = path ? `${path}.${key}` : key;
				if (existing[key] === undefined && theirs(path)) {
					// A unit the user's object does not hold.
					lacking.push(key);
				} else if (existing[key] === undefined && options.keepAbsent && theirs(child)) {
					// A loosening list the user's file does not hold.
					if (entries(value).length > 0) changes.push({ path: child, kind: "kept", detail: `not in your file; the defaults hold: ${entries(value).join(", ")}` });
				} else {
					merged[key] = merge(value, existing[key], child, units.has(path));
				}
			}
			if (lacking.length > 0) changes.push({ path, kind: "kept", detail: `the defaults also hold: ${lacking.join(", ")}` });
			return merged;
		}
		if (options.force) {
			changes.push({ path, kind: "overwritten", detail: `${preview(existing)} → ${preview(base)}` });
			return structuredClone(base);
		}
		changes.push({ path, kind: "kept", detail: `yours: ${preview(existing)}; default: ${preview(base)}` });
		return existing;
	};

	return { value: merge(defaults, current, "", false), changes };
}
