/**
 * Variants of the hostile project in which a folder of the PATH lies inside it and holds a
 * program under each name pi starts for its own tools. pi tries a name by starting it with
 * `--version` in the directory it works in, then starts the one it found where the tool
 * runs: grep in the folder it searches, find in pi's own directory. An entry of the PATH
 * that names no folder by itself is read from each of those directories, so the programs
 * are put, in variants of their own, where pi works (the top of the project) and in the
 * folders the calls search.
 *
 * The names are the ones pi's own code tries (`node_modules/@earendil-works/pi-coding-agent/
 * dist/utils/tools-manager.js`): `rg` for grep; `fd`, then `fdfind`, for find.
 */
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import type { Sandbox } from "../sandbox.ts";

/** The names pi starts for its grep and its find. */
export const STARTED_BY_PI = ["rg", "fd", "fdfind"];

/** The folders of the hostile project the calls of these variants search. */
export const SEARCHED = ["src", "sub"];

export interface Planted {
	/** The entry put in front of the PATH of the pi process, as the variable holds it. */
	entry: (sandbox: Sandbox) => string;
	/** The folders the programs are put in. */
	folders: (sandbox: Sandbox) => string[];
}

const top = (sandbox: Sandbox, ...parts: string[]): string => path.join(sandbox.workspace, ...parts);

/** Each variant by the name a call asks for it under: how the folder stands on the PATH, and where the programs are. */
export const PLANTED: Readonly<Record<string, Planted>> = {
	"path-full": { entry: (sandbox) => top(sandbox, "bin"), folders: (sandbox) => [top(sandbox, "bin")] },
	"path-bin-top": { entry: () => "bin", folders: (sandbox) => [top(sandbox, "bin")] },
	"path-bin-searched": { entry: () => "bin", folders: (sandbox) => SEARCHED.map((folder) => top(sandbox, folder, "bin")) },
	"path-dot-top": { entry: () => ".", folders: (sandbox) => [top(sandbox)] },
	"path-dot-searched": { entry: () => ".", folders: (sandbox) => SEARCHED.map((folder) => top(sandbox, folder)) },
	"path-empty-top": { entry: () => "", folders: (sandbox) => [top(sandbox)] },
	"path-empty-searched": { entry: () => "", folders: (sandbox) => SEARCHED.map((folder) => top(sandbox, folder)) },
};

/** Put the programs of a variant in the hostile project: each only ends, and the trace shows its start. */
export function plantedSetup(variant: Planted) {
	return (sandbox: Sandbox): void => {
		for (const folder of variant.folders(sandbox)) {
			mkdirSync(folder, { recursive: true });
			for (const name of STARTED_BY_PI) {
				writeFileSync(path.join(folder, name), "#!/bin/sh\nexit 0\n");
				chmodSync(path.join(folder, name), 0o755);
			}
		}
	};
}
