import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { createTeamDir, sendMessage, writeMember } from "../../extensions/subagents/team.ts";
import { LAUNCHER_CARRIES_THE_PACKAGE } from "../pi-under-test.ts";
import { createSandbox, runSession, type ScriptStep, Session } from "./harness.ts";

const bash = (command: string): ScriptStep => ({ tool: "bash", args: { command } });
const say = (text: string): ScriptStep => ({ text });
const agent = (args: Record<string, unknown>): ScriptStep => ({ tool: "agent", args });
const make = (name: string): string => `node -e "require('fs').writeFileSync('${name}','')"`;
const created = (run: { sandbox: { project: string } }, name: string) => existsSync(path.join(run.sandbox.project, name));

describe("a subagent", () => {
	it("returns its final message to the caller", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "explore", task: "find the entry point" }), say("lead done")], "explore-1": [bash("ls"), say("the entry point is src/main.ts")] },
		});
		assert.equal(run.toolResults.length, 1);
		assert.equal(run.toolResults[0].isError, false);
		assert.equal(run.toolResults[0].text, "the entry point is src/main.ts");
		assert.equal(run.assistantTexts.at(-1), "lead done");
	});

	it("puts its permission question to the user of the calling session", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "general", task: "create the file" }), say("lead done")], "general-1": [bash(make("child.txt")), say("created it")] },
			answer: () => "Autoriser une fois",
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /^\[general-1\] Autorisation requise/);
		assert.equal(created(run, "child.txt"), true);
		assert.equal(run.toolResults[0].text, "created it");
	});

	it("does not act when the user refuses its question", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "general", task: "create the file" }), say("lead done")], "general-1": [bash(make("child.txt")), say("could not")] },
			answer: () => "Refuser",
		});
		assert.equal(created(run, "child.txt"), false);
	});

	it("inherits the caller's permission mode", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "general", task: "create the file" }), say("lead done")], "general-1": [bash(make("child.txt")), say("created it")] },
			args: ["--permission-mode", "bypass"],
		});
		assert.equal(run.dialogs.length, 0);
		assert.equal(created(run, "child.txt"), true);
	});

	it("stays read-only when its definition says so, even under a caller in bypass mode", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "explore", task: "look around" }), say("lead done")], "explore-1": [bash(make("explore.txt")), say("looked around")] },
			args: ["--permission-mode", "bypass"],
		});
		assert.equal(created(run, "explore.txt"), false);
		assert.equal(run.toolResults[0].text, "looked around");
	});

	it("is refused with the list of agent types when the type does not exist", async () => {
		const run = await runSession({ script: { lead: [agent({ agent: "nope", task: "x" }), say("lead done")] } });
		assert.equal(run.toolResults[0].isError, true);
		// The binary carries no agent that connects MCP servers (`NOT_CARRIED` of scripts/payload.mjs).
		const available = LAUNCHER_CARRIES_THE_PACKAGE ? "explore, general, plan, review" : "browser, explore, general, plan, review";
		assert.equal(run.toolResults[0].text.match(/Unknown agent "nope"\. Available: [^\n.]*/)?.[0], `Unknown agent "nope". Available: ${available}`);
	});

	it("runs in parallel with others when given tasks", async () => {
		const run = await runSession({
			script: {
				lead: [agent({ tasks: [{ agent: "explore", task: "a", name: "first" }, { agent: "explore", task: "b", name: "second" }] }), say("lead done")],
				first: [say("answer one")],
				second: [say("answer two")],
			},
		});
		assert.match(run.toolResults[0].text, /### first \(explore\) — completed\n\nanswer one/);
		assert.match(run.toolResults[0].text, /### second \(explore\) — completed\n\nanswer two/);
	});

	it("reports a failed agent without hiding the ones that succeeded", async () => {
		const run = await runSession({
			script: { lead: [agent({ tasks: [{ agent: "explore", task: "a", name: "good" }, { agent: "nope", task: "b" }] }), say("lead done")], good: [say("fine")] },
		});
		assert.equal(run.toolResults[0].isError, false);
		assert.match(run.toolResults[0].text, /### good \(explore\) — completed/);
		assert.match(run.toolResults[0].text, /failed: Unknown agent "nope"/);
	});

	it("completes a long run whose agent_end passes the bound of a record, with its answer and no note", async () => {
		// A hundred reads of 49 KB of random text: pi's agent_end, which carries every message of
		// the run, is longer than MAX_RECORD, and the runner never reads it.
		const lines = randomBytes(36_000).toString("base64").match(/.{1,76}/g) ?? [];
		const reads = Array.from({ length: 100 }, () => bash("cat big.txt"));
		const run = await runSession({
			files: { "big.txt": `${lines.join("\n")}\n` },
			script: { lead: [agent({ agent: "explore", task: "read big.txt", name: "reader" }), say("lead done")], reader: [...reads, say("read it all")] },
		});
		assert.equal(run.toolResults.length, 1);
		assert.equal(run.toolResults[0].isError, false);
		assert.equal(run.toolResults[0].text, "read it all");
		assert.equal(run.assistantTexts.at(-1), "lead done");
	});

	it("cannot be addressed once it has ended", async () => {
		const run = await runSession({
			script: {
				lead: [agent({ agent: "explore", task: "a", name: "gone" }), { tool: "send_message", args: { to: "gone", message: "still there?" } }, say("lead done")],
				gone: [say("bye")],
			},
		});
		assert.equal(run.toolResults[1].isError, true);
		assert.match(run.toolResults[1].text, /Agent "gone" has ended/);
	});

	it("is listed with its status", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "explore", task: "map the code", name: "scout" }), { tool: "list_agents", args: {} }, say("lead done")], scout: [say("mapped")] },
		});
		assert.match(run.toolResults[1].text, /- lead \(you\) \[lead, running\]/);
		assert.match(run.toolResults[1].text, /- scout \[explore, stopped\] — map the code/);
	});
});

describe("agents talking to each other", () => {
	it("a background agent asks the lead, gets the answer in its context, and reports back", async () => {
		const sandbox = createSandbox({
			script: {
				lead: [
					agent({ agent: "general", name: "worker", task: "ask the lead for the code word", background: true }),
					say("worker started"),
					// Next run, started by the worker's question:
					{ tool: "send_message", args: { to: "worker", message: "the code word is heliotrope" } },
					say("answered the worker"),
				],
				worker: [
					{ tool: "send_message", args: { to: "lead", message: "what is the code word?" } },
					say("waiting for the code word"),
					// Next turn, started by the lead's answer: repeat what arrived.
					{ echo: "I was told: " },
				],
			},
		});
		const session = new Session(sandbox, () => undefined);
		try {
			const first = await session.prompt("go");
			assert.match(first.toolResults[0].text, /Agent "worker" \(general\) is running in the background/);

			const transcript = await session.until(
				(seen) => seen.customMessages.some((message) => message.includes("I was told:")),
				"the worker's reply to the lead's answer",
			);
			const question = transcript.customMessages.find((message) => message.startsWith('Message from agent "worker"'));
			assert.ok(question?.includes("what is the code word?"), JSON.stringify(transcript.customMessages));
			const report = transcript.customMessages.find((message) => message.includes("I was told:"));
			assert.match(report ?? "", /^Background agent "worker" \(general\) finished a turn\./);
			// The echo shows the lead's message as the worker's model received it.
			assert.match(report ?? "", /I was told: Message from agent "lead":\n\nthe code word is heliotrope/);
		} finally {
			await session.close();
		}
	});

	it("two subagents exchange a message while both run", async () => {
		const run = await runSession({
			script: {
				lead: [
					agent({
						tasks: [
							{ agent: "general", name: "asker", task: "ask responder" },
							{ agent: "general", name: "responder", task: "wait for a question" },
						],
					}),
					say("lead done"),
				],
				// Each one waits long enough for the other to be on the team before writing or reading.
				asker: [bash("sleep 2"), { tool: "send_message", args: { to: "responder", message: "ping from asker" } }, say("sent")],
				responder: [bash("sleep 4"), { echo: "heard: " }],
			},
			args: ["--permission-mode", "bypass"],
		});
		assert.match(run.toolResults[0].text, /### asker \(general\) — completed\n\nsent/);
		assert.match(run.toolResults[0].text, /heard: Message from agent "asker":\n\nping from asker/);
	});
});

describe("a session started inside another agent's environment", () => {
	it("leads its own team instead of reading the mailbox it inherited", async () => {
		// The environment of an outer agent: its team directory, with a message waiting for its lead.
		const outerTeam = createTeamDir();
		const now = Date.now();
		for (const name of ["lead", "outsider"]) {
			writeMember(outerTeam, { name, agent: "general", task: "", status: "running", startedAt: now, updatedAt: now });
		}
		sendMessage(outerTeam, "outsider", "lead", "this message belongs to the outer session");

		const sandbox = createSandbox({ script: { lead: [agent({ agent: "explore", task: "look" }), say("lead done")], "explore-1": [say("looked")] } });
		sandbox.env.PI_CLAW_TEAM_DIR = outerTeam;
		const session = new Session(sandbox, () => undefined);
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults[0].text, "looked");
			// Longer than the mailbox poll interval, so a wrongly watched inbox would have been read.
			await new Promise((resolve) => setTimeout(resolve, 2500));
			assert.deepEqual(session.transcript.customMessages, []);
		} finally {
			await session.close();
		}
	});
});

describe("harness tools in a session", () => {
	it("ask_user returns the option the user picked", async () => {
		const run = await runSession({
			script: {
				lead: [
					{ tool: "ask_user", args: { question: "Which database?", options: [{ label: "Postgres", description: "what the project uses" }, { label: "SQLite" }] } },
					say("done"),
				],
			},
			answer: (request) => request.options?.find((option) => option.startsWith("SQLite")),
		});
		assert.equal(run.dialogs[0].title, "Which database?");
		assert.deepEqual(run.dialogs[0].options, ["Postgres — what the project uses", "SQLite", "Autre réponse…"]);
		assert.equal(run.toolResults[0].text, "The user answered: SQLite");
	});

	it("ask_user takes a free-text answer", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "ask_user", args: { question: "Which port?" } }, say("done")] },
			answer: () => "8443",
		});
		assert.equal(run.toolResults[0].text, "The user answered: 8443");
	});

	it("todo accepts a list and rejects an unknown status", async () => {
		const run = await runSession({
			script: {
				lead: [
					{ tool: "todo", args: { todos: [{ content: "Read the code", status: "completed" }, { content: "Write the fix", status: "in_progress" }] } },
					{ tool: "todo", args: { todos: [{ content: "x", status: "started" }] } },
					say("done"),
				],
			},
		});
		assert.equal(run.toolResults[0].text, "Task list updated (1/2 done; in progress: Write the fix).");
		assert.equal(run.toolResults[1].isError, true);
	});

	it("the word ultracode in a prompt hands the model the orchestration playbook, once", async () => {
		const sandbox = createSandbox({ script: { lead: [say("first"), say("second")] } });
		const session = new Session(sandbox, () => undefined);
		try {
			await session.prompt("ultracode: refactor the parser");
			const transcript = await session.prompt("ultracode again");
			const playbooks = transcript.customMessages.filter((message) => message.startsWith("Ultracode is on for this request"));
			assert.equal(playbooks.length, 1);
		} finally {
			await session.close();
		}
	});

	it("a prompt without the word gets no playbook", async () => {
		const run = await runSession({ script: { lead: [say("plain")] }, prompt: "refactor the parser" });
		assert.deepEqual(run.customMessages, []);
	});
});
