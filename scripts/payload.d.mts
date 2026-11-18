/** The time every entry of a store is given: 2000-01-01T00:00:00Z. */
export const MTIME: number;
/** The size of the pieces a file is hashed in: four megabytes. */
export const PIECE_SIZE: number;
/** What of this package a store holds, besides its dependencies. */
export const CARRIED: string[];

/** One entry of the manifest of a payload. */
export interface PayloadEntry {
	path: string;
	kind: "file" | "dir" | "link";
	mode?: string;
	size?: number;
	pieces?: string[];
	target?: string;
}

/** Why a path of the tree is refused, or "". */
export function badName(name: string): string;
/** Why the target of a link is refused, or "". */
export function badTarget(link: string, target: string): string;
/** Every entry of a tree, sorted by path. */
export function entriesOf(tree: string, options?: { pieceSize?: number }): PayloadEntry[];
/** The bytes of `MANIFEST.json` for a tree. */
export function manifestOf(tree: string, options?: { carries?: Record<string, string>; pieceSize?: number; mtime?: number }): string;
/** The id of a store: the sha256 of the bytes of its manifest. */
export function idOf(manifest: string): string;
/** The bytes of a tar of a tree holding the entries of a manifest, and nothing else. */
export function tarOf(tree: string, entries: PayloadEntry[]): Buffer;
/** Writes the manifest and the archive of a tree into a folder, and answers the id, the count and the size. */
export function pack(
	tree: string,
	out: string,
	options?: { carries?: Record<string, string>; pieceSize?: number; mtime?: number },
): { id: string; entries: number; bytes: number };
/** The packages pi needs at run time, by name, with the folder each was installed in. */
export function dependencyClosure(root: string, entry?: string): Map<string, string>;
/** Puts the payload tree of a repository under a target, from named sources. */
export function assemble(
	target: string,
	sources: { packageRoot: string; node: string; rg: string; fd: string; nodeSha256?: string },
): string;
