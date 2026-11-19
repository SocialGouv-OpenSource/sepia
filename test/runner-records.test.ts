import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { MAX_RECORD } from "../extensions/shared/record-reader.ts";
import { AgentProcess } from "../extensions/subagents/runner.ts";

function scripted(code: string, handlers: { onMessage?: (message: { role: string; content: string }) => void; onSkip?: (skip: { type?: unknown; length: number }) => void } = {}) {
	let exited!: () => void;
	const closed = new Promise<void>((resolve) => { exited = resolve; });
	const seen: { type?: string; [key: string]: unknown }[] = [];
	const process = new AgentProcess({
		command: globalThis.process.execPath,
		args: ["--input-type=module", "-e", code],
		cwd: globalThis.process.cwd(),
		env: { PATH: globalThis.process.env.PATH },
		onRecord: (record) => seen.push(record),
		onRecordSkipped: handlers.onSkip,
		onMessage: (message) => handlers.onMessage?.(message as unknown as { role: string; content: string }),
		onUiRequest: async () => undefined,
		onSettled: () => {},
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
		const code = `import { randomBytes } from 'node:crypto'; import { createInterface } from 'node:readline'; createInterface({input:process.stdin}).once('line', line => { const id=JSON.parse(line).id; const big=()=>randomBytes(${MAX_RECORD}).toString('base64url'); const end=JSON.stringify({type:'agent_end',messages:[big()]}); const lost=JSON.stringify({type:'message_end',message:{role:'user',content:big()}}); const next=JSON.stringify({type:'message_end',message:{role:'user',content:'next'}}); process.stdout.write(end+'\\n'+lost+'\\n'+next+'\\n'+JSON.stringify({type:'response',id,success:true,data:{commands:[]}})+'\\n',()=>process.exit(0)); });`;
		const run = scripted(code, { onMessage: (message) => messages.push(message.content), onSkip: (skip) => skipped.push(skip) });
		await run.process.commands();
		await run.closed;
		assert.deepEqual(messages, ["next"]);
		assert.deepEqual(skipped.map((skip) => skip.type), ["message_end"]);
	});

	it("cancels an oversize question and lets the child continue", async () => {
		const code = `import { randomBytes } from 'node:crypto'; import { createInterface } from 'node:readline'; let command; createInterface({input:process.stdin}).on('line', line => { const request=JSON.parse(line); if(request.type==='get_commands') { command=request.id; setTimeout(()=>process.exit(2),4000); const huge=JSON.stringify({type:'extension_ui_request',id:'question-1',method:'confirm',message:randomBytes(${MAX_RECORD}).toString('base64url')}); process.stdout.write(huge+'\\n'); } else if(request.type==='extension_ui_response') { process.stdout.write(JSON.stringify({type:'response',id:command,success:true,data:{commands:[{name:String(request.cancelled),sourceInfo:{path:'answered'}}]}})+'\\n',()=>process.exit(0)); } });`;
		const run = scripted(code);
		const commands = await run.process.commands();
		await run.closed;
		assert.deepEqual(commands, [{ name: "true", path: "answered" }]);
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
