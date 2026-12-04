import assert from "node:assert/strict";
import { it } from "node:test";
import { processLanguage, tr } from "../extensions/shared/words.ts";
import { ask, distinctLabels } from "../extensions/shared/dialogs.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ThreadState, MAX_TAILS } from "../gui/thread-state.ts";
import { page } from "./fixtures/gui-page.ts";

it("extension words use their process language without changing the page's or interpreting parameter text", () => {
	assert.equal(processLanguage({ SEPIA_LANGUAGE: "en", LANG: "fr_FR.UTF-8" }), "en");
	assert.equal(processLanguage({ LANG: "de_DE.UTF-8" }), "en");
	assert.equal(processLanguage({ SEPIA_LANGUAGE: "invalid", LANG: "fr_FR.UTF-8" }), "en");
	assert.equal(tr("dialog.nextPage", { page: "{of}", of: 3 }, { SEPIA_LANGUAGE: "en" }), "Continue (page {of}/3)");
	assert.equal(tr("dialog.nextPage", { page: 2, of: 3 }, { SEPIA_LANGUAGE: "fr" }), "Suite (page 2/3)");
});

it("a page sends its resolved language for a new child, a resumed child and the snapshot of an existing thread", async () => {
	for (const language of ["en", "fr"]) {
		const requests: { url: string; body: Record<string, unknown> }[] = [];
		const p = await page("", (url, body) => {
			requests.push({ url, body: body as Record<string, unknown> });
			return { status: 200, body: url === "/api/events" ? "{\"type\":\"heartbeat\"}\n" : url === "/api/sessions" ? { groups: [], skipped: [], searched: null } : { id: "live", name: "Live" } };
		}, undefined, undefined, undefined, { languages: [language] });
		const threads = await p.module("threads.js") as { startThread(choice: unknown): Promise<unknown>; select(id: string, name: string): Promise<unknown> };
		await threads.startThread({ private: true });
		await threads.select("existing", "Existing");
		const sessions = await p.module("sessions.js") as { openSession(session: unknown): Promise<unknown> };
		await sessions.openSession({ handle: "saved" });
		for (const route of ["/api/new", "/api/open", "/api/events"]) {
			const sent = requests.filter(request => request.url === route);
			assert.ok(sent.length > 0, route);
			assert.ok(sent.every(request => request.body.language === language), JSON.stringify(sent));
		}
	}
});

it("a reconnecting page gets image markers in its own language without changing tool text or retaining both variants in snapshots", () => {
	const state = new ThreadState(() => 123);
	const original = "[Image de 2 Kio, non affichée] {count}";
	state.take({ type: "tool_execution_update", toolCallId: "image", toolName: "read", partialResult: { content: [{ type: "text", text: original }, { type: "image", bytes: 2048, omitted: true }] } });
	const tail = (language: "en" | "fr") => (state.snapshot(language).calls as { tail: string }[])[0].tail;
	assert.equal(tail("en"), `${original}\n[Image of 2 KiB, not shown]`);
	assert.equal(tail("fr"), `${original}\n[Image de 2 Kio, non affichée]`);
	assert.equal(tail("en"), `${original}\n[Image of 2 KiB, not shown]`);
	assert.doesNotMatch(JSON.stringify(state.snapshot("en")), /localized/);
	state.take({ type: "tool_execution_update", toolCallId: "image", toolName: "read", partialResult: { content: [{ type: "text", text: "replacement, no image" }] } });
	assert.equal(tail("en"), "replacement, no image");
	assert.equal(tail("fr"), "replacement, no image");
	state.take({ type: "tool_execution_update", toolCallId: "image", toolName: "read", partialResult: { content: [{ type: "image", bytes: 2048, omitted: true }] } });
	for (let index = 0; index < MAX_TAILS; index++) state.take({ type: "tool_execution_update", toolCallId: `later-${index}`, toolName: "read", partialResult: { content: [{ type: "text", text: "later" }] } });
	assert.equal(tail("fr"), undefined);
});

it("extension paging speaks English or French while options retain their positional identity", async () => {
	const kept = process.env.SEPIA_LANGUAGE;
	try {
		for (const language of ["en", "fr"]) {
			process.env.SEPIA_LANGUAGE = language;
			const calls: string[][] = [];
			const ctx = { mode: "rpc", sessionManager: {}, ui: { select: async (_title: string, options: string[]) => { calls.push(options); return options[0]; } } } as unknown as ExtensionContext;
			const chosen = await ask(ctx, ui => ui.choose(`Header\n\n${"line\n".repeat(400)}`, ["Same", "Same"]));
			assert.equal(chosen, 0);
			assert.ok(calls.length > 1);
			assert.match(calls[0][0], language === "en" ? /^Continue \(page / : /^Suite \(page /);
			assert.equal(calls[0][1], language === "en" ? "Cancel" : "Annuler");
			assert.deepEqual(calls.at(-1), ["Same", "Same (2)"]);
		}
		assert.deepEqual(distinctLabels(["Continue (page 2/3)", "Suite (page 2/3)"]), ["Continue (page 2/3) (1)", "Suite (page 2/3) (2)"]);
	} finally { if (kept === undefined) delete process.env.SEPIA_LANGUAGE; else process.env.SEPIA_LANGUAGE = kept; }
});
