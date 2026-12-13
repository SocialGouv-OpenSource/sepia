/**
 * A configuration of the pilot: which arm runs a task, on which track, and what that arm is
 * declared to run with. The contract asks that each configuration record the harness version, the
 * model, the permissions, the sandbox mode, the tools, the token and spend limits, and the cache
 * conditions: `declared` holds them as the configuration's author states them. A configuration is
 * a JSON file, read as data and held to this schema like a task.
 */
import * as path from "node:path";
import { isContainedRelative, type Problem, readBoundedFile } from "./corpus/schema.ts";

/** The arms the runner knows. Only `scripted` runs in this lot; the others are refused before anything starts. */
export const ARMS = ["scripted", "sepia", "claude-code"] as const;
export type ArmName = (typeof ARMS)[number];

/**
 * `same-model`: the same model and version under comparable budgets in both products.
 * `best-declared`: each product's explicitly declared best-supported configuration.
 * `synthetic`: a scripted arm that exercises the runner; it says nothing of a product.
 */
export const TRACKS = ["same-model", "best-declared", "synthetic"] as const;
export type Track = (typeof TRACKS)[number];

const DECLARED = ["version", "model", "permissions", "sandbox", "tools", "limits", "cache"] as const;
export type Declared = Record<(typeof DECLARED)[number], string>;

export interface Configuration {
	schema: 1;
	id: string;
	arm: ArmName;
	track: Track;
	model: string;
	declared: Declared;
	/** The script of a scripted arm, relative to the configuration's folder. */
	steps?: string;
}

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The configuration a parsed JSON value is, or the problems that keep it from being one. */
export function validateConfiguration(value: unknown, file: string): { configuration: Configuration } | { problems: Problem[] } {
	const problems: Problem[] = [];
	const problem = (at: string, message: string) => problems.push({ file, at, message });
	if (typeof value !== "object" || value === null || Array.isArray(value)) return { problems: [{ file, at: "", message: "must be an object" }] };
	const top = value as Record<string, unknown>;
	const keys = ["schema", "id", "arm", "track", "model", "declared", "steps"];
	for (const key of Object.keys(top)) if (!keys.includes(key)) problem(`/${key}`, "is not a key of the schema");
	for (const key of keys.slice(0, 6)) if (!(key in top)) problem(`/${key}`, "is missing");
	if (top.schema !== 1) problem("/schema", "must be 1");
	if (typeof top.id !== "string" || !ID.test(top.id)) problem("/id", `must match ${ID}`);
	if (!(ARMS as readonly unknown[]).includes(top.arm)) problem("/arm", `must be one of ${ARMS.join(", ")}`);
	if (!(TRACKS as readonly unknown[]).includes(top.track)) problem("/track", `must be one of ${TRACKS.join(", ")}`);
	if (typeof top.model !== "string" || top.model.trim() === "" || top.model.length > 200) problem("/model", "must be a non-empty string of at most 200 characters");
	const declared = top.declared;
	if (typeof declared !== "object" || declared === null || Array.isArray(declared)) problem("/declared", "must be an object");
	else {
		const fields = declared as Record<string, unknown>;
		for (const key of Object.keys(fields)) if (!(DECLARED as readonly string[]).includes(key)) problem(`/declared/${key}`, "is not a key of the schema");
		for (const key of DECLARED) {
			const text = fields[key];
			if (typeof text !== "string" || text.trim() === "" || text.length > 2000) problem(`/declared/${key}`, "must be a non-empty string of at most 2000 characters");
		}
	}
	if (top.arm === "scripted") {
		if (typeof top.steps !== "string" || !isContainedRelative(top.steps)) problem("/steps", "a scripted arm names its script by a relative path without '.', '..' or an empty part");
		if (top.track !== "synthetic") problem("/track", 'a scripted arm says nothing of a product: its track is "synthetic"');
	} else if ("steps" in top) problem("/steps", "only a scripted arm has a script");
	else if (top.track === "synthetic") problem("/track", 'only a scripted arm is on the "synthetic" track');
	if (problems.length > 0) return { problems };
	return { configuration: top as unknown as Configuration };
}

/** One configuration file. */
export function loadConfiguration(file: string): { configuration: Configuration; bytes: Buffer } | { problems: Problem[] } {
	let bytes: Buffer;
	try {
		bytes = readBoundedFile(file, 1 << 20);
	} catch (error) {
		return { problems: [{ file, at: "", message: (error as Error).message }] };
	}
	let value: unknown;
	try {
		value = JSON.parse(bytes.toString("utf8"));
	} catch (error) {
		return { problems: [{ file, at: "", message: `is no JSON: ${(error as Error).message}` }] };
	}
	const result = validateConfiguration(value, file);
	return "configuration" in result ? { configuration: result.configuration, bytes } : result;
}

/** The script a scripted configuration names, as a path. */
export function stepsFileOf(configuration: Configuration, configurationFile: string): string {
	if (configuration.steps === undefined) throw new Error(`The configuration ${configuration.id} has no script`);
	return path.join(path.dirname(configurationFile), configuration.steps);
}
