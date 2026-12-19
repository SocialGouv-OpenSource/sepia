/** Operator preferences. Only these bounded, public fields may cross into a worker. */
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parsedAsPi } from "../permissions/json-file.ts";
import { withPiLock } from "./pi-lock.ts";
import { readRegularBytes } from "./regular-file.ts";
import { readProfiles } from "./profiles.ts";
import { strictWorker } from "./strict-control.ts";

export const limits = {
	todoTool: { group: "tools", min: 0, max: 1, initial: 1 },
	questionTool: { group: "tools", min: 0, max: 1, initial: 1 },
	languageTools: { group: "tools", min: 0, max: 1, initial: 1 },
	queueEnter: { group: "chat", min: 0, max: 1, initial: 0 },
	openDetails: { group: "chat", min: 0, max: 1, initial: 0 },
	parallelTools: { group: "loop", min: 0, max: 64, initial: 0 },
	shellTimeout: { group: "shell", min: 0, max: 3_600_000, initial: 0 },
	shellBytes: { group: "shell", min: 0, max: 51_200, initial: 0 },
	depth: { group: "agents", min: 0, max: 2, initial: 2 },
	active: { group: "agents", min: 1, max: 12, initial: 12 },
	concurrency: { group: "agents", min: 1, max: 4, initial: 4 },
	allowChoice: { group: "agents", min: 0, max: 1, initial: 1 },
	searchesPerRun: { group: "web", min: 0, max: 100, initial: 0 },
	searchResults: { group: "web", min: 0, max: 20, initial: 8 },
	fetchChars: { group: "web", min: 0, max: 3_145_728, initial: 40_000 },
	webTimeout: { group: "web", min: 100, max: 30_000, initial: 30_000 },
} as const;
export const groups = ["loop", "shell", "agents", "web", "tools", "chat"] as const;
export type Field = keyof typeof limits;
export const fields = Object.keys(limits) as Field[];
export type Harness = Record<Field, number> & { profile: string | null };
export const defaults: Harness = Object.freeze({
	...Object.fromEntries(fields.map(key => [key, limits[key].initial])) as Record<Field, number>,
	profile: null,
});
const fileOf = (agent: string) => join(agent, "sepia", "harness.json");
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function checkedHarness(value: unknown): Harness | undefined {
	if (!isObject(value) || Object.keys(value).length !== fields.length + 1) return;
	const checked = { ...defaults };
	for (const key of fields) {
		const n = value[key];
		if (!Object.hasOwn(value, key) || typeof n !== "number" || !Number.isSafeInteger(n) || n < limits[key].min || n > limits[key].max) return;
		checked[key] = n;
	}
	if (!Object.hasOwn(value, "profile") || !(value.profile === null || typeof value.profile === "string" && /^pr_[A-Za-z0-9_-]{22}$/.test(value.profile))) return;
	checked.profile = value.profile;
	return checked;
}

export function readHarness(agent: string): Harness | undefined {
	const data = readRegularBytes(fileOf(agent), 4096, { follow: false });
	if ("missing" in data) return defaults;
	if (!("bytes" in data)) return;
	try {
		const row = parsedAsPi(data.bytes.toString("utf8"));
		if (isObject(row) && row.version === 1 && Object.keys(row).length === 2) return checkedHarness(row.values);
	} catch { /* Leave an unreadable or newer file intact. */ }
}

/** Strict workers see only the generated read-only settings file, never the host directory. */
export function runtimeHarness(agent: string): Harness {
	if (!strictWorker()) return readHarness(agent) ?? defaults;
	const data = readRegularBytes("/agent/settings.json", 1 << 20, { follow: false });
	if ("bytes" in data) {
		try {
			const row = parsedAsPi(data.bytes.toString("utf8"));
			if (isObject(row)) return checkedHarness(row.sepiaHarness) ?? defaults;
		} catch { /* Older workers have no overrides. */ }
	}
	return defaults;
}

export function harnessView(agent: string) {
	const values = readHarness(agent);
	return {
		limits, groups, values: values ?? null,
		profiles: readProfiles(agent).profiles.map(({ id, name }) => ({ id, name })),
	};
}

export async function saveHarness(agent: string, before: unknown, after: unknown, stillCurrent?: () => boolean): Promise<"saved" | "conflict" | "invalid" | "unavailable"> {
	const expected = checkedHarness(before), values = checkedHarness(after);
	if (!expected || !values) return "invalid";
	const file = fileOf(agent);
	try {
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
		return await withPiLock(file, () => {
			if (stillCurrent && !stillCurrent()) return "conflict";
			const current = readHarness(agent);
			if (!current) return "unavailable";
			if (JSON.stringify(current) !== JSON.stringify(expected)) return "conflict";
			if (values.profile && !readProfiles(agent).profiles.some(p => p.id === values.profile)) return "invalid";
			const draft = file + "." + process.pid + ".tmp";
			writeFileSync(draft, JSON.stringify({ version: 1, values }, null, 2) + "\n", { flag: "wx", mode: 0o600, flush: true });
			try { renameSync(draft, file); }
			catch (error) { unlinkSync(draft); throw error; }
			return "saved";
		});
	} catch { return "unavailable"; }
}
