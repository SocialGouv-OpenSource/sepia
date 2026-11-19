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
