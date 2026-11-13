/**
 * Reads the agent definitions of a project, in a process of its own: a read that never
 * returns is then seen by whoever waits for this to end. Prints their names as JSON.
 */
import { discoverAgentFiles } from "../../extensions/subagents/agents.ts";

const [packageRoot, project] = process.argv.slice(2);
const found = discoverAgentFiles(packageRoot, project, true);
console.log(JSON.stringify({ names: found.definitions.map((definition) => definition.name), problems: found.problems }));
