/**
 * Non-destructive merge of the repository's defaults into the user's configuration.
 *
 * The rule is the same everywhere: add what is missing, never change a value that is already
 * there. A value that differs from the default is kept and reported, so the user sees the
 * drift and decides. `force` reverses that for the differing values only.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface MergeOptions {
	/** Overwrite existing values that differ from the default. */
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

/** Merge `defaults` into `current`. Neither argument is modified. */
export function mergeMissing(defaults: Json, current: Json | undefined, options: MergeOptions = {}): MergeResult {
	const changes: MergeChange[] = [];
	const sets = new Set(options.setPaths ?? []);
	const units = new Set(options.unitPaths ?? []);

	const merge = (base: Json, existing: Json | undefined, path: string, insideUnit: boolean): Json => {
		if (existing === undefined) {
			changes.push({ path, kind: "added" });
			return structuredClone(base);
		}
		if (equal(base, existing)) return existing;
		if (Array.isArray(base) && Array.isArray(existing) && sets.has(path)) {
			const missing = base.filter((item) => !existing.some((present) => equal(present, item)));
			if (missing.length === 0) return existing;
			changes.push({ path, kind: "extended", detail: missing.map(preview).join(", ") });
			return [...existing, ...structuredClone(missing)];
		}
		if (isObject(base) && isObject(existing) && !insideUnit) {
			const merged: { [key: string]: Json } = { ...existing };
			for (const [key, value] of Object.entries(base)) {
				merged[key] = merge(value, existing[key], path ? `${path}.${key}` : key, units.has(path));
			}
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
