// What the Debian package holds, and that it is built the same twice on this machine: the tree
// it stages, the fields it states, the shortcut it installs and the two binaries it carries are
// held to what debian/, the standalone binary and the desktop application say, and its Depends to
// every library the desktop application links on this machine. The package is built twice into
// the temporary folder of the run, and nothing outside it is written: the real install is the
// user's step.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { copyrightFor, dependsOf, renderedIcon, stage, versionOfPackage } from "../../scripts/deb.mjs";
import { carriedManifest, copyrightLinesOf, copyrightOf, goBuildOf, goParagraphs, licenceOfText, moduleSum, payloadIdOf, RUST_PROGRAMS, storeParagraphs } from "../../scripts/copyright.mjs";
import { idOf, manifestOf } from "../../scripts/payload.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BINARY = path.join(ROOT, ".scratch", "standalone", "sepia");
const DESKTOP = path.join(ROOT, ".scratch", "standalone", "sepia-desktop");
const DEBIAN = path.join(ROOT, "debian");
const BUILD = path.join(ROOT, "scripts", "deb.mjs");
const SIZES = ["16x16", "32x32", "48x48"];
/** The name of the package: `sepia` is Ubuntu's and Debian's package of an Emacs mode for Perl, of a higher version, which an upgrade put in its place. */
const NAME = "sepia-code";
/** Where the package keeps its docs, under its own name: Ubuntu's `sepia` keeps its own under `usr/share/doc/sepia`. */
const DOCS = `usr/share/doc/${NAME}`;
/** What the standalone binary carries, where `task payload` builds it. */
const MANIFEST = path.join(ROOT, "carrier", "payload", "MANIFEST.json");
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
  const version = /^\S+ \(([^ )]+)\) /.exec(text.split("\n", 1)[0])?.[1];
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

/** The folders of a tree that hold nothing, by their place under it. */
function emptyFolders(tree: string, under = ""): string[] {
  const entries = fs.readdirSync(path.join(tree, under), { withFileTypes: true });
  if (entries.length === 0 && under !== "") return [under];
  return entries.filter((entry) => entry.isDirectory()).flatMap((entry) => emptyFolders(tree, path.posix.join(under, entry.name)));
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
    assert.equal(gunzipSync(fs.readFileSync(path.join(unpacked, DOCS, "changelog.gz"))).toString("utf8"), fs.readFileSync(path.join(DEBIAN, "changelog"), "utf8"), "the changelog is the one of debian/");
    for (const under of ["usr", "usr/share", "usr/share/applications", "usr/share/doc", DOCS, "usr/share/icons", "usr/share/icons/hicolor", "usr/share/icons/hicolor/scalable", "usr/share/icons/hicolor/scalable/apps"]) {
      assert.equal(walked(under).mode & 0o777, 0o755, `${under} is a folder everyone goes through`);
    }
    assert.ok(!fs.existsSync(path.join(unpacked, "DEBIAN")), "the control folder is not installed with the payload");
    assert.deepEqual(emptyFolders(unpacked), [], "the package lists no folder it leaves empty");
  });

  it("renders the icon at 16, 32 and 48 pixels", { skip: aRenderer() === undefined ? "no renderer of the icon on this machine (rsvg-convert, inkscape)" : false }, () => {
    for (const size of SIZES) {
      const png = path.join(unpacked, "usr", "share", "icons", "hicolor", size, "apps", "sepia.png");
      assert.equal(fs.existsSync(png), true, `the icon at ${size} is rendered`);
      assert.equal(fs.statSync(png).mode & 0o777, 0o644, `the icon at ${size} is read by everyone`);
    }
  });

  it("declares each work it carries, with its holders and its licence", () => {
    const text = fs.readFileSync(path.join(unpacked, DOCS, "copyright"), "utf8");
    const paragraphs = text.replace(/\n+$/, "").split(/\n\n+/);
    const template = fs.readFileSync(path.join(DEBIAN, "copyright"), "utf8").replace(/\n+$/, "").split(/\n\n+/);
    const ownFiles = template.filter((paragraph) => !paragraph.startsWith("License:"));
    const ownLicences = template.filter((paragraph) => paragraph.startsWith("License:"));
    assert.deepEqual(paragraphs.slice(0, ownFiles.length), ownFiles, "the copyright starts with the header and the paragraphs of debian/copyright");
    assert.deepEqual(paragraphs.slice(-ownLicences.length), ownLicences, "the copyright ends with the stand-alone licences of debian/copyright");
    // Every field of a paragraph is a name at the start of a line, its value going on in lines that start with a space.
    const fieldsOf = (paragraph: string) => {
      const fields = new Map<string, string>();
      let name = "";
      for (const line of paragraph.split("\n")) {
        if (line.startsWith(" ")) {
          assert.ok(name !== "", `a line goes on a field: ${JSON.stringify(line)}`);
          fields.set(name, `${fields.get(name)}\n${line}`);
          continue;
        }
        const field = /^([A-Za-z-]+): ?(.*)$/.exec(line);
        assert.ok(field, `${JSON.stringify(line)} is a field of the paragraph:\n${paragraph.slice(0, 300)}`);
        assert.ok(!fields.has(field[1]), `${field[1]} is stated once in its paragraph`);
        name = field[1];
        fields.set(name, field[2]);
      }
      return fields;
    };
    const files = new Map<string, Map<string, string>>();
    const standAlone = new Set<string>();
    for (const paragraph of paragraphs.slice(1)) {
      const fields = fieldsOf(paragraph);
      if (fields.has("Files")) {
        assert.ok((fields.get("Copyright") ?? "").trim() !== "", `${fields.get("Files")} names who holds its copyright`);
        assert.ok((fields.get("License") ?? "").trim() !== "", `${fields.get("Files")} names its licence`);
        files.set(fields.get("Files")!, fields);
      } else {
        assert.ok(fields.has("License"), `a paragraph that names no files is a licence:\n${paragraph.slice(0, 200)}`);
        standAlone.add(fields.get("License")!.split("\n")[0].trim());
      }
    }
    // Every short name a paragraph states without its text is given by a stand-alone paragraph.
    for (const [name, fields] of files) {
      const licence = fields.get("License")!;
      if (licence.includes("\n")) continue;
      for (const short of licence.replace(/[()]/g, " ").split(/\s+(?:or|and)\s+/)) {
        assert.ok(standAlone.has(short.trim()), `${short} of ${name} has its text in a stand-alone paragraph`);
      }
    }
    // What the payload carries, read from its manifest: every npm package by its folder and its manifest's licence, Node, ripgrep and fd.
    const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
    const packages = manifest.entries.map((entry: { path: string }) => entry.path).filter((name: string) => /^pkg\/(?:node_modules\/(?:@[^/]+\/)?[^/]+\/)+package\.json$/.test(name));
    assert.ok(packages.length > 100, `the payload carries pi's closure (${packages.length} packages)`);
    for (const name of packages) {
      const folder = name.slice(0, -"/package.json".length);
      const stated = JSON.parse(fs.readFileSync(path.join(ROOT, ".scratch", "payload", "tree", name), "utf8")).license;
      const fields = files.get(`${folder}/*`);
      assert.ok(fields !== undefined, `${folder}, which the payload carries, is declared`);
      const said = fields.get("License")!.split("\n")[0].trim();
      assert.equal(said, String(stated).replace(/^\((.*)\)$/, "$1").replace(/ OR /g, " or ").replace(/ AND /g, " and "), `${folder} is declared under the licence its manifest states`);
    }
    // The last paragraph whose pattern matches a file states it: a package npm nested in another is declared after it.
    const order = [...files.keys()];
    for (const name of packages) {
      const folder = name.slice(0, -"/package.json".length);
      const parent = /^(.*)\/node_modules\/(?:@[^/]+\/)?[^/]+$/.exec(folder)?.[1];
      if (parent === undefined || parent === "pkg") continue;
      assert.ok(order.indexOf(`${folder}/*`) > order.indexOf(`${parent}/*`), `${folder} is declared after ${parent}, which holds it`);
    }
    for (const carried of ["node", "bin/rg", "bin/fd"]) assert.ok(files.has(carried), `${carried}, which the payload carries, is declared`);
    assert.ok(files.get("node")!.get("License")!.split("\n").length > 100, "Node's own LICENSE is given whole");
    // What the two Go programs link, as `go version -m` says it, read as the build reads it (goBuildOf: a module replaced by a
    // folder of this repository alone is sepia's own, declared here): Go itself, and each module.
    assert.ok(files.has("go/*"), "the runtime of Go both programs link is declared");
    for (const [program, folder] of [
      [BINARY, "carrier"],
      [DESKTOP, "desktop"],
    ]) {
      for (const module of goBuildOf(program, "go", { moduleDirectory: path.join(ROOT, folder) }).modules) {
        assert.ok(files.has(`${module.path}@${module.version}/*`), `${module.replaced ?? module.path}@${module.version}, which ${path.basename(program)} links, is declared`);
      }
    }
  });

  it("is staged at one time, the one the changelog says", () => {
    for (const under of ["usr/bin/sepia", "usr/bin/sepia-desktop", "usr/share/applications/sepia.desktop", "usr/share/icons/hicolor/scalable/apps/sepia.svg", `${DOCS}/copyright`]) {
      assert.equal(Math.floor(fs.statSync(path.join(unpacked, under)).mtimeMs / 1000), epoch, `${under} is dated by the changelog`);
    }
    assert.equal(Math.floor(fs.statSync(path.join(unpacked, "usr")).mtimeMs / 1000), epoch, "the folders are dated by the changelog too");
  });

  it("says what it is, and nothing is left to fill in", () => {
    const field = (name: string) => execFileSync("dpkg-deb", ["--field", deb, name], { encoding: "utf8" }).trim();
    assert.equal(field("Package"), NAME);
    assert.equal(field("Version"), version, "the version is the one of the changelog");
    assert.equal(field("Architecture"), execFileSync("dpkg", ["--print-architecture"], { encoding: "utf8" }).trim(), "the package is of this machine");
    assert.equal(field("Maintainer"), "devthejo <devthejo@protonmail.com>");
    assert.match(field("Recommends"), /zenity \| kdialog/);
    assert.match(field("Recommends"), /xdg-utils/);
    assert.ok(field("Description").length > 0, "the package says what it is");
    // Read as one text: the lines of a description are cut where the words fall.
    const description = field("Description").replace(/\s+/g, " ");
    assert.ok(description.includes("sepia-desktop"), "the package says it carries the desktop application");
    assert.ok(!/sans rien installer|without installing anything else/.test(description), "the package does not say it needs nothing else: the desktop application needs WebKitGTK");
    const installed = Number(field("Installed-Size"));
    assert.ok(installed > 0, `Installed-Size is said (${installed})`);
    const control = execFileSync("dpkg-deb", ["--info", deb], { encoding: "utf8" });
    for (const placeholder of ["@VERSION@", "@ARCH@", "@DEPENDS@", "@INSTALLED_SIZE@"]) {
      assert.ok(!control.includes(placeholder), `${placeholder} is not left in the control file`);
    }
  });

  it("takes the place of this application's package of the name sepia, and of no other", () => {
    const field = (name: string) => execFileSync("dpkg-deb", ["--field", deb, name], { encoding: "utf8" }).trim();
    assert.equal(field("Package"), NAME, "the package is not named sepia, which Ubuntu's archive gives an Emacs mode of a higher version");
    assert.ok(path.basename(deb).startsWith(`${NAME}_`), `the file is named after the package: ${path.basename(deb)}`);
    assert.ok(!fs.existsSync(path.join(unpacked, "usr", "share", "doc", "sepia")), "nothing is installed where Ubuntu's sepia keeps its docs");
    // dpkg itself says what a bound takes in: the last package of this application under the
    // old name, and not the version of Ubuntu's sepia (noble's 0.992-8).
    const below = (version: string, bound: string) => {
      const run = spawnSync("dpkg", ["--compare-versions", version, "lt", bound], { env: HOST });
      assert.ok(run.error === undefined && (run.status === 0 || run.status === 1), `dpkg compares ${version} with ${bound}`);
      return run.status === 0;
    };
    for (const relation of ["Conflicts", "Replaces"]) {
      const bound = /^sepia \(<< ([^ )]+)\)$/.exec(field(relation))?.[1];
      assert.ok(bound, `${relation} names the package sepia below a version: ${JSON.stringify(field(relation))}`);
      assert.ok(below("0.1.0-3", bound), `${relation} takes in this application's last package named sepia (0.1.0-3 << ${bound})`);
      assert.ok(!below("0.992-8", bound), `${relation} leaves Ubuntu's sepia alone (0.992-8 is not << ${bound})`);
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
    assert.equal(entry.get("GenericName"), "Coding agent");
    assert.equal(entry.get("GenericName[fr]"), "Agent de code");
    const quit = groups.get("Desktop Action quit")!;
    assert.equal(quit.get("Name"), "Quit Sepia", "English is the base language");
    assert.equal(quit.get("Name[fr]"), "Quitter Sepia", "the first action has a French label");
    assert.equal(quit.get("Exec"), "/usr/bin/sepia self quit", "the first action ends the interface");
    const browser = groups.get("Desktop Action browser")!;
    assert.equal(browser.get("Name"), "Open in browser");
    assert.equal(browser.get("Name[fr]"), "Ouvrir dans le navigateur", "the second action has a French label");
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

  it("recommends the package of the module that reads the window's icon", () => {
    // The window's icon is the SVG the desktop application embeds; gdk-pixbuf reads it at run time
    // with the module its cache names for SVG, which no library of the program's needs.
    const icon = fs.readFileSync(path.join(ROOT, "desktop", "internal", "window", "sepia.svg"), "utf8");
    assert.match(icon, /<svg[\s>]/, "the window's icon is an SVG");
    const multiarch = execFileSync("dpkg-architecture", ["-qDEB_HOST_MULTIARCH"], { env: HOST, encoding: "utf8" }).trim();
    const cache = fs.readFileSync(`/usr/lib/${multiarch}/gdk-pixbuf-2.0/2.10.0/loaders.cache`, "utf8");
    const svg = cache.split(/\n\s*\n/).map((block) => block.split("\n").filter((line) => line !== "" && !line.startsWith("#"))).find((lines) => (lines[2] ?? "").includes('"image/svg+xml"'));
    assert.ok(svg, `gdk-pixbuf names a module for SVG on this machine:\n${cache.slice(0, 400)}`);
    const module = /^"([^"]+)"$/.exec(svg[0])?.[1];
    assert.ok(module, `the module is named by its path: ${svg[0]}`);
    const owner = ownersOf([module]).get(module)!;
    const field = (name: string) => execFileSync("dpkg-deb", ["--field", deb, name], { encoding: "utf8" }).trim();
    const brought = installedClosure([...namesOf(field("Depends")), ...namesOf(field("Recommends"))]);
    assert.ok(brought.has(owner), `${module}, which reads the window's icon, is of ${owner}, which the package neither depends on nor recommends`);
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
    for (const [language, heading] of [
      ["en", /^Usage: sepia-desktop \[FOLDER…\]$/m],
      ["fr", /^Utilisation : sepia-desktop \[DOSSIER…\]$/m],
    ] as const) {
      const said = execFileSync(path.join(unpacked, "usr", "bin", "sepia-desktop"), ["--help"], {
        env: { PATH: HOST.PATH, HOME: data, XDG_DATA_HOME: data, XDG_RUNTIME_DIR: data, SEPIA_LANGUAGE: language },
        encoding: "utf8",
        timeout: 30_000,
      });
      assert.match(said, heading, `the desktop application of the package says its ${language} usage, not: ${said}`);
    }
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
      stage(tree, { version: "0.1.0-1", epoch: 0, binary: BINARY, desktop: DESKTOP, arch: "amd64", copyright: "Format: x\n" });
    } finally {
      process.umask(before);
    }
    const modeOf = (under: string) => fs.statSync(path.join(tree, under)).mode & 0o777;
    assert.equal(modeOf("."), 0o755, "the root of the tree is a folder everyone goes through");
    assert.equal(modeOf("usr/bin/sepia"), 0o755, "the binary may be run");
    assert.equal(modeOf("usr/bin/sepia-desktop"), 0o755, "the desktop application may be run");
    assert.equal(modeOf("usr/share/applications/sepia.desktop"), 0o644, "the shortcut is read by everyone");
    assert.equal(modeOf(`${DOCS}/copyright`), 0o644, "the copyright is read by everyone");
    assert.equal(modeOf("DEBIAN"), 0o755, "the control folder is one dpkg-deb takes");
    assert.equal(modeOf("DEBIAN/control"), 0o644, "the control file is read by everyone");
    assert.equal(modeOf("usr/share/icons/hicolor/scalable/apps"), 0o755, "the folders of the icon are gone through by everyone");
  });

  it("dates the root of the tree too, so that a changelog dated after the build still gives one file", () => {
    // dpkg-deb brings back to SOURCE_DATE_EPOCH an entry dated after it, and no other: a root left
    // at the time of the build is in the archive as that time once the changelog is the later.
    const tree = path.join(scratch("dated"), "tree");
    fs.mkdirSync(tree);
    const later = Math.floor(Date.now() / 1000) + 86_400;
    stage(tree, { version: "0.1.0-1", epoch: later, binary: BINARY, desktop: DESKTOP, arch: "amd64", copyright: "Format: x\n" });
    assert.equal(Math.floor(fs.statSync(tree).mtimeMs / 1000), later, "the root of the tree is dated by the changelog");
    assert.equal(Math.floor(fs.statSync(path.join(tree, "usr")).mtimeMs / 1000), later, "and what it holds");
  });

  it("stages no folder of the icon's sizes where no renderer draws them", () => {
    const tree = path.join(scratch("no-renderer"), "tree");
    fs.mkdirSync(tree);
    const before = process.env.PATH;
    // A PATH that holds neither rsvg-convert nor inkscape: the build machine draws no size of the icon.
    process.env.PATH = scratch("no-renderer-path");
    try {
      stage(tree, { version: "0.1.0-1", epoch: 0, binary: BINARY, desktop: DESKTOP, arch: "amd64", copyright: "Format: x\n" });
    } finally {
      process.env.PATH = before;
    }
    assert.ok(fs.statSync(path.join(tree, "usr", "share", "icons", "hicolor", "scalable", "apps", "sepia.svg")).isFile(), "the scalable icon is staged");
    assert.equal(fs.existsSync(path.join(tree, "usr", "share", "icons", "hicolor", "16x16")), false, "no folder of a size is staged");
    assert.deepEqual(emptyFolders(tree), [], "the tree holds no folder it leaves empty");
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

  it("makes the scratch folder of the icons where it does not exist", { skip: aRenderer() === undefined ? "no renderer of the icon on this machine (rsvg-convert, inkscape)" : false }, () => {
    const program = aRenderer()!;
    const base = scratch("icon-root");
    const bytes = renderedIcon(program, path.join(DEBIAN, "sepia.svg"), 48, base);
    assert.ok(bytes.length > 8, `the icon is rendered (${bytes.length} bytes)`);
    assert.equal(bytes[0], 0x89, "what is rendered is a PNG");
  });
});

/** An MIT text, as a work ships it with its holder. */
const MIT = (holder: string) =>
  `Copyright (c) ${holder}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software, to deal in the Software without restriction.\n`;

/** A payload of the copyright's own: a tree with Node, ripgrep, fd and one npm package, its manifest, and the Node distribution its program comes from. */
function forgedPayload(name: string, { licence = "MIT" as string | null, rg = RUST_PROGRAMS[0].version } = {}) {
  const base = scratch(name);
  const tree = path.join(base, "tree");
  const nodeHome = path.join(base, "node");
  fs.mkdirSync(path.join(tree, "bin"), { recursive: true });
  fs.mkdirSync(path.join(tree, "pkg", "node_modules", "a"), { recursive: true });
  fs.mkdirSync(path.join(nodeHome, "bin"), { recursive: true });
  fs.writeFileSync(path.join(tree, "node"), "the program of node");
  fs.writeFileSync(path.join(nodeHome, "bin", "node"), "the program of node");
  fs.writeFileSync(path.join(nodeHome, "LICENSE"), MIT("Node.js contributors"));
  fs.writeFileSync(path.join(tree, "bin", "rg"), "rg");
  fs.writeFileSync(path.join(tree, "bin", "fd"), "fd");
  fs.writeFileSync(path.join(tree, "pkg", "node_modules", "a", "package.json"), JSON.stringify({ name: "a", version: "1.0.0", ...(licence === null ? {} : { license: licence }) }));
  fs.writeFileSync(path.join(tree, "pkg", "node_modules", "a", "LICENSE"), MIT("2020 The authors of a"));
  const manifest = JSON.parse(manifestOf(tree, { carries: { node: "24.0.0", rg, fd: RUST_PROGRAMS[1].version } }));
  return { tree, nodeHome, manifest };
}

describe("the copyright's reading of what the programs carry", () => {
  it("reads each program from the folder of its module: sepia/carrier, replaced by the repository's own folder, is no module to declare", () => {
    // What the build hands goParagraphs for the two programs: each by its path and the folder of the module that built it, where
    // the shipped replacement (../carrier, from desktop/) is read from. Without the folders the replacement cannot be placed.
    const given = {
      binary: BINARY,
      desktop: DESKTOP,
      tree: path.join(ROOT, ".scratch", "payload", "tree"),
      manifest: MANIFEST,
      nodeHome: path.join(ROOT, ".scratch", "payload", "node"),
      goRoot: "/usr/local/go",
      moduleCache: execFileSync("go", ["env", "GOMODCACHE"], { encoding: "utf8" }).trim(),
    };
    const copyright = copyrightFor(given);
    assert.match(copyright, /^Files: go\/\*\nCopyright: 2009 The Go Authors\.$/m, "the copyright declares the Go both programs link, its holder as Go's LICENSE writes it");
    assert.match(copyright, /^Files: github\.com\/godbus\/dbus\/v5@v[\d.]+\/\*\n/m, "and a module the desktop application links");
    assert.throws(() => goParagraphs({ programs: [BINARY, DESKTOP], goRoot: given.goRoot, moduleCache: given.moduleCache }), /sepia\/carrier is replaced by the folder \.\.\/carrier, which is not a folder of this repository/, "without the folders of the modules the shipped replacement is placed nowhere: the build stops, saying the module");
  });

  it("declares a package of the payload by its manifest's licence and the holder its licence file names", () => {
    const paragraphs = storeParagraphs(forgedPayload("store"));
    const declared = paragraphs.find((paragraph: string) => paragraph.startsWith("Files: pkg/node_modules/a/*\n"));
    assert.ok(declared, `the package is declared:\n${paragraphs.join("\n\n")}`);
    assert.match(declared, /^Copyright: 2020 The authors of a$/m, "its holder is the one of its licence file");
    assert.match(declared, /^License: MIT\n Copyright \(c\) 2020 The authors of a$/m, "its licence is stated with the text it ships");
  });

  it("refuses a licence file that is not the one the payload carries", () => {
    const payload = forgedPayload("store-changed");
    fs.writeFileSync(path.join(payload.tree, "pkg", "node_modules", "a", "LICENSE"), MIT("2020 Someone else"));
    assert.throws(() => storeParagraphs(payload), /is not the "pkg\/node_modules\/a\/LICENSE" the payload carries/);
  });

  it("refuses the licence of a Node whose program is not the payload's", () => {
    const payload = forgedPayload("store-node");
    fs.writeFileSync(path.join(payload.nodeHome, "bin", "node"), "another program");
    assert.throws(() => storeParagraphs(payload), /is not the "node" the payload carries/);
  });

  it("refuses a package that states no licence", () => {
    assert.throws(() => storeParagraphs(forgedPayload("store-nolicence", { licence: null })), /pkg\/node_modules\/a states no licence/);
  });

  it("refuses a ripgrep of another version than the one it states", () => {
    assert.throws(() => storeParagraphs(forgedPayload("store-rg", { rg: "0.0.1" })), /update RUST_PROGRAMS/);
  });

  it("reads the manifest of the payload the binary carries, and no other", () => {
    const id = payloadIdOf(BINARY);
    assert.equal(id, idOf(fs.readFileSync(MANIFEST)), "the binary carries the payload of carrier/payload (task standalone builds both)");
    assert.doesNotThrow(() => carriedManifest(MANIFEST, id));
    const other = path.join(scratch("manifest"), "MANIFEST.json");
    fs.writeFileSync(other, `${fs.readFileSync(MANIFEST, "utf8")} `);
    assert.throws(() => carriedManifest(other, id), /builds both from one tree/);
  });

  it("refuses a licence stated with no text where debian/copyright gives none", () => {
    const template = "Format: x\n\nFiles: *\nCopyright: me\nLicense: MIT\n\nLicense: MIT\n The text.\n";
    assert.match(copyrightOf(template, ["Files: a/*\nCopyright: them\nLicense: MIT"]), /^Files: a\/\*$/m, "a short name of debian/copyright is given");
    assert.throws(() => copyrightOf(template, ["Files: a/*\nCopyright: them\nLicense: GPL-9"]), /the licence GPL-9 is stated without its text/);
    assert.doesNotThrow(() => copyrightOf(template, ["Files: a/*\nCopyright: them\nLicense: GPL-9\n Its text."]), "a short name stated with its text needs no stand-alone paragraph");
  });

  it("names a licence text by the words every copy of it holds, and refuses one it does not read", () => {
    assert.equal(licenceOfText(MIT("2020 x"), "x"), "MIT");
    assert.equal(licenceOfText(fs.readFileSync("/usr/share/common-licenses/Apache-2.0", "utf8"), "x"), "Apache-2.0");
    assert.throws(() => licenceOfText("All rights reserved, and nothing granted.", "a work"), /the licence of a work is none this build reads/);
  });

  it("sums a folder of the module cache as Go does", () => {
    const cache = execFileSync("go", ["env", "GOMODCACHE"], { encoding: "utf8" }).trim();
    const linked = execFileSync("go", ["version", "-m", DESKTOP], { encoding: "utf8" }).split("\n").map((line) => line.split("\t")).find((words) => words[1] === "dep" && words[2] === "github.com/godbus/dbus/v5");
    assert.ok(linked, "the desktop application links godbus");
    assert.equal(moduleSum(path.join(cache, `github.com/godbus/dbus/v5@${linked[3]}`), `github.com/godbus/dbus/v5@${linked[3]}`), linked[4], "the sum is the one the program was linked with");
  });

  it("holds each Go module to the sum the program was linked with, and refuses one that ships no licence", () => {
    const base = scratch("go");
    const program = path.join(base, "program");
    fs.writeFileSync(program, "");
    const goRoot = path.join(base, "goroot");
    fs.mkdirSync(goRoot);
    fs.writeFileSync(path.join(goRoot, "LICENSE"), MIT("2009 The Go Authors"));
    const cache = path.join(base, "cache");
    const module = path.join(cache, "example.com", "m@v1.0.0");
    fs.mkdirSync(module, { recursive: true });
    fs.writeFileSync(path.join(module, "LICENSE"), MIT("2021 The authors of m"));
    fs.writeFileSync(path.join(module, "m.go"), "package m\n");
    // The same module in a cache of its own, without its licence file.
    const bare = path.join(base, "bare");
    fs.mkdirSync(path.join(bare, "example.com", "m@v1.0.0"), { recursive: true });
    fs.writeFileSync(path.join(bare, "example.com", "m@v1.0.0", "m.go"), "package m\n");
    const linkedWith = (sum: string, moduleCache = cache) => {
      const go = path.join(base, `go-${createHash("sha256").update(sum).digest("hex").slice(0, 8)}`);
      fs.writeFileSync(go, `#!/bin/sh\nprintf '%s: go1.26.0\\n\\tpath\\tx\\n\\tdep\\texample.com/m\\tv1.0.0\\t%s\\n' "$3" '${sum}'\n`, { mode: 0o755 });
      return goParagraphs({ programs: [program], goRoot, moduleCache, go });
    };
    const right = moduleSum(module, "example.com/m@v1.0.0");
    const paragraphs = linkedWith(right);
    assert.ok(paragraphs.some((paragraph: string) => paragraph.startsWith("Files: example.com/m@v1.0.0/*\nCopyright: 2021 The authors of m\nLicense: MIT\n")), `the module is declared:\n${paragraphs.join("\n\n")}`);
    assert.ok(paragraphs.some((paragraph: string) => paragraph.startsWith("Files: go/*\nCopyright: 2009 The Go Authors\nLicense: MIT\n")), "Go is declared by the licence of its distribution");
    assert.throws(() => linkedWith(`h1:${Buffer.alloc(32).toString("base64")}`), /is not example.com\/m@v1.0.0 as it was linked/);
    assert.throws(() => linkedWith(moduleSum(path.join(bare, "example.com", "m@v1.0.0"), "example.com/m@v1.0.0"), bare), /example.com\/m@v1.0.0 ships no licence file/);
  });

  it("reads no holder in a licence template left unfilled, nor in the end of a comment", () => {
    assert.deepEqual(copyrightLinesOf("ISC License\n\nCopyright (c) 4-digit year, Company or Person's Name\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted."), [], "the ISC template, as Debian ships it unfilled, names nobody");
    assert.deepEqual(copyrightLinesOf("/* Copyright (c) 2020 Someone */"), ["2020 Someone"], "the end of a comment is no holder's name");
    assert.deepEqual(copyrightLinesOf("/* Copyright (c) 2020 Someone */\n * Copyright (c) 2021 Another"), ["2020 Someone", "2021 Another"], "each holder as its line names it");
    assert.deepEqual(copyrightLinesOf(MIT("2020 The authors of a")), ["2020 The authors of a"], "a holder is read as before");
  });

  it("skips a Go module replaced by a folder of this repository alone, and refuses one replaced from elsewhere, sepia/carrier included", () => {
    // The shipped build: sepia/carrier is replaced by ../carrier, read from desktop/, a folder of this repository.
    const shipped = goBuildOf(DESKTOP, "go", { moduleDirectory: path.join(ROOT, "desktop") });
    assert.ok(shipped.modules.length > 0, "the desktop application links modules of the cache");
    assert.deepEqual(shipped.modules.filter((module) => "replaced" in module), [], "a module replaced by a folder of this repository is sepia's own: it is no module to declare");
    // Three programs built for the test, each linking a module replaced by a folder outside the repository: by an absolute
    // path, by a relative one, and sepia/carrier by an absolute one.
    const base = scratch("go-replaced");
    const moduleOf = (at: string, modulePath: string, text: string) => {
      fs.mkdirSync(path.join(base, at));
      fs.writeFileSync(path.join(base, at, "go.mod"), `module ${modulePath}\n\ngo 1.26\n`);
      fs.writeFileSync(path.join(base, at, "index.go"), text);
    };
    fs.mkdirSync(path.join(base, "gocache"));
    fs.mkdirSync(path.join(base, "tmp"));
    const goRoot = path.join(base, "goroot");
    fs.mkdirSync(goRoot);
    fs.writeFileSync(path.join(goRoot, "LICENSE"), MIT("2009 The Go Authors"));
    const spelled = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Go builds for the test with a cache of the test's own, nothing from the network.
    const build = (moduleDirectory: string, program: string) =>
      execFileSync("go", ["build", "-C", moduleDirectory, "-buildvcs=false", "-trimpath", "-o", program, "."], {
        env: { PATH: process.env.PATH, HOME: process.env.HOME, GOFLAGS: "-mod=mod", GOPROXY: "off", GOTOOLCHAIN: "local", CGO_ENABLED: "0", GOCACHE: path.join(base, "gocache"), GOTMPDIR: path.join(base, "tmp") },
      });
    for (const { name, modulePath, replacement } of [
      { name: "dep", modulePath: "example.org/dep", replacement: path.join(base, "dep") },
      { name: "rel", modulePath: "example.org/rel", replacement: "../rel" },
      { name: "carrier", modulePath: "sepia/carrier", replacement: path.join(base, "carrier") },
    ]) {
      moduleOf(name, modulePath, `package ${name}\n\nfunc Who() string { return "a copy of ${modulePath}" }\n`);
      moduleOf(`main-${name}`, "example.org/main", `package main\n\nimport "${modulePath}"\n\nfunc main() {\n\tif ${name}.Who() == "" {\n\t\tpanic("nobody")\n\t}\n}\n`);
      fs.writeFileSync(
        path.join(base, `main-${name}`, "go.mod"),
        ["module example.org/main", "", "go 1.26", "", `require ${modulePath} v0.0.0`, "", `replace ${modulePath} => ${replacement}`, ""].join("\n"),
      );
      const moduleDirectory = path.join(base, `main-${name}`);
      const program = path.join(base, `program-${name}`);
      build(moduleDirectory, program);
      // The module is one of the build, kept with the module it replaces and the folder as go.mod writes it.
      const expected = [{ path: replacement, version: "(devel)", sum: undefined, replaced: modulePath }];
      assert.deepEqual(goBuildOf(program, "go", { moduleDirectory }).modules, expected, `${modulePath}, replaced by a folder outside the repository, is a module of the build`);
      assert.deepEqual(goBuildOf(program, "go").modules, expected, "without the module's folder a relative folder cannot be placed: its module is not skipped either");
      assert.deepEqual(path.resolve(moduleDirectory, replacement), path.join(base, name), "a relative folder is read from the module's folder");
      assert.throws(() => goBuildOf(program, "go", { moduleDirectory: path.join(ROOT, "desktop") }), /desktop\/go\.mod is the module sepia\/desktop, where .* was built by example\.org\/main/, "the folder given for the module is held to the program");
      assert.throws(
        () => goParagraphs({ programs: [{ program, moduleDirectory }], goRoot, moduleCache: path.join(base, "cache") }),
        new RegExp(`${spelled(modulePath)} is replaced by the folder ${spelled(replacement)}, which is not a folder of this repository`),
        `${modulePath}, replaced by ${replacement}, stops the build, naming the module and its folder`,
      );
    }
    // The repository is the one the build runs in: the same folder is sepia's own when it is that repository, and one whose path only
    // begins with the repository's is not inside it.
    const depProgram = path.join(base, "program-dep");
    const depModule = path.join(base, "main-dep");
    fs.mkdirSync(path.join(base, "de"));
    assert.deepEqual(goBuildOf(depProgram, "go", { moduleDirectory: depModule, repository: path.join(base, "dep") }).modules, [], "a module replaced by the folder of the repository given is the repository's own");
    assert.deepEqual(goBuildOf(depProgram, "go", { moduleDirectory: depModule, repository: path.join(base, "de") }).modules.length, 1, "a folder whose path only begins with the repository's is not inside it");
    // A module built outside the repository may replace sepia/carrier by the repository's own folder: read from that module's
    // folder, the relative path leads into the repository, and the module is sepia's own.
    moduleOf("main-own", "example.org/main", "package main\n\nimport _ \"sepia/carrier/instance\"\n\nfunc main() {}\n");
    fs.writeFileSync(
      path.join(base, "main-own", "go.mod"),
      ["module example.org/main", "", "go 1.26", "", "require sepia/carrier v0.0.0", "", `replace sepia/carrier => ${path.relative(path.join(base, "main-own"), path.join(ROOT, "carrier"))}`, ""].join("\n"),
    );
    const own = path.join(base, "program-own");
    build(path.join(base, "main-own"), own);
    assert.deepEqual(goBuildOf(own, "go", { moduleDirectory: path.join(base, "main-own") }).modules, [], "sepia/carrier replaced by the repository's carrier folder is sepia's own from anywhere");
    assert.deepEqual(goBuildOf(own, "go").modules.length, 1, "without the module's folder the relative path is placed nowhere: the module is not passed over");
  });
});
