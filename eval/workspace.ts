/**
 * The disposable folders of a pilot: a workspace for each run, and a snapshot of it for its
 * checker. They live in one root the runner makes and holds (`WorkRoot`), each named by 16 random
 * bytes in base64url, and the runner removes only what it made: a folder is removed by the
 * descriptor walk of `removePrivate` (gui/private-removal.ts), which follows no link, enters no
 * mount point and stops at any surprise, and only when its id is one this root handed out. Any
 * other removal is refused, and the refusal ends the run: it is a defect of the runner, never a
 * state to go on from.
 */
import { randomBytes } from "node:crypto";
import { closeSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmdirSync, statSync } from "node:fs";
import * as path from "node:path";
import { PRIVATE_ID, removePrivate } from "../gui/private-removal.ts";
import { holdFolder } from "../extensions/shared/regular-file.ts";
import { copyTree, type Tree, listTree } from "./tree.ts";

/** A guard before a removal refused: the runner stops, it does not go on. */
export class RemovalRefused extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RemovalRefused";
	}
}

export interface Place {
	/** The id of the folder within its root. */
	id: string;
	/** The real path of the folder. */
	folder: string;
}

export class WorkRoot {
	/** The real path of the root. */
	readonly folder: string;
	private readonly made = new Set<string>();
	private readonly removed = new Set<string>();
	private readonly device: number;
	private readonly inode: number;

	private constructor(folder: string) {
		this.folder = folder;
		const fd = holdFolder(folder);
		try {
			const stats = fstatSync(fd);
			if (stats.uid !== process.getuid?.()) throw new Error(`${folder} is not a folder of this user's`);
			if ((stats.mode & 0o077) !== 0) throw new Error(`${folder} is open to others (mode ${(stats.mode & 0o777).toString(8)})`);
			this.device = stats.dev;
			this.inode = stats.ino;
		} finally {
			closeSync(fd);
		}
	}

	/** A new root, made under `base` (which must exist), closed to others. */
	static make(base: string): WorkRoot {
		if (!path.isAbsolute(base)) throw new Error(`The base of a work root is an absolute path: ${base}`);
		const real = realpathSync(base);
		if (!statSync(real).isDirectory()) throw new Error(`${base} is not a folder`);
		const folder = mkdtempSync(path.join(real, "sepia-eval-"));
		return new WorkRoot(realpathSync(folder));
	}

	/** A new empty folder of this root, closed to others. */
	newFolder(): Place {
		this.assertSame();
		const id = randomBytes(16).toString("base64url");
		if (!PRIVATE_ID.test(id)) throw new Error(`An id of 16 random bytes was not ${PRIVATE_ID}: ${id}`);
		const folder = path.join(this.folder, id);
		mkdirSync(folder, { mode: 0o700 });
		this.made.add(id);
		return { id, folder };
	}

	/** A new folder holding a copy of a source tree, with the listing of what was copied. */
	copyOf(source: string): Place & { tree: Tree } {
		const place = this.newFolder();
		const copied = copyTree(source, place.folder);
		if (copied.bounded || copied.leftOut > 0) throw new Error(`${source} could not be copied whole (bounded: ${copied.bounded}, left out: ${copied.leftOut})`);
		return { ...place, tree: listTree(place.folder) };
	}

	/**
	 * Removes a folder this root made. The guard comes first and is fatal: an id this root did not
	 * hand out, or one already removed, is never handed to the removal.
	 */
	async remove(place: Place): Promise<{ files: number; bytes: number }> {
		if (!this.made.has(place.id) || this.removed.has(place.id)) throw new RemovalRefused(`Refusing to remove ${place.id}: this root did not make it, or removed it already`);
		if (place.folder !== path.join(this.folder, place.id)) throw new RemovalRefused(`Refusing to remove ${place.folder}: it is not the folder ${place.id} of ${this.folder}`);
		this.assertSame();
		const result = await removePrivate({ guiPrivate: this.folder, id: place.id });
		this.removed.add(place.id);
		return result;
	}

	/** Removes the root itself once every folder it made is removed: `rmdir` removes nothing but an empty folder. */
	close(): void {
		const left = [...this.made].filter((id) => !this.removed.has(id));
		if (left.length > 0) throw new RemovalRefused(`The root ${this.folder} still holds ${left.length} folder(s) it made: ${left.join(", ")}`);
		this.assertSame();
		rmdirSync(this.folder);
	}

	/** The folders this root made and still holds. */
	kept(): string[] {
		return [...this.made].filter((id) => !this.removed.has(id)).map((id) => path.join(this.folder, id));
	}

	private assertSame(): void {
		const stats = lstatSync(this.folder);
		if (stats.dev !== this.device || stats.ino !== this.inode) throw new RemovalRefused(`${this.folder} is no longer the root this runner made`);
	}
}
