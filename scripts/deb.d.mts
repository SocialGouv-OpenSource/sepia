/** The name of the package as `debian/control` gives it (`sepia-code`): the folder of its docs and the name of its file follow it. */
export function packageName(): string;
/** The version and the epoch, in milliseconds, that the changelog of `debian/` states. */
export function ofChangelog(): { version: string; epoch: number };
/** The version of the package, held against the version of the manifest: `0.1.0-2` for `0.1.0`, refused otherwise. */
export function versionOfPackage(changelogVersion: string): string;
/** The bytes of the icon rendered at one size by `rsvg-convert` or `inkscape`, through a scratch folder made under `<base>/.scratch`, which is created where absent. */
export function renderedIcon(program: string, svg: string, size: number, base?: string): Buffer;
/** The packages that give the libraries a dynamically linked program needs, as a Depends field: `dpkg-shlibdeps` on it, through a scratch folder made under `<base>/.scratch` and removed. Throws where no package is named (a static program, a file that is no program). */
export function dependsOf(program: string, base?: string): string;
/** The copyright of the package: debian/copyright with a paragraph for each work the binary's payload, the Go runtime and the Go modules of both programs carry, each read held to what was built. */
export function copyrightFor(given: { binary: string; desktop: string; tree: string; manifest: string; nodeHome: string; goRoot: string; moduleCache: string }): string;
/** Stages the tree of the package under `tree`, every entry at its mode whatever the umask: the binary at /usr/bin/sepia, the desktop application at /usr/bin/sepia-desktop, the shortcut, the icons (a size's folder only with its icon), the docs under /usr/share/doc/<the package's name> with the copyright given, and DEBIAN, whose control names the Depends of the desktop application. */
export function stage(tree: string, given: { version: string; epoch: number; binary: string; desktop: string; arch: string; copyright: string }): void;
