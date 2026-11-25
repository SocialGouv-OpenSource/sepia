/**
 * Removes a private folder as the GUI does, in a process of its own, for the tests that need a
 * mount namespace (`unshare -rm`): `node remove-private.ts <gui-private> <id> [<name> <mount point>]`.
 * With a name, a tmpfs is mounted at the mount point when the walk comes to that name, after the
 * look at the mount points: the process that mounts a folder during the deletion. Prints what
 * went, or why the deletion stopped, as one JSON line.
 */
import { spawnSync } from "node:child_process";
import { removePrivate } from "../../gui/private-removal.ts";

const [guiPrivate, id, name, point] = process.argv.slice(2);
try {
	const removed = await removePrivate({ guiPrivate, id }, { between: (entry) => {
		if (name !== undefined && entry.toString("utf8") === name) {
			const mount = spawnSync("mount", ["-t", "tmpfs", "none", point], { encoding: "utf8" });
			if (mount.status !== 0) throw new Error(`mount failed: ${mount.stderr}`);
		}
	} });
	console.log(JSON.stringify({ removed }));
} catch (error) {
	console.log(JSON.stringify({ stopped: error instanceof Error ? error.message : String(error), status: (error as { status?: number }).status ?? null }));
}
