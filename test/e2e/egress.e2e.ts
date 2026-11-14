/**
 * What pi contacts without being asked. Its traffic is pointed at a local proxy that lets
 * nothing out and counts the attempts.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { REPO_ROOT, shellLine } from "../pi-under-test.ts";
import { createSandbox, Session } from "./harness.ts";

const egress = (...args: string[]) =>
	spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "egress.mjs"), ...args], { encoding: "utf8", env: { ...process.env, PI_CLAW_EGRESS_SECONDS: "6" } });

describe("what pi contacts on its own", () => {
	it("is asked of the pi under test, at both starts: the launcher the environment names, on a terminal and bare", () => {
		const place = mkdtempSync(path.join(os.tmpdir(), "pi-claw-egress-launcher-"));
		const starts = path.join(place, "starts.log");
		// In the place of pi, a program that writes down how it is started and waits to be ended.
		const launcher = path.join(place, "launcher");
		writeFileSync(launcher, `#!/bin/sh\nif [ -t 0 ]; then where=terminal; else where=bare; fi\nprintf '%s\\n' "$where: $*" >> ${shellLine({ command: starts, args: [] })}\nexec sleep 30\n`);
		chmodSync(launcher, 0o755);
		const run = spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "egress.mjs")], { encoding: "utf8", env: { ...process.env, PI_CLAW_EGRESS_SECONDS: "3", PI_CLAW_PI_UNDER_TEST: launcher } });
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.deepEqual(readFileSync(starts, "utf8").split("\n").filter(Boolean), ["terminal: ", "bare: --mode rpc --no-session"]);
	});

	it("is nothing at an interactive start with the shipped defaults", () => {
		const run = egress();
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.match(run.stdout, /interactive: 0 connection attempts/);
	});

	it("is pi's own behaviour again when the switch is turned off", () => {
		const run = egress("--online");
		assert.equal(run.status, 0, run.stdout + run.stderr);
		assert.match(run.stdout, /interactive: [1-9]\d* connection attempts/);
		assert.match(run.stdout, /pi\.dev/);
	});

	it("is nothing when a subagent starts", async () => {
		const attempts: string[] = [];
		const sink = createServer((request, response) => {
			attempts.push(`${request.method} ${request.url}`);
			response.writeHead(503).end();
		});
		sink.on("connect", (request, socket) => {
			attempts.push(`CONNECT ${request.url}`);
			socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
		});
		await new Promise<void>((resolve) => sink.listen(0, "127.0.0.1", resolve));
		const proxy = `http://127.0.0.1:${(sink.address() as AddressInfo).port}`;
		const sandbox = createSandbox({ script: { lead: [{ tool: "agent", args: { agent: "explore", task: "look" } }, { text: "done" }], "explore-1": [{ text: "looked" }] } });
		// Nothing in the environment says "offline", and one provider looks configured.
		delete sandbox.env.PI_OFFLINE;
		Object.assign(sandbox.env, { HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy, NO_PROXY: "", no_proxy: "", ZAI_API_KEY: "dummy-key-for-the-egress-check" });
		const session = new Session(sandbox, () => undefined);
		try {
			// The session under test is itself started bare in RPC mode: it asks for its model
			// catalogs before any package loads. That shows the sink works, and is over before
			// the subagent starts.
			await new Promise((resolve) => setTimeout(resolve, 4000));
			const before = attempts.length;
			assert.ok(before > 0, "the session's own start should have reached the sink");
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults[0].text, "looked");
			await new Promise((resolve) => setTimeout(resolve, 2000));
			assert.deepEqual(attempts.slice(before), []);
		} finally {
			await session.close();
			sink.close();
		}
	});
});
