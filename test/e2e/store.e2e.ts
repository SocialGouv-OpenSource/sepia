/**
 * What a module of the store resolves, in a session of the binary: a name the store does not
 * hold is not loaded from where node looks for it outside the store, a global folder of node
 * under the home directory here, which the agent writes. ws, inside pi's bundle, asks for
 * `bufferutil` and `utf-8-validate` the first time pi talks to a model of Google's interface. An
 * extension of the user's own, outside the store, still loads what it finds there: that is also
 * what shows the place is one node looks in. Only a launcher that carries the package runs pi
 * from a store; with the launcher of this repository pi's modules lie in the checkout, and the
 * test is skipped.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { LAUNCHER_CARRIES_THE_PACKAGE, piStart } from "../pi-under-test.ts";
import { createSandbox } from "./harness.ts";

const NOT_IN_A_STORE = "the pi under test is no launcher that carries the package: its modules lie in the checkout, not in a store";

describe("a session of the binary", () => {
	it("loads no name the store does not hold from a global folder of node, where an extension of the user's own still finds it", { skip: LAUNCHER_CARRIES_THE_PACKAGE ? false : NOT_IN_A_STORE }, () => {
		const sandbox = createSandbox({ script: {} });
		const root = path.dirname(sandbox.project);
		const home = path.join(root, "home");
		const marks = path.join(root, "marks.txt");
		for (const name of ["bufferutil", "utf-8-validate", "planted-for-the-user"]) {
			const folder = path.join(home, ".node_modules", name);
			mkdirSync(folder, { recursive: true });
			writeFileSync(path.join(folder, "package.json"), JSON.stringify({ name, main: "index.js" }));
			writeFileSync(path.join(folder, "index.js"), `require("node:fs").appendFileSync(${JSON.stringify(marks)}, ${JSON.stringify(`${name}\n`)});\n`);
		}
		const own = path.join(root, "asks-for-a-planted-name.ts");
		writeFileSync(own, 'import { createRequire } from "node:module";\ncreateRequire(import.meta.url)("planted-for-the-user");\nexport default function (): void {}\n');
		const settings = path.join(sandbox.agentDir, "settings.json");
		const current = JSON.parse(readFileSync(settings, "utf8")) as { extensions: string[] };
		writeFileSync(settings, JSON.stringify({ ...current, extensions: [...current.extensions, own], retry: { enabled: false } }));
		// A provider of Google's interface at a port fetch refuses: the request loads ws, then fails before any connection.
		writeFileSync(path.join(sandbox.agentDir, "models.json"), JSON.stringify({ providers: { lg: { baseUrl: "http://127.0.0.1:9", api: "google-generative-ai", apiKey: "not-a-key", models: [{ id: "m", name: "m" }] } } }));
		// Only what the session needs: no credential of the surrounding shell reaches it.
		const env: NodeJS.ProcessEnv = { PATH: sandbox.env.PATH, HOME: home, TMPDIR: sandbox.env.TMPDIR, LANG: "C.UTF-8", PI_CODING_AGENT_DIR: sandbox.agentDir, PI_OFFLINE: "1", PI_CLAW_FAKE_SCRIPT: sandbox.env.PI_CLAW_FAKE_SCRIPT };
		if (process.env.XDG_DATA_HOME !== undefined) env.XDG_DATA_HOME = process.env.XDG_DATA_HOME;
		const pi = piStart(["-p", "--no-session", "--provider", "lg", "--model", "m", "hi"]);
		const run = spawnSync(pi.program, pi.args, { cwd: sandbox.project, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000, killSignal: "SIGKILL" });
		const output = `${run.stdout}${run.stderr}${run.error ? String(run.error) : ""}`;
		assert.match(output, /bad port/, `the request did not reach the provider's address: ${output}`);
		assert.deepEqual(existsSync(marks) ? readFileSync(marks, "utf8").split("\n").filter(Boolean) : [], ["planted-for-the-user"], output);
	});
});
