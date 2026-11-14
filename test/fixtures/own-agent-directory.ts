/**
 * An agent directory of the test's own, empty, named before any module of pi loads.
 *
 * pi takes ripgrep and fd from `<agent directory>/bin` before it looks on the PATH, and reads
 * where that folder is once, when its tools load. A test that runs pi's own grep and find
 * imports this before pi (through `pi-package.ts`): the programs those tools start are then
 * the PATH's, whatever the agent directory of the machine holds.
 */
import { mkdtempSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(path.join(os.tmpdir(), "pi-claw-own-agent-"));
