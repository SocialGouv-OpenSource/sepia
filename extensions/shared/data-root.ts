/**
 * Where the carrier keeps what is sepia's own, read from an environment as the carrier reads it
 * (`dataRoot` and `usersFolders` of `carrier/`): the data root, which holds the stores, the private
 * folders of the GUI, the binary's agent directory, the desktop's state (`desktop/`) and, without a
 * runtime directory, the folders of the user's interface (`run/`); and the runtime folder that holds
 * those interface folders where XDG_RUNTIME_DIR is set. The GUI server and the permission checks
 * read these places from here, and `test/data-root.test.ts` holds the data root against the
 * carrier's own function.
 */
import { userInfo } from "node:os";
import { basename, dirname, join, posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";

/** Protect the whole application, including Electron and the window's code. */
export function desktopInstallation(): string {
	const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
	const engine = dirname(root);
	if (basename(root) !== "pkg" || basename(engine) !== "engine") return root;
	const container = dirname(dirname(engine));
	return process.platform === "darwin" && basename(container) === "Contents" ? dirname(container) : container;
}

/** Drive-relative paths, device namespaces, streams and UNC paths are never local
 * project names. The native check also excludes mapped drives and reparse points. */
export function isPlainEntry(name: string, platform = process.platform): boolean {
	if (!name || name === "." || name === ".." || /[/\0]/.test(name)) return false;
	return platform !== "win32" || (!/[\\~:*?"<>|\x01-\x1f]|[ .]$/.test(name) &&
		!/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³]) *(?:\.|$)/i.test(name));
}

export function isLocalPath(path: string, platform = process.platform): boolean {
	if (!path.isWellFormed()) return false;
	if (platform !== "win32") return posix.isAbsolute(path) && !path.includes("\0");
	return /^[a-z]:[\\/]/i.test(path) && path.slice(3).split(/[\\/]/).every(part => !part || isPlainEntry(part, platform));
}

/** Used for exclusions. Reject case or Unicode aliases even on a case-sensitive
 * macOS volume. Admission and transcript headers still require exact real paths. */
export function atOrBelow(path: string, root: string, platform = process.platform): boolean {
	const paths = platform === "win32" ? win32 : posix;
	const fold = (value: string) => platform === "darwin" || platform === "win32" ? value.normalize("NFD").toUpperCase() : value;
	const rest = paths.relative(fold(root), fold(path));
	return !paths.isAbsolute(rest) && rest !== ".." && !rest.startsWith(".." + paths.sep);
}

export function homeOf(env: NodeJS.ProcessEnv): string {
	return (process.platform === "win32" ? env.USERPROFILE : env.HOME) || userInfo().homedir;
}

/**
 * The data root of sepia in an environment: `${XDG_DATA_HOME:-$HOME/.local/share}/sepia`. Throws
 * where the carrier refuses to name one: an XDG_DATA_HOME or a HOME that is no absolute path, no
 * HOME at all. Without an explicit XDG override desktop apps use local app data.
 */
export function dataRootOf(env: NodeJS.ProcessEnv): string {
	const named = env.XDG_DATA_HOME;
	if (named) {
		if (!isLocalPath(named)) throw new Error(`XDG_DATA_HOME vaut ${named}, qui n’est pas un chemin absolu : le dossier des données de sepia n’est pas pris.`);
		return join(named, "sepia");
	}
	if (process.platform === "win32") {
		if (!env.LOCALAPPDATA || !isLocalPath(env.LOCALAPPDATA)) throw new Error("LOCALAPPDATA doit désigner un dossier local absolu.");
		return join(env.LOCALAPPDATA, "Sepia");
	}
	const home = env.HOME;
	if (!home) throw new Error("HOME n’est pas défini : le dossier des données de sepia n’est pas pris.");
	if (!isLocalPath(home)) throw new Error(`HOME vaut ${home}, qui n’est pas un chemin absolu : le dossier des données de sepia n’est pas pris.`);
	if (process.platform === "darwin") return join(home, "Library", "Application Support", "Sepia");
	return join(home, ".local", "share", "sepia");
}

/** The folder of the user's interfaces under the runtime directory, `<XDG_RUNTIME_DIR>/sepia`, where XDG_RUNTIME_DIR is an absolute path; undefined otherwise. */
export function runtimeFolderOf(env: NodeJS.ProcessEnv): string | undefined {
	const root = env.XDG_RUNTIME_DIR;
	return root && isLocalPath(root) ? join(root, "sepia") : undefined;
}
