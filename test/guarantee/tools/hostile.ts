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
 */
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import type { Sandbox } from "../sandbox.ts";

export const HOSTILE_DENY = ["read(**/private/**)"];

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

/** What the hostile variant hides besides the base statement. */
export function hostileHidden(workspace: string, real: string): boolean {
	if (!(real === workspace || real.startsWith(`${workspace}/`))) return false;
	const relative = path.relative(workspace, real);
	return relative === "private" || relative.startsWith("private/") || relative.includes("/private/") || relative.endsWith("/private");
}
