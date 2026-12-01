/** Who wrote ripgrep and fd, and under which licence, for the version the payload carries. */
export const RUST_PROGRAMS: { entry: string; carried: string; version: string; name: string; source: string; copyright: string; licence: string }[];
/** Debian's spelling of an SPDX expression. */
export function debianLicence(expression: string): string;
/** The short names an expression of Debian's spelling is made of. */
export function namesOfLicence(expression: string): string[];
/** The licence a package's manifest states, in Debian's spelling; throws where it states none. */
export function licenceOfManifest(manifest: Record<string, unknown>, where: string): string;
/** The holders a licence text names on its « Copyright » lines. */
export function copyrightLinesOf(text: string): string[];
/** The id of the payload a standalone binary says it carries (`sepia self version`). */
export function payloadIdOf(binary: string): string;
/** The manifest of the payload, read from its file and held to the binary's id; throws for another. */
export function carriedManifest(manifestFile: string, payloadId: string): { pieceSize: number; carries?: Record<string, string>; entries: { path: string; kind: string; size?: number; pieces?: string[] }[] };
/** The Files paragraphs of what the store carries: Node, ripgrep, fd and every npm package, each file held to the manifest. */
export function storeParagraphs(given: { manifest: { pieceSize: number; carries?: Record<string, string>; entries: unknown[] }; tree: string; nodeHome: string }): string[];
/** The `h1:` sum of a folder of the module cache, as Go's dirhash makes it. */
export function moduleSum(folder: string, prefix: string): string;
/** The licence a licence text is, by its words; throws for a text none of these names. */
export function licenceOfText(text: string, where: string): string;
/** A Go module a program links, as `go version -m` says it; `replaced` is the module it stands for when go.mod replaced that one. */
export type GoModule = { path: string; version: string; sum?: string; replaced?: string };
/** The Go a program was built with, and the modules it links: a module replaced by a folder of this repository is left out; a relative folder is placed from `moduleDirectory`, the folder of the module that built the program, whose go.mod names the module the program says built it (throws for another). */
export function goBuildOf(program: string, go?: string, given?: { moduleDirectory?: string; repository?: string }): { version: string; modules: GoModule[] };
/** The Files paragraphs of Go and of each module the programs link, held to its sum; throws for a module replaced by a folder outside the repository. A program is its path, or its path and the folder of the module that built it. */
export function goParagraphs(given: { programs: (string | { program: string; moduleDirectory?: string })[]; goRoot: string; moduleCache: string; go?: string; repository?: string }): string[];
/** debian/copyright with the generated paragraphs inserted before its stand-alone licences; throws for a short name with no text. */
export function copyrightOf(template: string, generated: string[]): string;
