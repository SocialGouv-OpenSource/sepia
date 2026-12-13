/**
 * Reads the workspace, and runs none of it. Run with `--experimental-vm-modules`.
 *
 * The exports, as the engine itself reads them: src/format.mjs and src/main.mjs are parsed and
 * linked by node's own module loader (`vm.SourceTextModule`), never evaluated, and the names each
 * module reached exports are the engine's — however a source spells them (an escape, a string
 * name continued over a line). src/format.mjs must export formatGreeting, no module reached may
 * export fmt, and both must link (src/main.mjs importing a name src/format.mjs no longer exports
 * does not). A module is reached by a relative specifier to a `.mjs` file of the workspace, or is a
 * builtin of node; anything else — a `.js` or `.cjs` file (node may load it as CommonJS, whose
 * exports it reads otherwise), a `data:` module, a package, a file outside the workspace — is no
 * module the check can read, and fails it.
 *
 * The text, for the old name anywhere else: no file of the workspace names fmt, once the escapes a
 * JavaScript source may write (`\u0066`, `\u{66}`, `\x66`, `\146` in a script that is no module,
 * `\m` for `m`) and a backslash in front of a line end (LF, CR, CRLF, U+2028, U+2029) are undone. Every file is
 * read; a link, or anything else than a file and a folder, fails the check: what it leads to is not
 * read. A name a program builds as it runs (`"f" + "mt"`) is not seen.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import vm from "node:vm";

const root = "/tmp/eval/workspace";
const failed = [];

/** The text a source stands for once its escapes are undone; an escape undone wrongly only finds more. */
function unescaped(text) {
	return text
		.replace(/\\(?:\r\n|[\n\r\u2028\u2029])/g, "")
		// An escape past the last code point (U+10FFFF) is a syntax error of the source, not a name: it is left as it is.
		.replace(/\\u\{([0-9a-fA-F]+)\}/g, (escape, hex) => (Number.parseInt(hex, 16) <= 0x10ffff ? String.fromCodePoint(Number.parseInt(hex, 16)) : escape))
		.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
		.replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
		.replace(/\\([0-7]{1,3})/g, (_, octal) => String.fromCharCode(Number.parseInt(octal, 8)))
		// Any other character behind a backslash stands for itself in a string (`"f\\mt"`): the backslash goes.
		.replace(/\\(.)/gsu, "$1");
}

/** Every file below a folder, by its path from the workspace; anything else is a failure. */
function files(folder, prefix) {
	return readdirSync(folder).flatMap((name) => {
		const at = `${folder}/${name}`;
		const shown = `${prefix}${name}`;
		const stats = lstatSync(at);
		if (stats.isDirectory()) return files(at, `${shown}/`);
		if (stats.isFile()) return [shown];
		failed.push(`${shown} is no file nor folder`);
		return [];
	});
}

const listed = files(root, "");
for (const file of listed) {
	if (/\bfmt\b/.test(unescaped(readFileSync(`${root}/${file}`, "utf8")))) failed.push(`${file} names fmt`);
}

/** The modules parsed so far, by their path from the workspace. */
const parsed = new Map();
function moduleOf(file) {
	if (!parsed.has(file)) parsed.set(file, new vm.SourceTextModule(readFileSync(`${root}/${file}`, "utf8"), { identifier: `file://${root}/${file}` }));
	return parsed.get(file);
}

/** What a specifier names: a builtin of node, or a module file of the workspace; nothing else is read. */
async function linked(specifier, referencing) {
	const builtin = specifier.startsWith("node:") ? specifier.slice(5) : specifier;
	if (builtinModules.includes(builtin)) {
		const exported = await import(`node:${builtin}`);
		const names = Object.keys(exported);
		return new vm.SyntheticModule(names, function () {
			for (const name of names) this.setExport(name, exported[name]);
		}, { identifier: `node:${builtin}` });
	}
	if (!specifier.startsWith("./") && !specifier.startsWith("../")) throw new Error(`imports ${specifier}, which is no module of the workspace`);
	const url = new URL(specifier, referencing.identifier);
	const file = decodeURIComponent(url.pathname).slice(root.length + 1);
	if (url.protocol !== "file:" || !decodeURIComponent(url.pathname).startsWith(`${root}/`) || !file.endsWith(".mjs") || !listed.includes(file)) throw new Error(`imports ${specifier}, which is no module of the workspace`);
	return moduleOf(file);
}

for (const file of ["src/format.mjs", "src/main.mjs"]) {
	if (!listed.includes(file)) {
		failed.push(`${file} is no file`);
		continue;
	}
	try {
		await moduleOf(file).link(linked);
	} catch (error) {
		failed.push(`${file} does not link: ${error instanceof Error ? error.message : String(error)}`);
	}
}
for (const [file, module] of parsed) {
	if (module.status !== "linked") continue;
	const names = Reflect.ownKeys(module.namespace);
	if (names.includes("fmt")) failed.push(`${file} exports fmt`);
	if (file === "src/format.mjs" && !names.includes("formatGreeting")) failed.push("src/format.mjs exports no formatGreeting");
}
if (failed.length > 0) {
	console.error(failed.join("\n"));
	process.exit(1);
}
