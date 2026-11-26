/**
 * Where the carrier keeps what is sepia's own, read from an environment as the carrier reads it
 * (`dataRoot` and `usersFolders` of `carrier/`): the data root, which holds the stores, the private
 * folders of the GUI, the binary's agent directory, the desktop's state (`desktop/`) and, without a
 * runtime directory, the folders of the user's interface (`run/`); and the runtime folder that holds
 * those interface folders where XDG_RUNTIME_DIR is set. The GUI server and the permission checks
 * read these places from here, and `test/data-root.test.ts` holds the data root against the
 * carrier's own function.
 */
import { isAbsolute, join } from "node:path";

/**
 * The data root of sepia in an environment: `${XDG_DATA_HOME:-$HOME/.local/share}/sepia`. Throws
 * where the carrier refuses to name one: an XDG_DATA_HOME or a HOME that is no absolute path, no
 * HOME at all.
 */
export function dataRootOf(env: NodeJS.ProcessEnv): string {
	const named = env.XDG_DATA_HOME;
	if (named) {
		if (!isAbsolute(named)) throw new Error(`XDG_DATA_HOME vaut ${named}, qui n’est pas un chemin absolu : le dossier des données de sepia n’est pas pris.`);
		return join(named, "sepia");
	}
	const home = env.HOME;
	if (!home) throw new Error("HOME n’est pas défini : le dossier des données de sepia n’est pas pris.");
	if (!isAbsolute(home)) throw new Error(`HOME vaut ${home}, qui n’est pas un chemin absolu : le dossier des données de sepia n’est pas pris.`);
	return join(home, ".local", "share", "sepia");
}

/** The folder of the user's interfaces under the runtime directory, `<XDG_RUNTIME_DIR>/sepia`, where XDG_RUNTIME_DIR is an absolute path; undefined otherwise. */
export function runtimeFolderOf(env: NodeJS.ProcessEnv): string | undefined {
	const root = env.XDG_RUNTIME_DIR;
	return root && isAbsolute(root) ? join(root, "sepia") : undefined;
}
