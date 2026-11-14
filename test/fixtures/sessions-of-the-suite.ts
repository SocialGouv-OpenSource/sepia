/**
 * One start of pi by each way the end-to-end suite has: to its end outside a session, in print
 * mode, over RPC and on a terminal, in a process of its own, so that the pi under test is the
 * one the environment of this process names. Prints `ran` when the four have ended.
 */
import { runHeadless, runSession, runToItsEnd } from "../e2e/harness.ts";
import { startTerminal } from "../e2e/terminal.ts";

const script = { lead: [{ text: "done" }] };
const help = runToItsEnd(["--help"]);
if (help.status !== 0) throw new Error(`pi --help ended with status ${help.status}: ${help.output}`);
await runHeadless({ script });
await runSession({ script });
const terminal = await startTerminal({ script, columns: 100, rows: 30 });
terminal.close();
console.log("ran");
