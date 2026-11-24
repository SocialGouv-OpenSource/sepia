/** The version and the epoch, in milliseconds, that the changelog of `debian/` states. */
export function ofChangelog(): { version: string; epoch: number };
/** The version of the package, held against the version of the manifest: `0.1.0-2` for `0.1.0`, refused otherwise. */
export function versionOfPackage(changelogVersion: string): string;
/** The bytes of the icon rendered at one size by `rsvg-convert` or `inkscape`, through a scratch folder made under `<base>/.scratch`, which is created where absent. */
export function renderedIcon(program: string, svg: string, size: number, base?: string): Buffer;
/** Stages the tree of the package under `tree`, every entry at its mode whatever the umask: the binary at /usr/bin/sepia, the shortcut, the icons, the docs and DEBIAN. */
export function stage(tree: string, given: { version: string; epoch: number; binary: string; arch: string }): void;
