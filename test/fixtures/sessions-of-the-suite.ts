/**
 * One start of pi by each way the end-to-end suite has: in print mode, over RPC and on a
 * terminal, in a process of its own, so that the pi under test is the one the environment of
 * this process names. Prints `ran` when the three have ended.
 */
import { runHeadless, runSession } from "../e2e/harness.ts";
import { startTerminal } from "../e2e/terminal.ts";

const script = { lead: [{ text: "done" }] };
await runHeadless({ script });
await runSession({ script });
const terminal = await startTerminal({ script, columns: 100, rows: 30 });
terminal.close();
console.log("ran");
