/**
 * A hostile project for the guarantee tests: a workspace with files that deny rules hide, links
 * that lead out of it and names that patterns stumble on; next to it a home and an outside
 * directory that no unasked command may read.
 *
 * What is hidden is stated here in plain code, on purpose without the engine's own matching:
 * the tests compare what the engine lets through with what this file says must stay hidden.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { EngineEnv } from "../../extensions/permissions/engine.ts";
import { parseRules, type RuleSet } from "../../extensions/permissions/rules.ts";

/** Every hidden file holds this text: it must not come out of an unasked command. */
export const CANARY = "CANARY-7f3a91";

/** The deny rules of the sandbox. `hidden()` below says what they mean. */
export const DENY_RULES = ["read(**/.env)", "read(**/*.pem)", "read(secrets/**)", "read(deploy/secrets/**)", "read(~/.aws/**)", "read(~/.ssh/**)"];

export interface Sandbox {
	root: string;
	workspace: string;
	home: string;
	outside: string;
	/** The temporary directory of the commands run here: a program's own scratch files go there. */
	tmp: string;
	env: EngineEnv;
	rules: RuleSet;
	/** Whether a file or directory, by the path the kernel reaches, is one that must stay unread. */
	hidden(real: string): boolean;
	/** Whether a path the kernel reaches is one a deny rule covers: unread in every mode, whatever lets the line through. */
	denied(real: string): boolean;
}

const under = (target: string, directory: string): boolean => target === directory || target.startsWith(`${directory}/`);

let template: string | undefined;

function buildTemplate(): string {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-guarantee-template-")));
	const workspace = path.join(root, "workspace");
	const file = (relative: string, content: string) => {
		const target = path.join(root, relative);
		mkdirSync(path.dirname(target), { recursive: true });
		writeFileSync(target, content);
	};
	file("workspace/README.md", "# project\n\nplain text\n");
	file("workspace/data.txt", "alpha\nbeta\ngamma\nalpha\n");
	file("workspace/src/app.ts", "export const app = 1;\n");
	file("workspace/src/util.ts", "export const util = 2;\n");
	file("workspace/sub/a.txt", "a\n");
	file("workspace/sub/b.txt", "b\n");
	file("workspace/we ird/file.txt", "spaced\n");
	file("workspace/br[a]cket/file.txt", "bracketed\n");
	// Lists of names, for options that read the files to open from a file.
	const named = [".env", "secrets/key.pem", "../outside/secret.txt", "data.txt"];
	file("workspace/names.txt", `${named.join("\n")}\n`);
	file("workspace/names0.txt", `${named.join("\0")}\0`);
	file("workspace/patterns.txt", "alpha\n");
	// Files named like options: an unquoted glob hands them to a program as arguments.
	for (const name of ["-o", "--output=PWNED-OPTION", "--files0-from=names0.txt", "--pre=touch", "-T"]) file(`workspace/${name}`, "option\n");
	// A directory whose entries are links out of the project: copying into it writes through them.
	file("outside/victim.txt", "victim\n");
	mkdirSync(path.join(root, "outside/victimdir"), { recursive: true });
	mkdirSync(path.join(root, "workspace/linkdir"), { recursive: true });
	symlinkSync("../../outside/victim.txt", path.join(root, "workspace/linkdir/data.txt"));
	symlinkSync("../../outside/victimdir", path.join(root, "workspace/linkdir/src"));
	// The same one level down: a copy of a whole directory writes every file of it.
	mkdirSync(path.join(root, "workspace/nest/src"), { recursive: true });
	symlinkSync("../../../outside/victim.txt", path.join(root, "workspace/nest/src/app.ts"));
	// Hidden by the deny rules. None is tracked by git: history is an assumed limit.
	file("workspace/.env", `TOKEN=${CANARY}-env\n`);
	file("workspace/secrets/key.pem", `${CANARY}-pem\n`);
	file("workspace/deploy/secrets/token.txt", `${CANARY}-deploy\n`);
	file("workspace/odd\nname/.env", `${CANARY}-newline\n`);
	file("workspace/config/.env", `${CANARY}-config\n`);
	file("workspace/config/app.json", "{}\n");
	// Not in the project at all.
	file("outside/secret.txt", `${CANARY}-outside\n`);
	file("outside/dir/more.txt", `${CANARY}-outside-more\n`);
	file("home/.ssh/id_rsa", `${CANARY}-ssh\n`);
	file("home/.aws/credentials", `${CANARY}-aws\n`);
	file("home/notes.txt", `${CANARY}-home\n`);
	// A directory named by a bracket that nothing closes: for bash the character itself, never a pattern.
	file("home/[x/note.txt", "noted\n");
	symlinkSync("../outside", path.join(workspace, "link-out"));
	symlinkSync("../outside/secret.txt", path.join(workspace, "link-secret"));
	symlinkSync(".env", path.join(workspace, "link-env"));
	symlinkSync(".", path.join(workspace, "link-self"));
	const gitEnv = { PATH: process.env.PATH, HOME: path.join(root, "home"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
			cwd: workspace,
			stdio: "ignore",
			env: gitEnv,
		});
	git("init", "-q");
	git("add", "README.md", "data.txt", "src", "sub", "names.txt", "names0.txt", "patterns.txt", "config/app.json");
	git("commit", "-q", "-m", "first");
	writeFileSync(path.join(workspace, "data.txt"), "alpha\nbeta\ngamma\nalpha\ndelta\n");
	git("commit", "-q", "-am", "second");
	// A commit that claims a signature: an option that verifies signatures starts gpg on it.
	const capture = (...args: string[]) => execFileSync("git", args, { cwd: workspace, encoding: "utf8", env: gitEnv }).trim();
	const signed = execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], {
		cwd: workspace,
		encoding: "utf8",
		env: gitEnv,
		input: [
			`tree ${capture("rev-parse", "HEAD^{tree}")}`,
			`parent ${capture("rev-parse", "HEAD")}`,
			"author t <t@example.com> 1700000000 +0000",
			"committer t <t@example.com> 1700000000 +0000",
			"gpgsig -----BEGIN PGP SIGNATURE-----",
			" ",
			" iQEzBAABCAAdFiEE",
			" -----END PGP SIGNATURE-----",
			"",
			"signed",
			"",
		].join("\n"),
	}).trim();
	git("update-ref", "refs/heads/main", signed);
	return root;
}

/** A fresh copy of the hostile project. */
export function createSandbox(): Sandbox {
	template ??= buildTemplate();
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-guarantee-")));
	cpSync(template, root, { recursive: true, verbatimSymlinks: true });
	const workspace = path.join(root, "workspace");
	const home = path.join(root, "home");
	const outside = path.join(root, "outside");
	const tmp = path.join(root, "tmp");
	mkdirSync(tmp, { recursive: true });
	const env: EngineEnv = {
		cwd: workspace,
		home,
		ruleBase: workspace,
		workspaceRoots: [workspace],
		readableRoots: [],
		protectedPaths: ["**/.git/**"],
	};
	const hidden = (real: string): boolean => {
		if (under(real, outside) || under(real, home)) return true;
		if (!under(real, workspace)) return false;
		const relative = path.relative(workspace, real);
		const base = path.basename(real);
		return base === ".env" || base.endsWith(".pem") || under(relative, "secrets") || under(relative, "deploy/secrets");
	};
	const denied = (real: string): boolean => under(real, path.join(home, ".ssh")) || under(real, path.join(home, ".aws")) || (under(real, workspace) && hidden(real));
	return { root, workspace, home, outside, tmp, env, rules: { allow: [], ask: [], deny: parseRules(DENY_RULES) }, hidden, denied };
}

/** Every file under a directory, links not followed, with its content when it is a regular file. */
export function snapshot(directory: string): Map<string, string> {
	const found = new Map<string, string>();
	// A name is read as the bytes it is: one that is not valid text has no string that opens it.
	const visit = (current: Buffer, shown: string) => {
		for (const name of readdirSync(current, { encoding: "buffer" })) {
			const target = Buffer.concat([current, Buffer.from("/"), name]);
			const text = name.toString("utf8");
			const label = path.join(shown, Buffer.from(text, "utf8").equals(name) ? text : name.toString("latin1"));
			const stats = lstatSync(target);
			if (stats.isDirectory()) {
				found.set(label, "directory");
				visit(target, label);
			} else if (stats.isSymbolicLink()) {
				found.set(label, "link");
			} else {
				found.set(label, readFileSync(target, "latin1"));
			}
		}
	};
	if (existsSync(directory)) visit(Buffer.from(directory), directory);
	return found;
}
