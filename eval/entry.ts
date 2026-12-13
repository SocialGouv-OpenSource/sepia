/**
 * Whether a module is the program node runs. node keeps a link in the path of the script it was
 * given (`process.argv[1]`) and follows it in the address of the module it loads
 * (`import.meta.url`): the two are compared by the real paths they lead to.
 */
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function isMain(moduleUrl: string): boolean {
	const script = process.argv[1];
	if (script === undefined) return false;
	let given: string;
	try {
		given = realpathSync(script);
	} catch {
		// A script node was not handed by a path (`node -e`, a REPL) is no module of this program.
		return false;
	}
	return given === realpathSync(fileURLToPath(moduleUrl));
}
