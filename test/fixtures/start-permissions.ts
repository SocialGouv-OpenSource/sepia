/**
 * Starts the permission extension in the project given and reads one file of it, in a process
 * of its own: a start that never returns is then seen by whoever waits for this to end.
 * Prints what happened as JSON. Given a mode and a shell line, it starts in that mode and is
 * asked for that line instead, and says how long the decision took.
 */
import { call, load } from "../loaded-permissions.ts";

const [project, agentDir, mode, command] = process.argv.slice(2);
process.env.PI_CODING_AGENT_DIR = agentDir;
const loaded = await load(project, mode ?? "default");
const started = performance.now();
const read = command === undefined ? await call(loaded, "read", { path: "notes.txt" }) : await call(loaded, "bash", { command });
console.log(JSON.stringify({ refused: read.refused, asked: read.asked, ms: performance.now() - started, shown: loaded.shown }));
