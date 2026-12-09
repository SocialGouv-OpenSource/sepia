import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_STOPPED_PREFIX as PREFIX, stoppedAgent } from "../extensions/shared/agent-lifecycle.ts";

test("agent lifecycle accepts only bounded versioned process-exit observations", () => {
 assert.equal(stoppedAgent(PREFIX + "worker-1", undefined), "worker-1");
 assert.equal(stoppedAgent(PREFIX + "x".repeat(256), undefined), "x".repeat(256));
 for (const key of [null, 1, {}, "", "sepia-agent-stopped-v2:worker", PREFIX, PREFIX + "x".repeat(257), PREFIX + "worker\u202e"]) assert.equal(stoppedAgent(key, undefined), undefined);
 for (const value of ["", "stopped", null, {}, 1]) assert.equal(stoppedAgent(PREFIX + "worker", value), undefined);
});
