/**
 * How far a page's command went, as the GUI's server says it (`delivery` of `/api/command` and
 * `/api/new`, `Stage` of gui/child.ts): `refused` before pi's input was written, `answered` once pi's
 * response was read, `unknown` written and not answered. Held for each way a command goes, never by
 * its status: one status (503, 400) stands on both sides of the write. And a send the page names
 * (`send`): named again, it is answered as the first was, and never written to pi twice.
 */
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import * as server from "../gui/server.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import { homeBeside } from "./fixtures/gui-home.ts";
import { check, COMMANDED, ERROR } from "./fixtures/gui-l9a-api.ts";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");
/**
 * A child that proves this package and writes every line it reads to `seen`; a prompt's message
 * says what it answers: `ok` succeeds, `no` is refused by pi, `quiet` is never answered, `exit`
 * ends the child without an answer, `wait:<file>` answers once that file is there.
 */
const script = (seen: string) => `import { appendFileSync, existsSync } from 'node:fs'; import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
	appendFileSync(${JSON.stringify(seen)}, line + '\\n');
	const request = JSON.parse(line);
	if (request.type === 'get_commands') { send({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] } }); return; }
	const message = String(request.message ?? '');
	if (message === 'no') send({ type: 'response', id: request.id, success: false, error: 'busy' });
	else if (message === 'quiet') {}
	else if (message === 'exit') process.exit(3);
	else if (message.startsWith('wait:')) { const poll = setInterval(() => { if (existsSync(message.slice(5))) { clearInterval(poll); send({ type: 'response', id: request.id, success: true }); } }, 10); }
	else send({ type: 'response', id: request.id, success: true });
});`;

async function served(commandMs = 800) {
	const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-delivery-"));
	const seen = path.join(place, "seen.jsonl");
	writeFileSync(seen, "");
	const gui = await server.startGui({ cwd: place, env: { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, commandMs, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script(seen)] }) });
	const post = async (route: string, data: unknown) => {
		const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: typeof data === "string" ? data : JSON.stringify(data) });
		return { status: response.status, body: (await response.json()) as Record<string, unknown> };
	};
	/** The prompts the child read, by their message. */
	const prompts = () => readFileSync(seen, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => line.type === "prompt").map((line) => line.message);
	return { gui, place, post, prompts };
}
const prompt = (thread: unknown, message: string, send?: string) => ({ thread, command: { type: "prompt", message }, ...(send === undefined ? {} : { send }) });
const NAME = "AAAAAAAAAAAAAAAAAAAAAA";
/** How many names of a send a thread keeps (64 where the server says none). */
const MAX_SENDS = (server as { MAX_SENDS?: number }).MAX_SENDS ?? 64;

describe("how far a page's command went, as the GUI's server says it", () => {
	it("says refused for every way a command or a new thread stops before pi's input is written, answered once pi answered, its refusal included, and unknown once written and not answered", async (t) => {
		t.mock.method(console, "error", () => {});
		const s = await served();
		try {
			// A new thread: refused, whatever stops it.
			const bad = await s.post("new", { nothing: true });
			assert.deepEqual([bad.status, bad.body.delivery], [400, "refused"]);
			const { status, body: made } = await s.post("new", { path: s.place });
			assert.equal(status, 201);
			const id = made.id;
			// Before the write: the route's own checks, the thread's, a body too large, a forwarded command refused, a send name refused.
			const before = [
				await s.post("command", prompt("no-such-thread", "ok")),
				await s.post("command", { thread: id, command: { type: "bash", command: "true" } }),
				await s.post("command", prompt(id, "ok", "too short")),
				await s.post("command", "{not json"),
			];
			for (const refused of before) {
				assert.equal(refused.body.delivery, "refused", JSON.stringify(refused));
				assert.deepEqual(check(ERROR, refused.body), []);
			}
			assert.deepEqual(s.prompts(), []);
			// Answered: a prompt pi took, and one pi refused, with the status of a refusal.
			const ok = await s.post("command", prompt(id, "ok"));
			assert.deepEqual([ok.status, ok.body], [200, { delivery: "answered" }]);
			assert.deepEqual(check(COMMANDED, ok.body), []);
			const no = await s.post("command", prompt(id, "no"));
			assert.deepEqual([no.status, no.body], [400, { error: "pi.refused", params: { detail: "busy" }, delivery: "answered" }]);
			// Unknown: written, then pi late.
			const quiet = await s.post("command", prompt(id, "quiet"));
			assert.deepEqual([quiet.status, quiet.body], [504, { error: "pi.late", params: {}, delivery: "unknown" }]);
			// Unknown: written, then the child ended without an answer; refused, once it has ended.
			const exit = await s.post("command", prompt(id, "exit"));
			assert.deepEqual([exit.status, exit.body.delivery], [502, "unknown"]);
			const after = await s.post("command", prompt(id, "ok"));
			assert.equal(after.body.delivery, "refused", JSON.stringify(after));
			assert.deepEqual(s.prompts(), ["ok", "no", "quiet", "exit"]);
		} finally { await s.gui.close(); }
	});

	it("answers a send named again as the first was, awaited while it goes, and never writes it to pi twice; writes it again once nothing of it was taken", async (t) => {
		t.mock.method(console, "error", () => {});
		const s = await served();
		try {
			const { body: made } = await s.post("new", { path: s.place });
			const id = made.id;
			// Named again while the first goes: one write, one answer for both.
			const gate = path.join(s.place, "go");
			const first = s.post("command", prompt(id, `wait:${gate}`, `${NAME}01`));
			await new Promise((resolve) => setTimeout(resolve, 100));
			const again = s.post("command", prompt(id, `wait:${gate}`, `${NAME}01`));
			await new Promise((resolve) => setTimeout(resolve, 100));
			appendFileSync(gate, "");
			assert.deepEqual([await first, await again].map((answer) => [answer.status, answer.body.delivery]), [[200, "answered"], [200, "answered"]]);
			// Named again once answered, or once written with no answer: answered from what the server kept.
			const quiet = await s.post("command", prompt(id, "quiet", `${NAME}02`));
			assert.equal(quiet.body.delivery, "unknown");
			assert.deepEqual(await s.post("command", prompt(id, "quiet", `${NAME}02`)), quiet);
			assert.deepEqual((await s.post("command", prompt(id, `wait:${gate}`, `${NAME}01`))).body, { delivery: "answered" });
			// Refused by pi: nothing taken, the same name writes it again.
			assert.equal((await s.post("command", prompt(id, "no", `${NAME}03`))).body.delivery, "answered");
			assert.equal((await s.post("command", prompt(id, "no", `${NAME}03`))).status, 400);
			// Unnamed sends are each written.
			await s.post("command", prompt(id, "ok"));
			await s.post("command", prompt(id, "ok"));
			assert.deepEqual(s.prompts(), [`wait:${gate}`, "quiet", "no", "no", "ok", "ok"]);
			// The thread keeps the latest MAX_SENDS names: past them, the oldest is written again.
			for (let at = 0; at < MAX_SENDS; at++) await s.post("command", prompt(id, "ok", `${NAME}${String(at).padStart(4, "0")}x`));
			const written = s.prompts().length;
			await s.post("command", prompt(id, "ok", `${NAME}${String(MAX_SENDS - 1).padStart(4, "0")}x`));
			assert.equal(s.prompts().length, written);
			await s.post("command", prompt(id, "quiet", `${NAME}02`));
			assert.equal(s.prompts().length, written + 1);
		} finally { await s.gui.close(); }
	});
});
