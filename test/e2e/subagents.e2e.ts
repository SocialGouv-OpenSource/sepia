import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { MAX_RECORD } from "../../extensions/shared/record-reader.ts";
import { createTeamDir, sendMessage, writeMember } from "../../extensions/subagents/team.ts";
import { LAUNCHER_CARRIES_THE_PACKAGE } from "../pi-under-test.ts";
import { createSandbox, runSession, type ScriptStep, Session } from "./harness.ts";

const bash = (command: string): ScriptStep => ({ tool: "bash", args: { command } });
const say = (text: string): ScriptStep => ({ text });
const agent = (args: Record<string, unknown>): ScriptStep => ({ tool: "agent", args });
const make = (name: string): string => `node -e "require('fs').writeFileSync('${name}','')"`;
const created = (run: { sandbox: { project: string } }, name: string) => existsSync(path.join(run.sandbox.project, name));
/** The source of a pattern for what the calling model is told of a message of an agent's that passed the bound of a record. */
const LOST_MESSAGE = (name: string): string => `A message_end record of agent "${name}" \\(\\d+ characters\\) passed the ${MAX_RECORD}-character limit of a record and was skipped: the result above may lack that message\\.`;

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

	it("refuses an oversized team record without reserving the agent name", async () => {
		const run = await runSession({
			script: {
				lead: [
					agent({ agent: "explore", name: "worker", task: "é".repeat(512 * 1024) }),
					agent({ agent: "explore", name: "worker", task: "short task" }),
					say("lead done"),
				],
				worker: [say("started with the short task")],
			},
		});
		assert.match(run.toolResults[0].text, /Could not register agent "worker": Team record exceeds 1048576 bytes/);
		assert.equal(run.toolResults[1].text, "started with the short task");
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

	it("says what of its records was lost after its result, however long the result", async () => {
		const long = Array.from({ length: 1500 }, (_, index) => `line ${String(index).padStart(4, "0")} of the agent's long first answer`).join("\n");
		const run = await runSession({
			script: { lead: [agent({ agent: "general", task: "report" }), say("lead done")], "general-1": [{ calls: [{ tool: "bash", args: { command: "ls" } }], text: long }, say("x".repeat(MAX_RECORD + 1000))] },
		});
		const note = new RegExp(`^${LOST_MESSAGE("general-1")}$`);
		const [result] = run.toolResults;
		// The answer cut as long answers are, then what was lost, whole.
		const [clipped, cut, ...said] = result.text.split("\n\n");
		assert.ok(long.startsWith(clipped) && clipped.length < long.length, result.text.slice(0, 200));
		assert.match(cut, /^\[Output truncated: \d+ bytes omitted\.\]$/);
		assert.equal(said.length, 1, result.text.slice(-500));
		assert.match(said[0], note);
		const structured = result.structured as { results: { output: string; notes?: string[] }[] };
		assert.equal(structured.results[0].output, long);
		assert.equal(structured.results[0].notes?.length, 1);
		assert.match(structured.results[0].notes?.[0] ?? "", note);
	});

	it("keeps the result of its turn when it starts another one nobody waits for", async () => {
		// An extension of the test's own makes the agent start another turn the moment its first one
		// ends, as a message from another agent would, and notify past the bound of a record in it.
		// That turn is cut by the end of the agent's input, which pi reads at once, or, where the
		// agent reads the end of its input only once the turn has answered (a model that answers at
		// once), it answers first: pi writes nothing more once it has read that end.
		for (const answered of [false, true]) {
			const later = answered ? [say("a turn nobody waits for")] : [bash("sleep 5"), say("a turn nobody waits for")];
			const sandbox = createSandbox({ script: { lead: [agent({ agent: "general", task: "report" }), say("lead done")], "general-1": [say("the answer"), ...later] } });
			const extension = path.join(path.dirname(sandbox.project), "again.ts");
			writeFileSync(extension, `export default function (pi) {
	let turns = 0;
	pi.on("agent_start", (_event, ctx) => {
		if (!process.env.SEPIA_AGENT_NAME || ++turns !== 2) return;
		if (${answered}) process.stdin.pause();
		ctx.ui.notify("n".repeat(${MAX_RECORD} + 10), "info");
	});
	pi.on("message_end", (event) => { if (turns === 2 && event.message.role === "assistant") setTimeout(() => process.stdin.resume(), 100); });
	pi.on("agent_settled", () => { if (process.env.SEPIA_AGENT_NAME && turns === 1) pi.sendMessage({ customType: "again", content: "another turn", display: false }, { triggerTurn: true }); });
}
`);
			const session = new Session(sandbox, () => undefined, ["-e", extension]);
			try {
				const transcript = await session.prompt("go");
				const what = answered ? "a later turn that answered" : "a later turn cut short";
				assert.equal(transcript.toolResults[0]?.text, "the answer", what);
				assert.equal(transcript.toolResults[0]?.isError, false, what);
				assert.equal((transcript.toolResults[0]?.structured as { results: { status: string }[] }).results[0].status, "completed", what);
				assert.deepEqual(transcript.notifications.filter((notification) => notification.includes("au-delà de la limite")), [], what);
			} finally {
				await session.close();
			}
		}
	});

	it("says that a notification of its that passed the bound was not shown, and nothing of a status it drew", async () => {
		// An extension of the test's own, which the lead is given and passes on to its agent, notifies and draws a status past the bound in the agent.
		const sandbox = createSandbox({ script: { lead: [agent({ agent: "general", task: "report" }), say("lead done")], "general-1": [say("the agent's answer")] } });
		const extension = path.join(path.dirname(sandbox.project), "loud.ts");
		writeFileSync(extension, `export default function (pi) { pi.on("agent_start", (_event, ctx) => { if (!process.env.SEPIA_AGENT_NAME) return; ctx.ui.setStatus("loud", "s".repeat(${MAX_RECORD} + 10)); ctx.ui.notify("n".repeat(${MAX_RECORD} + 10), "info"); }); }\n`);
		const session = new Session(sandbox, () => undefined, ["-e", extension]);
		try {
			const transcript = await session.prompt("go");
			assert.match(transcript.toolResults[0]?.text ?? "", new RegExp(`^the agent's answer\\n\\nAn extension_ui_request record of agent "general-1" \\(\\d+ characters\\) passed the ${MAX_RECORD}-character limit of a record and was skipped: a notification of the agent's was not shown\\.$`));
			assert.equal(transcript.notifications.filter((notification) => notification.includes("au-delà de la limite")).length, 1, JSON.stringify(transcript.notifications.map((notification) => notification.slice(0, 200))));
		} finally {
			await session.close();
		}
	});

	it("reports each later turn in the background with what that turn wrote, and what of it was lost", async () => {
		const big = "x".repeat(MAX_RECORD + 1000);
		const sandbox = createSandbox({
			script: {
				lead: [
					agent({ agent: "general", name: "worker", task: "report", background: true }),
					say("worker started"),
					// Each report of the worker starts a run of the lead, which asks for the next turn.
					...[2, 3, 4, 5, 6, 7].flatMap((turn) => [{ tool: "send_message", args: { to: "worker", message: `turn ${turn}` } }, say(`asked for turn ${turn}`)]),
					say("lead saw turn seven"),
					say("lead saw the worker end"),
				],
				worker: [
					say("TURN-ONE-RESULT"),
					// Turn 2: its first message passes the bound of a record, its last one holds no text.
					{ calls: [{ tool: "bash", args: { command: "ls" } }], text: big },
					say(""),
					// Turn 3: the model fails.
					{ error: "the scripted model gave up" },
					// Turn 4: its only message passes the bound.
					say(big),
					// Turn 5: its first message passes the bound, and the agent lists the team while it works.
					{ calls: [{ tool: "list_agents", args: {} }], text: big },
					{ echoResult: "listed: " },
					// Turn 6: every message arrives, and none holds text.
					bash("ls"),
					say(""),
					// Turn 7: an answer, then the agent's process is killed while it waits for the next message.
					bash("(sleep 3; kill -9 $PPID) >/dev/null 2>&1 &"),
					say("TURN-SEVEN-RESULT"),
				],
			},
		});
		// Keep the full oversized records and multiple stream chunks without hundreds of thousands of faux updates.
		sandbox.env.SEPIA_FAKE_PIECE = "65536";
		const session = new Session(sandbox, () => "Autoriser une fois");
		try {
			await session.prompt("go");
			const reports = (seen: { customMessages: string[] }) => seen.customMessages.filter((message) => message.startsWith('Background agent "worker" (general) finished a turn.'));
			const seen = await session.until((transcript) => reports(transcript).length >= 8, "the worker's report of its end");
			const results = reports(seen).map((report) => /<result>\n([\s\S]*)\n<\/result>/.exec(report)?.[1]);
			const lost = LOST_MESSAGE("worker");
			assert.equal(results[0], "TURN-ONE-RESULT");
			assert.match(results[1] ?? "", new RegExp(`^\\(no output\\)\\n\\n${lost}$`));
			assert.equal(results[2], "It failed: the scripted model gave up");
			assert.match(results[3] ?? "", new RegExp(`^\\(no output\\)\\n\\n${lost}$`));
			// The agent is at work from the start of its turn, before any message of it arrives.
			assert.match(results[4] ?? "", new RegExp(`^listed: [\\s\\S]*- worker \\(you\\) \\[general, running\\] — report\\n\\n${lost}$`));
			assert.equal(results[5], "(no output)");
			assert.equal(results[6], "TURN-SEVEN-RESULT");
			assert.match(results[7] ?? "", /^It failed: The agent process ended unexpectedly \(signal SIGKILL\)/);
			assert.doesNotMatch(results[7] ?? "", /TURN-SEVEN-RESULT/);
		} finally {
			await session.close();
		}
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
		sandbox.env.SEPIA_TEAM_DIR = outerTeam;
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
		assert.equal(run.toolResults[0].text, "The user chose option 2 of 2: SQLite");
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
