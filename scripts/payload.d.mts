/** The time every entry of a store is given: 2000-01-01T00:00:00Z. */
export const MTIME: number;
/** The size of the pieces a file is hashed in: four megabytes. */
export const PIECE_SIZE: number;
/** What of this package a store holds, besides its dependencies. */
export const CARRIED: string[];
/** What of `CARRIED` a store leaves out: the agents that ask for MCP servers, which a store does not carry. */
export const NOT_CARRIED: string[];
/** Imports the carried GUI with the assembled Node and a minimal environment, without starting it. */
export function checkGui(tree: string, scratch: string, timeout?: number): void;

/** One entry of the manifest of a payload. */
export interface PayloadEntry {
	path: string;
	kind: "file" | "dir";
	mode: string;
	size?: number;
	pieces?: string[];
}

/** Why a path of the tree is refused, or "". */
export function badName(name: string): string;
/** Every entry of a tree, sorted by path: files and folders, each name valid UTF-8; a link is refused. */
export function entriesOf(tree: string, options?: { pieceSize?: number }): PayloadEntry[];
/** The bytes of `MANIFEST.json` for a tree. */
export function manifestOf(tree: string, options?: { carries?: Record<string, string>; pieceSize?: number; mtime?: number }): string;
/** The id of a store: the sha256 of the bytes of its manifest. */
export function idOf(manifest: string | Buffer): string;
/** The sha256 of each piece of a body, the last piece short; a file of no byte has one piece, of nothing. */
export function piecesOf(body: Buffer, pieceSize: number): string[];
/** The bytes of a tar of a tree holding the entries of a manifest, and nothing else: each file held to the pieces its entry lists. */
export function tarOf(tree: string, entries: PayloadEntry[], options?: { mtime?: number; pieceSize?: number }): Buffer;
/** Writes the manifest and the archive of a tree into a folder, and answers the id, the count and the size. */
export function pack(
	tree: string,
	out: string,
	options?: { carries?: Record<string, string>; pieceSize?: number; mtime?: number },
): { id: string; entries: number; bytes: number };
/**
 * What a package and pi need at run time, from its peerDependencies: the place each copy takes
 * in the store (a path from the package root, `node_modules/…` included) and the folder it is
 * copied from. Throws when a need would load another copy in the store than the one installed.
 */
export function dependencyClosure(root: string): Map<string, string>;
/** The needs a placement does not meet, each said in a line: empty when node finds every installed copy. */
export function misplaced(placed: Map<string, string>, needs: { where: string; name: string; resolved: string }[]): string[];
/** Whether a folder is a payload tree `assemble` made: the file `node`, the folders `bin` (rg and fd) and `pkg`, and nothing else. */
export function isPayloadTree(folder: string): boolean;
/** Puts the payload tree of a repository under a target, from named sources. */
export function assemble(
	target: string,
	sources: { packageRoot: string; node: string; rg: string; fd: string; nodeSha256?: string; sessionInit?: string; transcriptClient?: string; sessionController?: string },
): string;

/** The table of transforms a store carries, beside the launcher the carrier starts (`bin/pi-store`). */
export const TRANSFORMS: string;

/** One request pi's loader made of the launcher's transform, as the launcher records it. */
export interface RecordedTransform {
	file: string;
	key: string;
	code: string;
}

/**
 * The table of transforms a store carries: for every source of the package jiti compiles, in every
 * shape of request the run of pi asked for, jiti's own transform made without a file name.
 */
export function transformTable(pkg: string, recorded: RecordedTransform[]): Record<string, string>;

/**
 * Writes the table of transforms of a tree, from a run of its pi that records, and checks it on a
 * second run; a run counts once it has ended by itself with 0 within `timeout` milliseconds. A
 * table it wrote is removed when a step fails.
 */
export function writeTransforms(tree: string, options?: { timeout?: number }): { recorded: number; transforms: number };

/** What the manifest says a payload tree carries, each read off what it is; refused when pi is not the pinned one or Node not the version it is said to be. */
export function carriesOf(tree: string, packageRoot: string, options?: { nodeVersion?: string }): { node: string; pi: string; package: string; rg: string; fd: string };
