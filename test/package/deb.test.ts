// What the Debian package holds, and that it is built the same twice on this machine: the tree
// it stages, the fields it states, the shortcut it installs and the two binaries it carries are
// held to what debian/, the standalone binary and the desktop application say, and its Depends to
// every library the desktop application links on this machine. The package is built twice into
// the temporary folder of the run, and nothing outside it is written: the real install is the
// user's step.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { dependsOf, renderedIcon, stage, versionOfPackage } from "../../scripts/deb.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BINARY = path.join(ROOT, ".scratch", "standalone", "sepia");
const DESKTOP = path.join(ROOT, ".scratch", "standalone", "sepia-desktop");
const DEBIAN = path.join(ROOT, "debian");
const BUILD = path.join(ROOT, "scripts", "deb.mjs");
const SIZES = ["16x16", "32x32", "48x48"];
/** The machine's own tools answer of the libraries: devbox's ldd and readelf would read nix's. */
const HOST = { PATH: "/usr/bin:/bin" };

const digestOf = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** A folder of the run's temporary directory, which scripts/scratch.mjs keeps to itself. */
function scratch(name: string): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `sepia-deb-${name}-`));
}

/** Builds the package once, into a folder of the run's own, and answers the .deb it made. A umask is given for the shell that runs the build, where a build must answer for what it stages whatever the machine's. */
function build(name: string, umask?: number): string {
  const output = scratch(name);
  const line = `exec node ${JSON.stringify(BUILD)} build --output ${JSON.stringify(output)}`;
  const words = umask === undefined ? ["-c", line] : ["-c", `umask ${umask.toString(8)} && ${line}`];
  execFileSync("sh", words, { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"] });
  const built = fs.readdirSync(output).filter((file) => file.endsWith(".deb"));
  assert.equal(built.length, 1, `one .deb is built, not ${JSON.stringify(built)}`);
  return path.join(output, built[0]);
}

/** Unpacks a .deb, and answers where: the payload alone, as dpkg installs it. */
function unpack(name: string, deb: string): string {
  const target = scratch(`${name}-unpacked`);
  fs.mkdirSync(target, { recursive: true });
  execFileSync("dpkg-deb", ["-x", deb, target]);
  return target;
}

/** The version and the date the changelog states, as the build reads them. */
function ofChangelog(): { version: string; epoch: number } {
  const text = fs.readFileSync(path.join(DEBIAN, "changelog"), "utf8");
  const version = /^sepia \(([^ )]+)\) /.exec(text.split("\n", 1)[0])?.[1];
  assert.ok(version, "debian/changelog states a version");
  const date = /^ -- .*  (.+)$/m.exec(text)?.[1];
  assert.ok(date, "debian/changelog states a date");
  const epoch = Date.parse(date) / 1000;
  assert.ok(!Number.isNaN(epoch), `the date of the changelog is read: ${date}`);
  return { version, epoch };
}

/** The groups of a desktop entry, each a map of its keys: what a reader of the file sees. */
function groupsOf(text: string): Map<string, Map<string, string>> {
  const groups = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;
  for (const line of text.split("\n")) {
    const group = /^\[(.+)\]$/.exec(line);
    if (group) {
      assert.ok(!groups.has(group[1]), `the group ${group[1]} is written once`);
      current = new Map();
      groups.set(group[1], current);
    } else if (line !== "" && !line.startsWith("#")) {
      assert.ok(current !== undefined, `${JSON.stringify(line)} stands in a group`);
      const at = line.indexOf("=");
      assert.ok(at > 0, `${JSON.stringify(line)} is a key and its value`);
      assert.ok(!current.has(line.slice(0, at)), `the key ${line.slice(0, at)} is written once in its group`);
      current.set(line.slice(0, at), line.slice(at + 1));
    }
  }
  return groups;
}

/** The names of the packages a Depends field states, alternatives included, without their versions. */
const namesOf = (field: string): string[] =>
  field
    .split(/[,|]/)
    .map((term) => term.trim().split(/[ (:]/)[0])
    .filter((name) => name !== "");

/** The libraries ldd names for a program, by the path each is loaded from, as the machine's loader answers. */
function librariesOf(program: string): Map<string, string> {
  const said = execFileSync("/usr/bin/ldd", [program], { env: HOST, encoding: "utf8" });
  const libraries = new Map<string, string>();
  for (const line of said.split("\n")) {
    const found = /^\s*(\S+) => (\S+) \(0x[0-9a-f]+\)$/.exec(line);
    if (found) libraries.set(found[1], found[2]);
  }
  return libraries;
}

/** The installed package each file of the machine belongs to, by the path the kernel reaches: one question to dpkg for them all. */
function ownersOf(files: string[]): Map<string, string> {
  const real = new Map(files.map((file) => [file, fs.realpathSync(file)]));
  const said = execFileSync("dpkg-query", ["-S", ...new Set(real.values())], { env: HOST, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const byPath = new Map<string, string>();
  for (const line of said.split("\n")) {
    const owned = /^([^:,\s]+)[^:]*(?::[^:\s]+)?: (\/.+)$/.exec(line);
    if (owned && !line.startsWith("diversion ") && !byPath.has(owned[2])) byPath.set(owned[2], owned[1]);
  }
  const owners = new Map<string, string>();
  for (const [file, path] of real) {
    const owner = byPath.get(path);
    assert.ok(owner !== undefined, `dpkg names the package of ${file} (${path}):\n${said}`);
    owners.set(file, owner);
  }
  return owners;
}

/** The installed packages a set of packages needs, itself included: every Depends and Pre-Depends followed, each alternative and each package that provides a name. */
function installedClosure(roots: string[]): Set<string> {
  const said = execFileSync("dpkg-query", ["-W", "-f", "${Package}\t${Provides}\t${Depends}, ${Pre-Depends}\t${db:Status-Abbrev}\n"], { env: HOST, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const needs = new Map<string, string[]>();
  const providers = new Map<string, string[]>();
  for (const line of said.split("\n")) {
    const [name, provides, depends, status] = line.split("\t");
    if (status === undefined || !status.startsWith("ii")) continue;
    needs.set(name, namesOf(depends));
    for (const provided of namesOf(provides)) providers.set(provided, [...(providers.get(provided) ?? []), name]);
  }
  const closure = new Set<string>();
  const waiting = [...roots];
  while (waiting.length > 0) {
    const name = waiting.pop()!;
    for (const installed of needs.has(name) ? [name] : (providers.get(name) ?? [])) {
      if (closure.has(installed)) continue;
      closure.add(installed);
      waiting.push(...(needs.get(installed) ?? []));
    }
  }
  return closure;
}

const aRenderer = (): string | undefined => {
  for (const program of ["rsvg-convert", "inkscape"]) {
    try {
      execFileSync(program, ["--version"], { stdio: "ignore" });
      return program;
    } catch {
      // The next one, or none.
    }
  }
  return undefined;
};

describe("the Debian package", () => {
  const deb = build("once");
  const unpacked = unpack("contents", deb);
  const { version, epoch } = ofChangelog();

  it("carries the binary, the shortcut, the icon and the docs, with their modes", () => {
    const walked = (under: string) => fs.statSync(path.join(unpacked, under));
    assert.equal(digestOf(path.join(unpacked, "usr", "bin", "sepia")), digestOf(BINARY), "usr/bin/sepia is the standalone binary");
    assert.equal(walked("usr/bin/sepia").mode & 0o777, 0o755, "the binary may be run");
    assert.equal(digestOf(path.join(unpacked, "usr", "bin", "sepia-desktop")), digestOf(DESKTOP), "usr/bin/sepia-desktop is the desktop application, beside the carrier it starts");
    assert.equal(walked("usr/bin/sepia-desktop").mode & 0o777, 0o755, "the desktop application may be run");
    assert.deepEqual(fs.readdirSync(path.join(unpacked, "usr", "bin")).sort(), ["sepia", "sepia-desktop"], "usr/bin holds the two programs, and nothing else");
    assert.equal(
      fs.readFileSync(path.join(unpacked, "usr", "share", "applications", "sepia.desktop"), "utf8"),
      fs.readFileSync(path.join(DEBIAN, "sepia.desktop"), "utf8"),
      "the shortcut is the one of debian/",
    );
    assert.equal(walked("usr/share/applications/sepia.desktop").mode & 0o777, 0o644, "the shortcut is read by everyone");
    assert.equal(
      fs.readFileSync(path.join(unpacked, "usr", "share", "icons", "hicolor", "scalable", "apps", "sepia.svg"), "utf8"),
      fs.readFileSync(path.join(DEBIAN, "sepia.svg"), "utf8"),
      "the icon is the one of debian/",
    );
    assert.equal(gunzipSync(fs.readFileSync(path.join(unpacked, "usr", "share", "doc", "sepia", "changelog.gz"))).toString("utf8"), fs.readFileSync(path.join(DEBIAN, "changelog"), "utf8"), "the changelog is the one of debian/");
    assert.equal(fs.readFileSync(path.join(unpacked, "usr", "share", "doc", "sepia", "copyright"), "utf8"), fs.readFileSync(path.join(DEBIAN, "copyright"), "utf8"), "the copyright is the one of debian/");
    for (const under of ["usr", "usr/share", "usr/share/applications", "usr/share/doc", "usr/share/doc/sepia", "usr/share/icons", "usr/share/icons/hicolor", "usr/share/icons/hicolor/scalable", "usr/share/icons/hicolor/scalable/apps"]) {
      assert.equal(walked(under).mode & 0o777, 0o755, `${under} is a folder everyone goes through`);
    }
    if (aRenderer() !== undefined) {
      for (const size of SIZES) {
        const png = path.join(unpacked, "usr", "share", "icons", "hicolor", size, "apps", "sepia.png");
        assert.equal(fs.existsSync(png), true, `the icon at ${size} is rendered`);
        assert.equal(fs.statSync(png).mode & 0o777, 0o644, `the icon at ${size} is read by everyone`);
      }
    }
    assert.ok(!fs.existsSync(path.join(unpacked, "DEBIAN")), "the control folder is not installed with the payload");
  });

  it("is staged at one time, the one the changelog says", () => {
    for (const under of ["usr/bin/sepia", "usr/bin/sepia-desktop", "usr/share/applications/sepia.desktop", "usr/share/icons/hicolor/scalable/apps/sepia.svg", "usr/share/doc/sepia/copyright"]) {
      assert.equal(Math.floor(fs.statSync(path.join(unpacked, under)).mtimeMs / 1000), epoch, `${under} is dated by the changelog`);
    }
    assert.equal(Math.floor(fs.statSync(path.join(unpacked, "usr")).mtimeMs / 1000), epoch, "the folders are dated by the changelog too");
  });

  it("says what it is, and nothing is left to fill in", () => {
    const field = (name: string) => execFileSync("dpkg-deb", ["--field", deb, name], { encoding: "utf8" }).trim();
    assert.equal(field("Package"), "sepia");
    assert.equal(field("Version"), version, "the version is the one of the changelog");
    assert.equal(field("Architecture"), execFileSync("dpkg", ["--print-architecture"], { encoding: "utf8" }).trim(), "the package is of this machine");
    assert.equal(field("Maintainer"), "devthejo <devthejo@protonmail.com>");
    assert.match(field("Recommends"), /zenity \| kdialog/);
    assert.match(field("Recommends"), /xdg-utils/);
    assert.ok(field("Description").length > 0, "the package says what it is");
    // Read as one text: the lines of a description are cut where the words fall.
    const description = field("Description").replace(/\s+/g, " ");
    assert.ok(description.includes("sepia-desktop"), "the package says it carries the desktop application");
    assert.ok(!description.includes("sans rien installer"), "the package does not say it needs nothing else: the desktop application needs WebKitGTK");
    const installed = Number(field("Installed-Size"));
    assert.ok(installed > 0, `Installed-Size is said (${installed})`);
    const control = execFileSync("dpkg-deb", ["--info", deb], { encoding: "utf8" });
    for (const placeholder of ["@VERSION@", "@ARCH@", "@DEPENDS@", "@INSTALLED_SIZE@"]) {
      assert.ok(!control.includes(placeholder), `${placeholder} is not left in the control file`);
    }
  });

  it("keeps the sums of what it installs", () => {
    const said = execFileSync("dpkg-deb", ["--info", deb, "md5sums"], { encoding: "utf8" }).trim().split("\n");
    const kept = new Map<string, string>();
    const walk = (under: string): void => {
      for (const entry of fs.readdirSync(path.join(unpacked, under), { withFileTypes: true })) {
        const walked = path.posix.join(under, entry.name);
        if (entry.isDirectory()) walk(walked);
        else kept.set(walked, createHash("md5").update(fs.readFileSync(path.join(unpacked, walked))).digest("hex"));
      }
    };
    walk("");
    assert.equal(said.length, kept.size, "every file of the package is summed");
    const seen = new Map<string, string>();
    for (const line of said) {
      const [digest, under] = line.split(/ {2}/);
      seen.set(under, digest);
      assert.equal(digest, kept.get(under), `the sum of ${under} is the one of what is installed`);
    }
    assert.deepEqual([...seen.keys()].sort(), [...kept.keys()].sort(), "the sums name what is installed, and only that");
    assert.deepEqual([...seen.keys()], [...seen.keys()].sort(), "the sums are in a sorted order");
  });

  it("installs a shortcut the desktop accepts, which opens the window, with the actions « Quitter sepia » and « Ouvrir dans le navigateur »", () => {
    const installed = path.join(unpacked, "usr", "share", "applications", "sepia.desktop");
    execFileSync("desktop-file-validate", [installed]);
    const groups = groupsOf(fs.readFileSync(installed, "utf8"));
    assert.deepEqual([...groups.keys()], ["Desktop Entry", "Desktop Action quit", "Desktop Action browser"], "the entry and its two actions, and no other group");
    const entry = groups.get("Desktop Entry")!;
    assert.equal(entry.get("Exec"), "/usr/bin/sepia-desktop", "the shortcut opens the desktop application");
    // GNOME ties a window to its entry by this name, the class GTK gives the window from the
    // program's name (desktop/main.go, ProgramName); the smoke reads it on the window (scenario 1).
    assert.equal(entry.get("StartupWMClass"), "sepia-desktop", "the window is the shortcut's by its class");
    assert.equal(entry.get("Actions"), "quit;browser;", "the shortcut carries two actions");
    const quit = groups.get("Desktop Action quit")!;
    assert.equal(quit.get("Name"), "Quitter sepia", "the first action is named in French");
    assert.equal(quit.get("Exec"), "/usr/bin/sepia self quit", "the first action ends the interface");
    const browser = groups.get("Desktop Action browser")!;
    assert.equal(browser.get("Name"), "Ouvrir dans le navigateur", "the second action is named in French");
    assert.equal(browser.get("Exec"), "/usr/bin/sepia self launch", "the second action opens the interface in the browser");
    for (const [name, group] of groups) {
      const program = group.get("Exec")!.split(" ")[0];
      assert.ok(fs.statSync(path.join(unpacked, program), { throwIfNoEntry: false })?.isFile(), `${name} starts a program the package installs (${program})`);
    }
  });

  it("depends on the packages of every library the desktop application links, and on nothing of /nix/store", () => {
    const depends = execFileSync("dpkg-deb", ["--field", deb, "Depends"], { encoding: "utf8" }).trim();
    assert.ok(depends !== "", "the package states its Depends");
    const program = path.join(unpacked, "usr", "bin", "sepia-desktop");
    const said = execFileSync("/usr/bin/ldd", [program], { env: HOST, encoding: "utf8" });
    assert.ok(!said.includes("/nix/store"), "the desktop application links no library of /nix/store");
    assert.ok(!said.includes("not found"), `every library of the desktop application is on this machine:\n${said}`);
    const libraries = librariesOf(program);
    assert.ok(libraries.has("libwebkit2gtk-4.1.so.0"), "the desktop application links WebKitGTK 4.1");
    const named = new Set(namesOf(depends));
    // What the program itself needs is named by Depends; what those libraries need, by the
    // packages Depends names, as dpkg installs them.
    const needed = [...execFileSync("/usr/bin/readelf", ["-d", program], { env: HOST, encoding: "utf8" }).matchAll(/\(NEEDED\)\s+Shared library: \[([^\]]+)\]/g)].map((found) => found[1]);
    assert.ok(needed.length > 0, "the desktop application needs libraries");
    const owners = ownersOf([...libraries.values()]);
    for (const library of needed) {
      const loaded = libraries.get(library);
      assert.ok(loaded !== undefined, `ldd loads ${library}`);
      const owner = owners.get(loaded)!;
      assert.ok(named.has(owner), `${library}, which the desktop application needs, is of ${owner}, which Depends names: ${depends}`);
    }
    const closure = installedClosure([...named]);
    for (const [library, loaded] of libraries) {
      const owner = owners.get(loaded)!;
      assert.ok(closure.has(owner), `${library} is of ${owner}, which the packages of Depends bring: ${depends}`);
    }
    assert.equal(execFileSync("/usr/bin/readelf", ["-d", path.join(unpacked, "usr", "bin", "sepia")], { env: HOST, encoding: "utf8" }).includes("(NEEDED)"), false, "the carrier needs no library: it is static");
  });

  it("carries a desktop application built for production, without an inspector", () => {
    const built = execFileSync("go", ["version", "-m", path.join(unpacked, "usr", "bin", "sepia-desktop")], { encoding: "utf8" });
    assert.match(built, /^\s*build\s+-tags=desktop,webkit2_41,production$/m, `the desktop application is built with the tags of task desktop:\n${built}`);
  });

  it("starts the pi it carries from where it is unpacked", { timeout: 120_000 }, () => {
    const data = scratch("data");
    const said = execFileSync(path.join(unpacked, "usr", "bin", "sepia"), ["--version"], {
      env: { PATH: process.env.PATH, XDG_DATA_HOME: data, HOME: data },
      encoding: "utf8",
      timeout: 100_000,
    }).trim();
    assert.match(said, /^\d+\.\d+\.\d+$/, `the binary of the package answers a pi version, not: ${said}`);
  });

  it("has the desktop application answer its help from where it is unpacked, with no screen", { timeout: 60_000 }, () => {
    const data = scratch("desktop-help");
    const said = execFileSync(path.join(unpacked, "usr", "bin", "sepia-desktop"), ["--help"], {
      env: { PATH: HOST.PATH, HOME: data, XDG_DATA_HOME: data, XDG_RUNTIME_DIR: data },
      encoding: "utf8",
      timeout: 30_000,
    });
    assert.match(said, /^Utilisation : sepia-desktop \[DOSSIER…\]$/m, `the desktop application of the package says its usage, not: ${said}`);
    assert.deepEqual(fs.readdirSync(data), [], "asked for its help, the desktop application writes nothing");
  });
});

describe("the Debian package built twice", () => {
  it("gives one file", { timeout: 600_000 }, () => {
    const first = build("first");
    // The second build runs behind a shell that hides what the first could read: the tree is
    // staged at its modes whatever the umask, and two builds of one tree give one .deb.
    const second = build("second", 0o077);
    assert.equal(path.basename(first), path.basename(second), "the two builds name the package the same");
    assert.equal(digestOf(first), digestOf(second), "two builds of one tree on this machine give one .deb");
  });
});

describe("the build's reading of debian/", () => {
  it("refuses a version that is not the manifest's", () => {
    const { version } = ofChangelog();
    assert.throws(() => versionOfPackage("0.2.0-1"), /one version, or the other/, "another upstream version is refused");
    assert.doesNotThrow(() => versionOfPackage("0.1.0-2"), "a change of revision is not a change of version");
    assert.doesNotThrow(() => versionOfPackage(version), "the version of the changelog is the one of the manifest");
  });

  it("stages the tree at its modes whatever the umask", () => {
    const tree = path.join(scratch("staged"), "tree");
    fs.mkdirSync(tree, { mode: 0o700 });
    const before = process.umask(0o077);
    try {
      stage(tree, { version: "0.1.0-1", epoch: 0, binary: BINARY, desktop: DESKTOP, arch: "amd64" });
    } finally {
      process.umask(before);
    }
    const modeOf = (under: string) => fs.statSync(path.join(tree, under)).mode & 0o777;
    assert.equal(modeOf("."), 0o755, "the root of the tree is a folder everyone goes through");
    assert.equal(modeOf("usr/bin/sepia"), 0o755, "the binary may be run");
    assert.equal(modeOf("usr/bin/sepia-desktop"), 0o755, "the desktop application may be run");
    assert.equal(modeOf("usr/share/applications/sepia.desktop"), 0o644, "the shortcut is read by everyone");
    assert.equal(modeOf("usr/share/doc/sepia/copyright"), 0o644, "the copyright is read by everyone");
    assert.equal(modeOf("DEBIAN"), 0o755, "the control folder is one dpkg-deb takes");
    assert.equal(modeOf("DEBIAN/control"), 0o644, "the control file is read by everyone");
    assert.equal(modeOf("usr/share/icons/hicolor/scalable/apps"), 0o755, "the folders of the icon are gone through by everyone");
  });

  it("names the packages of the desktop's libraries from a scratch folder it makes, and leaves nothing in it", () => {
    const base = scratch("shlibs-root");
    const depends = dependsOf(DESKTOP, base);
    assert.ok(namesOf(depends).includes("libwebkit2gtk-4.1-0"), `the packages name WebKitGTK 4.1: ${depends}`);
    assert.ok(namesOf(depends).includes("libc6"), `the packages name the C library: ${depends}`);
    assert.deepEqual(fs.readdirSync(path.join(base, ".scratch")), [], "the scratch folder of dpkg-shlibdeps is removed");
  });

  it("refuses a desktop application whose libraries no package names", () => {
    const base = scratch("shlibs-static");
    assert.throws(() => dependsOf(BINARY, base), /dpkg-shlibdeps names no package for/, "a static program, or one that is no program, has no Depends to state");
    assert.deepEqual(fs.readdirSync(path.join(base, ".scratch")), [], "the scratch folder of dpkg-shlibdeps is removed after a refusal too");
  });

  it("makes the scratch folder of the icons where it does not exist", () => {
    const program = aRenderer();
    if (program === undefined) {
      return; // no renderer on the machine: the scalable icon alone, and nothing rendered
    }
    const base = scratch("icon-root");
    const bytes = renderedIcon(program, path.join(DEBIAN, "sepia.svg"), 48, base);
    assert.ok(bytes.length > 8, `the icon is rendered (${bytes.length} bytes)`);
    assert.equal(bytes[0], 0x89, "what is rendered is a PNG");
  });
});
