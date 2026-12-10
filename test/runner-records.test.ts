import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { MAX_RECORD } from "../extensions/shared/record-reader.ts";
import { skippedNote } from "../extensions/subagents/index.ts";
import { type AgentExit, AgentProcess, DIALOG_METHODS, READ_RECORDS } from "../extensions/subagents/runner.ts";

function scripted(code: string, handlers: { onSettled?: (aborted: boolean) => void; onMessage?: (message: { role: string; content: string }) => void; onSkip?: (skip: { type?: unknown; length: number }) => void; onUiRequest?: (request: { method: string }) => void } = {}) {
	let exited!: (exit: AgentExit) => void;
	const closed = new Promise<AgentExit>((resolve) => { exited = resolve; });
	const seen: { type?: string; [key: string]: unknown }[] = [];
	const process = new AgentProcess({
		command: globalThis.process.execPath,
		args: ["--input-type=module", "-e", code],
		cwd: globalThis.process.cwd(),
		env: { PATH: globalThis.process.env.PATH },
		onRecord: (record) => seen.push(record),
		onRecordSkipped: handlers.onSkip,
		onMessage: (message) => handlers.onMessage?.(message as unknown as { role: string; content: string }),
		onUiRequest: async (request) => { handlers.onUiRequest?.(request); return undefined; },
		onSettled: aborted => handlers.onSettled?.(aborted),
		onExit: exited,
	});
	process.start();
	return { process, seen, closed };
}

describe("subagent RPC stream", () => {
	it("delivers a character split between stdout byte chunks intact", async () => {
		const messages: string[] = [];
		const code = `import { createInterface } from 'node:readline'; createInterface({input:process.stdin}).once('line', line => { const id=JSON.parse(line).id; const bytes=Buffer.from(JSON.stringify({type:'message_end',message:{role:'user',content:'été 🦊'}})+'\\n'); const cut=bytes.indexOf(Buffer.from('🦊'))+2; process.stdout.write(bytes.subarray(0,cut)); setTimeout(()=>{process.stdout.write(bytes.subarray(cut)); process.stdout.write(JSON.stringify({type:'response',id,success:true,data:{commands:[]}})+'\\n',()=>process.exit(0));},10); });`;
		const run = scripted(code, { onMessage: (message) => messages.push(message.content) });
		await run.process.commands();
		await run.closed;
		assert.deepEqual(messages, ["été 🦊"]);
	});

	it("rejects an oversize response and reads the next record", async () => {
		const skipped: { type?: unknown; length: number }[] = [];
		const messages: string[] = [];
		const code = `import { randomBytes } from 'node:crypto'; import { createInterface } from 'node:readline'; createInterface({input:process.stdin}).once('line', line => { const id=JSON.parse(line).id; const huge=JSON.stringify({type:'response',id,success:true,data:randomBytes(${MAX_RECORD}).toString('base64url')}); const next=JSON.stringify({type:'message_end',message:{role:'user',content:'next'}}); process.stdout.write(huge+'\\n'+next+'\\n',()=>process.exit(0)); });`;
		const run = scripted(code, { onMessage: (message) => messages.push(message.content), onSkip: (skip) => skipped.push(skip) });
		await assert.rejects(run.process.commands(), /response.*exceeds|response.*too large|record.*exceeds/i);
		await run.closed;
		assert.deepEqual(messages, ["next"]);
		assert.equal(skipped.length, 1);
		assert.equal(skipped[0].type, "response");
		assert.ok(skipped[0].length > MAX_RECORD);
	});

	it("passes over an oversize record it never reads without a word, and reports one it reads", async () => {
		const skipped: { type?: unknown; length: number }[] = [];
		const messages: string[] = [];
		const code = `import { randomBytes } from 'node:crypto'; import { createInterface } from 'node:readline'; createInterface({input:process.stdin}).once('line', line => { const id=JSON.parse(line).id; const big=()=>randomBytes(${MAX_RECORD}).toString('base64url'); const end=JSON.stringify({type:'agent_end',messages:[big()]}); const start=JSON.stringify({type:'agent_start',pad:big()}); const lost=JSON.stringify({type:'message_end',message:{role:'user',content:big()}}); const next=JSON.stringify({type:'message_end',message:{role:'user',content:'next'}}); process.stdout.write(end+'\\n'+start+'\\n'+lost+'\\n'+next+'\\n'+JSON.stringify({type:'response',id,success:true,data:{commands:[]}})+'\\n',()=>process.exit(0)); });`;
		const run = scripted(code, { onMessage: (message) => messages.push(message.content), onSkip: (skip) => skipped.push(skip) });
		await run.process.commands();
		await run.closed;
		assert.deepEqual(messages, ["next"]);
		assert.deepEqual(skipped.map((skip) => skip.type), ["agent_start", "message_end"]);
	});

	it("cancels an oversize question and lets the child continue", async () => {
		const code = `import { randomBytes } from 'node:crypto'; import { createInterface } from 'node:readline'; let command; createInterface({input:process.stdin}).on('line', line => { const request=JSON.parse(line); if(request.type==='get_commands') { command=request.id; setTimeout(()=>process.exit(2),4000); const huge=JSON.stringify({type:'extension_ui_request',id:'question-1',method:'confirm',message:randomBytes(${MAX_RECORD}).toString('base64url')}); process.stdout.write(huge+'\\n'); } else if(request.type==='extension_ui_response') { process.stdout.write(JSON.stringify({type:'response',id:command,success:true,data:{commands:[{name:String(request.cancelled),sourceInfo:{path:'answered'}}]}})+'\\n',()=>process.exit(0)); } });`;
		const run = scripted(code);
		const commands = await run.process.commands();
		await run.closed;
		assert.deepEqual(commands, [{ name: "true", path: "answered" }]);
	});

	it("ends a run whose agent exited while a process it left holds its output, with that output read to its end", async () => {
		for (const held of ["stdout", "stderr"]) {
			const messages: string[] = [];
			// The process left behind holds one output for a minute, and says its number; the agent's last record and last error output have no line end.
			const stdio = held === "stdout" ? "['ignore', 'inherit', 'ignore']" : "['ignore', 'ignore', 'inherit']";
			const code = `import { spawn } from 'node:child_process'; const kept = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: ${stdio}, detached: true }); kept.unref(); const say = (content) => JSON.stringify({ type: 'message_end', message: { role: 'user', content } }); process.stdout.write(say(String(kept.pid)) + '\\n' + say('last words')); process.stderr.write('last line', () => process.exit(3));`;
			const run = scripted(code, { onMessage: (message) => messages.push(message.content) });
			try {
				const ended = await Promise.race([run.closed, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 5000).unref())]);
				assert.deepEqual(ended && { code: ended.code, signal: ended.signal }, { code: 3, signal: null }, `the run never ended while a process held its ${held}`);
				assert.deepEqual(messages.slice(1), ["last words"], held);
				assert.equal(run.process.stderr, "last line", held);
			} finally {
				if (messages[0]) process.kill(Number(messages[0]), "SIGKILL");
				await run.closed;
			}
		}
	});

	it("puts to nobody a question an agent asks once its input has ended", async () => {
		const methods: string[] = [];
		// As pi may while it shuts down: a question, then a notification, once its input has ended.
		const code = `process.stdin.resume(); process.stdin.on('end', () => { const ask = (method) => process.stdout.write(JSON.stringify({ type: 'extension_ui_request', id: method, method, title: 't', message: 'm' }) + '\\n'); ask('confirm'); ask('notify'); setTimeout(() => process.exit(0), 300); });`;
		const run = scripted(code, { onUiRequest: (request) => methods.push(request.method) });
		await run.process.stop(2000);
		assert.equal((await run.closed).code, 0);
		assert.deepEqual(methods, ["notify"]);
	});

	it("keeps only the decoded tail of long random stderr", async () => {
		const value = randomBytes(5000).toString("base64url") + "🦊";
		const code = `const bytes=Buffer.from(${JSON.stringify(value)}); const cut=bytes.length-2; process.stderr.write(bytes.subarray(0,cut)); setTimeout(()=>process.stderr.write(bytes.subarray(cut),()=>process.exit(0)),10);`;
		const run = scripted(code);
		await run.closed;
		assert.equal(run.process.stderr, value.slice(-2000));
		assert.equal(run.process.stderr.length, 2000);
	});

	it("never starts the stderr tail inside a surrogate pair", async () => {
		// 2000 UTF-16 units from the end of 1500 foxes and an "x" start on the low half of a fox.
		const value = `${"🦊".repeat(1500)}x`;
		const run = scripted(`process.stderr.write(${JSON.stringify(value)},()=>process.exit(0));`);
		await run.closed;
		assert.equal(run.process.stderr, value.slice(-1999));
	});
});

describe("what the calling model is told of an agent's record that passed the bound", () => {
	const told = (type: unknown, method?: unknown) => skippedNote("worker", { type, method, length: MAX_RECORD + 1 });
	const after = `record of agent "worker" (${MAX_RECORD + 1} characters) passed the ${MAX_RECORD}-character limit of a record and was skipped: `;

	it("says a question was cancelled, a notification not shown, and nothing of a request the session never shows", () => {
		for (const method of DIALOG_METHODS) assert.equal(told("extension_ui_request", method), `An extension_ui_request ${after}the question it asked was cancelled.`);
		assert.equal(told("extension_ui_request", "notify"), `An extension_ui_request ${after}a notification of the agent's was not shown.`);
		// relayDialog shows a notification and asks a question; it draws no status, widget, title or editor text.
		for (const method of ["setStatus", "setWidget", "setTitle", "set_editor_text"]) assert.equal(told("extension_ui_request", method), undefined, method);
		assert.equal(told("extension_ui_request"), `An extension_ui_request ${after}what it held is missing.`);
	});

	it("says what each kind it reads held, with the article its name takes", () => {
		assert.equal(told("message_end"), `A message_end ${after}the result above may lack that message.`);
		assert.equal(told("response"), `A response ${after}the command it answered failed.`);
		assert.equal(told("agent_start"), `An agent_start ${after}the start of the agent's turn was not seen.`);
		assert.equal(told("agent_settled"), `An agent_settled ${after}the end of the agent's turn was not seen.`);
		for (const kind of READ_RECORDS) assert.doesNotMatch(told(kind, "notify") ?? "", /what it held is missing/, kind);
		assert.equal(told(7), `An unknown ${after}what it held is missing.`);
		assert.equal(told("constructor"), `A constructor ${after}what it held is missing.`);
		assert.equal(told("odd\x1b[2J"), `An odd\\x1b[2J ${after}what it held is missing.`);
	});
});


it("AgentProcess propagates aborted settlement rather than claiming success", async () => {
 const outcomes: boolean[] = [];
 const run = scripted(`process.stdout.write(JSON.stringify({type:'agent_settled',aborted:true})+'\\n',()=>process.exit(0));`, { onSettled: aborted => outcomes.push(aborted) });
 await run.closed; assert.deepEqual(outcomes, [true]);
});
it("AgentProcess concurrent stop callers share one physical shutdown", async () => {
 const run = scripted(`process.stdin.resume(); process.stdin.on('end',()=>setTimeout(()=>process.exit(0),10));`);
 const first = run.process.stop(), second = run.process.stop();
 assert.equal(first, second); await first; await run.closed; assert.equal(run.process.exited, true);
});
