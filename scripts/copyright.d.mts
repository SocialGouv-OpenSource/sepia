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
/** The Go a program was built with, and the modules it links. */
export function goBuildOf(program: string, go?: string): { version: string; modules: { path: string; version: string; sum?: string }[] };
/** The Files paragraphs of Go and of each module the programs link, held to its sum. */
export function goParagraphs(given: { programs: string[]; goRoot: string; moduleCache: string; go?: string }): string[];
/** debian/copyright with the generated paragraphs inserted before its stand-alone licences; throws for a short name with no text. */
export function copyrightOf(template: string, generated: string[]): string;
