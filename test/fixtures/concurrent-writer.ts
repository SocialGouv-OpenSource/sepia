/**
 * A writer of an agent directory's files, run as a process of its own so that several write at
 * once: `node concurrent-writer.ts <kind> <agent directory> <prefix> <count>`. Each kind writes
 * `count` entries named `<prefix><n>`, one at a time, and prints a JSON line of what it did:
 *
 * - `models`: a provider definition each, through `saveProvider`, reading the revision first and
 *   reading again when the write is refused as a conflict (another writer wrote meanwhile);
 * - `credential`: a key each, through `saveProvider`, for providers models.json does not define;
 * - `pi-auth`: a key each, through pi 1.5.2's own `AuthStorage` (its file, its lock);
 * - `profiles`: a profile each, through `addProfile`.
 *
 * It waits for the file `<agent directory>/go` before its first write, so that the writers start
 * together.
 */
import { existsSync } from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { addProfile } from "../../extensions/shared/profiles.ts";
import { readModels, saveProvider } from "../../extensions/shared/provider-store.ts";

const [kind, agentDir, prefix, countText] = process.argv.slice(2);
const count = Number(countText);
while (!existsSync(path.join(agentDir, "go"))) await sleep(5);

const outcomes: string[] = [];
let conflicts = 0;
const piAuth =
	kind === "pi-auth"
		? ((await import(new URL("../../node_modules/@earendil-works/pi-coding-agent/dist/core/auth-storage.js", import.meta.url).href)) as {
				AuthStorage: { create(file: string): { modify(provider: string, change: () => Promise<unknown>): Promise<unknown> } };
			}).AuthStorage.create(path.join(agentDir, "auth.json"))
		: undefined;
for (let n = 0; n < count; n++) {
	const id = `${prefix}${n}`;
	if (kind === "models") {
		for (;;) {
			const read = readModels(agentDir);
			if ("refused" in read) throw new Error(`models.json unreadable at ${id}`);
			const saved = await saveProvider(agentDir, {
				id,
				expected: read.revision,
				definition: { name: id, baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", key: "none", models: [{ id: "m", reasoning: false, images: false, contextWindow: 1000 }] },
			});
			if (saved.ok) break;
			if ("refused" in saved && saved.refused === "conflict") {
				conflicts++;
				continue;
			}
			throw new Error(`${id}: ${JSON.stringify(saved)}`);
		}
	} else if (kind === "credential") {
		const read = readModels(agentDir);
		if ("refused" in read) throw new Error(`models.json unreadable at ${id}`);
		const saved = await saveProvider(agentDir, { id, expected: read.revision, credential: `key-${id}` });
		if (!saved.ok) throw new Error(`${id}: ${JSON.stringify(saved)}`);
	} else if (kind === "pi-auth") {
		await piAuth!.modify(id, async () => ({ type: "api_key", key: `key-${id}` }));
	} else if (kind === "profiles") {
		const changed = await addProfile(agentDir, { name: id, provider: "anthropic" });
		if (!changed.ok) throw new Error(`${id}: ${JSON.stringify(changed)}`);
	} else {
		throw new Error(`unknown kind ${kind}`);
	}
	outcomes.push(id);
}
console.log(JSON.stringify({ written: outcomes.length, conflicts }));
