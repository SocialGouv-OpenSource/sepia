#!/usr/bin/env node
// Builds the Debian package of the standalone binary and of the desktop application: the
// carrier at /usr/bin/sepia, sepia-desktop beside it, the desktop shortcut and its icon, the
// copyright and the changelog. No root is needed: `dpkg-deb --root-owner-group` gives the tree
// its owner as it builds it. The copyright is debian/copyright with a paragraph for each work the
// two programs carry (scripts/copyright.mjs): the payload's packages, Node, ripgrep and fd, Go and
// its modules.
//
// Two builds of one tree on one machine give one .deb: the version and the epoch come from
// debian/changelog (held against package.json's version), every entry of the tree is
// given that time, and the entries of the archive are in a sorted order. sepia-desktop is linked
// against the WebKitGTK of the machine that builds it (`task desktop`), and Depends names the
// packages of that machine's libraries (dpkg-shlibdeps): another machine gives another package.
//
// Usage: node scripts/deb.mjs build [--output DIR] [--binary PATH] [--desktop PATH] [--payload-tree DIR] [--manifest FILE] [--node-home DIR]
//   --output   where the package and its tree are built (default .scratch/deb)
//   --binary   the standalone binary (default .scratch/standalone/sepia)
//   --desktop  the desktop application (default .scratch/standalone/sepia-desktop)
// The payload the binary carries is read where `task payload` builds it: its tree
// (.scratch/payload/tree), its manifest (carrier/payload/MANIFEST.json) and the Node distribution
// it takes its program from (.scratch/payload/node); Go's licence from /usr/local/go, the Go of
// `task desktop`, and the Go modules from the module cache (`go env GOMODCACHE`).

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { carriedManifest, copyrightOf, goParagraphs, payloadIdOf, storeParagraphs } from "./copyright.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const firstLineOf = (text) => text.split("\n", 1)[0];

/** The name of the package, as debian/control gives it: the folder of its docs and the name of its file follow it. */
export function packageName() {
  const said = /^Package: ([a-z0-9][a-z0-9+.-]+)$/m.exec(fs.readFileSync(path.join(root, "debian", "control"), "utf8"));
  if (!said) {
    throw new Error("debian/control names no package");
  }
  return said[1];
}

/** The version and the epoch the changelog states: Debian's own words for both. */
export function ofChangelog() {
  const head = firstLineOf(fs.readFileSync(path.join(root, "debian", "changelog"), "utf8"));
  const said = /^(\S+) \(([^ )]+)\) (\w+); urgency=(\w+)$/.exec(head);
  if (!said) {
    throw new Error(`debian/changelog does not start as a changelog: ${JSON.stringify(head)}`);
  }
  const date = /^ -- .*  (\w{3}, \d{1,2} \w{3} \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4})$/m.exec(
    fs.readFileSync(path.join(root, "debian", "changelog"), "utf8"),
  );
  if (!date) {
    throw new Error("debian/changelog does not say who built it, and when");
  }
  const epoch = Date.parse(date[1]);
  if (Number.isNaN(epoch)) {
    throw new Error(`the date of debian/changelog is not read: ${JSON.stringify(date[1])}`);
  }
  return { version: said[2], epoch };
}

/** The version of the package, held against the version of the manifest: one or the other, never both. */
export function versionOfPackage(changelogVersion) {
  const given = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  const upstream = changelogVersion.replace(/-[0-9A-Za-z.~+]+$/, "");
  if (given !== upstream) {
    throw new Error(`debian/changelog says ${changelogVersion}, where package.json says ${given}: one version, or the other`);
  }
  return changelogVersion;
}

/** What the tree holds, where, and with what mode. */
const SIZES = [16, 32, 48];

function place(tree, ...parts) {
  return path.join(tree, ...parts);
}

/** A program that renders the icon, or none: the PNG sizes are drawn when one is there. */
function renderer() {
  for (const program of ["rsvg-convert", "inkscape"]) {
    try {
      execFileSync(program, ["--version"], { stdio: "ignore" });
      return program;
    } catch {
      // Not there: the next one, or the scalable icon alone.
    }
  }
  return undefined;
}

/** The bytes of the icon at one size, rendered by the program of the machine. The scratch folder is the one of the tree of the build, made here: nothing of the machine's state decides whether it is there. */
export function renderedIcon(program, svg, size, base = root) {
  const scratch = path.join(base, ".scratch");
  fs.mkdirSync(scratch, { recursive: true });
  const out = fs.mkdtempSync(path.join(scratch, "deb-icon-"));
  try {
    const png = path.join(out, `sepia-${size}.png`);
    if (program === "rsvg-convert") {
      execFileSync(program, ["-w", String(size), "-h", String(size), "-o", png, svg]);
    } else {
      execFileSync(program, [svg, "--export-type=png", `--export-width=${size}`, `--export-height=${size}`, `--export-filename=${png}`]);
    }
    return fs.readFileSync(png);
  } finally {
    fs.rmSync(out, { recursive: true });
  }
}

/** The programs of the package, by their place under the tree: each may be run by everyone. */
const PROGRAMS = [path.join("usr", "bin", "sepia"), path.join("usr", "bin", "sepia-desktop")];

/** The control dpkg-shlibdeps reads: a source package of one binary package, the folder of which holds the program it is asked about. */
const SHLIBS_CONTROL = "Source: sepia\n\nPackage: sepia\nArchitecture: any\n";

/** The packages that give the libraries the desktop application links, as Debian writes a Depends: dpkg-shlibdeps on the program, in a scratch folder of the build's own that holds the one control it reads and the program where a source package stages it (under a folder that holds a DEBIAN, by which dpkg-shlibdeps tells the package a program is of). The machine's tools and package database answer, with nothing of the caller's environment: the program is linked against the machine's libraries. */
export function dependsOf(program, base = root) {
  const scratch = path.join(base, ".scratch");
  fs.mkdirSync(scratch, { recursive: true });
  const out = fs.mkdtempSync(path.join(scratch, "deb-shlibs-"));
  try {
    fs.mkdirSync(path.join(out, "debian", "sepia", "DEBIAN"), { recursive: true });
    fs.mkdirSync(path.join(out, "debian", "sepia", "usr", "bin"), { recursive: true });
    fs.writeFileSync(path.join(out, "debian", "control"), SHLIBS_CONTROL);
    const staged = path.join("debian", "sepia", "usr", "bin", "sepia-desktop");
    fs.copyFileSync(program, path.join(out, staged));
    const run = spawnSync("/usr/bin/dpkg-shlibdeps", ["-O", staged], { cwd: out, env: { PATH: "/usr/bin:/bin" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    if (run.error !== undefined || run.status !== 0) {
      throw new Error(`dpkg-shlibdeps does not name the packages of ${program} (dpkg-dev gives it): ${run.error?.message ?? `status ${run.status}: ${run.stderr.trim()}`}`);
    }
    if (run.stderr.trim() !== "") console.error(run.stderr.trim());
    const line = /^shlibs:Depends=(.+)$/m.exec(run.stdout);
    if (!line) {
      throw new Error(`dpkg-shlibdeps names no package for ${program}: ${JSON.stringify(run.stdout)}`);
    }
    return line[1];
  } finally {
    fs.rmSync(out, { recursive: true });
  }
}

/**
 * The copyright of the package: debian/copyright and a paragraph for each work the two programs
 * carry. The payload's files are held to the manifest of the payload the binary says it carries,
 * the Go modules to the sums the programs were linked with (a module replaced by a folder other
 * than one of this repository stops the build).
 */
export function copyrightFor({ binary, desktop, tree, manifest, nodeHome, goRoot, moduleCache }) {
  const carried = carriedManifest(manifest, payloadIdOf(binary));
  return copyrightOf(fs.readFileSync(path.join(root, "debian", "copyright"), "utf8"), [
    ...storeParagraphs({ manifest: carried, tree, nodeHome }),
    // Each program by its path and the folder of the module that built it, where a relative replacement is read from.
    ...goParagraphs({ programs: [{ program: binary, moduleDirectory: path.join(root, "carrier") }, { program: desktop, moduleDirectory: path.join(root, "desktop") }], goRoot, moduleCache }),
  ]);
}

/** Stages the tree of the package: where each entry goes, its mode, and what it holds. The modes are the ones given here, whatever the umask of the process. */
export function stage(tree, { version, epoch, binary, desktop, arch, copyright }) {
  const docs = path.join("usr", "share", "doc", packageName());
  const folders = [
    ["DEBIAN", 0o755],
    ["usr", 0o755],
    ["usr/bin", 0o755],
    ["usr/share", 0o755],
    ["usr/share/applications", 0o755],
    ["usr/share/doc", 0o755],
    [docs, 0o755],
    ["usr/share/icons", 0o755],
    ["usr/share/icons/hicolor", 0o755],
    ["usr/share/icons/hicolor/scalable", 0o755],
    ["usr/share/icons/hicolor/scalable/apps", 0o755],
  ];
  for (const [name, mode] of folders) fs.mkdirSync(place(tree, name), { recursive: true, mode });

  const read = (name) => fs.readFileSync(path.join(root, "debian", name));
  fs.copyFileSync(binary, place(tree, "usr", "bin", "sepia"));
  fs.copyFileSync(desktop, place(tree, "usr", "bin", "sepia-desktop"));
  fs.writeFileSync(place(tree, "usr", "share", "applications", "sepia.desktop"), read("sepia.desktop"), { mode: 0o644 });
  fs.writeFileSync(place(tree, "usr", "share", "icons", "hicolor", "scalable", "apps", "sepia.svg"), read("sepia.svg"), { mode: 0o644 });
  fs.writeFileSync(place(tree, docs, "copyright"), copyright, { mode: 0o644 });
  fs.writeFileSync(place(tree, docs, "changelog.gz"), gzipSync(read("changelog"), { level: 9 }), { mode: 0o644 });
  const program = renderer();
  if (program === undefined) {
    console.error("sepia: no renderer for the icon (rsvg-convert or inkscape): the scalable icon alone is installed");
  }
  // The folder of a size is made with its icon: a package lists no folder it leaves empty.
  for (const size of SIZES) {
    if (program === undefined) break;
    fs.mkdirSync(place(tree, "usr", "share", "icons", "hicolor", `${size}x${size}`, "apps"), { recursive: true, mode: 0o755 });
    fs.writeFileSync(place(tree, "usr", "share", "icons", "hicolor", `${size}x${size}`, "apps", "sepia.png"), renderedIcon(program, path.join(root, "debian", "sepia.svg"), size), { mode: 0o644 });
  }
  // The control is written once the payload is: Installed-Size is the size of what the
  // package holds, the sums are the sums of what is staged, and Depends names the packages of
  // the libraries the staged desktop application links.
  const control = read("control")
    .toString()
    .replaceAll("@VERSION@", version)
    .replaceAll("@ARCH@", arch)
    .replaceAll("@DEPENDS@", dependsOf(place(tree, "usr", "bin", "sepia-desktop")))
    .replaceAll("@INSTALLED_SIZE@", String(Math.ceil(sizeOf(tree) / 1024)));
  fs.writeFileSync(place(tree, "DEBIAN", "control"), control, { mode: 0o644 });
  fs.writeFileSync(place(tree, "DEBIAN", "md5sums"), sumsOf(tree), { mode: 0o644 });
  // Whatever the umask of the process: the tree of the package is staged at its modes, so that
  // two builds of one tree on one machine give one .deb, and dpkg-deb takes the tree.
  fs.chmodSync(tree, 0o755);
  const programs = PROGRAMS.map((program) => place(tree, program));
  for (const walked of walk(tree)) fs.chmodSync(walked, fs.statSync(walked).isDirectory() || programs.includes(walked) ? 0o755 : 0o644);
  // One time for the whole tree, its root included: what the archive holds is the tree of the
  // changelog. dpkg-deb brings back to SOURCE_DATE_EPOCH an entry dated after it and no other, so
  // an entry left at the time of the build would differ from one build to the next.
  for (const walked of walk(tree)) fs.utimesSync(walked, epoch, epoch);
  fs.utimesSync(tree, epoch, epoch);
}

/** The md5sums of a staged tree, in the order dpkg reads them: `<md5>  <path>`, sorted, without the DEBIAN folder. */
function sumsOf(tree) {
  const lines = [];
  for (const walked of walk(tree)) {
    const under = path.relative(tree, walked);
    if (under === "DEBIAN" || under.startsWith(`DEBIAN${path.sep}`)) continue;
    if (fs.statSync(walked).isDirectory()) continue;
    lines.push(`${createHash("md5").update(fs.readFileSync(walked)).digest("hex")}  ${under}`);
  }
  return lines.length === 0 ? "" : lines.join("\n") + "\n";
}

/** Every file and folder of a tree, sorted, a folder followed by what it holds. */
function walk(tree) {
  const found = [];
  for (const entry of fs.readdirSync(tree, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const walked = path.join(tree, entry.name);
    found.push(walked);
    if (entry.isDirectory()) found.push(...walk(walked));
  }
  return found;
}

/** The bytes a tree holds, without its DEBIAN: what Installed-Size says. */
function sizeOf(tree) {
  let total = 0;
  for (const walked of walk(tree)) {
    if (!walked.includes(`${path.sep}DEBIAN${path.sep}`) && path.basename(walked) !== "DEBIAN") total += fs.statSync(walked).size;
  }
  return total;
}

/** The command the task runs: `build`. */
function main() {
  const words = process.argv.slice(2);
  if (words[0] !== "build") {
    console.error("usage: node scripts/deb.mjs build [--output DIR] [--binary PATH] [--desktop PATH] [--payload-tree DIR] [--manifest FILE] [--node-home DIR]");
    process.exit(2);
  }
  const option = (name, fallback) => {
    const at = words.indexOf(`--${name}`);
    if (at < 0) return fallback;
    if (at + 1 >= words.length) throw new Error(`--${name} is given without its value`);
    return words[at + 1];
  };
  const output = path.resolve(root, option("output", path.join(root, ".scratch", "deb")));
  const binary = path.resolve(root, option("binary", path.join(root, ".scratch", "standalone", "sepia")));
  if (!fs.statSync(binary, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`${binary} is not there: \`task standalone\` builds the binary the package carries`);
  }
  const desktop = path.resolve(root, option("desktop", path.join(root, ".scratch", "standalone", "sepia-desktop")));
  if (!fs.statSync(desktop, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`${desktop} is not there: \`task desktop\` builds the desktop application the package carries`);
  }
  const copyright = copyrightFor({
    binary,
    desktop,
    tree: path.resolve(root, option("payload-tree", path.join(root, ".scratch", "payload", "tree"))),
    manifest: path.resolve(root, option("manifest", path.join(root, "carrier", "payload", "MANIFEST.json"))),
    nodeHome: path.resolve(root, option("node-home", path.join(root, ".scratch", "payload", "node"))),
    goRoot: "/usr/local/go",
    moduleCache: execFileSync("go", ["env", "GOMODCACHE"], { encoding: "utf8" }).trim(),
  });
  const { version, epoch } = ofChangelog();
  const whole = versionOfPackage(version);
  const arch = execFileSync("dpkg", ["--print-architecture"], { encoding: "utf8" }).trim();
  const tree = path.join(output, "tree");
  // The tree of a previous build is the only thing ever removed, and it is the folder this
  // script itself made: the name is the one constant, looked at again before anything goes.
  if (fs.existsSync(tree)) {
    if (path.resolve(tree) !== path.join(path.resolve(output), "tree")) throw new Error(`${tree} is not the tree of this build`);
    fs.rmSync(tree, { recursive: true });
  }
  fs.mkdirSync(tree, { recursive: true, mode: 0o755 });
  stage(tree, { version: whole, epoch: epoch / 1000, binary, desktop, arch, copyright });
  fs.mkdirSync(output, { recursive: true });
  const deb = path.join(output, `${packageName()}_${whole}_${arch}.deb`);
  execFileSync("dpkg-deb", ["--root-owner-group", "--build", "-Zgzip", "-z6", tree, deb], {
    env: { ...process.env, SOURCE_DATE_EPOCH: String(Math.floor(epoch / 1000)) },
    stdio: "inherit",
  });
  const digest = createHash("sha256").update(fs.readFileSync(deb)).digest("hex");
  console.log(`${deb}`);
  console.log(`sha256 ${digest}`);
}

// node runs the file a link leads to, and keeps the link in the script it hands this one: the
// script is this program when it reaches this very file.
if (process.argv[1] !== undefined && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main();
}
