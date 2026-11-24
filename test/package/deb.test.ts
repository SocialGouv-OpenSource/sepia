// What the Debian package holds, and that it is built the same twice: the tree it stages,
// the fields it states, the shortcut it installs and the binary it carries are held to what
// debian/ and the standalone binary say. The package is built twice into the temporary
// folder of the run, and nothing outside it is written: the real install is the user's step.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { renderedIcon, stage, versionOfPackage } from "../../scripts/deb.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BINARY = path.join(ROOT, ".scratch", "standalone", "sepia");
const DEBIAN = path.join(ROOT, "debian");
const BUILD = path.join(ROOT, "scripts", "deb.mjs");
const SIZES = ["16x16", "32x32", "48x48"];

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
    for (const under of ["usr/bin/sepia", "usr/share/applications/sepia.desktop", "usr/share/icons/hicolor/scalable/apps/sepia.svg", "usr/share/doc/sepia/copyright"]) {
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
    const installed = Number(field("Installed-Size"));
    assert.ok(installed > 0, `Installed-Size is said (${installed})`);
    const control = execFileSync("dpkg-deb", ["--info", deb], { encoding: "utf8" });
    for (const placeholder of ["@VERSION@", "@ARCH@", "@INSTALLED_SIZE@"]) {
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

  it("installs a shortcut the desktop accepts, with the action « Quitter sepia »", () => {
    execFileSync("desktop-file-validate", [path.join(unpacked, "usr", "share", "applications", "sepia.desktop")]);
    const desktop = fs.readFileSync(path.join(DEBIAN, "sepia.desktop"), "utf8");
    assert.match(desktop, /^Exec=\/usr\/bin\/sepia self launch$/m, "the shortcut launches");
    assert.match(desktop, /^Actions=quit;$/m, "the shortcut carries an action");
    assert.match(desktop, /^\[Desktop Action quit\]$/m, "the action is a group");
    assert.match(desktop, /^Name=Quitter sepia$/m, "the action is named in French");
    assert.match(desktop, /^Exec=\/usr\/bin\/sepia self quit$/m, "the action ends the servers");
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
});

describe("the Debian package built twice", () => {
  it("gives one file", { timeout: 600_000 }, () => {
    const first = build("first");
    // The second build runs behind a shell that hides what the first could read: the tree is
    // staged at its modes whatever the umask, and two builds of one tree give one .deb.
    const second = build("second", 0o077);
    assert.equal(path.basename(first), path.basename(second), "the two builds name the package the same");
    assert.equal(digestOf(first), digestOf(second), "two builds of one tree give one .deb");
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
      stage(tree, { version: "0.1.0-1", epoch: 0, binary: BINARY, arch: "amd64" });
    } finally {
      process.umask(before);
    }
    const modeOf = (under: string) => fs.statSync(path.join(tree, under)).mode & 0o777;
    assert.equal(modeOf("."), 0o755, "the root of the tree is a folder everyone goes through");
    assert.equal(modeOf("usr/bin/sepia"), 0o755, "the binary may be run");
    assert.equal(modeOf("usr/share/applications/sepia.desktop"), 0o644, "the shortcut is read by everyone");
    assert.equal(modeOf("usr/share/doc/sepia/copyright"), 0o644, "the copyright is read by everyone");
    assert.equal(modeOf("DEBIAN"), 0o755, "the control folder is one dpkg-deb takes");
    assert.equal(modeOf("DEBIAN/control"), 0o644, "the control file is read by everyone");
    assert.equal(modeOf("usr/share/icons/hicolor/scalable/apps"), 0o755, "the folders of the icon are gone through by everyone");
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
