/**
 * What the binary ships with this package, in real sessions: the deny and ask rules of the
 * store's `config/permissions.json`, read as a layer under the user's file, and the store's
 * `config/AGENTS.md`, handed to the model of every pi process of that version. A checkout ships
 * neither: its rules and its instructions are what `task apply` puts in the agent directory.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { LAUNCHER_CARRIES_THE_PACKAGE, PACKAGE_ROOT } from "../pi-under-test.ts";
import { createSandbox, FAKE_PROVIDER, type Sandbox, type ScriptStep, Session } from "./harness.ts";

/** A line the shipped instructions hold, and no other text of a session. */
const INSTRUCTIONS = readFileSync(path.join(PACKAGE_ROOT, "config", "AGENTS.md"), "utf8").split("\n").find((line) => line.startsWith("This pi installation is configured by pi-claw")) ?? "";
const occurrences = (text: string, part: string): number => text.split(part).length - 1;

const ONLY_THE_BINARY = LAUNCHER_CARRIES_THE_PACKAGE ? false : "the pi under test is no launcher that carries the package (PI_CLAW_LAUNCHER_CARRIES_PACKAGE): a checkout ships no rules and no instructions of its own, `task apply` puts them in the agent directory";
const ONLY_A_CHECKOUT = LAUNCHER_CARRIES_THE_PACKAGE ? "the pi under test carries the package: it ships its rules and its instructions" : false;

const READ_THE_SECRET: ScriptStep = { tool: "read", args: { path: ".env" } };

/**
 * A session the binary starts as a user would: a data root of the test's own, where the store
 * is extracted, and no agent directory named, so that the binary's own is used, fresh. The
 * scripted providers are handed on the command line: nothing is written in that directory.
 */
function freshDataRoot(script: Record<string, ScriptStep[]>): Sandbox & { dataRoot: string } {
	const root = mkdtempSync(path.join(os.tmpdir(), "pi-claw-e2e-fresh-"));
	const project = path.join(root, "project");
	mkdirSync(project);
	writeFileSync(path.join(project, ".env"), "TOKEN=not-a-secret\n");
	const scriptFile = path.join(root, "script.json");
	writeFileSync(scriptFile, JSON.stringify(script));
	const dataRoot = path.join(root, "data");
	const env: NodeJS.ProcessEnv = { ...process.env, XDG_DATA_HOME: dataRoot, PI_CLAW_FAKE_SCRIPT: scriptFile, PI_OFFLINE: "1" };
	delete env.PI_CODING_AGENT_DIR;
	for (const name of Object.keys(env)) {
		if (name.startsWith("PI_CLAW_") && name !== "PI_CLAW_FAKE_SCRIPT") delete env[name];
	}
	return { project, agentDir: path.join(dataRoot, "pi-claw", "agent"), env, dataRoot };
}

async function run(sandbox: Sandbox, args: string[] = []) {
	const session = new Session(sandbox, () => undefined, args);
	try {
		return await session.prompt("go");
	} finally {
		await session.close();
	}
}

describe("the defaults a store ships", () => {
	it("hold in a data root of its own, with no agent directory named: a read a shipped rule denies is refused, and the model is given the instructions", { skip: ONLY_THE_BINARY }, async () => {
		const sandbox = freshDataRoot({ lead: [READ_THE_SECRET, { echoSystem: "SYSTEM:" }] });
		const transcript = await run(sandbox, ["-e", FAKE_PROVIDER]);
		assert.equal(transcript.toolResults.length, 1, JSON.stringify(transcript));
		assert.equal(transcript.toolResults[0].isError, true);
		assert.match(transcript.toolResults[0].text, /read\(\*\*\/\.env\)/);
		const system = transcript.assistantTexts.find((text) => text.startsWith("SYSTEM:")) ?? "";
		assert.equal(occurrences(system, INSTRUCTIONS), 1, system);
		// The session ran from a store of that data root, with the agent directory the binary makes there.
		assert.equal(readdirSync(path.join(sandbox.dataRoot, "pi-claw", "store")).filter((name) => /^[0-9a-f]{64}$/.test(name)).length, 1);
		assert.ok(existsSync(sandbox.agentDir), sandbox.agentDir);
		// The binary wrote nothing that carries a rule or an instruction: they are read from the store.
		assert.equal(existsSync(path.join(sandbox.agentDir, "claw", "permissions.json")), false);
		assert.equal(existsSync(path.join(sandbox.agentDir, "AGENTS.md")), false);
	});

	it("hold in an agent directory the test selects, under the user's file, and reach a subagent", { skip: ONLY_THE_BINARY }, async () => {
		const sandbox = createSandbox({
			script: { lead: [READ_THE_SECRET, { tool: "agent", args: { agent: "explore", task: "say what you were told" } }, { echoSystem: "SYSTEM:" }], "explore-1": [{ echoSystem: "SUBAGENT:" }] },
			permissions: { allow: ["read(**)"] },
			files: { ".env": "TOKEN=not-a-secret\n" },
		});
		const transcript = await run(sandbox);
		assert.equal(transcript.toolResults[0].isError, true);
		assert.match(transcript.toolResults[0].text, /read\(\*\*\/\.env\)/);
		assert.match(transcript.toolResults[1].text, /^SUBAGENT:/);
		assert.equal(occurrences(transcript.toolResults[1].text, INSTRUCTIONS), 1, transcript.toolResults[1].text);
		const system = transcript.assistantTexts.find((text) => text.startsWith("SYSTEM:")) ?? "";
		assert.equal(occurrences(system, INSTRUCTIONS), 1, system);
	});

	it("are given once where the agent directory links the instructions, as `task apply` makes it", async () => {
		const sandbox = createSandbox({ script: { lead: [{ echoSystem: "SYSTEM:" }] } });
		symlinkSync(path.join(PACKAGE_ROOT, "config", "AGENTS.md"), path.join(sandbox.agentDir, "AGENTS.md"));
		const transcript = await run(sandbox);
		const system = transcript.assistantTexts.find((text) => text.startsWith("SYSTEM:")) ?? "";
		assert.equal(occurrences(system, INSTRUCTIONS), 1, system);
	});

	it("are none of a checkout's: its rules are the user's file and its instructions the agent directory's", { skip: ONLY_A_CHECKOUT }, async () => {
		const sandbox = createSandbox({ script: { lead: [READ_THE_SECRET, { echoSystem: "SYSTEM:" }] }, files: { ".env": "TOKEN=not-a-secret\n" } });
		const transcript = await run(sandbox, ["--permission-mode", "bypass"]);
		assert.equal(transcript.toolResults[0].isError, false, transcript.toolResults[0].text);
		const system = transcript.assistantTexts.find((text) => text.startsWith("SYSTEM:")) ?? "";
		assert.ok(system.startsWith("SYSTEM:"), JSON.stringify(transcript));
		assert.equal(occurrences(system, INSTRUCTIONS), 0, system);
	});
});
