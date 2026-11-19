import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { ThreadChild } from "../gui/child.ts";
import { type RecordData } from "../gui/dialogs.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

/** `prelude` runs when the child starts; `logged` is what the child hands the server's console. */
function child(code: string, requestMs = 2000, prelude = "") {
	const place = mkdtempSync(path.join(os.tmpdir(), "pi-claw-gui-child-"));
	const seen = path.join(place, "seen.jsonl");
	const records: RecordData[] = [];
	const logged: string[] = [];
	const script = `import { appendFileSync } from 'node:fs'; import { createInterface } from 'node:readline';\nconst send = (record) => process.stdout.write(JSON.stringify(record)+'\\n');\n${prelude}\ncreateInterface({input:process.stdin}).on('line', line => { const request = JSON.parse(line); appendFileSync(${JSON.stringify(seen)}, line+'\\n'); ${code} });`;
	const process = new ThreadChild({ launch: () => ({ program: globalThis.process.execPath, args: ["--input-type=module", "-e", script] }), cwd: place, env: { PATH: globalThis.process.env.PATH, HOME: place, TMPDIR: place, LANG: "C.UTF-8", PI_OFFLINE: "1" }, emit: (record) => records.push(record), log: (line) => logged.push(line), requestMs });
	return { child: process, records, logged, read: () => readFileSync(seen, "utf8").trim().split("\n").map((line) => JSON.parse(line) as RecordData) };
}
/** The longest record of pi's a thread reads: four mebibytes of characters. */
const MAX_RECORD = 4 * 1024 * 1024;
const commands = `send({type:'response',id:request.id,success:true,data:{commands:[{name:'permissions',sourceInfo:{path:${JSON.stringify(path.join(REPO_ROOT, "extensions/permissions/index.ts"))}}}]}});`;

describe("GUI child lifecycle", () => {
	it("gates commands on the shared permissions proof before forwarding them", async () => {
		// pi numbers the second extension that registers a name: this package's command is the one its proof names.
		const decoy = path.join(path.dirname(REPO_ROOT), "elsewhere", "extensions", "permissions", "index.ts");
		const run = child(`send({type:'response',id:request.id,success:true,data:{commands:[{name:'permissions',sourceInfo:{path:${JSON.stringify(decoy)}}},{name:'permissions:2',sourceInfo:{path:${JSON.stringify(path.join(REPO_ROOT, "extensions/permissions/index.ts"))}}}]}});`);
		try {
			await assert.rejects(run.child.command({ type: "prompt", message: "too early" }), /pas vérifiées/);
			await run.child.trust(REPO_ROOT);
			assert.equal(run.child.permissionCommand, "permissions:2");
			await run.child.command({ type: "prompt", message: "ready" });
			assert.deepEqual(run.read().map((record) => record.type), ["get_commands", "prompt"]);
		} finally { await run.child.stop(); }
		assert.equal(run.child.exited, true);
	});
	it("stops a child without package permissions before any prompt can reach it", async () => {
		// A `permissions` command of another extension, as pi names it, is no proof.
		const decoy = path.join(path.dirname(REPO_ROOT), "elsewhere", "extensions", "permissions", "index.ts");
		const run = child(`send({type:'response',id:request.id,success:true,data:{commands:[{name:'permissions',sourceInfo:{path:${JSON.stringify(decoy)}}},{name:'permissions:2',sourceInfo:{path:${JSON.stringify(decoy)}}}]}});`);
		try {
			await assert.rejects(run.child.trust(REPO_ROOT), /^Error: Pi n’a pas chargé les permissions de ce paquet\.$/);
			await assert.rejects(run.child.command({ type: "prompt", message: "forbidden" }));
			assert.equal(run.child.exited, true);
			assert.deepEqual(run.read().map((record) => record.type), ["get_commands"]);
		} finally { await run.child.stop(); }
	});
	it("reports a child that ends or refuses before its proof as one without this package", async () => {
		for (const [code, why] of [["process.exit(1);", /^Pi s’est arrêté : /], ["send({type:'response',id:request.id,success:false,error:'<b>refused</b>'});", /^Pi n’a pas listé ses commandes : /]] as const) {
			const run = child(code);
			try {
				await assert.rejects(run.child.trust(REPO_ROOT), (error: Error & { status?: number }) => {
					assert.match(error.message, why); assert.match(error.message, /rien ne montre qu’il a chargé les permissions de ce paquet\.$/); assert.equal(error.status, 502);
					return true;
				});
				await assert.rejects(run.child.command({ type: "prompt", message: "forbidden" }));
				assert.equal(run.child.exited, true);
				assert.deepEqual(run.read().map((record) => record.type), ["get_commands"]);
			} finally { await run.child.stop(); }
		}
	});
	it("times out a silent handshake and kills a child that ignores termination", async () => {
		const run = child("process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);", 300);
		try {
			await assert.rejects(run.child.trust(REPO_ROOT), /^Error: Pi ne répond plus : rien ne montre qu’il a chargé les permissions de ce paquet\.$/);
			assert.equal(run.child.exited, true);
			assert.deepEqual(run.read().map((record) => record.type), ["get_commands"]);
		} finally { await run.child.stop(); }
	});
	it("hands its error output to the log line by line, shown as text and without colours, and never to what it emits", async () => {
		// A line split across writes, a character split across chunks, colours, an erase, a long line, and a last line without its end.
		const prelude = "process.stderr.write('MARK-start \\x1b[31mrouge\\x1b[39m\\x1b[2J <b>x</b>\\n');";
		const later = "const bytes = Buffer.from('lit é\\n'); process.stderr.write('MARK-sp'); setTimeout(() => { process.stderr.write(bytes.subarray(0, 5)); setTimeout(() => { process.stderr.write(Buffer.concat([bytes.subarray(5), Buffer.from('MARK-'+'x'.repeat(5000)+'\\nMARK-last')])); send({type:'message_end',message:{role:'assistant',content:'réponse'}}); send({type:'response',id:request.id,success:true}); }, 10); }, 10);";
		const run = child(`if(request.type==='get_commands') { ${commands} } else { ${later} }`, 2000, prelude);
		try {
			await run.child.trust(REPO_ROOT);
			await run.child.command({ type: "prompt", message: "go" });
			await new Promise((resolve) => setTimeout(resolve, 80));
		} finally { await run.child.stop(); }
		assert.ok(run.records.some((record) => record.type === "message_end"));
		assert.doesNotMatch(JSON.stringify(run.records), /MARK/);
		assert.deepEqual(run.logged, ["MARK-start rouge\\x1b[2J <b>x</b>", "MARK-split é", `MARK-${"x".repeat(4091)}…`, "MARK-last"]);
	});
	it("passes over a record longer than a thread reads, refuses its question, rejects the command waiting on it, and keeps the thread", async () => {
		// Lines of an exact length: the longest a thread reads, then one character more, for an
		// event, a question and the response to the command that waits.
		const record = `const exactly = (head, tail, length) => head + 'x'.repeat(length - head.length - tail.length) + tail; const most = ${MAX_RECORD};`;
		const big = `${record} process.stdout.write(exactly('{"type":"message_end","message":{"role":"assistant","content":"read ', '"}}', most) + '\\n'); process.stdout.write(exactly('{"type":"agent_end","messages":[{"role":"assistant","content":"', '"}]}', most + 1) + '\\n'); process.stdout.write(exactly('{"type":"extension_ui_request","id":"q-big","method":"select","title":"', '","options":["Autoriser une fois","Refuser"]}', most + 1) + '\\n'); process.stdout.write(exactly('{"id":' + JSON.stringify(request.id) + ',"type":"response","command":"prompt","success":true,"data":{"pad":"', '"}}', most + 1) + '\\n'); send({type:'message_end',message:{role:'assistant',content:'after'}});`;
		const run = child(`if(request.type==='get_commands') { ${commands} } else if(request.type==='prompt') { ${big} } else if(request.type==='get_messages') { send({type:'response',id:request.id,success:true,data:{messages:[]}}); }`);
		try {
			await run.child.trust(REPO_ROOT);
			await assert.rejects(run.child.command({ type: "prompt", message: "go" }), (error: Error & { status?: number }) => {
				assert.equal(error.status, 502); assert.match(error.message, /^La réponse de pi dépasse ce qu’un fil lit/);
				return true;
			});
			const deadline = Date.now() + 10_000;
			while (!run.records.some((record) => record.type === "message_end" && (record.message as RecordData).content === "after")) {
				if (Date.now() > deadline) assert.fail(JSON.stringify(run.records.map((record) => record.type)));
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			assert.equal(run.child.exited, false);
			assert.deepEqual(run.records.map((record) => record.type === "message_end" ? `message_end ${String((record.message as RecordData).content).length}` : record.type), [`message_end ${MAX_RECORD - '{"type":"message_end","message":{"role":"assistant","content":"'.length - '"}}'.length}`, "record_skipped", "record_skipped", "record_skipped", "message_end 5"]);
			assert.deepEqual(run.records.filter((record) => record.type === "record_skipped"), [
				{ type: "record_skipped", recordType: "agent_end", length: MAX_RECORD + 1 },
				{ type: "record_skipped", recordType: "extension_ui_request", length: MAX_RECORD + 1, refused: true },
				{ type: "record_skipped", recordType: "response", length: MAX_RECORD + 1 },
			]);
			// Nobody can read the question: it is refused, and never queued.
			assert.deepEqual(run.child.dialogs.replay(), []);
			assert.ok(run.read().some((line) => line.type === "extension_ui_response" && line.id === "q-big" && line.cancelled === true));
			assert.equal(run.logged.length, 3);
			for (const line of run.logged) assert.match(line, new RegExp(`^Pi a écrit un enregistrement de ${MAX_RECORD + 1} caractères \\((agent_end|extension_ui_request|response)\\)`));
			assert.deepEqual(await run.child.command({ type: "get_messages" }), { messages: [] });
		} finally { await run.child.stop(); }
	});
	it("keeps a thread whose pi answers a command later than a request waits", async () => {
		// pi answers a prompt once its preflight is over, which may compact the conversation first.
		const run = child(`if(request.type==='get_commands') { ${commands} } else if(request.type==='prompt') { setTimeout(() => send({type:'response',id:request.id,success:true}), 900); } else { send({type:'response',id:request.id,success:true,data:{messages:[]}}); }`, 300);
		try {
			await run.child.trust(REPO_ROOT);
			await assert.rejects(run.child.command({ type: "prompt", message: "go" }), (error: Error & { status?: number }) => {
				assert.equal(error.status, 504); assert.equal(error.message, "Pi n’a pas encore répondu ; le fil continue, et ce qu’il fait s’affiche ici.");
				return true;
			});
			await new Promise((resolve) => setTimeout(resolve, 900));
			assert.equal(run.child.exited, false);
			assert.deepEqual(await run.child.command({ type: "get_messages" }), { messages: [] });
		} finally { await run.child.stop(); }
	});
	it("holds at most 32 commands waiting for pi", async () => {
		const run = child(`if(request.type==='get_commands') { ${commands} }`, 10_000);
		const waiting: Promise<unknown>[] = [];
		try {
			await run.child.trust(REPO_ROOT);
			for (let index = 0; index < 32; index++) waiting.push(run.child.command({ type: "get_messages" }).catch((error: Error) => error));
			await assert.rejects(run.child.command({ type: "get_messages" }), (error: Error & { status?: number }) => { assert.equal(error.status, 429); return true; });
		} finally { await run.child.stop(); }
		// Each of the 32 was sent, and is answered by the end of the thread.
		for (const outcome of await Promise.all(waiting)) assert.match(String((outcome as Error).message), /s’est arrêté/);
		assert.equal(run.read().filter((line) => line.type === "get_messages").length, 32);
	});
	it("decodes UTF-8 split across chunks and cancels pending questions at shutdown", async () => {
		const run = child(`if(request.type==='get_commands') { ${commands} } else if(request.type==='prompt') { const bytes=Buffer.from(JSON.stringify({type:'extension_ui_request',method:'input',id:'q',title:'é漢字'})+'\\n'); const at=bytes.indexOf(Buffer.from('é'))+1; process.stdout.write(bytes.subarray(0,at)); setTimeout(()=>{ process.stdout.write(bytes.subarray(at)); send({type:'response',id:request.id,success:true}); },10); }`);
		try {
			await run.child.trust(REPO_ROOT); await run.child.command({ type: "prompt", message: "go" });
			await new Promise((resolve) => setTimeout(resolve, 80));
			assert.equal(run.child.dialogs.replay()[0]?.title, "é漢字");
		} finally { await run.child.stop(); }
		assert.ok(run.read().some((record) => record.type === "extension_ui_response" && record.cancelled === true));
		assert.deepEqual(run.child.dialogs.replay(), []);
	});
});
