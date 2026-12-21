import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { COMPACT_DURING_A_QUESTION, COMPACT_DURING_A_RUN, LONGER_LIMITS, ThreadChild } from "../gui/child.ts";
import { type RecordData } from "../gui/dialogs.ts";
import { GuiError } from "../gui/protocol.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import { withTimeout } from "./fixtures/with-timeout.ts";

/** `prelude` runs when the child starts; `logged` is what the child hands the server's console; `running` says whether a run goes; `commandMs` bounds a page's command. */
function child(code: string, requestMs = 2000, prelude = "", running?: () => boolean, commandMs?: number, activity?: { compacting?: () => boolean; agents?: () => readonly string[]; limits?: Readonly<Record<string, number>> }) {
	const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-child-"));
	const seen = path.join(place, "seen.jsonl");
	const records: RecordData[] = [];
	const logged: string[] = [];
	const script = `import { appendFileSync } from 'node:fs'; import { createInterface } from 'node:readline';\nconst send = (record) => process.stdout.write(JSON.stringify(record)+'\\n');\n${prelude}\ncreateInterface({input:process.stdin}).on('line', line => { const request = JSON.parse(line); appendFileSync(${JSON.stringify(seen)}, line+'\\n'); ${code} });`;
	const process = new ThreadChild({ launch: () => ({ program: globalThis.process.execPath, args: ["--input-type=module", "-e", script] }), cwd: place, env: { PATH: globalThis.process.env.PATH, HOME: place, TMPDIR: place, LANG: "C.UTF-8", PI_OFFLINE: "1" }, emit: (record) => records.push(record), log: (line) => logged.push(line), requestMs, commandMs, running, ...activity });
	return { child: process, records, logged, read: () => readFileSync(seen, "utf8").trim().split("\n").map((line) => JSON.parse(line) as RecordData) };
}
/** The longest record of pi's a thread reads: four mebibytes of characters. */
const MAX_RECORD = 4 * 1024 * 1024;
const commands = `send({type:'response',id:request.id,success:true,data:{commands:[{name:'permissions',sourceInfo:{path:${JSON.stringify(path.join(REPO_ROOT, "extensions/permissions/index.ts"))}}}]}});`;

describe("GUI memory control", () => {
	const memory = { type: "prompt", message: "/memory" };
	const own = { name: "memory:2", source: "extension", sourceInfo: { path: path.join(REPO_ROOT, "extensions/ultracode.ts") } };
	const foreign = { ...own, name: "memory", sourceInfo: { path: path.join(REPO_ROOT, "other/extensions/ultracode.ts") } };
	const permissions = { name: "permissions", sourceInfo: { path: path.join(REPO_ROOT, "extensions/permissions/index.ts") } };
	const script = (...entries: unknown[]) => `send({type:"response",id:request.id,success:true,data:request.type==="get_commands"?{commands:${JSON.stringify([permissions, ...entries])}}:{disposition:"handled"}});`;
	const unavailable = (error: unknown) => error instanceof GuiError && error.status === 409 && error.said.code === "memory.unavailable";

	it("refuses memory without a unique invocation from the packaged extension", async () => {
		for (const entries of [[], [foreign], [{ ...own, source: "prompt" }], [{ ...own, source: "skill" }],
			[{ ...own, name: "memory:2 extra" }], [own, { ...own, name: "memory" }], [own, { name: own.name }]]) {
			const run = child(script(...entries));
			try {
				await run.child.trust(REPO_ROOT);
				await assert.rejects(run.child.command(memory), unavailable);
				assert.deepEqual(run.read().map((record) => record.type), ["get_commands", "get_commands"]);
			} finally { await run.child.stop(); }
		}
	});

	it("keeps a dismissed memory prompt unsent and proves its owner first", async () => {
		const prompt = { type: "prompt", message: "@memory When?" };
		for (const trusted of [true, false]) {
			const run = child(script(trusted ? own : foreign));
			try {
				await run.child.trust(REPO_ROOT);
				await assert.rejects(run.child.command(prompt), (e: unknown) =>
					e instanceof GuiError && e.status === 409 && e.said.code === (trusted ? "memory.notSent" : "memory.unavailable"));
				assert.deepEqual(run.read().map(r => r.message ?? r.type), ["get_commands", "get_commands", ...(trusted ? [prompt.message] : [])]);
			} finally { await run.child.stop(); }
		}
	});

	it("proves memory again across forks using only the strict worker package root", async () => {
		const worker = "/opt/sepia/pkg";
		const entry = { ...own, sourceInfo: { path: worker + "/extensions/ultracode.ts" } };
		const supervisor = { ...entry, sourceInfo: { path: "/mnt" + entry.sourceInfo.path } };
		const states = [[entry], [{ ...entry, name: "memory" }], [supervisor]];
		const permission = { ...permissions, sourceInfo: { path: worker + "/extensions/permissions/index.ts" } };
		const run = child(`
			if (request.type === "fork") generation++;
			const commands = [${JSON.stringify(permission)}, ...${JSON.stringify(states)}[generation]];
			send({type:"response",id:request.id,success:true,data:request.type==="get_commands"?{commands}:{disposition:"handled"}});
		`, 2000, "let generation = 0;");
		const fork = { type: "fork", entryId: "first" };
		try {
			await run.child.trust(worker);
			const opening = run.child.command(memory);
			await assert.rejects(run.child.command(fork), { status: 409 });
			await opening;
			const switching = run.child.command(fork);
			await assert.rejects(run.child.command(memory), unavailable);
			await switching;
			run.child.file = "/old.jsonl";
			await assert.rejects(run.child.command(memory), unavailable);
			run.child.file = undefined;
			await run.child.command(memory);
			await run.child.command(fork);
			await assert.rejects(run.child.command(memory), unavailable);
			assert.deepEqual(run.read().map(({ type, message }) => message ?? type), [
				"get_commands", "get_commands", "/memory:2",
				"get_state", "fork", "get_state", "get_state", "get_commands", "/memory",
				"get_state", "fork", "get_state", "get_commands",
			]);
		} finally { await run.child.stop(); }
	});

	it("keeps forks and memory closed on a late recall until Pi answers the original prompt", async () => {
		const run = child(`
			if (request.message === "@memory When?") held = request.id;
			else {
				if (request.type === "get_session_stats") send({type:"response",id:held,success:true,data:{disposition:"handled"}});
				${script(own)}
			}
		`, 2000, "let held;", undefined, undefined, { limits: { prompt: 100 } });
		try {
			await run.child.trust(REPO_ROOT);
			await assert.rejects(run.child.command({ type: "prompt", message: "@memory When?" }), { status: 504 });
			await run.child.command({ type: "get_state" });
			await assert.rejects(run.child.command({ type: "fork", entryId: "first" }), { status: 409 });
			await assert.rejects(run.child.command(memory), unavailable);
			await run.child.command({ type: "get_session_stats" });
			await run.child.command(memory);
			assert.deepEqual(run.read().map(({ type, message }) => message ?? type), [
				"get_commands", "get_commands", "@memory When?", "get_state", "get_session_stats", "get_commands", "/memory:2",
			]);
		} finally { await run.child.stop(); }
	});

	it("keeps memory closed after a fork timeout until pi answers that fork", async () => {
		const run = child(`
			if (request.type === "fork") held = request.id;
			else {
				if (request.type === "get_session_stats") send({type:"response",id:held,success:true,data:{}});
				${script(own)}
			}
		`, 2000, "let held;", undefined, undefined, { limits: { fork: 100 } });
		try {
			await run.child.trust(REPO_ROOT);
			await assert.rejects(run.child.command({ type: "fork", entryId: "first" }), { status: 504 });
			await run.child.command({ type: "get_state" });
			await assert.rejects(run.child.command(memory), unavailable);
			await run.child.command({ type: "get_session_stats" });
			await run.child.command(memory);
			assert.deepEqual(run.read().map(({ type, message }) => message ?? type), [
				"get_commands", "get_state", "fork", "get_state", "get_session_stats", "get_state", "get_commands", "/memory:2",
			]);
		} finally { await run.child.stop(); }
	});

	it("sends the numbered memory control only while the thread is idle", async () => {
		let activity = "";
		const run = child(script(foreign, own), 2000, "", () => activity === "run", undefined, {
			compacting: () => activity === "compact", agents: () => activity === "agents" ? ["agent"] : [],
		});
		try {
			await run.child.trust(REPO_ROOT);
			for (activity of ["run", "compact", "agents"]) await assert.rejects(run.child.command(memory), unavailable);
			activity = "";
			const ordinary = run.child.command({ type: "prompt", message: "ordinary" });
			await assert.rejects(run.child.command(memory), unavailable);
			await ordinary;
			const checking = run.child.command(memory);
			activity = "run";
			await assert.rejects(checking, unavailable);
			activity = "";
			const first = run.child.command(memory);
			await assert.rejects(run.child.command(memory), unavailable);
			await first;
			run.child.dialogs.add({ id: "q", method: "confirm", title: "Question" });
			await assert.rejects(run.child.command(memory), unavailable);
			assert.deepEqual(run.read().map(({ type, message }) => message ?? type), [
				"get_commands", "ordinary", "get_commands", "get_commands", "/memory:2",
			]);
		} finally { await run.child.stop(); }
	});
});

describe("GUI child lifecycle", () => {
	it("gates commands on the shared permissions proof before forwarding them", async () => {
		// pi numbers the second extension that registers a name: this package's command is the one its proof names.
		const decoy = path.join(path.dirname(REPO_ROOT), "elsewhere", "extensions", "permissions", "index.ts");
		const run = child(`send({type:'response',id:request.id,success:true,data:{commands:[{name:'permissions',sourceInfo:{path:${JSON.stringify(decoy)}}},{name:'permissions:2',sourceInfo:{path:${JSON.stringify(path.join(REPO_ROOT, "extensions/permissions/index.ts"))}}}]}});`);
		try {
			await assert.rejects(run.child.command({ type: "prompt", message: "too early" }), (error: GuiError) => { assert.equal(error.status, 409); assert.deepEqual(error.said, { code: "thread.unchecked", params: {} }); return true; });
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
			await assert.rejects(run.child.trust(REPO_ROOT), (error: GuiError) => { assert.equal(error.status, 502); assert.deepEqual(error.said, { code: "pi.noPermissions", params: {} }); return true; });
			await assert.rejects(run.child.command({ type: "prompt", message: "forbidden" }));
			assert.equal(run.child.exited, true);
			assert.deepEqual(run.read().map((record) => record.type), ["get_commands"]);
		} finally { await run.child.stop(); }
	});
	it("reports a child that ends or refuses before its proof as one without this package", async () => {
		for (const [code, why] of [["process.exit(1);", "pi.unprovenStopped"], ["send({type:'response',id:request.id,success:false,error:'<b>refused</b>'});", "pi.unprovenNoCommands"]] as const) {
			const run = child(code);
			try {
				await assert.rejects(run.child.trust(REPO_ROOT), (error: Error & { status?: number; said?: unknown }) => {
					assert.deepEqual(error.said, { code: why, params: {} }); assert.equal(error.status, 502);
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
			await assert.rejects(run.child.trust(REPO_ROOT), (error: GuiError) => { assert.equal(error.status, 502); assert.deepEqual(error.said, { code: "pi.unprovenSilent", params: {} }); return true; });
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
	it("passes over a record longer than a thread reads, refuses its question, rejects the command waiting on it, and keeps the thread", async (t) => {
		// This assertion covers the server console in English, independent of the runner locale.
		const previousLanguage = process.env.SEPIA_LANGUAGE;
		process.env.SEPIA_LANGUAGE = "en";
		t.after(() => { if (previousLanguage === undefined) delete process.env.SEPIA_LANGUAGE; else process.env.SEPIA_LANGUAGE = previousLanguage; });
		// Lines of an exact length: the longest a thread reads, then one character more, for an
		// event, a question and the response to the command that waits.
		const record = `const exactly = (head, tail, length) => head + 'x'.repeat(length - head.length - tail.length) + tail; const most = ${MAX_RECORD};`;
		const big = `${record} process.stdout.write(exactly('{"type":"message_end","message":{"role":"assistant","content":"read ', '"}}', most) + '\\n'); process.stdout.write(exactly('{"type":"agent_end","messages":[{"role":"assistant","content":"', '"}]}', most + 1) + '\\n'); process.stdout.write(exactly('{"type":"extension_ui_request","id":"q-big","method":"select","title":"', '","options":["Autoriser une fois","Refuser"]}', most + 1) + '\\n'); process.stdout.write(exactly('{"id":' + JSON.stringify(request.id) + ',"type":"response","command":"prompt","success":true,"data":{"pad":"', '"}}', most + 1) + '\\n'); send({type:'message_end',message:{role:'assistant',content:'after'}});`;
		const run = child(`if(request.type==='get_commands') { ${commands} } else if(request.type==='prompt') { ${big} } else if(request.type==='get_messages') { send({type:'response',id:request.id,success:true,data:{messages:[]}}); }`);
		try {
			await run.child.trust(REPO_ROOT);
			await assert.rejects(run.child.command({ type: "prompt", message: "go" }), (error: Error & { status?: number; said?: unknown }) => {
				assert.equal(error.status, 502); assert.deepEqual(error.said, { code: "pi.answerTooLarge", params: {} });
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
			assert.deepEqual(run.logged, [
				"Pi wrote a record of 4,194,305 characters (agent_end), more than a thread reads (4,194,304): it was ignored.",
				"Pi wrote a record of 4,194,305 characters (extension_ui_request), more than a thread reads (4,194,304): it was ignored, and its question refused.",
				"Pi wrote a record of 4,194,305 characters (response), more than a thread reads (4,194,304): it was ignored.",
			]);
			assert.deepEqual(await run.child.command({ type: "get_messages" }), { messages: [] });
		} finally { await run.child.stop(); }
	});
	it("keeps a thread whose pi answers a command later than a request waits", async () => {
		// pi answers a prompt once its preflight is over, which may compact the conversation first.
		const run = child(`if(request.type==='get_commands') { ${commands} } else if(request.type==='prompt') { setTimeout(() => send({type:'response',id:request.id,success:true}), 900); } else { send({type:'response',id:request.id,success:true,data:{messages:[]}}); }`, 300);
		try {
			await run.child.trust(REPO_ROOT);
			await assert.rejects(run.child.command({ type: "prompt", message: "go" }), (error: Error & { status?: number; said?: unknown }) => {
				assert.equal(error.status, 504); assert.deepEqual(error.said, { code: "pi.late", params: {} });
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
		for (const outcome of await Promise.all(waiting)) {
			assert.ok(outcome instanceof GuiError);
			assert.equal(outcome.status, 502);
			assert.deepEqual(outcome.said, { code: "pi.stopped", params: {} });
		}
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
	it("refuses a compaction during a run and while a question waits, saying that it would interrupt them, and sends one otherwise, waited for past the request limit", async () => {
		let running = false;
		// pi asks a question at a prompt, and answers a compaction and a reading of the conversation 900 ms after it is asked.
		const run = child(`if(request.type==='get_commands') { ${commands} } else if(request.type==='prompt') { send({type:'extension_ui_request',id:'q',method:'confirm',title:'Continuer ?',message:'?'}); send({type:'response',id:request.id,success:true}); } else if(request.type==='compact'||request.type==='get_messages') { setTimeout(() => send({type:'response',id:request.id,success:true,data:{summary:'résumé',firstKeptEntryId:'e',tokensBefore:5000,estimatedTokensAfter:300,messages:[]}}), 900); }`, 300, "", () => running);
		const refused = (why: string) => (error: Error & { status?: number; said?: { code: string } }) => { assert.equal(error.status, 409); assert.equal(error.said?.code, why); return true; };
		try {
			await run.child.trust(REPO_ROOT);
			running = true;
			await assert.rejects(run.child.command({ type: "compact" }), refused(COMPACT_DURING_A_RUN));
			running = false;
			await run.child.command({ type: "prompt", message: "go" });
			for (const deadline = Date.now() + 5000; run.child.dialogs.replay().length === 0;) { if (Date.now() > deadline) assert.fail("no question"); await new Promise((resolve) => setTimeout(resolve, 10)); }
			await assert.rejects(run.child.command({ type: "compact", customInstructions: "garde tout" }), refused(COMPACT_DURING_A_QUESTION));
			// Neither refused compaction reached pi, and the question still waits.
			assert.deepEqual(run.read().map((record) => record.type), ["get_commands", "prompt"]);
			assert.equal(run.child.dialogs.replay().length, 1);
			run.child.dialogs.answer({ type: "extension_ui_response", id: "q", confirmed: true });
			// Out of a run and of a question, a compaction is sent and waited for past the 300 ms of any other command.
			assert.ok(LONGER_LIMITS.compact >= 10 * 60_000, String(LONGER_LIMITS.compact));
			assert.deepEqual(await run.child.command({ type: "compact", customInstructions: "garde tout" }), { tokensBefore: 5000, estimatedTokensAfter: 300 });
			await assert.rejects(run.child.command({ type: "get_messages" }), (error: Error & { status?: number }) => { assert.equal(error.status, 504); return true; });
			assert.deepEqual(run.read().filter((record) => record.type === "compact").map(({ type, customInstructions }) => ({ type, customInstructions })), [{ type: "compact", customInstructions: "garde tout" }]);
		} finally { await run.child.stop(); }
	});
	it("bounds a page's command by the limit of a command, and the server's own requests by theirs: the proof of the package and the state of the session wait past it", async () => {
		// pi answers every request 800 ms after it is asked: past the 300 ms of a page's command, within the 5 s of the server's own requests.
		const run = child(`setTimeout(() => { if(request.type==='get_commands') { ${commands} } else send({type:'response',id:request.id,success:true,data:{sessionId:'s',sessionFile:'/f.jsonl'}}); }, 800);`, 5000, "", undefined, 300);
		try {
			await run.child.trust(REPO_ROOT);
			assert.deepEqual(await run.child.sessionOf(), { id: "s", file: "/f.jsonl" });
			await assert.rejects(run.child.command({ type: "get_messages" }), (error: Error & { status?: number }) => { assert.equal(error.status, 504); return true; });
		} finally { await run.child.stop(); }
	});
	it("gives a page, of pi's answer about its models, the fields it draws: no address or header of a model, which may carry a key", async () => {
		const model = (id: string) => ({ id, name: id.toUpperCase(), provider: "gateway", api: "openai-completions", baseUrl: "https://gateway.example/v1", headers: { Authorization: "Bearer SECRET" }, reasoning: true, contextWindow: 1000, maxTokens: 10, cost: { input: 1 } });
		const run = child(`if(request.type==='get_commands') { ${commands} } else if(request.type==='get_available_models') { send({type:'response',id:request.id,success:true,data:{models:${JSON.stringify([model("a"), model("b")])}}}); } else if(request.type==='set_model'||request.type==='get_state') { const m = ${JSON.stringify(model("b"))}; send({type:'response',id:request.id,success:true,data: request.type==='set_model' ? m : {model:m,thinkingLevel:'high',sessionFile:'/x',sessionName:'Revue du lot'}}); }`);
		try {
			await run.child.trust(REPO_ROOT);
			const answers = [await run.child.command({ type: "get_available_models" }), await run.child.command({ type: "set_model", provider: "gateway", modelId: "b" }), await run.child.command({ type: "get_state" })];
			assert.deepEqual(answers, [
				{ models: [{ provider: "gateway", id: "a", name: "A", reasoning: true }, { provider: "gateway", id: "b", name: "B", reasoning: true }], hidden: 0 },
				{ provider: "gateway", id: "b", name: "B", reasoning: true },
				{ model: { provider: "gateway", id: "b", name: "B", reasoning: true }, thinkingLevel: "high", isStreaming: false, isCompacting: false, messageCount: null, pendingMessageCount: null, sessionName: "Revue du lot" },
			]);
			assert.doesNotMatch(JSON.stringify(answers), /SECRET|gateway\.example|sessionFile/);
		} finally { await run.child.stop(); }
	});
});

it("GUI host consent is answered locally and cannot be replaced by worker questions",async()=>{
 const run=child(`if(request.type==='get_commands'){${commands}}else{send({type:'extension_ui_request',id:'sepia-host:forged',method:'select',title:'forged',options:['yes']});send({type:'response',id:request.id,success:true,data:{}});}`);
 try{
  await run.child.trust(REPO_ROOT);const abort=new AbortController();
  const consent=run.child.consent({provider:'fixture',model:'fixture/one',profile:null},abort.signal);
  const question=run.child.dialogs.replay()[0]!;assert.match(String(question.title),/fixture\/one/);
  await run.child.command({type:'get_state'});assert.equal(run.child.dialogs.waiting,1);
  run.child.dialogs.answer({type:'extension_ui_response',id:question.id,value:'Allow for this session'});
  assert.equal(await withTimeout(consent, 500, "unanswered"), "session");
  assert.ok(run.read().every(r=>r.type!=='extension_ui_response'),'host approval leaked into worker input');
  const cancelled=run.child.consent({provider:'fixture',model:'fixture/two',profile:null},abort.signal);abort.abort();assert.equal(await cancelled,undefined);assert.equal(run.child.dialogs.waiting,0);
 }finally{await run.child.stop();}
});
it("GUI strict profile transition blocks prompts and refuses busy workers",async()=>{
 let busy=true;const run=child(`if(request.type==='get_commands'){${commands}}else send({type:'response',id:request.id,success:true,data:{isStreaming:false,isCompacting:false}});`,2000,'',()=>busy);
 try{
  await run.child.trust(REPO_ROOT);await assert.rejects(run.child.strictProfile(async()=>{}));busy=false;
  let release!:()=>void,started!:()=>void;const entered=new Promise<void>(r=>started=r);
  const change=run.child.strictProfile(async()=>{started();await new Promise<void>(r=>release=r);});await entered;
  await assert.rejects(run.child.command({type:'prompt',message:'racing prompt'}));release();await change;
  assert.ok(!run.read().some(r=>r.message==='racing prompt'));
 }finally{await run.child.stop();}
});

it("GUI provider-wide host consent describes all models on the account",async()=>{
 const run=child(`if(request.type==='get_commands'){${commands}}`);
 try{
  await run.child.trust(REPO_ROOT);const abort=new AbortController();
  const pending=run.child.consent({provider:'fixture',model:'fixture/one',profile:{id:'pr_'+'A'.repeat(22),name:'Account',provider:'fixture',model:null,thinking:null,classifier:null}},abort.signal);
  try{const question=run.child.dialogs.replay()[0]!;assert.match(String(question.title),/models of fixture, on its currently configured account and endpoint/i);}finally{abort.abort();await pending;}
 }finally{await run.child.stop();}
});

it("GUI strict profile refuses a prompt awaiting worker acceptance",async()=>{
 const run=child(`if(request.type==='get_commands'){${commands}}else if(request.type==='get_state')send({type:'response',id:request.id,success:true,data:{isStreaming:false,isCompacting:false}});`);
 try{
  await run.child.trust(REPO_ROOT);const prompt=run.child.command({type:'prompt',message:'pending user input'});void prompt.catch(()=>{});
  assert.equal(run.child.promptUnanswered,true);let applied=false;
  await assert.rejects(run.child.strictProfile(async()=>{applied=true;}));assert.equal(applied,false);
 }finally{await run.child.stop();}
});
