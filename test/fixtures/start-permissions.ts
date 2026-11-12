/**
 * Starts the permission extension in the project given and reads one file of it, in a process
 * of its own: a start that never returns is then seen by whoever waits for this to end.
 * Prints what happened as JSON.
 */
import { call, load } from "../loaded-permissions.ts";

const [project, agentDir] = process.argv.slice(2);
process.env.PI_CODING_AGENT_DIR = agentDir;
const loaded = await load(project, "default");
const read = await call(loaded, "read", { path: "notes.txt" });
console.log(JSON.stringify({ refused: read.refused, shown: loaded.shown }));
