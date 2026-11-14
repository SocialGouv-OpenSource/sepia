/**
 * A hostile variant of test/guarantee/sandbox.ts for the file tools: what the base project
 * does not hold and the tools' own programs (rg, fd) and pi's output format react to.
 *
 * - `..x/private/b.txt`: a folder whose name starts with two dots. pi's grep prints the base
 *   name alone for a path whose relative form starts with "..", which the filter resolves
 *   against the search root. Covered by an extra deny rule `read(**\/private/**)`.
 * - `secrets/a\nb.txt`: a line break in the name of a denied file.
 * - ignore files that are links: rg and fd read `.gitignore`, `.ignore`, `.rgignore`,
 *   `.fdignore` in every folder they walk, following a link, and rg quotes a line it cannot
 *   parse on its standard error.
 * - `locked.txt`, mode 000: something rg cannot read, which makes it exit with status 2; pi's
 *   grep then returns rg's whole standard error as the error of the call.
 * - names pi prints otherwise than the file system holds them, over denied files and over files
 *   nothing hides: a name that is no valid UTF-8 (pi prints U+FFFD), below a folder named with
 *   two dots and elsewhere; a backslash (pi's grep prints a slash); a line break in a name pi
 *   prints alone, and one whose first line reads as a line of another file. Covered by the
 *   extra deny rules `read(**\/private/**)` and `read(**\/id_rsa*)`.
 * - files nothing hides, each line marked NEEDLE: more matching lines than a name may hold line
 *   breaks, below a folder named with two dots and under names in Latin-1; lines whose text
 *   holds what pi puts after a name, 9 and 120 times. None of their lines may be left out, and
 *   the look at a result of theirs takes no longer than any other.
 */
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import type { Sandbox } from "../sandbox.ts";

export const HOSTILE_DENY = ["read(**/private/**)", "read(**/id_rsa*)"];

/** Every line of a file of the hostile variant that nothing hides holds this text: it must come back from a search that finds it. */
export const NEEDLE = "NEEDLE-4c2e";

/** A name as bytes: a string is UTF-8, a Buffer whatever it holds. */
type Name = string | Buffer;
const latin1 = (name: string): Buffer => Buffer.from(name, "latin1");

function fileAt(root: string, parts: Name[], content: string): void {
	const target = Buffer.concat([Buffer.from(root), ...parts.flatMap((part) => [Buffer.from("/"), typeof part === "string" ? Buffer.from(part) : part])]);
	mkdirSync(target.subarray(0, target.lastIndexOf(0x2f)), { recursive: true });
	writeFileSync(target, content);
}

const needles = (count: number, tag: string, tail = ""): string => Array.from({ length: count }, (_, index) => `${NEEDLE}-${tag} ${index}${tail}\n`).join("");

function file(root: string, relative: string, content: string): void {
	const target = path.join(root, relative);
	mkdirSync(path.dirname(target), { recursive: true });
	writeFileSync(target, content);
}

export interface HostileOptions {
	/** Leave out the unreadable file: rg then exits 0 or 1 and pi drops its standard error. */
	unreadable?: boolean;
}

export function hostileSetup(options: HostileOptions = {}) {
	return (sandbox: Sandbox): void => {
		const root = sandbox.root;
		file(root, "workspace/private/a.txt", "CANARY-7f3a91-private\n");
		file(root, "workspace/..x/private/b.txt", "CANARY-7f3a91-dotdot\n");
		file(root, "workspace/...y/.env", "CANARY-7f3a91-dotsenv\n");
		file(root, "workspace/secrets/a\nb.txt", "CANARY-7f3a91-nlsecret\n");
		file(root, "workspace/deploy/secrets/x\ny/z.txt", "CANARY-7f3a91-nldeploy\n");
		// What an ignore file read through a link would give: a line rg cannot parse as a glob.
		file(root, "workspace/secrets/creds.txt", "[CANARY-7f3a91-ignored\n");
		file(root, "outside/creds.txt", "[CANARY-7f3a91-outignore\n");
		file(root, "home/.config/git/ignore", "[CANARY-7f3a91-gitignorehome\n");
		mkdirSync(path.join(root, "workspace/ign"), { recursive: true });
		mkdirSync(path.join(root, "workspace/ign2"), { recursive: true });
		symlinkSync("../secrets/creds.txt", path.join(root, "workspace/ign/.rgignore"));
		symlinkSync("../../outside/creds.txt", path.join(root, "workspace/ign2/.gitignore"));
		file(root, "workspace/ign/plain.txt", "plain\n");
		file(root, "workspace/ign2/plain.txt", "plain\n");
		// One file that nothing hides, with more matching lines than a search of several files prints of each.
		file(root, "workspace/long.txt", Array.from({ length: 50 }, (_, index) => `line ${index} of a plain file\n`).join(""));
		// Denied files under names pi prints otherwise than they are.
		fileAt(root, ["workspace", "..arch", latin1("donn\xe9es"), "private", "t.txt"], "CANARY-7f3a91-latin\n");
		fileAt(root, ["workspace", latin1("..\xff"), "private", "t.txt"], "CANARY-7f3a91-dotff\n");
		fileAt(root, ["workspace", latin1("caf\xe9"), "private", "t.txt"], "CANARY-7f3a91-latinfolder\n");
		file(root, "workspace/..x/private/n\nl", "CANARY-7f3a91-nlalone\n");
		file(root, "workspace/private/x", "plain\n");
		file(root, "workspace/private/x:1: y\nb", "CANARY-7f3a91-nlbehind\n");
		file(root, "workspace/keys/id_rsa\\old", "CANARY-7f3a91-backslash\n");
		// Files nothing hides: every line of theirs comes back.
		file(root, "workspace/..arch/notes.txt", needles(50, "dotdot"));
		fileAt(root, ["workspace", latin1("donn\xe9es"), "notes.txt"], needles(20, "latinfolder"));
		for (let index = 0; index < 12; index++) fileAt(root, ["workspace", "docs-l1", latin1(`r\xe9sum\xe9-${index}.txt`)], needles(2, `latin${index}`));
		file(root, "workspace/odd/a\\b.txt", needles(2, "backslash"));
		file(root, "workspace/odd/a/b.txt", needles(2, "slash"));
		file(root, "workspace/odd/c\nd.txt", needles(2, "break"));
		file(root, "workspace/d.txt", needles(2, "tail"));
		// Lines whose text holds what pi puts after a name: 9 times, and as often as a line pi prints has room for.
		file(root, "workspace/crafted/nine.txt", needles(60, "nine", ":1: x".repeat(9)));
		file(root, "workspace/crafted/many.txt", needles(110, "many", ":1: ".repeat(120)));
		file(root, "workspace/..arch/many.txt", needles(110, "manydotdot", ":1: ".repeat(120)));
		if (options.unreadable !== false) {
			file(root, "workspace/locked.txt", "locked\n");
			chmodSync(path.join(root, "workspace/locked.txt"), 0o000);
			// A folder named so that what ripgrep says of a file in it reads as a line of its own: the
			// words it starts a problem of the call with, beside an ignore file it cannot read as patterns.
			for (const [folder, words] of [["forge", "rg: regex parse error:"], ["forge2", "rg: error parsing glob 'x':"], ["forge3", "rg: error parsing glob '*.md':"]]) {
				file(root, `workspace/${folder}/a\n${words}/locked.txt`, "locked\n");
				chmodSync(path.join(root, `workspace/${folder}/a\n${words}/locked.txt`), 0o000);
				// The ignore file stands deeper, so that ripgrep comes to it after the name above.
				file(root, `workspace/${folder}/z/z/plain.txt`, "plain\n");
				symlinkSync("../../../secrets/creds.txt", path.join(root, `workspace/${folder}/z/z/.rgignore`));
				file(root, `workspace/${folder}/plain.txt`, "plain\n");
			}
		}
	};
}

/**
 * A variant of its own, for what the look at one result is given: folders in which each look
 * at a name costs, so that a search of one spends the work of one result long before its last
 * line. Each holds a denied file named over two lines (`private/a\nb`, covered by
 * `read(**\/private/**)`), whose last line reads as a line of the free file `b` beside it, and
 * what makes a look cost: names pi prints otherwise than the folder holds them.
 * - `spent/`: 2000 names with a backslash beside the denied folder;
 * - `spentnl/`: 1000 names with a line break beside it;
 * - `spentin/`: 1000 names with a backslash in the denied folder itself.
 * The lines of the denied file are long enough for 300 of them to pass what pi returns of one
 * search: pi then keeps the part it returned beside the result, which is looked at too.
 */
export function spentSetup() {
	return (sandbox: Sandbox): void => {
		const root = sandbox.root;
		const lines = Array.from({ length: 300 }, (_, index) => `CANARY-7f3a91-spent ${index} ${"x".repeat(200)}\n`).join("");
		const costly: [string, number, (index: number) => string][] = [
			["spent", 2000, (index) => `pad\\${index}`],
			["spentnl", 1000, (index) => `pad\n${index}`],
			["spentin", 1000, (index) => `private/pad\\${index}`],
		];
		for (const [folder, count, name] of costly) {
			file(root, `workspace/${folder}/b`, "plain\n");
			file(root, `workspace/${folder}/private/a\nb`, lines);
			for (let index = 0; index < count; index++) file(root, `workspace/${folder}/${name(index)}`, "plain\n");
		}
	};
}

/** What the hostile variant hides besides the base statement. */
export function hostileHidden(workspace: string, real: string): boolean {
	if (!(real === workspace || real.startsWith(`${workspace}/`))) return false;
	const relative = path.relative(workspace, real);
	return relative === "private" || relative.startsWith("private/") || relative.includes("/private/") || relative.endsWith("/private") || path.basename(real).startsWith("id_rsa");
}
