import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { editable, printable } from "../extensions/shared/visible.ts";
import { startGui } from "../gui/server.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");
/** A child that proves this package, and writes to its error output at its start, for a prompt and when its input ends. */
const script = `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
process.stderr.write('MARK-start \\x1b[31mrouge\\x1b[39m\\x1b[2J <img src=x>\\n');
const input = createInterface({ input: process.stdin });
input.on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') send({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] } });
	else { process.stderr.write('MARK-prompt\\n'); send({ type: 'message_end', message: { role: 'assistant', content: 'réponse' } }); send({ type: 'response', id: request.id, success: true }); }
});
input.on('close', () => process.stderr.write('MARK-end\\n'));`;

describe("the GUI server and the error output of a thread's child", () => {
	it("writes it to the server's console under the name of the thread, and into no record or answer the page gets", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const place = mkdtempSync(path.join(os.tmpdir(), "pi-claw-gui-server-"));
		const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, HOME: place, TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script] }) });
		const page: string[] = [];
		const api = async (route: string, data: unknown = {}) => {
			const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Pi-Claw-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) });
			const text = await response.text(); page.push(text);
			assert.ok(response.ok, text);
			return JSON.parse(text) as Record<string, unknown>;
		};
		try {
			const { id } = await api("new");
			const controller = new AbortController();
			const events = await fetch(`${gui.origin}/api/events`, { method: "POST", headers: { Origin: gui.origin, "X-Pi-Claw-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify({ thread: id }), signal: controller.signal });
			const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
			let streamed = "";
			await api("command", { thread: id, command: { type: "prompt", message: "go" } });
			while (!streamed.includes("réponse")) {
				const chunk = await reader.read(); if (chunk.done) break;
				streamed += chunk.value;
			}
			page.push(streamed);
			await api("threads");
			await api("end", { thread: id });
			controller.abort();
		} finally { await gui.close(); }
		assert.match(page.join("\n"), /réponse/);
		assert.doesNotMatch(page.join("\n"), /MARK/);
		assert.deepEqual(logged.mock.calls.map((call) => call.arguments), [["[Fil 1] MARK-start rouge\\x1b[2J <img src=x>"], ["[Fil 1] MARK-prompt"], ["[Fil 1] MARK-end"]]);
	});
});

describe("the page the GUI server serves", () => {
	it("spells text out with the package's own printable(), from the file the server serves at the URL text.js imports", async () => {
		const gui = await startGui({ launch: () => { throw new Error("must not start"); } });
		try {
			const served = async (url: string | URL) => {
				const response = await fetch(url);
				assert.equal(response.status, 200, String(url)); assert.equal(response.headers.get("content-type"), "text/javascript; charset=utf-8");
				return response.text();
			};
			const text = await served(`${gui.origin}/text.js`);
			const specifiers = [...text.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]);
			assert.deepEqual(specifiers, ["../../extensions/shared/visible.ts"]);
			// What a browser does: resolve the import from /text.js, fetch it, and link it to text.js.
			const visible = await served(new URL(specifiers[0], `${gui.origin}/text.js`));
			const asData = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
			const linked = text.replace(`"${specifiers[0]}"`, JSON.stringify(asData(visible)));
			const page = await import(asData(linked)) as { visibleText(value: unknown): string; editableText(value: unknown): string };
			for (let code = 0; code <= 0x10ffff; code++) {
				const sample = `a${String.fromCodePoint(code)}b`;
				if (page.visibleText(sample) !== printable(sample) || page.editableText(sample) !== editable(sample)) assert.fail(`U+${code.toString(16).padStart(4, "0")}: the page gives ${JSON.stringify([page.visibleText(sample), page.editableText(sample)])}, the package ${JSON.stringify([printable(sample), editable(sample)])}`);
			}
		} finally { await gui.close(); }
	});
});
