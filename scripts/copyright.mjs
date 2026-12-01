// The copyright file of the Debian package: debian/copyright, which states sepia's own files
// and the stand-alone licences, with a paragraph inserted for each work the two programs carry
// (Debian's machine-readable format 1.0). Nothing of it is written by hand but what no file of
// the build states:
//
//   - the store /usr/bin/sepia carries: each npm package under pkg/node_modules, by its manifest's
//     licence and the licence files it ships, and the official Node by the LICENSE of its
//     distribution; each file read is held to the manifest of the payload the binary carries
//     (MANIFEST.json, whose sha256 is the payload id `sepia self version` prints);
//   - ripgrep and fd, whose programs carry no licence file: stated in RUST_PROGRAMS for the
//     version the payload carries, and refused for another;
//   - the Go runtime and standard library both programs link, by the LICENSE and PATENTS of a Go
//     distribution, and each Go module `go version -m` names in a program, by the licence files
//     of the module cache, held to the module's sum. A module replaced by a folder of this
//     repository is sepia's own; one replaced by any other folder has no sum and no licence read:
//     it stops the build.
//
// A work whose licence cannot be named, or a licence named with no text, stops the build.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { idOf, piecesOf } from "./payload.mjs";

/** The repository that builds: its own folders are the only ones a Go module may be replaced by without a paragraph. */
const REPOSITORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The files of a work that hold its licence, its notices and its patent grant. */
const LICENCE_FILE = /^(?:licen[cs]e|copying|unlicense|notice|third[-_]party[-_]notices|patents)(?:[-._][^/]*)?$/i;

/** The folder of a package in the store: `pkg/node_modules/<name>` or `pkg/node_modules/@scope/name`, nested as npm places it. */
const PACKAGE_MANIFEST = /^pkg\/(?:node_modules\/(?:@[^/]+\/)?[^/]+\/)+package\.json$/;

/**
 * ripgrep and fd are Rust programs that ship no licence file beside the program: what their
 * authors state in their sources, for the version the payload carries. Another version is
 * refused until its licence and copyright are looked at again and written here.
 */
export const RUST_PROGRAMS = [
  {
    entry: "bin/rg",
    carried: "rg",
    version: "15.0.0",
    name: "ripgrep",
    source: "https://github.com/BurntSushi/ripgrep",
    copyright: "2015 Andrew Gallant",
    licence: "Unlicense or MIT",
  },
  {
    entry: "bin/fd",
    carried: "fd",
    version: "10.4.2",
    name: "fd",
    source: "https://github.com/sharkdp/fd",
    copyright: "2017-present The fd developers",
    licence: "MIT or Apache-2.0",
  },
];

/** Debian's spelling of an SPDX expression: `or` and `and` in lower case, no parentheses around the whole. */
export function debianLicence(expression) {
  let text = expression.trim();
  while (text.startsWith("(") && text.endsWith(")") && balanced(text.slice(1, -1))) text = text.slice(1, -1).trim();
  return text.replace(/\s+OR\s+/g, " or ").replace(/\s+AND\s+/g, " and ").replace(/\s+WITH\s+/g, " with ");
}

function balanced(text) {
  let depth = 0;
  for (const character of text) {
    if (character === "(") depth++;
    if (character === ")" && --depth < 0) return false;
  }
  return depth === 0;
}

/** The short names an expression of Debian's spelling is made of. */
export function namesOfLicence(expression) {
  return expression
    .replace(/[()]/g, " ")
    .split(/\s+(?:or|and)\s+/)
    .map((term) => term.split(/\s+with\s+/)[0].trim())
    .filter((name) => name !== "");
}

/** The licence a package's manifest states, in Debian's spelling, or a refusal naming the package. */
export function licenceOfManifest(manifest, where) {
  const stated = manifest.license ?? manifest.licence;
  if (typeof stated === "string" && stated.trim() !== "") return debianLicence(stated);
  if (stated !== null && typeof stated === "object" && typeof stated.type === "string") return debianLicence(stated.type);
  if (Array.isArray(manifest.licenses) && manifest.licenses.length > 0) {
    const types = manifest.licenses.map((licence) => (typeof licence === "string" ? licence : licence?.type));
    if (types.every((type) => typeof type === "string" && type.trim() !== "")) return types.map(debianLicence).join(" or ");
  }
  throw new Error(`${where} states no licence: the copyright of the package cannot name it`);
}

/** The lines of a licence text that state who holds the copyright, without the licences' own words about copyright. */
export function copyrightLinesOf(text) {
  const found = [];
  for (const raw of text.split(/\r?\n/)) {
    // The end of a comment is no more of the line than its opening.
    const line = raw.trim().replace(/\*\/\s*$/, "").replace(/^[#*/\s-]+/, "").replace(/^"+|"+$/g, "").trim();
    // A line that opens on the sign alone states a holder only with its year: Apache's « (c) You
    // must retain » is a clause.
    if (!/^copyright\b/i.test(line) && !/^(?:\(c\)|©)\s*\d{4}/i.test(line)) continue;
    if (/\[yyyy\]|\{yyyy\}|<year>|\[year\]|\{year\}|4-digit year|<copyright|\[name of|\[fullname\]/i.test(line)) continue;
    if (/^copyright\s+(?:notice|holder|owner|license|licence|and\b|statement|law|protection|act|to\b|of\b|in\b|is\b|on\b|or\b|\(c\)\s*$)/i.test(line)) continue;
    const holder = line.replace(/^copyright\b\s*:?\s*/i, "").replace(/^(?:\(c\)|©)\s*/i, "").trim();
    if (holder === "" || !/[\p{L}\p{N}]/u.test(holder)) continue;
    if (!found.includes(holder)) found.push(holder);
  }
  return found;
}

/** The holder a package's manifest names, when its licence files name none. */
function authorOf(manifest) {
  const author = manifest.author;
  if (typeof author === "string" && author.trim() !== "") return author.trim();
  if (author !== null && typeof author === "object" && typeof author.name === "string" && author.name.trim() !== "") {
    return author.email ? `${author.name.trim()} <${author.email}>` : author.name.trim();
  }
  return undefined;
}

/** A text as the body of a field: each line behind one space, a blank line written ` .`. */
function body(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "        ")
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) => (line.trim() === "" ? " ." : ` ${line.trimEnd()}`))
    .join("\n");
}

/** One Files paragraph: its patterns, its holders, its licence and, when the work ships one, the text of its licence files. */
function paragraph({ files, copyright, licence, texts, comment }) {
  const lines = [`Files: ${files}`, `Copyright: ${copyright[0]}`, ...copyright.slice(1).map((holder) => ` ${holder}`)];
  lines.push(texts.length === 0 ? `License: ${licence}` : `License: ${licence}\n${body(texts.join("\n\n"))}`);
  if (comment !== undefined) lines.push(`Comment: ${comment}`);
  return lines.join("\n");
}

/** The id of the payload a standalone binary carries, as it says it (`sepia self version`). */
export function payloadIdOf(binary) {
  const said = execFileSync(binary, ["self", "version"], { env: { PATH: "/usr/bin:/bin" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const id = /^payload ([0-9a-f]{64}) \(\d+ entries\)$/m.exec(said)?.[1];
  if (id === undefined) throw new Error(`${binary} names no payload it carries: ${JSON.stringify(said.slice(0, 200))}`);
  return id;
}

/** The manifest of the payload a binary carries, read from its file once and held to the binary's id. */
export function carriedManifest(manifestFile, payloadId) {
  const bytes = fs.readFileSync(manifestFile);
  const id = idOf(bytes);
  if (id !== payloadId) {
    throw new Error(`the binary carries the payload ${payloadId}, where ${manifestFile} is ${id}: \`task standalone\` builds both from one tree`);
  }
  return JSON.parse(bytes.toString("utf8"));
}

/** The bytes of a file, held to the entry of the payload manifest named `name`: its size and the sha256 of each of its pieces. */
function heldToEntry(file, manifest, entries, name) {
  const entry = entries.get(name);
  if (entry === undefined || entry.kind !== "file") throw new Error(`the payload carries no file ${JSON.stringify(name)}`);
  const bytes = fs.readFileSync(file);
  const pieces = piecesOf(bytes, manifest.pieceSize);
  if (bytes.length !== entry.size || pieces.length !== entry.pieces.length || pieces.some((piece, at) => piece !== entry.pieces[at])) {
    throw new Error(`${file} is not the ${JSON.stringify(name)} the payload carries: \`task standalone\` builds the tree and the binary together`);
  }
  return bytes;
}

/** The bytes of a file of the payload tree, held to the entry the manifest gives it. */
function carriedFile(tree, manifest, entries, name) {
  return heldToEntry(path.join(tree, name), manifest, entries, name);
}

/** The licence files directly in a folder of the payload, sorted by name. */
function licenceFilesIn(entries, folder) {
  const found = [];
  for (const name of entries.keys()) {
    if (!name.startsWith(`${folder}/`)) continue;
    const rest = name.slice(folder.length + 1);
    if (!rest.includes("/") && LICENCE_FILE.test(rest) && entries.get(name).kind === "file") found.push(name);
  }
  return found.sort();
}

/**
 * The paragraphs of what the store carries: the official Node, ripgrep and fd, and every npm
 * package. Node's LICENSE is the one of the distribution whose program the payload carries
 * (`<nodeHome>/bin/node`, held to the payload's `node`).
 */
export function storeParagraphs({ manifest, tree, nodeHome }) {
  const entries = new Map(manifest.entries.map((entry) => [entry.path, entry]));
  const paragraphs = [];

  heldToEntry(path.join(nodeHome, "bin", "node"), manifest, entries, "node");
  const nodeText = fs.readFileSync(path.join(nodeHome, "LICENSE"), "utf8");
  paragraphs.push(
    paragraph({
      files: "node",
      copyright: copyrightLinesOf(nodeText),
      licence: "Node.js",
      texts: [nodeText],
      comment: `the official Node ${manifest.carries?.node ?? "(no version said)"}, with the libraries its LICENSE names`,
    }),
  );

  for (const program of RUST_PROGRAMS) {
    if (!entries.has(program.entry)) throw new Error(`the payload carries no ${program.entry}`);
    const carried = manifest.carries?.[program.carried];
    if (carried !== program.version) {
      throw new Error(`the payload carries ${program.name} ${carried}, where the copyright states ${program.version}: look at its licence and copyright, then update RUST_PROGRAMS of scripts/copyright.mjs`);
    }
    paragraphs.push(
      paragraph({
        files: program.entry,
        copyright: [program.copyright],
        licence: program.licence,
        texts: [],
        comment: `${program.name} ${program.version} (${program.source}), a Rust program that links crates under the licences their authors give them`,
      }),
    );
  }

  // By folder: a package npm nested in another comes after it, as the last paragraph whose
  // pattern matches a file is the one that states it.
  const folders = [...entries.keys()].filter((name) => PACKAGE_MANIFEST.test(name)).map((name) => name.slice(0, -"/package.json".length)).sort();
  for (const folder of folders) {
    const manifestName = `${folder}/package.json`;
    const stated = JSON.parse(carriedFile(tree, manifest, entries, manifestName).toString("utf8"));
    const licence = licenceOfManifest(stated, folder);
    const texts = [];
    const holders = [];
    for (const name of licenceFilesIn(entries, folder)) {
      const text = carriedFile(tree, manifest, entries, name).toString("utf8");
      for (const holder of copyrightLinesOf(text)) if (!holders.includes(holder)) holders.push(holder);
      texts.push(isApacheTwo(text) ? apacheReference(text) : text);
    }
    if (holders.length === 0) holders.push(authorOf(stated) ?? `the authors of ${stated.name ?? path.basename(folder)}`);
    paragraphs.push(
      paragraph({
        files: `${folder}/*`,
        copyright: holders,
        licence,
        texts,
        comment: `${stated.name ?? folder} ${stated.version ?? ""}`.trim(),
      }),
    );
  }
  return paragraphs;
}

/** The terms of the Apache License 2.0 as Debian ships them: a licence file that holds them all is referred to, not copied. */
const APACHE_TERMS_END = "END OF TERMS AND CONDITIONS";
const APACHE_REFERENCE = "On Debian systems, the full text of the Apache License 2.0 can be found in\n/usr/share/common-licenses/Apache-2.0.";

function words(text) {
  return text.replace(/\s+/g, " ").trim();
}

let apacheTerms;
function isApacheTwo(text) {
  if (apacheTerms === undefined) {
    const shipped = fs.readFileSync("/usr/share/common-licenses/Apache-2.0", "utf8");
    apacheTerms = words(shipped.slice(shipped.indexOf("TERMS AND CONDITIONS"), shipped.indexOf(APACHE_TERMS_END)));
  }
  return words(text).includes(apacheTerms);
}

/** A licence file of the Apache License 2.0: the reference to Debian's copy, and what the file adds after the terms. */
function apacheReference(text) {
  const after = text.slice(text.indexOf(APACHE_TERMS_END) + APACHE_TERMS_END.length);
  const appendix = /APPENDIX: How to apply the Apache License/i.test(after) ? "" : after.trim();
  return appendix === "" ? APACHE_REFERENCE : `${APACHE_REFERENCE}\n\n${appendix}`;
}

/** Go's escaping of a module path or version in the module cache: an upper-case letter is `!` and its lower case. */
function escapedForCache(text) {
  return text.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`);
}

/** The `h1:` sum of a folder of the module cache, as Go's dirhash makes it: the sha256 of the sorted lines `<sha256>  <module@version>/<file>`. */
export function moduleSum(folder, prefix) {
  const files = [];
  const walk = (under) => {
    for (const entry of fs.readdirSync(path.join(folder, under), { withFileTypes: true })) {
      const relative = under === "" ? entry.name : `${under}/${entry.name}`;
      if (entry.isDirectory()) walk(relative);
      else files.push(relative);
    }
  };
  walk("");
  files.sort((a, b) => (Buffer.compare(Buffer.from(a), Buffer.from(b))));
  const summary = createHash("sha256");
  for (const file of files) {
    summary.update(`${createHash("sha256").update(fs.readFileSync(path.join(folder, file))).digest("hex")}  ${prefix}/${file}\n`);
  }
  return `h1:${summary.digest("base64")}`;
}

/** The licence a licence text is, by the words every copy of it holds; a text none of these names is refused. */
export function licenceOfText(text, where) {
  const said = words(text);
  if (isApacheTwo(text)) return "Apache-2.0";
  if (said.includes("Permission is hereby granted, free of charge, to any person obtaining a copy")) return "MIT";
  if (said.includes("Redistribution and use in source and binary forms, with or without modification, are permitted")) {
    if (/Neither the name of .{1,200}? nor the names of (?:its|their)? ?contributors may be used to endorse/i.test(said)) return "BSD-3-Clause";
    return "BSD-2-Clause";
  }
  if (said.includes("Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted")) return "ISC";
  throw new Error(`the licence of ${where} is none this build reads: name it in scripts/copyright.mjs`);
}

/**
 * The Go a program was built with, and the modules it links, as `go version -m` says them. A
 * module replaced by another is the one linked, kept with the module it replaces (`replaced`). A
 * module replaced by a folder of this repository alone is left out: it is sepia's own, declared by
 * debian/copyright itself. The folder is read as go.mod writes it, a relative one from the folder
 * of the module that built the program (`moduleDirectory`, whose go.mod is held to the module the
 * program says built it). Every other replacement is a module as the others are; one replaced by
 * a folder has no sum, and goParagraphs refuses it.
 */
export function goBuildOf(program, go = "go", { moduleDirectory, repository = REPOSITORY } = {}) {
  const said = execFileSync(go, ["version", "-m", program], { encoding: "utf8" });
  const version = new RegExp(`^${escapeForPattern(program)}: (go\\S+)$`, "m").exec(said)?.[1];
  if (version === undefined) throw new Error(`go version -m names no Go for ${program}: ${JSON.stringify(said.slice(0, 200))}`);
  const builtBy = /^\tmod\t(\S+)/m.exec(said)?.[1];
  if (moduleDirectory !== undefined) heldToTheProgram(program, builtBy, moduleDirectory);
  const modules = [];
  const lines = said.split("\n");
  for (let at = 0; at < lines.length; at++) {
    const dep = lines[at].split("\t");
    if (dep[0] !== "" || dep[1] !== "dep") continue;
    const replaced = (lines[at + 1] ?? "").split("\t");
    if (replaced[0] === "" && replaced[1] === "=>") {
      if (replacedFromTheRepository(replaced[2], { moduleDirectory, repository })) continue;
      modules.push({ path: replaced[2], version: replaced[3], sum: replaced[4] || undefined, replaced: dep[2] });
    } else {
      modules.push({ path: dep[2], version: dep[3], sum: dep[4] || undefined });
    }
  }
  return { version, modules };
}

/**
 * The folder of the module that built a program, held to the program: its go.mod names the module
 * the program says built it (`mod` of `go version -m`). A folder of another module would place a
 * relative replacement elsewhere than where go.mod wrote it from.
 */
function heldToTheProgram(program, builtBy, moduleDirectory) {
  const goMod = path.join(moduleDirectory, "go.mod");
  const stated = /^module (\S+)$/m.exec(fs.readFileSync(goMod, "utf8"))?.[1];
  if (stated === undefined || stated !== builtBy) {
    throw new Error(`${goMod} is the module ${stated ?? "none"}, where ${path.basename(program)} was built by ${builtBy ?? "no module"}: it cannot be the folder of the module that built it`);
  }
}

/**
 * Whether the folder a module is replaced by is this repository's own: an absolute path as it
 * stands, a relative one from the folder of the module that built the program. Each is followed to
 * where it leads, and a folder that is not there is not the repository's. A relative folder is
 * placed nowhere when the module's folder is not known: its module is not passed over.
 */
function replacedFromTheRepository(folder, { moduleDirectory, repository }) {
  if (!path.isAbsolute(folder)) {
    if (moduleDirectory === undefined) return false;
    folder = path.resolve(moduleDirectory, folder);
  }
  const leads = (file) => {
    try {
      return fs.realpathSync.native(file);
    } catch {
      return undefined;
    }
  };
  const root = leads(repository);
  const place = leads(folder);
  return root !== undefined && place !== undefined && (place === root || place.startsWith(`${root}${path.sep}`));
}

function escapeForPattern(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The paragraphs of what the Go programs link: Go itself, and each module of the cache, held to
 * its sum. A program is given by its path, or by its path and the folder of the module that built
 * it (`moduleDirectory`), without which a module replaced by a relative folder is never taken for
 * sepia's own.
 */
export function goParagraphs({ programs, goRoot, moduleCache, go = "go", repository = REPOSITORY }) {
  const builds = programs.map((given) => {
    const { program, moduleDirectory } = typeof given === "string" ? { program: given, moduleDirectory: undefined } : given;
    return { program, ...goBuildOf(program, go, { moduleDirectory, repository }) };
  });
  const goTexts = ["LICENSE", "PATENTS"].filter((name) => fs.existsSync(path.join(goRoot, name))).map((name) => fs.readFileSync(path.join(goRoot, name), "utf8"));
  if (goTexts.length === 0) throw new Error(`${goRoot} holds no LICENSE of Go: the Go distribution of \`task desktop\` (/usr/local/go) gives it`);
  const paragraphs = [
    paragraph({
      files: "go/*",
      copyright: copyrightLinesOf(goTexts.join("\n")),
      licence: licenceOfText(goTexts[0], "Go"),
      texts: goTexts,
      comment: `the runtime and standard library of Go, linked into ${builds.map((build) => `${path.basename(build.program)} (${build.version})`).join(" and ")}`,
    }),
  ];
  const seen = new Map();
  for (const build of builds) {
    for (const module of build.modules) {
      const key = `${module.path}@${module.version}`;
      if (seen.has(key)) {
        seen.get(key).programs.push(path.basename(build.program));
        continue;
      }
      seen.set(key, { ...module, programs: [path.basename(build.program)] });
    }
  }
  for (const [key, module] of [...seen].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (module.sum === undefined) {
      const replacement = module.replaced === undefined ? "" : ` (${module.replaced} is replaced by the folder ${module.path}, which is not a folder of this repository: build without that replacement)`;
      throw new Error(`go version -m gives ${key} no sum: its files cannot be held to what was linked${replacement}`);
    }
    const folder = path.join(moduleCache, `${escapedForCache(module.path)}@${escapedForCache(module.version)}`);
    const sum = moduleSum(folder, key);
    if (sum !== module.sum) throw new Error(`${folder} is not ${key} as it was linked: its sum is ${sum}, where the program says ${module.sum}`);
    const names = fs.readdirSync(folder).filter((name) => LICENCE_FILE.test(name) && fs.statSync(path.join(folder, name)).isFile()).sort();
    if (names.length === 0) throw new Error(`${key} ships no licence file: the copyright cannot name its licence`);
    const texts = names.map((name) => fs.readFileSync(path.join(folder, name), "utf8"));
    const licenceText = texts[names.findIndex((name) => !/^(?:patents|notice)/i.test(name))] ?? texts[0];
    const licence = licenceOfText(licenceText, key);
    const holders = copyrightLinesOf(texts.join("\n"));
    paragraphs.push(
      paragraph({
        files: `${key}/*`,
        copyright: holders.length > 0 ? holders : [`the authors of ${module.path}`],
        licence,
        texts: texts.map((text) => (isApacheTwo(text) ? apacheReference(text) : text)),
        comment: `a Go module linked into ${module.programs.join(" and ")}`,
      }),
    );
  }
  return paragraphs;
}

/**
 * The copyright file of the package: debian/copyright with the generated Files paragraphs put
 * after its own, before its stand-alone License paragraphs, and every short name a paragraph
 * states without a text held to a stand-alone paragraph that gives it.
 */
export function copyrightOf(template, generated) {
  const paragraphs = template.replace(/\n+$/, "").split(/\n\n+/);
  const firstLicence = paragraphs.findIndex((text) => text.startsWith("License:"));
  if (firstLicence < 0) throw new Error("debian/copyright holds no stand-alone License paragraph");
  const whole = [...paragraphs.slice(0, firstLicence), ...generated, ...paragraphs.slice(firstLicence)];
  const given = new Set(paragraphs.slice(firstLicence).map((text) => /^License: (.+)$/m.exec(text)[1].trim()));
  for (const text of whole.slice(1, firstLicence + generated.length)) {
    const licence = /^License: (.+)$/m.exec(text);
    if (licence === null) throw new Error(`a Files paragraph states no licence:\n${text.slice(0, 200)}`);
    const hasText = /^License: .+\n /m.test(text);
    if (hasText) continue;
    for (const name of namesOfLicence(licence[1])) {
      if (!given.has(name)) throw new Error(`the licence ${name} is stated without its text, and debian/copyright gives none:\n${text.slice(0, 200)}`);
    }
  }
  return `${whole.join("\n\n")}\n`;
}
