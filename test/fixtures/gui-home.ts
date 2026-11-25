/**
 * A home and an agent directory of a test's own, beside the folder a GUI server starts in and not
 * inside it: a folder that holds the home folder or one of sepia's own serves no session.
 */
import { mkdirSync } from "node:fs";
import * as path from "node:path";

export function homeBeside(where: string): { HOME: string; PI_CODING_AGENT_DIR: string } {
	const beside = `${where}.home`;
	mkdirSync(beside, { recursive: true });
	return { HOME: path.join(beside, "home"), PI_CODING_AGENT_DIR: path.join(beside, "agent") };
}
